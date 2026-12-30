"""Exercise the timeline contracts and inspect actual FFmpeg frames and PCM."""
from array import array
from io import BytesIO
import json
from pathlib import Path
import subprocess as sp
import sys
import tempfile
import threading
import unittest
from unittest.mock import Mock, patch
import wave

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import guide
from studio_mix import audio_span, active_tracks
from studio_sequence import Sequence, migrate


class TimelineTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="sequence test ")
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.project = Mock(plan=self.root / "camera-path.json", lock=threading.Lock(),
                            signature=dict(film="test", version=1, source="rev"),
                            shots={"1": dict(shot=1, name="Test", frames=48)},
                            meta={"fps": 24}, outputs={})
        self.project.name = "test"
        self.seq = Sequence(self.project)
        self.seq.folder = self.root / "media"

    def test_upgrade_is_explicit_and_stale_saves_are_blocked(self):
        cuts = [dict(shot=1, start=7, end=11), dict(shot=1, start=0, end=7)]
        rev = self.seq.save(cuts, "")["revision"]
        before = self.seq.plan.read_bytes()
        tracks = self.seq.read_timeline()["tracks"]
        self.assertEqual(tracks, migrate(cuts))
        self.assertEqual([c["at"] for c in tracks[0]["clips"]], [0, 4])
        self.assertEqual(self.seq.plan.read_bytes(), before)
        tracks.insert(1, dict(tracks[0], id="v2", locked=True))
        new = self.seq.save_timeline(tracks, 0.6, rev)["revision"]
        self.assertEqual(self.seq.read_timeline(), dict(tracks=tracks, master=0.6, media=[], revision=new))
        with self.assertRaisesRegex(ValueError, "another window"):
            self.seq.save_timeline(tracks, 1, rev)
        for revision in [new, rev, ""]:
            with self.assertRaisesRegex(ValueError, "multitrack"):
                self.seq.save(cuts, revision)
        self.assertEqual(self.seq.read_timeline()["revision"], new)
        self.project.signature["source"] = "changed"
        self.assertIn("warning", self.seq.read_timeline())

    def test_track_limits_and_input_validation(self):
        clip = dict(shot=1, at=0, start=0, end=3)
        video, audio = migrate([])
        for master in [False, "1", None, -1, 2.01, float("nan"), float("inf")]:
            with self.assertRaises(ValueError):
                self.seq.validate_timeline([video], master, {})
        for tracks in ([], None, [video, video], [audio, video], [dict(video, id="a1")],
                       [dict(video, id="v1/")], [dict(video, name="\n")], [dict(video, name="  ")],
                       [dict(video, pan=1.1)], [dict(audio, gain=-1)], [dict(video, mute=1)],
                       [dict(video, solo=None)], [dict(video, clips=[clip, clip])],
                       [dict(audio, clips=[clip])], [dict(video, clips=[clip] * 501)],
                       [dict(video, id=f"v{i+1}") for i in range(33)]):
            with self.assertRaises(ValueError):
                self.seq.validate_timeline(tracks, 1, {})
        for props in [dict(extra=0), dict(at=0.5), dict(at=-1), dict(at=24*600),
                      dict(start=False), dict(end=49), dict(gain=2.1), dict(opacity=1.1),
                      dict(transition="dissolve"), dict(transition="wipe", duration=4),
                      dict(transition="none"), dict(duration=1), dict(fadeIn=4), dict(fadeOut=-1)]:
            with self.assertRaises(ValueError):
                self.seq.save_timeline([dict(video, clips=[dict(clip, **props)])], 1, "")
        self.assertFalse(self.seq.plan.exists())

    def sound(self):
        # Nonmusical test pulses, two seconds at 48 kHz.
        data = BytesIO()
        with wave.open(data, "wb") as audio:
            audio.setparams((2, 2, 48000, 96000, "NONE", "not compressed"))
            audio.writeframes((b"\xa0\x0f" * 40 + b"\x60\xf0" * 40) * 2400)
        data.seek(0)
        return self.seq.upload(data, len(data.getvalue()), "Pulses.wav")

    def test_aac_padding_does_not_extend_the_cut(self):
        source = self.seq.audio_path(self.sound()["id"])
        compressed = self.root / "two seconds.m4a"
        sp.run(["ffmpeg", "-v", "error", "-i", source, "-c:a", "aac", compressed], check=True)
        with compressed.open("rb") as stream:
            result = self.seq.upload(stream, compressed.stat().st_size, compressed.name)
        self.assertEqual(result["frames"], 48)

    def test_pcm_gain_pan_solo_and_overlapping_fades(self):
        item = self.sound()
        self.assertEqual((item["kind"], item["audio"], item["frames"]), ("audio", True, 48))
        self.assertAlmostEqual(max(item["peaks"]), 4000 / 32768, places=3)
        sound = self.seq.audio_path(item["id"])
        self.assertEqual(sound.stat().st_size, 44 + 96000 * 4)
        for bad in ("../movie", "a" * 32, "a" * 33, False):
            with self.assertRaises(ValueError):
                self.seq.audio_path(bad)
        v, a = migrate([])
        c = dict(media=item["id"], at=2, start=5, end=13)
        with self.assertRaises(ValueError):
            self.seq.validate_timeline([dict(v, clips=[c])], 1, self.seq.media())
        tracks = [dict(a, gain=.5, pan=-1, clips=[dict(c, fadeIn=6, fadeOut=6)]),
                  dict(a, id="a2", pan=1, clips=[dict(c, at=0, gain=2)]),
                  dict(a, id="a3", mute=True, clips=[c])]
        self.seq.validate_timeline(tracks, .5, self.seq.media())
        self.assertEqual(active_tracks(tracks, "audio"), tracks[:2])
        tracks[1]["solo"] = True
        self.assertEqual(active_tracks(tracks, "audio"), [tracks[1]])
        tracks[1]["solo"] = False
        pcm = self.root / "sample.raw"
        with pcm.open("wb") as output:
            for start, end in [(0, 6), (6, 12)]:
                clips = [(t, c) for t in active_tracks(tracks, "audio") for c in t["clips"]]
                audio_span(clips, .5, self.seq.audio_path, 24, start, end, output)
        buf = array("h", pcm.read_bytes())
        if sys.byteorder != "little":
            buf.byteswap()
        self.assertEqual(len(buf), 12 * 2000 * 2)
        for i in range(12):
            progress = i - 2
            fade = max(0, min(1, progress / 6) * min(1, (8 - progress) / 6))
            self.assertAlmostEqual(abs(buf[i * 4000]), 1000 * fade, delta=2)
            self.assertAlmostEqual(abs(buf[i * 4000 + 1]), 4000 if i < 8 else 0, delta=2)

    def test_layered_export_and_transition_handles(self):
        self.seq.originals = self.root / "Project" / "Originals"
        self.seq.export_folder = self.root / "Project" / "Exports"
        src = self.root / "bars.mov"
        sp.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i",
                "color=red:s=160x90:r=24:d=0.16[r];color=lime:s=160x90:r=24:d=0.16[g];"
                "color=blue:s=160x90:r=24:d=0.16[b];[r][g][b]concat=n=3",
                "-f", "lavfi", "-i", "anullsrc=d=0.5", "-c:v", "libx264", "-c:a", "pcm_s16le", src],
               check=True)
        with src.open("rb") as stream:
            item = self.seq.upload(stream, src.stat().st_size, src.name)
        original = self.seq.originals / "Video" / item["id"] / src.name
        self.assertEqual(original.read_bytes(), src.read_bytes())
        self.assertEqual((item["kind"], item["audio"], item["frames"]), ("video", True, 12))
        with wave.open(str(self.seq.audio_path(item["id"])), "rb") as audio:
            self.assertEqual(audio.getnframes(), 24000)
        v, a = migrate([])

        def angle(at, start, length, **props):
            return dict(media=item["id"], at=at, start=start, end=start+length, **props)

        v["clips"] = [angle(0, 0, 2), angle(2, 8, 4, transition="dissolve", duration=4),
                      angle(6, 0, 4, transition="wipe", duration=4),
                      angle(10, 8, 4, transition="dip", duration=4), angle(14, 0, 2)]
        overlay = dict(v, id="v2", clips=[angle(14, 8, 2, opacity=.5),
                                         angle(17, 0, 2, transition="dissolve", duration=2)])
        a["clips"] = [dict(media=self.sound()["id"], at=0, start=12, end=31, fadeIn=1)]
        pulse = self.seq.originals / "Audio" / a["clips"][0]["media"] / "Pulses.wav"
        self.assertEqual(pulse.read_bytes()[:4], b"RIFF")
        tracks = [v, overlay, a, dict(a, id="a2", clips=[angle(2, 0, 12)])]
        with patch.object(guide, "out", self.root):
            movie = self.seq.export_timeline(tracks, .75, {})
        self.assertEqual(movie.parent, self.seq.export_folder)
        record = json.loads(movie.with_suffix(".json").read_text())
        self.assertEqual(record["tracks"], tracks)
        self.assertEqual(record["frames"], 19)
        self.assertEqual(record["audio"]["codec"], "aac")
        self.assertEqual(record["mp4_sha256"], guide.digest(movie))
        actual = sp.check_output(["ffmpeg", "-v", "error", "-i", movie, "-vf", "scale=32:18",
                                  "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"])
        self.assertEqual(len(actual), 19 * 32 * 18 * 3)

        def color(frame, rgb, x=2):
            start = (frame * 32 * 18 + 32 * 9 + x) * 3
            got = tuple(actual[start:start+3])
            for sample, want in zip(got, rgb):
                self.assertAlmostEqual(sample, want, delta=15, msg=(frame, x, rgb, got))

        color(0, (255, 0, 0))
        color(2, (191, 0, 64))
        color(4, (0, 64, 191))  # Previous source advances into its unused green frames.
        color(5, (0, 0, 255))
        color(6, (255, 0, 0))
        color(6, (0, 0, 255), x=26)  # Outgoing blue at EOF holds during wipe.
        color(9, (255, 0, 0), x=26)
        color(10, (0, 0, 64))
        color(14, (128, 0, 128))
        color(16, (0, 0, 0))
        color(17, (128, 0, 0))
        color(18, (255, 0, 0))
        sound = sp.check_output(["ffmpeg", "-v", "error", "-i", movie, "-map", "0:a",
                                 "-f", "s16le", "pipe:1"])
        self.assertGreater(max(array("h", sound)), 1500)


if __name__ == "__main__":
    unittest.main()

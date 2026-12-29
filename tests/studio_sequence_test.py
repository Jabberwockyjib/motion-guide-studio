"""Run python3 -B tests/studio_sequence_test.py from the project root."""
from io import BytesIO
import json
from pathlib import Path
import subprocess as sp
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from camera_studio import Project
import guide
from studio_sequence import MAX_UPLOAD, Sequence


def frames(movie):
    raw = sp.check_output(["ffmpeg", "-v", "error", "-i", movie, "-vf", "scale=32:18",
                           "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"])
    size = 32 * 18 * 3
    return [raw[i:i + size] for i in range(0, len(raw), size)]


@unittest.skipUnless(sys.platform == "darwin", "Camera Studio uses the Mac compiler")
class SequenceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.project = Project("starter", renderer="cpu")

    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="timeline test ")
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.project.outputs = {}
        self.project.plan = self.root / "camera-path.json"
        self.sequence = Sequence(self.project)
        self.sequence.folder = self.root / "imports"
        self.clips = [{"shot": 2, "start": 0, "end": 48}, {"shot": 1, "start": 10, "end": 11}]

    def test_save_clear_revision_and_stale_source(self):
        s = self.sequence
        self.assertEqual(s.read(), dict(clips=[], revision="", media=[]))
        rev = s.save(self.clips, "")["revision"]
        self.assertEqual(s.read(), dict(clips=self.clips, revision=rev, media=[]))
        self.assertFalse(self.project.plan.exists())
        with self.assertRaisesRegex(ValueError, "another window"):
            s.save([], "")
        s.save([], rev)
        self.assertEqual(s.read()["clips"], [])
        for raw in ("{", json.dumps(dict(self.project.signature, source="other", clips=[])),
                    json.dumps(dict(self.project.signature, clips=[dict(media="b"*32, start=0, end=3)]))):
            s.plan.write_text(raw)
            self.assertIn("warning", s.read())
            with self.assertRaisesRegex(ValueError, "timeline.json"):
                s.save([], "")
            self.assertEqual(s.plan.read_text(), raw)

    def test_validation(self):
        s, clip = self.sequence, self.clips[0]
        for bad in [None, False, 0, 3, "1", [], {}]:
            for field in ("shot", "media"):
                with self.assertRaises(ValueError):
                    s.save([{field: bad, "start": 0, "end": 2}], "")
        for bad in [False, [False], [clip] * 501, [dict(clip, extra=1)], [dict(clip, media="a"*32)],
                    [dict(clip, start=True)], [dict(clip, start=-1)], [dict(clip, start=48)],
                    [dict(clip, end=49)], [dict(clip, end=2.5)], [dict(clip, end=0)]]:
            with self.assertRaises(ValueError):
                s.save(bad, "")
        with self.assertRaises(ValueError):
            s.export([], {})
        self.assertFalse(s.plan.exists())

    def test_import_limits(self):
        s = self.sequence
        for size, name in [(0, "empty.mp4"), (1, "bad.mov"), (1, "bad.WebM"), (1, "x.m3u8"),
                           (1, "../x.mp4"), (2, "short.mp4"), (MAX_UPLOAD+1, "big.mp4")]:
            with self.assertRaises(ValueError):
                s.upload(BytesIO(b"x"), size, name)
        self.assertEqual(s.read()["media"], [])
        for bad in ["../movie", "a" * 32, "a" * 33, 5]:
            with self.assertRaises(ValueError):
                s.media_path(bad)

    def test_reordered_export_with_media_and_repeated_shots(self):
        s = self.sequence
        # Include audio and a different source size/rate. Red then blue, cut at 1s.
        src = self.root / "clip at 03.24.15\u202fPM.mp4"
        sp.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i",
                "color=red:s=320x180:r=30:d=1[r];color=blue:s=320x180:r=30:d=1[b];[r][b]concat",
                "-f", "lavfi", "-i", "anullsrc=d=2", "-c:v", "libx264", "-c:a", "aac", src], check=True)
        with src.open("rb") as f:
            item = s.upload(f, src.stat().st_size, src.name)
        self.assertEqual((item["frames"], item["name"]), (48, src.name))
        self.assertEqual(s.read()["media"], [item])
        media = dict(media=item["id"], start=23, end=25)
        clips = [dict(shot=2, start=46, end=48), media, dict(shot=1, start=13, end=14),
                 dict(shot=2, start=2, end=5), dict(media, start=24)]
        s.save(clips, "")
        self.assertEqual(s.read()["clips"], clips)
        with self.assertRaises(ValueError):
            s.export([dict(media, end=49)], {})
        key = self.project.path("2")[0][:]
        key[6] = 24
        edits = {"2": {"keys": {"0": key}, "ease": "gentle"}}
        original_export = Project.export
        rendered = {item["id"]: frames(s.media_path(item["id"]))}
        self.assertGreater(rendered[item["id"]][23][0], 200)
        self.assertGreater(rendered[item["id"]][24][2], 200)

        def track(project, edits, shot, destination):
            self.assertNotIn(shot, rendered)
            path = original_export(project, edits, shot, destination)
            rendered[shot] = frames(path)
            return path

        with patch.object(guide, "out", self.root), patch.object(Project, "export", track):
            movie = s.export(clips, edits)
        self.assertEqual(self.project.outputs, {movie.name: movie})
        record = json.loads(movie.with_suffix(".json").read_text())
        self.assertEqual(record["camera_plan"]["shots"], edits)
        self.assertEqual(record["clips"], clips)
        self.assertEqual(record["mp4_sha256"], guide.digest(movie))
        expected = [frame for c in clips for frame in
                    rendered[c.get("shot", c.get("media"))][c["start"]:c["end"]]]
        actual = frames(movie)
        self.assertEqual(len(expected), len(actual))
        self.assertEqual((record["frames"], record["fps"]), (len(expected), 24))
        for want, got in zip(expected, actual):
            self.assertLess(sum(abs(a-b) for a, b in zip(want, got)) / len(got), 2)
        with patch.object(guide, "out", self.root):
            singleton = s.export([clips[-1]], {})
        self.assertEqual(len(frames(singleton)), 1)
        self.assertNotEqual(movie, singleton)
        self.assertTrue(movie.is_file())


if __name__ == "__main__":
    unittest.main()

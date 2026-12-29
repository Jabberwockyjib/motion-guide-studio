"""Linked C++ shots remain distinct even when films reuse shot numbers."""
import json
from pathlib import Path
import subprocess as sp
import sys
import tempfile
import threading
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import guide
from camera_studio import Project
from studio_sequence import Sequence, migrate


class LinkedValidation(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        host = Mock(plan=root / "camera-path.json", lock=threading.Lock(),
                    signature=dict(film="host", source="a" * 64, version=1),
                    shots={"1": {"frames": 10}}, meta={"fps": 24})
        host.name = "host"
        self.other = Mock(signature=dict(film="other", source="b" * 64, version=1),
                          shots={"1": {"frames": 22}}, meta={"fps": 24})
        self.other.name = "other"
        self.library = Mock()
        self.library.resolve.return_value = self.other
        self.sequence = Sequence(host, self.library)
        self.sequence.folder = root / "imports"
        self.clip = dict(film="other", source="b" * 64, shot=1, start=12, end=20)
        self.tracks = migrate([self.clip, self.clip])

    def test_distinct_shot_bounds_and_persistence(self):
        seq = self.sequence
        seq.validate_timeline(self.tracks, 1, {})
        self.library.resolve.assert_called_once_with("other", "b" * 64)
        seq.save_timeline(self.tracks, 1, "")
        self.assertEqual(seq.read_timeline()["tracks"], self.tracks)
        raw = seq.plan.read_bytes()
        self.other.signature["source"] = "c" * 64
        self.assertIn("revision", seq.read_timeline()["warning"])
        self.library.resolve.side_effect = ValueError("Film is unavailable.")
        self.assertIn("unavailable", seq.read_timeline()["warning"])
        with self.assertRaisesRegex(ValueError, "unavailable"):
            seq.save_timeline(migrate([]), 1, "")
        self.assertEqual(seq.plan.read_bytes(), raw)

    def test_reject_invalid_or_ambiguous_references_before_resolution(self):
        v, a = self.tracks
        ref = v["clips"][0]
        for change in [dict(film="host"), dict(film=None), dict(film=[]), dict(film="../other"),
                       dict(source=""), dict(source=True), dict(source="Z" * 64),
                       dict(shot=0), dict(shot=True), dict(shot="1"), dict(media="c" * 32)]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                self.sequence.validate_timeline([dict(v, clips=[dict(ref, **change)])], 1, {})
        for key in ("shot", "film", "source"):
            bad = ref.copy()
            del bad[key]
            with self.assertRaises(ValueError):
                self.sequence.validate_timeline([dict(v, clips=[bad])], 1, {})
        with self.assertRaises(ValueError):
            self.sequence.validate_timeline([dict(a, clips=[ref])], 1, {})
        with self.assertRaises(ValueError):
            self.sequence.validate([self.clip], {})
        with self.assertRaises(ValueError):
            Sequence(self.sequence.project).validate_timeline(self.tracks, 1, {})
        self.library.resolve.assert_not_called()

    def test_reject_bad_shots_revisions_rates_and_absent_camera_plans(self):
        s = self.sequence
        for change in [dict(shot=2), dict(end=23), dict(source="a" * 64)]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                s.validate_timeline(migrate([dict(self.clip, **change)]), 1, {})
        self.tracks[0]["clips"][1]["source"] = "d" * 64
        with self.assertRaisesRegex(ValueError, "revision"):
            s.validate_timeline(self.tracks, 1, {})
        self.tracks = migrate([self.clip])
        self.other.meta["fps"] = 30
        with self.assertRaisesRegex(ValueError, "frame rate"):
            s.validate_timeline(self.tracks, 1, {})
        self.other.meta["fps"] = 24
        for linked in [None, [], {}, {"other-film": {}}]:
            with self.assertRaisesRegex(ValueError, "camera edits"):
                s.export_timeline(self.tracks, 1, {}, linked)
        self.other.export.assert_not_called()


def frames(movie):
    data = sp.check_output(["ffmpeg", "-v", "error", "-i", movie, "-vf", "scale=32:18",
                            "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"])
    size = 32 * 18 * 3
    return [data[i:i + size] for i in range(0, len(data), size)]


def distance(a, b):
    return sum(abs(x - y) for x, y in zip(a, b)) / len(a)


@unittest.skipUnless(sys.platform == "darwin", "Studio uses the Mac compiler")
class LinkedRender(unittest.TestCase):
    def test_two_cpp_films_reusing_shot_one_and_camera_edits(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        host = Project("starter", renderer="cpu", plan=root / "host.json")
        other = Project("coast", renderer="cpu", plan=root / "other.json")
        library = Mock()
        library.resolve.return_value = other
        seq = Sequence(host, library)
        first = dict(shot=1, start=8, end=10)
        second = dict(shot=1, start=60, end=65, film=other.name, source=other.signature["source"])
        tracks = migrate([first, dict(second, transition="dissolve", duration=2), first, second])
        key = other.path("1")[0][:]
        key[6] = 28
        edits = {"1": {"keys": {"0": key}, "ease": "linear"}}
        original = Project.export
        samples = {}

        def capture(owner, camera, shot, destination):
            self.assertNotIn(owner.name, samples)
            self.assertEqual(shot, 1)
            self.assertEqual(camera, edits if owner.name == other.name else {})
            path = original(owner, camera, shot, destination)
            samples[owner.name] = frames(path)
            return path

        with patch.object(guide, "out", root), patch.object(Project, "export", capture):
            result = seq.export_timeline(tracks, 1, {}, {"coast": edits})
        library.resolve.assert_called_once_with("coast", second["source"])
        self.assertEqual(other.outputs, {})
        self.assertEqual(host.outputs, {result.name: result})
        self.assertFalse(other.plan.exists() or host.plan.exists())
        record = json.loads(result.with_suffix(".json").read_text())
        self.assertEqual(record["camera_plan"], dict(host.signature, shots={}))
        self.assertEqual(record["linked_camera_plans"], {"coast": dict(other.signature, shots=edits)})
        self.assertEqual(record["tracks"], tracks)
        self.assertEqual(record["mp4_sha256"], guide.digest(result))
        output = frames(result)
        self.assertEqual(len(output), 14)
        a, b = samples["starter"], samples["coast"]
        self.assertGreater(distance(a[10], b[60]), 10)
        blend = [(x + y) / 2 for x, y in zip(a[10], b[60])]
        self.assertLess(distance(output[2], blend), 5)
        for i in [0, 1, 3, 4, 5, 6]:
            self.assertLess(distance(output[i], output[i + 7]), 2)
        for start, expected in [(7, a[8:10]), (9, b[60:65])]:
            for offset, frame in enumerate(expected):
                self.assertLess(distance(output[start + offset], frame), 2)


if __name__ == "__main__":
    unittest.main()

"""Run the optional Mac CPU workflow with python3 -B tests/camera_studio_test.py."""
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import camera_studio as studio
import guide
import mac_guide


LAYOUT = dict(axis="x", ratio=.2, a="rail",
              b=dict(axis="y", ratio=.75, a="picture",
                     b=dict(axis="x", ratio=.6, a="transport",
                            b=dict(axis="x", ratio=.5, a="pathPanel", b="inspector"))))


@unittest.skipUnless(sys.platform == "darwin", "Camera Studio uses the Mac compiler")
class CameraStudioTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.stock, _ = mac_guide.build("starter", "cpu")
        cls.project = studio.Project("starter", renderer="cpu")

    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="camera test ")
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.project.plan = self.folder / "camera-path.json"
        self.project.layout_path = self.folder / ".build" / "studio-layout.json"
        self.base = self.project.path("2")
        self.wider = [*self.base[0][:6], 20.5, 0]
        self.edits = {"2": {"ease": "smooth", "keys": {"0": self.wider}}}

    def test_path_and_mesh(self):
        self.assertEqual(len(self.base), 48)
        self.assertEqual(self.base[0][:3], [.45, .46, 2.8])
        self.assertEqual(self.base[-1][6:], [41, 0])
        mesh = self.project.run("--mesh", 48)
        header = struct.unpack_from("<12f", mesh)
        self.assertEqual(header[3:], (1, 232, 225, 206, 90, 117, 133, 150, 0))
        self.assertGreater(len(mesh), 48)
        self.assertEqual((len(mesh) - 48) % 44, 0)

    def test_offsets_preserve_tracking(self):
        keys = {"0": self.wider, "4": self.base[4]}
        for easing, ratio in (("linear", .25), ("smooth", .15625), ("gentle", .203125),
                              ("smoother", .103515625), ("ease-in", .0625), ("ease-out", .4375)):
            poses = studio.bake(self.base, {"ease": easing, "keys": keys})
            self.assertEqual(poses[1][:6], self.base[1][:6])
            self.assertAlmostEqual(poses[1][6], 20.5 * (1 + ratio))
            self.assertEqual(poses[4:], self.base[4:])
            self.assertEqual(poses, studio.bake(self.base, {"keys": keys, "segments": {"0": easing}}))

    def test_segment_timing_and_reload(self):
        keys = {str(i): [*self.base[i][:-1], self.base[i][-1] + 8 * i] for i in (12, 8, 4, 0)}
        edit = dict(keys=keys, segments={"0": "ease-in", "8": "ease-out"})
        poses = studio.bake(self.base, edit)
        for frame, key in keys.items():
            self.assertEqual(poses[int(frame)], key)
        for frame, offset in ((1, 2), (5, 37), (9, 78), (13, 96)):
            self.assertEqual(poses[frame][-1], self.base[frame][-1] + offset)
        edit["ease"] = "linear"
        self.assertEqual(studio.bake(self.base, edit)[5][-1], self.base[5][-1] + 40)
        self.project.save({"2": edit}, "")
        self.assertEqual(self.project.read()[0], {"2": edit})

    def test_invalid_segments(self):
        keys = {"0": self.wider, "4": self.base[4]}
        for ease in ("bogus", "constructor", "__proto__", None, 0, ["linear"]):
            with self.subTest(ease=ease), self.assertRaises(ValueError):
                studio.bake(self.base, {"keys": {}, "ease": ease})
            with self.subTest(segment=ease), self.assertRaises(ValueError):
                studio.bake(self.base, {"keys": keys, "segments": {"0": ease}})
        for segments in (None, [], True, "linear", {"1": "linear"}, {"4": "linear"}, {"00": "linear"}):
            with self.subTest(segments=segments), self.assertRaises(ValueError):
                studio.bake(self.base, {"keys": keys, "segments": segments})
        with self.assertRaises(ValueError):
            studio.bake(self.base, {"keys": {}, "segments": {"0": "smooth"}})
        with self.assertRaises(ValueError):
            studio.bake(self.base, {"keys": keys, "segment": {"0": "smooth"}})

    def test_across_cut(self):
        # ID pass identifies the ball independent of lighting. Half the focal
        # length should project the same ball onto one quarter of the pixels.
        args = ["47", "2", str(guide.layers["ids"]), "0"]
        original = subprocess.check_output([self.stock, *args], stderr=subprocess.PIPE)
        table = self.folder / "poses.txt"
        table.write_text(self.project.table({}))
        self.assertTrue(self.project.run(*args, table) == original)
        table.write_text(self.project.table(self.edits))
        edited = self.project.run(*args, table)
        cut = 1920 * 1080 * 3
        self.assertTrue(edited[:cut] == original[:cut])
        ball = bytes([255, 203, 108])
        ratio = edited[cut:].count(ball) / original[cut:].count(ball)
        self.assertAlmostEqual(ratio, .25, delta=.005)

    def test_save_reload_and_stale_revisions(self):
        p = self.project
        self.assertEqual(p.read(), ({}, ""))
        rev = p.save(self.edits, "")["revision"]
        self.assertEqual(p.read(), (self.edits, rev))
        with self.assertRaises(ValueError):
            p.save({}, "")
        self.assertEqual(p.read(), (self.edits, rev))
        p.save({}, rev)
        self.assertEqual(p.read()[0], {})
        saved = json.loads(p.plan.read_text())
        p.plan.write_text(json.dumps(dict(saved, source="older build")))
        with self.assertRaises(ValueError):
            p.read()

    def test_layout_is_independent_of_camera_edits(self):
        p = self.project
        self.assertIsNone(p.layout())
        rev = p.save(self.edits, "")["revision"]
        self.assertEqual(p.save_layout(LAYOUT), {"ok": True})
        self.assertEqual(p.layout(), LAYOUT)
        self.assertEqual(p.read(), (self.edits, rev))
        p.save({}, rev)
        self.assertEqual(p.layout(), LAYOUT)
        p.save_layout(None)
        self.assertIsNone(p.layout())
        self.assertEqual(p.read()[0], {})

    def test_sequence_layout_never_overwrites_camera_layout(self):
        p = self.project
        p.save_layout(LAYOUT)
        layout = "seqTimeline"
        for name in ["seqInspector", "seqBin", "seqAssistant", "seqMonitor"]:
            layout = dict(axis="x", ratio=.33, a=name, b=layout)
        self.assertIsNone(p.layout(sequence=True))
        p.save_layout(layout, sequence=True)
        self.assertEqual(p.layout(sequence=True), layout)
        with self.assertRaises(ValueError):
            p.save_layout(LAYOUT, sequence=True)
        with self.assertRaises(ValueError):
            p.save_layout(layout)
        self.assertIsNone(p.layout(sequence=True, compact=True))
        p.save_layout(layout, sequence=True, compact=True)
        p.save_layout(None, sequence=True)
        self.assertEqual(p.layout(sequence=True, compact=True), layout)
        self.assertIsNone(p.layout(sequence=True))
        self.assertEqual(p.layout(), LAYOUT)

    def test_layout_validation_and_corruption(self):
        p = self.project
        p.save_layout(LAYOUT)
        for bad in ([], "rail", LAYOUT["b"], dict(LAYOUT, a="picture"), dict(LAYOUT, a="other"),
                    dict(LAYOUT, a=None), dict(LAYOUT, axis="z"), dict(LAYOUT, extra=True),
                    *(dict(LAYOUT, ratio=r) for r in (0, 1, -.1, 1.1, "0.5", True, float("nan"), float("inf")))):
            with self.subTest(layout=bad), self.assertRaises(ValueError):
                p.save_layout(bad)
        self.assertEqual(p.layout(), LAYOUT)
        for raw in (b"{", b'"rail"', b'{"axis": "x"}', b"[" * 2000):
            p.layout_path.write_bytes(raw)
            self.assertIsNone(p.layout())
        p.save_layout(LAYOUT)
        self.assertEqual(p.layout(), LAYOUT)
        self.assertFalse(p.plan.exists())

    def test_invalid_inputs(self):
        for shot, key, pose in (("3", "0", self.wider), ("2", "48", self.wider),
                                ("2", "0", [0] * 8), ("2", "0", [0, 1, 0, 0, 0, 0, 35, 0]),
                                ("2", "0", [*self.wider[:7], float("nan")])):
            with self.subTest(shot=shot, key=key, pose=pose), self.assertRaises(ValueError):
                self.project.save({shot: {"ease": "linear", "keys": {key: pose}}}, "")
        self.assertFalse(self.project.plan.exists())
        with self.assertRaises(ValueError):
            self.project.run("--mesh", 96)

    def test_shot_export(self):
        self.edits["2"]["keys"]["24"] = self.base[24]
        self.edits["2"]["segments"] = {"0": "smoother"}
        output = self.folder / "shot.mp4"
        self.project.export(self.edits, shot=2, destination=output)
        record = json.loads(output.with_suffix(".json").read_text())
        self.assertEqual(record["camera_plan"]["shots"], self.edits)
        self.assertEqual((record["first"], record["frames"], record["fps"]), (48, 48, 24))
        self.assertEqual(record["mp4_sha256"], guide.digest(output))
        with self.assertRaises(ValueError):
            self.project.export({}, shot=2, destination=output)


if __name__ == "__main__":
    unittest.main()

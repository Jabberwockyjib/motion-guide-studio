"""Co-director contract tests. These never launch a provider or read its credentials."""
import json
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from camera_studio import bake
from studio_director import Director, run_model, transform


class DirectorTest(unittest.TestCase):
    def setUp(self):
        self.path = [[i / 2, 1, 10, i / 2, 1, 0, 35, 0] for i in range(25)]
        self.project = Mock(shots={"1": {"name": "Moving subject"}}, meta={"fps": 24},
                            preferences={})
        self.project.name = "private-name"
        self.project.path.return_value = self.path
        self.director = Director(self.project)
        self.data = dict(provider="claude", shot=1, start=0, end=24, frame=11,
                         locked=[0, 24], edit=None, prompt="Move in and ease back out.")

    def manual(self, *keys):
        reply = json.dumps(dict(summary="A short push.", keys=keys))
        return self.director.import_reply(dict(self.data, reply=reply))["edit"]

    def test_suggest_with_protected_anchors(self):
        reply = json.dumps(dict(summary="A short push.", keys=[dict(frame=12, dolly=.75, ease="gentle")]))
        with patch("studio_director.run_model", return_value="```json\n" + reply + "\n```") as runner:
            result = self.director.suggest(self.data)
        provider, prompt = runner.call_args.args
        self.assertEqual(provider, "claude")
        self.assertNotIn(self.project.name, prompt)
        context = json.loads(prompt.splitlines()[-1])
        self.assertEqual(context["direction"], self.data["prompt"])
        self.assertEqual(context["protected"], [0, 24])
        self.assertIn([11, *self.path[11]], context["samples"])
        self.assertEqual(result["summary"], "A short push.")
        edit = result["edit"]
        self.assertEqual(edit["segments"], {"12": "gentle"})
        poses = bake(self.path, edit)
        self.assertEqual(poses[12], [6, 1, 7.5, 6, 1, 0, 35, 0])
        self.assertEqual(poses[0], self.path[0])
        self.assertEqual(poses[24], self.path[24])
        self.assertIsNone(self.data["edit"])
        self.project.save.assert_not_called()

    def test_partial_selection_preserves_non_linear_outside_poses_and_internal_lock(self):
        self.data.update(start=7, end=16, locked=[12], edit={
            "keys": {"0": self.path[0], "12": [*self.path[12][:6], 70, 2],
                     "24": [*self.path[24][:6], 25, 0]},
            "ease": "smoother", "segments": {"12": "ease-out"}})
        original = json.dumps(self.data)
        before = bake(self.path, self.data["edit"])
        edit = self.manual(dict(frame=9, lens=46), dict(frame=15, lift=1.5))
        after = bake(self.path, edit)
        self.assertEqual(before[:7], after[:7])
        self.assertEqual(before[17:], after[17:])
        self.assertEqual(before[12], after[12])
        self.assertEqual(after[9][6], 46)
        self.assertEqual(after[15][1], 2.5)
        self.assertEqual(json.dumps(self.data), original)

    def test_cut_protection_and_range(self):
        self.project.preferences = {"cuts": {"1": [12]}}
        self.data.update(start=3, end=20)
        for frame in (2, 11, 12, 21):
            with self.subTest(frame=frame), self.assertRaises(ValueError):
                self.manual(dict(frame=frame, truck=1))
        poses = bake(self.path, self.manual(dict(frame=8, truck=1), dict(frame=14, lift=1)))
        self.assertEqual(poses[11:13], self.path[11:13])
        self.assertEqual(poses[8][:6], [5, 1, 10, 5, 1, 0])
        self.assertEqual(poses[14][:6], [7, 2, 10, 7, 1, 0])

    def test_controls(self):
        camera = transform(self.path[0], dict(orbit=90, dolly=.8, lens=50, roll=-5))
        self.assertAlmostEqual(camera[0], 8)
        self.assertAlmostEqual(camera[2], 0)
        self.assertEqual(camera[3:], [0, 1, 0, 50, -5])
        aim = transform(self.path[0], dict(pan=30, tilt=30))
        self.assertEqual(aim[:3], self.path[0][:3])
        self.assertAlmostEqual(aim[3], 4.3301270189)
        self.assertAlmostEqual(aim[4], 6)
        self.assertAlmostEqual(aim[5], 2.5)

    def test_bad_requests_stop_before_model(self):
        with patch("studio_director.run_model") as runner:
            for data in [dict(start=25), dict(end=25), dict(shot=True), dict(frame=-1),
                         dict(prompt=" "), dict(prompt="x" * 2001), dict(locked=[False]),
                         dict(locked=[4], start=4, end=4), dict(edit={"keys": {"0": []}})]:
                with self.subTest(data=data), self.assertRaises(ValueError):
                    self.director.suggest(dict(self.data, **data))
            runner.assert_not_called()

    def test_reject_unknown_unsafe_and_noop_replies(self):
        for raw in ("not JSON", "{}", "[]", '{"summary":"x","keys":[]}', "x" * 33000):
            with self.subTest(raw=raw[:50]), self.assertRaises(ValueError):
                self.director.import_reply(dict(self.data, reply=raw))
        for key in [dict(frame=0, lift=1), dict(frame=24, lift=1), dict(frame=True), dict(frame=12),
                    dict(frame=12, lens=True), dict(frame=12, dolly=0), dict(frame=12, lift=1e9),
                    dict(frame=12, roll=float("nan")), dict(frame=12, ease="unknown"),
                    dict(frame=12, command="anything")]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                self.manual(key)
        with self.assertRaises(ValueError):
            self.manual(dict(frame=8, orbit=20), dict(frame=8, orbit=30))

    def test_provider_command_is_fixed_and_prompt_is_only_on_stdin(self):
        with patch("studio_director.executable", return_value="/usr/local/bin/safe"), \
                patch("studio_director.subprocess.run") as run, \
                patch.dict("os.environ", {"UNRELATED_SECRET": "do not pass"}):
            run.return_value = subprocess.CompletedProcess([], 0, stdout="{}", stderr="")
            for provider in ["claude", "codex"]:
                self.assertEqual(run_model(provider, "test prompt"), "{}")
                args, options = run.call_args
                self.assertEqual(options["input"], "test prompt")
                self.assertNotIn("test prompt", args[0])
                self.assertNotIn("UNRELATED_SECRET", options["env"])
                self.assertNotIn("shell", options)
                self.assertFalse(Path(options["cwd"]).exists())
                if provider == "claude":
                    self.assertEqual(args[0][args[0].index("--tools") + 1], "")
                    self.assertIn("--strict-mcp-config", args[0])
                else:
                    self.assertIn("read-only", args[0])
                    self.assertIn("--ignore-user-config", args[0])
            with self.assertRaises(ValueError):
                run_model("/bin/sh", "test")
            self.assertEqual(run.call_count, 2)
            run.return_value = subprocess.CompletedProcess([], 1, stdout="", stderr="401 SECRET")
            with self.assertRaisesRegex(ValueError, "Sign in") as error:
                run_model("claude", "test")
            self.assertNotIn("SECRET", str(error.exception))
            run.side_effect = subprocess.TimeoutExpired(["test"], 120)
            with self.assertRaisesRegex(ValueError, "timed out"):
                run_model("codex", "test")


if __name__ == "__main__":
    unittest.main()

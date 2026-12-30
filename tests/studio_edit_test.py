"""Edit chat contract. These tests use the real timeline validator and a stub assistant."""
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from studio_edit import EditDirector
from studio_sequence import Sequence


def track(key, *clips):
    return dict(id=key, kind="audio" if key[0] == "a" else "video", name="Private label",
                mute=False, solo=False, locked=False, gain=1, pan=0, clips=list(clips))


class EditTest(unittest.TestCase):
    def setUp(self):
        self.project = Mock(shots={"1": {"name": "Private shot", "frames": 120}},
                            meta={"fps": 24}, plan=Path("camera-path.json"))
        self.project.name = "private-film"
        self.sequence = Sequence(self.project)
        self.uid = "f" * 32
        self.sequence.media = Mock(return_value={
            self.uid: dict(id=self.uid, frames=96, name="private.wav", audio=True,
                           kind="audio", peaks=[0.875, 0.625])})
        self.director = EditDirector(self.project, self.sequence)
        self.data = dict(provider="claude", frame=24, track="v1", index=1, master=1,
                         prompt="Make it more gradual.", history=[dict(
                             user="Lower the gain.", assistant="Try half volume.", decision="discarded")],
                         tracks=[track("v1", dict(at=0, shot=1, start=0, end=24),
                                       dict(at=24, shot=1, start=48, end=96)),
                                 track("v2"),
                                 track("a1", dict(at=0, media=self.uid, start=0, end=72))])

    def manual(self, *ops):
        reply = json.dumps(dict(summary="Proposal", ops=ops))
        return self.director.import_reply(dict(self.data, reply=reply))

    def test_context_and_assistant_proposal(self):
        original = json.dumps(self.data)
        ops = [dict(op="clip", track="v1", index=1, transition="dissolve", duration=8),
               dict(op="track", track="a1", gain=.75, pan=-.25, solo=True),
               dict(op="clip", track="a1", index=0, fadeIn=6, fadeOut=12),
               dict(op="master", gain=.8)]
        answer = json.dumps(dict(summary="Mix and dissolve", ops=ops))
        with patch("studio_edit.run_model", return_value="```json\n" + answer + "\n```") as runner:
            result = self.director.suggest(self.data)
        provider, prompt = runner.call_args.args
        self.assertEqual(provider, "claude")
        self.assertEqual(self.director.brief(self.data), {"prompt": prompt})
        for secret in ("private", self.uid, "0.875", "0.625"):
            self.assertNotIn(secret, prompt.lower())
        context = json.loads(prompt.splitlines()[-1])
        self.assertEqual(context["request"], self.data["prompt"])
        self.assertEqual(context["history"], self.data["history"])
        self.assertEqual(context["selection"], dict(track="v1", index=1))
        self.assertEqual(context["tracks"][0]["clips"][1]["source"], "S1")
        self.assertEqual(context["tracks"][2]["clips"][0]["source"], "M1")
        self.assertEqual(result["summary"], "Mix and dissolve")
        self.assertEqual(len(result["changes"]), 4)
        self.assertEqual(result["master"], .8)
        first, _, sound = result["tracks"]
        self.assertEqual(first["clips"][1]["transition"], "dissolve")
        self.assertEqual(first["clips"][1]["duration"], 8)
        self.assertEqual((sound["gain"], sound["pan"], sound["solo"]), (.75, -.25, True))
        self.assertEqual(sound["clips"][0]["fadeIn"], 6)
        self.assertEqual(sound["clips"][0]["fadeOut"], 12)
        self.assertEqual(original, json.dumps(self.data))

    def test_linked_shots_are_anonymous_and_cannot_load_other_films(self):
        films = {}
        refs = []
        for i, (name, frames) in enumerate((("private-coast", 150), ("private-bridge", 36))):
            digest = ("ab"[i]) * 64
            film = Mock(shots={"1": {"name": "Secret title", "frames": frames}},
                        signature={"source": digest}, meta={"fps": 24})
            film.name = name
            films[name] = film
            refs.append(dict(shot=1, film=name, source=digest))
        library = self.sequence.library = Mock()
        library.resolve.side_effect = lambda name, _: films[name]
        self.data["tracks"][1]["clips"] = [dict(ref, at=i*8, start=0, end=8)
                                          for i, ref in enumerate([*refs, refs[0]])]
        brief = self.director.brief(self.data)["prompt"]
        for secret in ("private", "Secret title", "a"*64, "b"*64, self.uid):
            self.assertNotIn(secret, brief)
        context = json.loads(brief.splitlines()[-1])
        self.assertEqual([s["source"] for s in context["tracks"][1]["clips"]], ["L1", "L2", "L1"])
        self.assertEqual(context["tracks"][2]["clips"][0]["source"], "M1")
        self.assertEqual([context["sources"][key]["frames"] for key in ("S1", "L1", "L2")], [120, 150, 36])
        add = dict(op="add", source="L1", at=32, start=124, end=150, track="v2")
        split = dict(op="split", track="v2", index=0, frame=3)
        clips = self.manual(add, split)["tracks"][1]["clips"]
        self.assertEqual(clips[-1], dict(refs[0], at=32, start=124, end=150))
        self.assertEqual(clips[1], dict(refs[0], at=3, start=3, end=8))
        for invalid in [dict(add, source="L2"), dict(add, source="L3"),
                        dict(add, film="other"), dict(add, source="other")]:
            with self.assertRaises(ValueError):
                self.manual(invalid)
        self.assertEqual({c.args[0] for c in library.resolve.call_args_list}, set(films))

    def test_original_indices_and_track_routing(self):
        first, second, sound = self.manual(
            dict(op="remove", track="v1", index=0),
            dict(op="clip", track="v1", index=1, to="v2", at=12, end=72, opacity=.5),
            dict(op="add", track="v2", at=0, source="S1", start=0, end=12),
            dict(op="add", track="a1", at=72, source="M1", start=0, end=12)
        )["tracks"]
        self.assertEqual(first["clips"], [])
        self.assertEqual(second["clips"], [dict(at=0, shot=1, start=0, end=12),
                                          dict(at=12, shot=1, start=48, end=72, opacity=.5)])
        self.assertEqual(sound["clips"][-1], dict(at=72, media=self.uid, start=0, end=12))

    def test_split_matches_editor(self):
        self.data["tracks"][0]["clips"][1].update(transition="dip", duration=24)
        self.data["tracks"][2]["clips"][0].update(fadeIn=32, fadeOut=40)
        video, _, sound = self.manual(dict(op="split", track="v1", index=1, frame=36),
                                      dict(op="split", track="a1", index=0, frame=24))["tracks"]
        self.assertEqual(video["clips"][1]["duration"], 12)
        self.assertEqual(video["clips"][2], dict(at=36, shot=1, start=60, end=96))
        self.assertEqual(sound["clips"][0], dict(media=self.uid, at=0, start=0, end=24, fadeIn=24))
        self.assertEqual(sound["clips"][1], dict(media=self.uid, at=24, start=24, end=72, fadeOut=40))

    def test_take_survives_edit_and_split_without_sending_camera_data(self):
        take = dict(id="c"*32, edit={"keys": {"72": [1, 2, 3, 0, 0, 0, 47.125, 0]}})
        self.data["tracks"][0]["clips"][1]["take"] = take
        brief = self.director.brief(self.data)["prompt"]
        for secret in (take["id"], "47.125", '"take"', '"keys"'):
            self.assertNotIn(secret, brief)
        moved = self.manual(dict(op="clip", track="v1", index=1, to="v2", at=2))
        self.assertEqual(moved["tracks"][1]["clips"][0]["take"], take)
        result = self.manual(dict(op="split", track="v1", index=1, frame=36))
        _, left, right = result["tracks"][0]["clips"]
        self.assertEqual(left["take"], take)
        self.assertNotEqual(right["take"]["id"], take["id"])
        self.assertEqual(right["take"]["edit"], take["edit"])
        self.assertIsNot(left["take"]["edit"], right["take"]["edit"])
        with self.assertRaisesRegex(ValueError, "Unsupported"):
            self.manual(dict(op="clip", track="v1", index=1, take=take))

    def test_answer_without_a_proposal(self):
        self.assertEqual(self.manual(), dict(summary="Proposal", changes=[], master=1, tracks=self.data["tracks"]))

    def test_locked_sources_and_destinations(self):
        self.data["tracks"][0]["locked"] = self.data["tracks"][1]["locked"] = True
        for item in [dict(op="track", track="v1", mute=True),
                     dict(op="split", track="v1", index=0, frame=8),
                     dict(op="add", track="v2", source="S1", at=72, start=0, end=12)]:
            with self.assertRaisesRegex(ValueError, "locked"):
                self.manual(item)
        self.data["tracks"][0]["locked"] = False
        with self.assertRaisesRegex(ValueError, "locked"):
            self.manual(dict(op="clip", track="v1", index=0, to="v2"))

    def test_validate_context_before_provider(self):
        with patch("studio_edit.run_model") as runner:
            for bad in [dict(index=True), dict(frame=-1), dict(prompt=" "), dict(index=2),
                        dict(prompt="a"*2001), dict(track="missing"), dict(master=3),
                        dict(history=[dict(self.data["history"][0], extra=1)]),
                        dict(history=self.data["history"]*5)]:
                with self.subTest(bad=bad), self.assertRaises(ValueError):
                    self.director.suggest(dict(self.data, **bad))
            runner.assert_not_called()

    def test_no_untrusted_operations_and_atomic_failure(self):
        original = json.dumps(self.data)
        for text in ["not JSON", "[]", "{}", "x"*33000, '{"summary":"x","ops":[1]}']:
            with self.assertRaises(ValueError):
                self.director.import_reply(dict(self.data, reply=text))
        clip = dict(op="clip", track="v1", index=1)
        for item in [dict(clip, at=12), dict(clip, at="48"), dict(clip, index=True, at=72),
                     dict(clip, transition="wipe"), dict(clip, duration=50, transition="dip"),
                     dict(clip, to="a1"), dict(clip, gain=2), dict(clip, opacity=-1),
                     dict(clip, end=122), dict(clip, media=self.uid), dict(clip, shot=1),
                     dict(op="track", track="v1", locked=False),
                     dict(op="track", track="a1", pan=2),
                     dict(op="split", track="v1", index=0, frame=24),
                     dict(op="add", track="v2", source="M1", at=0, start=0, end=12),
                     dict(op="master", gain=True), dict(op="master", gain=float("nan")),
                     dict(op="run", command="ignored")]:
            with self.subTest(item=item), self.assertRaises(ValueError):
                self.manual(dict(op="track", track="a1", mute=True), item)
            self.assertEqual(original, json.dumps(self.data))
        with self.assertRaises(ValueError):
            self.manual(dict(clip, opacity=.5), dict(clip, at=48))


if __name__ == "__main__":
    unittest.main()

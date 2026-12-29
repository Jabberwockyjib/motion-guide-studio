"""Local integration checks. Never invoke an external provider."""
import http.client
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import camera_studio as studio


class StudioRoutes(unittest.TestCase):
    def setUp(self):
        deny_cli = patch("studio_director.subprocess.run", side_effect=AssertionError("Unexpected CLI invocation"))
        deny_cli.start()
        self.addCleanup(deny_cli.stop)
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.project = Mock(name="test", plan=root / "camera-path.json", lock=threading.Lock(),
                            signature=dict(film="test", version=1, source="rev"),
                            shots={"1": dict(shot=1, name="Test", frames=12, first=0)},
                            meta={"fps": 24}, preferences={}, outputs={})
        self.project.name = "test"
        self.project.path.return_value = [[i, 2, 10, i, 1, 0, 35, 0] for i in range(12)]
        cache = patch.object(studio.guide, 'cache', root)
        cache.start()
        self.addCleanup(cache.stop)
        server = ThreadingHTTPServer(("127.0.0.1", 0), studio.handler_for(self.project, 1))
        self.port = server.server_port
        self.origin = "http://127.0.0.1:%d" % self.port
        self.addCleanup(server.server_close)
        thread = threading.Thread(target=server.serve_forever, args=(.02,), daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)

    def call(self, url, body=None, status=200, **headers):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        fields = {"Origin": self.origin, "Content-Type": "application/json", **headers}
        if body is not None and not isinstance(body, bytes):
            body = json.dumps(body).encode()
        try:
            connection.request("GET" if body is None else "POST", "/" + url, body, fields)
            response = connection.getresponse()
            raw = response.read()
            self.assertEqual(response.status, status, raw[:250])
            if status == 200:
                return json.loads(raw)
            return raw
        finally:
            connection.close()

    def test_director_requests_are_same_origin_and_draft_only(self):
        data = dict(shot=1, start=0, end=11, frame=6, edit=None, locked=[0, 11],
                    provider="claude", prompt="Pull back")
        reply = json.dumps(dict(summary="Pull back", keys=[dict(frame=6, dolly=1.2)]))
        with patch("studio_director.run_model", return_value=reply) as runner:
            self.call("api/director", data, 403, Origin="https://example.org")
            self.assertIn("Pull back", self.call("api/director/brief", data)["prompt"])
            manual = self.call("api/director/import", dict(data, reply=reply))
            runner.assert_not_called()
            generated = self.call("api/director", data)
            self.assertEqual(generated, manual)
            self.assertEqual(generated["edit"]["keys"]["6"][2], 12)
            runner.assert_called_once()
            self.project.save.assert_not_called()
            self.project.export.assert_not_called()

    def test_an_edit_proposal_is_a_draft_until_saved(self):
        cut = self.call("api/timeline")
        video = cut["tracks"][0]
        video["clips"] = [dict(shot=1, at=0, start=0, end=12)]
        context = dict(tracks=cut["tracks"], master=1, frame=6, track=video["id"], index=0,
                       provider="claude", history=[], prompt="Set the master to half.")
        with patch("studio_edit.run_model", return_value=json.dumps(dict(
                summary="Lowered master.", ops=[dict(op="master", gain=.5)]))) as runner:
            self.call("api/edit", context, 403, Origin="https://example.org")
            self.assertIn(context["prompt"], self.call("api/edit/brief", context)["prompt"])
            runner.assert_not_called()
            edit = self.call("api/edit", context)
            runner.assert_called_once()
        self.assertEqual(edit["master"], .5)
        self.assertEqual(self.call("api/timeline")["master"], 1)
        self.call("api/timeline/save", dict(edit, revision=""))
        self.assertEqual(self.call("api/timeline")["master"], .5)
        self.call("api/timeline/save", dict(edit, revision=""), 400)
        self.call("api/sequence/save", dict(clips=[], revision=""), 400)

    def test_linked_camera_endpoints_only_serve_explicit_links(self):
        child = Mock()
        child.name = "coast"
        child.meta = dict(fps=24)
        child.signature = dict(source="e"*64)
        child.preferences = {}
        child.shots = {"1": dict(shot=1, name="Another angle", first=0, frames=8)}
        child.plan = studio.guide.root / "films/coast/camera-path.json"
        child.read.return_value = ({}, "")
        child.path.return_value = [[1, 2, 3]]
        child.save.return_value = dict(revision="saved")
        body = dict(film="coast")
        with patch("studio_library.FilmLibrary._load", return_value=child) as build:
            self.call("api/films/link", body, 403, Origin="https://example.org")
            self.call("api/films/coast/path/1", status=400)
            self.call("api/films/coast/save", dict(edits={}, revision=""), 400)
            build.assert_not_called()
        with patch("studio_library.FilmLibrary._load", autospec=True,
                   side_effect=lambda lib, name, digest: lib.loaded.setdefault(name, child)):
            self.assertEqual(self.call("api/films/link", body)["shots"][0]["frames"], 8)
            self.assertEqual(self.call("api/films/coast/path/1"), [[1, 2, 3]])
            self.assertEqual(self.call("api/films/coast/save", dict(edits={}, revision=""))["revision"], "saved")
            child.save.assert_called_once_with({}, "")
            self.project.save.assert_not_called()
            self.call("api/films/coast/timeline", status=404)

    def test_sequence_revision_and_private_media(self):
        data = dict(clips=[dict(shot=1, start=2, end=8)], revision="")
        self.call("api/sequence/save", data, 403, Origin="null")
        self.assertEqual(self.call("api/sequence")["clips"], [])
        saved = self.call("api/sequence/save", data)
        self.call("api/sequence/save", data, 400)
        self.assertEqual(self.call("api/sequence"), dict(data, media=[], revision=saved["revision"]))
        media = self.project.plan.parent / "studio-sequences" / "test" / "24"
        media.mkdir(parents=True)
        asset = "b" * 32
        (media / (asset + ".mp4")).write_bytes(b"123456789")
        self.assertEqual(self.call("media/" + asset, status=206, Range="bytes=2-4"), b"345")
        self.call("media/../camera-path.json", status=404)
        self.call("api/sequence/import", b"invalid", 403, Origin="null")
        self.call("api/sequence/import", b"invalid", 400,
                  **{"X-Filename": "..%2Ftest.mp4", "Content-Type": "application/octet-stream"})
        self.assertFalse(self.project.plan.exists())


if __name__ == "__main__":
    unittest.main()

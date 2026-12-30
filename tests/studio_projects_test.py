"""Project snapshots through a real loopback editor and an isolated Mac checkout."""
from contextlib import contextmanager
import http.client
from io import BytesIO
import json
from pathlib import Path
import shutil
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
import wave

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import camera_studio as studio
import guide
import mac_guide
from studio_projects import Workspace, prompts, recent, write_set
from studio_sequence import migrate


class ProjectFiles(unittest.TestCase):
    def test_reject_unsafe_ids_and_malformed_records(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(guide, "root", Path(temp)):
            for key in ("../films", "a/b", "..", "", "/tmp", "a" * 65, None, 3):
                with self.subTest(key=key), self.assertRaises(ValueError):
                    Workspace(key)
            book = Workspace("local")
            book.path.mkdir(parents=True)
            (book.path / "project.json").write_text(json.dumps(dict(
                version=1, film="../bad", name="Outside", films={"../bad": "a"*64})))
            with self.assertRaises(ValueError):
                book.verify()
            (book.path.parent / "link").symlink_to(book.path, target_is_directory=True)
            with self.assertRaises(ValueError):
                Workspace("link")
            self.assertEqual(recent(), [])
        valid = dict(kind="Edit", label="Fade", text="Fade the incoming shot.")
        for bad in (None, [valid] * 501, [{}], [dict(valid, text=" ")],
                    [dict(valid, kind="Run")], [dict(valid, text="x" * 10001)]):
            with self.assertRaises(ValueError):
                prompts(bad)

    def test_failed_replace_restores_previous_documents(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)
            (path / "timeline.json").write_bytes(b"old")
            (path / "blocked").mkdir()
            with self.assertRaises(OSError):
                write_set(path, {"timeline.json": b"new", "Prompts.json": b"[]", "blocked": b"x"})
            self.assertEqual((path / "timeline.json").read_bytes(), b"old")
            self.assertFalse((path / "Prompts.json").exists())


@contextmanager
def checkout():
    """Copy only the public starter and engine. All writes land in a temporary tree."""
    with tempfile.TemporaryDirectory(prefix="Studio project ") as temp:
        root = Path(temp).resolve()
        engine = root / "engine"
        shutil.copytree(guide.engine, engine)
        builder = shutil.copy2(mac_guide.__file__, root / "mac_guide.py")
        for film in ("host", "guest"):
            folder = root / "films" / film
            folder.mkdir(parents=True)
            # A nested header must be copied for a cold rebuild to succeed.
            (folder / "includes").mkdir()
            shutil.copy2(guide.films / "starter" / "film.cpp", folder / "includes" / "move.hpp")
            (folder / "film.cpp").write_text('#include "includes/move.hpp"\n')
        with patch.multiple(guide, root=root, films=root / "films", cache=root / ".build",
                            engine=engine, out=root / "renders"), \
                patch.multiple(mac_guide, __file__=str(builder), FLAGS=[*mac_guide.FLAGS[:-1], engine]), \
                patch.object(studio, "LOCAL", root / "camera-studio.local.json"):
            yield root


@unittest.skipUnless(sys.platform == "darwin", "Studio uses the Mac compiler")
class ProjectHTTP(unittest.TestCase):
    @contextmanager
    def server(self, project):
        handler = studio.handler_for(project, 1)
        with studio.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            self.port = server.server_port
            thread = threading.Thread(target=server.serve_forever, args=(.02,), daemon=True)
            thread.start()
            try:
                yield
            finally:
                server.shutdown()
                thread.join()

    def call(self, url, body=None, status=200, **headers):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=90)
        fields = {"Origin": f"http://127.0.0.1:{self.port}", "Content-Type": "application/json", **headers}
        if body is not None and not isinstance(body, bytes):
            body = json.dumps(body).encode()
        try:
            conn.request("GET" if body is None else "POST", url, body, fields)
            response = conn.getresponse()
            raw = response.read()
            self.assertEqual(response.status, status, (url, raw[:250]))
            return json.loads(raw) if raw and response.getheader("Content-Type") == "application/json" else raw
        finally:
            conn.close()

    def test_save_copy_reopen_and_guard_revisions(self):
        with checkout() as root:
            host = studio.Project("host", renderer="cpu")
            with self.server(host):
                data, saved, movie = self.snapshot(host)
            book = Workspace(saved["id"])
            self.assertEqual(book.path, root / "Projects" / "train-study")
            self.assertEqual(set(book.verify()["films"]), {"host", "guest"})
            self.assertTrue((book.path / "Open Project.command").stat().st_mode & 0o100)
            # Remove the original films, builds, import cache and prior movies
            # from their configured locations. Reopen through a fresh server.
            for path in (guide.films, guide.cache, guide.out):
                path.rename(root / ("old-" + path.name))
                path.mkdir()
            with self.server(host):
                self.call(saved["url"] + "api/project", status=404)
                opened = self.call("/api/projects/open", dict(id=saved["id"]))
                self.assertEqual(opened["url"], saved["url"])
                self.check_reopened(book, data, saved, movie)
                self.check_conflicts(book, data, saved)
                source = book.film_folder("guest") / "includes" / "move.hpp"
                source.write_text("// changed")
                with patch.object(studio, "build_bridge") as build:
                    self.call("/api/projects/open", dict(id=saved["id"]), 400)
                    build.assert_not_called()

    def snapshot(self, host):
        linked = self.call("/api/films/link", dict(film="guest"))

        def edit(lens):
            pose = host.path("1")[2][:]
            pose[6] = lens
            return {"keys": {"2": pose}, "ease": "smooth"}

        cameras = {film: dict(edits={"1": edit(mm)}, revision="")
                   for film, mm in (("host", 30), ("guest", 46))}
        main = dict(shot=1, start=2, end=6)
        angle = dict(main, film="guest", source=linked["source"])
        tracks = migrate([main, angle, dict(angle, take=dict(id="7"*32, edit=edit(64)))])
        cut = dict(tracks=tracks, master=.75, revision="")
        result = self.call("/api/timeline/render", dict(
            cut, edits=cameras["host"]["edits"], linkedEdits={"guest": cameras["guest"]["edits"]}))
        movie = Path(result["path"])
        sound = BytesIO()
        with wave.open(sound, "wb") as wav:
            wav.setparams((1, 2, 48000, 24000, "NONE", "none"))
            wav.writeframes(b"\0\0" * 24000)
        for track, filename, raw in zip(tracks, ["Preview.mp4", "Sound.wav"],
                                        [movie.read_bytes(), sound.getvalue()]):
            item = self.call("/api/sequence/import", raw, **{
                "X-Filename": filename, "Content-Type": "application/octet-stream"})
            track["clips"].append(dict(media=item["id"], at=12, start=0, end=6))
        data = dict(name="Train study", cameras=cameras, cut=cut,
                    prompts=[dict(kind="Camera", text="Move closer.", label="Second angle")])
        self.call("/api/projects/save", data, 403, Origin="null")
        self.call("/api/projects/open", dict(id="../host"), 400)
        self.call("/api/projects/save", dict(data, prompts=[{"kind": "Bad"}]), 400)
        self.assertEqual(recent(), [])
        saved = self.call("/api/projects/save", data)
        self.call("/api/projects/save", data, 400)
        self.assertFalse(host.plan.exists())
        self.assertFalse((host.folder / "timeline.json").exists())
        self.assertFalse((guide.films / "guest" / "camera-path.json").exists())
        book = Workspace(saved["id"])
        for track, name, raw in zip(tracks, ["Video", "Audio"], [movie.read_bytes(), sound.getvalue()]):
            originals = book.path / "Media" / name / track["clips"][-1]["media"]
            self.assertEqual([p.read_bytes() for p in originals.iterdir()], [raw])
        return data, saved, movie.read_bytes()

    def check_reopened(self, book, data, saved, movie):
        base = saved["url"]
        info = self.call(base + "api/project")
        self.assertEqual(info["workspace"]["prompts"], data["prompts"])
        self.assertEqual(info["workspace"]["revision"], saved["revision"])
        self.assertEqual(info["edits"], data["cameras"]["host"]["edits"])
        cut = self.call(base + "api/timeline")
        self.assertNotIn("warning", cut)
        self.assertEqual(cut["tracks"], data["cut"]["tracks"])
        self.assertEqual(cut["revision"], saved["timeline"])
        self.assertEqual(cut["films"][0]["edits"], data["cameras"]["guest"]["edits"])
        library = self.call(base + "api/projects")
        self.assertEqual(library["recent"][0]["id"], book.key)
        files = {item["kind"]: item for item in library["files"]}
        self.assertEqual(set(files), {"video", "audio", "export"})
        for kind in ("video", "audio"):
            self.assertEqual(len(self.call(base + files[kind]["url"], status=206, Range="bytes=0-3")), 4)
        self.assertEqual(self.call(base + files["export"]["url"]), movie)
        output = book.path / "Exports" / files["export"]["name"]
        meta = json.loads(output.with_suffix(".json").read_bytes())
        self.assertEqual(meta["mp4_sha256"], guide.digest(output))
        self.assertEqual(meta["tracks"][0]["clips"][2]["take"], cut["tracks"][0]["clips"][2]["take"])

    def check_conflicts(self, book, data, saved):
        url = saved["url"] + "api/projects/save"
        update = dict(data, id=book.key, revision=saved["revision"], prompts=[])
        for film, rev in saved["cameras"].items():
            update["cameras"][film]["revision"] = rev
        self.call(url, update, 400)  # old timeline
        update["cut"]["revision"] = saved["timeline"]
        bad = dict(update["cameras"], guest=dict(edits={}, revision="old"))
        self.call(url, dict(update, cameras=bad), 400)
        self.assertEqual(book.info()["prompts"], data["prompts"])
        accepted = self.call(url, update)
        self.assertNotEqual(accepted["revision"], saved["revision"])
        self.call(url, dict(update, prompts=data["prompts"]), 400)
        copy = self.call(url, dict(data, name="Study copy"))
        self.assertNotEqual(copy["id"], book.key)
        copied = Workspace(copy["id"])
        self.assertEqual(copied.info()["prompts"], data["prompts"])
        for folder in ("Exports", "Media"):
            files = [file for file in (book.path / folder).rglob("*") if file.is_file()]
            self.assertTrue(files)
            for file in files:
                self.assertEqual(guide.digest(copied.path / file.relative_to(book.path)), guide.digest(file))
        self.assertEqual(book.info()["prompts"], [])

    def test_reference_files_and_new_links_stay_in_project(self):
        with checkout() as root:
            host = studio.Project("host", renderer="cpu")
            with self.server(host):
                saved = self.call("/api/projects/save", dict(name="Second", cameras=dict(host=dict(edits={}))))
                base = saved["url"]
                headers = {"Content-Type": "application/octet-stream"}
                for bad in ["../outside.txt", "run.command", ".hidden.txt"]:
                    self.call(base+"api/projects/reference", b"bad", 400, **headers, **{"X-Filename": bad})
                headers["X-Filename"] = "Draft%20notes.txt"
                self.call(base+"api/projects/reference", b"Script", **headers)
                self.call(base+"api/projects/reference", b"No overwrite", 400, **headers)
                info = self.call(base+"api/films/link", dict(film="guest"))
                self.assertEqual(info["bookUpdate"]["previous"], saved["revision"])
                workspace = Workspace(saved["id"])
                self.assertEqual(workspace.verify()["films"]["guest"], info["source"])
                self.assertEqual((workspace.path/"References"/"Draft notes.txt").read_bytes(), b"Script")
                library = self.call(base+"api/projects")
                self.assertEqual(library["files"][0], dict(kind="reference", name="Draft notes.txt", size=6))
                saved = self.call(base+"api/projects/save", dict(name="Other", cameras=dict(host=dict(edits={}))))
                copied = Workspace(saved["id"])
                self.assertEqual((copied.path/"References"/"Draft notes.txt").read_bytes(), b"Script")


if __name__ == "__main__":
    unittest.main()

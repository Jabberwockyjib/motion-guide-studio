"""Only explicitly linked, revision-matched local C++ films may run."""
from pathlib import Path
from types import SimpleNamespace
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import guide
from studio_library import FilmLibrary, film_digest


class LocalLibrary(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        locations = patch.multiple(guide, root=root, films=root / "films", cache=root / ".build",
                                   engine=root / "engine")
        locations.start()
        self.addCleanup(locations.stop)
        self.folder = guide.films / "second"
        self.folder.mkdir(parents=True)
        guide.engine.mkdir()
        for f in (guide.engine / "scene.hpp", guide.engine / "film.hpp", self.folder / "film.cpp"):
            f.write_text("// source")
        self.source = film_digest(self.folder)
        self.host = SimpleNamespace(name="host", renderer="auto", meta=dict(fps=24))
        self.child = SimpleNamespace(name="second", meta=dict(fps=24), signature=dict(source=self.source),
                                     read=Mock(return_value=({}, "")))
        self.build = Mock(return_value=self.child)
        self.library = FilmLibrary(self.host, self.build)

    def test_no_build_during_listing_or_unapproved_resolution(self):
        (guide.films / "alias").symlink_to(self.folder, target_is_directory=True)
        self.assertEqual(self.library.names(), ["second"])
        for name in ["../second", "/tmp", "host", "SECOND", 1, "alias", "missing"]:
            with self.assertRaises(ValueError):
                self.library.link(name)
        with self.assertRaisesRegex(ValueError, "reconnect"):
            self.library.resolve("second", self.source)
        with self.assertRaises(ValueError):
            self.library.get("second")
        self.build.assert_not_called()

    def test_link_and_reopen_cache_by_revision(self):
        self.assertIs(self.library.link("second"), self.child)
        self.assertIs(self.library.resolve("second", self.source), self.child)
        self.build.assert_called_once_with("second", "auto")
        reopened = FilmLibrary(self.host, self.build)
        self.assertIs(reopened.resolve("second", self.source), self.child)
        self.assertEqual(self.build.call_count, 2)
        (self.folder / "detail.hpp").write_text("// added")
        with self.assertRaisesRegex(ValueError, "mismatch"):
            reopened.resolve("second", self.source)
        with self.assertRaisesRegex(ValueError, "reconnect"):
            FilmLibrary(self.host, self.build).resolve("second", film_digest(self.folder))
        self.assertEqual(self.build.call_count, 2)

    def test_incompatible_fps_or_camera_never_registers(self):
        self.child.meta["fps"] = 30
        with self.assertRaisesRegex(ValueError, "30 fps"):
            self.library.link("second")
        self.child.meta["fps"] = 24
        self.child.read.side_effect = ValueError("Old camera plan")
        with self.assertRaisesRegex(ValueError, "Old camera plan"):
            self.library.link("second")
        self.assertFalse(self.library.loaded)
        self.assertFalse(self.library.approved.exists())

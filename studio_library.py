"""A local library of C++ film projects used as live Sequence sources."""
import re
import threading

import guide


def film_digest(folder):
    sources = [p for p in folder.rglob("*") if p.is_file()
               and p.suffix.lower() in (".cpp", ".h", ".hpp", ".inc", ".inl", ".hxx")]
    return guide.key([*sources, guide.engine / "scene.hpp", guide.engine / "film.hpp"], folder)


class FilmLibrary:
    """Link named projects from this checkout. No browser uploads of native code.

    Opening a saved timeline may only rebuild a film revision this user already
    linked locally. A new checkout or a new source digest requires a manual link.
    """
    def __init__(self, host, build, workspace=None):
        self.workspace = workspace
        self.host = host
        self.build = build
        self.loaded = {}
        self.mutex = threading.Lock()
        self.approved = guide.cache / "linked-films" / host.name

    def _folder(self, name):
        if not isinstance(name, str) or name == self.host.name:
            raise ValueError("Choose another C++ film.")
        folder = guide.namecheck(name)
        if self.workspace:
            folder = self.workspace.film_folder(name, fallback=True)
        entry = folder / "film.cpp"
        if folder.is_symlink() or entry.is_symlink() or not entry.is_file():
            raise ValueError(f"Missing local source films/{name}/film.cpp.")
        return folder

    def names(self):
        available = []
        folders = set(guide.films.glob("*"))
        if self.workspace:
            folders.update((self.workspace.path / "films").iterdir())
        for folder in sorted(folders):
            try:
                self._folder(folder.name)
                available.append(folder.name)
            except ValueError:
                continue
        return sorted(set(available))

    def _load(self, name, digest):
        if name in self.loaded:
            candidate = self.loaded[name]
        else:
            candidate = self.build(name, self.host.renderer)
        if candidate.signature["source"] != digest:
            raise ValueError(f"{name} changed. Restart Camera Studio before linking this film.")
        if candidate.meta["fps"] != self.host.meta["fps"]:
            raise ValueError(f"{name} runs at {candidate.meta['fps']} fps. "
                             f"Link a {self.host.meta['fps']} fps film or import a rendered video.")
        candidate.read()  # Check its saved camera plan before exposing it.
        self.loaded[name] = candidate
        return candidate

    def link(self, name):
        """The explicit Link film action authorizes one local C++ revision."""
        with self.mutex:
            digest = film_digest(self._folder(name))
            if self.workspace:
                self.workspace.capture(name, digest)
            candidate = self._load(name, digest)
            self.approved.mkdir(parents=True, exist_ok=True)
            (self.approved / digest).touch(exist_ok=True)
            return candidate

    def resolve(self, name, source):
        """Validate references without ever building a new or changed revision."""
        if not isinstance(source, str) or not re.fullmatch("[a-f0-9]{64}", source):
            raise ValueError("Invalid linked C++ revision.")
        with self.mutex:
            if film_digest(self._folder(name)) != source:
                raise ValueError(f"Source mismatch for {name}. Restore the linked C++ revision.")
            if name not in self.loaded:
                if not (self.approved / source).is_file():
                    raise ValueError(f"Use Link C++ film to reconnect {name} on this Mac.")
                try:
                    return self._load(name, source)
                except RuntimeError as error:
                    raise ValueError(f"Cannot reopen {name}. Check the local build.") from error
            return self.get(name, source)

    def get(self, name, source=None):
        # A geometry/camera URL cannot compile a new film.
        candidate = self.loaded.get(name)
        if not candidate or source is not None and candidate.signature["source"] != source:
            raise ValueError("Link this C++ film before opening a shot.")
        return candidate

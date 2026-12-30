"""Local project folders. Opening trusted C++ sources is always an explicit action."""
from contextlib import ExitStack
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile
import threading

import guide
from studio_library import film_digest

WRITER = threading.RLock()
REFERENCE = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".pdf", ".txt", ".md"}
SOURCE = {".cpp", ".h", ".hpp", ".inc", ".inl", ".hxx"}
LAUNCHER = '''#!/bin/zsh
cd -- "${0:A:h}" || exit 1
project="${PWD:t}"
cd ../.. || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
exec python3 camera_studio.py --project "$project" --sequence
'''


def encode(data):
    return (json.dumps(data, indent=2, ensure_ascii=False, allow_nan=False) + "\n").encode()


def revision(raw):
    return hashlib.sha256(raw).hexdigest()


def location(key):
    if not isinstance(key, str) or not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,63}", key):
        raise ValueError("Choose a project from the list.")
    base = guide.root / "Projects"
    if base.is_symlink() or (base / key).is_symlink():
        raise ValueError("Use a local project folder without symbolic links.")
    return base / key


def title(value):
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= 64 or not value.isprintable():
        raise ValueError("Give the project a name up to 64 characters.")
    return value.strip()


def prompts(items):
    if not isinstance(items, list) or len(items) > 500:
        raise ValueError("Save up to 500 prompts per project.")
    for item in items:
        if (not isinstance(item, dict) or item.keys() != {"kind", "text", "label"}
                or item["kind"] not in ("Camera", "Edit", "Video", "Audio", "Image", "Note")
                or not isinstance(item["text"], str) or not 1 <= len(item["text"].strip()) <= 10000
                or len(item["text"]) > 10000 or not isinstance(item["label"], str)
                or len(item["label"]) > 128):
            raise ValueError("Check the prompt type, label and text.")
    return items


def check_tree(path):
    if path.is_symlink() or any(p.is_symlink() for p in path.rglob("*")):
        raise ValueError("Remove symbolic links from the project before using it.")


def copy_sources(folder, dest, digest):
    check_tree(folder)
    for p in folder.rglob("*"):
        if p.is_file() and p.suffix.lower() in SOURCE:
            target = dest / p.relative_to(folder)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(p, target)
    if not (dest / "film.cpp").is_file() or film_digest(dest) != digest:
        raise ValueError(f"The source for {folder.name} changed. Reopen the film before copying.")


class Workspace:
    def __init__(self, key):
        self.key = key
        self.path = location(key)

    def read(self):
        raw = (self.path / "project.json").read_bytes()
        data = json.loads(raw)
        if (not isinstance(data, dict) or data.get("version") != 1 or not isinstance(data.get("films"), dict)
                or not isinstance(data.get("film"), str) or data["film"] not in data["films"]
                or len(data["films"]) > 500):
            raise ValueError("Invalid project file.")
        title(data["name"])
        for name, digest in data["films"].items():
            guide.namecheck(name)
            if not isinstance(digest, str) or not re.fullmatch("[a-f0-9]{64}", digest):
                raise ValueError("Invalid project source.")
        return data, revision(raw + (self.path / "Prompts.json").read_bytes())

    def register(self, owner):
        # A linked film must reopen on another Mac even when the user next
        # saves just the sequence. Never grant trust via a GET or project list.
        with WRITER:
            data, previous = self.read()
            digest = owner.signature["source"]
            if data["films"].get(owner.name) != digest:
                data["films"][owner.name] = digest
                if len(data["films"]) > 500:
                    raise ValueError("This project already has 500 films.")
                write_set(self.path, {"project.json": encode(data)})
            return dict(previous=previous, revision=self.read()[1])

    def film_folder(self, name, fallback=False):
        original = guide.namecheck(name)
        folder = self.path / "films" / name
        if (self.path / "films").is_symlink() or folder.is_symlink():
            raise ValueError("Use a local C++ source folder.")
        return original if fallback and not folder.exists() else folder

    def capture(self, name, digest):
        """A later Link film also gets a private working copy, including its initial path."""
        dest = self.film_folder(name)
        if dest.exists():
            return
        original = guide.namecheck(name)
        with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
            folder = Path(tmp) / name
            copy_sources(original, folder, digest)
            plan = original / "camera-path.json"
            if plan.is_file():
                shutil.copy2(plan, folder / plan.name)
            folder.rename(dest)

    def verify(self):
        check_tree(self.path)
        data, _ = self.read()
        for name, digest in data["films"].items():
            folder = self.film_folder(name)
            if not (folder / "film.cpp").is_file() or film_digest(folder) != digest:
                raise ValueError(f"Restore the saved C++ revision for {name} before opening this project.")
        return data

    def info(self):
        data, rev = self.read()
        return dict(id=self.key, name=data["name"], folder=str(self.path), revision=rev, selection=data.get("selection"),
                    prompts=prompts(json.loads((self.path / "Prompts.json").read_bytes())))

    def add_reference(self, stream, size, name):
        if (not name or len(name.encode()) > 250 or not name.isprintable() or name.startswith(".")
                or "/" in name or chr(92) in name or Path(name).suffix.lower() not in REFERENCE
                or not 0 < size <= 32 * 1024 * 1024):
            raise ValueError("Choose a reference image, PDF or text file up to 32 MiB.")
        folder = self.path / "References"
        if folder.is_symlink():
            raise ValueError("Use a local References folder.")
        folder.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=folder) as tmp:
            path = Path(tmp) / name
            with path.open("wb") as file:
                while size:
                    block = stream.read(min(1048576, size))
                    if not block:
                        raise ValueError("Incomplete reference file.")
                    file.write(block)
                    size -= len(block)
            with WRITER:
                dest = folder / name
                if dest.exists() or dest.is_symlink():
                    raise ValueError(f"{name} already exists. Choose a different filename.")
                path.rename(dest)

    def configure(self, sequence):
        sequence.folder = self.path / "Media" / "Playback"
        sequence.originals = self.path / "Media"
        sequence.plan = self.path / "timeline.json"
        sequence.export_folder = sequence.project.exports / "camera-takes"


def recent():
    base = guide.root / "Projects"
    if not base.is_dir() or base.is_symlink():
        return []
    rows = []
    for folder in base.iterdir():
        try:
            workspace = Workspace(folder.name)
            doc = folder / "project.json"
            if doc.is_symlink() or not doc.is_file():
                continue
            data, _ = workspace.read()
            rows.append(dict(id=workspace.key, name=data["name"], film=data["film"],
                             count=len(data["films"]), updated=doc.stat().st_mtime))
        except (OSError, ValueError, TypeError, KeyError):
            continue
    return sorted(rows, key=lambda row: -row["updated"])


def exports(project, workspace):
    # Include existing movies of the main film and linked renders made in this session.
    # Do not pull in other projects' exports from the same linked films.
    root = workspace.path / "Exports" if workspace else guide.out
    folder = root if workspace else root / project.name
    movies = set(project.outputs.values())
    for pattern in ("*/*.mp4", "*/camera-takes/*.mp4") if workspace else ("*.mp4", "camera-takes/*.mp4"):
        movies.update(folder.glob(pattern))
    for movie in sorted(movies, reverse=True):
        if (movie.is_file() and movie.suffix == ".mp4" and movie.is_relative_to(root)
                and movie.resolve() == movie and root in movie.parents):
            yield movie, movie.relative_to(root)


def inventory(project, sequence, workspace):
    files = []
    if workspace:
        for ref in sorted((workspace.path / "References").glob("*")):
            if ref.is_file() and ref.resolve() == ref and ref.suffix.lower() in REFERENCE:
                files.append(dict(kind="reference", name=ref.name, size=ref.stat().st_size))
    for item in sequence.media().values():
        files.append(dict(kind=item["kind"], name=item["name"], frames=item["frames"],
                          audio=item["audio"], url=("media/" if item["kind"] == "video" else "audio/") + item["id"]))
    for movie, rel in exports(project, workspace):
        token = revision(str(rel).encode()) + ".mp4"
        project.outputs[token] = movie
        files.append(dict(kind="export", name=str(rel), size=movie.stat().st_size, url="movies/" + token))
    return dict(recent=recent(), files=files)


def collect(path, project, sequence, workspace, owners, media):
    for owner in owners.values():
        copy_sources(owner.folder, path / "films" / owner.name, owner.signature["source"])
    for name in ("Media/Playback", "Media/Video", "Media/Audio", "Exports"):
        (path / name).mkdir(parents=True, exist_ok=True)
    references = workspace.path / "References" if workspace else None
    if references and references.is_dir():
        check_tree(references)
        shutil.copytree(references, path / "References")
    else:
        (path / "References").mkdir()
    for uid, item in media.items():
        for suffix in [".json"] + ([".mp4"] if item["kind"] == "video" else []) + ([".wav"] if item["audio"] else []):
            src = sequence._asset(uid, suffix)
            shutil.copy2(src, path / "Media/Playback" / src.name)
        group = "Video" if item["kind"] == "video" else "Audio"
        original = sequence.originals / group / uid
        if original.is_dir():
            check_tree(original)
            shutil.copytree(original, path / "Media" / group / uid)
    for movie, rel in exports(project, workspace):
        dest = path / "Exports" / rel
        dest.parent.mkdir(exist_ok=True, parents=True)
        shutil.copy2(movie, dest)
        metadata = movie.with_suffix(".json")
        if metadata.is_file() and not metadata.is_symlink():
            shutil.copy2(metadata, dest.with_suffix(".json"))
    launcher = path / "Open Project.command"
    launcher.write_text(LAUNCHER, encoding="utf-8")
    launcher.chmod(0o755)


def write_set(path, files):
    """Stage small edit documents before replacing any of the previous save."""
    with tempfile.TemporaryDirectory(dir=path) as tmp:
        pending = Path(tmp)
        for rel, value in files.items():
            (pending / rel).parent.mkdir(parents=True, exist_ok=True)
            (pending / rel).write_bytes(value)
        written = {}
        try:
            for rel in files:
                dest = path / rel
                old = dest.read_bytes() if dest.exists() else None
                (pending / rel).replace(dest)
                written[dest] = old
        except OSError:
            for dest, old in written.items():
                if old is None:
                    dest.unlink()
                else:
                    dest.write_bytes(old)
            raise


def save_project(project, sequence, library, workspace, data):
    """Save As never changes the old timeline, camera paths or originals."""
    name = title(data.get("name"))
    updating = workspace and data.get("id") == workspace.key
    if data.get("id") is not None and not updating:
        raise ValueError("Save a new project or open the existing project first.")
    key = re.sub("[^a-z0-9]+", "-", name.lower()).strip("-") or "project-" + revision(name.encode())[:10]
    dest = workspace if updating else Workspace(key)
    cameras = data.get("cameras")
    if not isinstance(cameras, dict) or project.name not in cameras or len(cameras) > 500:
        raise ValueError("Open the source films before saving.")
    with WRITER, ExitStack() as stack:
        if updating:
            check_tree(dest.path)
            if workspace.read()[1] != data.get("revision"):
                raise ValueError("Another window saved this project. Save a copy to keep both versions.")
        elif dest.path.exists():
            raise ValueError("That project already exists. Choose a different name.")
        current = sequence.read_timeline()
        if current.get("warning"):
            raise ValueError(current["warning"])
        cut = current if data.get("cut") is None else data["cut"]
        if not isinstance(cut, dict):
            raise ValueError("Expected a timeline.")
        tracks, master = cut["tracks"], cut["master"]
        media = {m["id"]: m for m in current["media"]}
        linked = sequence.validate_timeline(tracks, master, media)
        owners = {**linked, **{n: library.get(n) for n in cameras if n != project.name}, project.name: project}
        if workspace:
            for film in workspace.read()[0]["films"]:
                if film not in owners:
                    owners[film] = library.get(film)
        for owner in sorted(owners.values(), key=lambda f: f.name):
            stack.enter_context(owner.lock)
        if updating and cut.get("revision") != sequence.read_timeline()["revision"]:
            raise ValueError("The sequence changed in another window. Save a copy or reload.")
        sources, files, revisions = {}, {}, {}
        for film, owner in owners.items():
            owner.check_source()
            sources[film] = owner.signature["source"]
            saved, rev = owner.read()
            item = cameras.get(film, dict(edits=saved, revision=rev))
            if not isinstance(item, dict) or (updating and item.get("revision") != rev):
                raise ValueError(f"The camera path for {film} changed. Save a copy or reload.")
            owner.table(item["edits"])
            raw = encode(dict(owner.signature, shots=item["edits"]))
            files[f"films/{film}/camera-path.json"] = raw
            revisions[film] = revision(raw)
        files["timeline.json"] = encode(dict(project.signature, version=2, tracks=tracks, master=master))
        files["Prompts.json"] = encode(prompts(data.get("prompts", [])))
        selection = dict(frame=cut.get("frame", 0), track=cut.get("track", tracks[0]["id"]), index=cut.get("index", -1))
        if (type(selection["frame"]) != int or type(selection["index"]) != int
                or selection["track"] not in {t["id"] for t in tracks}):
            raise ValueError("Check your timeline selection.")
        files["project.json"] = encode(dict(version=1, name=name, film=project.name, fps=sequence.fps, selection=selection,
                                           films=sources, saved=datetime.now(timezone.utc).isoformat()))
        if updating:
            write_set(dest.path, files)
        else:
            dest.path.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(dir=dest.path.parent) as temp:
                path = Path(temp) / "draft"
                collect(path, project, sequence, workspace, owners, media)
                write_set(path, files)
                path.rename(dest.path)
        return dict(id=dest.key, name=name, revision=revision(files["project.json"] + files["Prompts.json"]),
                    cameras=revisions, timeline=revision(files["timeline.json"]))

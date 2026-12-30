"""Inspect and optionally keyframe a local C++ Motion Guide film on macOS."""
import argparse
from datetime import datetime
from functools import lru_cache
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
from pathlib import Path
import re
import subprocess as sp
import sys
import tempfile
import threading
from urllib.parse import unquote
import webbrowser

import guide
import mac_guide
from studio_library import FilmLibrary, film_digest
from studio_projects import Workspace, inventory, save_project

UI = guide.root / "camera"
BRIDGE = UI / "bridge.cpp"
LOCAL = guide.root / "camera-studio.local.json"
PANELS = {"rail", "picture", "transport", "pathPanel", "inspector"}
CUT_PANELS = {"seqBin", "seqMonitor", "seqInspector", "seqAssistant", "seqTimeline"}
DEFAULT = "coast" if (guide.films / "coast/film.cpp").exists() else "starter"


def settings():
    return json.loads(LOCAL.read_text(encoding="utf-8")) if LOCAL.is_file() else {}
ASSETS = {"": ("index.html", "text/html"), "studio.css": ("studio.css", "text/css"),
          **{name: (name, "text/javascript") for name in
             ["preview.js", "studio.js", "path.mjs", "map.js", "layout.js",
              "director.mjs", "sequence.mjs", "tracks.mjs", "program.mjs", "edit_chat.mjs", "projects.mjs", "help.mjs"]},
          "projects.css": ("projects.css", "text/css"), "help.css": ("help.css", "text/css"),
          "edit_chat.css": ("edit_chat.css", "text/css"),
          "director.css": ("director.css", "text/css"), "sequence.css": ("sequence.css", "text/css")}


def build_bridge(name, backend, folder=None):
    """Reuse the original renderer and shader, with a separate camera-aware entry point."""
    program, meta = mac_guide.build(name, backend, folder)
    home = program.parent
    target = home / (program.name + "-camera-" + guide.digest(BRIDGE)[:16])
    if not target.is_file():
        compiler, _ = mac_guide.compiler()
        libraries = ["-framework", "CoreGraphics", "-framework", "Foundation",
                     "-framework", "Metal"] if backend == "metal" else []
        with tempfile.TemporaryDirectory(dir=home) as tmp:
            output = Path(tmp) / target.name
            sp.run([*compiler, *mac_guide.FLAGS, '-DCAMERA_FILM="film.cpp"',
                    "-I", folder or guide.namecheck(name), BRIDGE, home / (backend + ".o"),
                    *libraries, "-o", output], check=True)
            output.replace(target)
    meta.update(film_exe_sha256=guide.digest(target), camera_bridge=guide.digest(BRIDGE))
    return target, meta


def valid(pose):
    if (not isinstance(pose, list) or len(pose) != 8 or
            any(type(x) not in (float, int) or not abs(x) <= 1e7 for x in pose) or
            not 0 < pose[6] <= 10000):
        return False
    x, y, z = (pose[i] - pose[i + 3] for i in range(3))
    return math.hypot(x, z) >= max(1e-6, 1e-10 * math.hypot(x, y, z))


def smooth(t):
    return t * t * (3 - 2 * t)


CURVES = {
    "smooth": smooth,
    "linear": lambda t: t,
    "gentle": lambda t: (t + smooth(t)) / 2,
    "smoother": lambda t: t * t * t * (t * (t * 6 - 15) + 10),
    "ease-in": lambda t: t * t,
    "ease-out": lambda t: t * (2 - t),
}


def timing(name):
    if not isinstance(name, str) or name not in CURVES:
        raise ValueError("Unknown camera timing curve.")
    return CURVES[name]


def bake(base, edit):
    """Mirror path.mjs. Animate corrections so procedural moves survive between keys."""
    if (not isinstance(edit, dict) or not set(edit) <= {"keys", "ease", "segments"} or
            not isinstance(edit.get("keys"), dict) or not isinstance(edit.get("segments", {}), dict)):
        raise ValueError("Expected camera keys and optional timing curves.")
    keys = edit["keys"]
    fallback = timing(edit.get("ease", "smooth"))
    indices = []
    for k, pose in keys.items():
        if (not isinstance(k, str) or not re.fullmatch("0|[1-9][0-9]{0,7}", k)
                or int(k) >= len(base) or not valid(pose)):
            raise ValueError(f"Invalid camera key at frame {k}. Check the lens and aim.")
        indices.append(int(k))
    indices.sort()
    segments = {}
    for k, name in edit.get("segments", {}).items():
        if k not in keys or int(k) == indices[-1]:
            raise ValueError("Each timing segment must start at a keyframe with another key after it.")
        segments[int(k)] = timing(name)
    if not keys:
        return base
    out = []
    j = 0
    for i, row in enumerate(base):
        while j + 1 < len(indices) and indices[j + 1] <= i:
            j += 1
        a = indices[j]
        b = indices[j + 1] if i >= a and j + 1 < len(indices) else a
        t = (i - a) / (b - a) if b != a else 0
        t = segments.get(a, fallback)(t)
        if i == a:
            pose = keys[str(i)]
        else:
            pose = []
            for n in range(8):
                left = keys[str(a)][n] - base[a][n]
                right = keys[str(b)][n] - base[b][n]
                pose.append(row[n] + (left + (right - left) * t))
        if not valid(pose):
            raise ValueError(f"Invalid camera at frame {i}. Check the lens and aim.")
        out.append(pose)
    return out


def json_bytes(data):
    return (json.dumps(data, indent=2, allow_nan=False) + "\n").encode()


def atomic_write(path, raw):
    with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
        pending = Path(tmp) / path.name
        pending.write_bytes(raw)
        pending.replace(path)


def validate_layout(layout, panels=PANELS):
    """A reset or a binary split tree containing each studio panel once."""
    if layout is None:
        return
    remaining = panels.copy()

    def visit(node, depth):
        if isinstance(node, str) and node in remaining:
            remaining.remove(node)
            return
        if (depth >= len(panels) - 1 or not isinstance(node, dict)
                or set(node) != {"axis", "ratio", "a", "b"} or node["axis"] not in ("x", "y")
                or type(node["ratio"]) not in (int, float) or not 0 < node["ratio"] < 1):
            raise ValueError("Invalid panel or split in the studio layout.")
        visit(node["a"], depth + 1)
        visit(node["b"], depth + 1)

    visit(layout, 0)
    if remaining:
        raise ValueError("The studio layout is missing panels.")


class Project:
    def __init__(self, name, renderer="auto", plan=None, layout_path=None, workspace=None):
        self.name = name
        self.renderer = renderer
        self.folder = workspace.film_folder(name) if workspace else guide.namecheck(name)
        self.exports = (workspace.path / "Exports" if workspace else guide.out) / name
        self.plan = plan or self.folder / "camera-path.json"
        self.layout_path = layout_path or guide.cache / "studio-layout.json"
        try:
            self.target, self.meta = build_bridge(name, "cpu" if renderer == "cpu" else "metal", self.folder)
        except RuntimeError as error:
            if renderer != "auto" or "Metal unavailable:" not in str(error):
                raise
            self.target, self.meta = build_bridge(name, "cpu", self.folder)
        local = settings()
        self.preferences = local if local.get("film") == name else {}
        self.shots = {str(s["shot"]): s for s in self.meta["shots"]}
        self.signature = dict(version=1, film=name, source=self.meta["film_source"])
        self.lock = threading.Lock()
        self.outputs = {}

    def check_source(self):
        source = film_digest(self.folder)
        if source != self.signature["source"]:
            raise ValueError("Film source changed. Restart Camera Studio to load the new motion.")

    def run(self, *args):
        result = sp.run([self.target, *map(str, args)], cwd=self.target.parent,
                        capture_output=True, timeout=90)
        if result.returncode:
            raise ValueError(result.stderr.decode(errors="replace")[:300] or "Scene sampling failed.")
        return result.stdout

    @lru_cache(maxsize=48)
    def path(self, shot):
        if shot not in self.shots:
            raise ValueError("Unknown shot.")
        rows = [list(map(float, line.split())) for line in self.run("--path", shot).splitlines()]
        if len(rows) != self.shots[shot]["frames"] or not all(valid(p) for p in rows):
            raise ValueError("Unable to sample a valid camera path for this shot.")
        return rows

    def check_frame(self, frame):
        if type(frame) != int or not 0 <= frame < self.meta["film_frames"]:
            raise ValueError("Frame outside film.")

    def read(self):
        if not self.plan.exists():
            return {}, ""
        raw = self.plan.read_bytes()
        data = json.loads(raw)
        if not isinstance(data, dict) or any(data.get(k) != v for k, v in self.signature.items()):
            raise ValueError(f"Camera file belongs to another source revision. Preserve or rename {self.plan} and reopen.")
        edits = data.get("shots")
        self.table(edits)
        return edits, hashlib.sha256(raw).hexdigest()

    def table(self, edits):
        if not isinstance(edits, dict) or not edits.keys() <= self.shots.keys():
            raise ValueError("Camera plan contains unknown shots.")
        rows = []
        for k in sorted(edits, key=int):
            base = self.path(k)
            first = self.shots[k]["first"]
            for i, pose in enumerate(bake(base, edits[k])):
                if pose != base[i]:
                    rows.append(" ".join(map(str, [first + i, *pose])) + "\n")
        return "".join(rows)

    def save(self, edits, revision):
        self.check_source()
        self.table(edits)
        raw = json_bytes(dict(self.signature, shots=edits))
        with self.lock:
            if revision != self.read()[1]:
                raise ValueError("The saved path changed in another window. Reload before saving.")
            atomic_write(self.plan, raw)
        return {"revision": hashlib.sha256(raw).hexdigest()}

    def _layout_file(self, sequence, compact):
        if not sequence:
            return self.layout_path
        return self.layout_path.with_name("sequence-compact.json" if compact else "sequence-layout.json")

    def layout(self, sequence=False, compact=False):
        path = self._layout_file(sequence, compact)
        try:
            layout = json.loads(path.read_bytes())
            validate_layout(layout, CUT_PANELS if sequence else PANELS)
            return layout
        except (OSError, ValueError, RecursionError):
            return None

    def save_layout(self, layout, sequence=False, compact=False):
        path = self._layout_file(sequence, compact)
        validate_layout(layout, CUT_PANELS if sequence else PANELS)
        with self.lock:
            self.layout_path.parent.mkdir(parents=True, exist_ok=True)
            atomic_write(path, json_bytes(layout))
        return {"ok": True}

    def export(self, edits, shot=None, destination=None):
        if shot is not None and str(shot) not in self.shots:
            raise ValueError("Unknown shot.")
        self.check_source()
        table = self.table(edits)
        stem = ("shot-%02d" % shot if shot else "film") + datetime.now().strftime("-%Y%m%d-%H%M%S-%f")
        output = destination or self.exports / "camera-takes" / (stem + ".mp4")
        snapshot = dict(self.signature, shots=edits)
        with tempfile.TemporaryDirectory(dir=guide.cache) as tmp:
            path = Path(tmp) / "overrides.txt"
            path.write_text(table)
            def render(target, meta):
                return guide.render(self.name, shot=shot, destination=output, camera_table=path,
                                    builder=lambda _: (target, dict(meta, camera_plan=snapshot)))
            try:
                render(self.target, self.meta)
            except RuntimeError as e:
                if self.renderer != "auto" or "Metal unavailable:" not in str(e):
                    raise
                target, meta = build_bridge(self.name, "cpu", self.folder)
                if meta["film_source"] != self.signature["source"]:
                    raise ValueError("Film changed. Restart Camera Studio.")
                render(target, meta)
        self.outputs[output.name] = output
        return output

    def still(self, shot):
        if shot not in self.shots:
            raise ValueError("Unknown shot.")
        poster = self.exports / "stills" / ("%02d.jpg" % int(shot))
        return poster.read_bytes() if poster.is_file() and not poster.is_symlink() else b""


def camera_info(project, start=1):
    edits, revision = project.read()
    return dict(film=project.name, source=project.signature["source"], fps=project.meta["fps"],
                shots=list(project.shots.values()), selected=start, edits=edits, revision=revision,
                title=project.preferences.get("title", project.name),
                cuts=project.preferences.get("cuts", {}), plan=str(project.plan.relative_to(guide.root)))


def handler_for(project, start, workspace=None, sessions=None):
    from studio_director import Director
    from studio_edit import EditDirector
    from studio_sequence import MAX_UPLOAD, Sequence

    sessions = {} if sessions is None else sessions
    build = lambda name, renderer: Project(name, renderer, workspace=workspace)
    library = FilmLibrary(project, build, workspace)
    director, sequence = Director(project), Sequence(project, library=library)
    if workspace:
        workspace.configure(sequence)
        for name in workspace.read()[0]["films"]:
            if name != project.name:
                library.link(name)
    else:
        sequence.originals = sequence.folder / "Originals"

    def open_project(key):
        # Only an explicit same-origin POST or the command-line launcher can
        # start local code. A GET for an unknown project never triggers a build.
        book = Workspace(key)
        manifest = book.verify()
        if key not in sessions:
            other = Project(manifest["film"], project.renderer, workspace=book)
            other.read()
            sessions[key] = handler_for(other, 1, book, sessions)
        return {"url": "/p/" + key + "/"}

    editor = EditDirector(project, sequence)
    # A second tab must not start another provider request or a competing GPU export.
    directing, rendering = threading.Lock(), threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def handle(self):
            # A browser can close idle keep-alive sockets between mesh requests.
            try:
                super().handle()
            except (BrokenPipeError, ConnectionResetError):
                pass

        def log_message(self, fmt, *args):
            if args and len(args) >= 2 and str(args[1]) not in ("200", "204", "206", "304"):
                super().log_message(fmt, *args)

        def send(self, body, mime="application/json", code=200, extra=None):
            self.send_response(code)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; frame-ancestors 'none'; object-src 'none'")
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def movie(self, path):
            n = path.stat().st_size
            requested = self.headers.get("Range", "")
            m = re.fullmatch(r"bytes=(\d+)-(\d*)", requested)
            first = int(m[1]) if m else 0
            last = min(int(m[2]), n - 1) if m and m[2] else n - 1
            if first > last:
                return self.send(b"", code=416, extra={"Content-Range": f"bytes */{n}"})
            self.send_response(206 if m else 200)
            self.send_header("Content-Type", "audio/wav" if path.suffix == ".wav" else "video/mp4")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Accept-Ranges", "bytes")
            if m:
                self.send_header("Content-Range", f"bytes {first}-{last}/{n}")
            self.send_header("Content-Length", str(last - first + 1))
            self.end_headers()
            with path.open("rb") as stream:
                stream.seek(first)
                left = last + 1 - first
                while left:
                    data = stream.read(min(left, 256 * 1024))
                    if not data:
                        break
                    self.wfile.write(data)
                    left -= len(data)

        def dispatch(self):
            host = "127.0.0.1:%d" % self.server.server_port
            if (self.headers.get("Host") != host or
                    self.headers.get("Origin") not in (None, "http://" + host) or
                    self.headers.get("Sec-Fetch-Site") not in (None, "none", "same-origin")):
                self.close_connection = True
                return self.send(b"", code=403)
            url = self.path.split("?")[0].lstrip("/")
            match = re.fullmatch(r"p/([a-z0-9_-]{1,64})/(.*)", url)
            if match:
                if match[1] not in sessions:
                    return self.send(b"", code=404)
                return sessions[match[1]].route(self, match[2], host)
            return self.route(url, host)

        def route(self, url, host):
            # Linked projects expose camera operations only. Their own timelines,
            # media bins and layouts stay independent of the current sequence.
            linked = re.fullmatch(r"api/films/([a-z0-9_-]{1,50})/((?:mesh|path|still)/[0-9]+|"
                                  r"save|render|director(?:/brief|/import)?)", url)
            camera = library.get(linked[1]) if linked else project
            if linked:
                url = "api/" + linked[2]
            if self.command == "GET":
                if url in ASSETS:
                    file, mime = ASSETS[url]
                    return self.send((UI / file).read_bytes(), mime)
                if url == "api/project":
                    return self.send(json_bytes(dict(camera_info(project, start),
                        providers=director.providers(), sequence=True, multitrack=True, library=True,
                        workspace=workspace.info() if workspace else None,
                        workspaceFilms=[camera_info(p) for p in list(library.loaded.values())] if workspace else [],
                        projects=True,
                        sequenceLayout=project.layout(sequence=True),
                        sequenceCompact=project.layout(sequence=True, compact=True),
                        layout=project.layout())))
                if url == "api/projects":
                    return self.send(json_bytes(inventory(project, sequence, workspace)))
                if url == "api/films":
                    return self.send(json_bytes({"films": library.names()}))
                m = re.fullmatch(r"api/(path|mesh|still)/(\d+)", url)
                if m:
                    if m[1] == "path":
                        return self.send(json_bytes(camera.path(m[2])))
                    if m[1] == "still":
                        image = camera.still(m[2])
                        return self.send(image, "image/jpeg", 200 if image else 204)
                    camera.check_frame(int(m[2]))
                    return self.send(camera.run("--mesh", m[2]), "application/octet-stream")
                if url == "api/timeline":
                    result = sequence.read_timeline()
                    names = sorted({c["film"] for t in result["tracks"] for c in t["clips"] if "film" in c})
                    if workspace:
                        names = sorted(set(names).union(library.loaded))
                    result["films"] = [camera_info(library.get(name)) for name in names]
                    return self.send(json_bytes(result))
                if re.fullmatch(r"audio/[0-9a-f]{32}", url):
                    return self.movie(sequence.audio_path(url[6:]))
                if url == "api/sequence":
                    return self.send(json_bytes(sequence.read()))
                if re.fullmatch(r"media/[0-9a-f]{32}", url):
                    return self.movie(sequence.media_path(url[6:]))
                if url.startswith("movies/") and url[7:] in project.outputs:
                    return self.movie(project.outputs[url[7:]])
            elif self.command == "POST":
                n = int(self.headers.get("Content-Length", 0))
                if self.headers.get("Origin") != "http://" + host or self.headers.get("Transfer-Encoding"):
                    self.close_connection = True
                    return self.send(b"", code=403)
                if url == "api/projects/reference" and workspace:
                    self.close_connection = True
                    if self.headers.get_content_type() != "application/octet-stream":
                        raise ValueError("Choose a local reference file.")
                    workspace.add_reference(self.rfile, n, unquote(self.headers.get("X-Filename", "")))
                    return self.send(json_bytes({"ok": True}))
                if url == "api/sequence/import":
                    self.close_connection = True
                    if self.headers.get_content_type() != "application/octet-stream" or not 0 < n <= MAX_UPLOAD:
                        return self.send(json_bytes({"error": "Choose a nonempty media file up to 512 MiB."}), code=400)
                    name = unquote(self.headers.get("X-Filename", ""))
                    return self.send(json_bytes(sequence.upload(self.rfile, n, name)))
                limit = 24_000_000 if url == "api/projects/save" else 4_000_000
                if self.headers.get_content_type() != "application/json" or not 0 < n <= limit:
                    self.close_connection = True
                    return self.send(b"", code=403)
                data = json.loads(self.rfile.read(n))
                if not isinstance(data, dict):
                    raise ValueError("Expected a JSON object.")
                if url == "api/projects/open":
                    return self.send(json_bytes(open_project(data["id"])))
                if url == "api/projects/save":
                    saved = save_project(project, sequence, library, workspace, data)
                    if not workspace or workspace.key != saved["id"]:
                        saved.update(open_project(saved["id"]))
                    return self.send(json_bytes(saved))
                if url == "api/projects/folder" and workspace and sys.platform == "darwin":
                    sp.run(["/usr/bin/open", str(workspace.path)], check=True)
                    return self.send(json_bytes({"ok": True}))
                if url == "api/films/link":
                    owner = library.link(data["film"])
                    info = camera_info(owner)
                    if workspace:
                        info["bookUpdate"] = workspace.register(owner)
                    return self.send(json_bytes(info))
                if url == "api/timeline/save":
                    return self.send(json_bytes(sequence.save_timeline(data["tracks"], data["master"], data["revision"])))
                if url == "api/timeline/layout":
                    compact = data.get("compact", False)
                    if type(compact) != bool:
                        raise ValueError("Invalid layout size.")
                    return self.send(json_bytes(project.save_layout(data["layout"], sequence=True, compact=compact)))
                if url == "api/edit/brief":
                    return self.send(json_bytes(editor.brief(data)))
                if url == "api/edit/import":
                    return self.send(json_bytes(editor.import_reply(data)))
                camera_director = Director(camera) if linked else director
                if url == "api/director/brief":
                    return self.send(json_bytes(camera_director.brief(data)))
                if url == "api/director/import":
                    return self.send(json_bytes(camera_director.import_reply(data)))
                if url in ("api/director", "api/edit"):
                    if not directing.acquire(blocking=False):
                        raise ValueError("A Co-Director request is already in progress. Please wait for it to finish.")
                    try:
                        reply = (editor if url == "api/edit" else camera_director).suggest(data)
                    finally:
                        directing.release()
                    return self.send(json_bytes(reply))
                if url == "api/sequence/save":
                    return self.send(json_bytes(sequence.save(data["clips"], data["revision"])))
                if url == "api/save":
                    return self.send(json_bytes(camera.save(data["edits"], data["revision"])))
                if url == "api/layout":
                    return self.send(json_bytes(project.save_layout(data["layout"])))
                if url in ("api/render", "api/sequence/render", "api/timeline/render"):
                    if not rendering.acquire(blocking=False):
                        raise ValueError("A render is already in progress. Wait for it to finish before exporting.")
                    try:
                        if url == "api/timeline/render":
                            path = sequence.export_timeline(data["tracks"], data["master"], data["edits"],
                                                            data.get("linkedEdits"))
                        elif url == "api/sequence/render":
                            path = sequence.export(data["clips"], data["edits"])
                        else:
                            shot = data["shot"]
                            if shot is not None and type(shot) != int:
                                raise ValueError("Choose one shot or the full film.")
                            path = camera.export(data["edits"], shot)
                            if linked:
                                project.outputs[path.name] = path
                    finally:
                        rendering.release()
                    return self.send(json_bytes({"url": "movies/" + path.name, "path": str(path)}))
            self.send(b"", code=404)

        def do_GET(self):
            try:
                self.dispatch()
            except (BrokenPipeError, ConnectionResetError):
                pass
            except (KeyError, TypeError, ValueError, OverflowError, OSError, RuntimeError, sp.SubprocessError) as e:
                self.close_connection = True
                self.send(json_bytes({"error": str(e)}), code=400)

        do_POST = do_GET
    if workspace:
        sessions[workspace.key] = Handler
    return Handler


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("film", nargs="?", default=settings().get("film", DEFAULT))
    parser.add_argument("--shot", type=int, help="Open or render this shot (1-based)")
    parser.add_argument("--project", help="Open a trusted project folder from Projects/")
    parser.add_argument("--sequence", action="store_true", help="Open the Sequence workspace")
    parser.add_argument("--port", type=int, default=0, help="Loopback port (default chooses a free port)")
    parser.add_argument("--no-open", action="store_true")
    parser.add_argument("--renderer", choices=("auto", "cpu", "metal"), default="auto")
    parser.add_argument("--render", action="store_true", help="Export saved edits without opening the editor")
    parser.add_argument("--out", type=Path, help="New MP4 filename for --render")
    args = parser.parse_args()
    if args.sequence and args.render:
        parser.error("--sequence opens the editor and cannot be used with --render")
    if args.out and not args.render:
        parser.error("--out requires --render")
    workspace = Workspace(args.project) if args.project else None
    if workspace:
        args.film = workspace.verify()["film"]
    project = Project(args.film, args.renderer, workspace=workspace)
    if args.shot is not None and str(args.shot) not in project.shots:
        parser.error("Shot outside film")
    if args.render:
        edits, revision = project.read()
        if not revision:
            parser.error("Save a camera path in Camera Studio first.")
        project.export(edits, args.shot, args.out)
        return
    start = args.shot or project.preferences.get("shot", 1)
    if type(start) != int or str(start) not in project.shots:
        parser.error("Choose an existing shot in camera-studio.local.json")
    with ThreadingHTTPServer(("127.0.0.1", args.port), handler_for(project, start, workspace)) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        if args.sequence:
            url += "#sequence"
        print(f"Camera Studio  •  {url}\nKeep this window open. Press Control-C to stop.", flush=True)
        if not args.no_open:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    try:
        main()
    except (ValueError, RuntimeError, OSError, sp.SubprocessError) as error:
        sys.exit(str(error))

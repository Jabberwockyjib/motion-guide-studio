"""Local, frame-accurate editing of film shots and normalized video imports."""
import copy
from datetime import datetime
import hashlib
import json
from pathlib import Path
import re
import subprocess as sp
import tempfile
import uuid

import guide

MAX_UPLOAD = 512 * 1024 * 1024
MAX_SECONDS = 600
MAX_CLIPS = 500
EXTENSIONS = {".mp4", ".mov", ".m4v", ".webm"}
FFMPEG = ["ffmpeg", "-nostdin", "-v", "error", "-xerror"]


def encoder(fps):
    return ["-an", "-map_metadata", "-1", "-map_chapters", "-1", "-pix_fmt", "yuv420p",
            "-c:v", "libx264", "-preset", "fast", "-threads", "8", "-crf", "14",
            "-color_primaries", "bt709", "-colorspace", "bt709", "-color_trc", "bt709",
            "-movie_timescale", str(fps * 1000), "-movflags", "+faststart"]


def inspect_movie(path, fps, frames=None):
    fields = "codec_name,width,height,r_frame_rate,nb_read_frames,duration,color_space"
    streams = json.loads(sp.check_output([
        "ffprobe", "-v", "error", "-count_frames", "-of", "json",
        "-show_entries", "stream=" + fields, path], timeout=600))["streams"]
    if len(streams) == 1:
        v = streams[0]
        count = int(v.get("nb_read_frames", 0))
        if (count > 0 and (frames is None or count == frames)
                and v["codec_name"] == "h264" and v["width"] == 1920 and v["height"] == 1080
                and v["r_frame_rate"] == f"{fps}/1" and v["color_space"] == "bt709"
                and abs(float(v["duration"]) - count / fps) < .00001):
            return v
    raise ValueError("Encoded video does not match the timeline.")


def assemble(clips, sources, fps, output):
    # Feed exact frame ranges into one encoder. This avoids keyframe rounding,
    # concat timestamp drift, and opening hundreds of video decoders at once.
    command = [*FFMPEG, "-f", "rawvideo", "-framerate", str(fps), "-pixel_format", "yuv420p",
               "-video_size", "1920x1080", "-color_primaries", "bt709", "-colorspace", "bt709",
               "-color_trc", "bt709", "-color_range", "tv", "-i", "pipe:0", *encoder(fps), output]
    with sp.Popen(command, stdin=sp.PIPE) as writer:
        try:
            for clip in clips:
                source = sources[clip.get("shot", clip.get("media"))]
                second, skip = divmod(clip["start"], fps)
                count = clip["end"] - clip["start"]
                sp.run([*FFMPEG, "-protocol_whitelist", "file", "-ss", str(second), "-f", "mov",
                        "-i", source, "-map", "0:v:0", "-vf", f"trim=start_frame={skip},setpts=PTS-STARTPTS",
                        "-frames:v", str(count), "-pix_fmt", "yuv420p", "-f", "rawvideo", "pipe:1"],
                       stdout=writer.stdin, check=True, timeout=600)
            writer.stdin.close()
            if writer.wait(timeout=120):
                raise RuntimeError("Could not encode the sequence.")
        finally:
            if writer.poll() is None:
                writer.kill()


class Sequence:
    def __init__(self, project):
        self.project = project
        self.fps = project.meta["fps"]
        self.plan = project.plan.with_name("timeline.json")
        self.folder = guide.cache / "studio-sequences" / project.name / str(self.fps)

    def media_path(self, media_id):
        if not isinstance(media_id, str) or not re.fullmatch("[0-9a-f]{32}", media_id):
            raise ValueError("Invalid media ID.")
        path = self.folder / (media_id + ".mp4")
        if path.is_symlink() or not path.is_file():
            raise ValueError("An imported video is missing.")
        return path

    def media(self):
        items = {}
        for path in sorted(self.folder.glob("*.json"), key=lambda p: p.lstat().st_mtime_ns):
            try:
                if path.is_symlink():
                    continue
                self.media_path(path.stem)
                item = json.loads(path.read_bytes())
                if (isinstance(item, dict) and item.get("id") == path.stem
                        and isinstance(item.get("name"), str) and type(item.get("frames")) == int
                        and 0 < item["frames"] <= self.fps * MAX_SECONDS):
                    items[path.stem] = {k: item[k] for k in ("id", "name", "frames")}
            except (ValueError, OSError, RecursionError):
                continue
        return items

    def upload(self, stream, size, filename):
        if type(size) != int or not 0 < size <= MAX_UPLOAD:
            raise ValueError("Choose a video up to 512 MiB.")
        # macOS uses a narrow non-breaking space before AM/PM in recording names.
        if (not isinstance(filename, str) or not 0 < len(filename) <= 255
                or not filename.replace("\u202f", " ").replace("\xa0", " ").isprintable()
                or "/" in filename or "\\" in filename or Path(filename).suffix.lower() not in EXTENSIONS):
            raise ValueError("Choose a local MP4, MOV, M4V or WebM file.")
        self.folder.mkdir(parents=True, exist_ok=True)
        media_id = uuid.uuid4().hex
        with tempfile.TemporaryDirectory(dir=self.folder) as tmp:
            source, movie = Path(tmp) / "upload", Path(tmp) / "movie.mp4"
            with source.open("wb") as dst:
                while size:
                    chunk = stream.read(min(size, 1024 * 1024))
                    if not chunk:
                        raise ValueError("Incomplete video upload.")
                    dst.write(chunk)
                    size -= len(chunk)
            # Force the container demuxer. No playlists, network requests,
            # external MOV data references, or user-controlled path arguments.
            demux = (["-f", "matroska"] if filename.lower().endswith(".webm") else
                     ["-f", "mov", "-enable_drefs", "0", "-use_absolute_path", "0"])
            limit = self.fps * MAX_SECONDS
            filters = (f"setpts=PTS-STARTPTS,fps={self.fps}:eof_action=pass,"
                       "scale='max(2,2*trunc(min(1920,1080*dar)/2))':'max(2,2*trunc(min(1080,1920/dar)/2))'"
                       ":out_color_matrix=bt709,setsar=1,pad=1920:1080:(ow-iw)/2:(oh-ih)/2")
            try:
                sp.run([*FFMPEG, "-protocol_whitelist", "file", *demux, "-i", source, "-map", "0:V:0",
                        "-vf", filters, "-frames:v", str(limit + 1), *encoder(self.fps), movie],
                       stderr=sp.DEVNULL, check=True, timeout=900)
                count = int(inspect_movie(movie, self.fps)["nb_read_frames"])
            except (sp.SubprocessError, KeyError, ValueError) as error:
                raise ValueError("Could not decode this video. Check the format and duration.") from error
            if count > limit:
                raise ValueError("Choose a video no longer than 10 minutes.")
            item = dict(id=media_id, name=filename, frames=count)
            record = Path(tmp) / "media.json"
            record.write_text(json.dumps(item), encoding="utf-8")
            movie.replace(self.folder / (media_id + ".mp4"))
            record.replace(self.folder / (media_id + ".json"))
        return item

    def validate(self, clips, media):
        if not isinstance(clips, list) or len(clips) > MAX_CLIPS:
            raise ValueError("A timeline can contain up to 500 clips.")
        for clip in clips:
            if not isinstance(clip, dict) or set(clip) not in ({"shot", "start", "end"}, {"media", "start", "end"}):
                raise ValueError("Choose one source per clip.")
            if "shot" in clip:
                if type(clip["shot"]) != int or str(clip["shot"]) not in self.project.shots:
                    raise ValueError("Unknown shot.")
                source = self.project.shots[str(clip["shot"])]
            else:
                if not isinstance(clip["media"], str) or clip["media"] not in media:
                    raise ValueError("An imported video is missing.")
                source = media[clip["media"]]
            if (type(clip["start"]) != int or type(clip["end"]) != int
                    or not 0 <= clip["start"] < clip["end"] <= source["frames"]):
                raise ValueError("Clip range outside the source.")

    def read(self):
        media = self.media()
        result = dict(clips=[], revision="", media=list(media.values()))
        if self.plan.exists():
            try:
                raw = self.plan.read_bytes()
                data = json.loads(raw)
                if (not isinstance(data, dict) or
                        any(data.get(k) != v for k, v in self.project.signature.items())):
                    raise ValueError("This timeline belongs to a different film revision.")
                self.validate(data.get("clips"), media)
                result.update(clips=data["clips"], revision=hashlib.sha256(raw).hexdigest())
            except (OSError, ValueError, RecursionError) as error:
                result["warning"] = f"{error} Restore or rename timeline.json before saving."
        return result

    def save(self, clips, revision):
        self.project.check_source()
        with self.project.lock:
            current = self.read()
            if "warning" in current:
                raise ValueError(current["warning"])
            if current["revision"] != revision:
                raise ValueError("Timeline changed in another window. Reload before saving.")
            self.validate(clips, {m["id"]: m for m in current["media"]})
            raw = (json.dumps(dict(self.project.signature, clips=clips), indent=2) + "\n").encode()
            with tempfile.TemporaryDirectory(dir=self.plan.parent) as tmp:
                pending = Path(tmp) / self.plan.name
                pending.write_bytes(raw)
                pending.replace(self.plan)
            return {"revision": hashlib.sha256(raw).hexdigest()}

    def export(self, clips, edits):
        self.project.check_source()
        media = self.media()
        self.validate(clips, media)
        if not clips:
            raise ValueError("Add a clip before exporting.")
        self.project.table(edits)
        folder = guide.out / self.project.name / "camera-takes"
        folder.mkdir(parents=True, exist_ok=True)
        output = folder / datetime.now().strftime("sequence-%Y%m%d-%H%M%S-%f.mp4")
        if output.exists() or output.with_suffix(".json").exists():
            raise ValueError("This take already exists. Retry to create a fresh take.")
        with tempfile.TemporaryDirectory(dir=folder) as temp:
            tmp = Path(temp)
            # Do not expose the individually rendered temporary clips as takes.
            project = copy.copy(self.project)
            project.outputs = {}
            sources = {}
            for clip in clips:
                if "media" in clip:
                    sources[clip["media"]] = self.media_path(clip["media"])
                elif clip["shot"] not in sources:
                    shot = clip["shot"]
                    sources[shot] = project.export(edits, shot=shot, destination=tmp / f"{shot}.mp4")
            movie = tmp / "sequence.mp4"
            assemble(clips, sources, self.fps, movie)
            frames = sum(c["end"] - c["start"] for c in clips)
            stream = inspect_movie(movie, self.fps, frames)
            record = dict(file=output.name, film=project.name, fps=self.fps, frames=frames,
                          renderer="ffmpeg", encoder="libx264",
                          clips=clips, media=[media[k] for k in sources if k in media],
                          camera_plan=dict(project.signature, shots=edits), video=stream,
                          mp4_sha256=guide.digest(movie))
            metadata = movie.with_suffix(".json")
            metadata.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
            movie.replace(output)
            metadata.replace(output.with_suffix(".json"))
        self.project.outputs[output.name] = output
        return output

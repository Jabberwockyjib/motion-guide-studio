"""Local, frame-accurate editing of film shots and normalized media imports."""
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
from studio_mix import FFMPEG, RATE, active_tracks, compose, finish, mix, prepare_audio, source_key

MAX_UPLOAD = 512 * 1024 * 1024
MAX_SECONDS = 600
MAX_CLIPS = 500
MAX_TRACKS = 32
DEMUXERS = {".mp4": "mov", ".m4v": "mov", ".mov": "mov", ".m4a": "mov",
            ".webm": "matroska", ".wav": "wav", ".mp3": "mp3", ".aac": "aac",
            ".flac": "flac", ".ogg": "ogg", ".aiff": "aiff", ".aif": "aiff"}


def encoder(fps):
    return ["-an", "-map_metadata", "-1", "-map_chapters", "-1", "-pix_fmt", "yuv420p",
            "-c:v", "libx264", "-preset", "fast", "-threads", "8", "-crf", "14",
            "-color_primaries", "bt709", "-colorspace", "bt709", "-color_trc", "bt709",
            "-movie_timescale", str(fps * 1000), "-movflags", "+faststart"]


def inspect_movie(path, fps, frames=None, audio=False):
    fields = "codec_name,width,height,r_frame_rate,nb_read_frames,duration,color_space,sample_rate,channels"
    streams = json.loads(sp.check_output([
        "ffprobe", "-v", "error", "-count_frames", "-of", "json",
        "-show_entries", "stream=" + fields, path], timeout=600))["streams"]
    if audio:
        if (len(streams) != 2 or streams[1]["codec_name"] != "aac" or streams[1]["channels"] != 2
                or int(streams[1]["sample_rate"]) != RATE
                or abs(float(streams[1]["duration"]) - frames / fps) > 1024 / RATE):
            raise ValueError("Encoded sound does not match the timeline.")
        streams.pop()
    if len(streams) == 1:
        v = streams[0]
        count = int(v.get("nb_read_frames", 0))
        if (count > 0 and (frames is None or count == frames)
                and v["codec_name"] == "h264" and v["width"] == 1920 and v["height"] == 1080
                and v["r_frame_rate"] == f"{fps}/1" and v["color_space"] == "bt709"
                and abs(float(v["duration"]) - count / fps) < .00001):
            return v
    raise ValueError("Encoded video does not match the timeline.")


def migrate(clips):
    """Represent a v1 contiguous cut without changing its file or media."""
    tracks = [dict(id=kind[0] + "1", kind=kind, name=kind.title() + " 1", clips=[],
                   gain=1, pan=0, mute=False, solo=False, locked=False)
              for kind in ("video", "audio")]
    at = 0
    for clip in clips:
        tracks[0]["clips"].append(dict(clip, at=at))
        at += clip["end"] - clip["start"]
    return tracks


def scalar(value, low=0, high=2):
    return type(value) in (int, float) and low <= value <= high


def take_plan(clip):
    """Use only this clip's camera. A null edit keeps the original C++ move."""
    edit = clip["take"]["edit"]
    return {} if edit is None else {str(clip["shot"]): edit}


def normalize(source, folder, demuxer, filename, media_id, fps):
    # Force the container demuxer. No playlists, network requests, external MOV
    # data references, or user-controlled path arguments.
    inputs = ["-protocol_whitelist", "file", "-f", demuxer]
    if demuxer == "mov":
        inputs.extend(["-enable_drefs", "0", "-use_absolute_path", "0"])
    inputs.extend(["-i", source])
    streams = json.loads(sp.check_output([
        "ffprobe", "-v", "error", *inputs, "-of", "json", "-show_entries",
        "stream=codec_type,start_time,duration:stream_disposition=attached_pic"],
        stderr=sp.DEVNULL, timeout=120))["streams"]
    video = next((s for s in streams if s["codec_type"] == "video"
                  and not s.get("disposition", {}).get("attached_pic")), None)
    audio = next((s for s in streams if s["codec_type"] == "audio"), None)
    if not (video or audio):
        raise ValueError("Choose a file containing video or audio.")
    limit = fps * MAX_SECONDS
    count = None
    item = dict(id=media_id, name=filename, kind="video" if video else "audio", audio=bool(audio))
    if video:
        movie = folder / "movie.mp4"
        filters = (f"setpts=PTS-STARTPTS,fps={fps}:eof_action=pass,"
                   "scale='max(2,2*trunc(min(1920,1080*dar)/2))':'max(2,2*trunc(min(1080,1920/dar)/2))'"
                   ":out_color_matrix=bt709,setsar=1,pad=1920:1080:(ow-iw)/2:(oh-ih)/2")
        sp.run([*FFMPEG, *inputs, "-map", "0:V:0", "-vf", filters, "-frames:v", str(limit + 1),
                *encoder(fps), movie], stderr=sp.DEVNULL, check=True, timeout=900)
        count = int(inspect_movie(movie, fps)["nb_read_frames"])
        if count > limit:
            raise ValueError("Choose a video no longer than 10 minutes.")
    if audio:
        offset = (float(audio.get("start_time", 0)) - float(video.get("start_time", 0))
                  if video else 0)
        duration = float(audio.get("duration", 0)) if demuxer == "mov" else None
        count, item["peaks"] = prepare_audio(inputs, folder, fps, limit, count, offset, duration)
    return dict(item, frames=count)


class Sequence:
    def __init__(self, project, library=None):
        self.project = project
        self.library = library
        self.fps = project.meta["fps"]
        self.plan = project.plan.with_name("timeline.json")
        self.folder = guide.cache / "studio-sequences" / project.name / str(self.fps)

    def _asset(self, media_id, suffix):
        if not isinstance(media_id, str) or not re.fullmatch("[0-9a-f]{32}", media_id):
            raise ValueError("Invalid media ID.")
        path = self.folder / (media_id + suffix)
        if path.is_symlink() or not path.is_file():
            raise ValueError("Imported media is missing.")
        return path

    def media_path(self, media_id):
        return self._asset(media_id, ".mp4")

    def audio_path(self, media_id):
        return self._asset(media_id, ".wav")

    def media(self):
        items = {}
        for path in sorted(self.folder.glob("*.json"), key=lambda p: p.lstat().st_mtime_ns):
            try:
                if path.is_symlink():
                    continue
                item = json.loads(path.read_bytes())
                if (not isinstance(item, dict) or item.get("id") != path.stem
                        or not isinstance(item.get("name"), str) or type(item.get("frames")) != int
                        or not 0 < item["frames"] <= self.fps * MAX_SECONDS):
                    continue
                # Existing silent imports have no kind or audio field.
                kind, audio = item.get("kind", "video"), item.get("audio", False)
                if kind not in ("video", "audio") or type(audio) != bool or (kind == "audio" and not audio):
                    continue
                entry = dict(id=path.stem, name=item["name"], frames=item["frames"], kind=kind, audio=audio)
                if kind == "video":
                    self.media_path(path.stem)
                if audio:
                    self.audio_path(path.stem)
                    peaks = item.get("peaks")
                    if isinstance(peaks, list) and len(peaks) <= 512 and all(scalar(p, 0, 1) for p in peaks):
                        entry["peaks"] = peaks
                items[path.stem] = entry
            except (ValueError, OSError, RecursionError):
                continue
        return items

    def upload(self, stream, size, filename):
        if type(size) != int or not 0 < size <= MAX_UPLOAD:
            raise ValueError("Choose media up to 512 MiB.")
        # macOS uses a narrow non-breaking space before AM/PM in recording names.
        if (not isinstance(filename, str) or not 0 < len(filename) <= 255
                or not filename.replace("\u202f", " ").replace("\xa0", " ").isprintable()
                or "/" in filename or "\\" in filename or Path(filename).suffix.lower() not in DEMUXERS):
            raise ValueError("Choose supported local video or audio.")
        self.folder.mkdir(parents=True, exist_ok=True)
        media_id = uuid.uuid4().hex
        with tempfile.TemporaryDirectory(dir=self.folder) as temp:
            tmp = Path(temp)
            source = tmp / "upload"
            with source.open("wb") as dst:
                while size:
                    chunk = stream.read(min(size, 1024 * 1024))
                    if not chunk:
                        raise ValueError("Incomplete media upload.")
                    dst.write(chunk)
                    size -= len(chunk)
            try:
                item = normalize(source, tmp, DEMUXERS[Path(filename).suffix.lower()], filename, media_id, self.fps)
            except (sp.SubprocessError, KeyError, json.JSONDecodeError) as error:
                raise ValueError("Could not decode this file. Check the format and duration.") from error
            record = tmp / "media.json"
            record.write_text(json.dumps(item), encoding="utf-8")
            if getattr(self, "originals", None):
                # Preserve the original bytes in addition to the editing copies.
                # An ID per import lets users keep files with the same name.
                group = self.originals / ("Video" if item["kind"] == "video" else "Audio")
                if self.originals.is_symlink() or group.is_symlink():
                    raise ValueError("Choose an originals folder inside the project.")
                folder = group / media_id
                folder.mkdir(parents=True)
                source.replace(folder / filename)
            if item["kind"] == "video":
                (tmp / "movie.mp4").replace(self.folder / (media_id + ".mp4"))
            if item["audio"]:
                (tmp / "audio.wav").replace(self.folder / (media_id + ".wav"))
            record.replace(self.folder / (media_id + ".json"))
        return item

    def _source(self, clip, kind, media, linked=None):
        if ("shot" in clip) == ("media" in clip):
            raise ValueError("Choose one source per clip.")
        project = self.project
        if "film" in clip or "source" in clip:
            film, digest = clip.get("film"), clip.get("source")
            if (kind != "video" or type(clip.get("shot")) != int or clip["shot"] < 1
                    or not isinstance(film, str) or film == self.project.name
                    or not isinstance(digest, str) or not re.fullmatch("[0-9a-f]{64}", digest)):
                raise ValueError("Choose a linked C++ shot and its source revision on a video track.")
            guide.namecheck(film)
            if self.library is None or linked is None:
                raise ValueError("Open this timeline in Camera Studio with its linked films.")
            # Resolve only through the studio's approved film library. Cache just
            # for this validation so subsequent saves recheck source revisions.
            if film not in linked:
                linked[film] = self.library.resolve(film, digest)
            project = linked[film]
            if project.name != film or project.signature["source"] != digest:
                raise ValueError(f"Linked film {film} has a different source revision.")
            if project.meta["fps"] != self.fps:
                raise ValueError(f"Linked film {film} must match the timeline frame rate.")
        if "shot" in clip:
            if kind != "video" or type(clip["shot"]) != int or str(clip["shot"]) not in project.shots:
                raise ValueError("Choose an existing shot on a video track.")
            source = project.shots[str(clip["shot"])]
        else:
            if not isinstance(clip["media"], str) or clip["media"] not in media:
                raise ValueError("Imported media is missing.")
            source = media[clip["media"]]
            if ((kind == "audio" and not source.get("audio")) or
                    (kind == "video" and source.get("kind", "video") != kind)):
                raise ValueError("Source does not match the track type.")
        if (type(clip.get("start")) != int or type(clip.get("end")) != int
                or not 0 <= clip["start"] < clip["end"] <= source["frames"]):
            raise ValueError("Clip range outside the source.")
        return project if "shot" in clip else None

    def validate(self, clips, media):
        if not isinstance(clips, list) or len(clips) > MAX_CLIPS:
            raise ValueError("A timeline can contain up to 500 clips.")
        for clip in clips:
            if not isinstance(clip, dict) or not clip.keys() <= {"shot", "media", "start", "end"}:
                raise ValueError("Choose one source per clip.")
            self._source(clip, "video", media)

    def validate_timeline(self, tracks, master, media):
        if not isinstance(tracks, list) or not 1 <= len(tracks) <= MAX_TRACKS:
            raise ValueError("Use between 1 and 32 tracks.")
        if not scalar(master):
            raise ValueError("Master gain must be between 0 and 2.")
        linked = {}
        identifiers = set()
        takes = set()
        total, audio_seen = 0, False
        for track in tracks:
            if not isinstance(track, dict) or track.keys() != {
                    "id", "name", "kind", "clips", "gain", "pan", "mute", "solo", "locked"}:
                raise ValueError("Invalid track fields.")
            kind, key, name = track["kind"], track["id"], track["name"]
            if kind not in ("video", "audio") or (kind == "video" and audio_seen):
                raise ValueError("Video layers must precede audio tracks.")
            audio_seen = kind == "audio"
            if (not isinstance(key, str) or not re.fullmatch(kind[0] + r"[1-9][0-9]{0,5}", key)
                    or key in identifiers):
                raise ValueError("Each track needs a unique ID matching its type.")
            identifiers.add(key)
            if not isinstance(name, str) or not name.strip() or len(name) > 64 or not name.isprintable():
                raise ValueError("Choose a track name up to 64 characters.")
            if (not scalar(track["gain"]) or not scalar(track["pan"], -1, 1)
                    or not all(type(track[b]) == bool for b in ("mute", "solo", "locked"))):
                raise ValueError("Invalid track controls.")
            if not isinstance(track["clips"], list) or total + len(track["clips"]) > MAX_CLIPS:
                raise ValueError("A timeline can contain up to 500 clips.")
            total += len(track["clips"])
            cursor = 0
            for clip in track["clips"]:
                if not isinstance(clip, dict) or not clip.keys() <= {
                        "at", "start", "end", "shot", "film", "source", "media", "gain", "opacity",
                        "transition", "duration", "fadeIn", "fadeOut", "take"}:
                    raise ValueError("Invalid clip fields.")
                owner = self._source(clip, kind, media, linked)
                if "take" in clip:
                    take = clip["take"]
                    if (owner is None or not isinstance(take, dict) or take.keys() != {"id", "edit"}
                            or not isinstance(take["id"], str) or not re.fullmatch("[0-9a-f]{32}", take["id"])
                            or take["id"] in takes):
                        raise ValueError("Each independent camera needs a live C++ shot and a unique take ID.")
                    takes.add(take["id"])
                    owner.table(take_plan(clip))
                if type(clip.get("at")) != int or clip["at"] < cursor:
                    raise ValueError("Sort clips by start frame without overlapping on a track.")
                cursor = finish(clip)
                if cursor > self.fps * MAX_SECONDS:
                    raise ValueError("Keep the timeline within 10 minutes.")
                if not scalar(clip.get("gain", 1)) or not scalar(clip.get("opacity", 1), 0, 1):
                    raise ValueError("Invalid clip gain or opacity.")
                for field in ("duration", "fadeIn", "fadeOut"):
                    value = clip.get(field, 0)
                    if type(value) != int or not 0 <= value <= clip["end"] - clip["start"]:
                        raise ValueError("Set fades and transitions within the clip length.")
                transition = clip.get("transition", "cut")
                if (transition not in ("cut", "dissolve", "wipe", "dip")
                        or (kind == "audio" and transition != "cut")
                        or ((transition == "cut") != (clip.get("duration", 0) == 0))):
                    raise ValueError("Choose a valid video transition and duration.")
        return linked

    def read(self):
        return self._read(False)

    def read_timeline(self):
        return self._read(True)

    def _read(self, multitrack):
        media = self.media()
        result = dict(revision="", media=list(media.values()))
        result.update(dict(tracks=migrate([]), master=1) if multitrack else dict(clips=[]))
        if self.plan.exists():
            try:
                raw = self.plan.read_bytes()
                data = json.loads(raw)
                if (not isinstance(data, dict) or type(data.get("version")) != int
                        or data["version"] not in (1, 2)
                        or any(data.get(k) != v for k, v in self.project.signature.items() if k != "version")):
                    raise ValueError("This timeline belongs to a different film revision.")
                if data["version"] == 1:
                    self.validate(data.get("clips"), media)
                    if multitrack:
                        tracks = migrate(data["clips"])
                        self.validate_timeline(tracks, 1, media)
                        result.update(tracks=tracks)
                    else:
                        result.update(clips=data["clips"])
                else:
                    if not multitrack:
                        raise ValueError("Reopen Camera Studio to edit this multitrack sequence.")
                    self.validate_timeline(data.get("tracks"), data.get("master"), media)
                    result.update(tracks=data["tracks"], master=data["master"])
                result.update(revision=hashlib.sha256(raw).hexdigest())
            except (OSError, ValueError, RuntimeError, sp.SubprocessError) as error:
                result["warning"] = f"{error} Restore or rename timeline.json before saving."
        return result

    def save(self, clips, revision):
        return self._save(dict(self.project.signature, clips=clips), revision)

    def save_timeline(self, tracks, master, revision):
        return self._save(dict(self.project.signature, version=2, tracks=tracks, master=master), revision)

    def _save(self, document, revision):
        self.project.check_source()
        with self.project.lock:
            multitrack = document["version"] == 2
            current = self._read(multitrack)
            if "warning" in current:
                raise ValueError(current["warning"])
            if current["revision"] != revision:
                raise ValueError("Timeline changed in another window. Reload before saving.")
            media = {m["id"]: m for m in current["media"]}
            if multitrack:
                self.validate_timeline(document["tracks"], document["master"], media)
            else:
                self.validate(document["clips"], media)
            raw = (json.dumps(document, indent=2) + "\n").encode()
            with tempfile.TemporaryDirectory(dir=self.plan.parent) as tmp:
                pending = Path(tmp) / self.plan.name
                pending.write_bytes(raw)
                pending.replace(self.plan)
            return {"revision": hashlib.sha256(raw).hexdigest()}

    def export(self, clips, edits):
        self.validate(clips, self.media())
        return self._export(migrate(clips), 1, edits, clips)

    def export_timeline(self, tracks, master, edits, linked_edits=None):
        linked = self.validate_timeline(tracks, master, self.media())
        if linked_edits is None:
            linked_edits = {}
        if not isinstance(linked_edits, dict):
            raise ValueError("Expected camera edits by linked film.")
        plans = {}
        for track in active_tracks(tracks, "video"):
            for clip in track["clips"]:
                name = clip.get("film")
                if name is None or name in plans:
                    continue
                if name not in linked_edits:
                    raise ValueError(f"Missing camera edits for linked film {name}. Reopen this film.")
                project = linked[name]
                project.table(linked_edits[name])
                plans[name] = (project, linked_edits[name])
        return self._export(tracks, master, edits, plans=plans)

    def _export(self, tracks, master, edits, legacy=None, plans=None):
        self.project.check_source()
        media = self.media()
        clips = [clip for track in tracks for clip in track["clips"]]
        if not clips:
            raise ValueError("Add a clip before exporting.")
        frames = max(map(finish, clips))
        self.project.table(edits)
        folder = getattr(self, "export_folder", None) or guide.out / self.project.name / "camera-takes"
        folder.mkdir(parents=True, exist_ok=True)
        output = folder / datetime.now().strftime("sequence-%Y%m%d-%H%M%S-%f.mp4")
        if output.exists() or output.with_suffix(".json").exists():
            raise ValueError("This take already exists. Retry to create a fresh take.")
        with tempfile.TemporaryDirectory(dir=folder) as temp:
            tmp = Path(temp)
            # Do not expose the individually rendered temporary angles as takes.
            plans = plans or {}
            sources = {}
            for track in active_tracks(tracks, "video"):
                for clip in track["clips"]:
                    key = source_key(clip)
                    if key in sources:
                        continue
                    if "media" in clip:
                        sources[key] = self.media_path(key), media[key]["frames"]
                    else:
                        owner, camera = plans[clip["film"]] if "film" in clip else (self.project, edits)
                        project = copy.copy(owner)
                        project.outputs = {}
                        shot = clip["shot"]
                        if "take" in clip:
                            camera = take_plan(clip)
                        path = project.export(camera, shot=shot, destination=tmp / f"angle-{len(sources)}.mp4")
                        sources[key] = path, project.shots[str(shot)]["frames"]
            picture, movie = tmp / "picture.mp4", tmp / "sequence.mp4"
            compose(tracks, sources, self.fps, frames, encoder(self.fps), picture)
            sound = mix(tracks, master, self.audio_path, self.fps, frames, picture, movie)
            stream = inspect_movie(movie, self.fps, frames, sound)
            used = {clip["media"] for clip in clips if "media" in clip}
            record = dict(file=output.name, film=self.project.name, fps=self.fps, frames=frames,
                          renderer="ffmpeg", encoder="libx264",
                          media=[media[k] for k in sorted(used)],
                          camera_plan=dict(self.project.signature, shots=edits), video=stream,
                          mp4_sha256=guide.digest(movie))
            if plans:
                record["linked_camera_plans"] = {name: dict(owner.signature, shots=camera)
                                                 for name, (owner, camera) in plans.items()}
            if legacy is None:
                record.update(tracks=tracks, master=master,
                              audio=dict(codec="aac", channels=2, sample_rate=RATE) if sound else None)
            else:
                record["clips"] = legacy
            metadata = movie.with_suffix(".json")
            metadata.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
            movie.replace(output)
            metadata.replace(output.with_suffix(".json"))
        self.project.outputs[output.name] = output
        return output

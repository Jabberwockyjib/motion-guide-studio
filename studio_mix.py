"""Frame-accurate picture layers and stereo PCM mixing using local FFmpeg."""
from array import array
import subprocess as sp
import sys
import wave

FFMPEG = ["ffmpeg", "-nostdin", "-v", "error", "-xerror"]
RATE = 48000
SAMPLE_BYTES = 4  # Two channels of signed 16-bit PCM


def samples(frame, fps):
    return (2 * frame * RATE + fps) // (2 * fps)


def prepare_audio(inputs, folder, fps, limit, frames=None, offset=0, duration=None):
    """Generate a seekable PCM source with a fixed 44-byte header and peak bins."""
    pcm = folder / "decoded.pcm"
    maximum = samples(frames if frames is not None else limit, fps)
    # AAC-in-MOV can decode a final block extending past the stream's
    # edit-list duration. Ignore container padding, keeping any real last frame.
    end = maximum + (frames is None)
    if duration and 0 < duration + offset <= limit / fps:
        end = min(end, round((duration + offset) * RATE))
    filters = (f"asetpts=PTS-STARTPTS+({offset:.9f})/TB,aresample={RATE}:first_pts=0,"
               f"atrim=end_sample={end}")
    sp.run([*FFMPEG, *inputs, "-map", "0:a:0", "-af", filters, "-ac", "2",
            "-f", "s16le", pcm], stderr=sp.DEVNULL, check=True, timeout=600)
    count = pcm.stat().st_size // SAMPLE_BYTES
    if not 0 < count <= maximum:
        raise ValueError("Choose nonempty audio up to 10 minutes long.")
    if frames is None:
        frames = (count * fps + RATE - 1) // RATE
    total = samples(frames, fps)
    # Keep source and timeline boundaries aligned, including partial last frames.
    bins = min(total, 512)
    peaks = []
    with pcm.open("rb") as src, wave.open(str(folder / "audio.wav"), "wb") as dst:
        dst.setparams((2, 2, RATE, total, "NONE", "not compressed"))
        for i in range(bins):
            n = total * (i + 1) // bins - total * i // bins
            data = src.read(n * SAMPLE_BYTES).ljust(n * SAMPLE_BYTES, b"\0")
            dst.writeframesraw(data)
            values = array("h", data)
            if sys.byteorder != "little":
                values.byteswap()
            peaks.append(round(max(abs(min(values)), max(values)) / 32768, 4))
    return frames, peaks


def finish(clip):
    return clip["at"] + clip["end"] - clip["start"]


def source_key(clip):
    """A take needs its own render even when the film and shot match."""
    if "take" in clip:
        return clip.get("film"), clip["shot"], clip["take"]["id"]
    if "film" in clip:
        return clip["film"], clip["shot"]
    return clip.get("shot", clip.get("media"))


def active_tracks(tracks, kind):
    group = [track for track in tracks if track["kind"] == kind]
    solo = any(track["solo"] for track in group)
    return [track for track in group if not track["mute"] and (track["solo"] or not solo)]


def layers_at(tracks, frame):
    """Find the visible stack. An opaque cut hides all lower decoders."""
    result = []
    for track in reversed(tracks):
        clips = track["clips"]
        for i, clip in enumerate(clips):
            if clip["at"] > frame:
                break
            if frame >= finish(clip):
                continue
            opacity = clip.get("opacity", 1)
            if opacity == 0:
                break
            transition = clip["transition"] if frame - clip["at"] + 1 < clip.get("duration", 0) else "cut"
            previous = clips[i - 1] if i and finish(clips[i - 1]) == clip["at"] else None
            result.append((clip, transition, previous, opacity))
            if opacity == 1 and (transition in ("cut", "dip") or previous):
                return reversed(result)
            break
    return reversed(result)


def video_span(layers, sources, fps, frame, count, output):
    """Decode only the angles playing between these two consecutive edit points."""
    inputs, graph = [], []
    index = 0

    def node(expression):
        label = f"[v{len(graph)}]"
        graph.append(expression + label)
        return label

    def black():
        return node(f"color=black:s=1920x1080:r={fps},format=yuv420p")

    def angle(clip, start):
        nonlocal index
        path, frames = sources[source_key(clip)]
        # Continue the outgoing take into its unused handle; hold only at EOF.
        start = min(start, frames - 1)
        second, skip = divmod(start, fps)
        inputs.extend(["-protocol_whitelist", "file", "-threads", "2", "-ss", str(second),
                       "-f", "mov", "-i", path])
        stream = f"[{index}:v]trim=start_frame={skip},setpts=PTS-STARTPTS"
        index += 1
        if start + count > frames:
            stream += f",tpad=stop_mode=clone:stop={start + count - frames}"
        return node(stream)

    visible = None
    for clip, transition, previous, alpha in layers:
        offset = frame - clip["at"]
        incoming = angle(clip, clip["start"] + offset)
        if transition != "cut":
            # FFmpeg blend counts N from 1. W is each Y/U/V plane's own width.
            fraction = f"((N+{offset})/{clip['duration']})"
            if transition == "wipe":
                # Round to the nearest column like the canvas clip rectangle.
                fraction = f"lte((2*X+1)*{clip['duration']},2*W*(N+{offset}))"
            if transition == "dip":
                outgoing = black()
            elif previous:
                outgoing = angle(previous, previous["end"] + offset)
            else:
                outgoing = visible or black()
                fraction += f"*{alpha:.9f}"
                alpha = 1  # Already combined this layer with the lower picture.
            incoming = node(f"{incoming}{outgoing}blend=all_expr='B+(A-B)*{fraction}+0.5'")
        if alpha < 1:
            incoming = node(f"{incoming}{visible or black()}blend=all_opacity={alpha:.9f}")
        visible = incoming
    visible = visible or black()
    sp.run([*FFMPEG, "-filter_complex_threads", "4", *inputs, "-filter_complex", ";".join(graph),
            "-map", visible, "-frames:v", str(count), "-threads", "2", "-pix_fmt", "yuv420p",
            "-f", "rawvideo", "pipe:1"], stdout=output, check=True, timeout=1800)


def visible_spans(video, frames):
    """Edits hidden by an opaque layer need no new decoders or seeks."""
    points = {0}
    for track in video:
        for clip in track["clips"]:
            points.update((clip["at"], finish(clip), clip["at"] + clip.get("duration", 0)))
    first, layers = 0, None
    for frame in sorted(points - {frames}):
        current = tuple(layers_at(video, frame))
        if layers is not None and current != layers:
            yield first, frame - first, layers
            first = frame
        layers = current
    yield first, frames - first, layers


def compose(tracks, sources, fps, frames, encoder, destination):
    video = active_tracks(tracks, "video")
    # Feed each exact range into one encoder. No intermediate lossy generations,
    # concat timestamp drift or hundreds of concurrent FFmpeg decoders.
    command = [*FFMPEG, "-f", "rawvideo", "-framerate", str(fps), "-pixel_format", "yuv420p",
               "-video_size", "1920x1080", "-color_primaries", "bt709", "-colorspace", "bt709",
               "-color_trc", "bt709", "-color_range", "tv", "-i", "pipe:0", *encoder, destination]
    with sp.Popen(command, stdin=sp.PIPE) as writer:
        try:
            for first, count, layers in visible_spans(video, frames):
                video_span(layers, sources, fps, first, count, writer.stdin)
            writer.stdin.close()
            if writer.wait(timeout=120):
                raise RuntimeError("Could not encode the sequence.")
        finally:
            if writer.poll() is None:
                writer.kill()


def audio_span(clips, master, audio_path, fps, first, end, output):
    """Mix floating-point channels, clamp once to PCM after the master gain."""
    count = samples(end, fps) - samples(first, fps)
    graph = [f"anullsrc=r={RATE}:cl=stereo,atrim=end_sample={count}[bed]"]
    inputs, streams = [], ["[bed]"]
    for track, clip in clips:
        at, stop = clip["at"], finish(clip)
        if at >= end or stop <= first:
            continue
        i = len(streams) - 1
        origin = max(first, at)
        offset = samples(origin, fps) - samples(at, fps)
        delay = samples(origin, fps) - samples(first, fps)
        # Source and timeline boundaries can round one sample apart at rates
        # that do not divide 48 kHz. Never read beyond the selected source Out.
        length = min(samples(stop, fps) - samples(at, fps),
                     samples(clip["end"], fps) - samples(clip["start"], fps))
        start = samples(clip["start"], fps) + offset
        inputs.extend(["-protocol_whitelist", "file", "-f", "wav", "-ss", f"{start / RATE:.9f}",
                       "-i", audio_path(clip["media"])])
        gain = track["gain"] * clip.get("gain", 1) * master
        left = gain * (1 - max(0, track["pan"]))
        right = gain * (1 + min(0, track["pan"]))
        # Preserve clip-relative fade timing when a long take spans two batches.
        chain = (f"[{i}:a]atrim=end_sample={min(length - offset, count - delay)},"
                 f"asetpts=PTS-STARTPTS+{offset},aformat=sample_fmts=fltp,"
                 f"pan=stereo|c0={left:.9f}*c0|c1={right:.9f}*c1")
        fade_in = samples(clip.get("fadeIn", 0), fps)
        fade_out = samples(clip.get("fadeOut", 0), fps)
        if fade_in:
            chain += f",afade=t=in:ss=0:ns={fade_in}"
        if fade_out:
            chain += f",afade=t=out:ss={max(0, length - fade_out)}:ns={fade_out}"
        label = f"[a{i}]"
        graph.append(chain + f",asetpts=PTS-STARTPTS,adelay={delay}S:all=1" + label)
        streams.append(label)
    graph.append("".join(streams) + f"amix=inputs={len(streams)}:duration=first:normalize=0[mix]")
    sp.run([*FFMPEG, *inputs, "-filter_complex", ";".join(graph), "-map", "[mix]",
            "-f", "s16le", "pipe:1"], stdout=output, check=True, timeout=600)


def mix(tracks, master, audio_path, fps, frames, video, destination):
    clips = [(track, clip) for track in active_tracks(tracks, "audio") for clip in track["clips"]]
    if not clips:
        video.replace(destination)
        return False
    # At most 32 new clips plus continuations from the preceding batch.
    points = sorted({0, frames, *sorted(c["at"] for _, c in clips)[32::32]})
    sound = destination.with_suffix(".pcm")
    with sound.open("wb") as output:
        for first, end in zip(points, points[1:]):
            audio_span(clips, master, audio_path, fps, first, end, output)
    if sound.stat().st_size != samples(frames, fps) * SAMPLE_BYTES:
        raise RuntimeError("The mixed audio length does not match the sequence.")
    sp.run([*FFMPEG, "-i", video, "-f", "s16le", "-ar", str(RATE), "-ac", "2", "-i", sound,
            "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
            "-movie_timescale", str(fps * 1000), "-movflags", "+faststart", destination],
           check=True, timeout=900)
    return True

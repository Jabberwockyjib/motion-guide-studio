# Direct a shot with Camera Studio

Camera Studio is an optional Mac editor for C++ Motion Guide. You can start with a camera move from a prompt, edit it by hand and render a new take. The original scene and the usual command line still work on their own.

## Start

Use the [Mac setup](SETUP.md#mac) for Python 3.9+, Xcode Command Line Tools, FFmpeg with libx264, and FFprobe. The browser needs WebGL 2. Only open trusted projects because the renderer compiles and executes the film's C++ code.

Double-click **Camera Studio.command** in Finder, or run these commands in the repository folder.

```sh
python3 mac_guide.py --check
python3 camera_studio.py coast --shot 1
```

A local web server opens your browser. Keep its Terminal open while you work. Press Control-C there to stop. Use `--no-open` to print the local URL without launching a browser. No account, AI assistant or cloud render is needed.

## Make your first move

1. Pick a shot. Press Space to watch the original move. Scrub to the middle of the shot.
2. Drag the preview in **Orbit** to change the viewpoint. **Pan** moves the camera and target together. **Dolly** changes the distance to the target. Scrolling over the picture also dollies.
3. In **Camera path**, drag the cyan camera or gold target. Switch between **Top** (X/Z), **Side** (Z/Y) and **Front** (X/Y). Drag the background to pan the map, scroll to zoom or use the fit icon. Map navigation leaves the shot untouched.
4. Adjust the lens in millimetres or roll in degrees. Type coordinates in metres or drag their axis letters, holding Shift for larger steps. Y points up. Aim slightly off the vertical to keep the camera's right axis defined.
5. Click the timeline diamonds to revisit keys. The first edit pins the original endpoints unless you edit an endpoint itself. **Smooth** eases each change in and out. **Linear** applies it at a steady rate. The dotted path shows the original move.
6. Press **C** to compare the original, then press it again to resume editing. Use **Reset shot** to remove a shot's edits. Undo and redo work across shots within a session.
7. **Save path** stores keys for all shots in `films/<film>/camera-path.json`. **Render shot** exports the current edit, including unsaved changes. Its arrow menu also offers **Render full guide**.

| Shortcut | Action |
| --- | --- |
| Space | Play or pause |
| Left / Right | Step one frame |
| K | Add or remove a key at the current frame |
| C / G / F | Compare original / grid / expand preview |
| Command-Z / Shift-Command-Z | Undo / redo |
| Command-S | Save the path |

## Export and handoff

The preview uses the real animated C++ geometry in WebGL. Its antialiasing and shading can differ slightly from the native render. Playback can skip display frames on heavier shots. Export uses the film's exact frame rate and validates the silent 1920 × 1080 H.264 file. New takes and their JSON metadata go to `renders/<film>/camera-takes/`. The metadata includes the camera plan used for that take.

To reuse the saved edits without opening a browser, substitute your film name and shot number.

```sh
python3 camera_studio.py coast --render --shot 1
python3 camera_studio.py coast --render
```

To render the original C++ move with no manual changes, run `python3 mac_guide.py coast --shot 1`. The usual launcher ignores the saved camera path. Use `--out` with a fresh MP4 filename for an explicit output path. Nothing is submitted to an external video service.

## For film authors

Each key stores the camera XYZ, target XYZ, lens and roll at a shot-local frame. The editor interpolates **differences from the authored camera**. Changing the lens preserves the original position, tracking and timing. Before the first key and after the last, the closest correction holds. There is no interpolation across shots.

A camera plan is tied to the film's C++ source revision. Restart the editor after changing C++ files. If a saved plan belongs to an older revision, keep a copy under a different name and review the new framing before making a new plan. Saved camera plans and local preferences are ignored by Git.

To customize the launcher, create `camera-studio.local.json` beside `camera_studio.py`. All fields are optional. An internal cut is the first frame in a new coordinate system within one shot. If your film has them, list them by shot number in `cuts`. The editor will pin the frames on both sides on first edit. Omit this field for continuous shots.

```json
{"film":"coast","title":"Coast","shot":1,"cuts":{}}
```

On macOS, run `python3 -B tests/camera_studio_test.py` for CPU integration tests. With Node 18 or later, run `node --test tests/camera_path.mjs` to check browser interpolation. Node is optional for editing and rendering.

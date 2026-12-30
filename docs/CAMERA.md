# Direct a shot with Camera Studio

Camera Studio is an optional Mac editor for C++ Motion Guide. You can start with a camera move from a prompt, edit it by hand and render a new take. The original scene and the usual command line still work on their own.

Double-click a live C++ clip in [Sequence](EDITING.md#edit-cameras-across-c-films) to open its camera. For an independent camera, select a live clip, press **Command-D** and double-click the copy. **Save take** stores that angle with the cut. Use the film picker to switch cameras and **Back to cut** to see your changes.

See [Co-Director and Sequence](EDITING.md) for AI camera proposals, editing chat, video layers, transitions and stereo mixing.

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
5. Click the timeline diamonds to revisit keys. The first edit pins the original endpoints unless you edit an endpoint itself. Choose a timing curve for the shot or for a single move under **Interpolation**. The dotted path shows the original move.
6. Press **C** to compare the original, then press it again to resume editing. Use **Reset shot** to remove a shot's edits. Undo and redo work across shots within a session.
7. **Save path** stores keys for all shots in `films/<film>/camera-path.json`. **Render shot** exports the current edit, including unsaved changes. Its arrow menu also offers **Render full guide**.

| Shortcut | Action |
| --- | --- |
| O / P / D | Orbit / Pan / Dolly |
| Shift + drag in preview | Pan temporarily |
| Space | Play or pause |
| Left / Right | Step one frame |
| K | Add or remove a key at the current frame |
| C / G / F | Compare original / grid / expand preview |
| Command-Z / Shift-Command-Z | Undo / redo |
| Command-S | Save the current path or the independent take with its cut |
| Shift-Command-S | Open [Projects](EDITING.md#save-a-project) to save everything together |
| ? | Open Help or start the [tutorial](EDITING.md#take-the-guided-tour) |

## Time a move between keys

In **Camera → Interpolation**, set **Shot** to the default curve for that shot. Scrub between two keyframes to see their frame range and a cyan line on the timeline. Choose a curve next to the frame range to change just that move. Choose **Use shot** to follow the shot setting again. At a keyframe, the range starts there. At the last key, it shows the move into that key. Adjacent frames have no intermediate position to adjust.

| Curve | How the camera adjustment changes |
| --- | --- |
| Linear | Changes at a steady rate. |
| Gentle | Blends Linear and Smooth equally. Keeps some speed through the keys. |
| Smooth | Starts and ends at zero speed. This is the default. |
| Smoother | Lingers near both keys and travels faster through the middle. |
| Ease In | Starts slowly and accelerates. |
| Ease Out | Starts quickly and decelerates to a stop. |

For example, add a key in the middle of a push toward a subject. Use **Ease In** on the first half and **Ease Out** on the second. Press Space from the beginning to watch the camera accelerate through the middle key and settle on the subject. The curves apply to your adjustments. Any movement in the underlying C++ shot still plays.

## Arrange your workspace

On a desktop, drag the header of **Shots**, **Preview**, **Timeline**, **Camera path** or **Camera**. Drop on the center of another panel to swap, or near its edge to dock above, below or beside it. The shaded area previews the destination. You can also click the dotted handles of two panels in sequence to swap them.

- Drag a divider to resize. With a divider focused, use arrow keys for 10-pixel steps or hold Shift for 40-pixel steps. Double-click to balance the split. Escape cancels a drag.
- **Layout → Preview beside path** puts the two views side by side. **Layout → Reset layout** restores the starting arrangement and keeps your camera changes.
- Camera Studio remembers the layout across films and restarts in the local checkout’s `.build/studio-layout.json`. Layout changes save independently from **Save path**. Smaller windows temporarily use a simpler layout. Widen the window to restore the saved one. **F** toggles the expanded preview without losing the layout.

## Export and handoff

The preview uses the real animated C++ geometry in WebGL. Its antialiasing and shading can differ slightly from the native render. Playback can skip display frames on heavier shots. Export uses the film's exact frame rate and validates the silent 1920 × 1080 H.264 file. New takes and their JSON metadata go to `renders/<film>/camera-takes/`. The metadata includes the camera plan used for that take.

To reuse the saved edits without opening a browser, substitute your film name and shot number.

```sh
python3 camera_studio.py coast --render --shot 1
python3 camera_studio.py coast --render
```

To render the original C++ move with no manual changes, run `python3 mac_guide.py coast --shot 1`. The usual launcher ignores the saved camera path. Use `--out` with a fresh MP4 filename for an explicit output path. Nothing is submitted to an external video service.

## For film authors

Each key stores the camera XYZ, target XYZ, lens and roll at a shot-local frame. The editor interpolates **differences from the authored camera**. Changing the lens preserves the original position, tracking and timing. The optional `segments` object maps each starting keyframe number to its timing curve. New keys inserted within an override inherit that curve. Before the first key and after the last, the closest correction holds. There is no interpolation across shots.

A camera plan is tied to the film's C++ source revision. Restart the editor after changing C++ files. If a saved plan belongs to an older revision, keep a copy under a different name and review the new framing before making a new plan. Saved camera plans and local preferences are ignored by Git.

To customize the launcher, create `camera-studio.local.json` beside `camera_studio.py`. All fields are optional. An internal cut is the first frame in a new coordinate system within one shot. If your film has them, list them by shot number in `cuts`. The editor will pin the frames on both sides on first edit. Omit this field for continuous shots.

```json
{"film":"coast","title":"Coast","shot":1,"cuts":{}}
```

On macOS, run `python3 -B -m unittest discover -s tests -p '*_test.py'` for CPU and local server integration tests. With Node 20 or later, run `node --test tests/*.mjs` to check camera interpolation, panel layout and timeline operations. Node is optional for editing and rendering.

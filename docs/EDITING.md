# Direct a move and cut a sequence

Start [Camera Studio](CAMERA.md) on your Mac. Use the three buttons in the top bar to switch between Camera, Co-Director and Sequence. Camera and Sequence work without an AI account.

## Try a camera proposal

![Co-Director with a camera direction, three locked poses and frame range](assets/director.png)

1. Open **Camera** and choose a shot. Scrub to an important frame and drag in the preview to set your framing.
2. Switch to **Co-Director**. The panel shows the shot, playhead, lens, roll, camera position and target. Set an inclusive **In** and **Out** range with the number fields or the buttons next to them. A purple line marks the selected frames.
3. Click **Lock frame** to protect the current pose. **Lock keys** protects all existing keys. The first and last poses start locked on shots longer than two frames. Click an amber frame chip to unlock it. Locks apply to suggestions during this session. You can still edit by hand.
4. Choose an assistant. Describe the camera movement and click **Suggest move**, or press Command-Enter in the direction box. The quick ideas fill the box for you to edit.
5. Press **C** to compare **A · Yours** with **B · Proposal**. The dotted line in the path view shows your previous camera while B is active. Click a proposed frame to inspect it, or **Play move** to watch the range.
6. Choose **Apply move** to add one undoable edit, or **Discard** to return to your own move. Use **Save path** when you want to keep an accepted change across sessions. Switch back to Camera to refine individual keys.

Try this on the first shot of the included Coast film.

> Keep the lighthouse centered. Arc a few degrees to the right and ease closer to the lantern, then return to the original wide framing. Keep the horizon level.

### Assistants and privacy

- **Claude Code** and **Codex CLI** use an installed, signed-in command line tool. The picker checks for the executable. You may still need to sign in through Terminal. Reopen Camera Studio after installing or updating a CLI. If a CLI doesn't support the required options, use the copy and paste workflow.
- **Antigravity** uses a manual exchange. Choose **Prepare brief**, then **Copy brief**. Paste it into your assistant, copy the JSON reply into the editor and click **Preview reply**. You can use this option with any assistant that can return structured text.
- **Suggest move** sends your direction, shot title, timing, key and lock indices, timing curves and sampled camera values to the selected provider through its CLI. Your provider's usage and billing rules apply. The editor does not include images, videos or C++ files in that brief. Describe the subject and its motion because the assistant receives numbers instead of a picture. The manual brief stays local until you share it.
- The editor checks the proposed keys, camera aim, lens, selected range and locks. It preserves poses outside the range and both sides of configured cuts. To preserve an existing curved move exactly, a partial edit may add extra keys outside the selection. A valid pose can still frame the subject poorly. Review the entire move before applying.

## Assemble a sequence

![Sequence view with three trimmed Coast shots, source bin, program monitor and timeline](assets/sequence.png)

**Sequence** is a single video track with straight cuts. Use it to assemble a silent motion guide. It does not mix sound or add transitions.

1. Choose a shot under **Sources**. Play or scrub to the first frame you want and press **I**. Move to the last frame and press **O**. Both frames appear in the cut. The fields also accept exact frame numbers.
2. Add the selected range to the timeline. Use the **+** beside a source to append its marked range again. **Add all shots** appends the entire film in shot order.
3. Click a timeline clip to inspect it. Drag it to change the order or use **Move left** and **Move right**. Drag a clip edge to trim it. Later clips close the gap automatically. **Full length** restores the source range.
4. Scrub the ruler to a cut point and press **S**. The frame under the playhead becomes the first frame of the second clip. Duplicate and delete clips as needed. The zoom controls change the timeline scale.
5. Press Space to play the current source or sequence. From a source preview, choose **Back to timeline** to watch the cut. Use **Save sequence** to keep the edit list. **Render sequence** writes a fresh 1920 × 1080 H.264 MP4 and JSON record under `renders/<film>/camera-takes/`.

Each shot in the current film follows its latest camera edits, including applied changes you have yet to save. **Save path** and **Save sequence** are independent. Save both before closing if you changed both. To use two different cameras for one shot, render the first take, import that MP4 as a fixed angle, then adjust the live shot.

### Importing and storing media

Use **Import** to add a local MP4, MOV, M4V or WebM, including a shot rendered from another film. Up to 512 MiB and 10 minutes per file are supported. The editor converts the picture to the project frame rate and fits it in 1080p, adding bars as needed. It leaves the original file alone and discards audio from the working copy. This happens on your Mac.

The sequence stores up to 500 clips. The list lives in `films/<film>/timeline.json` and uses zero-based frame numbers with an exclusive end in JSON. Keep the corresponding `.build/studio-sequences/<film>/<fps>/` folder with it. The normalized media lives there, so removing that folder can break a saved sequence. Both paths are ignored by Git. Restore missing media or rename a conflicting timeline before starting a new one.

### Sequence shortcuts

| Key | Action |
| --- | --- |
| Space | Play or pause |
| Left / Right | Step a frame |
| I / O | Set the first or last included frame |
| S | Split at the playhead |
| Delete / Backspace | Remove the selected clip |
| Command-Z / Shift-Command-Z | Undo / redo a timeline edit |
| Command-S | Save sequence |

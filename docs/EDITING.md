# Direct a move and cut a sequence

Start [Camera Studio](CAMERA.md) on your Mac. Use the three buttons in the top bar to switch between Camera, Co-Director and Sequence. Camera and Sequence work without an AI account.

## Take the guided tour

Press **?** in Camera Studio or click **Help center → Start tutorial**. The seven steps highlight controls in your own editor. You choose each edit. Press Escape to pause, then use **Resume tutorial** or **Restart**. Search Help for a tool, shortcut or problem.

![A guided lesson highlights lens presets for the second take](assets/tutorial.png)

## Save a project

1. Open **Projects** using the folder button or **Shift-Command-S**. Give the work a name in **Overview** and click **Save project**. The first save opens a new working folder. Your starting films and cut stay in place.
2. Under **Prompts**, add camera, edit, video, audio or image prompts and production notes. Label them by shot or subject, search, edit or copy them. Directions submitted to Co-Director or prepared for manual exchange appear in the draft. Review them before saving or sharing. The notebook omits assistant responses, generated briefs and chat history.
3. Use **Sequence → Import** for video or sound. In a saved project, use **Projects → Files → Add reference** for JPG, PNG, WebP, HEIC, PDF, TXT or Markdown files up to 32 MiB. Scripts and reference images stay available in Finder. The Files view can play imported media and rendered movies.
4. Use **Save project** again to save all current camera edits, takes, timeline and prompts in one action. Media imports, references and renders go straight into the working folder. **Save a copy** creates an independent project for another version. An existing project name is protected against replacement.
5. Return through **Projects → Open** or double-click **Open Project.command** in the project folder. From the checkout, the equivalent command is `python3 camera_studio.py --project my-project --sequence`. Only open projects you trust because they run local C++.

### What to back up

Use **Files → Show in Finder**. Back up the whole `Projects/<name>/` folder. It is local to this checkout and excluded from Git. To move to another Mac, place it in the same Studio version’s `Projects/` directory. Studio rebuilds C++ locally and checks the saved sources against their recorded revisions. Keep external dependencies used by custom C++ films available separately.

| In the folder | Contents |
| --- | --- |
| `project.json` and `timeline.json` | Project name, film revisions, selection, tracks, trims, transitions, independent cameras and mix |
| `films/<film>/` | Private copies of film.cpp, local C++ headers and source camera paths |
| `Prompts.json` and `References/` | Labeled prompts, notes, reference artwork and scripts |
| `Media/Video/` and `Media/Audio/` | Originals of new imports, separated by import ID to protect matching filenames |
| `Media/Playback/` | Frame-matched picture and sound used by the editor. Older imports may have only these copies. |
| `Exports/<film>/` | Local renders and their metadata. The first save includes existing main film movies and linked shots rendered in the current session. |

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

![Coast with two picture layers, two audio tracks, transitions and the Edit Co-Director panel](assets/sequence.png)

Open **Sequence** for the timeline, or add `#sequence` to your local Studio URL. The five panels have their own layout. Drag the dotted handle on Sources, Program, Inspector, Edit Co-Director or Timeline. Drop it in the center of another panel to swap, or near an edge to dock there. You can also click two handles to swap. Drag the dividers or focus one and press arrow keys. Hold Shift for larger steps. Double-click a divider to balance its sides.

**Layout → Wide monitor** stacks Sources and Inspector. **Reset layout** restores the default. Studio remembers the arrangement in `.build/sequence-layout.json`, separately from Camera. A narrow window keeps its own arrangement in `.build/sequence-compact.json`. Scroll to reach lower panels on a small screen.

### Edit cameras across C++ films

![A timeline made entirely of live shots from Alpine and Coast, with the Edit camera button in Inspector](assets/live-films.png)

A **live C++ shot** points to a film, shot number and source range. Studio samples the scene geometry and draws it with the current camera in the monitor. **Video files** are optional fixed recordings. A single cut can use live shots, recordings or both. Export renders the live angles locally and composites them with the other tracks.

Try this with the included films on a Mac.

1. Run `python3 camera_studio.py coast --sequence`. Under **Sources**, click **Link C++ film**, select **alpine** and click **Link film**. This builds and runs local C++ code. Link only films you trust.
2. Click **+** next to **Alpine pass**. Change the source filter to **coast** and add **Alongside the sail**. **All** shows every loaded film and imported file. **Add all shots** follows the current film filter.
3. Park the playhead on the picture you want to change. Click the camera icon on that clip, double-click the clip, or select it and choose **Edit camera** in Inspector. Camera opens the original shot at the matching frame, including its In trim. The camera button also works in source preview. For a locked track, unlock it before using the shortcut.
4. Adjust the camera or keyframes. Use the film picker above the preview to switch among loaded films in Camera and Co-Director. Each has its own camera path, undo history and Co-Director locks. A dot marks films with unsaved camera edits.
5. Use **Back to cut** or the **Sequence** tab. The program monitor and export use your current edits immediately. **Save path** in Camera saves the active film's camera settings. **Save sequence** saves the cut in the film you launched. Save each changed film's path to keep its adjustments after a restart.

### Cut to a second camera

Choose an unlocked C++ clip and press **Command-D** or click **Duplicate**. The new clip starts with a copy of the current camera path, including unsaved keys. Later clips on that track move forward. Other tracks keep their timing.

Double-click the blue **Take 2** clip, change the lens, and use **Back to cut**. Each duplicate has its own keyframes, timing and Co-Director locks. **Save take** saves the sequence with its independent cameras. **Save project** also saves source paths and prompts. When you split an independent take, each side gets its own camera. Moving a take keeps its path even if the display number changes.

Adding the same shot again from Sources follows the shared film camera. Duplicate a timeline clip for a separate angle. To cut between angles during the same action, trim the end of the first clip and start the second at the next source frame. The two angles still share the C++ geometry and animation. Edit those in the C++ source in your code editor.

**Adding a film.** Put each project in `films/<name>/film.cpp` in this checkout. See [Directing in C++](DIRECTING.md). Direct links require the same frame rate as the timeline. A different-rate video import is conformed on your Mac. The timeline records the source revision for each linked clip and reopens the films it uses. On a new Mac, use **Link C++ film** to reconnect trusted revisions. If the C++ source changes, keep the old revision available for saved cuts or start a new cut from the revised source. Studio checks revisions before saving or exporting.

### Build a cut

1. Choose a shot or imported file in **Sources**. Scrub and press **I** at the first frame to include, then **O** at the last. Use **Timeline** to return to the program monitor.
2. Click a track label to target it. Press **+** beside a source to append its marked range. **Place at playhead** places it in a gap. **Add all shots** appends the full C++ film. Use **+ Video** or **+ Audio** to create more tracks. V2 appears over V1. Empty space reveals lower layers or black.
3. Click a clip to inspect it. **Position** sets its start on the timeline in frames. Drag a clip to another matching track or into a gap. Edges snap near cuts and the playhead. Hold Option to move freely. Drop over another clip on the same track to reorder, or use the left and right buttons. Clips on one track cannot overlap.
4. Drag a clip edge to trim. With **Ripple** on, trimming or deleting shifts later clips on that track. With Ripple off, deleting leaves a gap and trims preserve the timeline positions of the remaining frames. Picture and sound are independent. To maintain sync, trim them together by applying the same frame changes on each track.
5. Press **S** to split the selected track at the playhead. Duplicate inserts a copy and pushes later clips on the same track forward. To remove a track, clear its clips, click its label and choose **Remove empty track** in Inspector.

Each C++ shot follows the current camera path, including unsaved adjustments. To use two views of one shot, render the first take, import it as a fixed angle and adjust the live C++ shot.

### Transitions and sound

Select the **incoming video clip** and choose **Cut**, **Dissolve**, **Wipe** or **From black** in Inspector. Set the length in frames. At 24 fps, 12 frames is half a second. A dissolve or left-to-right wipe continues the adjacent outgoing take beyond its trim, holding the last source frame if it runs out. After a gap, the transition reveals the new clip over the layers below. The cut stays the same length. Use **Opacity** for a sustained blend.

**Import** accepts MP4, MOV, M4V, WebM, WAV, MP3, M4A, AAC, FLAC, OGG and AIFF files up to 512 MiB and 10 minutes each. Video is fitted to 1080p at the project frame rate. Studio converts sound to stereo 48 kHz PCM for local editing and displays its waveform. Importing leaves originals alone. Adding a video with sound places its audio on an available audio track at the same frame. You can also choose **Add audio only**. Reimport older silent working copies from their original files to recover sound.

- Click an audio clip to adjust its gain and the number of frames to fade in or out. Crossfade two sounds by overlapping them on separate tracks and fading one out while the other fades in.
- Select an audio track to adjust gain and stereo pan. The **Master** fader controls the entire mix. Gain is linear, so 100% is unity and 50% halves amplitude. Lower levels if the sum clips. Pan reduces the opposite channel.
- **M** mutes and **S** solos. Video and audio have separate solo groups. Muting wins over solo. Lock a track to protect its clips and settings during manual or assisted editing. A master change still affects the overall sound.

### Edit with chat

Choose **Claude Code** or **Codex CLI** inside **Edit Co-Director**. Ask a question or request a specific change. Press **Send** or Command-Enter. For example, try the following direction.

> Leave V2 alone. Add a six-frame dissolve at the second cut on V1. Lower A2 to 40% and fade out A1 over the last 18 frames. Keep the full running time.

The editor sends the current cut, playhead, selection, settings, source lengths, your request and up to four recent exchanges for that assistant through its CLI. Account usage may apply. The assistant gets aliases for imported sources in the cut. It receives no picture, audio, filenames or track names from Studio. Tell it what A1 and A2 contain and where the beats fall. It can propose trims, cuts, clip placements, transitions and mixer changes on existing tracks. It cannot listen for beats or inspect the imagery from this brief.

For a separate ChatGPT conversation or another assistant, select **ChatGPT · copy & paste**. Enter a direction, click **Prepare brief**, then **Copy edit brief**. Paste the text into your chat and paste the returned JSON into **Preview reply**. Prepare a new brief if the cut has changed. Studio cannot read other chats. Each edit conversation is separate from camera suggestions and stays in this browser tab until cleared or reloaded.

Review a proposal by playing or scrubbing the timeline. **Discard** returns to your own cut. **Apply edit** adds one undoable change. Proposals cannot save or render. Studio rejects unknown sources, locked-track changes, invalid controls, overlaps and out-of-bounds ranges.

### Save and export

In a named project, **Save sequence** writes the project’s `timeline.json`. **Save project** also saves source cameras and the prompt notebook.

When working directly on a film, **Save sequence** writes `films/<film>/timeline.json`. Keep its media in `.build/studio-sequences/<film>/<fps>/`. Both paths are ignored by Git. Back up both together. Previous single-track edits open as V1 with an empty A1. The file only changes when saved. Older editors cannot open the new multitrack format. A mismatched source or missing import blocks saving until restored. **Save path** and **Save sequence** are independent. Save both if you edited both.

Sequences support up to 32 tracks, 500 clips and 10 minutes. JSON frame ranges start at zero and exclude the end. The last clip end determines duration, including muted tracks. **Render sequence** writes a fresh 1920 × 1080 H.264 MP4 and a JSON record under `Exports/<film>/camera-takes/` inside a project or `renders/<film>/camera-takes/` for a standalone film. An active audio track with clips adds stereo AAC. Mute audio tracks to export a silent guide. Playback may skip frames under load. Pause for precise inspection. The camera renderer and ordinary command-line guide exports keep their original silent workflow.

### Sequence shortcuts

| Key | Action |
| --- | --- |
| Space | Play or pause |
| Left / Right | Step one frame |
| I / O | Set the first or last included frame |
| S | Split at the playhead |
| Command-D | Duplicate with an independent camera for a live shot |
| Shift-Command-S | Open Projects |
| ? | Open the Help center and tutorial |
| Delete / Backspace | Remove the selected clip |
| Command-Z / Shift-Command-Z | Undo / redo an edit |
| Command-S | Save sequence |
| Command-Enter in chat | Send or preview |

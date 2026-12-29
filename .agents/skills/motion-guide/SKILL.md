---
name: motion-guide
description: Create, preview or render a local C++ motion guide from a shot list, or open the optional manual camera editor on Mac. Use for scene timing, framing, camera moves, multitrack editing and guide MP4s.
---

# Motion guide

Work from the repository root. Read AGENTS.md for the platform commands. Apply the user's requested scope. A shot-list request can end with the timed list.

- **Open an existing move.** List films with the platform launcher and `--list`. Inspect shots with `<film> --info`. On a Mac, use `python3 camera_studio.py <film> --shot N` for hands-on editing. Keep the process alive and give the user its loopback URL. If the user asks for a scripted move, work in C++ without opening the editor.
- **Collaborate on a move.** The optional Mac Co-Director panel proposes moves for review. Follow docs/EDITING.md for locks, preview and Apply. Keep provider requests user-directed. The editor sends camera context and the direction to the selected assistant.
- **Assemble a cut.** Use `python3 camera_studio.py <film> --sequence` on Mac to layer live shots from multiple trusted same-fps C++ films with optional imported video, transitions and mixed audio. Link films from Sources and use Edit camera to adjust the selected shot. Repeated uses share its camera path. Save changed paths in each film and keep source revisions. Respect track locks. Use the Edit Co-Director brief in docs/EDITING.md for timeline proposals. The user reviews and applies them. Mute audio tracks for silent guides. Preserve timeline.json and the corresponding imported media under .build/studio-sequences. Save path and Save sequence separately. The command line camera render exports the authored shot order.
- **Build a new sequence.** Map the brief to whole frames, normally at 24 fps. Include subject motion, lens, camera position, target and reveal per shot. Scaffold a unique lowercase name with `--new`. Follow docs/DIRECTING.md to implement the stages. Check the total with `--info`.
- **Render.** Use the platform launcher with `<film> --shot N` for one shot or `<film>` for the full guide. To apply saved manual edits use `python3 camera_studio.py <film> --render` on a Mac, adding `--shot N` for a single shot. Preserve existing takes. If a saved camera plan no longer matches the source, explain the conflict instead of silently dropping edits.
- **Review.** Check the output JSON for frame count, fps and renderer. Inspect frames near the requested move or cut. Return the local MP4, timing and replay command. Keep appearance references separate from the motion guide. Publishing or paid generation requires user direction.

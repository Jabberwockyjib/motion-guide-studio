# Motion Guide Studio

Block a scene in C++, dial in the camera by hand or with a coding assistant, and render a silent 1080p motion guide. Use the MP4 to plan an edit or to guide a video model.

[![Camera Studio showing the lighthouse shot, timeline, camera path and framing controls](docs/assets/studio.png)](docs/CAMERA.md)

[Download ZIP](https://github.com/Jabberwockyjib/motion-guide-studio/archive/refs/heads/main.zip) · [Install tools](docs/SETUP.md) · [Camera controls](docs/CAMERA.md) · [Co-Director and Sequence](docs/EDITING.md) · [Directing in C++](docs/DIRECTING.md) · [Workflow](WORKFLOW.md)

## Mac quick start

With Python 3.9+, Xcode Command Line Tools, FFmpeg with libx264 and FFprobe installed, run the following commands in Terminal.

```sh
git clone https://github.com/Jabberwockyjib/motion-guide-studio.git
cd motion-guide-studio
python3 mac_guide.py --check
python3 camera_studio.py coast
```

You can also double-click **Camera Studio.command** in Finder. Keep Terminal open while you work. The editor runs on your Mac in a browser with WebGL 2. No install script, API key, AI account or video credits are needed. Only run films from sources you trust, since each film contains executable C++.

**Learn in the editor.** Press **?** and choose **Start tutorial**. [Cut to a second angle](docs/EDITING.md#cut-to-a-second-camera) by selecting a C++ clip in Sequence, pressing **Command-D** and editing the copy’s camera independently.

**Keep the production together.** Use [Projects → Save project](docs/EDITING.md#save-a-project) to collect your C++ films, camera paths, timeline, media, prompts and renders. Add scripts and visual references in Files. Reopen from Projects or double-click **Open Project.command**.

**Try a move.** Select **Approach the cape**, scrub to the middle of the shot and drag the preview to orbit the lighthouse. Drag the cyan camera or gold target below the picture. Press Space to play and C to compare the original. **Save path** stores your changes separately. **Render shot** creates a new MP4. Its arrow menu exports the full guide.

**Direct the shot.** Press **O** for Orbit, **P** for Pan or **D** for Dolly. Choose from six timing curves for the shot or one move between keys. Drag panel headers to rearrange the workspace and dividers to resize it. [Explore timing and layout controls](docs/CAMERA.md#time-a-move-between-keys).

**Try a suggestion.** In [Co-Director](docs/EDITING.md#try-a-camera-proposal), lock the frames you like and describe a move. Compare it to your camera before applying. Claude Code and Codex CLI can generate suggestions directly. Antigravity uses a copy and paste brief. Direct requests send numeric camera context, the shot title and your direction to your provider and can use account credits.

**Use several C++ films.** Run `python3 camera_studio.py coast --sequence`, choose **Link C++ film** and add shots from Alpine. Double-click a live clip to adjust its camera at the matching frame. [Return to the cut](docs/EDITING.md#edit-cameras-across-c-films) to see the change. Video imports are optional.

**Cut a sequence.** Switch to [Sequence](docs/EDITING.md#assemble-a-sequence) to layer shots, trim clips, add transitions and mix stereo audio. Rearrange the panels to suit your screen. Ask [Edit Co-Director](docs/EDITING.md#edit-with-chat) for a change, preview it, then apply or discard. Export a 1080p MP4 with the mix or a silent guide.

[![Layered video, sound, transitions and editing chat in Sequence](docs/assets/sequence.png)](docs/EDITING.md#assemble-a-sequence)

## Choose how you work

| Workflow | Start here |
| --- | --- |
| Visual editor on Mac | Orbit, pan, dolly, change the lens and roll, and edit keyframes in [Camera Studio](docs/CAMERA.md). |
| Prompt or C++ on Mac and Windows | Follow the [shot-list workflow](WORKFLOW.md) or edit [a film](docs/DIRECTING.md) directly. The standard launcher uses the camera written in C++. |
| Combine both on Mac | Start with a scripted move. Open the film in Camera Studio and save your refinements. Run `python3 camera_studio.py coast --render` to reuse the saved path. |

### Claude Code, Antigravity and Codex

Open **the repository root** as your workspace. Start Claude Code there with `claude`, or use **Open Folder** in the Antigravity IDE. The repository includes a [Claude Code skill](.claude/skills/motion-guide/SKILL.md) and a matching [Antigravity skill](.agents/skills/motion-guide/SKILL.md). In Claude Code, type `/motion-guide`. In Antigravity, use the same skill where it appears in the slash menu, or paste the plain-language request below.

**Antigravity IDE** also includes a direct path through [workspace tasks](.vscode/tasks.json). Open the command palette, choose **Tasks: Run Task**, then **Motion Guide: Open Camera Studio (Mac)**. Accept `coast` or enter your own film folder. **Motion Guide: Show shot list** and **Motion Guide: Check tools** run on both Mac and Windows. These tasks do not send a chat prompt.

```text
Read .agents/skills/motion-guide/SKILL.md. Preview the first shot of coast.
Keep the original camera.
On a Mac, open Camera Studio so I can adjust the move myself.
```

For prompt-only work, paste a brief into the assistant. Codex and Antigravity can use [AGENTS.md](AGENTS.md). [CLAUDE.md](CLAUDE.md) imports the same project instructions.

```text
Make a new eight-second film of a sailboat rounding a buoy. Begin at
water level. Cut to an overhead tracking shot at three seconds.
Render a local MP4 using the scripted camera. Show me both sides of the cut.
```

If slash commands are unavailable, ask the assistant to read `AGENTS.md` and `.agents/skills/motion-guide/SKILL.md` and run the same brief. See the platform guides for [Claude Code project skills](https://code.claude.com/docs/en/skills) and [Antigravity workspace skills](https://antigravity.google/docs/skills/?tab=ide).

## Windows quick start

The C++ film workflow supports Windows x64 with Visual Studio C++ Build Tools, Python 3.9+, FFmpeg, FFprobe and Direct3D 11. [Windows setup](docs/SETUP.md#windows) covers installation. Camera Studio's interactive launcher currently requires macOS.

```powershell
python doctor.py
python guide.py coast --shot 1
```

## Example films

| Film | Duration | What to explore |
| --- | --- | --- |
| [Coast](films/coast/film.cpp) | 15 s | Approach the lighthouse, track the sailboat and rise past the lantern. |
| [Alpine](films/alpine/film.cpp) | 5 s | Follow a banking plane. Try a wider lens. |
| [Starter](films/starter/film.cpp) | 4 s | Inspect how two cameras cover the same bouncing ball across a cut. |

## Direct your own film

```sh
python3 mac_guide.py --new my-film
# Edit films/my-film/film.cpp or give your assistant a shot list.
python3 mac_guide.py my-film --info
python3 mac_guide.py my-film --shot 1
python3 mac_guide.py my-film
```

On Windows substitute `python guide.py` for `python3 mac_guide.py`. Find the MP4 and frame metadata under `renders/my-film/`. Use `--out` with a fresh filename to preserve an earlier scripted take. The editor always writes new files in `renders/<film>/camera-takes/`.

## Tests

Mac users can run `python3 tests/starter.py --compare-metal` to compare the native renderers and `python3 -B -m unittest discover -s tests -p '*_test.py'` to test the editor, provider validation, timeline and MP4 export. Run `node --test tests/*.mjs` with Node 20+ to test interpolation, panels and clip edits. On Windows use `python tests/starter.py`.

## Credits and license

This project extends [Chase AI’s C++ Motion Guide](https://github.com/cth9191/cpp-motion-guide/tree/59217c675c8528a8ebcd5c2c71b4d9f5f5cad00d) under its [MIT license](LICENSE). The original engine, command-line launchers, Alpine and Starter scenes, [WHITEOUT notes](WHITEOUT.md) and [benchmark](BENCHMARK.md) come from that project. The [original tutorial](https://www.youtube.com/watch?v=ezoixH2YtUQ) demonstrates the motion-guide workflow. This edition adds the visual editor, optional camera overrides, Coast demo and assistant integrations.

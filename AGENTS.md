# Motion Guide Studio

This repository builds silent C++ motion guides. Run commands at the repository root. Use the film requested by the user. The included examples are `coast`, `alpine` and `starter`.

- On macOS, use `python3 mac_guide.py --check` and `python3 mac_guide.py`. On Windows, use `python doctor.py` and `python guide.py`. Follow [setup](docs/SETUP.md) for missing dependencies.
- A new scene belongs in `films/<name>/film.cpp`. Make a new film with `--new <name>`. Read [directing](docs/DIRECTING.md) for the scene API. Keep the renderer unchanged for ordinary film edits.
- Use the scripted camera by default. For hands-on controls on a Mac, use `python3 camera_studio.py <film> --shot 1`. If the user wants their saved edits applied, use `python3 camera_studio.py <film> --render`. See [Camera Studio](docs/CAMERA.md). Preserve existing edits and flag any source mismatch.
- Read [Co-Director and Sequence](docs/EDITING.md) for provider requests and edits. Use Duplicate for independent camera takes. Preserve the saved timeline, imported media and camera paths. Keep named projects together in Projects/<name>/ and open trusted copies with `python3 camera_studio.py --project <name> --sequence`.
- Preserve earlier exports with a fresh `--out` path. Inspect the metadata and representative frames before reporting a successful render. Keep files local unless the user requests a handoff.
- When editing the renderer, run `python3 tests/starter.py` on Mac or `python tests/starter.py` on Windows. For the editor run `python3 -B -m unittest discover -s tests -p '*_test.py'` on Mac and `node --test tests/*.mjs`. Keep both copies of the motion-guide skill in sync.

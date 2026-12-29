# Same Brief Lab — Model Builds (Code-Only Mirror)

Standalone, unedited outputs generated from frozen prompt packs for **Same Brief Lab** episodes.

- **Interactive Viewer Hub:** <https://github.com/appwrks/same-brief-lab-web>
- Each episode folder contains:
  - `prompt-pack/` — exact prompts given to every contender
  - `build-a/`, `build-b/`, `build-c/` — raw generated code + local dependencies (no videos, no site assets)

## Running Builds Locally

Browser ES modules (`import ... from './three.module.js'`) require HTTP:

```bash
cd ep001-3d-snake-evolution/build-a
python3 -m http.server 8000
```

Open `http://localhost:8000` in your browser.

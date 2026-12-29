# ep001-3d-snake-evolution — Model Code Builds

Raw, unedited builds produced from the exact same frozen prompt pack for **ep001-3d-snake-evolution** (*BRICKCOIL 3D*).

## Contents

- `prompt-pack/` — Exact `system-prompt.md` and `user-prompt.md` given to all contenders
- `build-a/` — Output for Build A
- `build-b/` — Output for Build B
- `build-c/` — Output for Build C

## How to Run Locally

ES modules (`import * as THREE from './three.module.js'`) require HTTP:

```bash
cd build-a
python3 -m http.server 8000
```

Open `http://localhost:8000`. Repeat for `build-b/` and `build-c/`.

## Attribution & Licenses

Generated model outputs remain subject to each model's respective license. See the root [LICENSE](../LICENSE) and the interactive comparison hub at <https://github.com/appwrks/same-brief-lab-web>.

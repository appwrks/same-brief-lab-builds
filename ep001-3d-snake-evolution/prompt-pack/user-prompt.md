# Deliverable Brief — BRICKCOIL 3D (Browser Game)

## Goal
Build **BRICKCOIL 3D**, an original, polished, fully playable **3D Snake browser game** using the local **Three.js** library already inside this workspace (`./three.module.js`).

Imagine taking the classic tiny-screen grid-snake core loop and reimagining it as a tactile, modern 3D arcade arena where a growing glowing snake eats apples, collects a smash power-up, and blasts through destructible brick walls.

---

## Hard Technical Constraints
1. **Entry point:** Create a self-contained **`index.html`** in the workspace root (inline CSS and `<script type="module">`) importing Three.js from **`./three.module.js`** (do NOT overwrite or delete `./three.module.js` or `./three.core.js`).
   - Optional: you may split JS into 1–2 small ES module files (`game.js`, etc.) only if cleaner, **or** keep everything in `index.html` for simplicity. Do NOT add a build step (`npm`, Vite, Webpack).
2. **Zero external dependencies:** No CDNs, no Google Fonts, no external textures/models/audio URLs. Use 100% procedural code:
   - Procedural **`CanvasTexture`** / PBR `MeshStandardMaterial` surfaces (e.g., brick grain/mortar, arena tile grid, subtle sheen on the snake and apple).
   - Procedural **Web Audio API** sound effects (apple crunch/chime, brick smash burst, power-up pickup, game-over tone) unlocked on first user interaction, with a visible **Mute toggle** button.
3. **Sandbox safety:** Wrap any `localStorage` usage (e.g., high score) in `try/catch` so running inside `<iframe sandbox="allow-scripts">` (opaque origin) never throws.
4. **Originality:** Keep all visuals, names, colors, and audio 100% original. Do NOT reference or copy "Nokia" or any trademarked game name/asset.
5. **Performance & Viewport:** Smooth `requestAnimationFrame` loop with responsive `resize` handling; fits cleanly inside both desktop (`1280×720`) and narrower iframe viewports without scrollbars or clipped UI.

---

## Required Gameplay & Features
1. **3D Arena & Camera:**
   - Grid-based 3D playfield (e.g., `18×18` or `20×20` tiles) with clear outer boundary walls, crisp floor gridlines, and balanced lighting (hemisphere/ambient + directional light with subtle shadows or strong depth contrast so the player can judge tile positions effortlessly).
   - Readable 3D camera perspective (angled elevated chase/follow camera OR crisp elevated isometric/three-quarter view — choose whichever keeps controls unambiguous and steering effortless).
2. **Core Snake Mechanics:**
   - Distinct 3D snake head (eyes/visor or direction indicator) + rounded/segmented glowing body that smoothly interpolates between discrete grid steps.
   - Reliable **Arrow Keys + `WASD`** controls mapped unambiguously to screen/camera movement.
   - **Input buffering & anti-reversal guard:** queue at least 1–2 rapid directional inputs per step and ignore instant 180-degree self-reversal commands.
   - Eating a **3D Apple / Core Fruit** grows the snake by +1 segment, increments score, plays audio + particle burst, slightly increases pace (capped reasonably), and spawns the next item strictly on an **empty** tile (never inside the snake, active walls, or power-up).
3. **Destructible Brick Walls + Smash Power-Up (Signature Twist!):**
   - Spawn interior **destructible brick wall segments** in clear, fair layouts (never trapping spawn or sealing off the entire arena).
   - Periodically spawn a visually distinct **Smash / Wrecker Power-Up** (e.g., rotating glowing golden orb/hammer crystal with beacon ring).
   - **Without power-up:** hitting an interior brick wall (or outer boundary or your own body) triggers Game Over.
   - **With power-up active (e.g., 8 seconds):**
     - The snake visually transforms (glowing aura/color shift + visible HUD countdown bar/timer).
     - Ramming interior **destructible brick walls** *smashes* them into flying 3D brick debris particles, triggers micro screen shake, plays a smash sound, and awards **bonus points** (e.g., `+50` + combo bonus).
     - Outer arena boundary walls remain indestructible (still end the run unless you explicitly show wrap behavior — keep outer boundary solid so rules stay clear).
     - When bricks are cleared, optionally replenish a fresh fair wave after a short delay or between score milestones so the smash loop stays fun.
4. **HUD & Clean Game Loop:**
   - Clean, dark-mode, high-contrast **overlay HUD**: Score, Best Score, Length, Power-Up active timer bar, Controls hint, and Mute toggle.
   - **Title / Start overlay** (showing the live 3D arena idling/rotating gently behind it) with a clear **Play** button (also starts on `Enter` / `Space`).
   - **Pause** (`P` or `Esc`) with resume.
   - **Game Over overlay** showing final score, bricks smashed, length, best score, cause of death (Boundary / Brick / Self), and an instant **Play Again** button (`Enter` / `Space` / click).
   - **Zero-leak restart:** Restarting cleanly resets score, snake position/length, buffered inputs, power-up timer, bricks, debris particles, apples, and timers without duplicating listeners or `requestAnimationFrame` loops.

---

## Acceptance Criteria (Verify Before Finishing)
1. `index.html` loads cleanly over local HTTP with **zero console errors** and imports `./three.module.js` cleanly.
2. Arrow keys and `WASD` respond crisply; rapid opposing inputs cannot cause instant 180° death.
3. Apples grow the snake, increase score, and never spawn inside the snake or brick walls.
4. Power-up activates cleanly with visible aura + HUD countdown; smashing interior bricks shatters them into 3D particles, removes their hitbox, and adds bonus points.
5. Game Over triggers properly on outer wall, un-powered brick, or self collision, and **Play Again** resets every entity, timer, and counter cleanly.
6. Works with `try/catch` around `localStorage` and resizes cleanly without scrollbars.

# Spec: Optional 3D Animated View (Three.js)

## Goal
Add an opt-in 2D / 3D toggle to the map view using vanilla Three.js (`three@0.187.0`),
rendered on an HTML Canvas with smooth agent interpolation, animated signals, and full
15-layer informational parity with the 2D view.

See [GLOSSARY.md](../GLOSSARY.md) for canonical domain terms and
[docs/adr/0001-vanilla-threejs-lazy-3d-view.md](./adr/0001-vanilla-threejs-lazy-3d-view.md) /
[docs/adr/0002-readonly-external-interpolation.md](./adr/0002-readonly-external-interpolation.md)
for architectural decisions.

## Hard Invariants (Must Not Break)
- Zero edits to `src/sim/`. All `fingerprint.test.ts` and lesson tests stay untouched.
- 2D remains the default view on every fresh page load; 3D code and `three` are
  lazy-loaded via dynamic `import()` so the initial 2D bundle does not grow.
- Respect `runFrame`'s 8 ms Max-speed sim budget: throttle 3D redraws at Max speed
  (`MAX_DRAW_MS = 100`) the same way 2D `drawMap` does, while keeping pan/zoom/orbit/selection responsive.
- Strictly read-only consumption of `Sim` state (`s.seen`, `s.shown`, `s.terrainV`, fleets,
  agents); never mutate `Sim` (including `a.rx` / `a.ry`).
- No fog-of-war leaking: unseen cells (`!seen[i]`) must never emit rock or rubble geometry.
- Clean WebGL disposal on unmount and 2D/3D toggle (geometries, materials, `InstancedMesh`
  buffers, textures/sprites, `OrbitControls`, resize/pointer listeners, and `WebGLRenderer`).

## UX, Controls & View Switching
- **Toggle placement**: `2D | 3D` segmented control in the map's top-right `.camctl` overlay
  (alongside `+`, `−`, `Fit`, `Follow`). Always defaults to `2D` on page load.
- **State continuity**: Toggling 2D ↔ 3D preserves `selectedId`, `viewFleet`, Follow mode,
  and approximate map center & zoom.
- **Lazy-load & WebGL fallback**: Keep 2D visible with a subtle loading indicator while the
  3D chunk downloads. If WebGL initialization fails or `webglcontextlost` cannot recover,
  fall back cleanly to 2D with a brief non-blocking notice.
- **3D camera (`OrbitControls`)**: Left-drag pans the ground plane, right-drag (or
  Shift/Ctrl + left-drag) orbits/tilts, scroll wheel zooms; polar angle clamped to ~15°–70°
  so the camera never clips below terrain. `Fit` resets framing and default 3D angle;
  `Follow` tracks the selected agent.
- **Click-to-select**: Hybrid picking — check direct 3D agent mesh hits first, then fall
  back to ground-plane (`y = 0`) ray intersection using 2D's generous cell hit radius
  (`max(1.6, 10 / approxCellPx)`).

## Visual Design & 15-Layer Parity
- **Projection & lighting**: Angled `PerspectiveCamera` dark diorama matching the live CSS
  custom-property palette from `src/styles.css`, lit with a directional key light
  (`PCFShadowMap`) and hemisphere ambient fill.
- **Three.js r187 hygiene**: Use `Timer` (not deprecated `Clock`) and `PCFShadowMap` (not
  removed `PCFSoftShadowMap`). Cap pixel ratio at `Math.min(window.devicePixelRatio, 2)`.
- **Draw-call budget**: Use `InstancedMesh` per geometry archetype so 132×84 maps stay well
  under 100 draw calls:
  - **Terrain & Fog**: Extruded blocks for seen solid rock (`--rock`), height-scaled blocks
    for seen partial rubble (`--rubble`), flat dark `--fog` tiles for unseen cells, flat
    decals for worn paths (`s.wear`, stigmergy) and fleet scent trails (`f.ph`, signal),
    survey grid dots, base markers, and Common Picture live-link radius. Rebuild static
    terrain matrices only when `s.terrainV` or visibility key changes.
  - **Deposits**: Ore deposits + dropped ore clusters with remaining-amount scaling.
  - **Agents (all 5 roles + variants)**: Directional wedge/cone **Scout**, gene-scaled
    cylinder **Hauler** (with `--lead` / `--type-0..3` colors and lifted `--ore` cube when
    `carry > 0`), boxy **Digger** (with lifted `--rubble` block when `load > 0`), octahedron
    **Beacon** (with rotating horizontal halo when `planted`), faceted shield **Guard**,
    rival `--danger` variants, and ground-level status rings for Fleet B+ (`--fleet-b`) and
    blocked/jammed (`--danger`).
  - **Signals & Selection**: Expanding translucent rings/domes for radio pings (`f.pings`),
    dashed elevated lines for planted beacon links, and selection overlay (vision circle,
    radio-reach circle, target line).
- **2D Overlays & Labels**: Render the bottom-right **minimap** (showing the projected
  ground-plane camera frustum quad, with center-crosshair fallback and click-to-jump sync)
  and the 3px **storm clock bar** as lightweight 2D HUD overlays above the WebGL canvas.
  Render base and deposit labels (`BASE A`, `RIVAL`, `42`, `empty`) as zoomed-in billboard
  sprites whose canvas textures update only when label text changes.

## Animation, Interpolation & Lifecycle
- **Read-only mirror**: Maintain an external interpolation table keyed by `agent.id` storing
  previous-tick and current-tick positions and headings.
- **Speed tiers**:
  - `1×`–`16×`: Smooth 60 fps position/heading lerping plus ambient animations (pulsing radio
    domes, rotating planted beacon halos, lifted ore/rubble).
  - `64×` / `Max`: Snap directly to current-tick positions (no sub-tick lerping) and throttle
    redraws to `MAX_DRAW_MS = 100`.
- **Paused state**: Freeze ambient animations while paused; keep camera orbit/pan/zoom,
  minimap jump, and click-to-select responsive at 60 fps.
- **Spawns & resets**: Newly spawned agents initialize `prev = curr` (no flying in from
  origin); despawned IDs are pruned each tick. Mirror 2D `MapCanvas` reset behavior:
  `sameStart` rule edits at `tick === 0` (`prev.level === next.level && prev.seed === next.seed && prev.tick === 0 && next.tick === 0`)
  keep camera framing, while mission/reset/new-map replacements reset camera to `Fit`,
  disable Follow, clear the interpolation table, and rebuild caches.

## Verification
- Automated unit tests under Vitest (`environment: 'node'`) covering pure 3D modules:
  grid↔world coordinate mapping, camera & minimap frustum sync, external interpolation
  table, instanced matrix/color packing, and disposal tracking.
- Build check (`npm run build`) verifying `three` and 3D scene modules are emitted in a
  separate lazy chunk without increasing the initial 2D entry bundle.
- Existing `npm run typecheck` and `npm run test:fast` remain green.

## Out of Scope (PR 1)
- Custom 3D `.glb` models, post-processing bloom pipelines, or sound effects.
- Any changes to simulation rules, run reports, or mission definitions.

## Implementation Status (Spec #1 — Closed)
- [x] **#1** — Parent Spec: Optional 3D Animated View (Vanilla Three.js) (**closed**, verified against all 30 user stories & invariants on `main` @ `559fd08`)
- [x] **#2** — Lazy `2D | 3D` toggle, terrain diorama & `OrbitControls` (merged in PR #7, `1b28815`; `map3d` lazy chunk `566.16 kB` / `140.49 kB` gzip; 2D entry `505.65 kB` / `159.86 kB` gzip; 153/153 `test:fast` tests + CI green)
- [x] **#3** — 3D Agents, Read-Only Mirror interpolation & speed tiers (merged in PR #8, `8a16694`; `map3d` lazy chunk `607.55 kB` / `153.78 kB` gzip; 2D entry `505.82 kB` / `159.91 kB` gzip; 176/176 full suite + CI green)
- [x] **#4** — 3D Signals, Stigmergy, Ore deposits & Base markers (merged in PR #9, `c698a0e`; `map3d` lazy chunk `627.25 kB` / `159.31 kB` gzip; 2D entry `505.84 kB` / `159.93 kB` gzip; 184/184 full suite green)
- [x] **#5** — 2D HUD overlays (frustum minimap, storm bar) & zoomed-in billboard labels (landed on `main` in `d13ef34` / `a64b78c` and closed via PR #10, `ba69955`; `map3d` lazy chunk `642.86 kB` / `163.69 kB` gzip; 2D entry `505.90 kB` / `159.95 kB` gzip; 176/176 `test:fast` + full CI green)
- [x] **#6** — Hybrid click-to-select picking, Follow camera & 3D selection overlay (merged in PR #11, `559fd08`; `map3d` lazy chunk `648.58 kB` / `165.62 kB` gzip; 2D entry `505.98 kB` / `159.98 kB` gzip; 202/202 full suite + all CI jobs green)

## Next Wave: Diorama 3D (`3D+`) Mode — Spec #12
See [GLOSSARY.md](../GLOSSARY.md) (**Tactical 3D**, **Diorama 3D**, **Cosmetic Physics**, **Selective Bloom**) and [docs/adr/0003-diorama-3d-mode-mechs-and-bloom.md](./adr/0003-diorama-3d-mode-mechs-and-bloom.md).
- [x] **#13** (Phase B) — `2D | 3D | 3D+` mode switcher, live preset swap & stylized miniature mech Agents (merged in PR #19, `93fa8c3`; `map3d` lazy chunk `662.32 kB` / `169.68 kB` gzip; 2D entry `506.24 kB` / `160.08 kB` gzip; all CI jobs green)
- [x] **#14** (Phase A1) — Diorama 3D procedural PBR terrain, 3-point night-survey lighting, 3D Base stations & crystalline Ore (merged in PR #21, `0dc9f0f`, after Gemini 4 Neon review; `map3d` lazy chunk `676.75 kB` / `174.71 kB` gzip; 2D entry `506.25 kB` / `160.08 kB` gzip, unchanged vs `main`; 210/210 `test:fast` + all CI jobs green)
- [x] **#15** (Phase A2) — Optional single-pass Selective Bloom (`Bloom` toggle & GPU fallback) (merged in PR #23, `82ef5a0`, after Gemini 4 Neon review; radio pings are now thin constant-width rings with no dome fill in both 3D presets; `map3d` lazy chunk `697.52 kB` / `180.18 kB` gzip; 2D entry `506.74 kB` / `160.22 kB` gzip; 225/225 `test:fast` + all CI jobs green)
- [x] **#16** (Phase C) — Cosmetic Physics: spring-damper mech motion, gravity cave-in Rubble rockfalls, sparks & storm wind (merged in PR #25, `5eed95a`, after Gemini 4 Neon review; `map3d` lazy chunk `708.61 kB` / `183.90 kB` gzip; 2D entry `506.74 kB` / `160.22 kB` gzip, unchanged; 254/254 `test:fast` + all CI jobs green)
- [x] **#17** (Phase D) — Ride-along Chase Cam, damped transitions, 3D hover reticle, parabolic Beacon arcs & animated scent ribbons (merged in PR #29, `b941898`, after Gemini 4 Neon review; `map3d` lazy chunk `715.02 kB` / `186.01 kB` gzip; 2D entry `507.37 kB` / `160.40 kB` gzip; 280/280 `test:fast` + all CI jobs green)
- [x] **#31** (follow-up to #17) — Beacon pulses and scent shimmer keep moving at `64×`/`Max` (**Ore** shimmer and the Base alarm strobe still freeze there), plus camera tidy-ups from the PR #29 review (merged in PR #32, `11d2005`, after Gemini 4 Neon review; `map3d` lazy chunk `715.19 kB` / `186.05 kB` gzip; 2D entry `507.37 kB` / `160.40 kB` gzip, unchanged; 282/282 `test:fast` + all CI jobs green)

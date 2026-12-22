# Coding Standards: the 3D View

These standards govern the optional 3D view (`src/render3d/` and the parts of `MapCanvas` that load it). Rules enforced automatically by `tsconfig.json` (`strict`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`) are intentionally omitted here.

## 1. Hard Architectural & Domain Invariants

- **Zero edits to `src/sim/`**: Rendering and UI features must never modify simulation code, mission definitions, or deterministic fingerprints.
- **Strictly read-only `Sim` access**: The 3D renderer must never mutate `Sim` or any `Agent` field (including `a.rx` / `a.ry`). All 3D interpolation and visual state belongs in an external **Read-Only Mirror** (see [ADR-0002](./docs/adr/0002-readonly-external-interpolation.md)).
- **Visibility honesty**: Unseen cells (`!seen[i]`) must never emit rock or Rubble geometry, and opposing/Rival Fleet Agents or unseen deposits must never be rendered or pickable outside the active `View Fleet` Visibility mask.
- **Terminology discipline**: Follow [CLAUDE.md](./CLAUDE.md) and [GLOSSARY.md](./GLOSSARY.md) strictly.
  - **Signal**: radio pings, planted Beacon links, Common Picture board, and **Fleet scent trails** (`ph`).
  - **Stigmergy**: work → environmental state → work only — deposit depletion, Diggers moving Rubble, and worn paths (`wear`).
  - Never name or describe scent trails, beacons, or radio as "stigmergy".
- **Lazy 3D bundle boundary**: All `three` imports and 3D scene/renderer modules must stay behind a dynamic `import()` boundary (see [ADR-0001](./docs/adr/0001-vanilla-threejs-lazy-3d-view.md)). Static top-level imports of `three` or 3D modules from 2D/app entry files are forbidden.

## 2. Three.js r187 Hygiene & GPU Lifecycle

- **r187 APIs only**: Use `Timer` (never deprecated `Clock`) and `PCFShadowMap` (never removed `PCFSoftShadowMap`).
- **DPR cap**: Always cap WebGL pixel ratio at `Math.min(window.devicePixelRatio || 1, 2)`.
- **Explicit disposal**: Every GPU allocation (`BufferGeometry`, `Material`, `InstancedMesh`, sprite `CanvasTexture`, `WebGLRenderer`), `OrbitControls`, `ResizeObserver`, and DOM/WebGL event listener (`webglcontextlost`, `webglcontextrestored`, pointer/wheel) must be explicitly disposed/removed on unmount and on toggling back to 2D.
- **Zero per-frame allocations in hot loops**: Reuse scratch `Matrix4`, `Vector3`, `Quaternion`, `Euler`, and `Color` instances across `requestAnimationFrame` ticks rather than allocating inside per-cell or per-agent loops.
- **Draw-call & cache discipline**: Batch grid and unit layers into `InstancedMesh` pools so 132×84 maps stay well under 100 draw calls. Rebuild static terrain/rock/rubble/fog matrices only when `Sim` identity, `View Fleet` Visibility key, `Terrain Version`, or live CSS palette changes. Regenerate billboard sprite textures only when label text changes.
- **Frame-budget protection**: At `64×` and `Max` speed, snap Agent poses (no sub-tick lerping) and throttle redraws to `MAX_DRAW_MS = 100` unless the camera, selection, or `View Fleet` changed.

## 3. Module Architecture & TypeScript Style

- **Deep pure-TS core, thin WebGL shell**: Keep coordinate mapping, Read-Only Mirror interpolation, Visibility/Terrain Version caching, instance packing, camera sync, minimap frustum projection, and hybrid picking in pure TypeScript modules with zero DOM/WebGL imports so they run directly under Vitest `node`. Keep the Three.js `WebGLRenderer` adapter thin and imperative.
- **Imperative `rAF`, minimal React state**: Drive per-frame animation from refs inside `requestAnimationFrame`; never call React `setState` per frame. Reserve React state for discrete UI transitions (2D/3D mode, loading/fallback notice, Follow toggle, zoom button states).
- **Type safety**: Use `import type` for type-only imports. Avoid `any` and unsafe `as` assertions; narrow with type guards or proper generic parameters instead.
- **Keep modules cohesive**: Match the repo's concise functional style (`src/render/camera.ts`, `src/game/frame.ts`). Avoid speculative abstractions or plugin frameworks not required by the spec.

## 4. Testing Standards

- **Test observable behavior at high seams**: Test the pure-TS 3D Scene Controller seam against real `Sim` instances (verifying invariants like zero `Sim` mutation, zero Visibility leaking, speed-tier lerping/snapping, picking, frustum projection, and disposal completeness) rather than mocking Three.js internals.
- **Verify bundle code-splitting**: Confirm `npm run build` emits `three` in a separate async chunk without increasing the initial 2D entry bundle.
- **Keep existing suites green**: `npm run typecheck`, `npm run build`, and existing Vitest suites must pass with zero regressions.

## 5. Intentional Overrides to Generic Smell Baselines

- **Scratch math objects & typed arrays**: Reusing pre-allocated scratch `Matrix4`/`Vector3`/`Color` objects and flat typed arrays (`Uint8Array`, `Float32Array`) in render loops is intentional for GC-free 60 fps performance; do not flag as Primitive Obsession.
- **Exhaustive role switches**: Switching over the fixed 6-role union (`scout | hauler | digger | beacon | guard | forger`) is preferred over class hierarchies; only flag if the same mapping is needlessly duplicated across multiple files.

# Opt-In Diorama 3D Mode with Procedural Instanced Mechs and Single-Pass Selective Bloom

We add **Diorama 3D** (`3D+`) as a user-selectable preset alongside **Tactical 3D** (`3D`) and the default `2D` view, sharing the same live `WebGLRenderer`, camera, `OrbitControls`, and **Read-Only Mirror** inside the existing lazy `map3d` chunk. Stylized miniature mech **Agents** are built procedurally via `mergeGeometries` and capped at two `InstancedMesh` pools per role (12 Agent draw calls for six roles, plus two faint ones for haulers that camouflage hides), **Cosmetic Physics** runs strictly as read-only secondary motion in fixed-capacity ring buffers (active at `1×`–`16×`, frozen on Pause, bypassed at `64×`/`Max`, gated by **Visibility**), and optional **Selective Bloom** uses a single-pass `EffectComposer` + `UnrealBloomPass` + `OutputPass` with neutral tone-mapping and a luminance threshold above `1.0` so only HDR emissive accents glow without shifting 2D CSS palette hues.

## Considered Options

- **External `.glb` / `.gltf` mech models and image textures**: Rejected because external assets add network fetches, loading states, and asset-pipeline complexity, and fight against live CSS custom property palette tinting.
- **Multi-pass layer-based selective bloom**: Rejected because rendering the scene twice per frame doubles draw calls on `132 × 84` maps; HDR emissive thresholding (`> 1.05`) achieves selective glow in a single scene pass.
- **Remounting `WebGLRenderer` when switching `3D ↔ 3D+`**: Rejected because tearing down the WebGL context causes flicker and camera disruption; swapping preset layer groups in place keeps toggling instantaneous.
- **Real rigid-body physics engine**: Rejected because Swarm Dispatch's `Sim` is strictly deterministic and read-only from renderers; cosmetic spring-damper and particle physics preserves 100% fingerprint invariance.

## Consequences

- `MapCanvas` exposes a top-level `2D | 3D | 3D+` segmented toggle (always booting in `2D`), plus `Bloom` (default On in `3D+`) and `Orbit | Chase` (when `Follow` is active in `3D+`) chips persisted for the session only.
- All Diorama 3D geometries, procedural `CanvasTexture` PBR maps, particle pools, and `EffectComposer` render targets must register with `DisposalTracker`, and `EffectComposer` must fall back cleanly to direct `renderer.render()` with a non-blocking notice if render-target setup fails.
- `SlowFrameGuard` judges speed by measured frame time, not by GPU name, so it covers weak GPUs and software-drawn WebGL alike: a median above 50 ms over about two seconds in `3D+` turns **Selective Bloom** off, and if drawing is still slow, or is slow in `3D`, a notice suggests `2D`. Each happens at most once per page session, so a player who turns Bloom back on keeps it. Throttled redraws (`64×`/`Max`) are not measured.
- Pure-TS animation (`agentAnimation.ts`), **Cosmetic Physics** (`cosmeticPhysics.ts`), and Chase Cam (`interaction.ts`) stay decoupled from WebGL so they remain unit-testable in Vitest's Node environment.

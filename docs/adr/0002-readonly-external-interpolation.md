# External Read-Only Interpolation Table for 3D Agents

Unlike the 2D renderer—which mutates `a.rx` and `a.ry` directly on `Sim` agents each frame—the 3D renderer maintains its own external interpolation table keyed by `agent.id` (tracking previous-tick and current-tick grid positions and headings). This upholds the hard invariant that the 3D feature never mutates `Sim` state, keeps 2D/3D toggling side-effect free, and lets 3D snap cleanly at 64×/Max speed while lerping smoothly at 1×–16×.

## Considered Options

- **Reading or updating `a.rx` / `a.ry` on `Sim` agents**: Rejected because mutating `Sim` violates the read-only rendering invariant and couples 3D smoothing behavior to 2D's fixed `0.3` per-frame easing factor.

## Consequences

- Newly spawned agents (such as colony growth births) must initialize `prev = curr` on first sight so they appear in place rather than sliding in from the origin, and despawned IDs must be pruned each tick.
- Pure interpolation state transitions can be unit-tested in Node without WebGL or DOM dependencies.

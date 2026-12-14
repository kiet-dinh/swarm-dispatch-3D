# Vanilla Three.js Lazy-Loaded 3D View

We chose vanilla Three.js (`three@0.187.0`) loaded lazily via dynamic `import()` for the optional 3D map view, keeping the 2D canvas as the default on every page load. Swarm Dispatch already owns its `requestAnimationFrame` loop and enforces an 8 ms Max-speed simulation budget, so driving a `WebGLRenderer` directly from a ref avoids React reconciliation overhead, prevents the 2D initial bundle from growing, and sidesteps React 19 renderer pairing constraints.

## Considered Options

- **React Three Fiber (`@react-three/fiber` + `@react-three/drei`)**: Rejected because it adds bundle weight, couples the 3D scene lifecycle to React 19 version pairing, and adds unnecessary indirection over an imperative `rAF` loop already managed by `MapCanvas`.
- **Eagerly bundling Three.js**: Rejected because 2D remains the default view and most users at 64×/Max speed should not pay the download or parse cost of a 3D engine until they opt in.

## Consequences

- `three` and all 3D scene code must stay behind a dynamic `import()` boundary so `vite build` emits them in a separate async chunk.
- WebGL resources (geometries, materials, `InstancedMesh` buffers, `OrbitControls`, listeners, and `WebGLRenderer`) must be explicitly disposed on unmount and when toggling back to 2D.

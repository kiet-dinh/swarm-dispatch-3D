import type { MutableRefObject } from 'react';
import {
  BoxGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  InstancedMesh,
  MOUSE,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  Spherical,
  TOUCH,
  Timer,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Sim } from '../sim';
import type { Camera } from '../render/camera';
import { readPalette } from '../render/drawMap';
import type { Palette } from '../render/drawMap';
import {
  CAMERA_FOV_DEG,
  DisposalTracker,
  MAX_POLAR_ANGLE,
  MIN_POLAR_ANGLE,
  TerrainCache3D,
  camera2dTo3d,
  camera3dTo2d,
  distanceBounds3d,
  fitCamera3d,
  fitDistance3d,
  shouldPreserveCameraOnSimChange,
} from './sceneController';
import type { Camera3DPose, TerrainSnapshot } from './sceneController';

export interface Map3DOptions {
  container: HTMLElement;
  simRef: MutableRefObject<Sim | null>;
  viewFleetRef: MutableRefObject<number | null>;
  drawEveryMsRef: MutableRefObject<number>;
  initialCamera2D: Camera;
  onZoomChange: (zoom: number, isFit: boolean) => void;
  onSimReset: () => void;
  onFallback: (reason: string) => void;
}

export interface Map3DHandle {
  zoomBy: (factor: number) => void;
  fit: () => void;
  getCamera2D: () => Camera;
  dispose: () => void;
}

const ROCK_HEIGHT = 0.85;
const RUBBLE_HEIGHT = 0.65;
const FOG_Y = 0.02;
const CONTEXT_LOST_GRACE_MS = 1500;
const FIT_ANGLE_EPS = 0.03;

/**
 * Mount the lazy-loaded Three.js terrain diorama and OrbitControls inside `container`.
 * Strictly read-only with respect to `Sim`. Disposes all GPU resources and listeners on `dispose()`.
 */
export function mountMap3D(options: Map3DOptions): Map3DHandle {
  const { container, simRef, viewFleetRef, drawEveryMsRef, initialCamera2D, onZoomChange, onSimReset, onFallback } = options;
  const sim0 = simRef.current!;
  const tracker = new DisposalTracker();

  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch {
    throw new Error('WebGL could not be initialized.');
  }

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const dom = renderer.domElement;
  dom.className = 'map3d-canvas';
  dom.setAttribute('aria-label', '3D simulation map. Left-drag to pan, right-drag or Shift-drag to orbit and tilt, scroll or pinch to zoom.');
  container.appendChild(dom);
  tracker.add('canvas-dom', () => {
    if (dom.parentElement === container) container.removeChild(dom);
  });
  tracker.add('renderer', () => {
    renderer.dispose();
  });

  const scene = new Scene();
  let palette: Palette = readPalette(container);
  const bgColor = new Color(palette.bg);
  scene.background = bgColor;

  const camera = new PerspectiveCamera(CAMERA_FOV_DEG, 1, 0.5, 600);
  const controls = new OrbitControls(camera, dom);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.screenSpacePanning = false;
  controls.minPolarAngle = MIN_POLAR_ANGLE;
  controls.maxPolarAngle = MAX_POLAR_ANGLE;
  controls.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE };
  controls.touches = { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_ROTATE };
  tracker.add('controls', () => controls.dispose());

  // Lighting: directional key light with PCF shadows + hemisphere night-survey fill.
  const hemiLight = new HemisphereLight('#9ab8c9', palette.bg, 0.9);
  scene.add(hemiLight);
  tracker.add('hemi-light', () => hemiLight.dispose());

  const keyLight = new DirectionalLight('#e6f0f5', 1.45);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  scene.add(keyLight);
  scene.add(keyLight.target);
  tracker.add('key-light', () => keyLight.dispose());

  // Ground plane (resized per map grid).
  const groundGeo = new PlaneGeometry(1, 1);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new MeshStandardMaterial({ color: palette.ground, roughness: 0.92, metalness: 0.05 });
  const groundMesh = new Mesh(groundGeo, groundMat);
  groundMesh.receiveShadow = true;
  scene.add(groundMesh);
  tracker.add('ground-geo', () => groundGeo.dispose());
  tracker.add('ground-mat', () => groundMat.dispose());

  // Shared terrain geometries & materials (reused across map resizes).
  const rockGeo = new BoxGeometry(1, ROCK_HEIGHT, 1);
  const rockMat = new MeshStandardMaterial({ color: palette.rock, roughness: 0.88, metalness: 0.08 });
  const rubbleGeo = new BoxGeometry(0.92, RUBBLE_HEIGHT, 0.92);
  const rubbleMat = new MeshStandardMaterial({ color: palette.rubble, roughness: 0.95, metalness: 0.02 });
  const fogGeo = new PlaneGeometry(1, 1);
  fogGeo.rotateX(-Math.PI / 2);
  const fogMat = new MeshBasicMaterial({ color: palette.fog });
  tracker.add('rock-geo', () => rockGeo.dispose());
  tracker.add('rock-mat', () => rockMat.dispose());
  tracker.add('rubble-geo', () => rubbleGeo.dispose());
  tracker.add('rubble-mat', () => rubbleMat.dispose());
  tracker.add('fog-geo', () => fogGeo.dispose());
  tracker.add('fog-mat', () => fogMat.dispose());

  let poolCapacity = 0;
  let rockMesh: InstancedMesh | null = null;
  let rubbleMesh: InstancedMesh | null = null;
  let fogMesh: InstancedMesh | null = null;

  const disposePools = () => {
    if (rockMesh) {
      scene.remove(rockMesh);
      rockMesh.dispose();
      rockMesh = null;
    }
    if (rubbleMesh) {
      scene.remove(rubbleMesh);
      rubbleMesh.dispose();
      rubbleMesh = null;
    }
    if (fogMesh) {
      scene.remove(fogMesh);
      fogMesh.dispose();
      fogMesh = null;
    }
    poolCapacity = 0;
  };
  tracker.add('terrain-pools', disposePools);

  const ensurePools = (capacity: number) => {
    if (capacity <= poolCapacity && rockMesh && rubbleMesh && fogMesh) return;
    disposePools();
    poolCapacity = capacity;

    rockMesh = new InstancedMesh(rockGeo, rockMat, capacity);
    rockMesh.castShadow = true;
    rockMesh.receiveShadow = true;
    rockMesh.frustumCulled = false;
    rockMesh.count = 0;
    scene.add(rockMesh);

    rubbleMesh = new InstancedMesh(rubbleGeo, rubbleMat, capacity);
    rubbleMesh.castShadow = true;
    rubbleMesh.receiveShadow = true;
    rubbleMesh.frustumCulled = false;
    rubbleMesh.count = 0;
    scene.add(rubbleMesh);

    fogMesh = new InstancedMesh(fogGeo, fogMat, capacity);
    fogMesh.castShadow = false;
    fogMesh.receiveShadow = false;
    fogMesh.frustumCulled = false;
    fogMesh.count = 0;
    scene.add(fogMesh);
  };

  // Scratch math objects reused across frames (zero hot-loop allocations).
  const scratchMat = new Matrix4();
  const scratchPos = new Vector3();
  const scratchQuat = new Quaternion();
  const scratchScale = new Vector3(1, 1, 1);
  const scratchOffset = new Vector3();
  const scratchSpherical = new Spherical();

  const applyTerrainSnapshot = (snap: TerrainSnapshot, gridSize: number) => {
    ensurePools(gridSize);
    if (!rockMesh || !rubbleMesh || !fogMesh) return;

    scratchScale.set(1, 1, 1);
    for (let i = 0; i < snap.rockCount; i++) {
      scratchPos.set(snap.rockCoords[i * 2], ROCK_HEIGHT / 2, snap.rockCoords[i * 2 + 1]);
      scratchMat.compose(scratchPos, scratchQuat, scratchScale);
      rockMesh.setMatrixAt(i, scratchMat);
    }
    rockMesh.count = snap.rockCount;
    rockMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < snap.rubbleCount; i++) {
      const o = i * 3;
      const sy = snap.rubbleData[o + 2];
      scratchPos.set(snap.rubbleData[o], (RUBBLE_HEIGHT * sy) / 2, snap.rubbleData[o + 1]);
      scratchScale.set(1, sy, 1);
      scratchMat.compose(scratchPos, scratchQuat, scratchScale);
      rubbleMesh.setMatrixAt(i, scratchMat);
    }
    rubbleMesh.count = snap.rubbleCount;
    rubbleMesh.instanceMatrix.needsUpdate = true;

    scratchScale.set(1, 1, 1);
    for (let i = 0; i < snap.fogCount; i++) {
      scratchPos.set(snap.fogCoords[i * 2], FOG_Y, snap.fogCoords[i * 2 + 1]);
      scratchMat.compose(scratchPos, scratchQuat, scratchScale);
      fogMesh.setMatrixAt(i, scratchMat);
    }
    fogMesh.count = snap.fogCount;
    fogMesh.instanceMatrix.needsUpdate = true;
  };

  const applyPaletteColors = (p: Palette) => {
    bgColor.set(p.bg);
    hemiLight.groundColor.set(p.bg);
    groundMat.color.set(p.ground);
    rockMat.color.set(p.rock);
    rubbleMat.color.set(p.rubble);
    fogMat.color.set(p.fog);
  };

  const configureMapExtents = (w: number, h: number) => {
    groundMesh.scale.set(w, 1, h);
    const halfW = w / 2;
    const halfH = h / 2;
    const extent = Math.max(halfW, halfH) + 8;
    keyLight.position.set(w * 0.35, Math.max(w, h) * 0.75, h * 0.45);
    keyLight.target.position.set(0, 0, 0);
    keyLight.shadow.camera.left = -extent;
    keyLight.shadow.camera.right = extent;
    keyLight.shadow.camera.top = extent;
    keyLight.shadow.camera.bottom = -extent;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = Math.max(w, h) * 2.5;
    keyLight.shadow.camera.updateProjectionMatrix();
  };

  let size = { w: 800, h: 509 };
  let lastReportedZoom = -1;
  let lastReportedFit = false;
  let cameraDirty = true;

  const getCurrentPose = (): Camera3DPose => {
    scratchOffset.subVectors(camera.position, controls.target);
    scratchSpherical.setFromVector3(scratchOffset);
    return {
      targetX: controls.target.x,
      targetZ: controls.target.z,
      distance: scratchSpherical.radius,
      polar: scratchSpherical.phi,
      azimuth: scratchSpherical.theta,
    };
  };

  const applyPose = (pose: Camera3DPose) => {
    controls.target.set(pose.targetX, 0, pose.targetZ);
    scratchSpherical.set(pose.distance, pose.polar, pose.azimuth);
    scratchOffset.setFromSpherical(scratchSpherical);
    camera.position.copy(controls.target).add(scratchOffset);
    controls.update();
    cameraDirty = true;
  };

  const reportZoomState = () => {
    const s = simRef.current;
    if (!s) return;
    const fit = fitCamera3d(size.w, size.h, s.grid);
    const pose = getCurrentPose();
    const zoom = pose.distance > 0 ? fit.distance / pose.distance : 1;
    const isFit =
      zoom <= 1.02 &&
      Math.abs(pose.targetX) < 0.5 &&
      Math.abs(pose.targetZ) < 0.5 &&
      Math.abs(pose.polar - fit.polar) < FIT_ANGLE_EPS &&
      Math.abs(pose.azimuth) < FIT_ANGLE_EPS;
    if (Math.abs(zoom - lastReportedZoom) > 0.01 || isFit !== lastReportedFit) {
      lastReportedZoom = zoom;
      lastReportedFit = isFit;
      onZoomChange(zoom, isFit);
    }
  };

  const clampControlsTarget = () => {
    const s = simRef.current;
    if (!s) return;
    const halfW = s.grid.w / 2;
    const halfH = s.grid.h / 2;
    const prevX = controls.target.x;
    const prevZ = controls.target.z;
    const clampedX = Math.min(halfW, Math.max(-halfW, prevX));
    const clampedZ = Math.min(halfH, Math.max(-halfH, prevZ));
    if (clampedX !== prevX || clampedZ !== prevZ || controls.target.y !== 0) {
      const dx = clampedX - prevX;
      const dy = -controls.target.y;
      const dz = clampedZ - prevZ;
      controls.target.set(clampedX, 0, clampedZ);
      camera.position.x += dx;
      camera.position.y += dy;
      camera.position.z += dz;
    }
  };

  const onControlsChange = () => {
    cameraDirty = true;
  };
  controls.addEventListener('change', onControlsChange);
  tracker.add('controls-change', () => controls.removeEventListener('change', onControlsChange));

  const onContextMenu = (e: MouseEvent) => e.preventDefault();
  dom.addEventListener('contextmenu', onContextMenu);
  tracker.add('contextmenu-listener', () => dom.removeEventListener('contextmenu', onContextMenu));

  const resize = () => {
    const s = simRef.current;
    if (!s) return;
    const g = s.grid;
    const w = container.clientWidth || 800;
    const h = (w * g.h) / g.w;
    size = { w, h };
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    dom.style.width = '100%';
    dom.style.height = `${h}px`;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();

    const bounds = distanceBounds3d(w, h, g);
    controls.minDistance = bounds.minDistance;
    controls.maxDistance = bounds.maxDistance;

    palette = readPalette(container);
    applyPaletteColors(palette);
    cameraDirty = true;
  };

  configureMapExtents(sim0.grid.w, sim0.grid.h);
  resize();
  applyPose(camera2dTo3d(initialCamera2D, size.w, size.h, sim0.grid));
  reportZoomState();

  const ro = new ResizeObserver(resize);
  ro.observe(container);
  tracker.add('resize-observer', () => ro.disconnect());

  // WebGL context loss handling: attempt brief recovery, otherwise fall back cleanly to 2D.
  let contextLost = false;
  let contextLostTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const clearContextTimer = () => {
    if (contextLostTimer != null) {
      clearTimeout(contextLostTimer);
      contextLostTimer = null;
    }
  };
  tracker.add('context-timer', clearContextTimer);

  const onContextLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
    clearContextTimer();
    contextLostTimer = setTimeout(() => {
      if (!disposed && contextLost) {
        onFallback('WebGL context lost — switched back to 2D.');
      }
    }, CONTEXT_LOST_GRACE_MS);
  };

  const onContextRestored = () => {
    contextLost = false;
    clearContextTimer();
    terrainCache.reset();
    cameraDirty = true;
  };

  dom.addEventListener('webglcontextlost', onContextLost);
  dom.addEventListener('webglcontextrestored', onContextRestored);
  tracker.add('webgl-context-listeners', () => {
    dom.removeEventListener('webglcontextlost', onContextLost);
    dom.removeEventListener('webglcontextrestored', onContextRestored);
  });

  const timer = new Timer();
  timer.connect(document);
  tracker.add('timer', () => timer.dispose());

  const terrainCache = new TerrainCache3D();
  let lastSim: Sim | null = sim0;
  let lastDrawAt = -Infinity;
  let lastViewFleet: number | null = viewFleetRef.current;
  let raf = 0;

  const frame = (timestamp: number) => {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    if (contextLost) return;

    timer.update(timestamp);
    const s = simRef.current;
    if (!s) return;

    if (s !== lastSim) {
      const preserve = shouldPreserveCameraOnSimChange(lastSim, s);
      lastSim = s;
      configureMapExtents(s.grid.w, s.grid.h);
      resize();
      terrainCache.reset();
      if (!preserve) {
        onSimReset();
        applyPose(fitCamera3d(size.w, size.h, s.grid));
      }
      cameraDirty = true;
    }

    controls.update();
    clampControlsTarget();
    reportZoomState();

    const vf = viewFleetRef.current;
    const viewChanged = vf !== lastViewFleet;
    const now = performance.now();
    const drawEvery = drawEveryMsRef.current;
    if (drawEvery > 0 && !cameraDirty && !viewChanged && now - lastDrawAt < drawEvery) {
      return;
    }

    const snap = terrainCache.update(s, palette, vf);
    if (snap.changed) {
      applyTerrainSnapshot(snap, s.grid.size);
    }

    renderer.render(scene, camera);
    lastDrawAt = now;
    lastViewFleet = vf;
    cameraDirty = false;
  };

  // Render the initial frame immediately so switching from 2D never flashes blank.
  const initialSnap = terrainCache.update(sim0, palette, viewFleetRef.current);
  if (initialSnap.changed) {
    applyTerrainSnapshot(initialSnap, sim0.grid.size);
  }
  renderer.render(scene, camera);
  raf = requestAnimationFrame(frame);
  tracker.add('raf', () => cancelAnimationFrame(raf));

  return {
    zoomBy(factor: number) {
      const s = simRef.current;
      if (!s || factor <= 0) return;
      const pose = getCurrentPose();
      const { minDistance, maxDistance } = distanceBounds3d(size.w, size.h, s.grid);
      const nextDist = Math.min(maxDistance, Math.max(minDistance, pose.distance / factor));
      applyPose({ ...pose, distance: nextDist });
      reportZoomState();
    },
    fit() {
      const s = simRef.current;
      if (!s) return;
      applyPose(fitCamera3d(size.w, size.h, s.grid));
      reportZoomState();
    },
    getCamera2D(): Camera {
      const s = simRef.current ?? sim0;
      const pose = getCurrentPose();
      const fitDist = fitDistance3d(size.w, size.h, s.grid);
      return camera3dTo2d(
        { ...pose, distance: Math.min(fitDist, pose.distance) },
        size.w,
        size.h,
        s.grid,
      );
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      tracker.disposeAll();
    },
  };
}

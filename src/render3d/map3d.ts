import type { MutableRefObject } from 'react';
import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  ExtrudeGeometry,
  HemisphereLight,
  InstancedMesh,
  MOUSE,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  Scene,
  Shape,
  Spherical,
  TOUCH,
  Timer,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Sim } from '../sim';
import type { Speed } from '../game/frame';
import type { Camera } from '../render/camera';
import { readPalette } from '../render/drawMap';
import type { Palette } from '../render/drawMap';
import { AgentMirror3D, FrameThrottle3D } from './agentMirror';
import type { AgentFrameSnapshot } from './agentMirror';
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
  selectedIdRef: MutableRefObject<number | null>;
  speedRef: MutableRefObject<Speed>;
  runningRef: MutableRefObject<boolean>;
  initialCamera2D: Camera;
  onResize: (w: number, h: number) => void;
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
const BEACON_HALO_SPIN = 1.4;

function createScoutGeometry(): ExtrudeGeometry {
  const shape = new Shape();
  shape.moveTo(0.48, 0);
  shape.lineTo(-0.36, 0.34);
  shape.lineTo(-0.36, -0.34);
  shape.closePath();
  const geo = new ExtrudeGeometry(shape, { depth: 0.34, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0.04, 0);
  return geo;
}

function createGuardGeometry(): ExtrudeGeometry {
  const shape = new Shape();
  shape.moveTo(-0.34, 0.34);
  shape.lineTo(0.34, 0.34);
  shape.lineTo(0.34, -0.05);
  shape.lineTo(0, -0.44);
  shape.lineTo(-0.34, -0.05);
  shape.closePath();
  const geo = new ExtrudeGeometry(shape, {
    depth: 0.32,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.04,
    bevelSegments: 1,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0.08, 0);
  return geo;
}

/**
 * Mount the lazy-loaded Three.js terrain diorama and OrbitControls inside `container`.
 * Strictly read-only with respect to `Sim`. Disposes all GPU resources and listeners on `dispose()`.
 */
export function mountMap3D(options: Map3DOptions): Map3DHandle {
  const {
    container,
    simRef,
    viewFleetRef,
    selectedIdRef,
    speedRef,
    runningRef,
    initialCamera2D,
    onResize,
    onZoomChange,
    onSimReset,
    onFallback,
  } = options;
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
  tracker.add(() => {
    if (dom.parentElement === container) container.removeChild(dom);
  });
  tracker.add(() => {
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
  tracker.add(() => controls.dispose());

  // Lighting: directional key light with PCF shadows + hemisphere night-survey fill.
  const hemiLight = new HemisphereLight('#9ab8c9', palette.bg, 0.9);
  scene.add(hemiLight);
  tracker.add(() => hemiLight.dispose());

  const keyLight = new DirectionalLight('#e6f0f5', 1.45);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  scene.add(keyLight);
  scene.add(keyLight.target);
  tracker.add(() => keyLight.dispose());

  // Ground plane (resized per map grid).
  const groundGeo = new PlaneGeometry(1, 1);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new MeshStandardMaterial({ color: palette.ground, roughness: 0.92, metalness: 0.05 });
  const groundMesh = new Mesh(groundGeo, groundMat);
  groundMesh.receiveShadow = true;
  scene.add(groundMesh);
  tracker.add(() => groundGeo.dispose());
  tracker.add(() => groundMat.dispose());

  // Shared terrain geometries & materials (reused across map resizes).
  const rockGeo = new BoxGeometry(1, ROCK_HEIGHT, 1);
  const rockMat = new MeshStandardMaterial({ color: palette.rock, roughness: 0.88, metalness: 0.08 });
  const rubbleGeo = new BoxGeometry(0.92, RUBBLE_HEIGHT, 0.92);
  const rubbleMat = new MeshStandardMaterial({ color: palette.rubble, roughness: 0.95, metalness: 0.02 });
  const fogGeo = new PlaneGeometry(1, 1);
  fogGeo.rotateX(-Math.PI / 2);
  const fogMat = new MeshBasicMaterial({ color: palette.fog });
  tracker.add(() => rockGeo.dispose());
  tracker.add(() => rockMat.dispose());
  tracker.add(() => rubbleGeo.dispose());
  tracker.add(() => rubbleMat.dispose());
  tracker.add(() => fogGeo.dispose());
  tracker.add(() => fogMat.dispose());

  let poolCapacity = 0;
  let rockMesh: InstancedMesh | null = null;
  let rubbleMesh: InstancedMesh | null = null;
  let fogMesh: InstancedMesh | null = null;

  const disposePools = () => {
    for (const mesh of [rockMesh, rubbleMesh, fogMesh]) {
      if (!mesh) continue;
      scene.remove(mesh);
      mesh.dispose();
    }
    rockMesh = null;
    rubbleMesh = null;
    fogMesh = null;
    poolCapacity = 0;
  };
  tracker.add(disposePools);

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

  // Shared Agent, payload, halo, and ground-ring geometries & materials.
  const scoutGeo = createScoutGeometry();
  const haulerGeo = new CylinderGeometry(1, 1, 0.42, 12);
  haulerGeo.translate(0, 0.21, 0);
  const diggerGeo = new BoxGeometry(0.62, 0.44, 0.62);
  diggerGeo.translate(0, 0.22, 0);
  const beaconGeo = new OctahedronGeometry(0.38, 0);
  beaconGeo.translate(0, 0.4, 0);
  const guardGeo = createGuardGeometry();
  const orePayloadGeo = new BoxGeometry(0.28, 0.28, 0.28);
  const rubblePayloadGeo = new BoxGeometry(0.32, 0.26, 0.32);
  const beaconHaloGeo = new TorusGeometry(0.66, 0.045, 6, 8);
  beaconHaloGeo.rotateX(Math.PI / 2);
  const fleetRingGeo = new RingGeometry(0.46, 0.56, 20);
  fleetRingGeo.rotateX(-Math.PI / 2);
  const blockedRingGeo = new RingGeometry(0.56, 0.68, 20);
  blockedRingGeo.rotateX(-Math.PI / 2);

  // Per-instance colored materials use white base color so setColorAt applies exact palette hues.
  const agentMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.52, metalness: 0.18 });
  const beaconHaloMat = new MeshBasicMaterial({ color: 0xffffff });
  const orePayloadMat = new MeshStandardMaterial({ color: palette.ore, roughness: 0.35, metalness: 0.25 });
  const rubblePayloadMat = new MeshStandardMaterial({ color: palette.rubble, roughness: 0.92, metalness: 0.04 });
  const fleetRingMat = new MeshBasicMaterial({ color: palette.fleetB, side: DoubleSide });
  const blockedRingMat = new MeshBasicMaterial({ color: palette.danger, side: DoubleSide });

  for (const geo of [
    scoutGeo, haulerGeo, diggerGeo, beaconGeo, guardGeo,
    orePayloadGeo, rubblePayloadGeo, beaconHaloGeo, fleetRingGeo, blockedRingGeo,
  ]) {
    tracker.add(() => geo.dispose());
  }
  for (const mat of [agentMat, beaconHaloMat, orePayloadMat, rubblePayloadMat, fleetRingMat, blockedRingMat]) {
    tracker.add(() => mat.dispose());
  }

  let agentPoolCapacity = 0;
  let scoutMesh: InstancedMesh | null = null;
  let haulerMesh: InstancedMesh | null = null;
  let diggerMesh: InstancedMesh | null = null;
  let beaconMesh: InstancedMesh | null = null;
  let guardMesh: InstancedMesh | null = null;
  let orePayloadMesh: InstancedMesh | null = null;
  let rubblePayloadMesh: InstancedMesh | null = null;
  let beaconHaloMesh: InstancedMesh | null = null;
  let fleetRingMesh: InstancedMesh | null = null;
  let blockedRingMesh: InstancedMesh | null = null;

  const disposeAgentPools = () => {
    for (const mesh of [
      scoutMesh, haulerMesh, diggerMesh, beaconMesh, guardMesh,
      orePayloadMesh, rubblePayloadMesh, beaconHaloMesh, fleetRingMesh, blockedRingMesh,
    ]) {
      if (!mesh) continue;
      scene.remove(mesh);
      mesh.dispose();
    }
    scoutMesh = null;
    haulerMesh = null;
    diggerMesh = null;
    beaconMesh = null;
    guardMesh = null;
    orePayloadMesh = null;
    rubblePayloadMesh = null;
    beaconHaloMesh = null;
    fleetRingMesh = null;
    blockedRingMesh = null;
    agentPoolCapacity = 0;
  };
  tracker.add(disposeAgentPools);

  const createAgentInstancedMesh = (
    geo: BoxGeometry | CylinderGeometry | ExtrudeGeometry | OctahedronGeometry | RingGeometry | TorusGeometry,
    mat: MeshStandardMaterial | MeshBasicMaterial,
    capacity: number,
    castShadow: boolean,
  ): InstancedMesh => {
    const mesh = new InstancedMesh(geo, mat, capacity);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = castShadow;
    mesh.frustumCulled = false;
    mesh.count = 0;
    scene.add(mesh);
    return mesh;
  };

  const ensureAgentPools = (needed: number) => {
    if (needed <= agentPoolCapacity && scoutMesh) return;
    disposeAgentPools();
    agentPoolCapacity = Math.max(128, Math.ceil(needed * 1.5));

    scoutMesh = createAgentInstancedMesh(scoutGeo, agentMat, agentPoolCapacity, true);
    haulerMesh = createAgentInstancedMesh(haulerGeo, agentMat, agentPoolCapacity, true);
    diggerMesh = createAgentInstancedMesh(diggerGeo, agentMat, agentPoolCapacity, true);
    beaconMesh = createAgentInstancedMesh(beaconGeo, agentMat, agentPoolCapacity, true);
    guardMesh = createAgentInstancedMesh(guardGeo, agentMat, agentPoolCapacity, true);
    orePayloadMesh = createAgentInstancedMesh(orePayloadGeo, orePayloadMat, agentPoolCapacity, true);
    rubblePayloadMesh = createAgentInstancedMesh(rubblePayloadGeo, rubblePayloadMat, agentPoolCapacity, true);
    beaconHaloMesh = createAgentInstancedMesh(beaconHaloGeo, beaconHaloMat, agentPoolCapacity, false);
    fleetRingMesh = createAgentInstancedMesh(fleetRingGeo, fleetRingMat, agentPoolCapacity, false);
    blockedRingMesh = createAgentInstancedMesh(blockedRingGeo, blockedRingMat, agentPoolCapacity, false);
  };

  // Scratch math objects reused across frames (zero hot-loop allocations).
  const scratchMat = new Matrix4();
  const scratchPos = new Vector3();
  const scratchQuat = new Quaternion();
  const scratchIdentityQuat = new Quaternion();
  const scratchScale = new Vector3(1, 1, 1);
  const scratchOffset = new Vector3();
  const scratchSpherical = new Spherical();
  const scratchUp = new Vector3(0, 1, 0);
  const scratchColor = new Color();

  const applyAgentSnapshot = (snap: AgentFrameSnapshot) => {
    ensureAgentPools(snap.count);
    if (
      !scoutMesh || !haulerMesh || !diggerMesh || !beaconMesh || !guardMesh ||
      !orePayloadMesh || !rubblePayloadMesh || !beaconHaloMesh || !fleetRingMesh || !blockedRingMesh
    ) {
      return;
    }

    let scoutCount = 0;
    let haulerCount = 0;
    let diggerCount = 0;
    let beaconCount = 0;
    let guardCount = 0;
    let oreCount = 0;
    let rubbleCount = 0;
    let haloCount = 0;
    let fleetRingCount = 0;
    let blockedRingCount = 0;

    const haloYaw = snap.ambientTime * BEACON_HALO_SPIN;

    for (let i = 0; i < snap.count; i++) {
      const p = snap.agents[i];
      scratchColor.set(p.color);

      if (p.role === 'scout') {
        scratchPos.set(p.wx, 0, p.wz);
        scratchQuat.setFromAxisAngle(scratchUp, p.yaw);
        scratchScale.set(1, 1, 1);
        scratchMat.compose(scratchPos, scratchQuat, scratchScale);
        scoutMesh.setMatrixAt(scoutCount, scratchMat);
        scoutMesh.setColorAt(scoutCount, scratchColor);
        scoutCount++;
      } else if (p.role === 'hauler') {
        scratchPos.set(p.wx, 0, p.wz);
        scratchScale.set(p.radiusScale, 1, p.radiusScale);
        scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
        haulerMesh.setMatrixAt(haulerCount, scratchMat);
        haulerMesh.setColorAt(haulerCount, scratchColor);
        haulerCount++;
      } else if (p.role === 'digger') {
        scratchPos.set(p.wx, 0, p.wz);
        scratchQuat.setFromAxisAngle(scratchUp, p.yaw);
        scratchScale.set(1, 1, 1);
        scratchMat.compose(scratchPos, scratchQuat, scratchScale);
        diggerMesh.setMatrixAt(diggerCount, scratchMat);
        diggerMesh.setColorAt(diggerCount, scratchColor);
        diggerCount++;
      } else if (p.role === 'beacon') {
        scratchPos.set(p.wx, 0, p.wz);
        scratchScale.set(1, 1, 1);
        scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
        beaconMesh.setMatrixAt(beaconCount, scratchMat);
        beaconMesh.setColorAt(beaconCount, scratchColor);
        beaconCount++;

        if (p.plantedBeacon) {
          scratchPos.set(p.wx, 0.38, p.wz);
          scratchQuat.setFromAxisAngle(scratchUp, haloYaw);
          scratchMat.compose(scratchPos, scratchQuat, scratchScale);
          beaconHaloMesh.setMatrixAt(haloCount, scratchMat);
          beaconHaloMesh.setColorAt(haloCount, scratchColor);
          haloCount++;
        }
      } else {
        scratchPos.set(p.wx, 0, p.wz);
        scratchQuat.setFromAxisAngle(scratchUp, p.yaw);
        scratchScale.set(1, 1, 1);
        scratchMat.compose(scratchPos, scratchQuat, scratchScale);
        guardMesh.setMatrixAt(guardCount, scratchMat);
        guardMesh.setColorAt(guardCount, scratchColor);
        guardCount++;
      }

      if (p.carryingOre) {
        const bob = Math.sin(snap.ambientTime * 3.5 + p.id) * 0.03;
        scratchPos.set(p.wx, 0.58 + bob, p.wz);
        scratchScale.set(1, 1, 1);
        scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
        orePayloadMesh.setMatrixAt(oreCount++, scratchMat);
      }

      if (p.carryingRubble) {
        scratchPos.set(p.wx, 0.59, p.wz);
        scratchQuat.setFromAxisAngle(scratchUp, p.yaw);
        scratchScale.set(1, 1, 1);
        scratchMat.compose(scratchPos, scratchQuat, scratchScale);
        rubblePayloadMesh.setMatrixAt(rubbleCount++, scratchMat);
      }

      if (p.fleetRing) {
        scratchPos.set(p.wx, 0.03, p.wz);
        scratchScale.set(1, 1, 1);
        scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
        fleetRingMesh.setMatrixAt(fleetRingCount++, scratchMat);
      }

      if (p.blockedRing) {
        scratchPos.set(p.wx, 0.035, p.wz);
        scratchScale.set(1, 1, 1);
        scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
        blockedRingMesh.setMatrixAt(blockedRingCount++, scratchMat);
      }
    }

    const finalize = (mesh: InstancedMesh, count: number, hasInstanceColor: boolean) => {
      mesh.count = count;
      if (count > 0) {
        mesh.instanceMatrix.needsUpdate = true;
        if (hasInstanceColor && mesh.instanceColor) {
          mesh.instanceColor.needsUpdate = true;
        }
      }
    };

    finalize(scoutMesh, scoutCount, true);
    finalize(haulerMesh, haulerCount, true);
    finalize(diggerMesh, diggerCount, true);
    finalize(beaconMesh, beaconCount, true);
    finalize(guardMesh, guardCount, true);
    finalize(beaconHaloMesh, haloCount, true);
    finalize(orePayloadMesh, oreCount, false);
    finalize(rubblePayloadMesh, rubbleCount, false);
    finalize(fleetRingMesh, fleetRingCount, false);
    finalize(blockedRingMesh, blockedRingCount, false);
  };

  const applyTerrainSnapshot = (snap: TerrainSnapshot, gridSize: number) => {
    ensurePools(gridSize);
    if (!rockMesh || !rubbleMesh || !fogMesh) return;

    scratchScale.set(1, 1, 1);
    for (let i = 0; i < snap.rockCount; i++) {
      scratchPos.set(snap.rockCoords[i * 2], ROCK_HEIGHT / 2, snap.rockCoords[i * 2 + 1]);
      scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
      rockMesh.setMatrixAt(i, scratchMat);
    }
    rockMesh.count = snap.rockCount;
    rockMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < snap.rubbleCount; i++) {
      const o = i * 3;
      const sy = snap.rubbleData[o + 2];
      scratchPos.set(snap.rubbleData[o], (RUBBLE_HEIGHT * sy) / 2, snap.rubbleData[o + 1]);
      scratchScale.set(1, sy, 1);
      scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
      rubbleMesh.setMatrixAt(i, scratchMat);
    }
    rubbleMesh.count = snap.rubbleCount;
    rubbleMesh.instanceMatrix.needsUpdate = true;

    scratchScale.set(1, 1, 1);
    for (let i = 0; i < snap.fogCount; i++) {
      scratchPos.set(snap.fogCoords[i * 2], FOG_Y, snap.fogCoords[i * 2 + 1]);
      scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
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
    orePayloadMat.color.set(p.ore);
    rubblePayloadMat.color.set(p.rubble);
    fleetRingMat.color.set(p.fleetB);
    blockedRingMat.color.set(p.danger);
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
  tracker.add(() => controls.removeEventListener('change', onControlsChange));

  const onContextMenu = (e: MouseEvent) => e.preventDefault();
  dom.addEventListener('contextmenu', onContextMenu);
  tracker.add(() => dom.removeEventListener('contextmenu', onContextMenu));

  const resize = () => {
    const s = simRef.current;
    if (!s) return;
    const g = s.grid;
    const w = container.clientWidth || 800;
    const h = (w * g.h) / g.w;
    size = { w, h };
    onResize(w, h);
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
  tracker.add(() => ro.disconnect());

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
  tracker.add(clearContextTimer);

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
    throttle.reset();
    cameraDirty = true;
  };

  dom.addEventListener('webglcontextlost', onContextLost);
  dom.addEventListener('webglcontextrestored', onContextRestored);
  tracker.add(() => {
    dom.removeEventListener('webglcontextlost', onContextLost);
    dom.removeEventListener('webglcontextrestored', onContextRestored);
  });

  const timer = new Timer();
  timer.connect(document);
  tracker.add(() => timer.dispose());

  const terrainCache = new TerrainCache3D();
  const agentMirror = new AgentMirror3D();
  const throttle = new FrameThrottle3D();
  let lastSim: Sim | null = sim0;
  let raf = 0;

  const frame = (timestamp: number) => {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    if (contextLost) return;

    timer.update(timestamp);
    const dt = timer.getDelta();
    const s = simRef.current;
    if (!s) return;

    if (s !== lastSim) {
      const preserve = shouldPreserveCameraOnSimChange(lastSim, s);
      lastSim = s;
      configureMapExtents(s.grid.w, s.grid.h);
      resize();
      terrainCache.reset();
      throttle.reset();
      if (!preserve) {
        onSimReset();
        applyPose(fitCamera3d(size.w, size.h, s.grid));
      }
      cameraDirty = true;
    }

    controls.update(dt);
    clampControlsTarget();
    if (cameraDirty) reportZoomState();

    const vf = viewFleetRef.current;
    const selId = selectedIdRef.current;
    const speed = speedRef.current;
    const running = runningRef.current;
    const now = performance.now();

    if (!throttle.shouldDraw(now, speed, running, s, vf, selId, cameraDirty)) {
      return;
    }

    const snap = terrainCache.update(s, palette, vf);
    if (snap.changed) {
      applyTerrainSnapshot(snap, s.grid.size);
    }

    const agentSnap = agentMirror.update(s, palette, {
      dtMs: dt * 1000,
      speed,
      running,
      viewFleet: vf,
    });
    applyAgentSnapshot(agentSnap);

    renderer.render(scene, camera);
    throttle.markDrawn(now, s, vf, selId);
    cameraDirty = false;
  };

  // Render the initial frame immediately so switching from 2D never flashes blank.
  const initialSnap = terrainCache.update(sim0, palette, viewFleetRef.current);
  if (initialSnap.changed) {
    applyTerrainSnapshot(initialSnap, sim0.grid.size);
  }
  const initialAgents = agentMirror.update(sim0, palette, {
    dtMs: 0,
    speed: speedRef.current,
    running: runningRef.current,
    viewFleet: viewFleetRef.current,
  });
  applyAgentSnapshot(initialAgents);
  renderer.render(scene, camera);
  throttle.markDrawn(performance.now(), sim0, viewFleetRef.current, selectedIdRef.current);
  raf = requestAnimationFrame(frame);
  tracker.add(() => cancelAnimationFrame(raf));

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

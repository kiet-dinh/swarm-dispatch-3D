import {
  CanvasTexture,
  LinearFilter,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
} from 'three';
import type { Scene } from 'three';
import type { Agent, Sim } from '../sim';
import { minimapRect } from '../render/camera';
import { TerrainLayer } from '../render/drawMap';
import type { Palette } from '../render/drawMap';
import type { Camera3DPose } from './sceneController';
import {
  BillboardLabelCache3D,
  MINIMAP_ZOOM_THRESHOLD,
  computeStormBar,
  projectFrustumToGround,
} from './hudAndLabels';

const CROSSHAIR_HALF_PX = 5;
const LABEL_FONT_PX = 28;
const LABEL_PAD_X = 12;
const LABEL_HEIGHT_PX = 42;
const BASE_SPRITE_WORLD_H = 1.05;
const DEPOSIT_SPRITE_WORLD_H = 0.85;

function minimapAgentColor(a: Agent, P: Palette): string {
  if (a.carry) return P.ore;
  if (a.role !== 'hauler') return P[a.role];
  return a.gene !== null ? P.types[a.gene] : a.lead ? P.lead : P.hauler;
}

/**
 * Lightweight 2D HUD overlay canvas layered above the 3D WebGL canvas.
 * Renders the bottom-right minimap (with projected ground-plane camera frustum quad
 * or center-crosshair fallback) when zoomed in, and the 3px storm clock bar along the bottom edge.
 */
export class HudOverlay2D {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly container: HTMLElement;
  private readonly terrain = new TerrainLayer();

  constructor(container: HTMLElement) {
    this.container = container;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'map3d-hud';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.ctx = this.canvas.getContext('2d');
    container.appendChild(this.canvas);
  }

  resize(width: number, height: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.canvas.style.height = `${height}px`;
    if (this.ctx) {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  render(
    s: Sim,
    pose: Camera3DPose,
    zoom: number,
    viewFleet: number | null,
    palette: Palette,
    width: number,
    height: number,
  ): void {
    const cx = this.ctx;
    if (!cx) return;

    cx.clearRect(0, 0, width, height);

    if (zoom > MINIMAP_ZOOM_THRESHOLD) {
      this.drawMinimap(cx, s, pose, viewFleet, palette, width, height);
    }

    const bar = computeStormBar(s, width, palette);
    cx.fillStyle = bar.color;
    cx.fillRect(0, height - bar.height, bar.width, bar.height);
  }

  private drawMinimap(
    cx: CanvasRenderingContext2D,
    s: Sim,
    pose: Camera3DPose,
    viewFleet: number | null,
    P: Palette,
    width: number,
    height: number,
  ): void {
    const vf = viewFleet != null && viewFleet >= 0 && viewFleet < s.fleets.length ? viewFleet : null;
    const seen = vf == null ? s.shown : s.fleets[vf].seen;
    const seenKey = vf == null ? `all:${s.shownCount}` : `${vf}:${s.fleets[vf].seenCount}`;
    const rivalView = vf != null && s.fleets[vf].opponent;

    this.terrain.update(s, P, seen, seenKey);

    const m = minimapRect({ width, height }, s.grid);
    const k = m.w / s.grid.w;

    cx.fillStyle = P.bg;
    cx.fillRect(m.x - 2, m.y - 2, m.w + 4, m.h + 4);
    cx.imageSmoothingEnabled = false;
    cx.drawImage(this.terrain.image, m.x, m.y, m.w, m.h);

    // Visible Ore deposits (strictly respecting View Fleet Visibility).
    cx.fillStyle = P.ore;
    for (let i = 0; i < s.deposits.length; i++) {
      const d = s.deposits[i];
      if (d.amt <= 0) continue;
      const shown =
        vf == null
          ? d.seen || d.rivalSeen
          : rivalView
            ? d.rivalSeen
            : d.seen && Boolean(seen[s.grid.idx(d.x, d.y)]);
      if (!shown) continue;
      cx.fillRect(m.x + d.x * k - 1.5, m.y + d.y * k - 1.5, 3, 3);
    }

    // Visible Agents (strictly read-only cell coordinates, never mutating a.rx/a.ry).
    for (let i = 0; i < s.agents.length; i++) {
      const a = s.agents[i];
      const rival = s.fleets[a.fleet].opponent;
      if ((rival || (vf != null && a.fleet !== vf)) && !seen[s.grid.idx(a.x, a.y)]) continue;
      cx.fillStyle = rival ? P.danger : a.fleet ? P.fleetB : minimapAgentColor(a, P);
      cx.fillRect(m.x + a.x * k - 0.75, m.y + a.y * k - 0.75, 1.5, 1.5);
    }

    // Projected 3D camera frustum quad on y = 0, or center-crosshair fallback if a ray misses the ground.
    const proj = projectFrustumToGround(pose, width, height, s.grid);
    cx.strokeStyle = P.ink;
    cx.lineWidth = 1;
    cx.beginPath();
    if (proj.kind === 'quad') {
      const [c0, c1, c2, c3] = proj.corners;
      cx.moveTo(m.x + c0.x * k, m.y + c0.y * k);
      cx.lineTo(m.x + c1.x * k, m.y + c1.y * k);
      cx.lineTo(m.x + c2.x * k, m.y + c2.y * k);
      cx.lineTo(m.x + c3.x * k, m.y + c3.y * k);
      cx.closePath();
    } else {
      const cxPx = m.x + proj.center.x * k;
      const cyPx = m.y + proj.center.y * k;
      cx.moveTo(Math.max(m.x, cxPx - CROSSHAIR_HALF_PX), cyPx);
      cx.lineTo(Math.min(m.x + m.w, cxPx + CROSSHAIR_HALF_PX), cyPx);
      cx.moveTo(cxPx, Math.max(m.y, cyPx - CROSSHAIR_HALF_PX));
      cx.lineTo(cxPx, Math.min(m.y + m.h, cyPx + CROSSHAIR_HALF_PX));
    }
    cx.stroke();

    cx.strokeStyle = P.line;
    cx.strokeRect(m.x - 1.5, m.y - 1.5, m.w + 3, m.h + 3);
  }

  dispose(): void {
    if (this.canvas.parentElement === this.container) {
      this.container.removeChild(this.canvas);
    }
  }
}

interface LabelSpriteRecord {
  sprite: Sprite;
  material: SpriteMaterial;
  texture: CanvasTexture;
  aspect: number;
}

function buildLabelTexture(text: string, color: string): { texture: CanvasTexture; aspect: number } {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const font = `600 ${LABEL_FONT_PX}px "IBM Plex Mono", monospace`;
  ctx.font = font;
  const textWidth = Math.ceil(ctx.measureText(text).width);
  const w = Math.max(48, textWidth + LABEL_PAD_X * 2);
  const h = LABEL_HEIGHT_PX;
  canvas.width = w;
  canvas.height = h;

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(11, 17, 21, 0.78)';
  ctx.fillRect(0, 0, w, h);

  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, w / 2, h / 2 + 1);

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  return { texture, aspect: w / h };
}

/**
 * Manages 3D billboard sprites for zoomed-in Base and Ore deposit labels.
 * Regenerates each sprite's CanvasTexture only when its label text or color changes,
 * and disposes all GPU textures and materials cleanly when hidden, reset, or unmounted.
 */
export class BillboardLabelLayer3D {
  private readonly scene: Scene;
  private readonly cache = new BillboardLabelCache3D();
  private readonly records = new Map<string, LabelSpriteRecord>();

  constructor(scene: Scene) {
    this.scene = scene;
  }

  update(s: Sim, palette: Palette, viewFleet: number | null, cellPx: number): void {
    const snap = this.cache.update(s, palette, { viewFleet, cellPx });

    for (let i = 0; i < snap.removedKeys.length; i++) {
      this.removeKey(snap.removedKeys[i]);
    }

    for (let i = 0; i < snap.labels.length; i++) {
      const entry = snap.labels[i];
      let rec = this.records.get(entry.key);
      if (!rec) {
        const { texture, aspect } = buildLabelTexture(entry.text, entry.color);
        const material = new SpriteMaterial({
          map: texture,
          transparent: true,
          depthTest: false,
          depthWrite: false,
        });
        const sprite = new Sprite(material);
        sprite.renderOrder = 10;
        sprite.frustumCulled = false;
        this.scene.add(sprite);
        rec = { sprite, material, texture, aspect };
        this.records.set(entry.key, rec);
      } else if (entry.dirty) {
        const { texture, aspect } = buildLabelTexture(entry.text, entry.color);
        rec.texture.dispose();
        rec.texture = texture;
        rec.aspect = aspect;
        rec.material.map = texture;
        rec.material.needsUpdate = true;
      }

      const worldH = entry.kind === 'base' ? BASE_SPRITE_WORLD_H : DEPOSIT_SPRITE_WORLD_H;
      rec.sprite.position.set(entry.wx, entry.wy, entry.wz);
      rec.sprite.scale.set(worldH * rec.aspect, worldH, 1);
    }
  }

  private removeKey(key: string): void {
    const rec = this.records.get(key);
    if (!rec) return;
    this.scene.remove(rec.sprite);
    rec.texture.dispose();
    rec.material.dispose();
    this.records.delete(key);
  }

  dispose(): void {
    const keys = this.cache.clear();
    for (let i = 0; i < keys.length; i++) {
      this.removeKey(keys[i]);
    }
    for (const key of [...this.records.keys()]) {
      this.removeKey(key);
    }
  }
}

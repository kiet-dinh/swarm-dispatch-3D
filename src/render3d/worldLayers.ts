import { PING_TICKS, TPS, cfgOf, huntedCoat, player, reach, rivalFleet } from '../sim';
import type { Agent, Deposit, Fleet, Sim } from '../sim';
import type { Speed } from '../game/frame';
import { isSnappedSpeed } from './agentMirror';
import { cellHash } from './sceneController';

/** A radio ping ring's opacity when fresh, as 2D draws it; it fades to 0 over the ping's life. */
export const RADIO_PING_PEAK_OPACITY = 0.55;

/** Color slot identifiers packed into `scentData` so hot loops stay allocation-free. */
export const SCENT_COLOR_TRAIL = 0;
export const SCENT_COLOR_FLEET_B = 1;
export const SCENT_COLOR_DANGER = 2;

/**
 * Diorama 3D scent shimmer: a trail's brightness swings between these shares of its own intensity. At the crest
 * the strongest trail still stays within its Fleet color, so it never crosses the Selective Bloom threshold.
 */
export const SCENT_SHIMMER_MIN = 0.7;
export const SCENT_SHIMMER_MAX = 1.3;

/** Where Diorama 3D Beacon arcs start and end: the top of a planted Beacon. */
export const BEACON_ARC_Y = 0.85;
const BEACON_ARC_MAX_RISE = 2.6;
/** Travelling pulse speed along a Beacon link, in cells a second. */
const BEACON_PULSE_SPEED = 4;

export const DETAIL_CELL_PX = 7;

export interface WorldLayersPalette {
  ink: string;
  trail: string;
  fleetB: string;
  danger: string;
  radio: string;
  ore: string;
  beacon: string;
  coatPale: string;
  coatDark: string;
}

export interface WorldLayersUpdateOptions {
  /** Frame delta time in milliseconds. */
  dtMs: number;
  speed: Speed;
  running: boolean;
  viewFleet: number | null;
  /** Approximate pixels per grid cell (controls zoom-dependent survey grid markers). */
  cellPx: number;
}

export interface ProjectedBase {
  wx: number;
  wz: number;
  fleet: number;
  opponent: boolean;
  dashed: boolean;
  color: string;
  /** 0..1: how full the Diorama 3D Ore hopper stands (`baseFill`). */
  fill: number;
  /** 0 below ALARM_FLOOR; above it, a strobe pulse scaled by `min(1, fleet.alarm)` (frozen on Pause). */
  alarm: number;
}

export interface ProjectedLiveLink {
  wx: number;
  wz: number;
  radius: number;
  fleet: number;
  color: string;
  opacity: number;
}

export interface ProjectedDepositPerimeter {
  wx: number;
  wz: number;
  radius: number;
  depleted: boolean;
  color: string;
  opacity: number;
}

/** Shards in a full Diorama 3D Ore crystal cluster. */
export const CRYSTAL_MAX_SHARDS = 7;

/** A deposit drawn as a crystal cluster in Diorama 3D: its shards track what is left of it. */
export interface ProjectedCrystal {
  wx: number;
  wz: number;
  /** Deposit radius in cells, for spreading the shards. */
  radius: number;
  /** 1..CRYSTAL_MAX_SHARDS: shards left, from `amt / amt0`. */
  shards: number;
  /** Stable per-deposit seed for shard placement. */
  seed: number;
  /** 0 unless the deposit is regrowing in place; then a 0.35..1 pulse (frozen on Pause). */
  shimmer: number;
  /** 1, or less for a deposit whose regrowth fades (`DepositSpec.fades`) as the colony's schedule runs. */
  brightness: number;
}

export interface ProjectedRadioPing {
  wx: number;
  wz: number;
  radius: number;
  opacity: number;
  age: number;
  fleet: number;
  color: string;
}

export interface ProjectedBeaconLink {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  fleet: number;
  radioActive: boolean;
  opacity: number;
  color: string;
  /** Diorama 3D: how high the arc's middle stands above its ends. */
  rise: number;
  /** Diorama 3D: 0..1, how far along the travelling pulse is (frozen on Pause); null when the link is not live. */
  pulse: number | null;
}

/** A point at `t` (0..1) along a Beacon link's parabolic arc, written to `out`. */
export function beaconArcPoint<P extends { x: number; y: number; z: number }>(
  link: Pick<ProjectedBeaconLink, 'x1' | 'z1' | 'x2' | 'z2' | 'rise'>,
  t: number,
  out: P,
): P {
  out.x = link.x1 + (link.x2 - link.x1) * t;
  out.y = BEACON_ARC_Y + 4 * link.rise * t * (1 - t);
  out.z = link.z1 + (link.z2 - link.z1) * t;
  return out;
}

export interface ProjectedGuardSearchImage {
  wx: number;
  wz: number;
  coat: 0 | 1;
  /** 0..1 fraction of the guard's search-image window remaining. */
  left: number;
  color: string;
}

export interface WorldLayersSnapshot {
  /** Seconds of unpaused animation at any speed, for scent shimmer and Beacon pulses. */
  signalSec: number;
  /** Packed [wx, wz, alpha, colorSlot, ...] for Fleet scent trail Signals. */
  scentData: Float32Array;
  scentCount: number;
  /** Packed [wx, wz, alpha, ...] for forged scent observer tells (Lure). */
  forgedScentData: Float32Array;
  forgedScentCount: number;
  /** Packed [wx, wz, alpha, ...] for worn path Stigmergy on Rubble maps. */
  wearData: Float32Array;
  wearCount: number;
  /** True when zoomed in past the detail threshold to display survey grid markers. */
  showSurveyGrid: boolean;
  /** Packed [wx, wz, ...] for 4-cell survey grid markers (empty when zoomed out). */
  surveyCoords: Float32Array;
  surveyCount: number;
  /** Reusable pool of visible Base footprints (valid indices: 0 .. baseCount - 1). */
  bases: readonly ProjectedBase[];
  baseCount: number;
  /** Reusable pool of Common Picture live-link radii (valid indices: 0 .. liveLinkCount - 1). */
  liveLinks: readonly ProjectedLiveLink[];
  liveLinkCount: number;
  /** Reusable pool of visible Ore deposit perimeters (valid indices: 0 .. depositPerimeterCount - 1). */
  depositPerimeters: readonly ProjectedDepositPerimeter[];
  depositPerimeterCount: number;
  /** Packed [wx, wz, scale, yaw, ...] for remaining Ore chunks (deposits + dropped Ore). */
  oreChunkData: Float32Array;
  oreChunkCount: number;
  /** Leading entries of `oreChunkData` that are loose (dropped) Ore rather than a deposit's own chunks. */
  droppedChunkCount: number;
  /** Reusable pool of seen, non-empty Ore deposits as Diorama 3D crystal clusters (valid indices: 0 .. crystalCount - 1). */
  crystals: readonly ProjectedCrystal[];
  crystalCount: number;
  /** Reusable pool of deduplicated, animated radio ping Signals (valid indices: 0 .. radioPingCount - 1). */
  radioPings: readonly ProjectedRadioPing[];
  radioPingCount: number;
  /** Reusable pool of planted Beacon network link Signals (valid indices: 0 .. beaconLinkCount - 1). */
  beaconLinks: readonly ProjectedBeaconLink[];
  beaconLinkCount: number;
  /** Packed [x1, z1, x2, z2, ...] for Camouflage rival guard sight lines to spotted player haulers. */
  guardSightLines: Float32Array;
  guardSightLineCount: number;
  /** Reusable pool of Camouflage rival guard search-image rings (valid indices: 0 .. guardSearchImageCount - 1). */
  guardSearchImages: readonly ProjectedGuardSearchImage[];
  guardSearchImageCount: number;
}

function fleetHue(s: Sim, fleetId: number, ownColor: string, palette: WorldLayersPalette): string {
  return s.fleets[fleetId].opponent ? palette.danger : fleetId > 0 ? palette.fleetB : ownColor;
}

/** Shards left in a crystal cluster: none when empty, at least one while any Ore remains. */
function crystalShards(amt: number, amt0: number): number {
  if (amt <= 0 || amt0 <= 0) return 0;
  return Math.max(1, Math.min(CRYSTAL_MAX_SHARDS, Math.ceil((amt / amt0) * CRYSTAL_MAX_SHARDS)));
}

/**
 * Whether the world is growing this deposit back right now, mirroring the Sim's `supplyOre` (read-only; the Sim
 * does not export it). A fading deposit whose regrowth has faded to nothing no longer counts.
 */
function regrowing(s: Sim, d: Deposit): boolean {
  const o = s.level.ore;
  if (o?.rule !== 'regrow' || d.dropped || d.amt >= d.amt0) return false;
  const growth = player(s).cfg.growth;
  const rate = growth?.regrow ?? 0;
  const seep = growth?.seep ?? o.seep ?? 0;
  const per = (d.per ?? 0) * (d.fades ? fadeShare(s) : 1);
  return (rate > 0 && d.amt > 0) || seep > 0 || per > 0;
}

/** A sine pulse between `min` and 1, frozen whenever `sec` is. */
function pulse(min: number, sec: number, rate: number, phase: number): number {
  return min + ((1 - min) / 2) * (1 + Math.sin(sec * rate + phase));
}

/** The share of its regrowth a fading deposit keeps now, mirroring the Sim's `fadeOf` (read-only, not exported). */
function fadeShare(s: Sim): number {
  const e = player(s).cfg.evolve;
  if (!e?.fade) return 1;
  const t = s.tick / TPS - e.fade;
  if (t <= 0) return 1;
  const low = s.level.ore?.fadeTo ?? 0;
  return 1 + (low - 1) * Math.min(1, t / Math.max(1, e.fadeFor));
}

/** Alarm below this (about two minutes after one hurt hauler, at a 30 s half-life) no longer lights the strobe. */
const ALARM_FLOOR = 0.05;

/** Births' worth of Ore in store that fills the hopper, on missions where the colony grows. */
const HOPPER_FULL_BIRTHS = 6;

/**
 * How full a Base's Ore hopper looks: the store (in births) where the colony grows, else Ore delivered against the
 * quota, else (an experiment with no quota) an easing curve of Ore delivered. Drawing only.
 */
function baseFill(s: Sim, f: Fleet): number {
  const cost = f.cfg.growth?.cost ?? 0;
  if (s.level.growth && cost > 0) return Math.min(1, Math.max(0, f.store / (cost * HOPPER_FULL_BIRTHS)));
  if (s.quota > 0) return Math.min(1, Math.max(0, f.delivered / s.quota));
  return 1 - Math.exp(-Math.max(0, f.delivered) / 40);
}

function growFloat32(buf: Float32Array<ArrayBuffer>, neededFloats: number, minLen: number): Float32Array<ArrayBuffer> {
  if (neededFloats <= buf.length) return buf;
  const next = new Float32Array(Math.max(neededFloats, buf.length * 2, minLen));
  next.set(buf);
  return next;
}

/**
 * Pure-TS, strictly read-only projector for 3D environment, Ore deposit, Stigmergy, and Signal layers.
 * Reuses pooled typed arrays and records across frames to avoid hot-loop GC pressure.
 */
export class WorldLayers3D {
  private sim: Sim | null = null;
  private lastTick = -1;
  private tickElapsedMs = 0;
  private scentData = new Float32Array(0);
  private forgedScentData = new Float32Array(0);
  private wearData = new Float32Array(0);
  private surveyCoords = new Float32Array(0);
  private surveyGridW = -1;
  private surveyGridH = -1;
  private surveyTotal = 0;
  private basePool: ProjectedBase[] = [];
  private liveLinkPool: ProjectedLiveLink[] = [];
  private depositPerimeterPool: ProjectedDepositPerimeter[] = [];
  private oreChunkData = new Float32Array(0);
  private crystalPool: ProjectedCrystal[] = [];
  /** Seconds of unpaused 1x-16x animation, for Ore crystal shimmer and the alarm strobe. */
  private ambientSec = 0;
  /** Seconds of unpaused animation at any speed: Signals keep moving at 64x and Max. */
  private signalSec = 0;
  private radioPingPool: ProjectedRadioPing[] = [];
  private beaconLinkPool: ProjectedBeaconLink[] = [];
  private guardSightLines = new Float32Array(0);
  private guardSearchPool: ProjectedGuardSearchImage[] = [];
  private drawnPingX: number[] = [];
  private drawnPingY: number[] = [];
  private plantedScratch: Agent[] = [];

  reset(): void {
    this.sim = null;
    this.lastTick = -1;
    this.tickElapsedMs = 0;
    this.surveyGridW = -1;
    this.surveyGridH = -1;
    this.surveyTotal = 0;
  }

  private ensureSurveyGrid(w: number, h: number): void {
    if (w === this.surveyGridW && h === this.surveyGridH) return;
    this.surveyGridW = w;
    this.surveyGridH = h;
    const cols = Math.ceil(w / 4);
    const rows = Math.ceil(h / 4);
    const total = cols * rows;
    if (total * 2 > this.surveyCoords.length) {
      this.surveyCoords = new Float32Array(total * 2);
    }
    const halfW = w / 2;
    const halfH = h / 2;
    let o = 0;
    for (let y = 0; y < h; y += 4) {
      const wz = y - halfH;
      for (let x = 0; x < w; x += 4) {
        this.surveyCoords[o++] = x - halfW;
        this.surveyCoords[o++] = wz;
      }
    }
    this.surveyTotal = total;
  }

  /**
   * The Sim halves `fleet.alarm` on its half-life but never zeroes it, so the strobe fades with it (full from one
   * hurt mark's worth up) and goes dark below ALARM_FLOOR.
   */
  private alarmPulse(f: Fleet): number {
    if (!(f.alarm >= ALARM_FLOOR)) return 0;
    return Math.min(1, f.alarm) * pulse(0.25, this.ambientSec, 7.5, f.id * 2.1);
  }

  private writeOreChunk(offset: number, wx: number, wz: number, scale: number, yaw: number): number {
    if (offset + 4 > this.oreChunkData.length) {
      this.oreChunkData = growFloat32(this.oreChunkData, offset + 4, 512);
    }
    this.oreChunkData[offset] = wx;
    this.oreChunkData[offset + 1] = wz;
    this.oreChunkData[offset + 2] = scale;
    this.oreChunkData[offset + 3] = yaw;
    return offset + 4;
  }

  update(s: Sim, palette: WorldLayersPalette, options: WorldLayersUpdateOptions): WorldLayersSnapshot {
    const { dtMs, speed, running, viewFleet, cellPx } = options;
    const snapped = isSnappedSpeed(speed);
    if (s !== this.sim || s.tick !== this.lastTick) {
      this.sim = s;
      this.lastTick = s.tick;
      this.tickElapsedMs = 0;
    }

    const active = running && !s.over;
    const safeDtMs = Math.max(0, dtMs);
    let tickFrac = 0;
    if (active) this.signalSec += safeDtMs / 1000;
    if (active && !snapped) this.ambientSec += safeDtMs / 1000;
    if (!snapped) {
      const tickDurationMs = 1000 / (TPS * speed);
      if (active) {
        this.tickElapsedMs = Math.min(tickDurationMs, this.tickElapsedMs + safeDtMs);
      }
      tickFrac = tickDurationMs > 0 ? Math.min(1, this.tickElapsedMs / tickDurationMs) : 0;
    }

    const vf = viewFleet != null && viewFleet >= 0 && viewFleet < s.fleets.length ? viewFleet : null;
    const seen = vf == null ? s.shown : s.fleets[vf].seen;
    const { w, h } = s.grid;
    const halfW = w / 2;
    const halfH = h / 2;

    // 1. Fleet scent trails (Signals): per-Fleet color and intensity matching 2D, filtered by View Fleet Visibility.
    // Where forgers work (Lure), forged scent is added to the fleet's own scent AND emitted separately as a red observer tell.
    let scentOffset = 0;
    let forgedScentOffset = 0;
    for (let fi = 0; fi < s.fleets.length; fi++) {
      const f = s.fleets[fi];
      if (vf != null && f.id !== vf) continue;
      const colorSlot = f.opponent ? SCENT_COLOR_DANGER : f.id > 0 ? SCENT_COLOR_FLEET_B : SCENT_COLOR_TRAIL;
      const ph = f.ph;
      const forged = f.forged;
      for (let y = 0; y < h; y++) {
        const wz = y + 0.5 - halfH;
        const row = y * w;
        for (let x = 0; x < w; x++) {
          const i = row + x;
          if (!seen[i] || s.rock[i]) continue;
          const p = forged ? ph[i] + forged[i] : ph[i];
          if (p > 0.05) {
            if (scentOffset + 4 > this.scentData.length) {
              this.scentData = growFloat32(this.scentData, scentOffset + 4, 1024);
            }
            this.scentData[scentOffset++] = x + 0.5 - halfW;
            this.scentData[scentOffset++] = wz;
            this.scentData[scentOffset++] = Math.min(0.75, 0.12 + p / 4);
            this.scentData[scentOffset++] = colorSlot;
          }
          if (forged) {
            const v = forged[i];
            if (v > 0.05) {
              if (forgedScentOffset + 3 > this.forgedScentData.length) {
                this.forgedScentData = growFloat32(this.forgedScentData, forgedScentOffset + 3, 512);
              }
              this.forgedScentData[forgedScentOffset++] = x + 0.5 - halfW;
              this.forgedScentData[forgedScentOffset++] = wz;
              this.forgedScentData[forgedScentOffset++] = Math.min(1, 0.6 + v / 4);
            }
          }
        }
      }
    }

    // 2. Worn paths (Stigmergy): hauler foot-wear on Rubble maps, filtered by Visibility.
    let wearOffset = 0;
    if (s.hasRubble) {
      const wear = s.wear;
      for (let y = 0; y < h; y++) {
        const wz = y + 0.5 - halfH;
        const row = y * w;
        for (let x = 0; x < w; x++) {
          const i = row + x;
          const wVal = wear[i];
          if (wVal >= 0.5 && seen[i] && !s.rock[i]) {
            if (wearOffset + 3 > this.wearData.length) {
              this.wearData = growFloat32(this.wearData, wearOffset + 3, 1024);
            }
            this.wearData[wearOffset++] = x + 0.5 - halfW;
            this.wearData[wearOffset++] = wz;
            this.wearData[wearOffset++] = Math.min(0.7, wVal / 12);
          }
        }
      }
    }

    // 3. Survey grid markers every 4 cells when zoomed in past the detail threshold.
    const showSurveyGrid = cellPx >= DETAIL_CELL_PX;
    if (showSurveyGrid) {
      this.ensureSurveyGrid(w, h);
    }

    // 4. Base footprints: solid for player/allied Fleets, dashed danger-colored for seen Rival Base.
    let baseCount = 0;
    for (let fi = 0; fi < s.fleets.length; fi++) {
      const f = s.fleets[fi];
      const b = f.base;
      if (f.opponent || ((f.id || vf != null) && !seen[s.grid.idx(b.x, b.y)])) continue;
      let slot = this.basePool[baseCount];
      if (!slot) {
        slot = { wx: 0, wz: 0, fleet: 0, opponent: false, dashed: false, color: palette.ink, fill: 0, alarm: 0 };
        this.basePool.push(slot);
      }
      slot.wx = b.x + 0.5 - halfW;
      slot.wz = b.y + 0.5 - halfH;
      slot.fleet = f.id;
      slot.opponent = false;
      slot.dashed = false;
      slot.color = fleetHue(s, f.id, palette.ink, palette);
      slot.fill = baseFill(s, f);
      slot.alarm = this.alarmPulse(f);
      baseCount++;
    }
    const rival = rivalFleet(s);
    if (rival && seen[s.grid.idx(rival.base.x, rival.base.y)]) {
      let slot = this.basePool[baseCount];
      if (!slot) {
        slot = { wx: 0, wz: 0, fleet: 0, opponent: true, dashed: true, color: palette.danger, fill: 0, alarm: 0 };
        this.basePool.push(slot);
      }
      slot.wx = rival.base.x + 0.5 - halfW;
      slot.wz = rival.base.y + 0.5 - halfH;
      slot.fleet = rival.id;
      slot.opponent = true;
      slot.dashed = true;
      slot.color = palette.danger;
      // The rival's store, score and alarm are its own: its station stands empty and quiet.
      slot.fill = 0;
      slot.alarm = 0;
      baseCount++;
    }

    // 5. Common Picture live-link radii (Signal): dashed circle around connected Bases.
    let liveLinkCount = 0;
    if (s.level.board) {
      const boardReach = s.level.board.reach;
      for (let fi = 0; fi < s.fleets.length; fi++) {
        const f = s.fleets[fi];
        if (f.cfg.board !== 'live' || (vf != null && f.id !== vf)) continue;
        let slot = this.liveLinkPool[liveLinkCount];
        if (!slot) {
          slot = { wx: 0, wz: 0, radius: 0, fleet: 0, color: palette.radio, opacity: 0.4 };
          this.liveLinkPool.push(slot);
        }
        slot.wx = f.base.x + 0.5 - halfW;
        slot.wz = f.base.y + 0.5 - halfH;
        slot.radius = boardReach;
        slot.fleet = f.id;
        slot.color = fleetHue(s, f.id, palette.radio, palette);
        slot.opacity = 0.4;
        liveLinkCount++;
      }
    }

    // 6. Ore deposits (Stigmergy: deposit depletion) & dropped Ore clusters, filtered by View Fleet Visibility.
    const rivalView = vf != null && s.fleets[vf].opponent;
    let depositPerimeterCount = 0;
    let oreChunkOffset = 0;
    let crystalCount = 0;
    let droppedChunkCount = 0;
    // Two passes: loose (dropped) Ore first, so its chunks lead oreChunkData, then the map's deposits.
    for (let pass = 0; pass < 2; pass++) {
      if (pass === 1) droppedChunkCount = oreChunkOffset / 4;
      for (let di = 0; di < s.deposits.length; di++) {
        const d = s.deposits[di];
        if (Boolean(d.dropped) !== (pass === 0)) continue;
        const shown =
          vf == null
            ? d.seen || d.rivalSeen
            : rivalView
              ? d.rivalSeen
              : d.seen && Boolean(seen[s.grid.idx(d.x, d.y)]);
        if (!shown) continue;

        const wx = d.x + 0.5 - halfW;
        const wz = d.y + 0.5 - halfH;

        if (d.dropped) {
          if (d.amt <= 0) continue;
          const count = Math.min(d.amt, d.dots.length);
          for (let k = 0; k < count; k++) {
            const [ox, oy] = d.dots[k];
            oreChunkOffset = this.writeOreChunk(
              oreChunkOffset,
              wx + ox,
              wz + oy,
              1.18,
              (d.id * 1.7 + k * 2.3) % (Math.PI * 2),
            );
          }
          continue;
        }

        const depleted = d.amt <= 0;
        let pSlot = this.depositPerimeterPool[depositPerimeterCount];
        if (!pSlot) {
          pSlot = { wx: 0, wz: 0, radius: 0, depleted: false, color: palette.ore, opacity: 0.35 };
          this.depositPerimeterPool.push(pSlot);
        }
        pSlot.wx = wx;
        pSlot.wz = wz;
        pSlot.radius = d.r + 0.9;
        pSlot.depleted = depleted;
        pSlot.color = palette.ore;
        pSlot.opacity = depleted ? 0.15 : 0.35;
        depositPerimeterCount++;

        const shards = crystalShards(d.amt, d.amt0);
        // Crystals are geometry on the cell itself: gate them on the cell's own Visibility, not only the deposit's flag.
        if (shards > 0 && seen[s.grid.idx(d.x, d.y)]) {
          let cSlot = this.crystalPool[crystalCount];
          if (!cSlot) {
            cSlot = { wx: 0, wz: 0, radius: 0, shards: 0, seed: 0, shimmer: 0, brightness: 1 };
            this.crystalPool.push(cSlot);
          }
          cSlot.wx = wx;
          cSlot.wz = wz;
          cSlot.radius = d.r;
          cSlot.shards = shards;
          cSlot.seed = d.id;
          cSlot.brightness = d.fades ? 0.45 + 0.55 * fadeShare(s) : 1;
          cSlot.shimmer = regrowing(s, d) ? pulse(0.35, this.ambientSec, 2.4, d.id * 1.7) : 0;
          crystalCount++;
        }

        const n = d.amt > 0 && d.amt0 > 0 ? Math.min(d.dots.length, Math.ceil((d.amt / d.amt0) * d.dots.length)) : 0;
        for (let k = 0; k < n; k++) {
          const [ox, oy] = d.dots[k];
          oreChunkOffset = this.writeOreChunk(
            oreChunkOffset,
            wx + ox,
            wz + oy,
            1.0,
            (d.id * 1.3 + k * 1.9) % (Math.PI * 2),
          );
        }
      }

    }

    // 7. Radio ping Signals: deduplicated per Fleet, expanding & decaying over PING_TICKS (frozen when paused).
    let radioPingCount = 0;
    for (let fi = 0; fi < s.fleets.length; fi++) {
      const f = s.fleets[fi];
      if (vf != null && f.id !== vf) continue;
      this.drawnPingX.length = 0;
      this.drawnPingY.length = 0;
      const color = fleetHue(s, f.id, palette.radio, palette);
      for (let pi = f.pings.length - 1; pi >= 0; pi--) {
        const p = f.pings[pi];
        const halfR2 = (p.r / 2) ** 2;
        let dup = false;
        for (let di = 0; di < this.drawnPingX.length; di++) {
          const dx = this.drawnPingX[di] - p.x;
          const dy = this.drawnPingY[di] - p.y;
          if (dx * dx + dy * dy < halfR2) {
            dup = true;
            break;
          }
        }
        if (dup) continue;
        this.drawnPingX.push(p.x);
        this.drawnPingY.push(p.y);

        const age = Math.min(1, Math.max(0, (s.tick - p.t + tickFrac) / PING_TICKS));
        if (age >= 1) continue;

        let slot = this.radioPingPool[radioPingCount];
        if (!slot) {
          slot = { wx: 0, wz: 0, radius: 0, opacity: 0, age: 0, fleet: 0, color };
          this.radioPingPool.push(slot);
        }
        slot.wx = p.x + 0.5 - halfW;
        slot.wz = p.y + 0.5 - halfH;
        slot.radius = p.r * (0.35 + 0.65 * age);
        slot.opacity = RADIO_PING_PEAK_OPACITY * (1 - age);
        slot.age = age;
        slot.fleet = f.id;
        slot.color = color;
        radioPingCount++;
      }
    }

    // 8. Planted Beacon network links (Signals): dashed elevated lines between same-Fleet beacons within radio reach.
    this.plantedScratch.length = 0;
    for (let ai = 0; ai < s.agents.length; ai++) {
      const a = s.agents[ai];
      if (a.state !== 'planted') continue;
      const opponent = Boolean(s.fleets[a.fleet]?.opponent);
      if (opponent) {
        if (!seen[s.grid.idx(a.x, a.y)]) continue;
      } else if (vf != null && a.fleet !== vf && !seen[s.grid.idx(a.x, a.y)]) {
        continue;
      }
      this.plantedScratch.push(a);
    }

    let beaconLinkCount = 0;
    for (let i = 0; i < this.plantedScratch.length; i++) {
      const a = this.plantedScratch[i];
      const maxDist2 = reach(s, a) ** 2;
      const radioActive = cfgOf(s, a).comm === 'radio';
      const opacity = radioActive ? 0.45 : 0.15;
      for (let j = i + 1; j < this.plantedScratch.length; j++) {
        const b = this.plantedScratch[j];
        if (a.fleet !== b.fleet) continue;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        if (dx * dx + dy * dy > maxDist2) continue;

        let slot = this.beaconLinkPool[beaconLinkCount];
        if (!slot) {
          slot = { x1: 0, z1: 0, x2: 0, z2: 0, fleet: 0, radioActive: true, opacity: 0.45, color: palette.beacon, rise: 0, pulse: null };
          this.beaconLinkPool.push(slot);
        }
        slot.x1 = a.x + 0.5 - halfW;
        slot.z1 = a.y + 0.5 - halfH;
        slot.x2 = b.x + 0.5 - halfW;
        slot.z2 = b.y + 0.5 - halfH;
        slot.fleet = a.fleet;
        slot.radioActive = radioActive;
        slot.opacity = opacity;
        slot.color = palette.beacon;
        const length = Math.max(1, Math.hypot(dx, dy));
        slot.rise = Math.min(BEACON_ARC_MAX_RISE, 0.5 + 0.12 * length);
        // Offset by the Beacons' own cells, so links do not pulse in step and none jumps when others come or go.
        slot.pulse = radioActive
          ? ((this.signalSec * BEACON_PULSE_SPEED) / length + cellHash(a.x + b.x, a.y + b.y, 11)) % 1
          : null;
        beaconLinkCount++;
      }
    }

    // 9. Camouflage (Hidden in Plain Sight): rival guard sight lines to spotted player haulers & depleting search-image rings.
    let guardSightOffset = 0;
    let guardSearchImageCount = 0;
    if (s.level.camo) {
      const imageTicks = s.level.camo.image * TPS;
      for (let ai = 0; ai < s.agents.length; ai++) {
        const g = s.agents[ai];
        if (g.role !== 'guard' || !s.fleets[g.fleet]?.opponent || !seen[s.grid.idx(g.x, g.y)]) continue;
        const gx = g.x + 0.5 - halfW;
        const gz = g.y + 0.5 - halfH;
        for (const [id, rep] of g.mind.intruders) {
          if (rep.hop || s.tick - rep.t > 2 || s.byId.get(id)?.fleet !== 0) continue;
          if (guardSightOffset + 4 > this.guardSightLines.length) {
            this.guardSightLines = growFloat32(this.guardSightLines, guardSightOffset + 4, 128);
          }
          this.guardSightLines[guardSightOffset++] = gx;
          this.guardSightLines[guardSightOffset++] = gz;
          this.guardSightLines[guardSightOffset++] = rep.x + 0.5 - halfW;
          this.guardSightLines[guardSightOffset++] = rep.y + 0.5 - halfH;
        }
        const hunted = huntedCoat(s, g);
        if (hunted !== null && g.image && imageTicks > 0) {
          const left = Math.min(1, Math.max(0, (g.image.until - s.tick) / imageTicks));
          if (left > 0) {
            let slot = this.guardSearchPool[guardSearchImageCount];
            if (!slot) {
              slot = { wx: 0, wz: 0, coat: 0, left: 0, color: palette.coatPale };
              this.guardSearchPool.push(slot);
            }
            slot.wx = gx;
            slot.wz = gz;
            slot.coat = hunted;
            slot.left = left;
            slot.color = hunted ? palette.coatDark : palette.coatPale;
            guardSearchImageCount++;
          }
        }
      }
    }

    return {
      signalSec: this.signalSec,
      scentData: this.scentData,
      scentCount: scentOffset / 4,
      forgedScentData: this.forgedScentData,
      forgedScentCount: forgedScentOffset / 3,
      wearData: this.wearData,
      wearCount: wearOffset / 3,
      showSurveyGrid,
      surveyCoords: this.surveyCoords,
      surveyCount: showSurveyGrid ? this.surveyTotal : 0,
      bases: this.basePool,
      baseCount,
      liveLinks: this.liveLinkPool,
      liveLinkCount,
      depositPerimeters: this.depositPerimeterPool,
      depositPerimeterCount,
      oreChunkData: this.oreChunkData,
      oreChunkCount: oreChunkOffset / 4,
      droppedChunkCount,
      crystals: this.crystalPool,
      crystalCount,
      radioPings: this.radioPingPool,
      radioPingCount,
      beaconLinks: this.beaconLinkPool,
      beaconLinkCount,
      guardSightLines: this.guardSightLines,
      guardSightLineCount: guardSightOffset / 4,
      guardSearchImages: this.guardSearchPool,
      guardSearchImageCount,
    };
  }
}

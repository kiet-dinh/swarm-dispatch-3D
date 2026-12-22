import { DIG, DIRS, PING_TICKS, TPS, cfgOf, coverBlown, fleetLetter, hidden, huntedCoat, misled, played, reach, rivalFleet, vision, player } from '../sim';
import type { Agent, Role, Sim } from '../sim';
import type { View } from './camera';
import { minimapRect } from './camera';

export interface Palette {
  ground: string;
  fog: string;
  rock: string;
  rubble: string;
  scout: string;
  hauler: string;
  beacon: string;
  digger: string;
  guard: string;
  /** A forger wears the scent of the fleet it fools: drawn in that fleet's trail color. */
  forger: string;
  ore: string;
  trail: string;
  danger: string;
  ink: string;
  mute: string;
  line: string;
  lead: string;
  radio: string;
  bg: string;
  /** Fleets after the first (B, C...): the outline on their agents, their base, trails and radio rings. */
  fleetB: string;
  /** A colony that evolves: its hauler types, light to heavy. */
  types: string[];
  /** Camouflage: pale sand and dark ground, and the coats that match them. */
  sand: string;
  shade: string;
  coatPale: string;
  coatDark: string;
}

/** Read the canvas palette from the CSS custom properties, so the page and the map share one set of tokens. */
export function readPalette(el: Element): Palette {
  const css = getComputedStyle(el);
  const v = (n: string) => css.getPropertyValue(n).trim();
  return {
    ground: v('--ground'), fog: v('--fog'), rock: v('--rock'), rubble: v('--rubble'), scout: v('--scout'), hauler: v('--hauler'), beacon: v('--beacon'), digger: v('--digger'), guard: v('--guard'), forger: v('--trail'),
    ore: v('--ore'), trail: v('--trail'), danger: v('--danger'), ink: v('--ink'), mute: v('--mute'), line: v('--line'),
    lead: v('--lead'), radio: v('--radio'), bg: v('--bg'), fleetB: v('--fleet-b'),
    types: [0, 1, 2, 3].map((k) => v(`--type-${k}`)),
    sand: v('--sand'), shade: v('--shade'), coatPale: v('--coat-pale'), coatDark: v('--coat-dark'),
  };
}

/** How each agent type is drawn. New agent types add a shape here. */
const SHAPES: Record<Role, 'triangle' | 'circle' | 'diamond' | 'square' | 'shield' | 'hook'> = {
  scout: 'triangle',
  hauler: 'circle',
  beacon: 'diamond',
  digger: 'square',
  guard: 'shield',
  forger: 'hook',
};

const TAU = Math.PI * 2;
/** Below this many pixels per cell, agents become plain dots and small labels are dropped. */
const DETAIL_CELL = 7;
/** Below this many pixels per cell, a forged trail's tell is a red speck at each cell's center, not a stripe across it. */
const STRIPE_CELL = 16;

/**
 * Fog, rock and open ground as a one-pixel-per-cell image, rebuilt only when the map
 * changes (new ground seen, or rock moves) and scaled up when drawn.
 */
export class TerrainLayer {
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private sim: Sim | null = null;
  private key = '';

  get image(): HTMLCanvasElement {
    return this.canvas;
  }

  /** `seen` is the fog mask to draw (every fleet's sightings, or one fleet's), `seenKey` changes whenever it does. */
  update(s: Sim, P: Palette, seen: Uint8Array = s.shown, seenKey = String(s.shownCount)) {
    const key = `${seenKey}:${s.terrainV}:${P.fog}${P.rock}${P.ground}${P.rubble}${P.sand}${P.shade}`;
    if (s === this.sim && key === this.key) return;
    this.sim = s;
    this.key = key;
    const { w, h, size } = s.grid;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const img = this.ctx.createImageData(w, h);
    const fog = rgb(P.fog);
    const rock = rgb(P.rock);
    const ground = rgb(P.ground);
    const rubble = rgb(P.rubble);
    // Camouflage: open ground is pale sand or dark ground.
    const sand = rgb(P.sand);
    const dark = rgb(P.shade);
    const open = (i: number) => (s.shade ? (s.shade[i] ? dark : sand) : ground);
    for (let i = 0; i < size; i++) {
      // Rubble that has been dug into is redrawn by the main view, shrunk to what is left of it.
      const c = !seen[i] ? fog : s.rock[i] === 2 ? rubble : s.rock[i] ? rock : open(i);
      const o = i * 4;
      img.data[o] = c[0];
      img.data[o + 1] = c[1];
      img.data[o + 2] = c[2];
      img.data[o + 3] = 255;
    }
    this.ctx.putImageData(img, 0, 0);
  }
}

const rgbCache = new Map<string, [number, number, number]>();
/** Parse a CSS hex color into RGB. Tokens are hex; anything else falls back to mid grey. */
function rgb(hex: string): [number, number, number] {
  const hit = rgbCache.get(hex);
  if (hit) return hit;
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  const n = m ? parseInt(m[1], 16) : 0x808080;
  const out: [number, number, number] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  rgbCache.set(hex, out);
  return out;
}

/** A hauler's own color: its type's, on a colony that evolves, else the hauler color (or the lead color, heading out on news). */
const haulerColor = (a: Agent, P: Palette) => (a.gene !== null ? P.types[a.gene] : a.lead && !a.carry ? P.lead : P.hauler);
const agentColor = (a: Agent, P: Palette) => (a.carry ? P.ore : a.role !== 'hauler' ? P[a.role] : haulerColor(a, P));

/**
 * Draw one frame. Also eases each agent's render position toward its cell. `viewFleet` shows the map
 * as one fleet has seen it (a rival's too); null shows what anyone has seen.
 */
export function drawMap(
  cx: CanvasRenderingContext2D,
  s: Sim,
  view: View,
  selectedId: number | null,
  P: Palette,
  terrain: TerrainLayer,
  viewFleet: number | null = null,
) {
  const { w: gw, h: gh } = s.grid;
  const rival = rivalFleet(s);
  const rivalView = viewFleet != null && s.fleets[viewFleet].opponent;
  const seen = viewFleet == null ? s.shown : s.fleets[viewFleet].seen;
  const seenKey = viewFleet == null ? `all:${s.shownCount}` : `${viewFleet}:${s.fleets[viewFleet].seenCount}`;
  const lettered = played(s).length > 1;
  // The player's fleet in its own colors, other fleets it sets in fleet B's, and a rival in red.
  const hue = (fleet: number, own: string) => (s.fleets[fleet].opponent ? P.danger : fleet ? P.fleetB : own);
  const c = view.cell;
  const detailed = c >= DETAIL_CELL;

  cx.fillStyle = P.bg;
  cx.fillRect(0, 0, view.width, view.height);

  cx.save();
  cx.translate(-view.x * c, -view.y * c);

  // Terrain from the cached layer.
  terrain.update(s, P, seen, seenKey);
  cx.imageSmoothingEnabled = false;
  cx.drawImage(terrain.image, 0, 0, gw * c, gh * c);

  // Only the cells on screen need scent and grid ticks.
  const x0 = Math.max(0, Math.floor(view.x));
  const y0 = Math.max(0, Math.floor(view.y));
  const x1 = Math.min(gw, Math.ceil(view.x + view.width / c));
  const y1 = Math.min(gh, Math.ceil(view.y + view.height / c));

  // Each fleet's scent, in its own color: a rival's in red.
  const inset = detailed ? 1 : 0;
  // Where forgers work (Lure), forged scent is the fleet's own color, as its haulers smell it, with a red tell
  // only the observer sees: a diagonal stripe across the cell, or zoomed out a red speck at its center.
  for (const f of s.fleets) {
    if (viewFleet != null && f.id !== viewFleet) continue;
    const forged = f.forged;
    cx.fillStyle = hue(f.id, P.trail);
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = y * gw + x;
        const p = forged ? f.ph[i] + forged[i] : f.ph[i];
        if (p > 0.05 && seen[i] && !s.rock[i]) {
          cx.globalAlpha = Math.min(0.75, 0.12 + p / 4);
          cx.fillRect(x * c + inset, y * c + inset, c - inset * 2, c - inset * 2);
        }
      }
    if (!forged) continue;
    cx.strokeStyle = P.danger;
    cx.fillStyle = P.danger;
    cx.lineWidth = Math.max(1, c * 0.18);
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = y * gw + x;
        const v = forged[i];
        if (v <= 0.05 || !seen[i] || s.rock[i]) continue;
        cx.globalAlpha = Math.min(1, 0.6 + v / 4);
        if (c >= STRIPE_CELL) {
          cx.beginPath();
          cx.moveTo(x * c + inset + 1, (y + 1) * c - inset - 1);
          cx.lineTo((x + 1) * c - inset - 1, y * c + inset + 1);
          cx.stroke();
        } else {
          const k = Math.max(1, c * 0.4);
          cx.fillRect((x + 0.5) * c - k / 2, (y + 0.5) * c - k / 2, k, k);
        }
      }
    cx.fillStyle = hue(f.id, P.trail);
  }
  cx.globalAlpha = 1;

  // Ground worn by haulers' feet: a faint lightening, so the path diggers keep off is visible.
  if (s.hasRubble) {
    cx.fillStyle = P.line;
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const w = s.wear[y * gw + x];
        if (w < 0.5 || s.rock[y * gw + x]) continue;
        cx.globalAlpha = Math.min(0.7, w / 12);
        cx.fillRect(x * c, y * c, c, c);
      }
    cx.globalAlpha = 1;
  }

  // Rubble cells holding less than a full cell: open ground with a block sized to what is there, so
  // a wall being worked, and the small piles diggers leave, read at a glance.
  if (s.hasRubble) {
    const gap = detailed ? 1 : 0;
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = y * gw + x;
        const left = s.rubble[i];
        if (s.rock[i] !== 2 || left >= DIG.cellCap || !seen[i]) continue;
        cx.fillStyle = P.ground;
        cx.fillRect(x * c, y * c, c, c);
        const k = Math.max(0.25, Math.sqrt(left / DIG.cellCap)) * (c - gap * 2);
        cx.fillStyle = P.rubble;
        cx.fillRect(x * c + (c - k) / 2, y * c + (c - k) / 2, k, k);
      }
  }

  // Survey grid ticks every 4 cells.
  if (detailed) {
    cx.fillStyle = P.line;
    for (let y = y0 - (y0 % 4); y < y1; y += 4)
      for (let x = x0 - (x0 % 4); x < x1; x += 4) cx.fillRect(x * c - 0.5, y * c - 0.5, 1, 1);
  }

  // Bases: one per fleet, lettered when there is more than one.
  cx.textAlign = 'center';
  for (const f of s.fleets) {
    const b = f.base;
    if (f.opponent || ((f.id || viewFleet != null) && !seen[s.grid.idx(b.x, b.y)])) continue;
    cx.strokeStyle = hue(f.id, P.ink);
    cx.lineWidth = 1.5;
    cx.strokeRect((b.x - 1) * c + 0.5, (b.y - 1) * c + 0.5, c * 3 - 1, c * 3 - 1);
    if (c >= 10) {
      cx.fillStyle = hue(f.id, P.ink);
      cx.font = `500 ${Math.max(8, c * 0.42)}px "IBM Plex Mono", monospace`;
      cx.fillText(lettered ? `BASE ${fleetLetter(f.id)}` : 'BASE', (b.x + 0.5) * c, (b.y + 0.5) * c + c * 0.15);
    }
  }

  // The rival fleet's base (Contested Ground), once the fleet in view has seen it.
  const rb = rival?.base;
  if (rb && seen[s.grid.idx(rb.x, rb.y)]) {
    cx.strokeStyle = P.danger;
    cx.lineWidth = 1.5;
    cx.setLineDash([4, 3]);
    cx.strokeRect((rb.x - 1) * c + 0.5, (rb.y - 1) * c + 0.5, c * 3 - 1, c * 3 - 1);
    cx.setLineDash([]);
    if (c >= 10) {
      cx.fillStyle = P.danger;
      cx.font = `500 ${Math.max(8, c * 0.42)}px "IBM Plex Mono", monospace`;
      cx.fillText('RIVAL', (rb.x + 0.5) * c, (rb.y + 0.5) * c + c * 0.15);
    }
  }

  // The board's live link (Common Picture): how far from base an agent can reach the board.
  for (const f of s.fleets) {
    if (!s.level.board || f.cfg.board !== 'live' || (viewFleet != null && f.id !== viewFleet)) continue;
    cx.strokeStyle = hue(f.id, P.radio);
    cx.globalAlpha = 0.4;
    cx.lineWidth = 1;
    cx.setLineDash([4, 4]);
    cx.beginPath();
    cx.arc((f.base.x + 0.5) * c, (f.base.y + 0.5) * c, s.level.board.reach * c, 0, TAU);
    cx.stroke();
    cx.setLineDash([]);
    cx.globalAlpha = 1;
  }

  // Deposits anyone has seen (or the fleet in view has).
  for (const d of s.deposits) {
    const shown =
      viewFleet == null ? d.seen || d.rivalSeen : rivalView ? d.rivalSeen : d.seen && !!seen[s.grid.idx(d.x, d.y)];
    if (!shown) continue;
    const px = (d.x + 0.5) * c;
    const py = (d.y + 0.5) * c;
    // Ore on the ground (knocked loose by a guard, or set down by a worker to dig): just the ore lying there, no ring or label, gone once picked up.
    if (d.dropped) {
      if (d.amt <= 0) continue;
      const dot = Math.max(2, c * 0.34);
      cx.fillStyle = P.ore;
      for (let k = 0; k < Math.min(d.amt, d.dots.length); k++) cx.fillRect(px + d.dots[k][0] * c - dot / 2, py + d.dots[k][1] * c - dot / 2, dot, dot);
      continue;
    }
    cx.strokeStyle = P.ore;
    cx.globalAlpha = d.amt > 0 ? 0.35 : 0.15;
    cx.setLineDash([3, 4]);
    cx.lineWidth = 1;
    cx.beginPath();
    cx.arc(px, py, (d.r + 0.9) * c, 0, TAU);
    cx.stroke();
    cx.setLineDash([]);
    cx.globalAlpha = 1;
    const n = Math.ceil((d.amt / d.amt0) * d.dots.length);
    const dot = Math.max(1.5, c * 0.28);
    cx.fillStyle = P.ore;
    for (let k = 0; k < n; k++) {
      const [ox, oy] = d.dots[k];
      cx.fillRect(px + ox * c - dot / 2, py + oy * c - dot / 2, dot, dot);
    }
    if (detailed) {
      cx.fillStyle = d.amt > 0 ? P.ink : P.mute;
      cx.font = `500 ${Math.max(9, c * 0.46)}px "IBM Plex Mono", monospace`;
      cx.fillText(d.amt > 0 ? String(d.amt) : 'empty', px, py - (d.r + 1.1) * c);
    }
  }

  // Radio broadcasts that reached someone new: a ring out to how far the sender's radio carries, fading.
  // A crowd talks all at once: one ring stands for every broadcast within half its reach, so a crowd's chatter reads as one ring rather than a tangle.
  for (const f of s.fleets) {
    const drawn: { x: number; y: number }[] = [];
    for (const p of viewFleet != null && f.id !== viewFleet ? [] : [...f.pings].reverse()) {
    if (drawn.some((q) => (q.x - p.x) ** 2 + (q.y - p.y) ** 2 < (p.r / 2) ** 2)) continue;
    drawn.push(p);
    const age = (s.tick - p.t) / PING_TICKS;
    cx.strokeStyle = hue(f.id, P.radio);
    cx.globalAlpha = 0.55 * (1 - age);
    cx.lineWidth = 1.5;
    cx.beginPath();
    cx.arc((p.x + 0.5) * c, (p.y + 0.5) * c, p.r * c * (0.35 + 0.65 * age), 0, TAU);
    cx.stroke();
    }
  }
  cx.globalAlpha = 1;

  // The beacon network: a line between a fleet's beacons close enough to hear each other.
  const posts = s.agents.filter((a) => a.state === 'planted');
  if (posts.length) {
    cx.strokeStyle = P.beacon;
    cx.lineWidth = 1;
    cx.globalAlpha = player(s).cfg.comm === 'radio' ? 0.45 : 0.15;
    cx.setLineDash([2, 3]);
    cx.beginPath();
    for (let i = 0; i < posts.length; i++)
      for (let j = i + 1; j < posts.length; j++) {
        const [a, b] = [posts[i], posts[j]];
        if (a.fleet !== b.fleet || (a.x - b.x) ** 2 + (a.y - b.y) ** 2 > reach(s, a) ** 2) continue;
        cx.moveTo((a.x + 0.5) * c, (a.y + 0.5) * c);
        cx.lineTo((b.x + 0.5) * c, (b.y + 0.5) * c);
      }
    cx.stroke();
    cx.setLineDash([]);
    cx.globalAlpha = 1;
  }

  // Agents. Another fleet's show where the fleet in view has seen, ringed in their fleet's color. A
  // rival's are drawn after, in red.
  for (const a of s.agents) {
    a.rx += (a.x - a.rx) * 0.3;
    a.ry += (a.y - a.ry) * 0.3;
    if (s.fleets[a.fleet].opponent) continue;
    if (viewFleet != null && a.fleet !== viewFleet && !seen[s.grid.idx(a.x, a.y)]) continue;
    const px = (a.rx + 0.5) * c;
    const py = (a.ry + 0.5) * c;
    if (!detailed) {
      // Zoomed out: one dot per agent, colored by what it is doing (another fleet's, by its fleet).
      const r = Math.max(2.5, c * 0.8);
      // Camouflage: a coated hauler is a square of its coat, its doing at the center, drawn faint while it matches the ground,
      // but solid and edged in red while a guard hunting its coat has it in sight.
      if (a.coat !== null) {
        const blown = coverBlown(s, a);
        if (blown) {
          cx.fillStyle = P.danger;
          cx.fillRect(px - r / 2 - 2, py - r / 2 - 2, r + 4, r + 4);
        }
        cx.globalAlpha = hidden(s, a) && !blown ? 0.4 : 1;
        cx.fillStyle = a.coat ? P.coatDark : P.coatPale;
        cx.fillRect(px - r / 2 - 1, py - r / 2 - 1, r + 2, r + 2);
        cx.fillStyle = a.blocked >= 8 ? P.danger : agentColor(a, P);
        cx.fillRect(px - r / 4, py - r / 4, r / 2, r / 2);
        cx.globalAlpha = 1;
        continue;
      }
      cx.fillStyle = a.blocked >= 8 ? P.danger : a.fleet ? P.fleetB : agentColor(a, P);
      cx.fillRect(px - r / 2, py - r / 2, r, r);
      // Led astray by a false trail: the false trail's red speck, at the agent's center.
      if (misled(a)) {
        cx.fillStyle = P.danger;
        cx.fillRect(px - r / 4, py - r / 4, r / 2, r / 2);
      }
      continue;
    }
    if (a.fleet) {
      cx.strokeStyle = P.fleetB;
      cx.lineWidth = 1.5;
      cx.beginPath();
      cx.arc(px, py, c * 0.55, 0, TAU);
      cx.stroke();
    }
    if (a.blocked >= 8) {
      cx.strokeStyle = P.danger;
      cx.lineWidth = 2;
      cx.beginPath();
      cx.arc(px, py, c * 0.62, 0, TAU);
      cx.stroke();
    }
    if (SHAPES[a.role] === 'triangle') {
      const [dx, dy] = DIRS[a.heading];
      cx.save();
      cx.translate(px, py);
      cx.rotate(Math.atan2(dy, dx));
      cx.fillStyle = P[a.role];
      cx.beginPath();
      cx.moveTo(c * 0.5, 0);
      cx.lineTo(-c * 0.38, c * 0.36);
      cx.lineTo(-c * 0.38, -c * 0.36);
      cx.closePath();
      cx.fill();
      cx.restore();
    } else if (SHAPES[a.role] === 'diamond') {
      const k = c * 0.42;
      cx.fillStyle = P[a.role];
      cx.beginPath();
      cx.moveTo(px, py - k);
      cx.lineTo(px + k, py);
      cx.lineTo(px, py + k);
      cx.lineTo(px - k, py);
      cx.closePath();
      cx.fill();
      if (a.state === 'planted') {
        // A beacon gets a mast ring, so the network's posts read at a glance.
        cx.strokeStyle = P[a.role];
        cx.lineWidth = 1;
        cx.beginPath();
        cx.arc(px, py, c * 0.7, 0, TAU);
        cx.stroke();
      }
    } else if (SHAPES[a.role] === 'shield') {
      // Your guard: a filled shield in its own color, the rival's shape but never its red.
      const k = c * 0.46;
      cx.fillStyle = P.guard;
      cx.beginPath();
      cx.moveTo(px - k, py - k);
      cx.lineTo(px + k, py - k);
      cx.lineTo(px + k, py + k * 0.15);
      cx.lineTo(px, py + k * 1.1);
      cx.lineTo(px - k, py + k * 0.15);
      cx.closePath();
      cx.fill();
    } else if (SHAPES[a.role] === 'square') {
      const k = c * 0.62;
      cx.fillStyle = P[a.role];
      cx.fillRect(px - k / 2, py - k / 2, k, k);
      if (a.load) {
        // Carrying rubble: a rubble-colored core.
        cx.fillStyle = P.rubble;
        cx.fillRect(px - k / 4, py - k / 4, k / 2, k / 2);
      }
    } else {
      // A colony that evolves draws each hauler its type's color and size: light ones small, heavy ones large.
      cx.fillStyle = a.role === 'hauler' ? haulerColor(a, P) : P[a.role];
      const rad = c * (a.role === 'hauler' && a.gene !== null ? 0.26 + 0.05 * a.gene : 0.34);
      // Camouflage: a coated hauler wears its coat as a ring around it, and is drawn faint while it matches the ground,
      // hidden from every guard not hunting its coat. While one that is has it in sight, its cover is blown: drawn solid,
      // in a dashed red ring. Only the observer sees the difference.
      const blown = a.coat !== null && coverBlown(s, a);
      const hid = a.coat !== null && !blown && hidden(s, a);
      if (hid) cx.globalAlpha = 0.4;
      if (a.coat !== null) {
        const fill = cx.fillStyle;
        cx.fillStyle = a.coat ? P.coatDark : P.coatPale;
        cx.beginPath();
        cx.arc(px, py, c * 0.5, 0, TAU);
        cx.fill();
        cx.fillStyle = fill;
      }
      if (blown) {
        cx.strokeStyle = P.danger;
        cx.lineWidth = Math.max(1.2, c * 0.11);
        cx.setLineDash([c * 0.24, c * 0.16]);
        cx.beginPath();
        cx.arc(px, py, c * 0.6, 0, TAU);
        cx.stroke();
        cx.setLineDash([]);
      }
      cx.beginPath();
      cx.arc(px, py, a.coat !== null ? rad * 0.8 : rad, 0, TAU);
      cx.fill();
      if (a.carry) {
        cx.fillStyle = P.ore;
        cx.fillRect(px - c * 0.2, py - c * 0.2, c * 0.4, c * 0.4);
      }
      cx.globalAlpha = 1;
      if (misled(a)) {
        // Led astray by a false trail, on it or searching after its dead end: the false trail's red stripe, across
        // the hauler, and a red outline, until it next has ore in mind. Only the observer sees it; the hauler does not know.
        const k = rad * 1.25;
        cx.strokeStyle = P.danger;
        cx.lineWidth = Math.max(1.5, c * 0.16);
        cx.beginPath();
        cx.moveTo(px - k * 0.8, py + k * 0.8);
        cx.lineTo(px + k * 0.8, py - k * 0.8);
        cx.stroke();
        cx.lineWidth = Math.max(1, c * 0.08);
        cx.beginPath();
        cx.arc(px, py, rad + cx.lineWidth, 0, TAU);
        cx.stroke();
      }
    }
  }

  // Camouflage: each line runs from a guard to a hauler of yours it saw this moment; a guard hunting a coat wears a ring
  // of it, which runs down, clockwise from the top, as the guard forgets and fills again at each catch. For the observer only.
  if (s.level.camo && detailed) {
    cx.strokeStyle = P.danger;
    for (const g of s.agents) {
      if (g.role !== 'guard' || !s.fleets[g.fleet].opponent || !seen[s.grid.idx(g.x, g.y)]) continue;
      const gx = (g.rx + 0.5) * c;
      const gy = (g.ry + 0.5) * c;
      cx.globalAlpha = 0.55;
      cx.lineWidth = 1;
      for (const [id, rep] of g.mind.intruders) {
        if (rep.hop || s.tick - rep.t > 2 || s.byId.get(id)?.fleet !== 0) continue;
        cx.beginPath();
        cx.moveTo(gx, gy);
        cx.lineTo((rep.x + 0.5) * c, (rep.y + 0.5) * c);
        cx.stroke();
      }
      cx.globalAlpha = 1;
      const hunted = huntedCoat(s, g);
      if (hunted !== null) {
        const left = Math.min(1, (g.image!.until - s.tick) / (s.level.camo.image * TPS));
        const ring = (color: string, width: number) => {
          cx.strokeStyle = color;
          cx.lineWidth = width;
          cx.beginPath();
          cx.arc(gx, gy, c * 0.8, -Math.PI / 2 + TAU * (1 - left), -Math.PI / 2 + TAU);
          cx.stroke();
        };
        // Edged in ink, or a dark coat's ring would be lost on dark ground.
        const width = Math.max(2, c * 0.2);
        ring(P.ink, width + 2);
        ring(hunted ? P.coatDark : P.coatPale, width);
        cx.strokeStyle = P.danger;
      }
    }
  }

  // A rival's agents, where the fleet in view has seen the ground: haulers as hollow rings (a core
  // while loaded), scouts as hollow triangles, guards as outlined shields, forgers as hooks.
  for (const a of s.agents) {
    if (!s.fleets[a.fleet].opponent || !seen[s.grid.idx(a.x, a.y)]) continue;
    const px = (a.rx + 0.5) * c;
    const py = (a.ry + 0.5) * c;
    cx.fillStyle = P.danger;
    cx.strokeStyle = P.danger;
    // A forger wears the scent of the fleet it fools: that fleet's trail color, inside red.
    const mimic = a.role === 'forger' ? hue(a.forge?.victim ?? 0, P.trail) : null;
    if (!detailed) {
      const r = Math.max(2.5, c * 0.8);
      cx.fillRect(px - r / 2, py - r / 2, r, r);
      if (mimic) {
        cx.fillStyle = mimic;
        cx.fillRect(px - r / 4, py - r / 4, r / 2, r / 2);
      }
      continue;
    }
    if (mimic) {
      // A fish hook: shank, bend and barb, a thick red line with the fooled fleet's trail color down its middle.
      const k = c * 0.55;
      const hook = () => {
        cx.beginPath();
        cx.moveTo(px + k * 0.35, py - k);
        cx.lineTo(px + k * 0.35, py + k * 0.25);
        cx.arc(px - k * 0.15, py + k * 0.25, k * 0.5, 0, Math.PI * 0.95);
        cx.lineTo(px - k * 0.45, py - k * 0.05);
        cx.lineCap = 'round';
        cx.lineJoin = 'round';
        cx.stroke();
      };
      cx.strokeStyle = P.danger;
      cx.lineWidth = Math.max(3, c * 0.34);
      hook();
      cx.strokeStyle = mimic;
      cx.lineWidth = Math.max(1.2, c * 0.14);
      hook();
      cx.lineCap = 'butt';
      cx.lineJoin = 'miter';
    } else if (a.role === 'guard') {
      // A shield, outlined, so it stands out against the rival's scent.
      const k = c * 0.46;
      cx.beginPath();
      cx.moveTo(px - k, py - k);
      cx.lineTo(px + k, py - k);
      cx.lineTo(px + k, py + k * 0.15);
      cx.lineTo(px, py + k * 1.1);
      cx.lineTo(px - k, py + k * 0.15);
      cx.closePath();
      cx.fill();
      cx.strokeStyle = P.ink;
      cx.lineWidth = 1.5;
      cx.stroke();
    } else if (a.role === 'scout') {
      const [dx, dy] = DIRS[a.heading];
      cx.save();
      cx.translate(px, py);
      cx.rotate(Math.atan2(dy, dx));
      cx.lineWidth = 1.5;
      cx.beginPath();
      cx.moveTo(c * 0.5, 0);
      cx.lineTo(-c * 0.38, c * 0.36);
      cx.lineTo(-c * 0.38, -c * 0.36);
      cx.closePath();
      cx.stroke();
      cx.restore();
    } else {
      cx.lineWidth = 2;
      cx.beginPath();
      cx.arc(px, py, c * 0.3, 0, TAU);
      cx.stroke();
      if (a.carry) {
        cx.fillStyle = P.ore;
        cx.fillRect(px - c * 0.15, py - c * 0.15, c * 0.3, c * 0.3);
      }
    }
  }

  // Selected agent: ring, vision radius and a line to its target.
  const sel = selectedId != null ? s.byId.get(selectedId) : undefined;
  if (sel) {
    const px = (sel.rx + 0.5) * c;
    const py = (sel.ry + 0.5) * c;
    cx.strokeStyle = P.ink;
    cx.lineWidth = 1.5;
    cx.beginPath();
    cx.arc(px, py, Math.max(c * 0.7, 6), 0, TAU);
    cx.stroke();
    cx.globalAlpha = 0.5;
    cx.setLineDash([4, 4]);
    cx.beginPath();
    cx.arc(px, py, vision(sel) * c, 0, TAU);
    cx.stroke();
    if (cfgOf(s, sel).comm === 'radio') {
      cx.strokeStyle = P.radio;
      cx.setLineDash([2, 6]);
      cx.beginPath();
      cx.arc(px, py, reach(s, sel) * c, 0, TAU);
      cx.stroke();
      cx.strokeStyle = P.ink;
    }
    cx.setLineDash([]);
    if (sel.target) {
      cx.beginPath();
      cx.moveTo(px, py);
      cx.lineTo((sel.target.x + 0.5) * c, (sel.target.y + 0.5) * c);
      cx.stroke();
    }
    cx.globalAlpha = 1;
  }
  cx.restore();

  // Minimap, once the view no longer shows the whole map.
  if (view.zoom > 1.02) drawMinimap(cx, s, view, P, terrain, viewFleet, seen);

  // Storm clock along the bottom edge.
  const frac = 1 - s.tick / s.limit;
  cx.fillStyle = frac < 0.2 ? P.danger : P.line;
  cx.fillRect(0, view.height - 3, view.width * frac, 3);
}

function drawMinimap(cx: CanvasRenderingContext2D, s: Sim, view: View, P: Palette, terrain: TerrainLayer, viewFleet: number | null, seen: Uint8Array) {
  const m = minimapRect(view, s.grid);
  const k = m.w / s.grid.w;
  cx.fillStyle = P.bg;
  cx.fillRect(m.x - 2, m.y - 2, m.w + 4, m.h + 4);
  cx.imageSmoothingEnabled = false;
  cx.drawImage(terrain.image, m.x, m.y, m.w, m.h);
  for (const d of s.deposits) {
    const shown = viewFleet == null ? d.seen || d.rivalSeen : !!seen[s.grid.idx(d.x, d.y)];
    if (!shown || d.amt <= 0) continue;
    cx.fillStyle = P.ore;
    cx.fillRect(m.x + d.x * k - 1.5, m.y + d.y * k - 1.5, 3, 3);
  }
  for (const a of s.agents) {
    const rival = s.fleets[a.fleet].opponent;
    if ((rival || (viewFleet != null && a.fleet !== viewFleet)) && !seen[s.grid.idx(a.x, a.y)]) continue;
    cx.fillStyle = rival ? P.danger : a.fleet ? P.fleetB : agentColor(a, P);
    cx.fillRect(m.x + a.x * k - 0.75, m.y + a.y * k - 0.75, 1.5, 1.5);
  }
  // The part of the map the main view shows.
  cx.strokeStyle = P.ink;
  cx.lineWidth = 1;
  cx.strokeRect(
    m.x + view.x * k + 0.5,
    m.y + view.y * k + 0.5,
    (view.width / view.cell) * k - 1,
    (view.height / view.cell) * k - 1,
  );
  cx.strokeStyle = P.line;
  cx.strokeRect(m.x - 1.5, m.y - 1.5, m.w + 3, m.h + 3);
}

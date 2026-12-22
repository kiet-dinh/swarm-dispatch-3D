import { DIRS, Grid, RADIO_COST, TPS, UNREACHED, dirIndex, mulberry32, visionOffsets } from './grid';
import { LEVELS } from './levels';
import { cycles } from './cycles';
import { BASIC_ROLES, FILLER, ROLES, ROLE_LIST } from './roles';
import type {
  Point,
  Activity, Agent, Config, DigActivity, Deposit, DepositSpec, DepositTrace, Field, Fleet, FleetSpec, IntruderReport, Level, LogKind, MapBuilder, Mind, MomentKind, Report, Rockfall, Role, Settings, Sim,
} from './types';

/** The run report samples ore delivered every this many ticks. */
export const TRACE_EVERY = 10;

/** Agents repeat their radio news every this many ticks. */
export const RADIO_REPEAT = 10;
/** How long a broadcast ring stays on the map, in ticks. */
export const PING_TICKS = 8;
/** A route is replanned at most this often while the map keeps changing, unless it leads nowhere. */
const REPLAN_TICKS = 15;
/** Scent this strong at a find means someone walked it home recently, so a scout leaves it be. */
const FRESH_TRAIL = 1.5;
/** A scout does not walk the same find home twice within this many ticks. */
const REWALK_TICKS = 300;

/** Map the 0..100 trail-memory slider to a per-tick scent multiplier (half-life about 4.6 s to 139 s). */
export const decayOf = (memory: number) => 0.985 + (memory / 100) * 0.0145;

export const vision = (a: Agent) => ROLES[a.role].vision;
/** Fleet slots radio takes on a mission. */
export const radioCost = (level: Level) => level.radioCost ?? RADIO_COST;
/** Fleet slots the board's live link takes, on missions with a board. */
export const linkCost = (s: Sim, f: Fleet = s.fleets[0]) => (s.level.board && f.cfg.board === 'live' ? s.level.board.cost : 0);
/** Budget slots left for agents once radio and any live link are paid for. */
export const fleetSize = (s: Sim, f: Fleet = s.fleets[0]) => f.budget - (f.cfg.comm === 'radio' ? radioCost(s.level) : 0) - linkCost(s, f);
/** The player's fleet: the one the controls, the HUD and the report are about. */
export const player = (s: Sim): Fleet => s.fleets[0];
/** The fleets the player sets: every fleet but a rival the player does not control. */
export const played = (s: Sim): Fleet[] => s.fleets.filter((f) => !f.opponent);
/** The rival fleet the player does not set (Contested Ground), or null. */
export const rivalFleet = (s: Sim): Fleet | null => s.fleets.find((f) => f.opponent) ?? null;
/** Whether a mission fields a rival fleet the player does not set. */
export const hasRival = (level: Level) => !!level.fleets?.some((f) => f.opponent);
/** A rival that mines the same field (Contested Ground), not one that only forges trails (Lure). */
export const minesWithRival = (level: Level) => hasRival(level) && !level.lure;
/** A guard of a pushy or hostile fleet: the only agent that pushes past, and outranks, other fleets' agents. */
const pushy = (s: Sim, a: Agent) => a.role === 'guard' && s.fleets[a.fleet].cfg.aggression !== 'passive';
/** The fleet an agent belongs to. */
export const fleetOf = (s: Sim, a: Agent): Fleet => s.fleets[a.fleet];
/** The rules an agent follows: its own fleet's. */
export const cfgOf = (s: Sim, a: Agent): Config => s.fleets[a.fleet].cfg;
/** A roll of an agent's own fleet's dice. */
const roll = (s: Sim, a: Agent) => s.fleets[a.fleet].rand();
/** Workers that switch task keep one label, W for worker, whichever task they are on. */
export const agentLabel = (a: Agent) => (a.fleet ? `${fleetLetter(a.fleet)}·` : '') + (a.worker ? 'W' : ROLES[a.role].letter) + a.n;
/** Fleets are lettered A, B, C... */
export const fleetLetter = (k: number) => String.fromCharCode(65 + k);
/** The other fleets' opening rules in a run, so a replay that changes the player's rules keeps theirs. */
export const otherFleets = (s: Sim): Config[] => s.fleets.slice(1).map((f) => withDefaults(s.level, f.startCfg));

/**
 * What a replay needs of a run, as plain data: the mission, each fleet's opening rules and the seed. A replay
 * built from it plays exactly as one built from the run, and it can be posted to a worker, which looks the
 * mission up by its id (a Level holds functions, so it cannot be posted itself).
 */
export interface RunBase {
  levelId: string;
  /** The player's fleet's opening rules. */
  start: Settings;
  /** Every other fleet's, as otherFleets gives them. */
  others: Config[];
  seed: number;
}
export const runBaseOf = (s: Sim): RunBase => ({ levelId: s.level.id, start: player(s).startCfg, others: otherFleets(s), seed: s.seed });
/** The mission a RunBase names. */
export function levelOf(b: RunBase): Level {
  const level = LEVELS.find((l) => l.id === b.levelId);
  if (!level) throw new Error(`No mission "${b.levelId}"`);
  return level;
}
/** A run from a RunBase, on the player's opening rules with `patch` laid over them, played to the end. */
export function runFrom(b: RunBase, patch: Partial<Settings>, seed = b.seed): Sim {
  const level = levelOf(b);
  const c = b.start;
  return runToEnd(createSim(level, [withDefaults(level, { ...c, ...patch, crew: { ...c.crew, ...patch.crew } }), ...b.others], seed));
}
/** The settings fleet k of a mission starts on: the mission's defaults, laid over by that fleet's own. */
export function fleetDefaults(level: Level, k: number): Settings {
  const d = level.defaults;
  const spec = k > 0 ? level.fleets?.[k - 1] : undefined;
  if (spec?.opponent) return follow(level, spec, d);
  const own = spec?.defaults;
  return { ...d, ...own, crew: { ...d.crew, ...own?.crew } };
}

/**
 * A rival the player does not set plays by the player's rules (how its agents share news, right of way,
 * curiosity and the rest) with the player's crew, apart from what its spec sets as its own (on Contested
 * Ground, its guards and that it always works alongside the player's haulers). Its aggression is the
 * stance the player picks, a setting of the world.
 */
function follow<T extends Settings>(level: Level, spec: FleetSpec, c: T): T {
  const own = spec.defaults ?? {};
  // Where forgers work, how many the rival fields is a setting of the world the player sets (Config.forgers).
  const forger = level.lure && c.forgers !== undefined ? { forger: c.forgers } : {};
  return { ...c, ...own, crew: { ...c.crew, ...own.crew, ...forger }, aggression: { ...c, ...level.fixed }.rival };
}
/** Agent types this mission lets the player field. */
export const rolesOf = (level: Level) => level.roles ?? BASIC_ROLES;
/** Loaded haulers outrank empty haulers, which outrank scouts and beacons. */
const rank = (a: Agent) => (a.carry ? 2 : 0) + ROLES[a.role].rank;
/** A pushy or hostile fleet's agents give way to none of another fleet's. */
const PUSHY_RANK = 99;
const planted = (a: Agent) => a.role === 'beacon' && a.state === 'planted';

/**
 * How many agents of each type the budget pays for. Non-filler types are clamped so at least
 * one filler (hauler) always fits; the filler takes whatever budget is left.
 */
export function fleetPlan(s: Sim, f: Fleet = s.fleets[0]): Record<Role, number> {
  const allowed = f.roles;
  // A fleet that fields no haulers at all (Lure's forgers) keeps no slot for one.
  const fills = allowed.includes(FILLER);
  let left = fleetSize(s, f) - (fills ? ROLES[FILLER].cost : 0);
  const plan = {} as Record<Role, number>;
  for (const def of ROLE_LIST) {
    if (def.role === FILLER) continue;
    // Only a pushy or hostile fleet fields guards, and only then do they take slots from its haulers.
    const fields = allowed.includes(def.role) && (def.role !== 'guard' || f.cfg.aggression !== 'passive');
    const want = fields ? Math.max(0, Math.floor(f.cfg.crew[def.role] ?? 0)) : 0;
    // No more than the type's own most (`RoleDef.max`), and, if it costs slots, no more than the budget has left.
    const most = Math.min(want, def.max ?? want);
    const n = def.cost ? Math.min(most, Math.floor(left / def.cost)) : most;
    plan[def.role] = n;
    left -= n * def.cost;
  }
  plan[FILLER] = fills ? 1 + Math.floor(left / ROLES[FILLER].cost) : 0;
  return plan;
}

// ---------------------------------------------------------------- setup

/**
 * A run of a mission. `cfg` is the player's fleet's config, or one per fleet; a fleet given none starts
 * on its defaults (fleetDefaults).
 */
export function createSim(level: Level, cfgIn: Config | Config[], seed: number): Sim {
  const cfgs = Array.isArray(cfgIn) ? cfgIn : [cfgIn];
  const cfg = cfgs[0];
  const rand = mulberry32(seed);
  const grid = Grid.of(level.size ?? 'small');
  const rock = new Uint8Array(grid.size);
  const rubble = new Uint16Array(grid.size);
  const shade = level.camo ? new Uint8Array(grid.size) : null;
  const specs: DepositSpec[] = [];
  const buried: { spec: DepositSpec; units: number }[] = [];
  const fill = (x0: number, y0: number, x1: number, y1: number, v: number) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (grid.inBounds(x, y)) rock[grid.idx(x, y)] = v;
  };
  const g: MapBuilder = {
    w: grid.w,
    h: grid.h,
    base: { x: 5, y: 14 },
    rand,
    setBase(x, y) { g.base = { x, y }; },
    rect(x0, y0, x1, y1) { fill(x0, y0, x1, y1, 1); },
    carve(x0, y0, x1, y1) { fill(x0, y0, x1, y1, 0); },
    blob(cx, cy, r) {
      for (let y = cy - r; y <= cy + r; y++)
        for (let x = cx - r; x <= cx + r; x++)
          if (grid.inBounds(x, y) && (x - cx) ** 2 + (y - cy) ** 2 <= r * r + 1) rock[grid.idx(x, y)] = 1;
    },
    clearBase() { g.carve(g.base.x - 2, g.base.y - 2, g.base.x + 2, g.base.y + 2); },
    dep(x, y, r, amt, opts) { specs.push({ x, y, r, amt, ...opts }); },
    buried(x, y, r, amt, units) { buried.push({ spec: { x, y, r, amt }, units }); },
    rubble(x0, y0, x1, y1, work) {
      fill(x0, y0, x1, y1, 2);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (grid.inBounds(x, y)) rubble[grid.idx(x, y)] = work;
    },
    shade(cx, cy, r) {
      if (!shade) return;
      for (let y = cy - r; y <= cy + r; y++)
        for (let x = cx - r; x <= cx + r; x++)
          if (grid.inBounds(x, y) && (x - cx) ** 2 + (y - cy) ** 2 <= r * r + 1) shade[grid.idx(x, y)] = 1;
    },
    nearDep(x, y, d) { return specs.some((s) => Math.hypot(s.x - x, s.y - y) < d); },
    reach() { return grid.bfs(rock, g.base.x, g.base.y); },
  };
  level.build(g);
  g.clearBase();
  for (const f of level.fleets ?? []) g.carve(f.base[0] - 2, f.base[1] - 2, f.base[0] + 2, f.base[1] + 2);
  for (const d of [...specs, ...(level.events ?? [])]) g.carve(d.x - d.r - 1, d.y - d.r - 1, d.x + d.r + 1, d.y + d.r + 1);
  // Ore under rubble: the ground over it is open ground heaped with rubble, after everything else is carved.
  for (const b of buried) g.rubble(b.spec.x - b.spec.r, b.spec.y - b.spec.r, b.spec.x + b.spec.r, b.spec.y + b.spec.r, b.units);

  // Carving (around the base and deposits) may have cut into rubble: only cells still marked 2 keep it.
  const rubbleCells: number[] = [];
  for (let i = 0; i < grid.size; i++) {
    if (rock[i] !== 2) rubble[i] = 0;
    else if (!rubble[i]) rock[i] = 1;
    else rubbleCells.push(i);
  }

  const fleets: Fleet[] = [
    {
      id: 0,
      name: 'Your fleet',
      base: g.base,
      budget: level.budget,
      roles: rolesOf(level),
      opponent: false,
      cfg: { ...cfg, crew: { ...cfg.crew }, ...level.fixed },
      startCfg: settingsOf({ ...cfg, ...level.fixed }),
      delivered: 0,
      ph: new Float32Array(grid.size),
      forged: level.lure ? new Float32Array(grid.size) : null,
      pings: [],
      picture: level.board ? { rock: new Uint8Array(grid.size), at: new Int32Array(grid.size), known: new Map(), syncs: 0, staleness: 0 } : null,
      seen: new Uint8Array(grid.size),
      seenCount: 0,
      rand,
      counters: Object.fromEntries(ROLE_LIST.map((d) => [d.role, 0])) as Record<Role, number>,
      series: [0],
      announced: new Set(),
      warned: new Map(),
      store: cfg.growth?.start ?? 0,
      hunger: 0,
      born: 0,
      aged: 0,
      starved: 0,
      recent: [],
      oreBy: new Array(GENE.types).fill(0),
      work: [],
      alarm: 0,
      lost: 0,
    },
  ];
  // Fleets besides the player's: their own base, rules and dice.
  (level.fleets ?? []).forEach((spec, j) => {
    const k = j + 1;
    // A rival the player does not set always plays by the player's rules (follow); other fleets by their own.
    const c = spec.opponent ? follow(level, spec, { ...cfg, ...level.fixed }) : (cfgs[k] ?? withDefaults(level, fleetDefaults(level, k)));
    fleets.push({
      id: k,
      name: spec.name,
      base: { x: spec.base[0], y: spec.base[1] },
      budget: spec.budget ?? level.budget,
      roles: spec.roles ?? rolesOf(level),
      opponent: !!spec.opponent,
      // A rival's config already holds the fixed rules (follow), with its own crew on top: laying them on again would drop it.
      cfg: spec.opponent ? { ...c, crew: { ...c.crew } } : { ...c, crew: { ...c.crew }, ...level.fixed },
      startCfg: settingsOf(spec.opponent ? c : { ...c, ...level.fixed }),
      delivered: 0,
      ph: new Float32Array(grid.size),
      forged: level.lure && !spec.opponent ? new Float32Array(grid.size) : null,
      pings: [],
      picture: level.board ? { rock: new Uint8Array(grid.size), at: new Int32Array(grid.size), known: new Map(), syncs: 0, staleness: 0 } : null,
      seen: new Uint8Array(grid.size),
      seenCount: 0,
      rand: mulberry32((seed ^ Math.imul(0x9e3779b9, k)) >>> 0),
      counters: Object.fromEntries(ROLE_LIST.map((d) => [d.role, 0])) as Record<Role, number>,
      series: [0],
      announced: new Set(),
      warned: new Map(),
      store: c.growth?.start ?? 0,
      hunger: 0,
      born: 0,
      aged: 0,
      starved: 0,
      recent: [],
      oreBy: new Array(GENE.types).fill(0),
      work: [],
      alarm: 0,
      lost: 0,
    });
  });
  const s: Sim = {
    level,
    seed,
    fleets,
    changes: 0,
    changeLog: [],
    trace: {
      delivered: [0], moments: [], deposits: [], activity: { search: 0, lead: 0, ore: 0, wait: 0 },
      moved: 0, fresh: 0, cleared: 0, newPiles: 0, digging: { search: 0, dig: 0, carry: 0, wait: 0 },
      route: [], caveIns: 0, fell: 0, onPath: 0, drops: 0, carryDist: 0,
      fellIn: 0, carriedOut: 0, carriedIn: 0, faultStock: [], fellSeries: [], outSeries: [], haulerSeries: [], diggerSeries: [],
      switches: 0, richOut: [], richGuards: [], setDown: 0, pickedUp: 0, lureTicks: 0, caught: { hidden: 0, shown: 0, dark: 0, pale: 0 }, caughtHidden: [], caughtShown: [], lastCatch: {}, evaded: 0, evadedSeries: [], lastSight: {}, hunts: [], misled: 0, deadEnds: 0, onLure: [], lost: [], growth: [],
    },
    grid,
    rand,
    rock,
    hasRubble: rubbleCells.length > 0 || !!level.faults?.length || level.ore?.rule === 'buried',
    rubble,
    rubble0: rubble.slice(),
    shade,
    rubbleCells,
    pile: new Int32Array(grid.size),
    pileV: 0,
    pileAt: -1,
    wear: new Float32Array(grid.size),
    handled: new Uint16Array(grid.size),
    caveRand: mulberry32(seed ^ 0x5eed5),
    falls: drawFalls(level, seed),
    view: null,
    deposits: [],
    agents: [],
    byId: new Map(),
    occ: new Int32Array(grid.size),
    seen: new Uint8Array(grid.size),
    free: new Uint8Array(grid.size),
    unheard: 0,
    log: [],
    logV: 0,
    tick: 0,
    seenCount: 0,
    terrainV: 0,
    passable: grid.size,
    waitTicks: 0,
    detours: 0,
    shown: new Uint8Array(grid.size),
    shownCount: 0,
    knockNoted: -Infinity,
    spilled: 0,
    loose: new Map(),
    buried: buried.map((b) => ({ spec: b.spec, cells: coverCells(grid, b.spec), t: 0 })),
    oreRand: mulberry32((seed ^ 0x0e5eed) >>> 0),
    nextOre: -1,
    regrown: 0,
    surfaced: 0,
    knocks: 0,
    shoves: 0,
    home: g.base,
    agentTicks: 0,
    stuck: 0,
    peakStuck: 0,
    limit: level.time * TPS,
    quota: 0,
    nextId: 1,
    events: (level.events ?? []).map((e) => ({ ...e })),
    distBase: grid.bfs(rock, g.base.x, g.base.y),
    over: null,
  };
  specs.forEach((d) => addDeposit(s, d));
  const total = specs.reduce((a, d) => a + d.amt, 0) + s.events.reduce((a, d) => a + d.amt, 0) + buried.reduce((a, b) => a + b.spec.amt, 0);
  if (level.ore && level.ore.rule !== 'regrow') s.nextOre = oreDelay(s);
  s.quota = level.experiment ? 0 : level.quota || Math.round(total * 0.55);
  if (level.surveyed)
    for (const d of s.deposits) {
      d.seen = true;
      // Everyone knows of it from the survey, so seeing it is no news to radio.
      d.announced = true;
      const tr = s.trace.deposits[d.id - 1];
      tr.seen = 0;
      tr.seenBy = 'survey';
      tr.known = 0;
      tr.knownHow = 'survey';
    }
  if (level.route) s.trace.route.push(routeLength(s));
  syncFleet(s);
  sampleFlows(s, 0);
  return s;
}

/** 1 for cells inside a fault zone. Fixed for the run, so worked out once. */
const faultMasks = new WeakMap<Sim, Uint8Array>();
function faultMask(s: Sim): Uint8Array {
  let m = faultMasks.get(s);
  if (!m) {
    m = new Uint8Array(s.grid.size);
    for (const [x0, y0, x1, y1] of s.level.faults ?? [])
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (s.grid.inBounds(x, y)) m[s.grid.idx(x, y)] = 1;
    faultMasks.set(s, m);
  }
  return m;
}

/** Record, at sample `k`, the fault zones' stock and flows and what every hauler and digger is doing. */
function sampleFlows(s: Sim, k: number) {
  const tr = s.trace;
  if (s.level.faults?.length) {
    const m = faultMask(s);
    let stock = 0;
    for (let i = 0; i < m.length; i++) if (m[i]) stock += s.rubble[i];
    tr.faultStock[k] = stock;
    tr.fellSeries[k] = tr.fellIn;
    tr.outSeries[k] = tr.carriedOut - tr.carriedIn;
  }
  const h: Record<Activity, number> = { search: 0, lead: 0, ore: 0, wait: 0 };
  const d: Record<DigActivity, number> = { search: 0, dig: 0, carry: 0, wait: 0 };
  for (const a of s.agents) {
    if (a.fleet) continue; // the player's fleet
    if (a.role === 'hauler') h[activityOf(a)]++;
    else if (a.role === 'digger') d[digActivityOf(a)]++;
  }
  tr.haulerSeries[k] = h;
  if (s.hasRubble) tr.diggerSeries[k] = d;
  if (s.level.growth) sampleGrowth(s, k);
}

/** Walking distance from base to the mission's route point, on the real map. */
function routeLength(s: Sim): number {
  const r = s.level.route!;
  return s.grid.bfs(s.rock, s.fleets[0].base.x, s.fleets[0].base.y)[s.grid.idx(r.x, r.y)];
}

function addDeposit(s: Sim, d: DepositSpec) {
  const r = mulberry32(d.x * 131 + d.y * 17 + d.amt);
  const dots: [number, number][] = [];
  for (let k = 0; k < Math.min(d.amt, 40); k++) {
    const a = r() * Math.PI * 2;
    const rr = Math.sqrt(r()) * (d.r + 0.6);
    dots.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  const id = s.deposits.length + 1;
  s.deposits.push({ ...d, id, amt0: d.amt, dots, seen: false, announced: false, rivalSeen: false });
  s.trace.deposits.push({
    id, x: d.x, y: d.y, amt0: d.amt, dropped: d.dropped, surfaced: s.tick, seen: -1, seenBy: '', known: -1, knownHow: '',
    firstOre: -1, emptied: -1, delivered: 0,
  });
  rebuildFree(s);
}

/**
 * Cells kept clear of rubble and beacons: the ground an agent unloads from at base, and works a deposit from.
 * Agents never share them, or any cell (see atBase).
 */
function rebuildFree(s: Sim) {
  s.free.fill(0);
  for (const p of s.fleets.map((f) => f.base))
    for (let y = p.y - REACH.base; y <= p.y + REACH.base; y++)
      for (let x = p.x - REACH.base; x <= p.x + REACH.base; x++)
        if (s.grid.inBounds(x, y) && !s.rock[s.grid.idx(x, y)]) s.free[s.grid.idx(x, y)] = 1;
  // Ore a worker set down (All Hands) is ordinary ground: no sharing, and rubble is kept off it by rule instead.
  for (const d of s.deposits.filter((d) => !groundPile(s, d)))
    for (let y = d.y - d.r - 1; y <= d.y + d.r + 1; y++)
      for (let x = d.x - d.r - 1; x <= d.x + d.r + 1; x++)
        if (s.grid.inBounds(x, y) && !s.rock[s.grid.idx(x, y)]) s.free[s.grid.idx(x, y)] = 1;
}

// ---------------------------------------------------------------- run history, for the report

function moment(s: Sim, kind: MomentKind, text: string) {
  s.trace.moments.push({ t: s.tick, kind, text });
}

/** The first time any hauler knows a deposit has ore: the moment news of it became useful. */
function markKnown(s: Sim, d: Deposit, how: 'saw it' | 'radio' | 'trail' | 'board') {
  const tr = s.trace.deposits[d.id - 1];
  if (tr.known >= 0) return;
  tr.known = s.tick;
  tr.knownHow = how;
  if (d.dropped) return;
  moment(s, 'known', how === 'trail'
    ? `A hauler followed a trail to (${d.x},${d.y})`
    : how === 'radio'
    ? `A hauler heard about (${d.x},${d.y}) on the radio`
    : how === 'board'
    ? `A hauler read of (${d.x},${d.y}) on the board`
    : `A hauler saw the ore at (${d.x},${d.y}) for itself`);
}

function activityOf(a: Agent): Activity {
  if (a.blocked > 0) return 'wait';
  if (a.carry || a.state === 'mining') return 'ore';
  if (a.target || a.lead) return 'lead';
  return 'search';
}

function digActivityOf(a: Agent): DigActivity {
  if (a.blocked > 0) return 'wait';
  if (a.state === 'dig') return 'dig';
  if (a.state === 'dump') return 'carry';
  return 'search';
}

function note(s: Sim, who: string, text: string, kind: LogKind, fleet = 0) {
  s.log.push({ t: s.tick, who, text, kind, fleet });
  if (s.log.length > 80) s.log.shift();
  s.logV++;
}

// ---------------------------------------------------------------- fleet

/** The type an agent was fielded as: a worker counts as a hauler, whatever task it is on. */
const fielded = (a: Agent): Role => (a.worker ? FILLER : a.role);

export function syncFleet(s: Sim) {
  for (const f of s.fleets) {
    const want = fleetPlan(s, f);
    // Write the clamped counts back, so the controls show what the budget actually allows.
    for (const def of ROLE_LIST) if (def.role !== FILLER) f.cfg.crew[def.role] = want[def.role];
    for (const def of ROLE_LIST) {
      // Once a growing colony is under way, births and deaths set its numbers: the crew is only the mix it breeds. Beacons are still set out.
      if (s.level.growth && s.tick > 0 && def.role !== 'beacon') continue;
      const list = s.agents.filter((a) => a.fleet === f.id && fielded(a) === def.role);
      while (list.length > want[def.role]) removeAgent(s, list.pop()!);
      while (list.length < want[def.role]) {
        const a = spawn(s, f, def.role);
        if (!a) break;
        list.push(a);
      }
    }
    dress(s, f);
  }
}

/**
 * Camouflage: deals the fleet's haulers their coats, `Config.dark` of them dark, spread evenly through the crew in the
 * order they joined. How the colony is built: a coat tells nobody anything.
 */
function dress(s: Sim, f: Fleet) {
  if (!s.level.camo || f.opponent) return;
  const haulers = s.agents.filter((a) => a.fleet === f.id && a.role === 'hauler').sort((a, b) => a.id - b.id);
  const n = haulers.length;
  const dark = Math.round((f.cfg.dark ?? 0.5) * n);
  haulers.forEach((a, k) => (a.coat = Math.floor(((k + 1) * dark) / n) > Math.floor((k * dark) / n) ? 1 : 0));
}

/** Camouflage: whether a hauler's coat matches the ground under it. Haulers with no coat never do. */
export const hidden = (s: Sim, a: Agent) => a.coat !== null && !!s.shade && s.shade[s.grid.idx(a.x, a.y)] === a.coat;

/** Camouflage: the coat a guard holds a search image of, or null when it has none or has forgotten it. */
export const huntedCoat = (s: Sim, g: Agent) => (g.image && s.tick < g.image.until ? g.image.coat : null);

/**
 * Camouflage, for the map only (no agent reads it): a hauler that matches the ground, yet is within sight of a guard
 * hunting its coat, which sees it all the same.
 */
export const coverBlown = (s: Sim, a: Agent) =>
  hidden(s, a) && s.agents.some((g) => g.role === 'guard' && g.fleet !== a.fleet && huntedCoat(s, g) === a.coat && Math.hypot(a.x - g.x, a.y - g.y) <= vision(g));

/**
 * How far an agent of another fleet sees a hauler: its full sight, or on camouflage missions only `Camo.near` when the
 * hauler matches the ground, unless the watcher is a guard holding a search image of that coat. The watcher's own eyes
 * and own memory: nothing passes between agents.
 */
function sightOf(s: Sim, watcher: Agent, r: Agent) {
  const camo = s.level.camo;
  if (!camo || !hidden(s, r)) return vision(watcher);
  if (huntedCoat(s, watcher) === r.coat) return vision(watcher);
  return Math.min(vision(watcher), camo.near);
}

/**
 * Seconds a guard must go without touching a hauler before touching it again counts as a new catch; and without the
 * hauler in its sight before sighting it again counts as a new encounter.
 */
const CATCH_GAP = 3;

/**
 * Camouflage, for the record only: your haulers that came within a rival guard's sight and went unseen, their coat
 * matching the ground under them and the guard not hunting that coat. An encounter that begins unseen counts once.
 */
function watchEvasions(s: Sim) {
  const tr = s.trace;
  for (const g of s.agents) {
    if (g.role !== 'guard') continue;
    const vr = vision(g);
    for (const h of s.agents) {
      if (h.coat === null || h.fleet === g.fleet) continue;
      const d = Math.hypot(h.x - g.x, h.y - g.y);
      if (d > vr) continue;
      const key = `${g.id}:${h.id}`;
      const last = tr.lastSight[key];
      tr.lastSight[key] = s.tick;
      if (last !== undefined && s.tick - last <= CATCH_GAP * TPS) continue;
      if (d > sightOf(s, g, h)) tr.evaded++;
    }
  }
}

/**
 * Camouflage: a guard caught a hauler. It keeps a search image of the coat, renewed on every push; the record
 * counts the encounter once, however many ticks the guard stays on it.
 */
function caughtBy(s: Sim, guard: Agent, prey: Agent) {
  const camo = s.level.camo;
  if (!camo || prey.coat === null) return;
  guard.image = { coat: prey.coat, until: s.tick + camo.image * TPS };
  const last = s.trace.lastCatch[guard.id];
  s.trace.lastCatch[guard.id] = { prey: prey.id, t: s.tick };
  if (last && last.prey === prey.id && s.tick - last.t <= CATCH_GAP * TPS) return;
  const c = s.trace.caught;
  if (hidden(s, prey)) c.hidden++;
  else c.shown++;
  if (prey.coat) c.dark++;
  else c.pale++;
}

/** The player-set part of a config, as saved between runs. */
export function settingsOf(c: Config): Settings {
  const { decay: _, ...rest } = c;
  return { ...rest, crew: { ...c.crew } };
}

/** Saved settings laid over a mission's defaults, so settings added later still get a value. */
export function withDefaults(level: Level, saved?: Partial<Settings>): Config {
  const d = level.defaults;
  const st: Settings = { ...d, ...saved, crew: { ...d.crew, ...saved?.crew }, ...level.fixed };
  return { ...st, decay: decayOf(st.memory) };
}

/** True when every setting matches the mission's defaults. */
export function atDefaults(s: Sim): boolean {
  return s.fleets.every((f) => {
    const d = fleetDefaults(s.level, f.id);
    const c = f.cfg;
    const keys = Object.keys(d) as (keyof Settings)[];
    return keys.every((k) =>
      k === 'crew'
        ? ROLE_LIST.every((r) => (c.crew[r.role] ?? 0) === (d.crew[r.role] ?? 0) || r.role === FILLER)
        : k === 'growth' || k === 'evolve' || k === 'breed'
          ? JSON.stringify(c[k]) === JSON.stringify(d[k])
          : c[k] === d[k],
    );
  });
}

/** Change rules mid-run. The fleet is rebuilt to match the new budget split. */
export function applyConfig(s: Sim, patch: Partial<Config>, fleet = 0) {
  const f = s.fleets[fleet];
  Object.assign(f.cfg, patch, s.level.fixed);
  if (patch.crew) f.cfg.crew = { ...patch.crew };
  if (patch.memory !== undefined) f.cfg.decay = decayOf(patch.memory);
  // A rival follows the player's rules, apart from its own (follow); the stance the player picks is its aggression.
  const rivals = fleet === 0 ? s.fleets.filter((g) => g.opponent) : [];
  for (const g of rivals) g.cfg = { ...follow(s.level, s.level.fleets![g.id - 1], f.cfg), decay: f.cfg.decay };
  syncFleet(s);
  if (s.tick === 0) for (const g of [f, ...rivals]) g.startCfg = settingsOf(g.cfg);
  else {
    s.changes++;
    if (fleet === 0) s.changeLog.push({ t: s.tick, keys: Object.keys(patch) });
  }
}

const START_STATE: Record<Role, Agent['state']> = { scout: 'explore', hauler: 'seek', beacon: 'planted', digger: 'forage', guard: 'seek', forger: 'explore' };

/** Whether an agent's fleet knew where the ore was before the run: from the mission's survey, or its own. */
const surveyed = (s: Sim, a: Agent) => !!s.level.surveyed || cfgOf(s, a).prior === 'survey';

/**
 * A free cell for a new agent: a cell of the base pad drawn at random if it is free, or else a free cell at
 * random from the nearest ring around base that has one, out to `reach`. -1 if none: no two agents share a cell.
 */
function birthplace(s: Sim, f: Fleet, reach: number): number {
  const { grid } = s;
  const open = (x: number, y: number) => grid.inBounds(x, y) && !s.rock[grid.idx(x, y)] && !s.occ[grid.idx(x, y)];
  const x = f.base.x + ((f.rand() * 3) | 0) - 1;
  const y = f.base.y + ((f.rand() * 3) | 0) - 1;
  if (open(x, y)) return grid.idx(x, y);
  for (let r = 1; r <= reach; r++) {
    const ring: number[] = [];
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r && open(f.base.x + dx, f.base.y + dy)) ring.push(grid.idx(f.base.x + dx, f.base.y + dy));
    if (ring.length) return ring[(f.rand() * ring.length) | 0];
  }
  return -1;
}

/** A new agent at base, or null when there is no free cell for it within `reach` of base. */
function spawn(s: Sim, f: Fleet, role: Role, reach = Math.max(s.grid.w, s.grid.h), gene?: number): Agent | null {
  const at = birthplace(s, f, reach);
  if (at < 0) return null;
  const x = at % s.grid.w;
  const y = (at / s.grid.w) | 0;
  const a: Agent = {
    id: s.nextId++, role, n: ++f.counters[role], x, y, rx: x, ry: y,
    heading: (f.rand() * 8) | 0, state: START_STATE[role],
    carry: 0, cd: 0, target: null, mem: null, claim: null, blocked: 0, load: 0, loadIn: 0, goal: -1, from: -1, dropped: -1, took: [], work: -1, carried: 0, dest: -1,
    onTrail: false,
    lead: null, known: new Map(), pace: 1, cap: 1, gene: null, limit: ROLES[role].capacity,
    worker: !!s.level.switching && role === FILLER, drive: 0, temper: 0, cut: false, cutSince: -1, sees: 0, heldUrge: 0, heldAt: -1, movedAt: 0, closest: Infinity, closestTo: null, closerAt: 0, putOff: null, putOffUntil: -1, hurt: 0, mind: newMind(s, role), synced: -1, stash: null,
    headway: { route: null, best: 0, at: 0, since: 0, seen: -1 }, detour: null, yielding: null, aside: -1, fleet: f.id, rivals: new Map(),
    born: s.tick, dies: Infinity, doubtUntil: -1, fooled: false, forge: null, coat: null, image: null,
  };
  if (VARY.speed) a.pace = 1 + VARY.speed * (2 * f.rand() - 1);
  // (pace is time per action: varying it evenly keeps the average trip as long as the role's.)
  if (VARY.capacity) a.cap = 1 + VARY.capacity * (2 * f.rand() - 1);
  // Drawn whatever the spread, so changing the spread changes how far apart thresholds lie, not the dice.
  if (a.worker) a.temper = 2 * f.rand() - 1;
  // Where the colony evolves, every agent is born a type: the starting crew's dealt out in turn, a newborn's inherited
  // (inherit). On a hauler it sets pace and capacity in place of the draws above (expressGene).
  if (f.cfg.evolve && role !== 'beacon') {
    a.gene = gene ?? (a.n - 1) % GENE.types;
    expressGene(a, f.cfg.breed?.pace);
  }
  // A growing colony's agents age. The starting crew is of every age: each has some of its life still to run.
  const life = s.level.growth && role !== 'beacon' ? (f.cfg.growth?.life ?? 0) : 0;
  if (life > 0) a.dies = s.tick + Math.round(life * TPS * (0.75 + 0.5 * f.rand()) * (s.tick ? 1 : 0.2 + 0.8 * f.rand()));
  // The starting crew on a surveyed map knows where the ore is before the run; later births do not inherit that survey.
  // From birth onward, ore knowledge changes only by what an agent sees itself, hears, or reads from its board.
  if (role !== 'beacon' && s.tick === 0 && (s.level.surveyed || f.cfg.prior === 'survey'))
    for (const d of s.deposits) a.known.set(d, { has: d.amt > 0, t: 0, first: false, hop: 0 });
  if (role === 'beacon') setOut(s, f, a);
  s.occ[s.grid.idx(a.x, a.y)] = a.id;
  s.agents.push(a);
  s.byId.set(a.id, a);
  if (role !== 'beacon') {
    reveal(s, a);
    if (s.tick > 0 && f.picture && cfgOf(s, a).board !== 'none') syncBoard(s, a);
  }
  return a;
}

function removeAgent(s: Sim, a: Agent) {
  a.claim = null;
  const i = s.grid.idx(a.x, a.y);
  if (s.occ[i] === a.id) s.occ[i] = 0;
  s.agents.splice(s.agents.indexOf(a), 1);
  s.byId.delete(a.id);
}

// ---------------------------------------------------------------- perception

/**
 * Ground an agent has seen, for the player's view only: it lifts the fog on the map, wherever any fleet
 * (a rival too) has looked, or where one has. No agent reads it; each knows only its own map (`Mind`).
 * A rival's sightings go only to its own fleet's record and the view (`Fleet.seen`, `shown`), never to
 * the player's fleets' record (`Sim.seen`).
 */
function reveal(s: Sim, a: Agent) {
  const { grid } = s;
  const f = fleetOf(s, a);
  const rival = f.opponent;
  const own = f.seen;
  for (const [dx, dy] of visionOffsets(vision(a))) {
    const x = a.x + dx;
    const y = a.y + dy;
    if (!grid.inBounds(x, y)) continue;
    const i = grid.idx(x, y);
    if (!own[i]) {
      own[i] = 1;
      f.seenCount++;
    }
    if (!s.shown[i]) {
      s.shown[i] = 1;
      s.shownCount++;
    }
    if (rival || s.seen[i]) continue;
    s.seen[i] = 1;
    s.seenCount++;
  }
}

// ---------------------------------------------------------------- each agent's own map

/** How long an agent keeps repeating a change it saw itself, on the radio. */
const NEWS_TICKS = 300;

/**
 * How second-hand knowledge is weighed, and how long knowledge of things that change is kept.
 * Hard rock never changes, so nobody ever doubts it. See docs/world-models.md.
 */
export const KNOW = {
  /** Rubble an agent saw itself, and has not seen since, is doubted after this many ticks: it treats the cell as unknown (open) again. */
  rubbleAge: 90 * TPS,
  /** The same for rubble it only heard of. Second-hand news is doubted sooner. */
  heardAge: 45 * TPS,
  /** Radio carries map snapshots: what each agent has learned since it last spoke, and its whole map to anyone newly in range. */
  snapshots: true,
};

/**
 * A fresh map. On a surveyed mission it holds the hard rock from the survey, but no rubble, so every gap in
 * the rock looks open. Otherwise it is blank: unseen ground looks open until the agent sees otherwise.
 */
function newMind(s: Sim, role: Role): Mind {
  const { grid } = s;
  const knownRock = new Uint8Array(grid.size);
  if (role !== 'beacon' && s.level.surveyed) for (let i = 0; i < grid.size; i++) if (s.rock[i] === 1) knownRock[i] = 1;
  const moves = new Uint8Array(grid.size);
  for (let y = 0; y < grid.h; y++) for (let x = 0; x < grid.w; x++) moves[grid.idx(x, y)] = grid.moveBits(knownRock, x, y);
  return {
    knownRock, knownAt: new Int32Array(grid.size), heard: new Uint8Array(grid.size), fresh: new Set(), rubble: new Map(),
    seenRubble: new Float32Array(grid.size), rubbleAt: new Int32Array(grid.size),
    seenWear: new Float32Array(grid.size), wearAt: new Int32Array(grid.size),
    intruders: new Map(), met: new Set(), doubtAt: 0,
    moves, mapV: 0, home: null, routes: new Map(), sites: new Map(), news: new Map(),
    seen: new Uint8Array(grid.size), seenCells: [],
  };
}

/**
 * Set what a map says of one cell, if this is newer than what it had: `hop` 0 for its own eyes, otherwise
 * how many agents the news passed through. Its own eyes outrank news of the same age. Returns true if the
 * map changed.
 */
function setCell(s: Sim, m: Mind, i: number, blocked: number, t: number, hop = 0): boolean {
  if (t < m.knownAt[i] || (hop && t === m.knownAt[i])) return false;
  if (hop) m.news.delete(i);
  const known = m.knownAt[i] > 0;
  m.knownAt[i] = t;
  // Where its latest word on the cell came from: its own eyes, or how far the news travelled.
  m.heard[i] = hop;
  if (blocked === 2) m.rubble.set(i, t);
  else m.rubble.delete(i);
  if (m.knownRock[i] === blocked) {
    // Something it did not know before (the survey aside) is worth passing on.
    if (!known && !(s.level.surveyed && blocked === 1)) m.fresh.add(i);
    return false;
  }
  m.fresh.add(i);
  m.knownRock[i] = blocked;
  const x = i % s.grid.w;
  const y = (i / s.grid.w) | 0;
  for (let yy = y - 1; yy <= y + 1; yy++)
    for (let xx = x - 1; xx <= x + 1; xx++)
      if (s.grid.inBounds(xx, yy)) m.moves[s.grid.idx(xx, yy)] = s.grid.moveBits(m.knownRock, xx, yy);
  m.mapV++;
  return true;
}

/**
 * An agent looks around on its turn and brings its own map up to date with what it sees.
 * With radio, it says what changed to everyone in range at once, and keeps repeating it for a while.
 */
function senseMind(s: Sim, a: Agent) {
  if (a.role === 'beacon') return;
  const m = a.mind!;
  const changed: number[] = [];
  for (const [dx, dy] of visionOffsets(vision(a))) {
    const x = a.x + dx;
    const y = a.y + dy;
    if (!s.grid.inBounds(x, y)) continue;
    const i = s.grid.idx(x, y);
    if (!m.seen[i]) m.seenCells.push(i);
    m.seen[i] = 1;
    if (a.role === 'digger') {
      m.seenRubble[i] = s.rock[i] === 2 ? s.rubble[i] : 0;
      m.rubbleAt[i] = s.tick;
      m.seenWear[i] = s.wear[i];
      m.wearAt[i] = s.tick;
    }
    if (setCell(s, m, i, s.rock[i], s.tick) && s.rock[i] !== 1) {
      changed.push(i);
      m.news.set(i, s.tick);
    }
  }
  if (changed.length && cfgOf(s, a).comm === 'radio') tellMind(s, a, changed);
  if (s.tick >= m.doubtAt) doubt(s, m);
}

/**
 * Rubble comes and goes, so knowledge of it does not keep: rubble it has had no word of for a while,
 * it no longer counts on, and the cell looks open again until it sees or hears otherwise.
 */
function doubt(s: Sim, m: Mind) {
  m.doubtAt = s.tick + RADIO_REPEAT;
  for (const [i, t] of m.rubble) {
    if (s.tick - t <= (m.heard[i] ? KNOW.heardAge : KNOW.rubbleAge)) continue;
    m.rubble.delete(i);
    // It keeps when it last had word, so older news cannot bring the rubble back; newer news or its own eyes can.
    forgetCell(s, m, i);
  }
}

/** Heard-count of a cell it has come to doubt: it knows nothing of it now, so passes nothing on about it. */
const DOUBTED = 255;

function forgetCell(s: Sim, m: Mind, i: number) {
  m.knownRock[i] = 0;
  m.heard[i] = DOUBTED;
  const x = i % s.grid.w;
  const y = (i / s.grid.w) | 0;
  for (let yy = y - 1; yy <= y + 1; yy++)
    for (let xx = x - 1; xx <= x + 1; xx++)
      if (s.grid.inBounds(xx, yy)) m.moves[s.grid.idx(xx, yy)] = s.grid.moveBits(m.knownRock, xx, yy);
  m.mapV++;
}

/** How far this agent's radio carries: beacons and scouts may have stronger radios than the rest. */
export function reach(s: Sim, a: Agent): number {
  const c = cfgOf(s, a);
  return a.role === 'beacon' ? c.beaconRange ?? c.range : a.role === 'scout' ? c.scoutRange ?? c.range : c.range;
}

/** Whether this agent may pass on what it knows of a cell: its own sightings always; news within the relay-hop limit, or anything if it is a planted beacon. */
function mayPass(s: Sim, a: Agent, i: number): boolean {
  const h = a.mind.heard[i];
  return h !== DOUBTED && (!h || h <= cfgOf(s, a).hops || planted(a));
}

/** The hop count news of a cell arrives with when this agent passes it on. Planted beacons relay without using a hop. */
function hopOf(a: Agent, i: number): number {
  const h = a.mind.heard[i];
  return planted(a) ? Math.max(1, h) : h + 1;
}

/**
 * Radio: a map snapshot, on the agent's beat. Those already in range hear what it has learned since it
 * last spoke; anyone newly in range hears its whole map. News it only heard is passed on within the
 * relay-hop limit. Listeners keep their own sightings over news of the same age.
 */
function sendMap(s: Sim, a: Agent) {
  const m = a.mind;
  const r2 = reach(s, a) ** 2;
  const near = new Set<number>();
  let reached = 0;
  let whole: number[] | null = null;
  const fresh = [...m.fresh].filter((i) => mayPass(s, a, i));
  for (const b of s.agents) {
    if (b === a || b.fleet !== a.fleet || (b.x - a.x) ** 2 + (b.y - a.y) ** 2 > r2) continue;
    near.add(b.id);
    let cells = fresh;
    if (!m.met.has(b.id)) {
      if (!whole) {
        whole = [];
        for (let i = 0; i < s.grid.size; i++) if (m.knownAt[i] && mayPass(s, a, i)) whole.push(i);
      }
      cells = whole;
    }
    let learned = false;
    const heard = b.mind.knownAt;
    // News is never their own eyes, so it changes nothing where the listener already has word as new (setCell).
    for (const i of cells) if (m.knownAt[i] > heard[i] && setCell(s, b.mind, i, m.knownRock[i], m.knownAt[i], hopOf(a, i))) learned = true;
    if (learned) reached++;
  }
  m.met = near;
  m.fresh.clear();
  if (reached) fleetOf(s, a).pings.push({ x: a.x, y: a.y, t: s.tick, r: reach(s, a) });
}

/** Radio: tell every agent in range what this one saw of these cells. Rings on the map if anyone learned something. */
function tellMind(s: Sim, a: Agent, cells: Iterable<number>) {
  const m = a.mind!;
  const r2 = reach(s, a) ** 2;
  const updates = [...cells].filter((i) => mayPass(s, a, i));
  let reached = 0;
  for (const b of s.agents) {
    if (b === a || b.fleet !== a.fleet || !b.mind || (b.x - a.x) ** 2 + (b.y - a.y) ** 2 > r2) continue;
    let learned = false;
    const heard = b.mind.knownAt;
    for (const i of updates) if (m.knownAt[i] > heard[i] && setCell(s, b.mind, i, m.knownRock[i], m.knownAt[i], hopOf(a, i))) learned = true;
    if (learned) reached++;
  }
  if (reached) fleetOf(s, a).pings.push({ x: a.x, y: a.y, t: s.tick, r: reach(s, a) });
}

/** Each agent repeats on the radio what it has seen change lately, on its beat. */
function repeatNews(s: Sim, a: Agent) {
  const m = a.mind!;
  for (const [i, t] of m.news) if (s.tick - t > NEWS_TICKS) m.news.delete(i);
  if (m.news.size) tellMind(s, a, [...m.news.keys()]);
}

function receiveIntruder(b: Agent, id: number, report: IntruderReport): boolean {
  const old = b.mind.intruders.get(id);
  if (old && (old.t > report.t || (old.t === report.t && old.hop <= report.hop))) return false;
  b.mind.intruders.set(id, report);
  return true;
}

function broadcastIntruder(s: Sim, a: Agent, id: number, report: IntruderReport) {
  const r2 = reach(s, a) ** 2;
  let reached = false;
  for (const b of s.agents) {
    if (b === a || b.fleet !== a.fleet || (b.x - a.x) ** 2 + (b.y - a.y) ** 2 > r2) continue;
    reached = receiveIntruder(b, id, report) || reached;
  }
  if (reached) fleetOf(s, a).pings.push({ x: a.x, y: a.y, t: s.tick, r: reach(s, a) });
}

function repeatIntruders(s: Sim, a: Agent) {
  for (const [id, report] of a.mind.intruders) {
    if (s.tick - report.t > RIVAL.sightingAge) {
      a.mind.intruders.delete(id);
      continue;
    }
    if (report.hop && !planted(a) && report.hop > cfgOf(s, a).hops) continue;
    const hop = planted(a) ? report.hop : report.hop + 1;
    broadcastIntruder(s, a, id, { ...report, hop });
  }
}

function senseSites(s: Sim, a: Agent) {
  const vr = vision(a);
  const rival = fleetOf(s, a).opponent;
  for (const d of s.deposits) {
    if (Math.hypot(a.x - d.x, a.y - d.y) > vr + d.r) continue;
    const has = d.amt > 0;
    // For drawing: a rival's sightings are marked apart from the player's fleets'.
    if (rival) d.rivalSeen = true;
    else if (!d.seen) d.seen = true;
    if (!a.fleet && s.trace.deposits[d.id - 1].seen < 0 && !groundPile(s, d)) {
      const tr = s.trace.deposits[d.id - 1];
      tr.seen = s.tick;
      tr.seenBy = agentLabel(a);
      if (!has) tr.bare = true;
      // Ore lying loose, knocked or dropped, is not a deposit: the run's key moments leave it out.
      if (!d.dropped) moment(s, 'found', `${agentLabel(a)} ${has ? `spotted ${d.amt0} ore at (${d.x},${d.y})` : `found the deposit at (${d.x},${d.y}) already empty`}`);
    }
    if (has && a.role === 'hauler' && !a.fleet && !groundPile(s, d)) markKnown(s, d, a.lead === 'trail' ? 'trail' : 'saw it');
    const before = a.known.get(d);
    const rep: Report = { has, t: s.tick, first: true, hop: 0, walked: before?.walked };
    a.known.set(d, rep);
    // Radio news goes out the moment an agent sees something new; repeats happen in step().
    if (cfgOf(s, a).comm === 'radio' && (!before || !before.first || before.has !== has)) {
      const heard = broadcast(s, a, d, rep, 0);
      // Each fleet's first report of each deposit goes in the log. The player's fleet's also counts
      // finds nobody heard, for the debrief.
      const first = a.fleet ? !fleetOf(s, a).announced.has(d.id) : !d.announced;
      if (has && first) {
        if (a.fleet) fleetOf(s, a).announced.add(d.id);
        else {
          d.announced = true;
          if (!heard) s.unheard++;
        }
        note(
          s, agentLabel(a),
          heard
            ? `radioed ${d.amt} ore at (${d.x},${d.y}). ${heard} in range heard it`
            : `found ${d.amt} ore at (${d.x},${d.y}), but nobody was in radio range`,
          a.role === 'hauler' ? 'h' : a.role === 'beacon' ? 'b' : 's',
          a.fleet,
        );
      }
    }
    // With a board and no trails, a scout that spots ore nobody told it of carries the news to the board.
    if (
      has && !before?.has && a.role === 'scout' && a.state === 'explore' && cfgOf(s, a).comm !== 'trails' &&
      fleetOf(s, a).picture && cfgOf(s, a).board !== 'none' && !linked(s, a)
    ) {
      a.state = 'recruit';
      rep.walked = s.tick;
      note(s, agentLabel(a), `found ${d.amt} ore at (${d.x},${d.y}), taking it to the board`, 's', a.fleet);
    }
    // On trails, a scout that spots ore goes to it first, so the trail it lays starts at the ore.
    if (
      has && a.role === 'scout' && cfgOf(s, a).comm === 'trails' && a.state === 'explore' &&
      s.tick - (rep.walked ?? -1e9) > REWALK_TICKS
    ) {
      a.state = 'verify';
      a.target = d;
    }
  }
}

/**
 * Send one report to every agent within radio range of the sender. Listeners keep whichever
 * report is newer, and store how many times it has been passed on. Returns how many learned something new.
 */
function broadcast(s: Sim, a: Agent, d: Deposit, rep: Report, hop: number): number {
  // Ore a worker set down is learned by seeing it, never by radio.
  if (groundPile(s, d)) return 0;
  const r2 = reach(s, a) ** 2;
  let reached = 0;
  for (const b of s.agents) {
    if (b === a || b.fleet !== a.fleet || (b.x - a.x) ** 2 + (b.y - a.y) ** 2 > r2) continue;
    const old = b.known.get(d);
    if (old && old.t >= rep.t) continue;
    if (!old || old.has !== rep.has) reached++;
    b.known.set(d, { has: rep.has, t: rep.t, first: false, hop, walked: old?.walked });
    if (rep.has && b.role === 'hauler' && !b.fleet) markKnown(s, d, 'radio');
  }
  if (reached) fleetOf(s, a).pings.push({ x: a.x, y: a.y, t: s.tick, r: reach(s, a) });
  return reached;
}

/**
 * Each agent repeats its own sightings on a fixed beat, staggered by id. News it only heard is
 * passed on while the relay-hop limit allows. Planted beacons pass on everything without using a hop.
 */
function radioRepeats(s: Sim) {
  for (const a of s.agents) {
    if ((s.tick + a.id) % RADIO_REPEAT || cfgOf(s, a).comm !== 'radio') continue;
    repeatNews(s, a);
    if (KNOW.snapshots) sendMap(s, a);
    repeatIntruders(s, a);
    const relay = planted(a);
    for (const [d, rep] of a.known) {
      if (rep.first) broadcast(s, a, d, rep, 0);
      else if (relay) broadcast(s, a, d, rep, rep.hop);
      else if (rep.hop < cfgOf(s, a).hops) broadcast(s, a, d, rep, rep.hop + 1);
    }
  }
}

// ---------------------------------------------------------------- the board (Common Picture)

/** A hauler with nothing to go on heads back to read the board, if it has not read it for this long. */
const BOARD_CHECK = 30 * TPS;

/** Whether this agent can reach the board now: at base, or with a live link, within its reach of base. */
function linked(s: Sim, a: Agent): boolean {
  if (!fleetOf(s, a).picture || cfgOf(s, a).board === 'none') return false;
  if (atBase(s, a)) return true;
  const r = s.level.board!.reach;
  return cfgOf(s, a).board === 'live' && (a.x - fleetOf(s, a).base.x) ** 2 + (a.y - fleetOf(s, a).base.y) ** 2 <= r * r;
}

/**
 * Sync with the board: upload what this agent knows that the board does not (newer wins, cell by cell
 * and deposit by deposit), then download what the board knows that it does not. What it downloads is
 * second-hand: its own eyes outrank it, and rubble on it is doubted as sooner, like radio news.
 */
function syncBoard(s: Sim, a: Agent) {
  const p = fleetOf(s, a).picture!;
  const m = a.mind;
  if (a.synced >= 0) {
    p.syncs++;
    p.staleness += s.tick - a.synced;
  }
  a.synced = s.tick;
  for (let i = 0; i < s.grid.size; i++) {
    const t = m.knownAt[i];
    if (t > p.at[i] && m.heard[i] !== DOUBTED) {
      p.at[i] = t;
      p.rock[i] = m.knownRock[i];
    }
  }
  for (const [d, rep] of a.known) {
    const b = p.known.get(d);
    if (!b || rep.t > b.t) p.known.set(d, { has: rep.has, t: rep.t, first: false, hop: 0 });
  }
  for (let i = 0; i < s.grid.size; i++) if (p.at[i] > m.knownAt[i]) setCell(s, m, i, p.rock[i], p.at[i], 1);
  for (const [d, b] of p.known) {
    const old = a.known.get(d);
    if (old && old.t >= b.t) continue;
    a.known.set(d, { has: b.has, t: b.t, first: false, hop: 1, walked: old?.walked });
    if (b.has && a.role === 'hauler' && !a.fleet) markKnown(s, d, 'board');
  }
}

/** With a live link, every agent within reach syncs on its beat, as often as a radio repeats. */
function liveSyncs(s: Sim) {
  for (const a of s.agents) if (cfgOf(s, a).board === 'live' && !((s.tick + a.id) % RADIO_REPEAT) && !atBase(s, a) && linked(s, a)) syncBoard(s, a);
}

// ---------------------------------------------------------------- routes

/** The map of the agent acting now. Only an agent's own turn may plan, or judge what it knows. */
function mind(s: Sim): Mind {
  if (!s.view) throw new Error("An agent's map was read outside its turn");
  return s.view;
}

/** A route planned over the acting agent's own map, replanned when that map has changed. */
function plan(s: Sim, f: Field | null, x: number, y: number, force: boolean): Field {
  const k = mind(s);
  if (f && (f.v === k.mapV || (!force && s.tick - f.t < REPLAN_TICKS))) return f;
  return { f: s.grid.bfsMoves(k.moves, x, y, f?.f), v: k.mapV, t: s.tick };
}

function homeField(s: Sim, force = false): Field {
  const k = mind(s);
  return (k.home = plan(s, k.home, s.home.x, s.home.y, force));
}
function siteField(s: Sim, d: Deposit, force = false): Field {
  const k = mind(s);
  const f = plan(s, k.sites.get(d.id) ?? null, d.x, d.y, force);
  k.sites.set(d.id, f);
  return f;
}

/** The base an agent works from: its own fleet's. */
const baseOf = (s: Sim, a: Agent) => fleetOf(s, a).base;
/**
 * Agents are machines: never two in one cell. So that a crowd can unload side by side, an agent unloads at
 * base from the 3×3 pad or any cell of the ring around it; it works a deposit from the deposit's own cells.
 * Exported so studies can change it (studies/missions.study.ts, REACH=base,ore); the game never does.
 */
export const REACH = {
  /** How far from the middle of base an agent unloads: 1 is on the 3×3 pad, 2 also from the ring around it. */
  base: 2,
  /** How far past a deposit's own cells an agent works it from. 1 shortens every trip and makes most missions easier. */
  ore: 0,
};
const atBase = (s: Sim, a: Agent) => {
  const b = baseOf(s, a);
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= REACH.base;
};
const inArea = (a: Agent, d: Deposit) => Math.max(Math.abs(a.x - d.x), Math.abs(a.y - d.y)) <= d.r + REACH.ore;

/**
 * One step along a planned route. When the route runs into rock the fleet has found since it was
 * planned, it is replanned and tried again.
 */
function travel(s: Sim, a: Agent, route: (force: boolean) => Field): 'moved' | 'blocked' | 'none' {
  const res = navStep(s, a, route(false).f);
  return res === 'none' ? navStep(s, a, route(true).f) : res;
}
const goHome = (s: Sim, a: Agent) => travel(s, a, (force) => homeField(s, force));
const goTo = (s: Sim, a: Agent, d: Deposit) => travel(s, a, (force) => siteField(s, d, force));

// ---------------------------------------------------------------- diggers

/**
 * Tunables for diggers. Exported as one object so balance studies can change them; the game never
 * does at run time.
 */
export const DIG = {
  /** Most rubble one cell holds. Drops stack on a pile's cells up to this. */
  cellCap: 20,
  /** Farthest a digger carries a load from where it picked it up, in cells (never past what it can see). */
  dropReach: 4,
  /** Nearest it drops a load to where it picked it up, in cells. */
  dropMin: 2,
  /** Rubble taken per turn of digging. */
  rate: 1,
  /** Prefer joining the biggest pile it may add to over starting a new pile on open ground. */
  gather: true,
  /** Rubble per cell a cave-in drops, at most. */
  caveCell: 10,
  /** With nothing in sight, a digger walks back to where it last found rubble before searching at random. */
  remember: true,
  /**
   * Which cell of a pile a digger works: 'near' takes the nearest cell it can reach, 'thin' the
   * cell in sight with the least rubble left, which is where other diggers have already been.
   */
  pick: 'thin' as 'near' | 'thin',
  /**
   * How many of its own recent pickups a digger remembers. It drops nothing on those piles, or within
   * a cell of those spots. With 1, taking from the biggest pile and adding to the biggest pile sends
   * it back and forth between two piles.
   */
  recall: 4,
  // Where a load goes is the player's drop rule (Config.drop), always 2 to dropReach cells from
  // where it was taken unless 'carry'. 'heap': onto the biggest pile allowed (gather). 'spread':
  // where the least rubble lies around. 'carry': away from where it was taken until the ground
  // around holds little rubble, then back. See docs/digger-balance.md.
  /** Radius, in cells, over which a digger judges how much rubble is around a cell. */
  denseR: 2,
  /**
   * 'spread': a digger takes rubble only where at least this much lies within denseR, or off a
   * worn path. Thin scatterings away from the path are left alone, so nobody carries them back.
   */
  pickDense: 12,
  /** 'carry': the same, for diggers that carry until the rubble thins out. */
  carryPick: 24,
  /** 'carry': it drops only where less than this lies within denseR. Keep it below carryPick, so a drop is not picked up again unless more rubble falls nearby. */
  dropDense: 12,
  /** 'carry': after this many steps carrying, it drops at the sparsest legal spot in reach. */
  carryMax: 30,
  // 'clear': rubble in tight ground is in the way; rubble in wide open ground is not. A digger takes
  // rubble where hard rock crowds in, or from a worn path, carries it away from where it took it
  // toward wider ground, and drops it only where the rock has opened out and little rubble lies.
  /** Radius, in cells, of the square over which a digger judges how open the ground is (no wider than it sees). */
  openR: 4,
  /**
   * 'clear': ground counts as open where at most this many cells of hard rock lie within openR; rubble
   * anywhere else is in the way. A load goes only onto open ground itself, and hard rock never moves,
   * so a drop is never picked up again unless haulers wear a path to it. A canyon 7 cells wide has 18.
   */
  openRock: 4,
  /** 'clear': after this many steps carrying, it drops at the best legal spot in reach. */
  clearMax: 60,
  /** 'clear': a spoil heap on open ground may hold this many times cellCap per cell; nothing has to pass it. */
  spoilHeap: 3,
};

/** Most rubble a drop may bring cell i to. */
const capAt = (s: Sim, a: Agent, i: number) => (cfgOf(s, a).drop === 'clear' && openGround(s, i, a) ? DIG.cellCap * DIG.spoilHeap : DIG.cellCap);

/**
 * Cells of hard rock (not rubble) within DIG.openR of cell i, the map's edge counting as rock. This is
 * how tight the ground is there. Diggers know the hard rock from the survey: it is the lie of the
 * land, which no agent made or changes, not news from another agent.
 */
function rockAround(s: Sim, i: number, a?: Agent): number {
  const { grid, rock } = s;
  const cx = i % grid.w;
  const cy = (i / grid.w) | 0;
  const r = DIG.openR;
  let n = 0;
  for (let y = cy - r; y <= cy + r; y++)
    for (let x = cx - r; x <= cx + r; x++) {
      if (!grid.inBounds(x, y)) n++;
      else {
        const k = grid.idx(x, y);
        if ((a ? a.mind.knownRock[k] : rock[k]) === 1) n++;
      }
    }
  return n;
}

const openGround = (s: Sim, i: number, a?: Agent) => rockAround(s, i, a) <= DIG.openRock;

function rememberedRubble(s: Sim, a: Agent, i: number): number {
  const t = a.mind.rubbleAt[i];
  return t > 0 && s.tick - t <= KNOW.rubbleAge ? a.mind.seenRubble[i] : 0;
}

function rememberedWear(s: Sim, a: Agent, i: number): number {
  const t = a.mind.wearAt[i];
  if (t <= 0) return 0;
  const fades = Math.floor((s.tick - t) / TRACE_EVERY);
  return a.mind.seenWear[i] * WEAR_FADE ** fades;
}

function knownFree(s: Sim, a: Agent, i: number): boolean {
  const x = i % s.grid.w;
  const y = (i / s.grid.w) | 0;
  if (s.fleets.some((f) => Math.abs(x - f.base.x) <= REACH.base && Math.abs(y - f.base.y) <= REACH.base)) return true;
  for (const d of a.known.keys())
    if (Math.abs(x - d.x) <= d.r + 1 && Math.abs(y - d.y) <= d.r + 1) return true;
  return false;
}

function knownExposed(s: Sim, a: Agent, i: number): boolean {
  const x = i % s.grid.w;
  const y = (i / s.grid.w) | 0;
  return DIRS.some(([dx, dy]) => {
    const nx = x + dx;
    const ny = y + dy;
    if (!s.grid.inBounds(nx, ny)) return false;
    const k = s.grid.idx(nx, ny);
    return a.mind.seen[k] && a.mind.knownRock[k] === 0;
  });
}

const openCellsByWorld = new WeakMap<Sim, number[]>();
function allOpen(s: Sim): number[] {
  let out = openCellsByWorld.get(s);
  if (!out) {
    out = [];
    for (let i = 0; i < s.grid.size; i++) if (s.rock[i] !== 1 && openGround(s, i)) out.push(i);
    openCellsByWorld.set(s, out);
  }
  return out;
}

/**
 * Open-ground cells the digger knows of, evaluated on its own map. Where the mission charted the hard rock
 * (`Level.surveyed`), open ground follows from that survey, a prior every agent starts with, so the spoil
 * chambers count before anyone has looked into them. Without it, a worker that has only walked the canyon
 * knows no open ground but the road's mouth, drops there on tight ground, and the next digger digs it again.
 * Elsewhere, only ground it has seen.
 */
function openCells(s: Sim, a: Agent): number[] {
  const out: number[] = [];
  if (s.level.surveyed) {
    for (const i of allOpen(s)) if (a.mind.knownRock[i] !== 1) out.push(i);
    return out;
  }
  if (surveyed(s, a)) {
    for (const i of allOpen(s)) if (a.mind.seen[i] && a.mind.knownRock[i] !== 1) out.push(i);
    return out;
  }
  for (const i of a.mind.seenCells) if (a.mind.knownRock[i] !== 1 && openGround(s, i, a)) out.push(i);
  return out;
}

/**
 * 'clear': the open ground a loaded digger heads for, from the rock it knows of: the nearest by
 * walking, off worn paths and away from rubble already dropped there, or -1 if none can be reached.
 */
function openDest(s: Sim, a: Agent): number {
  const here = s.grid.idx(a.x, a.y);
  const f = cellField(s, here, false).f;
  // Already on open ground with nowhere to drop beside it: look a little farther off.
  const near = openGround(s, here, a) ? 4 : 0;
  let best = -1;
  let bv = Infinity;
  for (const i of openCells(s, a)) {
    if (f[i] >= UNREACHED || f[i] < near || knownFree(s, a, i) || rememberedWear(s, a, i) >= WORN) continue;
    // A spoil heap with room left will do; it is walked to by the open ground beside it.
    if (a.mind.knownRock[i] === 2 && (rememberedRubble(s, a, i) + a.load > capAt(s, a, i) || !knownExposed(s, a, i))) continue;
    const v = f[i] + 2 * Math.sqrt(around(s, a, i)) + roll(s, a) * 3;
    if (v < bv) [best, bv] = [i, v];
  }
  return best;
}

/** Ground walked this much (roughly that many hauler passes, fading) counts as a worn path. */
export const WORN = 3;
/** Path wear fades by this factor every TRACE_EVERY ticks: it halves in about 40 s. */
const WEAR_FADE = 0.983;

/** Label piles: rubble cells that touch, diagonals included. Worked out again only when a cell gains or loses all its rubble. */
function piles(s: Sim): Int32Array {
  if (s.pileAt === s.pileV) return s.pile;
  s.pileAt = s.pileV;
  const { grid, rock, pile } = s;
  pile.fill(-1);
  let n = 0;
  const q: number[] = [];
  for (let i = 0; i < grid.size; i++) {
    if (rock[i] !== 2 || pile[i] >= 0) continue;
    pile[i] = n;
    q.push(i);
    while (q.length) {
      const j = q.pop()!;
      const x = j % grid.w;
      const y = (j / grid.w) | 0;
      for (const [dx, dy] of DIRS) {
        if (!grid.inBounds(x + dx, y + dy)) continue;
        const k = grid.idx(x + dx, y + dy);
        if (rock[k] === 2 && pile[k] < 0) {
          pile[k] = n;
          q.push(k);
        }
      }
    }
    n++;
  }
  return pile;
}

/** Rubble the digger can see, summed by pile. This is all it judges a pile's size by. */
function visiblePiles(s: Sim, a: Agent): Map<number, number> {
  const pile = piles(s);
  const out = new Map<number, number>();
  for (const [dx, dy] of visionOffsets(vision(a))) {
    const x = a.x + dx;
    const y = a.y + dy;
    if (!s.grid.inBounds(x, y)) continue;
    const i = s.grid.idx(x, y);
    if (s.rock[i] === 2) out.set(pile[i], (out.get(pile[i]) ?? 0) + s.rubble[i]);
  }
  return out;
}

const touching = (s: Sim, a: Agent, i: number) =>
  Math.max(Math.abs(a.x - (i % s.grid.w)), Math.abs(a.y - ((i / s.grid.w) | 0))) === 1;

/** A rubble cell with open ground next to it, where a digger could stand to work it. */
function exposed(s: Sim, i: number): boolean {
  const x = i % s.grid.w;
  const y = (i / s.grid.w) | 0;
  for (const [dx, dy] of DIRS) if (s.grid.inBounds(x + dx, y + dy) && !s.rock[s.grid.idx(x + dx, y + dy)]) return true;
  return false;
}

/**
 * Rubble within DIG.denseR of cell i, counting only cells the digger can see. This is how thick the
 * rubble lies there, as far as that digger can tell.
 */
function around(s: Sim, a: Agent, i: number): number {
  const { grid, rock, rubble } = s;
  const cx = i % grid.w;
  const cy = (i / grid.w) | 0;
  const vr = vision(a) + 0.5;
  const r = DIG.denseR;
  let n = 0;
  for (let y = cy - r; y <= cy + r; y++)
    for (let x = cx - r; x <= cx + r; x++) {
      if (!grid.inBounds(x, y) || Math.hypot(x - a.x, y - a.y) > vr) continue;
      const k = grid.idx(x, y);
      if (rock[k] === 2) n += rubble[k];
    }
  return n;
}

/** Whether pile p has a cell in sight worth working. */
function hasWorth(s: Sim, a: Agent, p: number, worth: (i: number) => boolean): boolean {
  for (const [dx, dy] of visionOffsets(vision(a))) {
    const x = a.x + dx;
    const y = a.y + dy;
    if (!s.grid.inBounds(x, y)) continue;
    const i = s.grid.idx(x, y);
    if (s.rock[i] === 2 && s.pile[i] === p && exposed(s, i) && worth(i)) return true;
  }
  return false;
}

/**
 * Where an empty digger goes to work: the nearest workable cell of the biggest pile it can see.
 * Bigger piles pull harder, but only piles in sight count, so a small pile out of sight of the
 * main blockage is the biggest thing a digger near it knows of. It leaves alone the pile it just
 * dropped onto, so it does not undo its own work.
 */
function pickupGoal(s: Sim, a: Agent): number {
  const sizes = visiblePiles(s, a);
  const pile = s.pile;
  const skip = a.dropped >= 0 && s.rock[a.dropped] === 2 ? pile[a.dropped] : -2;
  const sparse = cfgOf(s, a).drop !== 'heap';
  // Rubble worth taking: unless heaping, only where it lies thick, or on ground haulers walk.
  // 'clear': only where the ground is tight. In open ground haulers can walk round a pile.
  const thick = cfgOf(s, a).drop === 'carry' ? DIG.carryPick : DIG.pickDense;
  // Walled in, with no free ground to step to (rubble, or another agent, all round): it digs itself
  // out through the thinnest rubble beside it, whatever its rule, even a pile it dropped on itself.
  if (DIRS.every(([dx, dy]) => !s.grid.canStep(s.rock, a.x, a.y, dx, dy) || s.occ[s.grid.idx(a.x + dx, a.y + dy)] > 0)) {
    let out = -1;
    for (const [dx, dy] of DIRS) {
      if (!s.grid.inBounds(a.x + dx, a.y + dy)) continue;
      const k = s.grid.idx(a.x + dx, a.y + dy);
      if (s.rock[k] === 2 && (out < 0 || s.rubble[k] < s.rubble[out])) out = k;
    }
    if (out >= 0) return out;
  }
  const rule = cfgOf(s, a).drop === 'clear'
    ? (i: number) => !openGround(s, i, a)
    : (i: number) => !sparse || s.wear[i] >= WORN || around(s, a, i) >= thick;
  // Ore under rubble glints through it to a digger close enough to see it: that rubble is worth working, whatever the rule.
  const worth = s.buried.length ? (i: number) => oreBelow(s, i) || rule(i) : rule;
  let bestPile = -1;
  let bestSize = 0;
  for (const [p, n] of sizes)
    if (p !== skip && n > bestSize && (!sparse || hasWorth(s, a, p, worth))) [bestPile, bestSize] = [p, n];
  if (bestPile < 0) return -1;
  // A worker digs because it is cut off, so rubble it sees across the blockage is on the far side, where it
  // cannot go. It works only rubble it can walk up to on its own map. Without this, a thin patch on the far
  // side pulls it back and forth: it turns toward it, loses sight of it, takes up the near rubble, sees it again.
  const f = a.worker ? cellField(s, s.grid.idx(a.x, a.y), false).f : null;
  const reach = (i: number) => {
    if (!f) return true;
    const x = i % s.grid.w;
    const y = (i / s.grid.w) | 0;
    for (const [dx, dy] of DIRS) if (s.grid.inBounds(x + dx, y + dy) && f[s.grid.idx(x + dx, y + dy)] < UNREACHED) return true;
    return false;
  };
  let best = -1;
  let bd = Infinity;
  for (const [dx, dy] of visionOffsets(vision(a))) {
    const x = a.x + dx;
    const y = a.y + dy;
    if (!s.grid.inBounds(x, y)) continue;
    const i = s.grid.idx(x, y);
    if (s.rock[i] !== 2 || pile[i] !== bestPile || !exposed(s, i) || !worth(i) || !reach(i)) continue;
    const d = (DIG.pick === 'thin' ? s.rubble[i] * 4 : 0) + dx * dx + dy * dy + roll(s, a) * 0.5;
    if (d < bd) [best, bd] = [i, d];
  }
  return best;
}

/**
 * Whether a loaded digger may drop on cell i, and if so the size of the pile it would join (0 for
 * fresh ground), else -1. It drops on open ground (or a pile cell with room) a short way from where
 * it took the load, never against solid rock, and never onto or next to a pile it can see holding
 * more than the pile limit. That last rule stops diggers carrying rubble back to the big blockage,
 * while still letting them move it from one small pile to another. Nor does it drop on a pile it
 * recently took from, or within a cell of where it took (DIG.recall), so it never carries the same
 * rubble back and forth.
 */
function dropOk(s: Sim, a: Agent, i: number, sizes: Map<number, number>): number {
  const { grid, rock, rubble } = s;
  const x = i % grid.w;
  const y = (i / grid.w) | 0;
  // Only ground it has seen for itself.
  if (!mind(s).seen[i] || s.free[i] || s.occ[i] || rock[i] === 1 || oreUnder(s, i) || oreBelow(s, i)) return -1;
  // Ground worn into a path by haulers is where the work goes on, so keep it clear.
  if (cfgOf(s, a).avoidPaths && s.wear[i] >= WORN) return -1;
  if (a.from >= 0 && Math.hypot(x - (a.from % grid.w), y - ((a.from / grid.w) | 0)) < DIG.dropMin) return -1;
  if (rock[i] === 2 && (rubble[i] + a.load > capAt(s, a, i) || !exposed(s, i))) return -1;
  const pile = piles(s);
  const fromPile = a.from >= 0 && rock[a.from] === 2 ? pile[a.from] : -2;
  const tookPiles = new Set<number>();
  for (const t of a.took) {
    // Not back where it took from, even once that spot has been dug clear.
    if (Math.max(Math.abs(x - (t % grid.w)), Math.abs(y - ((t / grid.w) | 0))) <= 1) return -1;
    if (rock[t] === 2) tookPiles.add(pile[t]);
  }
  let join = 0;
  const check = (k: number) => {
    // Never onto the rubble over buried ore, which it would only have to dig again.
    if (oreBelow(s, k)) return false;
    if (rock[k] !== 2) return true;
    const n = sizes.get(pile[k]) ?? rubble[k];
    // 'clear' drops only on open ground, away from any blockage, so a spoil heap there may grow past the limit.
    const limit = cfgOf(s, a).drop === 'clear' ? Infinity : cfgOf(s, a).pileLimit;
    if (pile[k] === fromPile || tookPiles.has(pile[k]) || n > limit) return false;
    join = Math.max(join, n);
    return true;
  };
  if (!check(i)) return -1;
  for (const [dx, dy] of DIRS) {
    if (!grid.inBounds(x + dx, y + dy)) return -1;
    const k = grid.idx(x + dx, y + dy);
    if (rock[k] === 1 || !check(k)) return -1;
  }
  return join;
}

/**
 * The best place in reach to drop a load, or -1 if there is none. With the 'carry' rule only places with
 * little rubble around them count, the sparsest first, unless `anywhere` (it has carried too long).
 */
function dropGoal(s: Sim, a: Agent, anywhere = false): number {
  const sizes = visiblePiles(s, a);
  const spread = cfgOf(s, a).drop === 'spread';
  const clear = cfgOf(s, a).drop === 'clear';
  const sparse = cfgOf(s, a).drop === 'carry' || clear;
  // 'carry': the digger judges the ground around itself, and drops beside itself once it is thin.
  // 'clear': once it is thin and the rock has opened out.
  const here = s.grid.idx(a.x, a.y);
  if (sparse && !anywhere && (clear ? !openGround(s, here, a) : around(s, a, here) >= DIG.dropDense)) return -1;
  const offs = sparse ? DIRS : visionOffsets(Math.min(DIG.dropReach, vision(a)));
  let best = -1;
  let bv = -Infinity;
  for (const [dx, dy] of offs) {
    const x = a.x + dx;
    const y = a.y + dy;
    if (!s.grid.inBounds(x, y) || (!dx && !dy)) continue;
    const i = s.grid.idx(x, y);
    const join = dropOk(s, a, i, sizes);
    if (join < 0 || (clear && !anywhere && !openGround(s, i, a))) continue;
    let v: number;
    if (clear) {
      v = -around(s, a, i) - 4 * rockAround(s, i, a) + roll(s, a) * 2;
    } else if (sparse || spread) {
      v = -around(s, a, i) + roll(s, a) * 2;
    } else v = (DIG.gather ? join : 0) + roll(s, a) * 2;
    if (v > bv) [best, bv] = [i, v];
  }
  return best;
}

/**
 * The 'carry' rule: one step farther (by walking distance) from where the load was taken, toward the
 * side with less rubble. False when no step leads farther away.
 */
function carryAway(s: Sim, a: Agent): 'moved' | 'blocked' | 'none' {
  if (a.from < 0) return 'none';
  // Rubble cannot be walked, so measure walking distance from open ground next to the pickup.
  const fx = a.from % s.grid.w;
  const fy = (a.from / s.grid.w) | 0;
  let src = -1;
  const moves = mind(s).moves;
  for (const [dx, dy] of DIRS) {
    if (!s.grid.inBounds(fx + dx, fy + dy)) continue;
    const k = s.grid.idx(fx + dx, fy + dy);
    if (!s.rock[k] && moves[k]) {
      src = k;
      break;
    }
  }
  if (src < 0) return 'none';
  const f = cellField(s, src, false).f;
  const cur = f[s.grid.idx(a.x, a.y)];
  const c: { dx: number; dy: number; v: number }[] = [];
  for (const [dx, dy] of DIRS) {
    if (!s.grid.canStep(s.rock, a.x, a.y, dx, dy)) continue;
    const j = s.grid.idx(a.x + dx, a.y + dy);
    if (f[j] <= cur || f[j] >= UNREACHED) continue;
    // 'clear' leans toward the side where the rock opens out.
    const tight = cfgOf(s, a).drop === 'clear' ? 2 * rockAround(s, j, a) : 0;
    c.push({ dx, dy, v: around(s, a, j) + tight + (dirIndex(dx, dy) === a.heading ? -3 : 0) + roll(s, a) * 2 });
  }
  if (!c.length) return 'none';
  c.sort((p, q) => p.v - q.v);
  let blocker: Agent | undefined;
  for (const m of c) {
    const res = tryMove(s, a, m.dx, m.dy);
    if (res.ok) {
      a.blocked = 0;
      a.heading = dirIndex(m.dx, m.dy);
      return 'moved';
    }
    blocker ??= res.blocker;
  }
  handleBlocked(s, a, blocker);
  return 'blocked';
}

/**
 * A digger hunts for rubble, takes a load from the biggest pile it can see, and carries it a short
 * way to drop it. The piles it leaves are what other diggers react to: work, left in the
 * environment, steering later work. That is stigmergy, and no digger signals anything.
 */
function actDigger(s: Sim, a: Agent) {
  const def = ROLES[a.role];
  if (a.state === 'dump') {
    a.cd = def.loadedStride;
    dumpLoad(s, a);
    return;
  }
  a.cd = def.stride;
  const goal = pickupGoal(s, a);
  if (goal >= 0 && touching(s, a, goal)) {
    a.state = 'dig';
    a.goal = goal;
    // 'clear' trips are long, so it remembers every spot it digs, to come back to after a drop.
    if (cfgOf(s, a).drop === 'clear') a.work = goal;
    takeRubble(s, a, goal);
    if (a.load >= a.limit || (!s.rubble[goal] && cfgOf(s, a).drop !== 'clear')) startDump(a);
    return;
  }
  // 'clear' trips are long, so a part load goes on to the next rubble in sight before setting off.
  if (a.load && (cfgOf(s, a).drop !== 'clear' || goal < 0 || a.carried++ > 2 * DIG.dropReach)) {
    a.carried = 0;
    startDump(a);
    return;
  }
  a.state = 'forage';
  a.goal = goal;
  if (goal >= 0) a.work = goal;
  else if (DIG.remember && a.work >= 0) {
    // Nothing in sight: go back to where it last found rubble, its own memory, and look again there.
    const w = a.work;
    if (Math.max(Math.abs(a.x - (w % s.grid.w)), Math.abs(a.y - ((w / s.grid.w) | 0))) <= 1 ||
      travel(s, a, (force) => cellField(s, w, force)) === 'none') a.work = -1;
    return;
  }
  if (goal < 0 || travel(s, a, (force) => cellField(s, goal, force)) === 'none') {
    // A worker that dug because it was cut off looks for the rubble on its way, not anywhere tight.
    if (a.worker && a.cut && towardBlockage(s, a)) return;
    if (roll(s, a) < 0.15) a.heading = (a.heading + (roll(s, a) < 0.5 ? 1 : 7)) % 8;
    wander(s, a, cfgOf(s, a).drop === 'clear' ? tightOutlook(s, a) : outlook(s, a));
  }
}

/**
 * 'clear': with no rubble in sight, a digger searches where rubble would be in the way, keeping to
 * tight ground and mostly on in the direction it was going. It reads only the rock around it.
 */
function tightOutlook(s: Sim, a: Agent): number[] {
  const opts: { k: number; sc: number }[] = [];
  for (let k = -3; k <= 4; k++) {
    const [dx, dy] = DIRS[(a.heading + k + 8) % 8];
    const x = a.x + 3 * dx;
    const y = a.y + 3 * dy;
    const tight = s.grid.inBounds(x, y) && a.mind.knownRock[s.grid.idx(x, y)] !== 1 && !openGround(s, s.grid.idx(x, y), a);
    opts.push({ k, sc: (tight ? 3 : 0) - Math.abs(k) * 0.5 + roll(s, a) * 1.5 });
  }
  return opts.sort((p, q) => q.sc - p.sc).map((o) => o.k);
}

function startDump(a: Agent) {
  a.state = 'dump';
  a.goal = -1;
}

function takeRubble(s: Sim, a: Agent, i: number) {
  const x = i % s.grid.w;
  const y = (i / s.grid.w) | 0;
  if (!s.trace.moved) moment(s, 'dug', `${agentLabel(a)} started moving rubble at (${x},${y})`);
  if (!a.load) a.limit = loadLimit(s, a);
  const take = Math.min(DIG.rate, s.rubble[i], a.limit - a.load);
  s.rubble[i] -= take;
  a.load += take;
  if (faultMask(s)[i]) a.loadIn += take;
  a.from = i;
  if (a.took[a.took.length - 1] !== i) {
    a.took.push(i);
    if (a.took.length > DIG.recall) a.took.shift();
  }
  s.trace.moved += take;
  // Rubble on top of a pile is what diggers dropped there last, so a pickup takes that first.
  const again = Math.min(take, s.handled[i]);
  s.handled[i] -= again;
  s.trace.fresh += take - again;
  if (!s.rubble[i]) clearCell(s, i);
}

function dumpLoad(s: Sim, a: Agent) {
  a.carried++;
  const sparse = cfgOf(s, a).drop === 'carry' || cfgOf(s, a).drop === 'clear';
  const tired = a.carried >= (cfgOf(s, a).drop === 'clear' ? DIG.clearMax : DIG.carryMax);
  // Carried twice too long (a drop spot it cannot reach, say): stop looking and put it down here.
  const stuck = a.carried >= 2 * (cfgOf(s, a).drop === 'clear' ? DIG.clearMax : DIG.carryMax);
  // Rubble on every side, no step to take at all: no drop spot is in reach and waiting will not help.
  const walled = !s.grid.moveBits(s.rock, a.x, a.y);
  if (stuck || walled) a.goal = -1;
  else if (a.goal < 0 || dropOk(s, a, a.goal, visiblePiles(s, a)) < 0) a.goal = dropGoal(s, a, tired);
  if (a.goal < 0 && cfgOf(s, a).drop === 'clear' && !tired && !stuck && !walled) {
    // Not on open ground yet: head for the nearest it knows of.
    if (
      a.dest < 0 || !a.mind.seen[a.dest] ||
      rememberedRubble(s, a, a.dest) + a.load > capAt(s, a, a.dest) ||
      rememberedWear(s, a, a.dest) >= WORN
    ) a.dest = openDest(s, a);
    if (a.dest >= 0 && travel(s, a, (force) => cellField(s, a.dest, force)) !== 'none') return;
    a.dest = -1;
  }
  if (a.goal < 0 && sparse && !tired && !walled) {
    // Still among thick rubble: carry it farther from where it came from.
    const res = carryAway(s, a);
    if (res !== 'none') return;
    // 'clear' never settles for tight ground here: that rubble would be in the way, and dug again. With no
    // open spot beside it, it moves on and, on open ground, looks a little farther off (openDest). Only a
    // digger carrying too long, or walled in, drops on tight ground (below).
    a.goal = dropGoal(s, a, cfgOf(s, a).drop !== 'clear');
  }
  if (a.goal < 0) {
    // Nowhere in reach to drop: move on and look again.
    if (roll(s, a) < 0.3) a.heading = (roll(s, a) * 8) | 0;
    if (!stuck && !walled && (wander(s, a, [0, 1, -1, 2, -2, 3, -3, 4]) || !tired)) return;
    // Carried too long with nowhere to go: put it down on the roomiest cell beside it. Never back where it
    // took it from, or a digger walled in would dig the same cell over and over and never get out.
    let best = -1;
    for (const [dx, dy] of DIRS) {
      if (!s.grid.inBounds(a.x + dx, a.y + dy)) continue;
      const k = s.grid.idx(a.x + dx, a.y + dy);
      // Carried twice too long, or walled in on what is the road anyway, a worn path will do too.
      if (s.rock[k] === 1 || s.occ[k] || s.free[k] || oreUnder(s, k) || (cfgOf(s, a).avoidPaths && !stuck && !walled && s.wear[k] >= WORN) || (s.rock[k] === 2 && s.rubble[k] + a.load > DIG.cellCap)) continue;
      // Walled in, it piles the load on the fullest cell with room, so the thin ones open into a way out.
      const back = Number(k === a.from) - Number(best === a.from);
      const fuller = walled ? s.rubble[k] > s.rubble[best] : s.rubble[k] < s.rubble[best];
      const better = best < 0 || back < 0 || (back === 0 && fuller);
      if (better) best = k;
    }
    if (best >= 0) dropRubble(s, a, best);
    else if (!wander(s, a, [0, 1, -1, 2, -2, 3, -3, 4])) dropSome(s, a);
    return;
  }
  const i = a.goal;
  if (touching(s, a, i)) {
    dropRubble(s, a, i);
    return;
  }
  if (travel(s, a, (force) => cellField(s, i, force)) === 'none') a.goal = -1;
}

/**
 * Walled in, and no cell beside it has room for the whole load: put down what the roomiest one will take
 * and keep the rest, so its hands are free to dig its way out. Without this it would stand there for good.
 */
function dropSome(s: Sim, a: Agent) {
  let best = -1;
  let room = 0;
  for (const [dx, dy] of DIRS) {
    if (!s.grid.inBounds(a.x + dx, a.y + dy)) continue;
    const k = s.grid.idx(a.x + dx, a.y + dy);
    if (s.rock[k] === 1 || s.occ[k] || s.free[k] || oreUnder(s, k)) continue;
    const r = capAt(s, a, k) - s.rubble[k];
    if (r > room) [best, room] = [k, r];
  }
  if (best < 0) return;
  const keep = a.load - Math.min(a.load, room);
  const keepIn = Math.min(a.loadIn, keep);
  a.load -= keep;
  a.loadIn -= keepIn;
  dropRubble(s, a, best);
  if (!keep) return;
  a.load = keep;
  a.loadIn = keepIn;
  a.state = 'dump';
}

function dropRubble(s: Sim, a: Agent, i: number) {
  const x = i % s.grid.w;
  const y = (i / s.grid.w) | 0;
  if (!s.rock[i]) {
    let alone = true;
    for (const [dx, dy] of DIRS) if (s.grid.inBounds(x + dx, y + dy) && s.rock[s.grid.idx(x + dx, y + dy)] === 2) alone = false;
    if (alone) s.trace.newPiles++;
    s.rock[i] = 2;
    s.pileV++;
    s.terrainV++;
  }
  if (s.wear[i] >= WORN) s.trace.onPath++;
  s.trace.drops++;
  if (a.from >= 0) s.trace.carryDist += Math.hypot(x - (a.from % s.grid.w), y - ((a.from / s.grid.w) | 0));
  s.rubble[i] += a.load;
  s.handled[i] += a.load;
  // Across the edge of a fault zone, the load is a flow out of it, or back into it.
  if (faultMask(s)[i]) s.trace.carriedIn += a.load - a.loadIn;
  else s.trace.carriedOut += a.loadIn;
  a.load = 0;
  a.loadIn = 0;
  a.dropped = i;
  a.from = -1;
  a.carried = 0;
  a.dest = -1;
  a.goal = -1;
  a.state = 'forage';
}

/** A rubble cell is emptied: it becomes open ground for everyone. */
function clearCell(s: Sim, i: number) {
  s.rock[i] = 0;
  s.trace.cleared++;
  s.pileV++;
  s.terrainV++;
  if (s.buried.length) uncover(s);
}

// ---------------------------------------------------------------- cave-ins and the route

/** Open ground a cave-in may fall on: no rock, rubble, agent, base or deposit there. */
function fallable(s: Sim, x: number, y: number): boolean {
  if (!s.grid.inBounds(x, y)) return false;
  const i = s.grid.idx(x, y);
  return !s.rock[i] && !s.free[i] && !s.occ[i] && !s.agents.some((a) => a.x === x && a.y === y);
}

/**
 * This run's rockfalls, drawn from its seed with dice of their own: when each comes down, where along
 * the road, and whether it closes the road or leaves a gap two rows wide. The draw differs from run to
 * run; nothing about it is scripted.
 */
function drawFalls(level: Level, seed: number): Rockfall[] {
  const spec = level.rockfalls;
  if (!spec) return [];
  const r = mulberry32(seed ^ 0xfa11);
  const [zy0, zy1] = spec.rows;
  const between = ([lo, hi]: [number, number]) => lo + r() * (hi - lo);
  const out: Rockfall[] = [];
  // Falls stop a minute before the end, so the last one is not one nobody has time to answer.
  const last = (level.time - 60) * TPS;
  const [w0, w1] = spec.width ?? [2, 3];
  for (let t = Math.round(between(spec.first) * TPS); t <= last && out.length < (spec.count ?? Infinity); t += Math.round(between(spec.every) * TPS)) {
    const closes = r() < (out.length ? spec.close : spec.closeFirst);
    const w = w0 + ((r() * (w1 - w0 + 1)) | 0);
    const [sx0, sx1] = spec.spans[(r() * spec.spans.length) | 0];
    const x0 = sx0 + ((r() * (sx1 - sx0 - w + 2)) | 0);
    // A gap two rows wide, anywhere across the road.
    const gap0 = zy0 + ((r() * (zy1 - zy0)) | 0);
    out.push({ t, x0, x1: x0 + w - 1, y0: zy0, y1: zy1, units: spec.units, closes, gap0, gap1: closes ? -1 : gap0 + 1, ragged: spec.ragged ?? true });
  }
  // The big falls, each closing the road, drawn after the others so those come out as they always have.
  if (spec.closures) {
    const w = spec.closures.width;
    for (const win of spec.closures.at) {
      const t = Math.round(between(win) * TPS);
      const [sx0, sx1] = spec.spans[(r() * spec.spans.length) | 0];
      const x0 = sx0 + ((r() * (sx1 - sx0 - w + 2)) | 0);
      out.push({ t, x0, x1: x0 + w - 1, y0: zy0, y1: zy1, units: spec.units, closes: true, gap0: -1, gap1: -1, ragged: false });
    }
    out.sort((p, q) => p.t - q.t);
  }
  return out;
}

/**
 * The cells a rockfall fills: its core columns in every row (bar the gap), and in each row perhaps one
 * more cell either side, so no two falls look alike. The core is at least two columns wide, so a fall
 * that closes the road leaves no diagonal way through.
 */
function fallCells(s: Sim, f: Rockfall): number[] {
  const r = s.caveRand;
  const out: number[] = [];
  for (let y = f.y0; y <= f.y1; y++) {
    if (y >= f.gap0 && y <= f.gap1) continue;
    const left = f.ragged ? (r() * 2) | 0 : 0;
    const right = f.ragged ? (r() * 2) | 0 : 0;
    for (let x = f.x0 - left; x <= f.x1 + right; x++) if (s.grid.inBounds(x, y)) out.push(s.grid.idx(x, y));
  }
  return out;
}

/**
 * Agents under a rockfall scramble clear first, each to the nearest open cell outside the fall that it
 * can step to, so none is sealed in a pocket of its own inside the fall. One with nowhere to go stays,
 * and its cell is spared.
 */
function scramble(s: Sim, cells: Set<number>) {
  const inside = (x: number, y: number) => cells.has(s.grid.idx(x, y));
  for (const a of s.agents) {
    if (!inside(a.x, a.y)) continue;
    const start = s.grid.idx(a.x, a.y);
    const seen = new Set([start]);
    const queue = [start];
    for (let h = 0; h < queue.length; h++) {
      const i = queue[h];
      const x = i % s.grid.w;
      const y = (i / s.grid.w) | 0;
      if (!inside(x, y) && !s.occ[i]) {
        place(s, a, x, y);
        a.blocked = 0;
        break;
      }
      for (const [dx, dy] of DIRS) {
        if (!s.grid.canStep(s.rock, x, y, dx, dy)) continue;
        const j = s.grid.idx(x + dx, y + dy);
        if (!seen.has(j)) {
          seen.add(j);
          queue.push(j);
        }
      }
    }
  }
}

/**
 * A rockfall: a group of cells across the road fills with rubble at once, closing the way through or
 * leaving a gap. Agents under it scramble clear first; the cell of any that cannot is spared.
 */
function rockfall(s: Sim, f: Rockfall) {
  let cells = fallCells(s, f);
  // A fall meant to leave a gap must leave one. Nobody clears such a fall, since it cuts nobody off, so its
  // rubble stays; a later one landing beside it, with its gap in other rows, would close the road between
  // them. Then it lands, the same shape, at the nearest place along the canyon where a way stays open.
  // (While the road is already shut, by a big fall still being dug, it lands where it was drawn.)
  if (!f.closes && s.level.route && s.level.rockfalls && closesRoad(s, cells) && !closesRoad(s, [])) {
    const spans = s.level.rockfalls.spans;
    const shifts: number[] = [];
    for (const [a, b] of spans) for (let x0 = a; x0 + (f.x1 - f.x0) <= b; x0++) if (x0 !== f.x0) shifts.push(x0 - f.x0);
    shifts.sort((p, q) => Math.abs(p) - Math.abs(q) || p - q);
    const fit = shifts.find((dx) => !closesRoad(s, cells.map((i) => i + dx)));
    if (fit === undefined) return;
    cells = cells.map((i) => i + fit);
    f = { ...f, x0: f.x0 + fit, x1: f.x1 + fit };
  }
  scramble(s, new Set(cells));
  if (s.level.groundOre) shovePiles(s, new Set(cells));
  let units = 0;
  for (const i of cells) {
    if (!fallable(s, i % s.grid.w, (i / s.grid.w) | 0)) continue;
    s.rock[i] = 2;
    s.rubble[i] = f.units;
    units += f.units;
    if (faultMask(s)[i]) s.trace.fellIn += f.units;
  }
  s.trace.fell += units;
  s.trace.caveIns++;
  s.pileV++;
  s.terrainV++;
  moment(s, 'cave-in', `A rockfall dropped ${units} units across the canyon at x ${f.x0}–${f.x1}${f.closes ? '' : ', leaving a gap'}`);
  note(s, 'SYS', 'A rockfall in the canyon. Nobody is told; workers find out when they come to it.', 'w');
}

/** Whether rubble on these cells, with what already lies there, would leave no short way through (`Level.route`). */
function closesRoad(s: Sim, cells: number[]): boolean {
  const r = s.level.route!;
  const rock = new Uint8Array(s.grid.size);
  for (let i = 0; i < rock.length; i++) rock[i] = s.rock[i] ? 1 : 0;
  // Agents standing there scramble clear before it lands, so their cells fill too.
  for (const i of cells) if (s.grid.inBounds(i % s.grid.w, (i / s.grid.w) | 0) && !s.rock[i] && !s.free[i]) rock[i] = 1;
  const base = player(s).base;
  return s.grid.bfs(rock, r.x, r.y)[s.grid.idx(base.x, base.y)] > r.open;
}

/**
 * The ground gives way somewhere in a fault zone: a small heap of rubble drops onto open ground,
 * never onto an agent, the base or a deposit. Nobody is told; diggers find it when they see it.
 */
function caveIn(s: Sim) {
  const faults = s.level.faults!;
  const r = s.caveRand;
  const [x0, y0, x1, y1] = faults[(r() * faults.length) | 0];
  const open = (x: number, y: number) => fallable(s, x, y) && !oreUnder(s, s.grid.idx(x, y));
  const cx = x0 + ((r() * (x1 - x0 + 1)) | 0);
  const cy = y0 + ((r() * (y1 - y0 + 1)) | 0);
  if (!open(cx, cy)) return;
  let left = s.level.caveIn ?? 40;
  // Where it lands, worked out before any of it does.
  const heap = new Map<number, number>();
  const cells: [number, number][] = [[cx, cy]];
  while (left > 0 && cells.length) {
    const [x, y] = cells.shift()!;
    if (!open(x, y) || heap.has(s.grid.idx(x, y))) continue;
    const n = Math.min(left, DIG.caveCell);
    heap.set(s.grid.idx(x, y), n);
    left -= n;
    // Spread to a random neighbour next.
    const [dx, dy] = DIRS[(r() * 8) | 0];
    cells.push([x + dx, y + dy], [x - dx, y - dy]);
  }
  // Where rockfalls close the road on purpose (All Hands), a cave-in never closes it too: it does not come down.
  if (s.level.rockfalls && s.level.route && closesRoad(s, [...heap.keys()]) && !closesRoad(s, [])) return;
  for (const [i, n] of heap) {
    s.rock[i] = 2;
    s.rubble[i] = n;
    s.trace.fell += n;
    // A cave-in can spill past the edge of its zone; only what lands inside flows into the zone's stock.
    if (faultMask(s)[i]) s.trace.fellIn += n;
  }
  s.pileV++;
  s.terrainV++;
  s.trace.caveIns++;
  moment(s, 'cave-in', `The ground caved in at (${cx},${cy})`);
}

/** Sample the walk from base to the route point, and mark when the short way closes or opens. */
function sampleRoute(s: Sim) {
  const r = s.level.route!;
  const now = routeLength(s);
  const was = s.trace.route[s.trace.route.length - 1];
  s.trace.route.push(now);
  const open = (v: number) => v <= r.open;
  if (open(was) && !open(now)) moment(s, 'closed', `The short way was cut: the walk is now ${now >= UNREACHED ? 'impossible' : `${now} steps`}`);
  else if (!open(was) && open(now)) {
    moment(s, 'opened', `The short way reopened: ${now} steps`);
    note(s, 'SYS', 'The short way through is open again.', 'g');
  }
}

// ---------------------------------------------------------------- movement

function place(s: Sim, a: Agent, x: number, y: number) {
  const old = s.grid.idx(a.x, a.y);
  if (s.occ[old] === a.id) s.occ[old] = 0;
  a.x = x;
  a.y = y;
  a.movedAt = s.tick;
  const now = s.grid.idx(x, y);
  s.occ[now] = a.id;
  // Haulers on their way somewhere wear a path into the ground they walk. Nobody lays it to tell
  // anyone anything. A hauler with no route, wandering, follows no way, so wears none.
  if (s.hasRubble && a.role === 'hauler' && (a.carry || a.target)) s.wear[now] += 1;
  reveal(s, a);
  senseSites(s, a);
}

type MoveResult = { ok: true } | { ok: false; blocker?: Agent };

function tryMove(s: Sim, a: Agent, dx: number, dy: number): MoveResult {
  if (!s.grid.canStep(s.rock, a.x, a.y, dx, dy)) return { ok: false };
  const nx = a.x + dx;
  const ny = a.y + dy;
  const j = s.grid.idx(nx, ny);
  if (s.occ[j]) return { ok: false, blocker: s.byId.get(s.occ[j]) };
  place(s, a, nx, ny);
  return { ok: true };
}

function freeNeighbors(s: Sim, a: Agent): [number, number][] {
  const out: [number, number][] = [];
  for (const [dx, dy] of DIRS) {
    if (!s.grid.canStep(s.rock, a.x, a.y, dx, dy)) continue;
    const j = s.grid.idx(a.x + dx, a.y + dy);
    if (s.occ[j]) continue;
    out.push([dx, dy]);
  }
  return out;
}

function swapPlaces(s: Sim, a: Agent, b: Agent) {
  const ai = s.grid.idx(a.x, a.y);
  const bi = s.grid.idx(b.x, b.y);
  [a.x, a.y, b.x, b.y] = [b.x, b.y, a.x, a.y];
  s.occ[bi] = a.id;
  s.occ[ai] = b.id;
  b.blocked = 0;
  b.cd = Math.max(b.cd, 2);
  reveal(s, a); senseSites(s, a);
  reveal(s, b); senseSites(s, b);
}

/**
 * Push `b` one cell aside, away from `from`, to the free cell beside it farthest from `from`, and `from`
 * takes the cell it left: otherwise `b` could step straight back in before `from` moved, and the two would
 * go back and forth for good. A beacon planted in place is never moved. False if there is nowhere to push
 * it: agents never share a cell.
 */
function pushAside(s: Sim, b: Agent, from: Agent): boolean {
  if (planted(b)) return false;
  let best: [number, number] | null = null;
  let far = -1;
  for (const [dx, dy] of freeNeighbors(s, b)) {
    const v = Math.hypot(b.x + dx - from.x, b.y + dy - from.y);
    if (v > far) [best, far] = [[dx, dy], v];
  }
  if (!best) return false;
  const [bx, by] = [b.x, b.y];
  tryMove(s, b, best[0], best[1]);
  b.blocked = 0;
  const dx = bx - from.x;
  const dy = by - from.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) === 1 && tryMove(s, from, dx, dy).ok) from.heading = dirIndex(dx, dy);
  return true;
}

/** Step to a free cell beside it, drawn at random: how an agent gets out of a jam it cannot pass. */
function stepAway(s: Sim, a: Agent) {
  const f = freeNeighbors(s, a);
  if (!f.length) return;
  const [dx, dy] = f[(roll(s, a) * f.length) | 0];
  tryMove(s, a, dx, dy);
  a.blocked = 1;
}

/**
 * What an agent does when another agent stands in the cell it wants. Agents are machines: they never share a
 * cell, and pass one another only where Priority lets a loaded hauler past an empty agent.
 */
function handleBlocked(s: Sim, a: Agent, blocker: Agent | undefined) {
  a.blocked++;
  // Each side by its own fleet's aggression: a pushy agent outranks every agent of another fleet.
  const other = !!blocker && blocker.fleet !== a.fleet;
  if (other && pushy(s, a)) {
    // A pushy agent shoves another fleet's aside, if there is room beside it, and the agent it shoves loses
    // a moment. With nowhere to shove it, nobody moves.
    if (pushAside(s, blocker!, a)) {
      blocker!.cd += RIVAL.shove;
      a.blocked = 0;
      s.shoves++;
    }
    return;
  }
  // A guard of another fleet gives way to none of this fleet's agents, so one held up by it for a moment
  // steps aside, whatever its own right-of-way rule; otherwise the two could face each other for good.
  if (other && pushy(s, blocker!) && a.blocked >= 3) {
    stepAway(s, a);
    return;
  }
  const pol = cfgOf(s, a).policy;
  if (pol === 1 && a.blocked >= 4) {
    if (!SHUFFLE.yield || !blocker) stepAway(s, a);
    else {
      const [ax, ay] = DIRS[a.heading];
      const [bx, by] = DIRS[blocker.heading];
      if (ax * bx + ay * by <= 0) {
        a.yielding = {
          heading: a.heading,
          until: s.tick + SHUFFLE.yield * (1 + roll(s, a)),
          parked: false,
          state: a.state,
          target: a.target,
          goal: a.goal,
        };
        yieldStep(s, a);
      }
    }
  } else if (pol === 2 && blocker) {
    // The one pass: a loaded hauler gets by an empty agent, as if the empty one pulled over to let it through.
    if (a.carry && !blocker.carry && !planted(blocker)) {
      swapPlaces(s, a, blocker);
      a.blocked = 0;
      return;
    }
    const pa = other && pushy(s, a) ? PUSHY_RANK : rank(a);
    const pb = other && pushy(s, blocker) ? PUSHY_RANK : rank(blocker);
    // An agent of lower rank pulls aside for a higher one, when it is not busy loading ore.
    if (pa > pb && blocker.state !== 'mining' && pushAside(s, blocker, a)) {
      a.blocked = 0;
      return;
    }
    const [ax, ay] = DIRS[a.heading];
    const [bx, by] = DIRS[blocker.heading];
    // Equals meeting head on, or at an angle, or one stuck behind another that is stuck itself: the lower
    // id steps aside; after a short wait, either one does. Otherwise two meeting, or three in a ring each
    // wanting the next one's cell, would wait on each other for good. Anyone held up long steps aside too.
    const crossing = ax * bx + ay * by <= 0 || blocker.blocked >= 2;
    if ((pa === pb && crossing && (a.id < blocker.id || a.blocked >= 4)) || a.blocked >= 8) stepAway(s, a);
  }
}

/**
 * Shuffle right of way: an agent that gets no nearer its goal, blocked by others, soon gives up on that
 * path and plans another way round the agents it sees jamming it.
 * Exported so studies can change it; the game never does at run time. See docs/ontology.md.
 */
export const SHUFFLE = {
  /** Minimum retreat time before retrying a head-on jam, randomized up to twice this; 0 keeps one-step shuffling. */
  yield: 5 * TPS,
  /** Ticks without coming nearer its goal before it gives up on the path. 0 never gives up. */
  giveUp: 1 * TPS,
  /** How far ahead, in cells (and never past what it sees), it counts agents as part of the jam. */
  reach: 3,
  /** How long it keeps to the way round, in ticks, unless it arrives or changes goal first. */
  hold: 20 * TPS,
  /** It takes the way round only if it is at most this many times as long as the jammed one, plus slack cells. */
  stretch: 2,
  slack: 12,
};

function yieldStep(s: Sim, a: Agent): boolean {
  const y = a.yielding;
  if (!y) return false;
  if (
    cfgOf(s, a).policy !== 1 || s.tick >= y.until || a.state !== y.state ||
    a.target !== y.target || a.goal !== y.goal
  ) {
    a.yielding = null;
    a.blocked = 0;
    return false;
  }
  a.blocked = 1;
  a.cd = a.carry ? ROLES[a.role].loadedStride : ROLES[a.role].stride;
  // Backing off is still being held up: a worker's headway clock keeps running while it yields (heldUp).
  if (a.worker) a.headway.seen = s.tick;
  if (y.parked) return true;
  const [hx, hy] = DIRS[y.heading];
  const opts = freeNeighbors(s, a)
    .map(([dx, dy]) => ({ dx, dy, back: dx * hx + dy * hy, r: roll(s, a) }))
    .filter((m) => m.back <= 0);
  opts.sort((p, q) => q.back - p.back || p.r - q.r);
  const m = opts[0];
  if (m) {
    tryMove(s, a, m.dx, m.dy);
    a.heading = dirIndex(m.dx, m.dy);
    y.parked = m.back === 0;
  } else {
    // Face the retreat so agents behind can see a head-on conflict too.
    a.heading = (y.heading + 4) % 8;
  }
  return true;
}

/** The route to follow toward the goal of `base`: the way round a jam, while that holds, or `base` itself. */
function routeFor(s: Sim, a: Agent, base: Int16Array): Int16Array {
  const d = a.detour;
  if (!d) return base;
  if (d.base === base && s.tick < d.until && d.f[s.grid.idx(a.x, a.y)] !== UNREACHED) return d.f;
  a.detour = null;
  return base;
}

/**
 * Keep track of headway along the route being followed. On Shuffle, an agent that has come no nearer
 * its goal for SHUFFLE.giveUp looks for another way.
 */
function headway(s: Sim, a: Agent, route: Int16Array, base: Int16Array) {
  const h = a.headway;
  const v = route[s.grid.idx(a.x, a.y)];
  // A new route, or back on the road after doing something else: start counting again.
  const fresh = h.route !== route || s.tick - h.seen > TPS;
  h.seen = s.tick;
  if (fresh || v < h.best) {
    h.route = route;
    h.best = v;
    h.at = h.since = s.tick;
    return;
  }
  if (cfgOf(s, a).policy !== 1 || !SHUFFLE.giveUp || s.tick - h.at < SHUFFLE.giveUp) return;
  h.at = s.tick; // whether or not it finds a way round, it judges again only after another wait
  seekDetour(s, a, base);
}

/**
 * Plan a way to the goal of `base` that avoids the cells of the agents it sees ahead of it (nearer
 * the goal), on its own map. It takes it only if it is not much longer than the jammed way.
 */
function seekDetour(s: Sim, a: Agent, base: Int16Array) {
  const { grid } = s;
  const here = grid.idx(a.x, a.y);
  const cur = base[here];
  const R = Math.min(SHUFFLE.reach, vision(a));
  const jam = a.detour?.base === base ? [...a.detour.jam] : [];
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const x = a.x + dx;
      const y = a.y + dy;
      if (!grid.inBounds(x, y)) continue;
      const j = grid.idx(x, y);
      if (j === here || !s.occ[j] || s.occ[j] === a.id || base[j] >= cur) continue;
      if (!jam.includes(j)) jam.push(j);
    }
  }
  if (!jam.length) return;
  const goal = base.indexOf(0);
  if (goal < 0) return;
  // Its own map's steps, with every step into a jammed cell taken out.
  const moves = mind(s).moves.slice();
  for (const j of jam) {
    const x = j % grid.w;
    const y = (j / grid.w) | 0;
    for (let k = 0; k < 8; k++) {
      const [dx, dy] = DIRS[k];
      const px = x - dx;
      const py = y - dy;
      if (grid.inBounds(px, py)) moves[grid.idx(px, py)] &= ~(1 << k);
    }
  }
  const f = grid.bfsMoves(moves, goal % grid.w, (goal / grid.w) | 0);
  const v = f[here];
  if (v === UNREACHED || v > cur * SHUFFLE.stretch + SHUFFLE.slack) return;
  a.detour = { base, f, jam, until: s.tick + SHUFFLE.hold };
  s.detours++;
}

/**
 * Step downhill on a distance field. Returns 'none' when no neighbor is lower. On Shuffle, it may
 * follow a way round a jam instead (routeFor).
 */
function navStep(s: Sim, a: Agent, base: Int16Array): 'moved' | 'blocked' | 'none' {
  const field = routeFor(s, a, base);
  const res = stepOn(s, a, field);
  if (res === 'none' && field !== base) {
    // The way round leads nowhere now (rock found on it, or it was pushed off it): back to the road.
    a.detour = null;
    return navStep(s, a, base);
  }
  if (res !== 'none') headway(s, a, field, base);
  return res;
}

function stepOn(s: Sim, a: Agent, field: Int16Array): 'moved' | 'blocked' | 'none' {
  const cur = field[s.grid.idx(a.x, a.y)];
  const c: { dx: number; dy: number; v: number; r: number }[] = [];
  for (const [dx, dy] of DIRS) {
    if (!s.grid.canStep(s.rock, a.x, a.y, dx, dy)) continue;
    const v = field[s.grid.idx(a.x + dx, a.y + dy)];
    if (v < cur) c.push({ dx, dy, v, r: roll(s, a) });
  }
  if (!c.length) return 'none';
  c.sort((p, q) => p.v - q.v || p.r - q.r);
  let blocker: Agent | undefined;
  for (const m of c) {
    const res = tryMove(s, a, m.dx, m.dy);
    if (res.ok) {
      a.blocked = 0;
      a.aside = -1;
      a.heading = dirIndex(m.dx, m.dy);
      return 'moved';
    }
    blocker ??= res.blocker;
  }
  // An agent that has turned back (a new target, or a gap through rubble) may still face the way it
  // came. Face the way it wants to go, so right of way sees which way each agent is going.
  a.heading = dirIndex(c[0].dx, c[0].dy);
  // On Shuffle, an agent does not wait behind another when one step aside opens a way on.
  if (cfgOf(s, a).policy === 1 && blocker && sidestep(s, a, field, cur)) return 'moved';
  handleBlocked(s, a, blocker);
  return 'blocked';
}

/**
 * Step aside, when every step nearer the goal is blocked by an agent: to a free cell just as near, from
 * which a step nearer is free. Never straight back to the cell it last stepped aside from.
 */
function sidestep(s: Sim, a: Agent, field: Int16Array, cur: number): boolean {
  const { grid } = s;
  const open = (k: number) => !s.occ[k];
  const opts: { dx: number; dy: number; r: number }[] = [];
  for (const [dx, dy] of DIRS) {
    if (!grid.canStep(s.rock, a.x, a.y, dx, dy)) continue;
    const nx = a.x + dx;
    const ny = a.y + dy;
    const j = grid.idx(nx, ny);
    if (field[j] !== cur || j === a.aside || !open(j)) continue;
    let on = false;
    for (const [ex, ey] of DIRS) {
      if (!grid.canStep(s.rock, nx, ny, ex, ey)) continue;
      const k = grid.idx(nx + ex, ny + ey);
      if (field[k] < cur && k !== grid.idx(a.x, a.y) && open(k)) {
        on = true;
        break;
      }
    }
    if (on) opts.push({ dx, dy, r: roll(s, a) });
  }
  if (!opts.length) return false;
  const m = opts.reduce((p, q) => (q.r < p.r ? q : p));
  const here = grid.idx(a.x, a.y);
  if (!tryMove(s, a, m.dx, m.dy).ok) return false;
  a.aside = here;
  a.blocked = 0;
  a.heading = dirIndex(m.dx, m.dy);
  return true;
}

/** Try headings in the given order of offsets from the current heading. */
function wander(s: Sim, a: Agent, order: number[]): boolean {
  for (const k of order) {
    const h = (a.heading + k + 8) % 8;
    const [dx, dy] = DIRS[h];
    if (tryMove(s, a, dx, dy).ok) {
      a.heading = h;
      a.blocked = 0;
      return true;
    }
  }
  return false;
}

function lay(s: Sim, a: Agent, x: number, y: number, v: number) {
  const ph = fleetOf(s, a).ph;
  const i = s.grid.idx(x, y);
  ph[i] = Math.min(8, ph[i] + v);
}

// ---------------------------------------------------------------- fleets against each other (Contested Ground)

/**
 * Tunables for how fleets meet: guards, and keeping clear. Exported so studies can change them; the game
 * never does at run time. See docs/rival-fleets.md.
 */
export const RIVAL = {
  /** How far past the edge of the deposit it guards a guard treats another fleet's hauler as an intruder, in cells. */
  zone: 4,
  /** How long a guard may act on a radioed position before it goes stale. */
  sightingAge: 5 * TPS,
  /** Ticks a hauler pushed away by a guard is staggered for (a fresh push restarts it, it does not add up). */
  shove: 20,
  /** How many cells a guard pushes another fleet's hauler away from its deposit with one push. It follows and pushes again while the hauler is in its zone. */
  push: 1,
  /** Ticks a hauler a guard knocks a load out of loses, besides its load. */
  knock: 5,
  /** How long a hauler that keeps clear stays away from a deposit after it saw a guard there, or lost a load near it, in ticks. */
  avoid: 40 * TPS,
  /** How near a deposit, in cells past its edge, a guard counts as guarding it. */
  near: 3,
  /** On radio, an agent warns those in range of guards at a deposit at most this often, in ticks. */
  warnEvery: 5 * TPS,
  /** A hauler that keeps clear counts a deposit where it saw guards as this many cells further away. */
  detour: 40,
  /** A hauler that keeps clear follows no scent within this many cells of a deposit it is avoiding. */
  clear: 10,
  /** How strongly a guard walking back from a knock marks the way, per cell (a hauler lays 2.5 coming home loaded). */
  scent: 2.5,
};

/**
 * On radio, an agent that sees rivals working a deposit, or loses a load near one, says so to everyone
 * in range. A warning is a signal, like a radio report of ore; it is never relayed.
 */
function warnRivals(s: Sim, a: Agent, id: number) {
  if (cfgOf(s, a).comm !== 'radio') return;
  const r2 = reach(s, a) ** 2;
  let heard = 0;
  for (const b of s.agents)
    if (b !== a && b.fleet === a.fleet && (b.x - a.x) ** 2 + (b.y - a.y) ** 2 <= r2) {
      heard++;
      if ((b.rivals.get(id) ?? -Infinity) < s.tick) b.rivals.set(id, s.tick);
    }
  const f = fleetOf(s, a);
  f.pings.push({ x: a.x, y: a.y, t: s.tick, r: reach(s, a) });
  // The log keeps one warning per deposit every so often, not every repeat.
  if (s.tick - (f.warned.get(id) ?? -Infinity) >= WARN_LOG_TICKS) {
    f.warned.set(id, s.tick);
    const d = s.deposits.find((e) => e.id === id);
    if (d) note(s, agentLabel(a), `radioed: rivals at (${d.x},${d.y}). ${heard} in range heard it`, 'w', a.fleet);
  }
}

/** How often the chatter log repeats a fleet's warning of rivals at one deposit. */
const WARN_LOG_TICKS = 20 * TPS;

/**
 * The deposit a guard claims: of those it knows still have ore, the biggest it has seen (a deposit's size
 * shows to anyone who sees it), the nearest by its own route home among equals. It passes over one it can
 * see a guard of its fleet already holding (the one that came first keeps it), and with none left it knows
 * of, it has none: it goes looking for another. Ore knocked loose is not one.
 */
function guardPost(s: Sim, a: Agent): Deposit | null {
  const home = homeField(s).f;
  const vr = vision(a);
  const held = (d: Deposit) =>
    s.agents.some((g) => g.id < a.id && g.fleet === a.fleet && g.role === 'guard' && g.target === d && Math.hypot(g.x - a.x, g.y - a.y) <= vr);
  let best: Deposit | null = null;
  let key = [-1, Infinity];
  for (const [d, rep] of a.known) {
    if (!rep.has || d.dropped || held(d)) continue;
    const v = home[s.grid.idx(d.x, d.y)];
    if (v >= UNREACHED) continue;
    if (d.amt0 > key[0] || (d.amt0 === key[0] && v < key[1])) [best, key] = [d, [d.amt0, v]];
  }
  return best;
}

/** Ore knocked out of a hauler lies where it fell, as a small pile anyone may pick up. */
function dropOre(s: Sim, x: number, y: number, amt: number): Deposit {
  const pile = s.deposits.find((d) => d.dropped && d.x === x && d.y === y && d.amt > 0);
  if (pile) {
    pile.amt += amt;
    pile.amt0 += amt;
    return pile;
  }
  addDeposit(s, { x, y, r: 0, amt, dropped: true });
  const d = s.deposits[s.deposits.length - 1];
  s.loose.set(s.grid.idx(x, y), d);
  return d;
}

/** Ore a worker set down on All Hands (`Level.groundOre`): ordinary ground, kept clear of rubble, learned only by sight. */
const groundPile = (s: Sim, d: Deposit) => !!d.dropped && !!s.level.groundOre;
/** Whether ore lies on this cell, on a mission where ore on the ground keeps rubble off it. */
const oreUnder = (s: Sim, i: number) => !!s.level.groundOre && s.loose.has(i);

/** All Hands: a worker about to dig sets its load down where it stands, and remembers where, to fetch it later. */
function setDown(s: Sim, a: Agent) {
  const p = dropOre(s, a.x, a.y, a.carry);
  p.origin ??= a.mem ?? undefined;
  a.known.set(p, { has: true, t: s.tick, first: true, hop: 0 });
  s.trace.setDown += a.carry;
  a.stash = p;
  a.carry = 0;
}

/**
 * A rockfall is about to land on ore lying on the ground: the ore is pushed to the nearest open cell outside
 * it. It becomes a new pile there, so a worker that remembers the old one finds it gone when it looks, and
 * learns of the new one only by seeing it.
 */
function shovePiles(s: Sim, cells: Set<number>) {
  for (const [i, p] of [...s.loose]) {
    if (!cells.has(i) || p.amt <= 0) continue;
    const seen = new Set([i]);
    const queue = [i];
    let to = -1;
    for (let h = 0; h < queue.length && to < 0; h++) {
      const k = queue[h];
      const x = k % s.grid.w;
      const y = (k / s.grid.w) | 0;
      if (!cells.has(k) && !s.rock[k] && !s.loose.has(k)) to = k;
      for (const [dx, dy] of DIRS) {
        if (!s.grid.canStep(s.rock, x, y, dx, dy)) continue;
        const j = s.grid.idx(x + dx, y + dy);
        if (!seen.has(j)) {
          seen.add(j);
          queue.push(j);
        }
      }
    }
    if (to < 0) continue;
    const amt = p.amt;
    p.amt = 0;
    s.loose.delete(i);
    s.trace.deposits[p.id - 1].emptied = s.tick;
    const q = dropOre(s, to % s.grid.w, (to / s.grid.w) | 0, amt);
    q.origin ??= p.origin;
  }
}

/**
 * A guard carries nothing and claims a deposit: the biggest it knows of. A pushy fleet's guard pushes
 * other fleets' haulers away from it; a hostile fleet's guard also knocks the load out of a loaded one,
 * and the ore falls where it was knocked. The guard then walks straight back to its deposit, marking
 * the way with its fleet's scent if the fleet lays trails, so its fleet's haulers can find the loose ore.
 * Until it knows of a deposit it follows its fleet's trails out, or wanders.
 */
function actGuard(s: Sim, a: Agent) {
  a.cd = ROLES.guard.stride;
  // A deposit it can see has run dry is no longer worth guarding.
  const t0 = a.target;
  if (t0 && t0.amt <= 0 && Math.hypot(a.x - t0.x, a.y - t0.y) <= vision(a) + t0.r) a.known.set(t0, { has: false, t: s.tick, first: true, hop: 0 });
  if (!a.target || a.known.get(a.target)?.has === false || (a.state !== 'return' && !a.target.dropped && roll(s, a) < 0.05)) a.target = guardPost(s, a);
  const d = a.target;
  if (!d) {
    a.state = 'seek';
    if (cfgOf(s, a).comm === 'trails' && followTrail(s, a)) return;
    if (roll(s, a) < 0.3) a.heading = (a.heading + (roll(s, a) < 0.5 ? 1 : 7)) % 8;
    wander(s, a, [0, 1, -1, 2, -2, 3, -3, 4]);
    return;
  }
  const off = (x: number, y: number) => Math.max(Math.abs(x - d.x), Math.abs(y - d.y)) - d.r;
  if (a.state === 'return') {
    if (cfgOf(s, a).comm === 'trails') lay(s, a, a.x, a.y, RIVAL.scent);
    if (off(a.x, a.y) > 1) {
      if (goTo(s, a, d) === 'none') a.state = 'seek';
      return;
    }
    a.state = 'seek';
  }
  // The intruder nearest it: another fleet's hauler within the zone it claims. A loaded one is leaving:
  // a hostile guard knocks its load loose, a pushy one lets it go.
  const hostile = fleetOf(s, a).cfg.aggression === 'hostile';
  let prey: Agent | null = null;
  let targetReport: IntruderReport | null = null;
  let targetId = -1;
  let pd = Infinity;
  for (const [id, report] of a.mind.intruders) {
    if (
      s.tick - report.t > RIVAL.sightingAge || off(report.x, report.y) > (fleetOf(s, a).cfg.breed?.zone ?? RIVAL.zone) ||
      (report.carrying && !hostile)
    ) continue;
    const dd = Math.max(Math.abs(report.x - a.x), Math.abs(report.y - a.y));
    if (dd < pd) {
      targetReport = report;
      targetId = id;
      pd = dd;
    }
  }
  if (targetReport?.hop === 0 && targetReport.t === s.tick) {
    const seen = s.byId.get(targetId);
    if (
      seen?.fleet !== a.fleet && seen?.role === 'hauler' && seen.x === targetReport.x && seen.y === targetReport.y &&
      Math.hypot(seen.x - a.x, seen.y - a.y) <= sightOf(s, a, seen) && !(seen.carry > 0 && !hostile)
    ) prey = seen;
  }
  if (!targetReport) {
    // Nobody to see off: back to its deposit, then patrol around it.
    if (off(a.x, a.y) > 2) {
      if (goTo(s, a, d) === 'none') a.target = null;
      return;
    }
    if (roll(s, a) < 0.4) a.heading = (roll(s, a) * 8) | 0;
    wander(s, a, [0, 1, -1, 2, -2, 3, -3, 4]);
    return;
  }
  if (!prey) {
    if (pd > 0) {
      const i = s.grid.idx(targetReport.x, targetReport.y);
      travel(s, a, (force) => cellField(s, i, force));
    }
    return;
  }
  if (pd > 1) {
    // Close in: the free step that brings it nearest.
    const opts = DIRS.map(([dx, dy]) => ({ dx, dy, v: Math.max(Math.abs(prey!.x - a.x - dx), Math.abs(prey!.y - a.y - dy)) + roll(s, a) * 0.5 }))
      .sort((p, q) => p.v - q.v);
    for (const o of opts) if (tryMove(s, a, o.dx, o.dy).ok) return;
    return;
  }
  // Pushed or knocked, it was caught: on camouflage missions the guard now looks for its coat.
  caughtBy(s, a, prey);
  if (hostile && prey.carry > 0) {
    // Where colonies breed guards, a blow knocks out only so much: a heavy load loses part of it, a light one all.
    const force = fleetOf(s, a).cfg.breed?.force;
    const n = force ? Math.min(prey.carry, force) : prey.carry;
    const pile = dropOre(s, prey.x, prey.y, n);
    s.spilled += n;
    fleetOf(s, prey).lost += n;
    s.knocks++;
    if (s.knocks === 1) moment(s, 'knock', `${fleetOf(s, a).opponent ? 'A rival guard' : 'A guard of yours'} knocked ${n} ore out of ${agentLabel(prey)}`);
    // The log keeps one knock every so often, with the running total, not every one.
    if (s.tick - s.knockNoted >= WARN_LOG_TICKS / 2) {
      s.knockNoted = s.tick;
      note(s, rivalWho(s, a), `a guard knocked ${n} ore out of ${agentLabel(prey)} (${s.knocks} knock${s.knocks === 1 ? '' : 's'} so far, ${s.spilled} ore dropped)`, 'r', a.fleet);
    }
    // The hauler knows where it lost its load: near the deposit it was carrying from.
    if (prey.mem) {
      prey.rivals.set(prey.mem.id, s.tick);
      warnRivals(s, prey, prey.mem.id);
    }
    prey.carry -= n;
    if (force) prey.hurt += n;
    if (!prey.carry) prey.state = 'seek';
    prey.cd += RIVAL.knock;
    a.state = 'return';
    if (force) {
      // It stays by the ore it knocked loose, seeing off other fleets' haulers, unless a loaded one comes near.
      pile.knockedBy = a.fleet;
      a.target = pile;
      a.known.set(pile, { has: true, t: s.tick, first: true, hop: 0 });
    }
    if (cfgOf(s, a).comm === 'trails') lay(s, a, a.x, a.y, RIVAL.scent);
    return;
  }
  // Push it a cell away from the deposit, if there is room, and stagger it; the guard follows and pushes
  // again while it stays in the zone. A hauler pushed off the ore it was loading has to walk back in.
  let moved = 0;
  for (let k = 0; k < RIVAL.push; k++) {
    const p0 = prey;
    const away = DIRS.filter(([dx, dy]) => s.grid.canStep(s.rock, p0.x, p0.y, dx, dy))
      .map(([dx, dy]) => ({ dx, dy, v: off(p0.x + dx, p0.y + dy) }))
      .filter((o) => !s.occ[s.grid.idx(p0.x + o.dx, p0.y + o.dy)])
      .sort((p, q) => q.v - p.v)[0];
    if (!away || away.v <= off(p0.x, p0.y) || !tryMove(s, p0, away.dx, away.dy).ok) break;
    moved++;
  }
  // A push with nowhere to go (rock or agents behind the hauler) moves nobody, so it staggers nobody:
  // otherwise the guard, pushing again every turn, would hold the hauler frozen beside it for good.
  if (!moved) return;
  if (prey.state === 'mining' && off(prey.x, prey.y) > REACH.ore) prey.state = 'seek';
  prey.cd = Math.max(prey.cd, RIVAL.shove);
  s.shoves++;
}

/**
 * The deposits that hold most of the field: those at least half the size of the largest, not counting ore
 * knocked loose. On Contested Ground, the three on the centre line. Read from the trace, so the report can
 * use it after the run.
 */
export function isRich(all: DepositTrace[], d: DepositTrace): boolean {
  if (d.dropped) return false;
  const big = Math.max(...all.filter((x) => !x.dropped).map((x) => x.amt0));
  return d.amt0 * 2 >= big;
}

/** A rich deposit has just run out: note how the fleets stood, and where the guards were (Trace.richOut). */
function noteRichOut(s: Sim) {
  const live = liveRich(s);
  s.trace.richOut.push({
    t: s.tick,
    left: live.length,
    delivered: s.fleets.map((f) => f.delivered),
  });
}

/** The rich deposits that still hold ore. */
const liveRich = (s: Sim) => s.deposits.filter((d) => d.amt > 0 && isRich(s.trace.deposits, s.trace.deposits[d.id - 1]));

/** One stretch of a run between rich deposits running out: from tick `from` to `to`, with `left` of them holding ore. */
export interface RichPhase {
  from: number;
  to: number;
  left: number;
  /** Ore each fleet brought home in it, by fleet id. */
  delivered: number[];
  /** The most guards holding one of the rich deposits left at any sample in it. */
  guards: number;
}

/** A run against a rival fleet, cut where each rich deposit ran out (Trace.richOut). Empty when there is nothing to cut. */
export function richPhases(s: Sim): RichPhase[] {
  const rich = s.trace.deposits.filter((d) => !d.surfaced && isRich(s.trace.deposits, d)).length;
  const cuts = s.trace.richOut;
  // Ore that grows back runs out and refills over and over: no stretches to compare.
  if (!minesWithRival(s.level) || rich < 2 || !cuts.length || s.level.ore?.rule === 'regrow') return [];
  const starts = [{ t: 0, left: rich, delivered: s.fleets.map(() => 0) }, ...cuts];
  const g = s.trace.richGuards;
  return starts.map((p, i) => {
    const end = cuts[i] ?? { t: s.tick, delivered: s.fleets.map((f) => f.delivered) };
    const inside = g.slice(Math.ceil(p.t / TRACE_EVERY), Math.ceil(end.t / TRACE_EVERY)).filter((v) => v !== undefined);
    return { from: p.t, to: end.t, left: p.left, delivered: end.delivered.map((v, k) => v - p.delivered[k]), guards: Math.max(0, ...inside) };
  });
}

/** Who a rival's doings are logged under: RIVAL for a fleet the player does not set, otherwise the agent. */
const rivalWho = (s: Sim, a: Agent) => (fleetOf(s, a).opponent ? 'RIVAL' : agentLabel(a));

/**
 * What an agent sees of other fleets: which deposits it saw their agents working, by its own eyes. On
 * radio it warns its own fleet.
 */
function senseRivals(s: Sim, a: Agent) {
  const vr = vision(a);
  for (const r of s.agents) {
    if (r.fleet === a.fleet || Math.hypot(r.x - a.x, r.y - a.y) > vr) continue;
    if (r.role === 'hauler' && Math.hypot(r.x - a.x, r.y - a.y) <= sightOf(s, a, r)) {
      const report = { x: r.x, y: r.y, t: s.tick, hop: 0, carrying: r.carry > 0 };
      a.mind.intruders.set(r.id, report);
      if (cfgOf(s, a).comm === 'radio') broadcastIntruder(s, a, r.id, { ...report, hop: 1 });
    }
    if (r.role !== 'guard') continue;
    // Only deposits it knows of: a guard tells it nothing about ore it has never seen or heard of.
    for (const d of a.known.keys()) {
      if (Math.max(Math.abs(r.x - d.x), Math.abs(r.y - d.y)) > d.r + RIVAL.near) continue;
      const before = a.rivals.get(d.id) ?? -Infinity;
      a.rivals.set(d.id, s.tick);
      if (s.tick - before > RIVAL.warnEvery) warnRivals(s, a, d.id);
    }
  }
}

/** A hauler that keeps clear stays away from a deposit where it saw another fleet's agents, or lost a load, a short while ago. */
const shunned = (s: Sim, a: Agent, d: Deposit) =>
  cfgOf(s, a).contest === 'avoid' && s.fleets.length > 1 && s.tick - (a.rivals.get(d.id) ?? -Infinity) < RIVAL.avoid;

/** Whether a hauler that keeps clear is within `RIVAL.clear` cells of a deposit it is avoiding. */
const nearShunned = (s: Sim, a: Agent) =>
  cfgOf(s, a).contest === 'avoid' && s.deposits.some((d) => shunned(s, a, d) && Math.hypot(a.x - d.x, a.y - d.y) < d.r + RIVAL.clear);

// ---------------------------------------------------------------- scouts

function actScout(s: Sim, a: Agent) {
  a.cd = ROLES[a.role].stride;
  if (a.state === 'recruit') {
    // Walking a find home: as a trail on trails, or to the board, to upload it, when there is one.
    const toBoard = cfgOf(s, a).comm !== 'trails' && !!fleetOf(s, a).picture && cfgOf(s, a).board !== 'none';
    if (!toBoard) lay(s, a, a.x, a.y, 2.5);
    if (toBoard ? linked(s, a) : atBase(s, a)) {
      if (toBoard && !atBase(s, a)) syncBoard(s, a);
      a.state = 'explore';
      a.heading = (roll(s, a) * 8) | 0;
    } else goHome(s, a);
    return;
  }
  if (a.state === 'verify') {
    const d = a.target;
    const rep = d && a.known.get(d);
    if (!d || !rep?.has || cfgOf(s, a).comm !== 'trails') {
      a.state = 'explore';
      a.target = null;
      return;
    }
    if (!inArea(a, d)) {
      if (goTo(s, a, d) === 'none') {
        a.state = 'explore';
        a.target = null;
      }
      return;
    }
    // At the ore. A strong scent here means someone already walked it home; otherwise lay one.
    a.target = null;
    rep.walked = s.tick;
    if (fleetOf(s, a).ph[s.grid.idx(a.x, a.y)] >= FRESH_TRAIL) {
      a.state = 'explore';
      return;
    }
    a.state = 'recruit';
    lay(s, a, a.x, a.y, 2.5);
    moment(s, 'trail', `${agentLabel(a)} started a trail home from (${d.x},${d.y})`);
    note(s, agentLabel(a), `reached ${d.amt} ore at (${d.x},${d.y}), walking it home as a trail`, 's', a.fleet);
    return;
  }
  wander(s, a, outlook(s, a));
}

/** The five forward headings, best first, scored by how much ground it has not seen itself lies ahead. */
function outlook(s: Sim, a: Agent): number[] {
  const m = mind(s);
  const opts: { k: number; sc: number }[] = [];
  for (let k = -2; k <= 2; k++) {
    const h = (a.heading + k + 8) % 8;
    const [dx, dy] = DIRS[h];
    if (!s.grid.canStep(s.rock, a.x, a.y, dx, dy)) continue;
    let sc = 0;
    for (let i = 2; i <= 8; i++) {
      const x = a.x + dx * i;
      const y = a.y + dy * i;
      if (!s.grid.inBounds(x, y) || m.knownRock[s.grid.idx(x, y)]) {
        sc -= 0.4;
        continue;
      }
      // Ground nobody has told it of either: news of ground another scout covered steers it elsewhere.
      if (!m.seen[s.grid.idx(x, y)] && !m.heard[s.grid.idx(x, y)]) sc += 1;
    }
    sc += roll(s, a) * 2.2 + (k === 0 ? 1.6 : 0) - Math.abs(k) * 0.3;
    opts.push({ k, sc });
  }
  opts.sort((p, q) => q.sc - p.sc);
  return [...opts.map((o) => o.k), -3, 3, 4];
}

// ---------------------------------------------------------------- forgers (Lure)

/** The observer's count (no agent reads it): the player's haulers following a false trail out, empty-handed, right now. */
export const onLure = (s: Sim) =>
  s.agents.filter((a) => !a.fleet && a.role === 'hauler' && a.fooled && a.lead === 'trail' && !a.carry && !a.target).length;

/** For the map only (no agent reads it): a hauler a false trail has taken from work, on it or astray after it, until it next has ore in mind. */
export const misled = (a: Agent) => a.role === 'hauler' && a.fooled && !a.carry && !a.target;

/**
 * The observer's count (no agent reads it): the player's haulers a false trail has taken from work, on it or astray
 * after it, until each next has ore in mind or in hand. A hauler that has found ore again is no longer counted.
 */
function astray(s: Sim): number {
  let n = 0;
  for (const a of s.agents) {
    if (a.fleet || a.role !== 'hauler' || !a.fooled) continue;
    if (a.carry || a.target) a.fooled = false;
    else n++;
  }
  return n;
}

/** A forger's field of the other fleet's base, on its own map: which way is out, for that fleet's haulers. */
const outFields = new WeakMap<Agent, Field>();
function outField(s: Sim, a: Agent, v: Fleet): Int16Array {
  const f = plan(s, outFields.get(a) ?? null, v.base.x, v.base.y, false);
  outFields.set(a, f);
  return f.f;
}

/**
 * A forger (Lure, docs/lure.md) lays another fleet's scent so that fleet's haulers follow it out to nothing:
 * aggressive mimicry. It knows that fleet's base from before the run, as the mission's brief says, and smells that
 * fleet's scent within its own sight (an intercepted signal); everything else it knows is its own map. It goes to
 * the ground near that base, where trails start out, finds a cell of strong scent, and from there lays a false
 * branch outward, away from the real trail and from ore it knows of, stronger than the real scent so the branch
 * wins at the fork. It knows where it laid its own, so it branches only off the real scent.
 */
function actForger(s: Sim, a: Agent) {
  const L = s.level.lure;
  a.cd = ROLES[a.role].stride;
  if (!L) return void wander(s, a, outlook(s, a));
  if (!a.forge) {
    const v = s.fleets.find((f) => f.id !== a.fleet && f.forged);
    if (!v) return void wander(s, a, outlook(s, a));
    a.forge = { victim: v.id, left: 0, fork: -1 };
  }
  const v = s.fleets[a.forge.victim];
  const g = s.grid;
  const here = g.idx(a.x, a.y);
  const out = outField(s, a, v);
  if (a.state === 'recruit') {
    v.forged![here] = Math.min(L.cap, v.forged![here] + L.lay);
    if (--a.forge.left <= 0 || !forgeStep(s, a, v, out)) {
      a.forge.left = 0;
      a.state = 'explore';
      a.cd = L.rest * TPS;
    }
    return;
  }
  if (a.state === 'seek') {
    if (a.goal === here) {
      a.state = 'recruit';
      a.forge.left = L.length[0] + Math.floor(roll(s, a) * (L.length[1] - L.length[0] + 1));
      a.forge.fork = here;
      a.goal = -1;
      v.forged![here] = Math.min(L.cap, v.forged![here] + L.lay);
      return;
    }
    if (a.goal < 0 || travel(s, a, (force) => cellField(s, a.goal, force)) === 'none') {
      a.goal = -1;
      a.state = 'explore';
    }
    return;
  }
  // Too far out to find trails starting out: head for the other fleet's base.
  if (out[here] > L.near) {
    if (travel(s, a, (force) => cellField(s, g.idx(v.base.x, v.base.y), force)) === 'none') wander(s, a, outlook(s, a));
    return;
  }
  // Near it: sniff for that fleet's own scent in sight, close to its base but not on it, and not where it last branched.
  const vr = vision(a);
  let best = -1;
  let bv = L.smell;
  for (let dy = -vr; dy <= vr; dy++)
    for (let dx = -vr; dx <= vr; dx++) {
      const x = a.x + dx;
      const y = a.y + dy;
      if (dx * dx + dy * dy > vr * vr || !g.inBounds(x, y)) continue;
      const i = g.idx(x, y);
      if (s.rock[i] || out[i] < 3 || out[i] > L.near) continue;
      const fork = a.forge.fork;
      if (fork >= 0 && Math.hypot(x - (fork % g.w), y - ((fork / g.w) | 0)) < 4) continue;
      const sc = v.ph[i] + roll(s, a) * 0.2;
      if (sc > bv) [bv, best] = [sc, i];
    }
  if (best >= 0) {
    a.goal = best;
    a.state = 'seek';
    return;
  }
  wander(s, a, outlook(s, a));
}

/**
 * One step of a false trail: outward from the other fleet's base (so its haulers, which follow scent only outward,
 * take it), keeping on in the same direction, off the real scent and away from ore the forger knows of. False when
 * there is nowhere outward to go.
 */
function forgeStep(s: Sim, a: Agent, v: Fleet, out: Int16Array): boolean {
  const g = s.grid;
  const cur = out[g.idx(a.x, a.y)];
  let best = -1;
  let bs = -Infinity;
  for (let h = 0; h < 8; h++) {
    const [dx, dy] = DIRS[h];
    if (!g.canStep(s.rock, a.x, a.y, dx, dy)) continue;
    const j = g.idx(a.x + dx, a.y + dy);
    if (out[j] <= cur || out[j] >= UNREACHED) continue;
    const turn = Math.min((h - a.heading + 8) % 8, (a.heading - h + 8) % 8);
    let sc = -turn * 0.8 - Math.min(3, v.ph[j]) * 1.5 + roll(s, a) * 1.2;
    for (const [d, rep] of a.known) if (rep.has && Math.hypot(a.x + dx - d.x, a.y + dy - d.y) < d.r + 4) sc -= 4;
    if (sc > bs) [bs, best] = [sc, h];
  }
  if (best < 0) return false;
  const [dx, dy] = DIRS[best];
  const res = tryMove(s, a, dx, dy);
  a.heading = best;
  if (res.ok) a.blocked = 0;
  else handleBlocked(s, a, res.blocker);
  return true;
}

// ---------------------------------------------------------------- beacons

/** Draws to find a spot for a beacon that keeps its spacing, before it takes the best spot drawn. */
const BEACON_DRAWS = 400;

/**
 * Beacons are set out before the run, as part of the fleet: each on a random open cell that can be reached
 * from base, at least `spacing` cells from the fleet's other beacons and half that from base. If no drawn
 * spot keeps that spacing, it takes the drawn spot farthest from the rest. Where they stand is the mission's
 * doing, not a choice any agent makes. The draws come from the fleet's own dice.
 */
function setOut(s: Sim, f: Fleet, a: Agent) {
  const g = s.grid;
  const reached = new Uint8Array(g.size);
  const start = g.idx(f.base.x, f.base.y);
  const q = [start];
  reached[start] = 1;
  while (q.length) {
    const i = q.pop()!;
    const x = i % g.w;
    const y = (i / g.w) | 0;
    for (const [dx, dy] of DIRS) {
      if (!g.canStep(s.rock, x, y, dx, dy)) continue;
      const k = g.idx(x + dx, y + dy);
      if (!reached[k] && s.rock[k] !== 1) {
        reached[k] = 1;
        q.push(k);
      }
    }
  }
  const others = s.agents.filter((b) => b.role === 'beacon' && b.fleet === f.id);
  const spacing = f.cfg.spacing;
  // How well a spot keeps the spacing: 1 or more keeps it from every other beacon and from base.
  const fit = (x: number, y: number) =>
    Math.min(Math.hypot(x - f.base.x, y - f.base.y) / (spacing / 2), ...others.map((b) => Math.hypot(x - b.x, y - b.y) / spacing));
  // A beacon takes up its cell for the whole run, so it stands in the open, never in a passage it would block.
  const roomy = (i: number) => {
    const x = i % g.w;
    const y = (i / g.w) | 0;
    return DIRS.every(([dx, dy]) => g.inBounds(x + dx, y + dy) && !s.rock[g.idx(x + dx, y + dy)]);
  };
  let best = -1;
  let bestFit = -1;
  for (let k = 0; k < BEACON_DRAWS; k++) {
    const i = (f.rand() * g.size) | 0;
    if (!reached[i] || s.rock[i] || s.free[i] || s.occ[i] || !roomy(i)) continue;
    const v = fit(i % g.w, (i / g.w) | 0);
    if (v > bestFit) {
      best = i;
      bestFit = v;
    }
    if (v >= 1) break;
  }
  if (best < 0) return;
  a.x = a.rx = best % g.w;
  a.y = a.ry = (best / g.w) | 0;
  note(s, agentLabel(a), `set out at (${a.x},${a.y})`, 'b', a.fleet);
}

/** A beacon stays where it was set out and relays radio: it passes on what it hears, on its beat, without using a hop. */
function actBeacon(_s: Sim, a: Agent) {
  a.cd = RADIO_REPEAT;
}

/** A route to any cell on the acting agent's own map, kept for a while. */
function cellField(s: Sim, i: number, force: boolean): Field {
  const routes = mind(s).routes;
  const f = plan(s, routes.get(i) ?? null, i % s.grid.w, (i / s.grid.w) | 0, force);
  if (routes.size > 48 && !routes.has(i)) routes.clear();
  routes.set(i, f);
  return f;
}

// ---------------------------------------------------------------- haulers

function dropTarget(a: Agent) {
  const d = a.target;
  a.claim = null;
  a.target = null;
  a.lead = null;
  if (d && a.mem === d) a.mem = null;
}

/** Keep a target unless the hauler knows it is empty, by sight or by radio. */
function validTarget(a: Agent): boolean {
  const d = a.target;
  if (!d) return false;
  if (a.known.get(d)?.has === false) {
    dropTarget(a);
    return false;
  }
  return true;
}

/**
 * A silent hauler picks a deposit it knows of with odds proportional to (1 / walk from base) to this
 * power. Higher means nearer deposits win more often; with very high values every hauler picks the nearest.
 */
export const HAUL = {
  pull: 4,
  /** A hauler on its way to a deposit switches to ore it can see on the way. */
  sight: true,
  /**
   * How long a hauler on its way to a deposit may come no nearer it, by its own route, before it gives up on it for
   * whatever is in the way, if it knows of other ore it can reach; and how long it then leaves that deposit alone.
   */
  crowd: 30 * TPS,
  putOff: 60 * TPS,
  /** How many times slower a hauler climbs over rubble than it walks. */
  clamber: 4,
  /** How long a hauler stands in one cell, stuck, before it climbs over rubble beside it to get on. */
  jam: 20 * TPS,
};

/**
 * Rubble is not a wall to a hauler with no other way: it climbs over, slowly, one straight step at a time.
 * One sealed in, with no way home and, empty, no way to any ore it knows of, climbs out toward home; one
 * stuck in one cell a while, in a jam, with rubble beside it climbs toward its goal, if the rubble lies that way. It moves no
 * rubble, so the road stays shut for everyone else: nobody plans a route over rubble, and a hauler climbs
 * only while it is sealed in or stuck. Judged on its own map. Workers that switch task dig themselves out
 * instead, so this is for haulers alone.
 */
function clamber(s: Sim, a: Agent): boolean {
  const here = s.grid.idx(a.x, a.y);
  const base = fleetOf(s, a).base;
  let goal: { x: number; y: number } | null = null;
  // Already on rubble, it climbs on toward where it was going, free ground or more rubble.
  let sealed = s.rock[here] === 2;
  if (sealed) goal = a.carry || !a.target ? base : a.target;
  else {
    sealed = homeField(s).f[here] >= UNREACHED;
    if (sealed && !a.carry) {
      for (const [d, rep] of a.known) if (rep.has && !groundPile(s, d) && siteField(s, d).f[here] < UNREACHED) sealed = false;
    }
    if (sealed) goal = base;
    else if (s.tick - a.movedAt > HAUL.jam) goal = a.carry ? base : a.target;
  }
  if (!goal) return false;
  const f = clearRoute(s, goal.x, goal.y);
  const cur = f[here];
  if (cur >= UNREACHED) return false;
  let best = -1;
  let bv = cur;
  let br = 0;
  for (let k = 0; k < 8; k++) {
    const [dx, dy] = DIRS[k];
    const nx = a.x + dx;
    const ny = a.y + dy;
    if (!s.grid.inBounds(nx, ny)) continue;
    const j = s.grid.idx(nx, ny);
    // Over rubble, straight steps only; on open ground, any step it could walk. Stuck in a jam, only over rubble:
    // the open ground nearer its goal is where the jam is.
    const ok = dx && dy ? sealed && s.grid.canStep(s.rock, a.x, a.y, dx, dy) : s.rock[j] === 2 || (sealed && !s.rock[j]);
    if (!ok || s.occ[j] || f[j] > bv || (f[j] === bv && best < 0)) continue;
    const r = roll(s, a);
    if (f[j] < bv || r < br) [best, bv, br] = [k, f[j], r];
  }
  if (best < 0) return false;
  const [dx, dy] = DIRS[best];
  const over = s.rock[s.grid.idx(a.x + dx, a.y + dy)] === 2 || s.rock[here] === 2;
  place(s, a, a.x + dx, a.y + dy);
  a.heading = best;
  a.blocked = 0;
  a.cd = (a.carry ? ROLES[a.role].loadedStride : ROLES[a.role].stride) * (over ? HAUL.clamber : 1);
  return true;
}

/**
 * How much agents differ from their role's figures. Each is a fraction: 0.2 means anywhere from 20%
 * below to 20% above, evenly. 'agent' draws once when the agent is made, so some agents are simply
 * faster or stronger than others; 'act' draws again for every step (speed) and every load (capacity).
 * All 0 means every agent of a role is the same, and no random draws are made for it.
 *
 * On by default: real agents are never identical copies, and a fleet of clones on identical clocks
 * marches in lockstep, which is clockwork, not emergence. See docs/variation.md.
 */
export const VARY = { speed: 0.2, capacity: 0.2, per: 'agent' as 'agent' | 'act' };

/**
 * How much this agent takes on the load it is starting, in whole units. A fractional capacity is
 * rounded at random, so it is right on average. A role that carries 1 unit does not vary: it could
 * only ever carry 2 more or nothing less, which would make it stronger on average, not just uneven.
 */
function loadLimit(s: Sim, a: Agent): number {
  const base = ROLES[a.role].capacity;
  // An evolving hauler carries what its gene says (expressGene), rounded at random as below.
  if (a.gene !== null && a.role === 'hauler') {
    const n = Math.floor(a.cap);
    return Math.max(1, n + (roll(s, a) < a.cap - n ? 1 : 0));
  }
  if (!VARY.capacity || base < 2) return base;
  if (VARY.per === 'act') a.cap = 1 + VARY.capacity * (2 * roll(s, a) - 1);
  const c = base * a.cap;
  const n = Math.floor(c);
  return Math.max(1, n + (roll(s, a) < c - n ? 1 : 0));
}
/** Haulers stop heading to a deposit once they hear this many others say they are going there. */
const MAX_CLAIMS = 5;

/** How many other haulers it has heard, within their radios' range, say they are heading to this deposit. */
function claimsHeard(s: Sim, a: Agent, d: Deposit) {
  let n = 0;
  for (const b of s.agents) if (b !== a && b.fleet === a.fleet && b.claim === d && (b.x - a.x) ** 2 + (b.y - a.y) ** 2 <= reach(s, b) ** 2) n++;
  return n;
}

/**
 * Whether the acting hauler has a way to a deposit from where it stands, on its own map. One with a way home
 * has a way to every deposit home does; one cut off from home (in a pocket the rubble closed) is checked from
 * where it is, so it never picks ore it cannot walk to and stands still for good, picking it again each turn.
 * Only rubble cuts a way that was open, so where none falls, every deposit counts, as it always did.
 */
function reachable(s: Sim, a: Agent): (d: Deposit) => boolean {
  if (!s.hasRubble) return () => true;
  const here = s.grid.idx(a.x, a.y);
  const home = homeField(s).f;
  if (home[here] < UNREACHED) return (d) => home[s.grid.idx(d.x, d.y)] < UNREACHED;
  return (d) => siteField(s, d).f[here] < UNREACHED;
}

/** Whether a hauler is leaving this deposit alone for now, having given up on it for a crowd (crowded). */
const putOff = (s: Sim, a: Agent, d: Deposit) => a.putOff === d && s.tick < a.putOffUntil;

/**
 * A hauler on its way to a deposit that has come no nearer it for a while, by its own route, gives up on it for
 * whatever is in the way (a crowd, as a rule) and leaves it alone for a minute, if it knows of other ore it can reach.
 * It judges by its own progress; nobody tells it. With nowhere else to go, it stays in the queue. Checked on every
 * turn, even one spent backing off for another (yieldStep), since that is where a jam keeps it.
 */
function crowded(s: Sim, a: Agent): boolean {
  const d = a.target!;
  const left = siteField(s, d).f[s.grid.idx(a.x, a.y)];
  if (a.closestTo !== d || left < a.closest) {
    a.closestTo = d;
    a.closest = left;
    a.closerAt = s.tick;
    return false;
  }
  if (s.tick - a.closerAt < HAUL.crowd) return false;
  const canReach = reachable(s, a);
  for (const [e, rep] of a.known) if (e !== d && rep.has && !groundPile(s, e) && !shunned(s, a, e) && canReach(e)) return true;
  return false;
}

function chooseTarget(s: Sim, a: Agent) {
  const reach = reachable(s, a);
  const canReach = (d: Deposit) => !putOff(s, a, d) && reach(d);
  if (cfgOf(s, a).comm === 'radio' || surveyed(s, a) || (fleetOf(s, a).picture && cfgOf(s, a).board !== 'none')) {
    // Only what this hauler has actually heard, seen or been told by the survey counts, ranked by
    // its own route home. Crowding is judged from destinations heard on the radio, so only with radio.
    const radio = cfgOf(s, a).comm === 'radio';
    const home = homeField(s).f;
    let best: Deposit | null = null;
    let bestRep: Report | null = null;
    if (radio) {
      let bv = Infinity;
      for (const [d, rep] of a.known) {
        // Ore on the ground: a worker goes for its own set-down load, or for ore it sees on its way, never for a pile it only remembers.
        if (groundPile(s, d)) continue;
        if (!rep.has || !canReach(d)) continue;
        const v = home[s.grid.idx(d.x, d.y)] + (shunned(s, a, d) ? RIVAL.detour : 0);
        if (v < bv && claimsHeard(s, a, d) < MAX_CLAIMS) {
          bv = v;
          best = d;
          bestRep = rep;
        }
      }
      const recheck = s.level.ore?.recheck;
      if (!best && recheck) {
        for (const [d, rep] of a.known) {
          if (groundPile(s, d) || rep.has || s.tick - rep.t < recheck * TPS || !canReach(d)) continue;
          const v = home[s.grid.idx(d.x, d.y)] + (shunned(s, a, d) ? RIVAL.detour : 0);
          if (v < bv && claimsHeard(s, a, d) < MAX_CLAIMS) {
            bv = v;
            best = d;
            bestRep = rep;
          }
        }
      }
    } else {
      // Nothing tells a silent hauler where the others are going, so each picks for itself, at random,
      // nearer deposits more likely. Picking the nearest sends every hauler to the same one, which a
      // fleet may do on purpose (pick 'nearest': it works the field from its base outward).
      const nearest = cfgOf(s, a).pick === 'nearest';
      const cut = s.hasRubble && home[s.grid.idx(a.x, a.y)] >= UNREACHED;
      const opts: [Deposit, Report, number][] = [];
      let total = 0;
      for (const [d, rep] of a.known) {
        // Ore on the ground: a worker goes for its own set-down load, or for ore it sees on its way, never for a pile it only remembers.
        if (groundPile(s, d)) continue;
        const v = home[s.grid.idx(d.x, d.y)];
        // Cut off from home by rubble, it ranks every deposit it can still reach as just as far.
        if (!rep.has || (cut ? !canReach(d) : v >= UNREACHED || putOff(s, a, d))) continue;
        const w = (1 / Math.max(1, (v < UNREACHED ? v : 1) + (shunned(s, a, d) ? RIVAL.detour : 0))) ** HAUL.pull;
        opts.push([d, rep, w]);
        total += w;
      }
      if (nearest) {
        let bw = 0;
        for (const [d, rep, w] of opts) if (w > bw) [bw, best, bestRep] = [w, d, rep];
      } else {
        let r = roll(s, a) * total;
        for (const [d, rep, w] of opts) {
          [best, bestRep] = [d, rep];
          if ((r -= w) < 0) break;
        }
      }
    }
    if (best && bestRep) {
      a.claim = radio ? best : null;
      a.target = best;
      // Ore known from the survey (t 0) was never heard on the radio, so it is no radio lead.
      a.lead = bestRep.first || !radio || (surveyed(s, a) && bestRep.t === 0) ? null : 'radio';
      return;
    }
  }
  // Back to the deposit it last loaded from, unless it has since learned that one is empty.
  if (a.mem && a.known.get(a.mem)?.has !== false && !shunned(s, a, a.mem) && canReach(a.mem)) {
    a.target = a.mem;
    a.lead = null;
    return;
  }
  // A hauler keeping clear of a deposit turns to the nearest other one it knows has ore, from its own eyes or news.
  if (cfgOf(s, a).contest === 'avoid' && a.rivals.size) {
    const home = homeField(s).f;
    let alt: Deposit | null = null;
    let av = Infinity;
    for (const [d, rep] of a.known) {
      // Ore on the ground: a worker goes for its own set-down load, or for ore it sees on its way, never for a pile it only remembers.
      if (groundPile(s, d)) continue;
      const v = home[s.grid.idx(d.x, d.y)];
      if (rep.has && !shunned(s, a, d) && canReach(d) && v < av) [alt, av] = [d, v];
    }
    if (alt && (av < UNREACHED || s.hasRubble)) {
      a.target = alt;
      a.lead = null;
      return;
    }
  }
  // Look around first, so anything it picks by sight is also in what it knows.
  senseSites(s, a);
  let best: Deposit | null = null;
  let bd = Infinity;
  for (const d of s.deposits) {
    if (d.amt <= 0 || shunned(s, a, d) || !canReach(d)) continue;
    const dd = Math.hypot(a.x - d.x, a.y - d.y);
    if (dd <= vision(a) + d.r && dd < bd) {
      bd = dd;
      best = d;
    }
  }
  if (best) {
    a.target = best;
    // A hauler that sniffed its way here is still on the trail's lead until it loads up.
    a.lead = a.lead === 'trail' ? 'trail' : null;
  }
}

/**
 * Ore a hauler can see beats ore it heard of or worked before: on its way to a deposit, it takes the
 * nearest one in sight instead, unless the radio says that one is already crowded.
 */
function oreInSight(s: Sim, a: Agent) {
  const radio = cfgOf(s, a).comm === 'radio';
  const vr = vision(a);
  let best: Deposit | null = null;
  let bd = Infinity;
  for (const d of s.deposits) {
    if (d.amt <= 0 || shunned(s, a, d) || putOff(s, a, d)) continue;
    const dd = Math.hypot(a.x - d.x, a.y - d.y) - d.r;
    if (dd > vr || dd >= bd) continue;
    if (d !== a.target && radio && claimsHeard(s, a, d) >= MAX_CLAIMS) continue;
    bd = dd;
    best = d;
  }
  if (!best || best === a.target) return;
  a.target = best;
  a.claim = radio ? best : null;
  a.lead = null;
}

/**
 * Follow scent that leads away from base: at a fork, usually the stronger branch, each step's chance in proportion to
 * its scent, or always the strongest where the fleet's rules say so (`Config.trailPick`). Clears dead-end trails. Where forgers work (Lure), the
 * scent a hauler smells is its fleet's own and any forged in its flavour, added: it cannot tell them apart.
 */
function followTrail(s: Sim, a: Agent): boolean {
  const home = homeField(s).f;
  const cur = home[s.grid.idx(a.x, a.y)];
  const f = fleetOf(s, a);
  const forged = f.forged;
  let best: [number, number] | null = null;
  let bv = 0.08;
  // Usually the stronger: every scented cell leading away from base is a candidate, its chance in proportion to its scent.
  const weighted = cfgOf(s, a).trailPick !== 'always';
  const options: [number, number, number][] = [];
  for (const [dx, dy] of DIRS) {
    if (!s.grid.canStep(s.rock, a.x, a.y, dx, dy)) continue;
    const j = s.grid.idx(a.x + dx, a.y + dy);
    const v = forged ? f.ph[j] + forged[j] : f.ph[j];
    if (weighted) {
      if (home[j] > cur && v > 0.08) options.push([dx, dy, v]);
    } else if (home[j] > cur && v > bv) {
      bv = v;
      best = [dx, dy];
    }
  }
  if (weighted && options.length) {
    let r = roll(s, a) * options.reduce((n, o) => n + o[2], 0);
    best = [options[options.length - 1][0], options[options.length - 1][1]];
    for (const [dx, dy, v] of options) {
      r -= v;
      if (r < 0) {
        best = [dx, dy];
        break;
      }
    }
  }
  if (best && roll(s, a) >= cfgOf(s, a).curiosity) {
    const res = tryMove(s, a, best[0], best[1]);
    if (res.ok) {
      if (forged) {
        // For the record only: whether this step was on a forgery. Nothing the hauler decides reads it.
        const j = s.grid.idx(a.x, a.y);
        a.fooled = forged[j] > f.ph[j];
      }
      a.onTrail = true;
      a.lead = 'trail';
      a.blocked = 0;
      a.heading = dirIndex(best[0], best[1]);
    } else {
      a.heading = dirIndex(best[0], best[1]);
      handleBlocked(s, a, res.blocker);
    }
    return true;
  }
  if (!best && a.onTrail) {
    a.onTrail = false;
    a.lead = null;
    if (forged && !a.fleet) {
      s.trace.deadEnds++;
      if (a.fooled) s.trace.misled++;
    }
    // Led to nothing, a hauler that doubts trusts no trail for a while: its own memory of being misled.
    const doubt = cfgOf(s, a).doubt ?? 0;
    if (doubt > 0) a.doubtUntil = s.tick + doubt * TPS;
    for (let y = a.y - 2; y <= a.y + 2; y++)
      for (let x = a.x - 2; x <= a.x + 2; x++)
        if (s.grid.inBounds(x, y)) {
          f.ph[s.grid.idx(x, y)] = 0;
          if (forged) forged[s.grid.idx(x, y)] = 0;
        }
  }
  return false;
}

function actHauler(s: Sim, a: Agent) {
  // Where colonies breed guards, a hauler a guard hit brings the mark of it home, and the colony takes alarm.
  if (a.hurt && atBase(s, a)) {
    fleetOf(s, a).alarm += a.hurt;
    a.hurt = 0;
  }
  if (a.state === 'mining') {
    const d = a.target;
    if (d && d.amt > 0) {
      const take = Math.min(loadLimit(s, a), d.amt);
      d.amt -= take;
      a.carry = take;
      if (groundPile(s, d)) s.trace.pickedUp += take;
      if (!d.amt) {
        s.trace.deposits[d.id - 1].emptied = s.tick;
        if (d.dropped) s.loose.delete(s.grid.idx(d.x, d.y));
        if (minesWithRival(s.level) && isRich(s.trace.deposits, s.trace.deposits[d.id - 1])) noteRichOut(s);
        if (!d.dropped) moment(s, 'emptied', `The deposit at (${d.x},${d.y}) ran out`);
        // A rival sends no news, so the log notes for the player when it mines a deposit out.
        if (fleetOf(s, a).opponent && !d.dropped) note(s, 'RIVAL', `took the last ore at (${d.x},${d.y})`, 'r', a.fleet);
      }
      a.lead = null;
      // Ore picked up off the ground counts as the deposit it was mined from, and that is where the hauler goes back to.
      a.mem = d.origin ?? d;
      a.claim = null;
      a.target = null;
      a.state = 'return';
      // It is standing at the deposit, so it sees how much is left.
      a.known.set(d, { has: d.amt > 0, t: s.tick, first: true, hop: 0 });
    } else {
      if (d) a.known.set(d, { has: false, t: s.tick, first: true, hop: 0 });
      dropTarget(a);
      a.state = 'seek';
    }
    a.cd = 3;
    return;
  }
  if (a.carry) {
    if (cfgOf(s, a).comm === 'trails') lay(s, a, a.x, a.y, 1);
    if (atBase(s, a)) {
      fleetOf(s, a).delivered += a.carry;
      if (s.level.growth) fleetOf(s, a).store += a.carry;
      if (s.level.growth && a.gene !== null && fleetOf(s, a).cfg.evolve) credit(fleetOf(s, a), a.gene, a.carry);
      // The deposits' story in the report is the player's fleet's (A), as its sightings and news are.
      if (a.mem && !a.fleet) {
        const tr = s.trace.deposits[a.mem.id - 1];
        if (tr.firstOre < 0) {
          tr.firstOre = s.tick;
          if (!a.mem.dropped) moment(s, 'first-ore', `First ore home from (${tr.x},${tr.y})`);
        }
        tr.delivered += a.carry;
      }
      a.carry = 0;
      a.state = 'seek';
      a.cd = 2;
      return;
    }
    goHome(s, a);
    a.cd = ROLES[a.role].loadedStride;
    return;
  }
  a.state = 'seek';
  // Keeping clear: a hauler that has just seen rivals working where it is heading turns away.
  if (a.target && shunned(s, a, a.target)) dropTarget(a);
  if (!validTarget(a)) chooseTarget(s, a);
  if (a.target && HAUL.sight) oreInSight(s, a);
  if (a.target) {
    if (inArea(a, a.target)) {
      a.state = 'mining';
      a.cd = 5 + workTime(s, a.target);
      return;
    }
    if (goTo(s, a, a.target) === 'none') dropTarget(a);
    a.cd = ROLES[a.role].stride;
    return;
  }
  // A hauler keeping clear does not follow scent while it is near a deposit it is avoiding: the trail leads back there.
  if (cfgOf(s, a).comm === 'trails' && !nearShunned(s, a) && s.tick >= a.doubtUntil && followTrail(s, a)) {
    a.cd = ROLES[a.role].stride;
    return;
  }
  if (!a.onTrail) a.lead = null;
  if (fleetOf(s, a).picture && cfgOf(s, a).board !== 'none' && !linked(s, a) && s.tick - a.synced > BOARD_CHECK && goHome(s, a) === 'moved') {
    a.cd = ROLES[a.role].stride;
    return;
  }
  const r = roll(s, a);
  if (r < 0.5) a.heading = (a.heading + (roll(s, a) < 0.5 ? 1 : 7)) % 8;
  else if (r < 0.56) a.heading = (roll(s, a) * 8) | 0;
  wander(s, a, [0, 1, -1, 2, -2, 3, -3, 4]);
  a.cd = ROLES[a.role].stride;
}

// ---------------------------------------------------------------- workers that switch task

/**
 * Tunables for workers that switch between hauling and digging. Exported for balance studies; the
 * game never changes them at run time. The player sets the threshold, its spread and the gap.
 */
export const TASK = {
  /** How fast the urge to dig follows what a worker meets, per action: about 1/rate actions to catch up. */
  rate: 0.1,
  /** The urge a worker feels once it is cut off from all the ore it knows of, on top of any rubble it notices. */
  cut: 60,
  /**
   * How much that urge grows for each second it stays cut off. A task left undone presses harder the longer
   * it waits, so every threshold is crossed in the end; higher thresholds just answer later.
   */
  grow: 2,
  /**
   * A worker held up behind rubble that narrows the way, though not cut off: after this many ticks of coming
   * no nearer its goal, the urge to dig starts at `held` and grows by `grow` for each second more it waits.
   * Rubble it cannot see does not count, so a crowd with nothing to dig in front of it stays a crowd.
   */
  wait: 3 * TPS,
  held: 60,
  /** How fast that urge fades, per second, once it has turned to digging: it digs a while, then hauls again. */
  fade: 1,
};

/** Ticks since a worker last came nearer the goal of the route it is on: its own headway, nothing it was told. 0 off a route. */
function heldUp(s: Sim, a: Agent): number {
  const h = a.headway;
  if (!h.route || s.tick - h.seen > TPS) return 0;
  return s.tick - h.since;
}

/** 1 for ground where the rock closes in, so rubble there is in the way. Hard rock never moves, so worked out once. */
const tightMasks = new WeakMap<Sim, Uint8Array>();
function tightMask(s: Sim): Uint8Array {
  let m = tightMasks.get(s);
  if (!m) {
    m = new Uint8Array(s.grid.size);
    for (let i = 0; i < m.length; i++) if (s.rock[i] !== 1 && !openGround(s, i)) m[i] = 1;
    tightMasks.set(s, m);
  }
  return m;
}

/** Rubble in the way that a worker can see: units in all, and the nearest such cell (-1 for none). */
function rubbleInSight(s: Sim, a: Agent): { n: number; near: number } {
  const tight = tightMask(s);
  let n = 0;
  let near = -1;
  let nd = Infinity;
  for (const [dx, dy] of visionOffsets(vision(a))) {
    const x = a.x + dx;
    const y = a.y + dy;
    if (!s.grid.inBounds(x, y)) continue;
    const i = s.grid.idx(x, y);
    if (s.rock[i] !== 2 || !tight[i]) continue;
    n += s.rubble[i];
    if (dx * dx + dy * dy < nd) [near, nd] = [i, dx * dx + dy * dy];
  }
  return { n, near };
}

/**
 * Whether a worker is cut off, judged on its own map: carrying ore with no way home,
 * or knowing of ore and having no way to any of it. Its own position and routes, nothing it was told.
 */
function cutOff(s: Sim, a: Agent): boolean {
  const here = s.grid.idx(a.x, a.y);
  // A worker that set its load down to dig still means to take it home: it is cut off while home is.
  if (a.carry || a.stash) return homeField(s).f[here] >= UNREACHED;
  let knows = false;
  for (const [d, rep] of a.known) {
    // Ore on the ground: a worker goes for its own set-down load, or for ore it sees on its way, never for a pile it only remembers.
    if (groundPile(s, d)) continue;
    if (!rep.has) continue;
    knows = true;
    if (siteField(s, d).f[here] < UNREACHED) return false;
  }
  return knows;
}

/**
 * Routes as they would run with no rubble anywhere, over hard rock alone, keyed by the cell they lead to.
 * Hard rock never moves, so each is worked out once. A worker knows the canyon it has walked; this is the
 * way it would take if the rubble were not there.
 */
const clearRoutes = new WeakMap<Sim, { rock: Uint8Array; to: Map<number, Int16Array> }>();
function clearRoute(s: Sim, x: number, y: number): Int16Array {
  let c = clearRoutes.get(s);
  if (!c) {
    const rock = new Uint8Array(s.grid.size);
    for (let i = 0; i < rock.length; i++) rock[i] = s.rock[i] === 1 ? 1 : 0;
    c = { rock, to: new Map() };
    clearRoutes.set(s, c);
  }
  const i = s.grid.idx(x, y);
  let f = c.to.get(i);
  if (!f) c.to.set(i, (f = s.grid.bfs(c.rock, x, y)));
  return f;
}

/**
 * A cut-off worker walks the way it would go if the rubble were not there, home if it carries ore,
 * otherwise toward the nearest ore it knows of, until the rubble stops it. There it can see what is in
 * the way, and it waits there rather than wander off and never meet the rubble that cut it off.
 * Returns false, so it searches as usual, when it can get no nearer and sees no rubble in the way.
 */
function towardBlockage(s: Sim, a: Agent): boolean {
  let f: Int16Array | null = null;
  // Ore set down to dig still means to go home, so it heads home too, not off to the ore field.
  if (a.carry || a.stash) f = clearRoute(s, fleetOf(s, a).base.x, fleetOf(s, a).base.y);
  else {
    const here = s.grid.idx(a.x, a.y);
    let bv = Infinity;
    for (const [d, rep] of a.known) {
      // Ore on the ground: a worker goes for its own set-down load, or for ore it sees on its way, never for a pile it only remembers.
      if (groundPile(s, d)) continue;
      if (!rep.has) continue;
      const g = clearRoute(s, d.x, d.y);
      if (g[here] < bv) [bv, f] = [g[here], g];
    }
  }
  if (!f || f[s.grid.idx(a.x, a.y)] >= UNREACHED) return false;
  // Stopped with no rubble in the way in sight (a spoil heap on open ground, say): search as usual instead.
  return navStep(s, a, f) !== 'none' || a.sees > 0;
}

/** A worker's own threshold: the player's average, moved up or down by its temper, as far as the spread allows. */
export const thresholdOf = (s: Sim, a: Agent) => cfgOf(s, a).threshold * (1 + cfgOf(s, a).spread * a.temper);

/**
 * Digging is a last resort. A worker's urge to dig builds while it believes it is cut off, from the
 * ore or, carrying ore, from home, and builds the longer that lasts. It also builds while the worker is
 * held up, coming no nearer its goal, with rubble in sight narrowing the way: a jam there is the rubble's
 * doing. A crowd with no rubble in sight does not count, nor does rubble it is getting past. A worker turned
 * by a jam digs while the urge fades, then hauls again. Once the urge passes its own threshold it stops hauling and digs; once a way opens the urge
 * fades, and when it has fallen the gap below that threshold the worker goes back to hauling. It finishes
 * the load in hand first, either way. Whether it is cut off is judged on its own map, so it learns of a blockage only by coming to it, or by hearing of it on the radio.
 */
function switchTask(s: Sim, a: Agent, decideOnly = false): boolean {
  const seen = rubbleInSight(s, a);
  const hauling = a.role === FILLER;
  a.cut = cutOff(s, a);
  if (!a.cut) a.cutSince = -1;
  else if (a.cutSince < 0) a.cutSince = s.tick;
  a.sees = seen.n;
  const cut = a.cut ? TASK.cut + (TASK.grow * (s.tick - a.cutSince)) / TPS : 0;
  // Held up with rubble in sight narrowing the way: the jam is the rubble's doing, so digging may clear it.
  let held = 0;
  if (hauling) {
    const t = heldUp(s, a);
    if (t > TASK.wait && seen.n > 0) held = TASK.held + (TASK.grow * (t - TASK.wait)) / TPS;
  } else if (a.heldUrge && seen.n > 0) held = Math.max(0, a.heldUrge - (TASK.fade * (s.tick - a.heldAt)) / TPS);
  a.drive += (Math.max(cut, held) - a.drive) * TASK.rate;
  const theta = thresholdOf(s, a);
  if (hauling) {
    // A loaded worker digs only if it has no way home; it keeps its ore while it digs.
    if ((a.carry && !a.cut && !held) || a.state === 'mining' || a.drive <= theta) {
      // Not digging yet, but cut off: go up to whatever is in the way rather than wander off.
      if (decideOnly || !a.cut || a.state === 'mining' || !towardBlockage(s, a)) return false;
      a.cd = a.carry ? ROLES[a.role].loadedStride : ROLES[a.role].stride;
      return true;
    }
    // Where ore is a physical thing, it does not dig with a load in hand: it sets the ore down first.
    if (a.carry && s.level.groundOre) setDown(s, a);
    // Turned by a jam, not a cut: the urge it switched with fades as it digs.
    a.heldUrge = a.cut ? 0 : a.drive;
    a.heldAt = s.tick;
    dropTarget(a);
    a.role = 'digger';
    a.state = 'forage';
    a.cut = false;
    a.onTrail = false;
    a.took = [];
    a.dropped = a.from = a.goal = a.dest = -1;
    a.carried = 0;
    a.work = seen.near;
  } else {
    if (a.load || a.state === 'dump' || a.drive >= theta * (1 - cfgOf(s, a).gap)) return false;
    a.role = FILLER;
    a.state = a.carry ? 'return' : 'seek';
    a.goal = a.work = -1;
    // Back to the ore it set down, unless it has since seen it gone. Ore it sees on the way comes first (HAUL.sight).
    const p = a.stash;
    a.stash = null;
    if (p && !a.carry && a.known.get(p)?.has) {
      a.target = p;
      a.lead = null;
    }
  }
  s.trace.switches++;
  return false;
}

// ---------------------------------------------------------------- a colony that grows, and ore that comes back

/**
 * Births, deaths and the store, on missions where the colony grows (`Level.growth`, docs/growth.md). These are
 * flows of the world, not decisions: no agent reads the store, and an agent's own behaviour is unchanged by
 * how many others there are, except as it meets them.
 */
function lifeAndDeath(s: Sim, f: Fleet) {
  const g = f.cfg.growth;
  if (!g) return;
  if (f.cfg.breed) f.alarm *= 0.5 ** (1 / (f.cfg.breed.halfLife * TPS));
  if (f.cfg.breed && s.tick % TPS === 0) {
    let haulers = 0;
    for (const a of s.agents) if (a.fleet === f.id && a.role === 'hauler') haulers++;
    f.work.push({ ore: f.delivered, haulers });
    if (f.work.length > f.cfg.breed.window + 1) f.work.shift();
  }
  const mine = s.agents.filter((a) => a.fleet === f.id && a.role !== 'beacon');
  let living = mine.length;
  for (const a of mine)
    if (a.dies <= s.tick) {
      kill(s, a);
      f.aged++;
      living--;
    }
  // Every agent eats. What the store cannot pay is owed as hunger, and each `cost` of hunger owed costs the
  // colony an agent: the one with least life left. So a starving colony shrinks at a rate set by its size.
  f.store -= (g.upkeep * living) / (60 * TPS);
  if (f.store < 0) {
    f.hunger -= f.store;
    f.store = 0;
  } else f.hunger = 0;
  const unit = Math.max(1, g.cost);
  // Where colonies breed guards, guards go hungry first: a colony short of food keeps the haulers that feed it.
  const first = (a: Agent) => (f.cfg.breed && a.role === 'guard' ? 0 : 1);
  while (f.hunger >= unit && living > 0) {
    let v: Agent | null = null;
    for (const a of s.agents)
      if (
        a.fleet === f.id && a.role !== 'beacon' &&
        (!v || first(a) < first(v) || (first(a) === first(v) && (a.dies < v.dies || (a.dies === v.dies && a.id < v.id))))
      ) v = a;
    kill(s, v!);
    f.starved++;
    f.hunger -= unit;
    living--;
  }
  // One birth a tick at most, while the store pays for it and there is room: under the cap, and a free cell
  // at base to build it on (a crowd at base holds births back until it moves off).
  if (f.store >= g.cost && living < g.cap) {
    // Where the colony evolves, the newborn takes after a hauler whose ore came home lately.
    const gene = f.cfg.evolve ? inherit(s, f) : undefined;
    // Where colonies breed guards, a newborn's role follows the alarm its haulers brought home, not the crew mix.
    const role = f.cfg.breed && !f.cfg.breed.frozen ? breedRole(s, f) : nextRole(s, f);
    if (spawn(s, f, role, REACH.base, gene)) {
      f.store -= g.cost;
      f.born++;
    }
  }
}

// ---------------------------------------------------------------- a colony that evolves

/**
 * The types a colony that evolves is born as (docs/evolution.md): type 0 is fast and light, type `types - 1` slow and
 * strong, and those between in proportion. `cap` is the units a hauler carries; `pace` its time per action as a
 * multiple of a hauler's. Only haulers show their type: scouts carry one and pass it on unchanged. `recent` is how
 * much of the latest ore home a newborn's parent is drawn from.
 */
export const GENE = { types: 4, light: { cap: 1, pace: 0.8 }, heavy: { cap: 4, pace: 1.4 }, recent: 40, names: ['light', 'lean', 'sturdy', 'heavy'] };

/** Sets a hauler's pace and capacity from its type (GENE). */
function expressGene(a: Agent, pace: [number, number] = [GENE.light.pace, GENE.heavy.pace]) {
  if (a.gene === null || a.role !== 'hauler') return;
  const t = a.gene / (GENE.types - 1);
  a.cap = GENE.light.cap + t * (GENE.heavy.cap - GENE.light.cap);
  a.pace = pace[0] + t * (pace[1] - pace[0]);
}

/** Ore a hauler has brought home, on a colony that evolves: counted by its type, and kept as a possible parent. */
function credit(f: Fleet, gene: number, amt: number) {
  f.oreBy[gene] += amt;
  f.recent.push({ gene, amt });
  let total = f.recent.reduce((n, p) => n + p.amt, 0);
  while (total - f.recent[0].amt >= GENE.recent) total -= f.recent.shift()!.amt;
}

/**
 * A newborn's type: that of one of the haulers whose ore came home lately (`Fleet.recent`), drawn in proportion to
 * how much each brought, so a type that brings more home is born more often. Nobody scores fitness. Before any ore
 * is home, a living agent's type, drawn at random. Then, at the chance `Evolve.mutation`, one type lighter or
 * heavier (from either end, the only type next to it).
 */
function inherit(s: Sim, f: Fleet): number {
  let gene: number;
  const total = f.recent.reduce((n, p) => n + p.amt, 0);
  if (total > 0) {
    let r = f.rand() * total;
    gene = f.recent[f.recent.length - 1].gene;
    for (const p of f.recent)
      if ((r -= p.amt) < 0) {
        gene = p.gene;
        break;
      }
  } else {
    const alive = s.agents.filter((a) => a.fleet === f.id && a.gene !== null);
    gene = alive.length ? alive[(f.rand() * alive.length) | 0].gene! : 0;
  }
  if (f.rand() < (f.cfg.evolve?.mutation ?? 0)) {
    const step = f.rand() < 0.5 ? -1 : 1;
    gene = gene + step < 0 || gene + step >= GENE.types ? gene - step : gene + step;
  }
  return gene;
}

// ---------------------------------------------------------------- colonies that breed guards

/** A colony's recovery: ore home per hauler-minute over its latest work (`Fleet.work`), or null before there is any. */
export function recovery(f: Fleet): number | null {
  const w = f.work;
  if (w.length < 2) return null;
  let haulerSeconds = 0;
  for (let i = 1; i < w.length; i++) haulerSeconds += w[i].haulers;
  return haulerSeconds ? ((w[w.length - 1].ore - w[0].ore) / haulerSeconds) * 60 : 0;
}

/**
 * A newborn's role, where colonies breed guards (`Config.breed`): a guard at a small chance (`Breed.base`), and a
 * greater one that rises steeply with the colony's alarm per hauler past `Breed.threshold` (a response threshold),
 * both falling to none as its guard share nears `Breed.inhibit`. Otherwise a hauler.
 */
function breedRole(s: Sim, f: Fleet): Role {
  const b = f.cfg.breed!;
  if (b.chance !== undefined) return f.rand() < b.chance ? 'guard' : 'hauler';
  let guards = 0;
  let haulers = 0;
  for (const a of s.agents)
    if (a.fleet === f.id) {
      if (a.role === 'guard') guards++;
      else if (a.role === 'hauler') haulers++;
    }
  const st = f.alarm / Math.max(1, haulers);
  const urge = (st * st) / (st * st + b.threshold * b.threshold);
  const held = Math.max(0, 1 - guards / Math.max(1, guards + haulers) / b.inhibit);
  return f.rand() < (b.base + b.most * urge) * held ? 'guard' : 'hauler';
}

/**
 * The share of its own regrowth (`DepositSpec.per`) a deposit that fades keeps now: all of it until the colony's
 * schedule starts (`Evolve.fade`), then less and less over `fadeFor`, down to `OreSupply.fadeTo`.
 */
function fadeOf(s: Sim): number {
  const e = player(s).cfg.evolve;
  if (!e?.fade) return 1;
  const t = s.tick / TPS - e.fade;
  if (t <= 0) return 1;
  const low = s.level.ore?.fadeTo ?? 0;
  return 1 + (low - 1) * Math.min(1, t / Math.max(1, e.fadeFor));
}

/** The type a fleet's next agent is born as: whichever is furthest below its share of the crew mix. */
function nextRole(s: Sim, f: Fleet): Role {
  const want = fleetPlan(s, f);
  const have = {} as Record<Role, number>;
  for (const a of s.agents) if (a.fleet === f.id) have[fielded(a)] = (have[fielded(a)] ?? 0) + 1;
  let best: Role = FILLER;
  let key = Infinity;
  for (const def of ROLE_LIST) {
    const w = want[def.role];
    if (def.role === 'beacon' || !w) continue;
    const r = (have[def.role] ?? 0) / w;
    if (r < key || (r === key && w > want[best])) [best, key] = [def.role, r];
  }
  return best;
}

/** An agent dies where it stands: ore it carried falls to the ground there, and rubble it carried is left as a pile. */
function kill(s: Sim, a: Agent) {
  const i = s.grid.idx(a.x, a.y);
  if (a.carry > 0) dropOre(s, a.x, a.y, a.carry);
  a.carry = 0;
  if (a.load > 0 && !s.free[i]) {
    if (!s.rock[i]) {
      s.rock[i] = 2;
      s.pileV++;
      s.terrainV++;
    }
    s.rubble[i] += a.load;
    s.handled[i] += a.load;
  }
  a.load = 0;
  removeAgent(s, a);
}

/** The player's colony has died out: nobody but beacons is left, and the store cannot pay for another. */
function extinct(s: Sim): boolean {
  const f = player(s);
  return !s.agents.some((a) => a.fleet === 0 && a.role !== 'beacon') && f.store < (f.cfg.growth?.cost ?? 0);
}

/** Whether ore lies buried under this cell. Only a digger that can see the cell reads it (`pickupGoal`, `dropOk`): ore glints through rubble close up. */
const oreBelow = (s: Sim, i: number) => s.buried.length > 0 && s.buried.some((b) => b.cells.includes(i));

/** The cells over a buried deposit. */
function coverCells(grid: Grid, d: DepositSpec): number[] {
  const out: number[] = [];
  for (let y = d.y - d.r; y <= d.y + d.r; y++) for (let x = d.x - d.r; x <= d.x + d.r; x++) if (grid.inBounds(x, y)) out.push(grid.idx(x, y));
  return out;
}

const between = (r: () => number, [lo, hi]: [number, number]) => lo + r() * (hi - lo);
function oreDelay(s: Sim): number {
  return Math.max(1, Math.round(between(s.oreRand, s.level.ore?.every ?? [30, 60]) * TPS));
}

/** How ore comes back (`Level.ore`): regrowth in place, once a second, or the next new deposit when it is due. */
function supplyOre(s: Sim) {
  const o = s.level.ore!;
  if (o.rule === 'regrow') {
    if (s.tick % TPS) return;
    const r = (player(s).cfg.growth?.regrow ?? 0) / 60;
    const seep = (player(s).cfg.growth?.seep ?? o.seep ?? 0) / 60;
    const flat = s.deposits.some((d) => d.per);
    if (r <= 0 && seep <= 0 && !flat) return;
    const fade = flat ? fadeOf(s) : 1;
    for (const d of s.deposits) {
      const per = ((d.per ?? 0) * (d.fades ? fade : 1)) / 60;
      if (d.dropped || d.amt >= d.amt0 || (d.amt <= 0 && !seep && !per)) continue;
      d.grow = (d.grow ?? 0) + r * d.amt * (1 - d.amt / d.amt0) + seep * d.amt0 + per;
      const n = Math.min(Math.floor(d.grow), d.amt0 - d.amt);
      if (n > 0) {
        d.amt += n;
        d.grow -= n;
        s.regrown += n;
      }
    }
    return;
  }
  if (s.nextOre < 0 || s.tick < s.nextOre) return;
  s.nextOre = s.tick + oreDelay(s);
  const amt = Math.round(between(s.oreRand, o.amt ?? [20, 40]));
  const r = 1;
  const spot = oreSpot(s, r);
  if (!spot) return;
  const spec: DepositSpec = { x: spot.x, y: spot.y, r, amt };
  s.surfaced += amt;
  if (o.rule === 'surface') {
    addDeposit(s, spec);
    moment(s, 'surfaced', `A new deposit of ${amt} ore surfaced at (${spot.x},${spot.y})`);
    note(s, 'SYS', 'A new deposit surfaced somewhere. The fleet does not know where.', 'w');
    return;
  }
  // Buried: rubble over it, which nobody sees as more than rubble.
  const cells = coverCells(s.grid, spec);
  for (const i of cells) {
    s.rock[i] = 2;
    s.rubble[i] += o.units ?? 6;
  }
  s.pileV++;
  s.terrainV++;
  s.buried.push({ spec, cells, t: s.tick });
  moment(s, 'surfaced', `${amt} ore surfaced under rubble at (${spot.x},${spot.y})`);
}

/**
 * Open ground for new ore: every cell within one of its edge open, with nobody on it and no base or deposit
 * there, reachable from base, and not too near base, another deposit or buried ore. Drawn with the ore's own dice.
 */
function oreSpot(s: Sim, r: number): Point | null {
  const { grid } = s;
  const base = player(s).base;
  for (let k = 0; k < 200; k++) {
    const x = r + 1 + ((s.oreRand() * (grid.w - 2 * r - 2)) | 0);
    const y = r + 1 + ((s.oreRand() * (grid.h - 2 * r - 2)) | 0);
    const i = grid.idx(x, y);
    if (s.distBase[i] >= UNREACHED || Math.hypot(x - base.x, y - base.y) < 8) continue;
    if (s.deposits.some((d) => d.amt > 0 && Math.hypot(d.x - x, d.y - y) < d.r + r + 4)) continue;
    if (s.buried.some((b) => Math.hypot(b.spec.x - x, b.spec.y - y) < b.spec.r + r + 4)) continue;
    let ok = true;
    for (let yy = y - r - 1; yy <= y + r + 1 && ok; yy++)
      for (let xx = x - r - 1; xx <= x + r + 1 && ok; xx++) {
        const j = grid.idx(xx, yy);
        if (s.rock[j] || s.free[j] || s.occ[j] || s.agents.some((a) => a.x === xx && a.y === yy)) ok = false;
      }
    if (ok) return { x, y };
  }
  return null;
}

/** Buried ore whose every cell is now clear is uncovered: it is an ordinary deposit from then on, for anyone who sees it. */
function uncover(s: Sim) {
  for (const b of [...s.buried]) {
    if (b.cells.some((i) => s.rock[i] === 2)) continue;
    s.buried.splice(s.buried.indexOf(b), 1);
    addDeposit(s, b.spec);
    moment(s, 'uncovered', `Diggers uncovered ${b.spec.amt} ore at (${b.spec.x},${b.spec.y})`);
  }
}

/** However thin a deposit, a load takes at most this many times as long to work as from a full one. */
export const WORK_CAP = 8;

/**
 * Ticks it takes to work a load out of a deposit, beyond the usual, where thin deposits are slow to work
 * (`OreSupply.work`): longer the thinner it is, up to WORK_CAP times as long as from a full one.
 */
function workTime(s: Sim, d: Deposit): number {
  const w = s.level.ore?.work;
  if (!w || d.dropped || d.amt <= 0) return 0;
  return Math.round(w * TPS * Math.min(WORK_CAP, d.amt0 / d.amt));
}

/** One sample of the player's colony: its stocks and the running totals of its flows. */
function sampleGrowth(s: Sim, k: number) {
  const f = player(s);
  const pop: Partial<Record<Role, number>> = {};
  for (const a of s.agents) if (!a.fleet && a.role !== 'beacon') pop[fielded(a)] = (pop[fielded(a)] ?? 0) + 1;
  let ground = 0;
  for (const d of s.deposits) if (!d.dropped && d.amt > 0) ground += d.amt;
  s.trace.growth[k] = {
    pop, store: f.store, ground, buried: s.buried.reduce((n, b) => n + b.spec.amt, 0),
    regrown: s.regrown, surfaced: s.surfaced, born: f.born, aged: f.aged, starved: f.starved,
  };
  if (f.cfg.evolve) {
    const genes: number[] = new Array(GENE.types).fill(0);
    for (const a of s.agents) if (!a.fleet && a.role === 'hauler' && a.gene !== null) genes[a.gene]++;
    s.trace.growth[k].genes = genes;
    s.trace.growth[k].oreBy = [...f.oreBy];
  }
  if (f.cfg.breed) {
    const guards = s.fleets.map(() => ({ guards: 0, haulers: 0 }));
    for (const a of s.agents) {
      if (a.role === 'guard') guards[a.fleet].guards++;
      else if (a.role === 'hauler') guards[a.fleet].haulers++;
    }
    s.trace.growth[k].guards = guards;
    if (f.cfg.evolve) {
      const byFleet = s.fleets.map((fl) => ({ genes: new Array(GENE.types).fill(0) as number[], oreBy: [...fl.oreBy] }));
      for (const a of s.agents) if (a.role === 'hauler' && a.gene !== null) byFleet[a.fleet].genes[a.gene]++;
      s.trace.growth[k].byFleet = byFleet;
    }
  }
}

/** Living agents of the player's fleet, beacons apart: the colony's size. */
export const population = (s: Sim) => s.agents.filter((a) => !a.fleet && a.role !== 'beacon').length;

/** What each agent type does on its turn. */
const BEHAVIORS: Record<Role, (s: Sim, a: Agent) => void> = {
  scout: actScout,
  hauler: actHauler,
  beacon: actBeacon,
  digger: actDigger,
  guard: actGuard,
  forger: actForger,
};

// ---------------------------------------------------------------- tick

export function step(s: Sim) {
  if (s.over) return;
  s.tick++;
  for (const e of s.events)
    if (e.t === s.tick) {
      addDeposit(s, e);
      moment(s, 'surfaced', `A new deposit of ${e.amt} ore surfaced at (${e.x},${e.y})`);
      note(s, 'SYS', 'A new deposit surfaced somewhere. The fleet does not know where.', 'w');
    }
  // Each fleet's scent fades by its own trail memory.
  for (const f of s.fleets) {
    const d = f.cfg.decay;
    // Forged scent is the fleet's own flavour, so it fades as the fleet's own does.
    for (const ph of f.forged ? [f.ph, f.forged] : [f.ph])
      for (let i = 0; i < ph.length; i++) {
        const v = ph[i];
        if (v > 0) ph[i] = v * d < 0.02 ? 0 : v * d;
      }
  }
  // How often the canyon caves in is a setting of the world, kept on the player's fleet for now.
  const collapse = s.fleets[0].cfg.collapse;
  if (s.level.faults && collapse > 0 && s.caveRand() < collapse / (60 * TPS)) caveIn(s);
  for (const f of s.falls) if (f.t === s.tick) rockfall(s, f);
  if (s.hasRubble && s.tick % TRACE_EVERY === 0)
    for (let i = 0; i < s.wear.length; i++) if (s.wear[i]) s.wear[i] = s.wear[i] < 0.05 ? 0 : s.wear[i] * WEAR_FADE;
  if (s.fleets.some((f) => f.cfg.comm === 'radio')) radioRepeats(s);
  if (s.fleets.some((f) => f.picture && f.cfg.board === 'live')) liveSyncs(s);
  for (const f of s.fleets) if (f.pings.length) f.pings = f.pings.filter((p) => s.tick - p.t < PING_TICKS);
  if (s.level.ore) supplyOre(s);
  if (s.level.growth) for (const f of s.fleets) lifeAndDeath(s, f);
  // Shuffle the acting order so no agent always moves first.
  const order = s.agents.slice();
  for (let i = order.length - 1; i > 0; i--) {
    const j = (s.rand() * (i + 1)) | 0;
    [order[i], order[j]] = [order[j], order[i]];
  }
  let stuck = 0;
  const contested = s.fleets.length > 1;
  for (const a of order) {
    // Waiting time and what the haulers were doing are the player's fleet's, for the HUD and report.
    if (!a.fleet) {
      s.agentTicks++;
      if (a.blocked > 0) s.waitTicks++;
      if (a.role === 'hauler') s.trace.activity[activityOf(a)]++;
      else if (a.role === 'digger') s.trace.digging[digActivityOf(a)]++;
    }
    if (a.blocked >= 25 && !fleetOf(s, a).opponent) stuck++;
    // A hauler loading ore sees the deposit it stands at: once it is empty it stops at once and goes on its way,
    // and where thin deposits are slow to work, a deposit that has grown back since it began loads sooner.
    if (a.state === 'mining' && a.target && a.cd > 1) {
      if (a.target.amt <= 0) a.cd = 1;
      else if (s.level.ore?.work) a.cd = Math.min(a.cd, 5 + workTime(s, a.target));
    }
    if (--a.cd > 0) continue;
    // Time left over from a fractional wait carries into the next, so an agent's average speed is exact.
    const over = a.cd;
    a.cd = 0;
    // An agent looks first, then plans everything this turn on its own map alone.
    senseMind(s, a);
    if (contested) senseRivals(s, a);
    if (fleetOf(s, a).picture && cfgOf(s, a).board !== 'none' && atBase(s, a)) syncBoard(s, a);
    s.home = fleetOf(s, a).base;
    s.view = a.mind;
    // A yielding worker still weighs switching task; if it turns to digging, that ends the retreat.
    const decided = a.worker && !!a.yielding;
    if (decided) switchTask(s, a, true);
    // A hauler stuck behind rubble climbs over it, whether or not it is backing off for another (clamber).
    if (a.role === 'hauler' && !a.carry && a.state === 'seek' && a.target && crowded(s, a)) {
      // Given up on a deposit for the crowd: it stops backing off for it, and picks another on this turn.
      a.putOff = a.target;
      a.putOffUntil = s.tick + HAUL.putOff;
      dropTarget(a);
      a.yielding = null;
    }
    if (a.role === 'hauler' && !a.worker && s.hasRubble && a.state !== 'mining' && clamber(s, a)) a.yielding = null;
    else if (!yieldStep(s, a) && !(a.worker && !decided && switchTask(s, a))) BEHAVIORS[a.role](s, a);
    s.view = null;
    if (VARY.speed && a.state !== 'planted') {
      if (VARY.per === 'act' && a.gene === null) a.pace = 1 + VARY.speed * (2 * roll(s, a) - 1);
      a.cd = a.cd * a.pace + over;
    }
  }
  if (s.level.lure) s.trace.lureTicks += astray(s);
  if (s.level.camo) watchEvasions(s);
  if (stuck >= 2 && s.peakStuck < 2) moment(s, 'deadlock', `${stuck} agents stuck facing each other`);
  s.stuck = stuck;
  s.peakStuck = Math.max(s.peakStuck, stuck);
  if (s.level.experiment) {
    if (s.tick >= s.limit || (s.level.endsMinedOut && minedOut(s)) || (s.level.growth && extinct(s))) s.over = 'done';
  } else if (s.fleets[0].delivered >= s.quota) s.over = 'win';
  else if (s.tick >= s.limit) s.over = 'lose';
  if (s.tick % TRACE_EVERY === 0 || s.over) {
    const k = Math.ceil(s.tick / TRACE_EVERY);
    s.trace.delivered[k] = s.fleets[0].delivered;
    for (const f of s.fleets) f.series[k] = f.delivered;
    if (minesWithRival(s.level)) {
      const live = liveRich(s);
      s.trace.richGuards[k] = s.agents.filter((g) => g.role === 'guard' && !!g.target && live.includes(g.target)).length;
    }
    if (s.level.route) sampleRoute(s);
    if (s.level.camo) {
      s.trace.caughtHidden[k] = s.trace.caught.hidden;
      s.trace.caughtShown[k] = s.trace.caught.shown;
      s.trace.evadedSeries[k] = s.trace.evaded;
      for (const g of s.agents) {
        if (g.role !== 'guard' || !s.fleets[g.fleet].opponent) continue;
        let row = s.trace.hunts.find((h) => h.n === g.n);
        if (!row) s.trace.hunts.push((row = { n: g.n, coats: [] }));
        row.coats[k] = huntedCoat(s, g);
      }
    }
    if (s.level.lure) {
      s.trace.onLure[k] = onLure(s);
      s.trace.lost[k] = s.trace.lureTicks / TPS;
    }
    sampleFlows(s, k);
  }
}

/**
 * How fleet A's share changed as the rich deposits ran out, and, where guards gathered on what was left,
 * why. Stretches with too little ore home to judge are left out, as is the last one, with no rich ore left.
 */
function phaseLines(s: Sim): string[] {
  const phases = richPhases(s).filter((p) => p.left > 0);
  const judged = phases.filter((p) => p.delivered.reduce((a, b) => a + b, 0) >= 6);
  if (judged.length < 2) return [];
  const share = (p: RichPhase) => p.delivered[0] / p.delivered.reduce((a, b) => a + b, 0);
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const rich = phases[0].left;
  const parts = judged.map((p, i) => {
    const when = p.left === rich ? `While all ${rich} rich deposits had ore` : `with ${p.left} left`;
    return `${when}, ${i ? '' : 'fleet A took '}${pct(share(p))}`;
  });
  const out = [`${parts.join('; ')} of the ore brought home.`];
  const last = judged[judged.length - 1];
  const fell = share(judged[0]) - share(last) >= 0.05;
  if (last.guards > last.left)
    out.push(
      `By then up to ${last.guards} guards held the ${last.left === 1 ? 'last rich deposit' : `last ${last.left} rich deposits`}: each guard whose deposit ran dry moved on to one that still had ore, so the guards gathered where the ore was` +
        (fell ? ', and so did every hauler that wanted any. Guards make most difference where ore is scarce and in few places.' : '.'),
    );
  return out;
}

/** Hidden in Plain Sight: what to try next, from the colony's coats and how its haulers were caught. */
function camoObservations(s: Sim): string[] {
  const c = s.trace.caught;
  const haulers = s.agents.filter((a) => a.coat !== null);
  const dark = haulers.filter((a) => a.coat === 1).length;
  const total = s.fleets.reduce((n, f) => n + f.delivered, 0);
  const share = total ? Math.round((100 * player(s).delivered) / total) : 50;
  const out: string[] = [];
  if (dark === 0 || dark === haulers.length)
    out.push(
      `Every hauler wore one coat, so a guard that caught one was hunting all of them: ${c.hidden} of ${c.hidden + c.shown} catches were of haulers that matched the ground, and your haulers slipped past unseen only ${s.trace.evaded} times. You took ${share}% of the field. Try half dark, half pale.`,
    );
  else
    out.push(`With ${dark} of ${haulers.length} haulers dark, a guard hunting one coat still missed the other wherever it matched the ground: your haulers slipped past unseen ${s.trace.evaded} times. You took ${share}% of the field. Try all of one coat, and compare.`);
  out.push('Camouflage works only against the ground under a hauler, and a predator that has learned a coat sees through it: a coat is safest while it is rare.');
  return out;
}

/** Lure: what to try next, from how many forgers the rival fielded and how your haulers read trails. */
function lureObservations(s: Sim): string[] {
  const c = player(s).cfg;
  const doubt = c.doubt ?? 0;
  const always = c.trailPick === 'always';
  const forgers = s.agents.filter((a) => a.role === 'forger').length;
  const total = s.fleets.reduce((n, f) => n + f.delivered, 0);
  const share = total ? Math.round((100 * player(s).delivered) / total) : 50;
  const lost = Math.round(s.trace.lureTicks / TPS / 60);
  const out: string[] = [];
  if (!forgers) out.push(`With no forgers the colonies are alike, and you took ${share}% of the field. Now give the rival 3 forgers and watch your share.`);
  else {
    out.push(
      `${forgers} forger${forgers === 1 ? '' : 's'} led your haulers to nothing ${s.trace.misled} times and cost them ${lost} hauler-minute${lost === 1 ? '' : 's'}: time they did not spend hauling, on a field the rival could take instead. You took ${share}% of it.`,
    );
    if (forgers >= 6) out.push(`With ${forgers} of its ${s.level.budget} agents forging, the rival has few haulers left to take the ore yours miss. Try 3: do fewer forgers help it more?`);
    if (!doubt) out.push(`Your haulers trusted every trail${always ? ' and always took the strongest branch' : ''}. Try 20 s of doubt after a dead end${always ? ', or haulers that usually take the stronger branch' : ''}.`);
    else if (doubt >= 60) out.push(`${doubt} s is a long time to ignore every trail. Try less: most of what doubt saves, it saves in the first 20 s.`);
  }
  out.push('A mimic does well only while it is rare: a few forgers tip the field, but each one is a hauler the rival does without.');
  return out;
}

/** What a run with several fleets suggests trying next: how the ore split, and what to compare. */
function fleetObservations(s: Sim): string[] {
  const total = s.fleets.reduce((n, f) => n + f.delivered, 0);
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const out: string[] = [];
  if (!total) return ['No fleet brought any ore home. Add haulers, or scouts to find the deposits.'];
  out.push(`Of ${total} ore brought home, ${s.fleets.map((f) => `fleet ${fleetLetter(f.id)} took ${pct(f.delivered / total)}`).join(' and ')}.`);
  out.push(...phaseLines(s));
  const same = s.fleets.every((f) => JSON.stringify(f.startCfg) === JSON.stringify(s.fleets[0].startCfg));
  const rival = rivalFleet(s);
  // A rival follows the player's rules, so the only difference between the fleets is its stance.
  if (rival)
    out.push(
      rival.startCfg.aggression === 'passive'
        ? 'The rival was passive, so both fleets worked the same way: any gap between them came from the dice.'
        : `The rival was ${rival.startCfg.aggression}: its guards were the one thing it had that your fleet did not. Run it again with the rival passive to see the split with nothing but chance between the fleets.`,
    );
  else if (same)
    out.push('Both fleets started on the same rules, so any gap between them came from the dice and where their bases sit. Give one fleet a different rule and see whether it pulls ahead.');
  else
    out.push('The fleets started on different rules. Set them the same and run again: if the split stays where it was, the rules were not what made the difference.');
  if (s.deposits.every((d) => d.amt <= 0))
    out.push('Every deposit ran dry. Once the field is mined out, a faster fleet cannot pull further ahead, so look at who got there first: the ore chart in this report shows when each fleet\'s line flattens.');
  return out;
}

/** Free Play and Sandbox: a run that goes on until all the ore is home. Where the time went, and one change to try. */
function openObservations(s: Sim): string[] {
  const c = player(s).cfg;
  const { waitFrac } = stats(s);
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const out: string[] = [];
  if (s.peakStuck >= 6)
    out.push(`At the worst moment ${s.peakStuck} agents were stuck at once. Look on the map for the narrows where loaded and empty haulers meet head-on.`);
  if (waitFrac >= 0.1) out.push(`Agents spent ${pct(waitFrac)} of their time waiting on one another.`);
  if (c.policy !== 2)
    out.push('Try Priority right of way on the same map (Reset map keeps it): loaded haulers go first, so a crowd in the narrows drains toward base instead of locking.');
  else out.push('Try Shuffle right of way on the same map (Reset map keeps it), and watch where the crowds form.');
  if (c.comm === 'silent' && !(c.crew.scout ?? 0))
    out.push('Every hauler searched alone. Try trails or radio with a couple of scouts, and see how much sooner the far deposits are found.');
  return out;
}

/** What a colony that evolves suggests trying next (Evolution), from how its make-up moved. */
function evolutionObservations(s: Sim): string[] {
  const e = player(s).cfg.evolve!;
  const tr = s.trace.growth;
  const out: string[] = [];
  const clockAt = (k: number) => {
    const v = Math.round((k * TRACE_EVERY) / TPS);
    return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
  };
  // When a type was first gone from the colony's haulers, if it was.
  const gone = (i: number) => tr.findIndex((g) => g.genes && g.genes.reduce((a, b) => a + b, 0) > 0 && !g.genes[i]);
  if (!e.fade) out.push("The near ore never faded, so heavy haulers kept their edge all run. Set it to fade and watch the colony's make-up turn.");
  else if (s.tick < (e.fade + e.fadeFor + 300) * TPS)
    out.push('The near ore had only begun to fade when the run ended. Start the fade earlier, or make it quicker, to give the colony time to turn.');
  const light = gone(0);
  if (light >= 0 && !e.mutation)
    out.push(`With no mutation, the light type was gone by ${clockAt(light)} and could never come back. Try a little mutation, and see whether the colony can turn once the near ore runs short.`);
  else if (light >= 0)
    out.push(
      tr[tr.length - 1].genes?.[0]
        ? `The light type was gone for a while from ${clockAt(light)}, and mutation brought it back. With less mutation, how long does the colony take to turn?`
        : `The light type was gone by ${clockAt(light)}, and none were alive at the end. With more mutation, does it come back once the near ore runs short?`,
    );
  if (e.fade && e.mutation) out.push('Try no mutation, or a later fade. Does the colony still turn, and how quickly?');
  out.push("Watch the two charts together: the colony's make-up turns after the light and heavy lines cross, not before. Nobody decides it: newborns simply take after whoever brought ore home lately.");
  return out;
}

/** What two colonies that breed guards suggest trying next (Co-evolution), from how many guards each came to. */
function raceObservations(s: Sim): string[] {
  const b = player(s).cfg.breed!;
  const tr = s.trace.growth;
  const out: string[] = [];
  const at = (k: number) => {
    const v = Math.round((k * TRACE_EVERY) / TPS);
    return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
  };
  const peak = (f: number) =>
    tr.reduce((best, g, k) => ((g.guards?.[f]?.guards ?? 0) > best.n ? { n: g.guards![f].guards, k } : best), { n: 0, k: 0 });
  const [a, r] = [peak(0), peak(1)];
  if (a.n && r.n)
    out.push(`Your colony had the most guards at ${at(a.k)}, ${a.n} of them, and the rival's at ${at(r.k)}, ${r.n}. Follow the two lines on the guard chart: after one climbs, how long until the other does?`);
  else out.push('Guards were hardly bred at all. Alarm only comes home with a hauler that was hit, so colonies that seldom meet in the lanes have nothing to answer.');
  if (b.threshold <= 0.1) out.push('Make the colonies slower to take alarm, and run it again on the same map: do the guard counts still climb together, or does each wander on its own?');
  else out.push('Make the colonies quicker to take alarm, and run it again on the same map: does the race start sooner, and climb higher?');
  out.push('Your alarm settings are the rival\'s too, so they change the race, not who wins it: expect each colony to take about half the ore whatever you set. Compare how much the two bring home between them.');
  return out;
}

/** What a growing colony's run suggests trying next (Boom and Bust), from the shape it took. */
function growthObservations(s: Sim): string[] {
  const g = player(s).cfg.growth;
  const tr = s.trace.growth;
  if (!g || tr.length < 2) return [];
  const c = cycles(s);
  const stripped = s.deposits.every((d) => d.amt <= 0);
  const out: string[] = [];
  if (c.shape === 'cycles') {
    const suggestion = stripped && g.cap > 40
      ? 'Lower "Most agents" below the size the ore can feed, say 40, and run it again: does it settle, and does it bring home more?'
      : 'Compare the colony chart with the ore left before changing "Most agents".';
    out.push(`The colony boomed ${c.booms} times and crashed after each. ${suggestion}`);
  } else if (c.shape === 'extinct') {
    const note = stripped && (g.seep ?? 0) === 0 ? ' With no seepage, a deposit stripped bare never grows back.' : '';
    const suggestion = stripped && g.cap > 10 ? ' Try a lower "Most agents", so the deposits are never stripped bare.' : '';
    out.push(`The colony died out.${note}${suggestion}`);
  } else if (c.shape === 'collapse')
    out.push(`The colony crashed from ${c.peak} to ${c.end} and never boomed again. Try faster regrowth or more seepage, and see whether the deposits come back while some of the colony is still alive to work them.`);
  else if (c.peak >= g.cap)
    out.push(`The colony held at its limit of ${g.cap}. Raise "Most agents" and look for the size at which it starts to boom and bust, and watch the ore it brings home as you do.`);
  else out.push(`The colony settled at about ${c.end} agents, below its limit of ${g.cap}: the ore, or what agents cost to build and feed, held it there.`);
  const left = tr[tr.length - 1].ground;
  const start = tr[0].ground;
  if (start > 0 && left < start / 4)
    out.push(`The deposits ended the run nearly bare: ${Math.round(left)} of ${Math.round(start)} ore. A colony this size takes ore faster than it grows back.`);
  out.push('Watch the colony chart: the colony peaks after the ore in the ground does. Agents built in a boom go on working, and eating, after the deposits are stripped.');
  return out;
}

/** What an experiment run suggests trying next. Not hints toward a win: there is none. */
function observations(s: Sim): string[] {
  if (player(s).cfg.breed) return raceObservations(s);
  if (player(s).cfg.evolve && s.fleets.length === 1) return evolutionObservations(s);
  if (s.level.growth && s.fleets.length === 1) return growthObservations(s);
  if (s.level.lure) return lureObservations(s);
  if (s.level.camo) return camoObservations(s);
  if (s.fleets.length > 1) return fleetObservations(s);
  if (s.level.switching) return switchObservations(s);
  if (s.level.endsMinedOut) return openObservations(s);
  const c = player(s).cfg;
  const tr = s.trace;
  const diggers = c.crew.digger ?? 0;
  const open = routeOpen(s);
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const out: string[] = [];
  if (!diggers) out.push('With no diggers, every cave-in stays where it fell. Add a few and watch whether they keep up.');
  else if (open < 0.5)
    out.push(`The short way was open ${pct(open)} of the time: ${tr.fell} units fell and diggers moved ${tr.moved}. Try more diggers, or fewer cave-ins, and look for the point where clearing keeps pace with collapse.`);
  else if (open > 0.9 && c.collapse > 0)
    out.push(`${diggers} diggers kept the way open ${pct(open)} of the time. Raise the cave-in rate until they cannot, and see how the road fails: suddenly, or a little at a time.`);
  if (!c.avoidPaths && tr.onPath)
    out.push(`Diggers dropped ${tr.onPath} loads on the haulers' worn path. Turn on "keep off worn paths" and compare: the path is a mark the haulers leave without meaning to.`);
  else if (c.avoidPaths)
    out.push('Diggers kept off the path the haulers wore. Turn that off and see where the rubble goes instead.');
  const again = tr.moved - tr.fresh;
  if (tr.moved && again > tr.moved * 0.3 && c.drop !== 'clear')
    out.push(`${pct(again / tr.moved)} of the rubble diggers picked up had been moved before. Try a different pile limit and watch how many piles form.`);
  return out;
}

/**
 * How the crew answered each rockfall that closed the road: when the first worker turned to digging, when
 * the road reopened, and when the last went back to hauling. Times are seconds after the fall, -1 if it
 * never happened before the run ended.
 */
export function closureResponses(s: Sim) {
  const open = s.level.route?.open ?? Infinity;
  const digging = (k: number) => {
    const d = s.trace.diggerSeries[k];
    return d ? d.search + d.dig + d.carry + d.wait : 0;
  };
  const n = s.trace.route.length;
  const secs = (k: number, k0: number) => ((k - k0) * TRACE_EVERY) / TPS;
  return s.falls
    .filter((f) => f.closes && f.t <= s.tick)
    .map((f) => {
      const k0 = Math.ceil(f.t / TRACE_EVERY);
      let dig = -1, reopen = -1, done = -1, peak = 0;
      for (let k = k0; k < n; k++) {
        if (dig < 0 && digging(k) > 0) dig = secs(k, k0);
        if (reopen < 0 && k > k0 && s.trace.route[k] <= open) reopen = secs(k, k0);
        if (reopen < 0) peak = Math.max(peak, digging(k));
        if (reopen >= 0 && digging(k) === 0) { done = secs(k, k0); break; }
      }
      return { t: f.t, dig, reopen, done, peak };
    });
}

/** All Hands: how the crew answered the big falls, and what to try next. */
function switchObservations(s: Sim): string[] {
  const c = player(s).cfg;
  const at = (t: number) => { const v = Math.round(t / TPS); return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`; };
  const out: string[] = [];
  const rs = closureResponses(s);
  for (const r of rs)
    out.push(
      `The fall at ${at(r.t)} closed the road. ` +
        (r.dig < 0 ? 'Nobody turned to digging.' : `The first worker turned to digging ${Math.round(r.dig)} s later, and up to ${r.peak} dug at once. `) +
        (r.dig < 0 ? '' : r.reopen < 0 ? 'The road never reopened.' : r.done < 0 ? `The road reopened after ${Math.round(r.reopen)} s, and some were still digging at the end.` : `The road reopened after ${Math.round(r.reopen)} s, and the last digger went back to hauling ${Math.round(r.done - r.reopen)} s after that.`),
    );
  out.push(
    c.comm === 'radio'
      ? 'Run it silent and compare: when each worker finds the road closed only by walking up to it, how much later does the digging start?'
      : 'Turn the radio on and compare: news of the closure, and of the way through, reaches workers before they walk up to it.',
  );
  const slow = rs.some((r) => r.dig > 20);
  out.push(
    slow
      ? `With a threshold of ${c.threshold}, workers waited a while before digging. Lower it and see whether the road opens sooner, or too many dig at once.`
      : `Raise the threshold above ${c.threshold} and watch the digging start later, or widen the gap and see how long workers keep digging once the road opens.`,
  );
  return out;
}

/**
 * Share of the run the short way was open, from the route samples, or of only the last `tail` of it
 * (a fraction). 0 on missions without a route.
 */
export function routeOpen(s: Sim, tail = 1): number {
  const r = s.level.route;
  const v = s.trace.route.slice(1);
  if (!r || !v.length) return 0;
  const end = v.slice(Math.floor(v.length * (1 - tail)));
  return end.filter((n) => n <= r.open).length / end.length;
}

/** Every deposit is empty, none is still to surface, and nobody is carrying ore home. */
export function minedOut(s: Sim): boolean {
  return s.deposits.every((d) => d.amt <= 0) && !s.events.some((e) => e.t > s.tick) && s.agents.every((a) => a.carry <= 0);
}

/** Run until the mission ends. Used by replays, tests and balance scripts. */
export function runToEnd(s: Sim) {
  while (!s.over) step(s);
  return s;
}

// ---------------------------------------------------------------- scoring

export function stats(s: Sim) {
  return {
    explored: s.seenCount / s.passable,
    waitFrac: s.agentTicks ? s.waitTicks / s.agentTicks : 0,
    timeLeftFrac: (s.limit - s.tick) / s.limit,
  };
}

export function starsFor(s: Sim): number {
  if (s.over !== 'win') return 0;
  const left = stats(s).timeLeftFrac;
  return left >= 0.2 ? 3 : left >= 0.08 ? 2 : 1;
}

/** Plain-language hints on what held the fleet back. Experiments get observations instead. */
export function debrief(s: Sim): string[] {
  if (s.level.experiment) return observations(s);
  const { explored, waitFrac } = stats(s);
  const c = player(s).cfg;
  const tips: string[] = [];
  const scouts = c.crew.scout ?? 0;
  const beacons = c.crew.beacon ?? 0;
  const offersBeacons = rolesOf(s.level).includes('beacon');
  const board = !!player(s).picture && c.board !== 'none';
  if (c.comm === 'silent' && scouts > 0 && !board)
    tips.push('Your scouts found things but had no way to tell anyone. In silent mode they only use up budget.');
  if (beacons > 0 && c.comm !== 'radio') tips.push('Beacons only relay radio. Without radio they just stand there.');
  if (beacons > 1 && c.comm === 'radio' && c.spacing > (c.beaconRange ?? c.range))
    tips.push(`Beacons set out ${c.spacing} cells apart, but their radios only reach ${c.beaconRange ?? c.range}. Each beacon was out of earshot of the next, so news could not hop along the chain.`);
  if (explored < 0.4 && s.over === 'lose')
    tips.push(`Only ${Math.round(explored * 100)}% of the map was ever seen. Scouts see 7 cells, haulers 2.`);
  if (c.policy === 0 && s.peakStuck >= 2)
    tips.push('Stubborn agents facing each other never back down. That is a deadlock. Try Priority.');
  else if (waitFrac > 0.2)
    tips.push(`Agents spent ${Math.round(waitFrac * 100)}% of their time waiting on each other. Another right-of-way rule may move them faster.`);
  if (c.policy === 1 && s.detours >= 5)
    tips.push(`Agents gave up on a jammed path and took another way ${s.detours} times. Where there is no other way, they still have to shuffle through.`);
  if (hasRival(s.level)) {
    if (s.spilled > 0 && c.contest === 'share')
      tips.push(`Guards knocked ${s.spilled} ore out of your haulers, ${s.knocks} loads, near the deposits they claimed. The ore fell where it was knocked, and the guards marked the way to it for their own haulers.`);
    else if (s.spilled > 0)
      tips.push(`Guards still knocked ${s.spilled} ore out of your haulers. Each hauler keeps clear only of where it has seen a guard itself, and on trails a hauler that turns away often has nowhere else it knows of to go.`);
    if (c.rival === 'passive' && c.contest === 'avoid')
      tips.push('A passive rival fields no guards, so there was nothing to keep clear of: the fleets were equal.');
    if (c.rival !== 'passive' && s.shoves >= 20)
      tips.push(`The rival's guards pushed your haulers away from the deposits they claimed ${s.shoves} times.`);
  }
  if (s.level.board && s.over === 'lose') {
    const p = player(s).picture!;
    if (!board)
      tips.push('Each agent knew only what it had seen and what agents near it said, so no two knew the same map. A board at base gives the whole fleet one picture.');
    else if (c.board === 'base' && p.syncs)
      tips.push(`The board is only as fresh as the last trip home: an agent came back to it after ${Math.round(p.staleness / p.syncs / TPS)} s on average. A live link keeps agents near base up to date, for a price.`);
  }
  if (s.over === 'lose' && s.events.length && c.comm !== 'radio' && !board)
    tips.push('New deposits surfaced mid-run. A trail only leads to one after a scout walks it home; radio spreads a sighting the moment anyone sees it.');
  if (c.comm === 'radio' && scouts === 0 && !s.level.surveyed) tips.push('Radio with no scouts only works once a hauler stumbles on something.');
  if (c.comm === 'radio' && s.unheard >= 2)
    tips.push(`${s.unheard} finds were radioed with nobody in range to hear them. A longer radio range reaches more of the fleet.`);
  if (s.over === 'lose' && offersBeacons && c.comm === 'radio' && c.hops === 0 && beacons === 0)
    tips.push('News from far away never made it back. Let agents pass on what they hear (relay hops), or set out beacons to carry it.');
  if (s.level.switching && s.over === 'lose') {
    const workers = s.agents.filter((a) => a.worker && !a.fleet).length;
    const peak = Math.max(0, ...s.trace.diggerSeries.map((d) => d.search + d.dig + d.carry + d.wait));
    if (c.comm !== 'radio')
      tips.push('Each worker found every blockage by walking up to it. On the radio, workers near one tell each other at once, and say so again when a way opens.');
    if (peak >= workers - 1)
      tips.push(`At one point ${peak} of your ${workers} workers were digging at once, more than a canyon face has room for. Everyone cut off waits at the face, and given long enough all of them dig.`);
    else if (routeOpen(s) < 0.7)
      tips.push(`The road was open only ${Math.round(routeOpen(s) * 100)}% of the time. With a threshold of ${c.threshold}, workers waited too long to start digging. Try a lower threshold, or a wider spread so the keenest go first.`);
  }
  if (s.hasRubble && s.over === 'lose' && !s.level.switching) {
    const tr = s.trace;
    const diggers = c.crew.digger ?? 0;
    const churn = tr.moved - tr.fresh;
    if (!diggers) tips.push('Nobody moved any rubble, so every trip to the far side went the long way round. Only diggers can clear it.');
    else if (!tr.moments.some((m) => m.kind === 'opened'))
      tips.push(`${diggers} diggers never broke through. More diggers work the wall faster, and a lower pile limit keeps the small piles they make from pulling them away from it.`);
    if (diggers && churn > tr.moved * 0.3)
      tips.push(`${Math.round((churn / tr.moved) * 100)}% of the rubble diggers picked up was rubble another digger had already moved. Small piles out of sight of the wall drew diggers away from it.`);
  }
  if (s.over === 'lose' && !tips.length)
    tips.push(`You were ${s.quota - player(s).delivered} ore short. Try a different mix of agents.`);
  if (s.over === 'win' && !tips.length)
    tips.push(
      starsFor(s) < 3
        ? 'Faster is possible. Try a different mix of agents, or another way to share news.'
        : s.level.random
          ? 'Clean run. Press Try again for a fresh map and see whether the same rules still hold.'
          : LEVELS[LEVELS.length - 1].id === s.level.id
            ? 'Clean run. Try the mission again with other rules, and see which of them it really needs.'
            : 'Clean run. Try the next mission, where the same rules will break.',
    );
  return tips;
}

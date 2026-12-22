import { TPS } from './grid';
import { TRACE_EVERY, routeOpen, runBaseOf, runFrom, stats, player, withDefaults } from './sim';
import type { Growth, Level, Role, Settings, Sim } from './types';
import { RACE, guardRace } from './cycles';

/**
 * What each mission teaches, and how to check a run against it.
 *
 * A lesson is a claim that one set of rules beats another on one measure. The check compares the
 * player's opening rules with the other side of the claim on the same map and dice, so any
 * difference comes from that rule, and then repeats the pair with new dice. A single run is mostly
 * the luck of the seed, so the check can come out three ways: it shows the lesson, it went the other
 * way, or the two were too close to call.
 *
 * A lesson about how the colony behaves, not which rules do better, is checked on the run itself instead
 * (`observe`): it shows the behaviour, it did not, or the run could not tell. New dice say how often it holds.
 */

export interface Measure {
  /** What is measured, as a noun phrase: "time spent waiting". */
  name: string;
  of: (s: Sim) => number;
  /** True if a bigger number is better. */
  higher: boolean;
  /** The smallest difference that counts; anything closer is "about even". */
  tol: number;
  /** A run on this measure, for a sentence: "31% of agent time", "won at 2:14". */
  show: (s: Sim) => string;
}

export interface Side {
  /** The other side of the claim, as a short label: "one relay hop". */
  label: string;
  patch: Partial<Settings>;
  /** True if the lesson says the player's rules should do better than this side. */
  mineBetter: boolean;
}

export interface Lesson {
  /** The mission's idea, as on the mission list. */
  concept: string;
  /** What the mission teaches, in two or three sentences. */
  idea: string;
  /** The claim the check tests, in words: "Relay hops get news of far finds home sooner." */
  claim: string;
  /** The rules to compare the run with, or none if this mission makes no testable claim. */
  other?: (c: Settings) => Side;
  measure?: Measure;
  /** Why a run can go against the claim, said when one does. */
  caveat?: string;
  /** For a claim about the run itself, with no other rules to compare: what to look for, and how a run showed it. */
  observe?: Observation;
}

/** A claim checked on one run: how it came out, in words. */
export interface Observation {
  /** What the check looks for, for the note under it. */
  name: string;
  of: (s: Sim) => Observed;
}

export interface Observed {
  verdict: Verdict;
  /** What happened in the run, in sentences. */
  text: string[];
}

const RULE_NAMES: Record<Exclude<keyof Settings, 'crew' | 'growth' | 'evolve' | 'breed'>, string> = {
  comm: 'communication',
  curiosity: 'scout curiosity',
  policy: 'right-of-way rule',
  memory: 'trail memory',
  range: 'radio range',
  scoutRange: 'scout radio range',
  beaconRange: 'beacon radio range',
  hops: 'relay hops',
  spacing: 'beacon spacing',
  pileLimit: 'rubble pile limit',
  collapse: 'cave-in rate',
  avoidPaths: 'worn-path avoidance',
  drop: 'rubble drop rule',
  threshold: 'task-switching threshold',
  spread: 'threshold spread',
  gap: 'switch-back gap',
  board: 'board access',
  rival: 'rival stance',
  contest: 'hauler response to the rival',
  prior: 'starting survey',
  aggression: 'guard stance',
  pick: 'deposit selection rule',
  doubt: 'trail doubt',
  trailPick: 'which branch haulers take at a fork',
  dark: 'the share of dark coats',
  forgers: 'the number of forgers',
};
const ROLE_NAMES: Record<Role, string> = {
  scout: 'the number of scouts',
  hauler: 'the number of haulers',
  beacon: 'the number of beacons',
  digger: 'the number of diggers',
  guard: 'the number of guards',
  forger: 'the number of forgers',
};
const GROWTH_NAMES: Record<keyof Growth, string> = {
  cost: 'birth cost',
  upkeep: 'upkeep',
  life: 'agent lifespan',
  cap: 'population cap',
  start: 'starting store',
  regrow: 'ore regrowth',
  seep: 'ore seep',
};

/** Names the settings that actually differ after applying a comparison patch. */
export function changedSettings(level: Level, from: Settings, patch: Partial<Settings>): string[] {
  const before = withDefaults(level, from);
  const baseGrowth = from.growth ?? patch.growth;
  const after = withDefaults(level, {
    ...from,
    ...patch,
    crew: { ...from.crew, ...patch.crew },
    ...(baseGrowth ? { growth: { ...baseGrowth, ...patch.growth } } : {}),
    ...(from.evolve ?? patch.evolve ? { evolve: { ...(from.evolve ?? patch.evolve)!, ...patch.evolve } } : {}),
  });
  const names: string[] = [];
  for (const key of Object.keys(RULE_NAMES) as (keyof typeof RULE_NAMES)[])
    if (before[key] !== after[key]) names.push(RULE_NAMES[key]);
  for (const role of Object.keys(ROLE_NAMES) as Role[])
    if ((before.crew[role] ?? 0) !== (after.crew[role] ?? 0)) names.push(ROLE_NAMES[role]);
  for (const key of Object.keys(GROWTH_NAMES) as (keyof Growth)[])
    if (before.growth?.[key] !== after.growth?.[key]) names.push(GROWTH_NAMES[key]);
  if (before.evolve?.mutation !== after.evolve?.mutation) names.push('mutation rate');
  if (before.evolve?.fade !== after.evolve?.fade || before.evolve?.fadeFor !== after.evolve?.fadeFor) names.push('when the near ore fades');
  return names;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const sec = (t: number) => `${Math.round(t / TPS)} s`;

/** Average wait from `from` to a hauler knowing, over the deposits `pick` chooses; never known counts as the rest of the run. */
function newsDelay(s: Sim, pick: (d: Sim['trace']['deposits'][number]) => boolean, from: 'seen' | 'surfaced') {
  const ds = s.trace.deposits.filter((d) => !d.dropped && pick(d) && d[from] >= 0 && (from !== 'seen' || d.seen >= 0));
  if (!ds.length) return 0;
  return ds.reduce((n, d) => n + ((d.known >= 0 ? d.known : s.tick) - d[from]), 0) / ds.length;
}

/** A single number for how a quota run went: wins score above 1, sooner higher; losses score ore over quota. */
const progress = (s: Sim) => (s.over === 'win' ? 1 + (s.limit - s.tick) / s.limit : player(s).delivered / s.quota);
const clock = (t: number) => { const v = Math.round(t / TPS); return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`; };
/** The player's share of all the ore every fleet brought home. */
const shareOfField = (s: Sim) => {
  const all = s.fleets.reduce((n, f) => n + f.delivered, 0);
  return all ? player(s).delivered / all : 0;
};
const SHARE: Measure = {
  name: 'your share of the field',
  of: shareOfField,
  higher: true,
  tol: 0.03,
  show: (s) => `${pct(shareOfField(s))} of the field (${player(s).delivered} of ${s.fleets.reduce((n, f) => n + f.delivered, 0)} ore)`,
};
/** Ore home by the end of a run with no quota. Within 5 ore counts as even. */
const ORE: Measure = {
  name: 'ore home',
  of: (s) => player(s).delivered,
  higher: true,
  tol: 5,
  show: (s) => `${player(s).delivered} ore home`,
};
const RESULT: Measure = {
  name: 'how the run ended',
  of: progress,
  higher: true,
  tol: 0.05,
  show: (s) => (s.over === 'win' ? `won at ${clock(s.tick)}` : `lost with ${player(s).delivered} of ${s.quota} ore`),
};
/** Whether an open-ended run (Free Play, Sandbox) ended with every unit of ore home, before the storm. */
export const allHome = (s: Sim) => s.over === 'done' && s.tick < s.limit;
/** How soon the fleet brought every unit of ore home, on a run that goes on until it has (Free Play, Sandbox). */
const ALL_HOME: Measure = {
  name: 'time to bring all the ore home',
  // A run the storm ended first counts as taking the whole run.
  of: (s) => (allHome(s) ? s.tick : s.limit),
  higher: false,
  tol: 10 * TPS,
  show: (s) => (allHome(s) ? `all the ore home at ${clock(s.tick)}` : `${player(s).delivered} ore home when the storm came`),
};
const at = (t: number) => { const v = Math.round(t / TPS); return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`; };

/**
 * All Hands: after each rockfall that closed the road, did the crew turn to digging (at least half of it at
 * once before the road reopened), and once it reopened, go back to hauling (digging down to a quarter of that
 * peak or less; a few held up at the smaller falls may still dig)? A road still shut at the end cannot show
 * the turn back, so that run cannot tell; nor can one that reopened in the last BACK_TIME, too late for diggers
 * to finish their loads and go back.
 */
const BACK_TIME = 30 * TPS;
function switchedAndBack(s: Sim): Observed {
  const tr = s.trace;
  const open = s.level.route?.open ?? Infinity;
  const workers = s.agents.filter((a) => a.worker).length;
  const digging = (k: number) => { const d = tr.diggerSeries[k]; return d ? d.search + d.dig + d.carry + d.wait : 0; };
  const falls = s.falls.filter((f) => f.closes && f.t <= s.tick);
  if (!falls.length) return { verdict: 'even', text: ['No rockfall closed the road in this run, so there was nothing to switch for.'] };
  const text: string[] = [];
  let against = false;
  let shut = false;
  for (const f of falls) {
    const k0 = Math.ceil(f.t / TRACE_EVERY);
    let peak = 0, reopen = -1, back = -1;
    for (let k = k0; k < tr.route.length; k++) {
      if (reopen < 0) {
        peak = Math.max(peak, digging(k));
        if (k > k0 && tr.route[k] <= open) reopen = k;
      } else if (digging(k) <= peak / 4) { back = k; break; }
    }
    const when = (k: number) => at(k * TRACE_EVERY);
    if (peak < workers / 2) {
      against = true;
      text.push(`The fall at ${at(f.t)} closed the road, and at most ${peak} of ${workers} workers turned to digging.`);
    } else if (reopen < 0) {
      shut = true;
      text.push(`The fall at ${at(f.t)} closed the road, and up to ${peak} of ${workers} workers turned to digging, but the road was still shut at the end.`);
    } else if (back < 0 && s.tick - reopen * TRACE_EVERY < BACK_TIME) {
      shut = true;
      text.push(`The fall at ${at(f.t)} closed the road, and up to ${peak} of ${workers} workers turned to digging. The road reopened at ${when(reopen)}, too close to the end for the turn back to show.`);
    } else if (back < 0) {
      against = true;
      text.push(`The fall at ${at(f.t)} closed the road, and up to ${peak} of ${workers} workers turned to digging. The road reopened at ${when(reopen)}, but most were still digging at the end.`);
    } else
      text.push(`The fall at ${at(f.t)} closed the road, and up to ${peak} of ${workers} workers turned to digging. The road reopened at ${when(reopen)}, and by ${when(back)} most were hauling again.`);
  }
  return { verdict: against ? 'against' : shut ? 'even' : 'shown', text };
}

/** A colony's mean hauler type at trace sample k, from 0 (all light) to GENE.types - 1 (all heavy); NaN with no haulers. */
function meanType(s: Sim, k: number): number {
  const g = s.trace.growth[k]?.genes;
  const n = g ? g.reduce((a, b) => a + b, 0) : 0;
  return n ? g!.reduce((a, c, i) => a + c * i, 0) / n : NaN;
}

/**
 * Evolution: while the near ore was plentiful (until it had finished fading), did the colony turn heavy (a mean
 * type of at least HEAVY), and by the end (the last minute), had it turned light (TURN lower than its peak, or more)?
 * Less than half that turn goes against it; between, and a run that ends too soon after the fade, cannot tell.
 * Also says when light haulers first brought home more ore each than heavy ones.
 */
const HEAVY = 1.8;
const TURN = 0.75;
function turnedLight(s: Sim): Observed {
  const e = player(s).cfg.evolve;
  const tr = s.trace.growth;
  if (!e?.fade) return { verdict: 'even', text: ['The near ore never faded in this run, so nothing pressed the colony to change.'] };
  const K = (sec: number) => Math.round((sec * TPS) / TRACE_EVERY);
  const last = tr.length - 1;
  const done = K(e.fade + e.fadeFor);
  let peak = -Infinity, peakK = 0;
  for (let k = 0; k <= Math.min(done, last); k++) if (meanType(s, k) > peak) [peak, peakK] = [meanType(s, k), k];
  const tail = [];
  for (let k = Math.max(0, last - K(60)); k <= last; k++) tail.push(meanType(s, k));
  const end = tail.reduce((a, b) => a + b, 0) / tail.length;
  // When light haulers (the lighter half of the types) first brought home more ore each than heavy ones, in the
  // minute ending at sample k, and again the minute after: one minute alone is often chance.
  const lighter = (k: number) => {
    const a = tr[k - K(60)], b = tr[k];
    if (!a?.oreBy || !b?.oreBy || !b.genes) return false;
    const half = b.genes.length / 2;
    const rate = (lo: number, hi: number) => {
      let ore = 0, n = 0;
      for (let i = lo; i < hi; i++) [ore, n] = [ore + b.oreBy![i] - a.oreBy![i], n + b.genes![i]];
      return n ? ore / n : 0;
    };
    return rate(0, half) > rate(half, b.genes.length);
  };
  let cross = -1;
  for (let k = Math.max(K(e.fade), K(60)); k + K(60) <= last && cross < 0; k += K(60)) if (lighter(k) && lighter(k + K(60))) cross = k;
  const f = (v: number) => v.toFixed(1);
  const text = [`While the near ore was plentiful, the colony's mean type rose to ${f(peak)} by ${at(peakK * TRACE_EVERY)} (0 is all light, 3 all heavy).`];
  text.push(`The near ore began to fade at ${at(e.fade * TPS)}${cross >= 0 ? `, and from ${at(cross * TRACE_EVERY)} light haulers brought home more ore each than heavy ones` : ''}.`);
  if (s.tick < (e.fade + e.fadeFor + 300) * TPS) {
    text.push(`The run ended too soon after the fade for the colony to turn: its mean type was ${f(end)} at the end.`);
    return { verdict: 'even', text };
  }
  if (peak < HEAVY) {
    text.push(`The colony never turned mostly heavy, so there was no turn back to see; its mean type was ${f(end)} at the end.`);
    return { verdict: e.fade < 120 ? 'even' : 'against', text };
  }
  const drop = peak - end;
  text.push(`By the end its mean type was ${f(end)}${drop >= TURN ? ': the colony had turned light.' : drop < TURN / 2 ? ': it had hardly turned.' : ': it had turned only partway.'}`);
  return { verdict: drop >= TURN ? 'shown' : drop < TURN / 2 ? 'against' : 'even', text };
}

/**
 * Co-evolution: did both colonies' guard shares rise and fall, and in step? Read from the run with `guardRace`
 * (src/sim/cycles.ts, docs/coevolution.md): shown when each share swung both ways by RACE.swing at least twice and
 * the two moved together (correlated above RACE.r at a lag of up to RACE.lag seconds); against when either share
 * hardly moved (fewer than two swings of RACE.least) or they did not move together; too close to call otherwise.
 */
function racedInStep(s: Sim): Observed {
  const r = guardRace(s);
  if (!r) return { verdict: 'even', text: ['Only one colony bred guards in this run, so there was no race to see.'] };
  const times = (n: number) => (n === 0 ? 'never' : n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
  const text = [
    `Your colony's guards peaked at ${pct(r.peak[0])} of it, the rival's at ${pct(r.peak[1])}.`,
    `Your guard share rose or fell by ${Math.round(RACE.swing * 100)} points or more ${times(r.swings[0])}, the rival's ${times(r.swings[1])}.`,
  ];
  const together = !Number.isNaN(r.r) && r.r > RACE.r;
  const sec = Math.abs(r.lag);
  const lag = sec < 30 ? 'at the same time' : `about ${Math.round(sec / 10) * 10} s ${r.lag > 0 ? 'behind yours' : 'ahead of yours'}`;
  text.push(together
    ? `The two shares moved together, the rival's ${lag} (correlation ${r.r.toFixed(2)}).`
    : `The two shares did not move together (correlation ${Number.isNaN(r.r) ? 'none' : r.r.toFixed(2)}).`);
  if (r.swings[0] >= 2 && r.swings[1] >= 2 && together) return { verdict: 'shown', text };
  if (r.small[0] < 2 || r.small[1] < 2 || !together) {
    text.push(r.small[0] < 2 || r.small[1] < 2 ? "One colony's guards hardly rose and fell at all." : "Each colony's guards rose and fell, but not in answer to the other's.");
    return { verdict: 'against', text };
  }
  text.push('Both shares moved together, but too little to call it a race.');
  return { verdict: 'even', text };
}

/** What an observed check found, in sentences: this run first, then the new dice. */
export function observeText(lesson: Lesson, here: Observed, more: Observed[]): string[] {
  const out = [
    ...here.text,
    here.verdict === 'shown'
      ? 'This run shows the lesson.'
      : here.verdict === 'against'
        ? `This run did not show it. ${lesson.caveat ?? 'One run is partly luck.'}`
        : 'This run could not show all of it.',
  ];
  if (more.length) {
    const n = (v: Verdict) => more.filter((r) => r.verdict === v).length;
    const parts = [`it showed in ${n('shown')} of ${more.length}`];
    if (n('against')) parts.push(`did not in ${n('against')}`);
    if (n('even')) parts.push(`could not tell in ${n('even')}`);
    out.push(`With new dice, ${parts.join(', ').replace(/, ([^,]*)$/, ' and $1')}.`);
  }
  return out;
}

export const LESSONS: Record<string, Lesson> = {
  'first-light': {
    concept: 'Division of labor',
    idea:
      'Scouts see far and carry nothing; haulers carry ore but see little. A fleet that splits the work, and gives scouts a way to pass on what they find, beats a fleet where every agent does everything itself.',
    claim: 'Scouts that can tell haulers what they found beat a fleet of haulers alone.',
    other: (c) =>
      (c.crew.scout ?? 0) > 0 && c.comm !== 'silent'
        ? { label: 'haulers only, no news', patch: { comm: 'silent', crew: { ...c.crew, scout: 0 } }, mineBetter: true }
        : { label: 'two scouts laying trails', patch: { comm: 'trails', crew: { ...c.crew, scout: 2 } }, mineBetter: false },
    measure: RESULT,
    caveat: 'Scouts take slots haulers could have had. When haulers happen to start near the ore, fewer hands costs more than the news gains.',
  },
  'needle-field': {
    concept: 'Persistent signals vs. broadcast',
    idea:
      'A trail stays on the ground for anyone who crosses it, but only those who cross it learn anything. Radio tells everyone in range at once, but costs fleet slots. Radio gets news of a find to the haulers sooner.',
    claim: 'Radio gets news of a find to a hauler sooner than a trail does.',
    other: (c) =>
      c.comm === 'radio'
        ? { label: 'trails instead of radio', patch: { comm: 'trails' }, mineBetter: true }
        : { label: 'radio instead of ' + (c.comm === 'trails' ? 'trails' : 'silence'), patch: { comm: 'radio' }, mineBetter: false },
    measure: { name: 'average time from a find being spotted to a hauler knowing of it', of: (s) => newsDelay(s, () => true, 'seen'), higher: false, tol: 2 * TPS, show: (s) => sec(newsDelay(s, () => true, 'seen')) },
    caveat: 'A trail can be quick when a hauler happens to be nearby, and radio costs three slots, so the fleet that has it is smaller.',
  },
  'the-gap': {
    concept: 'Coordination and deadlock',
    idea:
      'At a narrow gap someone has to give way. Stubborn agents can deadlock; Shuffle yields locally but cannot guarantee the traffic clears. Priority gives loaded haulers precedence and is the most reliable way through.',
    claim: 'Priority clears the gap more reliably than Shuffle.',
    other: (c) =>
      c.policy === 2
        ? { label: 'Shuffle right of way', patch: { policy: 1 }, mineBetter: true }
        : { label: 'Priority right of way', patch: { policy: 2 }, mineBetter: false },
    measure: { name: 'agent time spent waiting on another agent', of: (s) => stats(s).waitFrac, higher: false, tol: 0.03, show: (s) => `${pct(stats(s).waitFrac)} of agent time waiting` },
  },
  'running-dry': {
    concept: 'Adapting to change',
    idea:
      'The nearby deposits run out and new ones surface far away. A fleet can only adapt as fast as news of the change reaches it, so how news travels decides whether it switches in time.',
    claim: 'Radio, which tells every hauler in range at once, gets the fleet onto the new deposits and does better than trails.',
    other: (c) =>
      c.comm === 'radio'
        ? { label: 'trails instead of radio', patch: { comm: 'trails', crew: { ...c.crew, scout: 3 } }, mineBetter: true }
        : { label: 'radio with range 12', patch: { comm: 'radio', crew: { ...c.crew, scout: 1 }, range: 12 }, mineBetter: false },
    measure: RESULT,
    caveat: 'Some hauler hears of a new deposit within seconds either way. What radio changes is how many hear, and when the first new ore lies close to where haulers already are, that matters less.',
  },
  'echo-canyon': {
    concept: 'Networks and relays',
    idea:
      "A radio carries only as far as its sender's power, so news of a find deep in the canyon gets home only if something passes it on. Haulers' short radios reach only those nearby, and scouts' stronger ones reach farther. A beacon stands still with the strongest radio of all and passes on everything it hears, so a scout that comes within its own range of one has its news carried far in a single step.",
    claim: 'With beacons to relay it, news of the far finds reaches the fleet, and it does better than without.',
    other: (c) =>
      c.comm !== 'radio'
        ? { label: 'radio with four beacons', patch: { comm: 'radio', crew: { ...c.crew, beacon: 4 } }, mineBetter: false }
        : (c.crew.beacon ?? 0) > 0
          ? { label: 'no beacons', patch: { crew: { ...c.crew, beacon: 0 } }, mineBetter: true }
          : { label: 'four beacons', patch: { crew: { ...c.crew, beacon: 4 } }, mineBetter: false },
    measure: RESULT,
    caveat:
      'Beacons are set out at random. A beacon a scout never comes within range of hears nothing to pass on, and a hauler already deep in the canyon can hear a scout directly. When the beacons land badly, or enough haulers are there early, they have little to add.',
  },
  'shifting-ground': {
    concept: 'Stigmergy',
    idea:
      'Nobody here sends a message. Rubble lying where the rock closes in is a job; rubble moved out to open ground is not, and the path haulers wear marks where not to drop it. Each digger reacts only to the ground and to what earlier work left behind, and that is stigmergy. Left alone, the canyon fills and the short way closes for good; a crew that keeps up holds it open as long as the ground keeps falling.',
    claim: 'By the end of the run, diggers have kept the short way open, where with no diggers it has closed.',
    other: (c) =>
      (c.crew.digger ?? 0) > 0
        ? { label: 'no diggers', patch: { crew: { ...c.crew, digger: 0 } }, mineBetter: true }
        : { label: 'six diggers clearing out', patch: { crew: { ...c.crew, digger: 6 }, drop: 'clear' }, mineBetter: false },
    measure: {
      name: 'share of the last third of the run the short way was open',
      of: (s) => routeOpen(s, 1 / 3),
      higher: true,
      tol: 0.05,
      show: (s) => `the short way open ${pct(routeOpen(s, 1 / 3))} of the last ${Math.round(s.limit / TPS / 3 / 60)} minutes`,
    },
    caveat:
      'Each digger takes a hauler\'s place, and a crew too small for the cave-ins only slows the canyon filling. Diggers that heap rubble beside the road fill it too, just more slowly.',
  },
  'free-play': {
    concept: 'Emergence',
    idea:
      'No agent has a plan or sees the whole map. What the fleet does, where it searches, which deposits it works, where traffic builds, comes from simple rules each agent follows on its own. That is emergence. A rule that only suits one map is luck; the test is whether it works on any map.',
    claim: 'Sharing finds works on any map: a fleet that shares what it finds does better than haulers who each search alone.',
    other: (c) =>
      c.comm === 'silent'
        ? { label: 'trails and two scouts', patch: { comm: 'trails', crew: { ...c.crew, scout: 2 } }, mineBetter: false }
        : { label: 'haulers searching alone, silent, with no scouts', patch: { comm: 'silent', crew: { ...c.crew, scout: 0 } }, mineBetter: true },
    measure: ALL_HOME,
    caveat: 'On a map with ore close to base, haulers searching alone find it about as fast as any scout, and sharing has little to add.',
  },
  'boom-and-bust': {
    concept: 'Limits to growth',
    idea:
      'A colony that builds an agent whenever it can afford one grows fastest while the deposits are full, and soon takes ore faster than it grows back. It strips the deposits bare, the store runs dry, and the colony starves down to a few. With few left to work them, the deposits grow back, and the boom starts again. Nobody plans the cycle: each agent only hauls, and the colony\'s size answers the ore late, because agents built in a boom live on after it. Held below the size its ore can feed, the colony never strips the deposits, and brings home more.',
    claim: 'A colony held to 40 agents brings home more ore than one that grows as big as its store allows.',
    other: (c) =>
      (c.growth?.cap ?? 0) > 40
        ? { label: 'a colony held to 40 agents', patch: { growth: { ...c.growth!, cap: 40 } }, mineBetter: false }
        : { label: 'a colony that may grow to 150', patch: { growth: { ...c.growth!, cap: 150 } }, mineBetter: true },
    measure: { ...ORE, tol: 30 },
    caveat:
      'How big a colony the ore can feed depends on how fast it grows back and on what each agent costs to build and to feed, so with other settings 40 can be too many or too few. A limit a little above what the ore can feed does worse than none: the colony holds there, keeping the deposits thin, and never has the windfall of a boom.',
  },
  evolution: {
    concept: 'Natural selection',
    idea:
      'Nobody designs the colony. Each newborn takes after a hauler whose ore came home lately, so a type that brings home more is born more often. While ore is plentiful near base, heavy haulers bring home the most, and the colony turns heavy. When the near ore runs short, a heavy hauler leaves with a partial load, and only its slowness is left: light haulers, quicker to the scraps near home and to the thin ore far away, bring home more, and the colony turns light. No agent knows its own type is better or worse.',
    claim: 'While the ore near base is plentiful the colony turns heavy, and once it runs short the colony turns light.',
    observe: { name: 'the colony\'s mean type, from 0 (all light) to 3 (all heavy), while the near ore lasted and at the end', of: turnedLight },
    caveat:
      'Once ore is scarce, few haulers are born a minute, so the turn is slow, and chance moves a small colony too. A colony with no mutation can lose its light haulers before it needs them.',
  },
  'co-evolution': {
    concept: 'Arms races',
    idea:
      "Each colony breeds guards when its haulers come home hurt. Guards on one side hurt the other side's haulers, which raises the alarm there, so that colony breeds guards too, and its guards hurt the first colony's haulers in turn. A guard carries no ore, so a colony heavy with guards brings home less and breeds fewer, its guard numbers fall, and then the other side's fall too. Nobody plans the race: each colony only answers the alarm its own haulers bring home, a minute or two late, so the two guard counts chase each other up and down.",
    claim: 'When each colony breeds guards in answer to its hurt haulers, both colonies\' guard numbers rise and fall, and in step.',
    observe: { name: 'each colony\'s guards as a share of it, how often each rose and fell, and how closely the two moved together', of: racedInStep },
    caveat:
      'A race needs blows to start it: when the colonies seldom meet in the lanes, neither is hurt often enough to breed many guards. A colony that breeds guards by a fixed chance, not by its alarm, has guard numbers that wander by chance and seldom in step with the rival\'s.',
  },
  lure: {
    concept: 'Aggressive mimicry',
    idea:
      "A signal anyone can make, anyone can fake. Your scent means \"ore this way\" only because your own scouts lay it. The rival's forgers lay it too, out to nothing, and your haulers cannot tell the false from the real: a Photuris firefly answers another species' flash code the same way, and eats the male that comes. A forger carries no ore, so each one costs the rival a hauler. What it wins is your haulers' time: every minute one of them spends led astray is a minute it is not hauling, and on a field you share, ore you do not bring home the rival can. A few forgers are enough to tip the field. More are not better: each one is a hauler the rival does without. Your haulers' defence is doubt, ignoring trails for a while after one led to nothing, which costs them the real trails too. Mimicry works the same way in nature: a mimic does well only while it is rare beside the real thing.",
    // studies/lure.study.ts and docs/lure.md: the share your colony takes with and without the rival's 3 forgers.
    claim: 'When 3 of the rival\'s 16 agents are forgers, your colony, trusting its trails, takes the smaller share of the field: the time the false trails cost your haulers is ore the rival brings home.',
    other: (c) =>
      (c.forgers ?? 0) > 0
        ? { label: 'a rival with no forgers', patch: { forgers: 0 }, mineBetter: false }
        : { label: 'a rival with 3 forgers', patch: { forgers: 3 }, mineBetter: true },
    measure: SHARE,
    caveat:
      'Haulers that doubt trails for 20 s after one led them to nothing win back what the forgers took. Which branch they take at a fork matters little: a forged trail is louder than any real one, so it draws haulers either way. And a rival that makes too many of its agents forgers has too few haulers left to take the ore your haulers miss: past about 6 of 16 its share falls.',
  },
  'hidden-in-plain-sight': {
    concept: 'Camouflage',
    idea:
      'Camouflage sends nothing. A hauler that matches the ground under it is simply hard to see, as a peppered moth is on bark of its own shade. But a background is only half of it: predators learn. A guard that has just caught a dark hauler looks for dark ones, and sees through their camouflage, so a coat is safest while it is rare. A colony of one coat hands the guards an easy search image; a mix keeps them guessing.',
    claim: 'A colony with a mix of coats takes a larger share of the field than one all of one coat.',
    other: (c) =>
      (c.dark ?? 0.5) > 0 && (c.dark ?? 0.5) < 1
        ? { label: 'all dark coats', patch: { dark: 1 }, mineBetter: true }
        : { label: 'half dark, half pale', patch: { dark: 0.5 }, mineBetter: false },
    measure: SHARE,
    caveat: 'Which mix is best depends on where the deposits and the guards are: a field mostly of one shade favours that coat.',
  },
  'two-fleets': {
    concept: 'Competing approaches',
    idea:
      'Two fleets that work the same field compete whether they mean to or not: ore one takes, the other cannot. Each shares news only with its own agents, so how a fleet works, not only how big it is, decides how much of the field it takes. On a field that is the same from either side, the rules decide it.',
    // No claim yet: the competition missions will make one, checked with the fleets swapped side to side.
    claim: '',
  },
  sandbox: {
    concept: 'Emergence at scale',
    idea:
      'With 52 agents, the patterns get bigger than any one agent: streams of haulers, crowds at a deposit, jams in the narrows. None of it is planned. It comes from each agent following its own rules. In a crowd, a rule that two agents use to get past each other is used thousands of times, so a small difference in it adds up.',
    claim: 'At scale, Priority right of way brings all the ore home sooner than Shuffle.',
    other: (c) =>
      c.policy === 2
        ? { label: 'Shuffle right of way', patch: { policy: 1 }, mineBetter: true }
        : { label: 'Priority right of way', patch: { policy: 2 }, mineBetter: false },
    measure: ALL_HOME,
    caveat:
      'Where the ground between base and the ore is wide, haulers seldom meet head-on in a narrow place, and either rule gets them past. The difference shows on maps with narrows that loaded and empty haulers have to share.',
  },
  'all-hands': {
    concept: 'Task switching',
    idea:
      'Nobody assigns jobs, and digging is a last resort: a worker digs only once it has been cut off, or held up behind rubble, long enough for its urge to pass its own threshold, and goes back to hauling once a way opens. Each knows only what it has seen, so a worker finds the road blocked by walking up to it. Each decides for itself, yet the whole crew turns to digging when the road closes, and back to hauling when it opens. On the radio, workers tell whoever is near what they have just seen change: try it silent and compare.',
    claim: 'When a rockfall closes the road, the crew turns to digging, each worker by its own threshold, and goes back to hauling once the road reopens.',
    observe: { name: 'how many workers dug after each fall that closed the road, and how many were hauling again once it reopened', of: switchedAndBack },
    caveat: 'Where the falls land, and how the crew jams in the canyon, can keep the road shut or keep workers digging.',
  },
  'common-picture': {
    concept: 'Shared situational awareness',
    idea:
      'A board at base holds one picture for the whole fleet: what anyone has seen, everyone can read. Radio passes news only between agents near each other, so each agent knows a different part of the map. One picture, even one read only at base, gets the fleet onto new ore sooner. It is only as fresh as its last upload, though, and it has no counterpart in a natural swarm.',
    claim: 'One picture for the whole fleet, even one read only at base, does better than radio news passed between peers.',
    // With a board and radio both, the question is whether radio still adds anything once everyone shares one
    // picture: the claim says it should not, so the same board with no radio, and its slots back, should do as well.
    other: (c) =>
      c.board === 'none'
        ? { label: 'a board read at base, and no radio', patch: { board: 'base', comm: 'silent' }, mineBetter: false }
        : c.comm === 'radio'
          ? { label: 'the same board, and no radio', patch: { comm: 'silent' }, mineBetter: false }
          : { label: 'no board, radio between peers', patch: { board: 'none', comm: 'radio' }, mineBetter: true },
    measure: RESULT,
    caveat: 'Radio reaches haulers out in the field at once, and the board only when they come home. When new ore surfaces close to where haulers already are, radio can get there first. With a board and radio both, the radio costs slots that could have been haulers, and adds little that the board does not already carry.',
  },
  'contested-ground': {
    concept: 'Competition between swarms',
    idea:
      'Two fleets that are equal in every way cannot outdo each other except by chance: each takes about half the field. Give one a single advantage, guards that claim a deposit and knock the other fleet\'s loads loose, and it takes the larger share more often than not. Guards that only push give little edge against haulers that work alongside them, but a real one against a fleet that keeps clear. The edge grows as the field runs out: a guard whose deposit runs dry moves on to one that still has ore, so the guards gather where the last ore is, just when every hauler has to go there. Whether keeping clear helps depends on what it costs: walking, and ore given up.',
    claim: 'Between two otherwise equal fleets, the one whose guards knock loads loose takes the larger share of the field.',
    // A pushy rival is compared with what the premise says tells it apart: a hostile one when you work
    // alongside (pushing alone barely shows there), a passive one when you keep clear (there it does).
    other: (c) =>
      c.rival === 'passive'
        ? { label: 'a hostile rival, whose guards knock loads loose', patch: { rival: 'hostile' }, mineBetter: true }
        : c.rival === 'pushy' && c.contest === 'share'
          ? { label: 'a hostile rival, whose guards also knock loads loose', patch: { rival: 'hostile' }, mineBetter: true }
          : { label: 'a passive rival, with no guards', patch: { rival: 'passive' }, mineBetter: false },
    measure: SHARE,
    caveat: 'Any one run is a single draw: guards that claim a deposit your haulers seldom use cost you little, and with no guards either fleet can come out ahead by chance.',
  },
};

export type Verdict = 'shown' | 'against' | 'even';

export interface PairResult {
  mine: number;
  other: number;
  verdict: Verdict;
  /** Each side's run in words, from Measure.show. */
  mineText: string;
  otherText: string;
}

export interface LessonCheck {
  lesson: Lesson;
  side: Side;
  /** This map and these dice. */
  here: PairResult;
  /** The same pair with new dice. */
  more: PairResult[];
}

/** Which way a pair of runs came out, given what the lesson predicts. */
export function judge(lesson: Lesson, side: Side, mineRun: Sim, otherRun: Sim): PairResult {
  return judgeScores(lesson, side, scoreOf(lesson, mineRun), scoreOf(lesson, otherRun));
}

/** One run on a lesson's measure: the number, and the run in words. Plain data, so a worker can send it back. */
export interface Score {
  value: number;
  text: string;
}
export const scoreOf = (lesson: Lesson, run: Sim): Score => ({ value: lesson.measure!.of(run), text: lesson.measure!.show(run) });

/** As judge, from each side's score rather than its run. */
export function judgeScores(lesson: Lesson, side: Side, mine: Score, other: Score): PairResult {
  const m = lesson.measure!;
  const better = (m.higher ? mine.value - other.value : other.value - mine.value) * (side.mineBetter ? 1 : -1);
  return {
    mine: mine.value, other: other.value, mineText: mine.text, otherText: other.text,
    verdict: better > m.tol ? 'shown' : better < -m.tol ? 'against' : 'even',
  };
}

/** What the check found, in sentences: this run first, then the new dice. */
export function checkText(lesson: Lesson, side: Side, here: PairResult, more: PairResult[]): string[] {
  const out = [
    `With your rules: ${here.mineText}. Same map, same dice, with ${side.label}: ${here.otherText}.`,
    here.verdict === 'shown'
      ? 'This run shows the lesson.'
      : here.verdict === 'against'
        ? `This run went the other way. ${lesson.caveat ?? 'One run is partly luck.'}`
        : 'On this map and these dice the two came out about even, so this run neither shows the lesson nor goes against it.',
  ];
  if (more.length) {
    const n = (v: Verdict) => more.filter((r) => r.verdict === v).length;
    const parts = [`it held in ${n('shown')} of ${more.length}`];
    if (n('against')) parts.push(`went the other way in ${n('against')}`);
    if (n('even')) parts.push(`was about even in ${n('even')}`);
    out.push(`With new dice, ${parts.join(', ').replace(/, ([^,]*)$/, ' and $1')}.`);
  }
  return out;
}

/** Runs a mission with the run's opening rules plus a patch, on a seed. */
export function runWith(s: Sim, patch: Partial<Settings>, seed: number): Sim {
  return runFrom(runBaseOf(s), patch, seed);
}

/** The lesson for a run's mission, with the side to compare against, or null if it makes no testable claim. */
export function lessonFor(s: Sim): { lesson: Lesson; side?: Side } | null {
  return lessonOf(s.level.id, player(s).startCfg);
}

/** As lessonFor, from the mission's id and the player's opening rules. */
export function lessonOf(levelId: string, start: Settings): { lesson: Lesson; side?: Side } | null {
  const lesson = LESSONS[levelId];
  if (!lesson) return null;
  return { lesson, side: lesson.other?.(start) };
}

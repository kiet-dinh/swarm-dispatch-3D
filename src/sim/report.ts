import { TPS } from './grid';
import { TRACE_EVERY, runBaseOf, fleetLetter, rolesOf, routeOpen, runFrom, starsFor, player, hasRival, rivalFleet, isRich } from './sim';
import type { RunBase } from './sim';
import { cycles } from './cycles';
import type { Activity, Comm, DigActivity, DropRule, Outcome, Policy, Settings, Sim } from './types';

/** Ticks as m:ss. */
export const clock = (t: number) => {
  const sec = Math.max(0, Math.round(t / TPS));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};
const secs = (t: number) => `${Math.round(t / TPS)} s`;
/** Seconds as m:ss. */
const at = (sec: number) => clock(sec * TPS);

/**
 * How a growing colony went (docs/growth.md): the shape of its run, its booms and busts, and its births and
 * deaths. Read off the population the trace sampled, as the colony chart shows it.
 */
export function colonyStory(s: Sim): string[] {
  const g = s.trace.growth;
  if (g.length < 2) return [];
  const r = cycles(s);
  const peaks = r.turns.filter((x) => x.kind === 'peak');
  const lows = r.turns.filter((x) => x.kind === 'trough');
  const top = peaks[0] ?? { t: 0, v: r.peak };
  const cap = player(s).cfg.growth?.cap ?? 0;
  const out: string[] = [];
  if (r.shape === 'extinct') out.push(`The colony grew to ${r.peak} agents by ${at(top.t)}, then died out at ${clock(s.tick)}.`);
  else if (r.shape === 'cycles') {
    const low = Math.min(...lows.map((x) => x.v));
    const booms = peaks.map((p) => `${p.v} at ${at(p.t)}`).join(', ');
    out.push(
      `The colony boomed ${r.booms} times, to ${booms}, and crashed after each, once to as few as ${low}. ` +
        `A boom and its bust took about ${Math.round((r.period ?? 0) / 60)} minutes.`,
    );
  } else if (r.shape === 'collapse') out.push(`The colony grew to ${r.peak} agents by ${at(top.t)}, then fell to ${r.end} and never grew back.`);
  else if (r.peak >= cap && r.end >= cap * 0.9) out.push(`The colony grew to its limit of ${cap} agents and held there.`);
  else out.push(`The colony settled at about ${r.end} agents, after peaking at ${r.peak}.`);
  const last = g[g.length - 1];
  out.push(
    `${last.born} agents were built, ${last.aged} wore out and ${last.starved} died of hunger. ` +
      `${Math.round(last.ground)} ore was left in the deposits, of ${Math.round(g[0].ground)} at the start.`,
  );
  return out;
}

const COMM_NAME: Record<Comm, string> = { silent: 'Silent', trails: 'Trails', radio: 'Radio' };
const POLICY_NAME: Record<Policy, string> = { 0: 'Stubborn', 1: 'Shuffle', 2: 'Priority' };
const DROP_NAME: Record<DropRule, string> = { heap: 'Heap', spread: 'Spread', carry: 'Carry off', clear: 'Clear out' };

export const ACTIVITY_LABEL: Record<Activity, string> = {
  search: 'searching with no lead',
  lead: 'heading to known ore',
  ore: 'loading and carrying ore',
  wait: 'waiting on another agent',
};

export const DIG_ACTIVITY_LABEL: Record<DigActivity, string> = {
  search: 'looking for rubble',
  dig: 'digging',
  carry: 'carrying rubble to drop',
  wait: 'waiting on another agent',
};

/** Share of hauler time on each activity, in a fixed order. */
export function activityShares(s: Sim): { key: Activity; share: number }[] {
  const a = s.trace.activity;
  const keys: Activity[] = ['search', 'lead', 'ore', 'wait'];
  const total = keys.reduce((n, k) => n + a[k], 0) || 1;
  return keys.map((key) => ({ key, share: a[key] / total }));
}

/** Share of digger time on each activity, in a fixed order. Empty when no digger ran. */
export function digShares(s: Sim): { key: DigActivity; share: number }[] {
  const a = s.trace.digging;
  const keys: DigActivity[] = ['search', 'dig', 'carry', 'wait'];
  const total = keys.reduce((n, k) => n + a[k], 0);
  return total ? keys.map((key) => ({ key, share: a[key] / total })) : [];
}

/**
 * What the diggers' work came to: how much rubble they moved, how much of it was the original
 * blockage rather than piles other diggers had made, and when the first way through opened.
 */
function digStory(s: Sim): string[] {
  const tr = s.trace;
  const out: string[] = [];
  const diggers = s.agents.filter((a) => a.role === 'digger' && !a.fleet).length;
  if (!tr.moved) {
    out.push(
      diggers
        ? 'The diggers never found any rubble to move.'
        : 'Nobody moved any rubble, so every trip to the far side took the long way round.',
    );
    return out;
  }
  const again = tr.moved - tr.fresh;
  out.push(
    `${s.level.switching ? 'Workers, while digging,' : `${diggers} diggers`} moved ${tr.moved} units of rubble and emptied ${tr.cleared} cell${tr.cleared === 1 ? '' : 's'}. ` +
      (again
        ? `${again} of those units (${again * 100 < tr.moved ? 'under 1' : Math.round((again / tr.moved) * 100)}%) ${again === 1 ? 'was' : 'were'} rubble a digger had already moved once, picked up again from the piles diggers made.`
        : 'None of it had been moved before.'),
  );
  if (tr.newPiles)
    out.push(
      `Diggers started ${tr.newPiles} new pile${tr.newPiles === 1 ? '' : 's'} on open ground.` +
        (player(s).cfg.drop === 'clear'
          ? ' Under Clear out those spoil heaps stay put: rubble in open ground is in nobody\'s way, so no digger takes it.'
          : again
            ? ' A digger that could see nothing bigger worked those piles instead: no digger told another anything, the piles did.'
            : ' Every digger that saw one could also see something bigger, so nobody moved them again.'),
    );
  if (s.level.route && !player(s).cfg.avoidPaths && tr.onPath)
    out.push(`${tr.onPath} loads were dropped on ground the haulers had worn into a path.`);
  if (tr.drops)
    out.push(
      `Under the ${DROP_NAME[player(s).cfg.drop]} rule, a load ended up ${(tr.carryDist / tr.drops).toFixed(1)} cells from where it was picked up, on average.`,
    );
  return out;
}

/** Workers digging at sample k. */
export const diggingAt = (s: Sim, k: number) => {
  const d = s.trace.diggerSeries[k];
  return d ? d.search + d.dig + d.carry + d.wait : 0;
};

/**
 * How the crew answered each rockfall: the most workers digging at once in the 90 s after it, and how
 * long the road took to reopen after a fall that closed it. Missions with workers that switch task.
 */
export function fallResponses(s: Sim) {
  const open = s.level.route?.open ?? Infinity;
  const win = (90 * TPS) / TRACE_EVERY;
  return s.falls
    .filter((f) => f.t <= s.tick)
    // Two falls can come down on the same tick: the crew answers them as one.
    .filter((f, i, all) => all.findIndex((g) => g.t === f.t) === i)
    .map((f) => {
      // The first trace sample at or after the fall.
      const k0 = Math.ceil(f.t / TRACE_EVERY);
      let peak = 0;
      for (let k = k0; k <= k0 + win && k < s.trace.diggerSeries.length; k++) peak = Math.max(peak, diggingAt(s, k));
      const already = k0 > 0 && s.trace.route[k0 - 1] > open;
      const closed = s.trace.route[k0 + 1] > open;
      let reopen = -1;
      if (closed) for (let k = k0 + 1; k < s.trace.route.length; k++) if (s.trace.route[k] <= open) { reopen = ((k - k0) * TRACE_EVERY) / TPS; break; }
      return { t: f.t, closes: s.falls.some((g) => g.t === f.t && g.closes), peak, closed, already, reopen };
    });
}

function workStory(s: Sim): string[] {
  const workers = s.agents.filter((a) => a.worker && !a.fleet).length;
  const out: string[] = [];
  const sw = s.trace.switches;
  out.push(
    sw
      ? `Workers changed task ${sw} time${sw === 1 ? '' : 's'}, about ${(sw / workers).toFixed(1)} each. Nobody told any of them to.`
      : 'No worker ever switched to digging: none of their urges reached its threshold.',
  );
  for (const f of fallResponses(s))
    out.push(
      `The rockfall at ${clock(f.t)} ${!f.closed ? 'left a gap' : f.already ? 'fell on a road already closed' : 'closed the road'}; at most ${f.peak} of ${workers} workers dug in the 90 s after it` +
        (f.closed ? (f.reopen >= 0 ? `, and the road reopened ${Math.round(f.reopen)} s later.` : ', and the road never reopened.') : '.'),
    );
  return out;
}

/** How the road fared: how long the short way was open, how often it closed, and the longest closure. */
function roadStory(s: Sim): string[] {
  const r = s.level.route!;
  const v = s.trace.route.slice(1);
  if (!v.length) return [];
  const open = routeOpen(s);
  let closures = 0;
  let longest = 0;
  let run = 0;
  let prevOpen = s.trace.route[0] <= r.open;
  for (const n of v) {
    const isOpen = n <= r.open;
    if (!isOpen) {
      run++;
      longest = Math.max(longest, run);
      if (prevOpen) closures++;
    } else run = 0;
    prevOpen = isOpen;
  }
  const tr = s.trace;
  const out = [
    `The ground caved in ${tr.caveIns} time${tr.caveIns === 1 ? '' : 's'}, dropping ${tr.fell} units of rubble. The short way through was open ${Math.round(open * 100)}% of the run.`,
  ];
  if (closures)
    out.push(
      `It closed ${closures} time${closures === 1 ? '' : 's'}; the longest closure lasted ${secs(longest * TRACE_EVERY)}. ` +
        (s.level.switching
          ? 'There is no other way through, so while it was closed no ore came home.'
          : 'While it was closed, haulers took the long way round.'),
    );
  else out.push('It never closed: whatever fell was cleared before it cut the road.');
  const haulers = s.level.switching ? 0 : s.agents.filter((a) => a.role === 'hauler' && !a.fleet).length;
  if (haulers) out.push(`${haulers} haulers brought home ${(player(s).delivered / haulers).toFixed(1)} ore each.`);
  return out;
}

/** Deposits some hauler still believes hold ore, and how much they really hold. */
function knownLeft(s: Sim) {
  let ore = 0;
  for (const d of s.deposits) {
    if (d.amt <= 0) continue;
    if (s.agents.some((a) => a.role === 'hauler' && !a.fleet && a.known.get(d)?.has)) ore += d.amt;
  }
  return ore;
}

/**
 * Hidden in Plain Sight: how many times each hauler was caught, on average, by coat. null with only one coat, or where
 * the coats changed mid-run, as the catches before then were of another mix.
 */
export function catchesPerHauler(s: Sim): { dark: number; pale: number } | null {
  if (!s.level.camo || s.changeLog.some((c) => c.keys.includes('dark'))) return null;
  const haulers = s.agents.filter((a) => a.coat !== null);
  const dark = haulers.filter((a) => a.coat === 1).length;
  if (!dark || dark === haulers.length) return null;
  return { dark: s.trace.caught.dark / dark, pale: s.trace.caught.pale / (haulers.length - dark) };
}

/** Hidden in Plain Sight: each rich deposit that has run dry so far, in order: when, where on the field, and on which ground. */
export function dryDeposits(s: Sim): { t: number; place: 'north' | 'middle' | 'south'; ground: 'pale sand' | 'dark ground' }[] {
  if (!s.level.camo || !s.shade) return [];
  const { h } = s.grid;
  return s.trace.deposits
    .filter((d) => d.emptied >= 0 && isRich(s.trace.deposits, d))
    .sort((a, b) => a.emptied - b.emptied)
    .map((d) => ({
      t: d.emptied,
      place: d.y < h / 3 ? 'north' : d.y > (2 * h) / 3 ? 'south' : 'middle',
      ground: s.shade![s.grid.idx(d.x, d.y)] ? 'dark ground' : 'pale sand',
    }));
}

/** Where the last of the ore lay, and what it did to a colony's camouflage (`lastOre`). Rates are per minute. */
export interface LastOre {
  /** The tick the last rich deposit on ground matching most of the coats ran dry. */
  t: number;
  /** The ground it lay on, and so most of the coats: 1 dark, 0 pale. The rich deposits left lay on the other. */
  shade: 0 | 1;
  /** Rich deposits on that ground. */
  dried: number;
  before: { evaded: number; caught: number };
  after: { evaded: number; caught: number };
}

/** Shortest stretch of a run, in ticks, worth reading a rate from. */
const RATE_SPAN = 30 * TPS;

/**
 * Hidden in Plain Sight: the moment the rich ore left lay only on ground that most of the coats stand out from, and how
 * often haulers slipped past guards and were caught on either side of it. null where it never came, or where slipping
 * past did not at least halve. Read from the trace, from the last change of coats until the rich ore was gone.
 */
export function lastOre(s: Sim): LastOre | null {
  if (!s.level.camo || !s.shade) return null;
  const haulers = s.agents.filter((a) => a.coat !== null);
  const dark = haulers.filter((a) => a.coat === 1).length;
  if (dark * 2 === haulers.length) return null;
  const shade = dark * 2 > haulers.length ? 1 : 0;
  const tr = s.trace;
  const rich = tr.deposits.filter((d) => isRich(tr.deposits, d));
  const on = (d: (typeof rich)[number]) => s.shade![s.grid.idx(d.x, d.y)];
  const matching = rich.filter((d) => on(d) === shade);
  const others = rich.filter((d) => on(d) !== shade);
  if (!matching.length || !others.length) return null;
  const dry = (ds: typeof rich) => Math.max(...ds.map((d) => (d.emptied >= 0 ? d.emptied : Infinity)));
  const t = dry(matching);
  const from = Math.max(0, ...s.changeLog.filter((c) => c.keys.includes('dark')).map((c) => c.t));
  const to = Math.min(s.tick, dry(others));
  if (t - from < RATE_SPAN || to - t < RATE_SPAN) return null;
  const rates = (a: number, b: number) => {
    const [i, j] = [Math.ceil(a / TRACE_EVERY), Math.ceil(b / TRACE_EVERY)];
    const min = ((j - i) * TRACE_EVERY) / TPS / 60;
    const caught = (k: number) => (tr.caughtHidden[k] ?? 0) + (tr.caughtShown[k] ?? 0);
    return { evaded: ((tr.evadedSeries[j] ?? 0) - (tr.evadedSeries[i] ?? 0)) / min, caught: (caught(j) - caught(i)) / min };
  };
  const before = rates(from, t);
  const after = rates(t, to);
  // Too few slips to have fallen, or no real fall.
  if (before.evaded < 4 || after.evaded * 2 > before.evaded) return null;
  return { t, shade, dried: matching.length, before, after };
}

/** A plain-language account of the run, a few sentences long, built from what was recorded. */
/** Lure: what the forgeries cost, in the observer's terms; no hauler knew which trails were forged. */
/** Hidden in Plain Sight: the colony's coats, how often its haulers slipped past the guards, and how they were caught. */
function camoStory(s: Sim): string[] {
  const c = s.trace.caught;
  const haulers = s.agents.filter((a) => a.coat !== null);
  const dark = haulers.filter((a) => a.coat === 1).length;
  const coats = dark === 0 ? 'Every hauler wore a pale coat' : dark === haulers.length ? 'Every hauler wore a dark coat' : `${dark} of ${haulers.length} haulers wore dark coats and the rest pale`;
  const all = c.hidden + c.shown;
  const out = [
    `${coats}. Your haulers slipped past a guard unseen ${s.trace.evaded} times, their coat matching the ground. The guards caught them ${all} times, pushing them away or knocking their loads loose, and ${player(s).lost} ore fell.`,
  ];
  if (all)
    out.push(
      `${c.shown} of those catches were of haulers that stood out from the ground. The other ${c.hidden} were of haulers that matched it, caught by a guard that had caught one of that coat in the last ${s.level.camo!.image} s and was hunting it.`,
    );
  if (dark && dark < haulers.length && all) out.push(`By coat: ${c.dark} catches of dark-coated haulers, ${c.pale} of pale.`);
  const last = lastOre(s);
  if (last) {
    const [coat, dry, left] = last.shade ? ['dark', 'dark ground', 'pale sand'] : ['pale', 'pale sand', 'dark ground'];
    const often = (v: number) => (v < 0.5 ? 'less than once a minute' : Math.round(v) === 1 ? 'once a minute' : `${Math.round(v)} times a minute`);
    out.push(
      `Until the ${last.dried === 1 ? 'rich deposit' : 'last rich deposit'} on ${dry} ran dry at ${clock(last.t)}, your haulers slipped past ${often(last.before.evaded)} and were caught ${often(last.before.caught)}. ` +
        `After that, the rich ore left lay on ${left}, where ${coat} coats stand out: they slipped past ${often(last.after.evaded)} and were caught ${often(last.after.caught)}. ` +
        `Each catch also set a guard hunting that coat for another ${s.level.camo!.image} s, on any ground.`,
    );
  }
  return out;
}

function lureStory(s: Sim): string[] {
  const tr = s.trace;
  const forgers = s.agents.filter((a) => a.role === 'forger').length;
  if (!forgers) return ['The rival fielded no forgers, so every trail your haulers followed was real, and the two colonies were alike.'];
  const c = player(s).cfg;
  const lost = Math.round(tr.lureTicks / TPS / 60);
  const haulers = s.agents.filter((a) => !a.fleet && a.role === 'hauler').length;
  const whole = (haulers * s.tick) / TPS / 60;
  const peak = Math.max(0, ...tr.onLure.filter((v) => v !== undefined));
  const out = [
    `${forgers} of the rival's agents were forgers, carrying nothing and laying your scent out to nothing. Your haulers followed a false trail to its end ${tr.misled} times, and lost ${lost} hauler-minutes to false trails, on them or astray after them: ${Math.round((lost / (whole || 1)) * 100)}% of all their time. At the worst moment ${peak} of ${haulers} were on a false trail at once.`,
  ];
  const real = tr.deadEnds - tr.misled;
  if (real > 0) out.push(`Real trails led to nothing too, ${real} times: a trail fades, or its deposit runs out, and a hauler at its end cannot tell that from a forgery.`);
  out.push(
    c.doubt
      ? `After each dead end a hauler ignored every trail for ${c.doubt} s, real ones too, and searched on its own.`
      : 'Your haulers never doubted: each one followed the next trail it smelled, forged or not.',
  );
  return out;
}

export function story(s: Sim): string[] {
  const out: string[] = [];
  const tr = s.trace;
  if (s.over === 'win') {
    out.push(`Quota met at ${clock(s.tick)}, with ${clock(s.limit - s.tick)} to spare.`);
  } else if (s.over === 'lose') {
    out.push(`The storm hit with ${player(s).delivered} of ${s.quota} ore home: ${s.quota - player(s).delivered} short.`);
  } else if (s.over === 'done') {
    const remaining = s.deposits.reduce((n, d) => n + d.amt, 0);
    const remainingText = remaining < 1 ? 'less than 1' : String(Math.round(remaining));
    const extinct = !!s.level.growth && cycles(s).shape === 'extinct';
    const end =
      extinct && remaining > 0
        ? `The colony died out at ${clock(s.tick)} with ${remainingText} ore still in the deposits`
        : s.tick < s.limit
          ? `The field was mined out at ${clock(s.tick)}`
          : `The storm ended the experiment at ${clock(s.tick)}`;
    out.push(
      s.fleets.length > 1
        ? `${end}, with ${s.fleets.map((f, i) => `${f.delivered}${i ? '' : ' ore home'} for ${f.opponent ? 'the rival' : `fleet ${fleetLetter(f.id)}`}`).join(' and ')}: ${Math.round(shareOf(s) * 100)}% of the field to you.`
        : `${end}, with ${player(s).delivered} ore home.`,
    );
  }
  if (s.level.route) out.push(...roadStory(s));
  if (s.level.lure) out.push(...lureStory(s));
  if (s.level.camo) out.push(...camoStory(s));
  if (s.level.growth) out.push(...colonyStory(s));

  // Finding the ore. On a surveyed map everyone knew where it was from the start, so there is no news story.
  const deps = s.level.surveyed ? [] : tr.deposits.filter((d) => !d.dropped);
  const found = deps.filter((d) => d.seen >= 0);
  const missed = deps.filter((d) => d.seen < 0);
  if (!deps.length) {
    // Nothing to say about finding ore.
  } else if (!found.length) out.push('Nobody found a single deposit.');
  else if (deps.length === 1) out.push(`The fleet found the only deposit at ${clock(found[0].seen)}.`);
  else {
    const first = Math.min(...found.map((d) => d.seen));
    let line = `The fleet found ${found.length} of ${deps.length} deposits, the first at ${clock(first)}.`;
    if (missed.length) {
      const ore = missed.reduce((n, d) => n + d.amt0, 0);
      line += ` ${missed.length === 1 ? 'The one it never saw' : `The ${missed.length} it never saw`} held ${ore} ore.`;
    }
    out.push(line);
  }

  // Deposits that surfaced mid-run: how long until the fleet noticed.
  for (const d of deps.filter((x) => x.surfaced > 0)) {
    out.push(
      d.seen >= 0
        ? `${d.amt0} ore surfaced at (${d.x},${d.y}) at ${clock(d.surfaced)}. The fleet noticed ${secs(d.seen - d.surfaced)} later` +
            (d.delivered ? ` and brought ${d.delivered} of it home.` : ', but none of it came home.')
        : `${d.amt0} ore surfaced at (${d.x},${d.y}) at ${clock(d.surfaced)}, and nobody ever noticed.`,
    );
  }

  // How fast news of each find reached a hauler.
  const told = deps.filter((d) => d.seen >= 0 && d.known >= 0 && !d.bare);
  const lags = told.map((d) => ({ d, lag: d.known - d.seen })).sort((p, q) => q.lag - p.lag);
  const unheard = deps.filter((d) => d.seen >= 0 && d.known < 0 && d.amt0 > 0 && !d.bare);
  const slow = lags.find((l) => l.lag >= 10 * TPS);
  const HOW = { radio: ', and arrived by radio', trail: ', and arrived along a trail', 'saw it': ', and only when a hauler stumbled on it', survey: ' from the survey', board: ', and arrived by the board', '': '' };
  if (slow) {
    const { d, lag } = slow;
    out.push(
      `${d.seenBy} spotted ${d.amt0} ore at (${d.x},${d.y}) at ${clock(d.seen)}, but no hauler knew about it until ${clock(d.known)}. ` +
        `News took ${secs(lag)} to reach the fleet${HOW[d.knownHow]}.`,
    );
  } else if (told.length && told.every((d) => d.seenBy.startsWith('H'))) {
    out.push('Haulers found the ore themselves, so no news needed to travel.');
  } else if (lags.length) {
    out.push(`News travelled fast: every find reached a hauler within ${secs(lags[0].lag)} of being spotted.`);
  }
  const bare = found.filter((d) => d.bare);
  if (bare.length)
    out.push(
      bare.length === 1
        ? `The deposit at (${bare[0].x},${bare[0].y}) was already empty when ${bare[0].seenBy} first saw it.`
        : `${bare.length} deposits were already empty when the fleet first saw them.`,
    );
  const jam = tr.moments.find((m) => m.kind === 'deadlock');
  if (jam) out.push(`At ${clock(jam.t)}, ${jam.text.charAt(0).toLowerCase()}${jam.text.slice(1)}: a deadlock.`);
  if (unheard.length) {
    const d = unheard[0];
    out.push(
      `${d.seenBy} saw ore at (${d.x},${d.y}), but no hauler ever learned of it` +
        (unheard.length > 1 ? `, nor of ${unheard.length - 1} other find${unheard.length > 2 ? 's' : ''}.` : '.'),
    );
  }

  if (s.level.switching) out.push(...workStory(s));
  if (s.hasRubble) out.push(...digStory(s));

  // Where the haulers' time went, and what that says about the bottleneck.
  const share = Object.fromEntries(activityShares(s).map((a) => [a.key, a.share])) as Record<Activity, number>;
  const p = (v: number) => `${Math.round(v * 100)}%`;
  out.push(
    `${s.level.switching ? 'Workers, while hauling,' : 'Haulers'} spent ${p(share.search)} of their time searching with no lead, ${p(share.lead)} heading to known ore, ` +
      `${p(share.ore)} loading and carrying, and ${p(share.wait)} waiting on each other.`,
  );
  if (share.wait >= 0.15) out.push('That much waiting means traffic was a real limit: agents queued in narrow places.');
  else if (share.search >= 0.4) {
    // Say why haulers had nothing to go on: shunning guarded deposits, slow news, or finds nobody made.
    const rival = rivalFleet(s);
    if (rival && rival.cfg.aggression !== 'passive' && player(s).cfg.contest === 'avoid')
      out.push('Most of the fleet spent the run searching with no lead: keeping clear of guarded deposits sent haulers away from ore they knew of.');
    else if (slow || unheard.length) out.push('Most of the fleet spent the run with nothing to go on. Getting news to haulers sooner is the lever here.');
    else out.push('Most of the fleet spent the run with nothing to go on, though news of each find reached a hauler quickly. Finding the ore, not passing the word, was the limit.');
  }
  else if (share.ore >= 0.55 && !s.level.switching) out.push('Haulers were busy most of the run, so faster news would not help much. Distance and the number of haulers set the pace.');

  if (s.over === 'lose') {
    const left = knownLeft(s);
    out.push(
      !left
        ? 'When time ran out, the haulers knew of no ore left anywhere. The fleet ran out of leads, not time.'
        : share.search >= 0.4
          ? `When time ran out, ${left} ore still sat in deposits that at least one hauler knew about, but most haulers had never heard of them.`
          : `When time ran out, ${left} ore still sat in deposits the haulers knew about. They knew where to go, but ran out of time and hands.`,
    );
  }
  if (s.changes) out.push(`You changed the rules ${s.changes} time${s.changes === 1 ? '' : 's'} during the run. The replays below start from the rules you began with.`);
  return out;
}

export interface Variant {
  label: string;
  patch: Partial<Settings>;
}

export interface Replay extends Variant {
  over: Outcome;
  delivered: number;
  tick: number;
  stars: number;
  /** Share of the run the short way was open, on missions that track a route. */
  open: number;
  /** The player's fleet's share of all the ore every fleet delivered (1 with one fleet, 0 when nobody delivered). */
  share: number;
  /** The player's own opening rules, replayed. */
  mine: boolean;
  /** Ore delivered over the run, sampled as in the trace. */
  series: number[];
  /** On a colony that evolves, its mean hauler type over the last minute (0 all light, GENE.types - 1 all heavy); NaN elsewhere. */
  endType: number;
}

/** A colony's mean hauler type over the last minute of its run, from 0 (all light); NaN if it does not evolve. */
export function endType(s: Sim): number {
  const g = s.trace.growth;
  const from = Math.max(0, g.length - (60 * TPS) / TRACE_EVERY);
  let sum = 0, n = 0;
  for (let k = from; k < g.length; k++) {
    const t = g[k].genes;
    if (!t) continue;
    const c = t.reduce((a, b) => a + b, 0);
    if (c) [sum, n] = [sum + t.reduce((a, x, i) => a + x * i, 0) / c, n + 1];
  }
  return n ? sum / n : NaN;
}

/** Rubble a fault zone must hold throughout a minute for that minute's clearing to count toward capacity. */
const PLENTY = 60;

/**
 * The fault zones as a stock and its flows, in units a minute over the minute up to each sample.
 *
 * Outflow is bounded by the stock: with the canyon nearly empty, diggers can only carry out what falls
 * in, so a low outflow then means keeping up, not a limit. The crew's clearing capacity only shows
 * while rubble is plentiful, so it is the fastest minute of clearing with at least PLENTY units lying
 * in the zone throughout. Capacity over the average inflow is the crew-to-disturbance ratio.
 */
export function faultFlows(s: Sim) {
  const tr = s.trace;
  const stock = tr.faultStock;
  const n = stock.length;
  const last = n - 1;
  const tickOf = (k: number) => Math.min(k * TRACE_EVERY, s.tick);
  const win = (60 * TPS) / TRACE_EVERY;
  const rate = (cum: number[], k: number) => {
    const j = Math.max(0, k - win);
    const secs = (tickOf(k) - tickOf(j)) / TPS;
    return secs > 0 ? ((cum[k] - cum[j]) * 60) / secs : 0;
  };
  const inflow = stock.map((_, k) => rate(tr.fellSeries, k));
  const outflow = stock.map((_, k) => rate(tr.outSeries, k));
  const fellAll = tr.fellSeries[last] ?? 0;
  const outAll = tr.outSeries[last] ?? 0;
  const meanIn = fellAll / (tickOf(last) / TPS / 60 || 1);
  let sum = 0;
  let busy = 0;
  for (let k = win; k <= last; k++) {
    let low = Infinity;
    for (let j = k - win; j <= k; j++) low = Math.min(low, stock[j]);
    if (low >= PLENTY) {
      sum += outflow[k];
      busy++;
    }
  }
  const capacity = busy ? sum / busy : 0;
  let peakK = 0;
  for (let k = 1; k <= last; k++) if (stock[k] > stock[peakK]) peakK = k;
  return {
    inflow, outflow, fellAll, outAll, meanIn, capacity,
    ratio: capacity > 0 && meanIn > 0 ? capacity / meanIn : 0,
    peakK,
    emptyShare: n ? stock.filter((v) => v === 0).length / n : 0,
  };
}

/** What-if alternatives to the rules the run started with, limited to what this mission lets the player change. */
export function variantsFor(s: Sim): Variant[] {
  const c = player(s).startCfg;
  const fixed = s.level.fixed ?? {};
  const roles = rolesOf(s.level);
  const out: Variant[] = [];
  if (fixed.comm === undefined)
    for (const comm of ['silent', 'trails', 'radio'] as Comm[])
      if (comm !== c.comm) out.push({ label: `${COMM_NAME[comm]} instead of ${COMM_NAME[c.comm]}`, patch: { comm } });
  if (s.level.lure) {
    // Lure: how long haulers doubt, and how many forgers the rival fields (a setting of the world).
    const d = c.doubt ?? 0;
    for (const doubt of [0, 10, 20, 60]) if (doubt !== d) out.push({ label: doubt ? `Haulers doubt trails for ${doubt} s` : 'Haulers always trust a trail', patch: { doubt } });
    const f = c.forgers ?? 0;
    for (const forgers of [0, 1, 6]) if (forgers !== f) out.push({ label: forgers ? `${forgers} of the rival's ${s.level.budget} are forgers` : 'No forgers: the rival all scouts and haulers', patch: { forgers } });
    if (c.trailPick === 'always') out.push({ label: 'At a fork, haulers usually take the stronger branch', patch: { trailPick: 'likely' } });
    else out.push({ label: 'At a fork, haulers always take the strongest branch', patch: { trailPick: 'always' } });
  } else if (s.level.camo) {
    // Hidden in Plain Sight: the share of dark coats.
    const d = c.dark ?? 0.5;
    const NAME: Record<string, string> = { 0: 'Every hauler in a pale coat', 0.25: 'A quarter of the haulers in dark coats', 0.5: 'Half the haulers in dark coats', 0.75: 'Three quarters of the haulers in dark coats', 1: 'Every hauler in a dark coat' };
    for (const dark of [0, 0.25, 0.5, 0.75, 1]) if (Math.abs(dark - d) > 0.03) out.push({ label: NAME[dark], patch: { dark } });
  } else if (hasRival(s.level)) {
    const STANCE = { passive: 'A passive rival', pushy: 'A pushy rival', hostile: 'A hostile rival' } as const;
    out.push({ label: c.contest === 'share' ? 'Haulers that keep clear of the rival' : 'Haulers that work alongside the rival', patch: { contest: c.contest === 'share' ? 'avoid' : 'share' } });
    for (const rival of ['passive', 'pushy', 'hostile'] as const)
      if (rival !== c.rival && !(c.breed && rival === 'pushy')) out.push({ label: STANCE[rival], patch: { rival } });
  }
  if (s.level.board) {
    const BOARD_NAME = { none: 'No board', base: 'A board read at base', live: 'A live link to the board' } as const;
    for (const board of ['none', 'base', 'live'] as const)
      if (board !== c.board) out.push({ label: BOARD_NAME[board], patch: { board } });
    if (c.comm === 'radio') out.push({ label: 'A board read at base, and no radio', patch: { board: 'base', comm: 'silent' } });
  }
  if (roles.includes('digger')) {
    const n = c.crew.digger ?? 0;
    out.push({ label: 'Two more diggers', patch: { crew: { ...c.crew, digger: n + 2 } } });
    if (n >= 2) out.push({ label: 'Two fewer diggers', patch: { crew: { ...c.crew, digger: n - 2 } } });
    if (n) out.push({ label: 'No diggers', patch: { crew: { ...c.crew, digger: 0 } } });
  }
  // Clear out drops only on open ground, where the pile limit does not apply.
  if (s.hasRubble && fixed.pileLimit === undefined && c.drop !== 'clear') {
    out.push({ label: `Pile limit ${c.pileLimit * 2}`, patch: { pileLimit: c.pileLimit * 2 } });
    if (c.pileLimit >= 8) out.push({ label: `Pile limit ${Math.round(c.pileLimit / 2)}`, patch: { pileLimit: Math.round(c.pileLimit / 2) } });
  }
  if (s.level.faults && fixed.collapse === undefined) {
    out.push({ label: `${c.collapse * 2} cave-ins a minute`, patch: { collapse: c.collapse * 2 } });
    if (c.collapse >= 2) out.push({ label: `${Math.round(c.collapse / 2)} cave-ins a minute`, patch: { collapse: Math.round(c.collapse / 2) } });
  }
  if (roles.includes('digger') && fixed.avoidPaths === undefined)
    out.push({
      label: c.avoidPaths ? 'Diggers ignore worn paths' : 'Diggers keep off worn paths',
      patch: { avoidPaths: !c.avoidPaths },
    });
  if (roles.includes('digger') && fixed.drop === undefined)
    for (const drop of ['heap', 'spread', 'carry', 'clear'] as const)
      if (drop !== c.drop) out.push({ label: `Drop rule: ${DROP_NAME[drop]}`, patch: { drop } });
  const scouts = c.crew.scout ?? 0;
  if (roles.includes('scout') && fixed.crew === undefined) {
    out.push({ label: 'One more scout', patch: { crew: { ...c.crew, scout: scouts + 1 } } });
    if (scouts > 0) out.push({ label: 'One fewer scout', patch: { crew: { ...c.crew, scout: scouts - 1 } } });
  }
  if (roles.includes('beacon') && c.comm === 'radio') {
    const b = c.crew.beacon ?? 0;
    const count = s.level.defaults.crew.beacon || 3;
    out.push(b ? { label: 'No beacons', patch: { crew: { ...c.crew, beacon: 0 } } } : { label: `${count} beacons`, patch: { crew: { ...c.crew, beacon: count } } });
  }
  if (s.level.switching) {
    if (c.threshold * 2 <= 200) out.push({ label: `Threshold ${c.threshold * 2}`, patch: { threshold: c.threshold * 2 } });
    if (c.threshold >= 10) out.push({ label: `Threshold ${Math.round(c.threshold / 2)}`, patch: { threshold: Math.round(c.threshold / 2) } });
    out.push(c.spread ? { label: 'All thresholds alike', patch: { spread: 0 } } : { label: 'Thresholds spread wide', patch: { spread: 0.8 } });
    out.push(c.gap ? { label: 'No gap before going back', patch: { gap: 0 } } : { label: 'A wide gap before going back', patch: { gap: 0.8 } });
  }
  if (c.breed) {
    // Colonies that breed guards: how a colony answers its alarm, each change alone. The rival follows your rules, so
    // each row changes both colonies alike.
    // The fixed chance is about the share of guards an alarmed colony keeps over a run (docs/coevolution.md).
    const b = c.breed;
    const brd = (label: string, patch: Partial<typeof b>) => out.push({ label, patch: { breed: { ...b, ...patch } } });
    if (b.chance === undefined) brd('Guards born at a fixed 12%, whatever the alarm', { chance: 0.12 });
    brd('No guards born', { chance: 0 });
    brd(`Slower to alarm: 1 knock per ${Math.round(1 / (b.threshold * 4))} haulers`, { threshold: b.threshold * 4 });
    brd(`Quicker to alarm: 1 knock per ${Math.round(2 / b.threshold)} haulers`, { threshold: b.threshold / 2 });
    brd(`Alarm fades by half in ${Math.round(b.halfLife / 2)} s`, { halfLife: Math.round(b.halfLife / 2) });
    brd(`Alarm fades by half in ${b.halfLife * 2} s`, { halfLife: b.halfLife * 2 });
    if (b.inhibit > 0.25) brd('Guards at most 25% of the colony', { inhibit: 0.25 });
  }
  if (c.evolve && !c.breed) {
    // A colony that evolves: how often a newborn differs, and when, or whether, the near ore fades. Growth is fixed there.
    const e = c.evolve;
    const evo = (label: string, patch: Partial<typeof e>) => out.push({ label, patch: { evolve: { ...e, ...patch } } });
    const at = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    if (e.mutation) evo('No mutation', { mutation: 0 });
    if (e.mutation * 2 <= 0.3) evo(`Mutation ${Math.round(e.mutation * 200) || 10}%`, { mutation: e.mutation * 2 || 0.1 });
    if (e.fade) evo('Near ore never fades', { fade: 0 });
    else evo('Near ore fades from 3:00', { fade: 180 });
    if (e.fade && e.fade + 360 <= 900) evo(`Near ore fades from ${at(e.fade + 360)}`, { fade: e.fade + 360 });
    if (e.fade && e.fadeFor >= 120) evo(`Fading takes ${at(Math.round(e.fadeFor / 2))}`, { fadeFor: Math.round(e.fadeFor / 2) });
  }
  if (s.level.growth && c.growth && fixed.growth === undefined) {
    // A few changes to how the colony grows, each one alone. Kept short: every row is rerun on five sets of dice.
    const g = c.growth;
    const grow = (label: string, patch: Partial<typeof g>) => out.push({ label, patch: { growth: { ...g, ...patch } } });
    grow(`Most agents ${g.cap > 40 ? 40 : 150}`, { cap: g.cap > 40 ? 40 : 150 });
    // Half the cap can be the row above (a cap of 80): one row, not two with the same name.
    if (g.cap > 20 && Math.round(g.cap / 2) !== (g.cap > 40 ? 40 : 150)) grow(`Most agents ${Math.round(g.cap / 2)}`, { cap: Math.round(g.cap / 2) });
    grow(`Birth cost ${g.cost + 3}`, { cost: g.cost + 3 });
    if (g.life >= 120) grow(`Working life ${Math.round(g.life / 2)} s`, { life: Math.round(g.life / 2) });
    grow(`Regrowth ${g.regrow + 2}`, { regrow: g.regrow + 2 });
    grow((g.seep ?? 0) > 0 ? 'No seepage' : 'Seepage 6% a minute', { seep: (g.seep ?? 0) > 0 ? 0 : 0.06 });
  }
  if (fixed.policy === undefined)
    for (const policy of [0, 1, 2] as Policy[])
      if (policy !== c.policy) out.push({ label: `${POLICY_NAME[policy]} right of way`, patch: { policy } });
  if (c.comm === 'radio') {
    // Where scouts or beacons have radios of their own, the main range is the haulers'.
    const radio = c.scoutRange !== undefined || c.beaconRange !== undefined ? 'Hauler radio' : 'Radio range';
    if (fixed.range === undefined && c.range + 6 <= 30) out.push({ label: `${radio} ${c.range + 6}`, patch: { range: c.range + 6 } });
    if (fixed.range === undefined && c.range - 6 >= 3) out.push({ label: `${radio} ${c.range - 6}`, patch: { range: c.range - 6 } });
    if (fixed.hops === undefined && c.hops < 4) out.push({ label: `${c.hops + 1} relay hop${c.hops ? 's' : ''}`, patch: { hops: c.hops + 1 } });
  }
  if (c.comm === 'trails' && fixed.memory === undefined) {
    if (c.memory <= 70) out.push({ label: 'Longer trail memory', patch: { memory: c.memory + 30 } });
    if (c.memory >= 30) out.push({ label: 'Shorter trail memory', patch: { memory: c.memory - 30 } });
  }
  return out;
}

/**
 * Rerun with the opening rules plus one change. Deterministic: with the run's own seed it is the
 * same map and the same dice. Other seeds roll new dice (and, on random missions, a new map).
 */
export function replay(s: Sim, v: Variant, seed = s.seed, mine = false): Replay {
  return replayFrom(runBaseOf(s), v, seed, mine);
}

/** As replay, from a RunBase rather than the run, so a worker can run it. */
export function replayFrom(b: RunBase, v: Variant, seed = b.seed, mine = false): Replay {
  const r = runFrom(b, v.patch, seed);
  return { ...v, over: r.over, delivered: player(r).delivered, tick: r.tick, stars: starsFor(r), open: routeOpen(r), share: shareOf(r), mine, series: r.trace.delivered, endType: endType(r) };
}

/** The player's fleet's share of all the ore delivered, by every fleet. */
export function shareOf(s: Sim): number {
  const total = s.fleets.reduce((n, f) => n + f.delivered, 0);
  return total ? player(s).delivered / total : 0;
}

/** The player's own opening rules, replayed: matches the run exactly unless rules changed mid-run. */
export const MINE: Variant = { label: 'Your rules', patch: {} };
export const replayMine = (s: Sim, seed = s.seed) => replay(s, MINE, seed, true);

/** Seeds for the extra runs that show whether a result was luck. */
export const extraSeeds = (s: Sim, n = 4) => Array.from({ length: n }, (_, i) => s.seed + 1000 + i * 7919);

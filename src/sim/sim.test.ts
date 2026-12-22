import { describe, expect, it } from 'vitest';
import { DIMENSIONS, LEVELS, levelSeed } from './levels';
import { MAP_SIZES, TPS } from './grid';
import { ROLES } from './roles';
import {
  DIG, KNOW, TRACE_EVERY, VARY, WORN, agentLabel, applyConfig, SHUFFLE, atDefaults, createSim, debrief, decayOf, coverBlown, hidden, huntedCoat, routeOpen, runToEnd, starsFor, player, step, withDefaults, settingsOf, fleetDefaults, played, rivalFleet, richPhases, radioCost, stats,
} from './sim';
import type { Config, Sim } from './types';
import { catchesPerHauler, dryDeposits, fallResponses, lastOre, replay, replayMine, story, variantsFor } from './report';
import { allHome, changedSettings, LESSONS, checkText, judge, lessonFor, runWith } from './lessons';

const at = (id: string) => LEVELS.findIndex((l) => l.id === id);

function play(levelIndex: number, overrides: Partial<Config> = {}, seed = levelSeed(levelIndex)) {
  const level = LEVELS[levelIndex];
  const d = { ...level.defaults, ...overrides };
  return runToEnd(createSim(level, { ...d, decay: decayOf(d.memory) }, seed));
}

describe('simulation', () => {
  it('is deterministic for a given seed', () => {
    const a = play(1);
    const b = play(1);
    expect([a.tick, player(a).delivered, a.seenCount]).toEqual([b.tick, player(b).delivered, b.seenCount]);
  });

  // Agents are machines: on every mission, two agents never stand in one cell, at base, at the ore or anywhere.
  it('never puts two agents in one cell', () => {
    for (const level of LEVELS) {
      const li = LEVELS.indexOf(level);
      const s = createSim(level, withDefaults(level), levelSeed(li));
      for (let t = 0; t < 1500 && !s.over; t++) {
        if (t) step(s);
        const cells = s.agents.map((a) => s.grid.idx(a.x, a.y));
        expect(new Set(cells).size, `${level.id} at tick ${s.tick}`).toBe(cells.length);
        for (const a of s.agents) expect(s.occ[s.grid.idx(a.x, a.y)], `${level.id}: ${agentLabel(a)}`).toBe(a.id);
      }
    }
  }, 120_000);

  it('keeps the fleet inside the budget, and radio costs 3 slots', () => {
    const level = LEVELS[0];
    const s = createSim(level, { ...level.defaults, comm: 'radio', crew: { scout: 2 }, decay: decayOf(60) }, 1);
    expect(s.agents.length).toBe(level.budget - 3);
    expect(s.agents.filter((a) => a.role === 'scout').length).toBe(2);
  });

  it('only delivers radio news to agents within range', () => {
    const level = LEVELS[1];
    const s = createSim(level, { ...level.defaults, comm: 'radio', crew: { scout: 1 }, range: 6, decay: decayOf(60) }, levelSeed(1));
    const [scout, near, far] = [s.agents[0], s.agents[1], s.agents[2]];
    const d = s.deposits[0];
    // Park the scout beside the deposit, one hauler 5 cells away, one 12 cells away.
    for (const a of s.agents) [a.x, a.y] = [0, 0];
    [scout.x, scout.y] = [d.x - d.r - 3, d.y];
    [near.x, near.y] = [scout.x - 5, scout.y];
    [far.x, far.y] = [scout.x - 12, scout.y];
    scout.cd = near.cd = far.cd = 0;
    step(s);
    expect(scout.known.get(d)?.first).toBe(true);
    expect(near.known.get(d)?.has).toBe(true);
    expect(near.known.get(d)?.first).toBe(false);
    expect(far.known.has(d)).toBe(false);
  });

  it('marks empty haulers that follow a radio lead', () => {
    const level = LEVELS[1];
    const s = createSim(level, { ...level.defaults, comm: 'radio', crew: { scout: 1 }, decay: decayOf(60) }, levelSeed(1));
    let sawLead = false;
    for (let t = 0; t < 600 && !s.over; t++) {
      step(s);
      for (const a of s.agents) {
        if (a.lead) expect(a.carry).toBe(0);
        if (a.lead === 'radio') sawLead = true;
      }
    }
    expect(sawLead).toBe(true);
  });

  it('never puts two agents on one cell outside the shared zones', () => {
    const level = LEVELS[2];
    const s = createSim(level, { ...level.defaults, policy: 2, decay: decayOf(60) }, levelSeed(2));
    for (let t = 0; t < 600 && !s.over; t++) {
      step(s);
      const taken = new Set<number>();
      for (const a of s.agents) {
        const i = s.grid.idx(a.x, a.y);
        if (s.free[i]) continue;
        expect(taken.has(i)).toBe(false);
        taken.add(i);
      }
    }
  });
});

describe('mission lessons', () => {
  it('First Light: a silent fleet with no scouts misses quota, scouts with trails make it', () => {
    expect(play(0).over).toBe('lose');
    expect(play(0, { comm: 'trails', crew: { scout: 2 } }).over).toBe('win');
  });

  it('Needle Field: sharing news beats staying silent', () => {
    expect(play(1, { comm: 'silent', crew: { scout: 0 } }).over).toBe('lose');
    expect(play(1).over).toBe('win');
    expect(play(1, { comm: 'radio', crew: { scout: 1 } }).over).toBe('win');
  });

  it('Needle Field: a short radio range leaves finds unheard and runs slower', () => {
    const short = play(1, { comm: 'radio', crew: { scout: 1 }, range: 4 });
    const long = play(1, { comm: 'radio', crew: { scout: 1 }, range: 16 });
    expect(short.unheard).toBeGreaterThan(long.unheard);
    expect(long.tick).toBeLessThan(short.tick);
  });

  it('The Gap: Shuffle can yield through the shortened gap; Priority reliably gets through', () => {
    const stubborn = play(2, { policy: 0 });
    expect(stubborn.over).toBe('lose');
    expect(stubborn.peakStuck).toBeGreaterThanOrEqual(2);
    const shuffle = play(2);
    const priority = play(2, { policy: 2 });
    expect(LEVELS[2].defaults.policy).toBe(1);
    expect(shuffle.over).toBe('win');
    expect(priority.over).toBe('win');
    expect(stats(priority).waitFrac).toBeLessThan(stats(shuffle).waitFrac);
    expect(starsFor(priority)).toBeGreaterThan(0);
  });

  it('defaults every mission to Shuffle, including missions with a fixed policy', () => {
    for (const level of LEVELS) {
      expect(level.defaults.policy, level.id).toBe(1);
      if (level.fixed?.policy !== undefined) expect(level.fixed.policy, level.id).toBe(1);
    }
  });

  it('Free Play builds a playable map for many seeds', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const level = LEVELS[at('free-play')];
      const s = createSim(level, { ...level.defaults, decay: decayOf(60) }, seed);
      expect(s.deposits.length).toBeGreaterThanOrEqual(3);
      // An experiment: no quota, the run goes on until every unit of ore is home.
      expect(s.quota).toBe(0);
      for (const d of s.deposits) expect(s.distBase[s.grid.idx(d.x, d.y)]).toBeLessThan(9999);
    }
  });
});

describe('Running Dry', () => {
  // Like the browser: load the mission on its defaults, then change the rules, across many fleets.
  const winRate = (patch: Partial<Config>) => {
    const level = LEVELS[3];
    let wins = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const d = level.defaults;
      const s = createSim(level, { ...d, decay: decayOf(d.memory) }, seed);
      applyConfig(s, patch);
      if (runToEnd(s).over === 'win') wins++;
    }
    return wins / 40;
  };

  it('compares the same radio and trails settings from either side', () => {
    const level = LEVELS[at('running-dry')];
    const base = settingsOf(withDefaults(level));
    const radio = LESSONS['running-dry'].other!(base);
    expect(changedSettings(level, base, radio.patch)).toEqual(['communication', 'the number of scouts']);

    const radioStart = settingsOf(withDefaults(level, {
      ...base,
      ...radio.patch,
      crew: { ...base.crew, ...radio.patch.crew },
    }));
    const trails = LESSONS['running-dry'].other!(radioStart);
    expect(trails.patch.crew?.scout).toBe(3);
    expect(changedSettings(level, radioStart, trails.patch)).toEqual(['communication', 'the number of scouts']);
  });

  // Range 12 wins about 85% of runs over 100 seeds, so the bar sits below that, not on it.
  it('rewards fast news of new deposits: radio with real range wins, trails usually do not', () => {
    expect(winRate({ comm: 'radio', crew: { scout: 1 }, range: 12 })).toBeGreaterThanOrEqual(0.75);
    expect(winRate({ comm: 'radio', crew: { scout: 2 }, range: 16 })).toBeGreaterThanOrEqual(0.9);
    expect(winRate({})).toBeLessThanOrEqual(0.5);
  });

  it('explains the loss in terms of how news travels', () => {
    const lost = play(3, {}, 2);
    expect(lost.over).toBe('lose');
    expect(debrief(lost).some((t) => t.includes('radio spreads a sighting'))).toBe(true);
  });
});

describe('debrief', () => {
  it('never points past the last mission', () => {
    const last = LEVELS.length - 1;
    for (let seed = 1; seed <= 5; seed++) {
      const s = play(last, {}, seed);
      if (s.over === 'win') expect(debrief(s).join(' ')).not.toContain('next mission');
    }
    // The last mission is Co-evolution: five 25-minute runs of two colonies took 86 s on CI.
  }, 300_000);
});

describe('scale', () => {
  const sandbox = at('sandbox');

  it('Sandbox builds a large, playable map with a fleet to match', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const level = LEVELS[sandbox];
      const s = createSim(level, { ...level.defaults, decay: decayOf(level.defaults.memory) }, seed);
      expect([s.grid.w, s.grid.h]).toEqual([MAP_SIZES.large.w, MAP_SIZES.large.h]);
      expect(s.deposits.length).toBeGreaterThanOrEqual(12);
      // Beacons come on top of the budget; radio takes some of it.
      const radio = level.defaults.comm === 'radio' ? radioCost(level) : 0;
      expect(s.agents.filter((a) => a.role !== 'beacon').length).toBe(level.budget - radio);
      expect(s.agents.filter((a) => a.role === 'beacon').length).toBe(level.defaults.crew.beacon);
      for (const d of s.deposits) expect(s.distBase[s.grid.idx(d.x, d.y)]).toBeLessThan(9999);
    }
  });

  it('Sandbox brings all the ore home in time with its default rules', () => {
    let home = 0;
    for (let seed = 1; seed <= 5; seed++) if (allHome(play(sandbox, {}, seed))) home++;
    expect(home).toBeGreaterThanOrEqual(4);
  });

  it('the fleet plan always fields at least one hauler and never exceeds the budget', () => {
    const level = LEVELS[1];
    const s = createSim(level, { ...level.defaults, comm: 'radio', crew: { scout: 99 }, decay: decayOf(60) }, 1);
    const haulers = s.agents.filter((a) => a.role === 'hauler').length;
    const cost = s.agents.reduce((sum, a) => sum + ROLES[a.role].cost, 0);
    expect(haulers).toBeGreaterThanOrEqual(1);
    expect(cost).toBe(level.budget - 3);
    expect(player(s).cfg.crew.scout).toBe(level.budget - 3 - 1);
  });
});

/** Run a mission on its own seed with a patch applied, calling `each` after every tick. */
function watch(id: string, patch: Partial<Config>, each: (s: Sim) => void, ticks = Infinity) {
  const li = at(id);
  const level = LEVELS[li];
  const s = createSim(level, withDefaults(level), levelSeed(li));
  applyConfig(s, patch);
  for (let t = 0; t < ticks && !s.over; t++) {
    step(s);
    each(s);
  }
  return s;
}

describe('what agents know', () => {
  it('scouts walk all the way to a find before laying a trail home', () => {
    let recruits = 0;
    const prev = new Map<number, string>();
    watch('needle-field', {}, (s) => {
      for (const a of s.agents) {
        if (a.role === 'scout' && a.state === 'recruit' && prev.get(a.id) !== 'recruit') {
          recruits++;
          const onOre = s.deposits.some((d) => Math.max(Math.abs(a.x - d.x), Math.abs(a.y - d.y)) <= d.r);
          expect(onOre).toBe(true);
        }
        prev.set(a.id, a.state);
      }
    });
    expect(recruits).toBeGreaterThan(0);
  });

  it('only heads for deposits it has seen or heard about', () => {
    for (const id of ['needle-field', 'running-dry', 'echo-canyon']) {
      watch(id, { comm: 'radio', crew: { scout: 2 }, hops: 1 }, (s) => {
        for (const a of s.agents) {
          if (a.target) expect(a.known.has(a.target)).toBe(true);
          if (a.lead === 'radio') expect(a.target).not.toBeNull();
        }
      });
    }
  });

  it('plans routes only around rock it has seen itself, or heard of on the radio', () => {
    for (const comm of ['silent', 'trails', 'radio'] as const) {
      let differ = 0;
      let heardOnly = 0;
      watch('the-gap', { policy: 2, comm }, (s) => {
        if (s.tick % 50) return;
        for (const a of s.agents)
          for (let i = 0; i < s.grid.size; i++) {
            if (!a.mind.knownRock[i]) continue;
            expect(s.rock[i]).toBeTruthy();
            if (comm !== 'radio') expect(a.mind.seen[i]).toBe(1);
            else if (!a.mind.seen[i]) {
              expect(a.mind.heard[i]).toBeGreaterThan(0);
              heardOnly++;
            }
          }
        // No map is shared: two agents that have walked different ground know different rock.
        const [p, q] = s.agents;
        if (p.mind.knownRock.some((v, i) => v !== q.mind.knownRock[i])) differ++;
      });
      expect(differ, comm).toBeGreaterThan(0);
      // On the radio, maps pass from agent to agent.
      if (comm === 'radio') expect(heardOnly).toBeGreaterThan(0);
    }
  });

  it('passes on only what it saw itself, unless relays are allowed', () => {
    for (const hops of [0, 1]) {
      let most = 0;
      watch('echo-canyon', { comm: 'radio', hops, crew: { beacon: 0 } }, (s) => {
        if (s.tick % 50) return;
        for (const a of s.agents) for (let i = 0; i < s.grid.size; i++) most = Math.max(most, a.mind.heard[i]);
      });
      expect(most, `hops ${hops}`).toBe(hops + 1);
    }
  }, 30_000);

  it('repeats first-hand map news to every listener and drops its first-hand status on receipt', () => {
    const level = LEVELS[at('echo-canyon')];
    const s = createSim(level, withDefaults(level, { comm: 'radio', crew: { ...level.defaults.crew, beacon: 0 }, range: 6, scoutRange: 6 }), levelSeed(at('echo-canyon')));
    const source = s.agents.find((a) => a.role === 'scout')!;
    const [near, other] = s.agents.filter((a) => a !== source && a.role === 'hauler');
    const i = s.grid.idx(25, 15);
    for (const a of s.agents) {
      a.cd = 100_000;
      [a.x, a.y] = [s.grid.w - 2, s.grid.h - 2];
    }
    [source.x, source.y] = [10, 10];
    [near.x, near.y] = [13, 10];
    [other.x, other.y] = [10, 13];
    source.mind.knownRock[i] = 2;
    source.mind.knownAt[i] = 1;
    source.mind.news.set(i, 1);
    near.mind.news.set(i, 0);
    const snapshots = KNOW.snapshots;
    KNOW.snapshots = false;
    try {
      for (let t = 0; t < 30; t++) step(s);
    } finally {
      KNOW.snapshots = snapshots;
    }
    expect(near.mind.heard[i]).toBe(1);
    expect(other.mind.heard[i]).toBe(1);
    expect(near.mind.news.has(i)).toBe(false);
  });

  it('applies the hop limit to repeated map news', () => {
    const heardAtEnd = (hops: number) => {
      const i = at('echo-canyon');
      const level = LEVELS[i];
      const s = createSim(level, withDefaults(level, { comm: 'radio', hops, crew: { ...level.defaults.crew, beacon: 0 }, range: 6, scoutRange: 6 }), levelSeed(i));
      const source = s.agents.find((a) => a.role === 'scout')!;
      const relay = s.agents.find((a) => a !== source && a.role === 'hauler')!;
      const end = s.agents.find((a) => a !== source && a !== relay && a.role === 'hauler')!;
      const cell = s.grid.idx(25, 15);
      for (const a of s.agents) {
        a.cd = 100_000;
        [a.x, a.y] = [s.grid.w - 2, s.grid.h - 2];
      }
      [source.x, source.y] = [10, 10];
      [relay.x, relay.y] = [15, 10];
      [end.x, end.y] = [20, 10];
      source.mind.knownRock[cell] = 2;
      source.mind.knownAt[cell] = 1;
      source.mind.news.set(cell, 1);
      source.mind.fresh.clear();
      for (let t = 0; t < 60; t++) step(s);
      return end.mind.knownAt[cell] ? end.mind.heard[cell] : 0;
    };
    const snapshots = KNOW.snapshots;
    KNOW.snapshots = true;
    try {
      expect(heardAtEnd(0)).toBe(0);
      expect(heardAtEnd(1)).toBe(2);
    } finally {
      KNOW.snapshots = snapshots;
    }
  });

  it('doubts rubble it has had no word of for a while', () => {
    let doubted = 0;
    watch('shifting-ground', {}, (s) => {
      if (s.tick % 50) return;
      for (const a of s.agents)
        for (const [i, t] of a.mind.rubble) {
          expect(s.tick - t, `${agentLabel(a)} cell ${i}`).toBeLessThanOrEqual(KNOW.rubbleAge + 2 * TPS);
          expect(a.mind.knownRock[i]).toBe(2);
        }
      for (const a of s.agents) for (let i = 0; i < s.grid.size; i++) if (a.mind.seen[i] && s.rock[i] === 2 && !a.mind.knownRock[i]) doubted++;
    }, 4000);
    expect(doubted).toBeGreaterThan(0);
  }, 30_000);

  it('searches ground it has not seen itself, not ground nobody has seen', () => {
    // Scouts know only their own sightings, so between them they look at some ground twice.
    let twice = 0;
    watch('first-light', { comm: 'silent', crew: { scout: 3 } }, (s) => {
      if (s.tick % 50) return;
      const scouts = s.agents.filter((a) => a.role === 'scout');
      for (let i = 0; i < s.grid.size; i++) if (scouts.filter((a) => a.mind.seen[i]).length > 1) twice++;
      for (const a of s.agents) for (let i = 0; i < s.grid.size; i++) if (a.mind.seen[i]) expect(s.seen[i]).toBe(1);
    });
    expect(twice).toBeGreaterThan(0);
  });
});

describe('Signal', () => {
  it('Echo Canyon: relays carry far news back to base sooner, and beacons win', () => {
    const heardAtBase = (patch: Partial<Config>) => {
      let first = Infinity;
      watch('echo-canyon', patch, (s) => {
        if (first < Infinity) return;
        const far = s.deposits.filter((d) => Math.hypot(d.x - player(s).base.x, d.y - player(s).base.y) > 30);
        for (const a of s.agents)
          if (Math.hypot(a.x - player(s).base.x, a.y - player(s).base.y) < 8 && far.some((d) => a.known.get(d)?.has && !a.known.get(d)?.first))
            first = s.tick;
      });
      return first;
    };
    expect(heardAtBase({ crew: { scout: 2, beacon: 4 } })).toBeLessThan(heardAtBase({ crew: { scout: 2, beacon: 0 } }));
    const i = at('echo-canyon');
    expect(LEVELS[i].defaults.crew.beacon).toBe(4);
    expect(play(i).over).toBe('win');
    expect(play(i).agents.filter((a) => a.role === 'beacon')).toHaveLength(4);
    expect(play(i, { crew: { scout: 2, beacon: 4 } }).over).toBe('win');
  });

  it('beacons are set out apart before the run, never move, come on top of the budget, and relay', () => {
    const i = at('echo-canyon');
    const level = LEVELS[i];
    const none = createSim(level, withDefaults(level, { crew: { ...level.defaults.crew, beacon: 0 } }), levelSeed(i));
    const cfg = withDefaults(level);
    const s0 = createSim(level, cfg, levelSeed(i));
    const posts = s0.agents.filter((a) => a.role === 'beacon');
    expect(posts.length).toBe(4);
    // Free: the rest of the fleet is the same size as with no beacons.
    expect(s0.agents.length - posts.length).toBe(none.agents.length);
    const base = player(s0).base;
    for (const a of posts) {
      expect(a.state).toBe('planted');
      expect(s0.rock[s0.grid.idx(a.x, a.y)]).toBe(0);
      expect(Math.hypot(a.x - base.x, a.y - base.y)).toBeGreaterThanOrEqual(cfg.spacing / 2);
      for (const b of posts) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(cfg.spacing);
    }
    for (const seed of [levelSeed(i), ...Array.from({ length: 40 }, (_, k) => 1000 + k * 7919)]) {
      const beacons = createSim(level, cfg, seed).agents.filter((a) => a.role === 'beacon');
      expect(beacons).toHaveLength(4);
      for (let a = 0; a < beacons.length; a++)
        for (let b = a + 1; b < beacons.length; b++)
          expect(Math.hypot(beacons[a].x - beacons[b].x, beacons[a].y - beacons[b].y)).toBeGreaterThanOrEqual(cfg.spacing);
    }
    let at0: number[][] | null = null;
    const s = watch('echo-canyon', {}, (w) => {
      at0 ??= w.agents.filter((a) => a.role === 'beacon').map((a) => [a.x, a.y]);
    }, 1200);
    const later = s.agents.filter((a) => a.role === 'beacon');
    expect(later.map((a) => [a.x, a.y])).toEqual(at0);
    // A beacon takes up its cell, as every agent does: nobody drives through it.
    for (const a of later) expect(s.occ[s.grid.idx(a.x, a.y)]).toBe(a.id);
    // Beacons pass on news they only heard, so they end up knowing of finds second-hand.
    expect(later.some((a) => [...a.known.values()].some((r) => !r.first))).toBe(true);
  });

  it('beacons start with no survey, do not sense terrain, and do not reveal map fog', () => {
    const i = at('echo-canyon');
    const level = { ...LEVELS[i], surveyed: true };
    const cfg = withDefaults(level, { comm: 'silent', crew: { ...level.defaults.crew, beacon: 1 } });
    const s = createSim(level, cfg, levelSeed(i));
    const beacon = s.agents.find((a) => a.role === 'beacon')!;
    expect(beacon.known.size).toBe(0);
    expect(beacon.mind.knownRock.every((v) => v === 0)).toBe(true);
    for (const a of s.agents) {
      a.cd = 100_000;
      a.mind.seen.fill(0);
    }
    beacon.cd = 0;
    s.seen.fill(0);
    player(s).seen.fill(0);
    s.shown.fill(0);
    step(s);
    expect(beacon.mind.seen.every((v) => v === 0)).toBe(true);
    expect(beacon.mind.knownRock.every((v) => v === 0)).toBe(true);
    expect(s.seen.every((v) => v === 0)).toBe(true);
    expect(player(s).seen.every((v) => v === 0)).toBe(true);
    expect(s.shown.every((v) => v === 0)).toBe(true);
  });

  it('a message is heard only within its sender\'s range: haulers, scouts and beacons each their own', () => {
    const i = at('echo-canyon');
    const level = LEVELS[i];
    const c = withDefaults(level);
    expect(c.range).toBeLessThan(c.scoutRange!);
    expect(c.scoutRange!).toBeLessThan(c.beaconRange!);
    // Pings ring out as far as the sender's radio carried.
    const radii = new Set<number>();
    watch('echo-canyon', {}, (s) => {
      for (const p of player(s).pings) radii.add(p.r);
    }, 1200);
    expect([...radii].every((r) => [c.range, c.scoutRange, c.beaconRange].includes(r))).toBe(true);
    expect(radii.has(c.beaconRange!)).toBe(true);
  });

  it('only missions that offer beacons field them', () => {
    const s = createSim(LEVELS[1], withDefaults(LEVELS[1], { crew: { scout: 2 } }), 1);
    expect(s.agents.some((a) => a.role === 'beacon')).toBe(false);
  });

  it('a mission can fix a setting so no patch changes it', () => {
    const level = { ...LEVELS[1], fixed: { comm: 'radio' as const, hops: 0 } };
    const s = createSim(level, withDefaults(level, { hops: 3, comm: 'trails' }), 1);
    expect([player(s).cfg.hops, player(s).cfg.comm]).toEqual([0, 'radio']);
    applyConfig(s, { hops: 4 });
    expect(player(s).cfg.hops).toBe(0);
  });
});

describe('run report', () => {
  it('records each find, when a hauler first knew of it, and its first ore home', () => {
    const s = play(1);
    const tr = s.trace;
    expect(tr.delivered.at(-1)).toBe(player(s).delivered);
    const mined = tr.deposits.filter((d) => d.delivered > 0);
    expect(mined.length).toBeGreaterThan(0);
    for (const d of mined) {
      expect(d.seen).toBeGreaterThanOrEqual(0);
      expect(d.known).toBeGreaterThanOrEqual(d.seen);
      expect(d.firstOre).toBeGreaterThan(d.known);
    }
    expect(tr.deposits.reduce((n, d) => n + d.delivered, 0)).toBe(player(s).delivered);
    const total = Object.values(tr.activity).reduce((a, b) => a + b, 0);
    expect(total).toBe(s.tick * s.agents.filter((a) => a.role === 'hauler').length);
    // Every sample counts every hauler once.
    const haulers = s.agents.filter((a) => a.role === 'hauler').length;
    expect(tr.haulerSeries.length).toBe(tr.delivered.length);
    for (const h of tr.haulerSeries) expect(Object.values(h).reduce((a, b) => a + b, 0)).toBe(haulers);
  });

  it('keeps the fault zone as a stock that balances its flows', () => {
    const i = at('shifting-ground');
    const s = runToEnd(createSim({ ...LEVELS[i], time: 240 }, withDefaults(LEVELS[i]), levelSeed(i)));
    const tr = s.trace;
    expect(tr.faultStock.length).toBe(tr.delivered.length);
    expect(tr.fell).toBeGreaterThan(0);
    expect(tr.carriedOut).toBeGreaterThan(0);
    // What lies in the zone is what was there, plus what fell, less what was carried out, less what diggers hold.
    const holding = s.agents.reduce((n, a) => n + a.loadIn, 0);
    expect(tr.faultStock.at(-1)).toBe(tr.faultStock[0] + tr.fellSeries.at(-1)! - tr.outSeries.at(-1)! - holding);
    // A mission without fault zones keeps no stock.
    expect(play(1).trace.faultStock.length).toBe(0);
  });

  it('tells the story of a loss in terms of news, time and leftovers', () => {
    const i = at('echo-canyon');
    const lost = play(i, { crew: { ...LEVELS[i].defaults.crew, beacon: 0 } });
    expect(lost.over).toBe('lose');
    const text = story(lost).join(' ');
    expect(text).toContain('short');
    expect(text).toMatch(/Haulers spent \d+%/);
    expect(text).toMatch(/When time ran out/);
  });

  it('replays the run exactly from its opening rules, and with one change', () => {
    const i = at('echo-canyon');
    const s = runToEnd(createSim(LEVELS[i], withDefaults(LEVELS[i]), levelSeed(i)));
    const mine = replayMine(s);
    expect([mine.over, mine.delivered, mine.tick]).toEqual([s.over, player(s).delivered, s.tick]);
    const vs = variantsFor(s);
    expect(vs.find((v) => v.patch.hops === 1)).toBeDefined();
    const noBeacons = vs.find((v) => v.label === 'No beacons');
    expect(noBeacons).toBeDefined();
    expect(noBeacons!.patch.crew?.beacon).toBe(0);
    expect(replay(s, noBeacons!).over).toBe('lose');
    // Only controls the mission offers show up: Needle Field fields no beacons.
    const n = at('needle-field');
    const other = runToEnd(createSim(LEVELS[n], withDefaults(LEVELS[n], { comm: 'radio' }), levelSeed(n)));
    expect(variantsFor(other).some((v) => v.patch.crew?.beacon)).toBe(false);
  });

  it('offers only what-if rows that change the rules a replay runs on, on every mission', () => {
    // A row that changes a setting the mission fixes would replay the run unchanged (Evolution's growth rows once did).
    for (const level of LEVELS) {
      const s = createSim(level, withDefaults(level), levelSeed(LEVELS.indexOf(level)));
      const start = player(s).startCfg;
      const base = JSON.stringify(withDefaults(level, start));
      for (const v of variantsFor(s)) {
        const cfg = withDefaults(level, { ...start, ...v.patch, crew: { ...start.crew, ...v.patch.crew } });
        expect(JSON.stringify(cfg), `${level.id}: ${v.label}`).not.toBe(base);
      }
    }
  });
});

describe('Stigmergy', () => {
  const i = at('shifting-ground');
  // A dozen runs: the differences these tests check are tens of points, and each run is 12 minutes long.
  const SEEDS = Array.from({ length: 12 }, (_, k) => 1000 + k * 7919);
  const diggers = (n: number) => ({ crew: { digger: n } });
  const avgOpen = (patch: Partial<Config>) => SEEDS.reduce((n, seed) => n + routeOpen(play(i, patch, seed)), 0) / SEEDS.length;
  const total = (s: Sim) => {
    let n = 0;
    for (let c = 0; c < s.grid.size; c++) n += s.rubble[c];
    return n + s.agents.reduce((m, a) => m + a.load, 0);
  };

  it('clear-out destination choices ignore unseen live wear and rubble', () => {
    const level = LEVELS[i];
    const build = (alterRemote: boolean) => {
      const s = createSim(level, withDefaults(level, { drop: 'clear', crew: { digger: 1 } }), 173);
      const a = s.agents.find((agent) => agent.role === 'digger')!;
      const crowded = (cell: number) => {
        const x = cell % s.grid.w;
        const y = (cell / s.grid.w) | 0;
        let rock = 0;
        for (let yy = y - DIG.openR; yy <= y + DIG.openR; yy++)
          for (let xx = x - DIG.openR; xx <= x + DIG.openR; xx++)
            if (!s.grid.inBounds(xx, yy) || s.rock[s.grid.idx(xx, yy)] === 1) rock++;
        return rock > DIG.openRock && s.grid.moveBits(s.rock, x, y) !== 0;
      };
      const here = s.rock.findIndex((v, cell) => v === 0 && !s.occ[cell] && crowded(cell));
      expect(here).toBeGreaterThanOrEqual(0);
      s.occ[s.grid.idx(a.x, a.y)] = 0;
      [a.x, a.y] = [here % s.grid.w, (here / s.grid.w) | 0];
      s.occ[here] = a.id;
      a.load = 1;
      a.state = 'dump';
      a.goal = -1;
      a.dest = -1;
      a.from = -1;
      a.carried = 0;
      for (const agent of s.agents) if (agent !== a) agent.cd = 100_000;
      a.cd = 0;
      a.mind.seen.fill(1);
      a.mind.seenCells = Array.from({ length: s.grid.size }, (_, cell) => cell);
      a.mind.knownRock.set(s.rock);
      for (let y = 0; y < s.grid.h; y++)
        for (let x = 0; x < s.grid.w; x++)
          a.mind.moves[s.grid.idx(x, y)] = s.grid.moveBits(a.mind.knownRock, x, y);
      a.mind.seenRubble.set(s.rubble);
      a.mind.rubbleAt.fill(1);
      a.mind.seenWear.set(s.wear);
      a.mind.wearAt.fill(1);
      const remote = s.rock.findIndex((v, cell) =>
        v === 0 && !s.occ[cell] &&
        Math.hypot(a.x - (cell % s.grid.w), a.y - ((cell / s.grid.w) | 0)) > ROLES.digger.vision + 1 &&
        !s.free[cell],
      );
      expect(remote).toBeGreaterThanOrEqual(0);
      if (alterRemote) {
        s.rock[remote] = 2;
        s.rubble[remote] = DIG.cellCap;
        s.wear[remote] = WORN * 2;
      }
      step(s);
      return a.dest;
    };
    const remembered = build(false);
    const changedElsewhere = build(true);
    expect(remembered).toBeGreaterThanOrEqual(0);
    expect(changedElsewhere).toBe(remembered);
  });

  it('silent haulers spread over the deposits instead of all working the nearest', () => {
    const share = SEEDS.slice(0, 8).map((seed) => {
      const d = play(i, {}, seed).trace.deposits.map((t) => t.delivered);
      return Math.max(...d) / d.reduce((a, b) => a + b, 0);
    });
    expect(share.reduce((a, b) => a + b, 0) / share.length).toBeLessThan(0.6);
  });

  it('agents can differ in speed and capacity, by the spread asked for, and runs stay repeatable', () => {
    const level = LEVELS[i];
    const before = { ...VARY };
    const go = () => {
      Object.assign(VARY, { speed: 0.4, capacity: 0.4, per: 'agent' });
      try {
        const s = createSim(level, withDefaults(level, level.defaults), 1000);
        const limits = new Set<number>();
        for (let t = 0; t < 600; t++) {
          step(s);
          for (const a of s.agents) if (a.role === 'digger' && a.load) limits.add(a.limit);
        }
        return { s, limits };
      } finally {
        Object.assign(VARY, before);
      }
    };
    const { s, limits } = go();
    const paces = s.agents.map((a) => a.pace);
    expect(Math.min(...paces)).toBeGreaterThanOrEqual(0.6);
    expect(Math.max(...paces)).toBeLessThanOrEqual(1.4);
    expect(new Set(paces).size).toBeGreaterThan(1);
    for (const n of limits) expect(n >= 2 && n <= 6).toBe(true);
    expect(s.agents.filter((a) => a.role === 'hauler').every((a) => a.carry <= 1)).toBe(true);
    expect(player(go().s).delivered).toBe(player(s).delivered);
    expect(VARY).toEqual(before);
    // With no spread every agent of a role is alike again.
    Object.assign(VARY, { speed: 0, capacity: 0 });
    try {
      const alike = createSim(level, withDefaults(level, level.defaults), 1000);
      expect(alike.agents.every((a) => a.pace === 1 && a.cap === 1)).toBe(true);
    } finally {
      Object.assign(VARY, before);
    }
  });

  it('a digger does not carry rubble back and forth between two piles, and never stands walled in', () => {
    let trips = 0;
    let back = 0;
    let still = 0;
    // The older rules are held to the 4-minute run with 4 diggers they were tuned for: in longer, busier
    // runs a few diggers can jam each other in a pocket of the canyon (docs/digger-balance.md).
    // Clear out, the default, is held to the mission's own settings.
    for (const drop of ['heap', 'spread', 'carry', 'clear'] as const)
      for (const seed of SEEDS.slice(0, 8)) {
        const level = drop === 'clear' ? LEVELS[i] : { ...LEVELS[i], time: 240 };
        const old = drop === 'clear' ? {} : { crew: { digger: 4 }, collapse: 4 };
        const s = createSim(level, withDefaults(level, { ...level.defaults, ...old, drop }), seed);
        const W = s.grid.w;
        const near = (p: number, q: number) =>
          Math.max(Math.abs((p % W) - (q % W)), Math.abs(((p / W) | 0) - ((q / W) | 0))) <= 1;
        const was = new Map<number, { load: number; from: number; cell: number; since: number }>();
        const hist = new Map<number, [number, number][]>();
        while (!s.over) {
          step(s);
          for (const a of s.agents) {
            if (a.role !== 'digger') continue;
            const cell = s.grid.idx(a.x, a.y);
            const p = was.get(a.n) ?? { load: 0, from: -1, cell, since: s.tick };
            if (p.cell !== cell) p.since = s.tick;
            else if (s.tick - p.since === 600) still++;
            if (p.load > 0 && a.load === 0 && p.from >= 0) {
              trips++;
              const h = hist.get(a.n) ?? [];
              // Back: an earlier trip of this digger's dropped where this one took, and took where this one dropped.
              if (h.some(([f, t]) => near(t, p.from) && near(f, a.dropped))) back++;
              h.push([p.from, a.dropped]);
              hist.set(a.n, h.slice(-DIG.recall));
            }
            was.set(a.n, { load: a.load, from: a.load ? a.from : p.from, cell, since: p.since });
          }
        }
      }
    expect(still).toBe(0);
    expect(back / trips).toBeLessThan(0.03);
  }, 60_000);

  it('Shifting Ground is an experiment: no quota, no stars, it runs until the storm', () => {
    const s = play(i);
    expect(s.over).toBe('done');
    expect(s.tick).toBe(s.limit);
    expect(s.quota).toBe(0);
    expect(starsFor(s)).toBe(0);
  });

  it('nobody communicates: no radio, no scouts, and haulers only know the survey and what they saw', () => {
    watch('shifting-ground', {}, (s) => {
      expect(player(s).cfg.comm).toBe('silent');
      expect(player(s).pings.length).toBe(0);
      for (const a of s.agents) {
        expect(a.role === 'hauler' || a.role === 'digger').toBe(true);
        for (const rep of a.known.values()) expect(rep.first || (rep.t === 0 && rep.hop === 0)).toBe(true);
      }
    });
  });

  it('without cave-ins the road stays open; diggers keep it open, up to a point, at the cost of haulers', () => {
    expect(routeOpen(play(i, { collapse: 0 }))).toBe(1);
    expect(play(i, { collapse: 0 }).trace.caveIns).toBe(0);
    const none = avgOpen(diggers(0));
    expect(avgOpen(diggers(4))).toBeGreaterThan(none + 0.05);
    expect(avgOpen(diggers(8))).toBeGreaterThan(none + 0.05);
    // At twelve diggers, fewer haulers outweigh the benefit of a more open road.
    const ore = (n: number) => SEEDS.reduce((m, seed) => m + player(play(i, diggers(n), seed)).delivered, 0);
    expect(ore(12)).toBeLessThan(ore(0));
  }, 60_000);

  it('a faster collapse closes the road more', () => {
    expect(avgOpen({ collapse: 9 })).toBeLessThan(avgOpen({ collapse: 4 }) - 0.2);
  }, 60_000);

  it('rubble only comes from cave-ins, is only moved by diggers, and is never lost', () => {
    const cap = Math.ceil(ROLES.digger.capacity * (1 + VARY.capacity));
    watch('shifting-ground', diggers(6), (s) => {
      for (const a of s.agents) {
        expect(s.rock[s.grid.idx(a.x, a.y)]).toBe(0);
        if (a.role !== 'digger') expect(a.load).toBe(0);
        expect(a.load).toBeLessThanOrEqual(cap);
      }
      if (s.tick % 25) return;
      expect(total(s)).toBe(s.trace.fell);
      for (let c = 0; c < s.grid.size; c++) {
        expect(s.rock[c] === 2).toBe(s.rubble[c] > 0);
        // Clear out may pile spoil higher, on open ground only.
        expect(s.rubble[c]).toBeLessThanOrEqual(DIG.cellCap * (player(s).cfg.drop === 'clear' ? DIG.spoilHeap : 1));
        expect(s.handled[c]).toBeLessThanOrEqual(s.rubble[c]);
        // Silent and surveyed: an agent knows of rubble only where it has looked itself.
        for (const a of s.agents) if (a.mind.knownRock[c] && s.rock[c] !== 1) expect(a.mind.seen[c]).toBe(1);
      }
    });
  }, 60_000);

  it('spreading loads leaves less rubble in the canyon, and moves less of it twice, than heaping them', () => {
    const left = (s: Sim) => {
      let n = 0;
      for (const [x0, y0, x1, y1] of s.level.faults!)
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) n += s.rubble[s.grid.idx(x, y)];
      return n;
    };
    const runs = (drop: Config['drop']) => SEEDS.map((seed) => play(i, { drop }, seed));
    const sum = (ss: Sim[], f: (s: Sim) => number) => ss.reduce((n, s) => n + f(s), 0);
    const spread = runs('spread');
    const near = runs('heap');
    expect(sum(spread, left)).toBeLessThan(sum(near, left));
    const again = (ss: Sim[]) => sum(ss, (s) => s.trace.moved - s.trace.fresh) / sum(ss, (s) => s.trace.moved);
    expect(again(spread)).toBeLessThan(again(near));
  }, 60_000);

  // Whether keeping off paths also keeps the road open more is not asserted: over 121 runs the
  // difference is within noise (see docs/digger-balance.md).
  // Only a digger walled in, or one that has carried its load twice too long, puts it on a path: rare, now that
  // agents never share a cell and a crowd can hold a digger up.
  it('diggers that keep off worn paths rarely drop rubble on them; diggers that ignore paths often do', () => {
    const kept = SEEDS.map((seed) => play(i, {}, seed));
    const ignored = SEEDS.map((seed) => play(i, { avoidPaths: false }, seed));
    const on = (ss: Sim[]) => ss.reduce((n, s) => n + s.trace.onPath, 0);
    expect(kept.filter((s) => s.trace.onPath === 0).length).toBeGreaterThanOrEqual(SEEDS.length - 2);
    expect(on(kept) * 10).toBeLessThan(on(ignored));
  }, 60_000);

  it('only Shifting Ground and All Hands have rubble, only Shifting Ground fields diggers, and only they, Free Play, Sandbox, Two Fleets, Contested Ground, Boom and Bust, Evolution, Co-evolution and Lure are experiments', () => {
    for (const level of LEVELS.filter((l) => l.id !== 'shifting-ground')) {
      const s = createSim(level, withDefaults(level), 1);
      expect(s.hasRubble).toBe(level.id === 'all-hands');
      // Two Fleets has no quota until competition missions score by share (see docs/competing-fleets-plan.md).
      // All Hands has no quota: the ore home only stands for how quickly the crew turns to digging and back.
      // Boom and Bust, Evolution and Co-evolution have no quota: the colony lives on what it brings home, and the run ends at the storm.
      // Free Play and Sandbox have no quota: the run goes on until every unit of ore is home.
      if (!['free-play', 'sandbox', 'two-fleets', 'contested-ground', 'all-hands', 'boom-and-bust', 'evolution', 'co-evolution', 'lure', 'hidden-in-plain-sight'].includes(level.id)) expect(level.experiment).toBeUndefined();
      expect(s.agents.some((a) => a.role === 'digger')).toBe(false);
    }
  });

  it('the report tells the road story and offers experiment changes', () => {
    const s = play(i);
    const text = story(s).join(' ');
    expect(text).toMatch(/caved in \d+ times/);
    expect(text).toMatch(/short way through was open/);
    expect(text).not.toMatch(/News travelled/);
    const labels = variantsFor(s).map((v) => v.label);
    expect(labels).toEqual(
      expect.arrayContaining(['No diggers', 'Two more diggers', 'Diggers ignore worn paths', 'Drop rule: Heap', 'Drop rule: Spread', 'Drop rule: Carry off']),
    );
    // The pile limit plays no part under Clear out, so the report does not offer to change it.
    expect(labels.some((l) => /Pile limit/.test(l))).toBe(false);
    expect(text).toMatch(/Under the Clear out rule, a load ended up [\d.]+ cells/);
    expect(labels.some((l) => /cave-ins a minute/.test(l))).toBe(true);
    expect(labels.some((l) => /scout|Radio|Trails/.test(l))).toBe(false);
    expect(debrief(play(i, diggers(0))).join(' ')).toMatch(/no diggers/i);
  });
});

describe('Task switching', () => {
  const i = at('all-hands');
  const SEEDS = Array.from({ length: 10 }, (_, k) => 1000 + k * 7919);
  // The most workers digging after a fall that closed an open road, and after one that left it open.
  const peaks = (patch: Partial<Config>) => {
    const gap: number[] = [];
    const closed: number[] = [];
    for (const seed of SEEDS) {
      const s = play(i, { ...patch }, seed);
      const open = s.level.route!.open;
      for (const f of fallResponses(s)) {
        if (s.trace.route[Math.floor(f.t / TRACE_EVERY)] > open) continue;
        (f.closed ? closed : gap).push(f.peak);
      }
    }
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
    return { gap: mean(gap), closed: mean(closed) };
  };

  it('rockfalls differ from run to run: two close the road, 5 deep, one inside the first minute and one about five minutes in, and smaller ones between leave a gap', () => {
    const runs = SEEDS.map((seed) => createSim(LEVELS[i], withDefaults(LEVELS[i]), seed).falls);
    expect(new Set(runs.map((f) => f.map((x) => `${x.t}:${x.x0}`).join())).size).toBe(runs.length);
    for (const f of runs) {
      const big = f.filter((x) => x.closes);
      expect(big.length).toBe(2);
      expect(big[0].t).toBeLessThanOrEqual(60 * TPS);
      expect(big[1].t).toBeGreaterThanOrEqual(270 * TPS);
      expect(big[1].t).toBeLessThanOrEqual(330 * TPS);
      for (const x of big) expect(x.x1 - x.x0 + 1).toBe(5);
      expect(f.length - big.length).toBeGreaterThanOrEqual(3);
      // In time order.
      for (let k = 1; k < f.length; k++) expect(f[k].t).toBeGreaterThanOrEqual(f[k - 1].t);
    }
  });

  it('only the big falls shut the road: smaller falls and cave-ins always leave a way through', () => {
    for (const seed of SEEDS.slice(0, 6)) {
      const s = play(i, {}, seed);
      const open = s.level.route!.open;
      const big = s.falls.filter((f) => f.closes).map((f) => f.t);
      const r = s.trace.route;
      for (let k = 1; k < r.length; k++)
        if (r[k] > open && r[k - 1] <= open)
          expect(big.some((t) => k * TRACE_EVERY >= t && k * TRACE_EVERY - t < 10 * TPS), `seed ${seed}, shut at ${(k * TRACE_EVERY) / TPS} s`).toBe(true);
    }
  }, 60_000);

  it('a rockfall that closes the road leaves no way through, and one that does not leaves a gap', () => {
    const level = LEVELS[i];
    let closes = 0;
    let gaps = 0;
    for (const seed of SEEDS)
      for (const f of createSim(level, withDefaults(level), seed).falls) {
        // Each fall on its own, at once, on an open canyon.
        const s = createSim(level, withDefaults(level, { comm: 'silent' }), seed);
        s.falls = [{ ...f, t: 1 }];
        while (s.tick < TRACE_EVERY + 1) step(s);
        const len = s.trace.route[s.trace.route.length - 1];
        if (f.closes) closes++;
        else gaps++;
        if (f.closes) expect(len, `seed ${seed}, fall at x ${f.x0}`).toBeGreaterThan(level.route!.open);
        else expect(len, `seed ${seed}, fall at x ${f.x0}`).toBeLessThanOrEqual(level.route!.open);
      }
    expect(closes).toBeGreaterThan(0);
    expect(gaps).toBeGreaterThan(0);
  }, 30_000);

  it('only All Hands has workers that switch task', () => {
    for (const level of LEVELS) {
      const s = createSim(level, withDefaults(level), 1);
      expect(s.agents.some((a) => a.worker), level.id).toBe(level.id === 'all-hands');
    }
  });

  it('workers keep their number and their label, finish a load before switching, and switch both ways', () => {
    let dug = false;
    let back = false;
    const seen = new Map<number, string>();
    watch('all-hands', { comm: 'silent' }, (s) => {
      expect(s.agents.length).toBe(LEVELS[i].budget);
      for (const a of s.agents) {
        expect(a.worker).toBe(true);
        if (a.role === 'hauler') expect(a.load).toBe(0);
        if (a.role === 'digger') dug = true;
        else if (seen.get(a.id) === 'digger') back = true;
        seen.set(a.id, a.role);
        expect(agentLabel(a)).toBe(`W${a.n}`);
      }
    }, 3000);
    expect(dug).toBe(true);
    expect(back).toBe(true);
  }, 30_000);

  it('when each judges for itself, a closed road draws more diggers than a fall that leaves a gap', () => {
    const p = peaks({ comm: 'silent' });
    expect(p.closed).toBeGreaterThan(p.gap + 3);
  }, 60_000);

  it('a worker learns of a blockage only by coming to it, or on the radio', () => {
    // 5 s after the first fall that closes the road: who believes it is cut off, and how far are they from it?
    const after = (comm: Config['comm']) => {
      let cut = 0;
      let crew = 0;
      for (const seed of SEEDS.slice(0, 6)) {
        const s = createSim(LEVELS[i], withDefaults(LEVELS[i], { comm }), seed);
        const fall = s.falls.find((f) => f.closes)!;
        while (s.tick < fall.t + 5 * TPS) step(s);
        crew += s.agents.length;
        for (const a of s.agents) {
          expect(a.mind).not.toBeNull();
          if (!a.cut) continue;
          cut++;
          // Silent, the only way to know is to have been there: nobody far from the fall knows yet.
          // A fall reaches a cell past its core columns on either side.
          const far = Math.max(fall.x0 - 1 - a.x, a.x - fall.x1 - 1, 0);
          if (comm === 'silent') expect(far, `W${a.n} at ${a.x},${a.y}`).toBeLessThanOrEqual(12);
        }
      }
      return cut / crew;
    };
    const silent = after('silent');
    const radio = after('radio');
    expect(silent).toBeGreaterThan(0);
    expect(radio).toBeGreaterThan(silent);
  }, 60_000);

  it('the radio rings when a worker tells someone something new', () => {
    const s = createSim(LEVELS[i], withDefaults(LEVELS[i], { comm: 'radio' }), 1);
    let rang = false;
    while (s.tick < s.falls.find((f) => f.closes)!.t + 60 * TPS && !rang) {
      step(s);
      rang = player(s).pings.length > 0;
    }
    expect(rang).toBe(true);
  }, 30_000);

  it('the report tells how the crew answered each rockfall, and offers switching changes', () => {
    const s = play(i, { comm: 'silent' });
    const text = story(s).join(' ');
    expect(text).toMatch(/Workers changed task \d+ times/);
    expect(text).toMatch(/rockfall at \d:\d\d (closed the road|left a gap); at most \d+ of 18 workers dug/);
    expect(text).not.toMatch(/long way round/);
    const labels = variantsFor(s).map((v) => v.label);
    expect(labels).toEqual(expect.arrayContaining(['Threshold 160', 'Threshold 40', 'All thresholds alike', 'No gap before going back']));
    expect(labels.some((l) => /digger|Drop rule|Pile limit/.test(l))).toBe(false);
  }, 30_000);
});

describe('settings', () => {
  it('fill settings saved before a control existed from the mission defaults', () => {
    const level = LEVELS[at('echo-canyon')];
    const cfg = withDefaults(level, { crew: { scout: 4 }, range: 20 } as Partial<Config>);
    expect(cfg.crew.scout).toBe(4);
    expect(cfg.range).toBe(20);
    expect(cfg.hops).toBe(level.defaults.hops);
    expect(cfg.decay).toBe(decayOf(level.defaults.memory));
  });

  it('know when every rule is back at the defaults', () => {
    const level = LEVELS[1];
    const s = createSim(level, withDefaults(level), 1);
    expect(atDefaults(s)).toBe(true);
    applyConfig(s, { range: 20 });
    expect(atDefaults(s)).toBe(false);
    applyConfig(s, { ...level.defaults });
    expect(atDefaults(s)).toBe(true);
  });
});

describe('lessons', () => {
  it('every mission says what it teaches', () => {
    for (const level of LEVELS) expect(LESSONS[level.id]?.idea.length).toBeGreaterThan(40);
  });

  it('every mission has a complexity rank and a profile on all five dimensions', () => {
    for (const level of LEVELS) {
      expect(level.complexity.rank, level.id).toBeGreaterThanOrEqual(1);
      expect(level.complexity.rank, level.id).toBeLessThanOrEqual(5);
      for (const d of DIMENSIONS) expect(level.complexity.profile[d.id]?.note.length, `${level.id} ${d.id}`).toBeGreaterThan(5);
    }
  });

  it('ranks missions in the order of their profiles', () => {
    // A mission of a higher rank never goes less far along the five dimensions, taken together, than one of a
    // lower rank, and below the top of the scale it goes further. Each dimension tops out at 3, so missions at
    // the top can tie; rank 5 is then earned by agents that change role, or by a rival fleet, which the profile cannot show.
    const total = (l: (typeof LEVELS)[number]) => DIMENSIONS.reduce((n, d) => n + l.complexity.profile[d.id].level, 0);
    const top = DIMENSIONS.length * 3;
    for (const a of LEVELS)
      for (const b of LEVELS) {
        if (a.complexity.rank >= b.complexity.rank) continue;
        if (total(a) === top) expect(total(b), `${a.id} <= ${b.id}`).toBe(top);
        else expect(total(a), `${a.id} < ${b.id}`).toBeLessThan(total(b));
      }
    for (const l of LEVELS.filter((l) => l.complexity.rank === 5)) expect(!!l.switching || !!l.fleets, l.id).toBe(true);
  });

  it('only Shifting Ground talks about stigmergy', () => {
    for (const [id, l] of Object.entries(LESSONS)) {
      const text = [l.idea, l.claim, l.caveat ?? ''].join(' ');
      if (id !== 'shifting-ground') expect(text).not.toMatch(/stigmerg/i);
    }
  });

  // That each claim holds over many dice is checked in lessons*.slow.test.ts.
  it('says plainly when a run goes against the lesson', () => {
    const li = at('shifting-ground');
    const s = runToEnd(createSim(LEVELS[li], withDefaults(LEVELS[li]), levelSeed(li)));
    const found = lessonFor(s)!;
    expect(found.side!.label).toBe('no diggers');
    const here = judge(found.lesson, found.side!, s, runWith(s, found.side!.patch, s.seed));
    // The first run players see shows the lesson: by the end the canyon has closed without diggers.
    expect(here.verdict).toBe('shown');
    const against = { ...here, verdict: 'against' as const };
    const text = checkText(found.lesson, found.side!, against, [here, against]).join(' ');
    expect(text).toMatch(/With your rules: the short way open \d+% of the last 4 minutes\. Same map, same dice, with no diggers:/);
    expect(text).toContain('went the other way');
    expect(text).toContain(found.lesson.caveat!);
    expect(text).toMatch(/With new dice, it held in 1 of 2/);
  });

  // Two Fleets makes no claim until its map is redesigned (docs/next-phases.md). Free Play and Sandbox claim a rule
  // that holds on any map; the 40-pair check above is what shows it does.
  it('makes no claim it cannot check on the open-ended maps', () => {
    expect(LESSONS['two-fleets'].other).toBeUndefined();
    expect(LESSONS['two-fleets'].observe).toBeUndefined();
    for (const id of ['free-play', 'sandbox']) {
      expect(LESSONS[id].claim.length, id).toBeGreaterThan(20);
      expect(LESSONS[id].other, id).toBeDefined();
      expect(LESSONS[id].measure, id).toBeDefined();
    }
  });
});

describe('Common Picture', () => {
  const i = at('common-picture');
  const level = LEVELS[i];
  const near = (s: Sim, x: number, y: number, r: number) => (x - player(s).base.x) ** 2 + (y - player(s).base.y) ** 2 <= r * r;

  it('agents reach the board only at base, or within the live link\'s reach', () => {
    for (const board of ['base', 'live'] as const) {
      const s = createSim(level, withDefaults(level, { board, comm: 'silent' }), levelSeed(i));
      let syncs = 0;
      // An agent syncs before it moves, and another may swap places with it, so by the end of the tick it may
      // be two steps further out.
      const reach = (board === 'live' ? level.board!.reach : Math.SQRT2) + 2 * Math.SQRT2;
      while (!s.over) {
        step(s);
        for (const a of s.agents)
          if (a.synced === s.tick) {
            syncs++;
            expect(near(s, a.x, a.y, reach), `${board} sync at (${a.x},${a.y})`).toBe(true);
          }
      }
      expect(syncs).toBeGreaterThan(50);
    }
  });

  it('with no board, nothing is ever put on it', () => {
    const s = play(i, { board: 'none' });
    expect(player(s).picture!.known.size).toBe(0);
    expect(player(s).picture!.at.some((t) => t > 0)).toBe(false);
    expect(s.agents.every((a) => a.synced === -1)).toBe(true);
  });

  it('the board carries finds to haulers who never saw them, and a live link costs fleet slots', () => {
    const s = play(i, { board: 'base', comm: 'silent' });
    expect(s.trace.deposits.some((d) => d.knownHow === 'board')).toBe(true);
    const live = createSim(level, withDefaults(level, { board: 'live', comm: 'silent' }), 1);
    const base = createSim(level, withDefaults(level, { board: 'base', comm: 'silent' }), 1);
    expect(base.agents.length - live.agents.length).toBe(level.board!.cost);
  });

  it('a board read at base does better than silent agents with no board', () => {
    const seeds = [3, 5, 8, 13, 21, 34];
    // Wins, not ore: a run ends at its quota, so a fleet that always gets there shows no more ore than that.
    const wins = (patch: Partial<Config>) => seeds.filter((seed) => play(i, { ...patch }, seed).over === 'win').length;
    expect(wins({ board: 'base', comm: 'silent' })).toBeGreaterThanOrEqual(5);
    expect(wins({ board: 'none', comm: 'silent' })).toBeLessThanOrEqual(1);
  });
});

describe('Shuffle right of way', () => {
  it('agents that give up on a jammed path and go round deliver more than those that only shuffle', () => {
    const i = at('common-picture');
    const level = LEVELS[i];
    const seeds = [1, 2, 3, 4, 5, 6];
    const total = () => {
      let ore = 0;
      let detours = 0;
      for (const seed of seeds) {
        const s = runToEnd(createSim(level, withDefaults(level, { policy: 1, board: 'base', comm: 'silent' }), seed));
        ore += player(s).delivered;
        detours += s.detours;
      }
      return { ore, detours };
    };
    const giveUp = SHUFFLE.giveUp;
    const goRound = total();
    SHUFFLE.giveUp = 0;
    let shuffleOnly: { ore: number; detours: number };
    try {
      shuffleOnly = total();
    } finally {
      SHUFFLE.giveUp = giveUp;
    }
    expect(shuffleOnly.detours).toBe(0);
    expect(goRound.detours).toBeGreaterThan(0);
    expect(goRound.ore).toBeGreaterThan(shuffleOnly.ore);
  }, 60_000);
});

/** Every line a run logs, past the log's own limit. */
function allLog(s: Sim) {
  const out: Sim['log'] = [];
  let seen = 0;
  while (!s.over) {
    step(s);
    if (s.logV !== seen) {
      out.push(...s.log.slice(-(s.logV - seen)));
      seen = s.logV;
    }
  }
  return out;
}

describe('Contested Ground', () => {
  const i = at('contested-ground');
  const level = LEVELS[i];
  const run = (patch: Partial<Config>, seed = levelSeed(i)) => runToEnd(createSim(level, withDefaults(level, patch), seed));

  it('does not retarget a guarded deposit when a valid alternative is in sight', () => {
    const s = createSim(level, withDefaults(level, { rival: 'hostile', contest: 'avoid' }), levelSeed(i));
    const a = s.agents.find((agent) => agent.fleet === 0 && agent.role === 'hauler')!;
    const guarded = s.deposits[0];
    const alternative = s.deposits[1];
    s.agents = [a];
    s.byId = new Map([[a.id, a]]);
    s.occ.fill(0);
    s.rock.fill(0);
    a.mind.knownRock.fill(0);
    for (let y = 0; y < s.grid.h; y++)
      for (let x = 0; x < s.grid.w; x++)
        a.mind.moves[s.grid.idx(x, y)] = s.grid.moveBits(a.mind.knownRock, x, y);
    [a.x, a.y] = [10, 10];
    s.occ[s.grid.idx(a.x, a.y)] = a.id;
    for (const d of s.deposits) {
      d.r = 1;
      if (d !== guarded && d !== alternative) [d.x, d.y] = [s.grid.w - 3, s.grid.h - 3];
      d.amt = Math.max(1, d.amt);
      a.known.set(d, { has: true, t: 0, first: false, hop: 0 });
    }
    [guarded.x, guarded.y] = [11, 10];
    [alternative.x, alternative.y] = [14, 10];
    a.rivals.set(guarded.id, s.tick);
    a.target = alternative;
    a.state = 'seek';
    a.carry = 0;
    a.cd = 0;
    step(s);
    expect(a.target).toBe(alternative);
  });

  it('logs what the rival does', () => {
    const log = allLog(createSim(level, withDefaults(level, { rival: 'hostile', contest: 'share' }), levelSeed(i)));
    expect(log.some((e) => e.who === 'RIVAL' && e.kind === 'r' && /knocked \d+ ore out of H\d+ \(\d+ knocks? so far, \d+ ore dropped\)/.test(e.text))).toBe(true);
    expect(log.some((e) => e.who === 'RIVAL' && /took the last ore/.test(e.text))).toBe(true);
  });

  it('fields guards only when the rival is pushy or hostile, and only then does it push; only a hostile one knocks loads loose', () => {
    for (const rival of ['passive', 'pushy', 'hostile'] as const) {
      const s = createSim(level, withDefaults(level, { rival, contest: 'share' }), levelSeed(i));
      const r = rivalFleet(s)!;
      const count = (k: number, role: string) => s.agents.filter((a) => a.fleet === k && a.role === role).length;
      // The stance the player picks is the rival fleet's own aggression.
      expect(r.cfg.aggression).toBe(rival);
      // The same crew as the player's, but three haulers become guards when it is pushy or hostile.
      expect(count(r.id, 'scout')).toBe(count(0, 'scout'));
      expect(count(r.id, 'guard')).toBe(rival === 'passive' ? 0 : 3);
      expect(count(r.id, 'hauler')).toBe(count(0, 'hauler') - count(r.id, 'guard'));
      runToEnd(s);
      expect(r.delivered).toBeGreaterThan(0);
      if (rival === 'passive') expect(s.shoves).toBe(0);
      else expect(s.shoves).toBeGreaterThan(0);
      if (rival === 'hostile') expect(s.knocks).toBeGreaterThan(0);
      else expect(s.knocks).toBe(0);
    }
  });

  it('guards chase radioed intruder positions, not the intruder live position', () => {
    const radioLevel = {
      ...level,
      defaults: { ...level.defaults, comm: 'radio' as const },
      fixed: { ...level.fixed, comm: 'radio' as const },
    };
    const s = createSim(radioLevel, withDefaults(radioLevel, { rival: 'hostile', comm: 'radio', range: 20, scoutRange: 20 }), levelSeed(i));
    const rival = rivalFleet(s)!;
    const guard = s.agents.find((a) => a.fleet === rival.id && a.role === 'guard')!;
    const scout = s.agents.find((a) => a.fleet === rival.id && a.role === 'scout')!;
    const prey = s.agents.find((a) => a.fleet === 0 && a.role === 'hauler')!;
    const d = s.deposits[0];
    d.x = 10;
    d.y = 10;
    d.r = 10;
    s.rock.fill(0);
    s.occ.fill(0);
    s.agents = [guard, scout, prey];
    s.byId = new Map(s.agents.map((a) => [a.id, a]));
    [guard.x, guard.y] = [10, 10];
    [scout.x, scout.y] = [17, 10];
    [prey.x, prey.y] = [23, 10];
    for (const a of s.agents) {
      s.occ[s.grid.idx(a.x, a.y)] = a.id;
      a.mind.knownRock.fill(0);
      for (let y = 0; y < s.grid.h; y++)
        for (let x = 0; x < s.grid.w; x++)
          a.mind.moves[s.grid.idx(x, y)] = s.grid.moveBits(a.mind.knownRock, x, y);
      a.cd = 100_000;
    }
    guard.target = d;
    guard.known.set(d, { has: true, t: 0, first: false, hop: 0 });
    scout.cd = 0;
    step(s);
    expect(scout.mind.intruders.get(prey.id)).toMatchObject({ x: 23, y: 10, hop: 0 });
    const report = guard.mind.intruders.get(prey.id);
    expect(report).toMatchObject({ x: 23, y: 10, hop: 1 });
    expect(Math.hypot(prey.x - guard.x, prey.y - guard.y)).toBeGreaterThan(ROLES.guard.vision);
    guard.cd = 0;
    const before = Math.max(Math.abs(guard.x - report!.x), Math.abs(guard.y - report!.y));
    step(s);
    const after = Math.max(Math.abs(guard.x - report!.x), Math.abs(guard.y - report!.y));
    expect(after).toBeLessThan(before);
  });

  it('a guard decision is unchanged by the position of an unseen, unreported hauler', () => {
    const moveWithoutReport = (x: number, y: number) => {
      const s = createSim(level, withDefaults(level, { rival: 'hostile' }), levelSeed(i));
      const rival = rivalFleet(s)!;
      const guard = s.agents.find((a) => a.fleet === rival.id && a.role === 'guard')!;
      const prey = s.agents.find((a) => a.fleet === 0 && a.role === 'hauler')!;
      const d = s.deposits[0];
      d.x = 10;
      d.y = 10;
      d.r = 10;
      s.rock.fill(0);
      s.occ.fill(0);
      s.agents = [guard, prey];
      s.byId = new Map(s.agents.map((a) => [a.id, a]));
      [guard.x, guard.y] = [10, 10];
      [prey.x, prey.y] = [x, y];
      for (const a of s.agents) {
        s.occ[s.grid.idx(a.x, a.y)] = a.id;
        a.cd = 100_000;
      }
      guard.target = d;
      guard.known.set(d, { has: true, t: 0, first: false, hop: 0 });
      guard.cd = 0;
      step(s);
      expect(guard.mind.intruders.has(prey.id)).toBe(false);
      return [guard.x, guard.y];
    };
    expect(moveWithoutReport(23, 10)).toEqual(moveWithoutReport(10, 23));
  });

  it('ore a guard knocks loose lies where it fell, and none is ever lost', () => {
    const s = run({ rival: 'hostile', contest: 'share' });
    const piles = s.deposits.filter((d) => d.dropped);
    expect(piles.length).toBeGreaterThan(0);
    expect(piles.reduce((n, d) => n + d.amt0, 0)).toBe(s.spilled);
    // Every ore of the map is delivered, still in the ground, lying loose, or being carried.
    const field = s.deposits.filter((d) => !d.dropped).reduce((n, d) => n + d.amt0, 0);
    const left = s.deposits.reduce((n, d) => n + d.amt, 0) + s.agents.reduce((n, a) => n + a.carry, 0);
    expect(s.fleets.reduce((n, f) => n + f.delivered, 0) + left).toBe(field);
    // The report's deposit table leaves the loose ore out.
    expect(s.trace.deposits.filter((d) => d.dropped).length).toBe(piles.length);
  });

  it("rivals lift the drawn fog but not the player's own record, and never join the player's fleet", () => {
    const s = createSim(level, withDefaults(level, { crew: { scout: 0 }, comm: 'silent' }), levelSeed(i));
    const r = rivalFleet(s)!;
    const rb = r.base;
    for (let t = 0; t < 10 * TPS; t++) step(s);
    // No agent of the player's has been near the rival's base this early: the player's fleet has not
    // seen it, but the map shows it, because the rival has.
    const at = s.grid.idx(rb.x, rb.y);
    expect(s.seen[at]).toBe(0);
    expect(player(s).seen[at]).toBe(0);
    expect(r.seen[at]).toBe(1);
    expect(s.shown[at]).toBe(1);
    expect(s.shownCount).toBeGreaterThan(s.seenCount);
    expect(s.deposits.some((d) => d.rivalSeen)).toBe(true);
    expect(s.agents.every((a) => a.fleet === 0 || a.fleet === r.id)).toBe(true);
  });

  it("the rival is the player's equal: no tab, the same crew and rules, no survey, and it learns nothing from the player", () => {
    const s = createSim(level, withDefaults(level, { rival: 'passive' }), levelSeed(i));
    const r = rivalFleet(s)!;
    expect(played(s)).toEqual([player(s)]);
    expect(r.opponent).toBe(true);
    for (const k of ['comm', 'policy', 'curiosity', 'memory', 'prior', 'pick'] as const) expect(r.cfg[k], k).toBe(player(s).cfg[k]);
    expect(r.cfg.comm).toBe('trails');
    expect(r.cfg.crew.scout).toBe(player(s).cfg.crew.scout);
    // The map mirrors across x = 33 (every rock and deposit at x has a twin at 66 - x), bases included.
    expect(r.base.x).toBe(66 - player(s).base.x);
    expect(r.base.y).toBe(player(s).base.y);
    // Nobody knows where the ore is before the run.
    for (const a of s.agents) expect(a.known.size).toBe(0);
    for (let t = 0; t < 60 * TPS; t++) step(s);
    // Each fleet lays its own scent.
    expect(r.ph.reduce((n, v) => n + v, 0)).toBeGreaterThan(0);
  });

  it('a stance changed mid-run fields or recalls the guards', () => {
    const s = createSim(level, withDefaults(level, { rival: 'passive' }), levelSeed(i));
    for (let t = 0; t < 10 * TPS; t++) step(s);
    const guards = () => s.agents.filter((a) => a.role === 'guard').length;
    expect(guards()).toBe(0);
    applyConfig(s, { rival: 'hostile' });
    expect(guards()).toBe(3);
    applyConfig(s, { rival: 'pushy' });
    expect(guards()).toBe(3);
    expect(rivalFleet(s)!.cfg.aggression).toBe('pushy');
    applyConfig(s, { rival: 'passive' });
    expect(guards()).toBe(0);
  });

  it('ends once the field is mined out, and a rival with guards takes the larger share more often than not', () => {
    const share = (s: Sim) => player(s).delivered / s.fleets.reduce((n, f) => n + f.delivered, 0);
    let calm = 0;
    let guarded = 0;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const a = run({ rival: 'passive', contest: 'share' }, seed);
      expect(a.over).toBe('done');
      expect(a.tick).toBeLessThan(a.limit);
      calm += share(a);
      guarded += share(run({ rival: 'hostile', contest: 'share' }, seed));
    }
    expect(guarded).toBeLessThan(calm);
  }, 120_000);

  it('cuts the run where each rich deposit ran out, and says how the share and the guards moved', () => {
    const i = at('contested-ground');
    const s = runToEnd(createSim(LEVELS[i], withDefaults(LEVELS[i]), levelSeed(i)));
    // The three rich deposits on the centre line run out one by one.
    expect(s.trace.richOut.map((r) => r.left)).toEqual([2, 1, 0]);
    const phases = richPhases(s);
    expect(phases.map((p) => p.left)).toEqual([3, 2, 1, 0]);
    // The stretches cover the whole run and every ore brought home.
    expect(phases[0].from).toBe(0);
    expect(phases[phases.length - 1].to).toBe(s.tick);
    s.fleets.forEach((f, k) => expect(phases.reduce((n, p) => n + p.delivered[k], 0)).toBe(f.delivered));
    // Guards whose deposit ran dry move on: by the last rich deposit, more than one holds it.
    expect(phases[0].guards).toBeLessThanOrEqual(3);
    expect(phases[2].guards).toBeGreaterThan(1);
    const text = debrief(s).join(' ');
    const judged = phases.filter((p) => p.left > 0 && p.delivered.reduce((n, v) => n + v, 0) >= 6);
    expect(judged.length).toBeGreaterThan(1);
    const phasesText = judged.map((p, i) => {
      const when = p.left === 3 ? 'While all 3 rich deposits had ore' : `with ${p.left} left`;
      const total = p.delivered.reduce((n, v) => n + v, 0);
      return `${when}, ${i ? '' : 'fleet A took '}${Math.round((p.delivered[0] / total) * 100)}%`;
    });
    expect(text).toContain(`${phasesText.join('; ')} of the ore brought home.`);
    const lastJudged = judged[judged.length - 1];
    expect(text).toContain(`guards held the ${lastJudged.left === 1 ? 'last rich deposit' : `last ${lastJudged.left} rich deposits`}`);
    // No rival: nothing recorded, and nothing to compare.
    const fl = at('two-fleets');
    const one = runToEnd(createSim(LEVELS[fl], withDefaults(LEVELS[fl]), levelSeed(fl)));
    expect(one.trace.richOut).toEqual([]);
    expect(richPhases(one)).toEqual([]);
  }, 60_000);
});

describe('Fleets', () => {
  const i = at('two-fleets');
  const level = LEVELS[i];
  const two = (a: Partial<Config>, b: Partial<Config>, seed = levelSeed(i)) =>
    createSim(level, [withDefaults(level, { ...fleetDefaults(level, 0), ...a }), withDefaults(level, { ...fleetDefaults(level, 1), ...b })], seed);

  it('ends once the field is mined out, with every ore delivered', () => {
    const s = runToEnd(two({}, {}));
    expect(s.over).toBe('done');
    expect(s.tick).toBeLessThan(s.limit);
    expect(s.deposits.every((d) => d.amt <= 0)).toBe(true);
    const total = s.deposits.reduce((n, d) => n + d.amt0, 0);
    expect(s.fleets.reduce((n, f) => n + f.delivered, 0)).toBe(total);
    expect(story(s)[0]).toMatch(/^The field was mined out at \d+:\d\d, with/);
    // Other experiments still run until the storm.
    const sg = at('shifting-ground');
    expect(runToEnd(createSim(LEVELS[sg], withDefaults(LEVELS[sg]), levelSeed(sg))).tick).toBe(LEVELS[sg].time * TPS);
  }, 60_000);

  it('only guards push: a pushy fleet with none shoves nobody', () => {
    const s = runToEnd(two({}, { aggression: 'pushy' }));
    expect(s.agents.some((a) => a.role === 'guard')).toBe(false);
    expect(s.shoves).toBe(0);
    // Fleet B's settings are its own: A stays passive.
    expect(s.fleets[0].cfg.aggression).toBe('passive');
  }, 60_000);

  it("logs every fleet's chatter, each under its own agents' labels", () => {
    const log = allLog(two({ comm: 'trails' }, { comm: 'radio' }));
    expect(log.some((e) => e.fleet === 0 && /walking it home as a trail/.test(e.text) && !e.who.includes('·'))).toBe(true);
    expect(log.some((e) => e.fleet === 1 && /radioed \d+ ore/.test(e.text) && e.who.startsWith('B·'))).toBe(true);
  });

  it('fields each fleet by its own rules, from its own base', () => {
    const s = two({ comm: 'trails' }, { comm: 'radio' });
    const count = (k: number) => s.agents.filter((a) => a.fleet === k).length;
    expect(s.fleets.map((f) => f.cfg.comm)).toEqual(['trails', 'radio']);
    expect(count(0)).toBe(level.budget);
    expect(count(1)).toBe(level.budget - 3); // radio takes 3 slots
    // Each starts at its own base, never two in a cell: the pad first, then the nearest ring with room.
    for (const a of s.agents) {
      const b = s.fleets[a.fleet].base;
      expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)), agentLabel(a)).toBeLessThanOrEqual(3);
    }
    expect(new Set(s.agents.map((a) => s.grid.idx(a.x, a.y))).size).toBe(s.agents.length);
    expect(s.agents.filter((a) => a.fleet === 1).every((a) => agentLabel(a).startsWith('B·'))).toBe(true);
  });

  it('keeps each fleet\'s signals to itself', () => {
    // Fleet A is silent: nothing its agents know of a deposit can have been heard, however much fleet B radios.
    const s = two({ comm: 'silent' }, { comm: 'radio', crew: { scout: 3 } });
    let heard = 0;
    while (!s.over) {
      step(s);
      for (const a of s.agents) if (!a.fleet) for (const rep of a.known.values()) if (!rep.first) heard++;
    }
    expect(heard).toBe(0);
    // And fleet A's agents never follow fleet B's trails.
    const t = runToEnd(two({ comm: 'silent' }, { comm: 'trails', crew: { scout: 3 } }));
    expect(t.fleets[1].ph.some((v) => v > 0) || t.fleets[1].delivered > 0).toBe(true);
    expect(t.fleets[0].ph.every((v) => v === 0)).toBe(true);
  });

  it('changes only the fleet whose rules are set', () => {
    const s = two({}, {});
    applyConfig(s, { comm: 'silent', crew: { scout: 4 } }, 1);
    expect(s.fleets[1].cfg.comm).toBe('silent');
    expect(s.fleets[0].cfg.comm).toBe(fleetDefaults(level, 0).comm);
    expect(s.agents.filter((a) => a.fleet === 1 && a.role === 'scout').length).toBe(4);
    expect(s.agents.filter((a) => a.fleet === 0 && a.role === 'scout').length).toBe(fleetDefaults(level, 0).crew.scout);
  });

  it('replays a run with the other fleets on the rules they started with', () => {
    const s = runToEnd(two({ comm: 'trails' }, { comm: 'silent', crew: { scout: 4 } }));
    const r = replayMine(s);
    expect([r.over, r.delivered, r.tick, r.series]).toEqual([s.over, player(s).delivered, s.tick, s.trace.delivered]);
  });

  it('observes how the ore split, not the road and diggers it does not have', () => {
    const s = runToEnd(two({ comm: 'trails' }, { comm: 'radio' }));
    const tips = debrief(s).join(' ');
    expect(tips).toMatch(/fleet A took \d+% and fleet B took \d+%/);
    expect(tips).not.toMatch(/digger|cave-in|short way/i);
    expect(story(s)[0]).toMatch(/for fleet A and \d+ for fleet B/);
  });

  it("measures a replay by the player's share of all ore", () => {
    const s = runToEnd(two({ comm: 'trails' }, { comm: 'radio' }));
    const r = replayMine(s);
    const total = s.fleets.reduce((n, f) => n + f.delivered, 0);
    expect(total).toBeGreaterThan(0);
    expect(r.share).toBeCloseTo(player(s).delivered / total, 9);
    expect(r.share).toBeGreaterThan(0.1);
    expect(r.share).toBeLessThan(0.9);
  });

  it('is fair: on the same rules, neither base has the better of the map', () => {
    let a = 0;
    let b = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const s = runToEnd(two({ comm: 'radio' }, { comm: 'radio' }, seed));
      a += s.fleets[0].delivered;
      b += s.fleets[1].delivered;
    }
    expect(Math.abs(a - b) / (a + b)).toBeLessThan(0.05);
  }, 60_000);
});

describe('Hidden in Plain Sight', () => {
  const i = at('hidden-in-plain-sight');
  const level = LEVELS[i];
  const sim = (patch: Partial<Config> = {}, seed = levelSeed(i)) => createSim(level, withDefaults(level, { ...level.defaults, ...patch }), seed);

  it('has two shades of ground and coats only where there is camouflage, and only on your haulers', () => {
    for (const l of LEVELS) {
      const s = createSim(l, withDefaults(l), 1);
      expect(!!s.shade, l.id).toBe(!!l.camo);
      for (const a of s.agents) expect(a.coat !== null, `${l.id} ${a.role} ${a.fleet}`).toBe(!!l.camo && a.role === 'hauler' && a.fleet === 0);
    }
    const s = sim();
    expect(s.shade!.some((v) => v === 1)).toBe(true);
    expect(s.shade!.some((v, k) => v === 0 && !s.rock[k])).toBe(true);
  });

  it('deals the share of dark coats the player sets, and deals them again when it changes', () => {
    const s = sim({ dark: 0.5 });
    const coats = () => s.agents.filter((a) => a.coat !== null).map((a) => a.coat);
    expect(coats().filter((c) => c === 1).length).toBe(Math.round(coats().length / 2));
    applyConfig(s, { dark: 1 });
    expect(coats().every((c) => c === 1)).toBe(true);
    applyConfig(s, { dark: 0 });
    expect(coats().every((c) => c === 0)).toBe(true);
  });

  it('no guard sees a hauler that matches the ground, until it has caught one of that coat', () => {
    // All the ground dark and every hauler dark: no guard ever sees one, so none is ever caught.
    const s = createSim({ ...level, camo: { ...level.camo!, image: 0 } }, withDefaults(level, { ...level.defaults, dark: 1 }), levelSeed(i));
    s.shade!.fill(1);
    runToEnd(s);
    expect(s.trace.caught.hidden + s.trace.caught.shown).toBe(0);
    // All pale on dark ground stands out everywhere, and is caught.
    const t = createSim(level, withDefaults(level, { ...level.defaults, dark: 0 }), levelSeed(i));
    t.shade!.fill(1);
    runToEnd(t);
    expect(t.trace.caught.shown).toBeGreaterThan(0);
  });

  it('a colony of one coat is caught while it matches the ground, by guards hunting its coat', () => {
    const s = runToEnd(sim({ dark: 1 }));
    expect(s.trace.caught.hidden).toBeGreaterThan(0);
    expect(s.trace.caught.pale).toBe(0);
  });

  it('counts a guard staying on a hauler as one catch, not one per tick', () => {
    const s = sim();
    let touches = 0;
    const pairs = new Set<string>();
    while (!s.over) {
      const t0 = s.tick;
      step(s);
      for (const [g, last] of Object.entries(s.trace.lastCatch)) {
        if (last.t < t0) continue;
        touches++;
        pairs.add(`${g}:${last.prey}`);
      }
    }
    const caught = s.trace.caught.shown + s.trace.caught.hidden;
    expect(caught).toBe(s.trace.caught.dark + s.trace.caught.pale);
    // Every guard-hauler pair met at least once; most meetings last several ticks.
    expect(caught).toBeGreaterThanOrEqual(pairs.size);
    expect(caught).toBeLessThan(touches / 2);
  });

  it('counts a hauler as slipping past a guard only when its coat hid it', () => {
    // Every hauler pale on ground all dark: each stands out everywhere, so none slips past unseen.
    const s = sim({ dark: 0 });
    s.shade!.fill(1);
    runToEnd(s);
    expect(s.trace.evaded).toBe(0);
    // Every hauler dark on ground all dark, and no search images: every guard that comes near misses it.
    const t = createSim({ ...level, camo: { ...level.camo!, image: 0 } }, withDefaults(level, { ...level.defaults, dark: 1 }), levelSeed(i));
    t.shade!.fill(1);
    runToEnd(t);
    expect(t.trace.evaded).toBeGreaterThan(0);
    expect(t.trace.evadedSeries[t.trace.evadedSeries.length - 1]).toBe(t.trace.evaded);
  });

  it('catches a hauler that matches the ground only with a search image of its coat', () => {
    // With search images off, a guard never sees a matching hauler, so every catch is of one standing out.
    const s = createSim({ ...level, camo: { ...level.camo!, image: 0 } }, withDefaults(level, { ...level.defaults, dark: 0.5 }), levelSeed(i));
    runToEnd(s);
    expect(s.trace.caught.shown).toBeGreaterThan(0);
    expect(s.trace.caught.hidden).toBe(0);
  });

  it('a mix of coats takes a larger share of the field than all dark on the mission\'s own seed', () => {
    const share = (s: Sim) => player(s).delivered / (player(s).delivered + rivalFleet(s)!.delivered);
    expect(share(runToEnd(sim({ dark: 0.5 })))).toBeGreaterThan(share(runToEnd(sim({ dark: 1 }))));
  });

  it('the report says when the rich ore left lay only where most coats stand out, and slipping past fell', () => {
    const s = runToEnd(sim({ dark: 0 }));
    const r = lastOre(s)!;
    const pale = s.trace.deposits.find((d) => d.x === 33 && d.y === 21)!;
    expect(s.shade![s.grid.idx(pale.x, pale.y)]).toBe(0);
    expect(r).toMatchObject({ t: pale.emptied, shade: 0, dried: 1 });
    expect(r.after.evaded).toBeLessThanOrEqual(r.before.evaded / 2);
    expect(story(s).join(' ')).toMatch(/Until the rich deposit on pale sand ran dry at \d+:\d\d, .* lay on dark ground, where pale coats stand out/);
  });

  it('the report says nothing of it with half of each coat, off camouflage, or where the coats changed after', () => {
    const half = runToEnd(sim({ dark: 0.5 }));
    expect(lastOre(half)).toBeNull();
    expect(story(half).join(' ')).not.toMatch(/ran dry at .* stand out/);
    expect(lastOre(play(at('contested-ground')))).toBeNull();
    // All pale only from a moment after the pale deposit ran dry: the fall is not down to the ground alone.
    const t = sim({ dark: 1 });
    const pale = t.trace.deposits.find((d) => d.x === 33 && d.y === 21)!;
    while (!t.over && pale.emptied < 0) step(t);
    expect(t.over).toBeFalsy();
    step(t);
    applyConfig(t, { dark: 0 });
    expect(lastOre(runToEnd(t))).toBeNull();
  });

  it('records the coat each guard was hunting, sample by sample', () => {
    const s = sim({ dark: 0.5 });
    const coats = new Set<0 | 1 | null>();
    while (!s.over) {
      step(s);
      if (s.tick % TRACE_EVERY && !s.over) continue;
      const k = Math.ceil(s.tick / TRACE_EVERY);
      for (const g of s.agents) {
        if (g.role !== 'guard') continue;
        const now = s.trace.hunts.find((h) => h.n === g.n)!.coats[k];
        expect(now).toBe(huntedCoat(s, g));
        coats.add(now);
      }
    }
    expect(s.trace.hunts.length).toBe(5);
    expect(coats).toEqual(new Set([0, 1, null]));
    // Guards learn only from what they catch: with every hauler pale, none ever looks for dark.
    const pale = runToEnd(sim({ dark: 0 }));
    expect(pale.trace.hunts.some((h) => h.coats.includes(0))).toBe(true);
    expect(pale.trace.hunts.some((h) => h.coats.includes(1))).toBe(false);
    expect(runToEnd(createSim(LEVELS[0], withDefaults(LEVELS[0]), 1)).trace.hunts).toEqual([]);
  });

  it('a hauler that matches the ground has its cover blown only near a guard hunting its coat', () => {
    const s = sim({ dark: 1 });
    const g = s.agents.find((a) => a.role === 'guard')!;
    const h = s.agents.find((a) => a.coat === 1)!;
    s.shade!.fill(1);
    [g.x, g.y] = [h.x + 3, h.y];
    expect(hidden(s, h)).toBe(true);
    expect(coverBlown(s, h)).toBe(false);
    g.image = { coat: 1, until: s.tick + 10 };
    expect(coverBlown(s, h)).toBe(true);
    g.image = { coat: 0, until: s.tick + 10 };
    expect(coverBlown(s, h)).toBe(false);
    g.image = { coat: 1, until: s.tick };
    expect(coverBlown(s, h)).toBe(false);
    g.image = { coat: 1, until: s.tick + 10 };
    g.x = h.x + 8;
    expect(coverBlown(s, h)).toBe(false);
    // Standing out, it has no cover to blow.
    g.x = h.x + 3;
    s.shade!.fill(0);
    expect(coverBlown(s, h)).toBe(false);
  });

  it('catches for each hauler, by coat, are given only for a mix that stayed the same', () => {
    const s = runToEnd(sim({ dark: 0.5 }));
    const n = (c: 0 | 1) => s.agents.filter((a) => a.coat === c).length;
    expect(catchesPerHauler(s)).toEqual({ dark: s.trace.caught.dark / n(1), pale: s.trace.caught.pale / n(0) });
    expect(catchesPerHauler(runToEnd(sim({ dark: 0 })))).toBeNull();
    const t = sim({ dark: 0.5 });
    for (let k = 0; k < 100; k++) step(t);
    applyConfig(t, { dark: 0.25 });
    expect(catchesPerHauler(runToEnd(t))).toBeNull();
  });

  it('names each rich deposit as it runs dry, and the ground it was on', () => {
    const s = sim({ dark: 0.5 });
    expect(dryDeposits(s)).toEqual([]);
    runToEnd(s);
    const dry = dryDeposits(s);
    expect(dry.map((d) => d.t)).toEqual(s.trace.richOut.map((r) => r.t));
    expect(new Map(dry.map((d) => [d.place, d.ground]))).toEqual(new Map([['north', 'dark ground'], ['middle', 'pale sand'], ['south', 'dark ground']]));
    expect(dryDeposits(play(at('contested-ground')))).toEqual([]);
  });

  it('offers what-if rows for the share of dark coats', () => {
    const labels = variantsFor(runToEnd(sim())).map((v) => v.label);
    expect(labels).toContain('Every hauler in a dark coat');
    expect(labels).toContain('Every hauler in a pale coat');
    expect(labels).not.toContain('Half the haulers in dark coats');
  });
});

describe('Lure', () => {
  const i = at('lure');
  const level = LEVELS[i];
  const sim = (patch: Partial<Config> = {}, seed = levelSeed(i)) => createSim(level, withDefaults(level, { ...level.defaults, ...patch }), seed);

  it('has forged scent and forgers only where forgers work, and only the rival fields them', () => {
    for (const l of LEVELS) {
      const s = createSim(l, withDefaults(l), 1);
      for (const f of s.fleets) expect(!!f.forged, `${l.id} fleet ${f.id}`).toBe(!!l.lure && !f.opponent);
      expect(s.agents.some((a) => a.role === 'forger'), l.id).toBe(!!l.lure);
      for (const a of s.agents) if (a.role === 'forger') expect(s.fleets[a.fleet].opponent).toBe(true);
    }
  });

  it('at a fork, always the strongest changes where haulers go, and they still bring ore home', () => {
    const likely = runToEnd(sim({ forgers: 0 }));
    const always = runToEnd(sim({ forgers: 0, trailPick: 'always' }));
    expect(player(always).delivered).toBeGreaterThan(0);
    expect(always.agents.map((a) => `${a.x},${a.y}`)).not.toEqual(likely.agents.map((a) => `${a.x},${a.y}`));
    // The default is usually the stronger branch, as ants are usually modelled.
    expect(runToEnd(sim({ forgers: 0, trailPick: 'likely' })).tick).toBe(likely.tick);
  });

  it('a few forgers cost your colony the larger share of a scarce field', () => {
    const share = (s: Sim) => player(s).delivered / (player(s).delivered + rivalFleet(s)!.delivered);
    expect(share(runToEnd(sim({ forgers: 3 })))).toBeLessThan(share(runToEnd(sim({ forgers: 0 }))));
  });

  it("the forgers setting is a setting of the world: forgers take the rival's haulers' places, and yours are untouched", () => {
    for (const forgers of [0, 5, 10]) {
      const s = sim({ forgers });
      const n = (fleet: number, role: string) => s.agents.filter((a) => a.fleet === fleet && a.role === role).length;
      expect(n(1, 'forger')).toBe(forgers);
      expect(n(1, 'scout')).toBe(2);
      expect(n(1, 'hauler')).toBe(level.budget - 2 - forgers);
      expect(n(0, 'hauler')).toBe(level.budget - 2);
      expect(n(0, 'scout')).toBe(2);
      expect(n(0, 'forger')).toBe(0);
    }
  });

  it('forgers lay your scent out to nothing, and your haulers follow it', () => {
    const s = runToEnd(sim());
    expect(player(s).forged!.some((v) => v > 0) || s.trace.misled > 0).toBe(true);
    expect(s.trace.misled).toBeGreaterThan(0);
    expect(s.trace.lureTicks).toBeGreaterThan(0);
    expect(s.trace.onLure.length).toBe(s.trace.delivered.length);
    // The rival still hauls: its forgers are only part of it.
    expect(rivalFleet(s)!.delivered).toBeGreaterThan(0);
  }, 60_000);

  it('a hauler cannot tell forged scent from its own: moved into its own scent, the forgery changes nothing it does', () => {
    const a = sim();
    const b = sim();
    for (let t = 0; t < 600; t++) {
      step(a);
      step(b);
    }
    const f = player(b);
    for (let k = 0; k < f.ph.length; k++) {
      f.ph[k] = Math.min(8, f.ph[k] + f.forged![k]);
      f.forged![k] = 0;
    }
    expect(player(a).forged!.some((v) => v > 0)).toBe(true);
    for (let t = 0; t < 3; t++) {
      step(a);
      step(b);
    }
    const where = (s: Sim) => s.agents.filter((x) => !x.fleet).map((x) => `${x.id}:${x.x},${x.y}`).join(' ');
    expect(where(b)).toBe(where(a));
  });

  it('doubt keeps haulers off trails after a dead end, so fewer are led to nothing', () => {
    const trusting = runToEnd(sim({ doubt: 0 }));
    const doubting = runToEnd(sim({ doubt: 60 }));
    expect(doubting.trace.misled).toBeLessThan(trusting.trace.misled);
    // With no forgers, no doubt is set, and play is exactly as on any trail mission.
    expect(runToEnd(sim({ forgers: 0 })).trace.misled).toBe(0);
  }, 60_000);

  it("offers what-if rows for doubt, trail choice and the number of forgers, and none of Contested Ground's", () => {
    const labels = variantsFor(sim()).map((v) => v.label);
    expect(labels).toContain('Haulers doubt trails for 20 s');
    expect(labels).toContain('No forgers: the rival all scouts and haulers');
    expect(labels.some((l) => /keep clear|alongside|passive|pushy|hostile/i.test(l))).toBe(false);
  });
});

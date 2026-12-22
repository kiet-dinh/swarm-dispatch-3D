import { writeFileSync } from 'node:fs';
import { test } from 'vitest';
import { LEVELS, levelSeed } from '../src/sim/levels';
import { TPS } from '../src/sim/grid';
import { createSim, player, rivalFleet, runToEnd, withDefaults } from '../src/sim/sim';
import type { TrailPick } from '../src/sim/types';
import type { Sim } from '../src/sim/types';

/**
 * Lure (docs/lure.md): two colonies alike but for the rival's forgers share one field. How many of the rival's agents
 * are forgers, against how long the player's haulers doubt trails after one led them to nothing, over 40 seeds
 * (`1000 + k × 7919`) and on the mission's own seed. Run with
 * `STUDY_OUT=lure.out npx vitest run --config studies/vitest.config.ts studies/lure.study.ts`. SEEDS sets the count;
 * FORGERS and DOUBTS (comma lists) the rows and columns.
 */
test('lure', () => {
  const li = LEVELS.findIndex((l) => l.id === 'lure');
  const level = LEVELS[li];
  const N = Number(process.env.SEEDS ?? 40);
  const seeds = Array.from({ length: N }, (_, k) => 1000 + k * 7919);
  const own = levelSeed(li);
  const list = (k: string, d: number[]) => (process.env[k] ? process.env[k]!.split(',').map(Number) : d);
  const DOUBTS = list('DOUBTS', [0, 10, 20, 40]);
  const FORGERS = list('FORGERS', [0, 1, 2, 3, 4, 6, 8]);
  // PICK: which branch the player's haulers take at a fork ('likely', the default: usually the stronger; or 'always': the strongest).
  const trailPick = (process.env.PICK ?? 'likely') as TrailPick;
  const run = (forgers: number, doubt: number, seed: number) => runToEnd(createSim(level, withDefaults(level, { ...level.defaults, forgers, doubt, trailPick }), seed));
  const share = (s: Sim) => player(s).delivered / (player(s).delivered + rivalFleet(s)!.delivered || 1);
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const lines = [
    `Seeds: ${N}, and the mission's own seed (${own}). Run ${level.time} s, budget ${level.budget} each, at a fork ${trailPick}. Lure ${JSON.stringify(level.lure)}.`,
    '',
    'Each cell: your share of all ore home (own seed in brackets); your ore and the rival\'s; hauler-minutes yours lost to false trails.',
    '',
    `| Forgers | ${DOUBTS.map((d) => `Doubt ${d} s`).join(' | ')} | Best doubt |`,
    `|---|${DOUBTS.map(() => '---|').join('')}---|`,
  ];
  for (const forgers of FORGERS) {
    const cells: string[] = [];
    let best = -1;
    let bestShare = -Infinity;
    for (const doubt of DOUBTS) {
      let sh = 0, mine = 0, theirs = 0, lost = 0;
      for (const seed of seeds) {
        const s = run(forgers, doubt, seed);
        sh += share(s);
        mine += player(s).delivered;
        theirs += rivalFleet(s)!.delivered;
        lost += s.trace.lureTicks / TPS / 60;
      }
      const o = share(run(forgers, doubt, own));
      if (sh / N > bestShare) [bestShare, best] = [sh / N, doubt];
      cells.push(`${pct(sh / N)} (${pct(o)}); ${(mine / N).toFixed(0)}–${(theirs / N).toFixed(0)}; ${(lost / N).toFixed(1)} min`);
    }
    lines.push(`| ${forgers} | ${cells.join(' | ')} | ${best} s |`);
  }
  writeFileSync(process.env.STUDY_OUT ?? 'lure.out', lines.join('\n') + '\n');
});

import { writeFileSync } from 'node:fs';
import { test } from 'vitest';
import { LEVELS, levelSeed } from '../src/sim/levels';
import { createSim, player, rivalFleet, runToEnd, withDefaults } from '../src/sim/sim';
import type { Sim } from '../src/sim/types';

/**
 * Hidden in Plain Sight: the share of the player's haulers with dark coats, with the guards' search images as the
 * mission sets them and with none, over 40 seeds (\`1000 + k * 7919\`) and the mission's own seed. See docs/camouflage.md.
 * SEEDS sets the number of seeds; STUDY_OUT the file the table is written to.
 */
test('camouflage', () => {
  const li = LEVELS.findIndex((l) => l.id === 'hidden-in-plain-sight');
  const level = LEVELS[li];
  const N = Number(process.env.SEEDS ?? 40);
  const seeds = Array.from({ length: N }, (_, k) => 1000 + k * 7919);
  const own = levelSeed(li);
  const share = (s: Sim) => player(s).delivered / (player(s).delivered + rivalFleet(s)!.delivered || 1);
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const lines = [
    `Seeds: ${N}, and the mission's own seed (${own}). Run ${level.time} s, budget ${level.budget} each, ${level.fleets![0].defaults!.crew!.guard} rival guards. Camo ${JSON.stringify(level.camo)}.`,
    '',
    'Each cell: your share of all ore home (own seed in brackets); times your haulers slipped past a guard unseen; times they were caught standing out / while matching the ground; ore knocked out of them. Counts are a run on average, one per encounter.',
    '',
    '| Dark coats | Search images (as set) | No search images |',
    '|---|---|---|',
  ];
  for (const dark of [0, 0.25, 0.5, 0.75, 1]) {
    const cells = [level.camo!.image, 0].map((image) => {
      const l = { ...level, camo: { ...level.camo!, image } };
      const run = (seed: number) => runToEnd(createSim(l, withDefaults(l, { ...l.defaults, dark }), seed));
      let sh = 0, ev = 0, shown = 0, hid = 0, lost = 0;
      for (const seed of seeds) {
        const s = run(seed);
        sh += share(s); ev += s.trace.evaded; shown += s.trace.caught.shown; hid += s.trace.caught.hidden; lost += player(s).lost;
      }
      return `${pct(sh / N)} (${pct(share(run(own)))}); ${Math.round(ev / N)}; ${Math.round(shown / N)} / ${Math.round(hid / N)}; ${Math.round(lost / N)} ore`;
    });
    lines.push(`| ${Math.round(dark * 100)}% | ${cells.join(' | ')} |`);
  }
  writeFileSync(process.env.STUDY_OUT ?? 'studies/camouflage.out.md', lines.join('\n') + '\n');
});

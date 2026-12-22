# Swarm Dispatch

A browser game about multiagent systems. You never move a unit: you set the rules an autonomous fleet follows, then watch what the group does with them.

**[Play it in your browser](https://flurginmaster.github.io/swarm-dispatch/)**: nothing to install.

A fleet of scouts and haulers works a fogged grid to bring ore back to base before a storm hits. Each agent only acts on what it has seen or heard: it targets deposits it has a report of, plans routes on its own map, around rock it has seen itself (unseen ground counts as open until it looks; no map is shared by the fleet), and judges crowding from the destinations it can hear on the radio. You choose:

- **Fleet mix:** a fixed budget split between scouts (fast, see 7 cells, carry nothing) and haulers (carry ore, see 2 cells), plus, where a mission offers them, beacons, which come on top of the budget.
- **How they share news:** Silent, Trails (a fading scent; a scout that spots ore walks to it, then lays the trail home from there), or Radio (sightings reach only agents within radio range, costs 3 fleet slots, free on All Hands).
- **Radio range and relay hops:** how far a broadcast carries, and how many times agents may pass on news they only heard. A message is heard only within its sender's range. On Echo Canyon each type has its own radio: haulers short, scouts stronger, beacons strongest.
- **Beacons and spacing:** beacons are set out at random across the map before the run, at least the spacing apart, and never move. They relay everything they hear, without using a hop. See [docs/beacons.md](docs/beacons.md).
- **Trail memory and curiosity:** how long scent lasts, and how often a hauler ignores a lead.
- **Right of way:** for when agents block each other. **Stubborn** agents wait. **Shuffle** agents step aside at once into a free cell just as near their goal that leads on, or failing that to a random one after a short wait, and one that has come no nearer its goal for 1 s gives up on that path and plans another way round the agents it sees ahead. **Priority** lets a loaded hauler get past an empty agent; otherwise the lower rank pulls aside for the higher, and equals take turns stepping aside. Agents are machines: apart from that one pass, two never share a cell.
- **Board at base,** on Common Picture: no board, a board agents read and write only at base, or a live link that reaches agents near base (costs 3 fleet slots).
- **Each fleet's rules,** on missions with several fleets (Two Fleets): the A and B tabs above the settings choose which fleet the controls set, and every control works per fleet. Above the map, **Map shows** switches between what both fleets have seen and what one fleet has.
- **The rival fleet,** on Contested Ground: how hostile it is (passive; pushy, with guards that push your haulers away from the deposits they claim; or hostile, whose guards also knock loads loose), and whether your haulers work alongside it or keep clear of deposits where they have seen its guards. They are the only two settings on that mission.
- **Who digs,** on All Hands: every agent is a worker. Set the threshold its urge to dig must pass, how far apart the workers' own thresholds lie, and how far the urge must fade before a digger goes back to hauling.
- **How the colony grows,** on Boom and Bust: ore home goes into a store that pays for new agents and feeds every agent, and agents wear out. Set the most agents the colony may have, what a birth costs, upkeep, working life, and how fast the deposits grow back and seep back. It is the only thing to set on that mission. See [docs/growth.md](docs/growth.md).
- **How the colony evolves,** on Evolution: how often a newborn differs from its parent, and when the ore near base starts to run short. See [docs/evolution.md](docs/evolution.md).
- **How readily colonies take alarm,** on Co-evolution: how much hurt stirs a colony into breeding guards, how fast the alarm fades, the most guards it may have, and the mutation rate. The rival follows the same settings. See [docs/coevolution.md](docs/coevolution.md).
- **At a fork in the trail,** wherever there are trails: a hauler usually takes the stronger-smelling branch, picking at random with twice the scent twice as likely, as ants are usually modelled (the default); or always takes the strongest.
- **Trust and the forgers,** on Lure: how long a hauler ignores every trail after one led it to nothing, and how many of the rival's agents are forgers rather than haulers (a setting of the world). With trail choice they are the only settings on that mission. See [docs/lure.md](docs/lure.md).
- **Coats,** on Hidden in Plain Sight: the share of your haulers in dark coats, the rest pale. A guard cannot see a hauler that matches the ground under it, unless it has just caught one of that coat. See [docs/camouflage.md](docs/camouflage.md).
- **Diggers, the drop rule, worn paths and cave-ins,** on Shifting Ground: diggers (slow, see 4 cells, carry 4 units) work the biggest pile in sight and take from its thinnest cell. The drop rule sets where a load goes. **Clear out** (the default) takes only rubble where the rock closes in and carries it to open ground, such as the spoil chambers off the canyon, where spoil heaps may pile high. The older rules drop a load a few cells away, never onto or next to a pile bigger than the pile limit: heaped on the biggest pile nearby, spread where rubble is thinnest, or carried off until the rubble around thins out. Diggers can also keep off ground haulers have worn into a path. You also set how often the canyon caves in.

Every run ends with a **run report**: a short account of what happened (when each find was spotted, how long news of it took to reach a hauler, where the haulers' time went); **what the mission teaches**, with its claim tested on your run against the other side of the claim on the same map and dice, and on new dice, and an honest verdict when the run went the other way (see [docs/lessons.md](docs/lessons.md)); ore home over time with the key moments marked, a table of every deposit, and **Same map, one change**, which replays the run from your opening rules with one rule changed at a time. Each replay uses the same map and dice as your run, plus four more runs with new dice to show whether a result was luck. Changing rules before you press Start rebuilds the run from its seed, so the replay of your own rules matches what you watched.

Your settings are remembered per mission, across Try again, mission switches and reloads. **Reset settings** puts a mission back to its own defaults. **Reset map** and **Try again** replay the same map and dice, so a change you make is compared like with like. On the four missions that deal new ones (Free Play and Sandbox, whose maps are random, and Shifting Ground and All Hands, whose ground falls in at random), one more button, beside Reset map, deals afresh: **New map**, **New cave-ins** or **New rockfalls**.

No two agents are identical. Each one's time per step is drawn within ±20% of its role's, and a digger's load within ±20% of 4 units, once when it is made, so some are simply quicker or stronger than others. The inspector shows how a selected agent compares. Runs stay repeatable from their seed. See [docs/variation.md](docs/variation.md).

On the map, an empty hauler turns violet while it heads out on a lead (a trail or a radio call), and goes back to blue once it loads ore or loses the lead. Beacons are pink diamonds with a ring, and dotted lines join beacons close enough to hear each other. A radio ring spreads as far as its sender's radio carries. Diggers are tan squares, with a brown core while they carry rubble. Rubble is brown, and each block is sized by how much rubble the cell holds. Ground haulers have worn into a path shows a little lighter. On Contested Ground, rival haulers are red rings, rival scouts red hollow triangles and guards red shields with a light outline; ore a guard knocked loose lies on the ground as a few orange dots. The **legend** under the map shows every mark the current mission uses.

Trails and radio are signals: they exist to inform. Stigmergy, in this game, is narrower: work changes the environment, and the changed environment steers later work. See [docs/ontology.md](docs/ontology.md).

The Introduction button, left of Mission 1, opens a sheet on the agents, what shapes a swarm, the ways agents affect each other, patterns to watch for, and what each mission teaches. It opens by itself on the first visit.

**Complexity profiles.** Each mission is rated from 1 to 3 on five dimensions (`DIMENSIONS` in `src/sim/levels.ts`):
- the trifecta of **environment**, **agent build** and **purpose**;
- **connectivity**;
- **time**.

Each rating comes with a note on what puts the mission there.

**Complexity rank.** Each mission also has a rank from 1 (Simple) to 5 (Advanced), defined in `COMPLEXITY`. The rank follows the profile, and a test keeps the two in order. Each dimension tops out at 3, so the top missions can tie; rank 5 is for agents that switch role (All Hands) and for fleets with competing goals (Contested Ground, Two Fleets and Co-evolution).

**Patterns to watch for.** This section names recurring System Dynamics patterns and the missions that show them:
- crowding;
- late news;
- herding;
- a tipping point;
- a fix that moves the problem;
- everyone acting at once;
- boom and bust;
- gridlock;
- an arms race.

| Mission | Complexity | Idea it teaches |
| --- | --- | --- |
| First Light | 1 | Division of labor |
| Needle Field | 2 | Persistent signals vs. broadcast: a scent trail left on the ground, or radio |
| The Gap | 2 | Coordination and deadlock |
| Running Dry | 3 | Adapting to change |
| Echo Canyon | 3 | Networks and relays: far finds only reach base if something passes the news on, beacons or agents |
| Shifting Ground | 4 | Stigmergy, as a 12-minute experiment with no quota: nobody communicates, the canyon road keeps caving in, and diggers keep it open only by reacting to rubble, the rock around it and the path haulers wear. Left alone, the canyon fills and the short way closes for good. The report measures how long the road stayed open, whether it was still open at the end, and what that cost |
| Free Play | 3 | Emergence, on a random map, as an experiment with no quota: the run goes on until every unit of ore is home |
| Sandbox | 4 | Emergence at scale, as an experiment with no quota: a large random map with 52 agents, and the run goes on until every unit of ore is home, to show where crowds form |
| All Hands | 5 | Task switching: every agent is a worker that hauls or digs, and switches by its own threshold as its urge to dig builds and fades. Rockfalls close or narrow the only road. Digging is a last resort, and each worker knows only what it has seen, so it finds a blockage by walking up to it; on the radio, workers tell those nearby what they have just seen change. See [docs/task-switching.md](docs/task-switching.md) |
| Common Picture | 4 | Shared situational awareness: a board at base holds one picture for the whole fleet, which agents upload to and read only when linked to it. A human and machine idea, set against radio between peers, on a map where ore runs out and new ore surfaces far out. See [docs/common-picture.md](docs/common-picture.md) |
| Contested Ground | 5 | Competition between swarms, an experiment: two fleets equal in every way mine one field until it is gone, and the rival may field guards. Set how hostile it is (passive, pushy, hostile) and whether your haulers keep clear of its guards; the result is your share of the field. See [docs/rival-fleets.md](docs/rival-fleets.md) |
| Boom and Bust | 4 | Limits to growth, a 25-minute experiment: a colony that lives on its own harvest. Ore home pays for new agents and feeds them; deposits grow back, slowly once stripped bare. A colony that grows as fast as its store allows booms, strips the deposits, crashes, and booms again; one held to the size its ore can feed settles, and brings home more. Run it at 64×, or at Max to skip ahead. See [docs/growth.md](docs/growth.md) |
| Evolution | 4 | Natural selection, a 25-minute experiment: haulers come in four types, from light and quick to heavy and slow, and each newborn takes after a hauler whose ore came home lately. The colony turns heavy while ore near base is plentiful, and light once it runs short. Nobody chooses it. See [docs/evolution.md](docs/evolution.md) |
| Co-evolution | 5 | Arms races, a 25-minute experiment: two colonies alike in every way share three lanes of rich ore, and each breeds guards when its haulers come home hurt. Each colony's guards are the pressure on the other, so the two guard counts rise and fall together. See [docs/coevolution.md](docs/coevolution.md) |
| Lure | 4 | Aggressive mimicry, an experiment: two colonies alike but for one thing share Contested Ground's field, and some of the rival's agents are forgers that lay your own scent out to nothing. Your haulers cannot tell a false trail from a real one. On the map a false trail has a red stripe and a forger is a red hook. Each minute your haulers spend led astray is ore the rival can take from a shared, scarce field, so 3 forgers of 16 cost you the larger share; doubt after a dead end wins it back. See [docs/lure.md](docs/lure.md) |
| Hidden in Plain Sight | 4 | Camouflage, an experiment: a hostile rival's guards hold the field, on dark ground and pale sand. A guard cannot see a hauler whose coat matches the ground, but hunts the coat it last caught, so a colony of one coat is easy prey and a mix keeps the guards guessing. See [docs/camouflage.md](docs/camouflage.md) |
| Two Fleets | 5 | Competing approaches, a preview: two fleets on a mirror-image field, each with rules you set (the A and B tabs above the settings). Each shares news only with its own agents; no quota, each fleet's share of the ore, and the run ends once the field is mined out. See [docs/competing-fleets-plan.md](docs/competing-fleets-plan.md) |

The run report shows how the run moved over time, not just its totals:
- **Ore chart:** your rules replayed on new dice appear as faint lines behind this run's ore line, with the spread they cover.
- **Activity over time:** how many haulers, and diggers, were doing each thing moment by moment.
- **Shifting Ground stock and flows:** the canyon as a stock, rubble falling in against rubble carried out, with the crew's clearing capacity against the rate of collapse.

Maps come in four sizes (44 × 28 up to 132 × 84 cells), set per mission. Scroll or pinch to zoom, drag to pan, click the minimap to jump, and select an agent then press Follow to ride along. Use the **2D | 3D | 3D+** toggle in the top-right controls to switch to an optional animated 3D view (left-drag to pan, right-drag or Shift-drag to orbit and tilt, click an agent to inspect or Follow). **3D** (Tactical 3D) is crisp and light; **3D+** (Diorama 3D) adds miniature mechs, lit terrain and a **Bloom** glow you can switch off; if 3D+ draws slowly, the game turns Bloom off itself. If either 3D view is still slow, it suggests 2D. While you Follow an agent in 3D+, choose **Orbit** to keep your own angle or **Chase** to ride along behind it.

## Run it

Requires Node 22.12 or later.

```sh
npm install
npm run dev        # http://localhost:5173
```

Other scripts:

```sh
npm test           # every test (Vitest); several minutes
npm run test:fast  # the same without the lesson checks over many seeds
npm run build      # type-check and production build into dist/
npm run preview    # serve the production build
npm run preview:image  # redraw the picture shared links show (needs Chrome or Edge)
npm run study:diggers  # balance study for the Shifting Ground experiment (a few minutes)
npm run study:variation  # what changes when agents differ in speed and capacity (several minutes)
npx vitest run --config studies/vitest.config.ts studies/picture.study.ts  # Common Picture: every board link and comm across seeds
npx vitest run --config studies/vitest.config.ts studies/shuffle.study.ts  # every mission on Shuffle right of way (GIVE_UP=0 turns giving up off)
npx vitest run --config studies/vitest.config.ts studies/rivals.study.ts  # Contested Ground: every rival stance against both responses
npx vitest run --config studies/vitest.config.ts studies/growth.study.ts  # a colony that grows and dies: shapes of its run under each rule (SEEDS, TIME, G)
npx vitest run --config studies/vitest.config.ts studies/evolution.study.ts  # Evolution: how the colony's make-up turns, across seeds
npx vitest run --config studies/vitest.config.ts studies/coevolution.study.ts  # Co-evolution: whether the two guard counts race, against a control
npx vitest run --config studies/vitest.config.ts studies/boom.study.ts  # Boom and Bust: each growth setting's shape and ore, and the lesson check over 40 seeds
npx vitest run --config studies/vitest.config.ts studies/lure.study.ts  # Lure: the rival's number of forgers against doubt, share of the field over 40 seeds (PICK=always: haulers always take the strongest branch)
npx vitest run --config studies/vitest.config.ts studies/camouflage.study.ts  # Hidden in Plain Sight: the share of dark coats, with and without search images, over 40 seeds
npm run study:switching  # All Hands: threshold, spread, gap and radio across seeds (GRID=spread,gap,threshold,radio,both,fair)
```

## Shipping changes

Work on a branch, commit, then:

```
npm run ship                  # test and build locally, push, open a PR (or update it), label it automerge
npm run ship -- --watch       # the same, then wait for CI and report
npm run ship -- --no-merge    # open the PR but leave the merge to you
npm run ship -- --skip-checks # skip the local test and build
```

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs every test and `npm run build` on every pull request and every push to main. The slow lesson checks (`*.slow.test.ts`) each get a job of their own, and the `build` check passes only when all the jobs do. When a pull request carries the `automerge` label and `build` passes, CI squash-merges it and deletes the branch. To stop a merge, remove the label before CI finishes. Adding the label by hand starts no run of its own: CI checks for it when its tests finish, so to merge a PR whose run has already finished, push a commit, rerun its latest CI run, or use `npm run ship`. Pull requests from forks never merge this way: the maintainer reviews and merges them by hand.

The game is published at <https://flurginmaster.github.io/swarm-dispatch/> by [.github/workflows/pages.yml](.github/workflows/pages.yml), which builds and deploys `main` after every merge.

## Architecture

```
src/
  sim/            the simulation: pure TypeScript, no DOM, runs in the browser and in Node
    types.ts        every data shape: Sim, Agent, Mind, Deposit, Level, Config, Picture
    grid.ts         map sizes, the Grid class (indexing, legal steps, BFS distance fields), seeded RNG
    roles.ts        agent types as data: vision, capacity, speed, cost, rank
    levels.ts       missions: maps, defaults, quotas, complexity profiles (DIMENSIONS, COMPLEXITY)
    sim.ts          createSim and step: agents, minds, signals, the board, right of way, digging, scoring, debrief
    lessons.ts      what each mission teaches, and the check of a run against the other side of its claim
    report.ts       the run report's story, deposit table and "Same map, one change" variants
    cycles.ts       booms and busts, and guard races, read off a run's population
    jobs.ts         the run report's replays as plain data, for Web Workers
    sim.test.ts     determinism and invariants
    lessons*.slow.test.ts  each mission's lesson over many seeds
  game/           useGame (the React hook that owns the sim loop and settings), storage, formatting
  render/         canvas drawing (drawMap), camera math, cached terrain layer and minimap
  render3d/       lazy-loaded Three.js 3D diorama: terrain/visibility cache, read-only agent mirror, world layers, 2D HUD overlay, billboard labels, hybrid picking, Follow camera & selection overlay
  components/     the UI: mission bar, HUD, map, legend, settings panels, chatter log, Introduction, run report, charts
studies/          slow balance studies, run on demand (not part of npm test)
docs/             the ontology, design notes per mission, balance studies, the lesson evidence table
scripts/ship.mjs  push, open a PR and label it for CI to merge
.github/          CI: tests and build on every PR, merge on the automerge label
```

**One step of the simulation.** `step(s)` advances the run by one tick (10 per second). The world changes first: new deposits surface, scent fades, the canyon caves in, rockfalls land, worn paths fade. Then signals go out: radio repeats, and board syncs on a live link. Then every agent whose cooldown has run out takes a turn, in shuffled order: it looks around and updates its own map, syncs with the board if it stands at base, and acts. An action is a small state machine per role (`actScout`, `actHauler`, `actBeacon`, `actDigger`); a worker on All Hands first decides whether to switch between hauling and digging (`switchTask`). Last, the run is scored and the trace the run report draws from is sampled. Runs are deterministic for a seed: all chance goes through the run's seeded RNG.

**What each agent knows.** Each agent has its own world model (`Agent.mind` and `Agent.known`): what it was told before the run (a survey, where a mission offers one), what it has seen itself, and what reached it by a signal the mission offers: trails, radio (including map snapshots and, on Contested Ground, warnings of rivals), or on Common Picture the board at base. The rival fleet on Contested Ground follows the same rule: its own eyes and its own fleet's scent, and nothing from the player's fleet. Routes are distance fields planned over the agent's own map and replanned when that map changes. Decisions read only the acting agent's map (`mind(s)` throws outside its turn); the fleet-wide `s.seen`, and `s.shown` (everyone's sightings, the rival's included), are only for drawing the fog. Second-hand news counts for less than the agent's own eyes and ages: rubble it only heard of is doubted after 45 s. See [docs/world-models.md](docs/world-models.md).

**Signals and stigmergy.** Trails, radio, beacons and the board are signals: they exist to inform. Stigmergy is only work that changes the environment so that it steers later work: deposits running out (including a rival fleet's mining), diggers moving rubble, the paths haulers wear, and digging that opens the road. Blocking, and guards pushing and knocking loads loose, are neither: physical interference between agents. [docs/ontology.md](docs/ontology.md) classifies every mechanism.

**Fleets.** Every side in a run is a `Fleet` (`Sim.fleets`): its rules, base, score, dice, trails, radio rings, board and the ground it has seen. Most missions have one, the player's (`player(s)`); Two Fleets, Contested Ground and Co-evolution have two (`Level.fleets` adds fleets past the first, each with its own base and defaults). Contested Ground's rival is an `opponent`: a fleet the player does not set, with no tab of its own, the player's equal but for its guards, and whose stance the player picks in its panel. Guards and keeping clear work between any two fleets, by each fleet's own `aggression` and `contest`. Agents follow their own fleet's rules (`cfgOf`), and radio, trails and the board never cross between fleets. The map's fog lifts wherever any fleet has looked (on Contested Ground, the rival too), or, by choice, where one fleet has. Saved settings keep the player's fleet under the same key as always, and the other fleets the player sets under their own; a rival always starts on its own defaults. Each fleet's trails and radio rings are drawn in its own color: fleet B's in its outline color, a rival's in red. A fingerprint test (`src/sim/fingerprint.test.ts`) pins how every mission plays out, so a refactor that should change nothing is shown to change nothing. See [docs/competing-fleets-plan.md](docs/competing-fleets-plan.md).

**From settings to a run.** The panels edit `Settings`; `withDefaults` merges them over the mission's defaults into a `Config`, and `createSim(level, config, seed)` builds the run. Changing rules before Start rebuilds the run from its seed, so the run report can replay the same map and dice with one rule changed (`variantsFor` in report.ts) and check the mission's claim (`judge` in lessons.ts). The report's replays run as jobs (`src/sim/jobs.ts`) on plain data, a `RunBase` of the mission's id, each fleet's opening rules and the seed, so they can run in Web Workers: `src/game/replayPool.ts` runs up to four at once, one fewer than the computer's cores, and falls back to the page, one replay per browser task, where workers are unavailable.

**Rendering.** `useGame` steps the sim on animation frames through `runFrame` (`src/game/frame.ts`): at the chosen speed, or at Max for as long as an 8 ms budget allows, never more than that budget a frame. It re-renders the panels a few times a second. At Max the map redraws about ten times a second, or at once when the player pans, zooms or picks an agent. `MapCanvas` draws through `drawMap`, which caches the terrain layer and redraws it only when `s.terrainV` changes. The 3D views are one lazy-loaded Three.js scene (`src/render3d/map3d.ts`), which reads the sim through its own mirror and never writes to it. **3D** keeps to simple shapes; **3D+** adds mechs, lit terrain, particles and glow on the same renderer, all generated at runtime and for show only. Unseen ground stays hidden in both. The reasons behind the design are in `docs/adr/`.

The tests assert each mission's lesson over many seeds (for example, Stubborn deadlocks in The Gap and Priority wins), so a change that breaks what a mission teaches fails `npm test`. Balance claims are checked over many seeds and on the mission's own seed (`levelSeed`), never on one run.

## References

Each mission's run report lists the research behind its idea, with links (see [docs/lessons.md](docs/lessons.md#the-research-behind-each-lesson)). For the field as a whole:

- Bonabeau, Dorigo & Theraulaz (1999). [Swarm Intelligence: From Natural to Artificial Systems](https://doi.org/10.1093/oso/9780195131581.001.0001). Oxford University Press.
- Camazine, Deneubourg, Franks, Sneyd, Theraulaz & Bonabeau (2001). [Self-Organization in Biological Systems](https://doi.org/10.2307/j.ctvzxx9tx). Princeton University Press.
- Seeley (1995). [The Wisdom of the Hive](https://doi.org/10.4159/9780674043404). Harvard University Press.
- Theraulaz & Bonabeau (1999). [A brief history of stigmergy](https://doi.org/10.1162/106454699568700). *Artificial Life* 5: 97–116.
- Reynolds (1987). [Flocks, herds and schools: a distributed behavioral model](https://doi.org/10.1145/37402.37406). *Computer Graphics* 21(4): 25–34.

## Stack

Vite, React, TypeScript, Three.js (lazy-loaded 3D view) and Vitest. Fonts are self-hosted through Fontsource.

## License

Copyright 2026 Paul A. Avery. Released under the [Apache License 2.0](LICENSE): use it, fork it, change it and build new features on it. If you distribute a copy or a fork, keep the credits in [NOTICE](NOTICE) and say which files you changed.

If you build something with it, a visible link back to [the original](https://github.com/flurginmaster/swarm-dispatch) is appreciated, though the license doesn't require one.

The fonts come from Fontsource under the SIL Open Font License, and the other dependencies keep their own licenses.

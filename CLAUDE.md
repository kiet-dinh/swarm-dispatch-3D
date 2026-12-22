# Swarm Dispatch: working notes

## Terminology: signals versus stigmergy

The game keeps a strict distinction between signaling and stigmergy. Read `docs/ontology.md` before naming any mechanism, variable, UI label, mission concept, debrief line or doc text.

- A modification whose main job is to inform another agent is a **signal**, even when it persists in the environment. Trails (scent) are signals, not stigmergy.
- **Stigmergy** is only work → environmental state → work: the product of one agent's task work becomes the stimulus for another's. In the current game, deposit depletion, diggers moving rubble between piles, and the paths haulers wear (Shifting Ground) are the stigmergic mechanisms, as is digging that opens a way and so ends other workers' reason to dig (All Hands), and digging that uncovers buried ore for haulers to work (missions where the colony grows). In All Hands, radio news of rubble seen or cleared is a signal.
- Shifting Ground is an experiment: no quota, no radio, no scouts, ore known from a survey. Keep anything that informs agents out of it.
- Digger balance: rerun `npm run study:diggers` after changing digger stats, `DIG` tunables or the Shifting Ground map, and update `docs/digger-balance.md`.
- Never describe trails, markers, beacons or radio as stigmergic, even though some literature does.
- Births, deaths, the store and regrowth (`Level.growth`, `Level.ore`) are flows of the world, not signals: no agent reads the store, the population or another agent's age. See `docs/growth.md`; rerun `studies/growth.study.ts` and `studies/boom.study.ts` (Boom and Bust) after changing them.
- Lure's forgers lay a false signal: the player's own scent, out to nothing (aggressive mimicry). A forged trail is a signal, never stigmergy; a forger smelling the player's scent intercepts a signal. Haulers read `ph + forged` and cannot tell them apart; only the map draws the difference. How many of the rival's agents are forgers (taking haulers' places; the rest of the rival hauls) is the player's `forgers`, a setting of the world. See `docs/lure.md`; rerun `studies/lure.study.ts` after changing forgers, doubt or the map.
- Hidden in Plain Sight's coats are camouflage: they send nothing. A coat, a guard seeing against the ground and a guard's search image are all "Neither" (appearance, senses, memory), never signals. No guard learns a coat from another. See `docs/camouflage.md`; rerun `studies/camouflage.study.ts` after changing `Camo`, the guards or the map.
- Fleets compete through deposit depletion (stigmergy, between fleets); guards pushing and knocking loads loose (a fleet's `aggression`) are neither signal nor stigmergy; a guard's scent back to loose ore, and radio warnings of rivals, are signals, heard only by the sender's own fleet. Contested Ground's rival is the worked example. See `docs/rival-fleets.md`.

## What agents know

Read `docs/world-models.md` before changing what any agent senses, remembers or decides on.

- Each agent has its own world model: what it knew before the run (stated openly, such as a survey), what it has seen itself, and what reached it by a signal the mission offers (trails, radio). Starting agents on surveyed missions may know the surveyed deposits; newborns do not inherit that ore survey. No agent may learn from another any other way. Beacons have no senses of their own: they only receive and relay radio messages. That includes the rival fleet on Contested Ground (`rivalFleet(s)`, a fleet the player does not set): its own eyes and its own fleet's signals, and nothing from the player's fleet. Its sightings lift the fog on the drawn map (its own `Fleet.seen`, and `Sim.shown`), which no agent reads, never the player's fleets' record (`Sim.seen`).
- Contested Ground's rival stance is the player's `rival` setting, a setting of the world kept with the player's own; it sets the rival fleet's `aggression`. Rival agents read only their own fleet's `aggression`, never the player's `rival`. The rival is the player's equal: `follow` copies the player's rules and crew into its config before the run and on each change (agents still read only their own fleet's config), and only its guards and its `contest` are its own.
- Agent decisions read only the acting agent's own map (`mind(s)` in `src/sim/sim.ts`) and its own reports (`Agent.known`). The fleet's `s.seen` is for drawing the player's view only.
- Every side in a run is a `Fleet` (`Sim.fleets`; `player(s)` is the player's). An agent follows its own fleet's rules (`cfgOf(s, a)`), rolls its own fleet's dice (`roll(s, a)`), and lays, hears and syncs only its own fleet's trails, radio and board (`fleetOf(s, a)`). Never read `player(s)` inside agent behaviour. See `docs/competing-fleets-plan.md`.
- `src/sim/fingerprint.test.ts` pins how every mission plays out. A refactor must leave it unchanged; a change meant to alter play rewrites it with `FINGERPRINT_WRITE=1` and says so.
- A world model shared by the whole fleet is taught only on its own mission, never as a hidden assumption: Common Picture's board at base (`Sim.picture`), which an agent reads or writes only by syncing with it while linked (at base, or within a live link's reach). It is a signal through a central store. See `docs/common-picture.md`.

## Agents are machines

- Two agents never share a cell: at base, at the ore, or anywhere (`s.occ`, checked by the `never puts two agents in one cell` test). Unlike ants, ore-hauling machines cannot climb over each other.
- The one pass allowed is a teaching exception: under Priority, a loaded hauler gets past an empty agent. Add others only to teach a lesson, sparingly; to break a jam, have an agent step or be pushed aside to a free cell instead.
- New agents, births and beacons go only on free cells (`birthplace`, `setOut`). A planted beacon stands in the open, never in a passage it would block.

## Editing

- On Windows, do not round-trip source files through PowerShell `Get-Content`/`Set-Content`: it misreads UTF-8 and adds byte-order marks. Use the editor tools or Node.
- Mission balance claims should be checked with a sweep over many seeds and on the mission's own seed (`levelSeed`), not one run.

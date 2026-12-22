# What each agent knows: world models, second-hand news, and a shared picture

Status: design note. It sets out a rule for every mission, checks the game against it, and says what would change in the missions, their lessons and the Introduction. **All three steps are built**: see the "what was done" sections at the end. The audit and probe below describe the game before step 1.

## The rule

Every agent has its own world model. It is built from three sources, in this order of weight:

1. **Prior knowledge.** What the agent knows before the run starts: where base is, its own abilities, and on surveyed missions the hard rock and the ore. A mission states its priors openly. Prior knowledge is not a message from another agent.
2. **Its own experience.** What it has seen itself, and when. This is the main way a world model changes, and the source an agent trusts most.
3. **Second-hand news.** What another agent passed on through a signal: a scent trail, a radio report, a beacon's relay. Second-hand news is a snapshot from someone else's past. It can be out of date, it may be weighted below what the agent saw itself, and it ages.

No agent gets instant, global updates from a world model that all agents share without anyone sending anything. Before step 1 the game had two such leaks (below).

Test knowledge boundaries counterfactually: hold an agent's own observations and reports fixed, change something it cannot see or hear, and verify that its decision does not change. Then verify that a permitted sighting or signal can change the decision.

A shared, global picture is a real mechanism in human and machine systems: a central knowledge store that agents write to and read from, through something like an API. It has no good counterpart in biological swarms. It is worth teaching, so it gets a mission of its own (**Common Picture**, below), where it is the variable being studied and not a hidden assumption.

The lessons across the missions follow from how connected the agents are to each other and to their environment. That only holds if connectivity is the only way knowledge moves.

## What agents knew before step 1

| Knowledge | How it is held now | Fits the rule? |
| --- | --- | --- |
| Where the ore is | Per agent (`Agent.known`): seen itself, heard on radio with a time and hop count, or from the survey. Newer reports win. | **Yes.** This is already the model above, for ore. Missing only: own sightings outranking heard ones, and aging. |
| Where others are heading | Heard on the radio within range (`claimsHeard`). | Yes, a signal. |
| Scent, worn paths, rubble, deposit depletion | In the environment, sensed locally. | Yes. |
| **Rock and walls (the route map)** | One map for the fleet (`s.knownRock`, `s.moves`), updated by whatever any agent sees. Every route is planned on it. Shifting Ground and All Hands have per-agent maps (`ownMaps`). | **No.** A hauler that sees 2 cells routes around walls only a scout has seen. |
| **Where the fleet has looked** | One record for the fleet (`s.seen`), used only to draw fog. Scouts and diggers use their own sightings; beacons have no senses and do not reveal fog. | **No.** Agents do not use the fleet's drawn-view record to make decisions. |

## How much the leaks matter now

A probe in a scratch copy: every agent on its own map, starting empty unless the mission was surveyed, and scouts, beacons and diggers judging "already looked at" from their own sightings only. No map is passed on, so this is the floor: knowledge from the agent's own experience and the ore reports it already gets. Each row is the mission's own seed plus 20 more, at the mission's defaults. The claim column runs the run report's lesson check on each pair.

| Mission | Wins (shared → own) | Ore or win time | Lesson check: shown / even / against |
| --- | --- | --- | --- |
| First Light | 0 → 1 of 21 (the defaults are meant to lose) | 25.6 → 25.5 ore | 20/1/0 → 21/0/0 |
| Needle Field | 21 → 19 | win at 95 s both | 18/3/0 → 18/3/0 |
| The Gap | 0 → 0 (Stubborn defaults are meant to jam) | 2.6 → 1.9 ore | 21/0/0 → 21/0/0 |
| **Running Dry** | **6 → 1** | 71.5 → 68.9 ore | 15/5/1 → 19/1/1 |
| **Echo Canyon** | **5 → 0** | **58.0 → 46.1 ore** | 13/3/5 → 17/4/0 |
| Shifting Ground | already own maps | 220 ore, road end 94% | 19/2/0 |
| Free Play | 21 → 21 | win at 88 → 89 s | (no claim) |
| Sandbox | 21 → 21 | win at 182 → 190 s | (no claim) |
| All Hands | already own maps | win at 378 s | 11/9/1 |

What it shows:

- **No lesson breaks.** Every claim holds at least as well, and two get clearer: Running Dry (radio beats trails 19 times in 21, was 15) and Echo Canyon (relays beat none 17 to 0, was 13 to 5). The shared map was quietly doing part of what those missions credit to signals.
- **Echo Canyon is where the shared map mattered most.** Radio says *where* a find is, not *how to get there*. With the shared map a hauler that heard of a find deep in the canyon walked a route the scouts had mapped. On its own map it heads into a winding canyon it has never seen, and ore falls by a fifth.
- **Running Dry gets harder,** because scouts no longer know which ground the others have already searched, and the new deposits surface in far corners.
- **Open maps barely care.** First Light, Needle Field, Free Play and Sandbox move within noise: little rock, so little to know.

## What changes in each mission

**First Light** (Division of labor). Small effect. One thing gets more honest: with silent comm, scouts used to help haulers through the shared map even though they could tell them nothing. (How much, the probe did not measure: it ran only the defaults, which have no scouts.) Now silent scouts are no help at all, which is the point of "try silent, then add scouts and trails". No text change needed; check the idea's claim on the mission's own seed again after the change.

**Needle Field** (Persistent signals vs. broadcast). No change in result or text.

**The Gap** (Coordination and deadlock). This was true when the mission still had the original tunnel. A later change made its wall one cell thick and added sustained local yielding under Shuffle; the current comparison is Priority versus Shuffle, not the old Stubborn-versus-Priority lesson. See [lessons.md](lessons.md) for the latest paired study.

**Running Dry** (Adapting to change). The defaults win 1 time in 21 instead of 6. Either lower the quota or the default needs more scouts. The idea text ("a fleet can only adapt as fast as news of the change reaches it") becomes truer and can stay. Retune with the lesson check over many seeds and on the mission's own seed.

**Echo Canyon** (Networks and relays). The biggest change and the best opportunity. Two options:

- *Give it a survey of the rock* (a stated prior: the canyon was charted), so radio news of where is enough. Smallest change; the lesson stays about relays carrying news.
- *Let radio carry map snapshots* (see "Second-hand maps" below). Then a relay network carries both what was found and how to get there, and the lesson grows: a network passes on knowledge, not just alerts. Trails, which encode a route by their gradient, become a real alternative to radio here.

Recommendation: the second, since it is the mission about networks; keep the survey option for missions where navigation is not the subject. Retune the quota after either.

**Shifting Ground** (Stigmergy). Diggers use their own map and timestamped local memories of rubble and wear when choosing a remote drop spot. Stale terrain maps can still cost ore when haulers keep taking the long way after the road reopens. **Aging** of an agent's own observations of rubble remains an agent-internal rule and keeps the mission communication-free.

**All Hands** (Task switching). Already follows the rule, and its radio already sends cell changes with times, newer winning. It is the template for second-hand maps elsewhere. One open question: should a worker trust what it heard less than what it saw?

**Free Play and Sandbox** (Emergence). Beacons are fixed relays: they do not sense terrain or ore, and their placement does not reveal map fog.

**Lure** (Aggressive mimicry). A forger knows the player's base before the run, as the brief says, and smells the player's scent within its own sight; it plans on its own map. It never reads the player's settings, agents or record. The player's haulers read their own scent and the forged scent added together, and cannot tell them apart: the split into two layers (`Fleet.ph`, `Fleet.forged`) exists only so the map can draw the forgery. A hauler's doubt is its own memory of its own dead end. The count of haulers on or astray from a false trail (`Agent.fooled`, `Trace.onLure`, `Trace.lost`) is the observer's, read by no decision. How many of the rival's agents are forgers is the player's `forgers`, a setting of the world, as `rival` is on Contested Ground. The rest of the rival is the player's equal, as on Contested Ground: its own eyes, its own fleet's scent, and the player's rules copied into its config, but for its forgers and its doubt (none: nobody forges its trails).

**Hidden in Plain Sight** (Camouflage). The rival's guards see the player's haulers only with their own eyes, and a hauler whose coat matches the ground under it not at all, unless the guard is hunting that coat: a search image the guard formed itself, by catching a hauler of that coat in the last 30 s. No guard learns a coat from another, and none reads the player's `dark` setting; the player's haulers do not know their own coats or the ground, and act as on Contested Ground.

## Agents born during a run

On missions where the colony grows (docs/growth.md), an agent born mid-run gets its own map, including surveyed hard rock when the mission provides that prior, and its base. It does not get the starting crew's ore survey. If its fleet's board is enabled, it reads the board's current picture at birth; otherwise it starts without deposit knowledge and learns only what it sees and what reaches it by its fleet's signals. It inherits no knowledge from the agents already working. Where the colony evolves (docs/evolution.md), it inherits its parent's type: how it is built, never what its parent knew. When an agent dies, everything it knew dies with it. No agent reads the store, the colony's size or another agent's age.

Diggers see ore lying under rubble, but only within their own vision (it glints through close up). That is their own eyes, not a map: it adds nothing to what they know of deposits.

For clear-out decisions, a digger uses timestamped memories of rubble and worn ground it has observed itself, not the live state elsewhere on the map. A remembered observation is still local knowledge, not a shared view.

## Second-hand maps

The proposal: scouts, and any agent with radio, pass on what they know of the terrain, not only of the ore.

- **What is passed:** the cells the sender knows, each with when it learned that cell. Not the whole map on every beat: what it has learned since it last spoke, plus what has changed lately (as All Hands does).
- **When:** on the radio, on the existing repeat beat (`RADIO_REPEAT`), to everyone in range; relays and beacons pass it on within the hop limit, as they do ore reports. Trails pass no map: a trail is scent, and the route it leads along is already in its gradient.
- **Silent means silent.** Two silent agents passing each other exchange nothing. If "compare notes when you meet" is worth teaching, it should be its own comm setting (a contact range), so it is visible and costed, not a silent default.
- **Trust:** an agent's own observation of a cell outranks a heard one of the same age. One option is to plan on heard knowledge but replan the moment its own eyes disagree (as now). Another is to weight heard cells as uncertain in routing (a cost between open and blocked). Start with the first; it needs no new numbers.
- **Aging:** knowledge of things that change (rubble, deposits) fades back to "unknown" after a while unless seen again. Hard rock never changes, so knowledge of it never ages. Heard knowledge could age faster than seen knowledge.

The ore reports already work this way except for trust and aging, so second-hand maps reuse the same ideas: a timestamp per item, newer wins, hops limit how far it spreads.

## A new mission: Common Picture

**Concept:** Shared situational awareness.

**The mechanism:** a central store at base (a "board"). An agent uploads what it knows to the board, and downloads the board's picture, only when connected to it. The settings vary the link:
- **At base only:** agents sync when they come home. The picture is global but late: everything on it is as old as the last return.
- **Live link:** agents within range of base, or of a relay, sync continuously. Costs fleet slots, like radio on other missions.
- **No board:** each agent on its own experience and radio news, as elsewhere.

**What it teaches:** a common picture lets every agent act on everything anyone has seen, so on a stable map it beats any peer-to-peer signal. Its weaknesses are what the lesson checks: the picture is only as fresh as the last upload; everyone reading the same picture heads for the same best deposit (the Herding pattern, made worse); and when the link drops, agents fall back to whatever they last downloaded. A good claim to test: "On a map that changes, a board synced only at base is beaten by radio, because its picture is older." The map would need ore that runs out or surfaces, like Running Dry.

**Classification:** a signal, through a central store. Uploading is done to inform; the store is not the task environment, so nothing about it is stigmergic. Say plainly in the brief that this is a human–machine mechanism with no good counterpart in a biological swarm.

**Profile:** environment 3 (ore that changes), agents 2, purpose 2, connectivity 3, time 3. Rank 4 (Layered), or 5 if it is paired with rival fleets later.

## The Introduction

- **Lead paragraph.** "No agent here has a plan or sees the whole map" stays, and becomes literally true. Add a sentence: each agent knows only what it was told before the run, what it has seen, and what others have passed on.
- **New short section, "What an agent knows":** the three sources (prior knowledge, its own experience, second-hand news), and that second-hand news can be late and may count for less than what an agent saw itself. This is the frame every connectivity lesson hangs on, so it belongs before "Connectivity: how agents affect each other".
- **Connectivity, "Signals":** add that a signal carries second-hand knowledge: someone else's past, not the present.
- **Connectivity, a fourth way, "A shared picture":** a central store everyone writes to and reads from. "Found in human and machine systems, not in nature. Only in Common Picture."
- **Complexity, Connectivity level 3:** "Chains of agents, work that steers work, or one picture for all".
- **Patterns, "Late news":** extend to maps: "Agents act on what they last saw or heard: haulers keep heading for ore that is gone, or keep taking the long way round a road that has reopened." Add Shifting Ground and Echo Canyon to where to watch.
- **Mission cards** come from each lesson's `idea`. Only Echo Canyon's needs new words if radio carries maps: "News of a find, and of the way to it, gets home only if agents pass on what they heard."

## Ontology and CLAUDE.md

- Replace the "fleet's shared map" row with "Each agent's own map: Neither (agent knowledge)". Add: "Map reports on the radio: Signal (direct)", "The survey: Neither (prior knowledge)", "The board in Common Picture: Signal, through a central store".
- Add to CLAUDE.md, next to the signals rule: *No agent may learn from another except through a signal the mission offers. An agent's world model comes from stated priors, its own senses, and signals. A shared world model is a mechanism only in Common Picture.*

## Order of work

1. **Own maps everywhere.** Make per-agent maps the rule rather than a flag (start empty unless surveyed); move scouts' search, beacons' frontier and diggers' drops onto the agent's own sightings. Keep the fleet's map only to draw the player's view. Retune Running Dry and Echo Canyon (quota or defaults), checking every lesson over many seeds and on each mission's own seed. Update ontology, Introduction and CLAUDE.md.
2. **Second-hand maps over radio**, with timestamps, hops and own-over-heard trust; aging for things that change. Retune Echo Canyon around it. Done (below).
3. **Common Picture**, as its own mission. Done (below).

Decisions for whoever owns the design:
- Should meeting face to face pass anything with comm set to silent? (Recommended: no; make it a comm setting if wanted.)
- Echo Canyon: a survey, or radio that carries maps? (Recommended: radio maps.)
- Trust: replan on contradiction only, or weight heard cells in routing? (Recommended: replan only, to start.)
- Aging: which knowledge fades, and how fast?

## Step 1: what was done

- **No map is shared by the fleet any more.** The fleet-level route map (`knownRock`, `moves`, the shared route caches, and the beacons' shared frontier) is gone, so no agent code can read it, and the compiler enforces that. Every agent has a `Mind`: its own map, its own record of ground it has seen, and its own routes. Non-beacons start with the hard rock on surveyed missions and blank otherwise; beacons start with no map and only relay what reaches them by radio. `mind(s)` in `src/sim/sim.ts` returns the acting agent's map, and throws if called outside an agent's turn.
- **Scouts** search ground they have not seen themselves; **beacons** start with no map and only relay radio messages; **diggers** choose clear-out drop destinations from the open ground they know of (on surveyed missions, from the survey of the hard rock; elsewhere, ground they have seen themselves) and their timestamped local wear and rubble memories, and drop only on ground they have seen themselves.
- **The fleet keeps one record**, `s.seen`, to lift the fog on the player's map. No agent reads it. The drawn fog is `s.shown`: the player's fleets' sightings and, on Contested Ground, the rival's (the rival fleet's own `Fleet.seen`), also read by no agent.
- **Radio** still carries only what it did before: ore reports and destinations everywhere, and changed rubble cells on All Hands. Maps are not passed on yet (step 2).
- **Echo Canyon** runs 190 s instead of 170 s. With 64 ore in 170 s, one relay hop won only 1 of 40 runs, because haulers that hear of a far find must now find their own way through the canyon. At 190 s, no hops wins 7 of 40 and one hop 21 of 40 (before: 9 and 27 of 40 at 170 s); on the mission's own seed the defaults lose and one hop wins, as before. A survey could not fix it: on this game a survey also gives away the ore.
- **Running Dry** was left as it is. Its defaults (trails) now win 1 run in 40 instead of 8, but radio, the lesson's answer, wins 38 in 40 (was 35), and the lesson check is clearer (37 shown, was 32).
- **Lesson checks**, 40 pairs from the defaults (`studies/missions.study.ts`): First Light 40 shown, 0 against; Needle Field 37, 0; The Gap 40, 0; Running Dry 37, 1; Echo Canyon 30, 3; Shifting Ground 37, 0; All Hands 20, 1 (unchanged). Every mission's own seed comes out as before. See [lessons.md](lessons.md).
- **Docs**: the ontology, CLAUDE.md, the Introduction ("What an agent knows", and the Late news pattern), README, lessons.md, task-switching.md and digger-balance.md now say so. variation.md is marked as predating the change; its study has not been rerun.

## Step 2: what was done

- **Radio carries map snapshots** (`sendMap` in `src/sim/sim.ts`). On its radio beat, once a second, each agent tells those in range what it has learned of the ground since it last spoke; anyone newly in range hears its whole map. Every cell goes with the time the sender learned it, and newer wins, as ore reports always did.
- **Hops.** Each cell records how it reached the agent (`Mind.heard`: 0 by its own eyes, otherwise how many agents it passed through). An agent passes on news it only heard within the relay-hop limit, as with ore reports; planted beacons relay everything without using a hop. With 0 hops, only what the sender saw itself is passed on.
- **Trust.** An agent's own eyes win over news of the same age, and it replans the moment its own eyes disagree with what it heard. Heard cells are not weighted in routing.
- **Scouts** now search ground nobody has told them of either, so on the radio they spread out instead of covering each other's ground.
- **Aging** (`KNOW` and `doubt`). Rubble an agent has had no word of for 90 s (45 s if it only heard of it) is no longer counted on: the cell looks open again until it sees or hears otherwise. Hard rock never changes, so it is never doubted. Deposits were not aged: ore reports already carry their own time and the player's memory setting.
- **Silent means silent.** Nothing passes between silent agents that meet.
- **Echo Canyon** is back at 170 s. With maps on the radio, a hauler that hears of a far find also hears the way there: no hops wins 6 of 40 and one hop 29 of 40 (9 and 27 before step 1), and the own seed still loses at the defaults and wins with one hop. At 190 s no hops won 28 of 40, which left the lesson little to show.
- **Shifting Ground** is still free of signals; aging is each agent's own judgment. Haulers that took the long way come back to look at the canyon now and then, which won back the ore the own maps cost (220 to 231 at the defaults). See [digger-balance.md](digger-balance.md).
- **Lesson checks**, 40 pairs from the defaults: First Light 40 shown, 0 against; Needle Field 36, 1; The Gap 40, 0; Running Dry 35, 0 (radio now wins 33 of 40, was 38); Echo Canyon 28, 3; Shifting Ground 39, 0; All Hands 35, 2. Every mission's own seed comes out as before. See [lessons.md](lessons.md).
- **Rockfalls on All Hands**, done just before step 2, are drawn afresh each run, and the game gives Shifting Ground and All Hands new dice every run. See [task-switching.md](task-switching.md).

Still open: whether heard cells should cost more in routing than seen ones, and whether ore reports should age apart from the memory setting.

## Step 3: what was done

- **Common Picture** is the tenth mission (added last, so the other missions keep their seeds). Rank 4, profile environment 3, agents 2, purpose 2, connectivity 3, time 3, as planned. Full write-up in [common-picture.md](common-picture.md).
- **The board** (`Sim.picture`, `syncBoard`) is a store at base. A linked agent uploads every cell and deposit it knows more recently than the board, then downloads what the board knows more recently than it does. What it downloads counts as heard: its own eyes win, rubble on it is doubted after 45 s, and scouts treat it as ground already covered. No agent reads the board except by syncing, and a test checks that every sync happens at base or within the live link's reach.
- **The link** is a new setting, `board`: none, at base (free), or a live link that reaches 18 cells from base for 3 fleet slots (`Level.board`). Every other mission has `board: 'none'` and no board.
- **Scouts carry finds to the board**, and **haulers with nothing to go on come back to read it** after 30 s.
- **The claim** came out the other way from the guess above. On this map a board read only at base beats radio between peers (30 wins in 40 against 9; lesson check 27 shown, 3 against), because haulers come home so often that the board is seldom far behind, while radio reaches only agents near a find. So the mission opens on radio and teaches that one picture beats peer news. The live link is about even with the free board at base: freshness is not worth 3 slots here.
- **Doubted cells** are now marked (`Mind.heard` 255), so an agent no longer passes on, or uploads, rubble it has stopped trusting as if it were open ground. Every other mission's lesson check came out as before.
- **Docs and game text**: the Introduction gains "A shared picture" under Connectivity and Common Picture under Late news; the connectivity dimension's top level reads "or one picture for all"; ontology, CLAUDE.md, README and lessons.md say so.

Still open from step 3: herding on a shared picture (a board that also carried where haulers are heading), and a map that shows agents acting on a stale picture once they leave the live link's reach.

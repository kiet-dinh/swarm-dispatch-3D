# Hidden in Plain Sight: camouflage

Mission 17. Two colonies mine one field until it is gone. The rival's five guards hold its deposits, push the player's haulers away and knock the load out of any loaded one they catch. The ground is in two shades, dark ground and pale sand, and each of the player's haulers wears a dark coat or a pale one. The player sets one thing: the share of dark coats.

## The biology

Camouflage sends nothing. Where a mimic copies a signal (Lure's forgers, [mimicry-camouflage.md](mimicry-camouflage.md)), a camouflaged animal avoids being seen at all. The plainest kind is background matching: a peppered moth on bark of its own shade is hard to find, and easy on any other. But predators learn. A bird that has just found one kind of cryptic prey forms a *search image* of it and finds more of that kind, overlooking the others. So a common form is found more, and a rare one less: apostatic, or frequency-dependent, selection, which keeps prey varied. Bond and Kamil showed it with blue jays hunting digital moths: the moths that evolved under the jays' eyes stayed more varied than those that did not (Bond & Kamil 2002, *Nature* 415).

## How it works

- **Ground** (`Sim.shade`, `MapBuilder.shade`): each open cell is pale sand (0) or dark ground (1). Null on every other mission. Contested Ground's field, with dark ground around the north and south rich deposits; the middle deposit, the small ones by each base and the routes between are pale.
- **Coats** (`Agent.coat`, `Config.dark`): only the player's haulers wear them. `dress` deals `dark` of them dark, spread evenly through the crew in the order they joined, at the start and whenever the setting changes. A coat informs nobody: it is how the hauler is built.
- **A guard's sight** (`sightOf`, used by `senseRivals` and the guard's chase): a hauler that stands out from the ground under it is seen from the guard's full vision (7 cells). One that matches it is seen from `Camo.near` cells: 0, not at all.
- **Search images** (`Agent.image`, `caughtBy`): a guard that catches a hauler (pushes it, or knocks its load loose) holds an image of its coat for `Camo.image` seconds (30), and sees that coat from full vision on any ground. It is the guard's own memory of its own catch: nothing passes between guards.
- **For the record only**, read by no decision: `Trace.caught` (catches, one per encounter, by whether the hauler matched the ground, and by coat; `Trace.lastCatch` tells a new encounter from the same one going on) and its samples `caughtHidden` and `caughtShown`; `Trace.evaded` (`watchEvasions`: times a hauler came within a guard's sight and the guard missed it, its coat matching the ground; an encounter that begins unseen counts once, `Trace.lastSight` telling a new one from one going on) and its samples `evadedSeries`.
- **On the map**: the two shades of ground; each hauler of the player's as a ring of its coat around its usual dot, drawn faint while it matches the ground, but solid in a dashed red ring (zoomed out, edged in red) while a guard hunting its coat has it in sight, its cover blown (`coverBlown`); a thin red line from a guard to each hauler it sees; a ring in a coat's colour round a guard hunting that coat, which runs down as the guard forgets and fills again at each catch. Zoomed out, a hauler is a square of its coat with its doing at the centre.
- **Charts**: your share of the field, each colony's ore, and your haulers and the guards: how often they slipped past unseen and how often they were caught, on one scale, each line labelled with its count; and what the guards were looking for (`Trace.hunts`), how many hunted pale coats drawn up from the middle and how many dark drawn down. The report also gives catches for each hauler by coat, with a mix of coats that did not change mid-run. A dashed line on each chart marks where a rich deposit ran dry, named by its place (`dryDeposits`).

## The study

`studies/camouflage.study.ts`, 40 seeds (`1000 + k × 7919`) and the mission's own seed (1623), 7 minutes or until the field (234 ore) is mined out, 16 agents a side, 5 rival guards.

| Dark coats | Search images (as set) | No search images |
|---|---|---|
| 0% | 42% (36%); 98; 446 / 89; 52 ore | 51% (50%); 352; 125 / 0; 19 ore |
| 25% | 45% (47%); 180; 303 / 39; 31 ore | 51% (48%); 296; 133 / 0; 16 ore |
| 50% | 47% (49%); 187; 252 / 37; 26 ore | 50% (47%); 264; 132 / 0; 15 ore |
| 75% | 46% (46%); 137; 230 / 89; 32 ore | 50% (53%); 183; 174 / 0; 16 ore |
| 100% | 42% (40%); 25; 242 / 284; 49 ore | 51% (51%); 105; 243 / 0; 23 ore |

Each cell: share of the field (own seed); times a hauler slipped past a guard unseen; catches standing out / while matching; ore knocked loose. Counts are a run on average. A slip is one encounter that began with the guard missing the hauler; a catch is one encounter: a guard that stays on a hauler, pushing it tick after tick, catches it once, and touching it again within 3 s does not count anew.

- With search images, one coat for every hauler is worst: a guard that catches one is hunting them all, and sees them even where they match the ground (284 catches while matching when every coat is dark). Half and half is caught least, 289 times against 535 all pale and 526 all dark. Half and half takes the most of the field, 47% against 42% for either extreme.
- Slipping past follows the share: with search images, haulers slip past guards most often with a mix (187 a run at half and half, 180 at a quarter dark) and least with one coat (98 all pale, 25 all dark), because a guard hunting one coat still misses the other wherever it matches the ground.
- Without search images, the guards are blind to any hauler that matches the ground, catch fewer, and the coats hardly matter: about half the field whatever the mix. The search image is what makes camouflage a gamble, and variety the answer.
- The field is not symmetric in shade: more of it is pale, so a little more dark than pale does not cost much (75% dark: 46%).

**Claim:** a colony with a mix of coats takes a larger share of the field than one all of one coat. Judged against all dark, with a 3-point tolerance on 40 pairs: shown 27, against 1, even 12; on the mission's own seed shown (49% against 40%). Against all pale: shown 30, against 2, even 8. Checked by `lessons.slow.test.ts` from both sides.

## The guards learn, and a rare coat is safer

No guard tells another anything: each learns from its own catches and forgets in 30 s. Together they still make a rare coat the safer one, over 100 seeds a row:

| Dark haulers | Catches for each dark hauler | Catches for each pale hauler | Switches from one coat to the other, a run |
|---|---|---|---|
| none | - | 38.4 | 0 |
| 14% | 12.5 | 33.8 | 13 |
| 29% | 12.7 | 28.9 | 19 |
| 50% | 14.8 | 24.9 | 25 |
| 79% | 22.0 | 19.3 | 21 |
| 86% | 26.1 | 19.0 | 17 |
| all | 36.5 | - | 0 |

With one coat, a guard typically hunts it for 3 to 4 minutes without a break (median 222 s all pale, 171 s all dark), each catch renewing the last. With half and half the median is 23 s.

They also turn together when the field changes. Where the middle deposit, on pale sand, was the first rich one to run dry, the share of the guards' hunting time spent on pale coats, over 120 seeds a row:

| Dark haulers | Runs where it dried first | The minute before | The minute from 15 s after |
|---|---|---|---|
| 15% | 92 | 69% | 99% |
| 25% | 77 | 56% | 98% |
| 50% | 62 | 49% | 92% |
| 75% | 53 | 28% | 70% |

The ore left lies on dark ground, where pale haulers stand out, so each guard's own catches teach it the same coat.

## Why the gap widens

With pale coats, the chart of catches and slips often opens out as the run goes on. Scarcity is behind it, but through where the last ore lies rather than how little is left. Measured over 120 to 200 seeds a setting, every hauler pale unless stated:

- **The ground under the last ore.** The middle rich deposit is on pale sand, the north and south ones on dark ground. The middle one ran dry first in 75% of runs, at 3:16 on average. Before it did, haulers slipped past 28 times a minute and were caught 60 times; after, 2 and 95.
- **It is the ground, not the place.** With one rich deposit that never runs down, the middle one on its pale sand: no catches. The same deposit with the ground there made dark: 102 a minute.
- **Not the number of deposits.** With rich ore only on dark ground that never runs down, catches were about the same with one deposit (106 a minute) as with two (103).
- **The guards learn as well.** With all three rich deposits never running down, slips still fell from 31 a minute in the second minute to 13 in the sixth: each catch renews a guard's search image, and every hauler wears the coat it looks for.
- **A mix mostly escapes it.** Half and half, after the middle deposit ran dry: catches 47 a minute to 42, slips 31 to 25.

The report says so (`lastOre` in report.ts) when the rich deposits on ground matching most of the coats have run dry, others still hold ore, and slips at least halved. It reads each side over at least 30 s, from the last change of coats until the rich ore is gone. Over 100 seeds it shows in 86 runs all pale, 50 a quarter dark, none half and half, 3 three-quarters dark and 6 all dark.

## Tuning history

A first version let a guard see a matching hauler from 2 cells and fielded 3 guards. A guard on its deposit is nearly always within 2 cells of a hauler loading there, so camouflage hardly hid anyone, and the coats moved the share by a point or two. With `near` 0, a matching hauler is hidden from any guard not hunting its coat; with 5 guards the guards matter enough for the mix to show. Without search images the payoff of a coat is linear in the mix, with no middle peak: on a field of two shades, whichever coat matches more of the ground where guards stand would always be best. Rerun the study after changing `Camo`, the guards or the map.

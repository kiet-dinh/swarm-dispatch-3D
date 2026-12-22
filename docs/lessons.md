# What each mission teaches, and how the report checks it

The run report has a section, **What this mission teaches**. It states the mission's idea, then tests one claim against the run. The lessons live in `src/sim/lessons.ts`.

## How the check works

Each claim says one set of rules beats another on one measure. The report takes the rules the run started with and changes the setting or settings named in the comparison, for example the beacon count on Echo Canyon. It runs that on the same map and dice, so any difference comes from those changes. It then runs the pair again on 4 sets of new dice.

A single run is mostly the luck of the seed, so the check can come out three ways:

- **Shown:** the difference goes the way the claim says, by more than the measure's tolerance.
- **Went the other way:** it goes against the claim. The report says so, and says why that can happen.
- **Too close to call:** the difference is within tolerance.

The report never hides a run that went against the lesson.

## The claims, and the evidence for them

Counted with haulers that usually take the stronger branch at a fork (`trailPick: 'likely'`), the default since it replaced always the strongest. The switch moved The Gap's time to 210 s and Needle Field's default curiosity to 0.1, so each mission's own seed still shows its lesson.

Each row is 40 pairs on new dice, starting from the mission's defaults; the last column is the mission's own seed. The tests (`src/sim/lessons*.slow.test.ts`) check every claim on the same 40 pairs, from both sides. A claim must be shown in at least 40% of pairs and more than twice as often as it goes against. These results are the latest rerun of `studies/missions.study.ts`, after Shuffle became the default, The Gap got sustained yielding and a thinner wall, and Echo Canyon began with four beacons; they were last recounted on December 6, after haulers began giving up on a deposit they could not get any nearer to (see Sandbox, below). All Hands is checked on the run itself, with no second run: whether the crew turned to digging after each closure and back to hauling once the road reopened. For it "against" means not shown, and "even" that the road was still shut at the end, or reopened in the last 30 s, so the run could not tell; the test asks that the mission's own seed never go against it. Its old claim, radio against silent, was about communication, and on some dice it went the other way while the crew switched and switched back as taught. See [task-switching.md](task-switching.md) and [world-models.md](world-models.md) for the mission changes, and [rival-fleets.md](rival-fleets.md) for the separate Contested Ground studies. Boom and Bust is checked in 8 pairs from each side by the test suite; its full 40-pair sensitivity study is in [growth.md](growth.md). Evolution, like All Hands, is checked on the run itself, on 40 new seeds and its own: "against" means the colony never turned mostly heavy, or hardly turned back; "even" that the near ore never faded, the run ended too soon after the fade, or the colony turned only partway. See [evolution.md](evolution.md). Co-evolution is checked the same way: "against" means a colony's guards hardly rose and fell, or the two colonies' did not move together; "even" that they moved together, but too little. A control with guards born at a fixed chance comes out 10 shown, 19 against, 11 even. See [coevolution.md](coevolution.md).

| Mission | Claim | Measure (tolerance) | Shown | Against | Even | Own seed |
| --- | --- | --- | --- | --- | --- | --- |
| First Light | Scouts that can tell haulers what they found beat haulers alone | How the run ended (5% of quota) | 39 | 1 | 0 | Shown (lost with 34 of 38 vs won at 1:30) |
| Needle Field | Radio gets news of a find to a hauler sooner than a trail | Time from spotted to a hauler knowing (2 s) | 37 | 0 | 3 | Shown (13 s vs 6 s) |
| The Gap | Priority clears the gap more reliably than Shuffle | Agent time spent waiting (3 points) | 40 | 0 | 0 | Shown (23% vs 1%) |
| Running Dry | Radio gets the fleet onto the new deposits and does better than trails | How the run ended (5% of quota) | 34 | 0 | 6 | Shown (lost with 72 of 76 vs won at 2:07) |
| Echo Canyon | With beacons to relay it, news of the far finds reaches the fleet, and it does better than without | How the run ended (5% of quota) | 38 | 1 | 1 | Shown (won at 2:23 vs lost with 58 of 64) |
| Shifting Ground | By the end of the run, diggers have kept the short way open, where with no diggers it has closed | Share of the last third of the run open (5 points) | 38 | 0 | 2 | Shown (100% vs 0%) |
| All Hands | When a rockfall closes the road, the crew turns to digging, each worker by its own threshold, and goes back to hauling once the road reopens | Observed in the run itself: at least half the crew digging after each closure, and digging down to a quarter of that once the road reopens | 31 | 0 | 9 | Shown (all 18 dug after each fall; most were hauling again 14 s and 13 s after the road reopened) |
| Free Play | Sharing finds works on any map: a fleet that shares what it finds does better than haulers who each search alone | Time to bring all the ore home (10 s) | 39 | 0 | 1 | Shown (all the ore home at 2:43 vs 4:16) |
| Sandbox | At scale, Priority right of way brings all the ore home sooner than Shuffle | Time to bring all the ore home (10 s) | 23 | 1 | 16 | Shown (all the ore home at 5:49 on Shuffle vs 5:27 on Priority) |
| Common Picture | One picture for the whole fleet, even one read only at base, does better than radio news passed between peers | How the run ended (5% of quota) | 35 | 0 | 5 | Shown (lost with 116 of 118 vs won at 2:40) |
| Contested Ground | Between two otherwise equal fleets, the one whose guards knock loads loose takes the larger share of the field | Your share of the field (3 points) | 40 | 0 | 0 | Shown (24% against a hostile rival vs 46% against a passive one) |
| Boom and Bust | A colony held to 40 agents brings home more ore than one that grows as big as its store allows | Ore home (30 ore) | 40 | 0 | 0 | Shown (1406 vs 1653 ore home) |
| Evolution | While the ore near base is plentiful the colony turns heavy, and once it runs short the colony turns light | Observed in the run itself: a mean hauler type of at least 1.8 (of 3) while the near ore lasts, and at least 0.75 lower by the last minute | 39 | 1 | 0 | Shown (mean type 2.6 by 4:04, light haulers ahead from 11:00, 0.1 at the end) |
| Co-evolution | When each colony breeds guards in answer to its hurt haulers, both colonies' guard numbers rise and fall, and in step | Observed in the run itself: each colony's guard share swings 15 points at least twice, and the two correlate above 0.3 within 180 s | 31 | 3 | 6 | Shown (guards peaked at 35% each; 2 and 3 swings; correlation 0.88, the rival 100 s ahead) |
| Lure | When 3 of the rival's 16 agents are forgers, your colony, trusting its trails, takes the smaller share of the field | Share of the field (3 points) | 28 | 0 | 12 | Shown (43% vs 53% of the field) |
| Hidden in Plain Sight | A colony with a mix of coats takes a larger share of the field than one all of one coat | Share of the field (3 points) | 27 | 1 | 12 | Shown (49% vs 40% of the field) |

Boom and Bust runs 25 minutes with up to 150 agents, so the test checks it apart (`src/sim/lessons-growth.slow.test.ts`), on 8 pairs from each side and the mission's own seed, and asks that none go against it. Its row is from `studies/boom.study.ts`, which also comes out 40 shown, 0 against, 0 even from the other side (a colony held to 40 against one that may grow to 150). See [growth.md](growth.md).

Free Play and Sandbox teach emergence on random maps, so their claims are about rules that hold on any map, and each row is 40 new maps. Their rows are from the test's own check, from the defaults, recounted on December 6.

Both are experiments with no quota and no stars: a run goes on until every unit of ore is home, with a 15-minute limit as a backstop, and the claim is measured on how long that took (a run that hits the limit counts as the whole 15 minutes).

- **Finish times.** Over the own seed and 40 new seeds, with a 25-minute limit so that no run was cut short:

  | Mission and rules | All the ore home | Median | Slowest |
  |---|---|---|---|
  | Free Play, defaults (trails, two scouts, Shuffle) | 41 of 41 | 2:00 | 4:49 |
  | Free Play, silent, no scouts | 41 of 41 | 3:00 | 10:15 |
  | Free Play, Priority | 41 of 41 | 2:57 | 5:15 |
  | Free Play, Stubborn | 3 of 41 | | |
  | Sandbox, defaults (Shuffle) | 40 of 41 | 5:41 | 9:02 |
  | Sandbox, Priority | 41 of 41 | 5:24 | 6:33 |

  So 15 minutes leaves room for the slowest runs of every rule set but Stubborn, which jams and never finishes.
- **Free Play** compares the defaults (trails and two scouts) with haulers that search alone, silent and with no scouts. Sharing finds holds on 37 maps of 40, and the other 3 are even: alone, haulers find the ore in the end, just later. A claim against Stubborn right of way would be easy to show, since Stubborn brought all the ore home on only 3 maps of 41, but it jams on almost any map, so it teaches little that The Gap does not.
- **Sandbox** compares Shuffle (the default) with Priority. Priority holds on 23 maps, goes against it on 1, and the other 16 are within 10 s. With all the ore to bring home, the fleet has to work the far deposits through whatever narrows the map has, and that is where jams build up and where the rule that gets two agents past each other is used thousands of times. The one default run that never finished (seed 40595) ended in a Shuffle jam that did not clear; Priority finished it. There about 40 haulers made for the same deposit at the end of a dead-end pass. Now a hauler that has got no nearer its deposit for 30 s, while it knows of ore elsewhere, gives that deposit up for a minute, and the run brings home 274 of 291 ore instead of 190. It still does not finish: once that deposit holds the last of the ore, every hauler goes there, and on Shuffle the loaded ones cannot get back out past the crowd.

## Shifting Ground: why the long view

Shifting Ground's first claim was "diggers keep the short way open for more of the run", over a 4-minute run. It went against the lesson on the mission's own seed (39% open with diggers, 100% without) and in 8 of 61 pairs. The trouble was the time scale: in 4 minutes a canyon with no diggers often has not filled yet, while diggers heaping rubble beside the road can spill it across.

Run for longer, the canyon with no diggers closes for good in every run. The old diggers only slowed that, because the rubble they moved stayed in the canyon. Now diggers can carry rubble out to open ground (the **Clear out** drop rule, the default), the map has two spoil chambers for it, and the run lasts 12 minutes. The claim is judged on the last third of the run: whether the crew kept up, not who was ahead early. See [digger-balance.md](digger-balance.md).

### Haulers caught by the rubble

With no diggers, haulers used to stand still for minutes: on 18 of 21 runs (the own seed and 20 new ones) at least one hauler stood in one cell for 30 s or more, 92 haulers in all, the longest for 522 s of the 720. Three things held them:

- **Picking ore it could not reach.** A hauler ranks deposits by its route home. One cut off from home kept picking a deposit home could reach and it could not, found no route, dropped it, and picked it again the next turn. Now one cut off from home picks only ore it can walk to from where it stands.
- **Sealed in.** A hauler in a pocket the rubble closed on both sides, with no way home, had nothing to do but wait for diggers that never came.
- **Jams in a narrowing canyon.** As the rubble builds up, the way through winds and narrows to one cell. Loaded haulers pile into it, the front ones find it shut, and the ones behind are in the way back.

Now a hauler with no other way climbs over rubble, four times slower than it walks: one sealed in climbs out toward home, and one that has stood in one cell for 20 s with rubble beside it climbs toward where it was going, if the rubble lies that way. It moves no rubble, and nobody plans a route over it, so the road shuts as before: the claim above still held from both sides when it was rechecked (the table above has the latest count), and the own seed is unchanged. Workers on All Hands dig themselves out instead, so they do not climb.

Over the same 21 runs, 7 now have a hauler still for 30 s or more, 15 haulers in all, and the longest stop is 69 s, mostly a crowd queueing while the hauler at its front climbs. With six diggers there were 2 such haulers (41 s at most) before and none after.

## Measures that did not work

For Running Dry and Echo Canyon, the first measure tried was how soon news reached a hauler. It showed nothing:

- **Running Dry:** some hauler hears of a new deposit within about 4 s under trails or radio.
- **Echo Canyon:** a hauler already deep in the canyon often hears a scout directly.

What radio and relay hops change is how many haulers hear, not how soon the first one does. The report does not record that yet, so those two missions are judged on how the run ended. This is a cruder measure, but it holds over many dice.

## The research behind each lesson

Under the lesson, the report lists **In the research**: two to four findings from the research on the mission's idea, each with its sources linked. They live in `src/sim/research.ts`, keyed by mission as the lessons are.

- **Every source was opened before it went in.** That means the abstract, the publisher's page, or the text itself, and each title, year and page range was checked against Crossref. A source that could not be read was left out, however well known it is.
- **Each note says no more than its source does.** Most follow the paper's own abstract. Where the game differs from the research, the note sticks to what the research found and says nothing about the game.
- **The test checks the shape, not the links.** `src/sim/research.test.ts` requires at least two findings for every mission, a source for every finding, an https link for every source, and no source cited under two missions. CI does not reach out to the web, so the links were checked by hand when they went in: every DOI resolved.

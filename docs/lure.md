# Lure: aggressive mimicry

Mission 16. Two colonies, alike but for one thing, mine one field until it is gone: some of the rival's agents are forgers, which lay the player's own scent out to nothing. The player's haulers cannot tell a forged trail from a real one. The player sets how long a hauler doubts trails after one led it to nothing, and how many of the rival's 16 agents are forgers.

## The biology

Aggressive mimicry: a predator copies a signal its prey trusts. *Photuris* fireflies answer the flash code of *Photinus* females and eat the males that come. Like Batesian mimicry, it is frequency dependent: a mimic does well only while it is rare beside the real thing, because receivers keep trusting a signal that is usually honest. Once fakes are common, it pays receivers to doubt. See `docs/mimicry-camouflage.md` for sources.

## How it works

- **Forgers** (`roles.ts`, `actForger` in `sim.ts`) are part of the rival colony: they take haulers' places (vision 7, stride 1, so twice as quick as a scout, capacity 0). The rest of the rival is the player's equal: it follows the player's rules (2 scouts, trails), mines the same field and brings ore home. Its haulers never doubt, since nobody forges their trails. Forged scent may build up to 16 in a cell (`Lure.cap`), twice what real scent holds: louder than any real trail, a supernormal stimulus, as many mimics exaggerate the signal they copy. A forger knows the player's base before the run (stated in the brief) and plans on its own map. Within its own sight it smells the player's scent (an intercepted signal) and, near the player's base (`Lure.near` cells), picks a cell of strong scent it did not branch from last time. From there it lays a false branch outward (each step further from the player's base, the only way haulers follow scent), keeping its heading, off the real scent and away from ore it has seen, `Lure.length` cells long at `Lure.lay` per cell. Then it rests `Lure.rest` seconds and looks for the next.
- **Forged scent** is a layer of its own on the fleet it fools (`Fleet.forged`), null on every other mission and on the rival. It fades with the fleet's own trail memory. Haulers read `ph + forged` and cannot tell them apart; a hauler at a dead end wipes both. Only the map draws the difference: zoomed in, a red diagonal stripe over the trail color; zoomed out (below 16 pixels a cell), a red speck. A forger is drawn as a red fish hook in the fooled fleet's trail color, or zoomed out a red square with a trail-colored center.
- **Doubt** (`Config.doubt`, seconds): a hauler that followed a trail to nothing ignores every trail, real ones too, until `Agent.doubtUntil`. With doubt 0 or unset nothing changes, so other missions play as before.
- **At a fork** (`Config.trailPick`), on every trail mission: a hauler on trails picks among the neighbouring cells with scent that lead away from base at random, each cell's chance in proportion to its scent (`'likely'`, the default: usually the stronger branch, as ant trail-following is usually modelled), or always steps to the strongest (`'always'`). Both read only the hauler's own fleet's scent around it and roll its own fleet's dice.
- **Forgers** (`Config.forgers`): how many of the rival's agents are forgers, a setting of the world kept with the player's own, as `rival` is on Contested Ground. `follow()` writes it into the rival's crew, where forgers take haulers' places. No agent of the player's reads it.
- **For the record only**, read by no decision: `Agent.fooled` (the hauler's last trail step was on forged scent, and it has not had ore in mind since), `Trace.onLure` (haulers on a false trail now), `Trace.lost` and `Trace.lureTicks` (hauler time lost to false trails, on them or astray after, until the hauler next has ore in mind), `Trace.misled` (false trails followed to their end) and `Trace.deadEnds` (any trail followed to nothing).

A hauler a false trail has taken from work (`misled`), on it or astray after its dead end until it next has ore in mind, is drawn with the false trail's red stripe across it and a red outline; zoomed out, a red speck at its center. Only the observer sees it. The field is Contested Ground's, the same from either side, so only the forgers make the colonies differ. The live charts show each colony's ore home over time and, under it, the report's "False trails, over time" chart (`LureChart` in `Dynamics.tsx`) show haulers on a false trail, drawn as the map draws one, and under it the hauler-minutes lost so far.

## The study

`studies/lure.study.ts`, 40 seeds (`1000 + k × 7919`) and the mission's own seed (1522), 10 minutes or until the field (560 ore) is mined out, 16 agents a side. Each cell: the player's share of all ore home (own seed in brackets); the player's ore and the rival's; hauler-minutes the player's haulers lost to false trails.

At a fork, haulers usually take the stronger branch (the default):

| Forgers | Doubt 0 s | Doubt 20 s | Best doubt |
|---|---|---|---|
| 0 | 50% (53%); 279–281; 0.0 min | 49% (49%); 277–283; 0.0 min | 0 s |
| 1 | 46% (48%); 258–302; 32.3 min | 48% (46%); 268–292; 22.1 min | 20 s |
| 2 | 44% (41%); 244–315; 49.1 min | 49% (45%); 276–284; 27.1 min | 20 s |
| 3 | 44% (43%); 242–307; 58.3 min | 51% (52%); 285–275; 29.8 min | 20 s |
| 4 | 43% (35%); 228–301; 68.8 min | 53% (51%); 299–261; 30.5 min | 20 s |
| 6 | 47% (45%); 230–252; 71.5 min | 58% (64%); 323–231; 35.7 min | 20 s |
| 8 | 52% (60%); 214–190; 76.3 min | 65% (61%); 344–183; 35.5 min | 20 s |

At a fork, haulers always take the strongest branch (`PICK=always`):

| Forgers | Doubt 0 s | Doubt 20 s | Best doubt |
|---|---|---|---|
| 0 | 50% (51%); 278–282; 0.0 min | 49% (51%); 272–288; 0.0 min | 0 s |
| 1 | 45% (46%); 254–306; 33.6 min | 49% (47%); 274–286; 19.7 min | 20 s |
| 2 | 43% (41%); 240–320; 51.4 min | 48% (43%); 271–289; 29.9 min | 20 s |
| 3 | 44% (44%); 243–310; 58.2 min | 51% (51%); 283–277; 31.5 min | 20 s |
| 4 | 43% (41%); 228–303; 70.7 min | 52% (51%); 294–266; 33.8 min | 20 s |
| 6 | 46% (55%); 219–252; 74.8 min | 57% (56%); 313–236; 41.1 min | 20 s |
| 8 | 53% (47%); 223–192; 73.6 min | 65% (60%); 333–181; 39.4 min | 20 s |

- With no forgers the colonies are alike, and each takes about half.
- A few forgers cost the player its share. With 3 of the rival's 16 agents forging, trusting haulers lose 58 hauler-minutes to false trails, bring home 242 ore, not 279, and the rival takes the ore they miss: the player's share falls from 50% to 44%. The field must be scarce for this: on a field neither colony can empty, ore one misses the other does not take, and forgers only cost their own colony its haulers.
- More forgers are not better. Each is a hauler the rival does without, and past about 6 of 16 the rival's share falls; at 8 the player takes more than half even while trusting.
- Doubt wins it back: against 3 forgers, 20 s of doubt halves the time lost and lifts the player's share to 51%. Which branch haulers take at a fork hardly matters (44% either way): forged scent builds to twice what a real trail holds, so a false branch draws most haulers that meet it under either rule.

**Claim:** when 3 of the rival's 16 agents are forgers, the player's colony, trusting its trails, takes the smaller share of the field. Judged against the same run with no forgers, with a 3-point tolerance on 40 pairs: shown 28, against 0, even 12; on the mission's own seed shown (43% against 53%). Checked by `lessons.slow.test.ts` from both sides.

## Tuning

The first version had a rival of forgers alone (3 of them, laying 4 per cell, 12–20 cells, resting 6 s): it cost the player about 2 ore in 170, and doubt only lost ore. The forgers now lay the most scent a cell holds (8), 30–45 cells, rest 1 s, and look for trails out to 16 cells from the player's base. The rival then became a whole colony that hauls, with forgers a fraction of it, so the mission shows what forgeries cost one colony against another on a shared field. Later the run became 10 minutes and the field larger, but a field neither colony empties hides the lure's cost: ore the player misses, the rival does not take, so forgers only cost the rival its haulers (a playtest run showed the player ahead with the rival fielding 5). The field is now scarce (rich deposits 170, small 25, 16 agents a side) and the forgers stronger (stride 1, trails of 50 to 70 cells with no rest, sniffing within 8 of the victim's base), so the run lasts most of its 10 minutes and the lure's cost shows as the rival's gain. The claim moved from doubt against trust to the cost of the forgers themselves, with doubt as the counter to try. When haulers came to usually take the stronger branch at a fork, as ants are modelled, the forgers lost some of their pull (a forged branch at full real strength won only about half its forks), and the claim fell to 21 shown, 3 against. Forged scent now builds to 16 (`Lure.cap`), twice a real trail's 8, laid 16 at a time: a supernormal stimulus. Rerun the study after changing forgers, `Lure`, doubt, the fork rule or the map.

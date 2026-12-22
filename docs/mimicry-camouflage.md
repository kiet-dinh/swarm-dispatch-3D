# Mimicry and camouflage: eight candidate missions

Proposals of 15 December 2026, not yet agreed or built. Each idea has two complicated designs, which evolve, and two
simple ones, which turn on a single rule the player sets. Mimicry is about signals: a mimic sends one that belongs to
someone else. Camouflage is about not being seen: it sends nothing. Every design below is classified against
[ontology.md](ontology.md) and keeps to [world-models.md](world-models.md); where a design needs a new row in either,
it says so.

| Mission | Idea | Size | Builds on |
| --- | --- | --- | --- |
| Warning Colours | Batesian mimicry | Complicated | Co-evolution's guards, inherited types |
| Friend or Foe | Egg mimicry arms race, acceptance threshold | Complicated | Inheritance, a new doorkeeper role |
| Lure | Aggressive mimicry (forged trails) | Simple | The eavesdropping plan, trails |
| Crying Wolf | False alarms | Simple | Contested Ground's radio warnings |
| Hidden in Plain Sight | Background matching, search images | Complicated | Inherited types, guards, ground shades |
| Borrowed Dust | Chemical camouflage | Complicated | Guards, inheritance, a coat value |
| Freeze | Masquerade by stillness | Simple | Guards |
| Beaten Track | Predators reading runways | Simple | Shifting Ground's worn paths, guards |

The simple four need no evolution and could sit earlier in the mission list. The complicated four belong after
Evolution and Co-evolution.

## The biology

**Mimicry.**

- **Batesian.** A harmless species copies the warning pattern of a defended one. Predators learn the pattern by
  attacking, so a mimic is safe only while it is rare next to its model: as mimics become common, predators find tasty
  prey under the pattern and attack it more. Field evidence includes *Papilio polytes* across the Ryukyu islands.
- **Müllerian.** Defended species share one pattern, so predators learn it faster and the cost of learning is shared
  (*Heliconius*). A weakly defended member dilutes everyone's protection.
- **Aggressive.** A predator copies a signal its prey trusts. *Photuris* fireflies answer *Photinus* males with
  *Photinus* females' flash code and eat the males that come.
- **False alarms.** Fork-tailed drongos give false alarm calls, including copies of meerkat and babbler alarms, and
  take the food the hosts drop. Hosts stop answering an alarm repeated too often, so drongos switch calls after a
  failed attempt.
- **Egg mimicry and signatures.** Cuckoo eggs mimic their hosts'. Hosts get better at spotting foreign eggs and evolve
  personal signature patterns that are harder to forge.
- **The acceptance threshold.** Reeve's model: where the cues of kin and strangers overlap, a strict check rejects
  kin and a lax one admits strangers, and the best threshold balances the two errors.
- **Chemical mimicry.** *Phengaris* caterpillars produce their host ants' colony scent and are carried into the nest
  as brood.

**Camouflage.**

- **Background matching and disruptive colouring.** Prey that matches its background is harder to see; patches on the
  body's outline hide it better still (Cuthill and colleagues, field tests with wild birds).
- **Masquerade.** Prey is seen but mistaken for something else, such as a caterpillar taken for a twig; it depends on
  what the predator has seen before.
- **Search images.** Predators get better at spotting whichever prey they found lately. That favours rare forms
  (apostatic selection) and keeps several alive (Bond and Kamil, blue jays and virtual moths).
- **Chemical camouflage.** Some ant guests pass as nestmates by picking up colony scent rather than making it. It
  fades away from the colony: in the beetle *Myrmecaphodius* it begins to go after about two weeks.
- **Predators reading traces.** Kestrels see vole scent marks in ultraviolet light and hunt where runways are marked.

## Mimicry, complicated: Warning Colours

**Setup.** Two colonies, as on Co-evolution; the rival's guards knock loads loose. Each hauler inherits two genes:

- **Armed or not.** An armed hauler stings a guard that strikes it, stalling the guard for a while. Arming costs the
  hauler, in slower steps or a smaller load.
- **Banded or plain.** A pattern guards can see.

That gives four kinds: banded and armed (the model), banded and unarmed (the mimic), plain and unarmed (cheap prey), and
plain and armed (defended, but guards cannot know).

**Guards learn from their own strikes.** A sting makes a guard avoid bands, and the avoidance fades; a banded hauler
that gives up ore weakens it. Newborn guards know nothing, and that turnover keeps mimics paying, as in nature.

**What should emerge.** Mimics spread while rare. Once common, guards learn that bands mean nothing, mimics lose loads,
and their share falls back.

**The player sets** the cost of arming, how long a sting stalls a guard, and how fast guards forget.

**Candidate claim.** A mimic is safe only while it is rare: each kind's losses measured against the mimic share. A
Müllerian what-if row: a second defended fleet sharing the band, against one with its own.

**Ontology.** The band exists to inform the predator: a signal, the game's first aimed at another fleet. A mimic's
band is a false signal. Guards learn only from their own strikes. Needs a row in each of ontology.md and
world-models.md.

## Mimicry, complicated: Friend or Foe

**Setup.** Machines carry an identification code, like a friend-or-foe transponder. Each agent inherits a numeric code
from its parent, with mutation.

- **Doorkeepers** at base compare an arriving agent's code with the colony's own. An accepted agent may unload and
  eats from the store; a rejected one is turned away.
- **Parasites**, bred by the rival, bring nothing home; one let in eats from the host's store. Parasites whose codes
  got them fed are born more often, so their codes creep toward the host's.
- **Signatures.** Mutation spreads the host's codes, which makes them harder to copy, but strict doorkeepers then turn
  away the host's own odd-coded haulers.

**The player sets** the doorkeepers' tolerance and the host's code mutation.

**Candidate claims.** A middle tolerance feeds the colony best; or the parasites' codes chase the host's over the run,
as the guard counts race on Co-evolution.

**Ontology.** The code is a signal (identity); a parasite's matching code is a false one. Doorkeepers read only an
arriving agent's code, with their own senses.

## Mimicry, simple: Lure

**Setup.** A rival can lay scent the player's haulers cannot tell from their own, leading them to its guards or to
nothing. It extends the parked eavesdropping plan ([competing-fleets-plan.md](competing-fleets-plan.md), section 2.5)
from reading another fleet's trails to writing them.

**The player sets** whether haulers doubt a trail that has led them wrong before, or the fleet's comm (trails or radio).

**Candidate claim.** A trail anyone can write can be forged: radio, or haulers that doubt failed trails, hold up better.

**Ontology.** A forged trail is a signal, a false one; never stigmergy.

## Mimicry, simple: Crying Wolf

**Setup.** Contested Ground with radio. The rival can transmit on the player's channel and sends fake "guards at this
deposit" warnings about the richest deposits, so the player's haulers keep clear while it mines them.

**The player sets** one thing: how many warnings about a deposit must prove false before a hauler stops believing them
there.

**Candidate claim.** Haulers that learn to doubt bring home more than those that always believe, or never do. A rival
option that changes what its fake warnings say shows why drongos switch calls.

**Ontology.** A forged warning is a signal, a false one, sent on another fleet's channel. Needs a world-models row: a
listener learns from the rival only what the rival chose to say.

## Camouflage, complicated: Hidden in Plain Sight

**Setup.** Ground in two or three shades, such as dark rock lanes and pale open sand. Haulers inherit a coat: dark,
pale or mottled. A guard spots a hauler at full range only when its coat stands out from the cell it stands on; a
matching hauler is seen only up close.

**Search images.** A guard that lately caught one coat spots that coat from further away.

**What should emerge.** Without search images, the colony converges on the background's shade, as the peppered moth's
colour followed its trees. With them, rare coats escape and the colony keeps several.

**The player sets** whether guards form search images, how long one lasts, and mutation.

**Candidate claim.** Guards that learn what to look for keep the colony varied.

**Ontology.** Camouflage sends nothing: "Neither", how the hauler is built plus what guards can see.

## Camouflage, complicated: Borrowed Dust

**Setup.** Each colony's ground has its own mineral dust. An agent's coat drifts toward the dust of the ground it
crosses, and back with a half-life once away from it. Guards knock only haulers whose coat looks foreign beyond their
own threshold.

- Haulers inherit how long to linger on rival ground before working there.
- Guards inherit how strict their threshold is.

**The arms race.** Lingering haulers pass as natives but lose time. Strict guards catch disguised haulers, but strike
their own colony's haulers coming home from the far field.

**The player sets** how fast dust fades, and mutation.

**Ontology.** Dust is a by-product of walking, not laid to inform: "Neither (appearance)". Guards judge by their own
eyes. Dust rather than scent avoids a new signal row.

## Camouflage, simple: Freeze

**Setup.** Guards notice movement first. A hauler that stops still when a guard comes near loses fewer loads but loses
time.

**The player sets** one rule: the distance at which haulers freeze.

**Candidate claim.** Ore home peaks at a middle freezing distance.

**Ontology.** "Neither": an agent's own rule, and what guards can see.

## Camouflage, simple: Beaten Track

**Setup.** Haulers wear paths, as on Shifting Ground. Guards patrol where the ground is most worn and see a hauler on
worn ground from further away.

**The player sets** one slider: how strongly haulers avoid worn ground.

**Candidate claim.** The beaten track is the fastest route but the most watched; ore home peaks at a middle setting.

**Ontology.** The worn path stays stigmergic, as on Shifting Ground. Guards using it is "Neither (agent senses)": a
predator reading a by-product.

## Questions to settle with the user

- Which missions to build, and in what order. The simple four could each be a short PR; the complicated four are each a
  phase of their own, with an engine change and a study.
- Warning Colours and Crying Wolf add the first signals aimed at, or sent on, another fleet's channel. Agree the
  ontology and world-models rows before building either.
- Whether Lure and Crying Wolf are both wanted, since both are forgery by a rival; one could become a what-if row of the
  other.
- Every claim is a candidate until a study over many seeds, and on the mission's own seed, shows it holds.

## Sources

- [Frequency-dependent selection in *Papilio polytes*](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6540699/)
- [Mimicry breaking down when mimic and model are equally common (Finkbeiner et al.)](https://pmc.ncbi.nlm.nih.gov/articles/PMC5904311)
- [Model of mimic abundance and predator attack rates](https://pmc.ncbi.nlm.nih.gov/articles/PMC2565832)
- [Müllerian mimicry and shared predator learning in *Heliconius*](https://pmc.ncbi.nlm.nih.gov/articles/PMC4855388)
- [Lloyd, *Photuris* femmes fatales](https://entnemdept.ufl.edu/Lloyd/Firefly/Lloyd_2018.pdf)
- [Drongo false alarms, 2014 (National Geographic)](https://www.nationalgeographic.com/animals/article/140501-drongo-kalahari-desert-meerkat-mimicry-science); [2010 study](https://pmc.ncbi.nlm.nih.gov/articles/PMC3081750)
- [Cuckoo egg signatures (Cambridge)](https://www.cam.ac.uk/research/news/birds-evolve-signature-patterns-to-distinguish-cuckoo-eggs-from-their-own); [review](https://pmc.ncbi.nlm.nih.gov/articles/PMC3189372)
- [Acceptance thresholds (Behavioral Ecology 2010)](https://link.springer.com/article/10.1007/s00265-010-1094-x); [Scharf et al. 2020](https://app.sib.illinois.edu/suarez/local/suarez/uploads/2024/09/Scharf_etal_2020PhilTransB.pdf)
- [*Phengaris* chemical mimicry of *Myrmica* ants](https://pmc.ncbi.nlm.nih.gov/articles/PMC1690087)
- [Chemical mimicry and camouflage in ant guests](https://pmc.ncbi.nlm.nih.gov/articles/PMC10127367)
- [Cuthill et al. 2005, disruptive colouration](https://www.nature.com/articles/nature03312)
- [Skelhorn et al. 2010, masquerade (University of Glasgow)](https://www.gla.ac.uk/news/archiveofnews/2010/january/headline_139179_en.html)
- [Bond and Kamil 1998, apostatic selection](https://www.nature.com/articles/26961)
- [Viitala et al. 1995, kestrels and vole scent marks](https://www.nature.com/articles/373425a0.pdf)

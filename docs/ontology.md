# Communication and coordination ontology

The simulation distinguishes mechanisms according to the causal role played by environmental modifications.

## Signal-mediated behavior

A modification is a signal when its primary functional role is to alter another agent's behavior by conveying information.

Signals may be direct or environmentally persistent. Persistence, locality, or asynchronous reception does not by itself make a signal stigmergic.

Examples include pheromone trails, deposited markers, alarm chemicals, calls, and other behaviors whose principal function is informational.

## Stigmergic behavior

A behavior is stigmergic when:

1. Agent A performs task-directed work upon the environment.
2. That work changes the state or structure of the shared task environment.
3. Agent B subsequently perceives the resulting environmental state.
4. The changed state alters the probability or character of Agent B's task-directed behavior.
5. Repetition of this process produces coordination or structure at the system level without requiring an explicit representation of the collective plan.

The key distinction is that the product of one agent's work becomes a stimulus affecting subsequent work. Therefore:

- work → environmental state → work is **stigmergic**, whereas
- agent → communicative marker → recipient behavior is classified as **signaling**.

Some scientific literature uses "stigmergy" broadly enough to include marker-based or pheromone-mediated coordination. The simulation deliberately uses the narrower distinction because its educational purpose is to expose different causal mechanisms through which individual behaviors generate emergent system behavior.

When naming behaviors, variables, UI labels, documentation, or explanatory text, preserve this distinction.

## How the current game maps onto it

| Mechanism | Class | Why |
| --- | --- | --- |
| Trails: scent laid by scouts walking a find home, and by loaded haulers | Signal (persistent, environmental) | The scent exists to inform other agents. It is laid during work, but it is not the product of that work. |
| Wiping a dead trail: a hauler that follows scent to where it leads no further clears the scent around it | Signal (persistent, environmental) | Erasing a mark informs later agents just as laying one does: they are no longer led to a spot with nothing there. It is not the product of task work. |
| Radio broadcasts and relay hops | Signal (direct) | Messages whose only role is to inform: ore reports, and map snapshots (what the sender has learned of the ground since it last spoke, and its whole map to anyone newly in range). A listener keeps its own sightings over news of the same age. |
| Beacons | Signal relays | Agents that never move: set out before the run, they have no senses of their own and do no task work. They receive radio messages within the sender's range and pass on everything they hear, without using a hop. Their placement is mission setup, not a choice any agent makes. Beacons do not reveal terrain on the player's map. |
| Destinations heard on the radio (crowding) | Signal (direct) | A hauler hears others say where they are heading. |
| Deposit depletion | **Stigmergic** | Mining is task work that changes the deposit; a hauler that later sees it empty changes course. |
| Diggers moving rubble (Shifting Ground) | **Stigmergic** | Moving rubble is task work: it keeps the way to the ore clear. Every load leaves two marks in the environment, a thinner cell where it was taken and a new or bigger pile where it was dropped. Other diggers respond only to those: each works the biggest pile it can see, takes from its thinnest cell, and will not drop onto a pile past the pile limit. A road cleared or blocked this way changes every hauler's route. |
| Worn paths (Shifting Ground) | **Stigmergic** (a by-product of work) | Haulers wear the ground they walk while hauling; nobody lays the path to inform anyone, which is what separates it from a scent trail. Diggers that keep off worn ground respond to that changed state, so hauling work steers digging work. |
| Digging that opens a way, ending the urge to dig (All Hands) | **Stigmergic** | A worker's urge to dig builds while it finds itself cut off, or held up behind rubble that narrows the way. Digging is task work that clears the blockage, or widens the narrowing; a worker that sees the way open is no longer cut off, its urge fades, and it goes back to hauling. One worker's digging ends the next worker's reason to dig, and nobody is told the job is done. |
| Telling others what changed (All Hands, with radio) | Signal (direct) | A worker that sees rubble come down, or a way clear, tells everyone in range, and repeats it for a while. The report exists only to inform: listeners add it to their own maps. It carries no call to dig; whether to dig still comes only from each listener being cut off, or held up, itself. |
| Being cut off, and each worker's own map (All Hands) | Neither (agent knowledge) | Each worker keeps its own map: the hard rock and the ore from the survey, plus the rubble it has seen itself or heard of on the radio. It judges whether it can still reach ore, or home, on that map alone, so silent, it learns of a blockage only by walking up to it. A cut-off worker walks the way it would go if the rubble were not there, which it knows from the hard rock, until the rubble stops it. Every agent on every mission keeps its own map this way (below). |
| Being held up behind rubble (All Hands) | Neither (agent perception) | A worker that has come no nearer its goal for 3 s, with rubble in sight narrowing the way, feels the urge to dig too, and once turned digs while that urge fades. It reads only its own progress and its own eyes: it cannot tell what held up the agents ahead, and nobody tells it. Held up in a crowd with no rubble in sight, it only waits. |
| Thresholds, their spread and the gap (All Hands) | Neither (agent structure) | Each worker's own rule for when to switch task. Nothing is laid or sent. |
| Rockfalls (All Hands) | Neither (the environment) | Groups of cells that come down across the road at once, closing it or narrowing it; the disturbance the crew responds to. Each run draws its own: the first inside the first minute, more every minute or two. Agents under one scramble clear before it lands. |
| Cave-ins | Neither (the environment) | Rubble falling is not agent work or a message; it is the change the crew has to keep up with. |
| Pile limit | Neither (a rule) | A fixed rule each digger follows about where it may drop. It responds to a pile's size, which is environmental state, but nothing is laid to inform anyone. |
| Blocking and right of way | Neither | Physical interference between agents, not a product of work or a message. |
| A rival fleet mining the same field (Contested Ground) | Stigmergy | One fleet's mining changes how much ore is left, and that steers the other fleet's work: work, environmental state, work, here between fleets. Neither fleet does it to tell the other anything. |
| Guards pushing and knocking loads loose (Contested Ground) | Neither | A pushy or hostile rival's guards claim deposits and push the other fleet's haulers away; a hostile one's guards also knock loads loose. Physical interference between agents, like blocking. A guard does no task work. |
| Ore knocked loose (Contested Ground) | Neither (the environment) | Ore that falls where a guard knocked it lies on the ground for anyone who sees it to pick up. |
| Ore a worker set down to dig (All Hands) | Neither (the environment) | A worker about to dig puts its load down and fetches it later, from its own memory. Another worker that sees it on its way picks it up. Nothing is laid to inform anyone, and it is never radioed. |
| A guard's trail back from a knock (Contested Ground) | Signal (environmental) | On trails, a guard walks back to its deposit laying its own fleet's scent, which leads its haulers to the loose ore. Scent laid to inform, like any trail. |
| A forged trail (Lure) | Signal (false, environmental) | A rival's forger lays the player's own scent where there is no ore, so the player's haulers follow it out to nothing. It exists only to inform, wrongly: aggressive mimicry, a false signal in the victim's own code. It is not the product of any task work, so it is not stigmergy, even though it persists on the ground. Haulers read it added to their own scent and cannot tell the two apart; only the map draws the difference (a red stripe). See [lure.md](lure.md). |
| A forger smelling the player's scent (Lure) | Signal (intercepted) | A forger finds where to branch a false trail by smelling the player's real scent within its own sight: eavesdropping on another fleet's signal (competing-fleets-plan §2.5). It learns nothing else of that fleet. |
| Doubt after a dead end (Lure) | Neither (agent memory) | A hauler that followed a trail to nothing ignores every trail for a while. It is the hauler's own memory of its own dead end; nothing tells it the trail was forged. |
| A hauler's coat (Hidden in Plain Sight) | Neither (appearance) | Dark or pale: how the hauler is built. It is not laid or sent and informs nobody; it only decides, with the ground under it, what a guard can see. |
| A guard seeing a hauler against the ground (Hidden in Plain Sight) | Neither (agent senses) | A guard's own eyes: a hauler that stands out it sees from its full sight, one that matches the ground not at all. |
| A guard's search image (Hidden in Plain Sight) | Neither (agent memory) | A guard that caught a hauler looks for its coat for a while and sees it on any ground. Its own memory of its own catch; no guard tells another. |
| Keeping clear of a rival (Contested Ground) | Neither, or a signal on radio | A hauler steers away from deposits where it has seen rivals or lost a load: its own eyes, nothing sent. On radio, an agent that sees rivals at a deposit warns everyone in range; that warning is a signal, like a radio report of ore. |
| Giving way around a jam (Shuffle) | Neither | An agent blocked on its way steps aside into a free cell just as near its goal, if one leads on. On a head-on jam it locally backs or pulls aside, then holds its retreat for 5–10 s before trying its route again; after 1 s without headway it may also plan a way round agents it sees ahead, on its own map. It reacts only to nearby agents and its own map; nothing is sent, and nothing is left in the ground. |
| Each agent's own map | Neither (agent knowledge) | Every agent plans every route, and judges where it has already looked, on a map of its own: what it knew before the run, plus what it has seen itself, plus what reached it by a signal (map snapshots on the radio, or the board on Common Picture). There is no map shared by the fleet except the board, which an agent reaches only by syncing with it. Scouts therefore search ground they have not seen themselves, and may look where another scout already has; a hauler learns of a wall or a blockage only by seeing it. Diggers never use any map to find rubble: they react only to piles in their own sight. See [world-models.md](world-models.md). |
| The survey (Shifting Ground, All Hands) | Neither (prior knowledge) | The hard rock and the ore, charted before the run. Every agent starts knowing them. It is knowledge from before the run, not a message from another agent, and it never updates. |
| Doubting old rubble | Neither (agent knowledge) | An agent that has had no word of a rubble cell for a while (90 s if it saw it, 45 s if it only heard of it) treats the cell as open again until it sees or hears otherwise. Nothing is sent or laid; it is how an agent weighs its own stale knowledge. |
| The board (Common Picture) | Signal, through a central store | A store at base. An agent linked to it (at base, or within a live link's reach) uploads what it knows, cell by cell and deposit by deposit, newer winning, and downloads what others uploaded. Uploading is done only to inform, and the board is not the task environment, so it is a signal, not stigmergy. It is a human and machine mechanism with no good counterpart in a biological swarm, and it is taught only on its own mission. What an agent reads from it is second-hand: its own eyes win, and rubble on it is doubted as sooner. |
| A scout walking a find to the board (Common Picture) | Signal (carrying it) | A scout that spots ore nobody told it of walks back until it can reach the board, to upload it. The walk is done to inform; it lays nothing. |
| Births, deaths and the store (missions where the colony grows) | Neither (flows of the world) | Ore taken home goes into a store; a birth is paid from it, every agent eats from it, and agents die of age and, when the store is empty, of hunger. No agent reads the store or decides to breed: the colony's size follows from the ore its work brings home. See [growth.md](growth.md). |
| Inheritance (missions where the colony evolves) | Neither (a third channel: parent to offspring) | A newborn is born the type of a hauler whose ore came home lately, drawn by how much each brought, and now and then one type lighter or heavier. The type is how the agent is built (on a hauler, fast and light or slow and heavy, or between), not anything about the map, and it passes only at birth. Nothing is laid or sent during the work, and no agent chooses a parent: a type that brings more ore home is simply born more often. See [evolution.md](evolution.md). |
| Alarm, and the guards it breeds (Co-evolution) | Neither (a flow of the world) | A hauler that a rival guard knocked carries the mark of it home, where it adds to its colony's alarm; alarm fades, and the more there is per hauler, the likelier a newborn is a guard. No agent reads the alarm, sends it or decides to breed, just as none reads the store. The blows themselves are physical interference, like any guard's. See [coevolution.md](coevolution.md). |
| Ore that regrows, seeps back, or surfaces (missions where the colony grows) | Neither (the environment) | A deposit grows back toward its starting size, fastest half full; on some missions ore seeps back even into one mined out; on others new deposits surface now and then. A thin deposit is slower to work. Depletion is still stigmergic (above); regrowth only lets the environment answer it over time. |
| Digging that uncovers buried ore | **Stigmergic** | Ore can lie under rubble, out of anyone's sight. Diggers clear the rubble as task work; once every cell over it is clear, the ore is an ordinary deposit, and haulers that see it go and work it. One agent's digging becomes another's hauling, and nobody is told. |
| Ore glinting through rubble (buried ore) | Neither (agent senses) | A digger close enough to see a rubble cell sees ore under it, and counts that rubble worth working. Only its own eyes, within its own vision; scouts and haulers do not see through rubble, and nothing is sent. |
| What the fleet has seen | Neither (the player's view) | The record of which ground anyone has seen lifts the fog on the player's map. No agent reads it. |

Mission types in the expansion plan should be classified the same way before they are named. For example, "already searched" markers in a Search mission are signals, while rubble moved by diggers on Shifting Ground, which reopens a route for others and leaves piles that steer other diggers, is stigmergic.

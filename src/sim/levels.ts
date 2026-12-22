import { UNREACHED } from './grid';
import type { ComplexityRank, Dimension, Level, MapBuilder } from './types';

/**
 * The five dimensions of a mission's complexity profile. What a swarm does comes from the coupling of
 * its environment, how its agents are built and what they are for; on top of that, it is sensitive to
 * how connected the agents are and to time. Each mission sits at level 1 to 3 on each one.
 */
export const DIMENSIONS: { id: Dimension; name: string; asks: string; levels: [string, string, string] }[] = [
  {
    id: 'environment',
    name: 'Environment',
    asks: 'What the ground allows and forbids.',
    levels: ['Open ground that stays put', 'Bottlenecks, distance or an unknown map', 'Ground or ore that changes during the run'],
  },
  {
    id: 'agents',
    name: 'Agent build',
    asks: 'What each agent can sense, carry and do, and the rules it follows.',
    levels: ['Two roles, simple rules', 'Extra rules or roles to tune', 'Roles that depend on each other, or many at once'],
  },
  {
    id: 'purpose',
    name: 'Purpose',
    asks: 'What the fleet is for, and how success is judged.',
    levels: ['One quota from one source', 'A quota spread over sources that run out or move', 'Goals that pull against each other, with no quota'],
  },
  {
    id: 'connectivity',
    name: 'Connectivity',
    asks: 'How agents affect each other: signals, shared space, work left in the ground, or a shared picture.',
    levels: ['One way, used or not', 'Two ways to compare, with a cost', 'Chains of agents, work that steers work, or one picture for all'],
  },
  {
    id: 'time',
    name: 'Time',
    asks: 'Delays, and effects that take a while to show.',
    levels: ['Effects show within seconds', 'News arrives late, or ore runs out', 'Effects build up over minutes'],
  },
];

/**
 * How complex a mission is, from one idea to many interacting ones. A mission's rank follows its
 * profile on the five DIMENSIONS: missions further along them, taken together, rank higher (a test
 * keeps the two in order). Each dimension tops out at 3, so the top missions can tie on the profile;
 * rank 5 is for agents that switch role as the situation calls for it (All Hands), and for a rival
 * fleet (Contested Ground).
 */
export const COMPLEXITY: Record<ComplexityRank, { name: string; means: string }> = {
  1: { name: 'Simple', means: 'One idea: a rule to turn on or off, and one effect to watch.' },
  2: { name: 'Interacting', means: 'Agents affect each other: compare two ways they share news or share space.' },
  3: { name: 'Changing', means: 'Something moves during the run: the ore, the news, or the map itself is new.' },
  4: { name: 'Layered', means: 'Agents reshape the world they work in, or many rules act at once at scale.' },
  5: { name: 'Advanced', means: 'Agents with competing goals, or agents that change role as the situation changes.' },
};

export const LEVELS: Level[] = [
  {
    id: 'first-light',
    name: 'First Light',
    concept: 'Division of labor',
    complexity: {
      rank: 1,
      profile: {
        environment: { level: 1, note: 'A small open map with a few rocks.' },
        agents: { level: 1, note: 'Scouts find, haulers carry.' },
        purpose: { level: 1, note: '38 ore from one big deposit.' },
        connectivity: { level: 1, note: 'Silent, or scouts lay trails.' },
        time: { level: 1, note: 'A short run; finding the deposit early decides it.' },
      },
    },
    goal: 'Deliver 38 ore before the storm. One big deposit is out there somewhere in the dark.',
    brief: 'Haulers only see 2 cells. Scouts see 7 but carry nothing. Try silent, then add scouts and trails, and compare.',
    quota: 38,
    time: 100,
    budget: 12,
    defaults: { comm: 'silent', crew: { scout: 0 }, curiosity: 0.1, memory: 60, policy: 1, range: 12, hops: 0, spacing: 10, pileLimit: 40, collapse: 0, avoidPaths: true, drop: 'heap', threshold: 40, spread: 0.5, gap: 0.5, board: 'none', rival: 'passive', contest: 'share', prior: 'none', aggression: 'passive', pick: 'spread' },
    build(g) {
      g.setBase(5, 14);
      g.blob(14, 6, 2); g.blob(15, 22, 3); g.blob(24, 18, 2); g.blob(26, 8, 2); g.blob(36, 20, 3); g.blob(38, 6, 2);
      g.dep(31, 13, 3, 45);
    },
  },
  {
    id: 'needle-field',
    name: 'Needle Field',
    concept: 'Persistent signals vs. broadcast',
    complexity: {
      rank: 2,
      profile: {
        environment: { level: 1, note: 'A small open map.' },
        agents: { level: 1, note: 'Scouts and haulers.' },
        purpose: { level: 2, note: 'Six small deposits, each soon empty.' },
        connectivity: { level: 2, note: 'Trails or radio, and radio costs 3 slots.' },
        time: { level: 2, note: 'A trail forms only once a scout walks home, then fades.' },
      },
    },
    goal: 'Deliver 42 ore from six small, scattered deposits.',
    brief: 'Trails are free but need scouts to walk each find home. Radio is instant but costs 3 of your budget. Decide which is worth it.',
    quota: 42,
    time: 100,
    budget: 14,
    // Curiosity 0.1: with haulers that usually take the stronger branch, 0.15 left the mission's own seed even.
    defaults: { comm: 'trails', crew: { scout: 2 }, curiosity: 0.1, memory: 60, policy: 1, range: 12, hops: 0, spacing: 10, pileLimit: 40, collapse: 0, avoidPaths: true, drop: 'heap', threshold: 40, spread: 0.5, gap: 0.5, board: 'none', rival: 'passive', contest: 'share', prior: 'none', aggression: 'passive', pick: 'spread' },
    build(g) {
      g.setBase(4, 14);
      g.blob(12, 8, 3); g.blob(14, 20, 3); g.blob(24, 10, 2); g.blob(28, 20, 3); g.blob(34, 12, 2); g.blob(20, 14, 2);
      g.dep(22, 4, 1, 8); g.dep(38, 5, 1, 8); g.dep(30, 15, 1, 8); g.dep(40, 23, 1, 8); g.dep(17, 24, 1, 8); g.dep(10, 26, 1, 8);
    },
  },
  {
    id: 'the-gap',
    name: 'The Gap',
    concept: 'Coordination and deadlock',
    complexity: {
      rank: 2,
      profile: {
        environment: { level: 2, note: 'A one-cell gap through a one-cell-thick wall.' },
        agents: { level: 1, note: 'Scouts and haulers.' },
        purpose: { level: 1, note: '40 ore, all past the tunnel.' },
        connectivity: { level: 2, note: 'Shared space: who gives way when two meet.' },
        time: { level: 1, note: 'A jam shows the moment two agents meet.' },
      },
    },
    goal: 'Deliver 40 ore. Everything valuable is on the far side of a narrow gap in the rock.',
    brief: 'Two agents meeting head-on at the gap both want the same cell. Shuffle makes a held agent yield for a while; Priority gives loaded haulers precedence over empty agents.',
    quota: 40,
    // 210 s: with haulers that usually take the stronger branch, Shuffle needs longer to bring 40 ore through the gap
    // (the mission's own seed at 206 s); Priority still finishes in about 110.
    time: 210,
    budget: 14,
    defaults: { comm: 'trails', crew: { scout: 2 }, curiosity: 0.1, memory: 60, policy: 1, range: 12, hops: 0, spacing: 10, pileLimit: 40, collapse: 0, avoidPaths: true, drop: 'heap', threshold: 40, spread: 0.5, gap: 0.5, board: 'none', rival: 'passive', contest: 'share', prior: 'none', aggression: 'passive', pick: 'spread' },
    build(g) {
      g.setBase(5, 14);
      g.rect(23, 0, 23, 27); g.carve(23, 14, 23, 14);
      g.blob(12, 6, 2); g.blob(12, 22, 2); g.blob(30, 10, 2); g.blob(30, 20, 2);
      g.dep(27, 14, 2, 14); g.dep(34, 6, 3, 25); g.dep(37, 14, 3, 25); g.dep(33, 23, 3, 25);
    },
  },
  {
    id: 'running-dry',
    name: 'Running Dry',
    concept: 'Adapting to change',
    complexity: {
      rank: 3,
      profile: {
        environment: { level: 3, note: 'Ore runs out, and new ore surfaces unannounced.' },
        agents: { level: 1, note: 'Scouts and haulers.' },
        purpose: { level: 2, note: '76 ore, more than the nearby deposits hold.' },
        connectivity: { level: 2, note: 'Trails or radio, racing to report new finds.' },
        time: { level: 2, note: 'News has to keep up with the change.' },
      },
    },
    goal: 'Deliver 76 ore. Nearby deposits are small and will run out.',
    brief: 'Two new deposits surface later, far apart, and nobody tells the fleet. A trail only forms once a scout walks a find home. How fast does news of a new find need to travel?',
    quota: 76,
    time: 130,
    budget: 16,
    defaults: { comm: 'trails', crew: { scout: 3 }, curiosity: 0.1, memory: 60, policy: 1, range: 12, hops: 0, spacing: 10, pileLimit: 40, collapse: 0, avoidPaths: true, drop: 'heap', threshold: 40, spread: 0.5, gap: 0.5, board: 'none', rival: 'passive', contest: 'share', prior: 'none', aggression: 'passive', pick: 'spread' },
    events: [
      { t: 500, x: 6, y: 4, r: 2, amt: 26 },
      { t: 850, x: 40, y: 24, r: 2, amt: 26 },
    ],
    build(g) {
      g.setBase(22, 14);
      g.blob(12, 10, 2); g.blob(32, 10, 2); g.blob(12, 19, 2); g.blob(32, 19, 2); g.blob(22, 7, 2); g.blob(22, 21, 2);
      g.dep(34, 14, 2, 12); g.dep(10, 14, 2, 12); g.dep(22, 25, 2, 12);
    },
  },
  {
    id: 'echo-canyon',
    name: 'Echo Canyon',
    concept: 'Networks and relays',
    // 2: four beacons set out at the start, and a radio for each type.
    revision: 2,
    complexity: {
      rank: 3,
      profile: {
        environment: { level: 2, note: 'A winding canyon, far past radio range of base.' },
        agents: { level: 2, note: 'Haulers, scouts with stronger radios, and beacons that relay.' },
        purpose: { level: 1, note: '64 ore, mostly in the far chambers.' },
        connectivity: { level: 3, note: "Each radio carries as far as its sender's power, relayed by beacons or by agents." },
        time: { level: 2, note: 'News waits until someone in range passes it on.' },
      },
    },
    goal: 'Deliver 64 ore. The rich deposits lie deep in a winding canyon, far beyond radio range of base.',
    brief: "A radio carries only as far as its sender's power: a hauler's 6 cells, a scout's 12, a beacon's 32. By default nobody repeats news they only heard. Set out beacons, which come on top of your budget and relay everything they hear, or let agents pass news on with relay hops, and watch how far one sighting travels.",
    quota: 64,
    time: 170,
    budget: 20,
    size: 'medium',
    roles: ['scout', 'hauler', 'beacon'],
    defaults: { comm: 'radio', crew: { scout: 2, beacon: 4 }, curiosity: 0.1, memory: 60, policy: 1, range: 6, scoutRange: 12, beaconRange: 32, hops: 0, spacing: 16, pileLimit: 40, collapse: 0, avoidPaths: true, drop: 'heap', threshold: 40, spread: 0.5, gap: 0.5, board: 'none', rival: 'passive', contest: 'share', prior: 'none', aggression: 'passive', pick: 'spread' },
    build(g) {
      g.rect(0, 0, g.w - 1, g.h - 1);
      g.setBase(5, 21);
      g.carve(1, 15, 10, 27); // base chamber
      g.carve(10, 20, 20, 22); // first passage
      g.carve(19, 14, 28, 28); // first chamber
      g.carve(22, 4, 25, 14); g.carve(8, 3, 25, 7); // a dead-end gallery to the north-west
      g.carve(28, 18, 38, 20); // second passage
      g.carve(37, 11, 49, 26); // far chamber
      g.carve(43, 26, 46, 31); g.carve(34, 31, 58, 39); // down to the deepest chamber
      g.carve(49, 14, 60, 16); g.carve(56, 4, 63, 16); // a side cave to the east
      g.blob(24, 24, 1); g.blob(43, 21, 1); g.blob(40, 35, 1); g.blob(52, 34, 1);
      g.dep(25, 17, 1, 6); g.dep(12, 5, 1, 6);
      g.dep(45, 15, 2, 26); g.dep(50, 36, 2, 26); g.dep(60, 8, 1, 14);
    },
  },
  {
    id: 'shifting-ground',
    name: 'Shifting Ground',
    concept: 'Stigmergy',
    complexity: {
      rank: 4,
      profile: {
        environment: { level: 3, note: 'The canyon road keeps caving in.' },
        agents: { level: 3, note: 'Diggers keep the road open; haulers wear the paths diggers avoid.' },
        purpose: { level: 3, note: 'No quota: the road, the ore and the crew\'s cost pull apart.' },
        connectivity: { level: 3, note: 'Nobody signals; work left in the ground steers the next work.' },
        time: { level: 3, note: 'Twelve minutes, and the canyon fills slowly.' },
      },
    },
    goal: 'An experiment, with no quota. The canyon road to the ore keeps caving in. Set up a crew, run it until the storm, then read what happened.',
    brief: 'Nobody talks: the ore and the rock were charted before the run, and there is no radio. Diggers take rubble where the rock closes in and carry it out to open ground, such as the two spoil chambers off the canyon, never onto a path the haulers have worn. Left alone, the canyon fills and the short way closes for good.',
    quota: 0,
    time: 720,
    budget: 18,
    size: 'medium',
    roles: ['hauler', 'digger'],
    surveyed: true,
    faults: [[21, 18, 42, 24]],
    caveIn: 40,
    route: { x: 57, y: 21, open: 60 },
    experiment: {
      question: 'Can a crew that never communicates keep a road open while the ground keeps falling in?',
      look: [
        'How many diggers does it take to keep pace with the cave-ins? What happens just below that number?',
        'Watch the last few minutes, not just the first: which crews hold the road, and which only slow the canyon filling?',
        'Try the other drop rules. Heaping rubble beside the road is quicker work; where does that rubble end up?',
      ],
    },
    fixed: { comm: 'silent', range: 16, hops: 0, memory: 60, curiosity: 0.1 },
    defaults: { comm: 'silent', crew: { digger: 6 }, curiosity: 0.1, memory: 60, policy: 1, range: 16, hops: 0, spacing: 10, pileLimit: 40, collapse: 3, avoidPaths: true, drop: 'clear', threshold: 40, spread: 0.5, gap: 0.5, board: 'none', rival: 'passive', contest: 'share', prior: 'none', aggression: 'passive', pick: 'spread' },
    build(g) {
      g.rect(0, 0, g.w - 1, g.h - 1);
      g.setBase(5, 21);
      g.carve(1, 10, 18, 32); // home chamber
      g.carve(19, 18, 44, 24); // the canyon, where the ground caves in
      g.carve(45, 6, 64, 36); // far chamber
      g.carve(1, 1, 3, 9); g.carve(1, 1, 64, 2); g.carve(62, 1, 64, 5); // the long way round, over the top
      // Spoil chambers: wide dead ends either side of the canyon, off every hauler's way.
      g.carve(22, 5, 41, 14); g.carve(29, 15, 33, 17);
      g.carve(22, 28, 41, 39); g.carve(29, 25, 33, 27);
      g.blob(10, 14, 1); g.blob(12, 28, 1); g.blob(50, 9, 1); g.blob(50, 33, 1);
      g.dep(54, 12, 2, 150); g.dep(58, 21, 2, 150); g.dep(54, 30, 2, 150);
    },
  },
  {
    id: 'free-play',
    name: 'Free Play',
    concept: 'Emergence',
    complexity: {
      rank: 3,
      profile: {
        environment: { level: 2, note: 'A new random map every time.' },
        agents: { level: 2, note: 'Every rule from the earlier missions.' },
        purpose: { level: 2, note: 'All the ore, wherever it lies.' },
        connectivity: { level: 2, note: 'Silent, trails or radio.' },
        time: { level: 1, note: 'Until the ore is gone.' },
      },
    },
    random: true,
    goal: 'A new random map every time. The run goes on until every unit of ore is home.',
    brief: 'No scripted lesson. Find the rule set that works on any map, not just one.',
    quota: 0,
    // Open-ended: no quota, no win or loss. The run ends once the field is mined out, or at the storm.
    experiment: {
      question: 'Which rules bring all the ore home soonest, on any map?',
      look: [
        'Where the fleet searches first, and how soon it finds the far deposits.',
        'Where traffic builds up, in the live chart under the map.',
        'Run it again with one rule changed: Reset map keeps the map, New map deals another.',
      ],
    },
    endsMinedOut: true,
    time: 900,
    budget: 14,
    defaults: { comm: 'trails', crew: { scout: 2 }, curiosity: 0.15, memory: 60, policy: 1, range: 12, hops: 0, spacing: 10, pileLimit: 40, collapse: 0, avoidPaths: true, drop: 'heap', threshold: 40, spread: 0.5, gap: 0.5, board: 'none', rival: 'passive', contest: 'share', prior: 'none', aggression: 'passive', pick: 'spread' },
    build: randomMap,
  },
  {
    id: 'sandbox',
    name: 'Sandbox',
    concept: 'Emergence at scale',
    complexity: {
      rank: 4,
      profile: {
        environment: { level: 2, note: 'A random map four times the size.' },
        agents: { level: 3, note: '52 agents, each following its own rules, and beacons if you set them out.' },
        purpose: { level: 2, note: 'Every unit of ore on a big map.' },
        connectivity: { level: 3, note: 'Trails or radio, in crowds.' },
        time: { level: 2, note: 'Long trips, so news and loads arrive late.' },
      },
    },
    random: true,
    size: 'large',
    goal: 'A random map four times the size, with a fleet to match. The run goes on until every unit of ore is home.',
    brief: 'Zoom with the wheel or a pinch, drag to pan, and click an agent then Follow to ride along. Watch the patterns that only show up at scale.',
    quota: 0,
    // Open-ended: no quota, no win or loss. The run ends once the field is mined out, or at the storm.
    experiment: {
      question: 'At scale, where do crowds form, and which right-of-way rule brings all the ore home soonest?',
      look: [
        'Streams of haulers, crowds at the deposits and jams in the narrows, on the map.',
        'Waiting, in the live chart under the map.',
        'Run it again with another right of way: Reset map keeps the map, New map deals another.',
      ],
    },
    endsMinedOut: true,
    time: 900,
    budget: 52,
    // Beacons too, as on Echo Canyon: set out at the start, on top of the budget, relaying radio far.
    roles: ['scout', 'hauler', 'beacon'],
    defaults: { comm: 'radio', crew: { scout: 4, beacon: 6 }, curiosity: 0.15, memory: 70, policy: 1, range: 10, beaconRange: 34, hops: 1, spacing: 20, pileLimit: 40, collapse: 0, avoidPaths: true, drop: 'heap', threshold: 40, spread: 0.5, gap: 0.5, board: 'none', rival: 'passive', contest: 'share', prior: 'none', aggression: 'passive', pick: 'spread' },
    build: randomMap,
  },
  {
    id: 'all-hands',
    name: 'All Hands',
    concept: 'Task switching',
    complexity: {
      rank: 5,
      profile: {
        environment: { level: 3, note: 'Two big rockfalls close the only road, one early and one late, with smaller falls between that never quite close it.' },
        agents: { level: 3, note: 'Every worker hauls or digs, and switches by its own threshold.' },
        purpose: { level: 3, note: 'Ore home, but only while enough hands keep the road clear.' },
        connectivity: { level: 3, note: 'Each worker knows only what it has seen, or what those near it say on the radio.' },
        time: { level: 3, note: 'The urge to dig builds and fades, so the crew lags the road.' },
      },
    },
    goal: 'An experiment, with no quota. Rockfalls close the only road to the ore twice. Every worker hauls ore and can also dig: watch how the crew turns to digging, and back.',
    brief: 'Nobody assigns jobs, and digging is a last resort. A worker that finds itself cut off grows an urge to dig, the longer the stronger; once it passes that worker\'s own threshold it digs, and once a way opens it hauls again. Each knows only what it has seen, or heard on the radio from those near it. A big rockfall closes the road inside the first minute, and another about five minutes in. Smaller falls come down between, each leaving a way through. Where and when they fall changes only when you ask for new rockfalls; Reset map and Try again keep them, so you can compare.',
    // No quota: how much ore comes home only stands for how quickly the crew turns to digging and back.
    quota: 0,
    experiment: {
      question: 'With nobody assigning jobs, how quickly does a crew turn to digging when the road closes, and back to hauling once it opens?',
      look: [
        'The chart of haulers and diggers over time: how long after each big fall the digging starts, how far it rises, and how soon it falls away.',
        'Run it silent: each worker then finds the road closed, and open again, only by walking up to it.',
        'Move the threshold and the gap: a low threshold answers sooner, and a wide gap keeps workers digging after the road opens.',
      ],
    },
    time: 480,
    budget: 18,
    size: 'medium',
    roles: ['hauler'],
    switching: true,
    // A worker sets its load down to dig, and fetches it later. See docs/task-switching.md.
    groundOre: true,
    surveyed: true,
    // Radio here is workers talking to whoever is near, not a network to pay for.
    radioCost: 0,
    faults: [[21, 18, 42, 24]],
    caveIn: 30,
    route: { x: 57, y: 21, open: 60 },
    // Each run draws its own rockfalls: two big ones, 5 columns deep, that close the road, one inside the first
    // minute and one about five minutes in; and smaller ones, 2 columns deep with ragged edges, every minute or
    // two, each leaving a gap two rows wide. None lands across the necks of the spoil chambers (x 29 to 33),
    // where a way round would be left. See docs/task-switching.md.
    rockfalls: { spans: [[23, 28], [34, 41]], rows: [18, 24], first: [35, 70], every: [55, 100], closeFirst: 0, close: 0, width: [2, 2], units: 10, closures: { at: [[20, 55], [280, 320]], width: 5 } },
    fixed: { hops: 0, memory: 60, curiosity: 0.1, drop: 'clear', avoidPaths: true },
    // Digging is a last resort: a high threshold, and a small gap so a way opening sends workers back
    // to hauling soon. Radio reaches only those nearby. See docs/task-switching.md.
    defaults: { comm: 'radio', crew: {}, curiosity: 0.1, memory: 60, policy: 1, range: 8, hops: 0, spacing: 10, pileLimit: 40, collapse: 1, avoidPaths: true, drop: 'clear', threshold: 80, spread: 0.5, gap: 0.2, board: 'none', rival: 'passive', contest: 'share', prior: 'none', aggression: 'passive', pick: 'spread' },
    build(g) {
      g.rect(0, 0, g.w - 1, g.h - 1);
      g.setBase(5, 21);
      g.carve(1, 10, 18, 32); // home chamber
      g.carve(19, 18, 44, 24); // the canyon, the only way through
      g.carve(45, 6, 64, 36); // far chamber
      // Spoil chambers either side of the canyon, off every hauler's way.
      g.carve(22, 5, 41, 14); g.carve(29, 15, 33, 17);
      g.carve(22, 28, 41, 39); g.carve(29, 25, 33, 27);
      g.blob(10, 14, 1); g.blob(12, 28, 1); g.blob(50, 9, 1); g.blob(50, 33, 1);
      g.dep(54, 12, 2, 200); g.dep(58, 21, 2, 200); g.dep(54, 30, 2, 200);
    },
  },
  {
    id: 'common-picture',
    name: 'Common Picture',
    concept: 'Shared situational awareness',
    complexity: {
      rank: 4,
      profile: {
        environment: { level: 3, note: 'Ore runs out, and new ore surfaces all over a broken map.' },
        agents: { level: 2, note: 'Scouts carry finds to the board; haulers come back to read it.' },
        purpose: { level: 2, note: 'A quota spread over deposits that come and go.' },
        connectivity: { level: 3, note: 'One picture for the whole fleet, through a board at base, or news between peers.' },
        time: { level: 3, note: 'The picture is only as fresh as its last upload.' },
      },
    },
    goal: 'Deliver 118 ore. The deposits near base are small, and new ones surface far out across the map as the run goes on.',
    brief: 'Your agents radio what they find, and what they know of the ground, to whoever is near, as on other missions. A board at base can hold one picture for the whole fleet instead: every agent that reaches it uploads what it knows and reads what everyone else uploaded. That is a human and machine idea, with no counterpart in a natural swarm. Read only at base it is free, and scouts walk each find home; a live link reaches agents up to 18 cells out, for 3 fleet slots.',
    // 118: a board read at base wins about 19 runs in 20, radio between peers about 1 in 7. See docs/common-picture.md.
    quota: 118,
    time: 180,
    budget: 18,
    size: 'medium',
    board: { reach: 18, cost: 3 },
    defaults: { comm: 'radio', crew: { scout: 3 }, curiosity: 0.1, memory: 60, policy: 1, range: 12, hops: 0, spacing: 10, pileLimit: 40, collapse: 0, avoidPaths: true, drop: 'heap', threshold: 40, spread: 0.5, gap: 0.5, board: 'none', rival: 'passive', contest: 'share', prior: 'none', aggression: 'passive', pick: 'spread' },
    // Each far deposit surfaces before the ore already out has run dry, so haulers are seldom left with none to find.
    events: [
      { t: 200, x: 8, y: 8, r: 2, amt: 22 },
      { t: 450, x: 58, y: 34, r: 2, amt: 22 },
      { t: 700, x: 57, y: 7, r: 2, amt: 22 },
      { t: 950, x: 9, y: 34, r: 2, amt: 22 },
    ],
    build(g) {
      g.setBase(33, 21);
      // Broken ridges around the middle, with gaps, so the way out matters as much as where.
      g.rect(18, 9, 30, 10); g.rect(36, 9, 48, 10);
      g.rect(18, 32, 28, 33); g.rect(34, 32, 48, 33);
      g.rect(16, 12, 17, 18); g.rect(16, 24, 17, 30);
      g.rect(49, 12, 50, 20); g.rect(49, 25, 50, 30);
      g.blob(8, 20, 2); g.blob(58, 21, 2); g.blob(33, 4, 2); g.blob(33, 38, 2);
      g.blob(22, 4, 2); g.blob(45, 38, 2); g.blob(10, 27, 1); g.blob(56, 14, 1);
      g.dep(40, 16, 1, 10); g.dep(26, 26, 1, 10); g.dep(27, 15, 1, 10); g.dep(40, 27, 1, 10);
    },
  },
  {
    id: 'contested-ground',
    name: 'Contested Ground',
    concept: 'Competition between swarms',
    complexity: {
      rank: 5,
      profile: {
        environment: { level: 3, note: 'A rival fleet takes ore from the same field, until it is mined out.' },
        agents: { level: 3, note: 'Two equal fleets, one you do not control, with guards when it is pushy or hostile.' },
        purpose: { level: 3, note: 'No quota: your share of all the ore both fleets bring home.' },
        connectivity: { level: 3, note: 'Both on trails, competing for ore, with guards pushing and knocking loads loose.' },
        time: { level: 3, note: 'Both fleets work outward from their bases and meet in the middle.' },
      },
    },
    goal: 'Two equal fleets mine one field until it is gone. Take as large a share of the ore as you can.',
    brief: 'The rival is your equal: the same crew, the same rules (scent trails, Shuffle right of way), and a base that mirrors yours across the field. Only two things differ, and you choose both. How hostile it is: passive (it only mines), pushy (three of its haulers become guards that push your haulers away from the deposit each claims), or hostile (guards also knock loads loose; the ore falls where it was knocked, and the guard marks the way back to its deposit with its own scent). And how your haulers treat it: work alongside it, or keep clear of deposits where they have seen its guards. The run ends when the field is mined out.',
    quota: 0,
    time: 420,
    budget: 16,
    size: 'medium',
    // The rival: a fleet of its own that the player does not set, the player's equal in every way but two.
    // It plays by the player's rules with the player's crew and budget, from the mirror-image base; but it
    // is as hostile as the player's `rival` setting says (a pushy or hostile rival turns 3 haulers into
    // guards), and it always works alongside the player's haulers, whatever the player's haulers do.
    fleets: [{
      name: 'Rival', base: [60, 21], opponent: true, roles: ['scout', 'hauler', 'guard'],
      defaults: { crew: { guard: 3 }, contest: 'share' },
    }],
    defaults: { comm: 'trails', crew: { scout: 2 }, curiosity: 0.1, memory: 60, policy: 1, range: 12, hops: 0, spacing: 10, pileLimit: 40, collapse: 0, avoidPaths: true, drop: 'heap', threshold: 40, spread: 0.5, gap: 0.5, board: 'none', rival: 'hostile', contest: 'avoid', prior: 'none', aggression: 'passive', pick: 'spread' },
    // Both fleets work the same way, so only the rival's stance and the player's response differ.
    fixed: { comm: 'trails', crew: { scout: 2 }, curiosity: 0.1, memory: 60, policy: 1, range: 12, hops: 0 },
    rivalOnly: true,
    endsMinedOut: true,
    experiment: {
      question: 'Between two otherwise equal fleets, does the one whose guards knock loads loose take the larger share?',
      look: [
        'Each fleet\'s ore, and your share of the field, above the map.',
        'Where the guards stand, who they push away, and where the ore they knock loose ends up.',
        'Run it again with the rival passive: with nothing between them but chance, the share comes out near half.',
      ],
    },
    build(g) {
      g.setBase(6, 21);
      g.blob(12, 14, 2); g.blob(12, 28, 2); g.blob(22, 9, 2); g.blob(22, 33, 2);
      g.blob(44, 9, 2); g.blob(44, 33, 2); g.blob(54, 14, 2); g.blob(54, 28, 2);
      g.blob(26, 21, 1); g.blob(40, 21, 1); g.blob(33, 3, 1); g.blob(33, 39, 1);
      // A small deposit by each base, and the rich ore on the centre line between them, where both fleets end up.
      g.dep(16, 21, 1, 12); g.dep(50, 21, 1, 12);
      g.dep(33, 9, 1, 70); g.dep(33, 21, 1, 70); g.dep(33, 33, 1, 70);
    },
  },
  {
    id: 'two-fleets',
    name: 'Two Fleets',
    concept: 'Competing approaches',
    complexity: {
      rank: 5,
      profile: {
        environment: { level: 3, note: 'Ore that one fleet takes is gone for the other.' },
        agents: { level: 3, note: 'Two fleets, each with its own crew and rules, which you set.' },
        purpose: { level: 3, note: 'No quota: each fleet\'s share of everything delivered.' },
        connectivity: { level: 3, note: 'Each fleet shares news its own way; the fleets only meet in the field.' },
        time: { level: 3, note: 'Whoever reaches the middle first takes most of it.' },
      },
    },
    goal: 'Two fleets on one field, mirror images of each other. Set each fleet\'s rules, and see which takes more of the ore.',
    brief: 'You set both fleets: pick a fleet with the A and B tabs above the settings. Each shares news only with its own agents, and they meet only by bumping into each other and taking the same ore. The map is the same from either base, so the rules decide it. The run ends once the field is mined out.',
    quota: 0,
    time: 180,
    budget: 14,
    size: 'medium',
    endsMinedOut: true,
    experiment: {
      question: 'Which way of working takes more of a shared field?',
      look: [
        'Each fleet\'s ore and share, in the bar above the map.',
        'Switch the view between both fleets and what each one has seen.',
        'Swap the two fleets\' rules and run it again: the map is the same from either base, so a result that flips with the rules is the rules\' doing.',
      ],
    },
    fleets: [{ name: 'Fleet B', base: [59, 21], defaults: { comm: 'radio', crew: { scout: 2 } } }],
    defaults: { comm: 'trails', crew: { scout: 2 }, curiosity: 0.1, memory: 60, policy: 1, range: 12, hops: 0, spacing: 10, pileLimit: 40, collapse: 0, avoidPaths: true, drop: 'heap', threshold: 40, spread: 0.5, gap: 0.5, board: 'none', rival: 'passive', contest: 'share', prior: 'none', aggression: 'passive', pick: 'spread' },
    build(g) {
      // Point-symmetric about the middle: every rock and deposit has a twin at (65 - x, 41 - y).
      g.setBase(6, 20);
      const twin = (f: (x: number, y: number) => void) => (x: number, y: number) => { f(x, y); f(65 - x, 41 - y); };
      twin((x, y) => g.blob(x, y, 2))(12, 14);
      twin((x, y) => g.blob(x, y, 2))(24, 18);
      twin((x, y) => g.blob(x, y, 2))(10, 32);
      twin((x, y) => g.blob(x, y, 1))(22, 4);
      twin((x, y) => g.dep(x, y, 1, 15))(16, 10);
      twin((x, y) => g.dep(x, y, 1, 15))(18, 30);
      twin((x, y) => g.dep(x, y, 1, 20))(30, 8);
      twin((x, y) => g.dep(x, y, 1, 20))(28, 26);
    },
  },
  {
    id: 'boom-and-bust',
    name: 'Boom and Bust',
    concept: 'Limits to growth',
    complexity: {
      rank: 4,
      profile: {
        environment: { level: 3, note: 'Deposits grow back in place: fastest half full, barely at all once stripped.' },
        agents: { level: 3, note: 'Agents are built from ore in store, eat from it, and wear out.' },
        purpose: { level: 3, note: 'No quota: the colony lives on what it brings home.' },
        connectivity: { level: 2, note: 'Radio between neighbours. Nobody knows the colony\'s size or what is in store.' },
        time: { level: 3, note: 'Twenty-five minutes: a boom takes minutes to build, and the bust comes after.' },
      },
    },
    goal: 'An experiment, with no quota. Ore home feeds the colony and pays for new agents. Set how it grows, run it until the storm, and watch it boom and bust, or settle.',
    brief: 'Ore taken home goes into a store. While the store holds the price of an agent, and there is room, the colony builds one at base; every agent eats from the store and wears out in time. The deposits grow back in place, fastest when half full and slowly once stripped bare. No agent knows how big the colony is or what is in store: each one only hauls.',
    quota: 0,
    time: 1500,
    budget: 12,
    size: 'medium',
    roles: ['scout', 'hauler'],
    growth: true,
    growthOnly: true,
    ore: { rule: 'regrow', seep: 0.06 },
    experiment: {
      question: 'What keeps a colony that lives on its own harvest from booming and busting?',
      look: [
        'The colony chart in the run report: how big did the colony get, how far did it fall, and did it boom again?',
        'Lower "Most agents" until the colony stops booming. What happens to the ore it brings home?',
        'Try dearer births, a shorter working life, or faster regrowth. Which ones settle the colony, and at what size?',
      ],
    },
    fixed: { comm: 'radio', crew: { scout: 2 }, range: 10, hops: 1, memory: 60, curiosity: 0.1, policy: 1 },
    defaults: {
      comm: 'radio', crew: { scout: 2 }, curiosity: 0.1, memory: 60, policy: 1, range: 10, hops: 1, spacing: 10, pileLimit: 40,
      collapse: 0, avoidPaths: true, drop: 'clear', threshold: 40, spread: 0.5, gap: 0.5, board: 'none', rival: 'passive',
      contest: 'share', prior: 'none', aggression: 'passive', pick: 'spread',
      growth: { cost: 3, upkeep: 0.4, life: 300, cap: 150, start: 20, regrow: 2, seep: 0.06 },
    },
    build(g) {
      g.setBase(5, 21);
      for (const [x, y, r] of [[20, 10, 2], [24, 30, 3], [36, 18, 2], [46, 8, 2], [50, 32, 3], [58, 20, 2]]) g.blob(x, y, r);
      for (const [x, y] of [[16, 20], [28, 8], [30, 32], [42, 26], [52, 14], [60, 30]]) g.dep(x, y, 1, 60);
    },
  },
  {
    id: 'evolution',
    name: 'Evolution',
    concept: 'Natural selection',
    complexity: {
      rank: 4,
      profile: {
        environment: { level: 3, note: 'The ore near base grows back more and more slowly; thin ore far away grows back steadily.' },
        agents: { level: 3, note: 'Four types of hauler, from light and quick to heavy and slow. Each newborn takes after a hauler whose ore came home lately.' },
        purpose: { level: 3, note: 'No quota: the colony lives on what it brings home.' },
        connectivity: { level: 2, note: 'Radio between neighbours. No agent knows its own type, or how its type is doing.' },
        time: { level: 3, note: 'Twenty-five minutes: a generation is about a minute and a half.' },
      },
    },
    goal: 'An experiment, with no quota. Haulers come in four types, from light and quick to heavy and slow, and each newborn takes after a hauler whose ore came home lately. Run it until the storm and watch what the colony becomes.',
    brief: 'Ore near base grows back fast; more lies far away, in thin deposits. A heavy hauler carries four times what a light one does, but moves slower. Whenever a hauler wears out, a new one is built, the type of a hauler whose ore came home lately, and now and then one type lighter or heavier. A few minutes in, the near ore starts to grow back more and more slowly. No agent knows its own type, or which type is doing well: each one only hauls.',
    quota: 0,
    time: 1500,
    budget: 42,
    size: 'medium',
    roles: ['scout', 'hauler'],
    growth: true,
    growthOnly: true,
    // The near ore keeps this share of its regrowth once it has faded: 6 a minute of 250.
    ore: { rule: 'regrow', fadeTo: 0.024 },
    experiment: {
      question: 'What happens to a colony\'s make-up when the ore it was built for runs short?',
      look: [
        'The haulers on the map: heavy ones are large and dark blue, light ones small and pale. Which way does the colony turn, and when?',
        'Ore per hauler-minute by type, in the run report: when do light haulers start to bring home more than heavy ones, and what does the colony do after that?',
        'Set the near ore never to fade, or set no mutation. Does the colony still change?',
      ],
    },
    fixed: {
      comm: 'radio', crew: { scout: 2 }, range: 10, hops: 1, memory: 60, curiosity: 0.1, policy: 1,
      growth: { cost: 1, upkeep: 0, life: 90, cap: 42, start: 0, regrow: 0 },
    },
    defaults: {
      comm: 'radio', crew: { scout: 2 }, curiosity: 0.1, memory: 60, policy: 1, range: 10, hops: 1, spacing: 10, pileLimit: 40,
      collapse: 0, avoidPaths: true, drop: 'clear', threshold: 40, spread: 0.5, gap: 0.5, board: 'none', rival: 'passive',
      contest: 'share', prior: 'none', aggression: 'passive', pick: 'spread',
      growth: { cost: 1, upkeep: 0, life: 90, cap: 42, start: 0, regrow: 0 },
      evolve: { mutation: 0.1, fade: 180, fadeFor: 360 },
    },
    build(g) {
      g.setBase(5, 21);
      for (const [x, y] of [[13, 16], [13, 26]]) g.dep(x, y, 1, 200, { per: 250, fades: true });
      for (const [x, y] of [[50, 6], [56, 14], [60, 21], [56, 28], [50, 36], [62, 34]]) g.dep(x, y, 0, 12, { per: 4 });
    },
  },
  {
    id: 'co-evolution',
    name: 'Co-evolution',
    concept: 'Arms races',
    complexity: {
      rank: 5,
      profile: {
        environment: { level: 3, note: 'Rich ore in three lanes between the bases, thin ore near each.' },
        agents: { level: 3, note: 'Two colonies, each breeding haulers and guards.' },
        purpose: { level: 3, note: 'No quota: each colony lives on what it brings home.' },
        connectivity: { level: 3, note: 'Radio between neighbours. The colonies send each other nothing but blows, and a hurt hauler brings its colony alarm, not a message.' },
        time: { level: 3, note: 'Twenty-five minutes: each colony answers the other\'s guards a minute or two late, so the guard counts chase each other.' },
      },
    },
    goal: 'An experiment, with no quota. Two colonies share three lanes of rich ore, and each breeds guards when its haulers come home hurt. Run it until the storm and watch the two guard counts.',
    brief: "Two colonies, alike in every way, build agents from the ore in their stores. Each newborn is a hauler or a guard, and haulers come in four types, from light and quick to heavy and slow, as in Evolution. A guard stands by the rich ore and knocks a unit loose from any rival hauler it catches. The hauler carries the hurt home and raises its colony's alarm: the more alarm, the more often a newborn is a guard, until guards make up half the colony. Alarm fades by half every 30 s. You set how readily the colonies take alarm; the rival plays by the same rules as yours.",
    quota: 0,
    time: 1500,
    budget: 12,
    size: 'medium',
    roles: ['hauler', 'guard'],
    growth: true,
    growthOnly: true,
    ore: { rule: 'regrow', recheck: 60 },
    fleets: [{
      name: 'Rival', base: [60, 21], opponent: true, roles: ['hauler', 'guard'], budget: 12,
      defaults: { crew: { guard: 0, scout: 0 }, contest: 'share' },
    }],
    experiment: {
      question: 'When each colony breeds guards in answer to the other\'s, do their guard numbers rise and fall together?',
      look: [
        "The guard chart: when one colony's guards multiply, do the other's follow, and how long after?",
        'The lanes: haulers knocked loose, and guards standing by the dropped ore. Which lanes are fought over?',
        'Make the colonies slower to take alarm, or hold their guards to fewer: the rival follows your settings. Does the race still start, and how much ore comes home?',
      ],
    },
    fixed: {
      comm: 'radio', crew: { scout: 0, guard: 0 }, range: 10, hops: 1, memory: 60, curiosity: 0.1, policy: 1,
      growth: { cost: 2, upkeep: 0.5, life: 90, cap: 80, start: 20, regrow: 0 },
    },
    defaults: {
      comm: 'radio', crew: { scout: 0, guard: 0 }, curiosity: 0.1, memory: 60, policy: 1, range: 10, hops: 1, spacing: 10, pileLimit: 40,
      collapse: 0, avoidPaths: true, drop: 'clear', threshold: 40, spread: 0.5, gap: 0.5, board: 'none', rival: 'hostile',
      contest: 'share', prior: 'none', aggression: 'hostile', pick: 'spread',
      growth: { cost: 2, upkeep: 0.5, life: 90, cap: 80, start: 20, regrow: 0 },
      evolve: { mutation: 0.1, fade: 0, fadeFor: 0 },
      breed: { halfLife: 30, threshold: 0.05, base: 0.03, most: 0.6, inhibit: 0.5, window: 60, force: 1, pace: [0.6, 1.4] },
    },
    build(g) {
      g.setBase(5, 21);
      g.rect(26, 0, 40, 6); g.rect(26, 10, 40, 17); g.rect(26, 25, 40, 32); g.rect(26, 36, 40, 41);
      for (const [x, y] of [[33, 8], [33, 21], [33, 34]]) g.dep(x, y, 1, 40, { per: 28 });
      for (const [x, y] of [[14, 12], [14, 30], [52, 12], [52, 30]]) g.dep(x, y, 0, 10, { per: 8 });
    },
  },
  {
    id: 'lure',
    name: 'Lure',
    concept: 'Aggressive mimicry',
    complexity: {
      rank: 4,
      profile: {
        environment: { level: 2, note: 'One field shared with a rival, the same from either side: a small deposit by each base, rich ore between them.' },
        agents: { level: 3, note: 'Two colonies of scouts and haulers. Some of the rival\'s agents are forgers, which lay your scent and carry nothing.' },
        purpose: { level: 2, note: 'No quota: your share of the field.' },
        connectivity: { level: 3, note: 'Scent trails your haulers cannot tell from forgeries.' },
        time: { level: 2, note: 'Ten minutes, or until the field is mined out: long enough to watch the gap between the colonies open.' },
      },
    },
    goal: 'An experiment, with no quota. A rival colony mines the same field, and some of its agents are forgers: they lay false trails in your scent, and your haulers cannot tell them from real ones. Watch what the forgeries cost your colony, decide how long a hauler stops trusting trails after one leads it to nothing, and see how the answer changes with the number of forgers.',
    brief: 'Two colonies, alike but for one thing, mine one field until it is gone. Each one\'s scouts find ore and walk it home as a scent trail, and its haulers follow its own scent outward. Some of the rival\'s agents are forgers instead of haulers. They know where your base is, they can smell your scent, and they lay more of it: a strong false branch off a real trail near your base, out to empty ground. Your haulers smell only scent; they cannot tell the false from the real. On the map, a false trail has your trail\'s color with a red stripe, a forger is a red hook in your trail\'s color, and a hauler a false trail has led astray carries the same red stripe until it has ore in mind again: only you can see the difference. Set how long a hauler that followed a trail to nothing ignores trails afterwards, and how many of the rival\'s 16 agents are forgers.',
    quota: 0,
    time: 600,
    budget: 16,
    size: 'medium',
    roles: ['scout', 'hauler'],
    // The rival is your equal (it follows your rules), but for its forgers, which take haulers' places, and its own trust:
    // nobody forges its trails, so it never doubts.
    fleets: [{ name: 'Rival', base: [60, 21], opponent: true, roles: ['scout', 'hauler', 'forger'], defaults: { crew: { forger: 3 }, doubt: 0 } }],
    lure: { lay: 16, length: [50, 70], near: 8, smell: 0.6, rest: 0, cap: 16 },
    rivalOnly: true,
    endsMinedOut: true,
    experiment: {
      question: 'What do a rival\'s forgers cost your colony, and how long should a hauler stop trusting trails after one leads it to nothing?',
      look: [
        'The false trails, striped red: where do they branch off, and how many of your haulers take them?',
        'Each colony\'s ore, over time: when does the rival pull ahead, and how much of your haulers\' time do the false trails take?',
        'Run it with no doubt, a little, and a lot. Which wins the larger share of the field, and why not the most doubt?',
        'Now try no forgers, and then 8. Do more forgers always help the rival, and does doubt still pay?',
        'Set haulers to always take the strongest branch at a fork: are they easier to lure?',
      ],
    },
    fixed: { comm: 'trails', crew: { scout: 2 }, curiosity: 0.1, memory: 60, policy: 1, range: 12, hops: 0, rival: 'passive', contest: 'share' },
    defaults: {
      comm: 'trails', crew: { scout: 2 }, curiosity: 0.1, memory: 60, policy: 1, range: 12, hops: 0, spacing: 10, pileLimit: 40,
      collapse: 0, avoidPaths: true, drop: 'heap', threshold: 40, spread: 0.5, gap: 0.5, board: 'none', rival: 'passive',
      contest: 'share', prior: 'none', aggression: 'passive', pick: 'spread', doubt: 0, forgers: 3,
    },
    // Contested Ground's field, the same from either side so only the forgers make the colonies differ. Scarce enough
    // that ore one colony does not bring home, the other can (so the time forgeries cost one is the other's gain),
    // and big enough to last most of the run.
    build(g) {
      g.setBase(6, 21);
      g.blob(12, 14, 2); g.blob(12, 28, 2); g.blob(22, 9, 2); g.blob(22, 33, 2);
      g.blob(44, 9, 2); g.blob(44, 33, 2); g.blob(54, 14, 2); g.blob(54, 28, 2);
      g.blob(26, 21, 1); g.blob(40, 21, 1); g.blob(33, 3, 1); g.blob(33, 39, 1);
      g.dep(16, 21, 1, 25); g.dep(50, 21, 1, 25);
      g.dep(33, 9, 1, 170); g.dep(33, 21, 1, 170); g.dep(33, 33, 1, 170);
    },
  },
  {
    id: 'hidden-in-plain-sight',
    name: 'Hidden in Plain Sight',
    concept: 'Camouflage',
    complexity: {
      rank: 4,
      profile: {
        environment: { level: 2, note: 'One field shared with a hostile rival, on two shades of ground: dark rock and pale sand.' },
        agents: { level: 3, note: 'Your scouts and haulers, dark-coated or pale; the rival\'s guards, which learn what to look for.' },
        purpose: { level: 2, note: 'No quota: your share of the field.' },
        connectivity: { level: 3, note: 'Scent trails, and guards that see a hauler from further off when it stands out from the ground.' },
        time: { level: 2, note: 'Seven minutes, or until the field is mined out.' },
      },
    },
    goal: 'An experiment, with no quota. A hostile rival\'s guards knock loads out of your haulers, but a guard cannot see a hauler that matches the ground under it, unless it is looking for that coat. Choose how many of your haulers wear dark coats and how many pale.',
    brief: 'Two colonies mine one field until it is gone. The rival\'s five guards hold its deposits, push your haulers away and knock the load out of any loaded one they catch. The ground is in two shades, dark rock and pale sand. A guard sees a hauler whose coat stands out from the ground from 7 cells, but cannot see one that matches the ground at all. A guard that has just caught a hauler looks for that coat for 30 s, and spots it on any ground. Set the share of your haulers with dark coats.',
    quota: 0,
    time: 420,
    budget: 16,
    size: 'medium',
    roles: ['scout', 'hauler'],
    // The rival is your equal (it follows your rules), but for its guards, which knock loads loose.
    fleets: [{ name: 'Rival', base: [60, 21], opponent: true, roles: ['scout', 'hauler', 'guard'], defaults: { crew: { guard: 5 }, contest: 'share' } }],
    camo: { near: 0, image: 30 },
    rivalOnly: true,
    endsMinedOut: true,
    experiment: {
      question: 'Which coats should your haulers wear, when guards cannot see a hauler that matches the ground, but look hardest for the coat they last caught?',
      look: [
        'The two shades of ground: where do the deposits lie, and where do the guards wait?',
        'Your haulers drawn faint while they match the ground: hidden from every guard not hunting their coat.',
        'Loads lost by haulers that matched the ground, and by haulers that stood out.',
        'Run it all dark, all pale, and half and half. Which takes the larger share, and why not the coat that matches the most ground?',
      ],
    },
    fixed: { comm: 'trails', crew: { scout: 2 }, curiosity: 0.1, memory: 60, policy: 1, range: 12, hops: 0, rival: 'hostile', contest: 'share' },
    defaults: {
      comm: 'trails', crew: { scout: 2 }, curiosity: 0.1, memory: 60, policy: 1, range: 12, hops: 0, spacing: 10, pileLimit: 40,
      collapse: 0, avoidPaths: true, drop: 'heap', threshold: 40, spread: 0.5, gap: 0.5, board: 'none', rival: 'hostile',
      contest: 'share', prior: 'none', aggression: 'passive', pick: 'spread', dark: 0.5,
    },
    // Contested Ground's field, the same from either side, on two shades of ground.
    build(g) {
      g.setBase(6, 21);
      g.blob(12, 14, 2); g.blob(12, 28, 2); g.blob(22, 9, 2); g.blob(22, 33, 2);
      g.blob(44, 9, 2); g.blob(44, 33, 2); g.blob(54, 14, 2); g.blob(54, 28, 2);
      g.blob(26, 21, 1); g.blob(40, 21, 1); g.blob(33, 3, 1); g.blob(33, 39, 1);
      g.shade(33, 9, 6); g.shade(33, 33, 6);
      g.dep(16, 21, 1, 12); g.dep(50, 21, 1, 12);
      g.dep(33, 9, 1, 70); g.dep(33, 21, 1, 70); g.dep(33, 33, 1, 70);
    },
  },
];

/**
 * Random rocks and deposits, scaled to the map. On the small map this draws exactly the
 * same numbers as the original Free Play generator, so existing seeds give the same maps.
 */
function randomMap(g: MapBuilder) {
  const r = g.rand;
  const k = g.w / 44;
  const area = k * k;
  // Counts grow with area; rock size and deposit spacing grow more slowly, so big maps stay open.
  const soft = Math.sqrt(k);
  g.setBase(4 + ((r() * 3) | 0), 6 + ((r() * (g.h - 12)) | 0));
  const blobs = Math.round(9 * area);
  for (let i = 0; i < blobs; i++)
    g.blob(10 + ((r() * (g.w - 14)) | 0), 2 + ((r() * (g.h - 4)) | 0), 1 + ((r() * Math.round(3 * soft)) | 0));
  g.clearBase();
  const d = g.reach();
  const want = Math.round(7 * area);
  const minFromBase = Math.round(14 * k);
  const spacing = Math.round(7 * soft);
  let n = 0;
  let tries = 0;
  while (n < want && tries < 500 * area) {
    tries++;
    const x = 6 + ((r() * (g.w - 8)) | 0);
    const y = 2 + ((r() * (g.h - 4)) | 0);
    const v = d[y * g.w + x];
    if (v < UNREACHED && v >= minFromBase && !g.nearDep(x, y, spacing)) {
      g.dep(x, y, 1 + ((r() * 2) | 0), 6 + ((r() * 14) | 0));
      n++;
    }
  }
}

/** Fixed seed per scripted mission, so every retry is on the same map. */
export const levelSeed = (index: number) => 7 + index * 101;

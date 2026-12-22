/**
 * Where each mission's idea comes from: findings in the research, each with its sources.
 *
 * The run report lists these under the lesson. Every source was opened and read before it went in, and each
 * note says no more than the source does: most notes follow the paper's own abstract. A note about the game
 * says so in its own words, apart from what the paper found.
 */

export interface Source {
  /** Family names, as published: "Goss, Aron, Deneubourg & Pasteels", or the first and "et al." past four. */
  authors: string;
  year: number;
  title: string;
  /** Journal, volume and pages, or the publisher of a book: "Nature 415: 609–613". */
  where: string;
  /** A stable link: a DOI where there is one. */
  url: string;
}

export interface Finding {
  /** What the research found, in a sentence or three. */
  text: string;
  sources: Source[];
}

const doi = (id: string) => `https://doi.org/${id}`;

/** The research behind each mission's lesson, by mission id, as LESSONS is. */
export const RESEARCH: Record<string, Finding[]> = {
  'first-light': [
    {
      text: 'In a honeybee colony, between about 5 and 35% of foragers scout for food on their own, depending on how much forage there is; the rest follow the dances of bees that found some. Recruits find better patches than scouts do, and the split sends most of the colony\'s foragers to good ones.',
      sources: [{ authors: 'Seeley', year: 1983, title: 'Division of labor between scouts and recruits in honeybee foraging', where: 'Behavioral Ecology and Sociobiology 12: 253–259', url: doi('10.1007/BF00290778') }],
    },
    {
      text: 'How a colony divides its work among workers, with nobody assigning it, is one of the most studied questions about social insects. This review sorts the models proposed to explain it and the evidence for each.',
      sources: [{ authors: 'Beshers & Fewell', year: 2001, title: 'Models of division of labor in social insects', where: 'Annual Review of Entomology 46: 413–440', url: doi('10.1146/annurev.ento.46.1.413') }],
    },
  ],
  'needle-field': [
    {
      text: 'Honeybee colonies whose dances had the location of food scrambled foraged almost as well as normal colonies in two temperate habitats, but much worse in an Asian tropical forest, where food sites are more clustered. Telling others where food is pays more in some places than in others.',
      sources: [{ authors: 'Dornhaus & Chittka', year: 2004, title: 'Why do honey bees dance?', where: 'Behavioral Ecology and Sociobiology 55: 395–401', url: doi('10.1007/s00265-003-0726-9') }],
    },
    {
      text: 'Trail pheromones do more than guide workers from one place to another. They feed back on which of a colony\'s known food sources it works, they often work alongside a worker\'s own memory, and one trail can be made of several pheromones with different jobs.',
      sources: [{ authors: 'Czaczkes, Grüter & Ratnieks', year: 2015, title: 'Trail pheromones: an integrative view of their role in social insect colony organization', where: 'Annual Review of Entomology 60: 581–599', url: doi('10.1146/annurev-ento-010814-020627') }],
    },
  ],
  'the-gap': [
    {
      text: 'On a trail so narrow that only two leaf-cutting ants could pass at once, laden ants headed the groups going home: unladen ants behind them did not overtake, and slowed down instead. Moving in groups meant fewer head-on meetings, which would have cost them twice the delay.',
      sources: [{ authors: 'Dussutour, Beshers, Deneubourg & Fourcassié', year: 2009, title: 'Priority rules govern the organization of traffic on foraging trails under crowding conditions in the leaf-cutting ant Atta colombica', where: 'Journal of Experimental Biology 212: 499–505', url: doi('10.1242/jeb.022988') }],
    },
    {
      text: 'Ants given two routes use one of them while traffic is light. When it gets crowded, they open the second before the flow of food home drops, and what triggers it is ants holding each other back.',
      sources: [{ authors: 'Dussutour, Fourcassié, Helbing & Deneubourg', year: 2004, title: 'Optimal traffic organization in ants under crowded conditions', where: 'Nature 428: 70–73', url: doi('10.1038/nature02345') }],
    },
    {
      text: 'Computing calls it deadlock, or the deadly embrace: each program waits for something another holds, so none can go on. This early survey gathers the theory and practice of dealing with it.',
      sources: [{ authors: 'Coffman, Elphick & Shoshani', year: 1971, title: 'System deadlocks', where: 'ACM Computing Surveys 3: 67–78', url: doi('10.1145/356586.356588') }],
    },
  ],
  'running-dry': [
    {
      text: 'A honeybee colony shifts its foragers quickly when the nectar sources around it change, though no bee compares one source with another. Each forager judges only its own source, and dances harder and stays longer the better it is; the colony\'s choice comes out of that.',
      sources: [{ authors: 'Seeley, Camazine & Sneyd', year: 1991, title: 'Collective decision-making in honey bees: how colonies choose among nectar sources', where: 'Behavioral Ecology and Sociobiology 28: 277–290', url: doi('10.1007/BF00175101') }],
    },
    {
      text: 'Ants that recruit by trail can get stuck. Offered a rich and a poor sugar source, Lasius niger chose the rich one, unless its trail to the poor one was already strong before the rich one appeared. Tetramorium caespitum, which passes news on more one to one, switched to the rich source.',
      sources: [{ authors: 'Beckers, Deneubourg, Goss & Pasteels', year: 1990, title: 'Collective decision making through food recruitment', where: 'Insectes Sociaux 37: 258–267', url: doi('10.1007/BF02224053') }],
    },
    {
      text: 'When food sources change often, bees that stopped foraging at a source and go back to inspect it pick up the change fast, and dances follow over a longer time. Memory and communication together let the colony keep up.',
      sources: [{ authors: 'Granovskiy, Latty, Duncan, Sumpter & Beekman', year: 2012, title: 'How dancing honey bees keep track of changes: the role of inspector bees', where: 'Behavioral Ecology 23: 588–596', url: doi('10.1093/beheco/ars002') }],
    },
  ],
  'echo-canyon': [
    {
      text: 'In an ad hoc network of mobile radios, with no fixed masts, the nodes pass messages on for one another, so news travels farther than any one radio reaches. AODV, a standard protocol for such networks, finds these multihop routes as they are needed.',
      sources: [{ authors: 'Perkins, Belding-Royer & Das', year: 2003, title: 'Ad hoc On-Demand Distance Vector (AODV) Routing', where: 'IETF RFC 3561', url: 'https://www.rfc-editor.org/rfc/rfc3561.html' }],
    },
    {
      text: 'In simulation, a swarm of small aircraft keeps a radio network up between people on the ground, each aircraft using only its own heading and messages from its neighbours. One version takes its rules from army ants\' pheromone paths, with the pheromone passed between aircraft by radio.',
      sources: [
        { authors: 'Hauert, Zufferey & Floreano', year: 2009, title: 'Evolved swarming without positioning information: an application in aerial communication relay', where: 'Autonomous Robots 26: 21–32', url: doi('10.1007/s10514-008-9104-9') },
        { authors: 'Hauert, Winkler, Zufferey & Floreano', year: 2008, title: 'Ant-based swarming with positionless micro air vehicles for communication relay', where: 'Swarm Intelligence 2: 167–188', url: doi('10.1007/s11721-008-0013-5') },
      ],
    },
  ],
  'shifting-ground': [
    {
      text: 'Grassé introduced stigmergy in 1959, in a study of termites rebuilding their nest. It explained what had looked like a paradox: each insect works as if it were alone, yet their work together is coordinated.',
      sources: [
        { authors: 'Grassé', year: 1959, title: 'La reconstruction du nid et les coordinations interindividuelles chez Bellicositermes natalensis et Cubitermes sp. La théorie de la stigmergie', where: 'Insectes Sociaux 6: 41–80', url: doi('10.1007/BF02223791') },
        { authors: 'Theraulaz & Bonabeau', year: 1999, title: 'A brief history of stigmergy', where: 'Artificial Life 5: 97–116', url: doi('10.1162/106454699568700') },
      ],
    },
    {
      text: 'Lasius niger ants building a nest add material where others have just added some, because ants mark it with a pheromone, and how long the mark lasts shapes what they build. A model of the same rules grows regularly spaced pillars, with caps over them that merge.',
      sources: [{ authors: 'Khuong et al.', year: 2016, title: 'Stigmergic construction and topochemical information shape ant nest architecture', where: 'PNAS 113: 1303–1308', url: doi('10.1073/pnas.1509829113') }],
    },
    {
      text: 'Climbing robots inspired by mound-building termites build a structure a person asks for, each sensing only what is near it and coordinating through the structure they share.',
      sources: [{ authors: 'Werfel, Petersen & Nagpal', year: 2014, title: 'Designing collective behavior in a termite-inspired robot construction team', where: 'Science 343: 754–758', url: doi('10.1126/science.1245842') }],
    },
  ],
  'free-play': [
    {
      text: 'A flock on screen needs no script for the flock: each simulated bird steers by what it perceives around it, and the flock\'s motion comes from many birds following simple behaviours.',
      sources: [{ authors: 'Reynolds', year: 1987, title: 'Flocks, herds and schools: a distributed behavioral model', where: 'Computer Graphics 21(4): 25–34', url: doi('10.1145/37402.37406') }],
    },
    {
      text: 'Argentine ants exploring new ground form a branching trail network with no destination, like an army ant raid. A minimal model of each worker laying and following trail reproduces it.',
      sources: [{ authors: 'Deneubourg, Aron, Goss & Pasteels', year: 1990, title: 'The self-organizing exploratory pattern of the Argentine ant', where: 'Journal of Insect Behavior 3: 159–168', url: doi('10.1007/BF01417909') }],
    },
    {
      text: 'Ant System made the idea a way to solve problems: software agents that lay and follow virtual pheromone find good tours in the travelling salesman problem, through positive feedback and no central control.',
      sources: [{ authors: 'Dorigo, Maniezzo & Colorni', year: 1996, title: 'Ant system: optimization by a colony of cooperating agents', where: 'IEEE Transactions on Systems, Man, and Cybernetics B 26: 29–41', url: doi('10.1109/3477.484436') }],
    },
  ],
  'boom-and-bust': [
    {
      text: '29 reindeer were put on St. Matthew Island in 1944. With plenty to eat they grew to 6,000 by 1963 and ate the lichen out of their winter diet, and in the hard winter that followed nearly all of them starved: 42 were left in 1966.',
      sources: [{ authors: 'Klein', year: 1968, title: 'The introduction, increase, and crash of reindeer on St. Matthew Island', where: 'Journal of Wildlife Management 32: 350–367', url: doi('10.2307/3798981') }],
    },
    {
      text: 'In models of a consumer and the resource it lives on, enriching the resource can destroy the steady state rather than raise the yield: the paradox of enrichment. The consumer can end up decimating the food it lives on.',
      sources: [{ authors: 'Rosenzweig', year: 1971, title: 'Paradox of enrichment: destabilization of exploitation ecosystems in ecological time', where: 'Science 171: 385–387', url: doi('10.1126/science.171.3969.385') }],
    },
    {
      text: 'The Limits to Growth used a computer model of the world to argue that growth carrying on as usual would end in environmental and economic collapse within a century.',
      sources: [{ authors: 'Meadows, Meadows, Randers & Behrens', year: 1972, title: 'The Limits to Growth', where: 'Universe Books', url: doi('10.1349/ddlp.1') }],
    },
  ],
  evolution: [
    {
      text: 'On the Origin of Species set out natural selection: variants that do better in their conditions leave more offspring, and over the generations the population shifts toward them, with nobody choosing.',
      sources: [{ authors: 'Darwin', year: 1859, title: 'On the Origin of Species', where: 'John Murray', url: 'https://darwin-online.org.uk/content/frameset?itemID=F373&viewtype=text&pageseq=1' }],
    },
    {
      text: 'In a drought on Daphne Major, in the Galápagos, the finches that survived were the large ones with large beaks, which could crack the large, hard seeds that were left. It was the strongest selection yet measured in a vertebrate population.',
      sources: [{ authors: 'Boag & Grant', year: 1981, title: 'Intense natural selection in a population of Darwin\'s finches (Geospizinae) in the Galápagos', where: 'Science 214: 82–85', url: doi('10.1126/science.214.4516.82') }],
    },
    {
      text: 'Over 30 years on the same island, selection on the finches\' size and beaks varied, sometimes one way, sometimes back and forth, as conditions changed, and where the species ended up could not have been predicted at the start.',
      sources: [{ authors: 'Grant & Grant', year: 2002, title: 'Unpredictable evolution in a 30-year study of Darwin\'s finches', where: 'Science 296: 707–711', url: doi('10.1126/science.1070315') }],
    },
  ],
  'co-evolution': [
    {
      text: 'When an adaptation in one lineage changes the selection on another, and the other answers in turn, the escalation can run away: an arms race. The paper sorts arms races into kinds, and asks what gives one side the edge and how races end.',
      sources: [{ authors: 'Dawkins & Krebs', year: 1979, title: 'Arms races between and within species', where: 'Proceedings of the Royal Society B 205: 489–511', url: doi('10.1098/rspb.1979.0081') }],
    },
    {
      text: 'Between predators and prey, an improvement in one species calls for a matching one in its enemies if they are to keep up, though selection on predators is often weaker than on their prey.',
      sources: [{ authors: 'Brodie & Brodie', year: 1999, title: 'Predator-prey arms races', where: 'BioScience 49: 557–568', url: doi('10.2307/1313476') }],
    },
  ],
  lure: [
    {
      text: 'Female Photuris fireflies answer the flashes of Photinus males with the reply of a Photinus female, and eat the males that come.',
      sources: [{ authors: 'Lloyd', year: 1965, title: 'Aggressive mimicry in Photuris: firefly femmes fatales', where: 'Science 149: 653–654', url: doi('10.1126/science.149.3684.653') }],
    },
    {
      text: 'Photuris versicolor females fit their reply to the pattern of the male they answer, and lure males of four species. The fake works: they seldom answered more than ten males without catching one.',
      sources: [{ authors: 'Lloyd', year: 1975, title: 'Aggressive mimicry in Photuris fireflies: signal repertoires by femmes fatales', where: 'Science 187: 452–453', url: doi('10.1126/science.187.4175.452') }],
    },
    {
      text: 'A bolas spider lures moths with a scent that appears to mimic the sex pheromone of the female fall armyworm moth: a chemical signal faked, as the forgers here fake a trail.',
      sources: [{ authors: 'Eberhard', year: 1977, title: 'Aggressive chemical mimicry by a bolas spider', where: 'Science 198: 1173–1175', url: doi('10.1126/science.198.4322.1173') }],
    },
  ],
  'hidden-in-plain-sight': [
    {
      text: 'Blue jays searching for one kind of cryptic moth got better at spotting it with each one they met; when two kinds were mixed, they did not. That is a search image.',
      sources: [{ authors: 'Pietrewicz & Kamil', year: 1979, title: 'Search image formation in the blue jay (Cyanocitta cristata)', where: 'Science 204: 1332–1333', url: doi('10.1126/science.204.4399.1332') }],
    },
    {
      text: 'Blue jays hunted digital moths on screens, and moths the jays found were less likely to breed. The jays often missed unusual moths, and over the generations the moths became harder to find and more varied.',
      sources: [{ authors: 'Bond & Kamil', year: 2002, title: 'Visual predators select for crypticity and polymorphism in virtual prey', where: 'Nature 415: 609–613', url: doi('10.1038/415609a') }],
    },
    {
      text: 'It is harder to search for two kinds of cryptic prey at once than for one, so predators focus on the commonest kind. That favours whichever kind is rare, and keeps several kinds in a population: apostatic selection.',
      sources: [{ authors: 'Bond', year: 2007, title: 'The evolution of color polymorphism: crypticity, searching images, and apostatic selection', where: 'Annual Review of Ecology, Evolution, and Systematics 38: 489–514', url: doi('10.1146/annurev.ecolsys.38.091206.095728') }],
    },
    {
      text: 'Over six years Michael Majerus released 4,864 peppered moths. Birds took more of the dark form, enough to explain why dark moths declined as the bark in Britain grew less sooty.',
      sources: [{ authors: 'Cook, Grant, Saccheri & Mallet', year: 2012, title: 'Selective bird predation on the peppered moth: the last experiment of Michael Majerus', where: 'Biology Letters 8: 609–612', url: doi('10.1098/rsbl.2011.1136') }],
    },
  ],
  'two-fleets': [
    {
      text: 'Of nine woodland ant species taking the same prey, the species best at finding food first were the worst at holding it against others, and that let the weaker species get their share.',
      sources: [{ authors: 'Fellers', year: 1987, title: 'Interference and exploitation in a guild of woodland ants', where: 'Ecology 68: 1466–1478', url: doi('10.2307/1939230') }],
    },
    {
      text: 'Across more than 150 field experiments, competition between species turned up in 90% of the studies, by using up resources first and by interference about equally often.',
      sources: [{ authors: 'Schoener', year: 1983, title: 'Field experiments on interspecific competition', where: 'American Naturalist 122: 240–285', url: doi('10.1086/284133') }],
    },
    {
      text: 'In a model, a trade-off between finding food and controlling it can let many ant species share the same resources. Baiting in the field showed real communities are messier than the simple model.',
      sources: [{ authors: 'Adler, LeBrun & Feener', year: 2007, title: 'Maintaining diversity in an ant community: modeling, extending, and testing the dominance-discovery trade-off', where: 'American Naturalist 169: 323–333', url: doi('10.1086/510759') }],
    },
  ],
  sandbox: [
    {
      text: 'Army ant colonies run up to 200,000 foragers on their trails. Simple rules for turning and avoiding make outbound and returning ants form separate lanes, and the rules real army ants follow sit just where lanes form and traffic flows fastest.',
      sources: [{ authors: 'Couzin & Franks', year: 2003, title: 'Self-organized lane formation and optimized traffic flow in army ants', where: 'Proceedings of the Royal Society B 270: 139–146', url: doi('10.1098/rspb.2002.2210') }],
    },
    {
      text: 'Pedestrians modelled as if moved by social forces, toward where they are going and away from other people and walls, reproduce several patterns that real crowds form.',
      sources: [{ authors: 'Helbing & Molnár', year: 1995, title: 'Social force model for pedestrian dynamics', where: 'Physical Review E 51: 4282–4286', url: doi('10.1103/PhysRevE.51.4282') }],
    },
    {
      text: 'A thousand small robots, each working only with its neighbours, assembled themselves into shapes. At that scale, the algorithm had to cope with robots that vary and err.',
      sources: [{ authors: 'Rubenstein, Cornejo & Nagpal', year: 2014, title: 'Programmable self-assembly in a thousand-robot swarm', where: 'Science 345: 795–799', url: doi('10.1126/science.1254295') }],
    },
  ],
  'all-hands': [
    {
      text: 'In the response-threshold model, a worker takes up a task when the stimulus for it passes the worker\'s own threshold, and doing the task lowers the stimulus. Workers with different thresholds split the work between them.',
      sources: [{ authors: 'Bonabeau, Theraulaz & Deneubourg', year: 1996, title: 'Quantitative study of the fixed threshold model for the regulation of division of labour in insect societies', where: 'Proceedings of the Royal Society B 263: 1565–1569', url: doi('10.1098/rspb.1996.0229') }],
    },
    {
      text: 'If doing a task lowers a worker\'s threshold for it and not doing it raises the threshold, specialists emerge from a group of identical workers.',
      sources: [{ authors: 'Theraulaz, Bonabeau & Deneubourg', year: 1998, title: 'Response threshold reinforcements and division of labour in insect societies', where: 'Proceedings of the Royal Society B 265: 327–332', url: doi('10.1098/rspb.1998.0299') }],
    },
    {
      text: 'Social insect colonies change how many workers forage, tend brood or build as the colony\'s needs change and resources turn up.',
      sources: [{ authors: 'Gordon', year: 1996, title: 'The organization of work in social insect colonies', where: 'Nature 380: 121–124', url: doi('10.1038/380121a0') }],
    },
  ],
  'common-picture': [
    {
      text: 'A blackboard system solves a problem through one shared store that independent parts read and write; the first was the Hearsay-II speech understanding system of the 1970s. The board at base is one.',
      sources: [{ authors: 'Nii', year: 1986, title: 'The blackboard model of problem solving', where: 'AI Magazine 7(2): 38–53', url: doi('10.1609/aimag.v7i2.537') }],
    },
    {
      text: 'Situation awareness is a central concern for anyone running a system that changes as they watch it. Attention and working memory limit how much of the situation one person can take in and make sense of.',
      sources: [{ authors: 'Endsley', year: 1995, title: 'Toward a theory of situation awareness in dynamic systems', where: 'Human Factors 37: 32–64', url: doi('10.1518/001872095779049543') }],
    },
    {
      text: 'Agents that pass information only to their nearest neighbours agree more slowly than a network with some long-range links: how information flows sets how fast a group converges.',
      sources: [{ authors: 'Olfati-Saber, Fax & Murray', year: 2007, title: 'Consensus and cooperation in networked multi-agent systems', where: 'Proceedings of the IEEE 95: 215–233', url: doi('10.1109/JPROC.2006.887293') }],
    },
  ],
  'contested-ground': [
    {
      text: 'A species can compete by using resources up first or by interfering with its rival. Interference pays when it costs little, does real harm, and the two want much the same resources.',
      sources: [{ authors: 'Case & Gilpin', year: 1974, title: 'Interference competition and niche theory', where: 'PNAS 71: 3073–3077', url: doi('10.1073/pnas.71.8.3073') }],
    },
    {
      text: 'Ant colonies hold territory through division of labour and communication. Weaver ants and harvester ants defend fixed ground; honey ants defend space only where and when they are using it.',
      sources: [{ authors: 'Hölldobler & Lumsden', year: 1980, title: 'Territorial strategies in ants', where: 'Science 210: 732–739', url: doi('10.1126/science.210.4471.732') }],
    },
    {
      text: 'Competition is everywhere in ant communities. Wilson sorted competing ants into opportunists, which find food first, extirpators, which take finds by force, and insinuators, which slip in to steal from the dominant ones.',
      sources: [{ authors: 'Davidson', year: 1998, title: 'Resource discovery versus resource domination in ants: a functional mechanism for breaking the trade-off', where: 'Ecological Entomology 23: 484–490', url: doi('10.1046/j.1365-2311.1998.00145.x') }],
    },
  ],
};

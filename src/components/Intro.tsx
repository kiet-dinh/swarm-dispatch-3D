import { useEffect, useRef, useState } from 'react';
import { COMPLEXITY, DIMENSIONS, LESSONS, LEVELS, ROLES } from '../sim';
import type { ComplexityRank, Dimension, Role } from '../sim';

interface Props {
  current: number;
  onPlay: (i: number) => void;
  onClose: () => void;
}

const ROLE_ORDER: Role[] = ['scout', 'hauler', 'beacon', 'digger', 'guard', 'forger'];
const ROLE_JOB: Record<Role, string> = {
  scout: 'Explores. Sees far, carries nothing.',
  hauler: 'Carries ore home. Sees little.',
  beacon: 'Set out across the map before the run. Never moves; relays radio farther than anyone.',
  digger: 'Moves rubble out of the way.',
  guard: "Claims a deposit and drives another fleet's haulers off it, or knocks their ore loose. Only where fleets meet.",
  forger: "Lays another fleet's scent, out to nothing, so that fleet's haulers follow it. Only a rival fields them.",
};
const RANKS = [1, 2, 3, 4, 5] as ComplexityRank[];

/**
 * Patterns that keep turning up in feedback systems, named the way System Dynamics names them, with
 * where each one shows in the game. Each claim here is backed by a test or a study (see docs/).
 */
const PATTERNS: { name: string; kind: string; what: string; where: string }[] = [
  {
    name: 'Crowding',
    kind: 'Limits to growth',
    what: 'More haulers bring more ore, until they start blocking each other at a deposit, at base or in a tunnel. Past that point each one added brings less.',
    where: 'The Gap, Sandbox',
  },
  {
    name: 'Late news',
    kind: 'Delay',
    what: 'Agents act on what they last saw or heard. When news arrives late, haulers keep heading for ore that is gone and miss ore that has just surfaced. A hauler that found the road blocked keeps going the long way round until it sees the road open again.',
    where: 'Needle Field, Running Dry, Echo Canyon, Shifting Ground, Common Picture',
  },
  {
    name: 'Herding',
    kind: 'Everyone on the same lead',
    what: 'News draws agents to the same place. Unless they can tell where others are already going, one deposit is mobbed while others sit untouched. Radio lets a hauler hear that and choose another.',
    where: 'Needle Field, Sandbox',
  },
  {
    name: 'Tipping point',
    kind: 'Threshold',
    what: 'When the crew clears rubble at least as fast as the canyon caves in, the road holds. A little below that rate, the canyon fills, and once it is full the short way is lost for good.',
    where: 'Shifting Ground: the run report sets clearing capacity against inflow',
  },
  {
    name: 'Moving the problem',
    kind: 'Fixes that fail',
    what: 'Heaping rubble beside the road is less walking for diggers, but the heap is still in the canyon. Two thirds of it ends up moved again.',
    where: 'Shifting Ground, with the Heap drop rule',
  },
  {
    name: 'All at once',
    kind: 'Synchrony',
    what: 'Agents that react to the same condition by the same rule act together. When the road closes, every worker that reaches the face is cut off, and given long enough every one of them digs, crowding a face only a few can work. Thresholds that differ spread them out in time.',
    where: 'All Hands, a closed road',
  },
  {
    name: 'Boom and bust',
    kind: 'Overshoot and collapse',
    what: 'A colony that builds an agent whenever it can afford one outgrows its ore before anything stops it: agents built in the boom live on after the deposits are stripped. It starves down to a few, the deposits grow back, and it booms again. Held below what the ore can feed, it settles, and brings home more.',
    where: 'Boom and Bust',
  },
  {
    name: 'Arms race',
    kind: 'Escalation',
    what: "Each colony answers the other's blows by breeding more guards, which deal more blows. Neither colony means to race. The answer comes a minute or two late, so the two guard counts climb one after the other, and fall back when guards that carry nothing leave a colony short of ore.",
    where: 'Co-evolution',
  },
  {
    name: 'Gridlock',
    kind: 'Deadlock',
    what: 'Two agents meet head-on at a narrow gap. Shuffle lets one yield and try again; Priority gives loaded haulers precedence and is more reliable.',
    where: 'The Gap',
  },
];

/** `n` pips, the first `on` filled. */
function Pips({ on, n = 5 }: { on: number; n?: number }) {
  return (
    <span className="rank-pips" aria-hidden="true">
      {Array.from({ length: n }, (_, k) => (
        <i key={k} className={k < on ? 'on' : ''} />
      ))}
    </span>
  );
}

/** A column the complexity table can sort on: the mission number, the overall rank, or one dimension. */
type SortKey = 'mission' | 'rank' | Dimension;

/** The missions in the table's order: by the chosen column, ties by mission number, reversed when descending. */
function sortRows<T extends { level: (typeof LEVELS)[number]; i: number }>(rows: T[], key: SortKey, desc: boolean): T[] {
  const of = (r: T) =>
    key === 'mission' ? r.i : key === 'rank' ? r.level.complexity.rank : r.level.complexity.profile[key].level;
  const sign = desc ? -1 : 1;
  return [...rows].sort((a, b) => sign * (of(a) - of(b)) || sign * (a.i - b.i));
}

/** What the game is, what shapes a swarm, the ways agents affect each other, and what each mission teaches. */
export function Intro({ current, onPlay, onClose }: Props) {
  const [order, setOrder] = useState<'mission' | 'complexity'>('mission');
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'mission', desc: false });
  const closeBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => closeBtn.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const byRank = LEVELS.map((level, i) => ({ level, i, lesson: LESSONS[level.id] })).sort(
    (a, b) => a.level.complexity.rank - b.level.complexity.rank || a.i - b.i,
  );
  const missions = order === 'complexity' ? byRank : [...byRank].sort((a, b) => a.i - b.i);
  const rows = sortRows(byRank, sort.key, sort.desc);
  const columns: { key: SortKey; name: string }[] = [
    { key: 'mission', name: 'Mission' },
    { key: 'rank', name: 'Rank' },
    ...DIMENSIONS.map((d) => ({ key: d.id, name: d.name })),
  ];
  const sortedBy = columns.find((c) => c.key === sort.key)!.name;
  // Clicking the sorted column reverses it; another column sorts on it from the start: first mission, or simplest.
  const sortOn = (key: SortKey) => setSort((s) => ({ key, desc: s.key === key ? !s.desc : false }));

  return (
    <div className="report-wrap" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <article className="report intro" role="dialog" aria-modal="true" aria-labelledby="intro-title">
        <header className="report-head">
          <div>
            <span className="tag">Introduction</span>
            <h2 id="intro-title">How a swarm gets work done</h2>
          </div>
          <button ref={closeBtn} type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </header>

        <p className="lead">
          No agent here has a plan or sees the whole map, and you cannot steer any of them. You set the rules each one
          follows, then watch what the group does. Every mission isolates one idea from multiagent systems, and the
          run report checks whether your run showed it.
        </p>

        <section>
          <h3>The agents</h3>
          <ul className="roles">
            {ROLE_ORDER.map((r) => (
              <li key={r}>
                <i className={`dot ${r}`} aria-hidden="true" />
                <b>{ROLES[r].name[0].toUpperCase() + ROLES[r].name.slice(1)}s</b>
                <span>{ROLE_JOB[r]}</span>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3>What an agent knows</h3>
          <p className="section-lead">
            Each agent keeps its own picture of the world, and acts on that alone. Nothing tells the whole fleet
            anything at once: what one agent learns reaches another only through a signal.
          </p>
          <div className="ways">
            <div>
              <b>Before the run</b>
              <p>
                Where base is, and on some missions a survey of the rock and the ore. The mission says so when it
                gives one.
              </p>
            </div>
            <div>
              <b>Its own eyes</b>
              <p>
                What it has seen itself: walls, ore, rubble, a road open or closed. This is how its picture mostly
                changes. Ground it has not seen, and was not told of, looks open until it looks. Rubble comes and goes,
                so rubble it has not seen for a while it stops counting on.
              </p>
            </div>
            <div>
              <b>Second-hand</b>
              <p>
                What another agent passed on, by a trail or the radio, including its map, or on Common Picture by the board. It is a snapshot of someone
                else's past: it can be out of date by the time it arrives, so an agent's own eyes win over news of the
                same age, and it doubts rubble it only heard of sooner than rubble it saw.
              </p>
            </div>
          </div>
        </section>

        <section>
          <h3>What shapes what a swarm does</h3>
          <p className="section-lead">
            What the group does comes from three things together: the environment, how the agents are built, and what
            they are for. Change one and the same rules can give a different swarm. On top of those, the outcome is
            sensitive to how connected the agents are, and to time. Every mission has a profile on these five.
          </p>
          <ol className="dims">
            {DIMENSIONS.map((d, k) => (
              <li key={d.id} className={k < 3 ? 'triad' : ''}>
                <b>{d.name}</b>
                <span className="asks">{d.asks}</span>
                <ol className="dim-levels">
                  {d.levels.map((text, lv) => (
                    <li key={lv}>
                      <Pips on={lv + 1} n={3} />
                      <span>{text}</span>
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ol>
        </section>

        <section>
          <h3>Connectivity: how agents affect each other</h3>
          <div className="ways">
            <div>
              <b>Signals</b>
              <p>
                Something made to inform another agent: a scent trail on the ground, a radio call, a beacon relaying it.
                A trail persists and radio is instant, but both exist only to carry news, and the news is always
                second-hand.
              </p>
            </div>
            <div>
              <b>Sharing space</b>
              <p>
                Agents block each other. A rule every agent follows for who gives way, with no one in charge, decides
                whether a crowd flows or jams.
              </p>
            </div>
            <div>
              <b>Stigmergy</b>
              <p>
                One agent's work changes the ground, and the changed ground prompts the next agent's work. No message is
                sent: rubble left where the rock closes in is simply the next job.
              </p>
            </div>
            <div>
              <b>A shared picture</b>
              <p>
                A central store every agent writes to and reads from whenever it can reach it, like a board at base.
                Everyone reads the same picture, but only as fresh as its last upload. Found in human and machine
                systems, not in nature. Only in Common Picture.
              </p>
            </div>
            <div>
              <b>Competition and conflict</b>
              <p>
                Another fleet, with goals of its own. It competes just by taking ore first; it may also get in the way, or
                set out to wreck your work. Nothing is said between the fleets: each only sees what the other does. In Contested
                Ground, Two Fleets and Co-evolution.
              </p>
            </div>
          </div>
        </section>

        <section>
          <h3>From simple to complex</h3>
          <p className="section-lead">
            A mission's rank follows its profile: the further it goes along the five dimensions together, the higher it
            ranks.
          </p>
          <ol className="scale">
            {RANKS.map((r) => {
              const none = !LEVELS.some((l) => l.complexity.rank === r);
              return (
                <li key={r} className={none ? 'planned' : ''}>
                  <Pips on={r} />
                  <b>{COMPLEXITY[r].name}</b>
                  <span>
                    {COMPLEXITY[r].means}
                    {none && ' Coming in later missions.'}
                  </span>
                </li>
              );
            })}
          </ol>
          <div className="profile-table-wrap">
            <table className="profile-table">
              <caption>
                Complexity profiles,{' '}
                {sort.key === 'mission'
                  ? sort.desc
                    ? 'last mission first'
                    : 'in mission order'
                  : `by ${sortedBy.toLowerCase()}, ${sort.desc ? 'complex to simple' : 'simple to complex'}`}
              </caption>
              <thead>
                <tr>
                  {columns.map((c) => (
                    <th
                      key={c.key}
                      scope="col"
                      aria-sort={sort.key === c.key ? (sort.desc ? 'descending' : 'ascending') : undefined}
                    >
                      <button type="button" className="sort-btn" onClick={() => sortOn(c.key)}>
                        {c.name}
                        <span className="sort-mark" aria-hidden="true">
                          {sort.key === c.key ? (sort.desc ? '▼' : '▲') : ''}
                        </span>
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ level, i }) => (
                  <tr key={level.id} aria-current={i === current}>
                    <th scope="row">
                      <span className="mission-no">{i + 1}</span>
                      {level.name}
                    </th>
                    <td>
                      <Pips on={level.complexity.rank} />
                    </td>
                    {DIMENSIONS.map((d) => {
                      const p = level.complexity.profile[d.id];
                      return (
                        <td key={d.id} title={p.note}>
                          <Pips on={p.level} n={3} />
                          <span className="sr">
                            {p.level} of 3. {p.note}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h3>Patterns to watch for</h3>
          <p className="section-lead">
            Shapes of behavior that keep turning up wherever parts feed back on each other, in ant colonies, power grids
            and here. None is written into any agent's rules.
          </p>
          <ul className="patterns">
            {PATTERNS.map((p) => (
              <li key={p.name}>
                <div className="pattern-head">
                  <b>{p.name}</b>
                  <small>{p.kind}</small>
                </div>
                <p>{p.what}</p>
                <p className="where">
                  <span>Watch in:</span> {p.where}
                </p>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <div className="intro-missions-head">
            <h3>The missions</h3>
            <div className="seg" role="group" aria-label="Order missions by">
              <button type="button" aria-pressed={order === 'mission'} onClick={() => setOrder('mission')}>
                Mission order
              </button>
              <button type="button" aria-pressed={order === 'complexity'} onClick={() => setOrder('complexity')}>
                Simple to complex
              </button>
            </div>
          </div>
          <ul className="cards">
            {missions.map(({ level, i, lesson }) => {
              const c = level.complexity;
              return (
                <li key={level.id} className="card" aria-current={i === current}>
                  <div className="card-head">
                    <div>
                      <small>
                        Mission {i + 1}
                        {level.experiment && ' · Experiment'}
                      </small>
                      <b>{level.name}</b>
                    </div>
                    <div className="rank" aria-label={`Complexity ${c.rank} of 5, ${COMPLEXITY[c.rank].name}`}>
                      <Pips on={c.rank} />
                      <span>{COMPLEXITY[c.rank].name}</span>
                    </div>
                  </div>
                  <span className="tag">{lesson.concept}</span>
                  <p>{lesson.idea}</p>
                  {lesson.claim && (
                    <p className="claim">
                      <span>The run report checks:</span> {lesson.claim}
                    </p>
                  )}
                  <dl className="profile" aria-label="Complexity profile">
                    {DIMENSIONS.map((d) => {
                      const p = c.profile[d.id];
                      return (
                        <div key={d.id}>
                          <dt>
                            <Pips on={p.level} n={3} />
                            {d.name}
                            <span className="sr"> {p.level} of 3</span>
                          </dt>
                          <dd>{p.note}</dd>
                        </div>
                      );
                    })}
                  </dl>
                  <button type="button" className="btn" onClick={() => onPlay(i)}>
                    {i === current ? 'Back to this mission' : `Play ${level.name}`}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </article>
    </div>
  );
}

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  catchesPerHauler, GENE,
  ACTIVITY_LABEL, DIG_ACTIVITY_LABEL, MINE, TPS, TRACE_EVERY, activityShares, checkText, clock, debrief, digShares, extraSeeds,
  RESEARCH, allHome, changedSettings, cycles, fleetLetter, judgeScores, lessonFor, observeText, routeOpen, runBaseOf, scoreOf, starsFor, stats, story, variantsFor, player, played, rivalFleet, richPhases,
} from '../sim';
import type { Job } from '../sim/jobs';
import { runJobs } from '../game/replayPool';
import type { DigActivity, Moment, Observed, PairResult, Replay, Sim, Variant, Verdict } from '../sim';
import { pct, pct1, starString } from '../game/format';
import { ACTIVITY_SLOT, ActivityTimeline, FlowChart, GrowthChart, GuardRace, HAULER_KEYS, LureChart, PhasePlot, RoleTimeline, ShareChart, CamoChart, HuntChart, TypeMix, TypeYield } from './Dynamics';

const DIGGER_KEYS: DigActivity[] = ['search', 'dig', 'carry', 'wait'];

interface Props {
  sim: Sim;
  hasNext: boolean;
  onRetry: () => void;
  onNext: () => void;
  onClose: () => void;
}

/** The end-of-run report: what happened, why, and what one different rule would have done. */
export function RunReport({ sim, hasNext, onRetry, onNext, onClose }: Props) {
  const primary = useRef<HTMLButtonElement>(null);
  useEffect(() => primary.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const won = sim.over === 'win';
  const exp = sim.level.experiment;
  const colony = sim.level.growth ? cycles(sim) : null;
  // Evolution holds its colony at one size, so its phase plot follows the make-up instead. Co-evolution's colonies grow and shrink.
  const steady = !!sim.fleets[0].cfg.evolve && !sim.fleets[0].cfg.breed;
  const stars = starsFor(sim);
  const { explored, waitFrac } = stats(sim);
  const lines = useMemo(() => story(sim), [sim]);
  const tips = useMemo(() => debrief(sim), [sim]);
  const perCoat = catchesPerHauler(sim);
  // The player's own rules on new dice, from the what-if replays, drawn behind this run's ore line.
  const [others, setOthers] = useState<Replay[]>([]);
  // On a task-switching mission both activity charts are the same workers, on one scale.
  const workers = sim.agents.filter((a) => a.worker).length;

  return (
    <div className="report-wrap" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <article className="report" role="dialog" aria-modal="true" aria-labelledby="report-title">
        <header className="report-head">
          <div>
            <span className="tag">{sim.level.name} · {exp ? 'experiment results' : 'run report'}</span>
            <h2 id="report-title">{exp ? 'Experiment complete' : won ? 'Quota met' : 'The storm hit first'}</h2>
          </div>
          {!exp && (
            <div className="stars" aria-label={`${stars} of 3 stars`}>
              {starString(stars)}
            </div>
          )}
        </header>

        {sim.level.camo ? (
          <div className="tiles">
            {sim.fleets.map((f) => (
              <Tile
                key={f.id}
                label={f.opponent ? `The rival, with ${sim.agents.filter((a) => a.role === 'guard').length} guards` : `Your colony, ${sim.agents.filter((a) => a.coat === 1).length} of ${sim.agents.filter((a) => a.coat !== null).length} haulers dark`}
                value={`${f.delivered} ore, ${pct1(f.delivered / (sim.fleets.reduce((n, g) => n + g.delivered, 0) || 1))}`}
              />
            ))}
            <Tile label="Slipped past guards unseen" value={`${sim.trace.evaded}`} />
            <Tile label="Caught standing out / while matching" value={`${sim.trace.caught.shown} / ${sim.trace.caught.hidden}`} />
            {perCoat && <Tile label="Catches for each dark / pale hauler" value={`${perCoat.dark.toFixed(1)} / ${perCoat.pale.toFixed(1)}`} />}
            <Tile label="Ore knocked out of your haulers" value={`${sim.fleets[0].lost}`} />
          </div>
        ) : sim.level.lure ? (
          <div className="tiles">
            {sim.fleets.map((f) => (
              <Tile
                key={f.id}
                label={f.opponent ? `The rival, ${sim.agents.filter((a) => a.role === 'forger').length} of them forgers` : 'Your colony'}
                value={`${f.delivered} ore, ${pct1(f.delivered / (sim.fleets.reduce((n, g) => n + g.delivered, 0) || 1))}`}
              />
            ))}
            <Tile label="Led to nothing by a false trail" value={`${sim.trace.misled} times`} />
            <Tile label="Hauler time lost to false trails" value={`${Math.round(sim.trace.lureTicks / TPS / 60)} min`} />
          </div>
        ) : sim.fleets.length > 1 ? (
          <div className="tiles">
            {sim.fleets.map((f) => (
              <Tile
                key={f.id}
                label={f.opponent ? 'The rival' : `${fleetLetter(f.id)}: ${f.name}`}
                value={`${f.delivered} ore, ${pct1(f.delivered / (sim.fleets.reduce((n, g) => n + g.delivered, 0) || 1))}`}
              />
            ))}
            <Tile label="Mapped, by both" value={pct(explored)} />
          </div>
        ) : exp && sim.level.growth ? (
          <div className="tiles">
            <Tile label="Ore home" value={String(player(sim).delivered)} />
            <Tile label="Colony at its peak" value={String(colony!.peak)} />
            <Tile label="Booms" value={String(colony!.booms)} />
            <Tile label="Ore left in the deposits" value={String(Math.round(sim.trace.growth[sim.trace.growth.length - 1]?.ground ?? 0))} />
          </div>
        ) : exp && sim.level.endsMinedOut ? (
          <div className="tiles">
            <Tile label="All the ore home" value={allHome(sim) ? `at ${clock(sim.tick)}` : 'not by the storm'} />
            <Tile label="Ore home" value={String(player(sim).delivered)} />
            <Tile label="Most agents stuck at once" value={String(sim.peakStuck)} />
            <Tile label="Agent time waiting" value={pct(waitFrac)} />
          </div>
        ) : exp ? (
          <div className="tiles">
            <Tile label="Short way open" value={pct(routeOpen(sim))} />
            <Tile label="Ore home" value={String(player(sim).delivered)} />
            <Tile label="Rubble fallen" value={`${sim.trace.fell} in ${sim.trace.caveIns} cave-ins`} />
            <Tile label="Rubble moved" value={String(sim.trace.moved)} />
          </div>
        ) : (
          <div className="tiles">
            <Tile label="Ore home" value={`${player(sim).delivered} / ${sim.quota}`} />
            <Tile label={won ? 'Finished at' : 'Ran for'} value={clock(sim.tick)} />
            <Tile label="Mapped" value={pct(explored)} />
            <Tile label="Agent time waiting" value={pct(waitFrac)} />
          </div>
        )}

        {exp && (
          <section>
            <h3>The question</h3>
            <p className="question">{exp.question}</p>
            <ul className="story">
              {exp.look.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <h3>What happened</h3>
          <ul className="story">
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </section>

        <Lesson sim={sim} />

        {sim.fleets[0].cfg.breed && (
          <section>
            <h3>Each colony's guards, over time</h3>
            <GuardRace sim={sim} />
          </section>
        )}

        {sim.fleets[0].cfg.evolve && (
          <>
            <section>
              <h3>{sim.fleets[0].cfg.breed ? "Your colony's make-up, over time" : "The colony's make-up, over time"}</h3>
              <TypeMix sim={sim} />
            </section>
            <section>
              <h3>{sim.fleets[0].cfg.breed ? 'Ore each of your haulers brought home, light against heavy' : 'Ore each hauler brought home, light against heavy'}</h3>
              <TypeYield sim={sim} />
            </section>
            {sim.fleets[0].cfg.breed &&
              sim.fleets.slice(1).map((fl) => (
                <Fragment key={fl.id}>
                  <section>
                    <h3>The rival colony's make-up, over time</h3>
                    <TypeMix sim={sim} fleet={fl.id} />
                  </section>
                  <section>
                    <h3>Ore each of the rival's haulers brought home, light against heavy</h3>
                    <TypeYield sim={sim} fleet={fl.id} />
                  </section>
                </Fragment>
              ))}
          </>
        )}

        {sim.level.growth && (
          <>
            <section>
              <h3>The colony and its ore, over time</h3>
              <GrowthChart sim={sim} />
            </section>
            <section>
              <h3>{steady ? "The colony's make-up against its ore" : 'The colony against its ore'}</h3>
              <PhasePlot sim={sim} makeup={steady} />
            </section>
          </>
        )}

        {sim.level.switching && (
          <section>
            <h3>Hauling and digging, over time</h3>
            <RoleTimeline sim={sim} />
          </section>
        )}

        {sim.level.camo && (
          <section>
            <h3>Your share of the field, over time</h3>
            <ShareChart sim={sim} />
            <h3>Your haulers and the guards, over time</h3>
            <CamoChart sim={sim} />
            <h3>What the guards were looking for, over time</h3>
            <HuntChart sim={sim} />
          </section>
        )}

        {sim.level.lure && (
          <section>
            <h3>Your share of the field, over time</h3>
            <ShareChart sim={sim} />
            <h3>False trails, over time</h3>
            <LureChart sim={sim} />
          </section>
        )}

        <section>
          <h3>{sim.level.route ? 'Ore home, and the short way, over time' : 'Ore home over time'}</h3>
          <OreChart sim={sim} others={others} />
        </section>

        {sim.trace.faultStock.length > 1 && (
          <section>
            <h3>The canyon as a stock: rubble in, rubble out</h3>
            <FlowChart sim={sim} />
          </section>
        )}

        <section>
          <h3>{workers ? "Where the workers' time went, while hauling" : "Where the haulers' time went"}</h3>
          <ActivityTimeline sim={sim} series={sim.trace.haulerSeries} keys={HAULER_KEYS} slot={ACTIVITY_SLOT} label={ACTIVITY_LABEL} who={workers ? 'workers' : 'haulers'} total={workers || undefined} />
          <ActivityBar sim={sim} />
        </section>

        {digShares(sim).length > 0 && (
          <section>
            <h3>{workers ? "Where the workers' time went, while digging" : "Where the diggers' time went"}</h3>
            <ActivityTimeline sim={sim} series={sim.trace.diggerSeries} keys={DIGGER_KEYS} slot={DIG_SLOT} label={DIG_ACTIVITY_LABEL} who={workers ? 'workers' : 'diggers'} total={workers || undefined} />
            <DigBar sim={sim} />
          </section>
        )}

        <section>
          <h3>Each deposit</h3>
          <DepositTable sim={sim} />
        </section>

        <section>
          <h3>Same map, what-if replays</h3>
          <WhatIf sim={sim} onMine={setOthers} />
        </section>

        <section>
          <h3>{exp ? 'What to try next' : 'What to try'}</h3>
          <ul className="story">
            {tips.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>

        <div className="btns">
          <button ref={primary} type="button" className="btn primary" onClick={onRetry}>
            {exp ? 'Run again' : 'Try again'}
          </button>
          {won && hasNext && (
            <button type="button" className="btn" onClick={onNext}>
              Next mission
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            Look at the map
          </button>
        </div>
      </article>
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="tile">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

// ---------------------------------------------------------------- the lesson

const VERDICT_TAG: Record<Verdict, string> = { shown: 'Shown', against: 'Went the other way', even: 'Too close to call' };
/** Tags for a check made on the run itself, with nothing to compare. */
const OBSERVED_TAG: Record<Verdict, string> = { shown: 'Shown', against: 'Not shown', even: 'Could not tell' };

/**
 * What the mission teaches, and whether this run showed it: the run's opening rules against the other
 * side of the mission's claim, on the same map and dice, then on new dice. The runs go to Web Workers
 * (src/game/replayPool.ts), so the page stays responsive.
 */
function Lesson({ sim }: { sim: Sim }) {
  const found = useMemo(() => lessonFor(sim), [sim]);
  const seeds = useMemo(() => extraSeeds(sim), [sim]);
  const [here, setHere] = useState<PairResult | null>(null);
  const [more, setMore] = useState<PairResult[]>([]);
  const [seen, setSeen] = useState<Observed | null>(null);
  const [seenMore, setSeenMore] = useState<Observed[]>([]);

  // A claim about the run itself: this run, then the same rules on new dice.
  useEffect(() => {
    setSeen(null);
    setSeenMore([]);
    const observe = found?.lesson.observe;
    if (!observe) return;
    // The run itself needs no replay, unless rules changed mid-run.
    const own = !!sim.changes;
    if (!own) setSeen(observe.of(sim));
    const jobs: Job[] = [...(own ? [sim.seed] : []), ...seeds].map((seed) => ({ kind: 'observe', seed }));
    return runJobs(runBaseOf(sim), jobs, (i, r) => {
      if (r.kind !== 'observe') return;
      if (own && i === 0) setSeen(r.observed);
      else setSeenMore((prev) => [...prev, r.observed]);
    });
  }, [sim, found, seeds]);

  useEffect(() => {
    setHere(null);
    setMore([]);
    if (!found?.side) return;
    const { lesson, side } = found;
    // Same seed first. The run itself is the player's side, unless rules changed mid-run.
    const jobs: Job[] = [
      { kind: 'pair', seed: sim.seed, withMine: !!sim.changes },
      ...seeds.map((seed): Job => ({ kind: 'pair', seed, withMine: true })),
    ];
    return runJobs(runBaseOf(sim), jobs, (i, r) => {
      if (r.kind !== 'pair') return;
      const result = judgeScores(lesson, side, r.mine ?? scoreOf(lesson, sim), r.other);
      if (i === 0) setHere(result);
      else setMore((prev) => [...prev, result]);
    });
  }, [sim, found, seeds]);

  if (!found) return null;
  const { lesson, side } = found;
  const done = more.length === seeds.length;
  const changed = side ? changedSettings(sim.level, player(sim).startCfg, side.patch) : [];
  const changedText = changed.length ? changed.join(', ').replace(/, ([^,]*)$/, ' and $1') : 'no settings';
  return (
    <section className="lesson">
      <h3>What this mission teaches</h3>
      <p className="lesson-idea">
        <b>{lesson.concept}.</b> {lesson.idea}
      </p>
      {side && lesson.measure && (
        <div className={`lesson-check${here ? ` v-${here.verdict}` : ''}`}>
          <div className="lesson-head">
            <span className="lesson-claim">{lesson.claim}</span>
            <span className="lesson-tag">{here ? VERDICT_TAG[here.verdict] : 'Checking…'}</span>
          </div>
          {here && (
            <ul className="story">
              {checkText(lesson, side, here, done ? more : []).map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          )}
          <p className="note">
            {done
              ? `Measured on ${lesson.measure.name}. The comparison changes ${changedText}; the ${seeds.length} new-dice pairs show whether this run was typical.`
              : `Running the comparison: ${(here ? 1 : 0) + more.length} of ${1 + seeds.length} pairs`}
          </p>
        </div>
      )}
      {lesson.observe && (
        <div className={`lesson-check${seen ? ` v-${seen.verdict}` : ''}`}>
          <div className="lesson-head">
            <span className="lesson-claim">{lesson.claim}</span>
            <span className="lesson-tag">{seen ? OBSERVED_TAG[seen.verdict] : 'Checking…'}</span>
          </div>
          {seen && (
            <ul className="story">
              {observeText(lesson, seen, seenMore.length === seeds.length ? seenMore : []).map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          )}
          <p className="note">
            {seenMore.length === seeds.length
              ? `Looked for in the run itself: ${lesson.observe.name}. The ${seeds.length} runs on new dice, with your rules, show whether this run was typical.`
              : `Checking new dice: ${seenMore.length} of ${seeds.length} runs`}
          </p>
        </div>
      )}
      <Research id={sim.level.id} />
    </section>
  );
}

/** What the research says about the mission's idea, each finding with its sources. */
function Research({ id }: { id: string }) {
  const findings = RESEARCH[id];
  if (!findings?.length) return null;
  return (
    <div className="research">
      <h4>In the research</h4>
      <ul>
        {findings.map((f) => (
          <li key={f.text}>
            <p>{f.text}</p>
            <ul className="sources">
              {f.sources.map((src) => (
                <li key={src.url}>
                  {src.authors} ({src.year}).{' '}
                  <a href={src.url} target="_blank" rel="noreferrer">
                    {src.title}
                  </a>
                  . <i>{src.where}</i>.
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------- ore over time

const MOMENT_SHOWN: Moment['kind'][] = [
  'found', 'known', 'first-ore', 'emptied', 'surfaced', 'deadlock', 'planted', 'dug', 'opened', 'closed', 'cave-in', 'knock',
];
/** Past this many moments of one kind, the moment lane leaves that kind out. */
const MOST_OF_A_KIND = 20;
/** How a kind of moment left off the lane is named in the chart's note. */
const MOMENT_NAME: Partial<Record<Moment['kind'], string>> = {
  knock: 'knocks', emptied: 'deposits running empty', found: 'finds', known: 'deposits first heard of', 'first-ore': 'first loads home',
  surfaced: 'deposits surfacing', deadlock: 'deadlocks', 'cave-in': 'cave-ins', opened: 'times the short way opened', closed: 'times it closed',
};
const CW = 640;
const CH = 210;
const PAD = { l: 34, r: 12, t: 12, b: 34 };

/** Ore delivered against the clock, with the quota as a reference line and key moments on a lane below. */
function OreChart({ sim, others }: { sim: Sim; others: Replay[] }) {
  const series = sim.trace.delivered;
  // Some moments come by the hundred (knocks where guards breed, a deposit that grows back running empty again):
  // past a few they would fill the lane, so a kind that common is counted instead.
  const count = new Map<Moment['kind'], number>();
  for (const m of sim.trace.moments) count.set(m.kind, (count.get(m.kind) ?? 0) + 1);
  const crowded = MOMENT_SHOWN.filter((k) => (count.get(k) ?? 0) > MOST_OF_A_KIND);
  const moments = sim.trace.moments.filter((m) => MOMENT_SHOWN.includes(m.kind) && !crowded.includes(m.kind));
  const quota = sim.quota > 0;
  const otherMax = Math.max(0, ...others.map((r) => r.delivered));
  const rival = rivalFleet(sim)?.series ?? null;
  const yMax = Math.max(sim.quota, ...sim.fleets.map((f) => f.delivered), otherMax, 1) * 1.08;
  const x = (t: number) => PAD.l + (t / sim.limit) * (CW - PAD.l - PAD.r);
  const y = (v: number) => CH - PAD.b - (v / yMax) * (CH - PAD.t - PAD.b);
  const line = (vals: number[], end: number) =>
    vals.map((v, i) => `${x(Math.min(i * TRACE_EVERY, end)).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const pts = line(series, sim.tick);
  // A replay that ended early (a win) holds its total to the end of the axis, so all lines compare at any time.
  const at = (r: Replay, i: number) => r.series[Math.min(i, r.series.length - 1)];
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const onMove = (e: ReactPointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * CW;
    const t = ((px - PAD.l) / (CW - PAD.l - PAD.r)) * sim.limit;
    const i = Math.round(t / TRACE_EVERY);
    setHover(i >= 0 && i < series.length ? i : null);
  };
  const ht = hover != null ? Math.min(hover * TRACE_EVERY, sim.tick) : 0;
  const near = hover != null ? moments.filter((m) => Math.abs(m.t - ht) <= 25) : [];
  // A label every 1, 2, 5 or 10 minutes, whichever keeps to 8 or fewer, so they never run together.
  const step = 600 * ([1, 2, 5, 10].find((m) => sim.limit / (600 * m) <= 8) ?? 10);
  const minutes = Array.from({ length: Math.floor(sim.limit / step) + 1 }, (_, k) => k * step);
  const top = quota ? sim.quota : Math.max(10, Math.ceil(Math.max(player(sim).delivered, otherMax) / 10) * 10);
  const spread = others.length ? others.map((r) => r.delivered).concat(player(sim).delivered) : [];
  const lo = Math.min(...spread);
  const hi = Math.max(...spread);
  const yTicks = [0, Math.round(top / 2), top];
  // Where each rich deposit ran out, on runs with several fleets: the stretches the report compares.
  const phases = richPhases(sim);
  const phase = hover != null ? phases.find((p) => ht >= p.from && ht < p.to) ?? phases[phases.length - 1] : null;
  const phaseOre = phase ? phase.delivered.reduce((a, b) => a + b, 0) : 0;

  return (
    <div className="chart">
      <svg
        ref={svgRef} viewBox={`0 0 ${CW} ${CH}`} role="img"
        aria-label={`Ore delivered over time: ${player(sim).delivered}${quota ? ` of ${sim.quota}` : ''} by ${clock(sim.tick)}`}
        onPointerMove={onMove} onPointerLeave={() => setHover(null)}
      >
        {yTicks.map((v) => (
          <g key={v}>
            <line className="grid" x1={PAD.l} x2={CW - PAD.r} y1={y(v)} y2={y(v)} />
            {v > 0 && <text className="axis" x={PAD.l - 6} y={y(v) + 4} textAnchor="end">{v}</text>}
          </g>
        ))}
        {minutes.map((t) => (
          <text key={t} className="axis" x={x(t)} y={CH - PAD.b + 14} textAnchor="middle">{clock(t)}</text>
        ))}
        {quota && (
          <>
            <line className="quota" x1={PAD.l} x2={CW - PAD.r} y1={y(sim.quota)} y2={y(sim.quota)} />
            <text className="axis" x={CW - PAD.r} y={y(sim.quota) - 5} textAnchor="end">quota {sim.quota}</text>
          </>
        )}
        {others.map((r, k) => (
          <polyline key={k} className="ghost" points={line(r.series, r.tick)} />
        ))}
        {rival && <polyline className="rival-series" points={line(rival, sim.tick)} />}
        {played(sim).slice(1).map((f) => (
          <polyline key={f.id} className="fleet-series" points={line(f.series, sim.tick)} />
        ))}
        <polyline className="series" points={pts} />
        <circle className="series-end" cx={x(sim.tick)} cy={y(player(sim).delivered)} r={4} />
        {/* Each rich deposit running out, as a dashed line with how many are left. */}
        {/* Labels step down a row each, so deposits that run out close together stay readable. */}
        {phases.slice(1).map((p, k) => (
          <g key={p.from}>
            <line className="phase-mark" x1={x(p.from)} x2={x(p.from)} y1={PAD.t} y2={CH - PAD.b} />
            <text className="axis phase-label" x={x(p.from) - 3} y={PAD.t + 8 + k * 11} textAnchor="end">
              {p.left ? `${p.left} rich left` : 'none left'}
            </text>
          </g>
        ))}
        {/* Key moments, as ticks on a lane under the axis. */}
        {moments.map((m, k) => (
          <line
            key={k} className={`moment${near.includes(m) ? ' on' : ''}`}
            x1={x(m.t)} x2={x(m.t)} y1={CH - PAD.b + 20} y2={CH - PAD.b + 28}
          />
        ))}
        {hover != null && <line className="cross" x1={x(ht)} x2={x(ht)} y1={PAD.t} y2={CH - PAD.b} />}
      </svg>
      {sim.level.route && <RoadStrip sim={sim} x={x} />}
      <ul className="legend-row">
        <li><i className="s1" /> this run</li>
        {rival && <li><i className="rival-key" /> the rival fleet's ore</li>}
        {played(sim).slice(1).map((f) => (
          <li key={f.id}><i className="fleet-key" /> {f.name}'s ore</li>
        ))}
        <li><i className="ghost-key" /> your rules on new dice{sim.level.random ? ' and new maps' : ''}{others.length ? ` (${others.length})` : ', running…'}</li>
      </ul>
      {others.length > 0 && (
        <p className="spread">
          Same rules, {spread.length} runs: <b>{lo}</b> to <b>{hi}</b> ore home
          {quota && !sim.level.random && <>, {spread.filter((v) => v >= sim.quota).length} of {spread.length} met the quota</>}
          {sim.level.route && (
            <>
              , short way open {pct(Math.min(routeOpen(sim), ...others.map((r) => r.open)))} to{' '}
              {pct(Math.max(routeOpen(sim), ...others.map((r) => r.open)))} of the run
            </>
          )}
          .{' '}
          {hi - lo > Math.max(4, 0.2 * hi)
            ? 'That is a wide spread: read this run as one draw, not as what these rules always do.'
            : hi - lo > Math.max(4, 0.1 * hi)
              ? 'The runs vary a little, so read this run as typical of these rules, not exact.'
              : 'The runs agree closely, so this run is a fair picture of these rules.'}
        </p>
      )}
      <div className="chart-read" aria-live="polite">
        {hover != null ? (
          <>
            <b>{series[hover]} ore</b> at {clock(ht)}
            {others.length > 0 && (
              <> · new dice {Math.min(...others.map((r) => at(r, hover)))}–{Math.max(...others.map((r) => at(r, hover)))}</>
            )}
            {sim.level.route && sim.trace.route[hover] !== undefined && (
              <> · short way {sim.trace.route[hover] <= sim.level.route.open ? 'open' : 'closed'}</>
            )}
            {phase && phaseOre > 0 && (
              <> · {phase.left ? `${phase.left} rich deposit${phase.left === 1 ? '' : 's'} left` : 'no rich ore left'}: you took {pct(phase.delivered[0] / phaseOre)} of the {phaseOre} ore brought home in this stretch</>
            )}
            {near.map((m, k) => (
              <span key={k}> · {m.text}</span>
            ))}
          </>
        ) : (
          <span>Hover the chart to read it{moments.length > 0 ? '. Ticks under the time axis mark key moments' : ''}{phases.length ? '; dashed lines mark each rich deposit running out' : ''}{crowded.length ? `. Too many to mark, so left off: ${crowded.map((k) => `${count.get(k)} ${MOMENT_NAME[k] ?? k}`).join(', ')}` : ''}.</span>
        )}
      </div>
      {moments.length > 0 && (
        <details>
          <summary>Every key moment ({moments.length})</summary>
          <ol className="moments">
            {moments.map((m, k) => (
              <li key={k}>
                <time>{clock(m.t)}</time> {m.text}
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}

/** A strip under the ore chart, on the same time axis: filled where the short way was open. */
function RoadStrip({ sim, x }: { sim: Sim; x: (t: number) => number }) {
  const r = sim.level.route!;
  const v = sim.trace.route;
  const spans: [number, number][] = [];
  for (let i = 0; i < v.length; i++) {
    if (v[i] > r.open) continue;
    const t0 = i * TRACE_EVERY;
    const t1 = Math.min((i + 1) * TRACE_EVERY, sim.tick);
    const last = spans[spans.length - 1];
    if (last && last[1] === t0) last[1] = t1;
    else spans.push([t0, t1]);
  }
  return (
    <div className="road">
      <svg viewBox={`0 0 ${CW} 16`} role="img" aria-label={`The short way was open ${pct(routeOpen(sim))} of the run`}>
        <rect className="road-closed" x={x(0)} y={2} width={x(sim.tick) - x(0)} height={12} rx={2} />
        {spans.map(([a, b]) => (
          <rect key={a} className="road-open" x={x(a)} y={2} width={Math.max(1, x(b) - x(a))} height={12} />
        ))}
      </svg>
      <ul className="legend-row">
        <li>
          <i className="s3" /> short way open
        </li>
        <li>
          <i className="road-key" /> {sim.level.switching ? 'closed: there is no other way through' : 'closed: haulers go the long way round'}
        </li>
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------- hauler time

const DIG_SLOT: Record<DigActivity, string> = { search: 's1', dig: 's2', carry: 's3', wait: 's4' };

function ActivityBar({ sim }: { sim: Sim }) {
  return <StackBar shares={activityShares(sim)} slot={ACTIVITY_SLOT} label={ACTIVITY_LABEL} />;
}

function DigBar({ sim }: { sim: Sim }) {
  return <StackBar shares={digShares(sim)} slot={DIG_SLOT} label={DIG_ACTIVITY_LABEL} />;
}

/** One stacked bar of time shares, with a legend that names every part. */
function StackBar<K extends string>({
  shares, slot, label,
}: { shares: { key: K; share: number }[]; slot: Record<K, string>; label: Record<K, string> }) {
  return (
    <div className="activity">
      <div className="stack" role="img" aria-label={shares.map((a) => `${pct(a.share)} ${label[a.key]}`).join(', ')}>
        {shares.map((a) =>
          a.share > 0.004 ? (
            <i key={a.key} className={slot[a.key]} style={{ flexGrow: a.share }} title={`${pct(a.share)} ${label[a.key]}`}>
              {a.share >= 0.08 ? pct(a.share) : ''}
            </i>
          ) : null,
        )}
      </div>
      <ul className="legend-row">
        {shares.map((a) => (
          <li key={a.key}>
            <i className={slot[a.key]} />
            <b>{pct(a.share)}</b> {label[a.key]}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------- deposits

function DepositTable({ sim }: { sim: Sim }) {
  const when = (t: number) => (t >= 0 ? clock(t) : '—');
  const HOW = { radio: 'radio', trail: 'trail', 'saw it': 'saw it', survey: 'survey', board: 'board', '': '' };
  return (
    <div className="table-scroll">
      <table className="deps">
        <thead>
          <tr>
            <th>Deposit</th>
            <th>Ore</th>
            <th>Spotted</th>
            <th>A hauler knew</th>
            <th>First ore home</th>
            <th>Ran out</th>
            <th>Brought home</th>
          </tr>
        </thead>
        <tbody>
          {sim.trace.deposits.filter((d) => !d.dropped).map((d) => (
            <tr key={d.id}>
              <td>
                ({d.x},{d.y}){d.surfaced > 0 && <small> surfaced {clock(d.surfaced)}</small>}
              </td>
              <td>{d.amt0}</td>
              <td>{d.seen >= 0 ? `${clock(d.seen)} ${d.seenBy}${d.bare ? ', empty' : ''}` : 'never'}</td>
              <td>{d.known >= 0 ? `${clock(d.known)} ${HOW[d.knownHow]}` : '—'}</td>
              <td>{when(d.firstOre)}</td>
              <td>{when(d.emptied)}</td>
              <td>{d.delivered}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- what if

/**
 * Finished replays for each run, kept while the run is on screen: closing the report and opening it again shows
 * them at once, not after running them all again. Keyed by the run, so a new run starts empty.
 */
const kept = new WeakMap<Sim, { rows: Row[]; mine: Replay[] }>();

interface Row {
  v: Variant;
  mine: boolean;
  here?: Replay;
  more: Replay[];
}

/**
 * Replays each alternative, a run per browser task so the page stays
 * responsive. Same seed first (the true counterfactual), then a few new seeds to show luck.
 */
function WhatIf({ sim, onMine }: { sim: Sim; onMine: (runs: Replay[]) => void }) {
  const variants = useMemo(() => [MINE, ...variantsFor(sim)], [sim]);
  const seeds = useMemo(() => extraSeeds(sim), [sim]);
  const [rows, setRows] = useState<Row[]>(() => variants.map((v, i) => ({ v, mine: i === 0, more: [] })));
  const total = variants.length * (1 + seeds.length);
  const [done, setDone] = useState(0);
  // Bumped by "Run the replays again": the effect below drops what it kept and runs them afresh.
  const [again, setAgain] = useState(0);

  useEffect(() => {
    const saved = kept.get(sim);
    if (saved) {
      setRows(saved.rows);
      setDone(total);
      onMine(saved.mine);
      return;
    }
    // Start clean whenever the replays (re)start, so results never stack up.
    setRows(variants.map((v, i) => ({ v, mine: i === 0, more: [] })));
    setDone(0);
    onMine([]);
    // Same seed first for every row (the true counterfactual), then the new seeds. Rows fill in as replays finish,
    // each in its own place, whatever order they finish in.
    const where: [number, number][] = [];
    variants.forEach((_, i) => where.push([i, sim.seed]));
    variants.forEach((_, i) => seeds.forEach((seed) => where.push([i, seed])));
    const jobs: Job[] = where.map(([i, seed]) => ({ kind: 'replay', variant: variants[i], seed, mine: i === 0 }));
    const mineMore: (Replay | undefined)[] = seeds.map(() => undefined);
    let count = 0;
    let local: Row[] = variants.map((v, i) => ({ v, mine: i === 0, more: [] }));
    const started = performance.now();
    return runJobs(runBaseOf(sim), jobs, (k, res) => {
      if (res.kind !== 'replay') return;
      const r = res.replay;
      const [i, seed] = where[k];
      if (i === 0 && seed !== sim.seed) {
        mineMore[seeds.indexOf(seed)] = r;
        onMine(mineMore.filter((m): m is Replay => !!m));
      }
      const put = (prev: Row[]) =>
        prev.map((row, j) => (j !== i ? row : seed === sim.seed ? { ...row, here: r } : { ...row, more: [...row.more, r] }));
      local = put(local);
      setRows(put);
      setDone(++count);
      if (count === jobs.length) kept.set(sim, { rows: local, mine: mineMore.filter((m): m is Replay => !!m) });
      if (import.meta.env.DEV && count === jobs.length)
        console.info(`What-if replays: ${jobs.length} in ${((performance.now() - started) / 1000).toFixed(1)} s`);
    });
    // total follows from variants and seeds; again only restarts the effect.
  }, [sim, variants, seeds, onMine, again]);

  const max =Math.max(sim.quota, ...rows.map((r) => r.here?.delivered ?? 0)) || 1;
  // What the table measures: with several fleets, the player's share of all ore; on other experiments,
  // how long the short way stayed open; otherwise, wins.
  // With a rival too, the measure is the player's share of all the ore.
  // Colonies that breed guards share their rules (the rival follows yours), so most rows change both alike and the
  // share stays near half: there the measure is the ore your colony brought home, which shows what guards cost.
  const breeds = !!sim.fleets[0].cfg.breed;
  const multi = sim.fleets.length > 1 && !breeds;
  const exp = multi || !!sim.level.experiment;
  // A growing colony's experiment has no road: there the measure is ore home, as a share of the most any replay brought.
  // An open-ended run that ends once the field is mined out (Free Play, Sandbox): the measure is how soon all the
  // ore was home. A replay the storm ended first counts as taking the whole run.
  const byTime = !multi && !!sim.level.experiment && !!sim.level.endsMinedOut;
  const doneAt = (r: Replay) => (r.over === 'done' && r.tick < sim.limit ? r.tick : sim.limit);
  const byOre = !multi && !!sim.level.experiment && !sim.level.route && !byTime;
  // A colony that evolves: the measure is its make-up at the end, its mean hauler type from light to heavy.
  const byType = !!sim.fleets[0].cfg.evolve && !breeds;
  const heaviest = GENE.types - 1;
  const typeWord = (v: number) => (v < 0.75 ? 'mostly light' : v < 1.5 ? 'mixed, lighter' : v < 2.25 ? 'mixed, heavier' : 'mostly heavy');
  const oreTop = Math.max(1, ...rows.flatMap((r) => [r.here?.delivered ?? 0, ...r.more.map((m) => m.delivered)]));
  // For byTime the bar is the time taken, out of the whole run, and the rank puts the soonest first.
  const measure = (r: Replay) =>
    multi ? r.share : byType ? (r.endType || 0) / heaviest : byTime ? doneAt(r) / sim.limit : byOre ? r.delivered / oreTop : r.open;
  const rank = byTime ? (r: Row) => (r.here ? -doneAt(r.here) : -Infinity) : exp ? (r: Row) => (r.here ? measure(r.here) : -1) : score;
  // Rows keep their place while replays come in, then sort best first once every bar is known.
  const sorted = rows.every((r) => r.here) && !byType ? [rows[0], ...rows.slice(1).sort((a, b) => rank(b) - rank(a))] : rows;
  const random = sim.level.random;
  const avg = (rs: Replay[]) =>
    byType
      ? `mean type ${(rs.reduce((n, r) => n + (r.endType || 0), 0) / (rs.length || 1)).toFixed(1)}`
      : byTime
      ? `all home in ${rs.filter((r) => doneAt(r) < sim.limit).length} of ${rs.length}; ${clock(rs.reduce((n, r) => n + doneAt(r), 0) / (rs.length || 1))}`
      : byOre ? `${Math.round(rs.reduce((n, r) => n + r.delivered, 0) / (rs.length || 1))} ore` : pct(rs.reduce((n, r) => n + measure(r), 0) / (rs.length || 1));
  const word = multi ? 'of all ore' : 'open';
  return (
    <div className="whatif">
      <p className="note">
        Each row reruns this {random ? 'map' : 'mission'} from the rules you started with, changing the setting or settings named in the row. The bar is the same
        map and the same dice as your run, so any difference comes from those changes. The last column reruns it {seeds.length} more
        times with new dice{random ? ' on new random maps' : ''}, to show whether the result was luck.
        {multi && (rivalFleet(sim)
          ? ' The measure is your share of all the ore both fleets brought home.'
          : ' Each change is to your fleet (A); the other fleets keep the rules they started with. The measure is your share of all the ore every fleet brought home.')}
        {breeds && ' The rival breeds by the same rules as your colony, so each change applies to both colonies (a passive rival apart). The measure is the ore your colony brought home.'}
        {sim.changes > 0 && ' You changed rules mid-run, so "Your rules" replays your opening rules and may not match what you watched.'}
      </p>
      <div className="wi-rows" role="table" aria-label="What-if replays">
        <div className="wi-row wi-headrow" role="row">
          <span role="columnheader">Change</span>
          <span role="columnheader">{byType ? `Mean type at the end (0 light, ${heaviest} heavy), this map and dice` : byTime ? 'Time to bring all the ore home, this map and dice' : multi ? 'Share of all ore, this map and dice' : exp && !byOre ? 'Short way open, this map and dice' : 'Ore home, this map and dice'}</span>
          <span role="columnheader">Result</span>
          <span role="columnheader">{byType ? `Mean type, ${seeds.length} more runs` : byTime ? `All home, ${seeds.length} more runs` : multi ? `Share, ${seeds.length} more runs` : byOre ? `Ore home, ${seeds.length} more runs` : exp ? `Open, ${seeds.length} more runs` : `Wins, ${seeds.length} more runs`}</span>
        </div>
        {sorted.map((row) => (
          <div key={row.v.label} className={`wi-row${row.mine ? ' mine' : ''}`} role="row">
            <span role="cell">{row.v.label}</span>
            <span role="cell" className="wi-bar">
              {row.here &&
                (exp ? (
                  <i style={{ width: `${measure(row.here) * 100}%` }} />
                ) : (
                  <>
                    <i style={{ width: `${(row.here.delivered / max) * 100}%` }} />
                    <em style={{ left: `${(sim.quota / max) * 100}%` }} aria-hidden="true" />
                  </>
                ))}
            </span>
            <span role="cell">
              {!row.here
                ? '…'
                : byType
                  ? `${(row.here.endType || 0).toFixed(1)}, ${typeWord(row.here.endType || 0)}; ${row.here.delivered} ore`
                  : byTime
                  ? doneAt(row.here) < sim.limit
                    ? `all home at ${clock(row.here.tick)}`
                    : `${row.here.delivered} ore by the storm`
                  : byOre
                  ? `${row.here.delivered} ore`
                  : exp
                  ? `${pct(measure(row.here))} ${word}, ${row.here.delivered} ore`
                  : row.here.over === 'win'
                    ? `won at ${clock(row.here.tick)}`
                    : `lost, ${row.here.delivered} ore`}
            </span>
            <span role="cell">
              {row.more.length < seeds.length
                ? '…'
                : exp
                  ? `${avg(row.more)} on average`
                  : `${row.more.filter((r) => r.over === 'win').length} of ${seeds.length}`}
            </span>
          </div>
        ))}
      </div>
      {done < total ? (
        <p className="note">
          Running replays: {done} of {total}
        </p>
      ) : (
        <button
          type="button" className="btn" onClick={() => { kept.delete(sim); setAgain((n) => n + 1); }}
          title="Run every what-if replay again. They use the same dice, so they come out the same unless the game has changed."
        >
          Run the replays again
        </button>
      )}
    </div>
  );
}

/** Wins first, sooner wins higher; then losses by ore home. */
const score = (r: Row) => (!r.here ? -1 : r.here.over === 'win' ? 1e6 - r.here.tick : r.here.delivered);

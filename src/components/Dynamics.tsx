import { useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { GENE, ROLES, TPS, TRACE_EVERY, clock, dryDeposits, faultFlows, fleetLetter } from '../sim';
import type { Activity, Fleet, GrowthSample, Role, Sim } from '../sim';
import { pct } from '../game/format';

// Charts of how the run moved over time, rather than what it added up to. They share the ore chart's
// width and time axis, so a moment lines up across every chart in the report.
const CW = 640;
const PAD = { l: 34, r: 12, t: 10, b: 22 };
/** Samples per second of run time. */
const PER_S = TPS / TRACE_EVERY;

/** What a hauler can be doing, in the order the activity charts stack it, and each one's colour slot. */
export const HAULER_KEYS: Activity[] = ['search', 'lead', 'ore', 'wait'];
export const ACTIVITY_SLOT: Record<Activity, string> = { search: 's1', lead: 's2', ore: 's3', wait: 's4' };

const tickOf = (sim: Sim, k: number) => Math.min(k * TRACE_EVERY, sim.tick);

/** The time axis and a crosshair that reports which sample the pointer is over. */
function useTimeAxis(sim: Sim, n: number) {
  const [hover, setHover] = useState<number | null>(null);
  const x = (t: number) => PAD.l + (t / sim.limit) * (CW - PAD.l - PAD.r);
  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * CW;
    const k = Math.round((((px - PAD.l) / (CW - PAD.l - PAD.r)) * sim.limit) / TRACE_EVERY);
    setHover(k >= 0 && k < n ? k : null);
  };
  const minutes = Array.from({ length: Math.floor(sim.limit / (60 * TPS)) + 1 }, (_, k) => k * 60 * TPS);
  const step = minutes.length > 9 ? 2 : 1;
  return { hover, x, onMove, onLeave: () => setHover(null), minutes: minutes.filter((_, i) => i % step === 0) };
}

function Axis({ h, x, minutes, yTicks, y }: { h: number; x: (t: number) => number; minutes: number[]; yTicks: number[]; y: (v: number) => number }) {
  return (
    <>
      {yTicks.map((v) => (
        <g key={v}>
          <line className="grid" x1={PAD.l} x2={CW - PAD.r} y1={y(v)} y2={y(v)} />
          <text className="axis" x={PAD.l - 6} y={y(v) + 4} textAnchor="end">{v}</text>
        </g>
      ))}
      {minutes.map((t) => (
        <text key={t} className="axis" x={x(t)} y={h - 6} textAnchor={x(t) > CW - PAD.r - 12 ? 'end' : 'middle'}>{clock(t)}</text>
      ))}
    </>
  );
}

/** A tidy top for an axis: 1, 2 or 5 times a power of ten. */
function niceTop(v: number) {
  const m = Math.max(1, v);
  const p = 10 ** Math.floor(Math.log10(m));
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((f) => f * p).find((c) => c >= m)!;
}


/** Plain names for the settings a player can change mid-run, for the change markers. */
const SETTING_NAMES: Record<string, string> = {
  comm: 'communication', crew: 'the crew', policy: 'right of way', threshold: 'the digging threshold', spread: 'the threshold spread',
  gap: 'the switch-back gap', evolve: 'mutation or the fade', growth: "the colony's growth", range: 'radio range', hops: 'relay hops',
  memory: 'trail memory', curiosity: 'scout curiosity', drop: 'the drop rule', pileLimit: 'the pile limit', contest: 'how haulers meet the rival',
  dark: 'the share of dark coats',
};

/** A small mark at the top of a chart wherever the player changed the rules mid-run; hover it to see what changed. */
function ChangeMarks({ sim, x, h }: { sim: Sim; x: (t: number) => number; h: number }) {
  return (
    <>
      {sim.changeLog.map((c, i) => (
        <g key={i} className="change-mark">
          <title>{`${clock(c.t)}: you changed ${c.keys.map((k) => SETTING_NAMES[k] ?? k).join(', ')}`}</title>
          <line x1={x(c.t)} x2={x(c.t)} y1={PAD.t} y2={h - PAD.b} />
          <path d={`M${x(c.t) - 4},${PAD.t - 6} h8 l-4,6 z`} />
        </g>
      ))}
    </>
  );
}

/** Room a dry deposit's label needs beside its line. */
const DRY_LABEL = 60;

/**
 * Hidden in Plain Sight: a dashed line where each rich deposit ran dry, as the report's ore chart draws them, named in
 * the margin above the plot. A label goes left of its line, or right where that would run into the one before; with
 * room on neither side the line stands alone, and hovering still names it.
 */
function DryMarks({ sim, x, h }: { sim: Sim; x: (t: number) => number; h: number }) {
  let taken = PAD.l;
  return (
    <>
      {dryDeposits(sim).map((d) => {
        const px = x(d.t);
        const side = px - DRY_LABEL >= taken ? 'end' : px >= taken && px + DRY_LABEL <= CW ? 'start' : null;
        if (side) taken = side === 'end' ? px : px + DRY_LABEL;
        return (
          <g key={d.place}>
            <title>{`${clock(d.t)}: the ${d.place} deposit, on ${d.ground}, ran dry`}</title>
            <line className="phase-edge" x1={px} x2={px} y1={PAD.t} y2={h - PAD.b} />
            <line className="phase-mark" x1={px} x2={px} y1={PAD.t} y2={h - PAD.b} />
            {side && <text className="axis phase-label" x={px + (side === 'end' ? -3 : 3)} y={PAD.t - 3} textAnchor={side}>{d.place} dry</text>}
          </g>
        );
      })}
    </>
  );
}

/** For a chart's readout: the rich deposit that ran dry about the moment hovered, if one did. */
const dryNote = (sim: Sim, t: number) =>
  dryDeposits(sim).filter((d) => Math.abs(d.t - t) <= 2 * TPS).map((d) => ` · the ${d.place} deposit, on ${d.ground}, ran dry`).join('');

// ---------------------------------------------------------------- stock and flow

/**
 * The fault zone as a stock with an inflow and an outflow: rubble lying in it, how fast it falls in,
 * and how fast diggers carry it out. Where the outflow runs below the inflow, rubble builds up.
 */
export function FlowChart({ sim, compact }: { sim: Sim; compact?: boolean }) {
  const stock = sim.trace.faultStock;
  const n = stock.length;
  const { hover, x, onMove, onLeave, minutes } = useTimeAxis(sim, n);
  if (n < 2) return null;
  const { inflow, outflow, fellAll, outAll, meanIn, capacity, ratio, peakK, emptyShare } = faultFlows(sim);
  const last = n - 1;

  const ks = samples(n, compact);
  const H1 = compact ? 90 : 120;
  const H2 = compact ? 90 : 120;
  const sTop = niceTop(Math.max(...stock));
  const fTop = niceTop(Math.max(...inflow, ...outflow));
  const y1 = (v: number) => H1 - PAD.b - (v / sTop) * (H1 - PAD.t - PAD.b);
  const y2 = (v: number) => H2 - PAD.b - (v / fTop) * (H2 - PAD.t - PAD.b);
  const line = (vals: number[], y: (v: number) => number) => ks.map((k) => `${x(tickOf(sim, k)).toFixed(1)},${y(vals[k]).toFixed(1)}`).join(' ');
  const area = `${x(0)},${y1(0)} ${line(stock, y1)} ${x(tickOf(sim, n - 1))},${y1(0)}`;

  const ht = hover != null ? tickOf(sim, hover) : 0;
  return (
    <div className="chart flow">
      {!compact && (<>
      <div className="tiles">
        <div className="tile">
          <span>Falling in, on average</span>
          <b>{Math.round(meanIn)}<small>/min ({fellAll} in all)</small></b>
        </div>
        <div className="tile">
          <span>Crew's clearing capacity</span>
          <b>{capacity > 0 ? Math.round(capacity) : '—'}<small>{capacity > 0 ? '/min with rubble to spare' : ' never had rubble to spare'}</small></b>
        </div>
        <div className="tile">
          <span>Capacity ÷ inflow</span>
          <b>{ratio > 0 ? ratio.toFixed(2) : '—'}</b>
        </div>
        <div className="tile">
          <span>Most rubble in the canyon</span>
          <b>{stock[peakK]} <small>at {clock(tickOf(sim, peakK))}</small></b>
        </div>
      </div>
      <p className="note">
        {fellAll === 0
          ? 'Nothing fell into the canyon this run.'
          : capacity === 0
            ? `Diggers carried out ${outAll} of the ${fellAll} units that fell in. Rubble never piled up enough to show how fast this crew can clear.`
            : `Rubble fell in at ${Math.round(meanIn)} a minute on average, in bursts. While there was rubble to spare, this crew carried out ${Math.round(capacity)} a minute${
                ratio >= 1
                  ? ': at least the average collapse, so the canyon drains between bursts'
                  : ratio >= 0.85
                    ? ': a little under the average collapse, so a run of cave-ins can get ahead of it and close the road for a while'
                    : ': well under the average collapse, so rubble builds up and the road closes for longer and longer'
              }. Across many runs, crews at 1.0 or more held the road open at least nine-tenths of the time toward the end of the run. The canyon was empty ${pct(emptyShare)} of the time; then diggers can only carry out what falls in, which is keeping up, not a limit.`}
      </p>
      </>)}
      <svg viewBox={`0 0 ${CW} ${H1}`} role="img" aria-label={`Rubble in the canyon over time, ending at ${stock[last]} units`} onPointerMove={onMove} onPointerLeave={onLeave}>
        <Axis h={H1} x={x} minutes={minutes} yTicks={[0, sTop / 2, sTop]} y={y1} />
        <polygon className="stock-area" points={area} />
        <polyline className="series" points={line(stock, y1)} />
        {hover != null && <line className="cross" x1={x(ht)} x2={x(ht)} y1={PAD.t} y2={H1 - PAD.b} />}
      </svg>
      <svg viewBox={`0 0 ${CW} ${H2}`} role="img" aria-label={`Rubble falling in and carried out, units a minute. On average ${Math.round(meanIn)} fell in a minute; the crew carried out up to ${Math.round(capacity)}.`} onPointerMove={onMove} onPointerLeave={onLeave}>
        <Axis h={H2} x={x} minutes={minutes} yTicks={[0, fTop / 2, fTop]} y={y2} />
        <polyline className="flow-in" points={line(inflow, y2)} />
        <polyline className="flow-out" points={line(outflow, y2)} />
        {hover != null && <line className="cross" x1={x(ht)} x2={x(ht)} y1={PAD.t} y2={H2 - PAD.b} />}
      </svg>
      <ul className="legend-row">
        <li><i className="s1" /> rubble lying in the canyon (units, top)</li>
        <li><i className="s2" /> falling in (units a minute)</li>
        <li><i className="s3" /> carried out by diggers (units a minute)</li>
      </ul>
      <div className="chart-read" aria-live="polite">
        {hover != null ? (
          <>
            <b>{clock(ht)}</b> · {stock[hover]} units in the canyon · falling in {Math.round(inflow[hover])}/min · carried out {Math.round(outflow[hover])}/min
          </>
        ) : (
          <span>{compact ? `Now: ${stock[last]} units in the canyon. ` : ''}Hover either chart to read it. Where the green line runs below the orange one, rubble is building up.</span>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- activity over time

/**
 * How many agents were doing each thing, over the run, stacked. Totals hide what this shows: convoys,
 * jams that come and go, a fleet that runs out of leads.
 */
export function ActivityTimeline<K extends string>({
  sim, series, keys, slot, label, who, total, compact,
}: { sim: Sim; series: Record<K, number>[]; keys: K[]; slot: Record<K, string>; label: Record<K, string>; who: string; total?: number; compact?: boolean }) {
  const n = series.length;
  const { hover, x, onMove, onLeave, minutes } = useTimeAxis(sim, n);
  if (n < 2) return null;
  // The scale is the whole group. Where agents switch task, that is every worker, not however many were
  // on this task at the start (none were digging then).
  const count = total ?? (Math.max(0, ...series.map((r) => keys.reduce((a, k) => a + r[k], 0))) || 1);
  // Smoothed over 5 s, so single steps in and out of a state do not turn the chart to noise.
  const half = Math.floor((5 * PER_S) / 2);
  const smooth = (k: number, key: K) => {
    let sum = 0;
    let m = 0;
    for (let j = Math.max(0, k - half); j <= Math.min(n - 1, k + half); j++, m++) sum += series[j][key];
    return sum / m;
  };
  const ks = samples(n, compact);
  const vals = ks.map((k) => keys.map((key) => smooth(k, key)));
  const H = compact ? 110 : 140;
  const y = (v: number) => H - PAD.b - (v / count) * (H - PAD.t - PAD.b);
  const bands = keys.map((_, b) => {
    const top = vals.map((v, i) => `${x(tickOf(sim, ks[i])).toFixed(1)},${y(v.slice(0, b + 1).reduce((a, c) => a + c, 0)).toFixed(1)}`);
    const bottom = vals.map((v, i) => `${x(tickOf(sim, ks[i])).toFixed(1)},${y(v.slice(0, b).reduce((a, c) => a + c, 0)).toFixed(1)}`).reverse();
    return [...top, ...bottom].join(' ');
  });
  const ht = hover != null ? tickOf(sim, hover) : 0;
  return (
    <div className="chart timeline">
      <svg viewBox={`0 0 ${CW} ${H}`} role="img" aria-label={`How many of the ${count} ${who} were doing each thing, over the run`} onPointerMove={onMove} onPointerLeave={onLeave}>
        <Axis h={H} x={x} minutes={minutes} yTicks={[0, count]} y={y} />
        {bands.map((pts, b) => (
          <polygon key={keys[b]} className={`band ${slot[keys[b]]}`} points={pts} />
        ))}
        <ChangeMarks sim={sim} x={x} h={H} />
        {hover != null && <line className="cross" x1={x(ht)} x2={x(ht)} y1={PAD.t} y2={H - PAD.b} />}
      </svg>
      {/* In the report the bar below carries the legend; on its own, the chart needs one. */}
      {compact && (
        <ul className="legend-row">
          {keys.map((k) => (
            <li key={k}><i className={slot[k]} /> {label[k]}</li>
          ))}
        </ul>
      )}
      <div className="chart-read" aria-live="polite">
        {hover != null ? (
          <>
            <b>{clock(ht)}</b>
            {keys.map((k) => (
              <span key={k}> · {series[hover][k]} {label[k]}</span>
            ))}
          </>
        ) : compact ? (
          <span>Now: {keys.map((k) => `${series[n - 1][k]} ${label[k]}`).join(' · ')}. Hover to read back.</span>
        ) : (
          <span>How many of the {count} {who} were doing each thing, moment by moment. Hover to read it; the bar below adds it up.</span>
        )}
      </div>
    </div>
  );
}

/**
 * Workers switching task (All Hands): how many were hauling and how many digging, moment by moment, whatever
 * each was doing within its task. Shaded where the road was shut, over the bands; a dashed line at each rockfall, marked where
 * it closed the road.
 */
export function RoleTimeline({ sim, compact }: { sim: Sim; compact?: boolean }) {
  const haul = sim.trace.haulerSeries;
  const dig = sim.trace.diggerSeries;
  const n = Math.min(haul.length, dig.length);
  const { hover, x, onMove, onLeave, minutes } = useTimeAxis(sim, n);
  if (n < 2) return null;
  const sum = (r: Record<string, number> | undefined) => (r ? Object.values(r).reduce((a, b) => a + b, 0) : 0);
  const rows = Array.from({ length: n }, (_, k) => ({ dig: sum(dig[k]), haul: sum(haul[k]) }));
  const count = Math.max(1, ...rows.map((r) => r.dig + r.haul));
  const ks = samples(n, compact);
  const H = compact ? 110 : 150;
  const y = (v: number) => H - PAD.b - (v / count) * (H - PAD.t - PAD.b);
  const pts = (lo: (k: number) => number, hi: (k: number) => number) => {
    const top = ks.map((k) => `${x(tickOf(sim, k)).toFixed(1)},${y(hi(k)).toFixed(1)}`);
    const bottom = ks.map((k) => `${x(tickOf(sim, k)).toFixed(1)},${y(lo(k)).toFixed(1)}`).reverse();
    return [...top, ...bottom].join(' ');
  };
  // Stretches with the road shut, from the route samples.
  const open = sim.level.route?.open ?? Infinity;
  const shut: [number, number][] = [];
  // Laid out as the ore chart's road strip lays it out, so the two line up.
  for (let k = 0; k < sim.trace.route.length; k++) {
    if (sim.trace.route[k] <= open) continue;
    const t0 = k * TRACE_EVERY;
    const t1 = Math.min((k + 1) * TRACE_EVERY, sim.tick);
    const last = shut[shut.length - 1];
    if (last && last[1] === t0) last[1] = t1;
    else shut.push([t0, t1]);
  }
  const falls = sim.falls.filter((f) => f.t <= sim.tick);
  const ht = hover != null ? tickOf(sim, hover) : 0;
  const shutAt = (t: number) => shut.some(([a, b]) => t >= a && t < b);
  return (
    <div className="chart timeline">
      <svg viewBox={`0 0 ${CW} ${H}`} role="img" aria-label={`How many of the ${count} workers were hauling and how many digging, over the run`} onPointerMove={onMove} onPointerLeave={onLeave}>
        <Axis h={H} x={x} minutes={minutes} yTicks={[0, count]} y={y} />
        <polygon className="band s2" points={pts(() => 0, (k) => rows[k].dig)} />
        <polygon className="band s3" points={pts((k) => rows[k].dig, (k) => rows[k].dig + rows[k].haul)} />
        {/* Over the bands: every worker is hauling or digging, so they fill the chart. */}
        {shut.map(([a, b]) => (
          <rect key={a} className="shut-span" x={x(a)} y={PAD.t} width={Math.max(1, x(b) - x(a))} height={H - PAD.t - PAD.b} />
        ))}
        {falls.map((f, i) => (
          <g key={i}>
            <line className="phase-mark" x1={x(f.t)} x2={x(f.t)} y1={PAD.t} y2={H - PAD.b} />
            {f.closes && <text className="axis" x={x(f.t) + 3} y={PAD.t + 9}>road shut</text>}
          </g>
        ))}
        <ChangeMarks sim={sim} x={x} h={H} />
        {hover != null && <line className="cross" x1={x(ht)} x2={x(ht)} y1={PAD.t} y2={H - PAD.b} />}
      </svg>
      <ul className="legend-row">
        <li><i className="s3" /> hauling</li>
        <li><i className="s2" /> digging</li>
        <li><i className="shut-key" /> road shut</li>
        <li><i className="fall-key" /> rockfall</li>
      </ul>
      <div className="chart-read" aria-live="polite">
        {hover != null ? (
          <>
            <b>{clock(ht)}</b>
            <span> · {rows[hover].haul} hauling · {rows[hover].dig} digging{shutAt(ht) ? ' · road shut' : ''}</span>
          </>
        ) : compact ? (
          <span>Now: {rows[n - 1].haul} hauling · {rows[n - 1].dig} digging{(sim.trace.route[sim.trace.route.length - 1] ?? 0) > open ? ' · road shut' : ''}. Hover to read back.</span>
        ) : (
          <span>Every worker is either hauling or digging, whatever it is doing within that task. Watch the digging rise after each fall that shuts the road, and fall away once it opens. Hover to read it.</span>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- a colony that grows

/** Band colours for the agent types, bottom up. */
const POP_BANDS: { role: Role; cls: string }[] = [
  { role: 'hauler', cls: 's3' },
  { role: 'scout', cls: 's1' },
  { role: 'digger', cls: 's2' },
  { role: 'guard', cls: 's4' },
];

/**
 * A colony that grows and dies (Level.growth): how many agents of each type were alive, over the run, and
 * below it the ore that fed them, in the ground and in store. Where the colony outgrows the ore, it overshoots.
 */
export function GrowthChart({ sim, compact }: { sim: Sim; compact?: boolean }) {
  const g = sim.trace.growth;
  const n = g.length;
  const { hover, x, onMove, onLeave, minutes } = useTimeAxis(sim, n);
  if (n < 2) return null;
  const bands = POP_BANDS.filter((b) => g.some((s) => (s.pop[b.role] ?? 0) > 0));
  const total = (k: number) => bands.reduce((a, b) => a + (g[k].pop[b.role] ?? 0), 0);
  const ks = samples(n, compact);
  const H1 = compact ? 110 : 150;
  const H2 = compact ? 90 : 120;
  const pTop = niceTop(Math.max(...g.map((_, k) => total(k))));
  const oTop = niceTop(Math.max(...g.map((s) => Math.max(s.ground + s.buried, s.store))));
  const y1 = (v: number) => H1 - PAD.b - (v / pTop) * (H1 - PAD.t - PAD.b);
  const y2 = (v: number) => H2 - PAD.b - (v / oTop) * (H2 - PAD.t - PAD.b);
  const below = (k: number, j: number) => bands.slice(0, j).reduce((a, b) => a + (g[k].pop[b.role] ?? 0), 0);
  const band = (j: number) => {
    const top = ks.map((k) => `${x(tickOf(sim, k)).toFixed(1)},${y1(below(k, j + 1)).toFixed(1)}`);
    const bottom = ks.map((k) => `${x(tickOf(sim, k)).toFixed(1)},${y1(below(k, j)).toFixed(1)}`).reverse();
    return [...top, ...bottom].join(' ');
  };
  const line = (v: (k: number) => number) => ks.map((k) => `${x(tickOf(sim, k)).toFixed(1)},${y2(v(k)).toFixed(1)}`).join(' ');
  const hasBuried = g.some((s) => s.buried > 0);
  const ht = hover != null ? tickOf(sim, hover) : 0;
  const h = hover != null ? g[hover] : null;
  const last = g[n - 1];
  const peak = Math.max(...g.map((_, k) => total(k)));
  return (
    <div className="chart growth">
      <svg viewBox={`0 0 ${CW} ${H1}`} role="img" aria-label={`Living agents of each type over the run, at most ${peak}`} onPointerMove={onMove} onPointerLeave={onLeave}>
        <Axis h={H1} x={x} minutes={minutes} yTicks={[0, pTop / 2, pTop]} y={y1} />
        {bands.map((b, j) => (
          <polygon key={b.role} className={`band ${b.cls}`} points={band(j)} />
        ))}
        {hover != null && <line className="cross" x1={x(ht)} x2={x(ht)} y1={PAD.t} y2={H1 - PAD.b} />}
      </svg>
      <svg viewBox={`0 0 ${CW} ${H2}`} role="img" aria-label="Ore in the ground and in store over the run" onPointerMove={onMove} onPointerLeave={onLeave}>
        <Axis h={H2} x={x} minutes={minutes} yTicks={[0, oTop / 2, oTop]} y={y2} />
        <polyline className="flow-ground" points={line((k) => g[k].ground)} />
        {hasBuried && <polyline className="flow-buried" points={line((k) => g[k].buried)} />}
        <polyline className="flow-store" points={line((k) => g[k].store)} />
        {hover != null && <line className="cross" x1={x(ht)} x2={x(ht)} y1={PAD.t} y2={H2 - PAD.b} />}
      </svg>
      <ul className="legend-row">
        {bands.map((b) => (
          <li key={b.role}><i className={b.cls} /> {ROLES[b.role].name}s</li>
        ))}
        <li><i className="ground-key" /> ore in the ground</li>
        {hasBuried && <li><i className="buried-key" /> ore still buried</li>}
        <li><i className="store-key" /> ore in store</li>
      </ul>
      <div className="chart-read" aria-live="polite">
        {h ? (
          <>
            <b>{clock(ht)}</b>
            <span>
              {' · '}
              {bands.map((b) => `${h.pop[b.role] ?? 0} ${ROLES[b.role].name}s`).join(' · ')} · {Math.round(h.ground)} ore in the ground
              {hasBuried ? ` · ${h.buried} buried` : ''} · {Math.floor(h.store)} in store · {h.born} born, {h.aged + h.starved} died so far
            </span>
          </>
        ) : compact ? (
          <span>
            Now: {bands.map((b) => `${last.pop[b.role] ?? 0} ${ROLES[b.role].name}s`).join(' · ')} · {Math.round(last.ground)} ore in the ground ·{' '}
            {Math.floor(last.store)} in store. Hover to read back.
          </span>
        ) : (
          <span>
            {last.born} born, {last.aged} died of age, {last.starved} of hunger. The colony peaked at {peak}. Ore home pays for
            births, every agent eats, and the ore in the ground is what all of it comes from. Hover to read it.
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * The colony against its ore: each point is one moment of the run, with the ore in the ground across and the
 * colony's size up. A colony that settles winds into a point; one that overshoots swings out in a loop; one that
 * collapses falls to the floor. Evolution holds the colony at one size, so there the upright axis is what does
 * change, its haulers' average type (`makeup`).
 */
export function PhasePlot({ sim, makeup }: { sim: Sim; makeup?: boolean }) {
  const g = sim.trace.growth;
  const [hover, setHover] = useState<number | null>(null);
  if (g.length < 2) return null;
  const size = (s: GrowthSample) => Object.values(s.pop).reduce((a, b) => a + (b ?? 0), 0);
  const meanType = (s: GrowthSample) => (s.genes ?? []).reduce((a, n, i) => a + n * i, 0) / Math.max(1, (s.genes ?? []).reduce((a, n) => a + n, 0));
  const pop = g.map(makeup ? meanType : size);
  const W = 320;
  const H = 240;
  const P = { l: makeup ? 48 : 34, r: 12, t: 10, b: 30 };
  const xTop = niceTop(Math.max(...g.map((s) => s.ground)));
  const yTop = makeup ? GENE.types - 1 : niceTop(Math.max(...pop));
  const yMarks: [number, string][] = makeup ? GENE.names.map((name, i) => [i, name]) : [0, yTop / 2, yTop].map((v) => [v, String(v)]);
  const x = (v: number) => P.l + (v / xTop) * (W - P.l - P.r);
  const y = (v: number) => H - P.b - (v / yTop) * (H - P.t - P.b);
  const pts = g.map((s, k) => `${x(s.ground).toFixed(1)},${y(pop[k]).toFixed(1)}`).join(' ');
  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const py = ((e.clientY - r.top) / r.height) * H;
    let best = -1;
    let d = 400;
    g.forEach((s, k) => {
      const dd = (x(s.ground) - px) ** 2 + (y(pop[k]) - py) ** 2;
      if (dd < d) [best, d] = [k, dd];
    });
    setHover(best >= 0 ? best : null);
  };
  const last = g.length - 1;
  return (
    <div className="chart phase">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${makeup ? "Average hauler type" : "Colony size"} against ore in the ground, over the run`} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        {yMarks.map(([v, name]) => (
          <g key={`y${v}`}>
            <line className="grid" x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} />
            <text className="axis" x={P.l - 6} y={y(v) + 4} textAnchor="end">{name}</text>
          </g>
        ))}
        {[0, xTop / 2, xTop].map((v) => (
          <text key={`x${v}`} className="axis" x={x(v)} y={H - P.b + 14} textAnchor="middle">{v}</text>
        ))}
        <text className="axis" x={(P.l + W - P.r) / 2} y={H - 4} textAnchor="middle">ore in the ground</text>
        <text className="axis" x={P.l + 4} y={P.t + 9}>{makeup ? 'average hauler' : 'agents'}</text>
        <polyline className="phase-path" points={pts} />
        <circle className="phase-start" cx={x(g[0].ground)} cy={y(pop[0])} r={4} />
        <circle className="phase-end" cx={x(g[last].ground)} cy={y(pop[last])} r={4} />
        {hover != null && <circle className="phase-hover" cx={x(g[hover].ground)} cy={y(pop[hover])} r={5} />}
      </svg>
      <ul className="legend-row">
        <li><i className="phase-start-key" /> start</li>
        <li><i className="phase-end-key" /> end</li>
      </ul>
      <div className="chart-read" aria-live="polite">
        {hover != null ? (
          <>
            <b>{clock(tickOf(sim, hover))}</b>
            <span> · {makeup ? `average hauler ${GENE.names[Math.round(pop[hover])]} (${pop[hover].toFixed(1)} of ${GENE.types - 1})` : `${pop[hover]} agents`} · {Math.round(g[hover].ground)} ore in the ground</span>
          </>
        ) : (
          <span>
            The run as a path: ore across, {makeup ? 'the average hauler, light to heavy,' : 'agents'} up.
            {makeup && ' The colony stays the same size throughout; what changes is its make-up.'} Hover a point to see when it was.
          </span>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- a colony that evolves


/** Sample indices to draw: every one, or, when `thin`, about 300 spread over the run so far (for the live strip). */
function samples(n: number, thin?: boolean): number[] {
  const step = thin ? Math.max(1, Math.ceil(n / 300)) : 1;
  const out: number[] = [];
  for (let k = 0; k < n; k += step) out.push(k);
  if (out[out.length - 1] !== n - 1) out.push(n - 1);
  return out;
}

/** The near ore's fade, as a shaded span from when it starts to when it has slowed to its least (Evolve.fade). */
function FadeSpan({ sim, x, h }: { sim: Sim; x: (t: number) => number; h: number }) {
  const e = sim.fleets[0].cfg.evolve;
  if (!e?.fade || e.fade * TPS > sim.limit) return null;
  const a = e.fade * TPS;
  const b = Math.min(sim.limit, (e.fade + e.fadeFor) * TPS);
  return (
    <g>
      <rect className="fade-span" x={x(a)} y={PAD.t} width={Math.max(1, x(b) - x(a))} height={h - PAD.t - PAD.b} />
      <line className="phase-mark" x1={x(a)} x2={x(a)} y1={PAD.t} y2={h - PAD.b} />
      <text className="axis" x={x(a) + 3} y={PAD.t + 9}>near ore fades</text>
    </g>
  );
}

/** One fleet's hauler types and ore by type at a sample: the player's from the sample itself, another's from byFleet. */
const mixOf = (s: GrowthSample, fleet: number) => (fleet ? (s.byFleet?.[fleet] ?? {}) : s) as { genes?: number[]; oreBy?: number[] };

/** A colony's make-up over time: its haulers by type, stacked, heavy at the bottom and light on top. */
export function TypeMix({ sim, compact, fleet = 0 }: { sim: Sim; compact?: boolean; fleet?: number }) {
  const g = sim.trace.growth.map((s) => mixOf(s, fleet));
  const n = g.length;
  const { hover, x, onMove, onLeave, minutes } = useTimeAxis(sim, n);
  if (n < 2 || !g[n - 1].genes) return null;
  const types = g[n - 1].genes!.length;
  const ks = samples(n, compact);
  const count = (k: number, i: number) => g[k].genes?.[i] ?? 0;
  const below = (k: number, i: number) => {
    let v = 0;
    for (let j = types - 1; j > i; j--) v += count(k, j);
    return v;
  };
  const top = niceTop(Math.max(...ks.map((k) => below(k, -1))));
  const H = compact ? 110 : 150;
  const y = (v: number) => H - PAD.b - (v / top) * (H - PAD.t - PAD.b);
  const band = (i: number) => {
    const hi = ks.map((k) => `${x(tickOf(sim, k)).toFixed(1)},${y(below(k, i) + count(k, i)).toFixed(1)}`);
    const lo = ks.map((k) => `${x(tickOf(sim, k)).toFixed(1)},${y(below(k, i)).toFixed(1)}`).reverse();
    return [...hi, ...lo].join(' ');
  };
  const mean = (k: number) => {
    const t = below(k, -1);
    return t ? g[k].genes!.reduce((a, c, i) => a + c * i, 0) / t : 0;
  };
  const ht = hover != null ? tickOf(sim, hover) : 0;
  return (
    <div className={`chart timeline${fleet ? ' rival' : ''}`}>
      <svg viewBox={`0 0 ${CW} ${H}`} role="img" aria-label="The colony's haulers by type over the run, from light to heavy" onPointerMove={onMove} onPointerLeave={onLeave}>
        <Axis h={H} x={x} minutes={minutes} yTicks={[0, top]} y={y} />
        {Array.from({ length: types }, (_, i) => (
          <polygon key={i} className={`band t${i}`} points={band(i)} />
        ))}
        <FadeSpan sim={sim} x={x} h={H} />
        {!fleet && <ChangeMarks sim={sim} x={x} h={H} />}
        {hover != null && <line className="cross" x1={x(ht)} x2={x(ht)} y1={PAD.t} y2={H - PAD.b} />}
      </svg>
      <ul className="legend-row">
        {GENE.names.slice(0, types).map((l, i) => (
          <li key={l}><i className={`t${i}`} /> {l}{i === 0 ? ' (carries 1, quick)' : i === types - 1 ? ' (carries 4, slow)' : ''}</li>
        ))}
      </ul>
      <div className="chart-read" aria-live="polite">
        {hover != null && g[hover]?.genes ? (
          <>
            <b>{clock(ht)}</b>
            <span> · {GENE.names.slice(0, types).map((l, i) => `${count(hover, i)} ${l}`).join(' · ')} · mean type {mean(hover).toFixed(1)} of {types - 1}</span>
          </>
        ) : (
          <span>{compact ? `Now: ${GENE.names.slice(0, types).map((l, i) => `${count(n - 1, i)} ${l}`).join(' · ')}. Hover to read back.` : 'The haulers alive at each moment, by type. A newborn takes after a hauler whose ore came home lately, so the type bringing home the most grows. Hover to read it.'}</span>
        )}
      </div>
    </div>
  );
}

/** Fewer haulers of a kind than this, and the light-against-heavy chart leaves that kind's line out. */
const FEWEST_TO_MEASURE = 3;

/**
 * Ore each hauler brought home a minute, for the light haulers (the lighter half of the types) and the heavy ones,
 * over the minute up to each moment. Where the lines cross, the colony's make-up starts to turn.
 */
export function TypeYield({ sim, compact, fleet = 0 }: { sim: Sim; compact?: boolean; fleet?: number }) {
  const g = sim.trace.growth.map((s) => mixOf(s, fleet));
  const n = g.length;
  const { hover, x, onMove, onLeave, minutes } = useTimeAxis(sim, n);
  const W = 60 * PER_S;
  if (n <= W || !g[n - 1].oreBy) return null;
  const types = g[n - 1].genes!.length;
  const half = types / 2;
  const rate = (k: number, lo: number, hi: number) => {
    if (k < W || !g[k].oreBy || !g[k - W].oreBy) return NaN;
    let ore = 0, haulers = 0;
    for (let i = lo; i < hi; i++) {
      ore += g[k].oreBy![i] - g[k - W].oreBy![i];
      haulers += ((g[k].genes![i] ?? 0) + (g[k - W].genes![i] ?? 0)) / 2;
    }
    // With only a hauler or two of a kind, one load or one birth swings the rate from 0 to 3: too few to measure.
    return haulers >= FEWEST_TO_MEASURE ? ore / haulers : NaN;
  };
  const ks = samples(n, compact).filter((k) => k >= W);
  const series = [
    { key: 'light', cls: 'yield-light', of: (k: number) => rate(k, 0, half) },
    { key: 'heavy', cls: 'yield-heavy', of: (k: number) => rate(k, half, types) },
  ];
  const all = ks.flatMap((k) => series.map((s) => s.of(k))).filter((v) => !Number.isNaN(v));
  const top = niceTop(Math.max(1, ...all));
  const H = compact ? 100 : 140;
  const y = (v: number) => H - PAD.b - (v / top) * (H - PAD.t - PAD.b);
  // One polyline per stretch with a value: a gap with too few haulers stays a gap, not a straight line across it.
  const runs = (of: (k: number) => number) => {
    const out: string[][] = [[]];
    for (const k of ks) {
      const v = of(k);
      if (Number.isNaN(v)) { if (out[out.length - 1].length) out.push([]); continue; }
      out[out.length - 1].push(`${x(tickOf(sim, k)).toFixed(1)},${y(v).toFixed(1)}`);
    }
    return out.filter((r) => r.length).map((r) => r.join(' '));
  };
  const end = ks[ks.length - 1];
  const ht = hover != null ? tickOf(sim, hover) : 0;
  const read = (k: number) => series.map((s) => `${s.key} ${Number.isNaN(s.of(k)) ? '–' : s.of(k).toFixed(1)}`).join(' · ');
  // Direct labels at the ends of the lines, kept apart.
  const labels = series.map((s) => ({ s, v: s.of(end) })).filter((l) => !Number.isNaN(l.v));
  labels.sort((a, b) => b.v - a.v);
  let last = -Infinity;
  const placed = labels.map((l) => {
    const py = Math.max(y(l.v) + 4, last + 11);
    last = py;
    return { ...l, py };
  });
  return (
    <div className={`chart timeline${fleet ? ' rival' : ''}`}>
      <svg viewBox={`0 0 ${CW} ${H}`} role="img" aria-label="Ore each light and each heavy hauler brought home a minute, over the run" onPointerMove={onMove} onPointerLeave={onLeave}>
        <Axis h={H} x={x} minutes={minutes} yTicks={[0, top]} y={y} />
        <FadeSpan sim={sim} x={x} h={H} />
        {series.flatMap((s) => runs(s.of).map((pts, i) => (
          <polyline key={`${s.key}${i}`} className={`series ${s.cls}`} points={pts} />
        )))}
        {placed.map((l) => (
          <text key={l.s.key} className="axis end-label" x={Math.min(x(tickOf(sim, end)) + 4, CW - 40)} y={l.py}>{l.s.key}</text>
        ))}
        {!fleet && <ChangeMarks sim={sim} x={x} h={H} />}
        {hover != null && <line className="cross" x1={x(ht)} x2={x(ht)} y1={PAD.t} y2={H - PAD.b} />}
      </svg>
      <ul className="legend-row">
        <li><i className="t0" /> light haulers (light and lean): ore each a minute</li>
        <li><i className="t3" /> heavy haulers (sturdy and heavy)</li>
      </ul>
      <div className="chart-read" aria-live="polite">
        {hover != null && hover >= W ? (
          <>
            <b>{clock(ht)}</b>
            <span> · {read(hover)} ore each a minute</span>
          </>
        ) : (
          <span>{compact ? `Last minute: ${read(end)} ore each.` : `Ore each hauler brought home a minute, over the minute before. When the light line climbs above the heavy one, light haulers are born more often. A line breaks off while fewer than ${FEWEST_TO_MEASURE} haulers of its kind are alive.`} Hover to read it.</span>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- fleets side by side

/**
 * Each fleet's ore home over the run, on one scale (Contested Ground, Two Fleets). Where one line pulls away
 * from the other, that fleet is taking the larger share of what is left.
 */
/**
 * Camouflage: your haulers that slipped past a rival guard unseen, their coat matching the ground, and those a guard
 * caught (pushed away or knocked loose), so far. Each encounter counts once. One scale: the gap between the lines is
 * what the coats bought.
 */
export function CamoChart({ sim, compact }: { sim: Sim; compact?: boolean }) {
  const tr = sim.trace;
  const n = Math.min(tr.caughtHidden.length, tr.caughtShown.length, tr.evadedSeries.length);
  const { hover, x, onMove, onLeave, minutes } = useTimeAxis(sim, n);
  if (n < 2) return null;
  const ks = samples(n, compact);
  const caught = (k: number) => (tr.caughtHidden[k] ?? 0) + (tr.caughtShown[k] ?? 0);
  const evaded = (k: number) => tr.evadedSeries[k] ?? 0;
  const top = niceTop(Math.max(10, caught(n - 1), evaded(n - 1)));
  const H = compact ? 110 : 140;
  const y = (v: number) => H - PAD.b - (v / top) * (H - PAD.t - PAD.b);
  const line = (of: (k: number) => number) => ks.map((k) => `${x(tickOf(sim, k)).toFixed(1)},${y(of(k)).toFixed(1)}`).join(' ');
  const read = (k: number) =>
    `${evaded(k)} slipped past unseen · ${caught(k)} caught (${tr.caughtShown[k] ?? 0} standing out, ${tr.caughtHidden[k] ?? 0} matching the ground)`;
  const ht = hover != null ? tickOf(sim, hover) : 0;
  // Direct labels just above the ends of the lines, anchored at the end so they stay inside the chart, kept apart.
  const ex = x(tickOf(sim, n - 1));
  const ends = [
    { key: 'caught', text: `${caught(n - 1)} caught`, v: caught(n - 1) },
    { key: 'evaded', text: `${evaded(n - 1)} slipped past`, v: evaded(n - 1) },
  ].sort((a, b) => b.v - a.v);
  let below = -Infinity;
  const placed = ends.map((l) => {
    const py = Math.max(y(l.v) - 5, below + 11, PAD.t + 8);
    below = py;
    return { ...l, py };
  });
  return (
    <div className="chart timeline">
      <svg viewBox={`0 0 ${CW} ${H}`} role="img" aria-label={`Your haulers and the rival's guards: ${read(n - 1)}`} onPointerMove={onMove} onPointerLeave={onLeave}>
        <Axis h={H} x={x} minutes={minutes} yTicks={[0, top]} y={y} />
        <DryMarks sim={sim} x={x} h={H} />
        <polyline className="camo-evaded" points={line(evaded)} />
        <polyline className="camo-caught" points={line(caught)} />
        {placed.map((l) => (
          <text key={l.key} className="axis end-label" x={ex - 4} y={l.py} textAnchor="end">{l.text}</text>
        ))}
        <ChangeMarks sim={sim} x={x} h={H} />
        {hover != null && <line className="cross" x1={x(ht)} x2={x(ht)} y1={PAD.t} y2={H - PAD.b} />}
      </svg>
      <ul className="legend-row">
        <li><i className="camo-evaded-key" /> slipped past a guard unseen, its coat matching the ground</li>
        <li><i className="camo-caught-key" /> caught: pushed away or knocked loose</li>
      </ul>
      <div className="chart-read" aria-live="polite">
        {hover != null ? (
          <>
            <b>{clock(ht)}</b>
            <span> · {read(hover)}{dryNote(sim, ht)}</span>
          </>
        ) : (
          <span>{compact ? `Now: ${read(n - 1)}. ` : ''}Each time one of your haulers came within a guard's sight, so far: counted once per encounter, however long it lasted. Hover to read it.</span>
        )}
      </div>
    </div>
  );
}

/** Height of one guard in the search-image chart. */
const GUARD_H = 11;

/**
 * Camouflage: what the rival's guards were looking for between them, moment by moment: how many were hunting pale coats,
 * drawn up from the middle, and how many dark, drawn down. Each guard learns from its own catches and forgets on its own,
 * so when they all turn to one coat at once, it is the field that changed, not an order given.
 */
export function HuntChart({ sim, compact }: { sim: Sim; compact?: boolean }) {
  const rows = sim.trace.hunts;
  const all = rows.length;
  const n = all ? Math.min(...rows.map((r) => r.coats.length)) : 0;
  const { hover, x, onMove, onLeave, minutes } = useTimeAxis(sim, n);
  if (n < 2) return null;
  const H = PAD.t + 2 * all * GUARD_H + PAD.b;
  const y = (v: number) => PAD.t + (all - v) * GUARD_H;
  const of = (k: number, c: 0 | 1) => rows.filter((r) => r.coats[k] === c).length;
  // Steps, as a guard is hunting a coat or it is not: each sample's count holds until the next.
  const area = (c: 0 | 1) => {
    let d = `M${x(0).toFixed(1)},${y(0)}`;
    let was = 0;
    for (let k = 0; k < n; k++) {
      const v = of(k, c) * (c ? -1 : 1);
      if (v !== was) d += ` H${x(tickOf(sim, k)).toFixed(1)} V${y(v)}`;
      was = v;
    }
    return `${d} H${x(tickOf(sim, n - 1)).toFixed(1)} V${y(0)} Z`;
  };
  const read = (k: number) => `${of(k, 0)} of ${all} guards hunting pale coats, ${of(k, 1)} hunting dark, ${all - of(k, 0) - of(k, 1)} neither`;
  const ht = hover != null ? tickOf(sim, hover) : 0;
  return (
    <div className="chart timeline">
      <svg viewBox={`0 0 ${CW} ${H}`} role="img" aria-label={`What the rival's guards are looking for. At ${clock(tickOf(sim, n - 1))}: ${read(n - 1)}`} onPointerMove={onMove} onPointerLeave={onLeave}>
        <Axis h={H} x={x} minutes={minutes} yTicks={[]} y={y} />
        {[all, 0, -all].map((v) => (
          <g key={v}>
            <line className="grid" x1={PAD.l} x2={CW - PAD.r} y1={y(v)} y2={y(v)} />
            <text className="axis" x={PAD.l - 6} y={y(v) + 4} textAnchor="end">{Math.abs(v)}</text>
          </g>
        ))}
        <path className="hunt-pale" d={area(0)} />
        <path className="hunt-dark" d={area(1)} />
        <DryMarks sim={sim} x={x} h={H} />
        <ChangeMarks sim={sim} x={x} h={H} />
        {hover != null && <line className="cross" x1={x(ht)} x2={x(ht)} y1={PAD.t} y2={H - PAD.b} />}
      </svg>
      <ul className="legend-row">
        <li><i className="hunt-pale-key" /> up: guards hunting pale coats</li>
        <li><i className="hunt-dark-key" /> down: guards hunting dark coats</li>
      </ul>
      <div className="chart-read" aria-live="polite">
        {hover != null ? (
          <>
            <b>{clock(ht)}</b>
            <span> · {read(hover)}{dryNote(sim, ht)}</span>
          </>
        ) : (
          <span>{compact ? `Now: ${read(n - 1)}. ` : ''}A catch sets a guard hunting that coat, on any ground, for {sim.level.camo!.image} s; the next catch starts that again. No guard tells another. Hover to read it.</span>
        )}
      </div>
    </div>
  );
}

/** Below this much ore home in all, a share is mostly the luck of the first loads, so the line waits. */
const SHARE_FROM = 10;

/**
 * Your share of all the ore home, over the run, against the even split two equal colonies would keep. A gap that the
 * ore chart hides while the totals are small shows here from the first minutes. Shaded red where you are behind.
 */
export function ShareChart({ sim, compact }: { sim: Sim; compact?: boolean }) {
  const n = Math.min(...sim.fleets.map((f) => f.series.length));
  const { hover, x, onMove, onLeave, minutes } = useTimeAxis(sim, n);
  if (n < 2) return null;
  const ks = samples(n, compact);
  const total = (k: number) => sim.fleets.reduce((a, f) => a + f.series[k], 0);
  const share = (k: number) => (total(k) >= SHARE_FROM ? sim.fleets[0].series[k] / total(k) : null);
  const even = 1 / sim.fleets.length;
  // 20% to 80%: a few points either side of even must be easy to see.
  const lo = 0.2, hi = 0.8;
  const H = compact ? 110 : 140;
  const y = (v: number) => H - PAD.b - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const pts = ks.flatMap((k) => { const s = share(k); return s === null ? [] : [[x(tickOf(sim, k)), y(s)] as const]; });
  const line = pts.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
  const ye = y(even);
  // The gap between your line and the even split, closed back along the even line.
  const gap = pts.length > 1 ? `${line} ${pts[pts.length - 1][0].toFixed(1)},${ye.toFixed(1)} ${pts[0][0].toFixed(1)},${ye.toFixed(1)}` : '';
  const last = (() => { for (let k = n - 1; k >= 0; k--) { const s = share(k); if (s !== null) return s; } return null; })();
  const read = (k: number) => { const s = share(k); return s === null ? 'too little ore home yet to say' : `your share ${pct(s)} of ${total(k)} ore`; };
  const ht = hover != null ? tickOf(sim, hover) : 0;
  return (
    <div className="chart timeline">
      <svg viewBox={`0 0 ${CW} ${H}`} role="img" aria-label={`Your share of all ore home over the run${last === null ? '' : `: now ${pct(last)}`}`} onPointerMove={onMove} onPointerLeave={onLeave}>
        <defs>
          <clipPath id={`share-below-${compact ? 'c' : 'f'}`}><rect x={0} y={ye} width={CW} height={H} /></clipPath>
          <clipPath id={`share-above-${compact ? 'c' : 'f'}`}><rect x={0} y={0} width={CW} height={ye} /></clipPath>
        </defs>
        <Axis h={H} x={x} minutes={minutes} yTicks={[]} y={y} />
        <DryMarks sim={sim} x={x} h={H} />
        {[lo, hi].map((v) => (
          <g key={v}>
            <line className="grid" x1={PAD.l} x2={CW - PAD.r} y1={y(v)} y2={y(v)} />
            <text className="axis" x={PAD.l - 6} y={y(v) + 4} textAnchor="end">{pct(v)}</text>
          </g>
        ))}
        <line className="even-line" x1={PAD.l} x2={CW - PAD.r} y1={ye} y2={ye} />
        <text className="axis" x={PAD.l - 6} y={ye + 4} textAnchor="end">{pct(even)}</text>
        {gap && <polygon className="share-behind" points={gap} clipPath={`url(#share-below-${compact ? 'c' : 'f'})`} />}
        {gap && <polygon className="share-ahead" points={gap} clipPath={`url(#share-above-${compact ? 'c' : 'f'})`} />}
        {pts.length > 1 && <polyline className="series" points={line} />}
        <ChangeMarks sim={sim} x={x} h={H} />
        {hover != null && <line className="cross" x1={x(ht)} x2={x(ht)} y1={PAD.t} y2={H - PAD.b} />}
      </svg>
      <div className="chart-read" aria-live="polite">
        {hover != null ? (
          <>
            <b>{clock(ht)}</b>
            <span> · {read(hover)}{dryNote(sim, ht)}</span>
          </>
        ) : (
          <span>
            {compact && last !== null ? `Now: ${pct(last)}. ` : ''}Your share of all the ore home. The dashed line is an even split; red where the rival is ahead. Hover to read it.
          </span>
        )}
      </div>
    </div>
  );
}

export function FleetOre({ sim, compact }: { sim: Sim; compact?: boolean }) {
  const n = Math.min(...sim.fleets.map((f) => f.series.length));
  const { hover, x, onMove, onLeave, minutes } = useTimeAxis(sim, n);
  if (n < 2) return null;
  const ks = samples(n, compact);
  const name = (f: Fleet) => (f.opponent ? 'the rival' : fleetLetter(f.id));
  const cls = (f: Fleet) => (f.id === 0 ? 'series' : f.opponent ? 'rival-series' : 'fleet-series');
  const top = niceTop(Math.max(10, ...sim.fleets.map((f) => f.series[n - 1])));
  const H = compact ? 110 : 140;
  const y = (v: number) => H - PAD.b - (v / top) * (H - PAD.t - PAD.b);
  const line = (f: Fleet) => ks.map((k) => `${x(tickOf(sim, k)).toFixed(1)},${y(f.series[k]).toFixed(1)}`).join(' ');
  const share = (k: number) => {
    const all = sim.fleets.reduce((a, f) => a + f.series[k], 0);
    return all > 0 ? sim.fleets[0].series[k] / all : null;
  };
  const read = (k: number) => {
    const s = share(k);
    return `${sim.fleets.map((f) => `${name(f)} ${f.series[k]}`).join(' · ')}${s === null ? '' : ` · ${fleetLetter(0)}'s share ${pct(s)}`}`;
  };
  // Direct labels at the ends of the lines, kept apart.
  let last = -Infinity;
  const labels = [...sim.fleets]
    .sort((a, b) => b.series[n - 1] - a.series[n - 1])
    .map((f) => {
      const py = Math.max(y(f.series[n - 1]) + 4, last + 11);
      last = py;
      return { f, py };
    });
  const end = x(tickOf(sim, n - 1));
  const ht = hover != null ? tickOf(sim, hover) : 0;
  return (
    <div className="chart timeline">
      <svg viewBox={`0 0 ${CW} ${H}`} role="img" aria-label={`Each fleet's ore home over the run: ${read(n - 1)}`} onPointerMove={onMove} onPointerLeave={onLeave}>
        <Axis h={H} x={x} minutes={minutes} yTicks={[0, top]} y={y} />
        <DryMarks sim={sim} x={x} h={H} />
        {sim.fleets.slice(1).map((f) => (
          <polyline key={f.id} className={cls(f)} points={line(f)} />
        ))}
        <polyline className="series" points={line(sim.fleets[0])} />
        {labels.map(({ f, py }) => (
          <text key={f.id} className="axis end-label" x={Math.min(end + 4, CW - 40)} y={py}>{name(f)}</text>
        ))}
        <ChangeMarks sim={sim} x={x} h={H} />
        {hover != null && <line className="cross" x1={x(ht)} x2={x(ht)} y1={PAD.t} y2={H - PAD.b} />}
      </svg>
      <ul className="legend-row">
        {sim.fleets.map((f) => (
          <li key={f.id}><i className={f.id === 0 ? 's1' : f.opponent ? 'rival-key' : 'fleet-key'} /> {f.opponent ? "the rival fleet's ore" : `${fleetLetter(f.id)}: ${f.name}`}</li>
        ))}
      </ul>
      <div className="chart-read" aria-live="polite">
        {hover != null ? (
          <>
            <b>{clock(ht)}</b>
            <span> · {read(hover)}{dryNote(sim, ht)}</span>
          </>
        ) : (
          <span>{compact ? `Now: ${read(n - 1)}. ` : ''}Each fleet's ore home, on one scale. Hover to read it.</span>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- colonies that breed guards (Co-evolution)

/** Each colony's living guards over the run, on one scale, with its guards and size now. */
export function GuardRace({ sim, compact }: { sim: Sim; compact?: boolean }) {
  const g = sim.trace.growth;
  const n = g.length;
  const { hover, x, onMove, onLeave, minutes } = useTimeAxis(sim, n);
  if (n < 2 || !g[n - 1].guards) return null;
  const ks = samples(n, compact);
  const at = (k: number, f: number) => g[k].guards?.[f] ?? { guards: 0, haulers: 0 };
  const name = (f: Fleet) => (f.opponent ? 'the rival' : 'yours');
  const top = niceTop(Math.max(5, ...ks.flatMap((k) => sim.fleets.map((f) => at(k, f.id).guards))));
  const H = compact ? 110 : 140;
  const y = (v: number) => H - PAD.b - (v / top) * (H - PAD.t - PAD.b);
  const line = (f: Fleet) => ks.map((k) => `${x(tickOf(sim, k)).toFixed(1)},${y(at(k, f.id).guards).toFixed(1)}`).join(' ');
  const read = (k: number) =>
    sim.fleets
      .map((f) => { const c = at(k, f.id); const all = c.guards + c.haulers; return `${name(f)}: ${c.guards} guard${c.guards === 1 ? "" : "s"} of ${all} (${all ? pct(c.guards / all) : '0%'})`; })
      .join(' · ');
  const ht = hover != null ? tickOf(sim, hover) : 0;
  return (
    <div className="chart timeline">
      <svg viewBox={`0 0 ${CW} ${H}`} role="img" aria-label={`Each colony's guards over the run: ${read(n - 1)}`} onPointerMove={onMove} onPointerLeave={onLeave}>
        <Axis h={H} x={x} minutes={minutes} yTicks={[0, top]} y={y} />
        {sim.fleets.slice(1).map((f) => (
          <polyline key={f.id} className={f.opponent ? 'rival-series' : 'fleet-series'} points={line(f)} />
        ))}
        <polyline className="series" points={line(sim.fleets[0])} />
        {hover != null && <line className="cross" x1={x(ht)} x2={x(ht)} y1={PAD.t} y2={H - PAD.b} />}
      </svg>
      <ul className="legend-row">
        {sim.fleets.map((f) => (
          <li key={f.id}><i className={f.id === 0 ? 's1' : f.opponent ? 'rival-key' : 'fleet-key'} /> {f.opponent ? "the rival's guards" : 'your guards'}</li>
        ))}
      </ul>
      <div className="chart-read" aria-live="polite">
        {hover != null ? (
          <>
            <b>{clock(ht)}</b>
            <span> · {read(hover)}</span>
          </>
        ) : (
          <span>Now: {read(n - 1)}. Hover to read the past.</span>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- forgers (Lure)

/**
 * Lure: how many of your haulers were following a false trail out at each moment (drawn as the map draws a false
 * trail, your trail color with a red stripe), and under it the hauler-time those trails had taken so far.
 */
export function LureChart({ sim, compact }: { sim: Sim; compact?: boolean }) {
  const on = sim.trace.onLure;
  const lost = sim.trace.lost;
  const n = Math.min(on.length, lost.length);
  const { hover, x, onMove, onLeave, minutes } = useTimeAxis(sim, n);
  if (n < 2) return null;
  const ks = samples(n, compact);
  const haulers = sim.agents.filter((a) => !a.fleet && a.role === 'hauler').length;
  const topOn = niceTop(Math.max(3, ...ks.map((k) => on[k] ?? 0)));
  const mins = (k: number) => (lost[k] ?? 0) / 60;
  const topLost = niceTop(Math.max(1, mins(n - 1)));
  const H = compact ? 90 : 110;
  const yOn = (v: number) => H - PAD.b - (v / topOn) * (H - PAD.t - PAD.b);
  const yLost = (v: number) => H - PAD.b - (v / topLost) * (H - PAD.t - PAD.b);
  // A step for each sample, so a hauler on a false trail for a moment shows as a block, not a spike.
  const area = [
    `${x(0).toFixed(1)},${yOn(0).toFixed(1)}`,
    ...ks.flatMap((k, i) => {
      const t0 = x(tickOf(sim, k));
      const t1 = x(tickOf(sim, ks[i + 1] ?? k));
      const v = yOn(on[k] ?? 0).toFixed(1);
      return [`${t0.toFixed(1)},${v}`, `${t1.toFixed(1)},${v}`];
    }),
    `${x(tickOf(sim, n - 1)).toFixed(1)},${yOn(0).toFixed(1)}`,
  ].join(' ');
  const line = ks.map((k) => `${x(tickOf(sim, k)).toFixed(1)},${yLost(mins(k)).toFixed(1)}`).join(' ');
  const lostText = (k: number) => {
    const s = Math.round(lost[k] ?? 0);
    return s < 120 ? `${s} hauler-seconds` : `${(s / 60).toFixed(1)} hauler-minutes`;
  };
  const read = (k: number) => `${on[k] ?? 0} of ${haulers} haulers on a false trail · ${lostText(k)} lost to false trails so far`;
  const ht = hover != null ? tickOf(sim, hover) : 0;
  const cross = hover != null && <line className="cross" x1={x(ht)} x2={x(ht)} y1={PAD.t} y2={H - PAD.b} />;
  return (
    <div className="chart timeline lure-chart">
      <h4 className="chart-sub">Your haulers on a false trail</h4>
      <svg viewBox={`0 0 ${CW} ${H}`} role="img" aria-label={`Your haulers on a false trail over the run: ${read(n - 1)}`} onPointerMove={onMove} onPointerLeave={onLeave}>
        <defs>
          <pattern id="lure-stripe" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
            <rect width="6" height="6" className="lure-fill" />
            <line x1="0" y1="0" x2="0" y2="6" className="lure-stripe" />
          </pattern>
        </defs>
        <Axis h={H} x={x} minutes={minutes} yTicks={[0, topOn]} y={yOn} />
        <polygon points={area} fill="url(#lure-stripe)" className="lure-area" />
        <ChangeMarks sim={sim} x={x} h={H} />
        {cross}
      </svg>
      <h4 className="chart-sub">Hauler-minutes lost to false trails, so far</h4>
      <svg viewBox={`0 0 ${CW} ${H}`} role="img" aria-label={`Hauler-time lost to false trails over the run: ${lostText(n - 1)}`} onPointerMove={onMove} onPointerLeave={onLeave}>
        <Axis h={H} x={x} minutes={minutes} yTicks={[0, topLost]} y={yLost} />
        <polyline className="series lure-lost" points={line} />
        <ChangeMarks sim={sim} x={x} h={H} />
        {cross}
      </svg>
      <div className="chart-read" aria-live="polite">
        {hover != null ? (
          <>
            <b>{clock(ht)}</b>
            <span> · {read(hover)}</span>
          </>
        ) : (
          <span>{compact ? `Now: ${read(n - 1)}. ` : ''}Time lost counts each hauler from when it steps onto a false trail until it next has ore in mind, so it includes the time astray after the dead end. Hover to read it.</span>
        )}
      </div>
    </div>
  );
}

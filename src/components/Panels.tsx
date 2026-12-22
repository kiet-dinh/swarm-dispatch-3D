import type { CSSProperties, ReactNode } from 'react';
import { DIG, FILLER, GENE, ROLES, ROLE_LIST, TASK, agentLabel, fleetPlan, fleetSize, linkCost, radioCost, rolesOf, thresholdOf, vision, cfgOf, rivalFleet } from '../sim';
import type { Agent, Board, Breed, Comm, Config, Contest, DropRule, Evolve, Growth, Level, Policy, Report, RivalStance, Role, Settings, Sim, TrailPick } from '../sim';
import { Segmented } from './Segmented';

const DROP_NOTE: Record<DropRule, string> = {
  heap: 'Carry a load 2 to 4 cells and drop it on the biggest pile allowed there. Rubble ends up in a few big heaps.',
  spread:
    'Carry a load 2 to 4 cells and drop it where the least rubble lies. Rubble only gets picked up where it lies thick, or from a worn path, so thin scatterings stay put.',
  carry:
    'Walk away from where the load was taken until little rubble lies around, drop it there, then go back. Loads go farther, but each trip takes longer.',
  clear:
    'Only take rubble where rock walls crowd in, or from a worn path. Carry it toward wider ground and drop it where the walls have opened out and little rubble lies. Trips are long, but rubble leaves the tight places for good.',
};

const COMM_NOTE: Record<Comm, string> = {
  silent: 'No sharing. Each agent only knows what it has seen and remembers its own last deposit.',
  trails: 'A scout that spots ore goes to it, then walks home laying a scent. Haulers lay scent on the way home too. Others follow it outward. The scent fades.',
  radio: 'Agents radio what they see to anyone within range, and repeat it every second. Each also passes on its map: what it has learned since it last spoke, and all of it to anyone newly in range. What a listener hears is second-hand: its own eyes win over news of the same age.',
};

const BOARD_NOTE: Record<Board, string> = {
  none: 'No board. Each agent knows only what it has seen, and what reaches it by the way of sharing news above.',
  base: 'Agents sync with the board when they are at base: they upload what they know and read everything others uploaded. Scouts walk each find home to put it on the board, and a hauler with nothing to go on comes back to read it. The picture is one for all, but only as fresh as the last trip home.',
  live: 'Agents sync with the board on a live link whenever they are within its reach of base (the dashed ring), once a second. Scouts only need to get within reach to upload a find. Out past the ring, agents act on what they last read.',
};

const RIVAL_NOTE: Record<RivalStance, string> = {
  passive: 'The rival only mines, exactly as your fleet does. It fields no guards.',
  pushy: 'Three of the rival\'s haulers become guards. Each claims the biggest deposit it knows of, gives way to none of your agents, and pushes your haulers away from it.',
  hostile: 'Pushy, and a guard also knocks the load out of a loaded hauler of yours near its deposit. The ore falls where it was knocked, and the guard walks back to its deposit, marking the way with the rival\'s scent so its haulers find the loose ore.',
};

const CONTEST_NOTE: Record<Contest, string> = {
  share: 'Your haulers ignore the rival and go wherever their own rules send them.',
  avoid: 'A hauler stays away from a deposit where it saw a rival guard, or lost a load, in the last 40 s, and goes to another it knows of if there is one. Only its own sightings count.',
};

const HOPS_NOTE = (h: number) =>
  h === 0
    ? 'Nobody passes on news they only heard. A sighting, of ore or of ground, reaches only the agents in range of whoever saw it.'
    : `Agents pass on what they hear, up to ${h} ${h === 1 ? 'time' : 'times'}. News reaches farther, but a relayed report can be out of date by the time it lands.`;

const LEAD_TEXT = {
  trail: 'following a trail out',
  radio: 'answering a radio call',
} as const;

const POLICY_NOTE: Record<Policy, string> = {
  0: 'Wait for the cell to clear, however long it takes. Two agents facing each other will wait forever.',
  1: 'An agent blocked on its way steps aside at once, if a free cell beside it is just as near its goal and leads on. Failing that, after a short wait it steps to a random free cell. One that gets no nearer its goal for 1 s gives up on that path and plans a way round the agents it sees ahead, if there is one not much longer. Messy, but nothing locks up.',
  2: 'Loaded haulers outrank empty haulers, which outrank scouts. A loaded hauler gets past an empty agent, as if it pulled over to let it by: the one pass allowed. Otherwise the lower rank pulls aside for the higher, if it has room. Equals meeting head on, or at an angle, take turns: one steps aside.',
};

const STATE_TEXT: Record<string, string> = {
  seek: 'searching for ore',
  return: 'hauling ore home',
  mining: 'loading ore',
  explore: 'exploring the dark',
  verify: 'heading in to check a find',
  recruit: 'walking a find home, laying a trail',
  planted: 'standing where it was set out, relaying radio',
  forage: 'looking for the biggest pile of rubble in sight',
  dig: 'digging rubble',
  dump: 'carrying rubble to drop',
};

function knownText(known: Map<unknown, Report>) {
  let seen = 0;
  let heard = 0;
  let relayed = 0;
  for (const r of known.values()) if (r.has) r.first ? seen++ : r.hop ? relayed++ : heard++;
  if (!seen && !heard && !relayed) return 'no deposits';
  return [seen && `${seen} seen`, heard && `${heard} heard first-hand`, relayed && `${relayed} passed along`]
    .filter(Boolean)
    .join(', ');
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const capitalize = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

export function BriefPanel({ level }: { level: Level }) {
  return (
    <section className="panel brief">
      <span className="tag">{level.concept}</span>
      <h2>{level.name}</h2>
      <p className="goal">{level.goal}</p>
      <p className="note">{level.brief}</p>
    </section>
  );
}

interface ConfigProps {
  sim: Sim;
  /** Which fleet's rules these controls show and change (0 is the player's own, A). */
  fleet?: number;
  configure: (patch: Partial<Config>) => void;
}

/** A control the mission has fixed: shown greyed out, with a note saying so. */
function Ctl({ fixed, dim, children }: { fixed?: boolean; dim?: boolean; children: ReactNode }) {
  return (
    <div className={`ctl${fixed ? ' fixed' : dim ? ' dim' : ''}`} aria-disabled={fixed || undefined}>
      {children}
      {fixed && <div className="fixed-note">FIXED BY THIS MISSION</div>}
    </div>
  );
}

const isFixed = (sim: Sim, key: keyof Settings) => sim.level.fixed?.[key] !== undefined;

/** Above this budget, one square per slot gets too busy and a proportional bar reads better. */
const PIP_LIMIT = 24;

export function FleetPanel({ sim, fleet = 0, configure }: ConfigProps) {
  const c = sim.fleets[fleet].cfg;
  const fs = fleetSize(sim, sim.fleets[fleet]);
  const plan = fleetPlan(sim, sim.fleets[fleet]);
  const roles = ROLE_LIST.filter((d) => rolesOf(sim.level).includes(d.role));
  const radio = c.comm === 'radio' ? radioCost(sim.level) : 0;
  const slots: { key: string; slots: number }[] = [
    ...roles.map((d) => ({ key: d.role, slots: plan[d.role] * d.cost })),
    { key: 'radio', slots: radio },
    { key: 'link', slots: linkCost(sim, sim.fleets[fleet]) },
  ];
  const adjustable = roles.filter((d) => d.role !== FILLER);
  // The most of one type the budget allows, given what the other types already use.
  const maxFor = (role: Role) => {
    const def = ROLES[role];
    const others = adjustable.reduce((sum, d) => sum + (d.role === role ? 0 : plan[d.role] * d.cost), 0);
    // A type that costs no slots (beacons) is limited only by its own most; dividing by its cost would give no limit at all.
    const byBudget = def.cost ? Math.floor((fs - ROLES[FILLER].cost - others) / def.cost) : Infinity;
    return Math.max(0, Math.min(byBudget, def.max ?? byBudget));
  };
  const total = roles.reduce((sum, d) => sum + plan[d.role], 0);
  const beacons = roles.some((d) => d.role === 'beacon');
  return (
    <section className="panel">
      <h3>
        <em>A</em>Fleet
      </h3>
      {sim.level.budget <= PIP_LIMIT ? (
        <div className="pips" aria-hidden="true">
          {slots.flatMap(({ key, slots: n }) =>
            Array.from({ length: n }, (_, i) => <i key={`${key}${i}`} className={`pip-${key}`} />),
          )}
        </div>
      ) : (
        <div className="budget" aria-hidden="true">
          {slots.map(({ key, slots: n }) =>
            n ? <i key={key} className={`pip-${key}`} style={{ flexGrow: n }} /> : null,
          )}
        </div>
      )}
      <div className="legend">
        {roles.map((d) => (
          <span key={d.role} style={{ '--c': `var(--${d.role})` } as CSSProperties}>
            {d.name}s: {d.blurb}
          </span>
        ))}
        <span style={{ '--c': 'var(--lead)' } as CSSProperties}>hauler on a lead</span>
        {sim.level.switching && (
          <span style={{ '--c': 'var(--digger)' } as CSSProperties}>worker digging: slow, sees 4, carries 4 rubble</span>
        )}
      </div>
      {adjustable.map((d) => (
        <div className="ctl" key={d.role}>
          <div className="row">
            <label htmlFor={`crew-${d.role}`}>{capitalize(d.name)}s</label>
            <b>{plan[d.role]}</b>
          </div>
          <input
            type="range" id={`crew-${d.role}`} min={0} max={maxFor(d.role)} step={1} value={plan[d.role]}
            onChange={(e) => configure({ crew: { ...c.crew, [d.role]: Number(e.target.value) } })}
          />
        </div>
      ))}
      {beacons && (
        <Ctl dim={!plan.beacon || c.comm !== 'radio'} fixed={isFixed(sim, 'spacing')}>
          <div className="row">
            <label htmlFor="spacing">Beacon spacing</label>
            <b>{c.spacing} cells</b>
          </div>
          <input
            type="range" id="spacing" min={4} max={40} step={1} value={c.spacing} disabled={isFixed(sim, 'spacing')}
            onChange={(e) => configure({ spacing: Number(e.target.value) })}
          />
          <div className="note">
            {!plan.beacon
              ? 'Greyed out while there are no beacons: add some above for this to matter.'
              : c.comm !== 'radio'
                ? 'Greyed out because beacons relay only radio: choose Radio under How they share news for this to matter.'
                : c.spacing > (c.beaconRange ?? c.range)
                  ? `Wider than a beacon's radio (${c.beaconRange ?? c.range}), so no beacon will hear the next.`
                  : 'Beacons are set out at random before the run, at least this far apart, and half that from base. They come on top of the budget.'}
          </div>
        </Ctl>
      )}
      <div className="note">
        {sim.level.switching
          ? `${total} workers, each hauling or digging as its urge to dig takes it.`
          : `${total} agents in total: ${roles.map((d) => plural(plan[d.role], d.name)).join(', ')}.`}
        {radio > 0 && ` Radio takes ${radio} of the budget.`}
      </div>
    </section>
  );
}

export function CommsPanel({ sim, fleet = 0, configure }: ConfigProps) {
  const c = sim.fleets[fleet].cfg;
  // Where scouts or beacons have radios of their own, the main range is the haulers'.
  const byRole = c.scoutRange !== undefined || c.beaconRange !== undefined;
  const memLabel = c.memory < 34 ? 'short' : c.memory < 67 ? 'medium' : 'long';
  const commFixed = isFixed(sim, 'comm');
  return (
    <section className="panel">
      <h3>
        <em>B</em>How they share news
      </h3>
      <div className={commFixed ? 'fixed' : undefined}>
        <Segmented<Comm>
          label="Communication"
          value={c.comm}
          disabled={commFixed}
          onChange={(comm) => configure({ comm })}
          options={[
            { value: 'silent', label: 'Silent' },
            { value: 'trails', label: 'Trails' },
            { value: 'radio', label: radioCost(sim.level) ? `Radio −${radioCost(sim.level)}` : 'Radio' },
          ]}
        />
      </div>
      {commFixed && <div className="fixed-note">FIXED BY THIS MISSION</div>}
      <div className="note">
        {COMM_NOTE[c.comm]}
        {c.comm === 'radio' && (radioCost(sim.level) ? ` Costs ${radioCost(sim.level)} fleet slots.` : ' Free on this mission: workers only talk to whoever is near.')}
        {sim.hasRubble && c.comm === 'radio' && ' Each worker says what it has just seen change, rubble come down or a way open up, and everyone in range adds it to their own map. A ring shows whenever someone learns something new.'}
      </div>
      {sim.level.board && (
        <Ctl>
          <div className="row">
            <span>Board at base</span>
            <b>{c.board === 'none' ? 'none' : c.board === 'base' ? 'read at base' : 'live link'}</b>
          </div>
          <Segmented<Board>
            label="Board at base"
            value={c.board}
            onChange={(board) => configure({ board })}
            options={[
              { value: 'none', label: 'No board' },
              { value: 'base', label: 'At base' },
              { value: 'live', label: `Live link −${sim.level.board.cost}` },
            ]}
          />
          <div className="note">
            {BOARD_NOTE[c.board]}
            {c.board === 'live' && ` Reaches ${sim.level.board.reach} cells from base. Costs ${sim.level.board.cost} fleet slots.`}
          </div>
        </Ctl>
      )}
      <Ctl dim={c.comm !== 'trails'} fixed={isFixed(sim, 'memory')}>
        <div className="row">
          <label htmlFor="mem">Trail memory</label>
          <b>{memLabel}</b>
        </div>
        <input
          type="range" id="mem" min={0} max={100} step={1} value={c.memory} disabled={isFixed(sim, 'memory')}
          onChange={(e) => configure({ memory: Number(e.target.value) })}
        />
      </Ctl>
      <TrailPickCtl sim={sim} fleet={fleet} configure={configure} />
      <Ctl dim={c.comm !== 'radio'} fixed={isFixed(sim, 'range')}>
        <div className="row">
          <label htmlFor="range">{byRole ? 'Hauler radio' : 'Radio range'}</label>
          <b>{c.range} cells</b>
        </div>
        <input
          type="range" id="range" min={3} max={30} step={1} value={c.range} disabled={isFixed(sim, 'range')}
          onChange={(e) => configure({ range: Number(e.target.value) })}
        />
        {byRole && <div className="note">A message is heard only within its sender's range.</div>}
      </Ctl>
      {c.scoutRange !== undefined && (
        <Ctl dim={c.comm !== 'radio'} fixed={isFixed(sim, 'scoutRange')}>
          <div className="row">
            <label htmlFor="scoutRange">Scout radio</label>
            <b>{c.scoutRange} cells</b>
          </div>
          <input
            type="range" id="scoutRange" min={3} max={30} step={1} value={c.scoutRange} disabled={isFixed(sim, 'scoutRange')}
            onChange={(e) => configure({ scoutRange: Number(e.target.value) })}
          />
        </Ctl>
      )}
      {c.beaconRange !== undefined && (
        <Ctl dim={c.comm !== 'radio' || !c.crew.beacon} fixed={isFixed(sim, 'beaconRange')}>
          <div className="row">
            <label htmlFor="beaconRange">Beacon radio</label>
            <b>{c.beaconRange} cells</b>
          </div>
          <input
            type="range" id="beaconRange" min={3} max={40} step={1} value={c.beaconRange} disabled={isFixed(sim, 'beaconRange')}
            onChange={(e) => configure({ beaconRange: Number(e.target.value) })}
          />
          {(c.comm !== 'radio' || !c.crew.beacon) && (
            <div className="note">
              {!c.crew.beacon ? 'Greyed out while there are no beacons.' : 'Greyed out because beacons relay only radio: choose Radio above.'}
            </div>
          )}
        </Ctl>
      )}
      <Ctl dim={c.comm !== 'radio'} fixed={isFixed(sim, 'hops')}>
        <div className="row">
          <span>Relay hops</span>
          <b>{c.hops}</b>
        </div>
        <Segmented<number>
          label="Relay hops"
          value={c.hops}
          disabled={isFixed(sim, 'hops')}
          onChange={(hops) => configure({ hops })}
          options={[0, 1, 2, 3, 4].map((h) => ({ value: h, label: String(h) }))}
        />
        <div className="note">{HOPS_NOTE(c.hops)}</div>
      </Ctl>
      <Ctl fixed={isFixed(sim, 'curiosity')}>
        <div className="row">
          <label htmlFor="cur">Curiosity</label>
          <b>{Math.round(c.curiosity * 100)}%</b>
        </div>
        <input
          type="range" id="cur" min={0} max={60} step={1} value={Math.round(c.curiosity * 100)}
          disabled={isFixed(sim, 'curiosity')}
          onChange={(e) => configure({ curiosity: Number(e.target.value) / 100 })}
        />
        <div className="note">Chance a hauler ignores a lead and wanders instead.</div>
      </Ctl>
    </section>
  );
}

/**
 * Missions where workers switch task: when a worker stops hauling to dig, and when it goes back.
 * Nobody assigns jobs; these are the rules each worker follows for itself.
 */
export function WorkPanel({ sim, fleet = 0, configure }: ConfigProps) {
  const c = sim.fleets[fleet].cfg;
  const lo = Math.round(c.threshold * (1 - c.spread));
  const hi = Math.round(c.threshold * (1 + c.spread));
  const back = Math.round(c.threshold * (1 - c.gap));
  return (
    <section className="panel">
      <h3>
        <em>W</em>Who digs
      </h3>
      <div className="note">
        Every worker hauls ore and can dig, but digs only as a last resort. Its urge to dig builds while it is cut off from
        the ore (or, carrying ore, from home), or held up behind rubble that narrows the way, the longer the more, and fades
        once it is on its way again. It knows only what it has seen
        {c.comm === 'radio' ? ', and what workers near it say they have seen' : ''}. It finishes the load in hand, then
        switches by its own threshold.
      </div>
      <Ctl fixed={isFixed(sim, 'threshold')}>
        <div className="row">
          <label htmlFor="threshold">Threshold</label>
          <b>{c.threshold}</b>
        </div>
        <input
          type="range" id="threshold" min={5} max={200} step={5} value={c.threshold} disabled={isFixed(sim, 'threshold')}
          onChange={(e) => configure({ threshold: Number(e.target.value) })}
        />
        <div className="note">
          How strong the urge must grow before a worker starts digging, on average. Being cut off counts {TASK.cut} at
          once and {TASK.grow} more for every second it lasts, so at {c.threshold} a worker digs after about
          {' '}{Math.max(0, Math.round((c.threshold - TASK.cut) / TASK.grow))} s cut off, a little more as the urge catches up.
        </div>
      </Ctl>
      <Ctl fixed={isFixed(sim, 'spread')}>
        <div className="row">
          <label htmlFor="spread">Spread</label>
          <b>{c.spread ? `${lo} to ${hi}` : 'all alike'}</b>
        </div>
        <input
          type="range" id="spread" min={0} max={90} step={5} value={Math.round(c.spread * 100)} disabled={isFixed(sim, 'spread')}
          onChange={(e) => configure({ spread: Number(e.target.value) / 100 })}
        />
        <div className="note">
          {c.spread
            ? 'Each worker has its own threshold somewhere in this range, drawn once. The keenest dig first; some only when the need is great.'
            : 'Every worker has the same threshold, so workers that meet the same thing switch together.'}
        </div>
      </Ctl>
      <Ctl fixed={isFixed(sim, 'gap')}>
        <div className="row">
          <label htmlFor="gap">Gap before going back</label>
          <b>{Math.round(c.gap * 100)}%</b>
        </div>
        <input
          type="range" id="gap" min={0} max={90} step={5} value={Math.round(c.gap * 100)} disabled={isFixed(sim, 'gap')}
          onChange={(e) => configure({ gap: Number(e.target.value) / 100 })}
        />
        <div className="note">
          {c.gap
            ? `A digger goes back to hauling once its urge falls ${Math.round(c.gap * 100)}% below its threshold (${back} for an average worker), so it does not flip back and forth at the edge.`
            : 'A digger goes back to hauling as soon as its urge dips below its threshold.'}
        </div>
      </Ctl>
    </section>
  );
}

/** Only on maps with rubble: the one rule diggers follow about where rubble may go. */
export function DigPanel({ sim, fleet = 0, configure }: ConfigProps) {
  const limit = sim.fleets[fleet].cfg.pileLimit;
  // Where workers switch task, there are diggers whenever there is digging to do.
  const noDiggers = !sim.level.switching && !sim.fleets[fleet].cfg.crew.digger;
  return (
    <section className="panel">
      <h3>
        <em>D</em>Rubble
      </h3>
      <Ctl dim={noDiggers || sim.fleets[fleet].cfg.drop === 'clear'} fixed={isFixed(sim, 'pileLimit')}>
        <div className="row">
          <label htmlFor="pile">Pile limit</label>
          <b>{limit} units</b>
        </div>
        <input
          type="range" id="pile" min={4} max={160} step={4} value={limit} disabled={isFixed(sim, 'pileLimit')}
          onChange={(e) => configure({ pileLimit: Number(e.target.value) })}
        />
        <div className="note">
          {sim.fleets[fleet].cfg.drop === 'clear'
            ? `Not used by Clear out: its loads only go onto open ground, away from any blockage, where spoil heaps may grow as big as they like (up to ${DIG.cellCap * DIG.spoilHeap} units a cell).`
            : `A digger works the biggest pile it can see and drops each load by its drop rule. It never drops onto, or next to, a pile it can see holding more than ${limit} units, so it cannot carry rubble back onto a big heap. A full cell holds 20.`}
        </div>
      </Ctl>
      <Ctl dim={noDiggers} fixed={isFixed(sim, 'avoidPaths')}>
        <div className="row">
          <span>Worn paths</span>
        </div>
        <Segmented<number>
          label="Worn paths"
          value={sim.fleets[fleet].cfg.avoidPaths ? 1 : 0}
          disabled={isFixed(sim, 'avoidPaths')}
          onChange={(v) => configure({ avoidPaths: v === 1 })}
          options={[
            { value: 1, label: 'Keep off them' },
            { value: 0, label: 'Ignore them' },
          ]}
        />
        <div className="note">
          Every hauler that walks a cell wears it a little, and the wear fades. Nobody lays the path to tell anyone
          anything; diggers that keep off it simply leave the haulers' road clear.
        </div>
      </Ctl>
      <Ctl dim={noDiggers} fixed={isFixed(sim, 'drop')}>
        <div className="row">
          <span>Drop rule</span>
        </div>
        <Segmented<DropRule>
          label="Drop rule"
          value={sim.fleets[fleet].cfg.drop}
          disabled={isFixed(sim, 'drop')}
          onChange={(v) => configure({ drop: v })}
          options={[
            { value: 'heap', label: 'Heap' },
            { value: 'spread', label: 'Spread' },
            { value: 'carry', label: 'Carry off' },
            { value: 'clear', label: 'Clear out' },
          ]}
        />
        <div className="note">{DROP_NOTE[sim.fleets[fleet].cfg.drop]}</div>
      </Ctl>
      {sim.level.faults && (
        <Ctl fixed={isFixed(sim, 'collapse')}>
          <div className="row">
            <label htmlFor="collapse">Cave-ins</label>
            <b>{sim.fleets[fleet].cfg.collapse} a minute</b>
          </div>
          <input
            type="range" id="collapse" min={0} max={12} step={1} value={sim.fleets[fleet].cfg.collapse} disabled={isFixed(sim, 'collapse')}
            onChange={(e) => configure({ collapse: Number(e.target.value) })}
          />
          <div className="note">
            How often the canyon gives way, each time dropping {sim.level.caveIn ?? 40} units of rubble. Nobody is told
            where: diggers find it by seeing it.
          </div>
        </Ctl>
      )}
    </section>
  );
}

/** Contested Ground: how hostile the rival fleet is, and how your haulers treat it. */
export function RivalPanel({ sim, fleet = 0, configure }: ConfigProps) {
  const c = sim.fleets[fleet].cfg;
  const r = rivalFleet(sim)!;
  const haulers = sim.agents.filter((a) => a.fleet === r.id && a.role === 'hauler').length;
  const guards = sim.agents.filter((a) => a.fleet === r.id && a.role === 'guard').length;
  const scouts = sim.agents.filter((a) => a.fleet === r.id && a.role === 'scout').length;
  return (
    <section className="panel">
      <h3>
        <em>R</em>The rival fleet
      </h3>
      <div className="note">
        {haulers} haulers and {scouts} scouts{c.rival !== 'passive' ? `, and ${guards} guards` : ''}, from a base that mirrors yours. The
        rival works exactly as your fleet does; only its guards differ. So far it has taken {r.delivered} ore home.
      </div>
      <Ctl fixed={isFixed(sim, 'rival')}>
        <div className="row">
          <span>How hostile</span>
          <b>{c.rival}</b>
        </div>
        <Segmented<RivalStance>
          label="How hostile the rival is"
          value={c.rival}
          onChange={(rival) => configure({ rival })}
          options={[
            { value: 'passive', label: 'Passive' },
            { value: 'pushy', label: 'Pushy' },
            { value: 'hostile', label: 'Hostile' },
          ]}
        />
        <div className="note">{RIVAL_NOTE[c.rival]}</div>
      </Ctl>
      <Ctl fixed={isFixed(sim, 'contest')}>
        <div className="row">
          <span>Your haulers</span>
          <b>{c.contest === 'share' ? 'work alongside' : 'keep clear'}</b>
        </div>
        <Segmented<Contest>
          label="How your haulers treat the rival"
          value={c.contest}
          onChange={(contest) => configure({ contest })}
          options={[
            { value: 'share', label: 'Work alongside' },
            { value: 'avoid', label: 'Keep clear' },
          ]}
        />
        <div className="note">{CONTEST_NOTE[c.contest]}</div>
      </Ctl>
    </section>
  );
}

const TRAIL_PICK_NOTE: Record<TrailPick, string> = {
  likely: 'A hauler at a fork picks at random, more likely the stronger-smelling branch: twice the scent, twice as likely. This is how ants are usually modelled. Most haulers follow the busy trail, and a few try the others.',
  always: 'A hauler at a fork always takes the strongest-smelling branch. Haulers crowd onto one route, and a strong trail always wins, false or not.',
};

/** How a hauler on trails picks a branch at a fork: usually the stronger, or always the strongest. */
function TrailPickCtl({ sim, fleet = 0, configure }: ConfigProps) {
  const c = sim.fleets[fleet].cfg;
  const pick = c.trailPick ?? 'likely';
  return (
    <Ctl dim={c.comm !== 'trails'} fixed={isFixed(sim, 'trailPick')}>
      <div className="row">
        <span>At a fork in the trail</span>
        <b>{pick === 'always' ? 'always the strongest' : 'usually the stronger'}</b>
      </div>
      <Segmented<TrailPick>
        label="Which branch a hauler takes at a fork in the trail"
        value={pick}
        onChange={(trailPick) => configure({ trailPick })}
        options={[
          { value: 'likely', label: 'Usually the stronger' },
          { value: 'always', label: 'Always the strongest' },
        ]}
      />
      <div className="note">{TRAIL_PICK_NOTE[pick]}</div>
    </Ctl>
  );
}

/**
 * Lure: how long a hauler doubts trails after one led it to nothing, and how many of the rival's agents are forgers (a
 * setting of the world). Nothing tells a hauler a trail was forged: it only knows that a trail ended in nothing.
 */
export function LurePanel({ sim, configure }: ConfigProps) {
  const c = sim.fleets[0].cfg;
  const doubt = c.doubt ?? 0;
  const forgers = c.forgers ?? 0;
  const r = rivalFleet(sim);
  const count = (fleet: number, role: string) => sim.agents.filter((a) => a.fleet === fleet && a.role === role).length;
  const most = sim.level.budget - 3;
  return (
    <section className="panel">
      <h3>
        <em>L</em>Trust and the forgers
      </h3>
      <div className="note">
        Your colony: {count(0, 'scout')} scouts and {count(0, 'hauler')} haulers. The rival: {r ? count(r.id, 'scout') : 0} scouts,{' '}
        {r ? count(r.id, 'hauler') : 0} haulers and {r ? count(r.id, 'forger') : 0} forgers. Each forger takes a hauler's place: it carries no ore,
        and lays your scent where there is none to find.
      </div>
      <div className="ctl">
        <div className="row">
          <label htmlFor="lure-doubt">Doubt after a dead end</label>
          <b>{doubt ? `${doubt} s` : 'none'}</b>
        </div>
        <input type="range" id="lure-doubt" min={0} max={120} step={5} value={doubt} onChange={(e) => configure({ doubt: Number(e.target.value) })} />
        <div className="note">
          {doubt
            ? `A hauler that followed a trail to nothing ignores every trail for ${doubt} s, real ones too, and searches on its own.`
            : 'A hauler that followed a trail to nothing follows the next trail it smells, at once.'}{' '}
          It cannot tell a forged trail from a real one; it only knows the last one ended in nothing. The rival's haulers never doubt: nobody forges their trails.
        </div>
      </div>
      <TrailPickCtl sim={sim} configure={configure} />
      <div className="ctl">
        <div className="row">
          <label htmlFor="lure-forgers">Rival forgers</label>
          <b>{forgers} of {sim.level.budget}</b>
        </div>
        <input type="range" id="lure-forgers" min={0} max={most} step={1} value={Math.min(forgers, most)} onChange={(e) => configure({ forgers: Number(e.target.value) })} />
        <div className="note">A setting of the world: how many of the rival's agents are forgers rather than haulers. A few forgers cost your haulers time, and on a shared field the rival takes the ore they miss. More are not better: each one is a hauler the rival does without.</div>
      </div>
    </section>
  );
}

/**
 * Hidden in Plain Sight: how many of your haulers wear dark coats, the rest pale. How the colony is built: a coat tells
 * nobody anything, it only decides what a guard can see against the ground.
 */
export function CoatPanel({ sim, configure }: ConfigProps) {
  const c = sim.fleets[0].cfg;
  const r = rivalFleet(sim);
  const count = (fleet: number, role: string) => sim.agents.filter((a) => a.fleet === fleet && a.role === role).length;
  const n = count(0, 'hauler');
  const dark = Math.round((c.dark ?? 0.5) * n);
  const camo = sim.level.camo!;
  return (
    <section className="panel">
      <h3>
        <em>L</em>Coats and the ground
      </h3>
      <div className="note">
        Your colony: {count(0, 'scout')} scouts and {n} haulers. The rival: {r ? count(r.id, 'scout') : 0} scouts, {r ? count(r.id, 'hauler') : 0} haulers and{' '}
        {r ? count(r.id, 'guard') : 0} guards, which knock the load out of any hauler of yours they catch.
      </div>
      <div className="ctl">
        <div className="row">
          <label htmlFor="coat-dark">Dark coats</label>
          <b>{dark} of {n} haulers</b>
        </div>
        <input type="range" id="coat-dark" min={0} max={n} step={1} value={dark} onChange={(e) => configure({ dark: n ? Number(e.target.value) / n : 0.5 })} />
        <div className="note">
          {dark === 0 ? 'Every hauler wears a pale coat.' : dark === n ? 'Every hauler wears a dark coat.' : `${dark} haulers wear dark coats and ${n - dark} pale.`} A guard
          cannot see a hauler whose coat matches the ground under it{camo.near ? ` from more than ${camo.near} cells` : ''}, unless it caught one of that coat in
          the last {camo.image} s and is looking for it. One that stands out it sees from 7 cells.
        </div>
      </div>
    </section>
  );
}

export function PolicyPanel({ sim, fleet = 0, configure }: ConfigProps) {
  const p = sim.fleets[fleet].cfg.policy;
  return (
    <section className="panel">
      <h3>
        <em>C</em>Right of way
      </h3>
      <Segmented<Policy>
        label="Right of way"
        value={p}
        onChange={(policy) => configure({ policy })}
        options={[
          { value: 0, label: 'Stubborn' },
          { value: 1, label: 'Shuffle' },
          { value: 2, label: 'Priority' },
        ]}
      />
      <div className="note">{POLICY_NOTE[p]}</div>
    </section>
  );
}

/** What the agent is heading for, in its own terms: only what it has seen or heard. */
function targetText(a: Agent) {
  if (a.target) {
    const how = a.state === 'verify' ? 'checking ore it spotted at' : 'deposit at';
    return `${how} (${a.target.x},${a.target.y})`;
  }
  if (a.mem && a.known.get(a.mem)?.has !== false) return `remembers (${a.mem.x},${a.mem.y})`;
  return 'none';
}

/** How an agent's time per step compares with its role's. Agents differ: see VARY in sim.ts. */
function paceText(pace: number, role: string): string {
  const pct = Math.round(Math.abs(pace - 1) * 100);
  if (pct < 2) return `a typical ${role}`;
  return pace > 1 ? `${pct}% slower per step than a typical ${role}` : `${pct}% quicker per step than a typical ${role}`;
}

export function Inspector({ sim, selectedId }: { sim: Sim; selectedId: number | null }) {
  const a = selectedId != null ? sim.byId.get(selectedId) : undefined;
  if (!a) {
    return (
      <section className="panel inspect">
        <h3>
          <em>ID</em>Inspector
        </h3>
        <p className="note">Click any agent on the map.</p>
      </section>
    );
  }
  return (
    <section className="panel inspect">
      <h3>
        <em>ID</em>
        {a.worker ? `Worker, ${a.role === FILLER ? 'hauling' : 'digging'}` : capitalize(ROLES[a.role].name)} {agentLabel(a)}
      </h3>
      <dl>
        <dt>Doing</dt>
        <dd>
          {a.blocked > 3
            ? 'blocked by another agent'
            : a.lead && !a.carry && a.state !== 'mining'
              ? LEAD_TEXT[a.lead]
              : STATE_TEXT[a.state]}
        </dd>
        <dt>Carrying</dt>
        <dd>{a.carry ? `${a.carry} ore` : a.load ? `${a.load} rubble` : 'nothing'}</dd>
        <dt>Target</dt>
        <dd>{targetText(a)}</dd>
        <dt>Waiting</dt>
        <dd>{a.blocked ? `${a.blocked} ticks` : 'no'}</dd>
        <dt>Sees</dt>
        <dd>{vision(a)} cells around it</dd>
        {a.pace !== 1 && a.state !== 'planted' && (
          <>
            <dt>Pace</dt>
            <dd>{paceText(a.pace, ROLES[a.role].name)}</dd>
          </>
        )}
        {a.cap !== 1 && ROLES[a.role].capacity >= 2 && (
          <>
            <dt>Load</dt>
            <dd>{(ROLES[a.role].capacity * a.cap).toFixed(1)} units on average, against {ROLES[a.role].capacity} for its role</dd>
          </>
        )}
        {a.worker && (
          <>
            <dt>Urge to dig</dt>
            <dd>
              {Math.round(a.drive)}, against its threshold of {Math.round(thresholdOf(sim, a))}
              {a.role === FILLER
                ? a.cut ? '. Cut off from the ore' : ''
                : `. Back to hauling below ${Math.round(thresholdOf(sim, a) * (1 - cfgOf(sim, a).gap))}`}
            </dd>
          </>
        )}
        {cfgOf(sim, a).comm === 'radio' && (
          <>
            <dt>Knows of</dt>
            <dd>{knownText(a.known)}</dd>
          </>
        )}
      </dl>
    </section>
  );
}

/** One slider in the colony panel. */
interface GrowthKnob {
  key: Exclude<keyof Growth, 'start'>;
  label: string;
  min: number;
  max: number;
  step: number;
  show: (v: number) => string;
  note: (g: Growth) => string;
}

const GROWTH_KNOBS: GrowthKnob[] = [
  {
    key: 'cap', label: 'Most agents', min: 10, max: 200, step: 5, show: (v) => `${v}`,
    note: (g) => `The colony builds no more once it has ${g.cap}, however full the store. Agents already alive are not taken apart.`,
  },
  {
    key: 'cost', label: 'Birth cost', min: 1, max: 10, step: 1, show: (v) => `${v} ore`,
    note: (g) => `A new agent is built at base whenever the store holds ${g.cost} ore, at most one a tenth of a second, while a cell at base is free.`,
  },
  {
    key: 'upkeep', label: 'Upkeep', min: 0, max: 1.5, step: 0.05, show: (v) => `${v.toFixed(2)} ore/min`,
    note: (g) => `Each agent eats ${g.upkeep.toFixed(2)} ore a minute from the store. When the store is empty, the colony goes hungry, and every ${g.cost} ore it cannot pay costs one agent: the one nearest the end of its working life.`,
  },
  {
    key: 'life', label: 'Working life', min: 60, max: 900, step: 30, show: (v) => `${v} s`,
    note: () => 'How long an agent works, on average, before it wears out. Each one\'s is a quarter more or less. A change reaches only agents built from then on.',
  },
  {
    key: 'regrow', label: 'Regrowth', min: 0, max: 5, step: 0.25, show: (v) => `${v.toFixed(2)}`,
    note: () => 'A setting of the world. How fast deposits grow back in place: fastest when half full, slower when nearly full or nearly empty, and not at all from empty.',
  },
  {
    key: 'seep', label: 'Seepage', min: 0, max: 0.2, step: 0.01, show: (v) => `${Math.round(v * 100)}% a minute`,
    note: (g) => `A setting of the world. Ore that seeps back into every deposit each minute, even one stripped bare, as a share of its full size.${(g.seep ?? 0) === 0 ? ' At 0, a deposit stripped bare stays empty for good.' : ''}`,
  },
];

/** What the player sets on a colony that evolves: how often a newborn differs from its parent, and when the near ore fades. */
const EVOLVE_KNOBS: { key: keyof Evolve; label: string; min: number; max: number; step: number; show: (v: number) => string; note: (e: Evolve) => string }[] = [
  {
    key: 'mutation', label: 'Mutation', min: 0, max: 0.3, step: 0.01, show: (v) => `${Math.round(v * 100)}%`,
    note: (e) => `The chance a newborn is one type lighter or heavier than the hauler it takes after.${e.mutation === 0 ? ' At 0, a type that dies out never comes back.' : ''}`,
  },
  {
    key: 'fade', label: 'Near ore fades from', min: 0, max: 900, step: 30, show: (v) => (v ? clockOf(v) : 'never'),
    note: (e) => (e.fade ? `A setting of the world. From ${clockOf(e.fade)} the ore near base grows back more and more slowly.` : 'A setting of the world. The ore near base keeps growing back as fast as ever.'),
  },
  {
    key: 'fadeFor', label: 'Fading takes', min: 60, max: 900, step: 30, show: (v) => clockOf(v),
    note: () => 'How long the near ore takes, once it starts, to slow to a fortieth of what it was.',
  },
];
/** How readily a colony takes alarm and breeds guards (Config.breed), on missions where colonies breed guards. A rival follows them. */
const BREED_KNOBS: { key: 'threshold' | 'halfLife' | 'inhibit'; label: string; min: number; max: number; step: number; show: (v: number) => string; note: (b: Breed) => string }[] = [
  {
    key: 'threshold', label: 'Alarm stirs at', min: 0.02, max: 0.3, step: 0.01, show: (v) => `1 knock per ${Math.round(1 / v)} haulers`,
    note: (b) => `How much recent hurt it takes to stir a colony; the rival follows your settings. At this much, a newborn is a guard about ${Math.round((b.base + b.most / 2) * 100)}% of the time; with none, ${Math.round(b.base * 100)}%. Fewer haulers per knock means slower to alarm.`,
  },
  {
    key: 'halfLife', label: 'Alarm fades by half in', min: 10, max: 120, step: 5, show: (v) => `${v} s`,
    note: () => 'How long a colony remembers a hurt. The longer, the longer it goes on breeding guards after the knocking stops.',
  },
  {
    key: 'inhibit', label: 'Guards at most', min: 0.1, max: 0.8, step: 0.05, show: (v) => `${Math.round(v * 100)}% of a colony`,
    note: () => 'Once guards make up this share of a colony, it breeds no more of them, however alarmed it is.',
  },
];

/** How many haulers of each type the colony has now, as a bar from light to heavy with counts. */
function EvolveCounts({ sim, fleet }: { sim: Sim; fleet: number }) {
  const n = new Array(GENE.types).fill(0);
  for (const a of sim.agents) if (a.fleet === fleet && a.role === 'hauler' && a.gene !== null) n[a.gene]++;
  const total = n.reduce((a, b) => a + b, 0) || 1;
  return (
    <div className={`type-counts${sim.fleets[fleet].opponent ? ' rival' : ''}`} aria-label="Haulers by type">
      <div className="type-bar" aria-hidden="true">
        {n.map((k, i) => (k ? <i key={i} className={`t${i}`} style={{ flexGrow: k / total }} /> : null))}
      </div>
      <ul className="legend-row">
        {n.map((k, i) => (
          <li key={i}>
            <i className={`t${i}`} /> {GENE.names[i]} {k}
          </li>
        ))}
      </ul>
    </div>
  );
}

const guardsOf = (sim: Sim, fleet: number) => sim.agents.filter((a) => a.fleet === fleet && a.role === 'guard').length;

const clockOf = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

/** The colony's birth and death rules, and how fast ore comes back, on missions where the colony grows. */
export function GrowthPanel({ sim, fleet = 0, configure }: ConfigProps) {
  const c = sim.fleets[fleet].cfg;
  const g = c.growth;
  if (!g) return null;
  const alive = sim.agents.filter((a) => a.fleet === fleet && a.role !== 'beacon').length;
  const plan = fleetPlan(sim, sim.fleets[fleet]);
  const crew = Object.values(plan).reduce((a, b) => a + (b ?? 0), 0);
  return (
    <section className="panel">
      <h3>
        <em>A</em>The colony
      </h3>
      <div className="note">
        {c.breed ? (
          <>
            {alive} agents, {guardsOf(sim, fleet)} of them guards, {Math.floor(sim.fleets[fleet].store)} ore in store. A newborn is a guard
            more often the more alarm its colony's hurt haulers have brought home. No agent knows any of this: births, upkeep and wear
            are flows of the world, not anything an agent decides.
          </>
        ) : (
          <>
            {alive} agents, {Math.floor(sim.fleets[fleet].store)} ore in store. {plan.scout ?? 0} in every {crew} built are scouts, the rest
            haulers. No agent knows any of this: births, upkeep and wear are flows of the world, not anything an agent decides.
          </>
        )}
      </div>
      {c.evolve && c.breed && <h4 className="type-head">Your haulers</h4>}
      {c.evolve && <EvolveCounts sim={sim} fleet={fleet} />}
      {c.evolve && c.breed &&
        sim.fleets
          .filter((f) => f.opponent)
          .map((f) => (
            <div key={f.id}>
              <h4 className="type-head">The rival's haulers: {sim.agents.filter((a) => a.fleet === f.id && a.role !== 'beacon').length} agents, {guardsOf(sim, f.id)} of them guards</h4>
              <EvolveCounts sim={sim} fleet={f.id} />
            </div>
          ))}
      {c.evolve
        ? EVOLVE_KNOBS.filter((k) => !c.breed || k.key === 'mutation').map((k) => (
            <div className="ctl" key={k.key}>
              <div className="row">
                <label htmlFor={`evolve-${k.key}`}>{k.label}</label>
                <b>{k.show(c.evolve![k.key])}</b>
              </div>
              <input
                type="range" id={`evolve-${k.key}`} min={k.min} max={k.max} step={k.step} value={c.evolve![k.key]}
                onChange={(e) => configure({ evolve: { ...c.evolve!, [k.key]: Number(e.target.value) } })}
              />
              <div className="note">{k.note(c.evolve!)}</div>
            </div>
          ))
        : null}
      {c.breed &&
        BREED_KNOBS.map((k) => (
          <div className="ctl" key={k.key}>
            <div className="row">
              <label htmlFor={`breed-${k.key}`}>{k.label}</label>
              <b>{k.show(c.breed![k.key])}</b>
            </div>
            <input
              type="range" id={`breed-${k.key}`} min={k.min} max={k.max} step={k.step} value={c.breed![k.key]}
              onChange={(e) => configure({ breed: { ...c.breed!, [k.key]: Number(e.target.value) } })}
            />
            <div className="note">{k.note(c.breed!)}</div>
          </div>
        ))}
      {!c.evolve && GROWTH_KNOBS.map((k) => (
        <div className="ctl" key={k.key}>
          <div className="row">
            <label htmlFor={`growth-${k.key}`}>{k.label}</label>
            <b>{k.show(g[k.key] ?? 0)}</b>
          </div>
          <input
            type="range" id={`growth-${k.key}`} min={k.min} max={k.max} step={k.step} value={g[k.key] ?? 0}
            onChange={(e) => configure({ growth: { ...g, [k.key]: Number(e.target.value) } })}
          />
          <div className="note">{k.note(g)}</div>
        </div>
      ))}
    </section>
  );
}

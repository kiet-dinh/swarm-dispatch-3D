import { TPS, fleetLetter, onLure, played, population, rivalFleet, routeOpen, stats, player } from '../sim';
import type { Sim } from '../sim';
import { formatTicks, pct } from '../game/format';

/**
 * A tile's second line: always on its own line and never wrapping, so a tile is the same height whatever it says and the
 * strip does not jump as figures grow. Cut short with an ellipsis where the tile is narrow, the whole of it on hover.
 */
function Sub({ text }: { text: string }) {
  return <small title={text}>{text}</small>;
}

/** Mission status strip above the map. */
export function Hud({ sim }: { sim: Sim }) {
  const { explored, waitFrac } = stats(sim);
  const minutes = Math.max(sim.tick / TPS / 60, 1 / 60);
  const deadlocked = sim.stuck >= 2;
  const route = sim.level.route;
  const last = sim.trace.route[sim.trace.route.length - 1];
  // The fleets the player sets get a tile each; a rival the player does not set gets its own tile.
  const tiles = played(sim);
  // Lure's rival forges trails and carries nothing: its tile counts what the forgeries cost instead.
  const lure = !!sim.level.lure;
  const rival = rivalFleet(sim);
  const total = tiles.reduce((n, f) => n + f.delivered, 0);
  const multi = tiles.length > 1;
  const rate = (n: number) => (sim.tick ? (n / minutes).toFixed(1) : '0.0');
  // With a rival, its ore counts toward all the ore taken from the field.
  const field = total + (rival?.delivered ?? 0);
  const oreRate = multi ? tiles.map((f) => `${fleetLetter(f.id)} ${rate(f.delivered)}`).join(' · ') : rate(player(sim).delivered);
  return (
    <div className="hud">
      {multi &&
        tiles.map((f) => (
          <div key={f.id} className={`stat fleet-stat${f.id ? ' fleet-b' : ''}`}>
            <span className="stat-label">{fleetLetter(f.id)}: {f.name}</span>
            <output>
              {f.delivered} <Sub text={`${(total ? (f.delivered / total) * 100 : 0).toFixed(1)}% of all ore`} />
            </output>
            <div className="bar" aria-hidden="true">
              <i style={{ width: `${total ? (f.delivered / total) * 100 : 0}%` }} />
            </div>
          </div>
        ))}
      {!multi && (
      <div className="stat">
        <span className="stat-label">Ore delivered</span>
        {sim.quota > 0 ? (
          <>
            <output>
              {player(sim).delivered} <Sub text={`/ ${sim.quota}`} />
            </output>
            <div className="bar" aria-hidden="true">
              <i style={{ width: `${Math.min(100, (player(sim).delivered / sim.quota) * 100)}%` }} />
            </div>
          </>
        ) : (
          <output>{player(sim).delivered}</output>
        )}
      </div>
      )}
      {sim.level.growth && (
        <div className={`stat wide${player(sim).hunger > 0 ? ' warn' : ''}`}>
          <span className="stat-label">Colony</span>
          <output>
            {population(sim)}{' '}
            <Sub text={`${Math.floor(player(sim).store)} ore in store · ${player(sim).born} born · ${player(sim).aged + player(sim).starved} died`} />
          </output>
        </div>
      )}
      {route && last !== undefined && (
        <div className={`stat${last > route.open ? ' warn' : ''}`}>
          <span className="stat-label">Short way</span>
          <output>
            {last > route.open ? 'Closed' : 'Open'} {sim.tick > 0 && <Sub text={pct(routeOpen(sim))} />}
          </output>
        </div>
      )}
      <div className="stat">
        <span className="stat-label">Time left</span>
        <output>{formatTicks(sim.limit - sim.tick)}</output>
      </div>
      <div className="stat">
        <span className="stat-label">Ore / min</span>
        <output title={oreRate}>
          {oreRate}
          {rival && <Sub text={`rival ${rate(rival.delivered)}`} />}
        </output>
      </div>
      {rival && (
        <div className={`stat wide${player(sim).lost ? ' warn' : ''}`}>
          <span className="stat-label">Rival's ore</span>
          <output>
            {rival.delivered}{' '}
            <Sub text={`${(field ? (rival.delivered / field) * 100 : 0).toFixed(1)}% of all ore${player(sim).lost > 0 ? `, ${player(sim).lost} of yours knocked loose` : ''}`} />
          </output>
        </div>
      )}
      {sim.level.camo && (
        <div className="stat wide">
          <span className="stat-label">Slipped past guards / caught</span>
          <output>
            {sim.trace.evaded} / {sim.trace.caught.shown + sim.trace.caught.hidden}{' '}
            <Sub text={`caught ${sim.trace.caught.shown} standing out · ${sim.trace.caught.hidden} matching · ${sim.fleets[0].lost} ore knocked loose`} />
          </output>
        </div>
      )}
      {lure && (
        <div className={`stat wide${onLure(sim) ? ' warn' : ''}`}>
          <span className="stat-label">On false trails</span>
          <output>
            {onLure(sim)}{' '}
            <Sub text={`haulers now · ${Math.round(sim.trace.lureTicks / TPS / 60)} hauler-min lost · ${sim.trace.misled} led to nothing`} />
          </output>
        </div>
      )}
      {!route && (
        <div className="stat">
          <span className="stat-label">{multi ? 'Mapped, both' : rival || lure ? 'Mapped by you' : 'Mapped'}</span>
          <output>{pct(explored)}</output>
        </div>
      )}
      <div className={`stat${deadlocked ? ' warn' : ''}`}>
        <span className="stat-label">{multi ? 'Waiting, A' : 'Waiting'}</span>
        <output title={deadlocked ? `Deadlock ×${sim.stuck}` : undefined}>{deadlocked ? `Deadlock ×${sim.stuck}` : pct(waitFrac)}</output>
      </div>
    </div>
  );
}

import { Fragment, useState } from 'react';
import type { ReactNode } from 'react';
import { ACTIVITY_LABEL } from '../sim';
import type { Sim } from '../sim';
import { ACTIVITY_SLOT, ActivityTimeline, FleetOre, FlowChart, GrowthChart, GuardRace, HAULER_KEYS, LureChart, RoleTimeline, ShareChart, CamoChart, HuntChart, TypeMix, TypeYield } from './Dynamics';

/** The charts that carry a mission's lesson, as the run goes, each under its heading. */
function chartsFor(sim: Sim): ReactNode {
  const level = sim.level;
  if (sim.fleets[0].cfg.breed)
    return (
      <>
        <h3>Each colony's guards</h3>
        <GuardRace sim={sim} compact />
        {/* Two colonies here, so the evolution charts say whose they are: they trace yours. */}
        <h3>Your colony's make-up</h3>
        <TypeMix sim={sim} compact />
        <h3>Ore each of your haulers brings home</h3>
        <TypeYield sim={sim} compact />
        {sim.fleets.slice(1).map((f) => (
          <Fragment key={f.id}>
            <h3>The rival colony's make-up</h3>
            <TypeMix sim={sim} compact fleet={f.id} />
            <h3>Ore each of the rival's haulers brings home</h3>
            <TypeYield sim={sim} compact fleet={f.id} />
          </Fragment>
        ))}
      </>
    );
  if (sim.fleets[0].cfg.evolve)
    return (
      <>
        <h3>The colony's make-up</h3>
        <TypeMix sim={sim} compact />
        <h3>Ore each hauler brings home</h3>
        <TypeYield sim={sim} compact />
      </>
    );
  if (level.switching)
    return (
      <>
        <h3>Hauling and digging</h3>
        <RoleTimeline sim={sim} compact />
      </>
    );
  if (level.faults?.length)
    return (
      <>
        <h3>The canyon: rubble in, rubble out</h3>
        <FlowChart sim={sim} compact />
      </>
    );
  if (level.growth)
    return (
      <>
        <h3>The colony and its ore</h3>
        <GrowthChart sim={sim} compact />
      </>
    );
  if (level.camo)
    return (
      <>
        <h3>Your share of the field</h3>
        <ShareChart sim={sim} compact />
        <h3>Each colony's ore home</h3>
        <FleetOre sim={sim} compact />
        <h3>Your haulers and the guards</h3>
        <CamoChart sim={sim} compact />
        <h3>What the guards are looking for</h3>
        <HuntChart sim={sim} compact />
      </>
    );
  if (level.lure)
    return (
      <>
        <h3>Your share of the field</h3>
        <ShareChart sim={sim} compact />
        <h3>Each colony's ore home</h3>
        <FleetOre sim={sim} compact />
        <h3>False trails</h3>
        <LureChart sim={sim} compact />
      </>
    );
  if (sim.fleets.length > 1)
    return (
      <>
        <h3>Each fleet's ore home</h3>
        <FleetOre sim={sim} compact />
      </>
    );
  return (
    <>
      <h3>Where the haulers' time goes</h3>
      <ActivityTimeline sim={sim} series={sim.trace.haulerSeries} keys={HAULER_KEYS} slot={ACTIVITY_SLOT} label={ACTIVITY_LABEL} who="haulers" compact />
    </>
  );
}

/**
 * Charts drawn as the run goes, under the map: the one or two that carry this mission's lesson, so the player sees
 * it happen rather than reading about it afterwards. They are the run report's charts, on the same time axis,
 * filling in from the left.
 */
export function LiveStrip({ sim }: { sim: Sim }) {
  const [open, setOpen] = useState(true);
  return (
    <section className="live-strip" aria-label="Live charts">
      <button type="button" className="btn live-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {open ? 'Hide live charts' : 'Show live charts'}
      </button>
      {open && (sim.trace.delivered.length > 1 ? chartsFor(sim) : <p className="note">The charts fill in as the run goes.</p>)}
    </section>
  );
}

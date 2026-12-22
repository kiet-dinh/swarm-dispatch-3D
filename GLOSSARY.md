# Swarm Dispatch

A deterministic grid simulation of autonomous mining swarms, with interchangeable 2D and 3D map views that observe simulation state without mutating it.

## Simulation & Perspective

**Sim**:
The deterministic grid simulation of a mining mission, owning the terrain, deposits, **Fleets**, and **Agents**.
_Avoid_: Game state, engine

**Fleet**:
A group of **Agents** operating from a shared base with its own **Visibility**, configuration, and scent trail **Signals**.
_Avoid_: Team, faction

**Rival Fleet**:
An opponent **Fleet** competing on the same map, revealed only within an observing **Fleet**'s **Visibility**.
_Avoid_: Enemy, AI fleet

**View Fleet**:
The perspective selected for the map display—either a single **Fleet**'s **Visibility** or the combined sightings of all **Fleets**.
_Avoid_: Fog filter, camera mode

**Visibility**:
The set of map cells a **Fleet** has observed, gating which terrain, **Ore** deposits, and opposing **Agents** may be shown.
_Avoid_: Sight map, vision state

**Terrain Version**:
A monotonic revision counter indicating that terrain, **Rubble**, or **Visibility** geometry has changed.

## Units & Payloads

**Agent**:
An autonomous unit belonging to a **Fleet**, occupying a single grid cell with a role (Scout, Hauler, Digger, Beacon, Guard, or Forger).
_Avoid_: Bot, drone, entity

**Forger**:
A **Rival Fleet** role that lays a false **Signal**: scent in another **Fleet**'s own trail, branching off to nothing.
_Avoid_: Stigmergy (a forged trail is still a signal), saboteur

**Ore**:
The collectible mineral found in deposits and carried by Hauler **Agents** back to base.
_Avoid_: Resource, cargo, loot

**Rubble**:
Diggable obstruction occupying a map cell that shrinks as Digger **Agents** clear and carry it away.
_Avoid_: Debris, dirt, soft rock

## Coordination

**Signal**:
Any modification or broadcast whose main job is to inform another **Agent**, including radio pings, links between planted Beacon **Agents**, the Common Picture board, and **Fleet** scent trails.
_Avoid_: Stigmergy (never call trails, markers, beacons, or radio stigmergic)

**Stigmergy**:
Indirect coordination strictly of the form work → environmental state → work, comprising **Ore** deposit depletion, Digger **Agents** moving **Rubble**, and worn paths.
_Avoid_: Signal, trail, scent

## Rendering

**Read-Only Mirror**:
A renderer-owned record of **Agent** poses and visual state used to animate between simulation ticks without mutating the **Sim**.
_Avoid_: Shadow sim, sim cache

**Tactical 3D**:
The crisp, geometric 3D map view (`3D`) that renders terrain and **Agents** with minimal primitives for high readability and low GPU overhead.
_Avoid_: Classic 3D, basic 3D, legacy 3D

**Diorama 3D**:
The opt-in enhanced 3D map view (`3D+`) featuring stylized miniature mech **Agents**, procedural surface shading, **Cosmetic Physics**, and optional **Selective Bloom**.
_Avoid_: Enhanced 3D, rich mode, HD 3D

**Cosmetic Physics**:
Strictly read-only secondary motion and particle effects in **Diorama 3D**—such as suspension tilt, **Rubble** rockfalls, and **Ore** sparks—derived from **Sim** state diffs without ever feeding back into **Sim** logic.
_Avoid_: Rigid-body physics, sim physics

**Selective Bloom**:
An optional post-processing glow in **Diorama 3D** restricted to high-luminance emissive accents (such as **Ore** crystals, mech visors, and active **Signals**) so terrain and HUD overlays remain crisp.
_Avoid_: Full-screen bloom, HDR mode

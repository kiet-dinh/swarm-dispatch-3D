import { useCallback, useEffect, useState } from 'react';
import { LEVELS, atDefaults, fleetLetter, played, rivalFleet } from './sim';
import { useGame } from './game/useGame';
import type { Speed } from './game/useGame';
import { MissionBar } from './components/MissionBar';
import { Hud } from './components/Hud';
import { MapCanvas } from './components/MapCanvas';
import { ChatterLog } from './components/ChatterLog';
import { AgentLegend } from './components/AgentLegend';
import { LiveStrip } from './components/LiveStrip';
import { RunReport } from './components/RunReport';
import { Intro } from './components/Intro';
import { introSeen, markIntroSeen } from './game/storage';
import { BriefPanel, CommsPanel, DigPanel, FleetPanel, GrowthPanel, Inspector, LurePanel, CoatPanel, PolicyPanel, RivalPanel, WorkPanel } from './components/Panels';
import { Segmented } from './components/Segmented';

const SPEEDS: Speed[] = [1, 2, 4, 8, 16, 64, 'max'];
/** At Max the map redraws this often, so the frame's time goes to the sim. */
const MAX_DRAW_MS = 100;

export default function App() {
  const g = useGame();
  const { sim } = g;
  // On missions with several fleets, the controls edit the fleet picked in the tabs.
  // A rival the player does not set gets no tab: its stance is set in its own panel.
  const tabs = played(sim);
  const multi = tabs.length > 1;
  const rival = rivalFleet(sim);
  const fleet = multi ? Math.min(g.fleet, tabs.length - 1) : 0;
  const configure = useCallback((patch: Parameters<typeof g.configure>[0]) => g.configure(patch, fleet), [g, fleet]);
  // The introduction opens by itself on a first visit, and from its button any time after.
  const [introOpen, setIntroOpen] = useState(() => !introSeen());
  const closeIntro = useCallback(() => {
    setIntroOpen(false);
    markIntroSeen();
  }, []);

  // Space bar starts and pauses, unless focus is on a control that uses the key itself.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName ?? '').toUpperCase();
      if (e.code === 'Space' && tag !== 'INPUT' && tag !== 'BUTTON') {
        e.preventDefault();
        g.toggleRun();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [g.toggleRun]);

  const runLabel = sim.over ? 'Run again' : g.running ? 'Pause' : sim.tick ? 'Resume' : 'Start mission';

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <h1>Swarm Dispatch</h1>
          <p>You can't steer the agents. You set the rules they follow, then watch what the group does.</p>
        </div>
        <MissionBar current={g.levelIndex} stars={g.stars} onPick={(i) => g.loadLevel(i)} onIntro={() => setIntroOpen(true)} />
      </header>
      {introOpen && (
        <Intro
          current={g.levelIndex}
          onClose={closeIntro}
          onPlay={(i) => {
            if (i !== g.levelIndex) g.loadLevel(i);
            closeIntro();
          }}
        />
      )}

      <div className="stage">
        <section className="field" aria-label="Field map">
          <Hud sim={sim} />
          {(multi || rival) && (
            <div className="viewbar">
              <span>Map shows</span>
              <Segmented<string>
                label="Whose sightings the map shows"
                value={g.viewFleet == null ? 'all' : String(g.viewFleet)}
                onChange={(v) => g.setViewFleet(v === 'all' ? null : Number(v))}
                options={
                  multi
                    ? [
                        { value: 'all', label: 'Both fleets' },
                        ...tabs.map((f) => ({ value: String(f.id), label: `What ${fleetLetter(f.id)} has seen` })),
                      ]
                    : [
                        { value: 'all', label: 'Both fleets' },
                        { value: '0', label: 'What you have seen' },
                        { value: String(rival!.id), label: 'What the rival has seen' },
                      ]
                }
              />
            </div>
          )}
          <MapCanvas
            simRef={g.simRef}
            selectedId={g.selectedId}
            viewFleet={g.viewFleet}
            onSelect={g.select}
            drawEveryMs={g.running && g.speed === 'max' ? MAX_DRAW_MS : 0}
            speed={g.speed}
            running={g.running}
          >
            {g.debriefOpen && sim.over && (
              <RunReport
                sim={sim}
                hasNext={g.levelIndex < LEVELS.length - 1}
                onRetry={g.retry}
                onNext={() => g.loadLevel(g.levelIndex + 1)}
                onClose={g.closeDebrief}
              />
            )}
          </MapCanvas>
          <div className="runbar">
            <button type="button" className="btn primary" onClick={g.toggleRun}>
              {runLabel}
            </button>
            <div className="speed" role="group" aria-label="Speed">
              {SPEEDS.map((v) => (
                <button
                  key={v} type="button" className="btn" aria-pressed={g.speed === v} onClick={() => g.setSpeed(v)}
                  title={v === 'max' ? 'As fast as this computer can run it; the map redraws a few times a second' : undefined}
                >
                  {v === 'max' ? 'Max' : `${v}×`}
                </button>
              ))}
            </div>
            {sim.over && !g.debriefOpen && (
              <button type="button" className="btn" onClick={g.openDebrief}>
                View report
              </button>
            )}
            <button type="button" className="btn" onClick={g.reset} title="Start this run again from the beginning, on the same map and dice">
              Reset map
            </button>
            {g.newMapLabel && (
              <button type="button" className="btn" onClick={g.newMap} title="Start again with new dice: Reset map and Try again keep the ones you have">
                {g.newMapLabel}
              </button>
            )}
            <button
              type="button" className="btn" onClick={g.resetSettings} disabled={atDefaults(sim)}
              title="Put every rule back to this mission's defaults. Otherwise your rules carry over between runs."
            >
              Reset settings
            </button>
            <span className="hint">Rules can be changed while it runs. Click an agent to see what it is thinking. Scroll or pinch to zoom.</span>
          </div>
          <LiveStrip sim={sim} />
          <AgentLegend sim={sim} />
          <ChatterLog sim={sim} />
        </section>

        <aside className="side">
          <BriefPanel level={sim.level} />
          {multi && (
            <div className={`fleet-tabs fleet-${fleet ? 'b' : 'a'}`} role="tablist" aria-label="Which fleet's rules to set">
              {tabs.map((f) => (
                <button
                  key={f.id} type="button" role="tab" aria-selected={f.id === fleet}
                  className={f.id ? 'tab-b' : 'tab-a'} onClick={() => g.setFleet(f.id)}
                >
                  <b>{fleetLetter(f.id)}</b> {f.name}
                </button>
              ))}
            </div>
          )}
          {sim.level.growth && <GrowthPanel sim={sim} fleet={fleet} configure={configure} />}
          {!sim.level.rivalOnly && !sim.level.growthOnly && (
            <>
              <FleetPanel sim={sim} fleet={fleet} configure={configure} />
              <CommsPanel sim={sim} fleet={fleet} configure={configure} />
              <PolicyPanel sim={sim} fleet={fleet} configure={configure} />
            </>
          )}
          {/* Where colonies breed guards, the rival's stance comes from its alarm, not a setting: the colony panel shows it. */}
          {sim.level.lure && <LurePanel sim={sim} configure={g.configure} />}
          {sim.level.camo && <CoatPanel sim={sim} configure={g.configure} />}
          {rival && !sim.fleets[0].cfg.breed && !sim.level.lure && !sim.level.camo && <RivalPanel sim={sim} configure={g.configure} />}
          {sim.level.switching && <WorkPanel sim={sim} fleet={fleet} configure={configure} />}
          {sim.hasRubble && <DigPanel sim={sim} fleet={fleet} configure={configure} />}
          <Inspector sim={sim} selectedId={g.selectedId} />
        </aside>
      </div>
    </div>
  );
}

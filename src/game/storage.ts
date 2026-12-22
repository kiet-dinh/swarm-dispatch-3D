import { LEVELS } from '../sim';
import type { Settings } from '../sim';

const STARS_KEY = 'swarm-dispatch-stars';
const SETTINGS_KEY = 'swarm-dispatch-settings';

/** Storage can be blocked (private windows, strict settings), so every access is guarded. */
function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* progress just is not remembered */
  }
}

/** Best stars per mission, kept in this browser only. */
export const loadStars = () => load<Record<string, number>>(STARS_KEY, {});
export const saveStars = (stars: Record<string, number>) => save(STARS_KEY, stars);

/** Whether this browser has seen the introduction, so it opens by itself only the first time. */
const INTRO_KEY = 'swarm-dispatch-intro-seen';
export const introSeen = () => load<boolean>(INTRO_KEY, false);
export const markIntroSeen = () => save(INTRO_KEY, true);

/** Which revision of each mission the saved rules were made for (see `Level.revision`). */
const REVISION_KEY = 'swarm-dispatch-settings-revision';
const revisionOf = (id: string) => LEVELS.find((l) => l.id === id)?.revision ?? 0;

/** Saved rules, keeping only those made for each mission's current revision. */
function current<T>(all: Record<string, T>): Record<string, T> {
  const made = load<Record<string, number>>(REVISION_KEY, {});
  const out: Record<string, T> = {};
  for (const [id, v] of Object.entries(all)) if ((made[id] ?? 0) === revisionOf(id)) out[id] = v;
  return out;
}

function saveRevisions() {
  save(REVISION_KEY, Object.fromEntries(LEVELS.map((l) => [l.id, l.revision ?? 0])));
}

/** Drops a saved trail choice from before it was renamed ('strongest' or 'weighted'), so the mission's default stands. */
function knownTrailPick(all: Record<string, Partial<Settings>>) {
  for (const v of Object.values(all)) if (v && v.trailPick !== undefined && v.trailPick !== 'likely' && v.trailPick !== 'always') delete v.trailPick;
  return all;
}

/** The rules last used on each mission, so they survive Try again, mission switches and reloads. */
export const loadSettings = () => current(knownTrailPick(load<Record<string, Partial<Settings>>>(SETTINGS_KEY, {})));
export const saveSettings = (all: Record<string, Partial<Settings>>) => {
  save(SETTINGS_KEY, all);
  saveRevisions();
};

/**
 * The rules last used for the other fleets (B, C...) on missions with several, per mission: index 0 is
 * fleet B. The player's own fleet (A) stays under SETTINGS_KEY, so settings saved before fleets existed
 * load as fleet A unchanged.
 */
const FLEET_SETTINGS_KEY = 'swarm-dispatch-fleet-settings';
export const loadFleetSettings = () => current(load<Record<string, Partial<Settings>[]>>(FLEET_SETTINGS_KEY, {}));
export const saveFleetSettings = (all: Record<string, Partial<Settings>[]>) => save(FLEET_SETTINGS_KEY, all);

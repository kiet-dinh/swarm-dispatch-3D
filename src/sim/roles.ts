import type { Role } from './types';

/**
 * Everything that sets one agent type apart, as data. New agent types start here:
 * add a role, give it a behavior in sim.ts, and a shape and color in the renderer.
 */
export interface RoleDef {
  role: Role;
  /** Display name, singular. */
  name: string;
  /** One letter for labels such as S2 or H5. */
  letter: string;
  /** Cells it can see around itself. */
  vision: number;
  /** Ore it can carry at once. 0 means it carries nothing. */
  capacity: number;
  /** Budget slots it takes. 0 means it comes on top of the budget, up to `max`. */
  cost: number;
  /** The most a fleet may field, whatever the budget: scouts 10, beacons 8. */
  max?: number;
  /** Ticks per step when empty. Lower is faster. */
  stride: number;
  /** Ticks per step when carrying ore. */
  loadedStride: number;
  /** Right-of-way rank under Priority. Carrying ore adds 2. */
  rank: number;
  /** Short line for the fleet legend. */
  blurb: string;
}

export const ROLES: Record<Role, RoleDef> = {
  scout: {
    role: 'scout', name: 'scout', letter: 'S', vision: 7, capacity: 0, cost: 1, max: 10,
    stride: 2, loadedStride: 2, rank: 0, blurb: 'fast, see 7 cells',
  },
  hauler: {
    role: 'hauler', name: 'hauler', letter: 'H', vision: 2, capacity: 1, cost: 1,
    stride: 3, loadedStride: 4, rank: 1, blurb: 'carry ore, see 2',
  },
  // Beacons never move: they are set out before the run, and come on top of the budget.
  beacon: {
    role: 'beacon', name: 'beacon', letter: 'B', vision: 0, capacity: 0, cost: 0, max: 8,
    stride: 2, loadedStride: 2, rank: 0, blurb: 'set out at the start, relay radio far',
  },
  digger: {
    role: 'digger', name: 'digger', letter: 'D', vision: 4, capacity: 4, cost: 1,
    stride: 4, loadedStride: 5, rank: 0, blurb: 'move rubble, see 4',
  },
  // Only a pushy or hostile fleet fields guards (Contested Ground's rival). As quick as an empty hauler,
  // so quicker than a loaded one.
  guard: {
    role: 'guard', name: 'guard', letter: 'G', vision: 7, capacity: 0, cost: 1,
    stride: 3, loadedStride: 3, rank: 0, blurb: 'claim a deposit, push intruders away',
  },
  // Only a rival with forgers fields them (Lure): as far-sighted as a scout and twice as quick, and like one it carries nothing.
  forger: {
    role: 'forger', name: 'forger', letter: 'F', vision: 7, capacity: 0, cost: 1,
    stride: 1, loadedStride: 1, rank: 0, blurb: "lay another fleet's scent, out to nothing",
  },
};

/** The role that fills whatever budget the other roles leave. */
export const FILLER: Role = 'hauler';

export const ROLE_LIST = Object.values(ROLES);

/** Agent types a mission offers when it does not list its own. */
export const BASIC_ROLES: Role[] = ['scout', 'hauler'];

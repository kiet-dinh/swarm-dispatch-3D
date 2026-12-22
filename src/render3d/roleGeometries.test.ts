import { describe, expect, it } from 'vitest';
import { ROLES } from '../sim';
import type { Role } from '../sim';
import { createMechGeometries } from './roleGeometries';

describe('roleGeometries', () => {
  it('provides a valid 3D+ mech geometry set for every Sim Role', () => {
    const library = createMechGeometries();
    const roles = Object.keys(ROLES) as Role[];
    try {
      expect(Object.keys(library).sort()).toEqual([...roles].sort());
      for (const role of roles) {
        const set = library[role];
        expect(set, `missing 3D+ geometry for role "${role}"`).toBeDefined();
        for (const part of [set.chassis, set.rig]) {
          expect(part.getAttribute('position')?.count ?? 0).toBeGreaterThan(0);
          expect(part.getAttribute('normal')?.count ?? 0).toBeGreaterThan(0);
          expect(part.getAttribute('color')?.count ?? 0).toBeGreaterThan(0);
          expect(part.getAttribute('glow')?.count ?? 0).toBeGreaterThan(0);
        }
        expect(Number.isFinite(set.pivot.x)).toBe(true);
        expect(Number.isFinite(set.pivot.y)).toBe(true);
        expect(Number.isFinite(set.pivot.z)).toBe(true);
      }
    } finally {
      for (const set of Object.values(library)) {
        set.chassis.dispose();
        set.rig.dispose();
      }
    }
  });
});

import { describe, expect, it } from 'vitest';
import { ROLES } from '../sim';
import type { Role } from '../sim';
import { createMechGeometries, createTacticalGeometries } from './roleGeometries';

describe('roleGeometries', () => {
  it('provides a Tactical 3D shape for every Sim Role, standing on the ground', () => {
    const library = createTacticalGeometries();
    expect(Object.keys(library).sort()).toEqual(Object.keys(ROLES).sort());
    for (const [role, geometry] of Object.entries(library)) {
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox!;
      expect(max.y, `${role} has no height`).toBeGreaterThan(0.2);
      expect(min.y, `${role} sinks into the ground`).toBeGreaterThan(-0.05);
      geometry.dispose();
    }
  });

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

import { describe, expect, it } from 'vitest';
import { createBaseStationGeometries } from './proceduralMaterials';

/** Half the width of the broadest mech body, in cells. */
const MECH_HALF_WIDTH = 0.32;

describe('Diorama 3D Base station', () => {
  it('stays low (<= 1.2 cells) and inside the 3 x 3 base footprint', () => {
    const { frame } = createBaseStationGeometries();
    frame.computeBoundingBox();
    const box = frame.boundingBox!;
    expect(box.max.y).toBeLessThanOrEqual(1.2);
    expect(box.min.y).toBeGreaterThanOrEqual(-1e-6);
    for (const v of [box.min.x, box.max.x, box.min.z, box.max.z]) expect(Math.abs(v)).toBeLessThanOrEqual(1.5);
    frame.dispose();
  });

  it('raises nothing above the pad where a mech stands on any of the nine pad cells (Agents unload anywhere on it)', () => {
    const { frame } = createBaseStationGeometries();
    const pos = frame.getAttribute('position');
    for (let cx = -1; cx <= 1; cx++) {
      for (let cz = -1; cz <= 1; cz++) {
        for (let i = 0; i < pos.count; i++) {
          if (pos.getY(i) <= 0.03) continue; // the flat pad frame itself
          const inside = Math.abs(pos.getX(i) - cx) < MECH_HALF_WIDTH && Math.abs(pos.getZ(i) - cz) < MECH_HALF_WIDTH;
          expect(inside, `vertex ${i} stands in a mech on pad cell (${cx}, ${cz})`).toBe(false);
        }
      }
    }
    frame.dispose();
  });
});

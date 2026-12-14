import { describe, expect, it } from 'vitest';
import { createBaseStationGeometries } from './proceduralMaterials';

describe('Diorama 3D Base station', () => {
  it('stays low (<= 1.2 cells), inside the 3 x 3 base footprint, and leaves the base cell itself open', () => {
    const { frame } = createBaseStationGeometries();
    frame.computeBoundingBox();
    const box = frame.boundingBox!;
    expect(box.max.y).toBeLessThanOrEqual(1.2);
    expect(box.min.y).toBeGreaterThanOrEqual(-1e-6);
    for (const v of [box.min.x, box.max.x, box.min.z, box.max.z]) expect(Math.abs(v)).toBeLessThanOrEqual(1.5);

    // Nothing stands on the base cell (|x|, |z| < 0.5) where Agents arrive and leave.
    const pos = frame.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const inBaseCell = Math.abs(pos.getX(i)) < 0.5 && Math.abs(pos.getZ(i)) < 0.5;
      expect(inBaseCell).toBe(false);
    }
    frame.dispose();
  });
});

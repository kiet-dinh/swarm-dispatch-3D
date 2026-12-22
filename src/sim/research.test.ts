import { describe, expect, it } from 'vitest';
import { LEVELS } from './levels';
import { LESSONS } from './lessons';
import { RESEARCH } from './research';

/** The links themselves are checked by hand, once, when a source goes in: CI does not reach out to the web. */
describe('the research behind each lesson', () => {
  it('backs every mission with at least two findings, each with a source', () => {
    for (const level of LEVELS) {
      const findings = RESEARCH[level.id] ?? [];
      expect(findings.length, level.id).toBeGreaterThanOrEqual(2);
      for (const f of findings) {
        expect(f.text.trim().length, level.id).toBeGreaterThan(40);
        expect(f.sources.length, `${level.id}: ${f.text}`).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('files research only under missions that have a lesson', () => {
    for (const id of Object.keys(RESEARCH)) expect(LESSONS[id], id).toBeDefined();
  });

  it('gives every source its authors, year, title, place and an https link', () => {
    for (const [id, findings] of Object.entries(RESEARCH)) {
      for (const src of findings.flatMap((f) => f.sources)) {
        const at = `${id}: ${src.title}`;
        expect(src.authors.trim(), at).not.toBe('');
        expect(src.title.trim(), at).not.toBe('');
        expect(src.where.trim(), at).not.toBe('');
        expect(Number.isInteger(src.year) && src.year > 1800 && src.year <= new Date().getFullYear(), at).toBe(true);
        expect(new URL(src.url).protocol, at).toBe('https:');
      }
    }
  });

  it('cites each source under one mission only', () => {
    const seen = new Map<string, string>();
    for (const [id, findings] of Object.entries(RESEARCH)) {
      for (const src of findings.flatMap((f) => f.sources)) {
        expect(seen.get(src.url), `${src.title} under ${id} and ${seen.get(src.url)}`).toBeUndefined();
        seen.set(src.url, id);
      }
    }
  });
});

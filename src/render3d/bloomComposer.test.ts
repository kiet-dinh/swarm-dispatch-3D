import { describe, expect, it } from 'vitest';
import { BLOOM_THRESHOLD, GLOW_LUMINANCE, SelectiveBloom, fadingGlowGain, glowGain } from './bloomComposer';
import type { BloomPipelineFactory } from './bloomComposer';

/** Rec. 709 luminance, as the bloom high-pass filter weighs linear colour. */
const lum = (c: { r: number; g: number; b: number }) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

describe('glowGain', () => {
  it('lifts a glow accent above the bloom threshold whatever its palette hue', () => {
    // Linear values of the live palette's ore (#e5803c), danger (#ff6464) and radio (#c792ff), and a dim ore.
    const accents = [
      { r: 0.78, g: 0.216, b: 0.045 },
      { r: 1, g: 0.127, b: 0.127 },
      { r: 0.571, g: 0.279, b: 1 },
      { r: 0.1, g: 0.03, b: 0.01 },
    ];
    for (const c of accents) {
      const k = glowGain(c);
      const out = { r: c.r * k, g: c.g * k, b: c.b * k };
      expect(lum(out)).toBeGreaterThan(BLOOM_THRESHOLD);
      expect(lum(out)).toBeCloseTo(GLOW_LUMINANCE, 5);
    }
  });

  it('is an HDR intensity above 1.3 and never dims an already bright colour', () => {
    expect(GLOW_LUMINANCE).toBeGreaterThan(1.3);
    expect(glowGain({ r: 3, g: 3, b: 3 })).toBe(1);
  });

  it('stays finite on black', () => {
    expect(Number.isFinite(glowGain({ r: 0, g: 0, b: 0 }))).toBe(true);
  });
});

describe('fadingGlowGain', () => {
  // Linear radio palette (#c792ff); a radio ping starts at opacity 0.55 and fades to 0 over its life.
  const radio = { r: 0.571, g: 0.279, b: 1 };
  const peak = 0.55;
  const ringLum = (opacity: number) => lum(radio) * fadingGlowGain(radio, peak) * opacity;

  it('makes a lone fresh ring bloom on its own, without needing another ring over it', () => {
    expect(ringLum(peak)).toBeGreaterThan(BLOOM_THRESHOLD);
  });

  it('fades the ring out of bloom as it ages, well before it vanishes', () => {
    expect(ringLum(peak * 0.5)).toBeLessThan(BLOOM_THRESHOLD);
    expect(ringLum(peak * 0.7)).toBeLessThan(ringLum(peak * 0.9));
  });
});

/** A stand-in for the EffectComposer chain that records what the controller asks of it. */
function fakePipelines(opts: { failCreate?: boolean; failRender?: boolean } = {}) {
  const log: string[] = [];
  let built = 0;
  let live = 0;
  const create: BloomPipelineFactory = (w, h, pr) => {
    if (opts.failCreate) throw new Error('Framebuffer incomplete');
    built++;
    live++;
    log.push(`create ${w}x${h}@${pr}`);
    let disposed = false;
    return {
      render: () => {
        if (opts.failRender) throw new Error('GL_OUT_OF_MEMORY');
        log.push('composer');
      },
      setSize: (sw, sh, spr) => log.push(`resize ${sw}x${sh}@${spr}`),
      dispose: () => {
        if (!disposed) live--;
        disposed = true;
        log.push('dispose');
      },
    };
  };
  return { log, create, built: () => built, live: () => live };
}

function setup(opts: { failCreate?: boolean; failRender?: boolean } = {}) {
  const p = fakePipelines(opts);
  const notices: string[] = [];
  const bloom = new SelectiveBloom({
    create: p.create,
    renderDirect: () => p.log.push('direct'),
    onFallback: (reason) => notices.push(reason),
  });
  bloom.setSize(800, 500, 2);
  return { ...p, notices, bloom };
}

describe('SelectiveBloom', () => {
  it('renders straight to the screen and builds nothing while Bloom is off', () => {
    const t = setup();
    t.bloom.setStyle('diorama');
    t.bloom.render();
    expect(t.log).toEqual(['direct']);
    expect(t.built()).toBe(0);
    expect(t.bloom.active).toBe(false);
  });

  it('builds the pipeline once, lazily, and renders each frame through it alone (one scene pass)', () => {
    const t = setup();
    t.bloom.setStyle('diorama');
    t.bloom.setEnabled(true);
    expect(t.built()).toBe(0);
    t.bloom.render();
    t.bloom.render();
    expect(t.log).toEqual(['create 800x500@2', 'composer', 'composer']);
    expect(t.bloom.active).toBe(true);
  });

  it('releases the pipeline and goes direct when Bloom is turned off, the view switches to Tactical 3D, or it unmounts', () => {
    for (const leave of [
      (b: SelectiveBloom) => b.setEnabled(false),
      (b: SelectiveBloom) => b.setStyle('tactical'),
      (b: SelectiveBloom) => b.dispose(),
    ]) {
      const t = setup();
      t.bloom.setStyle('diorama');
      t.bloom.setEnabled(true);
      t.bloom.render();
      leave(t.bloom);
      expect(t.live()).toBe(0);
      expect(t.log.at(-1)).toBe('dispose');
    }
  });

  it('bypasses the composer completely after Bloom is turned off', () => {
    const t = setup();
    t.bloom.setStyle('diorama');
    t.bloom.setEnabled(true);
    t.bloom.render();
    t.bloom.setEnabled(false);
    t.bloom.render();
    expect(t.log.slice(-2)).toEqual(['dispose', 'direct']);
  });

  it('resizes a live pipeline, and builds a later one at the latest size', () => {
    const t = setup();
    t.bloom.setStyle('diorama');
    t.bloom.setEnabled(true);
    t.bloom.render();
    t.bloom.setSize(1024, 640, 1);
    expect(t.log.at(-1)).toBe('resize 1024x640@1');
    t.bloom.setEnabled(false);
    t.bloom.setSize(600, 400, 1.5);
    t.bloom.setEnabled(true);
    t.bloom.render();
    expect(t.log.slice(-2)).toEqual(['create 600x400@1.5', 'composer']);
  });

  it('falls back to direct rendering, once and with one notice, when the pipeline cannot be built', () => {
    const t = setup({ failCreate: true });
    t.bloom.setStyle('diorama');
    t.bloom.setEnabled(true);
    t.bloom.render();
    t.bloom.render();
    expect(t.log).toEqual(['direct', 'direct']);
    expect(t.notices).toHaveLength(1);
    expect(t.bloom.active).toBe(false);
  });

  it('falls back the same way when the pipeline fails mid-render, releasing it', () => {
    const t = setup({ failRender: true });
    t.bloom.setStyle('diorama');
    t.bloom.setEnabled(true);
    t.bloom.render();
    t.bloom.render();
    expect(t.log).toEqual(['create 800x500@2', 'dispose', 'direct', 'direct']);
    expect(t.live()).toBe(0);
    expect(t.notices).toHaveLength(1);
  });

  it('tries again only when the player turns Bloom back on', () => {
    const t = setup({ failCreate: true });
    t.bloom.setStyle('diorama');
    t.bloom.setEnabled(true);
    t.bloom.render();
    t.bloom.setStyle('tactical');
    t.bloom.setStyle('diorama');
    t.bloom.render();
    expect(t.notices).toHaveLength(1);
    t.bloom.setEnabled(false);
    t.bloom.setEnabled(true);
    t.bloom.render();
    expect(t.notices).toHaveLength(2);
  });

  it('releases the pipeline and falls back with a notice when the WebGL context is lost mid-bloom', () => {
    const t = setup();
    t.bloom.setStyle('diorama');
    t.bloom.setEnabled(true);
    t.bloom.render();
    t.bloom.contextLost();
    expect(t.live()).toBe(0);
    expect(t.notices).toHaveLength(1);
    t.bloom.render();
    expect(t.log.at(-1)).toBe('direct');
  });

  it('says nothing about a lost context while Bloom is not running', () => {
    const t = setup();
    t.bloom.setEnabled(true);
    t.bloom.contextLost();
    expect(t.notices).toHaveLength(0);
  });
});

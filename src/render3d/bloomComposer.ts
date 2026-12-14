import { HalfFloatType, Vector2, WebGLRenderTarget } from 'three';
import type { Camera, Scene, WebGLRenderer } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { Map3DStyle } from './map3d';

/** Luminance above which the bloom high-pass lets a pixel glow. Above 1.0, so nothing lit normally blooms. */
export const BLOOM_THRESHOLD = 1.05;
/** Subtle glow. */
export const BLOOM_STRENGTH = 0.45;
export const BLOOM_RADIUS = 0.35;
/** HDR luminance that glow accents are lifted to while Selective Bloom runs. */
export const GLOW_LUMINANCE = 1.4;

/** Rec. 709 weights for linear sRGB: what three.js's `luminance()` and the bloom high-pass use. */
const LUMA_R = 0.2126;
const LUMA_G = 0.7152;
const LUMA_B = 0.0722;

/**
 * Factor that lifts a linear colour's luminance to `target`, so a glow accent clears the bloom threshold
 * whatever its palette hue. Never below 1: an already bright colour is left as it is.
 */
export function glowGain(color: { r: number; g: number; b: number }, target = GLOW_LUMINANCE): number {
  const lum = LUMA_R * color.r + LUMA_G * color.g + LUMA_B * color.b;
  return Math.max(1, target / Math.max(lum, 1e-3));
}

/**
 * Gain for a glow accent drawn at a fading opacity (a radio ping ring): at `peakOpacity` it reaches
 * `GLOW_LUMINANCE` on its own, so a lone fresh ring blooms, and it drops below the threshold as it fades,
 * rather than blooming only where rings overlap.
 */
export function fadingGlowGain(color: { r: number; g: number; b: number }, peakOpacity: number): number {
  return glowGain(color, GLOW_LUMINANCE / peakOpacity);
}

/** The post-processing chain Selective Bloom draws through: one scene pass, then bloom, then output. */
export interface BloomPipeline {
  render: () => void;
  setSize: (width: number, height: number, pixelRatio: number) => void;
  dispose: () => void;
}

/** Builds a pipeline at a CSS size and pixel ratio; throws if the GPU cannot host its render targets. */
export type BloomPipelineFactory = (width: number, height: number, pixelRatio: number) => BloomPipeline;

export interface SelectiveBloomOptions {
  create: BloomPipelineFactory;
  /** Plain `renderer.render(scene, camera)`, used whenever bloom is not running. */
  renderDirect: () => void;
  /** Bloom gave up and rendering went direct: say why, briefly and without blocking. */
  onFallback: (reason: string) => void;
}

/**
 * Decides, frame by frame, whether the scene goes through the bloom pipeline or straight to the screen,
 * and owns that pipeline's GPU lifetime. Bloom runs only in Diorama 3D with the player's Bloom chip on.
 */
export class SelectiveBloom {
  private readonly opts: SelectiveBloomOptions;
  private style: Map3DStyle = 'tactical';
  private enabled = false;
  /** Bloom gave up on this GPU; it stays off until the player turns it on again. */
  private failed = false;
  private pipeline: BloomPipeline | null = null;
  private size = { width: 1, height: 1, pixelRatio: 1 };

  constructor(opts: SelectiveBloomOptions) {
    this.opts = opts;
  }

  /** Whether the next frame goes through the bloom pipeline. */
  get active(): boolean {
    return this.enabled && !this.failed && this.style === 'diorama';
  }

  setStyle(style: Map3DStyle): void {
    this.style = style;
    if (!this.active) this.release();
  }

  /** The player's Bloom chip. */
  setEnabled(enabled: boolean): void {
    if (enabled && !this.enabled) this.failed = false;
    this.enabled = enabled;
    if (!this.active) this.release();
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.size = { width, height, pixelRatio };
    this.pipeline?.setSize(width, height, pixelRatio);
  }

  render(): void {
    if (!this.active) {
      this.opts.renderDirect();
      return;
    }
    try {
      const { width, height, pixelRatio } = this.size;
      this.pipeline ??= this.opts.create(width, height, pixelRatio);
      this.pipeline.render();
    } catch {
      this.fail('Bloom is unavailable on this GPU — rendering without it.');
      this.opts.renderDirect();
    }
  }

  /** The WebGL context went away: its render targets are gone, so drop bloom and render direct from now on. */
  contextLost(): void {
    if (this.active) this.fail('WebGL context lost — Bloom turned off.');
  }

  /** Unmount: free the pipeline's render targets and materials. */
  dispose(): void {
    this.release();
  }

  private fail(reason: string): void {
    this.failed = true;
    this.release();
    this.opts.onFallback(reason);
  }

  private release(): void {
    const pipeline = this.pipeline;
    this.pipeline = null;
    try {
      pipeline?.dispose();
    } catch {
      // A broken or lost context can refuse to free; the pipeline is dropped either way.
    }
  }
}

/** MSAA samples for the scene pass, matching the direct renderer's `antialias: true`. */
const SCENE_SAMPLES = 4;

/**
 * The real pipeline: one `RenderPass` of the scene into a half-float target (so HDR accents keep values above
 * 1.0), `UnrealBloomPass` thresholded above 1.0, and `OutputPass` for the colour-space conversion the direct
 * renderer would do. Expects `renderer.toneMapping = NoToneMapping`, so lit colours pass through unchanged.
 * Throws, after freeing what it built, if any render target cannot be completed on this GPU.
 */
export function createBloomPipelineFactory(renderer: WebGLRenderer, scene: Scene, camera: Camera): BloomPipelineFactory {
  return (width, height, pixelRatio) => {
    const floatTargets = renderer.extensions.has('EXT_color_buffer_float');
    if (!floatTargets && !renderer.extensions.has('EXT_color_buffer_half_float')) {
      throw new Error('No half-float render targets on this GPU.');
    }
    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: floatTargets ? SCENE_SAMPLES : 0 });
    target.texture.name = 'SelectiveBloom.scene';
    const composer = new EffectComposer(renderer, target);
    const renderPass = new RenderPass(scene, camera);
    const bloomPass = new UnrealBloomPass(new Vector2(1, 1), BLOOM_STRENGTH, BLOOM_RADIUS, BLOOM_THRESHOLD);
    const outputPass = new OutputPass();
    const dispose = () => {
      for (const pass of [renderPass, bloomPass, outputPass]) pass.dispose();
      composer.dispose();
    };
    try {
      composer.addPass(renderPass);
      composer.addPass(bloomPass);
      composer.addPass(outputPass);
      composer.setPixelRatio(pixelRatio);
      composer.setSize(width, height);
      assertComplete(renderer, [
        composer.renderTarget1,
        composer.renderTarget2,
        bloomPass.renderTargetBright,
        ...bloomPass.renderTargetsHorizontal,
        ...bloomPass.renderTargetsVertical,
      ]);
    } catch (err) {
      dispose();
      throw err;
    }
    return {
      render: () => composer.render(),
      setSize: (w, h, pr) => {
        composer.setPixelRatio(pr);
        composer.setSize(w, h);
      },
      dispose,
    };
  };
}

/** Bind each target once (which allocates it) and check the GPU accepted it as a complete framebuffer. */
function assertComplete(renderer: WebGLRenderer, targets: WebGLRenderTarget[]): void {
  const gl = renderer.getContext();
  const previous = renderer.getRenderTarget();
  try {
    for (const t of targets) {
      renderer.setRenderTarget(t);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        throw new Error('Bloom render target is incomplete on this GPU.');
      }
    }
  } finally {
    renderer.setRenderTarget(previous);
  }
}

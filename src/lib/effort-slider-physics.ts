/**
 * Physics & deterministic night-sky starfield particle utilities for Codex-style EffortVisualSlider.
 * - Zero external dependencies, 100% deterministic (SSR/hydration-safe, zero Math.random jitter)
 * - Strictly inside-track star particles behind the knob ONLY (never ahead of the white knob)
 * - Zero particles below Medium (index < 3); monotonically denser & faster across Medium / High / Max
 * - Cubic magnetic detent gravity well + asymptotic rubber-band boundary damping
 * - Semi-implicit Euler spring integrator for smooth 60/120Hz velocity-damped knob tracking
 */

export type MeteorIntensityTier = 0 | 1 | 2 | 3;

export interface MeteorTierConfig {
  tier: MeteorIntensityTier;
  /** Circular luminous star particles flowing leftward inside the filled capsule behind the knob */
  starCount: number;
  /** Base loop duration in seconds (smaller = faster star stream) */
  baseDurationSec: number;
  /** Relative velocity multiplier for telemetry & visual scaling */
  speedMultiplier: number;
  /** Subtle internal nebula shimmer intensity (0..1) */
  nebulaOpacity: number;
}

export interface MeteorParticleSpec {
  id: number;
  /** Vertical placement in percentage (14..86) strictly inside the capsule */
  yPct: number;
  /** Horizontal launch stagger offset in percentage behind the knob (0..62%) */
  startOffsetPct: number;
  /** Negative phase offset fraction in [0, 1) so stars are already mid-flight on mount */
  delayFrac: number;
  /** Circular star diameter in px (1.4..3.8) */
  sizePx: number;
  /** Relative per-particle speed factor for parallax depth (brighter/larger stars drift faster) */
  speedFactor: number;
  /** Peak opacity */
  opacity: number;
  /** Starlight tint slot */
  variant: 'core' | 'ice' | 'lavender';
  /** Whether this star carries a brighter hero twinkle halo */
  heroStar: boolean;
}

export interface MagneticDetentSample {
  /** Magnetically pulled display ratio in [-overdragLimit, 1 + overdragLimit] */
  visualRatio: number;
  /** Nearest stop index before allowed-list fallback */
  nearestIdx: number;
  /** Signed boundary overdrag ratio (negative = past left, positive = past right, 0 = inside) */
  overdragRatio: number;
  /** Normalized pull strength inside current detent well (0 at center, 1 at midpoint) */
  wellEscape: number;
}

export interface SpringScalarState {
  pos: number;
  vel: number;
}

export interface KnobDeformation {
  scaleX: number;
  scaleY: number;
}

const TIER_CONFIGS: readonly MeteorTierConfig[] = [
  {
    tier: 0,
    starCount: 0,
    baseDurationSec: 0,
    speedMultiplier: 0,
    nebulaOpacity: 0,
  },
  {
    // Medium (均衡): gentle emerging twilight starfield
    tier: 1,
    starCount: 12,
    baseDurationSec: 2.35,
    speedMultiplier: 1.0,
    nebulaOpacity: 0.45,
  },
  {
    // High (深度): richer faster night-sky starflow
    tier: 2,
    starCount: 24,
    baseDurationSec: 1.4,
    speedMultiplier: 1.7,
    nebulaOpacity: 0.78,
  },
  {
    // Max (深度极限): dense brisk Codex cosmic night sky
    tier: 3,
    starCount: 38,
    baseDurationSec: 0.86,
    speedMultiplier: 2.55,
    nebulaOpacity: 1.0,
  },
] as const;

/**
 * Map a stop index in a multi-stop slider to a monotonic 0..3 starry energy tier.
 * - Index < 3 (Off/Auto, Minimal, Low): calm — strictly ZERO particles (tier 0)
 * - Index 3 (Medium / 均衡): gentle star drift (tier 1)
 * - Index 4 (High / 深度): dense brisk cosmic starfield (tier 2)
 * - Index >= 5 (Max / 深度极限): peak Codex night-sky starflow (tier 3)
 */
export function resolveMeteorTier(
  activeIdx: number,
  totalStops: number,
  disabled: boolean,
): MeteorIntensityTier {
  if (disabled || totalStops <= 1 || activeIdx < 3) return 0;
  if (activeIdx === 3) return 1;
  if (activeIdx === 4) return 2;
  return 3;
}

export function getMeteorTierConfig(tier: MeteorIntensityTier): MeteorTierConfig {
  return TIER_CONFIGS[tier];
}

export function getTotalMeteorParticleCount(tier: MeteorIntensityTier): number {
  return TIER_CONFIGS[tier].starCount;
}

/**
 * Compute pure-GPU CSS `translate3d` expression so the right semicircular end-cap center
 * of the full-width filled track aligns 100% with the circular knob center and active detent tick:
 *   rightEdge(p) = D + p * (W - D)  =>  translateX(p) = (p - 1) * (100% - D)
 * - At p = 0: rightEdge = D, cap center = D/2 (flush under left knob; hidden cleanly via opacity)
 * - At p = 1: rightEdge = W, cap center = W - D/2 (flush under right knob; zero gap at Max)
 */
export function buildAlignedFillTransform(pct: number, knobDiameterPx: number): string {
  const ratio = Math.max(0, Math.min(1, pct / 100));
  const delta = Number((ratio - 1).toFixed(5));
  if (Math.abs(delta) < 1e-5) {
    return 'translate3d(0px, 0, 0)';
  }
  return `translate3d(calc(${delta} * (100% - ${knobDiameterPx}px)), 0, 0)`;
}

/** Deterministic fractional hash in [0, 1) using golden-ratio Weyl sequences (zero jitter). */
function fract(x: number): number {
  return x - Math.floor(x);
}

export function generateMeteorParticles(
  count: number,
  seedOffset: number,
  tier: MeteorIntensityTier,
): MeteorParticleSpec[] {
  if (count <= 0 || tier === 0) return [];
  const particles: MeteorParticleSpec[] = [];
  const variants: readonly ('core' | 'ice' | 'lavender')[] = ['core', 'core', 'ice', 'lavender'];

  for (let i = 0; i < count; i++) {
    const n = i + 1 + seedOffset * 137;
    const u1 = fract(n * 0.61803398875);
    const u2 = fract(n * 0.75487766625 + 0.19);
    const u3 = fract(n * 0.56984029099 + 0.41);
    const u4 = fract(n * 0.41421356237 + 0.27);
    const u5 = fract(n * 0.32471795724 + 0.63);

    // Stratify vertically across the capsule height (14..86%) so stars sparkle evenly top-to-bottom
    const laneY = ((i + 0.5) / count) * 68 + 16;
    const yJitter = (u1 - 0.5) * 14;
    const yPct = Math.max(14, Math.min(86, laneY + yJitter));

    // Distinct star size hierarchy matching Codex night sky: crisp pinpoints (1.4px) + medium (2.2px) + bright hero stars (2.9-3.8px)
    const heroStar = u4 > 0.78;
    const sizePx = heroStar
      ? Number((2.9 + u3 * 0.9).toFixed(2))
      : Number((1.35 + u4 * 1.35).toFixed(2));
    // Parallax depth: larger brighter foreground stars stream slightly faster than distant dust
    const speedFactor = Number((0.72 + (heroStar ? 0.34 : 0) + u3 * 0.44).toFixed(3));
    const opacity = heroStar
      ? Number((0.88 + u5 * 0.12).toFixed(2))
      : Number((0.46 + u5 * 0.44).toFixed(2));
    const variant = variants[Math.floor(u1 * variants.length) % variants.length] ?? 'core';
    const startOffsetPct = Number((u5 * 62).toFixed(1));

    particles.push({
      id: i,
      yPct: Number(yPct.toFixed(1)),
      startOffsetPct,
      delayFrac: Number(u2.toFixed(4)),
      sizePx,
      speedFactor,
      opacity,
      variant,
      heroStar,
    });
  }
  return particles;
}

/** Asymptotic iOS-style rubber-band resistance for overdrag beyond [0, 1]. */
export function rubberBandOverdrag(excess: number, limit = 0.045, stiffness = 0.42): number {
  const abs = Math.abs(excess);
  if (abs === 0) return 0;
  const damped = (abs * stiffness * limit) / (abs * stiffness + limit);
  return excess < 0 ? -damped : damped;
}

/**
 * Cubic magnetic detent gravity well:
 * - Near stop center (|u| -> 0): slope is (1 - gravity) < 1, producing tactile magnetic hold/damping.
 * - Crossing mid-way toward next stop (|u| -> 1): slope accelerates to (1 + 2 * gravity), giving
 *   a crisp breakaway "snap" into the adjacent detent without any discontinuity at |u| = 1.
 */
export function applyMagneticDetentRatio(
  rawRatio: number,
  stopCount: number,
  gravity = 0.58,
): MagneticDetentSample {
  if (stopCount <= 1) {
    return { visualRatio: 0, nearestIdx: 0, overdragRatio: 0, wellEscape: 0 };
  }
  const g = Math.max(0, Math.min(0.85, gravity));

  if (rawRatio < 0) {
    const over = rubberBandOverdrag(rawRatio);
    return {
      visualRatio: over,
      nearestIdx: 0,
      overdragRatio: over,
      wellEscape: 0,
    };
  }
  if (rawRatio > 1) {
    const over = rubberBandOverdrag(rawRatio - 1);
    return {
      visualRatio: 1 + over,
      nearestIdx: stopCount - 1,
      overdragRatio: over,
      wellEscape: 0,
    };
  }

  const step = 1 / (stopCount - 1);
  const nearestIdx = Math.max(0, Math.min(stopCount - 1, Math.round(rawRatio / step)));
  const center = nearestIdx * step;
  const halfStep = step * 0.5;
  const u = Math.max(-1, Math.min(1, (rawRatio - center) / halfStep));
  const pulledU = (1 - g) * u + g * u * u * u;
  const visualRatio = Math.max(0, Math.min(1, center + pulledU * halfStep));

  return {
    visualRatio,
    nearestIdx,
    overdragRatio: 0,
    wellEscape: Math.abs(u),
  };
}

/**
 * Semi-implicit Euler damped harmonic oscillator for 60/120fps pointer & snap tracking.
 * Uses dt clamping (<= 33ms) so background-tab resumes never explode numerically.
 */
export function stepSpringScalar(
  state: SpringScalarState,
  target: number,
  dtSec: number,
  stiffness = 480,
  damping = 30,
): { state: SpringScalarState; settled: boolean } {
  const dt = Math.max(0.001, Math.min(0.033, dtSec));
  const displacement = state.pos - target;
  const force = -stiffness * displacement - damping * state.vel;
  const nextVel = state.vel + force * dt;
  const nextPos = state.pos + nextVel * dt;

  const settled = Math.abs(nextPos - target) < 0.04 && Math.abs(nextVel) < 0.15;
  if (settled) {
    return {
      state: { pos: target, vel: 0 },
      settled: true,
    };
  }
  return {
    state: { pos: nextPos, vel: nextVel },
    settled: false,
  };
}

/**
 * Compute subtle liquid/comet squash-and-stretch deformation from horizontal velocity (% per sec).
 * Kept intentionally restrained (max +10% X / -5% Y) so the full-height circular knob stays crisp.
 */
export function computeKnobDeformation(
  velPctPerSec: number,
  isDragging: boolean,
): KnobDeformation {
  const speed = Math.abs(velPctPerSec);
  const stretch = Math.min(0.1, (speed / 680) * 0.1);
  const dragPressBoost = isDragging ? 0.02 : 0;
  return {
    scaleX: Number((1 + stretch + dragPressBoost).toFixed(4)),
    scaleY: Number((1 - stretch * 0.5 + dragPressBoost * 0.35).toFixed(4)),
  };
}

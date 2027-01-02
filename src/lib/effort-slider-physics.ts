/**
 * Physics & deterministic particle field utilities for Codex-style EffortVisualSlider.
 * - Zero external dependencies, 100% deterministic (SSR/hydration-safe, zero Math.random jitter)
 * - Cubic magnetic detent gravity well + asymptotic rubber-band boundary damping
 * - Semi-implicit Euler spring integrator for smooth 60/120Hz velocity-damped knob tracking
 * - Tiered meteor stream density & velocity progression (higher effort = denser & faster)
 */

export type MeteorIntensityTier = 0 | 1 | 2 | 3 | 4;

export interface MeteorTierConfig {
  tier: MeteorIntensityTier;
  /** Trailing comet-wake particles streaking leftward inside the filled energy bar */
  leftCount: number;
  /** Ahead/incoming ambient particles streaming toward the knob on the right track side */
  rightCount: number;
  /** Subtle outer wing streaks flanking the top/bottom capsule edges at high effort */
  wingCount: number;
  /** Base loop duration in seconds (smaller = faster meteor stream) */
  baseDurationSec: number;
  /** Relative velocity multiplier for telemetry & visual scaling */
  speedMultiplier: number;
  /** Comet head halo intensity (0..1) */
  haloOpacity: number;
  /** Trailing directional comet tail length behind the circular knob (px) */
  tailLengthPx: number;
}

export interface MeteorParticleSpec {
  id: number;
  /** Vertical placement in percentage (14..86) */
  yPct: number;
  /** Negative phase offset fraction in [0, 1) so particles are already mid-flight on mount */
  delayFrac: number;
  /** Streak tail length in px */
  lengthPx: number;
  /** Core thickness in px */
  sizePx: number;
  /** Relative per-particle speed factor for parallax depth */
  speedFactor: number;
  /** Peak opacity */
  opacity: number;
  /** Color tint slot */
  variant: 'core' | 'cyan' | 'violet';
  /** For outer wing particles: top (-1) or bottom (+1) flank */
  flank: -1 | 1;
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
    leftCount: 0,
    rightCount: 0,
    wingCount: 0,
    baseDurationSec: 0,
    speedMultiplier: 0,
    haloOpacity: 0,
    tailLengthPx: 0,
  },
  {
    tier: 1,
    leftCount: 4,
    rightCount: 2,
    wingCount: 0,
    baseDurationSec: 2.9,
    speedMultiplier: 0.65,
    haloOpacity: 0.22,
    tailLengthPx: 14,
  },
  {
    tier: 2,
    leftCount: 9,
    rightCount: 5,
    wingCount: 4,
    baseDurationSec: 1.9,
    speedMultiplier: 1.0,
    haloOpacity: 0.48,
    tailLengthPx: 22,
  },
  {
    tier: 3,
    leftCount: 15,
    rightCount: 9,
    wingCount: 8,
    baseDurationSec: 1.22,
    speedMultiplier: 1.6,
    haloOpacity: 0.76,
    tailLengthPx: 32,
  },
  {
    tier: 4,
    leftCount: 22,
    rightCount: 14,
    wingCount: 12,
    baseDurationSec: 0.76,
    speedMultiplier: 2.4,
    haloOpacity: 1.0,
    tailLengthPx: 44,
  },
] as const;

/**
 * Map a stop index in a multi-stop slider to a monotonic 0..4 meteor energy tier.
 * - Index 0..1 (Off/Auto, Minimal): calm (tier 0)
 * - Index 2 (Low): faint wake (tier 1)
 * - Index 3 (Medium): balanced meteor flow (tier 2)
 * - Index 4 (High): dense high-speed dual-side meteor flow + outer wings (tier 3)
 * - Index >= 5 (Max): peak supernova meteor stream (tier 4)
 */
export function resolveMeteorTier(
  activeIdx: number,
  totalStops: number,
  disabled: boolean,
): MeteorIntensityTier {
  if (disabled || totalStops <= 1 || activeIdx <= 1) return 0;
  if (activeIdx >= totalStops - 1 && totalStops >= 5) return 4;
  if (activeIdx === 2) return 1;
  if (activeIdx === 3) return 2;
  if (activeIdx === 4) return 3;
  return 4;
}

export function getMeteorTierConfig(tier: MeteorIntensityTier): MeteorTierConfig {
  return TIER_CONFIGS[tier];
}

export function getTotalMeteorParticleCount(tier: MeteorIntensityTier): number {
  const cfg = TIER_CONFIGS[tier];
  return cfg.leftCount + cfg.rightCount + cfg.wingCount;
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
  const variants: readonly ('core' | 'cyan' | 'violet')[] = ['core', 'cyan', 'violet'];
  const lengthBoost = 1 + (tier - 1) * 0.24;

  for (let i = 0; i < count; i++) {
    const n = i + 1 + seedOffset * 131;
    const u1 = fract(n * 0.61803398875);
    const u2 = fract(n * 0.75487766625 + 0.17);
    const u3 = fract(n * 0.56984029099 + 0.43);
    const u4 = fract(n * 0.41421356237 + 0.29);

    // Stratify vertically across lanes so streaks never clump on one horizontal line
    const laneY = ((i + 0.5) / count) * 70 + 15;
    const yJitter = (u1 - 0.5) * 14;
    const yPct = Math.max(12, Math.min(88, laneY + yJitter));

    const baseLen = 5 + u3 * 9;
    const lengthPx = Number((baseLen * lengthBoost).toFixed(1));
    const sizePx = Number((1.4 + u4 * 1.4).toFixed(2));
    const speedFactor = Number((0.76 + u3 * 0.56).toFixed(3));
    const opacity = Number((0.52 + u4 * 0.46).toFixed(2));
    const variant = variants[Math.floor(u1 * 3) % 3] ?? 'core';

    particles.push({
      id: i,
      yPct: Number(yPct.toFixed(1)),
      delayFrac: Number(u2.toFixed(4)),
      lengthPx,
      sizePx,
      speedFactor,
      opacity,
      variant,
      flank: i % 2 === 0 ? -1 : 1,
    });
  }
  return particles;
}

/** Asymptotic iOS-style rubber-band resistance for overdrag beyond [0, 1]. */
export function rubberBandOverdrag(excess: number, limit = 0.048, stiffness = 0.42): number {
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
 * Kept intentionally restrained (max +13% X / -7% Y) so the knob feels tactile without cartoonish wobble.
 */
export function computeKnobDeformation(
  velPctPerSec: number,
  isDragging: boolean,
): KnobDeformation {
  const speed = Math.abs(velPctPerSec);
  const stretch = Math.min(0.13, (speed / 650) * 0.13);
  const dragPressBoost = isDragging ? 0.03 : 0;
  return {
    scaleX: Number((1 + stretch + dragPressBoost).toFixed(4)),
    scaleY: Number((1 - stretch * 0.55 + dragPressBoost * 0.5).toFixed(4)),
  };
}

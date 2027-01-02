import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyMagneticDetentRatio,
  buildAlignedFillTransform,
  computeKnobDeformation,
  generateMeteorParticles,
  getMeteorTierConfig,
  getTotalMeteorParticleCount,
  resolveMeteorTier,
  rubberBandOverdrag,
  stepSpringScalar,
  type MeteorIntensityTier,
} from '../src/lib/effort-slider-physics.ts';

const ROOT = process.cwd();
const readRepoFile = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('V37-1: Zero particles below Medium; Medium -> High -> Max strictly increase density, nebula depth & speed', () => {
  // Below Medium (Auto/Off, Minimal, Low): strictly zero particles
  assert.equal(resolveMeteorTier(0, 6, false), 0);
  assert.equal(resolveMeteorTier(1, 6, false), 0);
  assert.equal(resolveMeteorTier(2, 6, false), 0);
  assert.equal(getTotalMeteorParticleCount(0), 0);

  // Medium (3) -> High (4) -> Max (5)
  assert.equal(resolveMeteorTier(3, 6, false), 1);
  assert.equal(resolveMeteorTier(4, 6, false), 2);
  assert.equal(resolveMeteorTier(5, 6, false), 3);
  assert.equal(resolveMeteorTier(5, 6, true), 0, 'Disabled slider must drop to calm tier 0');

  const tiers: readonly MeteorIntensityTier[] = [0, 1, 2, 3];
  let prevTotal = -1;
  let prevSpeed = -1;
  let prevNebula = -1;
  let prevDuration = Infinity;

  for (const tier of tiers) {
    const cfg = getMeteorTierConfig(tier);
    const total = getTotalMeteorParticleCount(tier);
    assert.ok(total > prevTotal, `Tier ${tier} total stars (${total}) must exceed tier ${tier - 1} (${prevTotal})`);
    assert.ok(cfg.speedMultiplier > prevSpeed, `Tier ${tier} speed multiplier must strictly increase`);
    assert.ok(cfg.nebulaOpacity > prevNebula, `Tier ${tier} nebula veil intensity must strictly increase`);
    if (tier >= 1) {
      assert.ok(
        cfg.baseDurationSec < prevDuration,
        `Tier ${tier} duration (${cfg.baseDurationSec}s) must be faster than previous (${prevDuration}s)`,
      );
      prevDuration = cfg.baseDurationSec;
    }
    prevTotal = total;
    prevSpeed = cfg.speedMultiplier;
    prevNebula = cfg.nebulaOpacity;
  }

  // Deterministic circular star generation: identical calls yield identical output, bounded lanes & phases
  const pA = generateMeteorParticles(24, 1, 2);
  const pB = generateMeteorParticles(24, 1, 2);
  assert.deepEqual(pA, pB, 'Starfield particle generator must be 100% deterministic (hydration-safe)');
  assert.equal(pA.length, 24);
  for (const p of pA) {
    assert.ok(p.yPct >= 14 && p.yPct <= 86, 'Star yPct must stay strictly inside capsule height');
    assert.ok(p.delayFrac >= 0 && p.delayFrac < 1, 'Negative phase delay fraction must stay in [0, 1)');
    assert.ok(p.sizePx >= 1.3 && p.sizePx <= 4.0, 'Circular star diameter must stay crisp');
    assert.ok(p.speedFactor > 0.7);
  }
});

test('V37-2: Aligned fill cap center transform + cubic magnetic detent & rubber-band edges', () => {
  // Exact zero-gap cap-center alignment formula at 0%, 60%, 80%, 100%
  assert.equal(buildAlignedFillTransform(100, 30), 'translate3d(0px, 0, 0)', 'Max 100% must reach exact track right edge with zero gap');
  assert.equal(buildAlignedFillTransform(0, 30), 'translate3d(calc(-1 * (100% - 30px)), 0, 0)');
  assert.equal(buildAlignedFillTransform(80, 30), 'translate3d(calc(-0.2 * (100% - 30px)), 0, 0)');
  assert.equal(buildAlignedFillTransform(60, 25), 'translate3d(calc(-0.4 * (100% - 25px)), 0, 0)');

  for (let i = 0; i < 6; i++) {
    const center = i / 5;
    const sample = applyMagneticDetentRatio(center, 6);
    assert.ok(Math.abs(sample.visualRatio - center) < 1e-6, `Stop ${i} center must remain exact`);
    assert.equal(sample.nearestIdx, i);
    assert.equal(sample.overdragRatio, 0);
  }

  const pulledRight = applyMagneticDetentRatio(0.44, 6, 0.58);
  assert.ok(pulledRight.visualRatio > 0.4 && pulledRight.visualRatio < 0.44);
  const pulledLeft = applyMagneticDetentRatio(0.36, 6, 0.58);
  assert.ok(pulledLeft.visualRatio < 0.4 && pulledLeft.visualRatio > 0.36);

  const justBeforeMid = applyMagneticDetentRatio(0.4999, 6, 0.58);
  const justAfterMid = applyMagneticDetentRatio(0.5001, 6, 0.58);
  assert.ok(Math.abs(justAfterMid.visualRatio - justBeforeMid.visualRatio) < 0.002);

  const overSmall = rubberBandOverdrag(0.1, 0.045);
  const overHuge = rubberBandOverdrag(2.0, 0.045);
  assert.ok(overSmall > 0 && overSmall < overHuge && overHuge < 0.045);
  const leftEdge = applyMagneticDetentRatio(-0.25, 6);
  assert.ok(leftEdge.overdragRatio < 0 && leftEdge.overdragRatio > -0.045);
  const rightEdge = applyMagneticDetentRatio(1.25, 6);
  assert.ok(rightEdge.overdragRatio > 0 && rightEdge.overdragRatio < 0.045);
});

test('V37-3: Semi-implicit Euler spring settles cleanly with dt clamping & restrained velocity deformation', () => {
  let state = { pos: 20, vel: 0 };
  let settled = false;
  let peakOvershoot = 0;

  for (let frame = 0; frame < 90; frame++) {
    const step = stepSpringScalar(state, 80, 1 / 60, 460, 27);
    state = step.state;
    if (state.pos > 80) {
      peakOvershoot = Math.max(peakOvershoot, state.pos - 80);
    }
    if (step.settled) {
      settled = true;
      break;
    }
  }
  assert.equal(settled, true, 'Underdamped spring must converge within 1.5s at 60fps');
  assert.equal(state.pos, 80);
  assert.ok(peakOvershoot > 0.3 && peakOvershoot < 8);

  const spiked = stepSpringScalar({ pos: 0, vel: 0 }, 100, 10.0);
  assert.ok(Number.isFinite(spiked.state.pos) && spiked.state.pos >= 0 && spiked.state.pos < 100);

  const fastDeform = computeKnobDeformation(2000, true);
  assert.ok(fastDeform.scaleX > 1.05 && fastDeform.scaleX <= 1.13);
  assert.ok(fastDeform.scaleY < 1.0 && fastDeform.scaleY >= 0.93);
  assert.deepEqual(computeKnobDeformation(0, false), { scaleX: 1, scaleY: 1 });
});

test('V37-4: EffortVisualSlider enforces behind-knob-only stars, zero gap alignment, dual Light/Dark gradients & reduced-motion', () => {
  const sliderSrc = readRepoFile('src/components/ui/effort-visual-slider.tsx');
  const cssSrc = readRepoFile('src/styles/tokens.css');

  // Strictly inside-track circular stars behind the knob only (no exterior wings, no ahead-of-knob right stars)
  assert.ok(sliderSrc.includes('sk-codex-star-dot'));
  assert.ok(sliderSrc.includes('sk-codex-nebula-veil'));
  assert.ok(sliderSrc.includes('buildAlignedFillTransform'));
  assert.ok(sliderSrc.includes('style={{ right: thumbSizePx }}'), 'Star layer must terminate strictly behind the white knob');
  assert.equal(sliderSrc.includes('sk-codex-wing-streak'), false, 'Particles must stay strictly inside the track');
  assert.equal(sliderSrc.includes('stars-right'), false, 'Particles must never originate ahead of the white knob');
  assert.ok(sliderSrc.includes('compact ? 25 : 30'), 'Knob diameter must match exact 30px / 25px track height');
  assert.ok(sliderSrc.includes('var(--sk-effort-grad-5)'), 'Slider must use Light/Dark theme-adaptive gradient tokens');
  assert.ok(sliderSrc.includes('bg-white/30'), 'Passed ticks behind the knob must use subdued low-contrast white');
  assert.ok(sliderSrc.includes('hideInPureStarfield') && sliderSrc.includes('opacity-0'), 'Max stop must fade trailing ticks to opacity-0 for a pure starfield');
  assert.ok(sliderSrc.includes("window.addEventListener('pointermove'"));
  assert.ok(sliderSrc.includes("window.addEventListener('pointerup'"));
  assert.equal(sliderSrc.includes('transition-all'), false);
  assert.equal(sliderSrc.includes('data:image/svg+xml'), false);

  // Dual Light/Dark gradient tokens + CSS linear() spring + reduced-motion gate
  assert.ok(cssSrc.includes('--sk-effort-grad-5:'));
  assert.ok(cssSrc.includes(':root.dark'));
  assert.ok(cssSrc.includes('--sk-slider-spring: linear('));
  assert.ok(cssSrc.includes('--sk-slider-spring-fallback: cubic-bezier('));
  assert.ok(cssSrc.includes('@media (prefers-reduced-motion: no-preference)'));
  assert.ok(cssSrc.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(cssSrc.includes('@keyframes sk-codex-star-left-flow'));
  assert.equal(cssSrc.includes('sk-codex-star-right-flow'), false);
  assert.equal(cssSrc.includes('sk-codex-wing-flow'), false);
});

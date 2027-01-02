import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyMagneticDetentRatio,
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

test('V37-1: Meteor tier progression strictly increases particle density, tail length & flow velocity with effort level', () => {
  assert.equal(resolveMeteorTier(0, 6, false), 0);
  assert.equal(resolveMeteorTier(1, 6, false), 0);
  assert.equal(resolveMeteorTier(2, 6, false), 1);
  assert.equal(resolveMeteorTier(3, 6, false), 2);
  assert.equal(resolveMeteorTier(4, 6, false), 3);
  assert.equal(resolveMeteorTier(5, 6, false), 4);
  assert.equal(resolveMeteorTier(5, 6, true), 0, 'Disabled slider must drop to calm tier 0');

  const tiers: readonly MeteorIntensityTier[] = [0, 1, 2, 3, 4];
  let prevTotal = -1;
  let prevSpeed = -1;
  let prevTail = -1;
  let prevDuration = Infinity;

  for (const tier of tiers) {
    const cfg = getMeteorTierConfig(tier);
    const total = getTotalMeteorParticleCount(tier);
    assert.ok(total > prevTotal, `Tier ${tier} total particles (${total}) must exceed tier ${tier - 1} (${prevTotal})`);
    assert.ok(cfg.speedMultiplier > prevSpeed, `Tier ${tier} speed multiplier must strictly increase`);
    assert.ok(cfg.tailLengthPx > prevTail, `Tier ${tier} comet tail length must strictly increase`);
    if (tier >= 1) {
      assert.ok(cfg.leftCount > 0 && cfg.rightCount > 0, `Tier ${tier} must emit dual-side particles`);
      assert.ok(
        cfg.baseDurationSec < prevDuration,
        `Tier ${tier} duration (${cfg.baseDurationSec}s) must be faster than previous (${prevDuration}s)`,
      );
      prevDuration = cfg.baseDurationSec;
    }
    if (tier >= 3) {
      assert.ok(cfg.wingCount >= 8, `High/Max tier ${tier} must emit flanking outer wing particles`);
    }
    prevTotal = total;
    prevSpeed = cfg.speedMultiplier;
    prevTail = cfg.tailLengthPx;
  }

  // Deterministic particle generation: identical calls yield identical output, bounded lanes & phases
  const pA = generateMeteorParticles(15, 1, 3);
  const pB = generateMeteorParticles(15, 1, 3);
  assert.deepEqual(pA, pB, 'Meteor particle generator must be 100% deterministic (hydration-safe)');
  assert.equal(pA.length, 15);
  for (const p of pA) {
    assert.ok(p.yPct >= 12 && p.yPct <= 88, 'Particle yPct must stay within capsule lane bounds');
    assert.ok(p.delayFrac >= 0 && p.delayFrac < 1, 'Negative phase delay fraction must stay in [0, 1)');
    assert.ok(p.lengthPx > 4 && p.speedFactor > 0.7);
  }
});

test('V37-2: Cubic magnetic detent gravity pulls toward stops, stays continuous at midpoints & rubber-bands edges', () => {
  // Exact alignment at every stop center (6 stops => 0, 0.2, 0.4, 0.6, 0.8, 1.0)
  for (let i = 0; i < 6; i++) {
    const center = i / 5;
    const sample = applyMagneticDetentRatio(center, 6);
    assert.ok(Math.abs(sample.visualRatio - center) < 1e-6, `Stop ${i} center must remain exact`);
    assert.equal(sample.nearestIdx, i);
    assert.equal(sample.overdragRatio, 0);
  }

  // Magnetic pull inside detent well: slightly past 0.4 (at 0.44) must be held closer to 0.4 than raw 0.44
  const pulledRight = applyMagneticDetentRatio(0.44, 6, 0.58);
  assert.ok(
    pulledRight.visualRatio > 0.4 && pulledRight.visualRatio < 0.44,
    `Expected magnetic damping pull toward 0.4, got ${pulledRight.visualRatio}`,
  );
  const pulledLeft = applyMagneticDetentRatio(0.36, 6, 0.58);
  assert.ok(
    pulledLeft.visualRatio < 0.4 && pulledLeft.visualRatio > 0.36,
    `Expected symmetric magnetic pull toward 0.4, got ${pulledLeft.visualRatio}`,
  );

  // Midpoint continuity: approaching 0.5 from left & right must converge seamlessly without jump
  const justBeforeMid = applyMagneticDetentRatio(0.4999, 6, 0.58);
  const justAfterMid = applyMagneticDetentRatio(0.5001, 6, 0.58);
  assert.ok(
    Math.abs(justAfterMid.visualRatio - justBeforeMid.visualRatio) < 0.002,
    'Magnetic detent function must remain continuous across stop midpoints',
  );

  // Asymptotic boundary rubber-band damping
  const overSmall = rubberBandOverdrag(0.1, 0.048);
  const overHuge = rubberBandOverdrag(2.0, 0.048);
  assert.ok(overSmall > 0 && overSmall < overHuge && overHuge < 0.048);
  const leftEdge = applyMagneticDetentRatio(-0.25, 6);
  assert.ok(leftEdge.overdragRatio < 0 && leftEdge.overdragRatio > -0.048);
  const rightEdge = applyMagneticDetentRatio(1.25, 6);
  assert.ok(rightEdge.overdragRatio > 0 && rightEdge.overdragRatio < 0.048);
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
  assert.ok(peakOvershoot > 0.3 && peakOvershoot < 8, `Expected subtle tactile overshoot, got ${peakOvershoot}`);

  // Huge background-tab dt spike must be clamped safely without NaN / explosion
  const spiked = stepSpringScalar({ pos: 0, vel: 0 }, 100, 10.0);
  assert.ok(Number.isFinite(spiked.state.pos) && spiked.state.pos >= 0 && spiked.state.pos < 100);

  // Knob deformation stays restrained
  const fastDeform = computeKnobDeformation(2000, true);
  assert.ok(fastDeform.scaleX > 1.05 && fastDeform.scaleX <= 1.16);
  assert.ok(fastDeform.scaleY < 1.0 && fastDeform.scaleY >= 0.9);
  const restDeform = computeKnobDeformation(0, false);
  assert.deepEqual(restDeform, { scaleX: 1, scaleY: 1 });
});

test('V37-4: EffortVisualSlider & tokens.css preserve compositor-only motion, linear() spring fallback & reduced-motion guard', () => {
  const sliderSrc = readRepoFile('src/components/ui/effort-visual-slider.tsx');
  const cssSrc = readRepoFile('src/styles/tokens.css');

  // Dual-side + outer wing meteor layers & physics wiring
  assert.ok(sliderSrc.includes('applyMagneticDetentRatio'));
  assert.ok(sliderSrc.includes('stepSpringScalar'));
  assert.ok(sliderSrc.includes('sk-codex-wing-streak'));
  assert.ok(sliderSrc.includes('sk-codex-meteor-streak'));
  assert.ok(sliderSrc.includes('sk-codex-comet-tail'));
  assert.ok(sliderSrc.includes('sk-codex-detent-ripple'));
  assert.ok(sliderSrc.includes("window.addEventListener('pointermove'"), 'Drag must attach window pointermove fallback for out-of-bounds overdrag');
  assert.ok(sliderSrc.includes("window.addEventListener('pointerup'"), 'Drag must attach window pointerup fallback so release never sticks');
  assert.equal(sliderSrc.includes('transition-all'), false, 'Must use explicit transition properties, never transition-all');
  assert.equal(sliderSrc.includes('data:image/svg+xml'), false);

  // CSS linear() spring + cubic-bezier fallback + prefers-reduced-motion opt-in gate
  assert.ok(cssSrc.includes('--sk-slider-spring: linear('));
  assert.ok(cssSrc.includes('--sk-slider-spring-fallback: cubic-bezier('));
  assert.ok(cssSrc.includes('@media (prefers-reduced-motion: no-preference)'));
  assert.ok(cssSrc.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(cssSrc.includes('@keyframes sk-codex-meteor-left-flow'));
  assert.ok(cssSrc.includes('@keyframes sk-codex-meteor-right-flow'));
  assert.ok(cssSrc.includes('@keyframes sk-codex-wing-flow'));
});

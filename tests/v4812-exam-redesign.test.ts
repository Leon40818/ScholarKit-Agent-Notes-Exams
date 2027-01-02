import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { CompiledQuestion } from '@schema/index';
import {
  DEFAULT_BLUR_GRACE_MS,
  EXAM_OBJECTIVE_IDLE_MAX_SEC,
  EXAM_OBJECTIVE_IDLE_MIN_SEC,
  EXAM_SUBJECTIVE_IDLE_MAX_SEC,
  EXAM_SUBJECTIVE_IDLE_MIN_SEC,
  StudyFocusClock,
  resolveExamQuestionIdleLimitSec,
} from '../src/lib/study-focus-timer';
import {
  evaluateScientificExpression,
  formatCalcNumber,
  isCalculatorFunctionName,
} from '../src/lib/scientific-calc-engine';
import {
  CALC_SCIENTIFIC_MNEMONIC_LETTERS,
  deleteLastCalcToken,
  isTextEditingElement,
  mapKeyboardEventToCalcAction,
  shouldRouteKeyToCalculator,
} from '../src/lib/exam-keyboard-router';
import {
  MAX_TAGS_PER_QUESTION,
  MAX_TAG_WEIGHTED_LEN,
  TOP_QUESTION_TAGS_LIMIT,
  damerauLevenshteinDistance,
  getTopUsedQuestionTags,
  matchRegisteredQuestionTags,
  measureTagWeightedLength,
  validateTagLabel,
  type QuestionTagLike,
} from '../src/lib/question-tags';
import {
  MAX_STROKES_PER_PAGE,
  decodeScratchpadPayload,
  decodeStrokeFromCompact,
  dequantizeHalfPx,
  encodeScratchpadPayload,
  encodeStrokeToCompact,
  quantizeHalfPx,
  simplifyPointsRdp,
  type CompactScratchpadPayload,
} from '../src/lib/scratchpad-codec';
import { computeExamBriefingSummary } from '../src/components/exam/ExamBriefingDialog';
import { resolveSelectionContextGuard } from '../src/components/ai/SelectionAskBar';

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Adaptive Long-Thinking Anti-AFK Clock
// ─────────────────────────────────────────────────────────────────────────────

test('V4812-1: Adaptive Long-Thinking Clock thresholds, 90s visible-blur grace & retroactive answer credit', () => {
  assert.equal(DEFAULT_BLUR_GRACE_MS, 90_000);
  assert.equal(EXAM_OBJECTIVE_IDLE_MIN_SEC, 120);
  assert.equal(EXAM_OBJECTIVE_IDLE_MAX_SEC, 240);
  assert.equal(EXAM_SUBJECTIVE_IDLE_MIN_SEC, 300);
  assert.equal(EXAM_SUBJECTIVE_IDLE_MAX_SEC, 600);

  // Objective questions clamp to [120, 240] using round(est * 1.3)
  assert.equal(resolveExamQuestionIdleLimitSec({ type: 'single_choice', estimatedSec: 60 }), 120);
  assert.equal(resolveExamQuestionIdleLimitSec({ type: 'single_choice', estimatedTimeSec: 120 }), 156);
  assert.equal(resolveExamQuestionIdleLimitSec({ type: 'multiple_choice', estimatedTimeSec: 150 }), 195);
  assert.equal(resolveExamQuestionIdleLimitSec({ type: 'multi_choice', estimatedSec: 300 }), 240);
  assert.equal(resolveExamQuestionIdleLimitSec({ type: 'true_false' }), 156);
  assert.equal(resolveExamQuestionIdleLimitSec({ type: 'fill_blank', marks: 2 }), 156);

  // Subjective / calculation / derivation questions clamp to [300, 600] using round(est * 1.6)
  assert.equal(resolveExamQuestionIdleLimitSec({ type: 'short_answer', estimatedSec: 120 }), 300);
  assert.equal(resolveExamQuestionIdleLimitSec({ type: 'calculation', estimatedTimeSec: 250 }), 400);
  assert.equal(resolveExamQuestionIdleLimitSec({ type: 'essay', estimatedTimeSec: 500 }), 600);
  assert.equal(resolveExamQuestionIdleLimitSec({ type: 'case', marks: 10 }), 600);
  assert.equal(resolveExamQuestionIdleLimitSec({ type: 'composite' }), 384);
  assert.equal(resolveExamQuestionIdleLimitSec({ type: 'code_trace', estimatedSec: 225 }), 360);
  assert.equal(resolveExamQuestionIdleLimitSec({ type: 'proof', estimatedTimeSec: 300 }), 480);

  // Dynamic per-question threshold overrides flat 180s exam cap and clears on scene exit
  let now = 1_000_000;
  const clockDyn = new StudyFocusClock({ now: () => now, initialScene: 'exam' });
  assert.equal(clockDyn.getSnapshot().idleThresholdSec, 180);
  clockDyn.setDynamicIdleThresholdMs(420_000);
  assert.equal(clockDyn.getSnapshot().idleThresholdSec, 420);
  for (let i = 0; i < 240; i++) {
    now += 1000;
    clockDyn.tick();
  }
  assert.equal(clockDyn.getSnapshot().status, 'running');
  assert.equal(clockDyn.getSnapshot().sessionActiveSec, 240);
  clockDyn.setScene('dashboard');
  assert.equal(clockDyn.getDynamicIdleThresholdMs(), null);
  assert.equal(clockDyn.getSnapshot().idleThresholdSec, 90);

  // Visible window.blur <= 90s pauses ticking immediately while preserving provisional thinking tail
  now = 2_000_000;
  const flushesShortBlur: number[] = [];
  const clockBlur = new StudyFocusClock({
    now: () => now,
    initialScene: 'exam',
    onFlush: (p) => flushesShortBlur.push(p.activeDurationSec),
  });
  for (let i = 0; i < 80; i++) {
    now += 1000;
    clockBlur.tick();
  }
  assert.equal(clockBlur.getSnapshot().sessionActiveSec, 80);
  clockBlur.setWindowFocused(false);
  assert.equal(clockBlur.getSnapshot().status, 'background_paused');
  for (let i = 0; i < 75; i++) {
    now += 1000;
    clockBlur.tick();
  }
  assert.equal(clockBlur.getSnapshot().sessionActiveSec, 80);
  assert.equal(clockBlur.getSnapshot().rebatedSecTotal, 0);
  clockBlur.setWindowFocused(true);
  assert.equal(clockBlur.getSnapshot().status, 'running');
  assert.equal(clockBlur.getSnapshot().sessionActiveSec, 80);
  assert.equal(clockBlur.getSnapshot().rebatedSecTotal, 0);
  clockBlur.recordActivity();
  clockBlur.flushNow();
  assert.equal(flushesShortBlur.reduce((a, b) => a + b, 0), 80);

  // Visible blur > 90s, document.hidden, and OS sleep jump all rebate provisional tail
  now = 3_000_000;
  const clockLongBlur = new StudyFocusClock({ now: () => now, initialScene: 'exam' });
  for (let i = 0; i < 80; i++) {
    now += 1000;
    clockLongBlur.tick();
  }
  clockLongBlur.setWindowFocused(false);
  for (let i = 0; i < 91; i++) {
    now += 1000;
    clockLongBlur.tick();
  }
  assert.equal(clockLongBlur.getSnapshot().rebatedSecTotal, 50);
  assert.equal(clockLongBlur.getSnapshot().sessionActiveSec, 30);

  now = 4_000_000;
  const clockBlurToHidden = new StudyFocusClock({ now: () => now, initialScene: 'exam' });
  for (let i = 0; i < 80; i++) {
    now += 1000;
    clockBlurToHidden.tick();
  }
  clockBlurToHidden.setWindowFocused(false);
  now += 20_000;
  clockBlurToHidden.setVisibility(false);
  assert.equal(clockBlurToHidden.getSnapshot().rebatedSecTotal, 50);
  assert.equal(clockBlurToHidden.getSnapshot().sessionActiveSec, 30);

  now = 5_000_000;
  const clockBlurSleep = new StudyFocusClock({ now: () => now, initialScene: 'exam' });
  for (let i = 0; i < 80; i++) {
    now += 1000;
    clockBlurSleep.tick();
  }
  clockBlurSleep.setWindowFocused(false);
  now += 20_000;
  clockBlurSleep.tick();
  assert.equal(clockBlurSleep.getSnapshot().sleepJumpsDiscarded, 1);
  assert.equal(clockBlurSleep.getSnapshot().rebatedSecTotal, 50);
  assert.equal(clockBlurSleep.getSnapshot().sessionActiveSec, 30);

  // Retroactive credit on same-question answer within 2 * threshold (single-use; survives preceding pointerdown recordActivity)
  now = 6_000_000;
  const flushesCredit: number[] = [];
  const clockCredit = new StudyFocusClock({
    now: () => now,
    initialScene: 'exam',
    onFlush: (p) => flushesCredit.push(p.activeDurationSec),
  });
  clockCredit.setDynamicIdleThresholdMs(300_000);
  clockCredit.setActiveThinkingKey('exam-1:q4');
  for (let i = 0; i < 301; i++) {
    now += 1000;
    clockCredit.tick();
  }
  assert.equal(clockCredit.getSnapshot().status, 'idle_paused');
  assert.equal(clockCredit.getSnapshot().sessionActiveSec, 30);
  assert.equal(clockCredit.getSnapshot().rebatedSecTotal, 269);

  for (let i = 0; i < 120; i++) {
    now += 1000;
    clockCredit.tick();
  }
  clockCredit.recordActivity();
  for (let i = 0; i < 2; i++) {
    now += 1000;
    clockCredit.tick();
  }
  const creditedSec = clockCredit.creditLongThinkingOnAnswer('exam-1:q4');
  assert.equal(creditedSec, 269);
  assert.equal(clockCredit.getSnapshot().sessionActiveSec, 301);
  assert.equal(clockCredit.getSnapshot().rebatedSecTotal, 0);
  assert.equal(clockCredit.creditLongThinkingOnAnswer('exam-1:q4'), 0, 'credit must be single-use');
  clockCredit.flushNow();
  assert.equal(flushesCredit.reduce((a, b) => a + b, 0), 301);

  // Different question or expired (> 2 * threshold) rejects retroactive credit
  now = 7_000_000;
  const clockMismatch = new StudyFocusClock({ now: () => now, initialScene: 'exam' });
  clockMismatch.setDynamicIdleThresholdMs(120_000);
  clockMismatch.setActiveThinkingKey('exam-1:q1');
  for (let i = 0; i < 121; i++) {
    now += 1000;
    clockMismatch.tick();
  }
  assert.equal(clockMismatch.creditLongThinkingOnAnswer('exam-1:q2'), 0);

  now = 8_000_000;
  const clockExpired = new StudyFocusClock({ now: () => now, initialScene: 'exam' });
  clockExpired.setDynamicIdleThresholdMs(120_000);
  clockExpired.setActiveThinkingKey('exam-1:q1');
  for (let i = 0; i < 121; i++) {
    now += 1000;
    clockExpired.tick();
  }
  for (let i = 0; i < 241; i++) {
    now += 1000;
    clockExpired.tick();
  }
  assert.equal(clockExpired.creditLongThinkingOnAnswer('exam-1:q1'), 0);
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Safe Zero-Eval Scientific Calculator Engine
// ─────────────────────────────────────────────────────────────────────────────

test('V4812-2: Scientific calculator precedence, implicit multiply, trig DEG/RAD, IEEE-754 cleanup & errors', () => {
  const expectFormatted = (
    expr: string,
    expected: string,
    opts?: Parameters<typeof evaluateScientificExpression>[1],
  ) => {
    const res = evaluateScientificExpression(expr, opts);
    assert.equal(res.ok, true, `Expected "${expr}" to succeed, got ${JSON.stringify(res)}`);
    if (res.ok) {
      assert.equal(res.formatted, expected, `Expression "${expr}" formatted mismatch`);
    }
  };

  // Precedence, nested parens, unary minus, right-associative ^, postfix !
  expectFormatted('2 + 3 * 4', '14');
  expectFormatted('((2 + 3) * (4 - 1))', '15');
  expectFormatted('2^3^2', '512');
  expectFormatted('5!', '120');
  expectFormatted('0!', '1');
  expectFormatted('-3^2', '-9');
  expectFormatted('(-3)^2', '9');

  // Implicit multiplication & constants / Ans
  expectFormatted('3(4+5)', '27');
  expectFormatted('(2+1)(3+4)', '21');
  expectFormatted('2sin(30)', '1', { angleMode: 'DEG' });
  expectFormatted('2Ans + 1', '11', { ans: 5 });
  const twoPi = evaluateScientificExpression('2pi');
  assert.equal(twoPi.ok, true);
  if (twoPi.ok) {
    assert.ok(Math.abs(twoPi.value - 2 * Math.PI) < 1e-12);
  }

  // DEG vs RAD trigonometry & scientific functions
  expectFormatted('sin(30)', '0.5', { angleMode: 'DEG' });
  expectFormatted('cos(60)', '0.5', { angleMode: 'DEG' });
  expectFormatted('tan(45)', '1', { angleMode: 'DEG' });
  expectFormatted('asin(0.5)', '30', { angleMode: 'DEG' });
  expectFormatted('sin(pi/2)', '1', { angleMode: 'RAD' });
  expectFormatted('cos(pi)', '-1', { angleMode: 'RAD' });
  expectFormatted('ln(e)', '1');
  expectFormatted('log10(1000)', '3');
  expectFormatted('log2(8)', '3');
  expectFormatted('sqrt(144)', '12');
  expectFormatted('cbrt(27)', '3');
  expectFormatted('abs(-7.5)', '7.5');
  expectFormatted('exp(0)', '1');

  // IEEE-754 floating-point cleanup
  expectFormatted('0.1 + 0.2', '0.3');
  expectFormatted('0.3 - 0.1', '0.2');
  assert.equal(formatCalcNumber(0.1 + 0.2), '0.3');
  assert.equal(isCalculatorFunctionName('sin'), true);
  assert.equal(isCalculatorFunctionName('eval'), false);

  // Error handling (localized zh/en, zero throw)
  const divZero = evaluateScientificExpression('10 / (5 - 5)');
  assert.equal(divZero.ok, false);
  if (!divZero.ok) {
    assert.equal(divZero.errorCode, 'DIV_BY_ZERO');
    assert.ok(divZero.messageZh.length > 0 && divZero.messageEn.length > 0);
  }

  const badParen = evaluateScientificExpression('(2 + 3');
  assert.equal(badParen.ok, false);
  if (!badParen.ok) assert.equal(badParen.errorCode, 'UNBALANCED_PAREN');

  const syntaxErr = evaluateScientificExpression('2 + * 3');
  assert.equal(syntaxErr.ok, false);
  if (!syntaxErr.ok) assert.equal(syntaxErr.errorCode, 'SYNTAX');

  const domainErr = evaluateScientificExpression('sqrt(-4)');
  assert.equal(domainErr.ok, false);
  if (!domainErr.ok) assert.equal(domainErr.errorCode, 'DOMAIN');

  const emptyErr = evaluateScientificExpression('   ');
  assert.equal(emptyErr.ok, false);
  if (!emptyErr.ok) assert.equal(emptyErr.errorCode, 'EMPTY');

  // Zero eval/Function in executable code (strip comments first)
  const calcCodeOnly = readRepoFile('src/lib/scientific-calc-engine.ts')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');
  assert.ok(!/\beval\s*\(/.test(calcCodeOnly) && !/\bnew\s+Function\b/.test(calcCodeOnly));
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Cross-Component Exam Keyboard Focus Router
// ─────────────────────────────────────────────────────────────────────────────

test('V4812-3: Exam keyboard router routes canvas/body keys and yields 100% on text inputs, modifiers & f/j/k', () => {
  const canvasTarget = { tagName: 'CANVAS', isContentEditable: false };
  const bodyTarget = { tagName: 'BODY', isContentEditable: false };
  const inputTarget = { tagName: 'INPUT', isContentEditable: false };
  const textareaTarget = { tagName: 'TEXTAREA', isContentEditable: false };
  const ceTarget = { tagName: 'DIV', isContentEditable: true };
  const ariaTextboxTarget = {
    tagName: 'DIV',
    getAttribute: (name: string) => (name === 'role' ? 'textbox' : null),
  };

  assert.equal(isTextEditingElement(canvasTarget), false);
  assert.equal(isTextEditingElement(inputTarget), true);
  assert.equal(isTextEditingElement(textareaTarget), true);
  assert.equal(isTextEditingElement(ceTarget), true);
  assert.equal(isTextEditingElement(ariaTextboxTarget), true);

  // Routes seamlessly when calculator is open and focus is on scratchpad canvas or body
  assert.equal(
    shouldRouteKeyToCalculator({
      calcOpen: true,
      calcKeyboardLink: true,
      isTextInputActive: false,
      activeElement: canvasTarget,
      event: { key: '7', target: canvasTarget },
      blockWhenDialogOpen: false,
    }),
    true,
  );
  assert.deepEqual(mapKeyboardEventToCalcAction({ key: '7' }), { type: 'append', value: '7' });
  assert.deepEqual(mapKeyboardEventToCalcAction({ key: '+', code: 'NumpadAdd' }), {
    type: 'append',
    value: '+',
  });
  assert.deepEqual(mapKeyboardEventToCalcAction({ key: 'Enter' }), { type: 'evaluate' });
  assert.deepEqual(mapKeyboardEventToCalcAction({ key: '=' }), { type: 'evaluate' });
  assert.deepEqual(mapKeyboardEventToCalcAction({ key: 'Backspace' }), { type: 'backspace' });
  assert.deepEqual(mapKeyboardEventToCalcAction({ key: 'Escape' }), { type: 'clear' });
  assert.deepEqual(mapKeyboardEventToCalcAction({ key: 's' }), { type: 'append', value: 's' });

  // Yields 100% on text inputs, Fabric IText editing state, modifier combos, closed/minimized/unlinked calc
  for (const blockedTarget of [inputTarget, textareaTarget, ceTarget, ariaTextboxTarget]) {
    assert.equal(
      shouldRouteKeyToCalculator({
        calcOpen: true,
        calcKeyboardLink: true,
        activeElement: blockedTarget,
        event: { key: '5', target: blockedTarget },
        blockWhenDialogOpen: false,
      }),
      false,
    );
  }
  assert.equal(
    shouldRouteKeyToCalculator({
      calcOpen: true,
      calcKeyboardLink: true,
      isTextInputActive: true,
      activeElement: canvasTarget,
      event: { key: '5', target: canvasTarget },
      blockWhenDialogOpen: false,
    }),
    false,
    'Must yield when Fabric IText is actively editing',
  );
  for (const modEvent of [
    { key: 'c', ctrlKey: true, target: bodyTarget },
    { key: 'v', metaKey: true, target: bodyTarget },
    { key: 'a', altKey: true, target: bodyTarget },
  ]) {
    assert.equal(
      shouldRouteKeyToCalculator({
        calcOpen: true,
        calcKeyboardLink: true,
        activeElement: bodyTarget,
        event: modEvent,
        blockWhenDialogOpen: false,
      }),
      false,
    );
  }
  assert.equal(
    shouldRouteKeyToCalculator({
      calcOpen: false,
      calcKeyboardLink: true,
      activeElement: bodyTarget,
      event: { key: '5', target: bodyTarget },
      blockWhenDialogOpen: false,
    }),
    false,
  );
  assert.equal(
    shouldRouteKeyToCalculator({
      calcOpen: true,
      calcKeyboardLink: false,
      activeElement: bodyTarget,
      event: { key: '5', target: bodyTarget },
      blockWhenDialogOpen: false,
    }),
    false,
  );

  // Exam shortcuts f / j / k remain 100% free
  for (const examKey of ['f', 'j', 'k']) {
    assert.equal(CALC_SCIENTIFIC_MNEMONIC_LETTERS.has(examKey), false);
    assert.equal(mapKeyboardEventToCalcAction({ key: examKey }), null);
    assert.equal(
      shouldRouteKeyToCalculator({
        calcOpen: true,
        calcKeyboardLink: true,
        activeElement: bodyTarget,
        event: { key: examKey, target: bodyTarget },
        blockWhenDialogOpen: false,
      }),
      false,
    );
  }

  // Token-aware backspace
  assert.equal(deleteLastCalcToken('2+sin('), '2+');
  assert.equal(deleteLastCalcToken('log10('), '');
  assert.equal(deleteLastCalcToken('2*Ans'), '2*');
  assert.equal(deleteLastCalcToken('123'), '12');
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. 5-Color Question Tag Rules & 4-Stage Anti-Ghost Matcher
// ─────────────────────────────────────────────────────────────────────────────

test('V4812-4: Question Tag weighted length, Top-10 cap, 4-stage matcher & zero-ghost rejection', () => {
  assert.equal(MAX_TAGS_PER_QUESTION, 5);
  assert.equal(MAX_TAG_WEIGHTED_LEN, 25);
  assert.equal(TOP_QUESTION_TAGS_LIMIT, 10);

  // Unicode weighted length boundaries
  assert.equal(measureTagWeightedLength('一二三四五六七八九十'), 25);
  assert.equal(validateTagLabel('一二三四五六七八九十').valid, true);
  assert.equal(measureTagWeightedLength('一二三四五六七八九十一'), 27.5);
  assert.equal(validateTagLabel('一二三四五六七八九十一').valid, false);
  assert.equal(validateTagLabel('一二三四五六七八九十一').reason, 'too_long');

  assert.equal(measureTagWeightedLength('a'.repeat(25)), 25);
  assert.equal(validateTagLabel('a'.repeat(25)).valid, true);
  assert.equal(measureTagWeightedLength('a'.repeat(26)), 26);
  assert.equal(validateTagLabel('a'.repeat(26)).valid, false);
  assert.equal(validateTagLabel('   ').reason, 'empty');

  // Mixed CJK + ASCII: 4 * 2.5 + 15 * 1 = 25 (valid); +1 ASCII = 26 (invalid)
  assert.equal(measureTagWeightedLength('计算错误' + 'x'.repeat(15)), 25);
  assert.equal(validateTagLabel('计算错误' + 'x'.repeat(15)).valid, true);
  assert.equal(validateTagLabel('计算错误' + 'x'.repeat(16)).valid, false);

  // Top-10 popular pool sorted by usageCount DESC then updatedAt DESC
  const pool: QuestionTagLike[] = Array.from({ length: 14 }, (_, idx) => ({
    id: `t-${idx}`,
    label: `Tag ${idx}`,
    color: 'blue',
    usageCount: idx === 12 ? 99 : idx + 1,
    updatedAt: 1000 + idx,
  }));
  const top10 = getTopUsedQuestionTags(pool);
  assert.equal(top10.length, 10);
  assert.equal(top10[0].id, 't-12');
  assert.equal(top10[1].id, 't-13');

  // 4-stage matcher: Exact > Prefix > Substring > Subsequence > Damerau-Levenshtein + zero-ghost rejection
  const registered: QuestionTagLike[] = [
    { id: 'ghost', label: 'graph', color: 'red', usageCount: 0, updatedAt: 9999 },
    { id: 'exact-low', label: 'graph', color: 'blue', usageCount: 2, updatedAt: 100 },
    { id: 'prefix', label: 'graph-theory', color: 'green', usageCount: 15, updatedAt: 200 },
    { id: 'substr', label: 'digraph', color: 'yellow', usageCount: 20, updatedAt: 300 },
    { id: 'subseq', label: 'g_r_a_p_h_s', color: 'purple', usageCount: 30, updatedAt: 400 },
    { id: 'fuzzy-tie-low', label: 'grpha', color: 'red', usageCount: 3, updatedAt: 100 },
    { id: 'fuzzy-tie-hi', label: 'grphb', color: 'blue', usageCount: 12, updatedAt: 500 },
  ];

  // Empty query returns all usageCount > 0 sorted by usageCount DESC (ghost excluded)
  const allActive = matchRegisteredQuestionTags('', registered);
  assert.equal(allActive.some((m) => m.tag.id === 'ghost'), false);
  assert.equal(allActive[0].tag.id, 'subseq');

  // Query "graph": Exact > Prefix > Substring > Subsequence > Fuzzy
  const graphMatches = matchRegisteredQuestionTags('graph', registered);
  assert.equal(graphMatches.some((m) => m.tag.id === 'ghost'), false);
  assert.equal(graphMatches[0].tag.id, 'exact-low');
  assert.equal(graphMatches[0].stage, 'exact');
  assert.equal(graphMatches[1].tag.id, 'prefix');
  assert.equal(graphMatches[1].stage, 'prefix');
  assert.equal(graphMatches[2].tag.id, 'substr');
  assert.equal(graphMatches[2].stage, 'substring');
  assert.equal(graphMatches[3].tag.id, 'subseq');
  assert.equal(graphMatches[3].stage, 'subsequence');

  // Adjacent transposition typo: "grpah" <-> "graph" has Damerau-Levenshtein distance 1
  assert.equal(damerauLevenshteinDistance('grpah', 'graph'), 1);
  const typoMatches = matchRegisteredQuestionTags('grpah', [
    { id: 'g', label: 'graph', color: 'blue', usageCount: 5 },
    { id: 'z', label: 'zero-usage', color: 'red', usageCount: 0 },
  ]);
  assert.equal(typoMatches.length, 1);
  assert.equal(typoMatches[0].tag.id, 'g');
  assert.equal(typoMatches[0].stage, 'fuzzy');

  // Arbitrary unmatched ghost string returns []
  assert.deepEqual(matchRegisteredQuestionTags('nonexistent-xyz-999', registered), []);
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Compact Compressed Scratchpad Codec & 14,400-Stroke Benchmark
// ─────────────────────────────────────────────────────────────────────────────

test('V4812-5: Scratchpad codec RDP + delta + gzip round-trip & 14,400-stroke <500KB benchmark', async () => {
  assert.equal(MAX_STROKES_PER_PAGE, 2000);
  assert.equal(dequantizeHalfPx(quantizeHalfPx(12.5)), 12.5);

  // Collinear simplification strips redundant interior points
  const collinear = Array.from({ length: 40 }, (_, i) => ({ x: i * 3, y: i * 1.5 }));
  const simplified = simplifyPointsRdp(collinear, 0.8);
  assert.equal(simplified.length, 2);

  // Stroke tuple round-trip
  const tuple = encodeStrokeToCompact({
    colorIdx: 2,
    widthPx: 2.5,
    points: [
      { x: 10, y: 20 },
      { x: 25.5, y: 40 },
      { x: 50, y: 12.5 },
    ],
  });
  const decodedStroke = decodeStrokeFromCompact(tuple);
  assert.equal(decodedStroke.colorIdx, 2);
  assert.equal(decodedStroke.widthPx, 2.5);
  assert.deepEqual(decodedStroke.points[0], { x: 10, y: 20 });
  assert.deepEqual(decodedStroke.points[decodedStroke.points.length - 1], { x: 50, y: 12.5 });

  // Full payload round-trip (strokes + shapes + texts)
  const samplePayload: CompactScratchpadPayload = {
    v: 1,
    s: [tuple],
    shapes: [
      { t: 'line', c: 0, sw: 4, x1: 20, y1: 30, x2: 140, y2: 90 },
      { t: 'rect', c: 1, sw: 4, x: 40, y: 50, w: 120, h: 80, a: 15 },
      { t: 'circle', c: 3, sw: 6, cx: 200, cy: 160, r: 44 },
    ],
    texts: [
      { x: 120, y: 80, text: '∫ x² dx = x³/3 + C', colorIdx: 0, fontSize: 16 },
      { x: 240, y: 140, text: '验证边界条件', colorIdx: 2, fontSize: 14, angle: 12 },
    ],
  };
  const encodedSample = await encodeScratchpadPayload(samplePayload);
  const decodedSample = await decodeScratchpadPayload(encodedSample);
  assert.deepEqual(decodedSample, samplePayload);

  // Stress benchmark: 60 pages × 240 strokes = 14,400 realistic math handwriting strokes < 500 KB (512,000 bytes)
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  let totalCompressedBytes = 0;
  let lastPagePayload: CompactScratchpadPayload | null = null;
  let lastPageBytes: Uint8Array | null = null;

  for (let page = 0; page < 60; page++) {
    const strokes = [];
    for (let s = 0; s < 240; s++) {
      const baseX = (s % 12) * 34 + 12;
      const baseY = Math.floor(s / 12) * 26 + 16;
      const pts = [];
      let cx = baseX;
      let cy = baseY;
      for (let p = 0; p < 24; p++) {
        cx += 1.4 + (nextRand() - 0.5) * 0.9;
        cy += Math.sin(p * 0.55 + (s % 5)) * 1.8 + (nextRand() - 0.5) * 0.6;
        pts.push({ x: cx, y: cy });
      }
      strokes.push(
        encodeStrokeToCompact({
          colorIdx: s % 5,
          widthPx: 2,
          points: pts,
        }),
      );
    }
    const payload: CompactScratchpadPayload = { v: 1, s: strokes, shapes: [], texts: [] };
    const bytes = await encodeScratchpadPayload(payload);
    totalCompressedBytes += bytes.byteLength;
    if (page === 59) {
      lastPagePayload = payload;
      lastPageBytes = bytes;
    }
  }

  assert.ok(
    totalCompressedBytes < 512_000,
    `Expected 14,400 strokes across 60 pages < 512,000 bytes, got ${totalCompressedBytes} bytes`,
  );
  assert.ok(lastPagePayload && lastPageBytes);
  const decodedLast = await decodeScratchpadPayload(lastPageBytes);
  assert.equal(decodedLast.s.length, 240);
  assert.deepEqual(decodedLast, lastPagePayload);
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. Exam Briefing Summary & SelectionAskBar Strict CBT Mute
// ─────────────────────────────────────────────────────────────────────────────

test('V4812-6: ExamBriefingDialog summary computation & SelectionAskBar strict exam mute guard', () => {
  const makeQ = (
    id: string,
    type: CompiledQuestion['type'],
    marks: number,
    partsCount = 0,
  ): CompiledQuestion => ({
    id,
    examId: 'exam-final',
    courseId: 'math-101',
    type,
    marks,
    estimatedSec: 120,
    cognitiveLevel: 'apply',
    conceptIds: ['c-1'],
    stemHtml: '<p>Stem</p>',
    stemPlain: 'Stem',
    explanationHtml: '<p>Exp</p>',
    hints: [],
    ...(partsCount > 0
      ? {
          parts: Array.from({ length: partsCount }, (_, idx) => ({
            id: `${id}-p${idx + 1}`,
            label: `(${idx + 1})`,
            marks: marks / partsCount,
            kind: 'calculation' as const,
            promptHtml: '<p>Part</p>',
          })),
        }
      : {}),
  });

  const questions: CompiledQuestion[] = [
    makeQ('q1', 'single_choice', 2),
    makeQ('q2', 'single_choice', 2),
    makeQ('q3', 'multi_choice', 4),
    makeQ('q4', 'short_answer', 12),
    makeQ('q5', 'composite', 20, 3),
  ];

  const summary = computeExamBriefingSummary(
    { timeLimitMinutes: 90, passingPercent: 60 },
    questions,
  );
  assert.equal(summary.durationMinutes, 90);
  assert.equal(summary.totalQuestions, 5);
  assert.equal(summary.totalMarks, 40);
  assert.equal(summary.passingPercent, 60);
  assert.equal(summary.passingMarks, 24);
  assert.equal(summary.breakdown.length, 4);
  assert.deepEqual(
    summary.breakdown.map((b) => [b.type, b.count, b.marks, b.partCount]),
    [
      ['single_choice', 2, 4, 0],
      ['multi_choice', 1, 4, 0],
      ['short_answer', 1, 12, 0],
      ['composite', 1, 20, 3],
    ],
  );

  // SelectionAskBar strict CBT guard
  const strictOnConcept = resolveSelectionContextGuard({
    conceptId: 'c-1',
    hasValidConcept: true,
    strictExamMode: true,
  });
  assert.deepEqual(strictOnConcept, {
    canAnnotateExcerpt: false,
    showHighlightBar: false,
    clozeConceptId: undefined,
    isExamContext: true,
    suppressFloatingMenu: true,
  });

  const strictOnQuestion = resolveSelectionContextGuard({
    examId: 'exam-final',
    questionId: 'q1',
    hasValidConcept: false,
    strictExamMode: true,
  });
  assert.equal(strictOnQuestion.suppressFloatingMenu, true);

  const practiceOnQuestion = resolveSelectionContextGuard({
    examId: 'exam-final',
    questionId: 'q1',
    hasValidConcept: false,
    strictExamMode: false,
  });
  assert.equal(practiceOnQuestion.suppressFloatingMenu, false);
  assert.equal(practiceOnQuestion.isExamContext, true);
  assert.equal(practiceOnQuestion.showHighlightBar, false);

  // Verify SelectionAskBar & GlobalPreferencesCluster strict-mode wiring contracts
  const selectionBarSrc = readRepoFile('src/components/ai/SelectionAskBar.tsx');
  assert.ok(selectionBarSrc.includes('strictExamMode'));
  assert.ok(selectionBarSrc.includes('if (strictExamMode) return null;'));

  const globalPrefsSrc = readRepoFile('src/components/shell/GlobalPreferencesCluster.tsx');
  assert.ok(globalPrefsSrc.includes('hideAiTutor || strictExamMode'));
});

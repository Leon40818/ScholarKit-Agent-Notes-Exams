import fs from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';
import {
  ExamYamlSchema,
  difficultyScoreToBand,
  type CompiledCourse,
  type DifficultyBand,
  type ExamYaml,
  type QuestionYaml,
} from '@schema/index';
import type { CompileDiagnostic } from '../markdown';
import { countEnglishWords } from './course-audit';
import type {
  AuditFinding,
  AuditWaiverInput,
  DifficultyBandStats,
  ExamAuditMetrics,
  ExamAuditResult,
} from './types';

const BAND_WORD_CEILINGS: Record<DifficultyBand, { range: string; ceiling: number }> = {
  easy: { range: '1–2', ceiling: 65 },
  lower_medium: { range: '3–4', ceiling: 95 },
  medium: { range: '5–6', ceiling: 135 },
  upper_medium: { range: '7–8', ceiling: 155 },
  hard: { range: '9–10', ceiling: 180 },
};

const BAND_ORDER: readonly DifficultyBand[] = [
  'easy',
  'lower_medium',
  'medium',
  'upper_medium',
  'hard',
];

const POLARITY_CUE_RE =
  /\b(?:always|never|only|must|all|none|impossible|exclusively|completely|every|guarantees\s+zero)\b/gi;

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function extractOpening3Gram(stem: string): string | null {
  const firstLine = stem
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/[*_`#]/g, '')
    .trim()
    .split(/(?:[.!?\n])/)[0] || '';
  const words = firstLine
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (words.length < 3) return null;
  return words.slice(0, 3).join(' ');
}

function matchExamWaiver(
  examWaivers: AuditWaiverInput[],
  questionWaivers: AuditWaiverInput[] | undefined,
  code: string,
  targetId: string,
): AuditWaiverInput | undefined {
  const qMatch = (questionWaivers ?? []).find(
    (w) => w.rule === code && (!w.targetId || w.targetId === targetId),
  );
  if (qMatch) return qMatch;
  return examWaivers.find((w) => w.rule === code && (!w.targetId || w.targetId === targetId));
}

function isObjectiveQuestion(q: QuestionYaml): boolean {
  return (
    q.type === 'single_choice' ||
    q.type === 'multi_choice' ||
    q.type === 'true_false' ||
    q.type === 'roman_combo'
  );
}

export async function auditExamYamlFile(
  filePath: string,
  course: CompiledCourse,
  compileDiagnostics: CompileDiagnostic[],
  options?: { requireV42Meta?: boolean },
): Promise<ExamAuditResult> {
  const hardErrors: AuditFinding[] = [];
  const warnings: AuditFinding[] = [];
  const waived: AuditFinding[] = [];

  const raw = await fs.readFile(filePath, 'utf8');
  let exam: ExamYaml;
  try {
    const parsed = YAML.parse(raw);
    exam = ExamYamlSchema.parse(parsed);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      examId: filePath,
      filePath,
      hardErrors: [
        {
          layer: 1,
          severity: 'error',
          code: 'EXAM_SCHEMA_INVALID',
          scope: 'exam',
          targetId: filePath,
          filePath,
          message: msg,
        },
      ],
      warnings: [],
      waived: [],
      metrics: {
        examId: filePath,
        questionCount: 0,
        annotatedDifficultyCount: 0,
        annotatedAssessmentTypeCount: 0,
        totalEstimatedSec: 0,
        timeLimitSec: 0,
        timeLoadRatio: 0,
        difficultyBands: [],
        lowVsHighMeanWords: { lowMean: null, highMean: null, inverted: false },
        assessmentTypeEntropy: { status: 'skipped_small_sample', normalizedEntropy: null, distinctTypes: 0 },
        repeatedOpening3Grams: [],
        optionLengthStats: { checkedObjectiveCount: 0, imbalancedCount: 0, inflatedMedianCount: 0 },
        polarityStats: { distractorHits: 0, correctHits: 0, asymmetric: false },
        waiverCount: 0,
        waiverRatio: 0,
      },
    };
  }

  // Forward exam-scoped compiler diagnostics (e.g. KaTeX errors inside stem/options/explanation)
  const resolvedExamPath = path.resolve(filePath).toLowerCase();
  for (const diag of compileDiagnostics) {
    if (!diag.filePath || path.resolve(diag.filePath).toLowerCase() !== resolvedExamPath) continue;
    if (diag.severity === 'error') {
      hardErrors.push({
        layer: 1,
        severity: 'error',
        code: diag.code,
        scope: diag.blockId ? 'question' : 'exam',
        targetId: diag.blockId || exam.id,
        filePath,
        message: diag.message,
      });
    }
  }

  const examWaivers: AuditWaiverInput[] = exam.waivers ?? [];
  let totalWaivers = examWaivers.length;
  for (const q of exam.questions) {
    totalWaivers += q.waivers?.length ?? 0;
  }
  const waiverRatio = exam.questions.length > 0 ? totalWaivers / exam.questions.length : 0;

  // Layer 1: Bounded waiver ratio <= 20%
  if (exam.questions.length > 0 && waiverRatio > 0.2) {
    hardErrors.push({
      layer: 1,
      severity: 'error',
      code: 'WAIVER_RATIO_EXCEEDED',
      scope: 'exam',
      targetId: exam.id,
      filePath,
      message: `Exam "${exam.id}" waivers (${totalWaivers}/${exam.questions.length} = ${(waiverRatio * 100).toFixed(1)}%) exceed the strict 20% cap.`,
      metrics: { waiverCount: totalWaivers, questionCount: exam.questions.length, waiverRatio: Number(waiverRatio.toFixed(3)) },
      antiGamingGuard: 'Prevents using bulk waivers to bypass item-quality rules.',
    });
  }

  // Layer 1: Duplicate question IDs & dangling conceptIds
  const seenQIds = new Set<string>();
  for (const q of exam.questions) {
    if (seenQIds.has(q.id)) {
      hardErrors.push({
        layer: 1,
        severity: 'error',
        code: 'DUPLICATE_QUESTION_ID',
        scope: 'question',
        targetId: q.id,
        filePath,
        message: `Duplicate question id "${q.id}" in exam "${exam.id}".`,
      });
    }
    seenQIds.add(q.id);

    for (const cid of q.conceptIds) {
      if (!course.concepts[cid]) {
        hardErrors.push({
          layer: 1,
          severity: 'error',
          code: 'MISSING_CONCEPT_REF',
          scope: 'question',
          targetId: q.id,
          filePath,
          message: `Question "${q.id}" references unknown conceptId "${cid}".`,
        });
      }
    }

    if (options?.requireV42Meta) {
      if (q.difficultyScore === undefined) {
        hardErrors.push({
          layer: 1,
          severity: 'error',
          code: 'MISSING_DIFFICULTY_SCORE',
          scope: 'question',
          targetId: q.id,
          filePath,
          message: `Question "${q.id}" is missing difficultyScore (1–10).`,
        });
      }
      if (q.assessmentType === undefined) {
        hardErrors.push({
          layer: 1,
          severity: 'error',
          code: 'MISSING_ASSESSMENT_TYPE',
          scope: 'question',
          targetId: q.id,
          filePath,
          message: `Question "${q.id}" is missing assessmentType.`,
        });
      }
    }

    // Layer 1: Caption anti-spoiler check
    if (q.media && q.media.length > 0) {
      const answerTexts: string[] = [];
      if (q.options && q.answer) {
        const ansSet = new Set(q.answer);
        for (const opt of q.options) {
          if (ansSet.has(opt.key)) answerTexts.push(opt.text.trim());
        }
      }
      if (q.acceptedAnswers) answerTexts.push(...q.acceptedAnswers);
      for (const m of q.media) {
        const cap = (m.caption || '').trim();
        if (!cap) continue;
        if (/\b(?:correct\s+answer|answer\s*[:=])\b/i.test(cap)) {
          hardErrors.push({
            layer: 1,
            severity: 'error',
            code: 'CAPTION_SPOILER',
            scope: 'question',
            targetId: q.id,
            filePath,
            message: `Media caption in "${q.id}" explicitly leaks answer wording: "${cap.slice(0, 72)}".`,
          });
        } else {
          const capLower = cap.toLowerCase();
          for (const ans of answerTexts) {
            const cleanedAns = ans.replace(/[*_`]/g, '').trim().toLowerCase();
            if (cleanedAns.length >= 12 && capLower.includes(cleanedAns)) {
              hardErrors.push({
                layer: 1,
                severity: 'error',
                code: 'CAPTION_SPOILER',
                scope: 'question',
                targetId: q.id,
                filePath,
                message: `Media caption in "${q.id}" directly contains the correct answer phrase "${ans.slice(0, 48)}".`,
              });
              break;
            }
          }
        }
      }
    }
  }

  // Layer 1: Time feasibility gate
  const totalEstimatedSec = exam.questions.reduce((s, q) => s + q.estimatedSec, 0);
  const timeLimitSec = exam.timeLimitMinutes * 60;
  const timeLoadRatio = timeLimitSec > 0 ? totalEstimatedSec / timeLimitSec : 0;
  if (timeLoadRatio > 1.15) {
    hardErrors.push({
      layer: 1,
      severity: 'error',
      code: 'TIME_BUDGET_EXCEEDED',
      scope: 'exam',
      targetId: exam.id,
      filePath,
      message: `Total estimatedSec (${totalEstimatedSec}s) exceeds 115% of timeLimitMinutes (${timeLimitSec}s; ratio=${timeLoadRatio.toFixed(2)}).`,
      metrics: { totalEstimatedSec, timeLimitSec, timeLoadRatio: Number(timeLoadRatio.toFixed(2)) },
    });
  } else if (exam.questions.length >= 5 && timeLoadRatio < 0.45) {
    hardErrors.push({
      layer: 1,
      severity: 'error',
      code: 'TIME_BUDGET_UNDERUTILIZED',
      scope: 'exam',
      targetId: exam.id,
      filePath,
      message: `Total estimatedSec (${totalEstimatedSec}s) is below 45% of timeLimitMinutes (${timeLimitSec}s; ratio=${timeLoadRatio.toFixed(2)}).`,
      metrics: { totalEstimatedSec, timeLimitSec, timeLoadRatio: Number(timeLoadRatio.toFixed(2)) },
    });
  }

  // Layer 1: Answer-letter collapse guard (for >= 8 single-key MCQ/roman items)
  const singleKeyItems = exam.questions.filter(
    (q) => (q.type === 'single_choice' || q.type === 'roman_combo') && q.answer?.length === 1,
  );
  if (singleKeyItems.length >= 8) {
    const keyCounts = new Map<string, number>();
    for (const q of singleKeyItems) {
      const k = q.answer![0];
      keyCounts.set(k, (keyCounts.get(k) ?? 0) + 1);
    }
    for (const [key, count] of keyCounts.entries()) {
      const share = count / singleKeyItems.length;
      if (share > 0.55) {
        hardErrors.push({
          layer: 1,
          severity: 'error',
          code: 'ANSWER_KEY_COLLAPSE',
          scope: 'exam',
          targetId: exam.id,
          filePath,
          message: `Answer key "${key}" accounts for ${count}/${singleKeyItems.length} (${(share * 100).toFixed(1)}%) of single-key items (>55% collapse threshold).`,
          metrics: { key, count, total: singleKeyItems.length, share: Number(share.toFixed(3)) },
        });
      }
    }
  }

  const pushLayer2 = (
    finding: Omit<AuditFinding, 'layer' | 'severity'>,
    qWaivers?: AuditWaiverInput[],
  ) => {
    const matched = matchExamWaiver(examWaivers, qWaivers, finding.code, finding.targetId);
    if (matched) {
      waived.push({
        ...finding,
        layer: 2,
        severity: 'waived',
        filePath,
        waiverReason: matched.reason,
      });
    } else {
      warnings.push({
        ...finding,
        layer: 2,
        severity: 'warning',
        filePath,
      });
    }
  };

  // Layer 2: 1-10 difficulty bands & stem word monotonicity (strictly excluding `media[]`)
  const bandBuckets: Record<DifficultyBand, number[]> = {
    easy: [],
    lower_medium: [],
    medium: [],
    upper_medium: [],
    hard: [],
  };
  let annotatedDifficultyCount = 0;
  let annotatedAssessmentTypeCount = 0;
  const objectiveTypeCounts = new Map<string, number>();
  const opening3GramCounts = new Map<string, string[]>();

  let checkedObjectiveCount = 0;
  let imbalancedCount = 0;
  let inflatedMedianCount = 0;
  let distractorPolarityHits = 0;
  let correctPolarityHits = 0;

  for (const q of exam.questions) {
    // Strictly exclude `media[]` code/tables when measuring reading word count
    const stemWords = countEnglishWords(q.stem);

    if (q.difficultyScore !== undefined) {
      annotatedDifficultyCount++;
      const band = difficultyScoreToBand(q.difficultyScore);
      bandBuckets[band].push(stemWords);
      const ceiling = BAND_WORD_CEILINGS[band].ceiling;
      if (stemWords > ceiling) {
        pushLayer2(
          {
            code: 'STEM_WORDS_EXCEED_BAND',
            scope: 'question',
            targetId: q.id,
            message: `Question "${q.id}" (D${q.difficultyScore}, ${band}) has ${stemWords} stem words (excluding media[]), exceeding the <=${ceiling}-word band.`,
            metrics: { difficultyScore: q.difficultyScore, stemWords, ceiling },
            antiGamingGuard: 'Move structured logs, tables, or code snippets to media[] instead of deleting essential constraints.',
          },
          q.waivers,
        );
      }
      if (q.difficultyScore <= 2 && q.scenarioRole && q.scenarioRole !== 'none') {
        pushLayer2(
          {
            code: 'EASY_DECORATIVE_SCENARIO',
            scope: 'question',
            targetId: q.id,
            message: `Easy item "${q.id}" (D${q.difficultyScore}) declares scenarioRole="${q.scenarioRole}" (D1–2 should ask directly with scenarioRole="none").`,
            metrics: { difficultyScore: q.difficultyScore, scenarioRole: q.scenarioRole },
          },
          q.waivers,
        );
      }
      if (q.difficultyScore <= 4 && q.type === 'roman_combo' && (q.statements?.length ?? 0) >= 4) {
        pushLayer2(
          {
            code: 'LOW_DIFFICULTY_LONG_ROMAN',
            scope: 'question',
            targetId: q.id,
            message: `Lower-difficulty item "${q.id}" (D${q.difficultyScore}) uses a ${q.statements!.length}-statement roman_combo (reserve 4-statement combos for medium/upper-medium+).`,
            metrics: { difficultyScore: q.difficultyScore, statements: q.statements!.length },
          },
          q.waivers,
        );
      }
    }

    if (q.assessmentType !== undefined) {
      annotatedAssessmentTypeCount++;
      if (isObjectiveQuestion(q)) {
        objectiveTypeCounts.set(q.assessmentType, (objectiveTypeCounts.get(q.assessmentType) ?? 0) + 1);
      }
    }

    const opening = extractOpening3Gram(q.stem);
    if (opening) {
      const list = opening3GramCounts.get(opening) ?? [];
      list.push(q.id);
      opening3GramCounts.set(opening, list);
    }

    // Option length tolerance band [0.60, 1.60] + anti-inflation ceiling medianOptionWords <= 24
    if (isObjectiveQuestion(q) && q.type !== 'true_false' && q.type !== 'roman_combo' && q.options && q.options.length >= 3 && q.answer) {
      checkedObjectiveCount++;
      const ansSet = new Set(q.answer);
      const correctWordCounts: number[] = [];
      const distractorWordCounts: number[] = [];
      const allWordCounts: number[] = [];

      for (const opt of q.options) {
        const w = Math.max(1, countEnglishWords(opt.text));
        allWordCounts.push(w);
        const polHits = (opt.text.match(POLARITY_CUE_RE) || []).length;
        if (ansSet.has(opt.key)) {
          correctWordCounts.push(w);
          correctPolarityHits += polHits;
        } else {
          distractorWordCounts.push(w);
          distractorPolarityHits += polHits;
        }
      }

      const medAll = median(allWordCounts);
      if (medAll > 24) {
        inflatedMedianCount++;
        pushLayer2(
          {
            code: 'OPTION_INFLATION_GUARD',
            scope: 'question',
            targetId: q.id,
            message: `Question "${q.id}" median option length is ${medAll.toFixed(1)} words (>24-word anti-inflation ceiling).`,
            metrics: { medianOptionWords: Number(medAll.toFixed(1)), ceiling: 24 },
            antiGamingGuard: 'Prevents padding distractors with filler prose solely to match a verbose correct answer.',
          },
          q.waivers,
        );
      }

      if (correctWordCounts.length > 0 && distractorWordCounts.length > 0) {
        const meanCorrect = correctWordCounts.reduce((s, n) => s + n, 0) / correctWordCounts.length;
        const medDistractor = median(distractorWordCounts);
        if (medDistractor >= 4 && meanCorrect >= 4) {
          const ratio = meanCorrect / medDistractor;
          if (ratio < 0.6 || ratio > 1.6) {
            imbalancedCount++;
            pushLayer2(
              {
                code: 'OPTION_LENGTH_IMBALANCE',
                scope: 'question',
                targetId: q.id,
                message: `Question "${q.id}" correct/distractor word ratio is ${ratio.toFixed(2)} (tolerance band [0.60, 1.60]).`,
                metrics: {
                  ratio: Number(ratio.toFixed(2)),
                  meanCorrectWords: Number(meanCorrect.toFixed(1)),
                  medianDistractorWords: Number(medDistractor.toFixed(1)),
                },
                antiGamingGuard: 'Tighten verbose answers rather than inflating distractors above 24 median words.',
              },
              q.waivers,
            );
          }
        }
      }
    }
  }

  // Build difficulty band stats & check low-vs-high word inversion
  const difficultyBands: DifficultyBandStats[] = BAND_ORDER.map((band) => {
    const words = bandBuckets[band];
    const avg = words.length > 0 ? words.reduce((s, n) => s + n, 0) / words.length : 0;
    return {
      band,
      range: BAND_WORD_CEILINGS[band].range,
      count: words.length,
      share: annotatedDifficultyCount > 0 ? Number((words.length / annotatedDifficultyCount).toFixed(3)) : 0,
      avgStemWords: Number(avg.toFixed(1)),
      targetMaxWords: BAND_WORD_CEILINGS[band].ceiling,
    };
  });

  const lowWords = [...bandBuckets.easy, ...bandBuckets.lower_medium];
  const highWords = [...bandBuckets.upper_medium, ...bandBuckets.hard];
  const lowMean = lowWords.length >= 2 ? Number((lowWords.reduce((s, n) => s + n, 0) / lowWords.length).toFixed(1)) : null;
  const highMean = highWords.length >= 2 ? Number((highWords.reduce((s, n) => s + n, 0) / highWords.length).toFixed(1)) : null;
  const inverted = lowMean !== null && highMean !== null && lowMean > highMean + 8;

  if (inverted) {
    pushLayer2({
      code: 'DIFFICULTY_WORD_GRADIENT_INVERTED',
      scope: 'exam',
      targetId: exam.id,
      message: `Lower-difficulty stems (D1–4 avg ${lowMean} words) are longer than high-difficulty stems (D7–10 avg ${highMean} words). Strip decorative filler from low-difficulty items.`,
      metrics: { lowMean: lowMean!, highMean: highMean! },
      antiGamingGuard: 'Do not bloat high-difficulty stems with fluff; simplify D1–4 stems to direct, crisp questions.',
    });
  }

  // Layer 2: AssessmentType Shannon diversity entropy (graceful degradation < 6 objective annotated)
  const totalObjAnnotated = Array.from(objectiveTypeCounts.values()).reduce((s, n) => s + n, 0);
  let entropyMetrics: ExamAuditMetrics['assessmentTypeEntropy'] = {
    status: 'skipped_small_sample',
    normalizedEntropy: null,
    distinctTypes: objectiveTypeCounts.size,
  };
  if (totalObjAnnotated >= 6) {
    const distinct = objectiveTypeCounts.size;
    let entropy = 0;
    let dominantType = '';
    let dominantCount = 0;
    for (const [k, count] of objectiveTypeCounts.entries()) {
      const p = count / totalObjAnnotated;
      entropy -= p * Math.log(p);
      if (count > dominantCount) {
        dominantCount = count;
        dominantType = k;
      }
    }
    const maxEntropy = Math.log(Math.min(9, totalObjAnnotated));
    const normalized = maxEntropy > 0 ? Number((entropy / maxEntropy).toFixed(3)) : 0;
    const dominantShare = Number((dominantCount / totalObjAnnotated).toFixed(3));
    const isLow = normalized < 0.55 || dominantShare > 0.55;
    entropyMetrics = {
      status: isLow ? 'warn' : 'ok',
      normalizedEntropy: normalized,
      distinctTypes: distinct,
      dominantType,
      dominantShare,
    };
    if (isLow) {
      pushLayer2({
        code: 'ASSESSMENT_TYPE_ENTROPY_LOW',
        scope: 'exam',
        targetId: exam.id,
        message: `Objective assessmentType diversity is low (normalized entropy=${normalized}, dominant="${dominantType}" at ${(dominantShare * 100).toFixed(0)}%).`,
        metrics: { normalizedEntropy: normalized, distinctTypes: distinct, dominantType, dominantShare },
        antiGamingGuard: 'Vary real cognitive tasks (discrimination, inference, trace, violation) instead of relabeling identical recall items.',
      });
    }
  }

  // Layer 2: Opening 3-gram pseudo-scenario repetition detector
  const repeatedOpening3Grams: Array<{ ngram: string; count: number; share: number }> = [];
  for (const [ngram, qIds] of opening3GramCounts.entries()) {
    const share = exam.questions.length > 0 ? qIds.length / exam.questions.length : 0;
    if (qIds.length >= 3 && share >= 0.2) {
      repeatedOpening3Grams.push({ ngram, count: qIds.length, share: Number(share.toFixed(3)) });
      pushLayer2({
        code: 'OPENING_3GRAM_REPETITION',
        scope: 'exam',
        targetId: exam.id,
        message: `Opening phrase "${ngram}..." repeats in ${qIds.length}/${exam.questions.length} items (${(share * 100).toFixed(0)}%, e.g. ${qIds.slice(0, 4).join(', ')}). Avoid copy-pasted decorative scenario preambles.`,
        metrics: { ngram, count: qIds.length, share: Number(share.toFixed(3)) },
        antiGamingGuard: 'Remove decorative scenario wrappers rather than swapping synonyms on the same template.',
      });
    }
  }

  // Layer 2: Polarity cue asymmetry detector
  const polarityAsymmetric =
    distractorPolarityHits >= 4 &&
    (correctPolarityHits === 0 || distractorPolarityHits / correctPolarityHits >= 3);
  if (polarityAsymmetric) {
    pushLayer2({
      code: 'POLARITY_CUE_LEAK',
      scope: 'exam',
      targetId: exam.id,
      message: `Absolute polarity words (always/never/only/must/all/none) appear ${distractorPolarityHits}× in distractors vs ${correctPolarityHits}× in correct answers, leaking test-wise elimination cues.`,
      metrics: { distractorPolarityHits, correctPolarityHits },
      antiGamingGuard: 'Replace extreme strawman qualifiers in distractors with plausible domain misconceptions.',
    });
  }

  return {
    examId: exam.id,
    filePath,
    hardErrors,
    warnings,
    waived,
    metrics: {
      examId: exam.id,
      questionCount: exam.questions.length,
      annotatedDifficultyCount,
      annotatedAssessmentTypeCount,
      totalEstimatedSec,
      timeLimitSec,
      timeLoadRatio: Number(timeLoadRatio.toFixed(2)),
      difficultyBands,
      lowVsHighMeanWords: { lowMean, highMean, inverted },
      assessmentTypeEntropy: entropyMetrics,
      repeatedOpening3Grams,
      optionLengthStats: {
        checkedObjectiveCount,
        imbalancedCount,
        inflatedMedianCount,
      },
      polarityStats: {
        distractorHits: distractorPolarityHits,
        correctHits: correctPolarityHits,
        asymmetric: polarityAsymmetric,
      },
      waiverCount: totalWaivers,
      waiverRatio: Number(waiverRatio.toFixed(3)),
    },
  };
}

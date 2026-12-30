import fs from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';
import type { CompiledConceptBlock, CompiledCourse } from '@schema/index';
import type { CompileDiagnostic } from '../markdown';
import type {
  AuditFinding,
  AuditWaiverInput,
  CourseAuditResult,
  ModuleAuditMetrics,
} from './types';

export function countEnglishWords(text: string): number {
  const cleaned = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]+`/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/\$[^$]+\$/g, ' ')
    .replace(/[\u3400-\u9fff\uf900-\ufaff]+/g, ' ')
    .replace(/[^\p{L}\p{N}'-]+/gu, ' ')
    .trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function countCjkChars(text: string): number {
  return (text.match(/[\u3400-\u9fff\uf900-\ufaff]/g) || []).length;
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<span class="katex-mathml">[\s\S]*?<\/span>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

async function extractModuleWaivers(courseDir: string): Promise<Map<string, AuditWaiverInput[]>> {
  const out = new Map<string, AuditWaiverInput[]>();
  const modulesDir = path.join(courseDir, 'modules');
  try {
    const files = (await fs.readdir(modulesDir)).filter((f) => f.endsWith('.md'));
    for (const file of files) {
      const raw = await fs.readFile(path.join(modulesDir, file), 'utf8');
      const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      if (!fmMatch) continue;
      const parsed = YAML.parse(fmMatch[1]) as { id?: string; waivers?: AuditWaiverInput[] } | null;
      if (parsed?.id && Array.isArray(parsed.waivers) && parsed.waivers.length > 0) {
        out.set(parsed.id, parsed.waivers);
      }
    }
  } catch {
    // ignore missing dir
  }
  return out;
}

function matchWaiver(
  waivers: AuditWaiverInput[],
  code: string,
  targetId: string,
): AuditWaiverInput | undefined {
  return waivers.find(
    (w) => w.rule === code && (!w.targetId || w.targetId === targetId),
  );
}

export async function auditCourseNotes(
  courseDir: string,
  course: CompiledCourse,
  compileDiagnostics: CompileDiagnostic[],
): Promise<CourseAuditResult> {
  const hardErrors: AuditFinding[] = [];
  const warnings: AuditFinding[] = [];
  const waived: AuditFinding[] = [];
  const moduleMetrics: ModuleAuditMetrics[] = [];

  const isMonolingual =
    course.meta.languagePolicy === 'en_only' || course.meta.languagePolicy === 'zh_only';

  const moduleWaiversMap = await extractModuleWaivers(courseDir);
  let totalWaivers = 0;
  for (const list of moduleWaiversMap.values()) totalWaivers += list.length;

  const totalConcepts = Object.keys(course.concepts).length;
  const waiverRatio = totalConcepts > 0 ? totalWaivers / totalConcepts : 0;

  // Layer 1: Bounded waiver ratio guard (<= 20%)
  if (totalConcepts > 0 && waiverRatio > 0.2) {
    hardErrors.push({
      layer: 1,
      severity: 'error',
      code: 'WAIVER_RATIO_EXCEEDED',
      scope: 'course',
      targetId: course.meta.id,
      message: `Module waivers (${totalWaivers}/${totalConcepts} = ${(waiverRatio * 100).toFixed(1)}%) exceed the strict 20% cap.`,
      metrics: { waiverCount: totalWaivers, conceptCount: totalConcepts, waiverRatio: Number(waiverRatio.toFixed(3)) },
      antiGamingGuard: 'Prevents bulk-waiving pedagogical quality rules instead of fixing content.',
    });
  }

  // Layer 1: Compiler hard diagnostics (ignoring MISSING_BILINGUAL_SIDE for monolingual courses)
  for (const diag of compileDiagnostics) {
    if (diag.code === 'MISSING_BILINGUAL_SIDE' && isMonolingual) continue;
    // Skip exam-scoped diagnostics here (handled by exam-audit)
    if (diag.filePath && /[\\/]exams[\\/]/.test(diag.filePath)) continue;

    if (diag.severity === 'error') {
      hardErrors.push({
        layer: 1,
        severity: 'error',
        code: diag.code,
        scope: diag.blockId ? 'concept' : 'module',
        targetId: diag.blockId || path.basename(diag.filePath || course.meta.id),
        filePath: diag.filePath,
        message: diag.message,
      });
    } else {
      warnings.push({
        layer: 2,
        severity: 'warning',
        code: diag.code,
        scope: diag.blockId ? 'concept' : 'module',
        targetId: diag.blockId || path.basename(diag.filePath || course.meta.id),
        filePath: diag.filePath,
        message: diag.message,
      });
    }
  }

  const pushLayer2 = (finding: Omit<AuditFinding, 'layer' | 'severity'>, modWaivers: AuditWaiverInput[]) => {
    const matched = matchWaiver(modWaivers, finding.code, finding.targetId);
    if (matched) {
      waived.push({
        ...finding,
        layer: 2,
        severity: 'waived',
        waiverReason: matched.reason,
      });
    } else {
      warnings.push({
        ...finding,
        layer: 2,
        severity: 'warning',
      });
    }
  };

  for (const mod of course.modules) {
    const modWaivers = moduleWaiversMap.get(mod.meta.id) ?? [];
    const concepts = mod.blocks.filter((b): b is CompiledConceptBlock => b.type === 'concept');
    const coreConcepts = concepts.filter((c) => c.priority === 'core');
    const intuitionCount = mod.blocks.filter((b) => b.type === 'callout' && b.variant === 'intuition').length;
    const compareBlocks = mod.blocks.filter((b) => b.type === 'compare');

    let totalEnWords = 0;
    let maxEnWordsConcept: { id: string; words: number } | null = null;
    let totalEnClozes = 0;
    let maxEnClozeConcept: { id: string; count: number } | null = null;
    let zeroClozeCoreCount = 0;
    const zhToEnRatios: number[] = [];

    for (const c of concepts) {
      const enWords = countEnglishWords(c.plainTextEn);
      const zhChars = countCjkChars(c.plainTextZh);
      const totalChars = (c.plainTextEn?.length || 0) + (c.plainTextZh?.length || 0);
      totalEnWords += enWords;

      if (!maxEnWordsConcept || enWords > maxEnWordsConcept.words) {
        maxEnWordsConcept = { id: c.id, words: enWords };
      }

      // Layer 2: Atomic concept card length (<= 140 EN words; cram/revision total chars <= 1200)
      if (enWords > 140) {
        pushLayer2(
          {
            code: 'CONCEPT_TOO_LONG',
            scope: 'concept',
            targetId: c.id,
            message: `Concept "${c.id}" has ${enWords} EN words (recommended atomic ceiling <= 140 words). Split into focused cards.`,
            metrics: { enWords, ceiling: 140 },
            antiGamingGuard: 'Do not truncate explanations into cryptic fragments; split distinct sub-mechanisms into linked atomic cards.',
          },
          modWaivers,
        );
      }

      const isCramLike = /cram|summary|cheat|review|revision|速记|总复习/i.test(`${mod.meta.id} ${c.id} ${c.titleEn} ${c.titleZh}`);
      if (isCramLike && totalChars > 1200) {
        pushLayer2(
          {
            code: 'CRAM_CARD_OVERSIZED',
            scope: 'concept',
            targetId: c.id,
            message: `Cram/review card "${c.id}" has ${totalChars} characters (recommended <= 1,200 chars).`,
            metrics: { totalChars, ceiling: 1200 },
          },
          modWaivers,
        );
      }

      // Layer 2: Cloze precision (2-4 clozes per card, <= 4 words per EN cloze)
      const enClozes = c.clozeItems.filter((ci) => ci.lang === 'en' || ci.lang === 'neutral');
      totalEnClozes += enClozes.length;
      if (!maxEnClozeConcept || enClozes.length > maxEnClozeConcept.count) {
        maxEnClozeConcept = { id: c.id, count: enClozes.length };
      }
      if (c.priority === 'core' && enClozes.length === 0) {
        zeroClozeCoreCount++;
      }

      if (enClozes.length > 6) {
        pushLayer2(
          {
            code: 'CLOZE_OVERDENSE',
            scope: 'concept',
            targetId: c.id,
            message: `Concept "${c.id}" has ${enClozes.length} EN clozes (target 2–4 per card; >6 causes recall fatigue).`,
            metrics: { enClozeCount: enClozes.length, targetMin: 2, targetMax: 4 },
            antiGamingGuard: 'Keep 2–4 high-signal decision/mechanism blanks instead of deleting all clozes.',
          },
          modWaivers,
        );
      }

      const longClozes = enClozes.filter((ci) => countEnglishWords(ci.answer) > 4);
      if (longClozes.length > 0) {
        pushLayer2(
          {
            code: 'CLOZE_SPAN_TOO_LONG',
            scope: 'concept',
            targetId: c.id,
            message: `Concept "${c.id}" has ${longClozes.length} EN cloze(s) exceeding 4 words (longest: "${longClozes[0].answer.slice(0, 48)}").`,
            metrics: { longClozeCount: longClozes.length, maxWordsPerCloze: 4 },
          },
          modWaivers,
        );
      }

      if (!isMonolingual && enWords >= 12 && zhChars >= 12) {
        zhToEnRatios.push(zhChars / enWords);
      }
    }

    // Layer 2 anti-gaming guard: stripping clozes to zero across core cards
    const zeroClozeCoreRatio = coreConcepts.length > 0 ? zeroClozeCoreCount / coreConcepts.length : 0;
    if (coreConcepts.length >= 4 && zeroClozeCoreRatio > 0.4) {
      pushLayer2(
        {
          code: 'CLOZE_ZERO_GAMING',
          scope: 'module',
          targetId: mod.meta.id,
          message: `Module "${mod.meta.id}" has ${zeroClozeCoreCount}/${coreConcepts.length} core concepts with 0 EN clozes (${(zeroClozeCoreRatio * 100).toFixed(0)}%).`,
          metrics: { zeroClozeCoreCount, coreConceptCount: coreConcepts.length, ratio: Number(zeroClozeCoreRatio.toFixed(3)) },
          antiGamingGuard: 'Prevents deleting all clozes to dodge CLOZE_OVERDENSE warnings.',
        },
        modWaivers,
      );
    }

    // Layer 2: Intuition 3-step arc coverage on core mechanism modules
    if (coreConcepts.length >= 3 && intuitionCount === 0) {
      pushLayer2(
        {
          code: 'MISSING_INTUITION_ARC',
          scope: 'module',
          targetId: mod.meta.id,
          message: `Module "${mod.meta.id}" has ${coreConcepts.length} core concepts but 0 :::intuition analogy blocks (recommended 2–3 per mechanism chapter).`,
          metrics: { coreConceptCount: coreConcepts.length, intuitionCount },
        },
        modWaivers,
      );
    }

    // Layer 2: Compare table conciseness (<= 4 columns, median cell <= 10 EN words)
    for (const cmp of compareBlocks) {
      if (cmp.type !== 'compare') continue;
      if (cmp.headers.length > 4) {
        pushLayer2(
          {
            code: 'COMPARE_TOO_WIDE',
            scope: 'module',
            targetId: cmp.id,
            message: `Compare block "${cmp.title}" has ${cmp.headers.length} columns (recommended <= 4 columns for scannability).`,
            metrics: { columns: cmp.headers.length, ceiling: 4 },
          },
          modWaivers,
        );
      }
      const cellWords: number[] = [];
      for (const row of cmp.rows) {
        for (const cellHtml of row.cellsHtml) {
          cellWords.push(countEnglishWords(stripHtmlTags(cellHtml)));
        }
      }
      const medCellWords = median(cellWords);
      if (cellWords.length >= 4 && medCellWords > 10) {
        pushLayer2(
          {
            code: 'COMPARE_CELLS_VERBOSE',
            scope: 'module',
            targetId: cmp.id,
            message: `Compare block "${cmp.title}" has median cell length ${medCellWords.toFixed(1)} EN words (recommended <= 10 words + 1 binary decision rule).`,
            metrics: { medianCellWords: Number(medCellWords.toFixed(1)), ceiling: 10 },
          },
          modWaivers,
        );
      }
    }

    // Layer 2: Bilingual length ratio [1.10, 2.85] (graceful degradation on small sample < 3 cards)
    let bilingualRatioStatus: ModuleAuditMetrics['bilingualRatioStatus'] = 'skipped_small_sample';
    let medianRatio: number | null = null;
    if (!isMonolingual && zhToEnRatios.length >= 3) {
      medianRatio = Number(median(zhToEnRatios).toFixed(2));
      if (medianRatio < 1.1 || medianRatio > 2.85) {
        bilingualRatioStatus = 'warn';
        pushLayer2(
          {
            code: 'BILINGUAL_RATIO_DRIFT',
            scope: 'module',
            targetId: mod.meta.id,
            message: `Module "${mod.meta.id}" median ZH-chars/EN-words ratio is ${medianRatio} (expected [1.10, 2.85]). Check for asymmetric translation or omission.`,
            metrics: { medianZhToEnRatio: medianRatio, minBand: 1.1, maxBand: 2.85 },
            antiGamingGuard: 'Keep parallel informational fidelity instead of padding one language with filler.',
          },
          modWaivers,
        );
      } else {
        bilingualRatioStatus = 'ok';
      }
    }

    moduleMetrics.push({
      moduleId: mod.meta.id,
      conceptCount: concepts.length,
      coreConceptCount: coreConcepts.length,
      avgEnWordsPerConcept: concepts.length > 0 ? Number((totalEnWords / concepts.length).toFixed(1)) : 0,
      maxEnWordsConcept,
      avgEnClozePerConcept: concepts.length > 0 ? Number((totalEnClozes / concepts.length).toFixed(2)) : 0,
      maxEnClozeConcept,
      zeroClozeCoreRatio: Number(zeroClozeCoreRatio.toFixed(3)),
      intuitionCalloutCount: intuitionCount,
      compareBlockCount: compareBlocks.length,
      bilingualRatioStatus,
      medianZhToEnRatio: medianRatio,
    });
  }

  return {
    courseId: course.meta.id,
    modulesAudited: course.modules.length,
    conceptsAudited: totalConcepts,
    waiverCount: totalWaivers,
    waiverRatio: Number(waiverRatio.toFixed(3)),
    hardErrors,
    warnings,
    waived,
    moduleMetrics,
  };
}

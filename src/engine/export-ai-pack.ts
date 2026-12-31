import type { CompiledCourse, CompiledExam, CompiledQuestion, Priority } from '@schema/index';
import {
  evaluateConceptFilter,
  isFilterActive,
  type ConceptFilterEnv,
  type ConceptFilterState,
} from '@/lib/concept-filter';
import { getCourseConceptImportanceMap } from '@/lib/concept-importance';
import { computeObjectiveVsSubjectiveMatrix } from '@/lib/exam-diagnostics';
import { FLAG_META, normalizeFlagColor, type FlagColor } from '@/lib/flags';
import {
  MASTERY_STATUS_META,
  masteryToScore,
  normalizeMasteryStatus,
} from '@/lib/mastery';
import { redactSecrets } from './ai-client';
import { AI_MEMORY_KIND_LABELS } from './ai-memory';
import { htmlToReadableText } from './ai-rag';
import {
  GLOBAL_MEMORY_COURSE_ID,
  type AiMemoryRecord,
  type AiThreadRecord,
  type ConceptCollectionRecord,
  type ConceptProgressRecord,
  type ExamAttemptRecord,
  type QuestionResponse,
  type StoredFsrsCard,
  type WrongItemRecord,
} from './db';

export type AiPackTemplateId = 'drill_from_errors' | 'weakness_diagnosis' | 'raw_context';

export interface AiStudyPackOptions {
  course: CompiledCourse;
  templateId: AiPackTemplateId;
  includeWrongItems: boolean;
  wrongItemsScope?: 'unresolved' | 'all';
  includeFlagged: boolean;
  flagColors?: FlagColor[];
  includeCollections: boolean;
  collectionIds?: string[];
  includeWeakConcepts: boolean;
  weakMaxLevel?: 1 | 2 | 3;
  includePersonalNotes: boolean;
  includeMemories: boolean;
  includeAiThreads: boolean;
  threadIds?: string[];
  /** Optional fine-grained Lightroom composable filter applied strictly to concepts, wrong items & notes */
  customFilter?: ConceptFilterState;
  /** Optional module IDs scope filter */
  moduleIds?: string[];
  fsrsCards?: StoredFsrsCard[];
  maxConcepts?: number;
  drillQuestionCount?: number;
  conceptProgress: Record<string, ConceptProgressRecord>;
  collections: ConceptCollectionRecord[];
  wrongItems: WrongItemRecord[];
  examAttempts: ExamAttemptRecord[];
  memories?: AiMemoryRecord[];
  threads?: AiThreadRecord[];
  apiKeysToRedact?: string[];
}

export interface AiStudyPackStats {
  conceptCount: number;
  wrongItemCount: number;
  memoryCount: number;
  threadCount: number;
  charCount: number;
  estimatedTokens: number;
}

export const AI_PACK_TEMPLATE_META: Record<
  AiPackTemplateId,
  { id: AiPackTemplateId; label: string; description: string }
> = {
  drill_from_errors: {
    id: 'drill_from_errors',
    label: '错题变式补题包',
    description: '附带定向命题指令，直接贴给 ChatGPT / DeepSeek / Claude / Gemini 生成同源变式题。',
  },
  weakness_diagnosis: {
    id: 'weakness_diagnosis',
    label: '薄弱点诊断与复习计划',
    description: '综合 1–5 熟练度、标旗、错题与个人批注，请求外部 AI 产出最小闭环补强路线。',
  },
  raw_context: {
    id: 'raw_context',
    label: '纯净结构化学习上下文',
    description: '不含固定任务提示，仅导出干净的 Markdown 讲义与学习状态，方便自由提问。',
  },
};

function getProgressForConcept(
  courseId: string,
  conceptId: string,
  map: Record<string, ConceptProgressRecord>,
): ConceptProgressRecord | undefined {
  return map[conceptId] ?? map[`${courseId}:${conceptId}`];
}

function findExamQuestion(
  course: CompiledCourse,
  examId: string,
  questionId: string,
): { exam: CompiledExam; question: CompiledQuestion } | null {
  const exam = course.exams.find((e) => e.id === examId);
  if (!exam) return null;
  const question = exam.questions.find((q) => q.id === questionId);
  if (!question) return null;
  return { exam, question };
}

function findLatestUserResponse(
  examId: string,
  questionId: string,
  attempts: readonly ExamAttemptRecord[],
): QuestionResponse | null {
  const matched = attempts
    .filter((a) => a.examId === examId && a.responses?.[questionId])
    .sort((a, b) => (b.finishedAt || b.startedAt).localeCompare(a.finishedAt || a.startedAt));
  return matched[0]?.responses[questionId] ?? null;
}

function formatResponseForMarkdown(resp: QuestionResponse | null): string {
  if (!resp) return '（无历史提交记录）';
  const parts: string[] = [];
  if (resp.selectedKeys && resp.selectedKeys.length > 0) {
    parts.push(`所选选项：${resp.selectedKeys.join(', ')}`);
  }
  if (resp.fillText && resp.fillText.trim()) {
    parts.push(`填写内容：${resp.fillText.trim()}`);
  }
  if (resp.blankValues && Object.keys(resp.blankValues).length > 0) {
    parts.push(
      `各空作答：${Object.entries(resp.blankValues)
        .map(([k, v]) => `${k}=${v}`)
        .join('；')}`,
    );
  }
  if (resp.draftText && resp.draftText.trim()) {
    parts.push(`主观题草稿：${resp.draftText.trim().slice(0, 260)}`);
  }
  if (resp.confidence) {
    parts.push(`作答信心：${resp.confidence}`);
  }
  if (typeof resp.earnedMarks === 'number') {
    parts.push(`得分：${resp.earnedMarks}`);
  }
  if (typeof resp.isCorrect === 'boolean') {
    parts.push(resp.isCorrect ? '结果：正确' : '结果：错误');
  }
  return parts.length > 0 ? parts.join(' | ') : '（已作答，无文本详情）';
}

interface CollectedExportData {
  wrongEntries: Array<{
    record: WrongItemRecord;
    exam: CompiledExam;
    question: CompiledQuestion;
    latestResponse: QuestionResponse | null;
  }>;
  concepts: Array<{
    conceptId: string;
    reasons: string[];
    collectionNames: string[];
  }>;
  memories: AiMemoryRecord[];
  threads: AiThreadRecord[];
}

function collectStudyPackData(options: AiStudyPackOptions): CollectedExportData {
  const { course, conceptProgress, collections, wrongItems, examAttempts } = options;
  const courseId = course.meta.id;
  const maxConcepts = Math.max(1, options.maxConcepts ?? 30);

  // Build collection membership map
  const colNamesByConcept = new Map<string, string[]>();
  const colIdsByConcept = new Map<string, string[]>();
  const courseCollections = collections.filter((c) => c.courseId === courseId);
  for (const col of courseCollections) {
    for (const cid of col.conceptIds) {
      const nameList = colNamesByConcept.get(cid);
      if (nameList) nameList.push(col.name);
      else colNamesByConcept.set(cid, [col.name]);

      const idList = colIdsByConcept.get(cid);
      if (idList) idList.push(col.id);
      else colIdsByConcept.set(cid, [col.id]);
    }
  }

  // Canonical concept ID order
  const orderedIds: string[] = [];
  const seenOrdered = new Set<string>();
  for (const mod of course.modules) {
    for (const cid of mod.conceptIds) {
      if (!seenOrdered.has(cid) && course.concepts[cid]) {
        seenOrdered.add(cid);
        orderedIds.push(cid);
      }
    }
  }
  for (const cid of Object.keys(course.concepts)) {
    if (!seenOrdered.has(cid)) {
      seenOrdered.add(cid);
      orderedIds.push(cid);
    }
  }

  // Optional strict Lightroom customFilter + moduleIds scope
  const moduleScopeSet =
    options.moduleIds && options.moduleIds.length > 0 ? new Set(options.moduleIds) : null;
  const activeCustomFilter =
    options.customFilter && isFilterActive(options.customFilter) ? options.customFilter : null;
  const hasStrictScope = Boolean(moduleScopeSet || activeCustomFilter);

  let strictMatchedConcepts: Set<string> | null = null;
  if (hasStrictScope) {
    const unresolvedWrongConceptSet = new Set<string>();
    for (const w of wrongItems) {
      if (w.courseId !== courseId || w.resolved) continue;
      for (const cid of w.conceptIds) unresolvedWrongConceptSet.add(cid);
    }
    const nowMs = Date.now();
    const dueFsrsConceptSet = new Set<string>();
    for (const card of options.fsrsCards ?? []) {
      if (card.courseId === courseId && card.conceptId && card.dueAt <= nowMs) {
        dueFsrsConceptSet.add(card.conceptId);
      }
    }

    const importanceMap = getCourseConceptImportanceMap(course);
    const filterEnv: ConceptFilterEnv = {
      getStatus: (cid) =>
        normalizeMasteryStatus(getProgressForConcept(courseId, cid, conceptProgress)?.status),
      getFlag: (cid) => {
        const p = getProgressForConcept(courseId, cid, conceptProgress);
        return p ? normalizeFlagColor(p.flagColor, p.flagged) : null;
      },
      getPriority: (cid): Priority | undefined => course.concepts[cid]?.concept.priority,
      getImportanceTier: (cid) => importanceMap.get(cid)?.tier,
      getImportanceScore: (cid) => importanceMap.get(cid)?.score,
      getNote: (cid) => {
        const p = getProgressForConcept(courseId, cid, conceptProgress);
        const note = p?.note?.trim() ?? '';
        const anns = p?.annotations ?? [];
        if (anns.length === 0) return note;
        const annText = anns
          .map((a) => [a.quote, a.question, a.answerExcerpt].filter(Boolean).join(' '))
          .join('\n')
          .trim();
        return note ? `${note}\n${annText}` : annText;
      },
      getCollectionIds: (cid) => colIdsByConcept.get(cid) ?? [],
      hasUnresolvedWrong: (cid) => unresolvedWrongConceptSet.has(cid),
      isFsrsDue: (cid) => dueFsrsConceptSet.has(cid),
      getSearchText: (cid) => {
        const rec = course.concepts[cid];
        const p = getProgressForConcept(courseId, cid, conceptProgress);
        const note = p?.note ?? '';
        const annText = (p?.annotations ?? [])
          .map((a) => [a.quote, a.question, a.answerExcerpt].filter(Boolean).join(' '))
          .join(' ');
        if (!rec) return `${cid} ${note} ${annText}`.toLowerCase();
        const c = rec.concept;
        return `${c.id} ${c.titleZh} ${c.titleEn} ${c.plainTextZh.slice(0, 240)} ${c.plainTextEn.slice(0, 240)} ${note} ${annText}`.toLowerCase();
      },
    };

    strictMatchedConcepts = new Set<string>();
    for (const cid of orderedIds) {
      const rec = course.concepts[cid];
      if (!rec) continue;
      if (moduleScopeSet && !moduleScopeSet.has(rec.concept.moduleId)) continue;
      if (activeCustomFilter && !evaluateConceptFilter(cid, activeCustomFilter, filterEnv)) {
        continue;
      }
      strictMatchedConcepts.add(cid);
    }
  }

  // 1. Collect wrong items (strictly restricted to strictMatchedConcepts when enabled)
  const wrongEntries: CollectedExportData['wrongEntries'] = [];
  const wrongLinkedConcepts = new Set<string>();
  if (options.includeWrongItems) {
    const scope = options.wrongItemsScope ?? 'unresolved';
    const filteredWrong = wrongItems
      .filter((w) => {
        if (w.courseId !== courseId) return false;
        if (scope !== 'all' && w.resolved) return false;
        if (strictMatchedConcepts) {
          return w.conceptIds.some((cid) => strictMatchedConcepts!.has(cid));
        }
        return true;
      })
      .sort((a, b) => b.lastTriggeredAt.localeCompare(a.lastTriggeredAt));

    for (const rec of filteredWrong) {
      const found = findExamQuestion(course, rec.examId, rec.questionId);
      if (!found) continue;
      if (
        strictMatchedConcepts &&
        !found.question.conceptIds.some((cid) => strictMatchedConcepts!.has(cid))
      ) {
        continue;
      }
      wrongEntries.push({
        record: rec,
        exam: found.exam,
        question: found.question,
        latestResponse: findLatestUserResponse(rec.examId, rec.questionId, examAttempts),
      });
      for (const cid of found.question.conceptIds) {
        if (course.concepts[cid] && (!strictMatchedConcepts || strictMatchedConcepts.has(cid))) {
          wrongLinkedConcepts.add(cid);
        }
      }
    }
  }

  // 2. Collect concepts in canonical module order
  const allowedFlagColors =
    options.flagColors && options.flagColors.length > 0 ? new Set(options.flagColors) : null;
  const allowedCollectionIds =
    options.collectionIds && options.collectionIds.length > 0
      ? new Set(options.collectionIds)
      : null;
  const weakMaxLevel = options.weakMaxLevel ?? 3;

  const concepts: CollectedExportData['concepts'] = [];
  for (const cid of orderedIds) {
    if (concepts.length >= maxConcepts) break;
    if (strictMatchedConcepts && !strictMatchedConcepts.has(cid)) continue;

    const progress = getProgressForConcept(courseId, cid, conceptProgress);
    const status = normalizeMasteryStatus(progress?.status);
    const score = masteryToScore(status);
    const flagColor = normalizeFlagColor(progress?.flagColor, progress?.flagged);
    const reasons: string[] = [];

    if (wrongLinkedConcepts.has(cid)) {
      reasons.push('错题关联考点');
    }
    if (options.includeFlagged && flagColor) {
      if (!allowedFlagColors || allowedFlagColors.has(flagColor)) {
        reasons.push(FLAG_META[flagColor].label);
      }
    }
    if (options.includeCollections) {
      const matchingCols = courseCollections.filter(
        (col) =>
          col.conceptIds.includes(cid) &&
          (!allowedCollectionIds || allowedCollectionIds.has(col.id)),
      );
      if (matchingCols.length > 0) {
        reasons.push(`收藏夹: ${matchingCols.map((c) => c.name).join('/')}`);
      }
    }
    if (options.includeWeakConcepts && score >= 1 && score <= weakMaxLevel) {
      reasons.push(`薄弱(${score}/5)`);
    }
    if (strictMatchedConcepts && reasons.length === 0) {
      reasons.push(activeCustomFilter ? '精确筛选命中' : '指定模块范围');
    }

    if (reasons.length > 0) {
      concepts.push({
        conceptId: cid,
        reasons,
        collectionNames: colNamesByConcept.get(cid) ?? [],
      });
    }
  }

  // 3. Collect enabled memories for this course (+ global preference)
  const memories = options.includeMemories
    ? (options.memories ?? []).filter((m) => {
        if (!m.enabled) return false;
        if (m.courseId === GLOBAL_MEMORY_COURSE_ID && m.kind === 'preference') return true;
        if (m.courseId !== courseId) return false;
        if (strictMatchedConcepts) {
          return m.conceptIds.some((cid) => strictMatchedConcepts!.has(cid));
        }
        return true;
      })
    : [];

  // 4. Collect selected AI threads
  let threads: AiThreadRecord[] = [];
  if (options.includeAiThreads && options.threads && options.threads.length > 0) {
    const courseThreads = options.threads.filter((t) => t.courseId === courseId);
    if (options.threadIds && options.threadIds.length > 0) {
      const idSet = new Set(options.threadIds);
      threads = courseThreads.filter((t) => idSet.has(t.id));
    } else {
      threads = courseThreads
        .slice()
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 3);
    }
  }

  return { wrongEntries, concepts, memories, threads };
}

function buildTemplateHeader(
  templateId: AiPackTemplateId,
  courseTitle: string,
  drillQuestionCount: number,
): string {
  if (templateId === 'drill_from_errors') {
    return [
      `# ${courseTitle} — AI 错题变式补题学习包`,
      '',
      '## 给 AI 助教的任务指令',
      `请阅读下方提供的真实错题记录、干扰项辨析、关联课程笔记与个人薄弱点，为我完成以下任务：`,
      `1. **一针见血定位盲区**：归纳我在这些错题中暴露的核心概念误解或边界遗漏（限 3–5 条）。`,
      `2. **生成 ${drillQuestionCount} 道高质量同源变式题**：紧扣本课程英文专业术语与讲义定义，改换题设条件、边界案例或数据，不要照抄原题。`,
      '3. **严格先题后析**：先完整呈现所有变式题（可附简短思考提示），在分隔线之后再统一给出标准答案、核心中文解析以及逐项干扰项辨析。',
      '4. 若需要补充课程笔记之外的扩展内容，请显式标注「笔记外补充」。',
    ].join('\n');
  }

  if (templateId === 'weakness_diagnosis') {
    return [
      `# ${courseTitle} — AI 薄弱点诊断与复习规划包`,
      '',
      '## 给 AI 助教的任务指令',
      '请基于下方我的 1–5 熟练度评分、标旗重点、错题统计、个人批注与学习记忆，为我制定一份高效复习方案：',
      '1. **薄弱链路诊断**：按“先修依赖 -> 高频易错 -> 考试分值权重”排定补强优先级。',
      '2. **概念辨析清单**：针对最容易混淆的概念，生成简洁的对比表与判别口诀。',
      '3. **最小闭环复习日程**：给出可直接执行的分步复习任务与自检问题，保留课程英文专业术语。',
    ].join('\n');
  }

  return [
    `# ${courseTitle} — ScholarKit 结构化学习上下文`,
    '',
    '> 本文档由 ScholarKit 导出，仅包含选定的课程学习数据与个人笔记（已自动隔离并脱敏任何 API 密钥）。',
  ].join('\n');
}

/**
 * Generates a clean, LLM-ready Markdown study pack for external LLMs
 * (ChatGPT / DeepSeek / Claude / Gemini) or in-app AI drill handoff.
 * Defensively redacts any API keys or bearer tokens.
 */
export function buildAiStudyPackMarkdown(options: AiStudyPackOptions): string {
  const { course } = options;
  const courseTitle = course.meta.code
    ? `${course.meta.code} ${course.meta.title.zh} (${course.meta.title.en})`
    : `${course.meta.title.zh} (${course.meta.title.en})`;
  const drillCount = Math.max(1, Math.min(15, options.drillQuestionCount ?? 4));
  const data = collectStudyPackData(options);

  const sections: string[] = [
    buildTemplateHeader(options.templateId, courseTitle, drillCount),
    [
      '## 数据范围摘要',
      `- 课程：${courseTitle}`,
      `- 导出时间：${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
      `- 涵盖内容：错题 ${data.wrongEntries.length} 道 · 知识点 ${data.concepts.length} 项 · 个人记忆 ${data.memories.length} 条 · 对话节选 ${data.threads.length} 段`,
    ].join('\n'),
  ];

  // Wrong Items Section
  if (data.wrongEntries.length > 0) {
    const lines: string[] = ['## 错题样本与解析'];
    for (let i = 0; i < data.wrongEntries.length; i++) {
      const { record, exam, question, latestResponse } = data.wrongEntries[i];
      const stem = htmlToReadableText(question.stemHtml) || question.stemPlain;
      const linkedNames = question.conceptIds
        .map((cid) => {
          const rec = course.concepts[cid];
          return rec ? `${rec.concept.titleZh} (${rec.concept.titleEn})` : cid;
        })
        .join('；');

      lines.push(
        `### ${i + 1}. ${exam.title} · ${question.id.toUpperCase()} (${question.type}, ${question.marks} 分)`,
      );
      lines.push(
        `- 错题统计：累计出错 ${record.wrongCount} 次 · 低信心 ${record.lowConfidenceCount} 次 · 状态：${record.resolved ? '已攻克' : '未攻克'}`,
      );
      lines.push(`- 关联考点：${linkedNames}`);
      lines.push(`- 最近作答：${formatResponseForMarkdown(latestResponse)}`);
      lines.push(`\n**题干**：\n${stem}`);

      if (question.statementsHtml && question.statementsHtml.length > 0) {
        lines.push(
          `\n**陈述项**：\n${question.statementsHtml.map((s) => htmlToReadableText(s)).join('\n')}`,
        );
      }
      if (question.options && question.options.length > 0) {
        lines.push('\n**选项**：');
        for (const opt of question.options) {
          lines.push(`- **${opt.key}.** ${htmlToReadableText(opt.html) || opt.plainText}`);
        }
      }
      if (question.parts && question.parts.length > 0) {
        lines.push('\n**分小问**：');
        for (const part of question.parts) {
          lines.push(`- (${part.label}, ${part.marks}分) ${htmlToReadableText(part.promptHtml)}`);
        }
      }

      if (question.answer && question.answer.length > 0) {
        lines.push(`\n- **标准答案**：${question.answer.join(', ')}`);
      }
      if (question.acceptedAnswers && question.acceptedAnswers.length > 0) {
        lines.push(`- **接受答案**：${question.acceptedAnswers.join(' / ')}`);
      }
      if (question.blanks && question.blanks.length > 0) {
        lines.push(
          `- **填空答案**：${question.blanks.map((b) => `${b.label}=${b.acceptedAnswers[0]}`).join('；')}`,
        );
      }
      const exp = htmlToReadableText(question.explanationHtml);
      if (exp) {
        lines.push(`- **核心解析**：${exp}`);
      }
      if (question.options && question.options.length > 0) {
        const rationales = question.options
          .map((opt) => {
            const rat = htmlToReadableText(opt.rationaleHtml);
            return rat ? `  - ${opt.key}: ${rat}` : '';
          })
          .filter(Boolean);
        if (rationales.length > 0) {
          lines.push('- **干扰项辨析**：\n' + rationales.join('\n'));
        }
      }
      if (question.referenceAnswerEnHtml) {
        lines.push(
          `- **Reference Answer (EN)**：${htmlToReadableText(question.referenceAnswerEnHtml)}`,
        );
      }
      if (question.referenceAnswerZhHtml) {
        lines.push(`- **参考答案 (ZH)**：${htmlToReadableText(question.referenceAnswerZhHtml)}`);
      }
      lines.push('');
    }
    sections.push(lines.join('\n').trim());
  }

  // Concepts Section
  if (data.concepts.length > 0) {
    const lines: string[] = ['## 关联与聚焦知识点笔记'];
    for (const item of data.concepts) {
      const rec = course.concepts[item.conceptId];
      if (!rec) continue;
      const c = rec.concept;
      const prog = getProgressForConcept(course.meta.id, c.id, options.conceptProgress);
      const status = normalizeMasteryStatus(prog?.status);
      const flagColor = normalizeFlagColor(prog?.flagColor, prog?.flagged);

      lines.push(`### ${c.titleZh} (${c.titleEn}) [ID: ${c.id}]`);
      const metaBits = [
        `模块：${rec.moduleTitle.zh}`,
        `重要度：${c.priority}`,
        `掌握度：${MASTERY_STATUS_META[status].compactBadgeLabel}`,
        ...(flagColor ? [`旗标：${FLAG_META[flagColor].label}`] : []),
        ...(item.collectionNames.length > 0 ? [`收藏夹：${item.collectionNames.join('、')}`] : []),
        `入选原因：${item.reasons.join(' / ')}`,
      ];
      lines.push(`- ${metaBits.join(' | ')}`);
      if (c.sourceRef) {
        lines.push(`- 出处：${c.sourceRef}`);
      }
      const enText = htmlToReadableText(c.enHtml) || c.plainTextEn;
      const zhText = htmlToReadableText(c.zhHtml) || c.plainTextZh;
      if (enText) {
        lines.push(`\n**English Note**：\n${enText}`);
      }
      if (zhText) {
        lines.push(`\n**中文笔记**：\n${zhText}`);
      }
      if (options.includePersonalNotes && prog?.note && prog.note.trim()) {
        lines.push(`\n**个人批注**：\n${prog.note.trim()}`);
      }
      if (options.includePersonalNotes && prog?.annotations && prog.annotations.length > 0) {
        lines.push('\n**结构化问答批注**：');
        for (const ann of prog.annotations) {
          const quotePart = ann.quote ? `> 摘录：${ann.quote.trim()}\n  ` : '';
          const questionPart = ann.question ? `**问**：${ann.question.trim()} ｜ ` : '';
          lines.push(`- ${quotePart}${questionPart}**答记**：${ann.answerExcerpt.trim()}`);
        }
      }
      lines.push('');
    }
    sections.push(lines.join('\n').trim());
  }

  // Cross-Exam Objective vs. Subjective Diagnostic Digest (<= 1800 chars, v4.5 T4)
  if (options.examAttempts.length > 0) {
    const objSub = computeObjectiveVsSubjectiveMatrix({
      course: options.course,
      attempts: options.examAttempts,
    });
    if (objSub.unlocked && objSub.summaryMarkdown.trim()) {
      sections.push(objSub.summaryMarkdown.trim());
    }
  }

  // Personal Memories Section
  if (data.memories.length > 0) {
    const lines: string[] = ['## 个人学习记忆'];
    for (const mem of data.memories) {
      const kindLabel = AI_MEMORY_KIND_LABELS[mem.kind] ?? mem.kind;
      const pinTag = mem.pinned ? ' [置顶]' : '';
      const scopeTag = mem.courseId === GLOBAL_MEMORY_COURSE_ID ? ' [全局]' : '';
      lines.push(`- **${mem.title}** (${kindLabel}${pinTag}${scopeTag})：${mem.content}`);
    }
    sections.push(lines.join('\n'));
  }

  // AI Threads Section
  if (data.threads.length > 0) {
    const lines: string[] = ['## 历史 AI 对话节选'];
    for (const thread of data.threads) {
      lines.push(`### 对话：${thread.title}`);
      const validMessages = thread.messages
        .filter((m) => !m.error && m.content.trim().length > 0)
        .slice(-10);
      for (const msg of validMessages) {
        const speaker = msg.role === 'user' ? '我' : 'AI 助教';
        lines.push(`- **${speaker}**：${msg.content.trim()}`);
      }
      lines.push('');
    }
    sections.push(lines.join('\n').trim());
  }

  const rawMarkdown = sections.join('\n\n---\n\n').trim() + '\n';
  return redactSecrets(rawMarkdown, options.apiKeysToRedact);
}

/**
 * Rough bilingual token estimator:
 * - CJK characters ≈ 1.5 chars/token (≈ 0.67 token/char)
 * - Latin / ASCII / symbols ≈ 4 chars/token (≈ 0.25 token/char)
 */
export function estimateTokenCount(text: string): number {
  if (!text) return 0;
  let cjkChars = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjkChars++;
    }
  }
  const otherChars = text.length - cjkChars;
  return Math.ceil(cjkChars / 1.5 + otherChars / 4);
}

export function estimateAiStudyPackStats(options: AiStudyPackOptions): AiStudyPackStats {
  const data = collectStudyPackData(options);
  const markdown = buildAiStudyPackMarkdown(options);
  return {
    conceptCount: data.concepts.length,
    wrongItemCount: data.wrongEntries.length,
    memoryCount: data.memories.length,
    threadCount: data.threads.length,
    charCount: markdown.length,
    estimatedTokens: estimateTokenCount(markdown),
  };
}

export function downloadMarkdownFile(filename: string, content: string): void {
  const safeName = filename.endsWith('.md') ? filename : `${filename}.md`;
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

import type {
  CompiledConceptBlock,
  CompiledCourse,
  CompiledExam,
  CompiledQuestion,
  GlossaryEntry,
} from '@schema/index';
import type { ExamAttemptRecord, ExamDraftRecord } from './db';
import type { BilingualSearchEngine } from './search';
import type { AiContextSeed } from './study-context';

export interface CitedConcept {
  conceptId: string;
  titleZh: string;
  titleEn: string;
  moduleId: string;
}

export interface AiRagBuildInput {
  course: CompiledCourse;
  searchEngine: BilingualSearchEngine;
  userQuery: string;
  seed: AiContextSeed | null;
  enableNoteRag: boolean;
  getConceptNote?: (conceptId: string) => string;
  getExamDraft?: (examId: string) => ExamDraftRecord | null;
  examAttempts?: ExamAttemptRecord[];
  systemAddon?: string;
}

export interface AiRagResult {
  systemPrompt: string;
  contextMessage: string;
  citedConcepts: CitedConcept[];
}

const MAX_RAG_CONTEXT_CHARS = 7500;
const MAX_RAG_CONCEPTS = 4;
const MAX_RAG_GLOSSARY = 4;

/**
 * Converts compiled ScholarKit HTML into clean LLM-friendly plain text + exact KaTeX LaTeX.
 * Strips duplicate visual + MathML KaTeX spans by extracting `<annotation encoding="application/x-tex">`.
 */
export function htmlToReadableText(html: string): string {
  if (!html || !html.trim()) return '';

  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const root = doc.body;

      // 1. Replace display KaTeX blocks first to preserve $$...$$
      root.querySelectorAll('.katex-display').forEach((node) => {
        const ann = node.querySelector('annotation[encoding="application/x-tex"]');
        const tex = ann?.textContent?.trim();
        const replacement = doc.createTextNode(tex ? `\n$$${tex}$$\n` : ` ${node.textContent ?? ''} `);
        node.replaceWith(replacement);
      });

      // 2. Replace inline KaTeX spans to preserve $...$ without visual/MathML duplication
      root.querySelectorAll('.katex').forEach((node) => {
        const ann = node.querySelector('annotation[encoding="application/x-tex"]');
        const tex = ann?.textContent?.trim();
        const replacement = doc.createTextNode(tex ? `$${tex}$` : node.textContent ?? '');
        node.replaceWith(replacement);
      });

      // Remove any stray hidden KaTeX layers or inline UI copy buttons
      root.querySelectorAll('.katex-mathml, .sk-code-copy-btn, svg, script, style').forEach((el) => {
        el.remove();
      });

      // 3. Preserve code blocks & inline code cleanly
      root.querySelectorAll('pre').forEach((pre) => {
        const codeText = (pre.textContent ?? '').trim();
        pre.replaceWith(doc.createTextNode(`\n\`\`\`\n${codeText}\n\`\`\`\n`));
      });
      root.querySelectorAll('code').forEach((code) => {
        const txt = (code.textContent ?? '').trim();
        code.replaceWith(doc.createTextNode(txt ? `\`${txt}\`` : ''));
      });

      // 4. Preserve structural line breaks for lists, tables, paragraphs, and breaks
      root.querySelectorAll('br').forEach((br) => br.replaceWith(doc.createTextNode('\n')));
      root.querySelectorAll('li').forEach((li) => {
        li.insertBefore(doc.createTextNode('\n- '), li.firstChild);
      });
      root.querySelectorAll('tr').forEach((tr) => {
        const cells = Array.from(tr.querySelectorAll('th, td')).map((c) =>
          (c.textContent ?? '').replace(/\s+/g, ' ').trim(),
        );
        tr.replaceWith(doc.createTextNode(`\n| ${cells.join(' | ')} |`));
      });
      root.querySelectorAll('p, div, h1, h2, h3, h4, blockquote, hr').forEach((blk) => {
        blk.appendChild(doc.createTextNode('\n'));
      });

      return normalizeWhitespace(root.textContent ?? '');
    } catch {
      // Fallback below
    }
  }

  return normalizeWhitespace(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  );
}

function normalizeWhitespace(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function clipText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(0, maxChars - 16)).trimEnd()}\n…（已截断）`;
}

function formatConceptDetail(
  concept: CompiledConceptBlock,
  moduleTitleZh: string,
  options: {
    personalNote?: string;
    prereqSummaries?: string[];
    maxBodyChars?: number;
  } = {},
): string {
  const maxBody = options.maxBodyChars ?? 1600;
  const lines: string[] = [
    `### 知识点：${concept.titleZh} (${concept.titleEn}) [ID: ${concept.id}]`,
    `- 所属章节：${moduleTitleZh} | 重要度：${concept.priority}`,
  ];
  if (concept.sourceRef) {
    lines.push(`- 教材/讲义出处：${concept.sourceRef}`);
  }
  if (concept.reason) {
    lines.push(`- 考点提示：${concept.reason}`);
  }
  if (options.prereqSummaries && options.prereqSummaries.length > 0) {
    lines.push(`- 先修知识：${options.prereqSummaries.join('；')}`);
  }

  const enText = htmlToReadableText(concept.enHtml) || concept.plainTextEn;
  const zhText = htmlToReadableText(concept.zhHtml) || concept.plainTextZh;
  const halfBudget = Math.floor(maxBody / 2);

  if (enText) {
    lines.push(`**English Note**:\n${clipText(enText, halfBudget)}`);
  }
  if (zhText) {
    lines.push(`**中文笔记**:\n${clipText(zhText, halfBudget)}`);
  }
  if (options.personalNote && options.personalNote.trim()) {
    lines.push(`**用户个人批注**:\n${clipText(options.personalNote.trim(), 400)}`);
  }
  return lines.join('\n');
}

function findQuestionAndExam(
  course: CompiledCourse,
  examId?: string,
  questionId?: string,
): { exam: CompiledExam; question: CompiledQuestion } | null {
  if (!questionId) return null;
  if (examId) {
    const exactExam = course.exams.find((e) => e.id === examId);
    const exactQ = exactExam?.questions.find((q) => q.id === questionId);
    if (exactExam && exactQ) return { exam: exactExam, question: exactQ };
  }
  for (const exam of course.exams) {
    const q = exam.questions.find((item) => item.id === questionId);
    if (q) return { exam, question: q };
  }
  return null;
}

function userExplicitlyRequestsAnswer(query: string): boolean {
  return /(答案|解析|为什么|错在哪|选哪个|选什么|正解|解答|解释一下这道题|讲解|explain|answer|solution|why)/i.test(
    query,
  );
}

function isQuestionSubmittedByUser(
  examId: string,
  questionId: string,
  getExamDraft?: (examId: string) => ExamDraftRecord | null,
  examAttempts?: ExamAttemptRecord[],
): boolean {
  const draft = getExamDraft?.(examId);
  if (draft?.responses?.[questionId]?.submitted) return true;
  if (examAttempts) {
    for (const attempt of examAttempts) {
      if (attempt.examId === examId && attempt.responses?.[questionId]?.submitted) {
        return true;
      }
    }
  }
  return false;
}

function formatQuestionDetail(
  exam: CompiledExam,
  question: CompiledQuestion,
  revealSolution: boolean,
): string {
  const lines: string[] = [
    `### 当前练习题：${exam.title} · ${question.id.toUpperCase()} (${question.type}, ${question.marks} 分)`,
  ];
  if (question.sourceRef) {
    lines.push(`- 题目出处：${question.sourceRef}`);
  }
  const stem = htmlToReadableText(question.stemHtml) || question.stemPlain;
  lines.push(`**题干**:\n${clipText(stem, 900)}`);

  if (question.statementsHtml && question.statementsHtml.length > 0) {
    lines.push(
      `**陈述项**:\n${question.statementsHtml.map((s) => htmlToReadableText(s)).join('\n')}`,
    );
  }

  if (question.options && question.options.length > 0) {
    lines.push('**选项**:');
    for (const opt of question.options) {
      const optText = htmlToReadableText(opt.html) || opt.plainText;
      lines.push(`- ${opt.key}. ${optText}`);
    }
  }

  if (question.parts && question.parts.length > 0) {
    lines.push('**分小问**:');
    for (const part of question.parts) {
      lines.push(`- (${part.label}, ${part.marks}分) ${htmlToReadableText(part.promptHtml)}`);
    }
  }

  if (revealSolution) {
    lines.push('\n【参考答案与解析（供核对与讲解）】');
    if (question.answer && question.answer.length > 0) {
      lines.push(`- 标准答案：${question.answer.join(', ')}`);
    }
    if (question.acceptedAnswers && question.acceptedAnswers.length > 0) {
      lines.push(`- 接受答案：${question.acceptedAnswers.join(' / ')}`);
    }
    if (question.blanks && question.blanks.length > 0) {
      lines.push(
        `- 填空标准答案：${question.blanks.map((b) => `${b.label}=${b.acceptedAnswers[0]}`).join('；')}`,
      );
    }
    if (question.options && question.options.length > 0) {
      lines.push('- 逐项干扰项辨析：');
      for (const opt of question.options) {
        const rat = htmlToReadableText(opt.rationaleHtml);
        if (rat) lines.push(`  - ${opt.key}: ${clipText(rat, 220)}`);
      }
    }
    if (question.referenceAnswerEnHtml) {
      lines.push(`- Reference Answer (EN): ${clipText(htmlToReadableText(question.referenceAnswerEnHtml), 450)}`);
    }
    if (question.referenceAnswerZhHtml) {
      lines.push(`- 参考答案 (ZH): ${clipText(htmlToReadableText(question.referenceAnswerZhHtml), 450)}`);
    }
    const exp = htmlToReadableText(question.explanationHtml);
    if (exp) {
      lines.push(`- 核心中文解析：${clipText(exp, 600)}`);
    }
  } else {
    lines.push(
      '\n【辅导策略】学生当前尚未提交本题。请以苏格拉底式启发为主，优先指出解题切入点、相关定义和边界条件，避免直接剧透最终选项字母（除非学生明确要求直接看答案与解析）。',
    );
    if (question.hints.length > 0) {
      lines.push(`- 可参考提示：${question.hints[0]}`);
    }
  }

  return lines.join('\n');
}

function buildSystemPrompt(course: CompiledCourse, systemAddon?: string): string {
  const courseTitle = course.meta.code
    ? `${course.meta.code} ${course.meta.title.zh} (${course.meta.title.en})`
    : `${course.meta.title.zh} (${course.meta.title.en})`;

  const lines = [
    `你是 ScholarKit 课程「${courseTitle}」的专属 AI 助教。`,
    '请严格遵循以下教学与格式规范：',
    '1. 语言风格：默认使用直观、清晰、结构化的简体中文讲解，同时精准保留课程英文专业术语（如首次提及或核心定义处采用「中文术语（English Term）」格式）。',
    '2. 紧扣课程笔记：优先依据下方提供的课程讲义、知识点原文、教材勘误与题库材料作答，确保定义、符号和边界条件与本课程一致。',
    '3. 诚实标注边界：若需要补充课程笔记之外的背景知识、额外类比、扩展定理或工程细节，必须显式标出「笔记外补充」，切勿将笔记外内容伪装成讲义原文。',
    '4. 数学公式规范：所有数学表达式必须使用标准 LaTeX 语法，行内公式用 `$...$`，独立公式块用 `$$...$$`；不要输出原始 HTML 标签。',
    '5. 教学导向：善于拆解直觉、对比易混概念、指出考试常见陷阱；若学生正在做题且未交卷，除非明确要求解析，否则先给思路提示再引导其得出结论。',
  ];

  if (systemAddon && systemAddon.trim()) {
    lines.push(`\n用户自定义附加指令：\n${systemAddon.trim()}`);
  }

  return lines.join('\n');
}

export function buildAiRagContext(input: AiRagBuildInput): AiRagResult {
  const {
    course,
    searchEngine,
    userQuery,
    seed,
    enableNoteRag,
    getConceptNote,
    getExamDraft,
    examAttempts,
    systemAddon,
  } = input;

  const systemPrompt = buildSystemPrompt(course, systemAddon);
  const citedConcepts: CitedConcept[] = [];
  const includedConceptIds = new Set<string>();
  const sections: string[] = [];

  const registerCitation = (concept: CompiledConceptBlock) => {
    if (includedConceptIds.has(concept.id)) return;
    includedConceptIds.add(concept.id);
    citedConcepts.push({
      conceptId: concept.id,
      titleZh: concept.titleZh,
      titleEn: concept.titleEn,
      moduleId: concept.moduleId,
    });
  };

  // 1. Verbatim selected text
  if (seed?.selectedText && seed.selectedText.trim()) {
    sections.push(`【用户划选原文】\n> ${clipText(seed.selectedText.trim(), 900)}`);
  }

  // 2. Focused Concept
  const focusedConceptRec = seed?.conceptId ? course.concepts[seed.conceptId] : undefined;
  if (focusedConceptRec) {
    const c = focusedConceptRec.concept;
    registerCitation(c);
    const prereqSummaries = c.prereqs
      .map((pid) => {
        const pRec = course.concepts[pid];
        if (!pRec) return null;
        const brief = clipText(pRec.concept.plainTextZh || pRec.concept.plainTextEn, 110);
        return `${pRec.concept.titleZh} (${pRec.concept.titleEn}): ${brief}`;
      })
      .filter((s): s is string => Boolean(s));

    sections.push(
      formatConceptDetail(c, focusedConceptRec.moduleTitle.zh, {
        personalNote: getConceptNote?.(c.id),
        prereqSummaries,
        maxBodyChars: 2000,
      }),
    );
  }

  // 3. Focused Exam Question
  const questionMatch = findQuestionAndExam(course, seed?.examId, seed?.questionId);
  if (questionMatch) {
    const { exam, question } = questionMatch;
    const submitted = isQuestionSubmittedByUser(exam.id, question.id, getExamDraft, examAttempts);
    const reveal = submitted || userExplicitlyRequestsAnswer(userQuery);
    sections.push(formatQuestionDetail(exam, question, reveal));

    // Include linked concepts from this question (deduplicated)
    for (const cid of question.conceptIds) {
      if (includedConceptIds.has(cid)) continue;
      const rec = course.concepts[cid];
      if (!rec) continue;
      registerCitation(rec.concept);
      sections.push(
        formatConceptDetail(rec.concept, rec.moduleTitle.zh, {
          personalNote: getConceptNote?.(rec.concept.id),
          maxBodyChars: 1100,
        }),
      );
    }
  }

  // 4. Zero-Backend Course-Notes RAG via BilingualSearchEngine
  if (enableNoteRag) {
    const queryPieces = [
      userQuery.trim(),
      seed?.selectedText?.trim().slice(0, 140) ?? '',
      focusedConceptRec ? `${focusedConceptRec.concept.titleEn} ${focusedConceptRec.concept.titleZh}` : '',
      questionMatch ? questionMatch.question.stemPlain.slice(0, 140) : '',
    ].filter(Boolean);

    const combinedQuery = queryPieces.join(' ').slice(0, 260).trim();

    if (combinedQuery) {
      const hits = searchEngine.search(combinedQuery, 10, course.meta.id);
      const ragConcepts: CompiledConceptBlock[] = [];
      const ragTerms: GlossaryEntry[] = [];
      const seenTermIds = new Set<string>();

      for (const hit of hits) {
        if (hit.courseId !== course.meta.id) continue;
        if (hit.kind === 'concept') {
          if (includedConceptIds.has(hit.targetId)) continue;
          const rec = course.concepts[hit.targetId];
          if (!rec) continue;
          if (ragConcepts.length < MAX_RAG_CONCEPTS) {
            ragConcepts.push(rec.concept);
            registerCitation(rec.concept);
          }
        } else if (hit.kind === 'term') {
          if (seenTermIds.has(hit.targetId) || ragTerms.length >= MAX_RAG_GLOSSARY) continue;
          const entry = course.glossary[hit.targetId];
          if (entry) {
            seenTermIds.add(hit.targetId);
            ragTerms.push(entry);
            if (
              entry.conceptId &&
              !includedConceptIds.has(entry.conceptId) &&
              ragConcepts.length < MAX_RAG_CONCEPTS &&
              course.concepts[entry.conceptId]
            ) {
              const linked = course.concepts[entry.conceptId].concept;
              ragConcepts.push(linked);
              registerCitation(linked);
            }
          }
        }
      }

      // Fallback: if MiniSearch returned nothing for a broad/Chinese-only query, try top concepts by simple substring match on titles
      if (ragConcepts.length === 0 && citedConcepts.length === 0) {
        const lowerQ = userQuery.toLowerCase();
        for (const rec of Object.values(course.concepts)) {
          const c = rec.concept;
          if (
            lowerQ.includes(c.titleZh.toLowerCase()) ||
            lowerQ.includes(c.titleEn.toLowerCase())
          ) {
            ragConcepts.push(c);
            registerCitation(c);
            if (ragConcepts.length >= MAX_RAG_CONCEPTS) break;
          }
        }
      }

      if (ragConcepts.length > 0) {
        const ragBlocks = ragConcepts.map((c) => {
          const modTitle = course.concepts[c.id]?.moduleTitle.zh ?? c.moduleId;
          return formatConceptDetail(c, modTitle, {
            personalNote: getConceptNote?.(c.id),
            maxBodyChars: 950,
          });
        });
        sections.push(`【检索到的相关课程笔记】\n${ragBlocks.join('\n\n')}`);
      }

      if (ragTerms.length > 0) {
        const termLines = ragTerms.map(
          (t) => `- **${t.en}**（${t.zh}）：${t.shortDefZh} / ${t.shortDefEn}`,
        );
        sections.push(`【相关术语表】\n${termLines.join('\n')}`);
      }
    }
  }

  // Enforce clean ~7,500-char context budget
  let contextMessage = '';
  for (const section of sections) {
    const candidate = contextMessage ? `${contextMessage}\n\n---\n\n${section}` : section;
    if (candidate.length <= MAX_RAG_CONTEXT_CHARS) {
      contextMessage = candidate;
    } else {
      const remaining = MAX_RAG_CONTEXT_CHARS - contextMessage.length - 10;
      if (remaining > 220) {
        const trimmed = clipText(section, remaining);
        contextMessage = contextMessage ? `${contextMessage}\n\n---\n\n${trimmed}` : trimmed;
      }
      break;
    }
  }

  return {
    systemPrompt,
    contextMessage,
    citedConcepts,
  };
}

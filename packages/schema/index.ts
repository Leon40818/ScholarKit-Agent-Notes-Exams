import { z } from 'zod';

export const BilingualTextSchema = z.object({
  en: z.string().min(1),
  zh: z.string().min(1),
});

export const LanguageModeSchema = z.enum(['en', 'en_zh', 'split', 'zh']);
export type LanguageMode = z.infer<typeof LanguageModeSchema>;

export const ReadingModeSchema = z.enum(['study', 'cram', 'cloze']);
export type ReadingMode = z.infer<typeof ReadingModeSchema>;

export const PrioritySchema = z.enum(['core', 'important', 'background']);
export type Priority = z.infer<typeof PrioritySchema>;

export const ImportanceTierSchema = z.enum(['S', 'A', 'B', 'C', 'D']);
export type ImportanceTier = z.infer<typeof ImportanceTierSchema>;

export function importanceScoreToTier(score: number): ImportanceTier {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  if (clamped >= 85) return 'S';
  if (clamped >= 70) return 'A';
  if (clamped >= 55) return 'B';
  if (clamped >= 40) return 'C';
  return 'D';
}

export const MasteryStatusSchema = z.enum([
  'unassessed',
  'level_1',
  'level_2',
  'level_3',
  'level_4',
  'level_5',
]);
export type MasteryStatus = z.infer<typeof MasteryStatusSchema>;
export type MasteryLevel = 1 | 2 | 3 | 4 | 5;

export const CognitiveLevelSchema = z.enum([
  'recall',
  'understanding',
  'application',
  'analysis',
]);
export type CognitiveLevel = z.infer<typeof CognitiveLevelSchema>;

export const DifficultyScoreSchema = z.number().int().min(1).max(10);
export type DifficultyScore = z.infer<typeof DifficultyScoreSchema>;

export const DifficultyBandSchema = z.enum([
  'easy',
  'lower_medium',
  'medium',
  'upper_medium',
  'hard',
]);
export type DifficultyBand = z.infer<typeof DifficultyBandSchema>;

export function difficultyScoreToBand(score: number): DifficultyBand {
  if (score <= 2) return 'easy';
  if (score <= 4) return 'lower_medium';
  if (score <= 6) return 'medium';
  if (score <= 8) return 'upper_medium';
  return 'hard';
}

export const OBJECTIVE_ASSESSMENT_TYPES = [
  'concept_definition',
  'boundary_discrimination',
  'clue_evidence',
  'logical_inference',
  'scenario_selection',
  'visual_data_transfer',
  'calculation_trace',
  'exception_violation',
  'misconception_critique',
] as const;

export const SUBJECTIVE_ASSESSMENT_TYPES = [
  'scenario_recall_definition',
  'scenario_calculation',
  'trace_execution',
  'comparative_tradeoff',
  'diagnosis_and_fix',
  'solution_design',
  'proof_and_argument',
] as const;

export const ALL_ASSESSMENT_TYPES = [
  ...OBJECTIVE_ASSESSMENT_TYPES,
  ...SUBJECTIVE_ASSESSMENT_TYPES,
] as const;

export const ObjectiveAssessmentTypeSchema = z.enum(OBJECTIVE_ASSESSMENT_TYPES);
export type ObjectiveAssessmentType = z.infer<typeof ObjectiveAssessmentTypeSchema>;

export const SubjectiveAssessmentTypeSchema = z.enum(SUBJECTIVE_ASSESSMENT_TYPES);
export type SubjectiveAssessmentType = z.infer<typeof SubjectiveAssessmentTypeSchema>;

export const AssessmentTypeSchema = z.enum(ALL_ASSESSMENT_TYPES);
export type AssessmentType = z.infer<typeof AssessmentTypeSchema>;

export const ScenarioRoleSchema = z.enum([
  'none',
  'light_context',
  'substantive_constraint',
  'multi_step_case',
]);
export type ScenarioRole = z.infer<typeof ScenarioRoleSchema>;

export const AuditWaiverSchema = z.object({
  rule: z.string().min(1),
  reason: z.string().min(1),
  targetId: z.string().optional(),
});
export type AuditWaiver = z.infer<typeof AuditWaiverSchema>;

export const CourseSourceSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  file: z.string().optional(),
  url: z.string().optional(),
  description: z.string().optional(),
});
export type CourseSource = z.infer<typeof CourseSourceSchema>;

export const GlossaryEntrySchema = z.object({
  id: z.string().min(1),
  en: z.string().min(1),
  zh: z.string().min(1),
  shortDefEn: z.string().min(1),
  shortDefZh: z.string().min(1),
  conceptId: z.string().optional(),
  moduleId: z.string().optional(),
});
export type GlossaryEntry = z.infer<typeof GlossaryEntrySchema>;

export const KbTypeSchema = z.enum([
  'course',
  'codebase',
  'project_log',
  'adr',
  'research',
]);
export type KbType = z.infer<typeof KbTypeSchema>;

export const LanguagePolicySchema = z.enum(['bilingual', 'en_only', 'zh_only']);
export type LanguagePolicy = z.infer<typeof LanguagePolicySchema>;

export const ConceptRelationTypeSchema = z.enum([
  'prereq',
  'extends',
  'contrasts',
  'supersedes',
  'implements',
  'relates',
]);
export type ConceptRelationType = z.infer<typeof ConceptRelationTypeSchema>;

export interface ConceptRelationEdge {
  targetId: string;
  type: ConceptRelationType;
  note?: string;
}

export const CourseYamlSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  code: z.string().optional(),
  semester: z.string().optional(),
  kbType: KbTypeSchema.optional(),
  languagePolicy: LanguagePolicySchema.optional(),
  examDate: z.string().optional(),
  title: BilingualTextSchema,
  description: BilingualTextSchema,
  defaultLanguageMode: LanguageModeSchema.default('en_zh'),
  sources: z.array(CourseSourceSchema).default([]),
  glossary: z.array(GlossaryEntrySchema).default([]),
});
export type CourseYaml = z.infer<typeof CourseYamlSchema>;

export const ModuleFrontmatterSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  order: z.number().int().positive(),
  week: z.number().int().positive().optional(),
  estimatedMinutes: z.number().int().positive().default(30),
  title: BilingualTextSchema,
  summary: BilingualTextSchema,
  objectives: z.array(z.string().min(1)).default([]),
  prerequisites: z.array(z.string()).default([]),
  sources: z.array(CourseSourceSchema).default([]),
  /** Authoring-only bounded audit waivers (stripped at compile time). */
  waivers: z.array(AuditWaiverSchema).optional(),
});
export type ModuleFrontmatter = z.infer<typeof ModuleFrontmatterSchema>;

export const QuestionTypeSchema = z.enum([
  'single_choice',
  'multi_choice',
  'true_false',
  'roman_combo',
  'fill_blank',
  'code_trace',
  'short_answer',
  'composite',
]);
export type QuestionType = z.infer<typeof QuestionTypeSchema>;

export const QuestionOptionYamlSchema = z.object({
  key: z.string().min(1),
  text: z.string().min(1),
  rationaleZh: z.string().min(1),
});

export const RubricItemSchema = z.object({
  id: z.string().min(1),
  marks: z.number().positive(),
  criterionEn: z.string().min(1),
  criterionZh: z.string().min(1),
});
export type RubricItem = z.infer<typeof RubricItemSchema>;

export const BlankItemSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  marks: z.number().positive(),
  placeholder: z.string().optional(),
  hint: z.string().optional(),
  acceptedAnswers: z.array(z.string().min(1)).min(1),
  caseSensitive: z.boolean().default(false),
});
export type BlankItem = z.infer<typeof BlankItemSchema>;

export const QuestionMediaYamlSchema = z
  .object({
    id: z.string().optional(),
    type: z.enum(['image', 'mermaid', 'code']),
    src: z.string().optional(),
    code: z.string().optional(),
    lang: z.string().optional(),
    alt: z.string().optional(),
    caption: z.string().optional(),
    layout: z.enum(['above', 'side']).default('above'),
  })
  .superRefine((m, ctx) => {
    if (m.type === 'image' && !m.src) {
      ctx.addIssue({ code: 'custom', message: 'Image media item must provide src.' });
    }
    if ((m.type === 'mermaid' || m.type === 'code') && !m.code) {
      ctx.addIssue({ code: 'custom', message: `${m.type} media item must provide code.` });
    }
  });
export type QuestionMediaYaml = z.infer<typeof QuestionMediaYamlSchema>;

export const QuestionPartYamlSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    marks: z.number().positive(),
    kind: z.enum(['short_answer', 'fill_blank', 'calculation', 'code_trace']).default('short_answer'),
    difficultyScore: DifficultyScoreSchema.optional(),
    assessmentType: SubjectiveAssessmentTypeSchema.optional(),
    prompt: z.string().min(1),
    blanks: z.array(BlankItemSchema).optional(),
    acceptedAnswers: z.array(z.string().min(1)).optional(),
    referenceAnswerEn: z.string().optional(),
    referenceAnswerZh: z.string().optional(),
    rubric: z.array(RubricItemSchema).optional(),
  })
  .superRefine((part, ctx) => {
    if (part.kind === 'fill_blank') {
      const hasBlanks = Boolean(part.blanks && part.blanks.length > 0);
      const hasSingle = Boolean(part.acceptedAnswers && part.acceptedAnswers.length > 0);
      if (!hasBlanks && !hasSingle) {
        ctx.addIssue({
          code: 'custom',
          message: `Fill-blank sub-part "${part.id}" must provide blanks or acceptedAnswers.`,
        });
      }
      if (hasBlanks && part.blanks) {
        const bSum = part.blanks.reduce((s, b) => s + b.marks, 0);
        if (Math.abs(bSum - part.marks) > 0.001) {
          ctx.addIssue({
            code: 'custom',
            message: `Sub-part "${part.id}" blanks sum (${bSum}) does not equal part marks (${part.marks}).`,
          });
        }
      }
    } else {
      if (!part.referenceAnswerEn || !part.rubric || part.rubric.length === 0) {
        ctx.addIssue({
          code: 'custom',
          message: `Sub-part "${part.id}" (${part.kind}) must provide referenceAnswerEn and rubric.`,
        });
      } else {
        const rSum = part.rubric.reduce((s, r) => s + r.marks, 0);
        if (Math.abs(rSum - part.marks) > 0.001) {
          ctx.addIssue({
            code: 'custom',
            message: `Sub-part "${part.id}" rubric sum (${rSum}) does not equal part marks (${part.marks}).`,
          });
        }
      }
    }
  });
export type QuestionPartYaml = z.infer<typeof QuestionPartYamlSchema>;

export const QuestionYamlSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    type: QuestionTypeSchema,
    marks: z.number().positive(),
    estimatedSec: z.number().int().positive().default(90),
    cognitiveLevel: CognitiveLevelSchema,
    difficultyScore: DifficultyScoreSchema.optional(),
    assessmentType: AssessmentTypeSchema.optional(),
    /** Authoring-only Layer 3 intent metadata (100% stripped at compile time). */
    scenarioRole: ScenarioRoleSchema.optional(),
    /** Authoring-only Layer 3 distractor design notes (100% stripped at compile time). */
    distractorBasis: z.record(z.string(), z.string()).optional(),
    /** Authoring-only bounded audit waivers (100% stripped at compile time). */
    waivers: z.array(AuditWaiverSchema).optional(),
    conceptIds: z.array(z.string().min(1)).min(1),
    sourceRef: z.string().optional(),
    stem: z.string().min(1),
    media: z.array(QuestionMediaYamlSchema).optional(),
    statements: z.array(z.string().min(1)).optional(),
    options: z.array(QuestionOptionYamlSchema).optional(),
    answer: z.array(z.string().min(1)).optional(),
    acceptedAnswers: z.array(z.string().min(1)).optional(),
    blanks: z.array(BlankItemSchema).optional(),
    parts: z.array(QuestionPartYamlSchema).optional(),
    explanationZh: z.string().min(1),
    referenceAnswerEn: z.string().optional(),
    referenceAnswerZh: z.string().optional(),
    rubric: z.array(RubricItemSchema).optional(),
    hints: z.array(z.string()).default([]),
  })
  .superRefine((q, ctx) => {
    const objectiveTypes: QuestionType[] = [
      'single_choice',
      'multi_choice',
      'true_false',
      'roman_combo',
    ];
    if (objectiveTypes.includes(q.type)) {
      if (!q.options || q.options.length < 2) {
        ctx.addIssue({
          code: 'custom',
          message: `Question ${q.id} (${q.type}) must provide at least 2 options.`,
        });
      }
      if (q.type === 'true_false' && q.options && q.options.length !== 2) {
        ctx.addIssue({
          code: 'custom',
          message: `True/False question ${q.id} must provide exactly 2 options (got ${q.options.length}).`,
        });
      }
      if (q.type === 'roman_combo' && (!q.statements || q.statements.length < 2)) {
        ctx.addIssue({
          code: 'custom',
          message: `Roman-combo question ${q.id} must provide at least 2 statements[].`,
        });
      }
      if (q.options) {
        const seenKeys = new Set<string>();
        for (const opt of q.options) {
          if (seenKeys.has(opt.key)) {
            ctx.addIssue({
              code: 'custom',
              message: `Question ${q.id} has duplicate option key "${opt.key}".`,
            });
          }
          seenKeys.add(opt.key);
        }
      }
      if (!q.answer || q.answer.length === 0) {
        ctx.addIssue({
          code: 'custom',
          message: `Question ${q.id} (${q.type}) must provide answer key(s).`,
        });
      } else {
        if (new Set(q.answer).size !== q.answer.length) {
          ctx.addIssue({
            code: 'custom',
            message: `Question ${q.id} contains duplicate keys in answer[].`,
          });
        }
        if (
          (q.type === 'single_choice' || q.type === 'true_false' || q.type === 'roman_combo') &&
          q.answer.length !== 1
        ) {
          ctx.addIssue({
            code: 'custom',
            message: `Question ${q.id} (${q.type}) must have exactly 1 answer key (got ${q.answer.length}).`,
          });
        }
        if (q.options) {
          const optionKeys = new Set(q.options.map((o) => o.key));
          for (const ans of q.answer) {
            if (!optionKeys.has(ans)) {
              ctx.addIssue({
                code: 'custom',
                message: `Question ${q.id} answer "${ans}" is not in options.`,
              });
            }
          }
        }
      }
      if (
        q.assessmentType &&
        !(OBJECTIVE_ASSESSMENT_TYPES as readonly string[]).includes(q.assessmentType)
      ) {
        ctx.addIssue({
          code: 'custom',
          message: `Objective question ${q.id} uses subjective assessmentType "${q.assessmentType}".`,
        });
      }
    } else if (
      q.type !== 'fill_blank' &&
      q.assessmentType &&
      !(SUBJECTIVE_ASSESSMENT_TYPES as readonly string[]).includes(q.assessmentType)
    ) {
      ctx.addIssue({
        code: 'custom',
        message: `Subjective question ${q.id} (${q.type}) uses objective assessmentType "${q.assessmentType}".`,
      });
    }
    if (q.type === 'fill_blank') {
      const hasBlanks = Boolean(q.blanks && q.blanks.length > 0);
      const hasSingle = Boolean(q.acceptedAnswers && q.acceptedAnswers.length > 0);
      if (!hasBlanks && !hasSingle) {
        ctx.addIssue({
          code: 'custom',
          message: `Fill-blank question ${q.id} must provide acceptedAnswers or blanks.`,
        });
      }
      if (hasBlanks && q.blanks) {
        const blankSum = q.blanks.reduce((s, b) => s + b.marks, 0);
        if (Math.abs(blankSum - q.marks) > 0.001) {
          ctx.addIssue({
            code: 'custom',
            message: `Question ${q.id} blanks sum (${blankSum}) does not equal marks (${q.marks}).`,
          });
        }
      }
    }
    if (q.parts && q.parts.length > 0) {
      const partsSum = q.parts.reduce((s, p) => s + p.marks, 0);
      if (Math.abs(partsSum - q.marks) > 0.001) {
        ctx.addIssue({
          code: 'custom',
          message: `Question ${q.id} parts sum (${partsSum}) does not equal marks (${q.marks}).`,
        });
      }
    } else if (q.type === 'composite') {
      ctx.addIssue({
        code: 'custom',
        message: `Composite big question ${q.id} must provide parts[].`,
      });
    } else if (q.type === 'short_answer' || q.type === 'code_trace') {
      if (!q.referenceAnswerEn || !q.rubric || q.rubric.length === 0) {
        ctx.addIssue({
          code: 'custom',
          message: `Subjective question ${q.id} must provide referenceAnswerEn and rubric (or structured parts[]).`,
        });
      } else {
        const rubricSum = q.rubric.reduce((sum, item) => sum + item.marks, 0);
        if (Math.abs(rubricSum - q.marks) > 0.001) {
          ctx.addIssue({
            code: 'custom',
            message: `Question ${q.id} rubric sum (${rubricSum}) does not equal marks (${q.marks}).`,
          });
        }
      }
    }
  });
export type QuestionYaml = z.infer<typeof QuestionYamlSchema>;

export const ExamYamlSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  courseId: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(1),
  subtitle: z.string().optional(),
  modeDefault: z.enum(['practice', 'exam']).default('practice'),
  timeLimitMinutes: z.number().int().positive(),
  passingPercent: z.number().min(0).max(100).default(70),
  instructions: z.string().optional(),
  /** Authoring-only bounded audit waivers (100% stripped at compile time). */
  waivers: z.array(AuditWaiverSchema).optional(),
  questions: z.array(QuestionYamlSchema).min(1),
});
export type ExamYaml = z.infer<typeof ExamYamlSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Compiled Runtime Types (consumed by React components & portable bundle)
// ─────────────────────────────────────────────────────────────────────────────

export interface ClozeItem {
  id: string;
  answer: string;
  hint?: string;
  lang: 'en' | 'zh' | 'neutral';
  contextSnippet: string;
}

export interface CompiledHeadingBlock {
  type: 'heading';
  level: 2 | 3;
  id: string;
  text: string;
}

export interface CompiledProseBlock {
  type: 'prose';
  id: string;
  html: string;
  plainText: string;
  isEssential?: boolean;
}

export interface CompiledBilingualRow {
  kind: 'list-item' | 'block';
  ordered?: boolean;
  index?: number;
  enHtml: string;
  zhHtml: string;
}

export interface CompiledConceptBlock {
  type: 'concept';
  id: string;
  moduleId: string;
  titleEn: string;
  titleZh: string;
  priority: Priority;
  /** Optional explicit 0–100 importance score authored on `::::concept{importance="..."}`. */
  importance?: number;
  reason?: string;
  prereqs: string[];
  /** Optional typed directed edges (`prereq | extends | contrasts | supersedes | implements | relates`). */
  relations?: ConceptRelationEdge[];
  /** Auto-populated reverse pointers when a newer concept/ADR supersedes this entry. */
  supersededBy?: string[];
  /** Optional ISO date (`YYYY-MM-DD`) for ADR / project_log timeline views. */
  date?: string;
  /** Optional concise memory anchor / mnemonic phrase authored on the concept card. */
  memoryAnchor?: string;
  sourceRef?: string;
  enHtml: string;
  zhHtml: string;
  splitRows?: CompiledBilingualRow[];
  plainTextEn: string;
  plainTextZh: string;
  clozeItems: ClozeItem[];
}

export interface CompiledExampleStep {
  index: number;
  label: string;
  labelZh?: string;
  bodyHtml: string;
  bodyZhHtml?: string;
}

export interface CompiledExampleBlock {
  type: 'example';
  id: string;
  title: string;
  titleEn?: string;
  titleZh?: string;
  kind: 'worked' | 'trace' | 'derivation' | 'case';
  fade: boolean;
  conceptIds: string[];
  introHtml?: string;
  introZhHtml?: string;
  steps: CompiledExampleStep[];
  bodyHtml?: string;
  bodyZhHtml?: string;
}

export interface CompiledCompareRow {
  dimension: string;
  dimensionZh?: string;
  cellsHtml: string[];
  cellsZhHtml?: string[];
  isKeyDiff: boolean;
}

export interface CompiledCompareBlock {
  type: 'compare';
  id: string;
  title: string;
  titleEn?: string;
  titleZh?: string;
  conceptIds: string[];
  headers: string[];
  headersZh?: string[];
  rows: CompiledCompareRow[];
}

export interface CompiledCalloutBlock {
  type: 'callout';
  id: string;
  variant: 'pitfall' | 'intuition' | 'note' | 'proof' | 'condition' | 'adr' | 'postmortem';
  title: string;
  titleEn?: string;
  titleZh?: string;
  status?: string;
  date?: string;
  collapsible: boolean;
  bodyHtml: string;
  bodyZhHtml?: string;
}

export interface CompiledDiagramBlock {
  type: 'diagram';
  id: string;
  caption?: string;
  sourceCode: string;
  svgLight: string;
  svgDark: string;
}

export interface CompiledBilingualBlock {
  type: 'bilingual';
  id: string;
  title?: string;
  enHtml: string;
  zhHtml: string;
  splitRows?: CompiledBilingualRow[];
  plainTextEn?: string;
  plainTextZh?: string;
  clozeItems?: ClozeItem[];
}

export type CompiledBlock =
  | CompiledHeadingBlock
  | CompiledProseBlock
  | CompiledConceptBlock
  | CompiledExampleBlock
  | CompiledCompareBlock
  | CompiledCalloutBlock
  | CompiledDiagramBlock
  | CompiledBilingualBlock;

export interface TocItem {
  id: string;
  level: 2 | 3;
  text: string;
  conceptId?: string;
  priority?: Priority;
}

export interface CompiledModule {
  meta: ModuleFrontmatter;
  courseId: string;
  blocks: CompiledBlock[];
  toc: TocItem[];
  conceptIds: string[];
}

export interface CompiledOption {
  key: string;
  html: string;
  plainText: string;
  rationaleHtml: string;
}

export interface CompiledQuestionMedia {
  id: string;
  type: 'image' | 'mermaid' | 'code';
  layout: 'above' | 'side';
  caption?: string;
  alt?: string;
  dataUri?: string;
  svgLight?: string;
  svgDark?: string;
  codeHtml?: string;
  sourceCode?: string;
}

export interface CompiledQuestionPart {
  id: string;
  label: string;
  marks: number;
  kind: 'short_answer' | 'fill_blank' | 'calculation' | 'code_trace';
  difficultyScore?: DifficultyScore;
  assessmentType?: SubjectiveAssessmentType;
  promptHtml: string;
  blanks?: BlankItem[];
  acceptedAnswers?: string[];
  referenceAnswerEnHtml?: string;
  referenceAnswerZhHtml?: string;
  rubric?: RubricItem[];
}

export interface CompiledQuestion {
  id: string;
  examId: string;
  courseId: string;
  type: QuestionType;
  marks: number;
  estimatedSec: number;
  cognitiveLevel: CognitiveLevel;
  difficultyScore?: DifficultyScore;
  assessmentType?: AssessmentType;
  conceptIds: string[];
  sourceRef?: string;
  stemHtml: string;
  stemPlain: string;
  media?: CompiledQuestionMedia[];
  statementsHtml?: string[];
  options?: CompiledOption[];
  answer?: string[];
  acceptedAnswers?: string[];
  blanks?: BlankItem[];
  parts?: CompiledQuestionPart[];
  explanationHtml: string;
  referenceAnswerEnHtml?: string;
  referenceAnswerZhHtml?: string;
  rubric?: RubricItem[];
  hints: string[];
}

export interface CompiledExam {
  id: string;
  courseId: string;
  title: string;
  subtitle?: string;
  modeDefault: 'practice' | 'exam';
  timeLimitMinutes: number;
  passingPercent: number;
  totalMarks: number;
  instructionsHtml?: string;
  questions: CompiledQuestion[];
}

export interface ConceptContextRecord {
  concept: CompiledConceptBlock;
  moduleTitle: { en: string; zh: string };
  relatedComparisons: CompiledCompareBlock[];
  relatedQuestionIds: string[];
}

export interface SearchDocument {
  id: string;
  kind: 'concept' | 'term' | 'question' | 'module';
  courseId: string;
  targetId: string;
  moduleId?: string;
  examId?: string;
  titleEn: string;
  titleZh: string;
  body: string;
  priority?: Priority;
  tokens: string;
}

export interface CompiledCourse {
  meta: CourseYaml;
  modules: CompiledModule[];
  exams: CompiledExam[];
  concepts: Record<string, ConceptContextRecord>;
  glossary: Record<string, GlossaryEntry>;
  searchDocs: SearchDocument[];
}

export interface StudioBundle {
  version: '1.0';
  generatedAt: string;
  courses: CompiledCourse[];
}

export interface PortableBundle {
  version: '1.0';
  generatedAt: string;
  targetType: 'course' | 'module' | 'exam';
  targetId: string;
  course: CompiledCourse;
}

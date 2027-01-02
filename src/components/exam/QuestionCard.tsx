import React from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Eye,
  EyeOff,
  HelpCircle,
  Image as ImageIcon,
  Lightbulb,
  Network,
  Sparkles,
  Strikethrough,
  Tag,
  XCircle,
} from 'lucide-react';
import type { CompiledQuestion, CompiledQuestionMedia, CompiledQuestionPart } from '@schema/index';
import type { ConfidenceLevel, QuestionResponse } from '@/engine/db';
import { useStudy } from '@/engine/study-context';
import { useCourseQuestionTags } from '@/hooks/use-question-tags';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { getAssessmentTypeLabel, getDifficultyBadgeLabel } from '@/lib/exam-taxonomy';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DOUBT_FLAG_ACTIVE_SURFACE_STYLE,
  DoubtTriangleFlagIcon,
} from '@/components/ui/doubt-triangle-flag-icon';
import { QuestionTagPicker } from '@/components/exam/QuestionTagPicker';
import { DiagramViewport } from '@/components/study/DiagramViewport';
import { ImageViewport } from '@/components/study/ImageViewport';
import { RichHtml } from '@/components/study/RichHtml';
import { hasQuestionAnswer, updatePartRubricSelection } from './grading';
import { cn, isObjectiveType } from '@/lib/utils';

function getTypeLabel(type: CompiledQuestion['type'], locale: UiLocale): string {
  if (locale === 'en') {
    switch (type) {
      case 'single_choice':
        return 'Single Choice';
      case 'multi_choice':
        return 'Multiple Choice';
      case 'true_false':
        return 'True / False';
      case 'roman_combo':
        return 'Combination Choice';
      case 'fill_blank':
        return 'Fill in the Blank';
      case 'code_trace':
        return 'Code Trace · Self-Graded';
      case 'short_answer':
        return 'Short Answer · Self-Graded';
      case 'composite':
        return 'Composite · Multi-Part';
    }
  }
  switch (type) {
    case 'single_choice':
      return '单选题';
    case 'multi_choice':
      return '多选题';
    case 'true_false':
      return '判断题';
    case 'roman_combo':
      return '组合选择题';
    case 'fill_blank':
      return '填空题';
    case 'code_trace':
      return '代码追踪 · 自评';
    case 'short_answer':
      return '简答 / 论述 · 自评';
    case 'composite':
      return '综合大题 · 分小问';
  }
}

function getPartKindLabel(kind: CompiledQuestionPart['kind'], locale: UiLocale): string {
  if (locale === 'en') {
    switch (kind) {
      case 'fill_blank':
        return 'Fill-in · Auto-Graded';
      case 'calculation':
        return 'Calculation · Self-Graded';
      case 'code_trace':
        return 'Code Trace · Self-Graded';
      case 'short_answer':
        return 'Short Answer · Self-Graded';
    }
  }
  switch (kind) {
    case 'fill_blank':
      return '填空 · 自动判分';
    case 'calculation':
      return '计算推导 · 自评';
    case 'code_trace':
      return '代码追踪 · 自评';
    case 'short_answer':
      return '简答论述 · 自评';
  }
}

function getCognitiveLabel(level: CompiledQuestion['cognitiveLevel'], locale: UiLocale): string {
  if (locale === 'en') {
    switch (level) {
      case 'recall':
        return 'Recall';
      case 'understanding':
        return 'Understanding';
      case 'application':
        return 'Application';
      case 'analysis':
        return 'Analysis';
    }
  }
  switch (level) {
    case 'recall':
      return '记忆提取';
    case 'understanding':
      return '概念理解';
    case 'application':
      return '应用推演';
    case 'analysis':
      return '分析诊断';
  }
}

function getConfidenceLabel(value: ConfidenceLevel, locale: UiLocale): string {
  if (locale === 'en') {
    switch (value) {
      case 'sure':
        return 'Confident';
      case 'unsure':
        return 'Unsure';
      case 'guess':
        return 'Guess';
    }
  }
  switch (value) {
    case 'sure':
      return '确定';
    case 'unsure':
      return '犹豫';
    case 'guess':
      return '蒙的';
  }
}

const CONFIDENCE_VALUES: readonly ConfidenceLevel[] = ['sure', 'unsure', 'guess'];

function formatMarks(marks: number, locale: UiLocale): string {
  if (locale === 'en') {
    return `${marks} ${marks === 1 ? 'pt' : 'pts'}`;
  }
  return `${marks} 分`;
}

function MediaFigureCard({
  questionId,
  media,
  isExpanded,
  onToggleInspect,
}: {
  questionId: string;
  media: CompiledQuestionMedia;
  isExpanded: boolean;
  onToggleInspect: (m: CompiledQuestionMedia, aspectRatio?: number) => void;
}) {
  const { locale } = useI18n();
  const kindLabel =
    media.type === 'image'
      ? locale === 'en'
        ? 'Figure'
        : '题目插图'
      : media.type === 'mermaid'
        ? locale === 'en'
          ? 'Diagram'
          : '结构 / 流程图'
        : locale === 'en'
          ? 'Code Exhibit'
          : '代码材料';
  const KindIcon =
    media.type === 'image'
      ? ImageIcon
      : media.type === 'mermaid'
        ? Network
        : Code2;

  return (
    <figure
      data-question-media={media.id}
      className={cn(
        'overflow-hidden rounded-xl border bg-surface transition-colors',
        isExpanded ? 'border-primary/60 ring-1 ring-primary/20' : 'border-border',
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/80 bg-surface-subtle/60 px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground">
          <KindIcon className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
          <span className="truncate">{media.caption || media.alt || kindLabel}</span>
        </div>
        <span className="shrink-0 text-[11px] text-muted-foreground">{kindLabel}</span>
      </div>

      {media.type === 'image' && media.dataUri && (
        <ImageViewport
          key={`${questionId}:${media.id}`}
          src={media.dataUri}
          alt={media.alt || media.caption || (locale === 'en' ? 'Question figure' : '题目插图')}
          mode="inline"
          isExpanded={isExpanded}
          onRequestExpand={(aspectRatio) => onToggleInspect(media, aspectRatio)}
        />
      )}

      {media.type === 'mermaid' && (media.svgLight || media.svgDark) && (
        <DiagramViewport
          key={`${questionId}:${media.id}`}
          svgLight={media.svgLight}
          svgDark={media.svgDark}
          mode="inline"
          isExpanded={isExpanded}
          onRequestExpand={() => onToggleInspect(media)}
        />
      )}

      {media.type === 'code' && media.codeHtml && (
        <div className="p-3.5">
          <RichHtml html={media.codeHtml} className="text-xs" />
        </div>
      )}
    </figure>
  );
}

export interface QuestionCardProps {
  courseId?: string;
  examId?: string;
  question: CompiledQuestion;
  index: number;
  total: number;
  mode: 'practice' | 'exam';
  examFinished?: boolean;
  /** Optional alias for `examFinished` (either prop marks the exam/review finished). */
  finished?: boolean;
  response: QuestionResponse;
  onUpdateResponse: (patch: Partial<QuestionResponse>) => void;
  onCheckPractice: () => void;
  onTelemetryZoneChange?: (zone: string | null, pointerType?: string) => void;
  onTelemetryModality?: (modality: 'mouse' | 'touch' | 'keyboard') => void;
  inDrawer?: boolean;
}

export function QuestionCard({
  courseId,
  examId,
  question,
  index,
  total,
  mode,
  examFinished = false,
  finished,
  response,
  onUpdateResponse,
  onCheckPractice,
  onTelemetryZoneChange,
  onTelemetryModality,
  inDrawer = false,
}: QuestionCardProps) {
  const {
    activeCourse,
    openConceptDrawer,
    openAiTutor,
    inspectedMedia,
    openMediaInspector,
    closeMediaInspector,
  } = useStudy();
  const { locale, t, pickText } = useI18n();
  const [showHint, setShowHint] = React.useState(false);
  const [showPracticeMetaEarly, setShowPracticeMetaEarly] = React.useState(false);
  const [showPracticeTagsEarly, setShowPracticeTagsEarly] = React.useState(false);
  const activeZoneRef = React.useRef<string | null>(null);
  const resolvedCourseId = courseId || activeCourse.meta.id;
  const resolvedExamId = examId || question.examId;
  const isFinished = Boolean(finished ?? examFinished);
  const isStrictExamLive = mode === 'exam' && !isFinished;
  const { getTagsForQuestion } = useCourseQuestionTags(resolvedCourseId);
  const questionTagCount = getTagsForQuestion(resolvedExamId, question.id).length;

  React.useEffect(() => {
    setShowHint(false);
    setShowPracticeMetaEarly(false);
    setShowPracticeTagsEarly(false);
  }, [question.id]);

  React.useEffect(() => {
    activeZoneRef.current = null;
    onTelemetryZoneChange?.(null);
    return () => {
      if (activeZoneRef.current !== null) {
        activeZoneRef.current = null;
        onTelemetryZoneChange?.(null);
      }
    };
  }, [question.id, onTelemetryZoneChange]);

  const handleContainerPointerOver = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType !== 'mouse' || !onTelemetryZoneChange) return;
      const target = e.target as HTMLElement | null;
      const zoneEl = target?.closest?.('[data-telemetry-zone]') as HTMLElement | null;
      const nextZone = zoneEl?.dataset?.telemetryZone ?? null;
      if (nextZone === activeZoneRef.current) return;
      activeZoneRef.current = nextZone;
      onTelemetryZoneChange(nextZone, e.pointerType);
    },
    [onTelemetryZoneChange],
  );

  const handleContainerPointerLeave = React.useCallback(() => {
    if (activeZoneRef.current === null) return;
    activeZoneRef.current = null;
    onTelemetryZoneChange?.(null, 'mouse');
  }, [onTelemetryZoneChange]);

  const handleContainerPointerDown = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!onTelemetryModality) return;
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        onTelemetryModality('touch');
      } else if (e.pointerType === 'mouse') {
        onTelemetryModality('mouse');
      }
    },
    [onTelemetryModality],
  );

  const revealFeedback =
    (mode === 'practice' && Boolean(response.submitted)) || isFinished;
  const hasV42Meta =
    question.difficultyScore !== undefined || question.assessmentType !== undefined;
  const autoShowV42Meta = isFinished || revealFeedback || inDrawer;
  // Anti-spoiler rule: hide 1-10 difficulty & assessmentType during live Timed Exam;
  // in Practice mode, show automatically after submit/reveal or in DrawerQuestionPreview,
  // and allow reversible toggling before submitting.
  const canShowV42Meta =
    hasV42Meta &&
    (autoShowV42Meta || (mode === 'practice' && showPracticeMetaEarly));
  const canTogglePracticeMeta =
    hasV42Meta && mode === 'practice' && !autoShowV42Meta;
  const showDoubtButton = !isFinished && !(revealFeedback && mode === 'exam');
  const autoShowQuestionTags =
    !isStrictExamLive && (isFinished || revealFeedback || inDrawer);
  const showPracticeTagToggle =
    !isStrictExamLive && !autoShowQuestionTags && mode === 'practice';
  const isObj = isObjectiveType(question.type);
  const hasParts = Boolean(question.parts && question.parts.length > 0);
  const isMultiBlank =
    question.type === 'fill_blank' &&
    !hasParts &&
    Boolean(question.blanks && question.blanks.length > 0);
  const isFlatSubjective =
    !hasParts && (question.type === 'short_answer' || question.type === 'code_trace');
  const hasSubjectivePart =
    hasParts && question.parts!.some((p) => p.kind !== 'fill_blank');
  const needsSelfGrade = isFlatSubjective || hasSubjectivePart;

  // Paper-style unified single-column layout: render ALL media full-width above the stem
  const allMedia = question.media ?? [];

  const handleToggleInspectMedia = (media: CompiledQuestionMedia, aspectRatio?: number) => {
    const inspectId = `qmedia:${question.id}:${media.id}`;
    if (inspectedMedia?.id === inspectId) {
      closeMediaInspector({ preserveScroll: true });
      return;
    }
    if (media.type === 'image' && media.dataUri) {
      openMediaInspector({
        id: inspectId,
        kind: 'image',
        src: media.dataUri,
        alt: media.alt || media.caption || (locale === 'en' ? 'Question figure' : '题目插图'),
        title:
          media.caption ||
          media.alt ||
          (locale === 'en' ? 'Question Figure Comparison' : '题目插图对照视图'),
        aspectRatio,
      });
    } else if (media.type === 'mermaid' && (media.svgLight || media.svgDark)) {
      openMediaInspector({
        id: inspectId,
        kind: 'mermaid',
        svgLight: media.svgLight,
        svgDark: media.svgDark,
        title:
          media.caption ||
          (locale === 'en' ? 'Question Diagram Comparison' : '题目流程图对照视图'),
        aspectRatio,
      });
    }
  };

  const selected = response.selectedKeys ?? [];
  const eliminated = response.eliminatedKeys ?? [];
  const checkedRubric = response.checkedRubricIds ?? [];

  const toggleOption = (key: string) => {
    if (revealFeedback) return;
    if (question.type === 'multi_choice') {
      const next = selected.includes(key)
        ? selected.filter((k) => k !== key)
        : [...selected, key];
      onUpdateResponse({ selectedKeys: next });
    } else {
      onUpdateResponse({ selectedKeys: [key] });
    }
  };

  const toggleEliminate = (e: React.MouseEvent, key: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (revealFeedback) return;
    const next = eliminated.includes(key)
      ? eliminated.filter((k) => k !== key)
      : [...eliminated, key];
    onUpdateResponse({ eliminatedKeys: next });
  };

  const toggleRubricCriterion = (rubricId: string) => {
    const nextIds = checkedRubric.includes(rubricId)
      ? checkedRubric.filter((id) => id !== rubricId)
      : [...checkedRubric, rubricId];
    const earned = (question.rubric || [])
      .filter((r) => nextIds.includes(r.id))
      .reduce((sum, r) => sum + r.marks, 0);
    onUpdateResponse({
      checkedRubricIds: nextIds,
      earnedMarks: Math.round(earned * 100) / 100,
      isCorrect: earned >= question.marks * 0.75,
      rubricSelfGraded: true,
      submitted: true,
    });
  };

  const confirmSelfGradeComplete = () => {
    onUpdateResponse({
      rubricSelfGraded: true,
      submitted: true,
    });
  };

  const updateBlankValue = (blankId: string, val: string) => {
    onUpdateResponse({
      blankValues: {
        ...(response.blankValues ?? {}),
        [blankId]: val,
      },
    });
  };

  const updatePartDraft = (partId: string, val: string) => {
    onUpdateResponse({
      partDrafts: {
        ...(response.partDrafts ?? {}),
        [partId]: val,
      },
    });
  };

  const updatePartSingleFill = (partId: string, val: string) => {
    onUpdateResponse({
      partFillValues: {
        ...(response.partFillValues ?? {}),
        [partId]: val,
      },
    });
  };

  const updatePartBlankValue = (partId: string, blankId: string, val: string) => {
    const prevPartMap = response.partBlankValues?.[partId] ?? {};
    onUpdateResponse({
      partBlankValues: {
        ...(response.partBlankValues ?? {}),
        [partId]: {
          ...prevPartMap,
          [blankId]: val,
        },
      },
    });
  };

  const togglePartRubric = (partId: string, rubricId: string) => {
    onUpdateResponse(updatePartRubricSelection(question, response, partId, rubricId));
  };

  const hasAnswerInput = hasQuestionAnswer(question, response);

  const isHypercorrection =
    revealFeedback && response.isCorrect === false && response.confidence === 'sure';
  const isLuckyGuess =
    revealFeedback && response.isCorrect === true && response.confidence === 'guess';

  const correctBlankCount = isMultiBlank
    ? question.blanks!.filter((b) => response.blankResults?.[b.id]).length
    : 0;

  const questionCore = (
    <div className="space-y-5 min-w-0">
      {/* Unified Full-Width Media Materials Above Stem */}
      {allMedia.length > 0 && (
        <div className="space-y-3.5">
          {allMedia.map((m) => (
            <MediaFigureCard
              key={m.id}
              questionId={question.id}
              media={m}
              isExpanded={inspectedMedia?.id === `qmedia:${question.id}:${m.id}`}
              onToggleInspect={handleToggleInspectMedia}
            />
          ))}
        </div>
      )}

      {/* Stem */}
      <div
        data-telemetry-zone="stem"
        className="rounded-xl border border-border bg-surface p-5"
      >
        <RichHtml html={question.stemHtml} />

        {/* Roman Statements Block */}
        {question.statementsHtml && question.statementsHtml.length > 0 && (
          <div className="mt-4 space-y-2 rounded-lg border border-border bg-surface-subtle/75 p-4">
            {question.statementsHtml.map((sHtml, idx) => (
              <RichHtml key={idx} html={sHtml} className="text-sm" />
            ))}
          </div>
        )}

        {/* Hint Toggle */}
        {question.hints.length > 0 && !revealFeedback && (
          <div className="mt-3">
            <button
              type="button"
              onClick={() => setShowHint((v) => !v)}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary cursor-pointer"
            >
              <Lightbulb className="h-3.5 w-3.5" strokeWidth={1.75} />
              {showHint
                ? locale === 'en'
                  ? 'Hide hint'
                  : '收起解题思路提示'
                : locale === 'en'
                  ? 'Need a hint?'
                  : '需要一点提示？'}
            </button>
            {showHint && (
              <p className="mt-1.5 rounded-lg bg-primary-soft/50 px-3 py-2 text-xs text-foreground">
                {question.hints[0]}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Objective Options */}
      {isObj && question.options && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>
              {question.type === 'multi_choice'
                ? locale === 'en'
                  ? 'Multiple answers allowed; press 1–4 / A–D to toggle'
                  : '可多选；按数字或字母键快速勾选'
                : locale === 'en'
                  ? 'Single choice; press 1–4 / A–D to answer'
                  : '单选；按 1–4 / A–D 快速作答'}
            </span>
            <span>
              {locale === 'en'
                ? 'Right-click or strike out distractors'
                : '右键选项或点删除线可排除干扰项'}
            </span>
          </div>

          {question.options.map((opt, oIdx) => {
            const isSelected = selected.includes(opt.key);
            const isEliminated = eliminated.includes(opt.key);
            const isCorrectKey = question.answer?.includes(opt.key) ?? false;

            let stateRing = revealFeedback
              ? 'border-border bg-surface'
              : 'border-border bg-surface hover:border-primary/45';
            if (revealFeedback) {
              if (isCorrectKey) {
                stateRing = 'border-sem-ok bg-sem-ok-soft/60';
              } else if (isSelected && !isCorrectKey) {
                stateRing = 'border-sem-core bg-sem-core-soft/60';
              }
            } else if (isSelected) {
              stateRing = 'border-primary bg-primary-soft/55 ring-1 ring-primary/30';
            }

            return (
              <div
                key={opt.key}
                data-telemetry-zone={`opt:${opt.key}`}
                onContextMenu={(e) => toggleEliminate(e, opt.key)}
                className={cn(
                  'rounded-xl border transition-all',
                  stateRing,
                  isEliminated && !revealFeedback && 'opacity-45',
                )}
              >
                <div className="flex items-start gap-3 p-3.5">
                  <button
                    type="button"
                    disabled={revealFeedback}
                    onClick={() => toggleOption(opt.key)}
                    className={cn(
                      'flex flex-1 items-start gap-3 text-left',
                      revealFeedback ? 'cursor-default' : 'cursor-pointer',
                    )}
                  >
                    <span
                      className={cn(
                        'mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border font-mono text-xs font-semibold',
                        isSelected
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border-strong bg-surface-subtle text-foreground',
                        revealFeedback &&
                          isCorrectKey &&
                          'border-sem-ok bg-sem-ok text-white',
                        revealFeedback &&
                          isSelected &&
                          !isCorrectKey &&
                          'border-sem-core bg-sem-core text-white',
                      )}
                    >
                      {opt.key}
                    </span>
                    <div
                      className={cn(
                        'min-w-0 flex-1 text-sm',
                        isEliminated && !revealFeedback && 'line-through',
                      )}
                    >
                      <RichHtml html={opt.html} className="text-sm leading-relaxed" />
                    </div>
                  </button>

                  {!revealFeedback && (
                    <button
                      type="button"
                      onClick={(e) => toggleEliminate(e, opt.key)}
                      title={
                        isEliminated
                          ? locale === 'en'
                            ? 'Restore option'
                            : '恢复选项'
                          : locale === 'en'
                            ? 'Strike out distractor (or right-click)'
                            : '划除干扰项（右键亦可）'
                      }
                      aria-label={
                        locale === 'en'
                          ? `Eliminate option ${opt.key} (shortcut ${oIdx + 1})`
                          : `排除选项 ${opt.key} (快捷键位置 ${oIdx + 1})`
                      }
                      className={cn(
                        'mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer',
                        isEliminated && 'text-sem-core bg-sem-core-soft',
                      )}
                    >
                      <Strikethrough className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  )}
                </div>

                {revealFeedback && (
                  <div className="border-t border-border/60 bg-background/50 px-4 py-2 text-xs text-muted-foreground">
                    <RichHtml html={opt.rationaleHtml} className="text-xs leading-relaxed" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Multi-Blank Fill-in-the-Blank (with Partial Credit) */}
      {isMultiBlank && question.blanks && (
        <div
          data-telemetry-zone="input"
          className="rounded-xl border border-border bg-surface p-4 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">
              {locale === 'en'
                ? `Fill in each numbered blank (${question.blanks.length} blanks · partial credit supported)`
                : `按图示编号逐空作答（共 ${question.blanks.length} 空 · 支持按空部分给分）`}
            </span>
            {revealFeedback && (
              <Badge
                variant={
                  correctBlankCount === question.blanks.length
                    ? 'ok'
                    : correctBlankCount > 0
                      ? 'warn'
                      : 'core'
                }
                className="tabular-nums"
              >
                {locale === 'en'
                  ? `${correctBlankCount} / ${question.blanks.length} correct · ${response.earnedMarks ?? 0} / ${question.marks} pts`
                  : `答对 ${correctBlankCount} / ${question.blanks.length} 空 · 得 ${response.earnedMarks ?? 0} / ${question.marks} 分`}
              </Badge>
            )}
          </div>

          <div className="space-y-3">
            {question.blanks.map((blank, bIdx) => {
              const val = response.blankValues?.[blank.id] ?? '';
              const ok = response.blankResults?.[blank.id];
              return (
                <div
                  key={blank.id}
                  className={cn(
                    'rounded-lg border p-3 transition-colors space-y-2',
                    revealFeedback
                      ? ok
                        ? 'border-sem-ok/60 bg-sem-ok-soft/45'
                        : 'border-sem-core/60 bg-sem-core-soft/45'
                      : 'border-border bg-surface-subtle/40',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor={`blank-${question.id}-${blank.id}`}
                      className="text-xs font-medium text-foreground"
                    >
                      <span className="mr-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded bg-primary-soft px-1 font-mono text-[11px] font-semibold text-primary">
                        {bIdx + 1}
                      </span>
                      {blank.label}
                    </label>
                    <div className="flex items-center gap-1.5">
                      {!revealFeedback && blank.hint && (
                        <span className="text-[11px] text-muted-foreground">
                          {locale === 'en' ? `Hint: ${blank.hint}` : `提示：${blank.hint}`}
                        </span>
                      )}
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {formatMarks(blank.marks, locale)}
                      </span>
                      {revealFeedback && (
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 text-[11px] font-semibold',
                            ok ? 'text-sem-ok' : 'text-sem-core',
                          )}
                        >
                          {ok ? (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />+
                              {formatMarks(blank.marks, locale)}
                            </>
                          ) : (
                            <>
                              <XCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
                              {formatMarks(0, locale)}
                            </>
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                  <input
                    id={`blank-${question.id}-${blank.id}`}
                    type="text"
                    disabled={revealFeedback}
                    value={val}
                    onChange={(e) => updateBlankValue(blank.id, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && mode === 'practice') {
                        e.preventDefault();
                        onCheckPractice();
                      }
                    }}
                    placeholder={
                      blank.placeholder ||
                      (locale === 'en'
                        ? 'Enter the matching term or value...'
                        : '输入该空对应的英文术语或数值...')
                    }
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-75"
                  />

                  {revealFeedback && (
                    <p className="text-xs text-sem-ok font-medium">
                      {locale === 'en' ? 'Reference answer: ' : '标准参考答案：'}
                      <code className="rounded bg-background/80 px-1.5 py-0.5 font-mono text-foreground">
                        {blank.acceptedAnswers[0]}
                      </code>
                      {blank.acceptedAnswers.length > 1 && (
                        <span className="ml-2 font-normal text-muted-foreground">
                          {locale === 'en'
                            ? `(also accepted: ${blank.acceptedAnswers.slice(1).join(' / ')})`
                            : `（亦接受：${blank.acceptedAnswers.slice(1).join(' / ')}）`}
                        </span>
                      )}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Legacy Single-Blank Fill Input */}
      {question.type === 'fill_blank' && !isMultiBlank && !hasParts && (
        <div
          data-telemetry-zone="input"
          className="rounded-xl border border-border bg-surface p-4 space-y-2"
        >
          <label className="block text-xs font-medium text-muted-foreground">
            {locale === 'en'
              ? 'Enter your final answer (extra whitespace ignored)'
              : '填写你的最终答案（忽略多余空格）'}
          </label>
          <input
            type="text"
            disabled={revealFeedback}
            value={response.fillText ?? ''}
            onChange={(e) => onUpdateResponse({ fillText: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && mode === 'practice') {
                e.preventDefault();
                onCheckPractice();
              }
            }}
            placeholder={locale === 'en' ? 'e.g., T2 -> T1 -> T3' : '例如：T2 -> T1 -> T3'}
            className="w-full rounded-lg border border-border bg-background px-3.5 py-2.5 font-mono text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-75"
          />
          {revealFeedback && question.acceptedAnswers && (
            <p className="text-xs text-sem-ok font-medium">
              {locale === 'en' ? 'Reference answer: ' : '标准参考答案：'}
              <code className="font-mono">{question.acceptedAnswers[0]}</code>
            </p>
          )}
        </div>
      )}

      {/* Multi-Part Big Question (composite / multi-part free-response) */}
      {hasParts && question.parts && (
        <div className="space-y-4">
          {question.parts.map((part) => {
            const partEarned = response.partEarnedMarks?.[part.id] ?? 0;
            const partChecked = response.partCheckedRubricIds?.[part.id] ?? [];
            const isPartFill = part.kind === 'fill_blank';

            return (
              <section
                key={part.id}
                className="rounded-xl border border-border bg-surface p-4 space-y-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-primary text-primary-foreground px-1.5 font-mono text-xs font-semibold">
                      {part.label}
                    </span>
                    <Badge variant="neutral">{getPartKindLabel(part.kind, locale)}</Badge>
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                      {formatMarks(part.marks, locale)}
                    </span>
                  </div>
                  {revealFeedback && (
                    <Badge
                      variant={
                        partEarned >= part.marks - 0.001
                          ? 'ok'
                          : partEarned > 0
                            ? 'warn'
                            : 'core'
                      }
                      className="tabular-nums"
                    >
                      {locale === 'en'
                        ? `Part score: ${partEarned} / ${part.marks} pts`
                        : `小问得分：${partEarned} / ${part.marks} 分`}
                    </Badge>
                  )}
                </div>

                <RichHtml html={part.promptHtml} className="text-sm" />

                {/* Sub-part Type A: Auto-graded Fill Blank (single or multi-blank) */}
                {isPartFill && part.blanks && part.blanks.length > 0 && (
                  <div data-telemetry-zone="input" className="space-y-2.5">
                    {part.blanks.map((blank) => {
                      const val = response.partBlankValues?.[part.id]?.[blank.id] ?? '';
                      const ok = response.partBlankResults?.[part.id]?.[blank.id];
                      return (
                        <div
                          key={blank.id}
                          className={cn(
                            'rounded-lg border p-3 space-y-1.5',
                            revealFeedback
                              ? ok
                                ? 'border-sem-ok/60 bg-sem-ok-soft/45'
                                : 'border-sem-core/60 bg-sem-core-soft/45'
                              : 'border-border bg-surface-subtle/40',
                          )}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-foreground">{blank.label}</span>
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground tabular-nums">
                              {formatMarks(blank.marks, locale)}
                              {revealFeedback &&
                                (ok ? (
                                  <Check className="h-3 w-3 text-sem-ok" strokeWidth={2} />
                                ) : (
                                  <XCircle className="h-3 w-3 text-sem-core" strokeWidth={2} />
                                ))}
                            </span>
                          </div>
                          <input
                            type="text"
                            disabled={revealFeedback}
                            value={val}
                            onChange={(e) =>
                              updatePartBlankValue(part.id, blank.id, e.target.value)
                            }
                            placeholder={
                              blank.placeholder ||
                              (locale === 'en' ? 'Enter answer...' : '填写答案...')
                            }
                            className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-75"
                          />
                          {revealFeedback && (
                            <p className="text-xs text-sem-ok font-medium">
                              {locale === 'en' ? 'Reference: ' : '参考答案：'}
                              <code className="font-mono">{blank.acceptedAnswers[0]}</code>
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {isPartFill && (!part.blanks || part.blanks.length === 0) && (
                  <div data-telemetry-zone="input" className="space-y-2">
                    <input
                      type="text"
                      disabled={revealFeedback}
                      value={response.partFillValues?.[part.id] ?? ''}
                      onChange={(e) => updatePartSingleFill(part.id, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && mode === 'practice') {
                          e.preventDefault();
                          onCheckPractice();
                        }
                      }}
                      placeholder={
                        locale === 'en' ? 'Enter answer for this part...' : '填写本小问答案...'
                      }
                      className={cn(
                        'w-full rounded-lg border bg-background px-3.5 py-2 font-mono text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-75',
                        revealFeedback
                          ? response.partBlankResults?.[part.id]?.single
                            ? 'border-sem-ok bg-sem-ok-soft/35'
                            : 'border-sem-core bg-sem-core-soft/35'
                          : 'border-border',
                      )}
                    />
                    {revealFeedback && part.acceptedAnswers && (
                      <p className="text-xs text-sem-ok font-medium">
                        {locale === 'en' ? 'Reference answer: ' : '标准参考答案：'}
                        <code className="font-mono">{part.acceptedAnswers[0]}</code>
                      </p>
                    )}
                  </div>
                )}

                {/* Sub-part Type B: Subjective Draft + Bilingual Reference + Rubric */}
                {!isPartFill && (
                  <div data-telemetry-zone="input" className="space-y-3">
                    <textarea
                      rows={3}
                      value={response.partDrafts?.[part.id] ?? ''}
                      onChange={(e) => updatePartDraft(part.id, e.target.value)}
                      placeholder={
                        locale === 'en'
                          ? `Write your key points, derivation steps, or reasoning for ${part.label}...`
                          : `在此写下 ${part.label} 的英文要点、计算步骤或推理...`
                      }
                      className="w-full rounded-lg border border-border bg-background px-3.5 py-2.5 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                    />

                    {revealFeedback && (
                      <div className="space-y-3 border-t border-border/80 pt-3">
                        {part.referenceAnswerEnHtml && (
                          <div className="rounded-lg border border-border bg-surface-subtle/60 p-3.5">
                            <p className="mb-1.5 text-xs font-semibold text-primary">
                              {part.label} Reference Answer (English)
                            </p>
                            <RichHtml html={part.referenceAnswerEnHtml} className="text-sm" />
                          </div>
                        )}

                        {part.referenceAnswerZhHtml && (
                          <details className="rounded-lg border border-border bg-surface-subtle/40 px-3.5 py-2">
                            <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
                              {locale === 'en'
                                ? `Show Chinese translation for ${part.label}`
                                : `展开 ${part.label} 忠实中文译文对照`}
                            </summary>
                            <div className="mt-2 border-t border-border/60 pt-2">
                              <RichHtml html={part.referenceAnswerZhHtml} className="text-sm" />
                            </div>
                          </details>
                        )}

                        {part.rubric && part.rubric.length > 0 && (
                          <div
                            data-telemetry-zone="rubric"
                            className="rounded-lg border border-primary/25 bg-primary-soft/25 p-3.5 space-y-2"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-semibold text-foreground">
                                {locale === 'en'
                                  ? `${part.label} Rubric Self-Grader (click earned criteria)`
                                  : `${part.label} 评分点自评（点击勾选得分）`}
                              </span>
                              <span className="font-mono text-xs font-semibold text-primary tabular-nums">
                                {partEarned} / {formatMarks(part.marks, locale)}
                              </span>
                            </div>
                            <div className="space-y-1.5">
                              {part.rubric.map((item) => {
                                const checked = partChecked.includes(item.id);
                                return (
                                  <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => togglePartRubric(part.id, item.id)}
                                    className={cn(
                                      'flex w-full items-start gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer',
                                      checked
                                        ? 'border-sem-ok bg-sem-ok-soft/65'
                                        : 'border-border bg-surface hover:bg-surface-subtle',
                                    )}
                                  >
                                    <span
                                      className={cn(
                                        'mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                                        checked
                                          ? 'border-sem-ok bg-sem-ok text-white'
                                          : 'border-border-strong bg-background',
                                      )}
                                    >
                                      {checked && <Check className="h-3 w-3" strokeWidth={1.75} />}
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-medium text-foreground">
                                          {locale === 'en' ? item.criterionEn : item.criterionZh}
                                        </span>
                                        <span className="shrink-0 font-mono text-[11px] font-semibold text-primary tabular-nums">
                                          +{formatMarks(item.marks, locale)}
                                        </span>
                                      </div>
                                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                                        {locale === 'en' ? item.criterionZh : item.criterionEn}
                                      </p>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
                              <span className="text-[11px] text-muted-foreground">
                                {response.rubricSelfGraded
                                  ? locale === 'en'
                                    ? 'Self-grade confirmed — included in cross-exam diagnostics.'
                                    : '已完成自评确认，已纳入跨卷诊断统计。'
                                  : locale === 'en'
                                    ? 'Confirm once done (even if 0 pts) so diagnostics do not treat it as ungraded.'
                                    : '核对完评分点后可确认完成（含 0 分），避免统计将未自评草稿误判为 0 分。'}
                              </span>
                              {response.rubricSelfGraded ? (
                                <Badge variant="ok" className="text-[10.5px]">
                                  {locale === 'en' ? 'Self-Graded' : '已完成自评'}
                                </Badge>
                              ) : (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="outline"
                                  data-testid="subjective-confirm-zero-btn"
                                  onClick={confirmSelfGradeComplete}
                                >
                                  <Check className="h-3 w-3" strokeWidth={1.75} />
                                  {partEarned === 0
                                    ? locale === 'en'
                                      ? 'Confirm 0 pts / Done'
                                      : '确认按 0 分计入 / 完成自评'
                                    : locale === 'en'
                                      ? 'Confirm Self-Grade'
                                      : '确认完成自评'}
                                </Button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Flat Subjective Draft + Rubric Grader */}
      {isFlatSubjective && (
        <div
          data-telemetry-zone="input"
          className="rounded-xl border border-border bg-surface p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-foreground">
              {locale === 'en'
                ? 'Your draft answer (write key points or reasoning first, then self-grade against the rubric)'
                : '你的作答草稿（先主动写出英文要点或推理，再对照 Rubric 逐条自评）'}
            </label>
            <span className="text-[11px] text-muted-foreground">
              {locale === 'en' ? 'Auto-saved locally' : '自动本地保存'}
            </span>
          </div>
          <textarea
            rows={5}
            value={response.draftText ?? ''}
            onChange={(e) => onUpdateResponse({ draftText: e.target.value })}
            placeholder={
              locale === 'en'
                ? 'Write your answer points, derivation, or code trace here...'
                : '在此写下你的英文答案要点、推导过程或代码分析...'
            }
            className="w-full rounded-lg border border-border bg-background px-3.5 py-2.5 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />

          {revealFeedback && (
            <div className="space-y-4 border-t border-border pt-4">
              {question.referenceAnswerEnHtml && (
                <div className="rounded-lg border border-border bg-surface-subtle/60 p-4">
                  <p className="mb-2 text-xs font-semibold text-primary">
                    Reference Answer (English)
                  </p>
                  <RichHtml html={question.referenceAnswerEnHtml} className="text-sm" />
                </div>
              )}

              {question.referenceAnswerZhHtml && (
                <details className="rounded-lg border border-border bg-surface-subtle/40 px-4 py-2.5">
                  <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
                    {locale === 'en' ? 'Show Chinese translation' : '展开忠实中文译文对照'}
                  </summary>
                  <div className="mt-2.5 pt-2.5 border-t border-border/60">
                    <RichHtml html={question.referenceAnswerZhHtml} className="text-sm" />
                  </div>
                </details>
              )}

              {question.rubric && question.rubric.length > 0 && (
                <div
                  data-telemetry-zone="rubric"
                  className="rounded-lg border border-primary/25 bg-primary-soft/25 p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-foreground">
                      {locale === 'en'
                        ? 'Rubric Self-Grader (click earned criteria)'
                        : '逐条评分点自评（Rubric Self-Grader）'}
                    </p>
                    <Badge variant="primary" className="tabular-nums">
                      {locale === 'en'
                        ? `Self-score: ${response.earnedMarks ?? 0} / ${question.marks} pts`
                        : `自评得分：${response.earnedMarks ?? 0} / ${question.marks} 分`}
                    </Badge>
                  </div>
                  <div className="space-y-2">
                    {question.rubric.map((item) => {
                      const checked = checkedRubric.includes(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => toggleRubricCriterion(item.id)}
                          className={cn(
                            'flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer',
                            checked
                              ? 'border-sem-ok bg-sem-ok-soft/65'
                              : 'border-border bg-surface hover:bg-surface-subtle',
                          )}
                        >
                          <span
                            className={cn(
                              'mt-0.5 inline-flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border',
                              checked
                                ? 'border-sem-ok bg-sem-ok text-white'
                                : 'border-border-strong bg-background',
                            )}
                          >
                            {checked && <Check className="h-3 w-3" strokeWidth={1.75} />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-medium text-foreground">
                                {locale === 'en' ? item.criterionEn : item.criterionZh}
                              </span>
                              <span className="shrink-0 font-mono text-[11px] font-semibold text-primary tabular-nums">
                                +{formatMarks(item.marks, locale)}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {locale === 'en' ? item.criterionZh : item.criterionEn}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
                    <span className="text-[11px] text-muted-foreground">
                      {response.rubricSelfGraded
                        ? locale === 'en'
                          ? 'Self-grade confirmed — included in cross-exam diagnostics.'
                          : '已完成自评确认，已纳入跨卷诊断统计。'
                        : locale === 'en'
                          ? 'Confirm once done (even if 0 pts) so ungraded drafts never pollute diagnostics.'
                          : '核对完评分点后点击确认（含 0 分），避免未自评草稿污染跨卷分析。'}
                    </span>
                    {response.rubricSelfGraded ? (
                      <Badge variant="ok" className="text-[10.5px]">
                        {locale === 'en' ? 'Self-Graded' : '已完成自评'}
                      </Badge>
                    ) : (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        data-testid="subjective-confirm-zero-btn"
                        onClick={confirmSelfGradeComplete}
                      >
                        <Check className="h-3 w-3" strokeWidth={1.75} />
                        {(response.earnedMarks ?? 0) === 0
                          ? locale === 'en'
                            ? 'Confirm 0 pts / Done'
                            : '确认按 0 分计入 / 完成自评'
                          : locale === 'en'
                            ? 'Confirm Self-Grade'
                            : '确认完成自评'}
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Practice Mode Check Button */}
      {mode === 'practice' && !revealFeedback && (
        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-xs text-muted-foreground">
            {needsSelfGrade
              ? locale === 'en'
                ? 'After drafting, click to check: fill-in parts auto-grade and open parts use the rubric'
                : '写完答案或草稿后点击核对：填空小问自动判分，简答小问逐条勾选 Rubric 自评'
              : locale === 'en'
                ? 'Press Enter or click to check and view explanation'
                : '按 Enter 或点击按钮立即判分并查看解析'}
          </span>
          <Button
            onClick={onCheckPractice}
            disabled={!needsSelfGrade && !hasAnswerInput}
          >
            {needsSelfGrade
              ? locale === 'en'
                ? 'Check Reference & Self-Grade'
                : '核对参考答案并自评'
              : locale === 'en'
                ? 'Check Answer (Enter)'
                : '检查本题答案 (Enter)'}
          </Button>
        </div>
      )}

      {/* Unified Feedback & Knowledge Traceability Card */}
      {revealFeedback && (
        <div className="rounded-xl border border-border bg-surface p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {response.isCorrect ? (
                <CheckCircle2 className="h-4.5 w-4.5 text-sem-ok" strokeWidth={1.75} />
              ) : (needsSelfGrade || isMultiBlank) && (response.earnedMarks ?? 0) > 0 ? (
                <HelpCircle className="h-4.5 w-4.5 text-sem-warn" strokeWidth={1.75} />
              ) : (
                <XCircle className="h-4.5 w-4.5 text-sem-core" strokeWidth={1.75} />
              )}
              <span className="text-sm font-semibold text-foreground">
                {response.isCorrect
                  ? needsSelfGrade
                    ? locale === 'en'
                      ? 'Target met (≥ 75%)'
                      : '大题已达标（≥ 75%）'
                    : locale === 'en'
                      ? 'Correct'
                      : '回答正确'
                  : needsSelfGrade
                    ? locale === 'en'
                      ? 'Compare with the reference answer above and check earned rubric criteria'
                      : '请对照上方参考答案与 Rubric 完成自评勾选'
                    : isMultiBlank && (response.earnedMarks ?? 0) > 0
                      ? locale === 'en'
                        ? 'Partially correct — missed blanks added to Error Notebook & review queue'
                        : '部分空位正确 — 失分项已自动收入错题与间隔复习队列'
                      : locale === 'en'
                        ? 'Incorrect — added to Error Notebook & spaced-review queue'
                        : '回答有误 — 已自动收入错题与间隔复习队列'}
              </span>
            </div>
            <Badge
              variant={
                response.isCorrect
                  ? 'ok'
                  : (response.earnedMarks ?? 0) > 0
                    ? 'warn'
                    : 'core'
              }
              className="tabular-nums"
            >
              {locale === 'en'
                ? `Score ${response.earnedMarks ?? 0} / ${question.marks}`
                : `得分 ${response.earnedMarks ?? 0} / ${question.marks}`}
            </Badge>
          </div>

          {isHypercorrection && (
            <div className="flex items-center gap-2 rounded-lg border border-sem-core/30 bg-sem-core-soft px-3 py-2 text-xs text-sem-core">
              <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span>
                {locale === 'en'
                  ? 'High-confidence miss: you marked "Confident" yet missed this item — the strongest opportunity for memory repair. Open the linked concept card to verify boundary conditions.'
                  : '高置信度误判提醒：你标记为「确定」但答错了，这类误区记忆修复效果最强，建议立刻点开右侧原知识卡核对边界条件！'}
              </span>
            </div>
          )}

          {isLuckyGuess && (
            <div className="flex items-center gap-2 rounded-lg border border-sem-warn/30 bg-sem-warn-soft px-3 py-2 text-xs text-sem-warn">
              <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span>
                {locale === 'en'
                  ? 'Low-confidence lucky guess: correct answer but marked "Guess". Logged into your weakness queue to prevent false fluency.'
                  : '低置信度蒙对提醒：虽答对了但标记为「蒙的」，系统已同步记入薄弱队列，避免考前产生虚假熟练感。'}
              </span>
            </div>
          )}

          <div className="rounded-lg bg-surface-subtle/70 p-3.5">
            <p className="mb-1.5 text-xs font-semibold text-foreground">
              {locale === 'en' ? t('exam.explanation') : '核心中文解析'}
            </p>
            <RichHtml html={question.explanationHtml} className="text-sm" />
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs text-muted-foreground">
              {locale === 'en'
                ? 'Inspect linked concepts in drawer:'
                : '点击不离场查阅原知识点：'}
            </span>
            {question.conceptIds.map((cid) => {
              const concept = activeCourse.concepts[cid]?.concept;
              const chipLabel = concept
                ? pickText({ en: concept.titleEn, zh: concept.titleZh }, cid)
                : cid;
              return (
                <Button
                  key={cid}
                  size="xs"
                  variant="soft"
                  onClick={() => openConceptDrawer(cid, inDrawer ? { fromDrawer: true } : undefined)}
                >
                  <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {chipLabel}
                </Button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div
      data-question-id={question.id}
      data-exam-id={resolvedExamId}
      data-question-label={`Q${index + 1}`}
      onPointerOver={handleContainerPointerOver}
      onPointerLeave={handleContainerPointerLeave}
      onPointerDown={handleContainerPointerDown}
      className="space-y-5"
    >
      {/* Question Meta Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-semibold text-primary tabular-nums">
            Q{index + 1} / {total}
          </span>
          <Badge variant="default">{getTypeLabel(question.type, locale)}</Badge>
          {question.media && question.media.length > 0 && (
            <Badge variant="primary">
              {locale === 'en' ? 'With Media' : '图文结合'}
            </Badge>
          )}
          <Badge variant="neutral">{getCognitiveLabel(question.cognitiveLevel, locale)}</Badge>
          {canShowV42Meta && question.difficultyScore !== undefined && (
            <Badge
              variant={
                question.difficultyScore >= 9
                  ? 'core'
                  : question.difficultyScore >= 7
                    ? 'warn'
                    : 'primary'
              }
              data-testid="question-difficulty-badge"
            >
              {getDifficultyBadgeLabel(question.difficultyScore, locale)}
            </Badge>
          )}
          {canShowV42Meta && question.assessmentType && (
            <Badge variant="neutral" data-testid="question-assessment-type-badge">
              {getAssessmentTypeLabel(question.assessmentType, locale)}
            </Badge>
          )}
          {canTogglePracticeMeta && (
            <button
              type="button"
              data-testid="question-reveal-meta-toggle"
              aria-pressed={showPracticeMetaEarly}
              onClick={() => setShowPracticeMetaEarly((v) => !v)}
              className="inline-flex h-5 items-center gap-1 rounded border border-border/80 bg-surface-subtle/60 px-1.5 text-[10.5px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              {showPracticeMetaEarly ? (
                <EyeOff className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Eye className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>
                {showPracticeMetaEarly
                  ? locale === 'en'
                    ? 'Hide Difficulty / Type'
                    : '隐藏难度/考法'
                  : locale === 'en'
                    ? 'Show Difficulty / Type'
                    : '显示难度/考法'}
              </span>
            </button>
          )}
          <span className="text-xs text-muted-foreground tabular-nums">
            {formatMarks(question.marks, locale)}
          </span>
          {question.sourceRef && (
            <span className="font-mono text-[11px] text-muted-foreground">
              {question.sourceRef}
            </span>
          )}
          {!isStrictExamLive && (autoShowQuestionTags || showPracticeTagToggle) && (
            <>
              <span
                aria-hidden="true"
                className="mx-1 h-3.5 w-px bg-border-strong/75"
              />
              {autoShowQuestionTags ? (
                <QuestionTagPicker
                  courseId={resolvedCourseId}
                  examId={resolvedExamId}
                  questionId={question.id}
                  locale={locale}
                  compact
                  dataTestIdPrefix={`question-card-tags-${question.id}`}
                />
              ) : (
                <div className="inline-flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="question-tags-visibility-toggle"
                    aria-pressed={showPracticeTagsEarly}
                    onClick={() => setShowPracticeTagsEarly((v) => !v)}
                    className={cn(
                      'inline-flex h-5 items-center gap-1 rounded-full border px-2 text-[10.5px] font-medium transition-colors cursor-pointer',
                      'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      showPracticeTagsEarly
                        ? 'border-primary/45 bg-primary-soft/45 text-primary'
                        : 'border-border/80 bg-surface-subtle/60 text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Tag className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>
                      {showPracticeTagsEarly
                        ? locale === 'en'
                          ? `Hide Tags (${questionTagCount})`
                          : `隐藏标签 (${questionTagCount})`
                        : locale === 'en'
                          ? `Tags (${questionTagCount})`
                          : `标签 (${questionTagCount})`}
                    </span>
                  </button>
                  {showPracticeTagsEarly && (
                    <QuestionTagPicker
                      courseId={resolvedCourseId}
                      examId={resolvedExamId}
                      questionId={question.id}
                      locale={locale}
                      compact
                      dataTestIdPrefix={`question-card-tags-${question.id}`}
                    />
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Deselectable Confidence Radio Chips (hidden in live strict exam) */}
          {!isStrictExamLive && (
            <div
              role="radiogroup"
              aria-label={locale === 'en' ? 'Answer confidence' : '答题置信度'}
              data-testid="question-confidence-radiogroup"
              className="inline-flex items-center gap-1"
            >
              {CONFIDENCE_VALUES.map((val) => {
                const isSelected = response.confidence === val;
                return (
                  <button
                    key={val}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    data-testid={`question-confidence-${val}`}
                    onClick={() =>
                      onUpdateResponse({
                        confidence: isSelected ? undefined : val,
                      })
                    }
                    title={
                      isSelected
                        ? locale === 'en'
                          ? 'Click again to deselect'
                          : '再次点击取消选择'
                        : undefined
                    }
                    className={cn(
                      'inline-flex h-6 items-center rounded-full border px-2 text-[11px] font-medium transition-colors cursor-pointer',
                      'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      isSelected
                        ? val === 'sure'
                          ? 'border-sem-ok/45 bg-sem-ok-soft text-sem-ok font-semibold'
                          : val === 'unsure'
                            ? 'border-sem-warn/45 bg-sem-warn-soft text-sem-warn font-semibold'
                            : 'border-sem-core/45 bg-sem-core-soft text-sem-core font-semibold'
                        : 'border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                    )}
                  >
                    {getConfidenceLabel(val, locale)}
                  </button>
                );
              })}
            </div>
          )}

          {/* ACV Triangle Doubt Flag (hidden after exam submission) */}
          {showDoubtButton && (
            <Button
              size="xs"
              variant="outline"
              data-testid="question-doubt-toggle"
              aria-pressed={Boolean(response.flagged)}
              onClick={() => onUpdateResponse({ flagged: !response.flagged })}
              style={response.flagged ? DOUBT_FLAG_ACTIVE_SURFACE_STYLE : undefined}
            >
              <DoubtTriangleFlagIcon
                active={Boolean(response.flagged)}
                className="h-3.5 w-3.5"
              />
              {response.flagged
                ? locale === 'en'
                  ? 'Marked Doubt'
                  : '已标存疑'
                : locale === 'en'
                  ? 'Mark Doubt (F)'
                  : '标记存疑 (F)'}
            </Button>
          )}

          {/* Ask AI Tutor (strictly hidden during live strict exam) */}
          {!isStrictExamLive && (
            <Button
              size="xs"
              variant="soft"
              data-testid="question-ask-ai"
              onClick={() =>
                openAiTutor({
                  examId: resolvedExamId,
                  questionId: question.id,
                  conceptId: question.conceptIds[0],
                  sourceLabel: `Q${index + 1}`,
                })
              }
              title={
                locale === 'en'
                  ? 'Ask AI Tutor about this question or solution'
                  : '向 AI 助教提问本题思路或解析'
              }
            >
              <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
              {t('study.askAi')}
            </Button>
          )}
        </div>
      </div>

      {/* Unified Paper-Style Single-Column Question Body */}
      {questionCore}
    </div>
  );
}

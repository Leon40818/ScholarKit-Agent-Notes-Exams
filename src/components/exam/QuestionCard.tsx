import React from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Flag,
  HelpCircle,
  Image as ImageIcon,
  Lightbulb,
  Network,
  Sparkles,
  Strikethrough,
  XCircle,
} from 'lucide-react';
import type { CompiledQuestion, CompiledQuestionMedia, CompiledQuestionPart } from '@schema/index';
import type { ConfidenceLevel, QuestionResponse } from '@/engine/db';
import { useStudy } from '@/engine/study-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DiagramViewport } from '@/components/study/DiagramViewport';
import { ImageViewport } from '@/components/study/ImageViewport';
import { RichHtml } from '@/components/study/RichHtml';
import { hasQuestionAnswer, updatePartRubricSelection } from './grading';
import { cn, isObjectiveType } from '@/lib/utils';

const TYPE_LABEL: Record<CompiledQuestion['type'], string> = {
  single_choice: '单选题',
  multi_choice: '多选题',
  true_false: '判断题',
  roman_combo: '组合选择题',
  fill_blank: '填空题',
  code_trace: '代码追踪 · 自评',
  short_answer: '简答 / 论述 · 自评',
  composite: '综合大题 · 分小问',
};

const PART_KIND_LABEL: Record<CompiledQuestionPart['kind'], string> = {
  fill_blank: '填空 · 自动判分',
  calculation: '计算推导 · 自评',
  code_trace: '代码追踪 · 自评',
  short_answer: '简答论述 · 自评',
};

const COGNITIVE_LABEL: Record<CompiledQuestion['cognitiveLevel'], string> = {
  recall: '记忆提取',
  understanding: '概念理解',
  application: '应用推演',
  analysis: '分析诊断',
};

const CONFIDENCE_OPTIONS: Array<{ value: ConfidenceLevel; label: string }> = [
  { value: 'sure', label: '确定' },
  { value: 'unsure', label: '犹豫' },
  { value: 'guess', label: '蒙的' },
];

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
  const kindLabel =
    media.type === 'image'
      ? '题目插图'
      : media.type === 'mermaid'
        ? '结构 / 流程图'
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
          <KindIcon className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span className="truncate">{media.caption || media.alt || kindLabel}</span>
        </div>
        <span className="shrink-0 text-[11px] text-muted-foreground">{kindLabel}</span>
      </div>

      {media.type === 'image' && media.dataUri && (
        <ImageViewport
          key={`${questionId}:${media.id}`}
          src={media.dataUri}
          alt={media.alt || media.caption || '题目插图'}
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

export function QuestionCard({
  examId,
  question,
  index,
  total,
  mode,
  examFinished,
  response,
  onUpdateResponse,
  onCheckPractice,
}: {
  examId?: string;
  question: CompiledQuestion;
  index: number;
  total: number;
  mode: 'practice' | 'exam';
  examFinished: boolean;
  response: QuestionResponse;
  onUpdateResponse: (patch: Partial<QuestionResponse>) => void;
  onCheckPractice: () => void;
}) {
  const {
    activeCourse,
    openConceptDrawer,
    openAiTutor,
    inspectedMedia,
    openMediaInspector,
    closeMediaInspector,
  } = useStudy();
  const [showHint, setShowHint] = React.useState(false);
  const resolvedExamId = examId || question.examId;

  React.useEffect(() => {
    setShowHint(false);
  }, [question.id]);

  const revealFeedback =
    (mode === 'practice' && Boolean(response.submitted)) || examFinished;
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
        alt: media.alt || media.caption || '题目插图',
        title: media.caption || media.alt || '题目插图对照视图',
        aspectRatio,
      });
    } else if (media.type === 'mermaid' && (media.svgLight || media.svgDark)) {
      openMediaInspector({
        id: inspectId,
        kind: 'mermaid',
        svgLight: media.svgLight,
        svgDark: media.svgDark,
        title: media.caption || '题目流程图对照视图',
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
      <div className="rounded-xl border border-border bg-surface p-5">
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
              <Lightbulb className="h-3.5 w-3.5" />
              {showHint ? '收起解题思路提示' : '需要一点提示？'}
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
                ? '可多选；按数字或字母键快速勾选'
                : '单选；按 1–4 / A–D 快速作答'}
            </span>
            <span>右键选项或点删除线可排除干扰项</span>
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
                      title={isEliminated ? '恢复选项' : '划除干扰项（右键亦可）'}
                      aria-label={`排除选项 ${opt.key} (快捷键位置 ${oIdx + 1})`}
                      className={cn(
                        'mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer',
                        isEliminated && 'text-sem-core bg-sem-core-soft',
                      )}
                    >
                      <Strikethrough className="h-3.5 w-3.5" />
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
        <div className="rounded-xl border border-border bg-surface p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">
              按图示编号逐空作答（共 {question.blanks.length} 空 · 支持按空部分给分）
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
                答对 {correctBlankCount} / {question.blanks.length} 空 · 得{' '}
                {response.earnedMarks ?? 0} / {question.marks} 分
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
                          提示：{blank.hint}
                        </span>
                      )}
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {blank.marks} 分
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
                              <CheckCircle2 className="h-3.5 w-3.5" />+{blank.marks} 分
                            </>
                          ) : (
                            <>
                              <XCircle className="h-3.5 w-3.5" />0 分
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
                    placeholder={blank.placeholder || '输入该空对应的英文术语或数值...'}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-75"
                  />

                  {revealFeedback && (
                    <p className="text-xs text-sem-ok font-medium">
                      标准参考答案：
                      <code className="rounded bg-background/80 px-1.5 py-0.5 font-mono text-foreground">
                        {blank.acceptedAnswers[0]}
                      </code>
                      {blank.acceptedAnswers.length > 1 && (
                        <span className="ml-2 font-normal text-muted-foreground">
                          （亦接受：{blank.acceptedAnswers.slice(1).join(' / ')}）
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
        <div className="rounded-xl border border-border bg-surface p-4 space-y-2">
          <label className="block text-xs font-medium text-muted-foreground">
            填写你的最终答案（忽略多余空格）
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
            placeholder="例如：T2 -> T1 -> T3"
            className="w-full rounded-lg border border-border bg-background px-3.5 py-2.5 font-mono text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-75"
          />
          {revealFeedback && question.acceptedAnswers && (
            <p className="text-xs text-sem-ok font-medium">
              标准参考答案：<code className="font-mono">{question.acceptedAnswers[0]}</code>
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
                    <Badge variant="neutral">{PART_KIND_LABEL[part.kind]}</Badge>
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                      {part.marks} 分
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
                      小问得分：{partEarned} / {part.marks} 分
                    </Badge>
                  )}
                </div>

                <RichHtml html={part.promptHtml} className="text-sm" />

                {/* Sub-part Type A: Auto-graded Fill Blank (single or multi-blank) */}
                {isPartFill && part.blanks && part.blanks.length > 0 && (
                  <div className="space-y-2.5">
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
                            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                              {blank.marks} 分
                              {revealFeedback && (ok ? ' · ✓' : ' · ✕')}
                            </span>
                          </div>
                          <input
                            type="text"
                            disabled={revealFeedback}
                            value={val}
                            onChange={(e) =>
                              updatePartBlankValue(part.id, blank.id, e.target.value)
                            }
                            placeholder={blank.placeholder || '填写答案...'}
                            className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-75"
                          />
                          {revealFeedback && (
                            <p className="text-xs text-sem-ok font-medium">
                              参考答案：
                              <code className="font-mono">{blank.acceptedAnswers[0]}</code>
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {isPartFill && (!part.blanks || part.blanks.length === 0) && (
                  <div className="space-y-2">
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
                      placeholder="填写本小问答案..."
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
                        标准参考答案：
                        <code className="font-mono">{part.acceptedAnswers[0]}</code>
                      </p>
                    )}
                  </div>
                )}

                {/* Sub-part Type B: Subjective Draft + Bilingual Reference + Rubric */}
                {!isPartFill && (
                  <div className="space-y-3">
                    <textarea
                      rows={3}
                      value={response.partDrafts?.[part.id] ?? ''}
                      onChange={(e) => updatePartDraft(part.id, e.target.value)}
                      placeholder={`在此写下 ${part.label} 的英文要点、计算步骤或推理...`}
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
                              展开 {part.label} 忠实中文译文对照
                            </summary>
                            <div className="mt-2 border-t border-border/60 pt-2">
                              <RichHtml html={part.referenceAnswerZhHtml} className="text-sm" />
                            </div>
                          </details>
                        )}

                        {part.rubric && part.rubric.length > 0 && (
                          <div className="rounded-lg border border-primary/25 bg-primary-soft/25 p-3.5 space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-semibold text-foreground">
                                {part.label} 评分点自评（点击勾选得分）
                              </span>
                              <span className="font-mono text-xs font-semibold text-primary tabular-nums">
                                {partEarned} / {part.marks} 分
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
                                      {checked && <Check className="h-3 w-3" />}
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-medium text-foreground">
                                          {item.criterionZh}
                                        </span>
                                        <span className="shrink-0 font-mono text-[11px] font-semibold text-primary tabular-nums">
                                          +{item.marks} 分
                                        </span>
                                      </div>
                                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                                        {item.criterionEn}
                                      </p>
                                    </div>
                                  </button>
                                );
                              })}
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
        <div className="rounded-xl border border-border bg-surface p-4 space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-foreground">
              你的作答草稿（先主动写出英文要点或推理，再对照 Rubric 逐条自评）
            </label>
            <span className="text-[11px] text-muted-foreground">自动本地保存</span>
          </div>
          <textarea
            rows={5}
            value={response.draftText ?? ''}
            onChange={(e) => onUpdateResponse({ draftText: e.target.value })}
            placeholder="在此写下你的英文答案要点、推导过程或代码分析..."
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
                    展开忠实中文译文对照
                  </summary>
                  <div className="mt-2.5 pt-2.5 border-t border-border/60">
                    <RichHtml html={question.referenceAnswerZhHtml} className="text-sm" />
                  </div>
                </details>
              )}

              {question.rubric && question.rubric.length > 0 && (
                <div className="rounded-lg border border-primary/25 bg-primary-soft/25 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-foreground">
                      逐条评分点自评（Rubric Self-Grader）
                    </p>
                    <Badge variant="primary" className="tabular-nums">
                      自评得分：{response.earnedMarks ?? 0} / {question.marks} 分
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
                            {checked && <Check className="h-3 w-3" />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-medium text-foreground">
                                {item.criterionZh}
                              </span>
                              <span className="shrink-0 font-mono text-[11px] font-semibold text-primary tabular-nums">
                                +{item.marks} 分
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {item.criterionEn}
                            </p>
                          </div>
                        </button>
                      );
                    })}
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
              ? '写完答案或草稿后点击核对：填空小问自动判分，简答小问逐条勾选 Rubric 自评'
              : '按 Enter 或点击按钮立即判分并查看解析'}
          </span>
          <Button
            onClick={onCheckPractice}
            disabled={!needsSelfGrade && !hasAnswerInput}
          >
            {needsSelfGrade ? '核对参考答案并自评' : '检查本题答案 (Enter)'}
          </Button>
        </div>
      )}

      {/* Unified Feedback & Knowledge Traceability Card */}
      {revealFeedback && (
        <div className="rounded-xl border border-border bg-surface p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {response.isCorrect ? (
                <CheckCircle2 className="h-4.5 w-4.5 text-sem-ok" />
              ) : (needsSelfGrade || isMultiBlank) && (response.earnedMarks ?? 0) > 0 ? (
                <HelpCircle className="h-4.5 w-4.5 text-sem-warn" />
              ) : (
                <XCircle className="h-4.5 w-4.5 text-sem-core" />
              )}
              <span className="text-sm font-semibold text-foreground">
                {response.isCorrect
                  ? needsSelfGrade
                    ? '大题已达标（≥ 75%）'
                    : '回答正确'
                  : needsSelfGrade
                    ? '请对照上方参考答案与 Rubric 完成自评勾选'
                    : isMultiBlank && (response.earnedMarks ?? 0) > 0
                      ? '部分空位正确 — 失分项已自动收入错题与 FSRS 复习队列'
                      : '回答有误 — 已自动收入错题与 FSRS 复习队列'}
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
              得分 {response.earnedMarks ?? 0} / {question.marks}
            </Badge>
          </div>

          {isHypercorrection && (
            <div className="flex items-center gap-2 rounded-lg border border-sem-core/30 bg-sem-core-soft px-3 py-2 text-xs text-sem-core">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                高置信度误判提醒：你标记为「确定」但答错了，这类误区记忆修复效果最强，建议立刻点开右侧原知识卡核对边界条件！
              </span>
            </div>
          )}

          {isLuckyGuess && (
            <div className="flex items-center gap-2 rounded-lg border border-sem-warn/30 bg-sem-warn-soft px-3 py-2 text-xs text-sem-warn">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                低置信度蒙对提醒：虽答对了但标记为「蒙的」，系统已同步记入薄弱队列，避免考前产生虚假熟练感。
              </span>
            </div>
          )}

          <div className="rounded-lg bg-surface-subtle/70 p-3.5">
            <p className="mb-1.5 text-xs font-semibold text-foreground">核心中文解析</p>
            <RichHtml html={question.explanationHtml} className="text-sm" />
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs text-muted-foreground">点击不离场查阅原知识点：</span>
            {question.conceptIds.map((cid) => (
              <Button
                key={cid}
                size="xs"
                variant="soft"
                onClick={() => openConceptDrawer(cid)}
              >
                <BookOpen className="h-3.5 w-3.5" />
                {activeCourse.concepts[cid]?.concept.titleZh ?? cid}
              </Button>
            ))}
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
      className="space-y-5"
    >
      {/* Question Meta Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-semibold text-primary tabular-nums">
            Q{index + 1} / {total}
          </span>
          <Badge variant="default">{TYPE_LABEL[question.type]}</Badge>
          {question.media && question.media.length > 0 && (
            <Badge variant="primary">图文结合</Badge>
          )}
          <Badge variant="neutral">{COGNITIVE_LABEL[question.cognitiveLevel]}</Badge>
          <span className="text-xs text-muted-foreground tabular-nums">
            {question.marks} 分
          </span>
          {question.sourceRef && (
            <span className="font-mono text-[11px] text-muted-foreground">
              {question.sourceRef}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Confidence Picker */}
          <div
            role="group"
            aria-label="答题置信度"
            className="inline-flex items-center rounded-md border border-border bg-surface-subtle p-0.5 text-[11px]"
          >
            {CONFIDENCE_OPTIONS.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => onUpdateResponse({ confidence: c.value })}
                className={cn(
                  'rounded px-2 py-0.5 transition-colors cursor-pointer',
                  response.confidence === c.value
                    ? 'bg-surface font-medium text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {c.label}
              </button>
            ))}
          </div>

          <Button
            size="xs"
            variant={response.flagged ? 'soft' : 'outline'}
            onClick={() => onUpdateResponse({ flagged: !response.flagged })}
            className={response.flagged ? 'text-sem-warn bg-sem-warn-soft' : ''}
          >
            <Flag className="h-3.5 w-3.5" />
            {response.flagged ? '已标旗' : '标旗 (F)'}
          </Button>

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
            title="向 AI 助教提问本题思路或解析"
          >
            <Sparkles className="h-3.5 w-3.5" />
            问 AI
          </Button>
        </div>
      </div>

      {/* Unified Paper-Style Single-Column Question Body */}
      {questionCore}
    </div>
  );
}

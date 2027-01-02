import { useMemo } from 'react';
import {
  Award,
  CheckCircle2,
  Clock,
  Copy,
  EyeOff,
  ListOrdered,
  Maximize2,
  ShieldCheck,
  Target,
} from 'lucide-react';
import type { CompiledExam, CompiledQuestion, QuestionType } from '@schema/index';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { useI18n } from '@/lib/i18n';

export interface ExamQuestionTypeBreakdownItem {
  type: QuestionType;
  labelZh: string;
  labelEn: string;
  count: number;
  marks: number;
  partCount: number;
}

export interface ExamBriefingSummary {
  durationMinutes: number;
  totalQuestions: number;
  totalMarks: number;
  passingPercent: number;
  passingMarks: number;
  breakdown: ExamQuestionTypeBreakdownItem[];
}

export interface ExamBriefingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exam: Pick<
    CompiledExam,
    'title' | 'subtitle' | 'timeLimitMinutes' | 'passingPercent' | 'instructionsHtml'
  >;
  questions: readonly CompiledQuestion[];
  /** Optional custom paper title override (e.g. wrong-item drill or custom subset). */
  displayTitle?: string;
  /** Called when the user confirms starting Strict Fullscreen CBT Mock Exam. */
  onConfirmStart: () => void;
  /** Optional cancel handler invoked alongside closing the dialog. */
  onCancel?: () => void;
}

const QUESTION_TYPE_ORDER: readonly QuestionType[] = [
  'single_choice',
  'multi_choice',
  'true_false',
  'roman_combo',
  'fill_blank',
  'code_trace',
  'short_answer',
  'composite',
];

const QUESTION_TYPE_LABELS: Readonly<
  Record<QuestionType, { zh: string; en: string }>
> = {
  single_choice: { zh: '单选题', en: 'Single Choice' },
  multi_choice: { zh: '多选题', en: 'Multiple Choice' },
  true_false: { zh: '判断题', en: 'True / False' },
  roman_combo: { zh: '组合选择题', en: 'Combination Choice' },
  fill_blank: { zh: '填空题', en: 'Fill in the Blank' },
  code_trace: { zh: '代码追踪 · 自评', en: 'Code Trace · Self-Graded' },
  short_answer: { zh: '简答 / 论述 · 自评', en: 'Short Answer · Self-Graded' },
  composite: { zh: '综合大题 · 分小问', en: 'Composite · Multi-Part' },
};

function roundMarks(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Computes exam KPI metrics and per-question-type counts/marks breakdown from live questions.
 */
export function computeExamBriefingSummary(
  exam: Pick<CompiledExam, 'timeLimitMinutes' | 'passingPercent'>,
  questions: readonly CompiledQuestion[],
): ExamBriefingSummary {
  const buckets = new Map<
    QuestionType,
    { count: number; marks: number; partCount: number }
  >();

  let totalMarksRaw = 0;
  for (const q of questions) {
    const marks = typeof q.marks === 'number' && Number.isFinite(q.marks) ? q.marks : 0;
    totalMarksRaw += marks;
    const prev = buckets.get(q.type) ?? { count: 0, marks: 0, partCount: 0 };
    prev.count += 1;
    prev.marks = roundMarks(prev.marks + marks);
    prev.partCount += Array.isArray(q.parts) ? q.parts.length : 0;
    buckets.set(q.type, prev);
  }

  const breakdown: ExamQuestionTypeBreakdownItem[] = [];
  for (const type of QUESTION_TYPE_ORDER) {
    const bucket = buckets.get(type);
    if (!bucket) continue;
    const meta = QUESTION_TYPE_LABELS[type];
    breakdown.push({
      type,
      labelZh: meta.zh,
      labelEn: meta.en,
      count: bucket.count,
      marks: bucket.marks,
      partCount: bucket.partCount,
    });
  }

  const totalMarks = roundMarks(totalMarksRaw);
  const passingPercent = Math.max(0, Math.min(100, Math.round(exam.passingPercent)));
  const passingMarks = Math.round(((totalMarks * passingPercent) / 100) * 10) / 10;

  return {
    durationMinutes: Math.max(1, Math.round(exam.timeLimitMinutes)),
    totalQuestions: questions.length,
    totalMarks,
    passingPercent,
    passingMarks,
    breakdown,
  };
}

/**
 * Pre-exam CBT briefing modal displayed before switching from Practice into Strict Fullscreen Mock Exam.
 */
export function ExamBriefingDialog({
  open,
  onOpenChange,
  exam,
  questions,
  displayTitle,
  onConfirmStart,
  onCancel,
}: ExamBriefingDialogProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';

  const summary = useMemo(
    () => computeExamBriefingSummary(exam, questions),
    [exam, questions],
  );

  const paperTitle = displayTitle ?? exam.title;

  const handleCancel = () => {
    onCancel?.();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="standard"
        data-testid="exam-briefing-dialog"
        className="flex max-h-[min(88dvh,760px)] flex-col overflow-hidden p-0"
      >
        {/* Header */}
        <div className="sk-modal-header shrink-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
              <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <DialogTitle>
              {isEn
                ? 'Exam Briefing · Strict CBT Mock Mode'
                : '考前须知 · 进入全屏严格模考'}
            </DialogTitle>
          </div>
          <DialogDescription className="mt-1.5">
            {isEn
              ? `${paperTitle} — review exam structure and strict CBT rules before starting.`
              : `${paperTitle} — 请核对本卷题型分值结构与严格模考规则后确认开考。`}
          </DialogDescription>
        </div>

        {/* Scrollable Body */}
        <div className="sk-modal-body flex-1 space-y-4 overflow-y-auto sk-scroll-pane">
          {/* KPI Summary Row */}
          <div
            data-testid="exam-briefing-kpi-grid"
            className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 tabular-nums"
          >
            <div className="rounded-xl border border-border bg-surface-subtle/70 px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                <Clock className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                <span>{isEn ? 'Duration' : '考试时长'}</span>
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-foreground">
                {summary.durationMinutes}
                <span className="ml-1 font-sans text-xs font-normal text-muted-foreground">
                  {isEn ? 'min' : '分钟'}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface-subtle/70 px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                <ListOrdered className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                <span>{isEn ? 'Questions' : '总题量'}</span>
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-foreground">
                {summary.totalQuestions}
                <span className="ml-1 font-sans text-xs font-normal text-muted-foreground">
                  {isEn ? 'items' : '题'}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface-subtle/70 px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                <Award className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                <span>{isEn ? 'Total Marks' : '试卷总分'}</span>
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-foreground">
                {summary.totalMarks}
                <span className="ml-1 font-sans text-xs font-normal text-muted-foreground">
                  {isEn ? 'pts' : '分'}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface-subtle/70 px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                <Target className="h-3.5 w-3.5 text-sem-ok" strokeWidth={1.75} />
                <span>{isEn ? 'Pass Line' : '及格线'}</span>
              </div>
              <div className="mt-1 flex items-baseline gap-1.5 font-mono text-lg font-bold text-foreground">
                <span>{summary.passingPercent}%</span>
                <span className="font-sans text-[11px] font-normal text-muted-foreground">
                  {isEn
                    ? `(${summary.passingMarks} pts)`
                    : `(${summary.passingMarks} 分)`}
                </span>
              </div>
            </div>
          </div>

          {/* Per-Question-Type Breakdown Table */}
          <div className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="flex items-center justify-between border-b border-border bg-surface-subtle/60 px-3.5 py-2">
              <span className="text-xs font-semibold text-foreground">
                {isEn ? 'Question-Type Breakdown' : '题型与分值分布'}
              </span>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {isEn
                  ? `${summary.breakdown.length} type(s)`
                  : `共 ${summary.breakdown.length} 种题型`}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table
                data-testid="exam-briefing-breakdown-table"
                className="w-full border-collapse text-xs"
              >
                <thead>
                  <tr className="border-b border-border bg-surface-subtle/30 text-left text-[11px] font-medium text-muted-foreground">
                    <th className="px-3.5 py-2 font-medium">
                      {isEn ? 'Question Type' : '题型'}
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      {isEn ? 'Count' : '题数'}
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      {isEn ? 'Subtotal Marks' : '分值小计'}
                    </th>
                    <th className="px-3.5 py-2 text-right font-medium">
                      {isEn ? 'Weight' : '分值占比'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70 tabular-nums">
                  {summary.breakdown.map((row) => {
                    const weightPct =
                      summary.totalMarks > 0
                        ? Math.round((row.marks / summary.totalMarks) * 100)
                        : 0;
                    return (
                      <tr key={row.type} className="text-foreground">
                        <td className="px-3.5 py-2 font-medium">
                          <span>{isEn ? row.labelEn : row.labelZh}</span>
                          {row.type === 'composite' && row.partCount > 0 && (
                            <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                              {isEn
                                ? `(${row.partCount} sub-parts)`
                                : `（含 ${row.partCount} 小问）`}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-muted-foreground">
                          {row.count}
                          {isEn ? '' : ' 题'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-foreground">
                          {row.marks}
                          {isEn ? ' pts' : ' 分'}
                        </td>
                        <td className="px-3.5 py-2 text-right font-mono text-muted-foreground">
                          {weightPct}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-border bg-surface-subtle/50 font-semibold text-foreground tabular-nums">
                    <td className="px-3.5 py-2">{isEn ? 'Total' : '合计'}</td>
                    <td className="px-3 py-2 text-right font-mono">
                      {summary.totalQuestions}
                      {isEn ? '' : ' 题'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-primary">
                      {summary.totalMarks}
                      {isEn ? ' pts' : ' 分'}
                    </td>
                    <td className="px-3.5 py-2 text-right font-mono">100%</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Strict CBT Rules Card */}
          <div
            data-testid="exam-briefing-rules-card"
            className="rounded-xl border border-border bg-surface-subtle/60 p-3.5 space-y-2.5"
          >
            <div className="text-xs font-semibold text-foreground">
              {isEn ? 'Strict CBT Mock Rules' : '严格模考环境说明'}
            </div>

            <ul className="space-y-2 text-xs leading-relaxed text-muted-foreground">
              <li className="flex items-start gap-2">
                <Maximize2
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary"
                  strokeWidth={1.75}
                />
                <span>
                  {isEn
                    ? 'Enters browser fullscreen automatically (falls back gracefully if blocked; if you exit via Esc, you can re-enter anytime from the top bar).'
                    : '确认后自动尝试进入浏览器全屏模考（若被浏览器策略拦截可平滑继续作答；按 Esc 退出全屏后可随时从顶栏一键重进）。'}
                </span>
              </li>

              <li className="flex items-start gap-2">
                <EyeOff
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sem-warn"
                  strokeWidth={1.75}
                />
                <span>
                  {isEn
                    ? 'Hides AI Tutor, floating selection bar, difficulty/assessment badges, confidence selector, and custom tags until final submission.'
                    : '交卷前将自动隐藏 AI 助教、划词悬浮菜单、难度/考法标签、把握度选择与自定义题目标签，模拟真实考场界面。'}
                </span>
              </li>

              <li className="flex items-start gap-2">
                <CheckCircle2
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sem-ok"
                  strokeWidth={1.75}
                />
                <span>
                  {isEn
                    ? 'Retains Mark Doubt (F), right-click option strikethrough, independent Floating Scientific Calculator, and Drawing Scratchpad.'
                    : '保留考场桌面工具：标记存疑 (F)、右键划除干扰项、独立悬浮科学计算器与手写/贴字草稿本。'}
                </span>
              </li>

              <li className="flex items-start gap-2">
                <Copy
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary"
                  strokeWidth={1.75}
                />
                <span>
                  {isEn
                    ? 'Preserves native browser text selection and Ctrl+C so you can copy numbers or formulas straight into the scratchpad.'
                    : '完整保留浏览器原生文本选中与 Ctrl+C 复制，便于将题干数值或公式直接 Ctrl+V 贴入草稿本演算。'}
                </span>
              </li>
            </ul>
          </div>
        </div>

        {/* Footer */}
        <div className="sk-modal-footer flex shrink-0 items-center justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="exam-briefing-cancel-btn"
            onClick={handleCancel}
          >
            {isEn ? 'Stay in Practice' : '暂不进入'}
          </Button>
          <Button
            type="button"
            size="sm"
            data-testid="exam-briefing-confirm-btn"
            onClick={onConfirmStart}
          >
            <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>
              {isEn ? 'Start Fullscreen Mock Exam' : '确认开始全屏模考'}
            </span>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

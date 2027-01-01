import { CheckCircle2, Clock, Coffee, ShieldCheck, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatHumanFocusDuration } from '@/lib/study-focus-timer';
import { useI18n, type UiLocale } from '@/lib/i18n';

export type SupportiveExitContext = 'flashcards' | 'exam' | 'errors' | 'cram';

export interface SupportiveExitGateInput {
  /** Verified active focus duration in seconds for this session. */
  activeSec: number;
  /** Number of items reviewed, answered, or mastered in this session. */
  completedCount: number;
}

/**
 * Smart zero-annoyance gate:
 * Returns `false` when the learner stayed under 20s with 0 completed items (accidental entry),
 * allowing instant silent exit without unnecessary confirmation prompts.
 */
export function shouldPromptSupportiveExit({
  activeSec,
  completedCount,
}: SupportiveExitGateInput): boolean {
  const safeSec = Number.isFinite(activeSec) ? Math.max(0, activeSec) : 0;
  const safeCount = Number.isFinite(completedCount) ? Math.max(0, Math.floor(completedCount)) : 0;
  if (safeSec < 20 && safeCount === 0) {
    return false;
  }
  return true;
}

export interface SupportiveExitCopyInput {
  context: SupportiveExitContext;
  activeSec: number;
  completedCount: number;
  remainingCount?: number;
  locale: UiLocale;
}

export interface SupportiveExitCopy {
  title: string;
  encouragement: string;
  completedLabel: string;
  reassurance: string;
  continueLabel: string;
  exitLabel: string;
  isLongFocus: boolean;
}

export function buildSupportiveExitCopy({
  context,
  activeSec,
  completedCount,
  remainingCount,
  locale,
}: SupportiveExitCopyInput): SupportiveExitCopy {
  const isEn = locale === 'en';
  const safeSec = Math.max(0, Math.floor(Number.isFinite(activeSec) ? activeSec : 0));
  const safeCompleted = Math.max(0, Math.floor(Number.isFinite(completedCount) ? completedCount : 0));
  const safeRemaining =
    typeof remainingCount === 'number' && Number.isFinite(remainingCount) && remainingCount > 0
      ? Math.floor(remainingCount)
      : 0;
  const durationLabel = formatHumanFocusDuration(Math.max(1, safeSec), locale);
  const isLongFocus = safeSec >= 1500; // >= 25 minutes

  const completedLabel = (() => {
    switch (context) {
      case 'exam':
        return isEn
          ? `${safeCompleted} ${safeCompleted === 1 ? 'question answered' : 'questions answered'}`
          : `已作答 ${safeCompleted} 题`;
      case 'errors':
        return isEn
          ? `${safeCompleted} ${safeCompleted === 1 ? 'weak item practiced' : 'weak items practiced'}`
          : `已攻克/重练 ${safeCompleted} 项`;
      case 'cram':
        return isEn
          ? `${safeCompleted} ${safeCompleted === 1 ? 'core card reviewed' : 'core cards reviewed'}`
          : `已速览 ${safeCompleted} 张核心卡`;
      default:
        return isEn
          ? `${safeCompleted} ${safeCompleted === 1 ? 'card reviewed' : 'cards reviewed'}`
          : `已复习 ${safeCompleted} 张记忆卡`;
    }
  })();

  let title: string;
  let encouragement: string;

  if (safeRemaining > 0 && safeRemaining <= 5) {
    title = isEn ? 'Almost at the finish line' : '距离本轮收官只差一步';
    encouragement = isEn
      ? `Only ${safeRemaining} ${safeRemaining === 1 ? 'item remains' : 'items remain'} in this round. A couple more minutes will wrap it up cleanly—or feel free to save and rest now.`
      : `本轮只剩最后 ${safeRemaining} 项，再花一两分钟就能漂亮收官；如果有点累，现在保存休息也完全没问题。`;
  } else if (isLongFocus) {
    title = isEn ? 'Great focus — time for a breather?' : '专注得很扎实，先休息一下吗？';
    encouragement = isEn
      ? `You have stayed focused for ${durationLabel}. Stepping away for a short break helps your brain consolidate what you just studied.`
      : `你已经持续专注了 ${durationLabel}，适当停下来放松几分钟，反而更有利于刚刚学过的内容沉淀为长期记忆。`;
  } else if (context === 'errors' && safeCompleted > 0) {
    title = isEn ? 'Solid progress on weak spots' : '这一轮薄弱点攻克得很稳';
    encouragement = isEn
      ? `You worked through ${safeCompleted} tricky ${safeCompleted === 1 ? 'item' : 'items'} in ${durationLabel}. Every mistake you untangle now is points earned later.`
      : `本次你专注了 ${durationLabel}，已经扎实重练了 ${safeCompleted} 道薄弱题。每一次把易错点彻底搞透，都是在稳步提分。`;
  } else if (safeCompleted > 0) {
    title = isEn ? 'Pause and save your progress?' : '先暂存进度、稍后再继续？';
    encouragement = isEn
      ? `Nice steady pace—${completedLabel} over ${durationLabel}. Every short focused session adds up.`
      : `节奏很稳，本次已专注 ${durationLabel}（${completedLabel}）。每一次扎实的短时投入都在悄悄拉开差距。`;
  } else {
    title = isEn ? 'Save and head back?' : '准备先返回了吗？';
    encouragement = isEn
      ? `You have spent ${durationLabel} thinking through the material. You can pick right back up whenever you are ready.`
      : `刚刚已经专注思考了 ${durationLabel}，随时可以先离开整理思路，下次回来无缝衔接。`;
  }

  return {
    title,
    encouragement,
    completedLabel,
    reassurance: isEn
      ? 'All progress, mastery ratings, and notes are safely saved locally and will never be lost.'
      : '当前全部学习进度、熟练度与批注已实时安全保存至本地，退出绝不丢失。',
    continueLabel: isEn ? 'Continue Studying' : '继续学习',
    exitLabel: isEn ? 'Save & Exit Safely' : '安全保存并退出',
    isLongFocus,
  };
}

export interface SupportiveExitDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  context: SupportiveExitContext;
  /** Verified active focus seconds for this session. */
  activeSec: number;
  /** Completed cards/questions/items count in this session. */
  completedCount: number;
  /** Optional remaining items in the active session queue. */
  remainingCount?: number;
  /** Optional custom unit label override for the completed metric. */
  completedLabelOverride?: string;
  onContinue: () => void;
  onConfirmExit: () => void;
}

/**
 * Reusable warm, encouraging exit confirmation modal (Contract C9 skeleton, zero jargon, zero emojis).
 */
export function SupportiveExitDialog({
  open,
  onOpenChange,
  context,
  activeSec,
  completedCount,
  remainingCount,
  completedLabelOverride,
  onContinue,
  onConfirmExit,
}: SupportiveExitDialogProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const copy = buildSupportiveExitCopy({
    context,
    activeSec,
    completedCount,
    remainingCount,
    locale,
  });
  const formattedDuration = formatHumanFocusDuration(Math.max(0, activeSec), locale);
  const completedMetricText = completedLabelOverride ?? copy.completedLabel;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="narrow"
        data-testid="supportive-exit-dialog"
        className="p-6"
      >
        <div className="space-y-4">
          {/* Header with gentle icon accent */}
          <div className="flex items-start gap-3 pr-6">
            <span
              aria-hidden="true"
              className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary"
            >
              {copy.isLongFocus ? (
                <Coffee className="h-4.5 w-4.5" strokeWidth={1.75} />
              ) : (
                <Sparkles className="h-4.5 w-4.5" strokeWidth={1.75} />
              )}
            </span>
            <div className="min-w-0 space-y-1">
              <DialogTitle className="text-base font-semibold text-foreground">
                {copy.title}
              </DialogTitle>
              <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
                {copy.encouragement}
              </DialogDescription>
            </div>
          </div>

          {/* Flat micro-achievement strip (no nested card border soup) */}
          <div
            data-testid="supportive-exit-metrics"
            className="grid grid-cols-2 gap-3 border-y border-border/75 py-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Clock
                className="h-4 w-4 shrink-0 text-primary"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="text-[11px] text-muted-foreground">
                  {isEn ? 'Focused time' : '本次专注'}
                </div>
                <div className="truncate text-sm font-semibold text-foreground tabular-nums">
                  {formattedDuration}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5 min-w-0">
              <CheckCircle2
                className="h-4 w-4 shrink-0 text-sem-ok"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="text-[11px] text-muted-foreground">
                  {isEn ? 'Session progress' : '本次收获'}
                </div>
                <div className="truncate text-sm font-semibold text-foreground tabular-nums">
                  {completedMetricText}
                </div>
              </div>
            </div>
          </div>

          {/* Local save reassurance banner */}
          <div
            data-testid="supportive-exit-reassurance"
            className="flex items-start gap-2 rounded-lg bg-sem-ok-soft/55 px-3 py-2.5 text-xs leading-relaxed text-foreground/90"
          >
            <ShieldCheck
              className="mt-0.5 h-4 w-4 shrink-0 text-sem-ok"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{copy.reassurance}</span>
          </div>

          {/* Footer actions: Primary = Continue Studying, Secondary = Save & Exit Safely */}
          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="supportive-exit-confirm-btn"
              onClick={() => {
                onOpenChange(false);
                onConfirmExit();
              }}
            >
              {copy.exitLabel}
            </Button>
            <Button
              type="button"
              variant="default"
              size="sm"
              data-testid="supportive-exit-continue-btn"
              onClick={() => {
                onOpenChange(false);
                onContinue();
              }}
            >
              {copy.continueLabel}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

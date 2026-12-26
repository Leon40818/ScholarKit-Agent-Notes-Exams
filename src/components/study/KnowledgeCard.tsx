import { useEffect, useState } from 'react';
import {
  BookMarked,
  CheckCircle2,
  Eye,
  EyeOff,
  HelpCircle,
  Link2,
  MessageSquarePlus,
  XCircle,
} from 'lucide-react';
import type { CompiledConceptBlock, LanguageMode, MasteryStatus } from '@schema/index';
import { useStudy } from '@/engine/study-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { BilingualContent } from './BilingualContent';
import { cn } from '@/lib/utils';

const PRIORITY_META = {
  core: { label: '核心', borderClass: 'border-l-sem-core', badgeVariant: 'core' as const },
  important: { label: '重要', borderClass: 'border-l-sem-warn', badgeVariant: 'warn' as const },
  background: { label: '背景', borderClass: 'border-l-sem-neutral', badgeVariant: 'neutral' as const },
};

const QUICK_MASTERY_BUTTONS: Array<{
  status: Exclude<MasteryStatus, 'unassessed'>;
  label: string;
  activeClass: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    status: 'mastered',
    label: '掌握',
    activeClass: 'bg-sem-ok-soft text-sem-ok border-sem-ok/40 font-medium',
    Icon: CheckCircle2,
  },
  {
    status: 'uncertain',
    label: '模糊',
    activeClass: 'bg-sem-warn-soft text-sem-warn border-sem-warn/40 font-medium',
    Icon: HelpCircle,
  },
  {
    status: 'not_mastered',
    label: '未掌握',
    activeClass: 'bg-sem-core-soft text-sem-core border-sem-core/40 font-medium',
    Icon: XCircle,
  },
];

export function KnowledgeCard({
  concept,
  compact = false,
  inDrawer = false,
  revealAllSignal = 0,
  hideAllSignal = 0,
}: {
  concept: CompiledConceptBlock;
  compact?: boolean;
  inDrawer?: boolean;
  revealAllSignal?: number;
  hideAllSignal?: number;
}) {
  const {
    clozeEnabled,
    languageMode,
    getConceptStatus,
    getConceptNote,
    setConceptMastery,
    setConceptNote,
    openConceptDrawer,
    activeCourse,
    navigate,
  } = useStudy();

  const [localLang, setLocalLang] = useState<LanguageMode | null>(null);
  const [localClozeOverride, setLocalClozeOverride] = useState<boolean | null>(null);
  const [showNoteBox, setShowNoteBox] = useState(false);
  const [localRevealSig, setLocalRevealSig] = useState(0);
  const [localHideSig, setLocalHideSig] = useState(0);

  // Reset per-card cloze override whenever the global top-bar switch changes
  useEffect(() => {
    setLocalClozeOverride(null);
  }, [clozeEnabled]);

  const effectiveLang = localLang ?? languageMode;
  const isMasked = localClozeOverride ?? clozeEnabled;
  const status = getConceptStatus(concept.id);
  const note = getConceptNote(concept.id);
  const prio = PRIORITY_META[concept.priority];
  const contextRec = activeCourse.concepts[concept.id];

  const handleToggleMastery = (target: Exclude<MasteryStatus, 'unassessed'>) => {
    const next: MasteryStatus = status === target ? 'unassessed' : target;
    void setConceptMastery(concept.id, next);
  };

  return (
    <article
      id={inDrawer ? undefined : `concept-${concept.id}`}
      className={cn(
        '@container group rounded-xl border border-border border-l-[3.5px] bg-surface transition-colors',
        prio.borderClass,
        compact || inDrawer ? 'p-4' : 'p-5',
      )}
    >
      {/* Header Row (Container-Aware: stacked in narrow panes/drawer, side-by-side when wide >= 46rem) */}
      <div
        className={cn(
          'flex flex-col gap-2.5',
          !inDrawer && '@[46rem]:flex-row @[46rem]:items-start @[46rem]:justify-between',
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <Badge variant={prio.badgeVariant} className="shrink-0">
              {prio.label}
            </Badge>
            {concept.sourceRef && (
              <span className="inline-flex min-w-0 max-w-full items-start gap-1 text-[11px] leading-snug text-muted-foreground font-mono break-words">
                <BookMarked className="mt-0.5 h-3 w-3 shrink-0" />
                <span>{concept.sourceRef}</span>
              </span>
            )}
            {concept.prereqs.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[11px] text-muted-foreground whitespace-nowrap">先修:</span>
                {concept.prereqs.map((pid) => {
                  const pRec = activeCourse.concepts[pid];
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => openConceptDrawer(pid, { fromDrawer: inDrawer })}
                      className="inline-flex items-center gap-0.5 rounded bg-surface-subtle px-1.5 py-0.5 text-[11px] text-primary hover:bg-primary-soft cursor-pointer"
                    >
                      <Link2 className="h-2.5 w-2.5 shrink-0" />
                      <span>{pRec ? pRec.concept.titleZh : pid}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <h3 className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[1.06rem] font-semibold tracking-tight text-foreground leading-snug">
            <span>{concept.titleEn}</span>
            <span className="text-sm font-normal text-muted-foreground">
              {concept.titleZh}
            </span>
          </h3>
          {concept.reason && !compact && (
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              {concept.reason}
            </p>
          )}
        </div>

        {/* Action Controls */}
        <div
          className={cn(
            'no-print flex shrink-0 flex-wrap items-center border-t border-border/60 pt-2',
            inDrawer ? 'gap-1' : 'gap-1.5 @[46rem]:border-t-0 @[46rem]:pt-0',
          )}
        >
          {concept.clozeItems.length > 0 && (
            <Button
              variant={isMasked ? 'soft' : 'ghost'}
              size="xs"
              className={cn('whitespace-nowrap', inDrawer && 'px-1.5 text-[11px]')}
              onClick={() => {
                if (isMasked) {
                  setLocalClozeOverride(false);
                  setLocalRevealSig((s) => s + 1);
                } else {
                  setLocalClozeOverride(true);
                  setLocalHideSig((s) => s + 1);
                }
              }}
              title="切换本卡主动回忆挖空"
            >
              {isMasked ? (
                <Eye className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <EyeOff className="h-3.5 w-3.5 shrink-0" />
              )}
              {isMasked ? '取消挖空' : '单卡挖空'}
            </Button>
          )}

          {/* Local Language Quick Toggle */}
          <div className="inline-flex shrink-0 items-center rounded-md border border-border bg-surface-subtle p-0.5 text-[11px]">
            {(['en', 'zh', 'split'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setLocalLang(localLang === m ? null : m)}
                className={cn(
                  'rounded px-1.5 py-0.5 whitespace-nowrap transition-colors cursor-pointer',
                  effectiveLang === m
                    ? 'bg-surface text-foreground font-medium shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {m === 'en' ? 'EN' : m === 'zh' ? '中' : '对照'}
              </button>
            ))}
          </div>

          {/* 1-Click 3-State Mastery Triage (click active state again to reset to 未评估) */}
          <div
            role="group"
            aria-label="标记掌握状态"
            className="inline-flex shrink-0 items-center rounded-md border border-border bg-surface-subtle p-0.5 text-[11px]"
          >
            {QUICK_MASTERY_BUTTONS.map(({ status: sKey, label, activeClass, Icon }) => {
              const active = status === sKey;
              return (
                <button
                  key={sKey}
                  type="button"
                  onClick={() => handleToggleMastery(sKey)}
                  title={active ? `再次点击重置为未评估` : `标记为「${label}」`}
                  className={cn(
                    'inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 border border-transparent whitespace-nowrap transition-colors cursor-pointer',
                    active ? activeClass : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon className="h-3 w-3 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <Button
            variant={showNoteBox || note ? 'soft' : 'ghost'}
            size="icon"
            className="h-7 w-7 shrink-0"
            onClick={() => setShowNoteBox((v) => !v)}
            title="个人批注"
            aria-label="编辑个人批注"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Bilingual Body */}
      <div className="mt-3.5">
        <BilingualContent
          enHtml={concept.enHtml}
          zhHtml={concept.zhHtml}
          splitRows={concept.splitRows}
          effectiveLang={effectiveLang}
          masked={isMasked}
          revealSignal={revealAllSignal + localRevealSig}
          hideSignal={hideAllSignal + localHideSig}
          showColumnHeaders
        />
      </div>

      {/* Footer Quick Links & Personal Note */}
      {(showNoteBox || note || (contextRec && contextRec.relatedQuestionIds.length > 0 && !inDrawer)) && (
        <div className="mt-3.5 space-y-2.5 border-t border-border/70 pt-3">
          {contextRec && contextRec.relatedQuestionIds.length > 0 && !inDrawer && (
            <div className="no-print flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>关联练习题：</span>
              {contextRec.relatedQuestionIds.map((ref) => {
                const [examId, qId] = ref.split(':');
                return (
                  <button
                    key={ref}
                    type="button"
                    onClick={() => navigate({ view: 'exam', examId, questionId: qId })}
                    className="rounded-md border border-border bg-surface-subtle px-2 py-0.5 font-mono text-[11px] text-primary hover:bg-primary-soft cursor-pointer"
                  >
                    {qId.toUpperCase()}
                  </button>
                );
              })}
            </div>
          )}

          {(showNoteBox || note) && (
            <div>
              <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                个人学习批注（自动本地保存）
              </label>
              <textarea
                value={note}
                onChange={(e) => void setConceptNote(concept.id, e.target.value)}
                rows={2}
                placeholder="记录自己的口诀、疑问、作业踩坑或老师课堂补充..."
                className="w-full rounded-lg border border-border bg-surface-subtle px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
            </div>
          )}
        </div>
      )}
    </article>
  );
}

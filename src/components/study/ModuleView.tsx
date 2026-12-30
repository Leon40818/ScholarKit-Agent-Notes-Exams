import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  Filter,
  Layers,
  Plus,
  StickyNote,
  Target,
  Trash2,
} from 'lucide-react';
import type { CompiledBilingualBlock, CompiledModule, LanguageMode, MasteryStatus } from '@schema/index';
import { useConceptFilter, useStudy } from '@/engine/study-context';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { MASTERY_STATUS_META, computeMasterySummary } from '@/lib/mastery';
import {
  isShortcutBlockedTarget,
  matchesShortcutEvent,
  useShortcutBindings,
  type ShortcutActionId,
} from '@/lib/shortcuts';
import { ConceptFilterBar } from './ConceptFilterBar';
import { KnowledgeCard } from './KnowledgeCard';
import { BilingualContent } from './BilingualContent';
import { WorkedExample } from './WorkedExample';
import { ComparisonMatrix } from './ComparisonMatrix';
import { Callout, DiagramBlock } from './CalloutAndDiagram';
import { RichHtml } from './RichHtml';
import {
  TEXT_HIGHLIGHTS_CHANGE_EVENT,
  applyTextHighlightsToContainer,
  loadCourseTextHighlights,
  removeTextHighlight,
} from '@/lib/text-highlights';
import {
  PERSONAL_CARDS_CHANGE_EVENT,
  deletePersonalCard,
  exportPersonalCardsToMarkdown,
  loadCoursePersonalCards,
  upsertPersonalCard,
  type PersonalSupplementCard,
} from '@/lib/exam-sprint';
import { cn } from '@/lib/utils';

const EN_MASTERY_COMPACT_LABELS: Record<MasteryStatus, string> = {
  unassessed: 'Unassessed',
  level_1: '1/5 Unfamiliar',
  level_2: '2/5 Weak',
  level_3: '3/5 Fair',
  level_4: '4/5 Familiar',
  level_5: '5/5 Mastered',
};

function formatMasteryBadge(status: MasteryStatus, locale: UiLocale): string {
  return locale === 'en'
    ? EN_MASTERY_COMPACT_LABELS[status]
    : MASTERY_STATUS_META[status].compactBadgeLabel;
}

function BilingualBridgeBlock({
  block,
  globalLang,
  masked,
  revealSignal,
  hideSignal,
}: {
  block: CompiledBilingualBlock;
  globalLang: LanguageMode;
  masked: boolean;
  revealSignal: number;
  hideSignal: number;
}) {
  const { locale } = useI18n();
  const [localLang, setLocalLang] = useState<LanguageMode | null>(null);
  const effectiveLang = localLang ?? globalLang;

  return (
    <section
      data-bilingual-bridge={block.id}
      className="group pt-1 pb-2 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        {block.title ? (
          <h4 className="text-sm font-semibold text-foreground">{block.title}</h4>
        ) : (
          <span className="text-[11px] font-medium text-muted-foreground">
            {locale === 'en' ? 'Section Bridge' : '小节导读与衔接 · Section Bridge'}
          </span>
        )}
        <div className="no-print inline-flex items-center rounded-md bg-surface-subtle/85 p-0.5 text-[11px] opacity-75 transition-opacity group-hover:opacity-100">
          {(['en', 'zh', 'split'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setLocalLang(localLang === m ? null : m)}
              className={cn(
                'rounded px-1.5 py-0.5 transition-colors cursor-pointer',
                effectiveLang === m
                  ? 'bg-surface text-foreground font-medium shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {m === 'en'
                ? 'EN'
                : m === 'zh'
                  ? locale === 'en'
                    ? 'ZH'
                    : '中'
                  : locale === 'en'
                    ? 'Bilingual'
                    : '双语'}
            </button>
          ))}
        </div>
      </div>

      <BilingualContent
        enHtml={block.enHtml}
        zhHtml={block.zhHtml}
        splitRows={block.splitRows}
        effectiveLang={effectiveLang}
        splitVariant="stacked"
        showDivider={false}
        masked={masked}
        revealSignal={revealSignal}
        hideSignal={hideSignal}
        zhToggleLabel={
          locale === 'en'
            ? 'Show Chinese translation for this section (Ctrl+F searchable)'
            : '展开本段中文译文（Ctrl+F 仍可直接检索）'
        }
        zhCollapseLabel={
          locale === 'en' ? 'Hide Chinese translation' : '收起本段中文译文'
        }
      />
    </section>
  );
}

export function ModuleView({ module }: { module: CompiledModule }) {
  const {
    activeCourse,
    route,
    readingMode,
    languageMode,
    clozeEnabled,
    clozeRevealSignal,
    clozeHideSignal,
    triggerRevealAllCloze,
    triggerHideAllCloze,
    setClozeEnabled,
    getConceptStatus,
    setConceptMastery,
    toggleConceptInDefaultCollection,
    activeConceptId,
    setActiveConceptId,
    getModuleReadingPosition,
    saveModuleReadingPosition,
    inspectedMedia,
    inspectorDock,
    ephemeralRevealBlockId,
    openAiTutor,
    showToast,
    navigate,
  } = useStudy();
  const {
    cramPriorityFilter,
    setCramPriorityFilter,
    isConceptFilterActive,
    matchesConceptFilter,
    resetConceptFilter,
  } = useConceptFilter();
  const { locale, t, pickText } = useI18n();
  const { bindings: shortcutBindings } = useShortcutBindings();

  const restoringRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const lastSavedScrollYRef = useRef<number>(-1);
  const latestPosRef = useRef<{
    scrollY: number;
    scrollPct: number;
    anchorId?: string;
    anchorTitle?: string;
  } | null>(null);
  const moduleId = module.meta.id;
  const routeAnchor = route.view === 'module' ? route.anchor : undefined;

  // Restore saved reading scroll position when entering module without an explicit anchor jump
  useEffect(() => {
    lastSavedScrollYRef.current = -1;
    latestPosRef.current = null;
    if (routeAnchor) {
      restoringRef.current = false;
      return;
    }

    restoringRef.current = true;
    const saved = getModuleReadingPosition(moduleId);
    let releaseTimer: number | null = null;
    let raf2 = 0;

    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        const maxScroll = Math.max(
          0,
          document.documentElement.scrollHeight - window.innerHeight,
        );
        if (saved && saved.scrollY > 80) {
          const targetY = Math.min(saved.scrollY, maxScroll);
          window.scrollTo({ top: targetY, behavior: 'instant' as ScrollBehavior });
          lastSavedScrollYRef.current = targetY;
          latestPosRef.current = {
            scrollY: targetY,
            scrollPct: saved.scrollPct,
            anchorId: saved.anchorId,
            anchorTitle: saved.anchorTitle,
          };
          if (saved.scrollPct >= 5) {
            showToast(
              locale === 'en'
                ? `Restored previous reading position (~${saved.scrollPct}%)`
                : `已恢复上次阅读位置（约 ${saved.scrollPct}%）`,
            );
          }
        } else {
          window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
        }
        releaseTimer = window.setTimeout(() => {
          restoringRef.current = false;
        }, 180);
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      if (releaseTimer) window.clearTimeout(releaseTimer);
      restoringRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moduleId, routeAnchor]);

  const isSplitReading = Boolean(inspectedMedia && inspectorDock !== 'fullscreen');

  // Continuously record current module scroll position + nearest section anchor (window OR active split pane)
  useEffect(() => {
    const getActiveSplitPane = () =>
      document.querySelector<HTMLElement>('[data-testid="media-split-content-pane"]');

    const computeCurrentPos = () => {
      const splitPane = getActiveSplitPane();
      let y = 0;
      let docHeight = 1;
      let thresholdTop = 130;

      if (splitPane) {
        y = Math.round(splitPane.scrollTop);
        docHeight = Math.max(1, splitPane.scrollHeight - splitPane.clientHeight);
        thresholdTop = splitPane.getBoundingClientRect().top + 130;
      } else {
        // Guard against transient lock frame where split layout is active but pane query missed
        if (document.querySelector('[data-testid="media-split-layout"]')) {
          return latestPosRef.current;
        }
        y = Math.round(window.scrollY);
        docHeight = Math.max(
          1,
          document.documentElement.scrollHeight - window.innerHeight,
        );
      }

      const pct = Math.min(100, Math.max(0, Math.round((y / docHeight) * 100)));

      let anchorId: string | undefined;
      let anchorTitle: string | undefined;
      for (const item of module.toc) {
        const el = document.getElementById(item.id);
        if (!el) continue;
        if (el.getBoundingClientRect().top <= thresholdTop) {
          anchorId = item.id;
          anchorTitle = item.text;
        }
      }
      return { scrollY: y, scrollPct: pct, anchorId, anchorTitle };
    };

    const captureAndSave = (force = false) => {
      if (restoringRef.current) return;
      const pos = computeCurrentPos();
      if (!pos) return;
      if (!force && Math.abs(pos.scrollY - lastSavedScrollYRef.current) < 20) return;
      latestPosRef.current = pos;
      lastSavedScrollYRef.current = pos.scrollY;
      saveModuleReadingPosition(moduleId, pos);
    };

    const onScroll = () => {
      if (restoringRef.current) return;
      const pos = computeCurrentPos();
      if (pos) latestPosRef.current = pos;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => captureAndSave(false), 140);
    };

    const onFlush = () => captureAndSave(true);
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') captureAndSave(true);
    };

    const splitPane = isSplitReading ? getActiveSplitPane() : null;
    window.addEventListener('scroll', onScroll, { passive: true });
    splitPane?.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', onFlush);
    window.addEventListener('beforeunload', onFlush);
    document.addEventListener('visibilitychange', onVisChange);

    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      window.removeEventListener('scroll', onScroll);
      splitPane?.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', onFlush);
      window.removeEventListener('beforeunload', onFlush);
      document.removeEventListener('visibilitychange', onVisChange);
      if (!restoringRef.current && latestPosRef.current) {
        saveModuleReadingPosition(moduleId, latestPosRef.current);
      }
    };
  }, [moduleId, module.toc, saveModuleReadingPosition, isSplitReading]);

  const { visibleBlocks } = useMemo(() => {
    const isCram = readingMode === 'cram';

    const kept = module.blocks.filter((b) => {
      if (ephemeralRevealBlockId && b.id === ephemeralRevealBlockId) {
        return true;
      }
      if (b.type === 'concept') {
        return matchesConceptFilter(b.id);
      }

      if (isConceptFilterActive) {
        // When composable filter is active, focus cleanly on matching concept cards + linked comparisons/examples
        if (b.type === 'heading' && b.level === 2) return true;
        if (b.type === 'compare') {
          return b.conceptIds.some((cid) => matchesConceptFilter(cid));
        }
        if (b.type === 'example' && !isCram) {
          return b.conceptIds.some((cid) => matchesConceptFilter(cid));
        }
        return false;
      }

      if (isCram) {
        if (b.type === 'heading' && b.level === 2) return true;
        if (b.type === 'compare') return true;
        if (b.type === 'callout' && (b.variant === 'pitfall' || b.variant === 'condition')) {
          return true;
        }
        return false;
      }

      return true;
    });

    // BUG-08 FIX: Keep any heading (e.g. `<h2>`) that has at least one non-heading content block
    // before the next sibling/higher heading (so `<h2>` immediately followed by `<h3>` is NEVER dropped!)
    const pruned = kept.filter((b, idx) => {
      if (b.type !== 'heading') return true;
      for (let j = idx + 1; j < kept.length; j++) {
        const probe = kept[j];
        if (probe.type === 'heading') {
          if (probe.level <= b.level) return false;
          continue;
        }
        return true;
      }
      return false;
    });

    return { visibleBlocks: pruned };
  }, [module.blocks, readingMode, isConceptFilterActive, matchesConceptFilter, ephemeralRevealBlockId]);

  const visibleConceptIds = useMemo(
    () => visibleBlocks.filter((b) => b.type === 'concept').map((b) => b.id),
    [visibleBlocks],
  );

  const contentStreamRef = useRef<HTMLDivElement>(null);
  const [timelineView, setTimelineView] = useState(false);
  const [personalCards, setPersonalCards] = useState<PersonalSupplementCard[]>(() =>
    loadCoursePersonalCards(activeCourse.meta.id, module.meta.id),
  );
  const [addingPersonalCard, setAddingPersonalCard] = useState(false);
  const [newCardTitle, setNewCardTitle] = useState('');
  const [newCardBody, setNewCardBody] = useState('');
  const [newCardSourceRef, setNewCardSourceRef] = useState('');

  useEffect(() => {
    const syncCards = () =>
      setPersonalCards(loadCoursePersonalCards(activeCourse.meta.id, module.meta.id));
    syncCards();
    window.addEventListener(PERSONAL_CARDS_CHANGE_EVENT, syncCards);
    return () => window.removeEventListener(PERSONAL_CARDS_CHANGE_EVENT, syncCards);
  }, [activeCourse.meta.id, module.meta.id]);

  const supportsTimeline = useMemo(() => {
    if (activeCourse.meta.kbType === 'project_log' || activeCourse.meta.kbType === 'adr') {
      return true;
    }
    return module.blocks.some(
      (b) =>
        (b.type === 'concept' && Boolean(b.date)) ||
        (b.type === 'callout' &&
          (b.variant === 'adr' || b.variant === 'postmortem' || Boolean(b.date))),
    );
  }, [activeCourse.meta.kbType, module.blocks]);

  const timelineEntries = useMemo(() => {
    if (!timelineView) return [];
    const items: Array<{ id: string; date: string; kind: string; title: string; summary: string }> = [];
    for (const b of visibleBlocks) {
      if (b.type === 'concept') {
        items.push({
          id: `concept-${b.id}`,
          date: b.date || '—',
          kind: 'Concept',
          title: locale === 'en' ? b.titleEn : b.titleZh,
          summary: (locale === 'en' ? b.plainTextEn : b.plainTextZh).slice(0, 180),
        });
      } else if (
        b.type === 'callout' &&
        (b.variant === 'adr' || b.variant === 'postmortem' || b.date)
      ) {
        items.push({
          id: `block-${b.id}`,
          date: b.date || '—',
          kind: b.variant.toUpperCase(),
          title: b.title,
          summary: (b.bodyZhHtml || b.bodyHtml).replace(/<[^>]+>/g, ' ').trim().slice(0, 180),
        });
      }
    }
    return items.sort((a, b) => b.date.localeCompare(a.date));
  }, [timelineView, visibleBlocks, locale]);

  // Restore persisted offline text highlights inside this module and allow Alt+Click or double-click to clear
  useEffect(() => {
    const container = contentStreamRef.current;
    if (!container) return;

    const repaint = () => {
      const records = loadCourseTextHighlights(activeCourse.meta.id, module.meta.id);
      applyTextHighlightsToContainer(container, records, locale === 'en');
    };

    const rafId = window.requestAnimationFrame(repaint);

    const onChange = () => repaint();
    const onClick = (e: MouseEvent) => {
      if (!e.altKey) return;
      const mark = (e.target as HTMLElement | null)?.closest<HTMLElement>(
        'mark[data-sk-highlight-id]',
      );
      if (!mark) return;
      e.preventDefault();
      e.stopPropagation();
      const id = mark.getAttribute('data-sk-highlight-id');
      if (id) {
        removeTextHighlight(id);
        showToast(locale === 'en' ? 'Removed highlight' : '已移除文本高亮');
      }
    };
    const onDblClick = (e: MouseEvent) => {
      const mark = (e.target as HTMLElement | null)?.closest<HTMLElement>(
        'mark[data-sk-highlight-id]',
      );
      if (!mark) return;
      e.preventDefault();
      e.stopPropagation();
      const id = mark.getAttribute('data-sk-highlight-id');
      if (id) {
        removeTextHighlight(id);
        showToast(locale === 'en' ? 'Removed highlight' : '已移除文本高亮');
      }
    };

    window.addEventListener(TEXT_HIGHLIGHTS_CHANGE_EVENT, onChange);
    container.addEventListener('click', onClick);
    container.addEventListener('dblclick', onDblClick);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener(TEXT_HIGHLIGHTS_CHANGE_EVENT, onChange);
      container.removeEventListener('click', onClick);
      container.removeEventListener('dblclick', onDblClick);
    };
  }, [activeCourse.meta.id, module.meta.id, visibleBlocks.length, languageMode, locale, showToast]);

  // Clear stale activeConceptId when switching modules or when filtered out
  useEffect(() => {
    if (activeConceptId && !visibleConceptIds.includes(activeConceptId)) {
      setActiveConceptId(null);
    }
  }, [activeConceptId, visibleConceptIds, setActiveConceptId]);

  // Fast Module Card Keyboard Flow: j/k navigate, 1-5 rate, b bookmark, f flag, n note, a ask AI
  useEffect(() => {
    if (route.view !== 'module' || visibleConceptIds.length === 0) return;

    const findFirstVisibleConceptInViewport = (): string => {
      const vpHeight = window.innerHeight || 900;
      for (const cid of visibleConceptIds) {
        const el = document.getElementById(`concept-${cid}`);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.bottom > 72 && rect.top < vpHeight - 48) {
          return cid;
        }
      }
      return visibleConceptIds[0];
    };

    const resolveTargetConceptId = (): string | null => {
      if (activeConceptId && visibleConceptIds.includes(activeConceptId)) {
        return activeConceptId;
      }
      const fallback = findFirstVisibleConceptInViewport();
      if (fallback) {
        setActiveConceptId(fallback);
      }
      return fallback ?? null;
    };

    const scrollConceptIntoCenter = (cid: string) => {
      const el = document.getElementById(`concept-${cid}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isShortcutBlockedTarget(e)) return;

      if (matchesShortcutEvent(e, shortcutBindings['card-next'])) {
        e.preventDefault();
        const curIdx = activeConceptId ? visibleConceptIds.indexOf(activeConceptId) : -1;
        const nextIdx =
          curIdx < 0
            ? Math.max(0, visibleConceptIds.indexOf(findFirstVisibleConceptInViewport()))
            : Math.min(visibleConceptIds.length - 1, curIdx + 1);
        const nextId = visibleConceptIds[nextIdx];
        if (nextId) {
          setActiveConceptId(nextId);
          scrollConceptIntoCenter(nextId);
        }
        return;
      }

      if (matchesShortcutEvent(e, shortcutBindings['card-prev'])) {
        e.preventDefault();
        const curIdx = activeConceptId ? visibleConceptIds.indexOf(activeConceptId) : -1;
        const prevIdx =
          curIdx < 0
            ? Math.max(0, visibleConceptIds.indexOf(findFirstVisibleConceptInViewport()))
            : Math.max(0, curIdx - 1);
        const prevId = visibleConceptIds[prevIdx];
        if (prevId) {
          setActiveConceptId(prevId);
          scrollConceptIntoCenter(prevId);
        }
        return;
      }

      for (let levelNum = 1; levelNum <= 5; levelNum++) {
        const actionId = `card-mastery-${levelNum}` as ShortcutActionId;
        if (matchesShortcutEvent(e, shortcutBindings[actionId])) {
          e.preventDefault();
          const targetId = resolveTargetConceptId();
          if (!targetId) return;
          const nextStatus = `level_${levelNum}` as MasteryStatus;
          const currentStatus = getConceptStatus(targetId);
          if (currentStatus === nextStatus) {
            void setConceptMastery(targetId, 'unassessed');
            showToast(
              locale === 'en'
                ? 'Cleared mastery rating for current concept'
                : '已清除当前知识卡熟练度评分',
            );
          } else {
            void setConceptMastery(targetId, nextStatus);
            showToast(
              locale === 'en'
                ? `Mastery rated: ${formatMasteryBadge(nextStatus, locale)}`
                : `已评熟练度：${formatMasteryBadge(nextStatus, locale)}`,
            );
          }
          return;
        }
      }

      if (matchesShortcutEvent(e, shortcutBindings['card-bookmark'])) {
        e.preventDefault();
        const targetId = resolveTargetConceptId();
        if (!targetId) return;
        void toggleConceptInDefaultCollection(targetId);
        return;
      }

      if (matchesShortcutEvent(e, shortcutBindings['card-flag'])) {
        e.preventDefault();
        const targetId = resolveTargetConceptId();
        if (!targetId) return;
        window.dispatchEvent(
          new CustomEvent('scholarkit:concept-card-action', {
            detail: { conceptId: targetId, action: 'flag' },
          }),
        );
        return;
      }

      if (matchesShortcutEvent(e, shortcutBindings['card-note'])) {
        e.preventDefault();
        const targetId = resolveTargetConceptId();
        if (!targetId) return;
        window.dispatchEvent(
          new CustomEvent('scholarkit:concept-card-action', {
            detail: { conceptId: targetId, action: 'note' },
          }),
        );
        return;
      }

      if (matchesShortcutEvent(e, shortcutBindings['card-ask-ai'])) {
        e.preventDefault();
        const targetId = resolveTargetConceptId();
        if (!targetId) return;
        const rec = activeCourse.concepts[targetId];
        openAiTutor({
          conceptId: targetId,
          sourceLabel: rec
            ? pickText({ en: rec.concept.titleEn, zh: rec.concept.titleZh }, targetId)
            : targetId,
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    shortcutBindings,
    route.view,
    visibleConceptIds,
    activeConceptId,
    setActiveConceptId,
    getConceptStatus,
    setConceptMastery,
    toggleConceptInDefaultCollection,
    activeCourse.concepts,
    openAiTutor,
    showToast,
    locale,
    pickText,
  ]);

  const moduleIdx = activeCourse.modules.findIndex((m) => m.meta.id === module.meta.id);
  const prevModule = moduleIdx > 0 ? activeCourse.modules[moduleIdx - 1] : undefined;
  const nextModule = moduleIdx >= 0 ? activeCourse.modules[moduleIdx + 1] : undefined;
  const firstExam = activeCourse.exams[0];
  const localizedModuleTitle = pickText(module.meta.title);

  const conceptCount = module.conceptIds.length;
  const moduleSummary = useMemo(
    () => computeMasterySummary(module.conceptIds.map((id) => getConceptStatus(id))),
    [module.conceptIds, getConceptStatus],
  );

  return (
    <div
      className={cn(
        'mx-auto w-full pb-16 transition-[max-width] duration-200',
        languageMode === 'split' ? 'max-w-[1060px]' : 'max-w-[760px]',
      )}
    >
      {/* Module Header */}
      <header className="border-b border-border pb-6">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {module.meta.week && <Badge variant="primary">Week {module.meta.week}</Badge>}
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
            {t('study.estimatedTime', { minutes: module.meta.estimatedMinutes })}
          </span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Layers className="h-3.5 w-3.5" strokeWidth={1.75} />
            {locale === 'en' ? (
              <>
                Proficient (4–5): {moduleSummary.proficient} / {conceptCount} · Overall{' '}
                {moduleSummary.weightedPct}%
                {moduleSummary.avgScore !== null && ` · Avg ${moduleSummary.avgScore.toFixed(1)}/5`}
              </>
            ) : (
              <>
                已熟练(4–5分) {moduleSummary.proficient} / {conceptCount} · 综合{' '}
                {moduleSummary.weightedPct}%
                {moduleSummary.avgScore !== null && ` · 均分 ${moduleSummary.avgScore.toFixed(1)}/5`}
              </>
            )}
          </span>
          {supportsTimeline && (
            <button
              type="button"
              data-testid="module-timeline-toggle"
              onClick={() => setTimelineView((v) => !v)}
              className={cn(
                'no-print inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer',
                timelineView
                  ? 'border-primary bg-primary-soft/50 text-primary'
                  : 'border-border bg-surface text-muted-foreground hover:text-foreground',
              )}
            >
              <Calendar className="h-3 w-3" strokeWidth={1.75} />
              <span>
                {timelineView
                  ? locale === 'en'
                    ? 'Standard View'
                    : '返回讲义流'
                  : locale === 'en'
                    ? 'Timeline View'
                    : '时间轴视图'}
              </span>
            </button>
          )}
        </div>

        {languageMode === 'zh' ? (
          <h1 className="mt-3 text-2xl sm:text-[1.75rem] font-semibold tracking-tight text-foreground leading-tight">
            {module.meta.title.zh}
          </h1>
        ) : languageMode === 'en' ? (
          <h1 className="mt-3 text-2xl sm:text-[1.75rem] font-semibold tracking-tight text-foreground leading-tight">
            {module.meta.title.en}
          </h1>
        ) : (
          <>
            <h1 className="mt-3 text-2xl sm:text-[1.75rem] font-semibold tracking-tight text-foreground leading-tight">
              {module.meta.title.en}
            </h1>
            <p className="mt-1 text-base font-medium text-muted-foreground">
              {module.meta.title.zh}
            </p>
          </>
        )}
        {languageMode === 'en' ? (
          <p className="mt-3 text-sm leading-relaxed text-foreground/85">{module.meta.summary.en}</p>
        ) : languageMode === 'zh' ? (
          <p className="mt-3 text-sm leading-relaxed text-foreground/85">{module.meta.summary.zh}</p>
        ) : (
          <div className="mt-3 space-y-2 text-sm leading-relaxed">
            <p className="text-foreground/90">{module.meta.summary.en}</p>
            <p className="text-muted-foreground">{module.meta.summary.zh}</p>
          </div>
        )}

        {module.meta.objectives.length > 0 && readingMode !== 'cram' && !isConceptFilterActive && (
          <div className="mt-4 rounded-xl border border-border bg-surface-subtle/60 p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Target className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
              {locale === 'en'
                ? t('study.learningObjectives')
                : '本章学习目标 · Learning Objectives'}
            </div>
            <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-foreground/85 list-disc pl-4">
              {module.meta.objectives.map((obj, i) => (
                <li key={i}>{obj}</li>
              ))}
            </ul>
          </div>
        )}
      </header>

      {/* Dual-State Lightroom Composable Filter Bar */}
      <ConceptFilterBar
        scope="module"
        conceptIds={module.conceptIds}
        onLaunchFsrs={(matchedIds) =>
          navigate({
            view: 'flashcards',
            conceptIds: matchedIds,
            scopeLabel:
              locale === 'en'
                ? `${localizedModuleTitle} · Filtered`
                : `${localizedModuleTitle} · 筛选命中`,
          })
        }
        onLaunchExam={(_matchedIds, matchedQuestions) => {
          if (!firstExam || matchedQuestions.length === 0) return;
          navigate({
            view: 'exam',
            examId: firstExam.id,
            customTitle:
              locale === 'en'
                ? `Focused Drill · ${localizedModuleTitle} (${matchedQuestions.length} Qs)`
                : `专项组卷 · ${localizedModuleTitle} (${matchedQuestions.length} 题)`,
            customQuestions: matchedQuestions,
          });
        }}
        onLaunchAiReview={(matchedIds) =>
          openAiTutor({
            conceptIds: matchedIds,
            promptModeId: 'exam_trap',
            sourceLabel:
              locale === 'en'
                ? `${localizedModuleTitle} · Filtered Review`
                : `${localizedModuleTitle} 筛选复盘`,
            promptPreset:
              locale === 'en'
                ? `Please conduct a focused review of the ${matchedIds.length} filtered concepts from "${localizedModuleTitle}", highlighting key comparisons, common exam traps, and self-check points.`
                : `请围绕我在「${localizedModuleTitle}」中筛选出的 ${matchedIds.length} 个知识点进行集中复盘，梳理概念对比、高频陷阱与自检要点。`,
            autoSubmit: true,
          })
        }
      />

      {/* Active Mode / Filter Ribbons */}
      {readingMode === 'cram' && (
        <div className="no-print mt-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary-soft/45 px-4 py-3">
          <div className="flex items-center gap-2 text-xs font-medium text-primary">
            <Filter className="h-3.5 w-3.5" strokeWidth={1.75} />
            {locale === 'en'
              ? 'Cram Mode: Long prose and derivations are hidden, keeping core cards, comparisons, and pitfalls.'
              : '考前速记模式：已隐藏长段铺垫与推导，仅保留核心卡、辨析表与易错红线'}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', locale === 'en' ? 'All Levels' : '全部级别'],
                ['core', locale === 'en' ? 'Core Only' : '仅核心'],
                ['core_important', locale === 'en' ? 'Core + Important' : '核心+重要'],
              ] as const
            ).map(([k, label]) => (
              <Button
                key={k}
                size="xs"
                variant={cramPriorityFilter === k ? 'secondary' : 'outline'}
                className={cn(
                  cramPriorityFilter === k && 'border-foreground/50 font-semibold',
                )}
                onClick={() => setCramPriorityFilter(k)}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
      )}

      {clozeEnabled && (
        <div className="no-print mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary-soft/45 px-4 py-2.5">
          <span className="text-xs font-medium text-primary">
            {locale === 'en'
              ? 'Global active-recall cloze enabled (Alt+C to toggle): recall key terms first, then click pills to verify.'
              : '全局主动回忆挖空已开启（Alt+C 切换）：先在脑中提取关键词，再点击胶囊逐一核对'}
          </span>
          <div className="flex items-center gap-1.5">
            <Button size="xs" variant="outline" onClick={triggerHideAllCloze}>
              <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
              {locale === 'en' ? 'Mask All' : '全部重遮'}
            </Button>
            <Button size="xs" variant="outline" onClick={triggerRevealAllCloze}>
              <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
              {locale === 'en' ? 'Reveal All' : '全部揭晓'}
            </Button>
            <Button size="xs" variant="ghost" onClick={() => setClozeEnabled(false)}>
              {locale === 'en' ? 'Exit Cloze' : '关闭挖空'}
            </Button>
          </div>
        </div>
      )}

      {/* Empty State when Composable Filter matches 0 items */}
      {isConceptFilterActive && visibleBlocks.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-border bg-surface p-10 text-center space-y-3">
          <CheckCircle2 className="mx-auto h-9 w-9 text-sem-ok" strokeWidth={1.75} />
          <h2 className="text-base font-semibold text-foreground">
            {locale === 'en'
              ? 'No concepts match the active filters in this module'
              : '本章当前组合筛选下没有匹配的知识点'}
          </h2>
          <p className="text-xs text-muted-foreground">
            {locale === 'en'
              ? 'Open the top Filter bar to adjust criteria, or pause/clear filters to view the full notes.'
              : '你可以点击顶部「筛选」按钮展开筛选面板调整条件，也可以暂停或清空筛选查看完整讲义。'}
          </p>
          <Button size="sm" variant="outline" onClick={resetConceptFilter}>
            {locale === 'en' ? 'Show All Content' : '恢复显示全部内容'}
          </Button>
        </div>
      ) : timelineView ? (
        <div data-testid="module-timeline-view" className="mt-6 space-y-3 border-l-2 border-border pl-4">
          {timelineEntries.map((item) => (
            <div
              key={item.id}
              className="relative rounded-xl border border-border bg-surface p-3.5 space-y-1"
            >
              <span
                aria-hidden="true"
                className="absolute -left-[22px] top-4 h-2.5 w-2.5 rounded-full border-2 border-primary bg-background"
              />
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                <span className="font-mono font-semibold text-primary">{item.date}</span>
                <Badge variant="neutral" className="text-[10px]">
                  {item.kind}
                </Badge>
              </div>
              <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
              <p className="text-xs leading-relaxed text-muted-foreground">{item.summary}</p>
            </div>
          ))}
        </div>
      ) : (
        /* Content Stream */
        <div ref={contentStreamRef} className="mt-6 space-y-5">
          {visibleBlocks.map((block) => {
            switch (block.type) {
              case 'heading':
                return block.level === 2 ? (
                  <h2
                    key={block.id}
                    id={block.id}
                    data-anchor-heading="true"
                    className="pt-4 text-lg font-semibold tracking-tight text-foreground border-b border-border/60 pb-1.5"
                  >
                    {block.text}
                  </h2>
                ) : (
                  <h3
                    key={block.id}
                    id={block.id}
                    data-anchor-heading="true"
                    className="pt-2 text-base font-semibold text-foreground"
                  >
                    {block.text}
                  </h3>
                );

              case 'prose':
                return (
                  <div
                    key={block.id}
                    id={`block-${block.id}`}
                    data-block-id={block.id}
                    className={cn(
                      ephemeralRevealBlockId === block.id &&
                        'rounded-xl border border-dashed border-primary/55 bg-primary-soft/20 p-3 transition-all',
                    )}
                  >
                    <RichHtml
                      html={block.html}
                      masked={clozeEnabled}
                      revealSignal={clozeRevealSignal}
                      hideSignal={clozeHideSignal}
                    />
                  </div>
                );

              case 'concept':
                return (
                  <div
                    key={block.id}
                    data-block-id={block.id}
                    className={cn(
                      ephemeralRevealBlockId === block.id &&
                        'rounded-2xl ring-1 ring-dashed ring-primary/55 transition-all',
                    )}
                  >
                    <KnowledgeCard
                      concept={block}
                      compact={readingMode === 'cram'}
                      revealAllSignal={clozeRevealSignal}
                      hideAllSignal={clozeHideSignal}
                    />
                  </div>
                );

              case 'example':
                return (
                  <div
                    key={block.id}
                    id={`block-${block.id}`}
                    data-block-id={block.id}
                    className={cn(
                      ephemeralRevealBlockId === block.id &&
                        'rounded-2xl ring-1 ring-dashed ring-primary/55 p-1 transition-all',
                    )}
                  >
                    <WorkedExample block={block} />
                  </div>
                );

              case 'compare':
                return (
                  <div
                    key={block.id}
                    id={`block-${block.id}`}
                    data-block-id={block.id}
                    className={cn(
                      ephemeralRevealBlockId === block.id &&
                        'rounded-2xl ring-1 ring-dashed ring-primary/55 p-1 transition-all',
                    )}
                  >
                    <ComparisonMatrix block={block} />
                  </div>
                );

              case 'callout':
                return (
                  <div
                    key={block.id}
                    id={`block-${block.id}`}
                    data-block-id={block.id}
                    className={cn(
                      ephemeralRevealBlockId === block.id &&
                        'rounded-2xl ring-1 ring-dashed ring-primary/55 p-1 transition-all',
                    )}
                  >
                    <Callout block={block} />
                  </div>
                );

              case 'diagram':
                return (
                  <div key={block.id} id={`block-${block.id}`} data-block-id={block.id}>
                    <DiagramBlock block={block} />
                  </div>
                );

              case 'bilingual':
                return (
                  <div
                    key={block.id}
                    id={`block-${block.id}`}
                    data-block-id={block.id}
                    className={cn(
                      ephemeralRevealBlockId === block.id &&
                        'rounded-2xl ring-1 ring-dashed ring-primary/55 p-1 transition-all',
                    )}
                  >
                    <BilingualBridgeBlock
                      block={block}
                      globalLang={languageMode}
                      masked={clozeEnabled}
                      revealSignal={clozeRevealSignal}
                      hideSignal={clozeHideSignal}
                    />
                  </div>
                );
            }
          })}
        </div>
      )}

      {/* Lightweight Personal Supplement Cards (localStorage + 1-click `.md` export) */}
      <section
        data-testid="module-personal-cards-section"
        className="no-print mt-8 rounded-xl border border-border/85 bg-surface-subtle/35 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <StickyNote className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
            <span>
              {locale === 'en'
                ? `Personal Supplement Cards (${personalCards.length})`
                : `本章个人补充知识卡（${personalCards.length}）`}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {personalCards.length > 0 && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="export-personal-cards-md-btn"
                onClick={() => {
                  const md = exportPersonalCardsToMarkdown(
                    personalCards,
                    pickText(activeCourse.meta.title),
                  );
                  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `${activeCourse.meta.id}-${module.meta.id}-personal-cards.md`;
                  a.click();
                  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                  showToast(
                    locale === 'en'
                      ? 'Exported personal cards as Markdown'
                      : '已导出标准 ScholarKit Markdown (.md)',
                  );
                }}
              >
                <Download className="h-3 w-3" strokeWidth={1.75} />
                {locale === 'en' ? 'Export .md' : '导出 .md'}
              </Button>
            )}
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-testid="add-personal-card-toggle"
              onClick={() => setAddingPersonalCard((v) => !v)}
            >
              <Plus className="h-3 w-3" strokeWidth={1.75} />
              {locale === 'en' ? 'Add Card' : '补充一张卡'}
            </Button>
          </div>
        </div>

        {addingPersonalCard && (
          <form
            data-testid="add-personal-card-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!newCardTitle.trim() || !newCardBody.trim()) return;
              upsertPersonalCard({
                courseId: activeCourse.meta.id,
                moduleId: module.meta.id,
                title: newCardTitle,
                bodyMarkdown: newCardBody,
                sourceRef: newCardSourceRef,
              });
              setNewCardTitle('');
              setNewCardBody('');
              setNewCardSourceRef('');
              setAddingPersonalCard(false);
              showToast(locale === 'en' ? 'Saved personal supplement card' : '已保存个人补充知识卡');
            }}
            className="rounded-lg border border-border bg-surface p-3 space-y-2"
          >
            <input
              type="text"
              required
              value={newCardTitle}
              onChange={(e) => setNewCardTitle(e.target.value)}
              placeholder={locale === 'en' ? 'Card title...' : '补充知识点 / 工程心得标题…'}
              className="h-8 w-full rounded-md border border-border bg-surface-subtle/50 px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
            />
            <textarea
              rows={3}
              required
              value={newCardBody}
              onChange={(e) => setNewCardBody(e.target.value)}
              placeholder={
                locale === 'en'
                  ? 'Write Markdown notes, formulas, or takeaways...'
                  : '输入 Markdown 笔记、推导补充或避坑总结…'
              }
              className="w-full rounded-md border border-border bg-surface-subtle/50 px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
            />
            <input
              type="text"
              value={newCardSourceRef}
              onChange={(e) => setNewCardSourceRef(e.target.value)}
              placeholder={
                locale === 'en'
                  ? 'Optional sourceRef (e.g. Slides p.12 or src/db.ts:42)'
                  : '可选出处锚点（如 Slides p.12 或 src/db.ts:42）'
              }
              className="h-7 w-full rounded-md border border-border bg-surface-subtle/50 px-2.5 font-mono text-[11px] text-foreground focus:border-primary focus:outline-none"
            />
            <div className="flex justify-end gap-1.5">
              <Button type="button" size="xs" variant="ghost" onClick={() => setAddingPersonalCard(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" size="xs" variant="outline" data-testid="save-personal-card-btn">
                {locale === 'en' ? 'Save Card' : '保存补充卡'}
              </Button>
            </div>
          </form>
        )}

        {personalCards.length > 0 && (
          <div className="space-y-2">
            {personalCards.map((card) => (
              <div
                key={card.id}
                className="rounded-lg border border-border bg-surface p-3 space-y-1"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="text-xs font-semibold text-foreground">{card.title}</h4>
                    {card.sourceRef && (
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {card.sourceRef}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => deletePersonalCard(card.id)}
                    aria-label={locale === 'en' ? 'Delete personal card' : '删除补充卡'}
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-sem-core-soft/50 hover:text-sem-core cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
                <p className="text-xs leading-relaxed text-foreground/90 whitespace-pre-wrap">
                  {card.bodyMarkdown}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Bottom Study Loop Action Bar — Single Primary CTA */}
      <footer className="no-print mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6">
        <div className="flex flex-wrap items-center gap-2">
          {prevModule && (
            <Button
              variant="outline"
              onClick={() => navigate({ view: 'module', moduleId: prevModule.meta.id })}
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
              {locale === 'en'
                ? `${t('study.prevModule')}: ${pickText(prevModule.meta.title)}`
                : `${t('study.prevModule')}：${pickText(prevModule.meta.title)}`}
            </Button>
          )}
          {firstExam && (
            <Button
              variant={nextModule ? 'outline' : 'default'}
              onClick={() => navigate({ view: 'exam', examId: firstExam.id })}
            >
              <FileCheck2 className="h-4 w-4" strokeWidth={1.75} />
              {locale === 'en' ? t('study.goPracticeExam') : '前往配套模拟卷检验掌握度'}
            </Button>
          )}
        </div>

        {nextModule && (
          <Button
            variant="default"
            onClick={() => navigate({ view: 'module', moduleId: nextModule.meta.id })}
          >
            {locale === 'en'
              ? `${t('study.nextModule')}: ${pickText(nextModule.meta.title)}`
              : `${t('study.nextModule')}：${pickText(nextModule.meta.title)}`}
            <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
          </Button>
        )}
      </footer>
    </div>
  );
}

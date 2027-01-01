import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Command } from 'cmdk';
import {
  Bookmark,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Download,
  EyeOff,
  FileCheck2,
  Flag,
  Globe,
  Hash,
  Highlighter,
  Layers,
  Loader2,
  Lock,
  MessageSquareText,
  Moon,
  Palette,
  RotateCcw,
  Search,
  Sparkles,
  StickyNote,
  Sun,
  X,
} from 'lucide-react';
import type { MasteryLevel, MasteryStatus, SearchDocument } from '@schema/index';
import { listAiMemories, type AiMemoryRecord } from '@/engine/db';
import {
  AI_CONFIG_CHANGE_EVENT,
  isAiVaultLocked,
  loadAiConfig,
  type AiConfigState,
} from '@/engine/ai-config';
import { getCoursePassageIndex } from '@/engine/rag-chunks';
import {
  cancelCourseVectorSync,
  containsSensitiveSecretPattern,
  embedSearchQueryWithBillingGates,
  fuseTieredSearchResults,
  getCourseVectorCoverage,
  getCourseVectorSyncSnapshot,
  isEligibleForSemanticQuery,
  isLoopbackEmbeddingEndpoint,
  mapPassageScoresToSearchDocs,
  resolveEffectiveEmbeddingConfig,
  scoreCourseVectorsWithQueryVec,
  startOrSubscribeCourseVectorSync,
  subscribeCourseVectorSync,
  tryHydratePrebuiltSkemb,
  type CourseVectorCoverage,
  type ResolvedEmbeddingConfig,
  type TieredFusionHit,
  type VectorSyncProgressSnapshot,
} from '@/engine/vector-store';
import { useColorLegends, useConceptFilter, useStudy } from '@/engine/study-context';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FilterCheckbox } from '@/components/ui/filter-checkbox';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { FilterSection } from '@/components/ui/unified-filter-popover';
import { UnifiedFilterTrigger } from '@/components/ui/unified-filter-trigger';
import { STUDY_COLORS, formatStudyColorTooltip } from '@/lib/annotation-colors';
import { FLAG_META, type FlagColor } from '@/lib/flags';
import { loadCoursePersonalCards } from '@/lib/exam-sprint';
import { loadCourseTextHighlights } from '@/lib/text-highlights';
import { FuzzySearchIndex, fuzzyMatchesText } from '@/lib/fuzzy-search';
import { useI18n } from '@/lib/i18n';
import {
  MASTERY_LEVELS,
  MASTERY_STATUS_META,
  masteryToScore,
} from '@/lib/mastery';
import { cn } from '@/lib/utils';

const KIND_META: Record<
  SearchDocument['kind'],
  { zh: string; shortZh: string; en: string; Icon: typeof Layers }
> = {
  concept: { zh: '核心知识点', shortZh: '知识点', en: 'Concept', Icon: Layers },
  term: { zh: '术语', shortZh: '术语', en: 'Term', Icon: Hash },
  question: { zh: '练习题', shortZh: '练习题', en: 'Question', Icon: FileCheck2 },
  module: { zh: '章节', shortZh: '章节', en: 'Module', Icon: BookOpen },
};

const KIND_ORDER: readonly SearchDocument['kind'][] = ['concept', 'term', 'question', 'module'];

const EN_MASTERY_SHORT: Record<MasteryStatus, string> = {
  unassessed: 'Unassessed',
  level_1: '1/5 Unfamiliar',
  level_2: '2/5 Weak',
  level_3: '3/5 Fair',
  level_4: '4/5 Good',
  level_5: '5/5 Mastered',
};

const WEAK_LEVELS: readonly MasteryLevel[] = [1, 2, 3];
const PROFICIENT_LEVELS: readonly MasteryLevel[] = [4, 5];

type SemanticModeState = 'active' | 'needs_index' | 'locked' | 'unconfigured';

interface PersonalKnowledgeEntry {
  id: string;
  kind: 'note' | 'annotation' | 'highlight' | 'memory' | 'supplement';
  title: string;
  snippet: string;
  searchBody: string;
  conceptId?: string;
  annotationId?: string;
  moduleId?: string;
}

function sameLevels(a: readonly MasteryLevel[], b: readonly MasteryLevel[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function extractEndpointHostLabel(baseUrl: string, isEn: boolean): string {
  if (isLoopbackEmbeddingEndpoint(baseUrl)) {
    return isEn ? 'Local model · zero upload' : '本机模型 · 零上传';
  }
  try {
    const host = new URL(baseUrl).hostname;
    return isEn ? `Remote endpoint: ${host}` : `语义模型服务：${host}`;
  } catch {
    return isEn ? 'Configured semantic model' : '已配置语义模型';
  }
}

export function CommandPalette() {
  const {
    commandOpen,
    setCommandOpen,
    commandInitialQuery,
    consumeCommandInitialQuery,
    searchEngine,
    courses,
    activeCourse,
    selectCourse,
    navigate,
    openConceptDrawer,
    openConceptAnnotationsDrawer,
    openAiTutor,
    openAiSettings,
    openQuestionDrawer,
    theme,
    toggleTheme,
    setReadingMode,
    clozeEnabled,
    toggleClozeEnabled,
    conceptProgress,
    getConceptStatus,
    getConceptFlag,
    isConceptCollected,
    openExportCenter,
  } = useStudy();
  const { setFilterEnabled, setConceptFilter } = useConceptFilter();
  const { colorLegends, openColorLegendEditor } = useColorLegends();
  const { locale, t } = useI18n();
  const isEn = locale === 'en';

  const [query, setQuery] = useState('');
  const [isComposing, setIsComposing] = useState(false);
  const [searchScope, setSearchScope] = useState<'course' | 'all'>('course');
  const [courseMemories, setCourseMemories] = useState<AiMemoryRecord[]>([]);
  const [storedHighlights, setStoredHighlights] = useState<
    ReturnType<typeof loadCourseTextHighlights>
  >([]);
  const [storedPersonalCards, setStoredPersonalCards] = useState<
    ReturnType<typeof loadCoursePersonalCards>
  >([]);
  const [personalExpanded, setPersonalExpanded] = useState(false);

  const [selectedKinds, setSelectedKinds] = useState<SearchDocument['kind'][]>([]);
  const [selectedLevels, setSelectedLevels] = useState<MasteryLevel[]>([]);
  const [includeUnassessed, setIncludeUnassessed] = useState(false);
  const [flagColorFilter, setFlagColorFilter] = useState<FlagColor[]>([]);
  const [requireFlagged, setRequireFlagged] = useState(false);
  const [requireCollected, setRequireCollected] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // L3 Semantic Search 4-state awareness & single-flight index coordination
  const [aiConfigVersion, setAiConfigVersion] = useState(0);
  const [aiConfig, setAiConfig] = useState<AiConfigState>(() => loadAiConfig());
  const [vaultLocked, setVaultLocked] = useState<boolean>(() => isAiVaultLocked());
  const [coverage, setCoverage] = useState<CourseVectorCoverage>({
    totalChunks: 0,
    validCachedCount: 0,
    coverageRatio: 0,
    isComplete: false,
  });
  const [pausedCourses, setPausedCourses] = useState<Record<string, boolean>>({});
  const [indexConfirmOpen, setIndexConfirmOpen] = useState(false);
  const [syncSnap, setSyncSnap] = useState<VectorSyncProgressSnapshot | null>(null);
  const [semanticDocScores, setSemanticDocScores] = useState<Map<string, number>>(
    () => new Map(),
  );
  const [semanticLoading, setSemanticLoading] = useState(false);
  const [semanticNotice, setSemanticNotice] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const semanticReqSeqRef = useRef(0);
  const semanticAbortRef = useRef<AbortController | null>(null);

  // Selection-to-search handoff: consume `commandInitialQuery` on open and focus input at end
  useEffect(() => {
    if (!commandOpen || !commandInitialQuery) return;
    setQuery(commandInitialQuery);
    consumeCommandInitialQuery();
    const rafId = window.requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      try {
        el.setSelectionRange(len, len);
      } catch {
        // ignore selection range errors on unsupported environments
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [commandOpen, commandInitialQuery, consumeCommandInitialQuery]);

  // Sync AI config changes & vault lock/unlock events
  useEffect(() => {
    const refreshConfig = () => {
      setAiConfig(loadAiConfig());
      setVaultLocked(isAiVaultLocked());
      setAiConfigVersion((v) => v + 1);
    };
    window.addEventListener(AI_CONFIG_CHANGE_EVENT, refreshConfig);
    return () => window.removeEventListener(AI_CONFIG_CHANGE_EVENT, refreshConfig);
  }, []);

  // Load personal highlights, supplement cards & memories ONCE when palette opens or course switches
  useEffect(() => {
    if (!commandOpen) return;
    setAiConfig(loadAiConfig());
    setVaultLocked(isAiVaultLocked());
    setStoredHighlights(loadCourseTextHighlights(activeCourse.meta.id));
    setStoredPersonalCards(loadCoursePersonalCards(activeCourse.meta.id));
    let active = true;
    void listAiMemories(activeCourse.meta.id)
      .then((list) => {
        if (active) setCourseMemories(list);
      })
      .catch(() => {
        if (active) setCourseMemories([]);
      });
    return () => {
      active = false;
    };
  }, [commandOpen, activeCourse.meta.id]);

  // Collapse personal hits expansion when query changes
  useEffect(() => {
    setPersonalExpanded(false);
  }, [query]);

  // Resolve effective embedding config & public course chunks (never auto-upload personal notes!)
  const resolvedEmbCfg = useMemo<ResolvedEmbeddingConfig | null>(
    () => (vaultLocked ? null : resolveEffectiveEmbeddingConfig(aiConfig)),
    [aiConfig, vaultLocked],
  );

  const publicCourseChunks = useMemo(
    () => getCoursePassageIndex(activeCourse).chunks,
    [activeCourse],
  );

  // Probe coverage (with idempotent prebuilt .skemb hydration) & subscribe to any in-flight sync
  useEffect(() => {
    if (!commandOpen) return;
    setIndexConfirmOpen(false);
    if (!resolvedEmbCfg) {
      setCoverage({
        totalChunks: publicCourseChunks.length,
        validCachedCount: 0,
        coverageRatio: 0,
        isComplete: false,
      });
      setSyncSnap(null);
      return;
    }

    let cancelled = false;
    const courseId = activeCourse.meta.id;
    const fp = resolvedEmbCfg.fingerprint;

    const existingJob = getCourseVectorSyncSnapshot(courseId, fp);
    setSyncSnap(existingJob);
    const unsub = subscribeCourseVectorSync(courseId, fp, (snap) => {
      if (cancelled) return;
      setSyncSnap(snap);
      if (snap.status === 'done' || snap.status === 'cancelled' || snap.status === 'error') {
        void getCourseVectorCoverage(courseId, publicCourseChunks, fp).then((cov) => {
          if (!cancelled) setCoverage(cov);
        });
      }
    });

    void (async () => {
      await tryHydratePrebuiltSkemb(courseId, fp);
      const cov = await getCourseVectorCoverage(courseId, publicCourseChunks, fp);
      if (!cancelled) setCoverage(cov);
    })();

    return () => {
      cancelled = true;
      unsub();
    };
  }, [
    commandOpen,
    activeCourse.meta.id,
    publicCourseChunks,
    resolvedEmbCfg,
    aiConfigVersion,
  ]);

  const semanticState: SemanticModeState = useMemo(() => {
    if (vaultLocked && aiConfig.embedding?.enabled) return 'locked';
    if (!resolvedEmbCfg) return 'unconfigured';
    if (coverage.isComplete) return 'active';
    return 'needs_index';
  }, [vaultLocked, aiConfig.embedding?.enabled, resolvedEmbCfg, coverage.isComplete]);

  const semanticEnabledForCourse =
    semanticState === 'active' && !pausedCourses[activeCourse.meta.id];

  const handleConfirmBuildIndex = useCallback(() => {
    if (!resolvedEmbCfg) return;
    setIndexConfirmOpen(false);
    setSemanticNotice(null);
    const courseId = activeCourse.meta.id;
    const { promise } = startOrSubscribeCourseVectorSync(
      courseId,
      publicCourseChunks,
      resolvedEmbCfg,
      {
        useCorsProxy: aiConfig.useCorsProxy,
        corsProxyUrl: aiConfig.corsProxyUrl,
        onProgress: (snap) => {
          setSyncSnap(snap);
        },
      },
    );
    void promise.then(async (finalSnap) => {
      setSyncSnap(finalSnap.status === 'running' ? finalSnap : null);
      const cov = await getCourseVectorCoverage(
        courseId,
        publicCourseChunks,
        resolvedEmbCfg.fingerprint,
      );
      setCoverage(cov);
      if (finalSnap.status === 'done' && cov.isComplete) {
        setPausedCourses((prev) => ({ ...prev, [courseId]: false }));
      } else if (finalSnap.status === 'error' && finalSnap.error) {
        setSemanticNotice(
          isEn
            ? 'Could not complete course indexing. Check network or API key.'
            : '语义整理未能完成，请检查网络连接或语义模型配置。',
        );
      }
    });
  }, [
    activeCourse.meta.id,
    aiConfig.corsProxyUrl,
    aiConfig.useCorsProxy,
    isEn,
    publicCourseChunks,
    resolvedEmbCfg,
  ]);

  const handleCancelBuildIndex = useCallback(() => {
    if (!resolvedEmbCfg) return;
    cancelCourseVectorSync(activeCourse.meta.id, resolvedEmbCfg.fingerprint);
    setSyncSnap(null);
  }, [activeCourse.meta.id, resolvedEmbCfg]);

  const handleSemanticPillClick = useCallback(() => {
    if (semanticState === 'active') {
      setPausedCourses((prev) => ({
        ...prev,
        [activeCourse.meta.id]: !prev[activeCourse.meta.id],
      }));
      return;
    }
    if (semanticState === 'needs_index') {
      if (syncSnap?.status === 'running') return;
      setIndexConfirmOpen((v) => !v);
      return;
    }
    if (semanticState === 'locked') {
      setCommandOpen(false);
      openAiSettings('transport');
      return;
    }
    // State C: unconfigured -> jump to Step 4 (or Step 1 if uninitialized, handled by AiSettingsDialog)
    setCommandOpen(false);
    openAiSettings('media_rag');
  }, [
    activeCourse.meta.id,
    openAiSettings,
    semanticState,
    setCommandOpen,
    syncSnap?.status,
  ]);

  // Execute L3 semantic search through 5 billing gates when enabled & ready
  useEffect(() => {
    semanticAbortRef.current?.abort();
    semanticAbortRef.current = null;

    if (!commandOpen || !semanticEnabledForCourse || !resolvedEmbCfg) {
      setSemanticDocScores(new Map());
      setSemanticLoading(false);
      setSemanticNotice(null);
      return;
    }

    const trimmed = query.trim();
    if (!trimmed) {
      setSemanticDocScores(new Map());
      setSemanticLoading(false);
      setSemanticNotice(null);
      return;
    }

    // Gate 1: IME composition mute
    if (isComposing) return;

    // Secret egress guard
    if (containsSensitiveSecretPattern(trimmed)) {
      setSemanticDocScores(new Map());
      setSemanticLoading(false);
      setSemanticNotice(
        isEn
          ? 'Detected a key-like string — skipped remote semantic search for safety.'
          : '检测到疑似密钥内容，已自动跳过远程按意思找以保护安全。',
      );
      return;
    }

    // Gate 2: Min semantic query length
    if (!isEligibleForSemanticQuery(trimmed)) {
      setSemanticDocScores(new Map());
      setSemanticLoading(false);
      setSemanticNotice(null);
      return;
    }

    const isLocal = isLoopbackEmbeddingEndpoint(resolvedEmbCfg.baseUrl);
    const debounceMs = isLocal ? 180 : 400;
    const reqSeq = ++semanticReqSeqRef.current;

    const timer = window.setTimeout(() => {
      const controller = new AbortController();
      semanticAbortRef.current = controller;
      const timeoutId = window.setTimeout(() => controller.abort(), 3500);
      setSemanticLoading(true);
      setSemanticNotice(null);

      void (async () => {
        try {
          const embRes = await embedSearchQueryWithBillingGates(trimmed, resolvedEmbCfg, {
            useCorsProxy: aiConfig.useCorsProxy,
            corsProxyUrl: aiConfig.corsProxyUrl,
            signal: controller.signal,
          });
          if (reqSeq !== semanticReqSeqRef.current || controller.signal.aborted) return;

          if (!embRes.qVec) {
            setSemanticDocScores(new Map());
            if (embRes.blockedReason === 'rate_limited') {
              setSemanticNotice(
                isEn
                  ? 'Semantic search paused briefly to save quota (local results stay active).'
                  : '为避免频繁扣费，按意思找已暂缓片刻（本地检索正常生效）。',
              );
            } else if (embRes.blockedReason === 'circuit_open') {
              setSemanticNotice(
                isEn
                  ? 'Semantic endpoint returned an auth/quota limit; paused briefly.'
                  : '语义模型服务暂时受限，已自动退避（本地检索正常生效）。',
              );
            }
            return;
          }

          const targetCourses =
            searchScope === 'all' && courses.length > 1 ? courses : [activeCourse];
          const merged = new Map<string, number>();

          for (const course of targetCourses) {
            const chunks =
              course.meta.id === activeCourse.meta.id
                ? publicCourseChunks
                : getCoursePassageIndex(course).chunks;
            const scored = await scoreCourseVectorsWithQueryVec(
              course.meta.id,
              chunks,
              embRes.qVec,
              resolvedEmbCfg.fingerprint,
            );
            if (!scored.passedGate) continue;
            const mapped = mapPassageScoresToSearchDocs(course, chunks, scored.scores);
            for (const [docId, sim] of mapped.entries()) {
              const prev = merged.get(docId) ?? 0;
              if (sim > prev) merged.set(docId, sim);
            }
          }

          if (reqSeq !== semanticReqSeqRef.current) return;
          setSemanticDocScores(merged);
        } catch (err) {
          if (reqSeq !== semanticReqSeqRef.current) return;
          if (!controller.signal.aborted) {
            setSemanticDocScores(new Map());
            const msg = err instanceof Error ? err.message : '';
            if (/HTTP\s+(?:401|402|429)\b/.test(msg)) {
              setSemanticNotice(
                isEn
                  ? 'Semantic model auth/quota error — using local search only.'
                  : '语义模型验证或额度异常，已自动回退本地检索。',
              );
            }
          }
        } finally {
          window.clearTimeout(timeoutId);
          if (reqSeq === semanticReqSeqRef.current) {
            setSemanticLoading(false);
          }
        }
      })();
    }, debounceMs);

    return () => {
      window.clearTimeout(timer);
      semanticAbortRef.current?.abort();
    };
  }, [
    commandOpen,
    semanticEnabledForCourse,
    resolvedEmbCfg,
    query,
    isComposing,
    searchScope,
    courses,
    activeCourse,
    publicCourseChunks,
    aiConfig.useCorsProxy,
    aiConfig.corsProxyUrl,
    isEn,
  ]);

  const courseTitleMap = useMemo(
    () =>
      new Map(
        courses.map((c) => [c.meta.id, isEn ? c.meta.title.en : c.meta.title.zh]),
      ),
    [courses, isEn],
  );

  // Build personal knowledge micro-index ONCE per palette open / data update (zero localStorage JSON.parse on keystroke!)
  const personalIndexBundle = useMemo(() => {
    const entries: PersonalKnowledgeEntry[] = [];

    for (const rec of Object.values(conceptProgress)) {
      const cRec = activeCourse.concepts[rec.conceptId];
      const title = cRec
        ? isEn
          ? cRec.concept.titleEn
          : cRec.concept.titleZh
        : rec.conceptId;
      if (rec.note && rec.note.trim()) {
        const legacyId = `legacy-note:${rec.courseId}:${rec.conceptId}`;
        const alreadyMigrated = (rec.annotations ?? []).some((a) => a.id === legacyId);
        if (!alreadyMigrated) {
          entries.push({
            id: `note:${rec.conceptId}`,
            kind: 'note',
            title,
            snippet: rec.note.slice(0, 140),
            searchBody: rec.note,
            conceptId: rec.conceptId,
            moduleId: cRec?.concept.moduleId,
          });
        }
      }
      for (const ann of rec.annotations ?? []) {
        const body = `${ann.quote ?? ''} ${ann.question ?? ''} ${ann.answerExcerpt}`.trim();
        if (!body) continue;
        entries.push({
          id: `ann:${ann.id}`,
          kind: 'annotation',
          title,
          snippet: ann.answerExcerpt.slice(0, 140),
          searchBody: body,
          conceptId: rec.conceptId,
          annotationId: ann.id,
          moduleId: cRec?.concept.moduleId,
        });
      }
    }

    for (const hl of storedHighlights) {
      entries.push({
        id: `hl:${hl.id}`,
        kind: 'highlight',
        title:
          (hl.conceptId && activeCourse.concepts[hl.conceptId]?.concept.titleZh) ||
          (isEn ? 'Text Highlight' : '荧光笔高亮'),
        snippet: hl.text.slice(0, 140),
        searchBody: hl.text,
        conceptId: hl.conceptId,
        moduleId: hl.moduleId,
      });
    }

    for (const mem of courseMemories) {
      entries.push({
        id: `mem:${mem.id}`,
        kind: 'memory',
        title: mem.title,
        snippet: mem.content.slice(0, 140),
        searchBody: `${mem.content} ${mem.tags.join(' ')}`,
        conceptId: mem.conceptIds[0],
      });
    }

    for (const card of storedPersonalCards) {
      entries.push({
        id: `pcard:${card.id}`,
        kind: 'supplement',
        title: card.title,
        snippet: card.bodyMarkdown.slice(0, 140),
        searchBody: card.bodyMarkdown,
        moduleId: card.moduleId,
      });
    }

    const byId = new Map(entries.map((e) => [e.id, e]));
    const index = new FuzzySearchIndex(
      entries.map((e) => ({
        id: e.id,
        title: e.title,
        body: e.searchBody,
      })),
    );
    return { entries, byId, index };
  }, [
    conceptProgress,
    activeCourse.concepts,
    storedHighlights,
    courseMemories,
    storedPersonalCards,
    isEn,
  ]);

  // Personal knowledge search (exact first, then pre-built fuzzy index; zero silent truncation with expand CTA)
  const personalHits = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const lower = trimmed.toLowerCase();
    const out: PersonalKnowledgeEntry[] = [];
    const seen = new Set<string>();

    // Exact / substring hits first (preserves 1-char CJK)
    for (const entry of personalIndexBundle.entries) {
      if (
        entry.title.toLowerCase().includes(lower) ||
        entry.searchBody.toLowerCase().includes(lower)
      ) {
        seen.add(entry.id);
        out.push(entry);
      }
    }

    // Typo-tolerant hits via pre-built micro-index
    const fuzzyHits = personalIndexBundle.index.search(trimmed, 40);
    for (const fh of fuzzyHits) {
      if (seen.has(fh.docId)) continue;
      const entry = personalIndexBundle.byId.get(fh.docId);
      if (entry) {
        seen.add(entry.id);
        out.push(entry);
      }
    }

    // Fallback check for short multi-token personal entries
    if (out.length === 0 && trimmed.length >= 2) {
      for (const entry of personalIndexBundle.entries) {
        if (seen.has(entry.id)) continue;
        if (fuzzyMatchesText(trimmed, `${entry.title} ${entry.searchBody}`)) {
          seen.add(entry.id);
          out.push(entry);
        }
      }
    }

    return out;
  }, [query, personalIndexBundle]);

  const toggleKind = (kind: SearchDocument['kind']) => {
    setSelectedKinds((prev) =>
      prev.includes(kind) ? prev.filter((k) => k !== kind) : [...prev, kind],
    );
  };

  const toggleLevel = (level: MasteryLevel) => {
    setSelectedLevels((prev) =>
      prev.includes(level)
        ? prev.filter((lv) => lv !== level)
        : [...prev, level].sort((a, b) => a - b),
    );
  };

  const applyQuickLevels = (levels: readonly MasteryLevel[]) => {
    if (!includeUnassessed && sameLevels(selectedLevels, levels)) {
      setSelectedLevels([]);
    } else {
      setSelectedLevels([...levels]);
      setIncludeUnassessed(false);
    }
  };

  const togglePaletteFlagColor = (color: FlagColor) => {
    setFlagColorFilter((prev) => {
      const next = prev.includes(color)
        ? prev.filter((c) => c !== color)
        : [...prev, color];
      return STUDY_COLORS.filter((c) => next.includes(c));
    });
  };

  const activeFilterCount =
    (selectedKinds.length > 0 ? 1 : 0) +
    (selectedLevels.length > 0 || includeUnassessed ? 1 : 0) +
    (flagColorFilter.length > 0 ? 1 : 0) +
    (requireFlagged ? 1 : 0) +
    (requireCollected ? 1 : 0);

  const hasAnyFilter = activeFilterCount > 0;

  const clearAllFilters = useCallback(() => {
    setSelectedKinds([]);
    setSelectedLevels([]);
    setIncludeUnassessed(false);
    setFlagColorFilter([]);
    setRequireFlagged(false);
    setRequireCollected(false);
  }, []);

  // Reset stale filters cleanly when active course switches
  useEffect(() => {
    clearAllFilters();
    setFiltersOpen(false);
  }, [activeCourse.meta.id, clearAllFilters]);

  const questionConceptMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const exam of activeCourse.exams) {
      for (const q of exam.questions) {
        map.set(`${exam.id}:${q.id}`, q.conceptIds);
      }
    }
    return map;
  }, [activeCourse.exams]);

  const docLookupMap = useMemo(() => {
    const map = new Map<string, SearchDocument>();
    for (const c of courses) {
      for (const d of c.searchDocs) {
        map.set(d.id, d);
      }
    }
    return map;
  }, [courses]);

  const tieredResults = useMemo<TieredFusionHit[]>(() => {
    const scopeCourseId =
      searchScope === 'all' && courses.length > 1 ? undefined : activeCourse.meta.id;

    let candidates: TieredFusionHit[];
    if (query.trim()) {
      const rich = searchEngine.searchRich(query, 48, scopeCourseId);
      const l1Docs = rich.filter((h) => h.matchTier === 'exact');
      const l2Docs = rich.filter((h) => h.matchTier === 'fuzzy');
      const l25PartialDocs = rich.filter((h) => h.matchTier === 'partial');
      candidates = fuseTieredSearchResults({
        l1Docs,
        l2Docs,
        l25PartialDocs,
        semanticDocScores: semanticEnabledForCourse ? semanticDocScores : new Map(),
        docLookup: docLookupMap,
        limit: 48,
      });
    } else {
      const baseDocs = scopeCourseId
        ? activeCourse.searchDocs
        : courses.flatMap((c) => c.searchDocs).slice(0, 48);
      candidates = baseDocs.map((doc, i) => ({
        doc,
        matchTier: 'exact' as const,
        score: 100 - i,
      }));
    }

    const getDocConceptIds = (doc: SearchDocument): string[] => {
      if (doc.kind === 'concept') return [doc.targetId];
      if (doc.kind === 'term') {
        return activeCourse.concepts[doc.targetId] ? [doc.targetId] : [];
      }
      if (doc.kind === 'question' && doc.examId) {
        return questionConceptMap.get(`${doc.examId}:${doc.targetId}`) ?? [];
      }
      return [];
    };

    const hasMasteryFacet = selectedLevels.length > 0 || includeUnassessed;
    const hasFlagColorFacet = flagColorFilter.length > 0;

    return candidates
      .filter(({ doc }) => {
        if (scopeCourseId && doc.courseId !== scopeCourseId) return false;

        // Group 1: Content Kind (OR within group)
        if (selectedKinds.length > 0 && !selectedKinds.includes(doc.kind)) {
          return false;
        }

        const cids =
          hasMasteryFacet || hasFlagColorFacet || requireFlagged || requireCollected
            ? getDocConceptIds(doc)
            : [];

        // Group 2: Mastery Levels + Unassessed (OR within group)
        if (hasMasteryFacet) {
          if (cids.length === 0) return false;
          const ok = cids.some((cid) => {
            const score = masteryToScore(getConceptStatus(cid));
            if (score === 0) return includeUnassessed;
            return selectedLevels.includes(score as MasteryLevel);
          });
          if (!ok) return false;
        }

        // Group 3: Flag Colors (OR within group)
        if (hasFlagColorFacet) {
          if (cids.length === 0) return false;
          const ok = cids.some((cid) => {
            const color = getConceptFlag(cid);
            return color !== null && flagColorFilter.includes(color);
          });
          if (!ok) return false;
        }

        // Group 4: Mark Signals (Flagged / Collected)
        if (requireFlagged) {
          if (cids.length === 0 || !cids.some((cid) => getConceptFlag(cid) !== null)) {
            return false;
          }
        }
        if (requireCollected) {
          if (cids.length === 0 || !cids.some((cid) => isConceptCollected(cid))) {
            return false;
          }
        }

        return true;
      })
      .slice(0, 24);
  }, [
    query,
    searchScope,
    courses,
    selectedKinds,
    selectedLevels,
    includeUnassessed,
    flagColorFilter,
    requireFlagged,
    requireCollected,
    searchEngine,
    semanticEnabledForCourse,
    semanticDocScores,
    docLookupMap,
    activeCourse.meta.id,
    activeCourse.searchDocs,
    activeCourse.concepts,
    getConceptStatus,
    getConceptFlag,
    isConceptCollected,
    questionConceptMap,
  ]);

  const exactResults = useMemo(
    () => tieredResults.filter((r) => r.matchTier === 'exact'),
    [tieredResults],
  );
  const extendedResults = useMemo(
    () => tieredResults.filter((r) => r.matchTier !== 'exact'),
    [tieredResults],
  );

  const visiblePersonalHits = useMemo(
    () => (personalExpanded ? personalHits : personalHits.slice(0, 10)),
    [personalExpanded, personalHits],
  );
  const hiddenPersonalCount = Math.max(0, personalHits.length - 10);

  // Quick Actions with bilingual keyword matching (promoted to top on empty query!)
  const quickActionItems = useMemo(() => {
    const items = [
      {
        id: 'action-collections',
        icon: <Bookmark className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />,
        label: isEn ? `Open ${t('nav.collections')}` : '打开「我的收藏夹」',
        keywords: ['收藏', '收藏夹', '书签', 'collections', 'bookmark', 'bookmarks', 'saved'],
        run: () => {
          navigate({ view: 'collections' });
        },
      },
      {
        id: 'action-cloze',
        icon: <EyeOff className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />,
        label: clozeEnabled
          ? isEn
            ? 'Disable full-page cloze mode (Alt+C)'
            : '关闭全页卡片挖空模式 (Alt+C)'
          : isEn
            ? 'Enable full-page cloze mode (Alt+C)'
            : '开启全页卡片挖空模式 (Alt+C)',
        keywords: ['挖空', '填空', '遮挡', '主动回忆', 'cloze', 'blank', 'mask', 'alt+c'],
        run: () => {
          toggleClozeEnabled();
        },
      },
      {
        id: 'action-weak-only',
        icon: <Sparkles className="h-3.5 w-3.5 shrink-0 text-sem-core" strokeWidth={1.75} />,
        label: isEn
          ? 'Show weak concepts only (L1–L3) in module view'
          : '讲义页仅显示「薄弱（1–3分）」知识点',
        keywords: ['薄弱', '不会', '生疏', '筛选', 'weak', '1-3', 'l1', 'l3', 'mastery'],
        run: () => {
          setFilterEnabled(true);
          setConceptFilter((prev) => ({
            ...prev,
            mastery: {
              mode: 'comparator',
              comparator: 'lte',
              level: 3,
              includeUnassessed: false,
            },
          }));
        },
      },
      {
        id: 'action-cram',
        icon: <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />,
        label: isEn ? 'Switch to Cram Mode' : '切换到「考前速记模式」',
        keywords: ['速记', '考前', '精简', '冲刺', 'cram', 'compact', 'mode'],
        run: () => {
          setReadingMode('cram');
        },
      },
      {
        id: 'action-export-center',
        icon: <Download className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />,
        label: isEn ? `Open ${t('export.title')}` : '打开「备份与 AI 导出中心」',
        keywords: ['导出', '备份', '下载', 'json', 'markdown', 'export', 'backup', 'sync'],
        run: () => {
          openExportCenter('ai_pack');
        },
      },
      {
        id: 'action-theme',
        icon:
          theme === 'dark' ? (
            <Sun className="h-3.5 w-3.5 shrink-0 text-sem-warn" strokeWidth={1.75} />
          ) : (
            <Moon className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
          ),
        label: isEn
          ? theme === 'dark'
            ? `Switch to ${t('topbar.themeLight')}`
            : `Switch to ${t('topbar.themeDark')}`
          : theme === 'dark'
            ? '切换到浅色护眼模式'
            : '切换到深色模式',
        keywords: ['深色', '浅色', '暗黑', '夜间', '主题', '外观', 'dark', 'light', 'theme', 'mode'],
        run: () => {
          toggleTheme();
        },
      },
    ];
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(trimmed) ||
        item.keywords.some((kw) => kw.includes(trimmed) || trimmed.includes(kw)),
    );
  }, [
    isEn,
    t,
    clozeEnabled,
    theme,
    query,
    navigate,
    toggleClozeEnabled,
    setFilterEnabled,
    setConceptFilter,
    setReadingMode,
    openExportCenter,
    toggleTheme,
  ]);

  const isBlankBrowseState = !query.trim() && !hasAnyFilter;
  const visibleExactResults = isBlankBrowseState ? exactResults.slice(0, 10) : exactResults;

  const renderQuickActionsGroup = () => {
    if (quickActionItems.length === 0) return null;
    return (
      <Command.Group
        data-testid="cmdk-quick-actions-group"
        heading={isEn ? 'Quick Actions' : '快捷动作'}
        className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
      >
        {quickActionItems.map((action) => (
          <Command.Item
            key={action.id}
            value={action.id}
            onSelect={() => {
              setQuery('');
              setCommandOpen(false);
              action.run();
            }}
            className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs aria-selected:bg-primary-soft/65"
          >
            {action.icon}
            <span className="truncate">{action.label}</span>
          </Command.Item>
        ))}
      </Command.Group>
    );
  };

  const handleSelectDoc = (doc: SearchDocument) => {
    setCommandOpen(false);
    setQuery('');
    if (doc.courseId && doc.courseId !== activeCourse.meta.id) {
      selectCourse(doc.courseId);
    }
    if (doc.kind === 'module' && doc.moduleId) {
      navigate({ view: 'module', moduleId: doc.moduleId });
    } else if (doc.kind === 'concept' && doc.moduleId) {
      navigate({ view: 'module', moduleId: doc.moduleId, anchor: `concept-${doc.targetId}` });
    } else if (doc.kind === 'term') {
      if (doc.courseId === activeCourse.meta.id && activeCourse.concepts[doc.targetId]) {
        openConceptDrawer(doc.targetId);
      } else if (doc.moduleId) {
        navigate({ view: 'module', moduleId: doc.moduleId });
      }
    } else if (doc.kind === 'question' && doc.examId) {
      if (!doc.courseId || doc.courseId === activeCourse.meta.id) {
        openQuestionDrawer({
          examId: doc.examId,
          questionId: doc.targetId,
          revealSolution: false,
        });
      } else {
        navigate({ view: 'exam', examId: doc.examId, questionId: doc.targetId });
      }
    }
  };

  const isWeakQuickActive = !includeUnassessed && sameLevels(selectedLevels, WEAK_LEVELS);
  const isProficientQuickActive =
    !includeUnassessed && sameLevels(selectedLevels, PROFICIENT_LEVELS);

  const getFlagLabel = (color: FlagColor) =>
    formatStudyColorTooltip('flag', color, colorLegends, locale);

  const semanticPillMeta = useMemo(() => {
    if (syncSnap?.status === 'running') {
      const pct =
        syncSnap.total > 0 ? Math.min(100, Math.round((syncSnap.done / syncSnap.total) * 100)) : 0;
      return {
        label: isEn
          ? `Indexing ${syncSnap.done}/${syncSnap.total} (${pct}%)`
          : `正在整理 ${syncSnap.done}/${syncSnap.total} (${pct}%)`,
        title: isEn
          ? 'Building local semantic index for public course notes'
          : '正在整理本课公开笔记语义索引（可关闭窗口后台继续）',
        toneClass: 'border-primary/40 bg-primary-soft/65 text-primary',
      };
    }
    if (semanticState === 'active') {
      const hostHint = resolvedEmbCfg
        ? extractEndpointHostLabel(resolvedEmbCfg.baseUrl, isEn)
        : '';
      if (pausedCourses[activeCourse.meta.id]) {
        return {
          label: isEn ? 'Meaning Search · Paused' : '按意思找 · 已暂停',
          title: isEn
            ? `Paused for this session (${hostHint}). Click to resume.`
            : `当前会话已暂停（${hostHint}），点击恢复按意思找`,
          toneClass: 'border-border bg-surface text-muted-foreground hover:text-foreground',
        };
      }
      return {
        label: isEn ? 'Meaning Search · On' : '按意思找 · 已开启',
        title: isEn
          ? `Auto-enabled (${hostHint}). Click to pause for this session.`
          : `已自动开启（${hostHint}），点击可临时暂停`,
        toneClass: 'border-sem-ok/40 bg-sem-ok-soft/60 text-sem-ok',
      };
    }
    if (semanticState === 'needs_index') {
      const hasPartial = coverage.validCachedCount > 0 && coverage.totalChunks > 0;
      return {
        label: hasPartial
          ? isEn
            ? `Resume indexing ${coverage.validCachedCount}/${coverage.totalChunks}`
            : `继续整理 ${coverage.validCachedCount}/${coverage.totalChunks}`
          : isEn
            ? 'Meaning Search · Click to enable'
            : '按意思找 · 点击开启',
        title: isEn
          ? 'Index public notes once so you can search by meaning'
          : '整理本课公开笔记后即可按意思找（之后本地永久复用）',
        toneClass: 'border-primary/35 bg-primary-soft/35 text-primary hover:bg-primary-soft/60',
      };
    }
    if (semanticState === 'locked') {
      return {
        label: isEn ? 'Meaning Search · Unlock to enable' : '按意思找 · 解锁后开启',
        title: isEn
          ? 'Unlock your local AI access password to enable meaning search'
          : '输入本地保护密码解锁后即可开启按意思找',
        toneClass: 'border-sem-warn/40 bg-sem-warn-soft/50 text-sem-warn hover:bg-sem-warn-soft/75',
      };
    }
    return {
      label: isEn ? 'Meaning Search · Set up model' : '按意思找 · 去开启语义模型',
      title: isEn
        ? 'Configure a semantic model in AI Settings to search by meaning'
        : '前往 AI 设置开启语义模型即可支持按意思找',
      toneClass: 'border-border bg-surface text-muted-foreground hover:border-primary/40 hover:text-primary',
    };
  }, [
    activeCourse.meta.id,
    coverage.totalChunks,
    coverage.validCachedCount,
    isEn,
    pausedCourses,
    resolvedEmbCfg,
    semanticState,
    syncSnap,
  ]);

  const renderDocItem = (hit: TieredFusionHit) => {
    const { doc, matchTier } = hit;
    const meta = KIND_META[doc.kind];
    const Icon = meta.Icon;
    const conceptStatus =
      doc.kind === 'concept' ? getConceptStatus(doc.targetId) : null;
    const hasConceptRef =
      doc.kind === 'concept' ||
      (doc.kind === 'term' && Boolean(activeCourse.concepts[doc.targetId]));
    const itemFlagColor = hasConceptRef ? getConceptFlag(doc.targetId) : null;
    const itemFlagMeta = itemFlagColor ? FLAG_META[itemFlagColor] : null;
    const itemCollected = hasConceptRef ? isConceptCollected(doc.targetId) : false;

    return (
      <Command.Item
        key={doc.id}
        value={doc.id}
        data-match-tier={matchTier}
        onSelect={() => handleSelectDoc(doc)}
        className="flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 text-sm aria-selected:bg-primary-soft/65"
      >
        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" strokeWidth={1.75} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate font-medium text-foreground">{doc.titleEn}</span>
            <Badge variant="neutral" size="compact" className="shrink-0">
              {isEn ? meta.en : meta.zh}
            </Badge>
            {matchTier === 'fuzzy' && (
              <Badge
                variant="warn"
                size="compact"
                data-testid="cmdk-tier-fuzzy-badge"
                className="shrink-0"
              >
                {t('search.tierFuzzy')}
              </Badge>
            )}
            {matchTier === 'partial' && (
              <Badge
                variant="l4"
                size="compact"
                data-testid="cmdk-tier-partial-badge"
                className="shrink-0 max-w-[14rem] truncate"
                title={
                  hit.matchedTerms && hit.matchedTerms.length > 0
                    ? t('search.tierPartial', {
                        terms: hit.matchedTerms.join(isEn ? ', ' : '、'),
                      })
                    : undefined
                }
              >
                {hit.matchedTerms && hit.matchedTerms.length > 0
                  ? t('search.tierPartial', {
                      terms: hit.matchedTerms.slice(0, 2).join(isEn ? ', ' : '、'),
                    })
                  : isEn
                    ? 'Partial Match'
                    : '局部命中'}
              </Badge>
            )}
            {matchTier === 'semantic' && (
              <Badge
                variant="primary"
                size="compact"
                data-testid="cmdk-tier-semantic-badge"
                className="shrink-0"
              >
                {t('search.tierSemantic')}
              </Badge>
            )}
            {conceptStatus && (
              <Badge
                variant={MASTERY_STATUS_META[conceptStatus].badgeVariant}
                size="compact"
                className="shrink-0 tabular-nums"
              >
                {isEn
                  ? EN_MASTERY_SHORT[conceptStatus]
                  : MASTERY_STATUS_META[conceptStatus].compactBadgeLabel}
              </Badge>
            )}
            {itemFlagColor && itemFlagMeta && (
              <span
                title={getFlagLabel(itemFlagColor)}
                aria-label={getFlagLabel(itemFlagColor)}
                className={cn('inline-flex items-center shrink-0', itemFlagMeta.textClass)}
              >
                <Flag className="h-3 w-3" strokeWidth={1.75} />
              </span>
            )}
            {itemCollected && (
              <span
                title={isEn ? 'Bookmarked' : '已收藏'}
                className="inline-flex items-center text-primary shrink-0"
              >
                <Bookmark className="h-3 w-3" strokeWidth={1.75} />
              </span>
            )}
          </div>
          <p className="truncate text-xs text-muted-foreground mt-0.5">
            {doc.courseId !== activeCourse.meta.id && (
              <span className="mr-1.5 rounded border border-border bg-surface-subtle px-1 py-0.2 font-mono text-[10px] text-primary">
                {courseTitleMap.get(doc.courseId) ?? doc.courseId}
              </span>
            )}
            {doc.titleZh}
          </p>
        </div>
      </Command.Item>
    );
  };

  return (
    <Dialog open={commandOpen} onOpenChange={setCommandOpen}>
      <DialogContent
        size="standard"
        hideClose
        className="max-h-[82dvh] flex flex-col overflow-hidden p-0 gap-0"
      >
        <DialogTitle className="sr-only">
          {isEn
            ? 'Offline bilingual search and mastery filters'
            : '离线中英全局检索与按掌握状态筛选'}
        </DialogTitle>
        <Command
          shouldFilter={false}
          className="flex min-h-0 flex-1 flex-col bg-surface text-foreground"
        >
          {/* Row 1: Search Input + Scope SegmentedControl + Collapsible Filter Trigger + Clear | Close */}
          <div className="flex shrink-0 items-center gap-2 border-b border-border px-6 py-3.5">
            <Search className="h-4 w-4 text-muted-foreground shrink-0" strokeWidth={1.75} />
            <Command.Input
              ref={inputRef}
              value={query}
              onValueChange={setQuery}
              onCompositionStart={() => setIsComposing(true)}
              onCompositionEnd={() => setIsComposing(false)}
              placeholder={
                isEn
                  ? 'Search concepts, terms, questions, personal notes, or quick actions...'
                  : '搜知识点、术语、题号、个人批注，或输入「深色 / 挖空 / 速记 / 导出」执行快捷动作…'
              }
              className="w-full min-w-0 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
            {courses.length > 1 && (
              <SegmentedControl<'course' | 'all'>
                data-testid="cmdk-course-scope-toggle"
                ariaLabel={isEn ? 'Search course scope' : '检索课程范围'}
                size="xs"
                value={searchScope}
                onChange={setSearchScope}
                items={[
                  {
                    id: 'course',
                    label: activeCourse.meta.code
                      ? isEn
                        ? activeCourse.meta.code
                        : `仅 ${activeCourse.meta.code}`
                      : isEn
                        ? 'This Course'
                        : '当前课程',
                    title: isEn
                      ? `Search only inside current course "${activeCourse.meta.title.en}"`
                      : `仅检索当前课程「${activeCourse.meta.title.zh || activeCourse.meta.title.en}」的全部章节、习题与批注`,
                  },
                  {
                    id: 'all',
                    label: isEn ? `All (${courses.length})` : `全部课程 (${courses.length})`,
                    title: isEn
                      ? `Search across all ${courses.length} loaded courses`
                      : `跨全部 ${courses.length} 门已加载课程联合检索`,
                    icon: <Globe className="h-3 w-3" strokeWidth={1.75} />,
                  },
                ]}
              />
            )}
            <UnifiedFilterTrigger
              variant="inline-expand"
              open={filtersOpen}
              onToggle={() => setFiltersOpen((v) => !v)}
              activeCount={activeFilterCount}
              collapsedLabel={isEn ? 'Filter' : '筛选'}
              expandedLabel={isEn ? 'Hide' : '收起'}
              size="xs"
              data-testid="cmdk-filter-toggle"
            />
            {query.length > 0 && (
              <button
                type="button"
                data-testid="cmdk-clear-query-btn"
                onClick={() => setQuery('')}
                className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer whitespace-nowrap"
              >
                {isEn ? 'Clear' : '清空'}
              </button>
            )}
          </div>

          {/* Row 2: Compact 36px Semantic Search + Active Filter Reset Strip */}
          <div className="shrink-0 border-b border-border/80 bg-surface-subtle/30 px-6 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <button
                  type="button"
                  data-testid="cmdk-semantic-toggle"
                  data-semantic-state={semanticState}
                  onClick={handleSemanticPillClick}
                  title={semanticPillMeta.title}
                  className={cn(
                    'inline-flex min-h-6 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                    semanticPillMeta.toneClass,
                  )}
                >
                  {syncSnap?.status === 'running' || semanticLoading ? (
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin" strokeWidth={1.75} />
                  ) : semanticState === 'locked' ? (
                    <Lock className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                  ) : (
                    <Sparkles className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                  )}
                  <span>{semanticPillMeta.label}</span>
                </button>
                {syncSnap?.status === 'running' && (
                  <button
                    type="button"
                    data-testid="cmdk-semantic-cancel-btn"
                    onClick={handleCancelBuildIndex}
                    aria-label={isEn ? 'Cancel indexing' : '取消整理'}
                    title={isEn ? 'Cancel indexing' : '取消整理'}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-border bg-surface text-muted-foreground hover:border-sem-core/45 hover:text-sem-core transition-colors cursor-pointer"
                  >
                    <X className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                )}
                {semanticNotice && (
                  <span
                    data-testid="cmdk-semantic-notice"
                    className="text-[11px] text-muted-foreground"
                  >
                    {semanticNotice}
                  </span>
                )}
              </div>

              {hasAnyFilter ? (
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-medium text-primary tabular-nums">
                    {isEn
                      ? `${activeFilterCount} filter(s) active`
                      : `已选 ${activeFilterCount} 组筛选`}
                  </span>
                  <button
                    type="button"
                    data-testid="cmdk-clear-filters-btn"
                    onClick={clearAllFilters}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-muted-foreground hover:bg-surface hover:text-sem-core transition-colors cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                    {isEn ? 'Clear filters' : '清空筛选'}
                  </button>
                </div>
              ) : (
                <span className="hidden sm:inline text-[10.5px] text-muted-foreground">
                  {isEn
                    ? 'Local typo-tolerant search is always on'
                    : '本地拼写容错检索默认开启 · 零网络消耗'}
                </span>
              )}
            </div>

            {/* State B One-Time Public-Notes Index Confirmation */}
            {indexConfirmOpen && semanticState === 'needs_index' && (
              <div
                data-testid="cmdk-semantic-confirm-box"
                className="mt-2 flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-primary/30 bg-surface px-3.5 py-2.5 text-xs"
              >
                <p className="min-w-0 flex-1 leading-relaxed text-foreground/90">
                  {isEn
                    ? 'Enabling will let AI read the public notes of this course once (~10–30s, minimal quota, saved locally for reuse). Private notes are not uploaded, and you can close search while it runs.'
                    : '开启后 AI 会先读一遍本课公开笔记（约 10–30 秒，仅消耗极少量额度，之后本地永久复用，期间可关闭搜索框继续阅读）。不会静默上传私人批注。'}
                </p>
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => setIndexConfirmOpen(false)}
                  >
                    {isEn ? 'Not now' : '暂不'}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    data-testid="cmdk-semantic-confirm-start-btn"
                    onClick={handleConfirmBuildIndex}
                  >
                    {isEn ? 'Start indexing' : '开始整理'}
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Collapsible Zero-Nested-Box Filter Panel (CSS Grid 0fr -> 1fr, C1 + C10 FilterSection) */}
          <div
            data-testid="cmdk-filters-drawer"
            data-state={filtersOpen ? 'open' : 'closed'}
            className={cn(
              'grid shrink-0 transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none',
              filtersOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
            )}
          >
            <div inert={!filtersOpen || undefined} aria-hidden={!filtersOpen} className="min-h-0 overflow-hidden">
              <div className="border-b border-border bg-surface-subtle/35 px-6 py-3 space-y-2.5">
                <div className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                  <FilterSection title={isEn ? 'Content Type' : '内容类型'}>
                    {KIND_ORDER.map((kind) => (
                      <FilterCheckbox
                        key={kind}
                        size="xs"
                        checked={selectedKinds.includes(kind)}
                        onChange={() => toggleKind(kind)}
                        label={isEn ? KIND_META[kind].en : KIND_META[kind].shortZh}
                      />
                    ))}
                  </FilterSection>

                  <FilterSection title={isEn ? 'Marks' : '标记状态'}>
                    <FilterCheckbox
                      size="xs"
                      checked={requireFlagged}
                      onChange={setRequireFlagged}
                      icon={
                        <Flag
                          className="h-3 w-3 shrink-0 text-sem-warn"
                          strokeWidth={1.75}
                        />
                      }
                      label={isEn ? 'Flagged' : '已标旗'}
                    />
                    <FilterCheckbox
                      size="xs"
                      checked={requireCollected}
                      onChange={setRequireCollected}
                      icon={
                        <Bookmark
                          className="h-3 w-3 shrink-0 text-primary"
                          strokeWidth={1.75}
                        />
                      }
                      label={isEn ? 'Bookmarked' : '已收藏'}
                    />
                  </FilterSection>
                </div>

                <FilterSection
                  title={t('study.masteryStatus')}
                  className="border-t border-border/70 pt-2.5"
                  action={
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => applyQuickLevels(WEAK_LEVELS)}
                        className={cn(
                          'cursor-pointer transition-colors hover:text-foreground',
                          isWeakQuickActive
                            ? 'font-semibold text-foreground underline underline-offset-2'
                            : 'text-muted-foreground',
                        )}
                      >
                        {isEn ? 'Weak 1–3' : '薄弱 1–3'}
                      </button>
                      <span aria-hidden="true" className="text-border-strong">
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() => applyQuickLevels(PROFICIENT_LEVELS)}
                        className={cn(
                          'cursor-pointer transition-colors hover:text-foreground',
                          isProficientQuickActive
                            ? 'font-semibold text-foreground underline underline-offset-2'
                            : 'text-muted-foreground',
                        )}
                      >
                        {isEn ? 'Proficient 4–5' : '熟练 4–5'}
                      </button>
                    </div>
                  }
                >
                  {MASTERY_LEVELS.map((lv) => (
                    <FilterCheckbox
                      key={lv.level}
                      size="xs"
                      checked={selectedLevels.includes(lv.level)}
                      onChange={() => toggleLevel(lv.level)}
                      icon={
                        <span
                          aria-hidden="true"
                          className={cn('h-1.5 w-1.5 rounded-full', lv.dotClass)}
                        />
                      }
                      label={isEn ? `L${lv.level}` : `${lv.level}分`}
                      title={isEn ? EN_MASTERY_SHORT[lv.status] : lv.scoreLabel}
                    />
                  ))}
                  <FilterCheckbox
                    size="xs"
                    checked={includeUnassessed}
                    onChange={setIncludeUnassessed}
                    label={isEn ? 'Unassessed' : '未评估'}
                  />
                </FilterSection>

                <FilterSection
                  title={isEn ? 'Flag Colors' : '旗帜色标'}
                  className="border-t border-border/70 pt-2.5"
                  action={
                    <button
                      type="button"
                      data-testid="cmdk-flag-legend-btn"
                      onClick={() => openColorLegendEditor('flag')}
                      title={t('selection.colorLegendBtn')}
                      aria-label={t('selection.colorLegendBtn')}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-surface-subtle hover:text-primary transition-colors cursor-pointer"
                    >
                      <Palette className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                      <span>{t('selection.colorLegendBtn')}</span>
                    </button>
                  }
                >
                  {STUDY_COLORS.map((color) => {
                    const meta = FLAG_META[color];
                    const flagLabel = getFlagLabel(color);
                    return (
                      <FilterCheckbox
                        key={color}
                        size="xs"
                        data-testid={`cmdk-flag-color-${color}`}
                        checked={flagColorFilter.includes(color)}
                        onChange={() => togglePaletteFlagColor(color)}
                        title={flagLabel}
                        icon={
                          <Flag
                            className={cn('h-3 w-3 shrink-0', meta.textClass)}
                            strokeWidth={1.75}
                          />
                        }
                        label={flagLabel}
                      />
                    );
                  })}
                </FilterSection>
              </div>
            </div>
          </div>

          <Command.List className="min-h-0 flex-1 overflow-y-auto px-3 py-2.5 sk-scroll-pane">
            {/* Promote Quick Actions to TOP on empty browse OR when query matches quick actions */}
            {(isBlankBrowseState || (query.trim().length > 0 && quickActionItems.length > 0)) && (
              <>
                {renderQuickActionsGroup()}
                {(visibleExactResults.length > 0 ||
                  extendedResults.length > 0 ||
                  personalHits.length > 0) && (
                  <Command.Separator className="my-2 h-px bg-border/80" />
                )}
              </>
            )}

            {tieredResults.length === 0 &&
              personalHits.length === 0 &&
              quickActionItems.length === 0 && (
                <div
                  data-testid="cmdk-empty-state"
                  className="py-10 text-center text-sm text-muted-foreground"
                >
                  {isEn
                    ? 'No matching entries for the current query or filters. Try relaxing mastery/flag filters or clearing keywords.'
                    : '当前搜索/状态筛选下没有匹配条目，可放宽熟练度、旗色或清空关键词。'}
                </div>
              )}

            {/* Tier 1: Exact / Prefix Results (capped to 10 on blank browse so Quick Actions stay prominent) */}
            {visibleExactResults.length > 0 && (
              <Command.Group
                data-testid="cmdk-exact-results-group"
                heading={
                  query.trim() || hasAnyFilter
                    ? isEn
                      ? `Results (${exactResults.length})`
                      : `匹配结果（${exactResults.length}）`
                    : isEn
                      ? 'Quick Jump · Core Topics'
                      : '快速直达 · 核心知识点'
                }
                className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                {visibleExactResults.map(renderDocItem)}
              </Command.Group>
            )}

            {/* Soft divider between L1 exact results and pure L2/L3 suggestions */}
            {exactResults.length > 0 && extendedResults.length > 0 && (
              <Command.Separator className="my-2 h-px bg-border/80" />
            )}

            {/* Tier 2, 2.5 & 3: Fuzzy Spelling, Partial Keyword & Related Meaning Suggestions */}
            {extendedResults.length > 0 && (
              <Command.Group
                data-testid="cmdk-extended-results-group"
                heading={
                  extendedResults.some((r) => r.matchTier === 'partial')
                    ? isEn
                      ? `Partial, Spelling & Related Matches (${extendedResults.length})`
                      : `局部命中、相近拼写与语义相关（${extendedResults.length}）`
                    : isEn
                      ? `Close Spelling & Related Meaning (${extendedResults.length})`
                      : `相近拼写与语义相关（${extendedResults.length}）`
                }
                className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                {extendedResults.map(renderDocItem)}
              </Command.Group>
            )}

            {/* Personal Knowledge Hits (Notes, AI Annotations, Highlights, Memories, Supplement Cards) */}
            {personalHits.length > 0 && (
              <Command.Group
                data-testid="cmdk-personal-knowledge-group"
                heading={
                  isEn
                    ? `Personal Knowledge (${personalHits.length})`
                    : `个人笔记、批注、高亮与记忆（${personalHits.length}）`
                }
                className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                {visiblePersonalHits.map((hit) => {
                  const Icon =
                    hit.kind === 'highlight'
                      ? Highlighter
                      : hit.kind === 'annotation'
                        ? MessageSquareText
                        : hit.kind === 'memory'
                          ? Sparkles
                          : StickyNote;
                  const tagLabel =
                    hit.kind === 'highlight'
                      ? isEn
                        ? 'Highlight'
                        : '高亮'
                      : hit.kind === 'annotation'
                        ? isEn
                          ? 'Annotation'
                          : '批注'
                        : hit.kind === 'memory'
                          ? isEn
                            ? 'AI Memory'
                            : '个人记忆'
                          : hit.kind === 'supplement'
                            ? isEn
                              ? 'Supplement'
                              : '补充卡'
                            : isEn
                              ? 'Note'
                              : '笔记';
                  return (
                    <Command.Item
                      key={hit.id}
                      value={`personal-${hit.id}`}
                      onSelect={() => {
                        setCommandOpen(false);
                        if (hit.kind === 'memory') {
                          openAiTutor({ conceptId: hit.conceptId });
                        } else if (
                          (hit.kind === 'annotation' || hit.kind === 'note') &&
                          hit.conceptId &&
                          activeCourse.concepts[hit.conceptId]
                        ) {
                          openConceptAnnotationsDrawer(hit.conceptId, {
                            annotationId: hit.annotationId,
                          });
                        } else if (hit.conceptId && activeCourse.concepts[hit.conceptId]) {
                          openConceptDrawer(hit.conceptId);
                        } else if (hit.moduleId) {
                          navigate({ view: 'module', moduleId: hit.moduleId });
                        }
                      }}
                      className="flex cursor-pointer items-start gap-2.5 rounded-lg px-3 py-2 text-xs aria-selected:bg-primary-soft/65"
                    >
                      <Icon
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary"
                        strokeWidth={1.75}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-medium text-foreground">
                            {hit.title}
                          </span>
                          <Badge variant="neutral" size="compact" className="shrink-0 text-[10px]">
                            {tagLabel}
                          </Badge>
                        </div>
                        <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                          {hit.snippet}
                        </p>
                      </div>
                    </Command.Item>
                  );
                })}
                {hiddenPersonalCount > 0 && (
                  <div className="px-3 py-1.5">
                    <button
                      type="button"
                      data-testid="cmdk-personal-expand-btn"
                      onClick={() => setPersonalExpanded((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-subtle/75 px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:border-primary/40 hover:text-primary transition-colors cursor-pointer"
                    >
                      {personalExpanded ? (
                        <>
                          <span>{isEn ? 'Show fewer' : '收起其余条目'}</span>
                          <ChevronUp className="h-3 w-3" strokeWidth={1.75} />
                        </>
                      ) : (
                        <>
                          <span>
                            {isEn
                              ? `Show ${hiddenPersonalCount} more`
                              : `展开其余 ${hiddenPersonalCount} 条`}
                          </span>
                          <ChevronDown className="h-3 w-3" strokeWidth={1.75} />
                        </>
                      )}
                    </button>
                  </div>
                )}
              </Command.Group>
            )}

            {/* In filter-only mode (no query), keep Quick Actions cleanly at bottom so filtered hits lead */}
            {!isBlankBrowseState && !query.trim() && quickActionItems.length > 0 && (
              <>
                <Command.Separator className="my-2 h-px bg-border" />
                {renderQuickActionsGroup()}
              </>
            )}
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

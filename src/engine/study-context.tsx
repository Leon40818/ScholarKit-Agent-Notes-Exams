import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CompiledCourse,
  CompiledQuestion,
  LanguageMode,
  MasteryStatus,
  ReadingMode,
} from '@schema/index';
import { parseSvgDimensions } from '@/components/study/DiagramViewport';
import {
  matchesMasteryFilterStatus,
  normalizeMasteryFilter,
  normalizeMasteryStatus,
  type MasteryFilter,
} from '@/lib/mastery';
import {
  deleteCollectionRecord,
  deleteExamDraft,
  loadAllProgress,
  loadCollectionsSync,
  loadExamDraftsSync,
  loadReadingPositionsSync,
  requestDurableBrowserStorage,
  saveExamDraftSyncAndAsync,
  saveReadingPositionSyncAndAsync,
  upsertCollection,
  upsertConceptProgress,
  upsertExamAttempt,
  upsertFsrsCard,
  upsertWrongItem,
  type CollectionAccent,
  type ConceptCollectionRecord,
  type ConceptProgressRecord,
  type ExamAttemptRecord,
  type ExamDraftRecord,
  type ReadingPositionRecord,
  type StoredFsrsCard,
  type WrongItemRecord,
} from './db';
import {
  applyFsrsGrade,
  createInitialFsrsCard,
  deserializeCard,
  serializeCard,
  type ReviewGradeKey,
} from './fsrs';
import { BilingualSearchEngine } from './search';
import { syncToBoundFile } from './sync';

export type AppRoute =
  | { view: 'dashboard' }
  | { view: 'module'; moduleId: string; anchor?: string }
  | {
      view: 'exam';
      examId: string;
      questionId?: string;
      customTitle?: string;
      customQuestions?: CompiledQuestion[];
    }
  | { view: 'flashcards'; conceptIds?: string[]; scopeLabel?: string }
  | { view: 'collections'; collectionId?: string }
  | { view: 'errors' }
  | { view: 'graph' };

export type RightPanelTab = 'context' | 'ai';

export interface AiContextSeed {
  selectedText?: string;
  conceptId?: string;
  examId?: string;
  questionId?: string;
  promptPreset?: string;
  autoSubmit?: boolean;
  sourceLabel?: string;
  nonce?: number;
}

export const DEFAULT_COLLECTION_NAME = '重点收藏';

export function getDefaultCollectionId(courseId: string): string {
  return `${courseId}:default`;
}

export type ThemeMode = 'light' | 'dark';
export type FontPreset = 'sans' | 'serif';
export type CramPriorityFilter = 'all' | 'core' | 'core_important';
export type { MasteryFilter };
export type InspectorDockMode = 'top' | 'left' | 'fullscreen';

export type MediaInspectorItem =
  | {
      id?: string;
      kind: 'image';
      src: string;
      alt?: string;
      title?: string;
      aspectRatio?: number;
    }
  | {
      id?: string;
      kind: 'mermaid';
      svgLight?: string;
      svgDark?: string;
      title?: string;
      aspectRatio?: number;
    };

function resolveSmartInspectorDock(item: MediaInspectorItem): 'top' | 'left' {
  if (typeof window !== 'undefined' && window.innerWidth < 1280) {
    return 'top';
  }
  let ratio = item.aspectRatio;
  if (ratio === undefined && item.kind === 'mermaid') {
    const dims = parseSvgDimensions(item.svgLight || item.svgDark);
    if (dims.height > 0) ratio = dims.width / dims.height;
  }
  if (typeof ratio === 'number' && Number.isFinite(ratio) && ratio < 1.25) {
    return 'left';
  }
  return 'top';
}

interface StudyPrefs {
  theme: ThemeMode;
  fontPreset: FontPreset;
  readingMode: ReadingMode;
  languageMode: LanguageMode;
  clozeEnabled: boolean;
  headerPinned: boolean;
  focusMode: boolean;
  lastModuleByCourse?: Record<string, string>;
}

const PREFS_KEY = 'scholarkit:prefs:v1';
const SESSION_KEY = 'scholarkit:session:v1';
const DRAWER_WIDTH_KEY = 'scholarkit:drawer-width:v1';
export const DRAWER_MIN_WIDTH = 360;
export const DRAWER_MAX_WIDTH = 1080;
export const DRAWER_DEFAULT_WIDTH = 480;
export const DRAWER_DESKTOP_MIN_VP = 1024;

export function getMaxDrawerWidth(viewportWidth: number): number {
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) {
    return DRAWER_MAX_WIDTH;
  }
  return Math.max(
    460,
    Math.min(
      DRAWER_MAX_WIDTH,
      Math.floor(viewportWidth * 0.72),
      viewportWidth - 360,
    ),
  );
}

function clampDrawerWidth(requested: number, maxAllowed: number = DRAWER_MAX_WIDTH): number {
  const safeMax = Math.max(DRAWER_MIN_WIDTH, Math.min(DRAWER_MAX_WIDTH, maxAllowed));
  if (!Number.isFinite(requested)) return Math.min(DRAWER_DEFAULT_WIDTH, safeMax);
  return Math.min(safeMax, Math.max(DRAWER_MIN_WIDTH, Math.round(requested)));
}

function loadInitialDrawerWidth(): number {
  try {
    const raw = localStorage.getItem(DRAWER_WIDTH_KEY);
    if (!raw) return DRAWER_DEFAULT_WIDTH;
    const parsed = Number(raw);
    return clampDrawerWidth(parsed, DRAWER_MAX_WIDTH);
  } catch {
    return DRAWER_DEFAULT_WIDTH;
  }
}

interface PersistedSessionState {
  courseId: string;
  route:
    | { view: 'dashboard' }
    | { view: 'module'; moduleId: string }
    | { view: 'exam'; examId: string }
    | { view: 'flashcards' }
    | { view: 'collections'; collectionId?: string }
    | { view: 'errors' }
    | { view: 'graph' };
  updatedAt: string;
}

function routeToHash(route: AppRoute): string | null {
  switch (route.view) {
    case 'dashboard':
      return '#/dashboard';
    case 'module':
      return `#/module/${encodeURIComponent(route.moduleId)}`;
    case 'exam':
      if (route.customQuestions) return null;
      return `#/exam/${encodeURIComponent(route.examId)}`;
    case 'flashcards':
      return '#/flashcards';
    case 'collections':
      return route.collectionId
        ? `#/collections/${encodeURIComponent(route.collectionId)}`
        : '#/collections';
    case 'errors':
      return '#/errors';
    case 'graph':
      return '#/graph';
  }
}

function parseHashRoute(course: CompiledCourse): AppRoute | null {
  try {
    const hash = window.location.hash || '';
    if (!hash.startsWith('#/')) return null;
    const parts = hash.slice(2).split('/').map((s) => decodeURIComponent(s));
    const view = parts[0];
    if (view === 'dashboard') return { view: 'dashboard' };
    if (view === 'flashcards') return { view: 'flashcards' };
    if (view === 'collections') {
      return parts[1]
        ? { view: 'collections', collectionId: parts[1] }
        : { view: 'collections' };
    }
    if (view === 'errors') return { view: 'errors' };
    if (view === 'graph') return { view: 'graph' };
    if (view === 'module' && parts[1] && course.modules.some((m) => m.meta.id === parts[1])) {
      return { view: 'module', moduleId: parts[1] };
    }
    if (view === 'exam' && parts[1] && course.exams.some((e) => e.id === parts[1])) {
      return { view: 'exam', examId: parts[1] };
    }
    return null;
  } catch {
    return null;
  }
}

function validateRouteForCourse(
  course: CompiledCourse,
  candidate: PersistedSessionState['route'],
): AppRoute | null {
  if (candidate.view === 'module') {
    return course.modules.some((m) => m.meta.id === candidate.moduleId)
      ? { view: 'module', moduleId: candidate.moduleId }
      : null;
  }
  if (candidate.view === 'exam') {
    return course.exams.some((e) => e.id === candidate.examId)
      ? { view: 'exam', examId: candidate.examId }
      : null;
  }
  return candidate;
}

function resolveInitialSession(
  courses: CompiledCourse[],
  fallbackRoute: AppRoute,
  isPortable: boolean,
): { courseId: string; route: AppRoute } {
  const defaultCourse = courses[0];
  // Respect explicit single-module / single-exam portable slices first
  if (isPortable && fallbackRoute.view !== 'dashboard') {
    return { courseId: defaultCourse.meta.id, route: fallbackRoute };
  }

  let savedSession: PersistedSessionState | null = null;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) savedSession = JSON.parse(raw) as PersistedSessionState;
  } catch {
    savedSession = null;
  }

  const matchedCourse =
    (savedSession && courses.find((c) => c.meta.id === savedSession.courseId)) || defaultCourse;

  // Prefer explicit URL hash (supports refresh & bookmarked subdomain views)
  const hashRoute = parseHashRoute(matchedCourse);
  if (hashRoute) {
    return { courseId: matchedCourse.meta.id, route: hashRoute };
  }

  // Otherwise restore last saved route on this device
  if (savedSession?.route) {
    const valid = validateRouteForCourse(matchedCourse, savedSession.route);
    if (valid) {
      return { courseId: matchedCourse.meta.id, route: valid };
    }
  }

  return { courseId: matchedCourse.meta.id, route: fallbackRoute };
}

function loadInitialPrefs(defaultLang: LanguageMode): StudyPrefs {
  const defaults: StudyPrefs = {
    theme: 'light',
    fontPreset: 'sans',
    readingMode: 'study',
    languageMode: defaultLang,
    clozeEnabled: false,
    headerPinned: false,
    focusMode: false,
    lastModuleByCourse: {},
  };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<StudyPrefs>;
    // Backward compatibility: if old saved state had readingMode === 'cloze', convert cleanly
    const migratedCloze =
      typeof parsed.clozeEnabled === 'boolean'
        ? parsed.clozeEnabled
        : parsed.readingMode === 'cloze';
    const migratedMode: ReadingMode =
      parsed.readingMode === 'cram' ? 'cram' : 'study';
    return {
      ...defaults,
      ...parsed,
      readingMode: migratedMode,
      clozeEnabled: migratedCloze,
    };
  } catch {
    return defaults;
  }
}

function buildSeedFsrsCards(course: CompiledCourse): StoredFsrsCard[] {
  const now = new Date();
  const cards: StoredFsrsCard[] = [];

  for (const [cid, rec] of Object.entries(course.concepts)) {
    const c = rec.concept;
    const initCard = createInitialFsrsCard(now);
    const id = `${course.meta.id}:concept:${cid}`;
    cards.push({
      id,
      courseId: course.meta.id,
      cardType: 'concept',
      refId: cid,
      conceptId: cid,
      moduleId: c.moduleId,
      moduleIds: [c.moduleId],
      title: `${c.titleEn} · ${c.titleZh}`,
      frontHtml: `<p><strong>请回忆核心定义、必要条件与机制：</strong></p><p class="text-lg font-semibold">${c.titleEn}</p><p class="text-sm text-muted-foreground">${c.titleZh}${c.reason ? ` — ${c.reason}` : ''}</p>`,
      backHtml: `${c.enHtml}<hr class="my-3 border-border" />${c.zhHtml}`,
      dueAt: initCard.due.getTime(),
      reps: 0,
      lapses: 0,
      cardJson: serializeCard(initCard),
      updatedAt: now.toISOString(),
    });

    // Also seed concise English cloze cards (max 2 per concept to keep queue focused)
    const enClozes = c.clozeItems.filter((item) => item.lang === 'en').slice(0, 2);
    for (const item of enClozes) {
      const clozeCard = createInitialFsrsCard(now);
      cards.push({
        id: `${course.meta.id}:cloze:${item.id}`,
        courseId: course.meta.id,
        cardType: 'cloze',
        refId: item.id,
        conceptId: cid,
        moduleId: c.moduleId,
        moduleIds: [c.moduleId],
        title: `${c.titleEn} · 挖空回忆`,
        frontHtml: `<p class="text-xs uppercase tracking-wide text-muted-foreground">${c.titleEn} (${c.titleZh})</p><p class="mt-2 text-base">${item.contextSnippet}</p>${item.hint ? `<p class="mt-2 text-xs text-primary">提示：${item.hint}</p>` : ''}`,
        backHtml: `<p class="text-base font-semibold text-sem-ok">${item.answer}</p><div class="mt-3 text-sm">${c.enHtml}</div>`,
        dueAt: clozeCard.due.getTime(),
        reps: 0,
        lapses: 0,
        cardJson: serializeCard(clozeCard),
        updatedAt: now.toISOString(),
      });
    }
  }

  return cards;
}

interface StudyContextValue {
  isPortable: boolean;
  courses: CompiledCourse[];
  activeCourse: CompiledCourse;
  selectCourse: (courseId: string) => void;
  route: AppRoute;
  navigate: (next: AppRoute) => void;

  theme: ThemeMode;
  toggleTheme: () => void;
  fontPreset: FontPreset;
  setFontPreset: (preset: FontPreset) => void;
  readingMode: ReadingMode;
  setReadingMode: (mode: ReadingMode) => void;
  languageMode: LanguageMode;
  setLanguageMode: (mode: LanguageMode) => void;
  clozeEnabled: boolean;
  setClozeEnabled: (enabled: boolean) => void;
  toggleClozeEnabled: () => void;
  clozeRevealSignal: number;
  clozeHideSignal: number;
  triggerRevealAllCloze: () => void;
  triggerHideAllCloze: () => void;
  headerPinned: boolean;
  toggleHeaderPinned: () => void;
  focusMode: boolean;
  toggleFocusMode: () => void;

  cramPriorityFilter: CramPriorityFilter;
  setCramPriorityFilter: (filter: CramPriorityFilter) => void;
  masteryFilter: MasteryFilter;
  setMasteryFilter: (filter: MasteryFilter) => void;
  matchesMasteryFilter: (conceptId: string, filter?: MasteryFilter) => boolean;
  lastVisitedModuleId: string | null;

  conceptProgress: Record<string, ConceptProgressRecord>;
  getConceptStatus: (conceptId: string) => MasteryStatus;
  getConceptNote: (conceptId: string) => string;
  setConceptMastery: (conceptId: string, status: MasteryStatus) => Promise<void>;
  setConceptNote: (conceptId: string, note: string) => Promise<void>;

  isConceptFlagged: (conceptId: string) => boolean;
  toggleConceptFlag: (conceptId: string) => Promise<void>;
  flaggedConceptIds: string[];

  collections: ConceptCollectionRecord[];
  collectedConceptIds: string[];
  getConceptCollectionIds: (conceptId: string) => string[];
  isConceptCollected: (conceptId: string) => boolean;
  toggleConceptInDefaultCollection: (conceptId: string) => Promise<void>;
  toggleConceptInCollection: (conceptId: string, collectionId: string) => Promise<void>;
  createCollection: (name: string, accent?: CollectionAccent) => Promise<ConceptCollectionRecord>;
  renameCollection: (
    collectionId: string,
    name: string,
    accent?: CollectionAccent,
  ) => Promise<void>;
  deleteCollection: (collectionId: string) => Promise<void>;

  fsrsCards: StoredFsrsCard[];
  dueFsrsCards: StoredFsrsCard[];
  rateFsrsCard: (cardId: string, grade: ReviewGradeKey) => Promise<void>;

  examAttempts: ExamAttemptRecord[];
  saveExamAttempt: (attempt: ExamAttemptRecord) => Promise<void>;

  examDrafts: Record<string, ExamDraftRecord>;
  getExamDraft: (examId: string) => ExamDraftRecord | null;
  saveExamDraftState: (draft: ExamDraftRecord) => void;
  clearExamDraftState: (examId: string) => Promise<void>;

  readingPositions: Record<string, ReadingPositionRecord>;
  getModuleReadingPosition: (moduleId: string) => ReadingPositionRecord | null;
  saveModuleReadingPosition: (
    moduleId: string,
    pos: { scrollY: number; scrollPct: number; anchorId?: string; anchorTitle?: string },
  ) => void;
  durableStorageGranted: boolean | null;

  wrongItems: WrongItemRecord[];
  recordQuestionOutcome: (
    examId: string,
    question: CompiledQuestion,
    isWrong: boolean,
    isLowConfidence: boolean,
  ) => Promise<void>;
  toggleWrongResolved: (wrongId: string, resolved: boolean) => Promise<void>;

  drawerConceptId: string | null;
  drawerOpen: boolean;
  drawerHistory: string[];
  drawerWidth: number;
  effectiveDrawerWidth: number;
  maxDrawerWidth: number;
  setDrawerWidth: (w: number) => void;
  openConceptDrawer: (conceptId: string, options?: { fromDrawer?: boolean }) => void;
  goBackConceptDrawer: () => void;
  closeConceptDrawer: () => void;

  rightPanelTab: RightPanelTab;
  setRightPanelTab: (tab: RightPanelTab) => void;
  aiPanelOpen: boolean;
  aiContextSeed: AiContextSeed | null;
  openAiTutor: (seed?: AiContextSeed) => void;
  clearAiContextSeed: () => void;
  closeRightPanel: () => void;

  inspectedMedia: MediaInspectorItem | null;
  inspectorDock: InspectorDockMode;
  lastDockedMode: 'top' | 'left';
  inspectorSessionId: number;
  inspectorZoomRef: React.MutableRefObject<number | null>;
  preSplitScrollYRef: React.MutableRefObject<number>;
  preserveScrollOnCloseRef: React.MutableRefObject<boolean>;
  openMediaInspector: (item: MediaInspectorItem) => void;
  closeMediaInspector: (options?: { preserveScroll?: boolean }) => void;
  setInspectorDock: (mode: InspectorDockMode) => void;
  returnToDockedInspector: () => void;

  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  searchEngine: BilingualSearchEngine;
  reloadStorage: () => Promise<void>;
  toastMessage: string | null;
  showToast: (msg: string) => void;
}

const StudyContext = createContext<StudyContextValue | null>(null);

export function StudyProvider({
  courses,
  initialRoute,
  isPortable = false,
  children,
}: {
  courses: CompiledCourse[];
  initialRoute: AppRoute;
  isPortable?: boolean;
  children: React.ReactNode;
}) {
  const initialSession = useMemo(
    () => resolveInitialSession(courses, initialRoute, isPortable),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [activeCourseId, setActiveCourseId] = useState(initialSession.courseId);
  const activeCourse = useMemo(
    () => courses.find((c) => c.meta.id === activeCourseId) ?? courses[0],
    [courses, activeCourseId],
  );

  const [route, setRoute] = useState<AppRoute>(initialSession.route);
  const [prefs, setPrefs] = useState<StudyPrefs>(() =>
    loadInitialPrefs(activeCourse.meta.defaultLanguageMode),
  );
  const [cramPriorityFilter, setCramPriorityFilter] = useState<CramPriorityFilter>('all');
  const [masteryFilter, setMasteryFilterState] = useState<MasteryFilter>('all');
  const setMasteryFilter = useCallback((next: MasteryFilter) => {
    setMasteryFilterState(normalizeMasteryFilter(next));
  }, []);
  const [clozeRevealSignal, setClozeRevealSignal] = useState(0);
  const [clozeHideSignal, setClozeHideSignal] = useState(0);

  const [conceptProgressMap, setConceptProgressMap] = useState<
    Record<string, ConceptProgressRecord>
  >({});
  const conceptProgressRef = useRef<Record<string, ConceptProgressRecord>>({});
  const [allFsrsCards, setAllFsrsCards] = useState<StoredFsrsCard[]>([]);
  const [allExamAttempts, setAllExamAttempts] = useState<ExamAttemptRecord[]>([]);
  const [allWrongItems, setAllWrongItems] = useState<WrongItemRecord[]>([]);
  const [allExamDrafts, setAllExamDrafts] = useState<Record<string, ExamDraftRecord>>(() =>
    loadExamDraftsSync(),
  );
  const [allReadingPositions, setAllReadingPositions] = useState<
    Record<string, ReadingPositionRecord>
  >(() => loadReadingPositionsSync());
  const [allCollections, setAllCollections] = useState<ConceptCollectionRecord[]>(() =>
    Object.values(loadCollectionsSync()),
  );
  const collectionsRef = useRef<ConceptCollectionRecord[]>(allCollections);
  const [durableStorageGranted, setDurableStorageGranted] = useState<boolean | null>(null);

  const [drawerConceptId, setDrawerConceptId] = useState<string | null>(null);
  const [drawerHistory, setDrawerHistory] = useState<string[]>([]);
  const [rightPanelTab, setRightPanelTabState] = useState<RightPanelTab>('context');
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [aiContextSeed, setAiContextSeed] = useState<AiContextSeed | null>(null);
  const [drawerWidth, setDrawerWidthState] = useState<number>(() => loadInitialDrawerWidth());
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440,
  );
  const [inspectedMedia, setInspectedMedia] = useState<MediaInspectorItem | null>(null);
  const [inspectorDock, setInspectorDockState] = useState<InspectorDockMode>('top');
  const [lastDockedMode, setLastDockedMode] = useState<'top' | 'left'>('top');
  const [inspectorSessionId, setInspectorSessionId] = useState(0);
  const userToggledDockRef = useRef(false);
  const lastDockedModeRef = useRef<'top' | 'left'>('top');
  const isDockedActiveRef = useRef(false);
  const inspectorZoomRef = useRef<number | null>(null);
  const preSplitScrollYRef = useRef(0);
  const preserveScrollOnCloseRef = useRef(true);
  const [commandOpen, setCommandOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const drawerOpen = Boolean(
    aiPanelOpen || (drawerConceptId && activeCourse.concepts[drawerConceptId]),
  );
  const maxDrawerWidth = getMaxDrawerWidth(viewportWidth);
  const effectiveDrawerWidth = clampDrawerWidth(drawerWidth, maxDrawerWidth);
  const isDesktopViewport = viewportWidth >= DRAWER_DESKTOP_MIN_VP;

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const offsetPx = drawerOpen && isDesktopViewport ? effectiveDrawerWidth : 0;
    document.documentElement.style.setProperty('--sk-drawer-offset', `${offsetPx}px`);
    document.documentElement.setAttribute('data-drawer-open', drawerOpen ? 'true' : 'false');
  }, [drawerOpen, isDesktopViewport, effectiveDrawerWidth]);

  useEffect(() => {
    return () => {
      document.documentElement.style.setProperty('--sk-drawer-offset', '0px');
      document.documentElement.removeAttribute('data-drawer-open');
      document.documentElement.removeAttribute('data-drawer-resizing');
    };
  }, []);

  const setDrawerWidth = useCallback(
    (w: number) => {
      const clamped = clampDrawerWidth(w, getMaxDrawerWidth(window.innerWidth));
      setDrawerWidthState(clamped);
      try {
        localStorage.setItem(DRAWER_WIDTH_KEY, String(clamped));
      } catch {
        // ignore quota errors
      }
    },
    [],
  );

  const setRightPanelTab = useCallback((tab: RightPanelTab) => {
    setRightPanelTabState(tab);
    if (tab === 'ai') {
      setAiPanelOpen(true);
    }
  }, []);

  const openConceptDrawer = useCallback(
    (conceptId: string, options?: { fromDrawer?: boolean }) => {
      if (!activeCourse.concepts[conceptId]) return;
      setRightPanelTabState('context');
      setDrawerConceptId((prev) => {
        if (options?.fromDrawer && prev && prev !== conceptId) {
          setDrawerHistory((hist) => [...hist, prev]);
        } else if (!options?.fromDrawer) {
          setDrawerHistory([]);
        }
        return conceptId;
      });
    },
    [activeCourse.concepts],
  );

  const goBackConceptDrawer = useCallback(() => {
    setDrawerHistory((hist) => {
      if (hist.length === 0) return hist;
      const prevId = hist[hist.length - 1];
      setDrawerConceptId(prevId);
      return hist.slice(0, -1);
    });
  }, []);

  const closeRightPanel = useCallback(() => {
    setDrawerConceptId(null);
    setDrawerHistory([]);
    setAiPanelOpen(false);
    setRightPanelTabState('context');
  }, []);

  const closeConceptDrawer = useCallback(() => {
    closeRightPanel();
  }, [closeRightPanel]);

  const openAiTutor = useCallback((seed?: AiContextSeed) => {
    setRightPanelTabState('ai');
    setAiPanelOpen(true);
    if (seed !== undefined) {
      setAiContextSeed({ ...seed, nonce: Date.now() + Math.random() });
    }
  }, []);

  const clearAiContextSeed = useCallback(() => {
    setAiContextSeed(null);
  }, []);

  isDockedActiveRef.current = Boolean(inspectedMedia && inspectorDock !== 'fullscreen');

  const openMediaInspector = useCallback((item: MediaInspectorItem) => {
    if (!isDockedActiveRef.current && typeof window !== 'undefined') {
      preSplitScrollYRef.current = window.scrollY;
    }
    inspectorZoomRef.current = null;
    setInspectorSessionId((n) => n + 1);
    const targetDock: 'top' | 'left' = userToggledDockRef.current
      ? lastDockedModeRef.current
      : resolveSmartInspectorDock(item);
    lastDockedModeRef.current = targetDock;
    setLastDockedMode(targetDock);
    setInspectorDockState(targetDock);
    setInspectedMedia(item);
  }, []);

  const closeMediaInspector = useCallback((options?: { preserveScroll?: boolean }) => {
    preserveScrollOnCloseRef.current = options?.preserveScroll ?? true;
    inspectorZoomRef.current = null;
    setInspectedMedia(null);
  }, []);

  const setInspectorDock = useCallback((mode: InspectorDockMode) => {
    if (mode === 'top' || mode === 'left') {
      userToggledDockRef.current = true;
      lastDockedModeRef.current = mode;
      setLastDockedMode(mode);
      if (!isDockedActiveRef.current && typeof window !== 'undefined') {
        preSplitScrollYRef.current = window.scrollY;
      }
    }
    setInspectorDockState(mode);
  }, []);

  const returnToDockedInspector = useCallback(() => {
    if (!isDockedActiveRef.current && typeof window !== 'undefined') {
      preSplitScrollYRef.current = window.scrollY;
    }
    setInspectorDockState(lastDockedModeRef.current);
  }, []);

  // Layered global Esc handling: modal dialogs first -> ContextDrawer -> docked MediaInspector
  useEffect(() => {
    const hasDockedInspector = Boolean(inspectedMedia && inspectorDock !== 'fullscreen');
    if (!drawerOpen && !hasDockedInspector) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== 'Escape') return;
      if (
        commandOpen ||
        (inspectedMedia && inspectorDock === 'fullscreen') ||
        document.querySelector(
          '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]',
        )
      ) {
        return;
      }
      if (drawerOpen) {
        e.preventDefault();
        closeConceptDrawer();
        return;
      }
      if (hasDockedInspector) {
        e.preventDefault();
        closeMediaInspector({ preserveScroll: true });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    drawerOpen,
    inspectedMedia,
    inspectorDock,
    commandOpen,
    closeConceptDrawer,
    closeMediaInspector,
  ]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const t = setTimeout(() => setToastMessage(null), 2600);
    return () => clearTimeout(t);
  }, [toastMessage]);

  // Apply theme & font preset to documentElement
  useEffect(() => {
    const html = document.documentElement;
    html.classList.toggle('dark', prefs.theme === 'dark');
    html.setAttribute('data-font', prefs.fontPreset);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
  }, [prefs]);

  // Global Cmd/Ctrl + K (search), '/' (quick search), and Alt+C (toggle all cloze)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const hasModalDialog = Boolean(
        document.querySelector('[role="dialog"], [role="alertdialog"]'),
      );
      const inDrawer = Boolean(target?.closest('[data-testid="context-drawer"]'));

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
        return;
      }
      if (!isTyping && !hasModalDialog && !inDrawer && e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setCommandOpen(true);
        return;
      }
      if (!isTyping && !hasModalDialog && e.altKey && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        setPrefs((p) => {
          const next = !p.clozeEnabled;
          showToast(next ? '已开启全页卡片挖空模式 (Alt+C)' : '已关闭全页挖空模式');
          return { ...p, clozeEnabled: next };
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showToast]);

  // Load persisted progress & merge with seeded FSRS cards
  const reloadStorage = useCallback(async () => {
    const snap = await loadAllProgress();
    const map: Record<string, ConceptProgressRecord> = {};
    for (const rec of snap.conceptProgress) {
      map[rec.key] = { ...rec, status: normalizeMasteryStatus(rec.status) };
    }
    conceptProgressRef.current = map;
    setConceptProgressMap(map);

    const existingCardMap = new Map<string, StoredFsrsCard>();
    for (const card of snap.fsrsCards) {
      existingCardMap.set(card.id, card);
    }
    for (const course of courses) {
      for (const seeded of buildSeedFsrsCards(course)) {
        if (!existingCardMap.has(seeded.id)) {
          existingCardMap.set(seeded.id, seeded);
        }
      }
    }
    setAllFsrsCards(Array.from(existingCardMap.values()));
    setAllExamAttempts(snap.examAttempts);
    setAllWrongItems(snap.wrongItems);

    if (snap.examDrafts) {
      const nextDrafts: Record<string, ExamDraftRecord> = {};
      for (const d of snap.examDrafts) nextDrafts[d.id] = d;
      setAllExamDrafts(nextDrafts);
    }
    if (snap.readingPositions) {
      const nextPos: Record<string, ReadingPositionRecord> = {};
      for (const p of snap.readingPositions) nextPos[p.key] = p;
      setAllReadingPositions(nextPos);
    }
    if (snap.collections) {
      collectionsRef.current = snap.collections;
      setAllCollections(snap.collections);
    }
  }, [courses]);

  useEffect(() => {
    void reloadStorage();
    void requestDurableBrowserStorage().then((granted) => {
      setDurableStorageGranted(granted);
    });
  }, [reloadStorage]);

  // Persist current route + sync lightweight URL hash (zero server-side config needed on Cloudflare)
  useEffect(() => {
    const hash = routeToHash(route);
    if (hash) {
      try {
        if (window.location.hash !== hash) {
          window.history.replaceState(null, '', hash);
        }
      } catch {
        // ignore restricted history API
      }
    }

    if (route.view === 'exam' && route.customQuestions) return;
    const storableRoute: PersistedSessionState['route'] =
      route.view === 'module'
        ? { view: 'module', moduleId: route.moduleId }
        : route.view === 'exam'
          ? { view: 'exam', examId: route.examId }
          : route.view === 'collections'
            ? route.collectionId
              ? { view: 'collections', collectionId: route.collectionId }
              : { view: 'collections' }
            : route.view === 'flashcards'
              ? { view: 'flashcards' }
              : { view: route.view };
    try {
      const payload: PersistedSessionState = {
        courseId: activeCourse.meta.id,
        route: storableRoute,
        updatedAt: new Date().toISOString(),
      };
      localStorage.setItem(SESSION_KEY, JSON.stringify(payload));
    } catch {
      // ignore quota errors
    }
  }, [route, activeCourse.meta.id]);

  const navigate = useCallback(
    (next: AppRoute) => {
      closeMediaInspector({ preserveScroll: false });
      setRoute(next);
      if (next.view === 'module') {
        setPrefs((p) => ({
          ...p,
          lastModuleByCourse: {
            ...(p.lastModuleByCourse ?? {}),
            [activeCourse.meta.id]: next.moduleId,
          },
        }));
      }
      if (next.view === 'module' && next.anchor) {
        requestAnimationFrame(() => {
          setTimeout(() => {
            const el =
              document.getElementById(next.anchor!) ||
              document.getElementById(`concept-${next.anchor!}`);
            el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 60);
        });
      } else if (next.view !== 'module') {
        // Defer scroll-to-top to next animation frame so unmounting ModuleView reads its true scrollY first
        requestAnimationFrame(() => {
          window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
        });
      }
    },
    [activeCourse.meta.id],
  );

  const courseConceptProgress = useMemo(() => {
    const out: Record<string, ConceptProgressRecord> = {};
    const prefix = `${activeCourse.meta.id}:`;
    for (const [k, v] of Object.entries(conceptProgressMap)) {
      if (k.startsWith(prefix)) {
        out[v.conceptId] = v;
      }
    }
    return out;
  }, [conceptProgressMap, activeCourse.meta.id]);

  const orderedCourseConceptIds = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const mod of activeCourse.modules) {
      for (const cid of mod.conceptIds) {
        if (!seen.has(cid) && activeCourse.concepts[cid]) {
          seen.add(cid);
          out.push(cid);
        }
      }
    }
    for (const cid of Object.keys(activeCourse.concepts)) {
      if (!seen.has(cid)) {
        seen.add(cid);
        out.push(cid);
      }
    }
    return out;
  }, [activeCourse.modules, activeCourse.concepts]);

  const getConceptStatus = useCallback(
    (conceptId: string): MasteryStatus =>
      normalizeMasteryStatus(courseConceptProgress[conceptId]?.status),
    [courseConceptProgress],
  );

  const isConceptFlagged = useCallback(
    (conceptId: string): boolean => Boolean(courseConceptProgress[conceptId]?.flagged),
    [courseConceptProgress],
  );

  const flaggedConceptIds = useMemo(
    () => orderedCourseConceptIds.filter((cid) => Boolean(courseConceptProgress[cid]?.flagged)),
    [orderedCourseConceptIds, courseConceptProgress],
  );

  const collections = useMemo<ConceptCollectionRecord[]>(() => {
    const courseId = activeCourse.meta.id;
    const defaultId = getDefaultCollectionId(courseId);
    const mine = allCollections
      .filter((c) => c.courseId === courseId)
      .map((c) => ({
        ...c,
        isDefault: Boolean(c.isDefault || c.id === defaultId),
        conceptIds: c.conceptIds.filter((cid) => Boolean(activeCourse.concepts[cid])),
      }));
    const hasDefault = mine.some((c) => c.id === defaultId || c.isDefault);
    if (!hasDefault) {
      mine.unshift({
        id: defaultId,
        courseId,
        name: DEFAULT_COLLECTION_NAME,
        accent: 'primary',
        conceptIds: [],
        isDefault: true,
        createdAt: '1970-01-01T00:00:00.000Z',
        updatedAt: '1970-01-01T00:00:00.000Z',
      });
    }
    return mine.sort((a, b) => {
      if (a.isDefault && !b.isDefault) return -1;
      if (!a.isDefault && b.isDefault) return 1;
      return a.createdAt.localeCompare(b.createdAt);
    });
  }, [allCollections, activeCourse.meta.id, activeCourse.concepts]);

  const conceptCollectionMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const col of collections) {
      for (const cid of col.conceptIds) {
        const list = map.get(cid);
        if (list) list.push(col.id);
        else map.set(cid, [col.id]);
      }
    }
    return map;
  }, [collections]);

  const getConceptCollectionIds = useCallback(
    (conceptId: string): string[] => conceptCollectionMap.get(conceptId) ?? [],
    [conceptCollectionMap],
  );

  const isConceptCollected = useCallback(
    (conceptId: string): boolean => (conceptCollectionMap.get(conceptId)?.length ?? 0) > 0,
    [conceptCollectionMap],
  );

  const collectedConceptIds = useMemo(
    () => orderedCourseConceptIds.filter((cid) => conceptCollectionMap.has(cid)),
    [orderedCourseConceptIds, conceptCollectionMap],
  );

  const matchesMasteryFilter = useCallback(
    (conceptId: string, filter: MasteryFilter = masteryFilter): boolean => {
      const normalized = normalizeMasteryFilter(filter);
      if (normalized === 'flagged') return isConceptFlagged(conceptId);
      if (normalized === 'collected') return isConceptCollected(conceptId);
      return matchesMasteryFilterStatus(getConceptStatus(conceptId), normalized);
    },
    [getConceptStatus, isConceptFlagged, isConceptCollected, masteryFilter],
  );

  const lastVisitedModuleId = useMemo(() => {
    const saved = prefs.lastModuleByCourse?.[activeCourse.meta.id];
    if (saved && activeCourse.modules.some((m) => m.meta.id === saved)) {
      return saved;
    }
    return null;
  }, [prefs.lastModuleByCourse, activeCourse.meta.id, activeCourse.modules]);

  const getConceptNote = useCallback(
    (conceptId: string): string => courseConceptProgress[conceptId]?.note ?? '',
    [courseConceptProgress],
  );

  const setConceptMastery = useCallback(
    async (conceptId: string, rawStatus: MasteryStatus) => {
      const status = normalizeMasteryStatus(rawStatus);
      const key = `${activeCourse.meta.id}:${conceptId}`;
      const existing = conceptProgressRef.current[key];
      const rec: ConceptProgressRecord = {
        key,
        courseId: activeCourse.meta.id,
        conceptId,
        status,
        note: existing?.note ?? '',
        flagged: Boolean(existing?.flagged),
        updatedAt: new Date().toISOString(),
      };
      conceptProgressRef.current = { ...conceptProgressRef.current, [key]: rec };
      setConceptProgressMap((prev) => {
        const prevRec = prev[key];
        const merged: ConceptProgressRecord = {
          ...rec,
          note: prevRec?.note ?? rec.note,
          flagged: prevRec?.flagged ?? rec.flagged,
        };
        conceptProgressRef.current = { ...conceptProgressRef.current, [key]: merged };
        return { ...prev, [key]: merged };
      });
      await upsertConceptProgress(conceptProgressRef.current[key]);
      await syncToBoundFile();
    },
    [activeCourse.meta.id],
  );

  const setConceptNote = useCallback(
    async (conceptId: string, note: string) => {
      const key = `${activeCourse.meta.id}:${conceptId}`;
      const existing = conceptProgressRef.current[key];
      const rec: ConceptProgressRecord = {
        key,
        courseId: activeCourse.meta.id,
        conceptId,
        status: normalizeMasteryStatus(existing?.status),
        note,
        flagged: Boolean(existing?.flagged),
        updatedAt: new Date().toISOString(),
      };
      conceptProgressRef.current = { ...conceptProgressRef.current, [key]: rec };
      setConceptProgressMap((prev) => {
        const prevRec = prev[key];
        const merged: ConceptProgressRecord = {
          ...rec,
          status: prevRec ? normalizeMasteryStatus(prevRec.status) : rec.status,
          flagged: prevRec?.flagged ?? rec.flagged,
        };
        conceptProgressRef.current = { ...conceptProgressRef.current, [key]: merged };
        return { ...prev, [key]: merged };
      });
      await upsertConceptProgress(conceptProgressRef.current[key]);
      await syncToBoundFile();
    },
    [activeCourse.meta.id],
  );

  const toggleConceptFlag = useCallback(
    async (conceptId: string) => {
      const key = `${activeCourse.meta.id}:${conceptId}`;
      const existing = conceptProgressRef.current[key];
      const nextFlagged = !Boolean(existing?.flagged);
      const rec: ConceptProgressRecord = {
        key,
        courseId: activeCourse.meta.id,
        conceptId,
        status: normalizeMasteryStatus(existing?.status),
        note: existing?.note ?? '',
        flagged: nextFlagged,
        updatedAt: new Date().toISOString(),
      };
      conceptProgressRef.current = { ...conceptProgressRef.current, [key]: rec };
      setConceptProgressMap((prev) => {
        const prevRec = prev[key];
        const merged: ConceptProgressRecord = {
          ...rec,
          status: prevRec ? normalizeMasteryStatus(prevRec.status) : rec.status,
          note: prevRec?.note ?? rec.note,
          flagged: nextFlagged,
        };
        conceptProgressRef.current = { ...conceptProgressRef.current, [key]: merged };
        return { ...prev, [key]: merged };
      });
      showToast(nextFlagged ? '已标旗，可在大纲与收藏夹快速定位' : '已取消标旗');
      await upsertConceptProgress(conceptProgressRef.current[key]);
      await syncToBoundFile();
    },
    [activeCourse.meta.id, showToast],
  );

  const toggleConceptInCollection = useCallback(
    async (conceptId: string, collectionId: string) => {
      const courseId = activeCourse.meta.id;
      const defaultId = getDefaultCollectionId(courseId);
      const nowIso = new Date().toISOString();
      const currentList = collectionsRef.current;
      let target = currentList.find((c) => c.id === collectionId);

      if (!target && collectionId === defaultId) {
        target = {
          id: defaultId,
          courseId,
          name: DEFAULT_COLLECTION_NAME,
          accent: 'primary',
          conceptIds: [],
          isDefault: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      }
      if (!target) return;

      const exists = target.conceptIds.includes(conceptId);
      const nextConceptIds = exists
        ? target.conceptIds.filter((id) => id !== conceptId)
        : [...target.conceptIds, conceptId];

      const updated: ConceptCollectionRecord = {
        ...target,
        conceptIds: nextConceptIds,
        updatedAt: nowIso,
      };

      const nextList = currentList.some((c) => c.id === updated.id)
        ? currentList.map((c) => (c.id === updated.id ? updated : c))
        : [...currentList, updated];

      collectionsRef.current = nextList;
      setAllCollections(nextList);
      showToast(exists ? `已移出「${updated.name}」` : `已收藏至「${updated.name}」`);
      await upsertCollection(updated);
      await syncToBoundFile();
    },
    [activeCourse.meta.id, showToast],
  );

  const toggleConceptInDefaultCollection = useCallback(
    async (conceptId: string) => {
      await toggleConceptInCollection(conceptId, getDefaultCollectionId(activeCourse.meta.id));
    },
    [activeCourse.meta.id, toggleConceptInCollection],
  );

  const createCollection = useCallback(
    async (
      name: string,
      accent: CollectionAccent = 'primary',
    ): Promise<ConceptCollectionRecord> => {
      const courseId = activeCourse.meta.id;
      const trimmed = name.trim() || '未命名收藏夹';
      const nowIso = new Date().toISOString();
      const slug = trimmed
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 24);
      const uniqueSuffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const id = `${courseId}:${slug || 'group'}-${uniqueSuffix}`;
      const record: ConceptCollectionRecord = {
        id,
        courseId,
        name: trimmed,
        accent,
        conceptIds: [],
        isDefault: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const nextList = [...collectionsRef.current, record];
      collectionsRef.current = nextList;
      setAllCollections(nextList);
      showToast(`已新建收藏夹「${trimmed}」`);
      await upsertCollection(record);
      await syncToBoundFile();
      return record;
    },
    [activeCourse.meta.id, showToast],
  );

  const renameCollection = useCallback(
    async (collectionId: string, name: string, accent?: CollectionAccent) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const courseId = activeCourse.meta.id;
      const defaultId = getDefaultCollectionId(courseId);
      const nowIso = new Date().toISOString();
      const currentList = collectionsRef.current;
      let target = currentList.find((c) => c.id === collectionId);

      if (!target && collectionId === defaultId) {
        target = {
          id: defaultId,
          courseId,
          name: DEFAULT_COLLECTION_NAME,
          accent: 'primary',
          conceptIds: [],
          isDefault: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      }
      if (!target) return;

      const updated: ConceptCollectionRecord = {
        ...target,
        name: trimmed,
        accent: accent ?? target.accent ?? 'primary',
        updatedAt: nowIso,
      };

      const nextList = currentList.some((c) => c.id === updated.id)
        ? currentList.map((c) => (c.id === updated.id ? updated : c))
        : [...currentList, updated];

      collectionsRef.current = nextList;
      setAllCollections(nextList);
      showToast(`已更新收藏夹「${trimmed}」`);
      await upsertCollection(updated);
      await syncToBoundFile();
    },
    [activeCourse.meta.id, showToast],
  );

  const deleteCollection = useCallback(
    async (collectionId: string) => {
      const defaultId = getDefaultCollectionId(activeCourse.meta.id);
      const target = collectionsRef.current.find((c) => c.id === collectionId);
      if (!target || target.isDefault || target.id === defaultId) {
        showToast('默认收藏夹受保护，不可删除');
        return;
      }
      const nextList = collectionsRef.current.filter((c) => c.id !== collectionId);
      collectionsRef.current = nextList;
      setAllCollections(nextList);
      showToast(`已删除收藏夹「${target.name}」`);
      await deleteCollectionRecord(collectionId);
      await syncToBoundFile();
    },
    [activeCourse.meta.id, showToast],
  );

  const courseFsrsCards = useMemo(
    () => allFsrsCards.filter((c) => c.courseId === activeCourse.meta.id),
    [allFsrsCards, activeCourse.meta.id],
  );

  const dueFsrsCards = useMemo(() => {
    const now = Date.now();
    return courseFsrsCards
      .filter((c) => c.dueAt <= now)
      .sort((a, b) => a.dueAt - b.dueAt);
  }, [courseFsrsCards]);

  const rateFsrsCard = useCallback(async (cardId: string, grade: ReviewGradeKey) => {
    const target = allFsrsCards.find((c) => c.id === cardId);
    if (!target) return;
    const now = new Date();
    const nextCard = applyFsrsGrade(deserializeCard(target.cardJson), grade, now);
    const updated: StoredFsrsCard = {
      ...target,
      dueAt: nextCard.due.getTime(),
      reps: nextCard.reps,
      lapses: nextCard.lapses,
      cardJson: serializeCard(nextCard),
      updatedAt: now.toISOString(),
    };
    setAllFsrsCards((prev) => prev.map((c) => (c.id === cardId ? updated : c)));
    await upsertFsrsCard(updated);
    await syncToBoundFile();
  }, [allFsrsCards]);

  const saveExamAttempt = useCallback(async (attempt: ExamAttemptRecord) => {
    setAllExamAttempts((prev) => {
      const idx = prev.findIndex((a) => a.id === attempt.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = attempt;
        return copy;
      }
      return [attempt, ...prev];
    });
    await upsertExamAttempt(attempt);
    await syncToBoundFile();
  }, []);

  const recordQuestionOutcome = useCallback(
    async (
      examId: string,
      question: CompiledQuestion,
      isWrong: boolean,
      isLowConfidence: boolean,
    ) => {
      if (!isWrong && !isLowConfidence) return;
      const id = `${activeCourse.meta.id}:${examId}:${question.id}`;
      const existing = allWrongItems.find((w) => w.id === id);
      const nowIso = new Date().toISOString();
      const updated: WrongItemRecord = {
        id,
        courseId: activeCourse.meta.id,
        examId,
        questionId: question.id,
        conceptIds: question.conceptIds,
        wrongCount: (existing?.wrongCount ?? 0) + (isWrong ? 1 : 0),
        lowConfidenceCount: (existing?.lowConfidenceCount ?? 0) + (isLowConfidence ? 1 : 0),
        lastTriggeredAt: nowIso,
        resolved: false,
      };
      setAllWrongItems((prev) => {
        const idx = prev.findIndex((w) => w.id === id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = updated;
          return copy;
        }
        return [updated, ...prev];
      });
      await upsertWrongItem(updated);

      // Also enroll this question into the FSRS queue so it comes back via spaced repetition!
      const fsrsId = `${activeCourse.meta.id}:question:${examId}:${question.id}`;
      const hasCard = allFsrsCards.some((c) => c.id === fsrsId);
      if (!hasCard) {
        const now = new Date();
        const card = createInitialFsrsCard(now);
        const answerSummary = question.referenceAnswerEnHtml
          ? `${question.referenceAnswerEnHtml}<hr class="my-2 border-border" />${question.explanationHtml}`
          : question.blanks && question.blanks.length > 0
            ? `<p class="font-semibold text-sem-ok">参考答案：${question.blanks.map((b) => `${b.label} ${b.acceptedAnswers[0]}`).join('；')}</p><div class="mt-2">${question.explanationHtml}</div>`
            : `<p class="font-semibold text-sem-ok">参考答案：${(question.answer || question.acceptedAnswers || ['详见解析']).join(', ')}</p><div class="mt-2">${question.explanationHtml}</div>`;
        const linkedModuleIds = Array.from(
          new Set(
            question.conceptIds
              .map((cid) => activeCourse.concepts[cid]?.concept.moduleId)
              .filter((id): id is string => Boolean(id)),
          ),
        );
        const newFsrs: StoredFsrsCard = {
          id: fsrsId,
          courseId: activeCourse.meta.id,
          cardType: 'question',
          refId: `${examId}:${question.id}`,
          conceptId: question.conceptIds[0] || '',
          moduleId: linkedModuleIds[0],
          moduleIds: linkedModuleIds,
          title: `错题回炉 · ${question.id.toUpperCase()}`,
          frontHtml: question.stemHtml,
          backHtml: answerSummary,
          dueAt: now.getTime(),
          reps: 0,
          lapses: 1,
          cardJson: serializeCard(card),
          updatedAt: nowIso,
        };
        setAllFsrsCards((prev) => [newFsrs, ...prev]);
        await upsertFsrsCard(newFsrs);
      }
      await syncToBoundFile();
    },
    [activeCourse.meta.id, allWrongItems, allFsrsCards],
  );

  const toggleWrongResolved = useCallback(
    async (wrongId: string, resolved: boolean) => {
      const target = allWrongItems.find((w) => w.id === wrongId);
      if (!target) return;
      const updated = { ...target, resolved };
      setAllWrongItems((prev) => prev.map((w) => (w.id === wrongId ? updated : w)));
      await upsertWrongItem(updated);
      await syncToBoundFile();
    },
    [allWrongItems],
  );

  const searchEngine = useMemo(() => {
    const docs = courses.flatMap((c) => c.searchDocs);
    return new BilingualSearchEngine(docs);
  }, [courses]);

  const courseExamAttempts = useMemo(
    () => allExamAttempts.filter((a) => a.courseId === activeCourse.meta.id),
    [allExamAttempts, activeCourse.meta.id],
  );

  const courseExamDrafts = useMemo(() => {
    const out: Record<string, ExamDraftRecord> = {};
    const prefix = `${activeCourse.meta.id}:`;
    for (const [k, v] of Object.entries(allExamDrafts)) {
      if (k.startsWith(prefix)) out[v.examId] = v;
    }
    return out;
  }, [allExamDrafts, activeCourse.meta.id]);

  const getExamDraft = useCallback(
    (examId: string): ExamDraftRecord | null => courseExamDrafts[examId] ?? null,
    [courseExamDrafts],
  );

  const saveExamDraftState = useCallback((draft: ExamDraftRecord) => {
    saveExamDraftSyncAndAsync(draft);
    setAllExamDrafts((prev) => ({ ...prev, [draft.id]: draft }));
  }, []);

  const clearExamDraftState = useCallback(
    async (examId: string) => {
      const id = `${activeCourse.meta.id}:${examId}`;
      setAllExamDrafts((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      await deleteExamDraft(id);
    },
    [activeCourse.meta.id],
  );

  const courseReadingPositions = useMemo(() => {
    const out: Record<string, ReadingPositionRecord> = {};
    const prefix = `${activeCourse.meta.id}:`;
    for (const [k, v] of Object.entries(allReadingPositions)) {
      if (k.startsWith(prefix)) out[v.moduleId] = v;
    }
    return out;
  }, [allReadingPositions, activeCourse.meta.id]);

  const getModuleReadingPosition = useCallback(
    (moduleId: string): ReadingPositionRecord | null => courseReadingPositions[moduleId] ?? null,
    [courseReadingPositions],
  );

  const saveModuleReadingPosition = useCallback(
    (
      moduleId: string,
      pos: { scrollY: number; scrollPct: number; anchorId?: string; anchorTitle?: string },
    ) => {
      const key = `${activeCourse.meta.id}:${moduleId}`;
      const record: ReadingPositionRecord = {
        key,
        courseId: activeCourse.meta.id,
        moduleId,
        scrollY: Math.max(0, Math.round(pos.scrollY)),
        scrollPct: Math.min(100, Math.max(0, Math.round(pos.scrollPct))),
        anchorId: pos.anchorId,
        anchorTitle: pos.anchorTitle,
        updatedAt: new Date().toISOString(),
      };
      saveReadingPositionSyncAndAsync(record);
      setAllReadingPositions((prev) => ({ ...prev, [key]: record }));
    },
    [activeCourse.meta.id],
  );

  const courseWrongItems = useMemo(
    () => allWrongItems.filter((w) => w.courseId === activeCourse.meta.id),
    [allWrongItems, activeCourse.meta.id],
  );

  const value: StudyContextValue = {
    isPortable,
    courses,
    activeCourse,
    selectCourse: (id) => {
      closeMediaInspector({ preserveScroll: false });
      closeRightPanel();
      clearAiContextSeed();
      setMasteryFilterState('all');
      setCramPriorityFilter('all');
      setActiveCourseId(id);
      setRoute({ view: 'dashboard' });
    },
    route,
    navigate,
    theme: prefs.theme,
    toggleTheme: () =>
      setPrefs((p) => {
        const nextTheme: ThemeMode = p.theme === 'dark' ? 'light' : 'dark';
        document.documentElement.classList.toggle('dark', nextTheme === 'dark');
        return { ...p, theme: nextTheme };
      }),
    fontPreset: prefs.fontPreset,
    setFontPreset: (fontPreset) => setPrefs((p) => ({ ...p, fontPreset })),
    readingMode: prefs.readingMode,
    setReadingMode: (readingMode) => setPrefs((p) => ({ ...p, readingMode })),
    languageMode: prefs.languageMode,
    setLanguageMode: (languageMode) => setPrefs((p) => ({ ...p, languageMode })),
    clozeEnabled: prefs.clozeEnabled,
    setClozeEnabled: (clozeEnabled) => {
      setPrefs((p) => ({ ...p, clozeEnabled }));
      if (clozeEnabled) setClozeHideSignal((s) => s + 1);
    },
    toggleClozeEnabled: () => {
      setPrefs((p) => {
        const next = !p.clozeEnabled;
        if (next) setClozeHideSignal((s) => s + 1);
        return { ...p, clozeEnabled: next };
      });
    },
    clozeRevealSignal,
    clozeHideSignal,
    triggerRevealAllCloze: () => setClozeRevealSignal((s) => s + 1),
    triggerHideAllCloze: () => {
      setPrefs((p) => (p.clozeEnabled ? p : { ...p, clozeEnabled: true }));
      setClozeHideSignal((s) => s + 1);
    },
    headerPinned: prefs.headerPinned,
    toggleHeaderPinned: () =>
      setPrefs((p) => ({ ...p, headerPinned: !p.headerPinned })),
    focusMode: prefs.focusMode,
    toggleFocusMode: () => setPrefs((p) => ({ ...p, focusMode: !p.focusMode })),
    cramPriorityFilter,
    setCramPriorityFilter,
    masteryFilter,
    setMasteryFilter,
    matchesMasteryFilter,
    lastVisitedModuleId,
    conceptProgress: courseConceptProgress,
    getConceptStatus,
    getConceptNote,
    setConceptMastery,
    setConceptNote,
    isConceptFlagged,
    toggleConceptFlag,
    flaggedConceptIds,
    collections,
    collectedConceptIds,
    getConceptCollectionIds,
    isConceptCollected,
    toggleConceptInDefaultCollection,
    toggleConceptInCollection,
    createCollection,
    renameCollection,
    deleteCollection,
    fsrsCards: courseFsrsCards,
    dueFsrsCards,
    rateFsrsCard,
    examAttempts: courseExamAttempts,
    saveExamAttempt,
    examDrafts: courseExamDrafts,
    getExamDraft,
    saveExamDraftState,
    clearExamDraftState,
    readingPositions: courseReadingPositions,
    getModuleReadingPosition,
    saveModuleReadingPosition,
    durableStorageGranted,
    wrongItems: courseWrongItems,
    recordQuestionOutcome,
    toggleWrongResolved,
    drawerConceptId,
    drawerOpen,
    drawerHistory,
    drawerWidth,
    effectiveDrawerWidth,
    maxDrawerWidth,
    setDrawerWidth,
    openConceptDrawer,
    goBackConceptDrawer,
    closeConceptDrawer,
    rightPanelTab,
    setRightPanelTab,
    aiPanelOpen,
    aiContextSeed,
    openAiTutor,
    clearAiContextSeed,
    closeRightPanel,
    inspectedMedia,
    inspectorDock,
    lastDockedMode,
    inspectorSessionId,
    inspectorZoomRef,
    preSplitScrollYRef,
    preserveScrollOnCloseRef,
    openMediaInspector,
    closeMediaInspector,
    setInspectorDock,
    returnToDockedInspector,
    commandOpen,
    setCommandOpen,
    searchEngine,
    reloadStorage,
    toastMessage,
    showToast,
  };

  return <StudyContext.Provider value={value}>{children}</StudyContext.Provider>;
}

export function useStudy(): StudyContextValue {
  const ctx = useContext(StudyContext);
  if (!ctx) throw new Error('useStudy must be used within StudyProvider');
  return ctx;
}

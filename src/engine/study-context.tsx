import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CompiledCourse,
  CompiledQuestion,
  LanguageMode,
  MasteryStatus,
  Priority,
  ReadingMode,
} from '@schema/index';
import { parseSvgDimensions } from '@/components/study/DiagramViewport';
import {
  buildConceptCardFrontHtml,
  mergeSeededConceptCardPreservingProgress,
} from '@/lib/concept-cues';
import { getCourseConceptImportanceMap } from '@/lib/concept-importance';
import {
  BUILT_IN_FILTER_PRESETS,
  DEFAULT_CONCEPT_FILTER,
  cloneConceptFilter,
  computeFacetCounts,
  countActiveFacets,
  evaluateConceptFilter,
  normalizeConceptFilter,
  normalizeFilterPreset,
  type ConceptFilterEnv,
  type ConceptFilterState,
  type FacetCounts,
  type FilterPresetRecord,
} from '@/lib/concept-filter';
import {
  FLAG_META,
  createEmptyFlagCounts,
  isFlagColor,
  normalizeFlagColor,
  type FlagColor,
} from '@/lib/flags';
import {
  normalizeMasteryStatus,
  type MasteryFilter,
} from '@/lib/mastery';
import {
  formatShortcutCombo,
  isShortcutBlockedTarget,
  matchesShortcutEvent,
  useShortcutBindings,
} from '@/lib/shortcuts';
import {
  UI_LOCALE_CHANGE_EVENT,
  UI_LOCALE_STORAGE_KEY,
  applyLocaleToDocument,
  isUiLocale,
  loadUiLocale,
  normalizeUiLocale,
  saveUiLocale,
  type UiLocale,
} from '@/lib/i18n';
import {
  APPEARANCE_CHANGE_EVENT,
  APPEARANCE_STORAGE_KEY,
  applyAppearanceToDocument,
  bodyFontToLegacyFontPreset,
  getActiveThemePreset,
  legacyFontPresetToBodyFont,
  loadAppearanceConfig,
  normalizeAppearanceConfig,
  resetAppearanceConfig,
  saveAppearanceConfig,
  type AppearanceConfig,
  type ThemeMode,
  type ThemePreset,
} from '@/lib/appearance';
import { getLocalDateKey } from '@/lib/learning-analytics';
import { shouldShowAcademicExamChrome } from '@/lib/kb-type';
import { sortFsrsQueueByUrgency } from '@/lib/weakness-engine';
import {
  computeShortTermLearningDueAt,
  getLocalYmd,
  type FilteredCramCriteria,
  type FsrsUndoEntry,
} from '@/lib/fsrs-session';
import { getCardQueueState } from './fsrs';
import {
  TEXT_HIGHLIGHTS_CHANGE_EVENT,
  loadAllTextHighlights,
  replaceAllTextHighlights,
} from '@/lib/text-highlights';
import {
  PERSONAL_CARDS_CHANGE_EVENT,
  loadAllPersonalCards,
  replaceAllPersonalCards,
} from '@/lib/exam-sprint';
import {
  appendFsrsReviewLog,
  deleteCollectionRecord,
  deleteExamDraft,
  deleteFsrsCard,
  deleteFsrsReviewLogById,
  deleteStudyReport as deleteStudyReportRecord,
  deleteUserSetting,
  listUserSettings,
  loadAllProgress,
  loadCollectionsSync,
  loadExamDraftsSync,
  loadReadingPositionsSync,
  normalizeConceptAnnotationRecord,
  normalizeConceptProgressRecord,
  pruneOldFsrsReviewLogs,
  requestDurableBrowserStorage,
  saveExamDraftSyncAndAsync,
  saveReadingPositionSyncAndAsync,
  upsertCollection,
  upsertConceptProgress,
  upsertDailyStudyStat,
  upsertExamAttempt,
  upsertFsrsCard,
  upsertStudyReport,
  upsertUserSetting,
  upsertWrongItem,
  type CollectionAccent,
  type ConceptAnnotationRecord,
  type ConceptCollectionRecord,
  type ConceptProgressRecord,
  type ConceptWeaknessSignal,
  type ConceptWeaknessSource,
  type DailyStudyStatRecord,
  type ExamAttemptRecord,
  type ExamDraftRecord,
  type FsrsReviewLogRecord,
  type ProgressSnapshot,
  type ReadingPositionRecord,
  type StoredFsrsCard,
  type StudyReportRecord,
  type UserSettingRecord,
  type WrongItemRecord,
  type AiVideoSourceType,
} from './db';
import {
  CUSTOM_MACRO_KEY_PREFIX,
  CUSTOM_MACRO_SETTING_KIND,
  normalizeCustomMacro,
  type AiCustomMacroRecord,
} from './ai-macros';
import {
  DEFAULT_SELECTION_ACTIONS,
  SELECTION_ACTION_KEY_PREFIX,
  SELECTION_ACTION_SETTING_KIND,
  mergeSelectionActionsWithDefaults,
  normalizeSelectionAction,
  type SelectionActionRecord,
} from './selection-actions';
import {
  normalizeCustomPromptPreset,
  type AiPromptMode,
} from './ai-prompts';
import {
  LOCAL_MOUNT_CHANGE_EVENT,
  LOCAL_SNAPSHOT_HYDRATE_EVENT,
  getLastHydratedLocalSnapshot,
  getLiveCombinedSnapshot,
  getLocalMountStatus,
  inspectStoredMountHandle,
  isLocalFileOnlyActive,
  reconnectStoredLocalFile,
  registerStudySnapshotProvider,
  type LocalMountStatus,
} from './local-file-mount';
import {
  applyFsrsGrade,
  createInitialFsrsCard,
  deserializeCard,
  serializeCard,
  type ReviewGradeKey,
} from './fsrs';
import { AI_WORKSPACE_RELOAD_EVENT } from './ai-store';
import {
  DESKTOP_MIN_VP,
  DRAWER_DEFAULT_WIDTH,
  DRAWER_DESKTOP_MIN_VP,
  DRAWER_MAX_WIDTH,
  DRAWER_MIN_WIDTH,
  DRAWER_TABLET_SPLIT_MAX_WIDTH,
  DRAWER_TABLET_SPLIT_MIN_WIDTH,
  TABLET_MIN_VP,
  DrawerLayoutProvider,
  computeDrawerPushOffset,
  getMaxDrawerWidth,
  getViewportTier,
  useDrawerLayout,
  type DrawerLayoutContextValue,
  type DrawerLayoutMetrics,
  type TabletDrawerMode,
  type ViewportTier,
} from './drawer-layout-context';
import { ToastProvider, useToast, type ToastContextValue } from './toast-context';
import { BilingualSearchEngine } from './search';
import { syncToBoundFile } from './sync';

export {
  DESKTOP_MIN_VP,
  DRAWER_DEFAULT_WIDTH,
  DRAWER_DESKTOP_MIN_VP,
  DRAWER_MAX_WIDTH,
  DRAWER_MIN_WIDTH,
  DRAWER_TABLET_SPLIT_MAX_WIDTH,
  DRAWER_TABLET_SPLIT_MIN_WIDTH,
  TABLET_MIN_VP,
  DrawerLayoutProvider,
  ToastProvider,
  computeDrawerPushOffset,
  getMaxDrawerWidth,
  getViewportTier,
  useDrawerLayout,
  useToast,
  type DrawerLayoutContextValue,
  type DrawerLayoutMetrics,
  type TabletDrawerMode,
  type ToastContextValue,
  type ViewportTier,
};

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
  | {
      view: 'flashcards';
      conceptIds?: string[];
      scopeLabel?: string;
      initialScope?: 'due' | 'all' | 'sprint' | 'cram';
      initialCramFilter?: Partial<FilteredCramCriteria>;
    }
  | { view: 'collections'; collectionId?: string }
  | { view: 'errors' }
  | { view: 'graph' }
  | { view: 'analytics' };

export type RightPanelTab = 'context' | 'ai';
export type ExportCenterTab = 'json' | 'ai_pack';
export type PromptManagerTab = 'agents' | 'macros' | 'selection';

export interface AiContextSeed {
  selectedText?: string;
  conceptId?: string;
  examId?: string;
  questionId?: string;
  promptPreset?: string;
  promptModeId?: string;
  conceptIds?: string[];
  wrongItemIds?: string[];
  autoSubmit?: boolean;
  startNewThread?: boolean;
  appendToCurrentThread?: boolean;
  enableSearch?: boolean;
  enableDraw?: boolean;
  sourceLabel?: string;
  nonce?: number;
}

export type NewConceptAnnotationInput = Omit<ConceptAnnotationRecord, 'id' | 'createdAt'> & {
  id?: string;
  createdAt?: string;
};

export type ConceptAnnotationPatch = Partial<
  Pick<ConceptAnnotationRecord, 'quote' | 'question' | 'answerExcerpt'>
>;

export const REVEAL_CONCEPT_ANNOTATION_EVENT = 'scholarkit:reveal-concept-annotation';

export interface RevealConceptAnnotationDetail {
  conceptId: string;
  annotationId?: string;
}

export interface PendingRevealAnnotationPayload extends RevealConceptAnnotationDetail {
  timestamp: number;
}

export function revealConceptAnnotation(conceptId: string, annotationId?: string): void {
  if (typeof window === 'undefined' || !conceptId) return;
  const win = window as unknown as {
    __skPendingRevealAnnotation?: PendingRevealAnnotationPayload;
  };
  win.__skPendingRevealAnnotation = {
    conceptId,
    annotationId,
    timestamp: Date.now(),
  };
  window.dispatchEvent(
    new CustomEvent<RevealConceptAnnotationDetail>(REVEAL_CONCEPT_ANNOTATION_EVENT, {
      detail: { conceptId, annotationId },
    }),
  );
}

export type {
  AppearanceConfig,
  ConceptAnnotationRecord,
  ConceptFilterEnv,
  ConceptFilterState,
  FacetCounts,
  FilterPresetRecord,
  FlagColor,
  LocalMountStatus,
  ThemeMode,
  ThemePreset,
  UiLocale,
};

export const DEFAULT_COLLECTION_NAME = '重点收藏';

export function getDefaultCollectionId(courseId: string): string {
  return `${courseId}:default`;
}

export type FontPreset = 'sans' | 'serif';
export type CramPriorityFilter = 'all' | 'core' | 'core_important';
export type { MasteryFilter };
export type InspectorDockMode = 'top' | 'left' | 'fullscreen';

export type MediaInspectorItem =
  | {
      id?: string;
      kind: 'image';
      src: string;
      fallbackSrc?: string;
      sourceUrl?: string;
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
    }
  | {
      id?: string;
      kind: 'video';
      videoSourceType: AiVideoSourceType;
      videoId?: string;
      mediaUrl: string;
      sourceUrl: string;
      thumbnailUrl?: string;
      title?: string;
      domain?: string;
      durationSec?: number;
      aspectRatio?: number;
    };

export interface OpenMediaInspectorOptions {
  gallery?: MediaInspectorItem[];
  initialIndex?: number;
}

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
  leftSidebarCollapsed: boolean;
  rightTocCollapsed: boolean;
  tabletDrawerMode: TabletDrawerMode;
  lastModuleByCourse?: Record<string, string>;
}

const PREFS_KEY = 'scholarkit:prefs:v1';
const SESSION_KEY = 'scholarkit:session:v1';
const LAST_FLAG_COLOR_KEY = 'scholarkit:last-flag-color:v1';
const FILTER_PRESET_SETTING_KIND = 'filter_preset';
const FILTER_PRESET_KEY_PREFIX = 'filter_preset:';

function loadInitialLastFlagColor(): FlagColor {
  try {
    const raw = localStorage.getItem(LAST_FLAG_COLOR_KEY);
    if (raw && isFlagColor(raw)) return raw;
  } catch {
    // ignore
  }
  return 'yellow';
}

// BUG-07 FIX: Filter out untouched seed concept/cloze FSRS cards when serializing to local file,
// because buildSeedFsrsCards() deterministically recreates untouched seeds on load without bloating disk snapshots.
function isPersistableFsrsCard(card: StoredFsrsCard): boolean {
  return (
    card.reps > 0 ||
    card.lapses > 0 ||
    (card.priorityBoost ?? 0) > 0 ||
    (card.consecutivePassCount ?? 0) > 0 ||
    card.cardType === 'question'
  );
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
    | { view: 'graph' }
    | { view: 'analytics' };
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
    case 'analytics':
      return '#/analytics';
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
    if (view === 'errors') {
      return shouldShowAcademicExamChrome(course.meta, course.exams.length)
        ? { view: 'errors' }
        : { view: 'dashboard' };
    }
    if (view === 'graph') return { view: 'graph' };
    if (view === 'analytics') return { view: 'analytics' };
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
  if (candidate.view === 'errors') {
    return shouldShowAcademicExamChrome(course.meta, course.exams.length)
      ? { view: 'errors' }
      : null;
  }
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
    leftSidebarCollapsed: false,
    rightTocCollapsed: false,
    tabletDrawerMode: 'overlay',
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
    const tabletDrawerMode: TabletDrawerMode =
      parsed.tabletDrawerMode === 'split' ? 'split' : 'overlay';
    return {
      ...defaults,
      ...parsed,
      readingMode: migratedMode,
      clozeEnabled: migratedCloze,
      leftSidebarCollapsed: Boolean(parsed.leftSidebarCollapsed),
      rightTocCollapsed: Boolean(parsed.rightTocCollapsed),
      tabletDrawerMode,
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
      frontHtml: buildConceptCardFrontHtml(c),
      backHtml: `${c.enHtml}<hr class="my-3 border-border" />${c.zhHtml}`,
      dueAt: initCard.due.getTime(),
      reps: 0,
      lapses: 0,
      cardJson: serializeCard(initCard),
      updatedAt: now.toISOString(),
    });

    // Seed ALL cloze cards for this concept (removed legacy 2-card English truncation limit;
    // falls back to Chinese clozes on zh-only courses with zero English clozes)
    const enClozes = c.clozeItems.filter((item) => item.lang === 'en');
    const selectedClozes = enClozes.length > 0 ? enClozes : c.clozeItems;
    for (const item of selectedClozes) {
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

export interface JumpOriginEntry {
  route: AppRoute;
  scrollY: number;
  scrollContainer?: 'window' | 'split';
  label: string;
}

interface StudyContextValue {
  isPortable: boolean;
  courses: CompiledCourse[];
  activeCourse: CompiledCourse;
  selectCourse: (courseId: string) => void;
  route: AppRoute;
  navigate: (next: AppRoute) => void;

  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  fontPreset: FontPreset;
  setFontPreset: (preset: FontPreset) => void;
  uiLocale: UiLocale;
  setUiLocale: (locale: UiLocale) => void;
  toggleUiLocale: () => void;
  appearance: AppearanceConfig;
  setAppearance: (next: AppearanceConfig) => void;
  updateAppearance: (patch: Partial<AppearanceConfig>) => void;
  resetAppearance: () => void;
  activeThemePreset: ThemePreset;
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
  leftSidebarCollapsed: boolean;
  rightTocCollapsed: boolean;
  tabletDrawerMode: TabletDrawerMode;
  toggleLeftSidebar: () => void;
  toggleRightToc: () => void;
  setLeftSidebarCollapsed: (collapsed: boolean) => void;
  setRightTocCollapsed: (collapsed: boolean) => void;
  setTabletDrawerMode: (mode: TabletDrawerMode) => void;

  lastVisitedModuleId: string | null;

  conceptProgress: Record<string, ConceptProgressRecord>;
  getConceptStatus: (conceptId: string) => MasteryStatus;
  getConceptNote: (conceptId: string) => string;
  setConceptMastery: (conceptId: string, status: MasteryStatus) => Promise<void>;
  setConceptNote: (conceptId: string, note: string) => Promise<void>;

  getConceptAnnotations: (conceptId: string) => ConceptAnnotationRecord[];
  addConceptAnnotation: (
    conceptId: string,
    ann: NewConceptAnnotationInput,
  ) => Promise<ConceptAnnotationRecord>;
  updateConceptAnnotation: (
    conceptId: string,
    annId: string,
    patch: ConceptAnnotationPatch,
  ) => Promise<void>;
  deleteConceptAnnotation: (conceptId: string, annId: string) => Promise<void>;

  activeConceptId: string | null;
  setActiveConceptId: (conceptId: string | null) => void;
  shortcutHelpOpen: boolean;
  setShortcutHelpOpen: (open: boolean) => void;
  toggleShortcutHelp: () => void;

  localMountStatus: LocalMountStatus;
  refreshLocalMountStatus: () => Promise<LocalMountStatus>;
  hydrateFromLocalSnapshot: (snapshot: ProgressSnapshot) => void;
  reconnectLocalMount: () => Promise<{ ok: boolean; fileName?: string; message: string }>;

  getConceptFlag: (conceptId: string) => FlagColor | null;
  setConceptFlag: (conceptId: string, color: FlagColor | null) => Promise<void>;
  lastUsedFlagColor: FlagColor;
  isConceptFlagged: (conceptId: string) => boolean;
  toggleConceptFlag: (conceptId: string) => Promise<void>;
  flaggedConceptIds: string[];
  flaggedCountByColor: Record<FlagColor, number>;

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
  rateFsrsCard: (
    cardId: string,
    grade: ReviewGradeKey,
    durationMs?: number,
    options?: {
      requestRetention?: number;
      learningStepsMinutes?: number[];
      leechThreshold?: number;
      buryRelatedClozeSiblings?: boolean;
      todayYmd?: string;
    },
  ) => Promise<FsrsUndoEntry | null>;
  undoFsrsRating: (entry: FsrsUndoEntry) => Promise<boolean>;
  updateFsrsCardMeta: (
    cardId: string,
    patch: Partial<
      Pick<
        StoredFsrsCard,
        | 'title'
        | 'frontHtml'
        | 'backHtml'
        | 'paused'
        | 'suspended'
        | 'flagColor'
        | 'starred'
        | 'deckTags'
        | 'buriedUntilDate'
        | 'userMnemonic'
        | 'leechFlagged'
        | 'priorityBoost'
        | 'boostReasons'
        | 'learningDueAt'
      >
    >,
  ) => Promise<void>;
  addCustomFsrsCard: (input: {
    conceptId?: string;
    moduleId?: string;
    title: string;
    frontHtml: string;
    backHtml: string;
  }) => Promise<StoredFsrsCard>;
  updateCustomFsrsCard: (
    cardId: string,
    patch: { title?: string; frontHtml?: string; backHtml?: string; paused?: boolean },
  ) => Promise<void>;
  deleteCustomFsrsCard: (cardId: string) => Promise<void>;

  fsrsReviewLogs: FsrsReviewLogRecord[];
  dailyStudyStats: DailyStudyStatRecord[];
  studyReports: StudyReportRecord[];
  recordAiConceptAsk: (conceptIds: string[]) => Promise<void>;
  markConceptWeakness: (
    conceptId: string,
    options: {
      source: ConceptWeaknessSource;
      reason: string;
      boostFsrs?: boolean;
      boostLevel?: 1 | 2 | 3;
      lowerMasteryTo2?: boolean;
    },
  ) => Promise<void>;
  resolveConceptWeakness: (conceptId: string) => Promise<void>;
  saveStudyReport: (
    report: Omit<StudyReportRecord, 'id' | 'courseId' | 'createdAt'>,
  ) => Promise<StudyReportRecord>;
  deleteStudyReport: (id: string) => Promise<void>;
  pruneOldAnalyticsLogs: (keepDays?: number) => Promise<number>;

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
  inspectedGallery: MediaInspectorItem[];
  inspectedGalleryIndex: number;
  setInspectedGalleryIndex: (index: number) => void;
  inspectorDock: InspectorDockMode;
  lastDockedMode: 'top' | 'left';
  inspectorSessionId: number;
  inspectorZoomRef: React.MutableRefObject<number | null>;
  preSplitScrollYRef: React.MutableRefObject<number>;
  preserveScrollOnCloseRef: React.MutableRefObject<boolean>;
  openMediaInspector: (item: MediaInspectorItem, options?: OpenMediaInspectorOptions) => void;
  closeMediaInspector: (options?: { preserveScroll?: boolean }) => void;
  setInspectorDock: (mode: InspectorDockMode) => void;
  returnToDockedInspector: () => void;

  /** Root-hosted customizable selection actions, `/` macros, AI role presets, and 3-tab workbench modal (P0-10). */
  selectionActions: SelectionActionRecord[];
  saveSelectionAction: (action: SelectionActionRecord) => Promise<SelectionActionRecord>;
  deleteSelectionAction: (actionId: string) => Promise<void>;
  resetSelectionActions: () => Promise<void>;
  customMacros: AiCustomMacroRecord[];
  saveCustomMacro: (macro: AiCustomMacroRecord) => Promise<AiCustomMacroRecord>;
  deleteCustomMacro: (macroId: string) => Promise<void>;
  aiCustomPresets: AiPromptMode[];
  saveAiCustomPreset: (preset: AiPromptMode) => Promise<AiPromptMode>;
  deleteAiCustomPreset: (presetId: string) => Promise<void>;
  promptManagerOpen: boolean;
  promptManagerInitialTab: PromptManagerTab;
  openPromptManager: (initialTab?: PromptManagerTab) => void;
  closePromptManager: () => void;

  /** Cooperative [S#] citation back-jump stack & temporary reveal of filtered blocks. */
  jumpOriginStack: JumpOriginEntry[];
  ephemeralRevealBlockId: string | null;
  jumpToCitationSource: (citation: {
    moduleId: string;
    blockId?: string;
    conceptId?: string;
    label: string;
  }) => void;
  returnToJumpOrigin: () => void;
  clearJumpOriginStack: () => void;

  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  exportCenterOpen: boolean;
  exportCenterInitialTab: ExportCenterTab;
  openExportCenter: (initialTab?: ExportCenterTab) => void;
  closeExportCenter: () => void;
  searchEngine: BilingualSearchEngine;
  reloadStorage: () => Promise<void>;
  showToast: (msg: string) => void;
}

export interface ConceptFilterContextValue {
  conceptFilter: ConceptFilterState;
  setConceptFilter: React.Dispatch<React.SetStateAction<ConceptFilterState>>;
  resetConceptFilter: () => void;
  filterEnabled: boolean;
  setFilterEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  toggleFilterEnabled: () => void;
  hasConfiguredFilters: boolean;
  isConceptFilterActive: boolean;
  activeFilterFacetCount: number;
  filterBarOpen: boolean;
  setFilterBarOpen: React.Dispatch<React.SetStateAction<boolean>>;
  toggleFilterBar: () => void;
  cramPriorityFilter: CramPriorityFilter;
  setCramPriorityFilter: (filter: CramPriorityFilter) => void;
  filterPresets: FilterPresetRecord[];
  saveFilterPreset: (name: string, filter?: ConceptFilterState) => Promise<FilterPresetRecord>;
  deleteFilterPreset: (presetId: string) => Promise<void>;
  applyFilterPreset: (presetId: string) => void;
  matchesConceptFilter: (conceptId: string, overrideFilter?: ConceptFilterState) => boolean;
  courseFilterEnv: ConceptFilterEnv;
  computeCourseFacetCounts: (conceptIds?: readonly string[]) => FacetCounts;
}

const StudyContext = createContext<StudyContextValue | null>(null);
const ConceptFilterContext = createContext<ConceptFilterContextValue | null>(null);

export function StudyProvider(props: {
  courses: CompiledCourse[];
  initialRoute: AppRoute;
  isPortable?: boolean;
  children: React.ReactNode;
}) {
  return (
    <ToastProvider>
      <StudyProviderInner {...props} />
    </ToastProvider>
  );
}

function StudyProviderInner({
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
  const { showToast } = useToast();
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
  const [uiLocale, setUiLocaleState] = useState<UiLocale>(() => loadUiLocale());
  const uiLocaleRef = useRef<UiLocale>(uiLocale);
  uiLocaleRef.current = uiLocale;
  const [appearance, setAppearanceState] = useState<AppearanceConfig>(() =>
    loadAppearanceConfig(prefs.fontPreset),
  );
  const appearanceRef = useRef<AppearanceConfig>(appearance);
  appearanceRef.current = appearance;
  const activeThemePreset = useMemo(
    () => getActiveThemePreset(prefs.theme, appearance),
    [prefs.theme, appearance],
  );
  const [conceptFilter, setConceptFilter] = useState<ConceptFilterState>(() =>
    cloneConceptFilter(DEFAULT_CONCEPT_FILTER),
  );
  const [filterEnabled, setFilterEnabled] = useState(true);
  const [filterBarOpen, setFilterBarOpen] = useState(false);
  const [customFilterPresets, setCustomFilterPresets] = useState<FilterPresetRecord[]>([]);
  const [selectionActions, setSelectionActions] = useState<SelectionActionRecord[]>(() =>
    mergeSelectionActionsWithDefaults([]),
  );
  const [customMacros, setCustomMacros] = useState<AiCustomMacroRecord[]>([]);
  const [aiCustomPresets, setAiCustomPresets] = useState<AiPromptMode[]>([]);
  const [promptManagerOpen, setPromptManagerOpen] = useState(false);
  const [promptManagerInitialTab, setPromptManagerInitialTab] =
    useState<PromptManagerTab>('agents');
  const [lastUsedFlagColor, setLastUsedFlagColor] = useState<FlagColor>(() =>
    loadInitialLastFlagColor(),
  );
  const [exportCenterOpen, setExportCenterOpen] = useState(false);
  const [exportCenterInitialTab, setExportCenterInitialTab] =
    useState<ExportCenterTab>('json');
  const [clozeRevealSignal, setClozeRevealSignal] = useState(0);
  const [clozeHideSignal, setClozeHideSignal] = useState(0);

  const [conceptProgressMap, setConceptProgressMap] = useState<
    Record<string, ConceptProgressRecord>
  >({});
  const conceptProgressRef = useRef<Record<string, ConceptProgressRecord>>({});
  const [allFsrsCards, setAllFsrsCards] = useState<StoredFsrsCard[]>([]);
  const allFsrsCardsRef = useRef<StoredFsrsCard[]>(allFsrsCards);
  allFsrsCardsRef.current = allFsrsCards;
  const [allExamAttempts, setAllExamAttempts] = useState<ExamAttemptRecord[]>([]);
  const allExamAttemptsRef = useRef<ExamAttemptRecord[]>(allExamAttempts);
  allExamAttemptsRef.current = allExamAttempts;
  const [allWrongItems, setAllWrongItems] = useState<WrongItemRecord[]>([]);
  const allWrongItemsRef = useRef<WrongItemRecord[]>(allWrongItems);
  allWrongItemsRef.current = allWrongItems;
  const [allExamDrafts, setAllExamDrafts] = useState<Record<string, ExamDraftRecord>>(() =>
    loadExamDraftsSync(),
  );
  const allExamDraftsRef = useRef<Record<string, ExamDraftRecord>>(allExamDrafts);
  allExamDraftsRef.current = allExamDrafts;
  const [allReadingPositions, setAllReadingPositions] = useState<
    Record<string, ReadingPositionRecord>
  >(() => loadReadingPositionsSync());
  const allReadingPositionsRef = useRef<Record<string, ReadingPositionRecord>>(allReadingPositions);
  allReadingPositionsRef.current = allReadingPositions;
  const [allCollections, setAllCollections] = useState<ConceptCollectionRecord[]>(() =>
    Object.values(loadCollectionsSync()),
  );
  const collectionsRef = useRef<ConceptCollectionRecord[]>(allCollections);
  const [allFsrsReviewLogs, setAllFsrsReviewLogs] = useState<FsrsReviewLogRecord[]>([]);
  const allFsrsReviewLogsRef = useRef<FsrsReviewLogRecord[]>(allFsrsReviewLogs);
  allFsrsReviewLogsRef.current = allFsrsReviewLogs;
  const [allDailyStudyStats, setAllDailyStudyStats] = useState<DailyStudyStatRecord[]>([]);
  const allDailyStudyStatsRef = useRef<DailyStudyStatRecord[]>(allDailyStudyStats);
  allDailyStudyStatsRef.current = allDailyStudyStats;
  const [allStudyReports, setAllStudyReports] = useState<StudyReportRecord[]>([]);
  const allStudyReportsRef = useRef<StudyReportRecord[]>(allStudyReports);
  allStudyReportsRef.current = allStudyReports;
  const lastActivityAtRef = useRef<number>(Date.now());
  const customFilterPresetsRef = useRef<FilterPresetRecord[]>(customFilterPresets);
  customFilterPresetsRef.current = customFilterPresets;
  const selectionActionsRef = useRef<SelectionActionRecord[]>(selectionActions);
  selectionActionsRef.current = selectionActions;
  const customMacrosRef = useRef<AiCustomMacroRecord[]>(customMacros);
  customMacrosRef.current = customMacros;
  const aiCustomPresetsRef = useRef<AiPromptMode[]>(aiCustomPresets);
  aiCustomPresetsRef.current = aiCustomPresets;
  const [durableStorageGranted, setDurableStorageGranted] = useState<boolean | null>(null);
  const [activeConceptId, setActiveConceptId] = useState<string | null>(null);
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState<boolean>(false);
  const [localMountStatus, setLocalMountStatus] = useState<LocalMountStatus>(() =>
    getLocalMountStatus(),
  );

  const [drawerConceptId, setDrawerConceptId] = useState<string | null>(null);
  const [drawerHistory, setDrawerHistory] = useState<string[]>([]);
  const [rightPanelTab, setRightPanelTabState] = useState<RightPanelTab>('context');
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [aiContextSeed, setAiContextSeed] = useState<AiContextSeed | null>(null);
  const [inspectedMedia, setInspectedMedia] = useState<MediaInspectorItem | null>(null);
  const [inspectedGallery, setInspectedGallery] = useState<MediaInspectorItem[]>([]);
  const [inspectedGalleryIndex, setInspectedGalleryIndexState] = useState<number>(0);
  const [jumpOriginStack, setJumpOriginStack] = useState<JumpOriginEntry[]>([]);
  const jumpOriginStackRef = useRef<JumpOriginEntry[]>([]);
  const [ephemeralRevealBlockId, setEphemeralRevealBlockId] = useState<string | null>(null);
  const ephemeralFlashTimerRef = useRef<number | null>(null);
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

  const drawerOpen = Boolean(
    aiPanelOpen || (drawerConceptId && activeCourse.concepts[drawerConceptId]),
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

  const openMediaInspector = useCallback(
    (item: MediaInspectorItem, options?: OpenMediaInspectorOptions) => {
      if (!isDockedActiveRef.current && typeof window !== 'undefined') {
        preSplitScrollYRef.current = window.scrollY;
      }
      inspectorZoomRef.current = null;
      setInspectorSessionId((n) => n + 1);
      const galleryList =
        options?.gallery && options.gallery.length > 0 ? options.gallery : [item];
      const clampedIdx = Math.max(
        0,
        Math.min(galleryList.length - 1, options?.initialIndex ?? 0),
      );
      const activeItem = galleryList[clampedIdx] ?? item;
      const targetDock: 'top' | 'left' = userToggledDockRef.current
        ? lastDockedModeRef.current
        : resolveSmartInspectorDock(activeItem);
      lastDockedModeRef.current = targetDock;
      setLastDockedMode(targetDock);
      setInspectorDockState(targetDock);
      setInspectedGallery(galleryList);
      setInspectedGalleryIndexState(clampedIdx);
      setInspectedMedia(activeItem);
    },
    [],
  );

  const setInspectedGalleryIndex = useCallback((nextIndex: number) => {
    setInspectedGallery((curr) => {
      if (curr.length === 0) return curr;
      const clamped = ((nextIndex % curr.length) + curr.length) % curr.length;
      setInspectedGalleryIndexState(clamped);
      setInspectedMedia(curr[clamped]);
      inspectorZoomRef.current = null;
      return curr;
    });
  }, []);

  const closeMediaInspector = useCallback((options?: { preserveScroll?: boolean }) => {
    preserveScrollOnCloseRef.current = options?.preserveScroll ?? true;
    inspectorZoomRef.current = null;
    setInspectedMedia(null);
    setInspectedGallery([]);
    setInspectedGalleryIndexState(0);
  }, []);

  const openPromptManager = useCallback((initialTab: PromptManagerTab = 'agents') => {
    setPromptManagerInitialTab(initialTab);
    setPromptManagerOpen(true);
  }, []);

  const closePromptManager = useCallback(() => {
    setPromptManagerOpen(false);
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

  // Layered global Esc handling: modal dialogs first -> ShortcutHelp -> ContextDrawer -> docked MediaInspector
  useEffect(() => {
    const hasDockedInspector = Boolean(inspectedMedia && inspectorDock !== 'fullscreen');
    if (!shortcutHelpOpen && !drawerOpen && !hasDockedInspector) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== 'Escape') return;
      if (document.querySelector('[data-sk-shortcut-recording="true"]')) return;
      if (
        commandOpen ||
        (inspectedMedia && inspectorDock === 'fullscreen') ||
        document.querySelector(
          '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]',
        )
      ) {
        return;
      }
      if (shortcutHelpOpen) {
        e.preventDefault();
        setShortcutHelpOpen(false);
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
    shortcutHelpOpen,
    drawerOpen,
    inspectedMedia,
    inspectorDock,
    commandOpen,
    closeConceptDrawer,
    closeMediaInspector,
  ]);

  // Apply theme, multi-theme tokens & 3-domain typography to documentElement
  useEffect(() => {
    applyAppearanceToDocument(prefs.theme, appearance);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
  }, [prefs, appearance]);

  // Keep html[lang] in sync & listen for cross-component / cross-tab i18n & appearance updates
  useEffect(() => {
    applyLocaleToDocument(uiLocale);
  }, [uiLocale]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const onLocaleChanged = (event: Event) => {
      const custom = event as CustomEvent<{ locale?: UiLocale }>;
      const next =
        custom.detail && isUiLocale(custom.detail.locale)
          ? custom.detail.locale
          : loadUiLocale();
      setUiLocaleState((prev) => (prev === next ? prev : next));
    };

    const onAppearanceChanged = (event: Event) => {
      const custom = event as CustomEvent<{ config?: AppearanceConfig }>;
      const next = custom.detail?.config
        ? normalizeAppearanceConfig(custom.detail.config)
        : loadAppearanceConfig();
      if (JSON.stringify(next) === JSON.stringify(appearanceRef.current)) return;
      appearanceRef.current = next;
      setAppearanceState(next);
      const nextLegacyFont = bodyFontToLegacyFontPreset(next.bodyFont);
      setPrefs((p) => (p.fontPreset === nextLegacyFont ? p : { ...p, fontPreset: nextLegacyFont }));
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === UI_LOCALE_STORAGE_KEY) {
        const nextLocale = loadUiLocale();
        uiLocaleRef.current = nextLocale;
        setUiLocaleState((prev) => (prev === nextLocale ? prev : nextLocale));
      }
      if (event.key === null || event.key === APPEARANCE_STORAGE_KEY) {
        const nextAppearance = loadAppearanceConfig();
        if (JSON.stringify(nextAppearance) !== JSON.stringify(appearanceRef.current)) {
          appearanceRef.current = nextAppearance;
          setAppearanceState(nextAppearance);
        }
        const nextLegacyFont = bodyFontToLegacyFontPreset(nextAppearance.bodyFont);
        setPrefs((p) => (p.fontPreset === nextLegacyFont ? p : { ...p, fontPreset: nextLegacyFont }));
      }
    };

    window.addEventListener(UI_LOCALE_CHANGE_EVENT, onLocaleChanged);
    window.addEventListener(APPEARANCE_CHANGE_EVENT, onAppearanceChanged);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(UI_LOCALE_CHANGE_EVENT, onLocaleChanged);
      window.removeEventListener(APPEARANCE_CHANGE_EVENT, onAppearanceChanged);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setUiLocale = useCallback((next: UiLocale) => {
    const normalized = normalizeUiLocale(next);
    uiLocaleRef.current = normalized;
    setUiLocaleState(normalized);
    saveUiLocale(normalized);
  }, []);

  const toggleUiLocale = useCallback(() => {
    const next: UiLocale = uiLocaleRef.current === 'zh-CN' ? 'en' : 'zh-CN';
    uiLocaleRef.current = next;
    setUiLocaleState(next);
    saveUiLocale(next);
  }, []);

  const setAppearance = useCallback((next: AppearanceConfig) => {
    const normalized = normalizeAppearanceConfig(next);
    appearanceRef.current = normalized;
    setAppearanceState(normalized);
    saveAppearanceConfig(normalized);
    const nextLegacyFont = bodyFontToLegacyFontPreset(normalized.bodyFont);
    setPrefs((p) => (p.fontPreset === nextLegacyFont ? p : { ...p, fontPreset: nextLegacyFont }));
  }, []);

  const updateAppearance = useCallback((patch: Partial<AppearanceConfig>) => {
    const merged = normalizeAppearanceConfig({ ...appearanceRef.current, ...patch });
    appearanceRef.current = merged;
    setAppearanceState(merged);
    saveAppearanceConfig(merged);
    const nextLegacyFont = bodyFontToLegacyFontPreset(merged.bodyFont);
    setPrefs((p) => (p.fontPreset === nextLegacyFont ? p : { ...p, fontPreset: nextLegacyFont }));
  }, []);

  const resetAppearance = useCallback(() => {
    const fresh = resetAppearanceConfig();
    appearanceRef.current = fresh;
    setAppearanceState(fresh);
    const nextLegacyFont = bodyFontToLegacyFontPreset(fresh.bodyFont);
    setPrefs((p) => (p.fontPreset === nextLegacyFont ? p : { ...p, fontPreset: nextLegacyFont }));
  }, []);

  const setTheme = useCallback((nextTheme: ThemeMode) => {
    applyAppearanceToDocument(nextTheme, appearanceRef.current);
    setPrefs((p) => (p.theme === nextTheme ? p : { ...p, theme: nextTheme }));
  }, []);

  const setFontPreset = useCallback((fontPreset: FontPreset) => {
    setPrefs((p) => (p.fontPreset === fontPreset ? p : { ...p, fontPreset }));
    const prev = appearanceRef.current;
    const targetBodyFont = legacyFontPresetToBodyFont(fontPreset);
    if (prev.bodyFont !== targetBodyFont) {
      const next = normalizeAppearanceConfig({ ...prev, bodyFont: targetBodyFont });
      appearanceRef.current = next;
      setAppearanceState(next);
      saveAppearanceConfig(next);
    }
  }, []);

  const toggleLeftSidebar = useCallback(() => {
    setPrefs((p) => ({ ...p, leftSidebarCollapsed: !p.leftSidebarCollapsed }));
  }, []);

  const toggleRightToc = useCallback(() => {
    setPrefs((p) => ({ ...p, rightTocCollapsed: !p.rightTocCollapsed }));
  }, []);

  const setLeftSidebarCollapsed = useCallback((collapsed: boolean) => {
    setPrefs((p) => ({ ...p, leftSidebarCollapsed: collapsed }));
  }, []);

  const setRightTocCollapsed = useCallback((collapsed: boolean) => {
    setPrefs((p) => ({ ...p, rightTocCollapsed: collapsed }));
  }, []);

  const setTabletDrawerMode = useCallback((mode: TabletDrawerMode) => {
    setPrefs((p) => ({ ...p, tabletDrawerMode: mode }));
  }, []);

  const toggleShortcutHelp = useCallback(() => {
    setShortcutHelpOpen((prev) => !prev);
  }, []);

  const { bindings: shortcutBindings } = useShortcutBindings();

  // Global shortcuts driven by customizable shortcut bindings
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (document.querySelector('[data-sk-shortcut-recording="true"]')) return;

      if (matchesShortcutEvent(e, shortcutBindings['open-command-palette'])) {
        const combo = shortcutBindings['open-command-palette'];
        const hasModifier =
          combo.includes('Mod+') || combo.includes('Ctrl+') || combo.includes('Alt+');
        if (!hasModifier && isShortcutBlockedTarget(e)) return;
        e.preventDefault();
        setCommandOpen((prev) => !prev);
        return;
      }

      if (matchesShortcutEvent(e, shortcutBindings['toggle-cloze'])) {
        if (isShortcutBlockedTarget(e, { allowInDrawer: true })) return;
        e.preventDefault();
        const keyHint = formatShortcutCombo(shortcutBindings['toggle-cloze']);
        setPrefs((p) => {
          const next = !p.clozeEnabled;
          showToast(next ? `已开启全页卡片挖空模式 (${keyHint})` : '已关闭全页挖空模式');
          return { ...p, clozeEnabled: next };
        });
        return;
      }

      if (matchesShortcutEvent(e, shortcutBindings['toggle-ai-tutor'])) {
        if (isShortcutBlockedTarget(e, { allowInDrawer: true })) return;
        e.preventDefault();
        if (drawerOpen && rightPanelTab === 'ai') {
          closeRightPanel();
        } else {
          openAiTutor();
        }
        return;
      }

      if (isShortcutBlockedTarget(e)) return;

      if (matchesShortcutEvent(e, shortcutBindings['quick-search'])) {
        e.preventDefault();
        setCommandOpen(true);
        return;
      }
      if (matchesShortcutEvent(e, shortcutBindings['toggle-left-sidebar'])) {
        e.preventDefault();
        toggleLeftSidebar();
        return;
      }
      if (matchesShortcutEvent(e, shortcutBindings['toggle-right-toc'])) {
        e.preventDefault();
        toggleRightToc();
        return;
      }
      if (matchesShortcutEvent(e, shortcutBindings['toggle-shortcut-help'])) {
        e.preventDefault();
        toggleShortcutHelp();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    shortcutBindings,
    showToast,
    drawerOpen,
    rightPanelTab,
    closeRightPanel,
    openAiTutor,
    toggleLeftSidebar,
    toggleRightToc,
    toggleShortcutHelp,
  ]);

  const hydrateFromLocalSnapshot = useCallback(
    (snap: ProgressSnapshot) => {
      const map: Record<string, ConceptProgressRecord> = {};
      for (const rec of snap.conceptProgress ?? []) {
        map[rec.key] = normalizeConceptProgressRecord(rec);
      }
      conceptProgressRef.current = map;
      setConceptProgressMap(map);

      const existingCardMap = new Map<string, StoredFsrsCard>();
      for (const card of snap.fsrsCards ?? []) {
        existingCardMap.set(card.id, card);
      }
      for (const course of courses) {
        for (const seeded of buildSeedFsrsCards(course)) {
          const existingCard = existingCardMap.get(seeded.id);
          if (!existingCard) {
            existingCardMap.set(seeded.id, seeded);
          } else if (seeded.cardType === 'concept') {
            existingCardMap.set(
              seeded.id,
              mergeSeededConceptCardPreservingProgress(existingCard, seeded),
            );
          }
        }
      }
      const mergedCards = Array.from(existingCardMap.values());
      allFsrsCardsRef.current = mergedCards;
      setAllFsrsCards(mergedCards);

      const attempts = snap.examAttempts ?? [];
      allExamAttemptsRef.current = attempts;
      setAllExamAttempts(attempts);

      const wrongs = snap.wrongItems ?? [];
      allWrongItemsRef.current = wrongs;
      setAllWrongItems(wrongs);

      const nextDrafts: Record<string, ExamDraftRecord> = {};
      for (const d of snap.examDrafts ?? []) nextDrafts[d.id] = d;
      allExamDraftsRef.current = nextDrafts;
      setAllExamDrafts(nextDrafts);

      const nextPos: Record<string, ReadingPositionRecord> = {};
      for (const p of snap.readingPositions ?? []) nextPos[p.key] = p;
      allReadingPositionsRef.current = nextPos;
      setAllReadingPositions(nextPos);

      const cols = snap.collections ?? [];
      collectionsRef.current = cols;
      setAllCollections(cols);

      const logs = snap.fsrsReviewLogs ?? [];
      allFsrsReviewLogsRef.current = logs;
      setAllFsrsReviewLogs(logs);

      const stats = snap.dailyStudyStats ?? [];
      allDailyStudyStatsRef.current = stats;
      setAllDailyStudyStats(stats);

      const reports = snap.studyReports ?? [];
      allStudyReportsRef.current = reports;
      setAllStudyReports(reports);

      const parsedPresets: FilterPresetRecord[] = [];
      const parsedSelActions: SelectionActionRecord[] = [];
      const parsedMacros: AiCustomMacroRecord[] = [];
      const parsedAiPresets: AiPromptMode[] = [];
      for (const setting of snap.userSettings ?? []) {
        if (setting.kind === FILTER_PRESET_SETTING_KIND) {
          try {
            const item = normalizeFilterPreset(JSON.parse(setting.valueJson));
            if (item && !item.isBuiltIn) parsedPresets.push(item);
          } catch {
            // ignore malformed preset
          }
        } else if (setting.kind === SELECTION_ACTION_SETTING_KIND) {
          try {
            const item = normalizeSelectionAction(JSON.parse(setting.valueJson));
            if (item) parsedSelActions.push(item);
          } catch {
            // ignore malformed selection action
          }
        } else if (setting.kind === CUSTOM_MACRO_SETTING_KIND) {
          try {
            const item = normalizeCustomMacro(JSON.parse(setting.valueJson));
            if (item) parsedMacros.push(item);
          } catch {
            // ignore malformed custom macro
          }
        } else if (setting.kind === 'prompt_preset') {
          try {
            const item = normalizeCustomPromptPreset(JSON.parse(setting.valueJson));
            if (item) parsedAiPresets.push(item);
          } catch {
            // ignore malformed prompt preset
          }
        }
      }
      customFilterPresetsRef.current = parsedPresets;
      setCustomFilterPresets(parsedPresets);

      const mergedSelActions = mergeSelectionActionsWithDefaults(parsedSelActions);
      selectionActionsRef.current = mergedSelActions;
      setSelectionActions(mergedSelActions);

      parsedMacros.sort((a, b) => a.order - b.order || b.updatedAt - a.updatedAt);
      customMacrosRef.current = parsedMacros;
      setCustomMacros(parsedMacros);

      aiCustomPresetsRef.current = parsedAiPresets;
      setAiCustomPresets(parsedAiPresets);

      const persistToStorage = !isLocalFileOnlyActive();
      if (Array.isArray(snap.textHighlights)) {
        replaceAllTextHighlights(snap.textHighlights, {
          persistToStorage,
          source: 'hydrate',
        });
      }
      if (Array.isArray(snap.personalCards)) {
        replaceAllPersonalCards(snap.personalCards, {
          persistToStorage,
          source: 'hydrate',
        });
      }
    },
    [courses],
  );

  // Register live study snapshot provider for local-file-mount (especially Local-File-Only Privacy Mode)
  useEffect(() => {
    registerStudySnapshotProvider(() => {
      const nowIso = new Date().toISOString();
      const filterPresetSettings: UserSettingRecord[] = customFilterPresetsRef.current.map(
        (preset) => ({
          key: `${FILTER_PRESET_KEY_PREFIX}${preset.id}`,
          scope: preset.filter.collectionIds.length > 0 ? activeCourse.meta.id : 'global',
          kind: FILTER_PRESET_SETTING_KIND,
          updatedAt: preset.updatedAt ?? nowIso,
          valueJson: JSON.stringify(preset),
        }),
      );
      const selectionActionSettings: UserSettingRecord[] = selectionActionsRef.current.map(
        (act) => ({
          key: `${SELECTION_ACTION_KEY_PREFIX}${act.id}`,
          scope: 'global',
          kind: SELECTION_ACTION_SETTING_KIND,
          updatedAt: nowIso,
          valueJson: JSON.stringify(act),
        }),
      );
      const customMacroSettings: UserSettingRecord[] = customMacrosRef.current.map((macro) => ({
        key: `${CUSTOM_MACRO_KEY_PREFIX}${macro.id}`,
        scope: 'global',
        kind: CUSTOM_MACRO_SETTING_KIND,
        updatedAt: new Date(macro.updatedAt || Date.now()).toISOString(),
        valueJson: JSON.stringify(macro),
      }));
      const aiPresetSettings: UserSettingRecord[] = aiCustomPresetsRef.current.map((preset) => ({
        key: `prompt_preset:${preset.id}`,
        scope: 'global',
        kind: 'prompt_preset',
        updatedAt: nowIso,
        valueJson: JSON.stringify(preset),
      }));
      return {
        conceptProgress: Object.values(conceptProgressRef.current),
        // BUG-07 FIX: Omit untouched static seed concept/cloze FSRS cards to prevent snapshot bloat
        fsrsCards: allFsrsCardsRef.current.filter(isPersistableFsrsCard),
        examAttempts: allExamAttemptsRef.current,
        wrongItems: allWrongItemsRef.current,
        examDrafts: Object.values(allExamDraftsRef.current),
        readingPositions: Object.values(allReadingPositionsRef.current),
        textHighlights: loadAllTextHighlights(),
        personalCards: loadAllPersonalCards(),
        collections: collectionsRef.current,
        userSettings: [
          ...filterPresetSettings,
          ...selectionActionSettings,
          ...customMacroSettings,
          ...aiPresetSettings,
        ],
        fsrsReviewLogs: allFsrsReviewLogsRef.current,
        dailyStudyStats: allDailyStudyStatsRef.current,
        studyReports: allStudyReportsRef.current,
      };
    });
    return () => {
      registerStudySnapshotProvider(null);
    };
  }, [activeCourse.meta.id]);

  // Auto-sync user edits on offline text highlights & personal supplement cards to mounted `.scholarkit.json`
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onUserLocalChange = (evt: Event) => {
      const detail = (evt as CustomEvent<{ source?: string }>).detail;
      if (detail?.source === 'hydrate') return;
      void syncToBoundFile();
    };
    window.addEventListener(TEXT_HIGHLIGHTS_CHANGE_EVENT, onUserLocalChange);
    window.addEventListener(PERSONAL_CARDS_CHANGE_EVENT, onUserLocalChange);
    return () => {
      window.removeEventListener(TEXT_HIGHLIGHTS_CHANGE_EVENT, onUserLocalChange);
      window.removeEventListener(PERSONAL_CARDS_CHANGE_EVENT, onUserLocalChange);
    };
  }, []);

  const refreshLocalMountStatus = useCallback(async (): Promise<LocalMountStatus> => {
    const status = await inspectStoredMountHandle();
    setLocalMountStatus(status);
    return status;
  }, []);

  const reconnectLocalMount = useCallback(async () => {
    const res = await reconnectStoredLocalFile();
    setLocalMountStatus(getLocalMountStatus());
    if (res.ok && res.snapshot) {
      hydrateFromLocalSnapshot(res.snapshot);
      showToast(res.message);
    } else if (!res.ok) {
      showToast(res.message);
    }
    return {
      ok: res.ok,
      fileName: res.fileName,
      message: res.message,
    };
  }, [hydrateFromLocalSnapshot, showToast]);

  // Load persisted progress & merge with seeded FSRS cards
  const reloadStorage = useCallback(async () => {
    // CRITICAL: In Local-File-Only Privacy Mode, browser IndexedDB is intentionally cleared.
    // Re-hydrate from the in-memory/mounted snapshot instead of overwriting React state with empty IDB.
    if (isLocalFileOnlyActive()) {
      const liveSnap = getLastHydratedLocalSnapshot() ?? (await getLiveCombinedSnapshot());
      hydrateFromLocalSnapshot(liveSnap);
      if (typeof window !== 'undefined') {
        try {
          window.dispatchEvent(new CustomEvent(AI_WORKSPACE_RELOAD_EVENT));
        } catch {
          // ignore
        }
      }
      return;
    }

    const snap = await loadAllProgress();
    const map: Record<string, ConceptProgressRecord> = {};
    for (const rec of snap.conceptProgress) {
      map[rec.key] = normalizeConceptProgressRecord(rec);
    }
    conceptProgressRef.current = map;
    setConceptProgressMap(map);

    const existingCardMap = new Map<string, StoredFsrsCard>();
    for (const card of snap.fsrsCards) {
      existingCardMap.set(card.id, card);
    }
    for (const course of courses) {
      for (const seeded of buildSeedFsrsCards(course)) {
        const existingCard = existingCardMap.get(seeded.id);
        if (!existingCard) {
          existingCardMap.set(seeded.id, seeded);
        } else if (seeded.cardType === 'concept') {
          existingCardMap.set(
            seeded.id,
            mergeSeededConceptCardPreservingProgress(existingCard, seeded),
          );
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
    const nextLogs = snap.fsrsReviewLogs ?? [];
    allFsrsReviewLogsRef.current = nextLogs;
    setAllFsrsReviewLogs(nextLogs);

    const nextStats = snap.dailyStudyStats ?? [];
    allDailyStudyStatsRef.current = nextStats;
    setAllDailyStudyStats(nextStats);

    const nextReports = snap.studyReports ?? [];
    allStudyReportsRef.current = nextReports;
    setAllStudyReports(nextReports);

    try {
      const [presetSettings, selSettings, macroSettings, aiPresetSettings] = await Promise.all([
        listUserSettings({ kind: FILTER_PRESET_SETTING_KIND }),
        listUserSettings({ kind: SELECTION_ACTION_SETTING_KIND }),
        listUserSettings({ kind: CUSTOM_MACRO_SETTING_KIND }),
        listUserSettings({ kind: 'prompt_preset' }),
      ]);
      const parsed: FilterPresetRecord[] = [];
      for (const setting of presetSettings) {
        try {
          const item = normalizeFilterPreset(JSON.parse(setting.valueJson));
          if (item && !item.isBuiltIn) {
            parsed.push(item);
          }
        } catch {
          // ignore malformed filter preset
        }
      }
      customFilterPresetsRef.current = parsed;
      setCustomFilterPresets(parsed);

      const parsedSel: SelectionActionRecord[] = [];
      for (const setting of selSettings) {
        try {
          const item = normalizeSelectionAction(JSON.parse(setting.valueJson));
          if (item) parsedSel.push(item);
        } catch {
          // ignore
        }
      }
      const mergedSel = mergeSelectionActionsWithDefaults(parsedSel);
      selectionActionsRef.current = mergedSel;
      setSelectionActions(mergedSel);

      const parsedMacros: AiCustomMacroRecord[] = [];
      for (const setting of macroSettings) {
        try {
          const item = normalizeCustomMacro(JSON.parse(setting.valueJson));
          if (item) parsedMacros.push(item);
        } catch {
          // ignore
        }
      }
      parsedMacros.sort((a, b) => a.order - b.order || b.updatedAt - a.updatedAt);
      customMacrosRef.current = parsedMacros;
      setCustomMacros(parsedMacros);

      const parsedAiPresets: AiPromptMode[] = [];
      for (const setting of aiPresetSettings) {
        try {
          const item = normalizeCustomPromptPreset(JSON.parse(setting.valueJson));
          if (item) parsedAiPresets.push(item);
        } catch {
          // ignore
        }
      }
      aiCustomPresetsRef.current = parsedAiPresets;
      setAiCustomPresets(parsedAiPresets);
    } catch {
      // ignore
    }

    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent(AI_WORKSPACE_RELOAD_EVENT));
      } catch {
        // ignore
      }
    }
  }, [courses, hydrateFromLocalSnapshot]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const st = await inspectStoredMountHandle();
      if (cancelled) return;
      setLocalMountStatus(st);
      const hydrated = getLastHydratedLocalSnapshot();
      if (st.mounted && st.localFileOnlyMode && hydrated) {
        hydrateFromLocalSnapshot(hydrated);
      } else {
        await reloadStorage();
      }
    })();
    void requestDurableBrowserStorage().then((granted) => {
      if (!cancelled) setDurableStorageGranted(granted);
    });
    return () => {
      cancelled = true;
    };
  }, [reloadStorage, hydrateFromLocalSnapshot]);

  useEffect(() => {
    const onMountChanged = (evt: Event) => {
      const detail = (evt as CustomEvent<LocalMountStatus | undefined>).detail;
      setLocalMountStatus(detail ?? getLocalMountStatus());
    };
    const onSnapshotHydrate = (evt: Event) => {
      const detail = (evt as CustomEvent<ProgressSnapshot | undefined>).detail;
      if (detail) {
        hydrateFromLocalSnapshot(detail);
      }
    };
    window.addEventListener(LOCAL_MOUNT_CHANGE_EVENT, onMountChanged);
    window.addEventListener(LOCAL_SNAPSHOT_HYDRATE_EVENT, onSnapshotHydrate);
    return () => {
      window.removeEventListener(LOCAL_MOUNT_CHANGE_EVENT, onMountChanged);
      window.removeEventListener(LOCAL_SNAPSHOT_HYDRATE_EVENT, onSnapshotHydrate);
    };
  }, [hydrateFromLocalSnapshot]);

  // BUG-25 FIX: Listen for browser hashchange (back/forward navigation or external hash edits)
  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseHashRoute(activeCourse);
      if (parsed) {
        setRoute(parsed);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [activeCourse]);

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
      const resolvedNext: AppRoute =
        next.view === 'errors' &&
        !shouldShowAcademicExamChrome(activeCourse.meta, activeCourse.exams.length)
          ? { view: 'dashboard' }
          : next;
      setRoute(resolvedNext);
      if (resolvedNext.view === 'module') {
        setPrefs((p) => ({
          ...p,
          lastModuleByCourse: {
            ...(p.lastModuleByCourse ?? {}),
            [activeCourse.meta.id]: resolvedNext.moduleId,
          },
        }));
      }
      if (resolvedNext.view === 'module' && resolvedNext.anchor) {
        requestAnimationFrame(() => {
          setTimeout(() => {
            const el =
              document.getElementById(resolvedNext.anchor!) ||
              document.getElementById(`concept-${resolvedNext.anchor!}`);
            el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 60);
        });
      } else if (resolvedNext.view !== 'module') {
        // Defer scroll-to-top to next animation frame so unmounting ModuleView reads its true scrollY first
        requestAnimationFrame(() => {
          window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
        });
      }
    },
    [activeCourse.meta.id, activeCourse.meta.kbType, activeCourse.exams.length, closeMediaInspector],
  );

  const jumpToCitationSource = useCallback(
    (citation: {
      moduleId: string;
      blockId?: string;
      conceptId?: string;
      label: string;
    }) => {
      if (!citation.moduleId) return;

      // Origin Lock: when chaining multiple [S1] -> [S2] -> [S3] citation jumps from the AI drawer,
      // preserve the user's true initial reading origin so a single click / Alt+Left returns directly
      // to where they started instead of intermediate citation stops.
      if (jumpOriginStackRef.current.length === 0) {
        const splitPane =
          typeof document !== 'undefined'
            ? document.querySelector<HTMLElement>('[data-testid="media-split-content-pane"]')
            : null;
        const scrollContainer: 'window' | 'split' = splitPane ? 'split' : 'window';
        const currentScrollY = splitPane
          ? Math.round(splitPane.scrollTop)
          : typeof window !== 'undefined'
            ? Math.round(window.scrollY)
            : 0;
        const currentMod =
          route.view === 'module'
            ? activeCourse.modules.find((m) => m.meta.id === route.moduleId)
            : undefined;
        const originLabel =
          currentMod?.meta.title.zh ??
          (route.view === 'exam' ? '模拟考场' : route.view === 'dashboard' ? '学习总览' : '原阅读位置');
        const nextStack: JumpOriginEntry[] = [
          { route, scrollY: currentScrollY, scrollContainer, label: originLabel },
        ];
        jumpOriginStackRef.current = nextStack;
        setJumpOriginStack(nextStack);
      }

      const targetBlockId = citation.blockId || citation.conceptId || null;
      setEphemeralRevealBlockId(targetBlockId);

      // Prefer exact `blockId` for non-concept blocks (compare/example/callout/prose/bilingual)
      // so clicking a cited comparison matrix or worked example scrolls directly to that block,
      // not merely its parent concept card.
      const preferBlockAnchor = Boolean(
        citation.blockId && citation.blockId !== citation.conceptId,
      );
      const anchor = preferBlockAnchor
        ? `block-${citation.blockId}`
        : citation.conceptId
          ? `concept-${citation.conceptId}`
          : citation.blockId
            ? `block-${citation.blockId}`
            : undefined;

      navigate({ view: 'module', moduleId: citation.moduleId, anchor });

      if (typeof window !== 'undefined') {
        if (ephemeralFlashTimerRef.current !== null) {
          window.clearTimeout(ephemeralFlashTimerRef.current);
        }
        window.setTimeout(() => {
          const blockEl = citation.blockId
            ? document.getElementById(`block-${citation.blockId}`) ??
              document.querySelector<HTMLElement>(
                `[data-block-id="${CSS.escape(citation.blockId)}"]`,
              )
            : null;
          const conceptEl = citation.conceptId
            ? document.getElementById(`concept-${citation.conceptId}`)
            : null;
          const el = preferBlockAnchor ? blockEl ?? conceptEl : conceptEl ?? blockEl;
          if (el) {
            el.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'center' });
            el.classList.add('ring-2', 'ring-primary', 'ring-offset-2');
            ephemeralFlashTimerRef.current = window.setTimeout(() => {
              el.classList.remove('ring-2', 'ring-primary', 'ring-offset-2');
            }, 2600);
          }
        }, 120);
      }
    },
    [route, activeCourse.modules, navigate],
  );

  const returnToJumpOrigin = useCallback(() => {
    const current = jumpOriginStackRef.current;
    if (current.length === 0) return;
    const [top, ...rest] = current;
    jumpOriginStackRef.current = rest;
    setJumpOriginStack(rest);
    setEphemeralRevealBlockId(null);
    navigate(top.route);
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        if (top.scrollContainer === 'split') {
          const splitPane = document.querySelector<HTMLElement>(
            '[data-testid="media-split-content-pane"]',
          );
          if (splitPane) {
            splitPane.scrollTop = Math.max(0, top.scrollY);
            return;
          }
        }
        window.scrollTo({ top: Math.max(0, top.scrollY), behavior: 'instant' as ScrollBehavior });
      }, 90);
    }
  }, [navigate]);

  const clearJumpOriginStack = useCallback(() => {
    jumpOriginStackRef.current = [];
    setJumpOriginStack([]);
    setEphemeralRevealBlockId(null);
  }, []);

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

  const getConceptFlag = useCallback(
    (conceptId: string): FlagColor | null => {
      const rec = courseConceptProgress[conceptId];
      if (!rec) return null;
      return normalizeFlagColor(rec.flagColor, rec.flagged);
    },
    [courseConceptProgress],
  );

  const isConceptFlagged = useCallback(
    (conceptId: string): boolean => getConceptFlag(conceptId) !== null,
    [getConceptFlag],
  );

  const flaggedConceptIds = useMemo(
    () => orderedCourseConceptIds.filter((cid) => getConceptFlag(cid) !== null),
    [orderedCourseConceptIds, getConceptFlag],
  );

  const flaggedCountByColor = useMemo(() => {
    const counts = createEmptyFlagCounts();
    for (const cid of orderedCourseConceptIds) {
      const color = getConceptFlag(cid);
      if (color) counts[color]++;
    }
    return counts;
  }, [orderedCourseConceptIds, getConceptFlag]);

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

  const getConceptAnnotations = useCallback(
    (conceptId: string): ConceptAnnotationRecord[] =>
      courseConceptProgress[conceptId]?.annotations ?? [],
    [courseConceptProgress],
  );

  const bumpDailyStudyStat = useCallback(
    async (
      deltas: Partial<
        Pick<
          DailyStudyStatRecord,
          | 'fsrsReviewed'
          | 'fsrsPassed'
          | 'fsrsAgain'
          | 'examQuestions'
          | 'examCorrect'
          | 'aiTurns'
          | 'annotationsAdded'
          | 'conceptsAssessed'
          | 'activeDurationSec'
        >
      >,
      options?: { skipSync?: boolean },
    ) => {
      const courseId = activeCourse.meta.id;
      const date = getLocalDateKey();
      const key = `${courseId}:${date}`;
      const existing = allDailyStudyStatsRef.current.find((s) => s.key === key);
      const updated: DailyStudyStatRecord = {
        key,
        courseId,
        date,
        fsrsReviewed: (existing?.fsrsReviewed ?? 0) + (deltas.fsrsReviewed ?? 0),
        fsrsPassed: (existing?.fsrsPassed ?? 0) + (deltas.fsrsPassed ?? 0),
        fsrsAgain: (existing?.fsrsAgain ?? 0) + (deltas.fsrsAgain ?? 0),
        examQuestions: (existing?.examQuestions ?? 0) + (deltas.examQuestions ?? 0),
        examCorrect: (existing?.examCorrect ?? 0) + (deltas.examCorrect ?? 0),
        aiTurns: (existing?.aiTurns ?? 0) + (deltas.aiTurns ?? 0),
        annotationsAdded: (existing?.annotationsAdded ?? 0) + (deltas.annotationsAdded ?? 0),
        conceptsAssessed: (existing?.conceptsAssessed ?? 0) + (deltas.conceptsAssessed ?? 0),
        activeDurationSec: (existing?.activeDurationSec ?? 0) + (deltas.activeDurationSec ?? 0),
        updatedAt: new Date().toISOString(),
      };
      const nextList = existing
        ? allDailyStudyStatsRef.current.map((s) => (s.key === key ? updated : s))
        : [...allDailyStudyStatsRef.current, updated];
      allDailyStudyStatsRef.current = nextList;
      setAllDailyStudyStats(nextList);
      if (!isLocalFileOnlyActive()) {
        await upsertDailyStudyStat(updated);
      }
      if (!options?.skipSync) {
        void syncToBoundFile();
      }
    },
    [activeCourse.meta.id],
  );

  // Effective study-time heartbeat: increments activeDurationSec every 60s ONLY when tab is
  // visible and user interacted within the last 90s.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const markActive = () => {
      lastActivityAtRef.current = Date.now();
    };
    window.addEventListener('pointerdown', markActive, { passive: true });
    window.addEventListener('keydown', markActive, { passive: true });
    window.addEventListener('scroll', markActive, { passive: true });
    window.addEventListener('touchstart', markActive, { passive: true });

    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastActivityAtRef.current > 90_000) return;
      void bumpDailyStudyStat({ activeDurationSec: 60 }, { skipSync: true });
    }, 60_000);

    return () => {
      window.removeEventListener('pointerdown', markActive);
      window.removeEventListener('keydown', markActive);
      window.removeEventListener('scroll', markActive);
      window.removeEventListener('touchstart', markActive);
      window.clearInterval(intervalId);
    };
  }, [bumpDailyStudyStat]);

  const preserveConceptProgressExtras = (
    source?: ConceptProgressRecord,
  ): Pick<
    ConceptProgressRecord,
    | 'flaggedAt'
    | 'deletedAnnotationIds'
    | 'aiAskCount'
    | 'lastAiAskedAt'
    | 'weaknessSignals'
    | 'deletedWeaknessSignalIds'
  > => ({
    ...(source?.flaggedAt ? { flaggedAt: source.flaggedAt } : {}),
    ...(source?.deletedAnnotationIds && source.deletedAnnotationIds.length > 0
      ? { deletedAnnotationIds: source.deletedAnnotationIds }
      : {}),
    ...(source?.aiAskCount !== undefined ? { aiAskCount: source.aiAskCount } : {}),
    ...(source?.lastAiAskedAt !== undefined ? { lastAiAskedAt: source.lastAiAskedAt } : {}),
    ...(source?.weaknessSignals && source.weaknessSignals.length > 0
      ? { weaknessSignals: source.weaknessSignals }
      : {}),
    ...(source?.deletedWeaknessSignalIds && source.deletedWeaknessSignalIds.length > 0
      ? { deletedWeaknessSignalIds: source.deletedWeaknessSignalIds }
      : {}),
  });

  const setConceptMastery = useCallback(
    async (conceptId: string, rawStatus: MasteryStatus) => {
      const status = normalizeMasteryStatus(rawStatus);
      const key = `${activeCourse.meta.id}:${conceptId}`;
      const existing = conceptProgressRef.current[key];
      const prevStatus = normalizeMasteryStatus(existing?.status);
      const existingFlag = existing
        ? normalizeFlagColor(existing.flagColor, existing.flagged)
        : null;
      const rec: ConceptProgressRecord = {
        key,
        courseId: activeCourse.meta.id,
        conceptId,
        status,
        note: existing?.note ?? '',
        flagColor: existingFlag,
        flagged: Boolean(existingFlag),
        ...(existing?.annotations && existing.annotations.length > 0
          ? { annotations: existing.annotations }
          : {}),
        ...preserveConceptProgressExtras(existing),
        updatedAt: new Date().toISOString(),
      };
      // BUG-01 FIX: Synchronously update ref BEFORE setState & syncToBoundFile
      const nextMap = { ...conceptProgressRef.current, [key]: rec };
      conceptProgressRef.current = nextMap;
      setConceptProgressMap(nextMap);
      if (!isLocalFileOnlyActive()) {
        await upsertConceptProgress(rec);
      }
      if (status !== 'unassessed' && status !== prevStatus) {
        void bumpDailyStudyStat({ conceptsAssessed: 1 }, { skipSync: true });
      }
      void syncToBoundFile();
    },
    [activeCourse.meta.id, bumpDailyStudyStat],
  );

  const setConceptNote = useCallback(
    async (conceptId: string, note: string) => {
      const key = `${activeCourse.meta.id}:${conceptId}`;
      const existing = conceptProgressRef.current[key];
      const existingFlag = existing
        ? normalizeFlagColor(existing.flagColor, existing.flagged)
        : null;
      const rec: ConceptProgressRecord = {
        key,
        courseId: activeCourse.meta.id,
        conceptId,
        status: normalizeMasteryStatus(existing?.status),
        note,
        flagColor: existingFlag,
        flagged: Boolean(existingFlag),
        ...(existing?.annotations && existing.annotations.length > 0
          ? { annotations: existing.annotations }
          : {}),
        ...preserveConceptProgressExtras(existing),
        updatedAt: new Date().toISOString(),
      };
      const nextMap = { ...conceptProgressRef.current, [key]: rec };
      conceptProgressRef.current = nextMap;
      setConceptProgressMap(nextMap);
      if (!isLocalFileOnlyActive()) {
        await upsertConceptProgress(rec);
      }
      void syncToBoundFile();
    },
    [activeCourse.meta.id],
  );

  const setConceptFlag = useCallback(
    async (conceptId: string, color: FlagColor | null) => {
      const normalizedColor = color === null ? null : normalizeFlagColor(color);
      if (normalizedColor) {
        setLastUsedFlagColor(normalizedColor);
        try {
          localStorage.setItem(LAST_FLAG_COLOR_KEY, normalizedColor);
        } catch {
          // ignore
        }
      }
      const nowIso = new Date().toISOString();
      const key = `${activeCourse.meta.id}:${conceptId}`;
      const existing = conceptProgressRef.current[key];
      const extras = preserveConceptProgressExtras(existing);
      if (!normalizedColor) {
        delete extras.flaggedAt;
      }
      const rec: ConceptProgressRecord = {
        key,
        courseId: activeCourse.meta.id,
        conceptId,
        status: normalizeMasteryStatus(existing?.status),
        note: existing?.note ?? '',
        flagColor: normalizedColor,
        flagged: Boolean(normalizedColor),
        ...(existing?.annotations && existing.annotations.length > 0
          ? { annotations: existing.annotations }
          : {}),
        ...extras,
        ...(normalizedColor ? { flaggedAt: nowIso } : {}),
        updatedAt: nowIso,
      };
      const nextMap = { ...conceptProgressRef.current, [key]: rec };
      conceptProgressRef.current = nextMap;
      setConceptProgressMap(nextMap);
      const isEn = uiLocaleRef.current === 'en';
      showToast(
        normalizedColor
          ? isEn
            ? `Flagged: ${FLAG_META[normalizedColor].enLabel}`
            : `已标记${FLAG_META[normalizedColor].label}`
          : isEn
            ? 'Flag removed'
            : '已取消标旗',
      );
      if (!isLocalFileOnlyActive()) {
        await upsertConceptProgress(rec);
      }
      void syncToBoundFile();
    },
    [activeCourse.meta.id, showToast],
  );

  const addConceptAnnotation = useCallback(
    async (
      conceptId: string,
      ann: NewConceptAnnotationInput,
    ): Promise<ConceptAnnotationRecord> => {
      const nowIso = new Date().toISOString();
      const rawRecord: ConceptAnnotationRecord = {
        id:
          ann.id?.trim() ||
          `ann-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        quote: ann.quote,
        question: ann.question,
        answerExcerpt: ann.answerExcerpt,
        sourceThreadId: ann.sourceThreadId,
        createdAt: ann.createdAt || nowIso,
      };
      const normalized = normalizeConceptAnnotationRecord(rawRecord);
      if (!normalized) {
        throw new Error('Invalid ConceptAnnotationRecord: answerExcerpt is required');
      }

      const key = `${activeCourse.meta.id}:${conceptId}`;
      const existing = conceptProgressRef.current[key];
      const existingFlag = existing
        ? normalizeFlagColor(existing.flagColor, existing.flagged)
        : null;
      const nextAnns = [
        ...(existing?.annotations ?? []).filter((a) => a.id !== normalized.id),
        normalized,
      ];
      const extras = preserveConceptProgressExtras(existing);
      if (extras.deletedAnnotationIds) {
        const filteredTomb = extras.deletedAnnotationIds.filter((tid) => tid !== normalized.id);
        if (filteredTomb.length > 0) extras.deletedAnnotationIds = filteredTomb;
        else delete extras.deletedAnnotationIds;
      }
      const rec: ConceptProgressRecord = {
        key,
        courseId: activeCourse.meta.id,
        conceptId,
        status: normalizeMasteryStatus(existing?.status),
        note: existing?.note ?? '',
        flagColor: existingFlag,
        flagged: Boolean(existingFlag),
        annotations: nextAnns,
        ...extras,
        updatedAt: nowIso,
      };
      const nextMap = { ...conceptProgressRef.current, [key]: rec };
      conceptProgressRef.current = nextMap;
      setConceptProgressMap(nextMap);
      const isEn = uiLocaleRef.current === 'en';
      const conceptTitle = isEn
        ? activeCourse.concepts[conceptId]?.concept.titleEn
        : activeCourse.concepts[conceptId]?.concept.titleZh;
      showToast(
        conceptTitle
          ? isEn
            ? `Annotated on "${conceptTitle}"`
            : `已批注至「${conceptTitle}」`
          : isEn
            ? 'Annotation saved to concept card'
            : '已保存批注到知识卡',
      );
      if (!isLocalFileOnlyActive()) {
        await upsertConceptProgress(rec);
      }
      void bumpDailyStudyStat({ annotationsAdded: 1 }, { skipSync: true });
      void syncToBoundFile();
      return normalized;
    },
    [activeCourse.meta.id, activeCourse.concepts, bumpDailyStudyStat, showToast],
  );

  const updateConceptAnnotation = useCallback(
    async (conceptId: string, annId: string, patch: ConceptAnnotationPatch) => {
      const key = `${activeCourse.meta.id}:${conceptId}`;
      const existing = conceptProgressRef.current[key];
      if (!existing?.annotations || existing.annotations.length === 0) return;

      const updatedAnns = existing.annotations
        .map((item) => {
          if (item.id !== annId) return item;
          return normalizeConceptAnnotationRecord({
            ...item,
            ...patch,
          });
        })
        .filter((a): a is ConceptAnnotationRecord => a !== null);

      const nowIso = new Date().toISOString();
      const updatedRec: ConceptProgressRecord = {
        ...existing,
        updatedAt: nowIso,
      };
      if (updatedAnns.length > 0) {
        updatedRec.annotations = updatedAnns;
      } else {
        delete updatedRec.annotations;
      }

      const nextMap = { ...conceptProgressRef.current, [key]: updatedRec };
      conceptProgressRef.current = nextMap;
      setConceptProgressMap(nextMap);
      if (!isLocalFileOnlyActive()) {
        await upsertConceptProgress(updatedRec);
      }
      void syncToBoundFile();
    },
    [activeCourse.meta.id],
  );

  const deleteConceptAnnotation = useCallback(
    async (conceptId: string, annId: string) => {
      const key = `${activeCourse.meta.id}:${conceptId}`;
      const existing = conceptProgressRef.current[key];
      if (!existing?.annotations || existing.annotations.length === 0) return;

      const remaining = existing.annotations.filter((a) => a.id !== annId);
      // BUG-06 FIX: Record tombstone ID so deleted annotation never resurrects on sync/import merge
      const nextTombstones = Array.from(
        new Set([...(existing.deletedAnnotationIds ?? []), annId]),
      ).slice(-128);
      const updatedRec: ConceptProgressRecord = {
        ...existing,
        deletedAnnotationIds: nextTombstones,
        updatedAt: new Date().toISOString(),
      };
      if (remaining.length > 0) {
        updatedRec.annotations = remaining;
      } else {
        delete updatedRec.annotations;
      }

      const nextMap = { ...conceptProgressRef.current, [key]: updatedRec };
      conceptProgressRef.current = nextMap;
      setConceptProgressMap(nextMap);
      showToast(uiLocaleRef.current === 'en' ? 'Annotation deleted' : '已删除批注');
      if (!isLocalFileOnlyActive()) {
        await upsertConceptProgress(updatedRec);
      }
      void syncToBoundFile();
    },
    [activeCourse.meta.id, showToast],
  );

  const toggleConceptFlag = useCallback(
    async (conceptId: string) => {
      const key = `${activeCourse.meta.id}:${conceptId}`;
      const existing = conceptProgressRef.current[key];
      const currentColor = existing
        ? normalizeFlagColor(existing.flagColor, existing.flagged)
        : null;
      await setConceptFlag(conceptId, currentColor ? null : lastUsedFlagColor);
    },
    [activeCourse.meta.id, lastUsedFlagColor, setConceptFlag],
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

      const nextAddedAtByConcept: Record<string, string> = {
        ...(target.addedAtByConcept ?? {}),
      };
      if (exists) {
        delete nextAddedAtByConcept[conceptId];
      } else {
        nextAddedAtByConcept[conceptId] = nowIso;
      }

      const updated: ConceptCollectionRecord = {
        ...target,
        conceptIds: nextConceptIds,
        ...(Object.keys(nextAddedAtByConcept).length > 0
          ? { addedAtByConcept: nextAddedAtByConcept }
          : {}),
        updatedAt: nowIso,
      };
      if (Object.keys(nextAddedAtByConcept).length === 0) {
        delete updated.addedAtByConcept;
      }

      const nextList = currentList.some((c) => c.id === updated.id)
        ? currentList.map((c) => (c.id === updated.id ? updated : c))
        : [...currentList, updated];

      collectionsRef.current = nextList;
      setAllCollections(nextList);
      const isEn = uiLocaleRef.current === 'en';
      showToast(
        exists
          ? isEn
            ? `Removed from "${updated.name}"`
            : `已移出「${updated.name}」`
          : isEn
            ? `Saved to "${updated.name}"`
            : `已收藏至「${updated.name}」`,
      );
      if (!isLocalFileOnlyActive()) {
        await upsertCollection(updated);
      }
      void syncToBoundFile();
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
      if (!isLocalFileOnlyActive()) {
        await upsertCollection(record);
      }
      void syncToBoundFile();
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
      if (!isLocalFileOnlyActive()) {
        await upsertCollection(updated);
      }
      void syncToBoundFile();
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
      if (!isLocalFileOnlyActive()) {
        await deleteCollectionRecord(collectionId);
      }
      void syncToBoundFile();
    },
    [activeCourse.meta.id, showToast],
  );

  const courseFsrsCards = useMemo(
    () => allFsrsCards.filter((c) => c.courseId === activeCourse.meta.id),
    [allFsrsCards, activeCourse.meta.id],
  );

  const dueFsrsCards = useMemo(() => {
    const now = Date.now();
    const todayYmd = getLocalYmd(now);
    return sortFsrsQueueByUrgency(
      courseFsrsCards.filter((c) => {
        if (c.suspended ?? c.paused) return false;
        if (c.buriedUntilDate && c.buriedUntilDate >= todayYmd) return false;
        const shortTermDue =
          typeof c.learningDueAt === 'number' && Number.isFinite(c.learningDueAt) && c.learningDueAt <= now;
        return c.dueAt <= now || shortTermDue;
      }),
      now,
    );
  }, [courseFsrsCards]);

  const courseFsrsReviewLogs = useMemo(
    () => allFsrsReviewLogs.filter((l) => l.courseId === activeCourse.meta.id),
    [allFsrsReviewLogs, activeCourse.meta.id],
  );

  const courseDailyStudyStats = useMemo(
    () => allDailyStudyStats.filter((s) => s.courseId === activeCourse.meta.id),
    [allDailyStudyStats, activeCourse.meta.id],
  );

  const courseStudyReports = useMemo(
    () => allStudyReports.filter((r) => r.courseId === activeCourse.meta.id),
    [allStudyReports, activeCourse.meta.id],
  );

  const rateFsrsCard = useCallback(
    async (
      cardId: string,
      grade: ReviewGradeKey,
      durationMs?: number,
      options?: {
        requestRetention?: number;
        learningStepsMinutes?: number[];
        leechThreshold?: number;
        buryRelatedClozeSiblings?: boolean;
        todayYmd?: string;
      },
    ): Promise<FsrsUndoEntry | null> => {
      const target = allFsrsCardsRef.current.find((c) => c.id === cardId);
      if (!target) return null;
      const previousCardSnapshot: StoredFsrsCard = { ...target };
      const now = new Date();
      const nowMs = now.getTime();
      const nowIso = now.toISOString();
      const prevCard = deserializeCard(target.cardJson);
      const prevQueueState = getCardQueueState(target.cardJson);
      const stateBefore = Number(prevCard.state ?? 0);
      const nextCard = applyFsrsGrade(prevCard, grade, now, options?.requestRetention);

      const isPass = grade !== 'again';
      const nextConsecutivePassCount = isPass ? (target.consecutivePassCount ?? 0) + 1 : 0;
      const shouldAutoCool = (target.priorityBoost ?? 0) > 0 && nextConsecutivePassCount >= 2;
      const leechThreshold = options?.leechThreshold ?? 4;
      const nextLeechFlagged = Boolean(target.leechFlagged || nextCard.lapses >= leechThreshold);
      const shortTermDueAt = computeShortTermLearningDueAt(
        grade,
        prevQueueState,
        nextCard.due.getTime(),
        nowMs,
        options?.learningStepsMinutes,
      );

      const updated: StoredFsrsCard = {
        ...target,
        dueAt: nextCard.due.getTime(),
        learningDueAt: shortTermDueAt,
        reps: nextCard.reps,
        lapses: nextCard.lapses,
        cardJson: serializeCard(nextCard),
        consecutivePassCount: nextConsecutivePassCount,
        leechFlagged: nextLeechFlagged || undefined,
        ...(shouldAutoCool
          ? {
              priorityBoost: 0 as const,
              boostReasons: undefined,
              boostUpdatedAt: nowIso,
            }
          : {}),
        updatedAt: nowIso,
      };
      if (shouldAutoCool) {
        delete updated.boostReasons;
      }

      // Optional Anki-style sibling bury for same-concept cloze cards
      const buriedSiblingSnapshots: Array<{ id: string; previousBuriedUntilDate?: string }> = [];
      const todayYmd = options?.todayYmd ?? getLocalYmd(nowMs);
      let nextFsrsList = allFsrsCardsRef.current.map((c) => (c.id === cardId ? updated : c));
      if (options?.buryRelatedClozeSiblings && target.cardType === 'cloze' && target.conceptId) {
        const siblingsToUpdate: StoredFsrsCard[] = [];
        nextFsrsList = nextFsrsList.map((c) => {
          if (
            c.id !== cardId &&
            c.courseId === target.courseId &&
            c.cardType === 'cloze' &&
            c.conceptId === target.conceptId &&
            (!c.buriedUntilDate || c.buriedUntilDate < todayYmd)
          ) {
            buriedSiblingSnapshots.push({ id: c.id, previousBuriedUntilDate: c.buriedUntilDate });
            const buriedCard: StoredFsrsCard = {
              ...c,
              buriedUntilDate: todayYmd,
              updatedAt: nowIso,
            };
            siblingsToUpdate.push(buriedCard);
            return buriedCard;
          }
          return c;
        });
        if (!isLocalFileOnlyActive()) {
          for (const sib of siblingsToUpdate) {
            await upsertFsrsCard(sib);
          }
        }
      }

      // BUG-01 FIX: Synchronously update ref BEFORE setState & syncToBoundFile
      allFsrsCardsRef.current = nextFsrsList;
      setAllFsrsCards(nextFsrsList);
      if (!isLocalFileOnlyActive()) {
        await upsertFsrsCard(updated);
      }

      // Auto-cooling resolves active ai_* weakness signals on the linked concept
      if (shouldAutoCool && target.conceptId) {
        const progressKey = `${target.courseId}:${target.conceptId}`;
        const existingRec = conceptProgressRef.current[progressKey];
        if (existingRec?.weaknessSignals && existingRec.weaknessSignals.length > 0) {
          let changed = false;
          const cooledSignals = existingRec.weaknessSignals.map((sig) => {
            if (
              !sig.resolvedAt &&
              (sig.source === 'ai_misconception' || sig.source === 'ai_repeat_ask')
            ) {
              changed = true;
              return { ...sig, resolvedAt: nowIso };
            }
            return sig;
          });
          if (changed) {
            const nextRec: ConceptProgressRecord = {
              ...existingRec,
              weaknessSignals: cooledSignals,
              updatedAt: nowIso,
            };
            conceptProgressRef.current = { ...conceptProgressRef.current, [progressKey]: nextRec };
            setConceptProgressMap((prev) => ({ ...prev, [progressKey]: nextRec }));
            if (!isLocalFileOnlyActive()) {
              await upsertConceptProgress(nextRec);
            }
          }
        }
      }

      const clampedDurationMs =
        typeof durationMs === 'number' && Number.isFinite(durationMs)
          ? Math.min(120_000, Math.max(0, Math.round(durationMs)))
          : 0;
      const prevReviewMs =
        prevCard.last_review instanceof Date
          ? prevCard.last_review.getTime()
          : prevCard.last_review
            ? Date.parse(String(prevCard.last_review))
            : NaN;
      const elapsedDays = Number.isFinite(prevReviewMs)
        ? Math.max(0, Math.round(((nowMs - prevReviewMs) / 86_400_000) * 100) / 100)
        : 0;
      const logRecord: FsrsReviewLogRecord = {
        id: `${target.courseId}:${target.id}:${nowMs}`,
        courseId: target.courseId,
        cardId: target.id,
        conceptId: target.conceptId,
        ...(target.moduleId ? { moduleId: target.moduleId } : {}),
        rating: grade,
        stateBefore: Number.isFinite(stateBefore) ? Math.min(3, Math.max(0, Math.round(stateBefore))) : 0,
        stabilityAfter: Number.isFinite(nextCard.stability) ? nextCard.stability : 0,
        difficultyAfter: Number.isFinite(nextCard.difficulty) ? nextCard.difficulty : 0,
        elapsedDays,
        scheduledDays: Number.isFinite(nextCard.scheduled_days) ? nextCard.scheduled_days : 0,
        durationMs: clampedDurationMs,
        reviewedAt: nowMs,
      };
      const nextLogs = [logRecord, ...allFsrsReviewLogsRef.current];
      allFsrsReviewLogsRef.current = nextLogs;
      setAllFsrsReviewLogs(nextLogs);
      if (!isLocalFileOnlyActive()) {
        await appendFsrsReviewLog(logRecord);
      }

      await bumpDailyStudyStat(
        {
          fsrsReviewed: 1,
          fsrsPassed: isPass ? 1 : 0,
          fsrsAgain: isPass ? 0 : 1,
        },
        { skipSync: true },
      );

      void syncToBoundFile();
      return {
        cardId: target.id,
        previousCard: previousCardSnapshot,
        reviewLogId: logRecord.id,
        wasNewCard: prevQueueState === 'new',
        buriedSiblingSnapshots,
        createdAt: nowMs,
      };
    },
    [bumpDailyStudyStat],
  );

  const undoFsrsRating = useCallback(async (entry: FsrsUndoEntry): Promise<boolean> => {
    const siblingMap = new Map(
      entry.buriedSiblingSnapshots.map((s) => [s.id, s.previousBuriedUntilDate]),
    );
    let restored = false;
    const cardsToPersist: StoredFsrsCard[] = [];
    const nextFsrsList = allFsrsCardsRef.current.map((c) => {
      if (c.id === entry.cardId) {
        restored = true;
        cardsToPersist.push(entry.previousCard);
        return entry.previousCard;
      }
      if (siblingMap.has(c.id)) {
        const restoredSib: StoredFsrsCard = {
          ...c,
          buriedUntilDate: siblingMap.get(c.id),
        };
        cardsToPersist.push(restoredSib);
        return restoredSib;
      }
      return c;
    });
    if (!restored) return false;
    allFsrsCardsRef.current = nextFsrsList;
    setAllFsrsCards(nextFsrsList);
    if (!isLocalFileOnlyActive()) {
      for (const card of cardsToPersist) {
        await upsertFsrsCard(card);
      }
    }
    if (entry.reviewLogId) {
      const nextLogs = allFsrsReviewLogsRef.current.filter((l) => l.id !== entry.reviewLogId);
      allFsrsReviewLogsRef.current = nextLogs;
      setAllFsrsReviewLogs(nextLogs);
      if (!isLocalFileOnlyActive()) {
        await deleteFsrsReviewLogById(entry.reviewLogId).catch(() => undefined);
      }
    }
    void syncToBoundFile();
    return true;
  }, []);

  const updateFsrsCardMeta = useCallback(
    async (
      cardId: string,
      patch: Partial<
        Pick<
          StoredFsrsCard,
          | 'title'
          | 'frontHtml'
          | 'backHtml'
          | 'paused'
          | 'suspended'
          | 'flagColor'
          | 'starred'
          | 'deckTags'
          | 'buriedUntilDate'
          | 'userMnemonic'
          | 'leechFlagged'
          | 'priorityBoost'
          | 'boostReasons'
          | 'learningDueAt'
        >
      >,
    ) => {
      const target = allFsrsCardsRef.current.find((c) => c.id === cardId);
      if (!target) return;
      const nextSuspended =
        patch.suspended !== undefined
          ? patch.suspended
          : patch.paused !== undefined
            ? patch.paused
            : undefined;
      const updated: StoredFsrsCard = {
        ...target,
        ...patch,
        ...(patch.title !== undefined ? { title: patch.title.trim().slice(0, 120) } : {}),
        ...(nextSuspended !== undefined
          ? {
              suspended: nextSuspended || undefined,
              paused: nextSuspended || undefined,
            }
          : {}),
        updatedAt: new Date().toISOString(),
      };
      const nextFsrs = allFsrsCardsRef.current.map((c) => (c.id === cardId ? updated : c));
      allFsrsCardsRef.current = nextFsrs;
      setAllFsrsCards(nextFsrs);
      if (!isLocalFileOnlyActive()) {
        await upsertFsrsCard(updated);
      }
      void syncToBoundFile();
    },
    [],
  );

  const recordAiConceptAsk = useCallback(
    async (conceptIds: string[]) => {
      const courseId = activeCourse.meta.id;
      const nowIso = new Date().toISOString();
      const validIds = Array.from(
        new Set(
          conceptIds
            .map((id) => (typeof id === 'string' ? id.trim() : ''))
            .filter((id) => id.length > 0 && Boolean(activeCourse.concepts[id])),
        ),
      );

      const updatedRecords: ConceptProgressRecord[] = [];
      for (const conceptId of validIds) {
        const key = `${courseId}:${conceptId}`;
        const existing = conceptProgressRef.current[key];
        const existingFlag = existing
          ? normalizeFlagColor(existing.flagColor, existing.flagged)
          : null;
        const nextRec: ConceptProgressRecord = {
          key,
          courseId,
          conceptId,
          status: normalizeMasteryStatus(existing?.status),
          note: existing?.note ?? '',
          flagColor: existingFlag,
          flagged: Boolean(existingFlag),
          ...(existing?.annotations && existing.annotations.length > 0
            ? { annotations: existing.annotations }
            : {}),
          ...(existing?.weaknessSignals && existing.weaknessSignals.length > 0
            ? { weaknessSignals: existing.weaknessSignals }
            : {}),
          aiAskCount: (existing?.aiAskCount ?? 0) + 1,
          lastAiAskedAt: nowIso,
          updatedAt: nowIso,
        };
        conceptProgressRef.current = { ...conceptProgressRef.current, [key]: nextRec };
        updatedRecords.push(nextRec);
      }

      if (updatedRecords.length > 0) {
        setConceptProgressMap((prev) => {
          const next = { ...prev };
          for (const rec of updatedRecords) next[rec.key] = rec;
          return next;
        });
        if (!isLocalFileOnlyActive()) {
          await Promise.all(updatedRecords.map((rec) => upsertConceptProgress(rec)));
        }
      }

      await bumpDailyStudyStat({ aiTurns: 1 }, { skipSync: true });
      void syncToBoundFile();
    },
    [activeCourse.meta.id, activeCourse.concepts, bumpDailyStudyStat],
  );

  const markConceptWeakness = useCallback(
    async (
      conceptId: string,
      options: {
        source: ConceptWeaknessSource;
        reason: string;
        boostFsrs?: boolean;
        boostLevel?: 1 | 2 | 3;
        lowerMasteryTo2?: boolean;
      },
    ) => {
      const courseId = activeCourse.meta.id;
      const key = `${courseId}:${conceptId}`;
      const nowIso = new Date().toISOString();
      const existing = conceptProgressRef.current[key];
      const existingFlag = existing
        ? normalizeFlagColor(existing.flagColor, existing.flagged)
        : null;
      const currentStatus = normalizeMasteryStatus(existing?.status);
      const nextStatus: MasteryStatus =
        options.lowerMasteryTo2 && currentStatus !== 'level_1'
          ? 'level_2'
          : currentStatus;

      const reasonClean = options.reason.trim().slice(0, 300) || '标记为薄弱知识点';
      const newSignal: ConceptWeaknessSignal = {
        id: `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        source: options.source,
        reason: reasonClean,
        createdAt: nowIso,
      };
      const prevSignals = existing?.weaknessSignals ?? [];
      const hasSameActive = prevSignals.some(
        (s) => !s.resolvedAt && s.source === newSignal.source && s.reason === newSignal.reason,
      );
      const nextSignals = hasSameActive ? prevSignals : [...prevSignals, newSignal];

      const nextRec: ConceptProgressRecord = {
        key,
        courseId,
        conceptId,
        status: nextStatus,
        note: existing?.note ?? '',
        flagColor: existingFlag,
        flagged: Boolean(existingFlag),
        ...(existing?.annotations && existing.annotations.length > 0
          ? { annotations: existing.annotations }
          : {}),
        ...(existing?.aiAskCount !== undefined ? { aiAskCount: existing.aiAskCount } : {}),
        ...(existing?.lastAiAskedAt !== undefined ? { lastAiAskedAt: existing.lastAiAskedAt } : {}),
        weaknessSignals: nextSignals,
        updatedAt: nowIso,
      };
      conceptProgressRef.current = { ...conceptProgressRef.current, [key]: nextRec };
      setConceptProgressMap((prev) => ({ ...prev, [key]: nextRec }));
      if (!isLocalFileOnlyActive()) {
        await upsertConceptProgress(nextRec);
      }

      if (options.boostFsrs) {
        const boostLevel = (options.boostLevel ?? 2) as 1 | 2 | 3;
        const touchedCards: StoredFsrsCard[] = [];
        const nextCards = allFsrsCardsRef.current.map((card) => {
          if (card.courseId !== courseId || card.conceptId !== conceptId) return card;
          const prevBoost = card.priorityBoost ?? 0;
          const nextBoost = Math.max(prevBoost, boostLevel) as 0 | 1 | 2 | 3;
          const mergedReasons = Array.from(
            new Set([reasonClean, ...(card.boostReasons ?? [])].filter(Boolean)),
          ).slice(0, 5);
          // Cooldown protection: only reset consecutivePassCount when boost tier rises or a fresh wrong_item arrives
          const shouldResetCooldown =
            nextBoost > prevBoost || options.source === 'wrong_item';
          const updatedCard: StoredFsrsCard = {
            ...card,
            priorityBoost: nextBoost,
            boostReasons: mergedReasons,
            boostUpdatedAt: nowIso,
            consecutivePassCount: shouldResetCooldown ? 0 : (card.consecutivePassCount ?? 0),
            updatedAt: nowIso,
          };
          touchedCards.push(updatedCard);
          return updatedCard;
        });
        if (touchedCards.length > 0) {
          allFsrsCardsRef.current = nextCards;
          setAllFsrsCards(nextCards);
          if (!isLocalFileOnlyActive()) {
            await Promise.all(touchedCards.map((c) => upsertFsrsCard(c)));
          }
        }
      }

      void syncToBoundFile();
    },
    [activeCourse.meta.id],
  );

  const resolveConceptWeakness = useCallback(
    async (conceptId: string) => {
      const courseId = activeCourse.meta.id;
      const key = `${courseId}:${conceptId}`;
      const nowIso = new Date().toISOString();
      const existing = conceptProgressRef.current[key];
      if (existing?.weaknessSignals && existing.weaknessSignals.length > 0) {
        const resolvedSignals = existing.weaknessSignals.map((s) =>
          s.resolvedAt ? s : { ...s, resolvedAt: nowIso },
        );
        const nextRec: ConceptProgressRecord = {
          ...existing,
          weaknessSignals: resolvedSignals,
          updatedAt: nowIso,
        };
        conceptProgressRef.current = { ...conceptProgressRef.current, [key]: nextRec };
        setConceptProgressMap((prev) => ({ ...prev, [key]: nextRec }));
        if (!isLocalFileOnlyActive()) {
          await upsertConceptProgress(nextRec);
        }
      }

      const touchedCards: StoredFsrsCard[] = [];
      const nextCards = allFsrsCardsRef.current.map((card) => {
        if (card.courseId !== courseId || card.conceptId !== conceptId) return card;
        if (
          !(card.priorityBoost && card.priorityBoost > 0) &&
          !(card.boostReasons && card.boostReasons.length > 0)
        ) {
          return card;
        }
        const updatedCard: StoredFsrsCard = {
          ...card,
          priorityBoost: 0,
          boostUpdatedAt: nowIso,
          updatedAt: nowIso,
        };
        delete updatedCard.boostReasons;
        touchedCards.push(updatedCard);
        return updatedCard;
      });
      if (touchedCards.length > 0) {
        allFsrsCardsRef.current = nextCards;
        setAllFsrsCards(nextCards);
        if (!isLocalFileOnlyActive()) {
          await Promise.all(touchedCards.map((c) => upsertFsrsCard(c)));
        }
      }

      void syncToBoundFile();
    },
    [activeCourse.meta.id],
  );

  const saveStudyReport = useCallback(
    async (
      report: Omit<StudyReportRecord, 'id' | 'courseId' | 'createdAt'>,
    ): Promise<StudyReportRecord> => {
      const now = Date.now();
      const record: StudyReportRecord = {
        ...report,
        id: `rep-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        courseId: activeCourse.meta.id,
        createdAt: now,
      };
      const nextList = [record, ...allStudyReportsRef.current.filter((r) => r.id !== record.id)];
      allStudyReportsRef.current = nextList;
      setAllStudyReports(nextList);
      if (!isLocalFileOnlyActive()) {
        await upsertStudyReport(record);
      }
      void syncToBoundFile();
      return record;
    },
    [activeCourse.meta.id],
  );

  const deleteStudyReport = useCallback(async (id: string) => {
    const nextList = allStudyReportsRef.current.filter((r) => r.id !== id);
    allStudyReportsRef.current = nextList;
    setAllStudyReports(nextList);
    if (!isLocalFileOnlyActive()) {
      await deleteStudyReportRecord(id);
    }
    void syncToBoundFile();
  }, []);

  const pruneOldAnalyticsLogs = useCallback(
    async (keepDays = 180): Promise<number> => {
      const courseId = activeCourse.meta.id;
      const safeDays = Math.max(1, Math.floor(Number.isFinite(keepDays) ? keepDays : 180));
      const cutoffMs = Date.now() - safeDays * 86_400_000;
      const prev = allFsrsReviewLogsRef.current;
      const kept = prev.filter((r) => !(r.courseId === courseId && r.reviewedAt < cutoffMs));
      const removedLocal = prev.length - kept.length;
      if (removedLocal > 0) {
        allFsrsReviewLogsRef.current = kept;
        setAllFsrsReviewLogs(kept);
      }
      if (!isLocalFileOnlyActive()) {
        const removedDb = await pruneOldFsrsReviewLogs(courseId, safeDays);
        void syncToBoundFile();
        return Math.max(removedLocal, removedDb);
      }
      if (removedLocal > 0) {
        void syncToBoundFile();
      }
      return removedLocal;
    },
    [activeCourse.meta.id],
  );

  const saveExamAttempt = useCallback(
    async (attempt: ExamAttemptRecord) => {
      const prevAttempt = allExamAttemptsRef.current.find((a) => a.id === attempt.id);
      const countStats = (att?: ExamAttemptRecord) => {
        if (!att) return { submitted: 0, correct: 0 };
        const resps = Object.values(att.responses ?? {}).filter((r) => r.submitted);
        return {
          submitted: resps.length,
          correct: resps.filter((r) => r.isCorrect === true).length,
        };
      };
      const prevCounts = countStats(prevAttempt);
      const nextCounts = countStats(attempt);
      const deltaQuestions = Math.max(0, nextCounts.submitted - prevCounts.submitted);
      const deltaCorrect = Math.max(0, nextCounts.correct - prevCounts.correct);

      // BUG-01 FIX: Synchronously update ref BEFORE setState & syncToBoundFile
      const prevAttempts = allExamAttemptsRef.current;
      const attemptIdx = prevAttempts.findIndex((a) => a.id === attempt.id);
      const nextAttempts =
        attemptIdx >= 0
          ? prevAttempts.map((a, i) => (i === attemptIdx ? attempt : a))
          : [attempt, ...prevAttempts];
      allExamAttemptsRef.current = nextAttempts;
      setAllExamAttempts(nextAttempts);
      if (!isLocalFileOnlyActive()) {
        await upsertExamAttempt(attempt);
      }
      if (deltaQuestions > 0 || deltaCorrect > 0) {
        void bumpDailyStudyStat(
          { examQuestions: deltaQuestions, examCorrect: deltaCorrect },
          { skipSync: true },
        );
      }
      void syncToBoundFile();
    },
    [bumpDailyStudyStat],
  );

  const recordQuestionOutcome = useCallback(
    async (
      examId: string,
      question: CompiledQuestion,
      isWrong: boolean,
      isLowConfidence: boolean,
    ) => {
      if (!isWrong && !isLowConfidence) return;
      const id = `${activeCourse.meta.id}:${examId}:${question.id}`;
      // BUG-01 & BUG-11 FIX: Read & update latest refs synchronously so batch exam grading never loses counts or inserts duplicate FSRS cards
      const existing = allWrongItemsRef.current.find((w) => w.id === id);
      const nowIso = new Date().toISOString();
      const updated: WrongItemRecord = {
        id,
        courseId: activeCourse.meta.id,
        examId,
        questionId: question.id,
        conceptIds: question.conceptIds,
        wrongCount: (existing?.wrongCount ?? 0) + (isWrong ? 1 : 0),
        lowConfidenceCount: (existing?.lowConfidenceCount ?? 0) + (isLowConfidence ? 1 : 0),
        firstTriggeredAt: existing?.firstTriggeredAt ?? existing?.lastTriggeredAt ?? nowIso,
        lastTriggeredAt: nowIso,
        resolved: false,
      };
      const prevWrongs = allWrongItemsRef.current;
      const wrongIdx = prevWrongs.findIndex((w) => w.id === id);
      const nextWrongs =
        wrongIdx >= 0
          ? prevWrongs.map((w, i) => (i === wrongIdx ? updated : w))
          : [updated, ...prevWrongs];
      allWrongItemsRef.current = nextWrongs;
      setAllWrongItems(nextWrongs);
      if (!isLocalFileOnlyActive()) {
        await upsertWrongItem(updated);
      }

      // Also enroll this question into the FSRS queue so it comes back via spaced repetition!
      const fsrsId = `${activeCourse.meta.id}:question:${examId}:${question.id}`;
      const hasCard = allFsrsCardsRef.current.some((c) => c.id === fsrsId);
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
              .filter((mid): mid is string => Boolean(mid)),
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
        const nextFsrs = [newFsrs, ...allFsrsCardsRef.current];
        allFsrsCardsRef.current = nextFsrs;
        setAllFsrsCards(nextFsrs);
        if (!isLocalFileOnlyActive()) {
          await upsertFsrsCard(newFsrs);
        }
      }
      void syncToBoundFile();
    },
    [activeCourse.meta.id, activeCourse.concepts],
  );

  const addCustomFsrsCard = useCallback(
    async (input: {
      conceptId?: string;
      moduleId?: string;
      title: string;
      frontHtml: string;
      backHtml: string;
    }): Promise<StoredFsrsCard> => {
      const now = new Date();
      const nowIso = now.toISOString();
      const card = createInitialFsrsCard(now);
      const conceptRec = input.conceptId ? activeCourse.concepts[input.conceptId] : undefined;
      const resolvedModuleId = input.moduleId ?? conceptRec?.concept.moduleId;
      const id = `${activeCourse.meta.id}:custom:${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const newCard: StoredFsrsCard = {
        id,
        courseId: activeCourse.meta.id,
        cardType: 'cloze',
        refId: id,
        conceptId: input.conceptId || '',
        ...(resolvedModuleId ? { moduleId: resolvedModuleId, moduleIds: [resolvedModuleId] } : {}),
        title: input.title.trim().slice(0, 120) || '个人挖空闪卡',
        frontHtml: input.frontHtml,
        backHtml: input.backHtml,
        dueAt: now.getTime(),
        reps: 0,
        lapses: 0,
        cardJson: serializeCard(card),
        priorityBoost: 2,
        boostReasons: ['个人新建闪卡'],
        boostUpdatedAt: nowIso,
        updatedAt: nowIso,
      };
      const nextFsrs = [newCard, ...allFsrsCardsRef.current];
      allFsrsCardsRef.current = nextFsrs;
      setAllFsrsCards(nextFsrs);
      if (!isLocalFileOnlyActive()) {
        await upsertFsrsCard(newCard);
      }
      void syncToBoundFile();
      return newCard;
    },
    [activeCourse.meta.id, activeCourse.concepts],
  );

  const updateCustomFsrsCard = useCallback(
    async (
      cardId: string,
      patch: { title?: string; frontHtml?: string; backHtml?: string; paused?: boolean },
    ) => {
      const target = allFsrsCardsRef.current.find((c) => c.id === cardId);
      if (!target) return;
      const updated: StoredFsrsCard = {
        ...target,
        ...(patch.title !== undefined ? { title: patch.title.trim().slice(0, 120) } : {}),
        ...(patch.frontHtml !== undefined ? { frontHtml: patch.frontHtml } : {}),
        ...(patch.backHtml !== undefined ? { backHtml: patch.backHtml } : {}),
        ...(patch.paused !== undefined
          ? {
              paused: patch.paused,
              dueAt: patch.paused
                ? Date.now() + 365 * 10 * 24 * 60 * 60 * 1000
                : Date.now(),
            }
          : {}),
        updatedAt: new Date().toISOString(),
      };
      const nextFsrs = allFsrsCardsRef.current.map((c) => (c.id === cardId ? updated : c));
      allFsrsCardsRef.current = nextFsrs;
      setAllFsrsCards(nextFsrs);
      if (!isLocalFileOnlyActive()) {
        await upsertFsrsCard(updated);
      }
      void syncToBoundFile();
    },
    [],
  );

  const deleteCustomFsrsCard = useCallback(async (cardId: string) => {
    const nextFsrs = allFsrsCardsRef.current.filter((c) => c.id !== cardId);
    allFsrsCardsRef.current = nextFsrs;
    setAllFsrsCards(nextFsrs);
    if (!isLocalFileOnlyActive()) {
      await deleteFsrsCard(cardId).catch(() => undefined);
    }
    void syncToBoundFile();
  }, []);

  const toggleWrongResolved = useCallback(
    async (wrongId: string, resolved: boolean) => {
      // BUG-01 & BUG-11 FIX: Read & update latest ref synchronously + record resolvedAt timestamp
      const target = allWrongItemsRef.current.find((w) => w.id === wrongId);
      if (!target) return;
      const nowIso = new Date().toISOString();
      const updated: WrongItemRecord = {
        ...target,
        resolved,
        ...(resolved ? { resolvedAt: nowIso } : {}),
      };
      if (!resolved) {
        delete updated.resolvedAt;
      }
      const nextWrongs = allWrongItemsRef.current.map((w) => (w.id === wrongId ? updated : w));
      allWrongItemsRef.current = nextWrongs;
      setAllWrongItems(nextWrongs);
      if (!isLocalFileOnlyActive()) {
        await upsertWrongItem(updated);
      }
      void syncToBoundFile();
    },
    [],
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
    if (!isLocalFileOnlyActive()) {
      saveExamDraftSyncAndAsync(draft);
    }
    const nextDrafts = { ...allExamDraftsRef.current, [draft.id]: draft };
    allExamDraftsRef.current = nextDrafts;
    setAllExamDrafts(nextDrafts);
    if (isLocalFileOnlyActive()) {
      void syncToBoundFile();
    }
  }, []);

  const clearExamDraftState = useCallback(
    async (examId: string) => {
      const id = `${activeCourse.meta.id}:${examId}`;
      if (id in allExamDraftsRef.current) {
        const nextDrafts = { ...allExamDraftsRef.current };
        delete nextDrafts[id];
        allExamDraftsRef.current = nextDrafts;
        setAllExamDrafts(nextDrafts);
      }
      if (!isLocalFileOnlyActive()) {
        await deleteExamDraft(id);
      } else {
        void syncToBoundFile();
      }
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
      if (!isLocalFileOnlyActive()) {
        saveReadingPositionSyncAndAsync(record);
      }
      const nextPositions = { ...allReadingPositionsRef.current, [key]: record };
      allReadingPositionsRef.current = nextPositions;
      setAllReadingPositions(nextPositions);
    },
    [activeCourse.meta.id],
  );

  const courseWrongItems = useMemo(
    () => allWrongItems.filter((w) => w.courseId === activeCourse.meta.id),
    [allWrongItems, activeCourse.meta.id],
  );

  // ───────────────────────────────────────────────────────────────────────────
  // Composable Filter Environment, Presets & Backward-Compatible Shims
  // ───────────────────────────────────────────────────────────────────────────

  const unresolvedWrongConceptSet = useMemo(() => {
    const set = new Set<string>();
    for (const w of courseWrongItems) {
      if (w.resolved) continue;
      for (const cid of w.conceptIds) set.add(cid);
    }
    return set;
  }, [courseWrongItems]);

  const dueFsrsConceptSet = useMemo(() => {
    const set = new Set<string>();
    for (const card of dueFsrsCards) {
      if (card.conceptId) set.add(card.conceptId);
    }
    return set;
  }, [dueFsrsCards]);

  const conceptSearchTextMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const [cid, rec] of Object.entries(activeCourse.concepts)) {
      const c = rec.concept;
      map.set(
        cid,
        `${c.id} ${c.titleZh} ${c.titleEn} ${c.reason ?? ''} ${c.plainTextZh.slice(0, 260)} ${c.plainTextEn.slice(0, 260)}`.toLowerCase(),
      );
    }
    return map;
  }, [activeCourse.concepts]);

  const courseImportanceMap = useMemo(
    () => getCourseConceptImportanceMap(activeCourse),
    [activeCourse],
  );

  const courseFilterEnv = useMemo<ConceptFilterEnv>(
    () => ({
      getStatus: getConceptStatus,
      getFlag: getConceptFlag,
      getPriority: (conceptId: string): Priority | undefined =>
        activeCourse.concepts[conceptId]?.concept.priority,
      getImportanceTier: (conceptId: string) =>
        courseImportanceMap.get(conceptId)?.tier,
      getImportanceScore: (conceptId: string) =>
        courseImportanceMap.get(conceptId)?.score,
      getNote: (conceptId: string) => {
        const note = getConceptNote(conceptId).trim();
        const anns = getConceptAnnotations(conceptId);
        if (anns.length === 0) return note;
        const annText = anns
          .map((a) => [a.quote, a.question, a.answerExcerpt].filter(Boolean).join(' '))
          .join('\n')
          .trim();
        return note ? `${note}\n${annText}` : annText;
      },
      getCollectionIds: getConceptCollectionIds,
      hasUnresolvedWrong: (conceptId: string) => unresolvedWrongConceptSet.has(conceptId),
      isFsrsDue: (conceptId: string) => dueFsrsConceptSet.has(conceptId),
      getSearchText: (conceptId: string) => {
        const base = conceptSearchTextMap.get(conceptId) ?? conceptId.toLowerCase();
        const note = getConceptNote(conceptId).trim();
        const anns = getConceptAnnotations(conceptId);
        const annText = anns
          .map((a) => [a.quote, a.question, a.answerExcerpt].filter(Boolean).join(' '))
          .join(' ')
          .trim();
        const extra = [note, annText].filter(Boolean).join(' ');
        return extra ? `${base} ${extra.toLowerCase()}` : base;
      },
    }),
    [
      activeCourse.concepts,
      conceptSearchTextMap,
      courseImportanceMap,
      dueFsrsConceptSet,
      getConceptAnnotations,
      getConceptCollectionIds,
      getConceptFlag,
      getConceptNote,
      getConceptStatus,
      unresolvedWrongConceptSet,
    ],
  );

  const resetConceptFilter = useCallback(() => {
    setFilterEnabled(true);
    setConceptFilter(cloneConceptFilter(DEFAULT_CONCEPT_FILTER));
  }, []);

  const toggleFilterEnabled = useCallback(() => {
    setFilterEnabled((prev) => !prev);
  }, []);

  const toggleFilterBar = useCallback(() => {
    setFilterBarOpen((prev) => !prev);
  }, []);

  const filterPresets = useMemo<FilterPresetRecord[]>(
    () => [...BUILT_IN_FILTER_PRESETS, ...customFilterPresets],
    [customFilterPresets],
  );

  const saveFilterPreset = useCallback(
    async (name: string, filter?: ConceptFilterState): Promise<FilterPresetRecord> => {
      const trimmed = name.trim() || '自定义筛选';
      const nowIso = new Date().toISOString();
      const id = `preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const normalizedFilter = normalizeConceptFilter(filter ?? conceptFilter);
      const record: FilterPresetRecord = {
        id,
        name: trimmed.slice(0, 48),
        filter: normalizedFilter,
        isBuiltIn: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const scope = normalizedFilter.collectionIds.length > 0 ? activeCourse.meta.id : 'global';
      if (!isLocalFileOnlyActive()) {
        await upsertUserSetting({
          key: `${FILTER_PRESET_KEY_PREFIX}${id}`,
          scope,
          kind: FILTER_PRESET_SETTING_KIND,
          updatedAt: nowIso,
          valueJson: JSON.stringify(record),
        });
      }
      setCustomFilterPresets((prev) => {
        const next = [record, ...prev.filter((p) => p.id !== id)];
        customFilterPresetsRef.current = next;
        return next;
      });
      showToast(`已保存筛选预设「${record.name}」`);
      void syncToBoundFile();
      return record;
    },
    [activeCourse.meta.id, conceptFilter, showToast],
  );

  const deleteFilterPreset = useCallback(
    async (presetId: string) => {
      if (BUILT_IN_FILTER_PRESETS.some((p) => p.id === presetId)) {
        showToast('内置筛选预设不可删除');
        return;
      }
      setCustomFilterPresets((prev) => {
        const next = prev.filter((p) => p.id !== presetId);
        customFilterPresetsRef.current = next;
        return next;
      });
      if (!isLocalFileOnlyActive()) {
        await deleteUserSetting(`${FILTER_PRESET_KEY_PREFIX}${presetId}`);
      }
      showToast('已删除筛选预设');
      void syncToBoundFile();
    },
    [showToast],
  );

  // Root-hosted SelectionActionRecord, AiCustomMacroRecord, and AiPromptMode persistence (P0-10)
  const saveSelectionAction = useCallback(
    async (rawAction: SelectionActionRecord): Promise<SelectionActionRecord> => {
      const normalized = normalizeSelectionAction(rawAction);
      if (!normalized) throw new Error('Invalid selection action');
      if (!isLocalFileOnlyActive()) {
        await upsertUserSetting({
          key: `${SELECTION_ACTION_KEY_PREFIX}${normalized.id}`,
          scope: 'global',
          kind: SELECTION_ACTION_SETTING_KIND,
          updatedAt: new Date().toISOString(),
          valueJson: JSON.stringify(normalized),
        });
      }
      setSelectionActions((prev) => {
        const next = [...prev.filter((a) => a.id !== normalized.id), normalized].sort(
          (a, b) => a.order - b.order,
        );
        selectionActionsRef.current = next;
        return next;
      });
      void syncToBoundFile();
      return normalized;
    },
    [],
  );

  const deleteSelectionAction = useCallback(async (actionId: string) => {
    const isDefault = DEFAULT_SELECTION_ACTIONS.some((d) => d.id === actionId);
    if (isDefault) {
      // Soft-disable built-in defaults rather than hard-deleting so reset works cleanly
      const target = selectionActionsRef.current.find((a) => a.id === actionId);
      if (target) {
        const disabled: SelectionActionRecord = { ...target, enabled: false };
        if (!isLocalFileOnlyActive()) {
          await upsertUserSetting({
            key: `${SELECTION_ACTION_KEY_PREFIX}${disabled.id}`,
            scope: 'global',
            kind: SELECTION_ACTION_SETTING_KIND,
            updatedAt: new Date().toISOString(),
            valueJson: JSON.stringify(disabled),
          });
        }
        setSelectionActions((prev) => {
          const next = prev.map((a) => (a.id === disabled.id ? disabled : a));
          selectionActionsRef.current = next;
          return next;
        });
        void syncToBoundFile();
      }
      return;
    }
    setSelectionActions((prev) => {
      const next = prev.filter((a) => a.id !== actionId);
      selectionActionsRef.current = next;
      return next;
    });
    if (!isLocalFileOnlyActive()) {
      await deleteUserSetting(`${SELECTION_ACTION_KEY_PREFIX}${actionId}`);
    }
    void syncToBoundFile();
  }, []);

  const resetSelectionActions = useCallback(async () => {
    const existing = selectionActionsRef.current;
    const defaults = mergeSelectionActionsWithDefaults([]);
    selectionActionsRef.current = defaults;
    setSelectionActions(defaults);
    if (!isLocalFileOnlyActive()) {
      await Promise.all(
        existing.map((item) =>
          deleteUserSetting(`${SELECTION_ACTION_KEY_PREFIX}${item.id}`).catch(() => undefined),
        ),
      );
    }
    void syncToBoundFile();
  }, []);

  const saveCustomMacro = useCallback(
    async (rawMacro: AiCustomMacroRecord): Promise<AiCustomMacroRecord> => {
      const normalized = normalizeCustomMacro({
        ...rawMacro,
        updatedAt: Date.now(),
      });
      if (!normalized) throw new Error('Invalid custom macro');
      if (!isLocalFileOnlyActive()) {
        await upsertUserSetting({
          key: `${CUSTOM_MACRO_KEY_PREFIX}${normalized.id}`,
          scope: 'global',
          kind: CUSTOM_MACRO_SETTING_KIND,
          updatedAt: new Date().toISOString(),
          valueJson: JSON.stringify(normalized),
        });
      }
      setCustomMacros((prev) => {
        const next = [...prev.filter((m) => m.id !== normalized.id), normalized].sort(
          (a, b) => a.order - b.order || b.updatedAt - a.updatedAt,
        );
        customMacrosRef.current = next;
        return next;
      });
      void syncToBoundFile();
      return normalized;
    },
    [],
  );

  const deleteCustomMacro = useCallback(async (macroId: string) => {
    setCustomMacros((prev) => {
      const next = prev.filter((m) => m.id !== macroId);
      customMacrosRef.current = next;
      return next;
    });
    if (!isLocalFileOnlyActive()) {
      await deleteUserSetting(`${CUSTOM_MACRO_KEY_PREFIX}${macroId}`);
    }
    void syncToBoundFile();
  }, []);

  const saveAiCustomPreset = useCallback(async (rawPreset: AiPromptMode): Promise<AiPromptMode> => {
    const normalized = normalizeCustomPromptPreset({ ...rawPreset, isBuiltIn: false });
    if (!normalized) throw new Error('Invalid custom prompt preset');
    if (!isLocalFileOnlyActive()) {
      await upsertUserSetting({
        key: `prompt_preset:${normalized.id}`,
        scope: 'global',
        kind: 'prompt_preset',
        updatedAt: new Date().toISOString(),
        valueJson: JSON.stringify(normalized),
      });
    }
    setAiCustomPresets((prev) => {
      const next = [normalized, ...prev.filter((p) => p.id !== normalized.id)];
      aiCustomPresetsRef.current = next;
      return next;
    });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(AI_WORKSPACE_RELOAD_EVENT));
    }
    void syncToBoundFile();
    return normalized;
  }, []);

  const deleteAiCustomPreset = useCallback(async (presetId: string) => {
    setAiCustomPresets((prev) => {
      const next = prev.filter((p) => p.id !== presetId);
      aiCustomPresetsRef.current = next;
      return next;
    });
    if (!isLocalFileOnlyActive()) {
      await deleteUserSetting(`prompt_preset:${presetId}`);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(AI_WORKSPACE_RELOAD_EVENT));
    }
    void syncToBoundFile();
  }, []);

  const applyFilterPreset = useCallback(
    (presetId: string) => {
      const found = filterPresets.find((p) => p.id === presetId);
      if (!found) return;
      setFilterEnabled(true);
      setConceptFilter(cloneConceptFilter(found.filter));
    },
    [filterPresets],
  );

  const matchesConceptFilter = useCallback(
    (conceptId: string, overrideFilter?: ConceptFilterState): boolean => {
      if (!overrideFilter && !filterEnabled) return true;
      return evaluateConceptFilter(conceptId, overrideFilter ?? conceptFilter, courseFilterEnv);
    },
    [conceptFilter, courseFilterEnv, filterEnabled],
  );

  const computeCourseFacetCounts = useCallback(
    (conceptIds?: readonly string[]): FacetCounts =>
      computeFacetCounts(conceptIds ?? orderedCourseConceptIds, conceptFilter, courseFilterEnv),
    [conceptFilter, courseFilterEnv, orderedCourseConceptIds],
  );

  const activeFilterFacetCount = useMemo(
    () => countActiveFacets(conceptFilter),
    [conceptFilter],
  );
  const hasConfiguredFilters = activeFilterFacetCount > 0;
  const isConceptFilterActive = filterEnabled && activeFilterFacetCount > 0;

  // Thin lens routing legacy `cramPriorityFilter` directly over `conceptFilter.priorities`
  const cramPriorityFilter = useMemo<CramPriorityFilter>(() => {
    const ps = conceptFilter.priorities;
    if (ps.length === 1 && ps[0] === 'core') return 'core';
    if (ps.length === 2 && ps.includes('core') && ps.includes('important')) {
      return 'core_important';
    }
    return 'all';
  }, [conceptFilter.priorities]);

  const setCramPriorityFilter = useCallback((next: CramPriorityFilter) => {
    setConceptFilter((prev) => ({
      ...prev,
      priorities:
        next === 'core'
          ? ['core']
          : next === 'core_important'
            ? ['core', 'important']
            : [],
    }));
  }, []);

  const openExportCenter = useCallback((initialTab: ExportCenterTab = 'json') => {
    setExportCenterInitialTab(initialTab);
    setExportCenterOpen(true);
  }, []);

  const closeExportCenter = useCallback(() => {
    setExportCenterOpen(false);
  }, []);

  const conceptFilterContextValue = useMemo<ConceptFilterContextValue>(
    () => ({
      conceptFilter,
      setConceptFilter,
      resetConceptFilter,
      filterEnabled,
      setFilterEnabled,
      toggleFilterEnabled,
      hasConfiguredFilters,
      isConceptFilterActive,
      activeFilterFacetCount,
      filterBarOpen,
      setFilterBarOpen,
      toggleFilterBar,
      cramPriorityFilter,
      setCramPriorityFilter,
      filterPresets,
      saveFilterPreset,
      deleteFilterPreset,
      applyFilterPreset,
      matchesConceptFilter,
      courseFilterEnv,
      computeCourseFacetCounts,
    }),
    [
      conceptFilter,
      resetConceptFilter,
      filterEnabled,
      toggleFilterEnabled,
      hasConfiguredFilters,
      isConceptFilterActive,
      activeFilterFacetCount,
      filterBarOpen,
      toggleFilterBar,
      cramPriorityFilter,
      setCramPriorityFilter,
      filterPresets,
      saveFilterPreset,
      deleteFilterPreset,
      applyFilterPreset,
      matchesConceptFilter,
      courseFilterEnv,
      computeCourseFacetCounts,
    ],
  );

  const selectCourse = useCallback(
    (id: string) => {
      closeMediaInspector({ preserveScroll: false });
      closeRightPanel();
      clearAiContextSeed();
      setFilterEnabled(true);
      setConceptFilter(cloneConceptFilter(DEFAULT_CONCEPT_FILTER));
      setActiveCourseId(id);
      setRoute({ view: 'dashboard' });
    },
    [closeMediaInspector, closeRightPanel, clearAiContextSeed],
  );

  const toggleTheme = useCallback(
    () =>
      setPrefs((p) => {
        const nextTheme: ThemeMode = p.theme === 'dark' ? 'light' : 'dark';
        applyAppearanceToDocument(nextTheme, appearanceRef.current);
        return { ...p, theme: nextTheme };
      }),
    [],
  );

  const setReadingMode = useCallback(
    (readingMode: ReadingMode) => setPrefs((p) => ({ ...p, readingMode })),
    [],
  );

  const setLanguageMode = useCallback(
    (languageMode: LanguageMode) => setPrefs((p) => ({ ...p, languageMode })),
    [],
  );

  const setClozeEnabled = useCallback((clozeEnabled: boolean) => {
    setPrefs((p) => ({ ...p, clozeEnabled }));
    if (clozeEnabled) setClozeHideSignal((s) => s + 1);
  }, []);

  const toggleClozeEnabled = useCallback(() => {
    setPrefs((p) => {
      const next = !p.clozeEnabled;
      if (next) setClozeHideSignal((s) => s + 1);
      return { ...p, clozeEnabled: next };
    });
  }, []);

  const triggerRevealAllCloze = useCallback(() => setClozeRevealSignal((s) => s + 1), []);
  const triggerHideAllCloze = useCallback(() => {
    setPrefs((p) => (p.clozeEnabled ? p : { ...p, clozeEnabled: true }));
    setClozeHideSignal((s) => s + 1);
  }, []);
  const toggleHeaderPinned = useCallback(
    () => setPrefs((p) => ({ ...p, headerPinned: !p.headerPinned })),
    [],
  );
  const toggleFocusMode = useCallback(
    () => setPrefs((p) => ({ ...p, focusMode: !p.focusMode })),
    [],
  );

  const value = useMemo<StudyContextValue>(
    () => ({
      isPortable,
      courses,
      activeCourse,
      selectCourse,
      route,
      navigate,
      theme: prefs.theme,
      setTheme,
      toggleTheme,
      fontPreset: prefs.fontPreset,
      setFontPreset,
      uiLocale,
      setUiLocale,
      toggleUiLocale,
      appearance,
      setAppearance,
      updateAppearance,
      resetAppearance,
      activeThemePreset,
      readingMode: prefs.readingMode,
      setReadingMode,
      languageMode: prefs.languageMode,
      setLanguageMode,
      clozeEnabled: prefs.clozeEnabled,
      setClozeEnabled,
      toggleClozeEnabled,
      clozeRevealSignal,
      clozeHideSignal,
      triggerRevealAllCloze,
      triggerHideAllCloze,
      headerPinned: prefs.headerPinned,
      toggleHeaderPinned,
      focusMode: prefs.focusMode,
      toggleFocusMode,
      leftSidebarCollapsed: prefs.leftSidebarCollapsed,
      rightTocCollapsed: prefs.rightTocCollapsed,
      tabletDrawerMode: prefs.tabletDrawerMode,
      toggleLeftSidebar,
      toggleRightToc,
      setLeftSidebarCollapsed,
      setRightTocCollapsed,
      setTabletDrawerMode,
      lastVisitedModuleId,
      conceptProgress: courseConceptProgress,
      getConceptStatus,
      getConceptNote,
      setConceptMastery,
      setConceptNote,
      getConceptAnnotations,
      addConceptAnnotation,
      updateConceptAnnotation,
      deleteConceptAnnotation,
      activeConceptId,
      setActiveConceptId,
      shortcutHelpOpen,
      setShortcutHelpOpen,
      toggleShortcutHelp,
      localMountStatus,
      refreshLocalMountStatus,
      hydrateFromLocalSnapshot,
      reconnectLocalMount,
      getConceptFlag,
      setConceptFlag,
      lastUsedFlagColor,
      isConceptFlagged,
      toggleConceptFlag,
      flaggedConceptIds,
      flaggedCountByColor,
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
      undoFsrsRating,
      updateFsrsCardMeta,
      addCustomFsrsCard,
      updateCustomFsrsCard,
      deleteCustomFsrsCard,
      fsrsReviewLogs: courseFsrsReviewLogs,
      dailyStudyStats: courseDailyStudyStats,
      studyReports: courseStudyReports,
      recordAiConceptAsk,
      markConceptWeakness,
      resolveConceptWeakness,
      saveStudyReport,
      deleteStudyReport,
      pruneOldAnalyticsLogs,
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
      inspectedGallery,
      inspectedGalleryIndex,
      setInspectedGalleryIndex,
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
      selectionActions,
      saveSelectionAction,
      deleteSelectionAction,
      resetSelectionActions,
      customMacros,
      saveCustomMacro,
      deleteCustomMacro,
      aiCustomPresets,
      saveAiCustomPreset,
      deleteAiCustomPreset,
      promptManagerOpen,
      promptManagerInitialTab,
      openPromptManager,
      closePromptManager,
      jumpOriginStack,
      ephemeralRevealBlockId,
      jumpToCitationSource,
      returnToJumpOrigin,
      clearJumpOriginStack,
      commandOpen,
      setCommandOpen,
      exportCenterOpen,
      exportCenterInitialTab,
      openExportCenter,
      closeExportCenter,
      searchEngine,
      reloadStorage,
      showToast,
    }),
    [
      isPortable,
      courses,
      activeCourse,
      selectCourse,
      route,
      navigate,
      prefs.theme,
      setTheme,
      toggleTheme,
      prefs.fontPreset,
      setFontPreset,
      uiLocale,
      setUiLocale,
      toggleUiLocale,
      appearance,
      setAppearance,
      updateAppearance,
      resetAppearance,
      activeThemePreset,
      prefs.readingMode,
      setReadingMode,
      prefs.languageMode,
      setLanguageMode,
      prefs.clozeEnabled,
      setClozeEnabled,
      toggleClozeEnabled,
      clozeRevealSignal,
      clozeHideSignal,
      triggerRevealAllCloze,
      triggerHideAllCloze,
      prefs.headerPinned,
      toggleHeaderPinned,
      prefs.focusMode,
      toggleFocusMode,
      prefs.leftSidebarCollapsed,
      prefs.rightTocCollapsed,
      prefs.tabletDrawerMode,
      toggleLeftSidebar,
      toggleRightToc,
      setLeftSidebarCollapsed,
      setRightTocCollapsed,
      setTabletDrawerMode,
      lastVisitedModuleId,
      courseConceptProgress,
      getConceptStatus,
      getConceptNote,
      setConceptMastery,
      setConceptNote,
      getConceptAnnotations,
      addConceptAnnotation,
      updateConceptAnnotation,
      deleteConceptAnnotation,
      activeConceptId,
      shortcutHelpOpen,
      toggleShortcutHelp,
      localMountStatus,
      refreshLocalMountStatus,
      hydrateFromLocalSnapshot,
      reconnectLocalMount,
      getConceptFlag,
      setConceptFlag,
      lastUsedFlagColor,
      isConceptFlagged,
      toggleConceptFlag,
      flaggedConceptIds,
      flaggedCountByColor,
      collections,
      collectedConceptIds,
      getConceptCollectionIds,
      isConceptCollected,
      toggleConceptInDefaultCollection,
      toggleConceptInCollection,
      createCollection,
      renameCollection,
      deleteCollection,
      courseFsrsCards,
      dueFsrsCards,
      rateFsrsCard,
      undoFsrsRating,
      updateFsrsCardMeta,
      addCustomFsrsCard,
      updateCustomFsrsCard,
      deleteCustomFsrsCard,
      courseFsrsReviewLogs,
      courseDailyStudyStats,
      courseStudyReports,
      recordAiConceptAsk,
      markConceptWeakness,
      resolveConceptWeakness,
      saveStudyReport,
      deleteStudyReport,
      pruneOldAnalyticsLogs,
      courseExamAttempts,
      saveExamAttempt,
      courseExamDrafts,
      getExamDraft,
      saveExamDraftState,
      clearExamDraftState,
      courseReadingPositions,
      getModuleReadingPosition,
      saveModuleReadingPosition,
      durableStorageGranted,
      courseWrongItems,
      recordQuestionOutcome,
      toggleWrongResolved,
      drawerConceptId,
      drawerOpen,
      drawerHistory,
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
      inspectedGallery,
      inspectedGalleryIndex,
      setInspectedGalleryIndex,
      inspectorDock,
      lastDockedMode,
      inspectorSessionId,
      openMediaInspector,
      closeMediaInspector,
      setInspectorDock,
      returnToDockedInspector,
      selectionActions,
      saveSelectionAction,
      deleteSelectionAction,
      resetSelectionActions,
      customMacros,
      saveCustomMacro,
      deleteCustomMacro,
      aiCustomPresets,
      saveAiCustomPreset,
      deleteAiCustomPreset,
      promptManagerOpen,
      promptManagerInitialTab,
      openPromptManager,
      closePromptManager,
      jumpOriginStack,
      ephemeralRevealBlockId,
      jumpToCitationSource,
      returnToJumpOrigin,
      clearJumpOriginStack,
      commandOpen,
      exportCenterOpen,
      exportCenterInitialTab,
      openExportCenter,
      closeExportCenter,
      searchEngine,
      reloadStorage,
      showToast,
    ],
  );

  return (
    <StudyContext.Provider value={value}>
      <ConceptFilterContext.Provider value={conceptFilterContextValue}>
        <DrawerLayoutProvider
          drawerOpen={drawerOpen}
          tabletDrawerMode={prefs.tabletDrawerMode}
        >
          {children}
        </DrawerLayoutProvider>
      </ConceptFilterContext.Provider>
    </StudyContext.Provider>
  );
}

export function useStudy(): StudyContextValue {
  const ctx = useContext(StudyContext);
  if (!ctx) throw new Error('useStudy must be used within StudyProvider');
  return ctx;
}

export function useConceptFilter(): ConceptFilterContextValue {
  const ctx = useContext(ConceptFilterContext);
  if (!ctx) throw new Error('useConceptFilter must be used within StudyProvider');
  return ctx;
}

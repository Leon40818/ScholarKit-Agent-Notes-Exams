import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  deleteQuestionTag,
  listCourseQuestionTagLinks,
  listCourseQuestionTags,
  setQuestionTags,
  upsertQuestionTag,
  type QuestionTagLinkRecord,
  type QuestionTagRecord,
  type StudyColor,
} from '@/engine/db';
import { LOCAL_SNAPSHOT_HYDRATE_EVENT } from '@/engine/local-file-mount';
import {
  MAX_TAGS_PER_QUESTION,
  normalizeTagLabel,
  validateTagLabel,
  type QuestionTagValidationError,
} from '@/lib/question-tags';

export const QUESTION_TAGS_CHANGE_EVENT = 'scholarkit:question-tags-changed';

export type QuestionTagMutationError =
  | QuestionTagValidationError
  | 'max_tags_reached'
  | 'invalid_scope';

export interface CreateAndAttachTagResult {
  ok: boolean;
  tag?: QuestionTagRecord;
  attached?: boolean;
  reason?: QuestionTagMutationError;
}

export interface ToggleTagOnQuestionResult {
  ok: boolean;
  attached: boolean;
  reason?: 'max_tags_reached' | 'invalid_scope';
}

export interface UseCourseQuestionTagsResult {
  tags: QuestionTagRecord[];
  links: QuestionTagLinkRecord[];
  loading: boolean;
  loaded: boolean;
  getTagsForQuestion: (examId: string, questionId: string) => QuestionTagRecord[];
  toggleTagOnQuestion: (
    examId: string,
    questionId: string,
    tagId: string,
  ) => Promise<ToggleTagOnQuestionResult>;
  createAndAttachTag: (
    examId: string,
    questionId: string,
    label: string,
    color: StudyColor,
  ) => Promise<CreateAndAttachTagResult>;
  removeTagFromQuestion: (
    examId: string,
    questionId: string,
    tagId: string,
  ) => Promise<boolean>;
  deleteTag: (tagId: string) => Promise<boolean>;
  refresh: () => Promise<void>;
}

interface CourseQuestionTagSnapshot {
  tags: QuestionTagRecord[];
  links: QuestionTagLinkRecord[];
  loading: boolean;
  loaded: boolean;
}

interface CourseQuestionTagStoreEntry {
  snapshot: CourseQuestionTagSnapshot;
  listeners: Set<() => void>;
  inflightHydrate: Promise<void> | null;
  mutationQueue: Promise<unknown>;
  hydrateEpoch: number;
}

const EMPTY_SNAPSHOT: CourseQuestionTagSnapshot = Object.freeze({
  tags: [],
  links: [],
  loading: false,
  loaded: false,
});

const courseStores = new Map<string, CourseQuestionTagStoreEntry>();
let globalHydrateListenerAttached = false;

function buildQuestionPairKey(examId: string, questionId: string): string {
  return `${examId.trim()}\0${questionId.trim()}`;
}

function sortTagsDescending(items: readonly QuestionTagRecord[]): QuestionTagRecord[] {
  return [...items].sort((a, b) => {
    if (b.usageCount !== a.usageCount) return b.usageCount - a.usageCount;
    if (b.updatedAt !== a.updatedAt) return b.updatedAt.localeCompare(a.updatedAt);
    if (a.label.length !== b.label.length) return a.label.length - b.label.length;
    return a.label.localeCompare(b.label);
  });
}

function sortLinksDeterministically(
  items: readonly QuestionTagLinkRecord[],
): QuestionTagLinkRecord[] {
  return [...items].sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt.localeCompare(b.createdAt);
    return a.id.localeCompare(b.id);
  });
}

function getOrCreateCourseStore(courseId: string): CourseQuestionTagStoreEntry {
  let entry = courseStores.get(courseId);
  if (!entry) {
    entry = {
      snapshot: {
        tags: [],
        links: [],
        loading: false,
        loaded: false,
      },
      listeners: new Set(),
      inflightHydrate: null,
      mutationQueue: Promise.resolve(),
      hydrateEpoch: 0,
    };
    courseStores.set(courseId, entry);
  }
  return entry;
}

function emitCourseStore(courseId: string, entry: CourseQuestionTagStoreEntry): void {
  for (const listener of entry.listeners) {
    try {
      listener();
    } catch {
      // keep remaining subscribers isolated
    }
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(
        new CustomEvent(QUESTION_TAGS_CHANGE_EVENT, {
          detail: { courseId },
        }),
      );
    } catch {
      // ignore non-DOM environments
    }
  }
}

function updateCourseSnapshot(
  courseId: string,
  entry: CourseQuestionTagStoreEntry,
  next: CourseQuestionTagSnapshot,
): void {
  entry.snapshot = next;
  emitCourseStore(courseId, entry);
}

async function hydrateCourseStore(courseId: string, force = false): Promise<void> {
  const cleanCourseId = courseId.trim();
  if (!cleanCourseId) return;
  const entry = getOrCreateCourseStore(cleanCourseId);

  if (entry.snapshot.loaded && !force) return;
  if (entry.inflightHydrate && !force) {
    await entry.inflightHydrate;
    return;
  }

  const epoch = ++entry.hydrateEpoch;
  if (!entry.snapshot.loading) {
    updateCourseSnapshot(cleanCourseId, entry, {
      ...entry.snapshot,
      loading: true,
    });
  }

  const task = (async () => {
    try {
      const [tags, links] = await Promise.all([
        listCourseQuestionTags(cleanCourseId),
        listCourseQuestionTagLinks(cleanCourseId),
      ]);
      if (entry.hydrateEpoch !== epoch) return;
      updateCourseSnapshot(cleanCourseId, entry, {
        tags: sortTagsDescending(tags),
        links: sortLinksDeterministically(links),
        loading: false,
        loaded: true,
      });
    } catch {
      if (entry.hydrateEpoch !== epoch) return;
      updateCourseSnapshot(cleanCourseId, entry, {
        ...entry.snapshot,
        loading: false,
        loaded: true,
      });
    } finally {
      if (entry.hydrateEpoch === epoch) {
        entry.inflightHydrate = null;
      }
    }
  })();

  entry.inflightHydrate = task;
  await task;
}

function enqueueCourseMutation<T>(courseId: string, task: () => Promise<T>): Promise<T> {
  const entry = getOrCreateCourseStore(courseId);
  const run = entry.mutationQueue.then(task, task);
  entry.mutationQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function mergeTagsWithUpdates(
  existing: readonly QuestionTagRecord[],
  updates: readonly QuestionTagRecord[],
): QuestionTagRecord[] {
  const map = new Map<string, QuestionTagRecord>();
  for (const tag of existing) {
    map.set(tag.id, tag);
  }
  for (const updated of updates) {
    map.set(updated.id, updated);
  }
  return sortTagsDescending(Array.from(map.values()));
}

function replaceQuestionLinks(
  existing: readonly QuestionTagLinkRecord[],
  examId: string,
  questionId: string,
  nextQuestionLinks: readonly QuestionTagLinkRecord[],
): QuestionTagLinkRecord[] {
  const kept = existing.filter(
    (link) => !(link.examId === examId && link.questionId === questionId),
  );
  return sortLinksDeterministically([...kept, ...nextQuestionLinks]);
}

function ensureGlobalHydrateListener(): void {
  if (globalHydrateListenerAttached || typeof window === 'undefined') return;
  globalHydrateListenerAttached = true;
  window.addEventListener(LOCAL_SNAPSHOT_HYDRATE_EVENT, () => {
    for (const [courseId, entry] of courseStores.entries()) {
      if (entry.listeners.size > 0 || entry.snapshot.loaded) {
        void hydrateCourseStore(courseId, true);
      }
    }
  });
}

/**
 * Clears cached in-memory question tag snapshots (single course or all courses).
 * Active hooks automatically re-hydrate on demand.
 */
export function invalidateCourseQuestionTagsCache(courseId?: string): void {
  if (courseId) {
    const cleanCourseId = courseId.trim();
    const entry = courseStores.get(cleanCourseId);
    if (!entry) return;
    entry.hydrateEpoch++;
    entry.inflightHydrate = null;
    updateCourseSnapshot(cleanCourseId, entry, {
      tags: [],
      links: [],
      loading: false,
      loaded: false,
    });
    if (entry.listeners.size > 0) {
      void hydrateCourseStore(cleanCourseId, true);
    }
    return;
  }

  for (const [cid, entry] of courseStores.entries()) {
    entry.hydrateEpoch++;
    entry.inflightHydrate = null;
    updateCourseSnapshot(cid, entry, {
      tags: [],
      links: [],
      loading: false,
      loaded: false,
    });
    if (entry.listeners.size > 0) {
      void hydrateCourseStore(cid, true);
    }
  }
}

/**
 * Lightweight course-scoped reactive store hook backed by Dexie `questionTags` /
 * `questionTagLinks` plus an in-memory pub/sub channel so any tag edit in
 * `ExamWorkbench`, `DrawerQuestionPreview`, or `ErrorNotebook` syncs immediately
 * across every mounted view without modifying `study-context.tsx`.
 */
export function useCourseQuestionTags(courseId: string): UseCourseQuestionTagsResult {
  const cleanCourseId = courseId.trim();

  useEffect(() => {
    ensureGlobalHydrateListener();
    if (!cleanCourseId) return;
    void hydrateCourseStore(cleanCourseId, false);
  }, [cleanCourseId]);

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (!cleanCourseId) return () => {};
      const entry = getOrCreateCourseStore(cleanCourseId);
      entry.listeners.add(onStoreChange);
      return () => {
        entry.listeners.delete(onStoreChange);
      };
    },
    [cleanCourseId],
  );

  const getSnapshot = useCallback((): CourseQuestionTagSnapshot => {
    if (!cleanCourseId) return EMPTY_SNAPSHOT;
    return getOrCreateCourseStore(cleanCourseId).snapshot;
  }, [cleanCourseId]);

  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const tagById = useMemo(() => {
    const map = new Map<string, QuestionTagRecord>();
    for (const tag of snapshot.tags) {
      map.set(tag.id, tag);
    }
    return map;
  }, [snapshot.tags]);

  const tagsByQuestionKey = useMemo(() => {
    const map = new Map<string, QuestionTagRecord[]>();
    for (const link of snapshot.links) {
      const tag = tagById.get(link.tagId);
      if (!tag) continue;
      const key = buildQuestionPairKey(link.examId, link.questionId);
      const list = map.get(key);
      if (list) {
        if (!list.some((item) => item.id === tag.id)) {
          list.push(tag);
        }
      } else {
        map.set(key, [tag]);
      }
    }
    return map;
  }, [snapshot.links, tagById]);

  const getTagsForQuestion = useCallback(
    (examId: string, questionId: string): QuestionTagRecord[] => {
      const cleanExamId = examId.trim();
      const cleanQuestionId = questionId.trim();
      if (!cleanExamId || !cleanQuestionId) return [];
      return tagsByQuestionKey.get(buildQuestionPairKey(cleanExamId, cleanQuestionId)) ?? [];
    },
    [tagsByQuestionKey],
  );

  const toggleTagOnQuestion = useCallback(
    async (
      examId: string,
      questionId: string,
      tagId: string,
    ): Promise<ToggleTagOnQuestionResult> => {
      const cleanExamId = examId.trim();
      const cleanQuestionId = questionId.trim();
      const cleanTagId = tagId.trim();
      if (!cleanCourseId || !cleanExamId || !cleanQuestionId || !cleanTagId) {
        return { ok: false, attached: false, reason: 'invalid_scope' };
      }

      return enqueueCourseMutation(cleanCourseId, async () => {
        await hydrateCourseStore(cleanCourseId, false);
        const entry = getOrCreateCourseStore(cleanCourseId);
        const currentIds = entry.snapshot.links
          .filter((l) => l.examId === cleanExamId && l.questionId === cleanQuestionId)
          .map((l) => l.tagId);

        const isAlreadyAttached = currentIds.includes(cleanTagId);
        if (!isAlreadyAttached && currentIds.length >= MAX_TAGS_PER_QUESTION) {
          return { ok: false, attached: false, reason: 'max_tags_reached' };
        }

        const nextIds = isAlreadyAttached
          ? currentIds.filter((id) => id !== cleanTagId)
          : [...currentIds, cleanTagId];

        const { links: nextQuestionLinks, updatedTags } = await setQuestionTags(
          cleanCourseId,
          cleanExamId,
          cleanQuestionId,
          nextIds,
        );

        updateCourseSnapshot(cleanCourseId, entry, {
          tags: mergeTagsWithUpdates(entry.snapshot.tags, updatedTags),
          links: replaceQuestionLinks(
            entry.snapshot.links,
            cleanExamId,
            cleanQuestionId,
            nextQuestionLinks,
          ),
          loading: false,
          loaded: true,
        });

        return { ok: true, attached: !isAlreadyAttached };
      });
    },
    [cleanCourseId],
  );

  const createAndAttachTag = useCallback(
    async (
      examId: string,
      questionId: string,
      label: string,
      color: StudyColor,
    ): Promise<CreateAndAttachTagResult> => {
      const cleanExamId = examId.trim();
      const cleanQuestionId = questionId.trim();
      if (!cleanCourseId || !cleanExamId || !cleanQuestionId) {
        return { ok: false, reason: 'invalid_scope' };
      }

      const validation = validateTagLabel(label);
      if (!validation.valid) {
        return { ok: false, reason: validation.reason ?? 'empty' };
      }

      return enqueueCourseMutation(cleanCourseId, async () => {
        await hydrateCourseStore(cleanCourseId, false);
        const entry = getOrCreateCourseStore(cleanCourseId);
        const currentIds = entry.snapshot.links
          .filter((l) => l.examId === cleanExamId && l.questionId === cleanQuestionId)
          .map((l) => l.tagId);

        const existingMatch = entry.snapshot.tags.find(
          (t) => normalizeTagLabel(t.normalizedLabel || t.label) === validation.normalized,
        );
        const alreadyAttached = Boolean(existingMatch && currentIds.includes(existingMatch.id));

        if (!alreadyAttached && currentIds.length >= MAX_TAGS_PER_QUESTION) {
          return { ok: false, reason: 'max_tags_reached' };
        }

        const savedTag = await upsertQuestionTag(cleanCourseId, validation.cleaned, color);
        const nextIds = currentIds.includes(savedTag.id)
          ? currentIds
          : [...currentIds, savedTag.id];

        const { links: nextQuestionLinks, updatedTags } = await setQuestionTags(
          cleanCourseId,
          cleanExamId,
          cleanQuestionId,
          nextIds,
        );

        const mergedTags = mergeTagsWithUpdates(
          mergeTagsWithUpdates(entry.snapshot.tags, [savedTag]),
          updatedTags,
        );
        const resolvedTag = mergedTags.find((t) => t.id === savedTag.id) ?? savedTag;

        updateCourseSnapshot(cleanCourseId, entry, {
          tags: mergedTags,
          links: replaceQuestionLinks(
            entry.snapshot.links,
            cleanExamId,
            cleanQuestionId,
            nextQuestionLinks,
          ),
          loading: false,
          loaded: true,
        });

        return { ok: true, tag: resolvedTag, attached: true };
      });
    },
    [cleanCourseId],
  );

  const removeTagFromQuestion = useCallback(
    async (examId: string, questionId: string, tagId: string): Promise<boolean> => {
      const cleanExamId = examId.trim();
      const cleanQuestionId = questionId.trim();
      const cleanTagId = tagId.trim();
      if (!cleanCourseId || !cleanExamId || !cleanQuestionId || !cleanTagId) {
        return false;
      }

      return enqueueCourseMutation(cleanCourseId, async () => {
        await hydrateCourseStore(cleanCourseId, false);
        const entry = getOrCreateCourseStore(cleanCourseId);
        const currentIds = entry.snapshot.links
          .filter((l) => l.examId === cleanExamId && l.questionId === cleanQuestionId)
          .map((l) => l.tagId);

        if (!currentIds.includes(cleanTagId)) {
          return false;
        }

        const nextIds = currentIds.filter((id) => id !== cleanTagId);
        const { links: nextQuestionLinks, updatedTags } = await setQuestionTags(
          cleanCourseId,
          cleanExamId,
          cleanQuestionId,
          nextIds,
        );

        updateCourseSnapshot(cleanCourseId, entry, {
          tags: mergeTagsWithUpdates(entry.snapshot.tags, updatedTags),
          links: replaceQuestionLinks(
            entry.snapshot.links,
            cleanExamId,
            cleanQuestionId,
            nextQuestionLinks,
          ),
          loading: false,
          loaded: true,
        });

        return true;
      });
    },
    [cleanCourseId],
  );

  const deleteTag = useCallback(
    async (tagId: string): Promise<boolean> => {
      const cleanTagId = tagId.trim();
      if (!cleanCourseId || !cleanTagId) return false;

      return enqueueCourseMutation(cleanCourseId, async () => {
        await hydrateCourseStore(cleanCourseId, false);
        const entry = getOrCreateCourseStore(cleanCourseId);
        const deleted = await deleteQuestionTag(cleanCourseId, cleanTagId);
        if (!deleted) return false;

        updateCourseSnapshot(cleanCourseId, entry, {
          tags: entry.snapshot.tags.filter((t) => t.id !== cleanTagId),
          links: entry.snapshot.links.filter((l) => l.tagId !== cleanTagId),
          loading: false,
          loaded: true,
        });
        return true;
      });
    },
    [cleanCourseId],
  );

  const refresh = useCallback(async (): Promise<void> => {
    if (!cleanCourseId) return;
    await hydrateCourseStore(cleanCourseId, true);
  }, [cleanCourseId]);

  return {
    tags: snapshot.tags,
    links: snapshot.links,
    loading: snapshot.loading,
    loaded: snapshot.loaded,
    getTagsForQuestion,
    toggleTagOnQuestion,
    createAndAttachTag,
    removeTagFromQuestion,
    deleteTag,
    refresh,
  };
}

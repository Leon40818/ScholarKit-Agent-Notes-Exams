import type {
  CompiledCompareBlock,
  CompiledConceptBlock,
  CompiledCourse,
  ConceptContextRecord,
  PortableBundle,
  StudioBundle,
} from './index';

export interface SerializedConceptContextRecord {
  /** Omitted when the identical CompiledConceptBlock lives in course.modules[].blocks. */
  concept?: CompiledConceptBlock;
  moduleTitle: { en: string; zh: string };
  /** Inline comparisons kept when not every comparison can be resolved uniquely from course.modules[].blocks. */
  relatedComparisons?: CompiledCompareBlock[];
  /** Unique compare-block IDs resolved back from course.modules[].blocks during startup hydration. */
  relatedComparisonIds?: string[];
  relatedQuestionIds: string[];
}

export interface SerializedCompiledCourse extends Omit<CompiledCourse, 'concepts'> {
  concepts: Record<string, SerializedConceptContextRecord>;
}

export interface SerializedStudioBundle extends Omit<StudioBundle, 'courses'> {
  courses: SerializedCompiledCourse[];
}

export interface SerializedPortableBundle extends Omit<PortableBundle, 'course'> {
  course: SerializedCompiledCourse;
}

function indexModuleBlocks(modules: CompiledCourse['modules']): {
  concepts: Map<string, CompiledConceptBlock>;
  duplicateConceptIds: Set<string>;
  compares: Map<string, CompiledCompareBlock>;
  duplicateCompareIds: Set<string>;
} {
  const concepts = new Map<string, CompiledConceptBlock>();
  const duplicateConceptIds = new Set<string>();
  const compares = new Map<string, CompiledCompareBlock>();
  const duplicateCompareIds = new Set<string>();

  for (const mod of modules) {
    for (const block of mod.blocks) {
      if (block.type === 'concept') {
        if (concepts.has(block.id)) {
          duplicateConceptIds.add(block.id);
        } else {
          concepts.set(block.id, block);
        }
      } else if (block.type === 'compare') {
        if (compares.has(block.id)) {
          duplicateCompareIds.add(block.id);
        } else {
          compares.set(block.id, block);
        }
      }
    }
  }

  return { concepts, duplicateConceptIds, compares, duplicateCompareIds };
}

function isSameBlock<T>(a: T | undefined, b: T): boolean {
  if (!a) return false;
  if (a === b) return true;
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Deduplicates serialized `course.concepts` payloads whose `CompiledConceptBlock`
 * and `CompiledCompareBlock` objects already live inside `course.modules[].blocks`.
 *
 * - Full-course & single-module bundles drop duplicate concept/comparison payloads
 *   while preserving exact lossless reconstruction via `hydrateCompiledCourse()`.
 * - Empty-module exam slices (`exam:<id>`) retain all inline payloads untouched so
 *   ContextDrawer works standalone without modules.
 */
export function dehydrateCompiledCourse(course: CompiledCourse): SerializedCompiledCourse {
  if (!course.modules || course.modules.length === 0) {
    return { ...course };
  }

  const { concepts: moduleConcepts, duplicateConceptIds, compares: moduleCompares, duplicateCompareIds } =
    indexModuleBlocks(course.modules);

  const dehydratedConcepts: Record<string, SerializedConceptContextRecord> = {};

  for (const [cid, record] of Object.entries(course.concepts)) {
    const modConcept = duplicateConceptIds.has(cid) ? undefined : moduleConcepts.get(cid);
    const omitConcept = isSameBlock(modConcept, record.concept);

    const comparisons = record.relatedComparisons ?? [];
    const out: SerializedConceptContextRecord = {
      ...(omitConcept ? {} : { concept: record.concept }),
      moduleTitle: record.moduleTitle,
      relatedQuestionIds: record.relatedQuestionIds,
    };

    if (comparisons.length > 0) {
      const canRefAllComparisons = comparisons.every(
        (cmp) =>
          !duplicateCompareIds.has(cmp.id) &&
          isSameBlock(moduleCompares.get(cmp.id), cmp),
      );
      if (canRefAllComparisons) {
        out.relatedComparisonIds = comparisons.map((cmp) => cmp.id);
      } else {
        out.relatedComparisons = comparisons;
      }
    }

    dehydratedConcepts[cid] = out;
  }

  return {
    ...course,
    concepts: dehydratedConcepts,
  };
}

/**
 * Losslessly restores `course.concepts[cid].concept` and `relatedComparisons`
 * references from `course.modules[].blocks` at app startup (~1ms).
 *
 * Legacy already-hydrated bundles and standalone exam slices pass through intact.
 */
export function hydrateCompiledCourse(
  input: CompiledCourse | SerializedCompiledCourse,
): CompiledCourse {
  const entries = Object.entries(input.concepts ?? {});
  const needsHydration = entries.some(
    ([, rec]) =>
      !rec.concept ||
      Array.isArray((rec as SerializedConceptContextRecord).relatedComparisonIds) ||
      !Array.isArray(rec.relatedComparisons),
  );

  if (!needsHydration) {
    return input as CompiledCourse;
  }

  const { concepts: moduleConcepts, compares: moduleCompares } = indexModuleBlocks(
    input.modules ?? [],
  );

  const hydratedConcepts: Record<string, ConceptContextRecord> = {};

  for (const [cid, rawRec] of entries) {
    const rec = rawRec as SerializedConceptContextRecord;
    const concept = rec.concept ?? moduleConcepts.get(cid);
    if (!concept) {
      throw new Error(
        `Cannot hydrate concept "${cid}" in course "${input.meta?.id ?? 'unknown'}": missing both inline concept and module block.`,
      );
    }

    let relatedComparisons: CompiledCompareBlock[];
    if (Array.isArray(rec.relatedComparisonIds)) {
      const resolved: CompiledCompareBlock[] = [];
      const seenIds = new Set<string>();
      for (const cmpId of rec.relatedComparisonIds) {
        const block = moduleCompares.get(cmpId);
        if (block) {
          resolved.push(block);
          seenIds.add(cmpId);
        }
      }
      if (Array.isArray(rec.relatedComparisons)) {
        for (const inlineCmp of rec.relatedComparisons) {
          if (!seenIds.has(inlineCmp.id)) {
            resolved.push(inlineCmp);
          }
        }
      }
      relatedComparisons = resolved;
    } else {
      relatedComparisons = rec.relatedComparisons ?? [];
    }

    hydratedConcepts[cid] = {
      concept,
      moduleTitle: rec.moduleTitle,
      relatedComparisons,
      relatedQuestionIds: rec.relatedQuestionIds ?? [],
    };
  }

  return {
    ...input,
    concepts: hydratedConcepts,
  };
}

export function dehydrateStudioBundle(bundle: StudioBundle): SerializedStudioBundle {
  return {
    ...bundle,
    courses: bundle.courses.map(dehydrateCompiledCourse),
  };
}

export function hydrateStudioBundle(
  bundle: StudioBundle | SerializedStudioBundle,
): StudioBundle {
  return {
    ...bundle,
    courses: bundle.courses.map(hydrateCompiledCourse),
  };
}

export function dehydratePortableBundle(bundle: PortableBundle): SerializedPortableBundle {
  return {
    ...bundle,
    course: dehydrateCompiledCourse(bundle.course),
  };
}

export function hydratePortableBundle(
  bundle: PortableBundle | SerializedPortableBundle,
): PortableBundle {
  return {
    ...bundle,
    course: hydrateCompiledCourse(bundle.course),
  };
}

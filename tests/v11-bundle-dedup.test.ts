import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCourseDir, slicePortableCourse } from '../packages/compiler/index';
import {
  dehydrateCompiledCourse,
  dehydratePortableBundle,
  dehydrateStudioBundle,
  hydrateCompiledCourse,
  hydratePortableBundle,
  hydrateStudioBundle,
} from '../packages/schema/bundle-codec';
import type { PortableBundle, StudioBundle } from '../packages/schema/index';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLE_COURSE_DIR = path.join(ROOT_DIR, 'courses', 'database-systems');

test('1. dehydrateCompiledCourse + hydrateCompiledCourse: lossless round-trip & substantial size savings', async () => {
  const { course } = await compileCourseDir(SAMPLE_COURSE_DIR);
  const originalJson = JSON.stringify(course);
  const baseline = JSON.parse(originalJson);
  const dehydrated = dehydrateCompiledCourse(course);
  const dehydratedJson = JSON.stringify(dehydrated);

  // Serialized size drops substantially when modules.length > 0
  const savedBytes = Buffer.byteLength(originalJson, 'utf8') - Buffer.byteLength(dehydratedJson, 'utf8');
  assert.ok(
    savedBytes > 50_000,
    `Expected > 50 KB savings on database-systems sample course, got ${savedBytes} bytes`,
  );

  // Every concept record omits inline concept payload (all live in modules)
  const conceptIds = Object.keys(course.concepts);
  assert.ok(conceptIds.length > 0);
  for (const cid of conceptIds) {
    assert.equal(dehydrated.concepts[cid].concept, undefined, `concept "${cid}" should be deduplicated`);
    if (course.concepts[cid].relatedComparisons.length > 0) {
      assert.equal(dehydrated.concepts[cid].relatedComparisons, undefined);
      assert.deepEqual(
        dehydrated.concepts[cid].relatedComparisonIds,
        course.concepts[cid].relatedComparisons.map((c) => c.id),
      );
    }
  }

  // Simulate JSON wire round-trip and hydrate
  const restored = hydrateCompiledCourse(JSON.parse(dehydratedJson));
  for (const cid of conceptIds) {
    assert.deepEqual(restored.concepts[cid].concept, baseline.concepts[cid].concept);
    assert.deepEqual(
      restored.concepts[cid].relatedComparisons,
      baseline.concepts[cid].relatedComparisons,
    );
    assert.deepEqual(restored.concepts[cid].moduleTitle, baseline.concepts[cid].moduleTitle);
    assert.deepEqual(
      restored.concepts[cid].relatedQuestionIds,
      baseline.concepts[cid].relatedQuestionIds,
    );
  }
  assert.deepEqual(restored, baseline);
});

test('2. exam:<id> slice (empty modules) retains inline concept & relatedComparisons losslessly', async () => {
  const { course } = await compileCourseDir(SAMPLE_COURSE_DIR);
  const examId = course.exams[0].id;
  const portable: PortableBundle = slicePortableCourse(course, `exam:${examId}`);
  const baseline = JSON.parse(JSON.stringify(portable));

  assert.equal(portable.targetType, 'exam');
  assert.equal(portable.course.modules.length, 0);

  const dehydrated = dehydratePortableBundle(portable);
  const wire = JSON.parse(JSON.stringify(dehydrated));

  // Every concept & relatedComparisons must remain inline when modules is empty
  for (const [cid, rec] of Object.entries(baseline.course.concepts as Record<string, any>)) {
    assert.deepEqual(wire.course.concepts[cid].concept, rec.concept);
    assert.deepEqual(wire.course.concepts[cid].relatedComparisons, rec.relatedComparisons);
    assert.equal(wire.course.concepts[cid].relatedComparisonIds, undefined);
  }

  const hydrated = hydratePortableBundle(wire);
  assert.deepEqual(hydrated, baseline);
});

test('3. module:<id> single-module slice deduplicates in-module concepts while keeping cross-module concepts inline', async () => {
  const { course } = await compileCourseDir(SAMPLE_COURSE_DIR);
  assert.ok(course.modules.length >= 2, 'Sample course should have at least 2 modules');
  const mod0 = course.modules[0];
  const mod1 = course.modules[1];

  const portable = slicePortableCourse(course, `module:${mod0.meta.id}`);
  const baseline = JSON.parse(JSON.stringify(portable));
  const dehydrated = dehydratePortableBundle(portable);
  const wire = JSON.parse(JSON.stringify(dehydrated));

  // Concepts inside mod0 should be omitted from concepts map
  for (const cid of mod0.conceptIds) {
    assert.equal(wire.course.concepts[cid].concept, undefined);
  }
  // Concepts from mod1 (not in sliced modules) must remain inline for ContextDrawer prereq lookups
  for (const cid of mod1.conceptIds) {
    assert.deepEqual(wire.course.concepts[cid].concept, baseline.course.concepts[cid].concept);
  }

  const hydrated = hydratePortableBundle(wire);
  assert.deepEqual(hydrated.course.concepts, baseline.course.concepts);
});

test('4. legacy already-hydrated bundles pass through hydrateCompiledCourse / hydrateStudioBundle unchanged', async () => {
  const { course } = await compileCourseDir(SAMPLE_COURSE_DIR);
  const baselineCourse = JSON.parse(JSON.stringify(course));
  const legacyStudio: StudioBundle = {
    version: '1.0',
    generatedAt: '2026-12-29T00:00:00.000Z',
    courses: [baselineCourse],
  };

  const hydrated = hydrateStudioBundle(legacyStudio);
  assert.strictEqual(
    hydrated.courses[0],
    legacyStudio.courses[0],
    'Legacy already-hydrated course should pass through with zero mutation/copy',
  );
  assert.deepEqual(hydrated.courses[0], baselineCourse);
});

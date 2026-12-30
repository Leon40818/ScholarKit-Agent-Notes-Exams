import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as viteBuild } from 'vite';
import YAML from 'yaml';
import type { StudioBundle } from '@schema/index';
import {
  dehydratePortableBundle,
  dehydrateStudioBundle,
} from '@schema/bundle-codec';
import { compileCourseDir, slicePortableCourse } from './index';
import { auditCourseDir } from './audit/index';

const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function getFlag(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

function hasFlag(args: string[], name: string): boolean {
  return args.includes(name);
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function cmdInit(args: string[]) {
  const courseDir = path.resolve(getFlag(args, '--course-dir') || path.join(process.cwd(), 'outputs'));
  const courseId = getFlag(args, '--id') || 'course-notes';
  const titleEn = getFlag(args, '--title-en') || 'Course Handbook';
  const titleZh = getFlag(args, '--title-zh') || '课程知识手册';
  const code = getFlag(args, '--code');
  const semester = getFlag(args, '--semester');

  await fs.mkdir(path.join(courseDir, 'modules'), { recursive: true });
  await fs.mkdir(path.join(courseDir, 'exams'), { recursive: true });
  await fs.mkdir(path.join(courseDir, 'assets'), { recursive: true });

  const manifestPath = path.join(courseDir, 'course.yaml');
  let createdManifest = false;
  if (!(await exists(manifestPath))) {
    const manifest: Record<string, unknown> = {
      id: courseId,
      ...(code ? { code } : {}),
      ...(semester ? { semester } : {}),
      title: { en: titleEn, zh: titleZh },
      description: {
        en: `Self-study notes, revision concepts, and mock exams for ${titleEn}.`,
        zh: `${titleZh} 的双语自学讲义、考前速记与交互式模拟题库。`,
      },
      defaultLanguageMode: 'en_zh',
      sources: [],
      glossary: [],
    };
    await fs.writeFile(manifestPath, YAML.stringify(manifest), 'utf8');
    createdManifest = true;
  }

  console.log(
    JSON.stringify(
      {
        status: 'ok',
        course_dir: courseDir,
        manifest: manifestPath,
        created_manifest: createdManifest,
      },
      null,
      2,
    ),
  );
}

async function cmdCheck(args: string[]) {
  const courseDir = path.resolve(getFlag(args, '--course-dir') || path.join(process.cwd(), 'outputs'));
  const examIdFilter = getFlag(args, '--exam-id');

  const { course, warnings } = await compileCourseDir(courseDir);
  if (examIdFilter && !course.exams.some((e) => e.id === examIdFilter)) {
    throw new Error(`Exam "${examIdFilter}" was not found under ${path.join(courseDir, 'exams')}.`);
  }

  const targetExam = examIdFilter
    ? course.exams.find((e) => e.id === examIdFilter)
    : undefined;

  console.log(
    JSON.stringify(
      {
        status: 'ok',
        course_dir: courseDir,
        course_id: course.meta.id,
        modules: course.modules.length,
        concepts: Object.keys(course.concepts).length,
        exams: course.exams.length,
        questions: course.exams.reduce((s, e) => s + e.questions.length, 0),
        ...(targetExam
          ? {
              checked_exam: {
                id: targetExam.id,
                questions: targetExam.questions.length,
                total_marks: targetExam.totalMarks,
                time_limit_minutes: targetExam.timeLimitMinutes,
              },
            }
          : {}),
        warnings,
      },
      null,
      2,
    ),
  );
}

async function cmdBuild(args: string[]) {
  const courseDir = path.resolve(getFlag(args, '--course-dir') || path.join(process.cwd(), 'outputs'));
  const target = getFlag(args, '--target');
  const skipStudio = hasFlag(args, '--skip-studio');
  const skipPortable = hasFlag(args, '--skip-portable');
  const outStudio = path.resolve(getFlag(args, '--out-studio') || path.join(courseDir, 'site'));
  const defaultPortablePath = target
    ? path.join(
        courseDir,
        target.startsWith('exam:') ? 'practice' : 'portable',
        `${target.replace(/^(module|exam):/, '')}.html`,
      )
    : path.join(courseDir, 'index.html');
  const outPortable = path.resolve(getFlag(args, '--out-portable') || defaultPortablePath);

  const { course, warnings } = await compileCourseDir(courseDir);
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'scholarkit-build-'));

  try {
    let builtStudio: string | null = null;
    let builtPortable: string | null = null;

    if (!skipStudio) {
      const studioJsonPath = path.join(tmpDir, 'studio-bundle.json');
      const studioBundle: StudioBundle = {
        version: '1.0',
        generatedAt: new Date().toISOString(),
        courses: [course],
      };
      await fs.writeFile(
        studioJsonPath,
        JSON.stringify(dehydrateStudioBundle(studioBundle)),
        'utf8',
      );
      process.env.SCHOLARKIT_STUDIO_BUNDLE = studioJsonPath;

      await viteBuild({
        configFile: path.join(ENGINE_ROOT, 'vite.config.ts'),
        root: ENGINE_ROOT,
        logLevel: 'silent',
        build: {
          outDir: outStudio,
          emptyOutDir: true,
        },
      });
      builtStudio = outStudio;
    }

    if (!skipPortable) {
      const portableJsonPath = path.join(tmpDir, 'portable-bundle.json');
      const portableBundle = slicePortableCourse(course, target);
      await fs.writeFile(
        portableJsonPath,
        JSON.stringify(dehydratePortableBundle(portableBundle)),
        'utf8',
      );
      process.env.SCHOLARKIT_PORTABLE_BUNDLE = portableJsonPath;

      const tmpPortableOut = path.join(tmpDir, 'portable-dist');
      await viteBuild({
        configFile: path.join(ENGINE_ROOT, 'vite.portable.config.ts'),
        root: ENGINE_ROOT,
        logLevel: 'silent',
        build: {
          outDir: tmpPortableOut,
          emptyOutDir: true,
        },
      });

      const producedHtml = path.join(tmpPortableOut, 'portable.html');
      await fs.mkdir(path.dirname(outPortable), { recursive: true });
      await fs.copyFile(producedHtml, outPortable);
      builtPortable = outPortable;
    }

    const stat = builtPortable ? await fs.stat(builtPortable) : null;

    console.log(
      JSON.stringify(
        {
          status: 'ok',
          engine_root: ENGINE_ROOT,
          course_dir: courseDir,
          course_id: course.meta.id,
          target: target || `course:${course.meta.id}`,
          modules: course.modules.length,
          concepts: Object.keys(course.concepts).length,
          exams: course.exams.length,
          studio_dir: builtStudio,
          portable_html: builtPortable,
          portable_kb: stat ? Number((stat.size / 1024).toFixed(1)) : null,
          warnings,
        },
        null,
        2,
      ),
    );
  } finally {
    delete process.env.SCHOLARKIT_STUDIO_BUNDLE;
    delete process.env.SCHOLARKIT_PORTABLE_BUNDLE;
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

async function cmdAudit(args: string[]) {
  const courseDir = path.resolve(getFlag(args, '--course-dir') || path.join(process.cwd(), 'outputs'));
  const scopeRaw = getFlag(args, '--scope') || 'all';
  const scope = (['all', 'notes', 'exams'].includes(scopeRaw) ? scopeRaw : 'all') as
    | 'all'
    | 'notes'
    | 'exams';
  const examId = getFlag(args, '--exam-id');
  const requireV42Meta = hasFlag(args, '--require-v42-meta');

  const report = await auditCourseDir(courseDir, {
    scope,
    examId,
    requireV42Meta,
  });

  console.log(JSON.stringify(report, null, 2));
  if (report.exitCode !== 0) {
    process.exit(report.exitCode);
  }
}

async function main() {
  const [, , subcommand = 'check', ...args] = process.argv;
  if (subcommand === 'init') {
    await cmdInit(args);
  } else if (subcommand === 'check') {
    await cmdCheck(args);
  } else if (subcommand === 'audit') {
    await cmdAudit(args);
  } else if (subcommand === 'build') {
    await cmdBuild(args);
  } else {
    throw new Error(`Unknown subcommand "${subcommand}". Expected: init | check | audit | build.`);
  }
}

main().catch((err) => {
  console.error(
    JSON.stringify(
      {
        status: 'error',
        reason: err instanceof Error ? err.message : String(err),
      },
      null,
      2,
    ),
  );
  process.exit(2);
});

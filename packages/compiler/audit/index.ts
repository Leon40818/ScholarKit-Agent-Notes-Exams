import fs from 'node:fs/promises';
import path from 'node:path';
import { compileCourseDir } from '../index';
import { auditCourseNotes } from './course-audit';
import { auditExamYamlFile } from './exam-audit';
import type { ExamAuditResult, UnifiedAuditReport } from './types';

export * from './types';
export { auditCourseNotes, countEnglishWords, countCjkChars } from './course-audit';
export { auditExamYamlFile } from './exam-audit';

export interface AuditCourseOptions {
  scope?: 'all' | 'notes' | 'exams';
  examId?: string;
  requireV42Meta?: boolean;
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

export async function auditCourseDir(
  courseDir: string,
  options?: AuditCourseOptions,
): Promise<UnifiedAuditReport> {
  const scope = options?.scope ?? 'all';
  const { course, diagnostics } = await compileCourseDir(courseDir, {
    skipExams: scope === 'notes',
    tolerateExamErrors: true,
  });

  const notesResult =
    scope === 'all' || scope === 'notes'
      ? await auditCourseNotes(courseDir, course, diagnostics)
      : undefined;

  let examResults: ExamAuditResult[] | undefined;
  if (scope === 'all' || scope === 'exams') {
    examResults = [];
    const examsDir = path.join(courseDir, 'exams');
    if (await exists(examsDir)) {
      const files = (await fs.readdir(examsDir))
        .filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'))
        .sort();
      for (const file of files) {
        const fullPath = path.join(examsDir, file);
        const res = await auditExamYamlFile(fullPath, course, diagnostics, {
          requireV42Meta: options?.requireV42Meta,
        });
        if (!options?.examId || res.examId === options.examId) {
          examResults.push(res);
        }
      }
    }
    if (options?.examId && examResults.length === 0) {
      throw new Error(`Exam "${options.examId}" not found under ${path.join(courseDir, 'exams')}.`);
    }
  }

  const hardErrorCount =
    (notesResult?.hardErrors.length ?? 0) +
    (examResults?.reduce((s, r) => s + r.hardErrors.length, 0) ?? 0);
  const warningCount =
    (notesResult?.warnings.length ?? 0) +
    (examResults?.reduce((s, r) => s + r.warnings.length, 0) ?? 0);
  const waivedCount =
    (notesResult?.waived.length ?? 0) +
    (examResults?.reduce((s, r) => s + r.waived.length, 0) ?? 0);

  const status: UnifiedAuditReport['status'] =
    hardErrorCount > 0 ? 'fail' : warningCount > 0 ? 'warn' : 'pass';
  const exitCode: 0 | 2 = hardErrorCount > 0 ? 2 : 0;

  return {
    status,
    exitCode,
    courseDir: path.resolve(courseDir),
    courseId: course.meta.id,
    calibrationPolicy: {
      maxRounds: 2,
      note: 'Fix all Layer 1 hard errors first. Address Layer 2 distribution warnings in at most 2 calibration rounds; use bounded waivers (<=20%) with explicit pedagogical justification when a warning reflects an intentional exception.',
    },
    summary: {
      hardErrorCount,
      warningCount,
      waivedCount,
      modulesAudited: notesResult?.modulesAudited ?? 0,
      examsAudited: examResults?.length ?? 0,
    },
    ...(notesResult ? { notes: notesResult } : {}),
    ...(examResults ? { exams: examResults } : {}),
  };
}

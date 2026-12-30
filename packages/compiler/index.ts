import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { buildSkembForCourse } from './embed';
import {
  CourseYamlSchema,
  ExamYamlSchema,
  type CompiledCompareBlock,
  type CompiledConceptBlock,
  type CompiledCourse,
  type CompiledExam,
  type CompiledModule,
  type CompiledOption,
  type CompiledQuestion,
  type CompiledQuestionMedia,
  type CompiledQuestionPart,
  type ConceptContextRecord,
  type GlossaryEntry,
  type PortableBundle,
  type SearchDocument,
  type StudioBundle,
} from '@schema/index';
import {
  dehydratePortableBundle,
  dehydrateStudioBundle,
} from '@schema/bundle-codec';
import {
  compileModuleMarkdown,
  inlineLocalImageAsset,
  renderMarkdownFragment,
  renderMermaidDual,
  type CompileDiagnostic,
} from './markdown';

const ROOT_DIR = process.cwd();
const COURSES_DIR = path.join(ROOT_DIR, 'courses');
const GENERATED_DIR = path.join(ROOT_DIR, 'src', 'generated');

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

function stripHtmlForSearch(html?: string): string {
  if (!html) return '';
  return html
    .replace(/<span class="katex-mathml">[\s\S]*?<\/span>/gi, ' ')
    .replace(/<(script|style|svg)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function collectModuleExtraSearchText(mod: CompiledModule): string {
  const chunks: string[] = [];
  for (const block of mod.blocks) {
    if (block.type === 'compare') {
      chunks.push(block.title);
      if (block.headers.length > 0) chunks.push(block.headers.join(' '));
      if (block.headersZh?.length) chunks.push(block.headersZh.join(' '));
      for (const row of block.rows) {
        chunks.push(row.dimension);
        if (row.dimensionZh) chunks.push(row.dimensionZh);
        for (const c of row.cellsHtml) chunks.push(stripHtmlForSearch(c));
        for (const c of row.cellsZhHtml ?? []) chunks.push(stripHtmlForSearch(c));
      }
    } else if (block.type === 'example') {
      chunks.push(block.title);
      if (block.introHtml) chunks.push(stripHtmlForSearch(block.introHtml));
      if (block.introZhHtml) chunks.push(stripHtmlForSearch(block.introZhHtml));
      for (const step of block.steps) {
        chunks.push(step.label);
        if (step.labelZh) chunks.push(step.labelZh);
        chunks.push(stripHtmlForSearch(step.bodyHtml));
        if (step.bodyZhHtml) chunks.push(stripHtmlForSearch(step.bodyZhHtml));
      }
      if (block.bodyHtml) chunks.push(stripHtmlForSearch(block.bodyHtml));
      if (block.bodyZhHtml) chunks.push(stripHtmlForSearch(block.bodyZhHtml));
    } else if (block.type === 'callout') {
      chunks.push(block.title);
      chunks.push(stripHtmlForSearch(block.bodyHtml));
      if (block.bodyZhHtml) chunks.push(stripHtmlForSearch(block.bodyZhHtml));
    } else if (block.type === 'bilingual') {
      if (block.title) chunks.push(block.title);
      if (block.plainTextEn) chunks.push(block.plainTextEn);
      if (block.plainTextZh) chunks.push(block.plainTextZh);
    }
  }
  return chunks.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

async function compileExamFile(
  filePath: string,
  expectedCourseId: string,
  courseDir: string,
  diagnostics?: CompileDiagnostic[],
): Promise<CompiledExam> {
  const raw = await fs.readFile(filePath, 'utf8');
  const parsed = YAML.parse(raw);
  const exam = ExamYamlSchema.parse(parsed);

  if (exam.courseId !== expectedCourseId) {
    throw new Error(
      `Exam ${filePath} declares courseId="${exam.courseId}", expected "${expectedCourseId}".`,
    );
  }

  const fragOpts = (blockId: string) => ({
    diagnostics,
    filePath,
    blockId,
  });

  const instructionsHtml = exam.instructions
    ? (await renderMarkdownFragment(exam.instructions, `${exam.id}-inst`, courseDir, fragOpts('instructions'))).html
    : undefined;

  const questions: CompiledQuestion[] = [];
  for (const q of exam.questions) {
    const stemRes = await renderMarkdownFragment(q.stem, `${exam.id}-${q.id}-stem`, courseDir, fragOpts(q.id));
    const expRes = await renderMarkdownFragment(q.explanationZh, `${exam.id}-${q.id}-exp`, courseDir, fragOpts(q.id));

    let media: CompiledQuestionMedia[] | undefined;
    if (q.media && q.media.length > 0) {
      media = [];
      for (let i = 0; i < q.media.length; i++) {
        const m = q.media[i];
        const mid = m.id || `${q.id}-m${i + 1}`;
        if (m.type === 'image' && m.src) {
          const dataUri = await inlineLocalImageAsset(m.src, courseDir);
          media.push({
            id: mid,
            type: 'image',
            layout: m.layout,
            caption: m.caption,
            alt: m.alt || m.caption || 'Question illustration',
            dataUri,
          });
        } else if (m.type === 'mermaid' && m.code) {
          const { svgLight, svgDark } = renderMermaidDual(m.code);
          media.push({
            id: mid,
            type: 'mermaid',
            layout: m.layout,
            caption: m.caption,
            svgLight,
            svgDark,
            sourceCode: m.code.trim(),
          });
        } else if (m.type === 'code' && m.code) {
          const fenced = `\`\`\`${m.lang || 'text'}\n${m.code.trim()}\n\`\`\``;
          const codeRes = await renderMarkdownFragment(fenced, `${exam.id}-${mid}`, courseDir, fragOpts(q.id));
          media.push({
            id: mid,
            type: 'code',
            layout: m.layout,
            caption: m.caption,
            codeHtml: codeRes.html,
            sourceCode: m.code.trim(),
          });
        }
      }
    }

    let statementsHtml: string[] | undefined;
    if (q.statements && q.statements.length > 0) {
      statementsHtml = [];
      for (let i = 0; i < q.statements.length; i++) {
        const sRes = await renderMarkdownFragment(
          q.statements[i],
          `${exam.id}-${q.id}-st${i}`,
          courseDir,
          fragOpts(q.id),
        );
        statementsHtml.push(sRes.html);
      }
    }

    let options: CompiledOption[] | undefined;
    if (q.options && q.options.length > 0) {
      options = [];
      for (const opt of q.options) {
        const oRes = await renderMarkdownFragment(
          opt.text,
          `${exam.id}-${q.id}-opt-${opt.key}`,
          courseDir,
          fragOpts(q.id),
        );
        const rRes = await renderMarkdownFragment(
          opt.rationaleZh,
          `${exam.id}-${q.id}-rat-${opt.key}`,
          courseDir,
          fragOpts(q.id),
        );
        options.push({
          key: opt.key,
          html: oRes.html,
          plainText: oRes.plainText,
          rationaleHtml: rRes.html,
        });
      }
    }

    let parts: CompiledQuestionPart[] | undefined;
    if (q.parts && q.parts.length > 0) {
      parts = [];
      for (const p of q.parts) {
        const pStem = await renderMarkdownFragment(p.prompt, `${exam.id}-${q.id}-p-${p.id}`, courseDir, fragOpts(q.id));
        const pRefEn = p.referenceAnswerEn
          ? (await renderMarkdownFragment(p.referenceAnswerEn, `${exam.id}-${q.id}-p-${p.id}-en`, courseDir, fragOpts(q.id))).html
          : undefined;
        const pRefZh = p.referenceAnswerZh
          ? (await renderMarkdownFragment(p.referenceAnswerZh, `${exam.id}-${q.id}-p-${p.id}-zh`, courseDir, fragOpts(q.id))).html
          : undefined;
        parts.push({
          id: p.id,
          label: p.label,
          marks: p.marks,
          kind: p.kind,
          ...(p.difficultyScore !== undefined ? { difficultyScore: p.difficultyScore } : {}),
          ...(p.assessmentType !== undefined ? { assessmentType: p.assessmentType } : {}),
          promptHtml: pStem.html,
          blanks: p.blanks,
          acceptedAnswers: p.acceptedAnswers,
          referenceAnswerEnHtml: pRefEn,
          referenceAnswerZhHtml: pRefZh,
          rubric: p.rubric,
        });
      }
    }

    const referenceAnswerEnHtml = q.referenceAnswerEn
      ? (await renderMarkdownFragment(q.referenceAnswerEn, `${exam.id}-${q.id}-refen`, courseDir, fragOpts(q.id))).html
      : undefined;
    const referenceAnswerZhHtml = q.referenceAnswerZh
      ? (await renderMarkdownFragment(q.referenceAnswerZh, `${exam.id}-${q.id}-refzh`, courseDir, fragOpts(q.id))).html
      : undefined;

    // Strip authoring-only Layer 3 fields (`scenarioRole`, `distractorBasis`, `waivers`) completely
    questions.push({
      id: q.id,
      examId: exam.id,
      courseId: exam.courseId,
      type: q.type,
      marks: q.marks,
      estimatedSec: q.estimatedSec,
      cognitiveLevel: q.cognitiveLevel,
      ...(q.difficultyScore !== undefined ? { difficultyScore: q.difficultyScore } : {}),
      ...(q.assessmentType !== undefined ? { assessmentType: q.assessmentType } : {}),
      conceptIds: q.conceptIds,
      sourceRef: q.sourceRef,
      stemHtml: stemRes.html,
      stemPlain: stemRes.plainText,
      media,
      statementsHtml,
      options,
      answer: q.answer,
      acceptedAnswers: q.acceptedAnswers,
      blanks: q.blanks,
      parts,
      explanationHtml: expRes.html,
      referenceAnswerEnHtml,
      referenceAnswerZhHtml,
      rubric: q.rubric,
      hints: q.hints,
    });
  }

  const totalMarks = questions.reduce((sum, q) => sum + q.marks, 0);

  return {
    id: exam.id,
    courseId: exam.courseId,
    title: exam.title,
    subtitle: exam.subtitle,
    modeDefault: exam.modeDefault,
    timeLimitMinutes: exam.timeLimitMinutes,
    passingPercent: exam.passingPercent,
    totalMarks,
    instructionsHtml,
    questions,
  };
}

export function detectPrereqCycles(
  concepts: Record<string, ConceptContextRecord>,
): string[][] {
  const color = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  const seenSig = new Set<string>();

  const dfs = (u: string) => {
    color.set(u, 1);
    stack.push(u);
    const prereqs = concepts[u]?.concept.prereqs ?? [];
    for (const v of prereqs) {
      if (!concepts[v]) continue;
      const c = color.get(v) ?? 0;
      if (c === 1) {
        const idx = stack.indexOf(v);
        if (idx >= 0) {
          const cycle = [...stack.slice(idx), v];
          const sig = [...cycle.slice(0, -1)].sort().join('|');
          if (!seenSig.has(sig)) {
            seenSig.add(sig);
            cycles.push(cycle);
          }
        }
      } else if (c === 0) {
        dfs(v);
      }
    }
    stack.pop();
    color.set(u, 2);
  };

  for (const cid of Object.keys(concepts)) {
    if ((color.get(cid) ?? 0) === 0) dfs(cid);
  }
  return cycles;
}

export async function compileCourseDir(
  courseDir: string,
  options?: { skipExams?: boolean; tolerateExamErrors?: boolean },
): Promise<{
  course: CompiledCourse;
  warnings: string[];
  diagnostics: CompileDiagnostic[];
}> {
  const warnings: string[] = [];
  const diagnostics: CompileDiagnostic[] = [];
  const manifestPath = path.join(courseDir, 'course.yaml');
  const manifestRaw = await fs.readFile(manifestPath, 'utf8');
  const meta = CourseYamlSchema.parse(YAML.parse(manifestRaw));

  // Compile modules
  const modulesDir = path.join(courseDir, 'modules');
  const modules: CompiledModule[] = [];
  if (await exists(modulesDir)) {
    const files = (await fs.readdir(modulesDir)).filter((f) => f.endsWith('.md')).sort();
    for (const file of files) {
      const fullPath = path.join(modulesDir, file);
      const raw = await fs.readFile(fullPath, 'utf8');
      const compiled = await compileModuleMarkdown(raw, meta.id, fullPath, courseDir, {
        diagnostics,
      });
      modules.push(compiled);
    }
  }
  modules.sort((a, b) => a.meta.order - b.meta.order);

  // Compile exams
  const examsDir = path.join(courseDir, 'exams');
  const exams: CompiledExam[] = [];
  if (!options?.skipExams && (await exists(examsDir))) {
    const files = (await fs.readdir(examsDir))
      .filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'))
      .sort();
    for (const file of files) {
      const fullPath = path.join(examsDir, file);
      try {
        const compiledExam = await compileExamFile(fullPath, meta.id, courseDir, diagnostics);
        exams.push(compiledExam);
      } catch (err) {
        if (!options?.tolerateExamErrors) throw err;
        warnings.push(
          `Deferred exam validation error in ${file}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  // Build concepts lookup & cross-links
  const concepts: Record<string, ConceptContextRecord> = {};
  const allCompareBlocks: CompiledCompareBlock[] = [];

  for (const mod of modules) {
    for (const block of mod.blocks) {
      if (block.type === 'concept') {
        if (concepts[block.id]) {
          throw new Error(`Duplicate concept id "${block.id}" in course "${meta.id}".`);
        }
        concepts[block.id] = {
          concept: block,
          moduleTitle: mod.meta.title,
          relatedComparisons: [],
          relatedQuestionIds: [],
        };
      } else if (block.type === 'compare') {
        allCompareBlocks.push(block);
      }
    }
  }

  // Attach comparisons to concepts
  for (const cmp of allCompareBlocks) {
    for (const cid of cmp.conceptIds) {
      if (concepts[cid]) {
        concepts[cid].relatedComparisons.push(cmp);
      } else {
        warnings.push(`Compare block "${cmp.title}" references unknown concept "${cid}".`);
      }
    }
  }

  // Validate concept prerequisites and DAG acyclicity
  for (const [cid, record] of Object.entries(concepts)) {
    for (const prereq of record.concept.prereqs) {
      if (!concepts[prereq]) {
        const msg = `Concept "${cid}" declares unknown prerequisite "${prereq}".`;
        warnings.push(msg);
        diagnostics.push({
          severity: 'error',
          code: 'DANGLING_PREREQ',
          filePath: manifestPath,
          blockId: cid,
          message: msg,
        });
      }
    }
  }
  const prereqCycles = detectPrereqCycles(concepts);
  for (const cycle of prereqCycles) {
    const msg = `Prerequisite DAG cycle detected: ${cycle.join(' -> ')}.`;
    warnings.push(msg);
    diagnostics.push({
      severity: 'error',
      code: 'PREREQ_DAG_CYCLE',
      filePath: manifestPath,
      blockId: cycle[0],
      message: msg,
    });
  }

  for (const exam of exams) {
    for (const q of exam.questions) {
      for (const cid of q.conceptIds) {
        if (concepts[cid]) {
          concepts[cid].relatedQuestionIds.push(`${exam.id}:${q.id}`);
        } else {
          throw new Error(
            `Exam "${exam.id}" question "${q.id}" references missing conceptId "${cid}".`,
          );
        }
      }
    }
  }

  // Compute reverse `supersededBy` links so RAG & UI warn against outdated ADR/concepts
  for (const [cid, rec] of Object.entries(concepts)) {
    for (const rel of rec.concept.relations ?? []) {
      if (rel.type === 'supersedes' && concepts[rel.targetId]) {
        const target = concepts[rel.targetId].concept;
        const prev = target.supersededBy ?? [];
        if (!prev.includes(cid)) {
          target.supersededBy = [...prev, cid];
        }
      }
    }
  }

  // Merge glossary from course.yaml + auto-seeded concept titles
  const glossary: Record<string, GlossaryEntry> = {};
  for (const entry of meta.glossary) {
    glossary[entry.id] = entry;
  }
  for (const [cid, rec] of Object.entries(concepts)) {
    if (!glossary[cid]) {
      glossary[cid] = {
        id: cid,
        en: rec.concept.titleEn,
        zh: rec.concept.titleZh,
        shortDefEn: rec.concept.plainTextEn.slice(0, 180),
        shortDefZh: rec.concept.plainTextZh.slice(0, 180),
        conceptId: cid,
        moduleId: rec.concept.moduleId,
      };
    }
  }

  // Build bilingual search documents
  const searchDocs: SearchDocument[] = [];
  for (const mod of modules) {
    const extraBlockText = collectModuleExtraSearchText(mod);
    searchDocs.push({
      id: `mod:${meta.id}:${mod.meta.id}`,
      kind: 'module',
      courseId: meta.id,
      targetId: mod.meta.id,
      moduleId: mod.meta.id,
      titleEn: mod.meta.title.en,
      titleZh: mod.meta.title.zh,
      body: [
        mod.meta.summary.en,
        mod.meta.summary.zh,
        mod.meta.objectives.join(' '),
        extraBlockText,
      ]
        .filter(Boolean)
        .join(' '),
      tokens: '',
    });

    for (const block of mod.blocks) {
      if (block.type === 'concept') {
        const c = block as CompiledConceptBlock;
        searchDocs.push({
          id: `concept:${meta.id}:${c.id}`,
          kind: 'concept',
          courseId: meta.id,
          targetId: c.id,
          moduleId: mod.meta.id,
          titleEn: c.titleEn,
          titleZh: c.titleZh,
          body: `${c.plainTextEn} ${c.plainTextZh} ${c.reason || ''}`,
          priority: c.priority,
          tokens: '',
        });
      }
    }
  }

  for (const entry of Object.values(glossary)) {
    searchDocs.push({
      id: `term:${meta.id}:${entry.id}`,
      kind: 'term',
      courseId: meta.id,
      targetId: entry.conceptId || entry.id,
      moduleId: entry.moduleId,
      titleEn: entry.en,
      titleZh: entry.zh,
      body: `${entry.shortDefEn} ${entry.shortDefZh}`,
      tokens: '',
    });
  }

  for (const exam of exams) {
    for (const q of exam.questions) {
      searchDocs.push({
        id: `q:${meta.id}:${exam.id}:${q.id}`,
        kind: 'question',
        courseId: meta.id,
        targetId: q.id,
        examId: exam.id,
        titleEn: `[${q.id.toUpperCase()}] ${q.stemPlain.slice(0, 72)}`,
        titleZh: `${exam.title} · ${q.id.toUpperCase()}`,
        body: `${q.stemPlain} ${q.conceptIds.join(' ')}`,
        tokens: '',
      });
    }
  }

  return {
    course: {
      meta,
      modules,
      exams,
      concepts,
      glossary,
      searchDocs,
    },
    warnings,
    diagnostics,
  };
}

async function compileAllCourses(): Promise<{ courses: CompiledCourse[]; warnings: string[] }> {
  if (!(await exists(COURSES_DIR))) {
    throw new Error(`Courses directory not found: ${COURSES_DIR}`);
  }
  const entries = await fs.readdir(COURSES_DIR, { withFileTypes: true });
  const courseDirs = entries
    .filter((e) => e.isDirectory())
    .map((e) => path.join(COURSES_DIR, e.name))
    .sort();

  const courses: CompiledCourse[] = [];
  const allWarnings: string[] = [];

  for (const dir of courseDirs) {
    if (!(await exists(path.join(dir, 'course.yaml')))) continue;
    const { course, warnings } = await compileCourseDir(dir);
    courses.push(course);
    allWarnings.push(...warnings);
  }

  if (courses.length === 0) {
    throw new Error(`No valid courses (containing course.yaml) found in ${COURSES_DIR}`);
  }

  return { courses, warnings: allWarnings };
}

async function main() {
  const [, , command = 'build', ...args] = process.argv;
  const { courses, warnings } = await compileAllCourses();

  for (const w of warnings) {
    console.warn(`[scholarkit:warn] ${w}`);
  }

  if (command === 'check') {
    const totalModules = courses.reduce((s, c) => s + c.modules.length, 0);
    const totalConcepts = courses.reduce((s, c) => s + Object.keys(c.concepts).length, 0);
    const totalExams = courses.reduce((s, c) => s + c.exams.length, 0);
    const totalQuestions = courses.reduce(
      (s, c) => s + c.exams.reduce((qs, e) => qs + e.questions.length, 0),
      0,
    );
    console.log(
      JSON.stringify(
        {
          status: 'ok',
          courses: courses.length,
          modules: totalModules,
          concepts: totalConcepts,
          exams: totalExams,
          questions: totalQuestions,
          warnings: warnings.length,
        },
        null,
        2,
      ),
    );
    return;
  }

  await fs.mkdir(GENERATED_DIR, { recursive: true });

  if (command === 'build') {
    const bundle: StudioBundle = {
      version: '1.0',
      generatedAt: new Date().toISOString(),
      courses,
    };
    const outPath = path.join(GENERATED_DIR, 'studio-bundle.json');
    await fs.writeFile(outPath, JSON.stringify(dehydrateStudioBundle(bundle)), 'utf8');
    console.log(
      `[scholarkit:compile] Built Studio bundle (${courses.length} course(s)) -> ${path.relative(ROOT_DIR, outPath)}`,
    );

    // Optional Tier-1 build-time `.skemb` Int8 vector generation (`--embed`)
    if (args.includes('--embed')) {
      const baseUrl = process.env.SCHOLARKIT_EMBED_BASE_URL || 'https://api.siliconflow.com/v1';
      const apiKey = process.env.SCHOLARKIT_EMBED_API_KEY || '';
      const model = process.env.SCHOLARKIT_EMBED_MODEL || 'BAAI/bge-m3';
      const dimRaw = process.env.SCHOLARKIT_EMBED_DIM;
      const dimensions = dimRaw ? Number(dimRaw) : undefined;
      const skembDir = path.join(ROOT_DIR, 'public', 'skemb');
      await fs.mkdir(skembDir, { recursive: true });
      for (const course of courses) {
        const skemb = await buildSkembForCourse(course, {
          baseUrl,
          apiKey,
          model,
          ...(dimensions && Number.isFinite(dimensions) && dimensions > 0
            ? { dimensions }
            : {}),
        });
        const skembPath = path.join(skembDir, `${course.meta.id}.skemb.json`);
        await fs.writeFile(skembPath, JSON.stringify(skemb), 'utf8');
        console.log(
          `[scholarkit:embed] Built Tier-1 .skemb (${skemb.chunks.length} chunks, ${skemb.dim}d) -> ${path.relative(ROOT_DIR, skembPath)}`,
        );
      }
    }
    return;
  }

  if (command === 'portable') {
    const targetArgIdx = args.indexOf('--target');
    const targetSpec = targetArgIdx >= 0 ? args[targetArgIdx + 1] : undefined;

    let selectedCourse = courses[0];
    if (targetSpec) {
      if (targetSpec.startsWith('module:')) {
        const modId = targetSpec.slice('module:'.length);
        const foundCourse = courses.find((c) => c.modules.some((m) => m.meta.id === modId));
        if (!foundCourse) throw new Error(`Portable target module not found: ${modId}`);
        selectedCourse = foundCourse;
      } else if (targetSpec.startsWith('exam:')) {
        const examId = targetSpec.slice('exam:'.length);
        const foundCourse = courses.find((c) => c.exams.some((e) => e.id === examId));
        if (!foundCourse) throw new Error(`Portable target exam not found: ${examId}`);
        selectedCourse = foundCourse;
      } else {
        const foundCourse = courses.find((c) => c.meta.id === targetSpec);
        if (!foundCourse) throw new Error(`Portable target course not found: ${targetSpec}`);
        selectedCourse = foundCourse;
      }
    }

    const portableBundle = slicePortableCourse(selectedCourse, targetSpec);
    const outPath = path.join(GENERATED_DIR, 'portable-bundle.json');
    await fs.writeFile(outPath, JSON.stringify(dehydratePortableBundle(portableBundle)), 'utf8');
    console.log(
      `[scholarkit:portable] Prepared portable bundle (${portableBundle.targetType}:${portableBundle.targetId}) -> ${path.relative(ROOT_DIR, outPath)}`,
    );
    return;
  }

  throw new Error(`Unknown command "${command}". Use build | check | portable.`);
}

// BUG-13 FIX: Prune `searchDocs`, `relatedQuestionIds`, `glossary` (and unreachable concepts on exam slices)
// so single-module/single-exam portable bundles never emit dead search routes or unused exam payloads,
// while preserving cross-module concept lookups required by `module:<id>` ContextDrawer & bundle-dedup contracts.
function pruneCourseForSlice(
  course: CompiledCourse,
  keptModules: CompiledModule[],
  keptExams: CompiledExam[],
  sliceMode: 'module' | 'exam',
): CompiledCourse {
  const keptModuleIds = new Set(keptModules.map((m) => m.meta.id));
  const keptExamIds = new Set(keptExams.map((e) => e.id));

  const primaryConceptIds = new Set<string>();
  for (const mod of keptModules) {
    for (const cid of mod.conceptIds) primaryConceptIds.add(cid);
  }
  for (const exam of keptExams) {
    for (const q of exam.questions) {
      for (const cid of q.conceptIds) primaryConceptIds.add(cid);
    }
  }

  // Compute transitive prereq closure for exam slices so every prereq link in ContextDrawer stays valid
  const keptConceptIds = new Set<string>(
    sliceMode === 'module' ? Object.keys(course.concepts) : primaryConceptIds,
  );
  if (sliceMode === 'exam') {
    const queue = Array.from(primaryConceptIds);
    while (queue.length > 0) {
      const cid = queue.pop()!;
      const rec = course.concepts[cid];
      if (!rec) continue;
      for (const prereqId of rec.concept.prereqs) {
        if (course.concepts[prereqId] && !keptConceptIds.has(prereqId)) {
          keptConceptIds.add(prereqId);
          queue.push(prereqId);
        }
      }
    }
  }

  const prunedConcepts: CompiledCourse['concepts'] = {};
  for (const cid of keptConceptIds) {
    const rec = course.concepts[cid];
    if (!rec) continue;
    prunedConcepts[cid] = {
      ...rec,
      relatedQuestionIds: rec.relatedQuestionIds.filter((qid) => {
        const examId = qid.split(':')[0];
        return keptExamIds.has(examId);
      }),
    };
  }

  // Collect term IDs referenced in kept HTML plus primary/kept concept-bound glossary entries
  const referencedTermIds = new Set<string>(primaryConceptIds);
  const scanHtmlForTerms = (html?: string) => {
    if (!html) return;
    for (const m of html.matchAll(/data-term-id="([^"]+)"/g)) {
      referencedTermIds.add(m[1]);
    }
  };
  for (const mod of keptModules) {
    for (const b of mod.blocks) {
      if (b.type === 'prose') scanHtmlForTerms(b.html);
      else if (b.type === 'concept' || b.type === 'bilingual') {
        scanHtmlForTerms(b.enHtml);
        scanHtmlForTerms(b.zhHtml);
      } else if (b.type === 'callout') {
        scanHtmlForTerms(b.bodyHtml);
        scanHtmlForTerms(b.bodyZhHtml);
      } else if (b.type === 'example') {
        scanHtmlForTerms(b.introHtml);
        scanHtmlForTerms(b.introZhHtml);
        scanHtmlForTerms(b.bodyHtml);
        scanHtmlForTerms(b.bodyZhHtml);
        for (const s of b.steps) {
          scanHtmlForTerms(s.bodyHtml);
          scanHtmlForTerms(s.bodyZhHtml);
        }
      } else if (b.type === 'compare') {
        for (const r of b.rows) {
          for (const c of r.cellsHtml) scanHtmlForTerms(c);
          for (const c of r.cellsZhHtml ?? []) scanHtmlForTerms(c);
        }
      }
    }
  }
  for (const exam of keptExams) {
    for (const q of exam.questions) {
      scanHtmlForTerms(q.stemHtml);
      scanHtmlForTerms(q.explanationHtml);
    }
  }

  const prunedGlossary: CompiledCourse['glossary'] = {};
  for (const [termId, entry] of Object.entries(course.glossary)) {
    if (
      referencedTermIds.has(termId) ||
      (entry.conceptId && primaryConceptIds.has(entry.conceptId))
    ) {
      prunedGlossary[termId] = entry;
    }
  }

  const prunedSearchDocs = course.searchDocs.filter((doc) => {
    if (doc.kind === 'module') return keptModuleIds.has(doc.targetId);
    if (doc.kind === 'concept') return primaryConceptIds.has(doc.targetId);
    if (doc.kind === 'question') return Boolean(doc.examId && keptExamIds.has(doc.examId));
    if (doc.kind === 'term') {
      const termId = doc.id.startsWith(`${course.meta.id}:term:`)
        ? doc.id.slice(`${course.meta.id}:term:`.length)
        : doc.targetId;
      return Boolean(prunedGlossary[termId]);
    }
    return false;
  });

  return {
    ...course,
    modules: keptModules,
    exams: keptExams,
    concepts: prunedConcepts,
    glossary: prunedGlossary,
    searchDocs: prunedSearchDocs,
  };
}

export function slicePortableCourse(
  course: CompiledCourse,
  targetSpec?: string,
): PortableBundle {
  let targetCourse = course;
  let targetType: PortableBundle['targetType'] = 'course';
  let targetId = course.meta.id;

  if (targetSpec) {
    if (targetSpec.startsWith('module:')) {
      const modId = targetSpec.slice('module:'.length);
      if (!course.modules.some((m) => m.meta.id === modId)) {
        throw new Error(`Portable target module not found: ${modId}`);
      }
      targetCourse = pruneCourseForSlice(
        course,
        course.modules.filter((m) => m.meta.id === modId),
        [],
        'module',
      );
      targetType = 'module';
      targetId = modId;
    } else if (targetSpec.startsWith('exam:')) {
      const examId = targetSpec.slice('exam:'.length);
      if (!course.exams.some((e) => e.id === examId)) {
        throw new Error(`Portable target exam not found: ${examId}`);
      }
      targetCourse = pruneCourseForSlice(
        course,
        [],
        course.exams.filter((e) => e.id === examId),
        'exam',
      );
      targetType = 'exam';
      targetId = examId;
    } else if (targetSpec !== course.meta.id) {
      throw new Error(`Portable target "${targetSpec}" does not match course "${course.meta.id}".`);
    }
  }

  return {
    version: '1.0',
    generatedAt: new Date().toISOString(),
    targetType,
    targetId,
    course: targetCourse,
  };
}

const isDirectEntry =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]).toLowerCase() ===
    path.resolve(fileURLToPath(import.meta.url)).toLowerCase();

if (isDirectEntry) {
  main().catch((err) => {
    console.error('[scholarkit:error]', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

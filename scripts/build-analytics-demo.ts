import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as viteBuild } from 'vite';
import type { StudioBundle } from '@schema/index';
import { dehydrateStudioBundle } from '@schema/bundle-codec';
import { compileCourseDir } from '../packages/compiler/index';

const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function getFlag(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

async function main() {
  const args = process.argv.slice(2);
  const courseDirFlag = getFlag(args, '--course-dir');
  const outFlag = getFlag(args, '--out');

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'scholarkit-analytics-demo-'));
  const prevBundleEnv = process.env.SCHOLARKIT_STUDIO_BUNDLE;
  const prevOutEnv = process.env.SCHOLARKIT_DEMO_OUT_DIR;

  try {
    if (courseDirFlag) {
      const courseDir = path.resolve(courseDirFlag);
      const { course } = await compileCourseDir(courseDir);
      const bundlePath = path.join(tmpDir, 'studio-bundle.json');
      const studioBundle: StudioBundle = {
        version: '1.0',
        generatedAt: new Date().toISOString(),
        courses: [course],
      };
      await fs.writeFile(bundlePath, JSON.stringify(dehydrateStudioBundle(studioBundle)), 'utf8');
      process.env.SCHOLARKIT_STUDIO_BUNDLE = bundlePath;
    }

    const outDir = outFlag ? path.dirname(path.resolve(outFlag)) : path.join(ENGINE_ROOT, 'dist', 'demo');
    const outFile = outFlag ? path.resolve(outFlag) : path.join(outDir, 'demo-analytics.html');
    const buildTmpOut = path.join(tmpDir, 'out');
    process.env.SCHOLARKIT_DEMO_OUT_DIR = buildTmpOut;

    await viteBuild({
      configFile: path.join(ENGINE_ROOT, 'vite.analytics-demo.config.ts'),
      logLevel: 'warn',
    });

    await fs.mkdir(outDir, { recursive: true });
    const builtHtml = path.join(buildTmpOut, 'demo-analytics.html');
    await fs.copyFile(builtHtml, outFile);
    const stat = await fs.stat(outFile);
    console.log(
      JSON.stringify(
        {
          status: 'ok',
          output: outFile,
          size_kb: Math.round((stat.size / 1024) * 10) / 10,
          source_course_dir: courseDirFlag ? path.resolve(courseDirFlag) : 'built-in-template',
        },
        null,
        2,
      ),
    );
  } finally {
    if (prevBundleEnv === undefined) delete process.env.SCHOLARKIT_STUDIO_BUNDLE;
    else process.env.SCHOLARKIT_STUDIO_BUNDLE = prevBundleEnv;
    if (prevOutEnv === undefined) delete process.env.SCHOLARKIT_DEMO_OUT_DIR;
    else process.env.SCHOLARKIT_DEMO_OUT_DIR = prevOutEnv;
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

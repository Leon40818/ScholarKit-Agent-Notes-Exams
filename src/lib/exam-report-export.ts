import type { CompiledCourse } from '@schema/index';
import type { ExamDiagnosticsReport } from '@/lib/exam-diagnostics';
import { formatTimer } from '@/lib/utils';

export type ReportSkinId = 'host' | 'onyx' | 'ivory' | 'cobalt';
export type ReportLayoutMode = 'scroll' | 'card_4_5' | 'card_16_9';

export interface ReportSkinPalette {
  id: ReportSkinId;
  labelZh: string;
  labelEn: string;
  bg: string;
  card: string;
  cardBorder: string;
  fg: string;
  muted: string;
  accent: string;
  accent2: string;
  ok: string;
  warn: string;
  bad: string;
  isLight: boolean;
}

export const REPORT_SKINS: Record<Exclude<ReportSkinId, 'host'>, ReportSkinPalette> = {
  onyx: {
    id: 'onyx',
    labelZh: '午夜流光 (Onyx)',
    labelEn: 'Midnight Onyx',
    bg: '#07080F',
    card: '#121524',
    cardBorder: '#232842',
    fg: '#F8FAFC',
    muted: '#94A3B8',
    accent: '#8B5CF6',
    accent2: '#22D3EE',
    ok: '#34D399',
    warn: '#FBBF24',
    bad: '#FB7185',
    isLight: false,
  },
  ivory: {
    id: 'ivory',
    labelZh: '艺术刊物 (Ivory Paper)',
    labelEn: 'Ivory Editorial',
    bg: '#F7F2E8',
    card: '#FFFDF9',
    cardBorder: '#E5DCCB',
    fg: '#1C1917',
    muted: '#6B6257',
    accent: '#C2410C',
    accent2: '#D97706',
    ok: '#15803D',
    warn: '#B45309',
    bad: '#BE123C',
    isLight: true,
  },
  cobalt: {
    id: 'cobalt',
    labelZh: '星海熔金 (Cobalt)',
    labelEn: 'Starlight Cobalt',
    bg: '#090E1E',
    card: '#131C3A',
    cardBorder: '#243261',
    fg: '#F8FAFC',
    muted: '#9FB1D4',
    accent: '#F59E0B',
    accent2: '#FB7185',
    ok: '#34D399',
    warn: '#FBBF24',
    bad: '#FB7185',
    isLight: false,
  },
};

function normalizeColorToHex(raw: string, fallback: string): string {
  const val = raw.trim();
  if (!val) return fallback;
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(val)) return val;
  if (typeof document === 'undefined') return fallback;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) return fallback;
    ctx.fillStyle = fallback;
    ctx.fillStyle = val;
    ctx.fillRect(0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    const hex = (n: number) => n.toString(16).padStart(2, '0');
    return `#${hex(data[0])}${hex(data[1])}${hex(data[2])}`;
  } catch {
    return fallback;
  }
}

function truncateVisualWidth(raw: string, maxUnits: number): string {
  let units = 0;
  let out = '';
  for (const ch of raw) {
    const cp = ch.codePointAt(0) ?? 0;
    const w = cp > 0x2e80 ? 2 : 1;
    if (units + w > maxUnits) {
      return `${out.trimEnd()}…`;
    }
    units += w;
    out += ch;
  }
  return out;
}

export function resolveHostPalette(): ReportSkinPalette {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { ...REPORT_SKINS.onyx, id: 'host', labelZh: '跟随当前主题', labelEn: 'Follow Theme' };
  }
  const styles = window.getComputedStyle(document.documentElement);
  const isDark = document.documentElement.classList.contains('dark');
  const getVar = (name: string, fb: string) =>
    normalizeColorToHex(styles.getPropertyValue(name).trim() || fb, fb);
  return {
    id: 'host',
    labelZh: '跟随当前主题',
    labelEn: 'Follow Theme',
    bg: getVar('--background', isDark ? '#0f172a' : '#f8fafc'),
    card: getVar('--surface', isDark ? '#182235' : '#ffffff'),
    cardBorder: getVar('--border', isDark ? '#334155' : '#e2e8f0'),
    fg: getVar('--foreground', isDark ? '#f8fafc' : '#0f172a'),
    muted: getVar('--muted-foreground', isDark ? '#94a3b8' : '#64748b'),
    accent: getVar('--primary', '#2563eb'),
    accent2: getVar('--sem-l4', '#0891b2'),
    ok: getVar('--sem-ok', '#16a34a'),
    warn: getVar('--sem-warn', '#d97706'),
    bad: getVar('--sem-core', '#dc2626'),
    isLight: !isDark,
  };
}

export function getReportSkinPalette(skin: ReportSkinId): ReportSkinPalette {
  if (skin === 'host') return resolveHostPalette();
  return REPORT_SKINS[skin] ?? REPORT_SKINS.onyx;
}

function escapeXml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface ExamReportExportOptions {
  skin: ReportSkinId;
  layout: ReportLayoutMode;
  redactSensitive: boolean;
  locale: 'zh-CN' | 'en';
  courseCode?: string;
}

/**
 * Builds a sanitized, 100% API-key-free JSON diagnostic package ready for external LLMs
 * or archival review.
 */
export function buildSanitizedExamDiagnosticsJson(
  report: ExamDiagnosticsReport,
  course: CompiledCourse,
  options: { redactSensitive: boolean },
): string {
  const topConceptSummaries = report.conceptMatrix.slice(0, 8).map((row) => {
    const rec = course.concepts[row.conceptId]?.concept;
    return {
      conceptId: options.redactSensitive ? `concept_${row.conceptId.slice(0, 4)}` : row.conceptId,
      title: options.redactSensitive ? 'Redacted Concept' : `${row.titleEn} / ${row.titleZh}`,
      scorePct: row.scorePct,
      masteryScore: row.masteryScore,
      remediationPriority: row.remediationPriority,
      highRiskBlindspots: row.highRiskCount,
      slowWrong: row.slowWrongCount,
      fastWrong: row.fastWrongCount,
      luckyGuess: row.luckyGuessCount,
      ...(options.redactSensitive
        ? {}
        : { summaryEn: (rec?.plainTextEn ?? '').slice(0, 260) }),
    };
  });

  const payload = {
    schema: 'scholarkit-exam-diagnostics-v4.2',
    generatedAt: new Date().toISOString(),
    redacted: options.redactSensitive,
    exam: {
      id: options.redactSensitive ? 'redacted-exam' : report.examId,
      title: options.redactSensitive ? 'Mock Exam Diagnostic Report' : report.title,
      course: options.redactSensitive ? 'Redacted Course' : course.meta.code || course.meta.id,
      scorePct: report.scorePct,
      accuracyPct: report.accuracyPct,
      earnedMarks: report.earnedMarks,
      totalMarks: report.totalMarks,
      passingPercent: report.passingPercent,
      passed: report.passed,
      elapsedSec: report.elapsedSec,
      avgSecPerQuestion: report.avgSecPerQuestion,
      deltaFromHistoryPct: report.deltaFromHistoryPct,
    },
    badges: report.badges.map((b) => b.labelEn),
    difficultyLadder: report.difficultyBands,
    difficultyCliff: report.difficultyCliff,
    assessmentTypes: report.assessmentTypes.map((t) => ({
      type: t.type,
      accuracyPct: t.accuracyPct,
      lostMarks: t.lostMarks,
      lostSharePct: t.lostSharePct,
    })),
    pacing: {
      avgActualSec: report.pacing.avgActualSec,
      avgEstimatedSec: report.pacing.avgEstimatedSec,
      paceDeviationPct: report.pacing.paceDeviationPct,
      earlyAccuracyPct: report.pacing.earlyAccuracyPct,
      midAccuracyPct: report.pacing.midAccuracyPct,
      lateAccuracyPct: report.pacing.lateAccuracyPct,
      endCollapseDetected: report.pacing.endCollapseDetected,
      timeSinkCount: report.pacing.timeSinks.length,
    },
    speedAccuracyQuadrants: report.quadrants.counts,
    answerChangeAudit: report.answerChangeAudit,
    confidenceCalibration: {
      matrix: report.confidenceCalibration.matrix,
      highRiskBlindspotCount: report.confidenceCalibration.highRiskBlindspots.length,
      luckyGuessCount: report.confidenceCalibration.luckyGuesses.length,
    },
    priorityConcepts: topConceptSummaries,
  };

  return JSON.stringify(payload, null, 2);
}

/**
 * Builds a structured prompt for external AI (ChatGPT / DeepSeek / Claude) OR the built-in `exam_coach` skill.
 */
export function buildExamCoachPrompt(
  report: ExamDiagnosticsReport,
  course: CompiledCourse,
  options: {
    locale: 'zh-CN' | 'en';
    dueFsrsCount: number;
    daysUntilExam?: number | null;
  },
): string {
  const isEn = options.locale === 'en';
  const jsonPack = buildSanitizedExamDiagnosticsJson(report, course, { redactSensitive: false });
  const examCountdownLine =
    options.daysUntilExam !== null && options.daysUntilExam !== undefined
      ? isEn
        ? `Days until exam: ${options.daysUntilExam} day(s)`
        : `距离正式考试：${options.daysUntilExam} 天`
      : isEn
        ? 'Days until exam: Not set (default to a 7-day intensive sprint plan)'
        : '距离正式考试：未设置（请默认制定 7 天高效提分计划）';

  if (isEn) {
    return [
      'Please act as my Post-Exam Diagnostic & Study Planning Coach (`exam_coach`).',
      `${examCountdownLine} · Current spaced-review flashcards due: ${options.dueFsrsCount}.`,
      '',
      'Using the 8-dimension diagnostic JSON below, deliver:',
      '1. **Root-Cause Score Loss Attribution**: clearly separate Knowledge Gaps vs. Pacing/Carelessness (Fast-Wrong / Time-Sinks / Answer-Change reversals) vs. Specific Assessment-Type Strategy gaps.',
      '2. **Day-by-Day Actionable Study Schedule**: exact concept cards to review, daily flashcard review load, and targeted question types to drill.',
      '3. **Weakest Assessment-Type Playbook + 2–3 Targeted Variant Micro-Drill Questions** (with answers & option-by-option explanations tucked at the end).',
      '',
      '```json',
      jsonPack,
      '```',
    ].join('\n');
  }

  return [
    '请你作为「考后诊断与学习规划师 (`exam_coach`)」，结合我本场的 8 维考试诊断数据为我生成专属学习与提分方案。',
    `${examCountdownLine} · 当前待复习记忆卡片负荷：${options.dueFsrsCount} 张。`,
    '',
    '请严格按以下 3 个模块输出：',
    '1. **失分归因诊断**：明确拆分「核心知识缺口」vs「审题/节奏失误（快而错、时间沉没、对改错）」vs「薄弱考察类型解题策略缺失」；',
    '2. **按天可执行的复习日程表**：结合距考天数与每日记忆卡片复习量，具体到每天看哪几张知识卡、刷哪组闪卡、练哪类题型；',
    '3. **最薄弱考察类型破题方法论 + 2–3 道即时定向变式微练题**（先出题给提示，答案与逐项排错解析放在文末分隔线后）。',
    '',
    '```json',
    jsonPack,
    '```',
  ].join('\n');
}

/**
 * Generates structured Markdown review report for Notion / Obsidian / Feishu.
 */
export function buildExamReportMarkdown(
  report: ExamDiagnosticsReport,
  options: { redactSensitive: boolean; locale: 'zh-CN' | 'en'; courseCode?: string },
): string {
  const isEn = options.locale === 'en';
  const headingTitle = options.redactSensitive
    ? isEn
      ? 'Mock Exam Diagnostic Report'
      : '模拟考诊断复盘报告'
    : `${options.courseCode ? `[${options.courseCode}] ` : ''}${report.title}`;

  const lines: string[] = [
    `# ${headingTitle}`,
    '',
    `> **${isEn ? 'Score' : '总分'}**: ${report.earnedMarks}/${report.totalMarks} (${report.scorePct}%, ${report.passed ? (isEn ? 'PASSED' : '达标') : isEn ? 'BELOW TARGET' : '未达标'}) · **${isEn ? 'Accuracy' : '正确率'}**: ${report.accuracyPct}% · **${isEn ? 'Time' : '总耗时'}**: ${formatTimer(report.elapsedSec)} (${report.avgSecPerQuestion}s/Q)`,
    `> **${isEn ? 'Takeaway' : '核心策略结论'}**: ${isEn ? report.strategyOneLinerEn : report.strategyOneLinerZh}`,
    '',
    `## ${isEn ? '1. Difficulty Ladder (1–10)' : '一、1–10 难度阶梯表现'}`,
    '',
    `| ${isEn ? 'Band' : '难度档'} | ${isEn ? 'Questions' : '题数'} | ${isEn ? 'Accuracy' : '正确率'} | ${isEn ? 'Avg Time' : '题均耗时'} |`,
    '| :--- | :---: | :---: | :---: |',
    ...report.difficultyBands.map(
      (b) => `| ${b.rangeLabel} ${isEn ? b.labelEn : b.labelZh} | ${b.questionCount} | ${b.accuracyPct}% | ${b.avgTimeSec}s |`,
    ),
    '',
  ];

  if (report.difficultyCliff) {
    lines.push(`- **${isEn ? 'Cliff Detected' : '能力断层'}**: ${isEn ? report.difficultyCliff.summaryEn : report.difficultyCliff.summaryZh}`, '');
  }

  if (report.assessmentTypes.length > 0) {
    lines.push(
      `## ${isEn ? '2. Assessment Types' : '二、考察类型薄弱排行'}`,
      '',
      `| ${isEn ? 'Assessment Type' : '考察类型'} | ${isEn ? 'Items' : '题数'} | ${isEn ? 'Score Rate' : '得分率'} | ${isEn ? 'Lost Share' : '失分占比'} |`,
      '| :--- | :---: | :---: | :---: |',
      ...report.assessmentTypes.map(
        (t) => `| ${isEn ? t.labelEn : t.labelZh} | ${t.questionCount} | ${t.accuracyPct}% | ${t.lostSharePct}% |`,
      ),
      '',
    );
  }

  lines.push(
    `## ${isEn ? '3. Pacing, Quadrants & Metacognition' : '三、耗时节奏、四象限与元认知审计'}`,
    '',
    `- **${isEn ? 'Pacing Thirds (Early / Mid / Late)' : '前/中/尾段正确率'}**: ${report.pacing.earlyAccuracyPct}% / ${report.pacing.midAccuracyPct}% / ${report.pacing.lateAccuracyPct}% (${isEn ? 'Time sinks' : '时间沉没题'}: ${report.pacing.timeSinks.length})`,
    `- **${isEn ? 'Speed × Accuracy' : '速度 × 准确度四象限'}**: ${isEn ? 'Fast-Right' : '快而准'} ${report.quadrants.counts.fast_right} · ${isEn ? 'Slow-Right' : '慢而准'} ${report.quadrants.counts.slow_right} · ${isEn ? 'Fast-Wrong' : '快而错'} ${report.quadrants.counts.fast_wrong} · ${isEn ? 'Slow-Wrong' : '慢而错'} ${report.quadrants.counts.slow_wrong}`,
    `- **${isEn ? 'Answer-Change Audit' : '换答案审计'}**: ${isEn ? report.answerChangeAudit.verdictEn : report.answerChangeAudit.verdictZh}`,
    `- **${isEn ? 'Confidence Calibration' : '置信度校准'}**: ${isEn ? report.confidenceCalibration.calibrationNoteEn : report.confidenceCalibration.calibrationNoteZh}`,
    '',
  );

  if (!options.redactSensitive && report.conceptMatrix.length > 0) {
    lines.push(
      `## ${isEn ? '4. Priority Remediation Concepts' : '四、高优先级补救知识点清单'}`,
      '',
      `| ${isEn ? 'Concept' : '知识点'} | ${isEn ? 'Score' : '本场得分率'} | ${isEn ? 'Mastery' : '当前掌握度'} | ${isEn ? 'Priority' : '补救权重'} |`,
      '| :--- | :---: | :---: | :---: |',
      ...report.conceptMatrix.slice(0, 10).map(
        (c) => `| ${isEn ? c.titleEn : c.titleZh} | ${c.scorePct}% | ${c.masteryScore}/5 | ${c.remediationPriority} |`,
      ),
      '',
    );
  }

  return lines.join('\n');
}

/**
 * Generates an ACV-grade standalone crisp SVG poster (for live preview & 2x Canvas PNG rasterization).
 * Supports:
 * - `card_4_5`: 4:5 vertical share card (900x1125)
 * - `card_16_9`: 16:9 landscape card (1280x720)
 * - `scroll`: Full-detail vertical diagnostic scroll (900x1640) with Assessment Types, Quadrants,
 *   Metacognition/Review Audit, and optional Concept Remediation summary.
 */
export function buildShareCardSvg(
  report: ExamDiagnosticsReport,
  options: ExamReportExportOptions,
): { svg: string; width: number; height: number } {
  const skin = getReportSkinPalette(options.skin);
  const isEn = options.locale === 'en';
  const isLandscape = options.layout === 'card_16_9';
  const isScroll = options.layout === 'scroll';
  const width = isLandscape ? 1280 : 900;
  const topConceptsForScroll =
    isScroll && !options.redactSensitive ? report.conceptMatrix.slice(0, 5) : [];
  const scrollExtraConceptH = topConceptsForScroll.length > 0 ? 74 + topConceptsForScroll.length * 34 : 0;
  const height = isLandscape ? 720 : isScroll ? 1480 + scrollExtraConceptH : 1125;

  const displayTitle = options.redactSensitive
    ? isEn
      ? 'ScholarKit Diagnostic Card'
      : 'ScholarKit 考情战报卡'
    : truncateVisualWidth(report.title, isLandscape ? 46 : 32);
  const subtitle = options.redactSensitive
    ? isEn
      ? 'Redacted Share View · Local-First Analytics'
      : '已脱敏打卡分享视图 · 本地离线生成'
    : `${options.courseCode ? `${options.courseCode} · ` : ''}${new Date().toISOString().slice(0, 10)}`;

  const kpis = [
    {
      label: isEn ? 'ACCURACY' : '正确率',
      value: `${report.accuracyPct}%`,
      sub: `${report.correctCount}/${report.questionCount}`,
      color: skin.ok,
    },
    {
      label: isEn ? 'PACE' : '题均耗时',
      value: `${report.avgSecPerQuestion}s`,
      sub: `${report.pacing.paceDeviationPct >= 0 ? '+' : ''}${report.pacing.paceDeviationPct}% vs est`,
      color: skin.accent2,
    },
    {
      label: isEn ? 'BLINDSPOTS' : '高危盲区',
      value: `${report.confidenceCalibration.highRiskBlindspots.length}`,
      sub: isEn ? `Lucky: ${report.confidenceCalibration.luckyGuesses.length}` : `蒙对: ${report.confidenceCalibration.luckyGuesses.length}`,
      color: report.confidenceCalibration.highRiskBlindspots.length > 0 ? skin.bad : skin.ok,
    },
    {
      label: isEn ? 'REVIEW NET' : '换答案净值',
      value: `${report.answerChangeAudit.netGainQuestions >= 0 ? '+' : ''}${report.answerChangeAudit.netGainQuestions}`,
      sub: `${report.answerChangeAudit.wrongToRight}↑ / ${report.answerChangeAudit.rightToWrong}↓`,
      color: report.answerChangeAudit.netGainQuestions >= 0 ? skin.ok : skin.warn,
    },
  ];

  const pad = 44;
  const kpiY = isLandscape ? 195 : 225;
  const kpiGap = 16;
  const kpiW = (width - pad * 2 - kpiGap * 3) / 4;
  const kpiH = 96;

  const kpiSvg = kpis
    .map((k, idx) => {
      const x = pad + idx * (kpiW + kpiGap);
      return `
        <g transform="translate(${x}, ${kpiY})">
          <rect width="${kpiW}" height="${kpiH}" rx="16" fill="${skin.card}" stroke="${skin.cardBorder}" stroke-width="1.25"/>
          <text x="18" y="28" fill="${skin.muted}" font-size="11" font-weight="600" letter-spacing="0.06em">${escapeXml(k.label)}</text>
          <text x="18" y="64" fill="${k.color}" font-size="30" font-weight="800">${escapeXml(k.value)}</text>
          <text x="18" y="84" fill="${skin.muted}" font-size="12">${escapeXml(k.sub)}</text>
        </g>`;
    })
    .join('');

  // Difficulty ladder bars
  const diffPanelX = pad;
  const diffPanelY = isLandscape ? 315 : 348;
  const diffPanelW = isLandscape ? (width - pad * 2 - 20) / 2 : width - pad * 2;
  const diffPanelH = isLandscape ? 275 : 290;

  const bandBars = report.difficultyBands
    .map((b, i) => {
      const rowY = 58 + i * 42;
      const barMaxW = diffPanelW - 190;
      const barW = Math.max(4, Math.round((b.accuracyPct / 100) * barMaxW));
      const fill = b.accuracyPct >= 75 ? skin.ok : b.accuracyPct >= 50 ? skin.warn : skin.bad;
      return `
        <g transform="translate(20, ${rowY})">
          <text x="0" y="14" fill="${skin.fg}" font-size="13" font-weight="600">${escapeXml(`${b.rangeLabel} ${isEn ? b.labelEn : b.labelZh}`)}</text>
          <rect x="128" y="3" width="${barMaxW}" height="14" rx="7" fill="${skin.cardBorder}" opacity="0.45"/>
          <rect x="128" y="3" width="${barW}" height="14" rx="7" fill="${fill}"/>
          <text x="${diffPanelW - 40}" y="14" text-anchor="end" fill="${skin.muted}" font-size="12" font-weight="600">${b.accuracyPct}%</text>
        </g>`;
    })
    .join('');

  // Pacing curve SVG inside right/bottom panel
  const pacePanelX = isLandscape ? pad + diffPanelW + 20 : pad;
  const pacePanelY = isLandscape ? 315 : 660;
  const pacePanelW = diffPanelW;
  const pacePanelH = isLandscape ? 275 : 275;

  const pts = report.pacing.points;
  const maxSec = Math.max(60, ...pts.map((p) => Math.max(p.actualSec, p.estimatedSec)));
  const chartW = pacePanelW - 56;
  const chartH = 155;
  const chartX = 28;
  const chartY = 60;

  const paceDots = pts
    .map((p, i) => {
      const cx = chartX + (pts.length <= 1 ? chartW / 2 : (i / (pts.length - 1)) * chartW);
      const cy = chartY + chartH - Math.min(1, p.actualSec / maxSec) * chartH;
      const dotColor = p.isCorrect ? skin.ok : skin.bad;
      return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${p.isOverBudget ? 5.5 : 4}" fill="${dotColor}" stroke="${p.isOverBudget ? skin.warn : skin.card}" stroke-width="${p.isOverBudget ? 2.2 : 1}"/>`;
    })
    .join('');

  const pacePolyline = pts
    .map((p, i) => {
      const cx = chartX + (pts.length <= 1 ? chartW / 2 : (i / (pts.length - 1)) * chartW);
      const cy = chartY + chartH - Math.min(1, p.actualSec / maxSec) * chartH;
      return `${cx.toFixed(1)},${cy.toFixed(1)}`;
    })
    .join(' ');

  const estPolyline = pts
    .map((p, i) => {
      const cx = chartX + (pts.length <= 1 ? chartW / 2 : (i / (pts.length - 1)) * chartW);
      const cy = chartY + chartH - Math.min(1, p.estimatedSec / maxSec) * chartH;
      return `${cx.toFixed(1)},${cy.toFixed(1)}`;
    })
    .join(' ');

  // Extra full-detail sections exclusively rendered in `scroll` (沉浸长卷) layout
  let scrollSectionsSvg = '';
  if (isScroll) {
    const innerW = width - pad * 2;
    const halfW = (innerW - 20) / 2;
    const row3Y = 955;

    // Panel A: Speed x Accuracy 4 Quadrants
    const qItems = [
      { label: isEn ? 'Fast & Right' : '快而准', val: report.quadrants.counts.fast_right, color: skin.ok },
      { label: isEn ? 'Slow & Right' : '慢而准', val: report.quadrants.counts.slow_right, color: skin.accent2 },
      { label: isEn ? 'Fast & Wrong' : '快而错', val: report.quadrants.counts.fast_wrong, color: skin.warn },
      { label: isEn ? 'Slow & Wrong' : '慢而错', val: report.quadrants.counts.slow_wrong, color: skin.bad },
    ];
    const quadCells = qItems
      .map((q, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cx = 18 + col * ((halfW - 48) / 2 + 12);
        const cy = 54 + row * 82;
        const cw = (halfW - 48) / 2;
        return `<g transform="translate(${cx}, ${cy})">
          <rect width="${cw}" height="70" rx="12" fill="${skin.bg}" stroke="${skin.cardBorder}" stroke-width="1"/>
          <text x="14" y="24" fill="${skin.muted}" font-size="11.5" font-weight="600">${escapeXml(q.label)}</text>
          <text x="14" y="54" fill="${q.color}" font-size="24" font-weight="800">${q.val}</text>
        </g>`;
      })
      .join('');

    // Panel B: Assessment Types / Cognitive Breakdown
    const typeRows = report.assessmentTypes.slice(0, 4);
    const typeBarsSvg =
      typeRows.length > 0
        ? typeRows
            .map((t, i) => {
              const ty = 58 + i * 40;
              const bwMax = halfW - 175;
              const bw = Math.max(4, Math.round((t.accuracyPct / 100) * bwMax));
              const fill = t.accuracyPct >= 75 ? skin.ok : t.accuracyPct >= 50 ? skin.warn : skin.bad;
              return `<g transform="translate(18, ${ty})">
                <text x="0" y="14" fill="${skin.fg}" font-size="12" font-weight="600">${escapeXml(truncateVisualWidth(isEn ? t.shortEn : t.shortZh, 14))}</text>
                <rect x="116" y="4" width="${bwMax}" height="12" rx="6" fill="${skin.cardBorder}" opacity="0.45"/>
                <rect x="116" y="4" width="${bw}" height="12" rx="6" fill="${fill}"/>
                <text x="${halfW - 36}" y="14" text-anchor="end" fill="${skin.muted}" font-size="11.5" font-weight="600">${t.accuracyPct}%</text>
              </g>`;
            })
            .join('')
        : `<text x="18" y="88" fill="${skin.muted}" font-size="12">${escapeXml(isEn ? 'Legacy exam without assessment-type tags (difficulty ladder & thinking-depth diagnostics active).' : '传统题库未标注考察类型（已启用难度阶梯与考察深度诊断）。')}</text>`;

    // Panel C: Metacognition + Answer-Change Audit
    const row4Y = row3Y + 245;
    const metaSvg = `
      <g transform="translate(${pad}, ${row4Y})">
        <rect width="${innerW}" height="148" rx="18" fill="${skin.card}" stroke="${skin.cardBorder}" stroke-width="1.25"/>
        <text x="20" y="34" fill="${skin.fg}" font-size="15" font-weight="700">${escapeXml(isEn ? 'Metacognitive Calibration & Answer-Change Audit' : '元认知置信度校准与换答案审计')}</text>
        <text x="20" y="64" fill="${skin.muted}" font-size="12.5">${escapeXml(truncateVisualWidth(isEn ? report.answerChangeAudit.verdictEn : report.answerChangeAudit.verdictZh, 86))}</text>
        <text x="20" y="92" fill="${skin.muted}" font-size="12.5">${escapeXml(truncateVisualWidth(isEn ? report.confidenceCalibration.calibrationNoteEn : report.confidenceCalibration.calibrationNoteZh, 86))}</text>
        <text x="20" y="124" fill="${skin.accent2}" font-size="12" font-weight="600">${escapeXml(
          isEn
            ? `Sure: ${report.confidenceCalibration.matrix.sure.right} right / ${report.confidenceCalibration.matrix.sure.wrong} wrong  ·  Unsure: ${report.confidenceCalibration.matrix.unsure.right} right / ${report.confidenceCalibration.matrix.unsure.wrong} wrong  ·  Guess: ${report.confidenceCalibration.matrix.guess.right} right / ${report.confidenceCalibration.matrix.guess.wrong} wrong`
            : `确定: ${report.confidenceCalibration.matrix.sure.right}对/${report.confidenceCalibration.matrix.sure.wrong}错  ·  犹豫: ${report.confidenceCalibration.matrix.unsure.right}对/${report.confidenceCalibration.matrix.unsure.wrong}错  ·  蒙的: ${report.confidenceCalibration.matrix.guess.right}对/${report.confidenceCalibration.matrix.guess.wrong}错`,
        )}</text>
      </g>`;

    // Panel D: Priority Concepts (omitted when Privacy Redaction is ON)
    let conceptsSvg = '';
    if (topConceptsForScroll.length > 0) {
      const row5Y = row4Y + 168;
      const cPanelH = 62 + topConceptsForScroll.length * 34;
      const cRows = topConceptsForScroll
        .map((c, i) => {
          const cy = 54 + i * 34;
          return `<g transform="translate(20, ${cy})">
            <text x="0" y="14" fill="${skin.fg}" font-size="12.5" font-weight="600">${escapeXml(truncateVisualWidth(isEn ? c.titleEn : c.titleZh, 46))}</text>
            <text x="${innerW - 190}" y="14" text-anchor="end" fill="${skin.muted}" font-size="12">${c.scorePct}%</text>
            <text x="${innerW - 110}" y="14" text-anchor="end" fill="${skin.muted}" font-size="12">Lv.${c.masteryScore}/5</text>
            <text x="${innerW - 40}" y="14" text-anchor="end" fill="${c.remediationPriority > 0 ? skin.warn : skin.ok}" font-size="12" font-weight="700">P=${c.remediationPriority}</text>
          </g>`;
        })
        .join('');
      conceptsSvg = `
        <g transform="translate(${pad}, ${row5Y})">
          <rect width="${innerW}" height="${cPanelH}" rx="18" fill="${skin.card}" stroke="${skin.cardBorder}" stroke-width="1.25"/>
          <text x="20" y="34" fill="${skin.fg}" font-size="15" font-weight="700">${escapeXml(isEn ? 'Top Priority Remediation Concepts' : '高优先级补救知识点清单')}</text>
          ${cRows}
        </g>`;
    }

    scrollSectionsSvg = `
      <g transform="translate(${pad}, ${row3Y})">
        <rect width="${halfW}" height="225" rx="18" fill="${skin.card}" stroke="${skin.cardBorder}" stroke-width="1.25"/>
        <text x="18" y="34" fill="${skin.fg}" font-size="15" font-weight="700">${escapeXml(isEn ? 'Speed × Accuracy Quadrants' : '速度 × 准确度四象限')}</text>
        ${quadCells}
      </g>
      <g transform="translate(${pad + halfW + 20}, ${row3Y})">
        <rect width="${halfW}" height="225" rx="18" fill="${skin.card}" stroke="${skin.cardBorder}" stroke-width="1.25"/>
        <text x="18" y="34" fill="${skin.fg}" font-size="15" font-weight="700">${escapeXml(isEn ? 'Assessment Types Breakdown' : '考察类型得分分布')}</text>
        ${typeBarsSvg}
      </g>
      ${metaSvg}
      ${conceptsSvg}`;
  }

  // Honor badges row
  const badgeY = isLandscape ? 618 : isScroll ? height - 108 : 968;
  const badgesSvg = report.badges
    .slice(0, 4)
    .map((b, i) => {
      const bx = pad + i * 195;
      return `
        <g transform="translate(${bx}, ${badgeY})">
          <rect width="182" height="36" rx="18" fill="${skin.card}" stroke="${skin.accent}" stroke-width="1.2"/>
          <text x="91" y="23" text-anchor="middle" fill="${skin.fg}" font-size="13" font-weight="600">${escapeXml(isEn ? b.labelEn : b.labelZh)}</text>
        </g>`;
    })
    .join('');

  const footerY = height - 34;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Inter, 'Noto Sans SC', system-ui, -apple-system, sans-serif">
  <defs>
    <linearGradient id="sk-hero-grad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${skin.accent}" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="${skin.accent2}" stop-opacity="0.06"/>
    </linearGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="${skin.bg}"/>
  <rect x="${pad}" y="36" width="${width - pad * 2}" height="${isLandscape ? 136 : 164}" rx="22" fill="${skin.card}" stroke="${skin.cardBorder}" stroke-width="1.4"/>
  <rect x="${pad}" y="36" width="${width - pad * 2}" height="${isLandscape ? 136 : 164}" rx="22" fill="url(#sk-hero-grad)"/>

  <text x="${pad + 28}" y="76" fill="${skin.accent}" font-size="12" font-weight="700" letter-spacing="0.08em">${escapeXml(report.passed ? (isEn ? 'TARGET MASTERY REACHED' : '达标通关 · TARGET REACHED') : isEn ? 'DIAGNOSTIC FOCUS REPORT' : '考情诊断 · DIAGNOSTIC REPORT')}</text>
  <text x="${pad + 28}" y="114" fill="${skin.fg}" font-size="25" font-weight="800">${escapeXml(displayTitle)}</text>
  <text x="${pad + 28}" y="144" fill="${skin.muted}" font-size="13">${escapeXml(subtitle)}</text>

  <text x="${width - pad - 28}" y="114" text-anchor="end" fill="${skin.accent}" font-size="52" font-weight="800">${report.scorePct}%</text>
  <text x="${width - pad - 28}" y="144" text-anchor="end" fill="${skin.muted}" font-size="14" font-weight="600">${escapeXml(`${report.earnedMarks}/${report.totalMarks} · ${formatTimer(report.elapsedSec)}`)}</text>

  ${kpiSvg}

  <g transform="translate(${diffPanelX}, ${diffPanelY})">
    <rect width="${diffPanelW}" height="${diffPanelH}" rx="18" fill="${skin.card}" stroke="${skin.cardBorder}" stroke-width="1.25"/>
    <text x="20" y="34" fill="${skin.fg}" font-size="15" font-weight="700">${escapeXml(isEn ? '1–10 Difficulty Ladder' : '1–10 难度阶梯正确率')}</text>
    ${bandBars}
  </g>

  <g transform="translate(${pacePanelX}, ${pacePanelY})">
    <rect width="${pacePanelW}" height="${pacePanelH}" rx="18" fill="${skin.card}" stroke="${skin.cardBorder}" stroke-width="1.25"/>
    <text x="20" y="34" fill="${skin.fg}" font-size="15" font-weight="700">${escapeXml(isEn ? 'Pacing & Stamina Curve (Q1 → QN)' : '全卷题序用时节奏曲线')}</text>
    <polyline points="${estPolyline}" fill="none" stroke="${skin.muted}" stroke-width="1.5" stroke-dasharray="4 4" opacity="0.7"/>
    <polyline points="${pacePolyline}" fill="none" stroke="${skin.accent2}" stroke-width="2.2"/>
    ${paceDots}
    <text x="20" y="${pacePanelH - 22}" fill="${skin.muted}" font-size="12">${escapeXml(isEn ? `Early ${report.pacing.earlyAccuracyPct}% · Mid ${report.pacing.midAccuracyPct}% · Late ${report.pacing.lateAccuracyPct}%` : `前段 ${report.pacing.earlyAccuracyPct}% · 中段 ${report.pacing.midAccuracyPct}% · 尾段 ${report.pacing.lateAccuracyPct}%`)}</text>
  </g>

  ${scrollSectionsSvg}

  ${badgesSvg}

  <text x="${pad}" y="${footerY}" fill="${skin.muted}" font-size="12">${escapeXml(truncateVisualWidth(isEn ? report.strategyOneLinerEn : report.strategyOneLinerZh, isLandscape ? 110 : 78))}</text>
  <text x="${width - pad}" y="${footerY}" text-anchor="end" fill="${skin.muted}" font-size="11" font-weight="600">ScholarKit v4.4</text>
</svg>`;

  return { svg, width, height };
}

/**
 * Generates a self-contained single-file offline HTML diagnostic report with strict embedded CSP.
 */
export function buildStandaloneExamReportHtml(
  report: ExamDiagnosticsReport,
  options: ExamReportExportOptions,
): string {
  const skin = getReportSkinPalette(options.skin);
  const isEn = options.locale === 'en';
  const { svg } = buildShareCardSvg(report, options);
  const title = options.redactSensitive
    ? isEn
      ? 'ScholarKit Diagnostic Report'
      : 'ScholarKit 考情诊断报告'
    : report.title;

  const conceptRowsHtml = options.redactSensitive
    ? `<p style="color:${skin.muted}">${escapeXml(isEn ? 'Concept details hidden (Redacted share mode).' : '已开启隐私脱敏模式，隐藏具体知识点与错题明细。')}</p>`
    : `<table style="width:100%;border-collapse:collapse;font-size:13px">
        <thead>
          <tr style="border-bottom:1px solid ${skin.cardBorder};text-align:left;color:${skin.muted}">
            <th style="padding:8px">${escapeXml(isEn ? 'Concept' : '知识点')}</th>
            <th style="padding:8px">${escapeXml(isEn ? 'Score' : '本场得分')}</th>
            <th style="padding:8px">${escapeXml(isEn ? 'Mastery' : '掌握度')}</th>
            <th style="padding:8px">${escapeXml(isEn ? 'Priority' : '补救权重')}</th>
          </tr>
        </thead>
        <tbody>
          ${report.conceptMatrix
            .map(
              (c) => `<tr style="border-bottom:1px solid ${skin.cardBorder}">
                <td style="padding:8px">${escapeXml(isEn ? c.titleEn : c.titleZh)}</td>
                <td style="padding:8px;font-family:monospace">${c.scorePct}%</td>
                <td style="padding:8px;font-family:monospace">${c.masteryScore}/5</td>
                <td style="padding:8px;font-family:monospace">${c.remediationPriority}</td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>`;

  const cspMetaTag =
    '<' +
    'meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\';" />';

  return `<!DOCTYPE html>
<html lang="${isEn ? 'en' : 'zh-CN'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  ${cspMetaTag}
  <title>${escapeXml(title)}</title>
  <style>
    body{margin:0;padding:32px 20px;background:${skin.bg};color:${skin.fg};font-family:Inter,'Noto Sans SC',system-ui,sans-serif;line-height:1.6}
    .wrap{max-width:1040px;margin:0 auto;display:grid;gap:20px}
    .card{background:${skin.card};border:1px solid ${skin.cardBorder};border-radius:18px;padding:22px}
    svg{max-width:100%;height:auto;border-radius:14px;display:block}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">${svg}</div>
    <div class="card">
      <h2 style="margin:0 0 12px;font-size:17px">${escapeXml(isEn ? 'Metacognition & Review Audit' : '元认知校准与换答案审计')}</h2>
      <p style="margin:0 0 8px;color:${skin.muted}">${escapeXml(isEn ? report.answerChangeAudit.verdictEn : report.answerChangeAudit.verdictZh)}</p>
      <p style="margin:0;color:${skin.muted}">${escapeXml(isEn ? report.confidenceCalibration.calibrationNoteEn : report.confidenceCalibration.calibrationNoteZh)}</p>
    </div>
    <div class="card">
      <h2 style="margin:0 0 12px;font-size:17px">${escapeXml(isEn ? 'Concept Remediation Matrix' : '知识点四维补救穿透表')}</h2>
      ${conceptRowsHtml}
    </div>
  </div>
</body>
</html>`;
}

/**
 * Rasterizes the SVG share card to a 2x crisp PNG Blob completely offline in the browser.
 */
export async function renderShareCardToPngBlob(
  report: ExamDiagnosticsReport,
  options: ExamReportExportOptions,
): Promise<Blob> {
  const { svg, width, height } = buildShareCardSvg(report, options);
  const scale = 2;
  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to rasterize SVG share card'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('PNG encoding failed'));
      }, 'image/png');
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

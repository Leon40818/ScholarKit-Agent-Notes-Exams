import { useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  FileCode2,
  FileText,
  Image as ImageIcon,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { CompiledCourse } from '@schema/index';
import type { ExamDiagnosticsReport } from '@/lib/exam-diagnostics';
import {
  buildExamReportMarkdown,
  buildSanitizedExamDiagnosticsJson,
  buildShareCardSvg,
  buildStandaloneExamReportHtml,
  renderShareCardToPngBlob,
  type ReportLayoutMode,
  type ReportSkinId,
} from '@/lib/exam-report-export';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { LinearSwitch } from '@/components/ui/filter-checkbox';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const SKIN_OPTIONS: ReadonlyArray<{ id: ReportSkinId; zh: string; en: string; swatch: string }> = [
  { id: 'host', zh: '跟随当前主题', en: 'Follow Theme', swatch: 'bg-primary' },
  { id: 'onyx', zh: '午夜流光 (Onyx)', en: 'Midnight Onyx', swatch: 'bg-[#8B5CF6]' },
  { id: 'ivory', zh: '艺术刊物 (Ivory)', en: 'Ivory Paper', swatch: 'bg-[#C2410C]' },
  { id: 'cobalt', zh: '星海熔金 (Cobalt)', en: 'Starlight Cobalt', swatch: 'bg-[#F59E0B]' },
];

const LAYOUT_OPTIONS: ReadonlyArray<{ id: ReportLayoutMode; zh: string; en: string }> = [
  { id: 'card_4_5', zh: '4:5 竖版打卡战报', en: '4:5 Vertical Card' },
  { id: 'card_16_9', zh: '16:9 横版复盘卡', en: '16:9 Landscape Card' },
  { id: 'scroll', zh: '沉浸长卷（HTML）', en: 'Full Scroll (HTML)' },
];

function triggerDownloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}

export function ExamShareStudioDialog({
  open,
  onOpenChange,
  report,
  course,
  onToast,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  report: ExamDiagnosticsReport;
  course: CompiledCourse;
  onToast: (msg: string) => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [skin, setSkin] = useState<ReportSkinId>('onyx');
  const [layout, setLayout] = useState<ReportLayoutMode>('card_4_5');
  const [redactSensitive, setRedactSensitive] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);
  const [copiedPng, setCopiedPng] = useState(false);

  const exportOpts = useMemo(
    () => ({
      skin,
      layout: layout === 'scroll' ? ('card_16_9' as const) : layout,
      redactSensitive,
      locale,
      courseCode: course.meta.code,
    }),
    [skin, layout, redactSensitive, locale, course.meta.code],
  );

  const preview = useMemo(
    () => buildShareCardSvg(report, exportOpts),
    [report, exportOpts],
  );

  const safeSlug = `${report.examId}-${new Date().toISOString().slice(0, 10)}`;

  const handleDownloadPng = async () => {
    setExportingPng(true);
    try {
      const blob = await renderShareCardToPngBlob(report, exportOpts);
      triggerDownloadBlob(blob, `${safeSlug}-${skin}.png`);
      onToast(isEn ? 'Downloaded 2x PNG share card' : '已下载 2× 高清 PNG 战报卡');
    } catch {
      // Fallback: download crisp SVG
      const blob = new Blob([preview.svg], { type: 'image/svg+xml;charset=utf-8' });
      triggerDownloadBlob(blob, `${safeSlug}-${skin}.svg`);
      onToast(isEn ? 'Downloaded SVG vector card' : '已下载高清矢量 SVG 战报卡');
    } finally {
      setExportingPng(false);
    }
  };

  const handleCopyPng = async () => {
    setExportingPng(true);
    try {
      const blob = await renderShareCardToPngBlob(report, exportOpts);
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCopiedPng(true);
        window.setTimeout(() => setCopiedPng(false), 1800);
        onToast(isEn ? 'Copied 2x PNG card to clipboard' : '已复制 2× 高清 PNG 到剪贴板');
      } else {
        triggerDownloadBlob(blob, `${safeSlug}-${skin}.png`);
        onToast(isEn ? 'Clipboard image unavailable — downloaded PNG' : '当前浏览器不支持图片剪贴板，已转为下载 PNG');
      }
    } catch {
      onToast(isEn ? 'Copy failed — try Download PNG instead' : '复制失败，请点击下载 PNG');
    } finally {
      setExportingPng(false);
    }
  };

  const handleDownloadHtml = () => {
    const html = buildStandaloneExamReportHtml(report, {
      skin,
      layout,
      redactSensitive,
      locale,
      courseCode: course.meta.code,
    });
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    triggerDownloadBlob(blob, `${safeSlug}-report.html`);
    onToast(isEn ? 'Exported offline interactive HTML report' : '已导出单文件离线交互 HTML 战报');
  };

  const handleDownloadMarkdown = () => {
    const md = buildExamReportMarkdown(report, {
      redactSensitive,
      locale,
      courseCode: course.meta.code,
    });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    triggerDownloadBlob(blob, `${safeSlug}-review.md`);
    onToast(isEn ? 'Exported Markdown review report' : '已导出结构化 Markdown 复盘报告');
  };

  const handleDownloadJson = () => {
    const json = buildSanitizedExamDiagnosticsJson(report, course, { redactSensitive });
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    triggerDownloadBlob(blob, `${safeSlug}-diagnostics.json`);
    onToast(isEn ? 'Exported API-key-free JSON diagnostic pack' : '已导出 0 密钥脱敏 JSON 诊断包');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="exam-share-studio-dialog"
        className="flex max-h-[90vh] max-w-4xl flex-col overflow-hidden p-0"
      >
        <div className="border-b border-border px-5 py-4">
          <div className="flex items-center gap-2 text-xs font-medium text-primary">
            <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>{isEn ? 'Exam Report Share & Export Studio' : '成绩战报分享与离线导出工坊'}</span>
          </div>
          <DialogTitle className="mt-1 text-base font-semibold">
            {isEn ? 'Customize Theme, Aspect Ratio & Privacy Redaction' : '切换质感画风、版式比例与一键脱敏导出'}
          </DialogTitle>
          <DialogDescription className="mt-0.5 text-xs text-muted-foreground">
            {isEn
              ? '100% client-side offline rendering — zero server uploads, zero API keys included.'
              : '100% 纯前端本地离线渲染导出，零后端上传，绝不含任何 API Key。'}
          </DialogDescription>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-5 lg:grid-cols-[280px_minmax(0,1fr)]">
          {/* Controls Column */}
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-foreground">
                {isEn ? 'Visual Skin (4 Presets)' : '质感画风（4 套）'}
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {SKIN_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`share-skin-${opt.id}`}
                    onClick={() => setSkin(opt.id)}
                    className={cn(
                      'flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors cursor-pointer',
                      skin === opt.id
                        ? 'border-primary bg-primary-soft/45 font-medium text-foreground'
                        : 'border-border bg-surface-subtle/40 text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <span className={cn('h-3 w-3 rounded-full shrink-0', opt.swatch)} />
                    <span>{isEn ? opt.en : opt.zh}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-foreground">
                {isEn ? 'Layout Format' : '版式比例'}
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {LAYOUT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`share-layout-${opt.id}`}
                    onClick={() => setLayout(opt.id)}
                    className={cn(
                      'rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer',
                      layout === opt.id
                        ? 'border-primary bg-primary-soft/45 font-medium text-foreground'
                        : 'border-border bg-surface-subtle/40 text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {isEn ? opt.en : opt.zh}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-start justify-between gap-2 rounded-xl border border-border bg-surface-subtle/40 p-3">
              <div className="space-y-0.5">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <ShieldCheck className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                  <span>{isEn ? 'Privacy Redaction' : '一键隐私脱敏'}</span>
                </div>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {isEn
                    ? 'Hides course code, specific missed topics, and notes; keeps score, ladder, pacing, and badges.'
                    : '隐藏课程代码、错题与知识点明细，仅保留分数、难度阶梯、节奏曲线与勋章用于打卡分享。'}
                </p>
              </div>
              <LinearSwitch
                size="sm"
                data-testid="share-redact-switch"
                checked={redactSensitive}
                onCheckedChange={setRedactSensitive}
                aria-label={isEn ? 'Privacy redaction' : '隐私脱敏'}
              />
            </div>

            <div className="space-y-2 border-t border-border pt-3">
              <Button
                type="button"
                variant="default"
                size="sm"
                className="w-full"
                disabled={exportingPng}
                data-testid="share-download-png-btn"
                onClick={() => void handleDownloadPng()}
              >
                <ImageIcon className="h-3.5 w-3.5" strokeWidth={1.75} />
                {isEn ? 'Download 2× HD PNG' : '下载 2× 高清 PNG 战报'}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full"
                disabled={exportingPng}
                onClick={() => void handleCopyPng()}
              >
                {copiedPng ? (
                  <Check className="h-3.5 w-3.5 text-sem-ok" strokeWidth={1.75} />
                ) : (
                  <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                {copiedPng
                  ? isEn
                    ? 'Copied PNG!'
                    : '已复制 PNG'
                  : isEn
                    ? 'Copy 2× PNG to Clipboard'
                    : '复制 2× PNG 到剪贴板'}
              </Button>
              <div className="grid grid-cols-3 gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  data-testid="share-download-html-btn"
                  onClick={handleDownloadHtml}
                >
                  <FileCode2 className="h-3 w-3" strokeWidth={1.75} />
                  HTML
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  data-testid="share-download-md-btn"
                  onClick={handleDownloadMarkdown}
                >
                  <FileText className="h-3 w-3" strokeWidth={1.75} />
                  MD
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  data-testid="share-download-json-btn"
                  onClick={handleDownloadJson}
                >
                  <Code2 className="h-3 w-3" strokeWidth={1.75} />
                  JSON
                </Button>
              </div>
            </div>
          </div>

          {/* Live Vector Preview Column */}
          <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-surface-subtle/50 p-3">
            <div
              className="w-full overflow-hidden rounded-lg shadow-md [&_svg]:h-auto [&_svg]:w-full"
              dangerouslySetInnerHTML={{ __html: preview.svg }}
            />
            <p className="mt-2 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
              <Download className="h-3 w-3" strokeWidth={1.75} />
              <span>
                {isEn
                  ? `Vector preview (${preview.width}×${preview.height} @ 2× PNG = ${preview.width * 2}×${preview.height * 2}px)`
                  : `实时矢量预览（导出 2× 高清 PNG 分辨率 ${preview.width * 2}×${preview.height * 2}px）`}
              </span>
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

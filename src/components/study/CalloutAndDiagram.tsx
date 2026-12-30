import React, { useState } from 'react';
import {
  AlertTriangle,
  ClipboardCheck,
  Code,
  Compass,
  FileWarning,
  Info,
  Lightbulb,
  PanelTop,
  Sigma,
} from 'lucide-react';
import type { CompiledCalloutBlock, CompiledDiagramBlock } from '@schema/index';
import { useStudy } from '@/engine/study-context';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { BilingualContent } from './BilingualContent';
import { DiagramViewport } from './DiagramViewport';
import { RichHtml } from './RichHtml';
import { cn } from '@/lib/utils';

const CALLOUT_STYLES: Record<
  CompiledCalloutBlock['variant'],
  {
    border: string;
    bg: string;
    iconColor: string;
    Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  }
> = {
  pitfall: {
    border: 'border-l-sem-core',
    bg: 'bg-sem-core-soft/45',
    iconColor: 'text-sem-core',
    Icon: AlertTriangle,
  },
  condition: {
    border: 'border-l-sem-warn',
    bg: 'bg-sem-warn-soft/50',
    iconColor: 'text-sem-warn',
    Icon: Compass,
  },
  intuition: {
    border: 'border-l-primary',
    bg: 'bg-primary-soft/40',
    iconColor: 'text-primary',
    Icon: Lightbulb,
  },
  proof: {
    border: 'border-l-sem-neutral',
    bg: 'bg-surface-subtle/70',
    iconColor: 'text-muted-foreground',
    Icon: Sigma,
  },
  note: {
    border: 'border-l-border-strong',
    bg: 'bg-surface-subtle/60',
    iconColor: 'text-muted-foreground',
    Icon: Info,
  },
  adr: {
    border: 'border-l-primary',
    bg: 'bg-primary-soft/30',
    iconColor: 'text-primary',
    Icon: ClipboardCheck,
  },
  postmortem: {
    border: 'border-l-sem-core',
    bg: 'bg-sem-core-soft/35',
    iconColor: 'text-sem-core',
    Icon: FileWarning,
  },
};

export function Callout({ block }: { block: CompiledCalloutBlock }) {
  const { languageMode } = useStudy();
  const { t } = useI18n();
  const style = CALLOUT_STYLES[block.variant];
  const Icon = style.Icon;

  const displayTitle =
    languageMode === 'en'
      ? (block.titleEn ?? block.title)
      : languageMode === 'zh'
        ? (block.titleZh ?? block.title)
        : block.title;

  const hasBilingualBody = Boolean(block.bodyZhHtml?.trim());
  const renderedBody = hasBilingualBody ? (
    <BilingualContent
      enHtml={block.bodyHtml}
      zhHtml={block.bodyZhHtml!}
      effectiveLang={languageMode}
      splitVariant="stacked"
      showDivider={true}
    />
  ) : (
    <RichHtml html={block.bodyHtml} />
  );

  if (block.collapsible) {
    return (
      <details
        className={cn(
          'rounded-xl border border-border border-l-[3.5px] px-4 py-3',
          style.border,
          style.bg,
        )}
      >
        <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-foreground select-none">
          <Icon className={cn('h-4 w-4 shrink-0', style.iconColor)} strokeWidth={1.75} />
          <span>{displayTitle}</span>
          <span className="ml-auto text-xs font-normal text-muted-foreground">
            {t('study.clickExpandCollapse')}
          </span>
        </summary>
        <div className="mt-3 border-t border-border/60 pt-3">{renderedBody}</div>
      </details>
    );
  }

  return (
    <aside
      className={cn(
        'rounded-xl border border-border border-l-[3.5px] px-4 py-3.5',
        style.border,
        style.bg,
      )}
    >
      <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Icon className={cn('h-4 w-4 shrink-0', style.iconColor)} strokeWidth={1.75} />
        <span>{displayTitle}</span>
      </div>
      <div className="mt-2">{renderedBody}</div>
    </aside>
  );
}

export function DiagramBlock({ block }: { block: CompiledDiagramBlock }) {
  const { inspectedMedia, openMediaInspector, closeMediaInspector } = useStudy();
  const { locale, t } = useI18n();
  const [showSource, setShowSource] = useState(false);

  const mediaId = `diagram:${block.id}`;
  const isExpanded = inspectedMedia?.id === mediaId;
  const fallbackCaption = locale === 'en' ? 'Diagram' : '结构示意图 · Diagram';
  const captionText = block.caption || fallbackCaption;

  const handleToggleInspect = () => {
    if (isExpanded) {
      closeMediaInspector({ preserveScroll: true });
      return;
    }
    openMediaInspector({
      id: mediaId,
      kind: 'mermaid',
      svgLight: block.svgLight,
      svgDark: block.svgDark,
      title: captionText,
    });
  };

  return (
    <figure className="rounded-xl border border-border bg-surface overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-subtle/50 px-4 py-2">
        <figcaption className="text-xs font-medium text-muted-foreground">
          {captionText}
        </figcaption>
        <div className="no-print flex items-center gap-1.5">
          <Button
            size="xs"
            variant="ghost"
            onClick={() => setShowSource((v) => !v)}
            title={
              showSource
                ? t('study.showDiagram')
                : locale === 'en'
                  ? 'View Mermaid source'
                  : '查看 Mermaid 源码'
            }
          >
            <Code className="h-3.5 w-3.5" strokeWidth={1.75} />
            {showSource
              ? locale === 'en'
                ? 'Diagram'
                : '图示'
              : locale === 'en'
                ? 'Source'
                : '源码'}
          </Button>
          <Button
            size="xs"
            variant={isExpanded ? 'default' : 'soft'}
            onClick={handleToggleInspect}
            title={
              isExpanded
                ? locale === 'en'
                  ? 'Exit split zoom comparison view'
                  : '点击收起分屏对照视图'
                : locale === 'en'
                  ? 'Zoom in non-blocking split view without covering notes'
                  : '在非阻塞分屏视图中放大对照，不遮挡讲义正文'
            }
          >
            <PanelTop className="h-3.5 w-3.5" strokeWidth={1.75} />
            {isExpanded
              ? locale === 'en'
                ? 'Zoomed'
                : '正在对照'
              : locale === 'en'
                ? 'Split Zoom'
                : '对照放大'}
          </Button>
        </div>
      </div>

      {showSource ? (
        <pre className="overflow-x-auto bg-surface-subtle p-4 font-mono text-xs text-foreground">
          {block.sourceCode}
        </pre>
      ) : (
        <DiagramViewport
          svgLight={block.svgLight}
          svgDark={block.svgDark}
          mode="inline"
        />
      )}
    </figure>
  );
}

import React, { useState } from 'react';
import {
  AlertTriangle,
  Code,
  Compass,
  Info,
  Lightbulb,
  PanelTop,
  Sigma,
} from 'lucide-react';
import type { CompiledCalloutBlock, CompiledDiagramBlock } from '@schema/index';
import { useStudy } from '@/engine/study-context';
import { Button } from '@/components/ui/button';
import { DiagramViewport } from './DiagramViewport';
import { RichHtml } from './RichHtml';
import { cn } from '@/lib/utils';

const CALLOUT_STYLES: Record<
  CompiledCalloutBlock['variant'],
  {
    border: string;
    bg: string;
    iconColor: string;
    Icon: React.ComponentType<{ className?: string }>;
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
};

export function Callout({ block }: { block: CompiledCalloutBlock }) {
  const style = CALLOUT_STYLES[block.variant];
  const Icon = style.Icon;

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
          <Icon className={cn('h-4 w-4 shrink-0', style.iconColor)} />
          <span>{block.title}</span>
          <span className="ml-auto text-xs font-normal text-muted-foreground">点击展开/收起</span>
        </summary>
        <div className="mt-3 border-t border-border/60 pt-3">
          <RichHtml html={block.bodyHtml} />
        </div>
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
        <Icon className={cn('h-4 w-4 shrink-0', style.iconColor)} />
        <span>{block.title}</span>
      </div>
      <div className="mt-2">
        <RichHtml html={block.bodyHtml} />
      </div>
    </aside>
  );
}

export function DiagramBlock({ block }: { block: CompiledDiagramBlock }) {
  const { inspectedMedia, openMediaInspector, closeMediaInspector } = useStudy();
  const [showSource, setShowSource] = useState(false);

  const mediaId = `diagram:${block.id}`;
  const isExpanded = inspectedMedia?.id === mediaId;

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
      title: block.caption || '结构示意图 · Diagram',
    });
  };

  return (
    <figure className="rounded-xl border border-border bg-surface overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-subtle/50 px-4 py-2">
        <figcaption className="text-xs font-medium text-muted-foreground">
          {block.caption || '结构示意图 · Diagram'}
        </figcaption>
        <div className="no-print flex items-center gap-1.5">
          <Button
            size="xs"
            variant="ghost"
            onClick={() => setShowSource((v) => !v)}
            title="查看 Mermaid 源码"
          >
            <Code className="h-3.5 w-3.5" />
            {showSource ? '图示' : '源码'}
          </Button>
          <Button
            size="xs"
            variant={isExpanded ? 'default' : 'soft'}
            onClick={handleToggleInspect}
            title={
              isExpanded
                ? '点击收起分屏对照视图'
                : '在非阻塞分屏视图中放大对照，不遮挡讲义正文'
            }
          >
            <PanelTop className="h-3.5 w-3.5" />
            {isExpanded ? '正在对照' : '对照放大'}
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

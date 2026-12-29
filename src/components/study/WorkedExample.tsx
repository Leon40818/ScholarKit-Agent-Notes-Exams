import { useState } from 'react';
import { ChevronRight, Code2, FlaskConical, ListChecks, RotateCcw } from 'lucide-react';
import type { CompiledExampleBlock } from '@schema/index';
import { useStudy } from '@/engine/study-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { RichHtml } from './RichHtml';

const KIND_LABELS: Record<CompiledExampleBlock['kind'], string> = {
  worked: '分步例题',
  trace: '轨迹追踪',
  derivation: '数学推导',
  case: '工程案例',
};

export function WorkedExample({ block }: { block: CompiledExampleBlock }) {
  const { openConceptDrawer, activeCourse } = useStudy();
  const hasSteps = block.steps.length > 0;
  const [visibleSteps, setVisibleSteps] = useState(
    block.fade && hasSteps ? 1 : block.steps.length,
  );

  const allShown = visibleSteps >= block.steps.length;

  return (
    <section className="rounded-xl border border-border bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-sem-ok-soft text-sem-ok">
            {block.kind === 'trace' ? (
              <Code2 className="h-3.5 w-3.5" />
            ) : (
              <FlaskConical className="h-3.5 w-3.5" />
            )}
          </span>
          <h4 className="text-sm font-semibold text-foreground">{block.title}</h4>
          <Badge variant="ok">{KIND_LABELS[block.kind]}</Badge>
        </div>

        <div className="no-print flex items-center gap-1.5">
          {block.conceptIds.map((cid) => (
            <button
              key={cid}
              type="button"
              onClick={() => openConceptDrawer(cid)}
              className="rounded bg-surface-subtle px-2 py-0.5 text-[11px] text-primary hover:bg-primary-soft cursor-pointer"
            >
              {activeCourse.concepts[cid]?.concept.titleZh ?? cid}
            </button>
          ))}
        </div>
      </div>

      {block.introHtml && (
        <div className="mt-3 rounded-lg bg-surface-subtle/75 px-3.5 py-2.5">
          <RichHtml html={block.introHtml} />
        </div>
      )}

      {hasSteps && (
        <div className="mt-4 space-y-2.5">
          {block.steps.slice(0, visibleSteps).map((step) => (
            <div
              key={step.index}
              className="flex gap-3 rounded-lg border border-border/80 bg-background/60 px-3.5 py-2.5"
            >
              <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[11px] font-semibold text-primary tabular-nums">
                {step.index}
              </span>
              <div className="min-w-0 flex-1">
                <RichHtml html={step.bodyHtml} />
              </div>
            </div>
          ))}

          <div className="no-print flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs text-muted-foreground tabular-nums">
              已展开 {visibleSteps} / {block.steps.length} 步（样例衰减练习：先自行推演下一步）
            </span>
            <div className="flex items-center gap-2">
              {!allShown ? (
                <>
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => setVisibleSteps((v) => Math.min(block.steps.length, v + 1))}
                  >
                    推进下一步
                    <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => setVisibleSteps(block.steps.length)}
                  >
                    <ListChecks className="h-3.5 w-3.5" />
                    展开全解
                  </Button>
                </>
              ) : (
                block.steps.length > 1 && (
                  <Button size="xs" variant="ghost" onClick={() => setVisibleSteps(1)}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    重置为分步自推
                  </Button>
                )
              )}
            </div>
          </div>
        </div>
      )}

      {block.bodyHtml && (
        <div className="mt-3">
          <RichHtml html={block.bodyHtml} />
        </div>
      )}
    </section>
  );
}

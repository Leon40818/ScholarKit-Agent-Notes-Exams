import { useEffect, useRef, useState } from 'react';
import { ChevronRight, Code2, FlaskConical, ListChecks, RotateCcw } from 'lucide-react';
import type { CompiledExampleBlock } from '@schema/index';
import { useStudy } from '@/engine/study-context';
import { useI18n } from '@/lib/i18n';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { BilingualContent } from './BilingualContent';
import { RichHtml } from './RichHtml';

const KIND_LABEL_KEYS: Record<CompiledExampleBlock['kind'], string> = {
  worked: 'study.kindWorked',
  trace: 'study.kindTrace',
  derivation: 'study.kindDerivation',
  case: 'study.kindCase',
};

export function WorkedExample({ block }: { block: CompiledExampleBlock }) {
  const { openConceptDrawer, activeCourse, languageMode } = useStudy();
  const { locale, t, pickText } = useI18n();
  const hasSteps = block.steps.length > 0;
  const [visibleSteps, setVisibleSteps] = useState(
    block.fade && hasSteps ? 1 : block.steps.length,
  );
  const [zhFallbackExpanded, setZhFallbackExpanded] = useState(false);
  const zhFallbackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = zhFallbackRef.current;
    if (!el) return;
    const onBeforeMatch = () => setZhFallbackExpanded(true);
    el.addEventListener('beforematch', onBeforeMatch);
    return () => el.removeEventListener('beforematch', onBeforeMatch);
  }, [languageMode]);

  const allShown = visibleSteps >= block.steps.length;

  const displayTitle =
    languageMode === 'en'
      ? (block.titleEn ?? block.title)
      : languageMode === 'zh'
        ? (block.titleZh ?? block.title)
        : block.title;

  const hasIntroEn = Boolean(block.introHtml?.trim());
  const hasIntroZh = Boolean(block.introZhHtml?.trim());
  const hasBodyEn = Boolean(block.bodyHtml?.trim());
  const hasBodyZh = Boolean(block.bodyZhHtml?.trim());
  const hasAnyStepZh = block.steps.some((step) => Boolean(step.bodyZhHtml?.trim()));

  return (
    <section className="rounded-xl border border-border bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-sem-ok-soft text-sem-ok">
            {block.kind === 'trace' ? (
              <Code2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            ) : (
              <FlaskConical className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
          </span>
          <h4 className="text-sm font-semibold text-foreground">{displayTitle}</h4>
          <Badge variant="ok">{t(KIND_LABEL_KEYS[block.kind])}</Badge>
        </div>

        <div className="no-print flex items-center gap-1.5">
          {block.conceptIds.map((cid) => {
            const concept = activeCourse.concepts[cid]?.concept;
            const badgeText = concept
              ? pickText({ en: concept.titleEn, zh: concept.titleZh }, cid)
              : cid;
            return (
              <button
                key={cid}
                type="button"
                onClick={() => openConceptDrawer(cid)}
                className="rounded bg-surface-subtle px-2 py-0.5 text-[11px] text-primary hover:bg-primary-soft cursor-pointer"
              >
                {badgeText}
              </button>
            );
          })}
        </div>
      </div>

      {(hasIntroEn || hasIntroZh) && (
        <div className="mt-3 rounded-lg bg-surface-subtle/75 px-3.5 py-2.5">
          {hasIntroEn && hasIntroZh ? (
            <BilingualContent
              enHtml={block.introHtml!}
              zhHtml={block.introZhHtml!}
              effectiveLang={languageMode}
              splitVariant="stacked"
              showDivider={true}
            />
          ) : (
            <RichHtml html={block.introHtml || block.introZhHtml || ''} />
          )}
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
                {step.bodyZhHtml?.trim() ? (
                  <BilingualContent
                    enHtml={step.bodyHtml}
                    zhHtml={step.bodyZhHtml}
                    effectiveLang={languageMode}
                    splitVariant="stacked"
                    showDivider={true}
                  />
                ) : (
                  <RichHtml html={step.bodyHtml} />
                )}
              </div>
            </div>
          ))}

          <div className="no-print flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs text-muted-foreground tabular-nums">
              {locale === 'en'
                ? `${t('study.stepProgress', { current: visibleSteps, total: block.steps.length })} (Faded practice: derive the next step yourself first)`
                : `已展开 ${visibleSteps} / ${block.steps.length} 步（样例衰减练习：先自行推演下一步）`}
            </span>
            <div className="flex items-center gap-2">
              {!allShown ? (
                <>
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => setVisibleSteps((v) => Math.min(block.steps.length, v + 1))}
                  >
                    {locale === 'en' ? 'Next Step' : '推进下一步'}
                    <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => setVisibleSteps(block.steps.length)}
                  >
                    <ListChecks className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {locale === 'en' ? 'Show All' : '展开全解'}
                  </Button>
                </>
              ) : (
                block.steps.length > 1 && (
                  <Button size="xs" variant="ghost" onClick={() => setVisibleSteps(1)}>
                    <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {locale === 'en' ? 'Reset Steps' : '重置为分步自推'}
                  </Button>
                )
              )}
            </div>
          </div>
        </div>
      )}

      {hasBodyEn && hasBodyZh ? (
        <div className="mt-3">
          <BilingualContent
            enHtml={block.bodyHtml!}
            zhHtml={block.bodyZhHtml!}
            effectiveLang={languageMode}
            splitVariant="stacked"
            showDivider={true}
          />
        </div>
      ) : hasBodyEn ? (
        <div className="mt-3">
          <RichHtml html={block.bodyHtml!} />
        </div>
      ) : hasBodyZh && languageMode !== 'en' ? (
        <div className="mt-3">
          {languageMode === 'en_zh' && hasSteps && !hasAnyStepZh ? (
            <div className="border-t border-border/70 pt-2.5">
              <button
                type="button"
                onClick={() => setZhFallbackExpanded((v) => !v)}
                aria-expanded={zhFallbackExpanded}
                className="text-xs font-medium text-muted-foreground hover:text-primary cursor-pointer"
              >
                {zhFallbackExpanded
                  ? `▾ ${locale === 'en' ? 'Hide Chinese walkthrough' : '收起中文对照解析'}`
                  : `▸ ${locale === 'en' ? 'Show Chinese walkthrough (Ctrl+F searchable)' : '展开中文对照解析（Ctrl+F 仍可直接检索）'}`}
              </button>
              <div
                ref={zhFallbackRef}
                hidden={zhFallbackExpanded ? undefined : ('until-found' as unknown as boolean)}
                className="mt-2"
              >
                <div
                  data-bilingual-stacked="true"
                  className="rounded-xl bg-surface-subtle/60 px-4 py-3.5"
                >
                  <RichHtml html={block.bodyZhHtml!} />
                </div>
              </div>
            </div>
          ) : (
            <div
              data-bilingual-stacked="true"
              className="rounded-xl bg-surface-subtle/60 px-4 py-3.5"
            >
              <RichHtml html={block.bodyZhHtml!} />
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}

import { useEffect, useMemo, useRef } from 'react';
import {
  Brain,
  Check,
  ChevronDown,
  Lock,
  Search,
  Settings,
} from 'lucide-react';
import { PROVIDER_LABEL, isProfileReady } from '@/engine/ai-config';
import {
  THINKING_DIAL_LABELS,
  THINKING_DIAL_LEVELS,
  formatThinkingParamPreview,
  profileToDialLevel,
  resolveThinkingCapability,
  type ThinkingDialLevel,
} from '@/engine/ai-thinking';
import { renderCapabilityIcon } from './helpers';
import type { AiTutorController } from './useAiTutorController';
import { cn } from '@/lib/utils';

function compactModelDisplayName(modelId: string): string {
  const clean = modelId.trim();
  if (!clean) return 'Model';
  const slashIdx = clean.lastIndexOf('/');
  const tail = slashIdx >= 0 ? clean.slice(slashIdx + 1) : clean;
  return tail.length > 22 ? `${tail.slice(0, 20)}…` : tail;
}

export function ComposerModelSwitcher({ ctrl }: { ctrl: AiTutorController }) {
  const {
    isEn,
    activeProfile,
    profileReady,
    quickModelGroups,
    handleQuickSelectModel,
    handleSelectThinkingDialLevel,
    modelSwitcherOpen,
    setModelSwitcherOpen,
    modelSwitcherSearch,
    setModelSwitcherSearch,
    setSettingsOpen,
  } = ctrl;

  const containerRef = useRef<HTMLDivElement>(null);

  const activeModelEntry = useMemo(
    () =>
      (activeProfile.models ?? []).find(
        (m) => m.id.trim() === activeProfile.model.trim(),
      ) ?? null,
    [activeProfile.models, activeProfile.model],
  );

  const thinkingCap = useMemo(
    () => resolveThinkingCapability(activeProfile, activeModelEntry),
    [activeProfile, activeModelEntry],
  );

  const currentDialLevel = useMemo(
    () => profileToDialLevel(activeProfile, thinkingCap),
    [activeProfile, thinkingCap],
  );

  const paramPreview = useMemo(
    () => formatThinkingParamPreview(activeProfile, thinkingCap, isEn),
    [activeProfile, thinkingCap, isEn],
  );

  useEffect(() => {
    if (!modelSwitcherOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current?.contains(e.target as Node)) return;
      setModelSwitcherOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setModelSwitcherOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [modelSwitcherOpen, setModelSwitcherOpen]);

  const effortBadgeLabel = useMemo(() => {
    if (thinkingCap.tier === 'always_on_fixed') {
      return isEn ? 'Deep' : '固定推理';
    }
    if (thinkingCap.disabled) return null;
    return isEn
      ? THINKING_DIAL_LABELS[currentDialLevel].shortEn
      : THINKING_DIAL_LABELS[currentDialLevel].shortZh;
  }, [thinkingCap, currentDialLevel, isEn]);

  return (
    <div ref={containerRef} className="inline-flex min-w-0 items-center">
      <button
        type="button"
        data-testid="ai-quick-model-switcher"
        aria-expanded={modelSwitcherOpen}
        onClick={() => setModelSwitcherOpen((v) => !v)}
        title={
          isEn
            ? `Switch model & thinking effort: ${activeProfile.name} (${activeProfile.model})`
            : `切换模型与思考强度：${activeProfile.name}（${activeProfile.model}）`
        }
        className={cn(
          'inline-flex h-7 min-w-0 max-w-[10.5rem] overflow-hidden items-center gap-1 rounded-md border px-1.5 text-[11px] font-medium transition-colors cursor-pointer',
          modelSwitcherOpen
            ? 'border-border-strong bg-surface-subtle text-foreground shadow-xs'
            : 'border-border bg-surface text-foreground hover:bg-surface-subtle',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'h-1.5 w-1.5 shrink-0 rounded-full',
            profileReady ? 'bg-sem-ok' : 'bg-sem-warn',
          )}
        />
        <span data-testid="ai-active-profile-badge" className="min-w-0 flex-1 truncate font-mono text-[10.5px]">
          {compactModelDisplayName(activeProfile.model)}
        </span>
        {effortBadgeLabel && (
          <span
            data-testid="ai-composer-effort-badge"
            className="hidden @[370px]:inline-block shrink-0 rounded border border-border bg-surface-subtle px-1 py-0.2 text-[9.5px] font-medium text-muted-foreground"
          >
            {effortBadgeLabel}
          </span>
        )}
        <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
      </button>

      {modelSwitcherOpen && (
        <div
          data-testid="ai-quick-model-popover"
          data-sk-popover="true"
          className="absolute bottom-full left-0 z-40 mb-2 w-[min(360px,100%)] rounded-xl border border-border-strong bg-surface p-2.5 shadow-2xl space-y-2.5"
        >
          {/* Search Bar */}
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              strokeWidth={1.75}
            />
            <input
              type="text"
              autoFocus
              data-testid="ai-model-switcher-search"
              value={modelSwitcherSearch}
              onChange={(e) => setModelSwitcherSearch(e.target.value)}
              placeholder={
                isEn
                  ? 'Search provider, model ID, or capability (free / reasoning)...'
                  : '搜索厂商配置、模型 ID 或能力标签（推理 / 视觉 / 免费）…'
              }
              className="h-7 w-full rounded-md border border-border bg-surface-subtle/55 pl-8 pr-2 text-[11.5px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
          </div>

          {/* Provider-Grouped Model List */}
          <div className="max-h-52 overflow-y-auto sk-scroll-pane space-y-2 pr-0.5">
            {quickModelGroups.length === 0 ? (
              <div className="py-5 text-center text-[11px] text-muted-foreground">
                {isEn ? 'No matching models found' : '未找到匹配的模型'}
              </div>
            ) : (
              quickModelGroups.map(({ profile, models }) => {
                const ready = isProfileReady(profile);
                return (
                  <div key={profile.id} className="space-y-0.5">
                    <div className="flex items-center justify-between gap-1.5 px-1.5 py-0.5 text-[10.5px]">
                      <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-foreground">
                        <span
                          className={cn(
                            'h-1.5 w-1.5 shrink-0 rounded-full',
                            ready ? 'bg-sem-ok' : 'bg-border-strong',
                          )}
                        />
                        <span className="truncate">{profile.name}</span>
                        {!ready && (
                          <span className="shrink-0 text-[9.5px] font-normal text-muted-foreground">
                            {isEn ? '(no key)' : '(未填密钥)'}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 rounded border border-border/70 bg-surface-subtle/70 px-1 py-0.2 font-mono text-[9.5px] text-muted-foreground">
                        {PROVIDER_LABEL[profile.provider]}
                      </span>
                    </div>

                    {models.map((entry) => {
                      const isCurrent =
                        profile.id === activeProfile.id &&
                        entry.id === activeProfile.model.trim();
                      return (
                        <button
                          key={`${profile.id}:${entry.id}`}
                          type="button"
                          data-testid={`ai-model-option-${entry.id}`}
                          onClick={() => handleQuickSelectModel(profile.id, entry.id)}
                          className={cn(
                            'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors cursor-pointer',
                            isCurrent
                              ? 'bg-surface-subtle font-semibold text-foreground'
                              : 'text-foreground/85 hover:bg-surface-subtle/70',
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            {isCurrent ? (
                              <Check className="h-3 w-3 shrink-0 text-primary" strokeWidth={2} />
                            ) : (
                              <span className="h-3 w-3 shrink-0" />
                            )}
                            <span className="truncate font-mono text-[11px]">{entry.id}</span>
                          </span>
                          {entry.capabilities && entry.capabilities.length > 0 && (
                            <span className="flex shrink-0 items-center gap-1">
                              {entry.capabilities.map((cap) => (
                                <span key={cap} title={cap}>
                                  {renderCapabilityIcon(cap)}
                                </span>
                              ))}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })
            )}
          </div>

          {/* Embedded 6-Level Thinking Effort Dial with Capability Guard */}
          <div
            data-testid="ai-thinking-effort-panel"
            data-thinking-tier={thinkingCap.tier}
            data-thinking-disabled={thinkingCap.disabled ? 'true' : 'false'}
            className="rounded-lg border border-border bg-surface-subtle/50 p-2 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-foreground">
                {thinkingCap.disabled ? (
                  <Lock className="h-3 w-3 text-muted-foreground" strokeWidth={1.75} />
                ) : (
                  <Brain className="h-3 w-3 text-primary" strokeWidth={1.75} />
                )}
                <span>{isEn ? 'Thinking Effort' : '思考强度'}</span>
              </span>
              <span
                data-testid="ai-thinking-param-preview"
                className="truncate font-mono text-[10px] text-muted-foreground"
                title={paramPreview}
              >
                {paramPreview}
              </span>
            </div>

            <div
              role="radiogroup"
              aria-label={isEn ? 'Thinking effort level' : '思考强度档位'}
              className="grid grid-cols-6 gap-1"
            >
              {THINKING_DIAL_LEVELS.map((level: ThinkingDialLevel) => {
                const isAllowed =
                  !thinkingCap.disabled && thinkingCap.allowedLevels.includes(level);
                const isSelected = !thinkingCap.disabled && currentDialLevel === level;
                return (
                  <button
                    key={level}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    disabled={!isAllowed}
                    data-testid={`ai-thinking-dial-${level}`}
                    onClick={() => handleSelectThinkingDialLevel(level, thinkingCap)}
                    className={cn(
                      'h-6 rounded-md border text-[10.5px] font-medium transition-colors',
                      isSelected
                        ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                        : isAllowed
                          ? 'border-border bg-surface text-foreground hover:bg-surface-subtle cursor-pointer'
                          : 'border-border/50 bg-surface/40 text-muted-foreground/45 cursor-not-allowed',
                    )}
                  >
                    {isEn
                      ? THINKING_DIAL_LABELS[level].shortEn
                      : THINKING_DIAL_LABELS[level].shortZh}
                  </button>
                );
              })}
            </div>

            {thinkingCap.disabled && (
              <p
                data-testid="ai-thinking-disabled-reason"
                className="text-[10.5px] leading-snug text-muted-foreground"
              >
                {isEn ? thinkingCap.reasonEn : thinkingCap.reasonZh}
              </p>
            )}
          </div>

          {/* Footer Link */}
          <div className="flex items-center justify-between border-t border-border/75 pt-1.5">
            <span className="text-[10.5px] text-muted-foreground">
              {isEn ? 'Keys stay in browser storage only' : '密钥仅存于浏览器本地'}
            </span>
            <button
              type="button"
              data-testid="ai-model-switcher-manage-btn"
              onClick={() => {
                setModelSwitcherOpen(false);
                setSettingsOpen(true);
              }}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-foreground hover:text-primary transition-colors cursor-pointer"
            >
              <Settings className="h-3 w-3" strokeWidth={1.75} />
              <span>{isEn ? 'Manage APIs ->' : '管理 API 与拉取模型 →'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

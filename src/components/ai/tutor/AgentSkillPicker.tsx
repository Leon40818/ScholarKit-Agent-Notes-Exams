import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  FileText,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  ALL_BUILT_IN_AGENTS,
  CORE_EXPERT_AGENT_IDS,
  WORKFLOW_PROMPT_MODE_IDS,
  type AiPromptMode,
  type AiStyleSliders,
} from '@/engine/ai-prompts';
import type { AiTutorController } from './useAiTutorController';
import { cn } from '@/lib/utils';

const STYLE_SLIDER_SPECS: ReadonlyArray<{
  key: keyof AiStyleSliders;
  labelZh: string;
  labelEn: string;
  stopsZh: [string, string, string];
  stopsEn: [string, string, string];
}> = [
  {
    key: 'conciseness',
    labelZh: '讲解篇幅',
    labelEn: 'Length',
    stopsZh: ['极简', '均衡', '详尽'],
    stopsEn: ['Brief', 'Balanced', 'Deep'],
  },
  {
    key: 'rigor',
    labelZh: '严谨程度',
    labelEn: 'Rigor',
    stopsZh: ['直观', '适中', '形式化'],
    stopsEn: ['Intuitive', 'Standard', 'Formal'],
  },
  {
    key: 'analogy',
    labelZh: '类比比例',
    labelEn: 'Analogy',
    stopsZh: ['克制', '适中', '丰富'],
    stopsEn: ['Direct', 'Balanced', 'Rich'],
  },
];

export function AgentSkillPicker({ ctrl }: { ctrl: AiTutorController }) {
  const {
    isEn,
    activePromptMode,
    getModeLabel,
    getModeDescription,
    handleSelectPromptMode,
    handleFillPresetTemplate,
    openPromptManager,
    workspace,
    styleSliders,
    updateStyleSlider,
  } = ctrl;

  const [open, setOpen] = useState(false);
  const [hoveredInfo, setHoveredInfo] = useState<{
    title: string;
    desc: string;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const coreAgents = CORE_EXPERT_AGENT_IDS.map((id) =>
    ALL_BUILT_IN_AGENTS.find((m) => m.id === id),
  ).filter((m): m is AiPromptMode => Boolean(m));

  const workflowModes = WORKFLOW_PROMPT_MODE_IDS.map((id) =>
    ALL_BUILT_IN_AGENTS.find((m) => m.id === id),
  ).filter((m): m is AiPromptMode => Boolean(m));

  const hasNonDefaultStyle =
    styleSliders.conciseness !== 2 ||
    styleSliders.rigor !== 2 ||
    styleSliders.analogy !== 2;

  return (
    <div ref={containerRef} className="inline-flex min-w-0 items-center">
      <button
        type="button"
        data-testid="ai-agent-skill-picker-btn"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title={getModeDescription(activePromptMode)}
        className={cn(
          'inline-flex h-7 min-w-0 max-w-[7.5rem] overflow-hidden items-center gap-1 rounded-md border px-1.5 text-[11px] font-medium transition-colors cursor-pointer',
          open
            ? 'border-border-strong bg-surface-subtle text-foreground shadow-xs'
            : 'border-border bg-surface text-foreground hover:bg-surface-subtle',
        )}
      >
        <Sparkles
          className="hidden @[370px]:inline-block h-3 w-3 shrink-0 text-muted-foreground"
          strokeWidth={1.75}
        />
        <span className="min-w-0 flex-1 truncate">{getModeLabel(activePromptMode)}</span>
        {hasNonDefaultStyle && (
          <span
            data-testid="ai-style-tuned-dot"
            aria-hidden="true"
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
          />
        )}
        <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
      </button>

      {open && (
        <div
          data-testid="ai-agent-skill-popover"
          data-sk-popover="true"
          className="absolute bottom-full left-0 z-40 mb-2 w-[min(368px,100%)] max-h-[70vh] overflow-y-auto sk-scroll-pane rounded-xl border border-border-strong bg-surface p-2.5 shadow-2xl space-y-2.5"
        >
          {/* Section 1: 6 Core Expert Agents */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] font-semibold text-muted-foreground">
                {isEn ? 'Expert Agents (6 Core Roles)' : '专家角色（6 大内置 Agent）'}
              </span>
              {activePromptMode.starterPrompt && (
                <button
                  type="button"
                  data-testid="ai-fill-template-btn"
                  onClick={() => {
                    handleFillPresetTemplate();
                    setOpen(false);
                  }}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                >
                  <FileText className="h-2.5 w-2.5" strokeWidth={1.75} />
                  <span>{isEn ? 'Fill starter' : '填入开场模板'}</span>
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1">
              {coreAgents.map((agent) => {
                const selected = activePromptMode.id === agent.id;
                const label = getModeLabel(agent);
                const desc = getModeDescription(agent);
                return (
                  <button
                    key={agent.id}
                    type="button"
                    data-testid={`ai-agent-option-${agent.id}`}
                    onMouseEnter={() => setHoveredInfo({ title: label, desc })}
                    onFocus={() => setHoveredInfo({ title: label, desc })}
                    onClick={() => handleSelectPromptMode(agent.id)}
                    className={cn(
                      'flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1.5 text-left text-[11px] font-medium transition-colors cursor-pointer',
                      selected
                        ? 'border-primary bg-primary-soft/50 text-foreground'
                        : 'border-border/80 bg-surface text-foreground/90 hover:bg-surface-subtle',
                    )}
                  >
                    <span className="truncate">{label}</span>
                    {selected && (
                      <Check className="h-3 w-3 shrink-0 text-primary" strokeWidth={2} />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Workflow & Custom Presets Row + Direct Link to 3-Tab Custom Workbench */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] font-semibold text-muted-foreground">
                {isEn ? 'Exam Workflows & Custom Presets' : '专项模式与自定义预设'}
              </span>
              <button
                type="button"
                data-testid="ai-open-prompt-manager"
                onClick={() => {
                  setOpen(false);
                  openPromptManager('agents');
                }}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
              >
                <SlidersHorizontal className="h-2.5 w-2.5" strokeWidth={1.75} />
                <span>{isEn ? 'Customize Workbench' : '角色 / 宏 / 划词管理'}</span>
              </button>
            </div>
            <div className="flex flex-wrap gap-1">
              {[...workflowModes, ...workspace.promptPresets].map((mode) => {
                const selected = activePromptMode.id === mode.id;
                const label = getModeLabel(mode);
                const desc = getModeDescription(mode);
                return (
                  <button
                    key={mode.id}
                    type="button"
                    data-testid={`ai-agent-option-${mode.id}`}
                    onMouseEnter={() => setHoveredInfo({ title: label, desc })}
                    onFocus={() => setHoveredInfo({ title: label, desc })}
                    onClick={() => handleSelectPromptMode(mode.id)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition-colors cursor-pointer',
                      selected
                        ? 'border-primary bg-primary-soft/50 text-foreground'
                        : 'border-border bg-surface text-foreground/85 hover:bg-surface-subtle',
                    )}
                  >
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section 2: 3 Student-Friendly Style Sliders */}
          <div className="rounded-lg border border-border/80 bg-surface-subtle/45 p-2 space-y-1.5">
            <div className="text-[10.5px] font-semibold text-muted-foreground">
              {isEn ? 'Teaching Style Tuning' : '讲解风格微调'}
            </div>
            <div className="space-y-1.5">
              {STYLE_SLIDER_SPECS.map((spec) => {
                const val = styleSliders[spec.key];
                const stops = isEn ? spec.stopsEn : spec.stopsZh;
                return (
                  <div
                    key={spec.key}
                    className="flex items-center justify-between gap-2 text-[10.5px]"
                  >
                    <span className="shrink-0 text-muted-foreground">
                      {isEn ? spec.labelEn : spec.labelZh}
                    </span>
                    <div className="inline-flex rounded-md border border-border bg-surface p-0.5">
                      {([1, 2, 3] as const).map((lvl, idx) => (
                        <button
                          key={lvl}
                          type="button"
                          data-testid={`ai-style-${spec.key}-${lvl}`}
                          onClick={() => updateStyleSlider(spec.key, lvl)}
                          className={cn(
                            'rounded px-2 py-0.5 text-[10px] font-medium transition-colors cursor-pointer',
                            val === lvl
                              ? 'bg-primary text-primary-foreground'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {stops[idx]}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live Hover Explanation Card */}
          <div
            data-testid="ai-agent-skill-hover-card"
            className="rounded-lg border border-border/75 bg-surface-subtle/60 px-2.5 py-1.5 text-[10.5px] leading-snug"
          >
            <div className="font-semibold text-foreground">
              {hoveredInfo?.title ?? getModeLabel(activePromptMode)}
            </div>
            <p className="mt-0.5 text-muted-foreground">
              {hoveredInfo?.desc ?? getModeDescription(activePromptMode)}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

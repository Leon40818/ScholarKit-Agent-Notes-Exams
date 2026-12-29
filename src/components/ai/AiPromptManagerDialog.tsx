import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  BUILT_IN_PROMPT_MODES,
  type AiPromptMode,
  type AiPromptRagBias,
} from '@/engine/ai-prompts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { FormFieldHeader } from '@/components/ui/filter-checkbox';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const RAG_BIAS_OPTIONS: Array<{
  value: AiPromptRagBias;
  labelZh: string;
  labelEn: string;
  hintZh: string;
  hintEn: string;
}> = [
  {
    value: 'balanced',
    labelZh: '均衡检索',
    labelEn: 'Balanced',
    hintZh: '平衡知识点定义、图谱与例题',
    hintEn: 'Balance definitions, graph context, and worked examples',
  },
  {
    value: 'prereqs',
    labelZh: '先修优先',
    labelEn: 'Prerequisites First',
    hintZh: '扩展 1-Hop 先修知识，适合直觉类比',
    hintEn: 'Expand 1-hop prerequisites for intuitive analogies',
  },
  {
    value: 'comparisons',
    labelZh: '对比优先',
    labelEn: 'Comparisons First',
    hintZh: '优先拉取易混对比矩阵与边界差异',
    hintEn: 'Prioritize comparison tables and boundary distinctions',
  },
  {
    value: 'examples',
    labelZh: '例题优先',
    labelEn: 'Examples First',
    hintZh: '优先拉取课程例题与分步演算块',
    hintEn: 'Prioritize worked examples and step-by-step traces',
  },
  {
    value: 'concise',
    labelZh: '精简速记',
    labelEn: 'Concise Cram',
    hintZh: '压缩扩展背景，突出高频必背要点',
    hintEn: 'Compress background to highlight high-yield exam takeaways',
  },
  {
    value: 'wrong_drill',
    labelZh: '错题补强',
    labelEn: 'Wrong-Item Drill',
    hintZh: '强化错题同源考点与变式题生成',
    hintEn: 'Target missed concepts and generate variant practice drills',
  },
];

const RAG_BIAS_LABEL_ZH: Record<AiPromptRagBias, string> = {
  balanced: '均衡检索',
  prereqs: '先修优先',
  comparisons: '对比优先',
  examples: '例题优先',
  concise: '精简速记',
  wrong_drill: '错题补强',
};

const RAG_BIAS_LABEL_EN: Record<AiPromptRagBias, string> = {
  balanced: 'Balanced',
  prereqs: 'Prerequisites',
  comparisons: 'Comparisons',
  examples: 'Examples',
  concise: 'Concise',
  wrong_drill: 'Wrong-Item Drill',
};

const BUILT_IN_MODE_EN: Record<
  string,
  { label: string; shortLabel: string; description: string }
> = {
  tutor_balanced: {
    label: 'Standard Tutor',
    shortLabel: 'Standard',
    description:
      'Balanced course tutoring combining rigorous definitions, intuition, and worked examples.',
  },
  feynman_intuition: {
    label: 'Feynman Intuition',
    shortLabel: 'Feynman',
    description:
      'Activates prerequisites and everyday analogies first, then maps cleanly back to formal definitions.',
  },
  socratic_guide: {
    label: 'Socratic Guide',
    shortLabel: 'Socratic',
    description:
      'Guides you with 2-3 progressive questions instead of giving the full conclusion up front.',
  },
  exam_trap: {
    label: 'Exam Pitfalls & Distinctions',
    shortLabel: 'Pitfalls',
    description:
      'Focuses on comparison matrices, boundary counterexamples, and high-frequency exam traps.',
  },
  step_derivation: {
    label: 'Rigorous Derivation',
    shortLabel: 'Derive',
    description:
      'Emphasizes worked examples, formal notation, and step-by-step execution traces.',
  },
  cram_quiz: {
    label: 'Cram Sheet & Self-Quiz',
    shortLabel: 'Cram',
    description:
      'Condensed high-yield exam takeaways paired with quick self-check questions.',
  },
  drill_from_errors: {
    label: 'Wrong-Item Variant Drill',
    shortLabel: 'Drill',
    description:
      'Generates targeted variant practice items and error-proofing reviews from missed questions.',
  },
};

interface PresetDraft {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  ragBias: AiPromptRagBias;
  systemInstruction: string;
  starterPrompt: string;
  isNew: boolean;
}

function createBlankPresetDraft(): PresetDraft {
  return {
    id: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    label: '',
    shortLabel: '',
    description: '',
    ragBias: 'balanced',
    systemInstruction: '',
    starterPrompt: '',
    isNew: true,
  };
}

export interface AiPromptManagerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customPresets: readonly AiPromptMode[];
  activeModeId: string;
  onSelectMode: (modeId: string) => void;
  onSavePreset: (preset: AiPromptMode) => Promise<AiPromptMode>;
  onDeletePreset: (presetId: string) => Promise<void>;
  onShowToast?: (msg: string) => void;
}

export function AiPromptManagerDialog({
  open,
  onOpenChange,
  customPresets,
  activeModeId,
  onSelectMode,
  onSavePreset,
  onDeletePreset,
  onShowToast,
}: AiPromptManagerDialogProps) {
  const { locale, t } = useI18n();
  const isEn = locale === 'en';
  const [editing, setEditing] = useState<PresetDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editorFormRef = useRef<HTMLFormElement>(null);

  const getBiasLabel = (bias: AiPromptRagBias) =>
    isEn ? RAG_BIAS_LABEL_EN[bias] : RAG_BIAS_LABEL_ZH[bias];

  const getBuiltInDisplay = (mode: AiPromptMode) => {
    if (isEn && BUILT_IN_MODE_EN[mode.id]) {
      return BUILT_IN_MODE_EN[mode.id];
    }
    return {
      label: mode.label,
      shortLabel: mode.shortLabel,
      description: mode.description,
    };
  };

  useEffect(() => {
    if (!open) {
      setEditing(null);
      setError(null);
    }
  }, [open]);

  useEffect(() => {
    if (editing && editorFormRef.current) {
      editorFormRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [editing?.id, editing?.isNew]);

  const startCloneBuiltIn = (mode: AiPromptMode) => {
    const display = getBuiltInDisplay(mode);
    setError(null);
    setEditing({
      id: `custom-${mode.id}-${Date.now().toString(36)}`,
      label: (isEn ? `${display.label} (Custom)` : `${mode.label}（自定义）`).slice(0, 40),
      shortLabel: display.shortLabel.slice(0, 12),
      description: display.description.slice(0, 160),
      ragBias: mode.ragBias,
      systemInstruction: mode.systemInstruction,
      starterPrompt: mode.starterPrompt ?? '',
      isNew: true,
    });
  };

  const startEditCustom = (preset: AiPromptMode) => {
    setError(null);
    setEditing({
      id: preset.id,
      label: preset.label,
      shortLabel: preset.shortLabel,
      description: preset.description,
      ragBias: preset.ragBias,
      systemInstruction: preset.systemInstruction,
      starterPrompt: preset.starterPrompt ?? '',
      isNew: false,
    });
  };

  const insertPlaceholder = (token: '{{selection}}' | '{{concept}}') => {
    setEditing((prev) => {
      if (!prev) return prev;
      const next = prev.starterPrompt
        ? `${prev.starterPrompt}${prev.starterPrompt.endsWith(' ') ? '' : ' '}${token}`
        : isEn
          ? `Explain ${token}`
          : `请帮我讲解 ${token}`;
      return { ...prev, starterPrompt: next.slice(0, 400) };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const label = editing.label.trim();
    const systemInstruction = editing.systemInstruction.trim();
    if (!label) {
      setError(isEn ? 'Please enter a preset name.' : '请填写预设名称');
      return;
    }
    if (!systemInstruction) {
      setError(isEn ? 'Please enter a system teaching instruction.' : '请填写系统教学指令');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = await onSavePreset({
        id: editing.id,
        label: label.slice(0, 40),
        shortLabel: (editing.shortLabel.trim() || label.slice(0, 6)).slice(0, 12),
        description: editing.description.trim().slice(0, 160),
        ragBias: editing.ragBias,
        systemInstruction: systemInstruction.slice(0, 1200),
        starterPrompt: editing.starterPrompt.trim()
          ? editing.starterPrompt.trim().slice(0, 400)
          : undefined,
        isBuiltIn: false,
      });
      onSelectMode(saved.id);
      setEditing(null);
      onShowToast?.(
        isEn ? `Saved custom preset "${saved.label}"` : `已保存自定义预设「${saved.label}」`,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to save preset'
            : '保存预设失败',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (preset: AiPromptMode) => {
    await onDeletePreset(preset.id);
    if (editing?.id === preset.id) {
      setEditing(null);
    }
    if (activeModeId === preset.id) {
      onSelectMode(BUILT_IN_PROMPT_MODES[0].id);
    }
    onShowToast?.(
      isEn ? `Deleted custom preset "${preset.label}"` : `已删除自定义预设「${preset.label}」`,
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="ai-prompt-manager-dialog"
        className="max-h-[88vh] w-[min(94vw,46rem)] overflow-y-auto sk-scroll-pane p-5"
      >
        <div className="pr-8">
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
            {isEn ? 'Pedagogical Modes & Custom Prompt Presets' : '教学模式与自定义 Prompt 预设管理'}
          </div>
          <DialogTitle className="mt-1">
            {isEn ? 'AI Teaching Modes & Presets' : 'AI 教学模式与预设管理'}
          </DialogTitle>
          <DialogDescription className="mt-0.5 text-xs">
            {isEn
              ? '7 built-in pedagogical modes paired with RAG retrieval biases. Clone and customize any mode locally (stored with study settings, never includes API keys).'
              : '内置 7 种教学法模式并联动 RAG 检索偏置；可一键复制改写为你的专属预设（仅存本机学习设置，不含任何 API Key）。'}
          </DialogDescription>
        </div>

        <div className="mt-4 space-y-5">
          {/* Custom Presets Section */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-semibold text-foreground">
                  {isEn
                    ? `My Custom Presets (${customPresets.length})`
                    : `我的自定义预设 (${customPresets.length})`}
                </h3>
              </div>
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="ai-prompt-new-custom-btn"
                onClick={() => {
                  setError(null);
                  setEditing(createBlankPresetDraft());
                }}
                className="h-6 px-2 text-[11px]"
              >
                <Plus className="h-3 w-3" strokeWidth={1.75} />
                {isEn ? 'New Custom Preset' : '新建自定义预设'}
              </Button>
            </div>

            {/* Inline Editor */}
            {editing && (
              <form
                ref={editorFormRef}
                data-testid="ai-prompt-editor-form"
                onSubmit={(e) => void handleSave(e)}
                className="rounded-xl border border-border-strong bg-surface-subtle/45 p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    {editing.isNew
                      ? isEn
                        ? 'Create / Clone Custom Preset'
                        : '新建 / 复制自定义预设'
                      : isEn
                        ? `Edit Preset: ${editing.label}`
                        : `编辑预设：${editing.label}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditing(null)}
                    aria-label={isEn ? 'Close preset editor' : '关闭预设编辑器'}
                    className="rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-start">
                  <div className="space-y-1 sm:col-span-1">
                    <FormFieldHeader
                      label={isEn ? 'Preset Name *' : '预设名称 *'}
                      htmlFor="ai-preset-label"
                    />
                    <input
                      id="ai-preset-label"
                      data-testid="ai-prompt-input-label"
                      type="text"
                      required
                      maxLength={40}
                      value={editing.label}
                      onChange={(e) =>
                        setEditing((prev) => (prev ? { ...prev, label: e.target.value } : prev))
                      }
                      placeholder={
                        isEn ? 'e.g. Short-Answer Polish' : '例如：英文简答题润色'
                      }
                      className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <FormFieldHeader
                      label={isEn ? 'Short Label (max 12)' : '短标签（最多 12 字）'}
                      htmlFor="ai-preset-short"
                    />
                    <input
                      id="ai-preset-short"
                      data-testid="ai-prompt-input-short"
                      type="text"
                      maxLength={12}
                      value={editing.shortLabel}
                      onChange={(e) =>
                        setEditing((prev) =>
                          prev ? { ...prev, shortLabel: e.target.value } : prev,
                        )
                      }
                      placeholder={isEn ? 'e.g. Polish' : '例如：润色'}
                      className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <FormFieldHeader
                      label={isEn ? 'RAG Retrieval Bias' : 'RAG 检索偏置'}
                      htmlFor="ai-preset-bias"
                    />
                    <select
                      id="ai-preset-bias"
                      data-testid="ai-prompt-input-bias"
                      value={editing.ragBias}
                      onChange={(e) =>
                        setEditing((prev) =>
                          prev
                            ? { ...prev, ragBias: e.target.value as AiPromptRagBias }
                            : prev,
                        )
                      }
                      className="h-9 w-full rounded-md border border-border bg-surface px-2 text-xs text-foreground focus:border-primary focus:outline-none"
                    >
                      {RAG_BIAS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {isEn
                            ? `${opt.labelEn} (${opt.value})`
                            : `${opt.labelZh}（${opt.value}）`}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <FormFieldHeader
                    label={isEn ? 'One-Line Description' : '一句话简介'}
                    htmlFor="ai-preset-desc"
                  />
                  <input
                    id="ai-preset-desc"
                    data-testid="ai-prompt-input-desc"
                    type="text"
                    maxLength={160}
                    value={editing.description}
                    onChange={(e) =>
                      setEditing((prev) =>
                        prev ? { ...prev, description: e.target.value } : prev,
                      )
                    }
                    placeholder={
                      isEn
                        ? 'Describe when to use this teaching mode...'
                        : '说明这个模式适合什么学习场景…'
                    }
                    className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label htmlFor="ai-preset-sys" className="font-medium text-foreground">
                      {isEn
                        ? 'System Teaching Instruction (systemInstruction) *'
                        : '系统教学指令 (systemInstruction) *'}
                    </label>
                    <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      {editing.systemInstruction.length}/1200
                    </span>
                  </div>
                  <textarea
                    id="ai-preset-sys"
                    data-testid="ai-prompt-input-system"
                    required
                    rows={4}
                    maxLength={1200}
                    value={editing.systemInstruction}
                    onChange={(e) =>
                      setEditing((prev) =>
                        prev ? { ...prev, systemInstruction: e.target.value } : prev,
                      )
                    }
                    placeholder={
                      isEn
                        ? 'Describe the teaching style, answer structure, and rigor expected from the AI tutor...'
                        : '描述你希望 AI 助教采用的教学风格、回答结构与严谨性要求...'
                    }
                    className="w-full resize-y rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs leading-relaxed text-foreground focus:border-primary focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                    <label htmlFor="ai-preset-user" className="font-medium text-foreground">
                      {isEn ? (
                        <>
                          Optional Starter Prompt Template (supports{' '}
                          <code className="font-mono">{'{{selection}}'}</code> /{' '}
                          <code className="font-mono">{'{{concept}}'}</code>)
                        </>
                      ) : (
                        <>
                          可选默认提问模板（支持 <code className="font-mono">{'{{selection}}'}</code> /{' '}
                          <code className="font-mono">{'{{concept}}'}</code>）
                        </>
                      )}
                    </label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => insertPlaceholder('{{selection}}')}
                        className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] text-primary hover:bg-primary-soft cursor-pointer"
                      >
                        +{'{{selection}}'}
                      </button>
                      <button
                        type="button"
                        onClick={() => insertPlaceholder('{{concept}}')}
                        className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] text-primary hover:bg-primary-soft cursor-pointer"
                      >
                        +{'{{concept}}'}
                      </button>
                    </div>
                  </div>
                  <textarea
                    id="ai-preset-user"
                    data-testid="ai-prompt-input-starter"
                    rows={2}
                    maxLength={400}
                    value={editing.starterPrompt}
                    onChange={(e) =>
                      setEditing((prev) =>
                        prev ? { ...prev, starterPrompt: e.target.value } : prev,
                      )
                    }
                    placeholder={
                      isEn
                        ? 'e.g. Break down {{concept}} by rubric points and explain: {{selection}}'
                        : '例如：请按得分点拆解 {{concept}}，并解释划选段落：{{selection}}'
                    }
                    className="w-full resize-y rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs leading-relaxed text-foreground focus:border-primary focus:outline-none"
                  />
                </div>

                {error && <p className="text-xs text-sem-core">{error}</p>}

                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => setEditing(null)}
                  >
                    {t('common.cancel')}
                  </Button>
                  <Button
                    type="submit"
                    size="xs"
                    variant="default"
                    data-testid="ai-prompt-save-btn"
                    disabled={saving}
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {isEn ? 'Save Preset' : '保存预设'}
                  </Button>
                </div>
              </form>
            )}

            {customPresets.length === 0 && !editing ? (
              <div className="rounded-xl border border-dashed border-border bg-surface-subtle/35 px-4 py-4 text-center text-xs text-muted-foreground">
                {isEn
                  ? 'No custom presets yet. Click "New Custom Preset" above, or clone any built-in mode below.'
                  : '暂无自定义预设。点击上方「新建自定义预设」，或从下方任意内置模式一键「复制为自定义预设」。'}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {customPresets.map((preset) => {
                  const isActive = activeModeId === preset.id;
                  return (
                    <div
                      key={preset.id}
                      data-testid={`ai-custom-preset-${preset.id}`}
                      className={cn(
                        'rounded-xl border p-3 space-y-1.5 transition-colors',
                        isActive
                          ? 'border-border-strong bg-surface-subtle/40'
                          : 'border-border bg-surface',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-xs font-semibold text-foreground">
                              {preset.label}
                            </span>
                            <Badge variant="default">{getBiasLabel(preset.ragBias)}</Badge>
                          </div>
                          {preset.description && (
                            <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">
                              {preset.description}
                            </p>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => startEditCustom(preset)}
                            title={isEn ? 'Edit preset' : '编辑预设'}
                            aria-label={isEn ? 'Edit preset' : '编辑预设'}
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(preset)}
                            title={isEn ? 'Delete preset' : '删除预设'}
                            aria-label={isEn ? 'Delete preset' : '删除预设'}
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-sem-core-soft/60 hover:text-sem-core cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        </div>
                      </div>

                      <details className="text-[11px]">
                        <summary className="cursor-pointer text-muted-foreground hover:text-foreground select-none">
                          {isEn ? 'View system instruction' : '查看系统指令'}
                        </summary>
                        <p className="mt-1 rounded border border-border/70 bg-surface-subtle/50 p-2 whitespace-pre-wrap text-[11px] leading-relaxed text-foreground/85">
                          {preset.systemInstruction}
                        </p>
                      </details>

                      <div className="flex justify-end pt-0.5">
                        <Button
                          type="button"
                          size="xs"
                          variant={isActive ? 'secondary' : 'outline'}
                          onClick={() => {
                            onSelectMode(preset.id);
                            onOpenChange(false);
                          }}
                          className="h-6 px-2 text-[11px]"
                        >
                          {isActive
                            ? isEn
                              ? 'Active'
                              : '当前已选用'
                            : isEn
                              ? 'Use Preset'
                              : '切换为此预设'}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Built-in 7 Pedagogical Modes Section */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
              <h3 className="text-xs font-semibold text-foreground">
                {isEn
                  ? `Built-in Teaching Modes (${BUILT_IN_PROMPT_MODES.length})`
                  : `内置教学模式（${BUILT_IN_PROMPT_MODES.length} 种）`}
              </h3>
            </div>

            <div className="space-y-2">
              {BUILT_IN_PROMPT_MODES.map((mode) => {
                const isActive = activeModeId === mode.id;
                const display = getBuiltInDisplay(mode);
                return (
                  <div
                    key={mode.id}
                    data-testid={`ai-builtin-mode-${mode.id}`}
                    className={cn(
                      'rounded-xl border p-3 space-y-2',
                      isActive
                        ? 'border-border-strong bg-surface-subtle/50'
                        : 'border-border bg-surface-subtle/20',
                    )}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-foreground">
                            {display.label}
                          </span>
                          <Badge variant="default">{display.shortLabel}</Badge>
                          <Badge variant="neutral">
                            RAG: {getBiasLabel(mode.ragBias)}
                          </Badge>
                          {isActive && (
                            <Badge variant="ok">{isEn ? 'Active' : '当前模式'}</Badge>
                          )}
                        </div>
                        <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                          {display.description}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          data-testid={`ai-clone-mode-${mode.id}`}
                          onClick={() => startCloneBuiltIn(mode)}
                          className="h-6 px-2 text-[11px]"
                        >
                          <Copy className="h-3 w-3" strokeWidth={1.75} />
                          {isEn ? 'Clone as Custom' : '复制为自定义预设'}
                        </Button>
                        {!isActive && (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() => {
                              onSelectMode(mode.id);
                              onOpenChange(false);
                            }}
                            className="h-6 px-2 text-[11px]"
                          >
                            {isEn ? 'Use' : '选用'}
                          </Button>
                        )}
                      </div>
                    </div>

                    <details className="rounded-lg border border-border/70 bg-surface px-2.5 py-1.5 text-[11px]">
                      <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground select-none">
                        {isEn ? 'Preview system instruction' : '展开系统指令预览'}
                      </summary>
                      <div className="mt-1.5 space-y-1.5 border-t border-border/60 pt-1.5 text-[11px] leading-relaxed text-foreground/85">
                        <p className="whitespace-pre-wrap">{mode.systemInstruction}</p>
                        {mode.starterPrompt && (
                          <p className="text-muted-foreground">
                            <span className="font-medium text-foreground">
                              {isEn ? 'Starter Prompt: ' : '默认引导词：'}
                            </span>
                            {mode.starterPrompt}
                          </p>
                        )}
                      </div>
                    </details>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

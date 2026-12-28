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
import { cn } from '@/lib/utils';

const RAG_BIAS_OPTIONS: Array<{
  value: AiPromptRagBias;
  label: string;
  hint: string;
}> = [
  { value: 'balanced', label: '均衡检索', hint: '平衡知识点定义、图谱与例题' },
  { value: 'prereqs', label: '先修优先', hint: '扩展 1-Hop 先修知识，适合直觉类比' },
  { value: 'comparisons', label: '对比优先', hint: '优先拉取易混对比矩阵与边界差异' },
  { value: 'examples', label: '例题优先', hint: '优先拉取课程例题与分步演算块' },
  { value: 'concise', label: '精简速记', hint: '压缩扩展背景，突出高频必背要点' },
  { value: 'wrong_drill', label: '错题补强', hint: '强化错题同源考点与变式题生成' },
];

const RAG_BIAS_LABEL: Record<AiPromptRagBias, string> = {
  balanced: '均衡检索',
  prereqs: '先修优先',
  comparisons: '对比优先',
  examples: '例题优先',
  concise: '精简速记',
  wrong_drill: '错题补强',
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
  const [editing, setEditing] = useState<PresetDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editorFormRef = useRef<HTMLFormElement>(null);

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
    setError(null);
    setEditing({
      id: `custom-${mode.id}-${Date.now().toString(36)}`,
      label: `${mode.label}（自定义）`.slice(0, 40),
      shortLabel: mode.shortLabel.slice(0, 12),
      description: mode.description.slice(0, 160),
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
      setError('请填写预设名称');
      return;
    }
    if (!systemInstruction) {
      setError('请填写系统教学指令');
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
      onShowToast?.(`已保存自定义预设「${saved.label}」`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存预设失败');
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
    onShowToast?.(`已删除自定义预设「${preset.label}」`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="ai-prompt-manager-dialog"
        className="max-h-[88vh] w-[min(94vw,46rem)] overflow-y-auto sk-scroll-pane p-5"
      >
        <div className="pr-8">
          <div className="flex items-center gap-1.5 text-xs font-medium text-primary">
            <SlidersHorizontal className="h-3.5 w-3.5" />
            教学模式与自定义 Prompt 预设管理
          </div>
          <DialogTitle className="mt-1">AI 教学模式与预设管理</DialogTitle>
          <DialogDescription className="mt-0.5 text-xs">
            内置 7 种教学法模式并联动 RAG 检索偏置；可一键复制改写为你的专属预设（仅存本机学习设置，不含任何 API Key）。
          </DialogDescription>
        </div>

        <div className="mt-4 space-y-5">
          {/* Custom Presets Section */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-semibold text-foreground">
                  我的自定义预设 ({customPresets.length})
                </h3>
              </div>
              <Button
                type="button"
                size="xs"
                variant="soft"
                data-testid="ai-prompt-new-custom-btn"
                onClick={() => {
                  setError(null);
                  setEditing(createBlankPresetDraft());
                }}
                className="h-6 px-2 text-[11px]"
              >
                <Plus className="h-3 w-3" />
                新建自定义预设
              </Button>
            </div>

            {/* Inline Editor */}
            {editing && (
              <form
                ref={editorFormRef}
                data-testid="ai-prompt-editor-form"
                onSubmit={(e) => void handleSave(e)}
                className="rounded-xl border border-primary/40 bg-primary-soft/15 p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-primary">
                    {editing.isNew ? '新建 / 复制自定义预设' : `编辑预设：${editing.label}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditing(null)}
                    aria-label="关闭预设编辑器"
                    className="rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div className="space-y-1 sm:col-span-1">
                    <label
                      htmlFor="ai-preset-label"
                      className="block text-[11px] font-medium text-foreground"
                    >
                      预设名称 *
                    </label>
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
                      placeholder="例如：英文简答题润色"
                      className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="ai-preset-short"
                      className="block text-[11px] font-medium text-foreground"
                    >
                      短标签（最多 12 字）
                    </label>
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
                      placeholder="例如：润色"
                      className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="ai-preset-bias"
                      className="block text-[11px] font-medium text-foreground"
                    >
                      RAG 检索偏置
                    </label>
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
                      className="h-8 w-full rounded-md border border-border bg-surface px-2 text-xs text-foreground focus:border-primary focus:outline-none"
                    >
                      {RAG_BIAS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}（{opt.value}）
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="ai-preset-desc"
                    className="block text-[11px] font-medium text-foreground"
                  >
                    一句话简介
                  </label>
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
                    placeholder="说明这个模式适合什么学习场景..."
                    className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label htmlFor="ai-preset-sys" className="font-medium text-foreground">
                      系统教学指令 (systemInstruction) *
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
                    placeholder="描述你希望 AI 助教采用的教学风格、回答结构与严谨性要求..."
                    className="w-full resize-y rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs leading-relaxed text-foreground focus:border-primary focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                    <label htmlFor="ai-preset-user" className="font-medium text-foreground">
                      可选默认提问模板（支持 <code className="font-mono">{'{{selection}}'}</code> /{' '}
                      <code className="font-mono">{'{{concept}}'}</code>）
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
                    placeholder="例如：请按得分点拆解 {{concept}}，并解释划选段落：{{selection}}"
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
                    取消
                  </Button>
                  <Button
                    type="submit"
                    size="xs"
                    data-testid="ai-prompt-save-btn"
                    disabled={saving}
                  >
                    <Check className="h-3.5 w-3.5" />
                    保存预设
                  </Button>
                </div>
              </form>
            )}

            {customPresets.length === 0 && !editing ? (
              <div className="rounded-xl border border-dashed border-border bg-surface-subtle/35 px-4 py-4 text-center text-xs text-muted-foreground">
                暂无自定义预设。点击上方「新建自定义预设」，或从下方任意内置模式一键「复制为自定义预设」。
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
                          ? 'border-primary bg-primary-soft/20'
                          : 'border-border bg-surface',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-xs font-semibold text-foreground">
                              {preset.label}
                            </span>
                            <Badge variant="primary">{RAG_BIAS_LABEL[preset.ragBias]}</Badge>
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
                            title="编辑预设"
                            aria-label="编辑预设"
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(preset)}
                            title="删除预设"
                            aria-label="删除预设"
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-sem-core-soft/60 hover:text-sem-core cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <details className="text-[11px]">
                        <summary className="cursor-pointer text-muted-foreground hover:text-foreground select-none">
                          查看系统指令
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
                          {isActive ? '当前已选用' : '切换为此预设'}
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
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              <h3 className="text-xs font-semibold text-foreground">
                内置教学模式（{BUILT_IN_PROMPT_MODES.length} 种）
              </h3>
            </div>

            <div className="space-y-2">
              {BUILT_IN_PROMPT_MODES.map((mode) => {
                const isActive = activeModeId === mode.id;
                return (
                  <div
                    key={mode.id}
                    data-testid={`ai-builtin-mode-${mode.id}`}
                    className={cn(
                      'rounded-xl border p-3 space-y-2',
                      isActive
                        ? 'border-primary/50 bg-primary-soft/15'
                        : 'border-border bg-surface-subtle/30',
                    )}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-foreground">
                            {mode.label}
                          </span>
                          <Badge variant="default">{mode.shortLabel}</Badge>
                          <Badge variant="primary">
                            RAG: {RAG_BIAS_LABEL[mode.ragBias]}
                          </Badge>
                          {isActive && <Badge variant="ok">当前模式</Badge>}
                        </div>
                        <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                          {mode.description}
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
                          <Copy className="h-3 w-3" />
                          复制为自定义预设
                        </Button>
                        {!isActive && (
                          <Button
                            type="button"
                            size="xs"
                            variant="soft"
                            onClick={() => {
                              onSelectMode(mode.id);
                              onOpenChange(false);
                            }}
                            className="h-6 px-2 text-[11px]"
                          >
                            选用
                          </Button>
                        )}
                      </div>
                    </div>

                    <details className="rounded-lg border border-border/70 bg-surface px-2.5 py-1.5 text-[11px]">
                      <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground select-none">
                        展开系统指令预览
                      </summary>
                      <div className="mt-1.5 space-y-1.5 border-t border-border/60 pt-1.5 text-[11px] leading-relaxed text-foreground/85">
                        <p className="whitespace-pre-wrap">{mode.systemInstruction}</p>
                        {mode.starterPrompt && (
                          <p className="text-muted-foreground">
                            <span className="font-medium text-foreground">默认引导词：</span>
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

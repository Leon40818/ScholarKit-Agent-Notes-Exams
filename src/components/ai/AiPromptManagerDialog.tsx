import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Brain,
  Check,
  Code2,
  Copy,
  Edit3,
  FileText,
  Globe,
  HelpCircle,
  Image as ImageIcon,
  Lightbulb,
  ListChecks,
  Lock,
  Plus,
  RotateCcw,
  Scale,
  Search,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Trash2,
  Wand2,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  ALL_BUILT_IN_AGENTS,
  BUILT_IN_PROMPT_MODES,
  DEFAULT_PROMPT_MODE_ID,
  type AiPromptMode,
  type AiPromptRagBias,
} from '@/engine/ai-prompts';
import {
  BUILT_IN_SLASH_MACRO_DEFS,
  validateMacroTrigger,
  type AiCustomMacroRecord,
} from '@/engine/ai-macros';
import {
  SELECTION_ACTION_ICON_IDS,
  type SelectionActionIconId,
  type SelectionActionRecord,
} from '@/engine/selection-actions';
import {
  READ_ONLY_VISUAL_STANDARDS_SPEC,
  loadVisualStyleHint,
  saveVisualStyleHint,
} from '@/engine/ai-visual-standards';
import { useStudy, type PromptManagerTab } from '@/engine/study-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { UnifiedSelect } from '@/components/ui/unified-select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { LinearSwitch } from '@/components/ui/filter-checkbox';
import { PageInfoButton } from '@/components/ui/page-info-button';
import { UnderlineTabs } from '@/components/ui/underline-tabs';
import { getAiPromptManagerTabGuides } from '@/lib/tab-info-guides';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const RAG_BIAS_OPTIONS: Array<{
  value: AiPromptRagBias;
  labelZh: string;
  labelEn: string;
}> = [
  { value: 'balanced', labelZh: '均衡检索', labelEn: 'Balanced' },
  { value: 'prereqs', labelZh: '先修与直觉优先', labelEn: 'Prerequisites & Intuition' },
  { value: 'comparisons', labelZh: '对比矩阵与易错优先', labelEn: 'Comparisons & Pitfalls' },
  { value: 'examples', labelZh: '例题与推导优先', labelEn: 'Examples & Derivation' },
  { value: 'concise', labelZh: '考前极简要点优先', labelEn: 'Concise Cram Checklist' },
  { value: 'wrong_drill', labelZh: '错题变式补题优先', labelEn: 'Wrong-Item Drill' },
];

const SELECTION_ICON_COMPONENTS: Record<SelectionActionIconId, LucideIcon> = {
  'book-open': BookOpen,
  scale: Scale,
  'help-circle': HelpCircle,
  sparkles: Sparkles,
  brain: Brain,
  'wand-2': Wand2,
  search: Search,
  image: ImageIcon,
  'code-2': Code2,
  'file-text': FileText,
  'list-checks': ListChecks,
  lightbulb: Lightbulb,
};

const inputCls =
  'h-8 w-full rounded-md border border-border bg-surface px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none';
const textareaCls =
  'w-full rounded-md border border-border bg-surface px-2.5 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none resize-y';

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

interface MacroDraft {
  id: string;
  trigger: string;
  label: string;
  description: string;
  template: string;
  linkedModeId: string;
  enableSearch: boolean;
  enableDraw: boolean;
  executionMode: 'prefill' | 'auto_send';
  order: number;
  createdAt?: number;
  isNew: boolean;
}

interface SelectionActionDraft {
  id: string;
  label: string;
  labelEn: string;
  icon: SelectionActionIconId;
  promptTemplate: string;
  linkedModeId: string;
  enableSearch: boolean;
  enableDraw: boolean;
  behavior: 'prefill' | 'auto_send';
  enabled: boolean;
  order: number;
  isDefault?: boolean;
  isNew: boolean;
}

function createBlankPresetDraft(): PresetDraft {
  return {
    id: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    label: '',
    shortLabel: '',
    description: '',
    ragBias: 'balanced',
    systemInstruction: '',
    starterPrompt: '',
    isNew: true,
  };
}

function createBlankMacroDraft(order: number): MacroDraft {
  return {
    id: `mac-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    trigger: '',
    label: '',
    description: '',
    template: '',
    linkedModeId: '',
    enableSearch: false,
    enableDraw: false,
    executionMode: 'prefill',
    order,
    isNew: true,
  };
}

function createBlankSelectionDraft(order: number): SelectionActionDraft {
  return {
    id: `sel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    label: '',
    labelEn: '',
    icon: 'sparkles',
    promptTemplate: '请结合课程语境，分析这段内容：\n\n「{{selection}}」',
    linkedModeId: '',
    enableSearch: false,
    enableDraw: false,
    behavior: 'prefill',
    enabled: true,
    order,
    isNew: true,
  };
}

export interface AiPromptManagerDialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  customPresets?: readonly AiPromptMode[];
  activeModeId?: string;
  onSelectMode?: (modeId: string) => void;
  onSavePreset?: (preset: AiPromptMode) => Promise<AiPromptMode>;
  onDeletePreset?: (presetId: string) => Promise<void>;
  onShowToast?: (msg: string) => void;
}

/**
 * Unified Root-Hosted 3-Tab Customization Workbench (P0-10):
 * - Tab 1 (`agents`): Built-in & Custom Expert Agents + Read-Only Publication Visual Standards
 * - Tab 2 (`macros`): 5 Built-In Slash Macros + User Custom `/` Macros CRUD
 * - Tab 3 (`selection`): Customizable SelectionAskBar Actions CRUD, Ordering & Reset
 *
 * Mounted at root `App.tsx` so opening via SelectionAskBar gear icon works even when AI drawer is closed.
 */
export function AiPromptManagerDialog(props: AiPromptManagerDialogProps = {}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const study = useStudy();

  const open = props.open !== undefined ? props.open : study.promptManagerOpen;
  const onOpenChange =
    props.onOpenChange ??
    ((next: boolean) => {
      if (next) study.openPromptManager('agents');
      else study.closePromptManager();
    });
  const customPresets = props.customPresets ?? study.aiCustomPresets;
  const activeModeId = props.activeModeId ?? DEFAULT_PROMPT_MODE_ID;
  const onSelectMode = props.onSelectMode;
  const onSavePreset = props.onSavePreset ?? study.saveAiCustomPreset;
  const onDeletePreset = props.onDeletePreset ?? study.deleteAiCustomPreset;
  const onShowToast = props.onShowToast ?? study.showToast;

  const [activeTab, setActiveTab] = useState<PromptManagerTab>(study.promptManagerInitialTab);
  const [visualStyleHint, setVisualStyleHint] = useState<string>(() => loadVisualStyleHint());
  const [showVisualRules, setShowVisualRules] = useState(false);

  // Tab 1 state
  const [editingPreset, setEditingPreset] = useState<PresetDraft | null>(null);
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetError, setPresetError] = useState<string | null>(null);

  // Tab 2 state
  const [editingMacro, setEditingMacro] = useState<MacroDraft | null>(null);
  const [savingMacro, setSavingMacro] = useState(false);
  const [macroError, setMacroError] = useState<string | null>(null);

  // Tab 3 state
  const [editingSel, setEditingSel] = useState<SelectionActionDraft | null>(null);
  const [savingSel, setSavingSel] = useState(false);
  const [selError, setSelError] = useState<string | null>(null);

  const editorRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (open) {
      setActiveTab(study.promptManagerInitialTab);
      setVisualStyleHint(loadVisualStyleHint());
    } else {
      setEditingPreset(null);
      setEditingMacro(null);
      setEditingSel(null);
      setPresetError(null);
      setMacroError(null);
      setSelError(null);
    }
  }, [open, study.promptManagerInitialTab]);

  useEffect(() => {
    if ((editingPreset || editingMacro || editingSel) && editorRef.current) {
      editorRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [editingPreset?.id, editingMacro?.id, editingSel?.id]);

  const allRoleOptions = [...ALL_BUILT_IN_AGENTS, ...customPresets];

  // ── Tab 1 handlers ──
  const handleSavePresetForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPreset) return;
    const label = editingPreset.label.trim();
    const systemInstruction = editingPreset.systemInstruction.trim();
    if (!label) {
      setPresetError(isEn ? 'Please enter a preset name.' : '请填写角色名称');
      return;
    }
    if (!systemInstruction) {
      setPresetError(isEn ? 'Please enter a system instruction.' : '请填写系统教学指令');
      return;
    }
    setSavingPreset(true);
    setPresetError(null);
    try {
      const saved = await onSavePreset({
        id: editingPreset.id,
        label: label.slice(0, 40),
        shortLabel: (editingPreset.shortLabel.trim() || label.slice(0, 6)).slice(0, 12),
        description: editingPreset.description.trim().slice(0, 160),
        ragBias: editingPreset.ragBias,
        systemInstruction: systemInstruction.slice(0, 1200),
        starterPrompt: editingPreset.starterPrompt.trim()
          ? editingPreset.starterPrompt.trim().slice(0, 400)
          : undefined,
        isBuiltIn: false,
      });
      onSelectMode?.(saved.id);
      setEditingPreset(null);
      onShowToast?.(
        isEn ? `Saved custom role "${saved.label}"` : `已保存自定义角色「${saved.label}」`,
      );
    } catch (err) {
      setPresetError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingPreset(false);
    }
  };

  // ── Tab 2 handlers ──
  const handleSaveMacroForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMacro) return;
    const check = validateMacroTrigger(
      editingMacro.trigger,
      study.customMacros,
      editingMacro.isNew ? undefined : editingMacro.id,
    );
    if (!check.ok) {
      setMacroError(check.error);
      return;
    }
    const label = editingMacro.label.trim();
    const template = editingMacro.template.trim();
    if (!label) {
      setMacroError(isEn ? 'Please enter a display label.' : '请填写宏显示名称');
      return;
    }
    if (!template) {
      setMacroError(isEn ? 'Please enter a prompt template.' : '请填写宏提示词模板');
      return;
    }
    setSavingMacro(true);
    setMacroError(null);
    try {
      const now = Date.now();
      const record: AiCustomMacroRecord = {
        id: editingMacro.id,
        trigger: check.normalized,
        label: label.slice(0, 32),
        description: editingMacro.description.trim().slice(0, 120),
        template: template.slice(0, 1200),
        ...(editingMacro.linkedModeId ? { linkedModeId: editingMacro.linkedModeId } : {}),
        ...(editingMacro.enableSearch ? { enableSearch: true } : {}),
        ...(editingMacro.enableDraw ? { enableDraw: true } : {}),
        executionMode: editingMacro.executionMode,
        order: editingMacro.order,
        createdAt: editingMacro.createdAt ?? now,
        updatedAt: now,
      };
      const saved = await study.saveCustomMacro(record);
      setEditingMacro(null);
      onShowToast?.(
        isEn ? `Saved custom macro /${saved.trigger}` : `已保存自定义宏 /${saved.trigger}`,
      );
    } catch (err) {
      setMacroError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingMacro(false);
    }
  };

  // ── Tab 3 handlers ──
  const handleSaveSelForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSel) return;
    const label = editingSel.label.trim();
    const promptTemplate = editingSel.promptTemplate.trim();
    if (!label) {
      setSelError(isEn ? 'Please enter a button label.' : '请填写按钮名称');
      return;
    }
    if (!promptTemplate) {
      setSelError(isEn ? 'Please enter a prompt template.' : '请填写划词提示词模板');
      return;
    }
    setSavingSel(true);
    setSelError(null);
    try {
      const record: SelectionActionRecord = {
        id: editingSel.id,
        label: label.slice(0, 20),
        ...(editingSel.labelEn.trim() ? { labelEn: editingSel.labelEn.trim().slice(0, 24) } : {}),
        icon: editingSel.icon,
        promptTemplate: promptTemplate.slice(0, 800),
        ...(editingSel.linkedModeId ? { linkedModeId: editingSel.linkedModeId } : {}),
        ...(editingSel.enableSearch ? { enableSearch: true } : {}),
        ...(editingSel.enableDraw ? { enableDraw: true } : {}),
        behavior: editingSel.behavior,
        enabled: editingSel.enabled,
        order: editingSel.order,
        ...(editingSel.isDefault ? { isDefault: true } : {}),
      };
      const saved = await study.saveSelectionAction(record);
      setEditingSel(null);
      onShowToast?.(
        isEn ? `Saved selection action "${saved.label}"` : `已保存划词按钮「${saved.label}」`,
      );
    } catch (err) {
      setSelError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingSel(false);
    }
  };

  const handleMoveSelectionAction = async (idx: number, delta: -1 | 1) => {
    const sorted = [...study.selectionActions].sort((a, b) => a.order - b.order);
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= sorted.length) return;
    const reordered = [...sorted];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);
    for (let i = 0; i < reordered.length; i++) {
      if (reordered[i].order !== i) {
        await study.saveSelectionAction({ ...reordered[i], order: i });
      }
    }
  };

  const promptManagerTabGuides = useMemo(
    () => getAiPromptManagerTabGuides(locale),
    [locale],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="wide"
        data-testid="ai-prompt-manager-dialog"
        className="flex max-h-[88dvh] flex-col overflow-hidden p-0"
      >
        {/* Header + 3 Tabs (C9 .sk-modal-header) */}
        <div className="sk-modal-header bg-surface-subtle/60 pb-0 space-y-2.5">
          <div>
            <div className="flex items-center gap-1.5">
              <DialogTitle className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <SlidersHorizontal className="h-4 w-4 text-primary" strokeWidth={1.75} />
                <span>
                  {isEn
                    ? 'AI Customization Workbench (Roles · Slash Macros · Selection Bar)'
                    : 'AI 自定义工作台（角色与规范 · / 快捷宏 · 划词工具栏）'}
                </span>
              </DialogTitle>
              <PageInfoButton
                data-testid="ai-prompt-manager-info-btn"
                title={isEn ? 'AI Customization Workbench' : 'AI 自定义工作台'}
                tabGuides={promptManagerTabGuides}
                activeTabKey={activeTab}
              />
            </div>
            <DialogDescription className="mt-0.5 text-xs text-muted-foreground">
              {isEn
                ? 'Synced across local browser storage & mounted file backups; contains zero API keys.'
                : '配置自动随学习进度备份与本地隐私文件同步，不含任何 API 密钥。'}
            </DialogDescription>
          </div>

          <UnderlineTabs<PromptManagerTab>
            items={[
              {
                id: 'agents',
                label: isEn ? 'Roles & Visual Spec' : '专家角色与规范',
                icon: <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />,
                'data-testid': 'prompt-manager-tab-agents',
              },
              {
                id: 'macros',
                label: isEn ? 'Slash Macros (/)' : '/ 快捷宏',
                icon: <Terminal className="h-3.5 w-3.5" strokeWidth={1.75} />,
                'data-testid': 'prompt-manager-tab-macros',
              },
              {
                id: 'selection',
                label: isEn ? 'Selection Toolbar' : '划词工具栏',
                icon: <Wand2 className="h-3.5 w-3.5" strokeWidth={1.75} />,
                'data-testid': 'prompt-manager-tab-selection',
              },
            ]}
            value={activeTab}
            onChange={setActiveTab}
            ariaLabel={isEn ? 'AI Customization Workbench tabs' : 'AI 自定义工作台页签'}
            size="md"
            hideBottomBorder
          />
        </div>

        {/* Scrollable Tab Body (C9 .sk-modal-body) */}
        <div className="sk-modal-body flex-1 overflow-y-auto sk-scroll-pane space-y-5 sk-safe-bottom [--sk-pb:1.25rem]">
          {/* ─── TAB 1: AGENTS & READ-ONLY VISUAL STANDARDS ─── */}
          {activeTab === 'agents' && (
            <div className="space-y-4">
              {/* Read-Only Protected Publication Visual Standards Card */}
              <div
                data-testid="visual-standards-readonly-card"
                className="rounded-xl border border-border bg-surface-subtle/50 p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <Lock className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                    <span>
                      {isEn
                        ? READ_ONLY_VISUAL_STANDARDS_SPEC.titleEn
                        : READ_ONLY_VISUAL_STANDARDS_SPEC.titleZh}
                    </span>
                    <Badge variant="neutral" className="text-[10px]">
                      {isEn ? 'Read-Only' : '只读受保护'}
                    </Badge>
                  </div>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => setShowVisualRules((v) => !v)}
                  >
                    {showVisualRules
                      ? isEn
                        ? 'Hide Spec'
                        : '收起规范'
                      : isEn
                        ? 'View Rules'
                        : '查看规范细则'}
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {isEn
                    ? READ_ONLY_VISUAL_STANDARDS_SPEC.summaryEn
                    : READ_ONLY_VISUAL_STANDARDS_SPEC.summaryZh}
                </p>
                {showVisualRules && (
                  <pre className="whitespace-pre-wrap rounded-lg border border-border bg-surface p-2.5 font-sans text-[11px] leading-relaxed text-foreground/90">
                    {isEn
                      ? READ_ONLY_VISUAL_STANDARDS_SPEC.rulesMarkdownEn
                      : READ_ONLY_VISUAL_STANDARDS_SPEC.rulesMarkdownZh}
                  </pre>
                )}
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    data-testid="visual-style-hint-input"
                    value={visualStyleHint}
                    onChange={(e) => setVisualStyleHint(e.target.value)}
                    onBlur={() => {
                      const saved = saveVisualStyleHint(visualStyleHint);
                      setVisualStyleHint(saved);
                    }}
                    placeholder={
                      isEn
                        ? 'Optional supplementary visual style hint (e.g. "Prefer crisp blueprint annotations")...'
                        : '可选附加绘图风格偏好（如「偏爱清爽工程蓝图风格」，不破坏核心协议）…'
                    }
                    className={inputCls}
                  />
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      const saved = saveVisualStyleHint(visualStyleHint);
                      setVisualStyleHint(saved);
                      onShowToast?.(isEn ? 'Saved visual style preference' : '已保存附加绘图风格偏好');
                    }}
                  >
                    <Check className="h-3 w-3" strokeWidth={1.75} />
                    {isEn ? 'Save' : '保存'}
                  </Button>
                </div>
              </div>

              {/* Custom Role Presets */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-foreground">
                    {isEn
                      ? `Custom Roles (${customPresets.length})`
                      : `自定义角色预设（${customPresets.length}）`}
                  </h3>
                  <Button
                    type="button"
                    size="xs"
                    variant={editingPreset ? 'outline' : 'default'}
                    data-testid="add-custom-preset-btn"
                    onClick={() => {
                      setPresetError(null);
                      setEditingPreset(createBlankPresetDraft());
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {isEn ? 'New Custom Role' : '新建角色预设'}
                  </Button>
                </div>

                {customPresets.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                    {isEn
                      ? 'No custom roles yet. Click "New Custom Role" or clone a built-in role below.'
                      : '暂无自定义角色预设。可点击右上角新建，或从下方复制内置角色微调。'}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {customPresets.map((preset) => (
                      <div
                        key={preset.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                            <span className="truncate">{preset.label}</span>
                            {activeModeId === preset.id && (
                              <Badge variant="default" className="text-[10px]">
                                {isEn ? 'Active' : '当前使用'}
                              </Badge>
                            )}
                          </div>
                          {preset.description && (
                            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                              {preset.description}
                            </p>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() =>
                              setEditingPreset({
                                id: preset.id,
                                label: preset.label,
                                shortLabel: preset.shortLabel,
                                description: preset.description,
                                ragBias: preset.ragBias,
                                systemInstruction: preset.systemInstruction,
                                starterPrompt: preset.starterPrompt ?? '',
                                isNew: false,
                              })
                            }
                          >
                            <Edit3 className="h-3 w-3" strokeWidth={1.75} />
                            {isEn ? 'Edit' : '编辑'}
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            onClick={() => void onDeletePreset(preset.id)}
                          >
                            <Trash2 className="h-3 w-3 text-sem-core" strokeWidth={1.75} />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Preset Editor Form */}
                {editingPreset && (
                  <form
                    ref={editorRef}
                    onSubmit={(e) => void handleSavePresetForm(e)}
                    className="rounded-xl border border-primary/40 bg-surface-subtle/50 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between text-xs font-semibold text-foreground">
                      <span>
                        {editingPreset.isNew
                          ? isEn
                            ? 'Create Custom Role'
                            : '新建自定义角色'
                          : isEn
                            ? 'Edit Custom Role'
                            : '编辑自定义角色'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditingPreset(null)}
                        className="text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={editingPreset.label}
                        onChange={(e) =>
                          setEditingPreset((p) => (p ? { ...p, label: e.target.value } : p))
                        }
                        placeholder={isEn ? 'Role name' : '角色名称（如：论文精读助教）'}
                        className={inputCls}
                      />
                      <UnifiedSelect<AiPromptRagBias>
                        size="md"
                        ariaLabel={isEn ? 'Knowledge retrieval bias' : '知识检索倾向'}
                        value={editingPreset.ragBias}
                        onChange={(next) =>
                          setEditingPreset((p) => (p ? { ...p, ragBias: next } : p))
                        }
                        className="w-full"
                        wrapOptionLabels
                        options={RAG_BIAS_OPTIONS.map((opt) => ({
                          value: opt.value,
                          label: isEn ? opt.labelEn : opt.labelZh,
                        }))}
                      />
                    </div>
                    <textarea
                      rows={3}
                      value={editingPreset.systemInstruction}
                      onChange={(e) =>
                        setEditingPreset((p) =>
                          p ? { ...p, systemInstruction: e.target.value } : p,
                        )
                      }
                      placeholder={isEn ? 'System instruction...' : '系统教学指令…'}
                      className={textareaCls}
                    />
                    <input
                      type="text"
                      value={editingPreset.starterPrompt}
                      onChange={(e) =>
                        setEditingPreset((p) =>
                          p ? { ...p, starterPrompt: e.target.value } : p,
                        )
                      }
                      placeholder={
                        isEn
                          ? 'Optional starter prompt ({{selection}}, {{concept}})'
                          : '可选开场模板（支持 {{selection}} / {{concept}}）'
                      }
                      className={inputCls}
                    />
                    {presetError && <p className="text-[11px] text-sem-core">{presetError}</p>}
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => setEditingPreset(null)}
                      >
                        {isEn ? 'Cancel' : '取消'}
                      </Button>
                      <Button type="submit" size="xs" variant="default" disabled={savingPreset}>
                        {isEn ? 'Save Role' : '保存角色'}
                      </Button>
                    </div>
                  </form>
                )}
              </div>

              {/* Built-in Roles Quick Clone */}
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-muted-foreground">
                  {isEn ? 'Built-In Roles (Clone to Customize)' : '内置专家角色（可复制后微调）'}
                </h3>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {BUILT_IN_PROMPT_MODES.map((mode) => (
                    <div
                      key={mode.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border/80 bg-surface px-2.5 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-foreground">
                          {mode.label}
                        </div>
                        <div className="truncate text-[10.5px] text-muted-foreground">
                          {mode.description}
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => {
                          setPresetError(null);
                          setEditingPreset({
                            id: `custom-${mode.id}-${Date.now().toString(36)}`,
                            label: `${mode.label}（自定义）`.slice(0, 40),
                            shortLabel: mode.shortLabel,
                            description: mode.description,
                            ragBias: mode.ragBias,
                            systemInstruction: mode.systemInstruction,
                            starterPrompt: mode.starterPrompt ?? '',
                            isNew: true,
                          });
                        }}
                      >
                        <Copy className="h-3 w-3" strokeWidth={1.75} />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ─── TAB 2: SLASH MACROS (5 BUILT-IN + USER CUSTOM) ─── */}
          {activeTab === 'macros' && (
            <div className="space-y-4">
              {/* 5 Built-in Core Slash Macros (Read-Only Reference) */}
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-muted-foreground">
                  {isEn ? '5 Built-In Core Commands (Reserved)' : '5 个核心内置命令（系统保留不可覆盖）'}
                </h3>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {BUILT_IN_SLASH_MACRO_DEFS.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-lg border border-border/80 bg-surface-subtle/40 px-2.5 py-2 text-[11px]"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-mono font-semibold text-primary">{m.slash}</span>
                        <span className="text-[10px] text-muted-foreground">
                          {m.offlineExecutable
                            ? isEn
                              ? 'Offline OK'
                              : '离线可用'
                            : isEn
                              ? 'Turn Modifier'
                              : '单轮修饰'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-muted-foreground">
                        {isEn ? m.descriptionEn : m.descriptionZh}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* User Custom Macros */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-foreground">
                    {isEn
                      ? `My Custom / Macros (${study.customMacros.length})`
                      : `我的自定义 / 宏（${study.customMacros.length}）`}
                  </h3>
                  <Button
                    type="button"
                    size="xs"
                    variant={editingMacro ? 'outline' : 'default'}
                    data-testid="add-custom-macro-btn"
                    onClick={() => {
                      setMacroError(null);
                      setEditingMacro(createBlankMacroDraft(study.customMacros.length));
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {isEn ? 'New / Macro' : '新建 / 快捷宏'}
                  </Button>
                </div>

                {study.customMacros.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                    {isEn
                      ? 'Create personal shortcuts like /anki, /proof, or /code that expand templates and optionally toggle /search or /draw.'
                      : '可创建个人专属宏（如 /proof、/anki、/compare），自动展开模板并联动专家角色、联网或绘图。'}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {study.customMacros.map((macro) => (
                      <div
                        key={macro.id}
                        data-testid={`custom-macro-row-${macro.trigger}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="font-mono font-semibold text-primary">
                              /{macro.trigger}
                            </span>
                            <span className="font-medium text-foreground">{macro.label}</span>
                            {macro.enableSearch && (
                              <Badge variant="neutral" className="text-[9.5px]">
                                /search
                              </Badge>
                            )}
                            {macro.enableDraw && (
                              <Badge variant="neutral" className="text-[9.5px]">
                                /draw
                              </Badge>
                            )}
                            <Badge variant="neutral" className="text-[9.5px]">
                              {macro.executionMode === 'auto_send'
                                ? isEn
                                  ? 'Auto-send'
                                  : '直接发送'
                                : isEn
                                  ? 'Prefill'
                                  : '预填确认'}
                            </Badge>
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                            {macro.description || macro.template}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() => {
                              setMacroError(null);
                              setEditingMacro({
                                id: macro.id,
                                trigger: macro.trigger,
                                label: macro.label,
                                description: macro.description,
                                template: macro.template,
                                linkedModeId: macro.linkedModeId ?? '',
                                enableSearch: Boolean(macro.enableSearch),
                                enableDraw: Boolean(macro.enableDraw),
                                executionMode: macro.executionMode,
                                order: macro.order,
                                createdAt: macro.createdAt,
                                isNew: false,
                              });
                            }}
                          >
                            <Edit3 className="h-3 w-3" strokeWidth={1.75} />
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            onClick={() => void study.deleteCustomMacro(macro.id)}
                          >
                            <Trash2 className="h-3 w-3 text-sem-core" strokeWidth={1.75} />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {editingMacro && (
                  <form
                    ref={editorRef}
                    data-testid="custom-macro-editor-form"
                    onSubmit={(e) => void handleSaveMacroForm(e)}
                    className="rounded-xl border border-primary/40 bg-surface-subtle/50 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between text-xs font-semibold text-foreground">
                      <span>
                        {editingMacro.isNew
                          ? isEn
                            ? 'Create Custom / Macro'
                            : '新建自定义 / 宏'
                          : isEn
                            ? 'Edit Custom / Macro'
                            : '编辑自定义 / 宏'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditingMacro(null)}
                        className="text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        data-testid="custom-macro-trigger-input"
                        value={editingMacro.trigger}
                        onChange={(e) =>
                          setEditingMacro((m) => (m ? { ...m, trigger: e.target.value } : m))
                        }
                        placeholder={isEn ? 'Trigger (e.g. proof)' : '触发词（不含 /，如 proof）'}
                        className={cn(inputCls, 'font-mono')}
                      />
                      <input
                        type="text"
                        data-testid="custom-macro-label-input"
                        value={editingMacro.label}
                        onChange={(e) =>
                          setEditingMacro((m) => (m ? { ...m, label: e.target.value } : m))
                        }
                        placeholder={isEn ? 'Display label' : '显示名称（如：严格证明）'}
                        className={inputCls}
                      />
                    </div>
                    <input
                      type="text"
                      value={editingMacro.description}
                      onChange={(e) =>
                        setEditingMacro((m) => (m ? { ...m, description: e.target.value } : m))
                      }
                      placeholder={isEn ? 'Short description (optional)' : '简短说明（可选）'}
                      className={inputCls}
                    />
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1 text-[10.5px] text-muted-foreground">
                        <span>{isEn ? 'Insert variable:' : '插入占位符：'}</span>
                        {(['{{input}}', '{{selection}}', '{{concept}}', '{{module}}'] as const).map(
                          (tok) => (
                            <button
                              key={tok}
                              type="button"
                              onClick={() =>
                                setEditingMacro((m) =>
                                  m ? { ...m, template: `${m.template}${tok}` } : m,
                                )
                              }
                              className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] hover:border-primary cursor-pointer"
                            >
                              {tok}
                            </button>
                          ),
                        )}
                      </div>
                      <textarea
                        rows={3}
                        data-testid="custom-macro-template-input"
                        value={editingMacro.template}
                        onChange={(e) =>
                          setEditingMacro((m) => (m ? { ...m, template: e.target.value } : m))
                        }
                        placeholder={
                          isEn
                            ? 'Prompt template using {{input}}, {{selection}}, {{concept}}, {{module}}...'
                            : '输入提示词模板（如：请用严格数学证明拆解 {{input}}）…'
                        }
                        className={textareaCls}
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <UnifiedSelect<string>
                        size="md"
                        ariaLabel={isEn ? 'Linked expert role' : '关联专家角色'}
                        value={editingMacro.linkedModeId}
                        onChange={(next) =>
                          setEditingMacro((m) => (m ? { ...m, linkedModeId: next } : m))
                        }
                        className="w-full"
                        options={[
                          { value: '', label: isEn ? 'Keep active role' : '保持当前专家角色' },
                          ...allRoleOptions.map((r) => ({ value: r.id, label: r.label })),
                        ]}
                      />
                      <UnifiedSelect<'prefill' | 'auto_send'>
                        size="md"
                        ariaLabel={isEn ? 'Execution mode' : '执行方式'}
                        value={editingMacro.executionMode}
                        onChange={(next) =>
                          setEditingMacro((m) => (m ? { ...m, executionMode: next } : m))
                        }
                        className="w-full"
                        wrapOptionLabels
                        options={[
                          {
                            value: 'prefill',
                            label: isEn ? 'Prefill composer (confirm before send)' : '预填输入框（确认后发送）',
                          },
                          {
                            value: 'auto_send',
                            label: isEn
                              ? 'Auto-send immediately'
                              : '直接发送（{{input}} 为空时自动降级预填）',
                          },
                        ]}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-xs">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <LinearSwitch
                          size="sm"
                          checked={editingMacro.enableSearch}
                          onCheckedChange={(v) =>
                            setEditingMacro((m) => (m ? { ...m, enableSearch: v } : m))
                          }
                          aria-label="Enable search"
                        />
                        <Globe className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                        <span>{isEn ? 'Enable /search' : '联动联网搜索'}</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <LinearSwitch
                          size="sm"
                          checked={editingMacro.enableDraw}
                          onCheckedChange={(v) =>
                            setEditingMacro((m) => (m ? { ...m, enableDraw: v } : m))
                          }
                          aria-label="Enable draw"
                        />
                        <ImageIcon className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                        <span>{isEn ? 'Enable /draw' : '联动绘图指令'}</span>
                      </label>
                    </div>
                    {macroError && <p className="text-[11px] text-sem-core">{macroError}</p>}
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => setEditingMacro(null)}
                      >
                        {isEn ? 'Cancel' : '取消'}
                      </Button>
                      <Button
                        type="submit"
                        size="xs"
                        variant="default"
                        data-testid="custom-macro-save-btn"
                        disabled={savingMacro}
                      >
                        {isEn ? 'Save Macro' : '保存宏'}
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}

          {/* ─── TAB 3: SELECTION TOOLBAR CUSTOMIZATION ─── */}
          {activeTab === 'selection' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  {isEn
                    ? 'Customize floating AI actions on highlighted text (first 4 appear inline, extras fold into "More").'
                    : '自定义划词浮条上的 AI 快捷按钮（前 4 项平铺显示，超出自动折叠进「更多」菜单）。'}
                </p>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    data-testid="selection-actions-reset-btn"
                    onClick={() =>
                      void study.resetSelectionActions().then(() =>
                        onShowToast?.(isEn ? 'Reset selection actions to defaults' : '已恢复默认 3 项划词按钮'),
                      )
                    }
                  >
                    <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                    {isEn ? 'Reset Defaults' : '恢复默认'}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant={editingSel ? 'outline' : 'default'}
                    data-testid="add-selection-action-btn"
                    onClick={() => {
                      setSelError(null);
                      setEditingSel(createBlankSelectionDraft(study.selectionActions.length));
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {isEn ? 'New Action' : '新增划词按钮'}
                  </Button>
                </div>
              </div>

              <div className="space-y-1.5">
                {[...study.selectionActions]
                  .sort((a, b) => a.order - b.order)
                  .map((act, idx, arr) => {
                    const IconComp = SELECTION_ICON_COMPONENTS[act.icon] ?? Sparkles;
                    return (
                      <div
                        key={act.id}
                        data-testid={`selection-action-row-${act.id}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <LinearSwitch
                            size="sm"
                            checked={act.enabled}
                            onCheckedChange={(v) =>
                              void study.saveSelectionAction({ ...act, enabled: v })
                            }
                            aria-label={`Toggle ${act.label}`}
                          />
                          <IconComp className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-foreground">
                              <span>{isEn && act.labelEn ? act.labelEn : act.label}</span>
                              {act.isDefault && (
                                <Badge variant="neutral" className="text-[9.5px]">
                                  {isEn ? 'Default' : '默认'}
                                </Badge>
                              )}
                              {act.behavior === 'auto_send' && (
                                <Badge variant="core" className="text-[9.5px]">
                                  {isEn ? 'Auto-send' : '自动发送'}
                                </Badge>
                              )}
                              {act.enableSearch && (
                                <Badge variant="neutral" className="text-[9.5px]">
                                  /search
                                </Badge>
                              )}
                              {act.enableDraw && (
                                <Badge variant="neutral" className="text-[9.5px]">
                                  /draw
                                </Badge>
                              )}
                            </div>
                            <p className="truncate text-[10.5px] text-muted-foreground">
                              {act.promptTemplate}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => void handleMoveSelectionAction(idx, -1)}
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="h-3 w-3" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === arr.length - 1}
                            onClick={() => void handleMoveSelectionAction(idx, 1)}
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="h-3 w-3" strokeWidth={1.75} />
                          </button>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() => {
                              setSelError(null);
                              setEditingSel({
                                id: act.id,
                                label: act.label,
                                labelEn: act.labelEn ?? '',
                                icon: act.icon,
                                promptTemplate: act.promptTemplate,
                                linkedModeId: act.linkedModeId ?? '',
                                enableSearch: Boolean(act.enableSearch),
                                enableDraw: Boolean(act.enableDraw),
                                behavior: act.behavior,
                                enabled: act.enabled,
                                order: act.order,
                                isDefault: act.isDefault,
                                isNew: false,
                              });
                            }}
                          >
                            <Edit3 className="h-3 w-3" strokeWidth={1.75} />
                          </Button>
                          {!act.isDefault && (
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              onClick={() => void study.deleteSelectionAction(act.id)}
                            >
                              <Trash2 className="h-3 w-3 text-sem-core" strokeWidth={1.75} />
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>

              {editingSel && (
                <form
                  ref={editorRef}
                  data-testid="selection-action-editor-form"
                  onSubmit={(e) => void handleSaveSelForm(e)}
                  className="rounded-xl border border-primary/40 bg-surface-subtle/50 p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between text-xs font-semibold text-foreground">
                    <span>
                      {editingSel.isNew
                        ? isEn
                          ? 'Create Selection Action'
                          : '新增划词按钮'
                        : isEn
                          ? 'Edit Selection Action'
                          : '编辑划词按钮'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditingSel(null)}
                      className="text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      data-testid="selection-action-label-input"
                      value={editingSel.label}
                      onChange={(e) =>
                        setEditingSel((s) => (s ? { ...s, label: e.target.value } : s))
                      }
                      placeholder={isEn ? 'Button label (<=20 chars)' : '按钮文字（≤20字，如：画原理图）'}
                      className={inputCls}
                    />
                    <input
                      type="text"
                      value={editingSel.labelEn}
                      onChange={(e) =>
                        setEditingSel((s) => (s ? { ...s, labelEn: e.target.value } : s))
                      }
                      placeholder={isEn ? 'English label (optional)' : '英文名（可选）'}
                      className={inputCls}
                    />
                  </div>
                  <div className="space-y-1">
                    <span className="text-[10.5px] font-medium text-muted-foreground">
                      {isEn ? 'Lucide Icon' : '选择线性图标'}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {SELECTION_ACTION_ICON_IDS.map((iconId) => {
                        const IconComp = SELECTION_ICON_COMPONENTS[iconId];
                        return (
                          <button
                            key={iconId}
                            type="button"
                            onClick={() =>
                              setEditingSel((s) => (s ? { ...s, icon: iconId } : s))
                            }
                            className={cn(
                              'inline-flex h-7 w-7 items-center justify-center rounded-md border cursor-pointer',
                              editingSel.icon === iconId
                                ? 'border-primary bg-primary text-primary-foreground'
                                : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                            )}
                          >
                            <IconComp className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    data-testid="selection-action-template-input"
                    value={editingSel.promptTemplate}
                    onChange={(e) =>
                      setEditingSel((s) => (s ? { ...s, promptTemplate: e.target.value } : s))
                    }
                    placeholder={
                      isEn
                        ? 'Prompt template ({{selection}}, {{concept}}, {{module}})...'
                        : '划词提示词模板（支持 {{selection}}、{{concept}}、{{module}}）…'
                    }
                    className={textareaCls}
                  />
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <UnifiedSelect<string>
                      size="md"
                      ariaLabel={isEn ? 'Linked expert role' : '关联专家角色'}
                      value={editingSel.linkedModeId}
                      onChange={(next) =>
                        setEditingSel((s) => (s ? { ...s, linkedModeId: next } : s))
                      }
                      className="w-full"
                      options={[
                        { value: '', label: isEn ? 'Keep active role' : '保持当前角色' },
                        ...allRoleOptions.map((r) => ({ value: r.id, label: r.label })),
                      ]}
                    />
                    <UnifiedSelect<'prefill' | 'auto_send'>
                      size="md"
                      ariaLabel={isEn ? 'Selection action behavior' : '划词触发行为'}
                      value={editingSel.behavior}
                      onChange={(next) =>
                        setEditingSel((s) => (s ? { ...s, behavior: next } : s))
                      }
                      className="w-full"
                      wrapOptionLabels
                      options={[
                        {
                          value: 'prefill',
                          label: isEn ? 'Pre-fill composer (recommended)' : '预填到输入框（推荐）',
                        },
                        {
                          value: 'auto_send',
                          label: isEn ? 'Auto-send immediately on click' : '点击后立即自动发送',
                        },
                      ]}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <LinearSwitch
                        size="sm"
                        checked={editingSel.enableSearch}
                        onCheckedChange={(v) =>
                          setEditingSel((s) => (s ? { ...s, enableSearch: v } : s))
                        }
                        aria-label="Enable search"
                      />
                      <Globe className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                      <span>{isEn ? 'Enable /search' : '单轮开启联网搜索'}</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <LinearSwitch
                        size="sm"
                        checked={editingSel.enableDraw}
                        onCheckedChange={(v) =>
                          setEditingSel((s) => (s ? { ...s, enableDraw: v } : s))
                        }
                        aria-label="Enable draw"
                      />
                      <ImageIcon className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                      <span>{isEn ? 'Enable /draw' : '单轮开启绘图标准'}</span>
                    </label>
                  </div>
                  {selError && <p className="text-[11px] text-sem-core">{selError}</p>}
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => setEditingSel(null)}
                    >
                      {isEn ? 'Cancel' : '取消'}
                    </Button>
                    <Button
                      type="submit"
                      size="xs"
                      variant="default"
                      data-testid="selection-action-save-btn"
                      disabled={savingSel}
                    >
                      {isEn ? 'Save Action' : '保存按钮'}
                    </Button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

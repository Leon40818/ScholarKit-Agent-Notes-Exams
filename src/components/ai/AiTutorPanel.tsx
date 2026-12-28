import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Brain,
  Check,
  Copy,
  FileQuestion,
  Quote,
  RotateCcw,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  AI_CONFIG_CHANGE_EVENT,
  DEFAULT_CORS_PROXY_URL,
  PROVIDER_LABEL,
  getActiveAiProfile,
  isProfileReady,
  loadAiConfig,
  saveAiConfig,
  type AiConfigState,
} from '@/engine/ai-config';
import { AiClientError, streamAiChat, type AiChatMessage } from '@/engine/ai-client';
import { buildAiRagContext, type CitedConcept } from '@/engine/ai-rag';
import { useStudy, type AiContextSeed } from '@/engine/study-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AiMarkdown } from './AiMarkdown';
import { AiSettingsDialog } from './AiSettingsDialog';
import { cn } from '@/lib/utils';

interface TutorTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  citedConcepts?: CitedConcept[];
  contextLabel?: string;
  streaming?: boolean;
  error?: string;
  createdAt: number;
}

const QUICK_PROMPT_CHIPS: Array<{ label: string; prompt: string }> = [
  {
    label: '通俗解释',
    prompt: '请结合课程笔记，用通俗直观的语言解释这部分内容的核心原理，并保留关键英文术语。',
  },
  {
    label: '举个例子',
    prompt: '请围绕这部分知识点举一个清晰具体的例子，逐步演示它是如何运作的。',
  },
  {
    label: '易错辨析',
    prompt: '请总结这部分内容最容易混淆的概念对比、边界条件与考试常见失分陷阱。',
  },
  {
    label: '出 1 道自测题',
    prompt: '请基于当前知识点出一道有区分度的自测题（含思考提示，解析放最后），帮助我检验掌握情况。',
  },
];

// Session-only in-memory conversation store per course (never written to Dexie or ProgressSnapshot)
const SESSION_CHAT_STORE = new Map<string, TutorTurn[]>();

export function AiTutorPanel() {
  const {
    activeCourse,
    searchEngine,
    getConceptNote,
    getExamDraft,
    examAttempts,
    aiContextSeed,
    clearAiContextSeed,
    openConceptDrawer,
    showToast,
  } = useStudy();

  const courseId = activeCourse.meta.id;
  const [config, setConfig] = useState<AiConfigState>(() => loadAiConfig());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [turns, setTurns] = useState<TutorTurn[]>(
    () => SESSION_CHAT_STORE.get(courseId) ?? [],
  );
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const userScrolledUpRef = useRef(false);
  const lastHandledNonceRef = useRef<number | null>(null);
  const activeCourseIdRef = useRef<string>(courseId);
  activeCourseIdRef.current = courseId;

  // Scoped updater: writes exclusively to the owning course's store, preventing cross-course bleed
  const updateTurnsForCourse = useCallback(
    (targetCourseId: string, updater: (prev: TutorTurn[]) => TutorTurn[]) => {
      const current = SESSION_CHAT_STORE.get(targetCourseId) ?? [];
      const next = updater(current);
      SESSION_CHAT_STORE.set(targetCourseId, next);
      if (activeCourseIdRef.current === targetCourseId) {
        setTurns(next);
      }
    },
    [],
  );

  const activeProfile = useMemo(() => getActiveAiProfile(config), [config]);
  const profileReady = useMemo(() => isProfileReady(activeProfile), [activeProfile]);

  const activeParamPills = useMemo(() => {
    const pills: Array<{ key: string; label: string; tone?: 'primary' | 'muted' }> = [];
    if (activeProfile.maxTokens === -1) {
      pills.push({ key: 'max-tokens', label: '不限 Token', tone: 'primary' });
    }
    if (activeProfile.thinkingMode === 'disabled') {
      pills.push({ key: 'thinking', label: '思考关', tone: 'muted' });
    } else if (activeProfile.thinkingMode === 'enabled') {
      pills.push({
        key: 'thinking',
        label:
          activeProfile.thinkingBudget != null
            ? `思考 ${activeProfile.thinkingBudget}`
            : '思考开',
        tone: 'primary',
      });
    } else if (activeProfile.thinkingBudget != null) {
      pills.push({
        key: 'thinking',
        label: `思考 ${activeProfile.thinkingBudget}`,
        tone: 'primary',
      });
    }
    if (activeProfile.provider === 'openai-compatible' && activeProfile.reasoningEffort) {
      pills.push({
        key: 'effort',
        label: `effort: ${activeProfile.reasoningEffort}`,
        tone: 'primary',
      });
    }
    return pills;
  }, [activeProfile]);

  // Reload AI config when updated externally
  useEffect(() => {
    const syncConfig = () => setConfig(loadAiConfig());
    window.addEventListener(AI_CONFIG_CHANGE_EVENT, syncConfig);
    window.addEventListener('storage', syncConfig);
    return () => {
      window.removeEventListener(AI_CONFIG_CHANGE_EVENT, syncConfig);
      window.removeEventListener('storage', syncConfig);
    };
  }, []);

  // Switch active course conversation cleanly (never leaking prior course turns or composer draft)
  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
    setInput('');
    userScrolledUpRef.current = false;
    lastHandledNonceRef.current = null;
    setTurns(SESSION_CHAT_STORE.get(courseId) ?? []);
  }, [courseId]);

  // Auto-scroll conversation list when streaming unless user scrolled up
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || userScrolledUpRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [turns]);

  const handleSaveConfig = useCallback(
    (next: AiConfigState) => {
      const saved = saveAiConfig(next);
      setConfig(saved);
      showToast(
        saved.storageMode === 'session'
          ? 'AI 配置已保存（仅当前会话有效，关闭标签页自动清除）'
          : 'AI 配置已保存在本机浏览器（导出进度时自动剔除）',
      );
    },
    [showToast],
  );

  const toggleNoteRag = () => {
    const saved = saveAiConfig({ ...config, enableNoteRag: !config.enableNoteRag });
    setConfig(saved);
  };

  const handleStopStreaming = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
  }, []);

  const handleClearChat = () => {
    handleStopStreaming();
    SESSION_CHAT_STORE.set(courseId, []);
    setTurns([]);
    showToast('已清空当前课程对话');
  };

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      showToast('复制失败，请手动选中复制');
    }
  };

  const sendQuestion = useCallback(
    async (rawText: string, overrideSeed?: AiContextSeed | null) => {
      const trimmed = rawText.trim();
      if (!trimmed) return;

      const currentConfig = loadAiConfig();
      const currentProfile = getActiveAiProfile(currentConfig);
      if (!isProfileReady(currentProfile)) {
        setInput(trimmed);
        setSettingsOpen(true);
        showToast('请先配置可用的 AI API Key 或本地 Ollama');
        return;
      }

      // Abort any previous stream before launching a new one
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }

      const effectiveSeed = overrideSeed !== undefined ? overrideSeed : aiContextSeed;
      const rag = buildAiRagContext({
        course: activeCourse,
        searchEngine,
        userQuery: trimmed,
        seed: effectiveSeed,
        enableNoteRag: currentConfig.enableNoteRag,
        getConceptNote,
        getExamDraft,
        examAttempts,
        systemAddon: currentProfile.systemAddon,
      });

      const fullSystemPrompt = rag.contextMessage
        ? `${rag.systemPrompt}\n\n## 当前课程参考笔记与焦点语境\n${rag.contextMessage}`
        : rag.systemPrompt;

      const requestCourseId = activeCourse.meta.id;
      const historyMessages: AiChatMessage[] = (SESSION_CHAT_STORE.get(requestCourseId) ?? [])
        .filter((t) => !t.error && t.content.trim().length > 0)
        .slice(-8)
        .map((t) => ({ role: t.role, content: t.content }));

      const userTurnId = `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const assistantTurnId = `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const contextLabel =
        effectiveSeed?.sourceLabel ||
        (effectiveSeed?.conceptId
          ? activeCourse.concepts[effectiveSeed.conceptId]?.concept.titleZh
          : undefined) ||
        (effectiveSeed?.selectedText ? '划词片段' : undefined);

      const userTurn: TutorTurn = {
        id: userTurnId,
        role: 'user',
        content: trimmed,
        contextLabel,
        createdAt: Date.now(),
      };

      const assistantTurn: TutorTurn = {
        id: assistantTurnId,
        role: 'assistant',
        content: '',
        reasoning: '',
        citedConcepts: rag.citedConcepts,
        streaming: true,
        createdAt: Date.now(),
      };

      userScrolledUpRef.current = false;
      setInput('');
      updateTurnsForCourse(requestCourseId, (prev) => [...prev, userTurn, assistantTurn]);
      setIsStreaming(true);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const result = await streamAiChat({
          profile: currentProfile,
          useCorsProxy: currentConfig.useCorsProxy,
          corsProxyUrl: currentConfig.corsProxyUrl || DEFAULT_CORS_PROXY_URL,
          systemPrompt: fullSystemPrompt,
          messages: [...historyMessages, { role: 'user', content: trimmed }],
          signal: controller.signal,
          onToken: (delta) => {
            updateTurnsForCourse(requestCourseId, (prev) =>
              prev.map((t) =>
                t.id === assistantTurnId ? { ...t, content: t.content + delta } : t,
              ),
            );
          },
          onReasoningToken: (delta) => {
            updateTurnsForCourse(requestCourseId, (prev) =>
              prev.map((t) =>
                t.id === assistantTurnId
                  ? { ...t, reasoning: (t.reasoning ?? '') + delta }
                  : t,
              ),
            );
          },
        });

        updateTurnsForCourse(requestCourseId, (prev) =>
          prev.map((t) =>
            t.id === assistantTurnId
              ? {
                  ...t,
                  content:
                    result.content ||
                    t.content ||
                    (controller.signal.aborted
                      ? '（已停止生成）'
                      : result.reasoning
                        ? '（仅返回思考过程，未生成最终回答）'
                        : '（未收到模型文本回复）'),
                  reasoning: result.reasoning || t.reasoning,
                  streaming: false,
                }
              : t,
          ),
        );
      } catch (err) {
        const isUserAbort =
          controller.signal.aborted || (err instanceof AiClientError && err.isAbort);
        const errMsg = err instanceof Error ? err.message : String(err);
        updateTurnsForCourse(requestCourseId, (prev) =>
          prev.map((t) =>
            t.id === assistantTurnId
              ? isUserAbort
                ? {
                    ...t,
                    content: t.content || '（已停止生成）',
                    streaming: false,
                  }
                : {
                    ...t,
                    streaming: false,
                    error: errMsg,
                  }
              : t,
          ),
        );
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          if (activeCourseIdRef.current === requestCourseId) {
            setIsStreaming(false);
          }
        }
      }
    },
    [
      activeCourse,
      searchEngine,
      aiContextSeed,
      getConceptNote,
      getExamDraft,
      examAttempts,
      showToast,
      updateTurnsForCourse,
    ],
  );

  // React to SelectionAskBar / QuestionCard / KnowledgeCard seeds (including autoSubmit)
  useEffect(() => {
    if (!aiContextSeed) return;
    const nonce = aiContextSeed.nonce ?? -1;
    if (nonce !== -1 && lastHandledNonceRef.current === nonce) return;
    if (nonce !== -1) lastHandledNonceRef.current = nonce;

    if (aiContextSeed.autoSubmit && aiContextSeed.promptPreset) {
      const currentProfile = getActiveAiProfile(loadAiConfig());
      if (isProfileReady(currentProfile)) {
        void sendQuestion(aiContextSeed.promptPreset, aiContextSeed);
      } else {
        setInput(aiContextSeed.promptPreset);
      }
    } else if (aiContextSeed.promptPreset) {
      setInput(aiContextSeed.promptPreset);
      composerRef.current?.focus();
    }
  }, [aiContextSeed, sendQuestion]);

  const seedConceptRec = aiContextSeed?.conceptId
    ? activeCourse.concepts[aiContextSeed.conceptId]
    : undefined;

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Guard against Chinese IME Enter confirmation
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isStreaming && input.trim()) {
        void sendQuestion(input);
      }
    }
  };

  const handleRetryLast = (failedIdx: number) => {
    for (let i = failedIdx - 1; i >= 0; i--) {
      if (turns[i].role === 'user') {
        void sendQuestion(turns[i].content);
        return;
      }
    }
  };

  return (
    <div
      data-testid="ai-tutor-panel"
      className="flex h-full min-h-0 flex-col bg-surface text-foreground"
    >
      {/* Compact Top Status Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-subtle/55 px-3.5 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span
            aria-hidden="true"
            className={cn(
              'h-2 w-2 shrink-0 rounded-full',
              profileReady ? 'bg-sem-ok' : 'bg-sem-warn',
            )}
          />
          <span
            data-testid="ai-active-profile-badge"
            className="truncate text-[11.5px] font-medium text-foreground"
            title={`${activeProfile.name} (${PROVIDER_LABEL[activeProfile.provider]} · ${activeProfile.model})`}
          >
            {PROVIDER_LABEL[activeProfile.provider]} ·{' '}
            <span className="font-mono text-[11px] text-muted-foreground">
              {activeProfile.model}
            </span>
          </span>
          {activeParamPills.length > 0 && (
            <div
              data-testid="ai-status-param-pills"
              className="flex flex-wrap items-center gap-1"
            >
              {activeParamPills.map((pill) => (
                <span
                  key={pill.key}
                  data-testid={`ai-status-pill-${pill.key}`}
                  className={cn(
                    'inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] leading-none whitespace-nowrap',
                    pill.tone === 'primary'
                      ? 'border-primary/30 bg-primary-soft/65 text-primary'
                      : 'border-border bg-surface text-muted-foreground',
                  )}
                >
                  {pill.label}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            data-testid="ai-rag-toggle"
            aria-pressed={config.enableNoteRag}
            onClick={toggleNoteRag}
            title={
              config.enableNoteRag
                ? '已开启课程笔记 RAG：自动检索最相关知识点与术语表喂给 AI'
                : '已关闭课程笔记 RAG：仅发送当前语境与对话历史'
            }
            className={cn(
              'inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
              config.enableNoteRag
                ? 'border-primary/35 bg-primary-soft text-primary'
                : 'border-border bg-surface text-muted-foreground hover:text-foreground',
            )}
          >
            <BookOpen className="h-3 w-3 shrink-0" />
            笔记 RAG
          </button>

          <Button
            type="button"
            size="xs"
            variant="outline"
            data-testid="ai-open-settings"
            onClick={() => setSettingsOpen(true)}
            className="h-6 px-2 text-[11px]"
          >
            <Settings className="h-3 w-3 shrink-0" />
            API 配置
          </Button>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            data-testid="ai-clear-chat"
            disabled={turns.length === 0 && !isStreaming}
            onClick={handleClearChat}
            title="清空当前对话"
            aria-label="清空当前对话"
            className="h-6 w-6 text-muted-foreground hover:text-sem-core"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Focused Context Card */}
      {aiContextSeed && (
        <div
          data-testid="ai-focused-context"
          className="shrink-0 border-b border-border bg-primary-soft/25 px-3.5 py-2.5 space-y-2"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {aiContextSeed.selectedText ? (
                  <Badge variant="primary" className="text-[10.5px]">
                    <Quote className="h-2.5 w-2.5" />
                    划词语境
                  </Badge>
                ) : aiContextSeed.questionId ? (
                  <Badge variant="primary" className="text-[10.5px]">
                    <FileQuestion className="h-2.5 w-2.5" />
                    当前题目
                  </Badge>
                ) : (
                  <Badge variant="primary" className="text-[10.5px]">
                    <BookOpen className="h-2.5 w-2.5" />
                    锁定知识点
                  </Badge>
                )}
                <span className="truncate text-xs font-semibold text-foreground">
                  {aiContextSeed.sourceLabel ||
                    seedConceptRec?.concept.titleZh ||
                    aiContextSeed.questionId?.toUpperCase() ||
                    activeCourse.meta.title.zh}
                </span>
              </div>

              {aiContextSeed.selectedText && (
                <p className="line-clamp-2 rounded border-l-2 border-primary/50 bg-surface/80 px-2 py-1 text-[11.5px] leading-snug text-muted-foreground">
                  “{aiContextSeed.selectedText}”
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={clearAiContextSeed}
              title="清除当前锁定语境"
              aria-label="清除当前锁定语境"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_PROMPT_CHIPS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                disabled={isStreaming}
                onClick={() => void sendQuestion(chip.prompt)}
                className="rounded-full border border-primary/30 bg-surface px-2.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary-soft transition-colors disabled:opacity-50 cursor-pointer"
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Scrollable Conversation Area */}
      <div
        ref={scrollRef}
        data-testid="ai-message-list"
        onScroll={() => {
          const el = scrollRef.current;
          if (!el) return;
          const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
          userScrolledUpRef.current = distFromBottom > 48;
        }}
        className="flex-1 min-h-0 overflow-y-auto sk-scroll-pane px-3.5 py-3.5 space-y-3.5"
      >
        {!profileReady && turns.length === 0 && (
          <div
            data-testid="ai-onboarding-card"
            className="rounded-xl border border-dashed border-primary/40 bg-primary-soft/20 p-4 space-y-3"
          >
            <div className="flex items-start gap-2.5">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Sparkles className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-foreground">
                  启用零后端课程 AI 助教
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  填入你自己的 API Key 或连接本地 Ollama，即可基于《{activeCourse.meta.title.zh}》全部讲义与术语表进行实时检索答疑。
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {['OpenAI', 'DeepSeek', 'OpenRouter', '硅基流动', '本地 Ollama', 'Gemini', 'Anthropic'].map(
                (name) => (
                  <span
                    key={name}
                    className="rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground"
                  >
                    {name}
                  </span>
                ),
              )}
            </div>

            <div className="flex items-start gap-1.5 rounded-lg border border-sem-ok/25 bg-sem-ok-soft/45 px-2.5 py-2 text-[11px] text-foreground/90">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sem-ok" />
              <span>
                隐私隔离保证：API Key 仅保存在本机浏览器存储中，绝不写入 IndexedDB，也不会随学习进度 JSON 导出。
              </span>
            </div>

            <Button
              type="button"
              size="sm"
              data-testid="ai-onboarding-config-btn"
              onClick={() => setSettingsOpen(true)}
              className="w-full"
            >
              <Settings className="h-3.5 w-3.5" />
              配置 AI API
            </Button>
          </div>
        )}

        {profileReady && turns.length === 0 && (
          <div className="rounded-xl border border-border bg-surface-subtle/45 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
              <Sparkles className="h-4 w-4 text-primary" />
              <span>随时针对讲义、公式或习题提问</span>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              可以直接在下方输入问题，或在左侧正文中<strong>划选任意段落 / 公式</strong>一键唤起解释；回复顶部会附带可点击的「参考笔记」溯源标签。
            </p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_PROMPT_CHIPS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => void sendQuestion(chip.prompt)}
                  className="rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-foreground/85 hover:border-primary/45 hover:text-primary transition-colors cursor-pointer"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((turn, idx) => {
          if (turn.role === 'user') {
            return (
              <div key={turn.id} className="flex justify-end">
                <div className="max-w-[88%] rounded-2xl rounded-tr-sm border border-primary/25 bg-primary-soft/65 px-3.5 py-2.5 text-[13px] leading-relaxed text-foreground">
                  {turn.contextLabel && (
                    <div className="mb-1 inline-flex items-center gap-1 rounded bg-surface/80 px-1.5 py-0.5 text-[10.5px] font-medium text-primary">
                      <BookOpen className="h-2.5 w-2.5 shrink-0" />
                      <span className="truncate max-w-[200px]">{turn.contextLabel}</span>
                    </div>
                  )}
                  <p className="whitespace-pre-wrap break-words">{turn.content}</p>
                </div>
              </div>
            );
          }

          return (
            <div
              key={turn.id}
              data-testid="ai-assistant-message"
              className="rounded-xl border border-border bg-surface-subtle/35 p-3.5 space-y-2.5"
            >
              {/* Clickable Cited Course Notes Pills */}
              {turn.citedConcepts && turn.citedConcepts.length > 0 && (
                <div
                  data-testid="ai-citations-bar"
                  className="flex flex-wrap items-center gap-1.5 border-b border-border/60 pb-2"
                >
                  <span className="text-[10.5px] font-medium text-muted-foreground whitespace-nowrap">
                    参考笔记:
                  </span>
                  {turn.citedConcepts.map((c) => (
                    <button
                      key={c.conceptId}
                      type="button"
                      data-testid="ai-citation-pill"
                      data-concept-id={c.conceptId}
                      onClick={() => openConceptDrawer(c.conceptId)}
                      title={`点击在「原知识溯源」页签预览：${c.titleEn}`}
                      className="inline-flex max-w-[14rem] items-center gap-1 rounded-full border border-primary/30 bg-primary-soft/60 px-2 py-0.5 text-[11px] font-medium text-primary hover:bg-primary-soft transition-colors cursor-pointer"
                    >
                      <BookOpen className="h-2.5 w-2.5 shrink-0" />
                      <span className="truncate">{c.titleZh}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Collapsible DeepSeek-style Reasoning Block */}
              {turn.reasoning && turn.reasoning.trim().length > 0 && (
                <details
                  open={turn.streaming && !turn.content}
                  className="rounded-lg border border-border/80 bg-surface px-3 py-2 text-xs"
                >
                  <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-muted-foreground hover:text-foreground select-none">
                    <Brain className="h-3.5 w-3.5 text-primary" />
                    <span>深度思考过程</span>
                  </summary>
                  <div className="mt-2 border-t border-border/60 pt-2 whitespace-pre-wrap text-[12px] leading-relaxed text-muted-foreground">
                    {turn.reasoning}
                  </div>
                </details>
              )}

              {/* Streamed Answer Markdown + KaTeX */}
              {turn.content ? (
                <AiMarkdown content={turn.content} />
              ) : turn.streaming ? (
                <div className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
                  <Sparkles className="h-3.5 w-3.5 animate-pulse text-primary" />
                  <span>AI 助教正在检索课程笔记并组织回答…</span>
                </div>
              ) : null}

              {/* Error Banner */}
              {turn.error && (
                <div className="rounded-lg border border-sem-core/35 bg-sem-core-soft/65 p-2.5 text-xs text-sem-core space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="leading-relaxed">{turn.error}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => handleRetryLast(idx)}
                      className="h-6 bg-surface text-[11px]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      重试
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => setSettingsOpen(true)}
                      className="h-6 bg-surface text-[11px]"
                    >
                      <Settings className="h-3 w-3" />
                      检查 API 配置
                    </Button>
                  </div>
                </div>
              )}

              {/* Completed Reply Actions */}
              {!turn.streaming && turn.content && (
                <div className="flex items-center justify-end gap-1.5 border-t border-border/50 pt-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyMessage(turn.id, turn.content)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] transition-colors cursor-pointer',
                      copiedId === turn.id
                        ? 'text-sem-ok font-medium'
                        : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                    )}
                  >
                    {copiedId === turn.id ? (
                      <>
                        <Check className="h-3 w-3" />
                        已复制
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        复制回答
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Multiline Composer */}
      <div className="shrink-0 border-t border-border bg-surface p-3">
        <div className="rounded-xl border border-border bg-background p-2 focus-within:border-primary transition-colors">
          <textarea
            ref={composerRef}
            data-testid="ai-composer-input"
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleComposerKeyDown}
            placeholder={
              profileReady
                ? '输入你的课程疑问（Enter 发送，Shift+Enter 换行）...'
                : '请先点击上方「API 配置」填入密钥或本地 Ollama...'
            }
            className="w-full resize-none bg-transparent px-1.5 py-0.5 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <span className="text-[10.5px] text-muted-foreground">
              Enter 发送 · Shift+Enter 换行
            </span>
            {isStreaming ? (
              <Button
                type="button"
                size="xs"
                variant="destructive"
                data-testid="ai-stop-btn"
                onClick={handleStopStreaming}
                className="h-7 px-2.5 text-xs"
              >
                <Square className="h-3 w-3 fill-current" />
                停止生成
              </Button>
            ) : (
              <Button
                type="button"
                size="xs"
                data-testid="ai-send-btn"
                disabled={!input.trim()}
                onClick={() => void sendQuestion(input)}
                className="h-7 px-3 text-xs"
              >
                <Send className="h-3 w-3" />
                发送
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* BYOK Settings Modal */}
      <AiSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        config={config}
        onSave={handleSaveConfig}
      />
    </div>
  );
}

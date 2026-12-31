import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  Gauge,
  Infinity as InfinityIcon,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Minimize2,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Wrench,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  AI_PRESET_TEMPLATES,
  DEFAULT_CORS_PROXY_URL,
  MAX_CONTEXT_WINDOW_TOKENS,
  PROVIDER_LABEL,
  allowsEmptyApiKey,
  changeAiVaultPassphrase,
  createModelEntry,
  createProfileFromPreset,
  deriveModelGroupName,
  deriveProxyHealthUrl,
  duplicateProfileSafely,
  enableAiVaultEncryption,
  getAiSetupState,
  getSanitizedAiConfigForUi,
  getVaultUnlockBackoffStatus,
  isAiVaultLocked,
  isAiVaultUnlocked,
  isHttpOrigin,
  isSensitiveHeaderName,
  loadAiConfig,
  lockAiVaultInMemory,
  maskApiKey,
  parseCustomHeadersJson,
  parseExtraBodyJson,
  parseMultiApiKeysInput,
  previewProviderEndpointUrl,
  probeSameOriginProxy,
  resetVaultAndSecrets,
  resolveChatKeyPortal,
  saveAndEncryptAiConfigWithSecretPatches,
  unlockAiVault,
  validateAiBaseUrl,
  validateCorsProxyUrl,
  type AiApiKeyEntry,
  type AiConfigSecretPatches,
  type AiConfigState,
  type AiContextDepth,
  type AiModelCapability,
  type AiModelEntry,
  type AiPresetCategory,
  type AiPresetTemplate,
  type AiProfile,
  type AiProvider,
  type AiStorageMode,
  type AiThinkingMode,
  type ProfileSecretUiSummary,
  type SanitizedAiConfigSnapshot,
  type SecretSlotIntent,
  type SecretSlotSummary,
} from '@/engine/ai-config';
import { clearUserNoteVectors } from '@/engine/vector-store';
import {
  checkProfileKeysHealth,
  fetchProviderModels,
  probeModelContextMetadata,
  probeOllamaModelContextWindow,
  type ProfileHealthCheckSummary,
} from '@/engine/ai-client';
import { isWebCryptoVaultSupported, validateVaultPassphrase } from '@/lib/crypto-vault';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CollapsibleAdvancedSection } from '@/components/ui/collapsible-advanced-section';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { EffortVisualSlider } from '@/components/ui/effort-visual-slider';
import { FormFieldHeader, LinearSwitch } from '@/components/ui/filter-checkbox';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { UnderlineTabs } from '@/components/ui/underline-tabs';
import { WorkflowStepper, type WorkflowStepItem } from '@/components/ui/workflow-stepper';
import { WriteOnlySecretInput } from '@/components/ui/write-only-secret-input';
import { AiMediaEmbeddingSettingsTab } from './AiMediaEmbeddingSettingsTab';
import { formatCompactTokens, inferModelContextLimit } from '@/lib/context-metrics';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export type SettingsTabId = 'connection' | 'models' | 'thinking' | 'media_rag' | 'transport';
type PresetCategoryFilter = 'all' | AiPresetCategory;

const SETTINGS_STEPS: ReadonlyArray<{
  id: SettingsTabId;
  stepNum: number;
  labelZh: string;
  labelEn: string;
  optional?: boolean;
}> = [
  { id: 'connection', stepNum: 1, labelZh: '连接与密钥', labelEn: 'Connect & Key' },
  { id: 'models', stepNum: 2, labelZh: '模型与参数', labelEn: 'Models' },
  { id: 'thinking', stepNum: 3, labelZh: '思考与扩展', labelEn: 'Thinking', optional: true },
  { id: 'media_rag', stepNum: 4, labelZh: '向量与生图', labelEn: 'Search & Image', optional: true },
  { id: 'transport', stepNum: 5, labelZh: '传输与密码', labelEn: 'Transport & Lock' },
];

const PRESET_CATEGORIES: ReadonlyArray<{
  id: PresetCategoryFilter;
  labelZh: string;
  labelEn: string;
}> = [
  { id: 'all', labelZh: '全部', labelEn: 'All' },
  { id: 'official', labelZh: '官方', labelEn: 'Official' },
  { id: 'cloud', labelZh: '云聚合', labelEn: 'Cloud' },
  { id: 'local', labelZh: '本地', labelEn: 'Local' },
];

const CAPABILITY_META: ReadonlyArray<{
  key: AiModelCapability;
  labelZh: string;
  labelEn: string;
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { key: 'reasoning', labelZh: '深度推理', labelEn: 'Reasoning', Icon: Brain },
  { key: 'vision', labelZh: '视觉理解', labelEn: 'Vision', Icon: Eye },
  { key: 'function-call', labelZh: '工具调用', labelEn: 'Tool Calling', Icon: Wrench },
  { key: 'free', labelZh: '免费额度', labelEn: 'Free Tier', Icon: Sparkles },
];

const DEFAULT_BASE_URL_BY_PROVIDER: Record<AiProvider, string> = {
  'openai-compatible': 'https://api.openai.com/v1',
  'openai-responses': 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  anthropic: 'https://api.anthropic.com',
};

function getInputClassName(hasError?: boolean): string {
  return cn(
    'sk-field-input h-10 w-full rounded-lg border bg-surface px-3.5 text-xs text-foreground placeholder:text-muted-foreground transition-colors focus:outline-none',
    hasError
      ? 'border-sem-core focus:border-sem-core'
      : 'border-border focus:border-primary',
  );
}

/**
 * Reusable 5-step Workflow Stepper for AI Settings (Contract C10 thin wrapper over `<WorkflowStepper>`).
 * Softly locks Steps 2–5 only when `isInitialized === false` (fresh/post-reset users).
 */
function SettingsWorkflowStepper({
  activeTab,
  isInitialized,
  tabHasError,
  isEn,
  onSelectTab,
  className,
}: {
  activeTab: SettingsTabId;
  isInitialized: boolean;
  tabHasError: Record<SettingsTabId, boolean>;
  isEn: boolean;
  onSelectTab: (tab: SettingsTabId) => void;
  className?: string;
}) {
  const steps: readonly WorkflowStepItem<SettingsTabId>[] = SETTINGS_STEPS.map((step) => {
    const lockedStep = !isInitialized && step.id !== 'connection';
    return {
      id: step.id,
      stepNum: step.stepNum,
      label: isEn ? step.labelEn : step.labelZh,
      completed: isInitialized && step.id === 'connection',
      locked: lockedStep,
      hasError: tabHasError[step.id],
      optional: step.optional,
      'data-testid': `ai-settings-tab-${step.id}`,
      title: lockedStep
        ? isEn
          ? 'Complete Step 1 connection and key protection first'
          : '请先完成第 1 步连接与密钥保护'
        : step.optional
          ? isEn
            ? `${step.labelEn} (Optional)`
            : `${step.labelZh}（选配）`
          : undefined,
    };
  });

  return (
    <WorkflowStepper<SettingsTabId>
      steps={steps}
      activeId={activeTab}
      onSelect={onSelectTab}
      ariaLabel={isEn ? 'AI setup workflow steps' : 'AI 配置步骤流'}
      data-testid="ai-workflow-stepper"
      className={className}
    />
  );
}

/**
 * Reusable Inline Mandatory Local Passphrase Gate (Zero jargon, 3 plain-language points).
 * Used in Step 1 (initial setup) and in-place on Step 3/4 when adding cloud keys after keyless setup.
 */
function VaultPassphraseGate({
  passphrase,
  confirmPassphrase,
  onPassphraseChange,
  onConfirmChange,
  error,
  isEn,
  contextNote,
  testId = 'ai-vault-passphrase-gate',
}: {
  passphrase: string;
  confirmPassphrase: string;
  onPassphraseChange: (v: string) => void;
  onConfirmChange: (v: string) => void;
  error?: string | null;
  isEn: boolean;
  contextNote?: string;
  testId?: string;
}) {
  const passCheck = passphrase.length > 0 ? validateVaultPassphrase(passphrase) : null;
  const mismatch =
    confirmPassphrase.length > 0 && passphrase !== confirmPassphrase;

  return (
    <section
      data-testid={testId}
      className="rounded-xl border border-primary/35 bg-primary-soft/20 p-4 space-y-3"
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary">
          <Lock className="h-3.5 w-3.5" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-xs font-semibold text-foreground">
              {isEn
                ? 'Add a local protection password for your API key (Required)'
                : '给密钥加一把本地保护锁（必填 · 不可跳过）'}
            </h4>
          </div>
          {contextNote && (
            <p className="text-[11px] text-primary font-medium">{contextNote}</p>
          )}
          <ol className="list-decimal pl-4 space-y-1 text-[11.5px] leading-relaxed text-muted-foreground">
            {isEn ? (
              <>
                <li>
                  Pick any simple password of 4+ characters (
                  <strong className="font-medium text-foreground">not</strong> your provider
                  account password).
                </li>
                <li>
                  It stays only in this browser to protect your AI keys — reading notes, flashcards,
                  and exams never asks for it; you only enter it once after reopening the browser
                  when using AI.
                </li>
                <li>
                  If you forget it, you can reset keys anytime in Step 5 —{' '}
                  <strong className="font-medium text-foreground">
                    your notes and study progress are never affected
                  </strong>
                  .
                </li>
              </>
            ) : (
              <>
                <li>
                  自己随手设一个 4 位以上密码（
                  <strong className="font-medium text-foreground">不是</strong>
                  平台登录密码）；
                </li>
                <li>
                  只留在你的浏览器里加密保护 AI 密钥，日常看笔记、刷卡、刷题绝不弹窗，仅重启浏览器后首次用
                  AI 时输入一次；
                </li>
                <li>
                  忘记密码随时可在第 5 步重置密钥，
                  <strong className="font-medium text-foreground">
                    绝不影响你的笔记和刷题进度
                  </strong>
                  。
                </li>
              </>
            )}
          </ol>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <FormFieldHeader
            label={isEn ? 'Local protection password (4+ chars)' : '设置本地保护密码（至少 4 位）'}
            htmlFor={`${testId}-pass`}
          />
          <input
            id={`${testId}-pass`}
            type="password"
            autoComplete="new-password"
            data-1p-ignore="true"
            data-testid="ai-step1-passphrase-input"
            value={passphrase}
            onChange={(e) => onPassphraseChange(e.target.value)}
            placeholder={isEn ? 'Enter 4+ non-space characters' : '输入 4 位以上密码'}
            className={getInputClassName(Boolean(passCheck && !passCheck.ok))}
          />
        </div>
        <div className="space-y-1.5">
          <FormFieldHeader
            label={isEn ? 'Confirm password' : '再次确认密码'}
            htmlFor={`${testId}-confirm`}
          />
          <input
            id={`${testId}-confirm`}
            type="password"
            autoComplete="new-password"
            data-1p-ignore="true"
            data-testid="ai-step1-passphrase-confirm"
            value={confirmPassphrase}
            onChange={(e) => onConfirmChange(e.target.value)}
            placeholder={isEn ? 'Re-enter the same password' : '再输入一遍以防打错'}
            className={getInputClassName(mismatch)}
          />
        </div>
      </div>

      {passCheck && !passCheck.ok && (
        <p className="text-[11px] text-sem-core">{passCheck.error}</p>
      )}
      {mismatch && (
        <p className="text-[11px] text-sem-core">
          {isEn ? 'Passwords do not match yet.' : '两次输入的密码不一致，请核对后再保存。'}
        </p>
      )}
      {error && <p className="text-[11px] text-sem-core">{error}</p>}
    </section>
  );
}

export function AiSettingsDialog({
  open,
  onOpenChange,
  config,
  onSave,
  initialTab,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: AiConfigState;
  onSave: (next: AiConfigState) => void;
  initialTab?: SettingsTabId;
}) {
  const { locale, t } = useI18n();
  const isEn = locale === 'en';
  const [sanitizedSnap, setSanitizedSnap] = useState<SanitizedAiConfigSnapshot>(() =>
    getSanitizedAiConfigForUi(),
  );
  const [draft, setDraft] = useState<AiConfigState>(() => sanitizedSnap.config);
  const [secretPatches, setSecretPatches] = useState<AiConfigSecretPatches>({});
  const [newSensitiveHeaderName, setNewSensitiveHeaderName] = useState('');
  const [newSensitiveHeaderValue, setNewSensitiveHeaderValue] = useState('');

  const [activeTab, setActiveTab] = useState<SettingsTabId>('connection');
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [presetCategory, setPresetCategory] = useState<PresetCategoryFilter>('all');
  const [presetCreateMode, setPresetCreateMode] = useState(false);

  const [multiKeyPoolOpen, setMultiKeyPoolOpen] = useState(false);
  const [multiKeyInput, setMultiKeyInput] = useState('');

  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const [proxyHealth, setProxyHealth] = useState<'idle' | 'probing' | 'available' | 'unavailable'>(
    'idle',
  );

  // Model catalog states
  const [modelSearch, setModelSearch] = useState('');
  const [newModelIdInput, setNewModelIdInput] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchModelsFeedback, setFetchModelsFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Health check states
  const [testing, setTesting] = useState(false);
  const [healthSummary, setHealthSummary] = useState<ProfileHealthCheckSummary | null>(null);
  const [testErrorBanner, setTestErrorBanner] = useState<string | null>(null);
  const [auth401HelpOpen, setAuth401HelpOpen] = useState(false);

  // Local passphrase vault UI state (passphrase never persisted)
  const [vaultPassphrase, setVaultPassphrase] = useState('');
  const [vaultPassphraseConfirm, setVaultPassphraseConfirm] = useState('');
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultFeedback, setVaultFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [vaultTick, setVaultTick] = useState(0);
  const [confirmClearSecrets, setConfirmClearSecrets] = useState(false);
  const [unlockCooldownSec, setUnlockCooldownSec] = useState(0);
  const [unlockFailures, setUnlockFailures] = useState(0);

  // Step 5 atomic passphrase rotation state
  const [changePassOpen, setChangePassOpen] = useState(false);
  const [currentPassInput, setCurrentPassInput] = useState('');
  const [nextPassInput, setNextPassInput] = useState('');
  const [nextPassConfirmInput, setNextPassConfirmInput] = useState('');

  // Step 1 / in-place mandatory passphrase gate & workflow banners
  const [gatePass, setGatePass] = useState('');
  const [gatePassConfirm, setGatePassConfirm] = useState('');
  const [gateError, setGateError] = useState<string | null>(null);
  const [step2ReadyBanner, setStep2ReadyBanner] = useState(false);
  const [returnedFromAuthError, setReturnedFromAuthError] = useState(false);
  const deferredTargetTabRef = useRef<SettingsTabId | null>(null);

  const webCryptoSupported = isWebCryptoVaultSupported();
  const setupStatus = useMemo(() => {
    void vaultTick;
    void open;
    return getAiSetupState();
  }, [open, draft.vaultEncrypted, draft.setupCompleted, draft.storageMode, vaultTick]);
  const vaultLocked = useMemo(() => {
    void vaultTick;
    return isAiVaultLocked();
  }, [open, draft.vaultEncrypted, vaultTick]);
  const vaultUnlocked = useMemo(() => {
    void vaultTick;
    return isAiVaultUnlocked();
  }, [open, draft.vaultEncrypted, vaultTick]);

  // Countdown tick for unlock exponential backoff
  useEffect(() => {
    if (unlockCooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      const status = getVaultUnlockBackoffStatus();
      const rem = Math.ceil(status.cooldownRemainingMs / 1000);
      setUnlockCooldownSec(rem);
    }, 500);
    return () => window.clearInterval(timer);
  }, [unlockCooldownSec]);

  const testAbortRef = useRef<AbortController | null>(null);
  const fetchModelsAbortRef = useRef<AbortController | null>(null);
  const lastPositiveMaxTokensRef = useRef<number>(2048);
  const wasOpenRef = useRef<boolean>(false);
  const httpOrigin = isHttpOrigin();

  const refreshSanitizedFromStore = (preserveActiveProfileId?: string) => {
    const snap = getSanitizedAiConfigForUi();
    setSanitizedSnap(snap);
    setDraft(
      preserveActiveProfileId && snap.config.profiles.some((p) => p.id === preserveActiveProfileId)
        ? { ...snap.config, activeProfileId: preserveActiveProfileId }
        : snap.config,
    );
    setSecretPatches({});
    setNewSensitiveHeaderName('');
    setNewSensitiveHeaderValue('');
    setVaultTick((n) => n + 1);
    return snap;
  };

  // Sync sanitized draft ONLY on closed -> open transition (real persisted keys NEVER enter React state)
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      testAbortRef.current?.abort();
      testAbortRef.current = null;
      fetchModelsAbortRef.current?.abort();
      fetchModelsAbortRef.current = null;
      setTesting(false);
      setFetchingModels(false);
      setGatePass('');
      setGatePassConfirm('');
      setGateError(null);
      setChangePassOpen(false);
      setCurrentPassInput('');
      setNextPassInput('');
      setNextPassConfirmInput('');
      setStep2ReadyBanner(false);
      setReturnedFromAuthError(false);
      setConfirmClearSecrets(false);
      deferredTargetTabRef.current = null;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    const snap = getSanitizedAiConfigForUi();
    const status = getAiSetupState();
    const nextConfig: AiConfigState = !status.webCryptoSupported
      ? { ...snap.config, storageMode: 'session' }
      : snap.config;
    const nextActive =
      nextConfig.profiles.find((p) => p.id === nextConfig.activeProfileId) ??
      nextConfig.profiles[0];
    setSanitizedSnap(snap);
    setDraft(nextConfig);
    setSecretPatches({});
    setNewSensitiveHeaderName('');
    setNewSensitiveHeaderValue('');
    if (!status.isInitialized) {
      deferredTargetTabRef.current =
        initialTab && initialTab !== 'connection' ? initialTab : null;
      setActiveTab('connection');
    } else {
      deferredTargetTabRef.current = null;
      setActiveTab(initialTab ?? (snap.vaultLocked ? 'transport' : 'connection'));
    }
    setSidebarSearch('');
    setPresetCategory('all');
    setPresetCreateMode(false);
    setMultiKeyPoolOpen((snap.profiles[nextActive?.id]?.apiKeys.length ?? 0) > 1);
    setMultiKeyInput('');
    setModelSearch('');
    setNewModelIdInput('');
    setCollapsedGroups({});
    setFetchModelsFeedback(null);
    setHealthSummary(null);
    setTestErrorBanner(null);
    setAuth401HelpOpen(false);
    setGatePass('');
    setGatePassConfirm('');
    setGateError(null);
    setStep2ReadyBanner(false);
    setReturnedFromAuthError(false);
    const backoff = getVaultUnlockBackoffStatus();
    setUnlockFailures(backoff.failureCount);
    setUnlockCooldownSec(Math.ceil(backoff.cooldownRemainingMs / 1000));
    setVaultTick((n) => n + 1);
  }, [open, config, initialTab]);

  const activeProfile =
    draft.profiles.find((p) => p.id === draft.activeProfileId) ?? draft.profiles[0];
  const activeSecretSummary: ProfileSecretUiSummary = sanitizedSnap.profiles[activeProfile.id] ?? {
    primaryKey: { status: vaultLocked ? 'vault_locked' : 'empty', maskedPreview: '', tailHint: '', length: 0 },
    apiKeys: [],
    customHeaders: { entries: [], nonSensitiveJson: '', hasSensitive: false, lockedEncrypted: false },
  };
  const activeProfileSecretPatch = secretPatches.profiles?.[activeProfile.id];
  const activePrimaryKeyIntent: SecretSlotIntent = activeProfileSecretPatch?.primaryKey ?? {
    action: 'keep',
  };

  const getProfileEffectiveKeyCount = (profileId: string): { enabled: number; total: number } => {
    const pPatch = secretPatches.profiles?.[profileId];
    if (pPatch?.apiKeys) {
      const live = pPatch.apiKeys.filter((e) => {
        if (e.intent.action === 'clear') return false;
        if (e.intent.action === 'replace') return e.intent.value.trim().length > 0;
        const summary = sanitizedSnap.profiles[profileId]?.apiKeys.find((k) => k.id === e.id);
        return summary ? summary.secret.status !== 'empty' : false;
      });
      return { enabled: live.filter((e) => e.enabled).length, total: live.length };
    }
    const summary = sanitizedSnap.profiles[profileId];
    if (pPatch?.primaryKey?.action === 'replace' && pPatch.primaryKey.value.trim()) {
      const baseTotal = summary?.apiKeys.length ?? 0;
      const baseEnabled = summary?.apiKeys.filter((e) => e.enabled && e.secret.status !== 'empty').length ?? 0;
      return { enabled: Math.max(1, baseEnabled), total: Math.max(1, baseTotal) };
    }
    if (pPatch?.primaryKey?.action === 'clear') {
      const baseTotal = summary?.apiKeys.length ?? 0;
      return { enabled: Math.max(0, baseTotal - 1), total: Math.max(0, baseTotal - 1) };
    }
    const pool = summary?.apiKeys ?? [];
    if (pool.length > 0) {
      return {
        enabled: pool.filter((e) => e.enabled && e.secret.status !== 'empty').length,
        total: pool.length,
      };
    }
    const hasPrimary = summary?.primaryKey.status !== 'empty';
    return { enabled: hasPrimary ? 1 : 0, total: hasPrimary ? 1 : 0 };
  };

  const isDraftProfileReady = (p: AiProfile): boolean => {
    if (!p.baseUrl.trim() || !p.model.trim()) return false;
    if (allowsEmptyApiKey(p)) return true;
    return getProfileEffectiveKeyCount(p.id).enabled > 0;
  };

  // Builds a transient runtime config ONLY inside async probe/test calls (never persisted to React state/DOM)
  const buildTransientRuntimeConfig = (): AiConfigState => {
    const live = loadAiConfig();
    const realById = new Map(live.profiles.map((p) => [p.id, p]));
    const applyIntent = (prevVal: string, intent?: SecretSlotIntent) => {
      if (!intent || intent.action === 'keep') return prevVal;
      if (intent.action === 'clear') return '';
      return intent.value.trim();
    };
    const profiles: AiProfile[] = draft.profiles.map((dp) => {
      const rp = realById.get(dp.id);
      const pp = secretPatches.profiles?.[dp.id];
      let nextPool: AiApiKeyEntry[] = rp ? [...rp.apiKeys] : [];
      let nextKey = rp?.apiKey ?? '';
      if (pp?.apiKeys) {
        const realMap = new Map((rp?.apiKeys ?? []).map((e) => [e.id, e]));
        nextPool = pp.apiKeys
          .map((ep) => ({
            id: ep.id,
            label: ep.label,
            enabled: ep.enabled,
            key: applyIntent(realMap.get(ep.id)?.key ?? '', ep.intent),
          }))
          .filter((e) => Boolean(e.key));
        nextKey = nextPool.find((e) => e.enabled)?.key ?? '';
      }
      if (pp?.primaryKey && pp.primaryKey.action !== 'keep') {
        nextKey = applyIntent(nextKey, pp.primaryKey);
        if (nextKey) {
          if (nextPool.length > 0) {
            const firstIdx = nextPool.findIndex((e) => e.enabled);
            if (firstIdx >= 0) nextPool[firstIdx] = { ...nextPool[firstIdx], key: nextKey };
            else nextPool.unshift({ id: 'key-primary', label: '默认 Key', enabled: true, key: nextKey });
          } else {
            nextPool = [{ id: 'key-primary', label: '默认 Key', enabled: true, key: nextKey }];
          }
        } else {
          nextPool = nextPool.slice(1);
          nextKey = nextPool.find((e) => e.enabled)?.key ?? '';
        }
      }
      // Combine non-sensitive custom headers + real sensitive headers + unsaved sensitive patches
      const prevParsed = parseCustomHeadersJson(rp?.customHeadersJson ?? '');
      const nextHeadersObj: Record<string, string> = {};
      const draftNonSens = parseCustomHeadersJson(dp.customHeadersJson ?? '');
      if (draftNonSens.ok && draftNonSens.value) {
        Object.assign(nextHeadersObj, draftNonSens.value);
      }
      if (prevParsed.ok && prevParsed.value) {
        for (const [hk, hv] of Object.entries(prevParsed.value)) {
          if (!isSensitiveHeaderName(hk)) continue;
          const resolvedH = applyIntent(hv, pp?.customHeaders?.sensitivePatches?.[hk]);
          if (resolvedH) nextHeadersObj[hk] = resolvedH;
        }
      }
      for (const [hk, hi] of Object.entries(pp?.customHeaders?.sensitivePatches ?? {})) {
        if (!isSensitiveHeaderName(hk)) continue;
        if (hi.action === 'replace' && hi.value.trim()) nextHeadersObj[hk] = hi.value.trim();
        else if (hi.action === 'clear') delete nextHeadersObj[hk];
      }
      return {
        ...dp,
        apiKey: nextKey,
        apiKeys: nextPool,
        customHeadersJson:
          Object.keys(nextHeadersObj).length > 0 ? JSON.stringify(nextHeadersObj) : '',
      };
    });
    return {
      ...draft,
      profiles,
      embedding: draft.embedding
        ? {
            ...draft.embedding,
            apiKey: applyIntent(live.embedding?.apiKey ?? '', secretPatches.embeddingApiKey),
          }
        : live.embedding,
      rerank: draft.rerank
        ? {
            ...draft.rerank,
            apiKey: applyIntent(live.rerank?.apiKey ?? '', secretPatches.rerankApiKey),
          }
        : live.rerank,
      imageGen: draft.imageGen
        ? {
            ...draft.imageGen,
            apiKey: applyIntent(live.imageGen?.apiKey ?? '', secretPatches.imageGenApiKey),
          }
        : live.imageGen,
      webSearch: draft.webSearch
        ? {
            ...draft.webSearch,
            apiKey: applyIntent(live.webSearch?.apiKey ?? '', secretPatches.webSearchApiKey),
          }
        : live.webSearch,
    };
  };

  const [maxTokensInput, setMaxTokensInput] = useState<string>(String(activeProfile.maxTokens));
  const [contextWindowInput, setContextWindowInput] = useState<string>(
    activeProfile.contextWindowOverride != null ? String(activeProfile.contextWindowOverride) : '',
  );
  const [thinkingBudgetInput, setThinkingBudgetInput] = useState<string>(
    activeProfile.thinkingBudget != null ? String(activeProfile.thinkingBudget) : '',
  );
  const [timeoutSecInput, setTimeoutSecInput] = useState<string>(String(activeProfile.timeoutSec));

  useEffect(() => {
    setMaxTokensInput(String(activeProfile.maxTokens));
    if (activeProfile.maxTokens > 0) {
      lastPositiveMaxTokensRef.current = activeProfile.maxTokens;
    }
  }, [activeProfile.id, activeProfile.maxTokens]);

  useEffect(() => {
    setContextWindowInput(
      activeProfile.contextWindowOverride != null
        ? String(activeProfile.contextWindowOverride)
        : '',
    );
  }, [activeProfile.id, activeProfile.contextWindowOverride]);

  useEffect(() => {
    setThinkingBudgetInput(
      activeProfile.thinkingBudget != null ? String(activeProfile.thinkingBudget) : '',
    );
  }, [activeProfile.id, activeProfile.thinkingBudget]);

  useEffect(() => {
    setTimeoutSecInput(String(activeProfile.timeoutSec));
  }, [activeProfile.id, activeProfile.timeoutSec]);

  useEffect(() => {
    setMultiKeyPoolOpen((activeProfile.apiKeys?.length ?? 0) > 1);
    setFetchModelsFeedback(null);
  }, [activeProfile.id]);

  // Validations
  const baseUrlValidation = validateAiBaseUrl(activeProfile.baseUrl);
  const proxyUrlValidation = validateCorsProxyUrl(draft.corsProxyUrl || DEFAULT_CORS_PROXY_URL);
  const extraBodyValidation = parseExtraBodyJson(activeProfile.extraBodyJson ?? '');
  const customHeadersValidation = parseCustomHeadersJson(activeProfile.customHeadersJson ?? '');
  const endpointPreview = useMemo(
    () => previewProviderEndpointUrl(activeProfile),
    [activeProfile.provider, activeProfile.baseUrl, activeProfile.model, activeProfile.streamEnabled],
  );

  const canSave =
    baseUrlValidation.ok &&
    extraBodyValidation.ok &&
    customHeadersValidation.ok &&
    (!httpOrigin || !draft.useCorsProxy || proxyUrlValidation.ok);

  // Silently probe same-origin proxy ONLY on http(s): origins
  useEffect(() => {
    if (!open) return;
    if (!httpOrigin || !proxyUrlValidation.ok) {
      setProxyHealth('unavailable');
      return;
    }
    let cancelled = false;
    setProxyHealth('probing');
    const healthUrl = deriveProxyHealthUrl(proxyUrlValidation.url);
    const debounce = window.setTimeout(() => {
      void probeSameOriginProxy(healthUrl).then((ok) => {
        if (!cancelled) {
          setProxyHealth(ok ? 'available' : 'unavailable');
        }
      });
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(debounce);
    };
  }, [open, httpOrigin, proxyUrlValidation.ok, proxyUrlValidation.ok ? proxyUrlValidation.url : '']);

  const clearTestFeedback = () => {
    setHealthSummary(null);
    setTestErrorBanner(null);
  };

  const updateActiveProfile = (patch: Partial<AiProfile>) => {
    clearTestFeedback();
    setDraft((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) => (p.id === activeProfile.id ? { ...p, ...patch } : p)),
    }));
  };

  const handleCopyText = async (key: string, value: string) => {
    if (!value.trim()) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedTarget(key);
      window.setTimeout(() => setCopiedTarget((prev) => (prev === key ? null : prev)), 1400);
    } catch {
      // ignore clipboard errors
    }
  };

  // Cross-model search filtering in left sidebar
  const filteredProfiles = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    if (!q) {
      return draft.profiles.map((profile) => ({ profile, matchedModelId: null as string | null }));
    }
    const list: Array<{ profile: AiProfile; matchedModelId: string | null }> = [];
    for (const profile of draft.profiles) {
      const providerLabel = PROVIDER_LABEL[profile.provider].toLowerCase();
      const baseMatch =
        profile.name.toLowerCase().includes(q) ||
        providerLabel.includes(q) ||
        profile.model.toLowerCase().includes(q) ||
        profile.baseUrl.toLowerCase().includes(q);
      const matchedModel = (profile.models ?? []).find(
        (m) =>
          m.id.toLowerCase().includes(q) ||
          (m.name && m.name.toLowerCase().includes(q)),
      );
      if (baseMatch || matchedModel) {
        list.push({
          profile,
          matchedModelId: !baseMatch && matchedModel ? matchedModel.id : null,
        });
      }
    }
    return list;
  }, [draft.profiles, sidebarSearch]);

  const filteredPresets = useMemo(() => {
    if (presetCategory === 'all') return AI_PRESET_TEMPLATES;
    return AI_PRESET_TEMPLATES.filter((t) => t.category === presetCategory);
  }, [presetCategory]);

  const handleSelectPreset = (preset: AiPresetTemplate) => {
    if (vaultLocked) return;
    if (presetCreateMode) {
      const newProfile = createProfileFromPreset(preset);
      clearTestFeedback();
      setDraft((prev) => ({
        ...prev,
        activeProfileId: newProfile.id,
        profiles: [...prev.profiles, newProfile],
      }));
      setPresetCreateMode(false);
      return;
    }

    const knownPresetNames = new Set([
      'OpenAI',
      'SiliconFlow (硅基流动)',
      ...AI_PRESET_TEMPLATES.map((t) => t.label),
    ]);
    const shouldRename =
      !activeProfile.name.trim() || knownPresetNames.has(activeProfile.name.trim());
    const existingModels = activeProfile.models ?? [];
    const hasDefaultModel = existingModels.some((m) => m.id === preset.defaultModel);
    const nextModels = hasDefaultModel
      ? existingModels
      : [createModelEntry(preset.defaultModel), ...existingModels];

    const patch: Partial<AiProfile> = {
      name: shouldRename ? preset.label : activeProfile.name,
      provider: preset.provider,
      baseUrl: preset.baseUrl,
      model: preset.defaultModel,
      models: nextModels,
    };
    if (preset.defaultMaxTokens !== undefined) {
      patch.maxTokens = preset.defaultMaxTokens;
    }
    if (preset.defaultThinkingMode !== undefined) {
      patch.thinkingMode = preset.defaultThinkingMode;
    }
    if (preset.defaultThinkingBudget !== undefined) {
      patch.thinkingBudget = preset.defaultThinkingBudget;
    }
    if (preset.defaultReasoningEffort !== undefined) {
      patch.reasoningEffort = preset.defaultReasoningEffort;
    }
    updateActiveProfile(patch);
  };

  const updateProfileSecretPatch = (
    profileId: string,
    updater: (prev: NonNullable<AiConfigSecretPatches['profiles']>[string] | undefined) => NonNullable<AiConfigSecretPatches['profiles']>[string],
  ) => {
    clearTestFeedback();
    setAuth401HelpOpen(false);
    setSecretPatches((prev) => ({
      ...prev,
      profiles: {
        ...(prev.profiles ?? {}),
        [profileId]: updater(prev.profiles?.[profileId]),
      },
    }));
  };

  const handleDuplicateProfile = async (source: AiProfile) => {
    if (vaultLocked) {
      setVaultFeedback({
        ok: false,
        msg: isEn
          ? 'Unlock the passphrase vault before duplicating profiles.'
          : '访问密码锁定中，请先解锁后再复制配置。',
      });
      setActiveTab('transport');
      return;
    }
    const res = await duplicateProfileSafely(
      source.id,
      isEn ? `${source.name} Copy` : `${source.name} 副本`,
    );
    if (!res.ok) {
      setTestErrorBanner(res.error);
      return;
    }
    clearTestFeedback();
    onSave(res.config);
    refreshSanitizedFromStore(res.profileId);
  };

  const handleDeleteProfile = (profileId: string) => {
    if (draft.profiles.length <= 1) return;
    if (vaultLocked) {
      setActiveTab('transport');
      return;
    }
    clearTestFeedback();
    setDraft((prev) => {
      const remaining = prev.profiles
        .filter((p) => p.id !== profileId)
        .map((p) => (p.fallbackProfileId === profileId ? { ...p, fallbackProfileId: null } : p));
      return {
        ...prev,
        profiles: remaining,
        activeProfileId: prev.activeProfileId === profileId ? remaining[0].id : prev.activeProfileId,
      };
    });
  };

  // Write-Only Multi-Key Pool helpers (real persisted keys never enter React state)
  const ensurePoolPatchBase = (profileId: string) => {
    const existingPatch = secretPatches.profiles?.[profileId]?.apiKeys;
    if (existingPatch) return [...existingPatch];
    const fromSummary = sanitizedSnap.profiles[profileId]?.apiKeys ?? [];
    return fromSummary.map((item) => ({
      id: item.id,
      label: item.label,
      enabled: item.enabled,
      intent: { action: 'keep' } as SecretSlotIntent,
    }));
  };

  const handlePrimaryKeyIntentChange = (next: SecretSlotIntent) => {
    updateProfileSecretPatch(activeProfile.id, (prev) => ({
      ...(prev ?? {}),
      primaryKey: next,
    }));
  };

  const handleImportMultiKeys = () => {
    if (vaultLocked) return;
    const parsed = parseMultiApiKeysInput(multiKeyInput);
    if (parsed.length === 0) return;
    const basePool = ensurePoolPatchBase(activeProfile.id);
    let count = basePool.length;
    for (const rawKey of parsed) {
      count++;
      basePool.push({
        id: `key-${Date.now().toString(36)}-${count}-${Math.random().toString(36).slice(2, 5)}`,
        label: count === 1 ? '默认 Key' : `Key ${count}`,
        enabled: true,
        intent: { action: 'replace', value: rawKey },
      });
    }
    updateProfileSecretPatch(activeProfile.id, (prev) => ({
      ...(prev ?? {}),
      apiKeys: basePool,
    }));
    setMultiKeyInput('');
    setMultiKeyPoolOpen(true);
  };

  const handleToggleKeyEntry = (keyId: string, enabled: boolean) => {
    if (vaultLocked) return;
    const basePool = ensurePoolPatchBase(activeProfile.id);
    updateProfileSecretPatch(activeProfile.id, (prev) => ({
      ...(prev ?? {}),
      apiKeys: basePool.map((entry) => (entry.id === keyId ? { ...entry, enabled } : entry)),
    }));
  };

  const handleRenameKeyEntry = (keyId: string, label: string) => {
    if (vaultLocked) return;
    const basePool = ensurePoolPatchBase(activeProfile.id);
    updateProfileSecretPatch(activeProfile.id, (prev) => ({
      ...(prev ?? {}),
      apiKeys: basePool.map((entry) =>
        entry.id === keyId ? { ...entry, label: label.slice(0, 48) } : entry,
      ),
    }));
  };

  const handleDeleteKeyEntry = (keyId: string) => {
    if (vaultLocked) return;
    const basePool = ensurePoolPatchBase(activeProfile.id);
    updateProfileSecretPatch(activeProfile.id, (prev) => ({
      ...(prev ?? {}),
      apiKeys: basePool.filter((entry) => entry.id !== keyId),
    }));
  };

  const handleSensitiveHeaderIntentChange = (headerName: string, next: SecretSlotIntent) => {
    if (vaultLocked) return;
    updateProfileSecretPatch(activeProfile.id, (prev) => ({
      ...(prev ?? {}),
      customHeaders: {
        nonSensitiveJson: activeProfile.customHeadersJson,
        sensitivePatches: {
          ...(prev?.customHeaders?.sensitivePatches ?? {}),
          [headerName]: next,
        },
      },
    }));
  };

  const handleAddSensitiveHeader = () => {
    if (vaultLocked) return;
    const name = newSensitiveHeaderName.trim();
    const val = newSensitiveHeaderValue.trim();
    if (!name || !val) return;
    if (!isSensitiveHeaderName(name)) {
      // Non-sensitive header goes directly into ordinary JSON headers
      const parsed = parseCustomHeadersJson(activeProfile.customHeadersJson ?? '');
      const obj = parsed.ok && parsed.value ? { ...parsed.value } : {};
      obj[name] = val;
      updateActiveProfile({ customHeadersJson: JSON.stringify(obj, null, 2) });
    } else {
      handleSensitiveHeaderIntentChange(name, { action: 'replace', value: val });
    }
    setNewSensitiveHeaderName('');
    setNewSensitiveHeaderValue('');
  };

  // Max tokens & Thinking budget handlers
  const handleToggleUnlimitedMaxTokens = () => {
    if (activeProfile.maxTokens === -1) {
      const restored = Math.min(65536, Math.max(128, lastPositiveMaxTokensRef.current || 2048));
      updateActiveProfile({ maxTokens: restored });
    } else {
      lastPositiveMaxTokensRef.current = activeProfile.maxTokens;
      updateActiveProfile({ maxTokens: -1 });
    }
  };

  const handleMaxTokensChange = (raw: string) => {
    setMaxTokensInput(raw);
    const trimmed = raw.trim();
    if (trimmed === '-1') {
      updateActiveProfile({ maxTokens: -1 });
      return;
    }
    const parsed = Number(trimmed);
    if (trimmed !== '' && Number.isFinite(parsed) && parsed >= 128) {
      const clamped = Math.round(Math.min(65536, parsed));
      lastPositiveMaxTokensRef.current = clamped;
      updateActiveProfile({ maxTokens: clamped });
    }
  };

  const handleMaxTokensBlur = () => {
    const trimmed = maxTokensInput.trim();
    if (trimmed === '-1') {
      updateActiveProfile({ maxTokens: -1 });
      setMaxTokensInput('-1');
      return;
    }
    const parsed = Number(trimmed);
    if (!trimmed || !Number.isFinite(parsed) || parsed <= 0) {
      const fallback = Math.min(65536, Math.max(128, lastPositiveMaxTokensRef.current || 2048));
      updateActiveProfile({ maxTokens: fallback });
      setMaxTokensInput(String(fallback));
      return;
    }
    const clamped = Math.round(Math.min(65536, Math.max(128, parsed)));
    lastPositiveMaxTokensRef.current = clamped;
    updateActiveProfile({ maxTokens: clamped });
    setMaxTokensInput(String(clamped));
  };

  const handleContextWindowChange = (raw: string) => {
    setContextWindowInput(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      updateActiveProfile({ contextWindowOverride: null });
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed >= 1024) {
      updateActiveProfile({
        contextWindowOverride: Math.round(Math.min(MAX_CONTEXT_WINDOW_TOKENS, parsed)),
      });
    }
  };

  const handleContextWindowBlur = () => {
    const trimmed = contextWindowInput.trim();
    if (!trimmed) {
      updateActiveProfile({ contextWindowOverride: null });
      setContextWindowInput('');
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      updateActiveProfile({ contextWindowOverride: null });
      setContextWindowInput('');
      return;
    }
    const clamped = Math.round(Math.min(MAX_CONTEXT_WINDOW_TOKENS, Math.max(1024, parsed)));
    updateActiveProfile({ contextWindowOverride: clamped });
    setContextWindowInput(String(clamped));
  };

  const handleThinkingBudgetChange = (raw: string) => {
    setThinkingBudgetInput(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      updateActiveProfile({ thinkingBudget: null });
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed >= 128) {
      updateActiveProfile({ thinkingBudget: Math.round(Math.min(65536, parsed)) });
    }
  };

  const handleThinkingBudgetBlur = () => {
    const trimmed = thinkingBudgetInput.trim();
    if (!trimmed) {
      updateActiveProfile({ thinkingBudget: null });
      setThinkingBudgetInput('');
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      updateActiveProfile({ thinkingBudget: null });
      setThinkingBudgetInput('');
      return;
    }
    const clamped = Math.round(Math.min(65536, Math.max(128, parsed)));
    updateActiveProfile({ thinkingBudget: clamped });
    setThinkingBudgetInput(String(clamped));
  };

  const handleTimeoutSecChange = (raw: string) => {
    setTimeoutSecInput(raw);
    const parsed = Number(raw.trim());
    if (raw.trim() !== '' && Number.isFinite(parsed) && parsed >= 10 && parsed <= 180) {
      updateActiveProfile({ timeoutSec: Math.round(parsed) });
    }
  };

  const handleTimeoutSecBlur = () => {
    const parsed = Number(timeoutSecInput.trim());
    const clamped = Number.isFinite(parsed) ? Math.round(Math.min(180, Math.max(10, parsed))) : 45;
    updateActiveProfile({ timeoutSec: clamped });
    setTimeoutSecInput(String(clamped));
  };

  // Model catalog handlers
  const handleAddModelToCatalog = (rawId: string) => {
    const cleaned = rawId.trim();
    if (!cleaned) return;
    const existing = activeProfile.models ?? [];
    if (existing.some((m) => m.id === cleaned)) {
      updateActiveProfile({ model: cleaned });
      setNewModelIdInput('');
      return;
    }
    const entry = createModelEntry(cleaned);
    updateActiveProfile({
      model: cleaned,
      models: [entry, ...existing],
    });
    setNewModelIdInput('');
  };

  const handleFetchModels = async (runtimeProfileOverride?: AiProfile) => {
    if (fetchingModels) {
      fetchModelsAbortRef.current?.abort();
      return;
    }
    if (!runtimeProfileOverride) {
      if (!baseUrlValidation.ok) {
        setFetchModelsFeedback({ ok: false, message: baseUrlValidation.error });
        return;
      }
      if (!customHeadersValidation.ok) {
        setFetchModelsFeedback({ ok: false, message: customHeadersValidation.error });
        return;
      }
    }
    const controller = new AbortController();
    fetchModelsAbortRef.current = controller;
    setFetchingModels(true);
    setFetchModelsFeedback(null);
    try {
      const runtimeProfile =
        runtimeProfileOverride ??
        (() => {
          const runtimeCfg = buildTransientRuntimeConfig();
          return runtimeCfg.profiles.find((p) => p.id === activeProfile.id) ?? activeProfile;
        })();
      const targetProfileId = runtimeProfile.id;
      const res = await fetchProviderModels({
        profile: runtimeProfile,
        kind: 'chat',
        useCorsProxy: httpOrigin && draft.useCorsProxy,
        corsProxyUrl: proxyUrlValidation.ok ? proxyUrlValidation.url : DEFAULT_CORS_PROXY_URL,
        signal: controller.signal,
      });
      setFetchModelsFeedback({ ok: res.ok, message: res.message });
      if (res.ok && res.models.length > 0) {
        setDraft((prev) => ({
          ...prev,
          profiles: prev.profiles.map((p) => {
            if (p.id !== targetProfileId) return p;
            const existingById = new Map((p.models ?? []).map((m) => [m.id, m]));
            const merged: AiModelEntry[] = [];
            const seen = new Set<string>();
            for (const fetched of res.models) {
              seen.add(fetched.id);
              const prevEntry = existingById.get(fetched.id);
              merged.push(
                prevEntry
                  ? {
                      ...fetched,
                      capabilities: prevEntry.capabilities ?? fetched.capabilities,
                      contextWindow: fetched.contextWindow ?? prevEntry.contextWindow,
                      maxOutputTokens: fetched.maxOutputTokens ?? prevEntry.maxOutputTokens,
                    }
                  : fetched,
              );
            }
            for (const prevEntry of p.models ?? []) {
              if (!seen.has(prevEntry.id)) {
                merged.push(prevEntry);
              }
            }
            return { ...p, models: merged };
          }),
        }));
      }
    } finally {
      setFetchingModels(false);
      fetchModelsAbortRef.current = null;
    }
  };

  const handleToggleModelCapability = (modelId: string, cap: AiModelCapability) => {
    const nextModels = (activeProfile.models ?? []).map((m) => {
      if (m.id !== modelId) return m;
      const cur = m.capabilities ?? [];
      const nextCaps = cur.includes(cap) ? cur.filter((c) => c !== cap) : [...cur, cap];
      return { ...m, capabilities: nextCaps };
    });
    updateActiveProfile({ models: nextModels });
  };

  const handleRemoveModelFromCatalog = (modelId: string) => {
    const remaining = (activeProfile.models ?? []).filter((m) => m.id !== modelId);
    updateActiveProfile({ models: remaining });
  };

  const groupedModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    const list = (activeProfile.models ?? []).filter((m) => {
      if (!q) return true;
      return (
        m.id.toLowerCase().includes(q) ||
        (m.name && m.name.toLowerCase().includes(q)) ||
        (m.group && m.group.toLowerCase().includes(q))
      );
    });
    const map = new Map<string, AiModelEntry[]>();
    for (const m of list) {
      const groupName = m.group?.trim() || deriveModelGroupName(m.id);
      const arr = map.get(groupName) ?? [];
      arr.push(m);
      map.set(groupName, arr);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [activeProfile.models, modelSearch]);

  const handleSelectCatalogModel = (modelId: string) => {
    const cleaned = modelId.trim();
    if (!cleaned) return;
    updateActiveProfile({ model: cleaned });
    const existingEntry = (activeProfile.models ?? []).find((m) => m.id === cleaned);
    if (!existingEntry?.contextWindow) {
      const targetProfileId = activeProfile.id;
      const runtimeCfg = buildTransientRuntimeConfig();
      const runtimeProfile =
        runtimeCfg.profiles.find((p) => p.id === targetProfileId) ?? activeProfile;
      void probeOllamaModelContextWindow(runtimeProfile, cleaned).then((probedCtx) => {
        if (!probedCtx) return;
        setDraft((prev) => ({
          ...prev,
          profiles: prev.profiles.map((p) => {
            if (p.id !== targetProfileId) return p;
            const list = p.models ?? [];
            const exists = list.some((m) => m.id === cleaned);
            return {
              ...p,
              models: exists
                ? list.map((m) =>
                    m.id === cleaned ? { ...m, contextWindow: probedCtx } : m,
                  )
                : [{ ...createModelEntry(cleaned), contextWindow: probedCtx }, ...list],
            };
          }),
        }));
      });
    }
  };

  // Health check handler (returns ok + updated draft snapshot so "Test & Save" never drops probed Ollama contextWindow)
  const handleTestConnection = async (): Promise<{ ok: boolean; draftSnapshot?: AiConfigState }> => {
    if (testing) {
      testAbortRef.current?.abort();
      return { ok: false };
    }
    if (!baseUrlValidation.ok) {
      setTestErrorBanner(baseUrlValidation.error);
      setHealthSummary(null);
      return { ok: false };
    }
    if (!extraBodyValidation.ok) {
      setTestErrorBanner(extraBodyValidation.error);
      setHealthSummary(null);
      return { ok: false };
    }
    if (!customHeadersValidation.ok) {
      setTestErrorBanner(customHeadersValidation.error);
      setHealthSummary(null);
      return { ok: false };
    }
    if (httpOrigin && draft.useCorsProxy && !proxyUrlValidation.ok) {
      setTestErrorBanner(proxyUrlValidation.error);
      setHealthSummary(null);
      return { ok: false };
    }

    const controller = new AbortController();
    testAbortRef.current = controller;
    setTesting(true);
    setHealthSummary(null);
    setTestErrorBanner(null);
    setAuth401HelpOpen(false);
    try {
      const runtimeCfg = buildTransientRuntimeConfig();
      const runtimeProfile =
        runtimeCfg.profiles.find((p) => p.id === activeProfile.id) ?? activeProfile;
      const summary = await checkProfileKeysHealth({
        profile: runtimeProfile,
        useCorsProxy: httpOrigin && draft.useCorsProxy,
        corsProxyUrl: proxyUrlValidation.ok ? proxyUrlValidation.url : DEFAULT_CORS_PROXY_URL,
        signal: controller.signal,
      });
      if (summary.totalCount === 0) {
        setTestErrorBanner(
          isEn
            ? 'No active API key is configured, and this endpoint does not allow keyless access.'
            : '当前配置未填写可用的 API Key，且该端点不允许免 Key 访问',
        );
        return { ok: false };
      }
      setHealthSummary(summary);
      const hasAuthFail = summary.results.some((r) => !r.ok && r.category === 'auth');
      setAuth401HelpOpen(hasAuthFail);

      let updatedDraftSnapshot: AiConfigState = draft;
      // On successful connection (local Ollama OR any cloud provider), auto-fill real contextWindow/maxOutputTokens ONCE
      // whenever the active model lacks a measured contextWindow (NEVER overwriting user's manual contextWindowOverride).
      if (summary.passedCount > 0 && !controller.signal.aborted) {
        const targetModelId = runtimeProfile.model.trim();
        const normModel = (s: string) => s.trim().toLowerCase().replace(/^models\//, '');
        const targetNorm = normModel(targetModelId);
        const existingModelEntry = (activeProfile.models ?? []).find(
          (m) => m.id.trim() === targetModelId || normModel(m.id) === targetNorm,
        );
        const alreadyMeasured = Boolean(
          existingModelEntry?.contextWindow && existingModelEntry.contextWindow > 0,
        );
        if (targetModelId && !alreadyMeasured) {
          const probedMeta = await probeModelContextMetadata({
            profile: runtimeProfile,
            modelId: targetModelId,
            useCorsProxy: httpOrigin && draft.useCorsProxy,
            corsProxyUrl: proxyUrlValidation.ok ? proxyUrlValidation.url : DEFAULT_CORS_PROXY_URL,
            signal: controller.signal,
          });
          if (
            !controller.signal.aborted &&
            probedMeta &&
            (probedMeta.contextWindow || probedMeta.maxOutputTokens)
          ) {
            const applyMeta = (prev: AiConfigState): AiConfigState => ({
              ...prev,
              profiles: prev.profiles.map((p) => {
                if (p.id !== activeProfile.id) return p;
                const existing = p.models ?? [];
                const targetId = p.model.trim();
                const targetIdNorm = normModel(targetId);
                const hasTarget = existing.some(
                  (m) => m.id.trim() === targetId || normModel(m.id) === targetIdNorm,
                );
                const nextModels = hasTarget
                  ? existing.map((m) =>
                      m.id.trim() === targetId || normModel(m.id) === targetIdNorm
                        ? {
                            ...m,
                            ...(probedMeta.contextWindow ? { contextWindow: probedMeta.contextWindow } : {}),
                            ...(probedMeta.maxOutputTokens && !m.maxOutputTokens
                              ? { maxOutputTokens: probedMeta.maxOutputTokens }
                              : {}),
                          }
                        : m,
                    )
                  : [
                      {
                        ...createModelEntry(targetId),
                        ...(probedMeta.contextWindow ? { contextWindow: probedMeta.contextWindow } : {}),
                        ...(probedMeta.maxOutputTokens ? { maxOutputTokens: probedMeta.maxOutputTokens } : {}),
                      },
                      ...existing,
                    ];
                return { ...p, models: nextModels };
              }),
            });
            updatedDraftSnapshot = applyMeta(draft);
            setDraft(applyMeta);
          }
        }
      }
      return { ok: summary.passedCount > 0, draftSnapshot: updatedDraftSnapshot };
    } finally {
      setTesting(false);
      testAbortRef.current = null;
    }
  };

  const hasPendingNewSecret = useMemo(() => {
    if (secretPatches.embeddingApiKey?.action === 'replace' && secretPatches.embeddingApiKey.value.trim()) return true;
    if (secretPatches.rerankApiKey?.action === 'replace' && secretPatches.rerankApiKey.value.trim()) return true;
    if (secretPatches.imageGenApiKey?.action === 'replace' && secretPatches.imageGenApiKey.value.trim()) return true;
    if (secretPatches.webSearchApiKey?.action === 'replace' && secretPatches.webSearchApiKey.value.trim()) return true;
    for (const pp of Object.values(secretPatches.profiles ?? {})) {
      if (pp.primaryKey?.action === 'replace' && pp.primaryKey.value.trim()) return true;
      if (pp.apiKeys?.some((k) => k.intent.action === 'replace' && k.intent.value.trim())) return true;
      if (
        pp.customHeaders &&
        Object.values(pp.customHeaders.sensitivePatches).some(
          (intent) => intent.action === 'replace' && intent.value.trim(),
        )
      ) {
        return true;
      }
    }
    return false;
  }, [secretPatches]);

  // Require mandatory inline passphrase gate whenever saving local cloud secrets without an active vault
  const needsInlinePassphraseGate = useMemo(() => {
    if (!webCryptoSupported || vaultLocked || vaultUnlocked || draft.vaultEncrypted) return false;
    if (draft.storageMode !== 'local') return false;
    if (hasPendingNewSecret) return true;
    if (!setupStatus.isInitialized && !allowsEmptyApiKey(activeProfile)) {
      return getProfileEffectiveKeyCount(activeProfile.id).enabled > 0;
    }
    return false;
  }, [
    webCryptoSupported,
    vaultLocked,
    vaultUnlocked,
    draft.vaultEncrypted,
    draft.storageMode,
    hasPendingNewSecret,
    setupStatus.isInitialized,
    activeProfile,
  ]);

  const inlinePassphraseReady = useMemo(() => {
    if (!needsInlinePassphraseGate) return true;
    const checked = validateVaultPassphrase(gatePass);
    return checked.ok && gatePass === gatePassConfirm;
  }, [needsInlinePassphraseGate, gatePass, gatePassConfirm]);

  const commitSaveWithPatches = async (options?: {
    draftOverride?: AiConfigState;
    advanceWorkflow?: boolean;
  }): Promise<boolean> => {
    const baseDraft = options?.draftOverride ?? draft;
    const effectiveDraft: AiConfigState = !webCryptoSupported
      ? { ...baseDraft, storageMode: 'session' }
      : baseDraft;
    if (!baseUrlValidation.ok) {
      setActiveTab('connection');
      setTestErrorBanner(baseUrlValidation.error);
      return false;
    }
    if (!customHeadersValidation.ok || !extraBodyValidation.ok) {
      setActiveTab('thinking');
      setTestErrorBanner(
        !customHeadersValidation.ok
          ? customHeadersValidation.error
          : !extraBodyValidation.ok
            ? extraBodyValidation.error
            : null,
      );
      return false;
    }
    if (httpOrigin && effectiveDraft.useCorsProxy && !proxyUrlValidation.ok) {
      setActiveTab('transport');
      setTestErrorBanner(proxyUrlValidation.error);
      return false;
    }

    if (needsInlinePassphraseGate) {
      const checked = validateVaultPassphrase(gatePass);
      if (!checked.ok) {
        setGateError(checked.error);
        return false;
      }
      if (gatePass !== gatePassConfirm) {
        setGateError(
          isEn ? 'Passwords do not match.' : '两次输入的本地保护密码不一致，请核对。',
        );
        return false;
      }
    }

    const reconciledProfilePatches: NonNullable<AiConfigSecretPatches['profiles']> = {
      ...(secretPatches.profiles ?? {}),
    };
    for (const dp of effectiveDraft.profiles) {
      const existingPatch = reconciledProfilePatches[dp.id];
      if (existingPatch?.customHeaders) {
        reconciledProfilePatches[dp.id] = {
          ...existingPatch,
          customHeaders: {
            nonSensitiveJson: dp.customHeadersJson,
            sensitivePatches: existingPatch.customHeaders.sensitivePatches ?? {},
          },
        };
      }
    }
    const patchesWithNonSensitive: AiConfigSecretPatches = {
      ...secretPatches,
      profiles: reconciledProfilePatches,
    };

    setVaultBusy(true);
    setGateError(null);
    try {
      const res = await saveAndEncryptAiConfigWithSecretPatches(
        effectiveDraft,
        patchesWithNonSensitive,
        {
          passphrase: needsInlinePassphraseGate ? gatePass : undefined,
          markSetupCompleted: true,
          // Never lock out pre-v4.6 legacy_plaintext users making non-secret edits;
          // still strictly require encryption whenever they add/replace any secret locally.
          enforceEncryptionForLocalSecrets:
            setupStatus.state !== 'legacy_plaintext' || hasPendingNewSecret,
        },
      );
      if (!res.ok) {
        if (res.error === 'vault_locked') {
          setActiveTab('transport');
          setVaultFeedback({ ok: false, msg: res.message });
        } else if (needsInlinePassphraseGate) {
          setGateError(res.message);
        } else {
          setTestErrorBanner(res.message);
        }
        return false;
      }
      onSave(res.config);
      setGatePass('');
      setGatePassConfirm('');
      setReturnedFromAuthError(false);
      refreshSanitizedFromStore(activeProfile.id);

      if (options?.advanceWorkflow) {
        const deferred = deferredTargetTabRef.current;
        deferredTargetTabRef.current = null;
        if (deferred && deferred !== 'connection') {
          setActiveTab(deferred);
        } else {
          setActiveTab('models');
          setStep2ReadyBanner(true);
          const savedRuntimeProfile =
            res.config.profiles.find((p) => p.id === activeProfile.id) ??
            res.config.profiles[0];
          if (savedRuntimeProfile) {
            void handleFetchModels(savedRuntimeProfile);
          }
        }
        return true;
      }

      onOpenChange(false);
      return true;
    } finally {
      setVaultBusy(false);
    }
  };

  const handleSaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const shouldAdvance = !setupStatus.isInitialized && activeTab === 'connection';
    await commitSaveWithPatches({ advanceWorkflow: shouldAdvance });
  };

  const localEmptyKeyAllowed = allowsEmptyApiKey(activeProfile);
  const { enabled: enabledKeysCount, total: totalKeysCount } = getProfileEffectiveKeyCount(
    activeProfile.id,
  );
  const isUnlimitedMaxTokens = activeProfile.maxTokens === -1;
  const supportsReasoningEffort =
    activeProfile.provider === 'openai-compatible' ||
    activeProfile.provider === 'openai-responses';
  const otherProfiles = draft.profiles.filter((p) => p.id !== activeProfile.id);

  const tabHasError: Record<SettingsTabId, boolean> = {
    connection: !baseUrlValidation.ok && activeProfile.baseUrl.trim().length > 0,
    models: false,
    thinking: !extraBodyValidation.ok || !customHeadersValidation.ok,
    media_rag: false,
    transport: httpOrigin && draft.useCorsProxy && !proxyUrlValidation.ok,
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="ai-settings-dialog"
        className="w-[min(96vw,58rem)] max-h-[90dvh] flex flex-col overflow-hidden p-0 gap-0"
      >
        {/* Top Modal Header (C9 Unified Skeleton) */}
        <div className="sk-modal-header shrink-0 bg-surface">
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle className="text-sm font-semibold leading-snug text-foreground">
              {isEn ? 'AI Tutor API Settings' : 'AI 助教 API 配置'}
            </DialogTitle>
            <Badge variant="ok" size="compact">
              <ShieldCheck className="h-3 w-3 shrink-0" strokeWidth={1.75} />
              <span>{isEn ? 'Local Browser Only' : '自有密钥 · 仅存本机浏览器'}</span>
            </Badge>
          </div>
          <DialogDescription className="mt-1 text-xs leading-snug text-muted-foreground">
            {isEn
              ? 'Follow the 5-step workflow: connect & encrypt your key first, then optionally customize models, thinking, or semantic search.'
              : '按 5 步引导完成配置：第 1 步选服务商并加密保护密钥，第 2 步起即可开始对话或按需微调模型与语义功能。'}
          </DialogDescription>
        </div>

        <form
          onSubmit={handleSaveSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          {/* Master-Detail Workspace */}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
            {/* Left Sidebar: Saved Profiles + Cross-Model Search */}
            <aside className="flex shrink-0 flex-col border-b border-border bg-surface-subtle/35 md:w-56 md:border-b-0 md:border-r min-h-0">
              <div className="shrink-0 p-2.5 pb-2">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                    strokeWidth={1.75}
                  />
                  <input
                    type="text"
                    data-testid="ai-profile-search"
                    value={sidebarSearch}
                    onChange={(e) => setSidebarSearch(e.target.value)}
                    placeholder={
                      isEn ? 'Search profiles, protocols, or models...' : '搜索配置、协议或模型…'
                    }
                    className="h-8 w-full rounded-md border border-border bg-surface pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                  />
                  {sidebarSearch && (
                    <button
                      type="button"
                      onClick={() => setSidebarSearch('')}
                      aria-label={isEn ? 'Clear profile search' : '清空配置搜索'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      <X className="h-3 w-3" strokeWidth={1.75} />
                    </button>
                  )}
                </div>
              </div>

              <div
                data-testid="ai-profile-list"
                className="flex-1 min-h-0 max-h-36 md:max-h-none overflow-y-auto sk-scroll-pane px-2 pb-2 space-y-0.5"
              >
                {filteredProfiles.length === 0 ? (
                  <div className="px-2 py-4 text-center text-[11px] text-muted-foreground">
                    {isEn ? 'No matching profiles or models' : '未匹配到配置或模型'}
                  </div>
                ) : (
                  filteredProfiles.map(({ profile, matchedModelId }) => {
                    const selected = profile.id === activeProfile.id;
                    const ready = isDraftProfileReady(profile);
                    return (
                      <div
                        key={profile.id}
                        data-testid={`ai-profile-row-${profile.id}`}
                        className={cn(
                          'group relative flex items-center gap-1 rounded-md border-l-2 px-2 py-1.5 transition-colors',
                          selected
                            ? 'border-l-primary bg-surface text-foreground shadow-xs'
                            : 'border-l-transparent text-muted-foreground hover:bg-surface/65 hover:text-foreground',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            clearTestFeedback();
                            setPresetCreateMode(false);
                            setDraft((prev) => ({ ...prev, activeProfileId: profile.id }));
                          }}
                          className="flex min-w-0 flex-1 items-start gap-2 text-left cursor-pointer"
                        >
                          <span
                            aria-hidden="true"
                            title={
                              ready
                                ? isEn
                                  ? 'Profile ready'
                                  : '配置就绪'
                                : isEn
                                  ? 'Missing key or required field'
                                  : '缺少密钥或必填项'
                            }
                            className={cn(
                              'mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full',
                              ready ? 'bg-sem-ok' : 'bg-border-strong',
                            )}
                          />
                          <span className="min-w-0 flex-1">
                            <span
                              className={cn(
                                'block truncate text-xs leading-tight',
                                selected ? 'font-semibold text-foreground' : 'font-medium',
                              )}
                            >
                              {profile.name}
                            </span>
                            <span className="mt-0.5 block truncate font-mono text-[10px] text-muted-foreground">
                              {PROVIDER_LABEL[profile.provider]}
                            </span>
                            {matchedModelId && (
                              <span className="mt-0.5 block truncate font-mono text-[10px] text-primary">
                                {isEn ? `Match: ${matchedModelId}` : `命中: ${matchedModelId}`}
                              </span>
                            )}
                          </span>
                        </button>

                        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                          <button
                            type="button"
                            disabled={vaultLocked}
                            onClick={() => void handleDuplicateProfile(profile)}
                            title={
                              vaultLocked
                                ? isEn
                                  ? 'Unlock vault to duplicate'
                                  : '请先解锁访问密码再复制配置'
                                : isEn
                                  ? 'Duplicate profile'
                                  : '复制此配置'
                            }
                            aria-label={
                              isEn ? `Duplicate profile ${profile.name}` : `复制配置 ${profile.name}`
                            }
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <Copy className="h-3 w-3" strokeWidth={1.75} />
                          </button>
                          {draft.profiles.length > 1 && (
                            <button
                              type="button"
                              disabled={vaultLocked}
                              onClick={() => handleDeleteProfile(profile.id)}
                              title={
                                vaultLocked
                                  ? isEn
                                    ? 'Unlock vault to delete'
                                    : '请先解锁保护密码再删除配置'
                                  : isEn
                                    ? 'Delete profile'
                                    : '删除此配置'
                              }
                              aria-label={
                                isEn ? `Delete profile ${profile.name}` : `删除配置 ${profile.name}`
                              }
                              className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-sem-core-soft/60 hover:text-sem-core disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="shrink-0 border-t border-border/80 p-2.5">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={vaultLocked}
                  data-testid="ai-add-profile-btn"
                  title={
                    vaultLocked
                      ? isEn
                        ? 'Unlock local password in Step 5 before adding a profile'
                        : '保护密码锁定中，请先在第 5 步解锁后再新增配置'
                      : undefined
                  }
                  onClick={() => {
                    if (vaultLocked) return;
                    setPresetCreateMode((prev) => !prev);
                    setActiveTab('connection');
                  }}
                  className="h-8 w-full justify-center text-xs font-medium"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {isEn ? 'Add Profile' : '新增配置'}
                </Button>
              </div>
            </aside>

            {/* Right Configuration Workspace */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-surface">
              {/* 5-Step Workflow Stepper (zero gray pill wrapper; hairline bottom rule) */}
              <div className="shrink-0 bg-surface">
                <SettingsWorkflowStepper
                  activeTab={activeTab}
                  isInitialized={setupStatus.isInitialized}
                  tabHasError={tabHasError}
                  isEn={isEn}
                  onSelectTab={(tab) => {
                    setStep2ReadyBanner(false);
                    setActiveTab(tab);
                  }}
                  className="px-6 pt-1"
                />
              </div>

              {/* Scrollable Tab Body (C9 .sk-modal-body) */}
              <div className="sk-modal-body flex-1 min-h-0 overflow-y-auto sk-scroll-pane space-y-5">
                {/* Non-blocking upgrade banner for pre-v4.6 legacy plaintext users */}
                {setupStatus.state === 'legacy_plaintext' && activeTab !== 'transport' && (
                  <div
                    data-testid="ai-legacy-plaintext-banner"
                    className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-sem-warn/40 bg-sem-warn-soft/35 px-4 py-2.5 text-xs"
                  >
                    <span className="text-foreground">
                      {isEn
                        ? 'Your previously saved API key is not encrypted yet. Set a 4+ char local password in Step 5 to protect it anytime.'
                        : '检测到此前保存的密钥尚未设置本地保护密码，可随时前往第 5 步一键加密（不影响现有配置）。'}
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => setActiveTab('transport')}
                    >
                      <Lock className="h-3 w-3" strokeWidth={1.75} />
                      {isEn ? 'Protect in Step 5' : '前往第 5 步加密'}
                    </Button>
                  </div>
                )}

                {/* Locked-vault freeze notice on Step 1–4 */}
                {vaultLocked && activeTab !== 'transport' && (
                  <div
                    data-testid="ai-vault-locked-freeze-banner"
                    className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-sem-warn/45 bg-sem-warn-soft/40 px-4 py-2.5 text-xs"
                  >
                    <span className="inline-flex items-center gap-2 text-foreground">
                      <Lock className="h-3.5 w-3.5 shrink-0 text-sem-warn" strokeWidth={1.75} />
                      {isEn
                        ? 'Keys, provider endpoints, and profile list are frozen while locked to prevent accidental secret leaks.'
                        : '保护密码锁定中，服务商线路、地址与配置增删已冻结防误发密钥。请先解锁再修改连接设置。'}
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => setActiveTab('transport')}
                    >
                      <Unlock className="h-3 w-3" strokeWidth={1.75} />
                      {isEn ? 'Unlock in Step 5' : '去第 5 步解锁'}
                    </Button>
                  </div>
                )}

                {/* ================= TAB 1: 连接与加密密钥 ================= */}
                {activeTab === 'connection' && (
                  <>
                    {!webCryptoSupported && (
                      <div
                        data-testid="ai-step1-session-ephemeral-banner"
                        className="flex items-start gap-2 rounded-xl border border-sem-warn/45 bg-sem-warn-soft/35 px-4 py-2.5 text-xs text-foreground"
                      >
                        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sem-warn" strokeWidth={1.75} />
                        <span className="leading-relaxed">
                          {isEn
                            ? 'Local browser encryption is unavailable in this offline context — keys are locked to "Clear on tab close" and will not be saved persistently.'
                            : '当前离线打开环境缺少浏览器加密模块，密钥已自动锁定为「仅本次有效（关闭页面自动清除）」，不会明文保存在本机。'}
                        </span>
                      </div>
                    )}
                    {returnedFromAuthError && (
                      <div
                        data-testid="ai-step1-replace-key-hint"
                        className="flex items-center gap-2 rounded-xl border border-primary/35 bg-primary-soft/25 px-4 py-2.5 text-xs text-foreground"
                      >
                        <KeyRound className="h-4 w-4 shrink-0 text-primary" strokeWidth={1.75} />
                        <span>
                          {isEn
                            ? 'Paste the corrected API key below and save to overwrite it directly — no need to set your password again.'
                            : '直接粘贴新密钥保存即可覆盖，无需重设本地保护密码。'}
                        </span>
                      </div>
                    )}
                    {/* Categorized Preset Picker */}
                    <section
                      className={cn(
                        'rounded-xl border p-3.5 space-y-2.5',
                        presetCreateMode
                          ? 'border-primary/45 bg-surface-subtle/50'
                          : 'border-border bg-surface-subtle/25',
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-foreground">
                            {presetCreateMode
                              ? isEn
                                ? 'Choose a Provider Template to Create Profile'
                                : '选择服务商模板以新建配置档'
                              : isEn
                                ? 'Quick Provider Templates'
                                : '快速套用服务商模板'}
                          </span>
                          {presetCreateMode && (
                            <button
                              type="button"
                              onClick={() => setPresetCreateMode(false)}
                              className="inline-flex items-center gap-0.5 rounded border border-border bg-surface px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:text-foreground cursor-pointer"
                            >
                              <X className="h-3 w-3" strokeWidth={1.75} />
                              {isEn ? 'Cancel New' : '取消新建'}
                            </button>
                          )}
                        </div>

                        <UnderlineTabs<PresetCategoryFilter>
                          items={PRESET_CATEGORIES.map((cat) => ({
                            id: cat.id,
                            label: isEn ? cat.labelEn : cat.labelZh,
                            'data-testid': `ai-preset-cat-${cat.id}`,
                          }))}
                          value={presetCategory}
                          onChange={setPresetCategory}
                          ariaLabel={isEn ? 'Provider preset categories' : '预设服务商分类'}
                          size="xs"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                        {filteredPresets.map((preset) => {
                          const isSelected =
                            !presetCreateMode &&
                            activeProfile.provider === preset.provider &&
                            activeProfile.baseUrl.replace(/\/+$/, '') ===
                              preset.baseUrl.replace(/\/+$/, '');
                          return (
                            <button
                              key={preset.key}
                              type="button"
                              disabled={vaultLocked}
                              data-testid={`ai-preset-${preset.key}`}
                              onClick={() => handleSelectPreset(preset)}
                              title={
                                vaultLocked
                                  ? isEn
                                    ? 'Unlock in Step 5 to switch provider templates'
                                    : '锁定状态下不可切换服务商模板，请先在第 5 步解锁'
                                  : preset.description
                              }
                              className={cn(
                                'group relative flex flex-col items-start rounded-lg border px-3.5 py-2.5 text-left transition-colors',
                                vaultLocked && 'opacity-55 cursor-not-allowed',
                                !vaultLocked && 'cursor-pointer',
                                isSelected
                                  ? 'border-foreground/35 bg-surface text-foreground shadow-xs ring-1 ring-primary/25'
                                  : 'border-border bg-surface/70 text-foreground hover:border-border-strong hover:bg-surface',
                              )}
                            >
                              <div className="flex w-full items-center justify-between gap-1.5">
                                <span className="truncate text-xs font-semibold leading-snug">
                                  {preset.label}
                                </span>
                                {isSelected && (
                                  <Check
                                    className="h-3.5 w-3.5 shrink-0 text-primary"
                                    strokeWidth={2}
                                  />
                                )}
                              </div>
                              <span className="mt-1 truncate text-[10.5px] text-muted-foreground">
                                {preset.badge}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {/* SINGLE Deduplicated "Get API Key" Portal Bar for Selected Provider */}
                      {(() => {
                        const activePortal = resolveChatKeyPortal(activeProfile);
                        if (!activePortal) return null;
                        return (
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5 text-[11.5px] text-muted-foreground">
                            <span>
                              {isEn
                                ? `Need a key for "${activeProfile.name}"?`
                                : `还没有「${activeProfile.name}」的密钥？`}
                            </span>
                            <a
                              href={activePortal.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              data-testid="ai-preset-active-key-bar"
                              className="inline-flex items-center gap-1 rounded-md border border-primary/35 bg-primary-soft/35 px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary-soft/60 transition-colors"
                            >
                              <span>{isEn ? activePortal.labelEn : activePortal.labelZh}</span>
                              <ExternalLink className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                            </a>
                          </div>
                        );
                      })()}
                    </section>

                    {/* Core Connection Fields — Strict 2-Col Alignment */}
                    <section className="rounded-xl border border-border bg-surface p-4 space-y-3.5">
                      {/* Row A: Profile Name | Provider Protocol */}
                      <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 items-start">
                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Profile Name' : '配置名称'}
                            htmlFor="ai-profile-name"
                          />
                          <input
                            id="ai-profile-name"
                            type="text"
                            value={activeProfile.name}
                            onChange={(e) => updateActiveProfile({ name: e.target.value })}
                            placeholder={isEn ? 'e.g. DeepSeek Main' : '例如：DeepSeek 常用'}
                            className={getInputClassName()}
                          />
                        </div>

                        <div className="space-y-2">
                          <FormFieldHeader
                            label={isEn ? 'API Protocol' : '接口协议'}
                            htmlFor="ai-profile-provider"
                          />
                          <select
                            id="ai-profile-provider"
                            data-testid="ai-setting-provider"
                            disabled={vaultLocked}
                            value={activeProfile.provider}
                            onChange={(e) => {
                              if (vaultLocked) return;
                              updateActiveProfile({ provider: e.target.value as AiProvider });
                            }}
                            className={cn(
                              getInputClassName(),
                              vaultLocked && 'opacity-60 cursor-not-allowed',
                            )}
                          >
                            <option value="openai-compatible">
                              OpenAI Chat (/chat/completions)
                            </option>
                            <option value="openai-responses">
                              OpenAI Responses (/responses)
                            </option>
                            <option value="anthropic">Anthropic Claude (/v1/messages)</option>
                            <option value="gemini">Google Gemini (streamGenerateContent)</option>
                          </select>
                        </div>
                      </div>

                      {/* Base URL + Live Endpoint Preview */}
                      <div className="space-y-1.5">
                        <FormFieldHeader
                          label="Base URL"
                          htmlFor="ai-profile-baseurl"
                          action={
                            <>
                              <button
                                type="button"
                                onClick={() => void handleCopyText('baseurl', activeProfile.baseUrl)}
                                title={isEn ? 'Copy Base URL' : '复制 Base URL'}
                                className="inline-flex h-5 items-center gap-1 rounded px-1.5 text-[10.5px] text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                              >
                                {copiedTarget === 'baseurl' ? (
                                  <Check className="h-3 w-3 text-sem-ok" strokeWidth={1.75} />
                                ) : (
                                  <Copy className="h-3 w-3" strokeWidth={1.75} />
                                )}
                                {t('common.copy')}
                              </button>
                              <button
                                type="button"
                                disabled={vaultLocked}
                                onClick={() => {
                                  if (vaultLocked) return;
                                  updateActiveProfile({
                                    baseUrl: DEFAULT_BASE_URL_BY_PROVIDER[activeProfile.provider],
                                  });
                                }}
                                title={
                                  vaultLocked
                                    ? isEn
                                      ? 'Unlock in Step 5 to reset Base URL'
                                      : '锁定状态下不可重置地址，请先在第 5 步解锁'
                                    : isEn
                                      ? 'Reset to default official endpoint for this protocol'
                                      : '重置为该协议默认官方地址'
                                }
                                className="inline-flex h-5 items-center gap-1 rounded px-1.5 text-[10.5px] text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                                {t('common.reset')}
                              </button>
                            </>
                          }
                        />
                        <input
                          id="ai-profile-baseurl"
                          data-testid="ai-setting-baseurl"
                          type="text"
                          inputMode="url"
                          spellCheck={false}
                          disabled={vaultLocked}
                          value={activeProfile.baseUrl}
                          onChange={(e) => {
                            if (vaultLocked) return;
                            updateActiveProfile({ baseUrl: e.target.value });
                          }}
                          placeholder="https://api.openai.com/v1"
                          className={cn(
                            getInputClassName(
                              !baseUrlValidation.ok && activeProfile.baseUrl.trim().length > 0,
                            ),
                            'font-mono',
                            vaultLocked && 'opacity-60 cursor-not-allowed',
                          )}
                        />
                        {!baseUrlValidation.ok && activeProfile.baseUrl.trim() ? (
                          <p className="text-[11px] text-sem-core">{baseUrlValidation.error}</p>
                        ) : (
                          <div className="rounded-md border border-border/80 bg-surface-subtle/40 px-2.5 py-1.5 space-y-1">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <span className="text-[10.5px] font-medium text-muted-foreground">
                                  {isEn ? 'Resolved Request URL:' : '最终请求地址：'}
                                </span>
                                <code
                                  data-testid="ai-setting-endpoint-preview"
                                  className="block break-all font-mono text-[11px] text-foreground"
                                >
                                  {endpointPreview ??
                                    (isEn
                                      ? 'Enter a valid Base URL and model ID'
                                      : '请填写有效的 Base URL 与模型名')}
                                </code>
                              </div>
                              {endpointPreview && (
                                <button
                                  type="button"
                                  onClick={() => void handleCopyText('endpoint', endpointPreview)}
                                  title={isEn ? 'Copy resolved request URL' : '复制最终请求地址'}
                                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded border border-border bg-surface px-1.5 text-[10.5px] text-muted-foreground hover:text-foreground cursor-pointer"
                                >
                                  {copiedTarget === 'endpoint' ? (
                                    <Check className="h-3 w-3 text-sem-ok" strokeWidth={1.75} />
                                  ) : (
                                    <Copy className="h-3 w-3" strokeWidth={1.75} />
                                  )}
                                  {t('common.copy')}
                                </button>
                              )}
                            </div>
                            <p className="text-[10.5px] text-muted-foreground">
                              {isEn ? (
                                <>
                                  Append <code className="font-mono text-foreground">#</code> to
                                  disable automatic path completion and send verbatim.
                                </>
                              ) : (
                                <>
                                  末尾加 <code className="font-mono text-foreground">#</code>{' '}
                                  可禁用自动路径补全，按原样直出。
                                </>
                              )}
                            </p>
                          </div>
                        )}
                      </div>

                      {/* Primary API Key + Multi-Key Pool (Deduplicated: Get API Key lives strictly in Provider Grid footer bar) */}
                      <div className="space-y-2">
                        <FormFieldHeader
                          label="API Key"
                          htmlFor="ai-profile-apikey"
                          action={
                            <div className="flex flex-wrap items-center gap-2">
                              {localEmptyKeyAllowed ? (
                                <span className="text-[11px] font-medium text-sem-ok">
                                  {isEn ? 'Optional for local server' : '本地服务可留空'}
                                </span>
                              ) : (
                                <span className="text-[11px] text-muted-foreground tabular-nums">
                                  {totalKeysCount > 1
                                    ? isEn
                                      ? `Key Pool: ${enabledKeysCount}/${totalKeysCount}`
                                      : `Key 池：${enabledKeysCount}/${totalKeysCount}`
                                    : enabledKeysCount === 1
                                      ? isEn
                                        ? 'Protected'
                                        : '已保护'
                                      : isEn
                                        ? 'Not set'
                                        : '未填写'}
                                </span>
                              )}
                            </div>
                          }
                        />
                        <WriteOnlySecretInput
                          testId="ai-setting-apikey"
                          summary={activeSecretSummary.primaryKey}
                          intent={activePrimaryKeyIntent}
                          onIntentChange={handlePrimaryKeyIntentChange}
                          onRequestUnlock={() => setActiveTab('transport')}
                          placeholder={
                            localEmptyKeyAllowed
                              ? isEn
                                ? 'Optional (no key needed for local model)'
                                : '可留空（本地模型无需密钥）'
                              : undefined
                          }
                        />
                        {!localEmptyKeyAllowed && (
                          <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                            {isEn
                              ? 'Key protection: once saved, raw plaintext is never displayed in the page again.'
                              : '密钥保护：保存后界面仅保留不可反查尾号，绝不再回显明文；建议创建带月度额度的专用子 Key。'}
                          </p>
                        )}

                        {/* Collapsible Multi-Key Rotation Pool */}
                        <div
                          data-testid="ai-multikey-pool"
                          className="rounded-lg border border-border bg-surface-subtle/30"
                        >
                          <button
                            type="button"
                            onClick={() => setMultiKeyPoolOpen((v) => !v)}
                            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-foreground hover:bg-surface-subtle/60 transition-colors cursor-pointer"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              {multiKeyPoolOpen ? (
                                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                              )}
                              <KeyRound className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                              <span>{isEn ? 'Multi-Key Rotation Pool' : '多 Key 轮询池'}</span>
                            </span>
                            <span className="text-[11px] font-normal text-muted-foreground tabular-nums">
                              {isEn
                                ? `${enabledKeysCount}/${totalKeysCount} enabled · auto-rotates on 401/429`
                                : `已启用 ${enabledKeysCount} / ${totalKeysCount}，401/429 自动轮换`}
                            </span>
                          </button>

                          {multiKeyPoolOpen && (
                            <div className="border-t border-border/80 px-3 py-2.5 space-y-2.5">
                              {vaultLocked ? (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sem-warn/40 bg-sem-warn-soft/35 px-3 py-2 text-xs">
                                  <span className="inline-flex items-center gap-1.5 text-foreground">
                                    <Lock className="h-3.5 w-3.5 text-sem-warn" strokeWidth={1.75} />
                                    {isEn
                                      ? 'Key pool is read-only while vault is locked.'
                                      : '访问密码锁定中，多 Key 池当前为只读状态，请先解锁再增删改。'}
                                  </span>
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    onClick={() => setActiveTab('transport')}
                                  >
                                    <Unlock className="h-3 w-3" strokeWidth={1.75} />
                                    {isEn ? 'Unlock' : '前往解锁'}
                                  </Button>
                                </div>
                              ) : (
                                <>
                                  {/* Batch paste & import */}
                                  <div className="space-y-1.5">
                                    <textarea
                                      rows={2}
                                      spellCheck={false}
                                      data-1p-ignore="true"
                                      data-testid="ai-multikey-batch-input"
                                      value={multiKeyInput}
                                      onChange={(e) => setMultiKeyInput(e.target.value)}
                                      placeholder={
                                        isEn
                                          ? 'Paste multiple API keys (comma or newline separated)...'
                                          : '批量粘贴多个新 API Key（支持逗号或换行分隔，保存后自动锁密）…'
                                      }
                                      className="w-full resize-y rounded-md border border-border bg-surface px-2.5 py-1.5 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                                    />
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[10.5px] text-muted-foreground">
                                        {isEn
                                          ? 'Requests round-robin through enabled keys and fail over on 401/429.'
                                          : '每次请求按轮询顺序分配已启用 Key，遇 401/429 自动切换下一把。'}
                                      </span>
                                      <Button
                                        type="button"
                                        size="xs"
                                        variant="outline"
                                        data-testid="ai-multikey-import-btn"
                                        disabled={!multiKeyInput.trim()}
                                        onClick={handleImportMultiKeys}
                                        className="h-7 shrink-0 px-2.5 text-[11px]"
                                      >
                                        <Plus className="h-3 w-3" strokeWidth={1.75} />
                                        {isEn ? 'Import to Pool' : '导入至 Key 池'}
                                      </Button>
                                    </div>
                                  </div>

                                  {/* Sanitized Write-Only Key Pool Entries */}
                                  {(() => {
                                    const poolRows = activeProfileSecretPatch?.apiKeys
                                      ? activeProfileSecretPatch.apiKeys.map((entry) => {
                                          const summaryMatch = activeSecretSummary.apiKeys.find(
                                            (k) => k.id === entry.id,
                                          );
                                          const preview =
                                            entry.intent.action === 'replace'
                                              ? `${maskApiKey(entry.intent.value)} (${isEn ? 'unsaved' : '待保存'})`
                                              : summaryMatch?.secret.maskedPreview || '••••';
                                          return {
                                            id: entry.id,
                                            label: entry.label,
                                            enabled: entry.enabled,
                                            preview,
                                          };
                                        })
                                      : activeSecretSummary.apiKeys.map((k) => ({
                                          id: k.id,
                                          label: k.label,
                                          enabled: k.enabled,
                                          preview: k.secret.maskedPreview || '••••',
                                        }));
                                    if (poolRows.length === 0) return null;
                                    return (
                                      <div className="space-y-1.5">
                                        {poolRows.map((entry) => (
                                          <div
                                            key={entry.id}
                                            data-testid={`ai-key-entry-${entry.id}`}
                                            className={cn(
                                              'flex flex-wrap items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs',
                                              entry.enabled
                                                ? 'border-border bg-surface'
                                                : 'border-border/60 bg-surface-subtle/40 opacity-65',
                                            )}
                                          >
                                            <LinearSwitch
                                              size="xs"
                                              checked={entry.enabled}
                                              onCheckedChange={(checked) =>
                                                handleToggleKeyEntry(entry.id, checked)
                                              }
                                              aria-label={
                                                isEn
                                                  ? `Enable or disable ${entry.label}`
                                                  : `启用或停用 ${entry.label}`
                                              }
                                            />
                                            <input
                                              type="text"
                                              value={entry.label}
                                              onChange={(e) =>
                                                handleRenameKeyEntry(entry.id, e.target.value)
                                              }
                                              aria-label={isEn ? 'Key label' : 'Key 标签'}
                                              className="h-7 w-28 rounded border border-border/80 bg-surface-subtle/40 px-2 text-xs text-foreground focus:border-primary focus:outline-none"
                                            />
                                            <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground">
                                              {entry.preview}
                                            </code>
                                            <button
                                              type="button"
                                              onClick={() => handleDeleteKeyEntry(entry.id)}
                                              aria-label={
                                                isEn ? `Remove ${entry.label}` : `删除 ${entry.label}`
                                              }
                                              title={isEn ? 'Remove key' : '移除此 Key'}
                                              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-sem-core-soft/60 hover:text-sem-core cursor-pointer"
                                            >
                                              <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                                            </button>
                                          </div>
                                        ))}
                                      </div>
                                    );
                                  })()}
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </section>

                    {/* Mandatory Step 1 Local Protection Password Gate when saving local cloud keys */}
                    {needsInlinePassphraseGate && (
                      <VaultPassphraseGate
                        passphrase={gatePass}
                        confirmPassphrase={gatePassConfirm}
                        onPassphraseChange={(v) => {
                          setGatePass(v);
                          setGateError(null);
                        }}
                        onConfirmChange={(v) => {
                          setGatePassConfirm(v);
                          setGateError(null);
                        }}
                        error={gateError}
                        isEn={isEn}
                      />
                    )}
                  </>
                )}

                {/* ================= TAB 2: 模型与参数 ================= */}
                {activeTab === 'models' && (
                  <>
                    {step2ReadyBanner && (
                      <div
                        data-testid="ai-step2-ready-banner"
                        className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-sem-ok/40 bg-sem-ok-soft/35 px-4 py-2.5 text-xs"
                      >
                        <span className="inline-flex items-center gap-2 text-foreground">
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-sem-ok" strokeWidth={1.75} />
                          <span>
                            {isEn
                              ? 'Recommended model is pre-selected — close now to start chatting, or switch models below.'
                              : '已选好推荐模型，现在关窗即可直接开聊；或下方换模型。'}
                          </span>
                        </span>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => onOpenChange(false)}
                        >
                          {isEn ? 'Start chatting' : '关窗去开聊'}
                        </Button>
                      </div>
                    )}
                    {/* Row B1: Default Model | Max Tokens (Pixel-Perfect Aligned) */}
                    <section className="rounded-xl border border-border bg-surface p-4 space-y-3.5">
                      <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 items-start">
                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Default Model' : '默认模型 (Model)'}
                            htmlFor="ai-profile-model"
                            action={
                              <button
                                type="button"
                                onClick={() => handleAddModelToCatalog(activeProfile.model)}
                                disabled={
                                  !activeProfile.model.trim() ||
                                  (activeProfile.models ?? []).some(
                                    (m) => m.id === activeProfile.model.trim(),
                                  )
                                }
                                className="inline-flex h-5 items-center gap-0.5 rounded px-1.5 text-[10.5px] text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-40 cursor-pointer"
                              >
                                <Plus className="h-3 w-3" strokeWidth={1.75} />
                                {isEn ? 'Add to List' : '加入列表'}
                              </button>
                            }
                          />
                          <input
                            id="ai-profile-model"
                            data-testid="ai-setting-model"
                            type="text"
                            value={activeProfile.model}
                            onChange={(e) => updateActiveProfile({ model: e.target.value })}
                            placeholder="gpt-4o-mini / deepseek-chat"
                            className={cn(getInputClassName(), 'font-mono')}
                          />
                        </div>

                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Max Output Tokens' : '最大回复 Token'}
                            htmlFor="ai-profile-maxtokens"
                            action={
                              <button
                                type="button"
                                data-testid="ai-setting-maxtokens-unlimited"
                                aria-pressed={isUnlimitedMaxTokens}
                                onClick={handleToggleUnlimitedMaxTokens}
                                className={cn(
                                  'inline-flex h-5 items-center gap-1 rounded border px-1.5 text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                                  isUnlimitedMaxTokens
                                    ? 'border-foreground/35 bg-surface-subtle text-foreground font-semibold'
                                    : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                                )}
                              >
                                <InfinityIcon className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                                {isEn ? 'Unlimited (-1)' : '不限 (-1)'}
                              </button>
                            }
                          />
                          <input
                            id="ai-profile-maxtokens"
                            data-testid="ai-setting-maxtokens"
                            type="number"
                            min={-1}
                            max={65536}
                            step={1}
                            value={maxTokensInput}
                            onChange={(e) => handleMaxTokensChange(e.target.value)}
                            onBlur={handleMaxTokensBlur}
                            className={cn(
                              getInputClassName(),
                              'font-mono tabular-nums',
                              isUnlimitedMaxTokens && 'bg-surface-subtle/50',
                            )}
                          />
                        </div>
                      </div>

                      {isUnlimitedMaxTokens && (
                        <div
                          data-testid="ai-setting-maxtokens-unlimited-hint"
                          className="flex items-center gap-1.5 rounded-md border border-border bg-surface-subtle/45 px-2.5 py-1.5 text-[11px] text-muted-foreground"
                        >
                          <InfinityIcon className="h-3.5 w-3.5 shrink-0 text-foreground" strokeWidth={1.75} />
                          <span>
                            {isEn
                              ? 'Unlimited: omits max_tokens so the model uses its native output ceiling (Anthropic defaults to 8192+).'
                              : '不限制（请求时省略 max_tokens，由模型按自身上限输出；Anthropic 自动兜底 8192+）'}
                          </span>
                        </div>
                      )}

                      {/* Row B2: Measured Effective Window + Collapsible Manual Context Window Override */}
                      {(() => {
                        const measuredCtx = (activeProfile.models ?? []).find(
                          (m) => m.id.trim() === activeProfile.model.trim(),
                        )?.contextWindow;
                        const effectiveLimit = inferModelContextLimit(
                          activeProfile.model,
                          activeProfile.contextWindowOverride,
                          measuredCtx,
                        );
                        const sourceLabel =
                          effectiveLimit.source === 'manual'
                            ? isEn
                              ? 'manual override'
                              : '手动覆盖'
                            : effectiveLimit.source === 'measured'
                              ? isEn
                                ? 'measured from API'
                                : '接口实测'
                              : isEn
                                ? 'auto inferred'
                                : '按名称推断';
                        return (
                          <div className="space-y-2.5">
                            <div className="flex h-9 items-center justify-between gap-2 rounded-md border border-border/75 bg-surface-subtle/35 px-3 text-xs">
                              <span className="inline-flex min-w-0 items-center gap-1.5 text-muted-foreground">
                                <Gauge className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                                <span className="truncate font-medium text-foreground">
                                  {isEn ? 'Context Window' : '当前生效窗口上限'} · {effectiveLimit.label}
                                </span>
                              </span>
                              <span
                                data-testid="ai-effective-context-limit"
                                data-limit-source={effectiveLimit.source}
                                className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums"
                              >
                                {formatCompactTokens(effectiveLimit.limitTokens)} ({sourceLabel})
                              </span>
                            </div>

                            <CollapsibleAdvancedSection
                              testId="ai-advanced-context-override"
                              title={
                                isEn
                                  ? 'Manual Context Window Override'
                                  : '手动覆盖上下文窗口上限（开发者参数）'
                              }
                              badge={activeProfile.contextWindowOverride != null ? formatCompactTokens(activeProfile.contextWindowOverride) : undefined}
                              description={
                                isEn
                                  ? 'Leave blank to use measured / auto-detected window without overriding turn depth budgets.'
                                  : '通常保持留空（拉取模型或测试连通后会自动记录实测上限，且不会绕过常规对话预算）。'
                              }
                            >
                              <div className="space-y-1.5">
                                <FormFieldHeader
                                  label={
                                    isEn
                                      ? 'Context Window Override (Tokens)'
                                      : '自定义窗口上限 (Token)'
                                  }
                                  htmlFor="ai-profile-context-window"
                                  action={
                                    activeProfile.contextWindowOverride != null ? (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          updateActiveProfile({ contextWindowOverride: null });
                                          setContextWindowInput('');
                                        }}
                                        className="inline-flex h-5 items-center rounded px-1.5 text-[10.5px] text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                                      >
                                        {isEn ? 'Clear override' : '清除覆盖'}
                                      </button>
                                    ) : null
                                  }
                                />
                                <input
                                  id="ai-profile-context-window"
                                  data-testid="ai-setting-context-window-override"
                                  type="number"
                                  min={1024}
                                  max={MAX_CONTEXT_WINDOW_TOKENS}
                                  step={1024}
                                  value={contextWindowInput}
                                  onChange={(e) => handleContextWindowChange(e.target.value)}
                                  onBlur={handleContextWindowBlur}
                                  placeholder={
                                    isEn
                                      ? 'Leave blank to auto-detect, e.g. 128000'
                                      : '留空则自动使用实测或推断上限，如 128000'
                                  }
                                  className={cn(getInputClassName(), 'font-mono tabular-nums')}
                                />
                              </div>
                            </CollapsibleAdvancedSection>
                          </div>
                        );
                      })()}

                      {/* Online Model Fetch + Grouped Collapsible Catalog */}
                      <div className="border-t border-border/80 pt-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-foreground">
                            {isEn
                              ? `Model Catalog (${(activeProfile.models ?? []).length})`
                              : `模型目录（${(activeProfile.models ?? []).length}）`}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <div className="relative">
                              <Search
                                className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground"
                                strokeWidth={1.75}
                              />
                              <input
                                type="text"
                                value={modelSearch}
                                onChange={(e) => setModelSearch(e.target.value)}
                                placeholder={isEn ? 'Filter models...' : '筛选模型…'}
                                className="h-7 w-36 rounded-md border border-border bg-surface pl-7 pr-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                              />
                            </div>
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              data-testid="ai-fetch-models-btn"
                              onClick={() => void handleFetchModels()}
                              className="h-7 px-2.5 text-[11px]"
                            >
                              {fetchingModels ? (
                                <>
                                  <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                                  {isEn ? 'Fetching...' : '拉取中…'}
                                </>
                              ) : (
                                <>
                                  <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                                  {isEn ? 'Fetch Models' : '拉取在线模型'}
                                </>
                              )}
                            </Button>
                          </div>
                        </div>

                        {fetchModelsFeedback && (
                          <div
                            className={cn(
                              'flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px]',
                              fetchModelsFeedback.ok
                                ? 'border-sem-ok/30 bg-sem-ok-soft/45 text-sem-ok'
                                : 'border-sem-core/30 bg-sem-core-soft/45 text-sem-core',
                            )}
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-1.5">
                              {fetchModelsFeedback.ok ? (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                              ) : (
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                              )}
                              <span className="min-w-0 flex-1 break-words">
                                {fetchModelsFeedback.message}
                              </span>
                            </div>
                            {!fetchModelsFeedback.ok && (
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                data-testid="ai-step2-return-step1-btn"
                                onClick={() => {
                                  setReturnedFromAuthError(true);
                                  setActiveTab('connection');
                                  handlePrimaryKeyIntentChange({ action: 'replace', value: '' });
                                }}
                                className="shrink-0"
                              >
                                <KeyRound className="h-3 w-3" strokeWidth={1.75} />
                                {isEn ? 'Back to Step 1 to fix key' : '返回第 1 步修改密钥'}
                              </Button>
                            )}
                          </div>
                        )}

                        {/* Quick add custom model ID */}
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={newModelIdInput}
                            onChange={(e) => setNewModelIdInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddModelToCatalog(newModelIdInput);
                              }
                            }}
                            placeholder={
                              isEn
                                ? 'Add a custom model ID (e.g. deepseek-ai/DeepSeek-V3.2)'
                                : '手动输入模型 ID 加入目录（如 deepseek-ai/DeepSeek-V3.2）'
                            }
                            className="h-8 min-w-0 flex-1 rounded-md border border-border bg-surface px-2.5 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                          />
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={!newModelIdInput.trim()}
                            onClick={() => handleAddModelToCatalog(newModelIdInput)}
                            className="h-8 shrink-0 px-2.5 text-xs"
                          >
                            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                            {isEn ? 'Add' : '添加'}
                          </Button>
                        </div>

                        {/* Grouped Collapsible List */}
                        <div className="max-h-52 overflow-y-auto sk-scroll-pane rounded-lg border border-border bg-surface-subtle/20 divide-y divide-border/70">
                          {groupedModels.length === 0 ? (
                            <div className="px-3 py-4 text-center text-xs text-muted-foreground">
                              {modelSearch
                                ? isEn
                                  ? 'No matching models'
                                  : '未筛选到匹配模型'
                                : isEn
                                  ? 'Catalog is empty. Click "Fetch Models" or add a model ID above.'
                                  : '目录为空，可点击「拉取在线模型」或手动添加'}
                            </div>
                          ) : (
                            groupedModels.map(([groupName, entries]) => {
                              const collapsed = Boolean(collapsedGroups[groupName]);
                              return (
                                <div key={groupName}>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCollapsedGroups((prev) => ({
                                        ...prev,
                                        [groupName]: !prev[groupName],
                                      }))
                                    }
                                    className="flex w-full items-center justify-between gap-2 bg-surface-subtle/50 px-2.5 py-1.5 text-left text-[11px] font-semibold text-foreground hover:bg-surface-subtle cursor-pointer"
                                  >
                                    <span className="inline-flex items-center gap-1">
                                      {collapsed ? (
                                        <ChevronRight className="h-3 w-3 text-muted-foreground" strokeWidth={1.75} />
                                      ) : (
                                        <ChevronDown className="h-3 w-3 text-muted-foreground" strokeWidth={1.75} />
                                      )}
                                      <span className="font-mono">{groupName}</span>
                                    </span>
                                    <span className="font-mono text-[10px] font-normal text-muted-foreground tabular-nums">
                                      {entries.length}
                                    </span>
                                  </button>

                                  {!collapsed && (
                                    <div className="divide-y divide-border/50">
                                      {entries.map((entry) => {
                                        const isCurrent = activeProfile.model.trim() === entry.id;
                                        const caps = entry.capabilities ?? [];
                                        return (
                                          <div
                                            key={entry.id}
                                            className={cn(
                                              'flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs transition-colors',
                                              isCurrent ? 'bg-surface' : 'hover:bg-surface/65',
                                            )}
                                          >
                                            <button
                                              type="button"
                                              onClick={() => handleSelectCatalogModel(entry.id)}
                                              className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
                                            >
                                              <span
                                                className={cn(
                                                  'h-1.5 w-1.5 shrink-0 rounded-full',
                                                  isCurrent ? 'bg-primary' : 'bg-transparent',
                                                )}
                                              />
                                              <span
                                                className={cn(
                                                  'truncate font-mono text-[11.5px]',
                                                  isCurrent
                                                    ? 'font-semibold text-foreground'
                                                    : 'text-foreground/85',
                                                )}
                                                title={entry.id}
                                              >
                                                {entry.id}
                                              </span>
                                            </button>

                                            <div className="flex shrink-0 items-center gap-1">
                                              {CAPABILITY_META.map(
                                                ({ key, labelZh, labelEn, Icon }) => {
                                                  const active = caps.includes(key);
                                                  const capLabel = isEn ? labelEn : labelZh;
                                                  return (
                                                    <button
                                                      key={key}
                                                      type="button"
                                                      onClick={() =>
                                                        handleToggleModelCapability(entry.id, key)
                                                      }
                                                      title={
                                                        isEn
                                                          ? `${capLabel} (click to toggle)`
                                                          : `${capLabel}（点击切换标记）`
                                                      }
                                                      aria-pressed={active}
                                                      className={cn(
                                                        'inline-flex h-5 w-5 items-center justify-center rounded border transition-colors cursor-pointer',
                                                        active
                                                          ? 'border-foreground/30 bg-surface-subtle text-foreground'
                                                          : 'border-transparent text-muted-foreground/35 hover:border-border hover:text-muted-foreground',
                                                      )}
                                                    >
                                                      <Icon className="h-3 w-3" strokeWidth={1.75} />
                                                    </button>
                                                  );
                                                },
                                              )}
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  handleRemoveModelFromCatalog(entry.id)
                                                }
                                                title={isEn ? 'Remove from catalog' : '从目录移除'}
                                                aria-label={
                                                  isEn
                                                    ? `Remove model ${entry.id}`
                                                    : `移除模型 ${entry.id}`
                                                }
                                                className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-sem-core-soft/60 hover:text-sem-core cursor-pointer"
                                              >
                                                <X className="h-3 w-3" strokeWidth={1.75} />
                                              </button>
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>
                    </section>

                    {/* Opt-in Sampling Parameters (Collapsed in Standard Mode) */}
                    <CollapsibleAdvancedSection
                      testId="ai-advanced-sampling"
                      title={
                        isEn
                          ? 'Sampling Parameters (Temperature / Top-P / Penalties)'
                          : '采样参数微调（温度 / Top-P / 重复惩罚）'
                      }
                      description={
                        isEn
                          ? 'Disabled fields are omitted so reasoning models never error on unsupported sampling params.'
                          : '默认全部由模型自动决定，仅在需要微调创造性或输出风格时展开调整。'
                      }
                    >
                      {/* Row B2: Temperature | Top-P */}
                      <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 items-start">
                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Temperature' : '温度 (Temperature)'}
                            htmlFor="ai-profile-temp"
                            action={
                              <>
                                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                  {activeProfile.temperatureEnabled
                                    ? activeProfile.temperature.toFixed(2)
                                    : isEn
                                      ? 'Model default'
                                      : '模型默认'}
                                </span>
                                <LinearSwitch
                                  size="xs"
                                  data-testid="ai-setting-temp-toggle"
                                  checked={activeProfile.temperatureEnabled}
                                  onCheckedChange={(checked) =>
                                    updateActiveProfile({ temperatureEnabled: checked })
                                  }
                                  aria-label={
                                    isEn ? 'Enable custom temperature' : '启用自定义温度'
                                  }
                                />
                              </>
                            }
                          />
                          <div className="flex h-9 items-center rounded-md border border-border bg-surface-subtle/35 px-3">
                            {activeProfile.temperatureEnabled ? (
                              <input
                                id="ai-profile-temp"
                                type="range"
                                min={0}
                                max={2}
                                step={0.05}
                                value={activeProfile.temperature}
                                onChange={(e) =>
                                  updateActiveProfile({ temperature: Number(e.target.value) })
                                }
                                className="w-full accent-primary cursor-pointer"
                              />
                            ) : (
                              <span className="truncate text-[11px] text-muted-foreground">
                                {isEn
                                  ? 'Use model default temperature (omitted)'
                                  : '使用模型默认温度（请求不传）'}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label="Top-P"
                            htmlFor="ai-profile-topp"
                            action={
                              <>
                                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                  {activeProfile.topPEnabled
                                    ? activeProfile.topP.toFixed(2)
                                    : isEn
                                      ? 'Model default'
                                      : '模型默认'}
                                </span>
                                <LinearSwitch
                                  size="xs"
                                  data-testid="ai-setting-topp-toggle"
                                  checked={activeProfile.topPEnabled}
                                  onCheckedChange={(checked) =>
                                    updateActiveProfile({ topPEnabled: checked })
                                  }
                                  aria-label={isEn ? 'Enable custom Top-P' : '启用自定义 Top-P'}
                                />
                              </>
                            }
                          />
                          <div className="flex h-9 items-center rounded-md border border-border bg-surface-subtle/35 px-3">
                            {activeProfile.topPEnabled ? (
                              <input
                                id="ai-profile-topp"
                                type="range"
                                min={0}
                                max={1}
                                step={0.05}
                                value={activeProfile.topP}
                                onChange={(e) =>
                                  updateActiveProfile({ topP: Number(e.target.value) })
                                }
                                className="w-full accent-primary cursor-pointer"
                              />
                            ) : (
                              <span className="truncate text-[11px] text-muted-foreground">
                                {isEn
                                  ? 'Use model default Top-P (omitted)'
                                  : '使用模型默认 Top-P（请求不传）'}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Row B3: Frequency Penalty | Presence Penalty */}
                      <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 items-start">
                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Frequency Penalty' : '频率惩罚 (Frequency Penalty)'}
                            htmlFor="ai-profile-freq"
                            action={
                              <>
                                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                  {activeProfile.frequencyPenaltyEnabled
                                    ? activeProfile.frequencyPenalty.toFixed(1)
                                    : isEn
                                      ? 'Model default'
                                      : '模型默认'}
                                </span>
                                <LinearSwitch
                                  size="xs"
                                  checked={activeProfile.frequencyPenaltyEnabled}
                                  onCheckedChange={(checked) =>
                                    updateActiveProfile({ frequencyPenaltyEnabled: checked })
                                  }
                                  aria-label={isEn ? 'Enable frequency penalty' : '启用频率惩罚'}
                                />
                              </>
                            }
                          />
                          <div className="flex h-9 items-center rounded-md border border-border bg-surface-subtle/35 px-3">
                            {activeProfile.frequencyPenaltyEnabled ? (
                              <input
                                id="ai-profile-freq"
                                type="range"
                                min={-2}
                                max={2}
                                step={0.1}
                                value={activeProfile.frequencyPenalty}
                                onChange={(e) =>
                                  updateActiveProfile({
                                    frequencyPenalty: Number(e.target.value),
                                  })
                                }
                                className="w-full accent-primary cursor-pointer"
                              />
                            ) : (
                              <span className="truncate text-[11px] text-muted-foreground">
                                {isEn
                                  ? 'Use model default frequency penalty (omitted)'
                                  : '使用模型默认频率惩罚（请求不传）'}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Presence Penalty' : '存在惩罚 (Presence Penalty)'}
                            htmlFor="ai-profile-pres"
                            action={
                              <>
                                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                  {activeProfile.presencePenaltyEnabled
                                    ? activeProfile.presencePenalty.toFixed(1)
                                    : isEn
                                      ? 'Model default'
                                      : '模型默认'}
                                </span>
                                <LinearSwitch
                                  size="xs"
                                  checked={activeProfile.presencePenaltyEnabled}
                                  onCheckedChange={(checked) =>
                                    updateActiveProfile({ presencePenaltyEnabled: checked })
                                  }
                                  aria-label={isEn ? 'Enable presence penalty' : '启用存在惩罚'}
                                />
                              </>
                            }
                          />
                          <div className="flex h-9 items-center rounded-md border border-border bg-surface-subtle/35 px-3">
                            {activeProfile.presencePenaltyEnabled ? (
                              <input
                                id="ai-profile-pres"
                                type="range"
                                min={-2}
                                max={2}
                                step={0.1}
                                value={activeProfile.presencePenalty}
                                onChange={(e) =>
                                  updateActiveProfile({
                                    presencePenalty: Number(e.target.value),
                                  })
                                }
                                className="w-full accent-primary cursor-pointer"
                              />
                            ) : (
                              <span className="truncate text-[11px] text-muted-foreground">
                                {isEn
                                  ? 'Use model default presence penalty (omitted)'
                                  : '使用模型默认存在惩罚（请求不传）'}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* System Prompt Addon */}
                      <div className="space-y-1.5 pt-1">
                        <FormFieldHeader
                          label={isEn ? 'System Prompt Addon (optional)' : '补充系统提示词（可选）'}
                          htmlFor="ai-profile-addon"
                        />
                        <textarea
                          id="ai-profile-addon"
                          rows={2}
                          value={activeProfile.systemAddon}
                          onChange={(e) => updateActiveProfile({ systemAddon: e.target.value })}
                          placeholder={
                            isEn
                              ? 'e.g. Prefer everyday analogies for abstract formulas; keep replies concise...'
                              : '例如：优先用生活类比解释抽象公式；回答尽量控制在 300 字以内…'
                          }
                          className="w-full resize-y rounded-md border border-border bg-surface px-2.5 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                        />
                      </div>
                    </CollapsibleAdvancedSection>
                  </>
                )}

                {/* ================= TAB 3: 思考与扩展 ================= */}
                {activeTab === 'thinking' && (
                  <>
                    {/* Thinking Mode & Aligned 2-Col Thinking Budget / Reasoning Effort */}
                    <section className="rounded-xl border border-border bg-surface p-4 space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                          <Brain className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                          {isEn ? 'Thinking Mode & Reasoning Effort' : '思考模式与推理强度'}
                        </span>
                        <SegmentedControl<AiThinkingMode>
                          items={[
                            {
                              id: 'default',
                              label: isEn ? 'Default' : '默认',
                              'data-testid': 'ai-setting-thinking-mode-default',
                            },
                            {
                              id: 'enabled',
                              label: isEn ? 'Enabled' : '开启思考',
                              'data-testid': 'ai-setting-thinking-mode-enabled',
                            },
                            {
                              id: 'disabled',
                              label: isEn ? 'Disabled' : '关闭思考',
                              'data-testid': 'ai-setting-thinking-mode-disabled',
                            },
                          ]}
                          value={activeProfile.thinkingMode}
                          onChange={(mode) => updateActiveProfile({ thinkingMode: mode })}
                          ariaLabel={isEn ? 'Thinking mode' : '思考模式'}
                          data-testid="ai-setting-thinking-mode"
                          size="sm"
                        />
                      </div>

                      {activeProfile.thinkingMode !== 'disabled' && (
                        <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 items-start">
                          {/* Left Col: thinking_budget */}
                          <div
                            className={cn(
                              'space-y-1.5',
                              !supportsReasoningEffort && 'sm:col-span-2',
                            )}
                          >
                            <FormFieldHeader
                              htmlFor="ai-profile-thinking-budget"
                              label={
                                <>
                                  {isEn ? 'Thinking Budget' : '思考预算'} (
                                  <code className="font-mono text-[11px]">thinking_budget</code>)
                                </>
                              }
                            />
                            <input
                              id="ai-profile-thinking-budget"
                              data-testid="ai-setting-thinking-budget"
                              type="number"
                              min={128}
                              max={65536}
                              step={128}
                              value={thinkingBudgetInput}
                              onChange={(e) => handleThinkingBudgetChange(e.target.value)}
                              onBlur={handleThinkingBudgetBlur}
                              placeholder={
                                isEn
                                  ? 'Blank for model default (128-65536)'
                                  : '留空由模型决定（128–65536）'
                              }
                              className={cn(getInputClassName(), 'font-mono tabular-nums')}
                            />
                            <div className="flex min-h-7 flex-wrap items-center gap-1">
                              {(
                                [
                                  [null, isEn ? 'Default' : '默认'],
                                  [1024, isEn ? 'Low 1024' : '低 1024'],
                                  [4096, isEn ? 'Med 4096' : '中 4096'],
                                  [16384, isEn ? 'High 16384' : '高 16384'],
                                ] as Array<[number | null, string]>
                              ).map(([budgetVal, label]) => {
                                const selected = activeProfile.thinkingBudget === budgetVal;
                                return (
                                  <button
                                    key={label}
                                    type="button"
                                    data-testid={
                                      budgetVal == null
                                        ? 'ai-setting-thinking-budget-default'
                                        : `ai-setting-thinking-budget-${budgetVal}`
                                    }
                                    onClick={() => updateActiveProfile({ thinkingBudget: budgetVal })}
                                    className={cn(
                                      'h-6 rounded-md border px-2 text-[11px] transition-colors cursor-pointer whitespace-nowrap',
                                      selected
                                        ? 'border-foreground/35 bg-surface-subtle font-semibold text-foreground'
                                        : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                                    )}
                                  >
                                    {label}
                                  </button>
                                );
                              })}
                            </div>
                            <p className="text-[11px] leading-4 text-muted-foreground">
                              {isEn
                                ? 'Supported by SiliconFlow DeepSeek, Gemini, and Anthropic Claude.'
                                : '适配硅基流动 DeepSeek 1214 / V3.2、Gemini 与 Anthropic Claude。'}
                            </p>
                          </div>

                          {/* Right Col: Tactile EffortVisualSlider */}
                          {supportsReasoningEffort && (
                            <div className="space-y-2">
                              <FormFieldHeader
                                label={
                                  <>
                                    {isEn ? 'Reasoning Effort' : '推理强度'} (
                                    <code className="font-mono text-[11px]">reasoning_effort</code>)
                                  </>
                                }
                              />
                              <EffortVisualSlider
                                testId="ai-setting-reasoning-effort"
                                value={activeProfile.reasoningEffort}
                                hideHeader
                                onChange={(nextEffort) =>
                                  updateActiveProfile({ reasoningEffort: nextEffort })
                                }
                              />
                              <p className="text-[11px] leading-4 text-muted-foreground">
                                {isEn
                                  ? 'For OpenAI o-series / GPT-5 and compatible gateways supporting reasoning_effort.'
                                  : '适配 OpenAI o 系列 / GPT-5 与支持 reasoning_effort 的兼容网关（支持点击或拖拽滑块）。'}
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </section>

                    {/* Prompt Caching & Usage Telemetry */}
                    <section className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                        <Zap className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                        <span>
                          {isEn ? 'Prompt Prefix Caching & Usage Telemetry' : '提示词前缀缓存与用量实采'}
                        </span>
                      </div>

                      {activeProfile.provider === 'anthropic' ? (
                        <div className="flex items-start justify-between gap-3 pt-0.5">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <label
                              htmlFor="ai-setting-anthropic-cache"
                              className="block text-xs font-medium text-foreground cursor-pointer"
                            >
                              {isEn
                                ? 'Enable Anthropic Explicit Prompt Caching (cache_control: ephemeral)'
                                : '启用 Anthropic 显式提示词缓存 (cache_control: ephemeral)'}
                            </label>
                            <p className="text-[11px] leading-relaxed text-muted-foreground">
                              {isEn ? (
                                <>
                                  Attaches{' '}
                                  <code className="font-mono">cache_control: ephemeral</code> to
                                  static system prompts and stable history prefixes, and reads{' '}
                                  <code className="font-mono">cache_read_input_tokens</code>.
                                </>
                              ) : (
                                <>
                                  开启后将在静态系统提示与稳定历史前缀附加{' '}
                                  <code className="font-mono">cache_control: ephemeral</code>，并解析{' '}
                                  <code className="font-mono">cache_read_input_tokens</code>。
                                </>
                              )}
                            </p>
                          </div>
                          <LinearSwitch
                            id="ai-setting-anthropic-cache"
                            size="sm"
                            data-testid="ai-setting-anthropic-prompt-cache"
                            checked={Boolean(activeProfile.enableAnthropicPromptCache)}
                            onCheckedChange={(checked) =>
                              updateActiveProfile({ enableAnthropicPromptCache: checked })
                            }
                            aria-label={
                              isEn
                                ? 'Enable Anthropic explicit prompt caching'
                                : '启用 Anthropic 显式提示词缓存'
                            }
                          />
                        </div>
                      ) : activeProfile.provider === 'gemini' ? (
                        <p
                          data-testid="ai-setting-cache-helper-note"
                          className="rounded-md border border-border/80 bg-surface-subtle/40 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground"
                        >
                          {isEn ? (
                            <>
                              Google Gemini streams automatically report{' '}
                              <code className="font-mono">
                                usageMetadata.cachedContentTokenCount
                              </code>{' '}
                              into the context monitor with no extra configuration.
                            </>
                          ) : (
                            <>
                              Google Gemini 流式响应将自动解析{' '}
                              <code className="font-mono">
                                usageMetadata.cachedContentTokenCount
                              </code>{' '}
                              并计入上下文监控面板，无需额外手动参数。
                            </>
                          )}
                        </p>
                      ) : (
                        <p
                          data-testid="ai-setting-cache-helper-note"
                          className="rounded-md border border-border/80 bg-surface-subtle/40 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground"
                        >
                          {isEn ? (
                            <>
                              OpenAI-compatible endpoints automatically enable{' '}
                              <code className="font-mono">stream_options.include_usage</code> for
                              real token and cache-hit telemetry (auto-strips on HTTP 400 for legacy
                              gateways).
                            </>
                          ) : (
                            <>
                              OpenAI / DeepSeek / SiliconFlow 兼容接口已默认启用{' '}
                              <code className="font-mono">stream_options.include_usage</code>{' '}
                              实采真实 Token 与缓存命中率（若旧网关返回 HTTP 400 将自动剥离自愈）；SiliconFlow DeepSeek 前缀缓存默认自动生效，无需额外参数。
                            </>
                          )}
                        </p>
                      )}
                    </section>

                    {/* Custom Headers (Write-Only Sensitive Headers + Non-Sensitive JSON) & Extra Body JSON */}
                    <CollapsibleAdvancedSection
                      testId="ai-advanced-headers-extrabody"
                      title={
                        isEn
                          ? 'Custom HTTP Headers & Extra Request Body'
                          : '自定义请求头与额外参数（开发者选项）'
                      }
                      badge={
                        activeSecretSummary.customHeaders.hasSensitive ||
                        activeProfile.customHeadersJson.trim() ||
                        activeProfile.extraBodyJson.trim()
                          ? isEn
                            ? 'Configured'
                            : '已配置'
                          : undefined
                      }
                      description={
                        isEn
                          ? 'Sensitive auth headers (Authorization / Token / Key / Secret) are hidden after saving and encrypted locally.'
                          : '鉴权类请求头（含 Auth / Token / Key / Secret）自动享受保存后防反查与本地加密保护，不会明文回显。'
                      }
                    >
                      {/* Slot 6: Write-Only Sensitive Custom Headers */}
                      <div className="space-y-2 rounded-lg border border-border bg-surface p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                            <KeyRound className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                            {isEn
                              ? 'Sensitive Auth Headers (Hidden After Save)'
                              : '敏感鉴权请求头（保存后防反查保护）'}
                          </span>
                          <span className="text-[10.5px] text-muted-foreground">
                            /auth|key|token|secret|signature|bearer/i
                          </span>
                        </div>

                        {vaultLocked && activeSecretSummary.customHeaders.lockedEncrypted ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-sem-warn/40 bg-sem-warn-soft/35 px-2.5 py-1.5 text-xs">
                            <span className="inline-flex items-center gap-1.5 text-foreground">
                              <Lock className="h-3.5 w-3.5 text-sem-warn" strokeWidth={1.75} />
                              {isEn
                                ? 'Encrypted custom headers are locked.'
                                : '加密的自定义请求头已锁定，解锁后可管理。'}
                            </span>
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              onClick={() => setActiveTab('transport')}
                            >
                              {isEn ? 'Unlock' : '前往解锁'}
                            </Button>
                          </div>
                        ) : (
                          <>
                            {(() => {
                              const persistedSens = activeSecretSummary.customHeaders.entries.filter(
                                (e) => e.sensitive,
                              );
                              const pendingSensPatches =
                                activeProfileSecretPatch?.customHeaders?.sensitivePatches ?? {};
                              const allSensKeys = Array.from(
                                new Set([
                                  ...persistedSens.map((e) => e.key),
                                  ...Object.keys(pendingSensPatches),
                                ]),
                              );
                              if (allSensKeys.length === 0) return null;
                              return (
                                <div className="space-y-2">
                                  {allSensKeys.map((hKey) => {
                                    const persisted = persistedSens.find((e) => e.key === hKey);
                                    const summary: SecretSlotSummary = persisted
                                      ? {
                                          status: vaultLocked ? 'vault_locked' : 'persisted_locked',
                                          maskedPreview: persisted.maskedValue || '••••',
                                          tailHint: persisted.tailHint || '',
                                          length: 12,
                                        }
                                      : { status: 'empty', maskedPreview: '', tailHint: '', length: 0 };
                                    const intent: SecretSlotIntent = pendingSensPatches[hKey] ?? {
                                      action: 'keep',
                                    };
                                    return (
                                      <div key={hKey} className="space-y-1">
                                        <span className="font-mono text-[11px] font-medium text-foreground">
                                          {hKey}
                                        </span>
                                        <WriteOnlySecretInput
                                          testId={`ai-setting-sensitive-header-${hKey}`}
                                          summary={summary}
                                          intent={intent}
                                          onIntentChange={(next) =>
                                            handleSensitiveHeaderIntentChange(hKey, next)
                                          }
                                          onRequestUnlock={() => setActiveTab('transport')}
                                          compact
                                          placeholder="Bearer ..."
                                        />
                                      </div>
                                    );
                                  })}
                                </div>
                              );
                            })()}

                            {!vaultLocked && (
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1.4fr_auto] pt-1">
                                <input
                                  type="text"
                                  data-testid="ai-sensitive-header-name-input"
                                  value={newSensitiveHeaderName}
                                  onChange={(e) => setNewSensitiveHeaderName(e.target.value)}
                                  placeholder="X-Gateway-Token"
                                  className={cn(getInputClassName(), 'font-mono')}
                                />
                                <input
                                  type="password"
                                  autoComplete="new-password"
                                  data-1p-ignore="true"
                                  data-testid="ai-sensitive-header-value-input"
                                  value={newSensitiveHeaderValue}
                                  onChange={(e) => setNewSensitiveHeaderValue(e.target.value)}
                                  placeholder={isEn ? 'Secret value...' : '鉴权密钥值（保存后不可反查）'}
                                  className={cn(getInputClassName(), 'font-mono')}
                                />
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  data-testid="ai-sensitive-header-add-btn"
                                  disabled={!newSensitiveHeaderName.trim() || !newSensitiveHeaderValue.trim()}
                                  onClick={handleAddSensitiveHeader}
                                >
                                  <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                                  {isEn ? 'Add' : '添加'}
                                </Button>
                              </div>
                            )}
                          </>
                        )}
                      </div>

                      {/* Ordinary Non-Sensitive Custom Headers JSON */}
                      <div className="space-y-1.5">
                        <FormFieldHeader
                          label={
                            <span className="inline-flex items-center gap-1.5">
                              <Code2 className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                              <span>
                                {isEn ? 'Ordinary Custom Headers' : '普通自定义请求头'} (JSON)
                              </span>
                            </span>
                          }
                          htmlFor="ai-profile-custom-headers"
                          action={
                            activeProfile.customHeadersJson.trim() ? (
                              <Badge variant={customHeadersValidation.ok ? 'default' : 'core'}>
                                {customHeadersValidation.ok
                                  ? isEn
                                    ? 'Valid'
                                    : '已配置'
                                  : isEn
                                    ? 'Invalid JSON'
                                    : 'JSON 语法错误'}
                              </Badge>
                            ) : null
                          }
                        />
                        <textarea
                          id="ai-profile-custom-headers"
                          data-testid="ai-setting-custom-headers"
                          rows={2}
                          spellCheck={false}
                          value={activeProfile.customHeadersJson}
                          onChange={(e) =>
                            updateActiveProfile({ customHeadersJson: e.target.value })
                          }
                          placeholder='{"X-Title": "ScholarKit"}'
                          className={cn(
                            'w-full resize-y rounded-md border bg-surface px-2.5 py-2 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:outline-none',
                            !customHeadersValidation.ok
                              ? 'border-sem-core focus:border-sem-core'
                              : 'border-border focus:border-primary',
                          )}
                        />
                        {!customHeadersValidation.ok && (
                          <p
                            data-testid="ai-setting-custom-headers-error"
                            className="text-[11px] text-sem-core"
                          >
                            {customHeadersValidation.error}
                          </p>
                        )}
                      </div>

                      {/* Extra Body JSON */}
                      <div className="space-y-1.5 border-t border-border/70 pt-3">
                        <FormFieldHeader
                          label={
                            <span className="inline-flex items-center gap-1.5">
                              <Code2 className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                              <span>
                                {isEn ? 'Extra Request Body' : '自定义请求体参数'} (
                                <code className="font-mono text-[11px]">extra_body</code> JSON)
                              </span>
                            </span>
                          }
                          htmlFor="ai-profile-extrabody"
                          action={
                            activeProfile.extraBodyJson.trim() ? (
                              <Badge variant={extraBodyValidation.ok ? 'default' : 'core'}>
                                {extraBodyValidation.ok
                                  ? isEn
                                    ? 'Configured'
                                    : '已配置'
                                  : isEn
                                    ? 'Invalid JSON'
                                    : 'JSON 语法错误'}
                              </Badge>
                            ) : null
                          }
                        />
                        <textarea
                          id="ai-profile-extrabody"
                          data-testid="ai-setting-extrabody"
                          rows={2}
                          spellCheck={false}
                          value={activeProfile.extraBodyJson}
                          onChange={(e) => updateActiveProfile({ extraBodyJson: e.target.value })}
                          placeholder='{"seed": 42}'
                          className={cn(
                            'w-full resize-y rounded-md border bg-surface px-2.5 py-2 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:outline-none',
                            !extraBodyValidation.ok
                              ? 'border-sem-core focus:border-sem-core'
                              : 'border-border focus:border-primary',
                          )}
                        />
                        {!extraBodyValidation.ok && (
                          <p
                            data-testid="ai-setting-extrabody-error"
                            className="text-[11px] text-sem-core"
                          >
                            {extraBodyValidation.error}
                          </p>
                        )}
                      </div>
                    </CollapsibleAdvancedSection>
                  </>
                )}

                {/* ================= TAB 5: 传输与密码安全 ================= */}
                {activeTab === 'transport' && (
                  <div className="flex flex-col gap-5">
                    {/* Transport Reliability & Failover (Collapsed in Standard Mode) */}
                    <CollapsibleAdvancedSection
                      testId="ai-advanced-transport"
                      title={isEn ? 'Transport Reliability & Failover' : '传输可靠性与故障切换'}
                      description={
                        isEn
                          ? 'Configure streaming, timeout, retries, and automatic fallback provider/model.'
                          : '配置流式输出、超时时间、自动重试与故障降级备用渠道。'
                      }
                    >

                      {/* Row T1: Stream Enabled | Timeout Sec */}
                      <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 items-start">
                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Streaming Output (SSE)' : '流式输出 (SSE Stream)'}
                          />
                          <div className="flex h-9 items-center justify-between rounded-md border border-border bg-surface-subtle/35 px-3">
                            <span className="text-xs text-foreground">
                              {activeProfile.streamEnabled
                                ? isEn
                                  ? 'Token-by-token stream (recommended)'
                                  : '逐字流式返回（推荐）'
                                : isEn
                                  ? 'Wait for full JSON response'
                                  : '等待完整 JSON 返回'}
                            </span>
                            <LinearSwitch
                              size="sm"
                              data-testid="ai-setting-stream-enabled"
                              checked={activeProfile.streamEnabled}
                              onCheckedChange={(checked) =>
                                updateActiveProfile({ streamEnabled: checked })
                              }
                              aria-label={isEn ? 'Enable streaming output' : '开启流式输出'}
                            />
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={
                              isEn ? 'Request Timeout (sec, 10-180)' : '请求超时 (秒，10–180)'
                            }
                            htmlFor="ai-profile-timeout"
                          />
                          <input
                            id="ai-profile-timeout"
                            data-testid="ai-setting-timeout"
                            type="number"
                            min={10}
                            max={180}
                            step={5}
                            value={timeoutSecInput}
                            onChange={(e) => handleTimeoutSecChange(e.target.value)}
                            onBlur={handleTimeoutSecBlur}
                            className={cn(getInputClassName(), 'font-mono tabular-nums')}
                          />
                        </div>
                      </div>

                      {/* Row T2: Retry Count | Fallback Hint */}
                      <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 items-start">
                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={
                              isEn ? 'Pre-First-Token Auto Retries' : '首字前自动重试次数'
                            }
                            htmlFor="ai-profile-retry"
                          />
                          <select
                            id="ai-profile-retry"
                            data-testid="ai-setting-retry"
                            value={String(activeProfile.retryCount)}
                            onChange={(e) =>
                              updateActiveProfile({ retryCount: Number(e.target.value) })
                            }
                            className={getInputClassName()}
                          >
                            <option value="0">{isEn ? '0 (no retry)' : '0 次（不重试）'}</option>
                            <option value="1">{isEn ? '1 retry' : '1 次'}</option>
                            <option value="2">
                              {isEn ? '2 retries (recommended)' : '2 次（推荐）'}
                            </option>
                            <option value="3">{isEn ? '3 retries' : '3 次'}</option>
                          </select>
                        </div>

                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Failover Safety Guard' : '容错保护机制'}
                          />
                          <div className="flex h-9 items-center rounded-md border border-border/75 bg-surface-subtle/35 px-3 text-[11px] text-muted-foreground">
                            {isEn
                              ? 'Retries and rotations only happen before the first token arrives.'
                              : '仅在尚未输出首字时重试/轮换，已输出内容绝不重复覆写。'}
                          </div>
                        </div>
                      </div>

                      {/* Row T3: Fallback Profile (with Empty-State Guidance + Quick Add) | Fallback Model */}
                      <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 items-start">
                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Fallback Profile' : '故障降级备用渠道'}
                            htmlFor="ai-profile-fallback-profile"
                          />
                          {otherProfiles.length === 0 ? (
                            <div
                              data-testid="ai-fallback-empty-guidance"
                              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-border bg-surface-subtle/40 px-2.5 py-2 text-[11px] text-muted-foreground"
                            >
                              <span>
                                {isEn
                                  ? 'Only 1 profile configured. Add a 2nd provider to enable automatic failover.'
                                  : '当前仅有 1 个配置，添加第 2 个备用服务商即可启用故障切换。'}
                              </span>
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                data-testid="ai-fallback-quick-add-btn"
                                onClick={() => {
                                  setPresetCreateMode(true);
                                  setActiveTab('connection');
                                }}
                              >
                                <Plus className="h-3 w-3" strokeWidth={1.75} />
                                {isEn ? '+ Add Backup Provider' : '+ 新增备用渠道'}
                              </Button>
                            </div>
                          ) : (
                            <select
                              id="ai-profile-fallback-profile"
                              data-testid="ai-setting-fallback-profile"
                              value={activeProfile.fallbackProfileId ?? ''}
                              onChange={(e) =>
                                updateActiveProfile({
                                  fallbackProfileId: e.target.value || null,
                                })
                              }
                              className={getInputClassName()}
                            >
                              <option value="">
                                {isEn ? 'Disabled (no cross-profile failover)' : '不启用跨渠道降级'}
                              </option>
                              {otherProfiles.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {isEn ? `${p.name} (${p.model})` : `${p.name}（${p.model}）`}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>

                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={
                              isEn ? 'Same-Profile Fallback Model (optional)' : '同渠道备用模型（可选）'
                            }
                            htmlFor="ai-profile-fallback-model"
                          />
                          <input
                            id="ai-profile-fallback-model"
                            data-testid="ai-setting-fallback-model"
                            type="text"
                            value={activeProfile.fallbackModel ?? ''}
                            onChange={(e) =>
                              updateActiveProfile({
                                fallbackModel: e.target.value.trim() ? e.target.value : null,
                              })
                            }
                            placeholder={
                              isEn
                                ? 'e.g. gpt-4o-mini (used if primary model fails)'
                                : '例如：gpt-4o-mini（主渠道失败时降级）'
                            }
                            className={cn(getInputClassName(), 'font-mono')}
                          />
                        </div>
                      </div>
                    </CollapsibleAdvancedSection>

                    {/* Context Depth & Personal Memory */}
                    <section className="rounded-xl border border-border bg-surface p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                          <Layers className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                          {isEn ? 'Context Depth' : '上下文深度'}
                        </span>
                        <SegmentedControl<AiContextDepth>
                          items={[
                            {
                              id: 'compact',
                              label: isEn ? 'Compact 5k' : '精简 5k',
                              'data-testid': 'ai-setting-context-depth-compact',
                            },
                            {
                              id: 'standard',
                              label: isEn ? 'Standard 9.5k' : '标准 9.5k',
                              'data-testid': 'ai-setting-context-depth-standard',
                            },
                            {
                              id: 'deep',
                              label: isEn ? 'Deep 15.5k' : '深度 15.5k',
                              'data-testid': 'ai-setting-context-depth-deep',
                            },
                          ]}
                          value={draft.contextDepth}
                          onChange={(depth) =>
                            setDraft((prev) => ({ ...prev, contextDepth: depth }))
                          }
                          ariaLabel={isEn ? 'Context depth' : '上下文深度'}
                          data-testid="ai-setting-context-depth"
                          size="sm"
                        />
                      </div>
                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        {isEn
                          ? 'Controls per-turn course RAG budget and multi-turn history window; already-delivered concepts are automatically deduplicated.'
                          : '控制每轮注入的课程笔记 RAG 预算与多轮历史窗口长度；已发送知识点会自动启用窗口增量去重。'}
                      </p>

                      <div className="flex items-start justify-between gap-3 border-t border-border/75 pt-3">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                            <Bookmark className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                            {isEn ? 'Auto-Inject Personal Memory Bank' : '自动注入个人记忆库'}
                          </div>
                          <p className="text-[11px] leading-relaxed text-muted-foreground">
                            {isEn
                              ? 'Includes concept annotations and enabled personal memory cards, and auto-cools misconceptions once mastered at Lv4+ with no unresolved errors.'
                              : '结合知识点批注与已启用的个人记忆卡，并在关联知识点达 Lv4+ 且无未攻克错题时自动冷却易错记忆。'}
                          </p>
                        </div>
                        <LinearSwitch
                          size="sm"
                          data-testid="ai-setting-personal-memory"
                          checked={draft.enablePersonalMemory}
                          onCheckedChange={(checked) =>
                            setDraft((prev) => ({ ...prev, enablePersonalMemory: checked }))
                          }
                          aria-label={
                            isEn ? 'Auto-inject personal memory bank' : '自动注入个人记忆库'
                          }
                        />
                      </div>

                      <div className="flex items-start justify-between gap-3 border-t border-border/75 pt-3">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                            <Minimize2 className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                            {isEn
                              ? 'Auto-Compact Context at 85% Usage'
                              : '上下文达 85% 自动结构化压缩'}
                          </div>
                          <p className="text-[11px] leading-relaxed text-muted-foreground">
                            {isEn
                              ? 'Automatically creates a reversible structured anchor at 85% budget (falling back to 0-token local compaction on timeout). Off by default with a gentle 75% banner.'
                              : '开启后，当发送前上下文占用达到 85% 时自动生成可撤销的结构化锚点（超时或异常自动降级 0 Token 本地压缩），默认关闭并在 75% 温和提醒。'}
                          </p>
                        </div>
                        <LinearSwitch
                          size="sm"
                          data-testid="ai-setting-auto-compact"
                          checked={Boolean(draft.autoCompactEnabled)}
                          onCheckedChange={(checked) =>
                            setDraft((prev) => ({ ...prev, autoCompactEnabled: checked }))
                          }
                          aria-label={
                            isEn
                              ? 'Auto-compact context at 85% usage'
                              : '上下文达 85% 自动结构化压缩'
                          }
                        />
                      </div>

                      <div className="flex items-start justify-between gap-3 border-t border-border/75 pt-3">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                            <AlertTriangle className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                            {isEn
                              ? 'Auto-Log Weaknesses & Boost Review Priority on Repeated Questions'
                              : 'AI 发现误区/高频追问时自动加入薄弱本并提升复习优先级'}
                          </div>
                          <p className="text-[11px] leading-relaxed text-muted-foreground">
                            {isEn
                              ? 'Off by default (shows a confirmation strip instead). When enabled, automatically adds repeated-ask concepts to Weaknesses and boosts spaced-review priority with one-click undo.'
                              : '默认关闭（仅在卡壳或提炼误区时弹出可勾选确认条）；开启后将自动写入薄弱知识点本并提升间隔复习优先级，且仍支持一键撤销且不降低熟练度。'}
                          </p>
                        </div>
                        <LinearSwitch
                          size="sm"
                          data-testid="ai-setting-auto-weakness"
                          checked={Boolean(draft.autoAddWeaknessFromAi)}
                          onCheckedChange={(checked) =>
                            setDraft((prev) => ({ ...prev, autoAddWeaknessFromAi: checked }))
                          }
                          aria-label={
                            isEn
                              ? 'Auto-log weaknesses and boost review priority on repeated questions'
                              : 'AI 发现误区或高频追问时自动加入薄弱本并提升复习优先级'
                          }
                        />
                      </div>

                      {/* Track B Auto-Memory Distillation + Staging vs Auto-Safe Exit Mode */}
                      <div className="space-y-2.5 border-t border-border/75 pt-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                              <Sparkles className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                              {isEn
                                ? 'Session-Boundary Auto Memory Distillation (Track B)'
                                : '会话边界自动提炼长期学习记忆（Track B）'}
                            </div>
                            <p className="text-[11px] leading-relaxed text-muted-foreground">
                              {isEn
                                ? 'Runs secret/PII firewall, user-quote verification, Jaccard deduplication, and slot-conflict checks when switching away from a >=4-message chat.'
                                : '切换或新建会话时自动对达标对话执行「密钥/PII 防火墙 → 原话引文验真 → 去重 → 偏好槽位覆盖」硬管道提炼。'}
                            </p>
                          </div>
                          <LinearSwitch
                            size="sm"
                            data-testid="ai-setting-auto-distill-enabled"
                            checked={draft.autoDistillEnabled !== false}
                            onCheckedChange={(checked) =>
                              setDraft((prev) => ({ ...prev, autoDistillEnabled: checked }))
                            }
                            aria-label={
                              isEn
                                ? 'Enable session-boundary auto memory distillation'
                                : '启用会话边界自动记忆提炼'
                            }
                          />
                        </div>

                        {draft.autoDistillEnabled !== false && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-subtle/50 px-3 py-2">
                            <span className="text-[11px] font-medium text-foreground">
                              {isEn ? 'Auto-Distill Save Policy' : '自动提炼落库方式'}
                            </span>
                            <div
                              role="radiogroup"
                              aria-label={isEn ? 'Auto-distill save policy' : '自动提炼落库方式'}
                              className="inline-flex rounded-md border border-border bg-surface p-0.5 text-[11px]"
                            >
                              {(
                                [
                                  [
                                    'staging',
                                    isEn ? 'Staging Inbox (1-Click Confirm)' : '候选收件箱确认（默认）',
                                  ],
                                  [
                                    'auto_safe',
                                    isEn ? 'Auto-Safe Save (Unpinned)' : '免审批安全自动入库',
                                  ],
                                ] as const
                              ).map(([mode, label]) => (
                                <button
                                  key={mode}
                                  type="button"
                                  role="radio"
                                  aria-checked={(draft.autoDistillMemoryMode ?? 'staging') === mode}
                                  data-testid={`ai-distill-mode-${mode}`}
                                  onClick={() =>
                                    setDraft((prev) => ({ ...prev, autoDistillMemoryMode: mode }))
                                  }
                                  className={cn(
                                    'rounded px-2 py-0.5 transition-colors cursor-pointer whitespace-nowrap',
                                    (draft.autoDistillMemoryMode ?? 'staging') === mode
                                      ? 'bg-primary font-semibold text-primary-foreground'
                                      : 'text-muted-foreground hover:text-foreground',
                                  )}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </section>

                    {/* Storage Mode & Local Telemetry Privacy */}
                    <section className="rounded-xl border border-border bg-surface p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                          <ShieldCheck className="h-4 w-4 text-sem-ok" strokeWidth={1.75} />
                          {isEn ? 'Key Storage & Privacy Isolation' : '密钥保存方式与隐私隔离'}
                        </span>
                        <SegmentedControl<AiStorageMode>
                          items={[
                            {
                              id: 'local',
                              label: isEn ? 'Remember in browser' : '保存在本机浏览器',
                              disabled: vaultLocked || !webCryptoSupported,
                              'data-testid': 'ai-storage-local',
                              title: !webCryptoSupported
                                ? isEn
                                  ? 'Local browser encryption is unavailable in this offline context; using tab-only mode to keep keys safe.'
                                  : '当前离线打开方式无浏览器加密模块，已锁定为「仅本次有效」避免明文保存。'
                                : undefined,
                            },
                            {
                              id: 'session',
                              label: isEn
                                ? 'Clear on tab close (Public PC)'
                                : '仅本次有效（关闭页面自动清除）',
                              disabled: vaultLocked,
                              'data-testid': 'ai-storage-session',
                            },
                          ]}
                          value={draft.storageMode}
                          onChange={(mode) =>
                            setDraft((prev) => ({ ...prev, storageMode: mode }))
                          }
                          ariaLabel={isEn ? 'API key storage mode' : 'API Key 保存方式'}
                          size="xs"
                        />
                      </div>
                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        {isEn
                          ? 'API keys stay strictly in browser storage and are never included in exported JSON backups. Switching modes immediately wipes the opposite store.'
                          : 'API Key 仅保存在本机浏览器，导出进度备份时永久剥离；切换模式会立刻清除另一存储区中的旧副本。'}
                      </p>

                      {/* Opt-out Local Behavioral Exam Telemetry Toggle */}
                      <div className="flex items-start justify-between gap-3 border-t border-border/75 pt-3">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="text-xs font-medium text-foreground">
                            {isEn
                              ? 'Local Exam Pacing & Habit Signals (100% Local)'
                              : '本地做题节奏与习惯分析（100% 本地计算）'}
                          </div>
                          <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                            {isEn
                              ? 'Records lightweight per-question focus time, eliminations, and option hesitation locally (no screen recording, zero upload) to improve exam diagnostics.'
                              : '仅在本地记录单题净用时、排除法与选项纠结摘要（不录屏、不上传），用于考后找出卡壳与盲区；随时可一键关闭。'}
                          </p>
                        </div>
                        <LinearSwitch
                          size="sm"
                          data-testid="ai-setting-exam-telemetry-enabled"
                          checked={draft.examTelemetryEnabled !== false}
                          onCheckedChange={(checked) =>
                            setDraft((prev) => ({ ...prev, examTelemetryEnabled: checked }))
                          }
                          aria-label={
                            isEn ? 'Enable local exam pacing signals' : '启用本地做题节奏分析'
                          }
                        />
                      </div>
                    </section>

                    {/* Step 5: Sole Local Protection Password Maintenance Section (Top-Pinned) */}
                    <section
                      data-testid="ai-vault-section"
                      className="order-first rounded-xl border border-border bg-surface p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                          {vaultLocked ? (
                            <Lock className="h-3.5 w-3.5 text-sem-warn" strokeWidth={1.75} />
                          ) : (
                            <ShieldCheck className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                          )}
                          <span>
                            {isEn
                              ? 'Local Key Protection Password'
                              : '本地保护密码维护（全站唯一密码管理区）'}
                          </span>
                        </div>
                        <Badge
                          size="compact"
                          variant={vaultLocked ? 'warn' : draft.vaultEncrypted ? 'ok' : 'neutral'}
                        >
                          {vaultLocked
                            ? isEn
                              ? 'Locked'
                              : '已上锁（待解锁）'
                            : draft.vaultEncrypted
                              ? isEn
                                ? 'Encrypted & Unlocked'
                                : '已加密保护'
                              : isEn
                                ? 'Not set'
                                : '未开启'}
                        </Badge>
                      </div>
                      <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                        {!webCryptoSupported
                          ? isEn
                            ? 'Local browser encryption is unavailable in this offline file context, so keys are locked to tab-only mode and cleared automatically when closed.'
                            : '当前双击离线环境缺少浏览器加密模块，已自动锁定为「仅本次有效（关闭页面自动清除）」，避免明文留存。'
                          : isEn
                            ? 'Your local password stays strictly in this browser to protect all saved AI keys. Reading notes, flashcards, and exams never ask for it.'
                            : '保护密码只留在你的浏览器里加密全部 6 处 AI 密钥，日常看笔记、刷卡、刷题绝不弹窗；忘记密码可随时重置密钥，笔记和刷题进度完好无损。'}
                      </p>

                      {!webCryptoSupported ? null : vaultLocked ? (
                        <div className="space-y-3 pt-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="password"
                              data-testid="ai-vault-unlock-input"
                              value={vaultPassphrase}
                              onChange={(e) => setVaultPassphrase(e.target.value)}
                              placeholder={
                                isEn ? 'Enter local protection password...' : '输入本地保护密码解锁…'
                              }
                              className={cn(getInputClassName(), 'max-w-[260px]')}
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="default"
                              data-testid="ai-vault-unlock-btn"
                              disabled={
                                vaultBusy ||
                                unlockCooldownSec > 0 ||
                                vaultPassphrase.trim().length < 4
                              }
                              onClick={async () => {
                                setVaultBusy(true);
                                setVaultFeedback(null);
                                const res = await unlockAiVault(vaultPassphrase);
                                setVaultBusy(false);
                                if (res.ok) {
                                  setVaultPassphrase('');
                                  setUnlockFailures(0);
                                  setUnlockCooldownSec(0);
                                  refreshSanitizedFromStore(activeProfile.id);
                                  onSave(res.config);
                                  setVaultFeedback({
                                    ok: true,
                                    msg: isEn
                                      ? 'Unlocked for this browser session.'
                                      : '已解锁，密钥仅驻留当前页面内存。',
                                  });
                                } else {
                                  const fails = res.failureCount ?? unlockFailures + 1;
                                  setUnlockFailures(fails);
                                  if (res.retryAfterMs && res.retryAfterMs > 0) {
                                    setUnlockCooldownSec(Math.ceil(res.retryAfterMs / 1000));
                                  }
                                  setVaultFeedback({
                                    ok: false,
                                    msg:
                                      fails >= 5
                                        ? isEn
                                          ? 'Password still incorrect. If you forgot it, click "Reset Password & Keys" below — your notes and study progress stay intact.'
                                          : '密码仍不正确。如果忘记了，可点击下方「重置密码与密钥」，你的笔记和刷题进度完全不受影响。'
                                        : res.retryAfterMs && res.retryAfterMs > 0
                                          ? res.error
                                          : isEn
                                            ? 'Incorrect password, unable to unlock.'
                                            : '保护密码不正确，无法解锁。',
                                  });
                                }
                              }}
                            >
                              <Unlock className="h-3.5 w-3.5" strokeWidth={1.75} />
                              {unlockCooldownSec > 0
                                ? isEn
                                  ? `Wait ${unlockCooldownSec}s`
                                  : `请稍候 ${unlockCooldownSec}s`
                                : isEn
                                  ? 'Unlock'
                                  : '解锁'}
                            </Button>
                          </div>

                          {/* Reset Password & Keys (2-step confirmation) */}
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/75 bg-surface-subtle/40 px-3 py-2.5 text-[11px] text-muted-foreground">
                            <span>
                              {isEn
                                ? 'Forgot password? Resetting clears only saved AI keys — your notes, mistakes, and progress stay intact.'
                                : '忘记密码？重置仅清空已存 AI 密钥并回到第 1 步重新配置，你的笔记、错题和刷题进度完好无损。'}
                            </span>
                            {!confirmClearSecrets ? (
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                data-testid="ai-vault-forgot-clear-btn"
                                onClick={() => setConfirmClearSecrets(true)}
                                className="text-sem-core hover:text-sem-core"
                              >
                                {isEn ? 'Reset Password & Keys' : '重置密码与密钥'}
                              </Button>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="destructive"
                                  data-testid="ai-vault-forgot-clear-confirm-btn"
                                  onClick={() => {
                                    const cleaned = resetVaultAndSecrets();
                                    void clearUserNoteVectors();
                                    setConfirmClearSecrets(false);
                                    setVaultPassphrase('');
                                    setUnlockFailures(0);
                                    setUnlockCooldownSec(0);
                                    onSave(cleaned);
                                    refreshSanitizedFromStore(activeProfile.id);
                                    setActiveTab('connection');
                                  }}
                                >
                                  {isEn ? 'Confirm Reset Keys' : '确认重置密钥'}
                                </Button>
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="ghost"
                                  onClick={() => setConfirmClearSecrets(false)}
                                >
                                  {t('common.cancel')}
                                </Button>
                              </div>
                            )}
                          </div>
                        </div>
                      ) : draft.vaultEncrypted && vaultUnlocked ? (
                        <div className="space-y-3 pt-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              data-testid="ai-vault-change-pass-toggle-btn"
                              onClick={() => {
                                setChangePassOpen((v) => !v);
                                setCurrentPassInput('');
                                setNextPassInput('');
                                setNextPassConfirmInput('');
                                setVaultFeedback(null);
                              }}
                            >
                              <KeyRound className="h-3.5 w-3.5" strokeWidth={1.75} />
                              {isEn ? 'Change Password' : '修改密码'}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              data-testid="ai-vault-lock-btn"
                              onClick={() => {
                                lockAiVaultInMemory();
                                setSecretPatches({});
                                setGatePass('');
                                setGatePassConfirm('');
                                setChangePassOpen(false);
                                refreshSanitizedFromStore(activeProfile.id);
                                setVaultFeedback({
                                  ok: true,
                                  msg: isEn
                                    ? 'Locked immediately and cleared in-memory secrets.'
                                    : '已立即上锁，并中止在途请求与清空未保存密钥草稿。',
                                });
                              }}
                            >
                              <Lock className="h-3.5 w-3.5" strokeWidth={1.75} />
                              {isEn ? 'Lock Now' : '立即上锁'}
                            </Button>
                            {!confirmClearSecrets ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                data-testid="ai-vault-reset-btn"
                                onClick={() => setConfirmClearSecrets(true)}
                                className="text-sem-core hover:text-sem-core"
                              >
                                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                                {isEn ? 'Reset Password & Keys' : '重置密码与密钥'}
                              </Button>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="destructive"
                                  data-testid="ai-vault-reset-confirm-btn"
                                  onClick={() => {
                                    const cleaned = resetVaultAndSecrets();
                                    void clearUserNoteVectors();
                                    setConfirmClearSecrets(false);
                                    setChangePassOpen(false);
                                    onSave(cleaned);
                                    refreshSanitizedFromStore(activeProfile.id);
                                    setActiveTab('connection');
                                  }}
                                >
                                  {isEn ? 'Confirm Reset (Notes Safe)' : '确认重置（保留笔记）'}
                                </Button>
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="ghost"
                                  onClick={() => setConfirmClearSecrets(false)}
                                >
                                  {t('common.cancel')}
                                </Button>
                              </div>
                            )}
                          </div>

                          {/* Atomic Passphrase Rotation Form */}
                          {changePassOpen && (
                            <div
                              data-testid="ai-vault-change-pass-form"
                              className="rounded-lg border border-border bg-surface-subtle/40 p-3.5 space-y-3"
                            >
                              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                <input
                                  type="password"
                                  data-testid="ai-vault-current-pass"
                                  value={currentPassInput}
                                  onChange={(e) => setCurrentPassInput(e.target.value)}
                                  placeholder={isEn ? 'Current password' : '输入当前密码'}
                                  className={getInputClassName()}
                                />
                                <input
                                  type="password"
                                  data-testid="ai-vault-next-pass"
                                  value={nextPassInput}
                                  onChange={(e) => setNextPassInput(e.target.value)}
                                  placeholder={isEn ? 'New password (4+ chars)' : '新密码（至少 4 位）'}
                                  className={getInputClassName()}
                                />
                                <input
                                  type="password"
                                  data-testid="ai-vault-next-pass-confirm"
                                  value={nextPassConfirmInput}
                                  onChange={(e) => setNextPassConfirmInput(e.target.value)}
                                  placeholder={isEn ? 'Confirm new password' : '确认新密码'}
                                  className={getInputClassName()}
                                />
                              </div>
                              <div className="flex items-center justify-end gap-2">
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="ghost"
                                  onClick={() => setChangePassOpen(false)}
                                >
                                  {t('common.cancel')}
                                </Button>
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="default"
                                  data-testid="ai-vault-change-pass-submit-btn"
                                  disabled={
                                    vaultBusy ||
                                    !currentPassInput ||
                                    !validateVaultPassphrase(nextPassInput).ok ||
                                    nextPassInput !== nextPassConfirmInput
                                  }
                                  onClick={async () => {
                                    setVaultBusy(true);
                                    setVaultFeedback(null);
                                    try {
                                      const res = await changeAiVaultPassphrase(
                                        currentPassInput,
                                        nextPassInput,
                                      );
                                      if (res.ok) {
                                        onSave(res.config);
                                        setChangePassOpen(false);
                                        setCurrentPassInput('');
                                        setNextPassInput('');
                                        setNextPassConfirmInput('');
                                        setVaultTick((n) => n + 1);
                                        setVaultFeedback({
                                          ok: true,
                                          msg: isEn
                                            ? 'Password updated cleanly without interrupting your session.'
                                            : '保护密码已安全更新，未中断当前对话，未保存的非密钥草稿已保留。',
                                        });
                                      } else {
                                        setVaultFeedback({ ok: false, msg: res.message });
                                      }
                                    } finally {
                                      setVaultBusy(false);
                                    }
                                  }}
                                >
                                  {isEn ? 'Update Password' : '确认修改密码'}
                                </Button>
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="password"
                            data-testid="ai-vault-new-passphrase"
                            value={vaultPassphrase}
                            onChange={(e) => setVaultPassphrase(e.target.value)}
                            placeholder={isEn ? 'Set password (4+ chars)' : '设置保护密码（至少 4 位）'}
                            className={cn(getInputClassName(), 'max-w-[200px]')}
                          />
                          <input
                            type="password"
                            data-testid="ai-vault-confirm-passphrase"
                            value={vaultPassphraseConfirm}
                            onChange={(e) => setVaultPassphraseConfirm(e.target.value)}
                            placeholder={isEn ? 'Confirm password' : '确认保护密码'}
                            className={cn(getInputClassName(), 'max-w-[180px]')}
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            data-testid="ai-vault-enable-btn"
                            disabled={
                              vaultBusy ||
                              !validateVaultPassphrase(vaultPassphrase).ok ||
                              vaultPassphrase !== vaultPassphraseConfirm
                            }
                            onClick={async () => {
                              setVaultBusy(true);
                              setVaultFeedback(null);
                              try {
                                const runtimeCfg = buildTransientRuntimeConfig();
                                const enc = await enableAiVaultEncryption(
                                  vaultPassphrase,
                                  runtimeCfg,
                                );
                                onSave(enc);
                                setVaultPassphrase('');
                                setVaultPassphraseConfirm('');
                                refreshSanitizedFromStore(activeProfile.id);
                                setVaultFeedback({
                                  ok: true,
                                  msg: isEn
                                    ? 'All 6 secret slots are now encrypted locally.'
                                    : '已一键加密保护全部已存密钥，浏览器本地不再留存明文。',
                                });
                              } catch (err) {
                                setVaultFeedback({
                                  ok: false,
                                  msg: err instanceof Error ? err.message : String(err),
                                });
                              } finally {
                                setVaultBusy(false);
                              }
                            }}
                          >
                            <Lock className="h-3.5 w-3.5" strokeWidth={1.75} />
                            {isEn ? 'Encrypt & Protect Keys' : '开启加密保护'}
                          </Button>
                        </div>
                      )}

                      {vaultFeedback && (
                        <div
                          className={cn(
                            'rounded-lg border px-3 py-2 text-[11px]',
                            vaultFeedback.ok
                              ? 'border-sem-ok/40 bg-sem-ok-soft/35 text-foreground'
                              : 'border-sem-core/40 bg-sem-core-soft/35 text-sem-core',
                          )}
                        >
                          {vaultFeedback.msg}
                        </div>
                      )}
                    </section>

                    {/* Optional Same-Origin CORS Proxy (Collapsed in Standard Mode) */}
                    <CollapsibleAdvancedSection
                      testId="ai-advanced-cors-proxy"
                      title={isEn ? 'Same-Origin CORS Proxy' : '同源跨域代理配置（开发者选项）'}
                      badge={
                        httpOrigin && draft.useCorsProxy
                          ? isEn
                            ? 'Enabled'
                            : '已启用'
                          : undefined
                      }
                      description={
                        isEn
                          ? 'Enable only when a provider blocks direct browser requests on a hosted site.'
                          : '仅当服务商不支持浏览器直连且当前站点部署了同源代理时展开启用。'
                      }
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Server className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                          {!httpOrigin ? (
                            <Badge variant="neutral">
                              {isEn ? 'Disabled in file:// offline mode' : 'file:// 离线模式已禁用'}
                            </Badge>
                          ) : proxyHealth === 'probing' ? (
                            <Badge variant="neutral">
                              {isEn ? 'Probing...' : '探测中…'}
                            </Badge>
                          ) : proxyHealth === 'available' ? (
                            <Badge variant="ok" data-testid="ai-proxy-available">
                              <Radio className="h-2.5 w-2.5" strokeWidth={1.75} />
                              {isEn ? 'Site proxy available' : '当前站点代理可用'}
                            </Badge>
                          ) : (
                            <Badge variant="neutral">
                              {isEn ? 'No same-origin proxy detected' : '未检测到同源代理'}
                            </Badge>
                          )}
                        </div>

                        <div className="inline-flex items-center gap-2">
                          <span className="text-xs text-muted-foreground">
                            {isEn ? 'Route via proxy' : '通过同源代理转发'}
                          </span>
                          <LinearSwitch
                            size="sm"
                            disabled={!httpOrigin}
                            checked={httpOrigin && draft.useCorsProxy}
                            onCheckedChange={(checked) =>
                              setDraft((prev) => ({ ...prev, useCorsProxy: checked }))
                            }
                            aria-label={isEn ? 'Route via same-origin proxy' : '通过同源代理转发'}
                          />
                        </div>
                      </div>

                      {httpOrigin && draft.useCorsProxy && (
                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Proxy Endpoint Path' : '代理端点路径'}
                            htmlFor="ai-cors-proxy-url"
                          />
                          <input
                            id="ai-cors-proxy-url"
                            type="text"
                            value={draft.corsProxyUrl}
                            onChange={(e) => {
                              clearTestFeedback();
                              setDraft((prev) => ({ ...prev, corsProxyUrl: e.target.value }));
                            }}
                            placeholder={DEFAULT_CORS_PROXY_URL}
                            className={cn(
                              getInputClassName(!proxyUrlValidation.ok),
                              'font-mono',
                            )}
                          />
                          {!proxyUrlValidation.ok && (
                            <p className="text-[11px] text-sem-core">
                              {proxyUrlValidation.error}
                            </p>
                          )}
                        </div>
                      )}
                    </CollapsibleAdvancedSection>
                  </div>
                )}

                {activeTab === 'media_rag' && (
                  <>
                    <AiMediaEmbeddingSettingsTab
                      draft={draft}
                      setDraft={setDraft}
                      secrets={{
                        vaultLocked,
                        embeddingSummary: sanitizedSnap.embeddingApiKey,
                        rerankSummary: sanitizedSnap.rerankApiKey,
                        imageGenSummary: sanitizedSnap.imageGenApiKey,
                        webSearchSummary: sanitizedSnap.webSearchApiKey,
                        embeddingIntent: secretPatches.embeddingApiKey ?? { action: 'keep' },
                        rerankIntent: secretPatches.rerankApiKey ?? { action: 'keep' },
                        imageGenIntent: secretPatches.imageGenApiKey ?? { action: 'keep' },
                        webSearchIntent: secretPatches.webSearchApiKey ?? { action: 'keep' },
                        onEmbeddingIntentChange: (next) =>
                          setSecretPatches((prev) => ({ ...prev, embeddingApiKey: next })),
                        onRerankIntentChange: (next) =>
                          setSecretPatches((prev) => ({ ...prev, rerankApiKey: next })),
                        onImageGenIntentChange: (next) =>
                          setSecretPatches((prev) => ({ ...prev, imageGenApiKey: next })),
                        onWebSearchIntentChange: (next) =>
                          setSecretPatches((prev) => ({ ...prev, webSearchApiKey: next })),
                        onRequestUnlock: () => setActiveTab('transport'),
                        resolveTransientRuntimeConfig: buildTransientRuntimeConfig,
                      }}
                    />
                    {/* In-place mandatory passphrase gate when adding cloud keys in Step 4 after keyless setup */}
                    {needsInlinePassphraseGate && (
                      <VaultPassphraseGate
                        passphrase={gatePass}
                        confirmPassphrase={gatePassConfirm}
                        onPassphraseChange={(v) => {
                          setGatePass(v);
                          setGateError(null);
                        }}
                        onConfirmChange={(v) => {
                          setGatePassConfirm(v);
                          setGateError(null);
                        }}
                        error={gateError}
                        isEn={isEn}
                        contextNote={
                          isEn
                            ? 'You added a cloud API key here — set a local protection password right below without losing your edits.'
                            : '检测到新填写了云端密钥，直接在下方补设本地保护密码即可加密保存，无需退回第 1 步。'
                        }
                        testId="ai-step4-passphrase-gate"
                      />
                    )}
                  </>
                )}

                {/* In-place mandatory passphrase gate when switching to Step 2/3/5 with pending cloud secrets */}
                {(activeTab === 'thinking' || activeTab === 'models' || activeTab === 'transport') &&
                  needsInlinePassphraseGate && (
                    <VaultPassphraseGate
                      passphrase={gatePass}
                      confirmPassphrase={gatePassConfirm}
                      onPassphraseChange={(v) => {
                        setGatePass(v);
                        setGateError(null);
                      }}
                      onConfirmChange={(v) => {
                        setGatePassConfirm(v);
                        setGateError(null);
                      }}
                      error={gateError}
                      isEn={isEn}
                      contextNote={
                        isEn
                          ? 'You have an unsaved cloud API key or auth header — set a local protection password below to save encrypted.'
                          : '检测到待保存的云端密钥或敏感鉴权请求头，请在下方补设本地保护密码后加密保存。'
                      }
                      testId={`ai-step-${activeTab}-passphrase-gate`}
                    />
                  )}

                {/* Dedicated 401 Auth Troubleshooting Card */}
                {auth401HelpOpen && (
                  <section
                    data-testid="ai-401-troubleshoot-card"
                    className="rounded-xl border border-sem-warn/50 bg-sem-warn-soft/35 p-3.5 text-xs space-y-2"
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-foreground">
                      <AlertTriangle className="h-4 w-4 text-sem-warn" strokeWidth={1.75} />
                      <span>
                        {isEn
                          ? 'Authentication Rejected (HTTP 401) — Quick Checklist'
                          : '身份验证未通过（401）— 快速排查'}
                      </span>
                    </div>
                    <ul className="space-y-1 pl-4 text-[11px] text-muted-foreground list-disc">
                      <li>
                        {isEn ? 'Current endpoint: ' : '当前接口线路：'}
                        <code className="font-mono text-foreground">{activeProfile.baseUrl}</code>
                        {isEn
                          ? ' (check CN vs Global site, e.g. siliconflow.cn vs siliconflow.com)'
                          : '（请确认国内站与国际站是否与 Key 归属一致，如 siliconflow.cn 与 .com）'}
                      </li>
                      {activeSecretSummary.primaryKey.tailHint && (
                        <li>
                          {isEn ? 'Saved key tail: ' : '当前保存密钥尾号：'}
                          <code className="font-mono text-foreground">
                            ••••{activeSecretSummary.primaryKey.tailHint}
                          </code>
                        </li>
                      )}
                    </ul>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          setActiveTab('connection');
                          handlePrimaryKeyIntentChange({ action: 'replace', value: '' });
                        }}
                      >
                        <KeyRound className="h-3 w-3" strokeWidth={1.75} />
                        {isEn ? 'Re-paste API Key' : '重新粘贴密钥'}
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => setActiveTab('connection')}
                      >
                        {isEn ? 'Check Provider & Base URL' : '检查服务商与地址'}
                      </Button>
                    </div>
                  </section>
                )}

                {/* Multi-Key Connectivity Health Check Result Box */}
                {(healthSummary || testErrorBanner) && (
                  <section
                    data-testid="ai-test-result"
                    className={cn(
                      'rounded-xl border p-3.5 text-xs space-y-2',
                      testErrorBanner || healthSummary?.status === 'failed'
                        ? 'border-sem-core/40 bg-sem-core-soft/45 text-foreground'
                        : healthSummary?.status === 'partial'
                          ? 'border-sem-warn/40 bg-sem-warn-soft/45 text-foreground'
                          : 'border-sem-ok/40 bg-sem-ok-soft/45 text-foreground',
                    )}
                  >
                    {testErrorBanner ? (
                      <div className="flex items-start gap-2 text-sem-core">
                        <XCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
                        <span className="leading-relaxed">{testErrorBanner}</span>
                      </div>
                    ) : healthSummary ? (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="inline-flex items-center gap-1.5 font-semibold">
                            {healthSummary.status === 'ok' ? (
                              <CheckCircle2 className="h-4 w-4 text-sem-ok" strokeWidth={1.75} />
                            ) : healthSummary.status === 'partial' ? (
                              <AlertTriangle className="h-4 w-4 text-sem-warn" strokeWidth={1.75} />
                            ) : (
                              <XCircle className="h-4 w-4 text-sem-core" strokeWidth={1.75} />
                            )}
                            <span>
                              {healthSummary.status === 'ok'
                                ? isEn
                                  ? 'Connection Verified'
                                  : '连通性检测通过'
                                : healthSummary.status === 'partial'
                                  ? isEn
                                    ? 'Some Keys Available'
                                    : '部分 Key 可用'
                                  : isEn
                                    ? 'Connection Check Failed'
                                    : '连通性检测失败'}
                              {isEn
                                ? ` (${healthSummary.passedCount}/${healthSummary.totalCount})`
                                : `（${healthSummary.passedCount}/${healthSummary.totalCount}）`}
                            </span>
                          </div>
                          {healthSummary.minLatencyMs !== null && (
                            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                              {isEn
                                ? `Fastest ${healthSummary.minLatencyMs} ms`
                                : `最快 ${healthSummary.minLatencyMs} ms`}
                            </span>
                          )}
                        </div>

                        <div className="space-y-1.5">
                          {healthSummary.results.map((item) => {
                            const poolEntry = (activeProfile.apiKeys ?? []).find(
                              (e) => e.id === item.keyId,
                            );
                            return (
                              <div
                                key={item.keyId}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/70 bg-surface/90 px-2.5 py-1.5"
                              >
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={cn(
                                        'h-1.5 w-1.5 shrink-0 rounded-full',
                                        item.ok ? 'bg-sem-ok' : 'bg-sem-core',
                                      )}
                                    />
                                    <span className="font-medium text-foreground">
                                      {item.label}
                                    </span>
                                    <code className="font-mono text-[10.5px] text-muted-foreground">
                                      {item.masked}
                                    </code>
                                    <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                                      {item.latencyMs} ms
                                    </span>
                                    {!item.ok && item.category && (
                                      <Badge variant="core">{item.category}</Badge>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-muted-foreground break-words">
                                    {item.message}
                                  </p>
                                </div>

                                {poolEntry && (
                                  <div className="flex shrink-0 items-center gap-1.5">
                                    <span className="text-[10.5px] text-muted-foreground">
                                      {poolEntry.enabled
                                        ? isEn
                                          ? 'Enabled'
                                          : '启用'
                                        : isEn
                                          ? 'Disabled'
                                          : '已停用'}
                                    </span>
                                    <LinearSwitch
                                      size="xs"
                                      checked={poolEntry.enabled}
                                      onCheckedChange={(checked) =>
                                        handleToggleKeyEntry(poolEntry.id, checked)
                                      }
                                      aria-label={
                                        isEn
                                          ? `Toggle ${item.label} status`
                                          : `切换 ${item.label} 启用状态`
                                      }
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </>
                    ) : null}
                  </section>
                )}
              </div>
            </div>
          </div>

          {/* Single-Primary Sticky Footer (C9 .sk-modal-footer; legacy bottom onboarding panel removed) */}
          <div className="sk-modal-footer shrink-0 flex flex-wrap items-center justify-between bg-surface-subtle/25">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="ai-test-connection-btn"
                onClick={() => void handleTestConnection()}
              >
                {testing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                    {isEn ? 'Stop Test' : '停止测试'}
                  </>
                ) : isEn ? (
                  'Test Connection'
                ) : (
                  '测试连通性'
                )}
              </Button>
            </div>

            <div className="flex items-center gap-2.5">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => onOpenChange(false)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                size="sm"
                variant="default"
                data-testid="ai-save-settings-btn"
                disabled={!canSave || vaultBusy || !inlinePassphraseReady}
              >
                {vaultBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                ) : needsInlinePassphraseGate ? (
                  <Lock className="h-3.5 w-3.5" strokeWidth={1.75} />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                {!setupStatus.isInitialized && activeTab === 'connection'
                  ? needsInlinePassphraseGate
                    ? isEn
                      ? 'Encrypt, Save & Next →'
                      : '加密保存并下一步 →'
                    : isEn
                      ? 'Save & Next →'
                      : '保存并下一步 →'
                  : needsInlinePassphraseGate
                    ? isEn
                      ? 'Encrypt & Save'
                      : '加密并保存'
                    : isEn
                      ? 'Save Settings'
                      : '保存配置'}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

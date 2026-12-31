import { useEffect, useState } from 'react';
import type { UiLocale } from '@/lib/i18n';

export type InterfaceMode = 'standard' | 'advanced';

export const INTERFACE_MODE_STORAGE_KEY = 'scholarkit:interface-mode:v1';
export const INTERFACE_MODE_CHANGE_EVENT = 'scholarkit:interface-mode-change';

export function loadInterfaceMode(): InterfaceMode {
  if (typeof window === 'undefined') return 'standard';
  try {
    const raw = window.localStorage.getItem(INTERFACE_MODE_STORAGE_KEY);
    return raw === 'advanced' ? 'advanced' : 'standard';
  } catch {
    return 'standard';
  }
}

export function saveInterfaceMode(mode: InterfaceMode): InterfaceMode {
  const normalized: InterfaceMode = mode === 'advanced' ? 'advanced' : 'standard';
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(INTERFACE_MODE_STORAGE_KEY, normalized);
      window.dispatchEvent(new CustomEvent(INTERFACE_MODE_CHANGE_EVENT, { detail: normalized }));
    } catch {
      // ignore storage errors
    }
  }
  return normalized;
}

export function useInterfaceMode(): {
  mode: InterfaceMode;
  isStandard: boolean;
  isAdvanced: boolean;
  setMode: (next: InterfaceMode) => void;
  toggleMode: () => void;
} {
  const [mode, setModeState] = useState<InterfaceMode>(() => loadInterfaceMode());

  useEffect(() => {
    const onChange = () => setModeState(loadInterfaceMode());
    window.addEventListener(INTERFACE_MODE_CHANGE_EVENT, onChange);
    return () => window.removeEventListener(INTERFACE_MODE_CHANGE_EVENT, onChange);
  }, []);

  const setMode = (next: InterfaceMode) => {
    const saved = saveInterfaceMode(next);
    setModeState(saved);
  };

  const toggleMode = () => setMode(mode === 'standard' ? 'advanced' : 'standard');

  return {
    mode,
    isStandard: mode === 'standard',
    isAdvanced: mode === 'advanced',
    setMode,
    toggleMode,
  };
}

export interface PlainLanguageTermMapping {
  key: string;
  standardZh: string;
  advancedZh: string;
  standardEn: string;
  advancedEn: string;
}

/**
 * 22-term plain-language dictionary for progressive disclosure:
 * Standard mode replaces engineering jargon with intuitive everyday phrasing;
 * Advanced mode exposes canonical technical terminology.
 */
export const JARGON_PLAIN_MAP: readonly PlainLanguageTermMapping[] = [
  { key: 'fsrs', standardZh: '智能记忆复习', advancedZh: 'FSRS 间隔重复', standardEn: 'Smart Review', advancedEn: 'FSRS Spaced Repetition' },
  { key: 'retrievability', standardZh: '预计记住概率', advancedZh: '记忆保留率 R(t)', standardEn: 'Recall Chance', advancedEn: 'Retrievability R(t)' },
  { key: 'stability', standardZh: '记忆牢固度（天）', advancedZh: '稳定性 S（天）', standardEn: 'Memory Strength (d)', advancedEn: 'Stability S (days)' },
  { key: 'bloom', standardZh: '考察深度', advancedZh: 'Bloom 认知层次', standardEn: 'Thinking Depth', advancedEn: 'Bloom Cognitive Level' },
  { key: 'cloze', standardZh: '遮盖自测', advancedZh: 'Cloze 主动回忆挖空', standardEn: 'Hide & Recall', advancedEn: 'Cloze Recall' },
  { key: 'rag', standardZh: '自动参考课程笔记', advancedZh: '笔记 RAG 语义检索', standardEn: 'Use Course Notes', advancedEn: 'Course Note RAG' },
  { key: 'embedding', standardZh: '深度语义搜索', advancedZh: 'Tier 2 向量 Embedding', standardEn: 'Smart Meaning Search', advancedEn: 'Tier-2 Vector Embedding' },
  { key: 'top_k', standardZh: '参考段落数', advancedZh: '检索 Top-K 切片', standardEn: 'Reference Passages', advancedEn: 'Top-K Retrieval' },
  { key: 'base_url', standardZh: '接口地址', advancedZh: 'API Base URL', standardEn: 'Server Address', advancedEn: 'API Base URL' },
  { key: 'temperature', standardZh: '回答发散度', advancedZh: 'Temperature 采样温度', standardEn: 'Creativity', advancedEn: 'Temperature' },
  { key: 'top_p', standardZh: '候选词范围', advancedZh: 'Top-P 核采样', standardEn: 'Word Variety', advancedEn: 'Top-P Nucleus' },
  { key: 'context_window', standardZh: '单次对话容量', advancedZh: 'Context Window 上下文窗口', standardEn: 'Conversation Capacity', advancedEn: 'Context Window' },
  { key: 'compaction', standardZh: '自动精简长对话', advancedZh: 'Context Compaction 压缩', standardEn: 'Auto-Summarize Chat', advancedEn: 'Context Compaction' },
  { key: 'tokens', standardZh: '字数消耗', advancedZh: 'Token 用量', standardEn: 'Length Units', advancedEn: 'Tokens' },
  { key: 'portable', standardZh: '单文件离线版', advancedZh: 'Portable 单文件 Bundle', standardEn: 'Offline Single File', advancedEn: 'Portable Bundle' },
  { key: 'studio', standardZh: '在线学习工作台', advancedZh: 'Studio 多文件构建', standardEn: 'Web Study App', advancedEn: 'Studio Build' },
  { key: 'indexeddb', standardZh: '浏览器本地记录', advancedZh: 'Dexie IndexedDB', standardEn: 'Browser Local Save', advancedEn: 'IndexedDB' },
  { key: 'web_storage', standardZh: '本机浏览器隐私区', advancedZh: 'Web Storage (local/session)', standardEn: 'Browser Private Storage', advancedEn: 'Web Storage' },
  { key: 'local_mount', standardZh: '电脑文件实时同步', advancedZh: 'FS Access 本地挂载', standardEn: 'Sync to Local File', advancedEn: 'Local File Mount' },
  { key: 'prereq_dag', standardZh: '学习先后路径图', advancedZh: '先修依赖 DAG 图谱', standardEn: 'Learning Path Map', advancedEn: 'Prerequisite DAG' },
  { key: 'leech', standardZh: '反复卡壳难记卡', advancedZh: 'Leech 水蛭卡', standardEn: 'Stubborn Card', advancedEn: 'Leech Card' },
  { key: 'bury', standardZh: '跳过到明天', advancedZh: 'Bury 今日搁置', standardEn: 'Skip Until Tomorrow', advancedEn: 'Bury Today' },
  // Unified plain-language analytics terms (identical clear phrasing in both modes — never leak OLAP/GMAT/GRE/psychometric jargon)
  { key: 'loss_breakdown', standardZh: '失分原因分布', advancedZh: '失分原因分布', standardEn: 'Score Loss Breakdown', advancedEn: 'Score Loss Breakdown' },
  { key: 'true_mastery', standardZh: '真实掌握率（不含蒙对）', advancedZh: '真实掌握率（不含蒙对）', standardEn: 'True Mastery (Excl. Guesses)', advancedEn: 'True Mastery (Excl. Guesses)' },
  { key: 'genuine_effort', standardZh: '认真作答比例', advancedZh: '认真作答比例', standardEn: 'Engaged Answer Rate', advancedEn: 'Engaged Answer Rate' },
  { key: 'cross_matrix', standardZh: '双维交叉表现表', advancedZh: '双维交叉表现表', standardEn: 'Cross-Performance Matrix', advancedEn: 'Cross-Performance Matrix' },
  { key: 'calibration', standardZh: '信心准不准与改答案得失', advancedZh: '信心准不准与改答案得失', standardEn: 'Confidence & Answer-Change Audit', advancedEn: 'Confidence & Answer-Change Audit' },
  { key: 'root_cause', standardZh: '需先补牢的前置知识', advancedZh: '需先补牢的前置知识', standardEn: 'Foundational Prerequisites to Fix First', advancedEn: 'Foundational Prerequisites to Fix First' },
  { key: 'pacing_pulse', standardZh: '全卷题序用时节奏', advancedZh: '全卷题序用时节奏', standardEn: 'Question-by-Question Pacing', advancedEn: 'Question-by-Question Pacing' },
] as const;

const JARGON_BY_KEY = new Map<string, PlainLanguageTermMapping>(
  JARGON_PLAIN_MAP.map((m) => [m.key, m]),
);

export function formatUxTerm(
  key: string,
  mode: InterfaceMode,
  locale: UiLocale,
): string {
  const entry = JARGON_BY_KEY.get(key);
  if (!entry) return key;
  if (locale === 'en') {
    return mode === 'standard' ? entry.standardEn : entry.advancedEn;
  }
  return mode === 'standard' ? entry.standardZh : entry.advancedZh;
}

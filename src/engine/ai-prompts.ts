export type AiPromptRagBias =
  | 'balanced'
  | 'prereqs'
  | 'comparisons'
  | 'examples'
  | 'concise'
  | 'wrong_drill';

export interface AiPromptMode {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  ragBias: AiPromptRagBias;
  systemInstruction: string;
  starterPrompt?: string;
  isBuiltIn?: boolean;
}

export const DEFAULT_PROMPT_MODE_ID = 'tutor_balanced';

export const BUILT_IN_PROMPT_MODES: readonly AiPromptMode[] = [
  {
    id: 'tutor_balanced',
    label: '标准助教',
    shortLabel: '标准',
    description: '兼顾定义严谨性、直觉拆解与例题引导的综合课程讲解。',
    ragBias: 'balanced',
    isBuiltIn: true,
    systemInstruction:
      '【教学模式：标准助教】先给出核心定义与一句话直觉，再分层拆解关键机制与条件，必要时辅以简洁反例或对比，最后总结 1–2 条考试抓手。',
  },
  {
    id: 'feynman_intuition',
    label: '费曼直觉类比',
    shortLabel: '费曼',
    description: '优先激活先修知识与生活/工程类比，用零术语门槛建立直觉后再回扣严格定义。',
    ragBias: 'prereqs',
    isBuiltIn: true,
    systemInstruction:
      '【教学模式：费曼直觉类比】先用通俗直观的类比和前置概念把“为什么要引入它、解决什么痛点”讲透，再将类比逐一映射回课程严格定义与英文术语，避免一上来堆砌抽象符号。',
    starterPrompt: '请用费曼学习法的直觉类比帮我重新理解当前知识点，并把类比对应回课程严格定义。',
  },
  {
    id: 'socratic_guide',
    label: '苏格拉底启发',
    shortLabel: '启发',
    description: '不直接抛出整段结论，而是通过 2–3 个递进追问引导自己推导。',
    ragBias: 'balanced',
    isBuiltIn: true,
    systemInstruction:
      '【教学模式：苏格拉底启发】不要直接给出完整答案或结论。先确认学生已知前提，指出关键切入点，每次提出 1–2 个由浅入深的引导性问题，等学生思考或回应后再推进下一步（若学生明确要求直接揭晓，再给出完整解答）。',
    starterPrompt: '请用苏格拉底追问的方式一步步引导我自己想通这部分内容，先不要直接给结论。',
  },
  {
    id: 'exam_trap',
    label: '考官陷阱与辨析',
    shortLabel: '辨析',
    description: '聚焦易混概念对比矩阵、边界反例与高频失分点。',
    ragBias: 'comparisons',
    isBuiltIn: true,
    systemInstruction:
      '【教学模式：考官陷阱与辨析】优先对照易混概念的本质差异（可用简洁表格呈现），重点标出必要/充分条件、常见误区、典型干扰项设错手法以及判别口诀。',
    starterPrompt: '请帮我梳理这部分考点最容易混淆的概念差异、边界条件与考试常见陷阱。',
  },
  {
    id: 'step_derivation',
    label: '严谨分步推导',
    shortLabel: '推导',
    description: '侧重例题演练、形式化符号定义与逐步演算追踪。',
    ragBias: 'examples',
    isBuiltIn: true,
    systemInstruction:
      '【教学模式：严谨分步推导】严格使用课程标准符号与 LaTeX 公式，按“已知条件 -> 每一步依据的定理/规则 -> 中间状态验证 -> 最终结论”逐行推导，每步注明成立前提。',
    starterPrompt: '请按严格步骤把核心推导或例题演算过程一步步拆解，并标出每步依据的条件。',
  },
  {
    id: 'cram_quiz',
    label: '考前速记与自测',
    shortLabel: '速记',
    description: '高度凝练的考点清单 + 即时小测检验盲区。',
    ragBias: 'concise',
    isBuiltIn: true,
    systemInstruction:
      '【教学模式：考前速记与自测】输出极简高密度要点（每条不超过两行），突出必背英文术语与判别条件；结尾附上 1–2 道短平快检验题（先隐藏解析或放在最末折叠分隔线后）。',
    starterPrompt: '请帮我压缩成考前速记清单，并出 2 道快速自测题检查我是否真掌握。',
  },
  {
    id: 'drill_from_errors',
    label: '错题变式补题',
    shortLabel: '补题',
    description: '针对错题薄弱考点定向生成高质量同源变式题与防错复盘。',
    ragBias: 'wrong_drill',
    isBuiltIn: true,
    systemInstruction:
      '【教学模式：错题变式补题】先简短诊断错题暴露的知识漏洞，再围绕同一核心考点设计新的变式练习题（改换条件、边界或数据而非照抄原题）。严格保持“先出题、先给思考提示、最后再统一给出答案与逐项干扰项辨析”的结构，并保留课程英文专业术语。',
    starterPrompt: '请基于我的错题暴露的薄弱考点，帮我生成 2 道高质量变式补强题，先把解析放在最后。',
  },
] as const;

const VALID_RAG_BIASES = new Set<AiPromptRagBias>([
  'balanced',
  'prereqs',
  'comparisons',
  'examples',
  'concise',
  'wrong_drill',
]);

export function getPromptModeById(
  id: string | undefined,
  customPresets?: readonly AiPromptMode[],
): AiPromptMode {
  if (id) {
    const builtIn = BUILT_IN_PROMPT_MODES.find((m) => m.id === id);
    if (builtIn) return builtIn;
    if (customPresets) {
      const custom = customPresets.find((m) => m.id === id);
      if (custom) return custom;
    }
  }
  return BUILT_IN_PROMPT_MODES[0];
}

/**
 * Safely interpolates `{{varName}}` placeholders without re-evaluating substituted values.
 */
export function interpolatePromptTemplate(
  template: string,
  vars: Record<string, string | number | undefined | null>,
): string {
  if (!template) return '';
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, key: string) => {
    const val = vars[key];
    if (val === undefined || val === null) return '';
    return String(val);
  });
}

export function normalizeCustomPromptPreset(raw: unknown): AiPromptMode | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const label = typeof obj.label === 'string' ? obj.label.trim() : '';
  const systemInstruction =
    typeof obj.systemInstruction === 'string' ? obj.systemInstruction.trim() : '';
  if (!id || !label || !systemInstruction) return null;

  const shortLabel =
    typeof obj.shortLabel === 'string' && obj.shortLabel.trim()
      ? obj.shortLabel.trim().slice(0, 12)
      : label.slice(0, 6);

  const ragBias: AiPromptRagBias =
    typeof obj.ragBias === 'string' && VALID_RAG_BIASES.has(obj.ragBias as AiPromptRagBias)
      ? (obj.ragBias as AiPromptRagBias)
      : 'balanced';

  return {
    id: id.slice(0, 64),
    label: label.slice(0, 40),
    shortLabel,
    description:
      typeof obj.description === 'string' ? obj.description.trim().slice(0, 160) : '',
    ragBias,
    systemInstruction: systemInstruction.slice(0, 1200),
    starterPrompt:
      typeof obj.starterPrompt === 'string' && obj.starterPrompt.trim()
        ? obj.starterPrompt.trim().slice(0, 400)
        : undefined,
    isBuiltIn: false,
  };
}

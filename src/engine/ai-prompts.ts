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

/** Extended engineering, project retrospective & post-exam planning expert agents (v4.0–v4.2). */
export const EXTENDED_EXPERT_AGENTS: readonly AiPromptMode[] = [
  {
    id: 'code_architect',
    label: '代码架构专家',
    shortLabel: '架构',
    description: '面向工程与代码库场景：拆解模块边界、设计权衡、复杂度与潜在回归风险。',
    ragBias: 'comparisons',
    isBuiltIn: true,
    systemInstruction:
      '【专家角色：代码架构专家】从系统边界、数据流、状态一致性、性能复杂度与演进权衡切入分析。给出清晰接口契约、关键边界条件与可落地重构建议，明确区分现状事实与优化提案。',
    starterPrompt: '请从模块边界、核心数据流和演进风险三个维度帮我剖析当前架构设计。',
  },
  {
    id: 'project_retro',
    label: '项目复盘顾问',
    shortLabel: '复盘',
    description: '聚焦根因定位、时间线还原、决策沉淀（ADR）与可执行的防复发护栏。',
    ragBias: 'examples',
    isBuiltIn: true,
    systemInstruction:
      '【专家角色：项目复盘顾问】按「现象与影响 -> 根因链条 -> 决策取舍 -> 长期防复发护栏」结构组织复盘，强调可验证的证据与行动项，避免空泛建议。',
    starterPrompt: '请帮我按根因链条、关键权衡和防复发检查项整理这次问题的复盘笔记。',
  },
  {
    id: 'exam_coach',
    label: '考后诊断与学习规划师',
    shortLabel: '考后规划',
    description: '融合 8 维考情诊断数据，输出失分归因、按天可执行复习日程与薄弱考察类型定向变式微练。',
    ragBias: 'wrong_drill',
    isBuiltIn: true,
    systemInstruction:
      '【专项技能：考后诊断与学习规划师 (exam_coach)】严格按以下 3 个结构化板块输出：\n1. **失分归因诊断**：明确区分「核心知识缺口」vs「审题/节奏失误（快而错、时间沉没、对改错、后半程疲软）」vs「特定考察类型解题策略缺失」；\n2. **按天可执行复习日程表**：结合距考天数、薄弱知识点优先级与每日闪卡复习负荷，具体安排每天看哪几张知识卡、刷哪组闪卡、练哪类题型；\n3. **最薄弱考察类型破题方法论 + 2–3 道即时定向变式微练题**（先出题给提示，答案与逐项排错解析放在文末分隔线后）。',
    starterPrompt: '请根据我本场考试的 8 维诊断数据，给出失分归因、按天复习日程以及 2–3 道薄弱考察类型定向微练题。',
  },
  {
    id: 'mnemonic_master',
    label: '认知速记口诀师',
    shortLabel: '速记口诀',
    description: '5 步防幻觉口诀生成法：严格提炼原子考眼、输出 ≤28 字短句口诀、逐字反向解码校验并标出防套错例外。',
    ragBias: 'balanced',
    isBuiltIn: true,
    systemInstruction:
      '【专项技能：认知速记口诀师 (mnemonic_master)】严禁为了押韵而篡改、遗漏或捏造学科原意！严格按以下 5 步输出：\n1. **原子考眼拆解**：先剥离出 3–6 个最核心且不可省略的原始要点（保留英文术语）；\n2. **双方案短口诀**：分别给出「短句顺口溜」和「画面/首字联想法」各 1 个，每条口诀正文严格 **≤ 28 字**；\n3. **100% 逐字反向解码校验表**：用表格把推荐口诀的每个字/词严格映射回原始要点，确认零漏项、零篡改；\n4. **防套错例外提醒**：用 1 句话指出该口诀不适用的边界或考试最爱挖的坑；\n5. **统一可提取区块**：在文末单独输出一行标准引用块，格式严格为：\n> **速记口诀**：<最佳 1 条 ≤28 字口诀正文>',
    starterPrompt: '请用 5 步防幻觉口诀法，帮我为当前核心知识点提炼一条忠于原意的速记口诀并附上逐字解码表。',
  },
] as const;

export const ALL_BUILT_IN_AGENTS: readonly AiPromptMode[] = [
  ...BUILT_IN_PROMPT_MODES,
  ...EXTENDED_EXPERT_AGENTS,
];

/** The 6 primary expert agents featured in the unified Agent + Skills workbench picker. */
export const CORE_EXPERT_AGENT_IDS = [
  'tutor_balanced',
  'socratic_guide',
  'feynman_intuition',
  'exam_trap',
  'code_architect',
  'project_retro',
] as const;

/** Additional workflow-focused built-in modes preserved for seamless compatibility. */
export const WORKFLOW_PROMPT_MODE_IDS = [
  'step_derivation',
  'cram_quiz',
  'drill_from_errors',
  'exam_coach',
  'mnemonic_master',
] as const;

/**
 * Strictly O(N) single-pass line scanner extracting the standardized mnemonic callout
 * (`> **速记口诀**：...` or `> **Mnemonic**: ...`) with zero backtracking regexes (ReDoS-proof).
 */
export function extractMnemonicBlock(markdown: string): string | null {
  if (typeof markdown !== 'string' || !markdown) return null;
  const lines = markdown.split(/\r?\n/);
  const prefixes = [
    '**速记口诀**：',
    '**速记口诀**:',
    '速记口诀：',
    '速记口诀:',
    '**Mnemonic**:',
    '**Mnemonic**：',
    'Mnemonic:',
  ];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (!line.startsWith('>')) continue;
    while (line.startsWith('>')) {
      line = line.slice(1).trimStart();
    }
    for (const prefix of prefixes) {
      if (line.startsWith(prefix)) {
        const body = line.slice(prefix.length).trim();
        if (body.length > 0) {
          return body.slice(0, 200);
        }
      }
    }
  }
  return null;
}

export type AiSkillId = 'cite' | 'pitfall' | 'compare' | 'derive' | 'quiz' | 'draw';

export interface AiMountableSkill {
  id: AiSkillId;
  slash: `/${AiSkillId}`;
  labelZh: string;
  labelEn: string;
  shortZh: string;
  shortEn: string;
  descriptionZh: string;
  descriptionEn: string;
  instruction: string;
}

export const MOUNTABLE_AI_SKILLS: readonly AiMountableSkill[] = [
  {
    id: 'cite',
    slash: '/cite',
    labelZh: '强制溯源 [S#]',
    labelEn: 'Strict Citations [S#]',
    shortZh: '溯源',
    shortEn: 'Cite',
    descriptionZh: '要求每个核心结论都标注来自本课材料的 [S#] 出处编号，拒绝无依据发挥。',
    descriptionEn: 'Cite [S#] source markers from course notes for every core claim.',
    instruction:
      '【挂载技能 /cite】每条关键定义、定理、步骤或对比结论后必须标注对应的来源编号 `[S#]`（仅使用 `<turn_context>` 中实际提供的 `[S#]` 编号，严禁编造编号）。若某句来自笔记外补充，请显式标注「笔记外补充」。',
  },
  {
    id: 'pitfall',
    slash: '/pitfall',
    labelZh: '易错反例',
    labelEn: 'Pitfalls & Counterexamples',
    shortZh: '反例',
    shortEn: 'Pitfall',
    descriptionZh: '补充 1–2 个反直觉边界反例、高频混淆误区与快速避坑判别口诀。',
    descriptionEn: 'Add 1–2 sharp counterexamples, edge cases, and trap-avoidance rules.',
    instruction:
      '【挂载技能 /pitfall】在核心解释后额外给出「高频易错与反例」小节：列出 1–2 个最容易踩坑的边界条件或反例，说明为什么常见直觉会错，并附一句速记判别法。',
  },
  {
    id: 'compare',
    slash: '/compare',
    labelZh: '对比矩阵',
    labelEn: 'Comparison Matrix',
    shortZh: '对比',
    shortEn: 'Compare',
    descriptionZh: '自动提取核心维度，用 Markdown 对比表格横向拆解易混概念或方案差异。',
    descriptionEn: 'Render a structured Markdown table contrasting confusable concepts or options.',
    instruction:
      '【挂载技能 /compare】优先使用精炼 Markdown 表格按「核心机制 / 适用前提 / 优点 / 局限 / 典型场景」横向对比相关概念或方案，并在表后用 2 句话总结选用决策树。',
  },
  {
    id: 'derive',
    slash: '/derive',
    labelZh: '分步推导',
    labelEn: 'Step-by-Step Derivation',
    shortZh: '推导',
    shortEn: 'Derive',
    descriptionZh: '使用规范 LaTeX 符号，按已知条件 → 每步依据 → 中间验证 → 结论逐步演算。',
    descriptionEn: 'Walk through formal derivations step-by-step with explicit assumptions.',
    instruction:
      '【挂载技能 /derive】按「已知条件 -> 每步依据的定理/性质 -> 中间结果核验 -> 最终结论」逐行推导，所有数学式使用规范 LaTeX（`$...$` / `$$...$$`），不得跳过关键代数或逻辑变形。',
  },
  {
    id: 'quiz',
    slash: '/quiz',
    labelZh: '出题反测',
    labelEn: 'Self-Check Quiz',
    shortZh: '反测',
    shortEn: 'Quiz',
    descriptionZh: '在答复结尾生成 1–2 道检验理解的短题，先隐藏答案再给逐项解析。',
    descriptionEn: 'Append 1–2 quick comprehension checks with answers tucked at the end.',
    instruction:
      '【挂载技能 /quiz】在正文讲解末尾附加「即时反测」：出 1–2 道检验真正理解（而非死记）的短题或辨析题；先给题目与思考提示，再在分隔线后统一给出参考答案与逐项解析。',
  },
  {
    id: 'draw',
    slash: '/draw',
    labelZh: '绘图与图解',
    labelEn: 'Diagrams & Visuals',
    shortZh: '图解',
    shortEn: 'Draw',
    descriptionZh: '流程/架构/时序/ER 图优先输出本地 Mermaid；空间/类比插图输出受控绘图工单。',
    descriptionEn: 'Output local Mermaid for diagrams, or a controlled image-gen spec for visual analogies.',
    instruction:
      '【挂载技能 /draw】请智能选择最佳图解形式：\n1) 若适合流程图、架构图、时序图、状态机、ER 图或类图，直接输出语法正确的标准 ```mermaid 代码块（节点文字简短清晰、避免未转义特殊引号），本地零成本秒渲染；\n2) 若用户明确需要空间原理、生活类比、科普插画或概念视觉海报，先输出中文教学说明，再在独立一行输出一条受控绘图工单：`<!--sk-image-gen:{"prompt":"detailed English illustration prompt, clean academic diagram style, minimal text","aspectRatio":"16:9","caption":"图注中文说明"}-->`（prompt 保持精准英文视觉描述，避免复杂文字）。',
  },
] as const;

const SKILL_BY_ID = new Map<AiSkillId, AiMountableSkill>(
  MOUNTABLE_AI_SKILLS.map((s) => [s.id, s]),
);

export function getMountableSkillById(id: string): AiMountableSkill | undefined {
  return SKILL_BY_ID.get(id as AiSkillId);
}

export interface AiStyleSliders {
  /** 1 = concise, 2 = balanced, 3 = thorough */
  conciseness: 1 | 2 | 3;
  /** 1 = intuitive, 2 = balanced, 3 = formal/rigorous */
  rigor: 1 | 2 | 3;
  /** 1 = minimal analogies, 2 = balanced, 3 = rich analogies */
  analogy: 1 | 2 | 3;
}

export const DEFAULT_AI_STYLE_SLIDERS: AiStyleSliders = {
  conciseness: 2,
  rigor: 2,
  analogy: 2,
};

const STYLE_SLIDERS_STORAGE_KEY = 'scholarkit:ai-style-sliders:v1';

function clampStyleLevel(raw: unknown): 1 | 2 | 3 {
  if (raw === 1 || raw === '1') return 1;
  if (raw === 3 || raw === '3') return 3;
  return 2;
}

export function loadAiStyleSliders(): AiStyleSliders {
  if (typeof window === 'undefined') return { ...DEFAULT_AI_STYLE_SLIDERS };
  try {
    const raw = window.localStorage.getItem(STYLE_SLIDERS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AI_STYLE_SLIDERS };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      conciseness: clampStyleLevel(parsed.conciseness),
      rigor: clampStyleLevel(parsed.rigor),
      analogy: clampStyleLevel(parsed.analogy),
    };
  } catch {
    return { ...DEFAULT_AI_STYLE_SLIDERS };
  }
}

export function saveAiStyleSliders(next: AiStyleSliders): AiStyleSliders {
  const normalized: AiStyleSliders = {
    conciseness: clampStyleLevel(next.conciseness),
    rigor: clampStyleLevel(next.rigor),
    analogy: clampStyleLevel(next.analogy),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STYLE_SLIDERS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage errors
    }
  }
  return normalized;
}

/**
 * Extracts one or more leading `/skill` directives from composer input
 * (e.g. `"/cite /compare 对比 2PC 和 3PC"` -> `{ skillIds: ['cite', 'compare'], cleanedQuery: '对比 2PC 和 3PC' }`).
 */
export function parseLeadingSlashSkills(rawInput: string): {
  skillIds: AiSkillId[];
  cleanedQuery: string;
} {
  let rest = rawInput.trimStart();
  const skillIds: AiSkillId[] = [];
  const seen = new Set<AiSkillId>();

  while (rest.startsWith('/')) {
    const match = rest.match(/^\/([a-zA-Z0-9_-]+)(?:\s+|$)/);
    if (!match) break;
    const token = match[1].toLowerCase() as AiSkillId;
    if (!SKILL_BY_ID.has(token)) break;
    if (!seen.has(token)) {
      seen.add(token);
      skillIds.push(token);
    }
    rest = rest.slice(match[0].length).trimStart();
  }

  return {
    skillIds,
    cleanedQuery: rest.trim(),
  };
}

/**
 * Composes the active expert agent instruction + non-default style slider nudges
 * + mounted/inline skills cleanly without duplicating text when defaults are active.
 */
export function composeAgentAndSkillsInstruction(
  mode: AiPromptMode,
  sliders?: Partial<AiStyleSliders> | null,
  mountedSkillIds?: readonly AiSkillId[],
): string {
  const parts: string[] = [mode.systemInstruction];

  const conciseness = clampStyleLevel(sliders?.conciseness);
  const rigor = clampStyleLevel(sliders?.rigor);
  const analogy = clampStyleLevel(sliders?.analogy);

  const styleDirectives: string[] = [];
  if (conciseness === 1) {
    styleDirectives.push('篇幅偏好【极简】：直奔结论与关键清单，删除铺垫与客套。');
  } else if (conciseness === 3) {
    styleDirectives.push('篇幅偏好【详尽】：把背景动机、中间细节与边界情形讲透，避免一笔带过。');
  }
  if (rigor === 1) {
    styleDirectives.push('严谨度偏好【通俗直观】：尽量用自然语言和具体例子解释，公式仅保留最核心的一条。');
  } else if (rigor === 3) {
    styleDirectives.push('严谨度偏好【严格形式化】：明确前置公理、符号定义、充要条件与边界反例。');
  }
  if (analogy === 1) {
    styleDirectives.push('类比偏好【克制直讲】：少用生活类比，直接围绕学科/工程本原机制阐述。');
  } else if (analogy === 3) {
    styleDirectives.push('类比偏好【丰富类比】：为抽象机制配 1–2 个贴切生活或系统工程类比并指出类比边界。');
  }

  if (styleDirectives.length > 0) {
    parts.push(`【讲解风格调节】${styleDirectives.join(' ')}`);
  }

  if (mountedSkillIds && mountedSkillIds.length > 0) {
    const seen = new Set<AiSkillId>();
    for (const sid of mountedSkillIds) {
      if (seen.has(sid)) continue;
      const skill = SKILL_BY_ID.get(sid);
      if (!skill) continue;
      seen.add(sid);
      parts.push(skill.instruction);
    }
  }

  return parts.join('\n\n');
}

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
    const builtIn = ALL_BUILT_IN_AGENTS.find((m) => m.id === id);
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

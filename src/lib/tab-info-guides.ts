import type { TabScopedInfoGuide } from '@/components/ui/page-info-button';
import type { UiLocale } from '@/lib/i18n';

export type AppearanceGuideTabKey = 'theme' | 'annotations' | 'typography' | 'language';
export type AiSettingsGuideTabKey = 'connection' | 'models' | 'thinking' | 'media_rag' | 'transport';
export type AiPromptManagerGuideTabKey = 'agents' | 'macros' | 'selection';
export type ExportCenterGuideTabKey = 'json' | 'ai_pack' | 'local_mount';
export type ShortcutHelpGuideTabKey = 'all' | 'global' | 'module' | 'flashcards' | 'exam';
export type ContextDrawerGuideTabKey = 'concept' | 'question' | 'annotations' | 'ai';
export type AiMemoryDrawerGuideTabKey = 'all' | 'preference' | 'misconception' | 'mnemonic' | 'exam_focus';
export type ClozeStudioGuideTabKey = 'front' | 'back';

const APPEARANCE_GUIDES_ZH: Record<AppearanceGuideTabKey, TabScopedInfoGuide> = {
  theme: {
    tabLabel: '配色主题',
    what: '切换浅色或深色外观，挑选内置学习主题，并按需微调底色、正文字色与强调色。',
    outcome: '长时间看讲义、刷卡和模考更舒适护眼，同时通过实时对比度检测保证文字清晰易读。',
    how: [
      '先在顶部切换「浅色」或「深色」，预览对应模式下的主题色卡。',
      '点击任意主题卡片即可全站即时生效，无需刷新页面。',
      '如需个性化微调，可在下方用取色器或输入十六进制色号覆盖核心色，不满意可随时一键恢复预设。',
    ],
    tips: [
      '深浅模式与自定义色标会自动保存在本机，下次打开页面保持一致。',
    ],
  },
  annotations: {
    tabLabel: '标注与色标',
    what: '统一管理 5 种学习颜色在「标旗」「文本高亮」「批注下划线」里的个人备注含义，并可微调各色同色系深浅。',
    outcome: '让 5 种颜色完全按你自己的复习体系分工，在全站筛选栏和色点悬停时一眼想起每种颜色代表什么。',
    how: [
      '先在上方切换「标旗 / 文本高亮 / 评注下划线」频道查看对应 5 色列表。',
      '在颜色右侧输入简短的个人用途备注（如「必考公式」「待复习」），输入即自动保存。',
      '觉得某色偏亮或偏暗时，可点击该颜色在同色系范围内柔和微调，随时支持一键恢复默认。',
    ],
  },
  typography: {
    tabLabel: '排版与宽度',
    what: '调节全站页面展示宽度（4 档），并分别设定讲义正文、代码公式与 AI 对话三个区域的字体与字号。',
    outcome: '大屏下可从容展开更多知识卡与图表，精读时则获得如纸书般舒适的行宽与清晰层级，三区互不干扰。',
    how: [
      '先在顶部选择「页面显示宽度」档位，预览条与下方读数会同步显示正文、分屏和闪卡宽度。',
      '分别为讲义正文、代码与 AI 对话挑选喜欢的字体组合，通过卡片内的示例文字直观对比。',
      '按需微调字号大小；如果想回到最初观感，点左下角即可一键恢复全部默认外观。',
    ],
  },
  language: {
    tabLabel: '界面语言',
    what: '切换菜单、按钮和提示文字的界面语言（简体中文 / English），并管理界面简洁度等显示偏好。',
    outcome: '让系统界面与你习惯的学习语言保持一致，切换后立即生效且不影响已有笔记和学习记录。',
    how: [
      '在界面语言卡片中直接点选「简体中文」或「English」。',
      '界面文案会立刻切换；讲义正文的中英双语显示仍可在顶栏独立控制。',
      '如有需要，可同步调整界面显示偏好，随时切换无负担。',
    ],
  },
};

const APPEARANCE_GUIDES_EN: Record<AppearanceGuideTabKey, TabScopedInfoGuide> = {
  theme: {
    tabLabel: 'Color Theme',
    what: 'Switch between light and dark modes, choose built-in study themes, and fine-tune background, text, and accent colors.',
    outcome: 'Makes long reading, flashcard, and exam sessions gentler on your eyes while keeping text contrast easy to read.',
    how: [
      'Choose Light or Dark at the top to browse matching preset palettes.',
      'Click any theme card to apply it across the entire workspace immediately.',
      'Optionally adjust the three core colors below with the color picker or hex code, checking the contrast badge as you go.',
    ],
    tips: [
      'Your theme choice and color tweaks are saved locally and applied immediately on your next visit.',
    ],
  },
  annotations: {
    tabLabel: 'Annotations & Colors',
    what: 'Name what each of the 5 study colors means to you across flags, text highlights, and note underlines, and gently tune each shade.',
    outcome: 'Turns all 5 colors into your own personal study shorthand that stays consistent across popovers, tooltips, and filters.',
    how: [
      'Switch between Flags, Text Highlights, and Note Underlines to view each channel.',
      'Type a short personal label next to any color (for example "Key Formula" or "Ask Later") — changes save automatically.',
      'Adjust any color within its soft hue range if it feels too bright or muted, or reset defaults anytime.',
    ],
  },
  typography: {
    tabLabel: 'Typography & Width',
    what: 'Set the overall page width across 4 tiers and independently pick fonts and sizes for study notes, code blocks, and AI replies.',
    outcome: 'Uses wide monitors cleanly for cards and charts while keeping reading lines comfortable and scannable across all three areas.',
    how: [
      'Select one of the 4 display width presets at the top and check the live preview bar underneath.',
      'Pick font families for Study Body, Code, and AI Chat using the live preview samples on each card.',
      'Adjust text sizes to taste, or use the bottom-left reset button to restore defaults anytime.',
    ],
  },
  language: {
    tabLabel: 'Language',
    what: 'Switch menus, buttons, and helper text between Simplified Chinese and English, along with interface density preferences.',
    outcome: 'Aligns the interface language with how you prefer to study without changing your saved progress or note content.',
    how: [
      'Select Simplified Chinese or English from the language options.',
      'All menus and labels update instantly; note bilingual display modes remain controlled independently in the top bar.',
      'Adjust any interface preference toggles below whenever you want a simpler or fuller layout.',
    ],
  },
};

export function getAppearanceTabGuides(
  locale: UiLocale,
): Record<AppearanceGuideTabKey, TabScopedInfoGuide> {
  return locale === 'en' ? APPEARANCE_GUIDES_EN : APPEARANCE_GUIDES_ZH;
}

const AI_SETTINGS_GUIDES_ZH: Record<AiSettingsGuideTabKey, TabScopedInfoGuide> = {
  connection: {
    tabLabel: '连接与密钥',
    what: '挑选你使用的 AI 服务商（官方、云聚合或本地模型），填入接口地址与 API 密钥，并设置本地保护密码。',
    outcome: '快速打通 AI 助教对话能力，同时你的密钥仅加密保存在本机浏览器中，不会上传给无关服务器。',
    how: [
      '在左侧选择已有配置或点击新建，选好服务商预设会自动填入接口地址。',
      '填入你的 API 密钥（使用本机离线模型可留空）；首次保存时按提示设置一个 4 位以上的本地保护密码。',
      '点击测试连接确认畅通后保存，即可进入下一步选择具体模型。',
    ],
    tips: [
      '本地保护密码只需在重启浏览器后首次用 AI 时输入一次，看笔记、刷卡和刷题不会弹窗打扰。',
    ],
  },
  models: {
    tabLabel: '模型与参数',
    what: '拉取或手动添加可用模型，指定当前对话默认模型，并按需调节回答长度、上下文记忆量与发散度。',
    outcome: '在响应轻快的日常答疑模型与擅长推导的深度模型之间按需切换，避免回答过短被截断或过于冗长。',
    how: [
      '点击「拉取模型列表」自动读取服务商支持的模型，或直接输入模型名称手动添加。',
      '点击要使用的模型设为默认，可通过图标辨认它是否支持深度推理或看图能力。',
      '日常使用保持默认参数即可；若长题解析容易截断，可适当调大最大输出字数上限。',
    ],
  },
  thinking: {
    tabLabel: '思考与扩展',
    what: '为支持深度推理的模型调节思考力度，并按需填写附加请求参数或自定义请求头（普通用户可直接跳过）。',
    outcome: '攻克复杂证明与综合大题时让 AI 展开更扎实的推理链，日常快问快答时则可降低思考档位提速。',
    how: [
      '如果当前模型支持深度思考，直接拖动滑块选择偏好的思考强度。',
      '仅在使用特殊中转服务或有额外接口参数需求时，再展开下方的自定义扩展区域填写。',
      '保存设置后，回到 AI 助教对话即可生效。',
    ],
  },
  media_rag: {
    tabLabel: '向量与生图',
    what: '选配语义向量检索、AI 配图生成与联网查询能力，帮助教更精准地定位跨章节资料并图文并茂地讲解。',
    outcome: '提问时即使措辞和讲义原文不完全一致，也能按意思搜出相关知识卡，并在需要时直接画图辅助理解。',
    how: [
      '需要增强跨章节语义查找时，开启向量检索并配置模型，随后为当前课程生成本地索引。',
      '希望助教支持绘制示意图或查最新公开资料时，按需开启生图或联网开关并填好对应配置。',
      '本页功能全为选配，不配置也完全不影响常规课程答疑。',
    ],
  },
  transport: {
    tabLabel: '传输与密码',
    what: '管理网络超时与浏览器跨域代理，以及本地密钥保护锁的解锁、修改密码、立即锁定与清空重置。',
    outcome: '遇到网络超时或跨域受阻时能快速排障，并随时安全掌控本机密钥的加锁与重置。',
    how: [
      '如遇浏览器跨域拦截提示，可查看代理状态并按需开启同源代理，或调高请求超时秒数。',
      '离开公用电脑前可点「立即锁定」保护密钥，或随时在此修改本地保护密码。',
      '若忘记保护密码，可一键重置清空密钥再重填——这绝不会影响你的笔记、错题和闪卡进度。',
    ],
  },
};

const AI_SETTINGS_GUIDES_EN: Record<AiSettingsGuideTabKey, TabScopedInfoGuide> = {
  connection: {
    tabLabel: 'Connect & Key',
    what: 'Choose an AI provider preset (official, cloud aggregator, or local), enter the endpoint and API key, and set a local protection password.',
    outcome: 'Gets AI Tutor ready in minutes while keeping your keys encrypted strictly inside your own browser.',
    how: [
      'Pick an existing profile on the left or create a new one from a provider preset to auto-fill the endpoint.',
      'Paste your API key (optional for local models), and set a 4+ character local protection password on first save.',
      'Run a quick connection check and save to continue choosing your preferred model.',
    ],
    tips: [
      'Your local password is only asked once per browser restart when using AI — reading, flashcards, and exams never prompt for it.',
    ],
  },
  models: {
    tabLabel: 'Models',
    what: 'Fetch or manually add models from your provider, set the active default model, and adjust response length or creativity.',
    outcome: 'Lets you switch cleanly between fast everyday Q&A models and stronger reasoning models without cut-off answers.',
    how: [
      'Click Fetch Models to pull available models from your provider, or type a model ID manually.',
      'Select your preferred default model and check capability icons (reasoning, vision, tools).',
      'Keep default parameters for daily study, or raise max output tokens if long explanations get truncated.',
    ],
  },
  thinking: {
    tabLabel: 'Thinking',
    what: 'Tune reasoning depth for thinking-capable models and configure optional extra request parameters or custom headers.',
    outcome: 'Gives deeper step-by-step derivations for tough problems, or quicker replies when you only want a concise reminder.',
    how: [
      'Use the effort slider to pick how deeply a reasoning model should think before replying.',
      'Leave the collapsible advanced JSON fields untouched unless a custom proxy specifically asks for them.',
      'Save your changes and start chatting right away in AI Tutor.',
    ],
  },
  media_rag: {
    tabLabel: 'Search & Image',
    what: 'Optionally configure semantic note search (embeddings), diagram image generation, and web search tools for AI Tutor.',
    outcome: 'Helps AI find related concepts across modules by meaning even with different wording, and draw visuals when helpful.',
    how: [
      'Enable semantic search and pick an embedding provider if you want meaning-based retrieval across course notes.',
      'Optionally turn on image generation or web search and provide their endpoints/keys.',
      'Everything on this tab is optional — regular AI Tutor conversations work out of the box without it.',
    ],
  },
  transport: {
    tabLabel: 'Transport & Lock',
    what: 'Adjust request timeouts, browser proxy settings, and manage your local key lock (unlock, change password, lock now, or reset keys).',
    outcome: 'Helps troubleshoot network or browser CORS blocks and keeps you in full control of local key privacy.',
    how: [
      'If browser requests are blocked by CORS, enable the same-origin proxy option when available or increase timeout seconds.',
      'Click Lock Now before stepping away from a shared device, or rotate your local password anytime.',
      'If you ever forget your local password, reset stored keys here — your notes, exams, and flashcards stay completely untouched.',
    ],
  },
};

export function getAiSettingsTabGuides(
  locale: UiLocale,
): Record<AiSettingsGuideTabKey, TabScopedInfoGuide> {
  return locale === 'en' ? AI_SETTINGS_GUIDES_EN : AI_SETTINGS_GUIDES_ZH;
}

const AI_PROMPT_MANAGER_GUIDES_ZH: Record<AiPromptManagerGuideTabKey, TabScopedInfoGuide> = {
  agents: {
    tabLabel: '专家角色与规范',
    what: '浏览内置教学角色、新建或复制微调专属 AI 角色，并可补充个人偏好的讲解配图风格。',
    outcome: '在不同学习阶段一键切换对应讲课风格（如启发式拆解、考前极简串讲或错题变式训练），不用反复重写要求。',
    how: [
      '点击「新建角色预设」填写名称、教学指令和检索侧重，或点下方内置角色旁的复制图标直接微调。',
      '如需微调图表观感，在顶部「绘图风格偏好」输入框写一句偏好并保存即可。',
      '保存后回到 AI 助教面板，即可在角色选择器中随时启用。',
    ],
  },
  macros: {
    tabLabel: '/ 快捷宏',
    what: '查看 5 个内置 `/` 命令，并创建自己的快捷提问模板，在聊天框输入 `/` 即可快速调出。',
    outcome: '把常问的长指令缩成一个简短口令，支持自动联动角色、联网或绘图开关，省去反复打字。',
    how: [
      '先浏览上方系统保留的 5 个核心 `/` 指令，避免触发词重名。',
      '点击新建快捷宏，设置简短的触发词与提问模板，并按需勾选自动切换的角色或工具开关。',
      '选择「预填到输入框」或「直接发送」，保存后在 AI 聊天框敲 `/` 即可使用。',
    ],
  },
  selection: {
    tabLabel: '划词工具栏',
    what: '自定义看讲义划选文字后弹出的悬浮动作条，可增删按钮、调整先后顺序、修改提示词或临时关闭某按钮。',
    outcome: '阅读中碰到难句、术语或公式，一划一点就按你最顺手的方式让 AI 拆解，不必来回复制粘贴。',
    how: [
      '用列表右侧开关控制是否显示，用上下箭头把最常用的按钮排到最前面。',
      '点击编辑或新建按钮，在模板中使用 `{{selection}}` 代表你划选的原文，并选好图标和触发方式。',
      '想恢复初始配置时，可随时一键还原默认划词工具栏。',
    ],
  },
};

const AI_PROMPT_MANAGER_GUIDES_EN: Record<AiPromptManagerGuideTabKey, TabScopedInfoGuide> = {
  agents: {
    tabLabel: 'Roles & Visual Spec',
    what: 'Browse built-in tutor roles, create or clone your own custom AI roles, and add an optional visual diagram style preference.',
    outcome: 'Switch teaching styles in one click (such as step-by-step derivation, cram summary, or drill coach) without retyping instructions.',
    how: [
      'Click New Custom Role to define a role name, teaching instructions, and note retrieval focus, or clone any built-in role below.',
      'Optionally add a short visual style preference in the top card without altering core formatting rules.',
      'Save and select your custom role directly inside the AI Tutor panel.',
    ],
  },
  macros: {
    tabLabel: 'Slash Macros (/)',
    what: 'Review the 5 built-in slash commands and create your own custom `/` shortcuts with reusable prompt templates.',
    outcome: 'Turns repeated long prompts into a single short `/command` that can even switch roles or toggle search/drawing automatically.',
    how: [
      'Check the 5 reserved built-in commands at the top so your custom trigger name does not collide.',
      'Create a new macro with a short trigger word, prompt template, and optional linked role or tool toggles.',
      'Choose whether it prefills the input box or sends immediately, then type `/` in AI Tutor to run it.',
    ],
  },
  selection: {
    tabLabel: 'Selection Toolbar',
    what: 'Customize the floating action bar that appears when you highlight text in notes — add, edit, reorder, or toggle buttons.',
    outcome: 'Lets you break down tricky sentences, formulas, or terms in one click straight from your reading view.',
    how: [
      'Toggle buttons on/off and use the up/down arrows to keep your favorite actions first.',
      'Edit or add an action using `{{selection}}` in the template to insert the highlighted text automatically.',
      'Use the reset option anytime if you want to restore the default toolbar actions.',
    ],
  },
};

export function getAiPromptManagerTabGuides(
  locale: UiLocale,
): Record<AiPromptManagerGuideTabKey, TabScopedInfoGuide> {
  return locale === 'en' ? AI_PROMPT_MANAGER_GUIDES_EN : AI_PROMPT_MANAGER_GUIDES_ZH;
}

const EXPORT_CENTER_GUIDES_ZH: Record<ExportCenterGuideTabKey, TabScopedInfoGuide> = {
  json: {
    tabLabel: 'JSON 备份与恢复',
    what: '按模块选择导出学习进度快照（掌握度、高亮批注、错题、记忆卡、收藏夹等），或导入历史文件安全合并恢复。',
    outcome: '换设备或清理浏览器缓存前安心留档；导出文件自动隔离 API 密钥，导入部分切片也不会覆盖掉本地其他数据。',
    how: [
      '勾选本次要包含的数据模块（如需分享给同学，建议取消勾选个人学习记忆）。',
      '如果只想导出特定章节或标旗内容，可展开上方「精细组合筛选」精准限定知识点范围。',
      '点击下载 JSON 快照保存；恢复时点击导入并选择备份文件即可安全合并。',
    ],
    tips: [
      '长期积累的旧复习流水可在本页一键归档清理，不会丢失每日学习统计图表。',
    ],
  },
  ai_pack: {
    tabLabel: 'AI 知识复习包',
    what: '把你选中的错题、薄弱知识点、标旗重点、个人批注与对应讲义打包成一份干净的 Markdown 资料，并附带提问指令。',
    outcome: '即使不接入内置 API，也能一键复制贴给 ChatGPT、DeepSeek、Claude 或 Gemini 做定向补题与弱项急救。',
    how: [
      '先挑选适合的打包模板：基于错题变式补题、薄弱点诊断与急救，或纯净资料包。',
      '按需勾选要纳入的错题范围、低熟练度概念、标旗卡片或个人批注，确认估算字数合适。',
      '点击「一键复制」或下载 `.md` 文件，直接粘贴到外部 AI 对话框即可开始练习。',
    ],
  },
  local_mount: {
    tabLabel: '保存方式与挂载',
    what: '把学习进度直接绑定到你电脑硬盘里的单个本地文件，实现改动自动写入与纯本地隐私保存。',
    outcome: '你的笔记批注和复习记录像普通文档一样稳稳存在自己的文件夹里，不怕浏览器意外清理本地存储。',
    how: [
      '点击新建本地进度文件或挂载已有文件，在系统弹框中选定保存位置并授予读写权限。',
      '挂载成功后，日常刷卡、评分与批注会自动同步写入该文件，页签旁会显示绿点状态。',
      '下次重新打开页面若提示需重新授权，点一下重连即可无缝恢复同步，随时可安全解除挂载。',
    ],
  },
};

const EXPORT_CENTER_GUIDES_EN: Record<ExportCenterGuideTabKey, TabScopedInfoGuide> = {
  json: {
    tabLabel: 'JSON Backup & Restore',
    what: 'Export chosen slices of your study progress (mastery, notes, mistakes, flashcards, collections) or safely merge an existing backup file.',
    outcome: 'Keeps your progress safe before switching devices or clearing browser data — API keys are never exported and partial imports never wipe unselected data.',
    how: [
      'Check the data sections you want to include (uncheck Personal AI Memories if sharing a file with classmates).',
      'Optionally turn on the Granular Rule Filter to export only specific modules, flags, or mastery levels.',
      'Download your JSON snapshot, or click Import to safely merge a saved backup back into your workspace.',
    ],
    tips: [
      'You can prune old raw review logs older than 180 days here without losing your daily study charts.',
    ],
  },
  ai_pack: {
    tabLabel: 'AI Study Pack',
    what: 'Compile your chosen mistakes, weak concepts, flagged cards, notes, and lecture context into a structured Markdown pack with ready-to-use prompts.',
    outcome: 'Lets you paste focused study context straight into ChatGPT, DeepSeek, Claude, or Gemini for targeted drills without configuring an API key.',
    how: [
      'Pick a template: Targeted Variant Drills, Weakness Diagnosis, or Clean Context Pack.',
      'Toggle which mistakes, weak concepts, flags, or personal notes to include and review the live size estimate.',
      'Copy to clipboard or download the `.md` file and paste it into your preferred external AI assistant.',
    ],
  },
  local_mount: {
    tabLabel: 'Storage & Local Mount',
    what: 'Link your browser study progress directly to a local file on your computer for automatic writes and file-backed privacy.',
    outcome: 'Stores your study history like a regular document in your own folder so browser cache resets cannot erase your work.',
    how: [
      'Click to create a new local progress file or open an existing one and grant folder/file permission.',
      'Once connected, ratings, annotations, and flashcards write automatically and the tab shows a green dot.',
      'If a fresh browser session asks to reconnect permission, click Reconnect — or unmount anytime without data loss.',
    ],
  },
};

export function getExportCenterTabGuides(
  locale: UiLocale,
): Record<ExportCenterGuideTabKey, TabScopedInfoGuide> {
  return locale === 'en' ? EXPORT_CENTER_GUIDES_EN : EXPORT_CENTER_GUIDES_ZH;
}

const SHORTCUT_HELP_GUIDES_ZH: Record<ShortcutHelpGuideTabKey, TabScopedInfoGuide> = {
  all: {
    tabLabel: '全部快捷键',
    what: '集中查阅、检索并自定义全站所有键盘快捷键，顶部同时列出数字键 1–5 评分与 6–0 五色标旗的快捷排布。',
    outcome: '熟练后翻卡、评分、标旗和搜索几乎不用碰鼠标，并可按自己的习惯改键，冲突时会自动提醒。',
    how: [
      '在上方搜索框输入功能名或按键字母，快速过滤找到目标快捷键。',
      '点击任意可自定义按键块进入录制，直接按下新按键即可保存（按 Esc 取消、按 Backspace 解绑）。',
      '改乱了可点行尾还原图标复原单个按键，或点右上角一键恢复全部默认按键。',
    ],
  },
  global: {
    tabLabel: '全局导航',
    what: '管理全站任何页面都能触发的通用按键，涵盖快速搜索、命令面板、左右侧栏开关、AI 助教与筛选面板。',
    outcome: '在讲义、复习和复盘之间秒速切换视图与抽屉，不必反复用鼠标去角落找图标。',
    how: [
      '先记住快速搜索、命令面板和开关侧栏这几个最高频按键，马上能明显提速。',
      '带锁标记的按键（如 Esc 逐层关闭浮层）属于系统防卡死保底键，不支持修改。',
      '其余全局键均可点击重新录制，若与其他动作冲突可在提示条中一键替换。',
    ],
  },
  module: {
    tabLabel: '讲义学习',
    what: '专用于讲义章节精读的快捷操作，包括切换上下张知识卡、1–5 掌握度打分、6–0 五色标旗、收藏、批注与问 AI。',
    outcome: '边看讲义边顺手敲数字键打分标旗，一气呵成完成一章精读与重点标记。',
    how: [
      '在章节页按上下切卡键锁定当前正在阅读的知识卡。',
      '直接按 1–5 评掌握度（再按一次清除），按 6–0 立刻加上或取消对应颜色的旗帜。',
      '有疑问或灵感时直接按批注键或问 AI 键，会自动关联当前卡片内容。',
    ],
  },
  flashcards: {
    tabLabel: '闪卡复习',
    what: '专用于沉浸刷卡界面的高频按键，覆盖翻面、1–4 记忆评分、快捷下一张、撤回评分以及给当前卡标旗收藏。',
    outcome: '刷卡时眼睛盯住卡片内容、手指轻敲即可连续回忆和评分，轻松保持专注节奏。',
    how: [
      '先回忆正面问题，按翻面键查看答案，再按 1–4 对应「重来 / 困难 / 良好 / 简单」评分。',
      '手快评错了可立刻按撤回键或上一张键，自动退回上一卡并清除刚才的评分。',
      '遇到难题或易错卡，翻面前后都能随时按标旗或收藏键留档。',
    ],
  },
  exam: {
    tabLabel: '练习与模考',
    what: '专用于练习与模考界面的答题按键，支持快速切题、直接勾选选项以及给拿不准的题目插旗待查。',
    outcome: '刷选择题时减少鼠标来回点选的疲劳感，把精力集中在审题和排除干扰项上。',
    how: [
      '直接按数字或字母选项键勾选答案（多选题再按一次可取消选择）。',
      '碰到犹豫的题按标旗键做记号再切下一题，交卷前集中回看已标旗题目。',
      '在主观题输入框里打字时快捷键会自动暂停，完全不会误触切题。',
    ],
  },
};

const SHORTCUT_HELP_GUIDES_EN: Record<ShortcutHelpGuideTabKey, TabScopedInfoGuide> = {
  all: {
    tabLabel: 'All Shortcuts',
    what: 'Browse, search, and customize every keyboard shortcut across the app, with the top legend showing 1–5 mastery and 6–0 flag keys.',
    outcome: 'Lets you navigate, rate, flag, and review almost hands-free while automatically alerting you if two bindings conflict.',
    how: [
      'Type an action name or key into the search box to find any shortcut immediately.',
      'Click any customizable key badge to record a new combo (Esc cancels, Backspace unbinds).',
      'Restore a single action with its row reset icon, or click Reset All at the top right anytime.',
    ],
  },
  global: {
    tabLabel: 'Global',
    what: 'Manage shortcuts that work from any page, including quick search, command palette, sidebars, AI Tutor, and filters.',
    outcome: 'Jump between modules, search results, and drawers in a split second without hunting for small toolbar buttons.',
    how: [
      'Start with 2–3 high-frequency keys such as Quick Search, Command Palette, and Toggle Sidebars.',
      'Locked system keys (like Esc to close the topmost layer) stay fixed so dialogs never trap you.',
      'Rebind any other global action in place — conflict banners let you resolve overlaps cleanly.',
    ],
  },
  module: {
    tabLabel: 'Module Study',
    what: 'Shortcuts designed for reading lecture modules: step between concept cards, rate 1–5 mastery, apply 6–0 color flags, bookmark, annotate, or ask AI.',
    outcome: 'Keep your eyes on the notes while rapidly assessing understanding and flagging tricky concepts as you read.',
    how: [
      'Step through concept cards with the next/previous card shortcuts to highlight the active card.',
      'Press 1–5 to set mastery (press again to clear) and 6–0 to toggle any of the 5 flag colors.',
      'Press the annotation or Ask AI key whenever you want to jot a thought or ask about the active card.',
    ],
  },
  flashcards: {
    tabLabel: 'Flashcards',
    what: 'Shortcuts tailored for focused flashcard review: flip card faces, rate 1–4 recall, quick-next, undo recent ratings, and flag or star cards.',
    outcome: 'Maintains a smooth active-recall rhythm without breaking focus to reach for rating buttons.',
    how: [
      'Recall the prompt, flip to check the answer, then press 1–4 for Again, Hard, Good, or Easy.',
      'Made a slip? Press Undo or Previous Card right away to roll back the last rating cleanly.',
      'Flag or star cards before or after flipping whenever you want to follow up later.',
    ],
  },
  exam: {
    tabLabel: 'Mock Exam',
    what: 'Shortcuts for practice and mock exam sessions: move between questions, choose options A–E / 1–5, and flag uncertain questions.',
    outcome: 'Cuts down repetitive mouse clicks during objective drills so you can stay focused on reasoning.',
    how: [
      'Press option keys to select answers directly (press again to uncheck on multi-select items).',
      'Flag uncertain questions and move on quickly so you can revisit them before submitting.',
      'Shortcuts automatically pause while typing inside written-response boxes.',
    ],
  },
};

export function getShortcutHelpTabGuides(
  locale: UiLocale,
): Record<ShortcutHelpGuideTabKey, TabScopedInfoGuide> {
  return locale === 'en' ? SHORTCUT_HELP_GUIDES_EN : SHORTCUT_HELP_GUIDES_ZH;
}

const CONTEXT_DRAWER_GUIDES_ZH: Record<ContextDrawerGuideTabKey, TabScopedInfoGuide> = {
  concept: {
    tabLabel: '知识卡溯源',
    what: '在不离开当前刷题、错题、闪卡或图谱界面的情况下，侧栏直接展开原始知识卡与关联对比表。',
    outcome: '查完概念马上继续刚才的练习进度，不用反复切页面打断思路，还支持逐层点击先修概念并随时回退。',
    how: [
      '在题目考点、双语术语、关系图或 AI 引用标签上点击知识点，即可在这里滑出原知识卡。',
      '如果连续点进了多个先修概念，点顶部「返回上一条」就能按原路逐级退回。',
      '需要回到完整章节精读时，点击顶部「前往本章」即可直接定位到讲义原文。',
    ],
    tips: [
      '电脑宽屏下可拖动抽屉左边缘调节宽度，双击分隔线可一键恢复默认宽度；按 Esc 关闭抽屉。',
    ],
  },
  question: {
    tabLabel: '原题复盘',
    what: '在侧栏中直接预览错题、历史分析或检索结果对应的原题题干、你的作答记录与完整解析。',
    outcome: '不打断当前复盘列表或图表浏览，随点随看原题细节，还能直接回跳原卷重练。',
    how: [
      '从错题本、历史诊断报告或全局检索点击任意题目，即可在右侧不离场展开原题预览。',
      '核对错因和官方解析后，可顺手切到「批注」或「AI 助教」继续追问。',
      '如果想重新整卷作答或回到考试上下文，点击顶部「前往原卷」即可直达该题。',
    ],
  },
  annotations: {
    tabLabel: '个人批注',
    what: '集中查看、筛选并编辑当前知识点的整卡心得与正文划词评注，支持快速回跳定位到讲义原文。',
    outcome: '把分散在讲义各处的批注和高亮收拢在一处管理，复习时一眼看清自己的全部思考轨迹。',
    how: [
      '在输入框直接记录针对当前知识点的心得，或在讲义划词后添加对应颜色的下划线评注。',
      '点击任意划词批注的定位按钮，抽屉会自动让位并把讲义滚到对应句子。',
      '批注较多时，点顶部筛选按钮按颜色、来源或时间顺序快速整理。',
    ],
  },
  ai: {
    tabLabel: 'AI 助教',
    what: '带着当前正在看的知识卡、题目或划选文本，与 AI 助教进行多轮互动答疑、举一反三和考前追问。',
    outcome: 'AI 自动读懂你当前看到的课程上下文与薄弱记录，回答紧贴本课讲义，不再泛泛而谈。',
    how: [
      '直接输入你的疑问，或敲 `/` 唤出快捷指令、切换不同教学角色来改变讲解风格。',
      '点击 AI 回复顶部的参考知识标签，可立刻切回「溯源」核对讲义原文依据。',
      '聊完一段有价值的总结后，可提炼存入「记忆库」，让 AI 以后长期记住你的偏好和易错点。',
    ],
  },
};

const CONTEXT_DRAWER_GUIDES_EN: Record<ContextDrawerGuideTabKey, TabScopedInfoGuide> = {
  concept: {
    tabLabel: 'Concept Trace',
    what: 'Preview the original knowledge card and linked comparison matrices right beside your exam, flashcard, graph, or error review view.',
    outcome: 'Check definitions or formulas without losing your current place, and follow prerequisite links with one-click back navigation.',
    how: [
      'Click any bilingual term, prerequisite link, exam concept tag, or AI citation to open its full card here.',
      'Use the Back button at the top whenever you follow several prerequisite links in a row.',
      'Click Open Module if you want to jump straight to that concept inside the full chapter notes.',
    ],
    tips: [
      'Drag the left edge of the drawer to resize it (double-click to reset), or press Esc to close.',
    ],
  },
  question: {
    tabLabel: 'Question Review',
    what: 'Inspect the original exam prompt, your recorded response, and the full explanation without leaving your current analytics or error list.',
    outcome: 'Lets you verify why a question went wrong in seconds while keeping your review queue intact.',
    how: [
      'Select any question from the Error Notebook, Analytics history, or Search to open it in this drawer.',
      'Review the rationale here, then switch to Notes or AI Tutor if you want deeper follow-up.',
      'Click Open Exam at the top whenever you want to jump directly to the full exam view.',
    ],
  },
  annotations: {
    tabLabel: 'Notes',
    what: 'View, filter, and edit both card-level notes and highlighted text annotations for the active concept in one unified thread.',
    outcome: 'Keeps all your reflections and margin comments easy to revisit and jump back to inside the chapter.',
    how: [
      'Write a card-level note right here, or highlight text in the chapter to add an underlined excerpt note.',
      'Click Locate on any excerpt note to scroll the lecture straight to that sentence.',
      'Use the top filter popover to sort or filter annotations by color and source.',
    ],
  },
  ai: {
    tabLabel: 'AI Tutor',
    what: 'Chat with AI Tutor preloaded with the concept, exam question, or highlighted text you are currently studying.',
    outcome: 'Delivers answers grounded in your actual course notes and learning progress instead of generic textbook summaries.',
    how: [
      'Ask a question directly, type `/` for quick slash commands, or pick a tutor role that fits your goal.',
      'Click referenced concept pills above AI replies to verify them instantly in the Source tab.',
      'Distill useful takeaways into your Memory Bank so future sessions remember your style and pitfalls.',
    ],
  },
};

export function getContextDrawerTabGuides(
  locale: UiLocale,
): Record<ContextDrawerGuideTabKey, TabScopedInfoGuide> {
  return locale === 'en' ? CONTEXT_DRAWER_GUIDES_EN : CONTEXT_DRAWER_GUIDES_ZH;
}

const AI_MEMORY_DRAWER_GUIDES_ZH: Record<AiMemoryDrawerGuideTabKey, TabScopedInfoGuide> = {
  all: {
    tabLabel: '全部记忆',
    what: '总览、搜索并管理 AI 助教记住的全部个人学习信息，涵盖本课记忆与跨课通用偏好。',
    outcome: '让 AI 记住的每一条信息都清晰透明、随时可改可停，避免反复重复背景或被过时信息误导。',
    how: [
      '点「新增记忆」手动录入要点，或在对话后审核保存 AI 自动提炼的候选记忆。',
      '点击图钉可把最重要的条目「置顶」（最多常驻 4 条），其余条目在问到相关内容时自动检索唤起。',
      '不需要某条记忆时可先暂停停用或直接删除，也可用上方搜索框按关键词或知识点定位。',
    ],
  },
  preference: {
    tabLabel: '偏好',
    what: '记录你喜欢的讲解方式和回答习惯（如先给直觉例子、分点作答或双语术语），并支持设为跨课程全局生效。',
    outcome: '以后向 AI 提问无需反复叮嘱表达风格，助教会自然贴合你的阅读和理解习惯。',
    how: [
      '新增偏好记忆时，用一两句直白的话写清你偏爱的讲法或输出格式。',
      '若希望所有课程都沿用此习惯，勾选「跨课全局」；仅限本课则取消勾选。',
      '建议把最常用的 1–2 条偏好置顶，让每轮对话都稳定生效。',
    ],
  },
  misconception: {
    tabLabel: '易错',
    what: '记录你容易混淆的概念、常忘的边界条件或反复踩坑的题型，并可联动同步到薄弱知识点本与记忆卡复习。',
    outcome: '再问到相关考点时 AI 会主动提醒避坑；当你真正学透该知识点后，易错记忆会自动冷却不再反复唠叨。',
    how: [
      '新增或审核易错记忆时，尽量勾选关联对应的课程知识点，方便后续精准提醒。',
      '按需勾选同步加入薄弱本和提升记忆卡复习优先级，把对话诊断直接接到刷卡闭环里。',
      '当关联知识点达到掌握且错题清零后，卡片会显示静默冷却标识，保持对话清爽。',
    ],
  },
  mnemonic: {
    tabLabel: '口诀',
    what: '收藏你自己编的或与 AI 一起总结的记忆口诀、形象类比与快速辨析顺口溜。',
    outcome: '复习到相关概念时 AI 会顺着你已经记住的口诀来提示，减少多套说法来回切换的记忆负担。',
    how: [
      '遇到拍案叫绝的口诀或类比，点「新增记忆」选「口诀」类型并关联相应知识点。',
      '标题写简短关键词，正文写清口诀与对应含义，方便检索与回看。',
      '之后让 AI 做考前串讲或追问该概念时，助教会自动沿用你的口诀帮你巩固。',
    ],
  },
  exam_focus: {
    tabLabel: '考点',
    what: '整理课堂强调的高频考点、常考题型、得分关键步骤或考前必背清单。',
    outcome: '让 AI 帮你出模拟变式题或做考前冲刺总结时优先聚焦高价值重点，把时间花在刀刃上。',
    how: [
      '听课或复盘真题发现重要考点后，新建一条「考点」记忆并注明常考方式（如推导、简答或计算）。',
      '关联对应知识点与标签，考前在搜索框一搜就能拉出完整重点清单。',
      '冲刺期可把最核心的考纲要求置顶，让助教讲解全程紧扣考试方向。',
    ],
  },
};

const AI_MEMORY_DRAWER_GUIDES_EN: Record<AiMemoryDrawerGuideTabKey, TabScopedInfoGuide> = {
  all: {
    tabLabel: 'All',
    what: 'View, search, pin, pause, or add everything AI Tutor remembers about your study style and course-specific focus.',
    outcome: 'Keeps AI memory fully transparent and editable so tutoring stays personal without relying on stale notes.',
    how: [
      'Click Add Memory to write a note manually, or review and approve distilled candidates after a chat.',
      'Pin up to 4 essential memories to keep them active in every turn; others load dynamically when relevant.',
      'Pause or delete outdated entries anytime, or filter by keyword and concept using the search bar.',
    ],
  },
  preference: {
    tabLabel: 'Preference',
    what: 'Save how you like explanations delivered (for example intuitive analogies first, concise bullet points, or bilingual terms), per course or globally.',
    outcome: 'Stops you from repeating formatting requests every time you open a new chat.',
    how: [
      'Describe your preferred explanation style in one or two clear sentences.',
      'Check Global if the preference applies across every course, or keep it scoped to the current course.',
      'Pin your top 1–2 preferences so AI Tutor follows them consistently.',
    ],
  },
  misconception: {
    tabLabel: 'Misconception',
    what: 'Track concepts you frequently mix up or conditions you tend to overlook, with optional sync to your Weaknesses list and flashcard priority.',
    outcome: 'Prompts AI to watch out for your real blind spots, then automatically cools down once you master the topic.',
    how: [
      'Link the related course concepts when saving a misconception so it triggers accurately.',
      'Optionally check Sync to Weaknesses and boost spaced review to reinforce it during flashcard sessions.',
      'Once the linked concepts are mastered with no open mistakes, the item cools down automatically.',
    ],
  },
  mnemonic: {
    tabLabel: 'Mnemonic',
    what: 'Store your favorite memory hooks, acronyms, analogies, and quick comparison rules.',
    outcome: 'Helps AI reinforce the exact memory tricks that already click for you instead of inventing new ones.',
    how: [
      'Add a Mnemonic memory whenever you find a memorable analogy or shorthand and link its concepts.',
      'Keep the title brief and explain what each part of the mnemonic maps to in the body.',
      'AI Tutor will naturally reuse your mnemonic when reviewing or quizzing that topic.',
    ],
  },
  exam_focus: {
    tabLabel: 'Exam Focus',
    what: 'Record high-frequency exam topics, grading rubric checkpoints, and instructor-emphasized derivations or problem types.',
    outcome: 'Guides AI Tutor to prioritize what actually gets tested when summarizing chapters or writing practice drills.',
    how: [
      'Capture emphasized topics from lectures or past papers and note how they are typically tested.',
      'Attach relevant concepts and tags so you can pull up a quick pre-exam checklist anytime.',
      'Pin top exam priorities before finals to keep tutoring tightly aligned with your test goals.',
    ],
  },
};

export function getAiMemoryDrawerTabGuides(
  locale: UiLocale,
): Record<AiMemoryDrawerGuideTabKey, TabScopedInfoGuide> {
  return locale === 'en' ? AI_MEMORY_DRAWER_GUIDES_EN : AI_MEMORY_DRAWER_GUIDES_ZH;
}

const CLOZE_STUDIO_GUIDES_ZH: Record<ClozeStudioGuideTabKey, TabScopedInfoGuide> = {
  front: {
    tabLabel: '正面 · 挖空题干',
    what: '编写或微调闪卡正面展示的回忆内容，把需要背诵的关键术语、数值或公式设为挖空，并可排版与着色。',
    outcome: '刷卡时正面自动遮住你设好的关键空位、只留语境线索，右侧预览区会实时还原真实回忆体验。',
    how: [
      '在正面文本框中选中要考的词语，点击工具栏「挖空」按钮即可变成填空，还可加一段简短提示词。',
      '如果从讲义划词打开且检测到已有高亮或默认挖空，可直接勾选上方联动栏一键转为挖空。',
      '用右侧预览区的「揭晓 / 遮蔽」按钮试测效果，确认无语法提示后再保存。',
    ],
    tips: [
      '支持撤销/重做及加粗、列表、表格等常用排版，长文本也能流畅预览。',
    ],
  },
  back: {
    tabLabel: '背面 · 答案与解析',
    what: '查看由正面自动生成的完整答案背面，或关闭自动推导后自由编写深度解析、举例与易错提醒。',
    outcome: '翻开闪卡背面时不仅能核对填空答案，还能看到你补充的理解要点和例题，把记忆与理解结合起来。',
    how: [
      '若只需把正面填空还原成完整句子作答案，保持「自动由正面生成背面」开启即可。',
      '想额外写解题步骤、反例或个人口诀时，关闭自动生成即可自由编辑背面内容。',
      '在右侧预览区切到「背面」或「双面」模式核对排版，满意后点击保存闪卡。',
    ],
  },
};

const CLOZE_STUDIO_GUIDES_EN: Record<ClozeStudioGuideTabKey, TabScopedInfoGuide> = {
  front: {
    tabLabel: 'Front · Prompt & Clozes',
    what: 'Write or refine the recall prompt on the front of the card, turn key terms or formulas into cloze blanks, and apply clean formatting.',
    outcome: 'Hides target facts behind active-recall blanks while the live preview on the right shows exactly how the card will look during review.',
    how: [
      'Highlight any phrase in the front editor and click Make Cloze to turn it into a blank (with an optional short hint).',
      'When created from lecture text containing highlights or built-in blanks, use the top linkage checkboxes to convert them in one click.',
      'Test the live preview with Reveal and Mask before saving your card.',
    ],
    tips: [
      'Undo/redo, emphasis, lists, highlights, and compact tables all work right from the toolbar.',
    ],
  },
  back: {
    tabLabel: 'Back · Answer & Notes',
    what: 'Review the automatically derived answer side, or switch off auto-derive to write custom explanations, examples, and memory tips.',
    outcome: 'Gives you both the exact answer and your own reasoning notes whenever you flip the card.',
    how: [
      'Keep Auto-derive Back enabled if showing the completed front sentence is all you need.',
      'Turn off Auto-derive whenever you want to add worked examples, counterexamples, or personal notes.',
      'Switch the right preview to Back or Both to verify layout, then click Save.',
    ],
  },
};

export function getClozeStudioTabGuides(
  locale: UiLocale,
): Record<ClozeStudioGuideTabKey, TabScopedInfoGuide> {
  return locale === 'en' ? CLOZE_STUDIO_GUIDES_EN : CLOZE_STUDIO_GUIDES_ZH;
}

import { useCallback, useEffect, useRef, useState } from 'react';

export type UiLocale = 'zh-CN' | 'en';

export interface LocaleDescriptor {
  code: UiLocale;
  label: string;
  nativeLabel: string;
  shortLabel: string;
  dir: 'ltr';
}

export type LocaleMessages = Record<string, string>;

export const DEFAULT_UI_LOCALE: UiLocale = 'zh-CN';
export const UI_LOCALE_STORAGE_KEY = 'scholarkit:locale:v1';
export const UI_LOCALE_CHANGE_EVENT = 'scholarkit:locale-changed';

export const UI_LOCALES: readonly LocaleDescriptor[] = [
  {
    code: 'zh-CN',
    label: 'Simplified Chinese',
    nativeLabel: '简体中文',
    shortLabel: '中',
    dir: 'ltr',
  },
  {
    code: 'en',
    label: 'English',
    nativeLabel: 'English',
    shortLabel: 'EN',
    dir: 'ltr',
  },
] as const;

export const BASE_ZH_CN_MESSAGES = {
  // Navigation
  'nav.dashboard': '学习总览',
  'nav.collections': '收藏夹',
  'nav.flashcards': 'FSRS 闪卡',
  'nav.errorsWeakness': '错题与薄弱点',
  'nav.analytics': '学习分析',
  'nav.graph': '知识图谱',
  'nav.modules': '课程章节',
  'nav.exams': '模拟考试',
  'nav.brandSubtitle': '双语精学工作台',
  'nav.collapseSidebar': '折叠侧边栏',
  'nav.expandSidebar': '展开侧边栏',
  'nav.openMenu': '打开导航菜单',
  'nav.courseSelector': '切换课程',
  'nav.tableOfContents': '本节大纲',
  'nav.collapseToc': '折叠章节大纲',
  'nav.expandToc': '展开章节大纲',

  // Topbar
  'topbar.studyMode': '精读模式',
  'topbar.cramMode': '考前冲刺',
  'topbar.clozeAll': '全页挖空',
  'topbar.filter': '多维筛选',
  'topbar.langEn': '仅英文',
  'topbar.langEnZh': '英中对照',
  'topbar.langSplit': '左右分栏',
  'topbar.langZh': '仅中文',
  'topbar.aiTutor': 'AI 助教',
  'topbar.search': '双语搜索',
  'topbar.shortcuts': '快捷键',
  'topbar.appearance': '外观与排版',
  'topbar.themeLight': '浅色模式',
  'topbar.themeDark': '深色模式',
  'topbar.localeToggle': '切换界面语言',
  'topbar.expandHeader': '展开顶栏',
  'topbar.collapseHeader': '收起顶栏',
  'topbar.focusMode': '专注模式',
  'topbar.exitFocus': '退出专注',
  'topbar.exportCenter': '数据与备份',
  'topbar.revealAllCloze': '展开全部挖空',
  'topbar.hideAllCloze': '收起全部挖空',

  // Storage & Local Mount
  'storage.browserTitle': '浏览器本地存储',
  'storage.browserSubtitle': '学习进度与笔记实时保存在当前浏览器',
  'storage.mountedTitle': '本地文件已挂载',
  'storage.mountedSubtitle': '进度与笔记将自动同步至绑定 JSON 文件',
  'storage.pendingTitle': '待恢复本地挂载',
  'storage.pendingSubtitle': '点击重新授权以恢复本地文件自动同步',
  'storage.offlineTitle': '便携离线快照',
  'storage.offlineSubtitle': '当前为单文件离线包，进度保存在本机浏览器',
  'storage.localOnlyBadge': '纯本地模式',
  'storage.actionSettings': '存储设置',
  'storage.actionManage': '管理同步',
  'storage.actionRestore': '恢复连接',
  'storage.exportBackup': '导出备份',
  'storage.importJson': '导入 JSON',

  // Appearance & Typography
  'appearance.title': '外观与排版',
  'appearance.subtitle': '自定义界面配色主题、三域字体栈与界面语言',
  'appearance.tabTheme': '配色主题',
  'appearance.tabTypography': '三域排版',
  'appearance.tabLanguage': '界面语言',
  'appearance.modeLabel': '明暗模式',
  'appearance.modeLight': '浅色',
  'appearance.modeDark': '深色',
  'appearance.presetLabel': '主题预设',
  'appearance.customSeedsLabel': '自定义核心色标',
  'appearance.seedBackground': '背景底色',
  'appearance.seedForeground': '正文文字',
  'appearance.seedPrimary': '强调主色',
  'appearance.resetSeeds': '恢复预设配色',
  'appearance.contrastAutoHint': '按钮文字与次要层级将按 WCAG AA 对比度自动派生',
  'appearance.bodyFontLabel': '课程正文字体',
  'appearance.aiFontLabel': 'AI 助教字体',
  'appearance.codeFontLabel': '代码等宽字体',
  'appearance.proseSizeLabel': '正文字号',
  'appearance.aiSizeLabel': 'AI 面板字号',
  'appearance.previewTitle': '实时效果预览',
  'appearance.previewBody': '核心机制需先明确成立前提与适用边界，再通过典型例题与反例建立直觉理解。',
  'appearance.previewAi': 'AI 提示：注意对比近邻概念的关键分水岭条件，并结合主动回忆巩固长期记忆。',
  'appearance.previewCode': 'function score(correct: number, total: number) { return Math.round((correct / total) * 100); }',
  'appearance.resetAllAppearance': '重置全部外观设置',
  'appearance.uiLanguageLabel': '界面显示语言',
  'appearance.uiLanguageHint': '仅影响界面按钮与导航文案，课程正文的双语切换仍由顶栏独立控制',
  'appearance.followBodyHint': '自动跟随当前课程正文字体',
  'appearance.contrastRatio': '对比度 {{ratio}}:1',
  'appearance.invalidHexHint': '请输入有效的 6 位十六进制颜色，如 #2F5CE0',

  // Study / Reading Components
  'study.expandZh': '展开中文精解',
  'study.collapseZh': '收起中文精解',
  'study.keyDiffOnly': '仅看核心差异',
  'study.showAllDims': '展开全部维度',
  'study.stepProgress': '步骤 {{current}} / {{total}}',
  'study.nextStep': '下一步',
  'study.showAllSteps': '展开全部步骤',
  'study.resetSteps': '重置推导',
  'study.clickExpandCollapse': '点击展开或折叠',
  'study.showSource': '查看源码',
  'study.showDiagram': '查看图示',
  'study.splitZoom': '分屏对照放大',
  'study.splitZoomActive': '退出分屏放大',
  'study.learningObjectives': '本节学习目标',
  'study.estimatedTime': '预计用时 {{minutes}} 分钟',
  'study.prevModule': '上一章',
  'study.nextModule': '下一章',
  'study.goPracticeExam': '前往章节测验',
  'study.kindWorked': '精讲例题',
  'study.kindTrace': '执行追踪',
  'study.kindDerivation': '公式推导',
  'study.kindCase': '案例剖析',
  'study.masteryStatus': '掌握程度',
  'study.addNote': '写笔记',
  'study.flagConcept': '标旗',
  'study.bookmarkConcept': '收藏',
  'study.askAi': '问 AI',
  'study.prerequisites': '前置知识',
  'study.relatedConcepts': '关联概念',

  // AI Tutor
  'ai.panelTitle': 'AI 助教',
  'ai.sourceTab': '知识溯源',
  'ai.quoteSelection': '引用选中内容',
  'ai.focusedConcept': '当前聚焦概念',
  'ai.focusedQuestion': '当前聚焦题目',
  'ai.wrongDrill': '错题专项追问',
  'ai.filteredTopic': '当前筛选主题',
  'ai.quickExplain': '通俗讲透',
  'ai.quickDerive': '逐步推导',
  'ai.quickPitfall': '高频易错点',
  'ai.quickQuiz': '出题自测',
  'ai.resizeHint': '拖拽边缘调整面板宽度',
  'ai.composerPlaceholder': '输入问题，支持结合当前知识点与引用片段追问...',
  'ai.send': '发送',
  'ai.stop': '停止生成',
  'ai.clearContext': '清空上下文',
  'ai.distillMemory': '提炼记忆',
  'ai.presets': '提示词预设',
  'ai.template': '提问模板',
  'ai.contextMonitor': '上下文用量',
  'ai.newChat': '新建对话',
  'ai.history': '历史会话',
  'ai.memoryBank': '记忆库',
  'ai.noteRag': '笔记检索',
  'ai.apiSettings': '模型与 API 设置',
  'ai.searchChat': '搜索对话',
  'ai.qaOutline': '问答目录',
  'ai.crossChapterPin': '跨章常驻上下文',
  'ai.removeQuote': '移除引用',
  'ai.clearAllQuotes': '清空全部引用',

  // Keyboard Shortcuts
  'shortcuts.title': '快捷键设置',
  'shortcuts.subtitle': '支持自定义键盘映射，与系统保留键自动防冲突',
  'shortcuts.searchPlaceholder': '搜索快捷键名称或按键...',
  'shortcuts.customizedCount': '已自定义 {{count}} 项',
  'shortcuts.resetAll': '恢复全部默认',
  'shortcuts.recordingPrompt': '请按下新的组合键...',
  'shortcuts.escCancel': '按 Esc 取消',
  'shortcuts.unbound': '未绑定',
  'shortcuts.conflictTitle': '快捷键冲突',
  'shortcuts.replaceAndUnbind': '覆盖并解绑原操作',
  'shortcuts.cancel': '取消',
  'shortcuts.systemLocked': '系统保留',
  'shortcuts.modifiedBadge': '已修改',
  'shortcuts.resetSingle': '恢复默认',
  'shortcuts.noMatches': '未找到匹配的快捷键',

  // Dashboard
  'dashboard.title': '学习总览',
  'dashboard.subtitle': '追踪章节进度、FSRS 待复习队列与薄弱考点',
  'dashboard.continueStudy': '继续学习',
  'dashboard.dueFlashcards': '待复习闪卡',
  'dashboard.unresolvedErrors': '待攻克错题',
  'dashboard.masteredConcepts': '已掌握概念',
  'dashboard.recentExams': '近期测验',
  'dashboard.modulesOverview': '课程章节总览',
  'dashboard.quickActions': '快捷入口',
  'dashboard.startReview': '开始复习',

  // Analytics
  'analytics.title': '学习分析',
  'analytics.subtitle': '综合复习留存、测验表现与薄弱知识雷达',
  'analytics.studyStreak': '连续学习天数',
  'analytics.reviewCount': '累计复习次数',
  'analytics.accuracyRate': '测验正确率',
  'analytics.weaknessRadar': '薄弱知识点雷达',
  'analytics.dailyActivity': '每日学习活跃度',
  'analytics.exportReport': '生成学习报告',
  'analytics.noData': '暂无足够学习数据',

  // Errors & Weakness
  'errors.title': '错题与薄弱点',
  'errors.subtitle': '集中复盘做错与低信心题目，一键组卷重练',
  'errors.unresolvedTab': '未攻克',
  'errors.resolvedTab': '已解决',
  'errors.allTab': '全部记录',
  'errors.markResolved': '标记已掌握',
  'errors.reopen': '重新加入错题',
  'errors.practiceWrong': '错题专项重练',
  'errors.emptyUnresolved': '当前没有未攻克的错题',
  'errors.emptyAll': '暂无错题记录',
  'errors.lowConfidence': '低信心标记',

  // Flashcards
  'flashcards.title': 'FSRS 间隔复习',
  'flashcards.subtitle': '基于记忆曲线安排概念与挖空主动回忆',
  'flashcards.dueCount': '待复习 {{count}} 张',
  'flashcards.showAnswer': '显示答案',
  'flashcards.gradeAgain': '重来',
  'flashcards.gradeHard': '困难',
  'flashcards.gradeGood': '良好',
  'flashcards.gradeEasy': '简单',
  'flashcards.sessionComplete': '本轮复习已完成',
  'flashcards.emptyQueue': '当前没有到期闪卡',
  'flashcards.remaining': '剩余 {{count}} 张',

  // Exam
  'exam.title': '模拟考试',
  'exam.startExam': '开始作答',
  'exam.resumeDraft': '继续上次草稿',
  'exam.submitExam': '提交交卷',
  'exam.questionProgress': '第 {{current}} / {{total}} 题',
  'exam.prevQuestion': '上一题',
  'exam.nextQuestion': '下一题',
  'exam.flagQuestion': '标记本题',
  'exam.scoreSummary': '成绩概览',
  'exam.reviewMistakes': '复盘错题',
  'exam.retakeExam': '重新作答',
  'exam.explanation': '题目解析',
  'exam.timeRemaining': '剩余时间',
  'exam.lowConfidenceMark': '不确定 / 蒙对',

  // Export Center
  'export.title': '数据备份与导出',
  'export.subtitle': '导出完整学习进度快照或打包 AI 复习资料',
  'export.tabJson': 'JSON 备份与同步',
  'export.tabAiPack': 'AI 复习包',
  'export.downloadBackup': '下载 JSON 备份',
  'export.importBackup': '导入 JSON 备份',
  'export.bindLocalFile': '绑定本地同步文件',
  'export.copyAiPack': '复制 AI 复习包',
  'export.downloadAiPack': '下载 Markdown',

  // Common
  'common.save': '保存',
  'common.cancel': '取消',
  'common.close': '关闭',
  'common.confirm': '确认',
  'common.reset': '重置',
  'common.delete': '删除',
  'common.copy': '复制',
  'common.copied': '已复制',
  'common.loading': '加载中...',
  'common.empty': '暂无内容',
  'common.search': '搜索',
  'common.all': '全部',
  'common.done': '完成',
  'common.edit': '编辑',
  'common.back': '返回',
  'common.next': '下一步',
  'common.previous': '上一步',
  'common.enabled': '已开启',
  'common.disabled': '已关闭',
  'common.default': '默认',
} as const satisfies LocaleMessages;

export type UiMessageKey = keyof typeof BASE_ZH_CN_MESSAGES;

export const BASE_EN_MESSAGES: Record<UiMessageKey, string> = {
  // Navigation
  'nav.dashboard': 'Dashboard',
  'nav.collections': 'Collections',
  'nav.flashcards': 'FSRS Flashcards',
  'nav.errorsWeakness': 'Errors & Weaknesses',
  'nav.analytics': 'Analytics',
  'nav.graph': 'Knowledge Graph',
  'nav.modules': 'Modules',
  'nav.exams': 'Mock Exams',
  'nav.brandSubtitle': 'Bilingual Study Studio',
  'nav.collapseSidebar': 'Collapse sidebar',
  'nav.expandSidebar': 'Expand sidebar',
  'nav.openMenu': 'Open navigation menu',
  'nav.courseSelector': 'Switch course',
  'nav.tableOfContents': 'On this page',
  'nav.collapseToc': 'Collapse outline',
  'nav.expandToc': 'Expand outline',

  // Topbar
  'topbar.studyMode': 'Study',
  'topbar.cramMode': 'Cram',
  'topbar.clozeAll': 'Cloze All',
  'topbar.filter': 'Filter',
  'topbar.langEn': 'EN',
  'topbar.langEnZh': 'EN + ZH',
  'topbar.langSplit': 'Split',
  'topbar.langZh': 'ZH',
  'topbar.aiTutor': 'AI Tutor',
  'topbar.search': 'Search',
  'topbar.shortcuts': 'Shortcuts',
  'topbar.appearance': 'Appearance',
  'topbar.themeLight': 'Light mode',
  'topbar.themeDark': 'Dark mode',
  'topbar.localeToggle': 'Switch UI language',
  'topbar.expandHeader': 'Expand header',
  'topbar.collapseHeader': 'Collapse header',
  'topbar.focusMode': 'Focus mode',
  'topbar.exitFocus': 'Exit focus',
  'topbar.exportCenter': 'Backup & Export',
  'topbar.revealAllCloze': 'Reveal all clozes',
  'topbar.hideAllCloze': 'Hide all clozes',

  // Storage & Local Mount
  'storage.browserTitle': 'Browser Storage',
  'storage.browserSubtitle': 'Progress and notes are saved locally in this browser',
  'storage.mountedTitle': 'Local File Mounted',
  'storage.mountedSubtitle': 'Progress and notes sync automatically to your bound JSON file',
  'storage.pendingTitle': 'Reconnect Local File',
  'storage.pendingSubtitle': 'Re-authorize permission to resume automatic local file sync',
  'storage.offlineTitle': 'Portable Offline Snapshot',
  'storage.offlineSubtitle': 'Single-file offline bundle saving progress in this browser',
  'storage.localOnlyBadge': 'Local Only',
  'storage.actionSettings': 'Settings',
  'storage.actionManage': 'Manage Sync',
  'storage.actionRestore': 'Restore Access',
  'storage.exportBackup': 'Export Backup',
  'storage.importJson': 'Import JSON',

  // Appearance & Typography
  'appearance.title': 'Appearance & Typography',
  'appearance.subtitle': 'Customize color themes, 3-domain typography stacks, and interface language',
  'appearance.tabTheme': 'Theme',
  'appearance.tabTypography': 'Typography',
  'appearance.tabLanguage': 'Language',
  'appearance.modeLabel': 'Color Mode',
  'appearance.modeLight': 'Light',
  'appearance.modeDark': 'Dark',
  'appearance.presetLabel': 'Theme Presets',
  'appearance.customSeedsLabel': 'Custom Color Seeds',
  'appearance.seedBackground': 'Background',
  'appearance.seedForeground': 'Foreground',
  'appearance.seedPrimary': 'Primary Accent',
  'appearance.resetSeeds': 'Reset Seeds',
  'appearance.contrastAutoHint': 'Button ink and subtle surfaces derive automatically to meet WCAG AA contrast',
  'appearance.bodyFontLabel': 'Study Body Font',
  'appearance.aiFontLabel': 'AI Tutor Font',
  'appearance.codeFontLabel': 'Code Monospace Font',
  'appearance.proseSizeLabel': 'Body Font Size',
  'appearance.aiSizeLabel': 'AI Panel Font Size',
  'appearance.previewTitle': 'Live Preview',
  'appearance.previewBody': 'Core mechanisms pair explicit preconditions with worked examples and boundary counterexamples.',
  'appearance.previewAi': 'AI Tip: Contrast near-sibling concepts on their decisive boundary before drilling recall.',
  'appearance.previewCode': 'function score(correct: number, total: number) { return Math.round((correct / total) * 100); }',
  'appearance.resetAllAppearance': 'Reset All Appearance',
  'appearance.uiLanguageLabel': 'Interface Language',
  'appearance.uiLanguageHint': 'Controls buttons, dialogs, and navigation only; study content language remains independent in the top bar',
  'appearance.followBodyHint': 'Automatically inherits the active study body font',
  'appearance.contrastRatio': 'Contrast {{ratio}}:1',
  'appearance.invalidHexHint': 'Enter a valid 6-digit hex color such as #2F5CE0',

  // Study / Reading Components
  'study.expandZh': 'Show Chinese notes',
  'study.collapseZh': 'Hide Chinese notes',
  'study.keyDiffOnly': 'Key differences only',
  'study.showAllDims': 'Show all dimensions',
  'study.stepProgress': 'Step {{current}} / {{total}}',
  'study.nextStep': 'Next step',
  'study.showAllSteps': 'Show all steps',
  'study.resetSteps': 'Reset steps',
  'study.clickExpandCollapse': 'Click to expand or collapse',
  'study.showSource': 'Show source',
  'study.showDiagram': 'Show diagram',
  'study.splitZoom': 'Split zoom',
  'study.splitZoomActive': 'Exit split zoom',
  'study.learningObjectives': 'Learning Objectives',
  'study.estimatedTime': 'Est. {{minutes}} min',
  'study.prevModule': 'Previous module',
  'study.nextModule': 'Next module',
  'study.goPracticeExam': 'Practice exam',
  'study.kindWorked': 'Worked Example',
  'study.kindTrace': 'Execution Trace',
  'study.kindDerivation': 'Derivation',
  'study.kindCase': 'Case Study',
  'study.masteryStatus': 'Mastery',
  'study.addNote': 'Add note',
  'study.flagConcept': 'Flag',
  'study.bookmarkConcept': 'Bookmark',
  'study.askAi': 'Ask AI',
  'study.prerequisites': 'Prerequisites',
  'study.relatedConcepts': 'Related Concepts',

  // AI Tutor
  'ai.panelTitle': 'AI Tutor',
  'ai.sourceTab': 'Source Context',
  'ai.quoteSelection': 'Quote selection',
  'ai.focusedConcept': 'Focused concept',
  'ai.focusedQuestion': 'Focused question',
  'ai.wrongDrill': 'Wrong-item drill',
  'ai.filteredTopic': 'Filtered topic',
  'ai.quickExplain': 'Explain clearly',
  'ai.quickDerive': 'Derive step by step',
  'ai.quickPitfall': 'Common pitfalls',
  'ai.quickQuiz': 'Quick self-quiz',
  'ai.resizeHint': 'Drag edge to resize panel',
  'ai.composerPlaceholder': 'Ask a question using the active concept and quoted excerpts...',
  'ai.send': 'Send',
  'ai.stop': 'Stop',
  'ai.clearContext': 'Clear context',
  'ai.distillMemory': 'Distill memory',
  'ai.presets': 'Presets',
  'ai.template': 'Templates',
  'ai.contextMonitor': 'Context monitor',
  'ai.newChat': 'New chat',
  'ai.history': 'History',
  'ai.memoryBank': 'Memory bank',
  'ai.noteRag': 'Note RAG',
  'ai.apiSettings': 'API settings',
  'ai.searchChat': 'Search chats',
  'ai.qaOutline': 'Q&A outline',
  'ai.crossChapterPin': 'Cross-chapter pin',
  'ai.removeQuote': 'Remove quote',
  'ai.clearAllQuotes': 'Clear all quotes',

  // Keyboard Shortcuts
  'shortcuts.title': 'Keyboard Shortcuts',
  'shortcuts.subtitle': 'Customize key bindings with automatic conflict checks and system-key guards',
  'shortcuts.searchPlaceholder': 'Search actions or key combos...',
  'shortcuts.customizedCount': '{{count}} customized',
  'shortcuts.resetAll': 'Reset all',
  'shortcuts.recordingPrompt': 'Press a new key combination...',
  'shortcuts.escCancel': 'Press Esc to cancel',
  'shortcuts.unbound': 'Unbound',
  'shortcuts.conflictTitle': 'Shortcut Conflict',
  'shortcuts.replaceAndUnbind': 'Replace & unbind existing',
  'shortcuts.cancel': 'Cancel',
  'shortcuts.systemLocked': 'System locked',
  'shortcuts.modifiedBadge': 'Modified',
  'shortcuts.resetSingle': 'Reset',
  'shortcuts.noMatches': 'No matching shortcuts found',

  // Dashboard
  'dashboard.title': 'Dashboard',
  'dashboard.subtitle': 'Track module progress, due FSRS reviews, and weak areas',
  'dashboard.continueStudy': 'Continue studying',
  'dashboard.dueFlashcards': 'Due flashcards',
  'dashboard.unresolvedErrors': 'Unresolved errors',
  'dashboard.masteredConcepts': 'Mastered concepts',
  'dashboard.recentExams': 'Recent exams',
  'dashboard.modulesOverview': 'Modules overview',
  'dashboard.quickActions': 'Quick actions',
  'dashboard.startReview': 'Start review',

  // Analytics
  'analytics.title': 'Learning Analytics',
  'analytics.subtitle': 'Review retention, exam accuracy, and concept weakness radar',
  'analytics.studyStreak': 'Study streak',
  'analytics.reviewCount': 'Total reviews',
  'analytics.accuracyRate': 'Exam accuracy',
  'analytics.weaknessRadar': 'Weakness radar',
  'analytics.dailyActivity': 'Daily activity',
  'analytics.exportReport': 'Generate report',
  'analytics.noData': 'Not enough study data yet',

  // Errors & Weakness
  'errors.title': 'Errors & Weaknesses',
  'errors.subtitle': 'Review missed and low-confidence items and generate targeted drills',
  'errors.unresolvedTab': 'Unresolved',
  'errors.resolvedTab': 'Resolved',
  'errors.allTab': 'All items',
  'errors.markResolved': 'Mark resolved',
  'errors.reopen': 'Reopen',
  'errors.practiceWrong': 'Practice mistakes',
  'errors.emptyUnresolved': 'No unresolved mistakes right now',
  'errors.emptyAll': 'No recorded mistakes yet',
  'errors.lowConfidence': 'Low confidence',

  // Flashcards
  'flashcards.title': 'FSRS Spaced Repetition',
  'flashcards.subtitle': 'Active recall for core concepts and cloze cards scheduled by memory curve',
  'flashcards.dueCount': '{{count}} due',
  'flashcards.showAnswer': 'Show answer',
  'flashcards.gradeAgain': 'Again',
  'flashcards.gradeHard': 'Hard',
  'flashcards.gradeGood': 'Good',
  'flashcards.gradeEasy': 'Easy',
  'flashcards.sessionComplete': 'Review session complete',
  'flashcards.emptyQueue': 'No cards due for review',
  'flashcards.remaining': '{{count}} remaining',

  // Exam
  'exam.title': 'Mock Exam',
  'exam.startExam': 'Start exam',
  'exam.resumeDraft': 'Resume draft',
  'exam.submitExam': 'Submit exam',
  'exam.questionProgress': 'Question {{current}} / {{total}}',
  'exam.prevQuestion': 'Previous',
  'exam.nextQuestion': 'Next',
  'exam.flagQuestion': 'Flag question',
  'exam.scoreSummary': 'Score summary',
  'exam.reviewMistakes': 'Review mistakes',
  'exam.retakeExam': 'Retake exam',
  'exam.explanation': 'Explanation',
  'exam.timeRemaining': 'Time remaining',
  'exam.lowConfidenceMark': 'Low confidence / guessed',

  // Export Center
  'export.title': 'Backup & Export',
  'export.subtitle': 'Export full progress snapshots or package course notes for external AI review',
  'export.tabJson': 'JSON Backup & Sync',
  'export.tabAiPack': 'AI Study Pack',
  'export.downloadBackup': 'Download JSON Backup',
  'export.importBackup': 'Import JSON Backup',
  'export.bindLocalFile': 'Bind Local Sync File',
  'export.copyAiPack': 'Copy AI Pack',
  'export.downloadAiPack': 'Download Markdown',

  // Common
  'common.save': 'Save',
  'common.cancel': 'Cancel',
  'common.close': 'Close',
  'common.confirm': 'Confirm',
  'common.reset': 'Reset',
  'common.delete': 'Delete',
  'common.copy': 'Copy',
  'common.copied': 'Copied',
  'common.loading': 'Loading...',
  'common.empty': 'Nothing here yet',
  'common.search': 'Search',
  'common.all': 'All',
  'common.done': 'Done',
  'common.edit': 'Edit',
  'common.back': 'Back',
  'common.next': 'Next',
  'common.previous': 'Previous',
  'common.enabled': 'Enabled',
  'common.disabled': 'Disabled',
  'common.default': 'Default',
};

const messageRegistry = new Map<string, LocaleMessages>([
  ['zh-CN', { ...BASE_ZH_CN_MESSAGES }],
  ['en', { ...BASE_EN_MESSAGES }],
]);

export function isUiLocale(value: unknown): value is UiLocale {
  return value === 'zh-CN' || value === 'en';
}

export function normalizeUiLocale(value: unknown): UiLocale {
  if (isUiLocale(value)) return value;
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (lower === 'en' || lower.startsWith('en-')) return 'en';
    if (lower === 'zh' || lower.startsWith('zh-')) return 'zh-CN';
  }
  return DEFAULT_UI_LOCALE;
}

export function getLocaleDescriptor(locale: UiLocale): LocaleDescriptor {
  return UI_LOCALES.find((item) => item.code === locale) ?? UI_LOCALES[0];
}

/**
 * Extensible registry API: merges additional or overridden key-value messages
 * into any locale (existing or future) without rebuilding the core engine.
 */
export function registerLocaleMessages(locale: string, dict: LocaleMessages): void {
  const key = locale.trim();
  if (!key) return;
  const existing = messageRegistry.get(key) ?? {};
  messageRegistry.set(key, { ...existing, ...dict });
}

export function getLocaleMessages(locale: string): Readonly<LocaleMessages> {
  return messageRegistry.get(locale) ?? {};
}

export function getRegisteredLocales(): string[] {
  return Array.from(messageRegistry.keys());
}

function getBrowserStorage(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // ignore unavailable storage
  }
  return null;
}

export function loadUiLocale(): UiLocale {
  const storage = getBrowserStorage();
  if (!storage) return DEFAULT_UI_LOCALE;
  try {
    const raw = storage.getItem(UI_LOCALE_STORAGE_KEY);
    if (!raw) return DEFAULT_UI_LOCALE;
    return isUiLocale(raw) ? raw : DEFAULT_UI_LOCALE;
  } catch {
    return DEFAULT_UI_LOCALE;
  }
}

export function applyLocaleToDocument(locale: UiLocale, doc?: Document | null): void {
  const targetDoc =
    doc !== undefined ? doc : typeof document !== 'undefined' ? document : null;
  if (!targetDoc?.documentElement) return;
  const desc = getLocaleDescriptor(locale);
  targetDoc.documentElement.lang = desc.code;
  targetDoc.documentElement.dir = desc.dir;
}

export function saveUiLocale(locale: UiLocale): void {
  const normalized = normalizeUiLocale(locale);
  const storage = getBrowserStorage();
  if (storage) {
    try {
      storage.setItem(UI_LOCALE_STORAGE_KEY, normalized);
    } catch {
      // ignore quota / privacy errors
    }
  }

  applyLocaleToDocument(normalized);

  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      if (typeof CustomEvent === 'function') {
        window.dispatchEvent(
          new CustomEvent<{ locale: UiLocale }>(UI_LOCALE_CHANGE_EVENT, {
            detail: { locale: normalized },
          }),
        );
      } else {
        window.dispatchEvent(new Event(UI_LOCALE_CHANGE_EVENT));
      }
    } catch {
      // ignore non-DOM environments
    }
  }
}

function interpolateTemplate(
  template: string,
  params?: Record<string, string | number>,
): string {
  if (!params) return template;
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (fullMatch, token: string) => {
    if (Object.prototype.hasOwnProperty.call(params, token)) {
      const value = params[token];
      if (value !== undefined && value !== null) {
        return String(value);
      }
    }
    return fullMatch;
  });
}

export function translate(
  locale: UiLocale | (string & {}),
  key: string,
  params?: Record<string, string | number>,
  fallback?: string,
): string {
  const activeDict = messageRegistry.get(locale);
  const zhDict = messageRegistry.get('zh-CN');

  let raw: string | undefined;
  if (activeDict && Object.prototype.hasOwnProperty.call(activeDict, key)) {
    raw = activeDict[key];
  } else if (zhDict && Object.prototype.hasOwnProperty.call(zhDict, key)) {
    raw = zhDict[key];
  } else {
    raw = fallback ?? key;
  }

  return interpolateTemplate(raw, params);
}

export function pickBilingualText(
  locale: UiLocale,
  text?: { en?: string; zh?: string } | null,
  fallback?: string,
): string {
  const enVal = typeof text?.en === 'string' && text.en.trim().length > 0 ? text.en : undefined;
  const zhVal = typeof text?.zh === 'string' && text.zh.trim().length > 0 ? text.zh : undefined;

  if (locale === 'en') {
    return enVal ?? zhVal ?? fallback ?? '';
  }
  return zhVal ?? enVal ?? fallback ?? '';
}

export interface UseI18nResult {
  locale: UiLocale;
  setLocale: (next: UiLocale) => void;
  toggleLocale: () => void;
  t: (key: string, params?: Record<string, string | number>, fallback?: string) => string;
  pickText: (text?: { en?: string; zh?: string } | null, fallback?: string) => string;
}

export function useI18n(): UseI18nResult {
  const [locale, setLocaleState] = useState<UiLocale>(() => loadUiLocale());
  const localeRef = useRef<UiLocale>(locale);
  localeRef.current = locale;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFromStorage = () => {
      const loaded = loadUiLocale();
      localeRef.current = loaded;
      setLocaleState((prev) => (prev === loaded ? prev : loaded));
    };
    const onLocaleEvent = (event: Event) => {
      const custom = event as CustomEvent<{ locale?: UiLocale }>;
      if (custom.detail && isUiLocale(custom.detail.locale)) {
        const next = custom.detail.locale;
        localeRef.current = next;
        setLocaleState((prev) => (prev === next ? prev : next));
        return;
      }
      syncFromStorage();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === UI_LOCALE_STORAGE_KEY) {
        syncFromStorage();
      }
    };

    window.addEventListener(UI_LOCALE_CHANGE_EVENT, onLocaleEvent);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(UI_LOCALE_CHANGE_EVENT, onLocaleEvent);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setLocale = useCallback((next: UiLocale) => {
    const normalized = normalizeUiLocale(next);
    localeRef.current = normalized;
    setLocaleState(normalized);
    saveUiLocale(normalized);
  }, []);

  const toggleLocale = useCallback(() => {
    const next: UiLocale = localeRef.current === 'zh-CN' ? 'en' : 'zh-CN';
    localeRef.current = next;
    setLocaleState(next);
    saveUiLocale(next);
  }, []);

  const t = useCallback(
    (key: string, params?: Record<string, string | number>, fallback?: string) =>
      translate(locale, key, params, fallback),
    [locale],
  );

  const pickText = useCallback(
    (text?: { en?: string; zh?: string } | null, fallback?: string) =>
      pickBilingualText(locale, text, fallback),
    [locale],
  );

  return {
    locale,
    setLocale,
    toggleLocale,
    t,
    pickText,
  };
}

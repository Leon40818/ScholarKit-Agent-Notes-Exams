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
  'nav.flashcards': '记忆闪卡',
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
  'appearance.subtitle': '自定义配色主题、五色标注色标、页面宽度、三域字体与界面语言',
  'appearance.tabTheme': '配色主题',
  'appearance.tabAnnotations': '标注与色标',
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
  'appearance.contrastAutoHint': '按钮文字、五色标注与次要层级将按 WCAG AA 对比度自动派生',
  'appearance.contentWidthLabel': '页面显示宽度',
  'appearance.contentWidthHint': '统一控制工作台主画布、讲义精读与闪卡页面的最大显示宽度',
  'appearance.contentWidthPage': '工作台',
  'appearance.contentWidthReading': '讲义单栏',
  'appearance.contentWidthSplit': '双语分栏',
  'appearance.contentWidthFlashcard': '沉浸单卡',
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
  'studyColor.livePreviewTitle': '当前主题实时效果预览',
  'studyColor.hueLabel': '同色域色相',
  'studyColor.vibrancyLabel': '鲜艳度',
  'studyColor.intensityLabel': '荧光浓度',
  'studyColor.swatchesLabel': '同色域精选',
  'studyColor.gamutLockedHint': '已锁定同色相域与 WCAG 对比度护栏，绝不跨色或失清',
  'studyColor.collisionAvoidedBadge': '底色避让',
  'studyColor.resetColor': '恢复自动色',
  'studyColor.resetChannelColors': '重置本通道颜色',
  'studyColor.tuneColorBtn': '微调同色域色标',
  'studyColor.unsavedNotesHint': '有未保存的备注改动',
  'studyColor.savedNotesHint': '备注已同步',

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
  'dashboard.subtitle': '追踪章节进度、待复习记忆卡与薄弱考点',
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
  'flashcards.title': '间隔记忆复习',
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

  // v4.7 / v4.8: Selection Menu, Unified 5-Color Pure Labels & Inline Annotation Morph
  'selection.highlight': '高亮',
  'selection.highlightRed': '红色高亮',
  'selection.highlightYellow': '黄色高亮',
  'selection.highlightGreen': '绿色高亮',
  'selection.highlightBlue': '蓝色高亮',
  'selection.highlightPurple': '紫色高亮',
  'selection.removeHighlight': '去高亮',
  'selection.underline': '画线',
  'selection.underlineRed': '红色画线',
  'selection.underlineYellow': '黄色画线',
  'selection.underlineGreen': '绿色画线',
  'selection.underlineBlue': '蓝色画线',
  'selection.underlinePurple': '紫色画线',
  'selection.excerptNote': '划词批注',
  'selection.recolorHint': '换色（点色点直接改色 · 点文字新增）',
  'selection.addCloze': '制作挖空闪卡',
  'selection.searchNotes': '搜索选中内容',
  'selection.aiGroupTitle': 'AI 助教（预填至输入框）',
  'selection.customizeAiActions': '自定义 AI 划词动作',
  'selection.askAi': '问 AI（携带本段引文）',
  'selection.moreAiActions': '更多 AI 动作 ({{count}})',
  'selection.backToMenu': '返回菜单',
  'selection.saveNote': '保存批注',
  'selection.notePlaceholder': '写下对这段原文的理解、关键点或提示（Enter 保存，Shift+Enter 换行）...',
  'selection.noteDisabledNonConcept': '仅知识卡正文支持划词批注',
  'selection.colorRed': '红色画线',
  'selection.colorYellow': '黄色画线',
  'selection.colorGreen': '绿色画线',
  'selection.colorBlue': '蓝色画线',
  'selection.colorPurple': '紫色画线',
  'selection.colorViolet': '紫色画线',
  'selection.colorRose': '红色画线',
  'selection.colorLegendBtn': '配色说明',
  'selection.recoloredToast': '已切换波浪线颜色',

  // v4.7: AI Re-anchor Annotation Form & Non-disruptive Feedback
  'ai.reanchor.formTitle': '将 AI 解答批注回笔记',
  'ai.reanchor.modeExcerpt': '波浪线挂回原划词',
  'ai.reanchor.modeConcept': '整卡批注',
  'ai.reanchor.sourceSameTurn': '源自本轮划词',
  'ai.reanchor.sourceEarlierTurn': '源自本对话前序划词',
  'ai.reanchor.sourceSeed': '源自当前划词',
  'ai.reanchor.earlierTurnHint': '若话题已切换，可点上方改存「整卡批注」',
  'ai.reanchor.targetChangedHint': '目标知识点已变更，已切换为整卡批注（切回原知识点可恢复回锚）',
  'ai.reanchor.hiddenLangHint': '当前隐藏了原文语种，保存后将自动展开本卡对照以显示波浪线',
  'ai.reanchor.underlineColorLabel': '波浪线颜色',
  'ai.reanchor.savedBadge': '已波浪线批注至原文',
  'ai.reanchor.savedConceptBadge': '已存为整卡批注',
  'ai.reanchor.locateExcerpt': '定位原文',
  'ai.reanchor.openAnnotations': '打开批注',
  'ai.reanchor.returnToAi': '返回 AI 助教',
  'ai.reanchor.savedToast': '已回锚至原文（{{color}}波浪线）',

  // v4.7: 3-State Web Search Toggle & Plain-Language Cache Diagnostics
  'ai.search.modeAuto': '联网：智能按需',
  'ai.search.modeForceOnce': '联网：本轮必搜',
  'ai.search.modeOff': '联网：本会话关闭',
  'ai.search.modeAutoHint': '由大模型自主判断是否需要联网检索，纯课内问答零搜索延迟',
  'ai.search.modeForceOnceHint': '本轮强制执行联网检索，发送完毕后自动恢复智能按需',
  'ai.search.modeOffHint': '本会话暂停联网搜索，仅使用课程笔记与模型知识',
  'ai.search.unconfiguredGuide': '尚未配置联网搜索 · 前往 AI 设置',
  'ai.search.toolCallingStatus': '模型正在按需联网检索：{{query}}',
  'ai.search.privacyBlocked': '联网查询触发隐私保护拦截，已跳过外发',
  'ai.cache.hitSaved': '已省 {{percent}}% 上下文费用',
  'ai.cache.coldStart': '首轮建立缓存',
  'ai.cache.prefixRebuilt': '角色或上下文已重置，重新建立缓存',
  'ai.cache.providerRoutingMiss': '服务商切换计算节点，本轮常规计费',
  'ai.cache.usageUnavailable': '当前渠道未返回缓存统计',
  'ai.cache.tooltipTitle': '前缀缓存诊断',
  'ai.cache.tooltipHitDetail': '命中 {{cached}} / {{prompt}} tokens（前缀指纹 {{hash}} 一致）',
  'ai.cache.tooltipProviderNote': 'DeepSeek 官方采用跨节点全局磁盘缓存（常见 90%+ 命中）；硅基流动等集群节点按单副本显存缓存，跨节点调度或间隔数分钟后可能偶发冷启动。',
  'ai.cache.refreshSystemPrompt': '刷新系统提示词',
  'ai.cache.payloadTooLargeWarn': '当前请求接近代理体积上限，已自动精简历史图片或建议先执行 /compact',
  'ai.context.bannerRecommendCompact': '当前对话已使用 {{percent}}% 上下文窗口，建议压缩历史以保持高效',
  'ai.context.bannerAutoCompact': '已达 {{percent}}% 上下文窗口阈值，正在自动整理前序对话',

  // v4.7: 3-Tier Ergonomic Shortcuts & 1-5 / 6-0 Legend
  'shortcuts.tierFrequent': '高频单键',
  'shortcuts.tierCommon': '通用短距',
  'shortcuts.tierSystem': '系统低频',
  'shortcuts.scopeGlobal': '全局导航',
  'shortcuts.scopeModule': '章节精读',
  'shortcuts.scopeFlashcards': '记忆闪卡',
  'shortcuts.scopeExam': '模拟考试',
  'shortcuts.numberRowLegendMastery': '熟练度',
  'shortcuts.numberRowLegendFlags': '五色标旗',
  'shortcuts.aliasHint': '兼容别名：{{aliases}}',
  'flags.pickerShortcutHint': '6–0 / ⌫',
  'flags.buttonTooltip': '标旗：F 快速开关 · Shift+F 选色 · 6红 7黄 8绿 9蓝 0紫',
  'flags.toastApplied': '已标{{color}}旗（再按 {{digit}} 取消）',
  'flags.toastSwitched': '已切换{{color}}旗（按 ⌫ 或再按 {{digit}} 取消）',
  'flags.toastCleared': '已清除标旗',

  // v4.7: 4-Tier Hybrid Search & Phase 3 Plain-Language Analytics Tour
  'search.tierExact': '精确匹配',
  'search.tierFuzzy': '拼写相近',
  'search.tierPartial': '局部命中 · {{terms}}',
  'search.tierSemantic': '语义相关',
  'analytics.demo.tabExamReport': '考后数据诊断报表',
  'analytics.demo.tabAnalyticsHub': '全局学习分析中心',
  'analytics.demo.tourTitle': '学习诊断亮点速览',
  'analytics.demo.tourMatrixTitle': '选择题 vs 大题四象限',
  'analytics.demo.tourMatrixSub': '找出“会选不会写”',
  'analytics.demo.tourTransitionsTitle': '错题攻克与掉速预警',
  'analytics.demo.tourTransitionsSub': '攻克/回潮 · 后半段掉速',
  'analytics.demo.tourBlindspotsTitle': '假熟练与考前红旗巡检',
  'analytics.demo.tourBlindspotsSub': '背熟/问 AI 仍错 · 补撤红旗',
  'analytics.demo.tourPriorityTitle': '考前最划算复习榜',
  'analytics.demo.tourPrioritySub': '考频权重 × 失分缺口',
  'analytics.demo.missingSignalToast': '当前模拟画像暂无此预警信号，可切换「桌面全信号冲刺」体验完整诊断',
  'analytics.matrix.readGuide': '横轴 = 选择题得分率 · 纵轴 = 大题得分率 · 重点关注右下角「会选不会写」与左下角「概念盲区」',

  // v4.7: Annotation Drawer Sort/Filter & Unified Filter Primitives
  'annotations.tabConcept': '整卡批注',
  'annotations.tabExcerpt': '划词批注',
  'annotations.tabAll': '全部',
  'annotations.filterSource': '来源',
  'annotations.sourcePersonal': '个人笔记',
  'annotations.sourceAi': 'AI 解答',
  'annotations.filterLang': '语种',
  'annotations.langEn': '英文 EN',
  'annotations.langZh': '中文',
  'annotations.filterSort': '排序',
  'annotations.sortPinnedLatest': '置顶与最新优先',
  'annotations.sortOldestFirst': '按时间从早到晚',
  'annotations.clearFilters': '清除筛选',
  'annotations.matchedCount': '命中 {{matched}} / {{total}} 条',
  'annotations.underlineColor': '波浪色：',
  'filter.triggerLabel': '筛选',
  'filter.resetAll': '全部重置',
  'filter.pauseFilters': '暂停筛选',
  'filter.resumeFilters': '恢复筛选',
  'flashcards.cramCurveProtected': '长期记忆曲线保护中',
  'flashcards.cramCurveUpdating': '本次加练将更新曲线',

  // v4.8: ColorLegendEditorDialog (Unified 5-Color User Legend Notes <= 10 chars)
  'colorLegend.title': '自定义五色标注说明',
  'colorLegend.subtitle': '颜色名称为固定前缀，可为每种颜色填写 ≤10 字的个人使用规则，悬停或轻点色标时自动提示；留空则仅显示颜色名。',
  'colorLegend.tabFlag': '旗帜 (5)',
  'colorLegend.tabHighlight': '高亮 (5)',
  'colorLegend.tabUnderline': '画线 (5)',
  'colorLegend.underlineDefaultTip': '小提示：手写批注默认蓝色画线，AI 摘录默认紫色画线，标注后均可随时换色。',
  'colorLegend.placeholderRed': '例：高频考点 / 关键处',
  'colorLegend.placeholderYellow': '例：核心定义',
  'colorLegend.placeholderGreen': '例：已掌握 / 案例',
  'colorLegend.placeholderBlue': '例：待查疑问',
  'colorLegend.placeholderPurple': '例：公式定理',
  'colorLegend.clearCurrentTab': '清空当前分组说明',
  'colorLegend.clearRow': '清空此条说明',
  'colorLegend.save': '保存说明',
  'colorLegend.savedToast': '已更新五色标注说明',
  'colorLegend.emptyGuide': '想给颜色定规则？点此备注（如：红=必考）',
  'colorLegend.entryLabel': '标注与色标说明',

  // v4.8: ClozeStudioModal & Inline Cloze Management
  'clozeStudio.titleCreate': '交互式挖空闪卡工坊',
  'clozeStudio.titleEdit': '编辑个人挖空闪卡',
  'clozeStudio.cardTitleLabel': '卡片标题',
  'clozeStudio.cardTitlePlaceholder': '输入便于识别的闪卡标题...',
  'clozeStudio.detectedHighlightsTitle': '检测到选区内包含 {{count}} 处高亮，勾选要自动转为挖空的高亮：',
  'clozeStudio.detectedHighlightsSub': '勾选的高亮会自动转为填空题；原笔记中的高亮底色会完整保留，不会被擦除。',
  'clozeStudio.detectedDefaultOnlyTitle': '检测到选区内包含 {{count}} 处默认挖空，可一键全选或取消：',
  'clozeStudio.detectedDefaultOnlySub': '默认挖空支持一键全选或全不选；如需单独调整某一处挖空，请直接在下方文本框修改。',
  'clozeStudio.detectedLinkageTitleMixed': '检测到选区内包含 {{hlCount}} 处高亮与 {{sysCount}} 处默认挖空，勾选要转为挖空的项：',
  'clozeStudio.detectedLinkageSubMixed': '勾选的高亮与默认挖空会转为填空题（默认挖空全选/全不选，单项可在下方文本框修改）；原笔记高亮底色完整保留。',
  'clozeStudio.allHighlights': '全部高亮 ({{count}})',
  'clozeStudio.allDetectedClozes': '全部 ({{count}})',
  'clozeStudio.defaultClozes': '默认挖空 ({{count}})',
  'clozeStudio.preservedManualEditHint': '已保留你手动修改的 {{count}} 处内容',
  'clozeStudio.detectedSystemClozesTitle': '选区内包含 {{count}} 处课件默认挖空',
  'clozeStudio.hideSystemClozeInNotes': '同时在原知识点正文中隐藏该默认挖空',
  'clozeStudio.longSelectionTip': '在编辑框中划选任意关键短语后点击「设为挖空」（Ctrl+Shift+C）即可精准挖空',
  'clozeStudio.makeCloze': '设为挖空',
  'clozeStudio.removeCloze': '取消挖空',
  'clozeStudio.hintInputLabel': '遮罩提示词（选填，如：填锁协议名）',
  'clozeStudio.tabFront': '正面（题面与挖空）',
  'clozeStudio.tabBack': '背面（答案与解析）',
  'clozeStudio.autoDeriveBack': '自动附带正面已揭晓全文',
  'clozeStudio.backPlaceholder': '补充解析、推导要点或助记口诀（选填）...',
  'clozeStudio.previewMasked': '正面遮蔽预览',
  'clozeStudio.previewRevealed': '背面揭晓预览',
  'clozeStudio.previewBoth': '双面上下对照',
  'clozeStudio.syntaxHealthWarn': '检测到 {{count}} 处标记尚未闭合，点此一键修复',
  'clozeStudio.syncToConceptBody': '同步在原知识点正文中生效以上挖空（保留原高亮色）',
  'clozeStudio.saveCreate': '保存并加入闪卡',
  'clozeStudio.saveEdit': '保存修改',
  'clozeStudio.savedToast': '已保存个人挖空闪卡',
  'clozeStudio.viewInFlashcards': '立即去闪卡查看',
  'clozeStudio.manageCardClozes': '单卡挖空 {{count}} | 管理',
  'clozeStudio.systemClozesGroup': '课件默认挖空（可隐藏，随时重新开启）',
  'clozeStudio.customClozesGroup': '我新建的挖空',
  'clozeStudio.deleteLinkedCardOption': '同时删除关联闪卡',

  // v4.8: Step 4 Precision Retrieval, Rerank & Local Note Lookup Tools
  'ai.rag.statusReady': '课程笔记已就绪（{{ready}} / {{total}}）',
  'ai.rag.statusSyncNote': '新增个人笔记将在后台自动学习，不影响当前搜索',
  'ai.rag.rerankToggleTitle': '开启「精准筛选笔记」（减少跑题回答）',
  'ai.rag.rerankToggleDesc': '对候选段落进行二次语义核对，自动剔除仅沾边但无法回答本题的内容',
  'ai.rag.kbToolsToggleTitle': '允许 AI 回答中途自主翻查课程笔记',
  'ai.rag.kbToolsToggleDesc': '本地免费查阅，不额外产生搜索费用',
  'ai.rag.advancedSectionTitle': '高级检索调优与诊断（进阶）',
  'ai.rag.rerankModeReuse': '复用当前服务商',
  'ai.rag.rerankModeCustom': '独立自定义重排 API',
  'ai.rag.testRerank': '测试重排',
  'ai.rag.topNLabel': '每次最多参考几段笔记',
  'ai.rag.thresholdLabel': '严格度阈值',
  'ai.rag.thresholdLoose': '宽松 0.25',
  'ai.rag.thresholdBalanced': '均衡推荐 0.35',
  'ai.rag.thresholdStrict': '严格 0.50',
  'ai.rag.topologyLabel': '关联知识展开方式',
  'ai.rag.topologyIntentAuto': '智能判断（推荐）',
  'ai.rag.topologyFocusOnly': '只看当前卡片',
  'ai.rag.topologyAlwaysNeighbors': '总是附带前后关联',
  'ai.rag.sandboxTitle': '检索效果测试台',
  'ai.rag.sandboxPlaceholder': '输入测试问题，检查哪些笔记段落会被保留或过滤...',
  'ai.rag.sandboxRun': '模拟检索',
  'ai.rag.turnSummary': '已精准参考 {{kept}} 段最相关笔记（已自动忽略 {{filtered}} 段无关内容）',
  'ai.rag.rerankConfigAlert': '精准筛选模型配置异常（HTTP {{status}}），已自动回退基础匹配，请检查设置',
  'ai.rag.phaseKbSearching': '正在翻查课程笔记：「{{query}}」…',
  'ai.rag.phaseKbReading': '正在精读知识点：《{{title}}》…',
} as const satisfies LocaleMessages;

export type UiMessageKey = keyof typeof BASE_ZH_CN_MESSAGES;

export const BASE_EN_MESSAGES: Record<UiMessageKey, string> = {
  // Navigation
  'nav.dashboard': 'Dashboard',
  'nav.collections': 'Collections',
  'nav.flashcards': 'Flashcards',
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
  'appearance.subtitle': 'Customize color themes, 5-color annotation marks, page width, 3-domain typography, and language',
  'appearance.tabTheme': 'Theme',
  'appearance.tabAnnotations': 'Annotations & Colors',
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
  'appearance.contrastAutoHint': 'Button ink, 5-color study marks, and subtle surfaces derive automatically to meet WCAG AA',
  'appearance.contentWidthLabel': 'Page Display Width',
  'appearance.contentWidthHint': 'Controls maximum canvas width across dashboards, reading notes, and flashcards',
  'appearance.contentWidthPage': 'Workspace',
  'appearance.contentWidthReading': 'Single Col',
  'appearance.contentWidthSplit': 'Bilingual Split',
  'appearance.contentWidthFlashcard': 'Flashcard',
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
  'studyColor.livePreviewTitle': 'Live Theme-Adaptive Preview',
  'studyColor.hueLabel': 'Same-Gamut Hue',
  'studyColor.vibrancyLabel': 'Vibrancy',
  'studyColor.intensityLabel': 'Highlight Intensity',
  'studyColor.swatchesLabel': 'Curated Swatches',
  'studyColor.gamutLockedHint': 'Locked inside its hue gamut with WCAG contrast guardrails',
  'studyColor.collisionAvoidedBadge': 'Auto-separated',
  'studyColor.resetColor': 'Reset to Auto',
  'studyColor.resetChannelColors': 'Reset Channel Colors',
  'studyColor.tuneColorBtn': 'Tune same-gamut shade',
  'studyColor.unsavedNotesHint': 'Unsaved note edits',
  'studyColor.savedNotesHint': 'Notes saved',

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
  'dashboard.subtitle': 'Track module progress, due spaced reviews, and weak areas',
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
  'flashcards.title': 'Spaced Review',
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

  // v4.7 / v4.8: Selection Menu, Unified 5-Color Pure Labels & Inline Annotation Morph
  'selection.highlight': 'Highlight',
  'selection.highlightRed': 'Red Highlight',
  'selection.highlightYellow': 'Yellow Highlight',
  'selection.highlightGreen': 'Green Highlight',
  'selection.highlightBlue': 'Blue Highlight',
  'selection.highlightPurple': 'Purple Highlight',
  'selection.removeHighlight': 'Remove highlight',
  'selection.underline': 'Underline',
  'selection.underlineRed': 'Red Underline',
  'selection.underlineYellow': 'Yellow Underline',
  'selection.underlineGreen': 'Green Underline',
  'selection.underlineBlue': 'Blue Underline',
  'selection.underlinePurple': 'Purple Underline',
  'selection.excerptNote': 'Excerpt Note',
  'selection.recolorHint': 'Recolor (click dot to recolor · click label to add)',
  'selection.addCloze': 'Make Cloze Card',
  'selection.searchNotes': 'Search Selected Text',
  'selection.aiGroupTitle': 'AI Tutor (Prefill Input)',
  'selection.customizeAiActions': 'Customize AI selection actions',
  'selection.askAi': 'Ask AI (with excerpt)',
  'selection.moreAiActions': 'More AI Actions ({{count}})',
  'selection.backToMenu': 'Back to menu',
  'selection.saveNote': 'Save Note',
  'selection.notePlaceholder': 'Write a note, key point, or cue for this excerpt (Enter to save, Shift+Enter for newline)...',
  'selection.noteDisabledNonConcept': 'Excerpt notes are available on concept cards only',
  'selection.colorRed': 'Red Underline',
  'selection.colorYellow': 'Yellow Underline',
  'selection.colorGreen': 'Green Underline',
  'selection.colorBlue': 'Blue Underline',
  'selection.colorPurple': 'Purple Underline',
  'selection.colorViolet': 'Purple Underline',
  'selection.colorRose': 'Red Underline',
  'selection.colorLegendBtn': 'Color Legend',
  'selection.recoloredToast': 'Underline color updated',

  // v4.7: AI Re-anchor Annotation Form & Non-disruptive Feedback
  'ai.reanchor.formTitle': 'Save AI Answer as Note',
  'ai.reanchor.modeExcerpt': 'Anchor to Original Excerpt',
  'ai.reanchor.modeConcept': 'Whole-Card Note',
  'ai.reanchor.sourceSameTurn': 'From this turn selection',
  'ai.reanchor.sourceEarlierTurn': 'From earlier turn selection',
  'ai.reanchor.sourceSeed': 'From active selection',
  'ai.reanchor.earlierTurnHint': 'If the topic changed, switch to Whole-Card Note above',
  'ai.reanchor.targetChangedHint': 'Target concept changed; switched to Whole-Card Note (switch back to restore excerpt anchor)',
  'ai.reanchor.hiddenLangHint': 'The anchored language is currently hidden; saving will expand bilingual view on this card to show the underline',
  'ai.reanchor.underlineColorLabel': 'Underline color',
  'ai.reanchor.savedBadge': 'Anchored to excerpt',
  'ai.reanchor.savedConceptBadge': 'Saved as concept note',
  'ai.reanchor.locateExcerpt': 'Locate excerpt',
  'ai.reanchor.openAnnotations': 'Open notes',
  'ai.reanchor.returnToAi': 'Back to AI Tutor',
  'ai.reanchor.savedToast': 'Anchored to excerpt ({{color}} underline)',

  // v4.7: 3-State Web Search Toggle & Plain-Language Cache Diagnostics
  'ai.search.modeAuto': 'Web: Smart Auto',
  'ai.search.modeForceOnce': 'Web: Search This Turn',
  'ai.search.modeOff': 'Web: Off This Chat',
  'ai.search.modeAutoHint': 'Model decides automatically when to search; zero latency for in-course questions',
  'ai.search.modeForceOnceHint': 'Force web search for this turn only, then revert to Smart Auto',
  'ai.search.modeOffHint': 'Disable web search in this thread; use course notes and model knowledge only',
  'ai.search.unconfiguredGuide': 'Web search not configured · Open AI Settings',
  'ai.search.toolCallingStatus': 'Searching the web: {{query}}',
  'ai.search.privacyBlocked': 'Web query blocked by privacy guard',
  'ai.cache.hitSaved': 'Saved {{percent}}% context cost',
  'ai.cache.coldStart': 'Building context cache',
  'ai.cache.prefixRebuilt': 'Context refreshed; rebuilding cache',
  'ai.cache.providerRoutingMiss': 'Provider routed to a cold node; standard billing this turn',
  'ai.cache.usageUnavailable': 'Cache metrics unavailable from this provider',
  'ai.cache.tooltipTitle': 'Prefix Cache Diagnosis',
  'ai.cache.tooltipHitDetail': 'Cached {{cached}} / {{prompt}} tokens (prefix hash {{hash}} matched)',
  'ai.cache.tooltipProviderNote': 'DeepSeek Official uses distributed disk KV cache (typically 90%+ hit); multi-tenant clusters like SiliconFlow cache per GPU replica and may miss after load-balancer routing or idle TTL.',
  'ai.cache.refreshSystemPrompt': 'Refresh System Prompt',
  'ai.cache.payloadTooLargeWarn': 'Request nears proxy payload limit; older images were trimmed or run /compact',
  'ai.context.bannerRecommendCompact': 'Conversation uses {{percent}}% of model window; compacting is recommended',
  'ai.context.bannerAutoCompact': 'Reached {{percent}}% context window threshold; auto-compacting earlier turns',

  // v4.7: 3-Tier Ergonomic Shortcuts & 1-5 / 6-0 Legend
  'shortcuts.tierFrequent': 'Frequent Single-Key',
  'shortcuts.tierCommon': 'Common Short-Reach',
  'shortcuts.tierSystem': 'System Low-Frequency',
  'shortcuts.scopeGlobal': 'Global',
  'shortcuts.scopeModule': 'Module Study',
  'shortcuts.scopeFlashcards': 'Flashcards',
  'shortcuts.scopeExam': 'Mock Exam',
  'shortcuts.numberRowLegendMastery': 'Mastery',
  'shortcuts.numberRowLegendFlags': '5-Color Flags',
  'shortcuts.aliasHint': 'Also: {{aliases}}',
  'flags.pickerShortcutHint': '6–0 / ⌫',
  'flags.buttonTooltip': 'Flag: F quick toggle · Shift+F picker · 6 Red 7 Yellow 8 Green 9 Blue 0 Purple',
  'flags.toastApplied': 'Flagged {{color}} (press {{digit}} again to clear)',
  'flags.toastSwitched': 'Switched to {{color}} flag (press ⌫ or {{digit}} to clear)',
  'flags.toastCleared': 'Flag cleared',

  // v4.7: 4-Tier Hybrid Search & Phase 3 Plain-Language Analytics Tour
  'search.tierExact': 'Exact',
  'search.tierFuzzy': 'Typo Match',
  'search.tierPartial': 'Matched: {{terms}}',
  'search.tierSemantic': 'Semantic',
  'analytics.demo.tabExamReport': 'Post-Exam Diagnostic Report',
  'analytics.demo.tabAnalyticsHub': 'Learning Analytics Center',
  'analytics.demo.tourTitle': 'Diagnostic Highlights Tour',
  'analytics.demo.tourMatrixTitle': 'Objective vs Subjective Matrix',
  'analytics.demo.tourMatrixSub': 'Spot pick-right, write-wrong gaps',
  'analytics.demo.tourTransitionsTitle': 'Error Recovery & Stamina',
  'analytics.demo.tourTransitionsSub': 'Fixed/relapsed & late-exam fatigue',
  'analytics.demo.tourBlindspotsTitle': 'False Mastery & Flag Audit',
  'analytics.demo.tourBlindspotsSub': 'Missed despite mastery · flag check',
  'analytics.demo.tourPriorityTitle': 'Best-ROI Revision Board',
  'analytics.demo.tourPrioritySub': 'Exam weight × score gap',
  'analytics.demo.missingSignalToast': 'This persona has no alerts for this panel; switch to Desktop Full-Signal Sprint to preview it',
  'analytics.matrix.readGuide': 'X-axis = Objective accuracy · Y-axis = Subjective score rate · Focus on bottom-right (can pick, cannot write) and bottom-left (blind spots)',

  // v4.7: Annotation Drawer Sort/Filter & Unified Filter Primitives
  'annotations.tabConcept': 'Card Notes',
  'annotations.tabExcerpt': 'Excerpt Notes',
  'annotations.tabAll': 'All',
  'annotations.filterSource': 'Source',
  'annotations.sourcePersonal': 'Personal Notes',
  'annotations.sourceAi': 'AI Answers',
  'annotations.filterLang': 'Language',
  'annotations.langEn': 'English (EN)',
  'annotations.langZh': 'Chinese (ZH)',
  'annotations.filterSort': 'Sort',
  'annotations.sortPinnedLatest': 'Pinned & newest first',
  'annotations.sortOldestFirst': 'Oldest first',
  'annotations.clearFilters': 'Clear filters',
  'annotations.matchedCount': '{{matched}} / {{total}} matched',
  'annotations.underlineColor': 'Underline:',
  'filter.triggerLabel': 'Filter',
  'filter.resetAll': 'Reset all',
  'filter.pauseFilters': 'Pause filters',
  'filter.resumeFilters': 'Resume filters',
  'flashcards.cramCurveProtected': 'Memory curve protected',
  'flashcards.cramCurveUpdating': 'Cram updates schedule',

  // v4.8: ColorLegendEditorDialog (Unified 5-Color User Legend Notes <= 10 chars)
  'colorLegend.title': 'Customize 5-Color Legend',
  'colorLegend.subtitle': 'Color names stay as fixed prefixes. Add an optional note (up to 10 characters) for your personal rule; leave blank to show the color name only.',
  'colorLegend.tabFlag': 'Flags (5)',
  'colorLegend.tabHighlight': 'Highlights (5)',
  'colorLegend.tabUnderline': 'Underlines (5)',
  'colorLegend.underlineDefaultTip': 'Tip: Manual notes default to blue underline and AI excerpts default to purple underline; you can recolor anytime.',
  'colorLegend.placeholderRed': 'e.g. Key formula',
  'colorLegend.placeholderYellow': 'e.g. Core definition',
  'colorLegend.placeholderGreen': 'e.g. Mastered / Case',
  'colorLegend.placeholderBlue': 'e.g. Question to review',
  'colorLegend.placeholderPurple': 'e.g. Theorem / Proof',
  'colorLegend.clearCurrentTab': 'Clear This Group',
  'colorLegend.clearRow': 'Clear note',
  'colorLegend.save': 'Save Legend',
  'colorLegend.savedToast': 'Color legend updated',
  'colorLegend.emptyGuide': 'Want personal color rules? Add short notes (e.g. Red = Must-know)',
  'colorLegend.entryLabel': 'Annotation Color Legend',

  // v4.8: ClozeStudioModal & Inline Cloze Management
  'clozeStudio.titleCreate': 'Interactive Cloze Flashcard Studio',
  'clozeStudio.titleEdit': 'Edit Personal Cloze Flashcard',
  'clozeStudio.cardTitleLabel': 'Card Title',
  'clozeStudio.cardTitlePlaceholder': 'Enter a descriptive flashcard title...',
  'clozeStudio.detectedHighlightsTitle': 'Detected {{count}} highlights in selection — check colors to convert into clozes:',
  'clozeStudio.detectedHighlightsSub': 'Checked highlights become fill-in blanks; original highlight colors in your notes stay intact.',
  'clozeStudio.detectedDefaultOnlyTitle': 'Detected {{count}} default cloze(s) in selection — toggle all on or off:',
  'clozeStudio.detectedDefaultOnlySub': 'Toggle all default clozes together; edit or remove individual blanks directly in the editor below.',
  'clozeStudio.detectedLinkageTitleMixed': 'Detected {{hlCount}} highlight(s) & {{sysCount}} default cloze(s) — check items to convert:',
  'clozeStudio.detectedLinkageSubMixed': 'Checked highlights and default clozes become blanks (toggle all default clozes together, or edit single items below); original note highlights stay intact.',
  'clozeStudio.allHighlights': 'All Highlights ({{count}})',
  'clozeStudio.allDetectedClozes': 'All ({{count}})',
  'clozeStudio.defaultClozes': 'Default Clozes ({{count}})',
  'clozeStudio.preservedManualEditHint': 'Kept {{count}} manually edited cloze item(s)',
  'clozeStudio.detectedSystemClozesTitle': 'Selection includes {{count}} default course clozes',
  'clozeStudio.hideSystemClozeInNotes': 'Also hide this default cloze in the original concept card',
  'clozeStudio.longSelectionTip': 'Select any key phrase in the editor and click "Make Cloze" (Ctrl+Shift+C)',
  'clozeStudio.makeCloze': 'Make Cloze',
  'clozeStudio.removeCloze': 'Unwrap Cloze',
  'clozeStudio.hintInputLabel': 'Mask hint (optional, e.g. protocol name)',
  'clozeStudio.tabFront': 'Front (Prompt & Clozes)',
  'clozeStudio.tabBack': 'Back (Answer & Notes)',
  'clozeStudio.autoDeriveBack': 'Auto-include revealed front text on back',
  'clozeStudio.backPlaceholder': 'Add optional explanation, key steps, or memory cues...',
  'clozeStudio.previewMasked': 'Masked Front',
  'clozeStudio.previewRevealed': 'Revealed Back',
  'clozeStudio.previewBoth': 'Both Sides',
  'clozeStudio.syntaxHealthWarn': 'Detected {{count}} unclosed marker(s) — click to auto-fix',
  'clozeStudio.syncToConceptBody': 'Apply these clozes to the original concept card (preserving highlight colors)',
  'clozeStudio.saveCreate': 'Save Flashcard',
  'clozeStudio.saveEdit': 'Save Changes',
  'clozeStudio.savedToast': 'Personal cloze flashcard saved',
  'clozeStudio.viewInFlashcards': 'View in Flashcards',
  'clozeStudio.manageCardClozes': 'Clozes {{count}} | Manage',
  'clozeStudio.systemClozesGroup': 'Default Course Clozes (toggleable anytime)',
  'clozeStudio.customClozesGroup': 'My Custom Clozes',
  'clozeStudio.deleteLinkedCardOption': 'Also delete linked flashcard',

  // v4.8: Step 4 Precision Retrieval, Rerank & Local Note Lookup Tools
  'ai.rag.statusReady': 'Course notes ready ({{ready}} / {{total}})',
  'ai.rag.statusSyncNote': 'New personal notes learn automatically in the background without blocking search',
  'ai.rag.rerankToggleTitle': 'Enable Precision Note Filtering (fewer off-topic excerpts)',
  'ai.rag.rerankToggleDesc': 'Cross-checks candidate passages and drops tangentially related noise',
  'ai.rag.kbToolsToggleTitle': 'Allow AI to look up course notes during answers',
  'ai.rag.kbToolsToggleDesc': 'Free local lookup with zero external search cost',
  'ai.rag.advancedSectionTitle': 'Advanced Retrieval Tuning & Diagnostics',
  'ai.rag.rerankModeReuse': 'Reuse Active Provider',
  'ai.rag.rerankModeCustom': 'Custom Rerank API',
  'ai.rag.testRerank': 'Test Rerank',
  'ai.rag.topNLabel': 'Max passages per turn',
  'ai.rag.thresholdLabel': 'Relevance threshold',
  'ai.rag.thresholdLoose': 'Loose 0.25',
  'ai.rag.thresholdBalanced': 'Balanced 0.35',
  'ai.rag.thresholdStrict': 'Strict 0.50',
  'ai.rag.topologyLabel': 'Related concept expansion',
  'ai.rag.topologyIntentAuto': 'Smart Auto (Recommended)',
  'ai.rag.topologyFocusOnly': 'Focused Card Only',
  'ai.rag.topologyAlwaysNeighbors': 'Always Include Neighbors',
  'ai.rag.sandboxTitle': 'Retrieval Hit Test Bench',
  'ai.rag.sandboxPlaceholder': 'Enter a test question to inspect kept vs. filtered passages...',
  'ai.rag.sandboxRun': 'Simulate Retrieval',
  'ai.rag.turnSummary': 'Referenced {{kept}} high-relevance passages ({{filtered}} noisy candidates filtered)',
  'ai.rag.rerankConfigAlert': 'Precision filter model error (HTTP {{status}}); fell back to base matching — please check settings',
  'ai.rag.phaseKbSearching': 'Looking up course notes: "{{query}}"…',
  'ai.rag.phaseKbReading': 'Reading concept card: "{{title}}"…',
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

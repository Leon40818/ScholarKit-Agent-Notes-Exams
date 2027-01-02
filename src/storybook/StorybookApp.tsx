import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpDown,
  Award,
  BookOpen,
  Calculator,
  Calendar,
  CheckCircle2,
  CircleDashed,
  CircleDot,
  Clock,
  Columns2,
  Eye,
  FileQuestion,
  Flag,
  Globe,
  Info,
  Layers,
  LayoutTemplate,
  Map as MapIcon,
  Maximize2,
  Minus,
  Monitor,
  Moon,
  Palette,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PanelTop,
  PenLine,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Smartphone,
  Sparkles,
  Star,
  Sun,
  Tablet,
  Target,
  Zap,
} from 'lucide-react';
import type { MasteryStatus } from '@schema/index';
import type { AiReasoningEffort, SecretSlotIntent } from '@/engine/ai-config';
import type { ListPageSizeOption } from '@/hooks/useListView';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CollapsibleAdvancedSection } from '@/components/ui/collapsible-advanced-section';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  MODAL_SIZE_CLASSES,
  type ModalSize,
} from '@/components/ui/dialog';
import { EffortVisualSlider } from '@/components/ui/effort-visual-slider';
import {
  DOUBT_FLAG_ACTIVE_SURFACE_STYLE,
  DoubtTriangleFlagIcon,
} from '@/components/ui/doubt-triangle-flag-icon';
import { FilterCheckbox, LinearSwitch } from '@/components/ui/filter-checkbox';
import { HoverMarqueeText } from '@/components/ui/hover-marquee-text';
import { InlineCollapsibleFilterBar } from '@/components/ui/inline-collapsible-filter-bar';
import { ListPaginationBar } from '@/components/ui/list-pagination-bar';
import { MasteryRatingStrip } from '@/components/ui/mastery-rating-strip';
import { PageInfoButton } from '@/components/ui/page-info-button';
import { PageSection, PageSheet } from '@/components/ui/page-sheet';
import { Progress } from '@/components/ui/progress';
import { RadialMasteryRing } from '@/components/ui/radial-mastery-ring';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { StudyFocusTimerBadge } from '@/components/ui/study-focus-timer-badge';
import { SupportiveExitDialog } from '@/components/ui/supportive-exit-dialog';
import { UnderlineTabs } from '@/components/ui/underline-tabs';
import {
  UnifiedDateTimePicker,
  buildDefaultExamDateTimePresets,
} from '@/components/ui/unified-datetime-picker';
import { FilterSection } from '@/components/ui/unified-filter-popover';
import { UnifiedSelect } from '@/components/ui/unified-select';
import { WorkflowStepper } from '@/components/ui/workflow-stepper';
import { WriteOnlySecretInput } from '@/components/ui/write-only-secret-input';
import { ChartInsightBanner } from '@/components/charts/ChartInsightBanner';
import { FloatingCalculatorWindow } from '@/components/exam/FloatingCalculatorWindow';
import { QuestionTagPicker } from '@/components/exam/QuestionTagPicker';
import {
  QuestionTagFilterCombobox,
  type RegisteredTagOption,
} from '@/components/retention/QuestionTagFilterCombobox';
import {
  listCourseQuestionTags,
  setQuestionTags,
  upsertQuestionTag,
} from '@/engine/db';
import { invalidateCourseQuestionTagsCache } from '@/hooks/use-question-tags';
import { ChartResetButton } from '@/components/charts/ChartResetButton';
import {
  InteractiveChartLegendGroup,
  InteractiveChartLegendItem,
  toggleMultiSelectKey,
} from '@/components/charts/InteractiveChartLegend';
import { GraphLockedNodeBar } from '@/components/study/GraphViewportShell';
import { STUDY_COLORS, type StudyColor } from '@/lib/annotation-colors';
import { StudyFocusClock } from '@/lib/study-focus-timer';
import {
  CONTENT_WIDTH_PRESETS,
  DEFAULT_APPEARANCE_CONFIG,
  THEME_PRESETS,
  applyAppearanceToDocument,
  type ContentWidthId,
  type DarkThemePresetId,
  type LightThemePresetId,
  type ThemePresetId,
} from '@/lib/appearance';
import { computeWeightedMasonryProfile } from '@/lib/flashcard-preview';
import {
  formatFlashcardFooterTelemetry,
  resolveFlashcardHealthBadgeMeta,
  resolveFlashcardTypeBadgeMeta,
} from '@/lib/flashcard-tag-semantics';
import { computeGraphHudAvoidance } from '@/lib/graph-hud-avoidance';
import {
  getAppearanceTabGuides,
  type AppearanceGuideTabKey,
} from '@/lib/tab-info-guides';
import type {
  FlashcardHorizontalRailStyle,
  FlashcardRailDockPosition,
  FlashcardRailExpandMode,
  FlashcardRailIconShape,
  FlashcardVerticalRailStyle,
} from '@/lib/fsrs-session';
import { FLAG_META } from '@/lib/flags';
import { saveUiLocale, useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

type StorybookTab = 'atoms' | 'organisms' | 'blueprints';
type ViewportPreset = 'desktop' | 'tablet' | 'mobile';

interface PageBlueprintSpec {
  id: string;
  routeView: string;
  nameZh: string;
  nameEn: string;
  sourceFile: string;
  headerPattern: string;
  filterCarrier: 'Carrier A (Popover)' | 'Carrier B (InlineCollapsibleFilterBar)' | 'None / Local Tabs';
  modeSwitcher: string;
  itemInspector: string;
  paginationPrimitive: string;
  keyTestIds: readonly string[];
  notesZh: string;
}

const PAGE_BLUEPRINTS: readonly PageBlueprintSpec[] = [
  {
    id: 'dashboard',
    routeView: 'dashboard',
    nameZh: '课程总览',
    nameEn: 'Course Dashboard',
    sourceFile: 'src/components/retention/MasteryDashboard.tsx',
    headerPattern: '画布原生左右战略指挥带（左主操作 + 右高紧迫倒计时）+ 2 行独立芯片 + 发丝线 KPI 带',
    filterCarrier: 'None / Local Tabs',
    modeSwitcher: '物理弹簧 <SegmentedControl>（智能规则计划 | AI 定制计划）',
    itemInspector: '直达章节 / 闪卡冲刺 / 模拟卷 / 双模学习计划一键跳转',
    paginationPrimitive: '发丝线章节与模拟卷目录',
    keyTestIds: ['dashboard-info-btn', 'dashboard-exam-countdown', 'study-plan-panel', 'dashboard-mastery-row'],
    notesZh: 'C12 去卡片堆叠：无外层白卡套盒，右翼超大等宽倒计时配双轨对撞条与 h-8 等高操作行。',
  },
  {
    id: 'module',
    routeView: 'module',
    nameZh: '讲义学习',
    nameEn: 'Module Reading',
    sourceFile: 'src/components/study/ModuleView.tsx',
    headerPattern: 'AppShell 黄金顶栏 + h1 + <PageInfoButton> + 可调宽左右侧栏 + 折叠目录',
    filterCarrier: 'Carrier A (Popover)',
    modeSwitcher: '顶栏 <SegmentedControl> (精读|速记, 纯英|英+中|双栏|中文) + 定宽挖空开关',
    itemInspector: '关联习题 & 关联概念均进 ContextDrawer 双向回溯栈',
    paginationPrimitive: '流式讲义卡片（零静默截断）',
    keyTestIds: [
      'topbar-reading-mode-control',
      'topbar-language-mode-control',
      'topbar-cloze-toggle',
      'topbar-filter-toggle',
      'left-sidebar-resize-handle',
      'right-toc-resize-handle',
      'toc-grouped-list',
    ],
    notesZh: '知识卡 3 组独立关系行、纯 CSS 纸墨批注气泡、划词删挖空与点击直接切换遮挡/答案。',
  },
  {
    id: 'flashcards',
    routeView: 'flashcards',
    nameZh: '智能记忆复习',
    nameEn: 'Smart Flashcards',
    sourceFile: 'src/components/retention/FlashcardSession.tsx',
    headerPattern: '开局台 (h1 + <PageInfoButton> + 单一复习设置) → 学习态 36px 沉浸微条 (精刷|考前速览)',
    filterCarrier: 'Carrier B (InlineCollapsibleFilterBar)',
    modeSwitcher: '4 槽商品网格 + 沉浸双模 <SegmentedControl> (专注精刷 | 考前无界瀑布流速览)',
    itemInspector: '56px 单轴右轨 + 外侧零遮挡更多列 + 双轴光学居中 + 默认双面详情模态',
    paginationPrimitive: '商品网格 & 暂停卡 <ListPaginationBar> + 速览无界瀑布流',
    keyTestIds: [
      'flashcard-immersive-topbar',
      'flashcard-immersive-mode-switcher',
      'flashcard-masonry-skim-grid',
      'feed-more-column',
      'deck-settings-dialog',
      'flashcard-guide-btn',
    ],
    notesZh: 'C11 严格单入口（零重复复习设置/零反直觉 Flame）；左 3px S–D 色脊与个人标旗/健康态严格分槽；考前速览零打分摩擦。',
  },
  {
    id: 'exam',
    routeView: 'exam',
    nameZh: '练习与模考',
    nameEn: 'Exam Workbench',
    sourceFile: 'src/components/exam/ExamWorkbench.tsx',
    headerPattern: '全屏考试顶栏 + <SegmentedControl> (练习|模考) + <PageInfoButton>',
    filterCarrier: 'None / Local Tabs',
    modeSwitcher: '答题卡 <SegmentedControl> (全部|未答|标旗) + 题卡置信度 <SegmentedControl>',
    itemInspector: '交卷报告点击原题 → ContextDrawer 单题抽屉（不丢失报告页）',
    paginationPrimitive: '单题导航网格',
    keyTestIds: ['exam-mode-switcher', 'question-ask-ai', 'exam-info-btn'],
    notesZh: '保留 1–5/A–E 五选项快捷键，标题与按钮均防重叠。',
  },
  {
    id: 'diagnostics',
    routeView: 'exam (report) / analytics',
    nameZh: '考后多维诊断',
    nameEn: 'Exam Diagnostics',
    sourceFile: 'src/components/exam/ExamDiagnosticWorkspace.tsx',
    headerPattern: '4 层认知金字塔：L1 结论 → L2 Subgrid 齐平 + 同屏聚焦下钻 → L3 节奏×四象限 → L4 横向处方',
    filterCarrier: 'None / Local Tabs',
    modeSwitcher: '5 组图表视图切换全部收敛为 <SegmentedControl size="xs">',
    itemInspector: '同屏 Focus+Context 零跳滚下钻 + 逐题表直通 ContextDrawer 单题抽屉',
    paginationPrimitive: '<DataLedgerTable>',
    keyTestIds: ['diagnostic-ledger-table', 'exam-layer2-focus-dock', 'speed-accuracy-quadrant-strip'],
    notesZh: '248px 大花瓣图与左栏 Subgrid 3 行严格齐平，彻底取消下钻 scrollIntoView 跳滚与底部空白。',
  },
  {
    id: 'collections',
    routeView: 'collections',
    nameZh: '我的收藏夹',
    nameEn: 'Collections',
    sourceFile: 'src/components/retention/CollectionsView.tsx',
    headerPattern: '画布直落页头 + 发丝线分组导航 + 单行动作带（去重本地挖空与五色旗条）',
    filterCarrier: 'Carrier B (InlineCollapsibleFilterBar)',
    modeSwitcher: '顶栏统一挖空驱动 + 页内 collections-cloze-banner + surface="flat" 筛选栏',
    itemInspector: '概念卡与关联习题均进 ContextDrawer',
    paginationPrimitive: 'useListView + <ListPaginationBar>',
    keyTestIds: ['collections-cloze-banner', 'collections-inline-filter-panel', 'collections-info-btn'],
    notesZh: 'C12 扁平化零叠卡；<Calendar> 内嵌于 UnifiedSelect；空收藏组自动隐藏筛选栏。',
  },
  {
    id: 'errors',
    routeView: 'errors',
    nameZh: '错题与薄弱本',
    nameEn: 'Error & Weakness Notebook',
    sourceFile: 'src/components/retention/ErrorNotebook.tsx',
    headerPattern: 'h1 + <PageInfoButton> + <UnderlineTabs> (错题本|薄弱知识点)',
    filterCarrier: 'Carrier B (InlineCollapsibleFilterBar)',
    modeSwitcher: '<UnderlineTabs> 双 Tab + 薄弱卡复用 <MasteryRatingStrip>',
    itemInspector: '错题原题 → ContextDrawer 单题抽屉；薄弱点 → 概念抽屉',
    paginationPrimitive: 'useListView + <ListPaginationBar>',
    keyTestIds: ['errors-info-btn', 'errors-inline-filter-bar'],
    notesZh: '双 Tab 各为唯一嵌入式折叠筛选栏，统一单键重置。',
  },
  {
    id: 'analytics',
    routeView: 'analytics',
    nameZh: '学习分析',
    nameEn: 'Learning Analytics',
    sourceFile: 'src/components/retention/AnalyticsDashboard.tsx',
    headerPattern: 'h1 + <PageInfoButton> + <UnderlineTabs> (总览|历史试卷诊断)',
    filterCarrier: 'None / Local Tabs',
    modeSwitcher: 'SvgCharts 热力图范围/周期全部采用 <SegmentedControl size="xs">',
    itemInspector: '历史试卷报告完整透传 onJumpToQuestion → ContextDrawer 单题抽屉',
    paginationPrimitive: '<DataLedgerTable> + <ListPaginationBar>',
    keyTestIds: [
      'analytics-info-btn',
      'analytics-dashboard',
      'forecast-weekly-breakdown',
      'module-mastery-funnel',
    ],
    notesZh: 'formatCleanDecimal 根治浮点尾数；4 周负荷带 + 掌握漏斗/Top-3 薄弱直达彻底消除卡片底部留白。',
  },
  {
    id: 'graph',
    routeView: 'graph',
    nameZh: '知识图谱（DAG + 气泡网）',
    nameEn: 'Knowledge Graph (DAG & Bubble)',
    sourceFile: 'src/components/study/ConceptGraph.tsx',
    headerPattern: '单行模式计数 + <SegmentedControl role="tablist"> + 动态着色图例',
    filterCarrier: 'Carrier B (InlineCollapsibleFilterBar)',
    modeSwitcher: '<SegmentedControl role="tablist"> (学习先后路径|语义关联气泡网)',
    itemInspector: '双击 / <GraphLockedNodeBar> / 右侧排行行 → ContextDrawer',
    paginationPrimitive: '排行榜 <ListPaginationBar>',
    keyTestIds: [
      'graph-view-switcher',
      'graph-inline-filter-bar',
      'graph-unified-search-input',
      'graph-scope-select',
      'graph-hide-low-importance-btn',
      'bubble-ranking-sidebar',
    ],
    notesZh: '近邻隔离模式禁空白误退全图；右侧排行栏 0 重复筛选；双模式统一全屏与居中 zoomAt。',
  },
];

const VIEWPORT_WIDTH_MAP: Record<ViewportPreset, string> = {
  desktop: '100%',
  tablet: '1024px',
  mobile: '390px',
};

const STORYBOOK_V4812_COURSE_ID = 'storybook-demo-v4812';
const STORYBOOK_V4812_EXAM_ID = 'demo-exam-1';
const STORYBOOK_V4812_QUESTION_ID = 'demo-q1';

const DEMO_V4812_REGISTERED_TAGS: readonly RegisteredTagOption[] = [
  {
    id: 'sb-tag-attn',
    label: '注意力机制',
    color: 'yellow',
    usageCount: 12,
    scopedCount: 8,
    updatedAt: '2027-01-02T10:00:00.000Z',
  },
  {
    id: 'sb-tag-tf',
    label: 'Transformer',
    color: 'blue',
    usageCount: 9,
    scopedCount: 6,
    updatedAt: '2027-01-02T09:30:00.000Z',
  },
  {
    id: 'sb-tag-trap',
    label: '高频陷阱',
    color: 'red',
    usageCount: 7,
    scopedCount: 5,
    updatedAt: '2027-01-02T09:00:00.000Z',
  },
  {
    id: 'sb-tag-boundary',
    label: '边值与界限',
    color: 'green',
    usageCount: 5,
    scopedCount: 3,
    updatedAt: '2027-01-02T08:30:00.000Z',
  },
  {
    id: 'sb-tag-proof',
    label: '公式推导',
    color: 'purple',
    usageCount: 4,
    scopedCount: 2,
    updatedAt: '2027-01-02T08:00:00.000Z',
  },
  {
    id: 'sb-tag-ghost',
    label: '零使用幽灵标签',
    color: 'red',
    usageCount: 0,
    scopedCount: 0,
    updatedAt: '2027-01-02T07:00:00.000Z',
  },
];

function BlueprintCard({ spec, isEn }: { spec: PageBlueprintSpec; isEn: boolean }) {
  const [miniFilterOpen, setMiniFilterOpen] = useState(false);
  return (
    <div
      data-testid={`storybook-blueprint-${spec.id}`}
      className="rounded-xl border border-border bg-surface p-4 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/70 pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              {isEn ? spec.nameEn : spec.nameZh}
            </h3>
            <PageInfoButton
              title={isEn ? `${spec.nameEn} Guide` : `${spec.nameZh}布局约定`}
              summary={spec.notesZh}
              steps={[
                `页头：${spec.headerPattern}`,
                `筛选：${spec.filterCarrier}`,
                `查验：${spec.itemInspector}`,
              ]}
              data-testid={`sb-bp-info-${spec.id}`}
            />
          </div>
          <p className="mt-0.5 font-mono text-[11px] text-muted-foreground truncate">
            {spec.sourceFile} · route: {spec.routeView}
          </p>
        </div>
        <Badge size="compact" variant={spec.filterCarrier.startsWith('Carrier B') ? 'primary' : 'neutral'}>
          {spec.filterCarrier}
        </Badge>
      </div>

      {/* Live Structural Wireframe Preview */}
      <div className="rounded-lg border border-border/80 bg-background p-3 space-y-2.5 text-xs">
        <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
          <span className="font-semibold text-foreground truncate">
            {isEn ? spec.nameEn : spec.nameZh}
          </span>
          <div className="flex items-center gap-1.5">
            <span className="rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] text-muted-foreground">
              {spec.modeSwitcher.slice(0, 26)}
            </span>
          </div>
        </div>

        {spec.filterCarrier === 'Carrier B (InlineCollapsibleFilterBar)' && (
          <InlineCollapsibleFilterBar
            open={miniFilterOpen}
            onOpenChange={setMiniFilterOpen}
            hiddenActiveCount={1}
            totalActiveCount={1}
            onReset={() => setMiniFilterOpen(false)}
            collapsedBar={
              <span className="text-[11px] text-muted-foreground">
                {isEn ? 'Single Search + Scope + Quick Switch' : '唯一搜索框 + 唯一范围 + 快捷开关'}
              </span>
            }
            summary={isEn ? 'Showing 18 / 26' : '显示 18 / 26'}
          >
            <FilterSection title={isEn ? 'Expanded Facets (Zero Shadow Box)' : '展开多维筛选（零套盒发丝线）'}>
              <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                <span>5色旗标</span> · <span>掌握度 1–5</span> · <span>重要度 S–D</span>
              </div>
            </FilterSection>
          </InlineCollapsibleFilterBar>
        )}

        <dl className="grid grid-cols-1 gap-1.5 text-[11px]">
          <div className="flex gap-2">
            <dt className="w-20 shrink-0 font-medium text-muted-foreground">页头规范</dt>
            <dd className="text-foreground/90">{spec.headerPattern}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-20 shrink-0 font-medium text-muted-foreground">模式切换</dt>
            <dd className="text-foreground/90">{spec.modeSwitcher}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-20 shrink-0 font-medium text-muted-foreground">单项查验</dt>
            <dd className="text-foreground/90">{spec.itemInspector}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-20 shrink-0 font-medium text-muted-foreground">分页/台账</dt>
            <dd className="text-foreground/90">{spec.paginationPrimitive}</dd>
          </div>
        </dl>

        <div className="flex flex-wrap items-center gap-1 border-t border-border/60 pt-2">
          {spec.keyTestIds.map((tid) => (
            <code
              key={tid}
              className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-primary"
            >
              {tid}
            </code>
          ))}
        </div>
      </div>
    </div>
  );
}

export function StorybookApp() {
  const { locale, pickText } = useI18n();
  const isEn = locale === 'en';

  const [activeTab, setActiveTab] = useState<StorybookTab>('atoms');
  const [dark, setDark] = useState<boolean>(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
  );
  const [presetId, setPresetId] = useState<ThemePresetId>(DEFAULT_APPEARANCE_CONFIG.lightThemeId);
  const [viewport, setViewport] = useState<ViewportPreset>('desktop');

  // Interactive demo states
  const [demoMastery, setDemoMastery] = useState<MasteryStatus>('level_3');
  const [demoSeg, setDemoSeg] = useState<'detailed' | 'cram'>('detailed');
  const [demoLangSeg, setDemoLangSeg] = useState<'en' | 'en_zh' | 'split' | 'zh'>('split');
  const [demoClozeMasked, setDemoClozeMasked] = useState(true);
  const [demoSwitch, setDemoSwitch] = useState(true);
  const [demoCheckedFlags, setDemoCheckedFlags] = useState<StudyColor[]>(['red', 'blue']);
  const [demoInlineOpen, setDemoInlineOpen] = useState(true);
  const [demoSubTab, setDemoSubTab] = useState<'one' | 'two' | 'three'>('one');
  const [demoStep, setDemoStep] = useState<'provider' | 'key' | 'model' | 'verify'>('key');
  const [demoPage, setDemoPage] = useState(1);
  const [demoPageSize, setDemoPageSize] = useState<ListPageSizeOption>(10);
  const [demoEffort, setDemoEffort] = useState<AiReasoningEffort>('high');
  const [demoSecretIntent, setDemoSecretIntent] = useState<SecretSlotIntent>({ action: 'keep' });
  const [demoIsolate, setDemoIsolate] = useState(false);
  const [demoCourseSelect, setDemoCourseSelect] = useState<string>('ai301');
  const [demoRadialMastery, setDemoRadialMastery] = useState<MasteryStatus>('level_4');
  const [demoRowSort, setDemoRowSort] = useState<string>('recommended');
  const [demoDateFilter, setDemoDateFilter] = useState<string>('all');
  const [demoLegendSeries, setDemoLegendSeries] = useState<Array<'correct' | 'missed' | 'time_sink'>>([]);
  const [demoLegendHovered, setDemoLegendHovered] = useState<'correct' | 'missed' | 'time_sink' | null>(null);
  const [demoLegendBudget, setDemoLegendBudget] = useState<boolean>(true);
  const [demoPlanMode, setDemoPlanMode] = useState<'rule' | 'ai'>('rule');
  const [demoExitDialogOpen, setDemoExitDialogOpen] = useState<boolean>(false);
  const [demoSurfaceMode, setDemoSurfaceMode] = useState<'flat' | 'card'>('flat');
  // v4.8.7 Showcase interactive states
  const [demoContentWidth, setDemoContentWidth] = useState<ContentWidthId>('wide');
  const [demoExamDateTime, setDemoExamDateTime] = useState<string>('2027-01-20T09:00');
  const [demoFilterDate, setDemoFilterDate] = useState<string>('2027-01-01');
  const [demoChartResetDirty, setDemoChartResetDirty] = useState<boolean>(true);
  const [demoRailDock, setDemoRailDock] = useState<FlashcardRailDockPosition>('right');
  const [demoRailExpand, setDemoRailExpand] = useState<FlashcardRailExpandMode>('split');
  // v4.8.8 Showcase interactive states
  const [demoUrgencyTier, setDemoUrgencyTier] = useState<'calm' | 'alert' | 'urgent'>('alert');
  const [demoMasonryFaceMode, setDemoMasonryFaceMode] = useState<'dual' | 'front'>('dual');
  const [demoV488RailDock, setDemoV488RailDock] = useState<FlashcardRailDockPosition>('right');
  const [demoV488VertStyle, setDemoV488VertStyle] = useState<FlashcardVerticalRailStyle>('circle-staggered');
  const [demoV488HorizStyle, setDemoV488HorizStyle] = useState<FlashcardHorizontalRailStyle>('rect-ribbon');
  const [demoModalSize, setDemoModalSize] = useState<Exclude<ModalSize, 'fullscreen'>>('wide');
  const [demoModalPreviewOpen, setDemoModalPreviewOpen] = useState<boolean>(false);
  // v4.8.9 Showcase interactive states
  const [demoV489MasonryCol, setDemoV489MasonryCol] = useState<number>(0);
  const [demoV489RailAxis, setDemoV489RailAxis] = useState<'vertical' | 'horizontal'>('vertical');
  const [demoV489IconShape, setDemoV489IconShape] = useState<FlashcardRailIconShape>('square');
  const [demoV489InfoTab, setDemoV489InfoTab] = useState<AppearanceGuideTabKey>('theme');
  const [demoV489GraphProbe, setDemoV489GraphProbe] = useState<'clear' | 'bottom-right' | 'top-right'>('bottom-right');
  // v4.8.12 Showcase interactive states
  const [demoV4812DoubtActive, setDemoV4812DoubtActive] = useState<boolean>(true);
  const [demoV4812SelectedTagIds, setDemoV4812SelectedTagIds] = useState<string[]>(['sb-tag-attn']);
  const [demoV4812CalcOpen, setDemoV4812CalcOpen] = useState<boolean>(true);
  const [demoV4812CalcFloating, setDemoV4812CalcFloating] = useState<boolean>(false);
  const [demoV4812CalcLastInsert, setDemoV4812CalcLastInsert] = useState<string | null>(null);

  // Seed demo course tags once for the live QuestionTagPicker showcase
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const existing = await listCourseQuestionTags(STORYBOOK_V4812_COURSE_ID);
        if (cancelled || existing.length > 0) return;
        const seeded = await Promise.all([
          upsertQuestionTag(STORYBOOK_V4812_COURSE_ID, '高频陷阱', 'red'),
          upsertQuestionTag(STORYBOOK_V4812_COURSE_ID, 'Transformer', 'blue'),
          upsertQuestionTag(STORYBOOK_V4812_COURSE_ID, '注意力机制', 'yellow'),
          upsertQuestionTag(STORYBOOK_V4812_COURSE_ID, '边值与界限', 'green'),
          upsertQuestionTag(STORYBOOK_V4812_COURSE_ID, '公式推导', 'purple'),
        ]);
        if (cancelled) return;
        await setQuestionTags(
          STORYBOOK_V4812_COURSE_ID,
          STORYBOOK_V4812_EXAM_ID,
          STORYBOOK_V4812_QUESTION_ID,
          [seeded[0].id, seeded[1].id],
        );
        if (!cancelled) {
          invalidateCourseQuestionTagsCache(STORYBOOK_V4812_COURSE_ID);
        }
      } catch {
        // ignore storage errors in restricted environments
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const demoFocusClockRef = useRef<StudyFocusClock | null>(null);
  if (!demoFocusClockRef.current) {
    demoFocusClockRef.current = new StudyFocusClock({
      initialScene: 'flashcards',
      initialTodaySec: 1840,
    });
  }
  const demoFocusClock = demoFocusClockRef.current;

  useEffect(() => {
    const id = window.setInterval(() => {
      demoFocusClock.tick();
    }, 1000);
    return () => window.clearInterval(id);
  }, [demoFocusClock]);

  // Side-by-side page blueprint comparator
  const [leftBlueprintId, setLeftBlueprintId] = useState<string>('collections');
  const [rightBlueprintId, setRightBlueprintId] = useState<string>('graph');

  useEffect(() => {
    const presetMeta = THEME_PRESETS.find((p) => p.id === presetId);
    const mode = dark ? 'dark' : 'light';
    document.documentElement.classList.toggle('dark', dark);
    applyAppearanceToDocument(mode, {
      ...DEFAULT_APPEARANCE_CONFIG,
      contentWidth: demoContentWidth,
      lightThemeId:
        presetMeta?.mode === 'light'
          ? (presetMeta.id as LightThemePresetId)
          : DEFAULT_APPEARANCE_CONFIG.lightThemeId,
      darkThemeId:
        presetMeta?.mode === 'dark'
          ? (presetMeta.id as DarkThemePresetId)
          : DEFAULT_APPEARANCE_CONFIG.darkThemeId,
    });
  }, [dark, presetId, demoContentWidth]);

  const leftSpec = PAGE_BLUEPRINTS.find((p) => p.id === leftBlueprintId) ?? PAGE_BLUEPRINTS[0];
  const rightSpec = PAGE_BLUEPRINTS.find((p) => p.id === rightBlueprintId) ?? PAGE_BLUEPRINTS[1];

  return (
    <div
      data-testid="storybook-root"
      className="min-h-screen bg-background text-foreground flex flex-col"
    >
      {/* Top Studio Controls Bar */}
      <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
              <Layers className="h-4 w-4" strokeWidth={2} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-semibold tracking-tight">
                  ScholarKit Storybook
                </h1>
                <Badge size="compact" variant="primary">
                  v4.8.12 · Native Vite 8
                </Badge>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {isEn
                  ? 'Live Atoms, C1–C13 Organisms, Visual Psychology Showcases, 22 ACV Themes & 9-Page Blueprints'
                  : '原子控件 · C1–C13 复合原语 · 视觉心理展台 · 22 套 ACV 主题 · 9 大页面骨架对齐工作室'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Viewport Width Preview Switch */}
            <SegmentedControl<ViewportPreset>
              size="xs"
              ariaLabel={isEn ? 'Preview viewport width' : '视口宽度预览'}
              value={viewport}
              onChange={setViewport}
              items={[
                { id: 'desktop', icon: <Monitor className="h-3 w-3" />, label: '1440' },
                { id: 'tablet', icon: <Tablet className="h-3 w-3" />, label: '1024' },
                { id: 'mobile', icon: <Smartphone className="h-3 w-3" />, label: '390' },
              ]}
            />

            {/* 22 Theme Presets Live Selector */}
            <UnifiedSelect<ThemePresetId>
              data-testid="storybook-theme-select"
              ariaLabel={isEn ? 'Theme preset' : '切换配色主题'}
              size="xs"
              value={presetId}
              onChange={(nextId) => {
                setPresetId(nextId);
                const found = THEME_PRESETS.find((p) => p.id === nextId);
                if (found) setDark(found.mode === 'dark');
              }}
              minPopoverWidth={180}
              renderTriggerValue={(sel) => (
                <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                  <Palette
                    className="h-3.5 w-3.5 text-muted-foreground shrink-0"
                    strokeWidth={1.75}
                  />
                  <span className="truncate">{sel?.label ?? ''}</span>
                </span>
              )}
              options={THEME_PRESETS.map((preset) => ({
                value: preset.id,
                label: pickText(preset.name),
              }))}
            />

            {/* Dark / Light Toggle */}
            <Button
              size="xs"
              variant="outline"
              data-testid="storybook-dark-toggle"
              onClick={() => setDark((v) => !v)}
              className="h-7"
            >
              {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span>{dark ? (isEn ? 'Light' : '浅色') : isEn ? 'Dark' : '深色'}</span>
            </Button>

            {/* ZH / EN Locale Toggle */}
            <Button
              size="xs"
              variant="ghost"
              data-testid="storybook-locale-toggle"
              onClick={() => saveUiLocale(isEn ? 'zh-CN' : 'en')}
              className="h-7"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{isEn ? 'EN' : '中'}</span>
            </Button>
          </div>
        </div>

        {/* Layer Navigation Tabs */}
        <div className="mx-auto max-w-[1600px] px-4 sm:px-6">
          <UnderlineTabs<StorybookTab>
            value={activeTab}
            onChange={setActiveTab}
            ariaLabel={isEn ? 'Storybook layers' : 'Storybook 展厅层级'}
            items={[
              {
                id: 'atoms',
                label: isEn ? '1. Atoms & Text Decorations' : '1. 原子控件与文本装饰',
                icon: <Sparkles className="h-3.5 w-3.5" />,
                'data-testid': 'sb-tab-atoms',
              },
              {
                id: 'organisms',
                label: isEn ? '2. Organisms & C1–C12 Contracts' : '2. 复合原语与 C1–C12 契约',
                icon: <LayoutTemplate className="h-3.5 w-3.5" />,
                'data-testid': 'sb-tab-organisms',
              },
              {
                id: 'blueprints',
                label: isEn ? '3. Side-by-Side 9-Page Blueprints' : '3. 9 大页面骨架并排对齐',
                icon: <Columns2 className="h-3.5 w-3.5" />,
                'data-testid': 'sb-tab-blueprints',
              },
            ]}
          />
        </div>
      </header>

      {/* Main Preview Canvas (Responsive Viewport Frame) */}
      <main className="flex-1 p-4 sm:p-6">
        <div
          data-testid="storybook-viewport-frame"
          style={{ maxWidth: VIEWPORT_WIDTH_MAP[viewport] }}
          className={cn(
            'mx-auto transition-[max-width] duration-200 space-y-6',
            viewport !== 'desktop' &&
              'rounded-2xl border-2 border-dashed border-primary/35 bg-background p-4 shadow-sm',
          )}
        >
          {activeTab === 'atoms' && (
            <div className="space-y-6">
              {/* Buttons Matrix */}
              <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">
                    {isEn ? 'Button Variants × Sizes (C2: Max 1 Primary per view)' : 'Button 按钮变体 × 尺寸矩阵（C2：每屏限 1 个 Primary）'}
                  </h2>
                  <Badge size="compact" variant="neutral">components/ui/button.tsx</Badge>
                </div>
                <div className="space-y-2.5">
                  {(['default', 'soft', 'outline', 'secondary', 'ghost', 'destructive'] as const).map(
                    (variant) => (
                      <div key={variant} className="flex flex-wrap items-center gap-2">
                        <span className="w-24 font-mono text-[11px] text-muted-foreground">
                          {variant}
                        </span>
                        {(['2xs', 'xs', 'sm', 'default'] as const).map((size) => (
                          <Button key={size} variant={variant} size={size}>
                            {size}
                          </Button>
                        ))}
                        <Button variant={variant} size="icon" aria-label={`${variant} icon`}>
                          <Search className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ),
                  )}
                </div>
              </section>

              {/* Badges & Form Controls & Mastery Strip */}
              <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-border bg-surface p-5 space-y-4">
                  <h2 className="text-sm font-semibold">
                    {isEn ? 'Badges & 1–5 MasteryRatingStrip' : 'Badge 语义徽标与 1–5 分熟练度条'}
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    {(['default', 'primary', 'ok', 'warn', 'core', 'neutral'] as const).map((v) => (
                      <Badge key={v} variant={v}>
                        {v} · 92%
                      </Badge>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(['default', 'primary', 'ok', 'warn', 'core', 'neutral'] as const).map((v) => (
                      <Badge key={v} variant={v} size="compact">
                        compact · {v}
                      </Badge>
                    ))}
                  </div>
                  <div className="border-t border-border/70 pt-3 flex flex-wrap items-center gap-3">
                    <MasteryRatingStrip
                      value={demoMastery}
                      onSelect={(next) =>
                        setDemoMastery((prev) => (prev === next ? 'unassessed' : next))
                      }
                    />
                    <span className="font-mono text-xs text-muted-foreground">
                      current: {demoMastery}
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-surface p-5 space-y-4">
                  <h2 className="text-sm font-semibold">
                    {isEn ? 'Linear Controls & Field Inputs (C9)' : '线性控件、输入框与进度条（C9）'}
                  </h2>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-2 text-xs text-foreground">
                      <LinearSwitch
                        checked={demoSwitch}
                        onCheckedChange={setDemoSwitch}
                        aria-label={isEn ? 'Active Switch' : '线性开关'}
                      />
                      <span>{isEn ? 'Active Switch' : '线性开关'}</span>
                    </label>
                    <input
                      type="text"
                      className="sk-field-input w-56"
                      placeholder=".sk-field-input (40px Tier-1)"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {STUDY_COLORS.map((c) => (
                      <FilterCheckbox
                        key={c}
                        checked={demoCheckedFlags.includes(c)}
                        onChange={(checked) =>
                          setDemoCheckedFlags((prev) =>
                            checked ? [...prev, c] : prev.filter((x) => x !== c),
                          )
                        }
                        icon={<Flag className={cn('h-3 w-3', FLAG_META[c].textClass)} />}
                        label={c}
                        count={3}
                      />
                    ))}
                  </div>
                  <Progress value={72} indicatorClassName="bg-sem-ok" />
                </div>
              </section>

              {/* Text Decorations: Highlights, Wavy Underlines, Paper-Ink Bubble & Auto-Grow Cloze */}
              <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">
                    {isEn
                      ? 'Text Decorations: StudyColor 5-Color Highlights, Pure CSS Paper-Ink Bubble & Auto-Growing Cloze'
                      : '正文装饰：统一五色高亮、纯 CSS 纸墨轮廓批注气泡与自适应伸展挖空'}
                  </h2>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => setDemoClozeMasked((v) => !v)}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    {demoClozeMasked
                      ? isEn
                        ? 'Reveal Cloze'
                        : '点此模拟展开答案'
                      : isEn
                        ? 'Mask Cloze'
                        : '点此模拟遮挡挖空'}
                  </Button>
                </div>
                <div className="sk-prose rounded-lg border border-border/70 bg-background p-4 text-sm leading-relaxed space-y-2">
                  <p>
                    五色高亮规范序（红→黄→绿→蓝→紫）：
                    {STUDY_COLORS.map((c) => (
                      <React.Fragment key={c}>
                        <mark className={`sk-hl sk-hl-${c} px-1 rounded-xs`}>{c}</mark>{' '}
                      </React.Fragment>
                    ))}
                  </p>
                  <p>
                    纯 CSS 纸墨轮廓批注气泡（零 Emoji，支持数字居中与左下尖尾）：
                    <span className="sk-ann-wave sk-ann-wave-blue">
                      Causal Masking 严格位于 Softmax 之前
                    </span>
                    <button
                      type="button"
                      className="sk-ann-badge sk-ann-badge-blue"
                      data-count="5"
                      aria-label="5 annotations"
                    />
                  </p>
                  <p>
                    点击挖空在答案与遮挡间直接切换（超长提示自适应伸展，零截断）：
                    <span
                      className="sk-cloze"
                      data-cloze-mode={demoClozeMasked ? 'masked' : 'revealed'}
                      data-local-masked={demoClozeMasked ? 'true' : undefined}
                      data-hint="严格在 Softmax 之前将未来位置掩码为负无穷"
                      onClick={() => setDemoClozeMasked((v) => !v)}
                      role="button"
                      tabIndex={0}
                    >
                      before softmax
                    </span>
                  </p>
                </div>
              </section>

              {/* C1 4-Level Surface Scale */}
              <section className="rounded-xl border border-border bg-surface p-5 space-y-3">
                <h2 className="text-sm font-semibold">
                  {isEn ? 'C1 4-Level ACV Surface Hierarchy' : 'C1 反 AI 味 4 级表面色阶层次'}
                </h2>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                  <div className="rounded-lg border border-border bg-background p-3">
                    <div className="font-semibold">L0 · canvas</div>
                    <div className="font-mono text-[10.5px] text-muted-foreground">bg-background</div>
                  </div>
                  <div className="rounded-lg border border-border bg-surface p-3">
                    <div className="font-semibold">L1 · panel</div>
                    <div className="font-mono text-[10.5px] text-muted-foreground">bg-surface</div>
                  </div>
                  <div className="rounded-lg border border-border bg-surface-subtle p-3">
                    <div className="font-semibold">L2 · inset</div>
                    <div className="font-mono text-[10.5px] text-muted-foreground">bg-surface-subtle</div>
                  </div>
                  <div className="rounded-lg border border-border-strong bg-surface p-3 shadow-lg">
                    <div className="font-semibold">L3 · elevated</div>
                    <div className="font-mono text-[10.5px] text-muted-foreground">bg-surface shadow-lg</div>
                  </div>
                </div>
              </section>
            </div>
          )}

          {activeTab === 'organisms' && (
            <div className="space-y-6">
              {/* Topbar Golden Order Reference */}
              <section className="rounded-xl border border-border bg-surface p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">
                    {isEn ? 'Topbar Semantic Grammar & SegmentedControl (C10)' : '顶栏黄金语序与 SegmentedControl（C10）'}
                  </h2>
                  <PageInfoButton
                    title={isEn ? 'Topbar Layout Standard' : '顶栏布局红线'}
                    summary={
                      isEn
                        ? 'Center: View sliders -> Cloze fixed toggle -> Filter trigger. Right: Search | Global Prefs | Viewport & AI Tutor.'
                        : '中区：视图滑块组（精读|速记、语言）→ 独立定宽挖空开关 → 筛选触发器；右区：检索 | 全局偏好 | 视口与 AI 助教。'
                    }
                    steps={[
                      '视图模式组一律使用 <SegmentedControl>，定宽挖空开关绝不点击变形',
                      '右侧三区固定顺序：检索 | 语言/主题/外观/快捷键 | 置顶/专注/抽屉/AI 助教',
                    ]}
                    data-testid="sb-topbar-info"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <SegmentedControl<'detailed' | 'cram'>
                      size="xs"
                      ariaLabel="Reading mode"
                      value={demoSeg}
                      onChange={setDemoSeg}
                      items={[
                        { id: 'detailed', label: isEn ? 'Detailed' : '精读' },
                        { id: 'cram', label: isEn ? 'Cram' : '速记' },
                      ]}
                    />
                    <SegmentedControl<'en' | 'en_zh' | 'split' | 'zh'>
                      size="xs"
                      ariaLabel="Language mode"
                      value={demoLangSeg}
                      onChange={setDemoLangSeg}
                      items={[
                        { id: 'en', label: '纯英' },
                        { id: 'en_zh', label: '英+中' },
                        { id: 'split', label: '双栏' },
                        { id: 'zh', label: '中文' },
                      ]}
                    />
                    <span className="h-4 w-px bg-border" />
                    <Button size="xs" variant="outline" className="h-7">
                      <Eye className="h-3.5 w-3.5" />
                      {isEn ? 'Cloze' : '全页挖空'}
                    </Button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button size="xs" variant="outline" className="h-7">
                      <Search className="h-3.5 w-3.5" />
                      {isEn ? 'Search' : '检索'}
                    </Button>
                    <span className="h-4 w-px bg-border" />
                    <Button size="xs" variant="soft" className="h-7">
                      <Sparkles className="h-3.5 w-3.5" />
                      {isEn ? 'AI Tutor' : 'AI 助教'}
                    </Button>
                  </div>
                </div>
              </section>

              {/* UnderlineTabs & WorkflowStepper */}
              <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-border bg-surface p-5 space-y-3">
                  <h2 className="text-sm font-semibold">
                    &lt;UnderlineTabs&gt; (C10 Tab Standard)
                  </h2>
                  <UnderlineTabs<'one' | 'two' | 'three'>
                    value={demoSubTab}
                    onChange={setDemoSubTab}
                    ariaLabel="Demo underline tabs"
                    items={[
                      { id: 'one', label: isEn ? 'Strategy & Spacing Engine' : '复习策略与间隔引擎', icon: <BookOpen className="h-3.5 w-3.5" /> },
                      { id: 'two', label: isEn ? 'Auto Tagging' : '条件自动标注', badge: 2 },
                      { id: 'three', label: isEn ? 'Analytics Archive' : '学习分析档案' },
                    ]}
                  />
                  <p className="text-xs text-muted-foreground">
                    Active panel: <code className="font-mono text-primary">{demoSubTab}</code>
                  </p>
                </div>

                <div className="rounded-xl border border-border bg-surface p-5 space-y-3">
                  <h2 className="text-sm font-semibold">
                    &lt;WorkflowStepper&gt; (C10 Wizard Standard)
                  </h2>
                  <WorkflowStepper<'provider' | 'key' | 'model' | 'verify'>
                    activeId={demoStep}
                    onSelect={setDemoStep}
                    ariaLabel="Demo wizard steps"
                    steps={[
                      { id: 'provider', stepNum: 1, label: '服务商', completed: true },
                      { id: 'key', stepNum: 2, label: '密钥保险库' },
                      { id: 'model', stepNum: 3, label: '模型选择' },
                      { id: 'verify', stepNum: 4, label: '连通验证' },
                    ]}
                  />
                </div>
              </section>

              {/* C10 Carrier B InlineCollapsibleFilterBar */}
              <section className="rounded-xl border border-border bg-surface p-5 space-y-3">
                <h2 className="text-sm font-semibold">
                  C10 Carrier B · &lt;InlineCollapsibleFilterBar&gt; (Flashcards / Collections / Errors / Graph)
                </h2>
                <InlineCollapsibleFilterBar
                  open={demoInlineOpen}
                  onOpenChange={setDemoInlineOpen}
                  hiddenActiveCount={demoCheckedFlags.length}
                  totalActiveCount={demoCheckedFlags.length}
                  onReset={() => setDemoCheckedFlags([])}
                  collapsedBar={
                    <span className="text-xs text-muted-foreground">
                      {isEn ? 'Always-visible top search, scope & quick switches' : '常显顶行：唯一搜索框 · 范围下拉 · 快捷微开关'}
                    </span>
                  }
                  summary={isEn ? 'Showing 21 / 26' : '显示 21 / 26'}
                >
                  <FilterSection title={isEn ? 'Flags (Zero Nested Shadow Cards)' : '旗标筛选（发丝线分隔，零套盒）'}>
                    <div className="flex flex-wrap gap-2">
                      {STUDY_COLORS.map((c) => (
                        <FilterCheckbox
                          key={c}
                          checked={demoCheckedFlags.includes(c)}
                          onChange={(checked) =>
                            setDemoCheckedFlags((prev) =>
                              checked ? [...prev, c] : prev.filter((x) => x !== c),
                            )
                          }
                          icon={<Flag className={cn('h-3 w-3', FLAG_META[c].textClass)} />}
                          label={c}
                        />
                      ))}
                    </div>
                  </FilterSection>
                </InlineCollapsibleFilterBar>
              </section>

              {/* Security, Reasoning Slider, Advanced Disclosure, Pagination & Graph Bar */}
              <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-border bg-surface p-5 space-y-4">
                  <h2 className="text-sm font-semibold">
                    C7 &lt;WriteOnlySecretInput&gt; + &lt;EffortVisualSlider&gt;
                  </h2>
                  <WriteOnlySecretInput
                    summary={{
                      status: 'persisted_locked',
                      maskedPreview: 'sk-••••••••demo',
                      tailHint: 'demo',
                      length: 32,
                    }}
                    intent={demoSecretIntent}
                    onIntentChange={setDemoSecretIntent}
                    placeholder="sk-demo-never-persisted..."
                    testId="sb-secret-demo"
                  />
                  <EffortVisualSlider
                    value={demoEffort}
                    onChange={setDemoEffort}
                    modelLabel="gemini-2.5-pro (Demo)"
                  />
                </div>

                <div className="rounded-xl border border-border bg-surface p-5 space-y-4">
                  <h2 className="text-sm font-semibold">
                    C5 &lt;ListPaginationBar&gt; + C6 &lt;CollapsibleAdvancedSection&gt;
                  </h2>
                  <ListPaginationBar
                    totalItems={48}
                    page={demoPage}
                    totalPages={demoPageSize === 'all' ? 1 : Math.ceil(48 / demoPageSize)}
                    pageSize={demoPageSize}
                    startIndex={demoPageSize === 'all' ? 0 : (demoPage - 1) * demoPageSize}
                    endIndex={demoPageSize === 'all' ? 48 : Math.min(48, demoPage * demoPageSize)}
                    onPageChange={setDemoPage}
                    onPageSizeChange={(sz) => {
                      setDemoPageSize(sz);
                      setDemoPage(1);
                    }}
                  />
                  <CollapsibleAdvancedSection
                    title={isEn ? 'Advanced Parameters (C6 Progressive Disclosure)' : '进阶参数配置（C6 渐进披露）'}
                    description={isEn ? 'Collapsed by default for students' : '标准模式下默认折叠，零干扰'}
                  >
                    <p className="text-xs text-muted-foreground">
                      <CheckCircle2 className="inline h-3.5 w-3.5 text-sem-ok mr-1" />
                      learningStepsMinutes / customHeaders / timeoutMs
                    </p>
                  </CollapsibleAdvancedSection>
                </div>
              </section>

              {/* v4.8.2 UnifiedSelect + HoverMarqueeText + Dual-Layer Chart Palette & ChartInsightBanner */}
              <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-border bg-surface p-5 space-y-4">
                  <h2 className="text-sm font-semibold">
                    C10 &lt;UnifiedSelect&gt; + &lt;HoverMarqueeText&gt; (v4.8.2 Zero Native &lt;select&gt;)
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {isEn
                      ? 'Replaces OS native <select> across all 17 files; hover overflowing course names for smooth 36px/s horizontal marquee.'
                      : '全面替换全仓 17 个文件 36 处原生下拉；超长课程名称悬停自动 36px/s 平滑横滚，展开展示完整多行名称。'}
                  </p>
                  <div className="max-w-[260px]">
                    <UnifiedSelect<string>
                      data-testid="sb-unified-select-demo"
                      ariaLabel="Demo unified course select"
                      value={demoCourseSelect}
                      onChange={setDemoCourseSelect}
                      hoverMarquee
                      wrapOptionLabels
                      minPopoverWidth={280}
                      options={[
                        {
                          value: 'ai301',
                          label: 'AI301 · Transformer 架构与大模型高效推理系统全解',
                          description: '4 单元 · 26 知识点',
                        },
                        {
                          value: 'comp3021',
                          label: 'COMP3021 · 数据库系统：事务处理与并发控制原理',
                          description: '3 单元 · 19 知识点',
                        },
                        {
                          value: 'adr',
                          label: 'ADR-OPS · 大模型推理架构决策（ADR）与线上复盘库',
                          description: '2 单元 · 12 知识点',
                        },
                      ]}
                    />
                  </div>
                  <div className="rounded-lg border border-border bg-surface-subtle/35 px-3 py-2 max-w-[240px]">
                    <div className="text-[10.5px] text-muted-foreground mb-1">
                      {isEn ? 'Hover to scroll overflowing text:' : '悬停下方窄容器查看恒速滚播：'}
                    </div>
                    <HoverMarqueeText
                      text="AI301 · Transformer 架构、注意力掩码与 KV-Cache 显存优化全景讲义"
                      className="text-xs font-medium text-foreground"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-surface p-5 space-y-3.5">
                  <h2 className="text-sm font-semibold">
                    --sk-chart-* Clear Dual-Layer Palette + &lt;ChartInsightBanner&gt; (v4.8.2)
                  </h2>
                  <div className="grid grid-cols-4 gap-2 text-[11px] font-mono">
                    {[
                      { label: 'OK', fill: 'var(--sk-chart-ok)', ink: 'var(--sk-chart-ok-ink)', soft: 'var(--sk-chart-ok-soft)' },
                      { label: 'WARN', fill: 'var(--sk-chart-warn)', ink: 'var(--sk-chart-warn-ink)', soft: 'var(--sk-chart-warn-soft)' },
                      { label: 'CORE', fill: 'var(--sk-chart-core)', ink: 'var(--sk-chart-core-ink)', soft: 'var(--sk-chart-core-soft)' },
                      { label: 'PRIMARY', fill: 'var(--sk-chart-primary)', ink: 'var(--sk-chart-primary)', soft: 'var(--sk-chart-primary-soft)' },
                    ].map((sw) => (
                      <div
                        key={sw.label}
                        className="rounded-lg border border-border p-2 space-y-1.5"
                        style={{ backgroundColor: sw.soft }}
                      >
                        <div className="h-3 w-full rounded" style={{ backgroundColor: sw.fill }} />
                        <div className="font-semibold" style={{ color: sw.ink }}>
                          {sw.label} 82%
                        </div>
                      </div>
                    ))}
                  </div>
                  <ChartInsightBanner
                    compact
                    insight={{
                      chartId: 'pacing_pulse',
                      tierId: 'time_sink_traps',
                      severity: 'warning',
                      tagZh: '死磕失分',
                      tagEn: 'Time-Sink Traps',
                      headlineZh: '2 道题耗时超标却仍失分，白耗 318s',
                      headlineEn: '2 over-budget questions still missed (318s drained)',
                      diagnosisZh: '重点卡壳发生在 Q5（162s）、Q7（156s），挤占了后段检查时间。',
                      diagnosisEn: 'Stalled longest on Q5 (162s) and Q7 (156s), squeezing late review time.',
                      actionTipZh: '单题超过 1.5 倍建议时间仍无思路先标旗跳过，保住后段易拿分。',
                      actionTipEn: 'Flag and skip past 1.5× budget to protect solvable late-stage points.',
                      cta: {
                        labelZh: '查看 Q5 原题',
                        labelEn: 'Inspect Q5',
                        kind: 'open_question',
                        payload: 'q5',
                      },
                    }}
                    onAction={() => undefined}
                  />
                </div>
              </section>

              {/* C11 Flashcard 4-Slot Spatial Hierarchy & S vs D Contrast Preview (v4.8.3) */}
              <section className="rounded-xl border border-border bg-surface p-5 space-y-3">
                <div>
                  <h2 className="text-sm font-semibold">
                    {isEn
                      ? 'C11 Flashcard 4-Slot Spatial Semantics & S–D Pre-Attentive Contrast (v4.8.3)'
                      : 'C11 闪卡双正交通道 × 4 固定槽位视觉层级规范（v4.8.3）'}
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {isEn
                      ? 'Left 3px spine encodes S–D importance; Slot 1 Identity, Slot 2 Personal Flag/Star ONLY, Slot 3 Excerpt, Slot 4 Mutually-Exclusive Health (AlertTriangle/CheckCircle2 — never Flame) + Single Play button.'
                      : '左 3px 色脊编码 S–D 重要度；槽位 1 客观身份、槽位 2 纯个人旗标与星标、槽位 3 正文摘录、槽位 4 互斥健康态（禁用反直觉 Flame）+ 单一开刷键。'}
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* S-Tier Fragile + Flagged + Starred */}
                  <div
                    className="rounded-xl border border-l-[3px] border-border border-t-sem-core/25 bg-surface p-3.5 space-y-2"
                    style={{ borderLeftColor: 'var(--sk-chart-core, var(--sem-core))' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-md border border-sem-core bg-sem-core px-1.5 font-mono text-[10px] font-bold text-white">
                          S
                        </span>
                        <span className="inline-flex h-5 items-center gap-1 rounded-md border border-border bg-surface-subtle/60 px-1.5 text-[10.5px] text-muted-foreground">
                          <Layers className="h-3 w-3" strokeWidth={1.75} />
                          {isEn ? 'Cloze' : '挖空'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-sem-warn-soft/65 text-sem-warn">
                          <Star className="h-3 w-3" strokeWidth={1.75} />
                        </span>
                        <span className="inline-flex h-5 items-center rounded-md border border-sem-core/35 bg-sem-core-soft/55 px-1.5 text-sem-core">
                          <Flag className="h-3 w-3" strokeWidth={1.75} />
                        </span>
                      </div>
                    </div>
                    <div className="text-[13px] font-semibold">KV-Cache 精确显存公式与分页块对齐</div>
                    <p className="text-xs text-muted-foreground line-clamp-2">
                      Decode 阶段每 Token 需读写全部历史层 K/V 张量，容量下界为 [ ___ ] 字节…
                    </p>
                    <div className="flex items-center justify-between border-t border-border/60 pt-2 text-[10.5px]">
                      <span className="inline-flex items-center gap-1 rounded-md border border-sem-core/40 bg-sem-core-soft/45 px-1.5 py-0.5 font-medium text-sem-core">
                        <AlertTriangle className="h-3 w-3" strokeWidth={1.75} />
                        {isEn ? 'Fragile ×4' : '易忘 ×4'}
                      </span>
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-border bg-surface text-muted-foreground">
                        <Play className="h-3 w-3" strokeWidth={1.75} />
                      </span>
                    </div>
                  </div>
                  {/* D-Tier Mastered (Calmly Receded) */}
                  <div className="rounded-xl border border-border/75 bg-surface/90 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-md border border-border/75 bg-transparent px-1.5 font-mono text-[10px] font-bold text-muted-foreground/85">
                          D
                        </span>
                        <span className="inline-flex h-5 items-center gap-1 rounded-md border border-border bg-surface-subtle/60 px-1.5 text-[10.5px] text-muted-foreground">
                          <BookOpen className="h-3 w-3" strokeWidth={1.75} />
                          {isEn ? 'Concept' : '概念'}
                        </span>
                      </div>
                      <span className="text-[10px] text-muted-foreground/60">
                        {isEn ? 'Slot 2 empty' : '槽位 2 静默留白'}
                      </span>
                    </div>
                    <div className="text-[13px] font-semibold">发展历史与早期 RNN 编码器背景</div>
                    <p className="text-xs text-muted-foreground line-clamp-2">
                      了解 Seq2Seq 信息瓶颈如何催生 Bahdanau 注意力机制即可，非核心计算考点。
                    </p>
                    <div className="flex items-center justify-between border-t border-border/60 pt-2 text-[10.5px]">
                      <span className="inline-flex items-center gap-1 rounded-md border border-sem-ok/35 bg-sem-ok-soft/40 px-1.5 py-0.5 font-medium text-sem-ok">
                        <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                        {isEn ? 'Mastered' : '已掌握'}
                      </span>
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-border bg-surface text-muted-foreground">
                        <Play className="h-3 w-3" strokeWidth={1.75} />
                      </span>
                    </div>
                  </div>
                </div>

                {/* v4.8.4 Same-Row Uniformity (UnifiedSelect leadingIcon + sm buttons) & RadialMasteryRing */}
                <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3 border-t border-border/70 pt-4">
                  <div className="rounded-xl border border-border bg-surface-subtle/35 p-3.5 space-y-2.5">
                    <div className="text-xs font-semibold">
                      {isEn
                        ? 'C11 Same-Row Height & Embedded Leading Icon (v4.8.4)'
                        : 'C11 同行等高与图标内嵌对齐规范（v4.8.4）'}
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {isEn
                        ? 'Sort icon is embedded inside UnifiedSelect (size="sm", h-8) to match adjacent Button size="sm" controls pixel-for-pixel.'
                        : '排序图标通过 leadingIcon 内嵌进 UnifiedSelect（size="sm" / h-8），与同排按钮实现像素级等高齐平。'}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <UnifiedSelect<string>
                        size="sm"
                        ariaLabel={isEn ? 'Demo sort order' : '示例排序'}
                        leadingIcon={<ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.75} />}
                        value={demoRowSort}
                        onChange={setDemoRowSort}
                        options={[
                          { value: 'recommended', label: isEn ? 'Queue Priority' : '推荐复习顺序' },
                          { value: 'weakest', label: isEn ? 'Weakest First' : '最薄弱优先' },
                        ]}
                      />
                      <Button type="button" size="sm" variant="outline">
                        {isEn ? 'Pre-Exam Skim' : '考前速览'}
                      </Button>
                      <Button type="button" size="sm" variant="default">
                        <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
                        {isEn ? 'Start Focus' : '开始精刷'}
                      </Button>
                    </div>
                  </div>

                  <div className="rounded-xl border border-border bg-surface-subtle/35 p-3.5 flex items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="text-xs font-semibold">
                        {isEn
                          ? 'Concentric 5-Sector RadialMasteryRing (v4.8.4)'
                          : '同心 5 等分熟练度圆环 RadialMasteryRing（v4.8.4）'}
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {isEn
                          ? 'Click or press-drag outward to choose 1–5 mastery; displays live score & ring color directly on the circular rail trigger.'
                          : '点击或按住滑向 5 等分扇区直接选定 1–5 熟练度，已标定时圆钮直接呈现分值与语义环色。'}
                      </p>
                    </div>
                    <RadialMasteryRing
                      value={demoRadialMastery}
                      onSelect={setDemoRadialMastery}
                      isEn={isEn}
                      testId="storybook-radial-mastery"
                    />
                  </div>
                </div>
              </section>

              {/* C8 GraphLockedNodeBar Preview */}
              <section className="rounded-xl border border-border bg-surface p-5 space-y-3">
                <h2 className="text-sm font-semibold">
                  C8 &lt;GraphLockedNodeBar&gt; (Shared DAG & Semantic Bubble Bottom Inspector)
                </h2>
                <div className="relative h-28 rounded-xl border border-border bg-surface-subtle/50 overflow-hidden">
                  <GraphLockedNodeBar
                    title="KV-Cache 机制与精确显存公式"
                    badgeText="S · 92"
                    badgeVariant="core"
                    metaText="上游先修 2 · 下游延伸 4"
                    isolateActive={demoIsolate}
                    onToggleIsolate={() => setDemoIsolate((v) => !v)}
                    onOpenCard={() => undefined}
                    onJumpModule={() => undefined}
                    onAskAi={() => undefined}
                    onClear={() => setDemoIsolate(false)}
                  />
                </div>
              </section>

              {/* v4.8.6 Showcase: Physical Spring SegmentedControl, C12 De-Carding, InteractiveChartLegend, StudyFocusTimerBadge & SupportiveExitDialog */}
              <section
                data-testid="storybook-v486-showcase"
                className="rounded-xl border border-border bg-surface p-5 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/75 pb-3">
                  <div>
                    <h2 className="text-sm font-semibold">
                      {isEn
                        ? 'v4.8.6 Holistics: Physical Spring Thumb, C12 Flat Surface, Interactive Legends, Focus Timer & Warm Exit Care'
                        : 'v4.8.6 全站升级展台：物理弹簧滑块、C12 去卡片表面、交互式多选图例、抗挂机专注计时与温暖退出弹窗'}
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {isEn
                        ? 'All new primitives enforce zero card soup, embedded leadingIcon alignment, bidirectional micro-scale, and zero-re-render timing.'
                        : '全部新原语严格遵循 C12 画布发丝线层次、统一图标内嵌、双向悬停微放缩与局部订阅零重渲染计时。'}
                    </p>
                  </div>
                  <Badge size="compact" variant="primary">v4.8.6 · C12</Badge>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {/* 1. Physical Spring SegmentedControl + Embedded Calendar UnifiedSelect + C12 Flat vs Card Toggle */}
                  <div className="space-y-3 border-l-2 border-primary/50 pl-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {isEn ? 'Physical Spring SegmentedControl & C12 Surface' : '物理弹簧 <SegmentedControl> 与 C12 去卡片表面对照'}
                      </span>
                      <SegmentedControl<'rule' | 'ai'>
                        size="sm"
                        ariaLabel={isEn ? 'Demo study plan switcher' : '示例学习计划模式切换'}
                        value={demoPlanMode}
                        onChange={setDemoPlanMode}
                        items={[
                          { id: 'rule', label: isEn ? 'Smart Rule Plan' : '智能规则计划' },
                          { id: 'ai', label: isEn ? 'AI Custom Plan' : 'AI 定制计划' },
                        ]}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <SegmentedControl<'flat' | 'card'>
                        size="xs"
                        ariaLabel={isEn ? 'Filter bar surface mode' : '筛选栏表面模式'}
                        value={demoSurfaceMode}
                        onChange={setDemoSurfaceMode}
                        items={[
                          { id: 'flat', label: 'surface="flat" (C12)' },
                          { id: 'card', label: 'surface="card"' },
                        ]}
                      />
                      <UnifiedSelect<string>
                        size="xs"
                        ariaLabel={isEn ? 'Demo date range' : '示例日期筛选'}
                        leadingIcon={<Calendar className="h-3.5 w-3.5" strokeWidth={1.75} />}
                        value={demoDateFilter}
                        onChange={setDemoDateFilter}
                        options={[
                          { value: 'all', label: isEn ? 'All time' : '全部时间' },
                          { value: '7d', label: isEn ? 'Last 7 days' : '近 7 天' },
                          { value: '30d', label: isEn ? 'Last 30 days' : '近 30 天' },
                        ]}
                      />
                    </div>
                    <InlineCollapsibleFilterBar
                      open={false}
                      onOpenChange={() => undefined}
                      surface={demoSurfaceMode}
                      collapsedBar={
                        <span className="text-[11px] text-muted-foreground">
                          {demoSurfaceMode === 'flat'
                            ? isEn
                              ? 'Canvas-first full-bleed hairline band (zero box stacking)'
                              : 'C12 画布直落通栏发丝线带（零白卡套盒）'
                            : isEn
                              ? 'Standalone bordered card surface'
                              : '传统独立圆角卡片容器'}
                        </span>
                      }
                    >
                      <span className="text-xs text-muted-foreground">—</span>
                    </InlineCollapsibleFilterBar>
                  </div>

                  {/* 2. InteractiveChartLegendItem Multi-Select & Bidirectional Hover Micro-Scale */}
                  <div className="space-y-3 border-l-2 border-sem-ok/60 pl-3.5">
                    <div className="text-xs font-semibold text-foreground">
                      {isEn
                        ? '<InteractiveChartLegendItem> Multi-Select + Hover Micro-Scale'
                        : '<InteractiveChartLegendItem> 多选过滤 + 双向悬停微放缩'}
                    </div>
                    <InteractiveChartLegendGroup ariaLabel="Storybook demo chart legend">
                      {(
                        [
                          { key: 'correct' as const, label: isEn ? 'Correct' : '正确', count: 21, color: 'var(--sk-chart-ok, var(--sem-ok))' },
                          { key: 'missed' as const, label: isEn ? 'Missed' : '失分', count: 7, color: 'var(--sk-chart-warn, var(--sem-warn))' },
                          { key: 'time_sink' as const, label: isEn ? 'Time sink' : '超时卡壳', count: 4, color: 'var(--sk-chart-core, var(--sem-core))' },
                        ] as const
                      ).map((item) => {
                        const active = demoLegendSeries.includes(item.key);
                        return (
                          <InteractiveChartLegendItem
                            key={item.key}
                            mode="series"
                            active={active}
                            dimmed={demoLegendSeries.length > 0 && !active}
                            hovered={demoLegendHovered === item.key}
                            indicator="square"
                            color={item.color}
                            label={item.label}
                            count={item.count}
                            onToggle={() =>
                              setDemoLegendSeries((prev) => toggleMultiSelectKey(prev, item.key))
                            }
                            onHoverChange={(h) => setDemoLegendHovered(h ? item.key : null)}
                            testId={`sb-legend-${item.key}`}
                          />
                        );
                      })}
                      <InteractiveChartLegendItem
                        mode="reference"
                        active={demoLegendBudget}
                        indicator="dashed-line"
                        color="var(--sk-chart-warn, var(--sem-warn))"
                        label={isEn ? 'Budget line' : '预算线'}
                        onToggle={() => setDemoLegendBudget((v) => !v)}
                        testId="sb-legend-budget"
                      />
                    </InteractiveChartLegendGroup>
                    <div className="flex items-end gap-2 h-14 border-b border-border/75 pb-1.5 px-1">
                      {(
                        [
                          { key: 'correct' as const, h: 32, color: 'var(--sk-chart-ok, var(--sem-ok))' },
                          { key: 'missed' as const, h: 42, color: 'var(--sk-chart-warn, var(--sem-warn))' },
                          { key: 'time_sink' as const, h: 50, color: 'var(--sk-chart-core, var(--sem-core))' },
                          { key: 'correct' as const, h: 28, color: 'var(--sk-chart-ok, var(--sem-ok))' },
                          { key: 'missed' as const, h: 38, color: 'var(--sk-chart-warn, var(--sem-warn))' },
                        ] as const
                      ).map((bar, idx) => {
                        const matched =
                          demoLegendSeries.length === 0 || demoLegendSeries.includes(bar.key);
                        const emph = demoLegendHovered === bar.key && matched;
                        return (
                          <div
                            key={idx}
                            onMouseEnter={() => setDemoLegendHovered(bar.key)}
                            onMouseLeave={() => setDemoLegendHovered(null)}
                            className="w-7 rounded-t transition-[transform,opacity] duration-150 ease-out origin-bottom cursor-pointer motion-reduce:transform-none"
                            style={{
                              height: `${bar.h}px`,
                              backgroundColor: bar.color,
                              opacity: !matched ? 0.2 : emph ? 1 : 0.78,
                              transform: emph ? 'scale(1.05)' : 'scale(1)',
                            }}
                          />
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* 3. Anti-AFK StudyFocusTimerBadge & Warm SupportiveExitDialog */}
                <div className="grid grid-cols-1 gap-4 border-t border-border/70 pt-4 lg:grid-cols-2">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-foreground">
                        {isEn ? '<StudyFocusTimerBadge> Live Clock' : '<StudyFocusTimerBadge> 抗挂机实时专注计时微标'}
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {isEn
                          ? 'Subscribed via useSyncExternalStore — 1s ticks never re-render enclosing context.'
                          : '通过 useSyncExternalStore 局部订阅，每秒跳动零全局重渲染，悬停查看今日累计与防挂机提示。'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StudyFocusTimerBadge
                        clock={demoFocusClock}
                        scene="flashcards"
                        data-testid="storybook-focus-timer-badge"
                      />
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => demoFocusClock.recordActivity()}
                      >
                        {isEn ? 'Ping Activity' : '模拟交互续表'}
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-foreground">
                        {isEn ? '<SupportiveExitDialog> Warm Exit Care' : '<SupportiveExitDialog> 温暖鼓励式退出确认弹窗'}
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {isEn
                          ? 'Bypasses silently under 20s & 0 items; celebrates micro-progress with local-save reassurance.'
                          : '<20 秒且 0 进度静默免打扰；有实质投入时展示微成就与本地安全保存定心丸。'}
                      </p>
                    </div>
                    <Button
                      size="xs"
                      variant="outline"
                      data-testid="storybook-open-exit-dialog-btn"
                      onClick={() => setDemoExitDialogOpen(true)}
                    >
                      {isEn ? 'Preview Warm Exit Dialog' : '预览温暖退出确认框'}
                    </Button>
                  </div>
                </div>

                <SupportiveExitDialog
                  open={demoExitDialogOpen}
                  onOpenChange={setDemoExitDialogOpen}
                  context="flashcards"
                  activeSec={860}
                  completedCount={14}
                  remainingCount={3}
                  onContinue={() => setDemoExitDialogOpen(false)}
                  onConfirmExit={() => setDemoExitDialogOpen(false)}
                />
              </section>

              {/* v4.8.7 Showcase: C12 v2 <PageSheet> 4-Tier Widths, Net-Color Countdown + <UnifiedDateTimePicker>, <ChartResetButton>, 4-Dock Split Rail & ACV 5-Color Marks */}
              <section
                data-testid="storybook-v487-showcase"
                className="rounded-xl border border-border bg-surface p-5 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/75 pb-3">
                  <div>
                    <h2 className="text-sm font-semibold">
                      {isEn
                        ? 'v4.8.7 C12 v2 Showcase: PageSheet 4-Tier Width, UnifiedDateTimePicker, ChartResetButton, 4-Dock Rail & ACV 5-Color Engine'
                        : 'v4.8.7 C12 v2 展台：PageSheet 4 档宽度、自定义日期选择器、图表重置钮、4 方位双轨操作栏与 ACV 五色引擎'}
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {isEn
                        ? 'L0 backdrop -> L1 unified white PageSheet (8px intra / 32px inter-group Gestalt 4x rhythm) -> L2 semantic sub-cards; zero native date inputs and dynamic 25-token ACV study marks.'
                        : 'L0 浅灰外底 → L1 统一白底 PageSheet（8px/32px 4× 呼吸律）→ L2 语义细边子卡；零原生日期框与 25 令牌动态 ACV 五色标注。'}
                    </p>
                  </div>
                  <Badge size="compact" variant="primary">v4.8.7 · C12 v2</Badge>
                </div>

                {/* 1. <PageSheet> + <PageSection> 4-Tier Width Live Demo */}
                <div className="rounded-xl border border-border/70 bg-background p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      {isEn ? '<PageSheet> + <PageSection> 4-Tier Global Content Width' : '<PageSheet> + <PageSection> 全局 4 档显示宽度实时联动'}
                    </span>
                    <SegmentedControl<ContentWidthId>
                      size="xs"
                      ariaLabel={isEn ? 'Page display width tier' : '页面显示宽度档位'}
                      value={demoContentWidth}
                      onChange={setDemoContentWidth}
                      items={CONTENT_WIDTH_PRESETS.map((p) => ({
                        id: p.id,
                        label: isEn ? p.label.en : p.label.zh,
                      }))}
                    />
                  </div>
                  <PageSheet maxWidthVariant="page" padding="compact" data-testid="storybook-page-sheet-demo">
                    <PageSection
                      header={
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-foreground">
                            {isEn ? 'Unified L1 White Page Sheet' : '统一 L1 白底页面承载板'}
                          </span>
                          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                            {CONTENT_WIDTH_PRESETS.find((p) => p.id === demoContentWidth)?.pageMaxWidth}
                          </span>
                        </div>
                      }
                    >
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-muted-foreground">
                        {['KPI 1 · 86%', 'KPI 2 · 24/28', 'KPI 3 · 12d', 'KPI 4 · 4.3/5'].map((label) => (
                          <div key={label} className="rounded-xl border border-border/75 bg-surface px-3 py-2 font-mono tabular-nums text-foreground">
                            {label}
                          </div>
                        ))}
                      </div>
                    </PageSection>
                  </PageSheet>
                </div>

                {/* 2. Net-Color Countdown + UnifiedDateTimePicker (datetime & date) + ChartResetButton */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="rounded-xl border border-border/75 bg-surface p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {isEn ? 'Net-Color Countdown & <UnifiedDateTimePicker>' : '净色倒计时与 <UnifiedDateTimePicker>（零双图标）'}
                      </span>
                      <Badge size="compact" variant="warn">14d 06h</Badge>
                    </div>
                    <div className="flex items-baseline gap-2 tabular-nums">
                      <span className="text-3xl font-bold text-primary leading-none">14</span>
                      <span className="text-xs text-muted-foreground">{isEn ? 'd' : '天'}</span>
                      <span className="text-3xl font-bold text-foreground leading-none">06</span>
                      <span className="text-xs text-muted-foreground">{isEn ? 'h' : '时'}</span>
                    </div>
                    <div className="space-y-2">
                      <UnifiedDateTimePicker
                        mode="datetime"
                        value={demoExamDateTime}
                        onChange={setDemoExamDateTime}
                        presets={buildDefaultExamDateTimePresets(isEn)}
                        ariaLabel={isEn ? 'Demo exam datetime picker' : '示例开考时间选择器'}
                        data-testid="storybook-datetime-picker"
                        className="w-full"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Button size="sm" variant="default" className="h-9 px-4 text-xs font-semibold">
                          <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
                          {isEn ? 'Pre-Exam Sprint (30)' : '进入考前冲刺 (30)'}
                        </Button>
                        <UnifiedDateTimePicker
                          mode="date"
                          size="sm"
                          value={demoFilterDate}
                          onChange={setDemoFilterDate}
                          ariaLabel={isEn ? 'Demo filter date picker' : '示例日期筛选选择器'}
                          data-testid="storybook-date-picker"
                          className="w-[156px]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* 3. <ChartResetButton> & 4-Dock × Single/Split Rail Preview */}
                  <div className="rounded-xl border border-border/75 bg-surface p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          {isEn ? '<ChartResetButton> Calm vs Active' : '<ChartResetButton> 静默 / 激活态'}
                        </span>
                        <ChartResetButton
                          testId="storybook-chart-reset-btn"
                          active={demoChartResetDirty}
                          onReset={() => setDemoChartResetDirty(false)}
                        />
                      </div>
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => setDemoChartResetDirty((v) => !v)}
                      >
                        {demoChartResetDirty
                          ? isEn
                            ? 'Mark Clean'
                            : '切回静默态'
                          : isEn
                            ? 'Simulate Filter Active'
                            : '模拟筛选激活'}
                      </Button>
                    </div>

                    <div className="border-t border-border/70 pt-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          {isEn ? '4-Dock × Single/Split Flashcard Rail' : '闪卡 4 方位 × 单/双轨操作栏'}
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <SegmentedControl<FlashcardRailDockPosition>
                            size="xs"
                            ariaLabel="Demo rail dock position"
                            value={demoRailDock}
                            onChange={setDemoRailDock}
                            items={[
                              { id: 'left', icon: <PanelLeft className="h-3 w-3" />, label: isEn ? 'L' : '左' },
                              { id: 'right', icon: <PanelRight className="h-3 w-3" />, label: isEn ? 'R' : '右' },
                              { id: 'top', icon: <PanelTop className="h-3 w-3" />, label: isEn ? 'T' : '上' },
                              { id: 'bottom', icon: <PanelBottom className="h-3 w-3" />, label: isEn ? 'B' : '下' },
                            ]}
                          />
                          <SegmentedControl<FlashcardRailExpandMode>
                            size="xs"
                            ariaLabel="Demo rail expand mode"
                            value={demoRailExpand}
                            onChange={setDemoRailExpand}
                            items={[
                              { id: 'single', label: isEn ? 'Single' : '单轨' },
                              { id: 'split', label: isEn ? 'Split' : '双轨' },
                            ]}
                          />
                        </div>
                      </div>
                      <div
                        className={cn(
                          'flex items-center justify-center gap-2.5 rounded-lg border border-border/75 bg-surface-subtle/35 p-3',
                          demoRailDock === 'top'
                            ? 'flex-col'
                            : demoRailDock === 'bottom'
                              ? 'flex-col-reverse'
                              : demoRailDock === 'left'
                                ? 'flex-row-reverse'
                                : 'flex-row',
                        )}
                      >
                        <div className={cn('flex gap-1', demoRailDock === 'top' || demoRailDock === 'bottom' ? 'flex-row' : 'flex-col')}>
                          <div className={cn('flex gap-1', demoRailDock === 'top' || demoRailDock === 'bottom' ? 'flex-row' : 'flex-col')}>
                            {[Flag, Star, Eye].map((Icon, i) => (
                              <span key={i} className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-border bg-surface text-foreground">
                                <Icon className="h-3 w-3" strokeWidth={1.75} />
                              </span>
                            ))}
                          </div>
                          {demoRailExpand === 'split' && (
                            <div className={cn('flex gap-1', demoRailDock === 'top' || demoRailDock === 'bottom' ? 'flex-row border-l border-border/75 pl-1' : 'flex-col border-t border-border/75 pt-1')}>
                              {[BookOpen, Sparkles, RotateCcw].map((Icon, i) => (
                                <span key={i} className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-border bg-surface text-primary">
                                  <Icon className="h-3 w-3" strokeWidth={1.75} />
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-[140px] max-w-[240px] rounded-lg border border-border bg-surface px-3 py-2 text-[11px] text-muted-foreground">
                          <div className="font-semibold text-foreground">
                            {isEn ? 'Short Flashcard Stage' : '短题闪卡主体'}
                          </div>
                          <div className="mt-0.5 text-[10px]">
                            {demoRailDock} · {demoRailExpand}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 4. ACV Adaptive 5-Color Study Marks Live Strip (reacts to all 22 presets above!) */}
                <div className="rounded-xl border border-border/75 bg-surface p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      {isEn
                        ? 'ACV Adaptive 5-Color Study Marks (25 Dynamic CSS Vars — Switch Top 22 Themes to Inspect)'
                        : 'ACV 主题自适应五色标注实时条（25 个动态 CSS 令牌，切换顶部 22 套主题实时检视对比度）'}
                    </span>
                    <span className="font-mono text-[10.5px] text-muted-foreground">
                      WCAG AA · Same-Gamut Clamped
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                    {STUDY_COLORS.map((color) => (
                      <div
                        key={color}
                        className="rounded-lg border border-border/70 bg-surface px-2.5 py-2 space-y-1.5 text-[11px]"
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className="inline-flex h-5 items-center gap-1 rounded-md border px-1.5 font-medium"
                            style={{
                              color: `var(--flag-${color})`,
                              backgroundColor: `var(--flag-${color}-soft)`,
                              borderColor: `color-mix(in srgb, var(--flag-${color}) 32%, transparent)`,
                            }}
                          >
                            <Flag className="h-3 w-3" strokeWidth={1.75} />
                            <span className="capitalize">{color}</span>
                          </span>
                        </div>
                        <div className="leading-snug text-foreground">
                          <mark
                            className="rounded px-1 py-0.5 text-foreground"
                            style={{ backgroundColor: `var(--hl-${color})` }}
                          >
                            {isEn ? 'Highlight' : '高亮正文'}
                          </mark>
                        </div>
                        <div
                          className="font-medium underline decoration-wavy underline-offset-4"
                          style={{
                            color: `var(--sk-fg-${color})`,
                            textDecorationColor: `var(--sk-ann-${color})`,
                          }}
                        >
                          {isEn ? 'Wavy + Ink' : '波浪画线与色字'}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </section>

              {/* v4.8.8 Showcase: Visual Psychology, Scale Break Countdown, Weighted Masonry, 7-Style Sticky Rail, 4-Tier Modals (C13) & Peak-End Swiss KPIs */}
              <section
                data-testid="storybook-v488-showcase"
                className="rounded-xl border border-border bg-surface p-5 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/75 pb-3">
                  <div>
                    <h2 className="text-sm font-semibold">
                      {isEn
                        ? 'v4.8.8 Visual Psychology & C13 Showcase: Scale Break, Weighted Masonry, 7-Style Sticky Rail, 4-Tier Modals & Peak-End KPIs'
                        : 'v4.8.8 视觉心理学与 C13 展台：破形倒计时、权重瀑布流、7 形态粘滞轨、4 档模态窗与峰终瑞士 KPI'}
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {isEn
                        ? 'Implied Boundary Law (borderless collapsed flat bar), Typographic Scale Break, Von Restorff weighted masonry, Fitts sticky rail, C13 optical centering & Swiss pure-digit KPIs.'
                        : '隐式边界律（无双线折叠筛选栏）、破形倒计时、冯·雷斯托夫权重瀑布流、菲茨粘滞 7 形态轨、C13 光学居中 4 档模态窗与瑞士纯数值 KPI。'}
                    </p>
                  </div>
                  <Badge size="compact" variant="primary">v4.8.8 · C13 · V1–V14</Badge>
                </div>

                {/* Row 1: Scale Break Countdown + Weighted Masonry */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {/* 1. Typographic Scale Break Countdown */}
                  <div className="rounded-xl border border-border/75 bg-surface p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {isEn ? '1. Typographic Scale Break Countdown' : '1. 破形（Scale Break）考前倒计时'}
                      </span>
                      <SegmentedControl<'calm' | 'alert' | 'urgent'>
                        size="xs"
                        ariaLabel={isEn ? 'Urgency framing tier' : '紧迫度档位'}
                        value={demoUrgencyTier}
                        onChange={setDemoUrgencyTier}
                        items={[
                          { id: 'calm', label: isEn ? 'Calm' : '稳态' },
                          { id: 'alert', label: isEn ? 'Alert' : '冲刺' },
                          { id: 'urgent', label: isEn ? 'Urgent' : '临考' },
                        ]}
                      />
                    </div>
                    <div className="space-y-1 bg-transparent">
                      <div className="font-mono text-[11px] font-medium tabular-nums text-muted-foreground">
                        {isEn ? 'Target 2027-01-20 09:00' : '截止 2027-01-20 09:00'}
                      </div>
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                        {demoUrgencyTier === 'urgent' ? (
                          <span className="inline-flex h-2 w-2 rounded-full bg-sem-core animate-pulse motion-reduce:animate-none" />
                        ) : demoUrgencyTier === 'alert' ? (
                          <Zap className="h-3.5 w-3.5 text-sem-warn" strokeWidth={1.75} />
                        ) : (
                          <Clock className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                        )}
                        <span>
                          {demoUrgencyTier === 'urgent'
                            ? isEn
                              ? 'Final 72h Countdown'
                              : '临考 72 小时倒计时'
                            : demoUrgencyTier === 'alert'
                              ? isEn
                                ? 'Pre-Exam Push Window'
                                : '考前加速冲刺窗'
                              : isEn
                                ? 'Steady Build Window'
                                : '稳态推进周期'}
                        </span>
                      </div>
                      <div className="mt-2 flex items-end gap-2.5 pb-0.5 tabular-nums">
                        <div className="inline-flex items-end gap-1">
                          <span
                            className={cn(
                              'text-6xl font-black tracking-tighter leading-[0.82]',
                              demoUrgencyTier === 'urgent'
                                ? 'text-sem-core'
                                : demoUrgencyTier === 'alert'
                                  ? 'text-sem-warn'
                                  : 'text-primary',
                            )}
                          >
                            {demoUrgencyTier === 'urgent' ? '18' : demoUrgencyTier === 'alert' ? '07' : '24'}
                          </span>
                          <span className="self-end pb-1 text-sm font-bold text-muted-foreground">
                            {demoUrgencyTier === 'urgent' ? (isEn ? 'h' : '时') : (isEn ? 'd' : '天')}
                          </span>
                        </div>
                        <div className="inline-flex items-end gap-1">
                          <span className="self-end pb-0.5 text-2xl font-bold tracking-tight leading-none text-foreground/85">
                            {demoUrgencyTier === 'urgent' ? '42' : demoUrgencyTier === 'alert' ? '14' : '06'}
                          </span>
                          <span className="self-end pb-1 text-xs font-medium text-muted-foreground">
                            {demoUrgencyTier === 'urgent' ? (isEn ? 'm' : '分') : (isEn ? 'h' : '时')}
                          </span>
                        </div>
                      </div>
                      <div className="border-t border-border/75 pt-2.5 flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>{isEn ? 'S/A Core Readiness · 68% vs 80% target' : 'S/A 核心就绪度 · 68%（目标 80%）'}</span>
                        <span className="font-mono font-semibold text-foreground tabular-nums">-12%</span>
                      </div>
                    </div>
                  </div>

                  {/* 2. Telemetry-Weighted Masonry Preview */}
                  <div className="rounded-xl border border-border/75 bg-surface p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {isEn ? '2. Weighted Per-Card Masonry' : '2. 遥测权重等宽瀑布流'}
                      </span>
                      <SegmentedControl<'dual' | 'front'>
                        size="xs"
                        ariaLabel={isEn ? 'Masonry face mode' : '瀑布流正反模式'}
                        value={demoMasonryFaceMode}
                        onChange={setDemoMasonryFaceMode}
                        items={[
                          { id: 'dual', label: isEn ? 'Dual-Side' : '正反展开' },
                          { id: 'front', label: isEn ? 'Front-Only' : '仅看正面' },
                        ]}
                      />
                    </div>
                    <div className="grid grid-cols-4 gap-2 items-start">
                      {[
                        {
                          label: 'S · Leech',
                          telemetry: {
                            cardId: 'sb-hero',
                            colIdx: 0,
                            importanceTier: 'S' as const,
                            lapses: 5,
                            masteryLevel: 1,
                            boosted: true,
                          },
                        },
                        {
                          label: 'A · Weak',
                          telemetry: {
                            cardId: 'sb-elev',
                            colIdx: 1,
                            importanceTier: 'A' as const,
                            lapses: 2,
                            masteryLevel: 2,
                            flagged: true,
                          },
                        },
                        {
                          label: 'B · Mid',
                          telemetry: {
                            cardId: 'sb-std',
                            colIdx: 2,
                            importanceTier: 'B' as const,
                            lapses: 0,
                            masteryLevel: 3,
                          },
                        },
                        {
                          label: 'D · Done',
                          telemetry: {
                            cardId: 'sb-cmp',
                            colIdx: 3,
                            importanceTier: 'D' as const,
                            lapses: 0,
                            masteryLevel: 5,
                          },
                        },
                      ].map((sample) => {
                        const profile = computeWeightedMasonryProfile(sample.telemetry);
                        const rem =
                          demoMasonryFaceMode === 'front'
                            ? profile.frontOnlyMinHeightRem
                            : profile.cardMinHeightRem;
                        const previewHeightPx = Math.round(rem * 7.2);
                        return (
                          <div
                            key={sample.label}
                            style={{ minHeight: `${previewHeightPx}px` }}
                            className={cn(
                              'rounded-lg border border-border/80 bg-surface-subtle/35 p-2 flex flex-col justify-between text-[10.5px] transition-[min-height] duration-200',
                              profile.accentRingClass,
                            )}
                          >
                            <div>
                              <div className="font-semibold text-foreground">{sample.label}</div>
                              <div className="font-mono text-[10px] text-muted-foreground capitalize">
                                {profile.weightTier}
                              </div>
                            </div>
                            <div className="font-mono text-[10px] text-muted-foreground tabular-nums">
                              W {profile.weightScore} · {rem}rem
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Row 2: 7-Style Multi-Style Sticky Rail + 4-Tier Modal Widths (C13) */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {/* 3. Multi-Style Sticky Action Rail (4 Vertical + 3 Horizontal, Zero Hairlines) */}
                  <div className="rounded-xl border border-border/75 bg-surface p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {isEn ? '3. Multi-Style Sticky Action Rail (7 Styles)' : '3. 7 形态粘滞操作轨（零纵向发丝线）'}
                      </span>
                      <SegmentedControl<FlashcardRailDockPosition>
                        size="xs"
                        ariaLabel={isEn ? 'v4.8.8 rail dock position' : 'v4.8.8 操作轨方位'}
                        value={demoV488RailDock}
                        onChange={setDemoV488RailDock}
                        items={[
                          { id: 'left', icon: <PanelLeft className="h-3 w-3" />, label: isEn ? 'L' : '左' },
                          { id: 'right', icon: <PanelRight className="h-3 w-3" />, label: isEn ? 'R' : '右' },
                          { id: 'top', icon: <PanelTop className="h-3 w-3" />, label: isEn ? 'T' : '顶' },
                          { id: 'bottom', icon: <PanelBottom className="h-3 w-3" />, label: isEn ? 'B' : '底' },
                        ]}
                      />
                    </div>
                    {demoV488RailDock === 'top' || demoV488RailDock === 'bottom' ? (
                      <SegmentedControl<FlashcardHorizontalRailStyle>
                        size="xs"
                        ariaLabel={isEn ? 'Horizontal rail style' : '横向操作轨样式'}
                        value={demoV488HorizStyle}
                        onChange={setDemoV488HorizStyle}
                        items={[
                          { id: 'rect-ribbon', label: isEn ? 'Rect Ribbon' : '矩形单行' },
                          { id: 'rect-double', label: isEn ? 'Rect Double' : '矩形双行' },
                          { id: 'icon-strip', label: isEn ? 'Icon Strip' : '图标条' },
                        ]}
                      />
                    ) : (
                      <SegmentedControl<FlashcardVerticalRailStyle>
                        size="xs"
                        ariaLabel={isEn ? 'Vertical rail style' : '纵向操作轨样式'}
                        value={demoV488VertStyle}
                        onChange={setDemoV488VertStyle}
                        items={[
                          { id: 'circle-single', label: isEn ? 'Single' : '单列圆' },
                          { id: 'circle-double', label: isEn ? 'Double' : '双列圆' },
                          { id: 'circle-staggered', label: isEn ? 'Stagger' : '蜂窝错位' },
                          { id: 'compact-rect', label: isEn ? 'Rect' : '紧凑矩形' },
                        ]}
                      />
                    )}
                    <div
                      className={cn(
                        'flex items-center justify-center gap-3 rounded-lg border border-border/70 bg-surface-subtle/30 p-3 min-h-[112px]',
                        demoV488RailDock === 'top'
                          ? 'flex-col'
                          : demoV488RailDock === 'bottom'
                            ? 'flex-col-reverse'
                            : demoV488RailDock === 'left'
                              ? 'flex-row-reverse'
                              : 'flex-row',
                      )}
                    >
                      <div className="flex-1 min-w-[140px] rounded-lg border border-border bg-surface px-3 py-2.5 text-[11px]">
                        <div className="font-semibold text-foreground">
                          {isEn ? 'Immersive Hero Card (--sk-flashcard-card-max-width)' : '沉浸闪卡主体（4 档响应宽度）'}
                        </div>
                        <div className="mt-1 text-[10.5px] text-muted-foreground">
                          {demoV488RailDock === 'top'
                            ? isEn
                              ? 'Merged sticky topbar + full-width rectangular ribbon'
                              : '与顶栏融合为粘滞顶带 + 全宽矩形工具条'
                            : demoV488RailDock === 'bottom'
                              ? isEn
                                ? 'Co-docked in sticky bottom rating bar'
                                : '与 4 档评分融合在底部粘滞悬浮坞'
                              : isEn
                                ? `Hairline-free vertical rail · ${demoV488VertStyle}`
                                : `零竖线/横线纵向轨 · ${demoV488VertStyle}`}
                        </div>
                      </div>
                      {demoV488RailDock === 'top' || demoV488RailDock === 'bottom' ? (
                        <div className="flex flex-wrap items-center justify-center gap-1">
                          {[
                            { Icon: Flag, label: isEn ? 'Flag' : '标旗' },
                            { Icon: Star, label: isEn ? 'Star' : '收藏' },
                            { Icon: BookOpen, label: isEn ? 'Note' : '笔记' },
                            { Icon: RotateCcw, label: isEn ? 'Undo' : '撤回' },
                          ].map(({ Icon, label }) => (
                            <span
                              key={label}
                              className={cn(
                                'inline-flex h-7 items-center justify-center gap-1 rounded-lg border border-border bg-surface text-[10.5px] text-foreground',
                                demoV488HorizStyle === 'icon-strip' ? 'w-7 px-0' : 'px-2',
                              )}
                            >
                              <Icon className="h-3 w-3" strokeWidth={1.75} />
                              {demoV488HorizStyle !== 'icon-strip' && <span>{label}</span>}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <div className="flex items-start gap-1">
                          <div className="flex flex-col gap-1">
                            {[Flag, Star, Eye].map((Icon, i) => (
                              <span
                                key={i}
                                className={cn(
                                  'inline-flex items-center justify-center border border-border bg-surface text-foreground',
                                  demoV488VertStyle === 'compact-rect'
                                    ? 'h-6 w-14 gap-1 rounded-md px-1.5 text-[10px]'
                                    : 'h-6 w-6 rounded-full',
                                )}
                              >
                                <Icon className="h-3 w-3" strokeWidth={1.75} />
                                {demoV488VertStyle === 'compact-rect' && (
                                  <span>{['Flag', 'Star', 'View'][i]}</span>
                                )}
                              </span>
                            ))}
                          </div>
                          {(demoV488VertStyle === 'circle-double' ||
                            demoV488VertStyle === 'circle-staggered') && (
                            <div
                              className={cn(
                                'flex flex-col gap-1',
                                demoV488VertStyle === 'circle-staggered' && 'mt-[14px]',
                              )}
                            >
                              {[BookOpen, Sparkles, RotateCcw].map((Icon, i) => (
                                <span
                                  key={i}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-border bg-surface text-primary"
                                >
                                  <Icon className="h-3 w-3" strokeWidth={1.75} />
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 4. Contract C13 4-Tier Modal Widths & Optical Centering */}
                  <div className="rounded-xl border border-border/75 bg-surface p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {isEn ? '4. C13 4-Tier Modal Widths & Optical Centering' : '4. C13 全站 4 档模态窗与光学居中'}
                      </span>
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => setDemoModalPreviewOpen(true)}
                      >
                        <Maximize2 className="h-3 w-3" strokeWidth={1.75} />
                        {isEn ? `Open ${demoModalSize}` : `试开 ${demoModalSize}`}
                      </Button>
                    </div>
                    <SegmentedControl<Exclude<ModalSize, 'fullscreen'>>
                      size="xs"
                      ariaLabel={isEn ? 'Modal size tier' : '模态窗尺寸档位'}
                      value={demoModalSize}
                      onChange={setDemoModalSize}
                      items={[
                        { id: 'narrow', label: 'narrow · 32rem' },
                        { id: 'standard', label: 'standard · 44rem' },
                        { id: 'wide', label: 'wide · 58rem' },
                        { id: 'wider', label: 'wider · 74rem' },
                      ]}
                    />
                    <div className="rounded-lg border border-border/70 bg-background p-2.5 space-y-2">
                      <div className="flex items-stretch gap-2 h-14">
                        <div className="w-14 shrink-0 rounded-md border border-dashed border-border-strong bg-surface-subtle/60 flex items-center justify-center text-[9.5px] font-mono text-muted-foreground">
                          Sidebar
                        </div>
                        <div className="flex-1 rounded-md border border-border/60 bg-surface-subtle/25 flex items-center justify-center px-2">
                          <div
                            className="h-9 rounded-md border border-primary/50 bg-primary-soft/60 flex items-center justify-center font-mono text-[10px] font-semibold text-primary transition-[width] duration-200"
                            style={{
                              width:
                                demoModalSize === 'narrow'
                                  ? '42%'
                                  : demoModalSize === 'standard'
                                    ? '58%'
                                    : demoModalSize === 'wide'
                                      ? '76%'
                                      : '92%',
                            }}
                          >
                            {demoModalSize} · centered in workspace
                          </div>
                        </div>
                      </div>
                      <div className="font-mono text-[10px] text-muted-foreground truncate">
                        {MODAL_SIZE_CLASSES[demoModalSize]}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 5. Peak-End Rule & Swiss Pure-Digit KPI Strip */}
                <div className="rounded-xl border border-border/75 bg-surface overflow-hidden">
                  <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-border/75">
                    <div className="lg:col-span-5 p-4 space-y-1.5">
                      <div className="text-[11px] font-medium text-muted-foreground">
                        {isEn ? '5. Swiss Pure-Digit Anchor · Exam Score Hero' : '5. 瑞士纯数值主锚点 · 破形得分率'}
                      </div>
                      <div className="flex items-baseline gap-2 tabular-nums">
                        <div className="flex items-baseline gap-0.5">
                          <span className="text-4xl font-black tracking-tighter leading-none text-sem-ok">84</span>
                          <span className="text-sm font-bold text-muted-foreground">%</span>
                        </div>
                        <Badge size="compact" variant="ok">+8% vs #1</Badge>
                        <span className="text-[11px] text-muted-foreground">
                          {isEn ? 'Target 80%' : '目标 80% 稳过线'}
                        </span>
                      </div>
                    </div>
                    <div className="lg:col-span-7 p-4 flex flex-col justify-between gap-2.5">
                      <div className="flex items-center gap-2 rounded-lg border border-sem-ok/30 bg-sem-ok-soft/45 px-3 py-1.5 text-xs">
                        <Award className="h-3.5 w-3.5 shrink-0 text-sem-ok" strokeWidth={1.75} />
                        <span className="text-foreground">
                          {isEn
                            ? 'Peak Highlight: Multiple-Choice accuracy hit 92% (+14% vs prior attempt).'
                            : '本卷高光（Peak）：单选题准确率达 92%（较上次 +14%），概念辨析稳固。'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-surface-subtle/40 px-3 py-1.5 text-xs">
                        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                          <Target className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                          {isEn
                            ? 'End Action: 3-min drill on 2 remaining weak concepts closes the 80% loop.'
                            : '收口行动（End）：3 分钟速刷剩余 2 个薄弱概念即可闭合 80% 稳过环。'}
                        </span>
                        <span className="inline-flex items-center gap-1 font-medium text-primary">
                          {isEn ? 'Drill Now' : '立即巩固'}
                          <ArrowRight className="h-3 w-3" strokeWidth={1.75} />
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <Dialog open={demoModalPreviewOpen} onOpenChange={setDemoModalPreviewOpen}>
                  <DialogContent size={demoModalSize} data-testid="storybook-c13-modal-preview">
                    <DialogTitle>
                      {isEn
                        ? `Contract C13 Modal Preview (${demoModalSize})`
                        : `契约 C13 模态窗尺寸实景预览（${demoModalSize}）`}
                    </DialogTitle>
                    <DialogDescription className="mt-1">
                      {isEn
                        ? 'Full-window backdrop with workspace-centered dialog panel bound to --sk-left-sidebar-offset.'
                        : '全屏无接缝暗幕 + 扣除 --sk-left-sidebar-offset 的内容区光学居中容器。'}
                    </DialogDescription>
                    <div className="mt-4 rounded-lg border border-border bg-surface-subtle/40 p-3 font-mono text-xs text-muted-foreground">
                      {MODAL_SIZE_CLASSES[demoModalSize]}
                    </div>
                  </DialogContent>
                </Dialog>
              </section>

              {/* v4.8.9 Showcase: 5-Tier Top-Left Flashcard Tags, Learner-First Masonry, Square/Circle Minimal Icons, Tab-Scoped PageInfoButton & Top-Right Graph HUD */}
              <section
                data-testid="storybook-v489-showcase"
                className="rounded-xl border border-border bg-surface p-5 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold">
                      {isEn
                        ? 'v4.8.9 Visual Hierarchy & Ergonomics Showcase: 5-Tier Tags, Learner-First Weights, Minimal Icon Shapes, Tab-Scoped Info & Fixed Graph HUD'
                        : 'v4.8.9 五阶信息层级与交互展台：闪卡左上 5 阶标签、学习者优先权重、方/圆极简图标、页签感知说明与右上图谱 HUD'}
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {isEn
                        ? 'Live primitives backed by flashcard-tag-semantics.ts, computeWeightedMasonryProfile (v4.8.9), FlashcardRailIconShape, TabScopedInfoGuide & computeGraphHudAvoidance.'
                        : '直连 flashcard-tag-semantics.ts、4 层学习者优先瀑布流、纵横方/圆极简图标、页签感知 PageInfoButton 与固定记忆图谱避让引擎。'}
                    </p>
                  </div>
                  <Badge size="compact" variant="primary">v4.8.9 · V15–V16</Badge>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {/* (a) 5-Tier Top-Left Flashcard Tags + 4-Color Types */}
                  {(() => {
                    const healthSamples = [
                      resolveFlashcardHealthBadgeMeta({ lapses: 4, reps: 9, leechThreshold: 4, masteryLevel: 2, isEn }),
                      resolveFlashcardHealthBadgeMeta({ lapses: 1, reps: 3, masteryLevel: 2, isEn }),
                      resolveFlashcardHealthBadgeMeta({ lapses: 0, reps: 6, masteryLevel: 5, isEn }),
                      resolveFlashcardHealthBadgeMeta({ lapses: 0, reps: 2, masteryLevel: 3, isEn }),
                      resolveFlashcardHealthBadgeMeta({ lapses: 0, reps: 0, masteryLevel: 0, isEn }),
                    ];
                    const typeSamples = [
                      resolveFlashcardTypeBadgeMeta({
                        card: { id: 'sb-c', cardType: 'concept', sourceOrigin: 'system' },
                        isEn,
                      }),
                      resolveFlashcardTypeBadgeMeta({
                        card: { id: 'sb-cl', cardType: 'cloze', sourceOrigin: 'system' },
                        isEn,
                      }),
                      resolveFlashcardTypeBadgeMeta({
                        card: { id: 'sb-q', cardType: 'question', sourceOrigin: 'system' },
                        isEn,
                      }),
                      resolveFlashcardTypeBadgeMeta({
                        card: { id: 'sb-p', cardType: 'cloze', sourceOrigin: 'custom_cloze' },
                        isEn,
                      }),
                    ];
                    const healthIconMap = {
                      'alert-triangle': AlertTriangle,
                      'circle-dot': CircleDot,
                      'check-circle-2': CheckCircle2,
                      'refresh-cw': RefreshCw,
                      'circle-dashed': CircleDashed,
                    } as const;
                    const typeIconMap = {
                      'book-open': BookOpen,
                      layers: Layers,
                      'file-question': FileQuestion,
                      'pen-line': PenLine,
                    } as const;
                    const demoFooter = formatFlashcardFooterTelemetry({
                      reps: 7,
                      lapses: 4,
                      isLeech: true,
                      dueLabel: isEn ? 'Due now' : '今日到期',
                      isEn,
                    });

                    return (
                      <div className="rounded-xl border border-border/75 bg-surface p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-foreground">
                            {isEn
                              ? '(a) 5-Tier Top-Left Health Tags & 4-Color Card Types'
                              : '(a) 左上 5 阶健康态标签与 4 色非灰类型语义'}
                          </span>
                          <span className="font-mono text-[10px] text-muted-foreground">
                            L1 &gt; L2 &gt; L3 &gt; L4
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5" data-testid="storybook-v489-health-badges">
                          {healthSamples.map((meta) => {
                            const Icon = healthIconMap[meta.iconKey];
                            return (
                              <span
                                key={meta.tier}
                                title={meta.title}
                                className={cn(
                                  'inline-flex h-5 items-center gap-1 rounded-md border px-1.5 text-[10.5px] leading-none tabular-nums',
                                  meta.badgeClass,
                                )}
                              >
                                <Icon className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                                <span>{meta.label}</span>
                              </span>
                            );
                          })}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5" data-testid="storybook-v489-type-badges">
                          {typeSamples.map((meta) => {
                            const Icon = typeIconMap[meta.iconKey];
                            return (
                              <span
                                key={meta.typeKey}
                                title={meta.title}
                                className={cn(
                                  'inline-flex h-5 items-center gap-1 rounded-md border px-1.5 text-[10.5px] leading-none',
                                  meta.badgeClass,
                                )}
                              >
                                <Icon className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                                <span>{meta.label}</span>
                              </span>
                            );
                          })}
                        </div>
                        <div className="rounded-lg border border-border/75 bg-background p-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex h-5 w-5 items-center justify-center rounded-md border border-border bg-surface-subtle font-mono text-[10px] font-bold">
                                C
                              </span>
                              <span
                                className={cn(
                                  'inline-flex h-5 items-center gap-1 rounded-md border px-1.5 text-[10.5px] leading-none',
                                  healthSamples[0].badgeClass,
                                )}
                              >
                                <AlertTriangle className="h-3 w-3" strokeWidth={1.75} />
                                <span>{healthSamples[0].label}</span>
                              </span>
                              <span
                                className={cn(
                                  'inline-flex h-5 items-center gap-1 rounded-md border px-1.5 text-[10.5px] leading-none',
                                  typeSamples[1].badgeClass,
                                )}
                              >
                                <Layers className="h-3 w-3" strokeWidth={1.75} />
                                <span>{typeSamples[1].label}</span>
                              </span>
                            </div>
                            <Star className="h-3.5 w-3.5 text-sem-warn" strokeWidth={1.75} />
                          </div>
                          <div className="border-t border-border/60 pt-1.5 flex items-center justify-between text-[10.5px] text-muted-foreground font-mono">
                            <span>{demoFooter}</span>
                            <span className="text-foreground/75">{isEn ? 'Borderless L4' : '无框 L4 遥测'}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* (b) Learner-First Masonry Weight Comparison (C-leech vs S-mastered) */}
                  {(() => {
                    const cLeech = computeWeightedMasonryProfile({
                      cardId: 'sb-v489-c-leech',
                      colIdx: demoV489MasonryCol,
                      importanceTier: 'C',
                      lapses: 4,
                      leechThreshold: 4,
                      masteryLevel: 2,
                      contentLength: 240,
                    });
                    const sMastered = computeWeightedMasonryProfile({
                      cardId: 'sb-v489-s-mastered',
                      colIdx: demoV489MasonryCol,
                      importanceTier: 'S',
                      lapses: 0,
                      leechThreshold: 4,
                      masteryLevel: 5,
                      contentLength: 240,
                    });

                    return (
                      <div className="rounded-xl border border-border/75 bg-surface p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-foreground">
                            {isEn
                              ? '(b) Learner-First Masonry: C-Leech vs S-Mastered'
                              : '(b) 学习者优先瀑布流：C 级易忘 vs S 级已掌握'}
                          </span>
                          <SegmentedControl<string>
                            size="xs"
                            ariaLabel={isEn ? 'Masonry column' : '瀑布流列索引'}
                            value={String(demoV489MasonryCol)}
                            onChange={(v) => setDemoV489MasonryCol(Number(v))}
                            items={['0', '1', '2', '3', '4'].map((c) => ({
                              id: c,
                              label: `C${Number(c) + 1}`,
                            }))}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2.5" data-testid="storybook-v489-weight-compare">
                          {[
                            {
                              title: isEn ? 'C-Tier · Leech(4) · L2' : 'C 级 · 易忘×4 · L2 薄弱',
                              profile: cLeech,
                              highlight: true,
                            },
                            {
                              title: isEn ? 'S-Tier · Mastered(L5) · 0' : 'S 级 · 已掌握 L5 · 0 遗忘',
                              profile: sMastered,
                              highlight: false,
                            },
                          ].map((row) => (
                            <div
                              key={row.title}
                              className={cn(
                                'rounded-lg border border-border bg-background p-2.5 flex flex-col justify-between space-y-1.5',
                                row.profile.accentRingClass,
                              )}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-[11px] font-semibold text-foreground truncate">
                                  {row.title}
                                </span>
                                <Badge
                                  size="compact"
                                  variant={row.highlight ? 'core' : 'neutral'}
                                  className="font-mono"
                                >
                                  {row.profile.weightTier}
                                </Badge>
                              </div>
                              <div className="flex items-baseline gap-1.5 tabular-nums">
                                <span className="text-2xl font-black text-foreground">
                                  {row.profile.weightScore}
                                </span>
                                <span className="text-[10px] font-mono text-muted-foreground">
                                  /100 · {row.profile.weightBreakdown.primaryDriver}
                                </span>
                              </div>
                              <div className="font-mono text-[10px] text-muted-foreground space-y-0.5 tabular-nums">
                                <div>
                                  frag:{row.profile.weightBreakdown.personalFragility} · roi:
                                  {row.profile.weightBreakdown.effectiveImportance} · jit:
                                  {row.profile.weightBreakdown.jitter}
                                </div>
                                <div>
                                  back≤{row.profile.backMaxHeightRem}rem · min≥
                                  {row.profile.frontOnlyMinHeightRem}rem
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* (c) Vertical / Horizontal Square vs. Circle Minimal Icons */}
                  <div className="rounded-xl border border-border/75 bg-surface p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {isEn
                          ? '(c) Minimal Icon-Strip: Square vs. Circle'
                          : '(c) 纵横极简纯图标轨：方形 vs 圆形'}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <SegmentedControl<'vertical' | 'horizontal'>
                          size="xs"
                          ariaLabel={isEn ? 'Rail orientation' : '操作栏方向'}
                          value={demoV489RailAxis}
                          onChange={setDemoV489RailAxis}
                          items={[
                            { id: 'vertical', label: isEn ? 'Vertical' : '纵向' },
                            { id: 'horizontal', label: isEn ? 'Horizontal' : '横向' },
                          ]}
                        />
                        <SegmentedControl<FlashcardRailIconShape>
                          size="xs"
                          ariaLabel={isEn ? 'Minimal icon shape' : '极简图标形状'}
                          value={demoV489IconShape}
                          onChange={setDemoV489IconShape}
                          items={[
                            { id: 'square', label: isEn ? 'Square' : '方形极简' },
                            { id: 'circle', label: isEn ? 'Circle' : '圆形极简' },
                          ]}
                        />
                      </div>
                    </div>
                    <div
                      data-testid="storybook-v489-minimal-rail-preview"
                      data-rail-icon-shape={demoV489IconShape}
                      className={cn(
                        'rounded-lg border border-border/75 bg-background p-3 flex items-center justify-center gap-3',
                        demoV489RailAxis === 'horizontal' ? 'flex-col' : 'flex-row',
                      )}
                    >
                      <div className="flex-1 min-w-[140px] rounded-lg border border-border bg-surface p-3 text-center">
                        <div className="text-[11px] font-semibold text-foreground">
                          {isEn ? 'Flashcard Hero Stage' : '沉浸闪卡主视口'}
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                          icon-strip · {demoV489RailAxis} · {demoV489IconShape}
                        </div>
                      </div>
                      <div
                        className={cn(
                          'flex items-center gap-1.5',
                          demoV489RailAxis === 'vertical' ? 'flex-col' : 'flex-row',
                        )}
                      >
                        {[Flag, Star, BookOpen, Sparkles, RotateCcw].map((Icon, idx) => (
                          <span
                            key={idx}
                            className={cn(
                              'inline-flex items-center justify-center border border-border bg-surface text-foreground shadow-2xs transition-all',
                              demoV489RailAxis === 'vertical' ? 'h-8 w-8' : 'h-7 w-7',
                              demoV489IconShape === 'circle' ? 'rounded-full' : 'rounded-lg',
                            )}
                          >
                            <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* (d) Tab-Scoped PageInfoButton Interactive Live Preview */}
                  <div className="rounded-xl border border-border/75 bg-surface p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-foreground">
                          {isEn
                            ? '(d) Tab-Scoped PageInfoButton Live Preview'
                            : '(d) 页签感知 PageInfoButton 实时联动预览'}
                        </span>
                        <PageInfoButton
                          data-testid="storybook-v489-tab-info-btn"
                          title={isEn ? 'Appearance Settings' : '外观设置'}
                          tabGuides={getAppearanceTabGuides(locale)}
                          activeTabKey={demoV489InfoTab}
                        />
                      </div>
                      <Badge size="compact" variant="neutral" className="font-mono">
                        tab: {demoV489InfoTab}
                      </Badge>
                    </div>
                    <UnderlineTabs<AppearanceGuideTabKey>
                      ariaLabel={isEn ? 'Preview tab guides' : '预览页签说明'}
                      value={demoV489InfoTab}
                      onChange={setDemoV489InfoTab}
                      items={[
                        { id: 'theme', label: isEn ? 'Theme' : '配色主题' },
                        { id: 'annotations', label: isEn ? 'Annotations' : '标注与色标' },
                        { id: 'typography', label: isEn ? 'Typography' : '排版与宽度' },
                        { id: 'language', label: isEn ? 'Language' : '界面语言' },
                      ]}
                    />
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      {getAppearanceTabGuides(locale)[demoV489InfoTab].what}
                    </p>
                  </div>
                </div>

                {/* (e) Top-Right Fixed-Memory Graph HUD Layout & Safe-Pan Geometry */}
                {(() => {
                  const probeCoords =
                    demoV489GraphProbe === 'clear'
                      ? { x: 520, y: 310 }
                      : demoV489GraphProbe === 'bottom-right'
                        ? { x: 1060, y: 580 }
                        : { x: 1020, y: 42 };
                  const avoidance = computeGraphHudAvoidance({
                    nodeScreenX: probeCoords.x,
                    nodeScreenY: probeCoords.y,
                    viewportWidth: 1200,
                    viewportHeight: 720,
                    showMinimap: true,
                  });

                  return (
                    <div className="rounded-xl border border-border/75 bg-surface p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          {isEn
                            ? '(e) Fixed-Memory Top-Right Graph HUD & Safe-Pan Geometry'
                            : '(e) 固定记忆右上角图谱 HUD 布局与安全让位平移'}
                        </span>
                        <SegmentedControl<'clear' | 'bottom-right' | 'top-right'>
                          size="xs"
                          ariaLabel={isEn ? 'Graph node click probe' : '图谱点击节点位置模拟'}
                          value={demoV489GraphProbe}
                          onChange={setDemoV489GraphProbe}
                          items={[
                            { id: 'clear', label: isEn ? 'Center (Clear)' : '中央无遮挡' },
                            { id: 'bottom-right', label: isEn ? 'Bottom-Right' : '右下小地图区' },
                            { id: 'top-right', label: isEn ? 'Top-Right' : '右上工具栏区' },
                          ]}
                        />
                      </div>
                      <div
                        data-testid="storybook-v489-graph-hud-preview"
                        className="relative h-40 rounded-lg border border-border bg-background overflow-hidden"
                      >
                        {/* Permanent Top-Right Zoom / Guide Toolbar */}
                        <div className="absolute top-2.5 right-2.5 flex items-center gap-1 rounded-md border border-border-strong bg-surface/95 px-1.5 py-1 text-[10px] shadow-xs">
                          <Info className="h-3 w-3 text-primary" strokeWidth={1.75} />
                          <Minus className="h-3 w-3 text-muted-foreground" strokeWidth={1.75} />
                          <span className="font-mono font-medium">100%</span>
                          <Plus className="h-3 w-3 text-muted-foreground" strokeWidth={1.75} />
                          <Eye className="h-3 w-3 text-muted-foreground" strokeWidth={1.75} />
                        </div>
                        {/* Center readout */}
                        <div className="absolute top-3 left-3 space-y-1 text-[10.5px]">
                          <div className="font-medium text-foreground">
                            {isEn ? 'Zero HUD overlap · Zoom unchanged' : '三角永久分席 · 永不改缩放'}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground tabular-nums">
                            panDelta: ({avoidance.panDeltaX}px, {avoidance.panDeltaY}px) · zones:{' '}
                            {avoidance.clearedZones.length > 0 ? avoidance.clearedZones.join(', ') : 'none'}
                          </div>
                        </div>
                        {/* Permanent Bottom-Stable Inspector Bar */}
                        <div className="absolute bottom-2.5 left-3 lg:left-1/2 lg:-translate-x-1/2 rounded-md border border-primary/35 bg-surface/95 px-2.5 py-1 text-[10px] font-medium text-foreground shadow-xs">
                          GraphLockedNodeBar · bottom-stable
                        </div>
                        {/* Permanent Flush Bottom-Right Minimap */}
                        <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1 rounded-md border border-border bg-surface/95 px-2 py-1 text-[10px] text-muted-foreground shadow-xs">
                          <MapIcon className="h-3 w-3" strokeWidth={1.75} />
                          <span>Minimap · bottom-3 right-3</span>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </section>

              {/* v4.8.12 Exam Workbench, Doubt Flag, 5-Color Tags & Floating Calculator Showcase */}
              <section
                data-testid="storybook-v4812-showcase"
                className="rounded-xl border border-primary/25 bg-surface-subtle/35 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold">
                      {isEn
                        ? 'v4.8.12 Exam Workbench & 5-Color Question Tag Primitives'
                        : 'v4.8.12 考试工作台、ACV 存疑三角旗、5 色题目标签与悬浮科学计算器展台'}
                    </h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {isEn
                        ? 'Live ACV translucent-red Doubt Flag, Top-10 5-color QuestionTagPicker, 4-stage anti-ghost QuestionTagFilterCombobox, and zero-eval embedded Scientific Calculator.'
                        : '验证 ACV 浅红半透存疑三角旗（浅色 22% / 深色 28% 填充 + 100% 实心描边）、5 色 Top-10 标签选择器、4 阶段容错防幽灵筛选框及零 eval 科学计算器。'}
                    </p>
                  </div>
                  <Badge size="compact" variant="primary">
                    v4.8.12 Exam & Retention
                  </Badge>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {/* (a) DoubtTriangleFlagIcon Story */}
                  <div
                    data-testid="storybook-v4812-doubt-flag"
                    className="rounded-xl border border-border/75 bg-surface p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {isEn
                          ? '(a) DoubtTriangleFlagIcon — ACV Light/Dark Adaptive'
                          : '(a) DoubtTriangleFlagIcon — ACV 浅红半透三角存疑旗'}
                      </span>
                      <Badge size="compact" variant={demoV4812DoubtActive ? 'core' : 'neutral'}>
                        {demoV4812DoubtActive
                          ? isEn
                            ? 'Marked Doubt'
                            : '已标存疑'
                          : isEn
                            ? 'Inactive'
                            : '未标记'}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border/75 bg-background p-3">
                      <button
                        type="button"
                        data-testid="sb-v4812-doubt-toggle"
                        aria-pressed={demoV4812DoubtActive}
                        onClick={() => setDemoV4812DoubtActive((v) => !v)}
                        style={demoV4812DoubtActive ? DOUBT_FLAG_ACTIVE_SURFACE_STYLE : undefined}
                        className={cn(
                          'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors cursor-pointer',
                          !demoV4812DoubtActive &&
                            'border-border bg-surface text-muted-foreground hover:border-border-strong hover:text-foreground',
                        )}
                      >
                        <DoubtTriangleFlagIcon
                          active={demoV4812DoubtActive}
                          className="h-3.5 w-3.5"
                        />
                        <span>
                          {demoV4812DoubtActive
                            ? isEn
                              ? 'Marked Doubt'
                              : '已标存疑'
                            : isEn
                              ? 'Mark Doubt (F)'
                              : '标记存疑 (F)'}
                        </span>
                      </button>

                      {/* Multi-size crisp legibility strip */}
                      <div className="flex items-center gap-2 border-l border-border/75 pl-3">
                        {[12, 14, 16, 20].map((px) => (
                          <span
                            key={px}
                            title={`${px}px`}
                            className="inline-flex flex-col items-center gap-0.5 text-[10px] font-mono text-muted-foreground"
                          >
                            <DoubtTriangleFlagIcon
                              active={demoV4812DoubtActive}
                              style={{ width: `${px}px`, height: `${px}px` }}
                            />
                            <span>{px}</span>
                          </span>
                        ))}
                      </div>

                      {/* Simulated Answer-Card corner badge */}
                      <div className="ml-auto flex items-center gap-1.5">
                        <span className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface font-mono text-xs font-semibold text-foreground">
                          12
                          {demoV4812DoubtActive && (
                            <DoubtTriangleFlagIcon
                              active
                              className="absolute -top-1 -right-1 h-3 w-3"
                            />
                          )}
                        </span>
                      </div>
                    </div>

                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      {isEn
                        ? 'Switch between Light, Dark, and purple presets in the top bar to verify translucent --flag-red pennant fill (22% light / 28% dark) with 100% opaque stroke.'
                        : '在顶部切换浅色、深色或 Dracula 紫色主题，即可实时检验 --flag-red 半透浅红旗面（浅色 22% / 深色 28%）与 100% 不透明清晰轮廓。'}
                    </p>
                  </div>

                  {/* (b) QuestionTagPicker Story */}
                  <div
                    data-testid="storybook-v4812-tag-picker"
                    className="rounded-xl border border-border/75 bg-surface p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {isEn
                          ? '(b) QuestionTagPicker — 5-Color Top-10 Pool & Unicode Gauge'
                          : '(b) QuestionTagPicker — 5 色 Top-10 候选池与加权长度计'}
                      </span>
                      <Badge size="compact" variant="neutral">
                        max 5/Q · ≤25w
                      </Badge>
                    </div>

                    <div className="rounded-lg border border-border/75 bg-background p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <Badge size="compact" variant="neutral">
                          Q1 · 单选题
                        </Badge>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          5 分
                        </span>
                        <span
                          aria-hidden="true"
                          className="mx-1 h-3.5 w-px bg-border-strong/75"
                        />
                        <QuestionTagPicker
                          courseId={STORYBOOK_V4812_COURSE_ID}
                          examId={STORYBOOK_V4812_EXAM_ID}
                          questionId={STORYBOOK_V4812_QUESTION_ID}
                          locale={locale}
                          compact
                          dataTestIdPrefix="sb-v4812-tag-picker"
                        />
                      </div>
                    </div>

                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      {isEn
                        ? 'Click + to browse the Top-10 usage-sorted tags, pick one of 5 ACV colors, and test Unicode weighted length limits (10 CJK = 25, 25 ASCII = 25, hard cap 5 tags per question).'
                        : '点击 + 查看按频次排序的 Top-10 标签、切换 5 色 ACV 色卡，并实时体验 Unicode 加权长度校验（10 中文 / 25 英文 = 25，单题最多 5 个标签）。'}
                    </p>
                  </div>

                  {/* (c) QuestionTagFilterCombobox Story */}
                  <div
                    data-testid="storybook-v4812-tag-combobox"
                    className="rounded-xl border border-border/75 bg-surface p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {isEn
                          ? '(c) QuestionTagFilterCombobox — Anti-Ghost 4-Stage Matcher'
                          : '(c) QuestionTagFilterCombobox — 防幽灵 4 阶段容错筛选器'}
                      </span>
                      <Badge size="compact" variant="ok">
                        usageCount &gt; 0
                      </Badge>
                    </div>

                    <div className="rounded-lg border border-border/75 bg-background p-3 space-y-2.5">
                      <QuestionTagFilterCombobox
                        tags={DEMO_V4812_REGISTERED_TAGS}
                        selectedTagIds={demoV4812SelectedTagIds}
                        onChange={setDemoV4812SelectedTagIds}
                        locale={locale}
                        data-testid="sb-v4812-tag-combobox"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] text-muted-foreground">
                        <span>
                          selected:{' '}
                          {demoV4812SelectedTagIds.length > 0
                            ? demoV4812SelectedTagIds.join(', ')
                            : '(none)'}
                        </span>
                        <span>ghost(usage=0): auto-blocked</span>
                      </div>
                    </div>

                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      {isEn
                        ? 'Try searching "注意粒", "trasnformer", or "边界" to verify 4-stage ranking (Exact > Prefix > Substring > Subsequence > Damerau-Levenshtein). Unmatched queries or usage=0 ghost tags cannot be committed on Enter.'
                        : '试试输入“注意粒”、“trasnformer”或“边界”体验 4 阶段容错排序；0 使用幽灵标签自动隐藏，未命中词按 Enter 绝不产生 0 命中幽灵芯片。'}
                    </p>
                  </div>

                  {/* (d) FloatingCalculatorWindow Story */}
                  <div
                    data-testid="storybook-v4812-calculator"
                    className="rounded-xl border border-border/75 bg-surface p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {isEn
                          ? '(d) FloatingCalculatorWindow — Zero-Eval Scientific Engine'
                          : '(d) FloatingCalculatorWindow — 零 eval 科学计算器预览'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="2xs"
                          variant={demoV4812CalcFloating ? 'soft' : 'outline'}
                          data-testid="sb-v4812-calc-float-toggle"
                          onClick={() => {
                            setDemoV4812CalcOpen(true);
                            setDemoV4812CalcFloating((v) => !v);
                          }}
                        >
                          <Calculator className="h-3 w-3" strokeWidth={1.75} />
                          <span>
                            {demoV4812CalcFloating
                              ? isEn
                                ? 'Dock Inline'
                                : '切回内嵌'
                              : isEn
                                ? 'Try Floating + Keys'
                                : '悬浮试键盘联动'}
                          </span>
                        </Button>
                        {!demoV4812CalcOpen && (
                          <Button
                            size="2xs"
                            variant="outline"
                            data-testid="sb-v4812-calc-reopen"
                            onClick={() => setDemoV4812CalcOpen(true)}
                          >
                            {isEn ? 'Reopen' : '重新打开'}
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col items-center gap-2.5 rounded-lg border border-border/75 bg-background p-3">
                      {!demoV4812CalcFloating ? (
                        <FloatingCalculatorWindow
                          open={demoV4812CalcOpen}
                          onClose={() => setDemoV4812CalcOpen(false)}
                          embedded
                          scratchpadOpen
                          onInsertToScratchpad={(txt) => setDemoV4812CalcLastInsert(txt)}
                        />
                      ) : (
                        <div className="py-8 text-center text-xs text-muted-foreground space-y-1">
                          <p className="font-medium text-foreground">
                            {isEn
                              ? 'Floating calculator active in bottom-right viewport.'
                              : '科学计算器已以独立悬浮窗展开于视口右下角。'}
                          </p>
                          <p>
                            {isEn
                              ? 'Type 12+34 and press Enter anywhere outside text inputs to test keyboard routing.'
                              : '在非输入框区域直接键入 12+34 并回车即可体验捕获阶段键盘联动。'}
                          </p>
                        </div>
                      )}

                      {demoV4812CalcLastInsert && (
                        <div className="w-full rounded-md border border-primary/25 bg-primary-soft/60 px-2.5 py-1.5 font-mono text-[11px] text-primary">
                          {isEn ? 'Sent to scratchpad: ' : '已触发贴入草稿：'}
                          {demoV4812CalcLastInsert}
                        </div>
                      )}
                    </div>

                    {demoV4812CalcFloating && (
                      <FloatingCalculatorWindow
                        open={demoV4812CalcOpen}
                        onClose={() => {
                          setDemoV4812CalcOpen(false);
                          setDemoV4812CalcFloating(false);
                        }}
                        scratchpadOpen
                        onInsertToScratchpad={(txt) => setDemoV4812CalcLastInsert(txt)}
                      />
                    )}
                  </div>
                </div>
              </section>
            </div>
          )}

          {activeTab === 'blueprints' && (
            <div className="space-y-6">
              {/* Side-by-Side Page Comparator */}
              <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold">
                      {isEn
                        ? 'Side-by-Side Cross-Page Alignment Comparator'
                        : '跨页面核心布局并排对照器（新增页面必查）'}
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {isEn
                        ? 'Pick any two existing pages to verify header order, filter carrier, switcher style, and drawer behavior side by side.'
                        : '任选两个现有页面并排对照页头顺序、筛选载体、模式切换、单题/单卡抽屉与分页规范，确保未来新增页面 100% 风格一致。'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <UnifiedSelect<string>
                      data-testid="sb-compare-left"
                      ariaLabel={isEn ? 'Left comparison page' : '左栏对照页面'}
                      size="xs"
                      value={leftBlueprintId}
                      onChange={setLeftBlueprintId}
                      minPopoverWidth={190}
                      options={PAGE_BLUEPRINTS.map((bp) => ({
                        value: bp.id,
                        label: `左栏：${isEn ? bp.nameEn : bp.nameZh}`,
                      }))}
                    />
                    <span className="text-muted-foreground">vs</span>
                    <UnifiedSelect<string>
                      data-testid="sb-compare-right"
                      ariaLabel={isEn ? 'Right comparison page' : '右栏对照页面'}
                      size="xs"
                      value={rightBlueprintId}
                      onChange={setRightBlueprintId}
                      minPopoverWidth={190}
                      options={PAGE_BLUEPRINTS.map((bp) => ({
                        value: bp.id,
                        label: `右栏：${isEn ? bp.nameEn : bp.nameZh}`,
                      }))}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <BlueprintCard spec={leftSpec} isEn={isEn} />
                  <BlueprintCard spec={rightSpec} isEn={isEn} />
                </div>
              </section>

              {/* Complete 9-Page Blueprint Catalog */}
              <section className="space-y-3">
                <h2 className="text-sm font-semibold">
                  {isEn ? 'All 9 Page Blueprints Directory' : '全部 9 大页面骨架总览'}
                </h2>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {PAGE_BLUEPRINTS.map((bp) => (
                    <BlueprintCard key={bp.id} spec={bp} isEn={isEn} />
                  ))}
                </div>
              </section>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

import type { KbType } from '@schema/index';
import type { UiLocale } from '@/lib/i18n';

export interface KbUiCopy {
  kbType: KbType;
  isCourse: boolean;
  brandSubtitle: string;
  portableSubtitle: string;
  navAriaLabel: string;
  switcherAriaLabel: string;
  dashboardNav: string;
  modulesNav: string;
  dashboardModulesHeading: string;
  continueStudyLabel: string;
  startStudyLabel: string;
  masteryStripPrefix: string;
  kbBadgeLabel: string | null;
}

export function resolveKbType(kbType?: KbType | null): KbType {
  if (
    kbType === 'codebase' ||
    kbType === 'project_log' ||
    kbType === 'adr' ||
    kbType === 'research' ||
    kbType === 'course'
  ) {
    return kbType;
  }
  return 'course';
}

export function isAcademicCourseKb(kbType?: KbType | null): boolean {
  return resolveKbType(kbType) === 'course';
}

/**
 * Academic-only Errors & Weakness / Mock Exams chrome is shown for standard course KBs,
 * or whenever a non-course KB explicitly defines exam question banks.
 */
export function shouldShowAcademicExamChrome(
  meta: { kbType?: KbType | null },
  examCount: number,
): boolean {
  return isAcademicCourseKb(meta.kbType) || examCount > 0;
}

export function getKbUiCopy(
  rawKbType: KbType | undefined | null,
  locale: UiLocale | 'zh',
): KbUiCopy {
  const kbType = resolveKbType(rawKbType);
  const isEn = locale === 'en';

  switch (kbType) {
    case 'codebase':
      return {
        kbType,
        isCourse: false,
        brandSubtitle: isEn ? 'Codebase Knowledge Base' : '代码库知识底座',
        portableSubtitle: isEn ? 'Portable Codebase KB' : '便携离线代码知识库',
        navAriaLabel: isEn ? 'Codebase navigation' : '代码库导航',
        switcherAriaLabel: isEn ? 'Switch workspace' : '切换知识库',
        dashboardNav: isEn ? 'Codebase Overview' : '代码库总览',
        modulesNav: isEn ? 'Subsystems & Docs' : '子系统与文档',
        dashboardModulesHeading: isEn ? 'Subsystems & Architecture Docs' : '子系统与架构文档',
        continueStudyLabel: isEn ? 'Resume reading' : '继续阅读',
        startStudyLabel: isEn ? 'Open documentation' : '开始查阅文档',
        masteryStripPrefix: isEn ? 'Jump to docs by familiarity:' : '按熟悉度直达文档：',
        kbBadgeLabel: isEn ? 'Codebase KB' : '代码知识库',
      };
    case 'project_log':
      return {
        kbType,
        isCourse: false,
        brandSubtitle: isEn ? 'Project Log & Runbook' : '项目日志与复盘库',
        portableSubtitle: isEn ? 'Portable Project Log' : '便携离线项目日志',
        navAriaLabel: isEn ? 'Project log navigation' : '项目日志导航',
        switcherAriaLabel: isEn ? 'Switch workspace' : '切换知识库',
        dashboardNav: isEn ? 'Project Overview' : '项目总览',
        modulesNav: isEn ? 'Logs & Milestones' : '日志与里程碑',
        dashboardModulesHeading: isEn ? 'Project Logs & Postmortems' : '项目日志与复盘记录',
        continueStudyLabel: isEn ? 'Resume log' : '继续查阅',
        startStudyLabel: isEn ? 'Open latest log' : '开始查阅日志',
        masteryStripPrefix: isEn ? 'Filter entries by familiarity:' : '按熟悉度直达记录：',
        kbBadgeLabel: isEn ? 'Project Log' : '项目日志',
      };
    case 'adr':
      return {
        kbType,
        isCourse: false,
        brandSubtitle: isEn ? 'Architecture Decisions (ADR)' : '架构决策知识库 (ADR)',
        portableSubtitle: isEn ? 'Portable ADR Archive' : '便携离线 ADR 档案',
        navAriaLabel: isEn ? 'ADR navigation' : '架构决策导航',
        switcherAriaLabel: isEn ? 'Switch workspace' : '切换知识库',
        dashboardNav: isEn ? 'ADR Overview' : '决策总览',
        modulesNav: isEn ? 'Decision Records' : '决策记录分组',
        dashboardModulesHeading: isEn ? 'Architecture Decision Records' : '架构决策记录 (ADR)',
        continueStudyLabel: isEn ? 'Resume review' : '继续审阅',
        startStudyLabel: isEn ? 'Browse decisions' : '浏览决策记录',
        masteryStripPrefix: isEn ? 'Filter decisions by familiarity:' : '按熟悉度直达决策：',
        kbBadgeLabel: 'ADR',
      };
    case 'research':
      return {
        kbType,
        isCourse: false,
        brandSubtitle: isEn ? 'Research Knowledge Base' : '科研文献知识库',
        portableSubtitle: isEn ? 'Portable Research KB' : '便携离线科研知识库',
        navAriaLabel: isEn ? 'Research navigation' : '科研知识库导航',
        switcherAriaLabel: isEn ? 'Switch workspace' : '切换知识库',
        dashboardNav: isEn ? 'Research Overview' : '研究总览',
        modulesNav: isEn ? 'Topics & Papers' : '专题与文献脉络',
        dashboardModulesHeading: isEn ? 'Topics & Literature Notes' : '研究专题与文献笔记',
        continueStudyLabel: isEn ? 'Continue reading' : '继续研读',
        startStudyLabel: isEn ? 'Start reading notes' : '开始研读笔记',
        masteryStripPrefix: isEn ? 'Filter notes by mastery:' : '按掌握度直达笔记：',
        kbBadgeLabel: isEn ? 'Research KB' : '科研知识库',
      };
    case 'course':
    default:
      return {
        kbType: 'course',
        isCourse: true,
        brandSubtitle: isEn ? 'Bilingual Study Studio' : '双语精学工作台',
        portableSubtitle: isEn ? 'Portable Offline Study Pack' : '便携离线学习包',
        navAriaLabel: isEn ? 'Course navigation' : '课程导航',
        switcherAriaLabel: isEn ? 'Switch course' : '切换课程',
        dashboardNav: isEn ? 'Dashboard' : '学习总览',
        modulesNav: isEn ? 'Modules' : '课程章节',
        dashboardModulesHeading: isEn ? 'Course Modules' : '课程讲义章节',
        continueStudyLabel: isEn ? 'Continue studying' : '继续上次学习',
        startStudyLabel: isEn ? 'Start studying notes' : '开始学习讲义',
        masteryStripPrefix: isEn ? 'Jump to notes by mastery:' : '按熟练度直达讲义：',
        kbBadgeLabel: null,
      };
  }
}

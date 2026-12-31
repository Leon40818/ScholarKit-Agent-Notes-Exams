import { useCallback, useEffect, useState } from 'react';
import { useStudy } from '@/engine/study-context';
import { AI_CONFIG_CHANGE_EVENT, loadAiConfig, type AiConfigState } from '@/engine/ai-config';
import { useI18n } from '@/lib/i18n';
import { shouldShowAcademicExamChrome } from '@/lib/kb-type';
import { AppShell } from '@/components/shell/AppShell';
import { ContextDrawer } from '@/components/shell/ContextDrawer';
import { CommandPalette } from '@/components/shell/CommandPalette';
import { SelectionAskBar } from '@/components/ai/SelectionAskBar';
import { AiPromptManagerDialog } from '@/components/ai/AiPromptManagerDialog';
import { AiSettingsDialog } from '@/components/ai/AiSettingsDialog';
import { MediaInspectorFullscreenDialog } from '@/components/study/MediaInspector';
import { ModuleView } from '@/components/study/ModuleView';
import { ConceptGraph } from '@/components/study/ConceptGraph';
import { ExamWorkbench } from '@/components/exam/ExamWorkbench';
import { FlashcardSession } from '@/components/retention/FlashcardSession';
import { CollectionsView } from '@/components/retention/CollectionsView';
import { ErrorNotebook } from '@/components/retention/ErrorNotebook';
import { MasteryDashboard } from '@/components/retention/MasteryDashboard';
import { AnalyticsDashboard } from '@/components/retention/AnalyticsDashboard';

export function App() {
  const { activeCourse, route } = useStudy();

  const renderMain = () => {
    if (route.view === 'module') {
      const mod =
        activeCourse.modules.find((m) => m.meta.id === route.moduleId) ??
        activeCourse.modules[0];
      if (mod) return <ModuleView module={mod} />;
    }

    if (route.view === 'exam') {
      const exam =
        activeCourse.exams.find((e) => e.id === route.examId) ?? activeCourse.exams[0];
      if (exam) {
        const customSig = route.customQuestions
          ? route.customQuestions.map((q) => q.id).join(',')
          : 'full';
        let sigHash = 0x811c9dc5;
        for (let i = 0; i < customSig.length; i++) {
          sigHash ^= customSig.charCodeAt(i);
          sigHash = Math.imul(sigHash, 0x01000193);
        }
        return (
          <ExamWorkbench
            key={`${exam.id}:${route.customTitle ?? 'default'}:${(sigHash >>> 0).toString(16)}:${route.questionId ?? ''}`}
            exam={exam}
            initialQuestionId={route.questionId}
            customTitle={route.customTitle}
            customQuestions={route.customQuestions}
          />
        );
      }
    }

    if (route.view === 'flashcards') return <FlashcardSession />;
    if (route.view === 'collections') return <CollectionsView />;
    if (
      route.view === 'errors' &&
      shouldShowAcademicExamChrome(activeCourse.meta, activeCourse.exams.length)
    ) {
      return <ErrorNotebook />;
    }
    if (route.view === 'analytics') return <AnalyticsDashboard />;
    if (route.view === 'graph') return <ConceptGraph />;
    return <MasteryDashboard />;
  };

  return (
    <>
      <AppShell>{renderMain()}</AppShell>
      <ContextDrawer />
      <SelectionAskBar />
      <AiPromptManagerDialog />
      <RootAiSettingsHost />
      <CommandPalette />
      <MediaInspectorFullscreenDialog />
    </>
  );
}

function RootAiSettingsHost() {
  const { aiSettingsOpen, setAiSettingsOpen, aiSettingsInitialTab, showToast } = useStudy();
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [config, setConfig] = useState<AiConfigState>(() => loadAiConfig());

  useEffect(() => {
    const syncConfig = () => setConfig(loadAiConfig());
    window.addEventListener(AI_CONFIG_CHANGE_EVENT, syncConfig);
    return () => window.removeEventListener(AI_CONFIG_CHANGE_EVENT, syncConfig);
  }, []);

  useEffect(() => {
    if (aiSettingsOpen) {
      setConfig(loadAiConfig());
    }
  }, [aiSettingsOpen]);

  const handleSave = useCallback(
    (next: AiConfigState) => {
      setConfig(next);
      showToast(
        next.storageMode === 'session'
          ? isEn
            ? 'AI settings saved for this tab only (cleared when closed)'
            : 'AI 配置已保存（仅当前会话有效，关闭标签页自动清除）'
          : isEn
            ? 'AI settings saved locally in this browser (excluded from backups)'
            : 'AI 配置已保存在本机浏览器（导出进度时自动剔除）',
      );
    },
    [isEn, showToast],
  );

  return (
    <AiSettingsDialog
      open={aiSettingsOpen}
      onOpenChange={setAiSettingsOpen}
      config={config}
      onSave={handleSave}
      initialTab={aiSettingsInitialTab}
    />
  );
}

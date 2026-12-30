import { useStudy } from '@/engine/study-context';
import { shouldShowAcademicExamChrome } from '@/lib/kb-type';
import { AppShell } from '@/components/shell/AppShell';
import { ContextDrawer } from '@/components/shell/ContextDrawer';
import { CommandPalette } from '@/components/shell/CommandPalette';
import { SelectionAskBar } from '@/components/ai/SelectionAskBar';
import { AiPromptManagerDialog } from '@/components/ai/AiPromptManagerDialog';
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
        return (
          <ExamWorkbench
            key={`${exam.id}:${route.customTitle ?? 'default'}:${route.questionId ?? ''}`}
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
      <CommandPalette />
      <MediaInspectorFullscreenDialog />
    </>
  );
}

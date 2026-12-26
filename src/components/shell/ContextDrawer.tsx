import { ArrowUpRight, BookOpen, X } from 'lucide-react';
import { useStudy } from '@/engine/study-context';
import { Dialog, DialogTitle, SheetContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { KnowledgeCard } from '@/components/study/KnowledgeCard';
import { ComparisonMatrix } from '@/components/study/ComparisonMatrix';

export function ContextDrawer() {
  const { drawerConceptId, closeConceptDrawer, activeCourse, navigate } = useStudy();
  const record = drawerConceptId ? activeCourse.concepts[drawerConceptId] : null;

  return (
    <Dialog open={Boolean(record)} onOpenChange={(open) => !open && closeConceptDrawer()}>
      <SheetContent side="right" className="p-0">
        {record && (
          <>
            <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-medium text-primary">
                  <BookOpen className="h-3.5 w-3.5" />
                  原知识点溯源预览
                </div>
                <DialogTitle className="mt-0.5 truncate text-sm">
                  {record.moduleTitle.zh}
                </DialogTitle>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    const modId = record.concept.moduleId;
                    const cid = record.concept.id;
                    closeConceptDrawer();
                    navigate({ view: 'module', moduleId: modId, anchor: `concept-${cid}` });
                  }}
                >
                  前往本章
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={closeConceptDrawer}
                  aria-label="关闭溯源抽屉"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              <KnowledgeCard concept={record.concept} inDrawer />
              {record.relatedComparisons.map((cmp) => (
                <ComparisonMatrix key={cmp.id} block={cmp} compact />
              ))}
            </div>
          </>
        )}
      </SheetContent>
    </Dialog>
  );
}

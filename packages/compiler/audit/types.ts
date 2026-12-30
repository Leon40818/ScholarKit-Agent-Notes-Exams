export type AuditLayer = 1 | 2;
export type AuditSeverity = 'error' | 'warning' | 'waived';
export type AuditScope = 'course' | 'module' | 'concept' | 'exam' | 'question';

export interface AuditWaiverInput {
  rule: string;
  reason: string;
  targetId?: string;
}

export interface AuditFinding {
  layer: AuditLayer;
  severity: AuditSeverity;
  code: string;
  scope: AuditScope;
  targetId: string;
  filePath?: string;
  message: string;
  metrics?: Record<string, number | string | boolean>;
  antiGamingGuard?: string;
  waiverReason?: string;
}

export interface ModuleAuditMetrics {
  moduleId: string;
  conceptCount: number;
  coreConceptCount: number;
  avgEnWordsPerConcept: number;
  maxEnWordsConcept: { id: string; words: number } | null;
  avgEnClozePerConcept: number;
  maxEnClozeConcept: { id: string; count: number } | null;
  zeroClozeCoreRatio: number;
  intuitionCalloutCount: number;
  compareBlockCount: number;
  bilingualRatioStatus: 'ok' | 'warn' | 'skipped_small_sample';
  medianZhToEnRatio: number | null;
}

export interface CourseAuditResult {
  courseId: string;
  modulesAudited: number;
  conceptsAudited: number;
  waiverCount: number;
  waiverRatio: number;
  hardErrors: AuditFinding[];
  warnings: AuditFinding[];
  waived: AuditFinding[];
  moduleMetrics: ModuleAuditMetrics[];
}

export interface DifficultyBandStats {
  band: 'easy' | 'lower_medium' | 'medium' | 'upper_medium' | 'hard';
  range: string;
  count: number;
  share: number;
  avgStemWords: number;
  targetMaxWords: number;
}

export interface ExamAuditMetrics {
  examId: string;
  questionCount: number;
  annotatedDifficultyCount: number;
  annotatedAssessmentTypeCount: number;
  totalEstimatedSec: number;
  timeLimitSec: number;
  timeLoadRatio: number;
  difficultyBands: DifficultyBandStats[];
  lowVsHighMeanWords: {
    lowMean: number | null;
    highMean: number | null;
    inverted: boolean;
  };
  assessmentTypeEntropy: {
    status: 'ok' | 'warn' | 'skipped_small_sample';
    normalizedEntropy: number | null;
    distinctTypes: number;
    dominantType?: string;
    dominantShare?: number;
  };
  repeatedOpening3Grams: Array<{ ngram: string; count: number; share: number }>;
  optionLengthStats: {
    checkedObjectiveCount: number;
    imbalancedCount: number;
    inflatedMedianCount: number;
  };
  polarityStats: {
    distractorHits: number;
    correctHits: number;
    asymmetric: boolean;
  };
  waiverCount: number;
  waiverRatio: number;
}

export interface ExamAuditResult {
  examId: string;
  filePath: string;
  hardErrors: AuditFinding[];
  warnings: AuditFinding[];
  waived: AuditFinding[];
  metrics: ExamAuditMetrics;
}

export interface UnifiedAuditReport {
  status: 'pass' | 'warn' | 'fail';
  exitCode: 0 | 2;
  courseDir: string;
  courseId: string;
  calibrationPolicy: {
    maxRounds: number;
    note: string;
  };
  summary: {
    hardErrorCount: number;
    warningCount: number;
    waivedCount: number;
    modulesAudited: number;
    examsAudited: number;
  };
  notes?: CourseAuditResult;
  exams?: ExamAuditResult[];
}

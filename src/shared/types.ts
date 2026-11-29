export type UserRole = 'teacher' | 'student' | 'admin';

export type FixedClassName = '6-A' | '6-B' | '6-C';
export type ThemeMode = 'light' | 'dark' | 'system';
export type FontScale = 'normal' | 'large';

export type WritingType = 'dusunce' | 'hikaye' | 'siir';

export type SubmissionStatus =
  | 'Draft'
  | 'Submitted'
  | 'OCR Review'
  | 'Invalid Word Count'
  | 'Formatting Review'
  | 'Eligible'
  | 'Waiting for Evaluation'
  | 'AI Evaluated'
  | 'Teacher Review'
  | 'Published'
  | 'Reopened';

export type OcrStatus = 'none' | 'pending' | 'review' | 'confirmed' | 'failed';
export type FormattingStatus = 'pending' | 'passed' | 'needs_review' | 'failed';
export type AssignmentStatus = 'draft' | 'published' | 'closed' | 'archived';
export type EvaluationJobStatus =
  | 'queued'
  | 'waiting_consent'
  | 'processing'
  | 'ocr_running'
  | 'ai_evaluating'
  | 'completed'
  | 'failed';

export type ThinkingMethodKey =
  | 'tanimlama'
  | 'orneklendirme'
  | 'karsilastirma'
  | 'benzetme'
  | 'tanik_gosterme'
  | 'sayisal_veri';

export interface ThinkingMethodDefinition {
  key: ThinkingMethodKey;
  label: string;
  description: string;
}

export interface RubricCriterion {
  key: string;
  name: string;
  maxScore: number;
  description: string;
}

export interface WritingTypeCriteria {
  // Şiir
  stanzaCount?: number;
  rhymeScheme?: string;
  syllableMeter?: string;
  // Hikâye
  plotStructure?: string;
  narrativePerspective?: string;
  characterSetting?: string;
  // Düşünce yazısı
  thesisClarity?: string;
  paragraphStructure?: string;
  paperLayoutExpectation?: string;
  // Ortak özel not
  customNotes?: string;
}

export interface FormattingRules {
  requireTitle: boolean;
  requireIndent: boolean;
  marginMm: number;
  durationDays: number;
  closeBeforeMinutes?: number;
  targetDateIso?: string;
  autoClosedAt?: string | null;
  lastTableRefreshedAt?: string | null;
  typeCriteria?: WritingTypeCriteria;
}

export interface Profile {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  canUseAiTools?: boolean;
  classId?: string | null;
  className?: string | null;
  gradeLevel?: string | null;
  studentNumber?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ClassRoom {
  id: string;
  name: string;
  gradeLevel: string;
  teacherId: string;
  joinCode: string;
  joinCodeActive: boolean;
  registrationsPaused?: boolean;
  studentCount?: number;
  createdAt: string;
}

export interface Assignment {
  id: string;
  classId: string;
  className?: string;
  teacherId: string;
  title: string;
  description: string;
  extraNotes: string;
  writingType: WritingType;
  minimumWords: number;
  minimumParagraphs: number;
  requiredMethods: ThinkingMethodKey[];
  formattingRules: FormattingRules;
  rubric: RubricCriterion[];
  status: AssignmentStatus;
  rankingVisibleToStudents: boolean;
  showStudentNamesInRanking: boolean;
  autoPublishAiOnDeadline?: boolean;
  publishedAt: string | null;
  deadlineAt: string | null;
  createdAt: string;
}

export interface SubmissionFile {
  id: string;
  submissionId: string;
  studentId: string;
  pageNumber: 1 | 2;
  filePath: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  sha256Hash?: string | null;
  signedUrl?: string;
  createdAt: string;
}

export interface CriterionEvaluation {
  name: string;
  score: number;
  maxScore: number;
  percentScore?: number;
  deductionReason?: string;
  reason: string;
  evidence: string;
}

export interface ThinkingMethodEvaluation {
  name: string;
  found: boolean;
  quality: 'good' | 'partial' | 'weak' | 'missing';
  evidence: string;
  explanation: string;
  confidence?: number;
}

export interface AiEvaluationResult {
  eligible: boolean;
  totalScore: number;
  confidence: number;
  criteria: CriterionEvaluation[];
  thinkingMethods: ThinkingMethodEvaluation[];
  strengths: string[];
  improvements: string[];
  overallFeedback: string;
}

export interface OcrResult {
  readable: boolean;
  confidence: number;
  extractedTitle: string;
  paragraphs: string[];
  rawText: string;
  readabilityIssues: string[];
  formattingObservation: {
    hasTitle: boolean;
    estimatedMarginOk: boolean;
    estimatedIndentOk: boolean;
    perspectiveWarning: boolean;
    note: string;
  };
}

export interface EvaluationRecord {
  id: string;
  submissionId: string;
  anonymousEvalId: string;
  modelId: string;
  evaluationPromptVersion: string;
  rubricSnapshot: RubricCriterion[];
  aiScore: number;
  confidence: number;
  criteriaResults: CriterionEvaluation[];
  thinkingMethods: ThinkingMethodEvaluation[];
  strengths: string[];
  improvements: string[];
  overallFeedback: string;
  evaluationStatus: 'pending' | 'completed' | 'failed';
  evaluatedAt: string;
}

export interface TeacherFeedback {
  id: string;
  submissionId: string;
  teacherId: string;
  teacherScore: number | null;
  comment: string;
  approved: boolean;
  publishedAt: string | null;
  updatedAt: string;
}

export interface SubmissionVersionEntry {
  versionNumber: number;
  title: string;
  wordCount: number;
  paragraphCount: number;
  contentSha256: string;
  savedAt: string;
  source: 'editor' | 'ocr' | 'photos' | 'reopen';
}

export interface Submission {
  id: string;
  assignmentId: string;
  studentId: string;
  studentName?: string;
  studentEmail?: string;
  studentNumber?: string | null;
  className?: string;
  title: string;
  contentJson: Record<string, unknown>;
  plainText: string;
  wordCount: number;
  paragraphCount: number;
  submissionStatus: SubmissionStatus;
  submittedAt: string | null;
  lockedAt: string | null;
  reopenedUntil: string | null;
  ocrStatus: OcrStatus;
  ocrRawText: string | null;
  ocrConfidence: number | null;
  formattingStatus: FormattingStatus;
  formattingNotes: string[];
  contentSha256?: string | null;
  versionNumber?: number;
  versionHistory?: SubmissionVersionEntry[];
  createdAt: string;
  updatedAt: string;
  files?: SubmissionFile[];
  evaluation?: EvaluationRecord | null;
  teacherFeedback?: TeacherFeedback | null;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: string;
  linkUrl: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface EvaluationJob {
  id: string;
  submissionId: string;
  assignmentId?: string;
  assignmentTitle?: string;
  studentName?: string;
  jobStatus: EvaluationJobStatus;
  attempts: number;
  lastError: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface RankedSubmissionEntry {
  rank: number;
  submissionId: string;
  studentId: string;
  displayName: string;
  title: string;
  wordCount: number;
  aiScore: number | null;
  teacherScore: number | null;
  finalScore: number;
  approved: boolean;
  published: boolean;
  isCurrentUser?: boolean;
}

export interface WeeklyPodiumData {
  assignmentId: string;
  assignmentTitle: string;
  className: string;
  writingType: WritingType;
  showStudentNames: boolean;
  firsts: RankedSubmissionEntry[];
  seconds: RankedSubmissionEntry[];
  thirds: RankedSubmissionEntry[];
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  createdAt: string;
  modelId?: string;
}

export interface SystemStatus {
  dataSource: 'supabase' | 'unconfigured';
  dataSourceLabel: string;
  supabaseConfigured: boolean;
  supabaseAuthOk: boolean;
  supabaseAuthDetail: string;
  postgresOk: boolean;
  postgresDetail: string;
  supabaseStorageOk: boolean;
  supabaseStorageDetail: string;
  geminiConfigured: boolean;
  geminiModel: string;
  geminiModelValid: boolean;
  geminiModelError: string | null;
  aiDataProcessingApproved: boolean;
  teacherBootstrapped: boolean;
  bootstrapSecretConfigured: boolean;
  initialTeacherEmailConfigured: boolean;
  registeredUserCount?: number;
  queueStatus: {
    ready: boolean;
    counts: Record<EvaluationJobStatus, number>;
    detail: string;
  };
  missingEnvVars: string[];
  serverTimeUtc: string;
  serverTimeIstanbul: string;
}

export interface CurrentTableReportRow {
  rank: number | null;
  studentId: string;
  studentName: string;
  studentNumber: string | null;
  className: string;
  assignmentId: string;
  assignmentTitle: string;
  writingType: WritingType;
  submissionId: string | null;
  submissionTitle: string;
  wordCount: number;
  submissionStatusLabel: string;
  aiScore: number | null;
  teacherScore: number | null;
  finalScore: number | null;
  submittedAt: string | null;
}

export interface CurrentTableReport {
  generatedAt: string;
  lastRefreshedAt: string;
  classFilterName: string;
  assignmentFilterTitle: string | null;
  totalRows: number;
  submittedCount: number;
  evaluatedCount: number;
  averageScore: number | null;
  podiumWinners: Array<{
    rank: number;
    studentName: string;
    finalScore: number;
    assignmentTitle: string;
  }>;
  rows: CurrentTableReportRow[];
}

export interface BootstrapStatus {
  dataSource: 'supabase' | 'unconfigured';
  supabaseConfigured: boolean;
  teacherBootstrapped: boolean;
  bootstrapSecretConfigured: boolean;
  initialTeacherEmailConfigured: boolean;
}

export interface UserPreferences {
  theme: ThemeMode;
  pushEnabled: boolean;
  assignmentReminders: boolean;
  resultNotifications: boolean;
  teacherAnnouncements: boolean;
  fontScale: FontScale;
  highContrast: boolean;
  reducedMotion: boolean;
  updatedAt?: string;
}

export interface PushConfig {
  configured: boolean;
  publicKey: string | null;
}

export interface ActivityLogEntry {
  id: string;
  actorId: string | null;
  actorName?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}



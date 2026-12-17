export type ExamBoard =
  | 'Cambridge CAIE'
  | 'Edexcel'
  | 'AQA'
  | 'OCR'
  | 'IB'
  | 'WJEC';

export type AiModelPreference = 'auto-free' | 'deepseek-free';

export type AnnotationKind =
  | 'tick'
  | 'cross'
  | 'circle'
  | 'underline'
  | 'note'
  | 'stamp';

export type AnnotationTone = 'awarded' | 'deducted' | 'guidance';

export interface ExaminerAnnotation {
  id: string;
  kind: AnnotationKind;
  markCode?: string;
  label: string;
  /** Normalized 0..1000 horizontal coordinate */
  x: number;
  /** Normalized 0..1000 vertical coordinate */
  y: number;
  /** Normalized 0..1000 width for circles/underlines */
  width?: number;
  /** Normalized 0..1000 height for circles */
  height?: number;
  tone: AnnotationTone;
}

export interface MarkingSchemeSource {
  title: string;
  uri: string;
}

export interface MarkingCriterion {
  question: string;
  awardedMarks: number;
  maxMarks: number;
  schemePoints: string[];
  examinerNote: string;
}

export interface PaperPage {
  pageNumber: number;
  originalImageUrl: string;
  annotatedImageUrl?: string;
  annotations: ExaminerAnnotation[];
  criteria: MarkingCriterion[];
  pageScoreAwarded?: number;
  pageScoreTotal?: number;
  lastCheckedAt?: string;
}

export interface PastPaper {
  id: string;
  ownerId?: string;
  title: string;
  board: ExamBoard;
  subject: string;
  paperCode: string;
  session: string;
  level: string;
  sharedBy: string;
  isCommunityShared: boolean;
  createdAt: string;
  totalMarks: number;
  pages: PaperPage[];
  markSchemeSummary?: string;
  markSchemeSources?: MarkingSchemeSource[];
  checkCount: number;
  likeCount?: number;
  likedByMe?: boolean;
  commentCount?: number;
}

export type ProfileAccentTheme = 'slate' | 'blue' | 'emerald' | 'amber';

export interface PublicProfile {
  uid: string;
  displayName: string;
  handle: string;
  bio: string;
  specialtyBoards: ExamBoard[];
  accentTheme: ProfileAccentTheme;
  createdAt: string;
  updatedAt: string;
}

export interface PaperComment {
  id: string;
  paperId: string;
  paperOwnerId: string;
  isCommunityShared: boolean;
  authorId: string;
  authorName: string;
  authorHandle: string;
  text: string;
  createdAt: string;
}

export interface PaperEngagement {
  likeCount: number;
  likedByMe: boolean;
  commentCount: number;
}

export type SubscriptionPlanId = 'pro_20' | 'starter_free';

export interface CheckLedgerEntry {
  id: string;
  paperId: string;
  paperTitle: string;
  board: ExamBoard;
  paperCode: string;
  pageNumber: number;
  checkedAt: string;
  scoreAwarded: number;
  scoreTotal: number;
  sourcesCount: number;
}

export interface SubscriptionState {
  planId: SubscriptionPlanId;
  planName: string;
  priceUsdMonthly: number;
  checksLimit: number;
  checksUsed: number;
  billingCycleStart: string;
  billingCycleEnd: string;
  status: 'active' | 'limit_reached';
  dodoSessionId?: string;
  ledger: CheckLedgerEntry[];
}

export type SpeakingExamBoardId =
  | 'cambridge_0510'
  | 'ielts_speaking'
  | 'cambridge_c1'
  | 'edexcel_spoken'
  | 'aqa_spoken';

export type SpeakingVoiceName = 'Zephyr' | 'Kore' | 'Puck' | 'Charon' | 'Fenrir';

export interface SpeakingRubricCriterion {
  criterion: string;
  maxMarks: number;
  descriptor: string;
}

export interface SpeakingExamScript {
  id: string;
  examBoardId: SpeakingExamBoardId;
  examBoardLabel: string;
  examCode: string;
  topicTitle: string;
  part1Warmup: string[];
  part2CueCard: string;
  part2Bullets: string[];
  part3Discussion: string[];
  rubricCriteria: SpeakingRubricCriterion[];
  totalMarks: number;
  sources: MarkingSchemeSource[];
  isCustom?: boolean;
}

export interface SpeakingTranscriptTurn {
  id: string;
  speaker: 'examiner' | 'candidate';
  text: string;
  timestampSec: number;
}

export interface SpeakingCriterionScore {
  criterion: string;
  awarded: number;
  max: number;
  evidenceQuote: string;
  examinerFeedback: string;
}

export interface SpeakingEvaluationResult {
  overallAwarded: number;
  overallMax: number;
  cefrBand: string;
  overallVerdict: string;
  criteria: SpeakingCriterionScore[];
  strengths: string[];
  improvements: string[];
}

export interface SpeakingSessionRecord extends SpeakingEvaluationResult {
  id: string;
  userId: string;
  examBoard: string;
  scriptTitle: string;
  durationSeconds: number;
  transcript: SpeakingTranscriptTurn[];
  createdAt: string;
}

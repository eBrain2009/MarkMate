export type ExamBoard =
  | 'Cambridge CAIE'
  | 'Edexcel'
  | 'OCR'
  | 'IB'
  | 'WJEC';

export type AiModelPreference = 'auto-free' | 'deepseek-free';

export type AnnotationKind =
  | 'tick'
  | 'cross'
  | 'circle'
  | 'strike'
  | 'highlight'
  | 'underline'
  | 'note'
  | 'stamp'
  | 'graph';

export type AnnotationTone = 'awarded' | 'deducted' | 'guidance';

export interface ExaminerGraphPoint {
  x: number;
  y: number;
}

export interface ExaminerGraphSeries {
  label?: string;
  /** Safe math expression in x, e.g. "x^2 - 4*x + 3" or "2*sin(x)" */
  expression?: string;
  /** Explicit coordinate pairs when an analytical expression is not used */
  points?: ExaminerGraphPoint[];
  style?: 'solid' | 'dashed' | 'dotted';
  color?: 'blue' | 'red' | 'green' | 'emerald' | 'amber' | 'slate';
}

export interface ExaminerGraphKeyPoint {
  x: number;
  y: number;
  label: string;
}

export interface ExaminerGraphAsymptote {
  axis: 'x' | 'y';
  value: number;
  label?: string;
}

export interface ExaminerGraphSpec {
  title?: string;
  xLabel?: string;
  yLabel?: string;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  series: ExaminerGraphSeries[];
  keyPoints?: ExaminerGraphKeyPoint[];
  asymptotes?: ExaminerGraphAsymptote[];
}

export interface OcrWordBox {
  text: string;
  /** Normalized 0..1000 bounding box */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  confidence?: number;
}

export interface OcrLineBox {
  id: string;
  text: string;
  /** Normalized 0..1000 bounding box */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface PageOcrLayout {
  words: OcrWordBox[];
  lines: OcrLineBox[];
}

export interface ExaminerAnnotation {
  id: string;
  kind: AnnotationKind;
  markCode?: string;
  label: string;
  /** Normalized 0..1000 horizontal coordinate */
  x: number;
  /** Normalized 0..1000 vertical coordinate */
  y: number;
  /** Normalized 0..1000 width for circles/underlines/graphs */
  width?: number;
  /** Normalized 0..1000 height for circles/graphs */
  height?: number;
  tone: AnnotationTone;
  /** Short exact text/number snippet on the page this mark anchors to */
  anchorText?: string;
  /** Optional concise replacement word/equation scribbled directly above a strike mark */
  correction?: string;
  /** True when deterministically snapped to a real OCR word or line bounding box */
  ocrGrounded?: boolean;
  /** Optional structured graph spec rendered cleanly on the paper when kind === 'graph' */
  graphSpec?: ExaminerGraphSpec;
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
  thumbnailDataUrl?: string;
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

export type FolderColor = 'slate' | 'red' | 'blue' | 'emerald' | 'amber';

export interface StudyFolder {
  id: string;
  userId: string;
  name: string;
  color: FolderColor;
  createdAt: string;
  updatedAt: string;
}

export interface PaperBookmark {
  paperId: string;
  userId: string;
  folderId?: string;
  paperTitle: string;
  board: ExamBoard;
  paperCode: string;
  createdAt: string;
  updatedAt: string;
}


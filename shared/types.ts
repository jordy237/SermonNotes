// Types partagés entre le Worker (API) et l'application React.
// Toute évolution du contrat API se fait ici, en un seul endroit.

export type UserRole = "admin" | "editor" | "reader";

export interface PublicUser {
  id: string;
  email: string;
  displayName: string | null;
  role: UserRole;
}

export type SermonStatus =
  | "draft"
  | "uploading"
  | "uploaded"
  | "transcribing"
  | "transcribed"
  | "analyzing"
  | "structured"
  | "ready"
  | "failed";

export type JobStatus = "pending" | "running" | "paused_quota" | "completed" | "failed" | "cancelled";
export type JobType = "transcription" | "analysis" | "pdf";

export interface SermonSummary {
  id: string;
  title: string;
  preacher: string;
  sermonDate: string;
  church: string | null;
  eventContext: string | null;
  duration: number | null;
  status: SermonStatus;
  createdAt: string;
}

export interface JobSummary {
  id: string;
  sermonId: string;
  sermonTitle: string;
  jobType: JobType;
  status: JobStatus;
  progress: number;
  errorMessage: string | null;
  updatedAt: string;
}

export interface DashboardStats {
  totals: {
    sermons: number;
    transcriptions: number;
    pdfs: number;
    activeJobs: number;
  };
  recentSermons: SermonSummary[];
  activeJobs: JobSummary[];
  usageToday: {
    aiNeurons: number;
    dailyNeuronBudget: number;
  };
  /** Demandes d'inscription en attente (administrateurs uniquement, sinon 0). */
  pendingRegistrations: number;
}

export interface ApiError {
  error: { code: string; message: string };
}

export type SourceType = "file" | "pasted_text" | "caption_file";

export interface RecordingInfo {
  id: string;
  sourceType: SourceType;
  fileName: string | null;
  fileType: string | null;
  fileSize: number | null;
  fingerprint: string | null;
  duration: number | null;
  sourceUrl: string | null;
  status: "selected" | "transcribing" | "transcribed" | "failed";
}

export interface SermonDetail extends SermonSummary {
  subtitle: string | null;
  mainTheme: string | null;
  mainBibleReference: string | null;
  description: string | null;
  personalNotes: string | null;
  language: string;
  updatedAt: string;
  recording: RecordingInfo | null;
  transcript: {
    source: "whisper" | "imported";
    segmentCount: number;
    wordCount: number;
    isEdited: boolean;
  } | null;
  chapterCount: number;
  /** Dernier PDF généré (les PDF ne sont pas stockés : ils sont recréés à la demande). */
  lastPdf: { createdAt: string; documentType: "study" | "study_with_transcript"; pageCount: number | null } | null;
}

export interface TranscriptSegmentDto {
  index: number;
  start: number;
  end: number;
  /** Texte affiché : la correction si elle existe, sinon le texte d'origine. */
  text: string;
  edited: boolean;
  original: string;
  /** Raisons de vérifier ce passage à l'écoute (vide si rien à signaler). */
  review: import("./whisper-quality").ReviewReason[];
}

export interface AppConfig {
  maxFileMb: number;
  defaultLanguage: string;
}

export interface CreateSermonResponse {
  id: string;
  segmentCount: number;
}

export interface TranscriptionSegmentState {
  index: number;
  start: number;
  end: number;
  status: "pending" | "processing" | "done" | "failed";
  attempts: number;
  error: string | null;
}

export interface TranscriptionState {
  job: { id: string; status: JobStatus; progress: number } | null;
  segments: TranscriptionSegmentState[];
  budget: { used: number; limit: number; resetAt: string };
  estimate: { neurons: number; segments: number } | null;
  mock: boolean;
}

export interface SegmentResult {
  index: number;
  start: number;
  end: number;
  text: string;
  skipped: boolean;
}

export interface AdminUser {
  id: string;
  email: string;
  displayName: string | null;
  role: UserRole;
  approvalStatus: "pending" | "approved";
  isActive: boolean;
  registrationMessage: string | null;
  createdAt: string;
  lastLoginAt: string | null;
  sermonCount: number;
}

export type QuotationType = "explicit_quote" | "reference" | "allusion";

export interface BibleRefDto {
  id: string;
  reference: string;
  type: QuotationType;
  /** Mots exacts prononcés par le prédicateur (jamais le texte d'une traduction). */
  quotation: string | null;
  timestamp: number | null;
  confidence: number | null;
  source: "detected" | "ai" | "manual";
  verified: boolean;
}

export interface ChapterDto {
  id: string;
  number: number;
  title: string;
  subtitle: string | null;
  start: number | null;
  end: number | null;
  summary: string;
  content: string;
  subheadings: Array<{ title: string; start: number }>;
  arguments: string[];
  keyPoints: string[];
  applications: string[];
  pastorQuotes: Array<{ text: string; start: number }>;
  personalNotes: string | null;
  origin: "ai" | "manual" | "ai_edited";
  refs: BibleRefDto[];
}

export interface SermonStructure {
  suggestedTitle: string | null;
  introduction: string;
  centralTheme: string;
  objective: string;
  conclusion: {
    synthesis: string;
    exhortations: string[];
    lessons: string[];
    reflectionQuestions: string[];
    applications: string[];
  };
  /** Notes ajoutées à la main par l'administrateur à la conclusion. */
  conclusionNotes: string | null;
  chapters: ChapterDto[];
  provider: string | null;
  model: string | null;
  createdAt: string;
}

export interface AnalysisState {
  status: "none" | "in_progress" | "done";
  /** La transcription a changé depuis la dernière analyse. */
  stale: boolean;
  blocks: Array<{ index: number; start: number; end: number; status: "pending" | "done" | "failed"; attempts: number; error: string | null }>;
  budget: { used: number; limit: number; resetAt: string };
  estimate: { neurons: number; blocks: number } | null;
  provider: { id: string; model: string };
  structure: SermonStructure | null;
}

// ---- Bibliothèque (phase 7) ----

export interface LibraryItem extends SermonSummary {
  mainBibleReference: string | null;
  mainTheme: string | null;
  chapterCount: number;
  hasTranscript: boolean;
  /** Extrait de l'endroit où la recherche a trouvé les mots (marqueurs \u0002…\u0003). */
  snippet: string | null;
  /** Nom du propriétaire, seulement quand l'administrateur affiche tous les utilisateurs. */
  ownerName: string | null;
}

export interface LibraryResult {
  items: LibraryItem[];
  total: number;
  offset: number;
  limit: number;
}

export interface FacetValue {
  value: string;
  count: number;
}

export interface LibraryFacets {
  total: number;
  preachers: FacetValue[];
  churches: FacetValue[];
  contexts: FacetValue[];
  years: FacetValue[];
  books: FacetValue[];
  statuses: FacetValue[];
}

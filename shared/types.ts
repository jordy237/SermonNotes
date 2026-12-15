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
}

export interface TranscriptSegmentDto {
  index: number;
  start: number;
  end: number;
  text: string;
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

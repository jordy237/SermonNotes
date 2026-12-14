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
}

export interface ApiError {
  error: { code: string; message: string };
}

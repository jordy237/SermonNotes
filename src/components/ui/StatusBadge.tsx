import type { JobStatus, SermonStatus } from "../../../shared/types";
import { t } from "../../i18n";

type Tone = "neutral" | "progress" | "success" | "warning" | "danger" | "gold";

const TONES: Record<Tone, string> = {
  neutral: "bg-paper-dim text-slate",
  progress: "bg-night-900/[0.07] text-night-700",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  gold: "bg-gold-soft text-[#7d6234]",
};

const SERMON_TONE: Record<SermonStatus, Tone> = {
  draft: "neutral",
  uploading: "progress",
  uploaded: "neutral",
  transcribing: "progress",
  transcribed: "success",
  analyzing: "progress",
  structured: "success",
  ready: "gold",
  failed: "danger",
};

const JOB_TONE: Record<JobStatus, Tone> = {
  pending: "neutral",
  running: "progress",
  paused_quota: "warning",
  completed: "success",
  failed: "danger",
  cancelled: "neutral",
};

function Badge({ tone, label, pulse }: { tone: Tone; label: string; pulse?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${TONES[tone]}`}>
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 rounded-full bg-current ${pulse ? "animate-pulse" : "opacity-70"}`}
      />
      {label}
    </span>
  );
}

export function SermonStatusBadge({ status }: { status: SermonStatus }) {
  const tone = SERMON_TONE[status];
  return <Badge tone={tone} label={t().status[status]} pulse={tone === "progress"} />;
}

export function JobStatusBadge({ status }: { status: JobStatus }) {
  return <Badge tone={JOB_TONE[status]} label={t().jobStatus[status]} pulse={status === "running"} />;
}

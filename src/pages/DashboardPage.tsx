import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { AudioLines, Plus } from "lucide-react";
import type { DashboardStats, JobSummary, SermonSummary } from "../../shared/types";
import { Button, ButtonLink } from "../components/ui/Button";
import { ProgressBar } from "../components/ui/ProgressBar";
import { JobStatusBadge, SermonStatusBadge } from "../components/ui/StatusBadge";
import { Spinner } from "../components/ui/Spinner";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { formatDuration, formatNumber, formatSermonDate, todayLong } from "../lib/format";
import { t } from "../i18n";

const POLL_MS = 15_000;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function DashboardPage() {
  const { user } = useAuth();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    try {
      setStats(await api<DashboardStats>("/dashboard/stats"));
      setError(false);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Rafraîchissement automatique uniquement quand un traitement est actif.
  useEffect(() => {
    if (!stats || stats.totals.activeJobs === 0) return;
    const id = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(id);
  }, [stats, load]);

  const firstName = (user?.displayName ?? "").split(" ")[0];

  return (
    <div>
      <header className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm text-slate">{capitalize(todayLong())}</p>
          <h1 className="mt-1.5 font-serif text-[34px] font-medium leading-tight tracking-[-0.015em] text-night-900">
            {t().dashboard.greeting}
            {firstName ? `, ${firstName}` : ""}
          </h1>
        </div>
        {user?.role !== "reader" && (
          <ButtonLink to="/enseignements/nouveau" size="lg" icon={<Plus size={18} aria-hidden="true" />}>
            {t().dashboard.newSermon}
          </ButtonLink>
        )}
      </header>

      {stats && stats.pendingRegistrations > 0 && (
        <Link
          to="/utilisateurs"
          className="signet mt-8 flex items-center justify-between gap-4 rounded-[var(--radius-card)] bg-white py-3.5 pl-6 pr-5 ring-1 ring-mist transition-colors hover:bg-paper"
        >
          <span className="text-night-900">
            {stats.pendingRegistrations === 1
              ? "1 demande d'accès attend votre validation."
              : `${stats.pendingRegistrations} demandes d'accès attendent votre validation.`}
          </span>
          <span className="shrink-0 text-sm font-medium text-night-700 underline underline-offset-4">Examiner</span>
        </Link>
      )}

      {error && !stats ? (
        <div className="mt-10 flex items-center justify-between gap-4 rounded-[var(--radius-card)] bg-danger-soft px-5 py-4 text-danger">
          <p>{t().dashboard.loadError}</p>
          <Button variant="secondary" size="sm" onClick={() => void load()}>
            {t().dashboard.retry}
          </Button>
        </div>
      ) : !stats ? (
        <div className="mt-16 flex justify-center">
          <Spinner />
        </div>
      ) : (
        <>
          <Registry stats={stats} />
          <div className="mt-12 grid gap-12 xl:grid-cols-[minmax(0,1fr)_340px]">
            <RecentSermons sermons={stats.recentSermons} />
            <aside className="flex flex-col gap-10">
              <Jobs jobs={stats.activeJobs} />
              <Usage used={stats.usageToday.aiNeurons} budget={stats.usageToday.dailyNeuronBudget} />
            </aside>
          </div>
        </>
      )}
    </div>
  );
}

/** Le « registre » : les quatre compteurs sur une seule ligne, comme l'en-tête d'un catalogue. */
function Registry({ stats }: { stats: DashboardStats }) {
  const items = [
    { value: stats.totals.sermons, label: t().dashboard.totals.sermons },
    { value: stats.totals.transcriptions, label: t().dashboard.totals.transcriptions },
    { value: stats.totals.pdfs, label: t().dashboard.totals.pdfs },
    { value: stats.totals.activeJobs, label: t().dashboard.totals.activeJobs },
  ];
  return (
    <dl className="mt-10 grid grid-cols-2 border-y border-mist sm:grid-cols-4">
      {items.map((it, i) => (
        <div
          key={it.label}
          className={`flex flex-col-reverse gap-1 px-1 py-6 sm:px-6 ${i > 0 ? "sm:border-l sm:border-mist" : "sm:pl-0"} ${
            i % 2 === 1 ? "border-l border-mist pl-5 sm:pl-6" : ""
          } ${i >= 2 ? "border-t border-mist sm:border-t-0" : ""}`}
        >
          <dt className="text-[13px] text-slate">{it.label}</dt>
          <dd className="font-serif text-[38px] font-light leading-none tabular-nums text-night-900">
            {formatNumber(it.value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function SectionTitle({ id, children, action }: { id: string; children: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-baseline justify-between gap-4">
      <h2 id={id} className="font-serif text-xl font-medium text-night-900">{children}</h2>
      {action}
    </div>
  );
}

function RecentSermons({ sermons }: { sermons: SermonSummary[] }) {
  return (
    <section aria-labelledby="recent-title">
      <SectionTitle
        id="recent-title"
        action={
          sermons.length > 0 ? (
            <Link to="/bibliotheque" className="whitespace-nowrap text-sm font-medium text-night-700 underline-offset-4 hover:underline">
              <span className="sm:hidden">{t().dashboard.seeAll}</span>
              <span className="hidden sm:inline">{t().dashboard.seeLibrary}</span>
            </Link>
          ) : undefined
        }
      >
        {t().dashboard.recentTitle}
      </SectionTitle>

      {sermons.length === 0 ? (
        <div className="rounded-[var(--radius-card)] border border-dashed border-slate-light/60 px-6 py-12 text-center">
          <AudioLines className="mx-auto text-gold" size={28} strokeWidth={1.5} aria-hidden="true" />
          <p className="mx-auto mt-4 max-w-sm text-slate">{t().dashboard.recentEmpty}</p>
          <ButtonLink to="/enseignements/nouveau" variant="secondary" className="mt-6">
            {t().dashboard.recentEmptyAction}
          </ButtonLink>
        </div>
      ) : (
        <ul className="divide-y divide-mist overflow-hidden rounded-[var(--radius-card)] border border-mist bg-white">
          {sermons.map((s) => (
            <li key={s.id}>
              <Link
                to={`/enseignements/${s.id}`}
                className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-4 px-5 py-4 transition-colors hover:bg-paper sm:grid-cols-[72px_minmax(0,1fr)_auto]"
              >
                <SermonDateBlock date={s.sermonDate} />
                <div className="min-w-0">
                  <p className="truncate font-serif text-[17px] font-medium text-night-900">{s.title}</p>
                  <p className="mt-0.5 truncate text-[13px] text-slate">
                    {s.preacher}
                    {s.church ? `, ${s.church}` : ""}
                    {s.duration ? ` — ${formatDuration(s.duration)}` : ""}
                  </p>
                </div>
                <div className="col-start-2 sm:col-start-auto">
                  <SermonStatusBadge status={s.status} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Date de l'enseignement présentée comme une cote de bibliothèque. */
function SermonDateBlock({ date }: { date: string }) {
  const full = formatSermonDate(date);
  const [y, m, d] = date.split("-").map(Number);
  const short = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).toLocaleDateString("fr-FR", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  return (
    <div className="text-center" title={full}>
      <p className="font-serif text-[26px] leading-none text-night-900">{d}</p>
      <p className="mt-1 whitespace-nowrap text-[11px] text-slate">{short}</p>
    </div>
  );
}

function Jobs({ jobs }: { jobs: JobSummary[] }) {
  return (
    <section aria-labelledby="jobs-title">
      <SectionTitle id="jobs-title">{t().dashboard.jobsTitle}</SectionTitle>
      {jobs.length === 0 ? (
        <p className="text-sm leading-relaxed text-slate">{t().dashboard.jobsEmpty}</p>
      ) : (
        <ul className="flex flex-col gap-5">
          {jobs.map((j) => (
            <li key={j.id}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-night-900">{j.sermonTitle}</p>
                  <p className="text-xs text-slate">{t().jobType[j.jobType]}</p>
                </div>
                <JobStatusBadge status={j.status} />
              </div>
              <div className="mt-2.5">
                <ProgressBar
                  value={j.progress}
                  label={`${t().jobType[j.jobType]} : ${Math.round(j.progress)} %`}
                  tone={j.status === "failed" ? "danger" : j.status === "paused_quota" ? "warning" : "night"}
                />
              </div>
              {j.errorMessage && <p className="mt-1.5 text-xs text-danger">{j.errorMessage}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Usage({ used, budget }: { used: number; budget: number }) {
  const pct = budget > 0 ? (used / budget) * 100 : 0;
  return (
    <section aria-labelledby="usage-title" className="rounded-[var(--radius-card)] bg-paper-dim px-5 py-5">
      <h2 id="usage-title" className="text-sm font-medium text-night-900">
        {t().dashboard.usageTitle}
      </h2>
      <p className="mt-3 font-serif text-2xl tabular-nums text-night-900">
        {formatNumber(used)}
        <span className="text-base text-slate"> / {formatNumber(budget)}</span>
      </p>
      <div className="mt-3">
        <ProgressBar value={pct} label={t().dashboard.usageTitle} tone={pct > 85 ? "warning" : "gold"} />
      </div>
      <p className="mt-3 text-xs leading-relaxed text-slate">{t().dashboard.usageHelp}</p>
    </section>
  );
}

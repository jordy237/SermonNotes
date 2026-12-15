import { Hono } from "hono";
import type { DashboardStats, JobSummary, SermonSummary } from "../../shared/types";
import type { AppContext } from "../env";
import { intVar, utcDay } from "../lib/http";

export const dashboardRoutes = new Hono<AppContext>();

interface SermonRow {
  id: string;
  title: string;
  preacher: string;
  sermon_date: string;
  church: string | null;
  event_context: string | null;
  duration: number | null;
  status: SermonSummary["status"];
  created_at: string;
}

interface JobRow {
  id: string;
  sermon_id: string;
  sermon_title: string;
  job_type: JobSummary["jobType"];
  status: JobSummary["status"];
  progress: number;
  error_message: string | null;
  updated_at: string;
}

export function mapSermon(r: SermonRow): SermonSummary {
  return {
    id: r.id,
    title: r.title,
    preacher: r.preacher,
    sermonDate: r.sermon_date,
    church: r.church,
    eventContext: r.event_context,
    duration: r.duration,
    status: r.status,
    createdAt: r.created_at,
  };
}

/**
 * Statistiques du tableau de bord. Un seul aller-retour D1 (batch) pour limiter la latence
 * et le nombre de requêtes (quota gratuit : 50 requêtes D1 par invocation).
 */
dashboardRoutes.get("/stats", async (c) => {
  const db = c.env.DB;
  const userId = c.get("user").id;
  const ACTIVE = "('pending','running','paused_quota')";

  const [totals, recent, jobs, usage, pending] = await db.batch([
    db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM sermons WHERE owner_id = ?1) AS sermons,
           (SELECT COUNT(*) FROM transcripts t JOIN sermons s ON s.id = t.sermon_id WHERE s.owner_id = ?1) AS transcriptions,
           (SELECT COUNT(*) FROM pdf_documents p JOIN sermons s ON s.id = p.sermon_id WHERE s.owner_id = ?1) AS pdfs,
           (SELECT COUNT(*) FROM jobs j JOIN sermons s ON s.id = j.sermon_id
              WHERE s.owner_id = ?1 AND j.status IN ${ACTIVE}) AS active_jobs`,
      )
      .bind(userId),
    db
      .prepare(
        `SELECT id, title, preacher, sermon_date, church, event_context, duration, status, created_at
           FROM sermons WHERE owner_id = ? ORDER BY created_at DESC LIMIT 6`,
      )
      .bind(userId),
    db
      .prepare(
        `SELECT j.id, j.sermon_id, s.title AS sermon_title, j.job_type,
                -- La transcription est pilotée par l'onglet : sans nouvelle depuis 3 min, il a été fermé.
                CASE WHEN j.status = 'running' AND j.updated_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 minutes')
                     THEN 'pending' ELSE j.status END AS status,
                j.progress,
                j.error_message, j.updated_at
           FROM jobs j JOIN sermons s ON s.id = j.sermon_id
          WHERE s.owner_id = ? AND (j.status IN ${ACTIVE}
                OR (j.status = 'failed' AND j.updated_at > datetime('now', '-7 days')))
          ORDER BY j.updated_at DESC LIMIT 8`,
      )
      .bind(userId),
    db.prepare("SELECT value FROM usage_counters WHERE day = ? AND metric = 'ai_neurons'").bind(utcDay()),
    db.prepare("SELECT COUNT(*) AS n FROM users WHERE approval_status = 'pending'"),
  ]);
  const isAdmin = c.get("user").role === "admin";

  const t = (totals!.results[0] ?? {}) as Record<string, number>;
  const stats: DashboardStats = {
    totals: {
      sermons: t.sermons ?? 0,
      transcriptions: t.transcriptions ?? 0,
      pdfs: t.pdfs ?? 0,
      activeJobs: t.active_jobs ?? 0,
    },
    recentSermons: (recent!.results as unknown as SermonRow[]).map(mapSermon),
    activeJobs: (jobs!.results as unknown as JobRow[]).map((j) => ({
      id: j.id,
      sermonId: j.sermon_id,
      sermonTitle: j.sermon_title,
      jobType: j.job_type,
      status: j.status,
      progress: j.progress,
      errorMessage: j.error_message,
      updatedAt: j.updated_at,
    })),
    usageToday: {
      aiNeurons: ((usage!.results[0] as { value?: number } | undefined)?.value ?? 0),
      dailyNeuronBudget: intVar(c.env.DAILY_NEURON_BUDGET, 9000),
    },
    pendingRegistrations: isAdmin ? ((pending!.results[0] as { n: number }).n ?? 0) : 0,
  };
  return c.json(stats);
});

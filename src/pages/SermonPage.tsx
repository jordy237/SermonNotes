import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { ArrowLeft, CheckCircle2, ExternalLink, Trash2 } from "lucide-react";
import { LANGUAGES } from "../../shared/sermon";
import type { SermonDetail, TranscriptSegmentDto } from "../../shared/types";
import { Button } from "../components/ui/Button";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { SermonStatusBadge } from "../components/ui/StatusBadge";
import { Spinner } from "../components/ui/Spinner";
import { api, ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { formatDuration, formatSermonDate, formatTimestamp } from "../lib/format";
import { formatBytes } from "../lib/media";
import { forgetSelectedFile } from "../lib/selected-files";
import { TranscriptionPanel } from "../components/TranscriptionPanel";

const SOURCE_LABEL = {
  file: "Enregistrement",
  pasted_text: "Transcription collée",
  caption_file: "Fichier de sous-titres",
} as const;

export function SermonPage() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [justCreated, setJustCreated] = useState(Boolean((location.state as { created?: boolean } | null)?.created));

  const [sermon, setSermon] = useState<SermonDetail | null>(null);
  const [segments, setSegments] = useState<TranscriptSegmentDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    try {
      const s = await api<SermonDetail>(`/sermons/${encodeURIComponent(id)}`);
      setSermon(s);
      if (s.transcript && s.transcript.segmentCount > 0) {
        const r = await api<{ segments: TranscriptSegmentDto[] }>(`/sermons/${encodeURIComponent(id)}/transcript`);
        setSegments(r.segments);
      }
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : "Impossible de charger l'enseignement.");
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onDelete() {
    setDeleting(true);
    try {
      await api(`/sermons/${encodeURIComponent(id)}`, { method: "DELETE" });
      forgetSelectedFile(id);
      navigate("/", { replace: true });
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : "La suppression a échoué.");
      setDeleting(false);
      setConfirmOpen(false);
    }
  }

  if (error && !sermon) {
    return (
      <div>
        <BackLink />
        <p className="mt-8 text-danger">{error}</p>
      </div>
    );
  }
  if (!sermon) {
    return (
      <div className="flex justify-center py-20">
        <Spinner />
      </div>
    );
  }

  const canEdit = user?.role === "admin" || user?.role === "editor";
  const language = LANGUAGES.find((l) => l.code === sermon.language)?.label ?? sermon.language;
  const rec = sermon.recording;
  const byline = [sermon.preacher, sermon.church].filter(Boolean).join(", ");

  return (
    <article>
      <BackLink />

      {justCreated && (
        <p role="status" className="mt-6 flex w-fit items-center gap-2 rounded-[var(--radius-control)] bg-success-soft px-3.5 py-2 text-sm text-success">
          <CheckCircle2 size={16} aria-hidden="true" /> Enseignement créé.
        </p>
      )}

      <header className="mt-6 max-w-3xl">
        <div className="flex flex-wrap items-center gap-3">
          <SermonStatusBadge status={sermon.status} />
          {sermon.eventContext && <span className="text-sm text-slate">{sermon.eventContext}</span>}
        </div>
        <h1 className="mt-3 font-serif text-[36px] font-medium leading-[1.15] tracking-[-0.015em] text-night-900">
          {sermon.title}
        </h1>
        {sermon.subtitle && <p className="mt-2 font-serif text-lg text-slate">{sermon.subtitle}</p>}
        <p className="mt-4 text-[15px] text-night-800">
          {byline} — {formatSermonDate(sermon.sermonDate)}
        </p>
      </header>

      <div className="mt-10 grid gap-12 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          {rec?.sourceType === "file" && ["uploaded", "transcribing", "failed"].includes(sermon.status) ? (
            <TranscriptionPanel
              sermon={sermon}
              onStarted={() => {
                setJustCreated(false);
                setSermon((s) => (s ? { ...s, status: "transcribing" } : s));
              }}
              onCompleted={() => void load()}
            />
          ) : (
            <NextStep sermon={sermon} />
          )}

          {sermon.description && (
            <p className="mt-10 max-w-[68ch] leading-relaxed text-night-800">{sermon.description}</p>
          )}

          <section aria-labelledby="transcript-title" className="mt-12">
            <div className="flex items-baseline justify-between gap-4">
              <h2 id="transcript-title" className="font-serif text-xl font-medium text-night-900">
                Transcription
              </h2>
              {sermon.transcript && (
                <p className="text-sm text-slate">
                  {sermon.transcript.wordCount.toLocaleString("fr-FR")} mots,{" "}
                  {sermon.transcript.source === "imported" ? "importée" : "Whisper"}
                </p>
              )}
            </div>
            {!segments || segments.length === 0 ? (
              <p className="mt-4 text-slate">La transcription apparaîtra ici une fois réalisée.</p>
            ) : (
              <ol className="mt-5 flex flex-col">
                {segments.map((s) => (
                  <li key={s.index} className="grid grid-cols-[64px_minmax(0,1fr)] gap-4 border-t border-mist py-3.5 first:border-t-0">
                    <span className="pt-0.5 text-right text-[13px] tabular-nums text-slate-light">
                      {sermon.duration ? formatTimestamp(s.start) : ""}
                    </span>
                    <p className="max-w-[68ch] font-serif text-[16px] leading-[1.7] text-night-900">{s.text}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        <aside className="flex flex-col gap-10">
          <section aria-labelledby="facts-title">
            <h2 id="facts-title" className="sr-only">
              Informations
            </h2>
            <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm">
              <dt className="text-slate">Durée</dt>
              <dd>{formatDuration(sermon.duration)}</dd>
              <dt className="text-slate">Langue</dt>
              <dd>{language}</dd>
              {sermon.mainBibleReference && (
                <>
                  <dt className="text-slate">Verset</dt>
                  <dd className="font-serif">{sermon.mainBibleReference}</dd>
                </>
              )}
              {sermon.mainTheme && (
                <>
                  <dt className="text-slate">Thème</dt>
                  <dd>{sermon.mainTheme}</dd>
                </>
              )}
              {rec && (
                <>
                  <dt className="text-slate">Source</dt>
                  <dd className="min-w-0">
                    {SOURCE_LABEL[rec.sourceType]}
                    {rec.fileName && <span className="block truncate text-slate" title={rec.fileName}>{rec.fileName}</span>}
                    {rec.fileSize ? <span className="block text-slate">{formatBytes(rec.fileSize)}</span> : null}
                  </dd>
                </>
              )}
              {rec?.sourceUrl && (
                <>
                  <dt className="text-slate">Vidéo</dt>
                  <dd>
                    <a href={rec.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-night-700 underline underline-offset-4">
                      Ouvrir <ExternalLink size={13} aria-hidden="true" />
                    </a>
                  </dd>
                </>
              )}
              <dt className="text-slate">Créé le</dt>
              <dd>{new Date(sermon.createdAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}</dd>
            </dl>
          </section>

          {canEdit && (
            <div className="border-t border-mist pt-6">
              <Button variant="ghost" size="sm" className="text-danger! hover:bg-danger-soft!" icon={<Trash2 size={15} aria-hidden="true" />} onClick={() => setConfirmOpen(true)}>
                Supprimer l'enseignement
              </Button>
              {error && <p className="mt-2 text-sm text-danger">{error}</p>}
            </div>
          )}
        </aside>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Supprimer cet enseignement ?"
        confirmLabel="Supprimer"
        busy={deleting}
        onConfirm={() => void onDelete()}
        onCancel={() => setConfirmOpen(false)}
      >
        « {sermon.title} » sera supprimé avec sa transcription, ses chapitres et ses notes. Cette action est
        définitive. Votre fichier d'origine, sur votre ordinateur, n'est pas touché.
      </ConfirmDialog>
    </article>
  );
}

function BackLink() {
  return (
    <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate hover:text-night-900">
      <ArrowLeft size={15} aria-hidden="true" /> Tableau de bord
    </Link>
  );
}

/** Indique toujours à l'utilisateur où il en est et ce qui vient ensuite. */
function NextStep({ sermon }: { sermon: SermonDetail }) {
  let title: string;
  let body: string;
  if (sermon.status === "transcribed") {
    title = "Transcription prête";
    body = "Prochaine étape : la structuration par l'IA (chapitres, références bibliques, synthèse), qui arrive avec la phase 4.";
  } else {
    return null;
  }
  return (
    <div className="signet rounded-[var(--radius-card)] bg-white py-4 pl-6 pr-5 ring-1 ring-mist">
      <p className="font-medium text-night-900">{title}</p>
      <p className="mt-1 text-sm leading-relaxed text-slate">{body}</p>
    </div>
  );
}

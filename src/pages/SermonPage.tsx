import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { ArrowLeft, CheckCircle2, ExternalLink, FileDown, Pencil, Trash2 } from "lucide-react";
import { LANGUAGES } from "../../shared/sermon";
import type { AnalysisState, SermonDetail, TranscriptSegmentDto } from "../../shared/types";
import { Button, ButtonLink } from "../components/ui/Button";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { SermonStatusBadge } from "../components/ui/StatusBadge";
import { Spinner } from "../components/ui/Spinner";
import { api, ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { formatDuration, formatSermonDate, formatTimestamp } from "../lib/format";
import { formatBytes } from "../lib/media";
import { forgetSelectedFile } from "../lib/selected-files";
import { TranscriptionPanel } from "../components/TranscriptionPanel";
import { AnalysisPanel } from "../components/AnalysisPanel";
import { StructureView } from "../components/StructureView";
import { PdfDialog } from "../components/document/PdfDialog";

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
  const [analysis, setAnalysis] = useState<AnalysisState | null>(null);
  // Liens depuis la bibliothèque : ?vue=transcription ouvre l'onglet, ?pdf=1 la fenêtre PDF.
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<"structure" | "transcript">(
    searchParams.get("vue") === "transcription" ? "transcript" : "structure",
  );
  const [pdfOpen, setPdfOpen] = useState(false);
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
        setAnalysis(await api<AnalysisState>(`/sermons/${encodeURIComponent(id)}/analysis`));
      }
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : "Impossible de charger l'enseignement.");
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const wantsPdf = searchParams.get("pdf") === "1";
  useEffect(() => {
    if (!wantsPdf || !sermon || !analysis) return;
    if (analysis.structure) setPdfOpen(true);
    setSearchParams((p) => {
      const n = new URLSearchParams(p);
      n.delete("pdf");
      return n;
    }, { replace: true, state: location.state });
  }, [wantsPdf, sermon, analysis, setSearchParams, location.state]);

  async function onDelete() {
    setDeleting(true);
    try {
      await api(`/sermons/${encodeURIComponent(id)}`, { method: "DELETE" });
      forgetSelectedFile(id);
      const back = (location.state as { back?: string } | null)?.back;
      navigate(typeof back === "string" && back.startsWith("/bibliotheque") ? back : "/", { replace: true });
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
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <h1 className="font-serif text-[36px] font-medium leading-[1.15] tracking-[-0.015em] text-night-900">{sermon.title}</h1>
          {canEdit && sermon.transcript && !["transcribing", "analyzing"].includes(sermon.status) && (
            <ButtonLink to={`/enseignements/${sermon.id}/editer`} variant="secondary" icon={<Pencil size={16} aria-hidden="true" />}>
              Modifier
            </ButtonLink>
          )}
        </div>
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
          ) : analysis ? (
            <AnalysisPanel
              sermonId={sermon.id}
              state={analysis}
              canEdit={canEdit}
              onStarted={() => {
                setJustCreated(false);
                setSermon((s) => (s ? { ...s, status: "analyzing" } : s));
              }}
              onFinished={() => {
                setTab("structure");
                void load();
              }}
            />
          ) : null}

          {sermon.description && (
            <p className="mt-10 max-w-[68ch] leading-relaxed text-night-800">{sermon.description}</p>
          )}

          {analysis?.structure && (
            <div role="tablist" aria-label="Contenu de l'enseignement" className="mt-12 flex gap-6 border-b border-mist">
              {(
                [
                  ["structure", "Structure"],
                  ["transcript", "Transcription"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  role="tab"
                  type="button"
                  id={`tab-${value}`}
                  aria-selected={tab === value}
                  aria-controls={`panel-${value}`}
                  onClick={() => setTab(value)}
                  className={`-mb-px border-b-2 pb-2.5 font-serif text-lg transition-colors ${
                    tab === value ? "border-gold text-night-900" : "border-transparent text-slate hover:text-night-900"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {analysis?.structure && tab === "structure" ? (
            <div role="tabpanel" id="panel-structure" aria-labelledby="tab-structure" className="mt-8">
              <StructureView structure={analysis.structure} currentTitle={sermon.title} />
            </div>
          ) : (
            <section
              aria-labelledby="transcript-title"
              id="panel-transcript"
              role={analysis?.structure ? "tabpanel" : undefined}
              className={analysis?.structure ? "mt-8" : "mt-12"}
            >
              <div className="flex items-baseline justify-between gap-4">
                <h2 id="transcript-title" className={analysis?.structure ? "sr-only" : "font-serif text-xl font-medium text-night-900"}>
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
          )}
        </div>

        <aside className="flex flex-col gap-10">
          {analysis?.structure && canEdit && !["transcribing", "analyzing"].includes(sermon.status) && (
            <section aria-labelledby="pdf-section-title" className="rounded-[var(--radius-card)] bg-night-900 px-5 py-5 text-paper">
              <h2 id="pdf-section-title" className="font-serif text-lg">
                Document PDF
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-paper/70">
                {sermon.lastPdf
                  ? `Dernier téléchargé le ${new Date(sermon.lastPdf.createdAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}${sermon.lastPdf.pageCount ? `, ${sermon.lastPdf.pageCount} pages` : ""}.`
                  : "Couverture, sommaire, chapitres et conclusion, prêts à imprimer ou à partager."}
              </p>
              <button
                type="button"
                onClick={() => setPdfOpen(true)}
                className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-[var(--radius-control)] bg-gold-light text-sm font-medium text-night-900 transition-colors hover:bg-gold-soft"
              >
                <FileDown size={16} aria-hidden="true" /> Créer le PDF
              </button>
            </section>
          )}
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

      <PdfDialog
        open={pdfOpen}
        onClose={() => setPdfOpen(false)}
        sermon={sermon}
        structure={analysis?.structure ?? null}
        segments={segments}
        onDownloaded={() => void load()}
      />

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

/** Retour vers la bibliothèque (avec la recherche en cours) si l'on vient de là. */
function BackLink() {
  const back = (useLocation().state as { back?: string } | null)?.back;
  const toLibrary = typeof back === "string" && back.startsWith("/bibliotheque");
  return (
    <Link to={toLibrary ? back : "/"} className="inline-flex items-center gap-1.5 text-sm font-medium text-slate hover:text-night-900">
      <ArrowLeft size={15} aria-hidden="true" /> {toLibrary ? "Bibliothèque" : "Tableau de bord"}
    </Link>
  );
}

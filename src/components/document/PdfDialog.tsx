// Création du PDF : choix de la version, génération dans le navigateur, prévisualisation du
// fichier réel, téléchargement. Le PDF n'est pas stocké en ligne : il est recréé à la demande.
import { useEffect, useRef, useState } from "react";
import { Download, FileText, X } from "lucide-react";
import type { SermonDetail, SermonStructure, TranscriptSegmentDto } from "../../../shared/types";
import { api } from "../../lib/api";
import { buildDocument } from "../../lib/document";
import { Button } from "../ui/Button";
import { Spinner } from "../ui/Spinner";

type Variant = "study" | "study_with_transcript";

interface Props {
  open: boolean;
  onClose: () => void;
  sermon: SermonDetail;
  structure: SermonStructure | null;
  /** Chargés à la demande si non fournis. */
  segments?: TranscriptSegmentDto[] | null;
  onDownloaded?: () => void;
}

export function PdfDialog({ open, onClose, sermon, structure, segments, onDownloaded }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [variant, setVariant] = useState<Variant>("study");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ url: string; name: string; pages: number; size: number; variant: Variant } | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  // Libère la mémoire du fichier précédent.
  useEffect(() => () => {
    if (result) URL.revokeObjectURL(result.url);
  }, [result]);

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      let segs = segments ?? null;
      if (variant === "study_with_transcript" && !segs) {
        segs = (await api<{ segments: TranscriptSegmentDto[] }>(`/sermons/${encodeURIComponent(sermon.id)}/transcript`)).segments;
      }
      const doc = buildDocument(sermon, structure, segs, { includeTranscript: variant === "study_with_transcript" });
      // La bibliothèque PDF (~1 Mo) n'est chargée qu'ici.
      const { buildPdf, pdfFileName } = await import("../../lib/pdf/buildPdf");
      const { blob, pageCount } = await buildPdf(doc);
      setResult({
        url: URL.createObjectURL(blob),
        name: pdfFileName(sermon.title, sermon.sermonDate, variant === "study_with_transcript"),
        pages: pageCount,
        size: blob.size,
        variant,
      });
    } catch (e) {
      console.error(e);
      setError("La création du PDF a échoué. Réessayez ; si le problème persiste, utilisez Chrome ou Edge à jour.");
    } finally {
      setBusy(false);
    }
  }

  function close() {
    setResult(null);
    setError(null);
    onClose();
  }

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      aria-labelledby="pdf-title"
      className="m-auto h-[min(92dvh,900px)] w-[min(96vw,1000px)] max-w-none overflow-hidden rounded-[var(--radius-card)] bg-paper p-0 text-night-900 shadow-2xl backdrop:bg-night-950/55"
    >
      <div className="flex h-full flex-col">
        <header className="flex items-center justify-between gap-4 border-b border-mist bg-white px-6 py-4">
          <h2 id="pdf-title" className="font-serif text-xl font-medium">
            Document PDF
          </h2>
          <Button variant="ghost" size="sm" aria-label="Fermer" onClick={close} disabled={busy} icon={<X size={18} aria-hidden="true" />} />
        </header>

        {!result ? (
          <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-10">
            <div className="w-full max-w-lg">
              <fieldset>
                <legend className="font-serif text-lg font-medium">Version du document</legend>
                <div className="mt-4 flex flex-col gap-3">
                  {(
                    [
                      ["study", "Étude structurée", "Couverture, sommaire, introduction, chapitres et conclusion."],
                      ["study_with_transcript", "Étude et transcription intégrale", "La même étude, suivie de toute la transcription en annexe, avec le minutage."],
                    ] as const
                  ).map(([value, title, desc]) => (
                    <label
                      key={value}
                      className={`flex cursor-pointer gap-3 rounded-[var(--radius-card)] border bg-white px-4 py-3.5 transition-colors ${
                        variant === value ? "border-gold ring-2 ring-gold/30" : "border-mist hover:border-slate-light"
                      }`}
                    >
                      <input type="radio" name="variant" value={value} checked={variant === value} onChange={() => setVariant(value)} className="mt-1 accent-[var(--color-night-800)]" />
                      <span>
                        <span className="block font-medium">{title}</span>
                        <span className="block text-sm text-slate">{desc}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {!structure?.chapters.length && (
                <p className="mt-5 rounded-[var(--radius-control)] bg-warning-soft px-3.5 py-2.5 text-sm text-warning">
                  Cet enseignement n'a pas encore de chapitres : le PDF ne contiendra que la couverture{variant === "study_with_transcript" ? " et la transcription" : ""}.
                </p>
              )}
              {error && (
                <p role="alert" className="mt-5 rounded-[var(--radius-control)] bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
                  {error}
                </p>
              )}
              <Button size="lg" className="mt-6 w-full" disabled={busy} onClick={() => void generate()} icon={busy ? undefined : <FileText size={18} aria-hidden="true" />}>
                {busy ? "Création du PDF…" : "Créer le PDF"}
              </Button>
              {busy && (
                <div className="mt-4 flex justify-center">
                  <Spinner label="Mise en page en cours, quelques secondes…" />
                </div>
              )}
              <p className="mt-6 text-center text-xs leading-relaxed text-slate">
                Le PDF est créé sur votre ordinateur et n'est pas conservé en ligne : vous pourrez toujours le recréer, avec vos
                dernières corrections.
              </p>
            </div>
          </div>
        ) : (
          <>
            <iframe title="Aperçu du PDF" src={`${result.url}#view=FitH`} className="min-h-0 flex-1 bg-[#525659]" />
            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-mist bg-white px-6 py-3.5">
              <p className="text-sm text-slate">
                {result.pages} pages, {(result.size / 1024 / 1024).toFixed(1).replace(".", ",")} Mo
              </p>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setResult(null)}>
                  Autre version
                </Button>
                <a
                  href={result.url}
                  download={result.name}
                  onClick={() => {
                    void api(`/sermons/${encodeURIComponent(sermon.id)}/pdfs`, {
                      method: "POST",
                      json: { documentType: result.variant, pageCount: result.pages || null, fileSize: result.size },
                    })
                      .then(() => onDownloaded?.())
                      .catch(() => undefined);
                  }}
                  className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-control)] bg-night-900 px-4 text-sm font-medium text-paper hover:bg-night-800"
                >
                  <Download size={16} aria-hidden="true" /> Télécharger
                </a>
              </div>
            </footer>
          </>
        )}
      </div>
    </dialog>
  );
}

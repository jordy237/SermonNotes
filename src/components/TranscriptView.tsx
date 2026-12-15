// Transcription d'un enseignement : lecture, vérification à l'écoute et correction sur place.
// L'enregistrement n'est jamais envoyé ni stocké : on écoute le fichier d'origine, choisi sur
// l'ordinateur (vérifié par son empreinte), directement dans le navigateur.
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, Headphones, Pause, Pencil, Play, RotateCcw } from "lucide-react";
import { REVIEW_REASONS } from "../../shared/whisper-quality";
import type { SermonDetail, TranscriptSegmentDto } from "../../shared/types";
import { api, ApiRequestError } from "../lib/api";
import { formatTimestamp } from "../lib/format";
import { quickFingerprint } from "../lib/media";
import { getSelectedFile, rememberSelectedFile } from "../lib/selected-files";
import { Button } from "./ui/Button";
import { ConfirmDialog } from "./ui/ConfirmDialog";

interface Props {
  sermon: SermonDetail;
  segments: TranscriptSegmentDto[];
  canEdit: boolean;
  onSegmentChange: (seg: TranscriptSegmentDto) => void;
  onReset: () => void;
}

export function TranscriptView({ sermon, segments, canEdit, onSegmentChange, onReset }: Props) {
  const rec = sermon.recording;
  const fromFile = rec?.sourceType === "file";
  const [file, setFile] = useState<File | null>(() => getSelectedFile(sermon.id) ?? null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [playing, setPlaying] = useState<number | null>(null);
  const [onlyReview, setOnlyReview] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [rowError, setRowError] = useState<{ index: number; message: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const stopAt = useRef<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  const toReview = segments.filter((s) => s.review.length > 0);
  const shown = onlyReview ? toReview : segments;
  const canReset = canEdit && fromFile && ["transcribed", "structured", "ready", "failed"].includes(sermon.status);

  async function chooseFile(f: File | undefined) {
    if (!f) return;
    setFileError(null);
    setChecking(true);
    try {
      if (rec?.fingerprint && (await quickFingerprint(f)) !== rec.fingerprint) {
        setFileError(`Ce n'est pas le fichier de cet enseignement (« ${rec.fileName ?? "fichier d'origine"} »).`);
        return;
      }
      rememberSelectedFile(sermon.id, f);
      setFile(f);
    } finally {
      setChecking(false);
    }
  }

  function toggle(seg: TranscriptSegmentDto) {
    const a = audio.current;
    if (!a) return;
    if (playing === seg.index) {
      a.pause();
      setPlaying(null);
      return;
    }
    // Une seconde avant le passage : on entend la fin de la phrase précédente.
    a.currentTime = Math.max(0, seg.start - 1);
    stopAt.current = seg.end + 0.5;
    setPlaying(seg.index);
    void a.play().catch(() => setPlaying(null));
  }

  async function patch(seg: TranscriptSegmentDto, body: { text?: string | null; verified?: true }) {
    setSaving(true);
    setRowError(null);
    try {
      const r = await api<TranscriptSegmentDto>(
        `/sermons/${encodeURIComponent(sermon.id)}/transcript/segments/${seg.index}`,
        { method: "PATCH", json: body },
      );
      onSegmentChange({ ...seg, text: r.text, edited: r.edited, original: r.original ?? seg.original, review: [] });
      setEditing(null);
    } catch (e) {
      setRowError({ index: seg.index, message: e instanceof ApiRequestError ? e.message : "L'enregistrement a échoué." });
    } finally {
      setSaving(false);
    }
  }

  async function reset() {
    setResetting(true);
    setResetError(null);
    try {
      await api(`/sermons/${encodeURIComponent(sermon.id)}/transcription/reset`, { method: "POST", json: {} });
      setConfirmReset(false);
      onReset();
    } catch (e) {
      setResetError(e instanceof ApiRequestError ? e.message : "La transcription n'a pas pu être réinitialisée.");
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="mt-5">
      {/* Écoute et vérification */}
      {(fromFile || toReview.length > 0) && (
        <div className="mb-5 flex flex-col gap-3 rounded-[var(--radius-card)] bg-paper-dim px-4 py-3.5 text-sm sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            {toReview.length > 0 ? (
              <p className="flex items-center gap-2 font-medium text-night-900">
                <AlertTriangle size={16} className="text-warning" aria-hidden="true" />
                {toReview.length === 1 ? "1 passage à vérifier à l'écoute" : `${toReview.length} passages à vérifier à l'écoute`}
              </p>
            ) : (
              <p className="text-night-800">Comparez le texte à l'enregistrement en écoutant chaque passage.</p>
            )}
            {fromFile && !file && (
              <p className="text-slate">
                Pour écouter, choisissez le fichier d'origine sur votre ordinateur ; il n'est pas envoyé.
              </p>
            )}
            {fileError && <p className="text-danger">{fileError}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {toReview.length > 0 && (
              <label className="inline-flex items-center gap-2 text-night-800">
                <input type="checkbox" checked={onlyReview} onChange={(e) => setOnlyReview(e.target.checked)} className="h-4 w-4 accent-night-900" />
                Seulement ceux-ci
              </label>
            )}
            {fromFile && !file && (
              <>
                <Button variant="secondary" size="sm" icon={<Headphones size={15} aria-hidden="true" />} onClick={() => fileInput.current?.click()} disabled={checking}>
                  {checking ? "Vérification…" : "Choisir le fichier"}
                </Button>
                <input ref={fileInput} type="file" accept=".mp4,.m4a,.mp3,.wav,video/mp4,audio/*" className="sr-only" onChange={(e) => void chooseFile(e.target.files?.[0])} />
              </>
            )}
          </div>
        </div>
      )}
      {url && (
        <audio
          ref={audio}
          src={url}
          preload="metadata"
          onTimeUpdate={(e) => {
            if (stopAt.current !== null && e.currentTarget.currentTime >= stopAt.current) {
              e.currentTarget.pause();
              stopAt.current = null;
              setPlaying(null);
            }
          }}
          onPause={() => setPlaying(null)}
          className="hidden"
        />
      )}

      <ol className="flex flex-col">
        {shown.map((s) => {
          const flagged = s.review.length > 0;
          return (
            <li
              key={s.index}
              className={`grid grid-cols-[64px_minmax(0,1fr)] gap-4 border-t border-mist py-3.5 first:border-t-0 ${flagged ? "bg-warning-soft/40 -mx-3 px-3" : ""}`}
            >
              <div className="flex flex-col items-end gap-1.5 pt-0.5">
                <span className="text-[13px] tabular-nums text-slate-light">{sermon.duration ? formatTimestamp(s.start) : ""}</span>
                {url && (
                  <button
                    type="button"
                    onClick={() => toggle(s)}
                    aria-label={`${playing === s.index ? "Arrêter" : "Écouter"} le passage de ${formatTimestamp(s.start)}`}
                    className={`grid h-8 w-8 place-items-center rounded-full transition-colors ${
                      playing === s.index ? "bg-night-900 text-paper" : "text-night-700 hover:bg-paper-dim"
                    }`}
                  >
                    {playing === s.index ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                  </button>
                )}
              </div>
              <div className="min-w-0">
                {flagged && (
                  <p className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-warning">
                    <span className="inline-flex items-center gap-1 font-medium">
                      <AlertTriangle size={13} aria-hidden="true" /> À vérifier
                    </span>
                    <span className="text-night-700">{s.review.map((r) => REVIEW_REASONS[r]).join(" ; ")}</span>
                  </p>
                )}
                {editing === s.index ? (
                  <div className="flex flex-col gap-2">
                    <label htmlFor={`seg-${s.index}`} className="sr-only">Texte du passage de {formatTimestamp(s.start)}</label>
                    <textarea
                      id={`seg-${s.index}`}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      rows={Math.min(10, Math.max(3, Math.ceil(draft.length / 80)))}
                      className="w-full max-w-[68ch] rounded-[var(--radius-control)] border border-mist bg-white px-3 py-2 font-serif text-[16px] leading-[1.6] text-night-900 focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/40"
                      autoFocus
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <Button size="sm" onClick={() => void patch(s, { text: draft })} disabled={saving}>
                        {saving ? "Enregistrement…" : "Enregistrer"}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(null)} disabled={saving}>Annuler</Button>
                      {s.edited && (
                        <Button size="sm" variant="ghost" onClick={() => void patch(s, { text: null })} disabled={saving}>
                          Revenir au texte de Whisper
                        </Button>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="max-w-[68ch] font-serif text-[16px] leading-[1.7] text-night-900">
                    {s.text}
                    {s.edited && <span className="ml-2 align-middle font-sans text-[11.5px] text-slate">corrigé</span>}
                  </p>
                )}
                {canEdit && editing !== s.index && (
                  <div className="mt-1.5 flex flex-wrap gap-3 text-[13px]">
                    <button
                      type="button"
                      onClick={() => {
                        setDraft(s.text);
                        setEditing(s.index);
                      }}
                      className="inline-flex items-center gap-1 font-medium text-night-700 hover:text-night-900"
                    >
                      <Pencil size={13} aria-hidden="true" /> Corriger
                    </button>
                    {flagged && (
                      <button
                        type="button"
                        onClick={() => void patch(s, { verified: true })}
                        disabled={saving}
                        className="inline-flex items-center gap-1 font-medium text-success hover:underline"
                      >
                        <Check size={13} aria-hidden="true" /> C'est fidèle
                      </button>
                    )}
                  </div>
                )}
                {rowError?.index === s.index && <p className="mt-1 text-[13px] text-danger">{rowError.message}</p>}
              </div>
            </li>
          );
        })}
      </ol>

      {canReset && (
        <div className="mt-8 border-t border-mist pt-5">
          <Button variant="ghost" size="sm" icon={<RotateCcw size={15} aria-hidden="true" />} onClick={() => setConfirmReset(true)}>
            Refaire la transcription
          </Button>
          <p className="mt-1 max-w-xl text-[13px] text-slate">
            Utile si le résultat n'est pas fidèle, ou après une amélioration de SermonNotes. Le même fichier vous sera demandé.
          </p>
        </div>
      )}

      <ConfirmDialog
        open={confirmReset}
        title="Refaire la transcription ?"
        confirmLabel="Refaire la transcription"
        busyLabel="Réinitialisation…"
        busy={resetting}
        onConfirm={() => void reset()}
        onCancel={() => {
          setConfirmReset(false);
          setResetError(null);
        }}
      >
        La transcription actuelle sera remplacée, avec vos corrections, ainsi que la structure (chapitres,
        références, introduction et conclusion), qui devra être refaite. Les informations de l'enseignement
        sont conservées. Coût : environ {Math.round(((sermon.duration ?? 0) / 60) * 46.63).toLocaleString("fr-FR")} neurones
        du quota quotidien.
        {resetError && <span className="mt-2 block text-danger">{resetError}</span>}
      </ConfirmDialog>
    </div>
  );
}

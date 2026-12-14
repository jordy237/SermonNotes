import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { FileAudio, FileText, Upload, X } from "lucide-react";
import { EVENT_CONTEXTS, LANGUAGES, MAX_TRANSCRIPT_CHARS, sermonMetadataSchema } from "../../shared/sermon";
import { parseTranscript } from "../../shared/transcript-import";
import type { AppConfig, CreateSermonResponse } from "../../shared/types";
import { Button } from "../components/ui/Button";
import { Field } from "../components/ui/Field";
import { SelectField, TextAreaField } from "../components/ui/FormControls";
import { Spinner } from "../components/ui/Spinner";
import { api, ApiRequestError } from "../lib/api";
import { formatDuration, formatNumber } from "../lib/format";
import { analyzeMedia, formatBytes, MediaError, type AnalyzedMedia } from "../lib/media";
import { rememberSelectedFile } from "../lib/selected-files";
import { t } from "../i18n";

type SourceMode = "file" | "text";

interface Meta {
  title: string;
  preacher: string;
  sermonDate: string;
  church: string;
  eventContext: string;
  subtitle: string;
  mainTheme: string;
  mainBibleReference: string;
  description: string;
  language: string;
}

const EMPTY_META: Meta = {
  title: "",
  preacher: "",
  sermonDate: "",
  church: "",
  eventContext: "",
  subtitle: "",
  mainTheme: "",
  mainBibleReference: "",
  description: "",
  language: "fr",
};

const FORMAT_LABEL = {
  youtube: "transcription YouTube",
  srt: "sous-titres SRT",
  vtt: "sous-titres WebVTT",
  plain: "texte sans timestamps",
} as const;

export function NewSermonPage() {
  const navigate = useNavigate();
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [meta, setMeta] = useState<Meta>(EMPTY_META);
  const [errors, setErrors] = useState<Partial<Record<keyof Meta, string>>>({});
  const [mode, setMode] = useState<SourceMode>("file");

  const [media, setMedia] = useState<AnalyzedMedia | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  const [text, setText] = useState("");
  const [textFileName, setTextFileName] = useState<string | null>(null);
  const [sourceUrl, setSourceUrl] = useState("");
  const captionInput = useRef<HTMLInputElement>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [duplicateOf, setDuplicateOf] = useState<string | null>(null);

  useEffect(() => {
    api<AppConfig>("/config")
      .then((c) => {
        setConfig(c);
        setMeta((m) => ({ ...m, language: c.defaultLanguage }));
      })
      .catch(() => setConfig({ maxFileMb: 4096, defaultLanguage: "fr" }));
  }, []);

  // Aperçu immédiat de la transcription collée (le serveur refait l'analyse).
  const preview = useMemo(() => (text.trim().length >= 20 ? parseTranscript(text) : null), [text]);
  const wordCount = useMemo(() => (preview ? (preview.fullText.match(/\S+/g) ?? []).length : 0), [preview]);

  const set = (k: keyof Meta) => (e: { target: { value: string } }) => {
    setMeta((m) => ({ ...m, [k]: e.target.value }));
    if (errors[k]) setErrors((er) => ({ ...er, [k]: undefined }));
  };

  async function pickMedia(file: File | undefined) {
    if (!file || !config) return;
    setMedia(null);
    setMediaError(null);
    setDuplicateOf(null);
    setAnalyzing(true);
    try {
      setMedia(await analyzeMedia(file, config.maxFileMb));
    } catch (e) {
      setMediaError(e instanceof MediaError ? e.message : "Impossible de lire ce fichier.");
    } finally {
      setAnalyzing(false);
    }
  }

  async function pickCaptionFile(file: File | undefined) {
    if (!file) return;
    if (!/\.(srt|vtt|txt)$/i.test(file.name)) {
      setSubmitError("Choisissez un fichier .srt, .vtt ou .txt.");
      return;
    }
    if (file.size > MAX_TRANSCRIPT_CHARS * 2) {
      setSubmitError("Ce fichier de transcription est trop volumineux.");
      return;
    }
    setSubmitError(null);
    setText(await file.text());
    setTextFileName(file.name);
  }

  async function onSubmit(e: FormEvent, allowDuplicate = false) {
    e.preventDefault();
    setSubmitError(null);
    const parsed = sermonMetadataSchema.safeParse(meta);
    if (!parsed.success) {
      const errs: Partial<Record<keyof Meta, string>> = {};
      for (const issue of parsed.error.issues) {
        const k = issue.path[0] as keyof Meta;
        if (!errs[k]) errs[k] = issue.message;
      }
      setErrors(errs);
      document.getElementById(`f-${Object.keys(errs)[0]}`)?.focus();
      return;
    }

    let source;
    if (mode === "file") {
      if (!media) {
        setSubmitError("Choisissez l'enregistrement à transcrire.");
        return;
      }
      source = {
        type: "file" as const,
        fileName: media.file.name,
        fileType: media.mimeType,
        fileSize: media.file.size,
        duration: media.duration,
        fingerprint: media.fingerprint,
        sourceUrl: sourceUrl.trim() || null,
      };
    } else {
      if (!preview || preview.segments.length === 0) {
        setSubmitError("Collez une transcription ou choisissez un fichier de sous-titres.");
        return;
      }
      source = {
        type: textFileName ? ("caption_file" as const) : ("pasted_text" as const),
        text,
        fileName: textFileName,
        sourceUrl: sourceUrl.trim() || null,
      };
    }

    setSubmitting(true);
    try {
      const r = await api<CreateSermonResponse>("/sermons", {
        method: "POST",
        json: { metadata: meta, source, allowDuplicate },
      });
      if (mode === "file" && media) rememberSelectedFile(r.id, media.file);
      navigate(`/enseignements/${r.id}`, { state: { created: true } });
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === "duplicate_recording") {
        setDuplicateOf(String(err.details.existingSermonId ?? ""));
        setSubmitError(err.message);
      } else {
        setSubmitError(err instanceof ApiRequestError ? err.message : "Le serveur ne répond pas. Réessayez.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-3xl">
      <header className="mb-10">
        <h1 className="font-serif text-[32px] font-medium tracking-[-0.015em] text-night-900">{t().nav.newSermon}</h1>
        <p className="mt-2 text-slate">
          Renseignez l'enseignement, puis choisissez l'enregistrement Zoom ou collez une transcription existante.
        </p>
      </header>

      <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-14">
        {/* ── Informations ─────────────────────────────────────── */}
        <section aria-labelledby="sec-info">
          <h2 id="sec-info" className="font-serif text-xl font-medium text-night-900">
            L'enseignement
          </h2>
          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field id="f-title" label="Titre" markRequired value={meta.title} onChange={set("title")} error={errors.title} maxLength={200} />
            </div>
            <Field id="f-preacher" label="Pasteur" markRequired value={meta.preacher} onChange={set("preacher")} error={errors.preacher} maxLength={120} autoComplete="off" />
            <Field id="f-sermonDate" label="Date de l'enseignement" markRequired type="date" value={meta.sermonDate} onChange={set("sermonDate")} error={errors.sermonDate} />
            <Field id="f-church" label="Église" value={meta.church} onChange={set("church")} error={errors.church} maxLength={150} />
            <div>
              <Field
                id="f-eventContext"
                label="Contexte"
                list="contexts"
                placeholder="Culte du dimanche, retraite…"
                value={meta.eventContext}
                onChange={set("eventContext")}
                error={errors.eventContext}
                maxLength={80}
              />
              <datalist id="contexts">
                {EVENT_CONTEXTS.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div className="sm:col-span-2">
              <Field id="f-subtitle" label="Sous-titre" value={meta.subtitle} onChange={set("subtitle")} error={errors.subtitle} maxLength={200} />
            </div>
            <Field id="f-mainTheme" label="Thème principal" value={meta.mainTheme} onChange={set("mainTheme")} error={errors.mainTheme} maxLength={200} />
            <Field id="f-mainBibleReference" label="Verset principal" placeholder="Jean 15:5" value={meta.mainBibleReference} onChange={set("mainBibleReference")} error={errors.mainBibleReference} maxLength={120} />
            <div className="sm:col-span-2">
              <TextAreaField id="f-description" label="Description" rows={3} value={meta.description} onChange={set("description")} error={errors.description} maxLength={4000} />
            </div>
            <SelectField
              id="f-language"
              label="Langue de l'enseignement"
              value={meta.language}
              onChange={set("language")}
              options={LANGUAGES.map((l) => ({ value: l.code, label: l.label }))}
            />
          </div>
        </section>

        {/* ── Source ───────────────────────────────────────────── */}
        <section aria-labelledby="sec-source">
          <h2 id="sec-source" className="font-serif text-xl font-medium text-night-900">
            Source
          </h2>

          <div role="radiogroup" aria-label="Type de source" className="mt-5 grid grid-cols-2 rounded-[var(--radius-control)] bg-paper-dim p-1 sm:inline-grid">
            {(
              [
                ["file", "Enregistrement", FileAudio],
                ["text", "Transcription", FileText],
              ] as const
            ).map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={mode === value}
                onClick={() => {
                  setMode(value);
                  setSubmitError(null);
                  setDuplicateOf(null);
                }}
                className={`inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-md px-2.5 text-[13px] transition-colors sm:px-3.5 sm:text-sm ${
                  mode === value ? "bg-white font-medium text-night-900 shadow-sm" : "text-slate hover:text-night-900"
                }`}
              >
                <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          {mode === "file" ? (
            <div className="mt-6">
              {!media ? (
                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    void pickMedia(e.dataTransfer.files[0]);
                  }}
                  className={`flex cursor-pointer flex-col items-center rounded-[var(--radius-card)] border-2 border-dashed px-6 py-10 text-center transition-colors ${
                    dragOver ? "border-gold bg-gold-soft" : "border-mist bg-white hover:border-slate-light"
                  }`}
                >
                  <input
                    ref={fileInput}
                    type="file"
                    accept=".mp4,.m4a,.mp3,.wav,video/mp4,audio/*"
                    className="sr-only"
                    onChange={(e) => void pickMedia(e.target.files?.[0])}
                  />
                  {analyzing ? (
                    <Spinner label="Vérification du fichier…" />
                  ) : (
                    <>
                      <Upload className="text-gold" size={26} strokeWidth={1.5} aria-hidden="true" />
                      <span className="mt-3 font-medium text-night-900">Choisir ou déposer l'enregistrement</span>
                      <span className="mt-1 text-sm text-slate">
                        MP4, M4A, MP3 ou WAV, jusqu'à {formatNumber(config?.maxFileMb ?? 4096)} Mo
                      </span>
                    </>
                  )}
                </label>
              ) : (
                <div className="flex items-start gap-4 rounded-[var(--radius-card)] border border-mist bg-white px-5 py-4">
                  <FileAudio className="mt-0.5 shrink-0 text-gold" size={22} strokeWidth={1.5} aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-night-900">{media.file.name}</p>
                    <p className="mt-0.5 text-sm text-slate">
                      {media.extension.toUpperCase()}, {formatBytes(media.file.size)}
                      {media.duration ? `, ${formatDuration(media.duration)}` : ", durée inconnue"}
                    </p>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setMedia(null)} icon={<X size={15} aria-hidden="true" />}>
                    Changer
                  </Button>
                </div>
              )}
              {mediaError && (
                <p role="alert" className="mt-3 text-sm text-danger">
                  {mediaError}
                </p>
              )}
              <p className="mt-4 text-sm leading-relaxed text-slate">
                Le fichier reste sur votre ordinateur : rien n'est stocké en ligne. Pendant la transcription, seul
                l'audio est envoyé, morceau par morceau. Conseil : le fichier audio M4A de Zoom est bien plus léger
                que la vidéo.
              </p>
            </div>
          ) : (
            <div className="mt-6 flex flex-col gap-5">
              <TextAreaField
                label="Transcription"
                rows={10}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setTextFileName(null);
                }}
                placeholder={"0:00\nBonjour à tous et bienvenue…\n0:04\nOuvrons nos Bibles dans Jean chapitre 15…"}
                className="text-[14px]"
                hint={
                  <>
                    Sur YouTube : sous la vidéo, ouvrez la description puis « Afficher la transcription », sélectionnez
                    tout le texte et collez-le ici. Les sous-titres .srt et .vtt sont aussi acceptés.
                  </>
                }
              />
              <div className="flex flex-wrap items-center gap-3">
                <input
                  ref={captionInput}
                  type="file"
                  accept=".srt,.vtt,.txt,text/plain,text/vtt"
                  className="sr-only"
                  onChange={(e) => void pickCaptionFile(e.target.files?.[0])}
                />
                <Button variant="secondary" size="sm" onClick={() => captionInput.current?.click()} icon={<Upload size={15} aria-hidden="true" />}>
                  Choisir un fichier .srt, .vtt ou .txt
                </Button>
                {textFileName && <span className="text-sm text-slate">{textFileName}</span>}
              </div>

              {preview && (
                <div className="rounded-[var(--radius-card)] bg-paper-dim px-5 py-4" aria-live="polite">
                  <p className="text-sm text-night-900">
                    Format reconnu : <span className="font-medium">{FORMAT_LABEL[preview.format]}</span>.{" "}
                    {formatNumber(preview.segments.length)} passages, {formatNumber(wordCount)} mots
                    {preview.duration ? `, ${formatDuration(preview.duration)}` : ""}.
                  </p>
                  {!preview.hasTimestamps && (
                    <p className="mt-1 text-sm text-warning">
                      Aucun timestamp trouvé : le texte sera importé, mais les chapitres ne pourront pas renvoyer à un
                      moment précis de l'enregistrement.
                    </p>
                  )}
                  <p className="mt-2 line-clamp-2 font-serif text-[14px] leading-relaxed text-slate">
                    {preview.segments[0]?.text}
                  </p>
                </div>
              )}
            </div>
          )}

          <div className="mt-6 max-w-xl">
            <Field
              label="Lien de la vidéo"
              type="url"
              placeholder="https://www.youtube.com/watch?v=…"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              hint="Facultatif, pour mémoire (YouTube, enregistrement Zoom partagé…)."
            />
          </div>
        </section>

        {/* ── Validation ───────────────────────────────────────── */}
        <div className="flex flex-col gap-4 border-t border-mist pt-8">
          {submitError && (
            <div role="alert" className="rounded-[var(--radius-control)] bg-danger-soft px-4 py-3 text-sm text-danger">
              <p>{submitError}</p>
              {duplicateOf && (
                <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                  <Link to={`/enseignements/${duplicateOf}`} className="font-medium underline underline-offset-4">
                    Ouvrir l'enseignement existant
                  </Link>
                  <button type="button" className="font-medium underline underline-offset-4" onClick={(e) => void onSubmit(e, true)}>
                    Créer quand même
                  </button>
                </p>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" size="lg" disabled={submitting || analyzing}>
              {submitting ? "Création…" : "Créer l'enseignement"}
            </Button>
            <Link to="/" className="px-3 text-sm font-medium text-slate hover:text-night-900">
              Annuler
            </Link>
          </div>
        </div>
      </form>
    </div>
  );
}

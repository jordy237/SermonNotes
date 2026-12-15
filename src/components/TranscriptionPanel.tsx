import { useCallback, useEffect, useRef, useState } from "react";
import { AudioLines, FileAudio, Pause, Play, RotateCcw } from "lucide-react";
import type { SermonDetail, TranscriptionState } from "../../shared/types";
import { api } from "../lib/api";
import { formatDuration, formatNumber } from "../lib/format";
import { quickFingerprint } from "../lib/media";
import { getSelectedFile, rememberSelectedFile } from "../lib/selected-files";
// Le module de transcription (et la bibliothèque audio, ~400 Ko) n'est chargé qu'au lancement.
import type { Outcome, Progress, TranscriptionRunner } from "../lib/transcription";
import { Button } from "./ui/Button";
import { ProgressBar } from "./ui/ProgressBar";
import { Spinner } from "./ui/Spinner";

interface Props {
  sermon: SermonDetail;
  onStarted: () => void;
  onCompleted: () => void;
}

function formatEta(seconds: number | null): string | null {
  if (seconds == null || !Number.isFinite(seconds)) return null;
  if (seconds < 60) return "moins d'une minute";
  return `environ ${formatDuration(seconds)}`;
}

function localTime(iso: string): string {
  return new Date(iso).toLocaleString("fr-FR", { weekday: "long", hour: "2-digit", minute: "2-digit" });
}

/** Panneau de transcription : préparation, progression en direct, pause, reprise, relance. */
export function TranscriptionPanel({ sermon, onStarted, onCompleted }: Props) {
  const rec = sermon.recording!;
  const [state, setState] = useState<TranscriptionState | null>(null);
  const [pickedFile, setFile] = useState<File | null>(() => getSelectedFile(sermon.id) ?? null);
  // Le fichier a pu être choisi ailleurs sur la fiche (écoute de la transcription) : on relit la
  // mémoire de l'onglet à chaque affichage plutôt que de garder « aucun fichier ».
  const file = pickedFile ?? getSelectedFile(sermon.id) ?? null;
  const [fileError, setFileError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [running, setRunning] = useState(false);
  const runner = useRef<TranscriptionRunner | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const loadState = useCallback(async () => {
    setState(await api<TranscriptionState>(`/sermons/${encodeURIComponent(sermon.id)}/transcription`));
  }, [sermon.id]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  // Pendant la transcription : avertir avant de fermer l'onglet et empêcher la mise en veille de l'écran.
  useEffect(() => {
    if (!running) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    nav.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => undefined);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      void lock?.release().catch(() => undefined);
    };
  }, [running]);

  // Arrêt propre si l'utilisateur quitte la fiche pendant la transcription.
  useEffect(() => () => runner.current?.stop(), []);

  async function chooseFile(f: File | undefined) {
    if (!f) return;
    setFileError(null);
    setChecking(true);
    try {
      const fp = await quickFingerprint(f);
      if (rec.fingerprint && fp !== rec.fingerprint) {
        setFileError(`Ce n'est pas le même fichier que celui choisi à la création (« ${rec.fileName} »).`);
        return;
      }
      rememberSelectedFile(sermon.id, f);
      setFile(f);
    } finally {
      setChecking(false);
    }
  }

  async function start() {
    if (!file || !rec.fingerprint) return;
    setOutcome(null);
    setRunning(true);
    onStarted();
    let r: TranscriptionRunner;
    try {
      const { TranscriptionRunner: Runner } = await import("../lib/transcription");
      r = new Runner(sermon.id, file, rec.fingerprint, setProgress);
    } catch {
      setRunning(false);
      setOutcome({ kind: "error", message: "Impossible de charger le module de transcription. Vérifiez votre connexion." });
      return;
    }
    runner.current = r;
    const result = await r.run();
    runner.current = null;
    setRunning(false);
    setOutcome(result);
    if (result.kind === "completed") onCompleted();
    else void loadState();
  }

  if (!state) {
    return (
      <div className="py-6">
        <Spinner />
      </div>
    );
  }

  const hasProgress = state.segments.length > 0;
  const remaining = Math.max(0, state.budget.limit - state.budget.used);
  const estimate = state.estimate;
  const notEnoughQuota = !state.mock && estimate && estimate.neurons > remaining;
  const pct = progress && progress.duration > 0 ? (progress.doneSeconds / progress.duration) * 100 : (state.job?.progress ?? 0);

  return (
    <section aria-labelledby="tr-title" className="signet rounded-[var(--radius-card)] bg-white py-5 pl-6 pr-5 ring-1 ring-mist">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="tr-title" className="font-medium text-night-900">
            {running ? "Transcription en cours" : hasProgress ? "Transcription commencée" : "Transcription"}
          </h2>
          {!running && (
            <p className="mt-1 text-sm leading-relaxed text-slate">
              {estimate
                ? `Environ ${formatNumber(estimate.segments)} passages de 30 secondes, ${formatNumber(estimate.neurons)} neurones d'IA.`
                : "La durée sera calculée au lancement."}{" "}
              {!state.mock && `Il reste ${formatNumber(remaining)} neurones aujourd'hui.`}
            </p>
          )}
        </div>
        {state.mock && <span className="shrink-0 rounded-full bg-gold-soft px-2.5 py-0.5 text-xs font-medium text-[#7d6234]">Simulation</span>}
      </div>

      {/* Progression */}
      {(running || hasProgress) && (
        <div className="mt-5">
          <ProgressBar value={pct} label="Progression de la transcription" tone={outcome?.kind === "quota" ? "warning" : "night"} />
          {progress && (
            <p className="mt-2 text-sm tabular-nums text-slate">
              {progress.phase === "preparing"
                ? "Lecture du fichier…"
                : progress.phase === "finishing"
                  ? "Assemblage de la transcription…"
                  : `${Math.floor(pct)} % — ${formatDuration(progress.doneSeconds)} sur ${formatDuration(progress.duration)} transcrites`}
              {running && progress.phase === "transcribing" && formatEta(progress.etaSeconds) ? `, ${formatEta(progress.etaSeconds)} restantes` : ""}
              {progress.phase === "retrying" ? " — nouvelle tentative sur les passages en échec" : ""}
            </p>
          )}
          {!progress && hasProgress && (
            <p className="mt-2 text-sm text-slate">{Math.round(pct)} % déjà transcrits. La reprise repartira de là.</p>
          )}
          {running && progress?.lastText && (
            <blockquote className="mt-4 border-l-2 border-mist pl-4 font-serif text-[15px] leading-relaxed text-night-800">
              {progress.lastText.length > 280 ? `${progress.lastText.slice(0, 280)}…` : progress.lastText}
            </blockquote>
          )}
          {running && (
            <p className="mt-4 flex items-center gap-2 text-sm text-warning">
              <AudioLines size={15} aria-hidden="true" /> Gardez cet onglet ouvert jusqu'à la fin. Vous pouvez faire une pause à tout moment.
            </p>
          )}
        </div>
      )}

      {/* Résultat de la dernière exécution */}
      {outcome && !running && <OutcomeMessage outcome={outcome} />}
      {notEnoughQuota && !running && !outcome && (
        <p className="mt-4 rounded-[var(--radius-control)] bg-warning-soft px-3.5 py-2.5 text-sm text-warning">
          Le quota du jour ne suffit pas pour tout transcrire. La transcription s'arrêtera d'elle-même et pourra reprendre après{" "}
          {localTime(state.budget.resetAt)}.
        </p>
      )}

      {/* Fichier et actions */}
      {!running && (
        <div className="mt-5 flex flex-col gap-4">
          {file ? (
            <p className="flex items-center gap-2 text-sm text-night-800">
              <FileAudio size={16} className="text-gold" aria-hidden="true" />
              <span className="truncate">{file.name}</span>
              <span className="text-slate">— prêt</span>
            </p>
          ) : (
            <div>
              <p className="text-sm text-slate">
                Pour transcrire, resélectionnez le fichier « {rec.fileName} ». Il est lu sur votre ordinateur, rien n'est stocké.
              </p>
              <input ref={fileInput} type="file" accept=".mp4,.m4a,.mp3,.wav,video/mp4,audio/*" className="sr-only" onChange={(e) => void chooseFile(e.target.files?.[0])} />
              <Button variant="secondary" size="sm" className="mt-3" disabled={checking} onClick={() => fileInput.current?.click()} icon={<FileAudio size={15} aria-hidden="true" />}>
                {checking ? "Vérification…" : "Choisir le fichier"}
              </Button>
              {fileError && (
                <p role="alert" className="mt-2 text-sm text-danger">
                  {fileError}
                </p>
              )}
            </div>
          )}
          <div>
            <Button
              onClick={() => void start()}
              disabled={!file}
              icon={outcome?.kind === "failed_segments" ? <RotateCcw size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
            >
              {outcome?.kind === "failed_segments"
                ? "Relancer les passages en échec"
                : hasProgress
                  ? "Reprendre la transcription"
                  : "Lancer la transcription"}
            </Button>
          </div>
        </div>
      )}
      {running && (
        <div className="mt-5">
          <Button variant="secondary" onClick={() => runner.current?.stop()} icon={<Pause size={16} aria-hidden="true" />}>
            Mettre en pause
          </Button>
        </div>
      )}
    </section>
  );
}

function OutcomeMessage({ outcome }: { outcome: Outcome }) {
  const box = "mt-4 rounded-[var(--radius-control)] px-3.5 py-2.5 text-sm";
  switch (outcome.kind) {
    case "paused":
      return <p className={`${box} bg-paper-dim text-night-800`}>Transcription en pause. Reprenez quand vous voulez : elle repartira où elle s'est arrêtée.</p>;
    case "quota":
      return (
        <p className={`${box} bg-warning-soft text-warning`}>
          Le quota d'IA gratuit du jour est atteint. Reprenez après {outcome.resetAt ? localTime(outcome.resetAt) : "minuit UTC"} : la
          transcription repartira où elle s'est arrêtée.
        </p>
      );
    case "failed_segments":
      return (
        <p className={`${box} bg-danger-soft text-danger`}>
          {outcome.indexes.length} passage(s) n'ont pas pu être transcrits après plusieurs tentatives. Relancez-les : seuls ces passages
          seront renvoyés.
        </p>
      );
    case "error":
      return <p className={`${box} bg-danger-soft text-danger`}>{outcome.message}</p>;
    default:
      return null;
  }
}

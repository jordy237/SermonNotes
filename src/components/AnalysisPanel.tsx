import { useEffect, useRef, useState } from "react";
import { Pause, Sparkles, RotateCcw } from "lucide-react";
import type { AnalysisState } from "../../shared/types";
import { formatNumber } from "../lib/format";
import { AnalysisRunner, type AnalysisOutcome, type AnalysisProgress } from "../lib/analysis";
import { Button } from "./ui/Button";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { ProgressBar } from "./ui/ProgressBar";

const MODEL_LABEL: Record<string, string> = {
  "@cf/mistralai/mistral-small-3.1-24b-instruct": "Mistral Small 3.1",
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast": "Llama 3.3 70B",
};

function localTime(iso: string): string {
  return new Date(iso).toLocaleString("fr-FR", { weekday: "long", hour: "2-digit", minute: "2-digit" });
}

interface Props {
  sermonId: string;
  state: AnalysisState;
  canEdit: boolean;
  onStarted: () => void;
  onFinished: () => void;
}

/** Lancement et suivi de la structuration par l'IA. */
export function AnalysisPanel({ sermonId, state, canEdit, onStarted, onFinished }: Props) {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<AnalysisProgress | null>(null);
  const [outcome, setOutcome] = useState<AnalysisOutcome | null>(null);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const runner = useRef<AnalysisRunner | null>(null);

  useEffect(() => {
    if (!running) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [running]);
  useEffect(() => () => runner.current?.stop(), []);

  async function run(force: boolean) {
    setConfirmRegenerate(false);
    setOutcome(null);
    setRunning(true);
    onStarted();
    const r = new AnalysisRunner(sermonId, setProgress);
    runner.current = r;
    const result = await r.run(force);
    runner.current = null;
    setRunning(false);
    setOutcome(result);
    onFinished();
  }

  const done = state.status === "done";
  const inProgress = state.status === "in_progress";
  const remaining = Math.max(0, state.budget.limit - state.budget.used);
  const isMock = state.provider.id === "mock";
  const model = isMock ? "simulation" : (MODEL_LABEL[state.provider.model] ?? state.provider.model);
  const tooExpensive = !isMock && state.estimate && state.estimate.neurons > remaining;

  // Structure à jour et rien en cours : une simple ligne avec « Régénérer ».
  if (done && !state.stale && !running && (!outcome || outcome.kind === "completed")) {
    return canEdit ? (
      <div className="flex flex-col gap-3">
      {outcome && <Outcome outcome={outcome} />}
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate">
        <p>
          Structure proposée par l'IA ({model}). Vérifiez-la avant de générer le PDF.
        </p>
        <Button variant="ghost" size="sm" icon={<RotateCcw size={15} aria-hidden="true" />} onClick={() => setConfirmRegenerate(true)}>
          Régénérer
        </Button>
        <ConfirmDialog
          open={confirmRegenerate}
          title="Régénérer la structure ?"
          confirmLabel="Régénérer"
          busyLabel="…"
          onCancel={() => setConfirmRegenerate(false)}
          onConfirm={() => void run(true)}
        >
          Les chapitres, les références et la conclusion actuels seront remplacés par une nouvelle proposition de l'IA, y compris
          vos éventuelles corrections. Cela consomme à nouveau le quota d'IA.
        </ConfirmDialog>
      </div>
      </div>
    ) : null;
  }

  const pct = progress ? (progress.done / Math.max(1, progress.total)) * 100 : 0;

  return (
    <section aria-labelledby="an-title" className="signet rounded-[var(--radius-card)] bg-white py-5 pl-6 pr-5 ring-1 ring-mist">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="an-title" className="font-medium text-night-900">
            {running ? "Structuration en cours" : state.stale ? "La transcription a été corrigée" : "Structuration par l'IA"}
          </h2>
          {!running && (
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate">
              {state.stale
                ? "La structure ci-dessous a été générée avant vos corrections. Vous pouvez la garder telle quelle, ou la régénérer (vos modifications de chapitres seraient alors remplacées)."
                : "L'IA propose une introduction, des chapitres, les références bibliques et une conclusion. Chaque citation est vérifiée mot pour mot dans la transcription."}{" "}
              {state.estimate && !isMock
                ? `Environ ${formatNumber(state.estimate.neurons)} neurones (${state.estimate.blocks} parties). Il en reste ${formatNumber(remaining)} aujourd'hui.`
                : ""}
            </p>
          )}
        </div>
        {isMock && <span className="shrink-0 rounded-full bg-gold-soft px-2.5 py-0.5 text-xs font-medium text-[#7d6234]">Simulation</span>}
      </div>

      {running && progress && (
        <div className="mt-5">
          <ProgressBar value={pct} label="Progression de la structuration" />
          <p className="mt-2 text-sm text-slate">
            {progress.phase === "starting"
              ? "Préparation…"
              : progress.phase === "final"
                ? "Synthèse : chapitres, introduction et conclusion…"
                : `Analyse de la partie ${Math.min(progress.done + 1, progress.total - 1)} sur ${progress.total - 1}`}
          </p>
          {progress.lastTopics.length > 0 && (
            <ul className="mt-3 flex flex-col gap-1 border-l-2 border-mist pl-4 text-sm text-night-800">
              {progress.lastTopics.slice(0, 4).map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-sm text-warning">Gardez cet onglet ouvert ; comptez une à deux minutes par partie.</p>
          <Button variant="secondary" className="mt-4" onClick={() => runner.current?.stop()} icon={<Pause size={16} aria-hidden="true" />}>
            Mettre en pause
          </Button>
        </div>
      )}

      {!running && outcome && <Outcome outcome={outcome} />}
      {!running && !outcome && tooExpensive && (
        <p className="mt-4 rounded-[var(--radius-control)] bg-warning-soft px-3.5 py-2.5 text-sm text-warning">
          Le quota du jour ne suffit sans doute pas : la structuration s'arrêtera d'elle-même et pourra reprendre après{" "}
          {localTime(state.budget.resetAt)}.
        </p>
      )}

      {!running && canEdit && (
        <div className="mt-5">
          <Button onClick={() => void run(state.stale)} icon={<Sparkles size={16} aria-hidden="true" />}>
            {inProgress || outcome?.kind === "paused" || outcome?.kind === "quota" || outcome?.kind === "error"
              ? "Reprendre la structuration"
              : state.stale
                ? "Régénérer la structure"
                : "Générer la structure"}
          </Button>
        </div>
      )}
    </section>
  );
}

function Outcome({ outcome }: { outcome: AnalysisOutcome }) {
  const box = "mt-4 rounded-[var(--radius-control)] px-3.5 py-2.5 text-sm";
  switch (outcome.kind) {
    case "completed":
      return outcome.fallback ? (
        <p className={`${box} mt-0 bg-warning-soft text-warning`}>
          Structure enregistrée, mais l'IA n'a pas produit de plan d'ensemble lisible : un chapitre a été créé par partie de
          l'enseignement. Vous pourrez les ajuster dans l'éditeur.
        </p>
      ) : null;
    case "paused":
      return <p className={`${box} bg-paper-dim text-night-800`}>Structuration en pause. Elle reprendra à la partie suivante.</p>;
    case "quota":
      return (
        <p className={`${box} bg-warning-soft text-warning`}>
          Le quota d'IA gratuit du jour est atteint. Reprenez après {outcome.resetAt ? localTime(outcome.resetAt) : "minuit UTC"} : les
          parties déjà analysées sont conservées.
        </p>
      );
    case "error":
      return <p className={`${box} bg-danger-soft text-danger`}>{outcome.message}</p>;
  }
}

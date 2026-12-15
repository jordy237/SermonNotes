// Sections de l'éditeur : informations, introduction, conclusion, transcription.
import { REVIEW_REASONS } from "../../../shared/whisper-quality";
import { useMemo, useState, type ReactNode } from "react";
import { RotateCcw, Search } from "lucide-react";
import { EVENT_CONTEXTS, LANGUAGES } from "../../../shared/sermon";
import type { SermonDetail, SermonStructure, TranscriptSegmentDto } from "../../../shared/types";
import { api } from "../../lib/api";
import { useAutosave } from "../../lib/autosave";
import { formatTimestamp } from "../../lib/format";
import { AutoTextarea, ListArea, SaveIndicator, TextArea, TextInput } from "./fields";

export function SectionHeader({ title, intro, status }: { title: string; intro?: string; status?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h2 className="font-serif text-[26px] font-medium tracking-[-0.01em] text-night-900">{title}</h2>
        {intro && <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate">{intro}</p>}
      </div>
      <div className="pt-2">{status}</div>
    </header>
  );
}

// ── Informations ────────────────────────────────────────────────────────────────────────

export function InfoSection({ sermon, suggestedTitle, onChange }: { sermon: SermonDetail; suggestedTitle: string | null; onChange: (s: SermonDetail) => void }) {
  const [v, setV] = useState({
    title: sermon.title,
    preacher: sermon.preacher,
    sermonDate: sermon.sermonDate,
    church: sermon.church ?? "",
    eventContext: sermon.eventContext ?? "",
    subtitle: sermon.subtitle ?? "",
    mainTheme: sermon.mainTheme ?? "",
    mainBibleReference: sermon.mainBibleReference ?? "",
    description: sermon.description ?? "",
    personalNotes: sermon.personalNotes ?? "",
    language: sermon.language,
  });
  const { status, queue } = useAutosave<Partial<typeof v>>((patch) => api(`/sermons/${sermon.id}`, { method: "PATCH", json: patch }));
  const set = (k: keyof typeof v) => (value: string) => {
    const next = { ...v, [k]: value };
    setV(next);
    // Les champs obligatoires vides ne sont pas envoyés (le serveur les refuserait).
    if ((k === "title" || k === "preacher") && value.trim().length < 2) return;
    if (k === "sermonDate" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    queue({ [k]: value });
    onChange({
      ...sermon,
      title: next.title,
      preacher: next.preacher,
      sermonDate: next.sermonDate,
      church: next.church || null,
      eventContext: next.eventContext || null,
      subtitle: next.subtitle || null,
      mainTheme: next.mainTheme || null,
      mainBibleReference: next.mainBibleReference || null,
      description: next.description || null,
      personalNotes: next.personalNotes || null,
      language: next.language,
    });
  };

  return (
    <>
      <SectionHeader title="Informations" intro="Elles apparaissent sur la couverture du document. Les champs facultatifs laissés vides n'y figurent pas." status={<SaveIndicator status={status} />} />
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <TextInput label="Titre" value={v.title} onChange={set("title")} maxLength={200} serif />
          {suggestedTitle && suggestedTitle !== v.title && (
            <p className="mt-2 text-sm text-slate">
              Titre proposé par l'IA : <span className="font-serif text-night-900">{suggestedTitle}</span>{" "}
              <button type="button" className="font-medium text-night-700 underline underline-offset-4" onClick={() => set("title")(suggestedTitle)}>
                Utiliser
              </button>
            </p>
          )}
        </div>
        <div className="sm:col-span-2">
          <TextInput label="Sous-titre" value={v.subtitle} onChange={set("subtitle")} maxLength={200} />
        </div>
        <TextInput label="Pasteur" value={v.preacher} onChange={set("preacher")} maxLength={120} />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="ed-date" className="text-[13px] font-medium text-night-800">
            Date
          </label>
          <input
            id="ed-date"
            type="date"
            value={v.sermonDate}
            onChange={(e) => set("sermonDate")(e.target.value)}
            className="h-11 rounded-[var(--radius-control)] border border-mist bg-white px-3.5 text-[15px] focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/40"
          />
        </div>
        <TextInput label="Église" value={v.church} onChange={set("church")} maxLength={150} />
        <div>
          <TextInput label="Contexte" value={v.eventContext} onChange={set("eventContext")} maxLength={80} hint={EVENT_CONTEXTS.slice(0, 4).join(", ") + "…"} />
        </div>
        <TextInput label="Thème principal" value={v.mainTheme} onChange={set("mainTheme")} maxLength={200} />
        <TextInput label="Verset principal" value={v.mainBibleReference} onChange={set("mainBibleReference")} maxLength={120} placeholder="Jean 15:5" />
        <div className="sm:col-span-2">
          <TextArea label="Description" value={v.description} onChange={set("description")} maxLength={4000} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="ed-lang" className="text-[13px] font-medium text-night-800">
            Langue
          </label>
          <select
            id="ed-lang"
            value={v.language}
            onChange={(e) => set("language")(e.target.value)}
            className="h-11 rounded-[var(--radius-control)] border border-mist bg-white px-3 text-[15px] focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/40"
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <TextArea label="Notes personnelles" value={v.personalNotes} onChange={set("personalNotes")} maxLength={10000} hint="Pour vous uniquement : elles n'apparaissent pas dans le document." />
        </div>
      </div>
    </>
  );
}

// ── Introduction et conclusion ──────────────────────────────────────────────────────────

type AnalysisPatch = Partial<{
  introduction: string;
  centralTheme: string;
  objective: string;
  synthesis: string;
  exhortations: string[];
  lessons: string[];
  reflectionQuestions: string[];
  applications: string[];
  conclusionNotes: string | null;
}>;

function useAnalysisAutosave(sermonId: string) {
  return useAutosave<AnalysisPatch>((patch) => api(`/sermons/${sermonId}/analysis`, { method: "PATCH", json: patch }));
}

export function IntroSection({ sermonId, structure, onChange }: { sermonId: string; structure: SermonStructure | null; onChange: (s: SermonStructure) => void }) {
  const { status, queue } = useAnalysisAutosave(sermonId);
  const s = structure ?? emptyStructure();
  const set = <K extends keyof AnalysisPatch>(k: K, field: keyof SermonStructure) => (value: string) => {
    queue({ [k]: value } as AnalysisPatch);
    onChange({ ...s, [field]: value });
  };
  return (
    <>
      <SectionHeader title="Introduction" intro="Proposée par l'IA à partir de la transcription ; corrigez-la librement." status={<SaveIndicator status={status} />} />
      <div className="flex flex-col gap-5">
        <TextInput label="Thème central" value={s.centralTheme} onChange={set("centralTheme", "centralTheme")} maxLength={600} />
        <TextArea label="Objectif de l'enseignement" value={s.objective} onChange={set("objective", "objective")} minRows={2} maxLength={1500} />
        <TextArea label="Introduction" value={s.introduction} onChange={set("introduction", "introduction")} minRows={6} maxLength={6000} />
      </div>
    </>
  );
}

export function ConclusionSection({ sermonId, structure, onChange }: { sermonId: string; structure: SermonStructure | null; onChange: (s: SermonStructure) => void }) {
  const { status, queue } = useAnalysisAutosave(sermonId);
  const s = structure ?? emptyStructure();
  const setConclusion = (k: keyof SermonStructure["conclusion"]) => (value: string | string[]) => {
    queue({ [k]: value } as AnalysisPatch);
    onChange({ ...s, conclusion: { ...s.conclusion, [k]: value } });
  };
  return (
    <>
      <SectionHeader title="Conclusion" status={<SaveIndicator status={status} />} />
      <div className="flex flex-col gap-5">
        <TextArea label="Synthèse générale" value={s.conclusion.synthesis} onChange={(v) => setConclusion("synthesis")(v)} minRows={5} maxLength={6000} />
        <ListArea label="Principales exhortations" items={s.conclusion.exhortations} onChange={(v) => setConclusion("exhortations")(v)} hint="Ce que le prédicateur exhorte réellement à faire. Un élément par ligne." />
        <ListArea label="Leçons à retenir" items={s.conclusion.lessons} onChange={(v) => setConclusion("lessons")(v)} />
        <ListArea label="Questions de réflexion" items={s.conclusion.reflectionQuestions} onChange={(v) => setConclusion("reflectionQuestions")(v)} hint="Suggestions pédagogiques. Un élément par ligne." />
        <ListArea label="Applications pratiques" items={s.conclusion.applications} onChange={(v) => setConclusion("applications")(v)} hint="Suggestions pédagogiques. Un élément par ligne." />
        <TextArea
          label="Mot de la fin"
          value={s.conclusionNotes ?? ""}
          onChange={(v) => {
            queue({ conclusionNotes: v || null });
            onChange({ ...s, conclusionNotes: v || null });
          }}
          maxLength={10000}
          hint="Votre propre conclusion, ajoutée à la fin du document. Elle est conservée si vous régénérez la structure."
        />
      </div>
    </>
  );
}

export function emptyStructure(): SermonStructure {
  return {
    suggestedTitle: null,
    introduction: "",
    centralTheme: "",
    objective: "",
    conclusion: { synthesis: "", exhortations: [], lessons: [], reflectionQuestions: [], applications: [] },
    conclusionNotes: null,
    chapters: [],
    provider: null,
    model: null,
    createdAt: "",
  };
}

// ── Transcription ───────────────────────────────────────────────────────────────────────

function SegmentEditor({ sermonId, seg, onSaved }: { sermonId: string; seg: TranscriptSegmentDto; onSaved: (s: TranscriptSegmentDto) => void }) {
  const [text, setText] = useState(seg.text);
  const { status, queue, flush } = useAutosave<{ text: string | null }>(async (patch) => {
    const r = await api<{ text: string; edited: boolean; original: string }>(`/sermons/${sermonId}/transcript/segments/${seg.index}`, { method: "PATCH", json: patch });
    onSaved({ ...seg, text: r.text, edited: r.edited, original: r.original, review: [] });
  }, 1200);
  return (
    <li className="grid grid-cols-[56px_minmax(0,1fr)] gap-3 border-t border-mist py-3 first:border-t-0">
      <span className="pt-3 text-right text-[13px] tabular-nums text-slate-light">{formatTimestamp(seg.start)}</span>
      <div>
        <AutoTextarea
          aria-label={`Passage à ${formatTimestamp(seg.start)}`}
          value={text}
          minRows={2}
          onChange={(v) => {
            setText(v);
            if (v.trim()) queue({ text: v });
          }}
          onBlur={() => void flush()}
          className="font-serif text-[16px]"
        />
        <div className="mt-1 flex min-h-5 flex-wrap items-center gap-3 text-xs">
          {seg.review.length > 0 && (
            <span className="rounded-full bg-warning-soft px-2 py-0.5 font-medium text-warning" title={seg.review.map((r) => REVIEW_REASONS[r]).join(" ; ")}>
              À vérifier à l'écoute
            </span>
          )}
          {seg.edited && <span className="rounded-full bg-gold-soft px-2 py-0.5 font-medium text-[#7d6234]">Corrigé</span>}
          {seg.edited && (
            <button
              type="button"
              className="inline-flex items-center gap-1 text-slate underline-offset-4 hover:text-night-900 hover:underline"
              onClick={() => {
                setText(seg.original);
                queue({ text: null });
                void flush();
              }}
            >
              <RotateCcw size={12} aria-hidden="true" /> Rétablir le texte d'origine
            </button>
          )}
          <SaveIndicator status={status} />
        </div>
      </div>
    </li>
  );
}

export function TranscriptSection({ sermonId, segments, onChange }: { sermonId: string; segments: TranscriptSegmentDto[]; onChange: (s: TranscriptSegmentDto[]) => void }) {
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? segments.filter((s) => s.text.toLowerCase().includes(q)) : segments;
  }, [segments, query]);
  const editedCount = segments.filter((s) => s.edited).length;
  return (
    <>
      <SectionHeader
        title="Transcription"
        intro="Corrigez les mots mal reconnus. Le texte d'origine est toujours conservé et peut être rétabli. Après des corrections importantes, vous pouvez régénérer la structure depuis la fiche."
        status={editedCount ? <span className="text-sm text-slate">{editedCount} passage(s) corrigé(s)</span> : null}
      />
      <div className="relative mb-4 max-w-md">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-light" aria-hidden="true" />
        <input
          type="search"
          aria-label="Rechercher dans la transcription"
          placeholder="Rechercher un mot…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-10 w-full rounded-[var(--radius-control)] border border-mist bg-white pl-9 pr-3 text-[15px] focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/40"
        />
      </div>
      {query && <p className="mb-2 text-sm text-slate">{shown.length} passage(s) trouvé(s)</p>}
      <ol>
        {shown.map((seg) => (
          <SegmentEditor key={seg.index} sermonId={sermonId} seg={seg} onSaved={(n) => onChange(segments.map((s) => (s.index === n.index ? n : s)))} />
        ))}
      </ol>
      {shown.length === 0 && <p className="text-slate">Aucun passage ne contient « {query} ».</p>}
    </>
  );
}

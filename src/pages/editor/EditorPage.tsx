// Éditeur de contenu (phase 5) : navigation à gauche, contenu éditable à droite,
// sauvegarde automatique, aperçu du document final.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { ArrowLeft, Eye, FileDown, FileText, Info, ListOrdered, Plus, ScrollText, Flag } from "lucide-react";
import type { AnalysisState, SermonDetail, SermonStructure, TranscriptSegmentDto } from "../../../shared/types";
import { DocumentPreview } from "../../components/document/DocumentPreview";
import { PdfDialog } from "../../components/document/PdfDialog";
import { Button } from "../../components/ui/Button";
import { Spinner } from "../../components/ui/Spinner";
import { api, ApiRequestError } from "../../lib/api";
import { buildDocument } from "../../lib/document";
import { ChapterSection } from "./ChapterSection";
import { ConclusionSection, IntroSection, InfoSection, SectionHeader, TranscriptSection, emptyStructure } from "./sections";

type Section = "info" | "intro" | "conclusion" | "transcript" | "preview" | `chapter:${string}`;

export function EditorPage() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const section = (params.get("section") as Section | null) ?? "info";
  const setSection = (s: Section) => {
    setParams({ section: s }, { replace: true });
    window.scrollTo({ top: 0 });
  };

  const [sermon, setSermon] = useState<SermonDetail | null>(null);
  const [structure, setStructure] = useState<SermonStructure | null>(null);
  const [segments, setSegments] = useState<TranscriptSegmentDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [withTranscript, setWithTranscript] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const enc = encodeURIComponent(id);
      const [s, a, t] = await Promise.all([
        api<SermonDetail>(`/sermons/${enc}`),
        api<AnalysisState>(`/sermons/${enc}/analysis`),
        api<{ segments: TranscriptSegmentDto[] }>(`/sermons/${enc}/transcript`),
      ]);
      setSermon(s);
      setStructure(a.structure);
      setSegments(t.segments);
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : "Impossible de charger l'enseignement.");
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const chapters = structure?.chapters ?? [];
  const doc = useMemo(
    () => (sermon ? buildDocument(sermon, structure, segments, { includeTranscript: withTranscript }) : null),
    [sermon, structure, segments, withTranscript],
  );

  if (error) return <p className="text-danger">{error}</p>;
  if (!sermon) return <Spinner />;

  async function addChapter() {
    setAdding(true);
    try {
      const current = section.startsWith("chapter:") ? section.slice(8) : chapters[chapters.length - 1]?.id;
      const before = new Set(chapters.map((c) => c.id));
      const r = await api<{ structure: SermonStructure }>(`/sermons/${encodeURIComponent(id)}/chapters`, {
        method: "POST",
        json: { title: "Nouveau chapitre", ...(current ? { afterId: current } : {}) },
      });
      setStructure(r.structure);
      const created = r.structure.chapters.find((c) => !before.has(c.id));
      if (created) setSection(`chapter:${created.id}`);
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : "Impossible d'ajouter un chapitre.");
    } finally {
      setAdding(false);
    }
  }

  async function move(chapterId: string, dir: -1 | 1) {
    const ids = chapters.map((c) => c.id);
    const i = ids.indexOf(chapterId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    const r = await api<{ structure: SermonStructure }>(`/sermons/${encodeURIComponent(id)}/chapters/order`, { method: "PUT", json: { ids } });
    setStructure(r.structure);
  }

  const navItem = (key: Section, label: string, icon?: ReactNode, sub?: string) => {
    const active = section === key;
    return (
      <li key={key}>
        <button
          type="button"
          onClick={() => setSection(key)}
          aria-current={active ? "page" : undefined}
          className={`flex w-full items-start gap-2.5 rounded-md py-2 pl-3 pr-2 text-left text-[14px] transition-colors ${
            active ? "signet bg-white font-medium text-night-900 shadow-sm ring-1 ring-mist" : "text-night-800 hover:bg-white/60"
          }`}
        >
          {icon && <span className="mt-0.5 shrink-0 text-slate">{icon}</span>}
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2">{label}</span>
            {sub && <span className="block text-xs font-normal text-slate">{sub}</span>}
          </span>
        </button>
      </li>
    );
  };

  const currentChapterIndex = chapters.findIndex((c) => `chapter:${c.id}` === section);
  const currentChapter = currentChapterIndex >= 0 ? chapters[currentChapterIndex]! : null;
  const updateStructure = (s: SermonStructure) => setStructure(s);
  const base = structure ?? emptyStructure();

  return (
    <div>
      <Link to={`/enseignements/${id}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-slate hover:text-night-900">
        <ArrowLeft size={15} aria-hidden="true" /> Retour à la fiche
      </Link>
      <h1 className="mt-4 font-serif text-[28px] font-medium leading-tight tracking-[-0.01em] text-night-900">
        <span className="text-slate">Modifier : </span>
        {sermon.title}
      </h1>

      <div className="mt-8 grid gap-8 lg:grid-cols-[250px_minmax(0,1fr)]">
        <nav aria-label="Parties de l'enseignement" className="lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:self-start lg:overflow-y-auto">
          <ul className="flex flex-col gap-0.5 rounded-[var(--radius-card)] bg-paper-dim p-2">
            {navItem("info", "Informations", <Info size={16} aria-hidden="true" />)}
            {navItem("intro", "Introduction", <ScrollText size={16} aria-hidden="true" />)}
          </ul>
          <p className="mb-1 mt-5 flex items-center gap-2 px-3 text-xs font-medium text-slate">
            <ListOrdered size={14} aria-hidden="true" /> Chapitres
          </p>
          <ul className="flex flex-col gap-0.5 rounded-[var(--radius-card)] bg-paper-dim p-2">
            {chapters.map((c, i) => navItem(`chapter:${c.id}`, `${i + 1}. ${c.title || "Sans titre"}`))}
            <li>
              <Button variant="ghost" size="sm" className="mt-1 w-full justify-start" disabled={adding} icon={<Plus size={15} aria-hidden="true" />} onClick={() => void addChapter()}>
                {adding ? "Ajout…" : "Ajouter un chapitre"}
              </Button>
            </li>
          </ul>
          <ul className="mt-5 flex flex-col gap-0.5 rounded-[var(--radius-card)] bg-paper-dim p-2">
            {navItem("conclusion", "Conclusion", <Flag size={16} aria-hidden="true" />)}
            {navItem("transcript", "Transcription", <FileText size={16} aria-hidden="true" />, `${segments.length} passages`)}
            {navItem("preview", "Aperçu du document", <Eye size={16} aria-hidden="true" />)}
          </ul>
        </nav>

        <div className="min-w-0 rounded-[var(--radius-card)] bg-white p-6 ring-1 ring-mist sm:p-8">
          {section === "info" && <InfoSection sermon={sermon} suggestedTitle={structure?.suggestedTitle ?? null} onChange={setSermon} />}
          {section === "intro" && <IntroSection sermonId={id} structure={structure} onChange={updateStructure} />}
          {section === "conclusion" && <ConclusionSection sermonId={id} structure={structure} onChange={updateStructure} />}
          {section === "transcript" && <TranscriptSection sermonId={id} segments={segments} onChange={setSegments} />}
          {currentChapter && (
            <ChapterSection
              key={currentChapter.id}
              sermonId={id}
              chapter={currentChapter}
              index={currentChapterIndex}
              count={chapters.length}
              onLocalChange={(c) => setStructure({ ...base, chapters: chapters.map((x) => (x.id === c.id ? { ...c, refs: x.refs } : x)) })}
              onStructure={updateStructure}
              onMove={(dir) => move(currentChapter.id, dir)}
              onDeleted={() => setSection("info")}
            />
          )}
          {section.startsWith("chapter:") && !currentChapter && <p className="text-slate">Ce chapitre n'existe plus.</p>}
          {section === "preview" && doc && (
            <>
              <SectionHeader
                title="Aperçu du document"
                intro="Le PDF reprendra exactement ce contenu, avec la pagination et les numéros de page."
                status={
                  <Button icon={<FileDown size={16} aria-hidden="true" />} onClick={() => setPdfOpen(true)}>
                    Créer le PDF
                  </Button>
                }
              />
              <PdfDialog open={pdfOpen} onClose={() => setPdfOpen(false)} sermon={sermon} structure={structure} segments={segments} />
              <label className="mb-6 inline-flex items-center gap-2 text-sm text-night-800">
                <input type="checkbox" className="accent-[var(--color-night-800)]" checked={withTranscript} onChange={(e) => setWithTranscript(e.target.checked)} />
                Inclure la transcription intégrale en annexe
              </label>
              <DocumentPreview doc={doc} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

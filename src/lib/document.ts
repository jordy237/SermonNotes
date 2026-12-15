// Modèle du document final, indépendant du rendu : utilisé par l'aperçu (phase 5) et par le
// générateur PDF (phase 6), pour qu'ils montrent exactement le même contenu.
import type { BibleRefDto, SermonDetail, SermonStructure, TranscriptSegmentDto } from "../../shared/types";
import { formatSermonDate, formatTimestamp } from "./format";

export type ContentBlock =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; items: string[] };

export interface DocChapter {
  id: string;
  number: number;
  anchor: string;
  title: string;
  subtitle: string | null;
  timeRange: string | null;
  summary: string;
  content: ContentBlock[];
  subheadings: string[];
  pastorQuotes: Array<{ text: string; time: string }>;
  refs: Array<{ reference: string; kind: string; spoken: string | null }>;
  arguments: string[];
  keyPoints: string[];
  applications: string[];
}

export interface DocumentModel {
  cover: {
    title: string;
    subtitle: string | null;
    preacher: string;
    date: string;
    church: string | null;
    context: string | null;
    verse: string | null;
  };
  introduction: { text: string; centralTheme: string; objective: string } | null;
  chapters: DocChapter[];
  conclusion: {
    synthesis: string;
    exhortations: string[];
    lessons: string[];
    reflectionQuestions: string[];
    applications: string[];
    notes: string | null;
  } | null;
  transcript: Array<{ time: string; text: string }> | null;
  /** Entrées du sommaire, dans l'ordre. */
  toc: Array<{ anchor: string; label: string; level: 1 | 2 }>;
}

const REF_KIND: Record<BibleRefDto["type"], string> = {
  explicit_quote: "lu ou cité",
  reference: "mentionné",
  allusion: "allusion",
};

/** Texte de développement : « ### » = sous-titre, « - » = liste, ligne vide = nouveau paragraphe. */
export function parseContent(text: string): ContentBlock[] {
  const blocks: ContentBlock[] = [];
  for (const chunk of text.split(/\n{2,}/)) {
    const lines = chunk.split("\n").map((l) => l.trimEnd());
    let para: string[] = [];
    let items: string[] = [];
    const flushPara = () => {
      if (para.length) blocks.push({ kind: "paragraph", text: para.join(" ").trim() });
      para = [];
    };
    const flushList = () => {
      if (items.length) blocks.push({ kind: "list", items });
      items = [];
    };
    for (const l of lines) {
      if (!l.trim()) continue;
      if (l.startsWith("### ")) {
        flushPara();
        flushList();
        blocks.push({ kind: "heading", text: l.slice(4).trim() });
      } else if (/^[-•]\s+/.test(l)) {
        flushPara();
        items.push(l.replace(/^[-•]\s+/, "").trim());
      } else {
        flushList();
        para.push(l.trim());
      }
    }
    flushPara();
    flushList();
  }
  return blocks;
}

export function buildDocument(
  sermon: SermonDetail,
  structure: SermonStructure | null,
  segments: TranscriptSegmentDto[] | null,
  options: { includeTranscript: boolean },
): DocumentModel {
  const s = structure;
  const hasIntro = Boolean(s && (s.introduction || s.centralTheme || s.objective));
  const chapters: DocChapter[] = (s?.chapters ?? []).map((ch, i) => {
    const content = parseContent(ch.content);
    return {
    id: ch.id,
    number: i + 1,
    anchor: `chapitre-${i + 1}`,
    title: ch.title,
    subtitle: ch.subtitle,
    timeRange: ch.start != null ? `${formatTimestamp(ch.start)}${ch.end != null ? ` – ${formatTimestamp(ch.end)}` : ""}` : null,
    summary: ch.summary,
    content,
    // Le sommaire reprend les sous-titres réellement présents dans le texte imprimé.
    subheadings: content.flatMap((b) => (b.kind === "heading" ? [b.text] : [])),
    pastorQuotes: ch.pastorQuotes.map((q) => ({ text: q.text, time: formatTimestamp(q.start) })),
    refs: ch.refs.map((r) => ({ reference: r.reference, kind: REF_KIND[r.type], spoken: r.quotation })),
    arguments: ch.arguments,
    keyPoints: ch.keyPoints,
    applications: ch.applications,
    };
  });
  const c = s?.conclusion;
  const hasConclusion = Boolean(
    c && (c.synthesis || c.exhortations.length || c.lessons.length || c.reflectionQuestions.length || c.applications.length || s?.conclusionNotes),
  );
  const transcript =
    options.includeTranscript && segments?.length
      ? segments.filter((x) => x.text.trim()).map((x) => ({ time: sermon.duration ? formatTimestamp(x.start) : "", text: x.text }))
      : null;

  const toc: DocumentModel["toc"] = [];
  if (hasIntro) toc.push({ anchor: "introduction", label: "Introduction", level: 1 });
  for (const ch of chapters) {
    toc.push({ anchor: ch.anchor, label: `${ch.number}. ${ch.title}`, level: 1 });
    ch.subheadings.forEach((h, j) => toc.push({ anchor: `${ch.anchor}-${j + 1}`, label: h, level: 2 }));
  }
  if (hasConclusion) toc.push({ anchor: "conclusion", label: "Conclusion", level: 1 });
  if (transcript) toc.push({ anchor: "annexe", label: "Annexe : transcription intégrale", level: 1 });

  return {
    cover: {
      title: sermon.title,
      subtitle: sermon.subtitle,
      preacher: sermon.preacher,
      date: formatSermonDate(sermon.sermonDate),
      church: sermon.church,
      context: sermon.eventContext,
      verse: sermon.mainBibleReference,
    },
    introduction: hasIntro ? { text: s!.introduction, centralTheme: s!.centralTheme, objective: s!.objective } : null,
    chapters,
    conclusion: hasConclusion
      ? {
          synthesis: c!.synthesis,
          exhortations: c!.exhortations,
          lessons: c!.lessons,
          reflectionQuestions: c!.reflectionQuestions,
          applications: c!.applications,
          notes: s!.conclusionNotes,
        }
      : null,
    transcript,
    toc,
  };
}

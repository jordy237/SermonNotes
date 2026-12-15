// Assemblage final : regroupe les thèmes de tous les blocs en chapitres, en garantissant que
// les chapitres couvrent toute la prédication, dans l'ordre, même si l'IA se trompe.
import { fold } from "../../../shared/bible";
import type { FinalOutput } from "./schemas";
import type { BlockAnalysis, Quote, ValidRef, ValidTopic } from "./validate";

export interface AssembledChapter {
  number: number;
  title: string;
  subtitle: string | null;
  start: number;
  end: number;
  summary: string;
  /** Développement (texte simple : « ### » pour les sous-parties, « - » pour les listes). */
  content: string;
  subheadings: Array<{ title: string; start: number }>;
  arguments: string[];
  keyPoints: string[];
  applications: string[];
  pastorQuotes: Quote[];
  refs: ValidRef[];
}

export interface AssembledAnalysis {
  suggestedTitle: string | null;
  introduction: string;
  centralTheme: string;
  objective: string;
  synthesis: string;
  exhortations: string[];
  lessons: string[];
  reflectionQuestions: string[];
  applications: string[];
  chapters: AssembledChapter[];
}

const uniq = (items: string[], max: number) => {
  const seen = new Set<string>();
  return items.filter((it) => {
    const k = fold(it).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, max);
};

/**
 * Pour chaque thème (index 0..n-1), l'indice du chapitre de l'IA auquel il appartient.
 * Garantit l'ordre chronologique et la couverture complète : un thème oublié par l'IA est
 * rattaché au chapitre précédent. Renvoie null si l'IA n'a fourni aucun regroupement exploitable.
 */
export function assignTopics(chapters: FinalOutput["chapters"], topicCount: number): number[] | null {
  const chapterOf: Array<number | null> = Array(topicCount).fill(null);
  let lastTopic = 0;
  chapters.forEach((ch, ci) => {
    for (const id of ch.topics) {
      const t = id - 1; // les thèmes sont numérotés à partir de 1 dans la consigne
      if (t >= 0 && t < topicCount && chapterOf[t] == null && t + 1 >= lastTopic) {
        chapterOf[t] = ci;
        lastTopic = t + 1;
      }
    }
  });
  const firstAssigned = chapterOf.find((c) => c != null);
  if (firstAssigned == null) return null;
  let prev = firstAssigned;
  return chapterOf.map((c) => {
    const v = c == null ? prev : Math.max(c, prev);
    prev = v;
    return v;
  });
}

function topicContent(topics: ValidTopic[]): string {
  const multi = topics.length > 1;
  return topics
    .map((t) => {
      const parts = [multi ? `### ${t.title}` : "", t.summary, ...t.ideas.map((i) => `- ${i}`)].filter(Boolean);
      return parts.join("\n");
    })
    .join("\n\n");
}

export function assemble(blocks: BlockAnalysis[], final: FinalOutput | null, duration: number): AssembledAnalysis {
  const topics: Array<ValidTopic & { block: number }> = blocks.flatMap((b, bi) => b.topics.map((t) => ({ ...t, block: bi })));
  topics.sort((a, b) => a.start - b.start);

  // Regroupement proposé par l'IA, ou repli : un chapitre par bloc.
  const raw = final ? assignTopics(final.chapters, topics.length) : null;
  const groups = raw ?? topics.map((t) => t.block);
  const used = [...new Set(groups)];
  const assignment = groups.map((g) => used.indexOf(g));
  const aiChapter = (c: number) => (raw ? final!.chapters[used[c]!] : undefined);
  const chapterCount = used.length;

  const allRefs = blocks.flatMap((b) => b.refs);
  const chapters: AssembledChapter[] = [];
  for (let c = 0; c < chapterCount; c++) {
    const ts = topics.filter((_, i) => assignment[i] === c);
    if (!ts.length) continue;
    const fc = aiChapter(c);
    const start = chapters.length === 0 ? 0 : ts[0]!.start;
    chapters.push({
      number: chapters.length + 1,
      title: fc?.title || ts[0]!.title,
      subtitle: fc?.subtitle || null,
      start,
      end: duration, // corrigé ci-dessous
      summary: fc?.summary || ts.map((t) => t.summary).join(" "),
      content: topicContent(ts),
      subheadings: ts.length > 1 ? ts.map((t) => ({ title: t.title, start: t.start })) : [],
      arguments: uniq(ts.flatMap((t) => t.arguments), 10),
      keyPoints: uniq(ts.flatMap((t) => t.keyPoints), 10),
      applications: uniq(ts.flatMap((t) => t.applications), 8),
      pastorQuotes: ts.flatMap((t) => t.quotes).slice(0, 8),
      refs: [],
    });
  }
  for (let i = 0; i < chapters.length - 1; i++) chapters[i]!.end = chapters[i + 1]!.start;
  if (chapters.length) chapters[chapters.length - 1]!.end = duration;

  // Références : rattachées au chapitre qui contient leur instant (une fois par chapitre).
  for (const r of allRefs) {
    const t = r.timestamp ?? 0;
    const ch = chapters.find((c) => t >= c.start && t < c.end) ?? chapters[chapters.length - 1];
    if (ch && !ch.refs.some((x) => x.reference === r.reference)) ch.refs.push(r);
  }

  return {
    suggestedTitle: final?.title || null,
    introduction: final?.introduction ?? "",
    centralTheme: final?.centralTheme ?? "",
    objective: final?.objective ?? "",
    synthesis: final?.conclusion.synthesis ?? "",
    exhortations: final?.conclusion.exhortations ?? [],
    lessons: final?.conclusion.lessons ?? [],
    reflectionQuestions: final?.conclusion.reflectionQuestions ?? [],
    applications: final?.conclusion.applications ?? [],
    chapters,
  };
}

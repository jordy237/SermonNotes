// Modèle de langage simulé : réponses déterministes construites à partir du texte reçu.
// Sert au développement hors ligne (`npm run dev`) et aux tests. Les « citations » qu'il renvoie
// sont recopiées du texte, les références viennent du détecteur : elles passent la validation.
import { detectReferences } from "../../../shared/bible";
import type { ChatRequest } from "./types";

const LINE = /^\[((?:\d+:)?\d{1,2}:\d{2})\]\s+(.*)$/;
const TOPIC = /^T(\d+)\s+\[[^\]]+\]\s+(.*?)\s+—\s+(.*)$/;

const words = (s: string, n: number) => s.split(/\s+/).slice(0, n).join(" ");

export function mockChat(req: ChatRequest): string {
  const user = req.messages.find((m) => m.role === "user")?.content ?? "";
  const isFinal = req.messages.some((m) => m.role === "system" && m.content.includes("plan pédagogique"));
  return isFinal ? mockFinal(user) : mockBlock(user);
}

function mockBlock(user: string): string {
  const lines = user
    .split("\n")
    .map((l) => l.match(LINE))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => ({ t: m[1]!, text: m[2]! }));
  const topics = [];
  for (let i = 0; i < lines.length; i += 10) {
    const group = lines.slice(i, i + 10);
    const first = group[0]!;
    topics.push({
      title: `Thème simulé : ${words(first.text.replace(/[[\].]/g, ""), 6)}`,
      start: first.t,
      summary: `Résumé simulé. Le prédicateur aborde ce passage en commençant par : « ${words(first.text, 14)}… »`,
      ideas: group.slice(0, 2).map((l) => `Idée simulée : ${words(l.text, 10)}`),
      arguments: ["Argument simulé"],
      keyPoints: ["Point essentiel simulé"],
      applications: ["Application simulée"],
      quotes: [words(first.text, 12)],
    });
  }
  const bibleRefs = lines.flatMap((l) =>
    detectReferences(l.text).map((r) => ({
      book: r.book,
      chapter: r.chapter,
      verseStart: r.verseStart,
      verseEnd: r.verseEnd,
      type: "reference",
      quotation: "",
      timestamp: l.t,
      confidence: 1,
    })),
  );
  return JSON.stringify({
    contextSummary: `Partie simulée commençant par : ${words(lines[0]?.text ?? "", 20)}`,
    topics,
    bibleRefs,
  });
}

function mockFinal(user: string): string {
  const topics = user
    .split("\n")
    .map((l) => l.match(TOPIC))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => ({ id: Number(m[1]), title: m[2]! }));
  const chapters = [];
  for (let i = 0; i < topics.length; i += 2) {
    const group = topics.slice(i, i + 2);
    chapters.push({
      title: `Chapitre simulé ${chapters.length + 1}`,
      subtitle: group[0]!.title,
      topics: group.map((t) => t.id),
      summary: `Résumé simulé du chapitre, qui regroupe : ${group.map((t) => t.title).join(" ; ")}.`,
    });
  }
  return JSON.stringify({
    title: "Titre proposé (simulation)",
    introduction: "Introduction simulée. En mode simulation, aucun modèle de langage n'est appelé.",
    centralTheme: "Thème central simulé",
    objective: "Objectif simulé",
    chapters,
    conclusion: {
      synthesis: "Synthèse simulée.",
      exhortations: ["Exhortation simulée"],
      lessons: ["Leçon simulée"],
      reflectionQuestions: ["Question de réflexion simulée ?"],
      applications: ["Application simulée"],
    },
  });
}

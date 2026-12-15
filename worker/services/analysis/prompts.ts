// Consignes données au modèle de langage. Elles fixent les règles de fidélité ; le serveur les
// fait ensuite respecter par une vérification indépendante (validate.ts).
import type { ChatMessage } from "../llm/types";
import { clock, type TimedSegment } from "./blocks";

export const PROMPT_VERSION = "2026-12-15.1";

export interface SermonMeta {
  title: string;
  preacher: string;
  mainBibleReference: string | null;
  eventContext: string | null;
  language: string;
}

const RULES = `Règles absolues :
1. Fidélité : n'attribue au prédicateur que ce qu'il dit réellement dans l'extrait. N'ajoute aucune idée, doctrine, anecdote ou référence qu'il n'a pas données.
2. Paroles du prédicateur ("quotes") : recopie mot pour mot des phrases de l'extrait (copier-coller exact, 8 à 40 mots). Jamais de reformulation. Si tu ne peux pas recopier exactement, n'en mets pas.
3. Références bibliques : uniquement si le prédicateur cite ou lit un passage, le nomme, ou y fait une allusion claire et identifiable. "quotation" = les mots exacts prononcés par le prédicateur, recopiés de l'extrait (jamais le texte d'une traduction de la Bible). Si tu n'es pas sûr du chapitre ou du verset, mets null. N'invente jamais un verset.
4. Résumés, idées, points essentiels et applications sont tes propres formulations, claires, à la troisième personne ("Le prédicateur explique que…").
5. Un nouveau thème commence seulement quand le sujet change réellement. "start" = le timestamp [h:mm:ss] de la ligne où il commence.
Réponds uniquement avec un objet JSON valide, sans texte autour.`;

function metaLines(m: SermonMeta): string {
  return [
    `Titre : ${m.title}`,
    `Prédicateur : ${m.preacher}`,
    m.eventContext ? `Contexte : ${m.eventContext}` : null,
    m.mainBibleReference ? `Verset principal annoncé : ${m.mainBibleReference}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

export function blockMessages(
  meta: SermonMeta,
  block: { index: number; count: number; segments: TimedSegment[] },
  previousContext: string[],
): ChatMessage[] {
  const lines = block.segments.map((s) => `[${clock(s.start)}] ${s.text}`).join("\n");
  const context = previousContext.length
    ? previousContext.map((c, i) => `Partie ${i + 1} : ${c}`).join("\n")
    : "(début de la prédication)";
  return [
    {
      role: "system",
      content: `Tu es un assistant d'étude biblique rigoureux. Tu analyses un extrait de la transcription d'une prédication chrétienne, en français.\n${RULES}`,
    },
    {
      role: "user",
      content: `${metaLines(meta)}

Ce qui précède (résumé des parties déjà analysées) :
${context}

Extrait ${block.index + 1} sur ${block.count} :
${lines}

Réponds avec ce JSON :
{
  "contextSummary": "2 à 4 phrases qui résument cet extrait, pour garder le fil",
  "topics": [
    {
      "title": "titre court et précis du thème",
      "start": "h:mm:ss",
      "summary": "résumé détaillé de ce que dit le prédicateur sur ce thème",
      "ideas": ["idée développée par le prédicateur"],
      "arguments": ["argument ou illustration qu'il utilise"],
      "keyPoints": ["point essentiel à retenir"],
      "applications": ["application pratique qu'il propose ou qui découle directement de son propos"],
      "quotes": ["phrase recopiée mot pour mot de l'extrait"]
    }
  ],
  "bibleRefs": [
    {
      "book": "Jean", "chapter": 15, "verseStart": 5, "verseEnd": null,
      "type": "explicit_quote | reference | allusion",
      "quotation": "mots exacts du prédicateur, recopiés de l'extrait",
      "timestamp": "h:mm:ss",
      "confidence": 0.9
    }
  ]
}`,
    },
  ];
}

export interface TopicLine {
  id: number;
  start: number;
  title: string;
  summary: string;
}

export function finalMessages(meta: SermonMeta, topics: TopicLine[], contexts: string[], duration: number): ChatMessage[] {
  const list = topics.map((t) => `T${t.id} [${clock(t.start)}] ${t.title} — ${t.summary.slice(0, 400)}`).join("\n");
  const minutes = Math.round(duration / 60);
  const target = minutes <= 30 ? "2 à 4" : minutes <= 75 ? "3 à 6" : "4 à 9";
  return [
    {
      role: "system",
      content: `Tu es un assistant d'étude biblique rigoureux. À partir des thèmes déjà identifiés dans une prédication, tu proposes un plan pédagogique fidèle.\n${RULES}`,
    },
    {
      role: "user",
      content: `${metaLines(meta)}
Durée : ${minutes} minutes.

Déroulé de la prédication :
${contexts.map((c, i) => `Partie ${i + 1} : ${c}`).join("\n")}

Thèmes repérés, dans l'ordre :
${list}

Regroupe ces thèmes en ${target} chapitres qui suivent les grandes parties réelles de la prédication. Chaque thème appartient à un seul chapitre, les chapitres suivent l'ordre chronologique et couvrent tous les thèmes.
"exhortations" : ce que le prédicateur exhorte réellement à faire (reformulé fidèlement).
"reflectionQuestions" et "applications" de la conclusion : tes suggestions pédagogiques pour un groupe d'étude.

Réponds avec ce JSON :
{
  "title": "titre proposé pour le livret",
  "introduction": "introduction présentant l'enseignement (5 à 8 phrases)",
  "centralTheme": "le thème central en une phrase",
  "objective": "l'objectif de l'enseignement en une ou deux phrases",
  "chapters": [
    { "title": "titre du chapitre", "subtitle": "sous-titre facultatif", "topics": [1, 2], "summary": "résumé détaillé du chapitre (6 à 10 phrases)" }
  ],
  "conclusion": {
    "synthesis": "synthèse générale (6 à 10 phrases)",
    "exhortations": ["…"],
    "lessons": ["leçon à retenir"],
    "reflectionQuestions": ["question de réflexion"],
    "applications": ["application pratique"]
  }
}`,
    },
  ];
}

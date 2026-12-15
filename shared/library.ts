// Bibliothèque : paramètres de recherche, groupes de statuts, et traduction d'une saisie libre
// en requête plein texte sûre (FTS5). Partagé entre le serveur et les tests.
import { z } from "zod";
import type { FacetValue, SermonStatus } from "./types";

/** Statuts regroupés comme l'utilisateur les perçoit. */
export const STATUS_GROUPS = {
  in_progress: ["draft", "uploading", "uploaded", "transcribing", "analyzing"],
  transcribed: ["transcribed"],
  structured: ["structured"],
  ready: ["ready"],
  failed: ["failed"],
} as const satisfies Record<string, readonly SermonStatus[]>;
export type StatusGroup = keyof typeof STATUS_GROUPS;
export const STATUS_GROUP_KEYS = Object.keys(STATUS_GROUPS) as StatusGroup[];

export const LIBRARY_SORTS = ["relevance", "date_desc", "date_asc", "title", "created_desc"] as const;
export type LibrarySort = (typeof LIBRARY_SORTS)[number];

/** Où chercher. « all » = titre, personnes, thèmes, chapitres, références et transcription. */
export const SEARCH_SCOPES = ["all", "title", "refs", "body"] as const;
export type SearchScope = (typeof SEARCH_SCOPES)[number];

const optionalText = z
  .string()
  .trim()
  .max(200)
  .optional()
  .transform((v) => (v ? v : undefined));

export const libraryQuerySchema = z.object({
  q: optionalText,
  scope: z.enum(SEARCH_SCOPES).default("all"),
  preacher: optionalText,
  church: optionalText,
  context: optionalText,
  status: z.enum(STATUS_GROUP_KEYS as [StatusGroup, ...StatusGroup[]]).optional(),
  year: z.string().regex(/^\d{4}$/).optional(),
  book: optionalText,
  sort: z.enum(LIBRARY_SORTS).optional(),
  all: z.enum(["0", "1"]).optional(), // administrateur : tous les utilisateurs
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  limit: z.coerce.number().int().min(1).max(60).default(24),
});
export type LibraryQuery = z.infer<typeof libraryQuerySchema>;

/**
 * Transforme une saisie libre en requête FTS5 sans syntaxe exploitable : chaque mot devient un
 * terme entre guillemets (opérateurs, parenthèses et deux-points neutralisés). Les mots sont
 * cherchés ensemble (ET). Les mots de lettres sont cherchés par préfixe (« prière » trouve
 * « prières ») ; les nombres exactement (« 15 » ne trouve pas « 150 »), sauf le dernier mot,
 * en cours de frappe. Renvoie null si rien n'est cherchable.
 */
export function buildFtsQuery(input: string, scope: SearchScope = "all"): string | null {
  const words = input.normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? [];
  const terms = words.slice(0, 12).map((w, i, all) => {
    const isLast = i === all.length - 1;
    const numeric = /^\p{N}+$/u.test(w);
    const prefix = isLast || (!numeric && w.length >= 3);
    return `"${w}"${prefix ? "*" : ""}`;
  });
  if (!terms.length) return null;
  const expr = terms.join(" ");
  if (scope === "all") return expr;
  return `{${scope}} : (${expr})`;
}

/** Marqueurs de surlignage renvoyés par le serveur dans les extraits. */
export const HL_START = "\u0002";
export const HL_END = "\u0003";

/** Découpe un extrait surligné en morceaux sûrs à afficher (aucun HTML interprété). */
export function splitHighlights(snippet: string): Array<{ text: string; hit: boolean }> {
  const out: Array<{ text: string; hit: boolean }> = [];
  const re = new RegExp(`${HL_START}([^${HL_END}]*)${HL_END}`, "g");
  let last = 0;
  for (const m of snippet.matchAll(re)) {
    if (m.index > last) out.push({ text: snippet.slice(last, m.index), hit: false });
    out.push({ text: m[1], hit: true });
    last = m.index + m[0].length;
  }
  if (last < snippet.length) out.push({ text: snippet.slice(last), hit: false });
  return out.map((p) => ({ ...p, text: p.text.replace(/[\u0002\u0003]/g, "") })).filter((p) => p.text);
}

/** Clé de regroupement : majuscules et espaces ignorés (« Église » = « église »), accents gardés. */
export const facetKey = (v: string) => v.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");

/** Regroupe les variantes d'écriture d'une même valeur ; garde la plus fréquente. */
export function mergeFacet(values: FacetValue[]): FacetValue[] {
  const groups = new Map<string, { best: FacetValue; count: number }>();
  for (const v of values) {
    const k = facetKey(v.value);
    const g = groups.get(k);
    if (!g) groups.set(k, { best: v, count: v.count });
    else {
      g.count += v.count;
      if (v.count > g.best.count) g.best = v;
    }
  }
  return [...groups.values()]
    .map((g) => ({ value: g.best.value.trim(), count: g.count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, "fr"));
}

/** Retire du texte d'extrait les marques de mise en forme du développement (titres, listes). */
export const cleanSnippet = (s: string) =>
  s.replace(/(^|\s|…)(#{1,6}|[-*•])(?=\s)/g, "$1 ").replace(/\s+/g, " ").trim();

/**
 * Faut-il réindexer après cette requête ? Oui après toute modification réussie d'un
 * enseignement, sauf les étapes intermédiaires fréquentes (chaque passage de 30 s transcrit,
 * chaque bloc analysé, pause, démarrage, journal des PDF) : l'index est mis à jour à la fin
 * de la transcription et de l'analyse.
 */
export function shouldReindex(method: string, path: string): string | null {
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return null;
  const m = path.match(/^\/api\/sermons\/([^/]+)(\/.*)?$/);
  if (!m) return null;
  const rest = m[2] ?? "";
  if (/^\/(transcription\/segments|analysis\/blocks)\/\d+$/.test(rest)) return null;
  if (/^\/(transcription|analysis)\/(pause|start)$/.test(rest) || rest === "/pdfs") return null;
  return decodeURIComponent(m[1]);
}

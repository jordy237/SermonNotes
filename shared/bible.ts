// Livres de la Bible (canon protestant, 66 livres) : noms français de référence, variantes,
// noms anglais, nombre de chapitres. Sert à détecter les références dans la transcription et à
// rejeter toute référence impossible (livre inconnu, chapitre inexistant) proposée par l'IA.

export interface BibleBook {
  /** Nom affiché (forme Louis Segond). */
  name: string;
  chapters: number;
  /** Variantes reconnues (sans accents, en minuscules). Le nom lui-même est ajouté automatiquement. */
  aliases: string[];
}

// Pour Joël et Malachie, la numérotation varie selon les traductions (3 ou 4 chapitres) : on
// accepte la plus grande.
export const BOOKS: BibleBook[] = [
  { name: "Genèse", chapters: 50, aliases: ["gn", "gen", "genesis"] },
  { name: "Exode", chapters: 40, aliases: ["ex", "exodus"] },
  { name: "Lévitique", chapters: 27, aliases: ["lv", "lev", "leviticus"] },
  { name: "Nombres", chapters: 36, aliases: ["nb", "numbers"] },
  { name: "Deutéronome", chapters: 34, aliases: ["dt", "deut", "deuteronomy"] },
  { name: "Josué", chapters: 24, aliases: ["jos", "joshua"] },
  { name: "Juges", chapters: 21, aliases: ["jg", "judges"] },
  { name: "Ruth", chapters: 4, aliases: ["rt"] },
  { name: "1 Samuel", chapters: 31, aliases: ["1 s", "1 sam"] },
  { name: "2 Samuel", chapters: 24, aliases: ["2 s", "2 sam"] },
  { name: "1 Rois", chapters: 22, aliases: ["1 r", "1 kings"] },
  { name: "2 Rois", chapters: 25, aliases: ["2 r", "2 kings"] },
  { name: "1 Chroniques", chapters: 29, aliases: ["1 ch", "1 chronicles"] },
  { name: "2 Chroniques", chapters: 36, aliases: ["2 ch", "2 chronicles"] },
  { name: "Esdras", chapters: 10, aliases: ["esd", "ezra"] },
  { name: "Néhémie", chapters: 13, aliases: ["ne", "neh", "nehemiah"] },
  { name: "Esther", chapters: 10, aliases: ["est"] },
  { name: "Job", chapters: 42, aliases: ["jb"] },
  { name: "Psaumes", chapters: 150, aliases: ["psaume", "ps", "psalm", "psalms"] },
  { name: "Proverbes", chapters: 31, aliases: ["pr", "prov", "proverbs"] },
  { name: "Ecclésiaste", chapters: 12, aliases: ["ec", "eccl", "qohelet", "ecclesiastes"] },
  { name: "Cantique des cantiques", chapters: 8, aliases: ["cantique", "ct", "song of songs", "song of solomon"] },
  { name: "Ésaïe", chapters: 66, aliases: ["es", "esa", "isaie", "isaiah"] },
  { name: "Jérémie", chapters: 52, aliases: ["jr", "jer", "jeremiah"] },
  { name: "Lamentations", chapters: 5, aliases: ["lm", "lam"] },
  { name: "Ézéchiel", chapters: 48, aliases: ["ez", "ezekiel"] },
  { name: "Daniel", chapters: 12, aliases: ["dn", "dan"] },
  { name: "Osée", chapters: 14, aliases: ["os", "hosea"] },
  { name: "Joël", chapters: 4, aliases: ["jl", "joel"] },
  { name: "Amos", chapters: 9, aliases: ["am"] },
  { name: "Abdias", chapters: 1, aliases: ["ab", "obadiah"] },
  { name: "Jonas", chapters: 4, aliases: ["jon", "jonah"] },
  { name: "Michée", chapters: 7, aliases: ["mi", "micah"] },
  { name: "Nahum", chapters: 3, aliases: ["na"] },
  { name: "Habacuc", chapters: 3, aliases: ["ha", "hab", "habakkuk"] },
  { name: "Sophonie", chapters: 3, aliases: ["so", "zephaniah"] },
  { name: "Aggée", chapters: 2, aliases: ["ag", "haggai"] },
  { name: "Zacharie", chapters: 14, aliases: ["za", "zach", "zechariah"] },
  { name: "Malachie", chapters: 4, aliases: ["ml", "mal", "malachi"] },
  { name: "Matthieu", chapters: 28, aliases: ["mt", "matt", "matthew"] },
  { name: "Marc", chapters: 16, aliases: ["mc", "mark"] },
  { name: "Luc", chapters: 24, aliases: ["lc", "luke"] },
  { name: "Jean", chapters: 21, aliases: ["jn", "john"] },
  { name: "Actes", chapters: 28, aliases: ["ac", "actes des apotres", "acts"] },
  { name: "Romains", chapters: 16, aliases: ["rm", "rom", "romans"] },
  { name: "1 Corinthiens", chapters: 16, aliases: ["1 co", "1 cor", "1 corinthians"] },
  { name: "2 Corinthiens", chapters: 13, aliases: ["2 co", "2 cor", "2 corinthians"] },
  { name: "Galates", chapters: 6, aliases: ["ga", "gal", "galatians"] },
  { name: "Éphésiens", chapters: 6, aliases: ["ep", "eph", "ephesians"] },
  { name: "Philippiens", chapters: 4, aliases: ["ph", "phil", "philippians"] },
  { name: "Colossiens", chapters: 4, aliases: ["col", "colossians"] },
  { name: "1 Thessaloniciens", chapters: 5, aliases: ["1 th", "1 thessalonians"] },
  { name: "2 Thessaloniciens", chapters: 3, aliases: ["2 th", "2 thessalonians"] },
  { name: "1 Timothée", chapters: 6, aliases: ["1 tm", "1 tim", "1 timothy"] },
  { name: "2 Timothée", chapters: 4, aliases: ["2 tm", "2 tim", "2 timothy"] },
  { name: "Tite", chapters: 3, aliases: ["tt", "titus"] },
  { name: "Philémon", chapters: 1, aliases: ["phm", "philemon"] },
  { name: "Hébreux", chapters: 13, aliases: ["he", "heb", "hebrews"] },
  { name: "Jacques", chapters: 5, aliases: ["jc", "jas", "james"] },
  { name: "1 Pierre", chapters: 5, aliases: ["1 p", "1 pi", "1 peter"] },
  { name: "2 Pierre", chapters: 3, aliases: ["2 p", "2 pi", "2 peter"] },
  { name: "1 Jean", chapters: 5, aliases: ["1 jn", "1 john"] },
  { name: "2 Jean", chapters: 1, aliases: ["2 jn", "2 john"] },
  { name: "3 Jean", chapters: 1, aliases: ["3 jn", "3 john"] },
  { name: "Jude", chapters: 1, aliases: ["jd"] },
  { name: "Apocalypse", chapters: 22, aliases: ["ap", "apoc", "revelation", "revelations"] },
];

/** Minuscules, sans accents, espaces simplifiés. */
export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/œ/g, "oe")
    .toLowerCase()
    .replace(/[’']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const ORDINALS: Record<string, string> = {
  "1": "1", "1er": "1", "1re": "1", "1ere": "1", premier: "1", premiere: "1", i: "1",
  "2": "2", "2e": "2", "2eme": "2", deuxieme: "2", second: "2", seconde: "2", ii: "2",
  "3": "3", "3e": "3", "3eme": "3", troisieme: "3", iii: "3",
};

const BY_KEY = new Map<string, BibleBook>();
for (const b of BOOKS) {
  for (const k of [b.name, ...b.aliases]) BY_KEY.set(fold(k), b);
}

/**
 * Reconnaît un nom de livre : « Jean », « 1 Jean », « première épître de Jean »,
 * « l'évangile selon Matthieu », « Isaïe », « 1 Co », « Romans »…
 */
export function findBook(raw: string): BibleBook | null {
  let s = fold(raw)
    .replace(/[.,;:]+$/g, "")
    .replace(/^(l |le |la |les )/, "")
    .replace(/\b(epitre|lettre)s?\s+(de|du|des|aux|a)\s+(saint\s+)?/g, "")
    .replace(/\bevangile\s+(de|selon)\s+(saint\s+)?/g, "")
    .replace(/\blivre\s+(de|du|des|d)\s+/g, "")
    .replace(/\bsaint\s+/g, "")
    .trim();
  const m = s.match(/^(\S+)\s+(.+)$/);
  if (m && ORDINALS[m[1]!]) s = `${ORDINALS[m[1]!]} ${m[2]!.replace(/^(epitre|lettre)\s+(de|du|des|aux|a)\s+/, "")}`;
  return BY_KEY.get(s) ?? null;
}

export interface ParsedReference {
  book: string;
  chapter: number;
  verseStart: number | null;
  verseEnd: number | null;
}

/** Vérifie qu'une référence est possible (livre connu, chapitre existant, versets plausibles). */
export function validateReference(
  bookRaw: string,
  chapter: number | null | undefined,
  verseStart?: number | null,
  verseEnd?: number | null,
): ParsedReference | null {
  const book = findBook(bookRaw);
  if (!book) return null;
  const ch = chapter ?? (book.chapters === 1 ? 1 : null);
  if (ch == null || !Number.isInteger(ch) || ch < 1 || ch > book.chapters) return null;
  const vs = verseStart ?? null;
  let ve = verseEnd ?? null;
  if (vs != null && (!Number.isInteger(vs) || vs < 1 || vs > 176)) return null;
  if (ve != null && (!Number.isInteger(ve) || ve > 176 || vs == null || ve < vs)) ve = null;
  if (ve === vs) ve = null;
  return { book: book.name, chapter: ch, verseStart: vs, verseEnd: ve };
}

/** « Jean 15:5 », « Jean 15:1-8 », « Psaume 23 », « Jude 3 ». */
export function formatReference(r: ParsedReference): string {
  const book = r.book === "Psaumes" ? "Psaume" : r.book;
  const single = BOOKS.find((b) => b.name === r.book)?.chapters === 1;
  if (single && r.verseStart != null) {
    return `${book} ${r.verseStart}${r.verseEnd ? `-${r.verseEnd}` : ""}`;
  }
  if (r.verseStart == null) return `${book} ${r.chapter}`;
  return `${book} ${r.chapter}:${r.verseStart}${r.verseEnd ? `-${r.verseEnd}` : ""}`;
}

// ── Détection dans le texte transcrit ──────────────────────────────────────────────────

/** Version « pliée » du texte (sans accents, minuscules) avec la correspondance des positions. */
function foldWithMap(text: string): { folded: string; map: number[] } {
  let folded = "";
  const map: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    const f = c === "œ" || c === "Œ" ? "oe" : c.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    for (const ch of f) {
      folded += ch === "’" ? "'" : ch;
      map.push(i);
    }
  }
  map.push(text.length);
  return { folded, map };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Noms complets uniquement (pas les abréviations de deux lettres, trop ambiguës à l'oral).
const SPOKEN_NAMES = [...new Set(BOOKS.flatMap((b) => [b.name, ...b.aliases.filter((a) => a.length > 3 && !/^\d/.test(a))]))]
  .map((n) => fold(n).replace(/^\d\s+/, ""))
  .sort((a, b) => b.length - a.length);
const BOOK_ALT = [...new Set(SPOKEN_NAMES)].map(escapeRe).join("|");

const REF_RE = new RegExp(
  String.raw`(?<![\p{L}\d])` +
    String.raw`(?:(?<ord>1|2|3|1er|1re|1ere|premiere?|deuxieme|seconde?|troisieme|i{1,3})\s+)?` +
    String.raw`(?:(?:epitre|lettre)\s+(?:de|du|des|aux|a)\s+(?:saint\s+)?|evangile\s+(?:de|selon)\s+(?:saint\s+)?|livre\s+(?:de|du|des|d')\s*)?` +
    String.raw`(?<book>${BOOK_ALT})` +
    String.raw`\s*,?\s+(?:au\s+)?(?:chapitre\s+)?(?<ch>\d{1,3})` +
    String.raw`(?:\s*(?::|\.|,\s*(?:versets?\s+)?|\s+versets?\s+|\s+v\.?\s*)(?<vs>\d{1,3})` +
    String.raw`(?:\s*(?:-|a|au|et)\s*(?:versets?\s+|v\.?\s*)?(?<ve>\d{1,3}))?)?` +
    String.raw`(?![\p{L}\d])`,
  "giu",
);

export interface DetectedReference extends ParsedReference {
  /** Texte exact tel qu'il apparaît dans la transcription. */
  match: string;
  index: number;
}

export function detectReferences(text: string): DetectedReference[] {
  const { folded, map } = foldWithMap(text);
  const out: DetectedReference[] = [];
  for (const m of folded.matchAll(REF_RE)) {
    const g = m.groups!;
    const bookText = g.ord ? `${g.ord} ${g.book}` : g.book!;
    const ref = validateReference(bookText, Number(g.ch), g.vs ? Number(g.vs) : null, g.ve ? Number(g.ve) : null);
    if (!ref) continue;
    const start = map[m.index!]!;
    const end = map[m.index! + m[0].length] ?? text.length;
    out.push({ ...ref, match: text.slice(start, end), index: start });
  }
  return out;
}

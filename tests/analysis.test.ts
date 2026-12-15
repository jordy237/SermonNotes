import { describe, expect, it } from "vitest";
import { assemble, assignTopics } from "../worker/services/analysis/assemble";
import { planBlocks, type TimedSegment } from "../worker/services/analysis/blocks";
import { blockOutputSchema, extractJson, finalOutputSchema } from "../worker/services/analysis/schemas";
import { buildMatcher, validateBlock } from "../worker/services/analysis/validate";

const SEGMENTS: TimedSegment[] = [
  { start: 0, end: 30, text: "Bonjour à tous. Ouvrons nos Bibles dans Jean chapitre 15 verset 5." },
  { start: 30, end: 60, text: "Je suis le cep, vous êtes les sarments. Celui qui demeure en moi porte beaucoup de fruit." },
  { start: 60, end: 90, text: "Demeurer, mes amis, ce n'est pas faire plus d'efforts : c'est rester attaché à Jésus chaque jour." },
  { start: 90, end: 120, text: "Parlons maintenant de la prière, qui est le lieu où l'on demeure." },
];

const block = (over: Record<string, unknown>) =>
  blockOutputSchema.parse({ contextSummary: "Résumé", topics: [], bibleRefs: [], ...over });

describe("lecture des réponses du modèle", () => {
  it("extrait le JSON même entouré de texte, en bloc ```json ou avec des virgules finales", () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
    expect(extractJson('Voici :\n```json\n{"a": [1, 2]}\n```')).toEqual({ a: [1, 2] });
    expect(extractJson('Réponse : {"a": [1, 2,], } fin')).toEqual({ a: [1, 2] });
    expect(() => extractJson("pas de JSON")).toThrow();
  });

  it("tolère des champs manquants ou mal typés", () => {
    const b = blockOutputSchema.parse({ topics: [{ title: 12, summary: "ok", ideas: "pas une liste" }], bibleRefs: [{ book: "Jean", chapter: "15" }] });
    expect(b.topics[0]!.title).toBe("12");
    expect(b.topics[0]!.ideas).toEqual([]);
    expect(b.bibleRefs[0]!.chapter).toBe(15);
    expect(b.bibleRefs[0]!.type).toBe("reference");
  });
});

describe("paroles du prédicateur", () => {
  const m = buildMatcher(SEGMENTS);
  it("retrouve une phrase mot pour mot, même avec une ponctuation ou une casse différentes", () => {
    const q = m.find("demeurer mes amis ce n'est pas faire plus d'efforts");
    expect(q?.text).toBe("Demeurer, mes amis, ce n'est pas faire plus d'efforts");
    expect(q?.start).toBe(60);
  });
  it("retrouve une phrase à cheval sur deux passages", () => {
    expect(m.find("porte beaucoup de fruit. Demeurer, mes amis")?.start).toBe(30);
  });
  it("arrête une citation qui déborde de quelques mots sur la phrase suivante", () => {
    expect(m.find("Je suis le cep, vous êtes les sarments. Celui qui")?.text).toBe("Je suis le cep, vous êtes les sarments.");
  });
    it("rejette une reformulation et une phrase trop courte", () => {
    expect(m.find("Rester attaché à Jésus demande plus d'efforts chaque jour")).toBeNull();
    expect(m.find("Bonjour à tous")).toBeNull();
  });
});

describe("validation d'un bloc", () => {
  it("garde les citations exactes et écarte les citations inventées", () => {
    const r = validateBlock(
      block({
        topics: [
          {
            title: "Demeurer en Christ",
            start: "0:31",
            summary: "Le prédicateur explique ce que signifie demeurer.",
            quotes: ["Celui qui demeure en moi porte beaucoup de fruit.", "Sans la prière, la vie chrétienne est impossible, dit le pasteur."],
          },
        ],
      }),
      SEGMENTS,
    );
    expect(r.topics[0]!.quotes.map((q) => q.text)).toEqual(["Celui qui demeure en moi porte beaucoup de fruit."]);
    expect(r.rejected.quotes).toBe(1);
    expect(r.topics[0]!.start).toBe(30); // ramené au début du passage le plus proche
  });

  it("détecte les références dites explicitement, sans IA", () => {
    const r = validateBlock(block({ topics: [{ title: "Intro", summary: "Intro" }] }), SEGMENTS);
    expect(r.refs).toEqual([
      expect.objectContaining({ reference: "Jean 15:5", source: "detected", type: "reference", timestamp: 0 }),
    ]);
  });

  it("rejette les références impossibles et les allusions incertaines", () => {
    const r = validateBlock(
      block({
        bibleRefs: [
          { book: "Jean", chapter: 22, verseStart: 1, type: "reference", confidence: 0.9 },
          { book: "Livre de Moroni", chapter: 10, type: "reference", confidence: 0.9 },
          { book: "Colossiens", chapter: 2, verseStart: 7, type: "allusion", confidence: 0.4 },
          { book: "Galates", chapter: 2, verseStart: 20, type: "allusion", confidence: 0.85, timestamp: "1:05" },
        ],
      }),
      SEGMENTS,
    );
    expect(r.refs.map((x) => x.reference)).toEqual(["Jean 15:5", "Galates 2:20"]);
    expect(r.refs[1]).toMatchObject({ type: "allusion", source: "ai", timestamp: 65 });
    expect(r.rejected.refs).toBe(3);
  });

  it("ne présente jamais une paraphrase comme une citation biblique", () => {
    const r = validateBlock(
      block({
        bibleRefs: [
          // Citation exacte des mots prononcés → acceptée comme citation.
          { book: "Jean", chapter: 15, verseStart: 5, type: "explicit_quote", quotation: "Je suis le cep, vous êtes les sarments", confidence: 0.95 },
          // « Citation » que le prédicateur n'a pas prononcée → requalifiée.
          { book: "Psaumes", chapter: 1, verseStart: 3, type: "explicit_quote", quotation: "Il est comme un arbre planté près d'un courant d'eau", confidence: 0.9 },
        ],
      }),
      SEGMENTS,
    );
    const jean = r.refs.find((x) => x.reference === "Jean 15:5")!;
    expect(jean).toMatchObject({ type: "explicit_quote", source: "detected", quotation: "Je suis le cep, vous êtes les sarments." });
    const ps = r.refs.find((x) => x.reference === "Psaume 1:3")!;
    expect(ps).toMatchObject({ type: "allusion", quotation: null });
  });

  it("garantit au moins un thème par bloc", () => {
    const r = validateBlock(block({ topics: [{ title: "", summary: "" }] }), SEGMENTS);
    expect(r.topics).toHaveLength(1);
    expect(r.topics[0]!.start).toBe(0);
  });
});

describe("découpage en blocs", () => {
  it("fait des blocs d'environ 12 minutes et rattache un dernier bloc trop court", () => {
    const segs = Array.from({ length: 240 }, (_, i) => ({ start: i * 30, end: (i + 1) * 30, text: "parole ".repeat(40) }));
    const blocks = planBlocks(segs);
    expect(blocks.length).toBeGreaterThanOrEqual(9);
    expect(blocks.length).toBeLessThanOrEqual(11);
    expect(blocks[0]!.start).toBe(0);
    expect(blocks[blocks.length - 1]!.end).toBe(7200);
    blocks.slice(1).forEach((b, i) => expect(b.firstSegment).toBe(blocks[i]!.lastSegment + 1));
  });
});

describe("regroupement en chapitres", () => {
  it("couvre tous les thèmes dans l'ordre, même si l'IA en oublie ou les mélange", () => {
    expect(assignTopics([{ title: "A", subtitle: "", topics: [1, 2], summary: "" }, { title: "B", subtitle: "", topics: [4, 5], summary: "" }], 5)).toEqual([0, 0, 0, 1, 1]);
    expect(assignTopics([{ title: "A", subtitle: "", topics: [3, 4], summary: "" }, { title: "B", subtitle: "", topics: [1, 2], summary: "" }], 4)).toEqual([0, 0, 0, 0]);
    expect(assignTopics([{ title: "A", subtitle: "", topics: [99], summary: "" }], 3)).toBeNull();
  });

  it("assemble des chapitres contigus de 0 à la fin, avec leurs références", () => {
    const b1 = validateBlock(
      block({
        topics: [
          { title: "Le cep et les sarments", start: "0:00", summary: "S1", keyPoints: ["Demeurer"] },
          { title: "Demeurer", start: "1:00", summary: "S2", keyPoints: ["demeurer", "Prier"] },
          { title: "La prière", start: "1:30", summary: "S3" },
        ],
      }),
      SEGMENTS,
    );
    const final = finalOutputSchema.parse({
      title: "Demeurer en lui",
      chapters: [
        { title: "Le cep", topics: [1, 2], summary: "Résumé 1" },
        { title: "La prière", topics: [3], summary: "Résumé 2" },
      ],
      conclusion: { synthesis: "Synthèse", reflectionQuestions: ["Où demeurez-vous ?"] },
    });
    const a = assemble([b1], final, 120);
    expect(a.chapters.map((c) => [c.title, c.start, c.end])).toEqual([
      ["Le cep", 0, 90],
      ["La prière", 90, 120],
    ]);
    expect(a.chapters[0]!.keyPoints).toEqual(["Demeurer", "Prier"]); // doublons retirés
    expect(a.chapters[0]!.subheadings).toHaveLength(2);
    expect(a.chapters[0]!.refs.map((r) => r.reference)).toEqual(["Jean 15:5"]);
    expect(a.suggestedTitle).toBe("Demeurer en lui");
    expect(a.reflectionQuestions).toEqual(["Où demeurez-vous ?"]);
  });

  it("se replie sur un chapitre par bloc si la synthèse de l'IA est inutilisable", () => {
    const b = validateBlock(block({ topics: [{ title: "T", start: "0:00", summary: "S" }] }), SEGMENTS);
    const a = assemble([b, b], null, 240);
    expect(a.chapters.length).toBeGreaterThanOrEqual(1);
    expect(a.chapters[0]!.start).toBe(0);
    expect(a.chapters[a.chapters.length - 1]!.end).toBe(240);
  });
});

import { describe, expect, it } from "vitest";
import type { SermonDetail, SermonStructure } from "../shared/types";
import { buildDocument, parseContent } from "../src/lib/document";

const sermon: SermonDetail = {
  id: "s1", title: "Demeurer en Christ", preacher: "Pasteur Samuel", sermonDate: "2026-12-13", church: null, eventContext: "Culte",
  duration: 3600, status: "structured", createdAt: "", subtitle: null, mainTheme: null, mainBibleReference: "Jean 15:5",
  description: null, personalNotes: "privé", language: "fr", updatedAt: "", recording: null, transcript: null, chapterCount: 1, lastPdf: null,
};

const structure: SermonStructure = {
  suggestedTitle: null, introduction: "Intro", centralTheme: "", objective: "",
  conclusion: { synthesis: "", exhortations: [], lessons: [], reflectionQuestions: [], applications: [] },
  conclusionNotes: null, provider: null, model: null, createdAt: "",
  chapters: [{
    id: "c1", number: 1, title: "Le cep", subtitle: null, start: 0, end: 600, summary: "Résumé", content: "### A\nTexte\n- un\n- deux",
    subheadings: [{ title: "A", start: 0 }, { title: "B", start: 300 }], arguments: [], keyPoints: [], applications: [],
    pastorQuotes: [], personalNotes: "privé", origin: "ai", refs: [],
  }],
};

describe("modèle du document", () => {
  it("analyse le développement en titres, paragraphes et listes", () => {
    expect(parseContent("### Titre\nUne phrase\nqui continue.\n- a\n- b\n\nAutre paragraphe.")).toEqual([
      { kind: "heading", text: "Titre" },
      { kind: "paragraph", text: "Une phrase qui continue." },
      { kind: "list", items: ["a", "b"] },
      { kind: "paragraph", text: "Autre paragraphe." },
    ]);
  });

  it("omet les champs facultatifs vides et les sections vides", () => {
    const d = buildDocument(sermon, structure, null, { includeTranscript: true });
    expect(d.cover.church).toBeNull();
    expect(d.conclusion).toBeNull();
    expect(d.transcript).toBeNull();
    expect(d.toc.map((t) => t.label)).toEqual(["Introduction", "1. Le cep", "A"]);
  });

  it("n'inclut jamais les notes personnelles", () => {
    const d = buildDocument(sermon, structure, null, { includeTranscript: false });
    expect(JSON.stringify(d)).not.toContain("privé");
  });

  it("ajoute l'annexe seulement si demandée", () => {
    const seg = [{ index: 0, start: 0, end: 30, text: "Bonjour", edited: false, original: "Bonjour", review: [] }];
    expect(buildDocument(sermon, structure, seg, { includeTranscript: false }).transcript).toBeNull();
    const d = buildDocument(sermon, structure, seg, { includeTranscript: true });
    expect(d.transcript).toEqual([{ time: "0:00", text: "Bonjour" }]);
    expect(d.toc.at(-1)?.label).toBe("Annexe : transcription intégrale");
  });
});

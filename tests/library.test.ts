import { describe, expect, it } from "vitest";
import {
  buildFtsQuery, cleanSnippet, facetKey, libraryQuerySchema, mergeFacet, shouldReindex, splitHighlights,
} from "../shared/library";

describe("recherche plein texte", () => {
  it("neutralise la syntaxe FTS5 et cherche les mots ensemble", () => {
    expect(buildFtsQuery('") OR * NEAR(')).toBe('"OR" "NEAR"*');
    expect(buildFtsQuery("  ")).toBeNull();
    expect(buildFtsQuery("*:()")).toBeNull();
  });
  it("cherche les mots par préfixe et les nombres exactement, sauf le dernier mot", () => {
    expect(buildFtsQuery("prière persévérante")).toBe('"prière"* "persévérante"*');
    expect(buildFtsQuery("Jean 15 5")).toBe('"Jean"* "15" "5"*');
    expect(buildFtsQuery("de la foi")).toBe('"de" "la" "foi"*');
  });
  it("limite la recherche à une colonne", () => {
    expect(buildFtsQuery("Jean 15", "refs")).toBe('{refs} : ("Jean"* "15"*)');
    expect(buildFtsQuery("cep", "body")).toBe('{body} : ("cep"*)');
  });
  it("découpe un extrait surligné sans interpréter de HTML", () => {
    expect(splitHighlights("…la \u0002prière\u0003 <b>x</b>")).toEqual([
      { text: "…la ", hit: false },
      { text: "prière", hit: true },
      { text: " <b>x</b>", hit: false },
    ]);
  });
  it("nettoie les marques de mise en forme des extraits", () => {
    expect(cleanSnippet("…### La \u0002prière\u0003\n- un point")).toBe("… La \u0002prière\u0003 un point");
  });
});

describe("filtres", () => {
  it("regroupe les variantes d'écriture (majuscules accentuées comprises)", () => {
    expect(facetKey(" Église  Évangélique ")).toBe(facetKey("église évangélique"));
    expect(mergeFacet([
      { value: "Église Évangélique de Liège", count: 7 },
      { value: "Église évangélique de Liège", count: 1 },
      { value: "Assemblée de Namur", count: 2 },
    ])).toEqual([
      { value: "Église Évangélique de Liège", count: 8 },
      { value: "Assemblée de Namur", count: 2 },
    ]);
  });
  it("valide les paramètres", () => {
    expect(libraryQuerySchema.safeParse({ status: "ready", year: "2026" }).success).toBe(true);
    expect(libraryQuerySchema.safeParse({ status: "inconnu" }).success).toBe(false);
    expect(libraryQuerySchema.safeParse({ year: "26" }).success).toBe(false);
    expect(libraryQuerySchema.parse({ q: "   " }).q).toBeUndefined();
  });
});

describe("mise à jour de l'index", () => {
  it("réindexe après une modification, pas après chaque étape intermédiaire", () => {
    expect(shouldReindex("PATCH", "/api/sermons/abc")).toBe("abc");
    expect(shouldReindex("DELETE", "/api/sermons/abc")).toBe("abc");
    expect(shouldReindex("POST", "/api/sermons/abc/transcription/complete")).toBe("abc");
    expect(shouldReindex("POST", "/api/sermons/abc/analysis/finalize")).toBe("abc");
    expect(shouldReindex("PATCH", "/api/sermons/abc/chapters/c1")).toBe("abc");
    expect(shouldReindex("PATCH", "/api/sermons/abc/transcript/segments/4")).toBe("abc"); // correction manuelle
    expect(shouldReindex("POST", "/api/sermons/abc/transcription/start")).toBeNull();
    expect(shouldReindex("GET", "/api/sermons/abc")).toBeNull();
    expect(shouldReindex("POST", "/api/sermons/abc/transcription/segments/12")).toBeNull();
    expect(shouldReindex("POST", "/api/sermons/abc/analysis/blocks/3")).toBeNull();
    expect(shouldReindex("POST", "/api/sermons/abc/pdfs")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { BOOKS, detectReferences, findBook, formatReference, validateReference } from "../shared/bible";

describe("livres", () => {
  it("contient les 66 livres", () => {
    expect(BOOKS).toHaveLength(66);
    expect(BOOKS.reduce((n, b) => n + b.chapters, 0)).toBe(1190); // 1189 + Joël compté avec 4 chapitres (numérotation hébraïque)
  });

  it("reconnaît les variantes orales et écrites", () => {
    expect(findBook("Jean")?.name).toBe("Jean");
    expect(findBook("1 Jean")?.name).toBe("1 Jean");
    expect(findBook("première épître de Jean")?.name).toBe("1 Jean");
    expect(findBook("la deuxième lettre aux Corinthiens")?.name).toBe("2 Corinthiens");
    expect(findBook("l'évangile selon Matthieu")?.name).toBe("Matthieu");
    expect(findBook("Isaïe")?.name).toBe("Ésaïe");
    expect(findBook("Esaie")?.name).toBe("Ésaïe");
    expect(findBook("psaume")?.name).toBe("Psaumes");
    expect(findBook("Romans")?.name).toBe("Romains");
    expect(findBook("Actes des apôtres")?.name).toBe("Actes");
    expect(findBook("Hezekiah")).toBeNull();
  });
});

describe("validation", () => {
  it("rejette les références impossibles", () => {
    expect(validateReference("Jean", 22, 1)).toBeNull(); // Jean n'a que 21 chapitres
    expect(validateReference("Livre de Moroni", 1)).toBeNull();
    expect(validateReference("Romains", 8, 300)).toBeNull();
    expect(validateReference("Romains", 8, 28, 30)).toEqual({ book: "Romains", chapter: 8, verseStart: 28, verseEnd: 30 });
  });
  it("corrige un intervalle incohérent et accepte les livres à un seul chapitre", () => {
    expect(validateReference("Romains", 8, 28, 20)?.verseEnd).toBeNull();
    expect(validateReference("Jude", null, 3)).toEqual({ book: "Jude", chapter: 1, verseStart: 3, verseEnd: null });
  });
  it("formate à la française", () => {
    expect(formatReference({ book: "Jean", chapter: 15, verseStart: 1, verseEnd: 8 })).toBe("Jean 15:1-8");
    expect(formatReference({ book: "Psaumes", chapter: 23, verseStart: null, verseEnd: null })).toBe("Psaume 23");
    expect(formatReference({ book: "Jude", chapter: 1, verseStart: 3, verseEnd: null })).toBe("Jude 3");
  });
});

describe("détection dans une transcription", () => {
  const refs = (t: string) => detectReferences(t).map((r) => formatReference(r));

  it("lit les formes orales courantes", () => {
    expect(refs("Ouvrons Jean chapitre 15 verset 5 ensemble.")).toEqual(["Jean 15:5"]);
    expect(refs("Lisons Romains 8, versets 28 à 30.")).toEqual(["Romains 8:28-30"]);
    expect(refs("comme dans Jean 3:16 et dans Éphésiens 2.8")).toEqual(["Jean 3:16", "Éphésiens 2:8"]);
    expect(refs("Le psaume 23 nous rassure.")).toEqual(["Psaume 23"]);
    expect(refs("Dans 1 Corinthiens 13 verset 4, Paul dit")).toEqual(["1 Corinthiens 13:4"]);
    expect(refs("la première épître de Jean chapitre 4 verset 8")).toEqual(["1 Jean 4:8"]);
    expect(refs("Ésaïe 53, 5")).toEqual(["Ésaïe 53:5"]);
  });

  it("ignore les faux positifs et les chapitres impossibles", () => {
    expect(refs("Jean-Baptiste est venu. Jean disait que…")).toEqual([]);
    expect(refs("Marc est arrivé à 10 heures.")).toEqual([]);
    expect(refs("Jean 45 verset 2")).toEqual([]);
  });

  it("renvoie le texte exact de la transcription", () => {
    const d = detectReferences("Lisons Ésaïe 53, 5 ensemble")[0]!;
    expect(d.match).toBe("Ésaïe 53, 5");
  });
});

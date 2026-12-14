import { describe, expect, it } from "vitest";
import {
  assembleFullText,
  buildInitialPrompt,
  cleanWhisperText,
  estimateNeurons,
  estimateSegmentCount,
  nextQuotaReset,
} from "../worker/services/transcription";

describe("estimation du quota", () => {
  it("compte ≈ 5 600 neurones pour 2 h d'audio", () => {
    expect(Math.round(estimateNeurons(2 * 3600))).toBe(5596);
    expect(estimateSegmentCount(2 * 3600)).toBe(240);
    expect(estimateSegmentCount(10)).toBe(1);
  });

  it("calcule la prochaine remise à zéro à minuit UTC", () => {
    expect(nextQuotaReset(new Date("2026-12-14T21:30:00Z"))).toBe("2026-12-15T00:00:00.000Z");
    expect(nextQuotaReset(new Date("2026-12-31T23:59:00Z"))).toBe("2027-01-01T00:00:00.000Z");
  });
});

describe("nettoyage du texte Whisper", () => {
  it("retire les sous-titres fantômes appris par Whisper", () => {
    expect(cleanWhisperText(" Sous-titrage Société Radio-Canada")).toBe("");
    expect(cleanWhisperText("Amen. Sous-titres réalisés par la communauté d'Amara.org")).toBe("Amen.");
    expect(cleanWhisperText("Sous-titrage ST' 501")).toBe("");
  });

  it("retire « Merci d'avoir regardé » seulement si c'est tout le passage", () => {
    expect(cleanWhisperText("Merci d'avoir regardé cette vidéo !")).toBe("");
    expect(cleanWhisperText("Je vous dis merci d'avoir regardé à Jésus cette semaine.")).toBe(
      "Je vous dis merci d'avoir regardé à Jésus cette semaine.",
    );
  });

  it("ne touche pas aux paroles", () => {
    const t = "  Car Dieu a tant aimé le monde  qu'il a donné son Fils unique. ";
    expect(cleanWhisperText(t)).toBe("Car Dieu a tant aimé le monde qu'il a donné son Fils unique.");
    expect(cleanWhisperText(undefined)).toBe("");
  });
});

describe("assemblage", () => {
  it("assemble dans l'ordre et ignore les passages vides", () => {
    expect(assembleFullText([{ text: "Bonjour." }, { text: "" }, { text: null }, { text: " Amen. " }])).toBe("Bonjour. Amen.");
  });
});

describe("prompt initial", () => {
  it("contient le titre et le verset, et reste court", () => {
    const p = buildInitialPrompt({ title: "Demeurer en Christ", mainBibleReference: "Jean 15:5", language: "fr" });
    expect(p).toContain("Demeurer en Christ");
    expect(p).toContain("Jean 15:5");
    expect(p.length).toBeLessThanOrEqual(400);
    expect(buildInitialPrompt({ title: "Grace", mainBibleReference: null, language: "en" })).toBe("Grace");
  });
});

import { findGaps, splitRange } from "../worker/services/transcription";

describe("détection des trous", () => {
  it("ne signale rien quand tout est couvert", () => {
    expect(findGaps([{ start: 0, end: 30 }, { start: 30, end: 58.2 }, { start: 58.2, end: 65 }], 65)).toEqual([]);
  });
  it("trouve un passage manquant au milieu, au début ou à la fin", () => {
    expect(findGaps([{ start: 0, end: 30 }, { start: 60, end: 90 }], 90)).toEqual([{ start: 30, end: 60 }]);
    expect(findGaps([{ start: 28, end: 50 }], 50)).toEqual([{ start: 0, end: 28 }]);
    expect(findGaps([{ start: 0, end: 30 }], 45)).toEqual([{ start: 30, end: 45 }]);
  });
  it("découpe un long trou en morceaux de 30 s au plus", () => {
    const parts = splitRange({ start: 30, end: 100 });
    expect(parts).toHaveLength(3);
    expect(parts[0]!.start).toBe(30);
    expect(parts[2]!.end).toBe(100);
    expect(parts.every((p) => p.end - p.start <= 30)).toBe(true);
  });
});

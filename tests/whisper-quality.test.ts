import { describe, expect, it } from "vitest";
import { contextPrompt, detectLoop, isLowConfidence, parseReview, stripPromptEcho } from "../shared/whisper-quality";

describe("contexte donné à Whisper", () => {
  it("utilise la fin du passage précédent", () => {
    const prev = Array.from({ length: 80 }, (_, i) => `mot${i}`).join(" ");
    const p = contextPrompt({ previousText: prev, title: "Titre", mainBibleReference: null })!;
    expect(p.endsWith("mot79")).toBe(true);
    expect(p).not.toContain("mot0 ");
    expect(p.length).toBeLessThanOrEqual(240);
  });
  it("au premier passage : le titre et le verset, en phrase, jamais une liste de mots", () => {
    expect(contextPrompt({ previousText: null, title: "Demeurer en Christ", mainBibleReference: "Jean 15:5" })).toBe("Demeurer en Christ (Jean 15:5).");
    expect(contextPrompt({ previousText: "", title: " ", mainBibleReference: null })).toBeUndefined();
  });
});

describe("recopie du contexte", () => {
  const prompt = "et nous savons que toutes choses concourent au bien de ceux qui aiment Dieu";
  it("vide un passage qui n'est que le contexte recopié", () => {
    expect(stripPromptEcho("Toutes choses concourent au bien de ceux qui aiment Dieu.", prompt)).toEqual({ text: "", echo: true });
  });
  it("retire le contexte recopié en début de passage et garde la suite", () => {
    const r = stripPromptEcho("Concourent au bien de ceux qui aiment Dieu. Ouvrons maintenant Romains 8.", prompt);
    expect(r.echo).toBe(true);
    expect(r.text).toBe("Ouvrons maintenant Romains 8.");
  });
  it("ne touche pas un passage différent", () => {
    const t = "Ceux qui aiment Dieu marchent dans la lumière.";
    expect(stripPromptEcho(t, prompt)).toEqual({ text: t, echo: false });
  });
});

describe("boucles de répétition", () => {
  it("signale un groupe de mots répété en boucle", () => {
    expect(detectLoop("Et le Seigneur a dit. Et le Seigneur a dit. Et le Seigneur a dit. Et le Seigneur a dit.")).toBe(true);
  });
  it("accepte une courte exclamation répétée par le prédicateur", () => {
    expect(detectLoop("Il est fidèle ! Il est fidèle ! Il est fidèle ! Amen.")).toBe(false);
    expect(detectLoop("Alléluia, alléluia, alléluia !")).toBe(false);
  });
  it("accepte un texte normal", () => {
    expect(detectLoop("Demeurez en moi, et je demeurerai en vous. Comme le sarment ne peut de lui-même porter du fruit.")).toBe(false);
  });
});

describe("indices de confiance", () => {
  it("signale une probabilité faible, une compression élevée ou un nouveau décodage", () => {
    expect(isLowConfidence([{ text: "a", avg_logprob: -1.2 }])).toBe(true);
    expect(isLowConfidence([{ text: "a", compression_ratio: 2.8 }])).toBe(true);
    expect(isLowConfidence([{ text: "a", temperature: 0.4 }])).toBe(true);
    expect(isLowConfidence([{ text: "a", avg_logprob: -0.3, compression_ratio: 1.4, temperature: 0 }])).toBe(false);
  });
  it("reste neutre si le service ne fournit pas ces indices", () => {
    expect(isLowConfidence(undefined)).toBe(false);
    expect(isLowConfidence([{ text: "a" }])).toBe(false);
  });
  it("lit les raisons enregistrées", () => {
    expect(parseReview("retried,low_confidence,inconnu")).toEqual(["retried", "low_confidence"]);
    expect(parseReview(null)).toEqual([]);
  });
});

import { transcribeWithChecks, type WhisperResult } from "../worker/services/transcription";

function fakeWhisper(results: WhisperResult[]) {
  const calls: Array<{ initial_prompt?: string; beam_size: number }> = [];
  return {
    calls,
    run: async (p: { initial_prompt?: string; beam_size: number }) => {
      calls.push(p);
      return results[Math.min(calls.length - 1, results.length - 1)]!;
    },
  };
}
const ok = (text: string): WhisperResult => ({ text, segments: [{ text, avg_logprob: -0.2, compression_ratio: 1.3, temperature: 0 }] });
const unsure = (text: string): WhisperResult => ({ text, segments: [{ text, avg_logprob: -1.4, temperature: 0.6 }] });

describe("transcription d'un passage avec contrôle", () => {
  it("un résultat sûr : un seul appel, rien à vérifier", async () => {
    const w = fakeWhisper([ok("Ouvrons nos Bibles dans Jean 15.")]);
    const r = await transcribeWithChecks(w.run, "contexte précédent");
    expect(w.calls).toHaveLength(1);
    expect(w.calls[0]!.initial_prompt).toBe("contexte précédent");
    expect(r).toMatchObject({ text: "Ouvrons nos Bibles dans Jean 15.", review: [] });
  });

  it("une boucle : second essai sans contexte, gardé s'il est meilleur", async () => {
    const loop = "Et le Seigneur a dit. Et le Seigneur a dit. Et le Seigneur a dit. Et le Seigneur a dit.";
    const w = fakeWhisper([ok(loop), ok("Et le Seigneur a dit à Moïse de parler au peuple.")]);
    const r = await transcribeWithChecks(w.run, "contexte");
    expect(w.calls).toHaveLength(2);
    expect(w.calls[1]!.initial_prompt).toBeUndefined();
    expect(w.calls[1]!.beam_size).toBeGreaterThan(w.calls[0]!.beam_size);
    expect(r.text).toBe("Et le Seigneur a dit à Moïse de parler au peuple.");
    expect(r.review).toEqual(["retried"]);
  });

  it("si le second essai boucle aussi : on garde le premier et on le signale", async () => {
    const loop = "Gloire à Dieu au plus haut. Gloire à Dieu au plus haut. Gloire à Dieu au plus haut.";
    const w = fakeWhisper([ok(loop), ok(loop)]);
    const r = await transcribeWithChecks(w.run, "contexte");
    expect(r.text).toBe(loop);
    expect(r.review).toEqual(["repetition"]);
  });

  it("un passage peu sûr reste signalé si le second essai l'est aussi", async () => {
    const w = fakeWhisper([unsure("Il a parlé de la grâce."), unsure("Il a parlé de la grâce !")]);
    const r = await transcribeWithChecks(w.run, undefined);
    expect(w.calls).toHaveLength(2);
    expect(r.text).toBe("Il a parlé de la grâce.");
    expect(r.review).toEqual(["low_confidence"]);
  });

  it("le contexte recopié est retiré et un second essai est fait", async () => {
    const prompt = "nous savons que toutes choses concourent au bien de ceux qui aiment Dieu";
    const w = fakeWhisper([ok("Toutes choses concourent au bien de ceux qui aiment Dieu."), ok("Prions ensemble.")]);
    const r = await transcribeWithChecks(w.run, prompt);
    expect(r).toMatchObject({ text: "Prions ensemble.", review: ["retried"] });
  });

  it("retire les phrases fantômes connues de Whisper", async () => {
    const w = fakeWhisper([ok("Sous-titres réalisés par la communauté d'Amara.org")]);
    expect((await transcribeWithChecks(w.run, undefined)).text).toBe("");
  });
});

import { describe, expect, it } from "vitest";
import { detectFormat, mergeSegments, parseClock, parseTranscript } from "../shared/transcript-import";

describe("parseClock", () => {
  it("lit les formats courants", () => {
    expect(parseClock("0:05")).toBe(5);
    expect(parseClock("12:05")).toBe(725);
    expect(parseClock("1:02:03")).toBe(3723);
    expect(parseClock("00:01:02,500")).toBe(62.5);
    expect(parseClock("00:01:02.25")).toBe(62.25);
  });
  it("rejette les valeurs impossibles", () => {
    expect(parseClock("1:75")).toBeNull();
    expect(parseClock("abc")).toBeNull();
    expect(parseClock("1:60:00")).toBeNull();
  });
});

const YOUTUBE_MULTILINE = `0:00
Bonjour à tous et bienvenue.
0:04
Ouvrons nos Bibles dans Jean chapitre 3.
0:09
[Musique]
0:31
Le verset 16 nous dit que Dieu a tant aimé le monde.
1:05
Car Dieu a tant aimé le monde qu'il a donné son Fils.
1:40
Amen.`;

const YOUTUBE_INLINE = `0:00 Bonjour à tous
0:03 nous allons prier
1:02:10 Que Dieu vous bénisse.`;

const SRT = `1
00:00:00,000 --> 00:00:04,000
Bonjour à tous.

2
00:00:04,000 --> 00:00:09,500
Ouvrons nos Bibles.
`;

const VTT = `WEBVTT
Kind: captions
Language: fr

00:00:00.000 --> 00:00:03.000
bonjour à tous

00:00:03.000 --> 00:00:06.000
bonjour à tous et bienvenue

00:00:06.000 --> 00:00:09.000
<c>ouvrons</c> nos Bibles
`;

describe("détection du format", () => {
  it("reconnaît chaque format", () => {
    expect(detectFormat(YOUTUBE_MULTILINE)).toBe("youtube");
    expect(detectFormat(YOUTUBE_INLINE)).toBe("youtube");
    expect(detectFormat(SRT)).toBe("srt");
    expect(detectFormat(VTT)).toBe("vtt");
    expect(detectFormat("Un texte sans aucun timestamp.\n\nDeuxième paragraphe.")).toBe("plain");
  });
});

describe("import YouTube", () => {
  it("conserve le texte mot pour mot, retire [Musique] et regroupe en passages", () => {
    const r = parseTranscript(YOUTUBE_MULTILINE);
    expect(r.hasTimestamps).toBe(true);
    expect(r.fullText).not.toContain("[Musique]");
    expect(r.fullText).toContain("Car Dieu a tant aimé le monde qu'il a donné son Fils.");
    expect(r.segments[0]!.start).toBe(0);
    // Regroupement ~30 s : 0:00–0:31, 0:31–1:05, 1:05–1:40, 1:40
    expect(r.segments.map((s) => s.start)).toEqual([0, 31, 65, 100]);
    expect(r.segments[0]!.end).toBe(31);
    expect(r.duration).toBe(100);
  });

  it("lit le format sur une ligne avec des heures", () => {
    const r = parseTranscript(YOUTUBE_INLINE);
    expect(r.segments[0]!.text).toBe("Bonjour à tous nous allons prier");
    expect(r.segments[r.segments.length - 1]!.start).toBe(3730);
  });

  it("ne confond pas une référence biblique en début de ligne avec un timestamp", () => {
    const r = parseTranscript(`10:00\nLisons ensemble\n3:16 Car Dieu a tant aimé le monde\n10:20\nAmen`);
    expect(r.fullText).toContain("3:16 Car Dieu a tant aimé le monde");
    expect(r.segments.every((s) => s.start >= 600)).toBe(true);
  });
});

describe("import de sous-titres", () => {
  it("lit un SRT", () => {
    const r = parseTranscript(SRT);
    expect(r.format).toBe("srt");
    expect(r.fullText).toBe("Bonjour à tous. Ouvrons nos Bibles.");
    expect(r.duration).toBe(9.5);
  });

  it("dédoublonne les VTT automatiques et retire les balises", () => {
    const r = parseTranscript(VTT);
    expect(r.fullText).toBe("bonjour à tous et bienvenue ouvrons nos Bibles");
  });
});

describe("texte brut", () => {
  it("découpe par paragraphes sans timestamps", () => {
    const r = parseTranscript("Premier paragraphe.\n\nSecond paragraphe.");
    expect(r.hasTimestamps).toBe(false);
    expect(r.duration).toBeNull();
    expect(r.segments).toHaveLength(2);
  });
});

describe("mergeSegments", () => {
  it("force une coupure au-delà du double de la cible", () => {
    const segs = Array.from({ length: 30 }, (_, i) => ({ start: i * 5, end: null, text: "mot" }));
    const merged = mergeSegments(segs, 30);
    expect(merged.every((s, i) => i === merged.length - 1 || s.end! - s.start <= 60)).toBe(true);
  });
});

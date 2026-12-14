import { describe, expect, it } from "vitest";
import { acceptedExtension, createSermonSchema, sermonMetadataSchema } from "../shared/sermon";
import { sniffContainer } from "../src/lib/media";

const bytes = (...parts: Array<string | number[]>) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe("signature des fichiers", () => {
  it("reconnaît MP4/M4A, WAV et MP3", () => {
    expect(sniffContainer(bytes([0, 0, 0, 0x20], "ftypM4A ", [0, 0, 0, 0]))).toBe("mp4");
    expect(sniffContainer(bytes("RIFF", [0, 0, 0, 0], "WAVEfmt "))).toBe("wav");
    expect(sniffContainer(bytes("ID3", [3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe("mp3");
    expect(sniffContainer(bytes([0xff, 0xfb, 0x90, 0x00]))).toBe("mp3");
  });
  it("rejette un fichier quelconque renommé", () => {
    expect(sniffContainer(bytes("%PDF-1.7", [0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull();
    expect(sniffContainer(new Uint8Array())).toBeNull();
  });
  it("n'accepte que les extensions prévues", () => {
    expect(acceptedExtension("Zoom_0.M4A")).toBe("m4a");
    expect(acceptedExtension("video.mov")).toBeNull();
    expect(acceptedExtension("sans-extension")).toBeNull();
  });
});

describe("métadonnées d'un enseignement", () => {
  const base = { title: "La grâce", preacher: "Pasteur Ruth", sermonDate: "2026-12-13" };

  it("exige titre, pasteur et date", () => {
    expect(sermonMetadataSchema.safeParse(base).success).toBe(true);
    expect(sermonMetadataSchema.safeParse({ ...base, title: " " }).success).toBe(false);
    expect(sermonMetadataSchema.safeParse({ ...base, preacher: "" }).success).toBe(false);
    expect(sermonMetadataSchema.safeParse({ ...base, sermonDate: "13/12/2026" }).success).toBe(false);
  });

  it("transforme les champs facultatifs vides en null et applique la langue par défaut", () => {
    const r = sermonMetadataSchema.parse({ ...base, church: "  ", subtitle: "" });
    expect(r.church).toBeNull();
    expect(r.subtitle).toBeNull();
    expect(r.language).toBe("fr");
  });

  it("refuse une langue inconnue", () => {
    expect(sermonMetadataSchema.safeParse({ ...base, language: "xx" }).success).toBe(false);
  });
});

describe("source", () => {
  const metadata = { title: "La grâce", preacher: "Pasteur Ruth", sermonDate: "2026-12-13" };
  it("valide une source fichier", () => {
    const ok = createSermonSchema.safeParse({
      metadata,
      source: { type: "file", fileName: "a.m4a", fileType: "audio/mp4", fileSize: 10, duration: 60, fingerprint: "a".repeat(64) },
    });
    expect(ok.success).toBe(true);
    const bad = createSermonSchema.safeParse({
      metadata,
      source: { type: "file", fileName: "a.m4a", fileType: "audio/mp4", fileSize: 10, duration: 60, fingerprint: "zz" },
    });
    expect(bad.success).toBe(false);
  });
  it("refuse une transcription vide ou un lien invalide", () => {
    expect(createSermonSchema.safeParse({ metadata, source: { type: "pasted_text", text: "court" } }).success).toBe(false);
    expect(
      createSermonSchema.safeParse({ metadata, source: { type: "pasted_text", text: "x".repeat(50), sourceUrl: "pas un lien" } }).success,
    ).toBe(false);
  });
});

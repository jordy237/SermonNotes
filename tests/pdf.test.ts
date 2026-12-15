import { describe, expect, it } from "vitest";
import { pdfFileName, pdfSafeText } from "../src/lib/pdf/buildPdf";

describe("PDF", () => {
  it("remplace les caractères absents des polices sans toucher aux mots", () => {
    expect(pdfSafeText("Amen ! Jésus : « paix »")).toBe("Amen ! Jésus : « paix »");
    expect(pdfSafeText("Gloire à Dieu 🙏✨")).toBe("Gloire à Dieu ");
    expect(pdfSafeText("‘cœur’")).toBe("’cœur’");
  });
  it("produit un nom de fichier sûr", () => {
    expect(pdfFileName("Demeurer en Christ : Jean 15/5 ?", "2026-12-13", false)).toBe("2026-12-13 Demeurer en Christ Jean 15 5.pdf");
    expect(pdfFileName("L'œuvre", "2026-12-13", true)).toBe("2026-12-13 L œuvre avec transcription.pdf");
  });
});

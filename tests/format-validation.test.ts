import { describe, expect, it } from "vitest";
import { formatDuration, formatSermonDate, formatTimestamp } from "../src/lib/format";
import { loginSchema } from "../worker/lib/validation";

describe("formatage", () => {
  it("formate les durées d'enseignement", () => {
    expect(formatDuration(27)).toBe("moins d'une minute");
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(47 * 60)).toBe("47 min");
    expect(formatDuration(2 * 3600)).toBe("2 h");
    expect(formatDuration(3600 + 52 * 60 + 10)).toBe("1 h 52");
    expect(formatDuration(3600 + 5 * 60)).toBe("1 h 05");
  });

  it("formate les timestamps audio", () => {
    expect(formatTimestamp(0)).toBe("0:00");
    expect(formatTimestamp(725)).toBe("12:05");
    expect(formatTimestamp(3725)).toBe("1:02:05");
  });

  it("formate une date civile sans décalage de fuseau", () => {
    expect(formatSermonDate("2026-12-13")).toBe("13 décembre 2026");
    expect(formatSermonDate("2026-01-01")).toBe("1 janvier 2026");
  });
});

describe("validation de la connexion", () => {
  it("normalise l'e-mail", () => {
    const r = loginSchema.parse({ email: "  Pasteur@Eglise.ORG ", password: "x" });
    expect(r.email).toBe("pasteur@eglise.org");
  });

  it("rejette les entrées invalides", () => {
    expect(loginSchema.safeParse({ email: "pas-un-email", password: "x" }).success).toBe(false);
    expect(loginSchema.safeParse({ email: "a@b.org", password: "" }).success).toBe(false);
    expect(loginSchema.safeParse({ email: "a@b.org", password: "x".repeat(300) }).success).toBe(false);
    expect(loginSchema.safeParse(null).success).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import {
  base64ToBytes,
  DUMMY_PASSWORD_HASH,
  hashPassword,
  MAX_PBKDF2_ITERATIONS,
  randomToken,
  sha256Hex,
  timingSafeEqual,
  verifyPassword,
} from "../worker/lib/crypto";

describe("hachage des mots de passe", () => {
  it("vérifie le bon mot de passe et rejette les autres", async () => {
    const hash = await hashPassword("un mot de passe solide", 20_000);
    expect(hash.startsWith("pbkdf2-sha256$20000$")).toBe(true);
    expect(await verifyPassword("un mot de passe solide", hash)).toBe(true);
    expect(await verifyPassword("un mot de passe Solide", hash)).toBe(false);
    expect(await verifyPassword("", hash)).toBe(false);
  });

  it("utilise un sel différent à chaque hachage", async () => {
    const a = await hashPassword("identique", 10_000);
    const b = await hashPassword("identique", 10_000);
    expect(a).not.toBe(b);
  });

  it("plafonne les itérations à la limite des Workers", async () => {
    const hash = await hashPassword("x".repeat(12), 999_999);
    expect(hash.split("$")[1]).toBe(String(MAX_PBKDF2_ITERATIONS));
  });

  it("rejette les empreintes mal formées sans lever d'exception", async () => {
    for (const bad of ["", "plain", "md5$1$a$b", "pbkdf2-sha256$abc$AAAA$AAAA", "pbkdf2-sha256$1000000$AAAA$AAAA", "pbkdf2-sha256$1000$!!$!!"]) {
      expect(await verifyPassword("x", bad)).toBe(false);
    }
  });

  it("l'empreinte factice est bien formée et ne correspond à rien", async () => {
    const parts = DUMMY_PASSWORD_HASH.split("$");
    expect(base64ToBytes(parts[2]!).length).toBe(16);
    expect(base64ToBytes(parts[3]!).length).toBe(32);
    expect(await verifyPassword("", DUMMY_PASSWORD_HASH)).toBe(false);
  });
});

describe("utilitaires", () => {
  it("génère des jetons URL-safe et uniques", () => {
    const a = randomToken();
    const b = randomToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });

  it("calcule un SHA-256 hexadécimal", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("compare en temps constant", () => {
    expect(timingSafeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(timingSafeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(timingSafeEqual(new Uint8Array([1]), new Uint8Array([1, 2]))).toBe(false);
  });
});

import { dummyPasswordHash, effectiveIterations, hashIterations } from "../worker/lib/crypto";

describe("coût du hachage réglable", () => {
  it("borne le réglage et le lit dans une empreinte", async () => {
    expect(effectiveIterations(5)).toBe(10_000);
    expect(effectiveIterations(250_000)).toBe(100_000);
    expect(hashIterations(await hashPassword("mot-de-passe-test", 20_000))).toBe(20_000);
    expect(hashIterations("autre$format")).toBeNull();
  });
  it("l'empreinte factice a le même coût que le réglage", () => {
    expect(hashIterations(dummyPasswordHash(30_000))).toBe(30_000);
  });
});

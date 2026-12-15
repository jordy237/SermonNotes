import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { sameOriginGuard, securityHeaders } from "../worker/middleware/security";
import { assertSessionConfig } from "../worker/lib/session";
import type { Env } from "../worker/env";

function app() {
  const a = new Hono();
  a.use("*", securityHeaders as never, sameOriginGuard as never);
  a.use("/auth/*", bodyLimit({ maxSize: 1024, onError: (c) => c.json({}, 413) }));
  a.post("/auth/login", async (c) => c.json({ len: (await c.req.text()).length }));
  a.post("/x", (c) => c.json({ ok: true }));
  a.get("/x", (c) => c.json({ ok: true }));
  return a;
}
const URL_ = "https://app.exemple.org";

describe("protection contre les requêtes d'un autre site", () => {
  it("accepte la même origine et les lectures", async () => {
    expect((await app().request(`${URL_}/x`, { method: "POST", headers: { Origin: URL_ } })).status).toBe(200);
    expect((await app().request(`${URL_}/x`, { headers: { Origin: "https://ailleurs.example" } })).status).toBe(200);
  });
  it("refuse une origine étrangère ou une requête marquée cross-site", async () => {
    expect((await app().request(`${URL_}/x`, { method: "POST", headers: { Origin: "https://ailleurs.example" } })).status).toBe(403);
    expect((await app().request(`${URL_}/x`, { method: "POST", headers: { "Sec-Fetch-Site": "cross-site" } })).status).toBe(403);
    expect((await app().request(`${URL_}/x`, { method: "DELETE", headers: { Origin: "null" } })).status).toBe(403);
  });
  it("ajoute les en-têtes de sécurité", async () => {
    const r = await app().request(`${URL_}/x`);
    expect(r.headers.get("x-frame-options")).toBe("DENY");
    expect(r.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(r.headers.get("cache-control")).toBe("no-store");
  });
});

describe("taille des requêtes", () => {
  it("refuse un corps trop gros avant de le traiter", async () => {
    const big = "x".repeat(5000);
    expect((await app().request(`${URL_}/auth/login`, { method: "POST", body: big, headers: { Origin: URL_ } })).status).toBe(413);
    expect((await app().request(`${URL_}/auth/login`, { method: "POST", body: "{}", headers: { Origin: URL_ } })).status).toBe(200);
  });
});

describe("configuration des sessions", () => {
  const env = (e: Partial<Env>) => e as Env;
  it("exige le poivre en production", () => {
    expect(() => assertSessionConfig(env({}))).toThrow(/SESSION_PEPPER/);
    expect(() => assertSessionConfig(env({ SESSION_PEPPER: "court" }))).toThrow();
    expect(() => assertSessionConfig(env({ SESSION_PEPPER: "x".repeat(32) }))).not.toThrow();
  });
  it("le tolère en développement", () => {
    expect(() => assertSessionConfig(env({ ENVIRONMENT: "development" }))).not.toThrow();
  });
});

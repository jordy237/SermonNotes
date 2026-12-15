import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AppContext } from "./env";
import { HttpError } from "./lib/http";
import { requireAuth, requireRole } from "./middleware/auth";
import { sameOriginGuard, securityHeaders } from "./middleware/security";
import { adminRoutes } from "./routes/admin";
import { authRoutes } from "./routes/auth";
import { dashboardRoutes } from "./routes/dashboard";
import { sermonRoutes } from "./routes/sermons";
import { transcriptionRoutes } from "./routes/transcription";
import { analysisRoutes } from "./routes/analysis";
import { editorRoutes } from "./routes/editor";
import { libraryRoutes } from "./routes/library";
import { reindexSermon } from "./services/search";
import { shouldReindex } from "../shared/library";
import type { AppConfig } from "../shared/types";
import { intVar } from "./lib/http";

const app = new Hono<AppContext>().basePath("/api");

app.use("*", securityHeaders);
app.use("*", sameOriginGuard);
// Taille des requêtes plafonnée avant lecture : 16 Ko pour la connexion et l'inscription
// (publiques), 8 Mo ailleurs (un morceau d'audio fait ~1 Mo, une transcription collée ≤ 4 Mo).
const tooLarge = (c: Context<AppContext>) =>
  c.json({ error: { code: "payload_too_large", message: "Requête trop volumineuse." } }, 413);
app.use("/auth/*", bodyLimit({ maxSize: 16 * 1024, onError: tooLarge }));
app.use("*", bodyLimit({ maxSize: 8 * 1024 * 1024, onError: tooLarge }));

// Public
app.get("/health", (c) => c.json({ ok: true, app: c.env.APP_NAME }));
app.route("/auth", authRoutes);

// Protégé : toute route déclarée après ce middleware exige une session.
app.use("/dashboard/*", requireAuth);
app.route("/dashboard", dashboardRoutes);
app.use("/admin/*", requireAuth, requireRole("admin"));
app.route("/admin", adminRoutes);
app.use("/sermons/*", requireAuth);
app.use("/sermons", requireAuth);
// Index de recherche : remis à jour après chaque modification réussie d'un enseignement.
app.use("/sermons/*", async (c, next) => {
  await next();
  const id = c.res.ok ? shouldReindex(c.req.method, c.req.path) : null;
  if (id) await reindexSermon(c.env.DB, id);
});
app.use("/sermons", async (c, next) => {
  await next();
  if (c.req.method === "POST" && c.res.status === 201) {
    const body = (await c.res.clone().json().catch(() => null)) as { id?: string } | null;
    if (body?.id) await reindexSermon(c.env.DB, body.id);
  }
});
app.route("/sermons", transcriptionRoutes);
app.route("/sermons", analysisRoutes);
app.route("/sermons", editorRoutes);
app.route("/sermons", sermonRoutes);
app.use("/library/*", requireAuth);
app.use("/library", requireAuth);
app.route("/library", libraryRoutes);
app.get("/config", requireAuth, (c) =>
  c.json<AppConfig>({
    maxFileMb: intVar(c.env.MAX_FILE_MB, 4096),
    defaultLanguage: c.env.DEFAULT_LANGUAGE || "fr",
  }),
);

app.notFound((c) => c.json({ error: { code: "not_found", message: "Ressource introuvable." } }, 404));

app.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json({ error: { code: err.code, message: err.message } }, err.status);
  }
  console.error("Erreur non gérée", err);
  return c.json({ error: { code: "internal_error", message: "Une erreur interne est survenue." } }, 500);
});

export default {
  fetch: app.fetch,
  // Phase 3 : queue(batch, env, ctx) pour la transcription, scheduled() pour la reprise quotidienne.
} satisfies ExportedHandler<AppContext["Bindings"]>;

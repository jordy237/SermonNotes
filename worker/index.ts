import { Hono } from "hono";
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
import type { AppConfig } from "../shared/types";
import { intVar } from "./lib/http";

const app = new Hono<AppContext>().basePath("/api");

app.use("*", securityHeaders);
app.use("*", sameOriginGuard);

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
app.route("/sermons", transcriptionRoutes);
app.route("/sermons", analysisRoutes);
app.route("/sermons", editorRoutes);
app.route("/sermons", sermonRoutes);
app.get("/config", requireAuth, (c) =>
  c.json<AppConfig>({
    maxFileMb: intVar(c.env.MAX_FILE_MB, 4096),
    defaultLanguage: c.env.DEFAULT_LANGUAGE || "fr",
  }),
);
// Phases suivantes : /chapters, /analysis, /usage…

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

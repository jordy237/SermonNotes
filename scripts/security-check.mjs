#!/usr/bin/env node
// Contrôle de sécurité de SermonNotes, à lancer contre l'application locale ou en ligne.
//
//   npm run check:security -- http://localhost:5173
//   npm run check:security -- https://sermonnotes.<vous>.workers.dev
//
// Sans identifiants, seuls les contrôles publics sont faits (aucune donnée créée ni modifiée).
// Identifiants facultatifs (variables d'environnement) pour aller plus loin :
//   SN_EMAIL / SN_PASSWORD     un compte éditeur ou administrateur ;
//   SN_EMAIL2 / SN_PASSWORD2   un second compte, propriétaire d'au moins un enseignement :
//                              vérifie que le premier compte ne peut ni le lire ni le modifier ;
//   SN_READER / SN_READER_PASSWORD   un compte lecteur : vérifie qu'il ne peut rien modifier.
// Option --rate-limit : vérifie le blocage après des échecs de connexion, sur une adresse
// fictive (aucun vrai compte n'est bloqué).
//
// Aucun appel n'est destructif : jamais de DELETE sur un enseignement existant.

const args = process.argv.slice(2);
const base = (args.find((a) => /^https?:\/\//.test(a)) ?? "http://localhost:5173").replace(/\/$/, "");
const withRateLimit = args.includes("--rate-limit");
const origin = new URL(base).origin;
const https = base.startsWith("https://");
const FAKE_ID = "00000000-0000-4000-8000-000000000000";

let failures = 0;
let passes = 0;
const ok = (label) => {
  passes++;
  console.log(`  ✓ ${label}`);
};
const ko = (label, detail = "") => {
  failures++;
  console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`);
};
const check = (cond, label, detail) => (cond ? ok(label) : ko(label, detail));
const section = (t) => console.log(`\n${t}`);

async function call(method, path, { cookie, body, headers = {}, raw } = {}) {
  const h = { Accept: "application/json", ...headers };
  for (const k of Object.keys(h)) if (h[k] === undefined) delete h[k];
  if (method !== "GET" && !("Origin" in headers)) h.Origin = origin;
  if (body !== undefined && !raw) h["Content-Type"] = "application/json";
  if (cookie) h.Cookie = cookie;
  const res = await fetch(base + path, {
    method,
    headers: h,
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    redirect: "manual",
  });
  let json = null;
  try {
    json = await res.clone().json();
  } catch {
    /* pas de JSON */
  }
  return { res, json, status: res.status };
}

async function login(email, password) {
  const { res, status } = await call("POST", "/api/auth/login", { body: { email, password } });
  const set = res.headers.getSetCookie?.() ?? [];
  const cookieLine = set.find((c) => /sn_session=/.test(c));
  if (status !== 200 || !cookieLine) return null;
  return { cookie: cookieLine.split(";")[0], line: cookieLine };
}

// ─────────────────────────────────────────────────────────────────────────────────────────
console.log(`Contrôle de sécurité de ${base}`);

section("Disponibilité et en-têtes");
{
  const health = await call("GET", "/api/health");
  check(health.status === 200, "l'API répond (/api/health)", `statut ${health.status}`);
  const h = health.res.headers;
  check(h.get("x-content-type-options") === "nosniff", "API : X-Content-Type-Options nosniff");
  check(h.get("x-frame-options") === "DENY", "API : X-Frame-Options DENY");
  check(/default-src 'none'/.test(h.get("content-security-policy") ?? ""), "API : politique de contenu restrictive");
  check((h.get("cache-control") ?? "").includes("no-store"), "API : réponses jamais mises en cache");

  const page = await fetch(base + "/", { headers: { Accept: "text/html", "Sec-Fetch-Mode": "navigate" } });
  const csp = page.headers.get("content-security-policy") ?? "";
  if (/localhost|127\.0\.0\.1/.test(base) && !csp) {
    console.log("  · pages : en-têtes non appliqués par le serveur de développement (normal) ; testez la version en ligne ou `vite preview`");
  } else {
    check(/script-src 'self'/.test(csp) && !/script-src[^;]*unsafe/.test(csp), "pages : scripts limités au site lui-même", csp || "absente");
    check(/frame-ancestors 'none'/.test(csp), "pages : affichage dans un cadre interdit");
    check(page.headers.get("x-content-type-options") === "nosniff", "pages : X-Content-Type-Options nosniff");
    if (https) check(/max-age=\d{7,}/.test(page.headers.get("strict-transport-security") ?? ""), "pages : HTTPS imposé (HSTS)");
  }
}

section("Accès sans connexion (tout doit être refusé)");
{
  const routes = [
    ["GET", "/api/auth/me"],
    ["GET", "/api/dashboard/stats"],
    ["GET", "/api/library"],
    ["GET", "/api/library/facets"],
    ["GET", "/api/config"],
    ["GET", "/api/admin/users"],
    ["POST", "/api/admin/users/x/approve", {}],
    ["POST", "/api/sermons", {}],
    ["GET", `/api/sermons/${FAKE_ID}`],
    ["GET", `/api/sermons/${FAKE_ID}/transcript`],
    ["GET", `/api/sermons/${FAKE_ID}/analysis`],
    ["GET", `/api/sermons/${FAKE_ID}/transcription`],
    ["PATCH", `/api/sermons/${FAKE_ID}`, {}],
    ["POST", `/api/sermons/${FAKE_ID}/chapters`, {}],
    ["POST", `/api/sermons/${FAKE_ID}/transcription/start`, {}],
    ["POST", `/api/sermons/${FAKE_ID}/analysis/start`, {}],
    ["DELETE", `/api/sermons/${FAKE_ID}`],
  ];
  const wrong = [];
  for (const [m, p, b] of routes) {
    const r = await call(m, p, { body: b });
    if (r.status !== 401) wrong.push(`${m} ${p} → ${r.status}`);
  }
  check(wrong.length === 0, `${routes.length} routes protégées répondent 401`, wrong.join(", "));
  const forged = await call("GET", "/api/auth/me", { cookie: "__Host-sn_session=faux; sn_session=faux" });
  check(forged.status === 401, "un faux cookie de session est refusé");
}

section("Protection contre les requêtes d'un autre site");
{
  const a = await call("POST", "/api/auth/logout", { body: {}, headers: { Origin: "https://site-malveillant.example" } });
  check(a.status === 403, "origine étrangère refusée", `statut ${a.status}`);
  const b = await call("POST", "/api/auth/logout", { body: {}, headers: { Origin: undefined, "Sec-Fetch-Site": "cross-site" } });
  check(b.status === 403, "requête marquée cross-site refusée", `statut ${b.status}`);
}

section("Connexion");
{
  const big = await call("POST", "/api/auth/login", { body: { email: "a@exemple.org", password: "x".repeat(20_000) } });
  check(big.status === 413, "requête trop volumineuse refusée avant lecture", `statut ${big.status}`);
  const unknown = await call("POST", "/api/auth/login", { body: { email: `inconnu-${Date.now()}@exemple.org`, password: "pas-le-bon" } });
  check(unknown.status === 401, "identifiants inconnus refusés");
  const msg = unknown.json?.error?.message ?? "";
  check(/incorrect/i.test(msg) && !/existe|inconnu|introuvable/i.test(msg), "le message ne dit pas si le compte existe", msg);

  if (withRateLimit) {
    const email = `limite-${Date.now()}@exemple.org`;
    let blocked = 0;
    for (let i = 0; i < 7; i++) {
      const r = await call("POST", "/api/auth/login", { body: { email, password: `mauvais-${i}` } });
      if (r.status === 429) blocked++;
    }
    check(blocked >= 1, "blocage après plusieurs échecs (429)", `${blocked} blocage(s) sur 7 essais`);
  } else {
    console.log("  · limite d'essais non testée (ajoutez --rate-limit)");
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────
const A = process.env.SN_EMAIL && (await login(process.env.SN_EMAIL, process.env.SN_PASSWORD ?? ""));
if (process.env.SN_EMAIL && !A) ko("connexion avec SN_EMAIL / SN_PASSWORD", "échec : vérifiez les identifiants");

if (A) {
  section("Session (compte SN_EMAIL)");
  const line = A.line.toLowerCase();
  check(line.includes("httponly"), "cookie inaccessible au JavaScript (HttpOnly)");
  check(line.includes("samesite=lax") || line.includes("samesite=strict"), "cookie SameSite");
  if (https) {
    check(line.includes("secure"), "cookie Secure");
    check(A.cookie.startsWith("__Host-"), "cookie préfixé __Host- (lié au domaine exact)");
  }
  const me = await call("GET", "/api/auth/me", { cookie: A.cookie });
  check(me.status === 200 && !("passwordHash" in (me.json?.user ?? {})), "profil renvoyé sans donnée sensible");
  const role = me.json?.user?.role;
  if (role && role !== "admin") {
    const adm = await call("GET", "/api/admin/users", { cookie: A.cookie });
    check(adm.status === 403, "administration refusée à un non-administrateur", `statut ${adm.status}`);
  }
  const inj = await call("GET", `/api/library?q=${encodeURIComponent('") OR 1=1 -- NEAR(*')}`, { cookie: A.cookie });
  check(inj.status === 200, "recherche : saisie piégée traitée comme du texte", `statut ${inj.status}`);
  const bad = await call("GET", "/api/library?status=';DROP TABLE sermons;--", { cookie: A.cookie });
  check(bad.status === 400, "paramètres de filtre invalides refusés", `statut ${bad.status}`);

  // Accès croisé : A ne doit rien voir ni modifier des enseignements de B.
  const B = process.env.SN_EMAIL2 && (await login(process.env.SN_EMAIL2, process.env.SN_PASSWORD2 ?? ""));
  if (process.env.SN_EMAIL2 && !B) ko("connexion avec SN_EMAIL2 / SN_PASSWORD2");
  if (B) {
    section("Cloisonnement entre utilisateurs");
    const listB = await call("GET", "/api/library?limit=1", { cookie: B.cookie });
    const idB = listB.json?.items?.[0]?.id;
    if (!idB) {
      console.log("  · le second compte n'a aucun enseignement : contrôle impossible");
    } else if (role === "admin") {
      console.log("  · SN_EMAIL est administrateur (il voit tout, c'est voulu) : utilisez un compte éditeur pour ce contrôle");
    } else {
      const probes = [
        ["GET", `/api/sermons/${idB}`],
        ["GET", `/api/sermons/${idB}/transcript`],
        ["GET", `/api/sermons/${idB}/analysis`],
        ["GET", `/api/sermons/${idB}/transcription`],
        ["PATCH", `/api/sermons/${idB}`, {}],
        ["PATCH", `/api/sermons/${idB}/analysis`, {}],
        ["POST", `/api/sermons/${idB}/pdfs`, { variant: "study", pageCount: 1 }],
      ];
      const leaks = [];
      for (const [m, p, b] of probes) {
        const r = await call(m, p, { cookie: A.cookie, body: b });
        if (r.status !== 404) leaks.push(`${m} ${p.replace(idB, ":id")} → ${r.status}`);
      }
      check(leaks.length === 0, "les enseignements d'un autre compte sont introuvables (404)", leaks.join(", "));
      const listA = await call("GET", "/api/library?limit=60&all=1", { cookie: A.cookie });
      check(!(listA.json?.items ?? []).some((i) => i.id === idB), "la bibliothèque ne montre pas ceux d'un autre compte");
      const searchA = await call("GET", `/api/library?q=${encodeURIComponent(listB.json.items[0].title)}`, { cookie: A.cookie });
      check(!(searchA.json?.items ?? []).some((i) => i.id === idB), "la recherche ne trouve pas ceux d'un autre compte");
    }
  }

  // Lecteur : consultation seulement.
  const R = process.env.SN_READER && (await login(process.env.SN_READER, process.env.SN_READER_PASSWORD ?? ""));
  if (process.env.SN_READER && !R) ko("connexion avec SN_READER / SN_READER_PASSWORD");
  if (R) {
    section("Rôle lecteur");
    const writes = [
      ["POST", "/api/sermons", { metadata: {}, source: {} }],
      ["PATCH", `/api/sermons/${FAKE_ID}`, {}],
      ["POST", `/api/sermons/${FAKE_ID}/transcription/start`, {}],
      ["POST", `/api/sermons/${FAKE_ID}/analysis/start`, {}],
      ["DELETE", `/api/sermons/${FAKE_ID}`],
      ["GET", "/api/admin/users"],
    ];
    const wrong = [];
    for (const [m, p, b] of writes) {
      const r = await call(m, p, { cookie: R.cookie, body: b });
      if (r.status !== 403) wrong.push(`${m} ${p} → ${r.status}`);
    }
    check(wrong.length === 0, "toute modification est refusée (403)", wrong.join(", "));
  }

  section("Déconnexion");
  const out = await call("POST", "/api/auth/logout", { cookie: A.cookie, body: {} });
  check(out.status === 200, "déconnexion acceptée");
  const after = await call("GET", "/api/auth/me", { cookie: A.cookie });
  check(after.status === 401, "l'ancien cookie ne fonctionne plus après déconnexion");
} else if (!process.env.SN_EMAIL) {
  console.log("\n· Contrôles avec compte non faits (définissez SN_EMAIL et SN_PASSWORD pour les ajouter).");
}

console.log(`\n${passes} contrôle(s) réussi(s), ${failures} échec(s).`);
process.exit(failures ? 1 : 0);

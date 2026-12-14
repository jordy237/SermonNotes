#!/usr/bin/env node
// Crée (ou met à jour) le compte administrateur privé.
//
//   npm run admin:create -- --email vous@exemple.org --name "Votre nom"          (base locale)
//   npm run admin:create -- --email vous@exemple.org --name "Votre nom" --remote (production)
//
// Le mot de passe est demandé de façon masquée (ou lu dans SERMONNOTES_ADMIN_PASSWORD).
// Il est haché localement (PBKDF2-SHA256, 100 000 itérations, sel aléatoire) : seule
// l'empreinte est envoyée à D1. Le mot de passe ne transite jamais en clair.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { webcrypto as crypto, randomUUID } from "node:crypto";

const args = process.argv.slice(2);
const arg = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const remote = args.includes("--remote");
const email = (arg("email") ?? "").trim().toLowerCase();
const name = (arg("name") ?? "Administrateur").trim();

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error("Usage : npm run admin:create -- --email vous@exemple.org [--name \"Nom\"] [--remote]");
  process.exit(1);
}

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => {
      if (s.includes(question)) rl.output.write(s);
      else rl.output.write("");
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

async function hashPassword(password, iterations = 100_000) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  const b64 = (u8) => Buffer.from(u8).toString("base64");
  return `pbkdf2-sha256$${iterations}$${b64(salt)}$${b64(new Uint8Array(bits))}`;
}

const sqlString = (s) => `'${String(s).replace(/'/g, "''")}'`;

let password = process.env.SERMONNOTES_ADMIN_PASSWORD;
if (!password) {
  password = await askHidden("Mot de passe (12 caractères minimum) : ");
  const confirm = await askHidden("Confirmez le mot de passe : ");
  if (password !== confirm) {
    console.error("Les mots de passe ne correspondent pas.");
    process.exit(1);
  }
}
if (password.length < 12) {
  console.error("Le mot de passe doit contenir au moins 12 caractères.");
  process.exit(1);
}

const hash = await hashPassword(password);
const sql = `INSERT INTO users (id, email, display_name, password_hash, auth_provider, role)
VALUES (${sqlString(randomUUID())}, ${sqlString(email)}, ${sqlString(name)}, ${sqlString(hash)}, 'password', 'admin')
ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash,
  display_name = excluded.display_name, role = 'admin', is_active = 1,
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');`;

const dir = mkdtempSync(join(tmpdir(), "sermonnotes-"));
const file = join(dir, "admin.sql");
try {
  writeFileSync(file, sql, { mode: 0o600 });
  execFileSync(
    "npx",
    ["wrangler", "d1", "execute", "sermonnotes-db", remote ? "--remote" : "--local", `--file=${file}`, "--yes"],
    { stdio: "inherit" },
  );
  console.log(`\n✔ Administrateur ${email} prêt (${remote ? "production" : "local"}).`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

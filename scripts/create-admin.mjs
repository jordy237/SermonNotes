
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { webcrypto as crypto, randomUUID } from "node:crypto";

// Arguments
const args = process.argv.slice(2);

const arg = (name) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
};

const remote = args.includes("--remote");
const email = (arg("email") ?? "").trim().toLowerCase();
const name = (arg("name") ?? "Administrateur").trim();

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error(
    'Usage : npm run admin:create -- --email vous@exemple.org [--name "Nom"] [--remote]'
  );
  process.exit(1);
}

// Demande du mot de passe
function askHidden(question) {
  return new Promise((resolve) => {
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });

    rl._writeToOutput = (value) => {
      if (value.includes(question)) {
        rl.output.write(value);
      }
    };

    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

// Hachage PBKDF2-SHA256
async function hashPassword(password, iterations = 100_000) {
  const salt = crypto.getRandomValues(new Uint8Array(16));

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations,
    },
    key,
    256
  );

  const base64 = (bytes) =>
    Buffer.from(bytes).toString("base64");

  return `pbkdf2-sha256$${iterations}$${base64(salt)}$${base64(
    new Uint8Array(bits)
  )}`;
}

// Protection SQL
const sqlString = (value) =>
  `'${String(value).replace(/'/g, "''")}'`;

// Mot de passe
let password = process.env.SERMONNOTES_ADMIN_PASSWORD;

if (!password) {
  password = await askHidden(
    "Mot de passe (12 caractères minimum) : "
  );

  const confirmation = await askHidden(
    "Confirmez le mot de passe : "
  );

  if (password !== confirmation) {
    console.error("Les mots de passe ne correspondent pas.");
    process.exit(1);
  }
}

if (password.length < 12) {
  console.error(
    "Le mot de passe doit contenir au moins 12 caractères."
  );
  process.exit(1);
}

// Empreinte du mot de passe
const hash = await hashPassword(password);

// Requête SQL
const sql = `
INSERT INTO users (
  id,
  email,
  display_name,
  password_hash,
  auth_provider,
  role
)
VALUES (
  ${sqlString(randomUUID())},
  ${sqlString(email)},
  ${sqlString(name)},
  ${sqlString(hash)},
  'password',
  'admin'
)
ON CONFLICT(email) DO UPDATE SET
  password_hash = excluded.password_hash,
  display_name = excluded.display_name,
  auth_provider = 'password',
  role = 'admin',
  is_active = 1,
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
`;

// Répertoire temporaire
const dir = mkdtempSync(join(tmpdir(), "sermonnotes-"));
const file = join(dir, "admin.sql");

// Chemin direct vers Wrangler
const wranglerPath = join(
  process.cwd(),
  "node_modules",
  "wrangler",
  "bin",
  "wrangler.js"
);

try {
  if (!existsSync(wranglerPath)) {
    throw new Error(
      `Wrangler introuvable : ${wranglerPath}. Exécute npm install.`
    );
  }

  writeFileSync(file, sql, {
    mode: 0o600,
  });

  console.log("\nCréation du compte administrateur...");

  // Exécution directe avec Node.js
  execFileSync(
    process.execPath,
    [
      wranglerPath,
      "d1",
      "execute",
      "sermonnotes-db",
      remote ? "--remote" : "--local",
      `--file=${file}`,
      "--yes",
    ],
    {
      stdio: "inherit",
      windowsHide: true,
      cwd: process.cwd(),
    }
  );

  console.log(
    `\n✔ Administrateur ${email} prêt (${
      remote ? "production" : "local"
    }).`
  );

} catch (error) {
  console.error(
    "\n❌ ERREUR LORS DE LA CRÉATION DU COMPTE"
  );

  console.error("Code :", error.code ?? "inconnu");
  console.error("Message :", error.message);

  if (error.stderr) {
    console.error(error.stderr.toString());
  }

  if (error.stdout) {
    console.error(error.stdout.toString());
  }

  process.exitCode = 1;

} finally {
  rmSync(dir, {
    recursive: true,
    force: true,
  });
}

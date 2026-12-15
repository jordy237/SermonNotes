#!/usr/bin/env node
// Sauvegarde de la base D1 dans un fichier .sql.
//
//   npm run db:backup              base en ligne (production)
//   npm run db:backup -- --local   base locale de développement
//
// L'export D1 refuse les bases contenant une table virtuelle (l'index de recherche FTS5).
// Procédure documentée par Cloudflare : retirer l'index, exporter, puis le recréer. Pendant
// ces quelques secondes, seule la recherche de la bibliothèque est indisponible ; l'index est
// recréé même si l'export échoue.
//
// Restauration dans une base vide :
//   npx wrangler d1 execute sermonnotes-db --remote --file=sauvegardes/<fichier>.sql
//   npx wrangler d1 execute sermonnotes-db --remote --file=scripts/search-index.sql
//
// Pour revenir en arrière sur la base existante, préférez Time Travel (30 jours, automatique) :
//   npx wrangler d1 time-travel info sermonnotes-db
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const DB = "sermonnotes-db";
const local = process.argv.includes("--local");
const where = local ? "--local" : "--remote";
const wrangler = join(process.cwd(), "node_modules", "wrangler", "bin", "wrangler.js");
if (!existsSync(wrangler)) {
  console.error("wrangler est introuvable : lancez d'abord `npm install` dans le dossier du projet.");
  process.exit(1);
}

const run = (args) =>
  execFileSync(process.execPath, [wrangler, "d1", ...args], { stdio: "inherit", windowsHide: true });

const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
mkdirSync("sauvegardes", { recursive: true });
const output = join("sauvegardes", `sermonnotes-${local ? "local" : "production"}-${stamp}.sql`);

console.log(`Sauvegarde de la base ${local ? "locale" : "en ligne"} vers ${output}\n`);
let exported = false;
try {
  console.log("1/3 Retrait temporaire de l'index de recherche…");
  run(["execute", DB, where, "--yes", "--command", "DROP TABLE IF EXISTS sermon_search;"]);
  console.log("\n2/3 Export…");
  run(["export", DB, where, `--output=${output}`]);
  exported = true;
} catch {
  console.error("\nL'export a échoué (voir le message ci-dessus).");
} finally {
  console.log("\n3/3 Recréation de l'index de recherche…");
  try {
    run(["execute", DB, where, "--yes", `--file=${join("scripts", "search-index.sql")}`]);
  } catch {
    console.error(
      "\n⚠ L'index de recherche n'a pas pu être recréé. Relancez :\n" +
        `  npx wrangler d1 execute ${DB} ${where} --file=scripts/search-index.sql`,
    );
    process.exitCode = 1;
  }
}

if (exported) {
  console.log(`\n✔ Sauvegarde enregistrée : ${output}`);
  console.log("  Elle contient les comptes (mots de passe hachés) et les enseignements : gardez-la en lieu sûr.");
} else {
  process.exitCode = 1;
}

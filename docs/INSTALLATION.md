# Installation locale

## Prérequis

- Node.js 20 ou plus récent (22 recommandé)
- Un compte Cloudflare (gratuit) — uniquement pour le déploiement ; le développement local fonctionne hors ligne

## Étapes

```bash
# 1. Dépendances
npm install

# 2. Secrets locaux
cp .dev.vars.example .dev.vars
# puis remplacez SESSION_PEPPER par une chaîne aléatoire (ex. : openssl rand -base64 48)

# 3. Base de données locale (stockée dans .wrangler/)
npm run db:migrate:local

# 4. Compte administrateur local
npm run admin:create -- --email vous@exemple.org --name "Votre nom"

# 5. (facultatif) données de démonstration
npx wrangler d1 execute sermonnotes-db --local --file=scripts/seed-demo.sql

# 6. Lancer l'application (interface + API dans le runtime Workers)
npm run dev        # transcription simulée, hors ligne
# ou
npx wrangler login # une seule fois
npm run dev:ai     # vraie transcription Whisper (consomme le quota gratuit du jour)
```

Ouvrez http://localhost:5173 et connectez-vous.

## Commandes utiles

| Commande | Effet |
| --- | --- |
| `npm run dev` | Serveur de développement, transcription simulée |
| `npm run dev:ai` | Serveur de développement avec le vrai Whisper |
| `npm test` | Tests unitaires |
| `npm run typecheck` | Vérification TypeScript (front, Worker, outils) |
| `npm run build` | Build de production dans `dist/` |
| `npm run preview` | Build puis exécution locale dans le runtime Workers |

## Remarque sur les dépendances

Le fichier `.npmrc` active `legacy-peer-deps` : le plugin React de Vite déclare des dépendances facultatives que la version actuelle de npm résout mal. C'est sans effet sur l'application.

Le projet utilise `@cloudflare/vite-plugin` en version 1.x, qui lit directement `wrangler.jsonc`. La version 2 impose un nouveau fichier `cloudflare.config.ts` ; la migration pourra se faire plus tard avec `npx cf migrate --bundler vite`.

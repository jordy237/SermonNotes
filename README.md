# SermonNotes

Application web privée qui transforme les enregistrements Zoom d'enseignements bibliques (prédications, études, retraites, conventions) en documents PDF structurés : transcription fidèle, chapitres, références bibliques, synthèse et questions de réflexion.

Hébergée entièrement sur Cloudflare (Workers, D1, R2, Queues, Workers AI), conçue pour fonctionner au maximum dans les offres gratuites.

## État d'avancement

| Phase | Contenu | État |
| --- | --- | --- |
| 1 | Architecture, design system, navigation, tableau de bord, authentification | ✅ Terminée |
| 2 | Importation des enregistrements, upload R2 | À venir |
| 3 | Transcription Whisper asynchrone | À venir |
| 4 | Structuration IA (chapitres, références bibliques) | À venir |
| 5 | Éditeur de contenu | À venir |
| 6 | Génération PDF | À venir |
| 7 | Bibliothèque, recherche, filtres | À venir |
| 8 | Tests, sécurité, déploiement final | À venir |

## Démarrage rapide

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run admin:create -- --email vous@exemple.org --name "Votre nom"
npm run dev
```

Détails : [docs/INSTALLATION.md](docs/INSTALLATION.md) — Mise en ligne : [docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md)

## Stack

- **Frontend** : React 19, TypeScript, Vite 8, Tailwind CSS 4, React Router 7, polices Literata et Public Sans auto-hébergées
- **Backend** : Cloudflare Worker (Hono), D1 (SQLite), R2, Queues, Workers AI
- **Tests** : Vitest

## Documentation

- [Architecture, schéma de données, limites et plan](docs/ARCHITECTURE.md)
- [Suivi des quotas Cloudflare](docs/LIMITES-CLOUDFLARE.md)
- [Installation locale](docs/INSTALLATION.md)
- [Déploiement](docs/DEPLOIEMENT.md)

## API (phase 1)

| Méthode | Route | Accès | Rôle |
| --- | --- | --- | --- |
| GET | `/api/health` | public | État du service |
| POST | `/api/auth/login` | public (limité à 5 échecs / 15 min) | Connexion, pose le cookie de session |
| POST | `/api/auth/logout` | — | Révoque la session |
| GET | `/api/auth/me` | connecté | Utilisateur courant |
| GET | `/api/dashboard/stats` | connecté | Compteurs, derniers enseignements, traitements, quota IA |

Toutes les réponses d'erreur ont la forme `{ "error": { "code", "message" } }`.

## Principes

1. **Fidélité** : la transcription n'est jamais résumée ni réécrite ; les contenus produits par l'IA sont stockés et affichés séparément des propos du pasteur et des citations bibliques.
2. **Sécurité** : aucun secret dans le navigateur, fichiers privés, sessions révocables.
3. **Sobriété** : quotas suivis, pas de traitement en double, reprise automatique après dépassement.

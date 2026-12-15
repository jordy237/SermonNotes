# SermonNotes

Application web privée qui transforme les enregistrements Zoom d'enseignements bibliques (prédications, études, retraites, conventions) en documents PDF structurés : transcription fidèle, chapitres, références bibliques, synthèse et questions de réflexion.

Hébergée sur Cloudflare (Workers, D1, Workers AI), conçue pour fonctionner au maximum dans les offres gratuites. **Aucun fichier n'est stocké en ligne** : la vidéo reste sur votre ordinateur, seul le texte est conservé, et les PDF sont générés à la demande (envoi vers Google Drive en option).

Sources acceptées : enregistrement Zoom (MP4, M4A, MP3, WAV), ou transcription existante (texte copié depuis YouTube, fichiers .srt / .vtt / .txt).

## État d'avancement

| Phase | Contenu | État |
| --- | --- | --- |
| 1 | Architecture, design system, navigation, tableau de bord, authentification | ✅ Terminée |
| 2 | Nouvel enseignement, vérification des fichiers, import de transcriptions YouTube/SRT/VTT, fiche | ✅ Terminée |
| 3 | Transcription Whisper (navigateur → Worker), pause/reprise, quota, relance | ✅ Terminée |
| 4 | Structuration IA : chapitres, références bibliques vérifiées, introduction, conclusion | ✅ Terminée |
| 5 | Éditeur deux colonnes, sauvegarde automatique, corrections vérifiées, aperçu du document | ✅ Terminée |
| 6 | PDF : couverture, sommaire cliquable paginé, chapitres, encadrés, conclusion, annexe ; deux versions | ✅ Terminée |
| 7 | Bibliothèque : cartes ou liste, recherche plein texte (titres, versets, transcriptions), filtres, tri, actions | ✅ Terminée |
| 8 | Sécurité (audit, contrôle rejouable), intégration continue, sauvegardes, mise en ligne | ✅ Terminée |

## Développement : deux modes

- `npm run dev` : transcription et structuration **simulées**, hors ligne, aucun quota consommé (idéal pour tester l'interface).
- `npm run dev:ai` : **vrais modèles** via Workers AI, Whisper et Mistral Small (exécutez d'abord `npx wrangler login` ; le quota gratuit du jour est consommé).

## Démarrage rapide

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run admin:create -- --email vous@exemple.org --name "Votre nom"
npm run dev
```

Autres commandes utiles :

```bash
npm test                                          # tests automatiques
npm run check:security -- http://localhost:5173   # contrôle de sécurité (aussi contre le site en ligne)
npm run db:backup                                 # sauvegarde de la base en ligne (--local : base locale)
```

Détails : [docs/INSTALLATION.md](docs/INSTALLATION.md) — Mise en ligne : [docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md)

## Stack

- **Frontend** : React 19, TypeScript, Vite 8, Tailwind CSS 4, React Router 7, polices Literata et Public Sans auto-hébergées, mediabunny (audio), pdfmake (PDF)
- **Backend** : Cloudflare Worker (Hono), D1 (SQLite), Workers AI
- **Tests** : Vitest

## Documentation

- [Architecture, schéma de données, limites et plan](docs/ARCHITECTURE.md)
- [Suivi des quotas Cloudflare](docs/LIMITES-CLOUDFLARE.md)
- [Installation locale](docs/INSTALLATION.md)
- [Déploiement](docs/DEPLOIEMENT.md)

## API

| Méthode | Route | Accès | Rôle |
| --- | --- | --- | --- |
| GET | `/api/health` | public | État du service |
| POST | `/api/auth/login` | public (limité à 5 échecs / 15 min) | Connexion, pose le cookie de session ; 403 si le compte attend sa validation ou est désactivé |
| POST | `/api/auth/register` | public (5 demandes / heure / IP) | Demande d'accès ; le compte reste en attente de validation |
| POST | `/api/auth/logout` | — | Révoque la session |
| GET | `/api/auth/me` | connecté | Utilisateur courant |
| GET | `/api/dashboard/stats` | connecté | Compteurs, derniers enseignements, traitements, quota IA |
| GET | `/api/config` | connecté | Taille maximale de fichier, langue par défaut |
| GET | `/api/admin/users` | admin | Demandes en attente et comptes |
| GET | `/api/admin/pending-count` | admin | Nombre de demandes en attente |
| POST | `/api/admin/users/:id/approve` | admin | Valide une demande avec un rôle (éditeur par défaut) |
| POST | `/api/admin/users/:id/reject` | admin | Refuse (supprime) une demande en attente |
| PATCH | `/api/admin/users/:id` | admin | Change le rôle ou active / désactive un compte |
| POST | `/api/sermons` | éditeur | Crée un enseignement (source : fichier local ou transcription importée) ; 409 si l'enregistrement existe déjà |
| GET | `/api/sermons/:id` | propriétaire / admin | Fiche complète |
| GET | `/api/sermons/:id/transcript` | propriétaire / admin | Passages datés de la transcription |
| DELETE | `/api/sermons/:id` | éditeur, propriétaire / admin | Supprime l'enseignement et tout son contenu |
| GET | `/api/sermons/:id/transcription` | propriétaire / admin | État : tâche, passages, budget du jour, estimation |
| POST | `/api/sermons/:id/transcription/start` | éditeur | Démarre ou reprend (vérifie l'empreinte du fichier) |
| POST | `/api/sermons/:id/transcription/segments/:index?start=&end=` | éditeur | Transcrit un morceau (corps : WAV 16 kHz en base64) ; 429 si quota atteint |
| POST | `/api/sermons/:id/transcription/pause` | éditeur | Met en pause |
| POST | `/api/sermons/:id/transcription/complete` | éditeur | Assemble la transcription (refusé s'il manque un passage) |
| GET | `/api/sermons/:id/analysis` | propriétaire / admin | Structure enregistrée, avancement, estimation du coût, fournisseur |
| POST | `/api/sermons/:id/analysis/start` | éditeur | Démarre, reprend ou (avec `force`) régénère la structuration |
| POST | `/api/sermons/:id/analysis/blocks/:index` | éditeur | Analyse une partie (~12 min), dans l'ordre ; 429 si quota atteint |
| POST | `/api/sermons/:id/analysis/finalize` | éditeur | Synthèse : chapitres, introduction, conclusion ; enregistrement |
| PATCH | `/api/sermons/:id` | éditeur | Informations de l'enseignement, notes personnelles |
| PATCH | `/api/sermons/:id/transcript/segments/:index` | éditeur | Corrige un passage (`text: null` rétablit l'original, toujours conservé) |
| PATCH | `/api/sermons/:id/analysis` | éditeur | Introduction, thème, objectif, conclusion, mot de la fin |
| POST | `/api/sermons/:id/chapters` | éditeur | Ajoute un chapitre (`afterId`) |
| PATCH / DELETE | `/api/sermons/:id/chapters/:chapterId` | éditeur | Modifie (paroles du prédicateur vérifiées mot pour mot) / supprime |
| PUT | `/api/sermons/:id/chapters/order` | éditeur | Réorganise les chapitres |
| POST / PATCH / DELETE | `/api/sermons/:id/references[/:refId]` | éditeur | Références bibliques (livre et chapitre vérifiés, mots prononcés vérifiés) |
| POST | `/api/sermons/:id/pdfs` | éditeur | Enregistre un téléchargement de PDF (historique ; le fichier n'est pas stocké) |
| POST | `/api/sermons/:id/transcription/reset` | éditeur | Refaire la transcription (supprime transcription et structure, garde l'enseignement) |
| GET | `/api/library` | connecté | Bibliothèque : `q`, `scope` (all, title, refs, body), `preacher`, `church`, `context`, `year`, `book`, `status`, `sort`, `offset`, `limit` ; `all=1` pour l'administrateur |
| GET | `/api/library/facets` | connecté | Valeurs proposées dans les filtres, avec leur nombre |

Toutes les réponses d'erreur ont la forme `{ "error": { "code", "message" } }`.

## Comptes et rôles

- **Inscription ouverte avec validation** : toute personne peut demander un accès sur `/inscription` ; le compte reste bloqué jusqu'à ce qu'un administrateur l'approuve dans **Utilisateurs** (bandeau sur le tableau de bord et pastille dans le menu).
- **Rôles** : *Administrateur* (tout, y compris les utilisateurs), *Éditeur* (crée, transcrit, modifie ses enseignements), *Lecteur* (consultation). Le rôle se choisit à l'approbation et se change à tout moment.
- Désactiver un compte le déconnecte immédiatement ; ses enseignements sont conservés. Il reste toujours au moins un administrateur actif.
- Aucun e-mail n'est envoyé (pas de service d'envoi gratuit sur Cloudflare) : pensez à consulter la page Utilisateurs.

## Principes

1. **Fidélité** : la transcription n'est jamais résumée ni réécrite ; les contenus produits par l'IA sont stockés et affichés séparément des propos du pasteur et des citations bibliques.
2. **Sécurité** : aucun secret dans le navigateur, fichiers privés, sessions révocables.
3. **Sobriété** : quotas suivis, pas de traitement en double, reprise automatique après dépassement.

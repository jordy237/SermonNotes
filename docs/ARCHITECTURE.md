# SermonNotes — Architecture technique

Document de référence. Chiffres Cloudflare vérifiés le 14 décembre 2026 dans la documentation officielle ; à revérifier avant chaque phase (voir `docs/LIMITES-CLOUDFLARE.md`).

## 1. Vue d'ensemble

```
┌───────────────────────────── Navigateur (React + Vite) ─────────────────────────────┐
│  Interface   ·  Pré-traitement audio (WebCodecs / ffmpeg.wasm)  ·  Génération PDF   │
│                 MP4/M4A → mono 16 kHz → segments ~30 s coupés      (pdfmake)         │
│                 sur les silences                                                     │
└──────────────┬──────────────────────────────────────┬────────────────────────────────┘
               │ /api/* (cookie HttpOnly)              │ upload multipart (parts de 10 Mo)
┌──────────────▼──────────────────────────────────────▼────────────────────────────────┐
│                        Cloudflare Worker « sermonnotes » (Hono)                       │
│  Assets statiques (SPA)  ·  Auth & sessions  ·  API REST  ·  Consommateur de Queue    │
│  Cron quotidien (reprise des tâches en pause)  ·  Abstraction fournisseur LLM         │
└───┬───────────────┬───────────────────┬────────────────────┬──────────────────────────┘
    │               │                   │                    │
┌───▼───┐      ┌────▼────┐        ┌─────▼──────┐      ┌──────▼─────────────────────────┐
│  D1   │      │   R2    │        │   Queues   │      │ Workers AI                       │
│données│      │fichiers │        │1 msg/segment│     │ whisper-large-v3-turbo + LLM     │
└───────┘      │(privés) │        └────────────┘      │ (ou fournisseur OpenAI-compatible)│
               └─────────┘                            └──────────────────────────────────┘
```

**Choix structurants**

| Décision | Raison |
| --- | --- |
| Un seul Worker avec assets statiques (plutôt que Pages + Functions) | Recommandation actuelle de Cloudflare pour les nouveaux projets ; un seul déploiement, une seule configuration, les assets restent gratuits et illimités. Pages reste possible si vous y tenez. |
| Extraction et découpage audio **dans le navigateur** | Les Workers ne peuvent pas exécuter ffmpeg (pas de binaire natif, 128 Mo de mémoire). Le navigateur décode l'audio, le convertit en mono 16 kHz et le découpe : aucun serveur payant n'est nécessaire et les envois sont bien plus légers. |
| Queues + état dans D1 | Un message par segment : chaque appel Whisper est court, relançable individuellement, et la progression se lit directement en base. |
| Génération PDF dans le navigateur | Pas de limite CPU côté serveur, prévisualisation immédiate ; le PDF final est ensuite stocké dans R2. |
| Authentification maison (PBKDF2 + sessions D1) | Pas de dépendance externe ; Cloudflare Access reste une alternative gratuite (jusqu'à 50 utilisateurs) prévue dans le schéma (`auth_provider`). |
| Fournisseur LLM interchangeable | Interface `LlmProvider` : Workers AI par défaut, tout point d'accès compatible OpenAI (Ollama auto-hébergé, etc.) en option. |

## 2. Arborescence

```
sermonnotes/
├── wrangler.jsonc              # Worker, bindings D1/R2/AI/Queues, variables
├── vite.config.ts              # React + Tailwind + plugin Cloudflare (Worker en local)
├── index.html
├── migrations/                 # Migrations D1 versionnées
│   └── 0001_initial_schema.sql
├── shared/
│   └── types.ts                # Contrat API partagé front/back
├── worker/                     # Backend (Cloudflare Worker)
│   ├── index.ts                # Point d'entrée : fetch (+ queue, scheduled en phase 3)
│   ├── env.ts                  # Types des bindings
│   ├── middleware/             # auth (sessions, rôles), sécurité (en-têtes, CSRF)
│   ├── lib/                    # crypto, sessions, validation, http
│   ├── routes/                 # auth, dashboard  (+ sermons, uploads, transcripts…)
│   ├── services/               # [P3] transcription, [P4] llm/, analysis, bible-refs
│   └── queue/                  # [P3] consommateur de la file de tâches
├── src/                        # Frontend (React)
│   ├── main.tsx, App.tsx       # Routage
│   ├── i18n/                   # fr.ts (+ autres langues plus tard)
│   ├── lib/                    # api, auth, format  (+ [P2] upload, [P3] audio/, [P6] pdf/)
│   ├── components/
│   │   ├── brand/              # Logo (livre ouvert + signet)
│   │   ├── layout/             # AppLayout (navigation latérale), ProtectedRoute
│   │   └── ui/                 # Button, Field, StatusBadge, ProgressBar, Spinner…
│   ├── pages/                  # Login, Dashboard, Bibliothèque, Nouvel enseignement…
│   └── styles/index.css        # Design system (tokens Tailwind v4)
├── scripts/
│   ├── create-admin.mjs        # Création du compte administrateur
│   └── seed-demo.sql           # Données de démonstration (local uniquement)
├── tests/                      # Vitest
└── docs/                       # Architecture, limites, installation, déploiement
```

## 3. Schéma de base de données (D1)

Fichier complet : `migrations/0001_initial_schema.sql`. Toutes les tables demandées sont présentes, avec quelques ajouts justifiés :

```
users ─┬─< sessions
       └─< sermons ─┬─< recordings
                    ├── transcripts (1:1)
                    ├─< transcript_segments
                    ├── sermon_analyses (1:1)   ← introduction, thème, objectif, conclusion
                    ├─< chapters ──< bible_references
                    ├─< pdf_documents
                    └─< jobs ──< job_logs
login_attempts   usage_counters
```

| Ajout | Pourquoi |
| --- | --- |
| `sessions`, `login_attempts` | Sessions révocables côté serveur ; limitation des tentatives de connexion. |
| `sermon_analyses` | Informations générales et conclusion générées par l'IA (séparées des chapitres). |
| `transcript_segments.edited_text` | La correction manuelle ne remplace jamais le texte brut de Whisper. |
| `bible_references.quotation_type` / `confidence` / `verified` | Distingue citation lue, référence, allusion ; aucune référence n'est présentée comme sûre sans validation. |
| `chapters.origin` | Indique si le contenu vient de l'IA, a été retouché ou écrit à la main. |
| `recordings.sha256`, `jobs.idempotency_key` | Évite les traitements (et appels IA) en double. |
| `recordings.upload_id`, `parts_uploaded` | Reprise d'un upload interrompu. |
| `job_logs` | Journal des erreurs par traitement. |
| `usage_counters` | Tableau de suivi des consommations, par jour UTC (comme les quotas Cloudflare). |

**Fidélité au prédicateur, au niveau des données** : la transcription (`text`, `full_text`) n'est jamais réécrite par l'IA ; les résumés et suggestions sont dans des champs distincts ; le PDF affichera un marquage visuel différent pour les propos du pasteur, les citations bibliques, les résumés IA et les suggestions pédagogiques.

## 4. Services Cloudflare

| Service | Rôle | Phase |
| --- | --- | --- |
| Workers (+ assets statiques) | API, interface, consommateur de file, cron | 1 |
| D1 | Données structurées | 1 |
| R2 | Enregistrements, segments audio, PDF (privés, jamais publics) | 2 |
| Queues | File de transcription segment par segment | 3 |
| Workers AI | Whisper large-v3-turbo, LLM de structuration | 3–4 |
| Cron Triggers | Reprise quotidienne des tâches en pause « quota » | 3 |
| Cloudflare Access (facultatif) | Alternative d'authentification | — |

## 5. Limites techniques et solutions

| # | Limite (offre gratuite) | Conséquence pour SermonNotes | Solution retenue |
| --- | --- | --- | --- |
| 1 | **Workers AI : 10 000 neurones/jour.** Whisper turbo ≈ 46,63 neurones par minute d'audio. | Un enseignement de 2 h ≈ 5 600 neurones, soit 56 % du quota du jour, **avant** la structuration par LLM. | Compteur de consommation dans D1, budget configurable (`DAILY_NEURON_BUDGET`) ; quand il est atteint, la tâche passe en « pause (quota) » et reprend automatiquement après minuit UTC. Avec l'offre Workers Paid (5 $/mois), la transcription d'un enseignement de 2 h au-delà du quota gratuit coûte environ 0,06 $ (5 600 neurones × 0,011 $ / 1 000). |
| 2 | **Workers : 10 ms de CPU par requête.** | Suffisant pour l'API ; serré pour le hachage du mot de passe (PBKDF2 100 000 itérations) et l'encodage base64 des segments audio. | Segments courts (~30 s, ~1 Mo) ; à vérifier au premier déploiement. **Recommandation production : Workers Paid** (jusqu'à 5 min CPU). Repli gratuit : Cloudflare Access pour l'authentification. |
| 3 | Pas de ffmpeg dans un Worker, 128 Mo de mémoire. | Impossible d'extraire l'audio d'un MP4 côté serveur. | Pré-traitement dans le navigateur. Conseil : importer de préférence le fichier **audio M4A** que Zoom produit, bien plus léger que la vidéo. |
| 4 | Corps de requête : 100 Mo max. | Un MP4 de 2 h dépasse souvent 500 Mo. | Upload multipart R2 en parts de 10 Mo, progression et reprise par part. |
| 5 | Whisper : pas de durée maximale documentée ; le tutoriel officiel découpe en morceaux d'environ 1 Mo. | Un fichier de 2 h ne peut pas partir en une requête. | Segments ~30 s coupés sur un silence (pas au milieu d'un mot), offset ajouté aux timestamps, `vad_filter` et `initial_prompt` (noms des livres bibliques) contre les hallucinations. |
| 6 | D1 : 5 M lignes lues / 100 000 écrites par jour, 500 Mo par base, 50 requêtes par invocation, 2 Mo par ligne. | Largement suffisant (une transcription de 2 h ≈ 150 Ko de texte). Depuis le 1er septembre 2026, le dépassement fait échouer les requêtes. | Index sur toutes les colonnes filtrées, requêtes regroupées (`batch`). |
| 7 | R2 : 10 Go stockés, 1 M opérations d'écriture/mois. | ~40 enseignements si l'on garde vidéo + segments. | Segments supprimés après transcription ; vidéo originale facultative ; suivi du volume dans le tableau de consommation. |
| 8 | Queues : 10 000 opérations/jour, rétention 24 h sur l'offre gratuite. | ~240 messages pour 2 h d'audio : OK. | Les messages en pause quota ne restent pas dans la file : l'état vit dans D1 et le cron les re-publie. |
| 9 | LLM : contexte limité, coût en neurones. | Une transcription de 2 h ≈ 20 000 mots. | Analyse par blocs (~15 min) avec résumé cumulatif du contexte global, puis synthèse ; résultat mis en cache (pas de nouvel appel si la transcription n'a pas changé). Coût exact à mesurer en phase 4. |

## 6. Sécurité

- Mots de passe : PBKDF2-SHA256, 100 000 itérations (plafond du runtime), sel aléatoire, comparaison en temps constant, empreinte factice si le compte n'existe pas.
- Sessions : jeton aléatoire 256 bits dans un cookie `__Host-` HttpOnly, Secure, SameSite=Lax ; seule l'empreinte SHA-256 (+ poivre serveur) est stockée ; expiration et révocation côté serveur.
- CSRF : vérification de l'origine sur toute requête non GET.
- Anti force brute : 5 échecs par (e-mail, IP) sur 15 minutes → 429.
- En-têtes : `nosniff`, `X-Frame-Options: DENY`, `no-store` sur l'API.
- Fichiers : R2 privé, accès uniquement via le Worker après contrôle du propriétaire (URLs temporaires signées en phase 2).
- Aucun secret dans le code ni dans le navigateur : `.dev.vars` en local, `wrangler secret` en production.

## 7. Plan de développement

| Phase | Contenu | Critère de fin |
| --- | --- | --- |
| **1 ✅** | Projet, architecture, design system, navigation, tableau de bord, authentification, schéma D1 | Connexion/déconnexion, routes protégées, tableau de bord alimenté par D1, tests verts |
| 2 | Formulaire « Nouvel enseignement » (champs obligatoires et facultatifs, contextes), upload multipart R2 avec progression, reprise et validation des formats, fiche enseignement | Un fichier de 2 h s'importe, survit à une coupure réseau, apparaît dans le tableau de bord |
| 3 | Pré-traitement audio navigateur, file de transcription, Whisper, assemblage, timestamps, progression en direct, relance des segments échoués, budget de neurones | Un enregistrement de 2 h est transcrit intégralement, sans perte, avec reprise après quota |
| 4 | Abstraction LLM, analyse par blocs, chapitres, références bibliques classées, conclusion | Structure cohérente, chaque élément IA marqué comme tel, aucune citation inventée |
| 5 | Éditeur deux colonnes (chapitres / contenu), édition transcription, réorganisation, sauvegarde automatique, prévisualisation | Toutes les corrections persistées ; aperçu fidèle |
| 6 | PDF : couverture, sommaire cliquable avec numéros de page, chapitres, encadrés, conclusion, annexe transcription, deux variantes | PDF validé sur un enseignement réel de 2 h |
| 7 | Bibliothèque : cartes/liste, recherche, filtres (titre, pasteur, église, date, contexte, statut), tri, suppression confirmée | Retrouver n'importe quel enseignement en quelques secondes |
| 8 | Tests d'intégration (pool Workers), revue sécurité, optimisation, déploiement documenté | Déploiement reproductible de bout en bout |

Plus tard : connexion OAuth Zoom pour récupérer automatiquement les enregistrements cloud autorisés.

# SermonNotes — Architecture technique

Document de référence. Chiffres Cloudflare vérifiés le 14 décembre 2026 dans la documentation officielle ; à revérifier avant chaque phase (voir `docs/LIMITES-CLOUDFLARE.md`).

## 1. Vue d'ensemble

**Principe : aucun fichier n'est stocké en ligne.** La vidéo reste sur l'ordinateur de l'utilisateur ; seul le texte (transcription, chapitres, références) est conservé. Les PDF sont recréés à la demande.

```
┌──────────────────────────────── Navigateur (React + Vite) ─────────────────────────────────┐
│  Interface                                                                                  │
│  Fichier Zoom (MP4/M4A/MP3/WAV) → vérifié localement → audio mono 16 kHz → morceaux ~30 s  │
│  Transcription existante (YouTube collée, .srt, .vtt, .txt) → aperçu immédiat               │
│  Génération du PDF (pdfmake) → téléchargement, ou envoi vers Google Drive (option)          │
└───────────────┬──────────────────────────────────────────────┬──────────────────────────────┘
                │ /api/* (cookie de session HttpOnly)           │ morceaux audio (~1 Mo), oubliés
┌───────────────▼──────────────────────────────────────────────▼──────────────────────────────┐
│                         Cloudflare Worker « sermonnotes » (Hono)                             │
│   Assets statiques (SPA)  ·  Auth & sessions  ·  API REST  ·  Abstraction fournisseur LLM    │
└───────────────┬──────────────────────────────────────────────┬──────────────────────────────┘
          ┌─────▼─────┐                                 ┌──────▼──────────────────────────────┐
          │    D1     │                                 │ Workers AI                           │
          │  texte et │                                 │ whisper-large-v3-turbo + LLM         │
          │  données  │                                 │ (ou fournisseur compatible OpenAI)   │
          └───────────┘                                 └──────────────────────────────────────┘
                                                        Google Drive (option, phase 6)
```

**Choix structurants**

| Décision | Raison |
| --- | --- |
| Un seul Worker avec assets statiques | Recommandation actuelle de Cloudflare ; un déploiement, une configuration. |
| **Pas de stockage de fichiers (pas de R2)** | Coût et outillage minimaux. La vidéo ne quitte jamais l'ordinateur ; l'audio n'est envoyé que par petits morceaux au moment de la transcription, puis oublié. Pas besoin d'activer R2 (qui demande une carte bancaire). |
| Extraction et découpage audio dans le navigateur | Les Workers ne peuvent pas exécuter ffmpeg (128 Mo de mémoire, pas de binaire natif). |
| Transcription pilotée par le navigateur (phase 3) | L'onglet envoie les morceaux un par un ; l'état de chaque morceau est dans D1, donc on reprend exactement où l'on s'était arrêté (en resélectionnant le fichier, reconnu par son empreinte). |
| Import de transcriptions existantes | YouTube (« Afficher la transcription »), .srt, .vtt, texte brut : aucun quota Whisper consommé. Le texte est découpé et daté, jamais reformulé. |
| PDF générés à la demande dans le navigateur | Toujours à jour avec les dernières corrections ; rien à stocker. Envoi vers Google Drive en option (accès limité aux fichiers créés par l'application). |
| Authentification maison (PBKDF2 + sessions D1) | Pas de dépendance externe ; Cloudflare Access reste une alternative. |
| Fournisseur LLM interchangeable | Workers AI par défaut, tout point d'accès compatible OpenAI (Ollama auto-hébergé…) en option. |

## 2. Arborescence

```
sermonnotes/
├── wrangler.jsonc              # Worker, binding D1 (+ AI en phase 3), variables
├── vite.config.ts              # React + Tailwind + plugin Cloudflare (Worker en local)
├── migrations/                 # Migrations D1 versionnées
│   ├── 0001_initial_schema.sql
│   ├── 0002_no_file_storage_and_text_import.sql
│   ├── 0003_registration_approval.sql
│   └── 0004_analysis.sql
├── shared/                     # Code commun navigateur / Worker
│   ├── types.ts                # Contrat API
│   ├── sermon.ts               # Validation (zod), formats acceptés, contextes, langues
│   ├── transcript-import.ts    # Lecture YouTube / SRT / VTT / texte
│   └── bible.ts                # 66 livres, variantes, chapitres, détection des références
├── worker/                     # Backend (Cloudflare Worker)
│   ├── index.ts                # Point d'entrée, routage
│   ├── middleware/             # auth (sessions, rôles), sécurité (en-têtes, CSRF)
│   ├── lib/                    # crypto, sessions, validation, http
│   ├── routes/                 # auth, dashboard, sermons (+ transcription, analyse…)
│   └── services/               # transcription ; llm/ (fournisseurs) ; analysis/ (blocs, consignes, vérification, assemblage)
├── src/                        # Frontend (React)
│   ├── i18n/                   # fr.ts (+ autres langues plus tard)
│   ├── lib/                    # api, auth, format, media (analyse locale des fichiers)
│   │                           # audio/ (lecture par tranches, DSP), transcription.ts (pilote) ; [P6] pdf/
│   ├── components/             # brand, layout, ui (Button, Field, FormControls, ConfirmDialog…)
│   └── pages/                  # Login, Register, Dashboard, NewSermon, Sermon, Users, Library, Settings
├── scripts/                    # create-admin.mjs, seed-demo.sql
├── tests/                      # Vitest
└── docs/
```

## 3. Schéma de base de données (D1)

Migrations : `0001_initial_schema.sql`, `0002_no_file_storage_and_text_import.sql`, `0003_registration_approval.sql` (inscription avec validation : `approval_status`, `registration_message`, `approved_at`, `approved_by`), `0004_analysis.sql` (`chapters.pastor_quotes`, `sermon_analyses.suggested_title` et `transcript_hash`, `bible_references.source`, table `analysis_blocks`).

```
users ─┬─< sessions
       └─< sermons ─┬─< recordings          ← source : fichier local (métadonnées) ou texte importé
                    ├── transcripts (1:1)   ← source : whisper | imported
                    ├─< transcript_segments ← texte brut + correction séparée, timestamps
                    ├── sermon_analyses (1:1)
                    ├─< chapters ──< bible_references
                    ├─< pdf_documents       ← historique des générations (pas de fichier)
                    └─< jobs ──< job_logs
login_attempts   usage_counters
```

| Point | Détail |
| --- | --- |
| `recordings` | `source_type` = `file`, `pasted_text` ou `caption_file`. Pour un fichier : nom, type, taille, durée et **empreinte** (SHA-256 de la taille + 4 premiers et 4 derniers Mo) — jamais le fichier lui-même. |
| `recordings.fingerprint` | Détecte un enregistrement déjà importé (évite de payer deux fois la transcription) et vérifie que l'on resélectionne le bon fichier. |
| `transcripts.source` | Distingue une transcription Whisper d'une transcription importée. |
| `transcript_segments.edited_text` | La correction manuelle ne remplace jamais le texte d'origine. |
| `bible_references.quotation_type` / `confidence` / `verified` | Citation lue, référence, allusion ; rien n'est présenté comme sûr sans validation. |
| `chapters.origin` | Contenu IA, retouché ou écrit à la main. |
| `pdf_documents` | `destination` = `download` ou `google_drive` (+ `drive_file_id`). |
| `usage_counters` | Consommation par jour UTC (neurones IA…). |

## 4. Services

| Service | Rôle | Phase |
| --- | --- | --- |
| Workers (+ assets statiques) | API, interface | 1 |
| D1 | Toutes les données (texte uniquement) | 1 |
| Workers AI | Whisper large-v3-turbo, LLM de structuration | 3–4 |
| Google Drive API (facultatif) | Dépôt des PDF dans le Drive de l'utilisateur | 6 |
| Queues | Seulement si l'on veut un jour une transcription qui continue onglet fermé | — |
| R2 | Non utilisé | — |

## 5. Limites techniques et solutions

| # | Limite | Conséquence | Solution retenue |
| --- | --- | --- | --- |
| 1 | **Workers AI : 10 000 neurones/jour** gratuits ; Whisper turbo ≈ 46,63 neurones par minute d'audio. | 2 h ≈ 5 600 neurones (56 % du quota du jour), avant la structuration LLM. | Compteur dans D1, budget configurable ; au-delà, la transcription s'arrête proprement, et le bouton « Reprendre » la relance le lendemain là où elle s'était arrêtée. Les passages silencieux ne sont pas envoyés à Whisper. Import de transcriptions YouTube pour économiser le quota. En offre Workers Paid (5 $/mois) : ≈ 0,06 $ par enseignement de 2 h au-delà du gratuit. |
| 2 | **Workers gratuit : 10 ms de CPU par requête.** | Serré pour PBKDF2 (connexion) et l'encodage des morceaux audio. | Morceaux courts (~30 s) ; à vérifier au premier déploiement. Production : Workers Paid recommandé. |
| 3 | Pas de ffmpeg dans un Worker. | Extraction audio impossible côté serveur. | Fait dans le navigateur. Conseil : utiliser le fichier **audio M4A** de Zoom. |
| 4 | Corps de requête : 100 Mo. | — | Seuls des morceaux d'environ 1 Mo sont envoyés. |
| 5 | Transcription pilotée par l'onglet. | L'onglet doit rester ouvert pendant la transcription. | Progression enregistrée par morceau ; reprise exacte après coupure en resélectionnant le fichier (vérifié par empreinte). |
| 6 | Whisper : découpage nécessaire. | Un fichier de 2 h ne part pas en une requête. | Morceaux coupés sur un silence, timestamps décalés, `vad_filter` et `initial_prompt` (noms des livres bibliques) contre les hallucinations. |
| 7 | D1 : 5 M lignes lues / 100 000 écrites par jour, 500 Mo par base, 2 Mo par ligne. | Largement suffisant (2 h ≈ 150 Ko de texte). | Index sur les colonnes filtrées ; import d'une transcription en **une seule requête** (`json_each`). |
| 8 | LLM : contexte limité, coût en neurones. | 2 h ≈ 20 000 mots. | Analyse par blocs (~15 min) avec résumé cumulatif, puis synthèse ; résultat mis en cache. |
| 9 | YouTube interdit le téléchargement automatique sans accord. | Pas d'import par simple lien. | Collage de la transcription YouTube, ou téléchargement depuis YouTube Studio pour sa propre chaîne. |

## 6. Transcription (phase 3) en détail

1. L'utilisateur lance la transcription depuis la fiche. Si la page a été rechargée, il resélectionne le fichier : son empreinte est comparée à celle enregistrée à la création.
2. `POST /transcription/start` crée (ou reprend) la tâche ; `GET /transcription` renvoie les passages déjà connus.
3. Le navigateur lit l'audio par tranches (mediabunny + WebCodecs), le convertit en mono 16 kHz, cherche le moment le plus calme entre 26 et 34 s pour couper, puis envoie un WAV en base64 (≈ 1,3 Mo) à `POST /transcription/segments/:index?start=&end=`.
4. Le Worker vérifie le budget du jour, appelle `@cf/openai/whisper-large-v3-turbo` (`vad_filter`, `condition_on_previous_text: false`, prompt avec titre et verset), retire les sous-titres fantômes de Whisper, enregistre le texte et le WebVTT. Un passage déjà transcrit n'est jamais renvoyé à l'IA. Un passage silencieux n'est pas envoyé du tout.
5. Erreur passagère : 3 tentatives avec attente croissante, puis nouvelle série en fin de parcours. Échec persistant : bouton « Relancer les passages en échec ». Coupure réseau : le trou est détecté à la reprise et retranscrit.
6. `POST /transcription/complete` refuse d'assembler s'il reste un passage manquant ou en échec, puis assemble le texte complet, sans résumé.
7. Pendant la transcription : avertissement avant de fermer l'onglet, écran maintenu allumé (Wake Lock), bouton « Mettre en pause ».

Développement : `npm run dev` simule Whisper (aucun quota consommé, fonctionne hors ligne) ; `npm run dev:ai` utilise le vrai Whisper (nécessite `npx wrangler login`).

### Fidélité de la transcription

- **Audio** : rééchantillonnage à 16 kHz par sinus cardinal fenêtré (Blackman) dans le navigateur ; les aigus au-delà de 7,2 kHz sont supprimés au lieu d'être repliés sur la voix (l'ancien filtre en laissait passer un tiers à la moitié, ce qui dégradait les « s », « ch », « f »).
- **Contexte donné à Whisper** : la fin du passage précédent (continuité, noms propres déjà entendus) ; au premier passage, le titre et le verset sous forme de phrase. Plus de liste de mots, que Whisper peut recopier.
- **Paramètres** : langue imposée, `vad_filter`, `hallucination_silence_threshold: 2` (pas de phrases « entendues » dans les silences), `condition_on_previous_text: false`, `beam_size` 5.
- **Contrôles** (`transcribeWithChecks`) : boucle de répétition (≥ 4 mots répétés 3 fois), contexte recopié, indices de confiance du modèle s'ils sont fournis (probabilité moyenne, taux de compression, décodage refait à température > 0). Un passage douteux est retranscrit une fois sans contexte avec une recherche plus large ; le texte n'est jamais réécrit. Ce qui reste douteux est marqué « à vérifier » (`transcript_segments.review`, migration 0006).
- **Vérification** : sur la fiche, chaque passage s'écoute dans le fichier d'origine (choisi sur l'ordinateur, vérifié par son empreinte, jamais envoyé) ; correction sur place ou « C'est fidèle ». Une correction ou une validation retire la marque.
- **Refaire la transcription** : `POST /api/sermons/:id/transcription/reset` supprime la transcription et ce qui en découle (structure, chapitres, références) et remet l'enseignement en attente du même fichier.

## 7. Structuration (phase 4) en détail

**Modèle par défaut** : `@cf/mistralai/mistral-small-3.1-24b-instruct` sur Workers AI (éditeur français, très bon en français, 31 876 neurones par million de jetons en entrée et 50 488 en sortie). Alternative : `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (mode JSON natif, sortie environ quatre fois plus chère). Le fournisseur est interchangeable (`LLM_PROVIDER` : `workers-ai`, `openai-compatible` pour Ollama auto-hébergé, Mistral, Groq…, ou `mock`).

**Déroulement** (piloté par le navigateur, comme la transcription) :
1. La transcription est découpée en parties d'environ 12 minutes, sur des limites de passages.
2. Chaque partie est analysée dans l'ordre, avec le résumé des parties précédentes : thèmes (titre, début, résumé, idées, arguments, points essentiels, applications), paroles du prédicateur, références bibliques.
3. Une synthèse regroupe les thèmes en chapitres et rédige l'introduction, le thème central, l'objectif et la conclusion.
4. L'ensemble est enregistré en une transaction ; la structure précédente est remplacée.

**Vérification de fidélité (code déterministe, après l'IA)** :
- *Paroles du prédicateur* : gardées seulement si elles se retrouvent mot pour mot dans la transcription (casse et ponctuation ignorées) ; le texte enregistré est celui de la transcription, pas celui de l'IA.
- *Références explicites* (« Jean chapitre 15 verset 5 », « Romains 8, versets 28 à 30 ») : détectées sans IA.
- *Références proposées par l'IA* : livre connu et chapitre existant obligatoires (66 livres, nombre de chapitres) ; une « citation » n'est présentée comme telle que si les mots prononcés sont retrouvés ; sinon elle devient une allusion, gardée seulement si l'IA l'estime fiable (≥ 0,7). Jamais de texte de verset généré.
- *Chapitres* : couvrent toute la prédication, dans l'ordre, sans trou, même si l'IA oublie ou mélange des thèmes ; repli automatique (un chapitre par partie) si la synthèse est illisible.
- Les éléments écartés sont comptés dans le journal de la tâche.

**Affichage** : quatre provenances toujours distinguées — paroles du prédicateur (filet doré, mot pour mot, avec timestamp), références bibliques (avec leur origine : repérée dans la transcription / proposée par l'IA), résumés rédigés par l'IA, suggestions pédagogiques de l'IA.

**Coût estimé pour 2 h** : environ 2 600 neurones avec Mistral Small (≈ 0,03 $ au-delà du gratuit). Avec la transcription (≈ 5 600), un enseignement complet tient dans le budget gratuit d'une journée (9 000 sur 10 000), à condition de ne rien transcrire d'autre ce jour-là.

## 8. Éditeur (phase 5)

- Page `/enseignements/:id/editer` : navigation à gauche (informations, introduction, chapitres, conclusion, transcription, aperçu), contenu éditable à droite.
- **Sauvegarde automatique** : chaque champ est envoyé après une pause de frappe (≈ 1 s) et immédiatement en quittant la section ; l'état (« Enregistrement… », « Enregistré », erreur) est affiché ; avertissement si l'onglet se ferme avec des modifications non envoyées. Dernière écriture gagnante (usage par une personne à la fois).
- **Transcription** : la correction est stockée à part (`edited_text`), le texte d'origine reste disponible (« Rétablir le texte d'origine ») ; recherche dans les passages. Une correction rend la structure « à revoir » sans l'effacer.
- **Fidélité dans l'éditeur** : une parole du prédicateur ou un « passage lu ou cité » ajouté à la main doit figurer mot pour mot dans la transcription (vérifié par le serveur) ; une référence doit exister (livre, chapitre). Le texte affiché est celui de la transcription.
- Un chapitre modifié passe de `ai` à `ai_edited` ; un chapitre ajouté est `manual`. Supprimer un chapitre rattache ses références au chapitre voisin.
- Les **notes personnelles** (enseignement, chapitres) ne sont jamais imprimées ; le **mot de la fin** de la conclusion l'est, et survit à une régénération.
- **Aperçu** : `src/lib/document.ts` construit un modèle unique du document (couverture sans champs vides, sommaire dérivé des sous-titres réellement imprimés, chapitres, encadrés, conclusion, annexe facultative) ; l'aperçu HTML et le futur PDF (phase 6) utilisent ce même modèle.

## 9. PDF (phase 6)

- Généré **dans le navigateur** avec pdfmake 0.3 (chargé seulement à la création, ≈ 1 Mo), à partir du même modèle que l'aperçu (`src/lib/document.ts`) ; fichier jamais stocké en ligne, recréé à la demande avec les dernières corrections.
- A4, polices Literata et Public Sans **intégrées** (sous-ensembles, fichiers auto-hébergés ; « œ », guillemets français, apostrophes typographiques couverts) ; espaces fines et emoji remplacés ou retirés (absents des polices).
- Page 1 : couverture pleine page bleu nuit, filets dorés, livre ouvert, champs facultatifs vides omis. Page 2 : **sommaire automatique avec numéros de page réels et liens cliquables**, sous-titres compris ; signets PDF. Numérotation des pages à partir du sommaire ; en-tête courant (titre, prédicateur) sur les pages de contenu.
- Chaque chapitre commence sur une nouvelle page ; paroles du prédicateur avec filet doré et minutage ; encadrés « Références bibliques » et « À retenir » jamais coupés ; intitulés jamais isolés en bas de page.
- Deux versions : étude structurée ; étude + transcription intégrale en annexe (sans résumé, avec minutage).
- Prévisualisation du vrai PDF dans une fenêtre, puis téléchargement (« 2026-12-13 Titre.pdf ») ; chaque téléchargement est enregistré dans `pdf_documents` (compteur du tableau de bord, statut « PDF prêt »).

## 10. Bibliothèque (phase 7)

- **Recherche plein texte** : table FTS5 `sermon_search` (migration 0005, prise en charge par D1), une ligne par enseignement : titre, personnes (pasteur, église, contexte), thèmes (introduction, chapitres, notes), références bibliques, transcription complète (corrections comprises). Accents et majuscules ignorés (« priere » trouve « Prière »). Classement par pertinence (le titre et les références pèsent plus que la transcription) et extrait surligné de l'endroit trouvé.
- La saisie n'est jamais passée telle quelle au moteur : chaque mot devient un terme entre guillemets (`shared/library.ts`), ce qui neutralise la syntaxe de recherche. Mots cherchés par préfixe (« prière » trouve « prières »), nombres exactement (« 15 » ne trouve pas « 150 »).
- **Mise à jour de l'index** : un intermédiaire reconstruit la ligne après chaque modification réussie (création, édition, fin de transcription, fin d'analyse, suppression), en une requête exécutée par D1 (aucun texte ne passe par le Worker). Les étapes fréquentes (chaque passage de 30 s, chaque bloc analysé) ne déclenchent rien.
- **Filtres** : pasteur, église, contexte, année, livre biblique, statut (regroupés : en préparation, transcrit, structuré, PDF prêt, échec). Les variantes d'écriture (« Église Évangélique » et « Église évangélique ») sont regroupées. Tri : pertinence, date (dans les deux sens), titre, derniers ajoutés.
- **Interface** : vue cartes ou liste (choix mémorisé dans le navigateur), état de la recherche dans l'adresse (le retour depuis une fiche retrouve la même recherche), pagination « Afficher plus », menu d'actions au clavier, filtres repliés sur téléphone. Liens directs vers une fiche : `?vue=transcription`, `?pdf=1`.
- Chaque utilisateur ne voit que ses enseignements ; l'administrateur peut afficher ceux de tous.
- D1 refuse d'exporter une base contenant une table virtuelle : `npm run db:backup` retire l'index, exporte, puis le recrée (`scripts/search-index.sql`).

## 11. Sécurité

- Mots de passe : PBKDF2-SHA256, 100 000 itérations (réglable par `PBKDF2_ITERATIONS` ; le mot de passe est réenregistré au nouveau coût à la connexion suivante), sel aléatoire, comparaison en temps constant, empreinte factice de même coût si le compte n'existe pas.
- Sessions : jeton 256 bits dans un cookie `__Host-` HttpOnly, Secure, SameSite=Lax ; seule l'empreinte (avec un « poivre » serveur, `SESSION_PEPPER`, **obligatoire en production**) est stockée ; révocation côté serveur.
- CSRF : vérification de l'origine (et de `Sec-Fetch-Site`) sur toute requête non GET.
- Anti force brute : 5 échecs / 15 min par adresse et IP, et 20 échecs / 15 min par compte toutes IP confondues ; historique purgé après 2 jours.
- Taille des requêtes plafonnée avant lecture : 16 Ko pour la connexion et l'inscription, 8 Mo ailleurs.
- En-têtes : API (`default-src 'none'`, `nosniff`, `DENY`, `no-store`) ; pages (`public/_headers`) : politique de contenu stricte (scripts du site seulement, aucun service externe), affichage dans un cadre interdit, HSTS, `Cross-Origin-Opener-Policy`.
- Accès aux enseignements : propriétaire ou administrateur uniquement (404 sinon, sans révéler l'existence).
- Inscription : ouverte mais validée par un administrateur (`users.approval_status`) ; champ piège contre les robots ; 5 demandes par heure et par IP ; une adresse déjà inscrite reçoit la même réponse qu'une nouvelle (pas de fuite sur les comptes existants) ; les nouveaux comptes sont créés en lecteur jusqu'à l'approbation, où le rôle est choisi.
- Gestion des comptes : rôle relu en base à chaque requête (un changement s'applique immédiatement) ; désactivation = sessions supprimées ; impossible de retirer le dernier administrateur actif.
- Validation systématique côté serveur (zod), même si le navigateur a déjà validé.
- Aucun fichier stocké en ligne ; aucun secret dans le navigateur.
- Recherche : la saisie est convertie en termes entre guillemets (aucune syntaxe FTS5 exploitable) ; les filtres sont validés et passés en paramètres SQL.
- Contrôle rejouable : `npm run check:security -- <adresse>` (accès sans session, cloisonnement entre comptes, rôle lecteur, CSRF, en-têtes, cookies, limites). Intégration continue GitHub : types, tests, construction, audit des dépendances à chaque envoi.
- Sauvegardes : Time Travel de D1 (30 jours) et `npm run db:backup` (export complet ; l'index de recherche, que l'export refuse, est retiré puis recréé).

## 12. Plan de développement

| Phase | Contenu | État |
| --- | --- | --- |
| 1 | Projet, design system, navigation, tableau de bord, authentification | ✅ |
| 2 | Formulaire « Nouvel enseignement », vérification locale des fichiers (format, signature, taille, durée, empreinte, doublons), import de transcriptions YouTube/SRT/VTT/texte, fiche enseignement, suppression | ✅ |
| 3 | Décodage audio dans le navigateur, découpage sur silences, envoi à Whisper morceau par morceau, progression, pause/reprise, relance des morceaux en échec, détection des trous, budget de neurones | ✅ |
| 4 | Abstraction LLM, analyse par blocs, chapitres, références bibliques détectées et vérifiées, introduction, conclusion, vue Structure | ✅ |
| 5 | Éditeur deux colonnes (informations, introduction, chapitres, conclusion, transcription), sauvegarde automatique, réorganisation, références et citations vérifiées, aperçu du document | ✅ |
| 6 | PDF (couverture, sommaire cliquable paginé, chapitres, encadrés, conclusion, annexe), deux versions, prévisualisation, téléchargement, historique | ✅ (Google Drive : en attente de vos identifiants Google) |
| 7 | Bibliothèque : cartes/liste, recherche plein texte, filtres, tri, actions (ouvrir, modifier, transcription, PDF, supprimer) | ✅ |
| 8 | Audit de sécurité et corrections, contrôle de sécurité rejouable, intégration continue, sauvegardes, guide de mise en ligne | ✅ |

Plus tard : sous-titres de sa propre chaîne YouTube via l'API officielle ; OAuth Zoom pour les enregistrements cloud.

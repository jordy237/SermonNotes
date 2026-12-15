# Tableau de suivi des quotas Cloudflare

Vérifié le **14 décembre 2026** sur developers.cloudflare.com. Les quotas changent : revérifier avant chaque phase et mettre à jour ce tableau (et la page Paramètres de l'application).

| Service | Offre gratuite | Offre Workers Paid (5 $/mois) | Remise à zéro | Utilisation SermonNotes |
| --- | --- | --- | --- | --- |
| Workers — requêtes | 100 000 / jour | 10 M / mois inclus | 00:00 UTC | Interface + API : quelques centaines par jour |
| Workers — CPU | 10 ms / requête | 30 s par défaut, jusqu'à 5 min | — | Voir risques ci-dessous |
| Workers — sous-requêtes | 50 / requête | 10 000 / requête | — | Requêtes D1 regroupées |
| Corps de requête | 100 Mo (dépend du plan de la zone) | idem | — | Morceaux audio d'environ 1 Mo |
| Workers AI | 10 000 neurones / jour | 10 000 / jour puis 0,011 $ / 1 000 | 00:00 UTC | Whisper turbo : 46,63 neurones / min d'audio |
| D1 — lectures | 5 M lignes / jour | 25 Md / mois inclus | 00:00 UTC | Index sur colonnes filtrées |
| D1 — écritures | 100 000 lignes / jour | 50 M / mois inclus | 00:00 UTC | ~250 lignes par enseignement transcrit |
| D1 — stockage | 500 Mo par base, 5 Go au total | 10 Go par base | — | Texte uniquement |
| R2 | — | — | — | **Non utilisé** : aucun fichier stocké en ligne |
| Queues | 10 000 opérations / jour | 1 M / mois inclus | 00:00 UTC | Non utilisé pour l'instant |

## Capacité quotidienne estimée sur l'offre gratuite

- Transcription : 10 000 ÷ 46,63 ≈ **214 minutes d'audio par jour** (≈ 3 h 30), sans autre usage de Workers AI.
- Un enseignement de 2 h consomme ≈ 5 600 neurones ; la structuration LLM (phase 4) s'y ajoute.
- Conclusion : **un enseignement de 2 h par jour** en gratuit, traitement étalé automatiquement si nécessaire.

## Structuration par l'IA (phase 4)

| Modèle (Workers AI) | Neurones / M jetons entrée | Neurones / M jetons sortie | Estimation pour 2 h |
| --- | --- | --- | --- |
| Mistral Small 3.1 24B (défaut) | 31 876 | 50 488 | ≈ 2 600 |
| Llama 3.3 70B fp8 fast | 26 668 | 204 805 | ≈ 4 900 |

Transcription (≈ 5 600) + structuration (≈ 2 600) ≈ 8 200 neurones : un enseignement de 2 h complet par jour sur l'offre gratuite. Au-delà, l'application s'arrête d'elle-même et reprend le lendemain.

## Risques à confirmer au premier déploiement

1. **10 ms de CPU** : la connexion (PBKDF2, 100 000 itérations) et l'encodage des segments audio peuvent dépasser cette limite (erreur 1102). Si c'est le cas : passer à Workers Paid (recommandé pour un usage réel) ; pour la connexion seule, on peut aussi réduire `PBKDF2_ITERATIONS` (pas sous 30 000) : chaque mot de passe est réenregistré au nouveau coût à la connexion suivante. Procédure : `docs/DEPLOIEMENT.md`, section « Premier essai réel ».
2. Les dépassements D1 font échouer les requêtes depuis le 1er septembre 2026 : surveiller le tableau de bord D1.
3. Mistral Small n'est pas dans la liste officielle des modèles « mode JSON » de Workers AI : SermonNotes demande le JSON par la consigne, le relit avec tolérance et refait une tentative si besoin. Si les réponses sont souvent illisibles, passer `LLM_MODEL` à Llama 3.3 70B (mode JSON natif).

## Mécanismes anti-gaspillage intégrés

- Empreinte du fichier (taille + 4 premiers et 4 derniers Mo) : un même enregistrement n'est pas retranscrit sans confirmation.
- Import de transcriptions YouTube / sous-titres : aucun neurone consommé pour la transcription.
- `jobs.idempotency_key` : une même tâche ne peut pas être lancée deux fois.
- Relance limitée aux segments en échec, jamais à l'ensemble.
- Structure mise en cache tant que la transcription n'a pas changé (empreinte) ; une régénération est demandée explicitement.
- Reprise de la structuration à la partie suivante : une partie déjà analysée n'est jamais renvoyée à l'IA.
- Compteur `usage_counters` et budget `DAILY_NEURON_BUDGET` (9 000 par défaut, marge de 10 %).

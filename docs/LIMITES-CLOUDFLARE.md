# Tableau de suivi des quotas Cloudflare

Vérifié le **14 décembre 2026** sur developers.cloudflare.com. Les quotas changent : revérifier avant chaque phase et mettre à jour ce tableau (et la page Paramètres de l'application).

| Service | Offre gratuite | Offre Workers Paid (5 $/mois) | Remise à zéro | Utilisation SermonNotes |
| --- | --- | --- | --- | --- |
| Workers — requêtes | 100 000 / jour | 10 M / mois inclus | 00:00 UTC | Interface + API : quelques centaines par jour |
| Workers — CPU | 10 ms / requête | 30 s par défaut, jusqu'à 5 min | — | Voir risques ci-dessous |
| Workers — sous-requêtes | 50 / requête | 10 000 / requête | — | Requêtes D1 regroupées |
| Corps de requête | 100 Mo (dépend du plan de la zone) | idem | — | Parts d'upload de 10 Mo |
| Workers AI | 10 000 neurones / jour | 10 000 / jour puis 0,011 $ / 1 000 | 00:00 UTC | Whisper turbo : 46,63 neurones / min d'audio |
| D1 — lectures | 5 M lignes / jour | 25 Md / mois inclus | 00:00 UTC | Index sur colonnes filtrées |
| D1 — écritures | 100 000 lignes / jour | 50 M / mois inclus | 00:00 UTC | ~250 lignes par enseignement transcrit |
| D1 — stockage | 500 Mo par base, 5 Go au total | 10 Go par base | — | Texte uniquement |
| R2 — stockage | 10 Go-mois | 0,015 $ / Go-mois au-delà | mensuel | Audio + PDF |
| R2 — classe A (écritures) | 1 M / mois | 4,50 $ / M au-delà | mensuel | ~250 par import de 2 h |
| R2 — classe B (lectures) | 10 M / mois | 0,36 $ / M au-delà | mensuel | Faible |
| Queues | 10 000 opérations / jour, rétention 24 h | 1 M / mois inclus, rétention 14 j | 00:00 UTC | ~720 opérations par enseignement de 2 h |

## Capacité quotidienne estimée sur l'offre gratuite

- Transcription : 10 000 ÷ 46,63 ≈ **214 minutes d'audio par jour** (≈ 3 h 30), sans autre usage de Workers AI.
- Un enseignement de 2 h consomme ≈ 5 600 neurones ; la structuration LLM (phase 4) s'y ajoute.
- Conclusion : **un enseignement de 2 h par jour** en gratuit, traitement étalé automatiquement si nécessaire.

## Risques à confirmer au premier déploiement

1. **10 ms de CPU** : la connexion (PBKDF2, 100 000 itérations) et l'encodage des segments audio peuvent dépasser cette limite (erreur 1102). Si c'est le cas : passer à Workers Paid (recommandé pour un usage réel), ou utiliser Cloudflare Access pour l'authentification.
2. Les dépassements D1 font échouer les requêtes depuis le 1er septembre 2026 : surveiller le tableau de bord D1.

## Mécanismes anti-gaspillage intégrés

- Empreinte SHA-256 du fichier importé : un même enregistrement n'est pas retranscrit.
- `jobs.idempotency_key` : une même tâche ne peut pas être lancée deux fois.
- Relance limitée aux segments en échec, jamais à l'ensemble.
- Analyse LLM mise en cache tant que la transcription n'a pas changé.
- Compteur `usage_counters` et budget `DAILY_NEURON_BUDGET` (9 000 par défaut, marge de 10 %).

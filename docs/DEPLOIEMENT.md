# Déploiement sur Cloudflare

## 1. Connexion

```bash
npx wrangler login
```

## 2. Créer la base D1

```bash
npx wrangler d1 create sermonnotes-db
```

Copiez l'identifiant `database_id` renvoyé dans `wrangler.jsonc` (section `d1_databases`).

## 3. Appliquer les migrations

```bash
npm run db:migrate:remote
```

## 4. Secrets de production

```bash
npx wrangler secret put SESSION_PEPPER     # chaîne aléatoire longue, différente du local
```

Ne définissez **pas** `ENVIRONMENT=development` en production : le cookie de session doit rester `Secure`.

## 5. Déployer

```bash
npm run deploy
```

L'application est servie sur `https://sermonnotes.<votre-sous-domaine>.workers.dev` (ou votre domaine personnalisé, à configurer dans le tableau de bord : Workers & Pages → sermonnotes → Domaines).

## 6. Créer l'administrateur de production

```bash
npm run admin:create -- --email vous@exemple.org --name "Votre nom" --remote
```

## 7. Vérifications après déploiement

- `https://…/api/health` répond `{"ok":true}`.
- La connexion fonctionne. Si elle renvoie l'erreur 1102 (CPU dépassé sur l'offre gratuite), voir `docs/LIMITES-CLOUDFLARE.md`.
- Une requête `/api/dashboard/stats` sans être connecté renvoie 401.

## Mettre à jour après une nouvelle phase

```bash
git pull                     # ou récupérez les nouveaux fichiers
npm install
npm run db:migrate:remote    # applique uniquement les nouvelles migrations
npm run deploy
```

## Ressources

SermonNotes ne stocke aucun fichier : ni R2 ni carte bancaire ne sont nécessaires.
Workers AI (Whisper) est activé par le binding `ai` de `wrangler.jsonc` : rien à créer, il est inclus dans l'offre gratuite (10 000 neurones par jour, soit environ 3 h 30 d'audio).

Pour un usage régulier, l'offre Workers Paid (5 $/mois) est recommandée : elle lève la limite de 10 ms de calcul par requête et permet de dépasser le quota quotidien (≈ 0,06 $ par enseignement de 2 h). Le budget quotidien se règle avec la variable `DAILY_NEURON_BUDGET`.

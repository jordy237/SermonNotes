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

## Ressources des phases suivantes

À créer au moment de la phase concernée, puis décommenter dans `wrangler.jsonc` :

```bash
# Phase 2
npx wrangler r2 bucket create sermonnotes-files
# Phase 3
npx wrangler queues create sermonnotes-jobs
npx wrangler queues create sermonnotes-jobs-dlq
```

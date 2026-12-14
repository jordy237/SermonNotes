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
En phase 3, il suffira de décommenter le binding `ai` dans `wrangler.jsonc` (Workers AI est inclus dans l'offre gratuite).

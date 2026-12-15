# Mise en ligne sur Cloudflare

Ce guide part de votre dossier `SermonNotes` sur Windows. Les commandes s'écrivent dans un
terminal ouvert dans ce dossier (VS Code : menu Terminal → Nouveau terminal). Sous PowerShell,
tapez `npm.cmd` et `npx.cmd` au lieu de `npm` et `npx` si une erreur parle de « stratégie
d'exécution ».

Durée : une vingtaine de minutes la première fois, puis une commande à chaque mise à jour.

---

## 1. Se connecter à Cloudflare

```powershell
npx.cmd wrangler login
```

Une page s'ouvre dans le navigateur : acceptez. Vérifiez ensuite :

```powershell
npx.cmd wrangler whoami
```

## 2. La base de données

Elle existe déjà (`sermonnotes-db`, identifiant inscrit dans `wrangler.jsonc`). Sinon :
`npx.cmd wrangler d1 create sermonnotes-db`, puis copiez le `database_id` renvoyé dans les
**deux** sections `d1_databases` de `wrangler.jsonc`.

Appliquez les migrations (crée les tables ; relancez-la à chaque nouvelle phase, elle n'applique
que les nouvelles) :

```powershell
npm.cmd run db:migrate:remote
```

## 3. Le secret des sessions (obligatoire)

Générez une valeur aléatoire, **différente** de celle de votre fichier `.dev.vars` :

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Copiez la ligne affichée, puis :

```powershell
npx.cmd wrangler secret put SESSION_PEPPER
```

et collez-la quand elle est demandée. Sans ce secret (32 caractères minimum), la connexion
répond « Configuration du serveur incomplète » : c'est volontaire.

Ne définissez jamais `ENVIRONMENT=development` en ligne : le cookie de session doit rester
`Secure`.

## 4. Déployer

```powershell
npm.cmd run deploy
```

L'adresse s'affiche à la fin : `https://sermonnotes.<votre-sous-domaine>.workers.dev`.
Un domaine personnalisé se configure ensuite dans le tableau de bord Cloudflare
(Workers & Pages → sermonnotes → Paramètres → Domaines et routes).

## 5. Créer l'administrateur de production

```powershell
npm.cmd run admin:create -- --email vous@exemple.org --name "Votre nom" --remote
```

Le mot de passe est demandé dans le terminal (12 caractères minimum). Il est haché sur votre
ordinateur : il ne transite jamais en clair.

## 6. Vérifier la sécurité du site en ligne

```powershell
npm.cmd run check:security -- https://sermonnotes.<votre-sous-domaine>.workers.dev
```

Tout doit être coché (✓). Pour les contrôles avec compte, ajoutez vos identifiants le temps de
la commande (PowerShell) :

```powershell
$env:SN_EMAIL="vous@exemple.org"; $env:SN_PASSWORD="…"; npm.cmd run check:security -- https://…
Remove-Item Env:SN_PASSWORD
```

Le script ne crée, ne modifie et ne supprime rien. Les options sont décrites en tête de
`scripts/security-check.mjs` (second compte, compte lecteur, limite d'essais).

## 7. Premier essai réel (Whisper et l'IA)

Les essais faits pendant le développement utilisaient une IA simulée. Voici comment valider la
vraie chaîne sans gaspiller le quota quotidien gratuit (10 000 neurones) :

1. **Un extrait court d'abord** : 3 à 5 minutes d'un enregistrement (un découpage avec
   l'outil de votre choix, ou un petit fichier MP3). Coût : ≈ 250 neurones.
   Connectez-vous au site en ligne → Nouvel enseignement → importez → Transcrire.
2. Lisez la transcription : ponctuation, noms propres, références (« Jean chapitre 15 »).
3. Lancez **Structurer** : vérifiez que les citations du pasteur sont bien des phrases de la
   transcription et que les références bibliques détectées sont justes.
4. Générez le PDF.
5. Le tableau de bord affiche les neurones consommés du jour. Le détail est aussi dans le
   tableau de bord Cloudflare (Workers AI).
6. **Puis un enregistrement complet** (2 h ≈ 5 600 neurones pour Whisper + ≈ 2 600 pour la
   structuration). Au-delà du budget quotidien (`DAILY_NEURON_BUDGET`, 9 000), le traitement se
   met en pause et reprend le lendemain à l'endroit exact où il s'était arrêté.

Pendant l'essai, gardez un second terminal ouvert pour voir les éventuelles erreurs du serveur :

```powershell
npx.cmd wrangler tail
```

Vous pouvez aussi faire ce premier essai **en local avec la vraie IA** :
`npm.cmd run dev:ai` (même quota, base locale).

### Si une erreur 1102 (« Worker exceeded resource limits ») apparaît

L'offre gratuite accorde 10 ms de calcul par requête. Les points les plus exposés sont la
connexion (hachage du mot de passe) et la vérification des citations après l'analyse. Deux
solutions :

- **Recommandé** : l'offre Workers Paid (5 $/mois), qui porte la limite à 30 secondes.
- Pour la connexion seulement : réduire le coût du hachage dans `wrangler.jsonc`
  (`"PBKDF2_ITERATIONS": "50000"`), puis `npm.cmd run deploy`. Chaque mot de passe est
  réenregistré au nouveau coût à la connexion suivante. Ne descendez pas sous 30 000.

## Déployer depuis GitHub (facultatif)

Chaque `git push` lance déjà les vérifications (onglet **Actions** du dépôt : types, tests,
construction, dépendances). Pour déployer d'un clic depuis GitHub :

1. Cloudflare → Mon profil → Jetons d'API → Créer un jeton, modèle « Modifier Cloudflare
   Workers », en ajoutant la permission D1 (modification).
2. GitHub → dépôt → Settings → Secrets and variables → Actions → ajoutez
   `CLOUDFLARE_API_TOKEN` (le jeton) et `CLOUDFLARE_ACCOUNT_ID` (visible dans le tableau de
   bord Cloudflare, colonne de droite de « Workers & Pages »).
3. Onglet Actions → « Déployer » → Run workflow. Les migrations puis le déploiement s'enchaînent.

## Mettre à jour après une nouvelle version

```powershell
git pull
npm.cmd install
npm.cmd run db:migrate:remote
npm.cmd run deploy
```

## Sauvegarde

Deux protections complémentaires :

- **Time Travel** (automatique, rien à faire) : D1 garde 30 jours d'historique et permet de
  revenir à n'importe quel instant :
  `npx.cmd wrangler d1 time-travel info sermonnotes-db` puis
  `npx.cmd wrangler d1 time-travel restore sermonnotes-db --timestamp=<date ISO>`.
- **Une copie chez vous** :

  ```powershell
  npm.cmd run db:backup
  ```

  Le fichier est écrit dans `sauvegardes/` (exclu de git : il contient les comptes et les
  enseignements). N'utilisez pas `wrangler d1 export` directement : D1 refuse d'exporter une
  base contenant l'index de recherche ; la commande ci-dessus le retire, exporte, puis le
  recrée (la recherche est indisponible quelques secondes).

Restaurer une copie dans une base vide :

```powershell
npx.cmd wrangler d1 execute sermonnotes-db --remote --file=sauvegardes\<fichier>.sql
npx.cmd wrangler d1 execute sermonnotes-db --remote --file=scripts\search-index.sql
```

## Ressources utilisées

Aucun stockage de fichiers (ni R2 ni carte bancaire nécessaires) : les vidéos restent sur votre
ordinateur, les PDF sont recréés à la demande. Workers AI est activé par la liaison `ai` de
`wrangler.jsonc`, sans rien à créer.

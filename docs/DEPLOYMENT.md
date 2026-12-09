# Installation et déploiement

> Phase actuelle : **développement local et testnets uniquement**. Aucun déploiement
> Mainnet n'est prévu ni possible sans autorisation explicite du propriétaire du projet.

## 1. Poste de développement

> **Installation locale permanente (Windows ou Linux)** : scripts `windows\*.cmd` /
> `node scripts/kolis-local.mjs`, chaîne locale persistante, sauvegardes et
> restauration — voir `docs/WINDOWS_LOCAL_SETUP.md`. La procédure manuelle ci-dessous
> reste valable pour le développement.

Prérequis : Node.js ≥ 22.13 (SQLite est intégré à Node ; aucune base externe).

```bash
npm install
```

```bash
cp apps/api/.env.example apps/api/.env
```

```bash
npm run admin:create-owner
```

```bash
npm run dev
```

| Service | Adresse |
|---|---|
| KOLIS-BF | http://localhost:5173 |
| KOLIS SUPERVISION ADMIN | http://localhost:5174 |
| API | http://127.0.0.1:4000 (`GET /health`) |

En développement, Vite relaie `/api` + `/media` (KOLIS-BF) et `/admin-api` + `/media` (admin) vers
l'API ; la variable `KOLIS_API_URL` permet de viser une autre adresse d'API.

Les migrations sont appliquées automatiquement au démarrage de l'API
(ou manuellement : `npm run db:migrate`).

### Codes de vérification en développement

Sans `SMTP_URL`, aucun e-mail n'est envoyé : les messages sont conservés dans une
boîte d'envoi locale, consultable avec :

```bash
npm run outbox -w @kolis/api
```

Avec `DEV_EXPOSE_CODES=true` (ignoré en production), les codes sont aussi renvoyés
dans les réponses de l'API pour faciliter les essais.

## 2. Variables d'environnement (`apps/api/.env`)

| Variable | Rôle |
|---|---|
| `NODE_ENV` | `development`, `test` ou `production` |
| `PORT`, `HOST` | écoute de l'API |
| `DATABASE_PATH`, `STORAGE_DIR`, `BACKUP_DIR` | base, fichiers privés chiffrés, sauvegardes |
| `DATA_ENCRYPTION_KEY`, `HMAC_KEY` | 32 octets hexadécimaux chacun — **obligatoires en production** |
| `WEB_ORIGIN`, `ADMIN_ORIGIN`, `EXTRA_ORIGINS` | origines autorisées (CSRF) |
| `USER_SESSION_TTL_HOURS`, `ADMIN_SESSION_TTL_HOURS`, `ADMIN_IDLE_MINUTES` | durée des sessions |
| `KOLIS_NETWORKS` | réseaux chargés (`local`, `bsc-testnet`, `tron-nile`) — testnets uniquement |
| `CHAIN_POLL_INTERVAL_MS`, `WORKER_INTERVAL_MS` | indexeur blockchain et worker d'événements |
| `SMTP_URL`, `MAIL_FROM` | envoi d'e-mails (vide = boîte d'envoi locale) |
| `DEV_EXPOSE_CODES` | développement uniquement |
| `RECEIVING_ADDRESS_COOLDOWN_HOURS`, `PAYMENT_WINDOW_HOURS`, `PROTECTION_WINDOW_HOURS` | délais métier |

Génération d'une clé :

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

**Conservez les clés à part de la base** : sans `DATA_ENCRYPTION_KEY`, les documents KYC,
pièces jointes et messages sont définitivement illisibles.

## 3. Création du propriétaire (Super Admin)

```bash
npm run admin:create-owner
```

- Interactive par défaut (mot de passe saisi masqué).
- Non interactive pour un déploiement automatisé : `KOLIS_OWNER_EMAIL`,
  `KOLIS_OWNER_NAME`, `KOLIS_OWNER_PASSWORD` fournis par l'environnement d'exécution,
  jamais dans le dépôt.
- Un seul propriétaire peut exister. La double authentification est imposée à la
  première connexion ; les autres administrateurs sont ensuite créés depuis
  l'espace propriétaire.

### Récupération du compte propriétaire

Mot de passe oublié ou téléphone de double authentification perdu : sur le serveur,
par une personne ayant accès à la base,

```bash
npm run admin:recover-owner
```

L'e-mail du propriétaire et un motif sont demandés. Le mot de passe est remplacé, la
double authentification est réinitialisée (reconfiguration à la connexion suivante),
toutes les sessions sont révoquées et l'opération est journalisée
(`OWNER_ACCESS_RECOVERED`). Mode non interactif : `KOLIS_OWNER_EMAIL`,
`KOLIS_OWNER_PASSWORD`, `KOLIS_RECOVERY_REASON`. Aucune route HTTP n'offre cette
opération.

## 4. Chaîne locale (paiements de test réels)

```bash
npm run chain:local
```

```bash
npm run contracts:deploy:local
```

Cette chaîne est **éphémère** (état perdu à l'arrêt). La chaîne persistante de
l'installation locale (`contracts/scripts/persistent-chain.cjs`, démarrée par
`START-KOLIS`) conserve son état par journal et rejeu vérifié : voir
`docs/WINDOWS_LOCAL_SETUP.md`, § 6.

Puis `KOLIS_NETWORKS=local` dans `apps/api/.env` et redémarrage de l'API. Le déploiement
écrit `config/networks/local.deployed.json` (non versionné). Comptes Hardhat 1 et 2 :
1 000 tUSDT et 1 000 tUSDC de test chacun. Dans MetaMask : réseau
`http://127.0.0.1:8545`, chainId 31337.

## 5. BNB Smart Chain Testnet

1. Créer un compte de test dédié et l'approvisionner en tBNB (faucet officiel BNB Chain).
2. Définir dans l'environnement (jamais dans un fichier versionné) :
   `DEPLOYER_PRIVATE_KEY`, `ORDER_SIGNER_ADDRESS`, `GOVERNANCE_ADDRESS`,
   `FEE_RECIPIENT_ADDRESS`, `ARBITRATORS` (≥ 3 adresses).
3. Déployer :

```bash
npm run deploy:bsc-testnet -w @kolis/contracts
```

4. Le script refuse tout chainId ≠ 97 et met à jour `config/networks/bsc-testnet.json`.
5. `KOLIS_NETWORKS=bsc-testnet` dans `apps/api/.env`, redémarrer l'API : les décimales
   des jetons sont vérifiées sur la chaîne au démarrage (visible dans Supervision technique).

État : script prêt, **jamais exécuté** (clé et tBNB non fournis).

## 6. TRON Nile

1. Créer un compte de test Nile dédié et l'approvisionner en TRX de test (faucet Nile).
2. Définir dans l'environnement (jamais dans un fichier versionné) :
   `DEPLOYER_PRIVATE_KEY` (hexadécimal), `ORDER_SIGNER_ADDRESS`, `GOVERNANCE_ADDRESS`,
   `FEE_RECIPIENT_ADDRESS`, `ARBITRATORS` (adresses T…, ≥ 3). Optionnel :
   `TRONGRID_API_KEY`, `USDT_TRC20_TEST_ADDRESS`.
3. Déployer :

```bash
npm run deploy:tron-nile -w @kolis/contracts
```

4. Le script vérifie que le nœud est bien Nile (bloc de genèse), contrôle chaque
   transaction avant de la signer localement, puis met à jour
   `config/networks/tron-nile.json`.
5. `KOLIS_NETWORKS=tron-nile` (ou `bsc-testnet,tron-nile`) dans `apps/api/.env`,
   redémarrer l'API : les décimales de l'USDT TRC20 de test sont vérifiées au démarrage.
6. Contrôle à tout moment, en lecture seule : `npm run chain:check-tokens`.

État : script prêt et testé contre un nœud simulé, **jamais exécuté** sur Nile (clé et
TRX de test non fournis). TronGrid Nile est joignable depuis l'environnement de
développement (lecture du bloc de genèse vérifiée).

## 7. Construction et mise en ligne (préproduction)

```bash
npm run build
```

- Produit `apps/web/dist` et `apps/admin/dist` (fichiers statiques).
- L'API ne sert pas les frontends : placez un proxy inverse (Nginx, Caddy…) en HTTPS
  qui sert chaque `dist` sur son propre domaine et relaie `/api` + `/media` (KOLIS-BF)
  et `/admin-api` (admin) vers l'API.
- Restreignez l'accès réseau de KOLIS SUPERVISION ADMIN (VPN ou liste d'adresses IP)
  en plus de son authentification.
- `NODE_ENV=production`, clés définies, `WEB_ORIGIN` / `ADMIN_ORIGIN` sur les domaines
  réels (cookies `Secure` activés).
- Démarrage de l'API : `npm run start -w @kolis/api` sous un superviseur de processus.
- Une seule instance de l'API (limitation de débit et workers en mémoire).

## 8. Sauvegardes

```bash
npm run db:backup
```

Installation locale : `BACKUP-KOLIS` / `RESTORE-KOLIS` sauvegardent ensemble base,
clés de développement, stockage privé, configuration, journal de la chaîne et
déploiement local (`docs/WINDOWS_LOCAL_SETUP.md`, § 9).

En préproduction : à planifier régulièrement, avec la copie de `STORAGE_DIR`. Restauration : arrêter
l'API, remplacer le fichier de base, redémarrer. Voir `docs/DATABASE.md`.

### Reprise de l'ancienne base (`kolis_web.db`)

```bash
npm run db:import-legacy -- --source chemin/vers/kolis_web.db           # simulation
npm run db:import-legacy -- --source chemin/vers/kolis_web.db --apply   # import
```

La simulation affiche ligne par ligne ce qui serait repris, archivé ou ignoré. Avec
`--apply`, une sauvegarde de la base cible est faite d'abord dans `BACKUP_DIR`.
L'import peut être relancé sans doublon. Règles : `docs/DATABASE.md` § Ancienne version.

## 9. Avant toute mise en production réelle

- Audit de sécurité indépendant (applications et contrats).
- Tests concluants sur BSC Testnet et TRON Nile.
- Vérification des adresses officielles des jetons.
- Revue juridique et réglementaire (UEMOA, Burkina Faso).
- Plan de gestion des incidents.
- **Autorisation explicite du propriétaire du projet** pour tout passage au Mainnet.

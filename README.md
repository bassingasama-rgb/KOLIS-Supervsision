# KOLIS-BF & KOLIS SUPERVISION ADMIN

Écosystème de commerce sécurisé pour le Burkina Faso et la zone UEMOA :
marketplace, paiements en stablecoins déposés dans un **séquestre non-custodial**
(smart contract), suivi de livraison, messagerie, litiges arbitrés.

| Application | Dossier | Rôle |
|---|---|---|
| **KOLIS-BF** | `apps/web` | application publique (acheteurs, vendeurs) |
| **KOLIS SUPERVISION ADMIN** | `apps/admin` | administration strictement privée (aucune inscription publique) |
| Backend central | `apps/api` | API, authentification, logique métier, vérifications blockchain |
| Smart contracts | `contracts` | `KolisEscrowBSC` (USDT/USDC BEP20) et `KolisEscrowTRON` (USDT TRC20), indépendants |
| Partagés | `packages/shared`, `packages/ui` | constantes/types ; identité visuelle et composants (aucune logique métier) |

> **Phase de test.** Seuls des réseaux de TEST sont utilisables (chaîne locale,
> BNB Smart Chain Testnet, TRON Nile) avec des jetons de test sans valeur.
> Le Mainnet est désactivé (`config/networks/mainnet.json`) et ne peut être activé
> qu'avec l'autorisation explicite du propriétaire, après audit indépendant et revue
> réglementaire. Actifs autorisés : USDT BEP20, USDC BEP20, USDT TRC20 — et aucun autre.

## Installation locale permanente sur Windows (recommandé)

Dans le dossier `windows\` :

1. **`INSTALL-KOLIS.cmd`** — une seule fois (idempotent : peut être relancé sans
   rien perdre). Propose la création du propriétaire (Super Admin) et des raccourcis
   sur le Bureau.
2. **`START-KOLIS.cmd`** — chaque jour : démarre la blockchain locale de TEST
   persistante, l'API, KOLIS-BF et l'ADMIN, puis ouvre le navigateur.
3. **`STOP-KOLIS.cmd`** — arrête uniquement les services KOLIS et fait une sauvegarde.

En cas de problème : **`DIAGNOSTIC-KOLIS.cmd`** (lecture seule, causes probables,
rapport sans secrets).

Aussi : `STATUS-KOLIS.cmd`, `RESTART-KOLIS.cmd`, `TEST-KOLIS.cmd`,
`BACKUP-KOLIS.cmd`, `RESTORE-KOLIS.cmd`, comptes de démonstration. Toutes les données
(y compris l'état de la blockchain locale) sont conservées entre deux démarrages et
après un redémarrage de Windows. Les mêmes commandes existent sous Linux/macOS :
`node scripts/kolis-local.mjs <install|start|stop|status|test|backup|restore…>`.

Guide complet : `docs/WINDOWS_LOCAL_SETUP.md` · guide de test : `docs/TEST_GUIDE_LOCAL.md`.

## Prérequis

- Node.js **22.13 ou plus récent (22 LTS ou 24 LTS recommandées)** (la base SQLite est intégrée à Node : rien d'autre à installer).
- Pour le test de bout en bout uniquement : Playwright + Chromium
  (`npm i -D playwright && npx playwright install chromium`).

## Installation

```bash
npm install
```

```bash
cp apps/api/.env.example apps/api/.env
```

En développement, les clés de chiffrement sont générées automatiquement dans
`apps/api/data/.dev-secrets.json`. En production elles sont obligatoires (voir
`docs/DEPLOYMENT.md`).

## Création du propriétaire (Super Admin)

Procédure contrôlée, en ligne de commande sur le serveur (aucun mot de passe dans le dépôt) :

```bash
npm run admin:create-owner
```

La double authentification (TOTP) est imposée à la première connexion. Les autres
administrateurs sont créés ensuite par le propriétaire, depuis l'espace propriétaire.
Accès perdu (mot de passe ou téléphone MFA) : `npm run admin:recover-owner`, sur le
serveur (voir `docs/DEPLOYMENT.md`).

## Reprise de l'ancienne version

```bash
npm run db:import-legacy -- --source chemin/vers/kolis_web.db           # simulation
npm run db:import-legacy -- --source chemin/vers/kolis_web.db --apply   # import
```

Source en lecture seule, sauvegarde préalable, import idempotent ; données reprises
marquées comme démonstration. Règles : `docs/DATABASE.md` § Ancienne version.

## Démarrage

```bash
npm run dev
```

- KOLIS-BF : http://localhost:5173
- KOLIS SUPERVISION ADMIN : http://localhost:5174
- API : http://127.0.0.1:4000 (`/health`)

### Avec une chaîne locale (paiements de test réels)

Dans un premier terminal :

```bash
npm run chain:local
```

Dans un second terminal :

```bash
npm run contracts:deploy:local
```

Le déploiement compile d'abord les contrats. Mettez ensuite `KOLIS_NETWORKS=local`
dans `apps/api/.env` et relancez `npm run dev`. Les comptes de test Hardhat 1 et 2
reçoivent 1 000 tUSDT et 1 000 tUSDC de test.

La chaîne `npm run chain:local` repart de zéro à chaque redémarrage : relancez alors
`npm run contracts:deploy:local`. Pour une chaîne **persistante** (état conservé, aucun
redéploiement), utilisez `START-KOLIS.cmd` / `node scripts/kolis-local.mjs start`.

### Vérifier que tout tourne

| Adresse | Attendu |
|---|---|
| http://127.0.0.1:4000 | JSON `{"service":"kolis-api","status":"ok",…}` |
| http://127.0.0.1:4000/health | `{"status":"ok",…}` |
| http://localhost:5173 | page d'accueil KOLIS-BF |
| http://localhost:5174 | écran de connexion KOLIS SUPERVISION ADMIN |

Remarques :

- Ouvrez les deux applications via `localhost` (et non `127.0.0.1`) : ce sont les
  origines autorisées par défaut (`WEB_ORIGIN`, `ADMIN_ORIGIN`).
- Le message `ExperimentalWarning: SQLite is an experimental feature` affiché par
  Node 22 est normal.
- Sans SMTP ni fournisseur SMS, les codes de vérification s'affichent sur la page
  de vérification (mode développement uniquement). Un canal vérifié (e-mail **ou**
  téléphone) suffit pour accéder à l'espace personnel.
- Les inscriptions sont limitées à 10 par heure et par adresse IP : redémarrez l'API
  pour remettre ce compteur à zéro pendant vos essais.
- Pour payer depuis MetaMask, importez les clés des comptes de test 1 et 2 affichées
  par `npm run chain:local` (comptes publics Hardhat, sans aucune valeur), sur le
  réseau `http://127.0.0.1:8545`, chainId 31337, puis importez le jeton tUSDT dont
  l'adresse figure dans `config/networks/local.deployed.json`.

### Windows

Utilisez les scripts du dossier `windows\` (voir plus haut et
`docs/WINDOWS_LOCAL_SETUP.md`). Ils ont été conçus et vérifiés (syntaxe, logique
exécutée sous Linux) mais **pas encore exécutés sur une machine Windows** : la procédure
de validation est au § 14 de ce guide.

## Tests

```bash
npm test
```

```bash
npm run test:e2e
```

`npm test` exécute les tests des contrats et de l'API ; `npm run test:e2e` pilote
un vrai navigateur sur les deux applications avec une chaîne locale ;
`npm run test:local` teste le gestionnaire local. Campagne complète avec rapport
horodaté : `windows\TEST-KOLIS.cmd` (ou `node scripts/kolis-local.mjs test`). Détail et
derniers résultats : `docs/TESTING.md`.

## Documentation

| Document | Contenu |
|---|---|
| `docs/ARCHITECTURE.md` | architecture et registre des décisions |
| `docs/API.md` | points d'accès et contrats d'API |
| `docs/DATABASE.md` | schéma, montants, migrations, sauvegardes |
| `docs/SECURITY.md` | sécurité et contrôles |
| `docs/BLOCKCHAIN.md` | réseaux, jetons, contrats, arbitrage |
| `docs/TESTING.md` | stratégie et résultats réels des tests |
| `docs/DEPLOYMENT.md` | installation, configuration, déploiement |
| `docs/WINDOWS_LOCAL_SETUP.md` | installation locale permanente, persistance, sauvegardes |
| `docs/TEST_GUIDE_LOCAL.md` | guide de test manuel des deux applications et du séquestre |
| `CHANGELOG.md` | changements importants |
| `DEVELOPMENT_STATUS.md` | état d'avancement et dépendances externes |

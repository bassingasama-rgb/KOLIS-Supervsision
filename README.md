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

## Prérequis

- Node.js **22.12 ou plus récent** (la base SQLite est intégrée à Node : rien d'autre à installer).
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

Puis mettez `KOLIS_NETWORKS=local` dans `apps/api/.env` et relancez `npm run dev`.
Les comptes de test Hardhat 1 et 2 reçoivent 1 000 tUSDT et 1 000 tUSDC de test ;
importez-les dans MetaMask (réseau `http://127.0.0.1:8545`, chainId 31337).

## Tests

```bash
npm test
```

```bash
npm run test:e2e
```

`npm test` exécute les tests des contrats et de l'API ; `npm run test:e2e` pilote
un vrai navigateur sur les deux applications avec une chaîne locale. Détail et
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
| `CHANGELOG.md` | changements importants |
| `DEVELOPMENT_STATUS.md` | état d'avancement et dépendances externes |

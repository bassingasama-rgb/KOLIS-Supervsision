# Changelog

Format inspiré de « Keep a Changelog ». Version de travail : 2.0.0 (non publiée,
phase de test — aucun déploiement en production ni sur le Mainnet).

## [Non publié] — 2026-12-09

### Ajouté

- **Architecture** : monorepo (workspaces npm) avec deux frontends indépendants,
  un backend central et une base SQLite commune ; audit de l'existant et cahier des
  charges V2.0 consignés dans `docs/`.
- **Contrats** : `KolisEscrowBSC` (USDT/USDC BEP20) et `KolisEscrowTRON` (USDT TRC20),
  indépendants ; dépôts autorisés par signature EIP-712, arbitrage multisignature
  avec quorum et appel, gouvernance sous timelock, aucune fonction de retrait ;
  60 tests.
- **API** : authentification (utilisateurs et administrateurs avec MFA obligatoire),
  KYC chiffré, marketplace avec recherche plein texte, wallets non-custodial avec
  preuve de propriété, commandes et transactions à statuts séparés, vérification des
  paiements sur la chaîne, indexeur d'événements, messagerie chiffrée au repos,
  litiges et arbitrage, notifications, supervision, audit chaîné, outbox, abstraction
  Mobile Money (non configurée) ; 40 tests.
- **KOLIS-BF** (`apps/web`) : landing page, marketplace, compte, KYC, annonces,
  commandes, paiement par wallet, livraison, litiges, messagerie, notifications.
- **KOLIS SUPERVISION ADMIN** (`apps/admin`) : tableau de bord, KYC, utilisateurs,
  transactions et séquestres, litiges et arbitrage, modération et signalements, audit
  et journal d'accès, espace propriétaire (équipe, rôles, paramètres, supervision
  technique), compte et sessions.
- **`packages/ui`** : composants, client HTTP et intégration wallet partagés.
- **Test de bout en bout** (`npm run test:e2e`) : 19 étapes sur les deux applications
  avec une chaîne locale et un wallet injecté.
- Vérification on-chain des décimales des jetons BSC au démarrage ; un écart
  désactive le jeton concerné et s'affiche dans la supervision technique.
- Messages d'erreur des contrats décodés et traduits en français dans les interfaces.
- Documentation : `README.md`, `docs/API.md`, `docs/DATABASE.md`, `docs/SECURITY.md`,
  `docs/BLOCKCHAIN.md`, `docs/TESTING.md`, `docs/DEPLOYMENT.md`.

### Modifié

- Dates affichées à l'heure de Ouagadougou et montants en unités lisibles dans les
  historiques de commande et de litige.

### Corrigé (vérification d'une installation neuve)

- `contracts:deploy:local` et `deploy:bsc-testnet` compilent les contrats avant de
  déployer (échec sur un clone neuf).
- Une variable vide dans `apps/api/.env` (ex. `DATA_ENCRYPTION_KEY=`) est traitée comme
  absente : les clés de développement sont générées au lieu de bloquer le démarrage.
- La racine de l'API (`/`) répond par un état de service au lieu d'une erreur 404.
- KOLIS-BF : un seul canal vérifié (e-mail ou téléphone) suffit pour accéder à l'espace
  personnel, comme côté serveur ; un rappel invite à vérifier le second.
- Adresse de livraison signalée comme obligatoire pour les produits.
- Champs obligatoires : astérisque masqué aux lecteurs d'écran, mention « obligatoire »
  et `aria-required`.
- `npm run chain:local` et le test e2e lancent `npx` de façon compatible Windows.

### Retiré

- Scripts npm `db:import-legacy` et `deploy:tron-nile`, qui pointaient vers des
  fichiers inexistants (fonctionnalités inscrites dans « Reste à faire »).

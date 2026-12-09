# Changelog

Format inspiré de « Keep a Changelog ». Version de travail : 2.0.0 (non publiée,
phase de test — aucun déploiement en production ni sur le Mainnet).

## [Non publié] — 2026-12-09 (démarrage local : diagnostic et fiabilisation)

### Ajouté

- `DIAGNOSTIC-KOLIS.cmd` / `node scripts/kolis-local.mjs diagnose` : diagnostic complet en
  lecture seule, causes probables, rapport avec secrets masqués.
- Vérification réelle des dépendances natives (Vite/rollup, esbuild, lightningcss,
  Tailwind, Hardhat) avant START ; réparation automatique par INSTALL.
- Vérification finale des quatre services avant l'ouverture du navigateur.
- Tests `scripts/local/diagnostics.test.mjs` (6).

### Modifié

- KOLIS-BF et l'ADMIN écoutent explicitement sur `127.0.0.1` lorsqu'ils sont lancés par
  le gestionnaire (contrôle de disponibilité sur la même adresse).
- Journaux des services sans codes couleur (`NO_COLOR`).

## [Non publié] — 2026-12-09 (installation locale permanente)

### Ajouté

- Gestionnaire local `scripts/kolis-local.mjs` (Node seul, aucune nouvelle dépendance) :
  `install` (idempotent, ne régénère jamais les clés, ne modifie jamais un `.env`
  existant), `start` (attente de disponibilité réelle, pas de doublon, conflit de port
  expliqué, nettoyage en cas d'échec), `stop` (seulement les processus KOLIS de ce
  dossier, sauvegarde automatique), `restart`, `status`, `test` (rapport horodaté dans
  `kolis-local/reports/`), `backup`, `restore` (empreintes SHA-256, confirmation
  `RESTAURER`, état remplacé archivé), `create-owner`, `recover-owner`, `demo-users`,
  `demo-admins`, `advance-time`.
- Dossier `windows/` : `INSTALL`, `START`, `STOP`, `RESTART`, `STATUS`, `TEST`, `BACKUP`,
  `RESTORE`, `CREATE-OWNER`, `RECOVER-OWNER`, `DEMO-USERS`, `DEMO-ADMINS`,
  `ADVANCE-TIME` (`*-KOLIS.cmd`) et raccourcis du Bureau (`create-shortcuts.ps1`, sans
  changement de la stratégie d'exécution PowerShell).
- Chaîne locale persistante (`contracts/scripts/persistent-chain.cjs`) : journal en ajout
  seul synchronisé sur disque, rejeu vérifié bloc par bloc (numéro, horodatage,
  empreinte), instance unique, ligne tronquée mise de côté, opérations non
  reproductibles refusées, avertissement si la version de Hardhat change.
- Redéploiement local uniquement après confirmation (`REINITIALISER` / `DEPLOYER`), avec
  archivage de l'ancien déploiement ; la base métier n'est jamais réinitialisée.
- Comptes de démonstration (acheteur, vendeur, un administrateur par rôle) avec mots de
  passe aléatoires, créés par les vraies routes de l'API.
- Tests : `local-chain-reset.test.ts` (2), `scripts/local/process-match.test.mjs` (4).
- Documentation : `docs/WINDOWS_LOCAL_SETUP.md`, `docs/TEST_GUIDE_LOCAL.md`.

### Modifié

- Node.js minimum : 22.13 (module `node:sqlite` sans option expérimentale).
- Jetons locaux nommés « KOLIS tUSDT/tUSDC BEP20 (TEST — sans valeur réelle) » ; même
  mention dans KOLIS-BF et l'ADMIN.
- Remplacement du contrat de séquestre d'un réseau : curseur d'indexation ramené au bloc
  de déploiement ; curseur au-delà de la tête de chaîne : erreur explicite.
- Saisie masquée des mots de passe en ligne de commande : traitement caractère par
  caractère (collage, retour arrière Windows, Ctrl+C).

## [Non publié] — 2026-12-09 (finalisation)

### Ajouté

- Audit de finalisation à partir du code réel (`docs/AUDIT_FINALISATION.md`).
- Import contrôlé des anciennes données (`npm run db:import-legacy -- --source <fichier>`,
  simulation par défaut, `--apply` avec sauvegarde préalable) : utilisateurs et annonces
  repris comme données de démonstration, le reste archivé dans `legacy_records`
  (migration `0002`, table immuable, secrets masqués).
- Récupération contrôlée du compte propriétaire en ligne de commande
  (`npm run admin:recover-owner`), journalisée.
- Signalement d'un message par une partie ; consultation du seul message signalé par
  l'administration, avec motif obligatoire et journalisation.
- Accusés « Envoyé » / « Lu » dans la messagerie.
- Landing page : avantages acheteurs et vendeurs, sécurité et transparence, FAQ,
  appels à l'action « Commencer maintenant » et « Découvrir le fonctionnement ».
- TRON : vérification des décimales de l'USDT TRC20 au démarrage (TronGrid, lecture
  seule) ; script `deploy:tron-nile` (sans dépendance TronWeb, refuse tout réseau autre
  que Nile, vérifie la transaction avant signature) ; `npm run chain:check-tokens`.
- Tests : 26 tests API (66 au total), 5 tests contrats (65), étape e2e messagerie (20).

### Modifié

- zod 3 → 4 (avis de sécurité GHSA-mrhx-c7xc-m3w5) ; messages de validation en français
  conservés. `npm audit --omit=dev` : 0 vulnérabilité.
- La page commande ouvre directement l'onglet demandé (`?tab=messages`).

### Corrigé

- **Sécurité** : les notes internes d'un litige (`ADMIN_NOTE`) étaient renvoyées à
  l'acheteur et au vendeur dans la chronologie ; elles sont désormais réservées à
  l'administration.
- Messagerie : `useEffect` renvoyant la promesse de `scrollIntoView` (erreur React sur
  Chromium récent).
- `docs/AUDIT_EXISTANT.md` mentionnait à tort un script d'import existant.

### Rétabli

- Scripts npm `db:import-legacy` et `deploy:tron-nile`, désormais adossés à des
  fichiers réels et testés.

### Connu

- 17 alertes `npm audit` restantes, limitées aux outils de développement des contrats
  (Hardhat 2) ; migration Hardhat 3 à planifier.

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

# DEVELOPMENT_STATUS — KOLIS-BF & KOLIS SUPERVISION ADMIN

Fichier de suivi permanent (voir `DEVELOPPEMENT_CONTINU.md`). À chaque session :
lire `CLAUDE.md`, ce fichier, puis reprendre à la première tâche non terminée.

Statuts : **À FAIRE** · **EN COURS** · **TERMINÉ** · **BLOQUÉ**.
« TERMINÉ » signifie : implémenté **et** vérifié par un test réellement exécuté.

Branche de travail : `claude/affectionate-euler-17w5og` (créée depuis
`bassingasama-rgb-preview`).

## Phase 1 — Audit et inventaire

| Tâche | Statut | Notes |
|---|---|---|
| Lecture CLAUDE.md, DEVELOPPEMENT_CONTINU.md, cahier des charges | TERMINÉ | cahier des charges enregistré dans `docs/CAHIER_DES_CHARGES.md` |
| Analyse des deux archives ZIP | TERMINÉ | `docs/AUDIT_EXISTANT.md` |
| Inventaire des données existantes | TERMINÉ | données démo uniquement |
| Sauvegarde | TERMINÉ | archives conservées intactes à la racine |

## Phase 2 — Architecture

| Tâche | Statut | Notes |
|---|---|---|
| Architecture et décisions | TERMINÉ | `docs/ARCHITECTURE.md` (décisions D1 à D12) |
| Monorepo (workspaces npm) | TERMINÉ | `packages/shared`, `packages/ui`, `apps/api`, `apps/web`, `apps/admin`, `contracts` |
| Schéma de base et migrations | TERMINÉ | `apps/api/src/db/migrations/0001_initial.sql` (SQLite, déclencheurs d'immuabilité) |

## Phases 3 à 13

| Phase | Tâche | Statut | Vérification |
|---|---|---|---|
| 3 | Landing page KOLIS-BF (séquestre, livraison, avantages, sécurité, FAQ, CTA) | TERMINÉ | `apps/web/src/pages/Landing.tsx` ; contrôle Chromium (liens, ancre, FAQ, mobile) |
| 4 | Authentification utilisateurs (API) | TERMINÉ | `apps/api/test/auth.test.ts` |
| 4 | KYC (API : soumission, documents chiffrés, statuts, examen admin) | TERMINÉ | `kyc.test.ts` |
| 5 | Marketplace (API : annonces, catégories, images, recherche FTS, signalements) | TERMINÉ | `orders-chain.test.ts`, `supervision.test.ts` |
| 6 | Moteur transactionnel (commandes, statuts séparés, événements immuables, frais) | TERMINÉ | `orders-chain.test.ts` |
| 7 | Contrat escrow BSC + tests | TERMINÉ | `contracts/test/bsc.test.ts` (Hardhat en mémoire) |
| 7 | Contrat escrow TRON + tests | TERMINÉ (EVM) | `contracts/test/tron.test.ts` — exécuté sur EVM local, pas encore sur Nile |
| 7 | Wallets (API : preuve de propriété EVM/TRON, adresses vendeur, délai, historique) | TERMINÉ | `orders-chain.test.ts` |
| 7 | Vérification des paiements en chaîne + indexeur BSC | TERMINÉ | chaîne locale : `orders-chain.test.ts` |
| 7 | Indexeur / client TRON (TronGrid) | TERMINÉ (simulé) | `tron-client.test.ts` contre un faux TronGrid ; **jamais** contre un contrat Nile réel |
| 7 | Déploiement BSC Testnet | BLOQUÉ | script `deploy:bsc-testnet` prêt, jamais exécuté : clé de déploiement + tBNB non fournis |
| 7 | Déploiement TRON Nile | BLOQUÉ | script `deploy:tron-nile` écrit (sans TronWeb), testé contre un nœud simulé (`tron-deploy.test.ts`), refuse tout réseau autre que Nile ; jamais exécuté : clé + TRX de test non fournis |
| 7 | Vérification on-chain des décimales des jetons | TERMINÉ | BSC : `token-decimals.test.ts` ; TRON : `tron-client.test.ts` ; `npm run chain:check-tokens` (lecture seule) |
| 8 | Messagerie par commande (API) | TERMINÉ | `disputes.test.ts` |
| 8 | Litiges, preuves immuables, arbitrage double validation + quorum en chaîne, appel | TERMINÉ | `disputes.test.ts` (exécution réelle du contrat local) |
| 9 | Historique et notifications (API) | TERMINÉ | `GET /api/orders`, `/api/notifications` |
| 10 | Supervision : auth admin + MFA + Super Admin + rôles | TERMINÉ | `admin.test.ts` |
| 10 | Supervision : utilisateurs, transactions, séquestres, modération, audit, stats, paramètres, système | TERMINÉ (API) | `supervision.test.ts` |
| 11 | Synchronisation : outbox, dispatcher, indexeur, maintenance | TERMINÉ | `supervision.test.ts`, `orders-chain.test.ts` |
| 11 | Mobile Money | ABSTRACTION | interface + statut « non configuré » ; aucune intégration réelle |
| 12 | Frontend KOLIS-BF (marketplace, compte, KYC, annonces, commandes, paiement wallet, livraison, litiges, messagerie, notifications) | TERMINÉ | typecheck + `npm run test:e2e` (parcours principal et litige) |
| 12 | Frontend KOLIS SUPERVISION ADMIN (tableau de bord, KYC, utilisateurs, transactions, litiges, modération, audit, espace propriétaire) | TERMINÉ | typecheck + `npm run test:e2e` |
| 12 | Tests e2e navigateur | TERMINÉ | `scripts/e2e.mjs` : 20/20 étapes |
| 14 | Finalisation (audit `docs/AUDIT_FINALISATION.md`) | TERMINÉ | voir §7 de l'audit |
| 14 | Import des anciennes données | TERMINÉ | `npm run db:import-legacy` ; `legacy-import.test.ts` ; exécuté sur l'archive fournie |
| 14 | Récupération contrôlée du propriétaire | TERMINÉ | `npm run admin:recover-owner` ; `finalisation.test.ts` |
| 13 | Documentation (README, API, DATABASE, SECURITY, BLOCKCHAIN, TESTING, DEPLOYMENT, CHANGELOG) | TERMINÉ | reflète le code au 9 décembre 2026 |
| 15 | Installation locale permanente (gestionnaire `scripts/kolis-local.mjs`, dossier `windows\`) | TERMINÉ (Linux) · Windows À VALIDER | install / start / stop / restart / status / test / backup / restore exécutés sous Linux ; `.cmd`/`.ps1` contrôlés mais non exécutés sous Windows (`docs/WINDOWS_LOCAL_SETUP.md` § 14) |
| 15 | Chaîne locale persistante (journal + rejeu vérifié) | TERMINÉ | `contracts/scripts/persistent-chain.cjs` ; persistance, arrêt brutal, journal tronqué/falsifié vérifiés |
| 15 | Comptes et administrateurs de démonstration | TERMINÉ | `DEMO-USERS-KOLIS`, `DEMO-ADMINS-KOLIS` exécutés ; permissions vérifiées |
| 15 | Guides `docs/WINDOWS_LOCAL_SETUP.md`, `docs/TEST_GUIDE_LOCAL.md` | TERMINÉ | — |
| 16 | Diagnostic du démarrage local (`DIAGNOSTIC-KOLIS`), contrôle des dépendances natives, vérification finale | TERMINÉ (Linux) · Windows À VALIDER | panne signalée sous Windows (interfaces 5173/5174 injoignables) : cause non encore établie faute d'accès au PC ; voir journal des sessions |

### Derniers résultats de tests réellement exécutés

Exécution du 9 décembre 2026 :

Campagne `node scripts/kolis-local.mjs test` (rapport `tests-20261209-163224`) :

- `npm run typecheck` : sans erreur.
- `npm run test:local` (gestionnaire local et diagnostic) : 10/10 réussis.
- `npm run test -w @kolis/contracts` : 65/65 réussis.
- `npm run test -w @kolis/api` : 68/68 réussis.
- `npm run test:e2e` : 20/20 étapes réussies (chaîne locale, navigateur réel).
- `npm run build` : réussi ; `npm audit --omit=dev` : 0 vulnérabilité.

### Problèmes connus

- `npm audit` (outils de développement uniquement) : 17 alertes amenées par Hardhat 2
  (`tmp`, `serialize-javascript`, `glob`…) ; aucune dans les applications livrées.
  Correction = migration vers Hardhat 3 (voir `docs/SECURITY.md` §11).
- Limitation de débit et workers en mémoire : une seule instance de l'API.
- En-tête `Idempotency-Key` non implémenté (idempotence assurée par contraintes uniques).

## Reste à faire

| Tâche | Priorité | Blocage |
|---|---|---|
| Validation réelle des scripts `windows\*.cmd` sur le PC du propriétaire | haute | machine Windows (procédure : `docs/WINDOWS_LOCAL_SETUP.md` § 14) |
| Bouton « remboursement à l'expiration d'un litige » (`refundOnDisputeTimeout`) dans l'interface | basse | — (fonction du contrat testée) |
| Déploiement et essais réels sur BSC Testnet | haute | clé + tBNB |
| Déploiement TRON Nile (`npm run deploy:tron-nile -w @kolis/contracts`) + essais réels du client TRON | haute | clé + TRX de test, adresses de gouvernance et d'arbitres |
| Tests navigateur dédiés : réinitialisation du mot de passe, formulaire KYC, éditeur d'annonces, remboursement vendeur | moyenne | — |
| Migration Hardhat 3 (alertes des outils de développement) | moyenne | — |
| WalletConnect | moyenne | `projectId` |
| Envoi réel e-mail / SMS | moyenne | SMTP / fournisseur SMS |
| Mobile Money réel | basse | API et identifiants opérateurs |
| En-tête `Idempotency-Key` | basse | — |
| Audit de sécurité indépendant | requis avant production | prestataire externe |

## Dépendances externes (à fournir par le propriétaire)

| Dépendance | Usage | Statut |
|---|---|---|
| Clé privée de déploiement + BNB de test | déploiement sur BSC Testnet | non fournie |
| Compte TRON Nile + TRX de test | déploiement sur TRON Nile | non fournie |
| Projet WalletConnect (`projectId`) | connexion WalletConnect | non fourni |
| SMTP ou fournisseur SMS | envoi réel des codes de vérification | non fourni (boîte d'envoi locale en développement) |
| API Orange Money / Moov / Wave | Mobile Money | non fournies |

## Journal des sessions

- **2026-12-09** : audit, architecture, enregistrement du cahier des charges ;
  API, contrats, frontends KOLIS-BF et admin ; test de bout en bout ; vérification
  des décimales BSC ; retrait des scripts npm pointant vers des fichiers absents
  (`db:import-legacy`, `deploy:tron-nile`) ; documentation complète.
- **2026-12-09 (suite)** : vérification d'une installation neuve sur les ports standard
  (20/20 dans le navigateur, paiement et libération sur chaîne locale) ; 7 problèmes
  corrigés (voir `CHANGELOG.md`). Non vérifié : PC Windows du propriétaire, vraie
  extension MetaMask.
- **2026-12-09 (finalisation)** : audit de finalisation (`docs/AUDIT_FINALISATION.md`) ;
  tests des éléments non testés (`finalisation.test.ts`, `disputes-timeout.test.ts`) ;
  fuite des notes internes de litige vers les parties corrigée ; signalement et
  consultation justifiée d'un message ; accusés de lecture ; récupération du
  propriétaire ; landing page complète ; import des anciennes données ; client TRON,
  décimales TRON et script de déploiement Nile testés hors réseau ; zod 4 ;
  e2e 20/20. Testnets publics : accès réseau vérifiés, bloqués par les clés et fonds
  de test.
- **2026-12-09 (installation locale permanente)** : gestionnaire Node unique
  (`scripts/kolis-local.mjs`) et lanceurs `windows\*.cmd` (installation idempotente,
  démarrage/arrêt sans doublon ni arrêt de processus étrangers, état, tests avec
  rapport horodaté, sauvegarde/restauration confirmée) ; chaîne Hardhat locale
  **persistante** par journal et rejeu vérifié bloc par bloc ; réinitialisation de chaîne
  uniquement avec confirmation et archivage, sans toucher à la base ; curseur
  d'indexation recalé après déploiement ; jetons libellés « TEST — sans valeur
  réelle » ; comptes et administrateurs de démonstration. Vérifié sous Linux ;
  non exécuté sous Windows.
- **2026-12-09 (diagnostic du démarrage Windows)** : le propriétaire signale que
  http://localhost:5173 et http://localhost:5174 ne s'ouvrent pas sur son PC Windows.
  Aucun dossier de son PC n'était partagé avec la session (Remote Control) : la cause
  exacte n'a pas pu être constatée sur la machine. Ajouts : diagnostic en lecture seule
  (`DIAGNOSTIC-KOLIS.cmd`), contrôle réel des dépendances natives avant START avec
  réparation par INSTALL, écoute de Vite fixée sur 127.0.0.1, vérification finale des
  quatre services avant d'ouvrir le navigateur. Validés sous Linux ; à exécuter sur le
  PC Windows.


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
| Architecture et décisions | TERMINÉ | `docs/ARCHITECTURE.md` (à compléter avec les décisions récentes) |
| Monorepo (workspaces npm) | TERMINÉ | `packages/shared`, `apps/api`, `contracts` ; `apps/web`, `apps/admin` à créer |
| Schéma de base et migrations | TERMINÉ | `apps/api/src/db/migrations/0001_initial.sql` (SQLite, déclencheurs d'immuabilité) |

## Phases 3 à 13

| Phase | Tâche | Statut | Vérification |
|---|---|---|---|
| 3 | Landing page KOLIS-BF | À FAIRE | |
| 4 | Authentification utilisateurs (API) | TERMINÉ | `apps/api/test/auth.test.ts` |
| 4 | KYC (API : soumission, documents chiffrés, statuts, examen admin) | TERMINÉ | `kyc.test.ts` |
| 5 | Marketplace (API : annonces, catégories, images, recherche FTS, signalements) | TERMINÉ | `orders-chain.test.ts`, `supervision.test.ts` |
| 6 | Moteur transactionnel (commandes, statuts séparés, événements immuables, frais) | TERMINÉ | `orders-chain.test.ts` |
| 7 | Contrat escrow BSC + tests | TERMINÉ | `contracts/test/bsc.test.ts` (Hardhat en mémoire) |
| 7 | Contrat escrow TRON + tests | TERMINÉ (EVM) | `contracts/test/tron.test.ts` — exécuté sur EVM local, pas encore sur Nile |
| 7 | Wallets (API : preuve de propriété EVM/TRON, adresses vendeur, délai, historique) | TERMINÉ | `orders-chain.test.ts` |
| 7 | Vérification des paiements en chaîne + indexeur BSC | TERMINÉ | chaîne locale : `orders-chain.test.ts` |
| 7 | Indexeur / client TRON (TronGrid) | EN COURS | code écrit, **non exécuté** contre un contrat réel (Nile non déployé) |
| 7 | Déploiement BSC Testnet / TRON Nile | BLOQUÉ | clé de déploiement + BNB/TRX de test non fournis |
| 8 | Messagerie par commande (API) | TERMINÉ | `disputes.test.ts` |
| 8 | Litiges, preuves immuables, arbitrage double validation + quorum en chaîne, appel | TERMINÉ | `disputes.test.ts` (exécution réelle du contrat local) |
| 9 | Historique et notifications (API) | TERMINÉ | `GET /api/orders`, `/api/notifications` |
| 10 | Supervision : auth admin + MFA + Super Admin + rôles | TERMINÉ | `admin.test.ts` |
| 10 | Supervision : utilisateurs, transactions, séquestres, modération, audit, stats, paramètres, système | TERMINÉ (API) | `supervision.test.ts` |
| 11 | Synchronisation : outbox, dispatcher, indexeur, maintenance | TERMINÉ | `supervision.test.ts`, `orders-chain.test.ts` |
| 11 | Mobile Money | ABSTRACTION | interface + statut « non configuré » ; aucune intégration réelle |
| 12 | Frontend KOLIS-BF | À FAIRE | |
| 12 | Frontend KOLIS SUPERVISION ADMIN | À FAIRE | |
| 12 | Tests e2e navigateur | À FAIRE | |
| 13 | Documentation (API, DATABASE, SECURITY, BLOCKCHAIN, TESTING, DEPLOYMENT, CHANGELOG) | À FAIRE | |

### Derniers résultats de tests réellement exécutés

- `npm run test -w @kolis/contracts` : 60/60 réussis.
- `npm run test -w @kolis/api` : 39/39 réussis.

### Problèmes connus

- `npm audit` : avis de sévérité haute sur zod < 4.6.6 (épuisement mémoire sur
  collections surdimensionnées). Atténué par la limite de taille des corps de requête ;
  migration vers zod 4 à planifier (changement majeur).

## Dépendances externes (à fournir par le propriétaire)

| Dépendance | Usage | Statut |
|---|---|---|
| Clé privée de déploiement + BNB de test | déploiement sur BSC Testnet | non fournie |
| Compte TRON Nile + TRX de test | déploiement sur TRON Nile | non fournie |
| Projet WalletConnect (`projectId`) | connexion WalletConnect | non fourni |
| SMTP ou fournisseur SMS | envoi réel des codes de vérification | non fourni (boîte d'envoi locale en développement) |
| API Orange Money / Moov / Wave | Mobile Money | non fournies |

## Journal des sessions

- **2026-12-09** : audit, architecture, enregistrement du cahier des charges.

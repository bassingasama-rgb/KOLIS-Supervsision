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
| Architecture et décisions | TERMINÉ | `docs/ARCHITECTURE.md` |
| Monorepo (workspaces npm) | À FAIRE | |
| Schéma de base et migrations | À FAIRE | |

## Phases 3 à 13

| Phase | Tâche | Statut |
|---|---|---|
| 3 | Landing page KOLIS-BF | À FAIRE |
| 4 | Authentification utilisateurs (inscription, vérification, connexion, sessions, récupération) | À FAIRE |
| 4 | KYC (formulaire, documents chiffrés, statuts) | À FAIRE |
| 5 | Marketplace (annonces, catégories, images, recherche, signalements) | À FAIRE |
| 6 | Moteur transactionnel (commandes, statuts, événements, frais) | À FAIRE |
| 7 | Contrat escrow BSC + tests | À FAIRE |
| 7 | Contrat escrow TRON + tests | À FAIRE |
| 7 | Wallets (EVM, TronLink), adresses vendeur, vérification de propriété | À FAIRE |
| 7 | Vérification des paiements en chaîne, indexeur | À FAIRE |
| 8 | Messagerie par commande | À FAIRE |
| 8 | Litiges, preuves, arbitrage | À FAIRE |
| 9 | Historique, tableau de bord, notifications | À FAIRE |
| 10 | Supervision : auth admin + MFA + Super Admin | À FAIRE |
| 10 | Supervision : modules (utilisateurs, KYC, transactions, escrow, litiges, marketplace, audit, stats, paramètres) | À FAIRE |
| 11 | Synchronisation (outbox, worker) | À FAIRE |
| 12 | Tests et corrections | À FAIRE |
| 13 | Livraison : guides d'installation, de lancement, de configuration | À FAIRE |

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

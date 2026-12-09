# Audit de finalisation — 9 décembre 2026

Audit établi à partir du **code réel**, des tests présents dans le dépôt et de leurs
résultats d'exécution, confrontés à `CLAUDE.md` et au cahier des charges
(`docs/CAHIER_DES_CHARGES.md`). Il sert de base aux travaux de finalisation ; l'état
après travaux est tenu à jour dans `DEVELOPMENT_STATUS.md` (section « Finalisation »).

Légende :

| Code | Signification |
|---|---|
| **T** | terminé **et** couvert par un test réellement exécuté (fichier cité) |
| **D** | développé, mais test insuffisant ou seulement indirect |
| **P** | partiellement développé |
| **N** | non développé |
| **B** | bloqué par une dépendance externe (accès, clé, fournisseur) |

Tests de référence : `contracts/test/*` (60), `apps/api/test/*` (40), `scripts/e2e.mjs`
(19 étapes, navigateur), vérification d'installation sur ports standard (20 contrôles,
`docs/TESTING.md` §4).

## 1. Architecture et règles absolues

| Exigence | État | Preuve / remarque |
|---|---|---|
| Deux frontends distincts, un backend, une base commune | T | monorepo ; e2e sur les deux apps |
| Admin strictement privé, aucune inscription admin publique | T | `admin.test.ts` |
| Super Admin seul gestionnaire des administrateurs | T | `admin.test.ts` |
| Aucune clé privée / seed stockée ou demandée | T | aucun champ ; revue de code |
| Escrows BSC et TRON distincts, seuls USDT/USDC BEP20 et USDT TRC20 | T | `contracts/test/*`, contrainte SQL |
| Aucun USDC TRC20 | T | contrainte `CHECK`, ABI TRON sans second jeton (test) |
| Testnets uniquement, Mainnet désactivé | T | `supervision.test.ts` (aucun mainnet) |
| Aucun retrait arbitraire ; litige dans l'escrow d'origine | T | tests contrats + `disputes.test.ts` + e2e |

## 2. KOLIS-BF

| Fonctionnalité | État | Preuve / remarque |
|---|---|---|
| Landing page | **P** | existe, mais il manque des sections du cahier des charges (avantages acheteurs / vendeurs, sécurité et transparence, FAQ) et les CTA « Commencer maintenant », « Découvrir le fonctionnement » |
| Pages « Comment ça marche », « Sécurité » | D | affichage vérifié (contrôle d'installation) |
| Inscription, vérification e-mail/téléphone | T | `auth.test.ts`, contrôle navigateur |
| Renvoi de code de vérification | D | non testé |
| Connexion, déconnexion, verrouillage | T | `auth.test.ts`, navigateur |
| Mot de passe oublié / réinitialisation | T (API) / D (interface) | `auth.test.ts` ; écran non testé |
| Gestion des sessions utilisateur (liste, révocation) | D | non testé |
| MFA utilisateur facultative | D | non testé |
| KYC : documents, pays UEMOA + « Autre », contrôles, statuts | T (API) / D (interface) | `kyc.test.ts` ; formulaire avec fichiers non testé en navigateur |
| Marketplace : recherche, filtres, tri, fiche | T | `orders-chain.test.ts`, navigateur (recherche) |
| Profil vendeur public | D | non testé |
| Annonces : création, modification, images, archivage | T (API) / D (interface) | `orders-chain.test.ts` ; éditeur non testé en navigateur |
| Signalement d'annonce | T | `supervision.test.ts` |
| Commande, copie des informations commerciales | T | `orders-chain.test.ts`, navigateur |
| Paiement wallet EVM (MetaMask, Trust, SafePal…) | T (local) | e2e + contrôle d'installation (wallet injecté) ; jamais avec une vraie extension |
| WalletConnect | **B** | `projectId` requis |
| Paiement TronLink (TRON) | **D / B** | code présent, jamais exécuté (aucun séquestre TRON déployé) |
| Avertissements réseau par actif | T | affichés dans le panneau de paiement |
| Adresse de réception vendeur (preuve, délai, historique) | T | `orders-chain.test.ts` |
| Livraison (préparation, expédition, livraison, suivi) | T | `orders-chain.test.ts`, navigateur |
| Confirmation de réception → libération | T | `orders-chain.test.ts`, navigateur |
| Libération automatique après protection | T | `orders-chain.test.ts`, tests contrats |
| Remboursement volontaire du vendeur | T (API/contrat) / D (interface) | `orders-chain.test.ts` |
| Annulation avant paiement | T | `orders-chain.test.ts` |
| Messagerie par commande, pièces jointes chiffrées | T | `disputes.test.ts`, navigateur |
| Indication de lecture des messages | D | code présent, non testé |
| Signalement d'un message | **N** | absent |
| Litiges : ouverture, preuves, réponses, chronologie | T | `disputes.test.ts`, e2e |
| Remboursement à l'expiration du litige (`refundOnDisputeTimeout`) | T (contrat) / D (synchronisation API) | testé dans les contrats seulement |
| Historique filtré (en cours, réussies, litiges, annulées, remboursées…) | D | filtres présents, non testés |
| Tableau de bord utilisateur | D | affichage vérifié |
| Notifications (liste, lu, tout lu) | D | création testée indirectement ; lecture non testée |

## 3. KOLIS SUPERVISION ADMIN

| Fonctionnalité | État | Preuve / remarque |
|---|---|---|
| Connexion, MFA obligatoire, anti-rejeu, verrouillage | T | `admin.test.ts`, e2e |
| Codes de secours MFA | D | générés ; usage non testé |
| Step-up (validation renforcée) | T | `admin.test.ts`, e2e |
| Récupération sécurisée du compte propriétaire | **N** | aucune procédure si le propriétaire perd mot de passe et MFA |
| Création d'administrateurs, rôles, permissions | T | `admin.test.ts`, e2e |
| Désactivation, révocation de sessions, réinitialisation d'accès | T (désactivation) / D (révocation, réinitialisation) | partiellement testé |
| Sessions de l'admin, « déconnecter les autres » | D | non testé |
| Tableau de bord, statistiques | T | `supervision.test.ts` |
| Utilisateurs : recherche, fiche, restriction, suspension | T | `supervision.test.ts` |
| KYC : examen, documents, approbation, rejet motivé, complément | T | `kyc.test.ts`, e2e |
| Transactions et séquestres | T | `orders-chain.test.ts`, navigateur |
| Litiges : consultation encadrée, décision à deux, quorum, appel | T | `disputes.test.ts`, e2e |
| Litiges : demande d'informations, notes internes | D | non testé |
| Modération et signalements | T | `supervision.test.ts` |
| Journal d'audit chaîné, vérification | T | e2e, navigateur |
| Paramètres (propriétaire) | T | `supervision.test.ts` |
| Supervision technique | T | `supervision.test.ts`, navigateur |
| Toutes les pages du menu accessibles | T | contrôle d'installation (15 pages) |

## 4. Blockchain

| Fonctionnalité | État | Preuve / remarque |
|---|---|---|
| Contrats BSC et TRON (dépôt, libération, remboursement, litiges, gouvernance) | T | 60 tests |
| Vérification des paiements BSC et indexeur | T | `orders-chain.test.ts` |
| Vérification des décimales BSC | T | `token-decimals.test.ts` |
| Client / indexeur TRON (TronGrid) | **D** | code présent, **aucun test** |
| Vérification des décimales TRON | **N** | statut `NOT_CHECKED` |
| Script de déploiement TRON Nile | **N** | absent |
| Déploiement BSC Testnet | B | script prêt, clé + tBNB requis |
| Tests sur testnets publics | B | accès requis |

## 5. Transverse

| Exigence | État | Preuve / remarque |
|---|---|---|
| Import des anciennes données | **N** | le script annoncé n'existait pas ; `docs/AUDIT_EXISTANT.md` le mentionne à tort |
| Mobile Money (abstraction, « non configuré ») | T | `supervision.test.ts` ; intégrations réelles B |
| E-mail / SMS réels | B | SMTP / fournisseur SMS |
| Synchronisation par outbox, reprise | T | `supervision.test.ts`, `orders-chain.test.ts` |
| En-tête `Idempotency-Key` | N | non requis par le cahier ; idempotence par contraintes uniques |
| Sauvegarde de la base | D | script présent, non testé |
| Dépendances vulnérables (`npm audit`) | **P** | zod 3 (avis élevé), outils de développement |
| Audit de sécurité indépendant | B | prestataire externe |

## 6. Plan de finalisation (ordre d'exécution)

1. Vérification fonctionnelle : tests des éléments **D** (API et navigateur).
2. Fonctionnalités manquantes réalisables sans tiers : landing page complète,
   signalement de message, récupération du compte propriétaire.
3. Import des anciennes données (lecture seule de l'archive, marquage démo).
4. TRON : vérification des décimales, tests du client TronGrid, script de
   déploiement Nile (non exécuté sans clé).
5. Dépendances : migration zod 4, corrections `npm audit`.
6. Testnets : procédures et scripts prêts, exécution dès réception des accès.
7. Revue finale sécurité et cohérence entre les deux applications.

## 7. État après travaux (9 décembre 2026)

Résultats réellement exécutés à la fin des travaux : contrats **65/65**, API **66/66**,
e2e **20/20 étapes** (aucune erreur JavaScript), `npm run typecheck` sans erreur,
`npm audit --omit=dev` → **0 vulnérabilité**.

| Élément (état initial) | État final | Preuve |
|---|---|---|
| Landing page (P) | T | sections avantages, sécurité et transparence, FAQ, CTA « Commencer maintenant » / « Découvrir le fonctionnement » ; contrôle Chromium (mobile 390 px) : liens, ancre `#fonctionnement`, FAQ dépliable, aucun débordement, aucune erreur JS |
| Renvoi de code de vérification (D) | T | `finalisation.test.ts` |
| Sessions utilisateur (D) | T | `finalisation.test.ts` |
| MFA utilisateur (D) | T | `finalisation.test.ts` |
| Profil vendeur public (D) | T | `finalisation.test.ts` |
| Indication de lecture (D) | T | `finalisation.test.ts`, e2e étape 11 |
| Signalement d'un message (N) | T | `finalisation.test.ts`, e2e étape 11 |
| Remboursement à l'expiration du litige, synchronisation API (D) | T | `disputes-timeout.test.ts` |
| Historique filtré (D) | T | `finalisation.test.ts` |
| Notifications (D) | T | `finalisation.test.ts` ; lien direct vers l'onglet messagerie (e2e) |
| Codes de secours MFA (D) | T | `finalisation.test.ts` |
| Récupération du compte propriétaire (N) | T | `npm run admin:recover-owner` ; `finalisation.test.ts` |
| Révocation de sessions, réinitialisation d'accès (D) | T | `finalisation.test.ts` |
| Litiges : demande d'informations, notes internes (D) | T | `disputes-timeout.test.ts` — **fuite corrigée** : les notes internes étaient renvoyées aux parties |
| Client / indexeur TRON (D) | T (contre faux TronGrid) | `tron-client.test.ts` ; jamais contre un contrat Nile réel |
| Vérification des décimales TRON (N) | T | `tron-client.test.ts` ; lecture réelle (lecture seule) USDT TRC20 mainnet : 6 décimales |
| Script de déploiement TRON Nile (N) | D | `contracts/test/tron-deploy.test.ts` (nœud simulé) ; **jamais exécuté** sur Nile |
| Import des anciennes données (N) | T | `legacy-import.test.ts` ; exécution réelle sur l'archive fournie (2 utilisateurs et 4 annonces de démonstration importés, 13 lignes archivées, relance idempotente) |
| Sauvegarde de la base (D) | T | `finalisation.test.ts` |
| Dépendances vulnérables (P) | T (production) / accepté (développement) | zod 4 ; 17 alertes restantes limitées à Hardhat 2 (voir `docs/SECURITY.md` §11) |

Restent **D** (développés, sans test navigateur dédié) : écran de réinitialisation du
mot de passe, formulaire KYC avec fichiers, éditeur d'annonces, remboursement
volontaire depuis l'interface, tableau de bord utilisateur, paiement TronLink.
Leur logique serveur est couverte par les tests API.

Restent **B** (accès externes) : BSC Testnet et TRON Nile (clé de déploiement de test,
tBNB / TRX de test, adresses de gouvernance et d'arbitres), WalletConnect
(`projectId`), e-mail / SMS, Mobile Money, audit indépendant. Les accès réseau ont été
vérifiés : le RPC BSC Testnet répond (chainId 97) et TronGrid Nile est joignable.

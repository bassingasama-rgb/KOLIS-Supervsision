# Architecture — KOLIS-BF & KOLIS SUPERVISION ADMIN

Ce document décrit l'architecture **réellement en place** dans le dépôt. Chaque
décision importante est consignée en fin de document (§ 8).

## 1. Vue d'ensemble

```
 ┌──────────────────────┐        ┌───────────────────────────┐
 │ KOLIS-BF (apps/web)  │        │ KOLIS SUPERVISION ADMIN   │
 │ React + Vite         │        │ (apps/admin) React + Vite │
 │ public, port 5173    │        │ privé, port 5174          │
 └──────────┬───────────┘        └─────────────┬─────────────┘
            │  /api/*  (cookie kolis_sid)      │ /admin-api/* (cookie kolis_admin_sid)
            ▼                                  ▼
 ┌─────────────────────────────────────────────────────────────┐
 │ BACKEND CENTRAL (apps/api) — Node 22, Express 5, TypeScript │
 │ auth · KYC · marketplace · commandes · transactions ·       │
 │ wallets · escrow · messagerie · litiges · notifications ·   │
 │ administration · audit · synchronisation (outbox)           │
 └──────┬──────────────────────┬──────────────────────┬────────┘
        ▼                      ▼                      ▼
  Base commune           Stockage privé         Services blockchain
  SQLite (node:sqlite)   chiffré (KYC, pièces   séparés par réseau :
  migrations SQL         jointes, preuves)      chains/bsc  · chains/tron
                                                       │             │
                                                       ▼             ▼
                                          KolisEscrowBSC.sol   KolisEscrowTRON.sol
                                          (USDT/USDC BEP20)    (USDT TRC20)
```

- **Deux frontends indépendants** : chacun a son propre projet, sa propre build et
  son propre déploiement. Ni l'un ni l'autre n'accède à la base : ils ne parlent
  qu'au backend central.
- **Un backend central unique** : toute règle métier, tout changement de statut et
  toute vérification blockchain se fait côté serveur.
- **Une base commune** : une seule base, donc la synchronisation entre les deux
  applications est immédiate. Une inscription, un KYC ou une décision est visible
  des deux côtés dès qu'il est écrit.
- **Deux surfaces d'API séparées** : `/api/*` pour les utilisateurs et
  `/admin-api/*` pour l'administration, avec des sessions, des cookies, des tables
  de comptes et des contrôles d'accès distincts. Un compte utilisateur ne peut en
  aucun cas obtenir une session d'administration.

## 2. Organisation du dépôt

```
apps/api/          Backend central (Express 5, TypeScript exécuté par tsx)
  src/db/          Connexion, migrations SQL versionnées, sauvegarde
  src/modules/     Un dossier par domaine (auth, kyc, listings, orders, …)
  src/chains/      Intégrations blockchain : bsc/ et tron/ (jamais mélangées)
  src/lib/         Crypto, validation, erreurs, journal d'audit, rate limiting
  scripts/         Création du Super Admin, migrations, sauvegarde, boîte d'envoi locale
  test/            Tests d'intégration (node:test)
apps/web/          KOLIS-BF (frontend public)
apps/admin/        KOLIS SUPERVISION ADMIN (frontend privé)
packages/shared/   Constantes et types partagés (réseaux, tokens, statuts, pays, formats)
packages/ui/       Identité visuelle commune : composants React, client HTTP, wallet
                   (EIP-1193 / TronLink), libellés — aucune décision métier
contracts/         Smart contracts, compilation (solcjs), déploiement, tests
  bsc/             KolisEscrowBSC.sol
  tron/            KolisEscrowTRON.sol
  testnet/         KolisTestStablecoin.sol (jetons de TEST sans valeur)
  mocks/           jetons hostiles ou non standard pour les tests
scripts/e2e.mjs    Test de bout en bout (navigateur réel, deux applications, chaîne locale)
config/networks/   Configurations réseau par environnement (local généré, bsc-testnet,
                   tron-nile, mainnet désactivé)
docs/              Documentation
```

`packages/shared` ne contient **aucune logique métier décisionnelle** : seulement des
listes fermées (tokens autorisés, libellés de statuts, pays) et des types. Les
décisions restent dans le backend.

## 3. Choix technologiques

| Besoin | Choix | Raison |
|---|---|---|
| Langage | TypeScript partout | types partagés, cohérence front/back |
| Backend | Express 5 | simple, éprouvé, gestion native des erreurs asynchrones |
| Base | SQLite via `node:sqlite` (intégré à Node 22) | zéro installation sur le PC, aucune dépendance native, FTS5 pour la recherche |
| Validation | Zod | validation serveur systématique des entrées |
| Frontends | React 19 + Vite + Tailwind CSS | rapide à lancer, identique à l'existant |
| EVM | viem | lecture des événements, vérification des reçus |
| TRON | API HTTP TronGrid + décodage ABI viem | pas de SDK lourd côté serveur |
| Contrats | Solidity 0.8, compilés avec `solcjs` (npm) | le compilateur natif n'est pas téléchargeable dans tous les environnements |
| Tests contrats | Hardhat Network (EDR) en mémoire + viem | chaîne EVM locale réelle, pas de simulation |

Passage à PostgreSQL : le schéma n'utilise que du SQL standard (clés étrangères,
contraintes `CHECK`, index), sans type propre à SQLite pour les montants, qui sont
des entiers stockés en texte. Ce portage n'est pas réalisé (voir `docs/DATABASE.md`).

## 4. Montants

- **Aucun flottant.** Les montants sont des entiers :
  - FCFA : francs entiers ;
  - stablecoins : *unités de base* du token (`10^decimals`), stockées en `TEXT`
    contenant un entier et manipulées en `BigInt` ;
  - prix catalogue en stablecoin : centimes de dollar (`price_usd_cents`), dérivés
    du prix en FCFA au taux indicatif `pricing.xofPerUsd`.
- Conversion centièmes → unités de base : `cents × 10^(decimals − 2)`. Les
  décimales viennent de la configuration du token (USDT et USDC BEP20 : 18 ;
  USDT TRC20 : 6). Pour BSC elles sont **vérifiées en chaîne** au démarrage (un
  écart désactive le jeton) ; pour TRON cette vérification reste à implémenter.

## 5. Statuts séparés

Une commande porte des statuts distincts (commande et transaction associée) ; le
statut métier suit la machine d'états `orders/stateMachine.ts`, les autres ne sont
modifiés que par le serveur à partir d'événements vérifiés :

| Statut | Valeurs |
|---|---|
| `status` (métier) | les 17 statuts du cahier des charges §8 |
| `payment_status` | `NONE`, `PENDING`, `DETECTED`, `CONFIRMED`, `FAILED` |
| `escrow_status` | `NONE`, `FUNDED`, `RELEASED`, `REFUNDED`, `DISPUTED`, `SPLIT` |
| `delivery_status` | `NOT_STARTED`, `PREPARING`, `SHIPPED`, `IN_TRANSIT`, `DELIVERED` |
| blockchain | porté par `blockchain_payments` et `escrow_events` (confirmations, bloc) |

## 6. Synchronisation et fiabilité

- Base unique : pas de copie à réconcilier.
- **Outbox** (`domain_events`) : chaque fait important (KYC soumis, paiement
  confirmé, litige ouvert…) est inscrit dans la même transaction SQL que la
  modification qui l'a produit. Un worker le distribue (notifications, e-mails),
  avec reprise et compteur de tentatives.
- **Idempotence** : événements blockchain uniques sur `(network, tx_hash,
  log_index)`, une transaction par commande, une référence on-chain unique, un
  seul litige ouvert par commande. L'en-tête `Idempotency-Key` n'est **pas**
  implémenté (table `idempotency_keys` réservée).
- **Indexeur blockchain** : un worker interroge périodiquement chaque réseau
  configuré et rejoue les événements du contrat escrow. Une transaction n'est donc
  jamais perdue si l'utilisateur ferme son navigateur.

## 7. Sécurité (résumé, détail dans `docs/SECURITY.md`)

- Mots de passe : scrypt (N=2^15) avec sel aléatoire.
- Sessions côté serveur (jeton aléatoire 256 bits, seule l'empreinte SHA-256 est
  stockée), cookie `HttpOnly`, `SameSite=Strict`, révocables.
- Anti-CSRF : `SameSite=Strict`, contrôle de l'origine et en-tête obligatoire
  `X-Kolis-Client` sur toute requête modifiante.
- Administration : MFA TOTP obligatoire, comptes créés uniquement par le Super Admin,
  premier Super Admin créé en ligne de commande sur le serveur.
- Documents KYC, pièces jointes et preuves : chiffrés AES-256-GCM, stockés hors de
  toute racine web, servis uniquement après contrôle de permission et journalisation.
- Journal d'audit chaîné (SHA-256) et protégé par des déclencheurs SQL qui
  interdisent `UPDATE` et `DELETE`.

## 8. Registre des décisions

| # | Décision | Justification |
|---|---|---|
| D1 | Monorepo neuf plutôt qu'une adaptation des deux anciens projets | modèles de données incompatibles, base miroir interdite, contrats non conformes (cf. `docs/AUDIT_EXISTANT.md`) |
| D2 | SQLite intégré à Node | exécution locale sans installation ; schéma portable vers PostgreSQL |
| D3 | Surfaces `/api` et `/admin-api` séparées, comptes admin dans une table distincte | règle absolue n° 4 et n° 6 |
| D4 | Contrats séparés BSC / TRON, sans code partagé importé | séparation stricte exigée (§11) |
| D5 | Arbitrage multisignature *dans* le contrat d'origine, quorum ≥ 2, délai d'appel, remboursement par défaut à l'expiration | aucun déplacement de fonds, aucun administrateur seul (§12) |
| D6 | Conditions de chaque dépôt autorisées par une signature du serveur (`orderSigner`) | empêche la substitution de l'adresse vendeur ou du montant ; la clé du serveur ne peut déplacer aucun fonds |
| D7 | Politique tarifaire de l'ancienne version reprise à l'identique | changer le modèle économique exige l'accord du propriétaire |
| D8 | Mobile Money : couche d'abstraction sans prestataire actif | aucune API ni identifiant disponible ; aucune intégration simulée |
| D9 | Messagerie chiffrée **au repos** par le serveur, pas de bout en bout | permet l'examen encadré des preuves en cas de litige ; présenté honnêtement comme tel |
| D10 | `packages/ui` partagé par les deux frontends | identité visuelle cohérente, un seul client HTTP et une seule intégration wallet ; aucune règle métier |
| D11 | Décimales des jetons BSC lues sur la chaîne au démarrage | ne pas se fier à la seule configuration ; un écart suspend le jeton au lieu de produire des montants faux |
| D12 | Test de bout en bout sur chaîne locale avec wallet injecté | parcours réel des deux applications sans dépendre d'un testnet public ni d'une extension de navigateur |

# Base de données commune

## Choix

- **SQLite** via le module intégré `node:sqlite` (Node ≥ 22.13, sans option expérimentale) : aucune dépendance
  native à compiler, base unique partagée par les deux applications **à travers le
  backend uniquement** (aucun frontend n'y accède directement).
- Mode `WAL`, `PRAGMA foreign_keys = ON`.
- Fichier : `DATABASE_PATH` (défaut `apps/api/data/kolis.db`).
- L'accès passe par une couche fine (`apps/api/src/db/database.ts`) en SQL paramétré
  (aucune concaténation de valeurs utilisateur).

Le schéma reste du SQL standard (contraintes `CHECK`, clés étrangères, index partiels,
déclencheurs) afin qu'une migration vers PostgreSQL reste possible si la charge
l'exige ; ce portage n'est **pas** réalisé.

## Migrations

- Fichiers `apps/api/src/db/migrations/NNNN_nom.sql`, appliqués dans l'ordre au
  démarrage de l'API ou par `npm run db:migrate`.
- Chaque migration appliquée est enregistrée dans `schema_migrations` avec sa somme
  SHA-256 : une migration **modifiée après application** bloque le démarrage
  (il faut créer une nouvelle migration).
- Migrations : `0001_initial.sql` (49 tables, 36 index, 18 déclencheurs) et
  `0002_legacy_records.sql` (archive de reprise de l'ancienne version, 1 table, 1 index,
  2 déclencheurs).
- Données de référence (`src/db/seed.ts`), insérées de façon idempotente : catalogue
  des permissions, catégories, paramètres par défaut (`platform_settings`).

## Règles sur les montants

- **Aucun nombre flottant pour l'argent.**
- Prix catalogue : `INTEGER` en FCFA (`price_xof`, `unit_price_xof`).
- Frais en centimes USD : `INTEGER` (`amount_usd_cents`).
- Montants blockchain : `TEXT` en **unités de base** (entiers non signés, contrôle
  `GLOB '[0-9]*'`) avec la colonne `decimals` correspondante ; calculs en `BigInt`.
- Répartition des décisions d'arbitrage : points de base entiers (`buyer_bps` 0–10 000).

## Tables (par domaine)

| Domaine | Tables |
|---|---|
| Utilisateurs et sessions | `users`, `user_profiles`, `user_sessions`, `verification_codes`, `outbox_messages` |
| KYC | `kyc_submissions`, `kyc_documents` (fichiers chiffrés, clé de stockage unique, numéro de pièce haché) |
| Marketplace | `categories`, `listings` (+ index plein texte `listings_fts`), `listing_images`, `listing_reports` |
| Blockchain | `blockchain_networks`, `token_contracts`, `escrow_contracts`, `indexer_cursors`, `blockchain_payments`, `escrow_events` |
| Wallets | `wallet_challenges`, `wallet_connections`, `wallet_addresses`, `wallet_address_history` |
| Commandes et transactions | `orders`, `transactions`, `transaction_events`, `fees`, `refunds`, `deliveries` |
| Messagerie | `conversations`, `messages`, `message_reads`, `attachments` |
| Litiges | `disputes`, `dispute_evidence`, `dispute_events`, `arbitration_decisions` |
| Notifications | `notifications` |
| Administration | `administrators`, `admin_sessions`, `permissions`, `admin_roles`, `admin_role_permissions`, `administrator_roles`, `admin_actions` |
| Audit et fiabilité | `audit_logs`, `domain_events`, `idempotency_keys`, `platform_settings` |
| Reprise | `legacy_records` (lignes de l'ancienne base, secrets masqués, résultat de la reprise) |

## Statuts séparés

Les statuts métier, paiement, séquestre et livraison sont dans des colonnes distinctes,
chacune bornée par une contrainte `CHECK` :

| Colonne | Valeurs |
|---|---|
| `orders.status` (métier) | `CREATED`, `AWAITING_PAYMENT`, `PAYMENT_DETECTED`, `PAYMENT_CONFIRMED`, `FUNDS_SECURED`, `PREPARING`, `SHIPPED`, `IN_DELIVERY`, `DELIVERED`, `AWAITING_CONFIRMATION`, `COMPLETED`, `DISPUTED`, `REFUND_IN_PROGRESS`, `REFUNDED`, `CANCELLED`, `EXPIRED`, `FAILED` |
| `orders.delivery_status` | `NOT_STARTED`, `PREPARING`, `SHIPPED`, `IN_TRANSIT`, `DELIVERED` |
| `transactions.payment_status` | `NONE`, `PENDING`, `DETECTED`, `CONFIRMED`, `FAILED` |
| `transactions.escrow_status` | `NONE`, `FUNDED`, `DISPUTED`, `RELEASED`, `REFUNDED`, `SPLIT` |
| `blockchain_payments.status` | `DETECTED`, `CONFIRMED`, `INVALID` |
| `users.kyc_status` | `NOT_STARTED`, `PENDING`, `IN_REVIEW`, `APPROVED`, `REJECTED`, `INFO_REQUESTED` |
| `disputes.status` | `OPEN`, `AWAITING_RESPONSE`, `UNDER_REVIEW`, `INFO_REQUESTED`, `DECISION_RENDERED`, `REFUND_IN_PROGRESS`, `FUNDS_RELEASED`, `CLOSED` |
| `arbitration_decisions.status` | `PROPOSED`, `APPROVED`, `REJECTED`, `EXECUTED`, `APPEALED`, `SUPERSEDED` |

Les transitions de `orders.status` sont validées par la machine à états
`apps/api/src/modules/orders/stateMachine.ts` ; toute transition est consignée dans
`transaction_events`.

Chaque transaction porte : identifiant et référence uniques, acheteur, vendeur
(via `orders`), montant, jeton (`asset` limité à `USDT_BEP20`, `USDC_BEP20`,
`USDT_TRC20`), réseau, frais, statuts, référence on-chain (`onchain_ref`, unique),
hash de dépôt et de règlement, historique d'événements.

## Contraintes d'intégrité notables

- Doublons blockchain impossibles : `UNIQUE (network_id, tx_hash, log_index)` sur
  `blockchain_payments` et `escrow_events` (rejeu d'un événement sans effet).
- Une seule transaction par commande, un seul litige ouvert par commande
  (`idx_disputes_one_open`), une seule adresse de réception active par famille de
  réseau (`idx_wallet_addresses_one_active`), un seul propriétaire
  (`idx_administrators_single_owner`).
- `token_contracts_family_guard` : un jeton ne peut être rattaché qu'à un réseau de
  la même famille (EVM/TRON) — aucun mélange BSC/TRON.
- `admin_role_permissions_owner_only` : une permission réservée au propriétaire ne
  peut pas être attribuée à un rôle d'administrateur.
- Clés étrangères en `ON DELETE RESTRICT` sur les données financières.

## Données en ajout seul

Des déclencheurs refusent toute modification ou suppression de :
`transaction_events`, `messages`, `attachments` (modification), `dispute_evidence`,
`dispute_events`, `admin_actions`, `audit_logs`, `legacy_records`.

`audit_logs` est de plus **chaîné** : chaque ligne contient `prev_hash` et `hash`
(SHA-256 de son contenu + hash précédent). `GET /admin-api/audit/verify` recalcule la
chaîne et signale la première rupture.

## Synchronisation et reprise

- `domain_events` : boîte d'envoi transactionnelle (écrite dans la même transaction
  que le changement métier), traitée par le worker `src/workers/dispatcher.ts` avec
  tentatives et délai croissant ; `idempotency_key` unique.
- `indexer_cursors` : dernier bloc lu par réseau, pour reprendre la lecture des
  événements on-chain après un arrêt.
- `idempotency_keys` : table présente mais **pas encore utilisée** par l'API
  (l'en-tête `Idempotency-Key` n'est pas implémenté ; l'idempotence repose sur les
  contraintes uniques ci-dessus).

## Sauvegarde et restauration

```bash
npm run db:backup
```

- Copie cohérente à chaud (`VACUUM INTO`) dans `BACKUP_DIR`.
- Sauvegardez aussi `STORAGE_DIR` (documents KYC et pièces jointes, déjà chiffrés) et
  conservez **à part** `DATA_ENCRYPTION_KEY` et `HMAC_KEY` : sans elles, les documents et
  messages sont illisibles.
- Restauration : arrêter l'API, remplacer le fichier de base par la sauvegarde,
  redémarrer.

## Données de démonstration

Les colonnes `is_demo` identifient les données de démonstration. Aucune donnée fictive
n'est insérée automatiquement en production.

## Ancienne version

`npm run db:import-legacy -- --source <kolis_web.db> [--apply]` reprend l'ancienne base
(code : `apps/api/src/legacy/importLegacy.ts`, tests : `apps/api/test/legacy-import.test.ts`).

- Source ouverte en lecture seule ; simulation par défaut (transaction annulée) ;
  sauvegarde automatique de la base cible avant `--apply`.
- Chaque ligne source est archivée dans `legacy_records` (unicité source/table/id :
  import idempotent ; champs secrets masqués ; table en ajout seul).
- Recréés, avec `is_demo = 1` : comptes acheteur/vendeur (sans mot de passe, KYC « Non
  commencé », compte restreint) et produits (annonces en **brouillon**, prix FCFA
  entier, prix USD recalculé, images externes non reprises).
- Archivés seulement : comptes ADMIN/OWNER (aucun administrateur n'est créé par import),
  adresses de wallet (preuve de propriété exigée), commandes sans dépôt blockchain,
  journaux, files d'envoi, toute autre table.
- Résultat sur la base fournie (`Kolis-BF-main (1).zip`) : 2 utilisateurs et
  4 annonces repris, 13 lignes archivées, empreinte de la source inchangée,
  2ᵉ exécution sans effet.

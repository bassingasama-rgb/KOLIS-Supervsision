-- KOLIS — schéma initial de la base commune.
-- Conventions :
--   * identifiants : UUID v4 en TEXT ;
--   * dates : ISO 8601 UTC en TEXT ;
--   * montants : ENTIERS uniquement (francs CFA, centièmes de stablecoin) ou
--     unités de base de token stockées en TEXT contenant un entier décimal
--     (contrôlé par CHECK). Aucun REAL, aucun flottant.
--   * is_demo = 1 : donnée de démonstration, jamais mélangée aux données réelles.

PRAGMA foreign_keys = ON;

-------------------------------------------------------------------- Utilisateurs

CREATE TABLE users (
  id                  TEXT PRIMARY KEY,
  email               TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone               TEXT NOT NULL UNIQUE,
  first_name          TEXT NOT NULL,
  last_name           TEXT NOT NULL,
  password_hash       TEXT,
  email_verified_at   TEXT,
  phone_verified_at   TEXT,
  account_status      TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (account_status IN ('ACTIVE','RESTRICTED','SUSPENDED')),
  status_reason       TEXT,
  kyc_status          TEXT NOT NULL DEFAULT 'NOT_STARTED' CHECK (kyc_status IN ('NOT_STARTED','PENDING','IN_REVIEW','APPROVED','REJECTED','INFO_REQUESTED')),
  mfa_enabled         INTEGER NOT NULL DEFAULT 0 CHECK (mfa_enabled IN (0,1)),
  mfa_secret_enc      TEXT,
  mfa_last_step       INTEGER,
  failed_login_count  INTEGER NOT NULL DEFAULT 0,
  locked_until        TEXT,
  terms_accepted_at   TEXT NOT NULL,
  is_demo             INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0,1)),
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);
CREATE INDEX idx_users_kyc ON users(kyc_status);
CREATE INDEX idx_users_created ON users(created_at);

CREATE TABLE user_profiles (
  user_id        TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name   TEXT NOT NULL,
  bio            TEXT,
  city           TEXT,
  country_code   TEXT,
  avatar_path    TEXT,
  notify_email   INTEGER NOT NULL DEFAULT 1 CHECK (notify_email IN (0,1)),
  language       TEXT NOT NULL DEFAULT 'fr',
  updated_at     TEXT NOT NULL
);

CREATE TABLE user_sessions (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash    TEXT NOT NULL UNIQUE,
  created_at    TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL,
  ip            TEXT,
  user_agent    TEXT,
  revoked_at    TEXT
);
CREATE INDEX idx_user_sessions_user ON user_sessions(user_id);

-- Codes à usage unique : vérification e-mail / téléphone, réinitialisation du mot de passe.
CREATE TABLE verification_codes (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel      TEXT NOT NULL CHECK (channel IN ('EMAIL','PHONE')),
  purpose      TEXT NOT NULL CHECK (purpose IN ('VERIFY','PASSWORD_RESET')),
  code_hash    TEXT NOT NULL,
  attempts     INTEGER NOT NULL DEFAULT 0,
  expires_at   TEXT NOT NULL,
  consumed_at  TEXT,
  created_at   TEXT NOT NULL
);
CREATE INDEX idx_verification_codes_user ON verification_codes(user_id, purpose, channel);

-- Boîte d'envoi : en développement, les e-mails et SMS sont écrits ici (aucun envoi
-- réel n'est prétendu). En production, un fournisseur configuré les transmet.
CREATE TABLE outbox_messages (
  id          TEXT PRIMARY KEY,
  channel     TEXT NOT NULL CHECK (channel IN ('EMAIL','SMS')),
  recipient   TEXT NOT NULL,
  subject     TEXT,
  body        TEXT NOT NULL,
  provider    TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','SENT','FAILED','LOCAL_ONLY')),
  error       TEXT,
  created_at  TEXT NOT NULL,
  sent_at     TEXT
);

---------------------------------------------------------------------------- KYC

CREATE TABLE kyc_submissions (
  id                     TEXT PRIMARY KEY,
  user_id                TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status                 TEXT NOT NULL CHECK (status IN ('PENDING','IN_REVIEW','APPROVED','REJECTED','INFO_REQUESTED','SUPERSEDED')),
  first_name             TEXT NOT NULL,
  last_name              TEXT NOT NULL,
  birth_date             TEXT NOT NULL,
  country_code           TEXT NOT NULL,
  country_other          TEXT,
  address                TEXT NOT NULL,
  document_type          TEXT NOT NULL CHECK (document_type IN ('NATIONAL_ID','DRIVER_LICENSE','PASSPORT')),
  document_number_enc    TEXT NOT NULL,
  document_number_hash   TEXT NOT NULL,
  document_number_last4  TEXT NOT NULL,
  document_expiry        TEXT,
  fraud_flags            TEXT NOT NULL DEFAULT '[]',
  reviewer_admin_id      TEXT REFERENCES administrators(id),
  review_started_at      TEXT,
  decided_at             TEXT,
  decision_reason        TEXT,
  info_request           TEXT,
  user_response          TEXT,
  submitted_at           TEXT NOT NULL,
  updated_at             TEXT NOT NULL,
  CHECK (country_code <> 'OTHER' OR (country_other IS NOT NULL AND length(trim(country_other)) > 0))
);
CREATE INDEX idx_kyc_submissions_user ON kyc_submissions(user_id);
CREATE INDEX idx_kyc_submissions_status ON kyc_submissions(status, submitted_at);
CREATE INDEX idx_kyc_submissions_docnum ON kyc_submissions(document_number_hash);

CREATE TABLE kyc_documents (
  id             TEXT PRIMARY KEY,
  submission_id  TEXT NOT NULL REFERENCES kyc_submissions(id) ON DELETE RESTRICT,
  kind           TEXT NOT NULL CHECK (kind IN ('FRONT','BACK','SELFIE')),
  storage_key    TEXT NOT NULL UNIQUE,
  mime_type      TEXT NOT NULL,
  size_bytes     INTEGER NOT NULL,
  sha256         TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  UNIQUE (submission_id, kind)
);
CREATE INDEX idx_kyc_documents_sha ON kyc_documents(sha256);

------------------------------------------------------------------- Marketplace

CREATE TABLE categories (
  id          TEXT PRIMARY KEY,
  slug        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  icon        TEXT,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE listings (
  id                 TEXT PRIMARY KEY,
  seller_id          TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  category_id        TEXT NOT NULL REFERENCES categories(id),
  kind               TEXT NOT NULL CHECK (kind IN ('PRODUCT','SERVICE')),
  title              TEXT NOT NULL,
  description        TEXT NOT NULL,
  price_xof          INTEGER NOT NULL CHECK (price_xof >= 0),
  price_usd_cents    INTEGER NOT NULL CHECK (price_usd_cents > 0),
  quantity           INTEGER NOT NULL CHECK (quantity >= 0),
  availability       TEXT NOT NULL DEFAULT 'IN_STOCK' CHECK (availability IN ('IN_STOCK','ON_ORDER','UNAVAILABLE')),
  city               TEXT NOT NULL,
  country_code       TEXT NOT NULL DEFAULT 'BF',
  status             TEXT NOT NULL CHECK (status IN ('DRAFT','ACTIVE','ARCHIVED','SUSPENDED')),
  moderation_reason  TEXT,
  is_demo            INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0,1)),
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);
CREATE INDEX idx_listings_status ON listings(status, created_at);
CREATE INDEX idx_listings_seller ON listings(seller_id);
CREATE INDEX idx_listings_category ON listings(category_id, status);

CREATE TABLE listing_images (
  id          TEXT PRIMARY KEY,
  listing_id  TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  path        TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_listing_images_listing ON listing_images(listing_id, sort_order);

CREATE VIRTUAL TABLE listings_fts USING fts5(title, description, city, content='listings', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2');
CREATE TRIGGER listings_fts_ai AFTER INSERT ON listings BEGIN
  INSERT INTO listings_fts(rowid, title, description, city) VALUES (new.rowid, new.title, new.description, new.city);
END;
CREATE TRIGGER listings_fts_ad AFTER DELETE ON listings BEGIN
  INSERT INTO listings_fts(listings_fts, rowid, title, description, city) VALUES ('delete', old.rowid, old.title, old.description, old.city);
END;
CREATE TRIGGER listings_fts_au AFTER UPDATE OF title, description, city ON listings BEGIN
  INSERT INTO listings_fts(listings_fts, rowid, title, description, city) VALUES ('delete', old.rowid, old.title, old.description, old.city);
  INSERT INTO listings_fts(rowid, title, description, city) VALUES (new.rowid, new.title, new.description, new.city);
END;

CREATE TABLE listing_reports (
  id              TEXT PRIMARY KEY,
  listing_id      TEXT REFERENCES listings(id) ON DELETE CASCADE,
  reported_user_id TEXT REFERENCES users(id),
  reporter_id     TEXT NOT NULL REFERENCES users(id),
  target_type     TEXT NOT NULL CHECK (target_type IN ('LISTING','USER','MESSAGE')),
  message_id      TEXT,
  reason          TEXT NOT NULL CHECK (reason IN ('FRAUD','PROHIBITED','MISLEADING','OFFENSIVE','SPAM','OTHER')),
  details         TEXT,
  status          TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ACTION_TAKEN','DISMISSED')),
  handled_by      TEXT REFERENCES administrators(id),
  handled_at      TEXT,
  resolution      TEXT,
  created_at      TEXT NOT NULL
);
CREATE INDEX idx_reports_status ON listing_reports(status, created_at);

------------------------------------------------------------ Réseaux et contrats

CREATE TABLE blockchain_networks (
  id            TEXT PRIMARY KEY,           -- ex. 'bsc-testnet', 'tron-nile', 'local-evm'
  family        TEXT NOT NULL CHECK (family IN ('BSC','TRON')),
  name          TEXT NOT NULL,
  chain_id      TEXT NOT NULL,
  is_testnet    INTEGER NOT NULL CHECK (is_testnet IN (0,1)),
  enabled       INTEGER NOT NULL CHECK (enabled IN (0,1)),
  explorer_url  TEXT,
  confirmations INTEGER NOT NULL DEFAULT 3,
  updated_at    TEXT NOT NULL
);

CREATE TABLE token_contracts (
  id             TEXT PRIMARY KEY,
  network_id     TEXT NOT NULL REFERENCES blockchain_networks(id),
  asset          TEXT NOT NULL CHECK (asset IN ('USDT_BEP20','USDC_BEP20','USDT_TRC20')),
  symbol         TEXT NOT NULL,
  address        TEXT NOT NULL,
  decimals       INTEGER NOT NULL CHECK (decimals BETWEEN 0 AND 36),
  is_test_token  INTEGER NOT NULL CHECK (is_test_token IN (0,1)),
  verified_onchain_at TEXT,
  updated_at     TEXT NOT NULL,
  UNIQUE (network_id, asset),
  UNIQUE (network_id, address),
  -- Garde-fou du périmètre : un actif BEP20 ne peut exister que sur un réseau BSC,
  -- l'USDT TRC20 que sur TRON (vérifié par le déclencheur ci-dessous).
  CHECK (asset IN ('USDT_BEP20','USDC_BEP20','USDT_TRC20'))
);
CREATE TRIGGER token_contracts_family_guard BEFORE INSERT ON token_contracts
BEGIN
  SELECT RAISE(ABORT, 'TOKEN_NETWORK_MISMATCH')
  WHERE (new.asset IN ('USDT_BEP20','USDC_BEP20') AND (SELECT family FROM blockchain_networks WHERE id = new.network_id) <> 'BSC')
     OR (new.asset = 'USDT_TRC20' AND (SELECT family FROM blockchain_networks WHERE id = new.network_id) <> 'TRON');
END;

CREATE TABLE escrow_contracts (
  id               TEXT PRIMARY KEY,
  network_id       TEXT NOT NULL REFERENCES blockchain_networks(id),
  address          TEXT NOT NULL,
  deployed_block   INTEGER NOT NULL DEFAULT 0,
  version          TEXT NOT NULL,
  active           INTEGER NOT NULL CHECK (active IN (0,1)),
  updated_at       TEXT NOT NULL,
  UNIQUE (network_id, address)
);

CREATE TABLE indexer_cursors (
  network_id   TEXT PRIMARY KEY REFERENCES blockchain_networks(id),
  last_block   INTEGER NOT NULL,
  updated_at   TEXT NOT NULL,
  last_error   TEXT
);

---------------------------------------------------------------------- Wallets

-- Défi à signer pour prouver la propriété d'une adresse (aucune clé privée n'est
-- jamais demandée ni stockée : seule une signature de message est vérifiée).
CREATE TABLE wallet_challenges (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family       TEXT NOT NULL CHECK (family IN ('BSC','TRON')),
  address      TEXT NOT NULL,
  purpose      TEXT NOT NULL CHECK (purpose IN ('CONNECT','RECEIVING_ADDRESS')),
  message      TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  used_at      TEXT,
  created_at   TEXT NOT NULL
);

CREATE TABLE wallet_connections (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family          TEXT NOT NULL CHECK (family IN ('BSC','TRON')),
  address         TEXT NOT NULL,
  wallet_type     TEXT NOT NULL,
  verified_at     TEXT NOT NULL,
  last_used_at    TEXT NOT NULL,
  revoked_at      TEXT,
  created_at      TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_wallet_connections_active ON wallet_connections(user_id, family, address) WHERE revoked_at IS NULL;

-- Adresse de réception du vendeur, par réseau. Une seule adresse ACTIVE par réseau.
CREATE TABLE wallet_addresses (
  id                   TEXT PRIMARY KEY,
  user_id              TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  family               TEXT NOT NULL CHECK (family IN ('BSC','TRON')),
  address              TEXT NOT NULL,
  label                TEXT,
  status               TEXT NOT NULL CHECK (status IN ('PENDING','ACTIVE','REVOKED')),
  ownership_verified   INTEGER NOT NULL DEFAULT 0 CHECK (ownership_verified IN (0,1)),
  ownership_signature  TEXT,
  activates_at         TEXT,
  created_at           TEXT NOT NULL,
  revoked_at           TEXT
);
CREATE UNIQUE INDEX idx_wallet_addresses_one_active ON wallet_addresses(user_id, family) WHERE status = 'ACTIVE';
CREATE INDEX idx_wallet_addresses_address ON wallet_addresses(family, address);

CREATE TABLE wallet_address_history (
  id                TEXT PRIMARY KEY,
  wallet_address_id TEXT NOT NULL REFERENCES wallet_addresses(id),
  user_id           TEXT NOT NULL REFERENCES users(id),
  action            TEXT NOT NULL CHECK (action IN ('ADDED','CONFIRMED','ACTIVATED','REVOKED','REPLACED')),
  details           TEXT,
  ip                TEXT,
  created_at        TEXT NOT NULL
);

---------------------------------------------------------- Commandes et paiements

CREATE TABLE orders (
  id                  TEXT PRIMARY KEY,
  reference           TEXT NOT NULL UNIQUE,
  buyer_id            TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  seller_id           TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  listing_id          TEXT NOT NULL REFERENCES listings(id) ON DELETE RESTRICT,
  listing_snapshot    TEXT NOT NULL,       -- copie JSON des informations commerciales au moment de la commande
  quantity            INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_xof      INTEGER NOT NULL CHECK (unit_price_xof >= 0),
  unit_price_usd_cents INTEGER NOT NULL CHECK (unit_price_usd_cents > 0),
  subtotal_usd_cents  INTEGER NOT NULL CHECK (subtotal_usd_cents > 0),
  fee_usd_cents       INTEGER NOT NULL CHECK (fee_usd_cents >= 0),
  total_usd_cents     INTEGER NOT NULL CHECK (total_usd_cents = subtotal_usd_cents + fee_usd_cents),
  status              TEXT NOT NULL CHECK (status IN ('CREATED','AWAITING_PAYMENT','PAYMENT_DETECTED','PAYMENT_CONFIRMED','FUNDS_SECURED','PREPARING','SHIPPED','IN_DELIVERY','DELIVERED','AWAITING_CONFIRMATION','COMPLETED','DISPUTED','REFUND_IN_PROGRESS','REFUNDED','CANCELLED','EXPIRED','FAILED')),
  delivery_status     TEXT NOT NULL DEFAULT 'NOT_STARTED' CHECK (delivery_status IN ('NOT_STARTED','PREPARING','SHIPPED','IN_TRANSIT','DELIVERED')),
  shipping_address    TEXT,
  buyer_note          TEXT,
  cancel_reason       TEXT,
  is_demo             INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0,1)),
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  completed_at        TEXT,
  CHECK (buyer_id <> seller_id)
);
CREATE INDEX idx_orders_buyer ON orders(buyer_id, created_at);
CREATE INDEX idx_orders_seller ON orders(seller_id, created_at);
CREATE INDEX idx_orders_status ON orders(status);

-- Volet financier de la commande (1 transaction par commande).
CREATE TABLE transactions (
  id                       TEXT PRIMARY KEY,
  order_id                 TEXT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
  reference                TEXT NOT NULL UNIQUE,
  payment_method           TEXT NOT NULL CHECK (payment_method IN ('CRYPTO_ESCROW','MOBILE_MONEY')),
  currency                 TEXT NOT NULL DEFAULT 'USD_STABLECOIN',
  asset                    TEXT CHECK (asset IS NULL OR asset IN ('USDT_BEP20','USDC_BEP20','USDT_TRC20')),
  network_id               TEXT REFERENCES blockchain_networks(id),
  token_contract_id        TEXT REFERENCES token_contracts(id),
  escrow_contract_id       TEXT REFERENCES escrow_contracts(id),
  onchain_ref              TEXT UNIQUE,         -- bytes32 hex : identifiant de l'escrow dans le contrat
  decimals                 INTEGER,
  amount_base_units        TEXT CHECK (amount_base_units IS NULL OR amount_base_units GLOB '[0-9]*'),
  fee_base_units           TEXT CHECK (fee_base_units IS NULL OR fee_base_units GLOB '[0-9]*'),
  total_base_units         TEXT CHECK (total_base_units IS NULL OR total_base_units GLOB '[0-9]*'),
  seller_amount_base_units TEXT CHECK (seller_amount_base_units IS NULL OR seller_amount_base_units GLOB '[0-9]*'),
  buyer_address            TEXT,
  seller_address           TEXT,
  seller_wallet_address_id TEXT REFERENCES wallet_addresses(id),
  authorization_signature  TEXT,
  authorization_expires_at TEXT,
  release_after            TEXT,
  payment_status           TEXT NOT NULL DEFAULT 'NONE' CHECK (payment_status IN ('NONE','PENDING','DETECTED','CONFIRMED','FAILED')),
  escrow_status            TEXT NOT NULL DEFAULT 'NONE' CHECK (escrow_status IN ('NONE','FUNDED','DISPUTED','RELEASED','REFUNDED','SPLIT')),
  funding_tx_hash          TEXT,
  settlement_tx_hash       TEXT,
  is_demo                  INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0,1)),
  created_at               TEXT NOT NULL,
  updated_at               TEXT NOT NULL
);
CREATE INDEX idx_transactions_network ON transactions(network_id, escrow_status);

CREATE TABLE transaction_events (
  id           TEXT PRIMARY KEY,
  order_id     TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  type         TEXT NOT NULL,
  from_status  TEXT,
  to_status    TEXT,
  actor_type   TEXT NOT NULL CHECK (actor_type IN ('BUYER','SELLER','ADMIN','SYSTEM','CHAIN')),
  actor_id     TEXT,
  message      TEXT NOT NULL,
  data         TEXT NOT NULL DEFAULT '{}',
  created_at   TEXT NOT NULL
);
CREATE INDEX idx_transaction_events_order ON transaction_events(order_id, created_at);
CREATE TRIGGER transaction_events_no_update BEFORE UPDATE ON transaction_events BEGIN SELECT RAISE(ABORT, 'IMMUTABLE_TRANSACTION_EVENT'); END;
CREATE TRIGGER transaction_events_no_delete BEFORE DELETE ON transaction_events BEGIN SELECT RAISE(ABORT, 'IMMUTABLE_TRANSACTION_EVENT'); END;

CREATE TABLE blockchain_payments (
  id               TEXT PRIMARY KEY,
  transaction_id   TEXT NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
  network_id       TEXT NOT NULL REFERENCES blockchain_networks(id),
  tx_hash          TEXT NOT NULL,
  log_index        INTEGER NOT NULL,
  block_number     INTEGER,
  from_address     TEXT NOT NULL,
  token_address    TEXT NOT NULL,
  amount_base_units TEXT NOT NULL CHECK (amount_base_units GLOB '[0-9]*'),
  status           TEXT NOT NULL CHECK (status IN ('DETECTED','CONFIRMED','INVALID')),
  confirmations    INTEGER NOT NULL DEFAULT 0,
  invalid_reason   TEXT,
  detected_at      TEXT NOT NULL,
  confirmed_at     TEXT,
  UNIQUE (network_id, tx_hash, log_index)
);
CREATE INDEX idx_blockchain_payments_tx ON blockchain_payments(transaction_id);

CREATE TABLE escrow_events (
  id                 TEXT PRIMARY KEY,
  escrow_contract_id TEXT NOT NULL REFERENCES escrow_contracts(id),
  network_id         TEXT NOT NULL REFERENCES blockchain_networks(id),
  tx_hash            TEXT NOT NULL,
  log_index          INTEGER NOT NULL,
  block_number       INTEGER NOT NULL,
  event_name         TEXT NOT NULL,
  onchain_ref        TEXT,
  data               TEXT NOT NULL,
  processed_at       TEXT,
  process_error      TEXT,
  created_at         TEXT NOT NULL,
  UNIQUE (network_id, tx_hash, log_index)
);
CREATE INDEX idx_escrow_events_ref ON escrow_events(onchain_ref);

CREATE TABLE fees (
  id                TEXT PRIMARY KEY,
  order_id          TEXT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
  amount_usd_cents  INTEGER NOT NULL CHECK (amount_usd_cents >= 0),
  amount_base_units TEXT CHECK (amount_base_units IS NULL OR amount_base_units GLOB '[0-9]*'),
  asset             TEXT,
  status            TEXT NOT NULL CHECK (status IN ('PENDING','HELD','COLLECTED','REFUNDED')),
  updated_at        TEXT NOT NULL
);

CREATE TABLE refunds (
  id                TEXT PRIMARY KEY,
  order_id          TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  amount_base_units TEXT NOT NULL CHECK (amount_base_units GLOB '[0-9]*'),
  asset             TEXT NOT NULL,
  reason            TEXT NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('PENDING','COMPLETED')),
  tx_hash           TEXT,
  created_at        TEXT NOT NULL,
  completed_at      TEXT
);

----------------------------------------------------------------------- Livraison

CREATE TABLE deliveries (
  id               TEXT PRIMARY KEY,
  order_id         TEXT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
  carrier          TEXT,
  tracking_number  TEXT,
  shipped_at       TEXT,
  in_transit_at    TEXT,
  delivered_at     TEXT,
  delivery_note    TEXT,
  proof_attachment_id TEXT REFERENCES attachments(id),
  updated_at       TEXT NOT NULL
);

---------------------------------------------------------------------- Messagerie

CREATE TABLE conversations (
  id          TEXT PRIMARY KEY,
  order_id    TEXT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
  created_at  TEXT NOT NULL
);

-- Corps chiffré AU REPOS par le serveur (AES-256-GCM). Ce n'est PAS du chiffrement de
-- bout en bout : le serveur peut déchiffrer, ce qui permet l'examen encadré et journalisé
-- des échanges en cas de litige.
CREATE TABLE messages (
  id               TEXT PRIMARY KEY,
  conversation_id  TEXT NOT NULL REFERENCES conversations(id) ON DELETE RESTRICT,
  sender_type      TEXT NOT NULL CHECK (sender_type IN ('USER','SYSTEM','ADMIN')),
  sender_id        TEXT,
  body_enc         TEXT NOT NULL,
  body_sha256      TEXT NOT NULL,
  created_at       TEXT NOT NULL
);
CREATE INDEX idx_messages_conversation ON messages(conversation_id, created_at);
CREATE TRIGGER messages_no_update BEFORE UPDATE ON messages BEGIN SELECT RAISE(ABORT, 'IMMUTABLE_MESSAGE'); END;
CREATE TRIGGER messages_no_delete BEFORE DELETE ON messages BEGIN SELECT RAISE(ABORT, 'IMMUTABLE_MESSAGE'); END;

CREATE TABLE message_reads (
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  user_id         TEXT NOT NULL REFERENCES users(id),
  last_read_at    TEXT NOT NULL,
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE attachments (
  id             TEXT PRIMARY KEY,
  owner_type     TEXT NOT NULL CHECK (owner_type IN ('MESSAGE','EVIDENCE','DELIVERY')),
  owner_id       TEXT NOT NULL,
  uploader_type  TEXT NOT NULL CHECK (uploader_type IN ('USER','ADMIN')),
  uploader_id    TEXT NOT NULL,
  original_name  TEXT NOT NULL,
  storage_key    TEXT NOT NULL UNIQUE,
  mime_type      TEXT NOT NULL,
  size_bytes     INTEGER NOT NULL,
  sha256         TEXT NOT NULL,
  created_at     TEXT NOT NULL
);
CREATE INDEX idx_attachments_owner ON attachments(owner_type, owner_id);
CREATE TRIGGER attachments_no_update BEFORE UPDATE ON attachments BEGIN SELECT RAISE(ABORT, 'IMMUTABLE_ATTACHMENT'); END;

----------------------------------------------------------------------- Litiges

CREATE TABLE disputes (
  id                   TEXT PRIMARY KEY,
  order_id             TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  opened_by_user_id    TEXT NOT NULL REFERENCES users(id),
  opened_by_role       TEXT NOT NULL CHECK (opened_by_role IN ('BUYER','SELLER')),
  reason               TEXT NOT NULL CHECK (reason IN ('NOT_RECEIVED','NOT_AS_DESCRIBED','DAMAGED','NOT_SHIPPED','BUYER_UNRESPONSIVE','OTHER')),
  description          TEXT NOT NULL,
  delivery_reference   TEXT,
  status               TEXT NOT NULL CHECK (status IN ('OPEN','AWAITING_RESPONSE','UNDER_REVIEW','INFO_REQUESTED','DECISION_RENDERED','REFUND_IN_PROGRESS','FUNDS_RELEASED','CLOSED')),
  response_deadline    TEXT NOT NULL,
  assigned_admin_id    TEXT REFERENCES administrators(id),
  info_request         TEXT,
  onchain_opened       INTEGER NOT NULL DEFAULT 0 CHECK (onchain_opened IN (0,1)),
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL,
  closed_at            TEXT
);
-- Un seul litige ouvert par commande.
CREATE UNIQUE INDEX idx_disputes_one_open ON disputes(order_id) WHERE status <> 'CLOSED';
CREATE INDEX idx_disputes_status ON disputes(status, created_at);

-- Preuves : horodatées, empreinte SHA-256, non modifiables et non supprimables.
CREATE TABLE dispute_evidence (
  id              TEXT PRIMARY KEY,
  dispute_id      TEXT NOT NULL REFERENCES disputes(id) ON DELETE RESTRICT,
  author_type     TEXT NOT NULL CHECK (author_type IN ('BUYER','SELLER','ADMIN')),
  author_id       TEXT NOT NULL,
  text            TEXT,
  attachment_id   TEXT REFERENCES attachments(id),
  content_sha256  TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  CHECK (text IS NOT NULL OR attachment_id IS NOT NULL)
);
CREATE INDEX idx_dispute_evidence_dispute ON dispute_evidence(dispute_id, created_at);
CREATE TRIGGER dispute_evidence_no_update BEFORE UPDATE ON dispute_evidence BEGIN SELECT RAISE(ABORT, 'IMMUTABLE_EVIDENCE'); END;
CREATE TRIGGER dispute_evidence_no_delete BEFORE DELETE ON dispute_evidence BEGIN SELECT RAISE(ABORT, 'IMMUTABLE_EVIDENCE'); END;

CREATE TABLE dispute_events (
  id          TEXT PRIMARY KEY,
  dispute_id  TEXT NOT NULL REFERENCES disputes(id) ON DELETE RESTRICT,
  type        TEXT NOT NULL,
  actor_type  TEXT NOT NULL CHECK (actor_type IN ('BUYER','SELLER','ADMIN','SYSTEM','CHAIN')),
  actor_id    TEXT,
  message     TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE TRIGGER dispute_events_no_update BEFORE UPDATE ON dispute_events BEGIN SELECT RAISE(ABORT, 'IMMUTABLE_DISPUTE_EVENT'); END;
CREATE TRIGGER dispute_events_no_delete BEFORE DELETE ON dispute_events BEGIN SELECT RAISE(ABORT, 'IMMUTABLE_DISPUTE_EVENT'); END;

-- Décision d'arbitrage : proposée par un administrateur habilité, validée par un
-- SECOND administrateur différent (quorum hors chaîne), puis exécutée par le contrat
-- après les signatures en chaîne des arbitres (quorum en chaîne).
CREATE TABLE arbitration_decisions (
  id                    TEXT PRIMARY KEY,
  dispute_id            TEXT NOT NULL REFERENCES disputes(id) ON DELETE RESTRICT,
  round                 INTEGER NOT NULL DEFAULT 1,
  buyer_bps             INTEGER NOT NULL CHECK (buyer_bps BETWEEN 0 AND 10000),
  justification         TEXT NOT NULL,
  ruling_hash           TEXT NOT NULL,
  status                TEXT NOT NULL CHECK (status IN ('PROPOSED','APPROVED','REJECTED','EXECUTED','APPEALED','SUPERSEDED')),
  proposed_by_admin_id  TEXT NOT NULL REFERENCES administrators(id),
  approved_by_admin_id  TEXT REFERENCES administrators(id),
  rejected_reason       TEXT,
  created_at            TEXT NOT NULL,
  approved_at           TEXT,
  executed_at           TEXT,
  execution_tx_hash     TEXT,
  CHECK (approved_by_admin_id IS NULL OR approved_by_admin_id <> proposed_by_admin_id)
);
CREATE INDEX idx_arbitration_dispute ON arbitration_decisions(dispute_id);

------------------------------------------------------------------ Notifications

CREATE TABLE notifications (
  id              TEXT PRIMARY KEY,
  recipient_type  TEXT NOT NULL CHECK (recipient_type IN ('USER','ADMIN')),
  recipient_id    TEXT NOT NULL,
  type            TEXT NOT NULL,
  title           TEXT NOT NULL,
  body            TEXT NOT NULL,
  link            TEXT,
  read_at         TEXT,
  created_at      TEXT NOT NULL
);
CREATE INDEX idx_notifications_recipient ON notifications(recipient_type, recipient_id, created_at);

------------------------------------------------------------- Administration

CREATE TABLE administrators (
  id                   TEXT PRIMARY KEY,
  email                TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name            TEXT NOT NULL,
  password_hash        TEXT NOT NULL,
  is_owner             INTEGER NOT NULL DEFAULT 0 CHECK (is_owner IN (0,1)),
  status               TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','DISABLED')),
  mfa_enabled          INTEGER NOT NULL DEFAULT 0 CHECK (mfa_enabled IN (0,1)),
  mfa_secret_enc       TEXT,
  mfa_last_step        INTEGER,
  recovery_codes       TEXT NOT NULL DEFAULT '[]',
  arbitrator_address_bsc  TEXT,
  arbitrator_address_tron TEXT,
  failed_login_count   INTEGER NOT NULL DEFAULT 0,
  locked_until         TEXT,
  must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0,1)),
  created_by           TEXT REFERENCES administrators(id),
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);
-- Un seul propriétaire.
CREATE UNIQUE INDEX idx_administrators_single_owner ON administrators(is_owner) WHERE is_owner = 1;

CREATE TABLE admin_sessions (
  id            TEXT PRIMARY KEY,
  admin_id      TEXT NOT NULL REFERENCES administrators(id) ON DELETE CASCADE,
  token_hash    TEXT NOT NULL UNIQUE,
  mfa_passed    INTEGER NOT NULL DEFAULT 0 CHECK (mfa_passed IN (0,1)),
  elevated_until TEXT,
  created_at    TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  idle_expires_at TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL,
  ip            TEXT,
  user_agent    TEXT,
  revoked_at    TEXT
);
CREATE INDEX idx_admin_sessions_admin ON admin_sessions(admin_id);

CREATE TABLE permissions (
  key         TEXT PRIMARY KEY,
  label       TEXT NOT NULL,
  grp         TEXT NOT NULL,
  owner_only  INTEGER NOT NULL CHECK (owner_only IN (0,1))
);

CREATE TABLE admin_roles (
  id           TEXT PRIMARY KEY,
  key          TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  description  TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE TABLE admin_role_permissions (
  role_id         TEXT NOT NULL REFERENCES admin_roles(id) ON DELETE CASCADE,
  permission_key  TEXT NOT NULL REFERENCES permissions(key),
  PRIMARY KEY (role_id, permission_key)
);
-- Une permission réservée au propriétaire ne peut jamais être attribuée à un rôle.
CREATE TRIGGER admin_role_permissions_owner_only BEFORE INSERT ON admin_role_permissions
BEGIN
  SELECT RAISE(ABORT, 'OWNER_ONLY_PERMISSION') WHERE (SELECT owner_only FROM permissions WHERE key = new.permission_key) = 1;
END;

CREATE TABLE administrator_roles (
  admin_id  TEXT NOT NULL REFERENCES administrators(id) ON DELETE CASCADE,
  role_id   TEXT NOT NULL REFERENCES admin_roles(id) ON DELETE CASCADE,
  PRIMARY KEY (admin_id, role_id)
);

-- Journal d'accès administratif : connexions, échecs, consultations sensibles.
CREATE TABLE admin_actions (
  id          TEXT PRIMARY KEY,
  admin_id    TEXT REFERENCES administrators(id),
  email       TEXT,
  action      TEXT NOT NULL,
  resource    TEXT,
  ip          TEXT,
  user_agent  TEXT,
  success     INTEGER NOT NULL CHECK (success IN (0,1)),
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_admin_actions_admin ON admin_actions(admin_id, created_at);
CREATE TRIGGER admin_actions_no_update BEFORE UPDATE ON admin_actions BEGIN SELECT RAISE(ABORT, 'IMMUTABLE_ADMIN_ACTION'); END;
CREATE TRIGGER admin_actions_no_delete BEFORE DELETE ON admin_actions BEGIN SELECT RAISE(ABORT, 'IMMUTABLE_ADMIN_ACTION'); END;

-- Journal d'audit chaîné : hash = SHA-256(prev_hash || contenu canonique).
-- Ni modification ni suppression (déclencheurs) ; l'intégrité de la chaîne est
-- vérifiable à tout moment (GET /admin-api/audit/verify).
CREATE TABLE audit_logs (
  seq            INTEGER PRIMARY KEY AUTOINCREMENT,
  id             TEXT NOT NULL UNIQUE,
  actor_type     TEXT NOT NULL CHECK (actor_type IN ('USER','ADMIN','SYSTEM','CHAIN')),
  actor_id       TEXT,
  actor_label    TEXT,
  action         TEXT NOT NULL,
  resource_type  TEXT NOT NULL,
  resource_id    TEXT,
  old_value      TEXT,
  new_value      TEXT,
  justification  TEXT,
  result         TEXT NOT NULL CHECK (result IN ('SUCCESS','FAILURE','DENIED')),
  ip             TEXT,
  created_at     TEXT NOT NULL,
  prev_hash      TEXT NOT NULL,
  hash           TEXT NOT NULL UNIQUE
);
CREATE INDEX idx_audit_resource ON audit_logs(resource_type, resource_id);
CREATE INDEX idx_audit_actor ON audit_logs(actor_type, actor_id);
CREATE TRIGGER audit_logs_no_update BEFORE UPDATE ON audit_logs BEGIN SELECT RAISE(ABORT, 'IMMUTABLE_AUDIT_LOG'); END;
CREATE TRIGGER audit_logs_no_delete BEFORE DELETE ON audit_logs BEGIN SELECT RAISE(ABORT, 'IMMUTABLE_AUDIT_LOG'); END;

---------------------------------------------------------- Synchronisation / outbox

CREATE TABLE domain_events (
  id               TEXT PRIMARY KEY,
  type             TEXT NOT NULL,
  aggregate_type   TEXT NOT NULL,
  aggregate_id     TEXT NOT NULL,
  payload          TEXT NOT NULL,
  idempotency_key  TEXT UNIQUE,
  attempts         INTEGER NOT NULL DEFAULT 0,
  next_attempt_at  TEXT NOT NULL,
  processed_at     TEXT,
  last_error       TEXT,
  created_at       TEXT NOT NULL
);
CREATE INDEX idx_domain_events_pending ON domain_events(processed_at, next_attempt_at);

CREATE TABLE idempotency_keys (
  scope        TEXT NOT NULL,
  key          TEXT NOT NULL,
  response     TEXT NOT NULL,
  status_code  INTEGER NOT NULL,
  created_at   TEXT NOT NULL,
  PRIMARY KEY (scope, key)
);

CREATE TABLE platform_settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_by  TEXT REFERENCES administrators(id),
  updated_at  TEXT NOT NULL
);

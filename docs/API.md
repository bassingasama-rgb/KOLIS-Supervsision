# API — backend central KOLIS

Un seul serveur Express (`apps/api`) sert les deux applications, sur deux préfixes
strictement séparés :

| Préfixe | Client | Session |
|---|---|---|
| `/api` | KOLIS-BF (`apps/web`) | cookie utilisateur |
| `/admin-api` | KOLIS SUPERVISION ADMIN (`apps/admin`) | cookie administrateur (distinct) |
| `/media` | images publiques des annonces (lecture seule) | aucune |
| `/` | état du service et points d'entrée (aucune donnée) | aucune |
| `/health` | supervision technique | aucune |

Une session utilisateur ne donne aucun accès à `/admin-api`, et inversement.

## Conventions communes

- **Corps** : JSON (`/api` jusqu'à 12 Mo pour les fichiers encodés en base64, `/admin-api` 2 Mo).
- **Protection CSRF** : toute requête modifiante doit porter l'en-tête `X-Kolis-Client`
  et une `Origin` autorisée (`WEB_ORIGIN` pour `/api`, `ADMIN_ORIGIN` pour `/admin-api`).
- **Validation** : chaque entrée est validée par un schéma zod côté serveur ; le frontend
  n'est jamais considéré comme fiable (montants, statuts, adresses, rôles).
- **Erreurs** : `{ "error": { "code": "…", "message": "… (français)", "details"?: … } }`
  avec un code HTTP cohérent (400 validation, 401 non connecté, 403 interdit,
  404 introuvable, 409 conflit d'état, 429 trop de tentatives).
- **Montants** : chaînes en unités de base (entiers) côté blockchain, entiers en FCFA côté
  prix ; jamais de nombres flottants.
- **Pagination** : `?page=&pageSize=` ; réponse `{ items, total, page, pageSize }`.

Codes d'erreur fonctionnels notables : `CONTACT_NOT_VERIFIED`, `KYC_REQUIRED`,
`STEP_UP_REQUIRED`, `STEP_UP_FAILED`, `MFA_REQUIRED`, `ASSET_UNAVAILABLE`,
`INVALID_TRANSITION`, `LISTING_SUSPENDED`, `PRICE_TOO_LOW`, `RATE_LIMITED`.

---

## `/api` — KOLIS-BF

### Authentification — `/api/auth`

| Méthode | Chemin | Rôle |
|---|---|---|
| POST | `/register` | inscription (e-mail et/ou téléphone) ; envoie un code de vérification |
| POST | `/verify` | valide le code e-mail/SMS |
| POST | `/verify/resend` | renvoie un code (3 / 15 min) |
| POST | `/login` | connexion (+ code TOTP si la double authentification est activée) |
| POST | `/logout` | déconnexion |
| GET | `/me` | utilisateur courant |
| POST | `/password/forgot` | demande de réinitialisation (réponse identique que le compte existe ou non) |
| POST | `/password/reset` | réinitialisation avec le jeton reçu |
| POST | `/password/change` | changement de mot de passe (révoque les autres sessions) |
| GET | `/sessions` | sessions actives |
| DELETE | `/sessions/:id` | révoque une session |
| POST | `/sessions/revoke-others` | révoque toutes les autres sessions |
| POST | `/mfa/setup` · `/mfa/enable` · `/mfa/disable` | double authentification TOTP facultative |

### Marketplace publique — `/api`

| Méthode | Chemin | Rôle |
|---|---|---|
| GET | `/categories` | catégories |
| GET | `/listings` | recherche et filtres (texte, catégorie, ville, prix, tri) |
| GET | `/listings/:id` | détail d'une annonce publiée |
| GET | `/sellers/:id` | profil public d'un vendeur et ses annonces |

### Annonces du vendeur — `/api/my/listings` (connexion + KYC approuvé pour publier)

| Méthode | Chemin | Rôle |
|---|---|---|
| GET | `/` · `/:id` | mes annonces |
| POST | `/` | création (brouillon) |
| PATCH | `/:id` | modification |
| POST | `/:id/status` | `ACTIVE` (publier, KYC + prix minimum), `DRAFT`, `ARCHIVED` ; refusé si l'annonce est suspendue par la modération |
| POST | `/:id/images` | ajout d'image (type et taille vérifiés) |
| DELETE | `/:id/images/:imageId` | retrait d'image |

`POST /api/reports` : signalement d'une annonce, d'un utilisateur ou d'un message
(`targetType` = `LISTING` | `USER` | `MESSAGE`, motifs de `REPORT_REASONS`) ; un message
ne peut être signalé que par une partie de la commande, et pas par son auteur.

### KYC — `/api/kyc`

| Méthode | Chemin | Rôle |
|---|---|---|
| GET | `/` | statut KYC et dernière soumission |
| POST | `/submissions` | soumission : pays (UEMOA ou « Autre » + nom du pays), type de pièce (`NATIONAL_ID`, `DRIVER_LICENSE`, `PASSPORT` uniquement), recto (+ verso si requis) et selfie chiffrés au repos |

### Compte — `/api/account`

`GET /` profil · `PATCH /` modification · `GET /cities` villes proposées.

### Wallets — `/api/wallets` (aucune clé privée n'est jamais demandée)

| Méthode | Chemin | Rôle |
|---|---|---|
| POST | `/challenge` | message à signer pour prouver la possession d'une adresse |
| POST | `/connect` | enregistre une connexion de wallet après vérification de la signature |
| DELETE | `/connections/:id` | déconnecte |
| POST | `/receiving` | nouvelle adresse de réception vendeur (KYC approuvé, signature, délai de carence) |
| POST | `/receiving/:id/cancel` | annule un changement en attente |
| GET | `/` | connexions, adresses de réception et historique |

### Commandes et paiement — `/api/orders`

| Méthode | Chemin | Rôle |
|---|---|---|
| POST | `/` | création de commande (KYC approuvé) ; prix et frais recalculés côté serveur |
| GET | `/payment-assets/available` | actifs de paiement disponibles (désactivés si contrat absent ou décimales incohérentes) |
| POST | `/:id/payment` | choix réseau/jeton ; renvoie les paramètres exacts à signer (contrat, jeton, montant, action) |
| GET | `/:id/payment` | état du paiement |
| POST | `/:id/tx` | déclare un hash de transaction ; le backend le **vérifie sur la chaîne** avant tout changement d'état |
| POST | `/:id/cancel` | annulation (avant dépôt) |
| POST | `/:id/delivery` | étapes de livraison (vendeur : préparation, expédition ; acheteur : réception) |
| GET | `/:id` · `/` | détail (avec historique d'événements) et liste |

La libération (confirmation de réception) et le remboursement s'exécutent **dans le
contrat**, signés par le wallet de l'utilisateur ; le backend ne fait que constater
les événements on-chain.

### Messagerie — `/api/orders/:id/messages`

`GET /` · `POST /` (texte + pièces jointes, chiffrés au repos) ·
`GET /attachments/:attachmentId`. Réservé à l'acheteur et au vendeur de la commande.
`GET /` et `POST /` renvoient aussi `counterpartReadAt` (dernière lecture par l'autre
partie), utilisé pour l'indication « Lu ».

### Litiges

| Méthode | Chemin | Rôle |
|---|---|---|
| POST | `/api/orders/:id/dispute` | ouverture (motif + description) ; renvoie l'appel de contrat `openDispute` à signer |
| GET | `/api/disputes` · `/api/disputes/:id` | mes litiges, détail, décisions |
| POST | `/api/disputes/:id/evidence` | dépôt de preuve (empreinte SHA-256, non modifiable) |
| GET | `/api/disputes/:id/evidence/:evidenceId/file` | lecture d'une preuve (parties uniquement) |

### Notifications — `/api/notifications`

`GET /` · `POST /:id/read` · `POST /read-all`.

---

## `/admin-api` — KOLIS SUPERVISION ADMIN

Toutes les routes (hors connexion) exigent une session administrateur valide **avec
double authentification vérifiée**. La colonne « Permission » indique le contrôle
appliqué côté serveur ; le propriétaire (OWNER) les possède toutes. « Step-up »
signifie qu'un code TOTP frais est exigé (ou un « mode élevé » de 5 min ouvert par
`POST /auth/step-up`) ; à défaut, la réponse est `400 STEP_UP_REQUIRED`.

### Authentification — `/admin-api/auth`

| Méthode | Chemin | Rôle |
|---|---|---|
| POST | `/login` | e-mail + mot de passe ; verrouillage 30 min après échecs répétés |
| POST | `/mfa/setup` · `/mfa/enable` | enrôlement TOTP obligatoire à la première connexion |
| POST | `/mfa/verify` | code TOTP (anti-rejeu) |
| POST | `/step-up` | ouvre le mode élevé (5 min, lié à la session) |
| POST | `/logout` | déconnexion |
| GET | `/me` | administrateur, rôle, permissions effectives |
| POST | `/password/change` | changement (obligatoire après mot de passe temporaire) |
| GET | `/sessions` · POST `/sessions/revoke-others` | sessions |
| GET | `/access-log` | mon journal d'accès |

Il n'existe **aucune** route d'inscription administrateur. Le premier propriétaire est
créé par `npm run admin:create-owner` (ligne de commande sur le serveur).

### Équipe et rôles — `/admin-api/team` (propriétaire uniquement)

| Méthode | Chemin | Rôle | Step-up |
|---|---|---|---|
| GET | `/admins` | liste | — |
| POST | `/admins` | création (mot de passe temporaire affiché une fois, adresses d'arbitre facultatives) | oui |
| PATCH | `/admins/:id` | rôle, désactivation, réactivation, adresses d'arbitre | oui |
| POST | `/admins/:id/revoke-sessions` | révocation des sessions | oui |
| POST | `/admins/:id/reset-access` | nouveau mot de passe temporaire + réinitialisation TOTP | oui |
| GET | `/admins/:id/effective-permissions` | permissions effectives | — |
| GET | `/permissions` · `/roles` | catalogue | — |
| POST | `/roles` · PATCH `/roles/:id` | rôles configurables (les permissions réservées au propriétaire sont refusées) | oui |

### Supervision

| Méthode | Chemin | Permission |
|---|---|---|
| GET | `/dashboard` | `dashboard.view` |
| GET | `/stats` | `stats.view` |
| GET | `/audit` · `/audit/verify` · `/access-log` | `audit.view` |
| GET | `/users` · `/users/:id` | `users.view` ou `support.view` |
| POST | `/users/:id/status` | `users.manage` (motif obligatoire) |
| GET | `/transactions` · `/transactions/:orderId` | `transactions.view` ou `support.view` |
| GET | `/transactions/escrows/summary` | `transactions.view` |
| GET | `/moderation/listings` · `/moderation/listings/:id` | `marketplace.moderate` |
| POST | `/moderation/listings/:id/suspend` · `/restore` | `marketplace.moderate` |
| GET | `/moderation/reports` · POST `/moderation/reports/:id/resolve` | `reports.manage` |
| POST | `/moderation/reports/:id/message` | `reports.manage` ; motif de 10 à 500 caractères ; renvoie **uniquement** le message signalé, déchiffré ; journalisé `REPORTED_MESSAGE_CONSULTED` |
| GET/POST | `/notifications` · `/:id/read` · `/read-all` | session admin |

### KYC — `/admin-api/kyc`

| Méthode | Chemin | Permission |
|---|---|---|
| GET | `/` · `/:id` | `kyc.view` |
| GET | `/:id/documents/:kind` | `kyc.documents` (chaque consultation est journalisée) |
| POST | `/:id/start-review` | `kyc.decide` |
| POST | `/:id/decision` | `kyc.decide` (approuver, rejeter, demander des informations ; motif obligatoire si refus) |

### Litiges — `/admin-api/disputes`

| Méthode | Chemin | Permission | Step-up |
|---|---|---|---|
| GET | `/` · `/:id` | `disputes.view` | — |
| POST | `/:id/consult` | `disputes.evidence` (justification ≥ 10 caractères, journalisée) | — |
| GET | `/:id/evidence/:evidenceId/file` · `/:id/messages/:messageId/file` | `disputes.evidence` (chaque ouverture de fichier est journalisée) | — |
| POST | `/:id/assign` · `/:id/request-info` · `/:id/notes` | `disputes.manage` | — |
| POST | `/:id/decisions` | `disputes.decide` — proposition motivée (répartition en points de base) | oui |
| POST | `/:id/decisions/:decisionId/approve` | `disputes.decide` — **un autre** administrateur que l'auteur | oui |
| POST | `/:id/decisions/:decisionId/reject` | `disputes.decide` | — |
| POST | `/:id/sync-tx` | `disputes.manage` — rattache un hash de signature d'arbitre, vérifié on-chain | — |

Une décision n'a aucun effet financier par elle-même : elle doit être signée par le
quorum d'arbitres **dans le contrat**, puis exécutée par le contrat après le délai d'appel.

### Espace propriétaire — `/admin-api/owner` (propriétaire uniquement)

| Méthode | Chemin | Rôle | Step-up |
|---|---|---|---|
| GET | `/settings` | paramètres administratifs (frais, délais, limites) | — |
| PATCH | `/settings/:key` | modification (valeur entière bornée, motif ≥ 10 caractères, audité) | oui |
| GET | `/system` | réseaux, contrats, jetons (avec vérification des décimales), workers, file d'événements, messagerie, Mobile Money | — |

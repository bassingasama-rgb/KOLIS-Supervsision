# Sécurité et contrôles

Ce document décrit les contrôles **effectivement implémentés** dans le code, puis les
limites connues. Il ne constitue pas un audit indépendant, qui reste obligatoire
avant toute mise en production et avant tout passage au Mainnet.

## 1. Principes

- **Non-custodial** : KOLIS ne détient jamais les fonds. Les dépôts vont directement
  dans le contrat escrow du réseau concerné. Aucune clé privée, seed phrase, phrase de
  récupération ou mot de passe de wallet n'est demandé ni stocké : ni l'API ni la base
  n'ont de champ pour cela.
- **Le serveur décide** : prix, frais, montants, transitions d'état, permissions et
  adresses sont recalculés et validés côté serveur ; un hash de transaction déclaré
  par le frontend n'a d'effet qu'après vérification sur la chaîne.
- **Séparation stricte** des deux applications : préfixes `/api` et `/admin-api`,
  cookies et tables de sessions distincts, origines CSRF distinctes.

## 2. Authentification des utilisateurs (KOLIS-BF)

| Contrôle | Implémentation |
|---|---|
| Mots de passe | scrypt (N = 2^15, r = 8, p = 1), sel aléatoire 16 octets, comparaison en temps constant (`lib/crypto.ts`) |
| Sessions | jeton aléatoire 256 bits ; seule son empreinte SHA-256 est en base ; cookie `HttpOnly; SameSite=Strict` (+ `Secure` en production) ; expiration (`USER_SESSION_TTL_HOURS`) ; liste et révocation des sessions |
| Vérification du contact | code à usage unique haché, expiration, tentatives limitées ; e-mail via SMTP si configuré, sinon boîte d'envoi locale |
| Réinitialisation | jeton à usage unique ; réponse identique que le compte existe ou non ; toutes les sessions révoquées après changement |
| Double authentification | TOTP facultatif pour les utilisateurs |
| Accès aux fonctions sensibles | vendre, acheter, enregistrer une adresse de réception exigent un contact vérifié **et** un KYC approuvé (`assertKycApproved`) ; un compte restreint ne peut pas publier |

## 3. Authentification administrateur (KOLIS SUPERVISION ADMIN)

| Contrôle | Implémentation |
|---|---|
| Aucune inscription publique | aucune route de création hors propriétaire ; premier propriétaire créé en ligne de commande (`npm run admin:create-owner`), unicité garantie par index (`idx_administrators_single_owner`) |
| MFA obligatoire | TOTP imposé à la première connexion ; secret chiffré AES-256-GCM ; **anti-rejeu** (un code ne sert qu'une fois par pas de 30 s) |
| Verrouillage | 5 échecs → compte verrouillé 30 min ; limites par IP et par e-mail |
| Sessions | durée maximale (`ADMIN_SESSION_TTL_HOURS`) + expiration d'inactivité (`ADMIN_IDLE_MINUTES`) ; révocation par l'admin lui-même ou par le propriétaire |
| Mot de passe temporaire | généré par le serveur, affiché une seule fois, changement obligatoire à la première connexion |
| Step-up | les opérations sensibles (gestion de l'équipe et des rôles, paramètres, proposition et approbation de décisions d'arbitrage) exigent un code TOTP frais ; il ouvre un « mode élevé » de 5 min lié à la session |
| Permissions | vérifiées côté serveur sur chaque route (`requireAdmin(permission)`, `requireOwner`) ; l'interface ne fait que masquer ce qui est interdit |
| Séparation des pouvoirs | un administrateur ne peut ni créer d'administrateur ni modifier ses propres droits ; les permissions réservées au propriétaire ne peuvent pas être attribuées à un rôle (déclencheur SQL) ; une décision d'arbitrage doit être approuvée par **un autre** administrateur que son auteur |
| Journal d'accès | chaque connexion, échec, step-up et consultation sensible est enregistré dans `admin_actions` (non modifiable) |
| Codes de secours | 10 codes à usage unique générés à l'activation du MFA, stockés hachés, affichés une seule fois |
| Récupération du propriétaire | uniquement en ligne de commande sur le serveur (`npm run admin:recover-owner`) : e-mail du propriétaire exigé, motif obligatoire, MFA réinitialisé, sessions révoquées, action `OWNER_ACCESS_RECOVERED` journalisée ; aucune route HTTP équivalente |

## 4. Protection des requêtes

- **CSRF** : cookies `SameSite=Strict`, en-tête obligatoire `X-Kolis-Client` sur toute
  requête modifiante (un formulaire HTML ne peut pas l'ajouter), contrôle de l'`Origin`
  contre la liste autorisée de l'application concernée.
- **En-têtes** : helmet, CSP `default-src 'none'; frame-ancestors 'none'` sur l'API,
  `Cross-Origin-Resource-Policy: same-site`.
- **Validation** : schémas zod stricts sur chaque entrée ; SQL toujours paramétré.
- **XSS** : React échappe tout contenu ; aucun `dangerouslySetInnerHTML` sur des données
  utilisateur.
- **Limitation de débit** (`lib/rateLimit.ts`, en mémoire) : connexion, inscription,
  vérification, réinitialisation, MFA, step-up, KYC, signatures de wallet, création de
  commandes, déclaration de transactions, ouverture de litiges, preuves, messages.
- **Erreurs** : messages génériques pour les erreurs internes, sans pile ni détail SQL.

## 5. Fichiers privés (KYC, pièces jointes, preuves)

- Type déterminé par la **signature binaire** du fichier (pas par l'extension ni le
  type déclaré), taille bornée.
- Chiffrement AES-256-GCM au repos (`DATA_ENCRYPTION_KEY`), stockage hors de tout
  dossier public, clé de stockage aléatoire.
- Documents KYC : jamais publics ; accessibles uniquement avec `kyc.documents`, chaque
  ouverture journalisée. Numéro de pièce conservé sous forme d'empreinte HMAC
  (détection des doublons sans stocker le numéro en clair).
- Preuves de litige : empreinte SHA-256 enregistrée au dépôt ; tables en ajout seul.
- Seules les images d'annonces publiées sont servies publiquement (`/media`).

## 6. Messagerie

Les messages sont chiffrés **au repos** par le serveur. Ce n'est **pas** un chiffrement
de bout en bout : le serveur peut les déchiffrer. La consultation par un administrateur
exige une justification écrite et est journalisée :

- dans un litige : permission `disputes.evidence` ;
- message signalé : permission `reports.manage`, accès au **seul** message signalé
  (pas à la conversation), action `REPORTED_MESSAGE_CONSULTED`.

Les notes internes d'un litige (`ADMIN_NOTE`) ne sont jamais renvoyées aux parties.

## 7. Wallets et adresses de réception

- Possession d'une adresse prouvée par signature d'un message à usage unique
  (`wallet_challenges`), sans jamais demander de clé.
- La connexion d'un wallet n'autorise aucune dépense. Le paiement demande une
  approbation **du montant exact** (jamais illimitée par défaut), puis le dépôt ; le
  réseau, le jeton, le montant, l'adresse du contrat et l'action sont affichés avant
  signature.
- Changement d'adresse de réception : KYC approuvé, signature de propriété, mot de
  passe du compte pour tout remplacement, délai de carence
  (`RECEIVING_ADDRESS_COOLDOWN_HOURS`) annulable, notification, historique dans
  `wallet_address_history`. L'adresse utilisée pour une commande est figée dans la
  transaction au moment du paiement.
- La correspondance identité KYC ↔ adresse est tracée, sans prétendre qu'une adresse
  prouve à elle seule l'identité de son propriétaire.

## 8. Audit

- `audit_logs` : journal **chaîné par hachage** (chaque ligne inclut le hash de la
  précédente) et protégé par déclencheurs contre la modification et la suppression.
  Vérification : `GET /admin-api/audit/verify` (bouton dans l'interface).
- Actions administratives sensibles : ancienne et nouvelle valeur, motif, IP, résultat.

## 9. Smart contracts

Voir `docs/BLOCKCHAIN.md` : aucun retrait arbitraire, jetons autorisés uniquement,
arbitrage à quorum, délai d'appel, protection contre la réentrance, tests des
scénarios d'attaque.

## 10. Secrets

- Aucun secret dans le dépôt ; `.env.example` sans valeur sensible.
- En production, `DATA_ENCRYPTION_KEY` et `HMAC_KEY` sont **obligatoires** (refus de
  démarrer sinon). En développement, elles sont générées dans
  `apps/api/data/.dev-secrets.json` (ignoré par Git).
- Clés de déploiement des contrats : uniquement par variables d'environnement, au
  moment du déploiement testnet.
- Installation locale (`docs/WINDOWS_LOCAL_SETUP.md`) : les clés de développement ne
  sont **jamais régénérées** si elles existent ; INSTALL ne modifie jamais un `.env`
  existant. Les sauvegardes (`kolis-local/backups/`) contiennent ces clés, la base et
  les documents chiffrés : elles restent locales, `kolis-local/` est ignoré par Git et
  ne doit jamais être publié. La clé du signataire de commandes de la chaîne **locale**
  (générée à chaque déploiement local, dans `config/networks/local.deployed.json`, non
  versionné) ne vaut que pour la chaîne 31337.
- Comptes de démonstration : mots de passe aléatoires générés à chaque exécution (aucun
  mot de passe fixe dans le code) ; les administrateurs de démonstration sont créés par
  la route du propriétaire, après authentification et validation MFA renforcée de
  celui-ci, et doivent configurer leur MFA et changer leur mot de passe provisoire.
- Gestionnaire local : il n'arrête un processus que si sa ligne de commande désigne les
  fichiers KOLIS de ce dossier ; il ne modifie pas la stratégie d'exécution PowerShell
  (`-ExecutionPolicy Bypass` limité au processus lancé).

## 11. Limites connues

- Limitation de débit en mémoire : à remplacer par un stockage partagé si plusieurs
  instances de l'API sont déployées.
- L'en-tête `Idempotency-Key` n'est pas implémenté (l'idempotence repose sur les
  contraintes uniques de la base).
- Dépendances (audit du 9 décembre 2026) : `npm audit --omit=dev` → **0 vulnérabilité**
  dans les dépendances livrées (API, KOLIS-BF, administration). zod a été migré en v4.
  Il reste 17 alertes (2 élevées, 3 modérées, 12 faibles) **uniquement dans les outils
  de développement des contrats**, toutes amenées par Hardhat 2.30 (dernière v2) :
  `tmp` (via `solc`), `serialize-javascript`, `glob`, `minimatch`, `diff` (via `mocha`,
  dépendance de Hardhat non utilisée : les tests passent par `node:test`), `elliptic`,
  `@ethersproject/*`, `cookie` (via `@sentry/node`). Elles ne concernent que le poste
  du développeur pendant la compilation et les tests ; aucune n'est chargée par les
  applications. La correction exige Hardhat 3 (changement majeur de configuration et
  de plugins) : migration planifiée, non effectuée pour ne pas déstabiliser la suite
  de contrats. `npm audit fix --force` ne doit **pas** être lancé.
- Aucun audit de sécurité indépendant n'a encore été réalisé (contrats et
  applications).

## 12. Réglementation

L'architecture non-custodiale ne dispense pas des obligations réglementaires
(paiements, stablecoins, séquestre, KYC/LCB-FT) au Burkina Faso et dans l'UEMOA.
Les fonctionnalités sont techniquement développées et testées sur testnet ; leur
exploitation réelle exige une validation juridique et réglementaire préalable.

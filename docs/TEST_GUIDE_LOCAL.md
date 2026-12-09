# Guide de test local — KOLIS-BF, KOLIS SUPERVISION ADMIN, séquestre

> Environnement : installation locale permanente (`docs/WINDOWS_LOCAL_SETUP.md`),
> services démarrés par `windows\START-KOLIS.cmd`. Blockchain **locale** Hardhat,
> chainId 31337. Jetons tUSDT / tUSDC : **TEST — sans valeur réelle**. Aucun Mainnet,
> aucun fonds réel, aucun service externe réel.

Cochez chaque point et notez l'écart éventuel (capture + extrait de
`kolis-local\logs\api.log`). Les tests automatisés (`TEST-KOLIS.cmd`) couvrent déjà une
grande partie de ces parcours ; ce guide sert à les **vérifier à la main** dans le
navigateur.

## 0. Préparation

1. `START-KOLIS.cmd` → `STATUS-KOLIS.cmd` : 4 services « en service ».
2. Propriétaire : connexion à http://localhost:5174 avec vos identifiants, configuration
   de la double authentification (Google Authenticator, Aegis, 2FAS…).
3. `DEMO-USERS-KOLIS.cmd` : crée un acheteur et un vendeur de démonstration, avec KYC
   soumis. Identifiants dans `kolis-local\comptes-demo.txt`.
4. `DEMO-ADMINS-KOLIS.cmd` : crée un administrateur par rôle (KYC, litiges,
   transactions, marketplace, support).

### MetaMask (ou autre wallet compatible EVM injecté)

Ajouter un réseau manuellement :

| Champ | Valeur |
|---|---|
| Nom | KOLIS local (TEST) |
| URL RPC | http://127.0.0.1:8545 |
| Chain ID | 31337 |
| Symbole | ETH (de test) |

Importer les comptes **publics** de test de Hardhat (dérivés de la phrase de test
publique `test test … junk` ; connus de tous, sans aucune valeur — **ne jamais les
utiliser ailleurs que sur cette chaîne locale**) :

| Compte | Usage | Adresse | Clé privée de TEST publique |
|---|---|---|---|
| #1 | acheteur | `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` | `0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d` |
| #2 | vendeur (réception) | `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` | `0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a` |
| #4 | arbitre 1 | `0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65` | `0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a` |
| #5 | arbitre 2 | `0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc` | `0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba` |
| #6 | arbitre 3 | `0x976EA74026E726554dB657fA54763abd0C3a0aa9` | `0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e` |

Les comptes #1 et #2 reçoivent 1 000 tUSDT et 1 000 tUSDC de test au premier
déploiement. Importer le jeton tUSDT dans MetaMask avec l'adresse indiquée par
`STATUS-KOLIS.cmd` (ligne « tUSDT ») ou dans `config\networks\local.deployed.json`.
Le nom du jeton affiché est « KOLIS tUSDT BEP20 (TEST — sans valeur réelle) ».

> KOLIS ne demande **jamais** de clé privée ni de phrase de récupération. L'import
> ci-dessus se fait **dans MetaMask**, pas dans KOLIS.

## 1. KOLIS-BF (http://localhost:5173)

| # | Parcours | Résultat attendu |
|---|---|---|
| 1.1 | Landing page | explication du séquestre, de la livraison et du litige ; liens « Commencer maintenant », « Découvrir le fonctionnement » |
| 1.2 | Inscription (`/register`) d'un nouveau compte | compte créé ; mot de passe faible refusé |
| 1.3 | Vérification e-mail / téléphone (`/verify`) | code affiché (mode développement, aucun e-mail réel envoyé) ; code faux refusé |
| 1.4 | Connexion / déconnexion | session ouverte puis fermée ; mauvais mot de passe : message générique |
| 1.5 | Tentatives abusives | après plusieurs échecs : compte verrouillé 15 min, message générique |
| 1.6 | Mot de passe oublié (`/forgot-password`) | même réponse que le compte existe ou non ; lien de réinitialisation dans la boîte d'envoi locale (`npm run outbox -w @kolis/api`) |
| 1.7 | KYC (`/app/kyc`) | seuls CNI, permis, passeport ; 8 pays UEMOA + « Autre — pays hors UEMOA » avec saisie libre ; statut « En attente » après envoi ; recto = verso refusé |
| 1.8 | Publication d'annonce (`/app/listings`) sans KYC approuvé | refusée |
| 1.9 | Publication après KYC approuvé (vendeur) | annonce publiée avec images, catégorie, prix FCFA, localisation ; prix sous le minimum refusé |
| 1.10 | Modification, archivage d'annonce | appliqués ; annonce archivée absente de la marketplace |
| 1.11 | Marketplace : recherche, filtres, fiche, profil vendeur | résultats cohérents |
| 1.12 | Signaler une annonce | signalement reçu dans l'ADMIN (Modération) |
| 1.13 | Wallets (`/app/wallets`) : adresse de réception du vendeur (compte #2) | preuve par **signature d'un message** (aucune dépense) ; adresse active immédiatement la première fois ; remplacement : mot de passe + signature + délai de 24 h (horloge réelle) pendant lequel l'ancienne adresse reste active ; historique visible |
| 1.14 | Commande par l'acheteur (KYC approuvé) | commande créée ; prix et frais recalculés par le serveur |
| 1.15 | Paiement (`/app/orders/:id`) avec le compte #1 sur le réseau 31337 | l'écran affiche jeton, réseau, montant, adresse du contrat, mention « TEST — sans valeur réelle » ; MetaMask demande une approbation **du montant exact** (pas illimitée) puis le dépôt ; commande « Fonds sécurisés » après confirmation |
| 1.16 | MetaMask sur un autre réseau | KOLIS demande de basculer sur le réseau 31337 ; si vous refusez, aucun paiement n'est envoyé |
| 1.17 | Messagerie de la commande | messages, pièce jointe, accusés « Envoyé » / « Lu », signalement d'un message |
| 1.18 | Vendeur : expédition | statut de livraison « Expédiée » |
| 1.19 | Acheteur : confirmation de réception (signature `confirmReceipt`) | commande terminée ; +montant (hors frais) sur le compte #2 dans MetaMask ; séquestre vidé |
| 1.20 | Litige (`/app/disputes`) sur une autre commande payée | litige ouvert et **signé en chaîne** ; les fonds restent dans le séquestre d'origine ; preuves déposées par les deux parties |
| 1.21 | Remboursement volontaire par le vendeur | acheteur remboursé du montant total |
| 1.22 | Libération automatique | `ADVANCE-TIME-KOLIS.cmd` 22 jours, puis « Libérer » sur la commande : vendeur payé sans action de l'acheteur |
| 1.23 | Historique, notifications (`/app/notifications`), profil, paramètres | à jour après chaque étape ; changement de mot de passe révoque les autres sessions |

## 2. KOLIS SUPERVISION ADMIN (http://localhost:5174)

| # | Parcours | Résultat attendu |
|---|---|---|
| 2.1 | Aucune page d'inscription | il n'existe aucun moyen de créer un compte depuis l'écran de connexion |
| 2.2 | Connexion propriétaire + MFA | code TOTP exigé ; un code déjà utilisé est refusé |
| 2.3 | Création d'administrateur (Équipe, `/team`) | validation renforcée (nouveau code TOTP) ; mot de passe provisoire affiché une seule fois |
| 2.4 | Rôles et permissions (`/roles`) | modifiables par le propriétaire seulement |
| 2.5 | Connexion d'un administrateur de démonstration | MFA obligatoire, puis changement du mot de passe provisoire |
| 2.6 | Administrateur « Marketplace » | voit Utilisateurs et Modération ; KYC, Litiges, Transactions et Équipe refusés |
| 2.7 | Un administrateur tente de modifier ses droits | impossible (pas d'accès à l'équipe) |
| 2.8 | Validation KYC (admin KYC) | documents affichés uniquement dans l'ADMIN, à un administrateur ayant la permission KYC (inaccessibles par une URL publique) ; approbation, rejet motivé, demande d'informations complémentaires ; statut répercuté dans KOLIS-BF |
| 2.9 | Utilisateurs | fiche, suspension avec motif obligatoire |
| 2.10 | Transactions (admin transactions) | commande, paiement, statuts séparés (métier, paiement, séquestre, livraison), référence blockchain, historique |
| 2.11 | Modération : annonce signalée, message signalé | le message n'est déchiffré qu'après saisie d'un motif ; consultation journalisée |
| 2.12 | Désactivation / révocation des sessions d'un administrateur | l'administrateur est déconnecté |
| 2.13 | Journal d'audit (`/audit`) | toutes les actions ci-dessus ; vérification de la chaîne d'intégrité « intègre » |
| 2.14 | Propriétaire → Système (`/owner`, `/system`) | réseaux locaux actifs ; Mobile Money, SMTP/SMS **« Non configuré »** |
| 2.15 | Inactivité 30 min | session administrateur expirée |

## 3. Arbitrage d'un litige (fonds restés dans le séquestre)

Préparation (propriétaire, Équipe) : donner l'adresse d'arbitre BSC du compte #4 à
« Démo — Administrateur litiges », et créer un second administrateur au rôle
« Litiges » avec l'adresse du compte #5. Les arbitres locaux du contrat sont les comptes
#4, #5 et #6 ; le quorum local est de 2 signatures (3 en appel).

| # | Étape | Résultat attendu |
|---|---|---|
| 3.1 | Propriétaire : consultation des preuves (motif) puis **proposition** motivée (ex. 70 % acheteur) | décision « Proposée » |
| 3.2 | Le même administrateur tente de valider sa propre proposition | refusé (deux administrateurs requis) |
| 3.3 | Admin litiges : validation | « Validée — signatures d'arbitres attendues » |
| 3.4 | Admin litiges : « Signer comme arbitre » avec MetaMask sur le compte #4 | signature enregistrée par le contrat ; avec un autre compte : refusé |
| 3.5 | Second admin litiges : signature avec le compte #5 | quorum atteint |
| 3.6 | « Exécuter » immédiatement | refusé par le contrat (délai d'appel de 3 jours) |
| 3.7 | `ADVANCE-TIME-KOLIS.cmd` 4 jours, puis « Exécuter » | 70 % à l'acheteur, 30 % (moins les frais) au vendeur ; séquestre vidé ; aucune somme vers KOLIS hors frais figés |
| 3.8 | Variante : aucun quorum pendant 30 jours | `refundOnDisputeTimeout` rembourse l'acheteur ; fonction du contrat **sans bouton dans l'interface** à ce jour : couverte par `TEST-KOLIS.cmd contrats` |

## 4. Blockchain locale

| # | Contrôle | Résultat attendu |
|---|---|---|
| 4.1 | Jetons autorisés | tUSDT et tUSDC BEP20 de test uniquement ; aucun USDC TRC20 nulle part |
| 4.2 | Jeton non autorisé, mauvais montant, double dépôt de la même commande | refusés par le contrat (couverts par `TEST-KOLIS.cmd contrats`) |
| 4.3 | Aucune fonction de retrait arbitraire | vérifié par le test « aucune fonction de retrait dans l'ABI » |
| 4.4 | Persistance | STOP → redémarrage de Windows → START : soldes MetaMask, contrats et commandes identiques |
| 4.5 | Arrêt brutal (fin de tâche sur un `node.exe` KOLIS) | START reprend sans perte |
| 4.6 | Sauvegarde puis restauration | état restauré cohérent (base + chaîne) ; état remplacé archivé |

### TRON

Il **n'existe pas de nœud TRON local** compatible dans ce projet : le séquestre TRON
(USDT TRC20) est testé par les tests de contrats sur l'EVM Hardhat
(`TEST-KOLIS.cmd contrats`). Un test réel nécessite le testnet **TRON Nile**, un wallet
TronLink de test et des TRX de faucet (voir `docs/DEPLOYMENT.md`, § 6) : non exécuté
localement.

## 5. Services externes

| Service | Attendu en local |
|---|---|
| E-mail / SMS | aucun envoi réel ; codes en mode développement ; boîte d'envoi locale |
| Orange Money, Moov Money, Wave | « Non configuré » ; aucun paiement simulé comme réel |
| WalletConnect | non intégré (identifiant de projet non fourni) |
| BNB Testnet, TRON Nile | non utilisés par l'installation locale |

## 6. Après les tests

- `STOP-KOLIS.cmd` (sauvegarde automatique).
- Les comptes et données de démonstration restent identifiés comme tels (adresses
  `@demo.kolis.local`, noms « Démo — … », indicateur « démo »).

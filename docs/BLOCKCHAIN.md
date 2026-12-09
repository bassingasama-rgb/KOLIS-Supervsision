# Blockchain — réseaux, jetons, contrats

## Périmètre strict

| Réseau | Jetons autorisés | Contrat |
|---|---|---|
| BNB Smart Chain | **USDT BEP20**, **USDC BEP20** | `contracts/bsc/KolisEscrowBSC.sol` |
| TRON | **USDT TRC20** uniquement | `contracts/tron/KolisEscrowTRON.sol` |

- **USDC TRC20 est exclu** : il n'existe dans aucune configuration, liste, ABI ou
  interface. Aucun autre jeton ni réseau n'est pris en charge.
- Les deux systèmes sont **indépendants** : contrats, ABI, clients
  (`apps/api/src/chains/bsc` via viem, `apps/api/src/chains/tron` via l'API HTTP
  TronGrid), configurations, adresses, événements. Un déclencheur SQL empêche de
  rattacher un jeton à un réseau d'une autre famille.
- Les identifiants d'actifs (`USDT_BEP20`, `USDC_BEP20`, `USDT_TRC20`) sont la seule
  liste admise par la base (contrainte `CHECK`) et par `packages/shared`.

## Phase actuelle : testnets uniquement

| Fichier `config/networks/` | Usage | État |
|---|---|---|
| `local.deployed.json` | chaîne Hardhat locale (chainId 31337), généré par `npm run contracts:deploy:local` (non versionné) | utilisé par les tests de bout en bout |
| `bsc-testnet.json` | BNB Smart Chain Testnet (chainId 97) | adresses vides : **pas encore déployé** |
| `tron-nile.json` | TRON Nile | adresses vides : **pas encore déployé** |
| `mainnet.json` | référence des contrats officiels | `enabled: false` — **aucun chargement possible** |

Le registre (`apps/api/src/chains/registry.ts`) refuse tout réseau non marqué
`isTestnet`. Les jetons de test sont nommés comme tels (« USDT de test », symbole
`tUSDT`) et ne sont jamais présentés comme de vrais stablecoins.

Les adresses Mainnet de `mainnet.json` sont notées « à revérifier » : elles devront
être confirmées auprès des sources officielles (BscScan, Tronscan, émetteurs) avant
toute activation, qui exige l'autorisation explicite du propriétaire du projet, un
audit indépendant et une revue réglementaire.

## Vérification des décimales

Au démarrage, l'API lit `decimals()` sur le contrat de chaque jeton configuré, par le
client propre à chaque famille : `readContract` (viem) pour BSC,
`/wallet/triggerconstantcontract` (TronGrid, lecture seule) pour TRON. En cas d'écart
(`MISMATCH`), le paiement avec ce jeton est désactivé (`ASSET_UNAVAILABLE`) ; un nœud
injoignable donne `UNREACHABLE`. L'état est affiché dans l'espace propriétaire
(Supervision technique). Tests : `token-decimals.test.ts` (BSC, chaîne en mémoire) et
`tron-client.test.ts` (TronGrid simulé).

`npm run chain:check-tokens` relit, en lecture seule, décimales et symbole de tous les
jetons de `config/networks/` (testnets et références Mainnet désactivées). Résultat
réel du 9 décembre 2026 :

| Référence | Adresse | Décimales configurées / lues | Symbole lu |
|---|---|---|---|
| USDT BEP20 (BSC Mainnet, désactivé) | `0x55d398326f99059fF775485246999027B3197955` | 18 / 18 | USDT |
| USDC BEP20 (BSC Mainnet, désactivé) | `0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d` | 18 / 18 | USDC |
| USDT TRC20 (TRON Mainnet, désactivé) | `TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t` | 6 / 6 | USDT (« Tether USD ») |
| tUSDT / tUSDC (chaîne locale) | adresses déterministes | 18 / 18 | tUSDT / tUSDC |

Ces lectures confirment les décimales ; elles ne certifient pas à elles seules
l'authenticité d'une adresse (le symbole ne prouve rien). Les montants sont convertis
en unités de base entières : 15,00 = `15 000 000` (6 décimales) ou `15·10¹⁸`
(18 décimales) — `pricing.test.ts`.

## Fonctionnement du séquestre

1. Le backend crée la commande et signe une **autorisation de dépôt** EIP-712
   (référence de commande, acheteur, vendeur, jeton, montant, frais, durée de
   protection, expiration) avec la clé du signataire des commandes. Cette clé ne
   permet **aucun mouvement de fonds** : elle atteste seulement les conditions.
2. L'acheteur approuve **le montant exact** puis appelle `deposit` depuis son propre
   wallet. Le contrat vérifie la signature, le jeton autorisé, la référence jamais
   utilisée, l'expiration, le plafond des frais, et la **variation exacte du solde**
   reçu (jetons à frais de transfert ou non standard rejetés).
3. Le backend constate l'événement `Deposited` sur la chaîne (confirmations : 6 sur
   BSC, événements solidifiés sur TRON) avant de passer la commande en « fonds sécurisés ».
4. Libération : `confirmReceipt` par l'acheteur, ou `releaseAfterTimeout` par n'importe
   qui après la période de protection. Les fonds vont uniquement au vendeur enregistré
   dans le séquestre ; les frais au destinataire figé au moment du dépôt.
5. Remboursement volontaire : `refundBySeller` (frais restitués à l'acheteur).

## Litiges et arbitrage

- `openDispute` (acheteur ou vendeur ; acheteur avant la fin de la protection) : la
  libération normale est bloquée. **Les fonds restent dans le contrat d'origine.**
- Examen **humain** des preuves dans KOLIS SUPERVISION ADMIN : proposition motivée
  par un administrateur `disputes.decide`, approbation par un **second** administrateur.
- Les arbitres signent `approveRuling(orderRef, buyerBps, rulingHash)` **depuis leurs
  propres wallets** : quorum de signatures identiques d'arbitres distincts (≥ 2,
  3 en appel). Un arbitre partie à la transaction ne peut pas voter ; des votes
  divergents ne se cumulent pas.
- Délai d'appel après le quorum ; chaque partie peut faire appel une fois
  (`appeal`), ce qui relève le quorum requis.
- `executeRuling` applique la répartition après le délai (avant : erreur `TooEarly`).
- Sans décision dans le délai d'arbitrage : `refundOnDisputeTimeout` rembourse l'acheteur.
- Le contrat **ne peut pas** vérifier la réalité d'une livraison : il garantit
  seulement que la décision suit le quorum et les délais, et en conserve l'empreinte.

## Gouvernance limitée

- `setDepositsPaused` : suspend uniquement les **nouveaux** dépôts ; les séquestres
  existants restent réglables.
- `schedule` / `execute` / `cancel` (timelock ≥ 1 jour) : liste des arbitres, quorums,
  signataire des commandes, destinataire des frais des **futurs** dépôts.
- Constantes : frais ≤ 10 % (`MAX_FEE_BPS = 1000`), quorum ≥ 2, protection entre 1 et
  90 jours.
- **Aucune fonction de retrait** : ni la gouvernance, ni le backend, ni le propriétaire,
  ni un arbitre ne peuvent envoyer les fonds ailleurs qu'à l'acheteur, au vendeur
  enregistré ou (frais seulement) au destinataire figé. Le test « aucune fonction de
  retrait dans l'ABI » le vérifie.
- Pas de monnaie native acceptée (BNB/TRX refusés).

## Particularités TRON

- L'USDT TRC20 officiel ne renvoie pas `true` de façon fiable : la réussite des
  transferts est établie par la variation exacte des soldes.
- L'identifiant de chaîne du domaine de signature est fourni au déploiement.
- Compilation sans PUSH0 (`evmVersion: paris`).
- Les tests du contrat TRON s'exécutent sur l'EVM Hardhat, pas sur la TVM réelle.

## Scripts

| Commande | Effet |
|---|---|
| `npm run contracts:compile` | compilation (solc 0.8.28) |
| `npm run chain:local` | chaîne Hardhat locale `127.0.0.1:8545` |
| `npm run contracts:deploy:local` | jetons de test + séquestre BSC sur la chaîne locale ; approvisionne les comptes 1 et 2 ; refuse tout chainId ≠ 31337 |
| `npm run deploy:bsc-testnet -w @kolis/contracts` | déploiement BSC Testnet (refuse tout chainId ≠ 97) — **jamais exécuté** à ce jour |
| `npm run deploy:tron-nile -w @kolis/contracts` | déploiement TRON Nile (refuse tout autre bloc de genèse) — **jamais exécuté** à ce jour |
| `npm run chain:check-tokens` | lecture seule des décimales et symboles de tous les jetons configurés |

Variables requises pour `deploy:bsc-testnet` (jamais commitées) :
`DEPLOYER_PRIVATE_KEY` (compte de test approvisionné en tBNB), `ORDER_SIGNER_ADDRESS`,
`GOVERNANCE_ADDRESS` (idéalement un multisig), `FEE_RECIPIENT_ADDRESS`, `ARBITRATORS`
(≥ 3 adresses). Optionnel : `BSC_TESTNET_RPC_URL`, `USDT_BEP20_TEST_ADDRESS`,
`USDC_BEP20_TEST_ADDRESS` (sinon des jetons de test KOLIS sont déployés).

`npm run deploy:tron-nile -w @kolis/contracts` déploie sur TRON Nile sans dépendance
supplémentaire (API HTTP TronGrid, signature locale secp256k1) — **jamais exécuté** à
ce jour (clé de test et TRX de test non fournis). Garde-fous testés
(`contracts/test/tron-deploy.test.ts`, nœud simulé) : refus de tout bloc de genèse
autre que celui de Nile (Mainnet compris), vérification avant signature que
`txID = SHA-256(raw_data_hex)`, que la transaction est un `CreateSmartContract` et
que les octets signés contiennent le code compilé et l'adresse du déployeur ;
signature vérifiée par récupération d'adresse ; échec du reçu signalé.
Variables : `DEPLOYER_PRIVATE_KEY`, `ORDER_SIGNER_ADDRESS`, `GOVERNANCE_ADDRESS`,
`FEE_RECIPIENT_ADDRESS`, `ARBITRATORS` (adresses T…, ≥ 3 arbitres) ; optionnel
`USDT_TRC20_TEST_ADDRESS` (sinon un jeton de TEST KOLIS à 6 décimales est déployé),
`TRON_NILE_API_URL`, `TRONGRID_API_KEY`.

Le client TRON de l'API est testé contre un TronGrid simulé (`tron-client.test.ts` :
décimales, normalisation des événements, événements solidifiés uniquement,
pagination) ; il n'a jamais été exécuté contre un séquestre réel sur Nile.


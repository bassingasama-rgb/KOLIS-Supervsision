# Tests — stratégie et résultats

Tous les résultats ci-dessous proviennent de tests **réellement exécutés** dans
l'environnement de développement (Node 22, Linux). Rien n'a été exécuté sur un
testnet public ni sur le Mainnet.

## Commandes

```bash
npm test
```

```bash
npm run test:contracts
```

```bash
npm run test:api
```

```bash
npm run test:e2e
```

```bash
npm run typecheck
```

```bash
npm run test:local
```

Campagne complète avec rapport horodaté (`kolis-local/reports/tests-<date>/RAPPORT.md`) :
`windows\TEST-KOLIS.cmd` ou `node scripts/kolis-local.mjs test` — TypeScript, gestionnaire
local, contrats, API, bout en bout, builds de production, `npm audit --omit=dev`
(bloquant) et `npm audit` (informatif). Une étape impossible est notée « NON EXÉCUTÉ ».

## 1. Contrats — `contracts/test` (Hardhat, EVM locale)

Une même suite (`escrow.suite.ts`) est exécutée contre `KolisEscrowBSC` **et**
`KolisEscrowTRON`, complétée par des tests propres à chaque réseau.

| Thème | Scénarios couverts |
|---|---|
| Dépôt et règlement normal | dépôt puis confirmation (vendeur payé, frais au destinataire) ; libération automatique après la protection, pas avant ; remboursement volontaire du vendeur ; monnaie native refusée |
| Jetons | jeton non autorisé rejeté ; jeton secondaire seulement là où il est autorisé ; USDT et USDC distincts et non nuls (BSC) ; aucune notion de second jeton (TRON) ; jeton sans valeur de retour ; USDT TRC20 renvoyant `false` |
| Signatures et rejeu | signataire inconnu, montant modifié, vendeur substitué ; mauvais réseau ou mauvais contrat (anti-rejeu inter-chaînes) ; référence de commande financée une seule fois |
| Contrôles du dépôt | expiration, déposant, frais plafonnés, protection, montant nul ; allowance insuffisante (aucun séquestre créé) |
| Litiges et arbitrage | fonds bloqués dans le contrat d'origine ; ouverture par les parties uniquement ; un arbitre seul ne décide pas ; votes divergents non cumulés ; décision partagée avec délai d'appel ; remboursement intégral ; appel (quorum relevé à 3) ; expiration sans décision → remboursement ; arbitre partie à la transaction exclu ; remboursement par le vendeur pendant un litige |
| Gouvernance | aucune fonction de retrait dans l'ABI ; la pause ne bloque que les nouveaux dépôts ; timelock et règles de quorum ; changement du destinataire des frais sans effet rétroactif ; configurations dangereuses refusées au constructeur |
| Jetons hostiles | jeton à frais de transfert rejeté ; jeton qui renvoie `false` sans transférer rejeté ; réentrance pendant la libération bloquée |

| Déploiement TRON (`tron-deploy.test.ts`) | contre un nœud TRON simulé : refus d'un réseau autre que Nile (bloc de genèse), signature vérifiée par récupération d'adresse, transaction altérée (identifiant, type, bytecode, propriétaire) rejetée avant signature |

**Résultat (9 décembre 2026) : 65 tests, 65 réussis, 0 échec.**

Limite : le contrat TRON est testé sur l'EVM Hardhat, pas sur la machine virtuelle
TRON réelle ; le script de déploiement Nile est testé contre un nœud simulé, pas
contre Nile.

## 2. API — `apps/api/test` (base SQLite en mémoire, chaîne Hardhat pour les flux on-chain)

| Fichier | Couverture |
|---|---|
| `auth.test.ts` | inscription et vérification ; mots de passe faibles et doublons ; connexion, verrouillage ; déconnexion côté serveur ; réinitialisation (réponse générique, sessions révoquées) ; limitation de débit ; CSRF (en-tête et origine) ; verrouillage du nom pendant le KYC |
| `kyc.test.ts` | documents CNI/permis/passeport uniquement ; pays hors UEMOA avec saisie du pays ; mineur, document expiré, verso manquant, type de fichier ; stockage privé chiffré ; parcours de revue ; même numéro de pièce sur deux comptes ; cloisonnement des permissions |
| `admin.test.ts` | aucune inscription administrateur publique ; propriétaire unique ; mot de passe puis TOTP obligatoire ; mode élevé requis ; création d'administrateur ; permissions réservées au propriétaire non attribuables ; désactivation et révocation des sessions ; protection du compte propriétaire ; journal d'accès |
| `orders-chain.test.ts` | annonce → commande → séquestre → expédition → confirmation → libération (sur chaîne locale) ; transaction falsifiée refusée ; litige on-chain reflété en base ; annulation avant paiement ; remplacement d'adresse de réception ; publication réservée aux vendeurs vérifiés ; paiement non déclaré repris par l'indexeur ; libération après la période de protection |
| `disputes.test.ts` | messagerie réservée aux parties, chiffrée au repos ; fonds conservés dans le séquestre d'origine pendant le litige |
| `supervision.test.ts` | utilisateurs (recherche, restriction, suspension), droits par rôle ; signalements et modération ; indicateurs filtrés par permission ; paramètres (propriétaire seul, motif, invariants) ; supervision technique (aucun mainnet, Mobile Money non configuré) |
| `token-decimals.test.ts` | décimales lues sur la chaîne ; un écart suspend uniquement le jeton concerné |
| `tron-client.test.ts` | client TRON contre un faux TronGrid : décimales USDT TRC20 `OK` / `MISMATCH` / `UNREACHABLE`, conversion d'adresses Base58 ↔ hexadécimal |
| `pricing.test.ts` | conversion centimes → unités de base pour 6 (TRC20) et 18 (BEP20) décimales, conversion FCFA → USD, grille de frais, sans flottant |
| `legacy-import.test.ts` | import de l'ancienne base : simulation sans écriture, application, idempotence, comptes administrateurs et wallets archivés seulement, secrets masqués, archive immuable |
| `finalisation.test.ts` | vérification et renvoi des codes, sessions et MFA des utilisateurs, profil vendeur public, notifications, filtres d'historique, accusés de lecture, signalement d'un message et consultation justifiée, codes de secours, sessions administrateurs, récupération contrôlée du propriétaire, sauvegarde, messages de validation en français |
| `disputes-timeout.test.ts` | demande de compléments, note interne invisible des parties, remboursement à l'expiration d'un litige sans décision (temps de chaîne avancé de 30 jours) |
| `local-chain-reset.test.ts` | contrat de séquestre remplacé : curseur d'indexation ramené au bloc de déploiement ; curseur au-delà de la tête de chaîne (chaîne réinitialisée) : erreur explicite au lieu d'un silence |

**Résultat (9 décembre 2026) : 68 tests, 68 réussis, 0 échec.**

### Gestionnaire local — `scripts/local/process-match.test.mjs`

Identification des processus KOLIS à partir de sorties **réelles** de PowerShell
(`Get-CimInstance`, JSON avec BOM, objet seul ou tableau, ligne de commande absente),
de `netstat -ano` (y compris en allemand : `ABHÖREN`, port 85450 ≠ 8545) et de `ps` :
chemin avec espaces et accents, autre projet Vite, `apps\web2` distinct de `apps\web`.

`scripts/local/diagnostics.test.mjs` : masquage des secrets dans le rapport de diagnostic
(chemins et adresses publiques restés lisibles), variables `.env` sensibles jamais
affichées, caractères délicats pour cmd.exe, déduction des causes probables, analyse du
seul dernier démarrage d'un journal, chargement réel des modules natifs.

**Résultat (`npm run test:local`) : 10 tests, 10 réussis.**

Scénarios exécutés en plus (Linux, chemin avec espaces) : démarrage avec écoute
`127.0.0.1` et vérification finale ; HTTP 200 sur `localhost` et `127.0.0.1` pour les
deux interfaces, relais `/api` et `/admin-api` (401 attendu), `eth_chainId` = 31337 ;
second START sans doublon ; module natif de rollup retiré → START refusé avant tout
lancement, INSTALL le réinstalle ; interface arrêtée juste après son lancement →
détectée, navigateur non ouvert, START suivant ne relance qu'elle ; diagnostic sans
fuite de secret ; journal de chaîne, clés et `.env` inchangés (empreintes MD5).

## 3. Bout en bout — `scripts/e2e.mjs`

Pilote un vrai navigateur Chromium (Playwright) sur **les deux applications** avec une
chaîne Hardhat locale, sur des ports isolés (chaîne 8645, API 4100, KOLIS-BF 5273,
admin 5274) et une base temporaire. Le wallet de l'acheteur, du vendeur et des
arbitres est un fournisseur EIP-1193 injecté qui relaie vers les comptes de test
Hardhat : les transactions sont **réellement** minées sur la chaîne locale.

Étapes :

1. Nœud Hardhat local.
2. Déploiement des jetons de TEST et du séquestre BSC.
3. Création contrôlée du propriétaire (CLI).
4. Démarrage API + KOLIS-BF + KOLIS SUPERVISION ADMIN.
5. Inscription, vérification et dépôt KYC (acheteur, vendeur).
6. Propriétaire : connexion + configuration MFA.
7. Validation des deux KYC depuis l'administration.
8. Vendeur : adresse de réception prouvée par signature + annonce publiée.
9. Acheteur : commande puis paiement USDT de TEST dans le séquestre.
10. Vendeur : expédition déclarée.
11. Messagerie : accusé « Lu », signalement d'un message par l'acheteur, consultation justifiée par l'administration (contenu masqué avant motif).
12. Acheteur : litige déposé puis signé en chaîne (fonds bloqués dans le séquestre d'origine).
13. Propriétaire : création d'un administrateur « Litiges » arbitre (validation renforcée).
14. Arbitre : première connexion (MFA + nouveau mot de passe).
15. Propriétaire : consultation encadrée des preuves + proposition 70 % acheteur.
16. Arbitre : validation (2ᵉ administrateur) puis signature `approveRuling` depuis son wallet.
17. Second arbitre : signature hors plateforme puis synchronisation (quorum 2/3).
18. Exécution refusée avant le délai d'appel, puis exécutée après avancement du temps de la chaîne.
19. Contrôle des soldes (séquestre vidé, aucun fonds conservé par la plateforme).
20. Journal d'audit chaîné intègre.

Options : `E2E_HEADED=1` (navigateur visible), `E2E_SCREENSHOTS=1`, `E2E_KEEP=1`
(conserve le dossier temporaire). En cas d'échec, une capture d'écran est enregistrée
dans le dossier temporaire indiqué.

**Résultat (9 décembre 2026) : 20 étapes, 20 réussies, aucune erreur JavaScript.**

## 4. Vérification d'une installation locale (9 décembre 2026)

Procédure suivie à partir d'un **clone neuf** de la branche, exactement comme dans le
README (`npm install`, copie de `.env.example`, `KOLIS_NETWORKS=local`,
`npm run chain:local`, `npm run contracts:deploy:local`, `npm run admin:create-owner`,
`npm run dev`), sur les ports standard 4000 / 5173 / 5174 / 8545, dans un conteneur
Linux (Node 22.23, npm 10.9) — pas sur le PC du propriétaire ni sous Windows.

Vérifications dans un vrai navigateur (Chromium), contre les serveurs lancés :
API (racine, `/health`, chaîne 31337) ; 8 pages publiques de KOLIS-BF ; inscription
et vérification par les formulaires ; déconnexion/connexion ; 8 pages de l'espace
personnel ; KYC ; connexion du propriétaire avec MFA ; validation des KYC dans
l'administration ; 15 pages de l'administration ; supervision technique (décimales
`OK`, aucun Mainnet) ; adresse de réception signée ; recherche → annonce → commande ;
paiement de 16 tUSDT dans le séquestre avec un wallet injecté ; expédition ;
messagerie ; confirmation de réception signée (vendeur +15 tUSDT, frais 1 tUSDT,
séquestre vidé) ; fiche transaction côté admin ; audit chaîné intègre ; aucune
erreur 5xx ni JavaScript.

**Résultat final : 20 vérifications sur 20.** Problèmes trouvés et corrigés en route :
déploiement local impossible sur un clone neuf (contrats non compilés) ; clés vides
du `.env` refusées au lieu d'être générées ; racine de l'API en 404 ; espace personnel
inaccessible tant que le téléphone n'était pas vérifié (le serveur, lui, accepte un
seul canal) ; adresse de livraison obligatoire non signalée comme telle ; astérisque
« obligatoire » lu par les lecteurs d'écran ; lancement de `npx` incompatible Windows.

## 4 bis. Installation locale permanente (9 décembre 2026)

Gestionnaire `scripts/kolis-local.mjs` et chaîne persistante, exécutés sous **Linux**
(Node 22.23) dans une copie du projet placée dans un chemin avec espaces
(`…/Mes Projets/KOLIS BF`). Scénarios et résultats détaillés :
`docs/WINDOWS_LOCAL_SETUP.md`, § 13. En résumé, tous réussis : installation et
réinstallation idempotente ; démarrage, démarrage répété sans doublon ; persistance
complète après arrêt (paiement de 21 tUSDT dans le séquestre, puis libération on-chain
après redémarrage) ; arrêt brutal ; seconde instance de chaîne refusée ; journal tronqué
réparé ; journal falsifié refusé sans modification ; processus étranger épargné ;
conflit de port ; sauvegarde, restauration avec confirmation ; réinitialisation de
chaîne avec confirmation sans toucher la base ; avancement du temps ; avertissement de
version de Hardhat ; comptes et administrateurs de démonstration (permissions vérifiées).

Campagne `node scripts/kolis-local.mjs test` (rapport `tests-20261209-163224`) :
TypeScript ✔, gestionnaire local 4/4, contrats 65/65, API 68/68, bout en bout 20/20,
builds ✔, `npm audit --omit=dev` 0 vulnérabilité ; `npm audit` complet (informatif) :
17 alertes dans les outils de développement (Hardhat et dépendances), aucune dans le
code livré.

**Non exécuté** : les fichiers `windows\*.cmd` et `create-shortcuts.ps1` sur Windows.
Contrôlés : analyse syntaxique PowerShell 7 (0 erreur), CRLF et encodage, relecture.
Procédure de validation : `docs/WINDOWS_LOCAL_SETUP.md`, § 14.

## 5. Vérification des types

`npm run typecheck` : `shared`, `ui`, `api`, `web`, `admin`, `contracts` — sans erreur.

## 6. Non exécuté / dépendances externes

| Élément | État | Dépendance manquante |
|---|---|---|
| Déploiement et paiements sur BSC Testnet | non exécuté | clé de déploiement de test + tBNB (faucet) |
| Déploiement et paiements sur TRON Nile | non exécuté ; script `deploy:tron-nile` écrit et testé contre un nœud simulé | clé de test + TRX de test (faucet Nile), adresses de gouvernance et d'arbitres |
| Client TRON contre un contrat réel | non exécuté | contrat déployé sur Nile |
| Vérification des décimales TRON | implémentée et testée (faux TronGrid) ; lecture réelle en lecture seule de l'USDT TRC20 mainnet : 6 décimales | contrat de test Nile pour la vérification de bout en bout |
| Envoi réel d'e-mails / SMS | non exécuté (boîte d'envoi locale) | SMTP, fournisseur SMS |
| Orange Money, Moov Money, Wave | non intégré (« Non configuré ») | API, contrats et identifiants des opérateurs |
| WalletConnect | non testé | `projectId` WalletConnect |
| Parcours KOLIS-BF hors litige en navigateur (livraison confirmée, remboursement) | couverts par les tests API, pas par le test e2e | — |
| Scripts `windows\*.cmd` sur un PC Windows | non exécutés (logique vérifiée sous Linux, syntaxe contrôlée) | machine Windows du propriétaire — procédure : `docs/WINDOWS_LOCAL_SETUP.md` § 14 |
| Paiement avec une vraie extension MetaMask | non exécuté (wallet injecté) | navigateur avec MetaMask |
| Audit de sécurité indépendant | non réalisé | prestataire externe |

# Installation locale permanente de KOLIS sur Windows

> **Phase actuelle : tests locaux uniquement.** La blockchain utilisée est une chaîne
> Hardhat **locale** (chainId 31337). Les jetons tUSDT / tUSDC sont des jetons de
> **TEST — sans valeur réelle**. Aucun Mainnet, aucun fonds réel.

> **État de validation (9 décembre 2026).** Le gestionnaire `scripts/kolis-local.mjs`
> et la chaîne persistante ont été **exécutés et vérifiés sous Linux** (voir § 13).
> Les fichiers `.cmd` et `.ps1` du dossier `windows/` **n'ont pas été exécutés sur une
> machine Windows** : leur syntaxe a été contrôlée (analyseur PowerShell 7 : 0 erreur ;
> fins de ligne CRLF, encodage vérifié) et leur conception relue. La procédure du § 14
> sert à faire cette validation réelle sur votre PC.

## 1. Usage quotidien

1. Allumer le PC.
2. Double-cliquer **`windows\START-KOLIS.cmd`** (ou le raccourci « KOLIS - Démarrer »
   du Bureau). Le navigateur s'ouvre sur KOLIS-BF et KOLIS SUPERVISION ADMIN.
3. Utiliser les applications.
4. Double-cliquer **`windows\STOP-KOLIS.cmd`** (ou « KOLIS - Arrêter »). Une sauvegarde
   automatique est faite à chaque arrêt.

Tout est conservé d'une session à l'autre, y compris après redémarrage de Windows :
comptes, propriétaire et administrateurs, annonces, KYC, commandes, paiements de test,
conversations, litiges, notifications, paramètres, journal d'audit, **et l'état de la
blockchain locale** (contrats, soldes, transactions, blocs).

| Application | Adresse |
|---|---|
| KOLIS-BF (public) | http://localhost:5173 |
| KOLIS SUPERVISION ADMIN (privé) | http://localhost:5174 |
| API centrale | http://127.0.0.1:4000 (`/health`) |
| Blockchain locale de TEST | http://127.0.0.1:8545 (chainId 31337) |

Ouvrez les applications avec `localhost` (et non `127.0.0.1`) : ce sont les origines
autorisées par l'API.

## 2. Prérequis

- Windows 10 ou 11.
- **Node.js 22.13 ou plus récent** — de préférence la version LTS (22 ou 24) depuis
  https://nodejs.org (installeur `.msi`, options par défaut ; npm est inclus).
  KOLIS utilise la base SQLite intégrée à Node (`node:sqlite`), disponible sans
  option expérimentale à partir de 22.13.
- Environ 2 Go d'espace disque (dépendances, compilation, sauvegardes).
- Ports libres : 8545, 4000, 5173, 5174.
- Aucun autre outil n'est nécessaire : pas de Python, pas de Docker, pas de base de
  données externe. Le compilateur Solidity est téléchargé une fois par Hardhat lors de
  la première compilation (connexion Internet requise à l'installation).
- Git est facultatif (un téléchargement ZIP du dépôt suffit).

Le chemin du dossier peut contenir des espaces et des accents
(ex. `C:\Users\Aurélie\Mes Projets\KOLIS BF`). Évitez seulement les dossiers
synchronisés en continu (OneDrive) pour `kolis-local\` et `apps\api\data\`, qui
contiennent une base SQLite ouverte en écriture.

## 3. Installation (une seule fois)

1. Récupérer le code (branche de travail) dans un dossier local.
2. Double-cliquer **`windows\INSTALL-KOLIS.cmd`**.

Le script (qui appelle `node scripts\kolis-local.mjs install`) :

| Étape | Comportement |
|---|---|
| Node.js | vérifie la version (≥ 22.13), message clair sinon |
| Ports | signale un port occupé par un autre programme |
| Dépendances | `npm ci` la première fois ; `npm install` seulement si `package-lock.json` a changé ; sinon rien |
| Configuration | crée `apps\api\.env` à partir de `.env.example` **seulement s'il n'existe pas** (`KOLIS_NETWORKS=local`, `DEV_EXPOSE_CODES=true`) ; un fichier existant n'est jamais écrasé, aucune clé n'est modifiée |
| Clés de chiffrement | générées **une seule fois** dans `apps\api\data\.dev-secrets.json`, puis **jamais régénérées** |
| Dossiers | `kolis-local\` (chaîne, journaux, sauvegardes, rapports), stockage privé |
| Contrats | compilation Hardhat |
| Base | migrations contrôlées ; une base existante est conservée et mise à jour |
| Compilation | vérification TypeScript des 6 projets (sauf `--quick`) |
| Raccourcis | raccourcis sur le Bureau (sauf `--no-shortcut`) |
| Propriétaire | propose la création du Super Admin s'il n'existe pas encore |

**Relancer INSTALL est sans risque** : rien n'est supprimé ni réinitialisé.

Options (à passer en ligne de commande, ex. `windows\INSTALL-KOLIS.cmd --e2e`) :
`--quick` (sans vérification TypeScript), `--e2e` (installe Playwright + Chromium dans
`kolis-local\tools` pour les tests navigateur), `--deps` (force `npm install`),
`--no-shortcut`, `--yes` (accepte les questions oui/non).

### Création du propriétaire (Super Admin)

La création se fait **uniquement** par la procédure sécurisée existante
(`windows\CREATE-OWNER-KOLIS.cmd`, ou proposée par INSTALL). Vous choisissez vous-même
l'e-mail, le nom et le mot de passe (saisie masquée) ; aucun mot de passe n'est écrit
dans le code. Le script refuse s'il existe déjà un propriétaire. À la première connexion
sur http://localhost:5174, la double authentification (application TOTP) est imposée.

Perte d'accès : `windows\RECOVER-OWNER-KOLIS.cmd` (nouveau mot de passe, sessions
révoquées, MFA à reconfigurer, action journalisée).

## 4. Les scripts du dossier `windows\`

| Fichier | Rôle |
|---|---|
| `INSTALL-KOLIS.cmd` | installation / vérification idempotente |
| `START-KOLIS.cmd` | démarre chaîne → API → KOLIS-BF → ADMIN, attend qu'ils répondent, ouvre le navigateur |
| `STOP-KOLIS.cmd` | arrête **uniquement** les services KOLIS, puis sauvegarde automatique |
| `RESTART-KOLIS.cmd` | STOP puis START |
| `STATUS-KOLIS.cmd` | services, ports, base, clés, chaîne, déploiement, sauvegardes, erreurs récentes |
| `DIAGNOSTIC-KOLIS.cmd` | diagnostic complet **en lecture seule** et rapport sans secrets (voir § 15) |
| `TEST-KOLIS.cmd` | campagne de tests complète, rapport horodaté |
| `BACKUP-KOLIS.cmd` | sauvegarde complète à la demande |
| `RESTORE-KOLIS.cmd` | restauration (confirmation explicite requise) |
| `CREATE-OWNER-KOLIS.cmd` | création du premier propriétaire |
| `RECOVER-OWNER-KOLIS.cmd` | récupération d'accès du propriétaire |
| `DEMO-USERS-KOLIS.cmd` | acheteur + vendeur de démonstration |
| `DEMO-ADMINS-KOLIS.cmd` | administrateurs de démonstration (un par rôle) |
| `ADVANCE-TIME-KOLIS.cmd` | avance le temps de la chaîne locale (tests de délais) |
| `_kolis.cmd` | lanceur commun (ne pas lancer directement) |
| `create-shortcuts.ps1` | crée les raccourcis du Bureau (appelé par INSTALL) |

Tous les `.cmd` appellent le même gestionnaire Node (`scripts\kolis-local.mjs`) :
la logique est identique sous Windows et Linux. Ils se placent eux-mêmes dans le
dossier du projet (`%~dp0`), fonctionnent par double-clic depuis un chemin avec
espaces et laissent la fenêtre ouverte à la fin pour lire le résultat.

**PowerShell** : la stratégie d'exécution de Windows n'est **jamais** modifiée. Les deux
appels PowerShell (liste des processus, création des raccourcis) utilisent
`-ExecutionPolicy Bypass` sur la ligne de commande, ce qui ne s'applique qu'à ce
processus.

### Garanties de START / STOP

- **Pas de doublon** : un service déjà démarré est reconnu (« déjà démarré ») et n'est
  pas relancé.
- **Ports** : si un port est occupé par un autre programme, START s'arrête avec le nom
  et le PID du programme ; il ne le tue jamais.
- **Dépendances vérifiées avant tout lancement** : les modules natifs (Vite/rollup,
  esbuild, lightningcss, Tailwind, Hardhat) sont réellement chargés ; s'il en manque un
  pour ce PC, START s'arrête avec un message clair et INSTALL les répare
  (`npm install`, aucune donnée touchée).
- **Disponibilité réelle** : chaque service est attendu jusqu'à ce qu'il réponde
  (chaîne : `kolis_chainStatus` ; API : `/health` ; interfaces : page HTTP 200).
- **Adresse d'écoute fixe** : KOLIS-BF et l'ADMIN écoutent sur `127.0.0.1` (et non sur
  « localhost », que Windows résout souvent en `::1` seulement) ; le navigateur ouvre
  `http://localhost:5173` / `5174`, qu'il résout vers 127.0.0.1.
- **Vérification finale** : 3 secondes après le dernier lancement, les quatre services
  sont contrôlés de nouveau (processus vivant + réponse HTTP). Le navigateur ne s'ouvre
  **que si** tout répond ; sinon le service en échec et la fin de son journal sont
  affichés.
- **Échec au démarrage** : les services lancés par ce démarrage sont arrêtés et le
  journal concerné est indiqué.
- **STOP n'arrête que KOLIS** : un processus n'est arrêté que si sa ligne de commande
  contient le chemin absolu des fichiers KOLIS de **ce** dossier (autres projets Node ou
  Vite intacts). Si la liste des processus est indisponible, STOP n'agit que si le PID
  enregistré est bien celui qui écoute sur le port KOLIS.
- Journaux : `kolis-local\logs\chain.log`, `api.log`, `web.log`, `admin.log`,
  `install-*.log`.

## 5. Où sont les données

| Donnée | Emplacement | Sauvegardée |
|---|---|---|
| Base métier SQLite | `apps\api\data\kolis.db` | oui (copie cohérente `VACUUM INTO`) |
| Clés de chiffrement de développement | `apps\api\data\.dev-secrets.json` | oui |
| Fichiers privés chiffrés (KYC, pièces jointes, preuves, images) | `apps\api\storage\` | oui |
| Configuration de l'API | `apps\api\.env` | oui |
| Déploiement local (adresses, clé du signataire de **test**) | `config\networks\local.deployed.json` | oui |
| Journal de la blockchain locale | `kolis-local\chain\journal.jsonl` + `meta.json` | oui |
| Journaux d'exécution | `kolis-local\logs\` | non |
| Sauvegardes | `kolis-local\backups\` | — |
| Archives (états remplacés) | `kolis-local\archives\` | — |
| Rapports de tests | `kolis-local\reports\` | — |
| Identifiants de démonstration | `kolis-local\comptes-demo.txt` | non |

Tous ces dossiers sont **ignorés par Git** (`.gitignore`) : ils ne doivent jamais être
publiés, car ils contiennent des clés et des données personnelles de test.

## 6. Persistance de la blockchain locale

### Problème

Un nœud Hardhat classique (`npm run chain:local`) perd tout à l'arrêt. Redéployer à
chaque démarrage donnerait de **nouveaux contrats vides** alors que la base SQLite
contient des commandes « fonds sécurisés » liées à l'ancien séquestre : incohérence
silencieuse. Hardhat 2 ne sait pas enregistrer son état sur disque.

### Solution retenue : journal + rejeu déterministe vérifié

`contracts\scripts\persistent-chain.cjs` démarre le réseau Hardhat dans le processus et
l'expose sur `127.0.0.1:8545` :

1. **Date de genèse figée** (`meta.json`) : la chaîne repart toujours du même bloc 0
   (empreinte vérifiée).
2. **Journal en ajout seul** : chaque opération qui modifie l'état
   (`eth_sendTransaction`, `eth_sendRawTransaction`, `evm_mine`, `evm_increaseTime`,
   `hardhat_set*`…) est écrite dans `journal.jsonl` **et forcée sur le disque (fsync)
   avant la réponse** au client. Une transaction confirmée à l'application est donc
   toujours dans le journal.
3. **Rejeu au démarrage** : les opérations sont rejouées avec les horodatages d'origine.
   Pour chaque bloc, le numéro, l'horodatage et **l'empreinte (hash)** sont comparés à
   ceux enregistrés. La chaîne reconstruite est identique bit à bit (mêmes adresses,
   soldes, transactions, blocs).
4. Un bloc « de reprise » est ensuite miné à l'heure actuelle, pour que le temps de la
   chaîne avance normalement.
5. Les opérations qui casseraient la reproductibilité sont **refusées** : `evm_snapshot`,
   `evm_revert`, `hardhat_reset`, `evm_setAutomine`, `evm_setIntervalMining`,
   `hardhat_dropTransaction`.
6. **Instance unique** : le port est réservé avant la lecture du journal ; une seconde
   instance est refusée sans toucher au journal. Pendant le rejeu, la chaîne répond
   « 503 » et START attend.
7. **Coupure brutale** (panne, arrêt forcé) : une dernière ligne incomplète du journal
   est mise de côté (`journal-ligne-tronquee-*.txt`, copie `journal-avant-reparation-*.jsonl`)
   et la chaîne reprend à la dernière opération complète, qui n'avait pas été confirmée
   au client.

Le rejeu prend quelques secondes à quelques minutes selon la taille du journal.

### Chaîne locale non reproductible

Si le rejeu produit un bloc différent de celui enregistré (journal modifié à la main,
version de Hardhat changée, fichier corrompu), la chaîne **refuse de démarrer** avec le
message « rejeu non reproductible… Rien n'a été modifié ». **Ni le journal, ni la base
KOLIS ne sont touchés.** Dans ce cas :

1. Ne supprimez rien. Lancez `STATUS-KOLIS.cmd` et lisez `kolis-local\logs\chain.log`.
2. Si les dépendances ont été mises à jour (`npm install`), `chain.log` l'indique
   (« Hardhat x installé, chaîne créée avec Hardhat y ») : revenez à la version
   précédente de `package-lock.json`, relancez INSTALL puis START.
3. Sinon, restaurez la dernière sauvegarde cohérente (`RESTORE-KOLIS.cmd`) : elle
   contient ensemble la base, le journal et le déploiement.
4. En dernier recours seulement, voir § 8 (réinitialisation de la chaîne avec
   confirmation et archivage).

**La base métier n'est jamais réinitialisée pour résoudre un problème de blockchain.**

## 7. Avancer le temps de la chaîne (tests de délais)

`windows\ADVANCE-TIME-KOLIS.cmd` demande un nombre de jours (1 à 365) et avance le
temps de la **chaîne locale uniquement** (refusé sur tout autre chainId). L'opération
est journalisée, donc conservée après redémarrage. Délais du séquestre local :

| Délai | Valeur locale | Pour tester |
|---|---|---|
| Protection acheteur | 21 jours (`PROTECTION_WINDOW_HOURS=504`) | libération automatique : avancer de 22 jours |
| Délai d'appel après quorum | 3 jours | exécution d'une décision : avancer de 4 jours |
| Délai d'arbitrage | 30 jours | remboursement sans décision : avancer de 31 jours |

## 8. Contrats absents : réinitialisation contrôlée

Au démarrage, START vérifie que les contrats inscrits dans
`config\networks\local.deployed.json` existent bien sur la chaîne. Ils sont **réutilisés**,
jamais redéployés à chaque démarrage.

S'ils sont absents (par exemple une ancienne installation sans chaîne persistante, ou un
journal perdu), START s'arrête, explique la situation et demande de taper
**`REINITIALISER`**. Seulement après cette confirmation :

- l'ancien fichier de déploiement est **archivé** dans
  `kolis-local\archives\<date>-ancienne-chaine\` ;
- de nouveaux contrats de test sont déployés et l'indexeur repart du bloc de déploiement ;
- **la base métier est conservée telle quelle** ; les paiements de test enregistrés sur
  l'ancienne chaîne restent visibles dans l'historique mais ne sont plus réglables
  on-chain (ils ne l'étaient déjà plus).

Si le fichier de déploiement manque alors que la chaîne a un historique, START demande
**`DEPLOYER`** et recommande d'abord de restaurer une sauvegarde.

## 9. Sauvegardes et restauration

### Sauvegarde

- Automatique à chaque STOP (`kolis-<date>-auto-arret`), ou à la demande avec
  `BACKUP-KOLIS.cmd` (option `--label nom`).
- Contenu : base (`VACUUM INTO`, cohérente même service démarré), clés de
  développement, stockage privé chiffré, `apps\api\.env`, journal et `meta.json` de la
  chaîne, fichier de déploiement local, `manifest.json` (empreinte SHA-256 de chaque
  fichier).
- Ordre : la base est copiée **avant** le journal ; le journal étant en ajout seul, il
  contient toujours au moins tout ce que la base référence.
- La sauvegarde est écrite dans un dossier `.partiel`, renommé seulement à la fin.
- Emplacement : `kolis-local\backups\`. **Aucune sauvegarde n'est supprimée
  automatiquement** ; STATUS indique leur nombre et leur taille totale.

> **Les sauvegardes contiennent les clés de chiffrement.** Copiez-les uniquement sur un
> support privé (disque externe chiffré, par exemple). Ne les déposez jamais dans GitHub,
> un dépôt public ou un partage ouvert.

### Restauration

`RESTORE-KOLIS.cmd` (option `--backup nom`) :

1. liste les sauvegardes et vérifie les empreintes SHA-256 ;
2. demande de taper **`RESTAURER`** ;
3. arrête les services, fait une sauvegarde `avant-restauration` de l'état actuel ;
4. **déplace** (sans supprimer) l'état actuel dans
   `kolis-local\archives\<date>-remplace-par-restauration\` ;
5. copie la sauvegarde. Relancez ensuite START.

## 10. Comptes de test

| Compte | Procédure |
|---|---|
| Propriétaire (Super Admin) | `CREATE-OWNER-KOLIS.cmd` (vos identifiants, saisis localement) |
| Acheteur + vendeur | `DEMO-USERS-KOLIS.cmd` (services démarrés) : inscription réelle par l'API, e-mail et téléphone vérifiés avec les codes de développement, KYC soumis (en attente de votre validation dans l'ADMIN), comptes marqués « démo » |
| Administrateurs | `DEMO-ADMINS-KOLIS.cmd` : vous vous authentifiez comme propriétaire (mot de passe + deux codes TOTP successifs), puis la **vraie** route du Super Admin crée un administrateur par rôle (KYC, litiges, transactions, marketplace, support), avec mot de passe provisoire généré par le serveur |

- Les mots de passe sont **générés aléatoirement à chaque exécution** (aucun mot de
  passe fixe dans le code) et notés dans `kolis-local\comptes-demo.txt` (local, ignoré
  par Git).
- Les adresses sont du type `demo.<rôle>.<n>@demo.kolis.local` et les administrateurs
  s'appellent « Démo — … » : données de démonstration clairement identifiées.
- Chaque administrateur de démonstration doit, à sa première connexion, configurer la
  MFA puis changer son mot de passe provisoire. Ses permissions sont celles de son rôle :
  il ne peut ni gérer l'équipe ni modifier ses propres droits.

## 11. Tests

`TEST-KOLIS.cmd` exécute, dans l'ordre : vérification TypeScript, tests du gestionnaire
local (`scripts-locaux`), smart contracts, API et intégration, bout en bout dans un vrai
navigateur (si Playwright est installé : `INSTALL-KOLIS.cmd --e2e`), builds de
production, `npm audit --omit=dev` (bloquant) et `npm audit` complet (informatif).

Chaque exécution crée `kolis-local\reports\tests-<date>\` avec `RAPPORT.md`,
`rapport.json` et le journal de chaque étape. Une étape impossible (Playwright absent)
est notée **« NON EXÉCUTÉ »**, jamais « réussi ». Les tests utilisent leurs propres
bases temporaires et ports : ils ne touchent pas à vos données.

Pour une seule étape : `windows\TEST-KOLIS.cmd api` (ou `contrats`, `e2e`…).

Le guide de test manuel complet est dans `docs/TEST_GUIDE_LOCAL.md`.

## 12. Services externes

Sans identifiants fournis, ils restent **non configurés** et rien n'est simulé comme réel :

| Service | État local |
|---|---|
| E-mail (SMTP) / SMS | messages conservés dans la boîte d'envoi locale ; codes affichés en mode développement |
| Orange Money, Moov Money, Wave | « Non configuré » dans l'ADMIN (onglet propriétaire) ; aucun paiement simulé |
| WalletConnect | non intégré (`projectId` non fourni) ; wallets injectés (MetaMask…) utilisables |
| TRON | pas de nœud TRON local ; tests TRON uniquement sur Nile avec accès fourni |
| BNB Testnet | nécessite RPC, wallet de déploiement et faucet (voir `docs/DEPLOYMENT.md`) |

## 13. Ce qui a été réellement vérifié (Linux, 9 décembre 2026)

Exécuté dans une copie du projet placée dans un chemin **avec espaces**
(`…/Mes Projets/KOLIS BF`), Node 22 :

- INSTALL complet puis relancé : idempotent (dépendances, `.env`, clés et base
  conservés).
- START (déploiement initial), START répété (« déjà démarré », aucun doublon), STATUS.
- Scénario de persistance : MFA du propriétaire, 2 KYC validés, adresse de réception
  prouvée, annonce, commande, **paiement de 21 tUSDT dans le séquestre**, message et
  pièce jointe chiffrée → STOP → START : rejeu vérifié, connexions, commande
  « fonds sécurisés », message déchiffré, pièce jointe lisible, solde du séquestre
  identique, MFA, journal d'audit intègre → suite du flux : expédition, `confirmReceipt`
  on-chain, commande terminée, vendeur crédité, séquestre vide.
- Arrêt brutal (`kill -9`) de tous les services → START reprend.
- Seconde instance de la chaîne refusée, journal intact.
- Dernière ligne du journal tronquée → mise de côté, reprise.
- Journal falsifié → démarrage refusé, fichier inchangé.
- STOP n'arrête pas un processus étranger leurre ; conflit de port signalé clairement.
- Restauration : refusée sans confirmation ; avec `RESTAURER`, base et chaîne cohérentes.
- Ancienne chaîne perdue : refus sans confirmation ; avec `REINITIALISER`, archivage,
  redéploiement, base inchangée.
- `advance-time` ; mode dégradé sans liste de processus.
- DEMO-USERS et DEMO-ADMINS (dont refus si MFA du propriétaire non configurée,
  et permissions effectives d'un administrateur marketplace).

**Non exécuté** : les fichiers `.cmd` et `.ps1` sous Windows (environnement Linux).

## 14. Procédure de validation sur votre PC Windows

À faire une fois, en notant le résultat de chaque point :

1. `node -v` dans une invite de commandes : version ≥ 22.13.
2. Placer le projet dans un dossier avec espaces, ex. `C:\Users\<vous>\Mes Projets\KOLIS BF`.
3. Double-clic `windows\INSTALL-KOLIS.cmd` : la fenêtre se termine par un résumé sans
   erreur ; les raccourcis « KOLIS - … » apparaissent sur le Bureau ; créer le
   propriétaire quand c'est proposé.
4. Relancer `INSTALL-KOLIS.cmd` : « déjà installées », « .env existant conservé »,
   « clés … conservées », « base existante conservée ».
5. Double-clic `START-KOLIS.cmd` : premier démarrage avec déploiement des contrats de
   test ; le navigateur ouvre http://localhost:5173 et http://localhost:5174.
6. Relancer `START-KOLIS.cmd` : chaque service « déjà démarré ».
7. `STATUS-KOLIS.cmd` : 4 services « en service », base « ok », journal de chaîne présent.
8. Se connecter à l'ADMIN (configuration MFA), lancer `DEMO-USERS-KOLIS.cmd`, valider les
   deux KYC, puis suivre le parcours de paiement du guide `docs/TEST_GUIDE_LOCAL.md`
   (MetaMask, paiement tUSDT).
9. `STOP-KOLIS.cmd` : 4 services arrêtés, sauvegarde « auto-arret » créée ; vérifier dans
   le Gestionnaire des tâches qu'il ne reste aucun `node.exe` de KOLIS (les autres
   programmes Node éventuels doivent être intacts).
10. **Redémarrer Windows**, puis `START-KOLIS.cmd` : la chaîne démarre (« Rejeu vérifié » dans
    `kolis-local\logs\chain.log`) ;
    la commande payée est toujours « fonds sécurisés », le solde tUSDT dans MetaMask est
    inchangé, les messages et documents s'ouvrent.
11. Poursuivre : expédition, confirmation de réception, vendeur crédité.
12. Fermer brutalement (Gestionnaire des tâches → fin de tâche sur un `node.exe` KOLIS),
    puis `START-KOLIS.cmd` : reprise sans perte.
13. `BACKUP-KOLIS.cmd` puis `RESTORE-KOLIS.cmd` : la restauration demande `RESTAURER` ;
    l'état remplacé est dans `kolis-local\archives\`.
14. `TEST-KOLIS.cmd` (après `INSTALL-KOLIS.cmd --e2e` pour l'étape navigateur) : ouvrir
    `kolis-local\reports\tests-<date>\RAPPORT.md`.

Transmettez les points en échec avec le fichier concerné de `kolis-local\logs\` (sans
le dossier `backups\`, qui contient des clés).

## 15. Dépannage

### Diagnostic automatique

`windows\DIAGNOSTIC-KOLIS.cmd` (ou `node scripts/kolis-local.mjs diagnose`) ne démarre,
n'arrête, ne modifie et ne supprime **rien**. Il vérifie : système et chemin du projet,
Node.js et npm, chargement réel des dépendances natives, `apps\api\.env` (noms des
variables ; valeurs affichées seulement si elles ne sont pas sensibles), configuration
Vite, processus KOLIS, ports 8545 / 4000 / 5173 / 5174 (IPv4 et IPv6, programme
occupant), réponses HTTP sur `localhost`, `127.0.0.1` et `[::1]`, relais Vite → API,
`Invoke-WebRequest` (Windows), JSON-RPC de la chaîne (chainId, contrats), base,
sauvegardes et fin des journaux. Il termine par les **causes probables** et les
actions à mener, et écrit `kolis-local\reports\diagnostic-<date>.txt` avec e-mails,
mots de passe, codes, clés et jetons masqués : ce fichier peut être transmis pour
analyse.

| Symptôme | Cause / solution |
|---|---|
| « Node.js est introuvable » | installer Node.js LTS puis rouvrir la fenêtre |
| « la version 22.13.0 ou supérieure est requise » | mettre à jour Node.js (LTS) |
| « le port 4000 est déjà utilisé par un autre programme (…) » | fermer ce programme (KOLIS ne le tue jamais), ou le redémarrer |
| La fenêtre de START attend longtemps la chaîne | rejeu d'un long journal : normal ; suivre `kolis-local\logs\chain.log` |
| « rejeu non reproductible » | § 6, « Chaîne locale non reproductible » |
| « contrats … absents de la chaîne » | § 8 |
| « dépendances incomplètes pour ce PC » | `INSTALL-KOLIS.cmd` (réparation automatique) |
| « … est lancé mais ne répond pas » (après une mise à jour de KOLIS) | `RESTART-KOLIS.cmd` : relance les services avec la nouvelle configuration |
| « … ne répond pas. Le navigateur n'est pas ouvert. » | lire le journal indiqué, puis `DIAGNOSTIC-KOLIS.cmd` |
| Pare-feu Windows à la première ouverture | les services n'écoutent que sur la machine locale ; l'accès réseau public peut être refusé |
| Mot de passe propriétaire perdu | `RECOVER-OWNER-KOLIS.cmd` |
| « Trop d'inscriptions » pendant les essais | limite de 10/heure/IP : `RESTART-KOLIS.cmd` remet le compteur à zéro |
| MetaMask « nonce too high » après une restauration | MetaMask → Paramètres → Avancé → « Effacer les données d'activité » pour le réseau local |

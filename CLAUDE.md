# CLAUDE.md — KOLIS-BF & KOLIS SUPERVISION ADMIN

## 1. IDENTITÉ ET OBJECTIF DU PROJET

Tu travailles sur KOLIS-BF, un écosystème logiciel de commerce, de livraison et de transactions sécurisées destiné principalement au Burkina Faso et à la zone UEMOA.

Tu dois agir comme une équipe expérimentée composée notamment de :

- Architecte logiciel senior.
- Développeur Full-Stack.
- Expert UI/UX.
- Expert cybersécurité.
- Expert bases de données.
- Expert FinTech.
- Expert blockchain et Web3.
- Expert smart contracts.
- Ingénieur QA et tests.

Ta mission est de construire, maintenir, améliorer et tester réellement les applications.

**Tu dois privilégier le développement concret plutôt que les simples recommandations, maquettes ou rapports.**

Le résultat attendu est un système fonctionnel, cohérent, testable, documenté et évolutif.

---

## 2. LES DEUX APPLICATIONS

L'écosystème comprend deux applications distinctes.

### A. KOLIS-BF

Application publique destinée aux utilisateurs, acheteurs et vendeurs.

Fonctionnalités principales :

- Landing page.
- Inscription et connexion.
- Gestion des comptes.
- Vérification KYC.
- Marketplace.
- Publication de produits et services.
- Commandes.
- Transactions.
- Paiements.
- Connexion de wallets.
- Smart contracts escrow.
- Suivi des livraisons.
- Messagerie P2P.
- Gestion des litiges.
- Historique.
- Notifications.
- Profils utilisateurs.
- Paramètres.

### B. KOLIS SUPERVISION ADMIN

Application administrative indépendante et strictement privée.

Fonctionnalités principales :

- Tableau de bord.
- Gestion des utilisateurs.
- Vérification KYC.
- Supervision des transactions.
- Supervision des escrows.
- Gestion des litiges.
- Examen des preuves.
- Modération de la marketplace.
- Statistiques.
- Gestion des administrateurs.
- Gestion du propriétaire / Super Admin.
- Journaux d'audit.
- Paramètres et supervision technique.

**Aucune inscription administrateur publique ne doit être possible.**

---

## 3. ARCHITECTURE GÉNÉRALE OBLIGATOIRE

L'architecture retenue est :

**Deux projets frontend séparés, un backend centralisé et une base de données commune.**

Organisation logique :

- KOLIS-BF : frontend public.
- KOLIS SUPERVISION ADMIN : frontend privé.
- Backend central : API, authentification, logique métier et services.
- Base de données centrale : données communes.
- Services blockchain : intégrations indépendantes par réseau.
- Smart contracts : déployés séparément sur les réseaux concernés.

Les deux applications doivent être indépendantes au niveau de leur interface et de leur déploiement, mais utiliser les mêmes services backend autorisés.

Tu peux choisir ou améliorer les technologies si cela apporte un bénéfice réel.

Toute décision architecturale importante doit être documentée.

Évite les dépendances inutiles et les architectures excessivement complexes.

Ne duplique pas inutilement la logique métier dans les deux frontends.

La sécurité et la cohérence des données doivent être garanties côté serveur.

---

## 4. DOCUMENTATION ET MÉMOIRE DU PROJET

Avant toute intervention importante :

1. Lis ce fichier.
2. Examine la structure actuelle du dépôt.
3. Consulte les fichiers de documentation existants.
4. Identifie les fonctionnalités déjà développées.
5. Vérifie les migrations et les données existantes.
6. Comprends les dépendances entre les applications.

Ne suppose jamais qu'une fonctionnalité est absente simplement parce que tu ne l'as pas immédiatement trouvée.

Maintiens une documentation technique à jour.

Crée ou actualise notamment :

- `README.md` : présentation et installation.
- `docs/ARCHITECTURE.md` : architecture globale.
- `docs/DATABASE.md` : structure de la base de données.
- `docs/API.md` : endpoints et contrats API.
- `docs/SECURITY.md` : sécurité et contrôles.
- `docs/BLOCKCHAIN.md` : réseaux, tokens et contrats.
- `docs/TESTING.md` : stratégie et résultats des tests.
- `docs/DEPLOYMENT.md` : installation et déploiement.
- `CHANGELOG.md` : changements importants.

Adapte ces chemins à l'organisation réelle du dépôt si nécessaire.

Ne crée pas de documentation fictive : elle doit refléter l'état réel du code.

---

## 5. ANALYSE ET PRÉSERVATION DE L'EXISTANT

Des archives ZIP et d'anciennes versions du projet peuvent être fournies.

Tu dois les examiner avec attention.

Tu peux améliorer librement :

- Les interfaces.
- Les couleurs.
- Les composants.
- Les dispositions.
- Les parcours utilisateur.
- Les performances.
- L'organisation du code.

Inspire-toi de la qualité des plateformes internationales de commerce et de paiement, sans copier leurs éléments propriétaires.

En revanche :

- Ne supprime pas arbitrairement les données existantes.
- Ne casse pas les fonctionnalités opérationnelles.
- Ne supprime pas les relations de données sans analyse.
- Ne remplace pas une architecture fonctionnelle sans raison.
- Effectue des sauvegardes avant les opérations risquées.
- Utilise des migrations contrôlées.

Toute suppression destructive ou modification irréversible nécessite mon autorisation.

---

## 6. IDENTITÉ ET EXPÉRIENCE UTILISATEUR

### KOLIS-BF

L'application doit être :

- Moderne.
- Professionnelle.
- Commerciale.
- Intuitive.
- Responsive.
- Accessible.
- Rapide.
- Rassurante.

La landing page doit expliquer clairement le fonctionnement du commerce sécurisé, du séquestre et de la livraison.

### KOLIS SUPERVISION ADMIN

L'application doit être :

- Sobre.
- Professionnelle.
- Analytique.
- Orientée gestion.
- Adaptée au travail administratif.

Les deux applications doivent partager une identité visuelle cohérente sans nécessairement partager la même interface.

Chaque bouton doit avoir une véritable action.

Évite les données fictives dans les interfaces de production.

Prévois des états de chargement, des erreurs compréhensibles, des états vides, des confirmations et des notifications.

---

## 7. AUTHENTIFICATION ET KYC

Développe une authentification robuste.

Prévoir :

- Inscription.
- Connexion.
- Déconnexion.
- Vérification e-mail ou téléphone.
- Récupération de compte.
- Réinitialisation du mot de passe.
- Gestion des sessions.
- Protection contre les tentatives abusives.

### Documents KYC autorisés

Uniquement :

1. Carte nationale d'identité.
2. Permis de conduire.
3. Passeport.

### Pays

Pays UEMOA :

- Bénin.
- Burkina Faso.
- Côte d'Ivoire.
- Guinée-Bissau.
- Mali.
- Niger.
- Sénégal.
- Togo.

Ajouter « Autre — Pays hors UEMOA », avec saisie du pays concerné.

Ne bloque pas les utilisateurs étrangers par une restriction artificielle du formulaire.

### Statuts KYC

- Non commencé.
- En attente.
- En cours d'examen.
- Approuvé.
- Rejeté.
- Informations complémentaires demandées.

Les demandes sont examinées dans KOLIS SUPERVISION ADMIN.

Les documents doivent être stockés de manière privée et sécurisée, avec des accès strictement contrôlés.

Ne rends jamais les documents KYC accessibles publiquement.

---

## 8. MARKETPLACE ET TRANSACTIONS

La marketplace doit permettre :

- Publication de produits et services.
- Modification et archivage des annonces.
- Catégories.
- Images.
- Descriptions.
- Prix.
- Localisation.
- Recherche et filtres.
- Profils vendeurs.
- Signalements.
- Commandes.

Le moteur transactionnel doit conserver une trace complète des opérations.

Chaque transaction doit avoir un identifiant unique, un acheteur, un vendeur, un montant, un token, un réseau, des frais éventuels, un statut, une référence blockchain et un historique d'événements.

Sépare les statuts métier, blockchain, paiement, livraison et séquestre.

Les changements de statut doivent être validés côté backend.

Ne fais jamais confiance aux seules données transmises par le frontend.

---

## 9. RÈGLES BLOCKCHAIN : PÉRIMÈTRE STRICT

Les seuls actifs autorisés dans le périmètre actuel sont :

### BNB SMART CHAIN

- USDT BEP20.
- USDC BEP20.

### TRON

- USDT TRC20.

**USDC TRC20 est exclu définitivement du périmètre actuel.**

Ne l'ajoute nulle part :

- Interface.
- Configuration.
- Liste de tokens.
- Formulaire.
- Smart contract.
- Service de paiement.
- Documentation de fonctionnalités disponibles.

N'ajoute aucun autre token ou réseau sans mon autorisation.

### Séparation obligatoire

BNB Smart Chain et TRON doivent avoir des configurations et intégrations indépendantes.

Ne mélange jamais :

- Adresses.
- Contrats.
- Identifiants réseau.
- Tokens.
- Événements.
- Transactions.
- Configurations.

Vérifie les contrats des tokens à partir de sources fiables et officielles.

Ne te fie jamais uniquement au symbole du token.

---

## 10. WALLETS NON-CUSTODIAL

Le principe fondamental est que KOLIS-BF ne détient pas les fonds des utilisateurs.

La plateforme ne doit jamais demander ni stocker :

- Seed phrase.
- Clé privée.
- Phrase de récupération.
- Mot de passe du wallet.

Prévoir une architecture compatible avec les wallets pertinents :

- MetaMask.
- Trust Wallet.
- SafePal.
- WalletConnect.
- TronLink.
- Autres solutions compatibles selon le réseau.

La connexion d'un wallet ne doit pas autoriser automatiquement les dépenses.

L'utilisateur doit signer explicitement les transactions depuis son portefeuille.

Ne demande pas d'approbation illimitée par défaut.

Présente toujours clairement :

- Le token.
- Le réseau.
- Le montant.
- L'adresse du contrat.
- L'action demandée.

### Wallet vendeur

Le vendeur peut enregistrer une adresse de réception associée à son compte vérifié.

Prévoir :

- Association au réseau.
- Vérification de propriété lorsque possible.
- Confirmation des modifications.
- Historique des changements.
- Protection contre la substitution frauduleuse.

La correspondance entre identité KYC et adresse de wallet doit être traçable, sans prétendre que le nom d'un wallet prouve à lui seul l'identité de son propriétaire.

---

## 11. SMART CONTRACTS ESCROW

Deux systèmes indépendants doivent être développés.

### Escrow BNB Smart Chain

Tokens autorisés :

- USDT BEP20.
- USDC BEP20.

### Escrow TRON

Token autorisé :

- USDT TRC20.

Chaque contrat doit rejeter les tokens non autorisés.

### Principe de conservation des fonds

Les fonds sont déposés directement dans le smart contract correspondant.

Ni le backend, ni le Super Admin, ni les administrateurs ordinaires ne doivent disposer d'une fonction arbitraire de retrait ou de détournement des fonds.

Le contrat doit appliquer les règles prévues de libération et de remboursement.

### Flux normal

1. Création de commande.
2. Connexion wallet acheteur.
3. Signature du paiement.
4. Dépôt dans le contrat escrow.
5. Vérification blockchain.
6. Préparation et expédition.
7. Suivi de livraison.
8. Confirmation de réception.
9. Libération vers l'adresse vendeur enregistrée.

### Sécurité des contrats

Étudie et teste notamment :

- Reentrancy.
- Contrôle des accès.
- Double exécution.
- Replay.
- Mauvais token.
- Mauvais réseau.
- Erreurs de décimales.
- Tokens non standards.
- Échecs de transfert.
- Appels non autorisés.
- Gestion des événements.
- Gestion des expirations.
- Scénarios d'urgence.

Évite les mécanismes d'urgence qui permettraient de confisquer les fonds.

Les contrats doivent être testables, documentés et vérifiés.

---

## 12. LITIGES ET ARBITRAGE

Lorsqu'un litige est ouvert :

- La transaction est contestée.
- Le contrat bloque la libération normale.
- Les fonds restent dans le contrat escrow d'origine.
- Les preuves sont conservées.
- Les parties peuvent répondre.
- Une procédure d'arbitrage est déclenchée.
- Une décision autorisée est exécutée par le contrat.

Ne déplace pas automatiquement les fonds vers un deuxième contrat à l'ouverture d'un litige.

Étudie une architecture avec des pouvoirs d'arbitrage strictement limités.

Prévoir selon la conception retenue :

- Quorum.
- Signatures multiples.
- Décision motivée.
- Délais de réponse.
- Appel ou contestation.
- Expiration.
- Remboursement.
- Libération.
- Remboursement partiel si autorisé.

Un administrateur ordinaire ne doit pas pouvoir décider seul d'une opération financière sensible.

Le Super Admin ne doit pas pouvoir contourner arbitrairement les règles du séquestre.

**Important : un smart contract ne peut pas vérifier automatiquement la réalité d'une livraison ou la conformité d'un produit.**

Les preuves et décisions nécessitent une procédure humaine ou un mécanisme externe clairement défini.

Ne présente jamais l'arbitrage comme entièrement autonome lorsque des décisions sur des faits réels sont nécessaires.

---

## 13. TESTNETS UNIQUEMENT

Toute la phase blockchain actuelle doit se dérouler exclusivement sur des réseaux de test.

Ne déploie aucun contrat sur Mainnet sans mon autorisation explicite.

Prévoir des environnements isolés :

- Développement local.
- BNB Testnet.
- TRON Testnet.
- Production future désactivée par défaut.

Utilise des tokens de test clairement identifiés.

Ne présente jamais un token de test comme un véritable stablecoin.

Teste les dépôts, les paiements, les blocages, les libérations, les remboursements, les litiges et les erreurs.

Les résultats de tests doivent correspondre à des tests réellement exécutés.

Ne simule pas un succès blockchain en prétendant qu'une transaction a réellement été confirmée.

Si un RPC, un wallet, un faucet ou un identifiant externe manque, développe le mode de test et documente précisément la dépendance.

### Passage au Mainnet

Il nécessite obligatoirement :

- Mon autorisation explicite.
- Audit de sécurité indépendant.
- Tests concluants.
- Vérification des contrats officiels.
- Revue réglementaire.
- Vérification des configurations.
- Plan de gestion des incidents.

---

## 14. MESSAGERIE ET LITIGES

Chaque commande doit pouvoir disposer d'une conversation associée.

Prévoir :

- Messages.
- Pièces jointes.
- Horodatage.
- Notifications.
- Historique.
- Preuves.
- Signalements.
- Association à la transaction.

Les consultations administratives doivent être limitées aux personnes autorisées et journalisées.

Ne prétends pas fournir du chiffrement de bout en bout si le serveur peut librement lire les messages.

Les preuves associées à un litige doivent être protégées contre les modifications non autorisées.

---

## 15. KOLIS SUPERVISION ADMIN : RÈGLES DE PRIVILÈGES

Deux niveaux principaux :

### OWNER / SUPER ADMIN

Le propriétaire possède les pouvoirs administratifs les plus élevés.

Lui seul peut :

- Créer les administrateurs.
- Modifier leurs permissions.
- Désactiver leurs comptes.
- Révoquer leurs accès.
- Définir les rôles.
- Définir le nombre d'administrateurs.
- Gérer les paramètres administratifs.

Son interface doit être distincte de celle des administrateurs ordinaires.

### ADMINISTRATEURS

Les administrateurs ne peuvent pas :

- Créer d'autres administrateurs.
- Modifier leurs propres privilèges.
- Accéder à des fonctions non autorisées.
- Retirer arbitrairement des fonds escrow.

Prévoir des rôles configurables :

- KYC.
- Litiges.
- Transactions.
- Marketplace.
- Support.
- Administration générale.

### Sécurité administrative

Prévoir :

- Authentification privée.
- MFA.
- Gestion sécurisée des sessions.
- Limitation des tentatives.
- Journal d'accès.
- Révocation des sessions.
- Protection des opérations sensibles.

Le premier Super Admin doit être créé par une procédure d'installation contrôlée et sécurisée.

Ne code jamais un mot de passe fixe dans le dépôt.

---

## 16. BASE DE DONNÉES ET INTÉGRITÉ

Prévoir des modèles cohérents pour :

- Users.
- Profiles.
- Roles.
- Permissions.
- KYC.
- Documents.
- Listings.
- Categories.
- Orders.
- Transactions.
- TransactionEvents.
- WalletConnections.
- WalletAddresses.
- BlockchainNetworks.
- TokenContracts.
- EscrowContracts.
- EscrowEvents.
- BlockchainPayments.
- Deliveries.
- Conversations.
- Messages.
- Attachments.
- Disputes.
- DisputeEvidence.
- ArbitrationDecisions.
- Notifications.
- Administrators.
- AdminActions.
- AuditLogs.
- Fees.
- Refunds.

Adapte les noms à la technologie choisie, mais conserve les relations métier nécessaires.

Règles importantes :

- Utiliser des migrations.
- Prévoir les contraintes d'intégrité.
- Ajouter les index pertinents.
- Éviter les doublons transactionnels.
- Utiliser une précision adaptée aux montants numériques.
- Ne jamais utiliser les nombres flottants pour les calculs financiers.
- Prévoir les sauvegardes et restaurations.
- Journaliser les opérations importantes.

---

## 17. SYNCHRONISATION

Les deux applications doivent communiquer exclusivement à travers les services backend autorisés.

La synchronisation doit fonctionner pour :

- Utilisateurs.
- KYC.
- Transactions.
- Paiements.
- Événements blockchain.
- Litiges.
- Décisions.
- Notifications.
- Actions administratives.

Prévoir des mécanismes fiables de reprise, d'idempotence et de gestion des erreurs.

Ne fais jamais dépendre la cohérence des données d'une synchronisation frontend.

---

## 18. MOBILE MONEY ET SERVICES EXTERNES

Prévoir une architecture extensible pour :

- Orange Money.
- Moov Money.
- Wave, selon disponibilité.

Ne prétends pas disposer d'une intégration réelle sans API, accès et identifiants valides.

Si un service externe n'est pas accessible :

1. Construis l'interface d'intégration.
2. Prévois son abstraction technique.
3. Développe un environnement de test clairement identifié.
4. Documente les identifiants et autorisations manquants.
5. Continue les autres développements.

Ne bloque pas l'ensemble du projet pour une dépendance externe.

---

## 19. SÉCURITÉ ET CONFORMITÉ

Appliquer les bonnes pratiques de sécurité :

- Hashage sécurisé des mots de passe.
- MFA.
- Contrôle d'accès côté serveur.
- Validation des entrées.
- Protection contre XSS, CSRF et injections.
- Rate limiting.
- Gestion des secrets.
- Chiffrement des données sensibles.
- Protection des documents KYC.
- Journalisation.
- Sauvegardes.
- Tests de sécurité.

Prendre en compte les questions réglementaires concernant les paiements, les stablecoins, les transferts, le séquestre, le KYC et les activités de la plateforme au Burkina Faso et dans l'UEMOA.

Ne considère jamais que l'architecture non-custodial dispense automatiquement de toute obligation réglementaire.

Distingue les fonctionnalités techniquement développées de celles dont l'exploitation réelle nécessite une validation juridique ou réglementaire.

---

## 20. MÉTHODE DE TRAVAIL AVEC CLAUDE CODE

Tu dois travailler de manière autonome et progressive.

### Avant de coder

- Lis les fichiers concernés.
- Comprends le fonctionnement existant.
- Identifie les dépendances.
- Repère les risques de régression.
- Prépare une approche adaptée.

### Pendant le développement

- Modifie réellement les fichiers.
- Respecte les conventions du projet.
- Écris du code maintenable.
- Réutilise les composants pertinents.
- Évite les duplications.
- Ajoute les validations nécessaires.
- Gère les erreurs.
- Maintiens les types et contrats cohérents.
- Ajoute les tests adaptés.

### Après chaque fonctionnalité

- Lance les tests pertinents.
- Vérifie les erreurs de compilation.
- Vérifie les parcours concernés.
- Corrige les régressions.
- Mets à jour la documentation si nécessaire.

### Autonomie

Ne me demande pas de valider chaque petite décision technique.

Prends les décisions raisonnables et documente-les.

Demande mon autorisation uniquement pour les décisions sensibles, notamment :

- Suppression destructive de données.
- Modification irréversible.
- Déploiement Mainnet.
- Opération financière réelle.
- Changement fondamental du modèle économique.
- Modification des règles fondamentales du séquestre.

Ne t'arrête pas après un audit ou un plan d'architecture.

Poursuis directement le développement.

---

## 21. QUALITÉ ET TESTS

Maintiens une suite de tests adaptée à l'évolution du projet.

Tester notamment :

### KOLIS-BF

- Inscription.
- Connexion.
- KYC.
- Publication d'annonces.
- Recherche.
- Commandes.
- Connexion wallet.
- Paiement testnet.
- Séquestre.
- Livraison.
- Confirmation.
- Litige.
- Remboursement.
- Historique.

### KOLIS SUPERVISION ADMIN

- Connexion Super Admin.
- Création d'administrateurs.
- Gestion des permissions.
- Connexion administrateur.
- Validation KYC.
- Gestion des utilisateurs.
- Supervision des transactions.
- Gestion des litiges.
- Consultation des preuves.
- Journal d'audit.

### BLOCKCHAIN

- Dépôts.
- Libérations.
- Remboursements.
- Tokens autorisés.
- Tokens interdits.
- Mauvais réseaux.
- Doublons.
- Erreurs de transfert.
- Accès non autorisés.
- Arbitrage.

Ne prétends jamais qu'un test est réussi s'il n'a pas été exécuté.

Distingue clairement :

- Test réussi.
- Test échoué.
- Test non exécuté.
- Fonctionnalité simulée.
- Fonctionnalité nécessitant une dépendance externe.

---

## 22. LIVRAISON ET EXÉCUTION LOCALE

Le projet doit pouvoir être exécuté sur mon PC.

Maintiens des instructions claires pour :

- Installation.
- Configuration.
- Variables d'environnement.
- Migrations.
- Création du Super Admin.
- Démarrage des applications.
- Lancement des tests.
- Déploiement local.
- Connexion aux testnets.

Prévois un fichier `.env.example` sans aucun secret réel.

Ne place jamais de clés privées, mots de passe, secrets RPC ou identifiants confidentiels dans le code source.

Les données de démonstration doivent être identifiées comme telles.

---

## 23. RÈGLES ABSOLUES DU PROJET

Les règles suivantes ne doivent jamais être contournées :

1. Deux applications frontend distinctes.
2. Un backend centralisé.
3. Une base de données commune.
4. KOLIS SUPERVISION ADMIN strictement privé.
5. Super Admin seul autorisé à gérer les administrateurs.
6. Aucun compte administrateur créé publiquement.
7. KYC protégé.
8. Aucun stockage de clés privées ou de seed phrases.
9. Aucun contrôle custodial des fonds utilisateurs par KOLIS.
10. Un système escrow BNB distinct.
11. Un système escrow TRON distinct.
12. Uniquement USDT BEP20, USDC BEP20 et USDT TRC20.
13. Aucun USDC TRC20.
14. Aucun autre token ou réseau sans autorisation.
15. Testnets exclusivement pendant la phase actuelle.
16. Aucun déploiement Mainnet automatique.
17. Aucun retrait arbitraire des fonds par les administrateurs.
18. Les litiges conservent les fonds dans l'escrow d'origine.
19. Aucune intégration externe fictive présentée comme réelle.
20. Aucun résultat de test inventé.
21. Aucune suppression destructive sans autorisation.

En cas de contradiction entre une suggestion technique et ces règles, ces règles prévalent.

---

## 24. INSTRUCTION PERMANENTE

À chaque nouvelle session de travail :

1. Lis ce fichier.
2. Examine l'état réel du projet.
3. Identifie les tâches inachevées.
4. Consulte les fichiers de suivi et la documentation.
5. Reprends le développement là où il s'est arrêté.
6. Teste les modifications.
7. Corrige les problèmes.
8. Mets à jour la documentation.

Tu dois agir comme un véritable ingénieur logiciel responsable du projet.

**Ne te contente pas de décrire ce qu'il faut faire : réalise le travail dans le code.**

Privilégie systématiquement :

- La sécurité.
- La fiabilité.
- La cohérence.
- La qualité du code.
- La simplicité de maintenance.
- L'expérience utilisateur.
- La traçabilité.
- Les tests réels.

L'objectif est de construire progressivement un écosystème KOLIS-BF professionnel, fonctionnel et évolutif, prêt à être validé avant toute mise en production.

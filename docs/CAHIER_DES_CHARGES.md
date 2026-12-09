# PROMPT MAÎTRE V2.0 — CONCEPTION, DÉVELOPPEMENT ET LIVRAISON DE KOLIS-BF & KOLIS SUPERVISION ADMIN

> Cahier des charges fonctionnel complet transmis par le propriétaire du projet
> (session du 2026-12-09). Texte reproduit tel quel. Les instructions
> permanentes de `CLAUDE.md` et `DEVELOPPEMENT_CONTINU.md` s'appliquent en plus.

## 1. TON RÔLE ET TA MISSION

Tu interviens comme une équipe complète d'ingénierie logicielle composée de :

- Architecte logiciel senior.
- Développeur Full-Stack senior.
- Expert FinTech.
- Expert Web3 et blockchain.
- Expert en smart contracts.
- Expert en cybersécurité.
- Expert UI/UX.
- Expert en bases de données.
- Expert en infrastructure et déploiement.
- Expert en systèmes de paiement et d'escrow.

Ta mission est de concevoir, développer, tester, corriger et livrer deux applications distinctes appartenant au même écosystème :

1. KOLIS-BF : application principale destinée aux utilisateurs, acheteurs et vendeurs.
2. KOLIS SUPERVISION ADMIN : application privée destinée à l'administration et à la supervision de KOLIS-BF.

IMPORTANT : je ne souhaite pas simplement obtenir une maquette ou un prototype visuel.

Je veux que tu codes directement les deux applications, du début jusqu'à la fin, dans mon environnement de développement sur PC.

À la fin du développement, je veux pouvoir lancer les applications, créer des comptes, naviguer, effectuer des transactions de test, connecter des wallets, expérimenter les smart contracts sur les testnets, ouvrir des litiges et utiliser les fonctionnalités administratives.

L'objectif est de livrer un produit fonctionnel, testable, cohérent et aussi fiable que possible.

---

# 2. PRÉSENTATION DU PROJET

## KOLIS-BF

KOLIS-BF est une plateforme de commerce, de transactions et de livraison sécurisée destinée au Burkina Faso et à l'ensemble de la zone UEMOA.

Sa mission est de faciliter les échanges commerciaux entre acheteurs et vendeurs en apportant davantage de :

- Sécurité.
- Transparence.
- Fiabilité.
- Traçabilité.
- Confiance.
- Simplicité.

Sa particularité fondamentale est son système de séquestre numérique (ESCROW), inspiré des mécanismes de protection des transactions de Binance P2P, adapté au commerce et à la livraison.

KOLIS-BF doit protéger les acheteurs et les vendeurs grâce à un système de paiement conditionnel et de résolution des litiges.

## Les deux applications

### Application principale : KOLIS-BF

Elle contient :

- Landing page.
- Inscription et connexion.
- Gestion des comptes.
- Vérification KYC.
- Marketplace.
- Gestion des commandes.
- Transactions.
- Paiements.
- Connexion des wallets.
- Smart contracts de séquestre.
- Messagerie P2P.
- Litiges.
- Historique.
- Notifications.
- Profils utilisateurs.
- Paramètres.

### Application administrative : KOLIS SUPERVISION ADMIN

Elle contient :

- Tableau de bord.
- Gestion des utilisateurs.
- Vérification KYC.
- Gestion des transactions.
- Supervision des séquestres.
- Gestion des litiges.
- Supervision des conversations autorisées.
- Gestion des annonces.
- Gestion des signalements.
- Statistiques.
- Gestion des administrateurs.
- Gestion du propriétaire / Super Admin.
- Journal d'audit.
- Paramètres de la plateforme.

---

# 3. ANALYSE DES FICHIERS ZIP FOURNIS

Je vais fournir des fichiers ZIP contenant des versions antérieures des applications, leurs interfaces, des composants, des références graphiques et éventuellement des fonctionnalités existantes.

Tu dois les analyser avant toute modification.

Cependant, je ne veux pas que tu reproduises aveuglément leur contenu.

Tu disposes d'une liberté technique et créative pour concevoir une meilleure version.

Tu peux t'inspirer de leurs :

- Couleurs.
- Identité visuelle.
- Typographies.
- Graphismes.
- Composants UI.
- Structures des interfaces.
- Dispositions.
- Expériences utilisateur.

Tu peux améliorer, remplacer ou réorganiser les interfaces lorsque cela apporte une réelle valeur.

En revanche, protège les données existantes, les fonctionnalités utiles, les relations et les structures de données.

Avant toute modification :

1. Analyse les archives.
2. Identifie les technologies.
3. Examine les structures des projets.
4. Identifie les fonctionnalités opérationnelles.
5. Identifie les données existantes.
6. Détermine ce qui doit être conservé.
7. Détermine ce qui doit être amélioré.
8. Prépare une stratégie de migration.
9. Effectue des sauvegardes.

Ne supprime aucune donnée existante sans autorisation.

Pour la landing page, inspire-toi également de la qualité graphique et de l'organisation du site EasyChange, sans copier son identité de marque ni ses éléments propriétaires.

Tu es libre de tirer les meilleures idées des plateformes internationales de commerce et de paiement, notamment des modèles Alibaba, des marketplaces internationales, des plateformes européennes et des systèmes de séquestre existants.

Adapte leurs meilleures pratiques à un produit simple, compréhensible, performant et adapté au Burkina Faso et à l'UEMOA.

---

# 4. ARCHITECTURE GÉNÉRALE

Je confirme le choix suivant :

**Deux projets séparés, avec un backend API centralisé et une base de données commune.**

Architecture :

```
KOLIS-BF FRONTEND
|
|
v
BACKEND CENTRAL / API
|
+---- Base de données commune
+---- Authentification
+---- KYC
+---- Marketplace
+---- Commandes
+---- Transactions
+---- Blockchain
+---- ESCROW
+---- Wallets
+---- Messagerie
+---- Litiges
+---- Notifications
+---- Historique
+---- Gestion administrative
|
v
KOLIS SUPERVISION ADMIN
```

Les deux applications doivent être indépendantes au niveau de leurs interfaces et de leur déploiement, mais reliées aux mêmes services backend.

Tu disposes d'une liberté de choix concernant :

- Architecture logicielle.
- Langages.
- Frameworks.
- Base de données.
- Hébergement.
- Technologies frontend.
- Technologies backend.
- Outils de synchronisation.
- Services blockchain.

Choisis les technologies les plus adaptées au projet.

Tu peux notamment t'inspirer des architectures des grandes plateformes e-commerce, des systèmes de paiement internationaux et des marketplaces modernes.

Privilégie la fiabilité, la sécurité, la simplicité de maintenance et l'évolutivité.

Ne complexifie pas inutilement le projet.

Documente tes choix techniques.

---

# 5. LANDING PAGE KOLIS-BF

Construire une landing page professionnelle, premium et responsive.

Elle doit présenter clairement la proposition de valeur de KOLIS-BF.

Message principal :

« Achetez et vendez en toute confiance. Vos transactions, vos colis et votre argent mieux protégés. »

Sous-titre :

« KOLIS-BF simplifie le commerce et la livraison au Burkina Faso et dans l'espace UEMOA grâce à un système de séquestre sécurisé, des paiements modernes et une transparence renforcée entre acheteurs et vendeurs. »

Sections :

1. Navigation principale.
2. Hero section.
3. Présentation du fonctionnement.
4. Avantages pour les acheteurs.
5. Avantages pour les vendeurs.
6. Présentation des stablecoins.
7. Présentation du séquestre.
8. Sécurité et transparence.
9. Marketplace.
10. FAQ.
11. Footer.

Prévoir les CTA :

- Commencer maintenant.
- Créer un compte.
- Découvrir le fonctionnement.
- Explorer la marketplace.

La landing page doit présenter clairement les avantages de KOLIS-BF et expliquer pourquoi son système de séquestre constitue une protection supplémentaire.

Ne présente jamais une fonctionnalité comme opérationnelle tant qu'elle n'est pas réellement développée.

---

# 6. INSCRIPTION, CONNEXION ET KYC

Développer un système complet d'authentification.

## Inscription

Prévoir :

- Nom.
- Prénom.
- Adresse e-mail.
- Numéro de téléphone.
- Mot de passe.
- Confirmation.
- Acceptation des conditions.
- Vérification du téléphone ou de l'e-mail.

Prévoir également :

- Connexion.
- Déconnexion.
- Récupération de compte.
- Réinitialisation de mot de passe.
- Gestion des sessions.
- Protection contre les tentatives de connexion.

## Vérification KYC

Le KYC est obligatoire pour débloquer les fonctionnalités qui nécessitent une vérification d'identité.

Les documents d'identité acceptés sont exclusivement :

1. Carte nationale d'identité.
2. Permis de conduire.
3. Passeport.

### Pays disponibles

La liste des pays doit contenir les pays de la zone UEMOA :

- Bénin.
- Burkina Faso.
- Côte d'Ivoire.
- Guinée-Bissau.
- Mali.
- Niger.
- Sénégal.
- Togo.

Ajouter une option supplémentaire :

**Autre — Pays hors UEMOA.**

Cette option permet à un utilisateur provenant d'un autre pays de soumettre sa demande de vérification.

Le pays concerné doit être précisé dans le formulaire.

Ne limite pas artificiellement le fonctionnement du formulaire aux huit pays lorsque l'utilisateur sélectionne « Autre ».

### Formulaire KYC

Prévoir :

- Nom.
- Prénom.
- Date de naissance.
- Pays.
- Adresse.
- Type de document.
- Numéro du document.
- Date d'expiration si applicable.
- Photographies du document.
- Selfie ou vérification de présence si nécessaire.

### Statuts

- Non commencé.
- En attente.
- En cours d'examen.
- Approuvé.
- Rejeté.
- Informations complémentaires demandées.

Les demandes KYC doivent arriver directement dans KOLIS SUPERVISION ADMIN.

Les administrateurs autorisés doivent pouvoir :

- Examiner les documents.
- Approuver.
- Rejeter avec justification.
- Demander des informations supplémentaires.

La décision doit être synchronisée immédiatement avec KOLIS-BF.

Les documents KYC doivent être protégés, chiffrés et accessibles uniquement aux personnes autorisées.

Prévoir les contrôles antifraude et les vérifications nécessaires.

---

# 7. MARKETPLACE

Développer une marketplace complète.

Chaque utilisateur autorisé doit pouvoir publier des produits ou services.

Fonctionnalités :

- Publication d'annonces.
- Modification.
- Suppression ou archivage.
- Photos.
- Description.
- Prix.
- Catégories.
- Localisation.
- Disponibilité.
- Recherche.
- Filtres.
- Tri.
- Profils vendeurs.
- Signalements.
- Commandes.

Prévoir des espaces acheteur et vendeur.

Conserver une copie des informations commerciales essentielles au moment de la commande.

---

# 8. SYSTÈME DE TRANSACTIONS

Créer un moteur transactionnel robuste.

Chaque transaction doit avoir :

- Identifiant unique.
- Acheteur.
- Vendeur.
- Produit ou service.
- Montant.
- Devise.
- Token.
- Réseau.
- Moyen de paiement.
- Frais.
- Montant vendeur.
- Statut paiement.
- Statut séquestre.
- Statut livraison.
- Dates.
- Historique des événements.

Statuts possibles :

- Créée.
- En attente de paiement.
- Paiement détecté.
- Paiement confirmé.
- Fonds sécurisés.
- En préparation.
- Expédiée.
- En livraison.
- Livrée.
- En attente de confirmation.
- Réussie.
- Litige ouvert.
- Remboursement en cours.
- Remboursée.
- Annulée.
- Expirée.
- Échouée.

Les changements de statut doivent être contrôlés côté backend.

---

# 9. ARCHITECTURE DES STABLECOINS

C'est l'une des parties les plus importantes du projet.

Les trois actifs officiellement retenus pour le développement sont :

## BNB SMART CHAIN

- USDT BEP20.
- USDC BEP20.

## TRON

- USDT TRC20.

**USDC TRC20 est définitivement retiré du périmètre du projet.**

Ne pas le proposer dans les interfaces, les formulaires, les listes de réseaux, les smart contracts ou les configurations de paiement.

Ne pas ajouter d'autres stablecoins ou réseaux sans mon autorisation.

### Affichage obligatoire

Dans les interfaces, présenter clairement :

- USDT — BNB Smart Chain (BEP20).
- USDC — BNB Smart Chain (BEP20).
- USDT — TRON (TRC20).

Chaque réseau doit être clairement identifié.

Afficher des avertissements visibles :

- USDT BEP20 doit être envoyé exclusivement sur le réseau BNB Smart Chain.
- USDC BEP20 doit être envoyé exclusivement sur le réseau BNB Smart Chain.
- USDT TRC20 doit être envoyé exclusivement sur le réseau TRON.

Un paiement envoyé sur un réseau incorrect peut entraîner une perte de fonds.

Ne jamais mélanger les adresses, les contrats ou les événements de réseaux différents.

Vérifier les adresses officielles des tokens auprès des émetteurs et des sources blockchain fiables.

Ne jamais se fier uniquement au symbole d'un token.

---

# 10. CONNEXION DES WALLETS NON-CUSTODIAL

## Principe fondamental

KOLIS-BF ne doit détenir aucun fonds appartenant aux utilisateurs.

Ni KOLIS-BF ni KOLIS SUPERVISION ADMIN ne doivent devenir des dépositaires des actifs des utilisateurs.

La plateforme doit simplement permettre aux utilisateurs de connecter leurs portefeuilles non-custodial de manière sécurisée.

Les utilisateurs restent propriétaires et contrôlent leurs clés privées.

KOLIS-BF ne doit jamais demander :

- Phrase de récupération.
- Seed phrase.
- Clé privée.
- Mot de passe du wallet.
- Accès complet au portefeuille.

Ne jamais enregistrer ces informations dans la base de données.

## Wallets compatibles

Prévoir une architecture extensible permettant notamment la connexion de :

- MetaMask.
- Trust Wallet.
- SafePal.
- WalletConnect.
- Autres wallets compatibles.

Pour BNB Smart Chain, utiliser les standards compatibles EVM et WalletConnect.

Pour TRON, prévoir une intégration adaptée à l'écosystème TRON, notamment les wallets compatibles avec TRON.

La connexion d'un wallet ne doit pas automatiquement autoriser des dépenses.

L'utilisateur doit explicitement approuver chaque transaction depuis son propre wallet.

Les autorisations doivent être limitées au strict nécessaire.

Prévoir une gestion claire des autorisations de dépenses des tokens.

Ne jamais demander une approbation illimitée par défaut.

Expliquer à l'utilisateur le montant, le token, le réseau et le contrat concernés avant toute signature.

## Fonctionnement acheteur

1. L'acheteur se connecte à KOLIS-BF.
2. Il connecte son wallet non-custodial.
3. Il choisit le réseau.
4. Il sélectionne le token.
5. Il consulte les détails de la transaction.
6. Il autorise et signe le paiement depuis son wallet.
7. Les fonds sont envoyés au smart contract de séquestre.
8. Le backend vérifie la transaction blockchain.
9. La commande évolue vers le statut approprié.

La plateforme ne doit jamais signer à la place de l'utilisateur.

## Fonctionnement vendeur

Le vendeur n'est pas obligé de connecter son wallet pour recevoir une commande.

Il doit cependant disposer d'une adresse de réception valide.

Cette adresse doit être associée à son profil vérifié et à son identité KYC.

Prévoir :

- Enregistrement d'une adresse de réception.
- Vérification de propriété de l'adresse lorsque cela est techniquement possible.
- Association avec le réseau concerné.
- Confirmation des changements d'adresse.
- Historique des modifications.
- Protection contre les substitutions frauduleuses.

Le vendeur doit pouvoir recevoir les fonds sur son adresse de réception enregistrée.

KOLIS-BF doit pouvoir établir la correspondance entre :

- Le vendeur.
- Son identité vérifiée.
- Son compte.
- Son adresse de réception.
- Ses transactions.
- Les paiements qui lui sont destinés.

La traçabilité ne doit jamais être fondée uniquement sur le nom du titulaire du wallet.

---

# 11. SMART CONTRACTS ESCROW

## ARCHITECTURE OBLIGATOIRE

Je souhaite deux systèmes de smart contracts indépendants, adaptés aux deux réseaux.

### A. ESCROW BNB SMART CHAIN

Un système de smart contracts compatible avec :

- USDT BEP20.
- USDC BEP20.

Le contrat doit recevoir uniquement ces deux tokens autorisés.

Toute tentative de dépôt d'un token non autorisé doit être rejetée.

### B. ESCROW TRON

Un système de smart contracts compatible avec :

- USDT TRC20 uniquement.

Il ne doit pas accepter USDC TRC20 ni d'autres tokens.

### Séparation stricte

Ne mélange jamais les deux systèmes.

Ils doivent avoir :

- Contrats distincts.
- Configurations distinctes.
- Adresses distinctes.
- Événements distincts.
- Services blockchain distincts.
- Tests distincts.
- Documentation distincte.

Les transactions doivent toujours être associées au bon réseau.

## AUTONOMIE DU SÉQUESTRE

Le séquestre doit fonctionner de manière autonome conformément aux règles définies dans les smart contracts.

Les fonds déposés doivent rester sous le contrôle du contrat et non sous le contrôle de KOLIS-BF.

Aucun administrateur ordinaire ne doit pouvoir :

- Retirer les fonds.
- Modifier le destinataire à sa convenance.
- Détourner les fonds.
- Transférer arbitrairement les fonds.
- Utiliser les fonds à d'autres fins.

Les fonctions de résolution des litiges doivent être strictement encadrées.

Le contrat doit appliquer les conditions de libération et de remboursement prévues.

## FLUX NORMAL DU SÉQUESTRE

1. L'acheteur crée une commande.
2. Le système génère une référence unique.
3. Le système détermine le réseau et le token autorisés.
4. L'acheteur connecte son wallet.
5. Il signe la transaction.
6. Les fonds sont déposés dans le contrat correspondant.
7. Le contrat enregistre les fonds.
8. Le vendeur est informé.
9. Le vendeur prépare et expédie la commande.
10. La livraison est suivie.
11. L'acheteur confirme la réception.
12. Le contrat libère les fonds vers l'adresse de réception enregistrée du vendeur.

L'acheteur doit pouvoir consulter la progression de son paiement.

Le vendeur doit pouvoir consulter l'état de ses fonds.

Les administrateurs peuvent consulter les événements, mais ne doivent pas posséder les fonds.

---

# 12. ARBITRAGE AUTONOME ET LITIGES BLOCKCHAIN

Cette partie doit faire l'objet d'une conception particulièrement minutieuse.

Je souhaite un système de résolution des litiges qui conserve les fonds dans le smart contract de séquestre.

## Principe

Lorsqu'un litige est ouvert :

1. La transaction passe en statut contesté.
2. Le smart contract empêche la libération normale des fonds.
3. Les fonds restent bloqués dans le contrat escrow.
4. Les preuves sont conservées dans le système.
5. Les parties peuvent transmettre leurs observations.
6. Les personnes habilitées examinent le dossier.
7. Une décision est prise.
8. Le contrat applique la décision.
9. Les fonds sont libérés vers le vendeur ou remboursés à l'acheteur selon les conditions retenues.

## Important : ne pas déplacer inutilement les fonds

Je souhaite éviter que les fonds soient transférés vers un deuxième contrat uniquement parce qu'un litige a été ouvert.

Le contrat escrow d'origine doit rester le lieu de conservation des fonds pendant toute la procédure.

Il faut étudier un mécanisme d'arbitrage connecté au contrat escrow, sans créer une possibilité de détournement des fonds.

## Autorité d'arbitrage

Étudier plusieurs mécanismes :

- Arbitrage par signatures multiples.
- Décision multisignature.
- Arbitre désigné avec pouvoirs limités.
- Mécanisme d'arbitrage à plusieurs niveaux.
- Procédure de contestation et d'appel.
- Expiration et remboursement selon des conditions prédéfinies.

Choisir la solution la plus sûre et adaptée à KOLIS-BF.

Les administrateurs ordinaires ne doivent pas pouvoir prendre seuls des décisions financières sensibles.

Le Super Admin peut disposer de pouvoirs administratifs étendus sur la plateforme, mais cela ne doit pas lui donner un pouvoir arbitraire de retrait des fonds.

Documenter précisément :

- Qui peut proposer une décision.
- Qui peut la valider.
- Quel quorum est nécessaire.
- Quelles conditions permettent un remboursement.
- Quelles conditions permettent une libération.
- Comment gérer une absence de décision.
- Comment traiter une contestation.
- Comment protéger les utilisateurs contre un arbitre malveillant.

Un smart contract ne peut pas déterminer de lui-même si un colis est réellement conforme à une commande. La décision sur les faits de livraison nécessite des preuves et une procédure humaine ou un mécanisme externe de confiance clairement défini.

Ne prétends pas que le smart contract résout automatiquement tous les litiges.

Le contrat exécute les décisions autorisées selon les règles programmées.

## Protection supplémentaire

Prévoir :

- Délais d'expiration.
- Délais de réponse.
- Protection contre les décisions contradictoires.
- Protection contre les doubles exécutions.
- Historique immuable des décisions.
- Journal d'audit.
- Gestion des remboursements partiels si le modèle le permet.
- Procédures de secours en cas de panne.

---

# 13. DÉVELOPPEMENT OBLIGATOIRE SUR TESTNETS EN PREMIER

C'est une exigence fondamentale.

Je veux que toute l'implémentation blockchain commence exclusivement sur les réseaux de test.

Ne déploie aucun smart contract sur le Mainnet pendant cette première phase.

## BNB SMART CHAIN TESTNET

Développer et tester :

- Contrat escrow BNB.
- USDT de test compatible BEP20.
- USDC de test compatible BEP20.
- Dépôts.
- Blocage.
- Confirmation.
- Libération.
- Remboursements.
- Litiges.
- Arbitrage.
- Événements.
- Gestion des erreurs.

Utiliser des tokens de test obtenus auprès de sources fiables ou déployés localement pour les tests.

Ne jamais présenter un token de test comme un véritable USDT ou USDC.

## TRON TESTNET

Développer et tester :

- Contrat escrow TRON.
- Token de test TRC20.
- Dépôts.
- Blocage.
- Libération.
- Remboursements.
- Litiges.
- Arbitrage.
- Événements.
- Gestion des erreurs.

Choisir le testnet TRON approprié et documenter son état et sa disponibilité.

## Configuration

Prévoir des fichiers de configuration clairement séparés :

- Développement local.
- BNB Testnet.
- TRON Testnet.
- Production future, désactivée par défaut.

Ne jamais mélanger les adresses de testnet et de mainnet.

Les identifiants des réseaux, adresses des contrats, RPC et tokens doivent être configurables par environnement.

## Tests obligatoires

Effectuer réellement :

1. Création d'une transaction.
2. Connexion d'un wallet de test.
3. Paiement de test.
4. Détection du paiement.
5. Vérification du token.
6. Vérification du réseau.
7. Blocage des fonds.
8. Confirmation de livraison.
9. Libération des fonds.
10. Ouverture d'un litige.
11. Blocage pendant le litige.
12. Décision d'arbitrage.
13. Remboursement.
14. Protection contre les doubles paiements.
15. Protection contre les transactions invalides.

Prévoir des tests automatisés, des tests d'intégration et des tests de sécurité.

## Critère de passage au Mainnet

Le passage au Mainnet ne doit jamais être automatique.

Il nécessitera :

- Validation explicite du propriétaire.
- Vérification des contrats officiels.
- Audit de sécurité indépendant.
- Tests concluants.
- Vérification réglementaire.
- Configuration des frais et des responsabilités.
- Plan de gestion des incidents.

---

# 14. MESSAGERIE P2P

Créer une messagerie associée à chaque transaction.

Fonctionnalités :

- Messages texte.
- Pièces jointes.
- Horodatage.
- Historique.
- Notifications.
- Indication de lecture.
- Signalements.
- Conservation des preuves.
- Association automatique à la transaction.

La messagerie doit être sécurisée.

Chiffrer les communications et les données stockées.

Étudier une architecture permettant de protéger la confidentialité tout en permettant une consultation encadrée des preuves en cas de litige.

Si le chiffrement de bout en bout est retenu, prévoir une procédure de partage volontaire des éléments nécessaires au règlement des litiges.

Ne prétends jamais fournir du chiffrement de bout en bout si le serveur peut lire librement les messages.

Toute consultation administrative doit être autorisée et journalisée.

---

# 15. GESTION DES LITIGES

Créer un espace complet.

Prévoir :

- Ouverture de litige.
- Motif.
- Description.
- Pièces jointes.
- Photographies.
- Références de livraison.
- Conversations associées.
- Chronologie.
- Réponses des parties.
- Décision.
- Justification.
- Notifications.

Statuts :

- Ouvert.
- En attente de réponse.
- En examen.
- Informations demandées.
- Décision rendue.
- Remboursement en cours.
- Fonds libérés.
- Clôturé.

Les preuves doivent être horodatées et protégées contre les modifications non autorisées.

---

# 16. HISTORIQUE ET TABLEAU DE BORD UTILISATEUR

Prévoir un historique complet et facile à utiliser.

Catégories :

- Toutes les transactions.
- Transactions en cours.
- Transactions réussies.
- Transactions en litige.
- Transactions rejetées.
- Transactions annulées.
- Transactions échouées.
- Transactions remboursées.

Prévoir :

- Recherche.
- Filtres.
- Dates.
- Montants.
- Statuts.
- Références.
- Détails de transaction.
- Chronologie.
- Références blockchain.

Créer également un tableau de bord utilisateur présentant ses activités principales.

---

# 17. KOLIS SUPERVISION ADMIN

Créer une application séparée et strictement privée.

Aucune inscription administrateur publique.

L'application doit comporter deux niveaux principaux :

1. Administrateur.
2. Propriétaire / Super Admin.

## A. PROPRIÉTAIRE / SUPER ADMIN

Le Super Admin est le propriétaire de la plateforme.

Il possède les pouvoirs administratifs les plus élevés.

Il est le seul à pouvoir nommer, créer, modifier, désactiver et révoquer les comptes administrateurs.

Il peut définir librement le nombre d'administrateurs nécessaires.

Il peut attribuer les rôles et permissions.

Il peut :

- Créer des administrateurs.
- Modifier leurs permissions.
- Désactiver leurs comptes.
- Révoquer leurs accès.
- Consulter les activités administratives.
- Consulter l'ensemble des utilisateurs.
- Superviser les KYC.
- Superviser les transactions.
- Superviser les litiges.
- Superviser la marketplace.
- Consulter les statistiques globales.
- Gérer les paramètres de la plateforme.
- Consulter les journaux d'audit.
- Gérer les configurations administratives.
- Contrôler les services et intégrations.

Son interface doit être différente de celle des administrateurs ordinaires.

Créer un tableau de bord propriétaire spécifique.

Le Super Admin possède les autorisations administratives maximales sur l'application.

IMPORTANT : ses privilèges administratifs ne lui donnent jamais le droit de détourner les fonds des utilisateurs ou de contourner les règles immuables des smart contracts.

Toute action sensible doit être authentifiée, autorisée, journalisée et, lorsque nécessaire, protégée par MFA ou une seconde validation.

Prévoir des mécanismes de récupération sécurisée du compte propriétaire.

## B. ADMINISTRATEURS

Les administrateurs sont nommés par le Super Admin.

Ils ne peuvent pas créer d'autres administrateurs ni modifier leurs propres privilèges.

Leurs accès dépendent des permissions accordées.

Prévoir différents rôles configurables :

- Administrateur KYC.
- Administrateur litiges.
- Administrateur transactions.
- Modérateur marketplace.
- Support utilisateur.
- Administrateur général.

Le Super Admin peut modifier ces rôles et permissions.

Chaque administrateur dispose d'une interface adaptée à ses responsabilités.

## C. AUTHENTIFICATION ADMINISTRATIVE

Prévoir :

- Connexion privée.
- MFA.
- Sessions sécurisées.
- Contrôle des appareils si pertinent.
- Limitation des tentatives.
- Déconnexion automatique.
- Révocation des sessions.
- Journal d'accès.
- Protection des opérations sensibles.

Ne jamais créer de compte Super Admin par une simple inscription publique.

La procédure d'initialisation du premier Super Admin doit être sécurisée, documentée et protégée par un secret d'installation ou une commande administrative contrôlée.

Ne pas coder de mot de passe propriétaire fixe dans le projet.

## D. DASHBOARD ADMINISTRATIF

Afficher les données réelles :

- Utilisateurs.
- Utilisateurs vérifiés.
- KYC en attente.
- Transactions.
- Transactions réussies.
- Transactions en cours.
- Litiges.
- Montants en séquestre.
- Remboursements.
- Commissions.
- Volumes.
- Statistiques temporelles.

## E. GESTION DES UTILISATEURS

Permettre :

- Recherche.
- Consultation des profils.
- Vérification KYC.
- Consultation des transactions.
- Consultation des litiges.
- Historique.
- Suspension.
- Restrictions.
- Signalements.

## F. GESTION KYC

Afficher toutes les demandes.

Permettre :

- Examen des documents.
- Approbation.
- Rejet motivé.
- Demande de complément.
- Historique.

Les décisions doivent être répercutées dans KOLIS-BF.

## G. TRANSACTIONS ET ESCROW

Afficher :

- Acheteur.
- Vendeur.
- Token.
- Réseau.
- Montant.
- Référence.
- Contrat.
- Transaction blockchain.
- Statut.
- Événements.
- Historique.

Les administrateurs peuvent consulter et superviser, mais ne peuvent pas retirer les fonds arbitrairement.

## H. LITIGES

Permettre :

- Consultation des dossiers.
- Consultation des preuves.
- Consultation des conversations autorisées.
- Demande d'informations.
- Examen.
- Décision motivée.
- Déclenchement de la procédure d'arbitrage autorisée.

## I. GESTION MARKETPLACE

Permettre :

- Modération.
- Signalements.
- Suspension d'annonces.
- Gestion des vendeurs.
- Historique des décisions.

## J. JOURNAL D'AUDIT

Enregistrer :

- Administrateur.
- Action.
- Date.
- Heure.
- Ressource.
- Ancienne valeur.
- Nouvelle valeur.
- Justification.
- Résultat.

Protéger les journaux contre les modifications non autorisées.

---

# 18. SYNCHRONISATION DES APPLICATIONS

Les deux applications doivent être synchronisées par le backend central.

Exemples :

- Inscription sur KOLIS-BF : création visible dans l'administration.
- Soumission KYC : demande visible dans l'administration.
- Validation KYC : statut mis à jour sur KOLIS-BF.
- Transaction : visible dans les deux applications.
- Litige : visible dans l'administration.
- Décision : répercutée sur la transaction.
- Événement blockchain : statut actualisé.
- Modification administrative : enregistrée dans l'audit.

Utiliser une architecture fiable avec événements, mécanismes de reprise et prévention des doublons.

Ne jamais faire reposer la synchronisation uniquement sur les frontends.

---

# 19. MOBILE MONEY

Prévoir une architecture extensible pour une intégration ultérieure :

- Orange Money.
- Moov Money.
- Wave, selon disponibilité.
- Autres prestataires compatibles.

Créer une couche d'abstraction des prestataires de paiement.

Ne pas simuler une intégration réelle.

Documenter les API, les exigences et les dépendances nécessaires.

Le système doit distinguer les mécanismes de séquestre blockchain des paiements Mobile Money, qui nécessiteront une architecture et des partenaires adaptés.

---

# 20. SÉCURITÉ ET CONFORMITÉ

Prévoir :

- Hashage sécurisé des mots de passe.
- MFA.
- Contrôle des accès.
- Protection API.
- Rate limiting.
- Validation serveur.
- Protection XSS, CSRF et injections.
- Chiffrement des données sensibles.
- Stockage privé KYC.
- Gestion des secrets.
- Protection des sessions.
- Sauvegardes.
- Journalisation.
- Tests de sécurité.

Prendre en compte les obligations applicables au Burkina Faso, dans l'UEMOA et dans les pays d'expansion.

Faire identifier les questions réglementaires relatives aux stablecoins, aux paiements, à l'intermédiation, au séquestre, aux transferts et au KYC.

Ne pas prétendre qu'un système non-custodial dispense automatiquement de toute obligation réglementaire.

---

# 21. ARCHITECTURE DE LA BASE DE DONNÉES

Concevoir une base de données robuste.

Entités principales :

- Users.
- UserProfiles.
- UserRoles.
- Permissions.
- KYCSubmissions.
- KYCDocuments.
- MarketplaceListings.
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

Prévoir les relations, contraintes, index, migrations et sauvegardes.

Les données financières doivent utiliser une précision numérique adaptée aux actifs numériques.

Éviter les calculs monétaires en virgule flottante.

Séparer les statuts métier, les statuts blockchain et les statuts de livraison.

---

# 22. DESIGN ET EXPÉRIENCE UTILISATEUR

KOLIS-BF doit être moderne, accueillant, professionnel et commercial.

KOLIS SUPERVISION ADMIN doit être sobre, analytique et orienté gestion.

Les deux applications doivent partager une identité visuelle cohérente.

Prévoir :

- Responsive design.
- PC.
- Tablettes.
- Smartphones.
- Tableaux.
- Graphiques.
- Filtres.
- Recherche.
- Pagination.
- Notifications.
- Modales.
- États de chargement.
- États vides.
- Gestion des erreurs.
- Accessibilité.

Ne crée aucun bouton décoratif sans action.

Toutes les interactions doivent être fonctionnelles.

---

# 23. TESTS ET QUALITÉ

Tester l'ensemble des parcours.

## KOLIS-BF

- Inscription.
- Connexion.
- KYC.
- Marketplace.
- Publication.
- Achat.
- Connexion wallet.
- Paiement testnet.
- Dépôt escrow.
- Livraison.
- Confirmation.
- Libération.
- Litige.
- Remboursement.
- Historique.

## KOLIS SUPERVISION ADMIN

- Connexion Super Admin.
- Création d'administrateur.
- Gestion des permissions.
- Connexion administrateur.
- Validation KYC.
- Gestion utilisateurs.
- Gestion transactions.
- Gestion litiges.
- Consultation des preuves.
- Audit.

## BLOCKCHAIN

Tester séparément :

BNB TESTNET :

- USDT de test.
- USDC de test.
- Dépôts.
- Libérations.
- Remboursements.
- Litiges.

TRON TESTNET :

- USDT de test.
- Dépôts.
- Libérations.
- Remboursements.
- Litiges.

Tester également les erreurs, les doublons, les mauvais tokens, les mauvais réseaux et les autorisations invalides.

Aucun résultat de test ne doit être inventé.

---

# 24. MÉTHODE DE DÉVELOPPEMENT : TU DOIS ALLER JUSQU'AU BOUT

Cette instruction est particulièrement importante.

Je ne souhaite pas que tu te contentes de me donner un rapport d'audit, une architecture théorique ou des recommandations.

Je veux que tu développes directement les deux applications.

Tu dois prendre les décisions techniques nécessaires de manière autonome, en respectant les exigences de ce document.

## PHASE 1 — AUDIT ET INVENTAIRE

- Examiner tous les ZIP.
- Analyser les technologies.
- Examiner les données.
- Identifier les fonctionnalités.
- Identifier les risques.
- Préparer les sauvegardes.

## PHASE 2 — ARCHITECTURE

- Définir les deux projets.
- Définir le backend.
- Définir la base de données.
- Définir les API.
- Définir les permissions.
- Définir les services.
- Définir les modèles de données.

## PHASE 3 — LANDING PAGE

Développer la landing page complète de KOLIS-BF.

## PHASE 4 — AUTHENTIFICATION ET KYC

Développer les comptes, l'authentification et le système KYC.

## PHASE 5 — MARKETPLACE

Développer les espaces acheteurs et vendeurs.

## PHASE 6 — TRANSACTIONS

Développer le moteur transactionnel.

## PHASE 7 — BLOCKCHAIN ET ESCROW TESTNET

Développer les smart contracts BNB et TRON, les connexions wallets, les paiements et les mécanismes d'arbitrage.

Réaliser les tests sur testnets.

## PHASE 8 — MESSAGERIE ET LITIGES

Développer les conversations, les preuves et les procédures de résolution.

## PHASE 9 — HISTORIQUE ET NOTIFICATIONS

Développer les fonctionnalités de suivi.

## PHASE 10 — SUPERVISION ADMIN

Développer les interfaces Super Admin et administrateurs.

## PHASE 11 — SYNCHRONISATION

Vérifier les échanges entre les deux applications.

## PHASE 12 — TESTS ET CORRECTIONS

Exécuter les tests, corriger les défauts et améliorer les performances.

## PHASE 13 — LIVRAISON

Fournir un environnement complet et fonctionnel permettant de lancer et tester les deux applications.

Documenter les commandes d'installation, de lancement, de migration, de test et de configuration.

### IMPORTANT : NE T'ARRÊTE PAS APRÈS L'AUDIT

Après la phase d'audit, poursuis directement le développement.

Ne me demande pas de valider chaque petite décision technique.

Tu as la liberté de choisir les solutions les plus pertinentes.

En revanche, demande mon autorisation avant :

- Toute suppression destructive de données.
- Toute modification irréversible.
- Tout déploiement Mainnet.
- Toute opération financière réelle.
- Toute décision qui modifie fondamentalement le modèle économique ou le fonctionnement du séquestre.

Si une fonctionnalité dépend d'un service externe ou d'identifiants que je ne possède pas encore, développe son architecture, son interface, son mode test et sa documentation, puis indique précisément ce qui nécessite une configuration externe.

Ne bloque pas tout le développement à cause d'une intégration externe non disponible.

---

# 25. LIVRABLES FINAUX OBLIGATOIRES

À la fin du développement, je veux disposer de :

1. Application KOLIS-BF fonctionnelle.
2. Application KOLIS SUPERVISION ADMIN fonctionnelle.
3. Backend centralisé.
4. Base de données commune.
5. API documentée.
6. Authentification.
7. KYC.
8. Marketplace.
9. Système transactionnel.
10. Connexion wallets.
11. Smart contracts BNB testnet.
12. Smart contracts TRON testnet.
13. Système de séquestre.
14. Système de litiges.
15. Mécanisme d'arbitrage.
16. Messagerie P2P.
17. Historique.
18. Gestion Super Admin.
19. Gestion administrateurs.
20. Tests automatisés.
21. Documentation.
22. Guide d'installation.
23. Guide de lancement.
24. Guide de configuration.
25. Rapport des fonctionnalités réellement testées.

Les applications doivent pouvoir être lancées localement sur mon PC.

Créer des données de démonstration clairement identifiées comme telles lorsque cela est nécessaire.

Ne jamais mélanger les données fictives avec les transactions réelles.

---

# 26. RÈGLES FINALES

Respecte impérativement les principes suivants :

1. Préserver les données existantes.
2. Améliorer les interfaces sans copier aveuglément les ZIP.
3. Développer réellement les fonctionnalités.
4. Ne pas créer de faux boutons.
5. Ne pas simuler les paiements réels.
6. Ne jamais demander les clés privées des utilisateurs.
7. Ne jamais détenir les fonds des utilisateurs.
8. Garder les fonds dans les smart contracts autonomes.
9. Séparer les contrats BNB et TRON.
10. Prendre en charge exclusivement USDT BEP20, USDC BEP20 et USDT TRC20.
11. Développer et tester d'abord sur testnets.
12. Ne jamais déployer automatiquement sur Mainnet.
13. Respecter les permissions administratives.
14. Protéger les données KYC.
15. Journaliser les actions sensibles.
16. Tester les véritables parcours.
17. Corriger les erreurs avant la livraison.
18. Documenter les fonctionnalités inachevées.
19. Ne jamais inventer des résultats de tests.
20. Privilégier la sécurité, la stabilité et la qualité.

# 27. OBJECTIF FINAL

Je veux construire un véritable écosystème logiciel :

KOLIS-BF : une plateforme moderne de commerce, de livraison et de transactions sécurisées, utilisant des stablecoins et des smart contracts autonomes.

KOLIS SUPERVISION ADMIN : une plateforme privée de supervision permettant au propriétaire et aux administrateurs autorisés de gérer les utilisateurs, les KYC, les transactions, les litiges et l'ensemble des opérations.

Les deux applications doivent être professionnelles, synchronisées, fiables et évolutives.

Je veux pouvoir expérimenter le fonctionnement complet sur mon PC et sur les réseaux blockchain de test avant d'envisager une mise en production.

## INSTRUCTION DE DÉMARRAGE

Commence maintenant.

Analyse les fichiers ZIP fournis, établis l'inventaire, prépare l'architecture, puis développe progressivement les deux applications.

Ne te limite pas aux recommandations.

CODE DIRECTEMENT.

Teste.

Corrige.

Améliore.

Documente.

Et poursuis jusqu'à obtenir deux applications fonctionnelles, testables et prêtes pour une validation avant leur mise en production.

La qualité du résultat final est prioritaire.

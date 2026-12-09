# Audit de l'existant — archives fournies (Phase 1)

Date : 2026-12-09. Archives examinées en lecture seule, **conservées intactes à la
racine du dépôt** (elles constituent la sauvegarde de référence) :

| Archive | Fichiers | Contenu |
|---|---|---|
| `Kolis-BF-main (1).zip` | 444 | Application web KOLIS BF + prototype Android + base SQLite |
| `Supervision-Admin-KOLIS-BF--main.zip` | 435 | « KOLIS Admin Command Center » (Next.js) |

## 1. KOLIS BF (ancienne version)

| Élément | Constat |
|---|---|
| Frontend | React 19, Vite 6, TypeScript, Tailwind CSS 3 (≈ 40 vues : landing, marketplace, escrow, KYC, chat P2P, litiges, historique, wallet) |
| Backend | Express 4 (JavaScript), ~20 modules de routes, ~10 000 lignes |
| Base | SQLite (`better-sqlite3`) ou Turso (`libsql`), `kolis_web.db` (24 tables) |
| Blockchain | `viem`, **BNB Smart Chain uniquement (USDT BEP20)**, contrat `KolisEscrowV2.sol` |
| Sécurité | jetons HMAC, CSP, anti-CSRF, rate limiting, TOTP, chiffrement AES-256-GCM, journal d'audit chaîné SHA-256 |
| Tests | 30 suites Node (≈ 1 400 assertions annoncées) |
| Android | prototype Kotlin/Compose « non compilé » selon son propre README |
| Volume | ≈ 42 000 lignes (hors Android) |

### Données présentes dans `kolis_web.db`

Uniquement des **données de démonstration** (aucune donnée réelle d'utilisateur) :

| Table | Lignes | Nature |
|---|---|---|
| `users` | 4 | comptes démo (acheteur, vendeur, admin, owner), sans mot de passe |
| `products` | 4 | annonces démo (Faso Dan Fani, smartphone, karité, kit solaire) |
| `escrow_orders` | 1 | commande démo `KB-2026-0042` |
| `audit_logs` | 1 | `SYSTEM_INITIALIZED` |
| `pg8_queue` | 1 | SMS de bienvenue démo |
| autres (KYC, litiges, paiements…) | 0 | vides |

Ces données sont reprises par `npm run db:import-legacy -- --source <kolis_web.db>`
(simulation par défaut, `--apply` pour écrire ; voir `docs/DEPLOYMENT.md`). Le fichier
d'origine est ouvert en lecture seule et n'est jamais modifié. Toute ligne source est
archivée dans `legacy_records` (secrets masqués) ; seuls les comptes acheteur/vendeur
(utilisateurs de démonstration sans mot de passe ni KYC) et les produits (annonces de
démonstration en brouillon) sont recréés, marqués `is_demo = 1`. Les comptes ADMIN/OWNER,
la commande `KB-2026-0042` (aucun dépôt blockchain), les journaux et la file d'envoi
sont archivés sans être transformés.

### Règles métier existantes conservées

- **Politique tarifaire** (`shared/pricing.js`) : minimum 1 000 FCFA sur le prix des
  produits ; frais **fixes payés par l'acheteur en supplément** ; stablecoin : 0,10
  jusqu'à 10,00 inclus, 1,00 au-delà ; le vendeur reçoit le prix intégral ; frais
  retenus si le vendeur touche quelque chose, rendus à l'acheteur sinon. Changer ce
  modèle relève de la décision du propriétaire : il est **repris tel quel**.
- Séparation des quatre notions de livraison : déclaration vendeur, déclaration en
  chaîne, preuve transporteur, confirmation acheteur.
- Partage en points de base (`buyerBps`) lors d'une sentence, sans autre
  destinataire possible que l'acheteur et le vendeur.
- Journal d'audit chaîné par empreintes SHA-256.

### Écarts avec le cahier des charges V2.0

| Écart | Gravité |
|---|---|
| Contrat à **arbitre unique** (`resolveDispute` par une seule adresse) : un administrateur seul décide d'une opération financière | Bloquant (CLAUDE.md §12) |
| Contrat acceptant le **BNB natif** et n'importe quel token (pas de liste blanche) | Bloquant (§9) |
| Pas de TRON, pas d'USDC BEP20 | Bloquant (§9) |
| `transferOwnership` permet de remplacer l'arbitre à volonté, sans délai | Majeur |
| Montants stockés en `REAL` (`amountUsdt 75.0`) | Majeur (pas de flottants) |
| Rôles admin dans la même table que les utilisateurs publics | Majeur (§15) |

## 2. KOLIS Admin Command Center (ancienne supervision)

| Élément | Constat |
|---|---|
| Stack | Next.js 15 (App Router), TypeScript strict, Tailwind 4, shadcn/ui, Zod |
| Données | **Base propre Supabase PostgreSQL**, alimentée par webhooks signés depuis KOLIS BF (copie miroir) |
| Auth | OWNER unique via `/setup` + jeton d'installation, ADMIN sur invitation, TOTP obligatoire, scrypt, révocation de sessions |
| Modules | KYC, litiges, trésorerie Mobile Money, file de synchronisation, audit chaîné, équipe |
| IA | Vercel AI SDK, analyse KYC et assistant d'arbitrage (dépendance externe OpenAI) |
| Volume | ≈ 29 000 lignes |

Aucune donnée : le projet s'appuie sur une base Supabase distante non fournie, et sur
une base en mémoire en mode démo.

### Écart principal

La supervision possède **sa propre base**, synchronisée par webhooks. Le cahier des
charges impose **une base commune derrière un backend central** et interdit que la
cohérence dépende d'une synchronisation fragile. Le modèle « miroir » est donc
abandonné au profit d'un accès direct à l'API centrale.

## 3. Décision de migration

Les deux anciens projets ont des modèles de données incompatibles (SQLite camelCase
d'un côté, PostgreSQL miroir de l'autre) et ne couvrent ni TRON, ni USDC, ni
l'arbitrage multisignature, ni la séparation des statuts. Adapter 70 000 lignes à un
nouveau modèle aurait coûté plus cher et aurait produit un ensemble moins cohérent.

**Décision** : construire un monorepo neuf, avec un backend central unique et deux
frontends, en reprenant de l'existant :

- l'identité visuelle (vert KOLIS `#059669`, dégradé `#0f766e → #10b981`, logo colis
  isométrique et sceau, polices Inter et Plus Jakarta Sans) ;
- les règles métier listées au §1 (tarifs, frais, partage, notions de livraison) ;
- les mécanismes de sécurité éprouvés (scrypt, TOTP, AES-256-GCM, audit chaîné,
  jeton d'installation du propriétaire, révocation de sessions) ;
- les données de démonstration, importées et marquées comme telles.

Les archives restent dans le dépôt, sans modification.

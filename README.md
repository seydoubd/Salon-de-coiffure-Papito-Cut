# Papito Cut · Caisse et gestion de salon de coiffure

Application web de caisse (POS) et de gestion pour salon de coiffure : encaissement, clients, coiffeurs et commissions, prestations, forfaits prépayés, rendez-vous, caisse physique, dépenses, statistiques. Pensée pour tablette et téléphone, utilisable au comptoir.

**Stack :** Next.js 16 (App Router) · TypeScript strict · Tailwind CSS 4 · composants type shadcn/Radix · Zod · React Hook Form · TanStack Query · Drizzle ORM · PostgreSQL (Supabase) · Vercel.

## Flux métier

```
Client → Prestations → Coiffeur → Panier → Paiement → Vente → Caisse → Comptabilité → Statistiques
```

Chaque vente met à jour automatiquement le chiffre d'affaires, la caisse du jour, le CA et les commissions par coiffeur, l'historique du client et les rapports. Une vente n'est jamais supprimée : elle est corrigée, remboursée ou annulée avec un motif, et tout est tracé dans le journal d'audit.

## Modules

| Module                                                                                                       | Chemin                                             | État                |
| ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- | ------------------- |
| Tableau de bord                                                                                              | `/`                                                | ✅                  |
| Caisse (POS) avec tiroir sur le même écran (ouverture, entrées/sorties, clôture, écarts) ; journal de caisse | `/caisse`, `/caisse/journal`                       | ✅                  |
| Transactions : correction, remboursement, annulation                                                         | `/ventes`                                          | ✅                  |
| Clients (fiche, historique, forfaits)                                                                        | `/clients`                                         | ✅                  |
| Coiffeurs (performances, commissions, paiement)                                                              | `/coiffeurs`                                       | ✅                  |
| Carte de fidélité à tampons (caisse, reçu, fiche client, page client publique)                               | `/parametres?onglet=fidelite`, `/fidelite/[token]` | ✅                  |
| Relances WhatsApp des clients absents                                                                        | `/relances`, `/parametres?onglet=relances`         | ✅                  |
| Prestations, catégories, forfaits prépayés                                                                   | `/prestations`                                     | ✅                  |
| Rendez-vous (jour par coiffeur, semaine, mobile)                                                             | `/rendez-vous`                                     | ✅                  |
| Dépenses (justificatif photo)                                                                                | `/depenses`                                        | ✅                  |
| Impression des tickets 58/80 mm                                                                              | `/recu/[id]`                                       | ✅                  |
| Comptabilité, rapports et exports CSV/XLSX/PDF                                                               | `/comptabilite`, `/rapports`                       | 🚧 en cours         |
| Paramètres, utilisateurs, journal d'audit                                                                    | `/parametres`                                      | 🚧 en cours         |
| Stock                                                                                                        | —                                                  | architecture prévue |

## Rôles

| Rôle                   | Accès                                              |
| ---------------------- | -------------------------------------------------- |
| `OWNER` (propriétaire) | tout, y compris rémunérations et paramètres        |
| `MANAGER`              | gestion quotidienne, rapports, équipe              |
| `CASHIER` (caisse)     | caisse, clients, rendez-vous, ses propres dépenses |
| `STYLIST` (coiffeur)   | ses rendez-vous et ses performances                |

Les permissions sont définies à un seul endroit (`src/lib/domain/permissions.ts`) et vérifiées côté serveur à chaque action.

## Démarrage local

Prérequis : Node.js 20+ et une base PostgreSQL (locale ou Supabase).

```bash
npm install
cp .env.example .env          # puis renseigner DATABASE_URL et DIRECT_URL
npm run db:migrate            # crée les tables
npm run db:seed               # (facultatif) données de démonstration
npm run dev                   # http://localhost:3000
```

Sans données de démo, ouvrez `/setup` pour créer le salon et le compte propriétaire. La page se ferme d'elle-même une fois le premier compte créé.

**Comptes de démonstration** (mot de passe `demo1234`) : `proprietaire@salon.demo`, `manager@salon.demo`, `caisse@salon.demo`, `awa@salon.demo`. Ne chargez pas ces données sur la base de production.

## Scripts

| Commande                          | Rôle                                                                                                                                          |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev` / `build` / `start` | développement, build, production                                                                                                              |
| `npm run check`                   | typecheck + lint + tests unitaires                                                                                                            |
| `npm test`                        | tests unitaires et d'intégration (base dédiée, `TEST_DATABASE_URL`, par défaut `salon_test` locale)                                           |
| `npm run test:e2e`                | tests de bout en bout Playwright (ordinateur et mobile) sur une base locale fraîchement chargée : `npm run db:reset && npm run db:seed` avant |
| `npm run db:generate -- --name X` | génère une migration après modification de `schema.ts`                                                                                        |
| `npm run db:migrate`              | applique les migrations                                                                                                                       |
| `npm run db:seed`                 | charge les données de démonstration                                                                                                           |
| `npm run db:reset`                | vide et recrée la base **locale** (refuse une base distante)                                                                                  |
| `npm run format`                  | Prettier                                                                                                                                      |

## Architecture

Le code est découpé en couches, chacune avec une seule responsabilité. Une couche n'appelle que celles en dessous d'elle.

```
src/
├─ app/                 Routes Next.js (pages, layouts, routes API). Aucune logique métier.
│  ├─ (auth)/           Connexion, création du salon
│  ├─ (app)/            Écrans de l'application (protégés)
│  ├─ api/              Routes HTTP (fichiers, données client pour la caisse)
│  └─ recu/[id]/        Ticket imprimable
├─ components/          Interface React, rangée par module (pos/, customers/, cards/…)
│  └─ ui/               Composants de base (boutons, champs, dialogues)
├─ hooks/               Hooks React côté client
├─ lib/
│  ├─ domain/           Règles métier pures, sans base ni React (argent, commissions, dates, forfaits, permissions)
│  ├─ validators/       Schémas Zod partagés client/serveur
│  └─ printing/         Mise en page des tickets, encodage ESC/POS, Bluetooth
└─ server/              Code serveur uniquement (import "server-only")
   ├─ actions/          Server Actions : authentifient, vérifient la permission, valident, appellent un service
   ├─ services/         Cas d'usage métier transactionnels (vente, remboursement, clôture de caisse…) + audit
   ├─ queries/          Lectures (listes, tableaux de bord, statistiques)
   ├─ auth/             Sessions, mots de passe
   └─ db/               Schéma Drizzle et connexion
drizzle/                Migrations SQL versionnées
scripts/                migrate, seed, reset
tests/                  unit/ (règles pures), integration/ (services sur une vraie base), e2e/ (Playwright)
docs/                   Déploiement, impression, forfaits
```

Conventions :

- **Argent** en entiers FCFA, **taux** en points de base (1 % = 100). Jamais de flottants pour les montants.
- Les prix sont **figés sur chaque ligne de vente** : modifier une prestation ne change pas l'historique.
- Toute écriture passe par `runAction(permission, handler)` puis par un service qui reçoit un `ServiceContext` (salon, utilisateur) et écrit dans une transaction avec son entrée d'audit.
- Chaque requête est cloisonnée par `salonId`. La RLS Supabase bloque tout accès direct par l'API Data : seul le serveur lit la base.
- Aucun secret côté client. Les variables d'environnement ne sont lues que dans `src/server` et `scripts/`.
- TypeScript strict, ESLint, Prettier. `npm run check` doit passer avant chaque commit.

## Documentation

- [Déploiement Supabase + Vercel](docs/deploiement.md)
- [Impression des tickets (Wi-Fi, USB, Bluetooth)](docs/impression.md)
- [Forfaits prépayés](docs/forfaits.md)
- [Relances des clients absents](docs/relances.md)

# Déploiement : Supabase + Vercel

L'application tourne entièrement sur Vercel et utilise uniquement la base PostgreSQL de Supabase. Les justificatifs de dépenses sont stockés en base (3 Mo maximum par fichier) : aucun bucket Storage n'est nécessaire.

## 1. Créer la base Supabase

1. Sur [supabase.com](https://supabase.com), créer un projet. Choisir une région proche (par exemple `eu-central-1` ou `eu-west-3`) et noter le mot de passe de la base.
2. Dans **Project Settings → Database → Connection string**, copier :
   - l'URL du **pooler en mode transaction** (port `6543`) : ce sera `DATABASE_URL` ;
   - l'URL en **mode session / directe** (port `5432`) : ce sera `DIRECT_URL`.
3. Sur votre poste, créer `.env` à partir de `.env.example` avec ces deux URL, puis appliquer les migrations :

   ```bash
   npm install
   npm run db:migrate
   ```

   La migration `0001_security_rls` active la Row Level Security sur toutes les tables et retire les droits aux rôles `anon` et `authenticated` : l'API Data de Supabase (clé publique) ne donne accès à rien. Seul le serveur Next.js lit la base.

4. Ne lancez **pas** `npm run db:seed` sur la base de production : il crée des comptes de démonstration au mot de passe connu.

## 2. Déployer sur Vercel

1. Sur [vercel.com](https://vercel.com), **Add New → Project**, importer le dépôt GitHub.
2. Framework : Next.js (détecté). Aucune commande à changer.
3. **Environment Variables** (Production et Preview) :

   | Variable       | Valeur                                                                 |
   | -------------- | ---------------------------------------------------------------------- |
   | `DATABASE_URL` | URL du pooler Supabase, port `6543`                                    |
   | `DIRECT_URL`   | URL directe Supabase, port `5432` (utilisée seulement par les scripts) |

4. Déployer. Choisir la même région de fonctions que la base (**Settings → Functions → Region**) pour limiter la latence.
5. Ouvrir `https://<votre-app>.vercel.app/setup` et créer le salon et le compte propriétaire. La page `/setup` se ferme automatiquement ensuite.
6. Ajouter l'équipe, les prestations et les forfaits depuis l'application.

## 3. Mises à jour

À chaque changement du schéma, une migration SQL est ajoutée dans `drizzle/`. Sur Vercel, elle s'applique automatiquement pendant le déploiement de production (script `vercel-build`), avec les variables `DIRECT_URL` ou `DATABASE_URL` déjà configurées. Si elle échoue, le déploiement échoue et la version précédente reste en ligne. Les déploiements Preview ne modifient jamais la base.

Ailleurs que sur Vercel, la lancer avant de déployer :

```bash
DATABASE_URL=... DIRECT_URL=... npm run db:migrate
```

Les migrations sont additives et s'appliquent une seule fois (table `drizzle.__drizzle_migrations`).

## 4. Sauvegardes

Supabase sauvegarde la base chaque jour sur les offres payantes. Sur l'offre gratuite, faire un export régulier (`pg_dump "$DIRECT_URL" > sauvegarde.sql`) et exporter les rapports mensuels depuis `/rapports`.

## Sécurité

- Aucun secret n'est exposé au navigateur : il n'y a aucune variable `NEXT_PUBLIC_*`.
- Mots de passe hachés (bcrypt), sessions en cookie `httpOnly`, `secure` en production.
- Les permissions par rôle sont vérifiées côté serveur à chaque action et chaque requête est cloisonnée par salon.
- Les ventes ne sont jamais supprimées ; corrections, remboursements et annulations exigent un motif et sont journalisés.

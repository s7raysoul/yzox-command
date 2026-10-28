# Yzox Command

Veille des mises à l'enquête et des appels d'offres en Suisse romande (VD, FR, VS, GE, NE) pour les entreprises du groupe.

- Sources de données : [docs/sources.md](docs/sources.md)
- Plan de construction : [docs/plan.md](docs/plan.md)

## Démarrer en local

Prérequis : Docker Desktop lancé, Node.js et pnpm.

```bash
pnpm install
pnpm supabase start      # base de données locale (ports 563xx)
pnpm dev                 # application sur http://localhost:3000
```

Copier `.env.example` en `.env.local` et le remplir avec les valeurs de `pnpm supabase status`.

## Comptes utilisateurs

Les inscriptions publiques sont fermées. Pour créer un compte :

```bash
pnpm user:create prenom@exemple.ch MotDePasse
```

## Collecte des projets

```bash
pnpm collect                     # toutes les sources autorisées (simap, Vaud, Genève)
pnpm collect simap               # une seule source
pnpm collect --dry-run ne_sitn   # lit une source sans rien enregistrer
```

On peut aussi lancer la collecte avec le bouton « Lancer la collecte » du tableau de bord. Chaque passage est consigné dans la table `collector_runs`.

## Analyse par l'IA

Il faut renseigner `ANTHROPIC_API_KEY` dans `.env.local`.

```bash
pnpm analyze --limit 20          # analyse les 20 projets les plus récents pas encore analysés
pnpm analyze --limit 2000        # analyse tout le reste
```

## Dossiers d'appel d'offres

Sur la fiche d'un appel d'offres (`/projets/<id>`), on dépose le dossier téléchargé sur simap : ZIP, PDF, Word ou Excel, 50 Mo au maximum. L'IA le lit et remplit une fiche complète : dates clés, lots, critères, conditions, quantités, points d'attention, liste de contrôle, adéquation par entreprise.

- Les fichiers ne sont pas conservés : seuls la fiche et la liste des fichiers lus sont gardés (table `tender_dossiers`).
- Le modèle par défaut est `claude-opus-5-5`, environ 0,10 USD pour un petit dossier et autour de 1 USD pour un dossier de 100 pages. Pour en choisir un autre, ajouter `DOSSIER_MODEL=claude-haiku-5-5` dans `.env.local`.
- Les plans, images et anciens formats Office (`.doc`, `.xls`) ne sont pas lus. Ils sont signalés comme ignorés.

Pour l'analyse des projets, le modèle par défaut est `claude-opus-5-5`. Pour en choisir un autre, ajouter `ANALYSIS_MODEL=claude-haiku-5-5` dans `.env.local`. Le coût estimé s'affiche à la fin de chaque passage.

## Commandes utiles

| Commande | Rôle |
|---|---|
| `pnpm supabase status` | Adresses et clés de la base locale |
| `pnpm supabase db reset` | Recrée la base (migrations et entreprises de départ) |
| `pnpm db:types` | Régénère les types TypeScript après une migration |
| `pnpm typecheck` / `pnpm lint` | Vérifications du code |

Studio Supabase (pour voir les données) : http://127.0.0.1:56323

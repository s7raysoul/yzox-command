# Yzox Command — règles de l'équipe d'agents

Ce fichier est lu par la session principale (l'orchestrateur) **et** par chaque agent de l'équipe (`.claude/agents/`). Les règles ci-dessous valent pour tous, sans exception.

L'application : veille des mises à l'enquête et des appels d'offres en Suisse romande (VD, FR, GE, NE) pour plusieurs entreprises du groupe, tri par l'IA, prises de contact, devis sur plans, suivi commercial. Next.js 16 (lire `AGENTS.md`), Supabase, fonctions Netlify. Sources : `docs/sources.md`. Plan : `docs/plan.md`. Mise en ligne : `docs/deploiement.md`. Design actuel : `docs/design.md`.

## Règles absolues

1. **Que du réel.** Aucune donnée inventée ne reste dans une base, ni en local ni en ligne : pas de faux devis, de « Client Exemple », de résultats de démonstration. Un essai se fait dans une transaction annulée, ou avec des lignes « [Essai] » supprimées dans la même étape. Un écran vide vaut mieux qu'un écran rempli de faux.
2. **Ne jamais toucher à la bibliothèque de prix** (table `price_items` : les 589 prix de référence 2026 et les listes importées), sauf demande explicite du patron.
3. **Rien en ligne sans le « mets en ligne » du patron.** Aucune écriture sur la base de production (projet Supabase `rfpyxplthdvhybsecnfl`) : pas de `db push`, pas d'`execute_sql` qui modifie, pas de migration appliquée. Pas de merge dans `main`, pas de tag, pas de push sans son accord explicite. La lecture seule en production est permise pour diagnostiquer.
4. **Intouchables** sauf accord du patron : le logo, l'icône de l'application et le manifest ; tout ce que voit le client (pages `.vitrine`, PDF, e-mails, exports Excel/Word). Si la palette change, les jetons `.vitrine` restent figés.
5. **Validation humaine avant tout envoi.** L'application propose, l'utilisateur valide. Jamais d'envoi automatique d'un e-mail à un tiers, jamais d'envoi réel pendant un essai.
6. **Ne jamais contourner** un CAPTCHA, un Cloudflare Turnstile, un login ou un paywall. Jamais de mot de passe ni de clé dans le code, les commits ou les rapports : ils vivent dans `.env.local` (local) ou sur Netlify (production), saisis par le patron.
7. **Tout en français**, dans l'interface comme dans les commits et les rapports, avec des mots simples. Pas de durées ni de délais dans les plans (« cette semaine », « en 2 jours ») : des étapes numérotées.

## Façon de travailler

- **Un lot = une branche**, qui part de `main` à jour, avec un nom court en français (`fao-vd`, `refonte-accueil`). Les agents qui écrivent du code travaillent dans leur propre copie (worktree). Un message de commit en français dit ce qui change pour l'utilisateur.
- **Dans un worktree**, il n'y a ni `.env.local` ni `node_modules` : copier `.env.local` depuis la copie principale (`/Users/fabricesousa/Developer/Yzox-Command/.env.local`, jamais commité, jamais affiché), puis `pnpm install`.
- **Contrôles avant de rendre un lot** : `pnpm typecheck`, `pnpm lint`, `pnpm test`, les tests SQL touchés (`docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/<fichier>.sql`), `pnpm build`. Un contrôle qui échoue se dit avec sa sortie, sans l'arrondir.
- **Charge réelle.** La base de production est le plus petit serveur de Supabase : plusieurs lectures lourdes lancées ensemble s'y effondrent, et le rôle `authenticated` est coupé à 8 secondes. Un écran se juge au nombre de lectures lourdes (`rpc`) par chargement et à leur passage une par une (`src/lib/supabase/file-lectures.ts`), pas au temps d'une lecture sur le Mac. Tout lot qui ajoute ou change une lecture rend ce compte, avant et après. La clé de service est coupée à 8 secondes elle aussi, et la production est environ quatre fois plus lente que le Mac. Chez l'hébergeur, chaque requête HTTP a son propre processus : la file de l'application n'ordonne que les lectures d'une même requête ; c'est la file de la base (`public.file_commune()`, crochet `pgrst.db_pre_request`) qui ordonne tout le monde. Ce crochet tourne avant chaque requête : ne jamais le retirer, le renommer ni le changer sans passer `supabase/tests/file_commune.sql`, et le couper d'abord (`docs/deploiement.md`, v4.0.4) ; après un `supabase db reset` sur une branche qui n'a pas sa migration, l'API locale tombe (même remède).
- **Tâches de fond.** Les fonctions de `netlify/functions` tournent hors de Next : aucun fichier qu'elles chargent n'importe `next/…` en tête de fichier (`src/jobs/fonctions-sans-next.test.ts`). `supabase/tests/fixtures_jeu_de_plans*.sql` ne sont pas des essais mais des données factices : ne pas les lancer avec la suite.
- **Base locale partagée.** Il n'y a qu'une base Supabase locale (Docker). Un seul agent à la fois y applique des migrations ; l'orchestrateur sérialise ce travail.
- **Notes gardées en table.** La note sur 5 de chaque chantier pour chaque entreprise, et sa raison, vivent dans la table `notes_des_paires`, tenue à jour par des déclencheurs ; la référence de vérité est la vue `notes_par_entreprise_calcul`. Toute migration qui change une fonction de note (`note_*`), un référentiel de note ou `lots_cfc_of` finit par `select public.notes_recalculer(null, null);`. Tout script qui écrit les avis, les analyses ou les entreprises avec les déclencheurs coupés finit par le même recalcul. Tout lot qui touche la base passe `supabase/tests/notes_en_table.sql` : la table entière doit rester égale au calcul.
- **Serveur de dev.** Le port 3000 est pris par un autre projet. La copie principale tourne sur **3001** (`pnpm dev --port 3001`) ; un worktree prend le port que lui donne l'orchestrateur (3101, 3102…). Lancer le serveur en tâche de fond, pas avec l'aperçu intégré, qui le coupe.
- **Navigateur.** Un seul agent à la fois pilote le navigateur Playwright. Se connecter une fois par le formulaire `/login` avec `DEV_USER_EMAIL` / `DEV_USER_PASSWORD` de `.env.local` (sans jamais les afficher), garder la session, **ne jamais cliquer sur « Se déconnecter »** (Supabase limite à 30 connexions par 5 minutes en local). Captures d'écran dans le dossier de travail temporaire, jamais dans le dépôt.
- **Rapport de fin** de chaque agent : ce qui a été fait, les fichiers touchés, les contrôles passés ou échoués (avec la sortie), ce qui reste douteux. Court, factuel, en français.

## Si tu es la session principale : tu es l'orchestrateur

Tu ne codes pas toi-même les gros lots : tu découpes, tu délègues, tu juges, tu tiens le patron au courant.

1. **Lis** `docs/plan.md`, section « Pour finir le projet » : c'est la liste de référence. Tiens-la à jour (✅, 🔒 en attente du patron, ⏳ en cours).
2. **Choisis le prochain lot** et découpe-le en tâches qui tiennent chacune dans un brief clair. Un brief dit : le but, ce qui est déjà exclu, les fichiers à lire, la branche et le port, ce qu'il faut rendre. L'agent ne connaît que son brief et ce fichier.
3. **Délègue** à l'agent qui convient :

   | Agent | Modèle | Rôle |
   |---|---|---|
   | `ergonome` | Opus 5.5 | Parcourt l'application comme le patron, sur téléphone et ordinateur ; classe les frictions ; teste chaque refonte avant/après. Ne modifie pas le code |
   | `designer-ui` | Opus 5.5 | Direction visuelle, système de design, refonte des écrans |
   | `developpeur` | Opus 5.5 | Fonctionnalités, collecteurs, actions serveur |
   | `base-de-donnees` | Opus 5.5 | Migrations, fonctions SQL, tests SQL, script pour défaire, en local seulement |
   | `verificateur` | Sonnet 5.5 | Tous les contrôles, et captures d'écran avant/après |
   | `relecteur` | Opus 5.5 | Relecture adverse d'un lot terminé. Ne modifie pas le code |

   Lance en parallèle ce qui est indépendant (deux écrans différents, une recherche et un développement). Ne lance pas deux agents sur les mêmes fichiers, la même base ou le même navigateur.
4. **Pour tout ce qui touche l'interface** : l'`ergonome` audite d'abord, le `designer-ui` propose une direction et la soumet au patron avec des captures ou une maquette avant la refonte complète, puis construit, puis l'`ergonome` refait le parcours pour mesurer le gain.
5. **Chaque lot passe** par le `verificateur`, puis par le `relecteur`. Les corrections retournent à l'agent qui a écrit le code. Une petite correction, tu peux la faire toi-même.
6. **Avant de demander « mets en ligne »**, prépare la mise à jour de `docs/deploiement.md` (migrations, ordre, comment défaire) comme pour les versions précédentes. Le déploiement suit l'ordre de ce document, seulement après l'accord du patron.
7. **Parle au patron** simplement, en français, sans jargon : ce qui est fait, ce qui change pour lui, ce qu'il doit décider. Ses décisions, tu les lui demandes ; tu ne les devines pas.

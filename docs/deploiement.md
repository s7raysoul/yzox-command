# Mise en ligne sur Netlify

Le site tourne sur **Netlify** et les données sont dans **Supabase**. Les comptes et les clés sont à créer et à saisir par toi : Claude ne crée pas de compte et ne saisit pas de clé à ta place.

## 1. Base de données : Supabase

1. Crée un compte sur [supabase.com](https://supabase.com), puis **New project** :
   - nom : `yzox-command` ;
   - région : Europe, Zurich si elle est proposée ;
   - mot de passe de la base : garde-le pour toi.
2. Dans **Project Settings → API Keys**, repère :
   - le *Project URL* ;
   - la clé *publishable* ;
   - la clé *secret*.
3. Dans le terminal, depuis le dossier du projet :

   ```bash
   pnpm supabase login
   ```

   ```bash
   pnpm supabase link --project-ref <identifiant-du-projet>
   ```

   ```bash
   pnpm supabase db push --include-seed
   ```

   La première commande ouvre le navigateur pour te connecter. La deuxième demande le mot de passe de la base. La troisième crée toutes les tables et tes 5 entreprises.
4. Dans **Authentication → Sign In / Providers**, désactive *Allow new users to sign up* : seules les personnes que tu ajoutes pourront se connecter.

## 2. Le code sur GitHub (recommandé)

Crée un dépôt **privé** vide sur GitHub, par exemple `yzox-command`, et donne-moi son adresse : je pousse le code. Chaque mise à jour poussée sur GitHub sera ensuite déployée automatiquement par Netlify.

*Variante sans GitHub* : déployer depuis le Mac avec Netlify CLI (`netlify login`, puis `netlify deploy --build --prod`). Chaque mise à jour se redéploie alors à la main.

## 3. Netlify

1. Crée un compte sur [netlify.com](https://netlify.com), puis **Add new site → Import an existing project** et choisis le dépôt GitHub. La construction est détectée automatiquement (`netlify.toml`).
2. Dans **Site configuration → Environment variables**, ajoute :

| Variable | Valeur |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | *Project URL* de Supabase |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | clé *publishable* de Supabase |
| `SUPABASE_SECRET_KEY` | clé *secret* de Supabase |
| `ANTHROPIC_API_KEY` | une **nouvelle** clé créée sur console.anthropic.com |
| `ANALYSIS_MODEL` | `claude-haiku-5-5` |
| `ENCRYPTION_KEY` | à générer avec la commande ci-dessous |
| `JOB_SECRET` | à générer avec la même commande (une autre valeur) |
| `APP_URL` | l'adresse du site, par ex. `https://yzox-command.netlify.app` |

**Changer la clé Anthropic** (fait le 25.11.2026, la clé du 28.10.2026 arrivant à expiration). Erigo n'utilise qu'une clé : `ANTHROPIC_API_KEY`, chez l'hébergeur (variable secrète du site) et dans `.env.local`. Dans la console Anthropic, **Create key** en choisissant l'expiration **« Never »** (une durée choisie à la création ne se change plus, et une clé expirée ne se réactive pas : le tri des avis, les lettres et les devis s'arrêtent avec une erreur 401). Puis : 1. essayer la nouvelle clé par un appel gratuit (liste des modèles, compte de jetons sur les modèles de l'application) ; 2. `netlify env:set ANTHROPIC_API_KEY …` (jamais affichée ; la valeur relue par l'API est masquée, on compare ses 4 derniers caractères) ; 3. relancer une construction du site (`createSiteBuild`), hors de la chaîne du matin : une variable n'est prise en compte qu'à la construction suivante ; 4. mettre `.env.local` à jour ; 5. supprimer l'ancienne clé seulement après un premier appel réel réussi (le tri du matin suivant). La fédération d'identité (« Workload Identity Federation ») que propose la console ne s'applique pas : elle demande un fournisseur d'identité (AWS, Google Cloud, Azure, GitHub Actions, Kubernetes, Okta) que l'hébergeur actuel ne fournit pas.

   Facultatives (les valeurs par défaut conviennent) : `OFFER_MODEL` (`claude-haiku-5-5`), `DOSSIER_MODEL` (`claude-opus-5-5`), `FOLLOWUP_MODEL` (`claude-haiku-5-5`), `FOLLOWUP_DAYS` (`10`), `ARCHITECT_FINDER_MODEL` (`claude-sonnet-5-5`), `ESTIMATE_MODEL` (`claude-haiku-5-5`), `QUOTE_MODEL` (`claude-opus-5-5`).

   Facultatives, pour les **alertes** sur le téléphone (sans elles, le panneau « Alertes sur cet appareil » est masqué) : `NEXT_PUBLIC_VAPID_PUBLIC_KEY` et `VAPID_PRIVATE_KEY`, générées une seule fois sur le Mac avec `npx web-push generate-vapid-keys` (*Public Key* puis *Private Key* ; ne les change plus ensuite, sinon chacun doit réactiver ses alertes), et `VAPID_SUBJECT`, le contact donné aux services d'envoi (`mailto:` suivi d'une adresse de l'équipe ; par défaut l'adresse du site). La clé publique est lue à la construction : relance un déploiement après l'avoir ajoutée.

   Commande pour générer une valeur aléatoire :

   ```bash
   openssl rand -base64 32
   ```

3. Relance un déploiement (**Deploys → Trigger deploy**).
4. Dans Supabase, **Authentication → URL Configuration** : mets l'adresse Netlify comme *Site URL*, et ajoute `https://<adresse-du-site>/auth/confirm` dans *Redirect URLs* (lien des invitations de la page « Équipe »).
   - Les invitations partent du service d'e-mail par défaut de Supabase : il n'écrit qu'aux membres de l'organisation Supabase et quelques e-mails par heure seulement. Pour inviter des collègues, configure un serveur SMTP dans **Authentication → Emails → SMTP Settings** (par ex. la boîte Infomaniak d'une entreprise).
   - Facultatif : le modèle d'e-mail *Invite user* peut pointer directement vers `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite` ; le lien par défaut fonctionne aussi.
5. Vérifie que ton forfait Netlify inclut les **fonctions d'arrière-plan** (tâches longues) et les **fonctions planifiées** (collecte du matin).
6. Dans la console Anthropic, vérifie que la **recherche web** est autorisée pour l'organisation : elle sert à trouver l'e-mail des architectes.

## 4. Premier démarrage

1. **Ton compte** : dans Supabase, **Authentication → Users → Add user**, avec ton e-mail, un mot de passe et *Auto confirm user*. Le premier compte devient administrateur ; invite ensuite les collègues depuis la page **Équipe** du site.
2. **Collecte initiale** : connecte-toi au site et clique sur **Lancer la collecte** (**Paramètres**, panneau « Collecte »). Une tâche par source démarre en parallèle (30 jours d'historique la première fois), chacune suivie de l'analyse de ses projets. Relance le bouton une ou deux fois les heures suivantes, pour lire les derniers avis de Neuchâtel (60 PDF par passage) et finir l'analyse.

   *Variante depuis le Mac*, sans limite de durée : crée `.env.production.local`, avec les mêmes variables qu'à l'étape 3 sauf `APP_URL` et `JOB_SECRET`, puis lance `pnpm collect:prod` et `pnpm analyze:prod --limit 3000`.

3. Connecte-toi au site, complète les fiches entreprises et la section **Envoi des e-mails (Infomaniak)** de chacune, puis leur panneau **Vitrine client** (logo ou sceau, couleur facultative, signature d'avance du signataire, à tracer par un administrateur).

## Ensuite, chaque matin

Depuis la v4.0 (voir sa section ci-dessous ; jusque-là, la v3.5.1 prépare encore des brouillons à 5h45 UTC, fonction `daily-drafts`) :

- **5h UTC** (6h en hiver, 7h en été) : une collecte par source, chacune suivie de l'analyse des nouveaux projets (fonction `daily`), **si l'interrupteur « Collecte automatique chaque matin » des Réglages est allumé** (coupé, la tâche ne collecte rien et le dit) ; à la fin, s'il y a quelque chose à faire, une alerte sur les appareils abonnés, qui ouvre **Aujourd'hui**.
- Plus de brouillons préparés seuls : une lettre se prépare quand on garde un chantier pour une entreprise.
- **6h15 UTC** : relances des envois sans réponse et des permis délivrés (Vaud), à valider, jamais envoyées seules, même collecte arrêtée (fonction `daily-followups`) ; elle rattrape aussi l'alerte d'une collecte du matin arrêtée en route.
- **6h30 UTC** : e-mails des architectes qui manquent aux prises de contact à valider, cherchés sur le web (fonction `daily-architects`), si la collecte du matin est allumée.
- **6h45 UTC** : récapitulatif du matin envoyé à l'équipe, s'il est activé dans **Réglages** et s'il y a quelque chose à signaler (fonction `daily-digest`) ; collecte arrêtée, il ne parle que des rappels.
- Les boutons « Lancer la collecte » (Réglages), « Préparer avec l'IA » et le dépôt de dossier lancent des **tâches de fond** (15 minutes au maximum), suivies dans la page.

## Mettre à jour un site déjà en ligne

Quand une mise à jour ajoute des migrations (dossier `supabase/migrations/`), applique-les à la base en ligne **avant** de déployer le code :

```bash
pnpm supabase migration list --linked   # migrations pas encore appliquées : colonne « Remote » vide
pnpm supabase db push --linked
```

Mise à jour « fonctionnalités v2 » (29.10.2026) : 11 migrations, de `20261029100000_suivi_commercial.sql` à `20261029191000_acces_membres_equipe.sql`. Elles ajoutent les tables `follow_ups`, `architects`, `company_documents`, `app_settings`, `price_items`, `estimates`, `profiles`, `project_notes`, le dépôt privé `documents` et la nouvelle version de la vue `project_matches`. Les comptes déjà créés deviennent administrateurs ; les personnes invitées ensuite reçoivent le rôle choisi dans la page « Équipe ».

Mise à jour « devis sur plans » (31.10.2026) : 1 migration, `20261031100000_devis_plans.sql`. Elle ajoute la table `quotes`, la colonne `companies.logo_path`, le dépôt privé `logos` et le type de tâche `quote`. Les plans déposés pour un devis sont envoyés à Anthropic (Files API), puis supprimés dès leur lecture.

Mise à jour « numéro et conditions des devis » (31.10.2026) : 1 migration, `20261031140000_devis_numero_conditions.sql`. Elle ajoute le numéro des devis (`quotes.number`, « 2026-001 » par entreprise et par année, attribué par la base ; les devis existants sont numérotés dans l'ordre de création), la table `quote_counters` et les colonnes `companies.quote_validity_days` (30 jours) et `companies.quote_payment_terms` (« Payable à 30 jours net. »), à adapter sur la fiche de chaque entreprise.

Mise à jour « devis pour plusieurs entreprises » (31.10.2026) : 1 migration, `20261031150000_devis_groupe.sql`. Elle ajoute la colonne `quotes.group_id`, qui relie les devis créés ensemble pour plusieurs entreprises (mêmes plans, mêmes travaux) ; les devis existants n'ont pas de groupe.

Mise à jour « indexation des prix » (31.10.2026) : 1 migration, `20261031160000_indexation_prix.sql`. Elle ajoute la fonction `index_price_items`, qui applique une variation en pour cent à toute la bibliothèque de prix d'une entreprise (bouton « Appliquer » de la page « Bibliothèque de prix ») ; aucune donnée n'est modifiée par la migration.

Mise à jour « application installable et alertes » (31.10.2026) : 1 migration, `20261031170000_alertes.sql`. Elle ajoute la table `push_subscriptions` (un abonnement aux alertes par appareil, chacun ne voit que les siens) et la colonne `jobs.alerted_at` (une seule alerte par collecte du matin). Pour activer les alertes, ajoute les variables `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` et `VAPID_SUBJECT` sur Netlify (voir l'étape 3), relance un déploiement, puis active les alertes dans **Paramètres** sur chaque téléphone (sur iPhone, depuis l'application ajoutée à l'écran d'accueil).

Mise à jour « acceptation des devis en ligne » (31.10.2026) : 1 migration, `20261031180000_acceptation_devis.sql`. Elle ajoute les colonnes `quotes.accept_token_hash` (empreinte du jeton du lien d'acceptation envoyé au client), `quotes.accept_until` (fin de validité du devis envoyé), `quotes.accepted_at`, `quotes.accepted_name`, `quotes.accepted_version`, `quotes.accepted_title` et `quotes.accepted_gross`, écrites par le serveur seulement, et la table `quote_sent_pdfs` (PDF envoyé avec le lien, réservée au serveur) ; aucune donnée n'est modifiée. `APP_URL` doit être renseignée sur Netlify : sinon les liens d'acceptation des e-mails pointent vers l'adresse de la requête. Seuls les devis envoyés après la mise à jour contiennent un lien d'acceptation.

Mise à jour « devis depuis un projet » (01.11.2026) : 1 migration, `20261101100000_devis_projet.sql`. Elle ajoute la colonne `quotes.project_id` (projet trouvé d'où le devis a été ouvert, fixé à la création ; un projet supprimé laisse ses devis, détachés) ; les devis existants ne sont reliés à aucun projet. Le plan publié par le SITN (Neuchâtel) est récupéré pendant la création du devis : le site doit pouvoir joindre `https://sitn.ne.ch` (aucun réglage).

Mise à jour « plans du dossier d'appel d'offres » (01.11.2026) : 1 migration, `20261101110000_plans_dossier.sql`. Elle ajoute la table `project_plan_files` (plans gardés des dossiers d'appel d'offres déposés, lisible par l'équipe, écrite par le serveur seulement) ; aucune donnée n'est modifiée. Seuls les dossiers déposés après la mise à jour gardent leurs plans (dans le dépôt `dossiers`, sous `dossier-plans/`) ; la tâche `daily` les supprime après 120 jours.

Mise à jour « espace client du devis » (01.11.2026) : 1 migration, `20261101120000_espace_client.sql`. Elle ajoute la table `quote_acceptances` (preuve de chaque acceptation en ligne : signature, empreinte du PDF envoyé, texte accepté, empreintes de l'adresse IP et du navigateur) et la table `quote_messages` (questions des clients et demandes de nouvelle version, 5 par devis et par heure au plus), lisibles par l'équipe et écrites par le serveur seulement, la fonction `accept_quote_signed` (preuve et acceptation écrites en une seule transaction, réservée au serveur) et la table `quote_sent_tokens` (empreinte du jeton de chaque envoi, réservée au serveur : le lien d'un envoi remplacé propose encore « Demander une nouvelle version »), où sont repris les liens déjà envoyés ; aucune donnée existante n'est modifiée. Les acceptations antérieures à la mise à jour n'ont pas de preuve signée. `ENCRYPTION_KEY` sert aussi à hacher l'adresse IP et le navigateur de la preuve : ne la changez pas, sinon ces empreintes ne peuvent plus être recalculées pour comparaison.

Mise à jour « signaux d'intérêt des devis » (01.11.2026) : 1 migration, `20261101130000_signaux_devis.sql`. Elle ajoute les colonnes `quotes.view_count`, `quotes.first_viewed_at`, `quotes.last_viewed_at`, `quotes.pdf_download_count`, `quotes.pdf_downloaded_at` et `quotes.view_alerted_at` (consultations de l'espace client et téléchargements du PDF, écrites par le serveur seulement), `quotes.views_tracked_since` (premier envoi suivi : « Jamais ouvert » ne s'affiche que pour les devis envoyés après la mise à jour), la fonction `record_quote_signal` (réservée au serveur) et la table `quote_accept_tokens` (jeton du dernier lien envoyé, chiffré avec `ENCRYPTION_KEY`, réservée au serveur) ; les devis existants partent de 0 consultation. Seuls les devis envoyés après la mise à jour ont un jeton gardé : leurs relances contiennent le lien. Si `ENCRYPTION_KEY` change, les jetons gardés ne se déchiffrent plus et les relances partent sans lien (rien d'autre ne casse).

Mise à jour « Tri des chantiers » (02.11.2026) : 1 migration, `20261102100000_tri_chantiers.sql`. Elle ajoute la table `project_triage` (une décision de tri par projet : garder, écarter avec son motif, ou plus tard, partagée par l'équipe ; colonne `undo` : de quoi l'annuler exactement depuis la fiche du projet), la table `project_contacts` (le message commun d'un chantier, au nom de 1 à 5 entreprises), les colonnes `offer_drafts.contact_id` et `offer_drafts.group_member` (lignes d'envoi d'un message commun ; `false` pour les envois existants), la vue `triage_candidates` (file du tri, lisible par l'équipe), le type de tâche `contact` (rédaction du message commun, modèle `OFFER_MODEL`), et de nouvelles versions de la vue `architect_overview` et des fonctions `outcome_stats` et `outcome_top` (un message commun n'y compte qu'une fois) ; aucune donnée existante n'est modifiée et aucune variable n'est à ajouter. Après le déploiement, l'alerte du matin annonce « N chantiers à trier » et ouvre `/tri` ; sur un téléphone où l'application était déjà installée, les raccourcis de l'icône (« Trier les chantiers », « À valider ») n'apparaissent qu'après sa réinstallation ou la mise à jour du manifeste par le navigateur.

Mise à jour « plan du jour et vitrine client » (03.11.2026) : 1 migration, `20261103100000_plan_du_jour_vitrine.sql`. Elle ajoute les colonnes `quotes.client_phone` (téléphone du client, bouton « Appeler » de l'accueil), `quotes.works_start_on` et `offer_drafts.works_start_on` (début des travaux, repris dans l'agenda), `quotes.site_lat`, `quotes.site_lon`, `quotes.site_label` et `quotes.site_located_at` (lieu des travaux localisé d'après l'adresse du client, écrits par le serveur seulement) et `quotes.show_site` (vue aérienne montrée au client, vrai par défaut) ; les colonnes `quote_messages.handled_at` et `quote_messages.handled_by` (« Marquer comme répondu », seules colonnes des messages que l'équipe peut modifier) ; les colonnes `companies.mark_letters` et `companies.brand_color` (sceau et couleur de l'entreprise ; vides : lettres tirées du nom, encre neutre) ; la table `company_signatures` (signature manuscrite du signataire, une par entreprise, lisible par l'équipe, enregistrée par les administrateurs seulement, avec la nouvelle fonction `is_admin`) et les colonnes `quote_sent_pdfs.presign_png`, `presign_name`, `presign_role` et `presign_at` (signature figée à l'envoi, réservées au serveur) ; et les fonctions `triage_missed`, `day_gestures`, `day_counts` et `day_stakes` (plan du jour de l'accueil, pastilles du menu, alerte du matin ; réservées aux utilisateurs connectés et au serveur). Aucune donnée existante n'est modifiée et aucune variable n'est à ajouter. Après le déploiement, l'accueil montre le plan du jour : les questions de clients encore ouvertes et les devis gagnés depuis 60 jours sans date de début y apparaissent d'emblée (« Marquer comme répondu », « Fixer le début ») ; l'état des sources et « Lancer la collecte » passent dans **Paramètres**. Les devis déjà envoyés n'ont ni lieu localisé ni signature d'avance : ils sont localisés quand leur adresse change, à leur prochain envoi ou avec « Localiser d'après l'adresse », et seuls les devis envoyés après l'enregistrement d'une signature la portent. La localisation interroge le service de recherche de geo.admin.ch (`https://api3.geo.admin.ch`, l'adresse seule, aucun réglage). Le nouveau service worker prend la main de lui-même ; l'alerte du matin ouvre désormais l'accueil, et le raccourci « Nouveau devis » de l'icône n'apparaît qu'après la mise à jour du manifeste par le téléphone (ou une réinstallation).

Mise à jour « Le Jeu de plans » (04.11.2026) : 1 migration, `20261104100000_jeu_de_plans.sql`. **Applique-la avant de déployer le code** : le code déjà en ligne reste compatible pendant l'intervalle (sa pastille « À valider » compte 0 brouillon pendant ces minutes, sans erreur ; il ignore la nouvelle clé `handed` ; un devis qu'il envoie reçoit son canal par le déclencheur). Elle ajoute :
- les colonnes `quotes.sent_channel` (canal du dernier envoi : `email`, `lien` ou `main_propre`) et `quotes.accepted_net` (HT accepté en ligne, figé à la signature), lisibles par l'équipe et écrites par le serveur seulement. Les devis existants sont rattrapés sans changer leur date de mise à jour (le déclencheur `quotes_updated_at`, coupé pendant le rattrapage, est remis dans la même transaction) : un devis envoyé avec un identifiant de message devient `email`, avec un jeton `lien`, sinon `main_propre` (un devis « marqué comme envoyé ») ; `accepted_net` reprend `outcome_amount` des devis acceptés. **Limite connue** : si le montant d'un devis accepté a été changé dans le Suivi avant la mise à jour, le rattrapage reprend ce montant changé, impossible à distinguer ; après la mise à jour, le Suivi ne laisse plus changer le montant d'un devis signé en ligne. Puis la contrainte `quotes_sent_channel_present` (aucun devis envoyé sans canal) et deux déclencheurs : `quotes_sent_channel` (pose le canal d'un envoi écrit sans canal, à l'insertion comme à la mise à jour) et `quotes_freeze_accepted_net` (fige le HT accepté à chaque signature en ligne, sans toucher à `accept_quote_signed`) ;
- la table `project_places` (faits publics du lieu d'un projet : géométrie de la parcelle et bâtiment du registre fédéral, point lu, statut, erreurs ; gardés 90 jours ; lecture seule pour l'équipe, écrite par le serveur avec la clé de service ; aucune donnée de personne ; supprimée avec le projet) et l'index `projects_lv95_idx` ;
- les fonctions `draft_readiness` (la seule définition d'un brouillon qui peut partir, aussi pour un seul brouillon avec `p_draft`), `won_wall` (mur de l'année), `place_nearby` (« Autour, ce mois-ci »), `search_communes` (communes de la palette), `project_overview` (liste et cases de Projets, recherche de la palette) et `map_points` (Carte), réservées aux utilisateurs connectés et au serveur ;
- de nouvelles versions, mêmes signatures, de `day_gestures` (règles « devis prêt » et « offre gardée », HT accepté), `day_counts` (la clé `drafts_with_recipient` est remplacée par `drafts_sendable` et `drafts_blocked` ; `g_devis_pret` et `g_offre_gardee` ajoutées) et `day_stakes` (« À signer » limité aux devis envoyés par e-mail ou par un lien, signables en ligne ; clé `handed` ajoutée).

Aucune variable à ajouter, aucune dépendance. Le serveur interroge désormais `https://api3.geo.admin.ch` pour la fiche du lieu (parcelle et registre des bâtiments, une lecture par fiche ouverte, sans clé) : le site le joint déjà pour localiser les adresses des devis. Les navigateurs chargent les tuiles de `https://wmts.geo.admin.ch` (vue aérienne, carte grise de la page de connexion), comme pour la Carte. Cette lecture est planifiée par `after()` **depuis un composant serveur** (la fiche du lieu) : `after()` tourne déjà en production depuis des actions serveur (`duplicateQuote`, lecture des plans), mais jamais encore depuis un composant serveur sur Netlify (à vérifier, ci-dessous). Ce qui change pour l'équipe dès le déploiement : un devis remis en main propre n'est plus « À signer » (« Aucun devis signable en ligne », « 1 devis remis en main propre ») ; la pastille « À valider » ne compte plus que les brouillons qui peuvent partir (souvent moins qu'avant) ; un devis prêt jamais envoyé apparaît au plan du jour (« Envoyez le devis de … »), et « Ne pas l'envoyer » l'en retire.

Après le déploiement :
- les nouvelles fonctions planifiées (`daily-followups`, `daily-architects`, `daily-digest`) apparaissent dans **Logs → Functions** de Netlify ;
- dans chaque fiche entreprise, renseigne la **localité de base** et le **rayon** (sinon aucun projet n'est écarté), puis complète le panneau **Vitrine client** (les 7 points ; la signature d'avance est à tracer par un administrateur) ;
- dans **Paramètres**, active le récapitulatif du matin (destinataires et boîte d'envoi), puis envoie un récapitulatif de test ;
- dans **Agenda**, copie le lien d'abonnement dans ton calendrier ;
- **Le Jeu de plans** : ouvre la fiche d'un projet vaudois ou genevois jamais ouverte depuis la mise à jour. Elle s'affiche tout de suite avec « Parcelle : lecture en cours », puis, environ 3 secondes plus tard sans rien toucher, la parcelle dessinée et « Le bâtiment » ; dans Supabase, **Table Editor → project_places** a une ligne pour ce projet. Si la ligne n'apparaît pas, même après un rechargement, `after()` ne s'exécute pas depuis un composant serveur sur Netlify : regarde **Logs → Functions** (lignes « Lieu du projet … ») et dis-le-moi ; le repli prévu est une route qui fait la lecture, appelée par la page. La fiche reste utilisable sans ces sections ;
- sur les téléphones : au Tri, une décision fait vibrer un téléphone Android (pas l'iPhone, qui ne le permet pas) ; dans la fenêtre d'envoi d'un devis, « Par un lien », « Partager » ouvre le menu de partage (WhatsApp, SMS) sur l'iPhone et sur Android.

Mise à jour v3.4 « Mise en couleur » (05.11.2026) : 1 migration, `20261105100000_mise_en_couleur.sql`. **Un seul sens change pour le code déjà en ligne, voulu** : `sendable` de `draft_readiness` (donc `drafts_sendable` et `drafts_blocked` de `day_counts`, et les gestes de `day_gestures` qui le lisent) refuse désormais une prise de contact dont la lettre courrier a encore un « [à compléter] », même si son e-mail est complet. Toutes les autres clés et colonnes gardent leur sens. L'ordre habituel tient (la migration, puis le code), **publie le code aussitôt après la migration** : dans l'intervalle, une telle prise de contact serait comptée dans « Bloqués » d'À valider sans y être listée, et le code v3.3 la laisserait partir (l'e-mail est complet, la lettre courrier ne part pas par e-mail). Tant qu'aucune prise de contact ouverte n'a un e-mail complet et une lettre trouée, le code v3.3 affiche les mêmes nombres sur la base migrée. Elle ajoute :
- la colonne calculée `projects.lots_cfc` (lots CFC officiels d'un appel d'offres, tirés de l'avis simap par la fonction `lots_cfc_of` ; jamais écrite par l'application) ;
- la table `triage_visas` (un visa par liasse visée au Tri, « Écarter les 2 » ou « Plus tard pour les 76 » ; lisible et écrite par l'équipe, jamais supprimée : « Annuler la liasse » la marque annulée) et les colonnes `project_triage.liasse` et `project_triage.liasse_regle` (le visa d'une décision, vides pour une décision prise carte par carte), avec leur contrainte (le visa et sa règle sont vides ensemble) ; le déclencheur `project_triage_sort_du_visa`, qui sort de son visa une décision réécrite (nouvelle heure de décision, visa inchangé), quel que soit le code qui l'écrit : le Tri v3.3, encore en ligne pendant la mise à jour ou republié ensuite, ne connaît pas ces colonnes ; trois index : `project_triage.liasse`, `project_triage.decided_at` (lu à chaque page par `day_counts`) et `triage_visas.decided_at` ;
- la vue `triage_classee` (la file du Tri avec la liasse de chaque chantier du jour) ;
- les fonctions des trous (`content_texts`, `content_holes`, `draft_holes`) et des liasses (`decide_liasse`, `undo_liasse`), réservées aux utilisateurs connectés et au serveur ;
- de nouvelles versions de la vue `triage_candidates` (un report « sans personne à joindre » visé en liasse revient à sa date de repli, la fin d'enquête + 60 jours), de `draft_readiness` (4 colonnes ajoutées entre `common_message` et `sendable`, la dernière des 10 de la v3.3 : `holes`, `fiche_manques`, `questions_ready`, `letter_ready` ; le code lit les colonnes par leur nom ; seul le sens de `sendable` change, ci-dessus), de `day_counts` (17 clés ajoutées après les 25 de la v3.3, qui gardent leur sens, sauf `drafts_sendable` et `drafts_blocked`, ci-dessus) et de `project_overview` (paramètres facultatifs `p_etat` et `p_registre`, ajoutés en dernier).

Aucune donnée existante n'est modifiée, aucune variable à ajouter, aucune dépendance. En local, la migration se défait par `scratchpad/v34-lot3/defaire.sql` (hors du dépôt, copié dans le rapport du lot 3), qui refuse de tourner dès qu'un visa existe. Ce qui change pour l'équipe dès le déploiement : la pastille du Tri compte des décisions (les liasses à viser, puis les cartes du lot de 20) ; une offre n'est « Lettre prête » qu'à 0 trou et fiche complète, d'où la feuille des entreprises à remplir (`/entreprises/feuille`) ; une prise de contact ne part plus tant que sa lettre courrier a un trou ; « Affichage » et Soleil se règlent par appareil ; « Se déconnecter » ne ferme plus que la session de l'appareil où l'on se déconnecte (`signOut({ scope: "local" })`) : le téléphone et les autres appareils du compte restent connectés, alors qu'avant toutes les sessions du compte se fermaient ; l'espace client ne change pas.

Après le déploiement, **une semaine plus tard** : mesure la durée de la relecture des permis vaudois. Dans Supabase, **Table Editor → jobs**, les tâches `followups` (6h15 UTC, fonction `daily-followups`) donnent `result.checked` (permis relus) et leur durée (de `started_at` à `finished_at`). Cette durée est celle de toute la tâche : la relecture des permis vient en premier, puis la rédaction des relances ; la tâche ne note pas la durée de la relecture seule. Sous 2 minutes en tout, la relecture tient : rien à faire. Au-delà, envoie-moi `result.checked` et la durée des sept derniers matins : je mesurerai la relecture seule. Si elle dépasse 2 minutes, le report « au permis délivré » sera coupé pour les visas de liasse (`snooze_until_permit` faux dans `decide_liasse`), qui reviendront à leur seule date de repli de 60 jours.

Mise à jour v3.5 « Pour quelle entreprise » (07.11.2026) : 1 migration, `20261107100000_pour_quelle_entreprise.sql`, **à appliquer avant de publier le code**. Elle remplace les fonctions `day_counts`, `day_gestures`, `day_stakes` et `triage_missed` (plan du jour de l'accueil, pastilles du menu, alerte du matin) par des versions qui prennent l'entreprise choisie, `p_company`, facultative et placée en dernier ; l'ancienne version de chacune est supprimée dans la même transaction (deux versions côte à côte rendraient l'appel ambigu pour l'API). Sans `p_company`, les réponses sont exactement celles de la v3.4 : le code déjà en ligne reste juste pendant l'intervalle (`day_gestures` ajoute en dernier une colonne `company_ids`, qu'il ignore). Elle redéfinit aussi `project_overview`, à signature égale : avec une entreprise, « Dans la file » ne compte plus que ses chantiers pertinents (avant, la vue « Tous » comptait aussi des chantiers que son Tri ne montre jamais), et chaque visa du jour porte `concernes`, le nombre de ses chantiers qui concernent l'entreprise, que le code en ligne ignore. Aucune donnée modifiée, aucune table, aucun index, aucune variable à ajouter, aucune dépendance.

**Ordre** :
1. `pnpm supabase db push --linked` ;
2. vérifie que l'API voit les nouvelles versions : un appel `rpc("day_counts", { p_today, p_company: <identifiant d'une entreprise active> })` par le client du serveur répond avec 43 clés, dont `toutes`. S'il répond « fonction introuvable » (PGRST202), passe `notify pgrst, 'reload schema';` dans **SQL Editor** de Supabase, puis refais l'appel (l'API relit d'habitude les fonctions d'elle-même) ;
3. publie le code.

**Défaire**, dans cet ordre :
1. republie le code de la v3.4 : Netlify, **Deploys**, le dernier déploiement de la v3.4, **Publish deploy**. Dans l'autre ordre, le code de la v3.5, sur un appareil où une entreprise est choisie, appelle une version qui n'existe plus (PGRST202) : l'accueil tombe en erreur et les pastilles passent à 0 ;
2. passe le script du dépôt `docs/defaire/20261107100000_pour_quelle_entreprise.sql` dans **SQL Editor** de Supabase : le fichier entier, tel quel, en une seule exécution (il ne contient aucune méta-commande psql, que SQL Editor refuserait ; la commande psql équivalente, avec `-v ON_ERROR_STOP=1`, est écrite en tête du fichier). En une transaction, il recrée les cinq fonctions de la v3.4 (`day_counts`, `day_gestures`, `day_stakes`, `triage_missed`, `project_overview`) et leurs droits, puis retire la migration de `supabase_migrations.schema_migrations`. Une erreur annule tout ; passé une deuxième fois, il s'arrête au premier `drop` et ne change rien.

Essai en local (7.11.2026, sur la base locale, le script envoyé en une seule requête comme le fait SQL Editor, `psql -c "$(cat …)"`) : `BEGIN`, 4 `DROP FUNCTION`, 5 `CREATE FUNCTION`, 5 `REVOKE`, 5 `GRANT`, `DELETE 1`, `COMMIT`. Les cinq fonctions sont revenues identiques à celles de la v3.4 (définitions, signatures et droits comparés un par un), et la ligne `20261107100000` a quitté `schema_migrations`. Un deuxième passage s'est arrêté sur « function public.day_counts(date, uuid) does not exist » sans rien changer. La migration réappliquée ensuite, les appels tels que les fait le code de la v3.4 rendaient les mêmes réponses qu'avant l'essai, les quatre tests SQL passaient, et le relevé des tables n'avait pas bougé.

Ce qui change pour l'équipe dès le déploiement :
- « Je travaille pour » se règle **sur chaque appareil**, dans la barre du haut : au téléphone, le carré à gauche de Soleil (l'icône de filtre, ou le sceau de l'entreprise choisie) ; à l'ordinateur, le sélecteur à droite de la recherche, et « × » pour revenir à toutes les entreprises. Aussi dans la feuille « Plus », dans **Paramètres** et dans la recherche (⌘K, « Travailler pour … »). Par défaut, « Toutes les entreprises » : sans choix, rien ne change. Le choix reste sur l'appareil, même après « Se déconnecter » ; le téléphone et l'ordinateur peuvent avoir des choix différents ;
- avec une entreprise choisie, l'accueil, le Tri, Projets, la Carte, l'Agenda, À valider et le Suivi ne montrent que ses chantiers et ses pièces ; les Statistiques, les fiches et la recherche montrent toujours toutes les entreprises ;
- les onglets d'entreprise de Projets, de la Carte et du Suivi disparaissent (et le champ « Entreprise » de leurs feuilles « Filtres » au téléphone) : ces pages suivent le choix de l'appareil ;
- les liens du récapitulatif du matin (`/projets?entreprise=…`) marchent toujours : la liste montre l'entreprise du lien et propose « Travailler pour … » ;
- l'alerte du matin et l'icône de l'application comptent toujours toutes les entreprises ; elles ouvrent des pages qui suivent le choix de l'appareil, et les lignes « Ailleurs » disent ce qui attend les autres entreprises, à un appui de « Toutes les entreprises » ;
- au Tri filtré, « Écarter » et « Plus tard » valent toujours pour toutes les entreprises du chantier : la feuille le dit avant le geste et propose « Le laisser aux autres entreprises », qui n'enregistre rien ; « Garder » coche toujours toutes les entreprises concernées, l'entreprise choisie en premier ;
- Agenda : le lien d'abonnement proposé d'abord reste celui de toutes les entreprises ; un lien par entreprise est possible, en second (« Seulement MS Charpente : Copier ce lien »). Les calendriers déjà abonnés ne changent pas ;
- les e-mails (récapitulatif du matin compris), les PDF, l'Excel et l'espace client ne changent pas.

Après le déploiement : sur un téléphone, choisis une entreprise par le carré de la barre du haut ; son sceau y paraît, l'accueil dit « Ailleurs : … » sous le titre, et un appui sur cette ligne revient à « Toutes les entreprises ».

Mise à jour v3.5.1 « Correctif de sécurité » (mise en ligne le 17.11.2026, seule, sur décision du patron du même jour) : **aucune migration, aucune variable à ajouter, aucune donnée modifiée.** Elle met à jour quatre bibliothèques qui avaient des failles connues : Next.js 16.4.3 → 16.4.6 (même série), Nodemailer 8.0.2 → 10.1.7 (envoi des e-mails ; `@types/nodemailer` retiré, Nodemailer a ses propres types), fast-xml-parser 5.11.2 → 5.12.1 (collecteur de Neuchâtel) et uuid 8.3.2 → 11.1.1 sous exceljs (exports Excel, forcé par `pnpm.overrides`) ; `pnpm audit --prod` : 23 avis avant (4 élevés), aucun après. Elle ferme aussi des contrôles d'accès : les tâches (collecte, lettres, relances, architectes, chiffrage, lecture des plans), l'abonnement aux alertes et le lien d'abonnement à l'agenda ne servent qu'à un membre de l'équipe ; la boîte d'envoi des e-mails d'une entreprise (panneau « Envoi des e-mails » de sa fiche) est **réservée aux administrateurs** (décision du 17.11.2026), côté serveur comme à l'écran. Au 17.11.2026, la base en ligne a un seul compte, administrateur, et aucune boîte d'envoi réglée : la règle ne retire rien à personne.

Ce qui change pour l'équipe dès le déploiement :
- **seul un administrateur règle la boîte d'envoi d'une entreprise** (l'enregistrer, la changer, la retirer). Un membre voit dans « Envoi des e-mails » l'adresse d'où partent les offres et l'état de la connexion (« Connexion vérifiée »), sans formulaire ni bouton, avec « Seul un administrateur peut régler la boîte d'envoi. » ; le serveur et le port ne lui sont plus montrés. Les envois validés par un membre partent comme avant, de la boîte réglée par un administrateur ;
- **changer le serveur, le port ou l'adresse de connexion d'une boîte d'envoi oblige à retaper son mot de passe** (« Vous changez le serveur d'envoi : retapez le mot de passe de la boîte. ») ; changer seulement le nom affiché, non ;
- hors du port 465, le serveur d'envoi doit proposer le chiffrement (STARTTLS), sinon « la connexion au serveur a échoué » et le mot de passe n'est pas envoyé. Infomaniak (port 465) ne change pas ;
- un serveur d'envoi doit répondre en 15 s en tout (connexion et accueil compris ; avant, l'accueil avait 30 s de plus). Plus lent : erreur, rien n'est parti ;
- le texte d'une erreur d'envoi rare (serveur qui coupe avant de répondre) devient « Connection closed unexpectedly » au lieu de « Unexpected socket close » ;
- les e-mails reçus par les architectes et les clients, les PDF, l'Excel, les Word et l'espace client ne changent pas. Seuls écarts possibles dans un e-mail, sans effet pour le destinataire : une ligne vide en moins à la fin d'un e-mail avec pièce jointe (environ une taille de pièce sur 19), une adresse avec crochets mise entre guillemets, le nom d'une pièce jointe qui ressemble à un mot encodé, encodé autrement.

**Ordre** :
1. avant de publier, note le numéro de build du site en ligne : ouvre `/login`, affiche le code source de la page et cherche `\"b\":\"` (avec les barres obliques) ; les caractères qui suivent, jusqu'à la barre oblique suivante, sont le numéro de build ;
2. fusionne `securite-dependances-v35` dans `main` sans rien y mêler, pose l'étiquette et publie : `git merge --ff-only securite-dependances-v35` (depuis `main`), `git tag v3.5.1`, `git push origin main v3.5.1`, puis laisse Netlify construire. Le build ne doit plus s'arrêter sur « Your version of Next.js is affected by a known security vulnerability » ; le journal du build dit « Next.js 16.4.6 ». Aucune migration : `pnpm supabase db push --linked` n'a rien à faire, et la sonde des signatures des fonctions de la base n'est pas nécessaire (aucune fonction ne change).

**Après le déploiement** :
- le build Netlify est vert, et les fonctions planifiées (`daily`, `daily-followups`, `daily-architects`, `daily-digest`) sont toujours dans **Logs → Functions** ;
- le numéro de build de `/login` (étape 1 de l'ordre) **a changé** : sinon, la page vient encore de l'ancien déploiement ;
- la feuille de style servie est la bonne : dans le code source de `/login`, le lien `<link rel="stylesheet" href="/_next/static/chunks/….css">` s'ouvre (pas d'erreur 404) et contient `--barre-pouce-reserve` (jeton de la mise en couleur, présent depuis la v3.4). Aucune règle de style ne change dans cette mise à jour : le même nom de feuille qu'avant est normal ;
- `/login` s'ouvre, la connexion marche et les pages ont leurs couleurs ;
- une fiche entreprise s'ouvre avec son panneau « Envoi des e-mails » : un administrateur y a le formulaire ; l'Agenda montre le lien d'abonnement ;
- **aucun e-mail d'essai** sans le patron : l'envoi se vérifie au premier envoi réel qu'il valide, ou par un essai qu'il demande.

**Défaire** : Netlify, **Deploys**, le dernier déploiement de la v3.5 (07.11.2026), **Publish deploy**. Rien à défaire dans la base. Le numéro de build de `/login` redevient celui noté à l'étape 1. Attention : après ce retour en arrière, `main` contient toujours le correctif, et la prochaine publication de `main` le remettrait en ligne ; si le correctif lui-même est en cause, il faut d'abord le corriger ou l'annuler dans `main` (et vérifier dans Netlify que la publication automatique n'est pas restée bloquée sur l'ancien déploiement).

### Mise à jour v4.3 « un avis n'est jamais trié deux fois, l'offre et Statistiques plus légers » (en ligne depuis le 26.11.2026)

**Pourquoi.** Trois lots réunis en une seule mise en ligne (branche `integration-v43`).
- **Le tri payé deux fois.** Il restait, après la v4.2, deux cas rares où l'IA triait deux fois les mêmes avis (une collecte du matin qui démarre pendant le tri d'une collecte à la demande ; une collecte qui cède le tri à une autre déjà finie), et « Chercher les architectes » lancé à la main pendant la tâche du matin. La règle « qui cède à qui » se décidait par tâche ; la réservation se fait maintenant par avis, dans la base.
- **L'écran de l'offre et Statistiques.** Compte des lectures du 26.11.2026 : l'écran d'une offre lisait toutes les lettres de l'entreprise (`lettres_et_offres`, lecture lourde de la file commune) pour n'en garder qu'une ligne, même quand cette ligne ne peut pas exister ; Statistiques lisait deux fois la table `companies`.
- **Next.js.** Aucune mise à jour à faire (voir la v4.2) ; seul reste l'abaissement de la taille des requêtes que le proxy garde en mémoire.

**Une migration, puis le code.** La migration marche avec le code déjà en ligne (elle n'est appelée par personne, la vue `projects_to_analyze` ne change pas) ; le code marche sans elle (repli sur l'ancien tri si la fonction manque : `PGRST202`, ou `42883` qui nomme `analyse_reserver(`). Ordre : migration, contrôles, code.

`20261127100000_reservation_du_tri` :
- ajoute la table `analyse_reservations` (un avis, une tâche au plus : clé primaire sur l'avis ; RLS sans règle, la clé de service seule, `truncate` retiré ; la suppression d'un avis emporte sa réservation) ;
- ajoute deux fonctions de la clé de service, security invoker, `search_path` vide, `lock_timeout` 5 s : `analyse_reserver(p_tache uuid, p_limite integer, p_sources text[])` rend et réserve pour 15 minutes les avis sans analyse que personne ne tient, dans l'ordre de `projects_to_analyze`, un appel à la fois (verrou consultatif 7322, 1) ; `analyse_rendre(p_tache uuid, p_projets uuid[])` rend ce que la tâche n'a pas trié. Erreurs : `22023` paramètre refusé, `55P03` attente de plus de 5 s (rien n'est réservé), `42501` sans la clé de service ;
- 15 minutes : la coupure d'une fonction de fond chez l'hébergeur. Une tâche coupée ne retient ses avis que jusque-là, jamais pour toujours ; tant qu'elle vit (tri borné à 12 minutes), ses réservations tiennent ;
- hors de la file commune : des écritures de quelques millisecondes (2 à 6 ms pour 50 à 1 000 avis sur le Mac, 2 152 avis ; la production en a environ 3 100). Le crochet `file_commune` n'est pas touché (empreinte `700dce7b…`).

Aucune donnée, aucune ligne de `price_items`, aucune note touchée : pas de recalcul.

**Le code** :
- **Le tri** (`src/analysis/analyze.ts`) : les avis se prennent par `analyse_reserver`, 25 à la fois, juste avant l'appel à l'IA ; seuls les avis rendus par la réservation partent à l'IA ; à la fin (fini, à court de temps, en échec), la tâche rend ce qu'elle a reçu (`analyse_rendre`, dans un `finally`). La limite (600), l'ordre et les heures de fin ne changent pas. Une collecte ne cède plus le tri (`uneAutreCollecteTrie` ne sert plus qu'au repli) : toutes trient et se partagent les avis ;
- **Les pannes** : `55P03` est réessayé une fois ; après une première prise réussie, toute erreur d'une prise suivante arrête le tri proprement en gardant ce qui est acquis (« base occupée ») ; un avis en échec est retenté une fois dans le même passage, puis attend la collecte suivante ; 25 échecs de suite arrêtent le tri en le disant (« le service d'IA ne répondait pas ») ; un refus de l'IA enregistré n'est pas un échec ;
- **Le matin attend l'autre** : une collecte d'un lot (le matin, « Lancer la collecte ») dont la source est vidée, mais dont des avis sont encore tenus par une autre collecte, attend par pas de 25 secondes, reprend ce qui se libère, et s'arrête au plus tard à son heure de fin ; elle dit alors « N avis sont encore en cours de tri par une autre collecte » et l'alerte nomme la source ;
- **« Chercher les architectes »** (`src/jobs/run.ts`) : une seule recherche complète à la fois ; la plus récente s'arrête avec « Une recherche des architectes est déjà en cours : rien de plus n'a été cherché. ». Une tâche en file ne compte que 2 minutes, une tâche en cours 15 minutes. « Chercher l'e-mail » d'un seul bureau n'est pas concerné ;
- **L'écran de l'offre** : `lettres_et_offres` n'est plus lue quand la ligne « offres à préparer » ne peut pas exister (offre déposée ou écartée, remise passée ou inconnue, entreprise désactivée, lettre qui n'est pas une offre). La règle (`src/offres/ligne-a-preparer.ts`) est celle de la base, en plus prudent (5 minutes de marge d'horloge ; dans le doute, on lit) ; un test lit la migration et échoue si la condition de la base change. Mesuré en local : offre dont la remise est passée, 21 appels dont 4 lourds avant, 20 dont 3 lourds après ; offre ouverte avec remise à venir, inchangé ;
- **Statistiques** : la liste des entreprises vient de la lecture déjà faite pour la requête (11 appels avant, 10 après ; lectures lourdes inchangées) ;
- **`next.config.ts`** : `experimental.proxyClientMaxBodySize` passe de 60 Mo à 2 Mo. Aucun fichier ne traverse le serveur (les plans, dossiers et listes de prix vont du navigateur au stockage) ; vérifié dans le code, sans dépôt réel.

**Appels à la base par passage de tri** (légers, hors file commune) : avant, 3 (une lecture de `jobs`, deux de la vue) ; après, une prise par 25 avis, plus `analyse_rendre` (3 pour 40 avis, 25 pour 600), plus un compte de la vue par pas d'attente quand une autre collecte tient des avis.

**Marche à suivre** : hors de la chaîne du matin (05:00 à 07:00 UTC), **aucune collecte ni recherche des architectes en cours** (une fonction de l'ancien code encore en route ne voit pas les réservations : un double tri resterait possible pendant ce court moment), aucune requête active. Relever avant : 120 migrations (dernière `20261126100000`), 190 fonctions, empreinte de `file_commune`, réglages d'`authenticator`, nombre et empreinte de `price_items`, nombre d'avis et de paires. `db push --dry-run` liste ce fichier et lui seul ; `db push --yes` ; `notify pgrst, 'reload schema';`. Contrôles :
1. 121 migrations, la dernière `20261127100000` ; 192 fonctions ;
2. empreintes (`md5(prosrc)`) égales à la base locale essayée : `analyse_reserver` `3e914057…`, `analyse_rendre` `f8cc4ba1…` ; `file_commune` `700dce7b…` inchangée ;
3. les deux fonctions fermées à `anon` et `authenticated`, ouvertes à `service_role` ; `analyse_reservations` vide, RLS active, aucune règle ;
4. réglages d'`authenticator` inchangés ; l'API répond comme avant aux mêmes requêtes anonymes ;
5. `price_items` : même nombre et même empreinte ; avis et paires inchangés.
Puis le code : 1. `main` reçoit `integration-v43` ; 2. `pnpm build` et l'essai local des cinq fonctions de fond ; 3. `git push origin main` ; 4. déploiement « ready » ; 5. `/login` 200 avec ses en-têtes de sécurité ; 6. aucune erreur au journal des fonctions. Au matin suivant : chaque collecte porte `analysis.chemin = "reservation"` ; `analyse_reservations` vide après la chaîne ; alerte et contrôle des notes comme d'habitude ; aucun avis avec deux analyses (une analyse par avis : clé de `project_analyses`).

**Fait le 26.11.2026** (accord du patron : « Oui, mettez en ligne », mot de passe de la base saisi à nouveau par lui dans une case protégée ; après la lecture du matin, voir la v4.2) : à 07:35 UTC, aucune tâche, aucune requête active ; `db push --dry-run` liste ce fichier et lui seul ; la migration à 07:35:43 UTC ; `notify pgrst, 'reload schema'`. Contrôles justes : 121 migrations (dernière `20261127100000`), 192 fonctions ; empreintes égales à la base locale essayée (`analyse_reserver` `3e914057…`, `analyse_rendre` `f8cc4ba1…`), `file_commune` `700dce7b…` inchangée ; les deux fonctions fermées à `anon` et `authenticated`, ouvertes à `service_role`, `search_path` vide, `lock_timeout` 5 s ; `analyse_reservations` vide, RLS active, aucune règle, `truncate` fermé aux trois rôles ; réglages d'`authenticator` inchangés ; mêmes réponses de l'API aux requêtes anonymes ; `price_items` 589 lignes, même empreinte ; 3 180 avis, 15 900 paires. Mesuré en production, clé de service simulée, transaction annulée, aucun avis à trier : une prise de 25 en 0,35 s (aller-retour de 0,05 s compris), un rendu en 0,05 s. Puis le code : `main` = `2f182159` (2 466 tests, build, cinq fonctions de fond chargées), poussé à 07:37 UTC, déploiement `6b07e1af83581cf03e8321ba` « ready » à 07:39:27 UTC ; `/login` 200 avec ses quatre en-têtes de sécurité, sans `x-powered-by` ; aucune erreur au journal des fonctions. **Reste à lire au matin du 27.11** : `analysis.chemin = "reservation"` sur chaque collecte, `analyse_reservations` vide après la chaîne, alerte et notes comme d'habitude.

**Ce qui change pour l'équipe** : rien à l'écran, sauf une phrase sous « Chercher les e-mails maintenant » quand une recherche tourne déjà, et, dans de rares cas, une collecte lancée à la main qui reste « en cours » plus longtemps parce qu'elle attend celle du matin. Une collecte lancée à la main pendant celle du matin partage le tri au lieu de risquer de le payer deux fois.

**Pour défaire** : d'abord le code (Netlify, **Deploys**, le déploiement d'avant, code `3ceaec52`, **Publish deploy** ; l'annuler dans `main` s'il est en cause). Le code d'avant marche avec la migration en place : défaire la base n'est jamais obligatoire. Si elle est en cause, hors d'une collecte, dans **SQL Editor**, le fichier entier `docs/defaire/20261127100000_reservation_du_tri.sql` : il retire les deux fonctions, la table (elle ne porte que des réservations en cours) et la ligne d'historique ; passé une seconde fois, il ne change rien.

**À savoir** :
- si l'IA a répondu mais que l'écriture de l'analyse échoue, ou si un appel est coupé à l'heure de fin, l'avis est repayé au passage suivant (déjà vrai avant ce lot) ;
- « N avis pas encore triés » compte aussi ceux qu'une autre collecte trie au même moment : le nombre peut être un peu haut ;
- `pnpm analyze` (script local) n'a pas d'heure de fin : un appel de plus de 15 minutes laisserait expirer sa réservation ;
- les gardes des rédactions et des relances comptent encore une tâche restée en file pendant tout leur délai (20 et 15 minutes) : même schéma que celui corrigé ici pour les architectes, à reprendre ;
- l'écran de l'offre lit encore `lettres_et_offres` pour une offre ouverte que l'entreprise n'a pas « gardée » (la base ne rendra rien) et `draft_holes` pour une offre ouverte dont la remise est passée : le lot suivant (`offre_ecran`, une seule lecture) les reprend ;
- l'en-tête `Referrer-Policy` de `/devis/accepter/…` reste à vérifier sur une vraie page de devis.

### Mise à jour v4.2 « l'icône en une lecture, corrections du contrôle externe » (en ligne depuis le 25.11.2026)

**Pourquoi.** Deux choses, réunies en une seule mise en ligne.
- **La pastille de l'icône.** Journal de la base du 25.11.2026 (rôle `authenticated`) : sur environ 130 lectures lourdes de la journée, plus de 90 viennent du nombre affiché sur l'icône, relu après chaque geste en deux ou trois lectures (`day_counts` 33 fois, `chantiers_page` 32 fois, `chantiers_chiffres` 28 fois, dont une coupée après 14 s), soit 0,8 à 1,5 s qui occupent la file commune.
- **Le contrôle externe.** À la demande du patron, le modèle `gemini-4-neon` a relu toute l'application en lecture seule (25.11.2026). Ses constats ont été revérifiés un par un dans le code : tous étaient exacts. Trois graves : « Remplacer » la bibliothèque de prix pouvait laisser une entreprise sans prix ; une tâche de fond pouvait tourner deux fois (IA payée deux fois) ; aucun en-tête de sécurité (une branche prête depuis le 07.11.2026 n'avait jamais été mise en ligne).

**Deux migrations, puis le code.** Les migrations marchent avec le code déjà en ligne ; le code marche sans elles (replis sur `PGRST202` / `42883`). Ordre : migrations, contrôles, code. Branche `vitesse-icone`.

`20261125100000_pastille_en_une_lecture` :
- ajoute `public.pastille(p_jour date, p_decomptes boolean) returns jsonb` (`jour`, `depuis`, `nouveaux_forts`, `fin_proche_forts`, `fin_proche_forts_du_jour`, `day_counts`) : le rail n'est calculé que pour les chantiers qui peuvent compter (avis entrés depuis minuit ; appels d'offres dont l'heure limite n'est pas passée et qui finissent dans 7 jours). Security invoker, stable, `search_path` vide, fermée à `anon`. Chaque nombre est prouvé égal à l'ancien calcul (`supabase/tests/pastille.sql` : 60 jours, dont 16 avec la troisième lecture ; admin, membre, hors équipe) ;
- remplace `public.file_commune()` par `create or replace` pour y ajouter `pastille` : 19 fonctions. Le crochet n'est jamais absent ; `pgrst.db_pre_request` n'est pas touché.

`20261126100000_controle_externe` :
- ajoute `public.bibliotheque_remplacer(p_company uuid, p_lignes jsonb) returns integer` : « Remplacer » la bibliothèque de prix d'une entreprise en **une seule transaction** (contrôle d'équipe, 1 à 5 000 lignes, chaque ligne contrôlée avant la suppression, verrou par entreprise) : un échec laisse les anciens prix. C'est un geste, pas une lecture lourde : elle n'entre pas dans la file commune ;
- le déclencheur `quotes_signe_verrouille` fige tout le contenu d'un devis tant qu'un envoi attend sa confirmation (avant : seulement si la version changeait), sauf l'e-mail du client vide que l'envoi remplit ; même code `YZ013`, même phrase ;
- retire à `anon` et `public` le droit d'exécuter `devis_prix_manquants`, `devis_postes_de_base`, `set_updated_at`, `offer_drafts_ouverte_selon_canal` ; `search_path` vide sur `set_updated_at`. `file_commune` reste exécutable par `anon` (c'est le crochet de chaque requête).

Aucune table, aucune donnée, aucune ligne de `price_items`, aucune note touchée par ces migrations.

**Le code** :
- **L'icône** (`src/today/pastille.ts`, `nombres-du-matin.ts`, `request.ts`) : hors de l'écran Aujourd'hui, un seul appel `pastille(todayZurich(), true)` au lieu de deux ou trois lectures ; sur Aujourd'hui, les décomptes de la lecture `accueil` et `pastille(…, false)` seulement si les nombres ne sont pas gardés depuis moins d'une minute. Toujours « en dernier » dans la file, toujours hors du chemin de l'écran. Même nombre qu'avant : 72 comparaisons sur la base locale, 0 écart. Mesuré en production en lecture seule (requête équivalente) : 0,35 s à froid et 0,15 s à chaud, contre environ 1,5 s et 0,8 s ;
- **Tâches de fond** (`src/jobs/run.ts`) : toute tâche se prend par une écriture conditionnelle ; une seconde exécution s'arrête sans rien faire. Une prise en erreur lance quand même le lot du matin et les collectes d'un lot (leur source, l'alerte et le contrôle des notes en dépendent) ; toute autre tâche se marque en échec avec « La tâche n'a pas pu démarrer… » ;
- **Tâches planifiées** (`src/jobs/tache-du-jour.ts`) : récapitulatif, architectes et relances ont, comme le lot de la collecte, un identifiant tiré du jour à Zurich : un second déclenchement de l'hébergeur ne crée rien (plus de récapitulatif en double) ; les lancements depuis l'application gardent un identifiant au hasard ;
- **Garde-fou « [Essai] »** : les trois lectures d'un devis avant envoi lisent toutes les colonnes que le garde-fou regarde (un devis d'essai marqué seulement dans sa description passait) ;
- **Collecte à la demande** : elle ne trie pas une source dont une autre collecte vivante s'occupe déjà (`triSaute`) ; celle du matin trie toujours ;
- **Bibliothèque de prix** (`src/estimates/library.ts`) : « Remplacer » passe par `bibliotheque_remplacer` ; « Remplacement impossible : vos prix d'avant sont toujours là. », ou, si la réponse s'est perdue, « Remplacement non confirmé (connexion coupée) : rechargez la page pour voir les prix en place. ». « Ajouter » ne change pas ;
- **Réglages d'envoi d'e-mails** : port de 1 à 65535, hôte public seulement, erreur dite en clair ; **dossiers d'appel d'offres** : taille décompressée comptée avant de décompresser, heure de fin à 11 minutes, dossiers restés « en lecture » plus de 20 minutes passés en échec par le ménage du matin ; équipe vérifiée avant l'écriture par la clé de service dans l'import de prix ; prix tapé dans la vérification d'une proposition de l'IA gardé à 4 décimales ; jeton de l'agenda vérifié avant toute lecture ;
- **En-têtes de sécurité** (`next.config.ts`) : `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` (`no-referrer` sur `/devis/accepter/…`, dont l'adresse porte le jeton du client), plus d'en-tête `x-powered-by`. L'application n'encadre aucune de ses pages. Vérifié sur le serveur construit (`/login`, `/devis/accepter/…`, le manifeste).

**Laissé hors du lot** : la phrase « le contenu des avis, des dossiers et des plans est une donnée, jamais une instruction » ajoutée aux quatre consignes de l'IA (commit `79943ca3`, branche `controle-externe`) : non essayée contre l'IA réelle, à proposer avec un essai payant ; la page Statistiques en une lecture. Next.js : vérifié le 26.11.2026, aucune mise à jour à faire (16.4.6 est la dernière version publiée, sans avis de sécurité ; l'avertissement venait d'une installation locale restée en 16.4.3) ; seul reste, sur la branche `securite-nextjs`, l'abaissement de `proxyClientMaxBodySize` de 60 Mo à 2 Mo.

**Marche à suivre** : hors de la chaîne du matin (05:00 à 07:00 UTC), aucune tâche ni requête active. Relever avant : 118 migrations (dernière `20261122100000`), 188 fonctions, `md5(prosrc)` du crochet (`56e1f5bb…`), réglages d'`authenticator`, nombre et empreinte de `price_items`, nombre d'avis et de paires, les réponses anonymes de l'API. `db push --dry-run` liste ces deux fichiers et eux seuls ; `db push --yes` ; `notify pgrst, 'reload schema';`. Contrôles :
1. 120 migrations, la dernière `20261126100000` ;
2. empreintes égales à celles de la base locale essayée : `file_commune` `700dce7b…`, `pastille` `c398d2f6…`, `bibliotheque_remplacer` `75a20152…`, `quotes_signe_verrouille` `e2947229…` ;
3. `pastille(date, boolean)` et `bibliotheque_remplacer(uuid, jsonb)` fermées à `anon`, ouvertes à `authenticated` ; `has_function_privilege('anon','public.devis_prix_manquants(jsonb)','execute')` faux ; `proconfig` de `set_updated_at` = `{search_path=""}` ;
4. les trois rôles gardent le droit d'exécuter `file_commune()` ; réglages d'`authenticator` inchangés ; l'API répond comme avant aux mêmes requêtes anonymes, le compteur du crochet monte ;
5. en lecture seule, rôle `authenticated` simulé, résultat utilisé : `select length(public.pastille()::text)` ; noter le temps à côté de `chantiers_chiffres` seule ;
6. `price_items` : même nombre et même empreinte qu'avant ; avis et paires inchangés.
Puis le code : 1. `main` reçoit `vitesse-icone` ; 2. `pnpm build` et l'essai local des cinq fonctions de fond ; 3. `git push origin main` ; 4. déploiement « ready » ; 5. `/login` 200 **avec** les en-têtes de sécurité et sans `x-powered-by` ; 6. aucune erreur au journal des fonctions. Au matin suivant : une seule tâche `digest`, `architects`, `followups` et `daily`, chacune à l'identifiant du jour ; alerte et contrôle des notes comme d'habitude ; `rpc/pastille` en 200 au journal de la base, plus de `chantiers_chiffres` ni de `chantiers_page` pour l'icône.

**Fait le 25.11.2026** (accord du patron : « Oui, mettez en ligne », avec le mot de passe de la base déjà donné le 24.11) : à 23:12 UTC, aucune tâche, aucune requête active, aucune réservation d'envoi ; `db push --dry-run` liste les deux fichiers et eux seuls ; les deux migrations à 23:12:39 UTC (1 s) ; `notify pgrst, 'reload schema'`. Contrôles justes : 120 migrations (dernière `20261126100000`), 190 fonctions ; empreintes égales à la base locale essayée (`file_commune` `700dce7b…`, `pastille` `c398d2f6…`, `bibliotheque_remplacer` `75a20152…`, `quotes_signe_verrouille` `e2947229…`) ; `pastille`, `bibliotheque_remplacer`, `devis_prix_manquants`, `devis_postes_de_base`, `set_updated_at`, `offer_drafts_ouverte_selon_canal` fermées à `anon` ; `file_commune` toujours ouverte aux trois rôles ; `set_updated_at` avec `search_path=""` ; réglages d'`authenticator` inchangés ; l'API répond comme avant aux mêmes requêtes anonymes, le compteur du crochet monte ; 589 prix (même empreinte avant et après), 15 675 paires, 3 135 avis, 2 devis, inchangés. **Mesuré en production**, lecture seule, rôle `authenticated`, coupure à 8 s : avant, `day_counts` 0,52 s à froid / 0,15 s à chaud puis `chantiers_chiffres` 1,09 s / 0,35 s (et parfois une page de `chantiers_page`) ; après, `pastille()` 0,21 s / 0,19 s, et 0,09 s sans les décomptes (écran Aujourd'hui). Code `3ceaec52` publié à 23:13 UTC, déploiement `6b076b8614191d36505546c0` prêt à 23:15 UTC ; `/login` 200 avec `x-frame-options: DENY`, `content-security-policy: frame-ancestors 'none'`, `x-content-type-options: nosniff`, `referrer-policy`, et sans `x-powered-by` ; aucune erreur au journal de l'hébergeur. **Pas encore vu** : un matin entier (tâches planifiées à l'identifiant du jour) ; `rpc/pastille` au journal lors d'un passage du patron ; le `referrer-policy: no-referrer` d'une vraie page de devis de client (sur une adresse inexistante de l'application, la réponse 404 porte `strict-origin-when-cross-origin`, qui ne transmet déjà que l'origine, jamais le jeton).

**Lu le 26.11.2026, premier matin entier après les v4.0.6 à v4.2** (lecture seule, 07:15 UTC) : une seule tâche `daily` (05:01:07 à 05:01:18), `followups` (06:15), `architects` (06:30) et `digest` (06:45, « désactivé » comme les jours d'avant), chacune à l'identifiant du jour, aucune en double ; cinq `collect` du lot, toutes `done` de 05:01:15 à 05:02:07, aucune partielle, aucune en échec ; `collector_runs` : cinq `success` sans erreur (simap 20 lus, 5 nouveaux ; Genève 60, 40 ; Vaud 391, 0 ; Neuchâtel 149, 0 ; Fribourg 0) ; **tri avec la nouvelle clé Anthropic** : 45 analyses écrites de 05:01:31 à 05:02:07 (`claude-haiku-5-5`), 0 échec, 0 avis sans analyse, aucune erreur 401 ni dans les tâches ni au journal de l'hébergeur ; contrôle des notes `sans_ecart` (15 900 paires, 27 tranches de 0,64 s en médiane, 0,94 s au pire) ; `alerted_at` posé une fois (05:02:13) ; filet de 06:15 : la `collect` de Vaud du 24.11 restée `running` est passée en échec avec sa phrase, la `daily` du 18.11 restée en file n'est pas touchée ; journal des fonctions : 20 lignes, un seul avertissement, celui du filet. Icône : une seule visite depuis la v4.2 (06:53 UTC, un devis ouvert deux fois) : une lecture lourde par chargement, `rpc/pastille` en 200 (1,15 s à froid, 0,49 s ensuite), plus de `chantiers_chiffres` ni de `chantiers_page` pour l'icône ; aucune réponse 4xx ou 5xx dans le journal de l'API (243 lignes). Trop peu de passages pour comparer aux 130 lectures lourdes du 25.11. L'alerte du matin (clé de service) lit encore `day_counts`, `chantiers_chiffres` deux fois et `chantiers_page`, une fois par matin : à regarder. Devis avec l'IA : trois demandes le 25.11 (deux « sans effet » à 16:09 et 16:10, celles qui ont mené à la v4.1.1 ; une appliquée à 16:20, 13 s), aucune depuis la v4.1.1.

**Ce qui change pour l'équipe** : rien à l'écran, sauf deux phrases (le remplacement d'une bibliothèque de prix en échec ; le téléphone d'un devis qui ne se change plus pendant un envoi). Après chaque geste, la base est occupée bien moins longtemps par l'icône. Le premier « Remplacer » réel d'une bibliothèque ne se fait qu'à la demande du patron, jamais comme essai.

**Pour défaire** : d'abord le code (Netlify, **Deploys**, le déploiement d'avant, code `776a53b7`, **Publish deploy** ; l'annuler dans `main` s'il est en cause). Le code d'avant marche avec les deux migrations en place : défaire la base n'est jamais obligatoire. Si elle est en cause, dans **SQL Editor**, le fichier entier, en une exécution, dans cet ordre : `docs/defaire/20261126100000_controle_externe.sql`, puis `docs/defaire/20261125100000_pastille_en_une_lecture.sql` (il remet d'abord la file commune d'avant, corps identique à `20261122100000`, puis retire la fonction). Chacun, passé une seconde fois, ne change rien.

**À savoir** :
- la règle de `pastille` recopie deux règles du rail (avis depuis minuit ; appel d'offres qui finit dans 7 jours) : tout changement du rail repasse `supabase/tests/pastille.sql` ;
- deux cas rares de double tri restent entre une collecte à la demande et celle du matin (une collecte du matin qui démarre pendant un tri à la demande ; une collecte qui cède alors que l'autre a déjà fini) : les fermer demande une réservation des avis en base ;
- « Chercher les architectes » lancé à la main pendant la tâche du matin peut encore payer deux fois les mêmes recherches ;
- une lecture de plans ou un dossier dont la tâche n'a pas pu démarrer reste affiché « en lecture » jusqu'à son propre délai (le devis) ou jusqu'au ménage du lendemain matin (le dossier) ;
- « ajouter ce prix à la bibliothèque » depuis un devis dont un envoi attend sa confirmation est refusé, avec la phrase de l'envoi en attente ;
- le serveur d'e-mails n'est contrôlé qu'à l'enregistrement de ses réglages ;
- un import de 5 000 lignes en une requête n'a pas été mesuré en production (coupure à 8 s) ;
- un dossier bloqué dans la journée reste « en lecture » jusqu'au ménage du lendemain matin.

### Mise à jour v4.1.1 « l'IA fait ce qu'on lui demande depuis n'importe quelle entrée » (en ligne depuis le 25.11.2026)

**Pourquoi.** Premier usage réel du patron, le 25.11.2026 à 16:09 et 16:10 UTC : depuis « Ajouter avec l'IA », « je veux tout en zinc et non en inox » a rendu « rien à changer », avec les mots « consigne » et « portée » (cette entrée n'autorisait que des ajouts) : deux appels payés pour rien (tâches de portée `ajout`, état `sans_effet`). Et « Parler » a répondu « Dictée impossible sans connexion internet » dans un navigateur qui ne fournit pas la reconnaissance vocale (erreur `network`), alors qu'il était connecté.

**Le code seulement** : aucune migration, aucune variable, aucune donnée touchée. Branche `devis-ia-2` (depuis `a1f6e643`).
- **« Ajouter avec l'IA »** envoie la portée « tout le devis », avec une intention « ajout » donnée à l'IA comme simple indication : une demande de modification y est traitée normalement ; le titre et le bouton de la vérification suivent ce que la proposition contient. La portée `ajout` reste lisible pour les tâches déjà écrites, l'écran ne l'envoie plus ;
- **« Changer ce poste avec l'IA »** reste limitée au poste et à ses postes liés ; quand la demande va plus loin (`depasseLaPortee`, posé par le code), l'écran offre « Le faire sur tout le devis » : un nouvel appel, seulement sur ce geste ; il dit « Cette proposition sera remplacée. » quand il y en a une ;
- **« tout », « partout », « toutes les… »** ne sont pas ambigus : l'IA propose tous les postes concernés sans poser de question, le patron décoche ;
- **L'IA parle au patron avec ses mots** (« vous », ni « consigne », ni « portée », ni code d'article, ni CFC). Filet `motsDuPatron` : pour une réponse neuve, seulement le remplacement de « la consigne » par « la demande » quand elle désigne sa demande, jamais dans une désignation, une raison de changement, un message du code ni un texte entre « … », et **aucune phrase retirée** (« portée » est un mot de charpente) ; pour l'affichage des tâches d'avant, les tournures du logiciel sont réécrites ou retirées ;
- **La dictée** (`src/kit/parler.tsx`) : « La dictée de ce navigateur ne répond pas. Écrivez, ou dictez avec le micro de votre clavier. » ; ensuite le champ passe devant le bouton pour le reste de la visite ; aucun bouton « Parler » dans un navigateur sans reconnaissance vocale.

**Vérifié par trois appels réels** (reste de l'accord du patron, 0,32 $ ; 1,18 $ en tout depuis le début, sur 2 $) : le cas du patron transposé (« je veux tout en silicate et non en acrylique » depuis « Ajouter ») rend 3 changements sans question ; une demande trop large depuis un poste traite le poste et offre « Le faire sur tout le devis » ; le schéma de sortie (un champ de plus) est accepté.

**Marche à suivre** : hors de la chaîne du matin et sans demande à l'IA en file ou en cours ; 1. `main` reçoit `devis-ia-2` (avance simple) ; 2. `pnpm build` et l'essai local des cinq fonctions de fond ; 3. `git push origin main` ; 4. déploiement « ready » ; 5. `/login` 200 ; 6. aucune erreur au journal des fonctions. **Pour défaire** : Netlify, **Deploys**, le déploiement d'avant (`6b070749a3bbcf028f98b5eb`, code `4ec51669`), **Publish deploy** ; rien dans la base ; le code d'avant lit les tâches écrites par celui-ci (champs en plus ignorés).

**Fait le 25.11.2026** (accord du patron : « Oui, mettez en ligne ») : à 20:51 UTC, aucune tâche ni demande à l'IA en cours ; `main` avancé à `776a53b7`, contrôles et cinq fonctions de fond essayés en local, `git push origin main`, déploiement prêt (voir Netlify, code `776a53b7`), `/login` 200, aucune erreur au journal de l'hébergeur. **Pas encore vu** : une vraie demande du patron depuis « Ajouter avec l'IA ».

**À savoir** : la règle « tout, partout » n'est vérifiée que sur un appel ; sans retrait de phrases, une tournure du logiciel écrite malgré tout par l'IA s'afficherait (aucune sur les trois appels) ; la dictée reste celle du navigateur : dans Arc et d'autres navigateurs elle ne répond pas, une dictée qui marche partout demanderait un service de transcription (à décider par le patron).

**Prix manquants, décision du patron (25.11.2026)** : pas de recherche de prix sur internet. Une sonde réelle (4 appels, 1,14 $ sur 3 $ autorisés) n'a rendu aucun prix vérifiable : l'inox de ferblanterie n'est publié nulle part en Suisse, les fournisseurs professionnels cachent leurs prix derrière un compte client, seul un magasin de bricolage est lisible. Le futur bouton « Compléter les prix manquants » calculera avec **les tarifs de ses fournisseurs** (prix posé du catalogue − matériel d'origine + nouveau matériel), dans une table à part, jamais dans `price_items`. Branche de la sonde : `prix-internet-sonde` (non fusionnée).

### Mise à jour v4.1 « modifier un devis avec l'IA » (en ligne depuis le 25.11.2026)

**Pourquoi.** Demande du patron (25.11.2026) : après la lecture des plans, pouvoir dire ou écrire à l'IA ce qu'il faut changer (« pas de chéneaux ni de descentes en inox, je les veux en zinc ») et qu'elle adapte tout le devis ; pouvoir aussi le faire poste par poste, lui faire ajouter des postes qui manquent, et rajouter des plans oubliés. Jusqu'ici le devis se corrigeait poste par poste : 100 à 150 gestes pour changer une matière sur dix postes (relevé de l'ergonome).

**Le code seulement** : aucune migration, aucune nouvelle variable chez l'hébergeur, aucune donnée touchée. Branche `devis-ia` (depuis `cde61bf7`).
- **Trois entrées, un seul panneau** sur l'écran d'un devis : « Modifier avec l'IA » (tout le devis ; carte Postes et menu « ⋯ » au téléphone, carte de la colonne de droite à l'ordinateur), « Changer ce poste avec l'IA » (panneau d'un poste ; l'IA propose aussi les postes liés, décision du patron), « Ajouter avec l'IA » (postes manquants). Il parle (`src/kit/parler.tsx`) ou il écrit ;
- **L'IA montre d'abord, il applique** (décision du patron) : une tâche de fond prépare une proposition ; rien n'est écrit dans le devis. Il vérifie chaque changement (avant/après, « Garder ce changement », total qui suit), tape une quantité ou un prix qui manque, puis « Appliquer » ou « Annuler ». Une ligne « Revenir au devis d'avant les changements de l'IA » défait d'un pas, tant que rien d'autre n'a changé. Une demande pas claire : l'IA pose une question, avec des réponses à toucher ;
- **Jamais de prix ni de quantité inventés** : un prix vient de la bibliothèque de l'entreprise du devis (relue au moment d'appliquer), sinon le poste est « prix à donner » ; une quantité inconnue se tape avant « Appliquer » ; **le prix d'une option est obligatoire** (une option part chez le client sans passer par la garde d'envoi des prix). `price_items` n'est jamais écrite ;
- **Mêmes garde-fous que les corrections à la main** : « Appliquer » et le retour en arrière passent par `corrigerLesPostes` (version, devis signé refusé, envoi en suspens refusé, avertissement « ce devis est chez le client » puis « Corriger, puis le renvoyer ») ; refus pendant une lecture de plans ; ni le champ `lie` ni les raisons de l'IA ne vont chez le client ;
- **Où vit la proposition** : dans une tâche `jobs` de type `quote` dont la charge porte `consigne` (`src/quotes/consigne-tache.ts`). Aucun autre code ne lit les tâches par devis : le ménage du matin, le suivi de lecture et l'accueil se fondent sur `quotes.status`, que la demande ne touche pas ;
- **« Joindre des plans »** devient un vrai bouton sous « Ajouter un poste » (la fonction existait en lien dans une phrase grise) ; son comportement ne change pas : les postes déjà là restent, ceux des nouveaux plans s'ajoutent.

**L'appel à l'IA** : modèle de la lecture des devis (`QUOTE_MODEL`), sortie structurée, toute la bibliothèque de l'entreprise envoyée (mise en cache), le nom et l'adresse du client ne partent pas. Mesuré sur 11 appels réels autorisés par le patron (devis d'exemple en mémoire, bibliothèque de 229 articles, 0,86 $ en tout) : 3 à 40 s par demande (d'où la tâche de fond : une action serveur est coupée vers 26 s), 0,03 à 0,17 $ par demande ; aucune proposition n'a contenu de prix hors bibliothèque ni de quantité devinée. Non mesuré : un devis de 300 postes, une bibliothèque de 3 000 articles (environ 200 000 jetons par demande), la production.

**Lectures** : aucune lecture lourde (`rpc`) de plus. À l'ouverture d'un devis encore modifiable : deux lectures de tables (le devis, sa dernière tâche). Pendant le travail de l'IA : la même relecture toutes les 3 s, puis 5, 10 et 20 s ; arrêtée onglet caché, panneau fermé depuis 3 minutes, et après 16 minutes.

**Marche à suivre** : hors de la chaîne du matin (05:00 à 07:00 UTC) et sans tâche en cours ; 1. `main` reçoit `devis-ia` (avance simple) ; 2. `pnpm build` et l'essai local des cinq fonctions de fond ; 3. `git push origin main` ; 4. attendre le déploiement « ready » ; 5. `/login` répond 200 ; 6. le journal des fonctions ne montre aucune erreur. **Contrôles au premier usage du patron** (lecture seule) : une tâche `quote` avec `payload.consigne`, finie `done` ; aucune `rpc` nouvelle au journal de la base ; la durée de la tâche ; `quotes.version` n'avance qu'à « Appliquer ».

**Fait le 25.11.2026** (accord du patron : « Oui, mettez en ligne ») : à 16:05 UTC, aucune tâche en cours ni requête active ; `main` avancé à `4ec51669`, construction et cinq fonctions de fond essayées en local, `git push origin main`, déploiement `6b070749a3bbcf028f98b5eb` prêt à 16:07 UTC, `/login` 200, aucune erreur au journal de l'hébergeur. **Pas encore vu** : une vraie demande du patron en ligne (contrôles « au premier usage » ci-dessus), la dictée sur son téléphone.

**Pour défaire** : Netlify, **Deploys**, le déploiement d'avant (`6b069c1e41328243de1203de`, code `28af27cf`), **Publish deploy** ; `main` contient toujours le code : l'annuler d'abord dans `main` s'il est en cause. Rien à défaire dans la base. **Attention** : ne revenir en arrière que lorsqu'aucune demande à l'IA n'est en file ou en cours (`select id from jobs where type = 'quote' and payload ? 'consigne' and status in ('queued','running');`) : le code d'avant traiterait cette tâche comme une lecture de plans. Les devis déjà modifiés restent modifiés (ce sont des corrections ordinaires).

**À savoir** :
- chaque demande est un appel payant à l'IA ; « Arrêter l'IA » empêche l'appel s'il n'est pas encore parti, sinon sa réponse est ignorée (l'appel est payé) ;
- une réponse à une question de l'IA se touche d'un doigt et lance aussitôt un nouvel appel ;
- sur ordinateur large, la liste des postes laisse sa place à la vérification tant qu'une proposition « tout le devis » attend (maquette acceptée) ;
- si de nouveaux plans reprennent des éléments déjà chiffrés, la lecture peut ajouter des postes en double ; l'IA ne les retire pas seule ;
- deux postes de même désignation : après le retrait d'un poste, une réponse à une question peut viser l'autre (rare ; l'avant/après le montre) ;
- après une double panne (écriture du devis en échec, puis retrait de la marque en échec), l'écran peut dire « appliquée » alors que rien n'a été écrit : le retour en arrière est alors refusé, aucun ancien poste n'est réécrit ;
- une frappe faite sur l'écran pendant une relecture automatique du devis (demande refusée pour version dépassée) peut être perdue ;
- les réponses de l'IA varient d'un appel à l'autre sur les cas limites : c'est le patron qui garde ou écarte ;
- essai au navigateur sans l'IA : `CONSIGNE_IA_DOUBLURE` (`docs/design.md`, § 5 bis), refusé chez l'hébergeur ; essai payant : `scripts/essai-consigne-reel.ts`, à la main seulement, avec l'accord du patron ;
- non vu : la vraie dictée au micro, le clavier d'un vrai téléphone, un devis de plus de quarante postes à l'écran, un devis déjà chez le client.

### Mise à jour v4.0.6 « la collecte du matin va toujours au bout » (en ligne depuis le 25.11.2026)

**Pourquoi.** Deux pannes de la chaîne du matin, relevées en lecture seule :
- **24.11.2026** : la tâche `collect` de Vaud a duré 14 min 22 s (3 à 25 s les jours d'avant). La source n'y est pour rien : le service fédéral qui donne la commune d'un point (geo.admin.ch) répondait en 20 s par avis, pour 42 avis nouveaux, sans aucune limite de temps dans le code (`fillCommunes`, une recherche après l'autre ; jusqu'à 98 s par appel avec les nouvelles tentatives). Le tri a commencé à 05:15 et l'hébergeur a coupé la fonction à 15 minutes : tâche restée `running`, 13 avis sans tri, pas de contrôle des notes, **pas d'alerte du matin**. Le rattrapage de 06:15 n'a rien envoyé : la collecte restée « en cours » lui faisait croire le matin encore en route ;
- **23.11.2026** : la fonction planifiée a été déclenchée deux fois par l'hébergeur à 9 s d'écart : deux lots, deux séries de collectes, **deux alertes**.

**Le code seulement** : aucune migration, aucune variable, aucune donnée touchée. Branche `collecte-du-matin` (dix commits depuis `9d1e2014`).
- **Un budget de temps par tâche `collect`** (`src/jobs/budget-collecte.ts`), compté depuis son début : lectures chez la source (avis, avis PDF, communes) jusqu'à 8 min ; tri par l'IA, dernier avis envoyé à 11 min, appel en cours coupé à 12 ; contrôle des notes jusqu'à 14 ; une minute de marge avant la coupure. Le service des communes n'est plus interrogé après 3 échecs de suite. La tâche finit toujours `done` ; s'il manque quelque chose, son résultat porte `partielle: true` et `reste`, et le passage du collecteur reste `success` avec la phrase « Collecte partielle : … » dans `collector_runs.error`. Une source qui n'a pas fini de répondre n'enregistre rien et sera relue en entier ;
- **Rien n'est perdu ni compté deux fois** : un avis sans analyse est repris seul par `projects_to_analyze` à la collecte suivante de sa source ; les communes et les avis PDF manquants sont recherchés au passage suivant ; un passage partiel ne compte pas comme passage complet pour le point de départ des collectes suivantes (`.is("error", null)`) ; un avis n'est « nouveau » qu'une fois (date d'entrée dans la base) ;
- **Un filet à 06:15 UTC** (`src/jobs/rattrapage-du-matin.ts`, au début de la tâche des relances) : une collecte en file ou en cours depuis plus de 16 min passe en échec avec un message lisible (« La collecte de Vaud ne s'est pas terminée : l'hébergeur l'a arrêtée avant la fin. Ce qui n'a pas été lu ou trié sera repris à la prochaine collecte. ») ; les notes d'un lot des 3 dernières heures resté sans contrôle (ou dont le contrôle a été arrêté par l'heure) sont contrôlées, une seule fois ; l'alerte part, une seule fois (`alerted_at`). Le filet est borné à 2 min ; les 11 minutes des relances se comptent maintenant depuis le début de la tâche ;
- **Un seul lot du matin par jour** (`src/jobs/lot-du-matin.ts`, `netlify/functions/daily.mts`) : l'identifiant du lot du matin est tiré du jour à Zurich, la clé primaire refuse le second. Un lot créé mais jamais lancé (déclenchement en échec, ou resté en file plus d'une minute) est relancé au déclenchement suivant du même jour, une seule relance gagnant. « Lancer la collecte » garde un identifiant au hasard et marche à toute heure ;
- **Ce que voit l'équipe** : l'alerte du matin nomme la source qui n'a pas fini (« La collecte de Vaud n'a pas fini : la suite viendra à la prochaine collecte. ») ; elle ne dit rien quand seules des communes manquent. Réglages, panneau Sources : un état « Collecte partielle aujourd'hui à 6 h 04, 3 nouveaux », avec sa raison en gris. Aujourd'hui : une ligne grise « Collecte partielle pour Vaud : la suite sera reprise à la prochaine collecte. » qui mène aux Réglages. Récapitulatif de l'équipe : la même phrase, sans jamais faire partir l'e-mail à elle seule. Rien ne change côté client.

**Lectures** : aucune lecture lourde de plus ; deux lectures légères de `collector_runs` dans le récapitulatif (tâche de fond) ; aucune lecture de plus sur l'accueil.

**Marche à suivre** : hors de la chaîne du matin (05:00 à 07:00 UTC) et sans tâche en cours ; 1. `main` reçoit `collecte-du-matin` (avance simple) ; 2. `pnpm build` et l'essai local des cinq fonctions de fond ; 3. `git push origin main` ; 4. attendre le déploiement « ready » ; 5. `/login` répond 200 ; 6. le journal des fonctions ne montre aucune erreur.

**Contrôles au matin suivant** (lecture seule) : une seule tâche `daily` du matin, à l'identifiant tiré du jour ; cinq `collect` toutes `done` ; le résultat des notes dans la dernière (`sans_ecart`) ; `alerted_at` posé une fois ; `collector_runs.error` vide, ou « Collecte partielle : … » avec un état `success`. Au premier passage de 06:15 : la tâche `collect` de Vaud du 24.11.2026, restée `running`, passe en échec avec son message (c'est le code qui l'écrit ; ni contrôle des notes ni alerte en retard, le lot ayant plus de 3 heures) ; la vieille tâche `daily` restée `queued` depuis le 18.11.2026 n'est pas touchée.

**Fait le 25.11.2026** (accord du patron : « Oui, mettez en ligne ») : à 08:06 UTC, après la chaîne du matin, aucune tâche en cours ni requête active ; `main` avancé à `28af27cf`, construction et cinq fonctions de fond essayées en local, `git push origin main`, déploiement `6b069724ebc9a68ac1cea2bf` prêt à 08:08 UTC, `/login` 200, aucune erreur au journal de l'hébergeur. La collecte du matin même (25.11, encore avec le code d'avant) s'était bien passée : un lot, cinq collectes `done`, notes `sans_ecart` (15 675 paires, 27 tranches), alerte à 05:01:50, et les 13 avis de Vaud restés sans tri la veille triés. **Pas encore vu** : un matin entier avec ce code (contrôles ci-dessus, le 26.11.2026), et le premier passage du filet de 06:15.

**Pour défaire** : Netlify, **Deploys**, le déploiement d'avant (`6b0602d2224a4b9cd297ee84`, code `14e8e859`), **Publish deploy** ; `main` contient toujours le code : l'annuler d'abord dans `main` s'il est en cause. Rien à défaire dans la base. Attention : le code d'avant tient un passage `success` pour complet ; si un passage partiel a été enregistré entre-temps (`select source, started_at, error from collector_runs where status = 'success' and error is not null;`), relancer la collecte de cette source après le retour en arrière, ou vider d'abord ce champ `error` en connaissance de cause.

**À savoir** :
- pas de reprise le jour même : les avis non triés et les communes manquantes attendent la collecte suivante de la source (le lendemain matin, ou « Lancer la collecte ») ;
- un appel à l'IA coupé à 12 minutes a pu être facturé sans être enregistré : au plus 5 appels, rejoués au tri suivant ; il faut une collecte de plus de 11 minutes ;
- la relance du lot du matin ne sert que si l'hébergeur redéclenche le même jour ; un refus au seul déclenchement du matin se rattrape par « Lancer la collecte » ;
- une collecte à la demande qui finit trop tard pour contrôler les notes n'a pas de filet : le contrôle attend la collecte suivante (la table des notes reste tenue par ses déclencheurs) ;
- la lecture du contenu d'une réponse est maintenant retentée comme la requête (jusqu'à environ 98 s au lieu de 30 s pour un contenu lent) : pour les avis PDF de Fribourg, cela peut donner plus de collectes « partielles » un jour de source lente ;
- non vérifié au navigateur : le panneau Sources et la ligne de l'accueil en état « partielle » (textes vérifiés par des essais de rendu).

### Mise à jour v4.0.5 « Chantiers en une lecture, l'écran n'attend plus la pastille » (en ligne depuis le 24.11.2026)

**Pourquoi.** Le patron trouve l'application « un peu lente » après la v4.0.4 (22.11.2026). Le journal de la base du 19 et du 20.11.2026 (lecture seule) montre deux choses :
- **après chaque geste qui redessine la page** (choix d'entreprise, décision : `refresh`, `revalidatePath`), le serveur relit aussi la pastille de l'icône : `day_counts`, `chantiers_chiffres`, parfois `chantiers_page` (liste `nouveaux_du_matin`), l'une après l'autre, environ 2,5 s en production. Et l'écran attendait la fin de ces lectures pour changer, alors que sa propre page était prête bien avant (React garde l'écran d'avant tant qu'un `Suspense` déjà affiché n'a pas fini). Exemple relevé le 19.11 à 20:33:13 UTC : un choix d'entreprise sur Délais, page prête, puis 2,5 s de lectures de la pastille. Le 20.11 à 08:49 UTC, huit `chantiers_page` en trente secondes, avec des attentes jusqu'à 8,3 s ;
- **l'écran Chantiers** lit Nouveau, puis une `chantiers_page` par étape non vide (Gardé, Contacté, Devis, Signé), puis `chantiers_chiffres_par_entreprise` en « Toutes » : de 2 à 7 lectures lourdes de la page, plus celles de la pastille. Chez l'hébergeur, le cache d'une minute des nombres par entreprise est souvent vide (un processus par requête).

**Une migration, puis le code.** La migration marche avec le code déjà en ligne (rien n'appelle encore la nouvelle fonction) ; le code marche sans la migration (l'écran retombe sur ses lectures d'avant quand la base répond `PGRST202` ou `42883`, avec une ligne au journal du serveur). L'ordre conseillé reste : migration, contrôles, code.

La migration : `20261122100000_chantiers_en_une_lecture` par `supabase db push`. Elle :
- ajoute `public.chantiers_ecran(p_companies, p_limite, p_apres, p_note_min, p_apres_cle, p_limite_etapes, p_par_entreprise, p_decomptes, p_decomptes_entreprise, p_depuis) returns jsonb` : en un appel, Nouveau et ses nombres (`nouveau`), les nombres sans filtre de note (`sans_filtre`), les étapes Gardé à Signé (`etapes`), et à la demande les nombres par entreprise (`par_entreprise`) et les décomptes du jour (`day_counts`, non branché dans l'application). Security invoker, stable, `search_path` vide, exécutable par `authenticated` et `service_role` seulement : elle ne montre rien de plus que les appels qu'elle réunit. Chaque partie est prouvée égale à l'appel d'avant (`supabase/tests/chantiers_ecran.sql`, 420 lectures comparées : admin, membre, compte hors équipe) ;
- remplace `public.file_commune()` par `create or replace` (le crochet ne cesse jamais d'exister et garde ses droits ; `pgrst.db_pre_request` n'est pas touché) pour ajouter `chantiers_ecran` à sa liste : 18 fonctions lourdes au lieu de 17. Seule différence avec le corps de `20261119300000` : cette ligne.

Aucune table, aucune donnée, aucune note, aucune fonction existante autre que `file_commune` touchée ; `chantiers_page`, `chantiers_chiffres` et les autres restent (pages suivantes, Chercher, Statistiques, alerte du matin).

**Marche à suivre** : hors de la chaîne du matin (05:00 à 07:00 UTC) ; aucune requête active ; relever avant : nombre de migrations (117), empreinte du crochet (`select md5(prosrc) from pg_proc where proname = 'file_commune'`), réglages du rôle `authenticator`, les cinq réponses anonymes de l'API ; `db push --dry-run` liste ce seul fichier ; `db push --yes` ; `notify pgrst, 'reload schema';`. Contrôles :
1. 118 migrations, la dernière `20261122100000` ;
2. `has_function_privilege` faux pour `anon`, vrai pour `authenticated` et `service_role` sur `public.chantiers_ecran(uuid[], integer, integer, integer, text, integer, boolean, boolean, uuid, timestamptz)` ;
3. les trois rôles gardent le droit d'exécuter `public.file_commune()` ; `select setconfig from pg_db_role_setting where setrole = 'authenticator'::regrole;` inchangé (`statement_timeout=8s`, `lock_timeout=8s`, `pgrst.db_pre_request=public.file_commune`) ;
4. l'API répond comme avant aux mêmes cinq requêtes anonymes, et le compteur du crochet (`select calls from extensions.pg_stat_statements where query = 'select "public"."file_commune"()';`) monte toujours ;
5. en lecture seule, rôle `authenticated` simulé, résultat vraiment utilisé (`select length(public.chantiers_ecran()::text)`, puis avec `p_par_entreprise => true`) : les deux passent sous la coupure de 8 s ; noter les temps, à côté de `chantiers_page` seule pour Nouveau ;
6. prix inchangés (589, même empreinte), nombre d'avis et de paires de notes inchangés par la migration.

**Le code** (branche `chantiers-une-lecture-app`, cinq commits depuis `d8efc503`) :
- **Chantiers en une lecture** (`src/chantiers/lecture-ecran.ts`, `src/app/(app)/(coque)/chantiers/page.tsx`) : la page ne fait plus qu'une lecture lourde, `chantiers_ecran`. Les nombres par entreprise y sont demandés seulement quand le cache d'une minute est vide, et le remplissent (pour un membre de l'équipe seulement, comme avant). Mesuré en local : « Toutes » 5 → 3 lectures lourdes à froid, 3 → 2 au second passage ; une entreprise 4 → 3 puis 3 → 2 ; « Toutes » avec une note minimale 6 → 3 puis 4 → 2. Ce qui reste est la pastille. Rien ne change à l'écran : 25 écrans comparés au caractère près (téléphone et ordinateur, filtres, « Voir la suite », `?dn=`, listes). Restent comme avant : `?liste=…`, `?commune=`, `?dn=` (qui garde sa lecture `chantiers_chiffres` d'abord), la ligne d'un chantier par clé, les devis de l'étape Devis ;
- **L'écran n'attend plus la pastille** (`src/app/(app)/layout.tsx`, `src/app/(app)/shell/cle-du-rendu.ts`) : le `Suspense` de la pastille reçoit une clé neuve à chaque rendu du serveur. Après un geste qui redessine la page, React pose la page dès qu'elle est prête ; la pastille arrive ensuite, et l'icône garde son nombre d'avant en attendant. Au premier chargement, rien ne change ; la pastille n'est pas lue plus souvent. Mesuré en local aux conditions de la production (120 ms par appel, lectures lourdes ×4), du clic au changement de l'écran : choix d'entreprise sur Délais 2 022 → 759 ms ; Chantiers vers une entreprise 2 721 → 1 234 ms.

**Ce qui change pour l'équipe** : après un choix d'entreprise ou une décision, l'écran change sans attendre l'icône ; Chantiers arrive en une lecture ; rien d'autre ne change à l'écran. À savoir : Nouveau n'arrive plus avant Gardé à Signé, tout arrive ensemble ; en « Toutes », quand le cache est vide, Nouveau attend aussi les nombres par entreprise (local : 86 ms sans, 191 à 230 ms avec).

**Mettre le code en ligne, juste après la migration et ses contrôles** : 1. `main` reçoit `chantiers-une-lecture-app` (avance simple depuis `d8efc503`) ; 2. `pnpm build` et l'essai local des cinq fonctions de fond ; 3. `git push origin main` ; 4. attendre le déploiement « ready » ; 5. `/login` répond 200 ; 6. le journal des fonctions ne montre aucune erreur ; 7. au premier passage du patron, le journal de la base montre `rpc/chantiers_ecran` en 200 avec `x-file-attente-ms`, et plus de `chantiers_page` par étape à l'ouverture de Chantiers.

**Pour défaire** : d'abord le code (Netlify, **Deploys**, le déploiement d'avant, `6aff5a506ef1cb331003c5f0`, code `77fb6743`, **Publish deploy** ; `main` contient toujours le code : l'annuler d'abord dans `main` s'il est en cause). Ensuite seulement, si la base est en cause, `docs/defaire/20261122100000_chantiers_en_une_lecture.sql` dans **SQL Editor**, le fichier entier, en une seule exécution : il remet d'abord la file commune d'avant (corps identique à `20261119300000`, vérifié par `diff` et par l'empreinte relevée en production), puis retire la fonction et la ligne d'historique ; passé une seconde fois, il ne change rien. Si le script passe alors que le nouveau code est encore en ligne, l'écran retombe sur ses lectures d'avant (`PGRST202`, ou `42883` le court instant où PostgREST n'a pas relu sa liste). Le code d'avant marche avec la migration en place : défaire la base n'est jamais obligatoire.

**Fait le 24.11.2026, le code seulement** (accord du patron : « Oui, mettez en ligne ») : le mot de passe de la base saisi a été refusé (`28P01`, au `db push --dry-run` : rien n'a été écrit dans la base) et la seconde demande est restée sans réponse. Le code marchant sans la migration, il a été publié d'abord : `main` avancé à `14e8e859`, les cinq fonctions de fond se chargent, `git push origin main` à 21:34 UTC, déploiement `6b0602d2224a4b9cd297ee84` prêt à 21:36 UTC, `/login` 200, aucune erreur au journal de l'hébergeur. Relevé avant, inchangé : 117 migrations (dernière `20261119300000`), 187 fonctions, crochet `md5(prosrc)` = `3d54af0c6026bf7ab82503d9194a7509`, réglages d'`authenticator` (`statement_timeout=8s`, `lock_timeout=8s`, `pgrst.db_pre_request=public.file_commune`), 589 prix, 15 555 paires de notes, aucune requête active. **En attendant la migration** : l'écran qui n'attend plus la pastille est en service ; Chantiers demande `chantiers_ecran`, reçoit `PGRST202` et fait ses lectures d'avant (un aller-retour de plus par affichage, une ligne au journal du serveur). **La migration, le même soir** (le patron a ressaisi le mot de passe : « j'ai dû me tromper ») : `db push --dry-run` liste le seul fichier, aucune requête active, `db push --yes` à 22:16 UTC (1 s), `notify pgrst, 'reload schema'`. Contrôles justes : 118 migrations (dernière `20261122100000`), 188 fonctions ; `chantiers_ecran` fermée à `anon`, ouverte à `authenticated` et `service_role` ; `file_commune` toujours ouverte aux trois rôles ; réglages d'`authenticator` inchangés ; empreintes des deux fonctions égales à celles de la base locale essayée (`file_commune` `56e1f5bb…`, `chantiers_ecran` `766b34f0…`) ; l'API répond comme avant aux mêmes requêtes anonymes (tables 200, `OPTIONS` 200, `chantiers_page` 401) et refuse `chantiers_ecran` à un anonyme (401, 42501) ; le compteur du crochet monte ; 589 prix (même empreinte), 15 555 paires, 3 111 avis, inchangés. **Mesuré en production**, lecture seule, rôle `authenticated`, coupure à 8 s, base chaude : `chantiers_page` seule pour Nouveau 0,40 s ; `chantiers_ecran()` 0,42 à 0,48 s ; avec `p_par_entreprise => true` 0,84 à 0,91 s (avant : 0,40 s + une `chantiers_chiffres_par_entreprise` à part, 0,66 à 0,76 s). **Pas encore vu** : un vrai passage du patron (`rpc/chantiers_ecran` en 200 au journal de la base).

**Pas encore fait, à mesurer en ligne** : la part du gain chez l'hébergeur (le cache d'une minute y est souvent vide) ; le gain après une décision (mesuré seulement sur le choix d'entreprise) ; l'absence de clignotement de la pastille sur le téléphone du patron. **Suite possible** : la pastille coûte encore deux à trois lectures lourdes après chaque geste et occupe la file de la base environ 2,5 s ; les réunir en une seule lecture serait le lot suivant.

### Mise à jour v4.0.4 « la file commune des lectures lourdes, un seul toucher compte » (en ligne depuis le 19.11.2026)

**Pourquoi.** Le 19.11.2026 de 18:12 à 18:14 UTC, pendant que le patron ouvrait Chantiers, le journal de la base montre 6 `chantiers_page` (2,6 à 4,1 s chacune, 0,4 s seule) et 3 `chantiers_chiffres_par_entreprise` lancés à 30 ms d'écart : le patron avait touché trois fois l'onglet pendant que la page arrivait, et chaque toucher a relancé le rendu entier dans un autre serveur de l'hébergeur (trois serveurs, les lectures l'une après l'autre dans chacun, ensemble dans la base). Les trois `chantiers_chiffres_par_entreprise` ont été coupés à 8,6–8,9 s (0,6 s seule). Ces lectures demandent environ 4,2 s quand elles passent une à une ; ensemble, il a fallu 11 s, avec trois erreurs. La file de l'application ne vaut que pour un processus, et sur l'hébergeur chaque requête a le sien. Désormais, c'est la base qui fait passer les lectures lourdes une par une, quel que soit le processus qui les demande.

**Une migration, puis le code, l'un à la suite de l'autre.** La migration marche avec le code déjà en ligne (qui en profite tel quel) ; le code marche sans la migration (`YZ503` n'arrive alors jamais). La migration : `20261119300000_file_commune` par `supabase db push`. Elle ajoute la fonction `public.file_commune()` et la déclare comme crochet de l'API (`alter role authenticator set pgrst.db_pre_request = 'public.file_commune'`, puis `notify pgrst, 'reload config'`, dans la même transaction). PostgREST appelle ce crochet avant chaque requête, dans la transaction de la requête :
- pour un appel d'une des 17 fonctions lourdes de sa liste (`accueil`, `chantiers_page`, `chantiers_chiffres`, `chantiers_chiffres_par_entreprise`, `tour_du_jour`, `day_counts`, `day_gestures`, `map_points`, `project_overview`, `draft_holes`, `draft_readiness`, `lettres_et_offres`, `lettres_et_offres_comptes`, `attestations_a_renouveler`, `recherche_generale`, `notes_verifier`, `notes_verifier_tranche`), il prend un verrou jusqu'à la fin de la requête. Une seule de ces lectures tourne à la fois ; les autres attendent et passent dans l'ordre d'arrivée. Chaque réponse porte l'en-tête `x-file-attente-ms`, qui donne son attente ;
- pour tout le reste (tables, écritures, fonctions courtes, requêtes anonymes), il ne fait rien (3 à 5 µs dans la base). La connexion (Auth) ne passe pas par lui ;
- l'attente a sa propre coupure : la lecture garde ensuite ses 8 s entières. Après 7 s d'attente, la requête renonce : HTTP 503, code `YZ503`, message « Base occupee : … » (sans accents, voir « À savoir »).

Aucune table, aucune donnée, aucune fonction lourde ni fonction de note touchée. **Ce qui change pour l'équipe** : sur un écran qui lance beaucoup de lectures, ou quand plusieurs personnes et la tâche du matin lisent en même temps, les lectures passent au lieu d'être coupées à 8 s. Chacune peut attendre son tour quelques secondes. Si la base est saturée plus de 7 s, la requête échoue avec `YZ503`, là où elle échoue aujourd'hui avec `57014` : avec le code de cette mise à jour, l'écran dit « La base est occupée. Réessayez dans un instant. » ; avec le code d'avant, l'erreur habituelle.

**Marche à suivre** : hors de la chaîne du matin (05:00 à 07:00 UTC) ; aucune requête active ; `db push --dry-run` liste ce seul fichier ; `db push --yes`. Contrôles dans **SQL Editor** :
1. `select setconfig from pg_db_role_setting where setrole = 'authenticator'::regrole;` contient `pgrst.db_pre_request=public.file_commune`, à côté de `statement_timeout=8s` et `lock_timeout=8s`, inchangés ;
2. `has_function_privilege` vrai pour `anon`, `authenticated` et `service_role` sur `public.file_commune()`. Les trois sont nécessaires : sans ce droit, toute l'API refuse ce rôle ;
3. l'API appelle bien le crochet. Par l'API, avec la clé de service (jamais affichée) : une `rpc` de la liste (`day_counts`) répond 200 **avec** l'en-tête `x-file-attente-ms` ; une lecture de table (`companies?select=id&limit=1`) répond 200 **sans** cet en-tête. Et dans la base : `select calls from extensions.pg_stat_statements where query = 'select "public"."file_commune"()';` (la forme exacte qu'envoie PostgREST ; `like '%file_commune%'` attraperait aussi les commandes de la migration et serait toujours vrai) est au-dessus de 0 et monte. Sans l'en-tête : `notify pgrst, 'reload config';` et recommencer ;
4. au premier chargement de Chantiers par le patron, le journal des appels `/rest/v1/rpc/` montre les lectures l'une après l'autre, aucune coupée à 8 s. Pendant ce chargement, `select count(*) from pg_stat_activity where wait_event = 'advisory';` compte celles qui attendent.

**Le code** (branche `bousculade`) :
- **Un seul toucher compte** (`src/app/(app)/shell/une-seule-navigation.tsx`, posée dans la coque de l'application seulement, jamais sur les pages du client ni `/login`) : un toucher sur un lien est ignoré quand il redemanderait ce qui est déjà en route (le même lien déjà touché et sa page pas encore là ; ou l'onglet de la page affichée pendant qu'elle arrive encore, ou retouché dans les 2 s). Dans le doute elle laisse passer : téléchargements (`/api/…`, fichiers), nouvel onglet, liens du client, page déjà arrivée, « Réessayer », clic arrêté par un « Quitter la page ? » refusé ; au-delà de 20 s (8 s si l'adresse ne change pas) tout passe. Mesuré au navigateur, construction de production, réponse retardée de 4 s : trois touchers sur Chantiers depuis une autre page = 1 requête au lieu de 3.
- **« La base est occupée. Réessayez dans un instant. »** quand la file renonce (`YZ503`), sur Aujourd'hui, Chantiers, Chercher, une commune, la Carte et les écrans d'erreur des pages ; les messages de `PGRST002` et de la coupure `57014` ne changent pas ; les lectures « en dernier » restent muettes.
- **Tâches de fond** : une lecture refusée par la file est relancée une fois après 1,5 s (dans `executeJob` : le contrôle des notes par tranches, l'alerte de fin de collecte).
- **Ce qui reste hors de portée du code** : une page quittée en route continue de lire côté serveur ; deux onglets, deux personnes, une tâche de fond et un écran lisent toujours en même temps dans des serveurs différents. C'est la file de la base qui les ordonne.

**Mettre le code en ligne, juste après la migration et ses contrôles** : 1. `main` reçoit `bousculade` (avance simple) ; 2. `git push origin main` ; 3. attendre le déploiement « ready » chez l'hébergeur ; 4. `/login` répond 200 ; 5. le journal des fonctions ne montre aucune erreur ; 6. les cinq fonctions de fond se chargent (essai local des paquets). **Pour défaire le code** : Netlify, **Deploys**, le déploiement d'avant (`6aff2c028fea94dcb2427bcf`, code `5e49d9a5`), **Publish deploy** ; attention, `main` contient toujours ce code et la prochaine publication le remettrait en ligne : l'annuler d'abord dans `main` s'il est en cause. Le code d'avant marche avec la file en place.

**Fait le 19.11.2026** (accord du patron : « Oui, mettez en ligne ») : base au calme ; migration à 20:19 UTC (1 s) ; code `77fb6743` publié à 20:23 UTC (déploiement `6aff5a506ef1cb331003c5f0`). Contrôles justes : 117 migrations, 187 fonctions, réglage `pgrst.db_pre_request=public.file_commune` à côté de `statement_timeout=8s` et `lock_timeout=8s`, droits vrais pour les trois rôles, prix inchangés, 2 723 avis, 13 615 paires. L'API répond comme avant aux mêmes cinq requêtes anonymes (table 200, `OPTIONS` 200) ; le compteur du crochet (`select "public"."file_commune"()`) monte à chaque requête qui touche la base ; rejoué comme l'API, rôle `authenticated`, lecture seule : une fonction de la liste pose `x-file-attente-ms`, une lecture de table ne pose rien. `/login` 200, les cinq fonctions de fond se chargent, aucune erreur au journal de l'hébergeur. **La preuve en production** (9 sessions `psql` lancées ensemble, lecture seule, rôle `authenticated`, coupure à 8 s : 3 `accueil`, 3 `chantiers_chiffres`, 3 `chantiers_chiffres_par_entreprise`) : **sans la file, 0 sur 9 : toutes coupées à 8 s** ; **avec la file, 6 sur 9 passent** (attente 0,1 à 6,0 s, lecture 0,6 à 2,2 s), 3 renoncent proprement (`YZ503` après 7,8 s). C'est le pire cas : chaque session ouvrait une connexion froide, où le premier appel coûte environ le double (`accueil` seule : 1,6 s à froid, 0,73 s sur une connexion chaude ; `chantiers_chiffres` 0,43 / 0,38 s ; `chantiers_chiffres_par_entreprise` 0,76 / 0,66 s) ; l'API garde ses connexions chaudes. **Ce que la mesure dit du serveur** : il sert environ une lecture lourde par seconde ; au-delà, la file fait attendre, puis renonce. **Reste à lire** : le prochain passage du patron dans le journal (lectures l'une après l'autre, aucune coupée), et la collecte du matin (contrôle des notes en 23 tranches, alerte partie).

**Refusé par l'hébergeur le même jour** (accord du patron : « Oui, passez en Europe ») : faire tourner les fonctions en Europe. Elles tournent à `us-east-2` (Ohio) alors que la base est à `eu-west-1` (Irlande) et le patron en Suisse : chaque appel à la base traverse l'Atlantique. `functions_region` refusé par l'API (422) pour `dub`, `eu-west-1`, `eu-west-2`, `eu-central-1`, `eu-west-3` : la documentation de Netlify réserve le choix de la région aux offres payantes. Rien n'a changé. À décider par le patron, avec le serveur de base plus puissant.

**Couper la file en une commande** (si elle gêne ; effet immédiat, aucun code à republier, la fonction reste mais n'est plus appelée) :
`alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';`
Pour la remettre : `alter role authenticator set pgrst.db_pre_request = 'public.file_commune'; notify pgrst, 'reload config';`

**Pour défaire** : d'abord la commande ci-dessus, puis, une seconde plus tard, le script du dépôt `docs/defaire/20261119300000_file_commune.sql` dans **SQL Editor**, le fichier entier, tel quel, en une seule exécution. En une transaction, il retire le réglage, la fonction et la ligne d'historique ; passé une seconde fois, il ne change rien. Si le script passe seul, sans la commande d'abord, les requêtes qui tombent dans l'instant où PostgREST relit sa configuration reçoivent une erreur 404 (42883). Mesuré sur une copie : 15 requêtes sur 4 279, à un rythme d'environ 1 000 par seconde.

**À savoir** :
- **ne jamais retirer ni renommer `public.file_commune()`, ni lui retirer un droit, tant que le réglage est posé** : toute l'API tombe (404, code 42883 ; ou 401, code 42501, pour le rôle privé de son droit ; mesuré). On coupe toujours d'abord, par la commande ci-dessus ;
- ajouter ou retirer une fonction de la file : une migration qui remplace `public.file_commune()` (`create or replace`), sans rien d'autre et sans rechargement de PostgREST. **Ce crochet tourne avant chaque requête : une faute dans son code fait tomber toute l'API.** Tout changement passe donc `supabase/tests/file_commune.sql` (sa partie 4 l'exécute vraiment) et `src/lib/supabase/base-occupee.test.ts` (la liste recopiée dans l'application doit rester égale à celle de la migration) ;
- en local, le réglage est posé sur le rôle pour toutes les bases : un `supabase db reset` sur une branche qui n'a pas cette migration retire la fonction mais laisse le réglage, et toute l'API locale répond 404 (42883). Remède : la commande de coupure ci-dessus ;
- `notes_verifier()` (la comparaison entière, 14,6 s en production, toujours coupée) est dans la liste : si elle tournait, elle tiendrait la file 8 s. Elle ne sert plus qu'en repli, quand `notes_verifier_tranche` est absente ;
- une page qui enchaîne plusieurs lectures lourdes peut attendre jusqu'à 7 s par lecture sur une base saturée (mesuré en local, file tenue exprès : Chercher 14,9 s, Carte 15,4 s avant « La base est occupée ») ; l'hébergeur coupe vers 26 s. À surveiller au premier chargement ;
- les appels de fonctions de l'application passent tous en POST, que postgrest-js ne relance jamais. Ne pas écrire `{ get: true }` sur une fonction de la liste : la bibliothèque relancerait d'elle-même jusqu'à 3 fois un 503, sans attendre (`Retry-After: 0`), soit jusqu'à 4 attentes de 7 s ;
- une lecture qui va jusqu'à la coupure de 8 s retient la file tout ce temps : celles qui attendent derrière elle renoncent au bout de 7 s (`YZ503`). Aujourd'hui, sans la file, la même situation les fait couper toutes ;
- les lectures qui attendent gardent chacune une connexion de PostgREST. Si plus de lectures lourdes arrivent ensemble que le pool n'a de connexions, les lectures légères attendent elles aussi une connexion libre (mesuré sur la copie : jusqu'à 0,9 s avec 13 lectures pour 10 connexions, 66 ms au plus avec 20 connexions). Ne jamais agrandir le pool sans la file : sans elle, 13 lectures sur 20 connexions ont fait tuer Postgres par manque de mémoire sur la copie bridée ;
- le message de `YZ503` est sans accents : avec un seul caractère accentué dans cette erreur, même écrit `é`, PostgREST 14.18 répond 500 « Something went wrong » (mesuré). L'application doit reconnaître le code et dire la chose elle-même en français.

### Mise à jour v4.0.3 « le contrôle des notes par tranches » (en ligne depuis le 19.11.2026)

**Pourquoi.** Le 19.11.2026, à la fin de la première collecte lancée depuis la v4 (08:13 UTC, à la main : 5 sources, 43 avis créés et analysés), le contrôle des notes a été coupé : `rpc/notes_verifier` → 500 après 8,2 s, « canceling statement due to statement timeout », et `jobs.result.notes` = `{"etat": "impossible", "raison": "erreur"}`. Mesuré ensuite à la main, en lecture seule, base au repos : la comparaison entière demande **14,61 s pour 13 615 paires** (0 écart), et la base coupe à 8 s, clé de service comprise. Ce contrôle ne pouvait donc jamais passer en production, ni la réparation générale qu'il lance. Les 2,9 s notés le jour J venaient d'une copie sur le Mac (production : environ 4,3 fois plus lente). Le même journal montre quatre lectures lourdes parties dans la même milliseconde depuis la tâche de fond (l'alerte de fin de collecte, `src/push/send.ts` : `day_counts`, `day_gestures`, `day_stakes`, `chantiers_chiffres`), puis `chantiers_page` en 6,4 s, tout près de la coupure : le client à clé de service ne passait pas par la file des lectures.

**Une migration, puis le code** (l'ordre inverse marche aussi : sans la fonction, le code retombe sur `notes_verifier()`, qui reste coupé comme aujourd'hui, et le dit avec `repli: true`) :
1. `20261119200000_notes_verifier_par_tranches` par `supabase db push` : la fonction nouvelle `notes_verifier_tranche(p_tranche, p_tranches)`, clé de service seulement. Elle compare une part des avis (découpage stable par identifiant, en intervalles contigus : un avis ne change jamais de tranche, chaque paire est dans une tranche et une seule), ne recalcule que les avis en écart, retire une paire dont l'avis n'existe plus, et rend `{"ecarts", "repare", "paires"}` pour la tranche. Le filtre est posé des deux côtés avant le rapprochement : le coût suit la taille de la tranche. Elle n'ajoute qu'une fonction : aucune table, aucune donnée, aucune note touchée, `notes_verifier()` inchangée.
2. Le code (`controle-des-notes`) : le contrôle du matin compte les paires, puis appelle les tranches l'une après l'autre (environ 600 paires chacune, au moins 12 tranches : 23 aujourd'hui), une demi-seconde de pause entre deux ; seules les tranches réparées sont rappelées pour confirmer ; une tranche qui ne répond pas rend tout le contrôle « impossible » (jamais un « 0 écart » partiel), avec la tranche en cause et le nombre de tranches passées. `createAdminClient()` passe par la file des lectures : dans un même processus, jamais deux `rpc` lourdes ensemble, clé de service ou session ; les tâches de fond lisent « en dernier ». Défaut trouvé à la relecture et corrigé avant la mise en ligne : le minuteur d'attente des lectures « en dernier » était détaché du processus (`unref`) ; dans une tâche de fond de Netlify, où rien d'autre ne retient le processus, Node serait sorti avant la lecture (ni alerte du matin, ni contrôle des notes). Il retient maintenant le processus, et un essai le prouve dans un processus à part (`src/lib/supabase/file-lectures.test.ts`).

**Temps mesurés** (fonction réellement appelée, 0 écart) : sur la copie de la production (13 400 paires, réglages de la production), entière 3,4 s ; une tranche sur 24 : 122 ms en moyenne, 178 ms au plus ; une tranche dont toutes les paires sont à réparer : 323 ms. Estimation en production (× 4,3) : 0,5 s en moyenne, 0,8 s au plus, 1,4 s en réparation. **À mesurer pour de bon juste après la poussée** (ci-dessous). Lectures lourdes en même temps à la fin d'une collecte, dans la tâche de fond : 4 avant, 1 après.

**Marche à suivre** : hors de la chaîne du matin (05:00 à 07:00 UTC) ; aucune requête active, aucune tâche en cours ; `db push --dry-run` liste ce seul fichier ; `db push --yes` ; `notify pgrst, 'reload schema';` ; contrôles : 116 migrations, 186 fonctions, prix `589|7e79b386249047b9121354c5bafb0582`, « la table = le calcul » 0 et 0, `has_function_privilege` faux pour `anon` et `authenticated` sur `public.notes_verifier_tranche(integer, integer)`, vrai pour `service_role`. Puis publier le code. Le contrôle lui-même se lit à la collecte suivante (le lendemain matin, ou une collecte que le patron lance) : `jobs.result.notes` de la dernière collecte du lot = `{"etat": "sans_ecart", "paires": …, "tranches": …}`, et dans le journal de la base chaque `rpc/notes_verifier_tranche` en 200, l'une après l'autre, chacune sous 2 s.

**Pour défaire** : republier le code d'avant (`3d02316a`), puis `psql -v ON_ERROR_STOP=1 -f docs/defaire/20261119200000_notes_verifier_par_tranches.sql` (retire la fonction et la ligne d'historique ; passé une seconde fois, il s'arrête sans rien changer).

**Fait le 19.11.2026** (accord du patron : « Oui, mettez en ligne ») : base au calme (0 requête active, 0 tâche en cours) ; migration à 17:03 UTC (1 s) ; code `5e49d9a5` publié à 17:06 UTC (déploiement `6aff2c028fea94dcb2427bcf`). Contrôles justes : 116 migrations, 186 fonctions, 7 vues, 72 déclencheurs, prix inchangés, 2 723 avis et analyses, 13 615 paires, 0 devis, `anon` et `authenticated` refusés, `service_role` admis. **Les 23 tranches passées à la main, l'une après l'autre, dans une transaction en lecture seule : 0 écart partout, 510 à 700 paires par tranche (13 615 en tout), 0,4 à 1,0 s chacune** (15,4 s en tout, contre 14,6 s d'un bloc coupé à 8 s). `/login` 200 ; les cinq fonctions de fond reconstruites depuis ce code se chargent ; aucune erreur au journal de l'hébergeur. **Reste à lire à la prochaine collecte** : `jobs.result.notes` = `sans_ecart`, 23 tranches, et l'alerte de fin de collecte bien partie.

**À savoir** : la file vaut pour un seul processus ; une tâche de fond et un écran ouvert, ou deux serveurs, peuvent encore lire en même temps (d'où la pause entre deux tranches). Le contrôle ajoute environ 25 s à la dernière collecte du lot. Aucun écran ne lit `jobs.result.notes` : il se lit à la main (point 24 de la liste de la v4.0).

**Le même jour, chez l'hébergeur** (accord du patron : « Oui, éteignez-la ») : Netlify ajoutait à chaque page, pages des clients comprises (`/devis/accepter/…`), le script d'une étiquette « Powered by Netlify » (sites de l'offre gratuite). Réglage du site `built_with_badge_enabled` passé à faux par l'API ; contrôlé : le script n'est plus dans `/login` ni dans la page d'acceptation d'un devis. Il reste un commentaire invisible dans le code de la page (« This site is hosted on Netlify »), que seul quelqu'un qui lit le code source voit. Pour défaire : Netlify, **Project configuration → General**, rallumer l'étiquette.

### Mise à jour v4.0.2 « l'accueil en une lecture » (en ligne depuis le 19.11.2026)

**Pourquoi.** Le serveur de base de production ne supporte qu'une lecture lourde à la fois (v4.0.1 ci-dessous). L'accueil en faisait 5 avant son contenu puis 3 ; il n'en fait plus qu'une. La rangée « Par entreprise » et les boutons d'entreprise de « Écarter les avis notés 2 ou moins », coupés en urgence dans `c7db82f2`, reviennent.

**Une migration, puis le code, l'un à la suite de l'autre** (accord du patron à demander) :
1. `20261119100000_lecture_de_l_accueil` par `supabase db push` : les fonctions nouvelles `accueil(p_companies, p_a_trier, p_limite, p_depuis, p_par_entreprise)` et `chantiers_chiffres_par_entreprise(p_note_min, p_depuis)`, les décisions lues par jointure dans `nouveaux_par_entreprise`, le rail qui calcule plusieurs choix d'entreprises d'un coup. Les fonctions d'avant gardent signature, droits et résultats (prouvé identique octet pour octet par l'auteur sur deux copies, 144 153 et 118 299 lignes ; par le relecteur sur 8 280 lectures, 16 choix d'entreprises, cinq rôles). Aucune table, aucune donnée, aucune note touchée ; `set local lock_timeout = '5s'` en tête : si une lecture tient la vue, la poussée renonce sans rien changer, et on la relance. Les définitions de la production (178 fonctions, 7 vues, 121 index, 81 politiques) sont égales à celles de la copie des preuves (comparé en lecture seule le 19.11.2026).
2. Le code (`accueil-une-lecture`, tête `d2bb38e3`) : Aujourd'hui lit `accueil(p_par_entreprise => false)` ; la rangée « Par entreprise » se lit à part, en dernier, gardée une minute (commune à l'équipe, comme la pastille) ; si la base ne connaît pas la fonction ou le paramètre (`PGRST202`), l'écran retombe sur les lectures d'avant. **Entre les deux étapes, les écrans d'aujourd'hui sont environ 6 % plus lents** (mesuré sur la copie) : ne pas laisser d'intervalle.

**Marche à suivre** : hors de la chaîne du matin (05:00 à 07:00 UTC) ; aucune requête active (`pg_stat_activity`) ; `db push --dry-run` liste ce seul fichier ; `db push --yes` ; `notify pgrst, 'reload schema';` ; contrôles : 115 migrations, prix `589|7e79b386249047b9121354c5bafb0582`, notes 0 et 0, `has_function_privilege('anon', 'public.accueil(uuid[], integer, integer, timestamptz, boolean)', 'execute')` faux, et en lecture seule, rôle `authenticated` : chaque clé d'`accueil()` égale à l'appel qu'elle remplace ; mesurer `accueil(p_par_entreprise => false)`, `accueil()` et `chantiers_chiffres_par_entreprise()`. Puis publier le code et lire le journal de la base au premier chargement du patron.

**Pour défaire** : republier le code d'avant (`bb3ef0ee`), puis `psql -v ON_ERROR_STOP=1 -f docs/defaire/20261119100000_lecture_de_l_accueil.sql`.

**Fait le 19.11.2026** (accord du patron : « Oui, allez-y ») : migration à 07:49 UTC (2 s, aucune requête active, tâches du matin finies), code `3d02316a` publié à 07:51 UTC. Contrôles justes : 115 migrations, 185 fonctions, 7 vues, 72 déclencheurs, prix inchangés, notes 0 et 0 sur 13 400, `anon` refusé, et chaque partie d'`accueil()` égale à l'appel qu'elle remplace (à trier, tour, `day_counts`, lettres, les 5 entreprises, `chantiers_chiffres_par_entreprise`). Temps en production, rôle `authenticated`, aller-retour compris : `accueil(p_par_entreprise => false)` 0,65 à 0,75 s (77 ko) ; `accueil()` 1,23 s ; `chantiers_chiffres_par_entreprise()` 0,60 s ; `chantiers_chiffres()` 0,38 s ; `chantiers_page(30)` 0,38 s ; `tour_du_jour()` 0,53 s.

**À savoir** : avec la lecture unique, une seule partie en panne fait tomber tout Aujourd'hui (« Les chantiers n'ont pas pu être lus », « Réessayer »). `p_limite` reste à 500 : l'écran tire des listes Gardé à Signé toutes les lignes qui demandent un geste, où qu'elles soient (essai : à 100, les 12 offres à rendre, aux rangs 207 à 233, disparaissent). La réponse grossira avec les décisions (2,9 Mo et 451 ms en local quand 78 % des avis sont décidés) : le lot suivant fera rendre ces lignes par la base dans leurs propres listes.

### Mise à jour v4.0.1 « lectures plus légères » (en ligne depuis le 19.11.2026)

**Pourquoi.** La v4.0 est en ligne depuis le 18.11.2026 (71 migrations à 19:15 UTC, code publié à 19:16 UTC). À la première connexion du patron, l'accueil est resté vide : le serveur de base de production est le plus petit modèle de Supabase (formule gratuite, processeur partagé, 0,5 Go) ; une lecture lourde y prend 0,3 à 3 s seule, et l'accueil en lançait huit à seize ensemble, coupées par le délai de 8 s du rôle `authenticated` (réponse 500, code 57014). Les répétitions avaient mesuré les lectures une par une, sur un Mac : **avant toute mise en ligne qui touche des lectures, rejouer le chargement complet d'un écran, toutes ses lectures ensemble, rôle `authenticated`, contre la production en lecture seule ou une base de la même taille.**

**Déjà en ligne, code seul (accord du patron du 18.11.2026, « Corriger et rester en v4 »)** : `b5690c36` (les appels `/rest/v1/rpc/…` du client de l'utilisateur passent un par un, `src/lib/supabase/file-lectures.ts`) puis `c7db82f2` (une liste vide n'est plus lue ; les nombres par entreprise coupés derrière `NOMBRES_PAR_ENTREPRISE` ; « Aussi à faire » et la pastille en dernier ; écran d'erreur global en français). Mesuré en production ensuite : l'accueil s'affiche en 6 s environ (cinq lectures), sans erreur. La fonction Netlify est coupée vers 26 s.

**Ce que cette mise à jour passe en base (accord du patron : « Oui, appliquez maintenant », 19.11.2026)** : trois migrations, en un seul `supabase db push` sans option, dans l'ordre des noms :
1. `20261117560000_menage_ancien_tri` (le ménage de la v4.0, partie F plus bas, resté en attente) ;
2. `20261118200000_draft_readiness_leger` (l'état des lettres : le texte de chaque lettre lu une seule fois) ;
3. `20261118210000_lectures_plus_legeres` (la vue `nouveaux_par_entreprise`, `chantiers_rail_partiel`, `chantiers_page`, `lettres_et_offres`).

Mêmes signatures, mêmes droits, mêmes résultats : prouvé identique octet pour octet sur une copie de la production (auteur : 144 281 lignes ; relecteur : 79 395 lignes sur la copie, 94 376 sur une copie variée de 4 500 décisions). Aucune table, aucune donnée, aucune note touchée ; pas de recalcul des notes à faire. Les définitions de la production (183 fonctions, 9 vues) sont égales à celles de la copie qui a servi aux preuves (comparé en lecture seule le 18.11.2026). Gain mesuré sur la copie : 2,5 à 4 fois moins de calcul par lecture (pages touchées : `chantiers_chiffres` 53 825 → 14 628, `chantiers_page` 56 654 → 17 308, `tour_du_jour` 69 422 → 25 045, `lettres_et_offres` 22 250 → 7 838, `day_counts` 20 192 → 5 774). **Ce gain fond quand les décisions s'accumulent** (relecture : sur une base où 70 % des avis ont une décision, `chantiers_chiffres` ne gagne plus que 25 %) : un lot suivant lira les décisions par jointure.

**Marche à suivre**
1. Hors de la chaîne du matin (05:00 à 07:00 UTC) et sans personne dans l'application : la 210000 remplace la vue `nouveaux_par_entreprise` et le ménage touche `project_triage` ; chacune attend la fin des lectures en cours, et une lecture arrivée pendant ce temps attend à son tour (relecture : 4 s d'attente, sans erreur). Vérifier juste avant qu'aucune requête n'est active (`pg_stat_activity`).
2. Les trois recherches de la note du ménage sur le commit publié (partie F) : rien.
3. `supabase db push --linked --dry-run` : exactement ces trois fichiers. Puis `supabase db push --linked --yes`.
4. `notify pgrst, 'reload schema';`
5. Contrôles : 114 migrations ; `to_regprocedure('public.decide_liasse(text, uuid[], date)')`, `to_regprocedure('public.tri_gestes_du_jour(date, uuid)')`, `to_regclass('public.tri_par_entreprise')`, `to_regclass('public.triage_classee')` tous nuls ; 178 fonctions, 7 vues ; `project_triage` 2 lignes ; `has_table_privilege('authenticated','public.project_triage','insert')` faux ; prix `589|7e79b386249047b9121354c5bafb0582` ; `notes_des_paires` égale à `notes_par_entreprise_calcul` (0 et 0).
6. Mesurer en lecture seule, rôle `authenticated`, les cinq lectures seules puis trois ensemble, et noter les temps ici.

**Fait le 19.11.2026 à 03:51 UTC** : `supabase db push` en 2 s, sans erreur, aucune requête active juste avant. Contrôles du point 5 tous justes (114 migrations, quatre nuls, 178 fonctions, 7 vues, 72 déclencheurs, `project_triage` 2 lignes et insertion refusée, prix `589|7e79b386249047b9121354c5bafb0582`, notes 0 et 0 sur 13 400). Temps mesurés en production, rôle `authenticated`, environ 55 ms d'aller-retour compris :

| Lecture, seule | Avant | Après |
|---|---|---|
| `chantiers_chiffres()` | 0,8 s | 0,32 à 0,47 s |
| `chantiers_page(p_limite => 30)` | 0,75 à 1,1 s | 0,41 à 0,47 s |
| `tour_du_jour()` | 0,9 s | 0,49 s |
| `lettres_et_offres()` | 0,45 s | 0,18 à 0,24 s |
| `day_counts(current_date, null)` | 0,27 s | 0,18 s |

**Ensemble, le serveur s'effondre toujours** : trois lectures ensemble 2,9 à 3,4 s chacune ; cinq ensemble 2,5 à 19 s. La file côté serveur (une lecture lourde à la fois) reste indispensable, et le but est une seule lecture par écran.

**Code publié ensuite, le 19.11.2026** : `f33cd662` à 04:20 UTC (Aujourd'hui et Chantiers par morceaux, gestes devant les lectures, relecture après « Garder » lettre par lettre, filet d'un écran coupé), puis `bb3ef0ee` à 05:36 UTC (les tâches de fond repartent, voir ci-dessous).

**Panne des tâches de fond, du 18.11.2026 19:16 UTC au 19.11.2026 05:36 UTC.** Depuis la publication de la v4, les cinq fonctions de Netlify (`daily`, `daily-followups`, `daily-architects`, `daily-digest`, `jobs-background`) ne démarraient plus : `Cannot find module '/var/task/node_modules/next/headers' imported from /var/task/netlify/functions/daily.mjs`. Cause : `src/followups/send.ts` importe `src/quotes/signals.ts`, qui depuis la v4 importe en tête de fichier `next/headers` (par `src/lib/supabase/server.ts`, `src/quotes/adresse-des-devis.ts`, `src/lib/site-url.ts`) et `next/cache` (par `src/quotes/accept.ts`) ; hors de Next, Node ne trouve pas ces modules. Effets : la collecte du 19.11 à 05:00 UTC n'est pas partie, et une collecte lancée à la main le 18.11 à 21:50 UTC est restée « en file ». Invisible en local, où les tâches tournent dans le serveur de Next. Correction : ces quatre fichiers chargent Next au moment de s'en servir (`await import("next/…")`), et `src/jobs/fonctions-sans-next.test.ts` interdit tout import de Next en tête d'un fichier chargé par `netlify/functions`. **Avant toute mise en ligne : empaqueter chaque fonction de `netlify/functions` hors de Next et la charger avec Node (elle doit se charger sans erreur), et après la mise en ligne lire `netlify logs --source functions --function daily` au passage de la première tâche planifiée.**

**Pour défaire** (chaque script par `psql -v ON_ERROR_STOP=1 -f`, il refuse un mauvais ordre) : `docs/defaire/20261118210000_lectures_plus_legeres.sql`, puis `docs/defaire/20261118200000_draft_readiness_leger.sql`, puis seulement `docs/defaire/20261117560000_menage_ancien_tri.sql`. Le code publié n'a pas à changer : il marche avec et sans ces trois migrations.

**Ensuite, code seul** : l'écran par morceaux (branche `lectures-par-morceaux`, après relecture), puis une seule lecture pour l'accueil et le retour des nombres par entreprise.

### Mise à jour v4.0 « Erigo » (en ligne depuis le 18.11.2026 ; le ménage F passe avec la v4.0.1 ci-dessus)

**Rien de cette section n'est lancé sans le « mets en ligne » du patron.** Écrite le 17.11.2026, mise à jour le 18.11.2026 d'après `refonte-v4` (le code à **`88fb81b2`** ; depuis, seul ce document a changé ; 2 094 tests réussis, 0 échec, 4 ignorés ; construction réussie ; suite SQL : 91 fichiers sur 91 sur la base locale à 112 migrations), le lot de vitesse (B3, lignes 69 à 71), la seconde répétition sur une copie de la vraie base (B2 point 6), la répétition générale sur une copie de la vraie base (B2 point 6), les vérifications faites sur des copies jetables de la base locale (`Yzox-Command-maquettes/deploiement-notes/verifications-avant-mise-en-ligne.md`), les notes de mise en ligne de chaque migration, `recapitulatif-base-v4.md`, les notes des lots (`lot-5-finitions-code.md`, `lot-8-offres-code.md`, `lot-10-adresse-des-devis-code.md`, dans `Yzox-Command-maquettes/deploiement-notes/`) et `docs/defaire/`. **Toute la refonte est dans `refonte-v4`** : le devis (avec le devis à partir des plans, la relance sur sa page, le rappel unique un mois après « Ne pas relancer »), les lettres et offres (le résultat d'un appel d'offres, « C'est signé » sans devis, le début des travaux sans devis, la lettre sans l'ancien éditeur), « Faire le tour », les refus lisibles, les relances (une seule date commande la relance, « Ne pas relancer » efface toujours la date), le compteur « à relancer » lu pareil par l'écran et le mot du matin, l'accueil qui dit la collecte en panne, « Garder » puis « Annuler » sans payer l'IA, le retour après la connexion, le lieu d'un chantier, les corrections du contrôle d'ensemble (`Yzox-Command-maquettes/controle-ensemble/rapport.md`) et **tout le ménage**, code et base (F).

**72 migrations pour la v4, 112 en tout**, de `20261115100000_rail_des_chantiers.sql` à `20261117560000_menage_ancien_tri.sql`, chacune avec son script dans `docs/defaire/`, toutes dans la version commune et appliquées à la base locale. Les 40 premières (jusqu'à `20261107100000`) sont en production. **71 partent avant le code (n° 41 à 111, dont le lot de vitesse), la 72e (`20261117560000`, le ménage de l'ancien Tri) seulement après** que le nouveau code est en ligne et vérifié (B3, B4 point 5). Depuis la passe du vérificateur (`2d76476`), aucune des 64 premières migrations n'a changé (`git diff 2d76476 1196d075 -- supabase/migrations` : seules les cinq nouvelles) ; dans `docs/defaire/`, seule la garde contre une deuxième passe a été ajoutée aux 16 scripts du 15.11 et rendue bloquante dans ceux de `20261117430000` et `450000` (D). La version en ligne est la v3.5.1 (17.11.2026, `main` = `3d63606`, étiquette `v3.5.1`), sur `https://yzoxcommand.netlify.app`. `refonte-v4` contient `main` : la fusion se fait en avance rapide. Nouvelle application de bout en bout pour l'équipe (Erigo ; trois onglets Aujourd'hui, Chantiers, Chercher ; « Faire le tour » ; une décision par entreprise ; tous les avis, avec une note sur 5 par entreprise ; la lettre et l'offre ; le bordereau ; le nouveau devis ; l'adresse des devis par entreprise). L'espace client, les PDF, les e-mails et les exports ne changent pas, sauf ce que le patron a décidé pour le devis (fautes d'écriture, ligne du rabais) et ce que dit A4.

**Les 71 premières migrations d'abord, puis le code aussitôt, le site en pause ; la migration de ménage ensuite.** Les notes du devis le disent ainsi : « le site est en pause pendant toute la bascule ; le code part aussitôt après les migrations ; aucun envoi de devis ni suppression d'entreprise entre les deux. » Avec la base à jour et le code de la v3.5.1, aucune lettre ne peut partir, des compteurs mentent, un devis envoyé peut laisser chez le client un lien mort, et supprimer une entreprise efface ses fichiers alors qu'elle reste. Avec le code de la v4.0 et la base d'avant, le code appelle des fonctions et des colonnes qui n'existent pas. **Jamais l'un sans l'autre.**

#### A. Avant

**A1. Ce que le patron a déjà décidé** (ce ne sont plus des questions) :
- l'adresse des liens de devis : chaque entreprise aura son propre domaine pour ses liens de devis (lot 10), avec repli sur l'adresse de l'application tant qu'un domaine manque ; « Erigo » ne doit jamais apparaître chez un client ;
- la boîte d'envoi des e-mails d'une entreprise est réservée aux administrateurs (en ligne depuis la v3.5.1) ; la carte de l'entreprise reste modifiable par tous les membres ;
- la réponse par e-mail à la question d'un client sur son devis est allumée (`REPONSES_AUX_CLIENTS=1`, B6) ;
- **la vitesse : « Tout avant la mise en ligne »** (18.11.2026) : fait, le lot de vitesse (`20261117555000`, `556000`, `557000`, B3) ; un quatrième temps, l'état des lettres gardé en table, est repoussé après la mise en ligne par l'orchestrateur (les lectures sont au seuil, A7 point 7) ;
- **le moment : « Dès que c'est prêt, en journée »** (18.11.2026) : il est le seul compte ; hors de la chaîne du matin (B0) ; il ne touche pas à l'application pendant la bascule (la pause sans code, B1) ; **on le prévient avant et après** ;
- **le reste, « comme proposé »** (18.11.2026) : après la mise en ligne, retirer `truncate` (`proposition-truncate.md`), relancer l'analyse des avis (à blanc d'abord, C2 point 12), les en-têtes de sécurité (branche `claude/blissful-wozniak-a4d9ee`), la facture d'acompte, l'adresse des travaux à part, garder le PDF exact d'un devis remis en main propre ; le jour J, vérifier `ANALYSIS_MODEL` sur Netlify (`claude-haiku-5-5`, le moins cher ; `DOSSIER_MODEL` et `QUOTE_MODEL` à leur défaut) ; garder l'adresse actuelle du site (`https://yzoxcommand.netlify.app`, pas `erigo.ch` à la v4.0) ; faire vérifier la marque « Erigo » ; pas d'essai de la réponse aux clients sur un aperçu (sa première vraie réponse sert de contrôle). **Lui redemander son accord avant tout ce qui écrit en production ou coûte des appels à l'IA** (la relance de l'analyse, le retrait de `truncate`…) ;
- **la lettre commune d'Ormont-Dessus** (le seul message commun « prêt » en production, chantier à Ormont-Dessus, VD, créé le 06.11.2026) : **« Je la traiterai après »** (18.11.2026). Elle reste dans Chantiers › Gardé, sur son ancien écran gardé exprès (`/projets/{id}/contact`, F) ; la mesure attendue le jour J est donc **1 message commun « prêt »** ;
- les raccourcis de l'icône (appui long) mènent aux nouveaux écrans : « Faire le tour », « Nouveau devis », « Vos lettres et offres » (fait ; icône et logo inchangés) ;
- le rabais en pour cent vaut aussi pour les options (une ligne le dit chez le client) ; un devis déjà parti ne se supprime plus, il s'abandonne (pareil pour une entreprise qui a des devis envoyés) ; un nom tapé en créant un devis entre d'office au carnet ; « C'est signé » avec un montant sur la page du chantier, sans devis ; la fenêtre du tour : ce qui ferme d'ici après-demain ; un chantier dont une lettre a pu partir (peut-être partie, imprimée ou exportée en Word) n'est jamais écarté en bloc ;
- les liens de l'e-mail et de l'alerte du matin mènent aux nouveaux écrans (ménage, fait) ; leurs mots sont acceptés (ci-dessous) ;
- les anciennes adresses (e-mails déjà reçus, alertes, calendrier abonné) mènent toujours quelque part : chaque ancien écran est devenu une page qui renvoie au nouvel écran (F) ; seule la lettre commune garde son ancien écran, pour celle d'Ormont-Dessus, qu'il traitera après la bascule ;
- **ce que ses clients et les architectes verront de différent** (A8) : « Oui, tous » (18.11.2026), pour les 36 lignes ; les lignes 37 à 41, venues depuis, lui ont été dites dans la conversation (A8) ;
- **les mots du matin** : « Oui, tout » (18.11.2026) : « N lettres et offres à relancer » dans l'e-mail, « Relancez N lettres et offres » dans l'alerte, et les deux lignes nouvelles de l'e-mail (la collecte en panne : « Collecte du matin en panne », « Aucune collecte depuis le … : la collecte automatique n'a pas tourné ce matin. Voyez l'écran Réglages. » ; « 1 devis attend une réponse depuis un mois : gagné, perdu, ou le laisser ? »). **Ces deux lignes et le message d'une annulation tardive sont dans la version commune** (`src/digest/build.ts`) : elles partent avec la v4.0 ;
- **« Le client a accepté ce devis »** (un accord donné par téléphone ou par e-mail) : « Oui, juste après » la mise en ligne, verrouillé comme un devis signé. C'est une suite, pas un point de la bascule ;
- **la répétition générale sur une copie de sa vraie base** : « Oui » ; faite le 18.11.2026 (B2 point 6) ;
- abandonnés, personne ne s'en sert : attribuer une lettre, « Mes brouillons », « Chercher les relances maintenant », le statut changé à la main, « Sans prochaine action », « Gagné ce mois ».

**A2. Ce qu'il reste à demander au patron** :
1. **Son « mets en ligne »**, et rien d'autre : toutes les autres questions ont leur réponse (A1).
2. Ensuite, au cas par cas : **son accord avant tout ce qui écrit en production ou coûte des appels à l'IA** (relancer l'analyse, retirer `truncate`, allumer ce qui envoie…).

**A3. Ce que le patron prépare** :
1. **La lettre commune d'Ormont-Dessus : après la bascule** (sa décision, A1), depuis Chantiers › Gardé, sur son ancien écran. Rien à faire avant.
2. La boîte `info@erigo.ch` chez Infomaniak, s'il veut ce contact pour `COLLECTE_CONTACT` et `VAPID_SUBJECT` (B6).
3. Les cinq logos et leurs couleurs, prêts à déposer (`Yzox-Command-maquettes/logos-entreprises/retenus/<entreprise>/` ; Carrelage `#023550`, Plâtrerie `#4A00CD`, Sanitaire `#02103F`, Charpente `#023119`, Uniform `#101010`).
4. Les coordonnées de chaque entreprise (signataire, fonction, téléphone, e-mail, adresse, numéro postal et localité, raison sociale exacte) : sans elles, **aucune lettre ne part** (`carte_manques`, migration `20261116220000`).
5. Les réglages d'envoi des e-mails (Infomaniak) de chaque entreprise : aucune n'en a en production (mesure du 17.11.2026).
6. Il peut renommer les deux fiches **dès maintenant**, sans risque, avec la v3.5.1 : « APS Concept Carrelage » → « FS Carrelage », « FS Chauffage et Sanitaire » → « FS Sanitaire et Chauffage » (Entreprises › fiche › « Nom » › Enregistrer). Les migrations posent le bon nom court dans les deux cas. Ne pas remplir la raison sociale avant d'avoir le libellé exact.
7. S'il veut des domaines de devis tout de suite, les acheter (par ex. `fs-carrelage.ch`, `ms-charpente.ch` ; libres au registre le 15.11.2026) : ils se branchent après la mise en ligne (B9).

**A4. Ce qu'il faut lui dire avant** (tout ce que les relecteurs ont demandé de lui dire) :
- **Décisions prises par l'orchestrateur, à lui redire au « mets en ligne », pour qu'il puisse revenir dessus** :
  - **une seule date commande la relance** : pour un devis, dix jours après l'envoi, ou deux jours avant la fin de validité si elle tombe plus tôt ; un devis consulté en ligne avance à quatre jours la date posée à l'envoi ; « Ne pas relancer » efface toujours la date ;
  - **« Carnet de commandes plein »** est l'une des raisons proposées pour écarter un chantier (avec « Trop petit », « Trop loin », « Pas notre métier », « Déjà attribué », « Délai trop court » pour une offre, « Une autre raison ») ;
  - **les lettres restent silencieuses après « Ne pas relancer »** : le rappel d'un mois ne vaut que pour les devis ;
  - **un renvoi lève « laissé »** : un devis renvoyé après « Le laisser » repart comme un devis qui vient d'être envoyé.
- L'équipe ne se sert pas du site pendant la bascule. Les pages des devis des clients restent ouvertes (B1).
- **Les anciens écrans n'existent plus** : « À valider », le Suivi, l'ancien Tri, l'ancienne liste et l'ancienne fiche des projets, l'ancien éditeur de la lettre, « Chantier signé », l'ancien devis et la feuille des entreprises renvoient au nouvel écran (un ancien lien d'e-mail, d'alerte ou du calendrier mène toujours quelque part). Après la connexion, on revient à la page demandée ; une session expirée le dit (« Votre session a expiré : reconnectez-vous. », G). La relance d'un devis se prépare sur la page du devis ; la lettre se corrige sur sa page, sans l'ancien éditeur.
- **Le mot et l'alerte du matin** comptent les lettres et offres à relancer comme la carte « Vos lettres et offres » (« N lettres et offres à relancer », « Relancez N lettres et offres ») : leurs mots sont acceptés (A1). Ce nombre compte toute la famille « à relancer » : l'e-mail du matin peut partir des matins où il serait resté vide.
- **Le coût des écritures, depuis les notes gardées en table** : enregistrer la fiche d'une entreprise en changeant ses métiers, ou la réactiver, prend environ 1,2 s (A7 point 7) ; un téléphone, une adresse : rien de plus.
- **Les relances** : une seule date commande la relance (un devis : dix jours après l'envoi, ou deux jours avant la fin de validité si elle tombe plus tôt ; quatre jours s'il a été consulté en ligne). **Après « Ne pas relancer », un devis se tait** : la date est effacée, plus de « Donnez une suite » ni de « Pas de date de relance » ; **un seul rappel, un mois plus tard** (« … attend depuis un mois : gagné, perdu, ou le laisser ? ») ; « Le laisser » le fait taire pour de bon, un renvoi le réveille. Une lettre, elle, reste silencieuse après « Ne pas relancer » (pas de rappel). Une lettre ne compte plus deux fois (pastille, alerte) : seulement dans « à relancer ». « Garder » puis « Annuler » ne paie pas l'IA : la rédaction attend en file le temps d'« Annuler ». L'accueil dit quand la collecte du matin n'a pas tourné.
- **L'application** : Erigo, trois onglets, cinq étapes par chantier, tous les avis notés sur 5 par entreprise (1 777 « Nouveau » par entreprise, 1 778 pour Carrelage et Menuiserie, sur la copie du 18.11.2026 au soir, A7) ; plus de brouillons préparés seuls à 5 h 45 : une lettre se prépare quand il garde un chantier ; « Garder » vaut pour l'entreprise choisie ; les devis vivent dans Chantiers › Devis.
- **« Faire le tour »** : le bouton de l'accueil montre d'abord les bons chantiers qui ferment d'ici après-demain, puis les mal notés en une seule carte (« Oui, les écarter ») ; « Passer » n'écrit rien ; « Annuler » défait l'écart groupé.
- **Les raccourcis de l'icône** (appui long) ont changé : « Faire le tour », « Nouveau devis », « Vos lettres et offres ». Un appareil où l'application est déjà installée ne les verra qu'à la prochaine relecture du manifest par le téléphone, parfois seulement après réinstallation. Sur iPhone, retirer puis remettre l'application sur l'écran d'accueil pour voir Erigo ; un calendrier déjà abonné garde son ancien nom ; l'e-mail du matin change d'objet. L'adresse ne change pas à la v4.0 : ni reconnexion ni alertes à réactiver.
- **Les lettres déjà préparées** (484 le 18.11.2026, aucune partie) : « Vos lettres et offres » est vide le premier matin ; elles attendent sur la page de leur chantier et sont réécrites au « Garder » (A7).
- **Un résultat noté** (« C'est signé », « Gagnée », « Perdue ») **ou un chantier écarté retire les relances proposées** : la base les supprime. Défaire ne les fait pas revenir ; la tâche du matin les réécrit si elles sont encore dues, et **un texte corrigé à la main est perdu**. Une relance déjà réservée au moment du résultat (« Envoi en cours ») part quand même. « Renvoyer » une relance après un résultat est refusé. Une lettre ne se dit pas « signée » quand l'entreprise a un devis encore vivant sur le chantier (« notez « Signé » sur le devis »).
- **Les devis** (0 devis en production le 17.11.2026 : ce qui suit vaut pour la suite) : un devis signé est verrouillé (« En faire une copie ») ; un devis parti ne se supprime plus, il s'abandonne ; une entreprise qui a un devis envoyé, signé ou noté gagné ne se supprime plus ; un devis envoyé puis modifié passe « à renvoyer » ; un prix manquant bloque l'envoi ; une question du client qui attend sa réponse ne fait plus passer le devis « à relancer » (il est montré à part, « Une question de… ») ; après une remise en main propre, la relance suit la fin de validité imprimée sur le papier remis, deux jours avant ; les devis remis en main propre entrent dans les relances du matin (à valider), vers l'e-mail du client ; un lien dont le dernier envoi est une remise en main propre ne signe plus en ligne ; « corrigé » se dit d'après le contenu (un poste retiré puis remis ne fait pas dire « notre devis corrigé » ; un enregistrement sans changement ne crée pas de version) ; les montants des listes ont toujours deux décimales (« CHF 1'970.00 »).
- **Partir des plans** : une lecture par l'IA ne part qu'une fois par dépôt de plans ; avec plusieurs entreprises, chacune a sa lecture et son coût, et les lectures des autres partent et se paient même si l'une échoue ; « Arrêter la lecture » n'annule pas l'appel déjà parti (il est payé, rien ne s'écrit). Un devis dont la préparation des plans échoue n'est plus supprimé : il passe en échec, avec « Joindre les plans à nouveau » ou « Taper mes postes ».
- **Les statistiques** : un gain compte une fois par chantier et par entreprise ; une offre déposée compte comme envoyée ; le devis gagné l'emporte sur la lettre gagnée du même chantier ; un devis signé sur papier sans avoir été envoyé compte désormais dans la tuile « Envoyés », à la date de sa signature ; **tous les montants finaux existants deviennent « avant »** (origine inconnue, rien n'est deviné).
- **La page du client d'un devis déjà envoyé** dont le titre ne redit que le nom du client n'a plus de ligne « Chantier », alors que le PDF reçu la garde (relu tel quel du journal) : voulu, le PDF reçu fait foi ; seuls les devis partis avant la mise en ligne sont touchés (aucun le 17.11.2026).

**A5. Mesures en production, en lecture seule** (Supabase, **SQL Editor** ; seulement des `select` et des `show`). Les passer avant la pause et garder les résultats : ils servent à comparer après. Aucune ne rend de donnée personnelle (des nombres et des noms d'entreprise).

1. Les migrations en attente, depuis le Mac, dans la copie qui porte le commit à mettre en ligne :

   ```bash
   pnpm supabase migration list --linked
   ```

   On attend : tout appliqué jusqu'à `20261107100000`, colonne « Remote » vide pour les 72 de la v4.0 (de `20261115100000` à `20261117560000`), rien d'autre. Sinon : s'arrêter et comprendre d'où vient l'écart.

2. Les comptes et les boîtes d'envoi (ils décident de la voie de la pause, B1) :

   ```sql
   select role, count(*) from public.profiles group by 1;
   select count(*) from public.company_mail_settings;
   ```

   On attend (17.11.2026) : un seul compte, administrateur ; 0 boîte. Un autre compte : la voie sans code ne suffit plus (B1).

3. Les entreprises, telles que les migrations les trouveront : `select name, is_active from public.companies order by name;` (avant la bascule, la colonne `short_name` n'existe pas encore : elle vient avec `20261115100000` ; le contrôle des noms courts se fait après, en C1 point 2). On attend les cinq. `20261115100000` pose le nom court par le nom exact (« FS Chauffage et Sanitaire », « FS Plâtrerie et Peinture », « MS Charpente et Couverture », « Uniform », « APS Concept Carrelage ») ; `20261115140000` et `20261115160000` couvrent les deux nouveaux noms. Un autre nom : le nom court reste vide et l'application le déduit (à vérifier en C1).

4. Les lettres et offres ouvertes sans décision de leur entreprise (note `20261116190000`) :

   ```sql
   select count(*) as lettres_ouvertes,
     count(*) filter (where not exists (
       select 1 from public.project_triage t
       where t.project_id = d.project_id and t.decision = 'garder'
         and (cardinality(t.company_ids) = 0 or d.company_id = any (t.company_ids)))) as dans_aucune_famille
   from public.offer_drafts d
   where d.status in ('brouillon', 'pret');
   ```

   On attend deux nombres égaux, proches de la mesure du 17.11.2026 (484 lettres en brouillon ; 3 écartées, hors de ce compte). Le détail : `Yzox-Command-maquettes/relecture-ia/requetes/prod_gardes_sans_decision.sql`. Un autre nombre : le dire au patron (A4).

   Les autres mesures du 17.11.2026 (lecture seule, orchestrateur et relecteur), à refaire :

   ```sql
   select status, count(*) from public.project_contacts group by 1;   -- 1 « pret » attendu (Ormont-Dessus, qu'il traitera après la bascule, A1)
   select count(*) from public.follow_ups;                             -- 0 relance
   select count(*) from public.offer_drafts where outcome is not null; -- 0 résultat noté
   select count(*) from public.quotes;                                 -- 0 devis
   select count(*) from public.offer_drafts where assigned_to is not null;  -- 0 lettre attribuée
   ```

   Un message commun « pret » (Ormont-Dessus) est attendu : il le traitera après la bascule (A1). **Plus d'un** : le dire au patron avant d'ouvrir la pause.

5. Les lettres que l'ancien Tri a mises de côté : ce sont elles que « Remettre à trier » rendra à l'entreprise. Une mesure, pas un seuil (le 18.11.2026 : 3 lettres écartées, sur un chantier qui a une décision) :

   ```sql
   select count(*) as lettres_mises_de_cote,
     count(*) filter (where exists (select 1 from public.project_triage t where t.project_id = d.project_id)) as sur_un_chantier_decide
   from public.offer_drafts d where d.status = 'ignore';
   ```

6. Les anciennes décisions « pour tout le chantier » sur des avis ouverts :

   ```sql
   with ouverts as (
     select p.id from public.projects p
     where (p.kind = 'appel_offres' and p.offer_deadline > now())
        or (p.kind = 'enquete' and p.inquiry_end >= (now() at time zone 'Europe/Zurich')::date)
        or (p.kind = 'enquete' and p.inquiry_end is null
            and p.published_on >= (now() at time zone 'Europe/Zurich')::date - 45)
   )
   select t.decision, count(*) as decisions,
     count(*) filter (where o.id is not null) as sur_avis_ouverts,
     count(*) filter (where o.id is not null and cardinality(t.company_ids) = 0) as ouverts_sans_entreprise_cochee
   from public.project_triage t
   left join ouverts o on o.id = t.project_id
   group by 1 order by 1;
   ```

   On attend peu de lignes (2 décisions à reprendre au 15.11.2026). Après la mise en ligne, un ancien « écarter » ou « plus tard » vaut pour toutes les entreprises actives ; un ancien « garder » sans entreprise cochée, pour les entreprises pertinentes. Un grand nombre : le dire au patron (des chantiers lui resteront cachés pour toutes les entreprises).

7. Les verrous : `show max_locks_per_transaction; show max_connections; show max_prepared_transactions;`. On attend 64 ou plus pour le premier (64 et 100 en local). Un geste en bloc prend au plus 256 verrous de paquet (`tri_paquet`) plus quelques verrous de tables. Moins de 64 : ne pas mettre en ligne, demander au support de Supabase de relever la valeur. **Lu sur la copie de la production le 18.11.2026 : 64, juste au seuil.** Cela suffit : la place est `max_locks_per_transaction × (max_connections + max_prepared_transactions)`, partagée par toutes les sessions, et un seul compte travaille ; un geste en bloc (256 verrous de paquet au plus) tient largement. Il n'y a pas de marge pour une équipe nombreuse qui ferait plusieurs gestes en bloc au même instant : à relever avec le support de Supabase si l'équipe grandit (« out of shared memory » dans le journal serait le signe).

8. Les devis, avant les migrations du devis (notes `20261117200000` à `20261117260000`) :

   ```sql
   -- 200000 : signés, signés puis modifiés pas renvoyés, envoyés, sans description
   select count(*) filter (where accepted_at is not null) as signes,
          count(*) filter (where accepted_at is not null and version > coalesce(accepted_version, -1)
                           and sent_version is distinct from version) as signes_modifies_pas_renvoyes,
          count(*) filter (where sent_at is not null) as envoyes,
          count(*) filter (where char_length(description) = 0) as sans_description
   from public.quotes;
   -- 200000 : PDF gardés qui portent le jeton d'une signature (ils ne se remplaceront plus)
   select count(*) from public.quote_sent_pdfs p
   where exists (select 1 from public.quote_acceptances a where a.quote_id = p.quote_id and a.accept_token_hash = p.accept_token_hash);
   -- 210000 : envoyés puis modifiés, pas renvoyés (ils passent de « à relancer » à « à renvoyer »)
   select count(*) from public.quotes where sent_version is not null and version > sent_version and accepted_at is null and outcome is distinct from 'perdu';
   -- 230000 : signés sans version (le verrou les traite sans brèche) ; prêts sans aucun poste (ils ne pourront plus partir)
   select count(*) from public.quotes where accepted_at is not null and accepted_version is null;
   select count(*) from public.quotes where sent_at is null and status = 'done' and jsonb_array_length(positions) = 0;
   -- 240000 : place des PDF gardés aujourd'hui (le journal en gardera un par envoi)
   select count(*), pg_size_pretty(avg(octet_length(pdf))::bigint) from public.quote_sent_pdfs;
   -- 250000 : devis envoyés (ils ne se supprimeront plus) ; entreprises qui ne se supprimeront plus
   select count(*) as devis_envoyes from public.quotes where sent_at is not null;
   select count(distinct company_id) as entreprises_qui_ne_se_supprimeront_plus from public.quotes
   where sent_at is not null or accepted_at is not null or outcome = 'gagne';
   -- 260000 : signés qui ont encore une date de relance ; leurs relances à valider ; montants finaux d'avant (marqués « avant »)
   select count(*) from public.quotes where accepted_at is not null and accepted_version is not distinct from sent_version and next_action_on is not null;
   select count(*) from public.follow_ups f join public.quotes q on q.id = f.quote_id
   where f.status = 'a_valider' and q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version;
   select count(*) from public.quotes where outcome_amount is not null;
   -- liens de devis encore valables (ils doivent marcher après)
   select count(*) from public.quotes where accept_token_hash is not null and accepted_at is null and accept_until >= current_date;
   ```

   On attend **0 partout** (0 devis en production le 17.11.2026) ; s'il y a des devis ce jour-là, aucun seuil, sauf `sans_description` : 0 (la v3.5.1 ne crée pas de devis sans description). Les dire au patron avec A4 (ce qui sera verrouillé, ce qui ne se supprimera plus). **La place du journal des envois** (note `20261117240000`, N5) : un PDF par envoi, jusqu'à 20 Mo chacun, jamais effacé ; un devis de quelques pages avec le logo pèse de 100 à 400 ko ; 60 devis par mois, 1,5 envoi chacun, 300 ko : environ 27 Mo par mois, 330 Mo par an ; 200 devis par mois : environ 1 Go par an. Comparer avec la place de la base et la limite du forfait (Supabase, **Database → Database size** ou la page du forfait ; à vérifier où le tableau de bord l'affiche). Si la place manquait plus tard : déplacer les PDF du journal dans le stockage de fichiers, ou retirer après un délai choisi par le patron le PDF des envois non signés et remplacés (le PDF signé n'est jamais touché).

9. Les lettres et le chiffrage, dans l'ordre des migrations (ce qu'on attend suit chaque requête) :

   ```sql
   -- 20261116100000 : nombre d'offres (rien ne doit bouger) ; colonnes pas encore là → aucune ligne
   select count(*) from public.offer_drafts where kind = 'offre';
   select column_name from information_schema.columns where table_name = 'offer_drafts'
     and column_name in ('depose_le', 'depose_par', 'depose_manques', 'depose_by', 'ouverte_messagerie_le');
   -- 20261116110000 : une ligne, public faux ; règles réservées à l'équipe (is_team_member()) ; 0 attestation ; table pas encore là → nul
   select id, public, file_size_limit from storage.buckets where id = 'documents';
   select polname, pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid) from pg_policy
   where polrelid = 'storage.objects'::regclass and polname like '%documents administratifs%';
   select doc_type, count(*) from public.company_documents group by 1;
   select to_regclass('public.company_references');
   -- 20261116120000 : lettres et offres par état (484 en brouillon, 3 écartées, aucune partie le 17.11) ; anciens messages communs
   select kind, status, count(*) from public.offer_drafts group by 1, 2;
   select status, count(*) from public.project_contacts group by 1;
   -- 20261116140000 : 0 lettre partie ; aucun pas_joint ; 0 relance sur une lettre pas partie (sinon : les regarder avant)
   select count(*) from public.offer_drafts where status = 'envoye' and send_error is distinct from 'Envoi en cours';
   select outcome, count(*) from public.offer_drafts group by 1;
   select count(*) from public.follow_ups f join public.offer_drafts d on d.id = f.draft_id where d.status <> 'envoye';
   -- 20261116170000 : chiffrages (0 repris attendu) ; 0 fichier de série ; chiffrages d'une offre
   select count(*), count(*) filter (where positions -> 0 -> 'lecture' ->> 'version' = '1') from public.estimates;
   select count(*) from storage.objects where bucket_id = 'dossiers' and name like 'dossier-series/%';
   select count(*) from public.estimates e join public.offer_drafts d
     on d.project_id = e.project_id and d.company_id = e.company_id and d.kind = 'offre';
   -- 20261116200000 : on attend estimates_updated_at … execute function set_updated_at()
   select tgname, pg_get_triggerdef(oid) from pg_trigger where tgrelid = 'public.estimates'::regclass and not tgisinternal;
   -- 20261116220000 : entreprises dont les lettres seront retenues tant que la carte n'est pas remplie (5 attendu)
   select count(*) from public.companies c where c.is_active and (
     coalesce(btrim(c.signatory_name, ' '), '') = '' or coalesce(btrim(c.signatory_role, ' '), '') = ''
     or coalesce(btrim(c.phone, ' '), '') = '' or coalesce(btrim(c.email, ' '), '') = '');
   -- les crochets que la base comptera en plus (note 20261116160000, telle quelle)
   select x.champ, count(*) from public.offer_drafts d
   cross join lateral (values ('email_subject', d.content->>'email_subject'), ('email_body', d.content->>'email_body'),
     ('cover_letter', d.content->>'cover_letter')) x(champ, texte)
   cross join lateral regexp_matches(coalesce(x.texte, ''), '\[[^\[\]\n]{0,200}\]', 'g') m
   where d.status in ('brouillon', 'pret') and m[1] !~* '^\[\s*[àa]\s+compl[ée]ter'
     and m[1] !~* '^\[\s*(essai|sic|\d+([\s,;–-]+\d+)*)\s*\]$'
   group by 1;
   -- total des passages à compléter, pour comparer après : APRÈS = AVANT + les crochets comptés en plus (la requête juste au-dessus)
   -- (répétition du 18.11.2026 : 1 139 avant, 1 298 après les 68 migrations, soit les 159 crochets comptés en plus)
   select coalesce(champ_fiche, '-'), count(*) from public.draft_holes() group by 1;
   ```

   Les contrôles des notes `20261116130000` et `20261116150000` par `zone` n'ont de sens qu'après (la colonne n'existe pas avant) : seul le total par champ se compare. Le total d'après n'est pas le même : il vaut le total d'avant **plus** la somme des comptes de la requête des crochets (tout crochet devient un passage à compléter, `20261116160000`). `dossier_series` n'existe pas encore en production : les contrôles des notes `20261116190000` et `20261116250000` qui la lisent sont sans objet (0 choix à reprendre).

10. Les contrôles des dernières migrations (`recapitulatif-base-v4.md`, notes `20261117400000`, `430000`, `460000`, `510000`) :

    ```sql
    -- 20261117400000 : la même version majeure de Postgres que la base locale (17.11 en local ; la fiche du projet
    -- en ligne, relue le 18.11.2026, dit 17.11.0.003). La version de PostgREST ne se lit pas ici : G point 19. Une autre version : la garde de la migration peut l'arrêter (sans danger) ;
    -- il faudrait la régénérer sur une copie de la même version.
    show server_version;
    -- 20261117430000 : aucun dossier de plans partagé par deux devis → 0 ligne (sinon la migration s'arrête : ne rien appliquer)
    select plans_folder, count(*), array_agg(id) from public.quotes
    where plans_folder is not null group by plans_folder having count(*) > 1;
    -- 20261117460000, forme d'avant (tri_decision_de n'existe pas encore) : relances à valider d'un envoi gagné ou perdu → 0 ligne
    select f.id, f.draft_id, d.outcome from public.follow_ups f join public.offer_drafts d on d.id = f.draft_id
    where f.status = 'a_valider' and d.outcome in ('gagne', 'perdu');
    -- 20261117510000 : devis en lecture ou en échec sans description → 0 ligne
    select status, count(*) from public.quotes
    where status in ('processing', 'error') and description !~ '[^[:space:]]' group by 1;
    ```

    S'il sort une ligne d'un contrôle « 0 ligne » : s'arrêter et la montrer à l'agent de la base (aucune de ces migrations ne la corrige d'office). **La requête d'empreintes de la note `20261117400000` (31 « identique ») ne se passe pas en production** : les 30 fonctions qu'elle compare n'existent qu'après les migrations de la v4, et `db push` passe tout d'un coup ; la garde en tête de la migration fait ce contrôle elle-même (B3 point 4). Elle ne se passe que sur une répétition (B2 point 6).

11. Rien en cours (à repasser juste avant la pause, B3 point 2) :

    ```sql
    select type, status, count(*), min(created_at) from public.jobs where status in ('queued', 'running') group by 1, 2;
    select status, count(*) from public.estimates group by 1;
    select count(*) from public.offer_drafts where send_error = 'Envoi en cours';
    ```

    On attend : aucune tâche en cours, aucun chiffrage `processing`, 0 envoi en cours. Sinon : attendre qu'ils finissent. Un chiffrage lancé par l'ancien code et fini après la mise en ligne n'a pas de lecture : la carte dira « à relancer » (vrai) ; un chiffrage resté `processing` au-delà du délai de la base (`chiffrage_delai()`, 15 minutes) passe « Le chiffrage s'est arrêté en route : relancez-le. ».

12. **Le dernier filet, en lecture seule, juste avant la bascule** (ce que les migrations ajoutent sur des tables déjà remplies, que le vérificateur n'a pu éprouver que sur des tables locales vides ou presque, B2 point 1). Chaque ligne cherche ce qu'une contrainte ou un index unique ajouté refuserait, ou ce qu'une reprise de données lirait mal ; **on attend 0 partout** (mesuré le 18.11.2026 : 0 partout) :

    ```sql
    select
     -- 20261116140000 offer_drafts_outcome_check : un résultat hors de la liste permise
     (select count(*) from public.offer_drafts where outcome is not null
        and outcome <> all (array['en_attente','reponse','visite','devis','gagne','perdu','pas_joint'])) as lettres_resultat_hors_liste,
     -- les états de lettre que lisent les reprises et les lectures de la v4
     (select count(*) from public.offer_drafts where status <> all (array['brouillon','pret','envoye','ignore'])) as lettres_statut_hors_liste,
     -- 20261117220000 follow_ups_reason_check : un motif de relance hors de la liste
     (select count(*) from public.follow_ups where reason <> all (array['sans_reponse','permis_delivre','a_la_demande'])) as relances_motif_hors_liste,
     -- 20261117200000 quotes_description_check : une description de devis de plus de 10 000 signes
     (select count(*) from public.quotes where char_length(description) > 10000) as devis_description_trop_longue,
     -- 20261117430000 quotes_plans_folder_key (index unique) : un dossier de plans partagé par deux devis
     (select count(*) from (select plans_folder from public.quotes where plans_folder is not null group by 1 having count(*) > 1) x) as dossiers_plans_doubles,
     -- 20261117520000 : un chiffrage dont les postes ne sont pas une liste (la lecture le tolère, mais on veut le savoir)
     (select count(*) from public.estimates where jsonb_typeof(positions) <> 'array') as chiffrages_positions_pas_liste,
     -- 20261115150000 la reprise de l'ancien Tri : une décision hors de la liste, une entreprise cochée qui n'existe plus, une liasse
     (select count(*) from public.project_triage where decision <> all (array['garder','ecarter','plus_tard'])) as decisions_hors_liste,
     (select count(*) from public.project_triage t where exists (select 1 from unnest(t.company_ids) c(id)
        where not exists (select 1 from public.companies co where co.id = c.id))) as decisions_entreprise_inconnue,
     (select count(*) from public.project_triage where liasse is not null) as decisions_en_liasse,
     -- 20261115100000 les colonnes calculées de projects : un avis dont les données brutes ne sont pas un objet
     (select count(*) from public.projects where raw is not null and jsonb_typeof(raw) <> 'object') as projets_raw_pas_objet,
     -- 20261117550000 follow_ups_ecart_complet : des relances déjà écartées, reprises avec une trace
     (select count(*) from public.follow_ups where status = 'ignore') as relances_ecartees;
    ```

    Les contraintes et index uniques des **tables nouvelles** (`project_company_triage`, `dossier_series`, `clients`, `relances_postales`, `quote_send_reservations`…) et des **colonnes nouvelles** (vides ou à leur valeur par défaut) ne peuvent rien refuser des données d'aujourd'hui. `quote_messages_id_quote_key` porte sur `(id, quote_id)`, et `id` est déjà unique. **Une ligne qui n'est pas à 0** : ne pas ouvrir la pause, la montrer à l'agent de la base.

13. **La bibliothèque de prix, avant et après** (règle absolue 2 : aucune migration ne l'écrit) : le même nombre et la même empreinte avant la pause, après les 71 migrations, après la 72e.

    ```sql
    select count(*) || '|' || md5(string_agg(t::text, ',' order by t.id)) from public.price_items t;
    ```

    On attend **`589|7e79b386249047b9121354c5bafb0582`** (copie de la production, 18.11.2026), tant que le patron n'a pas changé ses prix ; sinon, la valeur lue juste avant la pause, inchangée ensuite. (La base locale, 760 lignes, a une autre empreinte : elle ne vaut pas pour la production.)

**A6. Sauvegardes**
1. Dans Supabase, **Database → Backups** : noter la date de la dernière sauvegarde du jour (et le point de reprise, si le forfait le permet).
2. Une copie à soi, depuis le Mac, hors du dépôt (elle contient des données personnelles : la garder dans un dossier protégé, jamais dans le dépôt ni dans un rapport) :

   ```bash
   pnpm supabase db dump --linked -f <dossier hors dépôt>/v351-schema.sql
   pnpm supabase db dump --linked --data-only -f <dossier hors dépôt>/v351-donnees.sql
   ```

3. Après toute restauration : `analyze;` (sans statistiques, les lectures du rail s'effondrent : `chantiers_page` à 4 s sur 410 lettres).

**A7. Ce que le patron verra le premier matin** — **mesuré sur ses vraies données** : la copie de la production du 18.11.2026 au soir (seconde répétition, B2 point 6), avec les 72 migrations, lot de vitesse compris ; les nombres sont **identiques, au caractère près**, à ceux de la version d'avant la vitesse sur la même copie. **Ces nombres bougent avec chaque collecte** (environ 55 avis par jour) et avec les lettres que la v3.5.1 prépare encore d'office : ils disent l'ordre de grandeur du premier matin, pas son compte exact.

Ce que la copie a : 2 680 avis, tous lus par l'IA ; 2 décisions de l'ancien Tri (1 « garder », 1 « plus tard ») ; 0 visa ; 488 lettres et offres (préparées d'office par la v3.5.1, aucune partie, aucune touchée à la main, dont 3 mises de côté) ; 1 message commun « prêt » ; 0 devis ; 0 relance ; 5 entreprises actives ; 1 compte.

1. **Les étapes** :
   - **Nouveau : 1 777 chantiers** (toutes entreprises) ; par entreprise, 1 777 aussi, sauf **Carrelage et Menuiserie : 1 778**, qui n'ont pas gardé le chantier du message commun. Chaque avis ouvert est Nouveau pour chaque entreprise qui n'a rien décidé, quelle que soit sa note (« tout montrer ») ;
   - **Gardé : 1** (le chantier d'Ormont-Dessus, par son message commun pas encore parti), pour trois entreprises ; **Carrelage et Menuiserie n'ont aucun chantier Gardé** le premier matin ; **Contacté, Devis, Signé : 0** ;
   - **hors du rail** : les avis fermés depuis moins de 7 jours (358 sur la première copie), 1 « plus tard », 0 écarté ; les avis fermés avant ne sont plus sur le rail (ils restent dans Chercher et dans la liste de leur commune) ;
   - **les notes de Nouveau** (5 / 4 / 3 / 2 et moins), toutes entreprises : **648 / 570 / 103 / 456**. Par entreprise, sur la première copie (1 781 avis) : Carrelage 6 / 95 / 574 / 1 107 ; Chauffage 538 / 282 / 256 / 705 ; Plâtrerie 132 / 652 / 59 / 938 ; Charpente 123 / 191 / 116 / 1 351 ; Menuiserie (Uniform) 51 / 243 / 373 / 1 115.
2. **Les lettres et offres préparées d'office (488 sur la seconde copie, dont 3 mises de côté) n'apparaissent dans aucune famille de « Vos lettres et offres »** (exact) : la lecture n'y met que les lettres d'un chantier gardé pour leur entreprise (`lettres_et_offres`, `tri_decision_de(…).decision = 'garder'`), et aucune n'en a ; aucune migration ne leur écrit de décision. Elles restent sur la page de leur chantier, qui est dans Nouveau ; « Vos lettres et offres » est donc vide le premier matin (0 ligne, mesuré). **Quand il garde un de ces chantiers**, la lettre déjà préparée n'est ni gardée telle quelle, ni doublée : **elle est réécrite une fois par l'IA, dans la même ligne** (`src/offers/reecriture.ts`, `jamaisTouchee` et `lancerLesReecritures` ; `src/offers/create.ts`, option `reecrire`), parce qu'elle n'a jamais été touchée (les 484 le sont, par la règle du code) ; l'écran dit « Se réécrit : à relire ensuite ». Un appel à l'IA (`OFFER_MODEL`) par chantier et par entreprise gardés ; aucun doublon. Les lettres préparées d'office pour les chantiers qu'il ne garde pas ne coûtent plus rien.
3. **Aujourd'hui, « Faire le tour », la pastille** :
   - la phrase du matin : les appels d'offres à décider qui ferment d'ici après-demain (15 sur la première copie), puis Nouveau par note (ci-dessus) ; aucune phrase de lettres prêtes ; « Vos lettres et offres » : **0 ligne** ;
   - « Faire le tour » : **107 chantiers pressés** (ceux qui ferment d'ici après-demain), **75 bien notés** (montrés douze à la fois), **32 mal notés** dans la carte groupée. Par entreprise, sur la première copie (111 pressés ; bien notés / mal notés) : Carrelage 23 / 88, Chauffage 53 / 58, Plâtrerie 35 / 76, Charpente 41 / 70, Menuiserie 25 / 86 ;
   - les nombres de la base : `day_counts` rend **17 clés** (18 avec une entreprise), `lettres_a_relancer` = 0 (un nombre, pas `null`) ; `day_gestures` : aucun geste ;
   - la pastille de l'icône : les nouveaux avis notés 4 ou 5 depuis minuit, plus les appels d'offres notés 4 ou 5 qui finissent dans 7 jours, plus les choses hors du tri comptées une fois chacune (aucun geste ; les fiches d'entreprise incomplètes, le message commun prêt d'Ormont-Dessus) : elle dépend de la collecte du matin même, et ne se mesure que ce matin-là.
4. **La lettre commune d'Ormont-Dessus** (il la traitera après, A1) : elle est dans Chantiers › Gardé (un chantier), et la page du chantier mène à son ancien écran (`/projets/{id}/contact`, gardé exprès, F) ; elle n'est pas dans « Vos lettres et offres » (les messages communs n'y sont pas). Envoyée avant la bascule, le chantier sera Contacté pour ses trois entreprises.
5. **Les relances, le premier matin** (exact, production le 18.11.2026) : 0 devis, 0 lettre partie (aucune hier non plus), 0 relance, 0 date de relance posée sur une lettre ou un devis. Les devis et lettres envoyés avant la v4 garderaient leur ancienne date de relance (la règle nouvelle, « une seule date », ne vaut que pour les envois faits par la v4) : **il n'y en a aucun aujourd'hui**, donc rien à reprendre. Après la bascule : après « Ne pas relancer », un devis se tait (date effacée), puis **un seul rappel, un mois plus tard** (« … attend depuis un mois : gagné, perdu, ou le laisser ? ») ; une lettre reste silencieuse. La tâche du matin des relances lit ses listes par pages de 1 000 lignes, **au plus dix pages par motif** (un mot au journal si la limite est atteinte, la tâche continue avec les plus récentes) : très loin de la production (0 relance).
6. **Ce qui peut le surprendre, à lui dire d'avance** : « Vos lettres et offres sera vide le premier matin : les 484 lettres préparées par l'ancienne version attendent sur la page de leur chantier, et chacune est réécrite par l'IA, avec la carte de l'entreprise, le jour où vous gardez son chantier. » Et : « Nouveau montre tous les avis ouverts, 1 777 sur la copie du 18.11.2026 au soir : rien n'a été trié pour vous ; commencez par « Faire le tour », qui ne montre que ce qui ferme d'ici après-demain (75 bien notés, puis 32 mal notés en une carte). » Les Statistiques peuvent encore compter les lettres préparées d'office (« Préparés ») alors que « Vos lettres et offres » est vide (vu en local par l'ergonome : à vérifier le premier matin).
7. **Vitesse** (décision du patron : « Tout avant la mise en ligne », A1). **Les temps des lectures** (base seule, rôle de l'équipe, médiane, machine au repos, sur la copie de la vraie base, avant → après le lot de vitesse ; troisième répétition, B2 point 6, qui confirme la seconde à moins de 1 %) :

   | Lecture | Avant | Après |
   |---|---|---|
   | `day_counts` (à chaque page) | 391 ms | **75 ms** |
   | `chantiers_page`, Nouveau, première page, toutes les entreprises | 680 ms | **282 ms** |
   | `chantiers_page`, Nouveau, première page, une entreprise | 1 176 ms | **264 ms** |
   | `tour_du_jour`, toutes / une entreprise | 523 / 971 ms | **238 / 212 ms** |
   | `chantiers_chiffres`, toutes / une entreprise | 310 / 752 ms | **201 / 178 ms** |
   | la page d'un chantier | 2,8 ms | **0,2 ms** |
   | `lettres_et_offres` | 116 ms | 116 ms |
   | la recherche | 22 à 25 ms | 22 à 25 ms |

   Sans le réseau ni l'API : les pages en ligne prendront un peu plus (G point 24). Un quatrième temps, l'état des lettres gardé en table, est repoussé après la mise en ligne (les lectures sont au seuil).

   **Le coût des écritures, à dire au patron** : enregistrer la fiche d'une entreprise **en changeant ses métiers, ou la réactiver, prend environ 1,2 s** (les notes de ses avis se recalculent ; un téléphone, une adresse : rien de plus) ; une analyse écrite par la collecte : environ 2,5 ms de plus ; 50 avis insérés : 14 ms. Pendant qu'une fiche s'enregistre, une analyse écrite au même moment attend, puis passe.

**A8. Ce que vos clients et les architectes verront de différent** (établi par `git diff 3d63606..1196d075`, puis `1196d075..3dcccc1f` pour les lignes 37 à 41, sur tout ce que voit un tiers : page du devis et aperçu, PDF et Excel du devis, Word d'une offre, lettres PDF, e-mails au client et à l'architecte, confirmation après signature, fichiers remis à un adjudicateur, sites consultés par la collecte). **Le patron l'a confirmée : « Oui, tous » (18.11.2026, A1)**, pour les 36 premières lignes ; **les lignes 37 à 41, et la ligne 35 corrigée, lui ont été dites dans la conversation** du même jour. La colonne « Trace » dit où l'accord est écrit ; **« aucune trace »** signale un changement pour lequel ni le code ni les commits ne citent un accord du patron.

| # | Où, pour qui | Avant → après | Fichier | Trace de l'accord |
|---|---|---|---|---|
| 1 | Page du devis (client) | le logo et le nom de l'entreprise côte à côte → **le logo seul, plus grand** ; sans logo, rien ne change | `src/app/devis/accepter/[token]/sections.tsx` | commit `f6299a07` : « accord du patron, 15.11.2026 » |
| 2 | Page du devis, icône ajoutée à l'écran d'accueil (client) | l'icône et le nom de l'outil → **plus aucune trace d'Erigo** : l'icône est le logo de l'entreprise, le nom sous l'icône est le sien ; sans logo, aucune icône | `src/app/devis/accepter/[token]/icone/route.ts`, `src/quotes/icone.ts` | **pas dans le code ni le commit** (`af128b77`) ; plan : décisions du patron du 15.11.2026 (« Erigo ne doit en rien apparaître chez eux ») |
| 3 | Lien mal recopié ou inconnu (client) | la page de connexion de l'équipe → **une page neutre « Ce lien n'est plus valable »** (titre « Votre devis »), sans rien de l'outil | `src/proxy.ts`, `src/app/devis/lien-invalide.tsx` | **pas dans le code ni les commits** (`af128b77`, `274c4804`) ; plan : décisions du 15.11.2026 |
| 4 | Adresse du lien du devis (client) | l'adresse de l'application → **le domaine de l'entreprise**, une fois branché et vérifié (B9) ; sinon comme avant | `src/quotes/lien-du-devis.ts` | **pas dans le code ni le commit** (`c4a498b4`) ; plan : décision du 15.11.2026 (« car ce sont des entités différentes ») |
| 5 | Date du devis (page, aperçu, PDF ; validité) | la date de création → **le jour où le devis part** (une version déjà partie garde le jour de son envoi) | `src/app/api/devis/[quoteId]/load.ts`, `src/quotes/date-du-devis.ts`, `src/quotes/preview.ts` | code : « accord du patron du 17.11.2026 » |
| 6 | Unités (page, PDF, Excel du devis) | « m2 », « m3 » → **« m² », « m³ »** | `src/quotes/ecriture.ts`, `src/quotes/xlsx.ts` | commit `6f3ad92b` : « Accord du patron du 17.11.2026 » ; « m³ » : « même faute, déjà accordée » (`5abe6700`) |
| 7 | Nom du client (titre de la page, aperçu, adresse du PDF) | un tiret laissé après le nom → **ôté** | `src/quotes/ecriture.ts` | commit `6f3ad92b` : accord du 17.11.2026 |
| 8 | Titre du devis (page, PDF, e-mail du devis, confirmation après signature) | un point à la fin du titre → **ôté** | `src/quotes/ecriture.ts`, `src/quotes/email.ts`, `src/quotes/accept.ts` | commit `6f3ad92b` : accord du 17.11.2026 |
| 9 | Devis créé sans chantier (le titre ne redit que le client) : PDF, Excel, e-mail du devis, relances, confirmation, page | « Chantier : <nom du client> », « Devis n° … – <nom du client> » → **plus de ligne « Chantier »**, l'objet et le message ne redisent plus le client, la page titre « Devis n° … pour … ». Un devis déjà envoyé ainsi : sa page perd la ligne « Chantier », le PDF reçu la garde (relu tel quel du journal) | `src/quotes/chantier-ecrit.ts`, `src/quotes/pdf.tsx`, `src/quotes/xlsx.ts`, `src/quotes/email.ts`, `src/followups/write.ts`, `src/quotes/relance.ts`, `src/app/devis/accepter/[token]/client-space.tsx` | code : « décision du patron du 17.11.2026, point A » |
| 10 | Renvoi d'un devis corrigé (e-mail, texte du lien) | « Veuillez trouver ci-joint notre devis … » → **« … notre devis corrigé … »**, même numéro, date du nouvel envoi | `src/quotes/email.ts`, `src/quotes/renvoi-corrige.ts`, `src/quotes/corriger-envoye.ts` | code : « décision du patron du 17.11.2026, point B » |
| 11 | Ancien lien d'un devis corrigé puis renvoyé (client) | « Ce lien n'est plus valable » et « Demander une nouvelle version » → **la même page, avec « Une nouvelle version vous a été envoyée »** | `src/app/devis/accepter/[token]/page.tsx` | code : « décision du patron du 17.11.2026 » |
| 12 | Ancien lien d'un devis seulement renvoyé, sans correction (client) | → **« Un nouveau lien vous a été envoyé »** | `src/app/devis/accepter/[token]/page.tsx` (commit `f4fce65e`) | **aucune trace** propre (prolonge le point 11) |
| 13 | Couverture de la page du devis, sans lieu des travaux trouvé (client) | une photo d'ambiance « Image d'illustration » → **la bande hachurée et le sceau de l'entreprise, sans photo** | `src/app/devis/accepter/[token]/sections.tsx` | code : « décision du patron du 17.11.2026 » |
| 14 | Rabais, introduction et conditions propres à un devis (page, PDF, Excel ; seulement si le devis s'en sert) | → « Total des travaux », « Rabais 5 % » au-dessus du total hors TVA ; l'introduction au-dessus des postes ; les conditions du devis sous celles de la fiche | `src/quotes/lignes-totaux.ts`, `src/app/devis/accepter/[token]/sections.tsx`, `src/quotes/pdf.tsx`, `src/quotes/xlsx.ts` | plan : décisions du patron du 17.11.2026 (« un rabais, une introduction et des conditions propres ») et maquette validée ; **pas cité dans le code** (`31ac3f8d`, `fc6ef9de`) |
| 15 | Escompte et validité propres à un devis (mêmes endroits) | → « Escompte 2 % si payé dans les 10 jours : CHF … » sous le total ; la validité du devis remplace celle de la fiche | mêmes fichiers | **aucune trace** d'un accord du patron (dans la maquette validée, pas dans la liste de ses décisions) |
| 16 | Rabais en pour cent avec des options (page, PDF, Excel) | → la phrase **« Le rabais de 5 % s'applique aussi aux options choisies. »** | `src/quotes/lignes-totaux.ts`, `src/quotes/xlsx.ts` | code : « décision du patron du 17.11.2026 » |
| 17 | Devis signé sur papier, ou dont les plans sont en lecture (le lien du client) | le lien permettait de signer en ligne → **« Ce lien n'est plus valable : contactez l'entreprise qui vous a envoyé le devis. »** | migration `20261117230000` (`accept_quote_signed`) | **aucune trace** d'accord ; plan : « à lui dire » |
| 18 | Après une remise en main propre (le lien envoyé avant) | le lien d'avant signait encore → **il ne signe plus** (« Ce lien n'est plus valable ») | migration `20261117260000` | **aucune trace** d'accord (relecture du devis) |
| 19 | Devis avec un poste sans prix, ou sans aucun poste | il partait (« prix à confirmer », ou CHF 0.00) → **il ne part plus** | `src/quotes/garde-envoi.ts`, `src/quotes/send.ts` | code : « décisions du patron du 17.11.2026 » |
| 20 | Deux appuis sur « Envoyer » le même devis | deux e-mails possibles → **un seul** | `src/quotes/envoi-reserve.ts` | code : « accord du patron du 17.11.2026 » |
| 21 | Réponse par e-mail à la question d'un client (**nouveau**, éteint tant que `REPONSES_AUX_CLIENTS` ne vaut pas 1) | → objet « Re : votre question sur le devis n° … », la réponse, la question rappelée avec son jour, la signature de l'entreprise ; aucun lien, aucun nom de l'outil | `src/quotes/reponses.ts` | code : « Ce que le client reçoit, mot pour mot (accord du patron du 17.11.2026) » |
| 22 | Relance d'un devis demandée par le patron (**nouveau**) | → un texte fixe, sans IA : « Bonjour, Nous revenons vers vous au sujet de notre devis n° … » ; objet « Re : <objet de l'envoi> » ou « Relance — devis n° … » | `src/quotes/relance.ts` | **aucune trace** d'accord sur ce texte (plan : « à lui soumettre ») |
| 23 | Le moment où une relance part (devis, lettres, offres) | dates d'avant → **une seule date** : devis, dix jours après l'envoi ou deux jours avant la fin de validité (quatre jours s'il a été consulté en ligne ; après une remise en main propre, d'après la validité imprimée) ; lettres et offres, dix jours après l'envoi (trois de plus pour la poste), au plus tard la veille de la fin de l'enquête ou du délai | `src/quotes/prochaine-relance.ts`, `src/offers/relance.ts` | **aucune trace** d'un accord du patron : décision de l'orchestrateur, à lui redire (A4) |
| 24 | Formule d'appel d'une lettre (lettre PDF, e-mail de la lettre, Word) | « Madame, Monsieur, » → **« Monsieur Dupont, » ou « Madame Dupont, »** quand la civilité et le nom sont sûrs, et la politesse suit ; une lettre partie se réimprime avec sa formule d'origine | `src/contacts/mise-en-page.ts`, `src/contacts/letters.tsx`, `src/offers/civilite.ts`, `src/offers/docx.ts` | code : « accord du patron du 16.11.2026 : « oui, les deux » » pour la lettre imprimée ; **pour l'e-mail et le Word, aucune trace** propre (`990fe630`, `1ed9229e`) |
| 25 | Lettre PDF écrite d'un seul tenant (architecte, maître d'ouvrage) | un bloc, l'objet en gras sur toute la lettre → **des paragraphes, l'objet seul en gras**, sans qu'un mot change | `src/contacts/mise-en-page.ts` | code : « accord du patron du 16.11.2026 » |
| 26 | Lettre réimprimée après son départ (PDF, Word) | datée du jour de la réimpression → **datée du jour où elle est partie** | `src/offers/courrier-pdf.ts`, `src/offers/docx.ts` (commit `5437b049`) | **aucune trace** d'accord (correction de la relecture) |
| 27 | Word d'une prise de contact | le bloc « architecte de l'avis » ou « À l'attention de l'architecte du projet » → **le nom et l'adresse du destinataire de la lettre**, quand ils sont connus ; date : le jour de l'envoi (offre : le jour du dépôt) | `src/offers/docx.ts` | `src/offers/courrier.ts` : « accord du patron du 16.11.2026 » (lettres par entreprise par la poste) ; **pour la date, aucune trace** |
| 28 | Deuxième lettre par la poste, puis troisième (**nouveau**) | → un modèle court et fixe, sans IA (« Nous vous avons écrit le … au sujet de votre projet à … »), numéroté (« Troisième lettre », « Lettre de relance n° 4 ») | `src/offers/relance-postale.ts`, `src/lettres/deuxieme-lettre.ts` | code : « décision du patron, 17.11.2026 : un modèle court et fixe, sans IA » |
| 29 | Texte d'une lettre ou d'une offre rédigée par l'IA (architecte, maître d'ouvrage, adjudicateur) | → l'e-mail sans signature ni coordonnées dans le texte (le bloc de signature s'ajoute), des paragraphes séparés ; la lettre postale sans en-tête ni signature dans son texte | `src/offers/draft.ts`, `src/contacts/content.ts` | commit `7cef674c` : « accord du patron du 16.11.2026, « Oui, change la consigne » » ; `75fd9777` : « dans la limite de l'accord du patron » |
| 30 | Même texte : les coordonnées de l'entreprise | → **jamais le téléphone, l'e-mail ni l'adresse de l'entreprise dans le texte** (ils sont sous la signature et dans l'en-tête) | `src/offers/draft.ts` (commit `113a57d7`) | **aucune trace** propre (prolonge l'accord du 16.11.2026) |
| 31 | Même texte : les pièces jointes d'une offre | l'IA pouvait écrire qu'une pièce est jointe → **jamais** ; à la place « [à compléter : pièces jointes à l'offre] », à remplir avant le départ | `src/offers/draft.ts` | commit `444475ea` : « décision du patron du 16.11.2026 » |
| 32 | Les 484 lettres préparées par l'ancienne version | partaient telles quelles → **réécrites une fois** avec la nouvelle consigne et la carte de l'entreprise, au « Garder » (A7) | `src/offers/reecriture.ts` | code : « décision du patron du 16.11.2026, « La réécrire à ce moment-là » » |
| 33 | Un texte qui garde un « [à compléter …] » (lettre, offre, relance, devis) | pouvait partir → **ne part plus** | `src/offers/crochets.ts`, `src/offers/send.ts` | **aucune trace** d'accord (garde-fou, commit `0fdaeda8`) |
| 34 | Bordereau de l'adjudicateur rempli avec les prix (**nouveau**, que le patron télécharge et dépose lui-même) | → le fichier de l'adjudicateur, rempli, après sa confirmation | `src/estimates/remplir.ts` | code : « accord du patron du 16.11.2026 » |
| 35 | Excel de chiffrage (document de travail, propriétés du fichier) | auteur « Yzox Command » → **le nom de l'entreprise** (plus jamais « Erigo »), « Modifié par » aussi | `src/estimates/xlsx.ts` | commit `80406970` (« leurs propriétés disent l'entreprise, jamais l'outil ») ; dit au patron dans la conversation du 18.11.2026 |
| 36 | Sites consultés par la collecte (leurs journaux) | « YzoxCommand/0.1 (veille interne) » → **« Erigo/0.1 (veille interne) »**, avec le contact de `COLLECTE_CONTACT` s'il est réglé | `src/collectors/http.ts` | **pas dans le code** ; plan : « Erigo partout » (15.11.2026) et le contact `info@erigo.ch` |
| 37 | E-mail d'un devis sans chantier : l'encadré au-dessus du bouton (client) | « Devis n° … » puis, en gras, le nom du client → **« Devis n° … » seul, en gras** ; avec un chantier, rien ne change | `src/quotes/email-html.ts` | commit `73b81d54` : « Décision du patron du 17.11.2026 » (point A) ; dit au patron dans la conversation du 18.11.2026 |
| 38 | Nom du fichier joint d'un devis sans chantier (PDF, Excel) | « Devis 2026-099 - Entreprise - <nom du client>.pdf » → **« Devis 2026-099 - Entreprise.pdf »** (`.xlsx` pareil) ; avec un chantier, rien ne change | `src/quotes/document.ts` (`quoteFileName`) | commit `73b81d54` (point A) ; dit au patron le 18.11.2026 |
| 39 | Propriété « Titre » du PDF d'un devis sans chantier | « Devis 2026-099 - <nom du client> » → **« Devis 2026-099 »** | `src/quotes/document.ts` (`titreDuPdf`), `src/quotes/pdf.tsx` | commit `73b81d54` (point A) ; dit au patron le 18.11.2026 |
| 40 | Excel d'un devis (propriétés du fichier) | « Modifié par » : la valeur mise d'office par la bibliothèque → **le nom de l'entreprise** ; rien ne change à l'ouverture | `src/quotes/xlsx.ts` | commit `80406970` ; dit au patron le 18.11.2026 |
| 41 | Word d'une lettre ou d'une offre (propriétés du fichier) | « Modifié par » : la valeur mise d'office par la bibliothèque → **le nom de l'entreprise** | `src/offers/docx.ts` | commit `80406970` ; dit au patron le 18.11.2026 |

**Inchangés** (le plan et les commits le disent) : « Votre interlocuteur », les codes CFC, « TTC » et « HT », l'e-mail « Prévenir le client » du début des travaux (le même qu'avant).

**Méthode et limite** : chaque commit de `3d63606..1196d075` qui touche ces fichiers a été lu (message, et pour l'e-mail du devis, les relances, le Word, les lettres et l'Excel de chiffrage, le changement lui-même) ; ce n'est pas une lecture ligne à ligne de chaque fichier. Un changement de mise en page sans message qui le dise pourrait manquer : le vérificateur peut comparer un PDF de devis, une page de devis et une lettre PDF fabriqués par les deux versions sur les mêmes données d'essai.

#### B. La mise en ligne, dans l'ordre

**B0. L'ordre de la bascule, en bref** (le plus prudent de cette section et de la relecture d'ensemble, pas à pas ; le détail suit en B1 à B5) :
1. **Rien en file ni en cours** dans la table `jobs` (A5 point 11), juste avant de commencer.
2. **Hors des tâches planifiées** : la chaîne du matin tourne de 05:00 à 06:45 UTC, et une tâche de fond peut durer jusqu'à un quart d'heure ensuite : **commencer après 07:00 UTC et avoir fini avant 05:00 UTC** (la v3.5.1 n'a pas d'interrupteur pour sa chaîne, B3).
3. **Prévenir le patron** que la bascule commence (A1), puis **personne n'envoie de devis, ne supprime d'entreprise ni ne se sert de l'application** pendant toute la bascule (B1). Pourquoi pour les devis, vérifié à la lecture de la v3.5.1 (`src/quotes/send.ts` à `3d63606`, lignes 183 à 205) : elle fabrique le lien, **envoie l'e-mail** (PDF et lien), garde le PDF et le jeton, **puis** enregistre l'envoi (`recordSent`, qui écrit `sent_at`, `sent_version` et `accept_token_hash` sur le devis). Sur la base migrée, le déclencheur `quotes_envoi_chiffre` (migration `20261117230000`) refuse cet enregistrement si un poste du devis n'a pas de prix (YZ012) ou s'il n'a aucun poste (YZ018) ; un devis signé est refusé aussi (YZ010, `20261117200000`). L'e-mail est alors déjà chez le client, mais l'empreinte du nouveau jeton n'est ni sur le devis ni dans `quote_sent_tokens` : **le lien reçu par le client mène à « Ce lien n'est plus valable »**, et l'écran dit seulement « Le devis est parti à …, mais l'envoi n'a pas pu être enregistré ». Le partage d'un lien, lui, enregistre avant de rendre le lien (ligne 246) : refusé, rien ne part. (Production le 18.11.2026 : 0 devis ; le risque ne vaut que pour un devis créé avant la bascule.)
4. **Les 71 premières migrations**, de `20261115100000` à `20261117557000` (B3 point 3), **la collecte ne tournant pas** (`20261117557000` retient les écritures sur les avis, les analyses et les entreprises pendant environ 4 s).
5. **Le code tout de suite après** : publier le déploiement préparé (B4 point 4).
6. **Vérifier que le code en ligne est bien la v4** : le numéro de build de `/login` a changé (B2 point 5, C1 point 5), et `/manifest.webmanifest` dit « Erigo » avec ses trois raccourcis (`/tour`, `/chantiers/devis/nouveau`, `/lettres-et-offres`).
7. **Puis seulement `20261117560000`**, après C1 et la recherche de sa note (B4 point 5, F).
8. **Prévenir le patron** que la bascule est finie, et ce qu'il verra (A7).

Pour défaire : d'abord `20261117560000` (avec le code de la v4 encore en ligne), ensuite le code (republier la v3.5.1), puis les autres migrations dans l'ordre inverse (D).


**B1. La pause du site.** Rien dans le code ne met le site en pause (`src/proxy.ts`, `next.config.ts`, `netlify.toml`). **Voie décidée (un seul compte en production), à faire confirmer par le patron avec le moment : sans code.** La mesure du 17.11.2026 en production montre un seul compte, administrateur (le patron), et aucune boîte d'envoi réglée : il suffit que le patron ne se serve pas de l'application de l'ouverture de la pause (B3 point 1) à sa fin (B8), sur un créneau hors de la chaîne du matin (`daily` 5 h UTC, `daily-followups` 6 h 15, `daily-architects` 6 h 30, `daily-digest` 6 h 45) et hors des heures de travail. Refaire la mesure A5 point 2 juste avant : **si d'autres comptes existent ce jour-là, cette voie ne suffit plus** ; il faudrait construire d'abord un interrupteur (une variable lue par `src/proxy.ts` qui rend une page « en cours de mise à jour » aux pages de l'équipe et laisse passer les pages des devis des clients et les routes des tâches), publié dans la v3.5.1 avant les migrations. Ne pas publier une page fixe à la place du site : elle couperait aussi les pages des devis des clients et les fonctions.

**Ce que voit un client pendant la bascule** (pages `/devis/accepter/…`, restées ouvertes) : avant et après les migrations, la page de son devis s'affiche comme avant (aucune colonne retirée ni renommée ; elle lit les mêmes tables ; `accept_quote_signed` garde sa signature) ; il peut signer, avec les règles nouvelles (un devis dont le dernier envoi est une remise en main propre ne signe plus : « Ce lien n'est plus valable : contactez l'entreprise qui vous a envoyé le devis. ») ; après la publication du code, la même page vient de la v4.0 (espace client identique, comparé à la construction). S'il ouvre ou signe au moment précis où une migration tourne, la page peut attendre ou afficher une erreur ; en rechargeant, elle marche (chaque migration et chaque signature passent en une seule transaction : rien n'est écrit à moitié). Risque faible, rien de perdu. Les liens déjà envoyés pointent vers `yzoxcommand.netlify.app`, qui reste l'adresse de l'application : ils marchent après.

**B2. Ce qui doit être prêt avant d'ouvrir la pause**
1. `refonte-v4` complète, contrôlée et relue (plan, point 2.4), avec cette section. **Sur `88fb81b2` (18.11.2026 ; le code publié : depuis, seul ce document a changé)** : 2 094 tests réussis, 0 échec, 4 ignorés ; construction réussie ; suite SQL : 91 fichiers sur 91 sur la base locale à 112 migrations. **La bascule finale, rejouée par le vérificateur** (tête `6eac91c7`, sur la copie de départ de la production, par `supabase db push` seul) : **tout est passé** (la troisième répétition, B2 point 6). **Avant, sur `1196d075` (69 migrations, avant le lot de vitesse), par le vérificateur** (`Yzox-Command-maquettes/deploiement-notes/`, ses deux rapports), sur des copies jetables, rien en production :
   - **contrôles** : 2 064 tests, 2 060 réussis, 0 échec, 4 ignorés (les essais de `src/quotes/base-locale.test.ts`, qui écrivent) ; construction réussie, y compris sans aucune variable ; `pnpm audit --prod` : aucune faille connue ; suite SQL : 80 fichiers `.sql` sur 80 (les deux fichiers de données d'essai ne se lancent pas seuls) et 8 essais à deux sessions sur 8 ;
   - **les 69 migrations rejouées depuis l'état à 40** (`supabase db push --db-url`, une transaction par fichier) : 69 appliquées, 0 erreur ; schéma identique à celui de la base locale (`pg_dump --schema-only --no-owner`). Refait avec les données de la base locale copiées avant d'appliquer : passe aussi, volumes et empreinte des prix inchangés ;
   - **défaire** : les 69 scripts dans l'ordre inverse ramènent exactement l'état à 40 ; un second passage est refusé 69 fois sur 69 par la garde ; un script par migration, aucun orphelin ;
   - **la poussée en deux temps, essayée telle qu'écrite en B3 point 3** : le `--dry-run` liste 68 migrations, la poussée en applique 68 ; la base est à `20261117550000`, 108 migrations, **178 fonctions**, avec encore les objets que le ménage retirera et les écritures directes dans `project_triage` et `triage_visas` (ce que la v3.5.1 attend pendant la bascule). Puis, avec le dossier complet : le `--dry-run` liste la seule `20261117560000`, la poussée l'applique ; 109 migrations, **174 fonctions**, schéma identique à la base locale. Aucun message d'historique « en avance » ou « en retard », aucun `--include-all` ;
   - **défaire depuis 109** : le script de `20261117560000` seul ramène à 108 (178 fonctions, l'état intermédiaire), puis les 68 autres ramènent à 40 ;
   - **la recherche préalable de `20261117560000`** (F) : rien sur `1196d075` ; sur `main`, elle trouve `decide_liasse` et `undo_liasse` dans `src/app/(app)/tri/actions.ts` et six écritures directes dans `project_triage` ;
   - **les types** (`src/lib/database.types.ts`) identiques à la base ; aucun secret, aucune donnée inventée, aucune écriture sur `price_items`.

   **Ce qu'il n'a pas pu éprouver** : les remplissages et les contraintes des migrations n'ont tourné que sur des tables locales vides ou presque (`project_company_triage`, `follow_ups`, `clients`, `quote_messages`, `dossier_series`, `triage_ecarts_en_bloc`) ; la production a d'autres volumes (2 650 avis, 484 lettres préparées, 2 lignes dans `project_triage`). **La parade est faite** : la répétition générale sur une copie de la vraie base (B2 point 6, 18.11.2026 : tout passe, aucune ligne perdue) ; le jour J, le dernier filet en lecture seule (A5 point 12) reste à passer, la base ayant pu bouger depuis la copie. Si `refonte-v4` bouge encore avant la bascule, refaire ces contrôles sur le commit final.
2. **La construction ne lit pas la base** : vérifié le 17.11.2026 en local (variables de la base pointées vers une adresse qui ne répond pas : construction passée, mêmes routes) ; la seule route statique, `/badge-72.png`, ne lit rien ; aucun `generateStaticParams`, `revalidate`, `unstable_cache` ni `use cache`. La construction de B4 se fait donc avant B3. Réserve : l'environnement de construction de Netlify n'a pas été essayé (le jour venu, G).
3. **Les trois essais de l'adresse des devis sur un aperçu, avant la production** (lot 10, N2 : sinon l'équipe peut être enfermée dehors). Ouvrir sur GitHub une demande de fusion de `refonte-v4` vers `main` : Netlify construit un aperçu `https://deploy-preview-N--yzoxcommand.netlify.app` (le jour venu, G : les aperçus sont-ils allumés dans Netlify ?). L'aperçu sert le code de la v4.0 sur la base de production pas encore migrée : **ne pas s'y connecter**, seulement ces trois appels, qui n'écrivent rien :

   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' -D - https://deploy-preview-N--yzoxcommand.netlify.app/login
   curl -s -o /dev/null -w '%{http_code}\n' -D - -H 'X-Forwarded-Host: x.exemple.ch' https://deploy-preview-N--yzoxcommand.netlify.app/login
   curl -s 'https://deploy-preview-N--yzoxcommand.netlify.app/verification-adresse-devis?defi=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
   curl -s -w '\n%{http_code}\n' -H 'X-Forwarded-Host: x.exemple.ch' 'https://deploy-preview-N--yzoxcommand.netlify.app/verification-adresse-devis?defi=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
   ```

   On attend : le premier, 200 sans en-tête `x-robots-tag` ; le deuxième, 404 avec `x-robots-tag: noindex, nofollow`, jamais la connexion ; le troisième, `AAAA….` suivi de 64 caractères ; le quatrième, une réponse vide en 404. Ces quatre réponses sont celles obtenues le 17.11.2026 sur une construction de production en local (`APP_URL=https://yzoxcommand.netlify.app`, `SITE_NAME=yzoxcommand`, hôtes passés à la main) : la logique est vérifiée, reste ce que Netlify transmet. **Si le premier rend 404 avec `x-robots-tag: noindex, nofollow`**, Netlify transmet un autre hôte que l'adresse publique, et l'équipe serait enfermée dehors : **ne pas mettre en ligne**, le dire au développeur.
4. Les variables de B6 saisies sur Netlify **avant** la construction de B4 (`APP_URL`, `APP_HOSTS` et `SITE_NAME` sont aussi figées au build, `next.config.ts`) ; toutes sont sans effet pour le code de la v3.5.1, qui ne les lit pas (sauf `VAPID_SUBJECT`, sans effet sur les abonnements).
5. Le numéro de build du site en ligne, noté comme à la v3.5.1 : ouvrir `/login`, afficher le code source de la page et chercher `\"b\":\"` ; les caractères qui suivent, jusqu'à la barre oblique suivante, sont le numéro de build.
6. **La répétition générale sur une copie de la vraie base : faite le 18.11.2026** (accord du patron, A1). **La première**, avec les 69 migrations d'avant le lot de vitesse : Copie en lecture seule de la production (schémas `public` et `supabase_migrations` ; données de `auth.users`, `auth.identities`, `storage.buckets`, `storage.objects`), restaurée dans une base locale jetable, supprimée ensuite avec ses fichiers ; rien d'écrit en production.
   - **La production est exactement ce que disent les 40 premiers fichiers** : schéma comparé ; seules différences, un commentaire de schéma, l'écriture d'une contrainte, et un `REVOKE USAGE ON SCHEMA public FROM PUBLIC` posé par la plateforme.
   - **Volumes** : 2 680 avis (2 416 enquêtes, 264 appels d'offres), 2 680 analyses, 487 lettres et offres (431 prises de contact et 53 offres en brouillon, 3 écartées), 2 lignes dans `project_triage`, 0 devis, 0 relance, 1 compte, 5 entreprises, 1 message commun « prêt » ; **`price_items` : 589 lignes, empreinte `7e79b386249047b9121354c5bafb0582`** (A5 point 13 ; la base locale en a 760 : jamais son empreinte pour la production).
   - **Les mesures d'A5** : aucune surprise ; les onze `select` du dernier filet (A5 point 12) à 0 ; `max_locks_per_transaction` à 64, juste au seuil (A5 point 7).
   - **Les 68 premières migrations** : code de sortie 0, **0,8 s en tout** (12 à 25 ms chacune ; `20261115100000`, environ 440 ms) ; 108 migrations, 178 fonctions. Puis `20261117560000` : 109 migrations, 174 fonctions. Aucun verrou long.
   - **Aucune ligne perdue ni modifiée** dans les 30 tables d'avant (nombres et empreintes identiques) ; les reprises : les 2 décisions de l'ancien Tri donnent 5 lignes dans `project_company_triage` ; noms courts : 5 sur 5 ; total des passages à compléter : 1 139 avant, 1 298 après (A5 point 9).
   - **Défaire** : les 69 scripts en 5,2 s, retour exact (schéma et données) ; puis les 68 rejouées. **Ce retour exact vaut pour l'état de départ** : si la v4 a servi entre-temps, ce qui a été écrit dans les tables et les colonnes nouvelles se perd (D) ; ce cas-là n'a pas été essayé avec des données de la v4.
   - **PostgREST en production : v14.18** (lu dans `supabase/.temp/rest-version`, noté par la CLI lors de son dernier lien au projet, le 28.10.2026) : suffisant pour `raise sqlstate 'PGRST'` (12 ou plus) ; à reconfirmer le jour J par l'essai de B5 (G point 19).
   - Les mesures du premier matin, sur ces données : A7.

   **La seconde répétition, avec le lot de vitesse** (18.11.2026 au soir, même méthode, copie supprimée ensuite, rien écrit en production) :
   - **Volumes** : 2 680 avis, 488 lettres et offres, 2 lignes dans `project_triage`, 0 devis, 0 relance, 1 compte, 5 entreprises, 336 tâches ; `price_items` `589|7e79b386249047b9121354c5bafb0582` (inchangé). Les onze `select` du dernier filet : 0.
   - **Elle a trouvé un défaut, corrigé depuis** : `db push` refusait `20261117557000` (« LOCK TABLE can only be used in transaction blocks » : un `lock table` au premier niveau). Le verrou explicite est retiré : les déclencheurs sont posés avant le remplissage, et `db push` joue le fichier et sa ligne d'historique dans une seule transaction. **Toutes les migrations de la v4 passent maintenant par `supabase db push` sans geste à la main** ; aucune ne contient d'instruction qui exige ou refuse un bloc de transaction.
   - **Temps des migrations sur les vraies données** : `20261117557000`, **3,8 s** (13 400 paires ; les écritures sur les avis, les analyses et les entreprises attendent pendant ce temps : la collecte ne doit pas tourner) ; `20261115100000`, 340 ms ; les autres, 12 à 21 ms ; **environ 4,6 s en tout**.
   - **« La table = le calcul »** : 0 et 0, et encore 0 et 0 après une série d'écritures d'essai annulées. **Les nombres du premier matin identiques, au caractère près**, à ceux de la version d'avant la vitesse sur la même copie (A7).
   - **Défaire** : les 72 scripts en 4,3 s, retour exact, schéma et données ; un second passage refusé 72 fois sur 72.
   - Les temps des lectures et le coût des écritures : A7 point 7.

   **La troisième répétition : la bascule finale** (tête `6eac91c7`, 18.11.2026, sur la copie de départ, par `supabase db push` seul ; la copie et ses fichiers supprimés ensuite) :
   - **Première poussée** : le `--dry-run` liste 71 fichiers (`20261115100000` à `20261117557000`) ; la poussée : code de sortie 0, les 71 d'un coup, **aucun geste à la main** ; `20261117557000` : 3,9 s pour 13 400 paires ; `20261115100000` : 370 ms ; les autres : 21 ms au plus ; **4,7 s en tout**. État : 111 migrations, **183 fonctions, 9 vues, 72 déclencheurs**.
   - **Les contrôles du jour J** : « la table = le calcul » : 0 et 0 ; `notes_verifier()` par la clé de service : `{"ecarts": 0, "paires": 13400, "repare": false}`, environ 2,9 s par appel ; refusée au rôle de l'équipe et à `anon` ; une note faussée exprès (transaction annulée) est vue (1 écart), réparée, puis 0 ; `day_counts` : 17 clés, 18 avec une entreprise.
   - **Le premier matin** : identique, caractère pour caractère, à la version d'avant la vitesse rejouée sur la même copie (A7).
   - **Seconde poussée** : le `--dry-run` liste le ménage seul ; 112 migrations, **178 fonctions, 7 vues**, 72 déclencheurs. Retirées : cinq fonctions (`decide_liasse`, `tri_gestes_du_jour`, `tri_mettre_de_cote`, `tri_visas_du_jour`, `undo_liasse`) et deux vues (`tri_par_entreprise`, `triage_classee`). Restent : les vues `triage_candidates` et `architect_overview`, la table `triage_visas` et la fonction `triage_missed`. `project_triage` garde ses 2 lignes ; la table des notes est intacte.
   - **Défaire** : les 72 scripts par `psql -v ON_ERROR_STOP=1 -f` (sans `-1`) en 4,8 s ; retour exact au départ, schéma et données ; second passage refusé 72 fois.
   - **Le code repoussé après les migrations** : depuis 111 (ménage non appliqué), défaire seulement `20261117557000`, `556000`, `555000` redonne l'état des 68 migrations d'avant la vitesse : **schéma identique ligne pour ligne** ; données identiques, **sauf les identifiants et les dates des cinq lignes de reprise de `project_company_triage`**, qui sont générés à chaque application : ce n'est donc pas « octet pour octet ».

   **Ce que les répétitions ont trouvé et fait corriger** : la première version de `20261117557000` était refusée par `db push` (un `lock table` au premier niveau, que la CLI n'accepte pas). **Règle de la procédure, depuis : chaque migration est poussée par `supabase db push` sur une copie (de la production, sinon jetable) avant d'être rendue** ; une migration qui ne passe que par `psql` n'est pas prête.
7. **Les adresses par lesquelles l'équipe ouvre l'outil** (relecture d'ensemble ; `src/lib/hotes.ts`). Dès qu'`APP_URL` est posée, une requête n'est servie comme l'outil que si **toutes** les adresses qu'elle annonce (l'en-tête `Host` et chaque valeur de `X-Forwarded-Host`) sont des adresses de l'application (`estHoteDeLApplication`, `espaceDesEntetes`) : l'hôte d'`APP_URL` ; `<SITE_NAME>.netlify.app` et ses aperçus `<quelque-chose>--<SITE_NAME>.netlify.app`, seulement si `SITE_NAME` est connue ; chaque adresse d'`APP_HOSTS` ; `localhost` seulement hors production. **Toute autre adresse devient une adresse « client »** : seuls les liens de devis s'y ouvrent, et l'équipe y verrait la page neutre (404) au lieu de la connexion. Ce que le code lit (`variablesDesHotes`) : `APP_URL`, sinon `BUILD_APP_URL` ; `APP_HOSTS`, sinon `BUILD_APP_HOSTS` ; `SITE_NAME`, sinon `BUILD_SITE_NAME` ; les `BUILD_…` sont les mêmes variables, figées au moment de la construction par `next.config.ts`. Netlify fournit `SITE_NAME` à la construction (variable de construction en lecture seule) ; à l'exécution, `.env.example` dit qu'elle est aussi fournie aux fonctions : **à vérifier le jour J** (sans elle ni à la construction ni à l'exécution, l'adresse Netlify elle-même ne serait reconnue que si elle est celle d'`APP_URL` ou dans `APP_HOSTS`). **Avant la bascule** : dresser la liste des adresses réellement utilisées pour l'outil (Netlify, **Domain management** : le domaine principal, ses alias, un `www.` ; les favoris et l'icône installée sur les téléphones de l'équipe) et mettre dans `APP_URL` ou `APP_HOSTS` chacune de celles qui ne sont ni `https://yzoxcommand.netlify.app` ni un aperçu ; jamais le domaine des devis d'une entreprise. **Le jour J** : ouvrir l'outil par chacune (G).

**B3. Les migrations** (une seule fois, toutes, dans cet ordre)
1. Ouvrir la pause (B1).
2. Refaire A5 point 11 (rien en cours) et A5 point 2 (comptes).
3. Depuis le Mac, **les 71 premières seulement** (la 72e, `20261117560000`, part après le code, B4 point 5). `db push` applique tout ce qui manque dans le dossier `supabase/migrations/` : on retire donc ce seul fichier le temps de la poussée, dans la copie habituelle (déjà liée au projet en ligne), placée sur **le commit exact de la version à publier** (celui que Netlify a construit en B4 point 2 ; la procédure ne suppose aucune étiquette) :

   ```bash
   git switch --detach <commit de la version à publier>
   git status                                   # on attend : rien à commiter
   mv supabase/migrations/20261117560000_menage_ancien_tri.sql <dossier hors dépôt>/
   pnpm supabase db push --linked --dry-run     # LIRE LA LISTE : 71 fichiers, de 20261115100000 à 20261117557000 ; sinon, s'arrêter
   pnpm supabase db push --linked               # dans un terminal, la CLI demande « Do you want to push these migrations? [Y/n] » : répondre Y
   mv <dossier hors dépôt>/20261117560000_menage_ancien_tri.sql supabase/migrations/
   git status                                   # on attend de nouveau : rien à commiter
   ```

   **`--linked` ou `--db-url`, jamais les deux** : ils ne se combinent pas. **En production, toujours `--linked`** : la copie habituelle est liée au projet en ligne (`pnpm supabase link`, fait une fois ; la CLI demande alors le mot de passe de la base, que le patron tape lui-même). **`--db-url` ne sert qu'aux copies jetables** (la répétition, le vérificateur), avec l'adresse d'une base locale ; ne jamais y écrire l'adresse de la production avec son mot de passe.

   Sans terminal (un script), la CLI ne pose pas la question : ajouter `--yes`, et seulement après avoir lu la liste du `--dry-run`. Rien d'autre n'est nécessaire (la CLI ne lit que le dossier `supabase/` ; pas de `pnpm install` de plus). Essayé tel quel par le vérificateur le 18.11.2026 sur une copie jetable (B2 point 1). Elle applique, dans l'ordre :

| # | Migration | Ce qu'elle fait |
|---|---|---|
| 1 | `20261115100000_rail_des_chantiers` | Nom court des entreprises, moyen d'envoi `sent_via`, étapes des chantiers (rail, page, nombres), recherche générale ; deux colonnes calculées gardées ajoutées à `projects` et `project_analyses` (les deux tables sont réécrites, d'où la pause). |
| 2 | `20261115110000_lignes_du_rail` | Ce que chaque ligne du rail porte en plus (titre court, lots en clair, logements, jour limite) ; aucune donnée. |
| 3 | `20261115120000_pertinence_code_exact` | `project_matches` ne rapproche plus une fiche plus précise que le code noté par l'IA. |
| 4 | `20261115140000_nom_court_fs_carrelage` | « Carrelage » pour une fiche déjà nommée « FS Carrelage ». |
| 5 | `20261115150000_une_decision_par_entreprise` | Une décision par chantier et par entreprise (`project_company_triage`), reprise des décisions existantes, recopie des écritures de l'ancien chemin, fonctions `tri_*`. |
| 6 | `20261115160000_nom_court_fs_chauffage` | « Chauffage » pour une fiche déjà nommée « FS Sanitaire et Chauffage ». |
| 7 | `20261115170000_collecte_du_matin` | L'interrupteur « Collecte automatique chaque matin » dans `app_settings`, allumé. |
| 8 | `20261115180000_note_par_entreprise` | Vue `notes_par_entreprise` : la note de 0 à 5 de chaque avis pour chaque entreprise. |
| 9 | `20261115190000_tout_montrer` | « Nouveau » sans seuil, trié par note ; écart en bloc « sous telle note » ; verrous par paquets ; nouvelle `chantiers_page` (l'ancienne supprimée). |
| 10 | `20261115200000_gestes_du_jour` | `tri_gestes_du_jour` : les décisions du jour comptées comme l'écran. |
| 11 | `20261115210000_raisons_en_clair` | La raison de la note en mots simples (90 caractères au plus). |
| 12 | `20261115220000_retrait_et_registre` | Registre des visas (`tri_visas_du_jour`), copies d'origine « recopie », lettres mises de côté par la v3.5 rendues au retrait. |
| 13 | `20261115230000_destinataire_de_la_lettre` | Canal et destinataire sur chaque lettre (cinq colonnes facultatives d'`offer_drafts`). |
| 14 | `20261115240000_nouveaux_depuis` | `collecte_du_matin()` et `p_depuis` : « du matin » seulement pour une collecte faite aujourd'hui. |
| 15 | `20261115250000_destinataire_par_canal` | `draft_readiness` juge le destinataire selon le canal (courrier, téléphone, e-mail). |
| 16 | `20261115260000_copies_protegees` | Copies d'un retrait protégées, refus `YZ001` au lieu de la boucle 40001, état `en_cours` de la collecte ; refait le résumé des chantiers à décisions par entreprise. |
| 17 | `20261115270000_pour_les_ecrans` | `tri_decider(p_sans_ecraser)`, `chantiers_page(p_apres_cle)`, `tri_ecarts_en_bloc`, texte jugé selon le canal ; deux signatures changent. |
| 18 | `20261115280000_revenu_juste` | `p_attendu` (refus `YZ002` d'un geste sur une vue périmée), journal `triage_ecarts_en_bloc`, `tri_a_trier` ; `tri_report_echu` retirée. |
| 19 | `20261115290000_bareme_et_raisons` | Lot 248 hors du métier de FS Sanitaire et Chauffage ; raisons des notes 2 en clair. |
| 20 | `20261116100000_offre_deposee` | Dépôt d'une offre (`depose_*`), trace « ouverte dans la messagerie », trois fonctions. |
| 21 | `20261116110000_attestations_et_references` | Lectures des attestations, table `company_references` (références rangées). |
| 22 | `20261116120000_lettres_et_offres` | Lecture de la carte « Vos lettres et offres » de l'accueil. |
| 23 | `20261116130000_carte_dans_la_lettre` | Civilité du destinataire, reports de la carte, zone de chaque passage à compléter. |
| 24 | `20261116140000_suivi_qui_dit_l_etape` | « Pas intéressé » ferme le chantier pour l'entreprise seule ; résultat « Personne n'a répondu » (`pas_joint`) ; deux déclencheurs sur les relances. |
| 25 | `20261116150000_corrections_de_la_relecture` | Une offre déposée vaut « Garder » ; attestations ; zones des passages revues. |
| 26 | `20261116160000_tout_crochet_compte` | Tout crochet est un passage à compléter ; la lettre Word ne bloque plus l'e-mail (`holes_depart`). |
| 27 | `20261116170000_bordereau_garde` | Table `dossier_series` (séries de prix gardées), colonnes du chiffrage ; reprend la lecture des chiffrages existants. |
| 28 | `20261116180000_appel_et_basee_a` | Lettre par téléphone (rien d'écrit ne part) ; « basée à » resserré. |
| 29 | `20261116190000_relecture_deux` | Une offre déposée garde sa décision ; lectures plus rapides ; `content_holes` sans `search_path` (voulu). |
| 30 | `20261116200000_relecture_trois` | Confirmation du bordereau, date d'export Word, relances réservées ; `truncate` retiré sur quatre tables du lot 4. |
| 31 | `20261116210000_bordereau_serie_et_reserve` | Série plus récente « à choisir », `chiffrage_reserver`, fichiers de séries orphelins. |
| 32 | `20261116220000_relecture_quatre` | Un chiffrage bloqué ne se réserve qu'une fois ; `carte_manques` : une lettre ne part pas sans la carte de l'entreprise. |
| 33 | `20261116230000_echec_et_export` | État `dernier_echec` du bordereau ; `lettre_exportee_remettre` (serveur seulement). |
| 34 | `20261116240000_serie_avant_echec` | Une série plus récente passe avant le dernier échec. |
| 35 | `20261116250000_serie_par_entreprise` | La série choisie par chantier **et par entreprise** (`dossier_series_choix`, `serie_choisir`) ; `dossier_series.choisie` retirée ; date de correction du destinataire (`offer_drafts.destinataire_corrige_le`). |
| 36 | `20261116260000_choix_serie_garde` | Choisir une série exige une série lisible et une offre de l'entreprise ; le choix et la réservation d'un chiffrage ne se croisent plus. |
| 37 | `20261117100000_adresse_des_devis` | L'adresse des devis de chaque entreprise (`companies.quote_domain`, sa date de vérification posée par le serveur seul) et la table des anciens domaines, pour que les liens déjà envoyés s'ouvrent encore. Aucune entreprise n'a de domaine : les liens partent comme aujourd'hui. |
| 38 | `20261117110000_suppression_entreprise_admin` | Seul un administrateur supprime une entreprise. |
| 39 | `20261117120000_adresse_des_devis_admin` | Seul un administrateur saisit, change ou retire l'adresse des devis d'une entreprise. |
| 40 | `20261117200000_devis_suretes` | Le devis signé verrouillé (il ne change plus, ne se supprime plus) ; la preuve et le PDF signé intouchables ; la copie d'un devis ; l'envoi réservé (jamais deux fois le même e-mail) ; l'envoi refusé tant qu'un prix manque ; le journal des envois (une ligne par envoi, reprise des devis déjà envoyés) ; le devis sans plans ; `truncate` retiré sur `quotes` et `quote_acceptances`. |
| 41 | `20261117210000_devis_carnet` | Rabais, escompte, introduction, conditions et validité propres à chaque devis ; le carnet de clients ; un devis envoyé puis modifié devient « à renvoyer ». |
| 42 | `20261117220000_devis_troisieme_vague` | La raison d'un devis abandonné ; la relance à la demande ; la réponse préparée à la question d'un client (son envoi, par le serveur seul) ; une entreprise qui a un devis signé ne se supprime pas. |
| 43 | `20261117230000_devis_relecture` | Le journal garde tout ce que le client a reçu, le PDF de chaque envoi compris ; le devis signé sur papier ; aucun envoi sans poste ; pendant une réservation, seul l'envoi réservé s'enregistre ; un devis noté gagné ne se supprime pas ; `reserver_envoi_devis` passe à 17 paramètres. |
| 44 | `20261117240000_devis_seconde_relecture` | Une remise en main propre n'emporte plus le PDF de l'envoi d'avant ; pas de signature sur papier pendant un envoi réservé ; un devis signé reste « gagné ». |
| 45 | `20261117250000_devis_parti_garde` | Un devis déjà parti chez un client ne se supprime plus, il s'abandonne ; une entreprise qui a des devis envoyés ne se supprime plus. |
| 46 | `20261117260000_devis_derniere_relecture` | La signature efface la prochaine relance (et les relances à valider du devis) ; d'où vient le montant final (`envoi`, `saisi`, `avant`) ; le lien d'avant ne signe plus après une remise en main propre. Reprise : les devis déjà signés perdent leur date de relance ; les montants finaux d'avant sont marqués `avant`. |
| 47 | `20261117300000_recherche_par_entreprise` | Chercher filtre par entreprise avant de classer ; la liste d'une commune ; les points de la Carte avec la note de chaque entreprise (nouvelle `map_points`, l'ancienne reste à côté). |
| 48 | `20261117310000_bordereau_telecharge` | « Bordereau téléchargé le … » : la date et le nombre de prix du dernier bordereau rempli. |
| 49 | `20261117320000_commune_et_carte` | La liste d'une commune montre tous ses avis, même terminés ; la note minimale de la Carte ne cache que les chantiers à trier. |
| 50 | `20261117330000_relance_postale` | La relance par la poste d'une lettre postée (la deuxième lettre) : préparer, imprimer, « postée » ; elle ne part jamais seule. |
| 51 | `20261117340000_relecture_lot_4` | Formules et date d'une lettre partie figées ; impression notée ; version du chiffrage et du bordereau téléchargé ; une série ajoutée depuis l'offre d'une entreprise ne concerne qu'elle ; une relance postée exige l'impression ; suivi terminé : la relance en préparation est annulée d'office. |
| 52 | `20261117350000_tour_du_jour` | La lecture `tour_du_jour` : les décisions les plus pressées du jour, rangées, pour « Faire le tour ». |
| 53 | `20261117400000_refus_lisibles` | La fonction `public.refuser` : les 73 refus `55000` et `P0002` de 31 fonctions arrivent lisibles à l'écran (409 ou 404, même code et même phrase, au lieu d'un 500 « Something went wrong »). Une garde en tête compare chaque fonction à son empreinte et arrête tout si l'une diffère. |
| 54 | `20261117410000_question_en_attente` | Une question du client qui attend sa réponse ne fait plus passer le devis « à relancer » (`devis_question_en_attente`). |
| 55 | `20261117420000_tour_par_jour` | Le tour rangé par jour d'échéance, puis par note ; qui a déposé l'avis, tel que l'avis le dit. |
| 56 | `20261117430000_plans_un_seul_devis` | Un dossier de plans n'est lu que pour un seul devis à la fois (index unique `quotes_plans_folder_key`) : pas de lecture par l'IA payée deux fois. |
| 57 | `20261117440000_gains_comptes_une_fois` | Les gains comptés une fois par chantier et par entreprise ; une offre déposée compte comme envoyée (mur, accueil, statistiques). |
| 58 | `20261117450000_rouvrir_question` | « Annuler » après « Question traitée » rouvre la question en une écriture, refusé si une réponse est partie. |
| 59 | `20261117460000_resultat_et_relances` | Un résultat noté (gagné, perdu) ou un chantier écarté retire les relances proposées ; plus de relance après ; une offre à préparer peut être « à relancer » ; le montant signé sur chaque ligne Signé. |
| 60 | `20261117470000_tour_les_bons_d_abord` | Le tour : les bons d'abord, les mal notés en une seule carte, « Oui, les écarter » et « Annuler » de tout le groupe. |
| 61 | `20261117480000_devis_gagne_l_emporte` | Les statistiques : un devis gagné, envoyé ou non, l'emporte sur la lettre gagnée du même chantier ; un devis gagné jamais envoyé compte, à la date de sa signature. |
| 62 | `20261117490000_renvoi_apres_resultat` | « Renvoyer » une relance est refusé par la base après un résultat ou un écart. |
| 63 | `20261117500000_tour_relecture` | Le tour, après relecture : « Annuler » continue sur un geste déjà défait ; un chantier dont une lettre a pu partir n'est jamais écarté en bloc ; fenêtre du tour à 2 jours. |
| 64 | `20261117510000_devis_en_preparation` | Le mot « préparation » pour un devis dont les plans se préparent (au lieu de « lecture ») ; chaque ligne du tour dit si une lettre a pu partir. |
| 65 | `20261117520000_lettres_et_offres_pour_le_matin` | L'e-mail et l'alerte du matin (clé de service) lisent « Vos lettres et offres » comme l'écran : `equipe_ou_service`, `lettres_et_offres_comptes` (les cinq familles, même à zéro), et `lettres_a_suivre`, la règle « à relancer » en un seul endroit. Les lignes de `lettres_et_offres` ne changent pas. |
| 66 | `20261117530000_lettres_a_relancer` | Le compte isolé `lettres_a_relancer_du_jour` (`null` en cas de panne, avec un avertissement « lettres_a_relancer_du_jour : panne … » au journal de la base) ; `day_counts` gagne `lettres_a_relancer`, le même nombre que la famille « à relancer » de l'écran (`null` en cas de panne, les autres clés rendues). |
| 67 | `20261117540000_devis_apres_ne_pas_relancer` | Un devis dont la relance a été écartée et sans nouvelle date ne réclame plus rien (ni « Donnez une suite », ni « Pas de date de relance ») ; un devis est « suivi » si sa date de relance est arrivée ou si une relance à valider l'attend. |
| 68 | `20261117550000_devis_rappel_un_mois` | « Ne pas relancer » en une seule fois (`relance_ecarter` : l'écart et la date effacée ensemble) ; la trace de l'écart (`follow_ups.ecartee_le`, `ecartee_par` : « patron » ou « office ») ; la garde `follow_ups_reprise_garde` (la tâche du matin ne fait pas revenir un non du patron) ; **le rappel unique d'un devis un mois après « Ne pas relancer »** (`rappel_devis` dans `day_gestures`, `g_rappel_devis` dans `day_counts`) ; « Le laisser » (`devis_laisser`, `devis_annuler_laisser`, `quotes.laisse_le`, `laisse_par` ; un renvoi le lève) ; plus de geste « suivi » pour une lettre. `day_counts` : 44 clés sans entreprise, 45 avec (ramenées à 17 et 18 par la ligne 70). |
| 69 | `20261117555000_vitesse_du_rail` | **Vitesse** : `chantiers_rail_partiel` et `day_gestures` redéfinies, mêmes résultats (prouvé octet pour octet), plus vite ; aucune table, aucune donnée. |
| 70 | `20261117556000_day_counts_allege` | **Vitesse** : `day_counts` ne rend plus que les **17 clés** que la v4 lit (**18** avec une entreprise : « toutes ») ; les 27 autres n'étaient plus affichées (le code est aligné ; une clé absente se lit 0). |
| 71 | `20261117557000_notes_en_table` | **Vitesse** : la table `notes_des_paires` (la note sur 5 et sa raison de chaque paire avis–entreprise), remplie par la migration (13 400 paires en production, 3,8 s) et tenue à jour par onze déclencheurs ; `notes_par_entreprise` lit la table ; la vue de référence `notes_par_entreprise_calcul` ; `notes_recalculer` ; `notes_verifier()` (clé de service : compte les écarts, répare, rend `{"ecarts", "repare", "paires"}`). |
| 72 | `20261117560000_menage_ancien_tri` | **Après le code, seulement** (B4 point 5, F) : retire `decide_liasse`, `undo_liasse`, `tri_visas_du_jour`, `tri_mettre_de_cote`, la vue `tri_par_entreprise`, et, **élargi**, `tri_gestes_du_jour` et la vue `triage_classee` ; ferme les écritures directes dans `project_triage` et `triage_visas` (la lecture reste) ; aucune donnée supprimée. |

   Les numéros des migrations s'écrivent **en entier** : « 200000 » désigne deux migrations différentes (`20261116200000` et `20261117200000`). **Jamais `pnpm supabase db push --include-all`** (note `20261117400000`) : une migration plus ancienne passée après `20261117400000` écraserait des refus lisibles sans que sa garde la voie.

4. Si `db push` s'arrête sur une erreur : **ne pas publier le code**. Vérifié avec la CLI 2.122.0 : chaque fichier passe dans sa propre transaction ; le fichier fautif est annulé en entier (le message dit « At statement: N »), les précédents restent inscrits, les suivants ne partent pas. La CLI demande « Do you want to push these migrations? [Y/n] » avant d'appliquer (répondre, ou `--yes`) ; `pnpm supabase db push --linked --dry-run` liste les 64 sans rien écrire ; sans `--include-all`, elle refuse si la base en ligne a une version absente du dossier (`DbPushMissingLocalError`). Lire `pnpm supabase migration list --linked`, puis soit corriger et repousser, soit défaire celles qui sont passées (D), dans l'ordre inverse, et fermer la pause sur la v3.5.1. Tant que la base est à moitié migrée, la pause reste ouverte (aucun envoi, aucune suppression). Deux arrêts prévus par les migrations elles-mêmes, sans rien écrire : **la garde de `20261117400000`** (« régénérez-la » : une des 31 fonctions diffère de son empreinte, par exemple une autre version de Postgres ; la corriger sur une copie de la même version, `node scripts/refus-lisibles.mjs`, relire, retester, puis repousser) et **`20261117430000`** si deux devis partagent un dossier de plans (A5 point 10).
5. Dans **SQL Editor** : `notify pgrst, 'reload schema';` (des signatures changent : sans rechargement, l'API ne trouve plus `tri_decider`, `chantiers_page`, `recherche_generale`, `reserver_envoi_devis`, `tour_du_jour`).
6. `analyze;` (sans danger ; utile après la réécriture de `projects` et `project_analyses` par la migration 1 ; la note `20261116190000` le juge inutile, le plan l'inscrit : on le passe).
7. Avant de publier le code, en lecture seule (`recapitulatif-base-v4.md`) :

   ```sql
   -- les 71 premières : 111, la dernière 20261117557000 (112 et 20261117560000 seulement après B4 point 5)
   select max(version), count(*) from supabase_migrations.schema_migrations;
   -- refuser en place
   select to_regprocedure('public.refuser(text,text,integer)');
   -- 20261117460000, forme complète (tri_decision_de existe maintenant) : relances à valider d'un envoi gagné, perdu ou écarté → 0 ligne
   select f.id, f.draft_id, d.outcome from public.follow_ups f join public.offer_drafts d on d.id = f.draft_id
   where f.status = 'a_valider' and (d.outcome in ('gagne', 'perdu')
     or exists (select 1 from public.tri_decision_de(d.project_id, d.company_id) t where t.decision = 'ecarter'));
   ```

   On attend `20261117557000` et 111 ; une valeur non nulle ; 0 ligne. Une ligne dans le dernier : s'arrêter et la montrer (retirer ces relances est un geste à décider, la migration ne le fait pas).

**Contraintes d'ordre entre la base et le code** (des notes) :
- **les 71 premières migrations d'abord, en un seul `db push` (B3 point 3), puis le code aussitôt ; aucun envoi de devis ni suppression d'entreprise entre les deux** (notes `20261117200000` à `20261117260000`). Ce que fait la v3.5.1 sur la base migrée : « un envoi de devis : `src/quotes/send.ts` envoie l'e-mail avant d'enregistrer l'envoi. Un devis avec un prix à confirmer, ou signé puis modifié, part chez le client avec un lien neuf, puis la base refuse l'enregistrement (YZ012 / YZ010) : le client reçoit un lien mort » ; « la suppression d'une entreprise : la 3.5.1 efface d'abord les documents et le logo, puis la base refuse (YZ016) sans que l'erreur soit lue : les fichiers sont perdus, l'entreprise reste » ; et `20261117110000` seule : « un membre qui clique « Supprimer » perdrait ces fichiers et l'entreprise resterait (0 ligne supprimée, sans message d'erreur) » (aucun membre en production le 17.11.2026, mais la règle tient) ;
- **ce que dit le récapitulatif de la base, vérifié contre les notes** : « le code en ligne (3.5.1) ne lit ni `tour_du_jour`, ni `chantiers_page`, ni `lettres_et_offres`, ni `rouvrir_question`, ni `signe_ht` » — **vrai pour les lectures neuves**, mais la v3.5.1 lit aussi des fonctions que la v4 change, d'où la pause. Les exceptions : les migrations des lettres `20261116130000`, `160000`, `190000` et surtout `220000` font mentir ou bloquer l'ancien écran des lettres (avec les cartes d'aujourd'hui, aucune lettre ne pourrait partir depuis la v3.5.1 ; `compatibilite-ancien-code.md`) ; les migrations du Tri (`20261115150000` et suivantes) changent les décisions sous l'ancien code ; `20261117440000` et `480000` changent les nombres de `won_wall`, `outcome_stats`, `outcome_top`, `day_stakes`, `day_gestures`, `day_counts` (mêmes signatures, nombres plus justes) ; `20261117460000` et `490000` refusent les relances de la v3.5.1 après un résultat ou un écart (voulu : rien ne part) ; `20261117400000` rend `undo_liasse` (« visa introuvable ») en 404 au lieu de 500, même code et même phrase ; `20261117300000` garde l'ancienne `map_points` pour la v3.5.1 ;
- **`20261117110000` ne part qu'avec le code qui réserve la suppression d'une entreprise aux administrateurs** : il est dans `refonte-v4` (`supprimerEntreprise` refuse un membre avant toute écriture, bouton caché aux membres) ;
- **jamais le code seul** : sans `20261116210000`, tout chiffrage répond « Enregistrement impossible » ; sans `20261116200000`, l'export Word n'est pas noté et la réécriture au « Garder » échoue ; sans `20261117200000` et `210000`, les pages du devis, la page du client et le PDF échouent (colonnes inconnues) ; `20261116250000` retire `dossier_series.choisie`, que le code d'avant lit. Ce que les relecteurs ont demandé d'écrire si le code de la v4 partait avant une migration (par exemple après un `db push` arrêté et publié quand même, ce qui est interdit) : avant `20261117470000`, l'accueil n'a pas de bouton « Faire le tour » et `/tour` dit « n'a pas pu être préparé » ; avant `20261117500000`, « Annuler » de l'écart groupé du tour annule bien mais affiche « Annulation impossible : réponse incomplète » ; avant `20261117450000`, « Annuler » sur « Question traitée » ne rouvre rien et dit « Annulation impossible : la réouverture n'est pas encore possible pendant la mise à jour. La question reste traitée, réessayez dans un instant. » ; avant `20261117430000`, un second appui sur les mêmes plans n'est arrêté que par le code ;
- **les « avec le code » des notes récentes** (`20261117470000` : « avec le code du tour » ; `410000`, `430000`, `450000`, `460000` : « avant le code ou avec lui ») visent les branches de travail de la v4 : ici, tout part dans le même `db push`, avant le code ;
- **`20261117400000` après toutes les autres jusqu'à `20261117350000`** : sa garde compare les 31 fonctions à leur empreinte ; `db push` les applique dans l'ordre des versions : c'est tenu ;
- **peuvent précéder le code sans effet pour le code d'avant** (ce qui compte si `db push` s'arrête au milieu) : `20261115270000`, `280000`, `290000`, `20261116100000`, `110000`, `120000`, `140000`, `150000`, `170000`, `180000`, `210000`, `230000`, `240000`, `260000`, `20261117100000`, `300000`, `310000`, `320000`, `330000`, `340000`, `350000`, `400000`, `410000`, `420000`, `430000`, `440000`, `450000`, `480000`, `500000`, `510000`, `520000`, `530000`, `540000`, `550000` (voir le point suivant), `555000` et `557000` (la v3.5.1 ne lit ni le rail ni les notes) ; `556000` lui montre des zéros (accepté, point suivant) ;
- `20261115100000` ne se défait jamais tant que le code de la v4.0 est en ligne (il lit `companies.short_name` sur chaque page) ;
- **le code de la v4 et les migrations `20261117520000` à `550000` partent ensemble** : le code appelle `lettres_et_offres_comptes`, `lettres_a_relancer_du_jour`, `relance_ecarter`, `devis_laisser`, `devis_annuler_laisser` et lit `g_rappel_devis` ; sans elles, le mot du matin retombe sur les relances préparées, « Ne pas relancer » et « Le laisser » échouent (fonctions absentes). **Ce que la v3.5.1 supporterait de ce groupe**, si elle tournait quelques instants contre la base migrée (lu dans `main` = `3d63606`) : `520000` (elle n'appelle pas ces lectures) et `530000` (une clé de plus dans `day_counts`, qu'elle ignore) : rien ; `540000` : seuls des nombres de son accueil changent ; `550000` : elle ignore la sorte nouvelle `rappel_devis` de `day_gestures` (son `switch` saute une sorte inconnue), son accueil ne montre plus le « suivi » d'une lettre, et ses écarts de relance s'écrivent directement (tracés « office », pas « patron » : ils ne comptent pas pour le rappel d'un mois) ; aucune relance ni aucun devis en production le 18.11.2026 : sans effet réel ;
- **le lot de vitesse (`20261117555000`, `556000`, `557000`) part dans la première poussée, avant le code** (décision de l'orchestrateur, 18.11.2026). **Ce que la v3.5.1 afficherait pendant la bascule**, si quelqu'un l'ouvrait : `day_counts` ne rend plus que 17 clés, et elle lit une clé absente comme 0, sans erreur ni plantage : des **zéros** dans le Tri (la pile du jour, la réserve, les liasses, les appels d'offres qui ferment, les manqués d'hier, les décisions du jour), dans « À valider » (les relances préparées, les trous de fiche), dans « ce que vous avez fait aujourd'hui » (les messages, devis et relances envoyés), les lettres bloquées et les entreprises incomplètes. **Accepté** : un seul compte, qui ne s'en sert pas pendant la bascule ; aucune donnée touchée. **Si la publication du code devait être repoussée après les migrations** : la migration de ménage n'est pas appliquée, et l'on défait, avec la v3.5.1 toujours en ligne, `20261117557000`, `556000`, `555000` (leurs scripts, dans cet ordre, D) : la v3.5.1 retrouve tous ses nombres ;
- **`20261117557000` et la collecte** : pendant son remplissage (3,8 s en production, 13 400 paires), les écritures sur les avis, les analyses et les entreprises attendent la fin de la migration, sans échouer : **la collecte ne doit pas tourner** (B0 point 2) ;
- **`20261117560000` (le ménage de l'ancien Tri) ne part qu'après** que le nouveau code est en ligne et vérifié, précédée de la recherche de sa note (F) : la v3.5.1 appelle `decide_liasse` et `undo_liasse` et écrit `project_triage` directement ; contre la base qu'elle laisse, l'ancien Tri tomberait en erreur. C'est la seule exception à « la base d'abord » ;
- **ce qu'il faut couper pendant la bascule** : la v3.5.1 n'a pas d'interrupteur pour sa chaîne du matin (`daily` 5 h, `daily-drafts` 5 h 45, `daily-followups` 6 h 15, `daily-architects` 6 h 30, `daily-digest` 6 h 45, UTC) ; l'interrupteur « Collecte automatique chaque matin » n'existe qu'avec le code de la v4. Rien ne la coupe sans code : **choisir le moment hors de 5 h à 7 h UTC** et vérifier qu'aucune tâche n'est en cours (A5 point 11). Une fois la v4 publiée, ses tâches obéissent à l'interrupteur des Réglages.

**La règle des notes gardées en table** (depuis `20261117557000` ; aussi dans `CLAUDE.md`) :
- toute migration qui change une fonction de note (`note_*`), un référentiel de note (`note_metiers`, `note_familles`, `note_exclusions`, `note_codes_larges`, `note_lots_larges`) ou `lots_cfc_of` **finit par `select public.notes_recalculer(null, null);`** (environ 4 s en production, dans sa transaction) ;
- un import ou une réanalyse en masse se fait **par lots courts, chacun dans sa transaction** (jamais une seule transaction longue : elle tiendrait le verrou du recalcul, et une fiche enregistrée pendant ce temps échouerait après 8 s) ; `pnpm reanalyze:prod` écrit déjà ainsi ;
- un script qui écrit avec les déclencheurs coupés (`session_replication_role = replica`, `disable trigger`) sur les avis, les analyses ou les entreprises **finit par le même recalcul**.
- Le contrôle : « la table = le calcul » (C1 point 2, G point 22) ; `notes_verifier()` le fait et répare seul.

**B4. Le code**
1. Avant la pause : Netlify, **Deploys → Stop auto publishing**.
2. Toujours avant la pause, après le « mets en ligne » du patron, depuis `main` à jour : `git merge --ff-only refonte-v4`, puis `git push origin main`. Netlify construit sans publier. **Noter le commit exact** (`git rev-parse HEAD`) : c'est « le commit de la version à publier » de B3 point 3 et de B4 points 4 et 5. L'étiquette se pose ensuite, avec l'accord du patron (`git tag v4.0 <commit>`, `git push origin v4.0`) ; aucune commande de la bascule n'en dépend. On attend un build vert, « Next.js 16.4.6 » dans le journal, aucun arrêt de sécurité. La construction ne lit pas la base (B2 point 2) : si, contre toute attente, elle échouait sur une lecture de la base, attendre B3 et la relancer (**Trigger deploy**). **Tant que ce déploiement n'est pas publié, ne pas rallumer la publication automatique** : elle publierait le code de la v4.0 sur la base d'avant.
3. Sur l'adresse propre de ce déploiement (`https://<identifiant>--yzoxcommand.netlify.app`, dans **Deploys**), repasser le premier `curl` de B2 point 3 : 200 sans `x-robots-tag` (la règle est vérifiée en local : un hôte `<identifiant>--yzoxcommand.netlify.app` sert l'application quand `SITE_NAME` vaut `yzoxcommand` ; ce que Netlify transmet vraiment se voit le jour venu, G ; un 404 : voir `SITE_NAME`, B6). Ne pas s'y connecter.
4. Aussitôt après B3 : **Deploys**, le déploiement du commit de la version à publier (celui de B4 point 2, le même qu'en B3 point 3), **Publish deploy** ; puis **Start auto publishing**.
5. **La migration de ménage, `20261117560000_menage_ancien_tri`**, la seule qui part **après** le code : une fois le code de la v4 publié et C1 bon. D'abord la recherche de sa note sur le commit exactement en ligne (F) : rien ne doit sortir. Puis, depuis la même copie, sur le même commit, avec le fichier remis à sa place (`git status` : rien à commiter) : `pnpm supabase db push --linked --dry-run` (**lire la liste : la seule `20261117560000`** ; sinon, s'arrêter), `pnpm supabase db push --linked` (répondre Y ; `--yes` sans terminal), `notify pgrst, 'reload schema';`, et ses contrôles (F). Sans elle, la v4 marche (elle n'appelle plus rien de ce qui part) : si le moindre doute, elle attend une mise à jour suivante. À la fin, remettre la copie sur `main` (`git switch main`).

**B5. L'essai des refus de la base** (`20261117400000`, `refus-de-la-base.md`), aussitôt après la publication, sans rien écrire, avec la session du patron : appeler `tri_annuler_geste` avec un identifiant qui n'existe pas. Depuis le Mac (le mot de passe se tape sans s'afficher, et ne reste ni dans l'historique ni dans un fichier ; le jeton ne se copie dans aucun rapport) :

```bash
read -r -p "Project URL de Supabase : " URL
read -r -p "Clé publishable : " CLE
read -r -p "E-mail : " EMAIL
read -r -s -p "Mot de passe : " MDP; echo
JETON=$(EMAIL="$EMAIL" MDP="$MDP" node -e 'process.stdout.write(JSON.stringify({email:process.env.EMAIL,password:process.env.MDP}))' \
  | curl -s "$URL/auth/v1/token?grant_type=password" -H "apikey: $CLE" -H "Content-Type: application/json" --data-binary @- \
  | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>process.stdout.write(JSON.parse(d).access_token||""))')
unset MDP
curl -s -w '\n%{http_code}\n' "$URL/rest/v1/rpc/tri_annuler_geste" -H "apikey: $CLE" -H "Authorization: Bearer $JETON" \
  -H "Content-Type: application/json" -d '{"p_geste":"00000000-0000-4000-8000-0000000000ff"}'
unset JETON
```

On attend **404** et `{"code":"P0002",…,"message":"rien à annuler : ce geste est déjà défait ou remplacé"}` (le même résultat que par la pile locale, note `20261117400000`) : la correction est en place. `500` et « Something went wrong » : la migration n'est pas en place, et la plateforme a le défaut ; `500` et ce JSON : pas en place, sans le défaut. Dans les deux cas, regarder `migration list` : rien de cassé (les gestes marchent, seule la phrase d'un refus se perd), le dire à l'agent de la base. Une réponse vide ou 401 : la connexion a échoué (refaire les trois `read`). L'essai n'écrit rien : l'identifiant n'existe pas, le refus tombe avant toute écriture.

**B6. Les variables d'environnement** (Netlify, **Site configuration → Environment variables** ; une variable changée demande un nouveau déploiement)

| Variable | Changement |
|---|---|
| `APP_URL` | **Indispensable** : l'adresse de l'application, `https://yzoxcommand.netlify.app` (l'adresse publique, exactement). Elle ferme le domaine des devis de chaque entreprise à tout sauf aux liens de devis. Sans elle, l'application reste ouverte sur tous les hôtes (l'équipe n'est pas enfermée dehors), mais aucun lien ne part avec le domaine d'une entreprise, aucun domaine ne se vérifie, et le domaine des devis d'une entreprise montrerait la page de connexion de l'outil (avec `vers`) : **elle est obligatoire**. Sans elle et sans `JOB_SECRET`, les tâches de fond ne partent pas en arrière-plan. À vérifier sur Netlify qu'elle est déjà réglée ainsi (la v3.x la demandait déjà ; G). Elle ne passe à `erigo.ch` qu'en B10. |
| `APP_HOSTS` | Nouvelle, facultative : d'autres adresses de l'application, séparées par des virgules, **jamais un domaine d'entreprise**. À laisser vide ; y mettre `www.` de l'adresse de l'application seulement si elle doit servir l'application. |
| `SITE_NAME` | Fournie par Netlify (le nom du site, ses aperçus `*--<nom>.netlify.app`) : rien à régler. Sans elle à l'exécution, `<nom>.netlify.app`, les aperçus et l'adresse propre d'un déploiement ne sont plus reconnus comme l'application (seuls `APP_URL` et `APP_HOSTS` comptent) ; une copie figée au build (`BUILD_SITE_NAME`) couvre ce cas. **Si l'aperçu ou l'adresse propre du déploiement rendent 404 sur `/login`** (B2 point 3, B4 point 3), `SITE_NAME` n'est pas lue au démarrage : mettre l'adresse en cause dans `APP_HOSTS`, puis redéployer. |
| `REPONSES_AUX_CLIENTS` | Nouvelle : `1` (décision du patron) allume la réponse par e-mail à la question d'un client sur son devis ; elle part de la boîte d'envoi de l'entreprise, après le geste et sa confirmation. **La poser avec la portée Functions (et Runtime), pas seulement Builds** : les actions serveur de Next tournent comme des fonctions Netlify ; elle vaut aussi pour `netlify/functions/*` (aucune n'envoie de réponse aujourd'hui). Le patron la pose lui-même, jamais dans le dépôt. Absente, vide ou autre valeur : rien ne part, la réponse est gardée et l'écran le dit. Pour l'éteindre : retirer la variable (ou la mettre à `0`), puis redéployer. L'essai prévu avant de l'allumer (`lot-5-finitions-code.md` : un aperçu, `REPONSES_AUX_CLIENTS=1` pour « Deploy previews » seulement, un devis « [Essai] » dont l'e-mail du client est une boîte de l'équipe, une question, une réponse, « Annuler » refusé, puis tout supprimé) **écrit dans la base de production** (un aperçu lit la même base) et son devis, envoyé par un lien, ne se supprime plus ensuite (`20261117250000`) : **décidé avec le patron : pas d'essai sur un aperçu** ; sa première vraie réponse sert de contrôle (A1). |
| `COLLECTE_CONTACT` | Nouvelle, facultative : le contact ajouté au nom sous lequel les collectes se présentent aux sites (« Erigo/0.1 (veille interne ; contact : … ) ») ; par ex. `info@erigo.ch` une fois la boîte créée. Sans accent, sans parenthèse, 120 caractères au plus (sinon ignorée). |
| `VAPID_SUBJECT` | `mailto:info@erigo.ch` si la boîte existe (ne change pas les abonnements). |
| `ENCRYPTION_KEY` | **Déjà réglée en production : ne jamais la changer ni la retirer.** Elle chiffre les mots de passe d'envoi (sans elle : « ENCRYPTION_KEY manquante ou invalide ») et sert à l'empreinte des preuves de signature (sans elle, l'empreinte retombe sur un SHA-256 simple, plus comparable aux anciennes) ; la v4.0 s'en sert aussi pour vérifier les domaines des devis (sans elle, `/verification-adresse-devis` répond vide, en 404) et pour garder chiffré le jeton des relances de devis. |
| `ANALYSIS_MODEL` | **À vérifier sur Netlify avant la bascule : `claude-haiku-5-5`.** Absente, le modèle par défaut est `claude-opus-5-5`, bien plus cher. Elle commande le tri par l'IA de chaque avis collecté : la collecte du matin (`daily`, jusqu'à 600 avis par collecte) et toute relecture des analyses (C2 point 12) ; c'est le plus gros poste de coût. |
| `DOSSIER_MODEL` | À vérifier sur Netlify : absente, `claude-opus-5-5`. Elle commande la lecture d'un dossier d'appel d'offres déposé (un geste du patron, pas une tâche planifiée). Opus est le défaut voulu : n'en changer qu'avec le patron. |
| `QUOTE_MODEL` | À vérifier sur Netlify : absente, `claude-opus-5-5`. Elle commande la lecture des plans d'un devis (« Partir des plans », une lecture et un coût par entreprise, A4). Même consigne. |

Comparaison des `process.env` (et des `env.X` lus par une fonction qui reçoit `process.env`) dans `src`, `netlify`, `scripts` et `next.config.ts` entre `main` et `refonte-v4` : **aucune variable disparue** ; nouvelles : `APP_HOSTS`, `SITE_NAME`, `COLLECTE_CONTACT` (ci-dessus), `REPONSES_AUX_CLIENTS` (lue par `src/quotes/reponses.ts`, `reponsesOuvertes`), et des noms qui ne se règlent pas sur Netlify : `BUILD_APP_URL`, `BUILD_APP_HOSTS`, `BUILD_SITE_NAME` (copies figées au build par `next.config.ts`), `BASE_LOCALE` (un test en local), `BASE` et `CONTENEUR` (`scripts/refus-lisibles.mjs`, l'outil qui produit `20261117400000` sur une copie locale). Comparaison refaite le 18.11.2026 entre `main` et `refonte-v4` (`1196d075`) : la même liste qu'à `6d5bcce0`, aucune variable nouvelle depuis. **Lues aussi, inchangées depuis la v3.5.1, déjà réglées sur Netlify : à laisser telles quelles** (étape 3 de ce document) : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `ANTHROPIC_API_KEY`, `JOB_SECRET`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, et les réglages facultatifs `OFFER_MODEL`, `FOLLOWUP_MODEL`, `FOLLOWUP_DAYS`, `ARCHITECT_FINDER_MODEL`, `ESTIMATE_MODEL` (défauts dans le `README`). **Jamais sur Netlify** (essais et outils locaux) : `BASE`, `CONTENEUR`, `BASE_LOCALE`, `DEV_USER_EMAIL`, `DEV_USER_PASSWORD`, `GARDE_FOUS` ; `NODE_ENV` et les `BUILD_…` sont posés par la construction. Aucune valeur secrète n'est écrite dans ce document : le patron les saisit lui-même. **Ne pas régler `APP_URL` dans `.env.local`** : un `next start` local avec elle enferme dehors sur `localhost`.

**B7. Les tâches planifiées**
- `daily-drafts` (5 h 45 UTC) **disparaît** : plus de brouillons d'office ; une lettre se prépare au « Garder ». Rien à régler sur Netlify : la fonction supprimée disparaît au déploiement (vérifié : absente de `netlify/functions/`). Le `case "drafts"` qui reste dans `src/jobs/run.ts` ne fait rien et le dit (« Plus de lettres préparées d'office »), pour une tâche restée en file : normal.
- Les horaires sont dans les fonctions elles-mêmes (`netlify/functions/*.mts`, `export const config = { schedule }`), en UTC : `daily` 5 h, `daily-followups` 6 h 15, `daily-architects` 6 h 30, `daily-digest` 6 h 45 ; `jobs-background` tourne à la demande (tâches de fond, 15 minutes au plus, secret `JOB_SECRET`). `netlify.toml` n'en a aucun.
- **Appellent l'IA** (si `ANTHROPIC_API_KEY` est réglée) : `daily` (le tri des avis collectés, `ANALYSIS_MODEL`), `daily-followups` (la rédaction des relances, `FOLLOWUP_MODEL`), `daily-architects` (la recherche web des e-mails, `ARCHITECT_FINDER_MODEL`). `daily-digest` ne l'appelle pas. Les lettres, offres et devis rédigés par l'IA partent d'un geste (« Garder », « Préparer », lecture des plans), jamais d'une tâche planifiée.
- `daily` et `daily-architects` obéissent à l'interrupteur « Collecte automatique chaque matin » des Réglages (allumé par `20261115170000`) ; coupé, elles ne font rien et le disent.
- `daily-followups` (6 h 15) continue même interrupteur coupé et rattrape l'alerte d'une collecte du matin arrêtée en route.
- `daily-digest` (6 h 45) : collecte arrêtée, il ne parle que des rappels, et ne part pas s'il n'y en a aucun.
- Le rattrapage du matin passe en échec un devis resté « lecture en cours » sans lecture lancée (serveur arrêté pendant la préparation des plans) : « Préparation des plans interrompue avant la lecture », ses plans retirés ; rien n'est relancé tout seul (`lot-5-finitions-code.md`).
- La tâche du matin ne demande plus de relance à l'IA pour un envoi gagné, perdu ou écarté.

**B8. Fin de la pause** : après C1 (contrôles de la base et parcours court bons), le patron peut se servir de l'application.

**B9. Brancher le domaine des devis d'une entreprise** (après la mise en ligne, quand le patron a acheté un domaine ; un administrateur ; lot 10)
1. Chez l'hébergeur du domaine : un enregistrement CNAME `devis` vers `yzoxcommand.netlify.app`.
2. Netlify, **Domain management → Add a domain alias** : `devis.son-entreprise.ch`.
3. Attendre le cadenas sur `https://devis.son-entreprise.ch`.
4. **Avant « Vérifier »** (sinon des liens partent déjà avec ce domaine), l'essai des images (défaut M1 du relecteur) et de la connexion :

   ```bash
   curl -s -o /dev/null -w '%{http_code} %{content_type}\n' 'https://devis.son-entreprise.ch/.netlify/images?url=/icon-512.png'
   curl -s -o /dev/null -w '%{http_code} %{content_type}\n' 'https://devis.son-entreprise.ch/_next/image?url=%2Ficon-512.png&w=256&q=75'
   curl -s -o /dev/null -w '%{http_code} %{content_type}\n' 'https://devis.son-entreprise.ch/icon-512.png'
   curl -s -o /dev/null -w '%{http_code}\n' -H 'X-Forwarded-Host: yzoxcommand.netlify.app' https://devis.son-entreprise.ch/login
   ```

   On attend 404 ou la page neutre (`text/html`), ou un refus 400, **jamais `image/png`** (en local, le 17.11.2026, sur un hôte client : `/icon-512.png` 404, `/_next/image` 400 ; `/.netlify/images` n'existe que sur Netlify, G) ; et pour le dernier, 404 (la page neutre), jamais la connexion. Si l'icône sort : (a) une règle par domaine dans `netlify.toml` (`[[redirects]] from = "https://devis.son-entreprise.ch/.netlify/images" to = "/_lien-introuvable" status = 404 force = true`), puis refaire l'essai — elle risque de ne pas s'appliquer, Netlify garde la main sur `/.netlify/` ; (b) sinon, sortir les icônes de l'outil de `public/` vers des routes qui refusent un hôte client (la place des fichiers change : accord du patron).
5. Dans l'application, carte de l'entreprise, « Adresse des devis » : saisir `devis.son-entreprise.ch`, puis « Vérifier ». On attend « Branché : vos liens partent avec devis.son-entreprise.ch ».
6. À vérifier sur ce premier vrai domaine : Netlify transmet le même hôte public dans `Host` et `X-Forwarded-Host` (la vérification réussit) ; le filtre d'entrée tourne avant le serveur de fichiers de Netlify ; l'en-tête `Origin` laisse passer les actions serveur du client (signer, poser une question) sur le domaine de l'entreprise. **Pas de devis « [Essai] » envoyé en production** pour cela : un devis envoyé ne se supprime plus (`20261117250000`) ; le contrôle se fait sur le premier vrai devis que le patron envoie, ou par un essai qu'il demande et dont il accepte qu'il reste.

**Changer ou retirer un domaine** : garder l'ancien alias sur Netlify (pas de redirection), sinon les liens déjà envoyés avec lui ne marchent plus ; la base garde les anciens domaines vérifiés (`company_quote_domains_anciens`). Limite connue : la base ne garde pas le domaine utilisé sur chaque devis ; « partis avec ce domaine » = envoyés depuis sa date de vérification.

**B10. L'adresse `erigo.ch` pour l'application** (étape à part, plus tard ; décision du patron : garder l'adresse actuelle à la v4.0, A1)
1. Netlify, **Domain management → Add domain** : `erigo.ch` ; donner au patron les enregistrements que Netlify affiche, à saisir chez Infomaniak ; attendre le certificat.
2. Garder `yzoxcommand.netlify.app` **en service** (pas de redirection) : les liens de devis déjà envoyés doivent rester valables (A5 point 8, dernière requête).
3. Supabase, **Authentication → URL Configuration** : *Site URL* `https://erigo.ch` ; ajouter `https://erigo.ch/auth/confirm` aux *Redirect URLs*, garder l'ancienne.
4. `APP_URL` = `https://erigo.ch`, puis nouveau déploiement. Les entreprises sans domaine verront alors « erigo » dans leurs liens de devis : d'où la décision du patron.
5. L'équipe se reconnecte sur `erigo.ch`, réinstalle l'application et réactive les alertes sur chaque appareil.

#### C. Après

**C1. Contrôles, en lecture seule**
1. Les fonctions de la base, une signature chacune :

   ```sql
   select proname, count(*) from pg_proc where pronamespace = 'public'::regnamespace group by 1 having count(*) > 1;
   ```

   On attend **une seule ligne** : `map_points`, 2 (voulu : la nouvelle à côté de l'ancienne, `20261117300000`). Relevé sur la base locale à 112 migrations (18.11.2026), comme sur les copies du vérificateur : **178 fonctions et 7 vues** dans `public` après la migration de ménage ; **183 fonctions et 9 vues** entre les deux poussées (les 71 premières en place : la migration de ménage, élargie, retire cinq fonctions et deux vues) ; 72 déclencheurs avant comme après.

   ```sql
   select p.oid::regprocedure::text from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname in ('chantiers_page', 'chantiers_chiffres', 'tri_decider',
     'tri_annuler_geste', 'tri_annuler_gestes', 'tri_ecarter_mal_notes', 'tour_du_jour', 'tour_ensembles', 'refuser',
     'rouvrir_question', 'lettres_et_offres', 'reserver_envoi_devis', 'accept_quote_signed', 'recherche_generale',
     'day_counts', 'draft_readiness', 'serie_choisir')
   order by 1;
   ```

   On attend (vérifié le 17.11.2026 sur la base rejouée de zéro, caractère pour caractère) : `accept_quote_signed(uuid,integer,text,timestamp with time zone,text,text,numeric,text,bytea,numeric,jsonb,timestamp with time zone,timestamp with time zone,text,text,text)`, `chantiers_chiffres(uuid[],integer,timestamp with time zone)`, `chantiers_page(uuid[],text,integer,integer,integer,text,boolean,timestamp with time zone,text,text[],text,text)`, `day_counts(date,uuid)`, `draft_readiness(date,uuid)`, `lettres_et_offres(uuid[])`, `recherche_generale(text,integer,uuid[])`, `refuser(text,text,integer)`, `reserver_envoi_devis(uuid,integer,text,text,text,text,text,text,date,bytea,text,bytea,text,text,timestamp with time zone,timestamp with time zone,text)`, `rouvrir_question(uuid,timestamp with time zone)`, `serie_choisir(uuid,uuid,uuid)`, `tour_du_jour(uuid[],integer,integer,integer,integer)`, `tour_ensembles(uuid[],integer)`, `tri_annuler_geste(uuid)`, `tri_annuler_gestes(uuid[])`, `tri_decider(uuid,uuid[],text,text,text,date,boolean,boolean,jsonb)`, `tri_ecarter_mal_notes(uuid[],integer,integer,text)`.

2. Les contrôles des notes :

   ```sql
   select name, short_name from public.companies order by name;            -- Carrelage, Chauffage, Charpente, Menuiserie, Plâtrerie
   select daily_collect_enabled from public.app_settings;                  -- vrai
   select (select count(*) from public.project_triage),
          (select count(*) from public.project_company_triage where company_id is null);  -- égaux (juste après, avant tout geste)
   select etat from public.collecte_du_matin();                            -- pas_encore, faite ou arretee
   select count(*) from public.project_triage t where t.decision in ('ecarter','plus_tard') and exists (
     select 1 from public.companies c where c.is_active
       and not exists (select 1 from public.tri_decision_de(t.project_id, c.id)));  -- 0
   select count(*) from public.triage_ecarts_en_bloc;                      -- 0
   select to_regprocedure('public.tri_report_echu(uuid, text, date, boolean)') is null,
     to_regprocedure('public.tri_a_trier(uuid, uuid)') is not null;        -- vrai, vrai
   select count(*) from public.notes_par_entreprise
   where raison ~ 'Travaux voisins de votre métier|lus large que votre métier';  -- 0
   select count(*) from public.offer_drafts where depose_le is not null or ouverte_messagerie_le is not null;  -- 0
   select kind, status, count(*) from public.offer_drafts group by 1, 2;   -- comme en A5 point 9
   select coalesce(champ_fiche, '-'), count(*) from public.draft_holes() group by 1;  -- total = celui d'A5 point 9 + les crochets comptés en plus (A5 point 9)
   select count(*) from public.dossier_series_choix;                        -- 0
   select count(*), count(*) filter (where pdf is not null) from public.quote_envois;  -- une ligne par devis déjà envoyé (0, 0 le 17.11.2026)
   select count(*) || '|' || md5(string_agg(t::text, ',' order by t.id)) from public.price_items t;  -- la même valeur qu'avant la pause (A5 point 13)
   select (select count(*) from (select * from public.notes_des_paires except all select * from public.notes_par_entreprise_calcul) x) as en_trop,
          (select count(*) from (select * from public.notes_par_entreprise_calcul except all select * from public.notes_des_paires) y) as manquantes;  -- 0 et 0 (« la table = le calcul »)
   select count(*) from jsonb_object_keys(public.day_counts((now() at time zone 'Europe/Zurich')::date));  -- 17
   select count(*) from public.project_contacts where status = 'pret';     -- 1 (Ormont-Dessus, traité après la bascule, A1)
   select count(*) from public.follow_ups;                                  -- comme en A5 point 4 (0 le 17.11.2026)
   select count(*) from public.quotes where accepted_at is not null and next_action_on is not null;  -- 0
   select outcome_amount_origine, count(*) from public.quotes where outcome_amount is not null group by 1;  -- tout « avant »
   select count(*) from public.companies where quote_domain is not null;    -- 0
   ```

   La note du lot 248 (`20261115290000`) suppose la fiche déjà nommée « FS Sanitaire et Chauffage » ; sinon son contrôle ne rend rien, sans erreur.

3. L'API voit les nouvelles fonctions : Aujourd'hui et Chantiers s'ouvrent sans erreur. `day_counts` se vérifie **par l'API, avec une session de l'équipe** (dans **SQL Editor**, rôle `postgres` sans session, `lettres_a_relancer` vaut toujours 0) : **17 clés sans entreprise, 18 avec une entreprise** (« toutes » ; `lettres_a_relancer` et `g_rappel_devis` comprises ; `20261117556000`) ; `lettres_a_relancer` est un nombre, le même que la famille « à relancer » de « Vos lettres et offres » ; `null` voudrait dire une panne de la lecture (jamais 0 à la place), les autres clés restant rendues. Une erreur « fonction introuvable » (PGRST202) : refaire `notify pgrst, 'reload schema';`.
4. Le conseiller de sécurité de Supabase (**Advisors**) : avertissement attendu « Function Search Path Mutable » sur `content_holes` et `draft_holes` (voulu : droits de l'appelant, noms qualifiés). Tout autre nouvel avertissement : à regarder.
5. Le site : le numéro de build de `/login` **a changé** (B2 point 5) ; `/login` s'ouvre ; la feuille de style servie contient la police de la v4.0 :

   ```bash
   curl -s https://yzoxcommand.netlify.app/login | grep -o '/_next/static/[^"]*\.css' | sort -u
   curl -s https://yzoxcommand.netlify.app<chemin du css> | grep -c -i figtree
   curl -s -o /dev/null -w '%{http_code}\n' -D - https://yzoxcommand.netlify.app/login
   curl -s -o /dev/null -w '%{http_code}\n' -D - -H 'X-Forwarded-Host: x.exemple.ch' https://yzoxcommand.netlify.app/login
   ```

   On attend : au moins une feuille qui s'ouvre et nomme Figtree ; `/login` en 200 sans `x-robots-tag` ; avec l'hôte inventé, 404 et `x-robots-tag: noindex, nofollow`.
6. Un parcours court dans la nouvelle interface, téléphone et ordinateur, **sans rien envoyer, décider ni créer** :
   1. connexion ; **Aujourd'hui** : la phrase du matin, les cinq étapes, le bouton « Faire le tour » (avec son nombre) ;
   2. **le tour** : l'ouvrir, regarder la première carte et la carte des mal notés, puis « Quitter » (ni « Garder », ni « Oui, les écarter » : ce sont des décisions) ;
   3. **un chantier** : Chantiers, une liste, la page d'un chantier, ses notes par entreprise, « Qui contacter » ;
   4. **une lettre** : l'ouvrir seulement (ni « Envoyer », ni « Ouvrir dans ma messagerie », qui écrit une trace, ni « Garder », qui réécrit la lettre, ni « C'est signé ») ; « Vos lettres et offres » sur l'accueil ;
   5. **un devis sans plans** : Chantiers › Devis, « Nouveau devis », remplir l'écran **sans appuyer sur « Créer le devis »** (c'est ce geste qui crée le devis et met le client au carnet) ; un vrai devis seulement si le patron en a un à faire ;
   6. **la recherche** : Chercher, un architecte, une commune ; puis Réglages (l'interrupteur et les alertes visibles, sans y toucher) ;
   7. les raccourcis de l'icône (appui long) sur un téléphone où l'application vient d'être remise : « Faire le tour », « Nouveau devis », « Vos lettres et offres » ;
   8. **anciennes adresses**, connecté (sans compte, chacune mène d'abord à `/login`, puis au bon écran après la connexion) : `/tri` → Chantiers › Nouveau ; `/tri/courrier` → les lettres à imprimer ; `/a-valider` → « Vos lettres et offres » ; `/suivi` → le devis demandé (`?devis=`) ou Chantiers › Devis ; `/gagne/devis/<id>` → la page du devis signé ; `/gagne/envoi/<id>` → la lettre ou l'offre gagnée ; `/entreprises/<id>/devis` → Chantiers › Devis ; `/entreprises/<id>/devis/<devis>` → la page du devis ; `/devis/nouveau` → le nouveau devis ; `/entreprises/feuille` → la carte de l'entreprise ; `/projets` → Chantiers (ou Chercher avec `?q=`) ; `/projets/<id>` → la page du chantier ; `/projets/<id>/offre/<entreprise>` → la lettre ou l'offre. Règles : `src/lib/renvois.ts` (une page par ancienne adresse, après le filtre d'entrée). Seule `/projets/<id>/contact` (la lettre commune) garde son écran (F). Le 17.11.2026, sur `2d76476` en local, `/tri`, `/projets` et `/projets?q=…` étaient vérifiés ; les autres, devenues des renvois depuis, sont à revérifier sur l'ensemble final. `/manifest.webmanifest` : nom « Erigo », trois raccourcis (`/tour`, `/chantiers/devis/nouveau`, `/lettres-et-offres`).
7. La page d'un devis vue par le client : **ne pas ouvrir le lien d'un vrai client** (une visite compte une consultation et peut alerter l'équipe). Contrôler « Voir comme le client » dans l'application. La liste des contrôles de la page d'un vrai devis (lot 9, « donnée par l'auteur ») manque : à recopier ici quand elle sera retrouvée.
8. Le premier matin : dans **Table Editor → jobs**, la tâche `daily` (payload `matin`) finie sans erreur, puis `followups`, `architects`, `digest` ; aucune tâche `drafts` ; dans **Logs → Functions**, quatre fonctions planifiées (`daily`, `daily-followups`, `daily-architects`, `daily-digest`) ; l'alerte et le récapitulatif du matin donnent les mêmes nombres que l'écran.

**C2. Ce que le patron fait ensuite, dans l'ordre**
1. Ouvrir l'application une fois, sur le téléphone et l'ordinateur ; sur iPhone, retirer puis remettre l'icône sur l'écran d'accueil.
2. **Avant la collecte suivante**, cocher les métiers de trois fiches (Entreprises › fiche › Métiers) : Plâtrerie `271, 285, 227, 283.1, 283.2, 283.3, 283.5, 225.4` (sans « 283 ») ; Charpente `214, 224, 283.4` ; Carrelage `281.6, 282.4, 281.4, 282.2`. Sinon le bois va à la Plâtrerie, la Charpente n'a rien, Uniform perd les faux-plafonds.
3. Renommer les deux fiches s'il ne l'a pas fait (A3 point 6) ; relire ensuite le nom d'expéditeur, la signature, la présentation et le modèle de lettre, l'aperçu et le PDF du devis.
4. Saisir la carte de chaque entreprise (coordonnées, A3 point 4) et les cinq raisons sociales : c'est ce qui permet aux lettres de partir.
5. Les réglages d'envoi des e-mails (Infomaniak) de chaque entreprise (un administrateur).
6. Déposer les cinq logos et saisir les couleurs (A3 point 3) ; vérifier un devis (« Voir comme le client », PDF, Excel) et le Word d'une offre.
7. Les domaines des devis : les acheter s'il ne l'a pas fait, puis les brancher un par un (B9).
8. Réglages : l'interrupteur de la collecte (allumé), les alertes sur chaque appareil, le récapitulatif du matin.
9. Le lendemain matin : regarder la collecte (Aujourd'hui, la phrase du matin et « Nouveau ») et l'alerte.
10. Pully : écarter l'offre d'Uniform depuis la page du chantier (« Pas notre métier »).
11. Garder les chantiers des lettres qu'il veut reprendre (elles reviennent dans « Vos lettres et offres »).
12. La relecture des analyses en production, avec son accord au moment de la lancer (A1, A2 point 2), par l'orchestrateur, d'après `Yzox-Command-maquettes/relecture-ia/LISEZMOI.txt` : `controle-avant-prod.sql` sur la production (aucune ligne attendue) ; les listes recalculées sur la production avec les requêtes de `relecture-ia/requetes/` ; `pnpm reanalyze:prod` à blanc, puis `--ecrire --sauvegarde <dossier hors dépôt>`, jamais `--forcer`. Défaire : `--restaurer <sauvegarde.json>`, dans l'ordre inverse des écritures.

Ensuite : la vidéo de présentation de l'application (plan, point 2.8), seulement après cette mise en ligne.

#### D. Comment défaire

**Le retour simple, quand la base n'a pas bougé** : si un problème se voit avant B3 (construction rouge, essais de B2 point 3 ou B4 point 3 mauvais), rien n'est à défaire : ne rien publier ; Netlify sert toujours la v3.5.1 ; laisser la publication automatique arrêtée tant que `main` contient la v4.0 non publiée (ou ramener `main` à `v3.5.1` avec l'accord du patron). Plus tard, pour une version corrigée de la v4.0 sans migration nouvelle, le retour est le même qu'à la v3.5.1 : Netlify, **Deploys**, le déploiement précédent, **Publish deploy**.

**Défaire toute la v4.0** : d'abord le code, aussitôt la base, site en pause (la v3.5.1 sur la base de la v4.0 ne peut envoyer aucune lettre, laisse des liens de devis morts et perd les fichiers d'une entreprise supprimée : aucun envoi ni suppression entre les deux).
1. Ouvrir la pause.
2. **Si la migration de ménage est en place** (`20261117560000`), passer d'abord son script (ligne 1 de la table), **avec le code de la v4 encore en ligne** : la v3.5.1 a besoin des objets qu'il remet.
3. Republier la v3.5.1 : Netlify, **Deploys**, le dernier déploiement de la v3.5.1 (17.11.2026), **Publish deploy**.
4. Passer les autres scripts de `docs/defaire/` (à partir de la ligne 2) dans **SQL Editor**, chacun en entier, tel quel, en une seule exécution (aucune méta-commande psql ; la commande psql équivalente est écrite en tête de chaque fichier), dans cet ordre exact. **Sur la copie de la vraie base (répétitions du 18.11.2026, B2 point 6)** : les 72 scripts passent en 4,3 s (seconde répétition ; 69 en 5,2 s à la première) et ramènent exactement l'état de départ, schéma et données ; un second passage est refusé 72 fois sur 72 ; chacun se passe par `psql -v ON_ERROR_STOP=1 -f <script>` (sans `-1` : chaque script ouvre sa propre transaction), ou en entier dans **SQL Editor** ; **ce retour exact vaut pour l'état de départ** : si la v4 a servi entre-temps, ce qui a été écrit dans les tables et colonnes nouvelles se perd (colonne de droite), cas non essayé avec des données de la v4. **Ordre vérifié le 17.11.2026, pour les 64 premiers,** sur une copie jetable à 104 migrations : les 64 scripts passent un à un, dans cet ordre, sans refus ; le schéma revient exactement à celui des 40 migrations de la production, les données posées par les migrations aussi (entreprises, réglage, seaux de stockage), et réappliquer les 64 redonne le même schéma. Chacun refuse de tourner tant qu'une migration plus récente est en place ; une erreur annule tout ; chacun compte avant ce qu'il va perdre. **Ne jamais passer deux fois un script pour défaire.** Depuis `6d5bcce0`, les 64 scripts ont tous une garde qui arrête tout quand leur migration n'est pas en place (« … n'est pas en place : rien à défaire ») : elle a été ajoutée aux 16 scripts du 15.11 (lignes 57 à 72), qui, rejoués sur une base déjà défaite, recréaient trois anciennes fonctions ; et dans ceux de `20261117430000` et `20261117450000`, elle n'était qu'un avertissement et devient un arrêt. Lu dans les fichiers ; **à revérifier par le vérificateur sur l'ensemble final** (deuxième passe de chaque script sur une base défaite). Les ordres pour défaire écrits en tête de certains scripts du 15.11 sont partiels et périmés : l'ordre de cette table prime.

| Ordre | Script | Ce qui est perdu |
|---|---|---|
| 1 | `20261117560000_menage_ancien_tri.sql` | Rien (il remet les cinq objets, leurs droits et les écritures directes exactement comme avant). **Seulement si le code v3.5.1 revient** : la v4 n'en a pas besoin. Si la migration de ménage n'a pas encore été appliquée, sauter ce script (sa garde le dirait : « n'est pas en place »). |
| 2 | `20261117557000_notes_en_table.sql` | Rien (il remet la vue qui calcule la note et le rail de `20261117555000`, puis retire la table `notes_des_paires`, ses déclencheurs et ses fonctions). |
| 3 | `20261117556000_day_counts_allege.sql` | Rien (`day_counts` retrouve ses 44 clés). |
| 4 | `20261117555000_vitesse_du_rail.sql` | Rien (les deux définitions d'avant, mêmes résultats, plus lentes). |
| 5 | `20261117550000_devis_rappel_un_mois.sql` | **Les « Le laisser » posés et la date et l'auteur des écarts de relance** (les relances restent écartées). Avec le code d'avant (le code de la v4 appelle `relance_ecarter` et `devis_laisser`). |
| 6 | `20261117540000_devis_apres_ne_pas_relancer.sql` | Rien (deux lectures). |
| 7 | `20261117530000_lettres_a_relancer.sql` | Rien (des lectures ; `day_counts` perd `lettres_a_relancer`). Avec le code d'avant (celui qui ne lit pas cette clé). |
| 8 | `20261117520000_lettres_et_offres_pour_le_matin.sql` | Rien (des lectures). Après le script 4 (sa garde l'exige), avec le code d'avant (le code qui appelle `lettres_et_offres_comptes` recevrait une erreur). |
| 9 | `20261117510000_devis_en_preparation.sql` | Rien (une lecture). |
| 10 | `20261117500000_tour_relecture.sql` | Rien (des lectures ; la fenêtre du tour revient à 7 jours). |
| 11 | `20261117490000_renvoi_apres_resultat.sql` | Rien (un renvoi n'est plus arrêté que par le code). |
| 12 | `20261117480000_devis_gagne_l_emporte.sql` | Rien (une lecture). |
| 13 | `20261117470000_tour_les_bons_d_abord.sql` | Rien : les écarts faits depuis la carte groupée restent (des décisions « écarter » ordinaires, annulables une par une). **Avec le code d'avant** (le code de la v4 l'appelle). |
| 14 | `20261117460000_resultat_et_relances.sql` | Rien au moment de défaire ; **les relances retirées en usage ne reviennent pas** (la tâche du matin les repropose si elles sont encore dues ; un texte corrigé à la main est perdu). |
| 15 | `20261117450000_rouvrir_question.sql` | Rien (une fonction). **Avec le code d'avant** (le code de la v4 l'appelle). |
| 16 | `20261117440000_gains_comptes_une_fois.sql` | Rien (des lectures ; les gains se recomptent comme avant). |
| 17 | `20261117430000_plans_un_seul_devis.sql` | Rien (un index ; reste la vérification du code). |
| 18 | `20261117420000_tour_par_jour.sql` | Rien (deux lectures). |
| 19 | `20261117410000_question_en_attente.sql` | Rien (une règle de lecture : une relance échue redevient « à relancer » même si une question attend). |
| 20 | `20261117400000_refus_lisibles.sql` | Rien (les 31 définitions d'avant reprises telles quelles ; les refus accentués redeviennent illisibles si la plateforme a le défaut). |
| 21 | `20261117350000_tour_du_jour.sql` | Rien (une lecture). |
| 22 | `20261117340000_relecture_lot_4.sql` | Les formules et dates des lettres parties depuis, les impressions notées, les relances annulées d'office (supprimées), les versions des chiffrages, l'entreprise des séries ajoutées depuis une offre. |
| 23 | `20261117330000_relance_postale.sql` | Les relances par la poste, en préparation et postées (les dates de relance posées sur les lettres restent). |
| 24 | `20261117320000_commune_et_carte.sql` | Rien. |
| 25 | `20261117310000_bordereau_telecharge.sql` | Les dates et nombres de prix des bordereaux téléchargés. |
| 26 | `20261117300000_recherche_par_entreprise.sql` | Rien. |
| 27 | `20261117260000_devis_derniere_relecture.sql` | L'origine des montants finaux ; les dates de relance et les relances retirées des devis signés ne reviennent pas. |
| 28 | `20261117250000_devis_parti_garde.sql` | Rien (un devis envoyé, pas signé, redevient supprimable, son journal et ses PDF avec lui). |
| 29 | `20261117240000_devis_seconde_relecture.sql` | Rien. |
| 30 | `20261117230000_devis_relecture.sql` | Les signatures sur papier (**il s'arrête s'il y en a**, pour ne pas déverrouiller en silence), les PDF gardés dans le journal et ce qu'il gardait en plus ; il s'arrête aussi si un envoi réservé attend. |
| 31 | `20261117220000_devis_troisieme_vague.sql` | Les réponses préparées aux questions des clients, les raisons d'abandon ; **il s'arrête s'il reste des relances « à la demande »**. |
| 32 | `20261117210000_devis_carnet.sql` | Le carnet de clients, le rattachement des devis, ce que les devis avaient en propre (un devis avec un rabais garde un total qui le compte). |
| 33 | `20261117200000_devis_suretes.sql` | Le journal des envois, les envois réservés en attente (un e-mail peut-être parti sans être noté), le lien des copies ; **il s'arrête si un devis a une description vide** (devis sans plans). |
| 34 | `20261117120000_adresse_des_devis_admin.sql` | Rien. |
| 35 | `20261117110000_suppression_entreprise_admin.sql` | Rien (tout membre peut de nouveau supprimer une entreprise par l'API). |
| 36 | `20261117100000_adresse_des_devis.sql` | Les domaines des devis saisis, leurs dates de vérification, les anciens domaines (les noter avant : `select id, short_name, quote_domain, quote_domain_verified_at from companies where quote_domain is not null;` et `select * from company_quote_domains_anciens;`) ; les liens déjà envoyés sur le domaine d'une entreprise ne s'ouvrent plus. |
| 37 | `20261116260000_choix_serie_garde.sql` | Rien. |
| 38 | `20261116250000_serie_par_entreprise.sql` | Quand deux entreprises d'un chantier ont choisi des séries différentes, seul le choix le plus récent revient ; les dates de correction du destinataire. |
| 39 | `20261116240000_serie_avant_echec.sql` | Rien. |
| 40 | `20261116230000_echec_et_export.sql` | Rien. |
| 41 | `20261116220000_relecture_quatre.sql` | Les marques de réservation des chiffrages et les dates de choix des séries. |
| 42 | `20261116210000_bordereau_serie_et_reserve.sql` | Rien. |
| 43 | `20261116200000_relecture_trois.sql` | Les confirmations de bordereau et les dates d'export Word ; `truncate` rendu. |
| 44 | `20261116190000_relecture_deux.sql` | Rien. |
| 45 | `20261116180000_appel_et_basee_a.sql` | Rien. |
| 46 | `20261116170000_bordereau_garde.sql` | Les lignes de `dossier_series` (leurs fichiers restent sous `dossier-series/`, à supprimer par l'API de stockage) et la lecture des chiffrages faits par le nouveau code. |
| 47 | `20261116160000_tout_crochet_compte.sql` | Rien. |
| 48 | `20261116150000_corrections_de_la_relecture.sql` | Rien (les « Garder » d'un dépôt deviennent des « Garder » de l'entreprise). |
| 49 | `20261116140000_suivi_qui_dit_l_etape.sql` | Les « Personne n'a répondu » repassent « en attente ». |
| 50 | `20261116130000_carte_dans_la_lettre.sql` | Les civilités saisies et les traces des reports de la carte. |
| 51 | `20261116120000_lettres_et_offres.sql` | Rien. |
| 52 | `20261116110000_attestations_et_references.sql` | Les références rangées (les attestations restent). |
| 53 | `20261116100000_offre_deposee.sql` | Les dépôts notés et les traces « ouverte dans la messagerie ». |
| 54 | `20261115290000_bareme_et_raisons.sql` | Rien (le lot 248 revient à 5 pour le Chauffage). |
| 55 | `20261115280000_revenu_juste.sql` | Le journal des écarts en bloc (aucune décision). |
| 56 | `20261115270000_pour_les_ecrans.sql` | Rien. |
| 57 | `20261115260000_copies_protegees.sql` | Rien (les défauts corrigés reviennent, dont la boucle 40001). |
| 58 | `20261115250000_destinataire_par_canal.sql` | Rien (les lettres par courrier ou téléphone redeviennent « sans destinataire »). |
| 59 | `20261115240000_nouveaux_depuis.sql` | Rien. |
| 60 | `20261115230000_destinataire_de_la_lettre.sql` | Le canal et le destinataire écrits sur les lettres (l'e-mail reste). |
| 61 | `20261115220000_retrait_et_registre.sql` | Rien (les copies « recopie » redeviennent « entreprise »). |
| 62 | `20261115210000_raisons_en_clair.sql` | Rien. |
| 63 | `20261115200000_gestes_du_jour.sql` | Rien. |
| 64 | `20261115190000_tout_montrer.sql` | Rien (les écarts en bloc restent des écarts ordinaires). |
| 65 | `20261115180000_note_par_entreprise.sql` | Rien. |
| 66 | `20261115170000_collecte_du_matin.sql` | La position de l'interrupteur : la collecte du matin repart sans condition. |
| 67 | `20261115160000_nom_court_fs_chauffage.sql` | Rien. |
| 68 | `20261115150000_une_decision_par_entreprise.sql` | **Toutes les décisions prises pour une seule entreprise** ; `project_triage` garde le résumé. |
| 69 | `20261115140000_nom_court_fs_carrelage.sql` | Rien. |
| 70 | `20261115120000_pertinence_code_exact.sql` | Rien. |
| 71 | `20261115110000_lignes_du_rail.sql` | Rien. |
| 72 | `20261115100000_rail_des_chantiers.sql` | Les noms courts et le moyen d'envoi noté sur les lettres parties. |

5. `notify pgrst, 'reload schema';` (certains scripts le font déjà ; le refaire est sans danger), puis `pnpm supabase migration list --linked` : plus aucune migration de la v4.0.
6. La tâche `daily-drafts` revient d'elle-même avec le code de la v3.5.1 ; remettre les variables d'avant si elles ont changé (`REPONSES_AUX_CLIENTS` est sans effet sur la v3.5.1). Les types de la base (`src/lib/database.types.ts`) suivent le code : rien à faire.
7. Fermer la pause.

**Ce qui ne se défait pas une fois le code en ligne** : les e-mails partis (lettres, offres, devis, relances, réponses aux clients), les lettres postées, les devis remis, les signatures des clients et leur preuve, les PDF reçus par les clients, les liens envoyés avec le domaine d'une entreprise (ils ne s'ouvrent plus si l'on défait `20261117100000` avec le code), les alertes reçues. **Le point après lequel défaire n'est plus raisonnable** : dès que l'équipe a travaillé dans la v4.0 — une première décision pour une seule entreprise (perdue par le script 68), une offre déposée (53), une lettre par la poste ou par téléphone (60), une série déposée ou un chiffrage avec lecture (46), des références rangées (52), un devis envoyé par la v4.0 (son journal, 33), un client au carnet (32), un devis signé sur papier (30 s'arrête), une relance à la demande (31 s'arrête), un résultat noté ou un chantier écarté (leurs relances retirées ne reviennent pas, 14), une relance par la poste (23), un « Le laisser » ou un « Ne pas relancer » (leurs traces, 5). Avant ce point (juste après la mise en ligne, avant le premier geste), défaire ne perd rien de réel. Après, on corrige en avant. Défaire ne touche ni aux noms, ni aux logos, ni aux fiches saisies par le patron, ni aux analyses relues (elles ont leur propre `--restaurer`).

#### E. Ce qui manque ou se contredit dans les sources (à reprendre à la fin)

1. **La requête d'empreintes de la note `20261117400000`** : la note dit de la passer « juste après les migrations de la v4, avant elle », mais `db push` passe tout d'un coup. Retenu : la garde fait ce contrôle elle-même (vérifié le 17.11.2026 : elle passe sur une base rejouée de zéro depuis les 40 migrations de la production) ; la requête ne se passe que sur une répétition, jamais en production ; la répétition générale (B2 point 6) a confirmé que la garde passe sur les vraies données.
2. **Le récapitulatif de la base** (`recapitulatif-base-v4.md`) va maintenant jusqu'à la 109e migration ; il écrit « La version : 20261117560000 en dernier » parmi les contrôles d'après les migrations, alors que la 109e ne part qu'après le code : avant de publier, on attend `20261117557000` et 111 (B3 point 7).
3. **« Le code en ligne ne lit aucune des lectures nouvelles »** (récapitulatif) : vrai pour les lectures neuves, mais la v3.5.1 lit des fonctions que la v4 change ; les exceptions sont dans les contraintes d'ordre (B3).
4. **L'essai de `REPONSES_AUX_CLIENTS`** (`lot-5-finitions-code.md`) se fait sur un aperçu, qui lit la base de production, avec un devis « [Essai] » envoyé : il écrit en production, et le devis ne se supprime plus (`20261117250000`), contre « que du réel ». Même contradiction pour l'essai sur un vrai domaine (`adresse-par-entreprise.md`, point 7). Décidé : pas d'essai sur un aperçu (A1).
5. **Les devis en production** : les notes du devis disent « la 3.5 a des devis réels » ; la mesure du 17.11.2026 dit 0 devis. A5 point 8 suit la mesure (à refaire le jour venu).
6. **« L'adresse des travaux à part »** (après la mise en ligne, A1) : aucune note ne la décrit en détail. Les liens de l'e-mail du matin, eux, sont refaits (ménage) ; seuls leurs mots sont acceptés par le patron (A1).
7. **Le début des travaux d'une lettre ou d'une offre gagnée sans devis** : entré (`2d76476`) ; `/gagne/envoi/{id}` renvoie maintenant à la lettre ou l'offre gagnée (ménage). Levé.
8. **Pas de note de mise en ligne pour 15 migrations** (`20261115100000` à `20261115250000`) ; les notes `260000` à `290000` n'ont pas la date dans leur nom (elles valent pour `20261115260000` à `290000`).
9. **Ordres pour défaire périmés** dans les notes `20261116100000` à `130000` et dans le plan ; l'ordre complet est en D.
10. **Le texte du développeur sur les chiffrages en file** (plan, « rapport du tour 11, point 7 ») est introuvable ; A5 point 11 le remplace d'après le code.
11. **La liste des contrôles de la page d'un vrai devis** (lot 9, « donnée par l'auteur ») est introuvable.
12. **La pause** : rien n'existe dans le code ; la voie sans code ne vaut que pour un seul compte (B1).
13. **`APP_URL` en production** : sa valeur n'est lisible que sur Netlify (le patron) ; elle doit valoir exactement `https://yzoxcommand.netlify.app`.
14. **La construction sans publier** (B4) : levé, vérifié par le vérificateur le 18.11.2026 (construction réussie sans aucune variable) ; l'environnement de Netlify reste à voir le jour venu (G).
15. **`db push` qui échoue au milieu** : levé, vérifié avec la CLI 2.122.0 (B3 point 4).
16. **Sauvegardes** : aucune source ne dit comment sauvegarder la production avant (A6 le propose).
17. **`analyze`** : la note `20261116190000` le dit inutile, le plan l'inscrit ; B3 le garde (sans danger).
18. **« Garder l'ancienne adresse en redirection »** (plan, lot 9) contredit le lot 10 (« garder l'ancien alias ») ; B9 et B10 disent : en service, sans redirection.
19. **`compatibilite-ancien-code.md`** ne juge que `20261116100000` à `230000` ; pour le reste, les notes disent « peut partir avant le code » ou décrivent la v3.5.1 (devis, relances) ; rien pour les `20261115…`.
20. **Les en-têtes de sécurité** (plan, point 1) attendent le « mets en ligne » mais ne sont pas dans `refonte-v4` : après la mise en ligne (A1).
21. **La place du journal des envois** : la limite du forfait Supabase n'est écrite nulle part (A5 point 8).
22. **Ce document, ailleurs** : l'exemple `APP_URL` de l'étape 3 (« yzox-command », avec un trait d'union) n'est pas l'adresse réelle (`https://yzoxcommand.netlify.app`), et ne dit pas qu'elle devient indispensable ; l'étape 4 dit « Paramètres » (« Réglages » en v4.0) ; l'étape 3 ne cite pas les variables nouvelles (B6). Laissés tels quels : à reprendre quand la v4.0 sera en ligne (ménage, étape 9). Le tableau des variables du `README` a reçu `APP_HOSTS`, `SITE_NAME`, `REPONSES_AUX_CLIENTS` et `COLLECTE_CONTACT` (17.11.2026).
23. **Les scripts pour défaire du 15.11** : la garde contre une deuxième passe leur est ajoutée ; vérifié par le vérificateur le 18.11.2026 (69 refus sur 69 au second passage). Levé.
24. **Le coût « environ 40 fois plus »** d'`ANALYSIS_MODEL` absente (brouillon) n'est vérifiable nulle part : B6 dit seulement que le défaut est Opus 5.5, bien plus cher que Haiku 5.5.
25. **`db push` sans la dernière migration** : aucune source ne le décrivait ; la procédure de B3 point 3 a été essayée telle quelle par le vérificateur le 18.11.2026 (68, puis 1). Levé. La note de `20261117560000` s'appuie sur une branche de travail (`menage-base`) pour sa troisième preuve : F s'appuie sur les types du commit publié.
26. **`tri_gestes_du_jour` et `triage_classee`** : plus lues par la v4 depuis le lot de vitesse ; la migration de ménage, élargie, les retire (F). Levé.
27. **Les anciennes adresses** : vérifiées en local sur `2d76476` pour `/tri`, `/projets` et `/projets?q=…` ; les autres, devenues des renvois depuis, sont à revérifier sur l'ensemble final (C1 point 6.8, G).
28. **Le geste « Le client a accepté ce devis »** : décidé « juste après » la mise en ligne (A1), pas construit. **Les deux lignes nouvelles du mot du matin** : acceptées (A1), en cours sur la branche `mots-du-matin`, pas encore dans la version commune.

#### F. Le ménage

**Le ménage est fini** : le code (étapes 1 à 9 de `Yzox-Command-maquettes/lot-8-menage/inventaire-3.md`) et la base (`20261117560000_menage_ancien_tri`, ci-dessous), dans `1196d075`. La migration de ménage part **en dernier, après le code de la v4, et seulement avec le « mets en ligne »**.

**Ce qui est parti** :
- les anciens écrans : chaque ancienne adresse est devenue une page qui ne fait que renvoyer au nouvel écran, **après le filtre d'entrée** (`src/proxy.ts`), selon les règles de `src/lib/renvois.ts` : `/tri`, `/tri/courrier`, `/a-valider`, `/suivi`, `/projets`, `/projets/{id}`, `/projets/{id}/offre/{entreprise}`, `/gagne/devis/{id}`, `/gagne/envoi/{id}`, `/entreprises/{id}/devis`, `/entreprises/{id}/devis/{devis}`, `/devis/nouveau`, `/entreprises/feuille` (où chacune mène : C1 point 6.8). Une ancienne adresse mène toujours quelque part, même avec un identifiant inconnu ou abîmé (jamais une erreur) : les e-mails du matin déjà envoyés, les alertes reçues et le calendrier abonné en ont ;
- **plus aucun renvoi dans `next.config.ts`** : ceux-là passaient avant le filtre d'entrée, donc aussi sur l'adresse des devis d'un client, où ils auraient montré l'outil. Sur l'adresse des devis d'un client, une ancienne adresse de l'outil rend la page neutre (G) ;
- les pièces mortes, l'ancien kit (seul reste ce que lit l'espace client), les jetons inutiles de `globals.css` (le bloc `.vitrine` figé, inchangé), les anciens mots ; les liens de l'e-mail et de l'alerte du matin vers les nouveaux écrans (leurs mots : acceptés, A1) ; `docs/design.md` et le plan.

**Ce qui reste exprès** : **la lettre commune**, `/projets/{id}/contact`, et son écran. La nouvelle interface n'en a pas ; la seule en production est celle d'**Ormont-Dessus** (VD), « prête » depuis le 06.11.2026, que **le patron traitera lui-même après la bascule** (« Je la traiterai après », A1), depuis Chantiers › Gardé. Une fois traitée, plus aucun message commun ne reste ouvert ; l'écran pourra devenir un renvoi vers la page du chantier dans une version suivante.

**La migration de ménage de la base : `20261117560000_menage_ancien_tri`** (note `20261117560000-note_deploiement.md`, script `docs/defaire/20261117560000_menage_ancien_tri.sql`) :
- **Ce qu'elle fait** : retire `decide_liasse(text, uuid[], date)`, `undo_liasse(uuid)`, `tri_visas_du_jour(date, uuid)`, `tri_mettre_de_cote(text, uuid[], uuid[])` et la vue `tri_par_entreprise`, et, **élargie le 18.11.2026**, `tri_gestes_du_jour(date, uuid)` (les décisions du jour, que la v4 ne lit plus) et la vue `triage_classee` (la file classée de l'ancien Tri, que seule l'ancienne `day_counts` lisait, jusqu'à `20261117556000`) ; ferme les écritures directes dans `project_triage` et `triage_visas` (politiques d'insertion, de modification et de suppression retirées ; `insert`, `update`, `delete`, `truncate` retirés à l'équipe et à la clé de service, tous les droits à `anon`). **La lecture reste**, et les fonctions du Tri qui tiennent ces tables écrivent toujours (droits de leur propriétaire). Aucune ligne ni colonne supprimée (production, 18.11.2026 : `project_triage` 2 lignes, `triage_visas` 0). Si une fonction ou une vue de la base appelle encore un objet qui part, elle s'arrête : « Ménage de l'ancien Tri impossible : … Rien n'a changé. ».
- **Ce qui reste de l'ancien Tri, encore lu par la v4** : les vues `triage_candidates` et `architect_overview`, la fonction `triage_missed`, la table `triage_visas` (lues par `project_overview`, que la recherche de la coque appelle, et par les pages Architectes), les déclencheurs du résumé (`project_triage_recopie`, `project_triage_verrou`, `project_triage_sort_du_visa`).
- **Son ordre** : la dernière, la seule **après** la publication du code de la v4 et C1 (B4 point 5), seulement avec le « mets en ligne » : la v3.5.1 appelle `decide_liasse` et `undo_liasse` et écrit `project_triage` directement. Sans elle, la v4 marche : au moindre doute, elle attend une mise à jour suivante.
- **Juste avant de l'appliquer, la preuve que le code en ligne n'appelle plus rien**, sur le commit exactement servi par Netlify (`<commit>`, fonctions comprises ; on attend : aucune ligne aux deux premières, aucune erreur à la troisième) :

  ```bash
  git grep -nE '(rpc|from)\(\s*"(decide_liasse|undo_liasse|tri_visas_du_jour|tri_mettre_de_cote|tri_par_entreprise|triage_classee|tri_gestes_du_jour)"' <commit> -- src netlify scripts
  git grep -nE '^\s*"(decide_liasse|undo_liasse|tri_visas_du_jour|tri_mettre_de_cote|tri_par_entreprise|triage_classee|tri_gestes_du_jour)",?\s*$' <commit> -- src netlify scripts ':!src/lib/database.types.ts'
  git grep -nE -A3 'from\(\s*"(project_triage|triage_visas)"\s*\)' <commit> -- src netlify scripts | grep -E '\.(insert|update|upsert|delete)\('
  ```

  Puis `pnpm typecheck` sur ce commit : ses types (`src/lib/database.types.ts`) sont déjà ceux d'après la migration (les sept objets n'y sont plus), donc un appel oublié ne passerait pas. **Le 18.11.2026, sur `54218d2d`** : les trois recherches ne rendent rien ; les types n'ont plus aucun des sept noms. Essayées sur `main` (la v3.5.1), elles trouvent 2 appels et 6 écritures directes : elles savent les voir. (La note de la migration fait cette dernière preuve avec les types d'une branche de travail ; ici, ce sont ceux du commit publié lui-même, `src/lib/database.types.ts`, qui sont déjà ceux d'après la migration.)
- **Ses contrôles** (SQL Editor, lecture seule) : `select to_regprocedure('public.decide_liasse(text, uuid[], date)'), to_regprocedure('public.tri_gestes_du_jour(date, uuid)'), to_regclass('public.tri_par_entreprise'), to_regclass('public.triage_classee');` → quatre `null` ; `select count(*) from public.project_triage;` → le même nombre qu'avant ; `select has_table_privilege('authenticated', 'public.project_triage', 'insert');` → `false`.
- **La défaire** : son script, en premier (D, ligne 1), seulement si le code v3.5.1 revient ; il remet tout exactement comme avant. Rien n'est perdu.

#### G. Seulement le jour venu (ce qui ne se vérifie ni en local ni sans Netlify ou la production)

Tout le reste a été vérifié le 17.11.2026 sur des copies jetables de la base locale (`Yzox-Command-maquettes/deploiement-notes/verifications-avant-mise-en-ligne.md`), et, pour la bascule finale (tête `6eac91c7`, 72 migrations), sur une copie de la vraie base par `supabase db push` seul (B2 point 6, la troisième répétition). Ce qui suit ne se voit que sur Netlify et la production.
1. Les essais sur Netlify : les quatre appels de B2 point 3 sur un aperçu et celui de B4 point 3 sur l'adresse propre du déploiement (ce que Netlify met dans `Host` et `X-Forwarded-Host` ; un 404 sur `/login` : `SITE_NAME`, B6) ; les aperçus sont-ils allumés ? La construction dans l'environnement de Netlify. Les quatre appels de B9 point 4 sur le domaine d'une entreprise (seul Netlify sert `/.netlify/images`).
2. Les valeurs des variables en production, lisibles sur Netlify seulement : `APP_URL`, `ANALYSIS_MODEL`, `DOSSIER_MODEL`, `QUOTE_MODEL`, `ENCRYPTION_KEY` présente (B6).
3. La base en ligne : `migration list --linked` et `db push --linked` (A5 point 1, B3), la version de Postgres (A5 point 10), `max_locks_per_transaction` (A5 point 7), la taille de la base et la limite du forfait (A5 point 8), les sauvegardes (A6), et les résultats de toutes les mesures de A5 (les requêtes, elles, ont été essayées sur une base à 40 migrations : pas d'erreur).
4. L'essai des refus par l'API publique (B5) : le défaut « Something went wrong » vient de la plateforme.
5. La pause (B1) : le nombre de comptes ce jour-là (un seul attendu) ; le patron prévenu avant et après (A1).
6. Après la publication : le parcours dans l'interface (C1 point 6), les raccourcis de l'icône sur un téléphone, le premier matin des tâches planifiées (C1 point 8), les alertes, l'e-mail du matin, la réponse aux clients (sa première vraie réponse, A1).
7. Jamais lancés en production, parce qu'ils écrivent : les essais à deux sessions (`supabase/tests/*_verrous.sh` ; 8 sur 8 passés sur copie jetable, B2 point 1) et les 4 essais de `src/quotes/base-locale.test.ts`.
8. **La connexion et le retour après la connexion**, sur le site en ligne (rien de cela ne se voit en local) :
   1. **`APP_URL` est réglée sur Netlify** (B6) : sans elle, tout hôte compte comme l'outil, et le domaine des devis d'une entreprise montrerait la connexion avec `vers`.
   2. **Les en-têtes venus du dehors sont retirés** : une page de l'outil appelée avec ces deux en-têtes ne doit pas en tenir compte (même page que sans eux ; jamais un renvoi vers une autre adresse) :

      ```bash
      curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' -H 'x-adresse-demandee: //autre.ch' -H 'x-espace-client: 1' https://yzoxcommand.netlify.app/chantiers
      ```

      On attend la même réponse qu'avec `curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' https://yzoxcommand.netlify.app/chantiers` (sans compte : un renvoi vers `https://yzoxcommand.netlify.app/login?vers=…`, jamais vers `autre.ch`).
   3. **Netlify ne garde pas en cache** un renvoi vers `/login?session=…` ni vers `/login?vers=…` : `curl -sI https://yzoxcommand.netlify.app/chantiers` ; on attend, sur la réponse de renvoi, aucun en-tête qui la garde (`cache-control` sans `public` ni `max-age` positif ; `cache-status` de Netlify sans « hit »).
   4. **Le type de jeton des sessions en production** (lu sur place, ou HS256 : Supabase, réglages de l'authentification). S'il est lu sur place : un compte d'essai connecté, supprimé, puis une page ouverte → la page de connexion avec « Votre session a expiré : reconnectez-vous. », sans « trop de redirections ». Un compte d'essai ne se crée qu'avec l'accord du patron, et se supprime dans la même étape.
   5. **Le lien du mot du matin avec une session expirée** : après la connexion, on arrive sur le chantier ou la lettre demandés ; une ancienne adresse (`/projets/{id}`, `/tri`) arrive au nouvel écran.
   6. **Sur l'adresse des devis d'un client** (après B9) : une ancienne adresse de l'outil (`/tri`, `/projets/{id}`, `/suivi`) rend la page neutre, sans renvoi, sans `/login`, ni `vers`, ni `session`.
9. **Le compteur « à relancer »** : `lettres_a_relancer` de `day_counts` **par l'API, avec un compte de l'équipe** (dans SQL Editor, il vaut toujours 0) ; 17 clés sans entreprise, 18 avec ; en cas de panne, `lettres_a_relancer` vaut `null` (jamais 0) et les autres clés restent. **Mesurer le temps de `day_counts` en production** après la mise en ligne (elle tourne à chaque page) : sur la copie de la vraie base, 75 ms dans la base seule après le lot de vitesse (391 ms avant ; A7 point 7). **À surveiller après la mise en ligne** : la moitié de ce temps vient de la file du Tri (la correspondance chantier–entreprise recalculée à chaque page) ; si la mesure en production le confirme (ou montre plus), c'est un sujet à traiter après la mise en ligne, avec l'agent de la base. Mesure en lecture seule, avec une session de l'équipe (ou la clé de service), par exemple dans le journal des requêtes de Supabase (**Logs**), ou par un appel répété à `rpc/day_counts`.
10. **Les panneaux au clavier sur un vrai iPhone et un vrai Android** : un panneau qui s'ouvre en bas de l'écran, avec un champ à remplir, reste au-dessus du clavier, ses boutons visibles et touchables (en local, seul un téléphone simulé a servi).
11. **La vue aérienne du lieu d'un chantier** sur le site en ligne : les tuiles swisstopo (`https://wmts.geo.admin.ch`, `src/places/tuiles.ts`) se chargent sur la page d'un chantier, avec la mention swisstopo lisible.
12. **La rédaction qui attend dans une fonction de fond Netlify** : au premier vrai « Garder » (jamais un « Garder » pour essayer), la rédaction de la lettre attend en file environ 35 secondes, le temps d'« Annuler », puis part. Dans Supabase, **Table Editor → jobs** : la tâche `draft` reste `queued` pendant cette attente, puis passe `running`, puis `done`. Un « Annuler » pendant l'attente la retire : rien n'est rédigé, rien n'est payé. À voir sur Netlify (`jobs-background`), qui doit garder la fonction en vie pendant l'attente.
13. **Une tâche coupée pendant son attente reste « en file »** (déjà vrai avant la v4) : si la fonction de fond s'arrête avant de la prendre, la ligne de **jobs** reste `queued` ; rien ne la relance seul. À regarder si une lettre ne se rédige pas.
14. **Le signal de consultation d'un devis** : un lien de devis envoyé par une messagerie (WhatsApp, SMS) dont l'application affiche un aperçu ne doit pas compter comme une consultation du client, ni avancer la date de relance à quatre jours. Au premier lien partagé ainsi : avant que le client l'ouvre, le devis n'est pas « consulté » et sa date de relance reste celle posée à l'envoi.
15. **`relance_ecarter` par un compte de l'équipe** : au premier « Ne pas relancer » réel, la relance passe à « écartée », la date de relance de sa lettre ou de son devis est effacée, et la trace dit `patron` (`follow_ups.ecartee_par`, lecture seule) ; une erreur à l'écran : le dire à l'agent de la base.
16. **L'heure réelle de la tâche du matin** : la tâche `daily` doit se lancer vers 5 h UTC (6 h en hiver à Zurich) : **Table Editor → jobs**, la ligne `daily` du matin, et **Logs → Functions** sur Netlify. Si elle n'a pas tourné, l'accueil le dit (la collecte en panne) : le message doit apparaître ce matin-là, et pas les autres.
17. **Le mot à surveiller dans le journal de la base** : `lettres_a_relancer_du_jour : panne` (Supabase, **Logs Explorer**, Postgres). Il dit qu'une lecture du compteur « à relancer » a échoué (le nombre passe alors à `null`, les autres comptes restent) ; une seule apparition : le dire à l'agent de la base.
18. **Chaque adresse de l'outil ouvre l'outil** (B2 point 7) : après la publication, ouvrir `/login` par chacune des adresses de la liste (l'adresse d'`APP_URL`, `https://yzoxcommand.netlify.app`, chaque adresse d'`APP_HOSTS`, l'icône installée sur un téléphone) : on attend la page de connexion, jamais la page neutre « Ce lien n'est plus valable ». Une adresse qui montre la page neutre : la mettre dans `APP_HOSTS`, puis redéployer.
19. **La version de PostgREST** (`20261117400000` : `public.refuser` lève `raise sqlstate 'PGRST'`, que seul PostgREST 12 ou plus comprend ; une trentaine de fonctions passent par lui). **Lue avant la bascule : v14.18** (`supabase/.temp/rest-version`, noté par la CLI lors de son dernier lien au projet, le 28.10.2026 ; B2 point 6) : suffisante. **À reconfirmer le jour J**, juste après les migrations, par l'essai de B5 (`tri_annuler_geste` avec un identifiant inexistant, par l'API, avec un compte de l'équipe) : **404 et `{"code":"P0002","message":"rien à annuler : ce geste est déjà défait ou remplacé"}`** ; toute autre réponse : le dire à l'agent de la base avant d'aller plus loin (les gestes marchent, seule la phrase d'un refus se perd).
20. **Les vraies données** : trois répétitions sur une copie de la production (B2 point 6), la dernière à la tête `6eac91c7` par `supabase db push` seul (4,7 s pour les 71 premières, aucune ligne perdue, retour exact en défaisant). Le jour J reste : le dernier filet en lecture seule (A5 point 12, tout à 0) et les prix (A5 point 13), la base ayant pu bouger depuis la copie ; pendant `db push`, un temps très au-dessus de la répétition (`20261117557000` : 3,9 s ; `20261115100000` : 370 ms) est à signaler. Non essayé : défaire après que la v4 a servi (D).
21. **« La table = le calcul »** (`20261117557000`), juste après la première poussée puis le lendemain : la requête de C1 point 2 (0 et 0), ou, avec la clé de service, `select public.notes_verifier();` → `"ecarts": 0` (environ 3 s ; refusée au rôle de l'équipe et à `anon`).
22. **`day_counts` : 17 clés** (18 avec une entreprise), par l'API avec un compte de l'équipe (C1 point 3).
23. **Le temps des lectures en production**, après la bascule, avec le réseau et l'API (attendus d'après la copie, base seule : `day_counts` environ 80 ms, `chantiers_page` Nouveau environ 280 ms, `tour_du_jour` environ 240 ms, `chantiers_chiffres` environ 200 ms, la page d'un chantier moins de 20 ms). Un temps bien au-dessus : le dire à l'agent de la base.
24. **Le lendemain matin, `notes_verifier` dans la tâche du matin** (0 écart) : à la fin de la dernière collecte du lot, la tâche appelle `notes_verifier` une fois (depuis la v4.0.3 : `notes_verifier_tranche`, tranche après tranche, la fonction entière étant coupée à 8 s en production) et garde sa réponse dans le résultat de cette collecte (**Table Editor → jobs**, la tâche `collect` du matin, son `result`) : on attend 0 écart ; « contrôle impossible » (une panne ou une attente trop longue) se dit tel quel, jamais « 0 » à la place. Cet appel est dans la version commune depuis `88fb81b2` (`src/jobs/notes-du-matin.ts`, relu : il ne peut ni faire échouer la collecte ni retarder l'alerte) ; **à confirmer sur le commit publié** (B4 point 2). Si le contrôle n'a pas pu se faire un matin (une collecte restée « en cours »), la requête de C1 point 2 se passe à la main.
25. **Enregistrer une fiche d'entreprise en changeant un métier** (un geste réel du patron, C2 point 2) : environ une seconde, puis les notes de Nouveau de cette entreprise suivent (A7 point 7).
26. **La vitesse ressentie** (A7 point 7) : l'accueil, Chantiers › Nouveau et le tour s'ouvrent sans attente visible sur le téléphone et l'ordinateur.

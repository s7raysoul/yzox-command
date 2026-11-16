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

- **5h UTC** (6h en hiver, 7h en été) : une collecte par source, chacune suivie de l'analyse des nouveaux projets (fonction `daily`) ; à la fin, s'il y a de nouveaux projets pertinents, une alerte sur les appareils abonnés : la première chose à faire du plan du jour (« Répondez à votre client », « Triez les 20 chantiers du jour »…), qui ouvre l'**accueil**.
- **45 minutes plus tard** : brouillons des projets très pertinents, prêts dans **À valider** (fonction `daily-drafts`).
- **6h15 UTC** : relances des envois sans réponse et des permis délivrés (Vaud), à valider dans **À valider** (fonction `daily-followups`).
- **6h30 UTC** : e-mails des architectes qui manquent aux prises de contact à valider, cherchés sur le web (fonction `daily-architects`).
- **6h45 UTC** : récapitulatif du matin envoyé à l'équipe, s'il est activé dans **Paramètres** et s'il y a quelque chose à signaler (fonction `daily-digest`).
- Les boutons « Lancer la collecte » (Paramètres), « Préparer les brouillons », « Préparer avec l'IA » et le dépôt de dossier lancent des **tâches de fond** (15 minutes au maximum), suivies dans la page.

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

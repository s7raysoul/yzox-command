# Yzox Command

Veille des mises à l'enquête et des appels d'offres en Suisse romande (VD, FR, GE, NE ; le Valais est abandonné depuis le 28.10.2026) pour les entreprises du groupe.

- Sources de données : [docs/sources.md](docs/sources.md)
- Plan de construction : [docs/plan.md](docs/plan.md)
- Mise en ligne sur Netlify : [docs/deploiement.md](docs/deploiement.md)

## Démarrer en local

Prérequis : Docker Desktop lancé, Node.js et pnpm.

```bash
pnpm install
pnpm supabase start      # base de données locale (ports 563xx)
pnpm dev                 # application sur http://localhost:3000
```

Copier `.env.example` en `.env.local` et le remplir avec les valeurs de `pnpm supabase status`.

## Comptes utilisateurs

Les inscriptions publiques sont fermées. Pour créer un compte depuis le terminal :

```bash
pnpm user:create prenom@exemple.ch MotDePasse
```

- **Équipe** (`/equipe`) : la liste des comptes (nom, e-mail, rôle, dernière connexion). Un administrateur invite un collègue (e-mail, nom, rôle) : Supabase lui envoie un e-mail d'invitation, le lien passe par `/auth/confirm` (ou `/auth/accept` pour le lien par défaut, dont la session arrive dans le fragment de l'adresse) puis `/mot-de-passe`, où il choisit son mot de passe. Lien expiré : on invite à nouveau la même adresse.
- **Rôles** (table `profiles`, créée par un déclencheur à chaque nouveau compte ; le premier compte est administrateur) : les administrateurs gèrent l'équipe, les réglages du récapitulatif et le lien de l'agenda ; les membres font tout le reste. Contrôle côté serveur (`requireAdmin`, `isAdmin`) ; personne ne retire son propre compte et l'équipe garde au moins un administrateur. Retirer un membre supprime son compte ; ses notes et brouillons restent, sans auteur.
- **Attribution** : chaque brouillon peut être attribué à un membre (« Attribué à » dans « À valider » et sur la page du brouillon) ; le filtre « Mes brouillons » de « À valider » ne montre que les siens et leurs relances.
- **Notes de l'équipe** (table `project_notes`) : sur la page de chaque projet, avec l'auteur et la date ; chacun supprime les siennes.
- « Changer mon mot de passe » : en bas du menu et sur la page « Équipe ». En production, ajouter `<APP_URL>/auth/confirm` aux *Redirect URLs* de Supabase et configurer un SMTP pour les invitations (voir [docs/deploiement.md](docs/deploiement.md)).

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

- Les fichiers ne sont pas conservés : seuls la fiche et la liste des fichiers lus sont gardés (table `tender_dossiers`), ainsi que les plans (voir ci-dessous).
- **Plans gardés pour les devis** : avant la suppression des fichiers déposés, les PDF et images (JPEG, PNG, WebP) du dossier, ZIP dépliés, sont copiés dans le dépôt privé `dossiers` (`dossier-plans/<projet>/<uuid>/<n°>-<nom>`, table `project_plan_files`, lisible par l'équipe et écrite par le serveur seulement) : les 30 premiers fichiers et 150 Mo au plus, chacun de 50 Mo au plus ; les fichiers écartés sont signalés dans la liste des fichiers lus de la fiche (« non gardé pour les devis : … »), une image gardée y figure comme « Gardé pour les devis sur plans, non lu ». Un nouveau dépôt de dossier remplace les plans gardés du projet, une fois les siens enregistrés (une panne du stockage laisse les précédents) ; de deux dépôts lus en même temps, le plus récent l'emporte. Le serveur n'accepte que des fichiers déposés sous `<projet>/<uuid>/<nom>` (100 au plus) pour un projet lisible par l'utilisateur, et ne supprime que ceux-là après lecture. Ils sont supprimés 120 jours après le dépôt (tâche `daily`), et avec le projet (lignes en cascade, fichiers au passage suivant de la tâche `daily`). Le texte « Les plans du dossier (PDF et images) sont gardés 120 jours pour vos devis sur plans. » figure sous le dépôt.
- Le modèle par défaut est `claude-opus-5-5`, environ 0,10 USD pour un petit dossier et autour de 1 USD pour un dossier de 100 pages. Pour en choisir un autre, ajouter `DOSSIER_MODEL=claude-haiku-5-5` dans `.env.local`.
- Les images et anciens formats Office (`.doc`, `.xls`) ne sont pas lus par l'IA. Ils sont signalés comme ignorés.

Pour l'analyse des projets, le modèle par défaut est `claude-opus-5-5`. Pour en choisir un autre, ajouter `ANALYSIS_MODEL=claude-haiku-5-5` dans `.env.local`. Le coût estimé s'affiche à la fin de chaque passage.

## Offres et envoi des e-mails

- Sur la fiche d'un projet, « Préparer avec l'IA » rédige l'offre ou la prise de contact pour une entreprise (modèle `OFFER_MODEL`, par défaut `claude-haiku-5-5`).
- **Brouillons automatiques** : chaque matin à 5h45 UTC (fonction `daily-drafts`, tâche `drafts`), un brouillon est préparé pour chaque projet vaudois pertinent ou très pertinent (score 2 ou 3) des 3 derniers jours, une tâche par entreprise (80 au plus par entreprise ; règles `AUTO_DRAFTS` de `src/offers/create.ts`). Le bouton « Préparer les brouillons de la semaine » de la page **À valider** applique les mêmes règles.
- La page **À valider** regroupe les brouillons et les relances à relire.
- **N° officiel du dossier** : la liste et la fiche des projets affichent le n° selon la source (n° CAMAC pour Vaud, FRIAC pour Fribourg, SATAC pour Neuchâtel, n° de dossier pour Genève, n° simap) ; il est transmis à l'IA pour être cité dans l'objet et le texte des e-mails.
- **Envoi** : chaque entreprise configure sa boîte Infomaniak (`mail.infomaniak.com`, port 465) dans sa fiche. Le mot de passe est chiffré avec `ENCRYPTION_KEY` (`.env.local`) et n'est jamais réaffiché. Un e-mail ne part qu'au clic sur « Valider et envoyer », avec une copie cachée à l'entreprise.
- **Test local** : le serveur de messagerie de Supabase (Mailpit) reçoit les e-mails sur `127.0.0.1:56325` ; on les lit sur http://127.0.0.1:56324.

## Suivi commercial et statistiques

- **Suivi** (`/suivi`) : chaque envoi démarre « en attente ». On note ensuite à la main la suite donnée : réponse reçue, visite, devis envoyé, gagné ou perdu, avec un montant en CHF, une note et la date de la prochaine action. Un brouillon marqué « Envoyé » à la main (messagerie personnelle, dépôt sur simap) entre aussi dans le suivi.
- **Tableau de bord** : les actions prévues aujourd'hui ou en retard, et les devis en cours avec leur montant total.
- **Statistiques** (`/statistiques`, sur 30 jours, 90 jours ou 12 mois) : brouillons préparés, envois, réponses, devis, affaires gagnées et perdues, taux de réponse et de réussite, CHF gagnés, par entreprise, par canton et par source. On y trouve aussi les communes et les architectes qui répondent le plus.
- Les chiffres sont calculés en base (fonctions `outcome_stats` et `outcome_top`, réservées aux utilisateurs connectés).
- Régénérer un brouillon avec l'IA remet son suivi à zéro.

## Relances

- Chaque matin (fonction `daily-followups`, 6h15 UTC) ou avec le bouton « Préparer les relances » de la page **À valider**, l'IA rédige des relances courtes (modèle `FOLLOWUP_MODEL`, par défaut `claude-haiku-5-5`) :
  - **sans réponse** : prise de contact envoyée depuis plus de `FOLLOWUP_DAYS` jours (10 par défaut) et toujours « en attente » ;
  - **devis sans réponse** : devis sur plans envoyé par e-mail depuis plus de `FOLLOWUP_DAYS` jours, ou depuis plus de 4 jours s'il a été consulté en ligne depuis l'envoi sans être accepté (voir « Devis sur plans ») ;
  - **permis délivré** (Vaud) : la décision communale des projets qui ont reçu un envoi est relue chaque jour dans la couche CAMAC (colonnes `decision`, `decision_on` des projets). Dès que le permis est accordé, une relance propose un devis ou une visite.
- Les relances apparaissent dans la section **Relances** de la page À valider : relire et modifier, écarter, ou « Valider et envoyer » depuis la boîte de l'entreprise. Rien ne part sans votre clic.
- Une seule relance par motif et par envoi (table `follow_ups`). Régénérer le brouillon d'origine supprime ses relances.

## Carnet des architectes

- **Architectes** (`/architectes`) : un bureau par fiche (table `architects`), créée à chaque collecte à partir de l'auteur des plans des avis fribourgeois et neuchâtelois (`projects.architect_id`). Le nom est normalisé (sans accents ni forme juridique) : « GMS Architectes S.A. » et « gms architectes SA » partagent la fiche. Deux bureaux au nom identique dans des localités différentes aussi : corrigez à la main.
- Le carnet est classé par projets pertinents des 90 derniers jours, avec l'historique des envois, des réponses et des affaires gagnées (vue `architect_overview`).
- **Recherche de l'e-mail** : chaque matin (fonction `daily-architects`, 6h30 UTC), avec « Chercher les e-mails manquants » ou « Chercher l'e-mail » sur une fiche. L'IA (modèle `ARCHITECT_FINDER_MODEL`, par défaut `claude-sonnet-5-5`, avec la recherche web) ne retient que l'adresse publiée sur le site du bureau ou dans un annuaire professionnel ; la page source est relue pour vérifier que l'adresse y figure. Rien n'est deviné.
- 30 bureaux par passage au plus, seulement ceux dont une prise de contact à valider n'a pas de destinataire, et une seule recherche par bureau tous les 90 jours (environ 0,05 à 0,10 USD par bureau, recherches web comprises). La recherche web doit être activée pour l'organisation dans la console Anthropic.
- L'e-mail trouvé ou saisi à la main complète les prises de contact à valider sans destinataire ; un destinataire déjà saisi n'est jamais remplacé. Rien n'est envoyé sans votre clic.
- Sur la fiche d'un projet, le nom de l'architecte mène à sa fiche (coordonnées modifiables et notes de l'équipe).

## Dossier administratif

- Dans la fiche de chaque entreprise, la section **Dossier administratif** range les attestations demandées dans les appels d'offres : AVS, SUVA, impôts, LPP, CCT, assurance RC, registre du commerce, office des poursuites, autres. PDF ou photo (JPG, PNG, WebP, HEIC), 10 Mo au maximum, avec dates de délivrance et d'échéance.
- Les fichiers vont directement du navigateur dans le dépôt privé `documents` de Supabase (table `company_documents` pour les fiches). Le téléchargement passe par un lien signé valable 60 secondes, créé au clic. Uniquement des attestations de l'entreprise : pas de fiches de salaire ni de données personnelles.
- Badges : valide, « expire dans X jours » (30 jours ou moins), expiré, sans date. Le **tableau de bord** liste les documents expirés ou à renouveler dans les 30 jours ; un document remplacé par un plus récent du même type n'est plus signalé.
- **Offres** : les attestations valables sont transmises à l'IA, qui coche « Dans la fiche » les pièces correspondantes. Sur la page de l'offre, chaque pièce demandée indique le document valable ou expiré qui la couvre (correspondance par mots-clés, à titre indicatif).
- Supprimer une entreprise supprime aussi ses fichiers.

## Agenda des échéances

- **Agenda** (`/agenda`) : les échéances des 60 prochains jours, groupées par jour et colorées par type. On y trouve les délais de remise des appels d'offres pertinents (score 2 ou 3 pour une entreprise active), les dates clés des dossiers lus par l'IA (visite, questions…), les fins d'enquête des projets qui ont un brouillon, les prochaines actions du suivi et les attestations à renouveler. Les dates obligatoires sont mises en évidence.
- **Abonnement** : le lien affiché en bas de la page (`/api/agenda.ics?token=…`) s'ajoute dans Apple Calendrier, Infomaniak Calendar, Outlook ou Google Agenda. Il couvre les 7 derniers jours et les 6 prochains mois, se met à jour tout seul et prévient la veille des dates obligatoires.
- Ce flux est accessible sans session, comme les pages d'acceptation des devis (`/devis/accepter/…`). Sans le bon jeton, il répond 404 : le jeton est rangé dans la table `app_settings` (réservée au serveur) et comparé en temps constant. « Régénérer le lien » invalide aussitôt l'ancien.
- Les liens vers les projets dans le calendrier utilisent `APP_URL` (en local, l'adresse de la requête).

## Récapitulatif du matin

- Chaque matin à 6h45 UTC (7h45 en hiver, 8h45 en été ; fonction `daily-digest`, tâche `digest`), un e-mail interne résume pour l'équipe : les nouveaux projets pertinents de chaque entreprise depuis le dernier récapitulatif (nombre et les 5 meilleurs, avec leur lien), les brouillons et relances à valider, les échéances des 7 prochains jours (agenda), les documents à renouveler dans les 30 jours et les actions du suivi prévues aujourd'hui ou en retard.
- **Paramètres** (`/parametres`, en bas du menu) : activation, destinataires (20 au maximum, adresses de l'équipe uniquement) et boîte d'envoi, choisie parmi les entreprises dont l'envoi d'e-mails est configuré. Le bouton « Envoyer un récapitulatif de test » l'envoie tout de suite, sur les dernières 24 heures, avec « [Test] » dans l'objet.
- C'est le seul e-mail envoyé automatiquement, et uniquement à l'équipe. Rien ne part s'il est désactivé ou s'il n'y a rien à signaler. Un seul message pour tous les destinataires (ils se voient entre eux), avec une copie cachée dans la boîte d'envoi.
- Réglages dans la ligne unique de `app_settings` (réservée au serveur), avec l'heure du dernier envoi (`digest_last_sent_at`) ; après une longue pause, le récapitulatif ne remonte pas plus loin que 7 jours. Les liens utilisent `APP_URL` (en local, http://localhost:3000).

## Application sur le téléphone et alertes

- **Installer** : le site se comporte comme une application (manifeste `src/app/manifest.ts` : « Yzox Command », nom court « Yzox », plein écran, icônes `public/icon-192.png`, `public/icon-512.png` et `public/icon-maskable-512.png` tirées de `src/app/icon.png`). Sur iPhone : Safari, Partager, « Sur l'écran d'accueil » ; sur Android : menu de Chrome, « Installer l'application ». Pas de mode hors connexion.
- **Alertes** (Paramètres, panneau « Alertes sur cet appareil ») : « Activer les alertes » demande l'autorisation du navigateur et enregistre l'abonnement de l'appareil (table `push_subscriptions`, chacun ne voit et ne supprime que les siens) ; « Désactiver » et « Envoyer une alerte de test » (vers cet appareil seulement). Sur iPhone (iOS 16.4 ou plus récent), les alertes ne fonctionnent que dans l'application ajoutée à l'écran d'accueil et ouverte depuis son icône.
- **Envoi** : chaque matin, la dernière collecte du lot terminée (tâche `collect` lancée par `daily`) compte les projets analysés depuis le lancement et pertinents pour une entreprise active (même calcul que le récapitulatif), puis envoie « N nouveaux projets pertinents » à chaque appareil abonné d'un membre de l'équipe, avec un lien vers l'accueil ; rien s'il n'y en a aucun. Une seule alerte par lot (colonne `jobs.alerted_at`) ; une collecte encore en cours la retarde ; une collecte arrêtée par l'hébergeur (limite de 15 minutes) ne la retient plus au-delà de 16 minutes, et si c'était la dernière du lot, l'alerte du matin part avec la tâche des brouillons (5h45). Le bouton « Lancer la collecte » suit le même chemin.
- Envoi par la bibliothèque `web-push` (clés VAPID, voir « Variables d'environnement ») avec le client admin ; un abonnement expiré (réponse 404 ou 410) est supprimé, et un échec d'envoi ne fait jamais échouer la collecte. Le service worker `public/sw.js` se contente d'afficher la notification et d'ouvrir sa page au clic. Le manifeste et le service worker sont servis sans session (`src/proxy.ts`).
- Sans `NEXT_PUBLIC_VAPID_PUBLIC_KEY` et `VAPID_PRIVATE_KEY`, le panneau est masqué et rien n'est envoyé.

## Rayon d'intervention et carte

- **Localité de base** (fiche de l'entreprise) : commune ou NPA suisse, située avec le service de recherche de geo.admin.ch (swisstopo) à l'enregistrement (colonnes `base_east`, `base_north`, `base_label` en MN95). La fiche affiche « Position trouvée » ou « Localité introuvable » ; la tâche `daily` retente chaque matin les localités sans position.
- **Rayon** : la vue `project_matches` écarte les projets plus loin que `radius_km` (à vol d'oiseau depuis la base). Les projets sans coordonnées (appels d'offres simap) restent proposés. Le rayon vaut pour la liste des projets, la carte, le récapitulatif, l'agenda et les brouillons automatiques.
- **Communes prioritaires** : colonne `priority` de la vue (comparaison sans casse, accents ni précision « (VD) ») ; ces projets passent en tête dans « Projets » avec le badge « Commune prioritaire », et dans les brouillons automatiques.
- **Coordonnées des projets** : `projects.lat` et `projects.lon` sont des colonnes générées depuis les coordonnées MN95 (formules approchées de swisstopo, fonctions SQL `lv95_to_lat` / `lv95_to_lon`) ; une coordonnée hors de Suisse donne une position vide.
- **Carte** (`/carte`) : projets des 7, 30 ou 90 derniers jours, filtrés par entreprise, type et canton, sur le fond gris de swisstopo (WMTS, « © swisstopo ») avec Leaflet, chargé seulement sur cette page. Avec une entreprise : projets pertinents, base et cercle du rayon.

## Aide au chiffrage

- **Bibliothèque de prix** (`/entreprises/<id>/prix`, lien « Bibliothèque de prix → » dans la fiche de l'entreprise) : prix unitaires de l'entreprise (CFC, désignation, unité, prix en CHF), ajoutés, modifiés ou supprimés sur place, ou importés depuis un fichier Excel (.xlsx) ou CSV (colonnes « CFC », « Désignation », « Unité », « Prix unitaire », ligne d'en-tête trouvée dans les 30 premières lignes). L'import ajoute les lignes (sans doublon) ou remplace toute la bibliothèque, et indique les lignes ignorées.
- **Mettre à jour tous les prix** (même page, sous l'import, dès que la bibliothèque contient un prix) : une variation en pour cent (de -50 à +100, deux décimales au plus), par exemple l'évolution annuelle de l'indice suisse des prix de la construction de l'OFS pour la région, s'applique à tous les prix de l'entreprise après confirmation. Un aperçu montre le nombre de prix et le nouveau prix du premier. Chaque prix est arrondi au centime, ou garde sa précision d'origine (4 décimales au plus) pour les petits prix comme 0.024 CHF/kg (aucun ne tombe à 0), et sa note reçoit « Indexé de +2.5 % le 31.10.2026. » (la note d'origine est raccourcie si les 1000 caractères sont dépassés). Une seule requête (fonction SQL `index_price_items`, soumise aux mêmes règles d'accès qu'une modification à la main). Les devis déjà établis ne changent pas : leurs prix y sont copiés.
- **Chiffrage d'un appel d'offres** (section « Aide au chiffrage » de la page du projet) : on choisit l'entreprise et on dépose la série de prix (.xlsx ou CSV, 20 Mo au maximum ; les fichiers CAN/SIA 451 sont à exporter en Excel). La tâche de fond `estimate` lit les positions (n°, désignation, quantité, unité ; les lignes sans quantité servent de titres de chapitre), puis `claude-haiku-5-5` (`ESTIMATE_MODEL`) rapproche chaque position d'un article de la bibliothèque, par lots de 60. Le fichier est supprimé dès qu'il a été lu.
- **Aucun prix inventé** : le modèle ne donne qu'un identifiant d'article ; le prix est repris de la bibliothèque, une unité différente (m2 contre m3) est refusée, et une position sans équivalent reste vide, surlignée, « à chiffrer ». Les prix unitaires se corrigent dans le tableau (totaux recalculés par le serveur) ; ce sont des indications à valider par l'entreprise avant toute offre.
- « Télécharger en Excel » (`/api/estimations/<id>/xlsx`) : positions, prix, totaux (formules) et ligne TOTAL ; les positions sans prix gardent des cellules vides. Un chiffrage par projet et par entreprise (table `estimates`) : un nouveau dépôt remplace le précédent.

## Devis sur plans

- **Créer un devis** (`/entreprises/<id>/devis`, bouton « Nouveau devis » de l'accueil puis choix de l'entreprise, ou bouton « Devis sur plans » de la fiche de l'entreprise) : chantier, client et adresse (facultatifs), travaux à faire (écrits ou dictés avec le bouton « Dicter », reconnaissance vocale du navigateur), et les plans d'architecte (PDF, JPEG, PNG ou WebP ; 20 fichiers, 50 Mo par fichier, 100 Mo en tout). Les plans vont directement dans le dépôt privé `dossiers` (`plans/<entreprise>/<uuid>/…`), puis la tâche de fond `quote` les lit.
- **Plusieurs entreprises à la fois** : le formulaire propose les entreprises de l'équipe (cases « Entreprises » ; celle de la page cochée d'avance, une entreprise sans prix grisée avec la mention « aucun prix »). Depuis l'accueil, « Nouveau devis » puis « Plusieurs entreprises… » ouvre `/devis/nouveau`, sans entreprise cochée. Une seule saisie (chantier, client, travaux, plans) crée un devis par entreprise cochée, 10 au plus : les plans sont déposés une fois, le serveur les copie dans le dossier de chaque entreprise (`plans/<entreprise>/<uuid>`), enregistre ses devis reliés par `quotes.group_id`, lance une tâche `quote` par devis, puis supprime le dossier déposé. La description des travaux est la même pour tous : chaque entreprise ne chiffre que ce qui relève de son métier. On arrive ensuite sur le devis de la première entreprise ; la section « Devis liés » de chaque devis mène aux autres, avec leur statut.
- **Lecture des plans** : `claude-opus-5-5` (`QUOTE_MODEL`, effort élevé) reçoit les plans par la Files API d'Anthropic, la description des travaux et la bibliothèque de prix (sans les prix). Il établit les postes et leurs quantités à partir des surfaces et des cotes écrites sur les plans, en ne retenant que les travaux décrits et le métier de l'entreprise, et indique pour chaque poste d'où vient la quantité. Comptez une à quelques minutes et environ 0,35 USD pour une dizaine de plans A3.
- **Depuis un projet trouvé** : bouton « Devis sur plans » de chaque fiche projet (`/devis/nouveau?projet=<id>`). Le formulaire « Nouveau devis » arrive rempli d'après le projet (lu avec les droits de l'utilisateur), avec un bandeau « Pré-rempli depuis le projet … » qui mène à la fiche : chantier (titre du projet, 200 caractères au plus), client (adjudicateur d'un appel d'offres, sinon requérant ou propriétaire ; vide s'il n'est pas publié ; avec plusieurs personnes séparées par « ; », seule la première, sans « Propriétaire: » ni « requérant(e): »), adresse du client (celle de l'adjudicateur, ou celle publiée avec le requérant dans la Feuille officielle de Fribourg ; jamais l'adresse du chantier), travaux à faire (lieu du chantier et commune, nature, puis description du projet) et entreprises cochées (celles que l'analyse juge concernées, score 2 ou plus comme sur l'accueil, avec des prix ; 10 au plus). L'architecte connu est rappelé dans le bandeau. Tout reste modifiable ; on dépose ensuite les plans reçus. Le devis garde le projet (`quotes.project_id`, vérifié par le serveur, fixé à la création et repris par « Dupliquer ») : sa page affiche « Projet : … » avec un lien vers la fiche, et la fiche liste ses devis (entreprise, numéro, statut).
- **Plan publié de Neuchâtel** : pour une enquête du SITN dont l'avis a un lien « doctype=plan » (environ 20 % des enquêtes), tant que l'enquête est en cours (date de fin non dépassée, heure de Zurich : le WFS ne garde que les enquêtes en cours), le formulaire affiche « Plan publié par le SITN : il sera joint au devis. » avec la case « Joindre le plan publié », cochée d'avance ; le dépôt de plans devient alors facultatif, et la place d'un plan de 50 Mo lui est réservée dans les 100 Mo du devis. À la création, après tous les autres contrôles, le serveur relit l'enquête dans le WFS du SITN (même couche que la collecte, filtrée sur `instance_id` : les liens changent chaque jour), n'accepte qu'un lien `https://sitn.ne.ch/satac_document?…doctype=plan` (redirections refusées hors de cet hôte), le télécharge (10 s pour le WFS, 20 s pour le plan, 50 Mo au plus, signature PDF vérifiée) et le dépose comme un plan de l'utilisateur sous le nom `plan-publie-sitn.pdf` ; la suite est la même (plans déposés en plus, copies par entreprise, tâches `quote`). Fair use : une requête WFS et un téléchargement par création, sans nouvelle tentative. Si le plan n'est plus publié : « Le plan publié n'est plus disponible : déposez les plans vous-même. », et la case est décochée (de même si le SITN ne répond pas). La liste des plans lus du devis cite « © SITN ». Le dossier SATAC (derrière un CAPTCHA) n'est jamais consulté.
- **Plans du dossier d'appel d'offres** : quand le dossier simap a été déposé sur la fiche du projet, le formulaire affiche la section « Plans du dossier d'appel d'offres », une case par plan gardé (nom dans le ZIP, taille). Les PDF dont le nom évoque un plan (plan, coupe, façade, élévation, situation, implantation, sans tenir compte des accents ni de la casse) sont cochés d'avance, dans l'ordre du dossier et dans les limites d'un devis ; les autres (cahier des charges, série de prix…) ne le sont pas. Le dépôt de plans devient facultatif, et reste possible en plus. À la création, après les autres contrôles, le serveur relit les plans cochés avec les droits de l'utilisateur (ils doivent appartenir au projet du devis) et les copie dans le dossier du devis sous le nom `dossier-<n°>-<nom>` ; la suite est la même (limites de 20 plans et 100 Mo en tout, copies par entreprise, tâches `quote`). Les originaux restent gardés jusqu'à leur suppression après 120 jours.
- **Aucun prix inventé** : comme pour le chiffrage, le modèle ne donne qu'un identifiant d'article, le prix est repris de la bibliothèque et une unité différente est refusée. Un poste sans article reste dans le devis, marqué « Prix manquant ». Une ligne hors du métier de l'entreprise est écartée et signalée dans les hypothèses de l'IA.
- **Corriger** : désignations, quantités et prix se modifient dans le devis, des lignes s'ajoutent ou se suppriment ; les totaux (HT, TVA 8.1 % arrondie aux 5 centimes, TTC) sont recalculés par le serveur. Un numéro de version empêche d'écraser les modifications d'un autre membre.
- **Enrichir la bibliothèque** : un poste enregistré dont le prix a été saisi à la main (prix manquant rempli, ligne ajoutée) ou corrigé affiche « Ajouter à la bibliothèque » (aucun article rattaché, ou article supprimé depuis) ou « Mettre à jour la bibliothèque » (prix différent de celui de l'article rattaché), après confirmation. Le serveur relit le poste enregistré : il crée l'article (CFC, désignation, unité, prix, note « Ajouté depuis le devis n° … ») et le rattache au poste, ou remplace le prix de l'article (note « Prix mis à jour depuis le devis n° … le … », la précédente est remplacée). Un poste jamais corrigé n'affiche pas le bouton (son prix vient de la bibliothèque), et une ligne ajoutée dont on change l'unité est détachée de son article. Rattacher le poste au nouvel article ne change pas la version du devis : un devis envoyé reste tel qu'envoyé. Le bouton est désactivé tant que des modifications ne sont pas enregistrées et disparaît quand le prix du poste est celui de la bibliothèque ; le résultat s'affiche sous le poste.
- **Numéro** : chaque devis reçoit à sa création un numéro propre à l'entreprise, « {année}-{séquence} » (2026-001, 2026-002…), attribué par la base (déclencheur `quotes_set_number`, compteur `quote_counters`) ; un numéro n'est jamais réattribué, même après une suppression. Il figure sur la page du devis, la liste, le suivi, l'objet de l'e-mail proposé et le nom des fichiers.
- **Télécharger** en PDF (`/api/devis/<id>/pdf`, @react-pdf/renderer) ou en Excel (`/api/devis/<id>/xlsx`, totaux en formules) : logo et coordonnées de l'entreprise, client, numéro, chantier, date, date de fin de validité, postes, totaux, conditions de paiement, signataire. La validité (30 jours par défaut, de 1 à 365) et les conditions de paiement (« Payable à 30 jours net. » par défaut, vide pour n'en imprimer aucune) se règlent sur la fiche de l'entreprise, dans « Renseignements administratifs » ; la validité court depuis la date imprimée (date d'envoi pour un devis envoyé). La source des quantités et les hypothèses de l'IA restent dans l'application.
- **Dupliquer** : bouton « Dupliquer » de la page du devis (devis enregistré) pour préparer une variante : la copie reprend chantier (« (copie) »), client, travaux décrits, postes, hypothèses de l'IA et liste des plans lus (noms et notes), avec un nouveau numéro, sans les plans eux-mêmes, sans envoi ni suivi.
- **Envoyer** : bouton « Envoyer au client » de la page du devis (devis enregistré). L'e-mail part depuis la boîte de l'entreprise (réglages d'envoi de sa fiche), avec le devis PDF en pièce jointe daté du jour de l'envoi et une copie cachée à l'adresse d'envoi ; destinataire (« E-mail du client », facultatif à la création ou dans le devis), objet et message proposés se modifient avant l'envoi. Le devis passe alors dans le suivi commercial à l'étape « Devis envoyé », avec son total HT ; sans réponse du client, une relance est proposée comme pour les offres. Un devis modifié après l'envoi est signalé et peut être renvoyé (nouveau cycle de relances). Sans réglages d'envoi, envoyez le PDF vous-même puis cliquez « Marquer comme envoyé ».
- **Acceptation en ligne** : le message proposé contient « Pour consulter et accepter ce devis en ligne : [lien d'acceptation] » ; à l'envoi, le serveur remplace ce repère par un lien personnel `<APP_URL>/devis/accepter/<jeton>` (en local, l'adresse de la requête). L'e-mail part en deux versions : le texte relu, et une version HTML où ce repère devient un encadré avec le numéro, le chantier, le total TTC, la date « Valable jusqu'au … » et un bouton « Consulter et accepter le devis » (le lien reste écrit en dessous) ; sans le repère, la version HTML reprend seulement le texte. Le jeton (32 octets aléatoires) est créé à chaque envoi par e-mail ; seule son empreinte SHA-256 est enregistrée (`quotes.accept_token_hash`), et elle remplace celle de l'envoi précédent. Le lien ne vaut que pour la version envoyée : après une modification du devis, quand l'équipe l'a classé « Perdu » dans le suivi, ou pour un devis supprimé ou un jeton inconnu, la page répond « Ce lien n'est plus valable : contactez l'entreprise qui vous a envoyé le devis. » (même réponse dans tous les cas). Il ne permet d'accepter que jusqu'à la date « Valable jusqu'au » du PDF envoyé (`quotes.accept_until`, date d'envoi plus la validité de l'entreprise) : ensuite la page affiche « Ce devis n'est plus valable depuis le … : contactez l'entreprise qui vous l'a envoyé. » et le serveur refuse l'acceptation. La page publique, sans connexion ni menu et non indexée, affiche le logo (sur fond blanc) et le nom de l'entreprise, le numéro, le chantier, le total TTC, la date de validité et le PDF tel qu'il a été envoyé (`/devis/accepter/<jeton>/pdf`, gardé à l'envoi dans la table `quote_sent_pdfs`, réservée au serveur et supprimée avec le devis : il ne change pas si les réglages de l'entreprise changent) ; le client indique son nom et prénom, signe au doigt ou à la souris dans le cadre prévu (bouton « Effacer », signature obligatoire), coche « J'accepte ce devis et ses conditions » et clique « Signer et accepter ». Le serveur revérifie le jeton, la version, la validité et le suivi, enregistre `accepted_at`, `accepted_name`, `accepted_version`, ainsi que le titre et le total TTC acceptés (`accepted_title`, `accepted_gross`, que la page du client continue d'afficher si le devis est modifié ensuite) (écrits par le serveur seulement), passe le suivi à « Gagné », supprime les relances à valider du devis et prévient l'entreprise par e-mail à sa propre adresse d'envoi (« Devis n° … accepté par … » ; un échec d'envoi n'annule pas l'acceptation). La page du devis et la carte du suivi affichent « Accepté en ligne par … le … » ; le lien lui-même n'est visible que dans l'e-mail (copie cachée de l'entreprise comprise). Un devis modifié et renvoyé peut être accepté à nouveau.
- **Preuve d'acceptation et messages du client** : chaque acceptation garde sa preuve dans la table `quote_acceptances` (une par version acceptée, lisible par l'équipe, écrite par le serveur seulement) : image PNG de la signature (200 Ko au plus, refusée si elle est vide), empreinte SHA-256 du PDF envoyé avec le lien, texte exact de la case cochée, date et heure, version, empreinte du jeton, et empreintes HMAC-SHA256 (clé dérivée d'`ENCRYPTION_KEY`) de l'adresse IP et du navigateur, jamais en clair. La preuve et l'acceptation sont écrites ensemble, en une seule transaction (fonction `accept_quote_signed`, réservée au serveur) : si la revérification échoue, rien n'est gardé ; l'équipe ne voit que la preuve de la version acceptée. Après la signature, la page s'ouvre sur « Merci pour votre confiance » et les prochaines étapes (« … vous contactera pour planifier les travaux », téléchargement du devis accepté) ; le client reçoit, à l'adresse où le devis a été envoyé et depuis la boîte de l'entreprise, un e-mail de confirmation avec le PDF accepté en pièce jointe s'il avait été gardé à l'envoi (la date d'envoi est gardée dans `confirmation_sent_at` ; la page et le bloc « Activité du client » ne parlent du PDF que s'il a été joint) ; l'équipe reçoit l'alerte « Devis n° … accepté par … » sur les appareils où les alertes sont activées. « Poser une question » (texte, dictée possible, téléphone facultatif pour être rappelé) enregistre le message dans la table `quote_messages` (lisible par l'équipe, écrite par le serveur seulement), l'envoie à la boîte de l'entreprise avec l'adresse du client en réponse (« Répondre » lui écrit directement), alerte l'équipe (« Question sur le devis n° … ») et confirme l'envoi au client sur la page. Un devis échu, ou un lien qui ne vaut plus parce que le devis a été modifié, classé « Perdu » ou renvoyé depuis (l'empreinte du jeton de chaque envoi reste dans la table `quote_sent_tokens`, réservée au serveur), garde l'entreprise et ses coordonnées et propose « Demander une nouvelle version » (précision et téléphone facultatifs) : la demande est enregistrée et transmise de la même façon. La base refuse plus de 5 messages par devis et par heure ; les textes sont limités à 2000 caractères et le téléphone à 40. Sans réglages d'envoi, les messages et acceptations se voient seulement dans l'application ; sans clés VAPID, aucune alerte n'est envoyée.
- **Signaux d'intérêt** : l'espace client envoie une balise (`POST /devis/accepter/<jeton>/vue`) après 3 secondes de page visible (onglet au premier plan), au plus une fois par 30 minutes par navigateur (stockage local et cookie limité au lien) ; les aperçus de liens et la plupart des robots n'exécutent pas la page, les navigateurs qui se déclarent robots ou aperçus sont ignorés, et un membre de l'équipe connecté dans le même navigateur (copie cachée de l'envoi ouverte) n'est pas compté. Le téléchargement du PDF depuis l'espace client est compté aussi. Colonnes `quotes.view_count`, `first_viewed_at`, `last_viewed_at`, `pdf_download_count`, `pdf_downloaded_at`, écrites par le serveur seulement (fonction `record_quote_signal`), cumulées depuis le premier envoi. Alertes Web Push à toute l'équipe (sans clés VAPID, rien n'est envoyé et rien ne casse) : « {client} consulte le devis n° … » à la première consultation puis au plus une fois par jour (`quotes.view_alerted_at`), sauf pour un devis déjà accepté ; « Devis n° … accepté par … » ; « Question sur le devis n° … ». La page du devis montre le bloc « Activité du client » (devis envoyé par e-mail) : date et adresse d'envoi, nombre de consultations (« Jamais ouvert » sinon, ou « Consultations non suivies pour cet envoi » pour un devis envoyé avant la mise en service du suivi), première et dernière consultation, téléchargements du PDF, preuve de l'acceptation (signature, nom, date et heure, texte de la case, version, empreinte SHA-256 du PDF envoyé, confirmation au client) et questions reçues avec leur texte et le téléphone à rappeler. Dans le suivi, la carte d'un devis en attente affiche « Consulté N fois, la dernière … » ou, trois jours après l'envoi, « Jamais ouvert », seulement pour un devis envoyé par e-mail depuis la mise en service du suivi (`quotes.views_tracked_since`, posé au premier envoi suivi) : avant, une consultation n'était pas comptée. Sur l'accueil, la tâche « devis en attente de réponse » passe en jaune et liste les devis consultés ces 7 derniers jours, pas encore acceptés.
- **Relances de devis avec le lien** : le jeton de chaque envoi est aussi gardé chiffré (AES-256-GCM avec `ENCRYPTION_KEY`) dans la table `quote_accept_tokens`, réservée au serveur. Quand le lien permet encore d'accepter le devis (même version, ni accepté, ni échu, ni « Perdu »), la relance rédigée contient la ligne « Pour consulter et accepter le devis en ligne : [lien d'acceptation] » avant la formule de politesse ; à l'envoi, le serveur la remplace par le lien, ou retire la ligne si le lien ne vaut plus. Un devis consulté en ligne depuis l'envoi mais pas accepté reçoit sa relance après 4 jours au lieu de `FOLLOWUP_DAYS` (10 par défaut ; le plus court des deux). Les devis envoyés avant cette mise à jour n'ont pas de jeton gardé : leurs relances partent sans lien.
- **Logo** : sur la fiche de l'entreprise (« Logo des devis »), PNG ou JPEG de 2 Mo au plus, dans le dépôt privé `logos`.
- **Données** : les plans sont supprimés du stockage et de la Files API dès qu'ils ont été lus (même en cas d'échec) ; seuls le devis et les noms des plans sont conservés. Chaque matin, la tâche `daily` passe en échec les lectures interrompues (plus de 20 minutes) et supprime les plans abandonnés depuis plus de 2 heures. Elle supprime aussi les plans des dossiers d'appel d'offres déposés depuis plus de 120 jours, ceux des projets supprimés et ceux restés sans ligne depuis plus de 2 heures.

## Tâches planifiées (Netlify)

Fonctions planifiées de `netlify/functions/` : chacune ne fait que lancer une tâche de fond (`jobs-background`, 15 minutes au plus). Heures en UTC (heure suisse : +1 h en hiver, +2 h en été).

| Heure (UTC) | Fonction | Tâche | Rôle |
|---|---|---|---|
| 5h00 | `daily` | `daily` → `collect` | Une collecte par source, suivie de l'analyse, puis l'alerte des nouveaux projets pertinents ; position des localités de base manquantes |
| 5h45 | `daily-drafts` | `drafts` | Brouillons des projets vaudois pertinents (une tâche par entreprise) ; alerte des nouveaux projets si une collecte arrêtée en route l'a retenue |
| 6h15 | `daily-followups` | `followups` | Décisions CAMAC relues, relances à valider |
| 6h30 | `daily-architects` | `architects` | Projets reliés aux architectes, e-mails manquants cherchés sur le web |
| 6h45 | `daily-digest` | `digest` | Récapitulatif du matin à l'équipe (s'il est activé) |

## Variables d'environnement

Voir `.env.example`. En plus de Supabase (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`), `ANTHROPIC_API_KEY`, `ENCRYPTION_KEY`, et en production `APP_URL` et `JOB_SECRET` :

| Variable | Défaut | Rôle |
|---|---|---|
| `ANALYSIS_MODEL` | `claude-opus-5-5` (`claude-haiku-5-5` conseillé) | Tri des projets |
| `DOSSIER_MODEL` | `claude-opus-5-5` | Lecture des dossiers d'appel d'offres |
| `OFFER_MODEL` | `claude-haiku-5-5` | Rédaction des offres et prises de contact |
| `FOLLOWUP_MODEL` | `claude-haiku-5-5` | Rédaction des relances |
| `FOLLOWUP_DAYS` | `10` | Jours sans réponse avant de proposer une relance (4 au plus pour un devis consulté en ligne) |
| `ARCHITECT_FINDER_MODEL` | `claude-sonnet-5-5` | Recherche web des e-mails des architectes |
| `ESTIMATE_MODEL` | `claude-haiku-5-5` | Aide au chiffrage |
| `QUOTE_MODEL` | `claude-opus-5-5` | Devis sur plans (lecture des plans) |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | aucune (alertes masquées) | Alertes Web Push : `npx web-push generate-vapid-keys`, une fois pour toutes (de nouvelles clés obligent chacun à réactiver les alertes) |
| `VAPID_SUBJECT` | `APP_URL` en https, sinon une adresse neutre | Contact donné aux services d'envoi des alertes (`mailto:…` ou `https://…`) |

## Commandes utiles

| Commande | Rôle |
|---|---|
| `pnpm supabase status` | Adresses et clés de la base locale |
| `pnpm supabase db reset` | Recrée la base (migrations et entreprises de départ) |
| `pnpm db:types` | Régénère les types TypeScript après une migration |
| `pnpm typecheck` / `pnpm lint` | Vérifications du code |

Studio Supabase (pour voir les données) : http://127.0.0.1:56323

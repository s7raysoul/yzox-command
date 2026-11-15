# Plan de construction — Yzox-Command

Application web multi-entreprises. Des agents IA repèrent chaque jour les nouvelles mises à l'enquête et les nouveaux appels d'offres en **VD, FR, GE et NE** (Valais abandonné le 28.10.2026). Ils les trient pour chaque entreprise et préparent les prises de contact. Les sources sont détaillées dans [sources.md](sources.md).

## Pour finir le projet

Liste de référence de l'orchestrateur (voir `CLAUDE.md`), tenue à jour à chaque lot. ✅ fait · ⏳ en cours · 🔒 attend le patron · ○ à faire.

1. 🔒 **En-têtes de sécurité** : prêts sur la branche `claude/blissful-wozniak-a4d9ee` (aucune page ne peut être encadrée par un autre site, en-tête `x-powered-by` retiré). Attendent le « mets en ligne ».
2. ○ **Refonte de l'interface (v4.0)** : le patron trouve l'application « très peu user friendly et pas très jolie » (15.11.2026).
   1. L'`ergonome` parcourt toute l'application et classe les frictions.
   2. Le `designer-ui` propose une direction (palette, typographie, deux écrans clés), montrée au patron. 🔒 Son accord avant la suite.
   3. Refonte écran par écran, en commençant par ce que le patron ouvre chaque jour : accueil, Tri, À valider, Projets, devis.
   4. L'`ergonome` refait le parcours et mesure le gain ; `docs/design.md` est réécrit pour la nouvelle direction.
   5. Intouchables : logo, icône, manifest, pages client (`.vitrine`), PDF, e-mails, exports.
3. 🔒 **FAO VD, reprise automatique des avis** : Impactmédias l'autorise (réponse reçue le 15.11.2026). La liste publique de faovd.ch donne le n° CAMAC, qui relie chaque avis aux projets vaudois ; le propriétaire et l'auteur des plans sont réservés aux abonnés (connexion par e-mail et mot de passe, sans CAPTCHA). Attend les identifiants de l'abonnement, que le patron saisit lui-même (`.env.local`, puis Netlify). Ensuite : lire un avis complet, collecteur, rattachement aux projets `vd_camac`, carnet des architectes et brouillons vaudois avec le vrai destinataire.
4. 🔒 **Copies des autorisations** dans `docs/autorisations/` : l'e-mail d'InfoCamac et la réponse d'Impactmédias.
5. 🔒 **Genève, noms des requérants et des mandataires** : accès structuré à demander à l'Office des autorisations de construire (OAC). La FAO genevoise reste exclue (CAPTCHA).
6. 🔒 **Documents simap** : téléchargement manuel tant que simap n'a pas donné d'accès officiel.
7. ○ **Relecture des permis vaudois** : la mesure prévue après la v3.4 (`docs/deploiement.md`) est sans objet tant qu'aucune liasse n'est visée (15.11.2026 : 0 visa, tâche `followups` à 3 s au plus). À refaire après les premiers visas.
8. ○ **Cases restantes du plan** : vérifier dans l'application les points de l'Étape 4 non cochés ci-dessous (liste par entreprise, filtres), les cocher ou les reprendre.

## Principes

- **Validation humaine avant tout envoi.** L'IA propose, l'utilisateur valide en un clic.
- **Contact professionnel en priorité** : l'architecte, le mandataire ou le pouvoir adjudicateur, pas le particulier (LCD et LPD).
- **Chaque source est activée en production quand son feu vert juridique est acquis** (voir sources.md). Vaud (CAMAC), Genève (SITG) et simap sont déjà OK.
- Interface en français, utilisable sur téléphone.

## Technique

- **Next.js** (TypeScript) pour l'application web.
- **Supabase** (Postgres) pour la base de données, les comptes utilisateurs et le stockage. On développe en local, puis on met en ligne.
- **API Claude** : `claude-haiku-5-5` pour trier, rédiger les offres et les relances et rapprocher les séries de prix ; `claude-opus-5-5` pour lire les dossiers d'appel d'offres ; `claude-sonnet-5-5` avec la recherche web pour trouver l'e-mail des architectes. Chaque modèle se change par une variable (`ANALYSIS_MODEL`, `OFFER_MODEL`, `FOLLOWUP_MODEL`, `DOSSIER_MODEL`, `ARCHITECT_FINDER_MODEL`, `ESTIMATE_MODEL`).
- **Tâches planifiées** (fonctions Netlify, heures UTC), qui lancent chacune une tâche de fond :
  - 5h00 `daily` : collecte par source et analyse, position des localités de base manquantes ;
  - 5h45 `daily-drafts` : brouillons des projets vaudois pertinents ;
  - 6h15 `daily-followups` : décisions CAMAC et relances à valider ;
  - 6h30 `daily-architects` : liens projet → architecte et recherche des e-mails manquants ;
  - 6h45 `daily-digest` : récapitulatif du matin à l'équipe.
- **Envoi** depuis la boîte mail de l'entreprise, pas depuis un outil de mailing de masse.

## Étapes

### Étape 1 — Fondations ✅
- Création du projet, de la base de données et des comptes utilisateurs.
- **Fiches entreprises** : nom, métiers, codes CFC, zone d'intervention (cantons, communes, rayon), taille de chantier visée, références, signature, modèles de lettres.
- **Modèle commun « Projet »** : source, n° officiel, canton, commune, adresse ou coordonnées, nature des travaux, description, requérant, architecte/mandataire, dates d'enquête, échéance, lien vers la source officielle.

### Étape 2 — Collecteurs de données ✅

**Valais abandonné le 28.10.2026** (décision de l'utilisateur, et le Bulletin officiel ne répondait pas depuis Netlify). Le code du collecteur reste disponible dans l'historique git (commit 0c681b5).

État au 28.10.2026 :
- **Actifs** : simap, Vaud (couche CAMAC), Genève (SITG). La commune est déduite des coordonnées via geo.admin.ch.
- **Actifs depuis le 28.10.2026** : Neuchâtel (SITN) et Valais (Bulletin officiel). L'utilisateur indique avoir toutes les autorisations.
- **Fribourg actif depuis le 28.10.2026** : pages district de la Feuille officielle (architecte ou mandataire, propriétaire, parcelle, n° FRIAC, repère « Sans appel d'offres »).
- **Neuchâtel** : requérant et auteur des plans lus dans le PDF de chaque avis, au plus 60 par passage et 3,5 s entre deux PDF (fair use SITN).
- **Noms manquants** :
  - Vaud et Genève n'ont pas d'architecte ni de propriétaire dans les sources ouvertes.
  - La consultation CAMAC est protégée par Cloudflare Turnstile, qu'on ne contourne pas : il faut demander à la CAMAC un export ou un accès.
  - Pour Neuchâtel, les noms se trouvent dans le PDF d'avis, qu'il reste à lire.

Prévu à l'origine :
- Un connecteur par source, dans cet ordre : simap → Vaud (CAMAC) → Genève (SITG) → Neuchâtel (SITN) → Valais (amtsblattportal) → Fribourg (Feuille officielle).
- Exécution quotidienne, dédoublonnage, conservation de la donnée brute et de la donnée normalisée.
- Journal de chaque passage (combien de projets, erreurs) pour repérer un site qui change.

### Étape 3 — Agent de tri ✅

Le 28.10.2026, 1 145 projets ont été analysés avec `claude-haiku-5-5` (choix de l'utilisateur), pour environ 0,28 USD au total et sans aucun échec.

Fonctionnement retenu :
- L'IA analyse chaque projet **une seule fois** et produit un résumé, le type de travaux, l'ampleur et les métiers CFC (confiance haute, moyenne ou faible, avec une raison). Résultat dans `project_analyses`.
- La pertinence par entreprise est **calculée en base** (vue `project_matches`) : métiers × cantons × taille × marchés publics. Modifier une entreprise ne relance pas l'IA.
- Modèle : `claude-haiku-5-5`, réglé dans `ANALYSIS_MODEL` (`.env.local`). Sans ce réglage, le code utilise `claude-opus-5-5`.
- Lancement : `pnpm analyze --limit N`, ou automatiquement après le bouton « Lancer la collecte » (100 projets par clic).
- ✅ Rayon d'intervention et communes prioritaires (29.10.2026) : la localité de base est située avec geo.admin.ch ; la vue `project_matches` écarte les projets hors du rayon et signale les communes prioritaires (colonne `priority`).

Prévu à l'origine :
- Claude lit chaque projet et en déduit :
  - le type de travaux ;
  - les corps de métier concernés (CFC) ;
  - l'ampleur estimée ;
  - un résumé en une phrase.
- Il donne une **note de pertinence par entreprise**, avec une explication courte (« rénovation de toiture : pertinent pour la ferblanterie »).

### Dossiers d'appel d'offres ✅ (ajouté à la demande)

- **Fiche projet `/projets/<id>`** : l'annonce publique complète (simap) ou l'avis d'enquête, l'analyse IA et les entreprises concernées.
- **Dépôt du dossier simap** : ZIP, PDF, Word ou Excel. L'IA (`claude-opus-5-5`, modifiable avec `DOSSIER_MODEL`) remplit une fiche avec dates, lots, critères pondérés, conditions, garanties, quantités, points d'attention, liste de contrôle et adéquation par entreprise.
- **Accès aux documents** : simap ne les rend accessibles qu'avec un compte fournisseur. Le téléchargement reste donc manuel ; demander à simap un accès officiel avant toute automatisation.

### Étape 4 — Tableau de bord
- Liste des nouveaux projets par entreprise, triés par note.
- Filtres : canton, commune, type, échéance.
- ✅ Carte des projets (29.10.2026) : page « Carte », points sur le fond swisstopo, base et rayon de l'entreprise choisie.
- Fiche projet avec le lien vers l'avis officiel.

### Étape 5 — Agent de contact et de rédaction ✅

- **Fiche entreprise** : renseignements administratifs (raison sociale, IDE, signataire, RC, effectif, certifications, présentation).
- **Préparer avec l'IA**, sur la fiche d'un projet, entreprise par entreprise (`offer_drafts`, modèle `OFFER_MODEL`, par défaut `claude-opus-5-5`) :
  - appel d'offres : lettre d'accompagnement, organisation et méthodologie, présentation des références, pièces à joindre, questions à l'adjudicateur, points à vérifier ;
  - mise à l'enquête : e-mail et courrier à l'architecte, relance prévue.
- **Brouillon modifiable**, avec un statut (brouillon, prêt, envoyé) et un export Word. L'e-mail s'ouvre dans la messagerie de l'utilisateur. Rien n'est envoyé automatiquement.
- **Page « À valider »** : tous les brouillons à relire.
- ✅ Brouillon automatique pour chaque opportunité vaudoise (28.10.2026) : chaque matin à 5h45 UTC (fonction `daily-drafts`), un brouillon pour chaque projet vaudois pertinent ou très pertinent des 3 derniers jours, une tâche par entreprise ; le bouton « Préparer les brouillons de la semaine » applique les mêmes règles (`AUTO_DRAFTS`).
- ✅ N° officiel du dossier (29.10.2026) : n° CAMAC, FRIAC, SATAC ou simap affiché dans la liste et la fiche des projets, et cité par l'IA dans l'objet et le texte des e-mails.
- **Envoi** : boîte Infomaniak de chaque entreprise (SMTP, mot de passe chiffré AES-256-GCM, table `company_mail_settings` sans accès navigateur). « Valider et envoyer » envoie depuis l'adresse de l'entreprise, avec une copie cachée. Le statut passe à « envoyé ».
- **Reste manuel** : le dépôt de l'offre sur simap (engagement juridique). L'e-mail de l'architecte est cherché automatiquement depuis le 29.10.2026 (carnet des architectes, Étape 6), sauf pour Vaud et Genève où les sources ouvertes ne donnent pas l'architecte.
- **Aucune invention** : l'IA ne crée pas de références ni de chiffres. Ce qui manque est marqué « [à compléter] ». Les prix restent à l'entreprise.

Prévu à l'origine :
- Il identifie l'interlocuteur (architecte, mandataire, pouvoir adjudicateur) et ses coordonnées professionnelles.
- Il rédige un brouillon personnalisé (e-mail ou lettre PDF) avec la bonne entreprise et les bonnes références.
- L'utilisateur valide, puis le message part depuis la boîte de l'entreprise.

### Étape 6 — Suivi commercial
- ✅ Statuts après l'envoi (29.10.2026) : en attente → réponse reçue → visite → devis envoyé → gagné / perdu, avec montant en CHF, note et prochaine action (page « Suivi », colonnes `outcome*` de `offer_drafts`). La première réponse et le premier devis restent datés même si l'affaire est perdue ensuite.
- ✅ Relances proposées automatiquement (29.10.2026) : chaque matin à 6h15 UTC (fonction `daily-followups`), relance des prises de contact restées sans réponse après `FOLLOWUP_DAYS` jours (10 par défaut), et relance « permis délivré » dès que la couche CAMAC indique la décision communale d'un projet vaudois déjà contacté. Relecture, « Écarter » ou « Valider et envoyer » dans la section « Relances » de la page « À valider » ; rien ne part sans clic.
- ✅ Statistiques (29.10.2026) : page « Statistiques » sur 30 jours, 90 jours ou 12 mois. Taux de réponse et de réussite et CHF gagnés par entreprise, par canton et par source, communes et architectes qui répondent le plus. Calcul en base (fonctions SQL), sans limite de lignes.
- ✅ Tableau de bord : actions à faire aujourd'hui ou en retard, devis en cours.
- ✅ Carnet des architectes (29.10.2026) : page « Architectes », une fiche par bureau reliée aux projets FR et NE à chaque collecte, classée par projets pertinents des 90 derniers jours, avec l'historique des envois et des notes. L'e-mail professionnel est cherché par l'IA avec la recherche web (`claude-sonnet-5-5`, 30 bureaux chaque matin à 6h30 UTC avec la fonction `daily-architects`, une fois par 90 jours) sur le site du bureau ou un annuaire professionnel, vérifié sur la page source, puis reporté sur les prises de contact sans destinataire.
- ✅ Dossier administratif avec alertes (29.10.2026) : attestations AVS, SUVA, impôts, LPP, CCT, RC, registre du commerce et poursuites déposées dans la fiche de chaque entreprise (dépôt privé `documents`, table `company_documents`), alerte sur le tableau de bord 30 jours avant l'échéance, pièces couvertes cochées par l'IA dans la liste des offres et signalées sur la page de l'offre. `expiringDocuments(client, jours)` sert aussi au récapitulatif du matin.
- ✅ Agenda des échéances (29.10.2026) : page « Agenda » sur 60 jours (délais d'offre des appels d'offres pertinents, dates clés des dossiers avec les visites obligatoires, fins d'enquête des projets avec brouillon, actions du suivi, attestations à renouveler) et flux iCalendar `/api/agenda.ics` protégé par un jeton secret régénérable, pour s'abonner depuis Apple Calendrier ou Infomaniak Calendar.
- ✅ Récapitulatif du matin (29.10.2026) : e-mail interne à l'équipe chaque matin à 6h45 UTC (fonction `daily-digest`) avec les nouveaux projets pertinents par entreprise depuis le dernier envoi, les brouillons et relances à valider, les échéances des 7 prochains jours, les documents à renouveler et les actions du suivi en retard. Réglages (activation, destinataires, boîte d'envoi d'une entreprise) et envoi de test dans la page « Paramètres » ; rien ne part s'il n'y a rien à signaler.
- ✅ Rayon d'intervention et carte (29.10.2026) : la localité de base de chaque entreprise est située avec le service de recherche de geo.admin.ch (MN95) à l'enregistrement de la fiche, et chaque matin pour celles qui manquent. Le rapprochement (vue `project_matches`) écarte les projets plus loin que le rayon, à vol d'oiseau ; les projets sans coordonnées (simap) restent proposés. Les communes prioritaires passent en tête dans « Projets » (badge « Commune prioritaire ») et dans les brouillons automatiques. Page « Carte » (Leaflet, fond gris swisstopo) : projets récents filtrés par entreprise, type, canton et période, avec la base et le cercle du rayon.
- ✅ Aide au chiffrage (29.10.2026) : bibliothèque de prix unitaires par entreprise (table `price_items`, import Excel ou CSV) et, sur chaque appel d'offres, rapprochement par l'IA des positions de la série de prix déposée avec cette bibliothèque (tâche `estimate`, table `estimates`). Les prix viennent toujours de la bibliothèque, jamais de l'IA ; les positions sans équivalent restent à chiffrer. Tableau modifiable et export Excel avec la ligne TOTAL.
- ✅ Comptes de l'équipe (29.10.2026) : page « Équipe » (`/equipe`, choix du mot de passe sur `/mot-de-passe`) avec invitation par e-mail (Supabase Auth), choix du mot de passe à l'arrivée, rôles administrateur / membre (table `profiles`) vérifiés côté serveur, retrait d'un membre. Brouillons attribués à un membre (filtre « Mes brouillons » dans « À valider ») et notes de l'équipe sur chaque projet (table `project_notes`). Le nom de l'utilisateur s'affiche dans le menu.

## Ce qu'il faut de ta part

1. **La liste de tes entreprises** : nom, métiers et zone d'intervention.
2. **Une clé API Anthropic** (console.anthropic.com), que tu colles toi-même dans le fichier `.env.local`.
3. **Un compte Supabase**, au moment de la mise en ligne.
4. **Les demandes d'autorisation** pour VS, FR, NE (et l'accès étendu pour GE) : je rédige les mails, tu les envoies.
5. **Une copie du mail d'autorisation InfoCamac**, à ranger dans `docs/autorisations/`.

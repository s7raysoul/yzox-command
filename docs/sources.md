# Sources de données — Yzox-Command

Recherche vérifiée le 28.10.2026 par requêtes réelles, sans compte ni login.
Périmètre : **Vaud, Fribourg, Valais, Genève, Neuchâtel**, plus les marchés publics (simap.ch).

## Vue d'ensemble

| Source | Où | Accès | Architecte / requérant ? | Volume | Feu vert juridique |
|---|---|---|---|---|---|
| **Valais** | Bulletin officiel sur amtsblattportal.ch, rubrique BA-VS05 | API XML gratuite, sans clé | ✅ oui, avec propriétaire, parcelle et coordonnées | ~112 / semaine (~76 en français) | ⚠️ API déclarée « libre », mais robots.txt l'interdit : confirmation à demander |
| **Fribourg** | Feuille officielle en ligne (fo.fr.ch) | Pages HTML gratuites, chaque vendredi | ✅ oui, avec propriétaire, coordonnées et n° FRIAC | 60–80 / semaine | ⚠️ aucune CGU, et les robots d'IA sont bloqués : autorisation à demander |
| **Vaud** | CAMAC | Application de consultation et couche géo quotidienne (en secours depuis le 1.12.2026 : son service de carte WMS, autorisé par l'État le 3.12.2026) | ⏳ à confirmer dans l'application CAMAC | ~75 / semaine | ✅ autorisation écrite InfoCamac (toutes les données, toutes les entreprises) |
| **Genève** | SITG, jeu de données ouvert SIT_AUTOR_DOSSIER | API gratuite, usage commercial autorisé | ❌ non : type, description, statut et point seulement | ~35 demandes DD/DP/M + ~110 APA / semaine | ✅ licence ouverte, avec la mention « Données SITG » |
| **Neuchâtel** | SITN : WFS et PDF d'avis SATAC | WFS gratuit, sans login | ✅ dans le PDF d'avis (requérant, auteur des plans) | ~34 / semaine | ⚠️ fair use de 20 requêtes/min ; un contact préalable « peut être nécessaire » |
| **Marchés publics** | simap.ch | API officielle gratuite | ✅ pouvoir adjudicateur et son e-mail | ~150 appels d'offres construction / 30 jours sur les 5 cantons | ✅ usage commercial autorisé, mention obligatoire |

---

## Valais — la meilleure source

- **Endpoint (liste)** : `https://amtsblattportal.ch/api/v1/publications/xml?publicationStates=PUBLISHED&tenant=kabvs&subRubrics=BA-VS05&publicationDate.start=AAAA-MM-JJ&publicationDate.end=AAAA-MM-JJ&pageRequest.size=100&pageRequest.page=0`
- **Détail** : `https://amtsblattportal.ch/api/v1/publications/{id}/xml` (existe aussi en `/pdf` et en JSON).
- **Documentation** : https://amtsblattportal.ch/docs/api/
- **Rythme** : publication en lot chaque vendredi (~100–125 avis). Délai d'opposition de 30 jours.
- **Champs** : commune et n° OFS, titre du projet, n° eConstruction, requérant, auteur des plans (personne et entreprise), propriétaire(s), parcelle(s), coordonnées LV95, zone, dérogations, date limite d'opposition. **Pas de rue** : il faut géocoder à partir des coordonnées.
- **Langue** : avis en français et en allemand (Haut-Valais). On peut filtrer par langue ou par commune.
- **À ne pas utiliser** : eConstruction, qui exige un SwissID et interdit la reproduction.
- **Démarche** : confirmer l'usage commercial de l'API auprès de la Chancellerie (STK-eAB@admin.vs.ch).

## Fribourg

- **Source** : la Feuille officielle en ligne, gratuite (seule la version papier est payante). La version en ligne fait foi.
  - Rubrique « Permis de construire et de démolir » : `https://fo.fr.ch/archive/{année}/{n°}/21`, avec une page par district (7 districts).
  - PDF du numéro : `https://fo.fr.ch/system/files/issues/pdfs/FO_{année}-{n°}-interactif.pdf`
- **Rythme** : chaque vendredi à 7h. L'enquête dure 14 jours (30 pour certains projets). La date de début est celle du numéro.
- **Champs** : commune, rue, coordonnées LV95, architecte ou mandataire (nom et adresse), propriétaire ou requérant, objet, article RF, n° FRIAC.
- **Format** : tableau HTML régulier à analyser. Pas d'API, et le flux RSS est vide.
- **Complément ouvert** (licence ouverte, mention « © Etat de Fribourg ») : la couche FRIAC `https://maps.fr.ch/ags/rest/services/OpenData/Demandes_de_permis_de_construire_en_traitement/FeatureServer/0`. Elle a **2 à 5 semaines de retard** sur la Feuille officielle : elle ne sert pas à détecter les projets, mais à suivre les décisions.
- **Démarche** : robots.txt bloque nommément les robots d'IA. Il faut demander une autorisation écrite à la Chancellerie d'État avant toute collecte automatique.

## Vaud

- **Autorisation** : InfoCamac a donné son accord écrit pour toutes les données et toutes les entreprises. **Garder une copie du mail dans `docs/autorisations/`.**
- **Application de consultation CAMAC** : https://prestations.vd.ch/pub/actiscamac/101091 (application web, interface interne non documentée). Il reste à vérifier qu'elle donne bien le propriétaire et l'auteur des plans.
- **Couche géo quotidienne** : `https://www.ogc.vd.ch/public/rest/services/OGC/wmsVD/MapServer/537/query`, sans authentification, 2000 résultats par requête.
  - Champs : NO_CAMAC, NO_FAO, DATE_ENQUETE, NATURE, DESCRIPTION, DECISION_COMMUNALE, DATE_DECISION, ETAT, point (EPSG:2056).
  - Cette couche est diffusée par la DCG : vérifier que l'autorisation CAMAC la couvre, sinon écrire à info.diffusion@vd.ch.
  - **En panne depuis le 1.12.2026** (« HTTP 404 sur www.ogc.vd.ch » ; `/query` répondait 403). La collecte l'essaie quand même en premier à chaque passage (une requête) : quand elle reviendra, tout repartira seul.
- **Service de carte (WMS) de la même couche, en secours** : `https://www.ogc.vd.ch/public/services/OGC/wmsVD/MapServer/WMSServer`, couche `vd.demande_permis_construire` (WMS 1.3.0).
  - **Autorisation** : réponse de l'État de Vaud au patron, 3.12.2026 : problème de serveur, le WMS peut être utilisé sans autre (texte rangé dans `docs/autorisations/`).
  - **Ce qu'on lit** : une requête `GetFeatureInfo` sur tout le canton (image de 3 × 3 pixels, interrogée en son centre), au format `application/vnd.esri.wms_raw_xml` (le seul qui donne le point : `application/geo+json` ne le donne pas), filtrée par le paramètre propre à ArcGIS `LAYERDEFS` sur `ETAT = 'Enquête publique en cours'`, plafond `FEATURE_COUNT` de 1500. Essai du 3.12.2026 : 377 enquêtes en cours en une requête de 4 secondes (environ 850 Ko). Mêmes champs et même point exact que la couche REST : sur les 71 projets déjà connus de la base locale, positions et dates identiques. La commune se déduit donc du point comme avant.
  - Le suivi des décisions de permis passe par le même secours : `LAYERDEFS` sur `NO_CAMAC IN (…)`, par tranches de 100 n° CAMAC.
  - **Ce qu'on ne fait pas** : lire la couche sans filtre (plus de 150 000 objets depuis 2001), découper le canton en emprises, appeler `GetCapabilities` (1,4 Mo) à chaque passage.
  - **Charge** : un matin normal, 1 requête à la couche REST (en panne, elle répond tout de suite) puis 1 requête au WMS après une pause de 1,5 seconde ; pour les décisions, de même, une requête par tranche de 100 projets suivis, une à la fois. Code : `src/collectors/vd-wms.ts`. Les Réglages disent « Collecté …, par un chemin de secours » avec la raison, jamais « Échec de la collecte ».
- **FAO vaudoise** (faovd.ch, éditeur Impactmédias) : avis complets avec propriétaire et auteur des plans, mais l'abonnement coûte 89 CHF/an et les CGU limitent l'usage au cadre personnel. **L'autorisation CAMAC ne couvre pas la FAO.** On ne l'utilise que si la CAMAC ne fournit pas les noms.

### Vaud : les plans d'enquête publiés en ligne (recherche du 4.12.2026)

Demande du patron : lire l'auteur des plans dans les plans publiés (exemple `https://map.cartobroye.ch/PDC/<n° CAMAC>_arch.pdf`). Le 4.12.2026, aucune des 392 enquêtes vaudoises en cours n'a d'auteur des plans ni de propriétaire.

- **Cartobroye** : guichet public de l'AISTBV (Association Intercommunale Service Technique Broye Vaudoise, Lucens ; info@aistbv.ch), couche « Police des constructions > Dossiers d'enquête ». 15 communes : Champtauroz, Chavannes-sur-Moudon, Chêne-Pâquier, Chevroux, Grandcour, Hermenches, Lovatens, Lucens, Missy, Montanaire, Rossenges, Valbroye, Villars-le-Comte, Villarzel, Vucherens. Pièces `_arch` et `_geom`, sans connexion ni CAPTCHA, **retirées à la fin de l'enquête**. Des scans sans texte ; le cartouche donne le bureau, son adresse, son téléphone, pas d'e-mail ; le requérant n'y est qu'en signature. Conditions : rien n'est dit sur la reprise. **15 enquêtes en cours sur 392 (3,8 %)**. Accord écrit à demander avant toute lecture automatique régulière.
- **Autres guichets vus** : MapNV (Grandson : architecte et propriétaire en texte dans la couche publique ; Sainte-Croix ; Yverdon), SIGIP (Pully : dossier complet), Ville de Lausanne (plans en PDF par avis ; **toute reprise et tout lien soumis à autorisation écrite**), Cartolacôte / Nyon (**usage commercial interdit**), sites de Prilly, Rolle, Saint-Sulpice, Echallens, Aubonne, Aigle. Ensemble, environ 22 % des enquêtes vaudoises (plancher : la plupart des communes n'ont pas été regardées). Aucune condition lue n'autorise une reprise commerciale.
- **Le droit** (textes lus, pas un avis de juriste) : LATC art. 109 al. 2 et RLATC art. 72 al. 1 : l'avis d'enquête **doit** nommer le propriétaire et l'auteur des plans, et il est publié sur le site de l'État. RLATC art. 72 al. 2 : le dossier est à disposition du public au greffe pendant l'enquête ; la mise en ligne est un choix de la commune. Autorité vaudoise de protection des données (rapport 2022, p. 36) : les plans d'une maison sont des données personnelles, pas des données libres. Donc : ne garder que le **bureau auteur des plans** (un professionnel, contacté un par un pour son propre projet), jamais le plan ni le nom d'un particulier.
- **La voie qui couvre tout le canton** : demander à InfoCamac les champs « auteur des plans » (et « propriétaire ») de l'avis sous une forme lisible. Les plans de la Broye ne sont qu'un complément.
- **Essai fait le 4.12.2026** (accord du patron : 20 plans, 3 dollars au plus, sur le Mac ; branche `plans-vd`, `a9c8d955`, pas fusionnée ; rien écrit dans une base, plans supprimés) : les 15 plans étaient en ligne ; **12 auteurs lus justes, 1 faux, 1 sans auteur (une seule page, une carte), 1 non lu (60 Mo)** ; 9 téléphones, 9 e-mails ; 1 seul des 12 déjà au carnet local ; 0,66 dollar en tout (Sonnet 5.5 : 0,02 à 0,06 dollar par plan ; Haiku 5.5 se trompe quand deux bureaux sont imprimés). Auteurs : 6 architectes (dont 2 indépendants, des personnes), 2 entreprises générales, 2 ingénieurs, 1 opérateur d'antennes, 1 paysagiste. Leçons : la page 1 n'est pas toujours le plan (lire jusqu'à la page 3) ; la moitié des plans sont dessinés à l'ordinateur, pas scannés ; un texte caché dans le PDF a trompé l'IA (lire les pages en image, pas le PDF brut). **Un plan porte la mention « L'utilisation d'application avec IA sur ce document est interdite »** (vue après la lecture) : une lecture automatique régulière ne respecterait pas cette volonté sans l'accord de celui qui publie. **Rien n'est mis en service** tant que l'AISTBV n'a pas donné son accord écrit et que le patron n'a pas décidé.

## Genève

- **Source ouverte** : le jeu de données SITG `SIT_AUTOR_DOSSIER`, mis à jour chaque jour.
  - API : `https://vector.sitg.ge.ch/arcgis/rest/services/SIT_AUTOR_DOSSIER/FeatureServer/0/query` (JSON / GeoJSON, 4000 résultats par requête).
  - Fichiers : `https://extract.sitg.ge.ch/files/SIT_AUTOR_DOSSIER-{csv,geojson,gpkg}.zip`
  - Champs : ID_DOSSIER, TYPE_DOSSIER (DD, DP, M, APA…), NO_DOSSIER, STATUT (ENREGISTREMENT, INSTRUCTION, ACCEPTE, CHANTIER…), DATE_DEPOT, DESCRIPTION, LIEN_SAD (lien vers la fiche SAD Consult), point LV95.
  - Filtres utiles : types DD, DP et M, statuts ENREGISTREMENT ou INSTRUCTION, nouveaux dépôts depuis le dernier passage.
- **Ce qui manque** : requérant, mandataire, parcelle et commune. La FAO genevoise les contient, mais elle est protégée par un CAPTCHA, **qu'on ne contourne pas**.
- **Démarche** : demander à l'Office des autorisations de construire (OAC) un accès structuré qui inclut le requérant et le mandataire. En attendant, l'application affiche le lien SAD Consult de chaque dossier pour une consultation manuelle.

## Neuchâtel

- **WFS** (sans login) : `https://sitn.ne.ch/services/wms?MAP=services&SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=at034_autorisation_construire_pendant` (sortie GML uniquement, EPSG:2056).
  - Champs : commune cadastrale, instance_id (n° SATAC), type de demande, type de construction, description, situation (lieu-dit, rue), debut_enquete, fin_enquete, liens vers l'avis et le plan, point.
  - La couche `at034_autorisation_construire_apres` contient l'historique depuis 2014.
- **PDF d'avis** : `https://sitn.ne.ch/satac_document?id={uuid}&type=at034&doctype=avis`. Il contient parcelle(s), coordonnées, requérant(s), auteur(s) des plans avec adresse, zone et dérogations. Il faut un PDF par dossier, soit ~35 par semaine.
- **Rythme** : chaque vendredi.
- **Limite** : la procédure simplifiée avec accord des voisins n'est pas publiée, donc elle est invisible.
- **Démarche** : écrire au SITN (sitn@ne.ch) ou au support SATAC (satac.support@ne.ch) pour valider l'usage. Mention « © SITN » obligatoire.

## Les plans d'enquête en ligne à Fribourg, Neuchâtel et Genève (recherche du 4.12.2026)

Demande du patron (4.12.2026) : qu'un agent ouvre chaque nouvelle mise à l'enquête, télécharge les plans et prépare un devis. Recherche en lecture seule, sans compte, aucune protection contournée ; rapport complet hors du dépôt (`hors-depot/plans-autres-cantons/`). Pour Vaud : plus haut, « Vaud : les plans d'enquête publiés en ligne ».

- **Fribourg** : depuis le 20.11.2026, le dossier complet de chaque enquête (plans compris) est consultable sur fr.ch, page « Mises à l'enquête publique des demandes de permis de construire » du SeCA, par commune ou par n° FRIAC (environ 300 dossiers à l'enquête ; 10 n° FRIAC cherchés, 10 trouvés dans la liste). **La fiche est derrière un CAPTCHA** posé « pour protéger ce contenu contre les accès automatisés » : on n'y touche pas. Mentions légales de fr.ch : « Toute reproduction est subordonnée à l'autorisation écrite préalable ». Demande à faire au SeCA.
- **Neuchâtel** : la loi (LConstr. art. 34 al. 7) met les dossiers « en libre accès » pendant le délai d'opposition. En pratique, sur 183 enquêtes en cours : 30 ont un plan libre, mais c'est le **plan de situation du géomètre** (champ `lien_plan` du SITN, déjà joint aux devis : il situe, il ne chiffre pas) ; 34 ont le dossier de la Ville de Neuchâtel (champ `lien_dossier`), dont le fichier est **derrière une vérification anti-robot (ALTCHA)** ; le dossier SATAC complet demande un compte. Plans d'architecte lisibles par une machine : aucun.
- **Genève** : **aucun plan en ligne** (0 sur 10). Les plans se consultent à l'OAC, sur rendez-vous et pièce d'identité, ou par une demande de copie (LCI art. 3, RCI art. 18). **Correction de ce document** : la fiche publique SAD Consult donne, sans CAPTCHA, le mandataire, le requérant, le propriétaire, la parcelle et la commune (lisible pour 3 dossiers sur 10, les 7 autres trop récents) ; conditions de ge.ch : usage commercial « soumis à autorisation écrite préalable de l'État de Genève ». Demande à faire à l'OAC.
- **Conséquence** : nulle part dans ces trois cantons un agent ne peut télécharger régulièrement des plans d'architecte sans l'accord de celui qui publie. Là où les vrais plans sont en ligne (Fribourg, Ville de Neuchâtel), une vérification anti-robot a été posée exprès. Le chemin permis aujourd'hui : un lien dans la fiche du chantier vers la page officielle du dossier, ouvert par une personne, qui dépose ensuite les plans dans l'application.

## Marchés publics — simap.ch

- **API officielle** (OpenAPI) : documentation sur https://www.simap.ch/api-doc/
- **Recherche** : `GET https://www.simap.ch/api/publications/v2/project/project-search?projectSubTypes=construction&newestPubTypes=tender&orderAddressCantons=VD&orderAddressCantons=FR&orderAddressCantons=VS&orderAddressCantons=GE&orderAddressCantons=NE&newestPublicationFrom=AAAA-MM-JJ`
  - Filtres : `cpvCodes`, `bkpCodes` (CFC), `processTypes`… Pagination par `lastItem`, 20 résultats par page.
- **Détail** : `GET https://www.simap.ch/api/publications/v1/project/{projectId}/publication-details/{publicationId}`. Il donne le délai de remise des offres, le CPV, la description, le pouvoir adjudicateur avec son e-mail, les critères, etc.
- **Conditions** : gratuit, usage commercial autorisé, données non modifiables. **Mention obligatoire** : « Ceci n'est pas une publication officielle ; les données de simap.ch font foi ». Une redevance pourrait être introduite plus tard, avec un préavis d'un mois.
- **Limites** :
  - Les documents d'appel d'offres exigent un compte simap ; c'est l'utilisateur qui les télécharge.
  - Les marchés de gré à gré et sur invitation n'y figurent généralement pas.

## Répertoire officiel des localités (swisstopo) — le canton des bureaux d'architectes

Sert à une seule chose : donner le canton d'un bureau d'architectes à partir du numéro postal et de la localité de son adresse (table `npa_localites`, fonction `canton_de_adresse`). Vérifié et chargé le 4.12.2026 (migration `20261205100000_repertoire_des_localites`).

- **Jeu de données** : « Répertoire officiel des localités » (Amtliches Ortschaftenverzeichnis mit Postleitzahl und Perimeter), Office fédéral de topographie swisstopo. Page : https://www.swisstopo.admin.ch/fr/repertoire-officiel-des-localites
- **Fichier** : `https://data.geo.admin.ch/ch.swisstopo-vd.ortschaftenverzeichnis_plz/ortschaftenverzeichnis_plz/ortschaftenverzeichnis_plz_2056.csv.zip` (trouvé par l'API STAC `https://data.geo.admin.ch/api/stac/v1/collections/ch.swisstopo-vd.ortschaftenverzeichnis_plz/items`). CSV de 5719 lignes, séparateur `;`, colonnes `Ortschaftsname;PLZ4;Zusatzziffer;ZIP_ID;Gemeindename;BFS-Nr;Kantonskürzel;Adressenanteil;E;N;Sprache;Validity`. État chargé : 1.12.2026.
- **Mise à jour** : « Une version actualisée est publiée le premier jour de chaque mois. » La base garde l'état chargé ; pour le renouveler, une nouvelle migration remplace les lignes de l'ancienne source, puis `select public.architectes_canton_recalculer();`.
- **Licence** : conditions d'utilisation des géodonnées et géoservices gratuits (OGD) de swisstopo, version du 1.3.2021, https://www.swisstopo.admin.ch/fr/conditions-utilisation-geodonnees-et-geoservices-gratuit :
  > « Les géodonnées et les géoservices gratuits de swisstopo peuvent être utilisés, distribués et rendus accessibles. En outre, ils peuvent être enrichis et transformés et être également utilisés à des fins commerciales. »
  > « Une indication de la source est obligatoire. »
- **Mention** à afficher là où le canton déduit est montré (et en cas de transmission) : « Office fédéral de topographie swisstopo » (ou « ©swisstopo »).
- **Ce qu'on en garde** : numéro postal, localité, canton, part des adresses (4233 lignes). Pas les communes, ni les coordonnées. Les 20 lignes du Liechtenstein (canton vide) sont laissées de côté.
- **Ce qu'on lit, sans rien deviner** (`canton_de_adresse_detail` dit la raison) :
  - un numéro postal d'un seul canton donne ce canton ; un numéro de plusieurs cantons (170) donne celui de la localité, si elle n'est que dans un canton ;
  - une localité à cheval sur deux cantons (une commune voisine la touche par un bout) prend le canton qui porte **au moins 95 % de ses adresses** (Domdidier FR 99,9 %, Le Landeron NE 98,1 %) ; en dessous, aucun canton (Couvet NE 94,5 %). Règle de l'orchestrateur, 4.12.2026 ;
  - une localité écrite avec une précision entre parenthèses dans le répertoire (« Chapelle (Glâne) ») se compare aussi sans elle, seulement s'il ne reste qu'une localité possible pour le numéro ;
  - « 1000 Lausanne 12 » se lit tel quel : le répertoire nomme ces localités « Lausanne 12 ».
  - Les numéros de cases postales d'entreprise (2001 Neuchâtel, 1708 Fribourg, 1211 Genève) ne sont pas dans le répertoire : aucun canton.

## Plan B payant

- **Batimag** (version romande de Baublatt, Infopro Digital) : 55 CHF/mois pour les permis de toute la Suisse sur 30 jours, avec export CSV ; option appels d'offres à +15 CHF/mois. L'offre Xplorer annonce des « interfaces API », sans prix public. Utile en complément si un canton refuse.

## Règles communes pour les collecteurs

- **Cadence** : un passage par jour, ou le vendredi pour VS, FR et NE ; moins de 20 requêtes par minute ; mise en cache.
- **Identification** : un User-Agent honnête qui nomme l'application et donne un contact. Ne jamais se faire passer pour un navigateur.
- **Ne jamais contourner** un CAPTCHA (FAO GE), un login (eConstruction VS, documents simap) ou un paywall (FAO VD).
- **Mentions de source** affichées dans l'application : simap (phrase officielle), « Données SITG », « © Etat de Fribourg », « © SITN », « Office fédéral de topographie swisstopo » (canton des architectes).
- **Protection des données (LPD)** : les noms de particuliers sont des données personnelles. On stocke le minimum, on purge les projets anciens, et on contacte en priorité l'architecte ou le mandataire (un contact professionnel).

## Annuaire des architectes par canton (recherche du 4.12.2026)

Demande du patron : chercher tous les architectes par canton. Aucune liste officielle ne donne à la fois le bureau, l'adresse et l'e-mail. Relevé complet dans la conversation de l'orchestrateur du 4.12.2026 ; l'essentiel :

| Source | Ce qu'elle contient | Conditions | Verdict |
|---|---|---|---|
| **Registre du commerce ouvert** (`https://lindas.admin.ch/query`, graphe `https://lindas.admin.ch/foj/zefix` ; Office fédéral du registre du commerce) | **Entreprises actives** : raison sociale, forme, n° IDE, but, rue, code postal, localité, canton. Ni téléphone, ni e-mail, ni site. VD/FR/GE/NE : 1 622 dont le nom dit « archit… » (VD 740, GE 526, FR 266, NE 90) ; 4 424 en comptant le but | opendata.swiss : « Utilisation libre. Obligation d'indiquer la source. […] à des fins commerciales » | **La base de l'annuaire.** Afficher « Source : Zefix, Office fédéral du registre du commerce » |
| Genève : tableau des mandataires professionnellement qualifiés (ge.ch, PDF) | **Personnes** (environ 1 345 architectes) avec leur entreprise ; ni adresse, ni téléphone, ni e-mail | ge.ch : usage commercial « soumis à autorisation écrite préalable de l'État de Genève » | Complément possible **après accord écrit** (cai.secretariat@etat.ge.ch) |
| Neuchâtel : registre des architectes et ingénieurs (ne.ch, PDF) | **Personnes** avec la localité de leur **domicile** ; ni bureau, ni coordonnées | « Les données officielles peuvent être obtenues exclusivement auprès du service des bâtiments. » | **Ne pas importer** sans accord écrit (service.batiments@ne.ch) |
| Vaud : liste des mandataires qualifiés de la CAMAC | Supprimée fin juin 2024 (la Chambre des architectes renvoie au REG) | — | N'existe plus |
| Fribourg | Aucune liste cantonale publiée trouvée | — | Les avis de la Feuille officielle restent la meilleure source |
| UPIAV (Vaud), annuaire des membres | 141 **bureaux** avec adresse, téléphone, **e-mail**, site | Rien n'est dit sur la réutilisation | Seule source avec e-mails : **accord écrit à demander** |
| REG, annuaire SIA, FAS | Personnes ou bureaux, par recherche | Rien sur l'extraction ; à demander | Consultation à la main ; pas d'import sans réponse écrite |
| architectes.ch, local.ch / search.ch | Bureaux | Reproduction ou collecte automatique interdite | **À écarter** |
| OpenStreetMap | 71 bureaux sur les quatre cantons | ODbL | Trop incomplet |

Droit (textes lus, pas un avis de juriste) : la loi sur la protection des données ne protège que les personnes physiques (un nom de personne reste une donnée personnelle, même dans une raison individuelle) ; devoir d'informer (art. 19), droit de s'opposer (art. 30 : prévoir une marque « ne plus contacter » par fiche). Loi contre la concurrence déloyale, art. 3 al. 1 let. o : pas de publicité de masse par e-mail sans consentement. L'annuaire sert donc à **retrouver un bureau et lui écrire un par un, avec validation humaine**, jamais à lancer une campagne à tout un canton. Manquent au registre du commerce : les architectes indépendants qui n'y sont pas inscrits (d'où l'ajout à la main).

### Registre du commerce : import d'un coup (lot « import-annuaire », 4.12.2026)

Usage : un script lancé à la main (`pnpm annuaire:importer`, jamais par l'application) lit, une seconde après l'autre, une requête par canton (VD, FR, GE, NE) : les entreprises dont la raison sociale contient « archit » (insensible à la casse), sans le but, sans tri, bornées à 5 000 lignes (une réponse qui atteint la borne est refusée). Mesuré le 4.12.2026 : 0,3 à 1,3 s par canton ; une fois, une requête a dépassé 30 s (le script réessaie une fois après 10 s, sinon s'arrête sans rien écrire). Mêmes conditions que la recherche par nom ci-dessous (utilisation libre, source indiquée sur la fiche) ; quatre requêtes par lancement : un usage sobre. Code : `src/architects/import-annuaire.ts`.

### Registre du commerce : recherche par nom (lot « recherche-par-nom », lu le 4.12.2026)

Usage : sur l'écran **Architectes**, quand on cherche un nom, une requête au registre ouvert par recherche envoyée (touche Entrée, jamais à chaque lettre), trois lettres au moins, 20 entreprises montrées au plus ; une petite mémoire garde une même recherche dix minutes, mais seulement à l'intérieur d'un même processus : sur le Mac, le retour sur la page ne relance rien ; chez l'hébergeur, où chaque requête a son propre processus, il faut compter une requête au registre par affichage de la page avec un nom cherché (y compris un retour sur la page ou son rafraîchissement) ; ajout d'une entreprise : elle est relue par son numéro IDE (une requête). Code : `src/architects/registre.ts`.

Conditions lues :
- Fiche du jeu de données, `https://opendata.swiss/fr/dataset/zefix-zentraler-firmenindex` (« Zefix - Index central des raisons de commerce », éditeur : Office fédéral du registre du commerce, actualisé chaque jour) : symbole **« Utilisation libre. Obligation d'indiquer la source. »**
- Conditions d'utilisation d'opendata.swiss, `https://opendata.swiss/fr/terms-of-use` : pour ce symbole, « Vous pouvez utiliser ce jeu de données à des fins commerciales. L'indication de la source (auteur, titre et lien vers le jeu de données) est obligatoire. »
- LINDAS, `https://lindas.admin.ch/` et `https://lindas.admin.ch/sparql/` : aucune limite chiffrée publiée (ni nombre de requêtes, ni délai, ni taille de réponse, ni User-Agent exigé) ; « Before running larger or automated queries, please check the LINDAS knowledge base for efficient SPARQL usage and fair use guidance » ; la base de connaissances (page Confluence liée depuis ces pages) n'a pas pu être lue (page vide pour un lecteur automatique) ; en cas d'accès restreint : le Service Desk LINDAS.
- Conclusion : rien n'interdit cet usage (quelques requêtes par jour, à la demande d'un membre). Mention affichée sous les résultats et sur la fiche : « Source : Zefix – Index central des raisons de commerce, Office fédéral du registre du commerce », avec le lien vers la fiche opendata.swiss. Requêtes envoyées avec l'identification honnête des collectes (`src/collectors/http.ts`).

Ce que donne le registre, vérifié : raison sociale (parfois tout en minuscules), forme juridique (en français), n° IDE, rue (parfois sur deux lignes, « c/o … »), code postal, localité, canton (`schema:addressRegion`) ; seules les entreprises actives (une raison sociale peut finir par « en liquidation » : signalé à l'écran). Pas de recherche par mots dans le service (pas d'index de texte) : filtre `REGEX` insensible à la casse, chaque lettre étant remplacée par une classe fixe de ses formes accentuées.

Vitesse mesurée le 4.12.2026 (depuis le Mac ; nom courant, nom rare, nom avec « & », avec accents, avec apostrophe) : un nom présent sort en 0,3 à 0,6 s (le service s'arrête aux premières réponses) ; un nom absent oblige à tout parcourir : un canton 0,4 à 1,1 s, les quatre cantons de l'application 2,3 à 2,5 s, **le reste de la Suisse 8,7 à 8,9 s**, toute la Suisse d'un coup 10,4 s ; un tri côté service (ORDER BY) porte la même recherche à 8 à 10 s. D'où : par défaut, le canton choisi ou Vaud, Fribourg, Genève, Neuchâtel (délai 6 s) ; le reste de la Suisse seulement sur un appui de plus (« plus lent », délai 12 s) ; le tri se fait dans l'application. Une entreprise par numéro IDE : 0,07 à 0,1 s. Savoir si le but de l'entreprise dit « archit… » (calculé par le service, seul « vrai » ou « faux » revient) : mesuré sans effet sensible, ±0,1 s sur les mêmes recherches ; les architectes passent donc en premier, parmi les 42 lignes au plus que rend le service (pour un nom très courant, le service choisit ces lignes : un architecte peut rester hors de la liste ; préciser le nom).

### Registre du commerce : capital, inscription et personnes (lot « recherche qui trouve », lu le 4.12.2026)

Besoin : la recherche complète (« Tout chercher sur ce bureau ») doit noter le capital, la date d'inscription, les personnes inscrites avec leur fonction, leurs parts et leur signature. Le registre ouvert (LINDAS) ne les donne pas.

**Extraits cantonaux par n° IDE** (adresses données par le site Zefix pour chaque entreprise) :
- Fribourg : `https://adm.appls.fr.ch/hrcmatic/extract?companyOfsUid=CHE-…` ; Genève : `http://app2.ge.ch/ecohrcinternet/extract?lang=FR&companyOfsUid=CHE-…` ; Neuchâtel : `https://rcnet.ne.ch/extract?companyOfsUid=CHE-…` ; Vaud : `https://prestations.vd.ch/pub/101266/extract?…` (**jamais ouvert**).
- Forme : une application qui se remplit dans le navigateur. La page seule est vide (un essai par canton, FR, GE, NE, le 4.12.2026, fichiers supprimés) ; son service de données (`api/public/…`) répond **403** à toute lecture hors navigateur, dans les trois cantons. On s'arrête là : on ne contourne pas. La lecture de page de l'IA ne lance pas le JavaScript : lui donner l'adresse ne servirait à rien (une page vide, payée).
- Conclusion : **pas utilisé**.

**Feuille officielle suisse du commerce (FOSC)**, interface officielle du SECO, `https://amtsblattportal.ch/api/v1/publications` :
- Conditions : `https://amtsblattportal.ch/docs/api/`, « 1.1. Terms of use — The API is freely accessible for anyone to use. »
- Forme : la liste par mot-clé (le n° IDE `CHE-123.456.789`, rubrique HR) en XML, puis chaque publication en XML (`…/publications/{id}/xml`) : capital nominal structuré, date du journal, siège, forme, et le texte publié (personnes avec origine, domicile, fonction, parts, signature).
- Couverture : depuis septembre 2018. Essai du 4.12.2026 sur trois bureaux de la base locale : Fribourg, une publication (2022, modification, capital donné) ; Genève et Neuchâtel, aucune (pas de changement depuis 2018).
- Usage (src/architects/fosc.ts) : seulement à la demande (« Tout chercher sur ce bureau »), une liste et quatre publications au plus, l'une après l'autre. Le code retire du texte l'origine, le domicile, la nationalité, la naissance et les adresses (`texteFoscSansPrive`, puis le contrôle « texte privé ») avant de le donner à l'IA et avant d'écrire quoi que ce soit.
- Conclusion : **la source officielle choisie**, lue par le code (voie « le code lit »).

**Annuaires d'entreprises** (conditions lues le 4.12.2026) — tous **exclus** de la recherche par l'IA (sites interdits, `src/architects/sites-interdits.ts`) :
- moneyhouse.ch (`/fr/terms`) : « utilisation personnelle et non commerciale » ; « son extension à d'autres systèmes requièrent l'accord exprès de Moneyhouse » ; données à ne pas transmettre à des tiers.
- help.ch (`/agb.cfm`) : robots, moissonnage et entraînement d'IA interdits (ch. 9, lu par résumé : page tronquée).
- northdata (`/_agb`) : lecture par scripts interdite (« scraping »), sauf par leurs interfaces.
- easymonitoring.ch : conditions illisibles (le serveur refuse : 403) ; business-monitor.ch : serveur indisponible (503). Exclus par prudence.
- zefix.ch / zefix.admin.ch : application dans le navigateur, sans conditions lisibles sans JavaScript ; pas lue (la même information vient de LINDAS et de la FOSC).

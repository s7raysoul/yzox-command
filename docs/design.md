# Design d'Erigo (aujourd'hui)

Ce document décrit l'interface telle qu'elle est dans le code. Chaque règle renvoie au fichier ou au test qui la tient : si
le code change, c'est lui qui a raison, et ce document se corrige. Rien ici ne vaut pour l'espace du client (pages `.vitrine`,
PDF, e-mails, exports) : il est figé (voir « L'espace du client »).

## 1. La coque : trois onglets

Fichier : `src/app/(app)/_coque/navigation.ts`.

- **Au téléphone**, trois onglets en bas : **Aujourd'hui** (`/`), **Chantiers** (`/chantiers`), **Chercher** (`/chercher`).
  L'onglet Chercher s'allume aussi sur les outils (Délais, Architectes, Clients, Carte, Statistiques, Entreprises, Prix
  d'achat, Équipe, Réglages). Pas de quatrième onglet : Prix d'achat est une ligne de Chercher, juste sous « Entreprises et
  prix ».
- Les pastilles d'entreprise du haut sont cachées sur les pages communes au groupe : Prix d'achat et Architectes
  (`pageDuGroupe`, `_coque/en-tete.tsx`).
- **Sur ordinateur**, un menu à gauche : les mêmes trois, puis les outils **Délais** (`/agenda`), **Architectes**,
  **Clients**, **Carte**, **Statistiques**, **Prix d'achat** (`/prix-achat`), **Devis à comparer** (`/a-comparer`, administrateurs seulement), **Réglages** (`/parametres`).
- Une seule entrée s'allume à la fois : celle dont l'adresse est le plus long début de la page (`entreeActive`). L'onglet
  Chantiers s'allume aussi sur `/projets/{id}/contact`, le message commun, seule ancienne adresse encore vivante.
- Le raccourci **Nouveau devis** mène à `/chantiers/devis/nouveau` (`NOUVEAU_DEVIS`).
- Les anciennes adresses (`/tri`, `/suivi`, `/a-valider`, `/projets`, `/gagne/…`, `/entreprises/feuille`, `/devis/nouveau`,
  `/entreprises/{id}/devis…`) ne sont plus que des renvois, faits après le proxy (`src/lib/renvois.ts`). Un test
  (`src/lib/renvois.test.ts`) interdit de les écrire ailleurs.

## 2. Les cinq étapes d'un chantier

Fichiers : `src/chantiers/rail.ts` (`ETAPES`, `HORS_RAIL`), `src/kit/etapes.tsx`.

| Étape | Liste |
|---|---|
| Nouveau | Nouveaux |
| Gardé | Gardés |
| Contacté | Contactés |
| Devis | Devis |
| Signé | Signés |

Hors des étapes, les autres listes : Perdu, Délai manqué, Mis de côté, Écarté, Plus tard, À mettre de côté, Lot d'une autre
entreprise, Fermé sans décision, Pas encore à trier.

- Dans **Chantiers**, le choix « Tout », « Appels d’offres » ou « Mises à l’enquête » précède les cinq étapes sur téléphone et ordinateur.
  « Tout » inclut les devis sur plans. Un type choisi s’applique aux étapes, aux autres listes et aux avis d’une commune.
  Le retour d’une fiche garde ce choix, y compris après consultation d’une offre ou d’une lettre.
  Changer de type ramène au début de la liste en gardant l’entreprise et la note.
  Quand le type choisi ne donne rien, « Revenir à Tout » rouvre la même liste. Les actions en bloc restent dans « Tout »
  pour éviter d’agir sur des avis masqués.
- **`RailEtapes`** (page Chantiers) : cinq boutons, un seul pressé (`aria-pressed`), le nombre lu avec l'étape (« Gardé, 10 »,
  « Contacté, aucun »). Test : `src/kit/kit.test.ts`, « étapes : cinq étapes… ».
- Sous le rail, **Nouveau** propose « Toutes les notes », « 4 et 5 » et « 3 et plus ». Chaque choix indique le
  nombre d’avis qu’il montre pour ce type, y compris les avis sans note (`chantiers/en-tete-nouveau.tsx`). La rangée « par entreprise » n'apparaît qu'à partir de
  640 px : au téléphone, les pastilles d'entreprise du haut font ce travail (`chantiers/par-entreprise.tsx`). Le premier
  chantier se voit sans défiler à 390 × 844.
- **`ProgressionChantier`** (page d'un chantier) : l'étape en cours porte `aria-current="step"` ; signé : tout est fait ;
  arrêté : une croix et le libellé à l'étape atteinte. Test : « avancement : signé = tout fait… ».
- **`ColonnesEtapes`** (Aujourd'hui sur ordinateur) : une carte par étape ; chaque colonne a une largeur minimale, et la rangée
  défile plutôt que de couper un rond. Test : « colonnes des étapes… ».

## 3. Les mots de l'interface

Tenus par des tests (`src/garde-fous.test.ts`, `src/kit/kit.test.ts`) :

- « **Garder** » partout, jamais « On y va » ni « On répond ».
- « **Fin d'enquête aujourd'hui** », jamais « Ferme » seul.
- « **Délai d'offre** », jamais « Remise des offres » ; le passé se dit avec l'échelle du temps, jamais « Dépassé ».
- « **Plus tard** », « après la fin d'enquête » ; jamais « Offres à rendre », « Reporter les », « après l'enquête ».
- **Un seul mot par geste**, partout (écrans, panneaux, messages) : « **Écarter** », jamais « Pas pour nous » ; « **Plus
  tard** », jamais « Revoir à une date », « Plutôt le revoir », « Reportée au » (la décision d'une entreprise se lit « Plus
  tard, jusqu'au 3 décembre »). Une question fermée du tour garde « Oui… / Non… » (« Non, écarter »), le geste porte le même
  mot (`src/garde-fous.test.ts`, « un seul mot par geste »).
- « **Mis de côté** » (rangés d'un coup avec d'autres) n'est pas « Plus tard » (mis à plus tard un par un) : le panneau
  « Autres listes » dit sous chaque liste ce qu'elle contient (`AUTRES_LISTES`, `src/chantiers/chantiers.ts`).
- Le panneau **« Écarter »** est le même partout (tour, liste, accueil, page d'un chantier) : les raisons en deux colonnes
  d'abord, « pour qui » replié derrière « Modifier pour qui », « Plus tard » sous les raisons (`_decisions/mode-tour.test.ts`).
- Le nom de l'application, **Erigo**, n'est écrit qu'une fois (`src/brand/nom.ts`), recopié seulement par `public/sw.js` ;
  « Yzox » n'apparaît jamais à l'écran ; il ne reste que dans des clés techniques (cookies, clés du navigateur,
  identifiants du calendrier), listées dans `YZOX_PERMIS` (`src/kit/kit.test.ts`).
- « **Vos lettres et offres** » range ses lignes en cinq familles : Lettres à relire, Est-elle partie ?, Offres à préparer,
  Lettres à imprimer, À relancer (`src/lettres/vos-lettres.ts`).
- Les **notes** (`src/kit/notes.tsx`) : chaque avis porte la note de chaque entreprise, rien n'est caché. Barème : 5 métier sûr
  ou lot officiel, 4 probable, 3 possible, 2 métier voisin, 1 bâtiment sans le métier ou appel d'offres pour un autre lot,
  0 rien. La note se lit en chiffres (« 4/5 ») ; la couleur ne fait que la souligner.
- Une rédaction par l'IA en file ou en cours **« se rédige »**, partout (en-tête de la page du chantier, carte « La lettre de
  … », bouton du bas, message du « Garder », accueil, tour) ; « à préparer » ne se dit que s'il faut un geste du patron
  (`chantiers/[id]/redactions.test.ts`). La liste des chantiers tire son mot de la base, qui ne lit pas les tâches : pendant la
  rédaction d'une lettre née d'un « Garder », elle dit encore « Lettre à préparer ».
- « **Prix posés** » : les prix de chaque entreprise (sa bibliothèque, qui chiffre les devis) ; « **Prix d'achat** » : ce que
  le groupe paie à ses fournisseurs. Les deux mots ne se croisent jamais (Chercher, page d'une entreprise, ses prix, page des
  prix d'achat). Proposé au patron le 26.11.2026, à confirmer.
- Le **message de retour** dit ce qui vient de se passer avec les mots du geste (« Fribourg écarté ») (`src/kit/message.tsx`).

## 4. Les jetons v4

Fichier : `src/app/globals.css`, tenu par `src/components/ui/kit.test.ts`.

- **Quatre allures** : le jour (`:root:not(:has(.vitrine))`), le soir de l'appareil (`prefers-color-scheme: dark`), le soir
  choisi (`.coque[data-theme="sombre"]`) et **Soleil** (`.coque[data-soleil]`, le jour renforcé). Les quatre déclarent les mêmes
  jetons, dans le même ordre. Le contraste accru (`prefers-contrast: more`) renforce le clair. Soleil et le contraste accru
  ne touchent aucune taille : les tailles ne changent qu'au doigt (`pointer: coarse`).
  Le choix se fait dans Réglages, « Cet appareil » : Comme l'appareil, Clair, Sombre, et Soleil.
- **Couleurs** (jour) : fond `--fond`, cartes `--carte` et `--carte-2`, filets `--filet` et `--filet-fort`, textes `--encre`,
  `--encre-2`, `--encre-3`, vert d'action `--action` (et `--action-appui`, `--action-douce`, `--action-texte`), orangé de ce
  qui presse `--presse` (et `--presse-fond`, `--presse-point`, `--presse-filet`), rouge d'erreur `--erreur`, anneau de focus
  `--focus`. Chacun est aussi une couleur Tailwind (`bg-carte`, `text-encre-2`…).
- **Contrastes AA** vérifiés dans le jour, le soir et Soleil : texte 4,5:1, bords de champ et anneau de focus 3:1.
- **Tailles de texte** : titre 30 px, phrase 24 px, titre de panneau 22 px, titre de carte 18 px, bouton 17 px, courant 16 px,
  second 14 px. **Jamais sous 14 px** dans la coque et le kit.
- **Rayons** : menu 14 px, champ 16 px, tuile 18 px, carte 24 px, panneau 28 px ; boutons, pastilles et ronds en `rounded-full`.
- **Police** : Figtree (`src/kit/police.ts`), chargée par la coque seulement ; l'espace du client garde Instrument Sans.
- **Les anciens noms** du kit v3 (28 couleurs : `--bg`, `--surface`, `--accent`…) restent dans `:root`, branchés sur les jetons
  v4 par `var()`, pour les pièces de l'ancien kit qui servent encore.

## 5. Les pièces du kit v4 (`src/kit/`)

Règles communes (test « kit et coque v4… ») : ni couleur écrite en dur, ni variante `dark:`, ni texte sous 14 px, dans le kit,
la coque, l'écran Aujourd'hui, Chercher et les pages des chantiers (`KIT`, `COQUE`, `AUJOURDHUI`, `CHANTIERS` de
`src/kit/kit.test.ts`). Le kit v4 n'importe jamais l'ancien kit (`src/components/ui`). L'espace du client n'importe aucune pièce
v4 et ne charge pas Figtree.

| Pièce | Ce qu'elle est | Règles tenues par un test |
|---|---|---|
| `Bouton`, `BoutonRond` (`bouton.tsx`) | pilules pleines, jamais de contour : principal en vert, secondaire sur le gris des cartes, discret en texte vert, encre pour le geste fort | 52 px de haut, 48 px en compact ; ronds de 48 ou 56 px, nom lu (`aria-label`) ; en cours : `aria-disabled` et `aria-busy`, jamais `disabled`, un bouton d'envoi reste `submit` |
| `Carte` (`carte.tsx`) | bloc blanc arrondi de 24 px, un titre, un compteur, des lignes | « presse » : orangé sans ombre, lignes séparées d'un filet orangé |
| `Ligne` (`ligne.tsx`) | pastille, titre, ligne grise, chiffre ou état ; en option les ronds ✕ ✓ | le lien porte le titre, les ronds sont des boutons à part ; l'entreprise passe à la ligne, jamais coupée ; sous 360 px les ronds passent sous le texte ; décidée, la ligne reste en place et un second appui ne décide rien ; `titreEntier` : le titre n'est jamais coupé (« Aussi à faire » l'emploie pour chaque ligne) |
| `LigneADecider`, `LigneSuivi` | une ligne à décider (✕ ✓) et sa sœur sans ronds | le délai entier à droite du lieu, l'objet sur deux lignes, les ronds sous le texte |
| `Champ` (`champ.tsx`) | libellé au-dessus, boîte de 52 px à bord de 2 px, texte à 17 px (pas de zoom sur iPhone) | dans le code de la pièce, sans test à part |
| `Panneau` (`panneau.tsx`) | monte du bas au téléphone (coins de 28 px), au milieu sur ordinateur ; fenêtre native | le focus d'ouverture va sur « Fermer », jamais sur un choix qui décide ; dans le titre et la phrase, « : ; ? ! » et les guillemets restent collés au mot par une espace insécable (`src/kit/insecables.ts`, aussi pour les messages de connexion) ; une option à cocher est lue comme une case ; clavier ouvert au téléphone (un champ actif et plus de 150 px de hauteur visible perdus, jamais la seule hauteur de l'écran), il se pose au-dessus du clavier, le pied suit le contenu et la pastille « Les boutons sont plus bas » y mène ; clavier fermé, le pied reste fixé en bas |
| `PanneauQuestion` | panneau non modal en bas (« Question 1 sur 3 ») | — |
| `BarreActions` | barre fixée en bas : un bouton principal large, jusqu'à deux ronds | sa place est mesurée (`--barre-actions-h`), 6rem seulement avant la mesure |
| `Message` (`message.tsx`) | bande en bas de l'écran, au-dessus des onglets | avec « Annuler » : au moins 10 s, puis le premier appui ailleurs, 30 s au plus ; un message tenu ignore le survol ; avec une action (« Annuler », « Réessayer »), il n'est jamais caché par le panneau qui découle de son geste : il nomme ce panneau (`accueil`), qui l'accueille en tête (`Panneau accueille`), atteint au clavier, lu une seule fois (règle 6) ; seuls « Changer » et la carte au « Garder » accueillent ; tout autre panneau le laisse derrière, inerte, comme avant ; un « Garder » annulé de là ferme la carte et « Changer » de cette ligne |
| `Pastille` | petite étiquette qui ne se touche pas | — |
| `Filtres`, `FiltreLien` (`filtres.tsx`) | rangée de pilules-liens de 48 px (pleine à l'encre : prise ; contour fin : les autres), chacune avec son nombre ; `defile` : la rangée défile de côté au téléphone (les fournisseurs) | même allure que le filtre de note de Nouveau ; l'adresse garde le choix |
| `Bascule` (`filtres.tsx`) | deux ou trois vues d'une même liste dans une piste grise, la vue prise posée en blanc avec un filet (« Payés », « Proposés ») : la liste change de nature, ce n'est pas un filtre de plus | liens de 44 px dans une piste de 52 px |
| `Tuile`, `ColonnesEtapes` | un chantier dans une colonne d'étape (ordinateur) | colonnes à largeur minimale |
| `RailEtapes`, `ProgressionChantier` (`etapes.tsx`) | voir § 2 | voir § 2 |
| `EtatVide` | un rond, une phrase en gras, ce qui viendra ici | — |
| `EnTeteSousPage`, `RondRetour` | en-tête d'une sous-page : rond retour, petit titre, rond d'action | — |
| `Repli` | carte repliable sur une ligne de 56 px | — |
| `Trou` | mot à compléter dans un texte, surligné tant qu'il manque | le nom lu dit l'état, pas seulement la couleur |
| `IconeEntreprise` | l'icône du métier, tirée des codes CFC | jamais une couleur d'entreprise (garde-fou v3.5 n° 6) |
| `Notes` | voir § 3 | — |
| `BoutonParler`, `useDictee` (`parler.tsx`) | la dictée v4 : gros bouton d'encre « Parler », « J'écoute… Touchez pour arrêter » pendant l'écoute ; rend chaque phrase à l'écran, qui la pose dans son champ (jamais ailleurs) | même moteur et mêmes messages que la dictée de l'ancien kit, qui reste figée avec l'espace du client (`garde-fous.test.ts`) ; sans dictée dans le navigateur, une phrase dit d'utiliser le micro du clavier |
| `Lueur`, `BarreTour`, `MemoireListe` | décor du haut de page ; barre du tour guidé ; liste retrouvée au retour | `RetenirDefilement fenetre` : la liste Chantiers retrouve la ligne quittée au retour, même relue entre-temps (test « liste Chantiers : la position… ») |

Pages d'erreur et d'attente en plein écran : en français, dans le style v4 (test « plein écran… »). La page des pièces
(`/kit`) est introuvable en production.

## 5 bis. Modifier un devis avec l'IA

Fichiers : `chantiers/devis/[quoteId]/consigne-ecran.ts` (logique, testée), `consigne-etat.tsx` (état et gestes),
`consigne-vue.tsx` (ce qui se montre), `bouton-ia.tsx` (les entrées). Le serveur fait foi (`src/quotes/consigne*.ts`).

- **Trois entrées, un seul panneau, une seule relecture** : « Modifier avec l'IA » (carte Postes et première ligne du menu
  « ⋯ »), « Changer ce poste avec l'IA » (panneau d'un poste enregistré), « Ajouter avec l'IA » (sous « Ajouter un poste »).
  Absentes pour un devis signé, perdu, vide ou en échec de lecture ; grisées avec leur raison pendant une lecture des plans ou
  un envoi en suspens (`disponibiliteIA`).
- **Au téléphone** tout passe par le panneau ; panneau fermé, la carte en haut du devis dit ce qui attend (l'IA travaille, ses
  changements sont prêts, une question, devis changé entre-temps, rien à changer, échec). **Sur ordinateur large**, la demande
  vit dans une carte de la colonne de droite, sous le total, et les changements d'une demande sur tout le devis prennent la
  place de la liste des postes ; un poste ou des ajouts gardent le panneau. La colonne reste plus courte que l'écran : « Ce que
  l'IA n'a pas fait » se lit à gauche.
- **La relecture** : une carte par changement (avant barré, après en gras, mot à mot ; « Votre bibliothèque : … » ; la raison),
  une case « Garder » par changement dès qu'il y en a deux ; le poste visé d'abord, puis « Postes liés ». Une quantité inconnue
  se tape dans la carte et bloque « Appliquer » (avec sa raison) tant que le poste est gardé ; un prix à donner peut s'y taper.
  Le nouveau total suit les cases (`totauxDeLaSelection`, la règle du serveur), avec « avant » et ce qu'il ne compte pas.
- **Mots** : « prix à donner », « quantité à donner », « Appliquer les N changements », « N changements appliqués au devis. »
  (avec « Annuler »), « Revenir au devis d'avant les changements de l'IA » tant que rien n'a changé depuis.
- **Lectures** : aucune fonction de la base à l'ouverture ; l'état se lit avec la page (deux lectures de tables), puis se relit
  pendant le travail de l'IA à un rythme calme (`delaiDeRelecture` : 3 s, puis 5, 10, 20 s ; jamais onglet caché ; plus rien
  panneau fermé depuis 3 minutes ni après 16 minutes).
- **Question de l'IA** : 2 à 4 réponses à toucher quand elle en donne (une touche, la réponse part), puis « Autre chose » à
  dire ou écrire. « Fermer » un échec ou « rien à changer » s'écrit chez le serveur : aucun appareil ne le remontre.
- **Essai au navigateur sans l'IA** : `CONSIGNE_IA_DOUBLURE=<fichier.json> ANTHROPIC_API_KEY= pnpm dev --port <port>` fait lire
  à la tâche des réponses enregistrées (`{ "reponses": [{ "si": "zinc", "portee": "poste", "attente_ms": 3000, "brut": {…} }] }`,
  forme de `SCHEMA_CONSIGNE`, ou `"erreur"`) : aucune requête ne part, la clé reste vide. Refusée hors du poste de
  développement (construction de production, variables de Netlify, base Supabase non locale : `src/quotes/consigne-doublure.ts`).

## 5 ter. Prix d'achat fournisseurs

Fichiers : `src/achats/prix-achat.ts` (mots, nombres, adresses ; testé), `src/achats/lecture.ts` (lectures),
`(coque)/prix-achat/page.tsx` (la liste), `(plein-ecran)/prix-achat/article` (la fiche), `(plein-ecran)/prix-achat/factures`.

- **Une liste à part, pour tout le groupe**, jamais mêlée aux prix des entreprises (`price_items`) : aucun écran ne lit ni
  n'écrit la bibliothèque de prix, aucun ne propose « l'ajouter à ma bibliothèque », rien n'atteint l'espace du client
  (`src/achats/prix-achat.test.ts`, dernier test).
- **La liste** : le titre « Prix d'achat fournisseurs », la carte « Factures déposées » (combien, combien à regarder), un
  champ (désignation, n° d'article, fournisseur : le champ de Chercher, `chemin`), la bascule « Payés / Proposés », les
  fournisseurs en filtres. Une ligne par article : la désignation sur deux lignes au plus, le complément (les mesures) sur deux
  lignes au plus, puis « Würth, n° 019014580, payé le 6 nov. » ; à droite le dernier prix et « CHF la pièce ». Un prix
  proposé porte une pastille « Offre » (ou « Commande » pour une confirmation de commande) ; un prix payé n'en a pas.
- **La fiche** s'ouvre en lecture : le dernier prix payé en grand, le plus bas, le plus haut, le nombre d'achats, puis
  chaque achat (date, document, quantité, montant) ; les prix proposés à part, avec leur pastille. Ni « Modifier » ni
  suppression.
- **Les nombres** : un prix au centime dès 1 franc, jusqu'à 4 décimales en dessous (« 0.0579 ») ; l'unité en mots (« la
  pièce », « le m² », « la tonne ») ; une unité inconnue telle qu'imprimée (« CHF / BOU ») ; le fournisseur sans sa forme
  juridique dans les lignes (« Würth »), en entier dans la fiche. Les dates suivent la règle de l'écran (`shortDate`,
  `longDate`), jamais « 12.10.2026 ».
- **Les factures déposées** : l'état de chaque document en mots, jamais son code : « Lue, total juste » (vert), « Total
  différent de 0.01 CHF » avec les deux nombres (orangé), « N lignes mises de côté », « Pas lue ». Ce qui est à regarder
  d'abord, puis tous les documents par mois.
- **Déposer des factures** (maquette validée le 26.11.2026) : en tête de la liste, « Déposer des factures » (PDF ou photos,
  plusieurs à la fois ; sur ordinateur, glisser les fichiers sur la carte). Chaque fichier est préparé dans le navigateur
  (`src/achats/fichier-navigateur.ts` : format, photo HEIC convertie en JPEG si le navigateur la lit, sinon refusée avec une
  phrase ; photo réduite au plus long côté de 2576 px et sous 5 Mo ; empreinte md5, `src/achats/md5.ts`), puis envoyé par le
  navigateur lui-même dans le seau privé `achats` sous `<md5>.<extension>` : jamais par le serveur. Un fichier déjà connu
  (même empreinte) n'est pas envoyé et répond « Déjà connue » sans rien lire.
- **La lecture** : une tâche `achats` par fichier (`src/achats/tache.ts`, lancée par `src/jobs/run.ts`) : Haiku 5.5 à l'effort
  « low », une seconde lecture par Sonnet 5.5 si le document n'est pas rendu juste, la meilleure gardée (toutes deux contrôlées
  par `lecture-facture.ts`), puis `prix_achat_enregistrer`. Quatre lectures à la fois au plus (le dépôt en déclenche quatre,
  chaque lecture finie prend la suivante en file). La lecture payée est gardée dans la tâche : relancée, elle ne paie pas deux
  fois. « Pas une facture », illisible ou « double » : le fichier quitte le seau ; « Retirer ce document » aussi. Le nom
  d'origine du fichier ne va jamais dans les tables des prix : il vit dans la tâche, puis le ménage du matin l'efface après
  un jour. Les acheteurs du groupe (une facture émise par l'un d'eux est une vente) : les entreprises de l'application, plus
  `ACHETEURS_HORS_APPLICATION` (`src/achats/acheteurs.ts` : APS Concept Sàrl).
- **La page Prix d'achat** (après le parcours de l'ergonome) : le champ de recherche juste sous le titre (l'usage principal) ;
  le dépôt compact et une seule ligne « N factures à regarder → » (téléphone : sous le champ ; ordinateur : la colonne de
  droite) ; les pastilles d'entreprise sont cachées (liste commune à tout le groupe). Chercher et ⌘ K proposent « Chercher « … »
  dans les prix d'achat », sans lecture de plus.
- **Les mots** : « Factures en lecture » (les fichiers de ce dépôt, le plus récent en haut ; « En file », « Se lit… », puis le
  verdict : Lue, Déjà connue, Pas une facture, Illisible, À regarder, Pas lue ; jamais un pourcentage ; la carte reste jusqu'à
  « OK »), « Vous pouvez quitter cette page : la lecture continue. » Dans Factures déposées : « À regarder » (total différent ou
  doute → « Voir les lignes », « Garder quand même » ; ligne mise de côté, telle qu'imprimée → « Taper le prix », pré-rempli de
  ce qui est imprimé, « Laisser de côté » ; lecture en échec → « Relancer », « Laisser tomber ce fichier ») ; après un geste,
  un court message et la carte reste à sa place, réglée, en neutre ; puis « Le reste, sans geste à faire ». Le document : ses
  lignes, ses lignes de côté, « Voir la facture » (lien signé d'une minute, `src/app/api/achats/[id]/fichier` ; sans fichier
  gardé : « La facture d'origine n'est pas gardée ici. »), « Garder quand même », « Retirer ce document » (en rouge, avec
  confirmation). « Prix lus par l'IA sur vos factures, recalculés ligne par ligne. En cas de doute, ouvrez la facture. »
- **Essais sans payer** : `ACHATS_IA_DOUBLURE=<fichier.json>` (développement seulement, `src/achats/doublure.ts`) rejoue des
  réponses enregistrées par empreinte du fichier (`relecture` : une seconde lecture différente).
- **Lectures** : la liste, un appel de `prix_achat_articles` (classée parmi les lectures, `file-lectures.ts`) et trois lectures
  de table légères (deux comptes des documents, les lectures de factures des dernières 24 heures) ; pendant une lecture, une
  question légère toutes les cinq secondes (une lecture de table) et une relecture de l'écran au plus toutes les quinze
  secondes quand une lecture de plus est finie ; Factures déposées, deux lectures de table ; la fiche, une ; le document, deux.

## 5 quater. L'aide devant un poste sans prix (maquette validée le 27.11.2026)

Fichiers : `src/app/(app)/_poste-materiel/` (les écrans), `src/achats/poste-sans-prix.ts` (règles et calcul, testés),
`src/achats/aide-poste.ts` (voisin, état du calcul), `src/achats/poste-materiel.ts` (lectures), `src/achats/poste-materiel-actions.ts`.

- **Où** : sous la case Prix du panneau d'un poste de devis (juste sous la case, au-dessus du clavier des chiffres) ; une
  ligne sous la quantité dans les postes à chiffrer d'une offre, qui ouvre le panneau du poste ; « Utilisé par ces postes » sur
  la fiche d'un article des prix d'achat ; « Matériel relié » dans le panneau d'un prix posé (et une ligne au reçu dans la liste).
- **Le prix d'achat** a son allure : l'icône du reçu, en gris, dans une phrase ; jamais dans une case ni dans la colonne des
  prix. « Matériel : … , 27.42 CHF le m² (payé le 16 sept.) » ; payé à des prix qui varient de plus de 15 % : « de 13.49 à
  20.75 CHF le m² (2 factures, la dernière le 14 oct.) ». Pas sûr du matériel : « Trouver le matériel dans les prix d'achat ».
  Main-d'œuvre, régie, poste à l'heure : rien du tout.
- **La recherche du matériel** est un second panneau par-dessus : préremplie (« laine 200 »), les articles à la même
  épaisseur d'abord (« Même épaisseur que le poste »), puis la recherche libre. Un appui choisit, puis « Combien en faut-il ? »
  toujours : même unité, la suggestion la plus sûre déjà choisie (« Comme votre poste voisin », puis « La désignation dit
  « 1 plaque par face » : 2 »), sinon 1, avec − et + ; unités différentes (des mètres de latte pour un m²), le champ part vide,
  sans − ni +, sans exemple chiffré, « Retenir » reste éteint tant que rien n'est tapé, et rien n'est deviné. Ce que dit la
  désignation du poste est la suggestion choisie d'avance, « Comme votre poste voisin » vient ensuite. Rien trouvé pour le
  matériel d'un voisin : « Autre poste voisin », « Taper mon prix » et « Laisser ».
- **La quantité du poste** se voit (« Pour ce poste : 2 m² × 20.75 = 41.50 CHF par m² ») et se change (« Changer la
  quantité ») : ce que dit la désignation du poste (« 2 plaques par face » : 4) l'emporte toujours ; une désignation qui n'en
  dit rien reprend celle du voisin (même unité d'article), signalée « Quantité reprise de votre poste voisin » seulement si elle
  diffère de ce que l'écran aurait pris sans lui (1 dans la même unité), et sous les raisons qui touchent le prix ; sinon 1
  dans la même unité, sinon elle est demandée. Le matériel choisi est oublié dès que la désignation ou l'unité change. La
  ligne « Pour ce poste » ne dit jamais un autre prix que celui du calcul sans le dire ; payé à des prix qui varient, elle
  dit les deux coûts (« 4 m² × de 13.49 à 20.75 = de 53.96 à 83.00 CHF par m² »).
- **Proposer un prix** : le poste voisin trouvé tout seul seulement par la règle stricte ; sinon, d'un appui, jusqu'à trois
  postes du même ouvrage seulement (même matière principale, un contre-lattage n'est pas un lattage), rangés par la dimension
  la plus proche (épaisseur d'un panneau, section d'une latte), puis les mots communs, ceux au matériel retenu d'abord à
  égalité (en vert au reçu), avec ce qui les distingue (« Épaisseur 140 mm (ce poste : 60 mm) », « Même épaisseur (25 mm) »,
  « Section 45x50 mm (ce poste : 27x60 mm) », rien dans le doute) ; et « Voir tous mes postes », jamais par l'alphabet. Son
  matériel demandé une fois (« Ce poste de votre bibliothèque utilise quel matériel ? »), le calcul en addition (signes en
  colonne, montants à droite, « calculé avec 13.49 CHF, facture du 29 juil. », « Dernier prix payé : 20.75 » quand il est
  plus haut, « 97.42, arrondi aux 5 centimes »). **Deux résultats** (décision du patron, 27.11.2026) : quand le matériel du
  poste a été payé à des prix qui varient et que son dernier prix payé est plus haut que celui du calcul, l'écran montre aussi
  le même calcul avec ce dernier prix (seul le prix du matériel du poste change), avec un bouton « Prendre » par prix, et la
  pastille reste « À vérifier ». Le prix que prend le calcul se choisit en un seul endroit (`PRIX_DU_CALCUL`,
  `src/achats/poste-sans-prix.ts`). « Proche » ou
  « À vérifier » avec la raison la plus importante en mots du métier (les autres repliées), ou « Pas de prix proposé » et la
  vraie cause (« Votre poste voisin compte 2 m² par m², ce poste 1 m² par m² : vérifiez la quantité »), avec « Taper mon prix »
  et « Essayer un autre poste voisin ». Le même article à la même quantité : « Même matériel que ce poste de vos prix : son
  prix posé. » Le résultat est amené à la vue. Le calcul attend la fin de la frappe ; un résultat calculé pour une ancienne
  saisie ne se prend pas (« Le poste a changé : nouveau calcul en cours… »). Seul « Prendre 97.40 » écrit la case, comme une
  frappe ; ensuite « 97.40 vient du calcul sur votre poste voisin. Vous pouvez le changer. »
- **Un échec** (hors ligne, refus de la base) se dit là où l'on a appuyé : dans la feuille ouverte, la carte du calcul, la
  section « Matériel relié » ou sous le poste de la fiche d'un article ; jamais derrière un panneau.
- **Les messages** des gestes (matériel retenu, lien défait) se posent dans le panneau ouvert, avec « Annuler » quand il remet
  exactement l'état d'avant (pas après « Oui, toujours le même » sur un lien à reconfirmer : la base l'a effacé). Sur la fiche
  d'un article, « Défaire le lien » en toutes lettres, et chaque poste mène à son prix posé.
- **Le client ne voit jamais un prix d'achat** : `src/achats/prix-achat.test.ts` suit les imports de proche en proche depuis
  le PDF, l'Excel, les e-mails, la page du client, les exports et l'IA du devis.
- **Lectures** : rien de plus à l'ouverture d'un devis ou d'une offre. Le panneau d'un poste sans prix qui nomme un matériel
  reconnu (rien pour la régie, les heures, ni un poste sans matériel reconnu, tant qu'on n'ouvre pas la recherche) :
  un appel de `prix_achat_articles`, gardé cinq minutes pour tout l'écran (les autres postes, la recherche) ; « Proposer un
  prix » : `poste_materiel_de_entreprise` puis `poste_materiel_prix_payes` ; la fiche d'un article et la page des prix posés :
  un compte de table, et une lecture légère de plus seulement s'il y a des liens.

## 5 quinquies. Les alertes sur l'accueil du téléphone (3.12.2026)

Fichiers : `src/app/(app)/_alertes/etat.ts` (décisions pures), `_alertes/gestes.ts` (lire, activer, désactiver, tester, essayés
avec un faux navigateur), `_alertes/appareil.ts` (branchement sur le navigateur, commun aux Réglages et à l'accueil),
`(coque)/_aujourdhui/alertes-accueil.tsx`, `src/app/api/alertes-accueil/route.ts` (la mémoire).

- **Téléphone seulement** (caché à partir de `lg`, là où le menu de gauche montre « Réglages ») : une carte sobre sous la
  phrase du matin et « Faire le tour », avant les cartes, tant que les alertes ne sont pas actives sur cet appareil.
- Formes : **pas activées** (une phrase, « Activer les alertes » sur place, puis la confirmation et « Envoyer une alerte de
  test ») ; **iPhone dans le navigateur** (ouvrir depuis l'icône si elle existe, sinon trois étapes : Partager, « Sur l'écran
  d'accueil », ouvrir depuis l'icône) ; **bloquées** (où les réautoriser : Réglages de l'iPhone pour l'application installée,
  sinon le navigateur). Toutes ont « Pas sur cet appareil », grisé pendant une action.
- « **Pas sur cet appareil** » remplace la carte, pour cette visite, par une ligne : « C'est noté. Pour les activer plus tard :
  Chercher, puis Réglages. », avec « Annuler » (le focus y va) et « Ouvrir les Réglages ». Ensuite, plus rien sur cet appareil.
- **Aucune lecture de la base** : l'état vient du navigateur ; un abonnement fait avec une autre clé que la clé actuelle compte
  comme « pas activées ». Un abonnement retiré par le serveur reste invisible à l'accueil (les Réglages le voient).
- **Mémoire** : un cookie de l'appareil (`alertes-accueil`), posé par le serveur pour tenir 400 jours (`/api/alertes-accueil`,
  sans lecture de la base) : la forme montrée la dernière fois, `actives`, `impossible` ou `range`. Le rendu garde la place de
  la forme retenue (la carte « Activer » sans mémoire) : rien ne saute dès la deuxième visite. Seule la mémoire du premier
  rendu de la visite compte (`placeDuBloc`) : une relecture de la page ne fait pas disparaître la confirmation.
- Activer écrit `actives` ; un abonnement créé par le geste et refusé par le serveur est défait. Désactiver (Réglages) et un
  abonnement expiré à l'essai effacent la mémoire : la carte revient.

## 5 sexies. Le carnet des architectes : bureaux et personnes, par canton (4.12.2026)

Fichiers : `src/architects/carnet.ts` (adresse de la page → appel, réponse, pastilles, mots ; testé), `src/architects/ajout.ts`
(vérification avant l'appel, lecture de la réponse ; testé), `src/architects/cantons.ts` (les 26 cantons, tenus égaux à
`public.cantons_suisses()` par `carnet.test.ts`), `(coque)/architectes/` (liste, ligne, suite), `(plein-ecran)/architectes/ajouter`,
`(plein-ecran)/architectes/[id]/` (fiche : canton, nature, bureau d'une personne, « ne plus contacter »), `choix-du-bureau.tsx`.

- **Une fiche** est un bureau, une personne, ou « à classer » (la base ne devine jamais une personne). Les mots suivent : la
  liste compte des « architectes » (jamais « bureaux » quand elle peut contenir des personnes), « bureaux », « personnes » ou
  « fiches à classer » selon le filtre.
- **La liste** : le titre et une phrase (« 40 architectes dans le canton de Vaud, dont 0 avec e-mail. »), **« Ajouter un
  architecte »** (vert, toute la largeur au téléphone), la recherche par nom, les **cantons** en pastilles avec leur nombre
  (Tous, Vaud, Fribourg, Genève, Neuchâtel toujours, les autres présents, « Sans canton »), puis une rangée qui s'allume d'un
  appui : **Bureaux, Personnes, À classer** (une à la fois) | **Ajoutés à la main, Ne plus contacter, De A à Z**. Au téléphone
  les deux rangées défilent de côté et se posent sur la pastille prise. Tout le choix est dans l'adresse (`canton`, `q`,
  `nature=bureaux|personnes|a-classer`, `origine=main`, `contacter=non`, `tri=nom`). Les pastilles d'entreprise du haut sont
  cachées (`PAGES_DU_GROUPE`, `_coque/en-tete.tsx` : une entrée à retirer pour les remettre).
- **Une ligne** : la pastille dit la nature (immeuble : bureau ; silhouette : personne ; point d'interrogation : à classer) ;
  dessous, le bureau d'une personne, le lieu (« Bulle, FR »), les personnes d'un bureau, les chantiers pour vous, « ajouté à la
  main » ; à droite un rond vert par moyen connu (e-mail, téléphone). Marquée : « Ne plus contacter » en gris (sous le texte au
  téléphone, à droite sur un écran plus large), à la place des ronds.
- **Par pages** : 50 fiches, « Voir la suite », « 100 sur 255 montrés. ». **Vide** : la raison, et « Ajouter « nom » ».
- **Ajouter un architecte** (une page) : en tête « Un bureau » / « Une personne » ; les mots suivent (« Nom du bureau » ou
  « Prénom et nom ») ; pour une personne, « Son bureau (facultatif) » cherche parmi les bureaux du carnet quand on tape (deux
  lettres, après un court arrêt ; rien au chargement). Les exemples grisés sont des formes (« Prénom Nom », « nom@exemple.ch »,
  « 000 000 00 00 »), jamais de fausses coordonnées. Erreurs sous leur champ ; doublon : « Ce bureau / Cette personne est déjà
  dans le carnet. Rien n'a été ajouté. » et « Ouvrir sa fiche ». Depuis la fiche d'un bureau : « Ajouter une personne à ce
  bureau » préremplit le bureau et le canton.
- **La fiche** : sous le nom, « Bureau » ou « Personne » et « Changer » ; à classer, une tuile « Bureau ou personne ? » répond
  d'un appui. Une personne : « Travaille chez … » (lien) et « Changer ». Un bureau : la carte « Personnes de ce bureau » et
  « Ajouter une personne à ce bureau ». Le canton (déduit, avec swisstopo, ou choisi à la main) et « Changer ».
- **Ne plus contacter** : en bas de la fiche, une carte sobre dit ce que fait la marque (« Plus aucune lettre ni relance ne
  partira vers cette adresse, et ses coordonnées ne seront plus cherchées. ») ; le panneau demande une raison facultative.
  Marquée : une tuile grise en haut (« Ne plus contacter, depuis le …, noté par … », la raison) et « Retirer la marque » ;
  l'e-mail et le téléphone se lisent mais ne s'ouvrent plus d'un appui ; « Chercher son e-mail » disparaît ; un e-mail saisi
  ne complète plus les lettres.
- **Saisi à la main** : un e-mail ou un téléphone saisi (fiche ou formulaire) passe en confiance « manuel », sans page source ;
  la fiche dit « Téléphone saisi à la main ».
- **La source** (licence swisstopo) : en bas du carnet, et en court sur la fiche à côté d'un canton déduit.
- **Lectures** : la liste, une seule (`architectes_chercher`) ; « Voir la suite », une par appui ; « Son bureau », une par
  recherche. La fiche : aucune lecture lourde ; les lectures de table d'avant, plus la fiche (canton, nature, marque) et ses
  personnes, puis au besoin les noms de qui l'a ajoutée ou marquée et le bureau d'une personne. Le formulaire : aucune (une
  légère pour le nom du bureau quand on vient de sa fiche).

- **Retouches après relecture (4.12.2026)** :
  - « Retirer la marque » se confirme dans un panneau (« Retirer la marque de … ? Les lettres et relances pourront de nouveau
    partir, et ses coordonnées seront de nouveau cherchées. », « Garder la marque »). L'historique (journal de la base :
    « Marquée le … par …, retirée le … par … ») se lit sous la marque ou dans la carte du bas, dès qu'il y a eu un retrait.
  - Le doublon dit ce que dit la base (« Un bureau porte déjà ce nom. »), montre la fiche existante (nom, nature, lieu),
    « Ouvrir sa fiche » et le conseil de la base.
  - Une personne qui choisit son bureau sans canton reprend le canton du bureau (« Repris de son bureau (…). Vous pouvez le
    changer. »).
  - « Voir la suite » écrit `n` dans l'adresse (remplacée, pas empilée) : le retour d'une fiche relit la liste jusque-là en une
    lecture (200 au plus) et revient à la position quittée ; si le routeur ressert l'ancienne page, la liste se complète en
    une lecture puis se repose. Le retour depuis un bureau ouvert à partir d'une personne ramène à la personne
    (`?depuis=architecte:<id>`).
  - La rangée « Affichage » est faite de bascules (`FiltreBascule`, `aria-pressed`) ; la phrase sous le titre dit tous les
    filtres et l'ordre (« De A à Z. »).
  - L'ajout n'est proposé sur une liste vide que quand il a du sens : jamais pour « Ne plus contacter » ni « À classer » ; le
    nom cherché ne préremplit le formulaire que s'il a au moins deux mots.
  - Le lien `mailto:` ne se fait que pour une adresse simple (rien après elle) ; le lien `tel:` ne garde que les chiffres.
  - Les mots suivent la nature de la fiche (`src/architects/fiche.ts`) ; une source de canton « annuaire » se dit « D'après
    l'annuaire. ».

## 5 septies. Devis à comparer (11.12.2026)

Fichiers : `src/app/(app)/_devis-a-comparer-ecrans/` (mots, filtres, adresses : `ecran.ts`, testé ; le seul passage vers les
actions : `appels.ts`), `(coque)/a-comparer/` (la liste), `(plein-ecran)/a-comparer/` (dépôt, comparaison, prix des autres).
Le moteur et les actions : `src/devis-recus/`, `_devis-a-comparer/actions.ts`, `docs/devis-recus.md`.

- **Administrateurs seulement** : l'entrée du menu (`administrateurs: true`, `outilsPour`), la ligne de Chercher sous « Prix
  d'achat », le bouton de l'accueil (téléphone, à côté de « Nouveau devis » ; sur ordinateur, sous « Nouveau devis » en bas du
  menu), la carte « Devis d'une autre entreprise » sur la fiche d'un chantier, la ligne « Comparer un devis reçu » sur la fiche
  d'un architecte, le plafond dans les Réglages. Un autre membre ne voit rien de tout cela ; arrivé par une adresse, il lit
  « Réservé aux administrateurs ». Le rôle vient du profil (`estAdministrateur`, une lecture légère gardée pour la requête).
- **L'adresse est `/a-comparer`**, jamais `/devis-…` : le proxy range toute adresse qui commence par `/devis` dans l'espace du
  client (`cheminDevis`) et y répond par la page neutre. Les pastilles d'entreprise du haut y sont cachées : l'entreprise se
  choisit dans l'écran (à quels prix comparer).
- **Le dépôt** : « Prendre en photo » et « Choisir un fichier », l'entreprise déjà choisie, le chantier relié quand on vient
  de sa fiche, « Lire et comparer » en bas. Un PDF, ou une photo par page : « 3 photos, les pages d'un même devis », chaque
  page avec son aperçu et « Retirer la page », « Une page de plus » (10 au plus). Plusieurs photos sont réduites et assemblées
  dans le navigateur en un seul PDF (`photosEnPdf`), dit à l'écran (« Un PDF de 3 pages est prêt ») ; une photo seule part
  telle quelle. Puis le chemin des factures (empreinte, seau privé). « Devis en lecture » suit la lecture (étapes en mots,
  « Relancer la lecture » en cas d'échec) ; le dépôt est gardé dans ce navigateur.
- **La comparaison** : en tête, le libellé, le verdict en grand (« Vous êtes 13 % plus cher », « Au même niveau, −4 % ») puis
  la phrase du moteur repliée à trois lignes ; sans verdict net, la phrase du moteur est elle-même le titre. « Comparé à … » et
  « Changer ». Les signaux du moteur en une bande orangée repliable. Les vues « Toutes / Sans prix / À la main / Comparées »
  (rien n'est caché dans « Toutes ») et l'ordre (du devis, par chapitre ; ou ce qui pèse le plus). Au téléphone, la première
  ligne se voit sans défiler.
- **Une ligne** : son état en pastille, et pour une comparée le mot et l'écart exact (« Plus cher, +13 % ») ; « Leur prix » et
  « Votre prix » côte à côte (« à donner » ; « rien à comparer » quand leur prix est 0 ou manque ; « imprimé …, avant leur
  rabais » seulement pour un écart d'au moins 1 %) ; le numéro, le descriptif et les cotes dès que la comparaison les rend ;
  « Lire tout » seulement quand le texte est vraiment coupé ; l'écart en francs ; d'où vient son prix ; la raison du moteur, telle quelle. Sans prix : la case « Votre
  prix » sur place, puis le panneau (ses mots, jamais pré-remplis ; l'unité quand elle n'est pas imprimée ; « Aussi dans mes
  prix posés » cochée d'office) ; « Ou choisir un de mes postes » ; « Prendre ce poste proposé » pour un rapprochement peu sûr.
  Un chapitre au forfait : une seule case « Votre prix pour ce chapitre », les autres façons derrière un lien discret. En
  alerte : « C'est bien le même travail », puis « Défaire ».
- **« Préparer mon devis »** en barre du bas : un panneau qui annonce ce que fera le brouillon (lignes avec un de ses postes,
  prix tapés, lignes à compléter ; sans poste ni prix, il le dit et ne propose pas de créer), titre facultatif, « Rien n'est
  envoyé », puis l'éditeur ; s'il reste des lignes à compléter, le panneau les dit d'abord.
- **Le menu ⋯** : « Relier à un chantier » (la recherche de la palette, une lecture par recherche tapée), « Ne plus le relier »,
  « Retirer cette comparaison », « Effacer ce devis reçu » (confirmé dans un second panneau). « Voir le fichier » en tête : une
  adresse de 60 secondes, demandée à chaque appui, ouverte dans un nouvel onglet.
- **Son devis cible effacé** : la comparaison se lit seulement ; aucun geste, ni « Changer » ni « Préparer mon devis » ; le menu
  ne garde que « Retirer cette comparaison ».
- **La liste** : le libellé en entier (la nature des travaux distingue deux devis d'une même entreprise), puis le total, les
  lignes, la date, « Face à … » ; le verdict arrive après l'affichage, en pastille (`verdictsDesComparaisons`).
- **Le prix d'achat** n'apparaît jamais sur ces écrans (le champ `interne` n'est ni lu ni montré).
- **Lectures** : la liste, 0 lourde (trois lectures de table, puis les verdicts après l'affichage, 0 lourde) ; la comparaison,
  0 lourde ; la fiche d'un chantier, 0 lourde de plus (`devisDuChantier`, trois lectures de table, administrateurs) ; le dépôt,
  0 (le plafond, léger) ; « Les prix des autres », 1 (sur son écran seulement) ; « Relier à un chantier », 1 par recherche tapée
  (`project_overview`, comme la palette), jamais à l'ouverture. Pendant le rapprochement, `etatDuRapprochement` toutes les cinq
  secondes (quatre lectures de table), puis la comparaison relue une fois.

## 6. Ce qui reste de l'ancien kit (`src/components/ui`), et pour qui

À ne pas employer dans un écran neuf : le kit v4 le remplace. Ce qui reste sert encore à ces pages.

| Pièce | Page du client (`/devis/accepter`, `/apercu`) | Message commun (`/projets/{id}/contact`) | Autres écrans de l'équipe |
|---|---|---|---|
| `cn` | oui | oui | beaucoup |
| `button`, `field` | oui | oui | pages d'erreur, `tri/return-check`, dossier et tableau du bordereau, choix d'entreprise |
| `panel` | oui | oui | — |
| `avatar`, `sceau`, `site-thumb`, `meta`, `dictation-button` | oui | `meta` | `sceau` : vitrine d'une entreprise ; `site-thumb` : suivi d'un devis (« Lieu des travaux », tel que le client le voit) ; `dictation-button` : nouveau devis, poste d'un devis |
| `dialog`, `badge`, `empty-state`, `notice`, `score` | — | oui | `dialog` : palette, `tri/return-check` ; `badge` : bordereau, `lib/libelles.ts` ; `empty-state` : pages d'erreur ; `notice` : choix d'entreprise ; `score` : dossier |
| `matiere`, `menu` | — | oui | — |
| `bande`, `tag`, `page-cartouche` | — | — | tableau du bordereau ; dossier, palette ; `page-header` |

Les pièces lues par la page du client ne changent pas sans l'accord du patron. Le lieu d'un chantier
(`src/app/(app)/_lieu/lieu-entete.tsx`) est fait avec le kit v4 : une seule vue aérienne (`src/kit/vue-aerienne.tsx`), le
contour de la parcelle tracé dessus, et sa surface en mots (« 437 m² de terrain » : jamais les côtés du rectangle qui
l'entoure, qui trompaient sur une parcelle en biais) ; `_lieu` est dans `CHANTIERS` (`src/kit/kit.test.ts`).

## 7. L'espace du client : figé

Tenu par `src/app/vitrine.test.ts`.

- Le **bloc figé** et le bloc **`.vitrine`** de `globals.css` gardent leurs valeurs v3.3 mot pour mot, en clair et dans la nuit
  de l'appareil, avec leurs liens soulignés. Le bloc figé vient après tout bloc `:root` qui redéfinit un de ses jetons. Chaque
  jeton de `:root` est figé, redéfini par `.vitrine`, ou exempté par écrit dans le test.
- Aucune classe `vitrine` dans la coque. Aucun bloc v4 n'atteint l'espace du client (chacun exclut `.vitrine` ou exige la coque).
- Le client a son kit figé (`src/app/devis/accepter/[token]/vitrine-kit.tsx` : Notice, Badge, FormMessage), lu nulle part
  ailleurs ; pas de liste déroulante chez lui.
- Ses pages ont leur couleur de navigateur v3.3 (`VIEWPORT_CLIENT`, `src/app/devis/tete-client.ts`), jamais celle de la coque.
- Sur l'adresse des devis d'une entreprise, rien de l'outil n'apparaît : le proxy ne laisse passer que le lien du devis et
  ses fichiers ; toute autre adresse rend la page neutre (`src/proxy.ts`, `src/proxy.test.ts`).

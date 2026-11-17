# Design de Yzox Command — « Mise en couleur »

Précis, clair, accueillant. **Les choses à faire d'abord**, la plus importante en premier. Des repères familiers (menu à gauche, onglets en bas au téléphone, recherche ⌘K), et une personnalité qui tient à quelques choix voulus : le bouton principal à l'encre, une feuille claire structurée par des filets, cinq couleurs qui ne disent chacune qu'une chose, les titres légèrement condensés, le logo Yzox Command, les barres de score, le mètre du Tri, le sceau des entreprises. Pas de décoration.

**La Mise en couleur** (v3.4) : le patron reçoit chaque matin un tirage déjà classé, qu'il met en couleur au pouce. Une feuille claire (le « tirage ») structurée par des filets ; cinq couleurs à un seul sens, doublées chacune d'une forme qui se lit sans légende (§ 1) ; des liasses visées d'un seul geste et une carte du Tri qui tient dans un écran (§ 11) ; des lettres qui ne se disent « prêtes » qu'à zéro trou, Word compris (§ 7). Les gestes sont sous le pouce, dans une barre fixe au bas de l'écran (§ 10). L'espace client ne change pas : il est figé dans ses valeurs de la v3.3 (§ 1, « Portée `.vitrine` »).

**Pour quelle entreprise** (v3.5) : le patron choisit une fois, sur chaque appareil, « Je travaille pour : MS Charpente » ; l'accueil, le Tri, Projets, la Carte, l'Agenda, À valider et le Suivi ne montrent plus que les chantiers et les pièces de cette entreprise, avec les mêmes nombres d'un écran à l'autre (§ 7, « Mêmes nombres partout »). Le choix se voit sur chaque page, dans la barre du haut : le sceau de l'entreprise dans un cadre d'encre, jamais une couleur (§ 6). Rien n'est caché : une ligne « Ailleurs » dit ce qui attend les autres entreprises, à un appui de « Toutes les entreprises ». L'icône de l'application, l'alerte du matin, la palette ⌘K, les Statistiques et les fiches comptent toujours toutes les entreprises.

**Le Jeu de plans** (v3.3, toujours en vigueur) : toute l'application parle la langue du Tri et de l'espace client. Des cartouches à filets dont chaque case est un vrai filtre ou porte l'objet de la page (§ 7), et des dessins qui portent chacun **un nombre vrai** : la parcelle (§ 14), la coupe du devis et le mur de l'année (§ 5). **Trois signes seulement** : le trait de cote, la hachure de matière, le point du jour (le repère d'aujourd'hui sur la `Cote` : un rond d'encre cerclé de `surface`, rouge cerclé d'encre le seul jour de l'échéance). Un beau dessin d'un chiffre faux est pire qu'un tableau laid : les chiffres passent avant tout dessin (« Mêmes nombres partout », § 7).

Ce document est la règle à suivre pour toutes les pages de l'application. Les pages que voit le client (§ 12) gardent les règles et les valeurs de la v3.3, figées. Les noms de classes et de props sont exacts : copiez-les.

---

## 1. Couleurs

Les jetons sont définis dans `src/app/globals.css` (variables CSS) et utilisables comme classes Tailwind : `bg-surface`, `text-muted`, `border-line`, `bg-signal`, `bg-sorti`, etc. Trois modes : **le tirage** (clair, le défaut), **la nuit** (sombre, aux surfaces neutres) et **Soleil** (le tirage renforcé, pour lire dehors). Le mode se règle par appareil dans « Affichage » (§ 6) ; sans réglage, la coque suit l'appareil.

### Cinq couleurs, un sens chacune, une forme qui le double

| Couleur | Jetons | Sens, et rien d'autre | Forme qui la double, lisible sans légende |
|---|---|---|---|
| **Encre** #141638 | `fg`, `ink` | **Ce qui est** : le texte, le fait, le décidé ; une case « gardé » du Mètre, une étape franchie, le bouton principal, ce qui est actif | trait plein, aplat d'encre |
| **Héliographie** #48449C | `accent` | **Les pièces** : liens, sources, documents, focus | **souligné**, toujours |
| **Héliographie en tireté** (texte #363864 sur lavis #F0F1FD) | `warning`, `warning-soft`, cadre `accent` | **À vérifier** : l'application doute d'une source (collecte en retard, lot CFC hors des codes de l'entreprise, installateur peut-être nommé, poste sans prix) | cadre **tireté** `accent`, triangle `TriangleAlert` en `text-accent` et le mot (« À vérifier ») |
| **Rouge** #C31214 | `signal`, `danger` | **Aujourd'hui, compteurs, trous, erreurs** (règle ci-dessous) | **un mot**, toujours (« Aujourd'hui », « En retard », « 8 trous ») ; une erreur ajoute le glyphe `barrage` et une phrase |
| **Jaune** #FDD625 | `sorti` | **Sorti du dossier** : écarté, fermé sans décision, perdu, fenêtre passée, document expiré | **biffé** (`biffure`), toujours cerclé d'encre (`ring-on-sorti`) ; jamais un texte |
| **Vert** #0B6E37 | `success` | **Passé** : gagné, signé, parti, enregistré. Jamais un bouton | **coche** (`Check`) et mot |

L'héliographie porte deux formes qui ne se confondent pas : souligné, une pièce ; tireté, ce qui reste à vérifier. Aucun dégradé décoratif, aucune lueur.

**La règle du rouge.** Le rouge (`signal`, `danger`) ne marque que quatre choses :
- **les compteurs** : pastilles du menu et des onglets (`CountBadge`, la convention des pastilles de l'iPhone), « 8 trous » ;
- **aujourd'hui** : une échéance du jour (« Aujourd'hui », « Fin d'enquête aujourd'hui »), une action en retard (« En retard »), la case du jour de l'Agenda, le point du jour de la `Cote` le jour de l'échéance (les autres jours, il est d'encre), le fond d'une marque de la Carte dont un chantier ferme aujourd'hui, le mot « aujourd'hui » d'une ligne « Ailleurs » qui compte des échéances du jour d'autres entreprises (`text-danger font-medium`, le reste de la ligne en `text-muted`, § 7) ;
- **les trous** d'une lettre (« [à compléter] ») ;
- **les erreurs** à corriger (`danger`, avec le glyphe `barrage`).

De demain à J-7, une échéance s'écrit **à l'encre** (pastille à contour d'encre, bande fine d'encre). Le rouge ne touche jamais un montant, le gagné, le gardé, un état « prêt », un chargement, « Maintenant », la case en cours du Mètre, une question de client, un devis relu, ni la pastille « Obligatoire » (contour d'encre). Mesure du 2 nov. : 21 cartes du Tri sur 176 portent du rouge (la fenêtre ferme aujourd'hui), au lieu de 176 sur 176. Les fichiers qui peuvent écrire du rouge plein sont listés par le garde-fou « rouge permis » (`src/garde-fous.test.ts`, qui compte aussi `badgeClass("signal")`) : `src/components/ui/{badge,deadline,bande,cote}.tsx`, `agenda/agenda-days.tsx` (case du jour), `tri/triage-card.tsx` (bandeau « Fin d'enquête aujourd'hui »), `a-valider/*` et `projets/[id]/offre/[companyId]/trous.tsx` (trous), et `src/components/ui/dictation-button.tsx` (point d'enregistrement, inchangé depuis la v3.3 et figé avec l'espace client). Une entrée de plus demande l'accord du chef de projet.

**Ce qui n'a jamais de couleur :**
- **un montant** : toujours à l'encre (`fg`, `fg-2` ou `muted`), même gagné ou perdu ; jamais `text-signal`, `text-success`, `text-danger` ni `text-warning` sur un `Montant` (garde-fou) ;
- **une entreprise** : sa hachure de matière (`Matiere`) et son `Sceau` disent qui elle est, la couleur dit l'état. L'entreprise choisie (« Je travaille pour », § 6) se dit de même : son sceau dans un cadre d'encre, jamais une teinte, jamais le rouge (ce n'est ni un jour, ni un compteur, ni un trou, ni une erreur) ;
- **un lavis sans mot** : un fond teinté porte toujours un mot (« Écarté », « 8 trous », « À vérifier »).

### Les jetons

| Jeton | Tirage (clair) | Nuit (sombre) | Soleil | Sens |
|---|---|---|---|---|
| `bg` | #FAFAFC | #0E0F13 | #FFFFFF | papier : une seule feuille. Déjà appliqué au `body` |
| `surface` | #FFFFFF | #25272F | = tirage | panneau, champ, menu |
| `surface-2` | #F0F1FD | #2F323B | = | lavis : survol de ligne, en-têtes, titres de jour |
| `line` | #D2D4E7 | #3E414D | #8A8FB7 | filet de liste, bord d'un panneau ordinaire |
| `line-strong` | #8A8FB7 | #767A8C | #141638 | bord des champs, bouton secondaire, cartouche, cadre qui porte une décision |
| `fg` | #141638 | #ECEEF8 | = | encre du texte, titres |
| `fg-2` | #363864 | #C9CCE0 | = | texte secondaire important (valeurs, libellés) |
| `muted` | #565A82 | #A7ABC6 | #363864 | descriptions, informations annexes |
| `faint` | #8386A8 | #80859F | #565A82 | **jamais pour du texte à lire** : icônes de `Meta`, invites, désactivé |
| `accent` | #48449C | #B3B6FD | = | pièces : liens soulignés, focus, tireté « à vérifier », barres de score |
| `accent-hover` | #393289 | #C9CCFF | = | survol des liens |
| `accent-soft` | #EAEBFE | #363A66 | = | sélection, « Vous » |
| `signal` | #C31214 | #FF6F64 | = | rouge : aujourd'hui, compteurs, trous, point du jour |
| `signal-soft` | #FFD4D1 | #4A2229 | = | lavis des **trous** seulement (trou par trou, § 7) |
| `on-signal` | #FFFFFF | #0E1017 | = | texte sur le rouge plein |
| `sorti` | #FDD625 | #C9AA36 | = | jaune : sorti du dossier, toujours biffé ou cerclé |
| `on-sorti` | #141638 | #0E1017 | = | liseré, biffure et texte sur le jaune |
| `success` | #0B6E37 | #7BDBA3 | = | vert : passé (gagné, signé, parti), jamais un bouton |
| `success-soft` | #DCF1E2 | #1B3727 | = | lavis du passé |
| `warning` | #363864 | #C9CCE0 | = | texte « À vérifier » (la valeur de `fg-2`) |
| `warning-soft` | #F0F1FD | #2F323B | = | lavis du cadre tireté (la valeur de `surface-2`) |
| `danger` | #C31214 | #FF6F64 | = | erreur à corriger |
| `danger-soft` | #FFD4D1 | #4A2229 | = | lavis d'une erreur |
| `on-solid` | #FFFFFF | #0E1017 | = | texte sur un aplat plein |
| `ink` | #141638 | #C5C9EE | = | bouton principal, ce qui est actif ; la nuit, une encre claire (luminance 0,60) |
| `ink-hover` | #292A57 | #D9DCF5 | = | survol du bouton principal |
| `on-ink` | #FFFFFF | #0E1017 | = | texte sur l'encre |
| `bande-connexion` | #141638 | #141638 | = | bande de la connexion au téléphone : encre fixe dans tous les modes (`ink` devient clair la nuit) |
| `overlay-shadow` | `0 16px 40px -12px rgba(20, 22, 56, 0.28)` | `0 16px 40px -12px rgba(0, 0, 0, 0.6)` | = | ombre des menus, de la palette et des feuilles |
| `backdrop` | `rgba(20, 22, 56, 0.34)` | `rgba(0, 0, 0, 0.55)` | = | voile derrière une feuille |

Soit **30 jetons de couleur**. Soleil reprend le tirage et n'en change que cinq (`bg`, `line`, `line-strong`, `muted`, `faint`), plus `--trait-champ`. `warning` vaut `fg-2` et `warning-soft` vaut `surface-2` : « à vérifier » ne passe jamais par la seule couleur, mais par la forme (cadre tireté `accent` et triangle). Les surfaces de la nuit sont grises à peine teintées (chroma OKLCH de 0,008 à 0,028) ; l'encre et l'accent gardent leur lavande héliographique. `--line` dans le tirage : #D2D4E7, gardé après les captures (les pages ne paraissent pas plates : filet à 1,47:1 sur `surface`, 1,41:1 sur le papier) ; seule latitude (décision 8), jusqu'à #C5C8E0, jamais au-delà, si une page paraissait plate sur capture.

**Jetons sans couleur** (sous `:root`, surchargés par les blocs de la coque, figés dans l'espace client) :

| Jeton | Défaut (`:root`) | Au doigt (`pointer: coarse`) | Soleil au doigt | Rôle |
|---|---|---|---|---|
| `--control-h` / `--control-h-primary` | 2.5rem / 2.5rem (40 px) | 2.75rem / 3rem (44 et 48 px) | = | hauteur des commandes (§ 10) ; 40 px dans `.vitrine` |
| `--taille-petite` / `--interligne-petite` | 13px / 18px | 14px / 20px, dans la coque seulement | = | lus par `text-small` (§ 2) |
| `--trait-champ` | 1px | = | 2px, à toutes les tailles | épaisseur du bord des champs, du bouton secondaire et du bouton `danger` |
| `--barre-pouce-h` | 3rem | 4rem, dans la coque | 4rem | boutons secondaires de la barre du pouce |
| `--barre-pouce-principal-h` | 3rem | 4rem, dans la coque | 5.5rem | bouton principal de la barre du pouce |
| `--tab-bar-height` | 3.5rem | = | 4rem | barre d'onglets du téléphone |
| `--barre-pouce-reserve` | 0px | sous 1024 px de large, quand une barre du pouce de page est présente : `calc(var(--barre-pouce-principal-h) + 1rem + 1px)` | idem | place réservée en bas de `main` sous la barre du pouce fixe (§ 10) |

Les tailles de Soleil ne s'appliquent qu'au doigt : à la souris, Soleil ne change que les couleurs et le trait des champs. Autres jetons sans couleur, inchangés : `--panel-title-size` et `--panel-title-leading` (19/26), `--sceau-hachure` (0,55), `--ease-outil`, `--duree-cran` et `--duree-zoom` (§ 8).

### Contrastes

Rapports WCAG 2 calculés sur les valeurs des jetons. Dans les pages, la sonde de contraste (couples réels de texte et de fond) ne doit trouver aucun texte sous 4,5:1 (3:1 pour un texte de 24 px, ou de 19 px gras), dans aucun mode. Relevé du 3 nov. 2026 (24 pages, à 390 et 1280 px, dans le tirage, la nuit et Soleil, et à 1280 px sur un appareil sombre) : aucun couple sous le seuil, hors un bouton désactivé (« Localiser d'après l'adresse », exempté par le WCAG). Le contraste accru n'a pas été relevé dans les pages : il reprend les valeurs de Soleil, calculées ci-dessous.

| Couple | Tirage | Nuit | Soleil | Seuil |
|---|---|---|---|---|
| texte (`fg` / `surface`) | 17,48 | 12,87 | 17,48 | 4,5 |
| texte sur le papier (`fg` / `bg`) | 16,76 | 16,56 | 17,48 | 4,5 |
| texte secondaire (`fg-2` / `surface`) | 11,01 | 9,36 | 11,01 | 4,5 |
| descriptions (`muted` / `surface`) | 6,60 | 6,58 | 11,01 | 4,5 |
| sous-titres (`muted` / `bg`) | 6,33 | 8,47 | 11,01 | 4,5 |
| liens (`accent` / `surface`) | 8,13 | 7,82 | 8,13 | 4,5 |
| bouton principal (`on-ink` / `ink`) | 17,48 | 11,73 | 17,48 | 4,5 |
| rouge plein (`on-signal` / `signal`) | 6,15 | 6,98 | 6,15 | 4,5 |
| texte rouge, erreur (`signal`, `danger` / `surface`) | 6,15 | 5,47 | 6,15 | 4,5 |
| trou (`fg` / `signal-soft`) | 12,97 | 11,70 | 12,97 | 4,5 |
| sorti (`on-sorti` / `sorti`) | 12,33 | 8,40 | 12,33 | 4,5 |
| passé (`success` / `surface`) | 6,36 | 8,87 | 6,36 | 4,5 |
| passé sur son lavis (`success` / `success-soft`) | 5,37 | 7,71 | 5,37 | 4,5 |
| à vérifier (`warning` / `warning-soft`) | 9,81 | 8,05 | 9,81 | 4,5 |
| tireté à vérifier (`accent` / `warning-soft`) | 7,24 | 6,72 | 7,24 | 3 |
| bord des champs (`line-strong` / `surface`) | **3,14** | 3,50 | 17,48 | 3 |
| icônes (`faint` / `surface`) | 3,54 | 4,09 | 6,60 | 3 |
| point du jour (`ink` / `surface` ; `signal` / `surface` le jour de l'échéance) | 17,48 ; 6,15 | 9,19 ; 5,47 | 17,48 ; 6,15 | 3 |
| barre de score pleine (`accent` / `surface` ; `on-ink` / `ink` sur un interrupteur coché) | 8,13 ; 17,48 | 7,82 ; 11,73 | 8,13 ; 17,48 | 3 |
| filet (`line` / `surface`) | 1,47 | 1,47 | 3,14 | — |
| filet sur le papier (`line` / `bg`) | 1,41 | 1,89 | 3,14 | — |
| panneau contre papier (`surface` / `bg`) | 1,04 | 1,29 | 1,00 | — |

Trois couples restent sous 3:1 **par construction** ; une règle de forme les tient :
- le jaune seul sur blanc fait 1,42:1 : d'où le liseré `on-sorti` obligatoire (12,33:1) ou la biffure ;
- un lien contre le texte voisin ne se distingue pas par sa couleur seule : d'où le soulignement obligatoire des liens de pièces ;
- un panneau blanc contre le papier fait 1,04:1 : il se détache par son filet (§ 3). La nuit, la profondeur vient des surfaces (1,29:1).

**Daltonismes** (écart OKLab × 100, matrices de Machado ; sous 10, c'est la forme qui départage) :

| Paire | Deutéranopie, tirage | Deutéranopie, nuit | Protanopie, tirage | Forme qui départage |
|---|---|---|---|---|
| rouge / jaune | 36,52 | **4,74** | 46,47 | biffure et liseré du jaune |
| rouge / héliographie | 27,18 | 20,12 | 21,53 | souligné, tireté et triangle |
| rouge / vert | **8,71** | 10,34 | **9,39** | coche et mot ; jamais la même forme |
| vert / jaune | 43,97 | 11,26 | 37,59 | coche contre biffure |

### Motifs et utilitaire « à vérifier » (`globals.css`, `@utility`)

- **`biffure`** (jaune biffé, « sorti du dossier ») : aplat `--sorti`, liseré d'encre de 1 px (`box-shadow: inset 0 0 0 1px var(--on-sorti)`), traits d'encre à 45° tous les 4 px (image SVG écrite dans l'utilitaire). Toujours à côté d'un mot, jamais sous un texte, jamais avec un `ring-*` (même `box-shadow`). Glyphe de 10 × 10 `rounded-[2px]` dans `Badge` et `Deadline`, case « écarté » du Mètre, carré de 8 px d'une `Cote` dépassée, bande `sorti` de 5 px.
- **`barrage`** (le barrage de chantier, OSR art. 80) : bandes rouges et blanches à 45°. Le rouge est le fond (`var(--danger)` : il suit la nuit), les bandes blanches sont dans l'image (chemin `M-2 6l4 4M0 0l8 8M6-2l4 4`, tuile de 8 px : trois diagonales qui se raccordent). **Glyphe des erreurs seulement** : 10 × 10 dans `Badge tone="danger"`, 12 × 16 dans `Notice` et `FormMessage` d'erreur, dans un message d'erreur de la barre du pouce.
- **`a-verifier`** : cadre `1px dashed var(--accent)` et lavis `--warning-soft`, pour une ligne ou une case qui n'est pas une `Notice` (éditeur de devis, tableau d'estimation…). Toujours avec le triangle `TriangleAlert` en `text-accent` et un mot.

Une `url()` posée dans une variable CSS est écartée par Turbopack (commentaire de `select-chevron`) : l'image est écrite dans l'utilitaire. Aucun `linear-gradient` nouveau : le seul, `scroll-fade-x`, reste.

### Règles de `globals.css` hors des jetons

- **Liens de pièces soulignés** dans la coque : `:where(.coque) a.text-accent { text-decoration-line: underline; text-underline-offset: 3px }`. Un lien qui a l'allure d'un bouton (`panelLinkClass`) est souligné aussi : une pièce est soulignée. Dans l'espace client, la règle `.vitrine :where(a.text-accent)` existait déjà.
- **Flèche des listes déroulantes** (`select-chevron`) : trait #565A82 dans le tirage, #A7ABC6 dans la nuit (celle de l'appareil hors « Clair », ou la nuit choisie), #363864 en Soleil et au contraste accru ; règles posées dans l'ordre des blocs de thème, spécificité (0,4,0).
- **Vue aérienne atténuée la nuit**, dans la coque seulement : `.site-thumb img { filter: brightness(0.85) }` dans la nuit de l'appareil (hors « Clair ») et dans la nuit choisie ; `filter: none` en Soleil. Jamais dans l'espace client.

### Les blocs de thème

Dans `globals.css`, dans cet ordre exact :

| Bloc | Sélecteur | Ce qu'il pose | Spécificité |
|---|---|---|---|
| 1. le tirage | `:root` | les 30 jetons de la colonne « Tirage », les jetons sans couleur, `color-scheme: light` | (0,1,0) |
| 2. au doigt | `@media (pointer: coarse)` : `:root`, puis `:root:has(.coque)` | `--control-h` et `--control-h-primary` partout ; dans la coque seulement, le petit texte à 14/20 et la barre du pouce à 64 px | (0,1,0), (0,2,0) |
| 3. la nuit de l'appareil | `@media (prefers-color-scheme: dark)` : `:root:not(:has(.coque[data-theme="clair"], .vitrine))` | les 30 jetons de la colonne « Nuit », `color-scheme: dark` : pages sans coque (connexion) et coque réglée « Comme l'appareil » ; jamais l'espace client | (0,3,0) |
| 4. la nuit choisie | `:root:has(.coque[data-theme="sombre"])` | les 30 jetons « Nuit », `color-scheme: dark` | (0,3,0) |
| 5. Soleil | `:root:has(.coque[data-soleil])` | les 30 jetons du tirage, puis `--bg` #FFFFFF, `--line` #8A8FB7, `--line-strong` #141638, `--muted` #363864, `--faint` #565A82, `--trait-champ: 2px`, `color-scheme: light` : couleurs et trait seulement | (0,3,0) |
| 6. Soleil au doigt | `@media (pointer: coarse)` : `:root:has(.coque[data-soleil])` | barre du pouce à 64 et 88 px, barre d'onglets à 64 px | (0,3,0) |
| 7. contraste accru | `@media (prefers-contrast: more)` : `:root:has(.coque[data-theme="clair"])` ; `@media (prefers-contrast: more) and (prefers-color-scheme: light)` : `:root:has(.coque[data-theme="appareil"])` | exactement le contenu du bloc 5, quand le thème effectif est clair ; jamais les tailles | (0,3,0) |
| 8. réserve de la barre du pouce | `@media (width < 64rem)` : `:root:has([data-barre-pouce="page"])` | `--barre-pouce-reserve` (seul jeton qu'il touche) | (0,2,0) |

Puis le bloc figé de l'espace client (ci-dessous), (0,3,0), placé après les blocs de la coque. À spécificité égale, l'ordre décide : Soleil (5) passe devant la nuit (3 et 4) ; le contraste accru (7) ne vise jamais « Sombre » ni un appareil sombre réglé « Comme l'appareil » : la nuit choisie l'emporte, sans message ; le bloc figé passe devant tout sur les pages du client, qui n'ont jamais `.coque` (les blocs 4 à 7 l'exigent, le bloc 3 exclut `.vitrine`). Les blocs 3, 4, 5 et 7 redéfinissent **chacun les 30 jetons de couleur** : un jeton oublié garderait la valeur d'un autre mode. `src/components/ui/kit.test.ts` le vérifie en lisant le fichier, ainsi que les valeurs des blocs 1, 3 et 4, les mêmes déclarations dans les blocs 5 et 7 (trait des champs à 2 px), l'absence de taille hors des blocs 2 et 6, l'ordre des blocs (nuit de l'appareil, nuit choisie, Soleil, contraste accru, puis le bloc figé), `@theme inline` (`--text-small: var(--taille-petite)`, `--color-sorti`), les trois utilitaires et le chemin du `barrage`, le soulignement des liens de pièces, la flèche des listes sans média interne ; et, en rendant les composants, `ScoreBars`, `Deadline`, `Avancement` et `Metre` (la case en cours plus haute, jamais rouge), `Cote` (le point d'encre, rouge le seul jour de l'échéance), `Bande` (le gagné en double trait) et `Mur` (les mois vides en filets `line`).

### Fonds, textes et signes

- Aplat + texte : `bg-ink text-on-ink` (bouton principal, interrupteur coché), `bg-signal text-on-signal` (rouge, mot ou chiffre blanc : compteurs, aujourd'hui, « En retard »), `bg-sorti text-on-sorti ring-1 ring-inset ring-on-sorti` (le jaune ne va jamais sans son liseré, ou c'est un `biffure`).
- Lavis + texte : `bg-success-soft text-success` (passé, avec la coche), `bg-accent-soft text-accent` (sélection), `border border-dashed border-accent bg-warning-soft text-warning` (à vérifier, avec le triangle : `Badge` et `Notice` le posent), `bg-signal-soft` (trous seulement, texte à l'encre). `text-on-signal` ne va jamais sur `bg-signal-soft`.
- Hors de `src/components/ui`, jamais `text-warning`, `bg-warning-soft`, `bg-warning` ni `marker:text-warning` bruts : `Notice tone="warning"`, `Badge tone="warning"`, l'utilitaire `a-verifier` (avec `TriangleAlert` en `text-accent` et un mot), ou, pour une ligne de liste, `Bande ton="verifier"` et le triangle dans la première cellule.
- Les anciennes classes `text-white` sur un bouton deviennent `text-on-solid` ou `text-on-signal` (sinon illisible la nuit).
- **Bouton principal à l'encre** dans tous les modes (`Button variant="primary"` : `bg-ink text-on-ink hover:bg-ink-hover`) : 17,48:1 dans le tirage ; la nuit, encre claire et texte foncé (11,73:1).
- **Actif = encre** : l'onglet actif de la barre d'onglets (trait de 2 px au-dessus), l'élément actif de la barre latérale (feuille blanche à filet `line`, texte `fg` et trait d'encre de 2 px à gauche, `shadow-[inset_2px_0_0_var(--ink)]`), la case active d'un cartouche (filet d'encre de 2 px en haut, `shadow-[inset_0_2px_0_var(--ink)]`), l'onglet actif de `FilterTabs` (soulignement `border-ink`) et le choix d'une entreprise dans la barre du haut (cadre d'encre de 2 px tout autour, `shadow-[inset_0_0_0_2px_var(--ink)]`, carré : § 6). L'accent ne marque jamais ce qui est actif.
- **Le temps d'une ligne** se dit par une `Bande` de 5 px au bord gauche et un mot, jamais par un lavis (§ 5).
- **Point du jour** : le repère d'aujourd'hui de la `Cote` (10 px, 8 px en `sm`), un rond d'encre cerclé de `surface` (`bg-ink ring-2 ring-surface` : le filet le détache du trait, même quand le trait est à l'encre en Soleil) ; rouge cerclé d'encre (`bg-signal ring-2 ring-ink`) seulement le jour de l'échéance. Sur la Carte, le fond rouge d'une marque dit « ferme aujourd'hui », un point d'encre cerclé de `surface` « ferme d'ici 7 jours ». Le point qui glisse pendant le chargement d'un lien du menu est d'encre (`bg-ink ring-1 ring-surface`) : un chargement n'est pas une alerte (§ 6).

### Portée `.vitrine` : l'espace client figé, à l'encre de l'entreprise

L'espace client du devis (`/devis/accepter/[token]`, page « lien introuvable » comprise) et son aperçu (`/apercu/devis/[quoteId]`) **ne changent pas en v3.4** : ni la palette, ni le kit, ni les tailles, quel que soit le réglage d'Affichage de l'équipe. Leur `<main className="vitrine">` (et le bandeau de l'aperçu) les désigne à la feuille de styles. **Rien dans `src/app/(app)` ne porte la classe `vitrine`** (test).

Le gel :
- **Bloc figé** `:root:has(.vitrine):not(:has(.coque))` dans `globals.css`, après les blocs de la coque et juste avant le commentaire « Espace client du devis » : les valeurs v3.3 des jetons, en clair (31 propriétés et `color-scheme`) et dans `@media (prefers-color-scheme: dark)` (27 et `color-scheme`), avec `--taille-petite: 13px`, `--interligne-petite: 18px` et `--trait-champ: 1px`. `:root:has()` fige aussi le fond, la couleur du `body` et `getComputedStyle(documentElement)`. Spécificité (0,3,0), comme les blocs de la coque, et placé après eux. Pas de « ceinture » `.vitrine { color }` : elle lirait la nouvelle encre et écraserait les utilitaires de couleur.
- **Kit figé** `src/app/devis/accepter/[token]/vitrine-kit.tsx` : `Notice`, `NoticeTone`, `Badge`, `badgeClass`, `BadgeTone` et `FormMessage`, copiés mot pour mot de la v3.3, avec l'en-tête « Copie figée du kit v3.3 pour l'espace client : ne pas modifier, ne pas importer ailleurs. ». Seuls `client-space.tsx`, `sections.tsx`, `message-forms.tsx` et `accept-form.tsx` l'importent ; aucun fichier hors de `src/app/devis/accepter/` (garde-fou). Ces trois composants changent d'allure dans la coque (tireté, bord de 4 px, glyphes) : les jetons figés ne suffiraient pas.
- Ce que l'espace client importe encore du kit commun et qui **ne doit pas changer d'un pixel** : `Button` et `buttonClass` (`primary`, `secondary`, `ghost` ; le bord du secondaire lit `--trait-champ`, figé à 1 px), `inputClass`, `textareaClass`, `labelClass`, `checkClass`, `Field`, `Panel`, `panelLinkClass`, `Meta`, `MetaItem`, `Sceau`, `SiteThumb`, `Avatar`, `DictationButton`, `initials`, `cn` ; et, hors du kit, `shortCompanyName` (`tri/labels.ts`) et `addDays` (`documents/status.ts`, lu par `src/quotes/preview.ts`), qui ne changent ni de nom ni de comportement.
- **`viewport`** des deux pages : `themeColor` #F1F2EE (clair) et #0F1113 (sombre) ; `viewportFit: "cover"` vient de la racine. Les cookies d'Affichage n'y sont jamais lus : ces pages suivent l'appareil.
- **Aucune liste déroulante** côté client : ni `selectClass` ni `select-chevron` dans `src/app/devis/` ni `src/app/apercu/` (ils ne sont pas figés).
- **Jetons exemptés** : tout jeton du bloc `:root` doit être figé, ou dans le bloc `.vitrine`, ou exempté par écrit dans le test : `--sorti`, `--on-sorti`, `--barre-pouce-h`, `--barre-pouce-principal-h`, `--barre-pouce-reserve`, `--tab-bar-height`, `--control-h`, `--control-h-primary`, `--panel-title-size`, `--panel-title-leading`, `--sceau-hachure`, `--ease-outil`, `--duree-cran`, `--duree-zoom`. Un jeton nouveau lu par le kit commun (comme `--trait-champ`) ne passe pas sans être figé ou exempté.
- **Test** `src/app/vitrine.test.ts` : aucune classe `vitrine` dans la coque ; le bloc figé présent une fois en clair et une fois en sombre, déclarations égales aux constantes du test ; aucun jeton oublié ; le bloc `.vitrine` d'origine mot pour mot ; le kit figé et ses seuls importateurs ; aucune liste déroulante ; les deux exports ; le `viewport`.
- **Au pixel** : les 8 vues de référence (`.playwright-mcp/v34/reference-vitrine/` : `/devis/accepter/inconnu` et l'aperçu d'un devis, à 390 et 1280 px, en clair et en sombre, méthode de son `LISEZMOI.md`) restent identiques, sans cookie, avec le cookie « sombre » et avec Soleil. La comparaison (`scratchpad/v34-scripts/pixels.py`) compte un pixel quand un de ses canaux s'écarte de plus de 16 niveaux, et échoue aussi au-delà de 1'000 pixels d'un niveau d'écart (le seuil seul laisserait passer un jeton déplacé de moins de 17 niveaux) ; les cases de date de l'aperçu sont masquées (la date du jour y change). Ce qui reste au sens strict, 0 à 3 pixels sur certaines vues, est le bruit de lissage du navigateur. Ces captures ne s'écrasent jamais.

Valeurs figées (celles de la v3.3) :

| Jeton | Clair | Sombre |
|---|---|---|
| `bg` | #F1F2EE | #0F1113 |
| `surface` | #FFFFFF | #171A1D |
| `surface-2` | #F6F7F4 | #1E2226 |
| `line` | #E3E5DF | blanc 8 % |
| `line-strong` | #CDD0C8 | blanc 14 % |
| `fg` | #17191C | #ECEEF0 |
| `fg-2` | #3B3F45 | #C4C8CD |
| `muted` | #656A72 | #8D939A |
| `faint` | #9A9FA6 | #5F656C |
| `accent` (`accent-hover`, `accent-soft`) | #1F4FD8 (#1A43B8, #E7EDFC) | #7FA2FF (#9DB8FF, bleu 14 %) |
| `signal` (`signal-soft`, `on-signal`) | #FFCE1F (#FFF5CC, #17191C) | #FFD43B (jaune 14 %, #17191C) |
| `success` / `success-soft` | #137545 / #E3F3EA | #4CC38A / vert 12 % |
| `warning` / `warning-soft` | #A15C00 / #FDF1DC | #F2B441 / ambre 12 % |
| `danger` / `danger-soft` | #C2331F / #FCE9E6 | #FF7A66 / rouge 12 % |
| `on-solid` | #FFFFFF | #111316 |
| `ink` (`ink-hover`, `on-ink`) | #17191C (#2A2D32, #FFFFFF) | #ECEEF0 (#FFFFFF, #111316) |
| `bande-connexion` | #17191C | #17191C |

**L'encre de l'entreprise.** L'espace client ne porte pas les couleurs de Yzox : le bloc `.vitrine` de `globals.css` (inchangé, mot pour mot) y redéfinit l'accent et l'encre ; `vitrineStyle(company)` y pose `--vitrine-brand` quand l'entreprise a une couleur.

| Jeton | Clair | Sombre |
|---|---|---|
| `accent` | couleur de l'entreprise (`--vitrine-brand`), sinon encre #17191C | #ECEEF0 (encre claire), même avec une couleur |
| `accent-hover` | la même, mêlée à 14 % de noir (`color-mix`) | #FFFFFF |
| `accent-soft` | la même à 8 % sur blanc | blanc 8 % |
| `on-solid` | #FFFFFF | #111316 |
| `ink` (+ `ink-hover`) | comme `accent` | #ECEEF0 (#FFFFFF) |
| `on-ink` | #FFFFFF | #111316 |

- La couleur de l'entreprise (`companies.brand_color`, facultative) porte un texte blanc : elle est refusée sous un contraste de 4,5 avec le blanc (`brandColorError`, `src/brand/mark.ts`), et une couleur enregistrée qui échoue est ignorée à l'affichage. En mode sombre, une teinte foncée ne serait plus lisible : l'encre claire la remplace toujours.
- Les liens `text-accent` y sont soulignés (décalage 3 px) : une encre presque noire ne se distingue plus du texte par sa seule couleur.
- Les autres jetons y gardent leurs valeurs figées. Le bleu Yzox n'apparaît jamais côté client.
- **Rien d'autre n'y change de taille** : `--control-h` et `--control-h-primary` y restent à 40 px (les hauteurs au doigt du § 10 ne s'y appliquent pas), les titres de panneau à 17/24 (`--panel-title-size`, `--panel-title-leading`), la hachure du sceau à 35 % (`--sceau-hachure`), le petit texte à 13/18 et le bord des champs à 1 px. Les boutons à hauteur fixée (`h-12`, `h-11` de la barre d'actions) gardent la leur.
- **Pas de couleur de métier ni de marque dans l'application interne** : la couleur de l'entreprise ne sert que dans `.vitrine`. Ailleurs, les entreprises se distinguent par leur hachure (`Matiere`) et leur `Sceau`, toujours sans couleur.
- Seules couleurs écrites en dur, avec `.vitrine` : les plaques blanches (`bg-white`) sous un logo ou une signature, et les filets fixes du cadre de signature (#CDD0C8), dans les deux modes (§ 12).

## 2. Typographie

Une seule famille : **Instrument Sans** (variable, graisse et largeur), chargée dans `src/app/layout.tsx`. Le `body` est en 15 px / 1,55.

| Rôle | Classes | Taille |
|---|---|---|
| Titre de page (h1) | `font-display text-page-m lg:text-page` | 28/36 px téléphone, 30/36 px ordinateur |
| Titre des pages du client | `font-display text-page-sm` | 24/30 px (« Ce lien n'est plus valable », « Merci pour votre confiance ») |
| h1 de l'accueil au téléphone | `font-display text-[22px] leading-7` | 22/28 px (« Lundi 2 novembre. 9 choses à faire. ») |
| Titre de « Maintenant » (h2) | `font-display text-[24px] leading-[30px] lg:text-[26px]` | 24/30 px, 26 px dès 1024 px |
| Titre de panneau (h2 de `Panel`) | `font-display text-panel` | 19/26 px (17/24 dans `.vitrine`) |
| Titre de la carte du Tri (h2) | `font-display text-[19px] leading-6 line-clamp-2` | 19/24 px, 2 lignes au plus |
| Titre de section (h2 hors panneau, titre de carte) | `font-display text-section` | 17 px, semi-gras |
| Chiffres de cote | `font-cote` | 75 % de largeur, 600, chiffres tabulaires ; 20 px et plus, sauf marques de la Carte (§ 6) |
| Nombre d'une liasse (feuille des liasses du Tri) | `font-cote text-[20px] leading-[26px]` | 20/26 px |
| Lettres des interrupteurs d'entreprise du Tri | lettres du sceau, graisse 600, `font-stretch: 88%` | 17/20 px |
| Texte courant | `text-body` (ou rien : c'est la taille du body) | 15 px |
| Petit texte | `text-small` | **14/20 px au doigt dans la coque**, 13/18 px à la souris et toujours dans l'espace client |
| Micro (pastilles, groupes du menu) | `text-micro` | 12 px, partout |

- **Petit texte en variable** : `text-small` lit `--taille-petite` et `--interligne-petite` (`@theme inline` : `--text-small: var(--taille-petite)` et `--text-small--line-height: var(--interligne-petite)`). Le bloc « au doigt » de `globals.css` les porte à 14/20 sur `:root:has(.coque)` seulement : au téléphone, le petit texte se lit mieux dans l'application, et l'espace client reste à 13/18 (bloc figé). Seul le petit texte grandit : le corps de texte (15 px) et les pastilles (`text-micro`, `h-6`) ne changent pas, et la hausse de hauteur des pages qui en vient est admise (8 % au plus sur une page). Relevé du 3 nov. sur les 23 pages à 390 × 844 : l'accueil (−40 %), le Tri (−31 à −39 %) et Projets (6'544 puis 6'197 px) baissent ; le brouillon de Pully monte de 7,7 %, « Chantier signé » de 5,7 %, les autres de 4,4 % au plus ; deux pages dépassent : Paramètres +17,4 % (le panneau « Affichage » ajouté) et À valider +14,9 % (au-delà du plafond, à reprendre).
- `font-display` = largeur 88 %, graisse 600, interlettrage serré. Les `h1`, `h2`, `h3` sont déjà condensés par défaut.
- `text-page-sm` ne change pas : il reste aux titres des pages du client, au h1 du Tri au téléphone (§ 11 ; 22 px sous 390 px de large, pour qu'il tienne sur une ligne à côté de « À vérifier (6) » et de « 20 sur 20 ») et, au téléphone, au titre de plus de 80 caractères de la fiche du lieu (§ 6, pour que « Pour vos entreprises » reste dans le premier écran). Les autres h1 de l'application sont en `text-page-m`, sauf celui de l'accueil au téléphone (22/28, § 7).
- **Chiffres de cote** (`font-cote`, utilitaire de `globals.css` : `font-stretch: 75%`, graisse 600, `tabular-nums`, interlettrage 0,01 em ; l'axe de largeur d'Instrument Sans est déjà chargé, aucune police de plus) : **seulement pour des nombres de 20 px et plus** (cases « nombre » d'un cartouche, `Montant` à partir de `l`, coupe, mur, nombre d'une liasse). Exception : le nombre des marques de la Carte (canton et commune, `.map-mark-count`) et de la pastille de sa légende, en chiffres de cote 13 px (11 px dans la légende), parce qu'un nombre de 20 px ne tient pas dans une marque de 28 px (§ 6). Une case « objet » d'un cartouche (commune, client, état) reste en texte courant ; un montant plus petit reste à 100 %.
- **Chiffres tabulaires** (`tabular-nums`) pour les nombres, montants, dates, n° de dossier.
- **Casse de phrase partout** : « Dernier chantier gagné », pas « Dernier Chantier Gagné ».
- **Titres de projet** : toujours `displayHeading(p, { max? })` (`src/lib/sentence-case.ts`), seule entrée à l'écran (Projets, Agenda, Tri, palette, fiche du lieu et son onglet, plan du jour, lettres d'À valider, Suivi). Un titre « crié » par la source (plus de 60 % de capitales sur au moins 8 lettres, `isShouting`) passe en casse de phrase (`sentenceCase`), en gardant la commune, les sigles connus (CFC, SIA, EMS, CID, CHUV…), les unités (kV, kWh, MW) et les mots qui contiennent un chiffre (« SF6 ») ; la donnée ne change pas. Limite acceptée : un nom propre hors commune perd sa capitale. `max` coupe sur une ligne avec « … ».
- **Dates à l'écran** : « 1er nov. » (`shortDate`, l'année seulement si ce n'est pas celle d'aujourd'hui), « 1er novembre 2026 » (`longDate`) et « 1er novembre 2026 à 1 h 15 » (`longDateTime`, heure de Zurich), tous de `src/lib/format.ts`. Une heure s'écrit toujours par `clockLabel` : « 19 h », « 9 h 05 » (heure pleine sans minutes ; plus de « 19 h 00 » ni de « 11:00 », Agenda et pastilles d'échéance compris). Plus de « 01.11.2026 » ni de « 1 nov. » à l'écran : `formatDate` et `formatDateTime` restent aux PDF, e-mails, fichiers Excel et notes enregistrées en base. Une échéance s'écrit selon le lexique du temps (§ 7) : « Fin d'enquête aujourd'hui », « Délai d'offre dans 3 jours », « Enquête close le 30 oct. ».
- **Nombres** : décomptes « 1'061 » par `formatCount` (`src/estimates/numbers.ts`, même écriture au serveur et au navigateur), jamais `toLocaleString` ; taux « 75 % » par `formatRate` (espace insécable ; « — » sur un total nul).
- **Espaces insécables** (U+00A0) : après « CHF » et avant « HT » ou « TTC » (posées par `Montant`), et avant « : » dans les textes courts qui peuvent passer à la ligne (sous-lignes de cases, ligne du lot de l'Agenda, « Il manque : », légende de la Carte, pastilles) ; entre le nom d'une pastille d'état et son nombre (« Dans la file 885 ») ; entre le sigle d'un devis et son numéro (« MS 2026-002 », posée par `sigleDevis`) ; dans une heure et après le « à » qui la précède (« hier à 19 h 01 », posées par `clockLabel`, `relativeDateTime` et `longDateTime`) : l'heure ne se coupe jamais en fin de ligne.
- Les champs passent en 16 px au téléphone (`text-base`, pas de zoom iOS) : déjà dans `inputClass`.

## 3. Formes, espaces, profondeur

- Rayons par niveau, inchangés : `rounded-control` (10 px, boutons et champs), `rounded-row` (12 px, lignes et blocs dans un panneau), `rounded-panel` (16 px, panneaux et fenêtres). Pastilles : `rounded-full` ; glyphes `biffure` et `barrage` : `rounded-[2px]`.
- **Deux filets, deux rôles** (décision 8 de la v3.4) :
  - `line` (1,47:1 contre `surface`) pour les **panneaux ordinaires** et les séparateurs de liste. Sur le papier #FAFAFC, un panneau blanc se détache par ce filet (1,04:1 entre `surface` et `bg`) : une seule feuille, pas des boîtes posées dessus ;
  - `line-strong` (**3,14:1** dans le tirage, 3,50:1 la nuit) pour ce qui se touche ou se décide : le bord des **champs**, les **boutons secondaires**, les **cartouches** (`PageCartouche`, `Stakes`, la carte du Tri et son cartouche) et les **cadres qui portent une décision** (« Maintenant » et « Journée bouclée » qui le remplace, la feuille des entreprises d'À valider, une lettre d'À valider, le panneau d'un visa du registre, le cartouche de « Chantier signé ») ;
  - « Suivante » au Tri et la ligne des liasses n'ont **pas** de cadre fort : feuilleter ou ouvrir n'est pas décider.
- **`--trait-champ`** : l'épaisseur du bord des champs, du bouton secondaire et du bouton `danger` (`border-[length:var(--trait-champ)]`) : 1 px, 2 px en Soleil (à toutes les tailles), figé à 1 px dans l'espace client.
- **Pas d'ombre au repos.** Un filet ou rien. L'ombre `shadow-overlay` est réservée à ce qui flotte (menus, palette, feuilles) et déjà appliquée par `Menu`, `Dialog` et `Sheet`.
- **Bande** : le temps et l'état d'une ligne de liste passent par une bande de 5 px au bord gauche (`Bande`, § 5), jamais par un fond teinté.
- Grille de 8 px. Marges de page : 20 px au téléphone, 40 px sur ordinateur (posées par la mise en page, ne pas en rajouter). Largeur utile max. 1200 px.
- Entre sections : `space-y-8 lg:space-y-10` sur le conteneur de page (32–40 px).
- **Préférez des lignes de liste dans un panneau** à une grille de petites cartes. Séparez les sections par des titres et de l'espace, pas par des cadres en plus.

## 4. Icônes

`lucide-react`, importées une à une : `import { MapPin } from "lucide-react"`.

- Taille 18 px et trait 1,75 **automatiques** (règle `.lucide` dans globals.css). Pour une autre taille : `className="size-4"` (16), `size-[15px]`, `size-5` (20), `size-[22px]` (onglets du bas).
- Toujours `aria-hidden` quand un texte accompagne l'icône. Bouton sans texte : `aria-label` sur le bouton.
- Couleur : héritée du texte ; `text-muted` pour une icône d'accompagnement, `text-fg` pour l'élément actif (actif = encre, § 1).
- Les composants du kit prennent une icône en **élément** (`icon={<Send aria-hidden />}`), jamais en composant (`icon={Send}`).

## 5. Composants (`src/components/ui/`)

Tout s'importe depuis `@/components/ui` (ou le fichier précis). Les composants sans état fonctionnent dans les pages serveur ; `Dialog`, `Sheet`, `Menu` et `BarrePouce` sont des composants client. La v3.4 ajoute à `index.ts` `BarrePouce`, `BarrePouceMessage`, `barrePouceClass`, `Bande`, `bandeDe`, `type BandeTon` et `Avancement` ; rien n'en est retiré.

### Button, ButtonLink, buttonClass — `button.tsx`

```tsx
<Button variant="primary" icon={<Send aria-hidden />} loading={pending} onClick={send}>Envoyer</Button>
<Button type="submit" variant="primary" loading={pending}>{pending ? "Enregistrement…" : "Enregistrer"}</Button>
<ButtonLink href="/a-valider" size="sm">Relire</ButtonLink>
<a href={url} target="_blank" rel="noreferrer" className={buttonClass({ variant: "secondary", size: "sm" })}>Source officielle</a>
```

- `variant` : `primary` (l'action principale, **une seule par zone**, à l'encre dans tous les modes ; c'est aussi tout geste qui fait partir quelque chose : valider et envoyer, ouvrir dans la messagerie, créer le lien de signature, noter un devis remis en main propre), `secondary` (défaut), `ghost` (action discrète) ou `danger` (supprimer, retirer). **Plus de `success`** : le type `ButtonVariant` ne le connaît plus (un emploi oublié casse `tsc`) ; le vert ne dit que « passé ».

| Variante | Classes |
|---|---|
| `primary` | `bg-ink text-on-ink hover:bg-ink-hover` |
| `secondary` | `border-[length:var(--trait-champ)] border-line-strong bg-surface text-fg hover:border-faint hover:bg-surface-2` |
| `ghost` | inchangée |
| `danger` | `border-[length:var(--trait-champ)] border-fg bg-surface text-fg hover:bg-surface-2` : un contour d'encre, jamais un aplat rouge (« Supprimer » n'est ni une erreur ni « à vous ») ; l'icône est celle de l'appelant (`Trash2` pour une suppression, `RotateCcw` pour « Régénérer le lien ») |

- En Soleil, `line-strong` et `fg` sont la même encre : un bouton secondaire et un bouton `danger` ne se distinguent plus que par l'icône et le mot (accepté, § 9).
- Une barre du pouce est une zone : son bouton principal y est le seul (`BarrePouce`, plus bas).
- `size` (jetons `--control-h` et `--control-h-primary` de `globals.css`) : `md` (défaut : 40 px à la souris ; au doigt, `pointer: coarse`, 44 px, et 48 px pour `primary`), `sm` (44 px au doigt, 40 px à la souris, 32 px à la souris dès 1024 px) ou `lg` (48 px partout).
- **Hauteur fixée par l'appelant** : `cn` ne fusionne pas les classes ; `buttonClass` n'émet donc pas la hauteur de la taille quand `className` en contient une (`h-12`, `max-sm:h-12`, `h-full` ; pas `min-h-11`), testé par `button.test.ts`. Les hauteurs fixées de l'espace client (`h-12`, et `h-11` de sa barre d'actions) gardent ainsi la leur. Une hauteur écrite autrement (`size-12`) n'est pas reconnue.
- `loading` : roue + `aria-busy` + désactivé. `icon` : avant le texte. `type` vaut `"button"` par défaut : mettre `type="submit"` dans un formulaire.
- Le texte dit ce que fait le bouton : « Envoyer », « Préparer les brouillons », « Supprimer le document ». Pas de « → » ajouté.
- `button.test.ts` vérifie que `buttonClass({ variant: "danger" })` contient `border-fg` et ne contient ni `bg-danger` ni `text-on-solid`.

### JobButton — `src/app/(app)/job-button.tsx`

Bouton qui lance une tâche de fond de `jobs-actions.ts` et affiche le résultat dessous.

```tsx
<JobButton start={startDraftsBatch} label="Préparer les brouillons" runningLabel="Rédaction des brouillons…"
  hint="En arrière-plan : une à deux minutes." icon={<Sparkles aria-hidden />} align="end" />
```

Props : `start`, `label`, `runningLabel`, `hint?`, `variant?` (défaut `primary`), `size?`, `icon?`, `align?` (`end` dans un en-tête de page), `className?`. Seule la variante `primary` passe en pleine largeur, et seulement sous 640 px ; jamais sur tablette.

`CollectButton` (`src/app/(app)/collect-button.tsx`) : « Lancer la collecte », **secondaire par défaut** (la collecte tourne déjà chaque matin). Props : `variant?`, `size?`, `align?`, `className?`. Il vit dans l'en-tête du panneau « Collecte » des Paramètres (`parametres/sources-panel.tsx`, ancre `#collecte`, § 7) : l'accueil n'a plus de panneau « Sources ».

### Badge, CountBadge, badgeClass — `badge.tsx`

```tsx
<Badge tone="success">Gagné</Badge>
<Badge tone="warning">À vérifier</Badge>
<Badge tone="signal">8 trous</Badge>
<Badge tone="sorti">Écarté : pas notre métier</Badge>
<Badge tone="neutral" glyphe="biffure">Fermé sans décision</Badge>
<CountBadge value={toValidate} label="à valider" />
```

- `tone` : `neutral` (défaut), `accent`, `signal`, `success`, `warning`, `danger`, `sorti`. Chaque ton a sa forme, posée par le composant : un glyphe avant le mot, ou un point avec `dot`. `glyphe="biffure"` (ton `neutral`) pose le carré biffé devant le mot : une ligne sortie dans une liste où toutes le sont (onglets « Écartés » et « Fermés sans décision » du registre, § 7).

| Ton | Pastille | Glyphe avant le mot (sans `dot`) | Point (`dot`) |
|---|---|---|---|
| `neutral` | inchangée | aucun ; avec `glyphe="biffure"`, carré `biffure` 10 × 10 `rounded-[2px]` | `bg-faint` |
| `accent` | inchangée | aucun | `bg-accent` |
| `signal` | `bg-signal text-on-signal` (rouge, mot blanc) : **compteurs et trous seulement** | aucun | `bg-on-signal` |
| `success` | `bg-success-soft text-success` | `Check` 12 px | `bg-success` |
| `warning` | `border border-dashed border-accent bg-warning-soft text-warning` | `TriangleAlert` 12 px en `text-accent` | `bg-accent` |
| `danger` | `bg-surface text-danger ring-1 ring-inset ring-danger` | carré `barrage` 10 × 10 `rounded-[2px]` | `barrage` |
| `sorti` | `bg-sorti text-on-sorti ring-1 ring-inset ring-on-sorti` | carré `biffure` 10 × 10 `rounded-[2px]` | `biffure` |

- Taille inchangée : `text-micro`, `h-6`. Un `Badge` sans texte garde son glyphe, décoratif (`aria-hidden`).
- `CountBadge` : compteur rond **rouge à chiffre blanc** (`bg-signal text-on-signal` : la convention des pastilles de l'iPhone), rien si 0. Ses classes n'ont pas changé : le rouge vient des jetons.
- `badgeClass(tone, className)` habille un lien en pastille, **sans glyphe**.
- Correspondances : `STATUS_TONES` du dossier administratif (`entreprises/[id]/documents-section.tsx`) → `{ valide: "success", bientot: "warning", expire: "sorti", sans_date: "neutral" }` (un document expiré est sorti du dossier, pas une erreur) ; `STATUS_BADGE` (`src/documents/status.ts`, des classes, lu par aucun écran aujourd'hui) suit la même règle (`bientot` en `a-verifier`, `expire` en jaune cerclé) ; « Prêt » d'un message commun, « Prêt à envoyer » et « À préparer » en `neutral` (un état prêt n'est ni un jour ni un trou) ; « Confiance haute » (métiers lus par l'IA, fiche du lieu), « Haute » (tableau d'estimation), « Site du bureau » (provenance de l'e-mail d'un architecte) et « Dans la fiche » (pièce à joindre, page du brouillon) en `neutral` aussi (une lecture n'est pas un fait passé : ni vert ni coche) ; « À vérifier » d'une pièce à joindre (page du brouillon) en `warning` ; « Échec » d'un message commun reste `danger`.

### ScoreBadge, ScoreBars, SCORE_LABELS — `score.tsx`

```tsx
<ScoreBadge score={match.score} />                                       // barres + « Très pertinent »
<ScoreBadge score={2} showLabel={false} />                               // barres seules (libellé lu par les lecteurs d'écran)
<ScoreBars score={3} forme="rangee" sur={coche ? "encre" : "surface"} /> // interrupteur d'entreprise du Tri
```

Score 3 « Très pertinent », 2 « Pertinent », 1 « Possible » : trois barres, remplies 3/2/1. Le libellé donne son poids à la ligne : « Très pertinent » en `fg` semi-gras, « Pertinent » en `fg-2`, « Possible » en `muted`.

- `forme` : `colonnes` (défaut : trois barres verticales de 6, 10 et 14 px de haut) ou `rangee` (trois barres horizontales de 8 × 6 px, sous les lettres d'un interrupteur du Tri).
- `sur` : `surface` (défaut) : barres pleines `bg-accent`, vides **`bg-line`** (et non `line-strong`, qui devient l'encre en Soleil : la barre vide y serait plus sombre que la pleine) ; `encre`, sur la plaque d'un interrupteur coché (`bg-ink`) : pleines `bg-on-ink`, vides `bg-on-ink/30` (pleines à 17,48:1 dans le tirage, 11,73:1 la nuit).
- `ScoreBadge` : inchangé, avec `ScoreBars` par défaut. `kit.test.ts` vérifie qu'aucune classe rendue par `ScoreBars` ne contient `bg-line-strong`.

### Panel, listClass, rowClass, panelLinkClass — `panel.tsx`

```tsx
<Panel title="Relances" description="Envois restés sans réponse." action={<Link href="/suivi" className={panelLinkClass}>Voir le suivi</Link>} flush>
  <ul className={listClass}>
    <li><Link href={…} className={rowClass}>…</Link></li>
  </ul>
</Panel>

<Panel title="Coordonnées">…formulaire ou texte…</Panel>
```

- Props : `title?`, `description?` (rendue dans un `<div>` : `Meta` permis), `action?`, `flush?`, `id?` (ancre, `scroll-mt-24` inclus), `className?`.
- Titre en `font-display text-panel` : 19/26 px dans l'application, 17/24 px dans l'espace client (`.vitrine`). `panelLinkClass` a la hauteur des commandes (44 px au doigt, 32 px à la souris sur ordinateur).
- `flush` : contenu collé aux bords, pour une liste de lignes. Sans `flush`, marges de 20/24 px.
- `listClass` = filets entre lignes. `rowClass` = ligne cliquable pleine largeur (padding 20/24 px, survol `bg-surface-2`). Pour une ligne non cliquable : `<li className="px-5 py-3.5 lg:px-6">`.

### EmptyState — `empty-state.tsx`

```tsx
<EmptyState icon={<Inbox aria-hidden />} title="Rien à valider"
  action={<JobButton … />}>
  Préparez les brouillons de la semaine pour les projets très pertinents.
</EmptyState>
```

Props : `icon?`, `title`, `children` (une phrase qui dit **quoi faire**), `action?`, `className?`. À mettre dans un `Panel` (ou seul, sur le fond de page).

### Notice — `notice.tsx`

`<Notice tone="neutral|success|warning|danger" icon={…}>` : information d'état dans un panneau (lecture en cours, réussite, à vérifier, échec), icône à gauche. Pas un message de formulaire : pour ceux-là, `FormMessage`.

| Ton | Classes | Icône |
|---|---|---|
| `neutral` | inchangées | celle reçue |
| `success` | inchangées (lavis du passé) | celle reçue |
| `warning` | `border border-dashed border-accent bg-warning-soft text-warning` | toujours `TriangleAlert` en `text-accent` (l'icône reçue est ignorée) |
| `danger` | `border-l-4 border-danger bg-surface text-danger ring-1 ring-inset ring-line` | toujours le glyphe `barrage` 12 × 16 (`h-4 w-3 rounded-[2px] mt-px`) ; l'icône reçue est ignorée |

- Un avis « à vérifier » commence par « À vérifier : » quand l'appelant l'écrit (« À vérifier : lot CFC 283.4, hors de vos codes (273, 258). ») : le composant ne l'ajoute pas.
- `noticeGlyphe(tone, icon)` (exporté) rend le glyphe d'un ton : le triangle, le `barrage`, sinon l'icône reçue ; `FormMessage` le reprend.
- L'espace client garde la `Notice` de la v3.3 (kit figé, § 1).

### DictationButton — `dictation-button.tsx` (client)

`<DictationButton onText={(text) => …} disabled={…} />` : bouton « Dicter » sous un champ de texte. La reconnaissance vocale du navigateur (Chrome, Edge, Safari ; pas Firefox) transmet le texte phrase par phrase, la phrase en cours s'affiche en gris, « Arrêter la dictée » coupe le micro. Navigateur sans dictée : une phrase propose le micro du clavier. Utilisé pour « Travaux à faire » du devis sur plans.

### FilterTabs — `filter-tabs.tsx`

```tsx
<FilterTabs label="Filtrer par type" tabs={[
  { href: filterHref(f, { type: undefined }), label: "Tous", active: !f.type },
  { href: filterHref(f, { type: "enquete" }), label: "Mises à l'enquête", count: 120, active: f.type === "enquete" },
]} />
```

- Liens (paramètres d'adresse), sans JavaScript. Onglets soulignés, **actif à l'encre** (filet `border-ink` de 2 px sous l'onglet actif, pastille `bg-surface-2 text-fg`), de la hauteur des commandes (40 px, 44 px au doigt). `count?` affiché dans une petite pastille après le libellé (`formatCount`). `aria-current="page"` sur l'onglet actif.
- Toujours sur une ligne : défile horizontalement à toutes les largeurs, avec un fondu sur le bord qui cache des onglets (`scroll-fade-x`, CSS seul). L'onglet actif est ramené dans la vue à l'affichage (`tabs-scroller.tsx`, seul bout client). Dans un `Panel flush`, placer avec `className="px-2 lg:px-3"` : le filet du bas sépare les onglets de la liste. Remplace les rangées de `FilterChip`.
- Plusieurs filtres : un `FilterTabs` par dimension, empilés avec `space-y-3`, ou un `<select>` (`selectClass`) dans une barre de filtres quand la liste est longue (cantons, entreprises nombreuses).

### Field, FormMessage, inputClass, selectClass, textareaClass, checkClass, labelClass — `field.tsx`

```tsx
<Field label="E-mail du destinataire" hint="Adresse officielle du bureau." error={state.error}>
  <input name="email" type="email" className={inputClass} />
</Field>
<Field label="Canton"><select name="canton" className={selectClass}>…</select></Field>
<Field label="Notes" optional><textarea name="notes" rows={4} className={textareaClass} /></Field>
<label className="flex items-center gap-2.5"><input type="checkbox" className={checkClass} /> Commune prioritaire</label>
{state.error && <FormMessage>{state.error}</FormMessage>}
{state.ok && <FormMessage tone="success">Enregistré.</FormMessage>}
```

- `Field` : `label`, `hint?`, `error?`, `optional?` (ajoute « (facultatif) »), `className?`. Le libellé enveloppe le contrôle : pas besoin d'`id`.
- `fileClass` : champ fichier natif (`<input type="file">`), bouton « Choisir un fichier » à l'allure d'un bouton secondaire.
- `inputClass` et `selectClass` prennent toute la largeur (`w-full`). Pour un petit select en ligne (attribution, rôle), l'envelopper dans un conteneur de largeur fixe (`w-44`, `w-48`) ; au téléphone, pleine largeur.
- Champs (`Field`, `inputClass`, `selectClass`, `textareaClass`, `fileClass`) : hauteur des commandes (`h-(--control-h)` : 40 px, 44 px au doigt), rayon 10, bordure `line-strong` d'épaisseur `--trait-champ` (`border-[length:var(--trait-champ)]` : 1 px, 2 px en Soleil), anneau de focus `accent` de 3 px. `aria-invalid` passe la bordure en rouge.
- `selectClass` dessine sa flèche par l'utilitaire `select-chevron` de `globals.css` (chevron de 16 px à 12 px du bord droit ; trait #565A82 dans le tirage, #A7ABC6 la nuit, #363864 en Soleil et au contraste accru, par les règles de `globals.css`, § 1) : sans elle, une liste ressemble à un champ à remplir, surtout au téléphone où rien ne la révèle au survol. Pas d'URL de données dans une classe arbitraire : ses espaces la coupent en plusieurs classes que Tailwind ne génère pas.
- `FormMessage` : `tone` `danger` (défaut), `success` ou `warning`, avec les classes et les glyphes de `Notice` pour ces trois tons (succès avec `Check` de 16 px). Son rôle (`alert` ou `status`) ne change pas.
- Formulaire : `space-y-5` entre champs, grille `grid gap-5 sm:grid-cols-2` pour les champs courts. Bouton d'envoi en bas, `primary`.

### Meta, MetaItem — `meta.tsx`

```tsx
<Meta>
  <MetaItem kind="place">{[p.commune, p.canton].filter(Boolean).join(", ")}</MetaItem>
  <MetaItem kind="company" marks={[{ letters: mark.letters, material: mark.material }]}>{mark.short}</MetaItem>
  <MetaItem kind="date">Publié le {shortDate(p.published_on, today)}</MetaItem>
  <MetaItem kind="reference">{ref.label} {ref.value}</MetaItem>
  <MetaItem kind="person">{p.architect}</MetaItem>
</Meta>
```

- `kind` : `place` (MapPin), `company`, `date` (CalendarClock), `reference` (FileText), `person` (User), `email` (Mail) ; ou `icon={<… />}` libre. `title?` pour l'info-bulle.
- `kind="company"` avec `marks` (`{ letters, material }[]`, de `getCompanyMarks` ou de `plan.marks`) : un à trois `Sceau size={20}` décoratifs à la place de l'icône, le nom restant écrit. **Plus jamais `Building2` pour une entreprise** : aucun `kind="company"` sans `marks`.
- Un `MetaItem` vide (null, "", false) n'affiche rien : pas besoin de `filter(Boolean)`.
- `wrap` : le texte passe à la ligne au lieu d'être coupé (phrase d'état : « Dernière connexion aujourd'hui à 8 h 12 »).
- `Meta` est un `<div>` : il se place dans la `description` de `PageHeader` ou de `Panel` (rendues dans un `<div>`), jamais dans un `<p>`.
- **Remplace toutes les chaînes « A · B · C ».**

### Tag, PROJECT_KIND_LABELS — `tag.tsx`

```tsx
<Tag kind={p.kind} />   // « Mise à l'enquête » ou « Appel d'offres »
<Tag>Hors corps de métier</Tag>
```

Étiquette neutre à filet pour un type ou une catégorie (pas un état : pour un état, `Badge`).

### Deadline — `deadline.tsx`

```tsx
<Deadline date={p.offer_deadline} label="Délai d'offre" passe="Délai d'offre passé" />   // « Délai d'offre », puis « J-3 »
<Deadline date={p.inquiry_end} label="Fin d'enquête" passe="Enquête close" />
<Deadline date={row.next_action_on} label="Prochaine action" kind="action" showDate />  // passée : « En retard », en rouge
```

- `date` : jour `AAAA-MM-JJ` ou instant ISO (l'heure va après « Aujourd'hui » ou « Demain », et dans l'info-bulle). `label?`, `passe?` (libellé du passé, lexique du § 7 : « Enquête close », « Délai d'offre passé » ; défaut « Fermé »), `today?` (jour suisse, sinon calculé), `showDate?`, `kind?`, `className?`.
- `kind` : `fenetre` (défaut : fin d'enquête, délai d'offre, échéance d'un document) ou `action` (prochaine action du suivi, à faire par le patron : passée, elle est « En retard », en rouge, jamais « sortie »).
- Rendu selon l'échelle du temps (`echeance(date, today)`, § 5, modules). Toutes les pastilles ont la même classe, passé compris : `inline-flex h-6 items-center gap-1 rounded-full px-2 text-small font-semibold`.

| Échéance | `kind="fenetre"` | `kind="action"` |
|---|---|---|
| `passe` (avant aujourd'hui) | pastille sortie `bg-sorti text-on-sorti ring-1 ring-inset ring-on-sorti`, glyphe `biffure` 10 × 10 : « {passe} le {date courte} » (« Enquête close le 30 oct. », « Délai d'offre passé le 30 oct. », « Fermé le 30 oct. »), sans libellé devant | rouge `bg-signal text-on-signal` : « En retard », puis « prévue le {date courte} » avec `showDate` |
| `jour` (aujourd'hui) | le libellé en `text-muted`, puis la pastille rouge `bg-signal text-on-signal` avec une horloge : « Aujourd'hui » (+ « 11 h 30 » si l'heure est connue) | idem |
| `semaine` (de 1 à 7 jours) | le libellé, puis une pastille à **contour d'encre** `bg-surface text-fg ring-1 ring-inset ring-ink` : « Demain » avec l'horloge (+ l'heure) ou « J-3 » ; avec `showDate`, la date exacte après « J-3 » (« 12 nov. à 12 h ») | idem |
| `loin` (plus de 7 jours) | l'icône `CalendarClock` en `faint` et la date courte en `fg-2` (« 1er nov. » ; avec `showDate`, l'heure en plus), sans pastille | idem |

- Info-bulle (`title`) et phrase lue (`sr-only`) : la date complète (« dimanche 1er novembre 2026 »). Plus de lavis jaune, plus de « Dépassé », aucune variante `dark:`. Une heure de minuit par défaut n'est pas écrite.
- Le libellé dit de quoi il s'agit (« Délai d'offre », « Fin d'enquête ») : jamais un mot seul comme « Offres ».

### Cote — `cote.tsx`

```tsx
<Cote start={p.published_on} end={p.inquiry_end} endLabel="Fin d'enquête" today={today} />
<Cote start={p.published_on} end={windowEnd} endTime={p.offer_deadline} endLabel="Délai d'offre" today={today} />
<Cote start={p.published_on} end={null} endLabel="Fin d'enquête" startLabel="Déposé le" today={today} />   // Genève
```

La fenêtre d'un chantier dessinée comme une cote de plan, en CSS seul, dans la grammaire des plans de Neuchâtel (RELConstr art. 46 al. 3 : ce qui est passé, en tireté) : traits d'extrémité obliques de 10 px ; la **part écoulée** (du début au repère d'aujourd'hui) **en tireté** (`border-t border-dashed`), le reste en trait continu ; le **point du jour**, rond d'encre de 10 px cerclé de `surface` (`bg-ink ring-2 ring-surface`), **rouge cerclé d'encre (`bg-signal ring-2 ring-ink`) le seul jour de l'échéance** (le rouge est le jour, pas chaque ligne), placé en proportion entre le début et la fin. Traits en `fg-2`. Dessous, « Publié le 24 oct. » à gauche et `<Deadline>` à droite.

- `start` et `end` : jours `AAAA-MM-JJ` (ou instants ISO). `endTime?` : l'instant exact du délai, passé à `Deadline` (« Aujourd'hui 11 h »). `today` : jour suisse, obligatoire (le calcul est fait au rendu, sans horloge cachée). `startLabel?` : « Déposé le » pour Genève (défaut « Publié le »). `className?`.
- Sans fin connue (Genève) : l'écoulé en tireté, la suite en **pointillé** (`border-dotted`), sans trait d'extrémité à droite, avec « Fin d'enquête non publiée » en `muted` (autre libellé : « Délai d'offre : date non publiée »). Le repère est alors au milieu : rien à mesurer.
- Fin dépassée : toute la ligne en tireté et, à la place du point, un carré `biffure` de 8 px (plus de ligne rouge).
- Lecteurs d'écran : le dessin est masqué et une phrase complète est lue (« Publié le 24 octobre, fin d'enquête le 27 novembre, dans 25 jours. »).
- Les deux libellés passent l'un sous l'autre sous 360 px, ou dès qu'ils ne tiennent plus sur une ligne. Composant sans état : utilisable dans une page serveur comme dans un composant client.
- `size="sm"` (`<Cote size="sm" … />`) : la ligne seule, de 11 px, point du jour de 8 px, **traits en `line-strong`** (et non `fg-2` : trente doubles traits sombres sous les filets d'une liste deviendraient l'élément le plus contrasté), sans les deux libellés dessous (la phrase lue reste). C'est la colonne vertébrale des lignes de Projets à l'ordinateur ; au téléphone, la `Bande` la remplace (§ 7). L'appelant ne la pose pas sans fin connue (enquêtes genevoises), pour une fenêtre close ni pour un appel d'offres sans date de publication.

### Metre — `metre.tsx`

```tsx
<Metre target={tri.target} segments={tri.segments} />                                   // carte « Maintenant » de l'accueil
<Metre target={progress.target} segments={progress.segments} current={Boolean(card)} /> // en-tête du Tri
```

Le lot de chantiers du jour dessiné comme un mètre de chantier : une case par carte du lot (`target`, 20 au plus) sur une rangée `flex gap-[2px]`, de 12 px de haut (`size="lg"`, défaut : `h-3`) ou 6 px (`sm` : `h-1.5`), coins de 2 px. La case en cours dépasse les autres de 2 px en haut et en bas (`-my-0.5 h-4`, `-my-0.5 h-2.5` en `sm`) : en Soleil et au contraste accru, `line-strong` vaut l'encre et le contour seul ne la distinguerait plus ; ses marges négatives gardent la hauteur de la rangée (12 px). Chaque état a sa forme, lisible sans couleur :

| Case | Rendu |
|---|---|
| gardé (`garder`) | `bg-ink` (aplat d'encre : ce qui est) |
| écarté (`ecarter`) | `biffure` (jaune biffé : sorti) |
| plus tard (`plus_tard`) | `border border-dashed border-ink bg-surface` |
| en cours (`current && index === done`) | `bg-surface ring-2 ring-inset ring-ink`, plus haute de 4 px (contour d'encre de 2 px, comme la case en cours d'`Avancement` : le rouge n'est pas « en cours ») |
| à venir | `border border-line-strong bg-surface` |

- `segments` : les décisions du jour prises **carte par carte**, dans l'ordre (`TriDecision[]`, de `TriProgress` dans `src/today/types.ts`) ; un visa de liasse n'y entre pas (lecture `.is("liasse", null)`, clé `triage_decided_cards_today`). Sur `/tri`, celles du serveur plus celles de la page ; une annulation retire la sienne.
- En `lg`, graduations « 5 10 15 20 » sous la rangée (`text-micro text-muted tabular-nums`), tous les 5 jusqu'à `target`, **masquées sous 1024 px** (`max-lg:hidden`) ; aucune en `sm`.
- `role="progressbar"`, `aria-valuenow` = cases remplies, `aria-valuetext` « 7 chantiers triés sur 20 ». Rien n'est rendu si `target` vaut 0.
- `cranIndex?` (Tri seulement) : la case à cet indice, qui vient d'être remplie, se remplit d'un cran à son apparition (`animate-cran`, 120 ms en 3 pas, une fois) ; une annulation la retire sans animation. Sans `cranIndex`, rien ne bouge (accueil). Aucun mouvement avec la réduction des animations.

### SiteThumb — `site-thumb.tsx`

```tsx
<SiteThumb lat={card.lat} lon={card.lon} label={card.commune} className="size-16 rounded-row" />     // vignette de la carte du Tri
<SiteThumb lat={win.lat} lon={win.lon} label={win.place} zoom={18} className="h-[120px] lg:h-40" />   // Dernier chantier gagné
```

Vue aérienne SWISSIMAGE de swisstopo autour du chantier (WMTS en projection web, `wmts.geo.admin.ch`, comme le fond de la Carte). Le point est calculé en pixels globaux Web Mercator et centré dans le cadre ; une grille de 5 × 3 tuiles de 256 px le couvre jusqu'à 1024 × 512 px.

- `zoom` (`16 | 17 | 18`) : 17 par défaut (environ 0,8 m par pixel en Suisse romande, le quartier : carte du Tri) ; 18, deux fois plus près, pour la parcelle : couverture de l'espace client, « Chantier signé », « Dernier chantier gagné », ligne « Lieu des travaux » du devis, fiche du lieu (17, puis 16, seulement quand la parcelle ne tient pas dans le cadre au zoom 18, § 14).
- **Exception d'image** : c'est une photo réelle, sans voile, dégradé ni texte posé dessus. Seul filtre : la nuit, dans la coque, elle est atténuée (`brightness(0.85)`, règle `.site-thumb img` de `globals.css`, § 1) ; Soleil la rend entière, et l'espace client ne la filtre jamais. L'élément racine porte la classe `site-thumb` (aucun changement de pixel). Croix de visée au centre (trait `fg` de 2 px, liseré `surface`) et pastille « © swisstopo » en bas à droite, obligatoire. Utilisations permises : § 11, « Exception d'image ».
- La taille se donne par `className` (vignette de 64 × 64 px sur la carte du Tri, sans mention ni nom de lieu, qui sont dans sa vue en grand : une `Dialog` ouverte par un appui ; 120 et 160 px dans « Dernier chantier gagné » ; carré au téléphone et 320 px sur ordinateur à côté de la parcelle ; 220 à 360 px en couverture ou seule sur la fiche du lieu ; au plus 512 px). Sous 512 px de large (requête de conteneur), les deux colonnes extérieures sont masquées et ne sont jamais chargées (`loading="lazy"`).
- `label` : la commune, lue dans « Vue aérienne autour du chantier, Murten » (`role="img"`).
- Sans coordonnées (appels d'offres simap) : plaque `surface-2` avec l'icône `MapPinOff` et la commune, ou « Lieu non publié ».
- Aucune politique de sécurité (CSP) ne limite les images : rien à configurer. Une tuile absente laisse le fond `surface-2`, sans icône d'image cassée.
- Les tuiles s'additionnent (`mix-blend-plus-lighter` dans une grille `isolate`) : quand le cadre tombe sur un demi-pixel, les bords lissés de deux rangées voisines ne laissent pas passer le fond en un trait sombre.

### LineIllustration — `line-illustration.tsx` (client)

```tsx
<LineIllustration src="/plan/journee-bouclee.svg" fallback={<span className="… rounded-full"><CheckCheck aria-hidden /></span>} />
<LineIllustration src="/plan/sans-vue.svg" className="h-[90px] w-[120px]" fallback={<MapPinOff aria-hidden />} />   // Dernier chantier gagné, sans lieu ni coupe
```

Dessin au trait monochrome posé en `mask-image` sur un bloc `bg-muted` : il suit le mode sombre et n'ajoute aucune couleur, comme `tri/tri-illustration.tsx`, mais avec un `src` libre (`public/plan/*.svg`). La taille se donne par `className` (160 × 120 px par défaut). `aria-hidden` : le titre voisin dit tout. Si le fichier ne se charge pas (vérifié par une image témoin), `fallback` prend sa place : une icône lucide, souvent dans un rond, ou rien. Dessins permis : § 11, « Illustrations au trait ».

### Matiere, materialFor, MATERIAL_LABELS — `matiere.tsx`

```tsx
<Matiere kind={materialFor(company.cfc_codes)} />   // 16 px, à côté du nom de l'entreprise
<Matiere kind="carreau" size={20} />
```

Pastille ronde à hachure de plan qui distingue les entreprises d'un coup d'œil (puces du Tri, message commun). Bordure `line-strong`, hachure en `fg-2` par `mask-image` (motif SVG de 8 × 8 px) : lisible à 16 px dans les deux modes.

| `kind` | Métier (codes CFC, comme l'image d'ambiance du devis) | `MATERIAL_LABELS` | Motif |
|---|---|---|---|
| `bois` | charpente (214, 224) | Bois | hachure à 45° |
| `conduite` | sanitaire, chauffage (24, 25) | Conduites | tubes en coupe |
| `panneau` | menuiserie (258, 273) | Panneau | panneau à fil (veines ondulées) |
| `carreau` | carrelage (281, 282) | Carreau | quadrillage |
| `enduit` | peinture, plâtrerie (227, 271, 285) | Enduit | pointillé |
| `generique` | autre | Générique | plein léger, sans hachure |

- `size` : 16 (défaut) ou 20. `aria-hidden` : le nom de l'entreprise est toujours écrit à côté ; la pastille n'est jamais seule.
- Décorative et neutre : jamais de couleur de métier, la couleur reste réservée au sens (§1).
- Les motifs vivent dans `src/brand/material.ts` (`MATERIAL_PATTERNS`, avec `Material`, `MATERIAL_LABELS` et `materialFor`, réexportés par `matiere.tsx`) : module pur, lu aussi par les tâches de fond qui n'importent aucun composant.

### Sceau — `sceau.tsx`

```tsx
const marks = await getCompanyMarks();                                                                 // Map id → { letters, material, short }
<Sceau letters={marks.get(c.id)!.letters} material={marks.get(c.id)!.material} size={40} />          // liste des entreprises
<Sceau letters={company.mark} material={company.material} size={96} />                               // couverture de l'espace client
<Sceau letters="FSC" material="conduite" size={24} label="FS Chauffage, très pertinent" />           // seul (Projets au téléphone) : image nommée
```

La marque d'une entreprise qui n'a pas de logo, dessinée en SVG (40 × 40 unités) comme un cartouche de plan : carré à rayon 8, fond `surface`, filet `line-strong` ; dedans, la hachure de sa matière (`MATERIAL_PATTERNS`, en `fg-2`, retrait de 3 unités ; `generique` : plein léger à 12 %), quatre traits de coupe en L aux angles (`fg-2`, trait de 1,25) et, au centre, une plaque `surface` qui porte les lettres en Instrument Sans condensée (88 %), graisse 600, `fg`.

- Hachure : **55 % sous 48 px** (jeton `--sceau-hachure`, pour que la matière se lise en petit), 35 % à 96 px ; dans l'espace client (`.vitrine`), 35 % à toutes les tailles, comme en v3.2.
- `size` : 20 et 24 (`MetaItem`, lignes de Projets, ligne du lot de l'Agenda, lettres d'À valider, palette, « Par entreprise » des Statistiques, « Pour vos entreprises » ; 20 dans le sélecteur d'entreprise de l'ordinateur, son menu et la rangée « Ailleurs » de l'accueil ; 24 dans le bouton d'entreprise de la barre du haut du téléphone, § 6), 28 (« Chantier signé », lignes de la feuille « Je travaille pour »), 40 (défaut : liste et fiche des entreprises, en-tête de l'espace client, aperçu du champ « Lettres du sceau ») ou 96 (couverture de l'espace client, panneau « Vitrine client », « Chantier signé » sans lieu ni coupe). Lettres de 15 unités pour 1 ou 2 caractères, 13 pour 3, 11 pour 4. **Petit sceau** à 20 et 24 px : plaque pleine largeur (36 × 22 unités), lettres de 22 unités (18 pour 4) plus condensées (75 %), sans repères d'angle, qui n'y seraient que du bruit : à 20 px, des capitales d'au moins 7 px.
- `letters` : `markLetters(name, override, neighbors)` (`src/brand/mark.ts`) donne les lettres choisies par l'entreprise (`companies.mark_letters`, 1 à 4 capitales ou chiffres), sinon le premier mot s'il est déjà en capitales (« MS Charpente et Couverture » : MS ; « APS Concept Carrelage » : APS), sinon les initiales des deux premiers mots significatifs, sans articles ni forme juridique (« L'Atelier du Bois Sàrl » : AB ; « Uniform » : U).
- **Lettres distinctes entre voisines** : si les lettres calculées d'une entreprise sans lettres choisies sont celles d'une autre (calculées ou choisies, active ou non), l'initiale du premier mot significatif qui suit s'ajoute, 4 caractères au plus (« FS Chauffage et Sanitaire » : FSC ; « FS Plâtrerie et Peinture » : FSP). Si la collision demeure (« FS Chauffage » et « FS Charpente »), le patron choisit des lettres ; des lettres choisies ne changent jamais. Dans l'application, toujours les lettres avec voisines : `getCompanyMarks()` (`src/brand/company-marks.ts`, toutes les entreprises, une lecture par requête, cache de React) ou, sur des entreprises déjà lues, `companyMarksFrom(companies)` (`src/brand/company-marks-from.ts`, pur : l'accueil, sans lecture de plus). L'espace client et l'aperçu gardent les lettres sans voisines (« FS »), comme en v3.2 (§ 12).
- **Toujours carré**, jamais rond : il ne se confond pas avec l'`Avatar` d'un membre de l'équipe. **Jamais de couleur** : ni jaune, ni couleur de marque.
- `aria-hidden` par défaut, **seulement quand le nom de l'entreprise est écrit à côté**. Seul (Projets au téléphone), il porte `label` (« FS Chauffage, très pertinent ») : il devient une image nommée (`role="img"`), avec une info-bulle.
- Le logo l'emporte quand il existe (en-tête de l'espace client, panneau « Vitrine client »). Le PDF du devis porte le logo, jamais le sceau.

### Avatar, initials — `avatar.tsx`

`<Avatar name={displayName(profile.full_name, email)} size="sm" />` : initiales sur fond `accent-soft`. `size` : `sm` (28 px) ou `md` (32 px).

### Stat, StatGrid — `stat.tsx`

```tsx
<StatGrid>
  <Stat label="Offres envoyées" value={sent} hint="12 derniers mois" />
  <Stat label="Taux de réponse" value="34 %" href="/suivi" />
</StatGrid>
```

Pour la page Statistiques (chiffres séparés par des filets, pas de cartes ; nombres par `formatCount`). Pas d'autre « chiffre héros », sauf les montants qui portent une décision, tous par `Montant` (ci-dessous) et toujours à l'encre : « Maintenant » sur l'accueil (20 px, sur la ligne du sigle du devis), `Stakes` et les totaux du Suivi (20 px), les cases « nombre » des cartouches (24 px) et « Chantier signé » (44 px, le HT). Toujours des montants réels (acceptés, notés dans le suivi ou calculés sur le devis), jamais une estimation.

### Stakes — `stakes.tsx`

```tsx
<Stakes stakes={plan.stakes} className="lg:hidden" />                       // accueil, téléphone : sous « Maintenant »
<Stakes stakes={plan.stakes} layout="column" className="max-lg:hidden" />   // accueil, colonne de droite
```

« En jeu » : ce qui attend une signature et ce qui est gagné, en CHF HT, dans un cartouche à filets (`cartoucheClass`, comme `PageCartouche`), `section aria-label="En jeu"`. Trois cases, chacune un lien vers le Suivi, et **vers la feuille du devis** quand la case n'en compte qu'un :

| Case | Lien | Sous le montant | À zéro |
|---|---|---|---|
| « À signer » | `/suivi?devis={id}` (un seul devis), sinon `/suivi?vue=a-signer` | « 1 devis », « 3 devis » | « Aucun devis signable en ligne » ; s'il y en a, dessous « 1 devis remis en main propre », et la case mène à ce devis (`/suivi?devis={id}`) ou à `/suivi` |
| « Relus cette semaine » | `/suivi?devis={id}`, sinon `/suivi?vue=relus` | idem | « Aucun devis relu » |
| « Gagné en novembre » | `/suivi?vue=gagne-mois` | « 1 chantier », « 2 chantiers » | « Rien encore ce mois-ci » |

- Libellé en `text-small text-muted` ; montant `<Montant size="l" round tax="HT">` (chiffres de cote 20 px). À zéro, la phrase remplace le montant. `TO_SIGN_EMPTY` et `handedLine(count)` sont exportés : le cartouche du Suivi les reprend tels quels.
- `layout` : `auto` (défaut : rangées sous 640 px, libellé à gauche et montant à droite ; trois colonnes dès 640 px) ou `column` (toujours en rangées, pour une colonne étroite).
- Données : `DayPlan.stakes`, de la fonction SQL `day_stakes`. « À signer » ne compte que **les devis que le client peut signer en ligne** : envoyés par e-mail ou par un lien, jeton en place, version envoyée non modifiée depuis, fin de validité connue et à venir, pas signés en ligne (mêmes conditions que la page du client et `accept_quote_signed` ; `isToSign`, `src/quotes/channel.ts`, en est le miroir) ; jamais un devis remis en main propre (il compte dans `handed`, la sous-ligne), ni un envoi d'offre noté « Devis ». Relus : parmi eux, ceux consultés depuis 7 jours. Gagné : depuis le 1er du mois (heure de Zurich), un devis signé en ligne avec son HT accepté (signé en ligne : la signature porte sur la dernière version envoyée, `isSignedOnline` ; un devis signé, rouvert puis renvoyé dans une nouvelle version attend une nouvelle signature et compte avec le HT du suivi) ; un projet qui a un devis et un envoi d'offre n'est compté qu'une fois. `quote_id` est posé quand la case ne compte qu'un devis.
- Anneau de focus à l'intérieur de la case (`focus-visible:outline-offset-[-2px]`) : le cartouche arrondi (`overflow-hidden`) le couperait au bord.
- Jamais d'assise du mur dans une case.

### Montant — `montant.tsx` ; `formatChf` (`src/offers/outcomes.ts`)

```tsx
<Montant value={17915.5} tax="HT" />                              // « CHF 17'915.50 HT », 15 px
<Montant value={stakes.toSign.amount} tax="HT" size="l" round />  // « CHF 17'916 HT », chiffres de cote 20 px
<Montant value={18980.25} tax="HT" size="xxl" />                  // « Chantier signé » : le HT en grand
<Montant value={20517.65} tax="TTC" />                            // « Chantier signé » : le TTC en seconde ligne, en text-fg-2
```

| `size` | Classes | Rôle |
|---|---|---|
| `s` | `text-small font-medium tabular-nums` | lignes denses |
| `m` (défaut) | `text-body font-medium tabular-nums` | lignes, « Ensuite », « Dernier chantier gagné », Suivi |
| `l` | `font-cote text-[20px] leading-[26px]` | « Maintenant », `Stakes`, totaux du Suivi, mur, cote totale de la coupe |
| `cartouche` | `font-cote text-[24px] leading-[30px]`, à toutes les tailles | cases « nombre » d'un cartouche (28 px rivaliserait avec le h1) |
| `xl` | `font-cote text-[28px] leading-8` | réservé : « Maintenant » est passé à `l` en v3.4, sur la ligne du sigle |
| `xxl` | `font-cote text-[44px] leading-[48px]` | « Chantier signé » |

- **Jamais coupé** : `whitespace-nowrap`, espace insécable après « CHF » et avant la taxe. « HT » ou « TTC » toujours écrit, en `text-small font-medium text-muted` à largeur normale, **sans exception** (le mur compris). `value` nul : rien n'est rendu. `round` : arrondi au franc.
- **Jamais teint** : la couleur du nombre est celle du parent, toujours l'encre (`fg`, `fg-2` ou `muted`), même pour un gain ou une perte ; aucun `text-signal`, `text-success`, `text-danger` ni `text-warning` sur un `Montant` (garde-fou).
- **HT en montant principal** dans l'application interne : le TTC n'apparaît qu'en seconde ligne, là où il compte (fiche du devis, « Chantier signé »). L'accueil, « Dernier chantier gagné », le Suivi et les Statistiques ne montrent que le HT : jamais un HT à côté d'un TTC qui se liraient comme deux montants. L'espace client, le PDF et les e-mails au client ne changent pas.
- `formatChf` reste le seul formateur, au serveur comme au navigateur : `formatChf(17915.5)` donne « CHF 17'915.50 », `formatChf(17915.5, { round: true })` « CHF 17'916 », `formatChf(20000)` « CHF 20'000 » (un montant entier s'écrit sans centimes). « CHF » toujours devant, apostrophe des milliers, point des centimes (`formatAmount`, sans `Intl`).
- **Un devis accepté a partout le même montant** (`src/quotes/amounts.ts`) : pour la version que le client a signée, `quoteAmounts` rend le HT et le TTC acceptés (`accepted_net`, figé à la signature, et `accepted_gross`), et `displayPositions` les lignes qui font ce HT (les totaux enregistrés, sinon les recalculés) ; pour une autre version, le calcul de la version courante. `wonNet` (HT accepté, sinon noté dans le suivi, sinon total) sert au Suivi, aux listes, aux classements, à l'accueil et à « Chantier signé ». Jamais un recalcul qui diffère d'un centime : MS 2026-002 vaut CHF 18'980.25 HT (20'517.65 TTC) à l'accueil, sur « Chantier signé », au Suivi, dans la liste et la fiche du devis, au PDF interne, sur la page du client et dans l'aperçu.

### PageCartouche, CartoucheCells, cartoucheClass — `page-cartouche.tsx`

```tsx
<PageCartouche title="Projets" label="Projets en chiffres" cells={[
  { label: "Pertinents", value: formatCount(1061), href: listHref({ vue: undefined }), active: vue === "pertinents" },
  { label: "Ferment d'ici 7 jours", value: formatCount(176), href: listHref({ vue: "ferment" }) },
  { label: "Collectés aujourd'hui", value: 0 },
  { label: "Tous", value: formatCount(1525), href: listHref({ vue: "tous" }) },
]} />
<PageCartouche title="À valider" label="À valider en chiffres" actionsInline actions={<PrepareButton />}
  cells={…} view={view && { label: "Trous à remplir", clearHref: "/a-valider" }} />
<CartoucheCells label="Le devis en bref" cells={[{ label: "Devis n°", kind: "objet", value: "2026-002" }, …]} />
```

En-tête de page à cartouche, comme au bas d'un plan : la rangée du retour (8 px dessous, comme `PageHeader`), `media` (images de la fiche du lieu), `lead` (sceau de 40 de la fiche entreprise) et le h1 (`font-display text-page-m lg:text-page`), `meta`, `actions`, puis 2 à 4 cases et `below`. **Seulement là où chaque case est un vrai filtre ou porte l'objet de la page** (§ 7) ; ailleurs, `PageHeader`.

- `CartoucheCell` : `label` (`text-small text-muted`), `value`, `kind` (`nombre`, défaut : chiffres de cote 24/30 à toutes les tailles ; `objet` : `text-body font-medium text-fg truncate`, titre complet en `title`), `sub?` (sous-ligne `text-small text-muted`), `href?` (la case est un filtre), `active?` (`aria-current="true"`, filet d'encre de 2 px en haut).
- Filets : `cartoucheClass` (`grid gap-px overflow-hidden rounded-panel border border-line-strong bg-line`, chaque case sur `bg-surface`) : les filets naissent des espaces d'un pixel, bien placés aussi dans une grille 2 × 2. Même classe pour `Stakes`. `columns="auto"` (défaut) : deux colonnes au téléphone, puis 2, 3 ou 4 dès 640 px ; une case seule sur sa dernière rangée prend les deux colonnes. `columns="3"` : trois colonnes dès 360 px, valeurs de 20 px, libellés sur une ligne.
- **Case-filtre** : la case active mène à la page sans `vue` (un second toucher montre tout) ; une case à 0 n'est pas un lien (rien à filtrer), elle affiche « 0 » avec sa sous-ligne habituelle. Survol `bg-surface-2`, anneau de focus à l'intérieur (`focus-visible:outline-offset-[-2px]`). Une valeur peut porter sa couleur de sens (« Trous à remplir » en `text-signal` : un compteur de trous), jamais un montant.
- `view` : un filtre posé donne la ligne « Vue : Trous à remplir. Tout afficher » sous les cases. `below` : pleine largeur sous les cases (Cote de la fenêtre). `help` : `<details>` « Comment ça marche » à la place de la phrase grise de description, sur la ligne de `meta` ; ouvert, il prend sa rangée. `label` : nom de la section des cases (« Projets en chiffres »).
- `actions` (comme celles de `PageHeader` : `headerActionsClass`) : au téléphone, deux par rangée à parts égales, une action seule en pleine largeur, un libellé trop long pour une demi-largeur sur sa propre rangée (jamais de débordement) ; dès 640 px une rangée ; dès 1024 px, une rangée à droite du titre, ou **sous le titre**, toujours à droite et sur une rangée, quand le titre n'aurait plus 28rem à côté (`headerTitleClass`, en-tête `lg:flex-wrap`) : jamais une boîte plafonnée où les actions s'empileraient en escalier et écraseraient le titre (brouillon à 1280 px : titre sur 952 px, actions dessous). `actionsInline` : une seule action `sm` à droite du titre, même au téléphone (À valider).
- `CartoucheCells` : les cases seules, pour le cartouche d'un objet dans une page (fiche du devis).

### Coupe — `coupe.tsx` (serveur) ; `src/quotes/coupe.ts` (pur)

```tsx
const layers = coupeLayers({ positions: displayPositions(quote, chosen), chosen, fallbackMaterial: materialFor(company.cfc_codes) });
{hasCoupe(layers) && <Coupe geometry={coupeGeometry(layers, { height: 320, total: acceptedNet, title: "Devis n° 2026-002" })} variant="planche" />}
<Coupe geometry={coupeGeometry(layers, { height: 120, title })} variant="vignette" />   // « Dernier chantier gagné » sans lieu
```

La coupe d'un devis, **côté équipe seulement** (jamais dans l'espace client ni l'aperçu) : ses couches de haut en bas, **dans l'ordre du devis** (pour un toit, la couverture au-dessus du lattage, comme une vraie coupe).

- Couches (`coupeLayers`) : une par groupe CFC s'il y en a au moins deux parmi les postes comptés (« CFC 224 Couverture », `cfcGroup` de `src/quotes/cfc-group.ts` ; « Autres travaux » sans CFC), sinon une par poste ; 6 couches comptées au plus (4 en vignette), les plus lourdes gardant leur rang, le reste réuni dans « Autres (3 postes) ». Épaisseur proportionnelle au HT, 14 px au moins, 2 px entre deux couches. Hachure de la matière du code CFC (sinon celle de l'entreprise) ; deux voisines de même matière sont hachurées en sens opposé.
- Option non choisie et poste sans prix : en bas, en tireté (`stroke-dasharray="4 3"`), 14 px chacun, sans hachure ni épaisseur tirée d'un montant absent (« Option : Fenêtre de toit, CHF 1'726.50 », « À chiffrer (3 postes) »). Une option choisie par le client est une couche pleine.
- **À partir de 2 couches comptées seulement** (`hasCoupe`) : avec une seule, la coupe ne porterait que le total, déjà écrit à côté.
- Cotes à droite : un petit trait à chaque limite, puis le montant à deux décimales (« CHF 11'328.00 », `text-small font-medium tabular-nums`) et, en planche, le libellé (complet en `title`). Les textes sont posés à 18 px au moins l'un de l'autre ; un texte décalé de sa couche reçoit un trait de rappel de 1 px (`fg-2`), comme une cote rappelée. En planche, chaque cote se voit réserver ses lignes de 18 px (`note` de la géométrie) : deux au moins quand elles tiennent toutes dans la hauteur (le libellé passe **sous le montant**, sur toute la largeur de la colonne), trois là où l'écart jusqu'au texte suivant le permet (libellé sur deux lignes, `line-clamp-2`) ; trop de couches pour deux lignes chacune (10 couches dans 320 px) : le libellé reste coupé à côté du montant, sur une ligne. Les lignes d'une cote ne touchent jamais celles de la suivante. La vignette garde ses montants seuls, une ligne chacun.
- `planche` : cote totale verticale à gauche (trait `fg-2`, extrémités obliques, « CHF 18'980.25 HT » en chiffres de cote 20 px), bloc de 96 px de large ; `role="img"`, nommé par la phrase de la géométrie (« Coupe du devis n° 2026-002 : 4 couches, CHF 18'980.25 HT. Couverture en tuiles plates à emboîtement, CHF 11'328 ; … »). `vignette` : bloc de 72 px, sans cote totale ni libellés, `aria-hidden` (elle est dans le lien de toute la carte, dont elle deviendrait sinon le nom).
- **Hauteurs** : la page calcule la géométrie pour une hauteur donnée, deux fois quand la hauteur change avec l'écran (`lg:hidden` et `max-lg:hidden`), plutôt qu'un SVG étiré qui déformerait la hachure : planche de « Chantier signé » 240 px au téléphone, de la fiche du devis 200 px, 320 px dès 1024 px pour les deux ; vignette 120 px, 160 px dès 1024 px. Pour la version acceptée, la cote totale est le HT accepté (`total`).
- Aucune couleur, aucune animation.

### Mur, Assise — `mur.tsx` (serveur) ; `src/stats/wall.ts` (pur)

```tsx
<Mur rows={buildWall(wins, { currentMonth: 11, materials })} />                 // Statistiques, sur won_wall(2026)
<Assise row={row} highlight={`devis:${quote.id}`} yearMax={yearMax} />          // Chantier signé, à partir de 2 pierres
```

Le mur de l'année : une assise par mois écoulé, le mois en cours en haut, janvier en bas, aucun mois futur.

- **Pierre** : une par affaire gagnée, 28 px de haut, 2 px d'écart, 6 px de large au moins, largeur proportionnelle au HT dans la largeur du mois ; le mois le plus lourd prend toute la largeur, les autres en proportion. Hachure de la matière de l'entreprise **en vert** (masque `bg-success` : le gagné est vert) ; **signé en ligne : contour plein d'encre** de 1,5 px ; **noté gagné à la main : tireté**. Libellé du mois à gauche (« nov. », `text-small text-muted`), total à droite en `<Montant size="l" round tax="HT">`, à l'encre.
- **Mois sans gain** : les mois vides consécutifs forment un seul bloc (`WallGap`) : un filet de 2 px `line` par mois au pas de 4 px (jamais `line-strong`, qui devient l'encre en Soleil : l'absence y pèserait plus que les gains), une seule étiquette (« janv. à sept. », « juin » pour un mois seul) et « Rien » à droite. Neuf mois vides font 36 px, pas un échafaudage vide.
- Les pierres **ne sont pas des cibles** : ni lien, ni bouton ; les gains se listent en liens sous le mur. `role="img"` par rangée (« Octobre : 2 chantiers, CHF 226'144 HT. ») et un seul par bloc vide (« De janvier à septembre : aucun chantier gagné. »).
- `Assise` : une seule rangée, **seulement à partir de 2 pierres** dans le mois (avec une seule, elle ne dit rien de plus que la phrase du mois), de largeur rapportée au mois le plus lourd de l'année (`yearMax`), total à droite ; la pierre désignée par `highlight` (`{kind}:{id}`) est cerclée d'encre (`ring-2 ring-ink ring-offset-2`).
- `companyLine(count, amount)` : « 3 chantiers, CHF 245'124 HT », « Rien encore cette année ».

### Parcelle — `parcelle.tsx` (serveur) ; `src/places/parcel.ts` (pur)

```tsx
const zoom = parcelZoom(parcel.rings, { width: 163, height: 163 }, point);   // 18, sinon 17 puis 16
<Parcelle drawing={parcelDrawing(parcel.rings, { width: 640, height: 512, center: point, metersPerUnit: metersPerPixel(zoom, lat) })}
  label="Parcelle 952, Crissier, 962 m²" spoken="Parcelle 952 à Crissier, 962 m², encombrement 55 m sur 37 m"
  className="aspect-square rounded-panel border border-line lg:aspect-auto lg:h-80" />
```

La parcelle redessinée à l'encre à partir de sa géométrie publique (§ 14), à côté de la vue aérienne et **au même cadrage** : même centre (le point publié), même échelle (`metersPerUnit`, 0,41 m par pixel au zoom 18 vers 46,5° N). Le SVG a une taille fixe en pixels, centré dans un cadre `overflow-hidden` comme les tuiles de `SiteThumb` : la croix de visée tombe au même endroit dans les deux cadres, quelle que soit leur largeur. Nord en haut.

- Fond `surface` dans les deux modes ; contour d'encre (`stroke-fg`, 1,5 px, `vector-effect="non-scaling-stroke"`) ; hachure légère à 45° (`fg-2` à 20 %) ; tous les anneaux dans un chemin `fill-rule="evenodd"` : une enclave reste vide.
- Deux cotes d'**encombrement** en mètres, hors du contour, en bas (largeur) et à droite (hauteur) : trait de 1 px `fg-2`, extrémités obliques de 10 px, « 55 m » et « 37 m » (13 px, chiffres tabulaires, arrondis au mètre ; « 1'240 m » pour un domaine), sur un fond `surface` : quand la parcelle touche le bord du cadre (cadre de 163 px au téléphone), le texte est ramené dans le cadre, au-dessus de la mention, plutôt que coupé ; croix de visée sur le point publié. Une parcelle qui ne tient pas dans le cadre même au zoom 16 (Bretigny-sur-Morrens, 48'506 m²) est dessinée sans cotes (`parcelCotes`), qui en sortiraient coupées ; la légende garde la surface.
- Dessous, `label` : « Parcelle 952, Crissier, 962 m² » (`text-small text-fg-2`, surface du contour par la formule de Gauss), suivi de « (bâtiment le plus proche du point publié) » quand le point tombait sur une route ; pastille « © cantons, swisstopo ». `role="img"`, nommé par `spoken`.
- Zoom (`parcelZoom`, choisi sur le plus petit cadre de chaque mise en page) : 18 ; 17, puis 16, seulement si l'encombrement plus 20 % ne tient pas dans le cadre au zoom 18. Quand le zoom du téléphone et celui de l'ordinateur diffèrent, la page rend deux paires (`lg:hidden`, `max-lg:hidden`).
- La tuile cadastrale colorée n'est **jamais** affichée : seule sa géométrie sert.

### Revele, SqueletteSortie — `revele.tsx` (serveur)

```tsx
<Revele>{/* contenu de la page */}</Revele>              // accueil, Tri, courrier, À valider, Suivi, Chantier signé
<SqueletteSortie>{/* squelette */}</SqueletteSortie>     // tri/, a-valider/, suivi/, gagne/[kind]/[id]/loading.tsx
```

« Suspense reveal » du guide Next, par `ViewTransition` de React : quand le contenu remplace un squelette, le squelette sort et le contenu entre en même temps, **en opacité seule, 120 ms chacun, sans délai** (`::view-transition-old(.squelette)` et `::view-transition-new(.revele)` dans `globals.css`). `default="none"` : aucune autre transition ne les anime, et aucune paire d'objets entre pages (jamais de `name`).

- `SqueletteSortie` seulement autour d'un squelette **propre à un segment** (Tri, À valider, Suivi, Chantier signé). Jamais autour de `(app)/loading.tsx` : il sert aussi aux pages qui n'ont pas de `Revele` (Projets, fiche du lieu, Carte, Statistiques…), et sa sortie se superposerait à leur contenu. L'accueil a `Revele` seul.
- Instantané avec la réduction des animations (toute transition de vue à 0 s), et dans un navigateur sans transitions de vue.

### Dialog, Sheet — `dialog.tsx` (client)

```tsx
const [open, setOpen] = useState(false);
<Button variant="danger" onClick={() => setOpen(true)}>Supprimer</Button>
<Dialog open={open} onClose={() => setOpen(false)} title="Supprimer l'entreprise ?" description="Cette action est définitive.">
  <div className="flex justify-end gap-2 p-5">
    <Button onClick={() => setOpen(false)}>Annuler</Button>
    <Button variant="danger" onClick={remove}>Supprimer</Button>
  </div>
</Dialog>
```

- `<dialog>` natif : le reste de la page est inerte, Échap ferme, clic sur le fond ferme, page figée derrière. Animation de 150 ms, coupée si l'appareil réduit les animations.
- Props : `open`, `onClose`, `title`, `hideTitle?` (sans bouton de fermeture : à prévoir dans le contenu), `description?`, `className?`.
- `Sheet` : même API, monte du bas (menus du téléphone).
- Un champ `data-autofocus` reçoit le focus à l'ouverture.

### Menu, menuItemClass — `menu.tsx` (client)

```tsx
<Menu label="Plus d'actions" trigger={<Ellipsis aria-hidden />} triggerClassName="grid size-(--control-h) place-items-center rounded-control hover:bg-surface-2">
  <Link href={…} role="menuitem" className={menuItemClass}><Pencil aria-hidden />Modifier</Link>
  <button type="button" role="menuitem" className={menuItemClass} onClick={…}><Trash2 aria-hidden />Supprimer</button>
</Menu>
```

Props : `trigger`, `label` (nom accessible), `placement?` (`bottom-end` défaut, `top-start`, `top-stretch` : au-dessus du bouton et à sa largeur exacte, pour le menu du compte dans la barre latérale), `header?` (un en-tête au-dessus des éléments, sous un filet `line` : « Je travaille pour » du sélecteur d'entreprise), `className?`, `triggerClassName?`. Flèches, Début, Fin, Échap, clic extérieur gérés. Les éléments sont les `[role="menuitem"]` et les `[role="menuitemradio"]` (avec `aria-checked`, v3.5 : le sélecteur d'entreprise, § 6) : les flèches les parcourent tous et un clic sur l'un d'eux ferme le menu et rend le focus au bouton, comme Échap. Menu ouvert, les flèches gauche et droite sont retenues (`preventDefault`) : elles n'atteignent pas les raccourcis de la page (cartes du Tri, qui ignorent de plus toute touche venue d'un `[role="menu"]`). `menuItemClass` et le bouton « Fermer » de `Dialog` ont la hauteur des commandes (44 px au doigt).

### Brand, BrandMark — `brand.tsx`

`<Brand />` (marque + « Yzox Command », lien vers l'accueil ; `href={null}` sans lien ; `size="lg"` ; `tone="on-ink"` : nom en blanc, « Command » à 70 %, pour la bande d'encre fixe de la connexion, `bg-bande-connexion`). `<BrandMark />` : le logo de l'application (`src/components/ui/brand-logo.png`, carré sombre aux coins arrondis et transparents). Icônes d'onglet et d'écran d'accueil : `src/app/icon.png` et `src/app/apple-icon.png`. Logo réservé à l'application : les devis portent le logo de l'entreprise, ou son `Sceau` sur la page du client (§ 12).

### Utilitaire `cn` — `cn.ts`

`cn("a", cond && "b")` assemble des classes. `className` passé à un composant sert à la mise en page (marges, largeur), pas à changer ses couleurs.

### BarrePouce, BarrePouceMessage, barrePouceClass — `barre-pouce.tsx` (client)

```tsx
<BarrePouce message={retour && <BarrePouceMessage action={boutonAnnuler}>{retour}</BarrePouceMessage>}>
  <Button className={barrePouceClass("secondaire")} icon={<X aria-hidden />} onClick={ecarter}><span className="truncate">Écarter</span></Button>
  <Button className={barrePouceClass("secondaire")} icon={<Clock aria-hidden />} onClick={plusTard}><span className="truncate">Plus tard</span></Button>
  <Button variant="primary" className={barrePouceClass("principal")} icon={<Check aria-hidden />} onClick={garder}><span className="truncate">Garder</span></Button>
</BarrePouce>
```

La barre des gestes, à portée du pouce : 1 à 3 boutons, **le principal en dernier** (à droite), seul principal de sa zone.

- `place` : `page` (défaut), **fixe au téléphone**, juste au-dessus de la barre d'onglets (`max-lg:fixed max-lg:inset-x-0 max-lg:bottom-[calc(var(--tab-bar-height)+1px+env(safe-area-inset-bottom))]`), au même endroit sur toutes les pages et pour toutes les cartes ; collée en bas dès 1024 px (`lg:sticky lg:bottom-0`). Sa racine porte `data-barre-pouce="page"` : sa présence pose `--barre-pouce-reserve` sous 1024 px, que lit le `padding-bottom` de `main`, et rien ne passe sous la barre. Pas de barre collée (`sticky`) au téléphone : elle ne descend jamais sous sa place dans le flux, et sur une carte courte elle remontait au milieu de l'écran. `place="feuille"` : collée au bas d'une `Sheet` (`sticky bottom-0 -mx-5`), elle suit le défilement de la feuille, avec la zone de sécurité en dessous.
- Rangée : `grid items-end gap-2 border-t border-line bg-surface px-5 py-2`, colonnes selon le nombre de boutons : 1 → `grid-cols-1` ; 2 → `grid-cols-[1fr_1.6fr]` ; 3 → `grid-cols-[1fr_1fr_1.3fr]`. `items-end` aligne les secondaires au bas du principal en Soleil.
- `barrePouceClass(rang)` : `principal` → `h-(--barre-pouce-principal-h)`, `secondaire` → `h-(--barre-pouce-h)` ; `w-full min-w-0`, `gap-1.5`, `max-lg:px-2`, `text-body`. L'appelant met le libellé dans un `<span className="truncate">` et, quand il peut être coupé, le libellé complet en `title` : un libellé long se coupe, jamais la rangée. Sous 400 px de large, les secondaires du Tri et de la fiche du lieu perdent leur icône (`max-[400px]:[&>svg]:hidden`).
- **Hauteurs au doigt** : 1 px de filet + 8 + 64 + 8 = **81 px** ; en Soleil, 1 + 8 + 88 + 8 = **105 px** (secondaires de 64 px). À la souris, des boutons de 48 px.
- `message` : **une ligne** au-dessus des boutons, collée à eux, en zone `aria-live="polite"` : le retour d'une action avec « Annuler » (« Écarté : trop loin. »), une aide (« Choisissez au moins une entreprise. ») ou une erreur. `BarrePouceMessage({ tone, action, children })` : `flex min-h-12 items-center gap-3 border-t border-line bg-surface-2 px-5 py-1.5 text-small`, texte en `line-clamp-1` (complet en `title`) ; `tone="info"` (défaut) en `text-fg-2`, `tone="erreur"` en `text-danger` avec le glyphe `barrage`. 49 px avec un bouton « Annuler » de 44 px (`-my-1` sur le bouton). Un message ne dépasse jamais une ligne.
- Le clavier de l'iPhone cache les barres fixées en bas : un écran où l'on écrit champ après champ met ses boutons dans le flux (« trou par trou », § 7).

### Bande, bandeDe — `bande.tsx`

```tsx
<li className="relative …"><Bande ton={bandeDe(echeance(row.window_end, today))} />…</li>   // ligne de Projets, lettre, Agenda
<Bande ton={tonBande(geste.tone)} />                                                       // ligne de « Ensuite » (src/today/rules.ts)
```

Bande au bord gauche d'une ligne de liste (`<span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 …">`) : **décorative, le mot dit le sens**. La ligne est `relative` et garde son retrait gauche (`px-5`). Composant sans état, serveur et client.

| `ton` | Rendu | Sens |
|---|---|---|
| `plein` | `w-[5px] bg-signal` | aujourd'hui, trous |
| `fin` | `w-[2px] bg-ink` | de 1 à 7 jours |
| `sorti` | `w-[5px] biffure` | sorti du dossier (écarté, fermé sans décision, fenêtre passée, document expiré) |
| `gagne` | `w-[5px] border-x-2 border-success` : un double trait vert, le milieu vide | passé : gagné, signé (jamais la forme du rouge plein, qu'un œil daltonien confond avec le vert) |
| `verifier` | `w-0 border-l-2 border-dashed border-accent` | à vérifier |
| `aucune` | rien (`null`) | |

- `bandeDe(echeance)` : `jour` → `plein`, `semaine` → `fin`, `passe` → `sorti`, `loin` et `aucune` → `aucune`.
- Dans une liste arrondie, la première et la dernière ligne gardent l'arrondi par l'`overflow-hidden` du panneau, pas par la bande ; leurs liens pleine largeur portent `focus-visible:outline-offset-[-2px]` (sinon l'anneau de focus est rogné).
- Emplois : lignes de Projets (au téléphone, à la place de la `Cote`), lignes d'un visa du registre (`sorti` pour « Lot d'un autre métier », aucune pour un report), lettres d'À valider, « Ensuite » de l'accueil, lignes d'échéance de l'Agenda, lignes sans prix de l'éditeur de devis et du tableau d'estimation de la fiche du lieu (`verifier`).

### Avancement — `avancement.tsx` (serveur) ; `avancementDe` (`src/offers/avancement.ts`, pur)

```tsx
<Avancement {...avancementDe(row.outcome, row.kind)} />   // Suivi : 5 cases pour un envoi, 3 pour un devis sur plans
```

Où en est une affaire : `cases` cases de `w-6 rounded-[2px]`, de 8 px de haut (`h-2`), espacées de 2 px, puis le libellé en `text-small text-fg-2`. `<div role="img" aria-label="Étape 4 sur 5 : devis envoyé">` ; une affaire perdue se lit « Affaire perdue », sans numéro d'étape (elle n'a franchi aucune case).

- `etat="en_cours"` : les cases franchies en `bg-ink` ; la suivante en `bg-surface ring-2 ring-inset ring-ink` (en cours : contour d'encre de 2 px), plus haute de 4 px (`-my-0.5 h-3` : en Soleil et au contraste accru, `line-strong` vaut l'encre et le contour seul ne la distinguerait plus ; la rangée garde sa hauteur) ; les autres en `bg-surface ring-1 ring-inset ring-line-strong`.
- `etat="signe"` : toutes les cases en `bg-success`, le libellé précédé d'une coche (`Check` 14 px, `text-success`).
- `etat="perdu"` : toutes les cases en `biffure`, aucune « en cours ».

| `outcome` | envoi : 5 cases (Envoyé, Réponse, Visite, Devis, Signé) | devis sur plans : 3 cases (Devis envoyé, Réponse, Signé) |
|---|---|---|
| nul, `en_attente` | 1, « Envoyé » | 1, « Devis envoyé » |
| `reponse` | 2, « Réponse reçue » | 2, « Réponse reçue » |
| `visite` | 3, « Visite » | 2, « Visite » |
| `devis` | 4, « Devis envoyé » | 1, « Devis envoyé » |
| `gagne` | 5, signé, « Gagné » | 3, signé, « Signé » |
| `perdu` | 5, perdu, « Perdu » | 3, perdu, « Perdu » |

Un devis sur plans n'a que 3 cases : 4 cases pleines sur 5 dès son envoi se liraient « presque signé ».

### Modules purs du temps, du sigle et des fiches

Sans `next/*` ni `react`, testés par `node:test` :

- **`echeance(date, today)`** (`src/lib/temps.ts`) : `aucune` (sans date), `passe` (avant aujourd'hui), `jour` (aujourd'hui), `semaine` (de 1 à 7 jours), `loin` (plus de 7 jours) ; un instant ISO est d'abord ramené au jour de Zurich (« 2026-11-02T22:30:00Z » est le 2 novembre, 23 h 30). **La seule échelle du temps** : `Deadline`, `bandeDe`, les tons de l'accueil et le bandeau de la carte du Tri la lisent.
- **`echeanceCourte(date, today, kind?)`** : le mot court de « Suivante » et des lignes de liasse : « aujourd'hui », « demain », « J-3 », « 12 nov. » ; passé : « close » pour une enquête, « passé » pour un appel d'offres (défaut).
- **`sigleDevis(letters, number)`** (`src/quotes/sigle.ts`) : « MS 2026-002 » (espace insécable), le devis désigné par le sigle de son entreprise. Là où le sigle est écrit, le sceau ne l'est pas à côté (« [FSP] FSP 2026-001 » répéterait l'entreprise). Suivi, palette ⌘K, accueil (`devisRef`), Agenda.
- **`avancementDe(outcome, kind)`** (`src/offers/avancement.ts`) : le tableau ci-dessus.
- **`manquesFiche(company)`** et **`manquesTexte(manques)`** (`src/companies/fiche.ts`) : les champs vides (espaces seuls compris) de la feuille des entreprises, dans cet ordre : `signataire`, `telephone`, `email`, `localite` ; « le signataire, le téléphone et l'e-mail ». **La seule règle des manques** : Tri, À valider, feuille des entreprises, accueil ; le nombre d'entreprises actives qui ont un manque est `companies_sheet_incomplete` de `day_counts`.
- **Liasses** (`src/triage/liasses.ts`) : `grouperLiasses`, `texteLiasse`, `ligneLiasses` (la ligne des liasses du Tri), `messageVisa`, `messageAnnulation`, `triageAViser` (le compteur du Tri), `dateRepli` et `nomPublie` (le nom publié de l'auteur seul, sans l'adresse ni le reste de l'avis neuchâtelois) ; pour le Tri filtré (v3.5), `sceauxLigne`, `avisEcarter`, `avisPlusTard`, `apresFenetre`, `phraseVisaPartage`, `pourEntreprises` et `ailleursChantiers` (§ 11) ; `decisionPastille(décision, today, motif)`, la pastille d'une décision, la même dans le registre et sur la fiche du lieu : « Gardé le 2 nov. », « Écarté : trop loin », « Plus tard : le 9 déc. », « Plus tard : au permis, au plus tard le 1er janv. » (report au permis avec sa date de repli), « Plus tard : au permis délivré » (sans date).
- **Trous** (`src/offers/holes.ts`) : `PLACEHOLDER_RE`, `CHAMPS_SORTANTS`, `remplirTrou`, `nomDuTrou`, `valeurDeFiche` ; **états d'une lettre** (`src/offers/readiness.ts`) : `etatLettre`, `lettreBlockers`, `trousLabel` (« 1 trou », « 8 trous »), `phraseFeuille` (« Vos réponses rempliront 11 trous dans 4 lettres. ») (§ 7).

## 6. Structure de l'application

### La coque et l'Affichage

- **La coque** (`shell/coque.tsx`, client) : `(app)/layout.tsx` enveloppe tout ce qu'il rend (lien d'évitement, `EntrepriseProvider`, `PaletteProvider` et leur contenu) dans `<Coque affichage={…} soleil={…}>`, qui rend `<div className="coque contents" data-theme={…} data-soleil={…}>` : `data-theme` vaut `appareil`, `clair` ou `sombre`, `data-soleil` est présent quand Soleil est allumé ; `contents` ne crée aucune boîte (mise en page inchangée au pixel près). Les blocs de thème de `globals.css` lisent ces attributs (§ 1). `useAffichage()` rend le réglage affiché, ses deux gestes (`choisir`, `basculerSoleil`), `enCours` et `erreur` ; les gestes sont **optimistes** (`useOptimistic`) : le fond change dans l'image qui suit l'appui, sans attendre le rendu du serveur (5 à 8 ms après l'appui, mesuré sur `/agenda`, page lente), et revient de lui-même à la valeur du serveur si l'action échoue. L'erreur (« Réglage inconnu. », ou « Réglage non enregistré. Réessayez. » si l'action n'aboutit pas) s'affiche en `FormMessage` sous `AffichageChoix` ; une session expirée mène à la connexion (`router.refresh()` suit la redirection), sauf hors réseau. `SoleilButton`, `AffichageChoix` et la Carte le lisent.
- **Cookies de l'appareil** (Affichage et, depuis la v3.5, le choix de l'entreprise), jamais en base, jamais lus par les pages du client ni par l'alerte du matin ; ceux d'Affichage sont lus par `(app)/layout.tsx` (rendu et `generateViewport`), celui de l'entreprise par `src/companies/choix-serveur.ts` seulement :

| Cookie | Valeurs | Absent | Options |
|---|---|---|---|
| `yzox-affichage` | `clair`, `sombre` (« Comme l'appareil » efface le cookie) | « Comme l'appareil » | `path: "/"`, 400 jours, `sameSite: "lax"`, `httpOnly`, `secure` en production |
| `yzox-soleil` | `1` (éteindre efface le cookie) | éteint | idem |
| `yzox-entreprise` | l'identifiant (UUID, en minuscules) d'une entreprise **active** (« Toutes les entreprises » efface le cookie : aucune valeur « toutes » n'est écrite) | « Toutes les entreprises » | idem (`maxAge: 34_560_000`) |

  Un cookie inconnu ou abîmé vaut « Comme l'appareil », Soleil éteint (`lireAffichage`, `lireSoleil` de `shell/affichage.ts`). Les actions `choisirAffichage` et `choisirSoleil` (`shell/affichage-actions.ts`, `requireUser()` d'abord) posent ou effacent le cookie, puis appellent `refresh()` de `next/cache` ; une valeur inconnue rend « Réglage inconnu. ». Une session expirée renvoie à la connexion sans poser le cookie. Deux onglets ouverts : le second prend le réglage à son prochain rechargement.
- **Le choix de l'entreprise** (v3.5, « Je travaille pour ») : la même mécanique qu'Affichage, sur le cookie `yzox-entreprise`.
  - **Module pur** `src/companies/choix.ts` (sans `next/*` ni `react`, testé) : `COOKIE_ENTREPRISE` (le nom du cookie, écrit là et nulle part ailleurs), `LIEN_TOUTES` (`"toutes"`), `lireEntreprise` (valeur du cookie : l'identifiant d'une entreprise active, sinon null), `entrepriseDuLien` et `entrepriseAffichee` (le `?entreprise=` des listes, § 7, « Filtres »), `LISTES_A_LIEN` (`/projets`, `/carte`, `/suivi`), `adresseApresChoix` (l'adresse d'une liste après un choix), `CLE_ONGLETS`, `valeurOnglets` et `choixChangeAilleurs` (les autres onglets), `gesteTrouve` (les gestes de la palette), `filtrerEvenements` (les échéances de l'entreprise, § 7). L'« Ailleurs » des échéances se compte dans `src/agenda/ailleurs.ts` (module pur, testé) : `echeancesSemaine` pour « Cette semaine », `ailleursAgenda` pour l'Agenda, avec `autreMetier` de `src/agenda/lots.ts`. Une simple différence par `uid` entre « Toutes » et le filtre ne suffit pas : elle compterait un délai replié dans « Toutes » et ne verrait pas celui que l'entreprise garde replié.
  - **Module serveur** `src/companies/choix-serveur.ts`, **seul endroit qui lit le cookie** (garde-fou), chaque lecture en `cache` de React : `getEntreprisesActives()` (les entreprises actives par nom, avec leur sceau à lettres avec voisines et leurs codes CFC ; une lecture par requête), `getEntrepriseAppareil()` (l'identifiant brut du cookie, sans lecture de la base : il lance `day_counts` sans attendre les entreprises), `getChoix()` (l'entreprise active du cookie, sinon null : « Toutes les entreprises ») et `getCookiePerime()`. Une valeur qui n'est pas l'identifiant d'une entreprise active (abîmée, entreprise supprimée ou désactivée) vaut « Toutes les entreprises » ; `getChoix()` rend aussi null sous 2 entreprises actives (rien à choisir, aucun sélecteur pour en sortir). Lecture des entreprises en échec : toutes les entreprises, journalisé, jamais une page tombée ni un choix effacé.
  - **Action** `choisirEntreprise(id | null)` (`shell/entreprise-actions.ts`) : `requireUser()`, `UUID_RE`, puis l'entreprise lue par le client de la session (inconnue ou inactive : « Entreprise introuvable. », lecture en échec : « Choix non enregistré. Réessayez. », le cookie inchangé dans les deux cas) ; elle pose le cookie (options d'Affichage) ou l'efface (null), puis `refresh()` de `next/cache`. Jamais `revalidatePath` (rien n'a changé en base) ; elle ne lit jamais le cookie.
  - **Fournisseur** `EntrepriseProvider` (`shell/entreprise-choix.tsx`, client), rendu par la mise en page dans la `Coque`, autour de `PaletteProvider` ; `useEntreprise()` rend `entreprises`, `choix` (null : « Toutes les entreprises »), `choisir(id)`, `enCours` et `erreur`. Le geste est **optimiste** (`useOptimistic`, comme la coque) : le sceau et le choix coché changent dans l'image qui suit l'appui, et reviennent d'eux-mêmes si l'action échoue (« Choix non enregistré. Réessayez. » hors réseau, sans `router.refresh()` ; autre exception : le même message, puis `router.refresh()`, qui mène à la connexion si la session a expiré). Sur `/projets`, `/carte` et `/suivi` seulement, `choisir` retire `?entreprise=` de l'adresse (`router.replace`, sans défilement), et sur la Carte un changement de choix retire aussi `tous` (« possibles »), comme l'onglet « Toutes les entreprises » de v3.4 (`adresseApresChoix`) ; ailleurs l'adresse ne change jamais (`/entreprises/feuille?entreprise=…` est l'objet de la page : la feuille d'une entreprise et la saisie en cours restent). Un cookie périmé est effacé une fois, au montage, sans annonce : la page montre déjà toutes les entreprises.
  - **Le contenu pâlit** pendant le changement : le fournisseur rend `<div className="contents">` (aucune boîte) et y pose `data-entreprise-en-cours` pendant la transition ; `<main>` porte `transition-opacity in-data-[entreprise-en-cours]:opacity-60 motion-reduce:transition-none` : le contenu passe à 60 % jusqu'à l'arrivée de la page redessinée, rien n'est démonté. Puis une zone `aria-live="polite"` (`sr-only`) dit « Vous travaillez pour MS Charpente. » (« Vous travaillez pour toutes les entreprises. ») ; dans la feuille « Plus », modale, où cette zone est inerte, `EntrepriseChoixListe feuille` dit le même texte dans sa propre ligne `role="status"` (`sr-only`). **Focus** : le menu rend le focus à son bouton quand on active un élément, comme Échap ; le fournisseur retient l'élément qui avait le focus au geste et, s'il a disparu avec l'ancien choix (« × », rangée « Ailleurs », avis de lien, « Toutes les entreprises » d'un état vide) et que le focus est tombé sur `<body>`, le donne au `h1` de la page (`#contenu h1`, `tabIndex` −1 posé au besoin), sinon au bouton du choix de la barre du haut. `EntrepriseErreur`, premier enfant de `<main>` : `Notice tone="danger"` d'une ligne (« Choix non enregistré. Réessayez. », « Entreprise introuvable. »), effacée au choix suivant ; la feuille et le `select` gardent en plus leur `FormMessage`.
  - **Par appareil** : le téléphone et l'ordinateur du patron peuvent différer (« Sur cet appareil seulement »), rien n'est écrit par compte ni en base ; « Se déconnecter » ne l'efface pas (comme Affichage). Deux onglets : après un choix réussi, le fournisseur écrit `localStorage["yzox:entreprise"]` (`CLE_ONGLETS` : l'identifiant ou `"toutes"`, dans un `try`) ; les autres onglets écoutent l'événement `storage` et le retour au premier plan (`visibilitychange`) et, si la clé annonce un autre choix que le leur, appellent `router.refresh()` : la barre du haut, le sceau, les pastilles et la page suivent sans rechargement. Le cookie reste la seule source de vérité : une clé absente ou abîmée ne déclenche rien, et rien n'est écrit en base. « Mes brouillons » (l'attribution d'un brouillon à une personne) s'y combine : mes brouillons de cette entreprise.
- **Affichage** (`shell/affichage-choix.tsx`, sans prop) : titre de groupe « Affichage » (`h3`, qui nomme le groupe) ; un `radiogroup` de trois cartes radio de 44 px sur une rangée (`grid-cols-3`), « Comme l'appareil », « Clair », « Sombre » : de vrais boutons radio masqués, l'anneau de focus sur la carte, la carte cochée en sélection (`border-accent bg-accent-soft`), le coché bouge à l'appui ; « Comme l'appareil » passe sur deux lignes à 375 px. Puis la case « Soleil » de 44 px et son aide « Pour lire dehors : plus de contraste, des boutons plus grands. » au doigt, « Pour lire dehors : plus de contraste. » à la souris (`pointer-fine:hidden` sur la fin : à la souris, Soleil ne change pas les tailles). Pas de bouton « Enregistrer ». Il est dans la feuille « Plus », entre « Je travaille pour » et Paramètres, et dans **Paramètres**, en pleine largeur, juste après le panneau « Je travaille pour » (panneau « Affichage », avant « Récapitulatif du matin », description « Réglage de cet appareil : il ne change rien sur les autres téléphones et ordinateurs de l'équipe. » ; le titre de groupe y est masqué à l'œil, `[&_h3]:sr-only`, pour ne pas écrire deux fois « Affichage »).
- **Soleil** (`shell/soleil-button.tsx`, sans prop) : bouton rond `size-(--control-h)` de la barre du haut, icône `Sun` de 20 px, `aria-pressed`, `aria-label="Soleil"`, `title="Soleil : plus de contraste pour lire dehors"` ; éteint `text-fg-2 hover:bg-surface-2`, allumé `bg-ink text-on-ink` (un interrupteur allumé, pas un bouton principal : il ne compte pas dans « un seul principal par zone », § 9). Il force le tirage renforcé : fond blanc, filets et bords d'encre, descriptions plus foncées, champs bordés de 2 px, **à toutes les tailles** ; au doigt seulement, barre du pouce à 64 et 88 px et barre d'onglets à 64 px. Soleil l'emporte sur « Sombre » ; l'éteindre rend la nuit.
- **Contraste accru de l'appareil** (« Augmenter le contraste » sur iPhone, `prefers-contrast: more`) : les couleurs de Soleil quand le thème effectif est clair (« Clair », ou « Comme l'appareil » sur un appareil clair) ; jamais les tailles ; jamais sur « Sombre » ni sur un appareil sombre (la nuit choisie l'emporte, sans message). Il n'allume pas le bouton Soleil et ne le bloque pas.
- **Couleur de la barre d'état** (`themeColor`) : `generateViewport` de `(app)/layout.tsx` la rend selon le réglage (`themeColorDe`) : Soleil #FFFFFF ; « Clair » #FAFAFC ; « Sombre » #0E0F13 ; « Comme l'appareil » #FAFAFC ou #0E0F13 selon `prefers-color-scheme`. Le viewport n'est jamais envoyé en flux : pas d'éclair de la barre d'état, ni du fond au rechargement. La racine (`src/app/layout.tsx`) donne #FAFAFC et #0E0F13 et garde `viewportFit: "cover"` ; un seul `meta[name="viewport"]`. Le manifeste ne change pas.
- **Pages sans coque** (connexion, mot de passe, page introuvable, espace client) : elles suivent l'appareil, jamais le cookie. **Aucune variante `dark:`** dans `src/app/(app)` ni `src/components` (garde-fou) : le seul emploi restant est `src/app/carte-romande.tsx`, sur la page de connexion.

### Navigation

- **Ordinateur (≥ 1024 px)** : menu latéral de 248 px **sur le papier** (`shell/sidebar.tsx` : `bg-bg`, filet `border-line` à droite, pas de panneau blanc), groupes « Au quotidien », « Prospection », « Gestion », puis Paramètres et le menu du compte. L'élément actif est une feuille blanche à filet, avec un trait d'encre de 2 px à gauche (`border border-line bg-surface font-medium text-fg shadow-[inset_2px_0_0_var(--ink)]`, icône `text-fg`) : actif = encre, jamais le cadre fort d'un bouton secondaire (« Nouveau devis », juste au-dessus, a le bord `line-strong`). Les autres en `text-fg-2` (icône `text-muted`, bordure transparente : le texte ne bouge pas d'un pixel), survol `bg-surface/70` ; éléments de la hauteur des commandes (44 px au doigt). Barre du haut avec la recherche (⌘K / Ctrl K), qui a le bord d'un champ (`border-[length:var(--trait-champ)] border-line-strong`, survol `border-faint` : 1 px dans le tirage, 2 px d'encre en Soleil) et son raccourci dans une étiquette à filet `line` ; à droite (`ml-auto flex items-center gap-2`), le sélecteur d'entreprise, son « × » quand une entreprise est choisie, puis le bouton Soleil : `[Rechercher…] … [sélecteur][×][Soleil]`. Le champ (`w-full max-w-[460px]`) peut rétrécir : il garde au moins 300 px à 1024 px, « APS Concept Carrelage » choisi ; la barre garde ses 64 px (`h-16`). La barre latérale ne porte pas le choix : à 1280 × 800, sa `nav` (environ 586 px de contenu pour 616 de place) défilerait et couperait « Équipe ». Dans le menu du compte, « Se déconnecter » ne ferme que la session de cet appareil (`signOut({ scope: "local" })`) : le téléphone et les autres appareils du compte restent connectés.
- **Téléphone (< 1024 px)** : barre du haut (la marque, puis le bouton d'entreprise, carré, et Soleil, « Rechercher » et « Mon compte », ronds, tous de la hauteur des commandes, `size-(--control-h)` : 44 px au doigt ; `[marque] … [entreprise][Soleil][Rechercher][Compte]` ; à 375 px, il reste au moins 12 px entre la marque et le bouton d'entreprise, dans le tirage comme en Soleil, et la barre garde sa hauteur au pixel ; le lien de la marque « Yzox Command » prend `inline-flex min-h-11 items-center`, 44 px) et **barre d'onglets en bas** (`h-(--tab-bar-height)` : 56 px, 64 px en Soleil au doigt) : Accueil, Tri, À valider, Suivi, Plus. Onglet actif à l'encre (`text-fg`, icône comprise) avec un trait de 2 px au-dessus (`before:bg-ink`) ; les autres en `text-muted`. « Plus » ouvre la feuille « Menu » : en tête, « Nouveau devis » en bouton d'encre pleine largeur de 48 px (`NEW_QUOTE_ITEM`, `/devis/nouveau`, `FilePlus2` : au téléphone, l'accueil ne montre pas ce bouton) ; puis, sous les mêmes titres de groupe que la barre latérale, une **liste** de lignes de 48 px (icône `text-muted` ; ligne active `bg-surface-2 font-medium text-fg`), Projets en tête de « Prospection » ; **un groupe d'un seul élément n'a pas de titre** (« Au quotidien » ne contient plus qu'« Agenda » dans la feuille) ; puis « Je travaille pour » (`mt-4`), « Affichage », Paramètres et le compte. « Plus » est l'onglet courant (`aria-current`) des pages qu'il ouvre, `/devis/nouveau` compris. Le contenu a déjà une marge basse : rien ne passe sous la barre d'onglets. Les gestes d'une page au téléphone vont dans une `BarrePouce` (§ 5), fixe au-dessus de la barre d'onglets ; sa place est réservée par `main` (`pb-[calc(6rem+var(--barre-pouce-reserve)+env(safe-area-inset-bottom))]`).
- **« Je travaille pour »** (v3.5, `shell/entreprise-choix.tsx` ; tous rendent `null` sous 2 entreprises actives, sauf `LienToutes`). Textes : « Je travaille pour » (titre du choix), « Toutes les entreprises » (sans filtre), le nom complet dans les listes de choix (« MS Charpente et Couverture »), le nom court dans les phrases (« MS Charpente », `CompanyMark.short`).
  - **Bouton de la barre du haut, au téléphone** (`EntrepriseBouton`) : **carré** `size-(--control-h) rounded-control`, jamais rond (il est à côté de l'avatar rond du compte, et le sceau est toujours carré). Sans filtre, l'icône `ListFilter` de 20 px en `text-fg-2`, `hover:bg-surface-2` (`Building2` reste l'icône de la page « Entreprises ») ; avec une entreprise, son `Sceau` de 24 px sur `bg-surface-2` dans un cadre d'encre de 2 px (`shadow-[inset_0_0_0_2px_var(--ink)]`). Nom lu « Je travaille pour : MS Charpente et Couverture. Changer » (« … : toutes les entreprises. Changer »), `title` « Je travaille pour MS Charpente et Couverture », `aria-haspopup="dialog"`. Il ouvre la feuille.
  - **Feuille « Je travaille pour »** (`Sheet`) : un `radiogroup` nommé par le titre, 6 lignes de 56 px (vrais boutons radio masqués, l'anneau de focus sur la ligne, comme `AffichageChoix`) : « Toutes les entreprises » (`ListFilter` dans un carré de 28 px, sans sous-ligne), puis chaque entreprise active par nom (`Sceau` de 28 px, nom complet en 15 px `font-medium`, sous-ligne « CFC 214, 224 » ou « Aucun code CFC ») ; la ligne choisie en sélection (`border-accent bg-accent-soft`) avec une coche `Check`. Choisir ferme la feuille. Sous la liste, en `text-small text-muted` : « Sur cet appareil seulement. L'icône de l'application et l'alerte du matin comptent toujours toutes les entreprises. » ; une erreur en `FormMessage`.
  - **Sélecteur de la barre du haut, à l'ordinateur** (`EntrepriseSelecteur`) : bouton à `Menu` de la hauteur des commandes, au bord d'un bouton secondaire (`line-strong`), largeur au contenu (`max-w-[360px]`) : `[Sceau 20 ou ListFilter 16] [« Je travaille pour : » en text-muted, visible dès 1280 px, sr-only en dessous] [« Toutes les entreprises » ou le nom court, tronqué] [ChevronsUpDown 16 px text-faint]` ; avec une entreprise, le cadre d'encre de 2 px, et à droite un bouton carré `size-(--control-h)` sans bord (fantôme : `text-fg-2 hover:bg-surface-2`), icône `X`, nom lu et `title` « Revenir à toutes les entreprises » : **un clic** ramène à toutes. Le menu (`placement="bottom-end"`) : en-tête « Je travaille pour » (`header`), puis des `menuitemradio` (`aria-checked`) dans l'ordre de la feuille, de 36 px à la souris et de la hauteur des commandes au doigt (sceau de 20, nom complet ; le coché en `font-medium text-fg` avec une coche `Check` en `text-accent`).
  - **Seconds accès**, comme Affichage : `EntrepriseChoixListe` (titre de groupe `h3` « Je travaille pour », puis un `select` pleine largeur de 44 px, `selectClass` : « Toutes les entreprises », puis chaque entreprise active, au nom complet ; la même note dessous) dans la feuille « Plus », juste avant « Affichage » (au bas de l'écran à 390 × 844 : son titre à 696 px, « Affichage » dessous, en faisant défiler la feuille ; le bouton de la barre du haut est le premier accès), et le panneau « Je travaille pour » de Paramètres (§ 7) ; et la palette (ci-dessous).
  - **Revenir à toutes d'un appui** : « × » à l'ordinateur ; au téléphone, la rangée « Ailleurs » de l'accueil et le bouton « Toutes les entreprises » des états vides (`LienToutes`, variante ghost, petite : il ne compte jamais comme principal), sinon 2 appuis par le bouton et la feuille.
  - Clavier : la feuille et le menu s'ouvrent à Entrée et Espace ; dans la feuille, les flèches déplacent le focus sans choisir (sinon chaque flèche redessinerait la page), Espace, Entrée, le clic et l'appui choisissent et ferment ; dans le menu, les flèches, Début et Fin parcourent les éléments ; Échap ferme et rend le focus au bouton.
- **Pastilles du menu** (`CountBadge`, rouges à chiffre blanc) : `badge: "toTriage"` sur « Tri » : `triageAViser(counts).total` (`src/triage/liasses.ts`), les liasses à viser non vides plus les cartes qui restent du lot de 20 (« 22 décisions de tri » le 2 nov. : 2 liasses et 20 cartes ; libellé lu `badgeLabel` de `shell/nav.ts`, « décisions de tri », « 1 décision de tri » au singulier). Aucun autre calcul du compteur n'est permis (§ 7, « Mêmes nombres partout »). `badge: "toValidate"` sur « À valider » : « Lettres prêtes » + « Questions prêtes » + « Relances » de la page À valider (`drafts_letters_ready + drafts_questions_ready + followups_to_validate + contacts_ready_clean`). Les deux viennent de `getDayCounts()` (`src/today/request.ts`, fonction SQL `day_counts` : les 42 décomptes du jour en un aller-retour), lu par `src/app/(app)/layout.tsx` à chaque page (`counts`, passé à `Sidebar` et `TabBar`) et partagé avec la page qui le lit aussi (accueil, Tri : cache de React). En cas d'échec, l'erreur est journalisée et les pastilles tombent à zéro, sans bloquer la page. **Les pastilles suivent le choix de l'appareil** (v3.5) : `getDayCounts()` lit `day_counts(p_today, p_company)` pour l'entreprise choisie (l'identifiant brut du cookie, `getEntrepriseAppareil()`, sans attendre la lecture des entreprises) ; à côté du sceau, une pastille compte la page qu'elle ouvre (le 6 nov., avec MS : Tri 22, À valider 1 ; avec APS : 21 et 0). Un cookie périmé ne coûte aucun aller-retour : la réponse porte déjà `toutes`, lue à la place.
- **Icône de l'application** : le nombre de choses à faire du plan du jour **de toutes les entreprises**, quel que soit le choix de l'appareil (`counts.toutes?.gestures ?? counts.gestures`, § 7 ; le Tri n'y compte que pour une, la convention des pastilles d'icône) : l'alerte du matin, qui part pour l'équipe sans cookie, pose le même nombre (garde-fou), posé par `shell/app-badge.tsx` à chaque changement (`navigator.setAppBadge`, `clearAppBadge` à zéro, dans un `try` : rien ne casse sans lui, par exemple sur iPhone hors de l'application installée) et par l'alerte du matin. La notification porte la petite icône `/badge-72.png` (la cote des plans, en blanc sur fond transparent, `ImageResponse`). Toucher une alerte met au premier plan une fenêtre déjà ouverte de l'application et y ouvre la page (`public/sw.js` ; si la fenêtre n'est pas contrôlée par le service worker, `AppBadge` reçoit le message « naviguer » et change de page lui-même, pour une adresse de l'application seulement), sinon une nouvelle fenêtre.
- **Palette de commandes** (`shell/command-palette.tsx`) : avant toute saisie, « Actions » (`QUICK_ACTIONS` de `nav.ts`, dans l'ordre : « Trier les chantiers », « Nouveau devis », « Relire les brouillons », « Voir les relances », « Courrier à poster » vers `/tri/courrier`, icône `Mailbox`) puis « Aller à » (toutes les pages), sans rien de présélectionné ; les flèches choisissent. `aria-expanded` ne vaut vrai que si la liste propose quelque chose. En tapant (« Projet, commune, n° de dossier ou de devis ») : les pages filtrées, puis trois groupes cherchés en parallèle (`searchEverything`, `shell/search-actions.ts`) : « Communes » (« Lancy, GE : 36 chantiers, dont 27 pertinents », `MapPin`, vers `/projets?commune=Lancy&canton=GE&vue=tous` : avec le canton, deux communes du même nom, Cressier NE et Cressier FR, ne se mêlent pas et la liste compte ce que la ligne annonce ; fonction SQL `search_communes`, début d'un mot du nom, sans accents ni casse, graphie la plus fréquente, écrite sans son « (GE) » par `communePlace`), « Devis » quand le texte ressemble à un numéro (« MS 2026-002 » par `sigleDevis`, sans sceau à côté, suivi du titre, vers la fiche du devis ; « 2026-002 » comme « MS 2026-002 » le trouvent) et « Projets » (`project_overview` **sans** `p_registre` : la file du Tri n'est pas relue à chaque frappe ; mêmes résultats que `/projets?q=…&vue=tous`, résumé de l'IA compris ; titres par `displayHeading`, chaque projet sur deux lignes avec commune, date de publication, n° de dossier et type). « Voir tous les projets », sans résultat ou après 8 projets, ouvre `/projets?q=…&vue=tous`. `usePalette().openPalette()` l'ouvre depuis un composant client. **La recherche reste globale** (v3.5, `searchEverything` inchangé) ; avec une entreprise choisie, ses liens vers Projets portent `entreprise=toutes` (`/projets?q=…&vue=tous&entreprise=toutes`, `/projets?commune=…&canton=…&vue=tous&entreprise=toutes`), pour que la liste montre ce que la ligne a compté (« 36 chantiers, dont 27 pertinents »). Le choix s'y fait aussi, **seulement avec une saisie** qui le trouve par le début d'un mot de son libellé (qui porte le nom de l'entreprise), par les lettres entières du sceau, ou par « je travaille pour entreprise choisir filtrer » (`ENTREPRISE_KEYWORDS` de `nav.ts`), jamais par le milieu d'un mot (`gesteTrouve`) : **en dernier**, après les résultats, dans un groupe « Je travaille pour », et **jamais présélectionné** (Entrée sur « charpente » ouvre le premier résultat, comme en v3.4 ; seules les flèches ou la souris choisissent un geste) : « Travailler pour MS Charpente et Couverture » (une par entreprise active, sauf celle choisie) et « Travailler pour toutes les entreprises » (avec une entreprise choisie seulement), icône `ListFilter` ; ce sont des `button role="option"`, pas des liens : le clic et Entrée appellent `choisir` puis ferment la palette.
- Les pages du menu sont définies une seule fois dans `shell/nav.ts` (menu, onglets `TAB_HREFS`, feuille « Plus », palette). Ajouter une page = l'ajouter là ; une page qui quitte les onglets passe d'elle-même dans « Plus ».
- **Retour au toucher** : un lien du menu (barre latérale, onglets) montre tout de suite qu'il a été pris, pendant que la page se prépare. `shell/link-pending.tsx` lit `useLinkStatus()` : l'icône passe à 60 % d'opacité (`PendingIcon`) et un **trait de cote** de 1 px `bg-fg-2` paraît (`PendingBar`, placé en absolu dans le lien : en bas de l'élément de la barre latérale, en haut de l'onglet, là où viendra le trait d'encre), sur lequel glisse un **point d'encre** de 6 px cerclé de `surface` (`bg-ink ring-1 ring-surface`, `animate-point-cote`, seulement pendant l'attente) : un chargement n'est pas une alerte, il ne prend pas le rouge. Contraste ≥ 3:1 contre le fond de la barre dans tous les modes. Les deux sont toujours rendus, seule leur opacité change : rien ne bouge autour. Avec la réduction des animations, le point reste au milieu du trait.
- **Retour vers l'origine** (`src/lib/origins.ts`, table `ORIGINS`) : une page ouverte depuis une autre porte `?depuis=tri|accueil|carte|projets|a-valider|suivi|agenda|statistiques|architecte:<uuid>`. Son lien de retour porte le nom de la page d'origine (« Tri », « Accueil », « Carte », « Projets », « À valider », « Suivi », « Agenda », « Statistiques », « Architecte » : un seul modèle de libellé, jamais « Retour au tri »). `architecte:<uuid>` ramène à la fiche de l'architecte quittée (`/architectes/<uuid>` ; sans identifiant valable, `/architectes`). `withOrigin(href, origin, id?)` ajoute ou remplace `depuis` dans la requête, avant le `#`. La coque allume l'onglet ou l'élément d'origine (`useOriginHref` rend `ORIGINS[origin].href`, l'adresse du menu : `architecte` allume « Architectes » ; `isLit` de `shell/sidebar.tsx`), **sans** `aria-current` (la page n'est pas le Tri) mais avec « (page d'origine) » pour les lecteurs d'écran ; `aria-current="page"` reste à l'onglet de la page affichée. Depuis Projets, `&liste=` garde la requête de la liste (vue, filtres, recherche, `n`, état du registre `etat`, et `entreprise` quand l'adresse en porte une, UUID ou `toutes`), que le retour restitue avec les seules clés connues (`projectLinkFromList`, `originHref`, `cleanListQuery`) : sans `entreprise` dans la liste d'origine, le retour suit le choix de l'appareil du moment. Pas d'origine `entreprises` : la fiche d'un devis ouverte depuis la liste des devis d'une entreprise revient à « Devis sur plans ». `shell/nav.ts` ne porte pas l'origine.
- **Titres d'onglet** : `(app)/layout.tsx` pose le modèle « %s — Yzox » (défaut « Yzox ») et chaque page fixe le sien (« Tri des chantiers — Yzox », « Devis n° 2026-002, MS Charpente — Yzox », « Transformation d'une villa, Crissier — Yzox »). L'accueil (« Accueil — Yzox ») et les pages hors du groupe `(app)` (« Connexion — Yzox », « Mot de passe — Yzox », « Invitation — Yzox ») l'écrivent en entier (`title.absolute`) ; l'espace client et l'aperçu ne changent pas (§ 12). Next n'applique pas le titre d'un `not-found.tsx` imbriqué : chaque page `[id]` renvoie `{ title: "Page introuvable" }` dans son `generateMetadata` quand l'objet manque, et lit l'objet une fois pour le titre et la page (`cache` de React).
- **Squelettes** (`loading.tsx`) : affichés dès le toucher, ils reprennent la forme de la page en blocs **statiques** `bg-surface-2 rounded-row` (une carte : `rounded-panel`), sans pulsation : `(app)/loading.tsx` (ligne de titre, carte de 220 px, 4 lignes ; pour toutes les pages sans squelette propre), `tri/` (§ 11), `a-valider/`, `suivi/` (le titre, le cartouche, puis une liste groupée : un titre, deux lignes, un titre, une ligne ; une rangée de cases `h-2 w-[148px]` sous chaque ligne ; plus de rangée d'onglets d'entreprise depuis la v3.5, et la ligne « Comment ça marche » et les hauteurs des cases à leur place : le premier groupe est au même pixel, à 2 px près, dans le squelette et dans la page, à 390 et à 1280 px ; au téléphone, un mois avec un gain, ou une case « Sans prochaine action » sur deux lignes à 375 px, le fait encore arriver 20 à 27 px plus bas) et `gagne/[kind]/[id]/` (le lien de retour à sa place : en tête au téléphone, au-dessus du titre à l'ordinateur ; puis l'image, le titre, le cartouche, le montant, le bouton : rien ne saute quand la page arrive). Sur ces quatre-là, le squelette sort et le contenu entre en fondu de 120 ms (`SqueletteSortie`, `Revele`, § 5 et § 8). `role="status"`, `aria-busy="true"`, `<span className="sr-only">Chargement…</span>`. Une page qui appelle `notFound()` après le début du flux répond alors 200 avec `noindex` (règle de Next).
- **Pages d'erreur**, en français : `EmptyState` dans une carte `rounded-panel border border-line bg-surface`, titre lu comme un `h1` (`<span role="heading" aria-level={1}>`).
  - Introuvable dans l'application (`(app)/not-found.tsx`, le menu reste) : `SearchX`, « Cette page n'existe pas », « Le lien est peut-être ancien, ou l'élément a été supprimé. », bouton principal « Revenir à l'accueil ». Même texte hors de l'application (`src/app/not-found.tsx`), dans une carte centrée de 400 px, sans menu ni marque : un client qui recopie mal son lien peut y arriver. Devis supprimé (`[quoteId]/not-found.tsx`, dans un `Panel`) : `FileX`, « Ce devis n'existe plus », « Il a peut-être été supprimé. », bouton principal « Voir les entreprises ».
  - Erreur (`(app)/error.tsx`, composant client, `{ error, retry }`) : `TriangleAlert`, « Cette page n'a pas pu s'afficher », « Vérifiez votre connexion, puis réessayez. », « Référence : {digest} » en `text-small text-muted` si le serveur en donne une, boutons « Réessayer » (principal, `retry()`) et « Revenir à l'accueil ».
- **Connexion** (`src/app/auth-card.tsx`, pour la connexion, l'invitation et le mot de passe) : dès 1024 px, deux colonnes ; à gauche, la carte nationale grise de la Suisse romande (`src/app/carte-romande.tsx` : 12 tuiles `ch.swisstopo.pixelkarte-grau` au zoom 9, en `object-cover`, sans voile ni texte posé dessus, inversée la nuit comme la Carte, pastille « © swisstopo », `aside` « Carte de la Suisse romande »), à droite la marque puis la carte du formulaire. Au téléphone, une bande d'encre de 160 px (`header`, `bg-bande-connexion` : #141638 dans tous les modes, plus la zone de sécurité) avec `Brand tone="on-ink"`, puis le formulaire ; aucune tuile n'y est chargée. h1 en `text-page-m`. Aucun nouveau logo : `BrandMark` reste l'image fournie par le patron. Ces pages suivent l'appareil (bloc 3 de `globals.css`).

### Carte, « le territoire » (`/carte`, une seule lecture `map_points`, points transmis en tuples)

- sous le zoom 10, une marque par canton (« VD 243 », « GE 405 » : projets pertinents publiés sur la période), haute de 28 px, angles de 8 px, même filet et même nombre que celle d'une commune, qui mène au zoom 10 ;
- aux zooms 10 et 11, une marque par commune qui a un chantier pertinent : ronde de 28 px, fond `surface`, filet d'encre de 1,5 px, nombre en `font-cote` 13 px ; triées par nombre puis dédoublonnées à chaque zoom (`spreadMarks` : une marque n'est posée que si aucune marque plus chargée n'est à moins de 33 px à l'écran, 32 px plus l'arrondi de Leaflet) ; elle mène au zoom 13 ;
- sur une marque, le **point d'encre** de 10 px cerclé de `surface` (`.map-mark-dot` : `background: var(--ink); box-shadow: 0 0 0 1px var(--surface)`) si un pertinent ferme d'ici 7 jours, le **fond rouge plein** (texte `on-signal`, `.map-mark--today`) seulement s'il ferme aujourd'hui ;
- **dès le zoom 12, les points** (canevas), selon `pointTone` (`src/map/territory.ts`) : un pertinent qui ferme d'ici 7 jours en point d'encre plus grand (rayon de 5 px, filet `surface` de 2 px : ni jaune ni rouge, le rouge est le jour), un autre pertinent en encre (rayon de 4 px, filet `surface`), un possible en gris (`faint`) ; opacité pleine ; anneau pour un appel d'offres, plein pour une enquête ; la bulle mène à `/projets/{id}?depuis=carte` ;
- chaque marque est focalisable (Entrée, Espace) et nommée (« Cugy, VD : 1 projet pertinent, qui ferme d'ici 7 jours » : `communePlace` de `src/map/territory.ts` retire le « (VD) » que la graphie publiée porte souvent, pour ne pas écrire le canton deux fois ; même règle dans la palette, la bulle d'un point et « Communes les plus actives ») ; activée au clavier, le focus va à la marque la plus proche, sinon à la carte ;
- fond gris de swisstopo estompé (55 % d'opacité) pour que les points d'encre s'en détachent ; la nuit (celle de l'appareil hors « Clair », ou la nuit choisie), le fond est inversé (`.leaflet-tile-pane` : `filter: invert(1) brightness(0.85) contrast(0.9)`), jamais en Soleil ; la carte relit ses couleurs (`getComputedStyle(document.documentElement)`) à chaque changement d'Affichage, de `prefers-color-scheme` et de `prefers-contrast`, sans rechargement et en gardant son cadrage ; légende sous la carte, « Projets publiés depuis 30 jours, avec position. », puis selon le zoom : avec les marques, « Canton ou commune : nombre de projets pertinents », « Point d'encre : ferme d'ici 7 jours » et « Fond rouge : ferme aujourd'hui » (pastille `.map-legende-jour` de `project-map.css`, fond `--signal` et filet d'encre : `project-map.tsx` n'écrit pas de rouge) ; avec les points, « Ferme d'ici 7 jours » (le point d'encre au filet `surface` de 2 px, bordé d'un trait `line-strong` pour que le filet blanc se voie sur le papier), « Pertinent », « Possible », « Appel d'offres » ; puis la base de l'entreprise montrée ; cercle de son rayon en tirets d'encre ; les liens de l'attribution de Leaflet (« Leaflet », « swisstopo ») sont des pièces : `accent`, soulignés (`project-map.css`) ;
- sur ordinateur, à droite (carte sur 8 colonnes sous 1280 px, 9 au-delà), « Communes les plus actives » : 8 lignes, nom et canton, nombre de pertinents et une barre hachurée (45°, `fg-2` à 35 %, `h-2`, en proportion du premier), chacune vers `/projets?commune=…&vue=pertinents` avec le canton et le type choisis ; l'entreprise n'y est pas écrite (le cookie la porte), sauf celle d'un lien `?entreprise=` (gardée) et `entreprise=toutes` autour d'un chantier ;
- `?autour={id}` (fiche du lieu, « Voir sur la carte ») : centrée sur ce projet, cercle de 1 km en filet d'encre, zoom 15, période de 30 jours ; sans position : « Ce projet n'a pas de position publiée. ». **Toujours toutes les entreprises**, quel que soit le choix (comme « Autour, ce mois-ci » de la fiche, `place_nearby`) : avec une entreprise choisie, la ligne « Autour de ce chantier : toutes les entreprises. » (`text-small text-muted`) sous l'en-tête, et les liens de « Communes les plus actives » et « Voir dans Projets » portent `entreprise=toutes`.
- **L'entreprise montrée** (v3.5, § 7, « Filtres ») : `map_points(…, p_company)`, le décompte des projets sans position, la base, le rayon et « Rayon de … km non appliqué » sont les siens ; « Afficher aussi les possibles » (`tous=1`) seulement avec une entreprise montrée, et un changement de choix retire `tous` de l'adresse (`adresseApresChoix`, § 6, comme l'onglet « Toutes les entreprises » de v3.4 : invisible en « Toutes », il s'appliquerait en silence à l'entreprise suivante) ; plus d'onglets d'entreprise, plus de champ « Entreprise » dans la feuille « Filtres » du téléphone ; la phrase des filtres nomme toujours l'entreprise montrée. État vide « Aucun projet situé pour ces filtres » : « Dans la liste de {X}. » et « Voir toutes les entreprises » (§ 7, « États vides »).
- Les avertissements de la page passent par `Notice tone="warning"` ou l'utilitaire `a-verifier` (§ 1).

## 7. Modèles de page

Chaque page renvoie `<div className="space-y-8 lg:space-y-10">` (ou `space-y-6` pour une page courte).

### En-tête : `PageCartouche` ou `PageHeader`

Deux en-têtes seulement :
- **`PageCartouche`** (§ 5), là où chaque case est un vrai filtre ou porte l'objet de la page : Projets, Suivi, À valider (cases-filtres) ; fiche du lieu et fiche entreprise (en-tête d'objet). La fiche du devis pose ses cases (`CartoucheCells`) sous son `PageHeader`. Un cartouche dont les cases ne filtrent rien et ne portent pas l'objet n'est qu'un décor : jamais sur Agenda, Architectes, Statistiques, Équipe, Paramètres, Carte.
- **`PageHeader`** (`src/app/(app)/page-header.tsx`) partout ailleurs :

```tsx
<PageHeader title="Statistiques" description="Ce qui est gagné cette année, puis le chemin de l'envoi à la signature." />
<PageHeader back={{ href: "/architectes", label: "Architectes" }} title={architect.name} description={…} actions={…} />
```

- `title` (h1 `font-display text-page-m lg:text-page`), `description?` (**une** phrase en `muted`, ou des éléments en ligne : `Meta`, `Tag`, `Deadline`), `actions?` (**sur une seule rangée**, à droite dès 1024 px, sous le titre quand il n'a plus 28rem à côté ; au téléphone, deux par rangée à parts égales, une action seule en pleine largeur, un libellé trop long sur sa propre rangée : `headerActionsClass`), `back?` (`{ href, label }`, lien de retour avec chevron au-dessus du titre, de la hauteur des commandes ; son libellé est le nom de la page d'origine, § 6).
- Il n'y a plus de surtitre (`eyebrow` a été retiré). `children` marche encore comme `actions`, mais passez à `actions`.
- Les longues explications quittent la description : une phrase dans l'en-tête, le reste dans un `Panel` repliable (`<details>`) ou l'état vide.

### Page liste (Projets, Architectes)

1. En-tête : `PageCartouche` quand les vues sont des filtres comptés (Projets), sinon `PageHeader` (titre, nombre de résultats en description, action principale).
2. Filtres : `FilterTabs` (et/ou champs `selectClass` + recherche `inputClass` dans une rangée `flex flex-wrap gap-3`). Une liste à plusieurs dimensions met au téléphone un bouton « Filtres » (avec le nombre de filtres actifs) qui ouvre une `Sheet`, et à côté une phrase de résumé.
3. `Panel flush` + `<ul className={listClass}>`. Chaque ligne : première rangée de statut (ScoreBadge, Tag, Badge), titre `font-medium text-fg line-clamp-2`, `Meta` dessous, à droite une `Deadline` ou des actions (`Button size="sm"`). Ligne cliquable = `rowClass` sur le lien ; si la ligne contient des boutons, le titre seul est le lien.
4. Une longue liste s'arrête à 30 lignes : « Afficher 30 de plus » (lien `?n=60#projet-31`, sans défilement brusque ; le focus va au titre de la première ligne nouvelle), 300 au plus (« Affinez la recherche pour voir les autres projets. »).
5. Vide : `EmptyState` dans le panneau.
6. Notes de source : `<footer className="space-y-1 text-small text-muted">`.

### Page détail (fiche du lieu, Architecte, Entreprise, devis)

Une fiche montre son objet : **jamais filtrée** par le choix de l'entreprise (fiche du lieu, fiche entreprise, devis, brouillon, « Chantier signé » ; v3.5). Architectes, Entreprises, Équipe et Paramètres ne le sont pas non plus.

1. `PageHeader` avec `back` (vers la liste, ou vers la page d'origine), `Meta` dans `description` si utile, actions à droite ; `PageCartouche` pour un objet qui a ses cases (fiche du lieu, fiche entreprise).
2. Grille `grid gap-6 lg:grid-cols-12 lg:gap-8` : contenu principal `lg:col-span-8`, colonne secondaire `lg:col-span-4` (analyse IA, contacts, pertinence) ; sur la fiche du lieu, deux colonnes dès 1280 px seulement (`xl:col-span-8`, `xl:col-span-4`).
3. Chaque bloc = `Panel` avec titre en casse de phrase. Ancres conservées (`id="dossier"`, `id="documents"`…) via la prop `id` de `Panel`.
4. Données clé/valeur : `<dl className="grid grid-cols-[minmax(0,10rem)_1fr] gap-x-4 gap-y-2 text-[15px]">` avec `dt` en `text-muted`, `dd` en `text-fg` (`tabular-nums` pour les numéros).

### Page formulaire (Nouvelle entreprise, Paramètres)

- `PageHeader` avec `back`. Un `Panel` par groupe de champs (« Coordonnées », « Métiers », « Zone d'intervention »), `Field` + `inputClass`, `space-y-5`.
- Bouton principal en bas du dernier panneau (ou barre d'actions `flex justify-end gap-2`), avec `loading`. Message de résultat : `FormMessage`.
- Erreurs : dire ce qui s'est passé et comment corriger (« L'adresse e-mail n'est pas valide. Vérifiez-la. »).

### États vides

Toujours `EmptyState` : icône parlante, titre court (« Aucun projet pour ces critères »), une phrase qui dit quoi faire (« Modifiez les filtres, ou lancez une collecte depuis les Paramètres. »), et le bouton correspondant si l'action existe.

**Un état vide filtré dit son entreprise** (v3.5) : un écran vide pour l'entreprise choisie peut ne pas l'être pour les autres.
- Projets, Carte, Suivi, avec une entreprise montrée : le texte se termine par « Dans la liste de {X}. » (avec élision, `ofName` : « Dans la liste d'Uniform. », de même pour « Recherche dans la liste d'… » et « Cette affaire est celle d'… ») et, après les actions existantes, `ButtonLink size="sm" variant="ghost"` « Voir toutes les entreprises », vers la même adresse avec `entreprise=toutes` (un coup d'œil ailleurs ne change pas le choix de l'appareil : la liste ouverte dit « Ce lien montre toutes les entreprises. … » et propose « Travailler pour toutes les entreprises »). Avec une recherche qui trouve des résultats, le pied de liste dit « Recherche dans la liste de {X}. » et le lien « Chercher dans toutes les entreprises ».
- Tri, À valider, Courrier : « Rien à trier pour {X} », « Rien à valider pour {X} », « Aucune lettre à poster pour {X} » ; au Tri et à À valider, `LienToutes` (« Toutes les entreprises », ghost) après les actions existantes, et la ligne « Ailleurs » s'il y a quelque chose ailleurs.
- On n'écrit jamais « rien ne vous attend » à propos d'ailleurs.

### Filtres

- Une dimension courte (≤ 6 valeurs) : `FilterTabs`.
- Une dimension longue (cantons, entreprises nombreuses) : `<select className={selectClass}>` dans un `<form method="get">` avec un bouton « Filtrer », ou `FilterTabs` qui défile.
- Option « afficher aussi… » : lien `text-small font-medium text-accent` sous les filtres, souligné comme tout lien de pièce.

**L'entreprise n'est plus un filtre de page** (v3.5) : elle se choisit une fois, dans la coque (« Je travaille pour », § 6), et toutes les pages filtrées la suivent. Les onglets « Filtrer par entreprise » de Projets, de la Carte et du Suivi et le champ « Entreprise » des feuilles « Filtres » du téléphone ont disparu (garde-fou) : deux sélecteurs sur un écran pourraient dire deux choses. Elle ne compte plus dans le nombre de filtres actifs du bouton « Filtres » ni dans le décompte des filtres d'un état vide.
- **`?entreprise=<uuid|toutes>`** n'est lu que par Projets, la Carte et le Suivi, pour les liens qui le portent déjà : le récapitulatif du matin (`/projets?entreprise=<id>`, figé avec les e-mails), les retours `liste=`, les marque-pages, la palette et « Voir toutes les entreprises » (`toutes`). Entreprise montrée : `entrepriseAffichee(entrepriseDuLien(param, actives), choix?.id ?? null)` ; un identifiant inconnu, abîmé ou d'une entreprise inactive n'est jamais montré (la liste suit alors l'appareil, sans avis).
- **Avis de lien** (`EntrepriseLien`) : quand le lien et l'appareil disent deux choses, sous l'en-tête, une `Notice` neutre d'une phrase, « Ce lien montre FS Chauffage. Vous travaillez pour MS Charpente. » (« … Vous travaillez pour toutes les entreprises. » ; « Ce lien montre toutes les entreprises. Vous travaillez pour MS Charpente. »), puis deux gestes sur une rangée (`flex flex-wrap gap-2`) : `Button size="sm"` « Travailler pour FS Chauffage » (« Travailler pour toutes les entreprises »), qui change le choix, et `ButtonLink size="sm" variant="ghost"` « Revenir à MS Charpente » (« Revenir à toutes les entreprises »), vers l'adresse sans `entreprise`. Rien quand les deux disent la même chose.
- **Aucune page n'ajoute `entreprise=<id>` à ses propres liens** (onglets, filtres, « Afficher 30 de plus », « Communes les plus actives », formulaire de recherche) : le cookie la porte, sinon un choix fait ensuite serait masqué par l'adresse (garde-fou). Une liste ouverte par un lien qui porte `entreprise=` le **garde** dans ses propres liens (on reste dans ce lien en changeant de vue, de type, de canton ou de page) jusqu'à « Revenir à … » ou à un nouveau choix (`choisir` retire alors le paramètre, sur ces trois listes seulement). Seuls ajouts permis, tous `entreprise=toutes` (`LIEN_TOUTES`) : la palette, la Carte autour d'un chantier et les liens « Voir toutes les entreprises » et « Chercher dans toutes les entreprises ».
- **`?entreprise=` de `/entreprises/feuille`** est l'objet de la page (la feuille d'une entreprise), pas un filtre : un nouveau choix ne le retire jamais.
- **Une adresse copiée ne porte pas l'entreprise** : chez la personne qui l'ouvre, la page suit **son** choix. `?depuis=` ne change pas ; `?autour=` montre toujours toutes les entreprises.
- **Un composant client qui garde dans un état local des données de la page a une clé qui contient le choix** (`choix?.id ?? "toutes"`) : `refresh()` ne démonte rien, sans cette clé l'ancien état resterait sous les nouveaux nombres. Seul le `Deck` du Tri est concerné (§ 11, garde-fou) ; la Carte se redessine déjà sur la signature de ses données.
- Lectures `.in()` : jamais plus de 100 identifiants par requête (une adresse de 220 identifiants reçoit « 414 URI too long ») ; au-delà, des paquets de 100 lancés ensemble (`Promise.all`). Aucune lecture en série de plus, sauf celle, écrite, du score au Tri filtré (§ 11).

### Mêmes nombres partout

Un nombre qui diffère d'un écran à l'autre fait douter de tous les autres. Chacun a une seule définition, en SQL ou dans une fonction pure, lue partout. Ceux qui s'affichent à plusieurs endroits :

| Nombre | Source | Où il s'affiche (tous égaux) |
|---|---|---|
| `toTriage` = `triageAViser(day_counts).total` | `day_counts`, `src/triage/liasses.ts` | pastille de l'onglet Tri, barre latérale (« 22 décisions de tri »), titre de la ligne Tri de l'accueil, libellé de l'alerte du matin (`planAlert`, qui compte toujours toutes les entreprises : égal en « Toutes » seulement), `data-total` de la ligne des liasses du Tri |
| `triage_due` = `triage_en_liasse` + pile du jour | `day_counts`, vue `triage_classee` | description de la feuille des liasses |
| taille de chaque liasse | `triage_liasse_autre_metier`, `triage_liasse_installateur`, `triage_liasse_sans_contact` | ligne et feuille des liasses |
| `toValidate` | `day_counts` | pastille « À valider » = « Lettres prêtes » + « Questions prêtes » + « Relances » du cartouche d'À valider |
| `drafts_holes + contacts_holes` | `day_counts`, `draft_readiness` | case « Trous à remplir » |
| `profile_holes`, `profile_holes_drafts` | `day_counts`, `draft_holes()` | bloc de la feuille d'À valider, page de la feuille, ligne de l'accueil (« Vos réponses rempliront 11 trous dans 4 lettres. ») |
| `counts_etat` | `project_overview` (`p_registre`) | pastilles d'état de Projets |
| `fermes_sans_decision` | `triage_missed(today - 7, today - 1)` | pastille « Fermés sans décision » |
| `triage_missed_yesterday` | `day_counts` | détail de la ligne Tri de l'accueil |
| `n` et `restants` d'un visa | `triage_visas`, `project_triage` | panneau du visa dans le registre |
| montant d'un devis signé | `accepted_net` | accueil, « Dernier chantier gagné », Suivi, « Chantier signé » (HT) |
| « À signer » | `day_stakes` (`isToSign` en est le miroir) | case de l'accueil et du Suivi (« Aucun devis signable en ligne », « 1 devis remis en main propre ») |
| gains du mois et de l'année | `day_stakes`, `won_wall` | « Gagné en novembre » de l'accueil et du Suivi, le mur de l'année, « Gagné en 2026 » de la fiche entreprise, la phrase du mois de « Chantier signé » |

Relecture du 3 nov. (base locale lue en `begin read only`, pages lues aussitôt après) : tout concorde. Le Tri vaut 22 partout (barre latérale « 22 décisions de tri », onglet, accueil « Tri : 22 décisions, dont 2 liasses », alerte rendue, `data-total`) ; 159 chantiers du jour = 78 en liasse + 81 dans la pile ; liasses de 75, 3 et 9 chantiers, comme `triage_classee` ; « Trous à remplir » 53 dans 9 lettres = somme de `draft_readiness` ; pastille « À valider » 4 = 0 lettre prête + 4 questions prêtes + 0 relance ; 11 trous de fiche dans 4 lettres sur l'accueil, À valider et la feuille ; « Dans la file » 864 et « Fermés sans décision » 122 = `counts_etat` ; MS 2026-002 à CHF 18'980.25 HT sur « Maintenant », « Dernier chantier gagné », le Suivi et « Chantier signé ». Les nombres bougent avec le jour ; les égalités, jamais.

**Pour une entreprise** (v3.5). Ces égalités tiennent pour la même portée, toutes les entreprises ou celle de l'appareil : `day_counts`, `day_gestures`, `day_stakes` et `triage_missed` prennent `p_company` (facultatif, en dernier ; sans lui, les réponses de la v3.4), `project_overview` et `map_points` l'avaient déjà. `day_counts(t, X)` rend les 42 clés de X et, dans le même passage, `toutes` : les 42 clés de toutes les entreprises (l'icône, « Ailleurs »). Aucun nombre ne se recalcule en TypeScript à partir d'une liste lue : il se lit dans la fonction qui le compte pour la portée.

**La règle « concerne »**, une seule, en SQL et en TypeScript :

| Objet | Il concerne l'entreprise X si… | Source |
|---|---|---|
| chantier (file du Tri, liasses, registre de Projets, Carte, délai d'offre et date clé de l'Agenda, décision du jour, fermé sans décision) | `project_matches` donne à X un **score ≥ 2** (le seuil de « Pertinents ») | vue `project_matches` ; dans la file, `company_ids` de `triage_candidates` et `triage_classee`, qui en est l'agrégat |
| brouillon ouvert, lettre, trous (À valider, feuille) | `offer_drafts.company_id = X` | `draft_readiness.company_id`, `draft_holes.company_id` |
| envoi (Suivi, choses à faire, gains) | `offer_drafts.company_id = X`, ou X dans `project_contacts.company_ids` du message commun qu'il porte | `coalesce(pc.company_ids, array[d.company_id])` |
| message commun (plateau, courrier, À valider) | X dans `project_contacts.company_ids` | colonne |
| devis sur plans | `quotes.company_id = X` | colonne |
| relance | celle de son devis, ou de son envoi (règle « envoi ») | `follow_ups.quote_id`, `follow_ups.draft_id` |
| document | `company_documents.company_id = X` | colonne |
| offre gardée (« Préparez l'offre ») | X dans `project_triage.company_ids`, ou X est l'entreprise de son brouillon commencé | colonnes |
| fin d'enquête de l'Agenda | X a un brouillon non écarté sur le chantier, ou X dans `company_ids` d'une décision « Garder » | `companyIds` de l'échéance |
| action, début des travaux, document de l'Agenda | règles « envoi », « devis », « document » | `companyIds` de l'échéance |
| fiche de l'entreprise (« Feuille ») | l'entreprise X elle-même | `companies.id` |

Trois conséquences, tenues partout :
1. **Une liste filtrée est une partie de la liste de toutes les entreprises** (mêmes exclusions, mêmes montants) : pour chaque clé de `day_counts`, la valeur de X est au plus celle de toutes, et chaque objet compté pour X l'est pour toutes. Seule exception, écrite : un envoi gagné ce mois sur le projet d'un devis gagné **d'une autre entreprise** compte dans « Gagné en … » de son entreprise, pas dans celui de toutes (la règle du Suivi filtré, qui calcule sur sa liste).
2. **Le seuil est celui de « Pertinents »** (score ≥ 2) : un chantier « possible » (score 1) pour X n'apparaît que là où il apparaissait déjà (vue « Tous » de Projets, « Afficher aussi les possibles » de la Carte), et n'y est **jamais « Dans la file »** de X.
3. **Les objets d'une seule entreprise s'additionnent** (brouillons, trous, trous de fiche, documents, devis, choses à faire d'un devis) : leur somme sur les 5 entreprises vaut celle de toutes. Les chantiers, les envois et les messages communs ne s'additionnent pas (267 des 585 chantiers du jour du 6 nov. concernaient plusieurs entreprises).

**« Ailleurs » se calcule clé par clé, jamais par différence de `gestureCount`** (garde-fou). `ailleursDe(toutes, X)` (`src/today/rules.ts`) prend `toutes[k] − X[k]` pour chaque clé (le nombre exact d'objets de sorte k où X n'a aucune part), puis leur applique les règles de `gestureCount` : une chose par devis ou envoi signalé, une par groupe non vide, le Tri seulement si la liste de toutes en a un geste. `gestureCount(toutes) − gestureCount(X)` est faux : avec MS le 6 nov., il valait 1 et cachait 3 questions prêtes de FS Chauffage et d'Uniform, 4 feuilles d'entreprise incomplètes et 401 chantiers du jour ; `ailleursDe` en dit 4. Il pouvait même devenir négatif (`triageAViser` n'est pas croissant). De même, les échéances d'ailleurs se comparent par `uid`, avec **une seule règle** (`src/agenda/ailleurs.ts`) : « Ailleurs » compte ce que « Toutes » montre en ligne et que l'écran filtré ne montre pas ; un délai d'offre replié en « autre métier » dans « Toutes » n'est jamais compté. Dans « Cette semaine » (`echeancesSemaine`), un délai gardé pour X mais d'un autre métier pour X, alors qu'il est une ligne dans « Toutes » (le lot d'une autre entreprise concernée), n'est pas une ligne : il est compté « Ailleurs », « aujourd'hui » compris, et retiré de « Et n délais d'offre d'un autre métier » ; dans l'Agenda (`ailleursAgenda`), il reste visible, replié à son jour, et n'est pas compté.

Égalités ajoutées par la v3.5, pour chaque entreprise X :

| Nombre | Source | Où il s'affiche (tous égaux) |
|---|---|---|
| pastille Tri de X | `triageAViser(day_counts(t, X)).total` | onglet, barre latérale, ligne Tri de l'accueil, `data-total` de la ligne des liasses |
| pastille À valider de X | `drafts_letters_ready + drafts_questions_ready + followups_to_validate + contacts_ready_clean` de X | onglet, barre latérale, « Lettres prêtes » + « Questions prêtes » + « Relances » d'À valider |
| choses à faire de X | `gestureCount(day_counts(t, X))` | titre de l'accueil (téléphone), phrase de la date (ordinateur) |
| file de X | `triage_due + triage_reserve` de X | « Dans la file » de Projets en vues « Pertinents » et « Tous » (sans autre filtre ; au plus ce nombre dans « Ferment d'ici 7 jours » et « Collectés aujourd'hui »), chantiers du Tri (jour et réserve) |
| fermés sans décision | `triage_missed(t − 7, t − 1, X)` | pastille de Projets |
| visa du jour | `concernes` de `project_overview(…, X, p_registre => true)` | phrase du panneau du visa, dans le registre |
| en jeu | `day_stakes(t, X)` | « En jeu » de l'accueil, cartouche du Suivi (dans la limite de sa liste) |
| échéances de X | échéances de toutes dont `pourEntreprises ?? companyIds` contient X | page Agenda, « Cette semaine » (ses 7 premiers jours, sans les lots d'un autre métier), flux `.ics` de X |
| Carte | `map_points(t − 30, X, 2)` | description de la Carte |
| « Ailleurs » | `ailleursDe(toutes, X).choses` ; pastille À valider de toutes − celle de X ; `triage_due` de toutes − celui de X ; échéances : lignes de toutes qui ne sont pas des lignes de X (`echeancesSemaine`), échéances de toutes absentes de X sans les repliées de toutes (`ailleursAgenda`) | rangée de l'accueil ; ligne d'À valider ; états vides et fin de lot du Tri ; « Cette semaine » et Agenda |
| icône de l'application | `gestureCount(day_counts(t))`, **toutes**, quel que soit le choix | badge (`AppBadge`), alerte du matin (`planAlert`) |
| feuille des entreprises | `profile_holes`, `profile_holes_drafts` de **toutes** | en-tête de `/entreprises/feuille`, quel que soit le choix |
| trous de fiche de X | `profile_holes`, `profile_holes_drafts` de `day_counts(t, X)` ; `trousDeFiche` sur la feuille d'une seule entreprise | bloc « Feuille de {X} » et ligne « Remplir la feuille de {X} » du Feu vert d'À valider, « Remplissez la fiche de … » de l'accueil, en-tête de `/entreprises/feuille?entreprise=X` (où mènent ces trois liens) |

**Trois états honnêtes d'une lettre**, calculés par `draft_readiness(p_today, p_draft)` et nulle part ailleurs (`src/offers/readiness.ts` ne recalcule rien, il écrit les phrases) :
- **lettre prête** (`letter_ready`) : 0 trou dans ce qui sort de l'entreprise (`content_texts` : pour une offre, la lettre, l'organisation, les références, les pièces à joindre et les questions, tout ce qu'écrit le Word ; pour une prise de contact, l'objet, l'e-mail et la lettre), lettre non vide, fenêtre ouverte, aucun message commun qui couvre déjà l'entreprise ; une prise de contact exige un destinataire ; une offre exige une **fiche complète** (`fiche_manques` à 0 : le Word écrit « [à compléter] » pour chaque renseignement vide du soumissionnaire) ;
- **questions prêtes** (`questions_ready`) : une offre dont les questions à l'adjudicateur peuvent partir (destinataire, questions sans « [à compléter] », fenêtre ouverte, aucun message commun) ;
- **ce qui peut partir maintenant** (`sendable`) : les questions d'une offre (`questions_ready`) ; une prise de contact seulement si elle est une lettre prête, e-mail **et** lettre courrier sans trou (une prise de contact à l'e-mail complet dont la lettre garde un « [à compléter] » ne part pas). L'envoi (`sendSavedDraft`) et « Oui, il est parti » (`markDraftSent`) relisent la fonction pour ce seul brouillon (`draftSendBlocker`) : une action rejouée ou un ancien onglet ne fait jamais partir un brouillon bloqué.

Un **trou** est un jeton « [à compléter] » ou « [à compléter : effectif engagé] », écrit en toutes lettres, capitales accentuées comprises (`PLACEHOLDER_RE` de `src/offers/holes.ts`, le même motif que la fonction SQL `content_holes`). Les trous d'une lettre qui ne peut plus partir (fenêtre fermée, message commun) ne comptent nulle part : les remplir ne la ferait pas partir. Un **trou de fiche** est un trou que la feuille des entreprises remplira (signataire, téléphone, e-mail, localité, signature), compté seulement si le champ est encore vide sur la fiche. Les 25 clés de la v3.3 de `day_counts` gardent leur définition, sauf une conséquence voulue : `drafts_sendable` et `drafts_blocked` lisent `sendable`, désormais strict pour une prise de contact (ci-dessus) ; `companies_incomplete` et `ready_contacts` gardent leur sens de la v3.3. L'application lit les clés de la v3.4 (`docs/deploiement.md` dit l'ordre de mise en ligne).

### Le lexique du temps et des décisions

Le même partout (testé par `temps.test.ts` et `liasses.test.ts`) :

| Fait | Avant la date | Le jour | Après la date |
|---|---|---|---|
| fin d'enquête | « Fin d'enquête le 26 nov. », « Fin d'enquête dans 3 jours », « Fin d'enquête demain » | « Fin d'enquête aujourd'hui » | « Enquête close le 30 oct. » |
| délai d'offre | « Délai d'offre le 12 nov. », « Délai d'offre dans 3 jours », « Délai d'offre demain, 12 h » | « Délai d'offre aujourd'hui, 11 h 30 » | « Délai d'offre passé le 30 oct. » |
| mot court (`echeanceCourte`) | « 12 nov. », « J-3 », « demain » | « aujourd'hui » | « close » (enquête), « passé » (offre) |
| prochaine action | « Prochaine action J-3 », « … demain » | « Prochaine action aujourd'hui » | « En retard » |

| Décision | Bouton | Filtre du registre | Pastille d'une ligne | Liasse |
|---|---|---|---|---|
| garder | « Garder » | « Gardés » | « Gardé le 2 nov. » | jamais |
| écarter | « Écarter » | « Écartés » | « Écarté : pas notre métier » | « Écarter les 2 », « 2 chantiers écartés. » |
| plus tard | « Plus tard » | « Plus tard » | « Plus tard : le 9 déc. », « Plus tard : au permis, au plus tard le 1er janv. » | « Plus tard pour les 76 », « 76 chantiers mis à plus tard. » |

- La fin d'enquête est le délai des oppositions, pas celui de l'occasion de travail : on écrit « Fin d'enquête aujourd'hui », jamais un « Ferme aujourd'hui » seul.
- « J-3 » (compact : listes, lignes) et « dans 3 jours » (bandeau, mot complet) sont deux longueurs du même lexique.
- Le report d'une liasse « sans personne à joindre » s'écrit « au plus tard 60 jours après la fin d'enquête ».

**Lexique du choix de l'entreprise** (v3.5), le même partout :

| Chose | Texte exact |
|---|---|
| titre du choix (feuille, menu, étiquette du sélecteur, `select`, panneau de Paramètres) | « Je travaille pour » |
| choix sans filtre | « Toutes les entreprises » |
| une entreprise dans une phrase | son nom court (« MS Charpente », « FS Chauffage », « FS Plâtrerie », « Uniform », « APS Concept Carrelage ») |
| une entreprise dans une liste de choix | son nom complet (« MS Charpente et Couverture ») |
| gestes de la palette (nom complet) | « Travailler pour MS Charpente et Couverture », « Travailler pour toutes les entreprises » |
| gestes de l'avis de lien (nom court) | « Travailler pour FS Chauffage », « Revenir à MS Charpente », « Revenir à toutes les entreprises » |
| retour sans filtre d'un appui | « Toutes les entreprises » (bouton), « Revenir à toutes les entreprises » (nom lu du « × ») |
| ce qui n'est pas pour l'entreprise | « Ailleurs » |
| décision qui touche les autres | « la décision vaut pour toutes » |
| geste du Tri qui n'écrit rien | « Le laisser aux autres entreprises » |
| liste ouverte par un lien d'une autre portée | « Ce lien montre {X du lien}. » / « Ce lien montre toutes les entreprises. » |
| lien d'une liste vers toutes les entreprises | « Voir toutes les entreprises » / « Chercher dans toutes les entreprises » |
| note sous le choix | « Sur cet appareil seulement. L'icône de l'application et l'alerte du matin comptent toujours toutes les entreprises. » |
| annonce après un choix | « Vous travaillez pour {X}. » / « Vous travaillez pour toutes les entreprises. » |
| erreurs | « Entreprise introuvable. », « Choix non enregistré. Réessayez. » |

À l'écran, l'espace avant « : » de ces textes est insécable (U+00A0), comme dans les pastilles et les sous-lignes.

### Projets (`/projets`) : la liste et le registre

- **Données** : `project_overview(today, vue, entreprise, canton, type, commune, q, n, etat, registre)` (décomptes des quatre vues, décomptes d'état et visas du jour pour le registre, et la page de la liste en un aller-retour), puis les projets et leurs correspondances par identifiants. Paramètres contrôlés avant l'appel : une `vue` inconnue vaut « Pertinents » ; `entreprise` : l'entreprise montrée (`entrepriseAffichee`, le lien sinon le choix de l'appareil, § 7, « Filtres »). Pour ne pas ajouter de lecture en série, l'appel part sur l'entreprise devinée (le lien brut, sinon `getEntrepriseAppareil()`) en même temps que la lecture des entreprises, et se refait avec l'entreprise validée si elles diffèrent (lien ou cookie d'une entreprise inconnue ou inactive : rare) : l'écran ne montre jamais que l'entreprise validée ; `canton` et `type` seulement s'ils sont connus ; `q` coupé à 80 caractères (« % » et « _ » pris au pied de la lettre) ; `n` de 30 à 300 ; `etat` seulement parmi ses 5 valeurs (sinon ignoré), passé avec `p_registre: true`.
- **En-tête** : `PageCartouche` « Projets » (« Projets en chiffres ») : « Pertinents » (1'061, la vue par défaut), « Ferment d'ici 7 jours » (176), « Collectés aujourd'hui » (0 : pas un lien, ni sous-ligne), « Tous » (1'525) ; chaque case garde les autres filtres. Avec une entreprise qui a des communes prioritaires, ses projets passent d'abord et une ligne le dit sous les cases (« Communes prioritaires de FS Chauffage d'abord. »).
- **Registre** : sous le cartouche, au-dessus de la recherche, la navigation « Filtrer par état » (`nav aria-label`) : des pastilles-liens à la ligne (`flex flex-wrap gap-1.5`, `min-h-11 rounded-full px-2.5 text-small font-medium`, largeur 88 %), à toutes les tailles et dans cet ordre fixe : « Tous » (sans nombre : aucun filtre), « Dans la file {a} », « Fermés sans décision {f} », « Écartés {e} », « Plus tard {p} », « Gardés {g} » (le nombre après une espace insécable, par `formatCount`). La pastille active porte `aria-current="page"`, un contour d'encre au trait des champs et le lavis de sélection (`border-ink bg-accent-soft text-fg`) ; les autres un filet `line-strong` sur `surface`, en `text-fg-2`, et en `text-muted` à 0 (toujours visibles). À 390 px, les six tiennent sur deux lignes : « Fermés sans décision », la raison d'être du registre, se voit sans défiler. `?etat=a_trier|gardes|plus_tard|ecartes|fermes_sans_decision` se combine avec `vue` et les autres filtres.
  - « Dans la file » compte la file entière (885 le 2 nov.), qui n'est pas ce que compte le Tri (22 décisions) : un même mot ne porte jamais deux nombres. Avec une entreprise montrée, il ne compte que ses chantiers pertinents : la file de son Tri (jour et réserve) dans les vues « Pertinents » et « Tous » (`project_overview` redéfinie en v3.5 ; avant, la vue « Tous » d'APS en comptait 678 pour 123 dans son Tri) ; un chantier « possible » pour elle passe aux états suivants.
  - « Fermés sans décision », pastille active : « Chantiers pertinents dont la fenêtre a fermé ces 7 derniers jours sans aucune décision. » (même définition que `triage_missed`).
  - Une combinaison vide (« Ferment d'ici 7 jours » et « Fermés sans décision », par exemple) : le texte vide de l'état, puis « Aucun chantier pour ces deux filtres. » et le lien « Voir tous les états ».
  - Vides : « Aucun chantier dans la file. », « Aucun chantier gardé. », « Aucun chantier pour plus tard. », « Aucun chantier écarté. », « Aucun chantier fermé sans décision ces 7 derniers jours. ».
- **Visas du jour** (`projets/registre.tsx`) : dans « Écartés » et « Plus tard », un panneau par visa du jour de la même règle, en tête de liste (`rounded-panel border border-line-strong` : il porte une décision). En-tête « 2 chantiers, lot d'un autre métier » (avec le `n` du visa), puis « dont {k} encore sous ce visa » (« dont aucun … ») quand des chantiers en sont sortis ; dessous, « Visé par {Prénom Nom} à 7 h 42 » (« par un membre de l'équipe » sans nom) ; à droite, « Annuler la liasse » (secondaire, pleine largeur au téléphone). Puis ses lignes de la liste courante, compactes (lien sur toute la ligne, la commune et l'échéance en texte discret, la bande `sorti` pour « Lot d'un autre métier »), avec « Annuler pour ce chantier » (fantôme), et « Les autres chantiers de ce visa sont plus bas dans la liste. » au besoin. Après une annulation, le message en `Notice` neutre en tête de liste (`danger` pour une erreur) (« Liasse annulée : 2 chantiers reviennent au Tri. ») ; un chantier retrié entre-temps n'est pas touché (« 1 déjà retrié ou annulé, inchangé. »). Réponse perdue (réseau coupé pendant l'annulation, qui est atomique et a pu être écrite) : rien n'est affirmé, « Réseau coupé : l'annulation est peut-être enregistrée. La liste se recharge. » en `danger`, puis la liste est relue (`router.refresh()`, le seul de ces écrans : le `revalidatePath` de l'action n'est pas arrivé).
  - **Un visa vaut pour toutes les entreprises** (v3.5). Avec une entreprise montrée, le panneau ne liste que ses lignes à score ≥ 2 (`best_score` de l'élément, la règle de `concernes`) ; ses « possibles » d'un visa (vue « Tous ») restent dans la liste ordinaire, sous leur pastille de décision, et la ligne « plus bas » compare `concernes` aux lignes du panneau. Le panneau dit sous son titre, en `text-small text-fg-2` : « Visa pour toutes les entreprises : {concernes} de ses {restants} chantiers concernent {X}. « Annuler la liasse » les rend tous au Tri. » (`concernes` = 1 : « 1 de ses {restants} chantiers concerne {X}. » ; un seul chantier encore sous le visa : « Visa pour toutes les entreprises : son seul chantier concerne {X}. « Annuler la liasse » le rend au Tri. »). Le nombre est `concernes`, lu tel quel dans `visas_du_jour[]` de `project_overview` (les chantiers encore sous ce visa à score ≥ 2 pour elle) : aucune lecture de plus, aucun identifiant dans l'adresse (un visa porte jusqu'à 300 chantiers). **Un visa à `concernes` = 0 n'a pas de panneau** : un bouton qui annulerait tout sous « 0 de ses N chantiers » tromperait. « Annuler la liasse » annule tout le visa, comme en v3.4.
- **Recherche** `?q=` (formulaire `next/form` qui garde les filtres, « Rechercher un projet, une commune, un n° de dossier », résumé de l'IA compris) ; `?commune=` pose la pastille « Commune : Lancy » avec « Retirer ». **Filtres** : `FilterTabs` sur ordinateur ; sous 1024 px, le bouton « Filtres » et sa feuille (`projets/project-filters.tsx`), avec la phrase de résumé (« Pertinents, toutes les entreprises, tous les types, Vaud. », qui nomme l'entreprise montrée). Depuis la v3.5, ni rangée ni champ d'entreprise : elle vient de la coque (§ 7, « Filtres »).
- **Ligne** (`id="projet-{rang}"`, lien étendu sur toute la ligne ; rendue par `projets/project-rows.tsx`, composant client auquel la page ne transmet que les données de chaque ligne, pour tenir les 300 ms) : `relative`, avec la `Bande` à gauche ; à l'ordinateur, la `Cote size="sm"` en tête, colonne vertébrale de la ligne ; **au téléphone, la `Bande` remplace la `Cote`** (`max-lg:hidden`) :
  - « Dans la file », et dans « Tous » un chantier sans décision (ou un report échu revenu dans la file) : `bandeDe(echeance(window_end, today))` et l'échéance (`Deadline`, avec `showDate`) ; une fenêtre déjà passée s'écrit en texte discret (« Enquête close le 30 oct. »), la bande jaune dit qu'elle est sortie ;
  - « Écartés », « Fermés sans décision » : bande `sorti` ; « Plus tard », « Gardés », et dans « Tous » un chantier décidé : aucune bande ;
  - pour un chantier décidé ou fermé, l'échéance s'écrit sans pastille ni Cote, en `text-small text-muted`, selon le lexique (« Enquête close le 30 oct. », « Fin d'enquête le 5 nov. », « Délai d'offre passé le 30 oct. ») : un chantier écarté ou reporté ne porte jamais de rouge ;
  - après le titre, la pastille de décision : dans « Écartés » et « Fermés sans décision », `Badge tone="neutral" glyphe="biffure"` « Écarté : {motif} » ou « Fermé sans décision » (toutes les lignes y sont sorties : la bande suffit, une colonne de pastilles jaunes serait l'élément le plus fort de la page) ; dans « Tous », un écarté porte `Badge tone="sorti"` « Écarté : {motif} » ; un report, le `Badge` neutre « Plus tard : le 9 déc. » ou, au permis délivré avec sa date de repli (le visa « sans personne à joindre » : `dateRepli`), « Plus tard : au permis, au plus tard le 1er janv. » ; un chantier gardé, le `Badge` neutre « Gardé le 2 nov. » (textes de `decisionPastille`, § 5) ;
  - titre par `displayHeading` (`line-clamp-2`) et le résumé quand le titre est officiel ; commune, type et échéance ; à droite (dessous au téléphone) les entreprises concernées, 3 au plus puis « +2 » : sceau de 24 px nommé (« FS Chauffage, pertinent »), nom court écrit sur ordinateur seulement (caché aux lecteurs d'écran, qui ont lu le sceau) et `ScoreBars`. Plus d'étiquettes de métier, de n° CAMAC ni de « Source officielle » (dans la fiche) ; pas de vignette aérienne. Lien `/projets/{id}?depuis=projets&liste=…` (`projectLinkFromList`, `etat` compris) : le retour de la fiche restitue la liste et son onglet d'état.
- Vides : « Effacer la recherche » quand `q` est posé ; la vue « Collectés aujourd'hui » vide : « Rien de collecté aujourd'hui. » et « Voir les projets pertinents ». Avec une entreprise montrée, chaque état vide (« Aucun projet pour ces critères », ceux du registre, « Rien de collecté aujourd'hui. ») ajoute « Dans la liste de {X}. » et « Voir toutes les entreprises » ; l'aide « Vérifiez aussi les métiers et les cantons de l'entreprise » ne paraît que si l'entreprise vient d'un lien. Un n° de dossier de FS Chauffage cherché avec MS choisie : « Aucun projet pour ces critères », « Dans la liste de MS Charpente. », « Effacer la recherche » et « Voir toutes les entreprises », qui le trouve.

### Fiche du lieu (`/projets/[id]`)

La fiche d'un projet est la fiche **de son lieu** (nom interne, jamais écrit à l'écran) : ce qu'on voit du ciel, la parcelle, ce qui existe sur la parcelle, ce qui se passe autour, puis les entreprises concernées et la décision. Les données publiques et leur lecture sont au § 14.

1. **En-tête** (`PageCartouche`, « Le lieu en bref »), dans cet ordre : le retour (`originHref(depuis, liste)` : « Tri », « Accueil », « Carte », « Projets » avec la liste restituée, « À valider », « Suivi », « Agenda », « Statistiques », « Architecte » ; sinon « Projets ») ; dès 1024 px, les images (`media`, `<LieuEntete layout="desktop">`) ; le titre par `displayHeading`, **entier** (c'est la page faite pour le lire ; au téléphone, un titre de plus de 80 caractères passe en `text-page-sm`) ; `meta` (type, source, « Source officielle » en lien de 44 px au doigt) ; la seule action, « Devis sur plans » (secondaire) ; trois cases `objet` sans lien, « Commune » (« Crissier, VD »), « Dossier » (n° officiel) et « Parcelle » (n° du cache, sinon publié, sinon « Non publiée ») ; puis la `Cote` de la fenêtre et, sous 1280 px, la version courte de ce qui existe sur la parcelle (« Construit en 1871, 2 niveaux, 4 logements. Chauffage : chaudière au mazout. », `text-small text-fg-2`) : le fait qui justifie l'action arrive avant les entreprises.
2. **Images** : au téléphone, elles viennent juste après « Pour vos entreprises » (`<LieuEntete layout="phone">`) : l'action de la fiche reste dans le premier écran. Chaque mise en page ne rend que sa paire, avec son cadre pour le zoom et les cotes. Parcelle connue, la vue aérienne et la `Parcelle` côte à côte, au même format (`grid grid-cols-2 gap-2 lg:gap-4`, carrés au téléphone, 320 px de haut sur ordinateur), même centre et même échelle ; lecture planifiée à ce rendu, le même format est réservé, le cadre de droite en `bg-surface` avec « Parcelle : lecture en cours » (légende réservée sur deux lignes au téléphone : rien ne saute au nouveau rendu) ; parcelle inconnue (cache `vide` ou `erreur`, domaine public sans bâtiment), la vue aérienne seule, en grand (`h-[220px] lg:h-[360px]`) ; sans coordonnées (simap), aucune image.
3. **Colonne principale** (`xl:col-span-8`, dans `TriageDecisionProvider`) : **« Pour vos entreprises »** (`Panel id="offres"`, `lieu-entreprises.tsx`, le même titre pour une enquête et un appel d'offres) : le bouton de l'en-tête du panneau (« Préparer un message commun » ou « Ouvrir le message commun » quand un message commun est proposé ; sinon, pour la première entreprise pertinente sans brouillon, « Préparer avec l'IA » ou « Préparer l'offre »). Tant que « Garder » est dans la barre de décision (chantier non décidé, au moins une entreprise à garder : `garderEnBarre`), « Préparer un message commun » et « Ouvrir le message commun » y sont **secondaires** : garder et préparer le message commun sont le même geste, un seul principal le porte, celui de la barre ; sans « Garder » dans la barre, le bouton du message commun est le principal du panneau (« Ouvrir le message commun » reste secondaire quand le message est parti), l'état du message commun sous la description ; la ligne « Décision » en tête (`TriageDecisionRow` : l'état, la note, « Annuler la décision ») ; une ligne par entreprise concernée (score ≥ 1 ou brouillon) : `Sceau size={20}`, nom court, `ScoreBars`, raison de l'IA (`line-clamp-2`), état du brouillon (« Prêt à envoyer » en `neutral`), et à droite le menu « Actions pour {nom court} » (`Ellipsis`, 44 px au doigt : « Ouvrir le brouillon », sinon « Préparer avec l'IA » ; une seule rédaction à la fois par entreprise, `company-actions.tsx`) ; les autres entreprises repliées sous « Autres entreprises (k) ». Puis « Devis sur plans », l'avis (« du 3 oct. au 1er nov. », délai d'offre en `longDateTime`), le dossier d'appel d'offres, l'aide au chiffrage et les notes.
4. **Barre de décision** (`BarreDecision`, `triage-decision.tsx`), **dernier enfant** de la colonne principale, tant que le chantier n'est pas décidé : `BarrePouce place="page"` avec « Écarter », « Plus tard » (pas pour un appel d'offres) et « Garder » (principal ; absent sans entreprise à garder : alors deux boutons), comme au Tri, pour une enquête comme pour un appel d'offres. Au téléphone, fixe au-dessus de la barre d'onglets, visible sans défiler (haut à 706 px à 390 × 844, 625 à 390 × 763). Les retours (« Écarté : trop loin. ») et les erreurs passent dans son message. Une fois décidé, plus de barre : l'annulation reste dans la ligne « Décision ».
5. **Colonne de droite** (`xl:col-span-4`, sous la principale au téléphone) : **« Ce qui existe sur la parcelle »** (`lieu-batiment.tsx` : le bâtiment existant, qui n'est pas forcément celui du projet ; les lignes du registre en `text-body`, puis la source en `text-small text-muted` ; sans bâtiment, « Aucun bâtiment trouvé au point publié. » et « Recherche dans un rayon de 25 m, Registre fédéral des bâtiments et des logements (OFS). » ; absent sans cache ou après un échec) ; **« Autour, ce mois-ci »** (« Publiés depuis le 2 oct. » : 30 jours glissants, la vraie date de départ ; « 42 dossiers à moins de 1 km, dont 30 pertinents » ; jusqu'à 3 dossiers « Déjà déposé ici le 9 oct. » en lien ; « Voir sur la carte » vers `/carte?autour={id}`) ; **« Analyse IA »** (le résumé, puis `<details>` « Tous les métiers lus par l'IA (14) », replié). Aucun montant, aucune subvention, aucune phrase de conseil.
6. Titre d'onglet : `displayHeading(project, { max: 60 })` et la commune (« Transformation d'une villa, Crissier — Yzox »). Le message commun (`/projets/{id}/contact`, « Message commun — Yzox ») et le brouillon gardent le même `depuis` pour leur retour « Projet ».

### À valider : les pièces d'abord (`/a-valider`)

Rien n'est « prêt » s'il reste un trou. La page montre ce qui peut partir, ce qui manque, et le geste qui le débloque ; ses nombres viennent de `day_counts` (`getDayCounts()`), les mêmes que la pastille et l'accueil.

**En-tête** : `PageCartouche` « À valider » (« À valider en chiffres »), « Préparer les brouillons » (secondaire `sm`) à droite du titre, aussi au téléphone (`actionsInline`). Sur la ligne de `meta` : le lien « Mes brouillons » (« Mes brouillons (3) » ; « Tous les brouillons » quand le filtre est posé), « Débloquer » qui ouvre la feuille « Feu vert » (point 6) quand des lettres attendent, et « Comment ça marche » (`help` : « Une lettre n'est prête qu'à zéro trou, Word compris. Rien ne part sans votre geste… »). Quatre cases-filtres `?vue=` (2 × 2 au téléphone, 4 dès 640 px) :

| Case | Valeur | Sous-ligne | Vue |
|---|---|---|---|
| « Lettres prêtes » | `drafts_letters_ready + contacts_ready_clean` | « {a} brouillon(s), {b} message(s) commun(s) » ; à 0, « Aucune lettre » | `lettres` |
| « Questions prêtes » | `drafts_questions_ready` | « à l'adjudicateur » ; à 0, « Aucune offre » | `questions` |
| « Trous à remplir » | `drafts_holes + contacts_holes`, en `text-signal` (un compteur de trous) | « dans 9 lettres » ; à 0, « Aucun trou », en encre | `trous` |
| « Relances » | relances à valider | « à valider » ; à 0, « Aucune à valider » | `relances` |

La pastille « À valider » vaut « Lettres prêtes » + « Questions prêtes » + « Relances ». Les anciennes vues de la v3.3 sont relues : `partir` comme `lettres`, `bloques` comme `trous` (liens de l'alerte et du récapitulatif déjà envoyés).

**Avec une entreprise choisie** (v3.5), tout est à elle : ses lettres (`company_id`), les messages communs qui la comptent (`loadReadyContacts(supabase, mail, entreprise)`), les relances de ses devis et de ses envois (règle « relance »), « Mes brouillons (n) » (ses brouillons seulement : les deux se combinent), « Envoyés récemment » (les 20 premiers qui la concernent) ; les cases du cartouche lisent `getDayCounts()`, déjà filtré. Sous le cartouche, en `text-small text-muted`, seulement s'il y a quelque chose ailleurs : « Ailleurs : n à valider pour d'autres entreprises. » (n = la pastille de toutes moins celle de l'entreprise, objet par objet) : le récapitulatif du matin (« 3 relances à valider ») mène ici, la ligne dit ce que le filtre cache. « Préparer les brouillons » et « Préparer les relances » restent des tâches de l'équipe : leur message de résultat compte toutes les entreprises (accepté pour la v3.5). État vide : « Rien à valider pour {X} » (au lieu de « Rien à valider pour l'instant »), la même aide, puis `LienToutes`.
1. **Feuille des entreprises** (bloc en tête, sous le cartouche, quand une entreprise active a un manque, `companies_sheet_incomplete` > 0 ; pas dans la vue `relances`) : cadre `rounded-panel border border-line-strong bg-surface p-5` (il porte une décision) ; titre « Feuille des 5 entreprises » (les entreprises actives ; « Feuille de l'entreprise » pour une seule ; avec une entreprise choisie, « Feuille de {X} » (avec élision : « Feuille d'Uniform », `ofName`), ses seuls nombres, et « Remplir la feuille » vers `/entreprises/feuille?entreprise={id}&depuis=a-valider`) et, à droite, `Badge tone="signal"` « 11 trous » s'il y a des trous de fiche (`profile_holes`) ; « Signataire, téléphone, e-mail, localité. » ; `phraseFeuille(profile_holes, profile_holes_drafts)` (« Vos réponses rempliront 11 trous dans 4 lettres. ») ; seul principal de la zone, « Remplir la feuille » (`/entreprises/feuille?depuis=a-valider`).
2. **Messages communs** : le plateau du Tri (`ReadyTray variant="panel"`) dans la section « Messages communs ({n}) », sous la feuille : tous sans vue, ceux sans trou dans la vue `lettres`, ceux qui ont des trous (prêts ou au courrier) dans la vue `trous` ; un message dont les textes de son canal ont des « [à compléter] » compte dans « Trous à remplir » (le plateau affiche ses trous).
3. **Lettres groupées par entreprise** (les entreprises par nom ; vues `lettres`, `questions`, `trous` et sans vue) : un `h2` au nom complet ; dessous, un seul paragraphe `text-small text-fg-2` : si sa fiche a des manques (`manquesFiche`), « Il manque le signataire, le téléphone, l'e-mail et la localité de base : 4 trous de fiche dans ses lettres. » (sans trou de fiche, la phrase s'arrête après les manques) et le lien souligné « Remplir » (`/entreprises/feuille?entreprise={id}&depuis=a-valider`) ; puis, si le Word de ses offres laisse des renseignements du soumissionnaire vides (`fiche_manques`), « Le Word laisse 11 renseignements vides : fiche d'Uniform. » et le lien souligné « Compléter la fiche » (`/entreprises/{id}?depuis=a-valider#administratif` ; les deux liens à 44 px au doigt) : dit une fois par entreprise, pas sur chaque lettre, car la feuille des entreprises ne couvre que 4 des 11 renseignements. Puis ses lettres prêtes, ses questions prêtes, les autres, l'échéance la plus proche d'abord dans chaque groupe. Plus de groupes par cause (« Destinataire à trouver », « Texte à compléter »…) : la cause est dite sur la lettre.
4. **La lettre** (`a-valider/letter-card.tsx`, `li` `rounded-panel border border-line-strong bg-surface`, `id="brouillon-{id}"`) :
   - `relative`, la `Bande` à gauche (`bandeDe(echeance(fin de la fenêtre))`) ; l'en-tête : le sceau de 24 px nommé (le nom est déjà le titre du groupe), le `Tag` « Offre » ou « Prise de contact », les pastilles, et « Attribué à » à droite (sous les gestes au téléphone) ; puis le titre du chantier en lien vers le brouillon (`?depuis=a-valider`), le seul chemin de relecture ; dès 640 px la `Cote size="sm"` de la fenêtre (au téléphone, la bande dit l'échéance) ; la commune et l'échéance (`Deadline showDate`) ; à droite, tant que la lettre peut partir, la fenêtre d'enveloppe (aux proportions C5/6 dès 768 px) avec le destinataire tel qu'il partira, ou « Destinataire à trouver » et « Saisir le destinataire » dans un cadre tireté ;
   - pastilles : des trous, `Badge tone="signal"` « 8 trous » (`trousLabel`) ; une fenêtre passée, `Badge tone="sorti"` (jamais le rouge du jour) ; la lettre prête, `Badge tone="neutral"` « Lettre prête » (pas le vert : une lettre prête n'est pas encore partie) ; les questions prêtes, « Questions prêtes : 5 » en `text-small text-fg-2` ;
   - **« À vérifier »** : `Notice tone="warning"` quand le chantier est un appel d'offres dont les lots CFC officiels (`projects.lots_cfc`) ne sont pas ceux de l'entreprise (`lotOwnership`, la règle de l'Agenda) : « À vérifier : lot CFC 283.4, hors de vos codes (273, 258). » ;
   - la ligne « Il manque : … » (`missingLine`, lue sur `lettreBlockers`) reste pour le destinataire et le message commun (la fenêtre fermée est dans la pastille sortie) ; « Ou par courrier : préparer un message commun » pour une prise de contact sans destinataire dont l'adresse postale de l'architecte est connue (l'avis, sinon son bureau) ;
   - **un seul principal** : fenêtre fermée ou message commun, le geste de la v3.3 (lien vers le brouillon ou le message), jamais « Remplir les trous » ; sinon, s'il reste des trous, « Remplir les trous » (`/projets/{p}/offre/{c}?trous=1&depuis=a-valider`), et, si les questions sont prêtes, « Envoyer les questions » en secondaire (jamais refusé pour un trou de la lettre : l'envoi ne lit que `draftBlockers`) ; sinon, si elle peut partir, le geste d'envoi (« Valider et envoyer », « Valider et envoyer les questions » pour une offre, avec sa confirmation si l'envoi est réglé ; sinon « Ouvrir dans ma messagerie », le lien `mailto:` complet) ; sinon, le geste qui débloque : « Saisir le destinataire », « Compléter la fiche » (offre dont le Word laisse des renseignements vides), « Télécharger l'offre (Word) » (offre à la lettre prête), sinon « Compléter le texte ». Toujours « Écarter » (ghost `sm`).
5. **Retour de la messagerie** (`a-valider/draft-return-check.tsx`, même mécanique que le Tri : `sessionStorage` `yzox:brouillon-retour`, 4 s, expiration de 6 h) : feuille « L'e-mail est parti ? », « Pour {destinataire}, au sujet de « {titre} ». », « Oui, il est parti » (48 px) et « Pas encore » ; « Envoi noté. Prochaine action le 11 nov. » annoncé. « Oui » relit la définition et refuse un brouillon devenu bloqué.
6. **Feu vert** (`a-valider/feu-vert.tsx`, `Sheet`) : ce qui débloque les lettres, le plus utile d'abord, une ligne de 48 px au moins par geste, un lien par brouillon ; l'élément « fiche » renvoie à la feuille des entreprises (« Remplir la feuille des entreprises », `/entreprises/feuille?depuis=a-valider`) ; avec une entreprise choisie, à sa seule feuille (« Remplir la feuille de {X} », avec élision par `ofName`, vers `/entreprises/feuille?entreprise={id}&depuis=a-valider`, `feuilleHref`), qui dit les mêmes nombres et dit `phraseFeuille` (ses manques viennent de `manquesFiche`) ; l'information « Envoi direct non réglé pour … » (« Vos brouillons partent depuis votre messagerie. ») toujours en dernier. Un lien vers une lettre de la page ferme la feuille et met le focus sur son titre.
7. **Relances**, même règle : « Valider et envoyer » (`primary`) si l'envoi est réglé, sinon l'ouverture dans la messagerie (le lien de signature encore valable remis dans le texte) puis la même question au retour ; sans destinataire, « Saisir le destinataire » (`primary`, `sm`), qui ouvre l'éditeur sur le champ.
8. **Brouillon** (`/projets/{p}/offre/{c}`) : champ du destinataire `#destinataire`, texte qui partirait `#texte` (`scroll-mt-24`) ; retour « À valider », « Accueil » ou « Projet » selon `depuis` ; dans « À vérifier avant l'envoi », l'état de chaque pièce à joindre : « À préparer » en `neutral`, « À vérifier » en `warning` (tireté et triangle : l'IA doute que la pièce soit exigée), « Dans la fiche » en `neutral` (le vert dit le passé) ; s'il reste des trous, le bouton secondaire « Remplir les trous (8) » ; sans envoi réglé, « Rien ne part sans votre geste : depuis l'application quand l'envoi est réglé, sinon depuis votre messagerie (À valider). » ; titre d'onglet « Offre de FS Chauffage » ou « Prise de contact de MS Charpente ».
9. **Trou par trou** (`/projets/{p}/offre/{c}?trous=1` ; `#trou-{ordre}` ouvre ce trou) : `TrousEditeur` (`offre/[companyId]/trous.tsx`, client) prend la place de l'éditeur, le reste de la page ne change pas ; « Quitter le mode trou par trou » ramène à l'éditeur complet.
    - En-tête « Trou 3 sur 8 : effectif engagé » (`font-display text-section` ; `nomDuTrou` : le libellé du trou coupé à 60 caractères, sinon le nom du champ), avec le nom du champ dessous, collé sous la barre du haut (`sticky`, fond `surface`) : sur un long paragraphe, le défilement qui montre les boutons ne le cache pas.
    - Contexte : le paragraphe du champ qui contient le trou, en `text-body`, le nom du champ au-dessus (`text-small text-muted`, « Organisation et méthodologie ») ; le trou courant encadré (`rounded-[3px] px-0.5 ring-2 ring-accent box-decoration-clone`), les autres en lavis rouge (`rounded-[3px] px-0.5 bg-signal-soft font-medium box-decoration-clone`), **sans soulignement** (le souligné dit « pièce »).
    - Champ : `textarea` de 3 lignes (`enterKeyHint="done"`) pour la lettre, l'organisation, les références et le texte de l'e-mail ; sinon `input` de 48 px (`enterKeyHint="next"` : Entrée vaut « Trou suivant »). Un trou de fiche arrive prérempli (`valeurDeFiche`), avec « Valeur de la fiche de FS Chauffage : vérifiez-la avant de passer au trou suivant. » (« … de la fiche d'Uniform … »).
    - Trou de signature : pas de champ ; « L'e-mail et la lettre ajoutent déjà la signature de la fiche : {signature en une ligne}. » et le principal « Retirer ce trou » ; sans signataire ni signature sur la fiche, « La fiche n'a pas encore de signataire. » et le lien « Remplir la feuille ».
    - **Boutons sous le champ, dans le flux** (`mt-3 grid grid-cols-[1fr_1.6fr] gap-2 items-end`, hauteurs de la barre du pouce, `barrePouceClass`), jamais dans une barre fixe : le clavier de l'iPhone cache les barres fixées en bas, et l'iPhone fait défiler le champ actif au-dessus du clavier avec ce qui le suit. « Trou précédent » (secondaire, inactif au premier) et « Trou suivant » (principal ; « Remplir ce dernier trou » au dernier) ; pour un trou de signature, trois boutons (`grid-cols-[1fr_1fr_1.3fr]`) : « Trou précédent », « Trou suivant » en secondaire, puis « Retirer ce trou ». Un libellé passe sur deux lignes plutôt que d'être coupé ; sans icône sous 400 px. Un champ vide passe au trou suivant sans rien écrire ; une erreur s'affiche en `FormMessage` sous les boutons, sur le même trou. L'écriture ne lève jamais d'exception à l'écran : hors réseau, « Pas de réseau : réessayez. » ; toute autre erreur (en pratique la session expirée), « Session expirée : reconnectez-vous. », puis la page est relue (`router.refresh()`), ce qui mène à la connexion.
    - À 0 trou : « Aucun trou dans cette lettre. » ; pour une offre dont le Word laisse des renseignements vides, la phrase « Le Word laisse 11 renseignements vides : fiche d'Uniform. » et le lien souligné « Compléter la fiche » (la lettre n'est pas prête pour autant) ; puis le principal « Ouvrir dans la messagerie » (prise de contact avec destinataire), « Télécharger l'offre (Word) » (offre) ou « Retour à À valider ». Rien ne part sans le geste dans la messagerie.
    - `fillHole` (`offre/actions.ts`) écrit un trou à la fois : « Trou rempli. », « Trou retiré. » ; refus : « Écrivez la réponse, pas un nouveau trou. », « Ce trou ne se retire pas : écrivez la réponse. », « Ce brouillon n'est plus ouvert. », « Ce trou a changé entre-temps : rechargez la page. », « Le brouillon a changé entre-temps : rechargez la page. ».
10. **La feuille des entreprises** (`/entreprises/feuille` ; `?entreprise=<uuid>` pour une seule ; `#entreprise-{id}` fait défiler jusqu'à elle) : `PageHeader` « Feuille des entreprises » ; avec `?entreprise=`, « Feuille de {nom court} » (« Feuille de FS Plâtrerie », « Feuille d'Uniform ») ; retour selon `depuis` (« À valider », « Accueil », « Tri »), sinon « Entreprises » ; description `phraseFeuille` : les trous de fiche de toutes les entreprises (`profile_holes`, `profile_holes_drafts` de `counts.toutes ?? counts` : la feuille des 5 entreprises compte celles des 5, quel que soit le choix de l'appareil), ou, avec `?entreprise=`, ceux de cette seule entreprise (`trousDeFiche` de `src/companies/fiche.ts`, sur `draft_holes` et `draft_readiness` : la même règle qu'À valider ; relevé de la correction : 5 trous dans 2 lettres pour FS Plâtrerie et 6 dans 2 pour MS Charpente, soit les 11 dans 4 de la feuille entière) ; sans trou, « Ces renseignements servent à chaque nouvelle lettre. ». La case « Même signataire pour les 5 » (absente pour une seule entreprise ; son libellé est la cible de 44 px ; cochée, les champs « Signataire » suivants recopient le premier, en lecture seule, avec l'aide « Le même que pour FS Chauffage. » ; décochée, chacun reprend sa valeur) ; un `fieldset` par entreprise active (`id="entreprise-{id}"`, `scroll-mt-24`, `legend` : sceau de 24 px et nom) avec 4 champs, « Signataire », « Téléphone » (`type="tel"`), « E-mail » (`type="email"`) et « Localité de base » (« Sert à écrire « basée à … » et à mesurer les distances. »), chacun `enterKeyHint="next"` : Entrée passe au champ suivant ; au dernier (la localité de la dernière entreprise), « OK » (`enterKeyHint="done"`) ferme le clavier sans enregistrer : le seul geste d'enregistrement est le bouton de la barre. Dès la deuxième entreprise, un seul bouton fantôme, « Reprendre les champs vides de {nom court de la précédente} » (44 px au doigt ; au téléphone, le libellé passe sur deux lignes plutôt que d'être coupé, et le nom de l'entreprise ne se coupe jamais). `BarrePouce` avec le seul principal « Enregistrer la feuille », le retour dans son message (« Feuille enregistrée : 5 entreprises. », « L'adresse e-mail de {nom} n'est pas valide. »). L'enregistrement ne lève jamais d'exception à l'écran : hors réseau, « Pas de réseau : rien n'a été enregistré. Réessayez. » ; toute autre erreur (en pratique la session expirée), « Session expirée. » avec « Se reconnecter » (`/login`) dans le message. La saisie reste à l'écran et une copie est gardée dans ce navigateur (`sessionStorage`, clé `yzox:feuille-brouillon`, 6 h au plus) ; au retour, le message propose « Saisie non enregistrée gardée. » et « Reprendre », qui la remet (jamais d'elle-même : elle n'écrase pas en silence des fiches changées entre-temps), puis « Saisie reprise : vérifiez-la, puis enregistrez. ». Une localité changée recalcule la position de base, comme la fiche entreprise ; rien d'autre de la fiche ne change.

### Suivi : l'argent par étape (`/suivi`)

1. **En-tête** : `PageCartouche` « Suivi » (« Le suivi en chiffres »), cases-filtres `?vue=` : « À signer » (`Montant size="cartouche" round` et « 1 devis » ; sinon « Aucun devis signable en ligne » et, s'il y en a, « 1 devis remis en main propre » en lien vers sa ligne), « Sans prochaine action » (« 1 », « affaire »), « Gagné en {mois} » (montant et « 1 chantier », sinon « Rien encore ce mois-ci »). Calculées avec les règles de `day_stakes`, pour l'entreprise montrée : ce sont les cases « En jeu » de l'accueil pour le même choix (`day_stakes(t, X)`, dans la limite de la liste, 500 envois et 500 devis, et pour les messages communs au statut `envoye`). `?vue=relus`, sans case : les devis à signer consultés depuis 7 jours. Plus de rangée d'étapes, ni, depuis la v3.5, d'onglets d'entreprise : la liste suit l'entreprise montrée (§ 7, « Filtres » : ses envois, les messages communs qui la comptent, ses devis). Vide : « Aucun envoi à suivre pour {Nom} », « Dans la liste de {X}. » et « Voir toutes les entreprises ».
2. **Liste groupée** (`groupPipeline`), plus de kanban ni de défilement en largeur : un `Panel` par étape non vide, dans l'ordre où l'argent attend (« Devis envoyé », « Visite », « Réponse reçue », « En attente ») ; en-tête « Devis envoyé » (`text-panel`, sans point de couleur), à droite le total **exact** (`Montant size="l"`, « CHF 17'915.50 HT » : il ne contredit pas la ligne dessous ; l'arrondi au franc reste aux cases) et « 1 devis ». Les étapes vides tiennent en une phrase (« Aucune affaire en visite, avec réponse reçue ou en attente. »). « Gagné » et « Perdu » repliés (`<details>`, « Gagné : 3 chantiers, CHF 245'124.07 HT »), ouverts par `?etape=gagne`, `?etape=perdu` ou `?vue=gagne-mois`.
3. **Ligne** (`id="devis-{id}"` ou `id="envoi-{id}"`) : le titre seul est le lien (vers la fiche du devis avec `?depuis=suivi`, ou vers l'envoi) ; sceau et nom de l'entreprise, client (`clientLabel`), commune ; un devis est désigné par son sigle, « FSP 2026-001 » (`sigleDevis`, sans sceau à côté) ; sous la ligne de titre, **l'avancement** : `<Avancement {...avancementDe(row.outcome, row.kind)} />`, 5 cases pour un envoi, 3 pour un devis sur plans (§ 5) ; montant HT (`wonNet`), à l'encre, et `<Deadline label="Prochaine action" kind="action" showDate />` à droite quand la ligne est large (passée : « En retard », en rouge) ; dessous « Envoyé le 31 oct. », « Lien de signature partagé le 2 nov. » ou « Remis en main propre le 31 oct. » (`sentLabel`), « Consulté 3 fois, la dernière hier » (devis que le client a reçu avec un lien), « Accepté en ligne par … le … » (phrase verte, `text-success` et coche ; le montant reste à l'encre), la note ; « Mettre à jour » (secondaire `sm`, `PenLine`).
4. **Feuille « Mettre à jour le suivi »** (`suivi/outcome-sheet.tsx`) : « Étape » en six cartes radio de 48 px, le libellé seul, sans point de couleur (vrais `<input type="radio">` masqués, anneau de focus sur la carte) ; « Montant » formaté (« 17'915.50 », « HT » dans le champ) ; **devis signé en ligne : pas de champ**, le texte « HT signé en ligne : CHF 18'980.25 », et l'action ignore tout montant reçu ; « Prochaine action » en puces de 44 px (« Dans 3 jours », « Dans 1 semaine », « Dans 2 semaines », « Autre date »), la date prévue présélectionnée ; « Enregistrer » (48 px) et « Annuler » toujours visibles, l'erreur juste au-dessus. Passer à « Gagné » ouvre « Chantier signé ».
5. **Liens directs** `/suivi?devis={id}` et `?envoi={id}` (« Donnez une suite… », `Stakes`) : défilement jusqu'à la ligne, puis la feuille, focus sur son titre ; l'adresse perd `devis` et `envoi` dès l'ouverture (recharger ou revenir en arrière ne la rouvre pas). À la fermeture, le focus revient au bouton de la ligne, et le repli « Gagné » ou « Perdu » qui la contient s'ouvre. Une affaire absente de la liste n'ouvre rien ; avec une entreprise montrée, une affaire envoyée (comme celles de la liste) qui appartient à une autre entreprise est dite sous l'en-tête : `Notice` « Cette affaire est celle de {Y} : elle n'est pas dans la liste de {X}. », suivie de `LienToutes`.

### Fiche du devis (`/entreprises/[id]/devis/[quoteId]`)

- `PageHeader` (retour, titre, `Meta`, « Voir comme le client ») : le retour suit `?depuis=` (`originHref` : « Suivi », « Accueil », « Agenda »…), sinon « Devis sur plans » (`/entreprises/{id}/devis`) ; les liens de la fiche vers la fiche du projet gardent l'origine (`withOrigin`). Puis, pour un devis prêt, `CartoucheCells` « Le devis en bref » : « Devis n° », « Client » (`clientLabel`) et « État » en cases `objet` (« Accepté le 1er nov. », « À signer jusqu'au 1er déc. », « Lien de signature partagé le 2 nov. », « Remis en main propre le 31 oct. », « Pas encore envoyé »), et « Total » (`Montant size="cartouche"` du HT de `quoteAmounts`, le TTC en sous-ligne : le seul écran, avec « Chantier signé », où le TTC compte). La `Coupe` en planche (200 px au téléphone, 320 px dès 1024 px), à partir de 2 couches comptées, est à côté des cases dès 1280 px, dessous avant ; les cases tiennent sur deux colonnes jusqu'à 1279 px, « État » et « Total » en pleine largeur au téléphone.
- Avis d'envoi selon le canal (« Envoyé le 31 octobre 2026 à … », « Lien de signature partagé le … » avec « Copier le lien », « Remis en main propre le … ») ; barre collée « Total » aux montants acceptés pour la version acceptée et non modifiée, en direct dès qu'un poste change. « Envoyer au client » est toujours là : la fenêtre d'envoi a trois manières (§ 12).
- Éditeur (`quote-editor.tsx`) : une ligne sans prix se distingue d'une option et d'un en-tête par `Bande ton="verifier"` et le triangle `TriangleAlert` dans la cellule de prix, avec l'invite « À chiffrer » (« Prix manquant » serait coupé à côté du triangle : « À chiffrer » tient de 390 à 1440 px, 800 px compris) ; les autres avertissements passent par `Notice tone="warning"` ou `a-verifier` (§ 1).
- Titre d'onglet « Devis n° 2026-002, MS Charpente » ; liste « Devis de MS Charpente », aux montants de `quoteAmounts`.

### Fiche entreprise (`/entreprises/[id]`)

`PageCartouche` : retour « Entreprises », `lead` `Sceau size={40}` (lettres avec voisines), le nom, « Inactive » si besoin, actions « Bibliothèque de prix » et « Devis sur plans » (côte à côte au téléphone : en 13 px et sans icône sous 640 px), « Comment ça marche » à la place de la phrase grise. Trois cases « nombre » : « Vitrine » (« 3 sur 7 », « à compléter » ou « Complète », lien vers `#vitrine`), « Devis ouverts » (`Montant` des devis envoyés ni gagnés ni perdus et « 1 devis » ; sinon « 0 », « Aucun devis ouvert ») et « Gagné en 2026 » (`won_wall` de l'entreprise, « 3 chantiers » ; sinon « 0 », « Rien encore cette année »), en 20/26 sous 640 px pour qu'un montant à sept chiffres tienne. Le reste de la fiche ne change pas.

### Agenda (`/agenda`)

`PageHeader`, ni cartouche ni vue semaine. Un délai d'offre dont le marché porte ses CFC officiels (`raw.detail.procurement.bkpCodes`) a sa ligne de lot sous le titre : « Lot CFC 242 : votre métier, [sceau] FS Chauffage » (`text-small text-fg-2`, `lotOwnership` : un code du lot et un CFC d'une entreprise concernée commencent l'un par l'autre, deux chiffres au moins ; l'entreprise nommée est la première concernée qui correspond) ou « Lot d'un autre métier : CFC 23 Installations électriques » (`text-muted`). Ces derniers passent en fin de journée sous `<details>` « Autres lots (k) », et la phrase de tête le dit (« 55 délais d'offre (dont 16 lots d'un autre métier, repliés) et 4 fins d'enquête. »). Plus de pastille « Délai d'offre » répétée : l'icône `FileClock` (texte caché « Délai d'offre ») devant l'heure. Titres par `displayHeading`, sceaux dans `MetaItem`.

- Le libellé est « Délai d'offre » partout (titre `Délai d'offre — {projet}` de `src/agenda/events.ts`, flux `.ics`, récapitulatif du matin) : plus de « Remise des offres ».
- Chaque ligne d'échéance porte sa `Bande` (`bandeDe(echeance(event.date, today))` : rouge le jour même, encre fine de 1 à 7 jours).
- La case du jour est rouge à chiffre blanc (`bg-signal text-on-signal`) : le jour.
- « Obligatoire » (`MandatoryBadge`) est un contour d'encre (`inline-flex h-6 items-center rounded-full px-2.5 text-micro font-semibold ring-1 ring-inset ring-ink text-fg`), et sa ligne garde `ring-1 ring-inset ring-line-strong` : ce n'est ni un jour ni une erreur.
- Les échéances d'un devis (« Début des travaux », relances) écrivent le sigle (« MS 2026-002 ») quand l'entreprise n'est pas nommée sur la ligne.
- Les liens vers une fiche portent `?depuis=agenda` (`withOrigin`, posé au rendu : le flux `.ics` garde des liens nus).
- **Avec une entreprise choisie** (v3.5) : `filtrerEvenements(events, { id, cfcCodes })` garde les échéances dont `pourEntreprises ?? companyIds` la contient, dans le même ordre. `pourEntreprises`, réservé au filtre et jamais affiché, porte les entreprises à score ≥ 2 d'une date clé et celles du message commun d'un envoi (son action et son début des travaux) ; `companyIds`, que l'Agenda, « Cette semaine » et le flux affichent (sceaux et noms), ne change pour aucune échéance : en « Toutes », rien ne change à l'écran. Une date clé dont le chantier ne concerne aucune entreprise n'est visible qu'en « Toutes ». **Le lot d'un autre métier se juge pour l'entreprise seule** : un lot 242 qui concerne FS Chauffage et MS Charpente est « votre métier » pour FS Chauffage, replié sous « Autres lots » pour MS Charpente (le Tri garde la règle de toutes les concernées pour sa liasse « Lot d'un autre métier », qui écarte le chantier pour toutes, § 11). Description : « Les 60 prochains jours pour {X} : délais d'offre des appels d'offres pertinents, dates clés des dossiers, fins d'enquête, actions du suivi et documents à renouveler. », suivie, s'il y a des échéances d'ailleurs (`ailleursAgenda`, par `uid` : celles que « Toutes » montre en ligne et que l'Agenda filtré ne montre pas ; un délai gardé pour l'entreprise reste visible, replié à son jour, et n'est pas compté ; un délai replié en « Toutes » ne l'est jamais), de « Ailleurs : n échéances pour d'autres entreprises dans ces 60 jours, dont k aujourd'hui. » (`ailleursEcheances`, « dont … » seulement si k > 0, « aujourd'hui » en rouge et en mot).
- **Abonnement** (`agenda/subscription-card.tsx`) : le lien affiché, copié et ouvert dans Calendrier est **toujours d'abord celui de toutes les entreprises** : un abonnement pris en mode filtré ne perd pas les autres entreprises pour toujours. Avec une entreprise choisie, une ligne `text-small` sous les boutons : « Seulement {X} : » et `Button size="sm" variant="ghost"` « Copier ce lien » (le lien avec `&entreprise=<id>`, « Lien copié. »). Presse-papiers refusé : le lien de l'entreprise s'ouvre dans son propre champ, sélectionné, nommé « Lien d'abonnement de MS Charpente » (avec élision, `ofName` : « … d'Uniform »), et « Lien sélectionné : copiez-le avec ⌘C ou Ctrl+C. » ; le premier champ reste celui de toutes. Le flux `/api/agenda.ics?token=…&entreprise=<uuid>` : l'identifiant d'une entreprise active, sinon 404, comme un jeton faux ; ses échéances sont celles de la page filtrée, et le calendrier s'appelle « Yzox Command, MS Charpente » (`X-WR-CALNAME:Yzox Command\, MS Charpente`). Un appareil abonné aux deux liens voit les échéances de l'entreprise deux fois (mêmes `UID`) ; « Régénérer le lien » change aussi les liens par entreprise (même jeton).

### Statistiques (`/statistiques`)

`PageHeader` « Statistiques » (« Ce qui est gagné cette année, puis le chemin de l'envoi à la signature. ») ; la page s'ouvre sur **le mur de l'année** (§ 13). Dessous :
- « Par entreprise » (les entreprises actives, APS comprise même à zéro ; une inactive seulement si elle a gagné) : `Sceau size={24}`, nom, barre hachurée **verte** de sa matière de 12 px (masque `bg-success`, comme les pierres du Mur : le gagné est vert ; `generique` : plein vert à 20 %) avec filet `line-strong` (rien à zéro), et `companyLine` (« 3 chantiers, CHF 245'124 HT », « Rien encore cette année ») ;
- « De l'envoi à la signature » : `FilterTabs` de la période (30 jours, 90 jours, 12 mois), puis `StatGrid` « Préparés », « Envoyés », « Réponses » (« Taux de réponse : 75 % »), « Gagnés » (« Taux de réussite : 100 % ») ;
- `<details>` « Détail par entreprise, par canton et par source », replié : les trois tableaux et les deux palmarès ; chaque tableau défile en largeur dans son cadre, jamais la page. Le décompte « Perdus » est en `text-fg-2` : un décompte sorti ne se teint pas (le jaune n'est jamais un texte).
- Les liens vers « Chantier signé » portent `?depuis=statistiques`.
- **Jamais filtrée** (v3.5) : elle compare les entreprises. Avec une entreprise choisie, la description du `PageHeader` ajoute sous sa phrase, en `block text-small` (`muted`) : « Cette page compare les entreprises : elle les montre toujours toutes. » ; rien d'autre ne change (tableaux, mur, période, année).

### Accueil : le plan du jour au pouce (`src/app/(app)/page.tsx`)

L'écran du matin, **les choses à faire d'abord** : une file d'actions classée par l'argent et l'échéance, et en tête **une seule** action à faire maintenant, son bouton sous le pouce. Le plan vient de `getDayPlan()` (`src/today/request.ts`, cache de React) : `computeDayPlan` (`src/today/plan.ts`, sans Next ni React) lit les fonctions SQL `day_counts`, `day_gestures` et `day_stakes` en deux vagues de requêtes au plus, pour l'entreprise de l'appareil (`p_company`, v3.5 : une vague de plus n'est jamais ajoutée, le filtre ne coûte rien de mesurable) ; textes, tons et classement sont dans `src/today/rules.ts` (pur, testé). L'alerte du matin appelle `computeDayPlan(admin)` sans entreprise : elle compte toujours toutes les entreprises. Le même calcul sert aux pastilles (§ 6) et à l'alerte du matin. La lecture des entreprises de la première vague prend aussi `mark_letters` et `base_locality` : le plan expose leurs sceaux (`plan.marks`, `companyMarksFrom`), passés aux choses à faire (sigles des devis), au menu « Nouveau devis », à « Cette semaine » et à « Dernier chantier gagné », sans lecture de plus. Titre d'onglet « Accueil — Yzox » ; le contenu entre en fondu (`Revele`), son squelette reste `(app)/loading.tsx`.

**Vocabulaire.** À l'écran, des « choses à faire », jamais des « gestes » (dans le code, le type `Geste`). L'onglet reste « Accueil ». Titres visibles : « Maintenant », « Ensuite », « Dernier chantier gagné », « Cette semaine ».

1. **Ordre.** Téléphone, une seule colonne : en-tête, « Maintenant », « Ensuite », « En jeu », « Dernier chantier gagné », « Cette semaine », puis la **barre du pouce**, dernier enfant de la page, qui porte le principal de « Maintenant ». Ordinateur : la grille `lg:grid-cols-12 lg:gap-8` ; à gauche (`col-span-7`) Maintenant puis Ensuite, à droite (`col-span-5`) `Stakes layout="column"`, Dernier chantier gagné, Cette semaine ; pas de barre du pouce, les boutons sont dans la carte. Aucun panneau pleine largeur. `Stakes` est rendu deux fois, chacun caché selon la largeur (`lg:hidden` dans la colonne de gauche, `max-lg:hidden` dans celle de droite) : c'est ce qui donne l'ordre du téléphone sans `display: contents` ; « Cette semaine », dans la colonne de droite, se rend en `<details>` au téléphone et en `Panel` dès 1024 px. Au téléphone, 16 px seulement entre les blocs de la colonne de gauche.
2. **En-tête** : un seul `h1`. Au téléphone, « Lundi 2 novembre. 9 choses à faire. » (`font-display text-[22px] leading-7` ; « Une chose à faire. », « Rien ne vous attend. ») ; dès 1024 px, « Bonjour {nom complet du profil} » (`text-page-m lg:text-page`) et la ligne de date (deux `span` complémentaires, `lg:hidden` et `max-lg:hidden`). Sans collecte réussie depuis 48 heures : au téléphone, la pastille `Badge tone="warning"` « À vérifier » dans la ligne du `h1` (cible de 44 px), qui ouvre la `Sheet` « À vérifier » : « Collecte en retard : dernière le 28 oct. » et le lien souligné « Voir les sources » (`/parametres#collecte`, 44 px) ; à l'ordinateur, la `Notice tone="warning"`. Sur ordinateur seulement, à droite, « Nouveau devis » en bouton **secondaire** (`_accueil/new-quote-menu.tsx` : « Pour quelle entreprise ? », l'entreprise choisie en premier puis les autres par nom, puis « Plusieurs entreprises… » ; `/devis/nouveau` ne coche toujours rien d'office) ; au téléphone, il est en tête de la feuille « Plus » (§ 6). Le titre compte les choses à faire de l'entreprise choisie (« Vendredi 6 novembre. 3 choses à faire. », la portée du choix).
   - **Rangée « Ailleurs »** (v3.5, `_accueil/ailleurs-rangee.tsx`, client), avec une entreprise choisie seulement : sous le titre au téléphone, sous la phrase de la date à l'ordinateur. Un seul `<button>` pleine largeur de **44 px fixes** (`h-11 rounded-control border border-line bg-surface px-3`, `hover:bg-surface-2`), qui ramène à « Toutes les entreprises » d'un appui : `[Sceau 20 de l'entreprise] [texte en text-small text-fg-2, truncate] [ChevronRight 16 text-faint]` ; texte court jusqu'à 1280 px (`xl:hidden` / `max-xl:hidden` : le long, coupé dans la colonne de 1024 px, y cachait « dont 1 client »), long au-delà. Sa hauteur ne dépend ni du nom ni des nombres : l'en-tête grandit de 52 px (44 et `mt-2`) pour toutes les entreprises. Pas de rouge : ce sont des choses à faire, pas une échéance du jour. Textes (`ailleursTextes`, nombres de `ailleursDe`, § 7, « Mêmes nombres partout ») dans le tableau ci-dessous. Pas d'`aria-label` : le nom lu est le texte affiché, court ou long, complété de `span` `sr-only` (`ailleursTextes` rend `{ court, long, luAvant, luApres }`) : « Vous travaillez pour {X}. » avant le texte court seulement (dans son `span` `xl:hidden` : le long commence déjà par « Pour {X}. », le nom n'est pas lu deux fois), « Afficher toutes les entreprises » après l'un ou l'autre ; le texte visible est ainsi toujours contenu dans le nom lu. Le texte court ne passe jamais à la ligne (tronqué au besoin, entier dans `title`). Un client qui attend dans une autre entreprise est compté dans « dont 1 client », jamais montré dans « Maintenant ». L'alerte du matin (toutes les entreprises) ouvre l'accueil filtré : la chose qu'elle nomme peut manquer à « Maintenant », elle est comptée dans la rangée, à un appui de « Toutes les entreprises » (accepté).

| Cas | Téléphone (court) | Ordinateur (long, et `title`) |
|---|---|---|
| rien ailleurs | « Ailleurs, rien à faire pour l'instant » | « Pour {X}. Ailleurs, rien à faire pour l'instant. » |
| 1 chose | « Ailleurs : 1 chose à faire » | « Pour {X}. Ailleurs : 1 chose à faire pour d'autres entreprises. » |
| n choses | « Ailleurs : n choses à faire » | « Pour {X}. Ailleurs : n choses à faire pour d'autres entreprises. » |
| dont 1 client | « Ailleurs : n choses, dont 1 client » (« 1 chose, dont 1 client ») | « Pour {X}. Ailleurs : n choses à faire pour d'autres entreprises, dont 1 client qui attend une réponse. » |
| dont k clients | « Ailleurs : n choses, dont k clients » | « …, dont k clients qui attendent une réponse. » |

3. **Maintenant** (`_accueil/now-card.tsx`) : `section aria-label="Maintenant"`, cadre `rounded-panel border border-line-strong bg-surface p-4 lg:p-6` (il porte une décision).
   - Première ligne : « Maintenant » (`text-small font-semibold text-fg`, sans rouge : ce n'est ni un compteur ni un jour), la nature de la chose (`text-small text-muted`, tableau ci-dessous), puis l'échéance (`Deadline`) à droite.
   - Pour un devis : son sigle « MS 2026-002 » (`devisRef`, `text-small font-medium`), lien souligné vers la fiche du devis (`devisHref`, `?depuis=accueil`, cible de 44 px sans agrandir la ligne : c'est le chemin vers le devis au téléphone), et, à droite sur la même ligne, le montant en `Montant size="l"`, à l'encre ; sans devis, le montant passe à droite de la première ligne de détail.
   - `h2 id="maintenant-titre" tabIndex={-1}` en 24 px (`font-display text-[24px] leading-[30px]`, `lg:text-[26px]`), puis le détail en `text-body text-fg-2` (deux lignes au plus au téléphone, une seule en Soleil sous 380 px de large) ; si la chose est le Tri, le Mètre et sa phrase (`triProgressSentence` : « 0 sur 20. Encore 20 pour finir les 20 du jour. »).
   - Boutons : au téléphone, dans la barre du pouce (principal : celui de la chose ; secondaire : « Répondu » pour une question de client, sinon le secondaire de la chose, sinon « Ne pas l'envoyer ») ; à l'ordinateur, dans la carte, le principal étant le seul principal de la page. « Appeler » et « Écrire » sont des liens `tel:` et `mailto:` (`<a className={buttonClass(…)}>`, icônes `Phone` et `Mail`) : **rien ne part de l'accueil**, c'est le téléphone ou la messagerie du patron qui s'ouvre ; sans bouton d'application, la barre porte « Appeler » ou « Écrire ». Un libellé long se coupe (`barrePouceClass`), complet en `title`.

| Sorte | Nature |
|---|---|
| `client` | « Question d'un client » (« Demande de nouvelle version » sans question) |
| `urgent`, `prets` | « Messages à faire partir » |
| `signe` | « Chantier signé » |
| `relu` | « Devis relu » |
| `mise_en_route` | « Feuille des entreprises » |
| `tri` | « Tri du jour » |
| `offre_gardee` | « Offre à préparer » |
| `suivi` | « Relance prévue » |
| `relances` | « Relances » |
| `brouillons` | « Lettres prêtes » |
| `questions` | « Questions prêtes » |
| `devis_pret` | « Devis prêt » |
| `sans_suite` | « Devis sans suite » |
| `part_non_envoyee` | « Devis groupé » |
| `documents` | « Documents » |

4. **« Répondu »** (`_accueil/handled-button.tsx`) : le patron a répondu au client hors de l'application. `markClientMessagesHandled` marque les messages ouverts du devis traités (`handled_at`, `handled_by`) ; rien n'est envoyé. **« Ne pas l'envoyer »** (`DismissButton`, même fichier, même mécanique) retire un devis prêt qui ne partira pas (une variante « (copie) », un devis abandonné) : `dismissReadyQuote` le classe « perdu » (devis prêt, jamais envoyé, ni gagné ni perdu seulement) ; il n'entre ni dans le Suivi ni dans les statistiques, et rouvre son suivi s'il est envoyé plus tard. Le bouton reste occupé jusqu'au plan rechargé ; la chose suivante monte (la carte repart neuve : `key={now.key}`), le focus va sur `#maintenant-titre` et une zone `aria-live="polite"` dit « Noté. Prochaine chose à faire : {titre}. » (« Noté. Journée bouclée. » quand plus rien n'attend).
5. **Ensuite** (`_accueil/geste-row.tsx`) : `Panel title="Ensuite" flush`, une ligne par chose à faire : `min-h-16 relative px-5 py-2.5`, la `Bande` de son ton à gauche (`tonBande(geste.tone)`). **Toute la ligne est un seul lien** (`pageHref(geste)`, sinon le lien du devis ; sans lien d'application, une ligne sans lien), avec `focus-visible:outline-offset-[-2px]`. Le titre en `font-medium`, sur toute la largeur : il ne se coupe plus à mi-nom. Une chose qui a un montant : le montant (`Montant size="m"`, à l'encre) à droite de la dernière ligne du titre (flottant, `float-right`), ou dessous s'il n'y tient pas ; son titre n'a pas de `line-clamp` (un titre rogné cacherait le montant), `TITLE_MAX` le borne à 70 caractères. Sans montant, le titre en `line-clamp-2`, et l'échéance (`Deadline`) à droite du détail ; avec un montant, pas d'échéance. Dessous, sur une ligne, le détail en `text-small text-muted line-clamp-1`, sur toute la largeur (le sigle en tête si la chose porte un devis, puis le mot qui distingue la ligne, sans répéter le sigle : « MS 2026-003 Signé le 31 oct. », « APS 2026-001 À chiffrer : 1 poste. ») : à côté du sigle (88 px) et d'un montant à six chiffres (136 px), le détail n'avait que 53 à 68 px au téléphone, et la date se coupait (« Gagné le… »). Plus de rond teinté, plus de boutons dans les lignes (« Répondu » et « Ne pas l'envoyer » restent sur « Maintenant » et sur la fiche du devis), plus de Mètre ; aucun bouton principal. Six lignes visibles, les suivantes dans un `<details>` sans JavaScript, « Et 3 autres choses à faire » (résumé de 44 px).
6. **En jeu** : `Stakes` (§ 5).
7. **Dernier chantier gagné** (`_accueil/last-win-card.tsx`), seulement pour une affaire gagnée depuis 14 jours (de l'entreprise choisie : ses devis, et les envois qui la concernent, règle « envoi ») : `Panel flush` dont toute la carte est un lien vers `/gagne/{devis|envoi}/{id}?depuis=accueil` (§ 13). La vue aérienne `SiteThumb zoom={18}` (`h-[120px] lg:h-40`) ; sans lieu, la **coupe** du devis en vignette (`Coupe variant="vignette"`, 120 px puis 160 px dès 1024 px, sur `bg-surface` dans un filet `line`, cadre un peu plus haut que la coupe pour que ses cotes ne touchent pas le filet), seulement à partir de 2 couches comptées ; sinon (envoi gagné, devis d'une seule couche) `LineIllustration` « sans-vue » de 120 × 90 sur une plaque `bg-surface-2`. Puis le client (ou le titre), le sceau et le nom court de l'entreprise, le montant **HT** (`<Montant size="m">`, jamais « CHF 0 ») et « Signé le 1er nov. » (signé en ligne : `win.signed`) ou « Noté gagné le 31 oct. ». Le montant passe sous le nom quand la carte est étroite (`@2xs:`).
8. **Cette semaine** (`_accueil/week-deadlines.tsx`) : composant serveur dans `<Suspense>` (squelette de 5 lignes statiques), qui attend la lecture de `buildAgendaEvents(today, today + 7)` lancée avant le plan (`loadWeekEvents`) : les deux lectures se font en même temps. Cinq échéances au plus, puis « Et 4 autres dans l'Agenda. » ; rendu de l'agenda : icône du type (`Partial<Record<AgendaEventType, LucideIcon>>`, `CalendarClock` par défaut, `HardHat` pour « Début des travaux »), titre sans le préfixe déjà dit par l'icône (« Fin d'enquête — », « Délai d'offre — », « Début des travaux — »), en casse de phrase s'il crie, `Deadline`, commune, entreprises avec leurs sceaux (`plan.marks`). Les délais d'offre d'un **lot d'un autre métier** (la règle de l'Agenda, `lotOwnership`) ne comptent pas dans les cinq lignes ; s'il y en a, une ligne `text-small text-muted` à la fin : « Et 2 délais d'offre d'un autre métier, dans l'Agenda. » (lien souligné « l'Agenda » vers `/agenda?depuis=accueil`, lien en ligne dans la phrase : seule cible de l'accueil sous 44 px) ; s'il n'y a que ceux-là, l'état vide dit « Aucune échéance de votre métier » (sinon « Aucune échéance », « Rien de prévu dans les 7 prochains jours. »). « Obligatoire » est un contour d'encre, comme dans l'Agenda. Les liens des lignes portent `depuis=accueil`. `Panel title="Cette semaine"` avec l'action « Voir l'agenda » ; au téléphone, replié dans un `<details>` « Cette semaine (7) », pour que les choses à faire restent devant. **Avec une entreprise choisie** (v3.5) : `loadWeekEvents` lit toujours toutes les échéances, en même temps que le plan ; `WeekDeadlines` reçoit l'entreprise et tire tout de `echeancesSemaine` (`src/agenda/ailleurs.ts`) : ses lignes (`filtrerEvenements`, la règle de l'Agenda : mêmes échéances que ses 7 premiers jours, lot jugé pour elle seule, sans les lots d'un autre métier pour elle), le nombre de délais d'un autre métier, et celles d'ailleurs sur les 7 jours (les lignes de « Toutes » qui ne sont pas des lignes ici ; un délai gardé pour l'entreprise mais d'un autre métier pour elle, alors qu'il est une ligne dans « Toutes », y est compté, « aujourd'hui » compris, et retiré de « Et n délais d'offre d'un autre métier » ; un délai replié en « Toutes » n'est jamais compté) et, s'il y en a, une dernière ligne `text-small text-muted` : « Ailleurs : n échéances cette semaine pour d'autres entreprises. » (« 1 échéance » au singulier ; « …, dont k aujourd'hui. » s'il y en a aujourd'hui, « aujourd'hui » en `text-danger font-medium` : la seule part rouge, comme toute échéance du jour). Vide pour l'entreprise mais pas pour les autres : l'état vide de la v3.4, puis cette ligne. Au téléphone, quand cette ligne porte un « aujourd'hui », elle ne reste pas dans le volet fermé : un cadre `rounded-panel` réunit le `<details>` et, sous son résumé, la ligne (volet ouvert, elle vient après « Voir l'Agenda ») ; sinon le volet reste celui de la v3.4.
9. **États particuliers**
   - Plus rien à faire, au moins une entreprise : « Journée bouclée » à la place de Maintenant (§ 13), sans barre du pouce ; avec une entreprise choisie, « Journée bouclée pour MS Charpente » (`journeeBoucleeTitre`), la rangée « Ailleurs » au-dessus : rien n'est caché.
   - Aucune entreprise : à la place de Maintenant, `EmptyState` « Ajoutez vos entreprises », « Leurs métiers et leurs cantons servent à trier les chantiers. », bouton principal « Ajouter une entreprise » ; En jeu et Cette semaine restent.
   - Plan impossible à calculer : l'en-tête reste, puis `Notice tone="danger"` « Le plan du jour n'a pas pu être calculé. Rechargez la page dans un instant. » ; la page ne plante pas.

**Critère du premier écran** (données du jour, avec l'avis de collecte, feuilles fermées) : les choses à faire entièrement au-dessus du haut de la barre du pouce (« Maintenant » compte pour une) sont **au moins 4** à 390 × 844 et **au moins 3** à 390 × 763 et à 375 × 728 (toutes s'il y en a moins), dans le tirage comme en Soleil. La barre du pouce est fixe dès le chargement (haut à 706, 625 et 590 px ; en Soleil 674, 593 et 558). Relevé du 5 nov., avec le montant de « Ensuite » à droite du titre, tirage puis Soleil : 5 et 4 à 390 × 844, 3 et 3 à 390 × 763 et à 393 × 759, 4 et 4 à 375 × 812, 3 et 3 à 375 × 728 (19 et 11 px de marge sous la troisième). Le montant qui passe sous un titre trop long coûte une ligne de 21 px (« … avec votre client ») : une chose à faire de moins à 390 × 763 et à 393 × 759 dans le tirage, le critère tient partout. **Avec une entreprise choisie** (v3.5), la rangée « Ailleurs » prend 52 px de l'en-tête : pour chacune des 5 entreprises, à 390 × 844, 390 × 763 et 375 × 728, toutes ses choses à faire restent entièrement au-dessus du haut de la barre du pouce, y compris une ligne d'« Ensuite » de 84 px (avec montant) ; la rangée mesure 44 px quel que soit son texte.

**Retiré de l'accueil** : « Nouvelles opportunités » et son filtre `?entreprise=` (la liste des projets les montre), « Sources » (panneau « Collecte » des Paramètres, ci-dessous), les lignes « À faire » (`buildTasks`, `TaskRow`, `SubRow`), « Prochaines échéances » (devenu « Cette semaine ») ; en v3.4, le rond teinté des choses à faire (`geste-icon.tsx`, supprimé) et les boutons des lignes de « Ensuite ».

#### Les choses à faire

Chaque chose à faire (`Geste`) a un titre à l'impératif (70 caractères au plus), une phrase de détail, un montant affiché (**toujours HT**), un bouton principal, parfois un secondaire, un **ton** (`Geste["tone"]`, la bande de sa ligne), une échéance (`due`, avec son `kind` : `action` pour une prochaine action du suivi, `fenetre` pour le reste ; et, pour une fenêtre, son libellé du passé `passe`, « Enquête close » ou « Délai d'offre passé », que `Deadline` écrit si la date est dépassée) et un libellé court pour l'alerte (« une question de client », « 2 devis signés à planifier », « 22 décisions de tri », « 3 relances à valider »). Un devis y est désigné par son sigle (`devisRef`, `sigleDevis`), écrit devant le détail dans « Ensuite » et sur sa propre ligne dans « Maintenant » (lien vers la fiche du devis, `devisHref`) : le détail ne le répète pas et commence par le mot qui distingue la ligne (« Signé hier. », « À chiffrer : 1 poste. »). Les phrases qui le portent en propre (« Question sur le devis MS 2026-002, hier à 14 h 05. », « Action prévue pour le devis MS 2026-002 ») le perdent dans « Ensuite » ; l'alerte d'une seule chose à faire le remet devant (« Devis MS 2026-001. Gagné le 30 oct. »). Une seule ligne par devis ou par envoi : la première règle vérifiée l'emporte (`day_gestures`), et un envoi d'offre s'efface devant un devis du même projet qui a la même chose à faire.

**Classement** (`orderGestures`) : d'abord la sorte, dans l'ordre du tableau (`GESTE_ORDER`, `questions` juste après `brouillons`) ; dans une même sorte, le retard d'abord, puis le montant HT décroissant, puis l'échéance la plus proche, puis l'événement le plus récent.

| Sorte | Quand | Titre et détail | Bouton principal | Ton |
|---|---|---|---|---|
| `client` | question d'un client encore ouverte | « Répondez à {client} » ; « « {90 premiers caractères} » Question sur le devis MS 2026-002, hier à 18 h 04. » ou « 3 messages sur le devis MS 2026-002, le dernier … » | « Appeler », « Écrire » ou « Ouvrir le devis », puis « Répondu » | `neutre` (sa place est en tête de la file) |
| `client` | demande de nouvelle version | « Préparez une nouvelle version pour {client} » ; « Le lien du devis MS 2026-002 n'était plus valable, … » | « Ouvrir le devis » | `neutre` |
| `urgent` | messages communs prêts dont la fenêtre ferme aujourd'hui ou demain | « Postez 2 lettres avant demain » ou « Faites partir 3 messages communs » ; « Le premier ferme demain (fin d'enquête). », puis « 1 à compléter avant l'envoi. » s'il y a des messages troués | « Ouvrir le courrier » (`/tri/courrier`) quand toutes les lettres attendent au courrier, sinon « Ouvrir les messages » (`/tri#prets`) | `jour` si la première fenêtre ferme aujourd'hui, `bientot` de 1 à 7 jours, sinon `neutre` |
| `signe` | devis gagné depuis 60 jours au plus, sans date de début | « Fixez le début des travaux avec {client} » ; « Signé hier. » (signé en ligne) ou « Gagné le 31 oct. » (noté gagné), le sigle écrit devant ; le HT accepté | « Fixer le début » (`/gagne/devis/{id}?depuis=accueil`) | `gagne` |
| `signe` | envoi d'offre gagné, sans date de début | « Fixez le début des travaux : {projet} » ; « Affaire notée gagnée … » | « Fixer le début » (`/gagne/envoi/{id}?depuis=accueil`) | `gagne` |
| `relu` | devis relu par le client depuis 48 heures, sans réponse | « Rappelez {client} » (téléphone connu), sinon « Relancez {client} » ; « Relu hier à 14 h 05 (3e consultation). » (« 1re consultation »), le sigle écrit devant | « Appeler », « Écrire » ou « Ouvrir le devis » | `neutre` |
| `mise_en_route` | entreprise active à laquelle manque un des 4 champs de la feuille (`manquesFiche` ; leur nombre est `companies_sheet_incomplete`) | « Remplissez la fiche de {nom} » (une seule) ou « Remplissez la feuille des 5 entreprises » ; « Vos réponses rempliront 11 trous dans 4 lettres. » (`phraseFeuille`) s'il y a des trous de fiche, sinon « Il manque {manquesTexte} : vos lettres auraient des trous. » | « Remplir la feuille » (`/entreprises/feuille?depuis=accueil` ; une seule : `?entreprise={id}&depuis=accueil`). Avec une entreprise choisie, la ligne ne regarde qu'elle (« Remplissez la fiche de MS Charpente et Couverture », `?entreprise={id}&depuis=accueil`) | `trous` s'il y a des trous de fiche, sinon `neutre` |
| `tri` | décisions de tri qui restent (`triageAViser(…).total` > 0) | « Tri : 22 décisions, dont 2 liasses » (la fin seulement s'il y a des liasses à viser) ; « Tri : 2 liasses à viser » quand il ne reste plus de carte (« dont » annoncerait une partie) ; « 39 ont fermé hier sans décision. » (« 1 a fermé hier sans décision. ») s'il y en a ; le Mètre | « Ouvrir le Tri » (`/tri`) | `jour` si un chantier du jour ferme aujourd'hui (`triage_closing_today` > 0), sinon `bientot` |
| `prets` | messages communs prêts, sans urgence | « Postez 2 lettres » ou « Faites partir 3 messages communs » ; « Le premier ferme jeudi (délai d'offre). » | comme `urgent` | comme `urgent` |
| `offre_gardee` | appel d'offres gardé au Tri, délai à venir, sans offre partie, sans devis sur plans envoyé pour ce projet ni brouillon qui peut partir | « Préparez l'offre : {projet} » (`displayHeading`, la casse corrigée, 70 caractères en tout) ; « Gardé au tri hier à 8 h 10. » (« … Brouillon commencé, à compléter. ») ; `Deadline` « Délai d'offre » | « Préparer l'offre » (`/projets/{id}?depuis=accueil#offres`), ou « Ouvrir le brouillon » si un brouillon est commencé | `jour` le jour du délai, `bientot` de 1 à 7 jours, sinon `neutre` |
| `suivi` | prochaine action du suivi arrivée | « Relancez {client} » (« Action prévue pour le devis MS 2026-002 ») ou « Faites le point : {projet} » (« Action prévue pour {entreprise}. ») ; `Deadline` « Prochaine action » (`kind="action"` : passée, « En retard ») | contact, ou « Ouvrir le suivi » | `jour` aujourd'hui ou en retard, `bientot` de 1 à 7 jours, sinon `neutre` |
| `relances` | relances à valider | « Validez 3 relances » ; « Envois restés sans réponse et permis délivrés. Rien ne part sans votre accord. » | « Relire les relances » | `neutre` |
| `brouillons` | lettres prêtes (`drafts_letters_ready`) | « Relisez 2 lettres prêtes à partir » ; « Aucun trou. » (une lettre prête d'offre n'exige pas de destinataire) | « Relire » (`/a-valider?vue=lettres`) | `neutre` |
| `questions` | offres dont seules les questions sont prêtes (`drafts_questions_ready`) | « Envoyez les questions de 4 offres » ; « Les questions ont leur propre délai sur simap. » | « Voir les questions » (`/a-valider?vue=questions`) | `neutre` |
| `devis_pret` | devis prêt (lu par l'IA ou saisi), jamais envoyé, ni gagné ni perdu, préparé ou modifié depuis 60 jours, dont aucune autre part du groupe n'est jamais partie | « Envoyez le devis de {client} » ; « À chiffrer : 1 poste. Prêt, pas encore envoyé. » (« Prêt, pas encore envoyé. » quand tout a son prix), le sigle écrit devant ; montant : le total HT | « Ouvrir le devis », puis « Ne pas l'envoyer » | `verifier` s'il manque un prix, sinon `neutre` |
| `sans_suite` | devis envoyé à l'étape « Devis », sans prochaine action | « Donnez une suite au devis de {client} » ; « Envoyé le 26 octobre à 15 h 10, sans prochaine action ni e-mail du client. » | « Ouvrir le suivi » (`/suivi?devis={id}` : la feuille du devis s'ouvre), puis « Ouvrir le devis » | `verifier` |
| `part_non_envoyee` | part d'un devis groupé jamais envoyée, les autres parties | « Envoyez la part FS Plâtrerie du devis groupé » ; « Les autres parts sont parties … » | « Ouvrir le devis » | `verifier` |
| `documents` | attestations expirées ou à renouveler dans les 30 jours | « Renouvelez 2 documents » ; « Attestations expirées ou qui expirent dans les 30 jours. » | « Voir les documents » | `sorti` si un document est expiré, sinon `bientot` |

- **Tons et bandes** (`tonBande`, `src/today/rules.ts`) : `jour` et `trous` → bande rouge pleine ; `bientot` → bande fine d'encre ; `verifier` → tireté `accent` ; `gagne` → vert ; `sorti` → biffure ; `neutre` → aucune bande. La règle du rouge (§ 1) s'y lit : une question de client, un devis relu ou un document qui expire ne sont jamais rouges ; sur l'écran du 2 nov., seules les lignes du Tri (21 chantiers ferment aujourd'hui) et de la feuille (11 trous) portent une bande rouge ; le 3 nov., aucun chantier du jour ne fermant le jour même, la ligne du Tri est à l'encre fine et la feuille seule est rouge.
- `{client}` : le nom du client saisi sur le devis, sinon « votre client » ; l'adresse d'envoi ne sert qu'au lien « Écrire ».
- Boutons de contact, dans cet ordre : « Appeler » (`tel:`, téléphone du dernier message, sinon « Téléphone du client » du devis), sinon « Écrire » (`mailto:` à l'e-mail du client ou à l'adresse d'envoi, objet « Votre devis n° … »), sinon « Ouvrir le devis » ; « Ouvrir le devis » vient alors en secondaire. Les liens vers un devis et vers « Chantier signé » portent `?depuis=accueil`.
- La chose « tri » disparaît quand `triageAViser(…).total` vaut 0 : liasses visées et lot de 20 cartes fini (`TRI_BATCH`, défini une seule fois dans `src/triage/config.ts`).
- `gestureCount` (le titre de l'accueil, pour la portée du choix ; le badge de l'icône, pour toutes les entreprises) compte les choses groupées une fois chacune : messages communs prêts sans trou, la feuille des entreprises, le Tri, les relances, les lettres prêtes, les questions prêtes, les documents.
- Montant d'un devis accepté : son HT accepté (`accepted_net`), même si le montant du suivi a changé ; jamais le TTC à l'accueil. La part jamais envoyée d'un groupe dont la seule part envoyée a été refusée n'apparaît nulle part, ni en « part non envoyée » ni en « devis prêt ».
- **L'alerte du matin** (`src/push/send.ts`, `planAlert`), calculée pour toutes les entreprises (par équipe, sans cookie, quel que soit le choix des appareils), reprend les titres et les libellés courts (« Tri : 22 décisions, dont 2 liasses », « Relisez 2 lettres prêtes à partir », « Puis : 4 offres aux questions prêtes… »).

Dates relatives (`src/lib/format.ts`) : `relativeDay(jour)` → « Aujourd'hui », « Hier », « Mercredi 28 octobre » (titres de groupe) ; `relativeDateTime(instant)` → « aujourd'hui à 6 h 02 », « hier à 15 h 10 », « le 26 octobre à 15 h 10 », « le 1er novembre à 9 h 05 ». Préférez-les aux dates brutes quand l'ancienneté compte.

### Paramètres

Description de la page : « Réglages de l'équipe, de la collecte et de cet appareil. ».

- **Je travaille pour** (v3.5) : le premier panneau de la grille, en pleine largeur (`xl:col-span-12`), juste avant « Affichage » : la même description (« Réglage de cet appareil : il ne change rien sur les autres téléphones et ordinateurs de l'équipe. »), puis `EntrepriseChoixListe` (§ 6), son titre de groupe masqué à l'œil comme celui d'Affichage.
- **Affichage** : juste après « Je travaille pour », avant « Récapitulatif du matin » : « Réglage de cet appareil : il ne change rien sur les autres téléphones et ordinateurs de l'équipe. », puis `AffichageChoix` (§ 6).
- **Alertes sur cet appareil** : sa description se termine par « L'alerte du matin compte toutes les entreprises, quel que soit le choix de l'appareil. ».
- **Collecte** : l'ancien panneau « Sources » de l'accueil, dans `parametres/sources-panel.tsx` : `Panel id="collecte" title="Collecte"`, en pleine largeur sous les autres panneaux, description « {n} projets au total, collectés chaque matin. », et « Lancer la collecte » (`CollectButton size="sm"`, secondaire) dans son en-tête. Les sources dans le même état sont résumées sur une ligne (point d'état et mots : « Collecté aujourd'hui à 6 h 02 », « Pas de collecte ce matin, dernière hier à 15 h 10 », marqué « à vérifier » après 8 h, « Échec de la collecte »), les autres ont chacune leur ligne, et « Voir le détail par source » déplie la liste complète. L'accueil y renvoie (`/parametres#collecte`) quand la collecte est en retard.

## 8. Mouvement et accessibilité

- **Jetons** (`globals.css`) : un seul easing, `--ease-outil` (`cubic-bezier(0.2, 0, 0, 1)`), et deux durées, `--duree-cran` (120 ms) et `--duree-zoom` (240 ms). Menus, palette et feuilles gardent leurs ~150 ms.
- **Seuls mouvements permis**, en plus de ce que l'utilisateur ouvre (menu, palette, feuille) et du glissement de la carte du Tri (§ 11) :
  - la **révélation** des pages qui ont un squelette propre (Tri, À valider, Suivi, Chantier signé ; l'accueil entre seul) : le squelette sort et le contenu entre **en opacité seule, 120 ms, sans délai** (`Revele`, `SqueletteSortie`, § 5) ; rien n'attend un ornement dans un outil ouvert vingt fois par matin (critère : au plus 150 ms de plus que l'échange sec de v3.2 ; mesuré à l'intégration sur Tri, À valider et Suivi : 138 à 152 ms du début à la fin de la transition). Le reste de la page change d'un coup (`::view-transition-old(root)` masqué, pas de fondu de 250 ms du navigateur), et la barre d'onglets (`viewTransitionName: "barre-onglets"`) reste fixe au-dessus du contenu qui entre ;
  - le **point du chargement** d'un lien du menu, qui glisse sur son trait de cote (`animate-point-cote`, § 6) ;
  - au Tri seulement, le **cran du Mètre** (la case qui vient d'être remplie, 120 ms en 3 pas, `Metre cranIndex`) et une **vibration de 8 ms** aux trois décisions (`navigator.vibrate?.(8)`, dans un `try`, sans réglage ; rien sur iPhone, qui ne vibre pas).
- **Affichage et Soleil changent d'un coup** : l'état optimiste de la coque (§ 6) applique le nouveau mode dans l'image qui suit l'appui, sans fondu ni éclair au rechargement.
- **Le choix de l'entreprise** (v3.5) : le sceau et le choix coché changent dans l'image qui suit l'appui (optimiste, § 6) ; pendant que la page se redessine, `<main>` passe à 60 % d'opacité (`transition-opacity`, la durée par défaut de Tailwind ; instantané avec `motion-reduce:transition-none`), puis revient à 100 % quand la page arrive. Rien ne glisse, rien n'est démonté : ce n'est pas une animation d'entrée, c'est un état d'attente.
- **Jamais** : paire d'objets entre pages (pas de `name` sur une `ViewTransition`), ressort, flou, animation d'entrée hors révélation, effet de soulèvement au survol, pulsation, célébration animée, confetti (§ 13), réglage « Retour au toucher ».
- **Réduction des animations** (`prefers-reduced-motion`) : tout est instantané, règles déjà posées dans `globals.css` (transitions de vue à 0 s, point du chargement immobile au milieu, pas de cran). Toujours `motion-reduce:animate-none` sur une autre animation.
- Ce qui attend reste immobile : squelettes statiques, sans pulsation ; mètre de l'accueil sans mouvement.
- Quand une action fait disparaître ce qu'on regardait (« Répondu », date de début enregistrée, décision du Tri, visa d'une liasse), le focus va au titre ou à l'avis suivant (`tabIndex={-1}`) et une zone `aria-live="polite"` dit ce qui s'est passé (« Noté. Prochaine chose à faire : … », « Date enregistrée. », le message de la barre du pouce).
- **Le message de retour** (`src/kit/message.tsx`, règle 5, depuis le 17.11.2026 : le patron travaille au téléphone, souvent d'une main) : un message qui porte une action (« Annuler », « Réessayer ») reste **au moins 10 s**, puis part au **premier appui ailleurs**, **30 s au plus** (ou la durée plus longue que l'écran donne) ; un appui ailleurs pendant les 10 premières secondes le fait partir à 10 s. L'appui compte à la fin du clic, hors de la bande : rien ne bouge sous le doigt. Un message sans action reste 3,6 s. Il attend toujours sous le pointeur ou le focus (10 s au plus) et sous un panneau qui en dépend ; zone `aria-live="polite"`, entrée sans mouvement avec `prefers-reduced-motion`. Le tour guidé garde sa règle : jusqu'au geste suivant (§ 17).
- Focus visible partout : anneau `accent` de 2 px, décalage 2 px (déjà global via `:focus-visible`). Ne jamais mettre `outline-none` sans remplacement.
- Cibles tactiles : 44 px au doigt (`pointer: coarse` : boutons, champs, onglets de filtre, pastilles d'état du registre, éléments de menu, liens de retour et d'en-tête de panneau du kit), 48 px pour le bouton principal moyen, 64 px dans la barre du pouce (88 px pour le principal en Soleil), 52 px pour un interrupteur d'entreprise du Tri ; 40 px à la souris (§ 10). Liens prescrits à 44 px : « Plan publié », « Remplir », « Compléter la fiche », « Remplir la feuille », « Voir les sources » et le lien de la marque. Seuls les liens en ligne dans un paragraphe y échappent (relevé du 3 nov. sur le Tri, l'accueil, À valider et la fiche de Crissier : le seul est « l'Agenda » de « Cette semaine »). Une case à cocher garde ses 16 px : c'est son libellé qui fait la cible de 44 px (« Même signataire pour les 5 », « Soleil »).
- `aria-current="page"` sur la navigation active (fait par le shell, `FilterTabs` et les pastilles d'état du registre) ; l'onglet d'origine allumé ne l'a pas (§ 6) ; `aria-current="true"` sur la case active d'un cartouche ; `aria-pressed` sur un interrupteur d'entreprise du Tri et le bouton Soleil (« Retirer » et « Remettre » d'une liasse changent de libellé : pas d'`aria-pressed`, qui se lirait à l'envers). Un libellé pour chaque champ (`Field`). Groupes de choix (feuilles du Suivi, de l'envoi du devis, du début des travaux) : vrais `<input type="radio">` visuellement masqués dans un `<fieldset>` avec sa `<legend>`, l'anneau de focus sur la carte ; « Affichage » et la feuille « Je travaille pour » sont des `radiogroup` ; le menu du sélecteur d'entreprise, des `menuitemradio` avec `aria-checked`. Après un choix d'entreprise, une zone `aria-live="polite"` dit « Vous travaillez pour MS Charpente. » (§ 6).
- Contraste AA dans tous les modes (tirage, nuit, Soleil, contraste accru) : texte courant en `fg`/`fg-2`/`muted`, jamais en `faint`. Encre sur papier 16,76:1 ; `on-ink` sur `ink` la nuit 11,73:1 ; bord des champs 3,14:1 et indicateur d'attente du menu ≥ 3:1 contre leur fond (WCAG 1.4.11). Aucun sens ne passe par la seule couleur : chaque couleur a sa forme (§ 1).

## 9. Interdits

Ils datent l'interface ou font « modèle tout fait » :

- surtitre au-dessus d'un titre (« Vue d'ensemble », « Brouillons »…) — un titre et une phrase suffisent ;
- libellés en MAJUSCULES ou très espacés (`uppercase`, `tracking-wider`) ;
- informations jointes par des points médians (« Lausanne · VD · CAMAC ») — utilisez `Meta` ;
- « → » ou « ← » ajoutés au texte d'un lien ou d'un bouton — utilisez une icône lucide si besoin (`ChevronLeft` pour un retour) ;
- police à chasse fixe pour de petites données (codes CFC, numéros) — `tabular-nums` suffit ; le mono reste permis pour une adresse à copier (URL d'abonnement) ;
- cartes bordées identiques pour tout, grilles de petites cartes ;
- ombres grises sous chaque carte (`shadow-*` au repos) ;
- dégradés décoratifs, lueurs, `backdrop-blur` hors des barres fixes ;
- `rounded-2xl`/`rounded-lg` au hasard : `rounded-panel`, `rounded-row`, `rounded-control` ;
- `text-white` sur un fond coloré (illisible la nuit) : `text-on-solid` / `text-on-signal` ;
- voile, dégradé ou texte posé sur une image (vue aérienne, photo d'ambiance) : une pastille sur son propre fond, comme « © swisstopo » ;
- montant estimé présenté comme réel, montant isolé sans « HT » ou « TTC », autre formateur que `formatChf` ;
- un montant recalculé pour un devis accepté (« 18'980.26 » au lieu de « 18'980.25 »), ou un montant modifiable après la signature ;
- `toLocaleString` pour un nombre à l'écran (`formatCount`, `formatRate`) ; « 75% » sans espace ;
- « 01.11.2026 » ou « 1 nov. » à l'écran (`shortDate`, `longDate`) ;
- `Building2` ou une autre icône à côté du nom d'une entreprise : son sceau (`MetaItem kind="company"` avec ses `marks`) ;
- un bouton désactivé au repos dans À valider (brouillons et relances) : on dit ce qui manque, et le geste mène au champ ;
- un cartouche dont les cases ne filtrent rien et ne portent pas l'objet de la page ;
- une coupe d'une seule couche, une assise d'une seule pierre, un dessin qui ne porte pas un nombre vrai ;
- un appel à un service extérieur pendant le rendu d'une page (§ 14) ; la tuile cadastrale colorée ;
- Yzox côté client : ni marque, ni bleu, ni nom dans l'onglet (§ 12) ;
- confettis, célébrations animées, « Bravo ! ».

Et, depuis la Mise en couleur (v3.4) :

- le jaune (`sorti`) sans son liseré d'encre ni sa biffure (`bg-sorti` va toujours avec `ring-1 ring-inset ring-on-sorti`, ou c'est un `biffure`) ; le jaune comme couleur de texte ;
- un lien de pièce (`text-accent`) sans soulignement ; un souligné rouge (le souligné dit « pièce » ; un trou se marque par un lavis) ;
- un montant teint (`text-signal`, `text-success`, `text-danger` ou `text-warning` sur un `Montant`) ;
- le rouge sur le gagné, le gardé, un état « prêt », un chargement, « Maintenant » ou « Obligatoire » ; le rouge pour une échéance qui n'est pas aujourd'hui (de demain à J-7 : l'encre) ;
- un lavis seul, sans mot ;
- `text-on-signal` sur `bg-signal-soft` ;
- `text-warning`, `bg-warning-soft`, `bg-warning` ou `marker:text-warning` hors de `src/components/ui` : `Notice`, `Badge`, `a-verifier` ou `Bande ton="verifier"` ;
- l'accent (l'héliographie) pour un bouton principal ou un élément actif : l'encre ;
- une variante `dark:` dans la coque (`src/app/(app)`, `src/components`) ;
- `variant="success"` ;
- deux boutons principaux dans une zone (une barre du pouce est une zone ; « Ensuite » n'en a aucun ; au téléphone, l'accueil n'a que celui de sa barre du pouce). Un interrupteur allumé à l'encre (`aria-pressed` : le bouton Soleil, un interrupteur d'entreprise coché) est un état, pas un bouton principal : il ne compte pas. Relevé du 3 nov. : aucune zone à deux principaux sur 24 pages, à 390 et 1280 px, dans le tirage, la nuit et Soleil ;
- un chiffre de maquette qui n'est pas lu dans une fonction SQL (le compteur du Tri, les trous, les liasses : tous lus en base) ;
- une couleur écrite en dur dans `src/app/(app)` ou `src/components` (seules exceptions : l'encre par défaut de la vitrine, `DEFAULT_INK` de `vitrine-mark-form.tsx`, et les trois fonds de la barre d'état de `shell/affichage.ts` et de son test, #FAFAFC, #0E0F13 et #FFFFFF : une balise `meta` ne lit pas une variable CSS), ou un `linear-gradient` nouveau ;
- une barre fixe sous un champ qu'on remplit champ après champ (le clavier de l'iPhone la cache) ;
- les mots retirés de la v3.3 : « On y va » et « On répond » (« Garder », partout), « Reporter » (« Plus tard »), « Offres à rendre » et « Remise des offres » (« Délai d'offre »), « Ferme aujourd'hui » seul (« Fin d'enquête aujourd'hui »), « Dépassé » (« Enquête close le … », « Délai d'offre passé le … »), « après l'enquête » (« après la fin d'enquête ») ;
- en Soleil, compter sur la couleur pour distinguer un bouton secondaire d'un bouton `danger` : ils ont la même encre, seuls l'icône et le mot les distinguent.

Et, depuis « Pour quelle entreprise » (v3.5) :

- une couleur d'entreprise : ni `brand_color`, ni teinte, ni couleur de métier pour dire l'entreprise choisie ; son sceau et le cadre d'encre suffisent (la couleur de l'entreprise ne sert que dans `.vitrine`) ;
- un état actif rond à côté de l'avatar du compte : le bouton d'entreprise et son cadre sont carrés (`rounded-control`), comme le sceau ;
- le rouge pour dire le filtre (ce n'est ni un jour, ni un compteur, ni un trou, ni une erreur) ; seul le mot « aujourd'hui » d'une ligne « Ailleurs » est rouge ;
- une bande « Pour MS Charpente » sous la barre du haut : le Tri et l'accueil n'ont pas un pixel à donner, le choix se dit dans la barre qui existe déjà ;
- lire le cookie `yzox-entreprise` ailleurs que dans `src/companies/choix-serveur.ts`, ou écrire son nom ailleurs que dans `src/companies/choix.ts` ; une page qui lit l'entreprise d'ailleurs que de `getChoix()` (pour Projets, la Carte et le Suivi, de `entrepriseAffichee`) ; seules exceptions, pour ne pas attendre la lecture des entreprises : `getDayCounts()` et les lectures du Tri, du courrier, d'À valider et de Projets partent sur `getEntrepriseAppareil()` en même temps que `getChoix()`, et ces pages relisent avec l'entreprise validée si les deux diffèrent (cookie périmé, rare) ;
- écrire `entreprise=<id>` dans un lien de liste (onglets, filtres, pagination, recherche, communes) : seul `entreprise=toutes` est permis, et seulement pour la palette, la Carte autour d'un chantier et « Voir toutes les entreprises » ;
- retirer `?entreprise=` de l'adresse ailleurs que sur Projets, la Carte et le Suivi (sur `/entreprises/feuille`, c'est l'objet de la page) ;
- un onglet ou un champ « Filtrer par entreprise » dans une page : le choix est dans la coque ;
- « Ailleurs » calculé par différence de `gestureCount` (il cache des groupes et peut devenir négatif) : clé par clé, `ailleursDe` ; « rien ne vous attend » à propos d'ailleurs ;
- un état local de données de page sans le choix dans sa clé (le lot du Tri) ;
- plus de 100 identifiants dans un `.in()` (« 414 URI too long ») ; une lecture en série de plus pour filtrer (seule exception écrite : le score au Tri filtré) ;
- un nombre filtré recalculé en TypeScript sur une liste lue, à la place de la fonction SQL qui le compte pour la portée.

Les interdits qui se lisent dans le code sont des tests : `src/garde-fous.test.ts` (les mots retirés, aucun `dark:` dans la coque, aucun `variant="success"`, le jaune toujours cerclé ou biffé, le lavis rouge réservé aux trous, `TRI_BATCH` défini une fois, aucun `warning` brut hors du kit, aucun montant teint, les tons de l'accueil, aucun principal dans « Ensuite », la coque sans le kit figé de la vitrine, le rouge plein dans les seuls fichiers permis ; et, en v3.5, le nom du cookie écrit une fois, sa lecture par `choix-serveur.ts` seulement, ni onglets d'entreprise ni `entreprise=` dans les liens des listes, `p_company` passé aux fonctions du plan du jour, l'icône comptée pour toutes les entreprises, aucune couleur d'entreprise dans le choix, « Ailleurs » clé par clé, le choix dans la clé du lot du Tri), `src/components/ui/kit.test.ts` (§ 1) et `src/app/vitrine.test.ts` (§ 1). `pnpm test` les lance toujours ; `GARDE_FOUS=0 pnpm test` saute les garde-fous, le temps d'une construction à plusieurs mains en parallèle.

## 10. Téléphone

- Tester à 375 px, dans le tirage, la nuit et en Soleil : aucun défilement horizontal (`document.documentElement.scrollWidth === innerWidth`), feuilles ouvertes et message de la barre du pouce affiché compris (relevé du 3 nov. : 24 pages dans le tirage et en Soleil, avec la feuille des liasses, une liasse ouverte et « À vérifier » ; le message de la barre fait 48 px).
- **Au doigt** (`pointer: coarse`, jetons `--control-h` et `--control-h-primary`) : commandes et champs de 44 px, bouton principal moyen de 48 px, barre du pouce de 64 px ; à la souris, 40 px. Pas dans l'espace client (`.vitrine` garde 40 px et ses hauteurs fixées, § 1).
- **Hauteur utile = écran − zones de sécurité.** L'application s'installe en plein écran (`display: "standalone"`, `viewportFit: "cover"`) ; les zones de sécurité (`env(safe-area-inset-*)`) valent 0 dans Playwright. Toute mesure de hauteur au téléphone se fait donc aussi dans la hauteur utile réelle : **390 × 763** (iPhone 12 à 14 installé : 844 − 47 − 34), **393 × 759** (iPhone 15 et 16 : 852 − 59 − 34) et **375 × 728** (iPhone 12 et 13 mini : 812 − 50 − 34).
- **Barre d'onglets** : `--tab-bar-height` (56 px, 64 px en Soleil au doigt), 57 px avec son filet (65 en Soleil).
- **Barre du pouce** (`BarrePouce`, § 5) : fixe juste au-dessus de la barre d'onglets, de 81 px au doigt (filet, 8 + 64 + 8), 105 px en Soleil (principal de 88 px). Sa place est réservée en bas de `main` (`--barre-pouce-reserve` : 81 px sur une page qui en porte une sous 1024 px, 0 ailleurs). Son haut vaut la hauteur de la fenêtre moins la barre d'onglets et la barre du pouce : 706 px à 390 × 844, 625 à 390 × 763, 621 à 393 × 759, 590 à 375 × 728 ; en Soleil 674, 593, 589 et 558.
- **Clavier de l'iPhone** : il cache les barres fixées en bas. Un écran où l'on écrit champ après champ (« trou par trou ») met ses boutons sous le champ, dans le flux, et l'iPhone les fait défiler avec le champ au-dessus du clavier ; la feuille des entreprises garde sa barre, et Entrée y passe au champ suivant (`enterKeyHint="next"`) ; au dernier champ, « OK » (`enterKeyHint="done"`) ferme le clavier, qui cachait la barre, sans enregistrer. Le Tri n'a pas de champ dans la carte : sa barre n'est jamais masquée.
- Mesurer aussi au doigt, dans les hauteurs utiles : sur l'accueil, au moins 4 choses à faire au-dessus de la barre du pouce à 390 × 844, au moins 3 à 390 × 763 et à 375 × 728 ; sur le Tri, le titre, les interrupteurs et « Joindre » de chaque carte au-dessus de la barre (§ 11) ; sur la fiche du lieu, la barre de décision visible sans défiler ; dans l'espace client, le total TTC au-dessus de la barre d'actions (aussi à 375 × 812 ; pas garanti sur un écran plus court).
- **Barre du haut avec le choix d'entreprise** (v3.5) : à 375 × 812, dans le tirage et en Soleil, la marque n'est jamais tronquée et reste à 12 px au moins du bouton d'entreprise (16 px mesurés : marque de x = 20 à 159, bouton d'entreprise à x = 175 ; le groupe de droite y gagne 48 px, le carré de 44 et son écart) ; la barre garde sa hauteur au pixel et ses commandes leurs 44 px. Sous 375 px (320 px, iPhone en « Zoom »), elle ne tient plus : hors cadre, à reprendre plus tard.
- Pas de rangée de navigation qui défile : la barre d'onglets et la feuille « Plus » suffisent. Les pastilles d'état du registre passent à la ligne.
- Actions d'en-tête : deux par rangée à parts égales, une action seule en pleine largeur, jamais une pile de boutons pleine largeur (`headerActionsClass`, fait par `PageHeader` et `PageCartouche`). Filtres d'une longue liste dans une feuille (« Filtres »), avec une phrase de résumé. Dans une ligne de liste, les boutons passent sous le texte : `flex flex-col gap-3 sm:flex-row sm:items-center`.
- Tableaux larges : `overflow-x-auto` sur le conteneur du tableau seulement, ou passage en liste de lignes sous `sm`.
- Champs à 16 px (`inputClass` le fait), cibles ≥ 44 px au doigt ; rien de fixe en bas ne masque le contenu : la place de la barre du pouce est réservée.

## 11. Tri des chantiers (`/tri`)

L'écran du matin : les chantiers pertinents du jour, **une carte à la fois, qui tient dans un écran**, classés par fenêtre qui se ferme, joignabilité et ampleur (`src/triage/priority.ts`). Pour chacun, une décision : « Garder », « Écarter » ou « Plus tard ». Avant la pile, les **liasses** : des chantiers que la même règle décide, visés d'un seul geste.

### Données et compteur

- La page lit la vue `triage_classee` (la file du Tri avec la liasse de chaque chantier du jour, dans la même lecture) : les chantiers d'une liasse **à viser** (`autre_metier`, `sans_contact`) sortent de la pile et vont aux liasses ; ceux de la liasse `installateur` **restent dans la pile**, signalés « À vérifier » sur leur carte.
- **Lot du jour** : 20 cartes au plus (`TRI_BATCH`, défini une seule fois dans `src/triage/config.ts`) ; le reste attend en réserve, et une décision prise sur une carte de la réserve compte dans les 20. Le Mètre et le lot ne comptent que les décisions prises carte par carte (`triage_decided_cards_today`) : un visa de liasse n'y entre pas.
- **Compteur** (`triageAViser`, `src/triage/liasses.ts` ; aucun autre calcul permis) : les liasses à viser non vides, plus les cartes qui restent du lot de 20. Le 2 nov. : 176 chantiers du jour, 78 dans 2 liasses à viser (2 + 76), une pile de 98 (dont 13 installateurs), soit 2 + 20 = **22**. Un visa compte pour une décision, une carte pour une. La page lit `getDayCounts()` comme la pastille du menu : les deux disent le même nombre. Si ce décompte échoue, le Tri reste utilisable et s'en tient au lot affiché.
- `?carte=<uuid>[,<uuid>…]` : ces chantiers en tête de la pile, dans l'ordre (20 au plus ; un identifiant inconnu, décidé ou hors de la file est ignoré, sans message), même s'ils sont dans une liasse (ils en sont alors retirés pour ce rendu) ; puis la pile classée sans eux. `?reserve=1` : la réserve, comme avant.
- **Avec une entreprise choisie** (v3.5) : la file ne garde que ses chantiers (`triage_classee` dont `company_ids` la contient, `.contains`) : la pile, la réserve et les liasses ; le compteur, le Mètre, « 3 sur 20 », la ligne des liasses, « Continuer (n) » et la pastille disent ses nombres (`getDayCounts()`, déjà filtré) ; le Mètre compte les décisions du jour prises par toute l'équipe sur ses chantiers (une décision sur un chantier partagé compte dans le Mètre de chacune de ses entreprises). **L'ordre et « Pourquoi en tête » suivent son score** : « Très pertinent » (+10 points) n'est dit et compté que s'il est vrai pour elle (le 6 nov., 32 des 89 cartes de la pile de MS le disaient grâce à une autre entreprise) ; le bonus « n de vos entreprises » reste. C'est la seule lecture en série ajoutée par la v3.5 (le score 3 de l'entreprise, par paquets de 100 identifiants, mode filtré seulement). Un `?carte=` hors de sa file est ignoré, comme tout identifiant hors de la file lue. La lecture part sur `getEntrepriseAppareil()` sans attendre la lecture des entreprises, et se refait sans entreprise si `getChoix()` diffère (cookie périmé, rare).
- **Clé du lot** : le `Deck` a pour `key` `` `${data.reserve ? "reserve" : "jour"}-${choix?.id ?? "toutes"}` `` : un nouveau choix (sélecteur, sceau, palette, ou un autre onglet, prévenu par `localStorage`, § 6) ouvre un nouveau lot de l'entreprise, jamais un lot mélangé (le lot est un état local que `refresh()` ne remet pas à zéro). Le « Annuler » d'une décision prise juste avant se perd alors ; elle reste annulable depuis la fiche du chantier.

### Mise en page

Au téléphone, de haut en bas :
1. Une ligne de 30 px : h1 « Tri des chantiers » (`font-display text-page-sm`, 22 px sous 390 px de large, toujours sur une ligne et tronqué au besoin, `text-page` dès 1024 px ; titre d'onglet « Tri des chantiers — Yzox ») ; à droite, la pastille « À vérifier (2) » s'il y a des avis, puis « 3 sur 20 » (la place de la carte dans le lot, `text-small text-muted tabular-nums`).
2. À la première visite seulement (clé `yzox:tri-guide` absente de `localStorage`) : `Notice tone="neutral"` « Trois gestes : Garder (ou glissez à droite), Écarter (ou glissez à gauche), Plus tard. Rien ne part sans votre confirmation. » (sans les parenthèses à la souris : on n'y glisse pas) et « Compris » (bouton fantôme de 44 px), qui la ferme et pose la clé. Le guide ne passe jamais par la barre du pouce.
3. Le Mètre (cases de 12 px, sans graduations au téléphone), à 8 px.
4. La ligne des liasses (44 px), à 8 px ; absente sans liasse à viser ni installateur.
5. La carte, « Suivante » sous elle, et la barre du pouce, fixe. Plus bas, le plateau « Prêts à partir » et « Appels d'offres gardés » ; la pastille « {n} prêts à partir » de l'en-tête ne s'affiche plus au téléphone (`max-lg:hidden`). La phrase « 7 sur 20. Encore 13 pour finir les 20 du jour. » (`triProgressSentence`) n'est plus au Tri.

Ordinateur : grille `lg:grid-cols-12 lg:gap-8`, la carte à gauche, et dans la colonne de droite « À suivre » (les cartes suivantes en lignes, avec toutes les raisons de leur rang) et les deux panneaux ; la barre du pouce collée au bas de l'écran, avec les raccourcis en `<kbd>` (`text-micro`, filet) et `aria-keyshortcuts` sur les boutons.

`loading.tsx` reprend cette forme : ligne de 30 px, Mètre de 12 px, ligne de 44 px, puis la carte (bandeau de 36 px, rangée de 64 px, titre, une ligne, rangée d'interrupteurs de 52 px, une ligne).

### La carte (`tri/triage-card.tsx`)

`rounded-panel border border-line-strong bg-surface overflow-clip`, sans ombre. De haut en bas :

1. **Bandeau d'échéance**, 36 px (`h-9 px-4 flex items-center border-b border-line`) : la pastille seule, au mot complet, selon le lexique (§ 7). Enquête : « Fin d'enquête aujourd'hui » (`bg-signal text-on-signal`, avec l'horloge), « Fin d'enquête demain » et « Fin d'enquête dans 3 jours » (`bg-surface ring-1 ring-inset ring-ink text-fg`), « Fin d'enquête le 26 nov. » (texte `fg-2`, sans pastille), « Fin d'enquête non publiée » (`text-muted`). Appel d'offres : « Délai d'offre aujourd'hui, 11 h 30 », « Délai d'offre demain, 12 h » (l'heure le jour même et la veille seulement), « Délai d'offre dans 3 jours », « Délai d'offre le 12 nov. », « Délai d'offre non publié ». Le rouge ne marque que la fenêtre qui ferme aujourd'hui (21 cartes du jour sur 176 le 2 nov.).
2. **Cartouche** (`grid grid-cols-[64px_1fr] gap-3 px-4 py-2.5 border-b border-line`) : la vignette aérienne de 64 × 64 px (`SiteThumb`, `size-16 rounded-row`), qu'un appui ouvre en grand dans une `Dialog` (« Vue aérienne de {commune} », image de toute la largeur, « © swisstopo ») ; sans coordonnées, le repli de `SiteThumb`, inchangé. À droite, sur 3 lignes : « {commune}, {canton} » (`font-medium`, tronqué) ; le `Tag` du type et le n° de dossier (`text-small text-muted`, tronqué, complet en `title`) ; « Publié le 2 oct. » (« Déposé le 2 oct. » à Genève, `text-small text-muted`).
3. **Corps** (`p-4 space-y-2`) :
   - le titre, `h2` en lien vers la fiche (`/projets/{id}?depuis=tri`), `font-display text-[19px] leading-6 line-clamp-2` (le résumé de l'IA, sinon le titre du projet, en casse de phrase s'il crie : `displayHeading`) ;
   - « Pourquoi en tête : {raisons}. » (`text-small text-fg-2 line-clamp-1`), **sans la raison de fenêtre** (le bandeau la dit : `whyText(…, { sansFenetre: true })`), la première raison en minuscule ; absent s'il ne reste aucune raison. Les raisons de fenêtre suivent le lexique (« Fin d'enquête aujourd'hui », « Délai d'offre dans 3 jours »), jamais « Ferme » ;
   - les **interrupteurs d'entreprise**, sur **une seule rangée** de 1 à 5 (ci-dessous) ; sans entreprise, « Aucune entreprise active n'est concernée. » ;
   - **Joindre**, sur une ligne : l'icône du moyen (courriel, téléphone, boîte aux lettres, adjudicateur) et la phrase (`recipientPhrase`, `truncate`, complète en `title`) ; à Neuchâtel, quand le plan est publié, le lien souligné « Plan publié » à droite (vers la fiche, `#plans`, `inline-flex min-h-11 items-center`). Un appel d'offres sans adjudicateur : « Offre à préparer depuis la fiche du projet ».
4. Hors de la carte : l'adresse et la parcelle (sur la fiche), « Bureau contacté le … », « Brouillon déjà prêt pour … » et l'installateur (dans « À vérifier »), le lien « Voir la fiche du projet » (le titre est le lien), le `ScoreBadge` (le score est sur chaque interrupteur).

**Interrupteurs d'entreprise** : `div role="group" aria-label="Garder pour"` en `grid grid-flow-col auto-cols-fr gap-2` ; chaque interrupteur est un bouton `aria-pressed` de 52 px (`h-[52px] min-w-0 flex flex-col items-center justify-center gap-1 rounded-control px-1`) : les lettres du sceau (`mark.letters`, « FSC ») en 17 px sur 20, graisse 600, largeur 88 %, puis `ScoreBars forme="rangee"`. Coché : `bg-ink text-on-ink border border-ink` et `ScoreBars sur="encre"` ; décoché : `bg-surface text-fg-2 border-[length:var(--trait-champ)] border-line-strong` ; déjà contactée pour ce chantier : `disabled`, `opacity-50`, lu « , déjà contactée pour ce chantier ». Le nom complet est en `title` et lu ; le mot « Pour » n'est plus écrit (il reste lu par `aria-label`). À 375 px, 5 interrupteurs font 56 px de large : « APS » tient en 17 px. Avec une entreprise choisie (v3.5), la carte montre toujours **toutes** les entreprises concernées, cochées comme en v3.4 (celles qui n'ont pas déjà écrit) : l'entreprise choisie passe en premier, les autres dans l'ordre habituel. Garder pour elle seule sortirait le chantier du Tri des autres pour toujours et perdrait le message commun au nom de plusieurs ; décocher reste possible. Aucune phrase de plus sur la carte : la hauteur ne bouge pas.

**« Suivante »** : sous la carte (à 8 px), un bouton de 44 px **sans cadre** (`h-11 w-full flex items-center justify-between border-b border-dashed border-line px-1` : il ne décide rien) ; à gauche, « Suivante : {commune}, {canton}, {mot court} » (`suivanteParts` de `tri/triage-card.tsx`, mot court d'`echeanceCourte` : « Suivante : Neuchâtel, NE, aujourd'hui », « …, J-3 », « …, 12 nov. ») : seul le lieu se tronque, le mot court ne rétrécit jamais (c'est la raison d'être de la ligne) ; la phrase entière, au lexique (« Suivante : Neuchâtel, NE, fin d'enquête aujourd'hui »), est lue et en `title`. À droite « Voir » (`font-medium text-accent`). Relevé du 3 nov. sur 24 lignes parcourues, à 390 et à 375 px : le mot court toujours entier, un seul lieu coupé (Vuisternens-devant-Romont), 44 px de haut, sans défilement horizontal. Un appui envoie la carte courante en fin de lot et montre la suivante : aucune décision, aucun appel au serveur. Absent quand il ne reste qu'une carte ; atteignable au clavier.

### « À vérifier »

La pastille `Badge tone="warning"` « À vérifier (2) » de la ligne du titre (cible de 44 px : `-my-2.5 h-11` autour de la pastille) ouvre la `Sheet` « À vérifier ». Elle liste, dans cet ordre, ce qui concerne la carte courante puis l'écran, chaque ligne en `Notice tone="warning"` (`neutral` pour l'envoi) :
1. « L'auteur publié, Groupe E Connect SA, est peut-être l'installateur : vérifiez avant de garder. » (chantier de la liasse « Installateur déjà nommé ») ;
2. « Bureau contacté le 12 oct. » ;
3. « Brouillon déjà prêt pour FS Chauffage » ;
4. « Il manque {manquesTexte} de FS Chauffage : vos messages auraient des trous. » (`manquesFiche`) et le lien souligné « Remplir la feuille » (`/entreprises/feuille?depuis=tri`, 44 px) ;
5. « Vos e-mails s'ouvriront dans votre messagerie : l'envoi depuis l'application n'est pas configuré. » et « Configurer l'envoi » (une fois par session) ;
6. « Dernière collecte le 28 octobre : des chantiers récents manquent peut-être. »

Sans avis, pas de pastille.

### Les liasses (`tri/liasses-sheet.tsx`, `src/triage/liasses.ts`)

Une liasse réunit les chantiers du jour non décidés qu'une même règle décide (vue `triage_classee`, la première règle vérifiée l'emporte). Un chantier déjà travaillé (brouillon ouvert) n'entre dans aucune liasse : il va dans la pile. **Jamais de « Garder » en liasse** : garder demande de choisir des entreprises, carte par carte.

| | « Lot d'un autre métier » (`autre_metier`) | « Sans personne à joindre » (`sans_contact`) | « Installateur déjà nommé » (`installateur`) |
|---|---|---|---|
| Règle | « Appels d'offres dont les lots CFC officiels ne sont pas les vôtres. » (tous du groupe 2, aucun ne correspond à un métier des entreprises concernées) | « Enquêtes sans auteur, adresse, e-mail ni téléphone publiés. » | « L'auteur publié est une entreprise du bâtiment ou de l'énergie. » |
| Réponse proposée | « Écarter : pas notre métier. » | « Plus tard : au permis délivré, et au plus tard 60 jours après la fin d'enquête. » | « Pas de réponse proposée : ces chantiers sont dans la pile, à vérifier un par un. » |
| Bouton du visa | « Écarter les 2 » ; « Écarter le chantier » ; tous retirés : « Aucun chantier à viser », inactif | « Plus tard pour les 76 » ; « Plus tard pour ce chantier » ; idem | aucun |
| Annulable | « Annulable dans Projets, « Écartés ». » | « Annulable dans Projets, « Plus tard ». » | — |

- **La ligne** (bouton de 44 px, `min-h-11 w-full rounded-row border border-line bg-surface px-4`, sans cadre fort : ouvrir n'est pas décider) : « 2 liasses à viser (78 chantiers) et 20 cartes » (largeur 88 %, pour tenir sur une ligne à 375 px) et « Voir » ; elle porte `data-total` (le nombre de la pastille). Texte de `ligneLiasses` (`src/triage/liasses.ts`) : les nombres de la pastille ; quand `?carte=` a mis en tête de la pile des chantiers retirés d'un visa, ils sont dits à part, « 2 liasses à viser (78 chantiers, dont 3 retirés en tête de la pile) et 20 cartes » (« dont 1 retiré … » ; la ligne passe alors sur deux lignes à 390 px, `line-clamp-2`) ; plus de carte : « 2 liasses à viser (78 chantiers) ». Sans liasse à viser mais avec des installateurs : « 13 chantiers à vérifier : installateur déjà nommé » et « Voir ». Rien sinon.
- **Feuille des liasses** : « Liasses du lundi 2 novembre » ; « 176 chantiers du jour : 78 en 2 liasses à viser, 98 dans la pile. » (le 3 nov. : « 159 chantiers du jour : 78 en 2 liasses à viser, 81 dans la pile. », liasses de 75, 3 et 9 ; sans liasse à viser, « 159 chantiers du jour, tous dans la pile. ») ; une rangée de 64 px au moins par liasse, les liasses à viser d'abord (la plus grosse d'abord) : le nombre en `font-cote text-[20px] leading-[26px]`, le titre en `font-medium`, la règle et la réponse en `text-small text-muted`, « Ouvrir » (secondaire). La liasse des installateurs porte en plus `Badge tone="warning"` « À vérifier », dans l'utilitaire `a-verifier` (cadre tireté `accent` et lavis) au lieu du filet `line`.
- **Liasse ouverte** : son titre, le nom de la liasse et son nombre (« Lot d'un autre métier : 2 chantiers », « Sans personne à joindre : 76 chantiers », « Installateur déjà nommé : 13 chantiers ») et son aide (« Leurs lots CFC officiels ne sont pas les vôtres. Retirez ceux que vous voulez voir. », « Ces chantiers reviendront au permis délivré (Vaud), et au plus tard 60 jours après la fin d'enquête. Retirez ceux que vous voulez voir. », « L'auteur publié est peut-être l'installateur. Ouvrez chaque chantier pour décider. » ; pour un seul chantier, l'aide n'invite pas à le retirer : il ne resterait rien à viser) ; une ligne de 64 px par chantier, par fenêtre la plus proche puis par commune : « {commune}, {canton} » en `font-medium` ; le détail en `text-small text-muted` (« lot 221.1 », « lots 271, 285 » ; pour un installateur, le nom publié seul, `nomPublie` : sans l'adresse ni le reste de l'avis neuchâtelois) ; l'échéance (`Deadline`, « Délai d'offre passé » ou « Enquête close » au passé) et les sceaux de 20 px des entreprises (3 au plus, puis un `Tag` « +n » dont le nom lu dit les autres, « et 2 autres : FS Chauffage, APS Concept Carrelage », comme les lignes de Projets ; avec une entreprise choisie, la sienne en tête, `sceauxLigne` : en mode filtré, la liasse ne liste que ses chantiers, et une ligne de 4 entreprises ou plus ne cache plus son sceau. Les lignes de Projets gardent l'ordre de la vue) ; à droite, « Retirer » (fantôme), qui devient « Remettre » : une ligne retirée passe en `text-muted` avec « Retiré : il ira en tête de la pile. » (« Retiré. » quand tous le sont : rien n'est alors visé ni mis en tête). Pour les installateurs, « Voir » (`/tri?carte={id}`, lien souligné de 44 px) au lieu de « Retirer ». Au pied, la phrase « annulable », « Un chantier retiré et non décidé revient dans la liasse au prochain chargement du Tri. », puis `BarrePouce place="feuille"` avec le seul principal (« Écarter les 2 » ; inactif si tous sont retirés) ; pas de barre pour les installateurs.
- **Visa** (`decideLiasse`, fonction SQL `decide_liasse`) : une seule écriture atomique ; chaque chantier visé reçoit la même décision, le même visa (`triage_visas`) et son annulation, comme une carte. Une décision prise ensuite carte par carte sur l'un d'eux (`?carte=`, fiche du lieu) le sort du visa : `writeDecision` écrit `liasse` et `liasse_regle` à nul, et le déclencheur `project_triage_sort_du_visa` le fait pour tout code qui les ignore (une nouvelle heure de décision sans visa changé). « Annuler » cette décision rend celle d'avant, visa compris, telle que le serveur l'a enregistrée avec la décision (`undo`), jamais telle que le navigateur la renvoie : le chantier retrouve sa date de repli et reste hors du Mètre. Un report « sans personne à joindre » revient au permis délivré (Vaud) et au plus tard à sa date de repli, fin d'enquête + 60 jours (`dateRepli`), même fenêtre close. Succès : les feuilles se ferment, le message s'affiche dans la barre du pouce du Tri (« 2 chantiers écartés. », « 76 chantiers mis à plus tard. ») avec « Annuler » pendant 6 s (`undoLiasse`), et les retirés passent en tête de la pile (`/tri?carte=…`, devant ceux que l'adresse y mettait déjà, 20 au plus ; la réserve reste). Un visa déjà fait par un autre membre : « Rien n'a été visé : 2 déjà décidés ou sortis de la liasse. », sans « Annuler ». Erreur rendue par l'action (« Enregistrement impossible : réessayez. », « Liasse introuvable. ») : dans la barre de la feuille (`BarrePouceMessage tone="erreur"`), qui reste ouverte. Pas de `router.refresh()` après une réponse : le `revalidatePath` de l'action met l'écran à jour. **Réponse perdue** (réseau coupé pendant le visa, qui est atomique et a pu être écrit) : rien n'est affirmé ; les feuilles se ferment, la barre du Tri dit « Réseau coupé : le visa est peut-être enregistré. », sans « Annuler », et le Tri est relu (`router.refresh()`, la seule exception) : un visa écrit fait disparaître la liasse, sinon elle reste, prête à être visée, les retirés toujours retirés.
- Annuler une liasse plus tard : Projets, onglet « Écartés » ou « Plus tard », panneau du visa (§ 7).
- **Avec une entreprise choisie** (v3.5) : chaque liasse ne montre que les chantiers de l'entreprise, le bouton dit leur nombre (« Écarter les 5 », « Plus tard pour les 90 » pour MS le 6 nov.) et le visa (`decide_liasse`) ne reçoit que leurs identifiants ; ceux des autres entreprises restent dans leurs liasses. Dans une liasse ouverte à viser, sous l'aide, en `text-small text-fg-2` : « La décision vaut pour toutes les entreprises de ces chantiers. ». La règle de la liasse reste calculée sur toutes les entreprises concernées : « Lot d'un autre métier » veut dire qu'aucune n'a le métier du lot (le juger pour l'entreprise seule écarterait un chantier qu'une autre attend), « Sans personne à joindre » ne dépend pas de l'entreprise.
- Lot vide (tout est en liasse) : la carte de fin « Rien à trier pour l'instant » dit « Les {n} chantiers du jour sont dans les liasses. », avec la ligne des liasses au-dessus.

### Trois gestes, toujours ; le glissement n'est qu'un raccourci

- **La barre du pouce** (`BarrePouce place="page"`, sous « Suivante » dans le DOM) : « Écarter » (secondaire, `X`, raccourcis ← et E), « Plus tard » (secondaire, `Clock`, P), « Garder » (principal, `Check`, → et G), pour une enquête comme pour un appel d'offres. Au téléphone, fixe au-dessus de la barre d'onglets, **au même endroit pour toutes les cartes** ; à l'ordinateur, collée au bas de l'écran.
- « Garder » est inactif sans entreprise cochée ; le message de la barre dit alors « Choisissez au moins une entreprise. ».
- **Message de la barre** (une ligne, au-dessus des boutons), dans cet ordre : le retour d'une décision avec « Annuler » pendant 6 s (ou Z), par exemple « Écarté : trop loin. » ; sinon l'aide ; sinon rien. Le résultat d'un visa de liasse s'y affiche aussi. Il couvre le bas de la page pendant 6 s, jamais le titre de la carte.
- Le glissement de la carte (droite : Garder ; gauche : Écarter, qui ouvre les motifs) et le clavier (→ ou G, ← ou E, P, Z pour annuler, Entrée pour la fiche) ne font que **doubler** les boutons : aucune décision n'existe seulement au geste. Le clavier est ignoré dans un champ ou quand une feuille est ouverte.
- Chaque décision s'applique tout de suite (carte suivante), remplit la case du Mètre d'un cran (120 ms) et fait vibrer le téléphone 8 ms (`navigator.vibrate?.(8)` dans un `try`, sans réglage ; rien sur iPhone). Sans réseau, la carte revient avec « Pas de réseau : la décision n'a pas été enregistrée. ».
- **Gestes comptés** : Garder, 1 appui ; Écarter, 2 (la barre, le motif) ; Plus tard, 2.
- « Garder » fait rédiger un message commun : **rien ne part sans un second toucher explicite** dans le plateau « Prêts à partir » (e-mail, courrier ou appel).
- **Feuilles** : motifs (`tri/reason-sheet.tsx`) et report (`tri/snooze-sheet.tsx`, titre « Plus tard »), options pleine largeur de 64 px (`min-h-16`). La feuille de motif propose d'abord « Comme la précédente : trop loin » (le motif du dernier écartement du jour pris carte par carte) ; « Délai trop court » pour un appel d'offres seulement. Échap ferme sans choisir. La fiche du lieu reprend ces feuilles dans sa barre de décision (sans l'avis ci-dessous : une fiche n'est jamais filtrée).
- **Une décision vaut pour toutes les entreprises du chantier** (v3.5) : « Écarter » et « Plus tard » décident le chantier pour toutes (une décision par projet ; « Écarter » met aussi de côté les brouillons non envoyés et le message commun de toutes, et son motif sert au ciblage de toutes). Avec une entreprise choisie et une carte qui concerne d'autres entreprises (le cas courant : 55 des 89 cartes de MS le 6 nov.), les feuilles le disent **avant le geste** :
  - feuille de motif : en tête, `Notice` neutre (icône `Info`, texte `text-fg`) « La décision vaut pour toutes : FS Chauffage et FS Plâtrerie ne verront plus ce chantier dans leur Tri, et leurs éventuels brouillons dessus seront mis de côté. » (une seule autre : « … FS Chauffage ne verra plus ce chantier dans son Tri, et ses éventuels brouillons dessus seront mis de côté. ») ; puis, **en premier**, l'option qui n'écrit rien, « Le laisser aux autres entreprises », sous-ligne `text-small font-normal text-muted` « Rien n'est enregistré : il reste dans le Tri de chacune, le vôtre compris. » (la carte passe en fin de lot, comme « Suivante » ; elle revient le lendemain tant que personne ne décide) ; « Pas notre métier » s'y lit « Aucune de ces entreprises n'a ce métier » (même motif, même libellé au registre) ; le reste ne change pas. À 375 × 728, avec les cinq entreprises, l'avis et « Le laisser aux autres entreprises » se voient sans défiler, « Annuler » en faisant défiler la feuille ;
  - feuille de date : la même `Notice`, « La décision vaut pour toutes : FS Chauffage et FS Plâtrerie ne verront plus ce chantier dans leur Tri avant la date choisie. » ; une date qui tombe après la fin de la fenêtre, encore ouverte, porte la sous-ligne « Après la fin d'enquête du 12 nov. : il ne reviendra dans aucun Tri, le vôtre compris. » (`apresFenetre` : `triage_candidates` ne rend un « Plus tard » échu que fenêtre ouverte, permis délivré pour un report « au permis », ou visa « sans personne à joindre ») (« Après le délai d'offre du … : … » pour un appel d'offres ; la même phrase suit l'aide de « Choisir une date » quand la date saisie tombe après) ; elle reste choisissable ; une fenêtre déjà close (permis délivré, retour d'une liasse) n'en porte aucune. Sans entreprise choisie, ou pour une carte de la seule entreprise choisie, la feuille de la v3.4, sans avis ni sous-ligne ;
  - message de retour, quand la décision vaut pour 2 entreprises ou plus (cochées pour « Garder », concernées pour « Écarter » et « Plus tard ») : « Écarté : pas notre métier, pour 5 entreprises. », « Plus tard : le 13 novembre, pour 3 entreprises. », « Écarté pour 5 entreprises. » (motif « Autre »), « Gardé pour 5 entreprises : préparation du message. » (`pourEntreprises`, une ligne coupée à côté d'« Annuler » : le motif ou la date d'abord, le nombre à la fin, pour que la coupure tombe sur le nombre et non sur ce qui a été décidé ; « Gardé » n'a pas de motif à couper). À 375 px, il reste 221 px au texte : « pas notre métier », « trop loin », « le 13 novembre » et « au permis délivré » se lisent en entier ; seul « entreprise ou installateur déjà choisi », trop long même sans le nombre, reste coupé, comme en v3.4. Sinon, et sans entreprise choisie, les textes de la v3.4.
  Décider pour une seule entreprise (« Écarter pour MS seulement ») demanderait une décision par entreprise et par chantier : hors de la v3.5 ; « Le laisser aux autres entreprises » en est le palliatif.
- **Gestes comptés en mode filtré** : inchangés ; « Le laisser aux autres entreprises », 2 appuis (« Écarter », puis l'option).

### Critères de hauteur

Mesurés en parcourant les 20 cartes du lot par « Suivante », sans décider, guide fermé, à 390 × 844, 390 × 763, 393 × 759, 375 × 812 et 375 × 728, dans le tirage et en Soleil :
- **le haut de la barre du pouce est le même sur les 20 cartes** (écart de 0 px) : 706, 625, 621, 674 et 590 px ; en Soleil 674, 593, 589, 642 et 558 ;
- sans message, le bas du titre, des interrupteurs et de « Joindre » est au-dessus du haut de la barre, et celui de « Suivante » aussi à 390 × 844 et à 390 × 763 dans le tirage (relevé du 3 nov., sur les 20 cartes et dans les 5 fenêtres : titre ≤ 381 px, interrupteurs ≤ 469, « Joindre » ≤ 501, « Suivante » ≤ 570 ; « Suivante » ne passe sous la barre qu'en Soleil à 375 × 728) ;
- avec un message d'une ligne (49 px au plus), le titre, les interrupteurs et « Joindre » restent au-dessus du message, sauf au pire cas (375 × 728 en Soleil), où « Joindre » peut le dépasser de 4 px ;
- à 1280 × 800, « Joindre » est au-dessus de la barre collée ;
- cibles : interrupteurs de 52 px, « Suivante » et la ligne des liasses de 44 px, boutons de la barre de 64 px au doigt (88 et 64 en Soleil), « À vérifier » et « Plan publié » de 44 px ;
- pas de défilement horizontal à 375 px, avec la carte d'un appel d'offres du jour (le bandeau le plus long) et une carte de Genève.

### Fin du lot

Après la dernière carte : le dessin `termine.svg`, puis `EmptyState` « Les 20 du jour sont triés » quand le lot du jour est fini (« Le chantier du jour est trié » pour un seul), sinon « Tri terminé », avec « Aujourd'hui : 8 gardés, 9 écartés, 3 plus tard. » (« Aucune décision aujourd'hui. »). Bouton principal : « Voir les 3 messages » (`#prets` ; « Voir le message » pour un seul) si le plateau en contient, sinon « Voir la suite de la journée » (vers l'accueil) s'il reste d'autres choses à faire. « Continuer (n) » ou « Continuer avec la réserve (n) » passe alors en secondaire ; seul, il reste principal.

**Avec une entreprise choisie** (v3.5) : « Rien à trier pour l'instant » devient « Rien à trier pour {X} » (le titre de fin de lot ne change pas). Dans les deux, s'il reste des chantiers du jour pour d'autres entreprises, la phrase `text-small text-muted` « Ailleurs : n chantiers du jour pour d'autres entreprises. » (« 1 chantier du jour » ; n = `triage_due` de toutes moins le sien, 401 pour MS le 6 nov.) avant les actions, et `LienToutes` (« Toutes les entreprises », ghost : il ne compte pas comme principal) **après** les actions existantes. Les autres pièces du Tri suivent aussi le choix : le plateau « Prêts à partir » (messages communs qui la comptent), « Appels d'offres gardés » (décisions « Garder » qui la comptent) et le courrier (`/tri/courrier` : ses lettres seulement, « Imprimer » ne reçoit que leurs identifiants ; vide : « Aucune lettre à poster pour {X} »).

### Exception de mouvement

Seule exception au § 8 : **la carte suit le doigt**. Pointer Events, au toucher et au stylet seulement (à la souris, la carte reste sélectionnable et le guide ne parle pas de glisser), `touch-action: pan-y` (le défilement vertical reste libre), `translateX(dx)` et `rotate(dx/24 deg)`, étiquette au bord (« Garder » en `bg-ink text-on-ink`, à droite ; « Écarter » en `bg-surface-2 text-fg-2`, à gauche). La carte part au-delà de 35 % de la largeur, ou sur un lancer de plus de 0,5 px/ms et d'au moins 64 px ; sortie en 150 ms, sinon retour au centre. Avec `motion-reduce`, la carte ne bouge pas (seule l'étiquette paraît) et le changement de carte est instantané. Sur cet écran, seuls s'y ajoutent la révélation de la page (§ 8) et le cran du Mètre, avec la vibration ; la barre du pouce ne bouge pas pendant la révélation.

### Exception d'image

La vue aérienne swisstopo (`SiteThumb`) est la **seule image réelle** de l'application : sans voile, dégradé ni texte posé dessus, avec la mention « © swisstopo » ; seul filtre, l'atténuation de la nuit dans la coque (`brightness(0.85)`, § 1), jamais en Soleil ni dans l'espace client. Elle est permise sur la carte du Tri (vignette de 64 px, zoom 17, et sa vue en grand) et, au zoom 18 (la parcelle), sur la fiche du lieu, à côté de la parcelle dessinée (17 ou 16 si la parcelle ne tient pas dans le cadre, § 14), sur « Chantier signé » (§ 13), sur « Dernier chantier gagné » de l'accueil, sur la ligne « Lieu des travaux » de la fiche du devis et sur la couverture de l'espace client (§ 12). La carte nationale grise (Carte, connexion) n'est pas une photo : elle est inversée la nuit. Jamais de photo de chantier générée ni d'image d'illustration dans l'application : une fausse image entamerait la confiance. Seule exception, côté client : la photo d'ambiance du métier, en repli de la couverture quand le lieu n'est pas connu, toujours marquée « Image d'illustration » (§ 12).

### Illustrations au trait

Des dessins monochromes, affichés par `mask-image` sur un bloc `bg-muted` (`tri/tri-illustration.tsx` pour `public/tri/`, `LineIllustration` pour `public/plan/`) : ils suivent le mode sombre et n'ajoutent aucune couleur ; si l'image ne charge pas, une icône lucide la remplace. **Réservés** à :

- les états vides du Tri : « Tri terminé » et « Les 20 du jour sont triés » (`tri/termine.svg`), « Rien à trier pour l'instant » (`tri/vide.svg`), en 160 × 120 px. `tri/guide.svg` n'est plus affiché ;
- « Journée bouclée » sur l'accueil (`plan/journee-bouclee.svg`, 160 × 120 px, § 13) ;
- l'absence de vue aérienne et de coupe sur « Dernier chantier gagné » (`plan/sans-vue.svg` : envoi gagné, devis d'une seule couche). Ailleurs, un dessin de données remplace le gris : la coupe du devis sans lieu sur « Dernier chantier gagné » et « Chantier signé », le sceau de 96 px sur « Chantier signé » quand il n'y a pas de coupe (§ 13).

Nulle part ailleurs. Ce sont des traits noirs d'épaisseur régulière sur fond transparent, sans texte, chiffre ni remplissage, `viewBox` sans taille fixe.

### Ailleurs dans l'application

- **Pastille** : le compteur du Tri sur « Tri » (menu, onglet) : `triageAViser(…).total`, les liasses à viser et les cartes qui restent, pour l'entreprise choisie (§ 6). L'icône de l'application porte le nombre de choses à faire de toute la journée, de toutes les entreprises, posé par `AppBadge` et par l'alerte du matin ; le Tri n'y compte que pour une.
- **Accueil** : le Tri est une chose à faire parmi les autres, à son rang (après les questions des clients, les messages urgents, les affaires gagnées à planifier, les devis relus et la feuille des entreprises), « Tri : 22 décisions, dont 2 liasses » (« Tri : 2 liasses à viser » quand les cartes du lot sont faites), avec le Mètre et « Ouvrir le Tri » (§ 7).
- **Plateau « Prêts à partir »** (`tri/ready-tray.tsx`) : chaque ligne de message est une zone, son geste d'envoi y est le seul principal. Vide : « Rien à envoyer pour l'instant : « Garder » prépare un message commun. » ; s'il y a des lettres prêtes, « 2 lettres prêtes à partir. » et le lien « Voir dans À valider » (`/a-valider?vue=lettres`) ; sinon, s'il y a des questions prêtes, « Les questions de 4 offres peuvent partir. » et « Voir dans À valider » (`/a-valider?vue=questions`).
- **À valider** : le plateau y est la section « Messages communs (k) » (§ 7).
- **Fiche du lieu** : la barre de décision (« Écarter », « Plus tard », « Garder ») tant que le chantier n'est pas décidé ; la ligne « Décision » en tête du panneau « Pour vos entreprises » (« Pas encore trié », sinon la pastille du registre, `decisionPastille` : « Gardé le 2 nov. », « Écarté : trop petit », « Plus tard : au permis, au plus tard le 1er janv. ») et « Annuler la décision » ensuite (§ 7). Dès que deux entreprises pertinentes n'ont pas encore écrit pour ce chantier, le bouton de l'en-tête du panneau est « Préparer un message commun » (ou « Ouvrir le message commun ») : secondaire tant que « Garder » est dans la barre de décision (le même geste n'a qu'un principal), principal sinon ; sur un projet écarté ou reporté, « Préparer un message commun » disparaît et aucun bouton n'est principal tant que la décision n'est pas annulée ; les entreprises sans score passent sous « Autres entreprises (n) ». Le message commun (`/projets/{id}/contact`) rappelle : « Touchez « Garder » sur sa carte dans le tri : le message est préparé au nom des entreprises cochées. ».

## 12. Vitrine client

Ce que le client et l'architecte voient d'une entreprise : l'espace client du devis (`/devis/accepter/[token]`), son aperçu pour l'équipe (`/apercu/devis/[quoteId]`) et le PDF du devis. **Aux couleurs de l'entreprise, jamais de Yzox** : ni marque, ni bleu, ni « Yzox » dans le titre de l'onglet ou sous l'icône d'écran d'accueil. Ce qui touche le client est vrai : la vue aérienne de sa parcelle, la signature du patron déjà posée, le montant du devis.

**La Mise en couleur ne change rien à l'écran du client** : l'espace client et l'aperçu sont figés dans leurs valeurs de la v3.3 (bloc figé de `globals.css`, kit figé `vitrine-kit.tsx`, `viewport` propre, test `vitrine.test.ts` ; § 1, « Portée `.vitrine` »), quel que soit le réglage d'Affichage ou de Soleil de l'équipe, et restent identiques au pixel aux captures de référence. Ni la palette du tirage, ni le petit texte à 14 px, ni les nouvelles formes du kit (tireté, glyphes, bord de 4 px) n'y entrent.

**Le Jeu de plans ne change rien à l'écran du client** : ni coupe, ni retrait des photos d'ambiance, ni image d'aperçu de lien ; le même sceau qu'en v3.2 (lettres sans voisines, « FS » ; hachure à 35 %) ; mêmes hauteurs de boutons et mêmes titres (portée `.vitrine`, § 1). Seules différences, parce qu'elles corrigent un chiffre faux ou rendent un envoi possible : un devis accepté y montre ses montants acceptés (CHF 18'980.25 HT, 20'517.65 TTC ; `quoteDetail` de `src/quotes/accept.ts`, sur les lignes de `displayPositions`), et un devis partagé par un lien s'ouvre et se signe comme un devis envoyé par e-mail (`hasClientLink`).

### Identité de l'entreprise

- **Logo** (« Logo des devis », `Panel id="logo"` de la fiche), toujours sur une plaque blanche ; sans logo, son `Sceau` (§ 5), aux lettres réglables.
- **Couleur**, facultative : celle des boutons et des liens de ses devis, par la portée `.vitrine` (§ 1). Sans couleur, encre neutre #17191C ; aucune teinte n'est posée d'office.
- **Plaques blanches** (`bg-white`, dans les deux modes) sous le logo et sous chaque signature : ils sont vus comme sur le devis imprimé, et une encre sombre sur fond transparent reste lisible en mode sombre.

### Espace client (`devis/accepter/[token]/client-space.tsx`)

`ClientSpace({ view, token, mode, pdfHref })` : `mode="client"` pour la page du lien envoyé, seule à compter la consultation (`ViewBeacon`) ; `mode="apercu"` pour l'aperçu. Tout est dans `<main className="vitrine">`, avec `--vitrine-brand` quand une couleur est posée.

1. **En-tête** (`EnTete`) : bande `bg-surface border-b border-line`, `min-h-16` ; à gauche, le logo sur sa plaque (sinon `Sceau size={40}`) et le nom en `font-display text-section` ; à droite, sur ordinateur, « Devis n° 2026-003 » (`text-small text-muted tabular-nums`).
2. **Titre** : h1 `font-display text-[28px] leading-[32px] lg:text-[42px] lg:leading-[46px]`, dessous en `text-muted` « Devis n° 2026-003 pour Client Exemple, Bevaix » (le client et la localité de son adresse, s'ils sont connus).
3. **Couverture** (`Couverture`) : pleine largeur au téléphone (`h-[220px] sm:h-[280px]`), dans la colonne de 8 sur ordinateur (`rounded-panel border border-line h-[360px]`). Une seule image, dans cet ordre :
   1. la **vue aérienne** `SiteThumb zoom={18}` du lieu des travaux, avec dessous « Lieu des travaux : Chemin des Vignes 4, 2022 Bevaix » (`MetaItem kind="place"`) ;
   2. sinon la **photo d'ambiance** du métier (`AmbianceImage`), qui n'apparaît qu'une fois chargée, avec la pastille « Image d'illustration » en haut à droite sur son propre fond `surface`, comme « © swisstopo » ;
   3. dessous, et seule pendant le chargement ou si la photo manque : une **bande** `bg-surface-2` hachurée de la matière en `text-line-strong` (masque, comme `Matiere`), avec le `Sceau` de 96 au centre.

   **Jamais de voile, de dégradé ni de texte posé sur une image.**
4. **Cartouche** (« Devis n° », « Établi le », « Valable jusqu'au » et « Encore 30 jours », « Total TTC », lien du PDF) : au téléphone, juste sous la couverture (`mt-4`), sans chevauchement ; sur ordinateur, collé dans la colonne de 4 (`lg:sticky lg:top-6`), sans marge négative. À 390 × 844 et à 375 × 812, le total TTC est visible au-dessus de la barre d'actions sans défiler.
5. **Signature** (`visa.tsx`), quand le devis est ouvert et signé d'avance : `Panel id="accepter"` « Signer le devis », description « Marc Dupont a signé ce devis le 1er novembre 2026 pour MS Charpente et Couverture. Il ne manque que votre signature. ». Dès 640 px, deux colonnes : « Pour {entreprise} » (la signature sur sa plaque blanche, puis « {nom}, {fonction} ») et « Bon pour accord » (le formulaire du client, inchangé). Au téléphone, l'une sous l'autre, celle du patron d'abord et compacte (48 px de haut, 96 px dès 640 px). Sans signature d'avance, le panneau « Accepter le devis » d'origine.
6. **Lien qui ne vaut plus** : l'en-tête, puis le titre « Ce lien n'est plus valable », sans couverture.

Titre de l'onglet : « Devis n° 2026-003 de MS Charpente et Couverture » ; lien inconnu : « Votre devis ». Sous l'icône d'écran d'accueil : le nom court de l'entreprise (« Votre devis » pour un lien inconnu). Toujours `noindex` et `no-referrer` ; les tuiles swisstopo sont chargées sans adresse de provenance.

### Lieu des travaux

`pickQuoteSite` (`src/quotes/site.ts`) choisit la position : celle du projet lié au devis s'il en a une (jamais recopiée), sinon l'adresse du client localisée (`quotes.site_*`, seulement si « Montrer la vue aérienne au client » est cochée), sinon aucune. La localisation (`resolveQuoteSite`, service de recherche de geo.admin.ch) n'envoie que la partie postale de l'adresse (à partir de la rue, de la case postale ou du NPA), jamais le nom du client, et n'accepte qu'un résultat du même NPA et de la même rue, avec le même numéro si l'adresse en a un (`addressMatches`). Elle se fait à la création du devis, à sa copie, à l'enregistrement d'une adresse modifiée, à l'ouverture de l'aperçu, à l'envoi, ou par « Localiser d'après l'adresse », et ne bloque jamais l'enregistrement ni l'envoi.

Sur la fiche du devis, la ligne « Lieu des travaux » (`site-row.tsx`) : vignette de 96 × 64 (`SiteThumb zoom={18}`, `rounded-control` ; sinon une plaque `surface-2` avec `MapPinOff`), puis selon le cas « D'après le projet : … », « D'après l'adresse du client : … » avec la case « Montrer la vue aérienne au client », ou « Pas encore localisé. » et le bouton secondaire `sm` « Localiser d'après l'adresse » (désactivé sans adresse ; en échec : « Adresse introuvable : vérifiez le NPA et la localité. »). Au téléphone, le bouton passe sur sa propre ligne, en pleine largeur. Une adresse modifiée mais pas encore enregistrée : « L'adresse sera localisée à l'enregistrement du devis. ».

### Envoyer le devis : trois manières

« Envoyer au client » (ou « Renvoyer au client ») est toujours sur la fiche du devis et ouvre la fenêtre « Envoyer le devis » (`send-quote-dialog.tsx`). En tête, « Manière d'envoyer » : trois cartes radio de 48 px (vrais `<input type="radio">` masqués dans un `<fieldset>`, anneau de focus sur la carte) ; choisie d'office, « Par e-mail » si l'envoi est réglé, sinon « Par un lien ». Les gestes qui font partir le devis sont des boutons principaux (`primary`), jamais deux visibles ensemble : les états de la fenêtre sont exclusifs (« Confirmer » ne paraît qu'avec le seul bouton « Fermer » en pied, « Créer le lien de signature » seulement sans lien, « Partager » seulement avec un lien, « Noter comme remis en main propre » dans sa propre carte). Chaque envoi note son canal (`quotes.sent_channel`).

| Carte | Quand | Ce qu'elle fait |
|---|---|---|
| « Par e-mail » | envoi réglé (sinon absente, et une ligne mène à `#envoi` de la fiche entreprise) | le formulaire d'e-mail, inchangé ; canal `email` |
| « Par un lien » | toujours | « Le client ouvre le devis, le télécharge et le signe en ligne. Envoyez-lui le lien par WhatsApp, SMS ou e-mail depuis votre téléphone. » Un lien encore valable pour cette version (celui de l'e-mail ou d'un partage précédent) est montré tel quel, sans rien écrire, avec « Partager » (`navigator.share`, s'il existe) et « Copier le lien » ; « Créer un nouveau lien » demande d'abord « L'ancien lien ne permettra plus de signer. ». Le lien est relu à chaque ouverture de la fenêtre, même si la page dit le devis jamais envoyé (partagé depuis sur un autre appareil ou par un autre membre) ; lecture impossible : « Lien de signature illisible : réessayez. » et « Réessayer », sans bouton de création. Le serveur refuse aussi de remplacer sans confirmation un lien encore valable (`hasLiveLink`) : la fenêtre montre alors ce lien s'il se relit, sinon « Un lien a déjà été partagé : l'ancien lien ne permettra plus de signer. » avec « Confirmer ». Sans lien valable : la case de signature d'avance et « Créer le lien de signature » ; ensuite le lien en lecture seule, « Partager » ou « Copier le lien », et « Le devis est dans le suivi : à signer jusqu'au 1er décembre 2026. ». Canal `lien` (`shareQuote` : jeton, PDF figé, signature d'avance, suivi, comme un e-mail, sans e-mail ; `sent_to` = l'e-mail du client s'il est connu, pour les relances et la confirmation) |
| « Remis en main propre » | envoi non réglé (l'ancien « Marquer comme envoyé ») | « Vous avez donné le devis au client sur papier ou en PDF. Il passe dans le suivi, sans lien pour le signer en ligne. » et « Noter comme remis en main propre » ; jamais pour un devis parti par e-mail ni deux fois pour la même version. Canal `main_propre` : le devis n'est jamais « À signer » |

- « Lien copié. » est annoncé (`aria-live="polite"`) ; sans presse-papiers (contexte non sûr, refus du navigateur), « Copiez le lien ci-dessus. » et le lien reste affiché. Sur iPhone, la copie part pendant le geste.
- Un devis déjà accepté (version acceptée, non modifiée) ou classé « Perdu » ne repart ni par e-mail ni par un lien : la fenêtre n'en montre que la raison (« Ce devis est déjà accepté par le client : il retrouve son acceptation par le lien qu'il a reçu. »), et le serveur refuse de même (`linkSendLock`).
- Sur la fiche, l'avis d'envoi suit le canal : « Envoyé le 31 octobre 2026 à … », « Lien de signature partagé le 2 novembre 2026. » avec « Copier le lien » (relu au moment du geste ; « Ce lien n'est plus valable : partagez-en un nouveau. »), « Remis en main propre le 31 octobre 2026. ». Plus de « Marqué comme envoyé ».

### Aperçu « Voir comme le client »

Bouton secondaire « Voir comme le client » (`Eye`) dans l'en-tête de la fiche d'un devis prêt. La page `/apercu/devis/[quoteId]`, hors du cadre de l'application (session exigée), montre l'espace client tel qu'il partirait maintenant : version courante, validité comptée depuis aujourd'hui, signature d'avance active, lieu des travaux, PDF de `/api/devis/{id}/pdf?apercu=1` (daté d'aujourd'hui, comme la page).

- En haut, un bandeau `border-b border-line bg-surface-2 text-small` : « Aperçu : votre client verra cette page. Rien n'est envoyé, et votre visite ne compte pas comme une ouverture. » (la phrase du panneau d'envoi) et le bouton `sm` « Revenir au devis ».
- Les formulaires sont remplacés par des blocs inertes (`preview-blocks.tsx`) : cadre de signature en pointillé sur plaque blanche (filets fixes du vrai cadre), case d'accord et « Accepter le devis » désactivés, « Dans l'aperçu, rien ne peut être signé. », question désactivée.
- Aucun formulaire, aucune consultation comptée ; seule écriture, la localisation de l'adresse du client que l'envoi ferait ; `noindex`, `no-referrer`.

### Panneau « Vitrine client » de la fiche entreprise

`vitrine-section.tsx`, `Panel id="vitrine"`, **premier panneau sous l'en-tête** : « Ce que vos clients et les architectes voient de {nom}. »

- À gauche, sur `bg-surface-2` : le logo sur sa plaque blanche, sinon le `Sceau` de 96, avec le nom vu par le client.
- À droite, les 7 points, chacun un lien vers son ancre, avec `CircleCheck` en `text-success` (fait) ou `Circle` en `text-faint`, et le texte en `fg` : « Signataire » (`#administratif`), « Téléphone » et « E-mail » (`#coordonnees`), « N° IDE » (`#administratif`), « Logo » (`#logo`, aide « Sinon, le sceau figure sur vos devis. »), « Signature manuscrite » (`#signature`, comptée seulement si elle est celle du signataire actuel), « Envoi des e-mails » (`#envoi`).
- **Sceau et couleur** (`vitrine-mark-form.tsx`, ouvert à toute l'équipe) : « Lettres du sceau » avec l'aperçu du `Sceau` pendant la saisie (« 1 à 4 lettres. Par défaut : FSC. », lettres avec voisines), « Couleur des boutons de vos devis (facultatif) » en nuancier et en texte hexadécimal (« Par défaut : encre noire. » ; une couleur trop claire est signalée pendant la saisie), « Rétablir l'encre noire » et le bouton secondaire « Enregistrer le sceau et la couleur » (au téléphone, le principal « Enregistrer » collé en bas de l'écran est celui de la fiche, visible en même temps). Erreurs : `brandColorError`, « Lettres non valables : 1 à 4 lettres ou chiffres. ». Le panneau montre le sceau tel que le client le voit (lettres sans voisines) ; quand elles diffèrent de celles de l'application, une phrase le dit : « Sur la page du client, le sceau porte « FS » tant que les lettres ne sont pas choisies ici. ».
- **Signature manuscrite** (`id="signature"`, `vitrine-signature.tsx`) : enregistrée, remplacée ou supprimée par un administrateur seulement ; les autres membres la voient, avec « Seul un administrateur peut enregistrer la signature. ».
- Ancres de la fiche : `vitrine`, `signature`, `logo`, `identite`, `metiers`, `zone`, `chantiers`, `coordonnees`, `administratif`, `lettres`, `documents`, `envoi`.

Liste `/entreprises` : le `Sceau` de 40 à côté du nom (lettres avec voisines, à la place de l'icône `Building2`), puis la pastille « Vitrine 3 sur 7 » (`warning` sous 5, `neutral` dès 5) ou « Vitrine complète » (`success`). « Ajouter une entreprise » y est un bouton secondaire.

### Signature d'avance

La signature manuscrite du signataire de l'entreprise (une par entreprise) est posée d'avance sur les devis envoyés : le client n'a plus qu'à contresigner. Elle sert seulement si « Signer d'avance les devis envoyés » est coché et si elle est bien celle du signataire actuel de la fiche (comparaison sans casse ni espaces doubles, accents gardés). À l'envoi, elle est figée avec le PDF envoyé : la retracer ou la supprimer ensuite ne change pas les devis déjà partis, et « Chantier signé » montre celle de la version acceptée. Sur le PDF, l'image (40 pt de haut et 180 pt de large au plus) se place entre « Pour {entreprise} » et le nom ; sans elle, le blanc de 28 pt reste.

Textes de référence :

| Où | Texte |
|---|---|
| Fiche, sans signataire | « Indiquez d'abord la personne habilitée à signer (Renseignements administratifs). » |
| Fiche, sans signature | « Signez une fois avec le doigt : votre signature figurera sur les devis envoyés, à côté de celle du client. », « Utiliser aussi pour : » (une case cochée par autre entreprise du même signataire), « Enregistrer la signature » |
| Fiche, avec signature | « Signée par Marc Dupont », case « Signer d'avance les devis envoyés », « Tracer à nouveau », « Supprimer la signature » (`Dialog` « Supprimer la signature ? », « Les devis déjà envoyés la gardent. ») |
| Fiche, signataire changé | « La signature enregistrée est celle de X ; le signataire est maintenant Y. Tracez-la à nouveau. » (elle n'est plus utilisée) |
| Fenêtre d'envoi | « Par e-mail » et « Par un lien » (aussi dans la confirmation de « Créer un nouveau lien ») : case cochée « Signer d'avance ce devis (signature de Marc Dupont) », aide « Le client verra votre signature à côté du cadre où il signe. » |
| Espace client | « Signer le devis », « {nom} a signé ce devis le {date} pour {entreprise}. Il ne manque que votre signature. », « Pour {entreprise} », « Bon pour accord » |
| Chantier signé | « Pour {entreprise} », « Bon pour accord » ; résultat noté à la main : « Notée gagnée le 31 octobre 2026. » |

### PDF du devis

L'adresse du client tombe dans la fenêtre d'une enveloppe C5/6 (118 mm du bord gauche, 52 mm du haut, 85 × 35 mm), avec 4 mm de marge de chaque côté, comme les lettres (`src/lib/envelope.ts` ; `CLIENT_BLOCK` de `src/quotes/pdf-layout.ts`, vérifié par un test). Police, couleurs, tableau, nom du fichier et empreinte du PDF envoyé ne changent pas.

## 13. Moments

Trois écrans marquent une étape : « Chantier signé », « Journée bouclée » et le mur de l'année. **Aucune animation, aucun confetti, aucune exclamation** : l'émotion vient de choses vraies, la parcelle vue du ciel, la coupe du devis, le trait de la signature, le montant réel.

### Chantier signé (`/gagne/devis/[id]`, `/gagne/envoi/[id]`)

On y arrive par l'alerte « Devis n° … accepté par … », par « Gagné » noté dans le Suivi (redirection après l'enregistrement), par « Fixer le début » de l'accueil, par la carte « Dernier chantier gagné », par « Voir le chantier signé » (ou « Voir l'affaire gagnée » pour un gain noté à la main) de la fiche du devis, par les Statistiques et par l'événement de l'agenda. Une affaire qui n'est plus gagnée renvoie à son devis ou à son envoi. En tête, un lien de retour (même dessin que celui de `PageHeader`) vers la page d'origine (`?depuis=` : « Accueil », « Suivi », « Statistiques », « Agenda »…), sinon « Accueil » (`/`).

1. **Vue aérienne** `SiteThumb zoom={18}` : pleine largeur au téléphone, sous le lien de retour (`-mx-5`, `h-[42vh] max-h-[360px]`), `h-[360px] rounded-panel border border-line` sur ordinateur (`col-span-7`). **Sans position**, un dessin qui porte un nombre vrai à la place du gris : la **coupe** du devis en planche (`Coupe variant="planche"`, 240 px au téléphone, 320 px dès 1024 px, centrée dans le même cadre `bg-surface` à filet `line`, 280 px de haut au moins), sur ses postes affichés et, pour la version signée, les options choisies par le client, cote totale au HT accepté ; seulement à partir de 2 couches comptées, et seulement si la coupe porte le HT écrit sur la page (version signée en ligne, ou résultat noté égal à la somme des postes : un devis modifié après la signature ou noté à un montant négocié n'en a pas). Sinon (envoi gagné, devis d'une seule couche), le `Sceau size={96}` de l'entreprise, centré sur `bg-surface`, dans un cadre de 200 px : l'identité, sans faux nombre.
2. **Titre** : h1 (`text-page-m lg:text-page`) « Chantier signé » (signature en ligne) ou « Affaire gagnée » (résultat noté à la main, envoi d'offre), aussi titre d'onglet (« Chantier signé — Yzox »), dessous le titre du chantier en `text-fg-2` (le titre accepté s'il a changé depuis).
3. **Cartouche** à filets (`dl`, `rounded-panel border border-line-strong`) : « Client », « Devis n° » (« Entreprise » pour un envoi), « Signé le 1er novembre 2026 à 1 h 15 » ou « Noté gagné le … » ; deux cases et une en pleine largeur au téléphone et dans la colonne de l'ordinateur, trois cases de 640 à 1023 px.
4. **Montant**, à l'encre : le **HT accepté** en grand (`<Montant size="xxl">`, chiffres de cote de 44 px, `wonNet` : « CHF 18'980.25 HT »), puis le TTC accepté en seconde ligne (`Montant tax="TTC"`, en `text-fg-2`) : le HT en montant principal, comme partout dans l'application interne. Un résultat noté ou un envoi n'a que le HT, en `xxl` ; sans montant noté, « Montant non noté dans le suivi. ».
5. **Entreprise** : `Sceau` de 28 (lettres avec voisines, `getCompanyMarks`) et nom ; puis le mois : « En novembre : 2e chantier gagné, CHF 37'000 HT au total. » (« 1er chantier gagné » ; le rang et le total comptent les gains du mois jusqu'à celui-ci, lus sur `won_wall`, comme « Gagné en novembre » de `Stakes`). Dessous, à partir de 2 pierres dans le mois seulement, l'`Assise` du mois, rapportée au mois le plus lourd de l'année, la pierre de ce chantier cerclée d'encre.
6. **Question ouverte** du client : `Notice` avec `MessageCircleQuestion`, « Le client demande : « … » », et le bouton ghost « Marquer comme répondu ».
7. **Actions** (`start-sheet.tsx`) : sans date, le bouton principal « Fixer le début des travaux » ; avec une date, `Notice tone="success"` « Début des travaux : lundi 1er mars 2027. Il figure dans l'agenda. », puis « Prévenir le client » (`mailto:`, objet « Début des travaux : {titre} » et un message prêt, que le patron envoie lui-même) et « Modifier la date ». Toujours, en secondaire : « Appeler le client » (`tel:`), « Itinéraire » (Google Maps, si la position est connue), « Voir le devis » ou « Voir l'envoi ». **Rien n'est envoyé au client depuis cet écran.**
8. **Signatures** (`Panel title="Signatures"`, deux colonnes dès 640 px) : « Pour {entreprise} » si le devis a été signé d'avance, puis « Bon pour accord », chacune sur sa plaque blanche avec « {nom}, {fonction} » ou « {nom}, le {date et heure} » ; « Signature non conservée » dans un cadre tireté si la preuve manque. Sur ordinateur, sous la vue aérienne ; au téléphone, en dernier, pour garder « Fixer le début des travaux » haut dans la page.

Le contenu entre en fondu (`Revele`) à la place de son squelette (`SqueletteSortie`).

**Feuille « Début des travaux »** (`Sheet`) : « La date entre dans l'agenda. Le client n'est pas prévenu automatiquement. » ; quatre cartes radio de 48 px, « Semaine prochaine (lundi 9 novembre) », « Dans deux semaines (lundi 16 novembre) », « Dans un mois (lundi 7 décembre) » et « Autre date » (champ date, « Du mois dernier à dans deux ans. ») ; la case cochée « Sa question est réglée » s'il y a une question ouverte ; « Enregistrer la date » (principal, 48 px) et « Annuler ». Hors plage : « Choisissez une date entre le mois dernier et dans deux ans. ». Le dimanche, la semaine de travail qui commence le lendemain compte encore comme « cette semaine ». Après l'enregistrement, le focus va sur l'avis de la date. La date crée l'événement « Début des travaux — {client} » de l'agenda et du flux `.ics` (`HardHat`, identifiant stable : changer la date le déplace).

### Journée bouclée

Sur l'accueil, à la place de « Maintenant », quand plus rien n'attend et qu'il y a au moins une entreprise (`_accueil/day-done.tsx`) : `LineIllustration` « journée bouclée » de 160 × 120 (repli : `CheckCheck` dans un rond `bg-success-soft`), h2 `#maintenant-titre` « Journée bouclée », puis ce qui a été fait aujourd'hui, en mots : « Aujourd'hui : 20 chantiers triés, 3 messages partis, 1 devis envoyé, 2 relances envoyées. » (les morceaux à zéro sont omis ; tout à zéro : « Rien ne vous attend pour l'instant. ») et « Les nouveaux chantiers arrivent demain matin, après la collecte. ». Avec une entreprise choisie (v3.5), le titre devient « Journée bouclée pour MS Charpente » (`journeeBoucleeTitre`, nom court) et le résumé compte ce qui a été fait pour elle ; la rangée « Ailleurs » reste au-dessus, avec ce qui attend les autres entreprises.

La fin du lot du Tri (« Les 20 du jour sont triés », § 11) suit la même règle : un dessin au trait, ce qui a été fait, et la suite.

### Le mur de l'année (Statistiques)

Les Statistiques s'ouvrent sur lui : `Panel` « Le mur de 2026 », « Une assise par mois, une pierre par affaire gagnée. Contour plein : signé en ligne ; tireté : noté gagné à la main. Montants hors taxes. », puis `<Mur>` (§ 5) sur `won_wall(année)` : une assise par mois écoulé, janvier en bas et le mois en cours en haut ; les mois vides réunis en un bloc (« janv. à sept. », « Rien »). Au 1er novembre 2026 : novembre, 1 pierre (CHF 18'980 HT) ; octobre, 2 pierres (CHF 226'144 HT) ; un bloc de 9 filets. À zéro gain : « Rien encore cette année : le mur monte avec vos signatures. ».

- Les gains se lisent sous le mur, en liens (les pierres ne sont pas des cibles) : « Les 3 affaires gagnées en 2026 », la plus récente d'abord, chacune avec son sceau, son titre, le nom court, « Signé le 1er nov. » ou « Noté gagné le 31 oct. » et le montant HT, vers `/gagne/{kind}/{id}`.
- Années : `?annee=2025` choisit l'année (de 2025 à l'année en cours ; autre valeur : l'année en cours). Les onglets d'année (`FilterTabs`) n'apparaissent que si une année précédente a des gains ; en janvier et février, le mur de l'année précédente est replié dessous (`<details>` « Le mur de 2025 ») : le 2 janvier, la page ne s'ouvre pas sur un mur vide.
- Jamais d'assise dans `Stakes`. Sur « Chantier signé », l'assise du mois (ci-dessus).

## 14. Lieux et données publiques

La fiche du lieu (§ 7) montre des faits publics du lieu d'un projet, lus aux services de la Confédération (`api3.geo.admin.ch`, `identify`), sans clé, en « fair use » : **une lecture par fiche ouverte, jamais en lot**, gardée 90 jours dans `project_places`.

- **Parcelle** (mensuration officielle, couche `ch.kantone.cadastralwebmap-farbe`, au point publié en MN95) : géométrie (`Polygon` ou `MultiPolygon`), n° et EGRID. Seule la géométrie sert, redessinée à l'encre (`Parcelle`, § 5) : la tuile colorée n'est jamais affichée. Point publié sur le domaine public (« DP 1026 », une route) : la parcelle du bâtiment trouvé, avec « (bâtiment le plus proche du point publié) », sinon aucune. Contour simplifié à 0,5 m au-delà de 400 sommets, coordonnées au décimètre. Mention « © cantons, swisstopo ».
- **Bâtiment** (Registre fédéral des bâtiments et des logements, RegBL, `ch.bfs.gebaeude_wohnungs_register`), cherché à 25 m du point (`geometryFormat=geojson` ; les champs sous `attributes` sont lus aussi) : un candidat par EGID, bâtiment existant de 25 m² au moins (annexes et garages écartés), d'abord celui de la parcelle du point, sinon le plus proche. Lignes de « Ce qui existe sur la parcelle » (le bâtiment existant, qui n'est pas forcément celui du projet) (`src/places/regbl-codes.ts`, catalogue RegBL 4.3, testé) : « Construit en 1871 » (ou l'époque : « Construit entre 1946 et 1960 »), « 2 niveaux, 4 logements », « Chauffage : chaudière au mazout, renseigné le 15 mai 2025 », « Eau chaude : chaudière au mazout » ; un code inconnu ou une date « - » sont omis, jamais un code brut. Source : « Registre fédéral des bâtiments et des logements (OFS), EGID 780878. ».
- **Jamais pendant le rendu** : la page lit le cache (`project_places`, lecture seule pour l'équipe, écrite par le serveur avec la clé de service). Cache absent, de plus de 90 jours, en « erreur » depuis plus d'un jour, ou lu à d'autres coordonnées que celles du projet (collecte corrigée) : `schedulePlaceRefresh` planifie la lecture **après la réponse** (`after()` de `next/server`, depuis le composant serveur de la fiche), une seule par rendu et une seule à la fois par projet dans l'instance du serveur. Rien n'est planifié pour une requête de préchargement (en-têtes `Sec-Purpose` ou `Purpose` ; le préchargement du routeur s'arrête au squelette et ne rend pas la page), ni pour un projet sans coordonnées (simap). La page n'attend jamais `refreshPlace` (3 appels au plus, 4 s chacun, qui ne lève jamais).
- **Première visite** : la page réserve le format des images (« Parcelle : lecture en cours ») et rend `LieuRefresh` (`projets/[id]/lieu-refresh.tsx`), qui fait **un seul** `router.refresh()` 3 s plus tard, si l'onglet est visible (sinon à son retour au premier plan) : la parcelle et « Ce qui existe sur la parcelle » paraissent dès la première visite (les services répondent en 0,1 à 0,2 s). Si le cache manque encore, rien de plus : la visite suivante le montre.
- **Échec silencieux** : service injoignable ou délai dépassé, statut `erreur` (relu au plus tôt le lendemain) et rien n'est affiché (vue aérienne seule, ni parcelle ni « Ce qui existe sur la parcelle ») ; rien au point (lac, hors parcelle), statut `vide`, vue aérienne seule et « Aucun bâtiment trouvé au point publié. ».
- **Usage interne seulement** : jamais dans une lettre, un e-mail, un PDF ni l'espace client. Aucune donnée de personne n'est gardée (ni propriétaire, ni requérant, ni adresse : le champ d'adresse du registre n'est pas enregistré). Aucun montant, aucune subvention, aucune phrase de conseil.
- **Autour** : « Autour, ce mois-ci » vient de la base (`place_nearby` : dossiers à 1 km publiés depuis 30 jours, dont pertinents ; dossiers au même point, à 15 m, toutes dates), pas d'un service public.
- Images : vue aérienne `ch.swisstopo.swissimage` (`SiteThumb`, « © swisstopo ») ; carte nationale grise `ch.swisstopo.pixelkarte-grau` (Carte, connexion). Pas de biographie du lieu (SITG) ni de fiche SAD genevoise dans cette version.

## 15. La lettre et l'offre (lot 4, écrans v4)

Les écrans plein écran du lot 4 (`src/app/(app)/(plein-ecran)/chantiers/[id]/…`) suivent le kit v4 (`src/kit/`) : un seul bouton principal par écran, en bas au téléphone (`BarreActions`), et ce qui reste à faire dit en orangé (`presse`), jamais un bouton mort.

### L'offre (`/chantiers/[id]/offre/[companyId]`) : le bouton principal

Règles écrites dans `boutonDepot` et `apresTelechargement` (`src/offres/bordereau-ecran.ts`, testées) :

- **« J'ai déposé l'offre » devient le bouton principal une fois le bordereau rempli téléchargé, ou quand il n'y a rien à remplir** (ni bordereau à remplir, ni prix, pièce ou passage à compléter). Avant, il est secondaire, et c'est « Remplir le bordereau de l'adjudicateur » le principal.
- Le téléchargement ne compte que s'il a les prix d'aujourd'hui : quand le chiffrage a été écrit après lui (`estimates.updated_at` plus récent que `bordereau_telecharge_le`), l'offre dit « Vos prix ont changé depuis ce téléchargement : téléchargez-le de nouveau. », le bouton du bordereau redevient le principal (« Télécharger le bordereau à jour ») et « J'ai déposé l'offre » repasse en secondaire.
- Une offre déposée : « Corriger le dépôt », secondaire ; le bordereau se lit seulement (« Voir le bordereau rempli »).
- « Ajouter une autre série de prix » (bouton discret sous le bordereau chiffré, `_offre/ajouter-serie.tsx`) : le fichier va au même endroit que pour un chiffrage, il est gardé sans rien chiffrer, puis « Chiffrer celle-ci » (la nouvelle) ou « Garder celle-ci » (la série déjà chiffrée, même choisie : c'est la réponse à « choisissez laquelle chiffrer »). Un refus se dit avec la phrase de l'action, sur place.

### Les postes à chiffrer (`…/offre/[companyId]/postes-a-chiffrer`)

Chaque prix se garde en quittant sa case (ou après un court arrêt de la frappe), sans « Enregistrer » (`_offre/postes-sans-prix.tsx`, `enregistrerPrix`). Sous la case : « Enregistré · CHF 1 250 pour la ligne », ou « Pas enregistré. » et la raison (`text-erreur`, bord de la case en `erreur`). La barre du bas n'existe que pour les prix refusés (« 2 prix à enregistrer · Enregistrer »). Après un oui sur une feuille du bordereau : « Vos prix ont changé après votre oui : relisez le compte rendu. », avec le lien vers le compte rendu. Un poste chiffré reste à l'écran (la liste de l'arrivée est gardée). Plus rien à chiffrer : « Tous les postes ont un prix », puis « Voir tous les postes » (où un prix se change) et « Revenir à l'offre », jamais une page vide. Le tableau de tous les postes (`…/bordereau`) et celui de l'offre sur ordinateur prennent la largeur de l'offre et gardent chaque prix comme le téléphone : en quittant sa case, avec Entrée ou après un court arrêt de la frappe ; un prix refusé garde le bord rouge (`border-danger!`), dit « Le total garde l'ancien prix : … » et seul « N prix à enregistrer · Enregistrer » le renvoie. L'ancienne fiche (`/projets/<id>?fiche=1`) garde « Enregistrer les prix ».

### La deuxième lettre par la poste (`…/lettre/[companyId]/relance/[relanceId]`)

Sur une lettre postée restée sans réponse, la carte « La relancer » porte « L'appeler » (s'il y a un numéro) et « Lui écrire une deuxième lettre » (secondaire à côté de l'appel, principal seul). L'écran de la deuxième lettre est dans la manière de la lettre : le lieu en titre, « Deuxième lettre de {entreprise} · relance par la poste », une phrase qui dit où elle en est, « À qui » (modifiable pour elle seule), les passages à compléter (carte `presse`), la lettre telle qu'elle partira (la civilité appliquée comme le PDF, les passages surlignés qui ouvrent la correction), « Corriger le texte », « Annuler cette deuxième lettre » (discret). Le bouton du bas suit l'état (`etatDeuxiemeLettre`, `src/lettres/deuxieme-lettre.ts`) : « Compléter le passage » (orangé), puis « Imprimer la lettre (PDF) », puis « C'est posté », qui ouvre « Deuxième lettre postée ? » avec la date de la prochaine relance proposée et « Changer » sur la même ligne. Postée : « Telle qu'elle est partie » et « Réimprimer le PDF » (même date, même texte). Les libellés suivent le rang (« Annuler cette troisième lettre »). Elle se range aussi dans « Lettres à imprimer » (même PDF, « Ouvrir » à la place de « Pas celle-ci ») et dans « Vos lettres et offres » (« Deuxième lettre à imprimer », « Deuxième lettre : est-elle postée ? », « deuxième lettre à compléter »). Tant que la base n'a pas la table, le geste dit la phrase de l'action et rien ne change. Annulée d'office (le suivi de la lettre terminé, gagné ou perdu) : « Annulée le … : le suivi de la lettre est terminé. », « Telle qu'elle était préparée », « Revenir à la lettre » seul, sans « Modifier », « Corriger le texte », impression ni « C'est posté » ; sur la lettre, « Le suivi » le dit (« Troisième lettre annulée le … », « La revoir »).

### La lettre partie garde sa civilité

L'aperçu d'une lettre déjà partie suit la civilité et la date de son départ (`apercuAvecCivilite`, `src/lettres/apercu-civilite.ts`), comme le PDF qui la réimprime ; la civilité choisie aujourd'hui ne vaut que pour une lettre pas encore partie. Une lettre postée se réimprime depuis « Plus » (« Réimprimer la lettre (PDF) », datée du jour de la poste).

## 16. Le devis (lot 5, écrans v4)

### Une feuille qui enregistre se referme en enregistrant

Dans une feuille qui règle quelque chose (« Pour ce devis » : rabais, escompte, introduction, conditions, validité), **refermer enregistre**, comme le reste de la page du devis : ✕, Échap ou un toucher sur le voile valent « C'est noté » dès qu'un champ a changé ; rien de tapé, la feuille se ferme simplement. Rien ne se perd en silence.

- **Refusé à la fermeture** (rabais de 150 %, coupure du réseau, validité illisible, devis changé ailleurs) : la fenêtre native est déjà fermée quand la feuille l'apprend ; elle se cache le temps de l'enregistrement et **se rouvre**, la saisie intacte et le refus affiché au-dessus de « C'est noté ». Jamais une feuille « ouverte » pour la page et invisible à l'écran (`pour-ce-devis.tsx` : `ouvert && !cachee`).
- **Le refus ne vaut que pour la saisie refusée** : dès qu'un champ change, il s'efface et ✕ redevient « enregistrer » (`refusAffiche`, `pour-ce-devis-regles.ts`).
- **Le seul cas où ✕ ne garde pas** : la saisie est encore exactement celle qui vient d'être refusée. La feuille se ferme et le message de la page le dit : « Changements non gardés : le devis reste comme avant. » ; « Ne pas garder ces changements » (sous « C'est noté », seulement après un refus) dit la même chose (`aLaFermeture`).
- Un devis chez le client : la feuille « Ce devis est chez le client » prend la main (sa propre réponse) ; la feuille réglée la rend à la page.
- Le kit ne change pas : `Panneau` ferme toujours sa fenêtre puis appelle `onFermer` ; c'est la feuille qui décide d'enregistrer, de se rouvrir ou de le dire.

### L'envoi et ce qui l'interrompt

- **La relance d'un devis se fait sur sa page** (`PanneauRelance`, `relance-vue.tsx`), plus dans « À valider » : elle se lit avec la signature qui s'ajoute et le repère du lien du devis ; « Corriger le texte » (destinataire, objet, texte : `saveFollowUp`) la garde, même reproposée ; « Envoyer la relance » demande d'abord (« À …, de …. Elle partira tout de suite. »), la version corrigée comprise (« Enregistrer et envoyer ») ; sans envoi réglé, la messagerie préremplie comme dans « À valider » (« Copier le texte » si le lien ne porte pas tout), puis « La relance est partie ? » ; « Ne pas relancer » et « Renvoyer » demandent d'abord. Une adresse manquante ou un crochet resté se disent, avec la correction pour seul geste. Les refus du serveur (devis signé ou perdu) se lisent tels quels. Le comportement est celui de la relance proposée d'une lettre (`chantiers/[id]/relance-proposee.tsx`), avec les actions des relances de devis.
  - **Ce que la relecture a réglé** : une adresse vidée ou mal écrite est refusée sous le champ, « Enregistrer » et « Enregistrer et envoyer » grisés, et la confirmation dit toujours l'adresse saisie ; effacer le repère du lien est dit (« Le lien du devis ne sera plus dans la relance. », « Remettre le lien ») ; une correction en cours n'est jamais remise à zéro par la page relue (un panneau par relance) et, si la relance a changé entre-temps, l'enregistrement le dit et garde la saisie ; « est-elle partie ? » est reposée au retour de la messagerie, même après un rechargement (stockage de l'onglet, `relance-retour.ts`) ; une relance retirée parce que le devis est signé ou perdu le dit (« Le client a signé ce devis : la relance n'a plus lieu d'être. ») ; sans envoi réglé, « Régler l'envoi » mène à la carte de l'entreprise (`/entreprises/<id>#envoi`) pour un administrateur, les autres lisent qui le règle.
- **Un prix manquant réglé reprend l'envoi** : après « Donner le prix », « Retirer le poste » ou « En faire une option » lancés par « Envoyer au client », l'envoi repart de lui-même une fois le devis relu (`repriseDeLEnvoi`, `cle.ts`). Le dernier bouton (« Envoyer l'e-mail », « Créer le lien », « Je l'ai remis ») reste la seule confirmation.
- **La manière proposée d'office** (`vueDEnvoi`) : un renvoi après correction reprend celle du dernier envoi ; un premier envoi ouvre l'e-mail quand il est réglé et que le client a une adresse valable ; sinon le choix. « Autre manière » ramène toujours au choix.
- **Une question du client qui attend passe avant la relance** : l'en-tête dit « Le client a posé une question le … : répondez-lui. » et le bouton principal est « Répondre » (`questionQuiAttend`, `phraseQuestionQuiAttend` : `src/quotes/question-attente.ts`, la règle des listes). La liste et la fiche du client disent « Question du … : répondez-lui » ; l'accueil n'a qu'une ligne pour ce devis. « Question traitée » ne se défait pas ; « Répondre » reste là tant que la réponse n'est pas partie.
- **Chercher un numéro de devis** (« 2026-001 », son début, avec le sigle) : la carte des devis passe en premier (`ordreDesFamilles`) ; seul l'ordre d'affichage change.

### Le devis sur plans (dans la nouvelle interface)

- **Partir des plans se fait sur place**, dans la feuille du nouveau devis : « Partir des plans » ouvre le dépôt (choisir ou glisser ; PDF, JPEG, PNG ou WebP, 50 Mo par plan, 100 Mo en tout, 20 plans au plus), les travaux à chiffrer (dictée possible) et, depuis un chantier, le plan publié et les plans gardés du dossier. Jamais l'ancien écran.
- **Un seul geste lance la lecture** : « Créer le devis et lancer la lecture » dit ce qu'il fait, se verrouille au premier appui (`UnSeulDepart`, `nouveau/plans.ts`) et ne part jamais deux fois. Un dépôt raté ou un refus avant toute création rend la main et retire les plans déposés.
- **La lecture se suit sur la page du devis** (`CarteLecture`, `lecture-vue.tsx`) avec la phrase du serveur ; la page se met à jour seule (`SuiviDeLecture` : 4 s, puis plus lent jusqu'à 20 s, rien onglet caché, une seule relecture à la fin). « Arrêter la lecture » demande d'abord (les plans sont effacés, les postes restent).
- **Échec ou interruption : deux issues**, « Joindre les plans à nouveau » (devis repris, feuille des plans ouverte) et « Taper mes postes » (devis repris, premier poste ouvert). Plans joints illisibles sur un devis commencé : « Garder mes postes ».
- **Joindre des plans** à un devis commencé à la main : sous les postes (« Des plans ? … Joindre des plans »), dans « ⋯ » et dans « Ce que l'IA a compris » ; leurs postes s'ajoutent aux postes tapés.
- **Un devis signé reprend ce que montrait « Chantier signé »** :
  - **« La signature »** (`signature-vue.tsx`) : signé en ligne, le jour et l'heure, la signature du client (« Signature non conservée » si l'image manque), celle du patron signée d'avance quand elle est figée avec l'envoi signé, les options choisies par leur nom ; signé sur papier, on le dit à la place. C'est la seule preuve visible d'une signature en ligne.
  - **« Début des travaux »** : trois lundis proposés d'un appui (`startChoices`), la date libre, « Changer », « Effacer » (`setWorksStart`, `effacerWorksStart`) ; « Prévenir le client » ouvre la messagerie du patron avec le message prêt (`mailto:`) : il l'envoie lui-même, l'application n'envoie rien.
  - **« Itinéraire »** quand le lieu des travaux est connu.
  - Abandonnés, décoratifs : la coupe, le rang dans le mois, l'assise.
  - **Leur place** : « La signature » et « Début des travaux » viennent juste sous « Signé, donc verrouillé », avant « Chez le client » et les postes (au téléphone comme en tête de la colonne de gauche à l'ordinateur) : c'est ce qu'on vient chercher sur un devis signé.
  - **Les options signées** se lisent dans la preuve telles que le client les a vues (`optionsSignees`, `[quoteId]/options-signees.ts`), pas comme des rangs.

#### Ce que le premier passage au navigateur a réglé (17.11.2026)

- **La feuille vient à l'écran** : toucher « Partir des plans » amène le dépôt à l'écran (il s'ouvrait sous le pli au téléphone) ; un refus au lancement est amené à l'écran lui aussi. Mouvement réduit respecté.
- **Chaque refus là où l'on regarde** : un plan refusé sous la liste des plans (le fichier nommé ; « 20 plans au plus : 2 plans ne sont pas ajoutés. ») ; des travaux non décrits sous leur champ ; un refus du serveur avant création finit par « Rien n'est créé, les plans déposés sont retirés. ».
- **Ce qui est déjà là d'abord** : le plan publié et les plans du dossier passent avant le choix des fichiers ; le choix dit alors « Ajouter d'autres plans ». À l'ordinateur, « ou les glisser ici », et « Lâchez les plans ici » pendant le survol.
- **Un chemin de retour** : « Pas de plans, finalement ? Créer le devis sans plans ».
- **Une carte ne redit pas son titre** (`sansRedite`, `lecture-vue.tsx`) : « L'IA lit les plans » puis « Comptez quelques minutes… », « La lecture des plans a échoué » puis « Plan illisible. … ». Pendant la lecture d'un devis neuf, « Postes » dit « Les postes lus sur les plans viendront ici, avec vos prix. ».
- **Typographie** : une espace fine insécable avant « ? » et « ; » dans les phrases qui peuvent se couper ; un lien dans une phrase garde sa zone de toucher par son remplissage (`inline py-3`) sans gonfler l'interligne.

#### Ce que la relecture du 17.11.2026 a réglé

- **Une coupure pendant la création n'est pas un refus** (`issueDeLaCreation`, `apresVerification`, `nouveau/plans.ts`) : la réponse perdue laisse le bouton verrouillé ; l'écran dit « On ne sait pas si le devis est créé » et mène à Chantiers › Devis, jamais « Réessayer la création ». Les plans ne sont retirés qu'une fois sûr que rien n'est créé. L'écran vérifie seul (`verifierLaCreation`, `lireLeDevisDuDossier`) : un devis trouvé s'ouvre, plusieurs se listent (`DevisDuDepotListe`) ; « aucun » est revérifié trois fois, espacées (la création peut encore être en route), avant « Rien n'a été créé » et le bouton rendu ; sans réponse, « Réessayer la vérification » et « Voir dans Chantiers › Devis ».
- **Des plans qui ont déjà servi** : la phrase du serveur telle quelle (« Ces plans ont déjà servi : c'est le devis n° … »), le lien vers ce devis dessous, et ses plans ne sont pas retirés.
- **Joindre des plans prend la même pièce que Partir des plans** (`DepotDesPlans`), avec la même mise en garde sans prix et son lien vers les prix (`SansPrix`, `plans-vue.tsx`).
- **L'étape du dépôt est dite aux lecteurs d'écran** (`AnnonceDuDepot`, une zone `role="status"` toujours là), dans les deux feuilles.
- **Le suivi de la lecture ne tourne jamais en double** (une interrogation à la fois) et s'arrête si le devis a été supprimé : « Ce devis n'existe plus. », avec « Retour aux devis » (`DevisDisparu`, `lecture-vue.tsx`).
- **« Effacer » le début des travaux propose « Annuler »**, qui remet la date telle qu'elle était, même vieille de plus d'un mois (le jeton du serveur, `remettreWorksStart`).
- **« Prévenir le client » sans adresse sûre** (plusieurs adresses, caractères douteux) : le lien part sans destinataire, et on le dit (« Pas d'adresse e-mail sûre pour ce client : vous la choisirez dans votre messagerie. »).
- **L'en-tête après une correction annulée** dit « Le devis est comme le client l'a reçu, mais son lien ne vaut plus : renvoyez-le. » (`phraseRenvoi`, `cle.ts`) ; dans l'envoi, seul « Autre manière » est un lien, « Comme la dernière fois : … » se lit.


#### Pendant la préparation des plans (« Partir des plans »)

- **Le devis naît « lecture en cours »**, verrouillé, et se suit seul. Tant que les plans se préparent (plan publié, plans du dossier), la carte dit **« Les plans se préparent »** (le titre du serveur, `devis.lecture.titre`) et l'en-tête « Les plans se préparent : la lecture par l'IA commence ensuite d'elle-même. » Rien ne dit « continuer à taper ». Quand la lecture part, le suivi relit la page une fois (`etatSuivi` : « preparation » puis « en_cours »).
- **« Arrêter la préparation »** demande d'abord : « Les plans sont effacés ; le devis reste, vide, et aucun poste ne sera lu. » On ne dit pas que rien n'est payé : la lecture peut partir à l'instant où l'on touche. Après : « Préparation arrêtée : les plans sont effacés. Le devis est vide : tapez vos postes, ou joignez des plans. »
- **Une préparation ratée ou interrompue** : le devis reste, en échec, avec « La préparation des plans a échoué » (ou « … a été interrompue ») et ses deux issues. Juste après « Créer le devis et lancer la lecture », l'écran ouvre ce devis et le message dit « Le devis est créé, mais la préparation des plans a échoué : … » (`messageApresCreation`). « Rien n'est créé, les plans déposés sont retirés. » ne se dit que pour un refus avant toute création.
- **Les deux issues se nomment comme leurs boutons** (« Joindre les plans à nouveau », « Taper mes postes ») : « Plan illisible. Aucune lecture n'a eu lieu : joignez les plans à nouveau, ou tapez vos postes. » ; interrompue : « Aucun plan n'a été lu : joignez les plans à nouveau, ou tapez vos postes. » Jamais « reprenez le devis » : on y est. Le rattrapage du matin (la préparation interrompue passée en échec) ne redit ni « Préparation des plans » ni « aucun plan lu » : en-tête « La préparation des plans a échoué : elle a été interrompue avant la lecture. », carte « Elle a été interrompue avant la lecture : aucun plan n'a été lu. Joignez les plans à nouveau, ou tapez vos postes. » (`sansRedite`, `raisonDeLaPreparation`).
- **Les devis trouvés après une coupure** disent chacun « les plans se préparent » ou « l'IA lit les plans ». Les listes (Chantiers › Devis, « Vos devis ») disent la même chose que la page, avec la même règle (`lectureDuDevis`) : « Les plans se préparent », « La préparation des plans a échoué », « La préparation des plans a été interrompue ».

#### Ce que le second passage au navigateur a retouché (17.11.2026)

- **Les revérifications se comptent à l'écran** (`phraseDeReverification`, `nouveau/plans.ts`) : après le premier « aucun », « Pas de devis pour l'instant : il est peut-être encore en train de se créer. On revérifie (1 sur 3)… », puis 2, puis 3. Une même phrase pendant une trentaine de secondes faisait croire l'écran figé. Le bouton bloqué se justifie en mots simples (`BOUTON_BLOQUE`).
- **Les devis trouvés ne disent pas tous « l'IA lit les plans »** : le cadre passe du ton d'alerte au ton neutre (« Les devis sont bien créés. Ouvrez celui que vous voulez : »), et chaque devis de la liste porte son numéro en lien, puis son entreprise et son état dessous, dans une seule cible d'au moins 44 px (`DevisDuDepotListe`).
- **« Ce devis n'existe plus. » couvre la page** (`DevisDisparu`, voile et carte en bas au téléphone, au centre sur ordinateur) : en bandeau, la carte « L'IA lit les plans » et « Arrêter la lecture » restaient touchables dessous. Le seul geste proposé est « Retour aux devis », en bouton principal.

## 17. « Faire le tour » (lot 6, écran v4)

Un bouton facultatif sous la phrase du matin (`_tour/bouton-tour.tsx`, variante `encre`, 48 px) : « Faire le tour » et « 12
chantiers à décider, le plus pressé d'abord » ; absent quand rien ne presse. L'écran (`/tour`, plein écran) passe en revue, une
à la fois, douze cartes au plus : les appels d'offres à décider et les chantiers à trier qui ferment **d'ici après-demain**
(décision du patron, 17.11.2026 : `TOUR_JOURS_DEFAUT = 2`, la constante de `lecture-tour.ts` et le défaut de la base, la même valeur pour la lecture, la suite, le bouton de l'accueil et
l'écart groupé ; « Se termine bientôt » garde ses 7 jours), encore à
décider pour l'entreprise affichée (la règle de Nouveau), le jour d'échéance le plus proche d'abord, puis la meilleure note,
puis l'heure. La base choisit et range (`tour_du_jour`, `lireTourDuJour`) ; le bouton lit son total, l'écran ses lignes
(`_tour/tour-du-jour.ts`) : le même nombre.

Décisions du patron (17.11.2026) : **les bons d'abord, les mal notés en une carte** ; **« Passer » partout**. La base rend les
bons (notés 3 ou plus pour au moins une entreprise du choix, ou pas encore notés) et, à part, la carte groupée des chantiers
pressés notés 2 ou moins (`tour_du_jour`, migration `20261117470000`). Le bouton de l'accueil compte les bons, douze au plus ;
sans aucun bon mais avec des mal notés, il dit « 53 chantiers mal notés à écarter » ; ni l'un ni l'autre, pas de bouton.

- **La carte groupée**, après les cartes (ou seule) : le nombre en gros (56 px), « chantiers qui ferment d'ici après-demain,
  notés 2 sur 5 ou moins pour Chauffage » (ou « pour chacune de vos entreprises »), la liste dépliable (les cinquante premiers, « et 97 autres »), « Les
  écarter tous ? ». « Les laisser dans la liste » est le bouton principal ; « Oui, les écarter » est secondaire et, au-delà de
  vingt, en deux temps (« Confirmer : écarter les 147 »). La base écarte exactement la carte lue (son nombre, son empreinte) ;
  carte périmée : « La liste a changé : rechargez. La carte se met à jour. », rien n'est écrit, la carte se relit. Après
  l'écart, le message avec « Annuler » reste jusqu'à ce que l'on quitte la fin du tour (dix minutes au plus), souris dessus ou
  non ; « Annuler » défait tout en une écriture.

- En haut : « Quitter » (pastille blanche, toujours visible, collée en haut) et « 4 sur 12 » ; la barre d'avancement (traits
  de 5 px : faits en `action`, celui en cours à l'encre, à venir en `carte-2`).
- La carte (rayon 28 px) : « Appel d'offres, GE » et l'échéance qui dit de quoi c'est la fin (« Offre à rendre demain 12 h »,
  « L'enquête finit après-demain », orangée à 3 jours ou moins) ; le lieu en 30 px (36 sur ordinateur), **lien vers la page du
  chantier** (son retour ramène au tour, à la même carte) ; ce qui se fait ; les entreprises avec leur note sur 5 (vertes à 4
  et 5) et la raison de la meilleure ; qui a déposé (« Adjudicateur : … », « Maître d'ouvrage : … », « Requérant : … », sinon
  l'architecte). Sous 704 px de haut, la carte se resserre (une étiquette puis « +4 », objet sur deux lignes) : la question et
  les boutons restent à l'écran, et la question remonte au-dessus de la barre et du message.
- La question en 24 px nomme pour qui : l'entreprise choisie, sinon celles que « Oui » garde d'un appui (cochées d'avance,
  notées 4 ou 5) ; toutes : « pour tout le groupe ».
- Les réponses, 56 px : **Oui** (principal), **Non**, **Passer** ; dessous, en lien discret, « Revoir à une date » quand une
  date de report existe. Téléphone : une barre fixée en bas ; ordinateur : une rangée sous la question. Après chaque changement
  de carte, les appuis sont ignorés 600 ms ; pendant l'écriture, le bouton du geste dit « Enregistrement… ». Avec « Toutes »,
  « Oui » garde d'un appui pour les entreprises nommées (message « … gardé pour Charpente », « Changer », « Annuler ») ; le
  panneau « pour qui » ne s'ouvre d'office que si personne n'est nommé. « Non » ouvre les raisons seules (« Pas pour nous :
  pourquoi ? »), « pour qui » replié derrière « Modifier pour qui ». Le message reste jusqu'au geste suivant, dix minutes au
  plus ; « Annuler » dit « Ecublens est de nouveau à trier. ».
- Les cartes passées sont gardées sur l'appareil pour la journée (stockage local, lecture protégée) : « Quitter » puis revenir
  reprend où l'on s'était arrêté ; elles reviennent au tour du lendemain, ou par « Revoir les chantiers passés ».
- La fin compte juste (une décision annulée compte comme passée) : « Rien n'a été décidé. » (sans rond coché) ; « 3 décisions
  prises sur 5. » ; s'il reste des décisions pressées, « Il en reste 14 qui pressent. » et **« Continuer : les 12 suivantes »**
  en premier bouton ; « Le plus pressé est fait. » seulement quand plus rien ne presse, avec les nombres de la phrase du matin.

Second passage au navigateur (17.11.2026) :

- **Le tour en cours se garde dans l'onglet** (`_tour/en-cours.ts`, stockage de session, lecture protégée) : le nom du chantier
  puis son retour, ou « Quitter » puis revenir, reprennent le même tour à la même carte, avec son avancement (« 4 sur 12 ») et
  son bilan. Une décision annulée y compte comme passée et rejoint les passées du jour. Un tour fini ne se reprend pas.
- **La suite du tour** : quand toutes les cartes lues sont passées aujourd'hui et que la base en a d'autres, l'écran lit la
  suite (`lireSuiteDuTourAction`, lecture seule) ; jamais « Rien de pressé aujourd'hui » tant que la base compte des bons.
- **Petit téléphone** : la carte resserrée passe par la variante nommée `serre:` (`@custom-variant serre`, `globals.css`,
  moins de 704 px de haut). Règle : jamais de classe Tailwind composée dans le code (`${X}:hidden`) ; Tailwind ne produit que
  les classes écrites en entier.
- **Carte groupée** : la liste dépliée défile dans la carte (34 % de la hauteur au plus), « et 3 autres » au bout ;
  « Masquer la liste » une fois ouverte ; une carte périmée garde son message (« La liste a changé entre-temps : rien n'a été
  écarté. La carte est à jour, vérifiez le nombre. ») au-dessus de la carte relue ; la confirmation vaut pour l'empreinte lue ;
  « Annuler » de l'écart groupé le retire du bilan de la fin.
- **La fin** ne mêle plus les cartes et l'écart groupé : « 53 chantiers notés 2 sur 5 ou moins écartés. » en titre quand aucune
  carte n'a été décidée, sinon en tête du texte. « Passer » dit « il reviendra au tour de demain », comme la fin.
- **Les raisons** d'un panneau (une `Option` sans icône) ont un cadre de bouton (bord `filet`, fond `carte`, 56 px). Sur
  ordinateur, « Revoir à une date » passe sous la rangée des trois réponses.

Dernier tour de corrections (relecteur et ergonome, 17.11.2026, sans navigateur — à revoir à l'écran) :

- **La clé de l'écran** ne dépend pas d'une lecture réussie (`cleEcranTour` : le jour de la base, sinon celui de Zurich, et
  l'entreprise) : une relecture manquée après un geste garde la carte et dit « Relire ».
- **Tout passé aujourd'hui** : le tour vide dit « Vous les avez passés aujourd'hui. », « 5 chantiers ferment encore d'ici
  après-demain. » et « Revoir les chantiers passés » (jamais « Rien de pressé aujourd'hui »).
- **La fin** : « 142 chantiers ferment encore d'ici après-demain (les 12 passés compris). », « Continuer : 12 chantiers de
  plus ». Les passées qui ferment aujourd'hui sont dites à part : « 3 chantiers passés : 2 reviendront au tour de demain, 1 ferme
  aujourd'hui et ne reviendra pas. »
- **« Passer »** d'un chantier qui ferme aujourd'hui : « Chêne-Bougeries passé. Il ferme aujourd'hui à 16 h : il ne reviendra
  pas. » (« L'enquête finit aujourd'hui » pour une mise à l'enquête).
- **La question** dit « On le garde pour vos 5 entreprises ? » ; dessous, pour une mise à l'enquête, une ligne discrète
  (`encre-2`) annonce les lettres avant l'appui : « Une lettre par entreprise se prépare, pour Chauffage et Charpente. Rien
  n'est envoyé. » Rien pour un appel d'offres. Le geste ne change pas.
- **La carte groupée** : en haut « Pour finir » (pas « 12 sur 12 ») ; chaque ligne dit la commune, l'objet court, la sorte et
  l'échéance, et la note de l'entreprise choisie avec son nom (« Charpente 1/5 », jamais la 5/5 d'une autre) ; avec « Toutes »,
  la meilleure, « au mieux ». La ligne ouvre la page du chantier ; son retour ramène à la carte groupée (le tour fini est gardé
  dans l'onglet, `cleGroupee`). Ouverte, la liste remet la question à l'écran (24 % de la hauteur sur petit téléphone).
  « Annuler » de l'écart dit « Écart annulé : les 124 chantiers sont de nouveau à trier. » ; en partie, avec les nombres de la
  base (`tri_annuler_gestes`, migration `20261117500000` : un geste par entreprise) : « 4 écarts annulés, 1 l'était déjà. »,
  « Écart annulé, sauf 2 décisions reprises depuis : elles restent telles quelles. » ; un autre refus (un droit, une décision de
  l'ancien Tri, une offre déposée) : rien n'est défait, la phrase de la base telle quelle. La note d'une ligne ne compte que les
  entreprises choisies qui l'ont encore à trier (`choisie`, comme `note_tri`).
- **Une lettre qui a pu partir** (ouverte dans la messagerie, imprimée, exportée en Word) garde son chantier hors de la carte
  groupée : une carte ordinaire, même notée 2 ou moins. Elle dit pourquoi elle est là, en nommant l'entreprise de la lettre
  (`lettreAPuPartir`, `lettresAPuPartirPour`, migration `20261117510000`) : « Noté 1 sur 5 pour Charpente : il est là parce que
  sa lettre a peut-être déjà été envoyée. » ; plusieurs : « … leurs lettres ont peut-être déjà été envoyées. »
- **Le panneau « Non »** en « Toutes » nomme les bien notées : « Pour vos 5 entreprises, Charpente (5/5) comprise » (plus
  « dont 1 notée 4 ou 5 »).
- **La reprise** le dit : « Vous reprenez à la carte 4 sur 12. » (message sans action) ; le bouton de l'accueil dit « Reprendre
  le tour (4 sur 12) » quand un tour est commencé dans l'onglet (`_tour/libelle-tour.tsx`, lu après l'arrivée de la page).
- **Les raisons** du panneau « Non », dans le tour, sur deux colonnes : tout tient à 360 × 640 sans défiler.
- **La barre d'avancement** : une passée est en `filet-fort`, pas dans la couleur d'une décision.
- **Petites choses** : la commune s'affiche avec ses majuscules (« Le Vaud », « Chêne-Bougeries » ; la donnée ne change pas) ;
  le lien du lieu a une surface d'appui de 49 px ; la raison qui répète l'objet ne se montre pas.
- **Kit, règle 5** : la pause a trois causes, `survol`, `clavier`, `panneau` (`effetDeLaPause`). Un message tenu
  (`partAuToucher: false`) ignore le survol, mais le focus clavier le tient, sans plafond ; un message ordinaire se met en pause
  au survol et au clavier, 10 s au plus.

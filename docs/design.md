# Design de Yzox Command — « Chantier suisse »

Précis, clair, accueillant. **Les choses à faire d'abord**, la plus importante en premier. Des repères familiers (menu à gauche, onglets en bas au téléphone, recherche ⌘K), et une personnalité qui tient à quelques choix voulus : le bouton principal à l'encre, le jaune chantier, les titres légèrement condensés, le logo Yzox Command, les barres de score, le mètre du Tri, le sceau des entreprises. Pas de décoration.

**Le Jeu de plans** (v3.3) : toute l'application parle la langue du Tri et de l'espace client. Des cartouches à filets dont chaque case est un vrai filtre ou porte l'objet de la page (§ 7), et des dessins qui portent chacun **un nombre vrai** : la parcelle (§ 14), la coupe du devis et le mur de l'année (§ 5). **Trois signes seulement** : le trait de cote, la hachure de matière, le point jaune. Un beau dessin d'un chiffre faux est pire qu'un tableau laid : les chiffres passent avant tout dessin (« Mêmes nombres partout », § 7).

Ce document est la règle à suivre pour toutes les pages, y compris celles que voit le client (§ 12). Les noms de classes et de props sont exacts : copiez-les.

---

## 1. Couleurs

Les jetons sont définis dans `src/app/globals.css` (variables CSS, mode sombre automatique selon l'appareil) et utilisables comme classes Tailwind : `bg-surface`, `text-muted`, `border-line`, `bg-signal`, etc.

| Jeton | Clair | Sombre | Usage |
|---|---|---|---|
| `bg` | #F1F2EE | #0F1113 | Fond de page (« béton clair »). Déjà appliqué au `body`. |
| `surface` | #FFFFFF | #171A1D | Panneaux, champs, menus. |
| `surface-2` | #F6F7F4 | #1E2226 | Survol de ligne, fonds secondaires, titres de jour dans une liste. |
| `line` | #E3E5DF | blanc 8 % | Filets (bordure de panneau, séparateurs de liste). |
| `line-strong` | #CDD0C8 | blanc 14 % | Bordure des champs et des boutons secondaires. |
| `fg` | #17191C | #ECEEF0 | Texte principal, titres. |
| `fg-2` | #3B3F45 | #C4C8CD | Texte secondaire important (valeurs, libellés). |
| `muted` | #656A72 | #8D939A | Descriptions, informations annexes. Contraste AA. |
| `faint` | #9A9FA6 | #5F656C | **Jamais pour du texte à lire** : icônes de Meta, placeholders, désactivé. |
| `ink` (+ `ink-hover`) | #17191C (#2A2D32) | #ECEEF0 (#FFFFFF) | « Encre » : le bouton principal, dans les deux modes ; ce qui est actif (ci-dessous). |
| `on-ink` | #FFFFFF | #111316 | Texte sur l'encre. |
| `bande-connexion` | #17191C | #17191C | Bande de la connexion au téléphone : encre fixe, foncée dans les deux modes (`ink` devient clair en sombre). |
| `accent` (+ `accent-hover`, `accent-soft`) | #1F4FD8 | #7FA2FF | « Bleu plan » : liens, focus, sélection, cases « gardé » du Mètre, barres de score. Plus jamais le bouton principal ni l'élément actif. |
| `signal` (+ `signal-soft`, `on-signal`) | #FFCE1F | #FFD43B | « Jaune chantier » : aujourd'hui, nouveau, à traiter. **Toujours avec un texte `text-on-signal`**, jamais comme couleur de texte sur blanc. |
| `success` / `success-soft` | #137545 | #4CC38A | Gagné, réussi, valide. |
| `warning` / `warning-soft` | #A15C00 | #F2B441 | Attention (bientôt échu, information manquante). |
| `danger` / `danger-soft` | #C2331F | #FF7A66 | Erreur, retard, suppression. |
| `on-solid` | #FFFFFF | #111316 | Texte sur un fond plein `accent`, `success` ou `danger`. |

**La couleur porte un sens, rien d'autre.** Encre = l'action principale, ce qui est actif. Bleu = un lien, le focus, une sélection. Jaune = aujourd'hui, nouveau ou à traiter. Vert = gagné. Orange = attention. Rouge = erreur, retard, destructif. Aucun dégradé décoratif, aucune lueur.

- Fond plein + texte : `bg-ink text-on-ink` (bouton principal), `bg-accent text-on-solid`, `bg-success text-on-solid`, `bg-danger text-on-solid`, `bg-signal text-on-signal`.
- Fond doux + texte : `bg-accent-soft text-accent`, `bg-success-soft text-success`, `bg-warning-soft text-warning`, `bg-danger-soft text-danger`.
- Les anciennes classes `text-white` sur un bouton deviennent `text-on-solid` (sinon illisible en sombre).
- **Bouton principal à l'encre** dans les deux modes (`Button variant="primary"` : `bg-ink text-on-ink hover:bg-ink-hover`) : encre sur béton 15,9:1 ; en sombre, encre claire et texte foncé (`on-ink` sur `ink` ≥ 15:1).
- **Actif = encre** : l'onglet actif de la barre d'onglets (trait de 2 px au-dessus), l'élément actif de la barre latérale (feuille blanche à filet, texte `fg`), la case active d'un cartouche (filet d'encre de 2 px en haut, `shadow-[inset_0_2px_0_var(--ink)]`) et l'onglet actif de `FilterTabs` (soulignement `border-ink`). Le bleu ne marque plus ce qui est actif.
- **Jaune plein = aujourd'hui** : « Aujourd'hui » de la `Deadline`, la case suivante du Mètre (le chantier du jour à décider), le fond d'une marque de la Carte dont un chantier pertinent ferme aujourd'hui. Exceptions écrites : les pastilles de comptage (`CountBadge` de la coque, « 2 prêts à partir » du Tri : le travail du jour) et la marque. « Demain » et J-2 à J-7 sont en jaune doux (`bg-signal-soft`).
- **Point jaune** : le signe du moment présent, un rond `bg-signal` cerclé (`ring-surface` ou `ring-ink`) : repère du jour de la `Cote`, point qui glisse pendant l'attente d'un lien du menu (§ 6), point de 8 px d'une marque de la Carte dont un pertinent ferme d'ici 7 jours.

### Portée `.vitrine` : l'encre de l'entreprise

L'espace client du devis et son aperçu (§ 12) ne portent pas les couleurs de Yzox. Leur `<main className="vitrine">` (et le bandeau de l'aperçu) redéfinit l'accent et l'encre dans `globals.css` ; `vitrineStyle(company)` y pose `--vitrine-brand` quand l'entreprise a une couleur.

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
- Les autres jetons (fonds, filets, `success`, `warning`, `danger`, jaune) ne changent pas. Le bleu Yzox n'apparaît jamais côté client.
- **Rien d'autre n'y change de taille** : `--control-h` et `--control-h-primary` y restent à 40 px (les hauteurs au doigt du § 10 ne s'y appliquent pas), les titres de panneau à 17/24 (`--panel-title-size`, `--panel-title-leading`) et la hachure du sceau à 35 % (`--sceau-hachure`). Les boutons à hauteur fixée (`h-12`, `h-11` de la barre d'actions) gardent la leur.
- **Pas de couleur de métier ni de marque dans l'application interne** : la couleur de l'entreprise ne sert que dans `.vitrine`. Ailleurs, les entreprises se distinguent par leur hachure (`Matiere`) et leur `Sceau`, toujours sans couleur.
- Seules couleurs écrites en dur, avec `.vitrine` : les plaques blanches (`bg-white`) sous un logo ou une signature, et les filets fixes du cadre de signature (#CDD0C8), dans les deux modes (§ 12).

## 2. Typographie

Une seule famille : **Instrument Sans** (variable, graisse et largeur), chargée dans `src/app/layout.tsx`. Le `body` est en 15 px / 1,55.

| Rôle | Classes | Taille |
|---|---|---|
| Titre de page (h1) | `font-display text-page-m lg:text-page` | 28/36 px téléphone, 30/36 px ordinateur |
| Titre des pages du client | `font-display text-page-sm` | 24/30 px (« Ce lien n'est plus valable », « Merci pour votre confiance ») |
| Titre de panneau (h2 de `Panel`) | `font-display text-panel` | 19/26 px (17/24 dans `.vitrine`) |
| Titre de section (h2 hors panneau, titre de carte) | `font-display text-section` | 17 px, semi-gras |
| Chiffres de cote | `font-cote` | 75 % de largeur, 600, chiffres tabulaires ; 20 px et plus, sauf marques de la Carte (§ 6) |
| Texte courant | `text-body` (ou rien : c'est la taille du body) | 15 px |
| Petit texte | `text-small` | 13 px |
| Micro (pastilles, groupes du menu) | `text-micro` | 12 px |

- `font-display` = largeur 88 %, graisse 600, interlettrage serré. Les `h1`, `h2`, `h3` sont déjà condensés par défaut.
- `text-page-sm` ne change pas : il reste aux titres des pages du client, au h1 du Tri au téléphone (§ 11) et, au téléphone, au titre de plus de 80 caractères de la fiche du lieu (§ 6, pour que « Pour vos entreprises » reste dans le premier écran). Les autres h1 de l'application sont en `text-page-m`.
- **Chiffres de cote** (`font-cote`, utilitaire de `globals.css` : `font-stretch: 75%`, graisse 600, `tabular-nums`, interlettrage 0,01 em ; l'axe de largeur d'Instrument Sans est déjà chargé, aucune police de plus) : **seulement pour des nombres de 20 px et plus** (cases « nombre » d'un cartouche, `Montant` à partir de `l`, coupe, mur). Exception : le nombre des marques de la Carte (canton et commune, `.map-mark-count`) et de la pastille de sa légende, en chiffres de cote 13 px (11 px dans la légende), parce qu'un nombre de 20 px ne tient pas dans une marque de 28 px (§ 6). Une case « objet » d'un cartouche (commune, client, état) reste en texte courant ; un montant plus petit reste à 100 %.
- **Chiffres tabulaires** (`tabular-nums`) pour les nombres, montants, dates, n° de dossier.
- **Casse de phrase partout** : « Dernier chantier gagné », pas « Dernier Chantier Gagné ».
- **Titres de projet** : toujours `displayHeading(p, { max? })` (`src/lib/sentence-case.ts`), seule entrée à l'écran (Projets, Agenda, Tri, palette, fiche du lieu et son onglet, plan du jour, lettres d'À valider, Suivi). Un titre « crié » par la source (plus de 60 % de capitales sur au moins 8 lettres, `isShouting`) passe en casse de phrase (`sentenceCase`), en gardant la commune, les sigles connus (CFC, SIA, EMS, CID, CHUV…), les unités (kV, kWh, MW) et les mots qui contiennent un chiffre (« SF6 ») ; la donnée ne change pas. Limite acceptée : un nom propre hors commune perd sa capitale. `max` coupe sur une ligne avec « … ».
- **Dates à l'écran** : « 1er nov. » (`shortDate`, l'année seulement si ce n'est pas celle d'aujourd'hui), « 1er novembre 2026 » (`longDate`) et « 1er novembre 2026 à 1 h 15 » (`longDateTime`, heure de Zurich), tous de `src/lib/format.ts`. Une heure s'écrit toujours par `clockLabel` : « 19 h », « 9 h 05 » (heure pleine sans minutes ; plus de « 19 h 00 » ni de « 11:00 », Agenda et pastilles d'échéance compris). Plus de « 01.11.2026 » ni de « 1 nov. » à l'écran : `formatDate` et `formatDateTime` restent aux PDF, e-mails, fichiers Excel et notes enregistrées en base.
- **Nombres** : décomptes « 1'061 » par `formatCount` (`src/estimates/numbers.ts`, même écriture au serveur et au navigateur), jamais `toLocaleString` ; taux « 75 % » par `formatRate` (espace insécable ; « — » sur un total nul).
- **Espaces insécables** (U+00A0) : après « CHF » et avant « HT » ou « TTC » (posées par `Montant`), et avant « : » dans les textes courts qui peuvent passer à la ligne (sous-lignes de cases, ligne du lot de l'Agenda, « Il manque : », légende de la Carte) ; dans une heure et après le « à » qui la précède (« hier à 19 h 01 », posées par `clockLabel`, `relativeDateTime` et `longDateTime`) : l'heure ne se coupe jamais en fin de ligne.
- Les champs passent en 16 px au téléphone (`text-base`, pas de zoom iOS) : déjà dans `inputClass`.

## 3. Formes, espaces, profondeur

- Rayons par niveau : `rounded-control` (10 px, boutons et champs), `rounded-row` (12 px, lignes et blocs dans un panneau), `rounded-panel` (16 px, panneaux et fenêtres). Pastilles : `rounded-full`.
- **Pas d'ombre au repos.** Un filet (`border border-line`) ou rien. L'ombre `shadow-overlay` est réservée à ce qui flotte (menus, palette, feuilles) et déjà appliquée par `Menu`, `Dialog` et `Sheet`.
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

Tout s'importe depuis `@/components/ui` (ou le fichier précis). Les composants sans état fonctionnent dans les pages serveur ; `Dialog`, `Sheet` et `Menu` sont des composants client.

### Button, ButtonLink, buttonClass — `button.tsx`

```tsx
<Button variant="primary" icon={<Send aria-hidden />} loading={pending} onClick={send}>Envoyer</Button>
<Button type="submit" variant="primary" loading={pending}>{pending ? "Enregistrement…" : "Enregistrer"}</Button>
<ButtonLink href="/a-valider" size="sm">Relire</ButtonLink>
<a href={url} target="_blank" rel="noreferrer" className={buttonClass({ variant: "secondary", size: "sm" })}>Source officielle</a>
```

- `variant` : `primary` (l'action principale, **une seule par zone**, à l'encre dans les deux modes), `secondary` (défaut), `ghost` (action discrète), `danger` (supprimer, retirer), `success` (tout geste qui fait partir quelque chose : valider et envoyer, ouvrir dans ma messagerie, créer le lien de signature, noter un devis remis en main propre).
- `size` (jetons `--control-h` et `--control-h-primary` de `globals.css`) : `md` (défaut : 40 px à la souris ; au doigt, `pointer: coarse`, 44 px, et 48 px pour `primary`), `sm` (44 px au doigt, 40 px à la souris, 32 px à la souris dès 1024 px) ou `lg` (48 px partout).
- **Hauteur fixée par l'appelant** : `cn` ne fusionne pas les classes ; `buttonClass` n'émet donc pas la hauteur de la taille quand `className` en contient une (`h-12`, `max-sm:h-12`, `h-full` ; pas `min-h-11`), testé par `button.test.ts`. Les `h-12` du Tri, de « Maintenant » et de l'espace client, et le `h-11` de sa barre d'actions, gardent ainsi leur hauteur. Une hauteur écrite autrement (`size-12`) n'est pas reconnue.
- `loading` : roue + `aria-busy` + désactivé. `icon` : avant le texte. `type` vaut `"button"` par défaut : mettre `type="submit"` dans un formulaire.
- Le texte dit ce que fait le bouton : « Envoyer », « Préparer les brouillons », « Supprimer le document ». Pas de « → » ajouté.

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
<Badge tone="warning" dot>Destinataire à compléter</Badge>
<Badge tone="signal">Nouveau</Badge>
<CountBadge value={toValidate} label="à valider" />
```

- `tone` : `neutral` (défaut), `accent`, `signal`, `success`, `warning`, `danger`. `dot` ajoute un point de couleur.
- `CountBadge` : compteur jaune rond, rien si 0.
- Correspondance des anciennes pastilles : `bg-success-soft text-success` → `tone="success"`, etc. `STATUS_BADGE` des documents → `{ valide: "success", bientot: "warning", expire: "danger", sans_date: "neutral" }`.

### ScoreBadge, ScoreBars, SCORE_LABELS — `score.tsx`

```tsx
<ScoreBadge score={match.score} />            // barres + « Très pertinent »
<ScoreBadge score={2} showLabel={false} />    // barres seules (libellé lu par les lecteurs d'écran)
```

Score 3 « Très pertinent », 2 « Pertinent », 1 « Possible » : trois barres verticales (4 px de large, 6/10/14 px de haut), remplies 3/2/1 en bleu. Le libellé donne son poids à la ligne : « Très pertinent » en `fg` semi-gras, « Pertinent » en `fg-2`, « Possible » en `muted`. Remplace les pastilles vertes de score.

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

`<Notice tone="neutral|success|warning|danger" icon={…}>` : information d'état dans un panneau (lecture en cours, réussite, échec, avertissement), sur fond doux, icône à gauche. Pas un message de formulaire : pour ceux-là, `FormMessage`.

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
- Champs (`inputClass`, `selectClass`, `fileClass`) : hauteur des commandes (`h-(--control-h)` : 40 px, 44 px au doigt), rayon 10, bordure `line-strong`, anneau de focus bleu 3 px. `aria-invalid` passe la bordure en rouge.
- `selectClass` dessine sa flèche par l'utilitaire `select-chevron` de `globals.css` (chevron de 16 px à 12 px du bord droit, trait de la valeur de `muted` de chaque mode) : sans elle, une liste ressemble à un champ à remplir, surtout au téléphone où rien ne la révèle au survol. Pas d'URL de données dans une classe arbitraire : ses espaces la coupent en plusieurs classes que Tailwind ne génère pas.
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
<Deadline date={p.offer_deadline} label="Délai d'offre" />   // « Délai d'offre J-3 »
<Deadline date={p.inquiry_end} label="Fin d'enquête" />
```

- `date` : jour `AAAA-MM-JJ` ou instant ISO (l'heure va dans l'info-bulle). `label?`, `today?` (jour suisse, sinon calculé), `className?`.
- Gradation d'urgence : passé, « Dépassé » en rouge ; aujourd'hui, « Aujourd'hui » en jaune plein avec une horloge et l'heure si elle est connue (« Aujourd'hui 11 h ») ; demain, « Demain 10 h 30 » en **jaune doux** (`bg-signal-soft text-on-signal dark:text-signal`, horloge et heure comprises : jaune plein = aujourd'hui) ; 2 à 7 jours, « J-3 » en jaune doux ; plus loin, la date courte (« 1er nov. », `shortDate`). Info-bulle et phrase lue : « dimanche 1er novembre 2026 ».
- Le libellé dit de quoi il s'agit (« Délai d'offre », « Fin d'enquête ») : jamais un mot seul comme « Offres ».

### Cote — `cote.tsx`

```tsx
<Cote start={p.published_on} end={p.inquiry_end} endLabel="Fin d'enquête" today={today} />
<Cote start={p.published_on} end={windowEnd} endTime={p.offer_deadline} endLabel="Délai d'offre" today={today} />
<Cote start={p.published_on} end={null} endLabel="Fin d'enquête" startLabel="Déposé le" today={today} />   // Genève
```

La fenêtre d'un chantier dessinée comme une cote de plan, en CSS seul : ligne de 1 px `fg-2`, traits d'extrémité obliques de 10 px, et un rond jaune de 10 px (`bg-signal ring-2 ring-surface`) pour aujourd'hui, placé en proportion entre le début et la fin. Dessous, « Publié le 24 oct. » à gauche et `<Deadline>` à droite.

- `start` et `end` : jours `AAAA-MM-JJ` (ou instants ISO). `endTime?` : l'instant exact du délai, passé à `Deadline` (« Aujourd'hui 11 h »). `today` : jour suisse, obligatoire (le calcul est fait au rendu, sans horloge cachée). `startLabel?` : « Déposé le » pour Genève (défaut « Publié le »). `className?`.
- Sans fin connue : la ligne finit en tirets, sans trait d'extrémité à droite, avec « Fin d'enquête non publiée » en `muted` (autre libellé : « Délai d'offre : date non publiée »). Le repère est alors au milieu : rien à mesurer.
- Fin dépassée : repère collé à droite, ligne en `danger`.
- Lecteurs d'écran : le dessin est masqué et une phrase complète est lue (« Publié le 24 octobre, fin d'enquête le 27 novembre, dans 25 jours. »).
- Les deux libellés passent l'un sous l'autre sous 360 px, ou dès qu'ils ne tiennent plus sur une ligne. Composant sans état : utilisable dans une page serveur comme dans un composant client.
- `size="sm"` (`<Cote size="sm" … />`) : la ligne seule, de 11 px, repère jaune de 8 px, **trait en `line-strong`** (et non `fg-2` : trente doubles traits sombres sous les filets d'une liste deviendraient l'élément le plus contrasté), sans les deux libellés dessous (la phrase lue reste). C'est la colonne vertébrale des lignes de Projets et des lettres d'À valider. L'appelant ne la pose pas sans fin connue (enquêtes genevoises), pour une fenêtre close ni pour un appel d'offres sans date de publication.

### Metre — `metre.tsx`

```tsx
<Metre target={tri.target} segments={tri.segments} />                                   // carte « Maintenant » de l'accueil
<Metre target={tri.target} segments={tri.segments} size="sm" className="max-w-80" />    // ligne de « Ensuite »
<Metre target={progress.target} segments={progress.segments} current={Boolean(card)} /> // en-tête du Tri
```

Le lot de chantiers du jour dessiné comme un mètre de chantier : une case par chantier (`target`, 20 au plus) sur une rangée `flex gap-[2px]`, de 12 px de haut (`size="lg"`, défaut) ou 6 px (`sm`), coins de 2 px.

| Case | Rendu |
|---|---|
| gardé (`garder`) | `bg-accent` |
| écarté (`ecarter`) | `bg-line-strong` |
| plus tard (`plus_tard`) | filet tireté `border border-dashed border-line-strong` |
| suivante à décider (`current`, vrai par défaut) | `bg-signal` (jaune chantier) |
| reste | `bg-surface-2` et filet `line` |

- `segments` : les décisions du jour dans l'ordre (`TriDecision[]`, de `TriProgress` dans `src/today/types.ts`). Sur `/tri`, celles du serveur plus celles de la page ; une annulation retire la sienne.
- En `lg`, graduations « 5 10 15 20 » sous la rangée (`text-micro text-muted tabular-nums`), tous les 5 jusqu'à `target` ; aucune en `sm`.
- `role="progressbar"`, `aria-valuenow` = cases remplies, `aria-valuetext` « 7 chantiers triés sur 20 ». Rien n'est rendu si `target` vaut 0.
- `cranIndex?` (Tri seulement) : la case à cet indice, qui vient d'être remplie, se remplit d'un cran à son apparition (`animate-cran`, 120 ms en 3 pas, une fois) ; une annulation la retire sans animation. Sans `cranIndex`, rien ne bouge (accueil). Aucun mouvement avec la réduction des animations.
- La ligne qui l'accompagne dit toujours la même chose : « 7 sur 20. Encore 13 pour finir les 20 du jour. » (§ 7, § 11).

### SiteThumb — `site-thumb.tsx`

```tsx
<SiteThumb lat={card.lat} lon={card.lon} label={card.commune} className="h-36 lg:h-52" />              // carte du Tri
<SiteThumb lat={win.lat} lon={win.lon} label={win.place} zoom={18} className="h-[120px] lg:h-40" />   // Dernier chantier gagné
```

Vue aérienne SWISSIMAGE de swisstopo autour du chantier (WMTS en projection web, `wmts.geo.admin.ch`, comme le fond de la Carte). Le point est calculé en pixels globaux Web Mercator et centré dans le cadre ; une grille de 5 × 3 tuiles de 256 px le couvre jusqu'à 1024 × 512 px.

- `zoom` (`16 | 17 | 18`) : 17 par défaut (environ 0,8 m par pixel en Suisse romande, le quartier : carte du Tri) ; 18, deux fois plus près, pour la parcelle : couverture de l'espace client, « Chantier signé », « Dernier chantier gagné », ligne « Lieu des travaux » du devis, fiche du lieu (17, puis 16, seulement quand la parcelle ne tient pas dans le cadre au zoom 18, § 14).
- **Exception d'image** : c'est une photo réelle, sans voile, dégradé ni filtre, même en mode sombre. Croix de visée au centre (trait `fg` de 2 px, liseré `surface`) et pastille « © swisstopo » en bas à droite, obligatoire. Utilisations permises : § 11, « Exception d'image ».
- La hauteur se donne par `className` (144 px au téléphone et 208 px sur ordinateur sur la carte du Tri, 120 et 160 px dans « Dernier chantier gagné », carré au téléphone et 320 px sur ordinateur à côté de la parcelle, 220 à 360 px en couverture ou seule sur la fiche du lieu ; au plus 512 px). Sous 512 px de large (requête de conteneur), les deux colonnes extérieures sont masquées et ne sont jamais chargées (`loading="lazy"`).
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
- `size` : 20 et 24 (`MetaItem`, lignes de Projets, ligne du lot de l'Agenda, lettres d'À valider, palette, « Par entreprise » des Statistiques, « Pour vos entreprises »), 28 (« Chantier signé »), 40 (défaut : liste et fiche des entreprises, en-tête de l'espace client, aperçu du champ « Lettres du sceau ») ou 96 (couverture de l'espace client, panneau « Vitrine client », « Chantier signé » sans lieu ni coupe). Lettres de 15 unités pour 1 ou 2 caractères, 13 pour 3, 11 pour 4. **Petit sceau** à 20 et 24 px : plaque pleine largeur (36 × 22 unités), lettres de 22 unités (18 pour 4) plus condensées (75 %), sans repères d'angle, qui n'y seraient que du bruit : à 20 px, des capitales d'au moins 7 px.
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

Pour la page Statistiques (chiffres séparés par des filets, pas de cartes ; nombres par `formatCount`). Pas d'autre « chiffre héros », sauf les montants qui portent une décision, tous par `Montant` (ci-dessous) : « Maintenant » sur l'accueil (28 px), `Stakes` et les totaux du Suivi (20 px), les cases « nombre » des cartouches (24 px) et « Chantier signé » (44 px). Toujours des montants réels (acceptés, notés dans le suivi ou calculés sur le devis), jamais une estimation.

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
<Montant value={20517.65} tax="TTC" size="xxl" />                 // « Chantier signé »
```

| `size` | Classes | Rôle |
|---|---|---|
| `s` | `text-small font-medium tabular-nums` | lignes denses |
| `m` (défaut) | `text-body font-medium tabular-nums` | lignes, « Ensuite », Suivi |
| `l` | `font-cote text-[20px] leading-[26px]` | `Stakes`, totaux du Suivi, mur, cote totale de la coupe |
| `cartouche` | `font-cote text-[24px] leading-[30px]`, à toutes les tailles | cases « nombre » d'un cartouche (28 px rivaliserait avec le h1) |
| `xl` | `font-cote text-[28px] leading-8` | « Maintenant » |
| `xxl` | `font-cote text-[44px] leading-[48px]` | « Chantier signé » |

- **Jamais coupé** : `whitespace-nowrap`, espace insécable après « CHF » et avant la taxe. « HT » ou « TTC » toujours écrit, en `text-small font-medium text-muted` à largeur normale, **sans exception** (le mur compris). `value` nul : rien n'est rendu. `round` : arrondi au franc. La couleur du nombre est celle du parent.
- `formatChf` reste le seul formateur, au serveur comme au navigateur : `formatChf(17915.5)` donne « CHF 17'915.50 », `formatChf(17915.5, { round: true })` « CHF 17'916 », `formatChf(20000)` « CHF 20'000 » (un montant entier s'écrit sans centimes). « CHF » toujours devant, apostrophe des milliers, point des centimes (`formatAmount`, sans `Intl`).
- **Un devis accepté a partout le même montant** (`src/quotes/amounts.ts`) : pour la version que le client a signée, `quoteAmounts` rend le HT et le TTC acceptés (`accepted_net`, figé à la signature, et `accepted_gross`), et `displayPositions` les lignes qui font ce HT (les totaux enregistrés, sinon les recalculés) ; pour une autre version, le calcul de la version courante. `wonNet` (HT accepté, sinon noté dans le suivi, sinon total) sert au Suivi, aux listes et aux classements. Jamais un recalcul qui diffère d'un centime : MS 2026-002 vaut CHF 18'980.25 HT et 20'517.65 TTC à l'accueil, sur « Chantier signé », au Suivi, dans la liste et la fiche du devis, au PDF interne, sur la page du client et dans l'aperçu.

### PageCartouche, CartoucheCells, cartoucheClass — `page-cartouche.tsx`

```tsx
<PageCartouche title="Projets" label="Projets en chiffres" cells={[
  { label: "Pertinents", value: formatCount(1061), href: listHref({ vue: undefined }), active: vue === "pertinents" },
  { label: "Ferment d'ici 7 jours", value: formatCount(176), href: listHref({ vue: "ferment" }) },
  { label: "Collectés aujourd'hui", value: 0 },
  { label: "Tous", value: formatCount(1525), href: listHref({ vue: "tous" }) },
]} />
<PageCartouche title="À valider" label="À valider en chiffres" columns="3" actionsInline actions={<PrepareButton />}
  cells={…} view={view && { label: "Bloqués", clearHref: "/a-valider" }} help="Les brouillons sont préparés chaque matin…" />
<CartoucheCells label="Le devis en bref" cells={[{ label: "Devis n°", kind: "objet", value: "2026-002" }, …]} />
```

En-tête de page à cartouche, comme au bas d'un plan : la rangée du retour (8 px dessous, comme `PageHeader`), `media` (images de la fiche du lieu), `lead` (sceau de 40 de la fiche entreprise) et le h1 (`font-display text-page-m lg:text-page`), `meta`, `actions`, puis 2 à 4 cases et `below`. **Seulement là où chaque case est un vrai filtre ou porte l'objet de la page** (§ 7) ; ailleurs, `PageHeader`.

- `CartoucheCell` : `label` (`text-small text-muted`), `value`, `kind` (`nombre`, défaut : chiffres de cote 24/30 à toutes les tailles ; `objet` : `text-body font-medium text-fg truncate`, titre complet en `title`, comme le cartouche de la carte du Tri), `sub?` (sous-ligne `text-small text-muted`), `href?` (la case est un filtre), `active?` (`aria-current="true"`, filet d'encre de 2 px en haut).
- Filets : `cartoucheClass` (`grid gap-px overflow-hidden rounded-panel border border-line-strong bg-line`, chaque case sur `bg-surface`) : les filets naissent des espaces d'un pixel, bien placés aussi dans une grille 2 × 2. Même classe pour `Stakes`. Deux colonnes au téléphone, puis 2, 3 ou 4 dès 640 px ; une case seule sur sa dernière rangée prend les deux colonnes. `columns="3"` : trois colonnes dès 360 px, valeurs de 20 px, libellés sur une ligne (À valider).
- **Case-filtre** : la case active mène à la page sans `vue` (un second toucher montre tout) ; une case à 0 n'est pas un lien (rien à filtrer), elle affiche « 0 » avec sa sous-ligne habituelle. Survol `bg-surface-2`, anneau de focus à l'intérieur (`focus-visible:outline-offset-[-2px]`).
- `view` : un filtre posé donne la ligne « Vue : Bloqués. Tout afficher » sous les cases. `below` : pleine largeur sous les cases (Cote de la fenêtre). `help` : `<details>` « Comment ça marche » à la place de la phrase grise de description, sur la ligne de `meta` ; ouvert, il prend sa rangée. `label` : nom de la section des cases (« Projets en chiffres »).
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

- **Pierre** : une par affaire gagnée, 28 px de haut, 2 px d'écart, 6 px de large au moins, largeur proportionnelle au HT dans la largeur du mois ; le mois le plus lourd prend toute la largeur, les autres en proportion. Hachure de la matière de l'entreprise (masque `fg-2`) ; **signé en ligne : contour plein d'encre** de 1,5 px ; **noté gagné à la main : tireté**. Libellé du mois à gauche (« nov. », `text-small text-muted`), total à droite en `<Montant size="l" round tax="HT">`.
- **Mois sans gain** : les mois vides consécutifs forment un seul bloc (`WallGap`) : un filet de 2 px `line-strong` par mois au pas de 4 px, une seule étiquette (« janv. à sept. », « juin » pour un mois seul) et « Rien » à droite. Neuf mois vides font 36 px, pas un échafaudage vide.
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

Props : `trigger`, `label` (nom accessible), `placement?` (`bottom-end` défaut, `top-start`, `top-stretch` : au-dessus du bouton et à sa largeur exacte, pour le menu du compte dans la barre latérale), `className?`, `triggerClassName?`. Flèches, Échap, clic extérieur gérés. `menuItemClass` et le bouton « Fermer » de `Dialog` ont la hauteur des commandes (44 px au doigt).

### Brand, BrandMark — `brand.tsx`

`<Brand />` (marque + « Yzox Command », lien vers l'accueil ; `href={null}` sans lien ; `size="lg"` ; `tone="on-ink"` : nom en blanc, « Command » à 70 %, pour la bande d'encre fixe de la connexion, `bg-bande-connexion`). `<BrandMark />` : le logo de l'application (`src/components/ui/brand-logo.png`, carré sombre aux coins arrondis et transparents). Icônes d'onglet et d'écran d'accueil : `src/app/icon.png` et `src/app/apple-icon.png`. Logo réservé à l'application : les devis portent le logo de l'entreprise, ou son `Sceau` sur la page du client (§ 12).

### Utilitaire `cn` — `cn.ts`

`cn("a", cond && "b")` assemble des classes. `className` passé à un composant sert à la mise en page (marges, largeur), pas à changer ses couleurs.

## 6. Structure de l'application

- **Ordinateur (≥ 1024 px)** : menu latéral de 248 px **sur le béton** (`shell/sidebar.tsx` : `bg-bg`, filet `border-line` à droite, plus de panneau blanc), groupes « Au quotidien », « Prospection », « Gestion », puis Paramètres et le menu du compte. L'élément actif est une feuille blanche à filet (`bg-surface border border-line-strong font-medium text-fg`, icône `text-fg`) ; les autres en `text-fg-2` (icône `text-muted`, bordure transparente : le texte ne bouge pas d'un pixel), survol `bg-surface/70` ; éléments de la hauteur des commandes (44 px au doigt). Barre du haut avec la recherche (⌘K / Ctrl K).
- **Téléphone (< 1024 px)** : barre du haut (marque, puis « Rechercher » et « Mon compte », ronds de la hauteur des commandes, `size-(--control-h)` : 44 px au doigt) et **barre d'onglets en bas** : Accueil, Tri, À valider, Suivi, Plus. Onglet actif à l'encre (`text-fg`, icône comprise) avec un trait de 2 px au-dessus (`before:bg-ink`) ; les autres en `text-muted`. « Plus » ouvre la feuille « Menu » : en tête, « Nouveau devis » en bouton d'encre pleine largeur de 48 px (`NEW_QUOTE_ITEM`, `/devis/nouveau`, `FilePlus2` : au téléphone, l'accueil ne montre pas ce bouton) ; puis, sous les mêmes titres de groupe que la barre latérale (« Au quotidien », « Prospection », « Gestion »), une **liste** de lignes de 48 px (icône `text-muted` ; ligne active `bg-surface-2 font-medium text-fg`), Projets en tête de « Prospection » ; puis Paramètres et le compte. « Plus » est l'onglet courant (`aria-current`) des pages qu'il ouvre, `/devis/nouveau` compris. Le contenu a déjà une marge basse : rien ne passe sous la barre. Un élément collé en bas (`sticky`) au téléphone se place au-dessus de la barre avec `bottom-[calc(var(--tab-bar-height)+1px+env(safe-area-inset-bottom))] lg:bottom-0` (`--tab-bar-height` défini dans `globals.css`).
- **Pastilles du menu** (`CountBadge`, jaune) : `badge: "toTriage"` sur « Tri » : le **reste des 20 chantiers du jour** (`TriProgress.remaining`), jamais plus de 20 ; la pastille, la chose « Tri » de l'accueil et le mètre du Tri disent le même nombre. `badge: "toValidate"` sur « À valider » : **« Peuvent partir » + « Relances »** de la page À valider, soit les brouillons qui peuvent partir (`drafts_sendable`, la seule définition, § 7), les messages communs prêts ou à poster et les relances à valider. Les deux viennent de `getDayCounts()` (`src/today/request.ts`, fonction SQL `day_counts` : tous les décomptes du jour en un aller-retour, 45 à 62 ms mesurés, cible 150 ms), lu par `src/app/(app)/layout.tsx` à chaque page (`counts`, passé à `Sidebar` et `TabBar`) et partagé avec la page qui le lit aussi (accueil, Tri : cache de React). En cas d'échec, l'erreur est journalisée et les pastilles tombent à zéro, sans bloquer la page.
- **Icône de l'application** : le nombre de choses à faire du plan du jour (`counts.gestures`, § 7), posé par `shell/app-badge.tsx` à chaque changement (`navigator.setAppBadge`, `clearAppBadge` à zéro, dans un `try` : rien ne casse sans lui, par exemple sur iPhone hors de l'application installée) et par l'alerte du matin. La notification porte la petite icône `/badge-72.png` (la cote des plans, en blanc sur fond transparent, `ImageResponse`). Toucher une alerte met au premier plan une fenêtre déjà ouverte de l'application et y ouvre la page (`public/sw.js` ; si la fenêtre n'est pas contrôlée par le service worker, `AppBadge` reçoit le message « naviguer » et change de page lui-même, pour une adresse de l'application seulement), sinon une nouvelle fenêtre.
- **Palette de commandes** (`shell/command-palette.tsx`) : avant toute saisie, « Actions » (`QUICK_ACTIONS` de `nav.ts`, dans l'ordre : « Trier les chantiers », « Nouveau devis », « Relire les brouillons », « Voir les relances ») puis « Aller à » (toutes les pages), sans rien de présélectionné ; les flèches choisissent. `aria-expanded` ne vaut vrai que si la liste propose quelque chose. En tapant (« Projet, commune, n° de dossier ou de devis ») : les pages filtrées, puis trois groupes cherchés en parallèle (`searchEverything`, `shell/search-actions.ts`) : « Communes » (« Lancy, GE : 36 chantiers, dont 27 pertinents », `MapPin`, vers `/projets?commune=Lancy&canton=GE&vue=tous` : avec le canton, deux communes du même nom, Cressier NE et Cressier FR, ne se mêlent pas et la liste compte ce que la ligne annonce ; fonction SQL `search_communes`, début d'un mot du nom, sans accents ni casse, graphie la plus fréquente, écrite sans son « (GE) » par `communePlace`), « Devis » quand le texte ressemble à un numéro (« Devis n° 2026-001, MS Charpente », sceau de 20 px, vers la fiche du devis) et « Projets » (`project_overview` : mêmes résultats que `/projets?q=…&vue=tous`, résumé de l'IA compris ; titres par `displayHeading`, chaque projet sur deux lignes avec commune, date de publication, n° de dossier et type). « Voir tous les projets », sans résultat ou après 8 projets, ouvre `/projets?q=…&vue=tous`. `usePalette().openPalette()` l'ouvre depuis un composant client.
- Les pages du menu sont définies une seule fois dans `shell/nav.ts` (menu, onglets `TAB_HREFS`, feuille « Plus », palette). Ajouter une page = l'ajouter là ; une page qui quitte les onglets passe d'elle-même dans « Plus ».
- **Retour au toucher** : un lien du menu (barre latérale, onglets) montre tout de suite qu'il a été pris, pendant que la page se prépare. `shell/link-pending.tsx` lit `useLinkStatus()` : l'icône passe à 60 % d'opacité (`PendingIcon`) et un **trait de cote** de 1 px `bg-fg-2` paraît (`PendingBar`, placé en absolu dans le lien : en bas de l'élément de la barre latérale, en haut de l'onglet, là où viendra le trait d'encre), sur lequel glisse le **point jaune** de 6 px cerclé d'encre (`bg-signal ring-1 ring-ink`, `animate-point-cote`, seulement pendant l'attente). Contraste ≥ 3:1 contre le fond de la barre dans les deux modes (le jaune seul ferait 1,5:1 sur blanc). Les deux sont toujours rendus, seule leur opacité change : rien ne bouge autour. Avec la réduction des animations, le point reste au milieu du trait.
- **Retour vers l'origine** (`src/lib/origins.ts`, table `ORIGINS`) : une page ouverte depuis une autre porte `?depuis=tri|accueil|carte|projets|a-valider|suivi`. Son lien de retour porte le nom de la page d'origine (« Tri », « Accueil », « Carte », « Projets », « À valider », « Suivi » : un seul modèle de libellé, jamais « Retour au tri »), et la coque allume l'onglet ou l'élément d'origine (`useOriginHref`, `isLit` de `shell/sidebar.tsx`), **sans** `aria-current` (la page n'est pas le Tri) mais avec « (page d'origine) » pour les lecteurs d'écran ; `aria-current="page"` reste à l'onglet de la page affichée. Depuis Projets, `&liste=` garde la requête de la liste (vue, filtres, recherche, `n`), que le retour restitue avec les seules clés connues (`projectLinkFromList`, `originHref`). `shell/nav.ts` ne porte pas l'origine.
- **Titres d'onglet** : `(app)/layout.tsx` pose le modèle « %s — Yzox » (défaut « Yzox ») et chaque page fixe le sien (« Tri des chantiers — Yzox », « Devis n° 2026-002, MS Charpente — Yzox », « Transformation d'une villa, Crissier — Yzox »). L'accueil (« Accueil — Yzox ») et les pages hors du groupe `(app)` (« Connexion — Yzox », « Mot de passe — Yzox », « Invitation — Yzox ») l'écrivent en entier (`title.absolute`) ; l'espace client et l'aperçu ne changent pas (§ 12). Next n'applique pas le titre d'un `not-found.tsx` imbriqué : chaque page `[id]` renvoie `{ title: "Page introuvable" }` dans son `generateMetadata` quand l'objet manque, et lit l'objet une fois pour le titre et la page (`cache` de React).
- **Squelettes** (`loading.tsx`) : affichés dès le toucher, ils reprennent la forme de la page en blocs **statiques** `bg-surface-2 rounded-row` (une carte : `rounded-panel`), sans pulsation : `(app)/loading.tsx` (ligne de titre, carte de 220 px, 4 lignes ; pour toutes les pages sans squelette propre), `tri/`, `a-valider/`, `suivi/` (une liste groupée : un titre, deux lignes, un titre, une ligne) et `gagne/[kind]/[id]/`. Sur ces quatre-là, le squelette sort et le contenu entre en fondu de 120 ms (`SqueletteSortie`, `Revele`, § 5 et § 8). `role="status"`, `aria-busy="true"`, `<span className="sr-only">Chargement…</span>`. Une page qui appelle `notFound()` après le début du flux répond alors 200 avec `noindex` (règle de Next).
- **Pages d'erreur**, en français : `EmptyState` dans une carte `rounded-panel border border-line bg-surface`, titre lu comme un `h1` (`<span role="heading" aria-level={1}>`).
  - Introuvable dans l'application (`(app)/not-found.tsx`, le menu reste) : `SearchX`, « Cette page n'existe pas », « Le lien est peut-être ancien, ou l'élément a été supprimé. », bouton principal « Revenir à l'accueil ». Même texte hors de l'application (`src/app/not-found.tsx`), dans une carte centrée de 400 px, sans menu ni marque : un client qui recopie mal son lien peut y arriver. Devis supprimé (`[quoteId]/not-found.tsx`, dans un `Panel`) : `FileX`, « Ce devis n'existe plus », « Il a peut-être été supprimé. », bouton principal « Voir les entreprises ».
  - Erreur (`(app)/error.tsx`, composant client, `{ error, retry }`) : `TriangleAlert`, « Cette page n'a pas pu s'afficher », « Vérifiez votre connexion, puis réessayez. », « Référence : {digest} » en `text-small text-muted` si le serveur en donne une, boutons « Réessayer » (principal, `retry()`) et « Revenir à l'accueil ».
- **Connexion** (`src/app/auth-card.tsx`, pour la connexion, l'invitation et le mot de passe) : dès 1024 px, deux colonnes ; à gauche, la carte nationale grise de la Suisse romande (`src/app/carte-romande.tsx` : 12 tuiles `ch.swisstopo.pixelkarte-grau` au zoom 9, en `object-cover`, sans voile ni texte posé dessus, inversée en sombre comme la Carte, pastille « © swisstopo », `aside` « Carte de la Suisse romande »), à droite la marque puis la carte du formulaire. Au téléphone, une bande d'encre de 160 px (`header`, `bg-bande-connexion` : #17191C dans les deux modes, plus la zone de sécurité) avec `Brand tone="on-ink"`, puis le formulaire ; aucune tuile n'y est chargée. h1 en `text-page-m`. Aucun nouveau logo : `BrandMark` reste l'image fournie par le patron.
- **Carte, « le territoire »** (`/carte`, une seule lecture `map_points`, points transmis en tuples) :
  - sous le zoom 10, une marque par canton (« VD 243 », « GE 405 » : projets pertinents publiés sur la période), haute de 28 px, angles de 8 px, même filet et même nombre que celle d'une commune, qui mène au zoom 10 ;
  - aux zooms 10 et 11, une marque par commune qui a un chantier pertinent : ronde de 28 px, fond `surface`, filet d'encre de 1,5 px, nombre en `font-cote` 13 px ; triées par nombre puis dédoublonnées à chaque zoom (`spreadMarks` : une marque n'est posée que si aucune marque plus chargée n'est à moins de 33 px à l'écran, 32 px plus l'arrondi de Leaflet) ; elle mène au zoom 13 ;
  - sur une marque, le **point jaune** de 8 px cerclé d'encre si un pertinent ferme d'ici 7 jours, le **fond jaune plein** (texte `on-signal`) seulement s'il ferme aujourd'hui ;
  - **dès le zoom 12, les points** (canevas), teintés par `pointTone` : jaune (`signal`, filet `fg`) pour un pertinent qui ferme d'ici 7 jours, encre pour un pertinent, gris (`faint`) pour un possible ; rayon de 4 px, filet `surface`, opacité pleine ; anneau pour un appel d'offres, plein pour une enquête ; la bulle mène à `/projets/{id}?depuis=carte` ;
  - chaque marque est focalisable (Entrée, Espace) et nommée (« Cugy, VD : 1 projet pertinent, qui ferme d'ici 7 jours » : `communePlace` de `src/map/territory.ts` retire le « (VD) » que la graphie publiée porte souvent, pour ne pas écrire le canton deux fois ; même règle dans la palette, la bulle d'un point et « Communes les plus actives ») ; activée au clavier, le focus va à la marque la plus proche, sinon à la carte ;
  - fond gris de swisstopo estompé (55 % d'opacité) pour que les points d'encre s'en détachent ; légende sous la carte selon le zoom (« Projets publiés depuis 30 jours, avec position », « Canton ou commune : nombre de projets pertinents », « Point jaune : ferme d'ici 7 jours », « Fond jaune : ferme aujourd'hui ») ; cercle du rayon de l'entreprise en tirets d'encre ;
  - sur ordinateur, à droite (carte sur 8 colonnes sous 1280 px, 9 au-delà), « Communes les plus actives » : 8 lignes, nom et canton, nombre de pertinents et une barre hachurée (45°, `fg-2` à 35 %, `h-2`, en proportion du premier), chacune vers `/projets?commune=…&vue=pertinents` avec l'entreprise, le canton et le type choisis ;
  - `?autour={id}` (fiche du lieu, « Voir sur la carte ») : centrée sur ce projet, cercle de 1 km en filet d'encre, zoom 15, période de 30 jours ; sans position : « Ce projet n'a pas de position publiée. ».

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

### Filtres

- Une dimension courte (≤ 6 valeurs) : `FilterTabs`.
- Une dimension longue (cantons, entreprises nombreuses) : `<select className={selectClass}>` dans un `<form method="get">` avec un bouton « Filtrer », ou `FilterTabs` qui défile.
- Option « afficher aussi… » : lien `text-small font-medium text-accent hover:underline` sous les filtres.

### Mêmes nombres partout

Un nombre qui diffère d'un écran à l'autre fait douter de tous les autres. Chacun a une seule définition, en SQL, lue partout :

- **Brouillon qui peut partir** (`draft_readiness(p_today, p_draft)`) : un destinataire (ni vide ni fait d'espaces) ; le texte qui partirait (questions d'une offre ; objet et texte d'une prise de contact), présent et sans « [à compléter] » (motif écrit en toutes lettres, capitales accentuées comprises : il ne dépend pas de la collation de la base) ; une fenêtre pas fermée (délai d'offre à l'instant près, fin d'enquête) ; aucun message commun qui couvre déjà cette entreprise sur ce chantier. L'envoi direct réglé n'en fait pas partie : sans lui, le brouillon part par la messagerie du patron. `day_counts` en tire `drafts_sendable` et `drafts_blocked` ; `src/offers/readiness.ts` ne recalcule rien, il écrit les phrases (causes, « Il manque : », « Feu vert »). L'envoi (`sendSavedDraft`) et « Oui, il est parti » (`markDraftSent`) relisent la fonction pour ce seul brouillon (`draftSendBlocker`) : une action rejouée ou un ancien onglet ne fait jamais partir un brouillon bloqué.
- Brouillons : la pastille « À valider » (« Peuvent partir » + « Relances »), la ligne « Relisez 4 brouillons prêts à partir » de l'accueil, le sous-groupe « Brouillons » de « Peuvent partir » et la phrase du plateau vide du Tri disent le même nombre ; la case « Peuvent partir » et la section du même nom comptent la même chose (brouillons et messages communs).
- « À signer » : la case de l'accueil et celle du Suivi disent le même texte (« Aucun devis signable en ligne », « 1 devis remis en main propre ») ; seuls les devis que le client peut signer en ligne y comptent (`day_stakes`, `isToSign`).
- Gains : « Gagné en novembre » de l'accueil et du Suivi, le mur de l'année, « Gagné en 2026 » de la fiche entreprise et la phrase du mois de « Chantier signé » comptent les mêmes affaires avec les mêmes montants (`day_stakes`, `won_wall` : un devis à sa signature avec son HT accepté, sinon au résultat noté).
- Un devis accepté : le même montant partout (`Montant`, § 5). Tri : le reste des 20 chantiers du jour (§ 6, § 11).

### Projets (`/projets`)

- **Données** : `project_overview(today, vue, entreprise, canton, type, commune, q, n)` (décomptes des quatre vues et la page de la liste en un aller-retour), puis les projets et leurs correspondances par identifiants. Paramètres contrôlés avant l'appel : `vue` inconnue → « Pertinents » ; `entreprise` seulement si c'est l'UUID d'une entreprise lue (sinon ignorée) ; `canton` et `type` seulement s'ils sont connus ; `q` coupé à 80 caractères (« % » et « _ » pris au pied de la lettre) ; `n` de 30 à 300.
- **En-tête** : `PageCartouche` « Projets » (« Projets en chiffres ») : « Pertinents » (1'061, la vue par défaut), « Ferment d'ici 7 jours » (176), « Collectés aujourd'hui » (0 : pas un lien, ni sous-ligne), « Tous » (1'525) ; chaque case garde les autres filtres. Avec une entreprise qui a des communes prioritaires, ses projets passent d'abord et une ligne le dit sous les cases (« Communes prioritaires de FS Chauffage d'abord. »).
- **Recherche** `?q=` (formulaire `next/form` qui garde les filtres, « Rechercher un projet, une commune, un n° de dossier », résumé de l'IA compris) ; `?commune=` pose la pastille « Commune : Lancy » avec « Retirer ». **Filtres** : `FilterTabs` sur ordinateur ; sous 1024 px, le bouton « Filtres » et sa feuille (`projets/project-filters.tsx`), avec la phrase de résumé (« Pertinents, toutes les entreprises, tous les types, Vaud. »).
- **Ligne** (`id="projet-{rang}"`, lien étendu sur toute la ligne ; rendue par `projets/project-rows.tsx`, composant client auquel la page ne transmet que les données de chaque ligne, pour tenir les 300 ms) : en tête la `Cote size="sm"`, colonne vertébrale de la ligne ; titre par `displayHeading` (`line-clamp-2`) et le résumé quand le titre est officiel ; commune, type et échéance ; à droite (dessous au téléphone) les entreprises concernées, 3 au plus puis « +2 » : sceau de 24 px nommé (« FS Chauffage, pertinent »), nom court écrit sur ordinateur seulement (caché aux lecteurs d'écran, qui ont lu le sceau) et `ScoreBars`. Plus d'étiquettes de métier, de n° CAMAC ni de « Source officielle » (dans la fiche) ; pas de vignette aérienne. Lien `/projets/{id}?depuis=projets&liste=…` (`projectLinkFromList`) : le retour de la fiche restitue la liste.
- Vides : « Effacer la recherche » quand `q` est posé ; la vue « Collectés aujourd'hui » vide : « Rien de collecté aujourd'hui. » et « Voir les projets pertinents ».

### Fiche du lieu (`/projets/[id]`)

La fiche d'un projet est la fiche **de son lieu** (nom interne, jamais écrit à l'écran) : ce qu'on voit du ciel, la parcelle, le bâtiment, ce qui se passe autour, puis les entreprises concernées. Les données publiques et leur lecture sont au § 14.

1. **En-tête** (`PageCartouche`, « Le lieu en bref »), dans cet ordre : le retour (`originHref(depuis, liste)` : « Tri », « Accueil », « Carte », « Projets » avec la liste restituée, « À valider », « Suivi » ; sinon « Projets ») ; dès 1024 px, les images (`media`, `<LieuEntete layout="desktop">`) ; le titre par `displayHeading`, **entier** (c'est la page faite pour le lire ; au téléphone, un titre de plus de 80 caractères passe en `text-page-sm`) ; `meta` (type, source, « Source officielle » en lien de 44 px au doigt) ; la seule action, « Devis sur plans » (secondaire) ; trois cases `objet` sans lien, « Commune » (« Crissier, VD »), « Dossier » (n° officiel) et « Parcelle » (n° du cache, sinon publié, sinon « Non publiée ») ; puis la `Cote` de la fenêtre et, sous 1280 px, la version courte du bâtiment (« Construit en 1871, 2 niveaux, 4 logements. Chauffage : chaudière au mazout. », `text-small text-fg-2`) : le fait qui justifie l'action arrive avant les entreprises.
2. **Images** : au téléphone, elles viennent juste après « Pour vos entreprises » (`<LieuEntete layout="phone">`) : l'action de la fiche reste dans le premier écran (haut du panneau à 732 px à 390 × 844 au doigt, contre 1'002 px avec les images en tête). Chaque mise en page ne rend que sa paire, avec son cadre pour le zoom et les cotes. Parcelle connue, la vue aérienne et la `Parcelle` côte à côte, au même format (`grid grid-cols-2 gap-2 lg:gap-4`, carrés au téléphone, 320 px de haut sur ordinateur), même centre et même échelle ; lecture planifiée à ce rendu, le même format est réservé, le cadre de droite en `bg-surface` avec « Parcelle : lecture en cours » (légende réservée sur deux lignes au téléphone : rien ne saute au nouveau rendu) ; parcelle inconnue (cache `vide` ou `erreur`, domaine public sans bâtiment), la vue aérienne seule, en grand (`h-[220px] lg:h-[360px]`) ; sans coordonnées (simap), aucune image.
3. **Colonne principale** (`xl:col-span-8`) : **« Pour vos entreprises »** (`Panel id="offres"`, `lieu-entreprises.tsx`, le même titre pour une enquête et un appel d'offres) : un seul bouton principal, dans l'en-tête du panneau (« Préparer un message commun » ou « Ouvrir le message commun » quand un message commun est proposé ; sinon, pour la première entreprise pertinente sans brouillon, « Préparer avec l'IA » ou « Préparer l'offre »), l'état du message commun sous la description ; la ligne « Décision » en tête, inchangée ; une ligne par entreprise concernée (score ≥ 1 ou brouillon) : `Sceau size={20}`, nom court, `ScoreBars`, raison de l'IA (`line-clamp-2`), état du brouillon, et à droite le menu « Actions pour {nom court} » (`Ellipsis`, 44 px au doigt : « Ouvrir le brouillon », sinon « Préparer avec l'IA » ; une seule rédaction à la fois par entreprise, `company-actions.tsx`) ; les autres entreprises repliées sous « Autres entreprises (k) ». Puis « Devis sur plans », l'avis (« du 3 oct. au 1er nov. », délai d'offre en `longDateTime`), le dossier d'appel d'offres, l'aide au chiffrage et les notes.
4. **Colonne de droite** (`xl:col-span-4`, sous la principale au téléphone) : **« Le bâtiment »** (les lignes du registre en `text-body`, puis la source en `text-small text-muted` ; sans bâtiment, « Bâtiment non trouvé au point publié. » et « Recherche dans un rayon de 25 m, Registre fédéral des bâtiments et des logements (OFS). » ; absent sans cache ou après un échec) ; **« Autour, ce mois-ci »** (« Publiés depuis le 2 oct. » : 30 jours glissants, la vraie date de départ ; « 42 dossiers à moins de 1 km, dont 30 pertinents » ; jusqu'à 3 dossiers « Déjà déposé ici le 9 oct. » en lien ; « Voir sur la carte » vers `/carte?autour={id}`) ; **« Analyse IA »** (le résumé, puis `<details>` « Tous les métiers lus par l'IA (14) », replié). Aucun montant, aucune subvention, aucune phrase de conseil.
5. Titre d'onglet : `displayHeading(project, { max: 60 })` et la commune (« Transformation d'une villa, Crissier — Yzox »). Le message commun (`/projets/{id}/contact`, « Message commun — Yzox ») et le brouillon gardent le même `depuis` pour leur retour « Projet ».

### À valider : la pile de lettres (`/a-valider`)

1. **En-tête** : `PageCartouche` « À valider » (`columns="3"`, « À valider en chiffres »), « Préparer les brouillons » (secondaire `sm`) à droite du titre, aussi au téléphone. Trois cases-filtres `?vue=` : « Peuvent partir » (brouillons qui peuvent partir et messages communs prêts ou à poster ; « 4 brouillons » ou « 4 brouillons, 2 messages communs »), « Bloqués » (les deux causes les plus fréquentes : « 5 sans destinataire, 1 fenêtre fermée »), « Relances » (« Aucune à valider »). « Comment ça marche » sur la ligne de « Mes brouillons (k) » / « Tous les brouillons » (`?mes=1`). Dans la vue complète, les cases égalent la pastille ; avec `?mes=1`, elles comptent vos brouillons.
2. **Sections** : « Peuvent partir », en deux sous-groupes, « Messages communs (k) » (le plateau du Tri, `ReadyTray variant="panel"`) et « Brouillons (k) » ; « Bloqués », groupés par cause principale (« Destinataire à trouver », « Texte à compléter », « Un message commun part déjà », « Fenêtre fermée »), avec « Débloquer » qui ouvre « Feu vert » ; « Relances » ; « Envoyés récemment ». Vues vides : « Aucun brouillon ne peut partir pour l'instant. », « Aucun brouillon bloqué. », « Aucune relance à valider. ».
3. **La lettre** (`a-valider/letter-card.tsx`, `li` `rounded-panel border border-line-strong bg-surface p-4 lg:p-5`, `id="brouillon-{id}"`, dans une liste `space-y-3`) :
   - en-tête : `Sceau size={24}`, nom court, `Tag` « Offre » ou « Prise de contact » ; « Attribué à » à droite dès 768 px, sous les gestes au téléphone (rendu une seule fois) ;
   - le titre du chantier (`displayHeading`) en lien vers le brouillon (`?depuis=a-valider`) : le seul chemin de relecture, plus de bouton « Relire » ; dessous la `Cote size="sm"` et la ligne commune et échéance ;
   - la **fenêtre d'enveloppe** C5/6 dès 768 px (`w-[17rem] aspect-[85/35] rounded-[4px] border border-line-strong`), pleine largeur sans les proportions au téléphone (`min-h-16`) : le destinataire tel qu'il partira (adjudicateur ou architecte en `font-medium`, puis l'adresse). Sans destinataire : cadre tireté, « Destinataire à trouver » et le bouton « Saisir le destinataire » (`#destinataire`), geste principal de la lettre ;
   - la ligne **« Il manque : »** (`missingLine`), en lien bloc de 44 px au doigt vers le champ exact : « le destinataire » (`#destinataire`), « le signataire, le téléphone et l'e-mail de FS Plâtrerie » (fiche, `#administratif` ou `#coordonnees`), « 2 passages à compléter dans le texte » ou « les questions à l'adjudicateur » (`#texte`) ; plusieurs causes : « le destinataire et le signataire de FS Plâtrerie ». « La fenêtre a fermé le 30 oct. » en `text-danger`, sans lien ; « Un message commun part déjà pour ce chantier. » et « Voir le message ». Une prise de contact dont l'architecte n'a qu'une adresse postale a en plus « Ou par courrier : préparer un message commun » : le courrier passe par le message commun, un brouillon n'a ni lettre ni adresse postale ;
   - **un seul geste fort, jamais désactivé** : peut partir et envoi réglé, « Valider et envoyer » (`success`, avec la confirmation) ; peut partir sans envoi réglé, « Ouvrir dans ma messagerie » (`success`, lien `mailto:` complet, signature comprise ; trop long, l'objet seul et « Copier le texte ») ; bloqué, le premier geste qui débloque, à l'encre (« Saisir le destinataire », « Compléter la fiche », « Compléter le texte ») ; fenêtre fermée, aucun geste d'envoi. Toujours « Écarter » (ghost `sm`, secondaire quand la fenêtre est fermée).
4. **Retour de la messagerie** (`a-valider/draft-return-check.tsx`, même mécanique que le Tri : `sessionStorage` `yzox:brouillon-retour`, 4 s, expiration de 6 h) : feuille « L'e-mail est parti ? », « Pour {destinataire}, au sujet de « {titre} ». », « Oui, il est parti » (48 px) et « Pas encore » ; « Envoi noté. Prochaine action le 11 nov. » annoncé. « Oui » relit la définition et refuse un brouillon devenu bloqué (« Ce brouillon ne peut plus partir : il reste 1 passage à compléter dans le texte. »).
5. **Feu vert** (`a-valider/feu-vert.tsx`, `Sheet`) : « 6 brouillons bloqués. Voici ce qui les débloque, le plus utile d'abord. » ; une ligne de 48 px au moins par geste, triées par brouillons qui **pourront partir**, puis par brouillons concernés (« Saisir 5 destinataires » : « 1 brouillon pourra partir, 4 auront encore du texte à compléter. », un lien par brouillon) ; l'information « Envoi direct non réglé pour … : vos brouillons partent depuis votre messagerie. » toujours en dernier. Un lien vers une lettre de la page ferme la feuille et met le focus sur son titre.
6. **Relances**, même règle : « Valider et envoyer » si l'envoi est réglé, sinon « Ouvrir dans ma messagerie » (le lien de signature encore valable remis dans le texte) puis la même question au retour ; sans destinataire, « Saisir le destinataire » (`primary`, `sm`), qui ouvre l'éditeur sur le champ.
7. **Brouillon** (`/projets/{p}/offre/{c}`) : champ du destinataire `#destinataire`, texte qui partirait `#texte` (`scroll-mt-24`) ; retour « À valider », « Accueil » ou « Projet » selon `depuis` ; sans envoi réglé, « Rien ne part sans votre geste : depuis l'application quand l'envoi est réglé, sinon depuis votre messagerie (À valider). » ; titre d'onglet « Offre de FS Chauffage » ou « Prise de contact de MS Charpente ».

Critère au téléphone : à 390 × 844, le premier bouton d'envoi est au-dessus de la barre d'onglets (mesuré : il finit à 749 px, la barre commence à 787 px).

### Suivi : l'argent par étape (`/suivi`)

1. **En-tête** : `PageCartouche` « Suivi » (« Le suivi en chiffres »), cases-filtres `?vue=` : « À signer » (`Montant size="cartouche" round` et « 1 devis » ; sinon « Aucun devis signable en ligne » et, s'il y en a, « 1 devis remis en main propre » en lien vers sa ligne), « Sans prochaine action » (« 1 », « affaire »), « Gagné en {mois} » (montant et « 1 chantier », sinon « Rien encore ce mois-ci »). Calculées avec les règles de `day_stakes` : sans filtre d'entreprise, ce sont les cases de l'accueil. `?vue=relus`, sans case : les devis à signer consultés depuis 7 jours. `FilterTabs` des entreprises dessous ; plus de rangée d'étapes.
2. **Liste groupée** (`groupPipeline`), plus de kanban ni de défilement en largeur : un `Panel` par étape non vide, dans l'ordre où l'argent attend (« Devis envoyé », « Visite », « Réponse reçue », « En attente ») ; en-tête « Devis envoyé » (`text-panel`), à droite le total **exact** (`Montant size="l"`, « CHF 17'915.50 HT » : il ne contredit pas la ligne dessous ; l'arrondi au franc reste aux cases) et « 1 devis ». Les étapes vides tiennent en une phrase (« Aucune affaire en visite, avec réponse reçue ou en attente. »). « Gagné » et « Perdu » repliés (`<details>`, « Gagné : 3 chantiers, CHF 245'124.07 HT »), ouverts par `?etape=gagne`, `?etape=perdu` ou `?vue=gagne-mois`.
3. **Ligne** (`id="devis-{id}"` ou `id="envoi-{id}"`) : le titre seul est le lien (plus de « Ouvrir le devis ») ; sceau et nom de l'entreprise, client (`clientLabel`), commune ; montant HT (`wonNet`) et `Deadline` « Prochaine action » à droite quand la ligne est large ; dessous « Envoyé le 31 oct. », « Lien de signature partagé le 2 nov. » ou « Remis en main propre le 31 oct. » (`sentLabel`), « Consulté 3 fois, la dernière hier » (devis que le client a reçu avec un lien), « Accepté en ligne par … le … », la note ; « Mettre à jour » (secondaire `sm`, `PenLine`).
4. **Feuille « Mettre à jour le suivi »** (`suivi/outcome-sheet.tsx`) : « Étape » en six cartes radio de 48 px (vrais `<input type="radio">` masqués, anneau de focus sur la carte) ; « Montant » formaté (« 17'915.50 », « HT » dans le champ) ; **devis signé en ligne : pas de champ**, le texte « HT signé en ligne : CHF 18'980.25 », et l'action ignore tout montant reçu ; « Prochaine action » en puces de 44 px (« Dans 3 jours », « Dans 1 semaine », « Dans 2 semaines », « Autre date »), la date prévue présélectionnée ; « Enregistrer » (48 px) et « Annuler » toujours visibles, l'erreur juste au-dessus. Passer à « Gagné » ouvre « Chantier signé ».
5. **Liens directs** `/suivi?devis={id}` et `?envoi={id}` (« Donnez une suite… », `Stakes`) : défilement jusqu'à la ligne, puis la feuille, focus sur son titre ; l'adresse perd `devis` et `envoi` dès l'ouverture (recharger ou revenir en arrière ne la rouvre pas). À la fermeture, le focus revient au bouton de la ligne, et le repli « Gagné » ou « Perdu » qui la contient s'ouvre. Une affaire absente de la liste n'ouvre rien.

### Fiche du devis (`/entreprises/[id]/devis/[quoteId]`)

- `PageHeader` (retour, titre, `Meta`, « Voir comme le client »), puis, pour un devis prêt, `CartoucheCells` « Le devis en bref » : « Devis n° », « Client » (`clientLabel`) et « État » en cases `objet` (« Accepté le 1er nov. », « À signer jusqu'au 1er déc. », « Lien de signature partagé le 2 nov. », « Remis en main propre le 31 oct. », « Pas encore envoyé »), et « Total » (`Montant size="cartouche"` du HT de `quoteAmounts`, sous-ligne TTC). La `Coupe` en planche (200 px au téléphone, 320 px dès 1024 px), à partir de 2 couches comptées, est à côté des cases dès 1280 px, dessous avant ; les cases tiennent sur deux colonnes jusqu'à 1279 px, « État » et « Total » en pleine largeur au téléphone.
- Avis d'envoi selon le canal (« Envoyé le 31 octobre 2026 à … », « Lien de signature partagé le … » avec « Copier le lien », « Remis en main propre le … ») ; barre collée « Total » aux montants acceptés pour la version acceptée et non modifiée, en direct dès qu'un poste change. « Envoyer au client » est toujours là : la fenêtre d'envoi a trois manières (§ 12).
- Titre d'onglet « Devis n° 2026-002, MS Charpente » ; liste « Devis de MS Charpente », aux montants de `quoteAmounts`.

### Fiche entreprise (`/entreprises/[id]`)

`PageCartouche` : retour « Entreprises », `lead` `Sceau size={40}` (lettres avec voisines), le nom, « Inactive » si besoin, actions « Bibliothèque de prix » et « Devis sur plans » (côte à côte au téléphone : en 13 px et sans icône sous 640 px), « Comment ça marche » à la place de la phrase grise. Trois cases « nombre » : « Vitrine » (« 3 sur 7 », « à compléter » ou « Complète », lien vers `#vitrine`), « Devis ouverts » (`Montant` des devis envoyés ni gagnés ni perdus et « 1 devis » ; sinon « 0 », « Aucun devis ouvert ») et « Gagné en 2026 » (`won_wall` de l'entreprise, « 3 chantiers » ; sinon « 0 », « Rien encore cette année »), en 20/26 sous 640 px pour qu'un montant à sept chiffres tienne. Le reste de la fiche ne change pas.

### Agenda (`/agenda`)

`PageHeader`, ni cartouche ni vue semaine. Un délai d'offre dont le marché porte ses CFC officiels (`raw.detail.procurement.bkpCodes`) a sa ligne de lot sous le titre : « Lot CFC 242 : votre métier, [sceau] FS Chauffage » (`text-small text-fg-2`, `lotOwnership` : un code du lot et un CFC d'une entreprise concernée commencent l'un par l'autre, deux chiffres au moins ; l'entreprise nommée est la première concernée qui correspond) ou « Lot d'un autre métier : CFC 23 Installations électriques » (`text-muted`). Ces derniers passent en fin de journée sous `<details>` « Autres lots (k) », et la phrase de tête le dit (« 55 délais d'offre (dont 16 lots d'un autre métier, repliés) et 4 fins d'enquête. »). Plus de pastille « Délai d'offre » répétée : l'icône `FileClock` (texte caché « Délai d'offre ») devant l'heure. Titres par `displayHeading`, sceaux dans `MetaItem`.

### Statistiques (`/statistiques`)

`PageHeader` « Statistiques » (« Ce qui est gagné cette année, puis le chemin de l'envoi à la signature. ») ; la page s'ouvre sur **le mur de l'année** (§ 13). Dessous :
- « Par entreprise » (les entreprises actives, APS comprise même à zéro ; une inactive seulement si elle a gagné) : `Sceau size={24}`, nom, barre hachurée de sa matière de 12 px avec filet `line-strong` (rien à zéro), et `companyLine` (« 3 chantiers, CHF 245'124 HT », « Rien encore cette année ») ;
- « De l'envoi à la signature » : `FilterTabs` de la période (30 jours, 90 jours, 12 mois), puis `StatGrid` « Préparés », « Envoyés », « Réponses » (« Taux de réponse : 75 % »), « Gagnés » (« Taux de réussite : 100 % ») ;
- `<details>` « Détail par entreprise, par canton et par source », replié : les trois tableaux et les deux palmarès ; chaque tableau défile en largeur dans son cadre, jamais la page.

### Accueil : le plan du jour (`src/app/(app)/page.tsx`)

L'écran du matin, **les choses à faire d'abord** : une file d'actions classée par l'argent et l'échéance, et en tête **une seule** action à faire maintenant, avec son montant réel et son bouton visible sans défiler (à 390 × 844 au doigt, le bouton principal de 48 px finit vers 517 px, la barre d'onglets commence à 787 px). Le plan vient de `getDayPlan()` (`src/today/request.ts`, cache de React) : `computeDayPlan` (`src/today/plan.ts`, sans Next ni React) lit les fonctions SQL `day_counts`, `day_gestures` et `day_stakes` en deux vagues de requêtes au plus ; textes et classement sont dans `src/today/rules.ts` (pur, testé). Le même calcul sert aux pastilles (§ 6) et à l'alerte du matin. La lecture des entreprises de la première vague prend aussi `mark_letters` : le plan expose leurs sceaux (`plan.marks`, `companyMarksFrom`), passés aux choses à faire, au menu « Nouveau devis », à « Cette semaine » et à « Dernier chantier gagné », sans lecture de plus. Titre d'onglet « Accueil — Yzox » ; le contenu entre en fondu (`Revele`), son squelette reste `(app)/loading.tsx`.

**Vocabulaire.** À l'écran, des « choses à faire », jamais des « gestes » (dans le code, le type `Geste`). L'onglet reste « Accueil ». Titres visibles : « Ensuite », « Dernier chantier gagné », « Cette semaine ». La première action n'a pas de libellé visible : son titre est le `h2` de la section `aria-label="Maintenant"`.

1. **En-tête** : h1 « Bonjour {nom complet du profil} » (« Bonjour Fabrice Sousa », `text-page-m lg:text-page`) ; dessous, en `text-body text-muted`, la date en mots en `fg-2` (« Dimanche 1er novembre. ») puis « 8 choses à faire aujourd'hui, la plus importante en premier. » (« Une chose à faire aujourd'hui. », « Rien ne vous attend pour l'instant. »). Sans collecte réussie depuis 48 heures, une ligne `text-small text-warning` avec `TriangleAlert` : « Collecte en retard : dernière le 28 oct. » (« … : aucune collecte réussie pour l'instant. ») et le lien « Voir les sources » vers `/parametres#collecte`. Sur ordinateur seulement, à droite, « Nouveau devis » en bouton **secondaire** (`_accueil/new-quote-menu.tsx` : « Pour quelle entreprise ? », puis « Plusieurs entreprises… ») ; au téléphone, il est en tête de la feuille « Plus » (§ 6).
2. **Ordre.** Téléphone : en-tête, Maintenant, En jeu, Ensuite, Dernier chantier gagné, Cette semaine. Ordinateur : grille `lg:grid-cols-12 lg:gap-8` ; à gauche (`col-span-7`) Maintenant puis Ensuite, à droite (`col-span-5`) `Stakes layout="column"`, Dernier chantier gagné, Cette semaine. Aucun panneau pleine largeur. `Stakes` et « Cette semaine » sont rendus deux fois, chacun caché selon la largeur (`lg:hidden`, `max-lg:hidden`) : c'est ce qui donne l'ordre du téléphone sans `display: contents`.
3. **Maintenant** (`_accueil/now-card.tsx`) : `section aria-label="Maintenant"`, `rounded-panel border border-line-strong bg-surface p-5 lg:p-6 space-y-4`.
   - Première rangée : le rond teinté de 40 px (`GesteIcon`), les entreprises (sceau de 20 px et nom court, `MetaItem kind="company"`), à droite la `Deadline` s'il y a une échéance.
   - `h2 id="maintenant-titre" tabIndex={-1}` en `font-display text-[22px] leading-[26px] lg:text-[26px] lg:leading-[30px]`, puis le détail en `text-body text-fg-2`.
   - Le montant, s'il existe : `<Montant size="xl">` (chiffres de cote de 28 px), « HT » ou « TTC » écrit.
   - Pour le Tri : le `Metre` en `lg`, puis « 7 sur 20. Encore 13 pour finir les 20 du jour. » (`text-small text-muted tabular-nums`).
   - Boutons `flex flex-col gap-2 sm:flex-row` : le principal, **seul bouton principal de la page**, en 48 px (`h-12`), pleine largeur sous 640 px ; puis le secondaire ; puis « Marquer comme répondu » ou « Ne pas l'envoyer » en ghost. « Appeler » et « Écrire » sont des liens `tel:` et `mailto:` (`<a className={buttonClass(…)}>`, icônes `Phone` et `Mail`) : **rien ne part de l'accueil**, c'est le téléphone ou la messagerie du patron qui s'ouvre.
4. **« Marquer comme répondu »** (`_accueil/handled-button.tsx`) : le patron a répondu au client hors de l'application. `markClientMessagesHandled` marque les messages ouverts du devis traités (`handled_at`, `handled_by`) ; rien n'est envoyé. **« Ne pas l'envoyer »** (`DismissButton`, même fichier, même mécanique) retire un devis prêt qui ne partira pas (une variante « (copie) », un devis abandonné) : `dismissReadyQuote` le classe « perdu » (devis prêt, jamais envoyé, ni gagné ni perdu seulement) ; il n'entre ni dans le Suivi ni dans les statistiques, et rouvre son suivi s'il est envoyé plus tard. Le bouton reste occupé jusqu'au plan rechargé ; la chose suivante monte (la carte repart neuve : `key={now.key}`), le focus va sur `#maintenant-titre` et une zone `aria-live="polite"` dit « Noté. Prochaine chose à faire : {titre}. » (« Noté. Journée bouclée. » quand plus rien n'attend).
5. **Ensuite** (`_accueil/geste-row.tsx`) : `Panel title="Ensuite" flush`, une ligne par chose à faire : rond de 36 px ; titre `font-medium text-fg line-clamp-2`, qui est le lien (vers la première action qui reste dans l'application) ; détail en `text-small text-muted` ; entreprises dans `Meta`, avec leur sceau ; `Metre` en `sm` pour le Tri. Le montant (`<Montant size="m">`) et la `Deadline` vont à droite quand **la ligne** est assez large (requête de conteneur `@sm:`), dessous sinon : à 1024 px, la colonne ne laisse que 295 px au texte. Les boutons ne sont jamais cachés : sous le texte, sur une rangée qui passe à la ligne, l'action de la chose en secondaire `sm` et « Marquer comme répondu » ou « Ne pas l'envoyer » en ghost `sm`. Six lignes visibles, les suivantes dans un `<details>` sans JavaScript, « Et 3 autres choses à faire » (résumé de 44 px).
6. **En jeu** : `Stakes` (§ 5).
7. **Dernier chantier gagné** (`_accueil/last-win-card.tsx`), seulement pour une affaire gagnée depuis 14 jours : `Panel flush` dont toute la carte est un lien vers `/gagne/{devis|envoi}/{id}` (§ 13). La vue aérienne `SiteThumb zoom={18}` (`h-[120px] lg:h-40`) ; sans lieu, la **coupe** du devis en vignette (`Coupe variant="vignette"`, 120 px puis 160 px dès 1024 px, sur `bg-surface` dans un filet `line`, cadre un peu plus haut que la coupe pour que ses cotes ne touchent pas le filet), seulement à partir de 2 couches comptées ; sinon (envoi gagné, devis d'une seule couche) `LineIllustration` « sans-vue » de 120 × 90 sur une plaque `bg-surface-2`. Puis le client (ou le titre), le sceau et le nom court de l'entreprise, le montant (`<Montant size="m">`) (jamais « CHF 0 ») et « Signé le 1er nov. » (signé en ligne, montant TTC) ou « Noté gagné le 31 oct. ». Le montant passe sous le nom quand la carte est étroite (`@2xs:`).
8. **Cette semaine** (`_accueil/week-deadlines.tsx`) : composant serveur dans `<Suspense>` (squelette de 5 lignes statiques), qui attend la lecture de `buildAgendaEvents(today, today + 7)` lancée avant le plan (`loadWeekEvents`) : les deux lectures se font en même temps. Cinq échéances au plus, puis « Et 4 autres dans l'agenda. » ; rendu de l'agenda : icône du type (`Partial<Record<AgendaEventType, LucideIcon>>`, `CalendarClock` par défaut, `HardHat` pour « Début des travaux »), titre sans le préfixe déjà dit par l'icône (« Fin d'enquête — », « Début des travaux — »), en casse de phrase s'il crie, `Deadline`, commune, entreprises avec leurs sceaux (`plan.marks`). `Panel title="Cette semaine"` avec l'action « Voir l'agenda » ; au téléphone, replié dans un `<details>` « Cette semaine (7) », pour que les choses à faire restent devant.
9. **États particuliers**
   - Plus rien à faire, au moins une entreprise : « Journée bouclée » à la place de Maintenant (§ 13).
   - Aucune entreprise : à la place de Maintenant, `EmptyState` « Ajoutez vos entreprises », « Leurs métiers et leurs cantons servent à trier les chantiers. », bouton principal « Ajouter une entreprise » ; En jeu et Cette semaine restent.
   - Plan impossible à calculer : l'en-tête reste, puis `Notice tone="warning"` « Le plan du jour n'a pas pu être calculé. Rechargez la page dans un instant. » ; la page ne plante pas.

**Retiré de l'accueil** : « Nouvelles opportunités » et son filtre `?entreprise=` (la liste des projets les montre), « Sources » (panneau « Collecte » des Paramètres, ci-dessous), les lignes « À faire » (`buildTasks`, `TaskRow`, `SubRow`), « Prochaines échéances » (devenu « Cette semaine »).

#### Les choses à faire

Chaque chose à faire (`Geste`) a un titre à l'impératif (70 caractères au plus), une phrase de détail, un montant affiché (HT ; TTC pour un devis signé en ligne), un bouton principal, parfois un secondaire, un rond teinté (fond doux et icône pleine) et un libellé court pour l'alerte (« une question de client », « 2 devis signés à planifier », « 20 chantiers à trier », « 3 relances à valider »). Une seule ligne par devis ou par envoi : la première règle vérifiée l'emporte (`day_gestures`), et un envoi d'offre s'efface devant un devis du même projet qui a la même chose à faire.

**Classement** (`orderGestures`) : d'abord la sorte, dans l'ordre du tableau (`GESTE_ORDER`) ; dans une même sorte, le retard d'abord, puis le montant HT décroissant, puis l'échéance la plus proche, puis l'événement le plus récent.

| Sorte (icône) | Quand | Titre et détail | Bouton principal | Teinte |
|---|---|---|---|---|
| `client` (`MessageCircleQuestion`) | question d'un client encore ouverte | « Répondez à {client} » ; « « {90 premiers caractères} » Question sur le devis n° 2026-002, hier à 18 h 04. » ou « 3 messages sur le devis n° …, le dernier … » | « Appeler », « Écrire » ou « Ouvrir le devis », puis « Marquer comme répondu » | jaune |
| `client` | demande de nouvelle version | « Préparez une nouvelle version pour {client} » ; « Le lien du devis n° … n'était plus valable, … » | « Ouvrir le devis » | jaune |
| `urgent` (`Send`) | messages communs prêts dont la fenêtre ferme aujourd'hui ou demain | « Postez 2 lettres avant demain » ou « Faites partir 3 messages communs » ; « Le premier ferme demain (fin d'enquête). » | « Ouvrir les messages » (`/tri#prets`) | rouge si aujourd'hui, sinon orange |
| `signe` (`HardHat`) | devis gagné depuis 60 jours au plus, sans date de début | « Fixez le début des travaux avec {client} » ; « Devis n° … signé hier à 1 h 15. » (« noté gagné … ») | « Fixer le début » (`/gagne/devis/{id}`) | vert |
| `signe` | envoi d'offre gagné, sans date de début | « Fixez le début des travaux : {projet} » ; « Affaire notée gagnée … » | « Fixer le début » (`/gagne/envoi/{id}`) | vert |
| `relu` (`Eye`) | devis relu par le client depuis 48 heures, sans réponse | « Rappelez {client} » (téléphone connu), sinon « Relancez {client} » ; « Votre devis n° … a été relu … (3e consultation). » (« 1re consultation ») | « Appeler », « Écrire » ou « Ouvrir le devis » | jaune |
| `mise_en_route` (`Building2`) | entreprise active sans signataire, téléphone ou e-mail | « Complétez la fiche de {nom} » ou « Complétez les fiches de 5 entreprises » ; « Il manque le signataire, le téléphone et l'e-mail : vos messages contiendraient « [à compléter] » et ne pourraient pas partir. » | « Compléter la fiche » (`#vitrine`) ou « Compléter les fiches » | orange |
| `tri` (`SquareStack`) | chantiers du lot du jour encore à trier | « Triez les 20 chantiers du jour », « Encore 13 chantiers à trier aujourd'hui », « Triez le dernier chantier du jour » ; « Les plus urgents d'abord : 3 ferment d'ici mardi. Hier, 2 chantiers pertinents ont fermé sans décision. » ; mètre | « Trier les chantiers » ou « Reprendre le tri » | jaune |
| `prets` (`Send`) | messages communs prêts, sans urgence | « Postez 2 lettres » ou « Faites partir 3 messages communs » ; « Le premier ferme jeudi (délai d'offre). » | « Ouvrir les messages » | jaune |
| `offre_gardee` (`FileClock`) | appel d'offres gardé au Tri, délai à venir, sans offre partie, sans devis sur plans envoyé pour ce projet ni brouillon qui peut partir | « Préparez l'offre : {projet} » (`displayHeading`, la casse corrigée, 70 caractères en tout) ; « Gardé au tri hier à 8 h 10. » (« … Brouillon commencé, à compléter. ») ; `Deadline` « Délai d'offre » | « Préparer l'offre » (`/projets/{id}?depuis=accueil#offres`), ou « Ouvrir le brouillon » si un brouillon est commencé | jaune le jour du délai, orange de demain à J-7, sinon gris ; jamais rouge avant le délai |
| `suivi` (`SquareKanban`) | prochaine action du suivi arrivée | « Relancez {client} » (« Action prévue pour le devis n° … ») ou « Faites le point : {projet} » (« Action prévue pour {entreprise}. ») ; `Deadline` « Prochaine action » | contact, ou « Ouvrir le suivi » | orange en retard, sinon gris |
| `relances` (`BellRing`) | relances à valider | « Validez 3 relances » ; « Envois restés sans réponse et permis délivrés. Rien ne part sans votre accord. » | « Relire les relances » | gris |
| `brouillons` (`Inbox`) | brouillons qui **peuvent partir** (`drafts_sendable`, § 7) | « Relisez 4 brouillons prêts à partir » ; « Destinataire connu : un geste chacun. » | « Relire » (`/a-valider`) | gris |
| `devis_pret` (`FileCheck`) | devis prêt (lu par l'IA ou saisi), jamais envoyé, ni gagné ni perdu, préparé ou modifié depuis 60 jours, dont aucune autre part du groupe n'est jamais partie | « Envoyez le devis de {client} » ; « Devis n° 2026-001 prêt, pas encore envoyé. 1 poste sans prix. » ; montant : le total HT | « Ouvrir le devis », puis « Ne pas l'envoyer » | orange s'il manque un prix, sinon gris |
| `sans_suite` (`Receipt`) | devis envoyé à l'étape « Devis », sans prochaine action | « Donnez une suite au devis de {client} » ; « Envoyé le 26 octobre à 15 h 10, sans prochaine action ni e-mail du client. » | « Ouvrir le suivi » (`/suivi?devis={id}` : la feuille du devis s'ouvre), puis « Ouvrir le devis » | orange |
| `part_non_envoyee` (`FileStack`) | part d'un devis groupé jamais envoyée, les autres parties | « Envoyez la part FS Plâtrerie du devis groupé » ; « Les autres parts sont parties … » | « Ouvrir le devis » | orange |
| `documents` (`FileWarning`) | attestations expirées ou à renouveler dans les 30 jours | « Renouvelez 2 documents » ; « Attestations expirées ou qui expirent dans les 30 jours. » | « Voir les documents » | rouge si un document est expiré, sinon orange |

- Teintes du rond (`_accueil/geste-icon.tsx`) : jaune `bg-signal-soft text-on-signal` (`dark:text-signal`), vert `bg-success-soft text-success`, orange `bg-warning-soft text-warning`, rouge `bg-danger-soft text-danger`, gris `bg-surface-2 text-fg-2`.
- `{client}` : le nom du client saisi sur le devis, sinon « votre client » ; l'adresse d'envoi ne sert qu'au lien « Écrire ».
- Boutons de contact, dans cet ordre : « Appeler » (`tel:`, téléphone du dernier message, sinon « Téléphone du client » du devis), sinon « Écrire » (`mailto:` à l'e-mail du client ou à l'adresse d'envoi, objet « Votre devis n° … »), sinon « Ouvrir le devis » ; « Ouvrir le devis » vient alors en secondaire.
- Le Tri compte un lot de 20 chantiers par jour (`TRI_BATCH`) : la chose « tri » disparaît quand les 20 sont triés, ou quand aucun chantier n'est du jour.
- Montant d'un devis accepté : son HT accepté (`accepted_net`), même si le montant du suivi a changé. La part jamais envoyée d'un groupe dont la seule part envoyée a été refusée n'apparaît nulle part, ni en « part non envoyée » ni en « devis prêt ».

Dates relatives (`src/lib/format.ts`) : `relativeDay(jour)` → « Aujourd'hui », « Hier », « Mercredi 28 octobre » (titres de groupe) ; `relativeDateTime(instant)` → « aujourd'hui à 6 h 02 », « hier à 15 h 10 », « le 26 octobre à 15 h 10 », « le 1er novembre à 9 h 05 ». Préférez-les aux dates brutes quand l'ancienneté compte.

### Paramètres : panneau « Collecte »

L'ancien panneau « Sources » de l'accueil, déplacé sans changement de rendu dans `parametres/sources-panel.tsx` : `Panel id="collecte" title="Collecte"`, en pleine largeur sous les autres panneaux, description « {n} projets au total, collectés chaque matin. », et « Lancer la collecte » (`CollectButton size="sm"`, secondaire) dans son en-tête. Les sources dans le même état sont résumées sur une ligne (point d'état et mots : « Collecté aujourd'hui à 6 h 02 », « Pas de collecte ce matin, dernière hier à 15 h 10 » en orange après 8 h, « Échec de la collecte »), les autres ont chacune leur ligne, et « Voir le détail par source » déplie la liste complète. Description de la page : « Réglages de l'équipe, de la collecte et de cet appareil. ». L'accueil y renvoie (`/parametres#collecte`) quand la collecte est en retard.

## 8. Mouvement et accessibilité

- **Jetons** (`globals.css`) : un seul easing, `--ease-outil` (`cubic-bezier(0.2, 0, 0, 1)`), et deux durées, `--duree-cran` (120 ms) et `--duree-zoom` (240 ms). Menus, palette et feuilles gardent leurs ~150 ms.
- **Seuls mouvements permis**, en plus de ce que l'utilisateur ouvre (menu, palette, feuille) et du glissement de la carte du Tri (§ 11) :
  - la **révélation** des pages qui ont un squelette propre (Tri, À valider, Suivi, Chantier signé ; l'accueil entre seul) : le squelette sort et le contenu entre **en opacité seule, 120 ms, sans délai** (`Revele`, `SqueletteSortie`, § 5) ; rien n'attend un ornement dans un outil ouvert vingt fois par matin (critère : au plus 150 ms de plus que l'échange sec de v3.2 ; mesuré à l'intégration sur Tri, À valider et Suivi : 138 à 152 ms du début à la fin de la transition). Le reste de la page change d'un coup (`::view-transition-old(root)` masqué, pas de fondu de 250 ms du navigateur), et la barre d'onglets (`viewTransitionName: "barre-onglets"`) reste fixe au-dessus du contenu qui entre ;
  - le **point du chargement** d'un lien du menu, qui glisse sur son trait de cote (`animate-point-cote`, § 6) ;
  - au Tri seulement, le **cran du Mètre** (la case qui vient d'être remplie, 120 ms en 3 pas, `Metre cranIndex`) et une **vibration de 8 ms** aux trois décisions (`navigator.vibrate?.(8)`, dans un `try`, sans réglage ; rien sur iPhone, qui ne vibre pas).
- **Jamais** : paire d'objets entre pages (pas de `name` sur une `ViewTransition`), ressort, flou, animation d'entrée hors révélation, effet de soulèvement au survol, pulsation, célébration animée, confetti (§ 13), réglage « Retour au toucher ».
- **Réduction des animations** (`prefers-reduced-motion`) : tout est instantané, règles déjà posées dans `globals.css` (transitions de vue à 0 s, point du chargement immobile au milieu, pas de cran). Toujours `motion-reduce:animate-none` sur une autre animation.
- Ce qui attend reste immobile : squelettes statiques, sans pulsation ; mètre de l'accueil sans mouvement.
- Quand une action fait disparaître ce qu'on regardait (« Marquer comme répondu », date de début enregistrée, décision du Tri), le focus va au titre ou à l'avis suivant (`tabIndex={-1}`) et une zone `aria-live="polite"` dit ce qui s'est passé (« Noté. Prochaine chose à faire : … », « Date enregistrée. »).
- Focus visible partout : anneau bleu 2 px, décalage 2 px (déjà global via `:focus-visible`). Ne jamais mettre `outline-none` sans remplacement.
- Cibles tactiles : 44 px au doigt (`pointer: coarse` : boutons, champs, onglets de filtre, éléments de menu, liens de retour et d'en-tête de panneau du kit), 48 px pour le bouton principal moyen ; 40 px à la souris (§ 10).
- `aria-current="page"` sur la navigation active (fait par le shell et `FilterTabs`) ; l'onglet d'origine allumé ne l'a pas (§ 6) ; `aria-current="true"` sur la case active d'un cartouche. Un libellé pour chaque champ (`Field`). Groupes de choix (feuilles du Suivi, de l'envoi du devis, du début des travaux) : vrais `<input type="radio">` visuellement masqués dans un `<fieldset>` avec sa `<legend>`, l'anneau de focus sur la carte.
- Contraste AA dans les deux modes : texte courant en `fg`/`fg-2`/`muted`, jamais en `faint`. Encre sur béton 15,9:1 ; `on-ink` sur `ink` en sombre ≥ 15:1 ; indicateur d'attente du menu ≥ 3:1 contre le fond de la barre (WCAG 1.4.11).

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
- `text-white` sur un fond coloré (illisible en sombre) : `text-on-solid` / `text-on-signal` ;
- jaune comme couleur de texte sur fond clair ;
- voile, dégradé ou texte posé sur une image (vue aérienne, photo d'ambiance) : une pastille sur son propre fond, comme « © swisstopo » ;
- montant estimé présenté comme réel, montant isolé sans « HT » ou « TTC », autre formateur que `formatChf` ;
- un montant recalculé pour un devis accepté (« 18'980.26 » au lieu de « 18'980.25 »), ou un montant modifiable après la signature ;
- `toLocaleString` pour un nombre à l'écran (`formatCount`, `formatRate`) ; « 75% » sans espace ;
- « 01.11.2026 » ou « 1 nov. » à l'écran (`shortDate`, `longDate`) ;
- `Building2` ou une autre icône à côté du nom d'une entreprise : son sceau (`MetaItem kind="company"` avec ses `marks`) ;
- un bouton désactivé au repos dans À valider (brouillons et relances) : on dit ce qui manque, et le geste mène au champ ;
- le bleu pour un bouton principal ou un élément actif (encre) ;
- un cartouche dont les cases ne filtrent rien et ne portent pas l'objet de la page ;
- une coupe d'une seule couche, une assise d'une seule pierre, un dessin qui ne porte pas un nombre vrai ;
- un appel à un service extérieur pendant le rendu d'une page (§ 14) ; la tuile cadastrale colorée ;
- Yzox côté client : ni marque, ni bleu, ni nom dans l'onglet (§ 12) ;
- confettis, célébrations animées, « Bravo ! ».

## 10. Téléphone

- Tester à 375 px, clair et sombre : aucun défilement horizontal (`document.documentElement.scrollWidth === innerWidth`).
- **Au doigt** (`pointer: coarse`, jetons `--control-h` et `--control-h-primary`) : commandes et champs de 44 px, bouton principal moyen de 48 px ; à la souris, 40 px. Pas dans l'espace client (`.vitrine` garde 40 px et ses hauteurs fixées, § 1).
- Mesurer aussi à 390 × 844, au doigt : sur l'accueil, le titre de « Maintenant » et son bouton principal au-dessus de la barre d'onglets ; sur le Tri, le titre de la carte au-dessus de la barre d'actions (§ 11) ; dans À valider, le premier bouton d'envoi au-dessus de la barre d'onglets ; dans l'espace client, le total TTC au-dessus de la barre d'actions (aussi à 375 × 812 ; pas garanti sur un écran plus court).
- Pas de rangée de navigation qui défile : la barre d'onglets et la feuille « Plus » suffisent.
- Actions d'en-tête : deux par rangée à parts égales, une action seule en pleine largeur, jamais une pile de boutons pleine largeur (`headerActionsClass`, fait par `PageHeader` et `PageCartouche`). Filtres d'une longue liste dans une feuille (« Filtres »), avec une phrase de résumé. Dans une ligne de liste, les boutons passent sous le texte : `flex flex-col gap-3 sm:flex-row sm:items-center`.
- Tableaux larges : `overflow-x-auto` sur le conteneur du tableau seulement, ou passage en liste de lignes sous `sm`.
- Champs à 16 px (`inputClass` le fait), cibles ≥ 44 px au doigt, rien de fixe en bas qui masque le contenu.

## 11. Tri des chantiers (`/tri`)

L'écran du matin : les chantiers pertinents du jour, **une carte à la fois**, classés par fenêtre qui se ferme, joignabilité et ampleur (`src/triage/priority.ts`). Pour chacun, une décision : « On y va », « Écarter » ou « Plus tard ».

### Mise en page

- **En-tête** : h1 « Tri des chantiers » (`font-display text-page-sm lg:text-page` : la seule page de l'application dont le h1 reste à 24/30 au téléphone, voir le critère de hauteur ; titre d'onglet « Tri des chantiers — Yzox ») et à droite, s'il y a des messages prêts, la pastille-lien « 2 prêts à partir » (`Badge tone="signal"`, vers `#prets`, 44 px au doigt sans grandir la rangée). Dessous, le `Metre` en `lg` : les décisions du jour transmises par le serveur, plus celles de la page (ajoutées à chaque décision, avec un cran sur la case qui se remplit, retirées à chaque annulation, sans animation), la suivante en jaune ; puis, en `text-muted tabular-nums`, « 7 sur 20. Encore 13 pour finir les 20 du jour. », et une fois le lot fini « Les 20 du jour sont triés. » (« Et 6 de plus. » au-delà ; « Le chantier du jour est trié. » pour un lot d'un seul). « Chantier 3 sur 20. Encore 48 aujourd'hui, 112 en réserve. » a disparu.
- **Lot du jour** : 20 chantiers au plus (`TRI_BATCH`), décidés aujourd'hui ou encore dans la file du jour ; le reste attend en réserve, et une décision prise sur une carte de la réserve compte dans les 20. La page lit `getDayCounts()` comme la pastille du menu : les deux disent le même nombre. Si ce décompte échoue, le Tri reste utilisable et le mètre s'en tient au lot affiché.
- **Avis**, repliés sur une ligne : un seul `<details>` de 42 px, 44 px au doigt (`rounded-row border border-line bg-surface`, `text-small`), avec `TriangleAlert` en `warning` (ou `Info` en `muted` s'il n'y a pas d'avertissement), « À lire : » puis les versions courtes jointes par « , » et coupées sur une ligne : « collecte ancienne (28 oct.) » (« aucune collecte réussie »), « envoi depuis l'application non configuré », « fiche de MS incomplète ». Déplié, il montre les `Notice` complètes avec leurs liens.
- **Guide de première visite**, sur une ligne `text-small text-fg-2` : « Trois gestes : On y va (ou glissez à droite), Écarter (ou glissez à gauche), Plus tard. Rien ne part sans votre confirmation. » (les parenthèses seulement au doigt et au stylet, `pointer-fine:hidden`), et un bouton ghost `sm` « Compris ». La première décision le retire aussi (même clé que « Compris ») : la barre « Annuler » qui paraît alors ne cache pas le titre de la carte suivante. Le dessin `guide.svg` n'est plus affiché ; le fichier reste.
- **Place des avis et du guide** : au téléphone, au-dessus de la carte ; sur ordinateur, en tête de la colonne de droite (`lg:col-start-8`), la carte occupant deux rangées à gauche. C'est le seul placement qui garde le résumé de la carte visible à 1280 × 800 ; le guide peut y tenir sur deux lignes.
- **Critère de hauteur** : à 390 × 844 et à 1280 × 800, avec les avis et le guide, le bas de la première ligne du titre de la carte reste au moins 16 px au-dessus du haut de la barre d'actions collée, et encore après une décision, quand la barre « Annuler » paraît. Mesuré avec les commandes de 44 px au doigt : 19,5 px au téléphone et 61,5 px sur ordinateur avant la décision, au moins 21,5 px après. Avec un h1 de 28/36, la marge tombait à 13,5 px au téléphone : le h1 du Tri reste donc en `text-page-sm` au téléphone. À 375 × 812 avec les avis et le guide, le titre passe sous la barre (taille hors du critère). D'où la vue aérienne de 144 px au téléphone et 208 px sur ordinateur, et, sur ordinateur, une barre « Annuler » basse (40 px, sous la barre d'actions, marge du bas réduite à 8 px tant qu'elle est là).
- Téléphone : la carte, puis le plateau « Prêts à partir » et « Appels d'offres retenus ». Ordinateur : grille `lg:grid-cols-12 lg:gap-8`, carte en `col-span-7`, colonne de droite en `col-span-5` (avis et guide, puis « À suivre » : les 8 cartes suivantes en lignes, puis les deux mêmes panneaux).

### Anatomie de la carte (`tri/triage-card.tsx`)

`rounded-panel border border-line-strong bg-surface overflow-hidden`, sans ombre. De haut en bas :

1. **Vue aérienne** `SiteThumb`, pleine largeur : 144 px au téléphone (`h-36`), 208 px sur ordinateur (`lg:h-52`) ; plaque neutre sans coordonnées.
2. **Cartouche**, comme au bas d'un plan : deux colonnes « Commune » et « Dossier » séparées par des filets `border-line` (libellé `text-small text-muted`, valeur `font-medium tabular-nums`), puis la `Cote` de la fenêtre sur toute la largeur (« Déposé le » et tirets pour Genève).
3. **Corps** (`p-5 space-y-4`) : `Tag` et `ScoreBadge`, le résumé de l'IA en titre (`font-display text-section line-clamp-3`, repli sur `projectHeading`, en casse de phrase s'il crie : `cardHeading`, par `displayHeading`), `Meta` avec l'adresse et la parcelle.
4. « Pourquoi en tête : Ferme dans 3 jours, architecte joignable par courrier. » (`text-small text-fg-2`) : les deux raisons les plus fortes du classement.
5. « Entreprises concernées » : puces-boutons de la hauteur des commandes (40 px, 44 px au doigt) qui passent à la ligne (`Matiere`, nom court, `ScoreBars`, `aria-pressed`) ; cochée `border-accent bg-accent-soft text-accent`, décochée `border-line-strong text-muted`. Toutes cochées par défaut.
6. « Joindre » : icône du canal et phrase (« Courrier à Peter Blatter Architektur AG, Murten », « E-mail à info@bureau.ch », « Contact à trouver : l'avis vaudois ne nomme pas l'architecte. »), puis les pastilles « Plan publié : devis possible » (`accent`), « Bureau contacté le 12 oct. » (`warning`), « Brouillon déjà prêt pour FS Chauffage ».
7. Lien « Voir la fiche du projet » (`text-small font-medium text-accent`, cible de 44 px au doigt) vers `/projets/{id}?depuis=tri` : la fiche du lieu revient au Tri (« Tri » en retour, onglet « Tri » allumé). Entrée y mène aussi ; « Préparer l'offre » des appels d'offres retenus, vers `?depuis=tri#offres`.

La carte courante est une `section` annoncée « Chantier 3 sur 20 : {résumé} » ; le focus y revient après chaque décision.

### Trois boutons, toujours ; le glissement n'est qu'un raccourci

- « Écarter » (secondaire, `X`), « Plus tard » (secondaire, `Clock`), « On y va » (principal, `Check` ; « On répond » pour un appel d'offres). Sans entreprise cochée, « On y va » est désactivé avec « Choisissez au moins une entreprise. ».
- Téléphone : barre collée au-dessus des onglets (`bottom-[calc(var(--tab-bar-height)+1px+env(safe-area-inset-bottom))]`, `grid grid-cols-[1fr_1fr_1.3fr] gap-2`, boutons de 48 px). Ordinateur : au bas de la carte, collée au bas de l'écran (`lg:bottom-0`, fond `bg`) tant que la fin de la carte n'est pas visible, avec les raccourcis en `<kbd>` (`text-micro`, filet) et `aria-keyshortcuts` sur les boutons.
- Le glissement de la carte (droite : On y va ; gauche : Écarter, qui ouvre les motifs) et le clavier (→ ou G, ← ou E, P, Z pour annuler, Entrée pour la fiche) ne font que **doubler** les boutons : aucune décision n'existe seulement au geste. Le clavier est ignoré dans un champ ou quand une feuille est ouverte.
- Chaque décision s'applique tout de suite (carte suivante), remplit la case du Mètre d'un cran (120 ms) et fait vibrer le téléphone 8 ms (`navigator.vibrate?.(8)` dans un `try`, sans réglage ; rien sur iPhone) ; elle s'annule pendant 6 s (barre « Annuler », `aria-live="polite"`, ou Z). Sans réseau, la carte revient avec « Pas de réseau : la décision n'a pas été enregistrée. ».
- « On y va » fait rédiger un message commun : **rien ne part sans un second toucher explicite** dans le plateau « Prêts à partir » (e-mail, courrier ou appel).
- Feuilles `Sheet` : motifs (`tri/reason-sheet.tsx`) et report (`tri/snooze-sheet.tsx`), options pleine largeur de 48 px. La fiche projet les reprend dans sa ligne « Décision ».

### Fin du lot

Après la dernière carte : le dessin `termine.svg`, puis `EmptyState` « Les 20 du jour sont triés » quand le lot du jour est fini (« Le chantier du jour est trié » pour un seul), sinon « Tri terminé », avec « Aujourd'hui : 8 gardés, 9 écartés, 3 plus tard. » (« Aucune décision aujourd'hui. »). Bouton principal : « Voir les 3 messages » (`#prets` ; « Voir le message » pour un seul) si le plateau en contient, sinon « Voir la suite de la journée » (vers l'accueil) s'il reste d'autres choses à faire. « Continuer (n) » ou « Continuer avec la réserve (n) » passe alors en secondaire ; seul, il reste principal.

### Exception de mouvement

Seule exception au §8 : **la carte suit le doigt**. Pointer Events, au toucher et au stylet seulement (à la souris, la carte reste sélectionnable et le guide ne parle pas de glisser), `touch-action: pan-y` (le défilement vertical reste libre), `translateX(dx)` et `rotate(dx/24 deg)`, étiquette au bord (« On y va » en `bg-accent text-on-solid`, « Écarter » en `bg-surface-2 text-fg-2`). La carte part au-delà de 35 % de la largeur, ou sur un lancer de plus de 0,5 px/ms et d'au moins 64 px ; sortie en 150 ms, sinon retour au centre. Avec `motion-reduce`, la carte ne bouge pas (seule l'étiquette paraît) et le changement de carte est instantané. Sur cet écran, seuls s'y ajoutent la révélation de la page (§ 8) et le cran du Mètre, avec la vibration ; la barre d'actions collée ne bouge pas pendant la révélation.

### Exception d'image

La vue aérienne swisstopo (`SiteThumb`) est la **seule image réelle** de l'application : sans voile, dégradé ni filtre, même en mode sombre, avec la mention « © swisstopo ». Elle est permise sur la carte du Tri (zoom 17) et, au zoom 18 (la parcelle), sur la fiche du lieu, à côté de la parcelle dessinée (17 ou 16 si la parcelle ne tient pas dans le cadre, § 14), sur « Chantier signé » (§ 13), sur « Dernier chantier gagné » de l'accueil, sur la ligne « Lieu des travaux » de la fiche du devis et sur la couverture de l'espace client (§ 12). La carte nationale grise (Carte, connexion) n'est pas une photo : elle est inversée en sombre. Jamais de photo de chantier générée ni d'image d'illustration dans l'application : une fausse image entamerait la confiance. Seule exception, côté client : la photo d'ambiance du métier, en repli de la couverture quand le lieu n'est pas connu, toujours marquée « Image d'illustration » (§ 12).

### Illustrations au trait

Des dessins monochromes, affichés par `mask-image` sur un bloc `bg-muted` (`tri/tri-illustration.tsx` pour `public/tri/`, `LineIllustration` pour `public/plan/`) : ils suivent le mode sombre et n'ajoutent aucune couleur ; si l'image ne charge pas, une icône lucide la remplace. **Réservés** à :

- les états vides du Tri : « Tri terminé » et « Les 20 du jour sont triés » (`tri/termine.svg`), « Rien à trier pour l'instant » (`tri/vide.svg`), en 160 × 120 px. `tri/guide.svg` n'est plus affiché ;
- « Journée bouclée » sur l'accueil (`plan/journee-bouclee.svg`, 160 × 120 px, § 13) ;
- l'absence de vue aérienne et de coupe sur « Dernier chantier gagné » (`plan/sans-vue.svg` : envoi gagné, devis d'une seule couche). Ailleurs, un dessin de données remplace le gris : la coupe du devis sans lieu sur « Dernier chantier gagné » et « Chantier signé », le sceau de 96 px sur « Chantier signé » quand il n'y a pas de coupe (§ 13).

Nulle part ailleurs. Ce sont des traits noirs d'épaisseur régulière sur fond transparent, sans texte, chiffre ni remplissage, `viewBox` sans taille fixe.

### Ailleurs dans l'application

- **Pastille** : le reste des 20 chantiers du jour sur « Tri » (menu, onglet), jamais plus de 20 (§ 6). L'icône de l'application porte désormais le nombre de choses à faire de toute la journée, posé par `AppBadge` et par l'alerte du matin ; le Tri ne la pose plus.
- **Accueil** : le Tri est une chose à faire parmi les autres, à son rang (après les questions des clients, les messages urgents, les affaires gagnées à planifier, les devis relus et les fiches à compléter), avec le mètre et « Trier les chantiers » ou « Reprendre le tri » (§ 7).
- **Plateau « Prêts à partir » vide** alors que des brouillons peuvent partir (`drafts_sendable`) : « Aucun message commun prêt. 4 brouillons peuvent partir. » (« 1 brouillon peut partir. ») et le lien « Ouvrir À valider » ; sinon la phrase habituelle (« Rien à envoyer pour l'instant : « On y va » prépare un message commun. »).
- **À valider** : sous-groupe « Messages communs (k) » en tête de « Peuvent partir » (`ReadyTray variant="panel"`), seulement s'il y en a, ou le temps de confirmer le dernier envoi (« Envoyé. Prochaine action le … »).
- **Fiche du lieu** : ligne « Décision » en tête du panneau « Pour vos entreprises » (« Pas encore trié », « Gardé le 2 nov. », « Écarté : trop petit », « Plus tard : au permis délivré »), boutons secondaires « Garder », « Écarter », « Plus tard », ou « Annuler la décision » ; « On répond » et « Écarter » pour un appel d'offres. Dès que deux entreprises pertinentes n'ont pas encore écrit pour ce chantier, le bouton principal de l'en-tête du panneau est « Préparer un message commun » (ou « Ouvrir le message commun ») ; sur un projet écarté ou reporté, « Préparer un message commun » disparaît et aucun bouton n'est principal tant que la décision n'est pas annulée ; les entreprises sans score passent sous « Autres entreprises (n) ».

## 12. Vitrine client

Ce que le client et l'architecte voient d'une entreprise : l'espace client du devis (`/devis/accepter/[token]`), son aperçu pour l'équipe (`/apercu/devis/[quoteId]`) et le PDF du devis. **Aux couleurs de l'entreprise, jamais de Yzox** : ni marque, ni bleu, ni « Yzox » dans le titre de l'onglet ou sous l'icône d'écran d'accueil. Ce qui touche le client est vrai : la vue aérienne de sa parcelle, la signature du patron déjà posée, le montant du devis.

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

« Envoyer au client » (ou « Renvoyer au client ») est toujours sur la fiche du devis et ouvre la fenêtre « Envoyer le devis » (`send-quote-dialog.tsx`). En tête, « Manière d'envoyer » : trois cartes radio de 48 px (vrais `<input type="radio">` masqués dans un `<fieldset>`, anneau de focus sur la carte) ; choisie d'office, « Par e-mail » si l'envoi est réglé, sinon « Par un lien ». Les gestes qui font partir le devis sont en `success`. Chaque envoi note son canal (`quotes.sent_channel`).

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

- En haut, un bandeau `border-b border-line bg-surface-2 text-small` : « Aperçu : votre client verra cette page. Rien n'est compté ni envoyé. » et le bouton `sm` « Revenir au devis ».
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

On y arrive par l'alerte « Devis n° … accepté par … », par « Gagné » noté dans le Suivi (redirection après l'enregistrement), par « Fixer le début » de l'accueil, par la carte « Dernier chantier gagné », par « Voir le chantier signé » (ou « Voir l'affaire gagnée » pour un gain noté à la main) de la fiche du devis et par l'événement de l'agenda. Une affaire qui n'est plus gagnée renvoie à son devis ou à son envoi.

1. **Vue aérienne** `SiteThumb zoom={18}` : pleine largeur au téléphone (`-mx-5 -mt-6 h-[42vh] max-h-[360px]`), `h-[360px] rounded-panel border border-line` sur ordinateur (`col-span-7`). **Sans position**, un dessin qui porte un nombre vrai à la place du gris : la **coupe** du devis en planche (`Coupe variant="planche"`, 240 px au téléphone, 320 px dès 1024 px, centrée dans le même cadre `bg-surface` à filet `line`, 280 px de haut au moins), sur ses postes affichés et, pour la version signée, les options choisies par le client, cote totale au HT accepté ; seulement à partir de 2 couches comptées, et seulement si la coupe porte le HT écrit sur la page (version signée en ligne, ou résultat noté égal à la somme des postes : un devis modifié après la signature ou noté à un montant négocié n'en a pas). Sinon (envoi gagné, devis d'une seule couche), le `Sceau size={96}` de l'entreprise, centré sur `bg-surface`, dans un cadre de 200 px : l'identité, sans faux nombre.
2. **Titre** : h1 (`text-page-m lg:text-page`) « Chantier signé » (signature en ligne) ou « Affaire gagnée » (résultat noté à la main, envoi d'offre), aussi titre d'onglet (« Chantier signé — Yzox »), dessous le titre du chantier en `text-fg-2` (le titre accepté s'il a changé depuis).
3. **Cartouche** à filets (`dl`, `rounded-panel border border-line-strong`) : « Client », « Devis n° » (« Entreprise » pour un envoi), « Signé le 1er novembre 2026 à 1 h 15 » ou « Noté gagné le … » ; deux cases et une en pleine largeur au téléphone et dans la colonne de l'ordinateur, trois cases de 640 à 1023 px.
4. **Montant** en `<Montant size="xxl">` (chiffres de cote de 44 px) : « CHF 20'517.65 TTC » accepté, dessous le **HT accepté** (`wonNet`), « CHF 18'980.25 HT, avec 2 options. ». Un résultat noté ou un envoi n'a que le HT, en `xxl` ; sans montant noté, « Montant non noté dans le suivi. ».
5. **Entreprise** : `Sceau` de 28 (lettres avec voisines, `getCompanyMarks`) et nom ; puis le mois : « En novembre : 2e chantier gagné, CHF 37'000 HT au total. » (« 1er chantier gagné » ; le rang et le total comptent les gains du mois jusqu'à celui-ci, lus sur `won_wall`, comme « Gagné en novembre » de `Stakes`). Dessous, à partir de 2 pierres dans le mois seulement, l'`Assise` du mois, rapportée au mois le plus lourd de l'année, la pierre de ce chantier cerclée d'encre.
6. **Question ouverte** du client : `Notice` avec `MessageCircleQuestion`, « Le client demande : « … » », et le bouton ghost « Marquer comme répondu ».
7. **Actions** (`start-sheet.tsx`) : sans date, le bouton principal « Fixer le début des travaux » ; avec une date, `Notice tone="success"` « Début des travaux : lundi 1er mars 2027. Il figure dans l'agenda. », puis « Prévenir le client » (`mailto:`, objet « Début des travaux : {titre} » et un message prêt, que le patron envoie lui-même) et « Modifier la date ». Toujours, en secondaire : « Appeler le client » (`tel:`), « Itinéraire » (Google Maps, si la position est connue), « Voir le devis » ou « Voir l'envoi ». **Rien n'est envoyé au client depuis cet écran.**
8. **Signatures** (`Panel title="Signatures"`, deux colonnes dès 640 px) : « Pour {entreprise} » si le devis a été signé d'avance, puis « Bon pour accord », chacune sur sa plaque blanche avec « {nom}, {fonction} » ou « {nom}, le {date et heure} » ; « Signature non conservée » dans un cadre tireté si la preuve manque. Sur ordinateur, sous la vue aérienne ; au téléphone, en dernier, pour garder « Fixer le début des travaux » haut dans la page.

Le contenu entre en fondu (`Revele`) à la place de son squelette (`SqueletteSortie`).

**Feuille « Début des travaux »** (`Sheet`) : « La date entre dans l'agenda. Le client n'est pas prévenu automatiquement. » ; quatre cartes radio de 48 px, « Semaine prochaine (lundi 9 novembre) », « Dans deux semaines (lundi 16 novembre) », « Dans un mois (lundi 7 décembre) » et « Autre date » (champ date, « Du mois dernier à dans deux ans. ») ; la case cochée « Sa question est réglée » s'il y a une question ouverte ; « Enregistrer la date » (principal, 48 px) et « Annuler ». Hors plage : « Choisissez une date entre le mois dernier et dans deux ans. ». Le dimanche, la semaine de travail qui commence le lendemain compte encore comme « cette semaine ». Après l'enregistrement, le focus va sur l'avis de la date. La date crée l'événement « Début des travaux — {client} » de l'agenda et du flux `.ics` (`HardHat`, identifiant stable : changer la date le déplace).

### Journée bouclée

Sur l'accueil, à la place de « Maintenant », quand plus rien n'attend et qu'il y a au moins une entreprise (`_accueil/day-done.tsx`) : `LineIllustration` « journée bouclée » de 160 × 120 (repli : `CheckCheck` dans un rond `bg-success-soft`), h2 `#maintenant-titre` « Journée bouclée », puis ce qui a été fait aujourd'hui, en mots : « Aujourd'hui : 20 chantiers triés, 3 messages partis, 1 devis envoyé, 2 relances envoyées. » (les morceaux à zéro sont omis ; tout à zéro : « Rien ne vous attend pour l'instant. ») et « Les nouveaux chantiers arrivent demain matin, après la collecte. ».

La fin du lot du Tri (« Les 20 du jour sont triés », § 11) suit la même règle : un dessin au trait, ce qui a été fait, et la suite.

### Le mur de l'année (Statistiques)

Les Statistiques s'ouvrent sur lui : `Panel` « Le mur de 2026 », « Une assise par mois, une pierre par affaire gagnée. Contour plein : signé en ligne ; tireté : noté gagné à la main. Montants hors taxes. », puis `<Mur>` (§ 5) sur `won_wall(année)` : une assise par mois écoulé, janvier en bas et le mois en cours en haut ; les mois vides réunis en un bloc (« janv. à sept. », « Rien »). Au 1er novembre 2026 : novembre, 1 pierre (CHF 18'980 HT) ; octobre, 2 pierres (CHF 226'144 HT) ; un bloc de 9 filets. À zéro gain : « Rien encore cette année : le mur monte avec vos signatures. ».

- Les gains se lisent sous le mur, en liens (les pierres ne sont pas des cibles) : « Les 3 affaires gagnées en 2026 », la plus récente d'abord, chacune avec son sceau, son titre, le nom court, « Signé le 1er nov. » ou « Noté gagné le 31 oct. » et le montant HT, vers `/gagne/{kind}/{id}`.
- Années : `?annee=2025` choisit l'année (de 2025 à l'année en cours ; autre valeur : l'année en cours). Les onglets d'année (`FilterTabs`) n'apparaissent que si une année précédente a des gains ; en janvier et février, le mur de l'année précédente est replié dessous (`<details>` « Le mur de 2025 ») : le 2 janvier, la page ne s'ouvre pas sur un mur vide.
- Jamais d'assise dans `Stakes`. Sur « Chantier signé », l'assise du mois (ci-dessus).

## 14. Lieux et données publiques

La fiche du lieu (§ 7) montre des faits publics du lieu d'un projet, lus aux services de la Confédération (`api3.geo.admin.ch`, `identify`), sans clé, en « fair use » : **une lecture par fiche ouverte, jamais en lot**, gardée 90 jours dans `project_places`.

- **Parcelle** (mensuration officielle, couche `ch.kantone.cadastralwebmap-farbe`, au point publié en MN95) : géométrie (`Polygon` ou `MultiPolygon`), n° et EGRID. Seule la géométrie sert, redessinée à l'encre (`Parcelle`, § 5) : la tuile colorée n'est jamais affichée. Point publié sur le domaine public (« DP 1026 », une route) : la parcelle du bâtiment trouvé, avec « (bâtiment le plus proche du point publié) », sinon aucune. Contour simplifié à 0,5 m au-delà de 400 sommets, coordonnées au décimètre. Mention « © cantons, swisstopo ».
- **Bâtiment** (Registre fédéral des bâtiments et des logements, RegBL, `ch.bfs.gebaeude_wohnungs_register`), cherché à 25 m du point (`geometryFormat=geojson` ; les champs sous `attributes` sont lus aussi) : un candidat par EGID, bâtiment existant de 25 m² au moins (annexes et garages écartés), d'abord celui de la parcelle du point, sinon le plus proche. Lignes de « Le bâtiment » (`src/places/regbl-codes.ts`, catalogue RegBL 4.3, testé) : « Construit en 1871 » (ou l'époque : « Construit entre 1946 et 1960 »), « 2 niveaux, 4 logements », « Chauffage : chaudière au mazout, renseigné le 15 mai 2025 », « Eau chaude : chaudière au mazout » ; un code inconnu ou une date « - » sont omis, jamais un code brut. Source : « Registre fédéral des bâtiments et des logements (OFS), EGID 780878. ».
- **Jamais pendant le rendu** : la page lit le cache (`project_places`, lecture seule pour l'équipe, écrite par le serveur avec la clé de service). Cache absent, de plus de 90 jours, en « erreur » depuis plus d'un jour, ou lu à d'autres coordonnées que celles du projet (collecte corrigée) : `schedulePlaceRefresh` planifie la lecture **après la réponse** (`after()` de `next/server`, depuis le composant serveur de la fiche), une seule par rendu et une seule à la fois par projet dans l'instance du serveur. Rien n'est planifié pour une requête de préchargement (en-têtes `Sec-Purpose` ou `Purpose` ; le préchargement du routeur s'arrête au squelette et ne rend pas la page), ni pour un projet sans coordonnées (simap). La page n'attend jamais `refreshPlace` (3 appels au plus, 4 s chacun, qui ne lève jamais).
- **Première visite** : la page réserve le format des images (« Parcelle : lecture en cours ») et rend `LieuRefresh` (`projets/[id]/lieu-refresh.tsx`), qui fait **un seul** `router.refresh()` 3 s plus tard, si l'onglet est visible (sinon à son retour au premier plan) : la parcelle et « Le bâtiment » paraissent dès la première visite (les services répondent en 0,1 à 0,2 s). Si le cache manque encore, rien de plus : la visite suivante le montre.
- **Échec silencieux** : service injoignable ou délai dépassé, statut `erreur` (relu au plus tôt le lendemain) et rien n'est affiché (vue aérienne seule, ni parcelle ni « Le bâtiment ») ; rien au point (lac, hors parcelle), statut `vide`, vue aérienne seule et « Bâtiment non trouvé au point publié. ».
- **Usage interne seulement** : jamais dans une lettre, un e-mail, un PDF ni l'espace client. Aucune donnée de personne n'est gardée (ni propriétaire, ni requérant, ni adresse : le champ d'adresse du registre n'est pas enregistré). Aucun montant, aucune subvention, aucune phrase de conseil.
- **Autour** : « Autour, ce mois-ci » vient de la base (`place_nearby` : dossiers à 1 km publiés depuis 30 jours, dont pertinents ; dossiers au même point, à 15 m, toutes dates), pas d'un service public.
- Images : vue aérienne `ch.swisstopo.swissimage` (`SiteThumb`, « © swisstopo ») ; carte nationale grise `ch.swisstopo.pixelkarte-grau` (Carte, connexion). Pas de biographie du lieu (SITG) ni de fiche SAD genevoise dans cette version.

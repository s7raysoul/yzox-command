# Design de Yzox Command — « Chantier suisse »

Précis, clair, accueillant. **Les tâches d'abord.** Des repères familiers (menu à gauche, onglets en bas au téléphone, recherche ⌘K), et une personnalité qui tient à quelques choix voulus : le jaune chantier, les titres légèrement condensés, le logo Yzox Command, les barres de score. Pas de décoration.

Ce document est la règle à suivre pour toutes les pages. Les noms de classes et de props sont exacts : copiez-les.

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
| `accent` (+ `accent-hover`, `accent-soft`) | #1F4FD8 | #7FA2FF | « Bleu plan » : actions, liens, focus, sélection, élément actif du menu. |
| `signal` (+ `signal-soft`, `on-signal`) | #FFCE1F | #FFD43B | « Jaune chantier » : nouveau, à traiter, aujourd'hui. **Toujours avec un texte `text-on-signal`**, jamais comme couleur de texte sur blanc. |
| `success` / `success-soft` | #137545 | #4CC38A | Gagné, réussi, valide. |
| `warning` / `warning-soft` | #A15C00 | #F2B441 | Attention (bientôt échu, information manquante). |
| `danger` / `danger-soft` | #C2331F | #FF7A66 | Erreur, retard, suppression. |
| `on-solid` | #FFFFFF | #111316 | Texte sur un fond plein `accent`, `success` ou `danger`. |

**La couleur porte un sens, rien d'autre.** Bleu = on peut cliquer / c'est sélectionné. Jaune = nouveau ou à traiter. Vert = gagné. Orange = attention. Rouge = erreur, retard, destructif. Aucun dégradé décoratif, aucune lueur.

- Fond plein + texte : `bg-accent text-on-solid`, `bg-success text-on-solid`, `bg-danger text-on-solid`, `bg-signal text-on-signal`.
- Fond doux + texte : `bg-accent-soft text-accent`, `bg-success-soft text-success`, `bg-warning-soft text-warning`, `bg-danger-soft text-danger`.
- Les anciennes classes `text-white` sur un bouton deviennent `text-on-solid` (sinon illisible en sombre).

## 2. Typographie

Une seule famille : **Instrument Sans** (variable, graisse et largeur), chargée dans `src/app/layout.tsx`. Le `body` est en 15 px / 1,55.

| Rôle | Classes | Taille |
|---|---|---|
| Titre de page (h1) | `font-display text-page-sm lg:text-page` | 24 px téléphone, 30 px ordinateur |
| Titre de section (h2) | `font-display text-section` | 17 px, semi-gras |
| Texte courant | `text-body` (ou rien : c'est la taille du body) | 15 px |
| Petit texte | `text-small` | 13 px |
| Micro (pastilles, groupes du menu) | `text-micro` | 12 px |

- `font-display` = largeur 88 %, graisse 600, interlettrage serré. Les `h1`, `h2`, `h3` sont déjà condensés par défaut.
- **Chiffres tabulaires** (`tabular-nums`) pour les nombres, montants, dates, n° de dossier.
- **Casse de phrase partout** : « Nouvelles opportunités », pas « Nouvelles Opportunités ».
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
- Couleur : héritée du texte ; `text-muted` pour une icône d'accompagnement, `text-accent` pour l'élément actif.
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

- `variant` : `primary` (l'action principale, **une seule par zone**), `secondary` (défaut), `ghost` (action discrète), `danger` (supprimer, retirer), `success` (valider et envoyer).
- `size` : `md` (40 px, défaut) ou `sm` (40 px au téléphone, 32 px sur ordinateur).
- `loading` : roue + `aria-busy` + désactivé. `icon` : avant le texte. `type` vaut `"button"` par défaut : mettre `type="submit"` dans un formulaire.
- Le texte dit ce que fait le bouton : « Envoyer », « Préparer les brouillons », « Supprimer le document ». Pas de « → » ajouté.

### JobButton — `src/app/(app)/job-button.tsx`

Bouton qui lance une tâche de fond de `jobs-actions.ts` et affiche le résultat dessous.

```tsx
<JobButton start={startDraftsBatch} label="Préparer les brouillons" runningLabel="Rédaction des brouillons…"
  hint="En arrière-plan : une à deux minutes." icon={<Sparkles aria-hidden />} align="end" />
```

Props : `start`, `label`, `runningLabel`, `hint?`, `variant?` (défaut `primary`), `size?`, `icon?`, `align?` (`end` dans un en-tête de page), `className?`. Seule la variante `primary` passe en pleine largeur, et seulement sous 640 px ; jamais sur tablette.

`CollectButton` (`src/app/(app)/collect-button.tsx`) : « Lancer la collecte », **secondaire par défaut** (la collecte tourne déjà chaque matin). Props : `variant?`, `size?`, `align?`, `className?`. Sur l'accueil, il vit dans le panneau « Sources ».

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

- Liens (paramètres d'adresse), sans JavaScript. Onglets soulignés (filet bleu sous l'onglet actif), 40 px de haut. `count?` affiché dans une petite pastille après le libellé. `aria-current="page"` sur l'onglet actif.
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
- Champs : 40 px, rayon 10, bordure `line-strong`, anneau de focus bleu 3 px. `aria-invalid` passe la bordure en rouge.
- Formulaire : `space-y-5` entre champs, grille `grid gap-5 sm:grid-cols-2` pour les champs courts. Bouton d'envoi en bas, `primary`.

### Meta, MetaItem — `meta.tsx`

```tsx
<Meta>
  <MetaItem kind="place">{[p.commune, p.canton].filter(Boolean).join(", ")}</MetaItem>
  <MetaItem kind="company">{company.name}</MetaItem>
  <MetaItem kind="date">Publié le {formatDate(p.published_on)}</MetaItem>
  <MetaItem kind="reference">{ref.label} {ref.value}</MetaItem>
  <MetaItem kind="person">{p.architect}</MetaItem>
</Meta>
```

- `kind` : `place` (MapPin), `company` (Building2), `date` (CalendarClock), `reference` (FileText), `person` (User), `email` (Mail) ; ou `icon={<… />}` libre. `title?` pour l'info-bulle.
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
- Gradation d'urgence : passé, « Dépassé » en rouge ; aujourd'hui et demain, « Aujourd'hui » / « Demain » en jaune plein avec une horloge et l'heure si elle est connue (« Aujourd'hui 11 h 00 ») ; 2 à 7 jours, « J-3 » en jaune doux ; plus loin, la date courte (« 6 nov. »).
- Le libellé dit de quoi il s'agit (« Délai d'offre », « Fin d'enquête ») : jamais un mot seul comme « Offres ».

### Avatar, initials — `avatar.tsx`

`<Avatar name={displayName(profile.full_name, email)} size="sm" />` : initiales sur fond `accent-soft`. `size` : `sm` (28 px) ou `md` (32 px).

### Stat, StatGrid — `stat.tsx`

```tsx
<StatGrid>
  <Stat label="Offres envoyées" value={sent} hint="12 derniers mois" />
  <Stat label="Taux de réponse" value="34 %" href="/suivi" />
</StatGrid>
```

Pour la page Statistiques (chiffres séparés par des filets, pas de cartes). Pas de « chiffre héros » sur les autres pages.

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
<Menu label="Plus d'actions" trigger={<Ellipsis aria-hidden />} triggerClassName="grid size-10 place-items-center rounded-control hover:bg-surface-2">
  <Link href={…} role="menuitem" className={menuItemClass}><Pencil aria-hidden />Modifier</Link>
  <button type="button" role="menuitem" className={menuItemClass} onClick={…}><Trash2 aria-hidden />Supprimer</button>
</Menu>
```

Props : `trigger`, `label` (nom accessible), `placement?` (`bottom-end` défaut, `top-start`, `top-stretch` : au-dessus du bouton et à sa largeur exacte, pour le menu du compte dans la barre latérale), `className?`, `triggerClassName?`. Flèches, Échap, clic extérieur gérés.

### Brand, BrandMark — `brand.tsx`

`<Brand />` (marque + « Yzox Command », lien vers l'accueil ; `href={null}` sans lien ; `size="lg"`). `<BrandMark />` : le logo de l'application (`src/components/ui/brand-logo.png`, carré sombre aux coins arrondis et transparents). Icônes d'onglet et d'écran d'accueil : `src/app/icon.png` et `src/app/apple-icon.png`. Logo réservé à l'application : les devis portent le logo de l'entreprise.

### Utilitaire `cn` — `cn.ts`

`cn("a", cond && "b")` assemble des classes. `className` passé à un composant sert à la mise en page (marges, largeur), pas à changer ses couleurs.

## 6. Structure de l'application

- **Ordinateur (≥ 1024 px)** : menu latéral clair de 248 px (`shell/sidebar.tsx`), groupes « Au quotidien », « Prospection », « Gestion », puis Paramètres et le menu du compte. Barre du haut avec la recherche (⌘K / Ctrl K).
- **Téléphone (< 1024 px)** : barre du haut (marque, recherche, compte) et **barre d'onglets en bas** : Accueil, Projets, À valider, Suivi, Plus. « Plus » ouvre la feuille « Menu » : les autres pages en tuiles sur deux colonnes, sous les mêmes titres de groupe que la barre latérale (« Au quotidien », « Prospection », « Gestion »), puis Paramètres et le compte. Le contenu a déjà une marge basse : rien ne passe sous la barre. Un élément collé en bas (`sticky`) au téléphone se place au-dessus de la barre avec `bottom-[calc(var(--tab-bar-height)+1px+env(safe-area-inset-bottom))] lg:bottom-0` (`--tab-bar-height` défini dans `globals.css`).
- **Palette de commandes** (`shell/command-palette.tsx`) : avant toute saisie, « Actions » (`QUICK_ACTIONS` de `nav.ts` : relire les brouillons, voir les relances, voir les nouvelles opportunités) puis « Aller à » (toutes les pages), sans rien de présélectionné ; les flèches choisissent. En tapant : pages filtrées et projets (titre, description, commune, n° de dossier), chaque projet sur deux lignes de titre avec commune, date de publication, n° de dossier et type. Sans résultat : « Ouvrir la liste des projets et ses filtres ». `usePalette().openPalette()` l'ouvre depuis un composant client.
- Les pages du menu sont définies une seule fois dans `shell/nav.ts` (menu, onglets, feuille « Plus », palette). Ajouter une page = l'ajouter là.

## 7. Modèles de page

Chaque page renvoie `<div className="space-y-8 lg:space-y-10">` (ou `space-y-6` pour une page courte).

### En-tête — `PageHeader` (`src/app/(app)/page-header.tsx`)

```tsx
<PageHeader
  title="À valider"
  description="Relisez chaque brouillon, complétez le destinataire, puis envoyez."
  actions={<JobButton … align="end" />}
/>
<PageHeader back={{ href: "/projets", label: "Projets" }} title={project.title} description={…} actions={…} />
```

- `title`, `description?` (**une** phrase en `muted`, ou des éléments en ligne : `Meta`, `Tag`, `Deadline`), `actions?` (à droite sur ordinateur ; dessous et pleine largeur au téléphone), `back?` (`{ href, label }`, lien de retour avec chevron au-dessus du titre).
- Il n'y a plus de surtitre (`eyebrow` a été retiré). `children` marche encore comme `actions`, mais passez à `actions`.
- Les longues explications quittent la description : une phrase dans l'en-tête, le reste dans un `Panel` repliable (`<details>`) ou l'état vide.

### Page liste (Projets, Architectes, À valider)

1. `PageHeader` (titre, nombre de résultats en description, action principale).
2. Filtres : `FilterTabs` (et/ou champs `selectClass` + recherche `inputClass` dans une rangée `flex flex-wrap gap-3`).
3. `Panel flush` + `<ul className={listClass}>`. Chaque ligne : première rangée de statut (ScoreBadge, Tag, Badge), titre `font-medium text-fg line-clamp-2`, `Meta` dessous, à droite une `Deadline` ou des actions (`Button size="sm"`). Ligne cliquable = `rowClass` sur le lien ; si la ligne contient des boutons, le titre seul est le lien.
4. Vide : `EmptyState` dans le panneau.
5. Notes de source : `<footer className="space-y-1 text-small text-muted">`.

### Page détail (Projet, Architecte, Entreprise)

1. `PageHeader` avec `back` (vers la liste), `Meta` dans `description` si utile, actions à droite.
2. Grille `grid gap-6 lg:grid-cols-12 lg:gap-8` : contenu principal `lg:col-span-8`, colonne secondaire `lg:col-span-4` (analyse IA, contacts, pertinence).
3. Chaque bloc = `Panel` avec titre en casse de phrase. Ancres conservées (`id="dossier"`, `id="documents"`…) via la prop `id` de `Panel`.
4. Données clé/valeur : `<dl className="grid grid-cols-[minmax(0,10rem)_1fr] gap-x-4 gap-y-2 text-[15px]">` avec `dt` en `text-muted`, `dd` en `text-fg` (`tabular-nums` pour les numéros).

### Page formulaire (Nouvelle entreprise, Paramètres)

- `PageHeader` avec `back`. Un `Panel` par groupe de champs (« Coordonnées », « Métiers », « Zone d'intervention »), `Field` + `inputClass`, `space-y-5`.
- Bouton principal en bas du dernier panneau (ou barre d'actions `flex justify-end gap-2`), avec `loading`. Message de résultat : `FormMessage`.
- Erreurs : dire ce qui s'est passé et comment corriger (« L'adresse e-mail n'est pas valide. Vérifiez-la. »).

### États vides

Toujours `EmptyState` : icône parlante, titre court (« Aucun projet pour ces critères »), une phrase qui dit quoi faire (« Modifiez les filtres ou lancez une collecte depuis l'accueil. »), et le bouton correspondant si l'action existe.

### Filtres

- Une dimension courte (≤ 6 valeurs) : `FilterTabs`.
- Une dimension longue (cantons, entreprises nombreuses) : `<select className={selectClass}>` dans un `<form method="get">` avec un bouton « Filtrer », ou `FilterTabs` qui défile.
- Option « afficher aussi… » : lien `text-small font-medium text-accent hover:underline` sous les filtres.

### Accueil (`src/app/(app)/page.tsx`)

L'écran du matin, **les tâches d'abord** :

1. En-tête sans bouton : « Bonjour {nom complet du profil} » (« Bonjour Fabrice Sousa »), la date en mots, puis ce qui attend l'utilisateur (« 10 brouillons vous attendent. »). Les chiffres de la semaine vont dans « Nouvelles opportunités ».
2. Ordinateur, première rangée : à gauche « À faire » puis « Sources » (7 colonnes), à droite « Prochaines échéances » (5 colonnes). Téléphone : À faire, Échéances, Opportunités, Sources.
3. « À faire » : chaque ligne est un lien entier (icône teintée, phrase, détail). Sur ordinateur, un bouton à droite dit l'action ; **le premier est le bouton principal de la page** (« Relire les brouillons »), les autres sont secondaires. Au téléphone, un chevron à la place du bouton. Teinte de l'icône : jaune pour ce qui est à traiter (brouillons, relances, actions du jour), rouge pour le retard ou l'expiré, orange pour ce qui expire bientôt, gris pour l'information (devis).
4. « Prochaines échéances » : titre sur toute la largeur, puis une ligne avec la `Deadline`, la commune et l'entreprise (ou « 3 entreprises », liste en info-bulle).
5. « Nouvelles opportunités » en pleine largeur : onglets par entreprise avec le nombre de la semaine ; projets regroupés sous un titre de jour (« Aujourd'hui », « Hier », « Mercredi 28 octobre ») et triés par score dans le jour ; une ligne = score, titre, une ligne d'informations (commune, entreprise si « Toutes », commune prioritaire, délai d'offre), type à droite. Le lien « Voir tous les projets » garde l'entreprise choisie.
6. « Sources » : une ligne par source, avec un point d'état et des mots (« Collecté aujourd'hui à 6 h 02 », « Pas de collecte ce matin, dernière hier à 15 h 10 » en orange après 8 h, « Échec de la collecte »), « Aucun nouveau, 141 au total ». Bouton « Lancer la collecte » (secondaire) dans l'en-tête du panneau.

Dates relatives (`src/lib/format.ts`) : `relativeDay(jour)` → « Aujourd'hui », « Hier », « Mercredi 28 octobre » (titres de groupe) ; `relativeDateTime(instant)` → « aujourd'hui à 6 h 02 », « hier à 15 h 10 », « le 26 octobre à 15 h 10 ». Préférez-les aux dates brutes « 28.10.2026 15:10 » quand l'ancienneté compte.

## 8. Mouvement et accessibilité

- Mouvement seulement pour ce que l'utilisateur déclenche (menu, palette, feuille : ~150 ms). Pas d'animation d'entrée, pas d'effet de soulèvement au survol, pas de pulsation. Toujours `motion-reduce:animate-none` sur une animation.
- Focus visible partout : anneau bleu 2 px, décalage 2 px (déjà global via `:focus-visible`). Ne jamais mettre `outline-none` sans remplacement.
- Cibles tactiles ≥ 40 px (les boutons et champs du kit le sont).
- `aria-current="page"` sur la navigation active (fait par le shell et `FilterTabs`). Un libellé pour chaque champ (`Field`).
- Contraste AA dans les deux modes : texte courant en `fg`/`fg-2`/`muted`, jamais en `faint`.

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
- jaune comme couleur de texte sur fond clair.

## 10. Téléphone

- Tester à 375 px, clair et sombre : aucun défilement horizontal (`document.documentElement.scrollWidth === innerWidth`).
- Pas de rangée de navigation qui défile : la barre d'onglets et la feuille « Plus » suffisent.
- Actions d'en-tête dessous et en pleine largeur (fait par `PageHeader`). Dans une ligne de liste, les boutons passent sous le texte : `flex flex-col gap-3 sm:flex-row sm:items-center`.
- Tableaux larges : `overflow-x-auto` sur le conteneur du tableau seulement, ou passage en liste de lignes sous `sm`.
- Champs à 16 px (`inputClass` le fait), cibles ≥ 40 px, rien de fixe en bas qui masque le contenu.

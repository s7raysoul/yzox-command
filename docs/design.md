# Design de Yzox Command — « Chantier suisse »

Précis, clair, accueillant. **Les choses à faire d'abord**, la plus importante en premier. Des repères familiers (menu à gauche, onglets en bas au téléphone, recherche ⌘K), et une personnalité qui tient à quelques choix voulus : le jaune chantier, les titres légèrement condensés, le logo Yzox Command, les barres de score, le mètre du Tri, le sceau des entreprises. Pas de décoration.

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

### Portée `.vitrine` : l'encre de l'entreprise

L'espace client du devis et son aperçu (§ 12) ne portent pas les couleurs de Yzox. Leur `<main className="vitrine">` (et le bandeau de l'aperçu) redéfinit l'accent dans `globals.css` ; `vitrineStyle(company)` y pose `--vitrine-brand` quand l'entreprise a une couleur.

| Jeton | Clair | Sombre |
|---|---|---|
| `accent` | couleur de l'entreprise (`--vitrine-brand`), sinon encre #17191C | #ECEEF0 (encre claire), même avec une couleur |
| `accent-hover` | la même, mêlée à 14 % de noir (`color-mix`) | #FFFFFF |
| `accent-soft` | la même à 8 % sur blanc | blanc 8 % |
| `on-solid` | #FFFFFF | #111316 |

- La couleur de l'entreprise (`companies.brand_color`, facultative) porte un texte blanc : elle est refusée sous un contraste de 4,5 avec le blanc (`brandColorError`, `src/brand/mark.ts`), et une couleur enregistrée qui échoue est ignorée à l'affichage. En mode sombre, une teinte foncée ne serait plus lisible : l'encre claire la remplace toujours.
- Les liens `text-accent` y sont soulignés (décalage 3 px) : une encre presque noire ne se distingue plus du texte par sa seule couleur.
- Les autres jetons (fonds, filets, `success`, `warning`, `danger`, jaune) ne changent pas. Le bleu Yzox n'apparaît jamais côté client.
- **Pas de couleur de métier ni de marque dans l'application interne** : la couleur de l'entreprise ne sert que dans `.vitrine`. Ailleurs, les entreprises se distinguent par leur hachure (`Matiere`) et leur `Sceau`, toujours sans couleur.
- Seules couleurs écrites en dur, avec `.vitrine` : les plaques blanches (`bg-white`) sous un logo ou une signature, et les filets fixes du cadre de signature (#CDD0C8), dans les deux modes (§ 12).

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
- **Casse de phrase partout** : « Dernier chantier gagné », pas « Dernier Chantier Gagné ».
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

### Cote — `cote.tsx`

```tsx
<Cote start={p.published_on} end={p.inquiry_end} endLabel="Fin d'enquête" today={today} />
<Cote start={p.published_on} end={windowEnd} endTime={p.offer_deadline} endLabel="Délai d'offre" today={today} />
<Cote start={p.published_on} end={null} endLabel="Fin d'enquête" startLabel="Déposé le" today={today} />   // Genève
```

La fenêtre d'un chantier dessinée comme une cote de plan, en CSS seul : ligne de 1 px `fg-2`, traits d'extrémité obliques de 10 px, et un rond jaune de 10 px (`bg-signal ring-2 ring-surface`) pour aujourd'hui, placé en proportion entre le début et la fin. Dessous, « Publié le 24 oct. » à gauche et `<Deadline>` à droite.

- `start` et `end` : jours `AAAA-MM-JJ` (ou instants ISO). `endTime?` : l'instant exact du délai, passé à `Deadline` (« Aujourd'hui 11 h 00 »). `today` : jour suisse, obligatoire (le calcul est fait au rendu, sans horloge cachée). `startLabel?` : « Déposé le » pour Genève (défaut « Publié le »). `className?`.
- Sans fin connue : la ligne finit en tirets, sans trait d'extrémité à droite, avec « Fin d'enquête non publiée » en `muted` (autre libellé : « Délai d'offre : date non publiée »). Le repère est alors au milieu : rien à mesurer.
- Fin dépassée : repère collé à droite, ligne en `danger`.
- Lecteurs d'écran : le dessin est masqué et une phrase complète est lue (« Publié le 24 octobre, fin d'enquête le 27 novembre, dans 25 jours. »).
- Les deux libellés passent l'un sous l'autre sous 360 px, ou dès qu'ils ne tiennent plus sur une ligne. Composant sans état : utilisable dans une page serveur comme dans un composant client.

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
- `role="progressbar"`, `aria-valuenow` = cases remplies, `aria-valuetext` « 7 chantiers triés sur 20 ». Aucune animation. Rien n'est rendu si `target` vaut 0.
- La ligne qui l'accompagne dit toujours la même chose : « 7 sur 20. Encore 13 pour finir les 20 du jour. » (§ 7, § 11).

### SiteThumb — `site-thumb.tsx`

```tsx
<SiteThumb lat={card.lat} lon={card.lon} label={card.commune} className="h-36 lg:h-52" />              // carte du Tri
<SiteThumb lat={win.lat} lon={win.lon} label={win.place} zoom={18} className="h-[120px] lg:h-40" />   // Dernier chantier gagné
```

Vue aérienne SWISSIMAGE de swisstopo autour du chantier (WMTS en projection web, `wmts.geo.admin.ch`, comme le fond de la Carte). Le point est calculé en pixels globaux Web Mercator et centré dans le cadre ; une grille de 5 × 3 tuiles de 256 px le couvre jusqu'à 1024 × 512 px.

- `zoom` : 17 par défaut (environ 0,8 m par pixel en Suisse romande, le quartier : carte du Tri) ; 18, deux fois plus près, pour la parcelle d'une affaire : couverture de l'espace client, « Chantier signé », « Dernier chantier gagné », ligne « Lieu des travaux » du devis.
- **Exception d'image** : c'est une photo réelle, sans voile, dégradé ni filtre, même en mode sombre. Croix de visée au centre (trait `fg` de 2 px, liseré `surface`) et pastille « © swisstopo » en bas à droite, obligatoire. Utilisations permises : § 11, « Exception d'image ».
- La hauteur se donne par `className` (144 px au téléphone et 208 px sur ordinateur sur la carte du Tri, 120 et 160 px dans « Dernier chantier gagné », 220 à 360 px en couverture ; au plus 512 px). Sous 512 px de large (requête de conteneur), les deux colonnes extérieures sont masquées et ne sont jamais chargées (`loading="lazy"`).
- `label` : la commune, lue dans « Vue aérienne autour du chantier, Murten » (`role="img"`).
- Sans coordonnées (appels d'offres simap) : plaque `surface-2` avec l'icône `MapPinOff` et la commune, ou « Lieu non publié ».
- Aucune politique de sécurité (CSP) ne limite les images : rien à configurer. Une tuile absente laisse le fond `surface-2`, sans icône d'image cassée.
- Les tuiles s'additionnent (`mix-blend-plus-lighter` dans une grille `isolate`) : quand le cadre tombe sur un demi-pixel, les bords lissés de deux rangées voisines ne laissent pas passer le fond en un trait sombre.

### LineIllustration — `line-illustration.tsx` (client)

```tsx
<LineIllustration src="/plan/journee-bouclee.svg" fallback={<span className="… rounded-full"><CheckCheck aria-hidden /></span>} />
<LineIllustration src="/plan/sans-vue.svg" className="h-[90px] w-[120px]" fallback={<MapPinOff aria-hidden />} />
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
<Sceau letters={markLetters(c.name, c.mark_letters)} material={materialFor(c.cfc_codes)} size={40} />   // liste des entreprises
<Sceau letters={company.mark} material={company.material} size={96} />                                  // couverture de l'espace client
<Sceau letters="MS" material="bois" size={28} label="MS Charpente et Couverture" />                     // seul : lu comme une image
```

La marque d'une entreprise qui n'a pas de logo, dessinée en SVG (40 × 40 unités) comme un cartouche de plan : carré à rayon 8, fond `surface`, filet `line-strong` ; dedans, la hachure de sa matière (`MATERIAL_PATTERNS`, en `fg-2` à 35 %, retrait de 3 unités ; `generique` : plein léger à 12 %), quatre traits de coupe en L aux angles (`fg-2`, trait de 1,25) et, au centre, une plaque `surface` qui porte les lettres en Instrument Sans condensée (88 %), graisse 600, `fg`.

- `size` : 28 (« Chantier signé »), 40 (défaut : liste des entreprises, en-tête de l'espace client, aperçu du champ « Lettres du sceau ») ou 96 (couverture de l'espace client, panneau « Vitrine client »). Lettres de 15 unités pour 1 ou 2 caractères, 13 pour 3, 11 pour 4.
- `letters` : `markLetters(name, override)` (`src/brand/mark.ts`) donne les lettres choisies par l'entreprise (`companies.mark_letters`, 1 à 4 capitales ou chiffres), sinon le premier mot s'il est déjà en capitales (« MS Charpente et Couverture » : MS ; « APS Concept Carrelage » : APS), sinon les initiales des deux premiers mots significatifs, sans articles ni forme juridique (« L'Atelier du Bois Sàrl » : AB ; « Uniform » : U).
- **Toujours carré**, jamais rond : il ne se confond pas avec l'`Avatar` d'un membre de l'équipe. **Jamais de couleur** : ni jaune, ni couleur de marque.
- `aria-hidden` par défaut : **jamais seul sans le nom écrit à côté**. Avec `label`, il est lu comme une image (`role="img"`).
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

Pour la page Statistiques (chiffres séparés par des filets, pas de cartes). Pas d'autre « chiffre héros », sauf trois montants qui portent une décision : le montant de « Maintenant » sur l'accueil (28 px), `Stakes` (20 px) et le montant de « Chantier signé » (44 px). Toujours des montants réels (notés dans le suivi ou calculés sur le devis), jamais une estimation.

### Stakes — `stakes.tsx`

```tsx
<Stakes stakes={plan.stakes} className="lg:hidden" />                       // accueil, téléphone : sous « Maintenant »
<Stakes stakes={plan.stakes} layout="column" className="max-lg:hidden" />   // accueil, colonne de droite
```

« En jeu » : ce qui attend une signature et ce qui est gagné, en CHF HT, dans un cartouche à filets (`rounded-panel border border-line-strong bg-surface`, cases séparées par `divide-line`), `section aria-label="En jeu"`. Trois cases, chacune un lien vers le Suivi :

| Case | Lien | Sous le montant | À zéro |
|---|---|---|---|
| « À signer » | `/suivi?etape=devis` | « 1 devis », « 3 devis » | « Aucun devis en attente » |
| « Relus cette semaine » | `/suivi?etape=devis` | idem | « Aucun devis relu » |
| « Gagné en novembre » | `/suivi?etape=gagne` | « 1 chantier », « 2 chantiers » | « Rien encore ce mois-ci » |

- Libellé en `text-small text-muted` ; montant `formatChf(x, { round: true })` en 20/26 px `font-semibold tabular-nums`, suivi de « HT » en `text-small font-medium text-muted`. À zéro, la phrase remplace le montant.
- `layout` : `auto` (défaut : rangées sous 640 px, libellé à gauche et montant à droite ; trois colonnes dès 640 px) ou `column` (toujours en rangées, pour une colonne étroite).
- Données : `DayPlan.stakes`, de la fonction SQL `day_stakes` : devis envoyés et envois d'offre à l'étape « Devis », encore valables ; parmi eux, les devis relus depuis 7 jours ; affaires gagnées depuis le 1er du mois (heure de Zurich). Un projet qui a un devis et un envoi d'offre n'est compté qu'une fois.
- Anneau de focus à l'intérieur de la case (`focus-visible:outline-offset-[-2px]`) : le cartouche arrondi (`overflow-hidden`) le couperait au bord.

### Montants — `formatChf` (`src/offers/outcomes.ts`)

Le seul formateur des montants, au serveur comme au navigateur : `formatChf(17915.5)` donne « CHF 17'915.50 », `formatChf(17915.5, { round: true })` « CHF 17'916 », `formatChf(20000)` « CHF 20'000 » (un montant entier s'écrit sans centimes). « CHF » toujours devant, apostrophe des milliers, point des centimes (`formatAmount`, sans `Intl`). Un montant isolé porte toujours « HT » ou « TTC » à côté, en `text-small font-medium text-muted`. Le Suivi et les Statistiques sont passés de « x CHF » à « CHF x ».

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

`<Brand />` (marque + « Yzox Command », lien vers l'accueil ; `href={null}` sans lien ; `size="lg"`). `<BrandMark />` : le logo de l'application (`src/components/ui/brand-logo.png`, carré sombre aux coins arrondis et transparents). Icônes d'onglet et d'écran d'accueil : `src/app/icon.png` et `src/app/apple-icon.png`. Logo réservé à l'application : les devis portent le logo de l'entreprise, ou son `Sceau` sur la page du client (§ 12).

### Utilitaire `cn` — `cn.ts`

`cn("a", cond && "b")` assemble des classes. `className` passé à un composant sert à la mise en page (marges, largeur), pas à changer ses couleurs.

## 6. Structure de l'application

- **Ordinateur (≥ 1024 px)** : menu latéral clair de 248 px (`shell/sidebar.tsx`), groupes « Au quotidien », « Prospection », « Gestion », puis Paramètres et le menu du compte. Barre du haut avec la recherche (⌘K / Ctrl K).
- **Téléphone (< 1024 px)** : barre du haut (marque, recherche, compte) et **barre d'onglets en bas** : Accueil, Tri, À valider, Suivi, Plus. « Plus » ouvre la feuille « Menu » : en tête, une tuile « Nouveau devis » pleine largeur (`NEW_QUOTE_ITEM`, `/devis/nouveau`, `FilePlus2` : au téléphone, l'accueil ne montre pas ce bouton), puis les autres pages (Projets en tête de « Prospection ») en tuiles sur deux colonnes, sous les mêmes titres de groupe que la barre latérale (« Au quotidien », « Prospection », « Gestion »), puis Paramètres et le compte. Le contenu a déjà une marge basse : rien ne passe sous la barre. Un élément collé en bas (`sticky`) au téléphone se place au-dessus de la barre avec `bottom-[calc(var(--tab-bar-height)+1px+env(safe-area-inset-bottom))] lg:bottom-0` (`--tab-bar-height` défini dans `globals.css`).
- **Pastilles du menu** (`CountBadge`, jaune) : `badge: "toTriage"` sur « Tri » : le **reste des 20 chantiers du jour** (`TriProgress.remaining`), jamais plus de 20 ; la pastille, la chose « Tri » de l'accueil et le mètre du Tri disent le même nombre. `badge: "toValidate"` sur « À valider » : brouillons qui ont un destinataire, relances à valider, messages communs prêts ou à poster (pour les brouillons, la même définition que la ligne « brouillons » de l'accueil). Les deux viennent de `getDayCounts()` (`src/today/request.ts`, fonction SQL `day_counts` : tous les décomptes du jour en un aller-retour, 45 à 62 ms mesurés, cible 150 ms), lu par `src/app/(app)/layout.tsx` à chaque page (`counts`, passé à `Sidebar` et `TabBar`) et partagé avec la page qui le lit aussi (accueil, Tri : cache de React). En cas d'échec, l'erreur est journalisée et les pastilles tombent à zéro, sans bloquer la page.
- **Icône de l'application** : le nombre de choses à faire du plan du jour (`counts.gestures`, § 7), posé par `shell/app-badge.tsx` à chaque changement (`navigator.setAppBadge`, `clearAppBadge` à zéro, dans un `try` : rien ne casse sans lui, par exemple sur iPhone hors de l'application installée) et par l'alerte du matin. La notification porte la petite icône `/badge-72.png` (la cote des plans, en blanc sur fond transparent, `ImageResponse`). Toucher une alerte met au premier plan une fenêtre déjà ouverte de l'application et y ouvre la page (`public/sw.js` ; si la fenêtre n'est pas contrôlée par le service worker, `AppBadge` reçoit le message « naviguer » et change de page lui-même, pour une adresse de l'application seulement), sinon une nouvelle fenêtre.
- **Palette de commandes** (`shell/command-palette.tsx`) : avant toute saisie, « Actions » (`QUICK_ACTIONS` de `nav.ts`, dans l'ordre : « Trier les chantiers », « Nouveau devis », « Relire les brouillons », « Voir les relances ») puis « Aller à » (toutes les pages), sans rien de présélectionné ; les flèches choisissent. `aria-expanded` ne vaut vrai que si la liste propose quelque chose. En tapant : pages filtrées et projets (titre, description, commune, n° de dossier), chaque projet sur deux lignes de titre avec commune, date de publication, n° de dossier et type. Sans résultat : « Ouvrir la liste des projets et ses filtres ». `usePalette().openPalette()` l'ouvre depuis un composant client.
- Les pages du menu sont définies une seule fois dans `shell/nav.ts` (menu, onglets `TAB_HREFS`, feuille « Plus », palette). Ajouter une page = l'ajouter là ; une page qui quitte les onglets passe d'elle-même dans « Plus ».
- **Retour au toucher** : un lien du menu (barre latérale, onglets) montre tout de suite qu'il a été pris, pendant que la page se prépare. `shell/link-pending.tsx` lit `useLinkStatus()` : l'icône passe à 60 % d'opacité (`PendingIcon`) et un filet `bg-accent` de 2 px paraît sous l'onglet ou sous l'élément de la barre latérale (`PendingBar`, placé en absolu dans le lien). Les deux sont toujours rendus, seule l'opacité change : rien ne bouge, rien n'est animé.
- **Squelettes** (`loading.tsx`) : affichés dès le toucher, ils reprennent la forme de la page en blocs **statiques** `bg-surface-2 rounded-row` (une carte : `rounded-panel`), sans pulsation : `(app)/loading.tsx` (ligne de titre, carte de 220 px, 4 lignes ; pour toutes les pages sans squelette propre), `tri/`, `a-valider/`, `suivi/` et `gagne/[kind]/[id]/`. `role="status"`, `aria-busy="true"`, `<span className="sr-only">Chargement…</span>`. Une page qui appelle `notFound()` après le début du flux répond alors 200 avec `noindex` (règle de Next).
- **Pages d'erreur**, en français : `EmptyState` dans une carte `rounded-panel border border-line bg-surface`, titre lu comme un `h1` (`<span role="heading" aria-level={1}>`).
  - Introuvable dans l'application (`(app)/not-found.tsx`, le menu reste) : `SearchX`, « Cette page n'existe pas », « Le lien est peut-être ancien, ou l'élément a été supprimé. », bouton principal « Revenir à l'accueil ». Même texte hors de l'application (`src/app/not-found.tsx`), dans une carte centrée de 400 px, sans menu ni marque : un client qui recopie mal son lien peut y arriver. Devis supprimé (`[quoteId]/not-found.tsx`, dans un `Panel`) : `FileX`, « Ce devis n'existe plus », « Il a peut-être été supprimé. », bouton principal « Voir les entreprises ».
  - Erreur (`(app)/error.tsx`, composant client, `{ error, retry }`) : `TriangleAlert`, « Cette page n'a pas pu s'afficher », « Vérifiez votre connexion, puis réessayez. », « Référence : {digest} » en `text-small text-muted` si le serveur en donne une, boutons « Réessayer » (principal, `retry()`) et « Revenir à l'accueil ».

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

Toujours `EmptyState` : icône parlante, titre court (« Aucun projet pour ces critères »), une phrase qui dit quoi faire (« Modifiez les filtres, ou lancez une collecte depuis les Paramètres. »), et le bouton correspondant si l'action existe.

### Filtres

- Une dimension courte (≤ 6 valeurs) : `FilterTabs`.
- Une dimension longue (cantons, entreprises nombreuses) : `<select className={selectClass}>` dans un `<form method="get">` avec un bouton « Filtrer », ou `FilterTabs` qui défile.
- Option « afficher aussi… » : lien `text-small font-medium text-accent hover:underline` sous les filtres.

### Accueil : le plan du jour (`src/app/(app)/page.tsx`)

L'écran du matin, **les choses à faire d'abord** : une file d'actions classée par l'argent et l'échéance, et en tête **une seule** action à faire maintenant, avec son montant réel et son bouton visible sans défiler (à 390 × 844, le bouton principal finit vers 510 px, la barre d'onglets commence à 787 px). Le plan vient de `getDayPlan()` (`src/today/request.ts`, cache de React) : `computeDayPlan` (`src/today/plan.ts`, sans Next ni React) lit les fonctions SQL `day_counts`, `day_gestures` et `day_stakes` en deux vagues de requêtes au plus ; textes et classement sont dans `src/today/rules.ts` (pur, testé). Le même calcul sert aux pastilles (§ 6) et à l'alerte du matin.

**Vocabulaire.** À l'écran, des « choses à faire », jamais des « gestes » (dans le code, le type `Geste`). L'onglet reste « Accueil ». Titres visibles : « Ensuite », « Dernier chantier gagné », « Cette semaine ». La première action n'a pas de libellé visible : son titre est le `h2` de la section `aria-label="Maintenant"`.

1. **En-tête** : h1 « Bonjour {nom complet du profil} » (« Bonjour Fabrice Sousa ») ; dessous, en `text-body text-muted`, la date en mots en `fg-2` (« Dimanche 1er novembre. ») puis « 8 choses à faire aujourd'hui, la plus importante en premier. » (« Une chose à faire aujourd'hui. », « Rien ne vous attend pour l'instant. »). Sans collecte réussie depuis 48 heures, une ligne `text-small text-warning` avec `TriangleAlert` : « Collecte en retard : dernière le 28 oct. » (« … : aucune collecte réussie pour l'instant. ») et le lien « Voir les sources » vers `/parametres#collecte`. Sur ordinateur seulement, à droite, « Nouveau devis » en bouton **secondaire** (`_accueil/new-quote-menu.tsx` : « Pour quelle entreprise ? », puis « Plusieurs entreprises… ») ; au téléphone, il est en tête de la feuille « Plus » (§ 6).
2. **Ordre.** Téléphone : en-tête, Maintenant, En jeu, Ensuite, Dernier chantier gagné, Cette semaine. Ordinateur : grille `lg:grid-cols-12 lg:gap-8` ; à gauche (`col-span-7`) Maintenant puis Ensuite, à droite (`col-span-5`) `Stakes layout="column"`, Dernier chantier gagné, Cette semaine. Aucun panneau pleine largeur. `Stakes` et « Cette semaine » sont rendus deux fois, chacun caché selon la largeur (`lg:hidden`, `max-lg:hidden`) : c'est ce qui donne l'ordre du téléphone sans `display: contents`.
3. **Maintenant** (`_accueil/now-card.tsx`) : `section aria-label="Maintenant"`, `rounded-panel border border-line-strong bg-surface p-5 lg:p-6 space-y-4`.
   - Première rangée : le rond teinté de 40 px (`GesteIcon`), les entreprises (`Matiere` et nom court, dans `Meta`), à droite la `Deadline` s'il y a une échéance.
   - `h2 id="maintenant-titre" tabIndex={-1}` en `font-display text-[22px] leading-[26px] lg:text-[26px] lg:leading-[30px]`, puis le détail en `text-body text-fg-2`.
   - Le montant, s'il existe : `text-[28px] leading-8 font-semibold tabular-nums`, suivi de « HT » ou « TTC » en `text-small font-medium text-muted`.
   - Pour le Tri : le `Metre` en `lg`, puis « 7 sur 20. Encore 13 pour finir les 20 du jour. » (`text-small text-muted tabular-nums`).
   - Boutons `flex flex-col gap-2 sm:flex-row` : le principal, **seul bouton principal de la page**, en 48 px (`h-12`), pleine largeur sous 640 px ; puis le secondaire ; puis « Marquer comme répondu » en ghost. « Appeler » et « Écrire » sont des liens `tel:` et `mailto:` (`<a className={buttonClass(…)}>`, icônes `Phone` et `Mail`) : **rien ne part de l'accueil**, c'est le téléphone ou la messagerie du patron qui s'ouvre.
4. **« Marquer comme répondu »** (`_accueil/handled-button.tsx`) : le patron a répondu au client hors de l'application. `markClientMessagesHandled` marque les messages ouverts du devis traités (`handled_at`, `handled_by`) ; rien n'est envoyé. Le bouton reste occupé jusqu'au plan rechargé ; la chose suivante monte (la carte repart neuve : `key={now.key}`), le focus va sur `#maintenant-titre` et une zone `aria-live="polite"` dit « Noté. Prochaine chose à faire : {titre}. » (« Noté. Journée bouclée. » quand plus rien n'attend).
5. **Ensuite** (`_accueil/geste-row.tsx`) : `Panel title="Ensuite" flush`, une ligne par chose à faire : rond de 36 px ; titre `font-medium text-fg line-clamp-2`, qui est le lien (vers la première action qui reste dans l'application) ; détail en `text-small text-muted` ; entreprises dans `Meta` ; `Metre` en `sm` pour le Tri. Le montant (`font-medium tabular-nums`) et la `Deadline` vont à droite quand **la ligne** est assez large (requête de conteneur `@sm:`), dessous sinon : à 1024 px, la colonne ne laisse que 295 px au texte. Les boutons ne sont jamais cachés : sous le texte, sur une rangée qui passe à la ligne, l'action de la chose en secondaire `sm` et « Marquer comme répondu » en ghost `sm`. Six lignes visibles, les suivantes dans un `<details>` sans JavaScript, « Et 3 autres choses à faire » (résumé de 44 px).
6. **En jeu** : `Stakes` (§ 5).
7. **Dernier chantier gagné** (`_accueil/last-win-card.tsx`), seulement pour une affaire gagnée depuis 14 jours : `Panel flush` dont toute la carte est un lien vers `/gagne/{devis|envoi}/{id}` (§ 13). La vue aérienne `SiteThumb zoom={18}` (`h-[120px] lg:h-40`), sinon `LineIllustration` « sans-vue » de 120 × 90 sur une plaque `bg-surface-2` ; puis le client (ou le titre), la `Matiere` et le nom court de l'entreprise, le montant (jamais « CHF 0 ») et « Signé le 1er nov. » (signé en ligne, montant TTC) ou « Noté gagné le 31 oct. ». Le montant passe sous le nom quand la carte est étroite (`@2xs:`).
8. **Cette semaine** (`_accueil/week-deadlines.tsx`) : composant serveur dans `<Suspense>` (squelette de 5 lignes statiques), qui attend la lecture de `buildAgendaEvents(today, today + 7)` lancée avant le plan (`loadWeekEvents`) : les deux lectures se font en même temps. Cinq échéances au plus, puis « Et 4 autres dans l'agenda. » ; rendu de l'agenda : icône du type (`Partial<Record<AgendaEventType, LucideIcon>>`, `CalendarClock` par défaut, `HardHat` pour « Début des travaux »), titre sans le préfixe déjà dit par l'icône (« Fin d'enquête — », « Début des travaux — »), `Deadline`, commune, entreprise. `Panel title="Cette semaine"` avec l'action « Voir l'agenda » ; au téléphone, replié dans un `<details>` « Cette semaine (7) », pour que les choses à faire restent devant.
9. **États particuliers**
   - Plus rien à faire, au moins une entreprise : « Journée bouclée » à la place de Maintenant (§ 13).
   - Aucune entreprise : à la place de Maintenant, `EmptyState` « Ajoutez vos entreprises », « Leurs métiers et leurs cantons servent à trier les chantiers. », bouton principal « Ajouter une entreprise » ; En jeu et Cette semaine restent.
   - Plan impossible à calculer : l'en-tête reste, puis `Notice tone="warning"` « Le plan du jour n'a pas pu être calculé. Rechargez la page dans un instant. » ; la page ne plante pas.

**Retiré de l'accueil** : « Nouvelles opportunités » et son filtre `?entreprise=` (la liste des projets les montre), « Sources » (panneau « Collecte » des Paramètres, ci-dessous), les lignes « À faire » (`buildTasks`, `TaskRow`, `SubRow`), « Prochaines échéances » (devenu « Cette semaine »).

#### Les choses à faire

Chaque chose à faire (`Geste`) a un titre à l'impératif (70 caractères au plus), une phrase de détail, un montant affiché (HT ; TTC pour un devis signé en ligne), un bouton principal, parfois un secondaire, un rond teinté (fond doux et icône pleine) et un libellé court pour l'alerte (« une question de client », « 2 devis signés à planifier », « 20 chantiers à trier », « 3 relances à valider »). Une seule ligne par devis ou par envoi : la première règle vérifiée l'emporte (`day_gestures`), et un envoi d'offre s'efface devant un devis du même projet qui a la même chose à faire.

**Classement** (`orderGestures`) : d'abord la sorte, dans l'ordre du tableau ; dans une même sorte, le retard d'abord, puis le montant HT décroissant, puis l'événement le plus récent.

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
| `suivi` (`SquareKanban`) | prochaine action du suivi arrivée | « Relancez {client} » (« Action prévue pour le devis n° … ») ou « Faites le point : {projet} » (« Action prévue pour {entreprise}. ») ; `Deadline` « Prochaine action » | contact, ou « Ouvrir le suivi » | orange en retard, sinon gris |
| `relances` (`BellRing`) | relances à valider | « Validez 3 relances » ; « Envois restés sans réponse et permis délivrés. Rien ne part sans votre accord. » | « Relire les relances » | gris |
| `brouillons` (`Inbox`) | brouillons qui ont un destinataire | « Relisez 5 brouillons prêts à partir » ; « Destinataire connu : un geste chacun. » | « Relire » (`/a-valider`) | gris |
| `sans_suite` (`Receipt`) | devis envoyé à l'étape « Devis », sans prochaine action | « Donnez une suite au devis de {client} » ; « Envoyé le 26 octobre à 15 h 10, sans prochaine action ni e-mail du client. » | « Ouvrir le devis » | orange |
| `part_non_envoyee` (`FileStack`) | part d'un devis groupé jamais envoyée, les autres parties | « Envoyez la part FS Plâtrerie du devis groupé » ; « Les autres parts sont parties … » | « Ouvrir le devis » | orange |
| `documents` (`FileWarning`) | attestations expirées ou à renouveler dans les 30 jours | « Renouvelez 2 documents » ; « Attestations expirées ou qui expirent dans les 30 jours. » | « Voir les documents » | rouge si un document est expiré, sinon orange |

- Teintes du rond (`_accueil/geste-icon.tsx`) : jaune `bg-signal-soft text-on-signal` (`dark:text-signal`), vert `bg-success-soft text-success`, orange `bg-warning-soft text-warning`, rouge `bg-danger-soft text-danger`, gris `bg-surface-2 text-fg-2`.
- `{client}` : le nom du client saisi sur le devis, sinon « votre client » ; l'adresse d'envoi ne sert qu'au lien « Écrire ».
- Boutons de contact, dans cet ordre : « Appeler » (`tel:`, téléphone du dernier message, sinon « Téléphone du client » du devis), sinon « Écrire » (`mailto:` à l'e-mail du client ou à l'adresse d'envoi, objet « Votre devis n° … »), sinon « Ouvrir le devis » ; « Ouvrir le devis » vient alors en secondaire.
- Le Tri compte un lot de 20 chantiers par jour (`TRI_BATCH`) : la chose « tri » disparaît quand les 20 sont triés, ou quand aucun chantier n'est du jour.

Dates relatives (`src/lib/format.ts`) : `relativeDay(jour)` → « Aujourd'hui », « Hier », « Mercredi 28 octobre » (titres de groupe) ; `relativeDateTime(instant)` → « aujourd'hui à 6 h 02 », « hier à 15 h 10 », « le 26 octobre à 15 h 10 ». Préférez-les aux dates brutes « 28.10.2026 15:10 » quand l'ancienneté compte.

### Paramètres : panneau « Collecte »

L'ancien panneau « Sources » de l'accueil, déplacé sans changement de rendu dans `parametres/sources-panel.tsx` : `Panel id="collecte" title="Collecte"`, en pleine largeur sous les autres panneaux, description « {n} projets au total, collectés chaque matin. », et « Lancer la collecte » (`CollectButton size="sm"`, secondaire) dans son en-tête. Les sources dans le même état sont résumées sur une ligne (point d'état et mots : « Collecté aujourd'hui à 6 h 02 », « Pas de collecte ce matin, dernière hier à 15 h 10 » en orange après 8 h, « Échec de la collecte »), les autres ont chacune leur ligne, et « Voir le détail par source » déplie la liste complète. Description de la page : « Réglages de l'équipe, de la collecte et de cet appareil. ». L'accueil y renvoie (`/parametres#collecte`) quand la collecte est en retard.

## 8. Mouvement et accessibilité

- Mouvement seulement pour ce que l'utilisateur déclenche (menu, palette, feuille : ~150 ms). Pas d'animation d'entrée, pas d'effet de soulèvement au survol, pas de pulsation. Toujours `motion-reduce:animate-none` sur une animation.
- Ce qui attend reste immobile : squelettes statiques, sans pulsation ; retour au toucher par la seule opacité (§ 6) ; mètre du Tri sans transition. Aucune célébration animée, aucun confetti (§ 13).
- Quand une action fait disparaître ce qu'on regardait (« Marquer comme répondu », date de début enregistrée, décision du Tri), le focus va au titre ou à l'avis suivant (`tabIndex={-1}`) et une zone `aria-live="polite"` dit ce qui s'est passé (« Noté. Prochaine chose à faire : … », « Date enregistrée. »).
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
- jaune comme couleur de texte sur fond clair ;
- voile, dégradé ou texte posé sur une image (vue aérienne, photo d'ambiance) : une pastille sur son propre fond, comme « © swisstopo » ;
- montant estimé présenté comme réel, montant isolé sans « HT » ou « TTC », autre formateur que `formatChf` ;
- Yzox côté client : ni marque, ni bleu, ni nom dans l'onglet (§ 12) ;
- confettis, célébrations animées, « Bravo ! ».

## 10. Téléphone

- Tester à 375 px, clair et sombre : aucun défilement horizontal (`document.documentElement.scrollWidth === innerWidth`).
- Mesurer aussi à 390 × 844 : sur l'accueil, le titre de « Maintenant » et son bouton principal au-dessus de la barre d'onglets ; sur le Tri, le titre de la carte au-dessus de la barre d'actions (§ 11) ; dans l'espace client, le total TTC au-dessus de la barre d'actions (aussi à 375 × 812 ; pas garanti sur un écran plus court).
- Pas de rangée de navigation qui défile : la barre d'onglets et la feuille « Plus » suffisent.
- Actions d'en-tête dessous et en pleine largeur (fait par `PageHeader`). Dans une ligne de liste, les boutons passent sous le texte : `flex flex-col gap-3 sm:flex-row sm:items-center`.
- Tableaux larges : `overflow-x-auto` sur le conteneur du tableau seulement, ou passage en liste de lignes sous `sm`.
- Champs à 16 px (`inputClass` le fait), cibles ≥ 40 px, rien de fixe en bas qui masque le contenu.

## 11. Tri des chantiers (`/tri`)

L'écran du matin : les chantiers pertinents du jour, **une carte à la fois**, classés par fenêtre qui se ferme, joignabilité et ampleur (`src/triage/priority.ts`). Pour chacun, une décision : « On y va », « Écarter » ou « Plus tard ».

### Mise en page

- **En-tête** : h1 « Tri des chantiers » (`font-display text-page-sm`) et à droite, s'il y a des messages prêts, la pastille-lien « 2 prêts à partir » (`Badge tone="signal"`, vers `#prets`). Dessous, le `Metre` en `lg` : les décisions du jour transmises par le serveur, plus celles de la page (ajoutées à chaque décision, retirées à chaque annulation), la suivante en jaune ; puis, en `text-muted tabular-nums`, « 7 sur 20. Encore 13 pour finir les 20 du jour. », et une fois le lot fini « Les 20 du jour sont triés. » (« Et 6 de plus. » au-delà ; « Le chantier du jour est trié. » pour un lot d'un seul). « Chantier 3 sur 20. Encore 48 aujourd'hui, 112 en réserve. » a disparu.
- **Lot du jour** : 20 chantiers au plus (`TRI_BATCH`), décidés aujourd'hui ou encore dans la file du jour ; le reste attend en réserve, et une décision prise sur une carte de la réserve compte dans les 20. La page lit `getDayCounts()` comme la pastille du menu : les deux disent le même nombre. Si ce décompte échoue, le Tri reste utilisable et le mètre s'en tient au lot affiché.
- **Avis**, repliés sur une ligne : un seul `<details>` de 42 px (`rounded-row border border-line bg-surface`, `text-small`), avec `TriangleAlert` en `warning` (ou `Info` en `muted` s'il n'y a pas d'avertissement), « À lire : » puis les versions courtes jointes par « , » et coupées sur une ligne : « collecte ancienne (28 oct.) » (« aucune collecte réussie »), « envoi depuis l'application non configuré », « fiche de MS incomplète ». Déplié, il montre les `Notice` complètes avec leurs liens.
- **Guide de première visite**, sur une ligne `text-small text-fg-2` : « Trois gestes : On y va (ou glissez à droite), Écarter (ou glissez à gauche), Plus tard. Rien ne part sans votre confirmation. » (les parenthèses seulement au doigt et au stylet, `pointer-fine:hidden`), et un bouton ghost `sm` « Compris ». La première décision le retire aussi (même clé que « Compris ») : la barre « Annuler » qui paraît alors ne cache pas le titre de la carte suivante. Le dessin `guide.svg` n'est plus affiché ; le fichier reste.
- **Place des avis et du guide** : au téléphone, au-dessus de la carte ; sur ordinateur, en tête de la colonne de droite (`lg:col-start-8`), la carte occupant deux rangées à gauche. C'est le seul placement qui garde le résumé de la carte visible à 1280 × 800 ; le guide peut y tenir sur deux lignes.
- **Critère de hauteur** : à 390 × 844 et à 1280 × 800, avec les avis et le guide, le bas de la première ligne du titre de la carte reste au moins 16 px au-dessus du haut de la barre d'actions collée, et encore après une décision, quand la barre « Annuler » paraît (mesuré : 23 px sur ordinateur, 40 px au téléphone). D'où la vue aérienne de 144 px au téléphone et 208 px sur ordinateur, et, sur ordinateur, une barre « Annuler » basse (40 px, sous la barre d'actions, marge du bas réduite à 8 px tant qu'elle est là).
- Téléphone : la carte, puis le plateau « Prêts à partir » et « Appels d'offres retenus ». Ordinateur : grille `lg:grid-cols-12 lg:gap-8`, carte en `col-span-7`, colonne de droite en `col-span-5` (avis et guide, puis « À suivre » : les 8 cartes suivantes en lignes, puis les deux mêmes panneaux).

### Anatomie de la carte (`tri/triage-card.tsx`)

`rounded-panel border border-line-strong bg-surface overflow-hidden`, sans ombre. De haut en bas :

1. **Vue aérienne** `SiteThumb`, pleine largeur : 144 px au téléphone (`h-36`), 208 px sur ordinateur (`lg:h-52`) ; plaque neutre sans coordonnées.
2. **Cartouche**, comme au bas d'un plan : deux colonnes « Commune » et « Dossier » séparées par des filets `border-line` (libellé `text-small text-muted`, valeur `font-medium tabular-nums`), puis la `Cote` de la fenêtre sur toute la largeur (« Déposé le » et tirets pour Genève).
3. **Corps** (`p-5 space-y-4`) : `Tag` et `ScoreBadge`, le résumé de l'IA en titre (`font-display text-section line-clamp-3`, repli sur `projectHeading`), `Meta` avec l'adresse et la parcelle.
4. « Pourquoi en tête : Ferme dans 3 jours, architecte joignable par courrier. » (`text-small text-fg-2`) : les deux raisons les plus fortes du classement.
5. « Entreprises concernées » : puces-boutons de 40 px qui passent à la ligne (`Matiere`, nom court, `ScoreBars`, `aria-pressed`) ; cochée `border-accent bg-accent-soft text-accent`, décochée `border-line-strong text-muted`. Toutes cochées par défaut.
6. « Joindre » : icône du canal et phrase (« Courrier à Peter Blatter Architektur AG, Murten », « E-mail à info@bureau.ch », « Contact à trouver : l'avis vaudois ne nomme pas l'architecte. »), puis les pastilles « Plan publié : devis possible » (`accent`), « Bureau contacté le 12 oct. » (`warning`), « Brouillon déjà prêt pour FS Chauffage ».
7. Lien « Voir la fiche du projet » (`text-small font-medium text-accent`).

La carte courante est une `section` annoncée « Chantier 3 sur 20 : {résumé} » ; le focus y revient après chaque décision.

### Trois boutons, toujours ; le glissement n'est qu'un raccourci

- « Écarter » (secondaire, `X`), « Plus tard » (secondaire, `Clock`), « On y va » (principal, `Check` ; « On répond » pour un appel d'offres). Sans entreprise cochée, « On y va » est désactivé avec « Choisissez au moins une entreprise. ».
- Téléphone : barre collée au-dessus des onglets (`bottom-[calc(var(--tab-bar-height)+1px+env(safe-area-inset-bottom))]`, `grid grid-cols-[1fr_1fr_1.3fr] gap-2`, boutons de 48 px). Ordinateur : au bas de la carte, collée au bas de l'écran (`lg:bottom-0`, fond `bg`) tant que la fin de la carte n'est pas visible, avec les raccourcis en `<kbd>` (`text-micro`, filet) et `aria-keyshortcuts` sur les boutons.
- Le glissement de la carte (droite : On y va ; gauche : Écarter, qui ouvre les motifs) et le clavier (→ ou G, ← ou E, P, Z pour annuler, Entrée pour la fiche) ne font que **doubler** les boutons : aucune décision n'existe seulement au geste. Le clavier est ignoré dans un champ ou quand une feuille est ouverte.
- Chaque décision s'applique tout de suite (carte suivante) et s'annule pendant 6 s (barre « Annuler », `aria-live="polite"`, ou Z). Sans réseau, la carte revient avec « Pas de réseau : la décision n'a pas été enregistrée. ».
- « On y va » fait rédiger un message commun : **rien ne part sans un second toucher explicite** dans le plateau « Prêts à partir » (e-mail, courrier ou appel).
- Feuilles `Sheet` : motifs (`tri/reason-sheet.tsx`) et report (`tri/snooze-sheet.tsx`), options pleine largeur de 48 px. La fiche projet les reprend dans sa ligne « Décision ».

### Fin du lot

Après la dernière carte : le dessin `termine.svg`, puis `EmptyState` « Les 20 du jour sont triés » quand le lot du jour est fini (« Le chantier du jour est trié » pour un seul), sinon « Tri terminé », avec « Aujourd'hui : 8 gardés, 9 écartés, 3 plus tard. » (« Aucune décision aujourd'hui. »). Bouton principal : « Voir les 3 messages » (`#prets` ; « Voir le message » pour un seul) si le plateau en contient, sinon « Voir la suite de la journée » (vers l'accueil) s'il reste d'autres choses à faire. « Continuer (n) » ou « Continuer avec la réserve (n) » passe alors en secondaire ; seul, il reste principal.

### Exception de mouvement

Seule exception au §8 : **la carte suit le doigt**. Pointer Events, au toucher et au stylet seulement (à la souris, la carte reste sélectionnable et le guide ne parle pas de glisser), `touch-action: pan-y` (le défilement vertical reste libre), `translateX(dx)` et `rotate(dx/24 deg)`, étiquette au bord (« On y va » en `bg-accent text-on-solid`, « Écarter » en `bg-surface-2 text-fg-2`). La carte part au-delà de 35 % de la largeur, ou sur un lancer de plus de 0,5 px/ms et d'au moins 64 px ; sortie en 150 ms, sinon retour au centre. Avec `motion-reduce`, la carte ne bouge pas (seule l'étiquette paraît) et le changement de carte est instantané. Aucune autre animation sur cet écran.

### Exception d'image

La vue aérienne swisstopo (`SiteThumb`) est la **seule image réelle** de l'application : sans voile, dégradé ni filtre, même en mode sombre, avec la mention « © swisstopo ». Elle est permise sur la carte du Tri (zoom 17) et, au zoom 18 (la parcelle), sur « Chantier signé » (§ 13), sur « Dernier chantier gagné » de l'accueil, sur la ligne « Lieu des travaux » de la fiche du devis et sur la couverture de l'espace client (§ 12). Jamais de photo de chantier générée ni d'image d'illustration dans l'application : une fausse image entamerait la confiance. Seule exception, côté client : la photo d'ambiance du métier, en repli de la couverture quand le lieu n'est pas connu, toujours marquée « Image d'illustration » (§ 12).

### Illustrations au trait

Des dessins monochromes, affichés par `mask-image` sur un bloc `bg-muted` (`tri/tri-illustration.tsx` pour `public/tri/`, `LineIllustration` pour `public/plan/`) : ils suivent le mode sombre et n'ajoutent aucune couleur ; si l'image ne charge pas, une icône lucide la remplace. **Réservés** à :

- les états vides du Tri : « Tri terminé » et « Les 20 du jour sont triés » (`tri/termine.svg`), « Rien à trier pour l'instant » (`tri/vide.svg`), en 160 × 120 px. `tri/guide.svg` n'est plus affiché ;
- « Journée bouclée » sur l'accueil (`plan/journee-bouclee.svg`, 160 × 120 px, § 13) ;
- l'absence de vue aérienne sur « Chantier signé » et sur « Dernier chantier gagné » (`plan/sans-vue.svg`).

Nulle part ailleurs. Ce sont des traits noirs d'épaisseur régulière sur fond transparent, sans texte, chiffre ni remplissage, `viewBox` sans taille fixe.

### Ailleurs dans l'application

- **Pastille** : le reste des 20 chantiers du jour sur « Tri » (menu, onglet), jamais plus de 20 (§ 6). L'icône de l'application porte désormais le nombre de choses à faire de toute la journée, posé par `AppBadge` et par l'alerte du matin ; le Tri ne la pose plus.
- **Accueil** : le Tri est une chose à faire parmi les autres, à son rang (après les questions des clients, les messages urgents, les affaires gagnées à planifier, les devis relus et les fiches à compléter), avec le mètre et « Trier les chantiers » ou « Reprendre le tri » (§ 7).
- **À valider** : panneau « Messages communs » en tête (`ReadyTray variant="panel"`), seulement s'il y en a, ou le temps de confirmer le dernier envoi (« Envoyé. Prochaine action le … »).
- **Fiche projet** : ligne « Décision » en tête du panneau « Prendre contact » (« Pas encore trié », « Gardé le 2 nov. », « Écarté : trop petit », « Plus tard : au permis délivré »), boutons secondaires « Garder », « Écarter », « Plus tard », ou « Annuler la décision » ; « On répond » et « Écarter » pour un appel d'offres. Dès que deux entreprises pertinentes n'ont pas encore écrit pour ce chantier, une ligne « Message commun » porte le bouton principal du panneau (« Préparer un message commun » ou « Ouvrir le message commun ») ; sur un projet écarté ou reporté, « Préparer un message commun » disparaît et aucun bouton n'est principal tant que la décision n'est pas annulée ; les entreprises sans score passent sous « Autres entreprises (n) ».

## 12. Vitrine client

Ce que le client et l'architecte voient d'une entreprise : l'espace client du devis (`/devis/accepter/[token]`), son aperçu pour l'équipe (`/apercu/devis/[quoteId]`) et le PDF du devis. **Aux couleurs de l'entreprise, jamais de Yzox** : ni marque, ni bleu, ni « Yzox » dans le titre de l'onglet ou sous l'icône d'écran d'accueil. Ce qui touche le client est vrai : la vue aérienne de sa parcelle, la signature du patron déjà posée, le montant du devis.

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

### Aperçu « Voir comme le client »

Bouton secondaire « Voir comme le client » (`Eye`) dans l'en-tête de la fiche d'un devis prêt. La page `/apercu/devis/[quoteId]`, hors du cadre de l'application (session exigée), montre l'espace client tel qu'il partirait maintenant : version courante, validité comptée depuis aujourd'hui, signature d'avance active, lieu des travaux, PDF de `/api/devis/{id}/pdf?apercu=1` (daté d'aujourd'hui, comme la page).

- En haut, un bandeau `border-b border-line bg-surface-2 text-small` : « Aperçu : votre client verra cette page. Rien n'est compté ni envoyé. » et le bouton `sm` « Revenir au devis ».
- Les formulaires sont remplacés par des blocs inertes (`preview-blocks.tsx`) : cadre de signature en pointillé sur plaque blanche (filets fixes du vrai cadre), case d'accord et « Accepter le devis » désactivés, « Dans l'aperçu, rien ne peut être signé. », question désactivée.
- Aucun formulaire, aucune consultation comptée ; seule écriture, la localisation de l'adresse du client que l'envoi ferait ; `noindex`, `no-referrer`.

### Panneau « Vitrine client » de la fiche entreprise

`vitrine-section.tsx`, `Panel id="vitrine"`, **premier panneau sous l'en-tête** : « Ce que vos clients et les architectes voient de {nom}. »

- À gauche, sur `bg-surface-2` : le logo sur sa plaque blanche, sinon le `Sceau` de 96, avec le nom vu par le client.
- À droite, les 7 points, chacun un lien vers son ancre, avec `CircleCheck` en `text-success` (fait) ou `Circle` en `text-faint`, et le texte en `fg` : « Signataire » (`#administratif`), « Téléphone » et « E-mail » (`#coordonnees`), « N° IDE » (`#administratif`), « Logo » (`#logo`, aide « Sinon, le sceau figure sur vos devis. »), « Signature manuscrite » (`#signature`, comptée seulement si elle est celle du signataire actuel), « Envoi des e-mails » (`#envoi`).
- **Sceau et couleur** (`vitrine-mark-form.tsx`, ouvert à toute l'équipe) : « Lettres du sceau » avec l'aperçu du `Sceau` pendant la saisie (« 1 à 4 lettres. Par défaut : MS. »), « Couleur des boutons de vos devis (facultatif) » en nuancier et en texte hexadécimal (« Par défaut : encre noire. » ; une couleur trop claire est signalée pendant la saisie), « Rétablir l'encre noire » et le bouton secondaire « Enregistrer le sceau et la couleur » (au téléphone, le principal « Enregistrer » collé en bas de l'écran est celui de la fiche, visible en même temps). Erreurs : `brandColorError`, « Lettres non valables : 1 à 4 lettres ou chiffres. ».
- **Signature manuscrite** (`id="signature"`, `vitrine-signature.tsx`) : enregistrée, remplacée ou supprimée par un administrateur seulement ; les autres membres la voient, avec « Seul un administrateur peut enregistrer la signature. ».
- Ancres de la fiche : `vitrine`, `signature`, `logo`, `identite`, `metiers`, `zone`, `chantiers`, `coordonnees`, `administratif`, `lettres`, `documents`, `envoi`.

Liste `/entreprises` : le `Sceau` de 40 à côté du nom (à la place de l'icône `Building2`), puis la pastille « Vitrine 3 sur 7 » (`warning` sous 5, `neutral` dès 5) ou « Vitrine complète » (`success`). « Ajouter une entreprise » y est un bouton secondaire.

### Signature d'avance

La signature manuscrite du signataire de l'entreprise (une par entreprise) est posée d'avance sur les devis envoyés : le client n'a plus qu'à contresigner. Elle sert seulement si « Signer d'avance les devis envoyés » est coché et si elle est bien celle du signataire actuel de la fiche (comparaison sans casse ni espaces doubles, accents gardés). À l'envoi, elle est figée avec le PDF envoyé : la retracer ou la supprimer ensuite ne change pas les devis déjà partis, et « Chantier signé » montre celle de la version acceptée. Sur le PDF, l'image (40 pt de haut et 180 pt de large au plus) se place entre « Pour {entreprise} » et le nom ; sans elle, le blanc de 28 pt reste.

Textes de référence :

| Où | Texte |
|---|---|
| Fiche, sans signataire | « Indiquez d'abord la personne habilitée à signer (Renseignements administratifs). » |
| Fiche, sans signature | « Signez une fois avec le doigt : votre signature figurera sur les devis envoyés, à côté de celle du client. », « Utiliser aussi pour : » (une case cochée par autre entreprise du même signataire), « Enregistrer la signature » |
| Fiche, avec signature | « Signée par Marc Dupont », case « Signer d'avance les devis envoyés », « Tracer à nouveau », « Supprimer la signature » (`Dialog` « Supprimer la signature ? », « Les devis déjà envoyés la gardent. ») |
| Fiche, signataire changé | « La signature enregistrée est celle de X ; le signataire est maintenant Y. Tracez-la à nouveau. » (elle n'est plus utilisée) |
| Fenêtre d'envoi | case cochée « Signer d'avance ce devis (signature de Marc Dupont) », aide « Le client verra votre signature à côté du cadre où il signe. » |
| Espace client | « Signer le devis », « {nom} a signé ce devis le {date} pour {entreprise}. Il ne manque que votre signature. », « Pour {entreprise} », « Bon pour accord » |
| Chantier signé | « Pour {entreprise} », « Bon pour accord » ; résultat noté à la main : « Notée gagnée le 31 octobre 2026. » |

### PDF du devis

L'adresse du client tombe dans la fenêtre d'une enveloppe C5/6 (118 mm du bord gauche, 52 mm du haut, 85 × 35 mm), avec 4 mm de marge de chaque côté, comme les lettres (`src/lib/envelope.ts` ; `CLIENT_BLOCK` de `src/quotes/pdf-layout.ts`, vérifié par un test). Police, couleurs, tableau, nom du fichier et empreinte du PDF envoyé ne changent pas.

## 13. Moments

Deux écrans marquent une étape : « Chantier signé » et « Journée bouclée ». **Aucune animation, aucun confetti, aucune exclamation** : l'émotion vient de choses vraies, la parcelle vue du ciel, le trait de la signature, le montant réel.

### Chantier signé (`/gagne/devis/[id]`, `/gagne/envoi/[id]`)

On y arrive par l'alerte « Devis n° … accepté par … », par « Gagné » noté dans le Suivi (redirection après l'enregistrement), par « Fixer le début » de l'accueil, par la carte « Dernier chantier gagné », par « Voir le chantier signé » (ou « Voir l'affaire gagnée » pour un gain noté à la main) de la fiche du devis et par l'événement de l'agenda. Une affaire qui n'est plus gagnée renvoie à son devis ou à son envoi.

1. **Vue aérienne** `SiteThumb zoom={18}` : pleine largeur au téléphone (`-mx-5 -mt-6 h-[42vh] max-h-[360px]`), `h-[360px] rounded-panel border border-line` sur ordinateur (`col-span-7`). Sans position : `LineIllustration` « sans-vue » centrée sur `bg-surface-2`, même hauteur.
2. **Titre** : h1 « Chantier signé » (signature en ligne) ou « Affaire gagnée » (résultat noté à la main, envoi d'offre), dessous le titre du chantier en `text-fg-2` (le titre accepté s'il a changé depuis).
3. **Cartouche** à filets (`dl`, `rounded-panel border border-line-strong`) : « Client », « Devis n° » (« Entreprise » pour un envoi), « Signé le 1er novembre 2026 à 1 h 15 » ou « Noté gagné le … » ; deux cases et une en pleine largeur au téléphone et dans la colonne de l'ordinateur, trois cases de 640 à 1023 px.
4. **Montant** en `text-[44px] leading-[48px] font-semibold tabular-nums` : « CHF 20'517.65 » et « TTC », dessous « CHF 18'980.25 HT, avec 2 options. ». Un résultat noté ou un envoi n'a que le HT ; sans montant noté, « Montant non noté dans le suivi. ».
5. **Entreprise** : `Sceau` de 28 et nom ; puis le mois : « En novembre : 2e chantier gagné, CHF 37'000 HT au total. » (« 1er chantier gagné » ; le rang et le total comptent les gains du mois jusqu'à celui-ci, comme « Gagné en novembre » de `Stakes`).
6. **Question ouverte** du client : `Notice` avec `MessageCircleQuestion`, « Le client demande : « … » », et le bouton ghost « Marquer comme répondu ».
7. **Actions** (`start-sheet.tsx`) : sans date, le bouton principal « Fixer le début des travaux » ; avec une date, `Notice tone="success"` « Début des travaux : lundi 1er mars 2027. Il figure dans l'agenda. », puis « Prévenir le client » (`mailto:`, objet « Début des travaux : {titre} » et un message prêt, que le patron envoie lui-même) et « Modifier la date ». Toujours, en secondaire : « Appeler le client » (`tel:`), « Itinéraire » (Google Maps, si la position est connue), « Voir le devis » ou « Voir l'envoi ». **Rien n'est envoyé au client depuis cet écran.**
8. **Signatures** (`Panel title="Signatures"`, deux colonnes dès 640 px) : « Pour {entreprise} » si le devis a été signé d'avance, puis « Bon pour accord », chacune sur sa plaque blanche avec « {nom}, {fonction} » ou « {nom}, le {date et heure} » ; « Signature non conservée » dans un cadre tireté si la preuve manque. Sur ordinateur, sous la vue aérienne ; au téléphone, en dernier, pour garder « Fixer le début des travaux » haut dans la page.

**Feuille « Début des travaux »** (`Sheet`) : « La date entre dans l'agenda. Le client n'est pas prévenu automatiquement. » ; quatre cartes radio de 48 px, « Semaine prochaine (lundi 9 novembre) », « Dans deux semaines (lundi 16 novembre) », « Dans un mois (lundi 7 décembre) » et « Autre date » (champ date, « Du mois dernier à dans deux ans. ») ; la case cochée « Sa question est réglée » s'il y a une question ouverte ; « Enregistrer la date » (principal, 48 px) et « Annuler ». Hors plage : « Choisissez une date entre le mois dernier et dans deux ans. ». Le dimanche, la semaine de travail qui commence le lendemain compte encore comme « cette semaine ». Après l'enregistrement, le focus va sur l'avis de la date. La date crée l'événement « Début des travaux — {client} » de l'agenda et du flux `.ics` (`HardHat`, identifiant stable : changer la date le déplace).

### Journée bouclée

Sur l'accueil, à la place de « Maintenant », quand plus rien n'attend et qu'il y a au moins une entreprise (`_accueil/day-done.tsx`) : `LineIllustration` « journée bouclée » de 160 × 120 (repli : `CheckCheck` dans un rond `bg-success-soft`), h2 `#maintenant-titre` « Journée bouclée », puis ce qui a été fait aujourd'hui, en mots : « Aujourd'hui : 20 chantiers triés, 3 messages partis, 1 devis envoyé, 2 relances envoyées. » (les morceaux à zéro sont omis ; tout à zéro : « Rien ne vous attend pour l'instant. ») et « Les nouveaux chantiers arrivent demain matin, après la collecte. ».

La fin du lot du Tri (« Les 20 du jour sont triés », § 11) suit la même règle : un dessin au trait, ce qui a été fait, et la suite.

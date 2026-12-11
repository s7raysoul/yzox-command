import type { Composition, CoutMateriel, EntreeComparaison, PosteDuPatron, Rapprochement, Saisie } from "./comparaison";
import type { PostesConnus } from "./gestes";
import type { ChapitreRecu, ControleTotal, DevisLu, InformationRecue, LigneRecue } from "./lecture-devis";
import type { NatureTravaux } from "./personnes";

// Les lignes de la base des devis à comparer (migration 20261214100000) → les objets du code pur (lecture-devis.ts,
// comparaison.ts), et l'inverse pour écrire. Module pur, sans réseau : la tâche de fond et les actions des écrans lisent les
// tables, puis passent ici. Les postes nommés par un rapprochement ou un geste sont relus dans `connus` (ce que le serveur a
// lu de la bibliothèque ou du devis) ; un poste qui n'y est plus ne compte pas.

type Ligne = {
  rang: number; niveau: string; chapitre_rang: number | null; numero: string | null; designation: string; complement: string | null;
  travaux: string[]; largeur_mm: number | null; hauteur_mm: number | null; surface_m2: number | null; quantite: number | null;
  unite: string | null; prix_unitaire: number | null; montant: number | null; sorte: string; hors_total: boolean; controle: string;
  explication: string | null;
};
type Chapitre = { rang: number; numero: string | null; titre: string | null; montant: number | null; hors_total: boolean; forfait: boolean; controle: string | null };
type Devis = {
  entreprise: string; localite: string | null; numero: string | null; date_devis: string | null; nature: string[]; commune: string | null;
  monnaie: string; total_lignes: number | null; rabais_pct: number | null; rabais_montant: number | null; arrondi: number | null;
  total_ht: number | null; escompte_pct: number | null; tva_pct: number | null; tva_montant: number | null; total_ttc: number | null;
  somme_lignes: number; somme_brute: number; lignes_ttc: boolean; facteur_net: number | null; verdict_totaux: string;
  controles: unknown; informations: unknown; notes: unknown;
};
/** L'instantané d'un poste d'un de ses devis (désignation et prix au moment du geste ou du rapprochement) ; null pour la bibliothèque. */
type Instantane = { poste_designation?: string | null; poste_prix?: number | null };
type RapprochementBase = { rang: number; origine: string; confiance: string; poste_id: string | null; article_id: string | null; postes: unknown; note: string | null } & Instantane;
type GesteBase = { rang: number; sorte: string; prix: number | null; designation: string | null; unite?: string | null; poste_id: string | null; postes: unknown; prix_poses: boolean } & Instantane;

const n = (x: unknown) => (x === null || x === undefined ? null : Number(x));
const tableau = (x: unknown) => (Array.isArray(x) ? x : []);

export function ligneDeLaBase(l: Ligne): LigneRecue {
  return {
    rang: l.rang,
    niveau: l.niveau === "chapitre" ? "chapitre" : "ligne",
    chapitre: l.chapitre_rang,
    numero: l.numero,
    designation: l.designation,
    complement: l.complement,
    travaux: l.travaux ?? [],
    cotes: l.largeur_mm !== null && l.hauteur_mm !== null ? { largeur_mm: Number(l.largeur_mm), hauteur_mm: Number(l.hauteur_mm), surface_m2: Number(l.surface_m2 ?? 0) } : null,
    quantite: n(l.quantite),
    unite: l.unite,
    prix_unitaire: n(l.prix_unitaire),
    montant: n(l.montant),
    sorte: l.sorte as LigneRecue["sorte"],
    hors_total: l.hors_total,
    controle: l.controle as LigneRecue["controle"],
    explication: l.explication,
  };
}

export function chapitreDeLaBase(c: Chapitre): ChapitreRecu {
  return { rang: c.rang, numero: c.numero, titre: c.titre, montant: n(c.montant), hors_total: c.hors_total, forfait: c.forfait, controle: c.controle as ChapitreRecu["controle"] };
}

/** Un devis lu de la base, sous la forme de la lecture (DevisLu). */
export function devisDeLaBase(d: Devis, chapitres: readonly Chapitre[], lignes: readonly Ligne[]): DevisLu {
  return {
    entreprise: d.entreprise,
    localite: d.localite,
    numero: d.numero,
    date: d.date_devis,
    nature: d.nature as NatureTravaux[],
    commune: d.commune,
    monnaie: d.monnaie,
    total_lignes: n(d.total_lignes),
    rabais_pct: n(d.rabais_pct),
    rabais_montant: n(d.rabais_montant),
    arrondi: n(d.arrondi),
    total_ht: n(d.total_ht),
    escompte_pct: n(d.escompte_pct),
    tva_pct: n(d.tva_pct),
    tva_montant: n(d.tva_montant),
    total_ttc: n(d.total_ttc),
    somme_lignes: Number(d.somme_lignes),
    somme_brute: Number(d.somme_brute),
    lignes_ttc: d.lignes_ttc,
    facteur_net: n(d.facteur_net),
    verdict: d.verdict_totaux as DevisLu["verdict"],
    controles: tableau(d.controles) as ControleTotal[],
    chapitres: [...chapitres].sort((a, b) => a.rang - b.rang).map(chapitreDeLaBase),
    lignes: [...lignes].sort((a, b) => a.rang - b.rang).map(ligneDeLaBase),
    informations: tableau(d.informations) as InformationRecue[],
    notes: tableau(d.notes).filter((x): x is string => typeof x === "string"),
  };
}

/**
 * Un poste nommé en base, relu dans `connus` : le poste d'aujourd'hui ; « change » si c'est un poste d'un de ses devis dont la
 * désignation ou le prix ne sont plus ceux de l'instantané (il a modifié son devis : la même place porte autre chose) ; null
 * s'il n'est plus connu.
 */
function posteDeLaBase(id: unknown, inst: Instantane, connus: PostesConnus): PosteDuPatron | "change" | null {
  const p = typeof id === "string" ? connus.get(id) : undefined;
  if (!p) return typeof id === "string" && id.startsWith("devis:") && inst.poste_designation != null ? "change" : null;
  if (p.id.startsWith("devis:") && inst.poste_designation != null && (inst.poste_designation !== p.designation || Number(inst.poste_prix) !== p.prix)) return "change";
  return p;
}

/** Une composition gardée en base (identifiants, quantités, instantanés) → relue dans `connus` ; null si un poste n'y est plus ; « change » si un poste de devis a changé. */
function compositionDeLaBase(postes: unknown, connus: PostesConnus): Composition | "change" | null {
  const out: Composition = [];
  for (const x of tableau(postes) as ({ poste_id?: unknown; quantite?: unknown } & Instantane)[]) {
    const p = posteDeLaBase(x?.poste_id, x ?? {}, connus);
    const q = Number(x?.quantite);
    if (p === "change") return "change";
    if (!p || !(q > 0)) return null;
    out.push({ poste: p, quantite: q });
  }
  return out.length ? out : null;
}

/**
 * Les rapprochements, les gestes et les confirmations d'une comparaison → l'entrée de comparer(). Un rapprochement ou un geste
 * dont le poste n'est plus connu ne compte pas (la ligne redevient « sans prix », ou garde le rapprochement).
 */
export function entreeDeLaBase(
  devis: DevisLu,
  rapprochements: readonly RapprochementBase[],
  gestes: readonly GesteBase[],
  connus: PostesConnus,
  extra: { coutsMateriel?: ReadonlyMap<string, CoutMateriel>; aujourdhui?: string } = {},
): EntreeComparaison {
  const r = new Map<number, Rapprochement>();
  const postesChanges = new Set<number>();
  for (const x of rapprochements) {
    const origine = x.origine === "devis" ? "devis" : "bibliotheque";
    const confiance = x.confiance as Rapprochement["confiance"];
    if (x.poste_id) {
      const p = posteDeLaBase(x.poste_id, x, connus);
      if (p === "change") postesChanges.add(x.rang);
      else if (p) r.set(x.rang, { origine, confiance, poste: p, note: x.note });
    } else {
      const c = compositionDeLaBase(x.postes, connus);
      if (c === "change") postesChanges.add(x.rang);
      else if (c) r.set(x.rang, { origine, confiance, postes: c, note: x.note });
    }
  }
  const saisies = new Map<number, Saisie>();
  const confirmees = new Set<number>();
  for (const g of gestes) {
    if (g.sorte === "confirme") confirmees.add(g.rang);
    else if (g.sorte === "aucun") saisies.set(g.rang, { sorte: "aucun" });
    else if (g.sorte === "prix" && g.prix !== null && g.designation) {
      saisies.set(g.rang, { sorte: "prix", prix: Number(g.prix), designation: g.designation, prixPoses: g.prix_poses, ...(g.unite ? { unite: g.unite } : {}) });
    } else if (g.sorte === "poste" && g.poste_id) {
      const p = posteDeLaBase(g.poste_id, g, connus);
      if (p === "change") postesChanges.add(g.rang);
      else if (p) saisies.set(g.rang, { sorte: "poste", origine: p.id.startsWith("devis:") ? "devis" : "bibliotheque", poste: p });
    } else if (g.sorte === "postes") {
      const c = compositionDeLaBase(g.postes, connus);
      if (c === "change") postesChanges.add(g.rang);
      else if (c) saisies.set(g.rang, { sorte: "postes", origine: c.every((x) => x.poste.id.startsWith("devis:")) ? "devis" : "bibliotheque", postes: c });
    }
  }
  return { devis, rapprochements: r, saisies, confirmees, postesChanges, ...extra };
}

/** L'instantané d'un poste d'un de ses devis, à envoyer avec lui (la base le refuse s'il n'est plus celui du devis). */
const instantane = (p: PosteDuPatron) => (p.id.startsWith("devis:") ? { poste_designation: p.designation, poste_prix: p.prix } : {});
const posteEnBase = (p: PosteDuPatron) => ({ poste_id: p.id, ...(p.article ? { article_id: p.article } : {}), ...instantane(p) });

/** Les rapprochements trouvés → ce que devis_recu_rapprocher reçoit. */
export function rapprochementsPourLaBase(r: ReadonlyMap<number, Rapprochement>) {
  return [...r].map(([rang, x]) => ({
    rang,
    origine: x.origine,
    confiance: x.confiance,
    ...(x.postes && x.postes.length ? { postes: x.postes.map((p) => ({ ...posteEnBase(p.poste), quantite: p.quantite })) } : posteEnBase(x.poste!)),
    ...(x.note ? { note: x.note.slice(0, 300) } : {}),
  }));
}

/** Un geste relu (gestes.ts) → ce que devis_recu_geste reçoit : l'unité choisie, l'instantané d'un poste de devis. */
export function gestePourLaBase(g: Saisie | { sorte: "confirme" | "deconfirmer" | "effacer" }, priceItemId: string | null = null) {
  switch (g.sorte) {
    case "prix":
      return { sorte: "prix", prix: g.prix, designation: g.designation, ...(g.unite ? { unite: g.unite } : {}), prix_poses: g.prixPoses, ...(priceItemId ? { price_item_id: priceItemId } : {}) };
    case "poste":
      return { sorte: "poste", ...posteEnBase(g.poste) };
    case "postes":
      return { sorte: "postes", postes: g.postes.map((p) => ({ ...posteEnBase(p.poste), quantite: p.quantite })) };
    default:
      return { sorte: g.sorte };
  }
}

/** Les postes connus (bibliothèque ou devis) par identifiant. */
export const parIdentifiant = (postes: readonly PosteDuPatron[]): PostesConnus => new Map(postes.map((p) => [p.id, p]));

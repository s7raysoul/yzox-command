import { formatAmount, normalizeUnit } from "@/estimates/numbers";
import type { ChapitreRecu, DevisLu, LigneRecue, SorteLigne } from "./lecture-devis";
import { facteursDesChapitres } from "./totaux";

// Comparer un devis reçu aux prix du patron (lot « devis reçus », « Devis à comparer » dans l'application) : la partie pure,
// sans réseau ni base ni Next.
//
// Correction du patron du 11.12.2026 : « L'application doit tout comparer. » Aucun élément du devis reçu n'est écarté ni
// caché ; chacun a un état :
//   « comparee »   son prix à lui, l'écart en francs et en pour-cent ;
//   « sans_prix »  il n'a pas de prix (aucun poste proche, ou un rapprochement trop peu sûr) : il peut en donner un (qui va
//                  aussi dans ses prix posés, case cochée d'office : décision du patron du 11.12.2026), ou choisir un autre
//                  poste, et la ligne devient comparée ;
//   « a_la_main »  les deux côtés sont montrés, mais le calcul ne se fait pas tout seul (unité différente, chapitre au
//                  forfait sans composition, ligne du devis reçu qui ne tombe pas juste, sans prix chez eux, illisible,
//                  déduction).
// Une ligne comparée dont l'écart est très grand (au-delà de +100 % ou de −50 %) sort du verdict tant que le patron n'a pas
// dit « c'est bien le même travail » : un rapprochement faux ne doit pas décider du verdict.
//
// Le prix d'achat du matériel (là où il est connu) donne, pour le patron seul, ce qu'il resterait pour la pose et le reste
// en s'alignant. Il vit dans le champ `interne` et nulle part ailleurs ; « Préparer mon devis » reçoit les lignes sans ce
// champ (sansInterne) et ne le lit jamais.

// ---------------------------------------------------------------------------------------------------------------------------
// Les seuils (décision du patron du 11.12.2026 : 10 % et 25 %).

/**
 * Au même niveau : un écart de 10 % au plus. Entre deux entreprises sérieuses, les offres d'un même ouvrage s'écartent
 * couramment de 10 à 15 % ; 10 %, c'est aussi l'ordre d'un rabais accordé pour emporter un chantier.
 */
export const SEUIL_MEME_NIVEAU = 10;
/** Beaucoup plus cher, beaucoup moins cher : au-delà de 25 %. */
export const SEUIL_BEAUCOUP = 25;
/** Un écart de ligne au-delà de +100 % ou en deçà de −50 % : sans doute un mauvais rapprochement ou une autre unité. */
export const ECART_SUSPECT_HAUT = 100;
export const ECART_SUSPECT_BAS = -50;
/** Pas de verdict net sous la moitié du montant du devis reçu comparée : le dire, et inviter à compléter ses prix. */
export const COUVERTURE_MIN = 0.5;
/** Entre la moitié et 80 % du montant comparé : un verdict, dit « sur une partie seulement ». */
export const COUVERTURE_PLEINE = 0.8;
/** Moins de 3 lignes comparées (et moins de 80 % du montant) : pas de verdict net non plus. */
export const LIGNES_MIN = 3;
/** Un prix d'achat de plus d'un an ne sert pas (le même âge que l'aide « poste sans prix », AGE_MAX_JOURS). */
export const COUT_AGE_MAX_JOURS = 365;

// ---------------------------------------------------------------------------------------------------------------------------
// Ce qui entre.

/** Un poste du patron : de sa bibliothèque (price_items, lue seulement) ou d'un de ses devis (quotes.positions). */
export type PosteDuPatron = {
  /** L'identifiant du poste là d'où il vient : l'article de la bibliothèque, ou « devis:<id du devis>:<rang> ». */
  id: string;
  designation: string;
  unite: string | null;
  prix: number;
  /** L'article de la bibliothèque derrière ce poste (le poste lui-même, ou celui qu'un poste de devis porte) ; null sinon. */
  article: string | null;
};

/** Un ensemble de ses postes avec leurs quantités : le prix d'un chapitre au forfait (ou d'une ligne) composé par lui. */
export type Composition = { poste: PosteDuPatron; quantite: number }[];

export type OrigineDuPrix = "bibliotheque" | "devis";

/**
 * Ce que le rapprochement a trouvé pour un élément : un poste (une ligne), ou une composition (un chapitre rapproché des postes
 * de son devis). « identique » : même désignation et même unité, trouvé sans IA ; « haute », « moyenne », « faible » : la
 * confiance du rapprochement par l'IA (src/estimates/match.ts).
 */
export type Rapprochement = {
  origine: OrigineDuPrix;
  confiance: "identique" | "haute" | "moyenne" | "faible";
  poste?: PosteDuPatron;
  postes?: Composition;
  note?: string | null;
};

/**
 * Le geste du patron sur un élément, qui prime sur le rapprochement (les postes nommés sont relus par le serveur, gestes.ts) :
 *   « prix »    son prix pour l'unité de leur ligne (un chapitre au forfait : son total), et ses mots pour ce travail ;
 *               `prixPoses` : le prix entre aussi dans ses prix posés (coché d'office) ;
 *   « poste »   il choisit un autre poste (corrige un rapprochement faux, ou confirme un rapprochement peu sûr) ;
 *   « postes »  il compose le prix avec ses postes et leurs quantités (un chapitre au forfait) ;
 *   « aucun »   il retire le rapprochement : la ligne redevient « vous n'avez pas de prix ».
 */
export type Saisie =
  | { sorte: "prix"; prix: number; designation: string; prixPoses: boolean; unite?: string }
  | { sorte: "poste"; origine: OrigineDuPrix; poste: PosteDuPatron }
  | { sorte: "postes"; origine: OrigineDuPrix; postes: Composition }
  | { sorte: "aucun" };

/** Le prix d'achat du matériel d'un article de sa bibliothèque, par unité du poste (le lien confirmé, poste_materiel_liens). */
export type CoutMateriel = { prixParUnite: number; unite: string | null; le: string | null; sorte: "paye" | "propose" };

export type EntreeComparaison = {
  devis: Pick<DevisLu, "lignes" | "chapitres" | "facteur_net" | "lignes_ttc"> & Partial<Pick<DevisLu, "informations">>;
  rapprochements?: ReadonlyMap<number, Rapprochement>;
  saisies?: ReadonlyMap<number, Saisie>;
  /** Les lignes à l'écart très grand que le patron a confirmées (« c'est bien le même travail ») : elles entrent au verdict. */
  confirmees?: ReadonlySet<number>;
  /** Les lignes dont le poste d'un de ses devis a changé depuis le geste ou le rapprochement (de-la-base.ts) : à revoir. */
  postesChanges?: ReadonlySet<number>;
  /** Par article de la bibliothèque : le prix d'achat de son matériel. Interne, jamais montré à un client. */
  coutsMateriel?: ReadonlyMap<string, CoutMateriel>;
  /** AAAA-MM-JJ (les essais), pour l'âge d'un prix d'achat. */
  aujourdhui?: string;
};

// ---------------------------------------------------------------------------------------------------------------------------
// Ce qui sort.

export type EtatLigne = "comparee" | "sans_prix" | "a_la_main";
export type Sens = "meme_niveau" | "plus_cher" | "beaucoup_plus_cher" | "moins_cher" | "beaucoup_moins_cher";
export type TraceDuPrix = "bibliotheque" | "devis" | "saisi" | "compose";

export type VotrePrix = {
  trace: TraceDuPrix;
  /** Son prix pour l'unité de leur ligne (un forfait : son total). */
  prix: number;
  unite: string | null;
  /** Le poste (bibliothèque ou devis) quand il y en a un ; la composition pour un prix composé. */
  poste: PosteDuPatron | null;
  postes: Composition | null;
  /** Ses mots pour un prix saisi. */
  designation: string | null;
  /** Qui a décidé : le rapprochement (et sa confiance), ou lui. */
  par: "identique" | "haute" | "patron";
};

export type LigneComparee = {
  rang: number;
  niveau: LigneRecue["niveau"];
  chapitre: number | null;
  sorte: SorteLigne;
  etat: EtatLigne;
  /** Pourquoi pas comparée, ou ce qu'il faut savoir, en mots simples ; null si rien à dire. */
  raison: string | null;
  hors_total: boolean;
  leur: {
    designation: string;
    /** Leur numéro de position, leur descriptif (passé par le filet des personnes à la lecture) et leurs cotes : pour distinguer des lignes au même titre. */
    numero: string | null;
    complement: string | null;
    cotes: LigneRecue["cotes"];
    quantite: number | null;
    /** Leur unité imprimée ; à défaut « pce » pour des pièces à cotes en nombre entier (dit dans la raison). */
    unite: string | null;
    /**
     * Ajout du 11.12.2026 pour les écrans : l'unité n'est pas imprimée sur leur ligne, « pce » est supposée par le code. Un
     * prix tapé sur cette ligne demande alors l'unité qu'il choisit (jamais l'unité supposée dans un prix posé).
     */
    uniteSupposee: boolean;
    /** Leur prix imprimé, puis ramené à ce que l'architecte paierait hors TVA (× facteur_net) : celui qui est comparé. */
    prix: number | null;
    prixNet: number | null;
    montantNet: number | null;
    /** Leur prix au m² d'une pièce, quand ses cotes sont imprimées : une indication, jamais comparée toute seule. */
    prixAuM2: number | null;
  };
  vous: VotrePrix | null;
  /** Un rapprochement peu sûr, montré comme proposition à confirmer (une « sans_prix »). */
  propose: Rapprochement | null;
  /** Vous − eux, sur le prix par unité et sur le montant à quantité égale ; positif : vous êtes plus cher ; `pct` en entier. */
  ecart: { prixFr: number; pct: number; montantFr: number | null } | null;
  sens: Sens | null;
  /** Un écart très grand : vérifier le rapprochement ou l'unité. */
  alerte: string | null;
  /** Hors du verdict : une ligne en alerte que le patron n'a pas confirmée. */
  horsVerdict: boolean;
  /**
   * Pour le patron seul (jamais un client) : ce qu'il resterait par unité, et sur la ligne, une fois le matériel payé, à leur
   * prix et au sien. Absent quand le calcul ne serait pas honnête.
   */
  interne?: { coutParUnite: number; resteAligneParUnite: number; resteVotreParUnite: number; resteAligne: number | null; resteVotre: number | null; le: string | null };
};

export type Somme = { lignes: number; leur: number; vous: number };

export type Verdict =
  | { net: true; sens: Sens; pct: number; ecartFr: number; phrase: string; prudence: boolean }
  | { net: false; phrase: string };

export type Comparaison = {
  lignes: LigneComparee[];
  /** Le montant du devis reçu qui entre dans son total (hors TVA, après déductions, rabais et arrondi), et son nombre d'éléments. */
  total: { leur: number; lignes: number };
  /** Les lignes comparées qui comptent au verdict (sans celles en alerte non confirmées). */
  comparees: Somme & { part: number };
  /**
   * Les lignes sans prix chez lui : toutes (`lignes`, le seul compte, partout), dont `horsTotal` hors du total du devis reçu
   * (options, « pour information ») ; `leur` et `part` : le montant de celles du total seulement, et sa part du total.
   */
  sansPrix: { lignes: number; horsTotal: number; leur: number; part: number };
  aLaMain: { lignes: number; leur: number; part: number };
  /** Les lignes en alerte, hors du verdict tant qu'il ne les a pas confirmées. */
  enAlerte: { lignes: number; leur: number };
  /** Options, variantes et « pour information » : comparées à part du total. */
  aPart: Somme;
  /** Leur prix au m² de l'ensemble, quand le devis imprime la surface totale (des cadres, des stores) : une indication. */
  prixAuM2Ensemble: number | null;
  /** Les phrases à mettre en tête, avant le verdict. */
  signaux: string[];
  verdict: Verdict;
  /** Pour le patron seul : la somme des lignes où le matériel est connu. */
  interne: { lignes: number; resteAligne: number; resteVotre: number } | null;
};

/** Une ligne de comparaison sans son champ `interne` (le prix d'achat) : la seule forme que le brouillon reçoit. */
export function sansInterne(l: LigneComparee): Omit<LigneComparee, "interne"> {
  const copie: Partial<LigneComparee> = { ...l };
  delete copie.interne;
  return copie as Omit<LigneComparee, "interne">;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Les mots et les nombres.

const r2 = (x: number) => Math.round(Number((x * 100).toPrecision(15))) / 100;
const r4 = (x: number) => Math.round(Number((x * 10_000).toPrecision(15))) / 10_000;
const chf = (x: number) => `CHF ${formatAmount(x)}`;
/** « + CHF 200.00 », « − CHF 15.50 », « CHF 0.00 ». */
const chfSigne = (x: number) => (r2(x) === 0 ? "CHF 0.00" : `${x > 0 ? "+" : "−"} CHF ${formatAmount(Math.abs(x))}`);
/** Le pour-cent entier qui décide du mot : un seul arrondi (10.4 % est « 10 % », au même niveau). */
export function pctEntier(x: number): number {
  const v = Number((x * 100).toPrecision(12));
  const r = Math.round(v) || 0;
  // Jamais « 100 % » pour un écart qui ne l'est pas (−99,7 % s'afficherait « −100 % ») : une décimale près de la borne, et
  // jamais 100,0 non plus (99,97 % reste « 99,9 % »).
  if (Math.abs(r) !== 100 || Math.abs(v) === 100) return r;
  const d = Math.round(v * 10) / 10;
  return Math.abs(d) !== 100 ? d : Math.sign(v) * (Math.abs(v) < 100 ? 99.9 : 100.1);
}
/** « +14 % », « −3 % », « 0 % ». */
const pctSigne = (p: number) => (p === 0 ? "0 %" : `${p > 0 ? "+" : "−"}${Math.abs(p)} %`);
const pctTexte = (x: number) => `${Math.round(Math.abs(x) * 100)} %`;
const lignesTexte = (n: number) => (n === 1 ? "1 ligne" : `${n} lignes`);

/** Deux unités égales : la même forme connue (m² = m2, « pce. » = « pce »), ou la même écriture ; deux unités absentes, ou forfaits, sont égales. */
export function memesUnites(a: string | null | undefined, b: string | null | undefined): boolean {
  const vide = (u: string | null | undefined) => !(u ?? "").trim();
  const forfait = (u: string | null | undefined) => vide(u) || normalizeUnit(u) === "fft";
  if (forfait(a) && forfait(b)) return true;
  const na = normalizeUnit(a);
  const nb = normalizeUnit(b);
  if (na || nb) return na === nb;
  return (a ?? "").trim().replace(/\.$/, "").toLowerCase() === (b ?? "").trim().replace(/\.$/, "").toLowerCase();
}

/**
 * L'unité de leur ligne pour comparer : l'imprimée ; à défaut, « pce » pour une pièce à cotes en nombre entier (des stores ou
 * des fenêtres dont l'unité n'est pas imprimée : vu à l'essai du 11.12.2026). `supposee` : à dire sur la ligne.
 */
export function uniteDeLeurLigne(l: Pick<LigneRecue, "unite" | "cotes" | "quantite">): { unite: string | null; supposee: boolean } {
  if ((l.unite ?? "").trim()) return { unite: l.unite, supposee: false };
  // Seulement si rien ne contredit : une petite quantité entière, et les cotes d'une pièce (pas « Dalle béton 10 x 12 m »,
  // 120 m², quantité 120).
  if (l.cotes && l.cotes.surface_m2 > 0 && l.cotes.surface_m2 <= UNE_PIECE_M2_MAX && l.quantite !== null && Number.isInteger(l.quantite) && l.quantite >= 1 && l.quantite <= UNE_PIECE_NOMBRE_MAX) {
    return { unite: "pce", supposee: true };
  }
  return { unite: l.unite, supposee: false };
}

/** Une pièce à cotes : 15 m² au plus (une grande baie vitrée), 50 pièces au plus sur une ligne. */
export const UNE_PIECE_M2_MAX = 15;
export const UNE_PIECE_NOMBRE_MAX = 50;
const UNITE_SUPPOSEE = "Unité non imprimée sur le devis reçu : une pièce est supposée.";

/** Le sens d'un écart en pour-cent entier (vous − eux) ÷ eux. */
export function sensDe(pct: number): Sens {
  if (Math.abs(pct) <= SEUIL_MEME_NIVEAU) return "meme_niveau";
  if (pct > 0) return pct > SEUIL_BEAUCOUP ? "beaucoup_plus_cher" : "plus_cher";
  return pct < -SEUIL_BEAUCOUP ? "beaucoup_moins_cher" : "moins_cher";
}

const totalComposition = (c: Composition) => r2(c.reduce((t, x) => t + x.quantite * x.poste.prix, 0));
const joursEntre = (de: string, a: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${de.slice(0, 10)}T00:00:00Z`)) / 86_400_000);

// ---------------------------------------------------------------------------------------------------------------------------
// Une ligne.

/** Son prix pour un élément, du geste du patron d'abord, puis du rapprochement sûr ; et la proposition peu sûre à montrer. */
function sonPrix(l: LigneRecue, r: Rapprochement | undefined, s: Saisie | undefined): { vous: VotrePrix | null; propose: Rapprochement | null; retire: boolean } {
  const parQuantite = (total: number) => (l.quantite && l.quantite > 0 ? r4(total / l.quantite) : total);
  if (s) {
    switch (s.sorte) {
      case "aucun":
        return { vous: null, propose: null, retire: true };
      case "prix":
        return { vous: { trace: "saisi", prix: s.prix, unite: s.unite ?? l.unite, poste: null, postes: null, designation: s.designation.trim() || null, par: "patron" }, propose: null, retire: false };
      case "poste":
        return { vous: { trace: s.origine, prix: s.poste.prix, unite: s.poste.unite, poste: s.poste, postes: null, designation: null, par: "patron" }, propose: null, retire: false };
      case "postes":
        return { vous: { trace: "compose", prix: parQuantite(totalComposition(s.postes)), unite: l.unite, poste: null, postes: s.postes, designation: null, par: "patron" }, propose: null, retire: false };
    }
  }
  if (!r) return { vous: null, propose: null, retire: false };
  if (r.confiance === "moyenne" || r.confiance === "faible") return { vous: null, propose: r, retire: false };
  if (r.postes && r.postes.length > 0) {
    return { vous: { trace: "compose", prix: parQuantite(totalComposition(r.postes)), unite: l.unite, poste: null, postes: r.postes, designation: null, par: r.confiance }, propose: null, retire: false };
  }
  if (r.poste) return { vous: { trace: r.origine, prix: r.poste.prix, unite: r.poste.unite, poste: r.poste, postes: null, designation: null, par: r.confiance }, propose: null, retire: false };
  return { vous: null, propose: null, retire: false };
}

/** Un élément du devis reçu comparé (ou non, avec la raison). `facteur` : leur facteur net (1 s'il est inconnu). */
export function comparerLigne(
  l: LigneRecue,
  { facteur, facteurChapitre = 1, rapprochement, saisie, confirmee = false, posteChange = false, cout, aujourdhui }: {
    facteur: number;
    /** Le facteur du chapitre de la ligne, quand il a ses propres déductions et un sous-total juste (facteursDesChapitres). */
    facteurChapitre?: number;
    rapprochement?: Rapprochement;
    saisie?: Saisie;
    confirmee?: boolean;
    /** Le poste de son devis choisi pour cette ligne a changé depuis (il a modifié son devis). */
    posteChange?: boolean;
    cout?: CoutMateriel;
    aujourdhui?: string;
  },
): LigneComparee {
  const prixNet = l.prix_unitaire === null ? null : r4(l.prix_unitaire * facteurChapitre * facteur);
  const montantNet = l.montant === null ? null : r2(l.montant * facteurChapitre * facteur);
  const prixAuM2 = l.cotes && l.prix_unitaire !== null && l.cotes.surface_m2 > 0 ? r2(l.prix_unitaire / l.cotes.surface_m2) : null;
  const unite = uniteDeLeurLigne(l);
  const { vous, propose, retire } = sonPrix(l, rapprochement, saisie);
  const base = {
    rang: l.rang,
    niveau: l.niveau,
    chapitre: l.chapitre,
    sorte: l.sorte,
    hors_total: l.hors_total,
    leur: { designation: l.designation, numero: l.numero, complement: l.complement, cotes: l.cotes, quantite: l.quantite, unite: unite.unite, uniteSupposee: unite.supposee, prix: l.prix_unitaire, prixNet, montantNet, prixAuM2 },
    vous,
    propose,
    ecart: null,
    sens: null,
    alerte: null,
    horsVerdict: false,
  };
  // Une unité supposée se dit sur la ligne, quel que soit son état.
  const dire = (raison: string | null) => [unite.supposee ? UNITE_SUPPOSEE : null, raison].filter(Boolean).join(" ") || null;
  const aLaMain = (raison: string): LigneComparee => ({ ...base, etat: "a_la_main", raison: dire(raison) });
  const sansPrix = (raison: string): LigneComparee => ({ ...base, etat: "sans_prix", raison: dire(raison) });

  if (l.sorte === "deduction") {
    return aLaMain(
      l.montant === null
        ? "Une déduction de l'autre entreprise, sans montant lisible."
        : `Une déduction de l'autre entreprise (${chf(Math.abs(l.montant))}) : elle est répartie sur leurs prix comparés, rien à comparer ici.`,
    );
  }
  if (l.controle === "illisible") return aLaMain(`Illisible sur le devis reçu${l.explication ? ` (${l.explication})` : ""} : à lire sur le document.`);
  if (prixNet === null) {
    return aLaMain(
      l.niveau === "chapitre"
        ? `Pas de prix chez eux pour ce chapitre${l.montant === 0 ? " (à 0)" : ""} : rien à comparer.`
        : "Pas de prix chez eux sur cette ligne : rien à comparer.",
    );
  }
  // Leur prix à 0 passe avant votre prix : ce n'est pas « vous n'avez pas de prix ».
  if (prixNet <= 0) return aLaMain("Leur prix est 0 (offert, ou une ligne d'information) : rien à comparer.");
  if (!vous) {
    if (retire) return sansPrix("Vous avez retiré le rapprochement : vous n'avez pas de prix. Donnez le vôtre pour la comparer.");
    if (posteChange) return sansPrix("Votre devis a changé depuis votre choix : ce poste n'est plus le même. Choisissez-le à nouveau, ou donnez votre prix.");
    if (propose) {
      const nom = propose.poste?.designation ?? (propose.postes ? `${propose.postes.length} postes` : "un poste");
      return sansPrix(`Vous n'avez pas de prix sûr : « ${nom} » est proposé, à confirmer, ou donnez votre prix.`);
    }
    return sansPrix(
      l.niveau === "chapitre"
        ? "Vous n'avez pas de prix pour ce chapitre : donnez votre total, ou composez-le avec vos postes."
        : "Vous n'avez pas de prix : aucun poste proche dans vos prix. Donnez le vôtre pour la comparer.",
    );
  }
  if (l.controle === "écart") return aLaMain(`Leur ligne ne tombe pas juste (${l.explication ?? "quantité × prix ≠ montant"}) : on ne sait pas quel nombre est le bon.`);
  // Un chapitre au forfait contre un seul de ses postes, trouvé par le rapprochement : ce n'est pas le même contenu.
  if (l.niveau === "chapitre" && vous.par !== "patron" && vous.trace !== "compose") {
    return aLaMain("Chapitre au forfait : son contenu n'est pas détaillé en quantités. Donnez votre total, ou composez-le avec vos postes.");
  }
  if (vous.trace !== "saisi" && vous.trace !== "compose" && !memesUnites(unite.unite, vous.unite)) {
    const m2 = prixAuM2 !== null && normalizeUnit(vous.unite) === "m2" ? ` Leur prix au m² d'une pièce (${l.cotes!.surface_m2} m²) : ${chf(prixAuM2)}, une indication seulement.` : "";
    return aLaMain(`Unité différente : ${unite.unite ?? "sans unité"} chez eux, ${vous.unite ?? "sans unité"} chez vous.${m2}`);
  }
  const prixFr = r4(vous.prix - prixNet);
  const pct = pctEntier(prixFr / prixNet);
  const q = l.quantite;
  const montantFr = q === null ? null : r2(q * vous.prix - (montantNet ?? q * prixNet));
  const enAlerte = pct > ECART_SUSPECT_HAUT || pct < ECART_SUSPECT_BAS;
  const raisons = [
    unite.supposee ? UNITE_SUPPOSEE : null,
    l.hors_total ? "Hors du total du devis reçu : comparée à part." : null,
  ].filter(Boolean);
  const ligne: LigneComparee = {
    ...base,
    etat: "comparee",
    raison: raisons.join(" ") || null,
    ecart: { prixFr, pct, montantFr },
    sens: sensDe(pct),
    // Un seul message (relecture du 11.12.2026 : la raison le redisait juste au-dessus) : l'alerte dit tout.
    alerte: enAlerte
      ? `Écart très grand : vérifiez que c'est le même travail et la même unité.${confirmee ? "" : " Hors du verdict tant que vous ne l'avez pas confirmé."}`
      : null,
    horsVerdict: enAlerte && !confirmee,
  };

  // Le matériel : seulement pour un seul poste de sa bibliothèque, un prix payé (facture), de moins d'un an, dans la même
  // unité que la ligne. Sinon rien : un calcul à moitié vrai ferait plus de mal que de bien.
  if (cout && vous.poste?.article && cout.sorte === "paye" && memesUnites(cout.unite, unite.unite)) {
    const age = cout.le && aujourdhui ? joursEntre(cout.le, aujourdhui) : null;
    if (age !== null && age >= 0 && age <= COUT_AGE_MAX_JOURS) {
      const resteAligneParUnite = r4(prixNet - cout.prixParUnite);
      const resteVotreParUnite = r4(vous.prix - cout.prixParUnite);
      ligne.interne = {
        coutParUnite: cout.prixParUnite,
        resteAligneParUnite,
        resteVotreParUnite,
        resteAligne: q === null ? null : r2(q * resteAligneParUnite),
        resteVotre: q === null ? null : r2(q * resteVotreParUnite),
        le: cout.le,
      };
    }
  }
  return ligne;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Le tout.

/** Le libellé d'un chapitre pour une phrase. */
export const nomDuChapitre = (c: Pick<ChapitreRecu, "numero" | "titre">) => c.titre ?? `Chapitre ${c.numero ?? ""}`.trim();

/** Leur prix au m² de l'ensemble : leur total ÷ la plus grande surface imprimée dans les informations (une indication). */
function prixAuM2DeLEnsemble(informations: DevisLu["informations"] | undefined, total: number): number | null {
  const surfaces = (informations ?? []).filter((i) => i.quantite !== null && i.quantite > 0 && normalizeUnit(i.unite) === "m2").map((i) => i.quantite!);
  return surfaces.length && total > 0 ? r2(total / Math.max(...surfaces)) : null;
}

/** Compare tout le devis reçu ; recalculé à chaque geste du patron (une saisie de plus, et tout se refait). */
export function comparer(entree: EntreeComparaison): Comparaison {
  const { devis, rapprochements, saisies, confirmees, postesChanges, coutsMateriel, aujourdhui } = entree;
  const facteurInconnu = devis.facteur_net === null;
  const facteur = devis.facteur_net ?? 1;
  const facteursChapitres = facteurInconnu ? new Map<number, number>() : facteursDesChapitres(devis.chapitres, devis.lignes);
  // Les montants nets exacts, avant l'arrondi au centime de chaque ligne : toutes les sommes partent d'eux et ne s'arrondissent
  // qu'une fois (sinon la somme des lignes arrondies diffère d'un centime du total hors TVA du devis : relecture du 11.12.2026).
  const exacts = new Map<number, number>();
  const lignes = devis.lignes.map((l) => {
    const r = rapprochements?.get(l.rang);
    const s = saisies?.get(l.rang);
    const article = (s?.sorte === "poste" ? s.poste.article : s ? null : r && r.confiance !== "moyenne" && r.confiance !== "faible" ? r.poste?.article : null) ?? null;
    const facteurChapitre = l.chapitre !== null ? (facteursChapitres.get(l.chapitre) ?? 1) : 1;
    if (l.montant !== null) exacts.set(l.rang, l.montant * facteurChapitre * facteur);
    return comparerLigne(l, { facteur, facteurChapitre, rapprochement: r, saisie: s, confirmee: confirmees?.has(l.rang) ?? false, posteChange: postesChanges?.has(l.rang) ?? false, cout: article ? coutsMateriel?.get(article) : undefined, aujourdhui });
  });

  // Le total du devis reçu : les éléments qui y entrent (pas les déductions : elles sont dans le facteur), ramenés hors TVA,
  // après leurs déductions, leur rabais et leur arrondi.
  const dansLeTotal = lignes.filter((l) => !l.hors_total && l.sorte !== "deduction");
  const avecMontant = dansLeTotal.filter((l) => l.leur.montantNet !== null);
  const net = (l: LigneComparee) => (l.leur.montantNet === null ? 0 : (exacts.get(l.rang) ?? l.leur.montantNet));
  const totalLeur = r2(avecMontant.reduce((t, l) => t + net(l), 0));
  const part = (x: number) => (totalLeur > 0 ? x / totalLeur : 0);
  const sommeDe = (xs: LigneComparee[]): Somme => ({
    lignes: xs.length,
    leur: r2(xs.reduce((t, l) => t + net(l), 0)),
    vous: r2(xs.reduce((t, l) => t + (l.leur.quantite ?? 0) * (l.vous?.prix ?? 0), 0)),
  });
  // Une ligne comparée sans quantité (un prix à l'unité seul) est montrée, mais ne pèse pas dans les sommes.
  const pese = (l: LigneComparee) => l.etat === "comparee" && l.leur.quantite !== null;
  const auVerdict = dansLeTotal.filter((l) => pese(l) && !l.horsVerdict);
  const alertes = dansLeTotal.filter((l) => pese(l) && l.horsVerdict);
  const sansPrix = dansLeTotal.filter((l) => l.etat === "sans_prix");
  const aLaMain = dansLeTotal.filter((l) => l.etat === "a_la_main");
  const sc = sommeDe(auVerdict);
  const sp = sommeDe(sansPrix);
  const am = sommeDe(aLaMain);
  const sa = sommeDe(alertes);
  const aPart = sommeDe(lignes.filter((l) => l.hors_total && pese(l)));

  const signaux: string[] = [];
  const nbSansPrix = lignes.filter((l) => l.etat === "sans_prix").length;
  const nbSansPrixHorsTotal = nbSansPrix - sansPrix.length;
  if (nbSansPrix > 0) {
    // Un seul compte (toutes les lignes sans prix) ; le montant et sa part ne portent que sur celles du total.
    const dont = nbSansPrixHorsTotal > 0 ? `, dont ${nbSansPrixHorsTotal} hors du total` : "";
    const montant = sp.leur > 0 ? `${nbSansPrixHorsTotal > 0 ? " ; celles du total font " : ", "}${chf(sp.leur)} du devis reçu (${pctTexte(part(sp.leur))})` : "";
    signaux.push(`${lignesTexte(nbSansPrix)} sans prix chez vous${dont}${montant} : donnez votre prix pour ${nbSansPrix === 1 ? "la" : "les"} comparer.`);
  }
  const sansPrixChezEux = lignes.filter((l) => l.sorte !== "deduction" && (l.leur.prixNet === null || devis.lignes[l.rang].controle === "illisible")).length;
  if (sansPrixChezEux > 0) signaux.push(`${lignesTexte(sansPrixChezEux)} du devis reçu sans prix lisible (illisibles, « sur demande » ou à 0) : à lire sur le document.`);
  const nbALaMain = lignes.filter((l) => l.etat === "a_la_main").length - sansPrixChezEux - lignes.filter((l) => l.sorte === "deduction").length;
  if (nbALaMain > 0) signaux.push(`${lignesTexte(nbALaMain)} à comparer à la main : la raison est sur chaque ligne.`);
  if (alertes.length > 0) {
    signaux.push(`${lignesTexte(alertes.length)} à l'écart très grand (${chf(sa.leur)} du devis reçu) : hors du verdict tant que vous n'avez pas confirmé que c'est le même travail.`);
  }
  if (devis.lignes_ttc) signaux.push("Leurs lignes sont TVA comprise : leurs prix sont ramenés hors TVA pour les comparer aux vôtres.");
  if (facteurInconnu) signaux.push("Un total du devis reçu ne tombe pas juste : leurs prix sont pris tels qu'imprimés, sans leurs déductions, leur rabais ni leur arrondi. Pas de verdict net : regardez les contrôles des totaux.");
  if (facteursChapitres.size > 0) signaux.push(`${facteursChapitres.size === 1 ? "Un chapitre a sa propre déduction : elle est répartie sur ses lignes seulement." : `${facteursChapitres.size} chapitres ont leur propre déduction : chacune est répartie sur les lignes de son chapitre seulement.`}`);
  else if (Math.abs(facteur - 1) >= 0.0005 && !devis.lignes_ttc) {
    signaux.push(`Leurs prix sont pris après leurs déductions, leur rabais et leur arrondi (${facteur < 1 ? "−" : "+"}${(Math.abs(1 - facteur) * 100).toFixed(1)} %) : ce que l'architecte paierait vraiment.`);
  }

  const dispersion = {
    plus: auVerdict.filter((l) => (l.ecart?.pct ?? 0) > SEUIL_BEAUCOUP).length,
    moins: auVerdict.filter((l) => (l.ecart?.pct ?? 0) < -SEUIL_BEAUCOUP).length,
    plusDix: auVerdict.filter((l) => (l.ecart?.pct ?? 0) > SEUIL_MEME_NIVEAU).length,
    moinsDix: auVerdict.filter((l) => (l.ecart?.pct ?? 0) < -SEUIL_MEME_NIVEAU).length,
  };
  const verdict = verdictDe({ sc, partComparee: part(sc.leur), totalLignes: dansLeTotal.length, nbSansPrix, facteurInconnu, dispersion, nbAlertes: alertes.length });

  const avecInterne = lignes.filter((l) => l.interne && l.interne.resteAligne !== null && !l.hors_total);
  const interne = avecInterne.length
    ? {
        lignes: avecInterne.length,
        resteAligne: r2(avecInterne.reduce((t, l) => t + l.interne!.resteAligne!, 0)),
        resteVotre: r2(avecInterne.reduce((t, l) => t + l.interne!.resteVotre!, 0)),
      }
    : null;

  return {
    lignes,
    total: { leur: totalLeur, lignes: dansLeTotal.length },
    comparees: { ...sc, part: r4(part(sc.leur)) },
    sansPrix: { lignes: nbSansPrix, horsTotal: nbSansPrixHorsTotal, leur: sp.leur, part: r4(part(sp.leur)) },
    aLaMain: { lignes: am.lignes, leur: am.leur, part: r4(part(am.leur)) },
    enAlerte: { lignes: sa.lignes, leur: sa.leur },
    aPart,
    prixAuM2Ensemble: prixAuM2DeLEnsemble(devis.informations, totalLeur),
    signaux,
    verdict,
    interne,
  };
}

/** Le verdict en une phrase ; aucun verdict net quand trop peu se compare (une invitation à compléter), ni quand leurs totaux ne tombent pas juste. */
export function verdictDe({
  sc, partComparee, totalLignes, nbSansPrix, facteurInconnu = false, dispersion = { plus: 0, moins: 0, plusDix: 0, moinsDix: 0 }, nbAlertes = 0,
}: {
  sc: Somme;
  partComparee: number;
  totalLignes: number;
  nbSansPrix: number;
  facteurInconnu?: boolean;
  dispersion?: { plus: number; moins: number; plusDix?: number; moinsDix?: number };
  nbAlertes?: number;
}): Verdict {
  if (facteurInconnu) {
    return { net: false, phrase: "Pas de verdict : les totaux du devis reçu ne tombent pas juste, leurs prix ne sont pas sûrs. Regardez les contrôles des totaux ; les écarts ligne à ligne restent indicatifs." };
  }
  const surQuoi = `sur ${sc.lignes} ${sc.lignes === 1 ? "ligne" : "lignes"} sur ${totalLignes}, soit ${pctTexte(partComparee)} du montant du devis reçu`;
  const aConfirmer = nbAlertes === 1 ? "la ligne à l'écart très grand est bien le même travail pour qu'elle compte" : `les ${nbAlertes} lignes à l'écart très grand sont bien le même travail pour qu'elles comptent`;
  const confirmer = nbAlertes > 0 ? ` Confirmez que ${aConfirmer}.` : "";
  const completer =
    nbSansPrix > 0
      ? ` Donnez vos prix sur les ${lignesTexte(nbSansPrix)} sans prix pour obtenir un verdict.${confirmer}`
      : confirmer || " Comparez à la main les lignes qui restent, ou donnez vos prix.";
  if (sc.lignes === 0 || sc.leur <= 0) {
    return { net: false, phrase: nbAlertes > 0 && nbSansPrix === 0 ? `Pas encore de verdict : confirmez que ${aConfirmer}.` : `Pas encore de verdict : aucune ligne ne se compare encore.${completer}` };
  }
  if (partComparee < COUVERTURE_MIN || (sc.lignes < LIGNES_MIN && partComparee < COUVERTURE_PLEINE)) {
    return { net: false, phrase: `Pas encore de verdict : vous avez un prix pour ${pctTexte(partComparee)} du montant du devis reçu seulement (${sc.lignes} ${sc.lignes === 1 ? "ligne" : "lignes"} sur ${totalLignes}).${completer}` };
  }
  const ecartFr = r2(sc.vous - sc.leur);
  const pct = pctEntier(ecartFr / sc.leur);
  const sens = sensDe(pct);
  const montant = `${chfSigne(ecartFr)} sur ${chf(sc.leur)}`;
  const tete: Record<Sens, string> = {
    meme_niveau: `Vos prix sont au même niveau que les leurs (${pctSigne(pct)}, ${montant})`,
    plus_cher: `Vous êtes ${Math.abs(pct)} % plus cher (${montant})`,
    beaucoup_plus_cher: `Vous êtes beaucoup plus cher : ${Math.abs(pct)} % (${montant})`,
    moins_cher: `Vous êtes ${Math.abs(pct)} % moins cher (${montant})`,
    beaucoup_moins_cher: `Vous êtes beaucoup moins cher : ${Math.abs(pct)} % (${montant})`,
  };
  const n = dispersion.plus + dispersion.moins;
  const lesDeux = dispersion.plus > 0 && dispersion.moins > 0;
  const lesDeuxSousSeuil = !lesDeux && (dispersion.plusDix ?? 0) > 0 && (dispersion.moinsDix ?? 0) > 0;
  const phraseDispersion =
    n > 0
      ? ` Attention : ${lignesTexte(n)} à plus de ${SEUIL_BEAUCOUP} % d'écart${lesDeux ? ", dans les deux sens : le total cache des écarts qui se compensent" : dispersion.plus > 0 ? ", plus chères chez vous" : ", moins chères chez vous"}.`
      : lesDeuxSousSeuil
        ? " Des écarts dans les deux sens, selon les lignes."
        : "";
  const partielle = partComparee < COUVERTURE_PLEINE;
  const prudence = partielle || lesDeux;
  return {
    net: true,
    sens,
    pct,
    ecartFr,
    prudence,
    phrase:
      `${tete[sens]}, ${surQuoi}.${phraseDispersion}` +
      `${partielle ? " Une partie seulement se compare : à confirmer en complétant vos prix." : ""}` +
      `${nbAlertes > 0 ? confirmer : ""}`,
  };
}

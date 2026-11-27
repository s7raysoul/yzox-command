import { parseSwissNumber, PRIX_UNITAIRE_MAX, PRIX_UNITAIRE_MAX_TEXTE } from "@/estimates/numbers";
import { quoteLineTotal, quoteTotals, SANS_REMISE, type Remise } from "@/quotes/positions";
import type { PosteServeur } from "./types";

// Les postes tels que l'écran du devis les édite (module pur, lot 5) : textes tapés, contrôles poste par poste, et la forme
// envoyée à l'enregistrement (saveQuote : « origin » = rang du poste dans la version enregistrée, null pour un poste neuf).

export type Poste = {
  /** Clé stable de l'écran (un poste garde sa clé quand il change de place). */
  cle: string;
  origin: number | null;
  cfc: string;
  designation: string;
  quantite: string;
  unite: string;
  prix: string;
  option: boolean;
  ia: boolean;
  confiance: string | null;
  source: string | null;
  note: string | null;
  modifie: boolean;
  lie: boolean;
  prixBibliotheque: number | null;
  /** Article de la bibliothèque choisi pendant la frappe (le prix vient d'elle : rien à y remettre). */
  depuisBibliotheque: string | null;
  /** L'unité vient du poste précédent (poste neuf) : la feuille le dit, jusqu'au premier choix d'unité. */
  uniteReprise?: boolean;
  /**
   * La question de l'IA sur ce poste, avec la quantité lue : le serveur la retire si le patron change la quantité lui-même,
   * l'écran aussi (questionOuverte).
   */
  question?: { texte: string; choix: string[]; quantite: string } | null;
};

/** La question de l'IA reste ouverte tant que la quantité est celle qu'elle a lue (sinon le patron a déjà répondu). */
export function questionOuverte(p: Poste) {
  return p.question && p.origin !== null && p.quantite === p.question.quantite ? p.question : null;
}

let suivant = 0;
export function nouvelleCle() {
  suivant += 1;
  return `p${Date.now().toString(36)}${suivant}`;
}

/** Nombre écrit pour un champ : « 20 », « 17.10 » (prix à deux décimales), vide sans valeur. */
function ecrit(n: number | null, prix = false) {
  if (n === null) return "";
  return prix ? n.toFixed(2) : String(Number(n.toFixed(3)));
}

export function depuisServeur(postes: PosteServeur[]): Poste[] {
  return postes.map((p, i) => ({
    cle: nouvelleCle(),
    origin: i,
    cfc: p.cfc ?? "",
    designation: p.designation,
    quantite: ecrit(p.quantity),
    unite: p.unit ?? "",
    prix: ecrit(p.unitPrice, true),
    option: p.option,
    ia: p.ia,
    confiance: p.confiance,
    source: p.source,
    note: p.note,
    modifie: p.modifie,
    lie: p.lie,
    prixBibliotheque: p.prixBibliotheque,
    depuisBibliotheque: null,
    question: p.question ? { ...p.question, quantite: ecrit(p.quantity) } : null,
  }));
}

export function posteVide(): Poste {
  return {
    cle: nouvelleCle(),
    origin: null,
    cfc: "",
    designation: "",
    quantite: "",
    unite: "",
    prix: "",
    option: false,
    ia: false,
    confiance: null,
    source: null,
    note: null,
    modifie: true,
    lie: false,
    prixBibliotheque: null,
    depuisBibliotheque: null,
  };
}

/** Le changement d'un poste quand on tape son prix dans la case : le prix, et il ne vient plus de la bibliothèque. */
export function prixTape(texte: string): Pick<Poste, "prix" | "depuisBibliotheque"> {
  return { prix: texte, depuisBibliotheque: null };
}

/**
 * « Prendre 97.40 » (l'aide devant un poste sans prix, lot « poste-materiel ») : exactement une frappe du prix dans la case
 * (prixTape), rien d'autre. Ni la désignation, ni les notes, ni l'origine du prix : le devis, le PDF, l'Excel et la page du
 * client ne peuvent pas distinguer un prix pris d'un prix tapé (postes.test.ts).
 */
export function prixPris(prix: string): Pick<Poste, "prix" | "depuisBibliotheque"> {
  return prixTape(prix);
}

/** Quantité et prix lus ; NaN : illisible ; null : vide. */
export function lu(p: Pick<Poste, "quantite" | "prix">) {
  return { quantite: parseSwissNumber(p.quantite), prix: parseSwissNumber(p.prix) };
}

/** Ce qui empêche d'enregistrer ce poste, en mots simples ; null s'il est complet. */
export function probleme(p: Poste): string | null {
  const { quantite, prix } = lu(p);
  if (!p.designation.trim()) return "Écrivez ce que comprend ce poste.";
  if (p.designation.trim().length > 500) return "La désignation est trop longue (500 caractères au maximum).";
  if (quantite === null || Number.isNaN(quantite) || quantite <= 0) return "Indiquez la quantité, par exemple 12.5.";
  if (prix !== null && (Number.isNaN(prix) || prix < 0)) return "Prix illisible : indiquez un montant en CHF, par exemple 45.50.";
  const tropCher = refusDuPrix(p);
  if (tropCher) return tropCher;
  if (p.option && prix === null) return "Une option proposée au client a toujours un prix.";
  return null;
}

/**
 * La limite d'un prix par unité, la même que le serveur, la bibliothèque et l'offre (PRIX_UNITAIRE_MAX) : la phrase du
 * serveur, dite sous le champ du prix avant tout enregistrement ; null sinon.
 */
export function refusDuPrix(p: Pick<Poste, "quantite" | "prix">): string | null {
  const { prix } = lu(p);
  return prix !== null && !Number.isNaN(prix) && prix > PRIX_UNITAIRE_MAX ? `Prix trop élevé : ${PRIX_UNITAIRE_MAX_TEXTE} au plus par unité. Vérifiez le montant.` : null;
}

/** Total d'une ligne (quantité × prix), null sans prix ou illisible. */
export function totalLigne(p: Pick<Poste, "quantite" | "prix">): number | null {
  const { quantite, prix } = lu(p);
  if (quantite === null || prix === null || Number.isNaN(quantite) || Number.isNaN(prix)) return null;
  return quoteLineTotal(quantite, prix);
}

/** Totaux du devis de base (options hors total), par la même fonction que le serveur, le PDF et la page du client. */
export function totaux(postes: Poste[], remise: Remise = SANS_REMISE) {
  return quoteTotals(
    postes.map((p) => {
      const prix = lu(p).prix;
      return { total: totalLigne(p), unit_price: prix === null || Number.isNaN(prix) ? null : prix, option: p.option };
    }),
    new Set(),
    remise,
  );
}

export type Client = { nom: string; adresse: string; email: string; telephone: string };

/**
 * La forme envoyée à saveQuote, et la photo de ce qui sera enregistré (rangs remis à leur place) pour savoir s'il reste
 * quelque chose à enregistrer. Un poste neuf incomplet attend (il n'est pas envoyé) ; un poste déjà enregistré devenu
 * incomplet bloque l'enregistrement (l'envoyer sans lui le supprimerait).
 */
export function aEnregistrer(postes: Poste[], client: Client, titre: string) {
  const bloquants = postes.filter((p) => p.origin !== null && probleme(p) !== null);
  const envoyes = postes.filter((p) => probleme(p) === null);
  const ligne = (p: Poste, origin: number | null) => ({
    origin,
    cfc: p.cfc,
    designation: p.designation.trim(),
    quantity: p.quantite.trim(),
    unit: p.unite.trim(),
    unit_price: p.prix.trim(),
    option: p.option,
    // L'article de la bibliothèque choisi pendant la frappe : le serveur le rattache au poste (vérifié dans la bibliothèque).
    item_id: p.depuisBibliotheque,
  });
  const champs = {
    title: titre.trim(),
    client_name: client.nom.trim(),
    client_address: client.adresse.trim(),
    client_email: client.email.trim(),
    client_phone: client.telephone.trim(),
  };
  return {
    bloquant: bloquants[0] ?? null,
    cles: envoyes.map((p) => p.cle),
    positions: envoyes.map((p) => ligne(p, p.origin)),
    champs,
    photo: JSON.stringify({ champs, lignes: envoyes.map((p, i) => ligne(p, i)) }),
  };
}

/** Photo de l'état enregistré au chargement (mêmes règles que aEnregistrer). */
export function photoInitiale(postes: Poste[], client: Client, titre: string) {
  return aEnregistrer(postes, client, titre).photo;
}

/** Unités proposées d'un appui (les autres restent possibles en les tapant). */
export const UNITES = ["m²", "m", "pce", "h", "forfait", "m³", "kg"] as const;

/** Quantité et unité en clair : « 20 m² », « 8 m ». */
export function quantiteEnClair(p: Pick<Poste, "quantite" | "unite">) {
  const q = lu({ quantite: p.quantite, prix: "" }).quantite;
  const unite = p.unite.trim().replace(/^m2$/i, "m²").replace(/^m3$/i, "m³");
  if (q === null || Number.isNaN(q)) return unite || "";
  return `${String(Number(q.toFixed(3))).replace(/\B(?=(\d{3})+(?!\d))/g, "'")}${unite ? ` ${unite}` : ""}`;
}

/**
 * « Mettre ce prix dans la bibliothèque » : seulement quand le serveur l'accepterait (savePriceToLibrary) : un poste
 * enregistré, corrigé à la main, avec un prix valable et une désignation, unité et CFC aux longueurs permises, qui n'est pas
 * déjà le prix de son article (ni un article qu'on vient d'y choisir). « maj » : l'article rattaché change de prix ; « ajout » :
 * un nouvel article. Le geste garde sa confirmation en deux temps.
 */
export function gesteBibliotheque(poste: Poste, enregistre: boolean): "maj" | "ajout" | null {
  const prix = lu(poste).prix;
  if (poste.origin === null || !enregistre || !poste.modifie || poste.depuisBibliotheque) return null;
  if (prix === null || Number.isNaN(prix) || prix < 0 || prix > PRIX_UNITAIRE_MAX) return null;
  const designation = poste.designation.trim().replace(/\s+/g, " ");
  if (!designation || designation.length > 500 || poste.unite.trim().length > 20 || poste.cfc.trim().length > 30) return null;
  if (poste.lie && poste.prixBibliotheque === prix) return null;
  return poste.lie && poste.prixBibliotheque !== null ? "maj" : "ajout";
}

/** « m² », « m³ » : l'unité écrite comme on la lit. */
export function uniteEnClair(u: string | null) {
  return (u ?? "").replace(/^m2$/i, "m²").replace(/^m3$/i, "m³");
}

/** « le m² », « la pièce », « l'heure » : l'unité dite comme on la dit (le libellé du prix, les prix proposés). */
export function parUnite(u: string | null): string {
  const clair = uniteEnClair(u).trim();
  if (!clair) return "";
  const dites: Record<string, string> = { pce: "la pièce", "pièce": "la pièce", pc: "la pièce", h: "l'heure", heure: "l'heure", forfait: "le forfait", jour: "le jour", j: "le jour" };
  return dites[clair.toLowerCase()] ?? `le ${clair}`;
}

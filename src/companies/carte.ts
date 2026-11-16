import { isEmail } from "@/lib/validation";
import { CFC_LABELS } from "@/lib/referentiels";
import { joinFr } from "@/app/(app)/tri/labels";
import { ficheVide } from "./fiche";

// La carte de l'entreprise (lot 4, module pur) : les seules coordonnées dont une lettre a besoin, saisies une fois dans la
// fiche de l'entreprise au lieu de chaque lettre. Une seule règle pour la carte, la feuille des entreprises et le report dans
// les lettres en préparation (src/offers/carte-lettres.ts) : ce module lit, valide et dit ce qui manque.

/** Les champs de la carte, dans l'ordre de l'écran. */
export const CHAMPS_CARTE = ["legal_name", "address", "npa_localite", "phone", "email", "signatory_name", "signatory_role"] as const;
export type ChampCarte = (typeof CHAMPS_CARTE)[number];

/** Les champs qu'on peut rendre identiques pour toutes les entreprises du groupe (« les mêmes pour toutes mes entreprises »). */
export const CHAMPS_COMMUNS = ["signatory_name", "signatory_role", "phone"] as const;

export const LIBELLES_CARTE: Record<ChampCarte, string> = {
  legal_name: "la raison sociale",
  address: "l'adresse",
  npa_localite: "le numéro postal et la localité",
  phone: "le téléphone",
  email: "l'e-mail",
  signatory_name: "le signataire",
  signatory_role: "la fonction du signataire",
};

/** Ce que la fiche porte (colonnes de companies) et que la carte lit. */
export type FicheCarte = {
  name: string;
  legal_name: string | null;
  address: string | null;
  base_locality: string | null;
  phone: string | null;
  email: string | null;
  signatory_name: string | null;
  signatory_role: string | null;
  signature?: string | null;
  activity_description?: string | null;
  cfc_codes?: readonly string[] | null;
  website?: string | null;
};

const MAX_CHAMP = 200;
const NPA_LOCALITE_RE = /^(CH-)?([1-9]\d{3})\s+(\S.*)$/i;

/** « Rue du Lac 1, 1700 Fribourg » ou « Rue du Lac 1\n1700 Fribourg » → la rue et « 1700 Fribourg » ; sans NPA : tout en rue. */
export function decouperAdresse(adresse: string | null | undefined): { rue: string | null; npaLocalite: string | null } {
  const lignes = (adresse ?? "")
    .split(/[\n,]/)
    .map((l) => l.trim())
    .filter(Boolean);
  const derniere = lignes.at(-1);
  if (derniere && NPA_LOCALITE_RE.test(derniere)) return { rue: lignes.slice(0, -1).join(", ") || null, npaLocalite: derniere };
  return { rue: lignes.join(", ") || null, npaLocalite: null };
}

/** La valeur d'un champ de la carte d'après la fiche (adresse découpée en rue et « NPA localité »). */
export function valeurCarte(fiche: FicheCarte, champ: ChampCarte): string | null {
  const net = (v: string | null | undefined) => (ficheVide(v) ? null : v!.trim());
  switch (champ) {
    case "address":
      return decouperAdresse(fiche.address).rue;
    case "npa_localite":
      return decouperAdresse(fiche.address).npaLocalite;
    default:
      return net(fiche[champ]);
  }
}

/** Ce qui manque encore à la carte (champs vides), dans l'ordre de l'écran. */
export function manquesCarte(fiche: FicheCarte): ChampCarte[] {
  return CHAMPS_CARTE.filter((c) => valeurCarte(fiche, c) === null);
}

/** « la raison sociale, le téléphone et l'e-mail » ; null si rien ne manque. */
export function texteManquesCarte(manques: readonly ChampCarte[]): string | null {
  return manques.length === 0 ? null : joinFr(manques.map((m) => LIBELLES_CARTE[m]));
}

export type SaisieCarte = Partial<Record<ChampCarte, unknown>>;

/**
 * Valide une saisie de la carte (venue du navigateur) : seuls les champs présents sont touchés ; vide → null ; 200 caractères
 * au plus ; e-mail valide ; « NPA localité » avec un numéro postal suisse. Rend les colonnes à écrire (address réunit la rue et
 * « NPA localité » sur deux lignes ; base_locality suit la localité quand elle est donnée), ou un message d'erreur.
 */
export function validerCarte(saisie: SaisieCarte, actuelle: Pick<FicheCarte, "address">): { colonnes: Record<string, string | null>; localite?: string | null } | { error: string } {
  const valeurs: Partial<Record<ChampCarte, string | null>> = {};
  for (const champ of CHAMPS_CARTE) {
    if (!(champ in saisie)) continue;
    const brut = saisie[champ];
    if (brut !== null && brut !== undefined && typeof brut !== "string") return { error: `Valeur invalide pour ${LIBELLES_CARTE[champ]}.` };
    const v = (brut ?? "").trim().replace(/\s+/g, " ");
    if (v.length > MAX_CHAMP) return { error: `${capitale(LIBELLES_CARTE[champ])} est trop long (${MAX_CHAMP} caractères au plus).` };
    valeurs[champ] = v === "" ? null : v;
  }
  if (valeurs.email && !isEmail(valeurs.email)) return { error: "L'adresse e-mail n'est pas valide." };
  let localite: string | null | undefined;
  if (valeurs.npa_localite) {
    const m = NPA_LOCALITE_RE.exec(valeurs.npa_localite);
    if (!m) return { error: "Le numéro postal et la localité s'écrivent « 1700 Fribourg »." };
    valeurs.npa_localite = `${m[2]} ${m[3].trim()}`;
    localite = m[3].trim();
  }
  const colonnes: Record<string, string | null> = {};
  for (const champ of ["legal_name", "phone", "email", "signatory_name", "signatory_role"] as const) {
    if (champ in valeurs) colonnes[champ] = valeurs[champ] ?? null;
  }
  if ("address" in valeurs || "npa_localite" in valeurs) {
    const avant = decouperAdresse(actuelle.address);
    const rue = "address" in valeurs ? (valeurs.address ?? null) : avant.rue;
    const npa = "npa_localite" in valeurs ? (valeurs.npa_localite ?? null) : avant.npaLocalite;
    colonnes.address = [rue, npa].filter(Boolean).join("\n") || null;
  }
  return localite !== undefined ? { colonnes, localite } : { colonnes };
}

const capitale = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Les métiers de l'entreprise en mots (libellés CFC de sa fiche) : « carrelage et revêtements de paroi en pierre naturelle ». */
export function metiersEnMots(cfc: readonly string[] | null | undefined): string | null {
  const libelles = [...new Set((cfc ?? []).map((c) => CFC_LABELS[c]).filter(Boolean).map((l) => l.charAt(0).toLowerCase() + l.slice(1)))];
  return libelles.length === 0 ? null : joinFr(libelles);
}

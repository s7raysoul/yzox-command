// « Ajouter un architecte » (4.12.2026) : ce que l'écran vérifie avant d'appeler public.architecte_ajouter, et la lecture de
// sa réponse (« cree », « existe », refus de code 22023). Fonctions pures (ajout.test.ts). Côté serveur seulement : la
// vérification du site passe par isSafePublicUrl (safe-url.ts, qui charge node:dns).

import { isEmail, UUID_RE } from "@/lib/validation";
import { estUnCanton } from "./cantons";
import { architectNameKey } from "./normalize";
import { isSafePublicUrl } from "./safe-url";

export const CHAMPS_AJOUT = ["nature", "nom", "bureau", "canton", "adresse", "email", "telephone", "site", "note"] as const;
export type ChampAjout = (typeof CHAMPS_AJOUT)[number];
export type ErreursAjout = Partial<Record<ChampAjout, string>>;

export type ArgumentsAjout = {
  p_nom: string;
  p_cle: string;
  p_canton: string | undefined;
  p_adresse: string | undefined;
  p_email: string | undefined;
  p_telephone: string | undefined;
  p_site: string | undefined;
  p_notes: string | undefined;
  p_nature: "bureau" | "personne" | undefined;
  p_bureau_id: string | undefined;
};

const espaces = (v: string) => v.replace(/\s+/g, " ").trim();

/** Ce que le formulaire a envoyé, champ par champ (texte vide quand il manque). */
export function lireFormulaireAjout(formData: FormData): Record<ChampAjout, string> {
  return Object.fromEntries(CHAMPS_AJOUT.map((c) => [c, String(formData.get(c) ?? "")])) as Record<ChampAjout, string>;
}

/**
 * Vérifie le formulaire avant l'appel : chaque erreur dit quoi corriger, près de son champ. Les mêmes limites que la base
 * (architecte_ajouter) ; la base vérifie encore, et ses refus s'affichent aussi près du champ (lireReponseAjout).
 */
export function validerAjout(v: Record<ChampAjout, string>): { ok: true; args: ArgumentsAjout } | { ok: false; erreurs: ErreursAjout } {
  const erreurs: ErreursAjout = {};
  const nature = v.nature === "bureau" || v.nature === "personne" ? v.nature : undefined;
  if (v.nature && !nature) erreurs.nature = "Choisissez « Un bureau » ou « Une personne ».";
  const nom = espaces(v.nom);
  const cle = nom ? architectNameKey(nom) : null;
  if (!nom) erreurs.nom = nature === "personne" ? "Donnez le prénom et le nom." : nature === "bureau" ? "Donnez le nom du bureau." : "Donnez le nom du bureau ou de la personne.";
  else if (nom.length > 200) erreurs.nom = "Le nom est trop long (200 caractères au maximum).";
  else if (!cle) erreurs.nom = "Donnez le nom complet (au moins trois lettres, sans compter « SA » ou « Sàrl »).";

  // Son bureau : pour une personne seulement (le choix d'un bureau du carnet, jamais un texte libre).
  const bureau = nature === "personne" ? v.bureau.trim() : "";
  if (bureau && !UUID_RE.test(bureau)) erreurs.bureau = "Choisissez son bureau dans la liste, ou laissez vide.";

  const canton = v.canton.trim().toUpperCase();
  if (canton && !estUnCanton(canton)) erreurs.canton = "Choisissez un canton dans la liste.";

  const adresse = espaces(v.adresse);
  if (adresse.length > 300) erreurs.adresse = "L'adresse est trop longue (300 caractères au maximum).";

  const email = v.email.trim().toLowerCase();
  if (email && (email.length > 254 || !isEmail(email))) erreurs.email = "Cette adresse e-mail n'est pas valide (exemple : info@bureau.ch).";

  const telephone = espaces(v.telephone);
  if (telephone.length > 40) erreurs.telephone = "Le numéro est trop long (40 caractères au maximum).";
  else if (telephone && !/\d{3}/.test(telephone.replace(/\D/g, ""))) erreurs.telephone = "Ce numéro n'a pas assez de chiffres.";

  const brut = v.site.trim();
  // « www.bureau.ch » est accepté : https:// est ajouté devant, comme sur la fiche.
  const site = brut && !/^https?:\/\//i.test(brut) ? `https://${brut}` : brut;
  if (site && (site.length > 300 || !isSafePublicUrl(site))) erreurs.site = "Le site doit être une adresse internet (exemple : www.bureau.ch).";

  const note = v.note.trim();
  if (note.length > 5000) erreurs.note = "La note est trop longue (5000 caractères au maximum).";

  if (Object.keys(erreurs).length > 0 || !cle) return { ok: false, erreurs };
  return {
    ok: true,
    args: {
      p_nom: nom,
      p_cle: cle,
      p_canton: canton || undefined,
      p_adresse: adresse || undefined,
      p_email: email || undefined,
      p_telephone: telephone || undefined,
      p_site: site || undefined,
      p_notes: note || undefined,
      p_nature: nature,
      p_bureau_id: bureau || undefined,
    },
  };
}

export type ResultatAjout =
  | { etat: "cree"; id: string; message: string }
  | { etat: "existe"; id: string; message: string; existante: FicheExistante; conseil: string | null }
  | { etat: "refus"; champ: ChampAjout | null; message: string }
  | { etat: "echec"; message: string };

/** La fiche qui porte déjà ce nom (doublon) : de quoi la reconnaître avant de l'ouvrir. */
export type FicheExistante = { id: string; nom: string; nature: "bureau" | "personne" | null; canton: string | null; localite: string | null };

export const ECHEC_AJOUT = "L'ajout n'a pas pu se faire. Vérifiez la connexion et réessayez.";

/** Le champ que vise un refus de la base, d'après son message (architecte_ajouter, code 22023). */
export function champDuRefus(message: string): ChampAjout | null {
  const m = message.toLowerCase();
  if (m.includes("rattach")) return "bureau";
  if (m.includes("nature")) return "nature";
  if (m.includes("e-mail")) return "email";
  if (m.includes("téléphone")) return "telephone";
  if (m.includes("site")) return "site";
  if (m.includes("adresse")) return "adresse";
  if (m.includes("canton")) return "canton";
  if (m.includes("notes")) return "note";
  if (m.includes("nom")) return "nom";
  return null;
}

/** La réponse de architecte_ajouter (ou son erreur) en un résultat pour l'écran. */
export function lireReponseAjout(data: unknown, error: { code?: string; message?: string } | null): ResultatAjout {
  if (error) {
    if (error.code === "22023" && error.message) return { etat: "refus", champ: champDuRefus(error.message), message: error.message };
    if (error.code === "42501") return { etat: "echec", message: "Réservé à l'équipe." };
    return { etat: "echec", message: ECHEC_AJOUT };
  }
  const d = (data && typeof data === "object" ? data : {}) as {
    action?: unknown;
    message?: unknown;
    conseil?: unknown;
    bureau?: { id?: unknown; name?: unknown; nature?: unknown; canton?: unknown };
    existante?: { id?: unknown; name?: unknown; nature?: unknown; canton?: unknown; localite?: unknown };
  };
  const id = typeof d.bureau?.id === "string" ? d.bureau.id : null;
  if (!id) return { etat: "echec", message: ECHEC_AJOUT };
  if (d.action === "cree") return { etat: "cree", id, message: typeof d.message === "string" ? d.message : "Fiche ajoutée." };
  if (d.action === "existe") {
    // « existante » (20261209100000), sinon ce que dit « bureau » (la même fiche) : jamais rien d'inventé.
    const e = d.existante ?? d.bureau ?? {};
    const texte = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v : null);
    return {
      etat: "existe",
      id,
      message: texte(d.message) ?? "Une fiche porte déjà ce nom.",
      existante: {
        id,
        nom: texte(e.name) ?? "",
        nature: e.nature === "bureau" || e.nature === "personne" ? e.nature : null,
        canton: texte(e.canton),
        localite: texte((e as { localite?: unknown }).localite),
      },
      conseil: texte(d.conseil),
    };
  }
  return { etat: "echec", message: ECHEC_AJOUT };
}

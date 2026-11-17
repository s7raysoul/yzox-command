import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { confirmationLue, PRIX_APRES_LE_OUI } from "./apercu";
import { applyPrices, lineTotal, type EstimatePosition } from "./positions";
import { OFFRE_DEPOSEE_CHIFFRAGE, offreDeposee } from "./run";
import { CHIFFRAGE_REFAIT, clePoste, lirePrix } from "./saisie";

// Un prix gardé en quittant sa case (tour 14, point 4) : un enregistrement par prix, sans « Enregistrer ». Le même calcul que le
// formulaire entier (applyPrices : total de la ligne et total du chiffrage, « saisi à la main », plus « repris »), la même règle
// de lecture (lirePrix). La version est la date d'enregistrement du chiffrage (updated_at) : chaque prix gardé en rend une
// nouvelle, que l'écran garde pour le prix suivant.
//
// Deux prix tapés vite l'un après l'autre (ou dans deux onglets) : un poste se compare à lui-même. Si la version a changé, le
// prix n'est écrit que si CE poste a toujours le prix que l'écran montrait (avant) ; sinon rien n'est écrit et c'est dit.
//
// Les « oui » des feuilles restent : les prix ne font pas partie de ce qui est confirmé (l'empreinte ne couvre que la structure).
// Le compte rendu, lui, se relit : son jeton couvre la date d'enregistrement, la route du fichier refuse l'ancien (PRIX_CHANGES).

type Client = SupabaseClient<Database>;

export const PRIX_CHANGE_AILLEURS = "Ce prix a été changé entre-temps (un autre onglet ?) : rechargez la page pour voir le prix gardé.";
export const PRIX_GARDE = "Prix gardé.";
export { PRIX_APRES_LE_OUI };

export type PrixGarde = {
  /** La nouvelle version du chiffrage (updated_at), à repasser pour le prix suivant. */
  version: string;
  cle: string;
  prix: number | null;
  /** Le total de la ligne et celui du chiffrage, recalculés. */
  totalLigne: number | null;
  total: number;
  /** Un oui a déjà été donné pour une feuille : le compte rendu est à relire avant de télécharger (PRIX_APRES_LE_OUI). */
  apresUnOui: boolean;
  message: string;
};

/**
 * Garde le prix d'un poste (sa clé « feuille-ligne », clePoste). `avant` : le prix que l'écran montrait pour ce poste (null :
 * vide) ; `version` : la date d'enregistrement que l'écran connaît. Un prix inchangé n'écrit rien (la version reste).
 */
export async function enregistrerUnPrix(
  supabase: Client,
  { estimateId, cle, valeur, avant, version }: { estimateId: string; cle: string; valeur: string; avant: number | null; version: string },
): Promise<PrixGarde | { error: string }> {
  for (let essai = 0; essai < 2; essai++) {
    const { data: e, error: lecture } = await supabase
      .from("estimates")
      .select("project_id, company_id, status, positions, updated_at, confirmation")
      .eq("id", estimateId)
      .maybeSingle();
    if (lecture) return { error: "Lecture du chiffrage impossible : réessayez." };
    if (!e) return { error: "Chiffrage introuvable." };
    if (e.status !== "done") return { error: e.status === "processing" ? CHIFFRAGE_REFAIT : "Le chiffrage n'est pas terminé." };
    if (await offreDeposee(supabase, e.project_id, e.company_id)) return { error: OFFRE_DEPOSEE_CHIFFRAGE };
    const positions = (e.positions ?? []) as unknown as EstimatePosition[];
    const i = positions.findIndex((p) => clePoste(p) === cle);
    if (i < 0) return { error: CHIFFRAGE_REFAIT };
    const lu = lirePrix(positions[i], valeur);
    if ("error" in lu) return lu;
    // Une autre version : seulement si ce poste n'a pas bougé depuis ce que l'écran montrait.
    if (e.updated_at !== version && (positions[i].unit_price ?? null) !== avant) return { error: PRIX_CHANGE_AILLEURS };
    const conf = confirmationLue(e.confirmation);
    const apresUnOui = Boolean(conf?.feuilles.some((f) => f.reponse === "oui"));
    const garde = (v: string, total: number, totalLigne: number | null): PrixGarde => ({ version: v, cle, prix: lu.prix, totalLigne, total, apresUnOui, message: apresUnOui ? `${PRIX_GARDE} ${PRIX_APRES_LE_OUI}` : PRIX_GARDE });
    if ((positions[i].unit_price ?? null) === lu.prix) {
      const calc = applyPrices(positions, new Map());
      return garde(e.updated_at, calc.total, lineTotal(positions[i].quantity, lu.prix));
    }
    const calc = applyPrices(positions, new Map([[i, lu.prix]]));
    const { data: ecrit, error } = await supabase
      .from("estimates")
      .update({ positions: calc.positions as unknown as NonNullable<Json>, total: calc.total })
      .eq("id", estimateId)
      .eq("updated_at", e.updated_at)
      .select("updated_at");
    if (error) return { error: error.code === "55000" ? OFFRE_DEPOSEE_CHIFFRAGE : "Enregistrement impossible : réessayez." };
    // Écrit entre la lecture et l'écriture (un autre prix gardé au même moment) : on relit une fois.
    if (!ecrit?.length) continue;
    return garde(ecrit[0].updated_at, calc.total, calc.positions[i].total ?? null);
  }
  return { error: "Enregistrement impossible : réessayez." };
}

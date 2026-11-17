import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { avecLePosteRemis, jetonDuPosteRetire, lireJetonDuPosteRetire } from "./poste-retire";
import type { QuotePosition } from "./positions";
import { corrigerLesPostes, DEVIS_CHANGE, sansLePoste } from "./postes";
import { refusDAnnulation } from "./refus-annulation";

// « Retirer » un poste sans prix, puis « Annuler » : le chemin entier, sans Next (les actions retirerLePoste et
// remettreLePoste n'y ajoutent que la session et le rafraîchissement des pages). Le jeton d'« Annuler » porte la version
// réellement écrite par le retrait, rendue par l'écriture elle-même (jamais devinée).

type Client = SupabaseClient<Database>;

export async function retirerUnPoste(
  supabase: Client,
  quoteId: string,
  input: { version: number; poste: number; confirmeCorrection?: boolean },
): Promise<{ error?: string; message?: string; aConfirmer?: boolean; companyId?: string; annulation?: string }> {
  let retire: { rang: number; poste: QuotePosition } | null = null;
  const r = await corrigerLesPostes(
    supabase,
    quoteId,
    input?.version,
    (positions) => {
      const issue = sansLePoste(positions, input?.poste);
      if (!("error" in issue)) retire = { rang: input.poste, poste: positions[input.poste] };
      return issue;
    },
    { confirme: input?.confirmeCorrection === true },
  );
  if (r.error) return { error: r.error, aConfirmer: r.aConfirmer };
  const garde = retire as { rang: number; poste: QuotePosition } | null;
  return {
    message: r.message,
    companyId: r.companyId,
    ...(garde && typeof r.version === "number" ? { annulation: jetonDuPosteRetire({ quoteId, version: r.version, rang: garde.rang, poste: garde.poste }) } : {}),
  };
}

/** « Annuler » : `annulation`, le jeton rendu par retirerUnPoste, tel quel. Refus à lire derrière « Annulation impossible : ». */
export async function remettreUnPoste(
  supabase: Client,
  quoteId: string,
  input: { annulation: string; confirmeCorrection?: boolean },
): Promise<{ error?: string; message?: string; aConfirmer?: boolean; companyId?: string }> {
  const retrait = lireJetonDuPosteRetire(input?.annulation, String(quoteId));
  if (!retrait) return { error: "le poste ne peut plus être remis. Ajoutez-le à nouveau." };
  const r = await corrigerLesPostes(
    supabase,
    quoteId,
    retrait.version,
    (positions) => ({ positions: avecLePosteRemis(positions, retrait.rang, retrait.poste), message: "Poste remis à sa place." }),
    { confirme: input?.confirmeCorrection === true },
  );
  if (r.error) {
    if (r.aConfirmer) return { error: r.error, aConfirmer: true };
    return { error: r.error === DEVIS_CHANGE ? "le devis a changé depuis. Ajoutez le poste à nouveau." : refusDAnnulation(r.error) };
  }
  return { message: r.message, companyId: r.companyId };
}

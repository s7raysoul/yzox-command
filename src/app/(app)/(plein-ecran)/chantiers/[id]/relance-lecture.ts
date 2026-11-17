import { longDate } from "@/lib/format";
import { relancerLettre } from "@/app/(app)/_lettres/actions";
import type { RelanceVue, SuspensVu } from "./relance-proposee";

// La relance proposée d'une lettre ou d'une offre partie par e-mail (lot 8, point 2), lue pour son écran : la même lecture
// (relancerLettre, sans geste : la relance « à valider » de follow_ups, son destinataire, la date de relance, le lien de la
// messagerie quand l'envoi n'est pas réglé, et un envoi pas confirmé). Rien ne part ici.

export async function lireRelanceProposee(
  draftId: string,
  envoiRegle: { de: string | null } | null,
): Promise<{ relance: RelanceVue | null; suspens: SuspensVu | null }> {
  const lu = await relancerLettre(draftId).catch(() => null);
  if (!lu || "error" in lu || !("relance" in lu)) return { relance: null, suspens: null };
  const relance = lu.relance
    ? {
        id: lu.relance.id,
        objet: lu.relance.objet,
        texte: lu.relance.texte,
        destinataire: lu.relance.destinataire,
        le: lu.relanceLe ? longDate(lu.relanceLe) : null,
        parEmail: lu.parEmail,
        raison: lu.raison,
        direct: lu.parEmail && !lu.lienMessagerie && envoiRegle ? { de: envoiRegle.de } : null,
        lienMessagerie: lu.lienMessagerie,
      }
    : null;
  return { relance, suspens: lu.envoiEnSuspens ?? null };
}

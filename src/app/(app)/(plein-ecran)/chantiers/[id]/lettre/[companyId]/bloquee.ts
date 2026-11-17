import { longDate } from "@/lib/format";

// Ce qui retient une lettre sur son écran (module pur) : la phrase, et le geste de l'écran qui la règle. Depuis le ménage des
// anciens écrans, plus aucun lien vers l'ancien éditeur : le destinataire se corrige par « Modifier le destinataire », le texte
// par « Corriger le texte ».

/**
 * Ce qui retient la lettre, et le geste de cet écran qui le règle (plus de lien vers l'ancien éditeur) : le destinataire
 * (« Modifier le destinataire »), le texte (« Corriger le texte ») ; une enquête close ou une lettre commune : aucun geste
 * ne la ferait partir.
 */
export function raisonBloquee(
  r: { missing_recipient: boolean; window_closed_on: string | null; common_message: boolean; empty_text: boolean } | undefined,
  canal: string | null,
  dateLongue: (iso: string) => string | null = longDate,
): { texte: string; geste: "destinataire" | "texte" | null } | null {
  if (!r) return null;
  if (r.window_closed_on) return { texte: `L'enquête est close depuis le ${dateLongue(r.window_closed_on)} : cette lettre ne peut plus partir.`, geste: null };
  if (r.common_message) return { texte: "Une lettre commune à plusieurs entreprises couvre déjà ce chantier : celle-ci ne part pas.", geste: null };
  if (r.empty_text) return { texte: "La lettre est vide : écrivez-la.", geste: "texte" };
  if (r.missing_recipient) {
    if (canal === "courrier") return { texte: "Il manque le nom ou l'adresse du destinataire.", geste: "destinataire" };
    if (canal === "telephone") return { texte: "Il manque le numéro du destinataire.", geste: "destinataire" };
    return { texte: "Il manque l'adresse e-mail du destinataire.", geste: "destinataire" };
  }
  return null;
}

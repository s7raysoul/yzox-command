import { avecLaCivilite } from "@/contacts/mise-en-page";

// L'aperçu « telle qu'elle partira » de l'écran de la lettre (lettre/[companyId]/page.tsx) : la civilité choisie aujourd'hui
// ne vaut que pour une lettre pas encore partie. Une lettre partie se montre comme elle est partie (la règle d'avant), comme
// le PDF la réimprime (letterDocument : choixDuPatron = !partie).

export function apercuAvecCivilite(
  texte: string,
  lettre: { recipient_name: string | null; recipient_civilite: string | null; sent_at: string | null },
  communes: readonly string[],
): string {
  const partie = Boolean(lettre.sent_at);
  return avecLaCivilite(texte, lettre.recipient_name, lettre.recipient_civilite, communes, { choixDuPatron: !partie });
}

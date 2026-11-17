import { avecLaCivilite, regleDeLaLettre } from "@/contacts/mise-en-page";

// L'aperçu « telle qu'elle partira » de l'écran de la lettre (lettre/[companyId]/page.tsx), par e-mail comme par la poste :
// pas encore partie, la civilité choisie aujourd'hui ; partie depuis ce code, la formule gardée à son départ (depart_appel :
// ce qui est vraiment parti) ; partie avant ce code (rien de gardé), la règle d'avant. La même règle que le PDF et le Word
// (regleDeLaLettre).

export function apercuAvecCivilite(
  texte: string,
  lettre: { recipient_name: string | null; recipient_civilite: string | null; sent_at: string | null; status?: string | null; depart_appel?: string | null },
  communes: readonly string[],
): string {
  const partie = Boolean(lettre.sent_at) || lettre.status === "envoye";
  return avecLaCivilite(texte, lettre.recipient_name, lettre.recipient_civilite, communes, regleDeLaLettre({ partie, departAppel: lettre.depart_appel ?? null }));
}

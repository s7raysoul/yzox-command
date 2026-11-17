import { avecLaCivilite, regleDeLaLettre } from "@/contacts/mise-en-page";

// L'aperçu « telle qu'elle partira » de l'écran de la lettre (lettre/[companyId]/page.tsx), par e-mail comme par la poste :
// pas encore partie, la civilité choisie aujourd'hui ; partie depuis ce code, la formule gardée à son départ (depart_appel :
// ce qui est vraiment parti) ; partie avant ce code (rien de gardé), la règle d'avant. La même règle que le PDF et le Word
// (regleDeLaLettre).

export function apercuAvecCivilite(
  texte: string,
  lettre: { recipient_name: string | null; recipient_civilite: string | null; sent_at: string | null; status?: string | null },
  communes: readonly string[],
): string {
  const partie = Boolean(lettre.sent_at) || lettre.status === "envoye";
  // La colonne du départ (20261117340000) : lue sur la ligne entière de la lettre (select *), absente avant la migration.
  const departAppel = (lettre as { depart_appel?: string | null }).depart_appel ?? null;
  return avecLaCivilite(texte, lettre.recipient_name, lettre.recipient_civilite, communes, regleDeLaLettre({ partie, departAppel }));
}

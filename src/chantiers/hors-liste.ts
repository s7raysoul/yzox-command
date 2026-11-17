import { todayZurich } from "@/lib/format";
import { jourMois } from "./aujourdhui";

// La page d'un chantier qui n'est sur aucune liste (relecture finale du lot 4) : « Ce chantier n'est sur aucune liste pour
// l'instant » était flou. Terminé sans décision (l'enquête close, ou le délai d'offre passé), on le dit avec sa date, et ce
// qu'on peut encore faire. Module pur.

export function phraseHorsListe(
  p: { kind: string | null; inquiry_end: string | null; offer_deadline: string | null },
  maintenant: Date = new Date(),
  /** Une de vos entreprises est concernée : la page propose « Préparer la lettre » (vu au navigateur, étape 16 : sans elle, la
   * phrase promettait un bouton absent). */
  preparable = true,
): { etat: string; suite: string | null } {
  const jour = todayZurich(maintenant);
  if (p.kind === "appel_offres" && p.offer_deadline && Date.parse(p.offer_deadline) <= maintenant.getTime()) {
    const le = jourMois(todayZurich(new Date(p.offer_deadline)));
    return {
      etat: `Délai d'offre passé${le ? ` le ${le}` : ""}, sans décision.`,
      suite: "Une offre ne se dépose plus ; vous pouvez encore faire un devis sur plans, plus bas.",
    };
  }
  if (p.kind !== "appel_offres" && p.inquiry_end && p.inquiry_end < jour) {
    const le = jourMois(p.inquiry_end);
    return {
      etat: `Enquête terminée${le ? ` le ${le}` : ""}, sans décision.`,
      suite: preparable
        ? "Vous pouvez encore le garder pour écrire à l'une de vos entreprises (« Préparer la lettre », plus bas), ou faire un devis sur plans."
        : "Aucune de vos entreprises n'y est identifiée : vous pouvez encore faire un devis sur plans, plus bas.",
    };
  }
  return { etat: "Ce chantier n'est sur aucune liste pour l'instant : aucune décision n'a encore été prise.", suite: null };
}

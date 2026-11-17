// Un envoi gagné qui porte le suivi d'après-gain (le début des travaux) : la ligne de l'entreprise signataire (jamais un membre
// d'une lettre commune), gagnée, et partie par l'application OU déposée (une offre remise sur simap, en main propre : statut
// « prêt » ou « brouillon », depose_le posé). La règle des statistiques depuis 20261117440000 (parti ou déposé). Une seule règle
// pour l'écriture (today/debut-travaux.ts), la lecture (agenda/events.ts) et l'écran (offers/debut-envoi.ts). Module pur.

export type EnvoiPourLeGain = { status: string; depose_le?: string | null; group_member: boolean | null; outcome: string | null };

/** Parti par l'application, ou déposé. */
export const partiOuDepose = (d: Pick<EnvoiPourLeGain, "status" | "depose_le">) => d.status === "envoye" || Boolean(d.depose_le);

/** L'envoi gagné porte-t-il le début des travaux ? (La carte « Début des travaux » peut s'afficher.) */
export const porteLeDebutDesTravaux = (d: EnvoiPourLeGain | null | undefined): boolean =>
  Boolean(d) && partiOuDepose(d!) && !d!.group_member && d!.outcome === "gagne";

/** Le même « parti ou déposé », en filtre PostgREST (.or) pour une requête sur offer_drafts. */
export const FILTRE_PARTI_OU_DEPOSE = "status.eq.envoye,depose_le.not.is.null";

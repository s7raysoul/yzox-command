// « Remettre à trier » (module pur, nouvelle interface seulement ; l'ancien Tri garde undoSavedDecision tel quel).
//
// Ce que fait le geste : la décision enregistrée (gardé, écarté, plus tard, mis de côté) est défaite, et les lettres et les
// offres jamais envoyées de ce chantier sont supprimées (sans elles, le rail le remet à trier ; avec elles, il le laisserait
// dans Gardé). Il est refusé, et l'écran ne le propose pas, dès que quelque chose est parti ou engagé : un envoi, un courrier
// imprimé pour la poste ou posté, un devis, une relance, une rédaction par l'IA en cours. La décision visée est celle que
// l'écran montrait (son decided_at) : si quelqu'un a retrié entre-temps, rien n'est touché.

/** Ce que l'écran montrait, et ce qu'il envoie au serveur pour désigner la décision à défaire. */
export type Reprise = { decidedAt: string; lettres: number; offres: number };

export type LignesReprise = {
  decision: { decided_at: string; decision: string } | null;
  brouillons: { id: string; kind: string; status: string; sent_at: string | null }[];
  messages: { id: string; status: string; sent_at: string | null }[];
  devis: number;
  relances: number;
  redactions: number;
};

/** Brouillons et messages qui n'ont jamais quitté l'application (supprimables). */
const BROUILLON_NON_ENVOYE = new Set(["brouillon", "pret", "ignore"]);
const MESSAGE_NON_ENVOYE = new Set(["preparation", "pret", "erreur", "ignore"]);

export type Bilan =
  | { ok: true; decidedAt: string; lettres: number; offres: number; brouillons: string[]; messages: string[] }
  | { ok: false; raison: "rien" | "retrie" | "refus"; message: string };

export const RETRIE = "Ce chantier a été retrié entre-temps : rien n'a été annulé.";

/**
 * Le bilan d'un « Remettre à trier » : refusé (rien à défaire, retrié entre-temps, ou quelque chose est parti), sinon ce qui
 * sera supprimé. affiche : le decided_at de la décision que l'écran montrait (null : le lire tel quel, pour un premier bilan).
 */
export function bilanReprise(l: LignesReprise, affiche: string | null): Bilan {
  if (!l.decision) return { ok: false, raison: "rien", message: "Rien à défaire : ce chantier n'a pas de décision de tri." };
  if (affiche !== null && Date.parse(affiche) !== Date.parse(l.decision.decided_at)) return { ok: false, raison: "retrie", message: RETRIE };
  const parti = l.brouillons.some((b) => b.sent_at !== null || !BROUILLON_NON_ENVOYE.has(b.status)) || l.messages.some((m) => m.sent_at !== null || m.status === "envoye");
  if (parti) return { ok: false, raison: "refus", message: "Une lettre ou une offre est déjà partie : ce chantier ne peut plus être remis à trier." };
  if (l.messages.some((m) => m.status === "a_imprimer")) {
    return { ok: false, raison: "refus", message: "Une lettre est imprimée pour la poste : marquez-la postée ou retirez-la du courrier avant de remettre ce chantier à trier." };
  }
  if (l.messages.some((m) => !MESSAGE_NON_ENVOYE.has(m.status))) return { ok: false, raison: "refus", message: "Le message de ce chantier est dans un état inconnu : rien n'a été touché." };
  if (l.devis > 0) return { ok: false, raison: "refus", message: "Un devis existe pour ce chantier : il ne peut plus être remis à trier." };
  if (l.relances > 0) return { ok: false, raison: "refus", message: "Une relance est prévue pour ce chantier : il ne peut plus être remis à trier." };
  if (l.redactions > 0) return { ok: false, raison: "refus", message: "Une rédaction par l'IA est en cours pour ce chantier : attendez qu'elle finisse." };
  const offres = l.brouillons.filter((b) => b.kind === "offre").length;
  return {
    ok: true,
    decidedAt: l.decision.decided_at,
    offres,
    lettres: l.brouillons.length - offres + l.messages.length,
    brouillons: l.brouillons.map((b) => b.id),
    messages: l.messages.map((m) => m.id),
  };
}

/** « 1 lettre en préparation et 2 offres en préparation seront supprimées » ; null s'il n'y a rien à supprimer. */
export function texteSuppression(r: Pick<Reprise, "lettres" | "offres">): string | null {
  const parties = [
    r.lettres > 0 ? `${r.lettres} lettre${r.lettres > 1 ? "s" : ""} en préparation` : null,
    r.offres > 0 ? `${r.offres} offre${r.offres > 1 ? "s" : ""} en préparation` : null,
  ].filter(Boolean);
  if (parties.length === 0) return null;
  const n = r.lettres + r.offres;
  return `${parties.join(" et ")} ${n > 1 ? "seront supprimées" : "sera supprimée"}`;
}

/**
 * Les écritures, dans l'ordre, tout ou rien : la décision d'abord (visée par son decided_at : si elle a changé, rien n'est
 * touché), puis les messages et les brouillons. Si une suppression échoue, ce qui a été supprimé est remis tel quel (copies
 * lues avant), décision comprise. La base ne permet pas de tout faire en une transaction depuis l'application : une fonction
 * SQL est demandée pour cela ; d'ici là, cette remise en état couvre l'échec d'une étape.
 */
export type Ecritures = {
  supprimerDecision: () => Promise<{ n: number; erreur: boolean }>;
  supprimerMessages: () => Promise<{ erreur: boolean }>;
  supprimerBrouillons: () => Promise<{ erreur: boolean }>;
  /** Remet les lignes supprimées (copies lues avant) ; quoi : jusqu'où on était allé. */
  remettre: (quoi: { decision: boolean; messages: boolean }) => Promise<{ erreur: boolean }>;
};

export type Issue = { ok: true } | { ok: false; message: string; moitie?: boolean };

export async function appliquerReprise(e: Ecritures): Promise<Issue> {
  const d = await e.supprimerDecision();
  if (d.erreur) return { ok: false, message: "Rien n'a changé : réessayez." };
  if (d.n === 0) return { ok: false, message: RETRIE };
  const m = await e.supprimerMessages();
  if (m.erreur) {
    const r = await e.remettre({ decision: true, messages: false });
    return r.erreur ? { ok: false, message: "La remise à trier a échoué en chemin : rechargez la page et vérifiez ce chantier.", moitie: true } : { ok: false, message: "Rien n'a changé : réessayez." };
  }
  const b = await e.supprimerBrouillons();
  if (b.erreur) {
    const r = await e.remettre({ decision: true, messages: true });
    return r.erreur ? { ok: false, message: "La remise à trier a échoué en chemin : rechargez la page et vérifiez ce chantier.", moitie: true } : { ok: false, message: "Rien n'a changé : réessayez." };
  }
  return { ok: true };
}

/** Où le chantier est maintenant, après une remise à trier, dit en clair d'après la liste relue sur le serveur. */
export function texteApresReprise(nom: string, apres: { liste: string | null; relu: boolean }): string {
  if (!apres.relu) return `${nom} : la décision est défaite ; la page se relit pour montrer où il est.`;
  switch (apres.liste) {
    case "nouveau":
      return `${nom} : de nouveau à trier, dans Nouveau`;
    case "reserve":
      return `${nom} : remis à trier ; il arrivera dans Nouveau quand son délai approchera (Chantiers › Délai encore loin)`;
    case "en_bloc":
      return `${nom} : remis à trier, avec les chantiers à mettre de côté (Chantiers › Nouveau)`;
    case "hors_metier":
      return `${nom} : remis à trier ; il est dans Chantiers › Lot d'une autre entreprise`;
    case "clos":
      return `Délai passé : ${nom} est rangé dans Chantiers › Fermés sans décision`;
    case "delai_passe":
      return `Délai passé : ${nom} est rangé dans Chantiers › Délai passé`;
    case null:
      return `${nom} : la décision est défaite ; il n'est plus sur aucune liste`;
    default:
      return `${nom} : la décision est défaite ; il est maintenant dans Chantiers › ${LIBELLES[apres.liste] ?? apres.liste}`;
  }
}

const LIBELLES: Record<string, string> = {
  garde: "Gardé",
  contacte: "Contacté",
  devis: "Devis",
  signe: "Signé",
  plus_tard: "Plus tard",
  mis_de_cote: "Mis de côté",
  ecarte: "Écartés",
  perdu: "Perdus",
};

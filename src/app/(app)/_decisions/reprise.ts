// « Remettre à trier » (module pur, nouvelle interface seulement ; l'ancien Tri garde undoSavedDecision tel quel).
//
// Ce que fait le geste : la décision enregistrée (gardé, écarté, plus tard, mis de côté) est défaite, et les lettres et les
// offres jamais envoyées de ce chantier sont supprimées (sans elles, le rail le remet à trier ; avec elles, il le laisserait
// dans Gardé). Il est refusé, et l'écran ne le propose pas, dès que quelque chose est parti ou engagé : un envoi, un courrier
// imprimé pour la poste ou posté, un devis, une relance, une rédaction par l'IA en cours.
//
// Ce que l'écran a montré est exactement ce qui sera touché : il envoie la décision affichée (son decided_at) et la signature
// de chaque lettre et offre annoncée (identifiant et date de dernière modification). Si le serveur relit autre chose (une
// décision prise entre-temps, une offre écrite par la rédaction du jour, une lettre modifiée dans un autre onglet), il refuse
// sans rien toucher, et la page se relit.

/** Ce que l'écran a montré, envoyé tel quel au serveur : la décision et les lettres et offres annoncées (signatures). */
export type Annonce = { decidedAt: string; brouillons: string[]; messages: string[] };

/** Ce que l'écran montre d'une remise à trier possible : l'annonce, et ce qui sera supprimé, compté par sorte. */
export type Reprise = Annonce & { lettres: number; offres: number; lettresDeCote: number; offresDeCote: number };

export type LignesReprise = {
  decision: { decided_at: string; decision: string } | null;
  brouillons: { id: string; kind: string; status: string; sent_at: string | null; updated_at: string }[];
  messages: { id: string; status: string; sent_at: string | null; updated_at: string }[];
  devis: number;
  relances: number;
  /** Rédactions par l'IA en cours (récentes) : pour ce chantier, et « tous les brouillons du jour » (sans chantier désigné). */
  redactionChantier: number;
  redactionDuJour: number;
};

/** Statuts que la remise à trier supprime (jamais partis) ; tout autre statut la refuse. Les suppressions filtrent sur eux. */
export const BROUILLONS_SUPPRIMABLES = ["brouillon", "pret", "ignore"] as const;
export const MESSAGES_SUPPRIMABLES = ["preparation", "pret", "erreur", "ignore"] as const;
const BROUILLON_OK = new Set<string>(BROUILLONS_SUPPRIMABLES);
const MESSAGE_OK = new Set<string>(MESSAGES_SUPPRIMABLES);

/** Signature d'une lettre ou d'une offre : son identifiant et sa dernière modification (une lettre retouchée change). */
export function signature(l: { id: string; updated_at: string }) {
  return `${l.id}|${new Date(l.updated_at).toISOString()}`;
}

export type Bilan =
  | {
      ok: true;
      decidedAt: string;
      lettres: number;
      offres: number;
      lettresDeCote: number;
      offresDeCote: number;
      /** Identifiants à supprimer, et leurs signatures (l'annonce). */
      brouillons: string[];
      messages: string[];
      signatures: { brouillons: string[]; messages: string[] };
    }
  | { ok: false; raison: "rien" | "retrie" | "change" | "refus"; message: string };

export const RETRIE = "Ce chantier a été retrié entre-temps : rien n'a été annulé.";
export const CHANGE = "Ce chantier a changé : rechargez la page.";

const memes = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join("\n") === [...b].sort().join("\n");

/**
 * Le bilan d'un « Remettre à trier » : refusé (rien à défaire, retrié entre-temps, changé depuis l'affichage, ou quelque chose
 * est parti ou engagé), sinon ce qui sera supprimé. annonce : ce que l'écran a montré (null : premier bilan, pour l'affichage).
 */
export function bilanReprise(l: LignesReprise, annonce: Annonce | null): Bilan {
  if (!l.decision) return { ok: false, raison: "rien", message: "Rien à défaire : ce chantier n'a pas de décision de tri." };
  if (annonce !== null && Date.parse(annonce.decidedAt) !== Date.parse(l.decision.decided_at)) return { ok: false, raison: "retrie", message: RETRIE };
  const parti = l.brouillons.some((b) => b.sent_at !== null || b.status === "envoye") || l.messages.some((m) => m.sent_at !== null || m.status === "envoye");
  if (parti) return { ok: false, raison: "refus", message: "Une lettre ou une offre est déjà partie : ce chantier ne peut plus être remis à trier." };
  if (l.messages.some((m) => m.status === "a_imprimer")) {
    return { ok: false, raison: "refus", message: "Une lettre est imprimée pour la poste : marquez-la postée ou retirez-la du courrier avant de remettre ce chantier à trier." };
  }
  if (l.brouillons.some((b) => !BROUILLON_OK.has(b.status)) || l.messages.some((m) => !MESSAGE_OK.has(m.status))) {
    return { ok: false, raison: "refus", message: "Une lettre de ce chantier est dans un état inconnu : rien n'a été touché." };
  }
  if (l.devis > 0) return { ok: false, raison: "refus", message: "Un devis existe pour ce chantier : il ne peut plus être remis à trier." };
  if (l.relances > 0) return { ok: false, raison: "refus", message: "Une relance est prévue pour ce chantier : il ne peut plus être remis à trier." };
  if (l.redactionChantier > 0) return { ok: false, raison: "refus", message: "Une rédaction par l'IA est en cours pour ce chantier : attendez qu'elle finisse." };
  if (l.redactionDuJour > 0) return { ok: false, raison: "refus", message: "La rédaction du jour est en cours : réessayez dans quelques minutes." };
  const signatures = { brouillons: l.brouillons.map(signature), messages: l.messages.map(signature) };
  if (annonce !== null && (!memes(annonce.brouillons, signatures.brouillons) || !memes(annonce.messages, signatures.messages))) {
    return { ok: false, raison: "change", message: CHANGE };
  }
  const offres = l.brouillons.filter((b) => b.kind === "offre");
  const lettres = l.brouillons.filter((b) => b.kind !== "offre");
  return {
    ok: true,
    decidedAt: l.decision.decided_at,
    offres: offres.filter((b) => b.status !== "ignore").length,
    offresDeCote: offres.filter((b) => b.status === "ignore").length,
    lettres: lettres.filter((b) => b.status !== "ignore").length + l.messages.filter((m) => m.status !== "ignore").length,
    lettresDeCote: lettres.filter((b) => b.status === "ignore").length + l.messages.filter((m) => m.status === "ignore").length,
    brouillons: l.brouillons.map((b) => b.id),
    messages: l.messages.map((m) => m.id),
    signatures,
  };
}

/** Ce que l'écran garde d'un bilan possible (et renverra tel quel au moment du geste). */
export function repriseDe(b: Extract<Bilan, { ok: true }>): Reprise {
  return {
    decidedAt: b.decidedAt,
    brouillons: b.signatures.brouillons,
    messages: b.signatures.messages,
    lettres: b.lettres,
    offres: b.offres,
    lettresDeCote: b.lettresDeCote,
    offresDeCote: b.offresDeCote,
  };
}

/** Une annonce bien formée (valeurs venues du navigateur) ; null sinon. */
export function lireAnnonce(v: unknown): Annonce | null {
  const a = (v ?? {}) as Record<string, unknown>;
  const liste = (x: unknown) => (Array.isArray(x) && x.length <= 50 && x.every((s) => typeof s === "string" && s.length < 120) ? (x as string[]) : null);
  const brouillons = liste(a.brouillons);
  const messages = liste(a.messages);
  if (typeof a.decidedAt !== "string" || Number.isNaN(Date.parse(a.decidedAt)) || !brouillons || !messages) return null;
  return { decidedAt: a.decidedAt, brouillons, messages };
}

/** « 1 lettre en préparation et 3 lettres mises de côté seront supprimées » ; null s'il n'y a rien à supprimer. */
export function texteSuppression(r: Pick<Reprise, "lettres" | "offres" | "lettresDeCote" | "offresDeCote">): string | null {
  const nom = (n: number, un: string, plusieurs: string, etat: string) => (n > 0 ? `${n} ${n > 1 ? plusieurs : un} ${etat}` : null);
  const parties = [
    nom(r.lettres, "lettre", "lettres", "en préparation"),
    nom(r.lettresDeCote, "lettre", "lettres", r.lettresDeCote > 1 ? "mises de côté" : "mise de côté"),
    nom(r.offres, "offre", "offres", "en préparation"),
    nom(r.offresDeCote, "offre", "offres", r.offresDeCote > 1 ? "mises de côté" : "mise de côté"),
  ].filter((p): p is string => p !== null);
  if (parties.length === 0) return null;
  const n = r.lettres + r.lettresDeCote + r.offres + r.offresDeCote;
  const liste = parties.length === 1 ? parties[0] : `${parties.slice(0, -1).join(", ")} et ${parties[parties.length - 1]}`;
  return `${liste} ${n > 1 ? "seront supprimées" : "sera supprimée"}`;
}

/**
 * Les écritures, dans l'ordre : la décision d'abord (visée par son decided_at : si elle a changé, rien n'est touché), puis les
 * messages et les brouillons. Chaque suppression ne vise que les lignes annoncées, dans les statuts supprimables, et compte ce
 * qu'elle a supprimé : un compte différent (une lettre partie ou imprimée entre-temps) arrête tout. Dès qu'une étape échoue
 * ou compte faux, tout ce qu'on a tenté de supprimer est remis à partir des copies lues avant (sans écraser une ligne qui
 * existe encore : la remise se rejoue sans dommage, même quand la réponse d'une suppression s'est perdue). La base ne permet
 * pas une transaction depuis l'application : une fonction SQL est demandée (lot 11).
 */
export type Ecritures = {
  supprimerDecision: () => Promise<{ n: number; erreur: boolean }>;
  supprimerMessages: () => Promise<{ n: number; erreur: boolean }>;
  supprimerBrouillons: () => Promise<{ n: number; erreur: boolean }>;
  /** Remet les lignes de ces sortes (copies lues avant), sans écraser celles qui existent encore. */
  remettre: (quoi: { decision: boolean; messages: boolean; brouillons: boolean }) => Promise<{ erreur: boolean }>;
};

export type Issue = { ok: true } | { ok: false; message: string; moitie?: boolean };

const MOITIE = "La remise à trier a échoué en chemin : rechargez la page et vérifiez ce chantier.";

export async function appliquerReprise(e: Ecritures, attendus: { messages: number; brouillons: number }): Promise<Issue> {
  const echec = async (quoi: { decision: boolean; messages: boolean; brouillons: boolean }, message: string): Promise<Issue> => {
    const r = await e.remettre(quoi);
    return r.erreur ? { ok: false, message: MOITIE, moitie: true } : { ok: false, message };
  };
  const d = await e.supprimerDecision();
  // Réponse perdue : la décision a peut-être été supprimée ; elle est remise si elle manque.
  if (d.erreur) return echec({ decision: true, messages: false, brouillons: false }, "Rien n'a changé : réessayez.");
  if (d.n === 0) return { ok: false, message: RETRIE };
  const m = attendus.messages > 0 ? await e.supprimerMessages() : { n: 0, erreur: false };
  if (m.erreur) return echec({ decision: true, messages: true, brouillons: false }, "Rien n'a changé : réessayez.");
  if (m.n !== attendus.messages) return echec({ decision: true, messages: true, brouillons: false }, "Ce chantier a changé pendant l'opération : rien n'a été supprimé. Rechargez la page.");
  const b = attendus.brouillons > 0 ? await e.supprimerBrouillons() : { n: 0, erreur: false };
  if (b.erreur) return echec({ decision: true, messages: true, brouillons: true }, "Rien n'a changé : réessayez.");
  if (b.n !== attendus.brouillons) return echec({ decision: true, messages: true, brouillons: true }, "Ce chantier a changé pendant l'opération : rien n'a été supprimé. Rechargez la page.");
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

/** Colonnes d'une décision qu'un « Annuler » peut remettre telles quelles (copie lue avant la remise à trier). */
export const COLONNES_DECISION = [
  "project_id",
  "decision",
  "company_ids",
  "reason",
  "note",
  "snooze_until",
  "snooze_until_permit",
  "decided_by",
  "decided_at",
  "undo",
  "liasse",
  "liasse_regle",
] as const;

/** La décision à remettre (« Annuler »), réduite à ses colonnes connues et vérifiée ; null si elle ne vise pas ce chantier. */
export function decisionARemettre(v: unknown, projectId: string): Record<string, unknown> | null {
  if (!v || typeof v !== "object") return null;
  const d = v as Record<string, unknown>;
  if (d.project_id !== projectId || !["garder", "ecarter", "plus_tard"].includes(String(d.decision)) || typeof d.decided_at !== "string") return null;
  return Object.fromEntries(COLONNES_DECISION.filter((c) => c in d).map((c) => [c, d[c]]));
}

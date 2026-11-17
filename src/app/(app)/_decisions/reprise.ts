import { jourMois } from "@/chantiers/aujourdhui";
import { RAISONS_ECART } from "@/chantiers/chantiers";
import { ENVOI_EN_COURS, etatEnvoi } from "@/offers/texte-envoi";

// « Remettre à trier » (module pur) : la nouvelle interface et « Annuler la décision » de la fiche complète (pour tout le groupe,
// projets/[id]/triage-decision.tsx) passent par ce même chemin.
//
// Ce que fait le geste : la décision enregistrée (gardé, écarté, plus tard, mis de côté) est défaite, et les lettres et les
// offres jamais envoyées de ce chantier sont supprimées (sans elles, le rail le remet à trier ; avec elles, il le laisserait
// dans Gardé). Il est refusé, et l'écran ne le propose pas, dès que quelque chose est parti ou engagé : un envoi, un courrier
// imprimé pour la poste ou posté, un devis, une relance, une rédaction par l'IA en cours.
//
// Ce que l'écran a montré est exactement ce qui sera touché : il envoie la décision affichée (son decided_at, et la signature
// de chaque décision par entreprise : entreprise, geste, date), la portée lue par le serveur (pour : une entreprise, ou tout le
// groupe) et la signature de chaque lettre et offre annoncée (identifiant et date de dernière modification). Si le serveur relit
// autre chose (une décision prise entre-temps, une offre écrite par la rédaction du jour, une lettre modifiée dans un autre
// onglet), il refuse sans rien toucher, et la page se relit.
//
// Portée (lot 11, décision par entreprise) : avec une entreprise choisie, seules ses décisions et ses lettres sont défaites ;
// en « Toutes », celles de tout le groupe. Les décisions se défont par la base (tri_annuler_geste, geste par geste), et celle
// d'avant la v4.0 (pour tout le chantier) par l'ancien chemin, seulement en « Toutes ».

/** Ce que l'écran a montré, envoyé tel quel au serveur : la décision, la portée et les lettres et offres annoncées (signatures). */
export type Annonce = { decidedAt: string; decisions: string[]; pour: string | null; brouillons: string[]; messages: string[] };

/**
 * Ce que l'écran montre d'une remise à trier possible : l'annonce, ce qui sera supprimé (compté par sorte), et ce que la
 * décision défaite emporte avec elle (« La raison « Trop loin », la note et la date de report seront effacées »), ou null.
 */
export type Reprise = Annonce & { lettres: number; offres: number; lettresDeCote: number; offresDeCote: number; effaces: string | null };

export type DecisionReprise = {
  decided_at: string;
  decision: string;
  reason?: string | null;
  note?: string | null;
  snooze_until?: string | null;
  snooze_until_permit?: boolean | null;
};

export type LignesReprise = {
  /** La décision la plus récente de la portée (celle que l'écran dit). */
  decision: DecisionReprise | null;
  /** Signatures des décisions de la portée (decisionSignature) : une décision prise ou défaite entre-temps les change. */
  decisions?: string[];
  /** La portée lue : une entreprise, ou null pour tout le groupe. */
  pour?: string | null;
  /** Ce qui empêche de remettre à trier pour cette portée (une décision qui vaut aussi pour d'autres…), dit tel quel. */
  refusPortee?: string | null;
  /** send_error : la marque d'un envoi en suspens (« Envoi en cours ») se dit à part, jamais « déjà partie ». */
  /** depose_le : une offre déposée (lot 4) ne se supprime jamais. */
  brouillons: { id: string; kind: string; status: string; sent_at: string | null; updated_at: string; send_error?: string | null; channel?: string | null; depose_le?: string | null; outcome?: string | null; /** Le nom de l'entreprise (une offre déposée le dit). */ entreprise?: string | null }[];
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

/** Signature d'une décision du Tri : son entreprise (ou tout le chantier), son geste et sa date. */
export function decisionSignature(l: { company_id: string | null; geste: string; decided_at: string }) {
  return `${l.company_id ?? "chantier"}|${l.geste}|${new Date(l.decided_at).toISOString()}`;
}

export type Bilan =
  | {
      ok: true;
      decidedAt: string;
      decisions: string[];
      pour: string | null;
      lettres: number;
      offres: number;
      lettresDeCote: number;
      offresDeCote: number;
      effaces: string | null;
      /** Lignes à supprimer : identifiant et date de modification relue (une ligne retouchée depuis n'est pas supprimée). */
      brouillons: { id: string; updated_at: string }[];
      messages: { id: string; updated_at: string }[];
      signatures: { brouillons: string[]; messages: string[] };
    }
  | { ok: false; raison: "rien" | "retrie" | "change" | "refus"; message: string };

export const A_IMPRIMER = "Une lettre est imprimée pour la poste : marquez-la postée ou retirez-la du courrier avant de remettre ce chantier à trier.";
export const OFFRE_DEPOSEE = "l'offre de cette entreprise est déposée : retirez d'abord le dépôt.";
/**
 * « l'offre de MS Charpente est déposée : retirez d'abord le dépôt. » ; sans nom connu, OFFRE_DEPOSEE. resultatNote (gagnée,
 * perdue, ou un résultat de l'ancien suivi) : le dépôt ne se retire qu'après avoir effacé le résultat, la phrase le dit. En
 * minuscule : elle se lit derrière son préfixe (« Le chantier X n'a pas été remis à trier : l'offre de … »).
 */
export const offreDeposeeDe = (entreprise: string | null | undefined, resultatNote = false) =>
  resultatNote
    ? `l'offre ${entreprise?.trim() ? `de ${entreprise.trim()}` : "de cette entreprise"} est déposée et son résultat est noté : effacez d'abord le résultat, puis retirez le dépôt.`
    : entreprise?.trim() ? `l'offre de ${entreprise.trim()} est déposée : retirez d'abord le dépôt.` : OFFRE_DEPOSEE;
/** Une phrase de refus montrée seule (sans préfixe) : sa première lettre en majuscule (« l'offre de … » → « L'offre de … »). */
export const enPhrase = (texte: string) => (texte ? `${texte.charAt(0).toUpperCase()}${texte.slice(1)}` : texte);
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
  if (annonce !== null && (!memes(annonce.decisions, l.decisions ?? []) || (annonce.pour ?? null) !== (l.pour ?? null))) return { ok: false, raison: "retrie", message: RETRIE };
  if (l.refusPortee) return { ok: false, raison: "refus", message: l.refusPortee };
  // Une offre déposée de la portée : rien n'est supprimé, rien n'est défait.
  const deposee = l.brouillons.find((b) => b.depose_le);
  if (deposee) return { ok: false, raison: "refus", message: offreDeposeeDe(deposee.entreprise, Boolean(deposee.outcome && deposee.outcome !== "en_attente")) };
  // Un envoi seulement réservé (marque « Envoi en cours ») n'est pas « parti » : on dit ce qu'il en est.
  const suspendu = l.brouillons.find((b) => b.status === "envoye" && b.send_error === ENVOI_EN_COURS);
  if (suspendu) {
    return {
      ok: false,
      raison: "refus",
      message:
        etatEnvoi({ status: "envoye", send_error: ENVOI_EN_COURS, sent_at: suspendu.sent_at }) === "en_cours"
          ? "Un envoi est en cours : ce chantier ne peut pas être remis à trier pour l'instant."
          : "Envoi non confirmé : vérifiez la copie dans votre boîte (« Oui, il est parti » ou « Renvoyer ») ; ce chantier ne peut pas être remis à trier pour l'instant.",
    };
  }
  const parti = l.brouillons.some((b) => b.sent_at !== null || b.status === "envoye") || l.messages.some((m) => m.sent_at !== null || m.status === "envoye");
  if (parti) return { ok: false, raison: "refus", message: "Une lettre ou une offre est déjà partie : ce chantier ne peut plus être remis à trier." };
  // Un message commun « à imprimer », ou une lettre par la poste dans « Courrier à poster » (prête, par courrier) : même refus.
  if (l.messages.some((m) => m.status === "a_imprimer") || l.brouillons.some((b) => b.kind === "prise_de_contact" && b.channel === "courrier" && b.status === "pret")) {
    return { ok: false, raison: "refus", message: A_IMPRIMER };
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
    decisions: [...(l.decisions ?? [])],
    pour: l.pour ?? null,
    offres: offres.filter((b) => b.status !== "ignore").length,
    offresDeCote: offres.filter((b) => b.status === "ignore").length,
    lettres: lettres.filter((b) => b.status !== "ignore").length + l.messages.filter((m) => m.status !== "ignore").length,
    lettresDeCote: lettres.filter((b) => b.status === "ignore").length + l.messages.filter((m) => m.status === "ignore").length,
    effaces: texteEffacements(l.decision),
    brouillons: l.brouillons.map((b) => ({ id: b.id, updated_at: b.updated_at })),
    messages: l.messages.map((m) => ({ id: m.id, updated_at: m.updated_at })),
    signatures,
  };
}

/**
 * Ce que la décision défaite emporte, dit avant le geste : « La raison « Trop loin », la note et la date de report seront
 * effacées. » ; null quand il n'y a ni raison, ni note, ni report (le geste reste direct).
 */
export function texteEffacements(d: DecisionReprise): string | null {
  const parties: string[] = [];
  if (d.decision === "ecarter" && d.reason) {
    const raison = RAISONS_ECART[d.reason];
    parties.push(raison ? `la raison « ${raison} »` : "la raison");
  }
  if (d.note?.trim()) parties.push("la note");
  if (d.decision === "plus_tard") {
    const jour = d.snooze_until ? jourMois(d.snooze_until) : null;
    if (d.snooze_until_permit) parties.push("le retour prévu au permis délivré");
    else if (d.snooze_until) parties.push(jour ? `la date de report (le ${jour})` : "la date de report");
  }
  if (parties.length === 0) return null;
  const liste = parties.length === 1 ? parties[0] : `${parties.slice(0, -1).join(", ")} et ${parties[parties.length - 1]}`;
  const phrase = `${liste.charAt(0).toUpperCase()}${liste.slice(1)}`;
  // Accord : « sera effacée » (la raison, la note, la date), « sera effacé » (le retour), « seront effacés » dès qu'il y en a deux.
  const verbe = parties.length > 1 ? (parties.every((p) => p.startsWith("la ")) ? "seront effacées" : "seront effacés") : parties[0].startsWith("le ") ? "sera effacé" : "sera effacée";
  return `${phrase} ${verbe}.`;
}

/** Ce que l'écran garde d'un bilan possible (et renverra tel quel au moment du geste). */
export function repriseDe(b: Extract<Bilan, { ok: true }>): Reprise {
  return {
    decidedAt: b.decidedAt,
    decisions: b.decisions,
    pour: b.pour,
    brouillons: b.signatures.brouillons,
    messages: b.signatures.messages,
    lettres: b.lettres,
    offres: b.offres,
    lettresDeCote: b.lettresDeCote,
    offresDeCote: b.offresDeCote,
    effaces: b.effaces,
  };
}

/** Une annonce bien formée (valeurs venues du navigateur) ; null sinon. */
export function lireAnnonce(v: unknown): Annonce | null {
  const a = (v ?? {}) as Record<string, unknown>;
  const liste = (x: unknown) => (Array.isArray(x) && x.length <= 50 && x.every((s) => typeof s === "string" && s.length < 120) ? (x as string[]) : null);
  const brouillons = liste(a.brouillons);
  const messages = liste(a.messages);
  const decisions = liste(a.decisions ?? []);
  const pour = a.pour ?? null;
  if (typeof a.decidedAt !== "string" || Number.isNaN(Date.parse(a.decidedAt)) || !brouillons || !messages || !decisions) return null;
  if (pour !== null && (typeof pour !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pour))) return null;
  return { decidedAt: a.decidedAt, decisions, pour: pour === null ? null : pour.toLowerCase(), brouillons, messages };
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
 * Le texte de la confirmation d'une remise à trier : ce qui sera supprimé, ce que la décision emporte, et où va le chantier ;
 * null quand il n'y a rien à supprimer ni à effacer (le geste reste direct).
 */
export function texteConfirmation(r: Pick<Reprise, "lettres" | "offres" | "lettresDeCote" | "offresDeCote" | "effaces">): string | null {
  const suppression = texteSuppression(r);
  if (!suppression && !r.effaces) return null;
  return [suppression ? `${suppression}, définitivement.` : null, r.effaces, "On oublie la décision : le chantier revient à trier, sauf si son délai est passé."]
    .filter(Boolean)
    .join(" ");
}

/**
 * Les écritures, dans l'ordre : les brouillons, puis les messages (un message supprimé vide le contact_id des brouillons qui y
 * renvoient : on ne le supprime qu'une fois ses brouillons partis), puis les décisions en dernier (la base les défait geste par
 * geste, sans retour possible : si elle refuse, les lettres sont encore là pour être remises). Chaque suppression ne vise que les
 * lignes annoncées, à la date de modification relue, dans les statuts supprimables, et compte ce qu'elle a supprimé : un compte
 * différent (une lettre partie, imprimée ou retouchée entre-temps) arrête tout. Dès qu'une étape échoue ou compte faux, tout ce
 * qu'on a tenté de supprimer est remis à partir des copies lues avant, messages d'abord puis brouillons (sans écraser une ligne
 * encore là ; un brouillon resté en place retrouve le lien vers son message s'il l'a perdu) : la remise se rejoue sans dommage,
 * même quand la réponse d'une suppression s'est perdue. Une décision défaite en partie (plusieurs gestes, le second refusé) se
 * dit « à moitié » : il faut alors vérifier ce chantier.
 */
export type Ecritures = {
  supprimerBrouillons: () => Promise<{ n: number; erreur: boolean }>;
  supprimerMessages: () => Promise<{ n: number; erreur: boolean }>;
  /**
   * Défait les décisions de la portée ; n : gestes défaits ; retrie : rien à défaire, quelqu'un a retrié entre-temps ; message :
   * le refus de la base dit en clair (55000 : une lettre partie, un message commun, un devis), à la place de « Rien n'a changé ».
   */
  defaireDecision: () => Promise<{ n: number; erreur: boolean; retrie?: boolean; message?: string }>;
  /** Remet les lignes de ces sortes (copies lues avant), sans écraser celles qui existent encore. */
  remettre: (quoi: { messages: boolean; brouillons: boolean }) => Promise<{ erreur: boolean }>;
};

export type Issue = { ok: true } | { ok: false; message: string; moitie?: boolean; etape?: "decision" | "brouillons" | "messages" };

const MOITIE = "La remise à trier a échoué en chemin : rechargez la page et vérifiez ce chantier.";
const CHANGE_EN_COURS = "Ce chantier a changé pendant l'opération : rien n'a été supprimé. Rechargez la page.";

export async function appliquerReprise(e: Ecritures, attendus: { messages: number; brouillons: number }): Promise<Issue> {
  const echec = async (etape: "decision" | "brouillons" | "messages", quoi: { messages: boolean; brouillons: boolean }, message: string, moitie = false): Promise<Issue> => {
    const r = quoi.messages || quoi.brouillons ? await e.remettre(quoi) : { erreur: false };
    return r.erreur || moitie ? { ok: false, message: MOITIE, moitie: true, etape } : { ok: false, message, etape };
  };
  const b = attendus.brouillons > 0 ? await e.supprimerBrouillons() : { n: 0, erreur: false };
  if (b.erreur) return echec("brouillons", { messages: false, brouillons: true }, "Rien n'a changé : réessayez.");
  if (b.n !== attendus.brouillons) return echec("brouillons", { messages: false, brouillons: true }, CHANGE_EN_COURS);
  const m = attendus.messages > 0 ? await e.supprimerMessages() : { n: 0, erreur: false };
  if (m.erreur) return echec("messages", { messages: true, brouillons: attendus.brouillons > 0 }, "Rien n'a changé : réessayez.");
  if (m.n !== attendus.messages) return echec("messages", { messages: true, brouillons: attendus.brouillons > 0 }, CHANGE_EN_COURS);
  const lettres = { messages: attendus.messages > 0, brouillons: attendus.brouillons > 0 };
  const d = await e.defaireDecision();
  if (d.retrie && d.n === 0) return echec("decision", lettres, RETRIE);
  if (d.erreur) return echec("decision", lettres, d.message ?? "Rien n'a changé : réessayez.", d.n > 0);
  if (d.n === 0) return echec("decision", lettres, RETRIE);
  return { ok: true };
}


/** Où le chantier est maintenant, après une remise à trier, dit en clair d'après la liste relue sur le serveur. */
export function texteApresReprise(nom: string, apres: { liste: string | null; relu: boolean }): string {
  if (!apres.relu) return `${nom} : la décision est défaite ; la page se relit pour montrer où il est.`;
  switch (apres.liste) {
    // « reserve » et « en_bloc » n'existent plus (lot 13 : tout est dans Nouveau, trié par note).
    case "nouveau":
    case "reserve":
    case "en_bloc":
      return `${nom} : de nouveau à trier, dans Nouveau`;
    case "hors_metier":
      return `${nom} : remis à trier ; il est dans Chantiers › Lot d'une autre entreprise`;
    case "clos":
      return `Délai passé : ${nom} est rangé dans Chantiers › Fermés sans décision`;
    case "delai_passe":
      return `Délai manqué : ${nom} est rangé dans Chantiers › Délai manqué`;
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

/** Ce que « Annuler la décision » supprime pour une entreprise (ou, entreprise nulle, un message commun). */
export type SuppressionDe = { entreprise: string | null; lettres: number; offres: number; deCote: number };

/**
 * Ce qui sera supprimé, entreprise par entreprise (module pur) : les brouillons annoncés (identifiants du bilan) lus avec leur
 * entreprise, et les messages communs à part. Une entreprise sans rien à supprimer n'y est pas.
 */
export function suppressionsParEntreprise(
  annonces: { brouillons: readonly string[]; messages: readonly string[] },
  brouillons: readonly { id: string; company_id: string; kind: string; status: string }[],
): SuppressionDe[] {
  const ids = new Set(annonces.brouillons.map((s) => s.split("|")[0]));
  const par = new Map<string, SuppressionDe>();
  for (const b of brouillons) {
    if (!ids.has(b.id)) continue;
    const e = par.get(b.company_id) ?? { entreprise: b.company_id, lettres: 0, offres: 0, deCote: 0 };
    if (b.status === "ignore") e.deCote++;
    else if (b.kind === "offre") e.offres++;
    else e.lettres++;
    par.set(b.company_id, e);
  }
  const sortie = [...par.values()];
  if (annonces.messages.length > 0) sortie.push({ entreprise: null, lettres: annonces.messages.length, offres: 0, deCote: 0 });
  return sortie;
}

/**
 * « Seront supprimées : la lettre en préparation de FS Plâtrerie ; l'offre en préparation et 1 lettre mise de côté de FS
 * Carrelage ; le message commun. » ; null s'il n'y a rien.
 */
export function texteSuppressionsParEntreprise(liste: readonly SuppressionDe[], nom: (companyId: string) => string): string | null {
  const morceaux = liste.flatMap((s) => {
    if (s.entreprise === null) return [s.lettres > 1 ? `les ${s.lettres} messages communs` : "le message commun"];
    const parties = [
      s.lettres > 0 ? (s.lettres > 1 ? `${s.lettres} lettres en préparation` : "la lettre en préparation") : null,
      s.offres > 0 ? (s.offres > 1 ? `${s.offres} offres en préparation` : "l'offre en préparation") : null,
      s.deCote > 0 ? (s.deCote > 1 ? `${s.deCote} lettres mises de côté` : "1 lettre mise de côté") : null,
    ].filter((p): p is string => p !== null);
    if (parties.length === 0) return [];
    const quoi = parties.length === 1 ? parties[0] : `${parties.slice(0, -1).join(", ")} et ${parties[parties.length - 1]}`;
    return [`${quoi} de ${nom(s.entreprise)}`];
  });
  if (morceaux.length === 0) return null;
  return `Seront supprimés : ${morceaux.join(" ; ")}.`;
}

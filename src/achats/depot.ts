import type { Entree, MiseDeCote } from "./lecture-facture";

// Déposer des factures (lot « prix-achat ») : la partie pure du dépôt. Ce que porte une tâche de lecture (une par fichier, type
// « achats » dans jobs), ce qu'elle rend, comment choisir entre deux lectures, et ce que l'écran en dit. Aucun import de
// Next ni du réseau : chargé par la tâche de fond (src/achats/tache.ts) comme par l'écran.
//
// Le nom d'origine du fichier (souvent un nom de chantier ou de client) ne va jamais dans la base des prix : il vit dans la
// tâche (sa charge et son résultat), le temps de la lecture et de la journée, puis le ménage du matin l'efface
// (effacerNomsDesFichiers, src/achats/tache.ts).

/** Le seau privé des fichiers déposés (migration 20261128100000). */
export const SEAU_ACHATS = "achats";

/** Les formats que l'IA sait lire, et leur extension dans le seau. */
export const EXTENSION_DU_TYPE = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
export type TypeLu = keyof typeof EXTENSION_DU_TYPE;
export type ExtensionLue = (typeof EXTENSION_DU_TYPE)[TypeLu];
export const TYPE_DE_L_EXTENSION: Record<ExtensionLue, TypeLu> = { pdf: "application/pdf", jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

/** Un fichier envoyé à l'IA : 20 Mo au plus (la limite du seau) ; une photo, 5 Mo au plus (réduite avant dans le navigateur). */
export const FICHIER_MAX_OCTETS = 20 * 1024 * 1024;
export const PHOTO_MAX_OCTETS = 5 * 1024 * 1024;
/** Fichiers d'un seul dépôt, au plus. */
export const DEPOT_MAX_FICHIERS = 40;
/** Lectures à la fois, au plus, pour tout le groupe (le petit serveur, le service d'IA). */
export const LECTURES_A_LA_FOIS = 4;
/** Une lecture « en cours » depuis plus longtemps ne l'est plus : sa tâche a été coupée. */
export const LECTURE_BLOQUEE_MS = 15 * 60_000;
/** Une lecture « en file » depuis plus longtemps n'a pas été déclenchée : elle peut se relancer. */
export const LECTURE_EN_ATTENTE_MS = 5 * 60_000;
/** Une chaîne de lectures (une fonction de fond qui prend les suivantes) s'arrête de prendre passé ce temps. */
export const CHAINE_MAX_MS = 8 * 60_000;
/**
 * Un appel à l'IA est coupé passé ce temps (une lecture d'ordinaire en prend moins d'une minute) : une lecture prise juste
 * avant la fin de la chaîne (deux appels au plus) finit encore avant les 15 minutes de la fonction de fond.
 */
export const LECTURE_IA_MAX_MS = 3 * 60_000;
/** Fichiers lus par jour, au plus, pour toute l'équipe : au-delà, rien n'est payé et l'écran le dit. */
export const LECTURES_PAR_JOUR = 200;
/** Minuit, aujourd'hui à Zurich, en heure universelle (le début du plafond du jour). */
export function debutDuJourAZurich(maintenant = new Date()): string {
  const parties = (d: Date) =>
    Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zurich", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
        .formatToParts(d)
        .map((p) => [p.type, p.value]),
    );
  const p = parties(maintenant);
  const jour = `${p.year}-${p.month}-${p.day}`;
  // Le décalage de Zurich ce jour-là (+1 h ou +2 h), lu à midi (aucun changement d'heure ne tombe à midi).
  const heure = Number(parties(new Date(`${jour}T12:00:00Z`)).hour);
  return new Date(Date.parse(`${jour}T00:00:00Z`) - (heure - 12) * 3600_000).toISOString();
}
export const PLAFOND_DU_JOUR =`Plus de ${LECTURES_PAR_JOUR} factures lues aujourd'hui pour toute l'équipe : la suite pourra être déposée demain. Rien n'est payé au-delà.`;

const MD5 = /^[0-9a-f]{32}$/;

/** Ce que porte la tâche : l'empreinte, l'extension, et le nom d'origine (pour l'écran, le temps de la lecture). */
export type ChargeAchat = { md5: string; ext: ExtensionLue; nom: string };

/** Le nom d'origine, court et sans chemin : ce que l'écran montre. */
export function nomMontre(nom: unknown): string {
  const n = String(nom ?? "").replace(/^.*[\\/]/, "").replace(/\s+/g, " ").trim();
  return (n.length > 120 ? `${n.slice(0, 119)}…` : n) || "Fichier sans nom";
}

/** La charge d'une tâche lue et vérifiée ; null si elle est illisible (la tâche ne lit alors rien). */
export function chargeLue(v: unknown): ChargeAchat | null {
  if (!v || typeof v !== "object") return null;
  const c = v as Record<string, unknown>;
  const md5 = String(c.md5 ?? "").toLowerCase();
  const ext = String(c.ext ?? "") as ExtensionLue;
  if (!MD5.test(md5) || !(ext in TYPE_DE_L_EXTENSION)) return null;
  return { md5, ext, nom: nomMontre(c.nom) };
}

/** Le chemin du fichier dans le seau : « <md5>.<extension> », rien d'autre (règles du seau). */
export const cheminDuFichier = (c: Pick<ChargeAchat, "md5" | "ext">) => `${c.md5}.${c.ext}`;

// ---------------------------------------------------------------------------------------------------------------------------
// Deux lectures : la meilleure.

export type Lecture = { entree: Entree | { erreur: string }; modele: string };

/**
 * Faut-il une seconde lecture (par un modèle plus fort) ? Quand le document n'est pas rendu juste : rien de lisible, « pas un
 * achat », un total différent ou absent, des lignes mises de côté.
 */
export function aRelire(e: Entree | { erreur: string }): boolean {
  if ("erreur" in e) return true;
  return e.document.type_document === "autre" || e.verdict !== "juste" || e.misesDeCote.length > 0;
}

/** Le rang d'une lecture : illisible, pas un achat, non lu, total différent, lignes de côté, juste. */
function rang(e: Entree | { erreur: string }): number {
  if ("erreur" in e) return 0;
  if (e.document.type_document === "autre") return 1;
  if (e.verdict === "non lu") return 2;
  if (e.verdict === "écart") return 3;
  return e.misesDeCote.length > 0 ? 4 : 5;
}

/**
 * La meilleure de deux lectures, toutes deux contrôlées par le code (aucune n'est crue sur parole) : le meilleur rang, puis
 * le moins de lignes mises de côté, puis le plus de lignes lues ; à égalité, la première. Une lecture « pas un achat » ne
 * l'emporte jamais sur un document lu juste (un modèle s'est trompé de sens) ; une facture de vente du groupe est classée
 * par le code lui-même (fabriquerEntree), quelle que soit la lecture.
 */
export function meilleureLecture(a: Lecture, b: Lecture | null): Lecture {
  if (!b) return a;
  const ra = rang(a.entree);
  const rb = rang(b.entree);
  if (ra !== rb) return rb > ra ? b : a;
  if ("erreur" in a.entree || "erreur" in b.entree) return a;
  const da = a.entree.misesDeCote.length;
  const db = b.entree.misesDeCote.length;
  if (da !== db) return db < da ? b : a;
  return b.entree.lignes.length > a.entree.lignes.length ? b : a;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Ce que rend une tâche.

/** Ce qui identifie un document dans les phrases de l'écran. */
export type DocumentRendu = {
  documentId: string;
  fournisseur: string;
  type: string;
  numero: string | null;
  monnaie: string;
  total: number | null;
};

export type IssueAchat =
  /** Lue, total juste : les prix sont entrés. */
  | ({ issue: "lue"; lignes: number } & DocumentRendu)
  /** Total différent : rien n'est entré tant que le patron n'a pas choisi. */
  | ({ issue: "ecart"; lignes: number; somme: number; ecart: number } & DocumentRendu)
  /**
   * Des lignes mises de côté : `compte` vrai, les autres sont entrées (les lignes de côté expliquent l'écart) ; faux, rien
   * n'est entré tant que le patron n'a pas choisi.
   */
  | ({ issue: "de_cote"; lignes: number; deCote: number; compte: boolean } & DocumentRendu)
  /** Ni total ni ligne lisible : le document est gardé, à regarder. */
  | ({ issue: "non_lu" } & DocumentRendu)
  /** Lu juste par une lecture, mais l'autre y voit autre chose qu'un achat : rien n'est entré, à regarder. */
  | ({ issue: "doute"; pourquoi: string } & DocumentRendu)
  /** Déjà là (même fichier, même contenu, ou même numéro de facture) : rien n'est fait. */
  | { issue: "deja"; documentId: string | null; deposeLe: string | null; fournisseur?: string; type?: string; numero?: string | null }
  /** Pas un document d'achat (bon de livraison sans prix, facture de vente, note d'honoraires…) : rien n'est entré. */
  | { issue: "pas_facture"; pourquoi: string }
  /** Illisible : rien n'a pu être lu (photo floue, page vide). */
  | { issue: "illisible"; pourquoi: string };

/** Une lecture payée de l'IA, telle qu'elle a répondu. */
export type LecturePayee = { brut: unknown; modele: string; cout_usd: number };

/**
 * Les lectures gardées dans la tâche, chacune dès qu'elle est payée (la première avant d'appeler la seconde) : une tâche
 * relancée, ou une fonction coupée entre les deux, les reprend sans payer une seconde fois. `seconde` null : la seconde
 * lecture a échoué (la première reste).
 */
export type LectureGardee = { md5: string; premiere: LecturePayee; seconde?: LecturePayee | null };

/** Ce que les lectures gardées donnent : la lecture retenue, le coût total, et le doute quand les deux ne s'accordent pas. */
export type Retenue = { brut: unknown; modele: string; cout_usd: number; lectures: number; doute: string | null };

export type ResultatAchat = IssueAchat & { nom: string; cout_usd?: number; modeles?: string[] };

/** Le document rendu par une entrée (et l'identifiant donné par la base). */
export function documentRendu(e: Entree, documentId: string): DocumentRendu {
  return {
    documentId,
    fournisseur: e.document.fournisseur,
    type: e.document.type_document,
    numero: e.document.numero_document ?? null,
    monnaie: e.document.monnaie,
    total: e.document.total_ht_imprime ?? null,
  };
}

/** L'issue d'un document enregistré (action « cree » ou « remplace ») : selon le verdict de la base et les lignes de côté. */
export function issueEnregistree(
  e: Entree,
  rendu: { id: string; verdict: string; ecart: number | null; somme: number; compte?: boolean },
  deCote: readonly MiseDeCote[],
  doute: string | null = null,
): IssueAchat {
  const doc = documentRendu(e, rendu.id);
  if (doute && rendu.compte !== true) return { issue: "doute", pourquoi: doute, ...doc };
  if (deCote.length > 0) return { issue: "de_cote", lignes: e.lignes.length, deCote: deCote.length, compte: rendu.compte === true, ...doc };
  if (rendu.verdict === "juste") return { issue: "lue", lignes: e.lignes.length, ...doc };
  if (rendu.verdict === "écart") return { issue: "ecart", lignes: e.lignes.length, somme: rendu.somme, ecart: rendu.ecart ?? 0, ...doc };
  return { issue: "non_lu", ...doc };
}

/** Le résultat d'une tâche lu dans la base (forme sûre) ; null s'il n'y en a pas encore. */
export function resultatLu(v: unknown): ResultatAchat | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  if (typeof r.issue !== "string" || !["lue", "ecart", "de_cote", "non_lu", "doute", "deja", "pas_facture", "illisible"].includes(r.issue)) return null;
  return { ...(r as unknown as ResultatAchat), nom: nomMontre(r.nom) };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Les refus de la base, en mots.

/**
 * La phrase d'un refus de prix_achat_enregistrer (ou d'une autre écriture des prix d'achat). Les contrôles de la base sont
 * ceux du code (lecture-facture.ts) : un refus ne devrait jamais arriver ; s'il arrive, rien n'est écrit et la lecture peut
 * se relancer.
 */
export function refusDeLaBase(e: { code?: string | null; message?: string | null }): string {
  const m = e.message ?? "";
  if (e.code === "23505") return "Cette facture porte le numéro d'une autre facture du même fournisseur, déjà enregistrée : retirez l'une des deux d'abord. Rien n'est entré.";
  if (e.code === "42501") return "Réservé à l'équipe.";
  if (e.code === "22023") {
    if (/prix pour|prix net par unité/i.test(m)) return "Une ligne a un prix « pour 100 » (ou 1000) qui ne tombe pas juste : la base a refusé la lecture, rien n'est entré.";
    if (/rabais/i.test(m)) return "Une ligne porte un rabais positif : la base a refusé la lecture, rien n'est entré.";
    if (/majoration/i.test(m)) return "Une ligne porte une majoration négative : la base a refusé la lecture, rien n'est entré.";
    if (/lignes_non_lues/i.test(m)) return "Le nombre de lignes mises de côté a été refusé par la base : rien n'est entré.";
    if (/quantité × prix/i.test(m)) return "Une ligne ne tombe pas juste (quantité × prix ≠ montant) : la base a refusé la lecture, rien n'est entré.";
  }
  return `La base a refusé la lecture : ${m.slice(0, 200) || "raison inconnue"}. Rien n'est entré.`;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Ce que l'écran dit d'une lecture.

export type TacheLue = { id: string; status: string; created_at: string; started_at: string | null; error: string | null; nom: string; resultat: ResultatAchat | null };

export type EtatDeLaLecture = "file" | "lit" | "lue" | "echec" | "interrompue" | "attente";

/** Où en est une lecture (module pur ; `maintenant` pour les tests). */
export function etatDeLaLecture(t: Pick<TacheLue, "status" | "created_at" | "started_at">, maintenant = Date.now()): EtatDeLaLecture {
  if (t.status === "done") return "lue";
  if (t.status === "error") return "echec";
  if (t.status === "running") return maintenant - Date.parse(t.started_at ?? t.created_at) > LECTURE_BLOQUEE_MS ? "interrompue" : "lit";
  return maintenant - Date.parse(t.created_at) > LECTURE_EN_ATTENTE_MS ? "attente" : "file";
}

export const MOT_DE_L_ETAT: Record<EtatDeLaLecture, string> = {
  file: "En file",
  lit: "Se lit…",
  lue: "Lue",
  echec: "Pas lue",
  interrompue: "Interrompue",
  attente: "En attente",
};

/** Le document en mots : « Gétaz-Miauton, facture 28679404 ». */
export function nomDuDocumentRendu(d: Pick<DocumentRendu, "fournisseur" | "type" | "numero">, court: (n: string) => string = (n) => n): string {
  const type = d.type === "confirmation de commande" ? "confirmation de commande" : d.type;
  return `${court(d.fournisseur)}, ${type}${d.numero ? ` ${d.numero}` : ""}`;
}

/** Ce qui reste à faire : une lecture qui attend un geste (relancer), ou un document à regarder. */
export const attendUnGeste = (e: EtatDeLaLecture) => e === "echec" || e === "interrompue" || e === "attente";

/** Le titre et la phrase d'un résultat sans geste à faire (« Le reste »). */
export function phraseDuResultat(r: ResultatAchat, dateCourte: (iso: string) => string): { titre: string; detail: string } | null {
  switch (r.issue) {
    case "lue":
      return { titre: "Lue, total juste", detail: r.lignes === 1 ? "1 ligne lue, son prix est entré." : `${r.lignes} lignes lues, leurs prix sont entrés.` };
    case "deja":
      return { titre: "Déjà connue", detail: r.deposeLe ? `Cette facture est déjà là, déposée ${dateCourte(r.deposeLe)} : rien n'est fait.` : "Cette facture est déjà là : rien n'est fait." };
    case "pas_facture":
      return { titre: "Pas une facture", detail: `${r.pourquoi ? `${r.pourquoi.replace(/[.\s]+$/, "")}.` : "Ce n'est pas un document d'achat."} Rien n'est entré.` };
    case "illisible":
      return { titre: "Illisible", detail: "Rien n'a pu être lu : reprenez la photo à plat, à la lumière, ou déposez le PDF, puis déposez-le à nouveau." };
    default:
      return null;
  }
}

/** Une lecture finie depuis moins de 10 minutes reste dite « Lue » dans « Factures en lecture », tant qu'une autre se lit. */
export const LUE_RECEMMENT_MS = 10 * 60_000;

/**
 * Les lectures des dernières 24 heures, réparties pour la page : celles de « Factures en lecture » (en vol, et les finies
 * récentes tant qu'une autre se lit), celles qui attendent un geste (« À vous de voir » : relancer), et « Le reste » (finies,
 * sans geste à faire : lue et juste, déjà connue, pas une facture, illisible ; 12 au plus).
 */
export function repartirLesLectures(taches: readonly TacheLue[], maintenant = Date.now()): { recentes: TacheLue[]; echecs: TacheLue[]; reste: TacheLue[] } {
  const enVol = taches.filter((t) => (t.status === "queued" || t.status === "running") && !attendUnGeste(etatDeLaLecture(t, maintenant)));
  // Les finies du même dépôt seulement : créées au plus deux minutes avant la plus récente qui se lit (un dépôt crée toutes ses
  // lectures d'un coup) ; celles d'un dépôt d'avant ne reviennent pas.
  const seuil = Math.max(...enVol.map((t) => Date.parse(t.created_at))) - 2 * 60_000;
  const recentes =
    enVol.length > 0
      ? taches.filter((t) => enVol.includes(t) || (t.status === "done" && Date.parse(t.created_at) >= seuil && maintenant - Date.parse(t.created_at) < LUE_RECEMMENT_MS))
      : [];
  const echecs = taches.filter((t) => attendUnGeste(etatDeLaLecture(t, maintenant)));
  const reste = taches.filter((t) => t.status === "done" && t.resultat !== null && phraseDuResultat(t.resultat, () => "") !== null).slice(0, 12);
  return { recentes, echecs, reste };
}

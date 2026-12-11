import { EXTENSION_DU_TYPE, TYPE_DE_L_EXTENSION, nomMontre, type ExtensionLue } from "@/achats/depot";
import type { Json } from "@/lib/database.types";

// Déposer un devis à comparer (lot « devis reçus ») : la partie pure du dépôt et de la tâche de fond (type « devis_recu »).
// Aucun import de Next ni du réseau : chargé par la tâche (src/devis-recus/tache.ts) comme par les actions des écrans.
//
// Le fichier ne passe jamais par le serveur de l'application : le navigateur l'envoie lui-même dans le seau privé
// « devis-recus » (administrateurs seulement), sous « <md5>.<extension> », sans nom. Le nom d'origine ne vit que dans la tâche,
// le temps de la lecture : effacé dès que la tâche réussit, ou au ménage du matin après un échec (effacerNomsDesDevis).

/** Le seau privé des devis déposés (migration 20261214100000). */
export const SEAU_DEVIS_RECUS = "devis-recus";
export { EXTENSION_DU_TYPE, TYPE_DE_L_EXTENSION, nomMontre };

/** Un fichier : 20 Mo au plus (la limite du seau). */
export const FICHIER_MAX_OCTETS = 20 * 1024 * 1024;
/** Un appel à l'IA est coupé passé ce temps ; une lecture d'ordinaire en prend moins d'une demi-minute (essais du 11.12.2026). */
export const LECTURE_IA_MAX_MS = 3 * 60_000;
/** Une lecture « en cours » depuis plus longtemps ne l'est plus : sa tâche a été coupée. */
export const LECTURE_BLOQUEE_MS = 15 * 60_000;

export type Cible = "prix_poses" | "devis";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MD5 = /^[0-9a-f]{32}$/;

/**
 * Ce que porte une tâche « devis_recu » :
 *   « lire »       un fichier déposé, pour une entreprise du patron et une cible (ses prix posés, ou un de ses devis), et
 *                  éventuellement un chantier ;
 *   « rapprocher » une comparaison ouverte ou changée de cible, à rapprocher de ses postes (un appel payant).
 */
export type ChargeDevisRecu =
  | {
      sorte: "lire"; md5: string; ext: ExtensionLue; nom: string; companyId: string; cible: Cible; quoteId: string | null; projectId: string | null;
      /** L'architecte qui a remis le devis (dépôt venu de sa fiche) : relié au devis une fois lu. Absent des anciennes tâches. */
      architecteId?: string | null;
    }
  | { sorte: "rapprocher"; comparaisonId: string };

/** La charge d'une tâche lue et vérifiée ; null si elle est illisible (la tâche ne lit alors rien). */
export function chargeLue(v: unknown): ChargeDevisRecu | null {
  if (!v || typeof v !== "object") return null;
  const c = v as Record<string, unknown>;
  if (c.sorte === "rapprocher") return typeof c.comparaisonId === "string" && UUID.test(c.comparaisonId) ? { sorte: "rapprocher", comparaisonId: c.comparaisonId } : null;
  const md5 = String(c.md5 ?? "").toLowerCase();
  const ext = String(c.ext ?? "") as ExtensionLue;
  const cible = c.cible === "devis" ? "devis" : c.cible === "prix_poses" || c.cible === undefined ? "prix_poses" : null;
  const uuidOuNull = (x: unknown) => (x === null || x === undefined || x === "" ? null : typeof x === "string" && UUID.test(x) ? x : undefined);
  const quoteId = uuidOuNull(c.quoteId);
  const projectId = uuidOuNull(c.projectId);
  const architecteId = uuidOuNull(c.architecteId);
  if (!MD5.test(md5) || !(ext in TYPE_DE_L_EXTENSION) || !cible || typeof c.companyId !== "string" || !UUID.test(c.companyId)) return null;
  if (quoteId === undefined || projectId === undefined || architecteId === undefined || (cible === "devis") !== (quoteId !== null)) return null;
  return { sorte: "lire", md5, ext, nom: nomMontre(c.nom), companyId: c.companyId, cible, quoteId, projectId, ...(architecteId ? { architecteId } : {}) };
}

/**
 * Une tâche se relance-t-elle : en échec (un plafond atteint en est un), restée « en cours » (fonction coupée) ou « en file »
 * (fonction de fond pas déclenchée) depuis plus de LECTURE_BLOQUEE_MS. Sinon elle est vraiment en cours, ou finie.
 */
export function estRelancable(t: { status: string; created_at: string; started_at: string | null }, maintenant: number): boolean {
  if (t.status === "error") return true;
  if (t.status === "running") return maintenant - Date.parse(t.started_at ?? t.created_at) > LECTURE_BLOQUEE_MS;
  if (t.status === "queued") return maintenant - Date.parse(t.created_at) > LECTURE_BLOQUEE_MS;
  return false;
}

/** Le chemin du fichier dans le seau : « <md5>.<extension> », rien d'autre (règles du seau). */
export const cheminDuFichier = (c: { md5: string; ext: string }) => `${c.md5}.${c.ext}`;

// ---------------------------------------------------------------------------------------------------------------------------
// Ce que rend une tâche.

export type Rapprochement = { trouves: number; elements: number; peuSurs: number } | { refus: string };

export type ResultatDevisRecu = (
  | {
      issue: "lu";
      devisId: string;
      comparaisonId: string | null;
      /** Ni l'entreprise, ni la date, ni la nature (relecture du 11.12.2026) : la table jobs n'en garde rien ; le devisId suffit. */
      elements: number;
      totaux: "juste" | "écart" | "non lu";
      rapprochement: Rapprochement | null;
      lectures: number;
      tranches?: number;
    }
  | { issue: "deja"; devisId: string; comparaisonId: string | null; rapprochement: Rapprochement | null }
  | { issue: "pas_un_devis"; pourquoi: string }
  | { issue: "illisible"; pourquoi: string }
  /** Ancien résultat (avant le 11.12.2026) : un plafond atteint pendant une lecture est désormais un échec, relançable. */
  | { issue: "plafond"; message: string }
  | { issue: "rapproche"; comparaisonId: string; rapprochement: Rapprochement }
) & { nom?: string; cout_usd?: number };

/** Le résultat d'une tâche lu dans la base (forme sûre) ; null s'il n'y en a pas encore. */
export function resultatLu(v: unknown): ResultatDevisRecu | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  if (typeof r.issue !== "string" || !["lu", "deja", "pas_un_devis", "illisible", "plafond", "rapproche"].includes(r.issue)) return null;
  return { ...(r as unknown as ResultatDevisRecu), ...(typeof r.nom === "string" ? { nom: nomMontre(r.nom) } : {}) };
}

/** Le titre et la phrase d'un résultat, pour l'écran. */
export function phraseDuResultat(r: ResultatDevisRecu): { titre: string; detail: string } {
  switch (r.issue) {
    case "lu": {
      const rap = r.rapprochement && "trouves" in r.rapprochement ? ` ${r.rapprochement.trouves} sur ${r.rapprochement.elements} rapprochés de vos prix.` : r.rapprochement ? ` Rapprochement : ${r.rapprochement.refus}` : "";
      const tot = r.totaux === "juste" ? "les totaux tombent juste" : r.totaux === "écart" ? "un total ne tombe pas juste" : "pas de total pour contrôler";
      return { titre: "Lu", detail: `${r.elements === 1 ? "1 ligne lue" : `${r.elements} lignes lues`}, ${tot}.${rap}` };
    }
    case "deja":
      return { titre: "Déjà là", detail: "Ce devis a déjà été déposé : sa comparaison est ouverte, rien n'est relu ni payé." };
    case "pas_un_devis":
      return { titre: "Pas un devis", detail: `${r.pourquoi} Rien n'est gardé.` };
    case "illisible":
      return { titre: "Illisible", detail: `${r.pourquoi} Reprenez la photo à plat, à la lumière, ou déposez le PDF.` };
    case "plafond":
      return { titre: "Plafond atteint", detail: r.message };
    case "rapproche":
      return { titre: "Rapproché", detail: "trouves" in r.rapprochement ? `${r.rapprochement.trouves} lignes sur ${r.rapprochement.elements} rapprochées de vos prix.` : r.rapprochement.refus };
  }
}

/** Une lecture payée de l'IA, telle qu'elle a répondu (gardée dans la tâche : une relance ne la repaie pas). */
export type LecturePayee = { brut: unknown; modele: string; cout_usd: number; coupee?: boolean; /** La dépense du plafond (à relier au devis lu). */ depense?: string };

/** Les lectures gardées dans la tâche, dès qu'elles sont payées. */
export type LecturesGardees = { md5: string; premiere?: LecturePayee; seconde?: LecturePayee | null; tranches?: LecturePayee[] };

/** La phrase d'un plafond atteint pendant une lecture (la tâche échoue, et se relance sans repayer ce qui est déjà lu). */
export const PLAFOND_ATTEINT_LECTURE = "Le plafond du mois est atteint : montez-le dans les Réglages, puis relancez la lecture.";

/**
 * Ce que garde une tâche RÉUSSIE (relecture du 11.12.2026 : la table jobs ne garde rien du devis) : ni le nom d'origine du
 * fichier, ni les lectures brutes de l'IA (le devis entier, avant le filet des personnes). Les phrases (`pourquoi`) sont des
 * phrases fixes de l'application : elles restent, le temps que l'écran les montre ; le ménage du matin les retire.
 */
export function sansDonneesApresReussite(payload: unknown, result: unknown): { payload: Record<string, unknown>; result: unknown } {
  const p = sansDonneesDuDevis(payload, null).payload;
  const r = result && typeof result === "object" && !Array.isArray(result) ? { ...(result as Record<string, unknown>) } : result;
  if (r && typeof r === "object") for (const k of ["nom", "lectures", "entreprise", "date", "nature"]) delete (r as Record<string, unknown>)[k];
  return { payload: p, result: r };
}

/**
 * Ce que garde une tâche EN ÉCHEC : les lectures déjà payées (une relance les reprend sans repayer) et le nom d'origine dans
 * la charge (l'écran dit quel fichier relancer), jusqu'au ménage du matin ; rien d'autre dans le résultat.
 */
export function resultatApresEchec(result: unknown): Json | null {
  const l = (result as { lectures?: unknown } | null)?.lectures;
  return l && typeof l === "object" ? ({ lectures: l } as Json) : null;
}

/** Une phrase d'échec sûre : jamais plus de 300 caractères, jamais les détails d'une ligne refusée par la base. */
export function phraseDEchec(message: string): string {
  return message.split(/Failing row|DETAIL:|La ligne en échec/i)[0].trim().slice(0, 300) || "La lecture a échoué : relancez-la.";
}

/** Ce qu'une tâche finie depuis plus d'un jour ne garde pas : le nom d'origine et les lectures brutes (le texte du devis). */
export function sansDonneesDuDevis(payload: unknown, result: unknown): { payload: Record<string, unknown>; result: unknown } {
  const sans = (v: unknown, cles: string[]) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return v;
    const copie = { ...(v as Record<string, unknown>) };
    for (const k of cles) delete copie[k];
    return copie;
  };
  return { payload: (sans(payload, ["nom"]) ?? {}) as Record<string, unknown>, result: sans(result, ["nom", "lectures", "pourquoi"]) };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Les refus de la base, en mots.

/** La phrase d'un refus d'une fonction de la base des devis à comparer. */
export function refusDeLaBase(e: { code?: string | null; message?: string | null }): string {
  const m = e.message ?? "";
  if (e.code === "42501") return "Réservé aux administrateurs.";
  if (e.code === "P0002") return /chantier/i.test(m) ? "Chantier introuvable." : /architecte/i.test(m) ? "Architecte introuvable." : /comparaison/i.test(m) ? "Comparaison introuvable : rechargez la page." : "Introuvable : rechargez la page.";
  if (e.code === "PGRST202" || e.code === "42883") return "La base n'a pas encore ce geste : il arrive avec la prochaine mise à jour.";
  if (e.code === "YZ503") return "La base est occupée : réessayez dans un instant.";
  if (e.code === "55000") return "Votre devis a été effacé : cette comparaison se lit seulement.";
  if (e.code === "22023") return `La base a refusé : ${m.slice(0, 200)}`;
  return `La base a refusé : ${m.slice(0, 200) || "raison inconnue"}.`;
}

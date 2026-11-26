import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { supprimerDuStockage } from "@/lib/stockage";
import { acheteursDuGroupe } from "./acheteurs";
import {
  CHAINE_MAX_MS,
  LECTURE_BLOQUEE_MS,
  LECTURE_EN_ATTENTE_MS,
  LECTURES_A_LA_FOIS,
  SEAU_ACHATS,
  TYPE_DE_L_EXTENSION,
  aRelire,
  chargeLue,
  cheminDuFichier,
  issueEnregistree,
  meilleureLecture,
  refusDeLaBase,
  type ChargeAchat,
  type IssueAchat,
  type Lecture,
  type LectureGardee,
  type ResultatAchat,
} from "./depot";
import { doublureAchatsDemandee, lireParLaDoublure } from "./doublure";
import { coutUsd, fabriquerEntree, lireReponseIA, type Entree } from "./lecture-facture";
import { FACTURE_MODEL, lireFactureIA, type Effort } from "./lecture-facture-ia";

// La tâche de lecture d'une facture déposée (type « achats » dans jobs, une par fichier ; lancée par src/jobs/run.ts). Aucun
// import de Next (src/jobs/fonctions-sans-next.test.ts) : elle tourne dans la fonction de fond.
//
//   1. Déjà là (un document a cette empreinte) : rien n'est lu, rien n'est payé, « Déjà connue ».
//   2. Le fichier est lu dans le seau privé (clé de service), son empreinte revérifiée.
//   3. Première lecture par FACTURE_MODEL (Haiku 5.5, effort « low ») ; si le document n'est pas rendu juste (aRelire), une
//      seconde par FACTURE_MODEL_RELECTURE (Sonnet 5.5) ; la meilleure des deux est gardée (toutes deux contrôlées par le code).
//      Dès qu'elle est payée, la lecture est gardée dans la tâche (result.lecture) : relancée, la tâche la reprend sans payer.
//   4. « Pas un achat » ou illisible : rien n'est écrit, le fichier est retiré du seau.
//   5. prix_achat_enregistrer (la seule porte) ; « double » : le fichier est retiré du seau (le document déjà là garde le sien).
// Un refus de la base ou une panne de l'IA lève une phrase lisible : la tâche passe en échec, le fichier reste, elle se relance.

type Admin = SupabaseClient<Database>;

/** La seconde lecture, quand la première ne rend pas le document juste. */
export const MODELE_RELECTURE = process.env.FACTURE_MODEL_RELECTURE || "claude-sonnet-5-5";
const EFFORT_PREMIERE: Effort = "low";
const EFFORT_RELECTURE: Effort = "medium";

export type Lecteur = typeof lireFactureIA;

export type DependancesAchat = {
  /** Le lecteur (les tests : une fausse IA ; en développement, la doublure si elle est demandée). */
  lire?: Lecteur;
  /** Les noms des entreprises de l'application (sinon lus dans companies). */
  entreprises?: string[];
};

/** Une erreur du service d'IA, en mots : jamais de code à l'écran. */
export function phraseDeLIA(e: unknown): string {
  const m = (e as { message?: string })?.message ?? "";
  const status = (e as { status?: number })?.status;
  if (/credit balance/i.test(m)) return "Service d'IA indisponible (crédit épuisé) : prévenez l'administrateur, puis relancez la lecture.";
  if (status === 413 || (status === 400 && /pdf|document|image|page|file|size/i.test(m))) {
    return "Fichier refusé par le service d'IA (trop lourd, protégé ou illisible) : exportez-le à nouveau en PDF, ou reprenez la photo, puis déposez-le.";
  }
  if (e instanceof Anthropic.APIError || status) return "Le service d'IA n'a pas répondu : relancez la lecture.";
  return m.startsWith("Doublure") ? m : "La lecture n'a pas pu se faire : relancez-la.";
}

/** Le lecteur de la tâche : la doublure en développement si elle est demandée (et permise), sinon l'IA. */
function lecteurParDefaut(): Lecteur {
  const d = doublureAchatsDemandee();
  if (d && "fichier" in d) return lireParLaDoublure(d.fichier);
  if (d && "refus" in d) console.error("Doublure de l'IA des factures refusée :", d.refus);
  return lireFactureIA;
}

async function acheteurs(admin: Admin, deps: DependancesAchat): Promise<string[]> {
  if (deps.entreprises) return acheteursDuGroupe(deps.entreprises);
  const { data, error } = await admin.from("companies").select("name");
  // Sans la liste, une facture de vente du groupe ne serait pas reconnue par le nom : on ne lit pas à l'aveugle.
  if (error || !data) throw new Error("La liste des entreprises n'a pas pu être lue : relancez la lecture.");
  return acheteursDuGroupe(data.map((c) => c.name));
}

const coutDe = (modele: string, usage: Parameters<typeof coutUsd>[1]) => coutUsd(modele, usage) ?? 0;

/** Une lecture contrôlée : la réponse brute de l'IA → l'entrée de la base (ou l'erreur), avec le garde-fou des ventes. */
export function entreeDe(brut: unknown, c: ChargeAchat, noms: readonly string[]): Entree | { erreur: string } {
  if (brut === null || brut === undefined) return { erreur: "rien n'a pu être lu" };
  const lecture = lireReponseIA(brut);
  if ("erreur" in lecture) return lecture;
  return fabriquerEntree(lecture, { empreinte: c.md5, chemin: cheminDuFichier(c) }, { acheteurs: noms });
}

async function lireLeFichier(admin: Admin, c: ChargeAchat): Promise<Uint8Array> {
  const { data, error } = await admin.storage.from(SEAU_ACHATS).download(cheminDuFichier(c));
  if (error || !data) throw new Error("Le fichier déposé n'est plus là : déposez-le à nouveau.");
  const octets = new Uint8Array(await data.arrayBuffer());
  if (createHash("md5").update(octets).digest("hex") !== c.md5) throw new Error("Le fichier déposé ne correspond pas à son empreinte : déposez-le à nouveau.");
  return octets;
}

/** La lecture payée (une ou deux), gardée dans la tâche avant toute écriture. */
async function lireEtGarder(admin: Admin, jobId: string, c: ChargeAchat, noms: string[], lire: Lecteur): Promise<LectureGardee> {
  const fichier = { mediaType: TYPE_DE_L_EXTENSION[c.ext], data: await lireLeFichier(admin, c) };
  let premiere;
  try {
    premiere = await lire({ modele: FACTURE_MODEL, fichier, acheteurs: noms, effort: EFFORT_PREMIERE });
  } catch (e) {
    throw new Error(phraseDeLIA(e));
  }
  let cout = coutDe(premiere.model, premiere.usage);
  let choisie: Lecture & { brut: unknown } = { entree: entreeDe(premiere.brut, c, noms), modele: premiere.model, brut: premiere.brut };
  let lectures = 1;
  if (aRelire(choisie.entree)) {
    try {
      const seconde = await lire({ modele: MODELE_RELECTURE, fichier, acheteurs: noms, effort: EFFORT_RELECTURE });
      cout += coutDe(seconde.model, seconde.usage);
      lectures = 2;
      const candidate = { entree: entreeDe(seconde.brut, c, noms), modele: seconde.model, brut: seconde.brut };
      if (meilleureLecture(choisie, candidate) === candidate) choisie = candidate;
    } catch (e) {
      // La seconde lecture a échoué : la première, contrôlée, reste (on ne relance pas, rien n'est payé deux fois).
      console.error("Lecture d'une facture : seconde lecture impossible", phraseDeLIA(e));
    }
  }
  const gardee: LectureGardee = { md5: c.md5, brut: choisie.brut, modele: choisie.modele, cout_usd: Math.round(cout * 1e6) / 1e6, lectures };
  // Gardée dans la tâche, encore « en cours » : une relance la reprend (l'IA n'est pas payée deux fois). Un échec de cette
  // écriture n'arrête pas la lecture : seule une relance paierait à nouveau.
  const { error } = await admin.from("jobs").update({ result: { nom: c.nom, lecture: gardee } as unknown as Json }).eq("id", jobId).eq("status", "running");
  if (error) console.error("Lecture d'une facture : lecture non gardée dans la tâche", error.message);
  return gardee;
}

/** Retire un fichier du seau en lisant le résultat ; resté, il est noté au journal et le ménage du matin le reprendra. */
async function retirerDuSeau(admin: Admin, chemin: string) {
  await supprimerDuStockage(admin.storage.from(SEAU_ACHATS), [chemin], "lecture d'une facture");
}

/** La phrase de « Pas une facture » : la raison donnée à la lecture, sans « Pas un document d'achat : ». */
function pourquoiPasUnAchat(e: Entree): string {
  return (e.document.explication ?? "").replace(/^Pas un document d'achat\s*:?\s*/i, "").split(". ")[0]?.trim() ?? "";
}

/** Lit une facture déposée et l'enregistre (voir l'en-tête). `avant` : le résultat déjà écrit dans la tâche (une relance). */
export async function runAchat(admin: Admin, { jobId, payload, avant }: { jobId: string; payload: unknown; avant?: unknown }, deps: DependancesAchat = {}): Promise<ResultatAchat> {
  const c = chargeLue(payload);
  if (!c) throw new Error("Fichier illisible dans la tâche : déposez-le à nouveau.");
  const chemin = cheminDuFichier(c);
  const fin = (r: IssueAchat, g?: LectureGardee): ResultatAchat =>
    ({ ...r, nom: c.nom, ...(g ? { cout_usd: g.cout_usd, modeles: [g.modele] } : {}) }) as ResultatAchat;

  // 1. Déjà là : même fichier (même empreinte). Rien n'est lu ni payé ; le fichier est celui du document, il reste.
  const deja = await admin.from("prix_achat_documents").select("id, depose_le").eq("empreinte_fichier", c.md5).maybeSingle();
  if (deja.error) throw new Error("La base n'a pas pu être lue : relancez la lecture.");
  if (deja.data) return fin({ issue: "deja", documentId: deja.data.id, deposeLe: deja.data.depose_le });

  const noms = await acheteurs(admin, deps);
  // 2-3. La lecture : reprise de la tâche si elle a déjà été payée pour ce fichier, sinon lue maintenant.
  const ancienne = (avant as { lecture?: LectureGardee } | null | undefined)?.lecture;
  const gardee = ancienne && ancienne.md5 === c.md5 ? ancienne : await lireEtGarder(admin, jobId, c, noms, deps.lire ?? lecteurParDefaut());
  const entree = entreeDe(gardee.brut, c, noms);

  // 4. Rien de lisible, ou pas un document d'achat : rien n'est écrit, le fichier ne sert plus.
  if ("erreur" in entree) {
    await retirerDuSeau(admin, chemin);
    return fin({ issue: "illisible", pourquoi: entree.erreur }, gardee);
  }
  if (entree.document.type_document === "autre") {
    await retirerDuSeau(admin, chemin);
    return fin({ issue: "pas_facture", pourquoi: pourquoiPasUnAchat(entree) }, gardee);
  }

  // 5. La seule porte d'écriture : la base refait tous les contrôles.
  const { data, error } = await admin.rpc("prix_achat_enregistrer", {
    p_document: { ...entree.document, lignes_de_cote: entree.misesDeCote.map(({ texte, raison }) => ({ texte, raison })) } as unknown as Json,
    p_lignes: entree.lignes as unknown as Json,
  });
  if (error) throw new Error(refusDeLaBase(error));
  const rendu = (data ?? {}) as { id?: string; action?: string; verdict?: string; ecart?: number | string | null; somme_des_lignes?: number | string };
  if (!rendu.id) throw new Error("La base n'a rien rendu : relancez la lecture.");
  if (rendu.action === "double") {
    // Un autre fichier au même contenu, ou la même facture déjà enregistrée : le document déjà là garde son fichier.
    const autre = await admin.from("prix_achat_documents").select("depose_le, chemin_fichier").eq("id", rendu.id).maybeSingle();
    if (autre.data?.chemin_fichier !== chemin) await retirerDuSeau(admin, chemin);
    return fin({ issue: "deja", documentId: rendu.id, deposeLe: autre.data?.depose_le ?? null }, gardee);
  }
  const issue = issueEnregistree(
    entree,
    { id: rendu.id, verdict: String(rendu.verdict ?? ""), ecart: rendu.ecart === null || rendu.ecart === undefined ? null : Number(rendu.ecart), somme: Number(rendu.somme_des_lignes ?? entree.somme) },
    entree.misesDeCote,
  );
  return fin(issue, gardee);
}

// ---------------------------------------------------------------------------------------------------------------------------
// La file : combien lisent, laquelle prendre ensuite.

/** Les lectures « en cours » encore vivantes (pas bloquées) : combien en partent encore. */
export async function placesLibres(admin: Admin, maintenant = Date.now()): Promise<number> {
  const depuis = new Date(maintenant - LECTURE_BLOQUEE_MS).toISOString();
  const { count, error } = await admin.from("jobs").select("id", { count: "exact", head: true }).eq("type", "achats").eq("status", "running").gte("started_at", depuis);
  // On ne sait pas combien lisent : une seule part (la file prendra les autres).
  if (error || count === null) return 1;
  return Math.max(0, LECTURES_A_LA_FOIS - count);
}

/** La plus ancienne lecture en file, ou null. */
export async function prochaineEnFile(admin: Admin): Promise<string | null> {
  const { data, error } = await admin.from("jobs").select("id").eq("type", "achats").eq("status", "queued").order("created_at").limit(1);
  if (error) return null;
  return data?.[0]?.id ?? null;
}

/** La chaîne peut-elle prendre une lecture de plus (le temps de la fonction de fond) ? */
export const chaineOuverte = (debut: number, maintenant = Date.now()) => maintenant - debut < CHAINE_MAX_MS;

// ---------------------------------------------------------------------------------------------------------------------------
// Le ménage du matin (tâche « daily »).

export const LECTURE_INTERROMPUE = "La lecture a été interrompue avant la fin : relancez-la.";

/**
 * Les lectures restées « en cours » au-delà de LECTURE_BLOQUEE_MS (fonction coupée) passent en échec (une écriture
 * conditionnelle : jamais une lecture reprise depuis) ; celles restées « en file » au-delà de LECTURE_EN_ATTENTE_MS sont
 * redéclenchées, LECTURES_A_LA_FOIS au plus (`declencher`, la fonction de src/jobs/run.ts). Rend les deux comptes.
 */
export async function reprendreLesLectures(admin: Admin, declencher: (id: string) => Promise<unknown>, maintenant = Date.now()): Promise<{ interrompues: number; relancees: number }> {
  const { data: bloquees, error } = await admin
    .from("jobs")
    .update({ status: "error", error: LECTURE_INTERROMPUE, finished_at: new Date(maintenant).toISOString() })
    .eq("type", "achats")
    .eq("status", "running")
    .lt("started_at", new Date(maintenant - LECTURE_BLOQUEE_MS).toISOString())
    .select("id");
  if (error) throw new Error(error.message);
  const { data: enFile } = await admin
    .from("jobs")
    .select("id")
    .eq("type", "achats")
    .eq("status", "queued")
    .lt("created_at", new Date(maintenant - LECTURE_EN_ATTENTE_MS).toISOString())
    .order("created_at")
    .limit(LECTURES_A_LA_FOIS);
  let relancees = 0;
  for (const j of enFile ?? []) {
    await declencher(j.id).then(() => relancees++, (e) => console.error("Lecture d'une facture : relance impossible", (e as Error).message));
  }
  return { interrompues: bloquees?.length ?? 0, relancees };
}

/** Un nom d'origine se garde un jour, le temps de voir le résultat ; ensuite, il est effacé de la tâche. */
export const NOM_GARDE_MS = 24 * 3600_000;

/** Efface le nom d'origine des lectures finies depuis plus d'un jour (charge et résultat) : 500 par matin au plus. */
export async function effacerNomsDesFichiers(admin: Admin, maintenant = Date.now()): Promise<number> {
  const { data, error } = await admin
    .from("jobs")
    .select("id, payload, result")
    .eq("type", "achats")
    .in("status", ["done", "error"])
    .lt("finished_at", new Date(maintenant - NOM_GARDE_MS).toISOString())
    .not("payload->>nom", "is", null)
    .limit(500);
  if (error) throw new Error(error.message);
  let n = 0;
  for (const j of data ?? []) {
    const sans = (v: unknown) => {
      if (!v || typeof v !== "object" || Array.isArray(v)) return v;
      const copie = { ...(v as Record<string, unknown>) };
      delete copie.nom;
      return copie;
    };
    const { error: e } = await admin.from("jobs").update({ payload: (sans(j.payload) ?? {}) as NonNullable<Json>, result: sans(j.result) as Json }).eq("id", j.id);
    if (!e) n++;
  }
  return n;
}

/** Une lecture en échec garde son fichier une semaine (pour la relancer) ; ensuite, le fichier sans document est retiré. */
export const FICHIER_SANS_DOCUMENT_MS = 7 * 24 * 3600_000;

/**
 * Les fichiers du seau qui n'appartiennent à aucun document et à aucune lecture récente (en file, en cours, ou finie depuis
 * moins d'une semaine) : retirés. Jamais un fichier dont le document existe. Rend le nombre retiré.
 */
export async function nettoyerLeSeau(admin: Admin, maintenant = Date.now()): Promise<number> {
  const { data: fichiers, error } = await admin.storage.from(SEAU_ACHATS).list("", { limit: 1000 });
  if (error) throw new Error(`liste du seau : ${error.message}`);
  const noms = (fichiers ?? []).filter((f) => f.id && /^[0-9a-f]{32}\.(pdf|jpg|png|webp)$/.test(f.name)).map((f) => f.name);
  if (noms.length === 0) return 0;
  const [docs, taches] = await Promise.all([
    admin.from("prix_achat_documents").select("chemin_fichier").in("chemin_fichier", noms),
    admin.from("jobs").select("payload, status, created_at").eq("type", "achats").gte("created_at", new Date(maintenant - FICHIER_SANS_DOCUMENT_MS).toISOString()),
  ]);
  // Sans l'une des deux listes, on ne sait pas ce qui sert : on ne retire rien.
  if (docs.error || taches.error) throw new Error("documents ou lectures illisibles");
  const gardes = new Set<string>([...(docs.data ?? []).map((d) => d.chemin_fichier ?? ""), ...(taches.data ?? []).map((t) => {
    const c = chargeLue(t.payload);
    return c ? cheminDuFichier(c) : "";
  })]);
  const aRetirer = noms.filter((n) => !gardes.has(n));
  if (aRetirer.length === 0) return 0;
  return (await supprimerDuStockage(admin.storage.from(SEAU_ACHATS), aRetirer, "ménage du seau des factures")).supprimes;
}

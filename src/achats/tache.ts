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
  LECTURE_IA_MAX_MS,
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
  type LectureGardee,
  type LecturePayee,
  type ResultatAchat,
  type Retenue,
} from "./depot";
import { doublureAchatsDemandee, lireParLaDoublure } from "./doublure";
import { coutUsd, fabriquerEntree, lireReponseIA, type Entree } from "./lecture-facture";
import { FACTURE_MODEL, lireFactureIA, type Effort } from "./lecture-facture-ia";

// La tâche de lecture d'une facture déposée (type « achats » dans jobs, une par fichier ; lancée par src/jobs/run.ts). Aucun
// import de Next (src/jobs/fonctions-sans-next.test.ts) : elle tourne dans la fonction de fond.
//
//   1. Déjà là (un document a cette empreinte) : rien n'est lu, rien n'est payé, « Déjà connue ».
//   2. Le fichier est lu dans le seau privé (clé de service), son empreinte revérifiée.
//   3. Première lecture par FACTURE_MODEL (Haiku 5.5, effort « low »), gardée dans la tâche dès qu'elle est payée ; si le
//      document n'est pas rendu juste (aRelire), une seconde par FACTURE_MODEL_RELECTURE (Sonnet 5.5), gardée elle aussi. La
//      meilleure des deux est retenue (toutes deux contrôlées par le code) ; si l'une y voit autre chose qu'un achat et que
//      l'autre le lit juste, le document est enregistré avec un doute (ses prix ne comptent qu'après « Garder quand même »).
//      Relancée, ou reprise après une coupure, la tâche reprend les lectures gardées : l'IA n'est jamais payée deux fois.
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
  const nom = (e as { name?: string })?.name ?? "";
  if (/credit balance/i.test(m)) return "Service d'IA indisponible (crédit épuisé) : prévenez l'administrateur, puis relancez la lecture.";
  if (status === 413 || (status === 400 && /pdf|document|image|page|file|size/i.test(m))) {
    return "Fichier refusé par le service d'IA (trop lourd, protégé ou illisible) : exportez-le à nouveau en PDF, ou reprenez la photo, puis déposez-le.";
  }
  if (/abort|timeout/i.test(nom) || e instanceof Anthropic.APIUserAbortError) return "La lecture a pris trop de temps : relancez-la.";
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

const estAutre = (e: Entree | { erreur: string }): e is Entree => !("erreur" in e) && e.document.type_document === "autre";

/** La raison d'une lecture « pas un achat » : celle donnée à la lecture, sans « Pas un document d'achat : ». */
function pourquoiPasUnAchat(e: Entree): string {
  return (e.document.explication ?? "").replace(/^Pas un document d'achat\s*:?\s*/i, "").split(". ")[0]?.trim() ?? "";
}

/**
 * Ce que donnent les lectures gardées : la meilleure (meilleureLecture), le coût total, et le doute quand l'une y voit autre
 * chose qu'un achat alors que l'autre lit un document. Module pur (testé).
 */
export function retenir(g: LectureGardee, c: ChargeAchat, noms: readonly string[]): Retenue {
  const a = { entree: entreeDe(g.premiere.brut, c, noms), modele: g.premiere.modele, brut: g.premiere.brut };
  const b = g.seconde ? { entree: entreeDe(g.seconde.brut, c, noms), modele: g.seconde.modele, brut: g.seconde.brut } : null;
  const choisie = meilleureLecture(a, b) as typeof a;
  const cout = g.premiere.cout_usd + (g.seconde?.cout_usd ?? 0);
  let doute: string | null = null;
  const autre = [a, b].find((l) => l && estAutre(l.entree));
  if (autre && !("erreur" in choisie.entree) && choisie.entree.document.type_document !== "autre") {
    const pourquoi = pourquoiPasUnAchat(autre.entree as Entree);
    doute = `Une des deux lectures y voit autre chose qu'un achat${pourquoi ? ` : ${pourquoi.replace(/[.\s]+$/, "")}` : ""}.`.slice(0, 200);
  }
  return { brut: choisie.brut, modele: choisie.modele, cout_usd: Math.round(cout * 1e6) / 1e6, lectures: g.seconde ? 2 : 1, doute };
}

async function lireLeFichier(admin: Admin, c: ChargeAchat): Promise<Uint8Array> {
  const { data, error } = await admin.storage.from(SEAU_ACHATS).download(cheminDuFichier(c));
  if (error || !data) throw new Error("Le fichier déposé n'est plus là : déposez-le à nouveau.");
  const octets = new Uint8Array(await data.arrayBuffer());
  if (createHash("md5").update(octets).digest("hex") !== c.md5) throw new Error("Le fichier déposé ne correspond pas à son empreinte : déposez-le à nouveau.");
  return octets;
}

/** Garde les lectures dans la tâche, encore « en cours » : un échec de cette écriture n'arrête pas la lecture. */
async function garder(admin: Admin, jobId: string, c: ChargeAchat, g: LectureGardee) {
  const { error } = await admin.from("jobs").update({ result: { nom: c.nom, lecture: g } as unknown as Json }).eq("id", jobId).eq("status", "running");
  if (error) console.error("Lecture d'une facture : lecture non gardée dans la tâche", error.message);
}

/**
 * Les lectures payées : celles déjà gardées dans la tâche sont reprises (rien n'est payé deux fois) ; la première est gardée
 * dès qu'elle est payée, avant d'appeler la seconde. Chaque appel à l'IA est coupé passé LECTURE_IA_MAX_MS.
 */
async function lireEtGarder(admin: Admin, jobId: string, c: ChargeAchat, noms: string[], lire: Lecteur, avant: LectureGardee | null): Promise<LectureGardee> {
  let fichier: { mediaType: (typeof TYPE_DE_L_EXTENSION)[keyof typeof TYPE_DE_L_EXTENSION]; data: Uint8Array } | null = null;
  const leFichier = async () => (fichier ??= { mediaType: TYPE_DE_L_EXTENSION[c.ext], data: await lireLeFichier(admin, c) });
  const appeler = async (modele: string, effort: Effort): Promise<LecturePayee> => {
    const f = await leFichier();
    const r = await lire({ modele, fichier: f, acheteurs: noms, effort }, { signal: AbortSignal.timeout(LECTURE_IA_MAX_MS) });
    return { brut: r.brut, modele: r.model, cout_usd: coutDe(r.model, r.usage) };
  };
  let g: LectureGardee;
  if (avant) g = avant;
  else {
    try {
      g = { md5: c.md5, premiere: await appeler(FACTURE_MODEL, EFFORT_PREMIERE) };
    } catch (e) {
      throw new Error(phraseDeLIA(e));
    }
    await garder(admin, jobId, c, g);
  }
  if (g.seconde === undefined && aRelire(entreeDe(g.premiere.brut, c, noms))) {
    try {
      g = { ...g, seconde: await appeler(MODELE_RELECTURE, EFFORT_RELECTURE) };
    } catch (e) {
      // La seconde lecture a échoué : la première, contrôlée, reste (on ne relance pas, rien n'est payé deux fois).
      console.error("Lecture d'une facture : seconde lecture impossible", phraseDeLIA(e));
      g = { ...g, seconde: null };
    }
    await garder(admin, jobId, c, g);
  }
  return g;
}

/** Retire un fichier du seau en lisant le résultat ; resté, il est noté au journal et le ménage du matin le reprendra. */
async function retirerDuSeau(admin: Admin, chemin: string) {
  await supprimerDuStockage(admin.storage.from(SEAU_ACHATS), [chemin], "lecture d'une facture");
}

/** Les lectures gardées d'une tâche relancée, si elles sont de ce fichier (et de la forme d'aujourd'hui). */
function lectureGardee(avant: unknown, md5: string): LectureGardee | null {
  const g = (avant as { lecture?: LectureGardee } | null | undefined)?.lecture;
  return g && g.md5 === md5 && g.premiere && typeof g.premiere === "object" ? g : null;
}

/** Lit une facture déposée et l'enregistre (voir l'en-tête). `avant` : le résultat déjà écrit dans la tâche (une relance). */
export async function runAchat(admin: Admin, { jobId, payload, avant }: { jobId: string; payload: unknown; avant?: unknown }, deps: DependancesAchat = {}): Promise<ResultatAchat> {
  const c = chargeLue(payload);
  if (!c) throw new Error("Fichier illisible dans la tâche : déposez-le à nouveau.");
  const chemin = cheminDuFichier(c);
  const fin = (r: IssueAchat, t?: Retenue): ResultatAchat => ({ ...r, nom: c.nom, ...(t ? { cout_usd: t.cout_usd, modeles: [t.modele] } : {}) }) as ResultatAchat;

  // 1. Déjà là : même fichier (même empreinte). Rien n'est lu ni payé ; le fichier est celui du document, il reste.
  const deja = await admin.from("prix_achat_documents").select("id, depose_le, fournisseur, type_document, numero_document").eq("empreinte_fichier", c.md5).maybeSingle();
  if (deja.error) throw new Error("La base n'a pas pu être lue : relancez la lecture.");
  if (deja.data) {
    const d = deja.data;
    return fin({ issue: "deja", documentId: d.id, deposeLe: d.depose_le, fournisseur: d.fournisseur, type: d.type_document, numero: d.numero_document });
  }

  const noms = await acheteurs(admin, deps);
  // 2-3. Les lectures : reprises de la tâche si elles ont déjà été payées pour ce fichier, sinon lues maintenant.
  const gardee = await lireEtGarder(admin, jobId, c, noms, deps.lire ?? lecteurParDefaut(), lectureGardee(avant, c.md5));
  const retenue = retenir(gardee, c, noms);
  const entree = entreeDe(retenue.brut, c, noms);

  // 4. Rien de lisible, ou pas un document d'achat : rien n'est écrit, le fichier ne sert plus.
  if ("erreur" in entree) {
    await retirerDuSeau(admin, chemin);
    return fin({ issue: "illisible", pourquoi: entree.erreur }, retenue);
  }
  if (entree.document.type_document === "autre") {
    await retirerDuSeau(admin, chemin);
    return fin({ issue: "pas_facture", pourquoi: pourquoiPasUnAchat(entree) }, retenue);
  }

  // 5. La seule porte d'écriture : la base refait tous les contrôles, et décide si les prix comptent (compte).
  const { data, error } = await admin.rpc("prix_achat_enregistrer", {
    p_document: {
      ...entree.document,
      lignes_de_cote: entree.misesDeCote.map(({ texte, raison, montant }) => ({ texte, raison, ...(montant !== undefined ? { montant } : {}) })),
      ...(retenue.doute ? { doute: retenue.doute } : {}),
    } as unknown as Json,
    p_lignes: entree.lignes as unknown as Json,
  });
  if (error) throw new Error(refusDeLaBase(error));
  const rendu = (data ?? {}) as { id?: string; action?: string; verdict?: string; compte?: boolean; ecart?: number | string | null; somme_des_lignes?: number | string };
  if (!rendu.id) throw new Error("La base n'a rien rendu : relancez la lecture.");
  if (rendu.action === "double") {
    // Un autre fichier au même contenu, ou la même facture déjà enregistrée : le document déjà là garde son fichier.
    const autre = await admin.from("prix_achat_documents").select("depose_le, chemin_fichier, fournisseur, type_document, numero_document").eq("id", rendu.id).maybeSingle();
    if (autre.data?.chemin_fichier !== chemin) await retirerDuSeau(admin, chemin);
    const a = autre.data;
    return fin({ issue: "deja", documentId: rendu.id, deposeLe: a?.depose_le ?? null, fournisseur: a?.fournisseur, type: a?.type_document, numero: a?.numero_document ?? null }, retenue);
  }
  const issue = issueEnregistree(
    entree,
    {
      id: rendu.id,
      verdict: String(rendu.verdict ?? ""),
      compte: rendu.compte,
      ecart: rendu.ecart === null || rendu.ecart === undefined ? null : Number(rendu.ecart),
      somme: Number(rendu.somme_des_lignes ?? entree.somme),
    },
    entree.misesDeCote,
    retenue.doute,
  );
  return fin(issue, retenue);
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

/**
 * La chaîne des lectures, après une lecture finie : elle prend la suivante en file tant que son temps le permet ; une
 * course perdue (une autre fonction l'a prise) passe à la suivante ; à la fin de son temps, elle déclenche une nouvelle
 * fonction de fond pour la suivante, au lieu de s'arrêter : quarante factures déposées sont toutes lues, sans « Relancer ».
 * `executer` rend vrai si la lecture a été prise par cette chaîne. Sans réseau ni base (les gestes sont passés), testée.
 */
export async function enchainer(d: {
  prochaine: () => Promise<string | null>;
  executer: (id: string) => Promise<boolean>;
  declencher: (id: string) => Promise<unknown>;
  ouverte: () => boolean;
  /** Courses perdues de suite, au plus, avant de laisser la file aux autres (elle n'est jamais abandonnée : elles lisent). */
  coursesMax?: number;
}): Promise<{ lues: number; declenchee: string | null }> {
  let lues = 0;
  let perdues = 0;
  for (;;) {
    const suivante = await d.prochaine();
    if (!suivante) return { lues, declenchee: null };
    if (!d.ouverte()) {
      await d.declencher(suivante).catch((e) => console.error("Lecture d'une facture : suite non déclenchée", (e as Error).message));
      return { lues, declenchee: suivante };
    }
    if (await d.executer(suivante)) {
      lues++;
      perdues = 0;
    } else if (++perdues >= (d.coursesMax ?? 5)) return { lues, declenchee: null };
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// Le ménage du matin (tâche « daily »).

export const LECTURE_INTERROMPUE = "La lecture a été interrompue avant la fin : relancez-la.";

/**
 * Une collecte trie-t-elle en ce moment (même clé de l'IA) ? Une tâche « collect » en cours depuis moins d'une heure. Dans le
 * doute (lecture manquée), oui : les lectures attendront le passage suivant ou un geste.
 */
async function uneCollecteTrie(admin: Admin, maintenant: number): Promise<boolean> {
  const { count, error } = await admin
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("type", "collect")
    .eq("status", "running")
    .gte("started_at", new Date(maintenant - 3600_000).toISOString());
  return Boolean(error) || (count ?? 0) > 0;
}

/**
 * Les lectures restées « en cours » au-delà de LECTURE_BLOQUEE_MS (fonction coupée) passent en échec (une écriture
 * conditionnelle : jamais une lecture reprise depuis) ; celles restées « en file » au-delà de LECTURE_EN_ATTENTE_MS sont
 * redéclenchées, autant que de places libres (les lectures déjà en cours comptées), et rien pendant qu'une collecte trie
 * (`declencher`, la fonction de src/jobs/run.ts). Rend les comptes.
 */
export async function reprendreLesLectures(
  admin: Admin,
  declencher: (id: string) => Promise<unknown>,
  maintenant = Date.now(),
): Promise<{ interrompues: number; relancees: number; attente?: "collecte" }> {
  const { data: bloquees, error } = await admin
    .from("jobs")
    .update({ status: "error", error: LECTURE_INTERROMPUE, finished_at: new Date(maintenant).toISOString() })
    .eq("type", "achats")
    .eq("status", "running")
    .lt("started_at", new Date(maintenant - LECTURE_BLOQUEE_MS).toISOString())
    .select("id");
  if (error) throw new Error(error.message);
  const interrompues = bloquees?.length ?? 0;
  if (await uneCollecteTrie(admin, maintenant)) return { interrompues, relancees: 0, attente: "collecte" };
  const places = await placesLibres(admin, maintenant);
  if (places === 0) return { interrompues, relancees: 0 };
  const { data: enFile } = await admin
    .from("jobs")
    .select("id")
    .eq("type", "achats")
    .eq("status", "queued")
    .lt("created_at", new Date(maintenant - LECTURE_EN_ATTENTE_MS).toISOString())
    .order("created_at")
    .limit(places);
  let relancees = 0;
  for (const j of enFile ?? []) {
    await declencher(j.id).then(() => relancees++, (e) => console.error("Lecture d'une facture : relance impossible", (e as Error).message));
  }
  return { interrompues, relancees };
}

/**
 * Le fichier d'une lecture laissée tombée quitte le seau, seulement si plus rien ne s'en sert : aucun document (le même
 * fichier déjà enregistré) et aucune autre lecture de ce fichier en file ou en cours (redéposé entre-temps). Dans le doute
 * (une lecture manquée), il reste : le ménage du matin le reprendra. Rend vrai s'il a été retiré.
 */
export async function retirerLeFichierLaisseTombe(admin: Admin, c: Pick<ChargeAchat, "md5" | "ext">, jobId: string): Promise<boolean> {
  const chemin = cheminDuFichier(c);
  const [doc, autres] = await Promise.all([
    admin.from("prix_achat_documents").select("id").eq("chemin_fichier", chemin).limit(1),
    admin.from("jobs").select("id").eq("type", "achats").in("status", ["queued", "running"]).eq("payload->>md5", c.md5).neq("id", jobId).limit(1),
  ]);
  if (doc.error || autres.error || (doc.data ?? []).length > 0 || (autres.data ?? []).length > 0) return false;
  return (await supprimerDuStockage(admin.storage.from(SEAU_ACHATS), [chemin], "lecture laissée tomber")).supprimes > 0;
}

/** Ce que le lot du matin donne au rattrapage des lectures, au plus, avant de lancer ses collectes. */
export const REPRISE_AVANT_COLLECTE_MS = 10_000;

/**
 * Le rattrapage des lectures en tête du lot du matin, avant les collectes : jamais d'exception (un échec rend null, noté au
 * journal), jamais plus de REPRISE_AVANT_COLLECTE_MS d'attente (passé ce temps, la collecte part ; le rattrapage finit de son
 * côté). `reprendre` : la fonction (les tests la remplacent).
 */
export async function reprendreAvantLaCollecte(
  admin: Admin,
  declencher: (id: string) => Promise<unknown>,
  { delaiMs = REPRISE_AVANT_COLLECTE_MS, reprendre = reprendreLesLectures }: { delaiMs?: number; reprendre?: typeof reprendreLesLectures } = {},
): Promise<Awaited<ReturnType<typeof reprendreLesLectures>> | "trop long" | null> {
  const essai = reprendre(admin, declencher).catch((e) => {
    console.error("Rattrapage : lectures de factures", (e as Error).message);
    return null;
  });
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  const delai = new Promise<"trop long">((fin) => {
    minuteur = setTimeout(() => fin("trop long"), delaiMs);
  });
  try {
    return await Promise.race([essai, delai]);
  } finally {
    clearTimeout(minuteur);
  }
}

/** Un nom d'origine se garde un jour, le temps de voir le résultat ; ensuite, il est effacé de la tâche. */
export const NOM_GARDE_MS = 24 * 3600_000;

/**
 * Ce qu'une lecture finie depuis plus d'un jour ne garde pas : le nom d'origine (charge et résultat), la lecture brute de
 * l'IA (result.lecture : le texte de la facture) et la raison donnée par la lecture (result.pourquoi). Module pur (testé).
 */
export function sansDonneesPersonnelles(payload: unknown, result: unknown): { payload: Record<string, unknown>; result: unknown } {
  const sans = (v: unknown, cles: string[]) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return v;
    const copie = { ...(v as Record<string, unknown>) };
    for (const k of cles) delete copie[k];
    return copie;
  };
  return { payload: (sans(payload, ["nom"]) ?? {}) as Record<string, unknown>, result: sans(result, ["nom", "lecture", "pourquoi"]) };
}

/** Efface ces données des lectures finies depuis plus d'un jour : 500 par matin au plus. */
export async function effacerNomsDesFichiers(admin: Admin, maintenant = Date.now()): Promise<number> {
  const { data, error } = await admin
    .from("jobs")
    .select("id, payload, result")
    .eq("type", "achats")
    .in("status", ["done", "error"])
    .lt("finished_at", new Date(maintenant - NOM_GARDE_MS).toISOString())
    .or("payload->>nom.not.is.null,result->>lecture.not.is.null,result->>pourquoi.not.is.null")
    .limit(500);
  if (error) throw new Error(error.message);
  let n = 0;
  for (const j of data ?? []) {
    const propre = sansDonneesPersonnelles(j.payload, j.result);
    const { error: e } = await admin.from("jobs").update({ payload: propre.payload as NonNullable<Json>, result: propre.result as Json }).eq("id", j.id);
    if (!e) n++;
  }
  return n;
}

/** Une lecture en échec garde son fichier une semaine (pour la relancer) ; ensuite, le fichier sans document est retiré. */
export const FICHIER_SANS_DOCUMENT_MS = 7 * 24 * 3600_000;
/** Noms interrogés par lecture de la base : des adresses courtes. */
const LOT_DE_NOMS = 100;

/**
 * Les fichiers du seau qui n'appartiennent à aucun document et à aucune lecture récente (en file, en cours, ou finie depuis
 * moins d'une semaine) : retirés. Le seau se lit par pages de 1000 ; la base s'interroge par lots de 100 noms. Jamais un
 * fichier dont le document existe ; sans une lecture, rien n'est retiré. Rend le nombre retiré.
 */
export async function nettoyerLeSeau(admin: Admin, maintenant = Date.now()): Promise<number> {
  const noms: string[] = [];
  for (let page = 0; page < 100; page++) {
    const { data: fichiers, error } = await admin.storage.from(SEAU_ACHATS).list("", { limit: 1000, offset: page * 1000, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Error(`liste du seau : ${error.message}`);
    noms.push(...(fichiers ?? []).filter((f) => f.id && /^[0-9a-f]{32}\.(pdf|jpg|png|webp)$/.test(f.name)).map((f) => f.name));
    if ((fichiers ?? []).length < 1000) break;
  }
  if (noms.length === 0) return 0;
  const gardes = new Set<string>();
  const taches = await admin.from("jobs").select("payload").eq("type", "achats").gte("created_at", new Date(maintenant - FICHIER_SANS_DOCUMENT_MS).toISOString());
  if (taches.error) throw new Error("lectures illisibles");
  for (const t of taches.data ?? []) {
    const c = chargeLue(t.payload);
    if (c) gardes.add(cheminDuFichier(c));
  }
  for (let i = 0; i < noms.length; i += LOT_DE_NOMS) {
    const docs = await admin.from("prix_achat_documents").select("chemin_fichier").in("chemin_fichier", noms.slice(i, i + LOT_DE_NOMS));
    // Sans la liste des documents, on ne sait pas ce qui sert : on ne retire rien.
    if (docs.error) throw new Error("documents illisibles");
    for (const d of docs.data ?? []) if (d.chemin_fichier) gardes.add(d.chemin_fichier);
  }
  const aRetirer = noms.filter((n) => !gardes.has(n));
  if (aRetirer.length === 0) return 0;
  return (await supprimerDuStockage(admin.storage.from(SEAU_ACHATS), aRetirer, "ménage du seau des factures")).supprimes;
}

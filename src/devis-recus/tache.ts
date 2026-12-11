import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { acheteursDuGroupe } from "@/achats/acheteurs";
import { coutUsd, PRIX_MODELES, type Jetons } from "@/achats/lecture-facture";
import { loadPriceItems } from "@/estimates/library";
import { CHUNK as POSITIONS_PAR_APPEL, ESTIMATE_MODEL, MAX_LIBRARY, matchPositions } from "@/estimates/match";
import type { Database, Json } from "@/lib/database.types";
import { supprimerDuStockage } from "@/lib/stockage";
import { rangerSousLesChapitres, requeteRangement } from "./chapitres-ia";
import type { Rapprochement as RapprochementTrouve } from "./comparaison";
import { devisDeLaBase, rapprochementsPourLaBase } from "./de-la-base";
import {
  LECTURE_BLOQUEE_MS,
  LECTURE_IA_MAX_MS,
  PLAFOND_ATTEINT_LECTURE,
  SEAU_DEVIS_RECUS,
  TYPE_DE_L_EXTENSION,
  chargeLue,
  cheminDuFichier,
  refusDeLaBase,
  sansDonneesDuDevis,
  type ChargeDevisRecu,
  type LecturePayee,
  type LecturesGardees,
  type Rapprochement,
  type ResultatDevisRecu,
} from "./depot";
import { fabriquerDevis, lireReponseDevis, rangDeLecture, type DevisLu, type ResultatLecture } from "./lecture-devis";
import { DEVIS_RECU_MODEL, DEVIS_RECU_MODEL_RELECTURE, lireDevisIA, requeteDevis, type FichierDevis, type TexteDeTranche } from "./lecture-devis-ia";
import { cleDeLocalite, MOTS_COURANTS, motsDesDesignations } from "./personnes";
import { postesDeLaCible } from "./postes";
import { recalculerEtPoserLeResume } from "./resume";
import { compositionsParChapitre, positionsPourLeRapprochement, rapprochementsDeLIA, rapprochementsIdentiques, reunir } from "./rapprochement";
import { demandeDeTranche, recoller, TEXTE_MIN, tranchesDe } from "./tranches";

// La tâche de fond d'un devis à comparer (type « devis_recu », une par fichier déposé, ou une par comparaison à rapprocher ;
// lancée par src/jobs/run.ts). Aucun import de Next (src/jobs/fonctions-sans-next.test.ts) : elle tourne dans la fonction de
// fond. Écrite avec la clé de service, au nom de l'administrateur qui a déposé (p_auteur : created_by de la tâche).
//
// « lire » :
//   1. Déjà là (un devis a cette empreinte) : rien n'est lu ni payé ; la comparaison demandée est ouverte (et rapprochée si
//      elle ne l'est pas encore).
//   2. Le fichier est lu dans le seau privé, son empreinte revérifiée.
//   3. Chaque appel payant réserve d'abord son coût au pire sur le plafond du mois (devis_recus_reserver) et le solde ensuite
//      par son coût réel (devis_recus_solder). Plafond atteint : rien ne part, la tâche le dit.
//   4. Première lecture par Haiku ; si elle ne rend pas les totaux justes (rangDeLecture < 5), une seconde par Sonnet, la
//      meilleure des deux retenue. Une réponse coupée (« max_tokens ») n'est jamais une lecture complète : le devis est relu
//      par tranches de pages (tranches.ts), recollé et contrôlé par les totaux. Chaque lecture payée est gardée dans la tâche
//      dès qu'elle l'est : une relance la reprend, l'IA n'est jamais payée deux fois.
//   5. Pas un devis, ou illisible : rien n'est écrit, le fichier quitte le seau.
//   6. devis_recu_enregistrer (la seule porte), puis devis_recu_comparaison, puis le rapprochement.
// « rapprocher » : une comparaison (ouverte ou changée de cible) est rapprochée des postes du patron.
// Le rapprochement : sans IA d'abord (rapprochementsIdentiques), puis par l'IA du chiffrage (matchPositions) pour le reste ;
// pour une comparaison à un de ses devis, les chapitres au forfait du devis reçu reçoivent ses postes rangés par l'IA
// (rangerSousLesChapitres). Un refus du plafond ou une panne du rapprochement ne fait pas échouer la lecture : la comparaison
// est ouverte, sans rapprochement, et l'écran propose de le relancer.

type Admin = SupabaseClient<Database>;

const MARGE_ENTREE = 3_000;
const SORTIE_LECTURE = 32_000;
const SORTIE_RELECTURE = 24_000;

export type DependancesDevisRecu = {
  lire?: typeof lireDevisIA;
  /** Compte les jetons d'une requête sans payer (count_tokens) ; les essais le remplacent. */
  compter?: (requete: { model: string; system: unknown; messages: unknown }) => Promise<number>;
  rapprocherIA?: typeof matchPositions;
  ranger?: typeof rangerSousLesChapitres;
  /** Le texte d'un PDF, page par page (unpdf) ; les essais le remplacent. */
  textesDesPages?: (data: Uint8Array) => Promise<string[]>;
  /** Le contexte de la lecture (entreprises du groupe, noms de l'équipe, localités, mots courants) ; les essais le passent. */
  contexte?: ContexteDeLecture;
};

export type ContexteDeLecture = { groupe: string[]; personnes: string[]; localites: Set<string>; motsCourants: Set<string> };

/** Une erreur du service d'IA, en mots : jamais de code à l'écran. */
export function phraseDeLIA(e: unknown): string {
  const m = (e as { message?: string })?.message ?? "";
  const status = (e as { status?: number })?.status;
  if (/credit balance/i.test(m)) return "Service d'IA indisponible (crédit épuisé) : prévenez l'administrateur, puis relancez la lecture.";
  if (status === 413 || (status === 400 && /pdf|document|image|page|file|size/i.test(m))) return "Fichier refusé par le service d'IA (trop lourd, protégé ou illisible) : exportez-le à nouveau en PDF, ou reprenez la photo.";
  if (/abort|timeout/i.test((e as { name?: string })?.name ?? "")) return "La lecture a pris trop de temps : relancez-la.";
  if (e instanceof Anthropic.APIError || status) return "Le service d'IA n'a pas répondu : relancez la lecture.";
  return "La lecture n'a pas pu se faire : relancez-la.";
}

/** Le prix le plus haut connu : celui d'un modèle inconnu, ou d'un appel qui peut passer à un autre modèle (repli du service). */
const PRIX_LE_PLUS_HAUT = Object.values(PRIX_MODELES).reduce((m, p) => ({ entree: Math.max(m.entree, p.entree), sortie: Math.max(m.sortie, p.sortie) }));

/**
 * Le coût au pire d'un appel : ses jetons d'entrée comptés (avec une marge) au prix du cache écrit, et toute la sortie permise,
 * au prix du modèle réellement appelé. Un modèle sans prix connu, ou un appel avec repli du service (`repli` : le service peut
 * répondre par un autre modèle), est compté au prix le plus haut connu.
 */
export function coutAuPire(modele: string, jetonsEntree: number, sortieMax: number, { repli = false }: { repli?: boolean } = {}): number {
  const p = (!repli && PRIX_MODELES[modele]) || PRIX_LE_PLUS_HAUT;
  return Math.round((((jetonsEntree + MARGE_ENTREE) * p.entree * 1.25 + sortieMax * p.sortie) / 1_000_000) * 1e6) / 1e6;
}

/** Les jetons d'entrée d'une lecture, comptés large avant le dépôt (un devis d'une dizaine de pages ; trois pages : 12 000). */
const JETONS_D_UNE_LECTURE = 30_000;

/**
 * Le coût au pire d'une première lecture, avant même le dépôt (le fichier n'est pas encore là pour compter ses jetons) : le
 * dépôt est refusé quand le reste du plafond ne le couvre pas (la relecture, elle, se saute si le plafond ne la couvre pas).
 */
export function coutAuPireDUneLecture(): number {
  return coutAuPire(DEVIS_RECU_MODEL, JETONS_D_UNE_LECTURE, SORTIE_LECTURE);
}

class PlafondAtteint extends Error {}

/**
 * Un appel payant entouré de sa réservation et de son solde. `appel` rend le résultat, les jetons et le modèle qui a répondu.
 * Le plafond refuse : PlafondAtteint (rien n'est appelé). L'appel échoue : soldé « echec » à son coût au pire (on ne sait pas
 * ce que le service a compté), et l'erreur remonte.
 */
async function payer<T>(
  admin: Admin,
  sorte: "lecture" | "relecture" | "rapprochement" | "chapitres",
  modele: string,
  pire: number,
  appel: () => Promise<{ valeur: T; usage: Jetons; modele: string }>,
): Promise<{ valeur: T; cout: number; modele: string; depense: string }> {
  const { data, error } = await admin.rpc("devis_recus_reserver", { p_sorte: sorte, p_cout_au_pire: Math.max(pire, 0.000001), p_modele: modele });
  if (error) throw new Error(refusDeLaBase(error));
  const r = (data ?? {}) as { accorde?: boolean; message?: string; depense_id?: string };
  if (!r.accorde || !r.depense_id) throw new PlafondAtteint(r.message ?? "Le plafond du mois est atteint.");
  let fait: { valeur: T; usage: Jetons; modele: string };
  try {
    fait = await appel();
  } catch (e) {
    await admin.rpc("devis_recus_solder", { p_depense: r.depense_id, p_resultat: "echec", p_cout_usd: pire, p_modele: modele });
    throw e;
  }
  const cout = coutUsd(fait.modele, fait.usage) ?? pire;
  const { error: e2 } = await admin.rpc("devis_recus_solder", {
    p_depense: r.depense_id, p_resultat: "fait", p_cout_usd: Math.min(cout, 100), p_jetons_entree: fait.usage.input, p_jetons_sortie: fait.usage.output, p_modele: fait.modele,
  });
  if (e2) console.error("Devis à comparer : solde non écrit", e2.message);
  return { valeur: fait.valeur, cout, modele: fait.modele, depense: r.depense_id };
}

async function compterParDefaut(requete: { model: string; system: unknown; messages: unknown }): Promise<number> {
  const client = new Anthropic({ maxRetries: 2 });
  const r = await client.beta.messages.countTokens(requete as Parameters<typeof client.beta.messages.countTokens>[0]);
  return r.input_tokens;
}

async function textesParDefaut(data: Uint8Array): Promise<string[]> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(data));
  try {
    return (await extractText(pdf, { mergePages: false })).text;
  } finally {
    await pdf.loadingTask.destroy();
  }
}

/** Le contexte de la lecture : quatre lectures simples (entreprises, équipe, localités par pages, bibliothèque de l'entreprise). */
export async function lireLeContexte(admin: Admin, companyId: string | null): Promise<ContexteDeLecture> {
  const [entreprises, profils] = await Promise.all([admin.from("companies").select("name"), admin.from("profiles").select("full_name")]);
  // Sans la liste des entreprises ou de l'équipe, un devis du groupe ou un nom connu passerait : on ne lit pas à l'aveugle.
  if (entreprises.error || profils.error) throw new Error("Les entreprises ou l'équipe n'ont pas pu être lues : relancez la lecture.");
  const localites = new Set<string>();
  for (let de = 0; de < 20_000; de += 1000) {
    const { data, error } = await admin.from("npa_localites").select("localite").order("npa").order("localite").order("canton").range(de, de + 999);
    if (error) break;
    for (const l of data ?? []) localites.add(cleDeLocalite(l.localite));
    if (!data || data.length < 1000) break;
  }
  const motsCourants = new Set(MOTS_COURANTS);
  if (companyId) for (const m of motsDesDesignations((await loadPriceItems(admin, companyId)).map((i) => i.designation))) motsCourants.add(m);
  return {
    groupe: acheteursDuGroupe((entreprises.data ?? []).map((c) => c.name)),
    personnes: (profils.data ?? []).map((p) => p.full_name ?? "").filter(Boolean),
    localites,
    motsCourants,
  };
}

async function lireLeFichier(admin: Admin, c: Extract<ChargeDevisRecu, { sorte: "lire" }>): Promise<Uint8Array> {
  const { data, error } = await admin.storage.from(SEAU_DEVIS_RECUS).download(cheminDuFichier(c));
  if (error || !data) throw new Error("Le fichier déposé n'est plus là : déposez-le à nouveau.");
  const octets = new Uint8Array(await data.arrayBuffer());
  if (createHash("md5").update(octets).digest("hex") !== c.md5) throw new Error("Le fichier déposé ne correspond pas à son empreinte : déposez-le à nouveau.");
  return octets;
}

async function garder(admin: Admin, jobId: string, nom: string, g: LecturesGardees) {
  const { error } = await admin.from("jobs").update({ result: { nom, lectures: g } as unknown as Json }).eq("id", jobId).eq("status", "running");
  if (error) console.error("Devis à comparer : lecture non gardée dans la tâche", error.message);
}

function lecturesGardees(avant: unknown, md5: string): LecturesGardees {
  const g = (avant as { lectures?: LecturesGardees } | null | undefined)?.lectures;
  return g && g.md5 === md5 ? g : { md5 };
}

/** Une lecture payée → le devis contrôlé, avec le contexte. */
export function controler(p: LecturePayee | undefined | null, ctx: ContexteDeLecture): ResultatLecture {
  if (!p || p.coupee || !p.brut) return { erreur: p?.coupee ? "réponse coupée" : "rien n'a pu être lu" };
  const l = lireReponseDevis(p.brut);
  return "erreur" in l ? l : fabriquerDevis(l, { groupe: ctx.groupe, personnes: ctx.personnes, localites: ctx.localites, motsCourants: ctx.motsCourants });
}

/** Lit une tâche « lire » de bout en bout (voir l'en-tête). */
export async function runDevisRecu(
  admin: Admin,
  { jobId, payload, avant, auteur }: { jobId: string; payload: unknown; avant?: unknown; auteur: string | null },
  deps: DependancesDevisRecu = {},
): Promise<ResultatDevisRecu> {
  const c = chargeLue(payload);
  if (!c) throw new Error("Tâche illisible : déposez le devis à nouveau.");
  if (!auteur) throw new Error("La tâche n'a pas d'auteur : déposez le devis à nouveau (réservé aux administrateurs).");
  if (c.sorte === "rapprocher") {
    const rapprochement = await rapprocherUneComparaison(admin, c.comparaisonId, auteur, deps);
    return { issue: "rapproche", comparaisonId: c.comparaisonId, rapprochement };
  }
  const nom = c.nom;
  const chemin = cheminDuFichier(c);

  // 1. Déjà là : rien n'est lu ni payé.
  const deja = await admin.from("devis_recus").select("id").eq("empreinte_fichier", c.md5).maybeSingle();
  if (deja.error) throw new Error("La base n'a pas pu être lue : relancez la lecture.");
  if (deja.data) {
    const ouverte = await ouvrirEtRapprocher(admin, deja.data.id, c, auteur, deps);
    return { issue: "deja", devisId: deja.data.id, ...ouverte, nom };
  }

  const ctx = deps.contexte ?? (await lireLeContexte(admin, c.companyId));
  const lire = deps.lire ?? lireDevisIA;
  const compter = deps.compter ?? compterParDefaut;
  let g = lecturesGardees(avant, c.md5);
  let fichier: FichierDevis | null = null;
  const leFichier = async () => (fichier ??= { mediaType: TYPE_DE_L_EXTENSION[c.ext], data: await lireLeFichier(admin, c) });
  const appeler = async (sorte: "lecture" | "relecture", modele: string, sortie: number, tranche?: TexteDeTranche): Promise<LecturePayee> => {
    const f = tranche ? undefined : await leFichier();
    const jetons = await compter(requeteDevis({ modele, fichier: f, tranche, groupe: ctx.groupe, effort: "low" }));
    const { valeur, cout, modele: repondu, depense } = await payer(admin, sorte, modele, coutAuPire(modele, jetons, sortie), async () => {
      const r = await lire({ modele, fichier: f, tranche, groupe: ctx.groupe, effort: "low", maxTokens: sortie, repli: false }, { signal: AbortSignal.timeout(LECTURE_IA_MAX_MS) });
      return { valeur: r, usage: r.usage, modele: r.model };
    });
    return { brut: valeur.brut, modele: repondu, cout_usd: cout, depense, ...(valeur.stopReason === "max_tokens" ? { coupee: true } : {}) };
  };

  let retenue: ResultatLecture;
  let lectures = 0;
  let tranchesLues: number | undefined;
  try {
    // 4. La première lecture (reprise si elle a déjà été payée).
    if (!g.premiere) {
      g = { ...g, premiere: await appeler("lecture", DEVIS_RECU_MODEL, SORTIE_LECTURE) };
      await garder(admin, jobId, nom, g);
    }
    lectures = 1;
    if (g.premiere!.coupee) {
      // Une réponse coupée : lecture par tranches de pages (le texte du PDF), recollée et contrôlée par les totaux.
      if (c.ext !== "pdf") return { issue: "illisible", pourquoi: "Ce devis est trop long pour être lu d'un coup sur une photo : déposez-le en PDF, ou en plusieurs photos.", nom };
      const textes = await (deps.textesDesPages ?? textesParDefaut)(await leFichier().then((f) => f.data));
      const tranches = tranchesDe(textes.length);
      if (!tranches) return { issue: "illisible", pourquoi: "Ce devis est trop long, même par tranches : déposez-le en plusieurs fichiers.", nom };
      const deTexte = tranches.map((t) => textes.slice(t.de - 1, t.a).join("\n\n"));
      if (deTexte.some((t) => t.replace(/\s+/g, "").length < TEXTE_MIN)) {
        return { issue: "illisible", pourquoi: "Ce devis est trop long pour être lu d'un coup, et ses pages n'ont pas de texte (un scan) : déposez-le en plusieurs fichiers.", nom };
      }
      const faites = [...(g.tranches ?? [])];
      for (let i = faites.length; i < tranches.length; i++) {
        faites.push(await appeler("lecture", DEVIS_RECU_MODEL, SORTIE_LECTURE, { texte: deTexte[i], demande: demandeDeTranche(tranches[i], textes.length) }));
        g = { ...g, tranches: faites };
        await garder(admin, jobId, nom, g);
      }
      if (faites.some((t) => t.coupee || !t.brut)) return { issue: "illisible", pourquoi: "Une tranche de pages n'a pas pu être lue en entier : déposez le devis en plusieurs fichiers.", nom };
      const lus = faites.map((t) => lireReponseDevis(t.brut));
      const collees = lus.every((l) => !("erreur" in l)) ? recoller(lus as Exclude<(typeof lus)[number], { erreur: string }>[]) : null;
      retenue = collees ? fabriquerDevis(collees, { groupe: ctx.groupe, personnes: ctx.personnes, localites: ctx.localites, motsCourants: ctx.motsCourants }) : { erreur: "une tranche illisible" };
      tranchesLues = tranches.length;
    } else {
      retenue = controler(g.premiere, ctx);
      // Une seconde lecture seulement si la première ne rend pas les totaux justes (et pas pour « pas un devis » sûr).
      if (rangDeLecture(retenue) < 5 && g.seconde === undefined) {
        try {
          g = { ...g, seconde: await appeler("relecture", DEVIS_RECU_MODEL_RELECTURE, SORTIE_RELECTURE) };
        } catch (e) {
          if (e instanceof PlafondAtteint) g = { ...g, seconde: null };
          else {
            console.error("Devis à comparer : seconde lecture impossible", phraseDeLIA(e));
            g = { ...g, seconde: null };
          }
        }
        await garder(admin, jobId, nom, g);
      }
      if (g.seconde) {
        lectures = 2;
        const r2 = controler(g.seconde, ctx);
        if (rangDeLecture(r2) > rangDeLecture(retenue)) retenue = r2;
      }
    }
  } catch (e) {
    // Plafond atteint : un échec (relançable ; les lectures déjà payées sont gardées dans la tâche), avec ce qu'il faut faire.
    if (e instanceof PlafondAtteint) throw new Error(PLAFOND_ATTEINT_LECTURE);
    throw new Error(phraseDeLIA(e));
  }
  const cout = [g.premiere, g.seconde, ...(g.tranches ?? [])].reduce((t, x) => t + (x?.cout_usd ?? 0), 0);
  const modele = g.seconde && lectures === 2 ? g.seconde.modele : g.premiere!.modele;

  // 5. Pas un devis, ou illisible : rien n'est écrit, le fichier ne sert plus.
  if ("pasUnDevis" in retenue) {
    await supprimerDuStockage(admin.storage.from(SEAU_DEVIS_RECUS), [chemin], "devis à comparer : pas un devis");
    return { issue: "pas_un_devis", pourquoi: retenue.pasUnDevis, nom, cout_usd: cout };
  }
  if ("erreur" in retenue) {
    await supprimerDuStockage(admin.storage.from(SEAU_DEVIS_RECUS), [chemin], "devis à comparer : illisible");
    return { issue: "illisible", pourquoi: "Rien n'a pu être lu sur ce document.", nom, cout_usd: cout };
  }

  // 6. La seule porte d'écriture ; puis la comparaison et le rapprochement.
  const devisId = await enregistrer(admin, retenue.devis, c, modele, cout, auteur);
  // Les dépenses de cette lecture (soldées avant l'enregistrement) reliées au devis lu.
  const depenses = [g.premiere, g.seconde, ...(g.tranches ?? [])].map((x) => x?.depense).filter((x): x is string => Boolean(x));
  if (depenses.length > 0) {
    const { error: e } = await admin.rpc("devis_recus_depenses_relier", { p_depenses: depenses.slice(0, 50), p_devis: devisId.id });
    if (e) console.error("Devis à comparer : dépenses non reliées au devis", e.message);
  }
  // Déposé depuis la fiche d'un architecte : le devis lu lui est relié (un nouveau devis seulement ; un devis déjà là garde son lien).
  if (c.architecteId && !devisId.double) {
    const { error: e } = await admin.rpc("devis_recu_relier", { p_devis: devisId.id, p_architecte: c.architecteId, p_lien: "architecte", p_auteur: auteur });
    if (e) console.error("Devis à comparer : devis non relié à l'architecte", e.code ?? "", e.message);
  }
  if (devisId.double) {
    const ouverte = await ouvrirEtRapprocher(admin, devisId.id, c, auteur, deps);
    return { issue: "deja", devisId: devisId.id, ...ouverte, nom, cout_usd: cout };
  }
  const ouverte = await ouvrirEtRapprocher(admin, devisId.id, c, auteur, deps);
  const d = retenue.devis;
  // Rien du devis lui-même dans le résultat (ni entreprise, ni date, ni nature) : le devisId suffit à l'écran.
  return {
    issue: "lu",
    devisId: devisId.id,
    ...ouverte,
    elements: d.lignes.length,
    totaux: d.verdict,
    lectures,
    ...(tranchesLues ? { tranches: tranchesLues } : {}),
    nom,
    cout_usd: Math.round(cout * 1e6) / 1e6,
  };
}

/** devis_recu_enregistrer : la lecture (sans chapitres ni lignes) et les deux tableaux ; rend l'identifiant, ou « double ». */
async function enregistrer(admin: Admin, d: DevisLu, c: Extract<ChargeDevisRecu, { sorte: "lire" }>, modele: string, cout: number, auteur: string): Promise<{ id: string; double: boolean }> {
  const { chapitres, lignes, ...document } = d;
  const { data, error } = await admin.rpc("devis_recu_enregistrer", {
    p_document: { ...document, empreinte_fichier: c.md5, chemin_fichier: cheminDuFichier(c), modele, cout_usd: Math.min(Math.round(cout * 1e6) / 1e6, 100), project_id: c.projectId } as unknown as Json,
    p_chapitres: chapitres as unknown as Json,
    p_lignes: lignes as unknown as Json,
    p_auteur: auteur,
  });
  if (error) throw new Error(refusDeLaBase(error));
  const r = (data ?? {}) as { id?: string; action?: string };
  if (!r.id) throw new Error("La base n'a rien rendu : relancez la lecture.");
  return { id: r.id, double: r.action === "double" };
}

/** Ouvre la comparaison demandée au dépôt, et la rapproche si elle ne l'est pas encore. */
async function ouvrirEtRapprocher(
  admin: Admin,
  devisId: string,
  c: Extract<ChargeDevisRecu, { sorte: "lire" }>,
  auteur: string,
  deps: DependancesDevisRecu,
): Promise<{ comparaisonId: string | null; rapprochement: Rapprochement | null }> {
  const { data, error } = await admin.rpc("devis_recu_comparaison", { p_devis: devisId, p_company: c.companyId, p_cible: c.cible, p_quote: c.quoteId ?? undefined, p_auteur: auteur });
  if (error) return { comparaisonId: null, rapprochement: { refus: refusDeLaBase(error) } };
  const id = (data as { id?: string } | null)?.id ?? null;
  if (!id) return { comparaisonId: null, rapprochement: null };
  const deja = await admin.from("devis_recus_rapprochements").select("rang", { count: "exact", head: true }).eq("comparaison_id", id);
  if ((deja.count ?? 0) > 0) return { comparaisonId: id, rapprochement: null };
  const rapprochement = await rapprocherUneComparaison(admin, id, auteur, deps).catch((e) => ({ refus: (e as Error).message }));
  return { comparaisonId: id, rapprochement };
}

/**
 * Rapproche une comparaison de ses postes (voir l'en-tête), et l'écrit par devis_recu_rapprocher (qui remplace les
 * rapprochements précédents). Rend le compte, ou le refus en mots (plafond, panne).
 */
export async function rapprocherUneComparaison(admin: Admin, comparaisonId: string, auteur: string, deps: DependancesDevisRecu = {}): Promise<Rapprochement> {
  const { data: comp, error } = await admin.from("devis_recus_comparaisons").select("id, devis_id, company_id, cible, quote_id, devis_efface_le").eq("id", comparaisonId).maybeSingle();
  if (error || !comp) return { refus: "Comparaison introuvable." };
  if (comp.devis_efface_le) return { refus: "Votre devis a été effacé : cette comparaison se lit seulement." };
  const [d, ch, li] = await Promise.all([
    admin.from("devis_recus").select("*").eq("id", comp.devis_id).maybeSingle(),
    admin.from("devis_recus_chapitres").select("*").eq("devis_id", comp.devis_id),
    admin.from("devis_recus_lignes").select("*").eq("devis_id", comp.devis_id).order("rang").limit(1500),
  ]);
  if (d.error || !d.data || ch.error || li.error) return { refus: "Le devis reçu n'a pas pu être lu." };
  const devis = devisDeLaBase(d.data, ch.data ?? [], li.data ?? []);
  const postes = await postesDeLaCible(admin, comp);
  const origine = comp.cible === "devis" ? ("devis" as const) : ("bibliotheque" as const);
  const identiques = rapprochementsIdentiques(devis.lignes, postes, origine);
  const trouves: Map<number, RapprochementTrouve>[] = [];
  try {
    // Par l'IA, pour les lignes chiffrées que la passe sans IA n'a pas trouvées.
    const aDonner = positionsPourLeRapprochement(devis.lignes, devis.chapitres, new Set(identiques.keys()));
    if (aDonner.length > 0 && postes.length > 0) {
      // Au prix du modèle que matchPositions appelle vraiment (ESTIMATE_MODEL ; avec repli du service s'il n'est pas un Haiku).
      const appels = Math.ceil(aDonner.length / POSITIONS_PAR_APPEL);
      const pire = appels * coutAuPire(ESTIMATE_MODEL, Math.min(postes.length, MAX_LIBRARY) * 45 + POSITIONS_PAR_APPEL * 80, 12_000, { repli: !ESTIMATE_MODEL.startsWith("claude-haiku") });
      const { valeur } = await payer(admin, "rapprochement", ESTIMATE_MODEL, pire, async () => {
        const r = await (deps.rapprocherIA ?? matchPositions)(aDonner, postes.map((p) => ({ id: p.id, cfc: null, designation: p.designation, unit: p.unite, unit_price: p.prix })), Date.now() + 5 * 60_000);
        return { valeur: r.positions, usage: { input: r.usage.input, output: r.usage.output, cacheEcrit: 0, cacheLu: 0 }, modele: r.model ?? ESTIMATE_MODEL };
      });
      trouves.push(rapprochementsDeLIA(valeur, postes, origine));
    }
    // Les chapitres au forfait d'un devis reçu comparé à un de ses devis : ses postes rangés sous les chapitres.
    const chapitres = devis.lignes.filter((l) => l.niveau === "chapitre" && l.montant !== null);
    if (origine === "devis" && chapitres.length > 0 && postes.length > 0) {
      const req = requeteRangement(postes, chapitres);
      const jetons = deps.compter ? await deps.compter(req) : postes.length * 30 + chapitres.length * 120 + 1500;
      const { valeur } = await payer(admin, "chapitres", req.model, coutAuPire(req.model, jetons, 8_000), async () => {
        const r = await (deps.ranger ?? rangerSousLesChapitres)(postes, chapitres);
        return { valeur: r.rangement, usage: r.usage, modele: r.modele };
      });
      // Le rangement donne l'index d'un élément-chapitre dans `chapitres` ; compositionsParChapitre attend le rang du chapitre.
      const parRangDeChapitre = new Map([...valeur].map(([poste, i]) => [poste, chapitres[i].chapitre!]));
      trouves.push(compositionsParChapitre(devis.lignes, postes, parRangDeChapitre).rapprochements);
    }
  } catch (e) {
    if (!(e instanceof PlafondAtteint)) console.error("Devis à comparer : rapprochement par l'IA impossible", (e as Error).message);
    // Les rapprochements sans IA sont gardés ; le refus est dit.
    const sansIA = reunir(identiques);
    await ecrireRapprochements(admin, comparaisonId, sansIA, auteur);
    await recalculerEtPoserLeResume(admin, comparaisonId, devis, postes, auteur).catch(() => false);
    return { refus: e instanceof PlafondAtteint ? e.message : "Le rapprochement par l'IA n'a pas pu se faire : relancez-le depuis la comparaison." };
  }
  const tous = reunir(identiques, ...trouves);
  await ecrireRapprochements(admin, comparaisonId, tous, auteur);
  // Le résumé pour la liste (verdict, part comparée, lignes sans prix) : calculé ici, gardé par la base.
  await recalculerEtPoserLeResume(admin, comparaisonId, devis, postes, auteur).catch(() => false);
  const elements = devis.lignes.filter((l) => l.prix_unitaire !== null && l.sorte !== "deduction").length;
  return { trouves: [...tous.values()].filter((x) => x.confiance === "identique" || x.confiance === "haute").length, elements, peuSurs: [...tous.values()].filter((x) => x.confiance === "moyenne" || x.confiance === "faible").length };
}

async function ecrireRapprochements(admin: Admin, comparaisonId: string, r: ReadonlyMap<number, RapprochementTrouve>, auteur: string) {
  const { error } = await admin.rpc("devis_recu_rapprocher", { p_comparaison: comparaisonId, p_lignes: rapprochementsPourLaBase(r) as unknown as Json, p_auteur: auteur });
  if (error) throw new Error(refusDeLaBase(error));
}

// ---------------------------------------------------------------------------------------------------------------------------
// Le ménage du matin (tâche « daily »).

export const LECTURE_INTERROMPUE = "La lecture a été interrompue avant la fin : relancez-la.";
export const LECTURE_PAS_PARTIE = "La lecture n'a pas démarré : relancez-la.";

/**
 * Les tâches restées « en cours » (fonction coupée) ou « en file » (la fonction de fond n'a pas été déclenchée) au-delà de
 * LECTURE_BLOQUEE_MS passent en échec, relançable ; rend leur nombre. Sans cela, une tâche en file garderait son fichier
 * bloqué pour toujours (une seule tâche par fichier).
 */
export async function interrompreLesLecturesBloquees(admin: Admin, maintenant = Date.now()): Promise<number> {
  const limite = new Date(maintenant - LECTURE_BLOQUEE_MS).toISOString();
  const fin = new Date(maintenant).toISOString();
  const [coupees, enFile] = await Promise.all([
    admin.from("jobs").update({ status: "error", error: LECTURE_INTERROMPUE, finished_at: fin }).eq("type", "devis_recu").eq("status", "running").lt("started_at", limite).select("id"),
    admin.from("jobs").update({ status: "error", error: LECTURE_PAS_PARTIE, finished_at: fin }).eq("type", "devis_recu").eq("status", "queued").lt("created_at", limite).select("id"),
  ]);
  if (coupees.error) throw new Error(coupees.error.message);
  if (enFile.error) throw new Error(enFile.error.message);
  return (coupees.data?.length ?? 0) + (enFile.data?.length ?? 0);
}

/**
 * Le ménage du matin : efface le nom d'origine, les lectures brutes et les phrases de TOUTES les tâches finies (une tâche
 * réussie n'en garde déjà plus ; une tâche en échec les gardait pour une relance sans repayer) : 500 par matin au plus.
 */
export async function effacerNomsDesDevis(admin: Admin, maintenant = Date.now()): Promise<number> {
  const { data, error } = await admin
    .from("jobs")
    .select("id, payload, result")
    .eq("type", "devis_recu")
    .in("status", ["done", "error"])
    .lt("finished_at", new Date(maintenant).toISOString())
    .or("payload->>nom.not.is.null,result->>nom.not.is.null,result->>lectures.not.is.null,result->>pourquoi.not.is.null")
    .limit(500);
  if (error) throw new Error(error.message);
  let n = 0;
  for (const j of data ?? []) {
    const propre = sansDonneesDuDevis(j.payload, j.result);
    const { error: e } = await admin.from("jobs").update({ payload: propre.payload as NonNullable<Json>, result: propre.result as Json }).eq("id", j.id);
    if (!e) n++;
  }
  return n;
}

/**
 * Effacer un devis reçu efface aussi ses tâches finies (« gardé jusqu'à ce qu'un administrateur l'efface » vaut pour tout) :
 * celles qui l'ont lu (empreinte du fichier, ou son identifiant dans le résultat) et celles qui ont rapproché ses comparaisons.
 * Une tâche encore en file ou en cours n'est pas touchée. Rend le nombre de tâches effacées.
 */
export async function effacerLesTachesDuDevis(admin: Admin, d: { devisId: string; md5: string; comparaisons: readonly string[] }): Promise<number> {
  const uuid = /^[0-9a-f-]{36}$/i;
  if (!uuid.test(d.devisId) || !/^[0-9a-f]{32}$/.test(d.md5) || !d.comparaisons.every((c) => uuid.test(c))) throw new Error("Devis illisible.");
  const filtres = [`payload->>md5.eq.${d.md5}`, `result->>devisId.eq.${d.devisId}`, ...(d.comparaisons.length ? [`payload->>comparaisonId.in.(${d.comparaisons.join(",")})`] : [])];
  const { data, error } = await admin.from("jobs").delete().eq("type", "devis_recu").in("status", ["done", "error"]).or(filtres.join(",")).select("id");
  if (error) throw new Error(error.message);
  return data?.length ?? 0;
}

/** Les fichiers du seau qu'aucune lecture ne cite (devis_recus_fichiers_orphelins, plus d'un jour) : retirés. */
export async function nettoyerLeSeauDesDevis(admin: Admin): Promise<number> {
  const { data, error } = await admin.rpc("devis_recus_fichiers_orphelins", {});
  if (error) throw new Error(error.message);
  const chemins = ((data ?? []) as unknown as string[]).filter((x) => typeof x === "string" && /^[0-9a-f]{32}\.(pdf|jpg|jpeg|png|webp)$/.test(x));
  if (chemins.length === 0) return 0;
  return (await supprimerDuStockage(admin.storage.from(SEAU_DEVIS_RECUS), chemins, "ménage du seau des devis à comparer")).supprimes;
}

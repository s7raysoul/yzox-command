import type { SupabaseClient } from "@supabase/supabase-js";
import { loadPriceItems } from "@/estimates/library";
import type { Database } from "@/lib/database.types";
import { articlesDeLaConsigne, calculerLaProposition, lireLaReponse, TOUT_LE_DEVIS, type Intention, type Portee, type Proposition, type Selection, type SuiteDeConsigne } from "./consigne";
import type { demanderALIA, ReponseDeLIA } from "./consigne-ia";
import { demandeDeLaConsigne } from "./consigne-doublure";
import { empreinteDesPostes } from "./empreinte";
import { readPositions, remiseDuDevis, type QuotePosition } from "./positions";

// La tâche de fond d'une consigne à l'IA sur un devis (tout le devis, un poste, ou ajout seulement) : une tâche « quote » dont la charge porte `consigne` (sans migration :
// la contrainte jobs_type_check reste la même). Elle lit le devis et la bibliothèque (lecture seule, clé de service), demande
// la proposition à l'IA, la contrôle, et la rend comme résultat de la tâche (jobs.result) : rien n'est écrit dans le devis.
// Aucun import de Next (src/jobs/fonctions-sans-next.test.ts).

type Admin = SupabaseClient<Database>;

/** Ce que porte la tâche : la consigne, la version et l'empreinte des postes lus par l'écran. */
export type ChargeConsigne = {
  texte: string;
  version: number;
  empreinte: string;
  suite?: SuiteDeConsigne | null;
  /**
   * Une réponse à une question de l'IA : la demande de départ du patron (la première de la suite, même après plusieurs
   * questions), pour que l'écran montre « Votre demande » puis « Votre réponse ». Absente : une demande neuve.
   */
  depart?: string;
  /** Ce que la consigne peut changer ; absente (tâches d'avant) : tout le devis. */
  portee?: Portee;
  /** L'entrée d'où vient le patron (« Ajouter avec l'IA ») : une indication pour l'IA, jamais une limite. Absente : aucune. */
  intention?: Intention;
  /** Portée « un poste » : sa désignation au moment de la consigne (« Réessayer » vérifie que le poste n'a pas bougé). */
  posteVise?: string;
  /** « Annuler » pendant la préparation : la proposition, quand elle arrivera, ne sera jamais montrée. */
  annuleeLe?: string;
  /** « Fermer » sur un échec ou sur « rien à changer » : la réponse est vue, aucun appareil ne la remontre. */
  ecarteeLe?: string;
};

/** Le temps laissé à l'IA : moins que les 15 minutes d'une tâche de fond (une réponse de 100 changements écrit environ 12 000 jetons, réflexion en plus). */
export const DELAI_CONSIGNE_MS = 10 * 60_000;

/** Ce qu'écrit la tâche dans jobs.result, puis ce qu'y ajoutent « Appliquer », « Annuler » et « Revenir en arrière ». */
export type ResultatConsigne = {
  consigne: true;
  etat: "prete" | "question" | "sans_effet" | "appliquee" | "annulee" | "defaite";
  proposition?: Proposition;
  question?: string;
  /** Les réponses à toucher de la question (lireLesChoix) ; absentes dans les tâches d'avant. */
  choix?: string[];
  resume?: string;
  nonFait?: string[];
  /** « Rien à changer » sur un poste : la demande allait au-delà (l'écran offre « Le faire sur tout le devis »). */
  depasseLaPortee?: boolean;
  model?: string;
  usage?: ReponseDeLIA["usage"];
  /** « Appliquer » : quand, la version écrite, l'empreinte des postes écrits, et les postes d'avant (pour revenir en arrière). */
  appliqueeLe?: string;
  versionEcrite?: number;
  empreinteEcrite?: string;
  avant?: QuotePosition[];
  /** Ce que le patron a gardé, et les quantités et prix qu'il a donnés, au geste « Appliquer ». */
  selection?: Selection;
  annuleeLe?: string;
  defaiteLe?: string;
};

/** L'empreinte des postes d'une consigne : celle des postes relus (readPositions), la même à la proposition et à l'application. */
export function empreinteDeLaConsigne(positions: unknown): string {
  return empreinteDesPostes(readPositions(positions));
}

export const DEVIS_CHANGE_PENDANT = "Le devis a été modifié pendant la préparation de la proposition : redonnez la demande.";
export const LECTURE_EN_COURS = "L'IA lit les plans de ce devis : attendez la fin de la lecture, puis donnez votre demande.";

export const RELECTURE_IMPOSSIBLE = "La proposition n'a pas pu être préparée : réessayez.";

/**
 * La marque « Arrêter l'IA » de la tâche, relue (une lecture de la table des tâches, par sa clé ; aucune fonction de la base).
 * Une lecture manquée lève : dans le doute, l'IA n'est pas appelée (le patron peut réessayer, rien n'est payé pour rien).
 */
async function annulationDeLaTache(admin: Admin, jobId: string): Promise<string | null> {
  const { data, error } = await admin.from("jobs").select("payload").eq("id", jobId).maybeSingle();
  if (error || !data) throw new Error(RELECTURE_IMPOSSIBLE);
  const annuleeLe = (data.payload as { consigne?: { annuleeLe?: unknown } } | null)?.consigne?.annuleeLe;
  return typeof annuleeLe === "string" && annuleeLe ? annuleeLe : null;
}

/**
 * Prépare la proposition d'une consigne. `demander` : l'appel à l'IA (les tests passent une réponse enregistrée, jamais un
 * appel réel) ; absent, l'IA, ou en développement la doublure à réponses enregistrées (consigne-doublure.ts). Lève avec une
 * phrase pour le patron (la tâche passe en erreur, l'écran dit « échec »).
 */
export async function runConsigne(
  admin: Admin,
  { quoteId, consigne, jobId }: { quoteId: string; consigne: ChargeConsigne; jobId?: string },
  { demander = demandeDeLaConsigne(), maintenant = Date.now }: { demander?: typeof demanderALIA; maintenant?: () => number } = {},
): Promise<ResultatConsigne> {
  // « Arrêter l'IA » avant même la prise de la tâche : rien n'est lu, rien n'est demandé à l'IA.
  if (consigne.annuleeLe) return { consigne: true, etat: "annulee", annuleeLe: consigne.annuleeLe };
  const { data: quote } = await admin
    .from("quotes")
    .select("status, version, positions, company_id, discount_kind, discount_value, cash_discount_percent, cash_discount_days, companies(name, cfc_codes, activity_description)")
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote?.companies) throw new Error("Devis introuvable (supprimé entre-temps).");
  if (quote.status === "processing") throw new Error(LECTURE_EN_COURS);
  if (quote.status !== "done") throw new Error("Le devis n'est pas prêt.");
  const positions = readPositions(quote.positions);
  if (quote.version !== consigne.version || empreinteDesPostes(positions) !== consigne.empreinte) throw new Error(DEVIS_CHANGE_PENDANT);
  const portee = consigne.portee ?? TOUT_LE_DEVIS;
  // Un seul poste : son rang doit exister (le devis est celui de la consigne : même version, mêmes postes).
  if (portee.sorte === "poste" && !(Number.isInteger(portee.rang) && portee.rang >= 0 && portee.rang < positions.length)) throw new Error("Poste introuvable : redonnez la demande.");
  // La bibliothèque de l'entreprise, lue seulement : price_items n'est jamais écrite.
  const articles = articlesDeLaConsigne(await loadPriceItems(admin, quote.company_id));
  // « Arrêter l'IA » a pu passer pendant ces lectures : la marque relue juste avant l'appel (payant), qui ne part pas si elle
  // est posée. Une marque posée après ce point ne l'arrête plus : sa réponse sera ignorée (etatDeLaConsigne), l'écran le dit.
  if (jobId) {
    const annuleeLe = await annulationDeLaTache(admin, jobId);
    if (annuleeLe) return { consigne: true, etat: "annulee", annuleeLe };
  }
  const reponse = await demander({
    entreprise: quote.companies,
    positions,
    articles,
    consigne: consigne.texte,
    suite: consigne.suite ?? null,
    portee,
    intention: consigne.intention === "ajout" ? "ajout" : null,
    deadline: maintenant() + DELAI_CONSIGNE_MS,
  });
  const lue = lireLaReponse(reponse.brut, positions, articles, portee);
  if ("error" in lue) throw new Error(lue.error);
  const issue = calculerLaProposition({ positions, version: quote.version, empreinte: consigne.empreinte, consigne: consigne.texte, portee, remise: remiseDuDevis(quote) }, lue);
  return { consigne: true, ...issue, model: reponse.model, usage: reponse.usage };
}

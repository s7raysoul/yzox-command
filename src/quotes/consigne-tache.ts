import type { SupabaseClient } from "@supabase/supabase-js";
import { loadPriceItems } from "@/estimates/library";
import type { Database } from "@/lib/database.types";
import { articlesDeLaConsigne, calculerLaProposition, lireLaReponse, TOUT_LE_DEVIS, type Portee, type Proposition, type Selection, type SuiteDeConsigne } from "./consigne";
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
  /** Ce que la consigne peut changer ; absente (tâches d'avant) : tout le devis. */
  portee?: Portee;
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

export const DEVIS_CHANGE_PENDANT = "Le devis a été modifié pendant la préparation de la proposition : redonnez la consigne.";
export const LECTURE_EN_COURS = "L'IA lit les plans de ce devis : attendez la fin de la lecture, puis donnez votre consigne.";

/**
 * Prépare la proposition d'une consigne. `demander` : l'appel à l'IA (les tests passent une réponse enregistrée, jamais un
 * appel réel) ; absent, l'IA, ou en développement la doublure à réponses enregistrées (consigne-doublure.ts). Lève avec une
 * phrase pour le patron (la tâche passe en erreur, l'écran dit « échec »).
 */
export async function runConsigne(
  admin: Admin,
  { quoteId, consigne }: { quoteId: string; consigne: ChargeConsigne },
  { demander = demandeDeLaConsigne(), maintenant = Date.now }: { demander?: typeof demanderALIA; maintenant?: () => number } = {},
): Promise<ResultatConsigne> {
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
  if (portee.sorte === "poste" && !(Number.isInteger(portee.rang) && portee.rang >= 0 && portee.rang < positions.length)) throw new Error("Poste introuvable : redonnez la consigne.");
  // La bibliothèque de l'entreprise, lue seulement : price_items n'est jamais écrite.
  const articles = articlesDeLaConsigne(await loadPriceItems(admin, quote.company_id));
  const reponse = await demander({
    entreprise: quote.companies,
    positions,
    articles,
    consigne: consigne.texte,
    suite: consigne.suite ?? null,
    portee,
    deadline: maintenant() + DELAI_CONSIGNE_MS,
  });
  const lue = lireLaReponse(reponse.brut, positions, articles, portee);
  if ("error" in lue) throw new Error(lue.error);
  const issue = calculerLaProposition({ positions, version: quote.version, empreinte: consigne.empreinte, consigne: consigne.texte, portee, remise: remiseDuDevis(quote) }, lue);
  return { consigne: true, ...issue, model: reponse.model, usage: reponse.usage };
}

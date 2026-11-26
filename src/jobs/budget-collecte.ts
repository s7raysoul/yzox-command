import type { CollectePartielle, RunSummary } from "@/collectors/run";
import type { AnalysisSummary } from "@/analysis/analyze";

// Le temps d'une tâche « collect » (une source), mesuré depuis son début. Chez l'hébergeur, une fonction d'arrière-plan est
// coupée à 15 minutes sans rien écrire (panne du 24.11.2026 : Vaud a passé 14 minutes chez le service des communes, la tâche a
// été coupée pendant le tri, ni le contrôle des notes ni l'alerte du matin ne sont partis). Chaque étape a donc son heure de fin,
// et ce qui n'a pas été fait à temps est repris au passage suivant :
//
//   0 → 8 min    lectures chez la source (avis, avis PDF, communes) ; à 8 min plus aucune requête ne part. Les avis déjà lus
//                sont enregistrés ; une source qui n'a pas fini de répondre n'enregistre rien et sera relue en entier.
//   → 11 min     tri par l'IA : plus aucun nouvel avis envoyé après 11 min ;
//   → 12 min     un appel encore en cours est interrompu (rien d'enregistré pour lui : il reste dans projects_to_analyze, sa
//                réservation est rendue à la fin du tri, analyse_rendre).
//   → 14 min     écriture du résultat, alerte du lot (quelques secondes), contrôle des notes (une trentaine de secondes en
//                production) : aucune tranche ne commence après 14 min.
//   15 min       la coupure de l'hébergeur : une minute de marge.
//
// Un passage à la demande (« Lancer la collecte ») suit les mêmes heures. En local, rien ne coupe la tâche, mais les heures
// valent quand même (le même code partout).

export const LIMITE_HEBERGEUR_MS = 15 * 60_000;
export const FIN_DES_LECTURES_MS = 8 * 60_000;
export const DERNIER_TRI_MS = 11 * 60_000;
export const FIN_DU_TRI_MS = 12 * 60_000;
export const FIN_DES_NOTES_MS = 14 * 60_000;

/** Les heures de fin d'une tâche « collect » commencée à `debut` (millisecondes). */
export function heuresDeLaCollecte(debut: number) {
  return {
    lectures: debut + FIN_DES_LECTURES_MS,
    dernierTri: debut + DERNIER_TRI_MS,
    tri: debut + FIN_DU_TRI_MS,
    notes: debut + FIN_DES_NOTES_MS,
  };
}

/**
 * Ce que le résultat d'une tâche « collect » dit d'une collecte incomplète (null : complète) : par source, la phrase du passage
 * partiel ou de l'échec ; pour le tri, les avis pas encore triés. Les nombres restent dans summaries et analysis.
 */
export type CollecteIncomplete = { partielle: true; reste: string[] };

const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;

export function collecteIncomplete(summaries: readonly Pick<RunSummary, "source" | "status" | "error" | "partielle">[], analysis: Pick<AnalysisSummary, "arrete" | "restants"> | null): CollecteIncomplete | null {
  const reste: string[] = [];
  for (const s of summaries) {
    if (s.status === "error") reste.push(`${s.source} : ${s.error ?? "échec"}`);
    else if (s.partielle) reste.push(`${s.source} : ${(s.partielle as CollectePartielle).detail}`);
  }
  const pasTries = pluriel(analysis?.restants ?? 0, "avis pas encore trié", "avis pas encore triés");
  if (analysis?.arrete === "temps") {
    reste.push(`tri : ${pasTries}, repris à la prochaine collecte`);
  } else if (analysis?.arrete === "base") {
    // La base n'a pas pu réserver les avis suivants (analyse_reserver : occupée, ou une erreur en route) : le tri s'est arrêté.
    reste.push(`tri : arrêté, la base ne répondait pas ; ${pasTries}, repris à la prochaine collecte`);
  } else if (analysis?.arrete === "ia") {
    // Un lot entier d'appels de suite sans rien d'enregistré : le service d'IA ne répondait plus.
    reste.push(`tri : arrêté, le service d'IA ne répondait pas ; ${pasTries}, repris à la prochaine collecte`);
  } else if (analysis?.arrete === "autre") {
    // L'heure atteinte alors qu'une autre collecte tenait encore des avis de la source : c'est elle qui les trie.
    const n = analysis.restants ?? 0;
    reste.push(`tri : ${n} avis ${n > 1 ? "sont" : "est"} encore en cours de tri par une autre collecte`);
  }
  return reste.length > 0 ? { partielle: true, reste } : null;
}

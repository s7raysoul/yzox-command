import { readFileSync } from "node:fs";
import { demanderALIA, type DemandeALIA, type ReponseDeLIA } from "./consigne-ia";

// La doublure de l'IA pour « Modifier avec l'IA », en développement seulement : la tâche de fond lit des réponses enregistrées
// dans un fichier au lieu d'appeler l'IA. Aucun client de l'IA n'est créé, aucune requête ne part : la clé n'est envoyée nulle
// part (on peut même la laisser vide). Sert aux essais au navigateur (docs/design.md, § 5 bis).
//
//   CONSIGNE_IA_DOUBLURE=<fichier.json> ANTHROPIC_API_KEY= pnpm dev --port 3106
//
// Refusée (l'IA normale reste) dès que l'application tourne chez l'hébergeur ou hors du poste de développement : construction
// de production, variables de Netlify ou d'AWS Lambda, adresse du site ou secret des tâches, base Supabase qui n'est pas locale.
// Aucun import de Next (src/jobs/fonctions-sans-next.test.ts).

export const VARIABLE_DOUBLURE = "CONSIGNE_IA_DOUBLURE";

type Env = Record<string, string | undefined>;

/**
 * Le fichier de la doublure, si elle est demandée et permise ; `refus` : demandée, mais refusée (et pourquoi) ; null : pas
 * demandée. Module pur (l'environnement est passé), testé.
 */
export function doublureDemandee(env: Env = process.env): { fichier: string } | { refus: string } | null {
  const fichier = (env[VARIABLE_DOUBLURE] ?? "").trim();
  if (!fichier) return null;
  if (env.NODE_ENV === "production") return { refus: "construction de production" };
  for (const v of ["NETLIFY", "NETLIFY_DEV", "CONTEXT", "SITE_ID", "DEPLOY_URL", "AWS_LAMBDA_FUNCTION_NAME", "LAMBDA_TASK_ROOT", "APP_URL", "JOB_SECRET"]) {
    if (env[v]) return { refus: `variable ${v} présente (hébergeur)` };
  }
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(env.NEXT_PUBLIC_SUPABASE_URL ?? "")) return { refus: "base Supabase qui n'est pas locale" };
  return { fichier };
}

/** La doublure est active (l'écran n'exige alors pas de clé de l'IA). */
export function doublureActive(env: Env = process.env): boolean {
  const d = doublureDemandee(env);
  return d !== null && "fichier" in d;
}

/**
 * Une réponse enregistrée : `si`, un morceau de la consigne (sans casse ni accents ; absent : toute consigne) ; `portee`, la
 * portée visée (absente : toutes) ; `attente_ms`, le temps de « réflexion » simulé (10 s au plus) ; `brut`, ce que l'IA
 * aurait rendu (la forme de SCHEMA_CONSIGNE, contrôlée ensuite comme une vraie réponse), ou `erreur`, la phrase d'un échec.
 */
export type ReponseEnregistree = { si?: string; portee?: "devis" | "poste" | "ajout"; attente_ms?: number; brut?: unknown; erreur?: string };

const sansAccents = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** La première réponse du fichier qui convient à la demande (module pur). */
export function reponsePour(reponses: readonly ReponseEnregistree[], d: Pick<DemandeALIA, "consigne" | "portee">): ReponseEnregistree | null {
  const consigne = sansAccents(d.consigne);
  const portee = d.portee?.sorte ?? "devis";
  return reponses.find((r) => (!r.si || consigne.includes(sansAccents(r.si))) && (!r.portee || r.portee === portee)) ?? null;
}

/** L'appel de la doublure : la réponse du fichier (relu à chaque appel), jamais une requête vers l'extérieur. */
export function demanderParLaDoublure(fichier: string): typeof demanderALIA {
  return async (d) => {
    let reponses: ReponseEnregistree[];
    try {
      const lu = JSON.parse(readFileSync(fichier, "utf8")) as { reponses?: ReponseEnregistree[] };
      reponses = Array.isArray(lu.reponses) ? lu.reponses : [];
    } catch {
      throw new Error("Doublure de l'IA : fichier des réponses illisible.");
    }
    const r = reponsePour(reponses, d);
    if (!r) throw new Error("Doublure de l'IA : aucune réponse enregistrée pour cette demande.");
    const attente = Math.min(10_000, Math.max(0, Number(r.attente_ms) || 0), Math.max(0, d.deadline - Date.now()));
    if (attente) await new Promise((fin) => setTimeout(fin, attente));
    if (r.erreur) throw new Error(r.erreur);
    const reponse: ReponseDeLIA = { brut: r.brut, model: "doublure", stopReason: "end_turn", usage: { input: 0, output: 0, cacheLu: 0, cacheEcrit: 0 } };
    return reponse;
  };
}

let refusDit = false;

/** L'appel de la tâche de fond : la doublure si elle est permise, sinon l'IA (une doublure refusée est dite une fois au journal). */
export function demandeDeLaConsigne(env: Env = process.env): typeof demanderALIA {
  const d = doublureDemandee(env);
  if (d && "fichier" in d) return demanderParLaDoublure(d.fichier);
  if (d && !refusDit) {
    refusDit = true;
    console.warn(`${VARIABLE_DOUBLURE} ignorée : ${d.refus}. L'IA normale est appelée.`);
  }
  return demanderALIA;
}

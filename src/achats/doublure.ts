import { md5 as empreinte } from "./md5";
import { readFileSync } from "node:fs";
import { doublureDemandee } from "@/quotes/consigne-doublure";
import { FACTURE_MODEL, type LectureBrute, type lireFactureIA } from "./lecture-facture-ia";

// La doublure de l'IA pour la lecture des factures, en développement seulement : la tâche de fond lit des réponses
// enregistrées (celles de l'essai payant du 26.11.2026, rejouées) au lieu d'appeler l'IA. Aucun client de l'IA n'est créé,
// aucune requête ne part. Sert aux essais au navigateur sans rien payer.
//
//   ACHATS_IA_DOUBLURE=<fichier.json> pnpm dev --port 3102
//
// Le fichier : { "reponses": { "<md5 du fichier>": { "brut": {…}, "attente_ms": 3000 } | { "erreur": "…" } } } ; un fichier
// qu'il ne connaît pas est rendu illisible (brut vide). Refusée dès que l'application tourne chez l'hébergeur ou hors du poste
// de développement (les mêmes règles que la doublure de « Modifier avec l'IA », src/quotes/consigne-doublure.ts). Aucun
// import de Next (src/jobs/fonctions-sans-next.test.ts).

export const VARIABLE_DOUBLURE_ACHATS = "ACHATS_IA_DOUBLURE";

type Env = Record<string, string | undefined>;

/** Le fichier de la doublure, si elle est demandée et permise ; `refus` : demandée mais refusée ; null : pas demandée. */
export function doublureAchatsDemandee(env: Env = process.env): { fichier: string } | { refus: string } | null {
  if (!(env[VARIABLE_DOUBLURE_ACHATS] ?? "").trim()) return null;
  return doublureDemandee({ ...env, CONSIGNE_IA_DOUBLURE: env[VARIABLE_DOUBLURE_ACHATS] });
}

/** `relecture` : ce que rend la seconde lecture (un autre modèle que la première), quand elle doit différer de la première. */
type Reponse = { brut?: unknown; relecture?: unknown; attente_ms?: number; erreur?: string };

/** La lecture par la doublure : la réponse enregistrée pour ce fichier (relue à chaque appel), jamais une requête. */
export function lireParLaDoublure(fichier: string): typeof lireFactureIA {
  return async ({ fichier: f, modele }) => {
    let reponses: Record<string, Reponse>;
    try {
      const lu = JSON.parse(readFileSync(fichier, "utf8")) as { reponses?: Record<string, Reponse> };
      reponses = lu.reponses && typeof lu.reponses === "object" ? lu.reponses : {};
    } catch {
      throw new Error("Doublure de l'IA : fichier des réponses illisible.");
    }
    const md5 = empreinte(f.data);
    const r = reponses[md5] ?? {};
    const attente = Math.min(10_000, Math.max(0, Number(r.attente_ms) || 0));
    if (attente) await new Promise((fin) => setTimeout(fin, attente));
    if (r.erreur) throw new Error(r.erreur);
    const seconde = Boolean(modele && modele !== FACTURE_MODEL && r.relecture !== undefined);
    const lecture: LectureBrute = { brut: (seconde ? r.relecture : r.brut) ?? null, model: "doublure", stopReason: "end_turn", usage: { input: 0, output: 0, cacheEcrit: 0, cacheLu: 0 }, dureeMs: attente };
    return lecture;
  };
}

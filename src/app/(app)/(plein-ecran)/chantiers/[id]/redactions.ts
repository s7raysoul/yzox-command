import { REDACTION_RECENTE_MS } from "@/triage/lettres";

// L'état des rédactions par l'IA d'un chantier, entreprise par entreprise (module pur) : la dernière tâche « draft » de
// chacune dit si sa lettre s'écrit encore (en attente ou en cours, récente) ou si la rédaction n'a pas abouti (en erreur).
// Une tâche restée « en cours » plus de 20 minutes (coupée) ne compte plus : la lettre se prépare de nouveau.

export type TacheRedaction = { payload: unknown; status: string; created_at: string; started_at: string | null; error?: string | null };

/** reecritures : parmi enCours, les lettres existantes réécrites au « Garder » avec la nouvelle mise en forme (payload.reecrire). */
export type EtatRedactions = { enCours: Set<string>; echouees: Set<string>; reecritures: Set<string> };

export function etatRedactions(taches: readonly TacheRedaction[], maintenant: number): EtatRedactions {
  const derniere = new Map<string, TacheRedaction>();
  for (const t of taches) {
    const p = t.payload as { companyId?: unknown } | null;
    if (!p || typeof p.companyId !== "string") continue;
    const avant = derniere.get(p.companyId);
    if (!avant || Date.parse(t.created_at) > Date.parse(avant.created_at)) derniere.set(p.companyId, t);
  }
  const enCours = new Set<string>();
  const echouees = new Set<string>();
  const reecritures = new Set<string>();
  for (const [id, t] of derniere) {
    if ((t.status === "queued" || t.status === "running") && maintenant - Date.parse(t.started_at ?? t.created_at) < REDACTION_RECENTE_MS) {
      enCours.add(id);
      if ((t.payload as { reecrire?: unknown } | null)?.reecrire === true) reecritures.add(id);
    } else if (t.status === "error") echouees.add(id);
  }
  return { enCours, echouees, reecritures };
}

/** Délais entre deux relectures de la page pendant une rédaction : 5 s, puis 10 s, puis 30 s (jamais 240 relectures). */
export function delaiRelecture(n: number): number {
  return n === 0 ? 5_000 : n === 1 ? 10_000 : 30_000;
}

/**
 * Les délais successifs des relectures pendant une rédaction : 5 s, 10 s, puis 30 s, jusqu'à 20 minutes, et une dernière
 * relecture juste après (fin + 5 s) : une rédaction restée « en cours » n'en est plus une, la page le montre au lieu de
 * laisser « La lettre se rédige… » affiché.
 */
export function planRelectures(fin: number = REDACTION_RECENTE_MS): number[] {
  const delais: number[] = [];
  let total = 0;
  for (let n = 0; total + delaiRelecture(n) < fin; n++) {
    delais.push(delaiRelecture(n));
    total += delaiRelecture(n);
  }
  delais.push(fin - total + 5_000);
  return delais;
}

import type { SupabaseClient } from "@supabase/supabase-js";
import { comparer, type Comparaison, type PosteDuPatron } from "./comparaison";
import { entreeDeLaBase, parIdentifiant } from "./de-la-base";
import type { DevisLu } from "./lecture-devis";
import type { Database, Json } from "@/lib/database.types";

// Le résumé d'une comparaison, gardé en base pour la liste (colonne `resume` de devis_recus_comparaisons, posée par
// devis_recu_resume_poser ; forme contrôlée par devis_recus_resume_valide). Calculé ici, par comparer(), jamais en SQL : la
// base ne fait que le garder. Aucun texte : ni la phrase du verdict, ni un mot de l'autre entreprise, ni un prix d'achat.

/** Exactement la forme que la base accepte. */
export type ResumeEnBase = {
  net: boolean;
  sens: "meme_niveau" | "plus_cher" | "beaucoup_plus_cher" | "moins_cher" | "beaucoup_moins_cher" | null;
  prudence: boolean;
  pct: number | null;
  ecart: number | null;
  part: number;
  sans_prix_lignes: number;
  sans_prix_montant: number;
  en_alerte_lignes: number;
};

const borne = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

/** Le résumé d'une comparaison calculée. */
export function resumeDe(c: Comparaison): ResumeEnBase {
  const v = c.verdict;
  return {
    net: v.net,
    sens: v.net ? v.sens : null,
    prudence: v.net ? v.prudence : false,
    // La base garde un entier : près de la borne (99,7 %), l'entier qui ne la dépasse pas (99), jamais « 100 » à tort.
    pct: v.net ? (Number.isInteger(v.pct) ? v.pct : Math.trunc(v.pct)) : null,
    ecart: v.net ? Math.round(v.ecartFr * 100) / 100 : null,
    part: borne(Math.round(c.comparees.part * 10_000) / 10_000, 0, 1),
    sans_prix_lignes: c.sansPrix.lignes,
    sans_prix_montant: Math.round(c.sansPrix.leur * 100) / 100,
    en_alerte_lignes: c.enAlerte.lignes,
  };
}

/** Le verdict d'une comparaison, en bref, pour la liste (du résumé gardé, ou recalculé). */
export type VerdictEnBref = {
  comparaisonId: string;
  /** null : la comparaison n'a pas pu être lue. `phrase` seulement quand elle vient d'être recalculée. */
  verdict: { net: true; sens: string; pct: number; prudence: boolean; phrase?: string } | { net: false; phrase?: string } | null;
  partComparee: number;
  /** Toutes les lignes sans prix chez lui : le même compte que la comparaison. */
  sansPrix: number;
  enAlerte: number;
  enRapprochement: boolean;
};

const SENS = new Set(["meme_niveau", "plus_cher", "beaucoup_plus_cher", "moins_cher", "beaucoup_moins_cher"]);

/** Un résumé lu en base → le verdict en bref ; null s'il est vide ou illisible (à recalculer). */
export function resumeLu(comparaisonId: string, v: unknown): VerdictEnBref | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  if (typeof r.net !== "boolean" || n(r.part) === null || n(r.sans_prix_lignes) === null || n(r.en_alerte_lignes) === null) return null;
  let verdict: VerdictEnBref["verdict"];
  if (r.net) {
    if (typeof r.sens !== "string" || !SENS.has(r.sens) || n(r.pct) === null) return null;
    verdict = { net: true, sens: r.sens, pct: n(r.pct)!, prudence: r.prudence === true };
  } else verdict = { net: false };
  return { comparaisonId, verdict, partComparee: n(r.part)!, sansPrix: n(r.sans_prix_lignes)!, enAlerte: n(r.en_alerte_lignes)!, enRapprochement: false };
}

/**
 * Le résumé gardé est-il à reposer : vide, illisible, ou différent de celui qu'on vient de calculer (un prix posé changé, son
 * devis cible modifié, une liste de prix remplacée : rien de cela ne passe par un geste, la liste resterait ancienne).
 */
export function resumeAReposer(garde: unknown, calcule: ResumeEnBase): boolean {
  if (!garde || typeof garde !== "object" || Array.isArray(garde)) return true;
  const g = garde as Record<string, unknown>;
  return (Object.keys(calcule) as (keyof ResumeEnBase)[]).some((k) => (typeof calcule[k] === "number" ? Number(g[k]) !== calcule[k] : g[k] !== calcule[k])) || Object.keys(g).length !== Object.keys(calcule).length;
}

/** Le verdict en bref d'une comparaison qu'on vient de calculer. */
export function verdictEnBref(comparaisonId: string, c: Comparaison, enRapprochement: boolean): VerdictEnBref {
  const v = c.verdict;
  return {
    comparaisonId,
    verdict: v.net ? { net: true, sens: v.sens, pct: v.pct, prudence: v.prudence, phrase: v.phrase } : { net: false, phrase: v.phrase },
    partComparee: c.comparees.part,
    sansPrix: c.sansPrix.lignes,
    enAlerte: c.enAlerte.lignes,
    enRapprochement,
  };
}

type Client = SupabaseClient<Database>;

/**
 * Pose le résumé d'une comparaison (session d'un administrateur, ou clé de service avec `auteur`). Jamais bloquant : un
 * résumé qui n'a pas pu être posé reste vide, et la liste le recalcule ; rend vrai s'il est posé.
 */
export async function poserLeResume(client: Client, comparaisonId: string, c: Comparaison, auteur?: string): Promise<boolean> {
  const { error } = await client.rpc("devis_recu_resume_poser", {
    p_comparaison: comparaisonId,
    p_resume: resumeDe(c) as unknown as Json,
    ...(auteur ? { p_auteur: auteur } : {}),
  });
  if (error) console.error("Devis à comparer : résumé non posé", error.code ?? "", error.message);
  return !error;
}

/**
 * Après un rapprochement (tâche de fond) : relit les rapprochements et les gestes de la comparaison, la calcule avec le devis
 * et les postes déjà lus, et pose son résumé.
 */
export async function recalculerEtPoserLeResume(client: Client, comparaisonId: string, devis: DevisLu, postes: readonly PosteDuPatron[], auteur?: string): Promise<boolean> {
  const [ra, ge] = await Promise.all([
    client.from("devis_recus_rapprochements").select("rang, origine, confiance, poste_id, article_id, postes, note, poste_designation, poste_prix").eq("comparaison_id", comparaisonId),
    client.from("devis_recus_gestes").select("rang, sorte, prix, designation, unite, poste_id, postes, prix_poses, poste_designation, poste_prix").eq("comparaison_id", comparaisonId),
  ]);
  if (ra.error || ge.error) return false;
  const c = comparer(entreeDeLaBase(devis, ra.data ?? [], ge.data ?? [], parIdentifiant(postes)));
  return poserLeResume(client, comparaisonId, c, auteur);
}

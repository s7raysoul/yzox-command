import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { chosesHorsTri } from "./rules";
import type { DayCountKey } from "./types";

// Les nombres du matin (lot 13, « tout montrer, trié par note ») : une seule lecture pour la pastille de l'icône, l'alerte du
// matin et l'écran Aujourd'hui, qui disent ainsi la même chose au même moment. Source : la base (chantiers_page, liste
// « fin_proche », avec ses nombres, qui sont ceux de chantiers_chiffres), lue avec la clé de service (alerte) ou le client de
// l'utilisateur (pastille, écran). Jamais le total de « Nouveau » dans la pastille : seulement ce qui demande son attention
// aujourd'hui (règles de l'orchestrateur, 16.11.2026, que le patron pourra ajuster) :
//   - nouveaux avis du matin (arrivés depuis la collecte du matin) notés 4 ou 5 ;
//   - appels d'offres notés 4 ou 5 qui se terminent dans les 7 jours et sur lesquels rien n'est décidé (encore dans Nouveau) ;
//   - plus, comme avant, les lettres à valider et les rappels (chosesHorsTri).

type Client = SupabaseClient<Database>;

/** Une note « forte » : 4 ou 5 sur 5. */
export const NOTE_FORTE = 4;

const NOTES = ["0", "1", "2", "3", "4", "5"] as const;
export type ParNote = Record<(typeof NOTES)[number], number>;

export type NombresDuMatin = {
  /** Jour des nombres (Zurich) et début de la collecte du matin (null : aucune). */
  jour: string | null;
  derniereCollecte: string | null;
  /** Le stock de « Nouveau » (pour information : jamais dans la pastille). */
  nouveau: number;
  /** Arrivés depuis la collecte du matin : tous, par note, sans note encore, et notés 4 ou 5. */
  nouveauxDuMatin: number;
  nouveauxDuMatinParNote: ParNote;
  nouveauxDuMatinSansNote: number;
  nouveauxDuMatinForts: number;
  /** Appels d'offres notés 4 ou 5, encore dans Nouveau, dont le délai d'offre tombe d'ici 7 jours. */
  finProcheADecider: number;
};

const entier = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);

/** Lit la réponse de chantiers_page(…, 'fin_proche', …, p_chiffres = vrai) (module pur). Une réponse sans nombres lève. */
export function nombresDeLaPage(page: unknown): NombresDuMatin {
  const p = (page ?? {}) as Record<string, unknown>;
  const c = p.chiffres as Record<string, unknown> | null | undefined;
  if (!c || typeof c !== "object") throw new Error("chantiers_page : nombres absents");
  const etapes = (c.etapes ?? {}) as Record<string, unknown>;
  const brut = (c.nouveaux_du_matin_par_note ?? {}) as Record<string, unknown>;
  const parNote = Object.fromEntries(NOTES.map((n) => [n, entier(brut[n])])) as ParNote;
  const lignes = Array.isArray(p.lignes) ? (p.lignes as Record<string, unknown>[]) : [];
  return {
    jour: typeof p.jour === "string" ? p.jour : null,
    derniereCollecte: typeof c.derniere_collecte === "string" ? c.derniere_collecte : null,
    nouveau: entier(etapes.nouveau),
    nouveauxDuMatin: entier(c.nouveaux_du_matin),
    nouveauxDuMatinParNote: parNote,
    nouveauxDuMatinSansNote: entier(c.nouveaux_du_matin_sans_note),
    nouveauxDuMatinForts: parNote["4"] + parNote["5"],
    finProcheADecider: lignes.filter(
      (l) => l.etape === "nouveau" && l.sorte === "appel_offres" && l.fin_proche === true && typeof l.note_tri === "number" && l.note_tri >= NOTE_FORTE,
    ).length,
  };
}

/**
 * Les nombres du matin pour ces entreprises (null : toutes), en une lecture (environ 230 ms en local). Une erreur lève : la
 * pastille et l'alerte ne disent jamais « 0 » à la place d'une lecture manquée.
 */
export async function lireNombresDuMatin(client: Client, entreprises: readonly string[] | null): Promise<NombresDuMatin> {
  const { data, error } = await client.rpc("chantiers_page", {
    ...(entreprises ? { p_companies: [...entreprises] } : {}),
    p_liste: "fin_proche",
    // Les appels d'offres qui finissent dans 7 jours : quelques dizaines (29 en local le 16.11.2026).
    p_limite: 300,
    p_chiffres: true,
  });
  if (error) throw new Error(`Lecture des nombres du matin impossible : ${error.message}`);
  return nombresDeLaPage(data);
}

/**
 * La pastille de l'icône : les nouveaux avis forts du matin, plus les appels d'offres forts qui finissent dans 7 jours sans
 * décision, plus les lettres à valider et les rappels comme avant. Jamais le total de « Nouveau ».
 */
export function pastilleDuJour(counts: Record<DayCountKey, number>, n: Pick<NombresDuMatin, "nouveauxDuMatinForts" | "finProcheADecider">) {
  return n.nouveauxDuMatinForts + n.finProcheADecider + chosesHorsTri(counts);
}

const avis = (n: number) => (n === 1 ? "1 nouvel avis" : `${n} nouveaux avis`);

/**
 * La phrase des nouveautés du matin : « 37 nouveaux avis ce matin, dont 12 notés 4 ou 5. » ; null s'il n'y en a aucun (pas
 * d'alerte de nouveautés).
 */
export function phraseNouveautes(n: Pick<NombresDuMatin, "nouveauxDuMatin" | "nouveauxDuMatinForts">): string | null {
  if (n.nouveauxDuMatin <= 0) return null;
  const forts = n.nouveauxDuMatinForts;
  const dont = forts === 0 ? "aucun noté 4 ou 5" : n.nouveauxDuMatin === 1 ? "noté 4 ou 5" : `dont ${forts} ${forts > 1 ? "notés" : "noté"} 4 ou 5`;
  return `${avis(n.nouveauxDuMatin)} ce matin, ${dont}.`;
}

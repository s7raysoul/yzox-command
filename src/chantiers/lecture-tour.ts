import { pourLeJournal } from "@/lib/journal";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { erreurDeLecture } from "@/lib/supabase/base-occupee";
import { lireLigne, type LigneBrute, type LigneChantier } from "./rail";
import type { ChoixEntreprises } from "./lecture";

// « Faire le tour » (lot 6) : la lecture tour_du_jour (migrations 20261117350000, 20261117420000, 20261117470000), pour un
// choix d'entreprises. Les pressés (à trier qui ferment d'ici la fenêtre, appels d'offres à décider) se partagent en deux
// (décision du patron du 17.11.2026, « les bons d'abord, les mal notés en une carte ») :
//   - les bons (notés 3 ou plus pour au moins une entreprise du choix, ou pas encore notés) : lignes et total, rangés par la
//     base (le jour de l'échéance, la meilleure note, l'heure, la clé) ; decalage et suite pour « les 12 suivantes » ;
//   - les mal notés (2 ou moins pour toutes les entreprises du choix qui les ont à trier) : malNotes, la carte groupée, avec
//     son empreinte pour « Oui, les écarter » (ecarterLesMalNotes) et « Annuler » (annulerLesEcarts).
// Dans la même lecture : presses (bons + mal notés), aTrier et offresADecider (les nombres des listes, la fin du tour).
// Chaque ligne du tour (bons et carte groupée) dit aussi qui a déposé (deposant, deposant_qualite) : le tour seul le rend
// (20261117500000 : plus dans les listes de chantiers_page). Lue avec le client de l'utilisateur.

type Client = SupabaseClient<Database>;

/**
 * La fenêtre (jours) : ce qui ferme d'ici après-demain (décision du patron du 17.11.2026 ; 20261117500000, le défaut de la
 * base). La même pour la lecture et pour « Oui, les écarter » (sinon l'empreinte ne correspond plus). « Se termine bientôt »
 * (7 jours) est un autre sujet. La base accepte de 0 à 60.
 */
export const TOUR_JOURS_DEFAUT = 2;
export const TOUR_JOURS_MAX = 60;
/** Les lignes rendues : douze par défaut (maquette D) ; la base accepte de 0 à 100. */
export const TOUR_LIMITE_DEFAUT = 12;
export const TOUR_LIMITE_MAX = 100;
/** Les lignes de la carte groupée (le total reste vrai au-delà) ; la base accepte de 0 à 100. */
export const TOUR_MAL_NOTES_DEFAUT = 50;
/** Le décalage le plus grand que la base accepte (« les 12 suivantes »). */
export const TOUR_DECALAGE_MAX = 10_000;

/**
 * Qui a déposé, tel que l'avis le dit (rien d'inventé) : l'adjudicateur d'un appel d'offres ; le maître d'ouvrage d'une mise à
 * l'enquête, sinon son requérant. null quand l'avis ne le dit pas (les mises à l'enquête de Genève et de Vaud).
 */
export type QualiteDeposant = "adjudicateur" | "maitre_ouvrage" | "requerant";
/**
 * Une ligne du tour : celle de chantiers_page, plus qui a déposé, et (20261117510000) si une lettre a pu partir —
 * lettreAPuPartir : une entreprise du choix qui a encore le chantier à trier a une lettre peut-être partie par la messagerie,
 * imprimée ou exportée en Word (la raison pour laquelle un chantier mal noté a sa propre carte ; toujours faux dans la carte
 * groupée) ; lettresAPuPartirPour : les entreprises (de notes) dont la lettre a pu partir.
 */
export type LigneDuTour = LigneChantier & {
  deposant: string | null;
  deposantQualite: QualiteDeposant | null;
  lettreAPuPartir: boolean;
  lettresAPuPartirPour: string[];
};

/** La carte groupée : le nombre vrai, les premières lignes, et ce que « Oui, les écarter » renvoie à la base. */
export type MalNotesLus = { total: number; lignes: LigneDuTour[]; empreinte: string };

export type TourLu = {
  jour: string;
  /** Les bons, sans plafond : le nombre du bouton de l'accueil (douze au plus à l'écran). */
  total: number;
  lignes: LigneDuTour[];
  decalage: number;
  /** Les bons après ces lignes (« Continuer : les 12 suivantes »). */
  suite: number;
  /** Parmi les bons, ceux qu'aucune entreprise du choix n'a encore notés. */
  sansNote: number;
  /** Tous les pressés : total + malNotes.total. */
  presses: number;
  /** Les nombres des listes à trier et appels d'offres à décider (la phrase du matin, la fin du tour). */
  aTrier: number;
  offresADecider: number;
  malNotes: MalNotesLus;
};

const QUALITES: readonly string[] = ["adjudicateur", "maitre_ouvrage", "requerant"];

function lireLigneDuTour(brute: LigneBrute & { deposant?: unknown; deposant_qualite?: unknown; lettre_a_pu_partir?: unknown }): LigneDuTour {
  const deposant = typeof brute.deposant === "string" && brute.deposant.trim() !== "" ? brute.deposant : null;
  const qualite = typeof brute.deposant_qualite === "string" && QUALITES.includes(brute.deposant_qualite)
    ? (brute.deposant_qualite as QualiteDeposant)
    : null;
  const notes = Array.isArray(brute.notes) ? (brute.notes as { entreprise?: unknown; lettre_a_pu_partir?: unknown }[]) : [];
  const lettresAPuPartirPour = notes.filter((n) => n?.lettre_a_pu_partir === true && typeof n.entreprise === "string").map((n) => n.entreprise as string);
  return { ...lireLigne(brute), deposant, deposantQualite: deposant ? qualite : null, lettreAPuPartir: brute.lettre_a_pu_partir === true, lettresAPuPartirPour };
}

const borne = (n: number, max: number) => Math.min(Math.max(0, Math.floor(Number.isFinite(n) ? n : 0)), max);
const entier = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

/**
 * Le tour du jour : les bons (total, et les `limite` lignes après `decalage`), la carte groupée des mal notés (`limiteMalNotes`
 * lignes au plus) et les nombres de la fin, avec les champs de chantiers_page. Une réponse incomplète ou coupée lève une erreur
 * (comme lireListe). limite = 0 : les nombres seuls, sans aucune ligne.
 */
export async function lireTourDuJour(
  client: Client,
  {
    entreprises,
    jours = TOUR_JOURS_DEFAUT,
    limite = TOUR_LIMITE_DEFAUT,
    decalage = 0,
    limiteMalNotes = TOUR_MAL_NOTES_DEFAUT,
  }: { entreprises?: ChoixEntreprises; jours?: number; limite?: number; decalage?: number; limiteMalNotes?: number } = {},
): Promise<TourLu> {
  const fenetre = borne(jours, TOUR_JOURS_MAX);
  const plafond = borne(limite, TOUR_LIMITE_MAX);
  const depuis = borne(decalage, TOUR_DECALAGE_MAX);
  const plafondMal = borne(limiteMalNotes, TOUR_LIMITE_MAX);
  const { data, error } = await client.rpc("tour_du_jour", {
    p_companies: entreprises && entreprises.length > 0 ? [...entreprises] : undefined,
    p_jours: fenetre,
    p_limite: plafond,
    p_decalage: depuis,
    p_limite_mal_notes: plafondMal,
  });
  if (error) throw erreurDeLecture("Lecture du tour impossible", error);
  return tourDeLaReponse(data, { plafond, depuis, plafondMal });
}

/** Le tour lu dans une réponse de tour_du_jour (celle de l'appel, ou la même rendue dans celle de l'accueil) : mêmes garde-fous. */
export function tourDeLaReponse(data: unknown, { plafond, depuis, plafondMal }: { plafond: number; depuis: number; plafondMal: number }): TourLu {
  const t = (data ?? {}) as Record<string, unknown>;
  const m = (t.mal_notes ?? {}) as Record<string, unknown>;
  if (
    typeof t.jour !== "string" || !entier(t.total) || !Array.isArray(t.lignes) || !entier(t.suite) || !entier(t.sans_note) ||
    !entier(t.presses) || !entier(t.a_trier) || !entier(t.offres_a_decider) || !entier(m.total) || !Array.isArray(m.lignes) ||
    typeof m.empreinte !== "string"
  ) {
    throw new Error("Lecture du tour impossible : réponse incomplète.");
  }
  const attendues = Math.min(plafond, Math.max(t.total - depuis, 0));
  if (t.lignes.length !== attendues) throw new Error(`Lecture du tour coupée : ${t.lignes.length} lignes reçues sur ${attendues} annoncées.`);
  const attenduesMal = plafond > 0 ? Math.min(plafondMal, m.total) : 0;
  if (m.lignes.length !== attenduesMal) throw new Error(`Lecture du tour coupée : ${m.lignes.length} chantiers mal notés reçus sur ${attenduesMal} annoncés.`);
  return {
    jour: t.jour,
    total: t.total,
    lignes: (t.lignes as LigneBrute[]).map(lireLigneDuTour),
    decalage: depuis,
    suite: t.suite,
    sansNote: t.sans_note,
    presses: t.presses,
    aTrier: t.a_trier,
    offresADecider: t.offres_a_decider,
    malNotes: { total: m.total, lignes: (m.lignes as LigneBrute[]).map(lireLigneDuTour), empreinte: m.empreinte },
  };
}

/** Le nombre du bouton de l'accueil seul : les bons (aucune ligne lue). */
export async function lireNombreDuTour(client: Client, entreprises?: ChoixEntreprises, jours = TOUR_JOURS_DEFAUT): Promise<number> {
  return (await lireNombresDuTour(client, entreprises, jours)).bons;
}

/** Les nombres de l'accueil (aucune ligne lue) : les bons, et les mal notés (le tour existe aussi avec la seule carte groupée). */
export async function lireNombresDuTour(client: Client, entreprises?: ChoixEntreprises, jours = TOUR_JOURS_DEFAUT): Promise<{ bons: number; malNotes: number }> {
  const lu = await lireTourDuJour(client, { entreprises, jours, limite: 0 });
  return { bons: lu.total, malNotes: lu.malNotes.total };
}

/** Les nombres du bouton tirés d'un tour lu : les bons, douze au plus (le nombre que le tour montrera), et les mal notés. */
export function nombresDuBouton(n: { bons: number; malNotes: number }): { bons: number; malNotes: number } {
  return { bons: Math.min(n.bons, TOUR_LIMITE_DEFAUT), malNotes: n.malNotes };
}

/**
 * Les nombres du bouton de l'accueil (le total seul, aucune ligne) : les bons, douze au plus, et les mal notés (la carte
 * groupée, en plus) ; null : lecture manquée (pas de bouton), dite au journal du serveur.
 */
export async function lireNombresDuBouton(client: Client, entreprises: ChoixEntreprises): Promise<{ bons: number; malNotes: number } | null> {
  try {
    return nombresDuBouton(await lireNombresDuTour(client, entreprises, TOUR_JOURS_DEFAUT));
  } catch (error) {
    console.error("Aujourd'hui : nombre du tour", pourLeJournal(error));
    return null;
  }
}

/** Le refus de la base quand la carte groupée n'est plus à jour (une décision prise ailleurs) : rien n'est écarté. */
export const LISTE_CHANGEE = "La liste a changé : rechargez.";

/**
 * « Oui, les écarter » de la carte groupée (tri_ecarter_mal_notes) : exactement les chantiers de la carte lue (son nombre et son
 * empreinte), pour le même choix et la même fenêtre. Rend les gestes à passer à annulerLesEcarts, ou le refus (perimee : la
 * carte n'est plus à jour, à relire).
 */
export async function ecarterLesMalNotes(
  client: Client,
  { entreprises, jours = TOUR_JOURS_DEFAUT, malNotes }: { entreprises?: ChoixEntreprises; jours?: number; malNotes: Pick<MalNotesLus, "total" | "empreinte"> },
): Promise<{ n: number; gestes: string[] } | { error: string; perimee: boolean }> {
  const { data, error } = await client.rpc("tri_ecarter_mal_notes", {
    p_companies: entreprises && entreprises.length > 0 ? [...entreprises] : (null as unknown as string[]),
    p_jours: borne(jours, TOUR_JOURS_MAX),
    p_nombre: malNotes.total,
    p_empreinte: malNotes.empreinte,
  });
  if (error) return { error: error.code === "YZ001" ? LISTE_CHANGEE : `Écart impossible : ${error.message}`, perimee: error.code === "YZ001" };
  const r = (data ?? {}) as { n?: unknown; gestes?: unknown };
  if (!entier(r.n) || !Array.isArray(r.gestes) || !r.gestes.every((g) => typeof g === "string")) {
    return { error: "Écart impossible : réponse incomplète.", perimee: false };
  }
  return { n: r.n, gestes: r.gestes as string[] };
}

/**
 * Ce que l'annulation de l'écart groupé a fait (20261117500000) : n décisions défaites, gestesAnnules écarts annulés,
 * gestesDeja écarts qui l'étaient déjà (annulés ailleurs, ou toutes leurs décisions reprises depuis), deja décisions laissées
 * telles quelles (reprises depuis) : « 4 écarts annulés, 1 l'était déjà ».
 */
export type EcartsAnnules = { n: number; gestesAnnules: number; gestesDeja: number; deja: number };

/**
 * « Annuler » de l'écart groupé (tri_annuler_gestes), dans la même écriture : chaque geste encore là est défait, un geste déjà
 * défait est compté à part. Tout autre refus (droits, décision qui ne s'annule pas) n'annule rien : son message.
 */
export async function annulerLesEcarts(client: Client, gestes: readonly string[]): Promise<EcartsAnnules | { error: string }> {
  if (gestes.length === 0) return { n: 0, gestesAnnules: 0, gestesDeja: 0, deja: 0 };
  const { data, error } = await client.rpc("tri_annuler_gestes", { p_gestes: [...gestes] });
  if (error) return { error: `Annulation impossible : ${error.message}` };
  const r = (data ?? {}) as { n?: unknown; gestes_annules?: unknown; gestes_deja?: unknown; deja?: unknown };
  if (!entier(r.n) || !entier(r.gestes_annules) || !entier(r.gestes_deja) || !entier(r.deja)) return { error: "Annulation impossible : réponse incomplète." };
  return { n: r.n, gestesAnnules: r.gestes_annules, gestesDeja: r.gestes_deja, deja: r.deja };
}

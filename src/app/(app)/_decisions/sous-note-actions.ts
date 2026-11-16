"use server";

import { revalidatePath } from "next/cache";
import { getEntreprisesActives } from "@/companies/choix-serveur";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { annulerGesteTri } from "@/triage/gestes";
import { compterSousNote, ECART_INCERTAIN, ecarterSousNote, gestesEnBloc, retrouverEcart, seuilValide, type Compte, type Ecart, type Refus } from "@/triage/sous-note";

// Actions de « Écarter les avis sous telle note » (lot 13, étape 2) : compter, écarter, annuler. Une entreprise active
// seulement (jamais « Toutes ») ; client de l'utilisateur connecté ; les fonctions de la base font la règle (src/triage/sous-note.ts).

const EMPREINTE_RE = /^[0-9a-f]{32}$/;
const ENTREPRISE_INCONNUE: Refus = { ok: false, error: "Choisissez une entreprise en haut de l'écran : ce geste vaut pour une seule entreprise.", code: null };
const SEUIL_REFUSE: Refus = { ok: false, error: "Choisissez une note de 1 à 5.", code: null };

/** L'entreprise du geste : une entreprise active, jamais « Toutes » ni une valeur inconnue. */
async function entrepriseActive(entreprise: unknown): Promise<string | null> {
  if (typeof entreprise !== "string" || !UUID_RE.test(entreprise)) return null;
  const id = entreprise.toLowerCase();
  const actives = await getEntreprisesActives();
  return actives.some((e) => e.id.toLowerCase() === id) ? id : null;
}

function revaliderListes() {
  for (const path of ["/", "/chantiers", "/tri", "/projets", "/agenda"]) revalidatePath(path);
}

/**
 * Combien d'avis seraient écartés pour l'entreprise sous cette note (lecture seule), avec les gestes en bloc déjà en place
 * (gestesAvant) : si la réponse de l'écart se perd, le navigateur les rend à verifierEcartSousNote pour reconnaître le sien.
 */
export async function compterEcartSousNote(entreprise: string, note: number): Promise<(Compte & { gestesAvant: string[] | null; compteLe: number }) | Refus> {
  if (!seuilValide(note)) return SEUIL_REFUSE;
  const [{ supabase }, id] = await Promise.all([requireUser(), entrepriseActive(entreprise)]);
  if (!id) return ENTREPRISE_INCONNUE;
  const compteLe = Date.now();
  const [compte, gestesAvant] = await Promise.all([compterSousNote(supabase, id, note), gestesEnBloc(supabase, id)]);
  return compte.ok ? { ...compte, gestesAvant, compteLe } : compte;
}

/** Écarte l'ensemble compté (empreinte du compte) pour l'entreprise ; « La liste a changé » (YZ001) si elle a bougé depuis. */
export async function ecarterSousNoteAction(entreprise: string, note: number, empreinte: string): Promise<Ecart | Refus> {
  if (!seuilValide(note)) return SEUIL_REFUSE;
  if (typeof empreinte !== "string" || !EMPREINTE_RE.test(empreinte)) return { ok: false, error: "Relisez le nombre avant d'écarter.", code: null };
  const [{ supabase, user }, id] = await Promise.all([requireUser(), entrepriseActive(entreprise)]);
  if (!id) return ENTREPRISE_INCONNUE;
  const r = await ecarterSousNote(supabase, id, note, empreinte, null, user.id);
  if (r.ok) revaliderListes();
  return r;
}

/**
 * La réponse d'un écart n'est pas arrivée au navigateur : retrouver l'écart s'il a eu lieu, comme le geste en bloc de
 * l'entreprise à ce seuil qui n'était pas parmi gestesAvant (lus avec le compte) ; sans eux, l'issue reste incertaine.
 */
export async function verifierEcartSousNote(entreprise: string, note: number, gestesAvant: string[] | null, compteLe: number | null): Promise<Ecart | Refus> {
  const incertain: Refus = { ok: false, error: ECART_INCERTAIN, code: null, incertain: true };
  if (!seuilValide(note)) return incertain;
  const avant = Array.isArray(gestesAvant) && gestesAvant.every((g) => typeof g === "string" && UUID_RE.test(g)) ? gestesAvant : null;
  const [{ supabase, user }, id] = await Promise.all([requireUser(), entrepriseActive(entreprise)]);
  if (!id) return incertain;
  // Seul un écart de ce membre (connu ici, jamais du navigateur), fait après son compte, peut être le sien.
  const depuis = typeof compteLe === "number" && Number.isFinite(compteLe) ? compteLe : null;
  return retrouverEcart(supabase, id, note, avant, { utilisateur: user.id, depuis });
}

/** « Annuler » un écart en bloc : tri_annuler_geste défait le geste entier ; ses lettres mises de côté reviennent. */
export async function annulerEcartSousNote(geste: string): Promise<{ error?: string; n?: number }> {
  if (typeof geste !== "string" || !UUID_RE.test(geste)) return { error: "Écart introuvable : rechargez la page." };
  const { supabase } = await requireUser();
  const r = await annulerGesteTri(supabase, geste);
  if (!r.ok) return { error: r.error };
  revaliderListes();
  return { n: r.n };
}

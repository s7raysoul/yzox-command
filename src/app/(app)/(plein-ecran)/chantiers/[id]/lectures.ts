import { headers } from "next/headers";
import { cache } from "react";
import type { Analysis } from "@/analysis/prompt";
import { requireUser } from "@/lib/auth";
import { todayZurich } from "@/lib/format";
import { getChoix, getLectureEntreprises } from "@/companies/choix-serveur";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { decisionPour, type LigneTri } from "@/triage/decisions-lues";
import { gardePourAuMoinsUne } from "@/app/(app)/_decisions/decision-entreprise";
import { placeIsStale, readPlace, schedulePlaceRefresh } from "@/places/store";
import { readNearby } from "@/app/(app)/_lieu/lieu-autour";

// Ce que la page d'un chantier lit en plus de sa ligne du rail : les mêmes lectures que l'ancienne fiche
// (projets/[id]/page.tsx), avec les mêmes colonnes, faites avec le client de l'utilisateur. Le rail ne rend pas encore
// l'historique, les brouillons par entreprise, les notes, les devis du chantier ni les faits du lieu (demandé à la base).

/** Le projet et son analyse, lus une fois pour la page et son titre d'onglet (cache de React). */
export const lireProjet = cache(async (id: string) => {
  const { supabase } = await requireUser();
  const { data } = await supabase.from("projects").select("*, project_analyses(*)").eq("id", id).maybeSingle();
  return data;
});

/** Préchargement par le navigateur : rien n'est lu au service du lieu pour une page que personne ne regarde encore. */
function estPrechargement(h: Headers) {
  return /prefetch/i.test(h.get("sec-purpose") ?? h.get("purpose") ?? "");
}

/**
 * La décision du Tri que la page montre : avec une entreprise choisie, la sienne (sa ligne, sinon celle de tout le chantier ;
 * rien si le chantier est gardé pour d'autres) ; avec toutes, rien ici : la page la lit dans decisions[] de la ligne
 * (decisionDuChantier). Même forme que l'ancienne ligne de project_triage.
 */
async function lireDecision(supabase: SupabaseClient<Database>, id: string, entreprise?: string | null) {
  // L'entreprise montrée par la page (?entreprise= d'un lien, sinon le choix de l'appareil) ; non dite : celle de l'appareil.
  const choix = entreprise === undefined ? await getChoix() : entreprise ? { id: entreprise } : null;
  // « Toutes » : la page lit decisions[] de la ligne (decisionDuChantier, revenu compris), plus l'ancien résumé project_triage.
  if (!choix) return { data: null, error: null, gardePourUne: false };
  const { data, error } = await supabase
    .from("project_company_triage")
    .select("project_id, company_id, decision, cochees, reason, note, snooze_until, snooze_until_permit, decided_at")
    .eq("project_id", id);
  if (error) return { data: null, error, gardePourUne: false };
  // Gardé pour une autre entreprise : la recherche de qui contacter a eu lieu (la page ne la promet plus).
  const gardePourUne = gardePourAuMoinsUne(data);
  const pour = decisionPour((data ?? []) as LigneTri[], choix.id);
  if (!pour || pour.decision === "non_retenue") return { data: null, error: null, gardePourUne };
  const l = pour.ligne;
  return {
    data: {
      decision: l.decision,
      reason: l.reason ?? null,
      note: l.note ?? null,
      snooze_until: l.snooze_until ?? null,
      snooze_until_permit: l.snooze_until_permit === true,
      decided_at: l.decided_at ?? "",
      company_ids: l.company_id ? [l.company_id] : l.cochees,
    },
    error: null,
    gardePourUne,
  };
}

/**
 * Les devis du chantier, avec ce qui change leur mot (le même que dans les listes : etatDuDevis) : un e-mail en route ou à
 * confirmer, une relance préparée qui attend.
 */
async function avecEnvois<T extends { id: string }>(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], devis: T[]) {
  if (devis.length === 0) return [] as (T & { reserve: boolean; relanceAValider: boolean })[];
  const ids = devis.map((q) => q.id);
  const [r, f] = await Promise.all([
    supabase.from("quote_send_reservations").select("quote_id").in("quote_id", ids),
    supabase.from("follow_ups").select("quote_id").eq("status", "a_valider").in("quote_id", ids),
  ]);
  const reserves = new Set((r.data ?? []).map((x) => x.quote_id));
  const relances = new Set((f.data ?? []).map((x) => x.quote_id));
  return devis.map((q) => ({ ...q, reserve: reserves.has(q.id), relanceAValider: relances.has(q.id) }));
}

export async function lireFiche(id: string, entreprise?: string | null) {
  const { supabase, user } = await requireUser();
  const jour = todayZurich();
  const [projet, matches, lecture, drafts, quotes, notes, triage, contact, dossier, architecte, place, voisins] = await Promise.all([
    lireProjet(id),
    supabase.from("project_matches").select("company_id, score, reason").eq("project_id", id).order("score", { ascending: false }),
    // Les entreprises : la lecture déjà faite pour le choix de l'appareil (une seule par requête), inactives comprises.
    getLectureEntreprises(),
    supabase
      .from("offer_drafts")
      .select("id, company_id, kind, status, created_at, updated_at, sent_at, send_error, contact_id, recipient_email, channel, recipient_kind, recipient_name, recipient_address, recipient_phone, sent_via, next_action_on, outcome, outcome_note, outcome_amount, outcome_updated_at, group_member, depose_le, depose_par")
      .eq("project_id", id),
    supabase
      .from("quotes")
      .select("id, company_id, number, title, client_name, status, created_at, sent_at, accepted_at, accepted_version, outcome, version, sent_version, next_action_on, plans_folder")
      .eq("project_id", id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("project_notes")
      .select("id, body, created_at, author_id, profiles(full_name)")
      .eq("project_id", id)
      .order("created_at", { ascending: false })
      .limit(100),
    lireDecision(supabase, id, entreprise),
    supabase.from("project_contacts").select("id, status, sent_at, sent_via, company_ids, channel, recipient_kind, recipient_name, recipient_email, recipient_phone, recipient_address").eq("project_id", id).maybeSingle(),
    // Lot 8 : la lecture du dossier (fiche et fichiers), pour « Le dossier d'appel d'offres » de la page du chantier.
    supabase.from("tender_dossiers").select("status, updated_at, error, extraction, files").eq("project_id", id).maybeSingle(),
    // L'architecte connu (sa fiche) : e-mail et téléphone trouvés, s'il y en a, et sa marque « ne plus contacter ».
    lireProjet(id).then(async (p) =>
      p?.architect_id ? (await supabase.from("architects").select("id, name, address, email, phone, ne_plus_contacter").eq("id", p.architect_id).maybeSingle()).data : null,
    ),
    readPlace(supabase, id),
    // Les dossiers voisins seulement pour un chantier qui a des coordonnées (sinon la réponse ne sert à rien).
    lireProjet(id).then(async (p): Promise<unknown> => (p?.lat != null && p.lon != null ? (await supabase.rpc("place_nearby", { p_project: id, p_today: jour })).data : null)),
  ]);
  if (!projet) return null;

  // Lieu : coordonnées publiées en Suisse, sinon ni image, ni lecture, ni voisins (comme l'ancienne fiche).
  const geo = projet.lat != null && projet.lon != null ? { lat: projet.lat, lon: projet.lon } : null;
  const point = geo && projet.lv95_east != null && projet.lv95_north != null ? { east: projet.lv95_east, north: projet.lv95_north } : null;
  const faits =
    place && point && place.status !== "erreur" && Math.abs(place.point.east - point.east) <= 0.05 && Math.abs(place.point.north - point.north) <= 0.05 ? place : null;
  const perime = point !== null && placeIsStale(place, point);
  const prechargement = perime && estPrechargement(await headers());
  const planifie = point !== null && perime && !prechargement && schedulePlaceRefresh(id, point, { prefetch: prechargement });
  const analyse = (Array.isArray(projet.project_analyses) ? projet.project_analyses[0] : projet.project_analyses) ?? null;

  return {
    jour,
    userId: user.id,
    projet,
    analyse: analyse ? { resume: analyse.summary as string | null, metiers: (analyse.trades ?? []) as Analysis["trades"] } : null,
    matches: matches.data ?? [],
    entreprises: lecture.toutes,
    brouillons: drafts.data ?? [],
    devis: await avecEnvois(supabase, quotes.data ?? []),
    notes: notes.data ?? [],
    decision: triage.data,
    /** Avec une entreprise choisie : le chantier est gardé pour au moins une entreprise (la recherche de qui contacter a eu lieu). */
    gardePourUneEntreprise: triage.gardePourUne,
    message: contact.data,
    dossier: dossier.data,
    architecte,
    lieu: {
      geo,
      point,
      faits,
      enLecture: perime && !prechargement && !faits?.parcel,
      planifie: Boolean(planifie),
      voisins: point ? readNearby(voisins) : null,
    },
  };
}

export type Fiche = NonNullable<Awaited<ReturnType<typeof lireFiche>>>;

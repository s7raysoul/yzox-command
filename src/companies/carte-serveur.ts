import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, TablesUpdate } from "@/lib/database.types";
import { geocodeLocality } from "@/lib/geocode";
import { UUID_RE } from "@/lib/validation";
import { lireReprisDeLaCarte, reporterCarteDansLettres, type Repris, type TraceReprise } from "@/offers/carte-lettres";
import { CHAMPS_COMMUNS, LIBELLES_CARTE, manquesCarte, validerCarte, type ChampCarte, type FicheCarte, type SaisieCarte } from "./carte";
import { ficheVide, manquesFiche, type ManqueFiche } from "./fiche";
import { joinFr } from "@/app/(app)/tri/labels";

// Enregistrer la carte de l'entreprise (lot 4), sans Next : l'action serveur (src/app/(app)/_lettres/actions.ts) l'appelle puis
// revalide ; les tests l'appellent avec un faux client. Après l'écriture, la carte est reportée dans les lettres en préparation.

type Client = SupabaseClient<Database>;

const COLONNES = "id, name, legal_name, address, base_locality, base_east, phone, email, signatory_name, signatory_role, signature, activity_description, cfc_codes, website";

export type ManquesEntreprise = { companyId: string; nom: string; manques: ChampCarte[] };
export type CarteEnregistree = {
  error?: string;
  message?: string;
  manques: ManquesEntreprise[];
  repris: number;
  /** Avec lettreOuverte : ce qui vient d'être repris dans cette lettre (vide si rien), et tout ce qui y a été repris jusqu'ici. */
  reprisDansLaLettre?: Repris[];
  traceDeLaLettre?: TraceReprise[];
};

/** Ce qui manque encore à la carte de chaque entreprise active (pour l'écran). */
export async function manquesDesCartes(supabase: Client): Promise<ManquesEntreprise[] | null> {
  const { data, error } = await supabase.from("companies").select(COLONNES).eq("is_active", true).order("name");
  if (error) return null;
  return (data ?? []).map((c) => ({ companyId: c.id, nom: c.name, manques: manquesCarte(c as unknown as FicheCarte) }));
}

export type EtatCarte = { companyId: string; nom: string; complete: boolean; manquesFiche: ManqueFiche[]; manques: ChampCarte[] };

/**
 * La carte d'une entreprise est-elle complète (panneau « Garder », lettre) ? complete suit manquesFiche, la règle des
 * compteurs (signataire, téléphone, e-mail, localité : ce qui met des trous dans les lettres, day_counts) ; manques dit en plus
 * tout ce qui manque à la carte (raison sociale, adresse, fonction…). null : entreprise introuvable ou lecture manquée.
 */
export async function etatCarte(supabase: Client, companyId: string): Promise<EtatCarte | null> {
  if (typeof companyId !== "string" || !UUID_RE.test(companyId)) return null;
  const { data, error } = await supabase.from("companies").select(COLONNES).eq("id", companyId).maybeSingle();
  if (error || !data) return null;
  const fiche = data as unknown as FicheCarte;
  const mf = manquesFiche(fiche);
  return { companyId, nom: data.name, complete: mf.length === 0, manquesFiche: mf, manques: manquesCarte(fiche) };
}

/**
 * Enregistre les champs de la carte reçus (validerCarte : rien n'est écrit si un champ est refusé). memePourToutes : le
 * signataire, sa fonction et le téléphone reçus, s'ils ne sont pas vides, remplissent aussi ces champs chez les autres
 * entreprises actives où ils sont VIDES (jamais d'écrasement ; commodité pas encore accordée par le patron : l'écran ne l'offre
 * pas). La localité de base
 * (zone d'intervention) n'est remplie par « NPA localité » que si elle est vide, et alors située (geo.admin.ch). Puis la carte
 * est reportée dans les lettres en préparation des entreprises touchées. Rend ce qui manque encore, par entreprise.
 */
export async function enregistrerCarte(
  supabase: Client,
  companyId: string,
  saisie: SaisieCarte,
  {
    memePourToutes = false,
    geocoder = geocodeLocality,
    lettreOuverte,
  }: { memePourToutes?: boolean; geocoder?: typeof geocodeLocality; /** La lettre ouverte à l'écran (son identifiant). */ lettreOuverte?: string } = {},
): Promise<CarteEnregistree> {
  const vide = { manques: [], repris: 0 };
  if (typeof companyId !== "string" || !UUID_RE.test(companyId)) return { error: "Entreprise introuvable.", ...vide };
  if (!saisie || typeof saisie !== "object" || Array.isArray(saisie)) return { error: "Rien à enregistrer.", ...vide };
  const { data: fiche, error } = await supabase.from("companies").select(COLONNES).eq("id", companyId).maybeSingle();
  if (error) return { error: "Lecture de la carte impossible : réessayez.", ...vide };
  if (!fiche) return { error: "Entreprise introuvable.", ...vide };
  const lu = validerCarte(saisie, fiche);
  if ("error" in lu) return { error: lu.error, ...vide };

  const colonnes: TablesUpdate<"companies"> = { ...lu.colonnes };
  if (lu.localite && !fiche.base_locality?.trim()) {
    const position = await geocoder(lu.localite).catch(() => null);
    Object.assign(colonnes, { base_locality: lu.localite, base_east: position?.east ?? null, base_north: position?.north ?? null, base_label: position?.label ?? null });
  }
  const touchees = [companyId];
  if (Object.keys(colonnes).length > 0) {
    const { error: ecrit } = await supabase.from("companies").update(colonnes).eq("id", companyId);
    if (ecrit) return { error: `L'enregistrement de ${fiche.name} a échoué. Réessayez.`, ...vide };
  }
  // « Les mêmes pour toutes mes entreprises » : seulement des valeurs non vides, seulement dans les champs VIDES des autres
  // entreprises actives (jamais d'écrasement : chaque entreprise garde ce qu'elle a) ; le message dit qui et quoi.
  const recopies: { nom: string; champs: string[] }[] = [];
  if (memePourToutes) {
    const pleins = CHAMPS_COMMUNS.filter((c) => typeof lu.colonnes[c] === "string" && lu.colonnes[c]!.trim() !== "");
    if (pleins.length > 0) {
      const { data: autres, error: lectureAutres } = await supabase.from("companies").select(`${COLONNES}, is_active`).eq("is_active", true).neq("id", companyId);
      if (lectureAutres) return { error: "La carte est enregistrée, mais les autres entreprises n'ont pas pu être lues : réessayez.", ...vide };
      for (const autre of autres ?? []) {
        const aRemplir = pleins.filter((c) => ficheVide((autre as Record<string, unknown>)[c] as string | null));
        if (aRemplir.length === 0) continue;
        const valeurs: TablesUpdate<"companies"> = Object.fromEntries(aRemplir.map((c) => [c, lu.colonnes[c]]));
        // Encore vides au moment d'écrire (une saisie faite entre-temps n'est pas écrasée).
        let q = supabase.from("companies").update(valeurs).eq("id", autre.id);
        for (const c of aRemplir) q = q.or(`${c}.is.null,${c}.eq.`);
        const { data: ecrit, error: ecritAutre } = await q.select("id");
        if (ecritAutre) return { error: `La carte est enregistrée, mais pas pour ${autre.name} : réessayez.`, ...vide };
        if (!ecrit?.length) continue;
        touchees.push(autre.id);
        recopies.push({ nom: autre.name, champs: aRemplir.map((c) => LIBELLES_CARTE[c]) });
      }
    }
  }

  let repris = 0;
  let lettres = 0;
  let reportRate = false;
  const ouverte = typeof lettreOuverte === "string" && UUID_RE.test(lettreOuverte) ? lettreOuverte : null;
  let reprisDansLaLettre: Repris[] = [];
  for (const id of touchees) {
    const r = await reporterCarteDansLettres(supabase, { companyId: id });
    repris += r.total;
    lettres += r.lettres.length;
    reportRate ||= !!r.error;
    if (ouverte) reprisDansLaLettre = [...reprisDansLaLettre, ...(r.lettres.find((l) => l.draftId === ouverte)?.repris ?? [])];
  }
  // La trace de la lettre ouverte, relue sur sa ligne (elle compte aussi ce qui avait été repris avant).
  const trace = ouverte ? await lireReprisDeLaCarte(supabase, ouverte) : null;
  const pourLaLettre = ouverte ? { reprisDansLaLettre, traceDeLaLettre: trace && "trace" in trace ? trace.trace : [] } : {};
  const manques = (await manquesDesCartes(supabase)) ?? [];
  const reste = manques.find((m) => m.companyId === companyId)?.manques.length ?? 0;
  const message = [
    "Carte enregistrée.",
    repris > 0 ? `${repris} ${repris > 1 ? "informations reprises" : "information reprise"} dans ${lettres > 1 ? `${lettres} lettres` : "1 lettre"} en préparation.` : null,
    reportRate ? "Les lettres en préparation n'ont pas pu être complétées : rouvrez une lettre pour réessayer." : null,
    reste > 0 ? `Il manque encore ${reste} ${reste > 1 ? "informations" : "information"}.` : null,
    ...recopies.map((r) => `Aussi pour ${r.nom} (vide jusque-là) : ${joinFr(r.champs)}.`),
  ]
    .filter(Boolean)
    .join(" ");
  return { message, manques, repris, ...pourLaLettre };
}

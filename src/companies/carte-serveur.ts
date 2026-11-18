import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, TablesUpdate } from "@/lib/database.types";
import { geocodeLocality } from "@/lib/geocode";
import { UUID_RE } from "@/lib/validation";
import { lireReprisDeLaCarte, phraseEnAttente, reporterCarteDansLettres, type LettreEnAttente, type Repris, type TraceReprise } from "@/offers/carte-lettres";
import { manquesCarte, validerCarte, type ChampCarte, type FicheCarte, type SaisieCarte } from "./carte";
import { manquesFiche, type ManqueFiche } from "./fiche";
import { refusDeLEcriture } from "./refus-ecriture";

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
  /**
   * Les lettres jamais modifiées que la carte n'a pas touchées (réécrites au « Garder », ou en cours de réécriture), avec la
   * raison de chacune ; nombre et phrase : les autres que la lettre ouverte (phraseEnAttente ; null : aucune). La lettre ouverte,
   * si elle attend : sa raison dans lettreOuverteEnAttente (phrase : TEXTE_EN_ATTENTE).
   */
  enAttente?: { nombre: number; phrase: string | null; lettres: LettreEnAttente[]; lettreOuverteEnAttente?: LettreEnAttente["raison"] };
};

/** Ce qui manque encore à la carte de chaque entreprise active (pour l'écran). */
export async function manquesDesCartes(supabase: Client): Promise<ManquesEntreprise[] | null> {
  const { data, error } = await supabase.from("companies").select(COLONNES).eq("is_active", true).order("name");
  if (error) return null;
  return (data ?? []).map((c) => ({ companyId: c.id, nom: c.name, manques: manquesCarte(c as unknown as FicheCarte) }));
}

/** Ce qui rend la carte complète (décision du designer, lot 4) : ce que les lettres disent toujours. */
export type EssentielCarte = "telephone" | "email" | "signataire" | "fonction" | "localite";

export type EtatCarte = {
  companyId: string;
  nom: string;
  /** Téléphone, e-mail, signataire, fonction et localité remplis. */
  complete: boolean;
  /** Ce qui manque parmi ces cinq, dans cet ordre. */
  essentiels: EssentielCarte[];
  /** Ce qui manque seulement pour les lettres par la poste (raison sociale, adresse, numéro postal et localité de l'adresse). */
  pourLaPoste: ChampCarte[];
  /** La règle des compteurs (day_counts : signataire, téléphone, e-mail, localité), inchangée. */
  manquesFiche: ManqueFiche[];
  /** Tout ce qui manque à la carte. */
  manques: ChampCarte[];
};

const POUR_LA_POSTE: readonly ChampCarte[] = ["legal_name", "address", "npa_localite"];

/**
 * La carte d'une entreprise est-elle complète (panneau « Garder », lettre) ? complete : téléphone, e-mail, signataire, fonction
 * et localité remplis (la localité reste demandée d'office : elle sert dans le texte, « basée à … ») ; pourLaPoste : ce qui ne
 * manque que pour une lettre par la poste (raison sociale, adresse), rangé à part. null : entreprise introuvable ou lecture
 * manquée.
 */
export async function etatCarte(supabase: Client, companyId: string): Promise<EtatCarte | null> {
  if (typeof companyId !== "string" || !UUID_RE.test(companyId)) return null;
  const { data, error } = await supabase.from("companies").select(COLONNES).eq("id", companyId).maybeSingle();
  if (error || !data) return null;
  const fiche = data as unknown as FicheCarte;
  const mf = manquesFiche(fiche);
  const manques = manquesCarte(fiche);
  const essentiels: EssentielCarte[] = [
    ...(mf.includes("telephone") ? (["telephone"] as const) : []),
    ...(mf.includes("email") ? (["email"] as const) : []),
    ...(mf.includes("signataire") ? (["signataire"] as const) : []),
    ...(manques.includes("signatory_role") ? (["fonction"] as const) : []),
    ...(mf.includes("localite") ? (["localite"] as const) : []),
  ];
  return { companyId, nom: data.name, complete: essentiels.length === 0, essentiels, pourLaPoste: manques.filter((m) => POUR_LA_POSTE.includes(m)), manquesFiche: mf, manques };
}

/**
 * Enregistre les champs de la carte reçus (validerCarte : rien n'est écrit si un champ est refusé), pour cette entreprise
 * seule (décision du patron du 16.11.2026 : chaque entreprise a sa propre carte, rien n'est recopié chez les autres). La
 * localité de base (zone d'intervention) n'est remplie par « NPA localité » que si elle est vide, et alors située
 * (geo.admin.ch). Puis la carte est reportée dans les lettres en préparation de l'entreprise. Rend ce qui manque encore, par
 * entreprise.
 */
export async function enregistrerCarte(
  supabase: Client,
  companyId: string,
  saisie: SaisieCarte,
  {
    geocoder = geocodeLocality,
    lettreOuverte,
  }: { geocoder?: typeof geocodeLocality; /** La lettre ouverte à l'écran (son identifiant). */ lettreOuverte?: string } = {},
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
  // La zone d'intervention : dite après l'enregistrement, trouvée ou non.
  let zone: string | null = null;
  // La localité de base est cherchée quand elle est remplie par la carte, et de nouveau à chaque enregistrement tant que sa
  // position est vide (une recherche manquée n'est jamais définitive).
  const aChercher = lu.localite && !fiche.base_locality?.trim() ? lu.localite : fiche.base_locality?.trim() && fiche.base_east === null ? fiche.base_locality.trim() : null;
  if (aChercher) {
    const position = await geocoder(aChercher).catch(() => null);
    Object.assign(colonnes, { base_locality: aChercher, base_east: position?.east ?? null, base_north: position?.north ?? null, base_label: position?.label ?? null });
    zone = position
      ? `Zone centrée sur : ${position.label}.`
      : `« ${aChercher} » n'a pas été trouvée sur la carte : la zone d'intervention n'est pas calculée (vérifiez l'orthographe de la localité, ou saisissez le numéro postal).`;
  }
  if (Object.keys(colonnes).length > 0) {
    const { error: ecrit } = await supabase.from("companies").update(colonnes).eq("id", companyId);
    // La localité de base et sa position recalculent les notes de l'entreprise dans cette écriture (environ 1,2 s) : attente
    // dépassée ou interblocage, rien n'est écrit (refusDeLEcriture).
    if (ecrit) return { error: refusDeLEcriture(ecrit, `L'enregistrement de ${fiche.name} a échoué. Réessayez.`), ...vide };
  }
  let repris = 0;
  let lettres = 0;
  let reportRate = false;
  const ouverte = typeof lettreOuverte === "string" && UUID_RE.test(lettreOuverte) ? lettreOuverte : null;
  let reprisDansLaLettre: Repris[] = [];
  let attente: LettreEnAttente[] = [];
  {
    const r = await reporterCarteDansLettres(supabase, { companyId });
    attente = r.enAttente ?? [];
    repris += r.total;
    lettres += r.lettres.length;
    reportRate ||= !!r.error;
    if (ouverte) reprisDansLaLettre = r.lettres.find((l) => l.draftId === ouverte)?.repris ?? [];
  }
  // La trace de la lettre ouverte, relue sur sa ligne (elle compte aussi ce qui avait été repris avant).
  const trace = ouverte ? await lireReprisDeLaCarte(supabase, ouverte) : null;
  const pourLaLettre = ouverte ? { reprisDansLaLettre, traceDeLaLettre: trace && "trace" in trace ? trace.trace : [] } : {};
  const manques = (await manquesDesCartes(supabase)) ?? [];
  const reste = manques.find((m) => m.companyId === companyId)?.manques.length ?? 0;
  const message = [
    "Carte enregistrée.",
    zone,
    repris > 0 ? `${repris} ${repris > 1 ? "informations reprises" : "information reprise"} dans ${lettres > 1 ? `${lettres} lettres` : "1 lettre"} en préparation.` : null,
    reportRate ? "Les lettres en préparation n'ont pas pu être complétées : rouvrez une lettre pour réessayer." : null,
    reste > 0 ? `Il manque encore ${reste} ${reste > 1 ? "informations" : "information"}.` : null,
  ]
    .filter(Boolean)
    .join(" ");
  const ouverteAttend = ouverte ? attente.find((a) => a.draftId === ouverte)?.raison : undefined;
  const enAttente = {
    nombre: attente.filter((a) => a.draftId !== ouverte).length,
    phrase: phraseEnAttente(attente, ouverte ?? undefined),
    lettres: attente,
    ...(ouverteAttend ? { lettreOuverteEnAttente: ouverteAttend } : {}),
  };
  return { message, manques, repris, ...pourLaLettre, enAttente };
}

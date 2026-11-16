import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { gardePourEntreprise } from "@/offers/create";
import { jamaisTouchee, type LettreLue } from "@/offers/reecriture";
import { REDACTION_RECENTE_MS } from "@/triage/lettres";

export { texteLettresEnAttente } from "./textes-attente";

// Les lettres que la carte ne touche pas (étape 10, N1) : les mêmes règles que le report du développeur
// (reporterCarteDansLettres, « enAttente »), en lecture seule, pour que l'écran puisse le dire avant et après l'enregistrement
// de la carte. Tant que enregistrerCarteEntreprise ne rend pas « enAttente », c'est cette lecture qui le dit.

type Client = SupabaseClient<Database>;

export type RaisonAttente = "a_reecrire_au_garder" | "reecriture_en_cours";

/** Pour une entreprise : ses lettres jamais modifiées que le report de la carte laisse telles quelles, et pourquoi. */
export async function lettresEnAttenteDeLaCarte(supabase: Client, companyId: string, maintenant = Date.now()): Promise<Map<string, RaisonAttente>> {
  const sortie = new Map<string, RaisonAttente>();
  const { data, error } = await supabase
    .from("offer_drafts")
    .select("*")
    .eq("company_id", companyId)
    .eq("kind", "prise_de_contact")
    .eq("status", "brouillon")
    .is("sent_at", null);
  if (error || !data) return sortie;
  const jamais = data.filter((d) => jamaisTouchee(d as unknown as LettreLue));
  if (jamais.length === 0) return sortie;
  const { data: taches } = await supabase
    .from("jobs")
    .select("payload, created_at, started_at")
    .eq("type", "draft")
    .in("status", ["queued", "running"])
    .eq("payload->>companyId", companyId);
  const enCours = new Set(
    (taches ?? [])
      .filter((t) => (t.payload as { reecrire?: unknown } | null)?.reecrire === true && maintenant - Date.parse(t.started_at ?? t.created_at) < REDACTION_RECENTE_MS)
      .map((t) => String((t.payload as { projectId?: unknown }).projectId ?? "")),
  );
  for (const d of jamais) {
    if (!(await gardePourEntreprise(supabase, d.project_id, companyId))) sortie.set(d.id, "a_reecrire_au_garder");
    else if (enCours.has(d.project_id)) sortie.set(d.id, "reecriture_en_cours");
  }
  return sortie;
}

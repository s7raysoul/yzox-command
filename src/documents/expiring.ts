import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { SOON_DAYS, addDays, documentStatus, isUsable, type DocumentStatus } from "./status";

type Client = SupabaseClient<Database>;

export type ExpiringDocument = {
  id: string;
  company_id: string;
  company_name: string | null;
  doc_type: string;
  label: string | null;
  file_name: string;
  expires_on: string;
  status: DocumentStatus;
};

/**
 * Documents expirés ou qui expirent dans `days` jours, du plus urgent au moins urgent (tableau de bord, récapitulatif du matin).
 * Un document remplacé par un document plus récent du même type (échéance plus tardive) n'est plus signalé.
 * Le récapitulatif passe le client admin, le tableau de bord celui de l'utilisateur.
 */
export async function expiringDocuments(client: Client, days = SOON_DAYS): Promise<ExpiringDocument[]> {
  const today = todayZurich();
  const { data: candidates, error } = await client
    .from("company_documents")
    .select("id, company_id, doc_type, label, file_name, expires_on, companies(name)")
    .lte("expires_on", addDays(today, days))
    .order("expires_on", { ascending: true })
    .limit(200);
  if (error) throw new Error(`Lecture des documents impossible : ${error.message}`);
  if (!candidates?.length) return [];

  // Échéance la plus tardive par entreprise et par type, parmi les documents plus récents que les candidats.
  const { data: newer, error: newerError } = await client
    .from("company_documents")
    .select("company_id, doc_type, expires_on")
    .in("company_id", [...new Set(candidates.map((c) => c.company_id))])
    .gt("expires_on", candidates[0].expires_on!)
    .limit(1000);
  if (newerError) throw new Error(`Lecture des documents impossible : ${newerError.message}`);
  const latest = new Map<string, string>();
  for (const d of newer ?? []) {
    const key = `${d.company_id}|${d.doc_type}`;
    if (d.expires_on && d.expires_on > (latest.get(key) ?? "")) latest.set(key, d.expires_on);
  }

  return candidates
    .filter((c) => c.doc_type === "autre" || (latest.get(`${c.company_id}|${c.doc_type}`) ?? "") <= c.expires_on!)
    .map((c) => ({
      id: c.id,
      company_id: c.company_id,
      company_name: c.companies?.name ?? null,
      doc_type: c.doc_type,
      label: c.label,
      file_name: c.file_name,
      expires_on: c.expires_on!,
      status: documentStatus(c.expires_on, today),
    }));
}

export type ValidDocument = { doc_type: string; label: string | null; expires_on: string | null };

/** Documents encore valables d'une entreprise (sans date ou échéance à venir), un par type sauf « Autre ». */
export async function validDocuments(client: Client, companyId: string): Promise<ValidDocument[]> {
  const { data } = await client
    .from("company_documents")
    .select("doc_type, label, expires_on")
    .eq("company_id", companyId)
    .or(`expires_on.is.null,expires_on.gte.${todayZurich()}`)
    .order("doc_type")
    .order("expires_on", { ascending: false, nullsFirst: false })
    .limit(200);
  const seen = new Set<string>();
  return (data ?? []).filter((d) => {
    if (d.doc_type === "autre") return true;
    if (seen.has(d.doc_type)) return false;
    seen.add(d.doc_type);
    return true;
  });
}

export type LatestDocument = { id: string; doc_type: string; label: string | null; expires_on: string | null; status: DocumentStatus };

/**
 * Meilleur document de chaque type pour une entreprise : un document valable avant un document expiré,
 * puis l'échéance la plus tardive. Sert à la page de l'offre (pièces couvertes par le dossier administratif).
 */
export async function latestDocumentsByType(client: Client, companyId: string) {
  const today = todayZurich();
  const { data } = await client
    .from("company_documents")
    .select("id, doc_type, label, expires_on")
    .eq("company_id", companyId)
    .limit(500);
  const best = new Map<string, LatestDocument>();
  const rank = (d: LatestDocument) => `${isUsable(d.status) ? 1 : 0}|${d.expires_on ?? ""}`;
  for (const row of data ?? []) {
    const doc = { ...row, status: documentStatus(row.expires_on, today) };
    const current = best.get(row.doc_type);
    if (!current || rank(doc) > rank(current)) best.set(row.doc_type, doc);
  }
  return best;
}

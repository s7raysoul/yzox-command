import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { requireUser } from "@/lib/auth";
import { displayHeading } from "@/lib/sentence-case";
import { UUID_RE } from "@/lib/validation";
import { quoteAmounts, isAcceptedVersion } from "@/quotes/amounts";
import { QUOTE_STALE_MS } from "@/quotes/limits";
import { readPositions } from "@/quotes/positions";
import { EcranDevis } from "./ecran-devis";
import type { DevisServeur } from "./types";

// La page d'un devis (lot 5, maquette écrans 11, 14 à 16) : plein écran, sous Chantiers. Lue avec la session de l'équipe (RLS).

const lire = cache(async (quoteId: string) => {
  if (!UUID_RE.test(quoteId)) return null;
  const { supabase } = await requireUser();
  const { data: quote } = await supabase
    .from("quotes")
    .select(
      "id, company_id, number, title, client_name, client_address, client_email, client_phone, status, error, files, positions, total, remarks, version, created_at, sent_at, sent_version, sent_to, sent_channel, accept_until, accepted_at, accepted_name, accepted_version, accepted_net, accepted_gross, outcome, outcome_amount, outcome_note, next_action_on, view_count, last_viewed_at, companies(name), projects(id, title, description, nature, commune, project_analyses(summary))",
    )
    .eq("id", quoteId)
    .maybeSingle();
  return quote;
});

export async function generateMetadata({ params }: { params: Promise<{ quoteId: string }> }): Promise<Metadata> {
  const q = await lire((await params).quoteId);
  return { title: q ? `Devis ${q.number}` : "Devis introuvable" };
}

/** Lecture « en cours » depuis trop longtemps : la tâche de fond a été interrompue. */
function estPerime(createdAt: string) {
  return Date.now() - Date.parse(createdAt) > QUOTE_STALE_MS;
}

/** Prix actuel des articles de la bibliothèque rattachés aux postes, lus par lots ; jamais écrits. */
async function prixDesArticles(companyId: string, ids: string[]) {
  const { supabase } = await requireUser();
  const prix = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await supabase.from("price_items").select("id, unit_price").eq("company_id", companyId).in("id", ids.slice(i, i + 100));
    for (const item of data ?? []) prix.set(item.id, Number(item.unit_price));
  }
  return prix;
}

export default async function DevisPage({ params, searchParams }: { params: Promise<{ quoteId: string }>; searchParams: Promise<{ nouveau?: string }> }) {
  const [{ quoteId }, recherche] = await Promise.all([params, searchParams]);
  const q = await lire(quoteId);
  if (!q) notFound();
  const stored = readPositions(q.positions);
  const ids = [...new Set(stored.flatMap((p) => (p.matched_item_id && UUID_RE.test(p.matched_item_id) ? [p.matched_item_id] : [])))];
  const prix = await prixDesArticles(q.company_id, ids);
  const perime = q.status === "processing" && estPerime(q.created_at);
  const montants = isAcceptedVersion(q) ? quoteAmounts(q) : null;
  const projet = Array.isArray(q.projects) ? q.projects[0] : q.projects;
  const entreprise = Array.isArray(q.companies) ? q.companies[0] : q.companies;

  const devis: DevisServeur = {
    id: q.id,
    companyId: q.company_id,
    entreprise: entreprise?.name ?? "",
    numero: q.number,
    titre: q.title,
    client: { nom: q.client_name ?? "", adresse: q.client_address ?? "", email: q.client_email ?? "", telephone: q.client_phone ?? "" },
    version: q.version,
    status: perime ? "error" : (q.status as DevisServeur["status"]),
    echec: perime ? "la lecture a pris trop de temps et s'est arrêtée" : q.status === "error" ? (q.error ?? "erreur inconnue") : null,
    fichiers: (Array.isArray(q.files) ? q.files : []).flatMap((f) => (f && typeof f === "object" && "name" in f && typeof f.name === "string" ? [f.name] : [])),
    remarques: q.remarks ?? "",
    postes: stored.map((p) => ({
      cfc: p.cfc,
      designation: p.designation,
      quantity: p.quantity,
      unit: p.unit,
      unitPrice: p.unit_price,
      option: p.option === true,
      ia: p.confidence !== null,
      confiance: p.confidence,
      source: p.source,
      note: p.note,
      modifie: p.edited === true,
      lie: Boolean(p.matched_item_id),
      prixBibliotheque: p.matched_item_id ? (prix.get(p.matched_item_id) ?? null) : null,
    })),
    projet: projet ? { id: projet.id, titre: displayHeading(projet) } : null,
    sentAt: q.sent_at,
    sentVersion: q.sent_version,
    sentChannel: q.sent_channel,
    sentTo: q.sent_to,
    acceptedAt: q.accepted_at,
    acceptedName: q.accepted_name,
    outcome: q.outcome,
    outcomeNote: q.outcome_note,
    outcomeAmount: q.outcome_amount,
    nextActionOn: q.next_action_on,
    acceptUntil: q.accept_until,
    viewCount: q.view_count ?? 0,
    lastViewedAt: q.last_viewed_at,
    signe: montants ? { net: montants.net, gross: montants.gross } : null,
  };

  // Rechargée (après un geste qui change le devis sur le serveur : bibliothèque, envoi, copie), la page repart des données
  // lues : la clé change avec la version et les prix de la bibliothèque.
  const cle = `${q.version}:${q.sent_version ?? ""}:${q.outcome ?? ""}:${q.accepted_at ?? ""}:${devis.postes.map((p) => `${p.lie ? 1 : 0}${p.prixBibliotheque ?? ""}`).join(",")}`;
  return <EcranDevis key={cle} devis={devis} nouveau={recherche.nouveau === "1"} />;
}

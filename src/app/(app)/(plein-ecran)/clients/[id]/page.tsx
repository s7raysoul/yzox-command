import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getChoix, getLectureEntreprises } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { requireUser } from "@/lib/auth";
import { todayZurich } from "@/lib/format";
import { lireFicheClient } from "@/quotes/carnet";
import { lireLesDevisParEtat, type LigneDevis } from "@/quotes/par-etat";
import { FicheClient } from "../../../_carnet/fiche-client";

// La fiche d'un client du carnet (lot 5, maquette écran 32), en plein écran : ses coordonnées, ses devis. Avec une entreprise
// choisie en haut, seulement les devis de cette entreprise. Les devis viennent de la même lecture que l'étape Devis (leur état,
// leur montant : un seul mot, un seul nombre).

const lire = cache(async (id: string, companyId: string | null) => {
  const { supabase } = await requireUser();
  return lireFicheClient(supabase, id, companyId);
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const choix = await getChoix();
  const f = await lire((await params).id, choix?.id ?? null);
  return { title: f ? f.client.name : "Client introuvable" };
}

export default async function FicheClientPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [choix, lecture] = await Promise.all([getChoix(), getLectureEntreprises()]);
  const fiche = await lire(id, choix?.id ?? null);
  if (!fiche) notFound();
  const { supabase } = await requireUser();
  const ids = new Set(fiche.devis.map((d) => d.id));
  const parEtat = ids.size > 0 ? await lireLesDevisParEtat(supabase, { companyId: choix?.id ?? null }) : null;
  const devis: LigneDevis[] = parEtat ? Object.values(parEtat.listes).flat().filter((l) => ids.has(l.id)) : [];
  // Dans l'ordre de la fiche (le plus récent d'abord).
  const rang = new Map(fiche.devis.map((d, i) => [d.id, i]));
  devis.sort((a, b) => (rang.get(a.id) ?? 0) - (rang.get(b.id) ?? 0));
  const noms = Object.fromEntries(lecture.toutes.map((e) => [e.id, nomCourt(e)]));

  return (
    <FicheClient
      client={{
        id: fiche.client.id,
        nom: fiche.client.name,
        sorte: fiche.client.kind,
        email: fiche.client.email,
        telephone: fiche.client.phone,
        adresse: fiche.client.address,
        notes: fiche.client.notes,
        architecte: fiche.client.architect_id !== null,
      }}
      devis={devis}
      jour={todayZurich()}
      noms={noms}
      pour={choix?.name ?? null}
    />
  );
}

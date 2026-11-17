import type { Metadata } from "next";
import { getChoix, getEntrepriseAppareil } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { requireUser } from "@/lib/auth";
import { displayHeading } from "@/lib/sentence-case";
import { verifierLettresAuCourrier, type LettreLue } from "@/offers/courrier";
import { localityOf } from "@/app/(app)/tri/labels";
import { nomRetour, retourSur } from "@/lettres/retour";
import { lienDeuxiemeLettre, nomDeLaLettre, refusDeLaDeuxieme } from "@/lettres/deuxieme-lettre";
import { lireDeuxiemesAPoster } from "@/lettres/deuxieme-lettre-lecture";
import { LettresAImprimer, type LettreAImprimer } from "./lettres";

// « Lettres à imprimer » (lot 4, captures 16 et 16b) : à la place de l'ancien « Courrier à poster » (tri/courrier, qui mène
// désormais ici). Les mêmes lettres (messages communs « à imprimer » et lettres par entreprise mises à la poste), le même PDF
// (api/courrier), les mêmes gestes (markLettersPosted, retirer du courrier) : seul l'écran change. Un seul PDF pour toutes,
// puis « C'est posté » ; « Pas celle-ci » la retire et la garde pour plus tard.

export const metadata: Metadata = { title: "Lettres à imprimer" };

// Au-delà, la route PDF refuse la demande : les lettres suivantes s'impriment une fois celles-ci postées.
const MAX_LETTRES = 100;

export default async function LettresAImprimerPage({ searchParams }: { searchParams: Promise<{ retour?: string | string[] }> }) {
  // La flèche ramène d'où l'on vient (G12) : la lettre qui y a mené, sinon Aujourd'hui.
  const chemin = retourSur((await searchParams).retour);
  const retour = chemin ? { href: chemin, label: nomRetour(chemin) } : { href: "/", label: "Aujourd'hui" };
  const [{ supabase }, appareil] = await Promise.all([requireUser(), getEntrepriseAppareil()]);
  const lireCommunes = (entreprise: string | null) => {
    let q = supabase
      .from("project_contacts")
      .select("id, project_id, recipient_name, recipient_address, lead_company_id, companies(name, short_name), projects(title, description, nature, commune, project_analyses(summary))")
      .eq("status", "a_imprimer");
    if (entreprise) q = q.contains("company_ids", [entreprise]);
    return q.order("updated_at", { ascending: true }).limit(MAX_LETTRES);
  };
  const lireParEntreprise = (entreprise: string | null) => {
    let q = supabase
      .from("offer_drafts")
      .select(
        "id, kind, status, channel, recipient_name, recipient_address, recipient_email, sent_at, send_error, content, project_id, company_id, companies(name, short_name), projects(title, description, nature, commune, inquiry_end, project_analyses(summary))",
      )
      .eq("kind", "prise_de_contact")
      .eq("channel", "courrier")
      .eq("status", "pret")
      .is("sent_at", null);
    if (entreprise) q = q.eq("company_id", entreprise);
    return q.order("updated_at", { ascending: true }).limit(MAX_LETTRES);
  };
  // Même lecture que l'ancien écran : avec l'entreprise de l'appareil, relue si le cookie a changé entre-temps.
  const [{ data: communesLues }, { data: lettresLues }, choix] = await Promise.all([lireCommunes(appareil), lireParEntreprise(appareil), getChoix()]);
  const memeChoix = (choix?.id ?? null) === appareil;
  const { data: communes } = memeChoix ? { data: communesLues } : await lireCommunes(choix?.id ?? null);
  const { data: parEntreprise } = memeChoix ? { data: lettresLues } : await lireParEntreprise(choix?.id ?? null);
  const listeCommunes = communes ?? [];
  const aVerifier = (parEntreprise ?? []).slice(0, Math.max(0, MAX_LETTRES - listeCommunes.length));
  // Les deuxièmes lettres par la poste en préparation (décision du patron, 17.11.2026) : dans le même PDF, retenues tant qu'un
  // passage ou le destinataire manque. Liste vide tant que la base n'a pas la table.
  const [verdicts, deuxiemes] = await Promise.all([
    verifierLettresAuCourrier(supabase, aVerifier as unknown as LettreLue[]),
    lireDeuxiemesAPoster(supabase, choix?.id ?? null, Math.max(0, MAX_LETTRES - listeCommunes.length - aVerifier.length)),
  ]);

  const lettres: LettreAImprimer[] = [
    ...listeCommunes.map((l) => {
      const lignes = (l.recipient_address ?? "").split("\n").filter(Boolean);
      return {
        id: l.id,
        sorte: "commune" as const,
        destinataire: [l.recipient_name, localityOf(lignes)].filter(Boolean).join(", ") || "Destinataire",
        chantier: displayHeading(l.projects, { fallback: "Chantier", max: 80 }),
        entreprise: l.companies ? nomCourt({ name: l.companies.name, short_name: l.companies.short_name }) : null,
        href: `/projets/${l.project_id}/contact`,
        refus: null,
        finEnquete: null,
      };
    }),
    ...aVerifier.map((l) => {
      const lignes = (l.recipient_address ?? "").split("\n").filter(Boolean);
      return {
        id: l.id,
        sorte: "lettre" as const,
        destinataire: [l.recipient_name, localityOf(lignes)].filter(Boolean).join(", ") || "Destinataire",
        chantier: displayHeading(l.projects, { fallback: "Chantier", max: 80 }),
        entreprise: l.companies ? nomCourt({ name: l.companies.name, short_name: l.companies.short_name }) : null,
        href: `/chantiers/${l.project_id}/lettre/${l.company_id}`,
        refus: verdicts.get(l.id) ?? null,
        finEnquete: l.projects?.inquiry_end ?? null,
      };
    }),
    ...deuxiemes.map((r) => {
      const lignes = (r.recipient_address ?? "").split("\n").filter(Boolean);
      const draft = r.draft!;
      return {
        id: r.id,
        sorte: "relance" as const,
        etiquette: nomDeLaLettre(r.rang),
        destinataire: [r.recipient_name, localityOf(lignes)].filter(Boolean).join(", ") || "Destinataire",
        chantier: draft.projects ? displayHeading(draft.projects, { fallback: "Chantier", max: 80 }) : "Chantier",
        entreprise: draft.companies ? nomCourt({ name: draft.companies.name, short_name: draft.companies.short_name }) : null,
        href: lienDeuxiemeLettre(draft.project_id, draft.company_id, r.id),
        refus: refusDeLaDeuxieme(r),
        finEnquete: null,
      };
    }),
  ];
  return <LettresAImprimer lettres={lettres} pour={choix?.short ?? null} retour={retour} />;
}

import { Mailbox } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getCompanyMarks } from "@/brand/company-marks";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel, listClass } from "@/components/ui/panel";
import { Revele } from "@/components/ui/revele";
import { getChoix, getEntrepriseAppareil } from "@/companies/choix-serveur";
import { requireUser } from "@/lib/auth";
import { displayHeading } from "@/lib/sentence-case";
import { PageHeader } from "../../page-header";
import { CourrierActions, RemoveFromMailButton } from "../courrier-actions";
import { localityOf } from "@/app/(app)/tri/labels";
import { verifierLettresAuCourrier, type LettreLue } from "@/offers/courrier";

// Au-delà, la route PDF refuse la demande : les lettres suivantes s'impriment une fois celles-ci postées.
const MAX_LETTERS = 100;

export const metadata: Metadata = { title: "Courrier à poster" };

export default async function CourrierPage() {
  const [{ supabase }, appareil] = await Promise.all([requireUser(), getEntrepriseAppareil()]);
  // Avec une entreprise choisie, ses lettres seulement (celles des messages communs qui la comptent) : « Imprimer » ne
  // reçoit qu'elles. La lecture part sur le cookie ; un cookie périmé (rare) la fait relire pour toutes les entreprises.
  const lire = (entreprise: string | null) => {
    let query = supabase
      .from("project_contacts")
      .select(
        "id, project_id, recipient_name, recipient_address, lead_company_id, companies(name), projects(title, description, nature, commune, project_analyses(summary))",
      )
      .eq("status", "a_imprimer");
    if (entreprise) query = query.contains("company_ids", [entreprise]);
    return query.order("updated_at", { ascending: true }).limit(MAX_LETTERS);
  };
  // Les lettres par entreprise par la poste, mises au courrier (« prêtes », jamais parties) : même liste, même PDF.
  const lireLettres = (entreprise: string | null) => {
    let query = supabase
      .from("offer_drafts")
      .select(
        "id, kind, status, channel, recipient_name, recipient_address, recipient_email, sent_at, send_error, content, project_id, company_id, companies(name), projects(title, description, nature, commune, project_analyses(summary))",
      )
      .eq("kind", "prise_de_contact")
      .eq("channel", "courrier")
      .eq("status", "pret")
      .is("sent_at", null);
    if (entreprise) query = query.eq("company_id", entreprise);
    return query.order("updated_at", { ascending: true }).limit(MAX_LETTERS);
  };
  const [{ data: lues }, { data: lettresLues }, marks, choix] = await Promise.all([lire(appareil), lireLettres(appareil), getCompanyMarks(), getChoix()]);
  const memeChoix = (choix?.id ?? null) === appareil;
  const { data } = memeChoix ? { data: lues } : await lire(choix?.id ?? null);
  const { data: lettresParEntreprise } = memeChoix ? { data: lettresLues } : await lireLettres(choix?.id ?? null);
  const letters = data ?? [];
  // Au plus MAX_LETTERS en tout (la route du PDF refuse au-delà). Chaque lettre par entreprise est vérifiée (refusDuCourrier :
  // complète, enquête ouverte, pas de message commun pour le même chantier) : celle qui ne passe pas reste dans la liste avec
  // sa raison, mais ne compte pas parmi les lettres prêtes et ne s'imprime pas.
  const aVerifier = (lettresParEntreprise ?? []).slice(0, Math.max(0, MAX_LETTERS - letters.length));
  const verdicts = await verifierLettresAuCourrier(supabase, aVerifier as unknown as LettreLue[]);
  const parEntreprise = aVerifier.map((l) => ({ ...l, refus: verdicts.get(l.id) ?? null }));
  const pretes = parEntreprise.filter((l) => !l.refus);
  const n = letters.length + pretes.length;

  // Le squelette du Tri (tri/loading.tsx) sert aussi à cette page : elle entre en fondu pendant qu'il sort.
  return (
    <Revele>
      <div className="space-y-8 lg:space-y-10">
        <PageHeader
          back={{ href: "/a-valider", label: "À valider" }}
          title="Courrier à poster"
          description={
            n > 0
              ? n > 1
                ? `${n} lettres prêtes. Imprimez-les, glissez-les dans des enveloppes à fenêtre à droite, puis marquez-les comme postées.`
                : "1 lettre prête. Imprimez-la, glissez-la dans une enveloppe à fenêtre à droite, puis marquez-la comme postée."
              : "Les lettres ajoutées au courrier depuis le tri attendent ici d'être imprimées."
          }
          actions={<CourrierActions ids={letters.map((l) => l.id)} lettres={pretes.map((l) => l.id)} />}
        />

        <Panel flush>
          {n + parEntreprise.length > 0 ? (
            <ul className={listClass}>
              {letters.map((letter) => {
                const lines = (letter.recipient_address ?? "").split("\n").filter(Boolean);
                const place = localityOf(lines);
                // Sceau de l'entreprise qui signe la lettre (lettres avec voisines, « FSC » et « FSP »).
                const mark = marks.get(letter.lead_company_id);
                return (
                  <li key={letter.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 lg:px-6">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <Link href={`/projets/${letter.project_id}/contact`} className="line-clamp-2 font-medium text-fg hover:text-accent hover:underline">
                        {displayHeading(letter.projects, { fallback: "Chantier" })}
                      </Link>
                      <Meta>
                        <MetaItem kind="person" title={lines.join(", ")}>
                          {[letter.recipient_name, place].filter(Boolean).join(", ")}
                        </MetaItem>
                        <MetaItem kind="company" marks={mark ? [mark] : undefined}>{letter.companies?.name}</MetaItem>
                      </Meta>
                    </div>
                    <RemoveFromMailButton contactId={letter.id} />
                  </li>
                );
              })}
              {parEntreprise.map((letter) => {
                const lines = (letter.recipient_address ?? "").split("\n").filter(Boolean);
                const mark = marks.get(letter.company_id);
                return (
                  <li key={letter.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 lg:px-6">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <Link
                        href={`/projets/${letter.project_id}/offre/${letter.company_id}`}
                        className="line-clamp-2 font-medium text-fg hover:text-accent hover:underline"
                      >
                        {displayHeading(letter.projects, { fallback: "Chantier" })}
                      </Link>
                      <Meta>
                        <MetaItem kind="person" title={lines.join(", ")}>
                          {[letter.recipient_name, localityOf(lines)].filter(Boolean).join(", ")}
                        </MetaItem>
                        <MetaItem kind="company" marks={mark ? [mark] : undefined}>{letter.companies?.name}</MetaItem>
                      </Meta>
                      {letter.refus && (
                        <p role="status" className="text-small font-medium text-danger">
                          Pas imprimée : {letter.refus}
                        </p>
                      )}
                    </div>
                    <RemoveFromMailButton draftId={letter.id} />
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              icon={<Mailbox aria-hidden />}
              title={choix ? `Aucune lettre à poster pour ${choix.short}` : "Aucune lettre à poster"}
              action={
                <ButtonLink href="/a-valider" variant="primary">
                  Voir les messages prêts
                </ButtonLink>
              }
            >
              Touchez « Mettre au courrier à poster » sur une lettre par la poste, dans À valider : elle arrive ici.
            </EmptyState>
          )}
        </Panel>
      </div>
    </Revele>
  );
}

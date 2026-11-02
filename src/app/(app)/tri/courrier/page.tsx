import { Mailbox } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getCompanyMarks } from "@/brand/company-marks";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel, listClass } from "@/components/ui/panel";
import { Revele } from "@/components/ui/revele";
import { requireUser } from "@/lib/auth";
import { displayHeading } from "@/lib/sentence-case";
import { PageHeader } from "../../page-header";
import { CourrierActions, RemoveFromMailButton } from "../courrier-actions";
import { localityOf } from "../labels";

// Au-delà, la route PDF refuse la demande : les lettres suivantes s'impriment une fois celles-ci postées.
const MAX_LETTERS = 100;

export const metadata: Metadata = { title: "Courrier à poster" };

export default async function CourrierPage() {
  const { supabase } = await requireUser();
  const [{ data }, marks] = await Promise.all([
    supabase
      .from("project_contacts")
      .select(
        "id, project_id, recipient_name, recipient_address, lead_company_id, companies(name), projects(title, description, nature, commune, project_analyses(summary))",
      )
      .eq("status", "a_imprimer")
      .order("updated_at", { ascending: true })
      .limit(MAX_LETTERS),
    getCompanyMarks(),
  ]);
  const letters = data ?? [];
  const n = letters.length;

  // Le squelette du Tri (tri/loading.tsx) sert aussi à cette page : elle entre en fondu pendant qu'il sort.
  return (
    <Revele>
      <div className="space-y-8 lg:space-y-10">
        <PageHeader
          back={{ href: "/tri", label: "Tri" }}
          title="Courrier à poster"
          description={
            n > 0
              ? n > 1
                ? `${n} lettres prêtes. Imprimez-les, glissez-les dans des enveloppes à fenêtre à droite, puis marquez-les comme postées.`
                : "1 lettre prête. Imprimez-la, glissez-la dans une enveloppe à fenêtre à droite, puis marquez-la comme postée."
              : "Les lettres ajoutées au courrier depuis le tri attendent ici d'être imprimées."
          }
          actions={<CourrierActions ids={letters.map((l) => l.id)} />}
        />

        <Panel flush>
          {n > 0 ? (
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
            </ul>
          ) : (
            <EmptyState
              icon={<Mailbox aria-hidden />}
              title="Aucune lettre à poster"
              action={
                <ButtonLink href="/tri#prets" variant="primary">
                  Voir les messages prêts
                </ButtonLink>
              }
            >
              Touchez « Ajouter au courrier » sur un message prêt du tri : sa lettre arrive ici.
            </EmptyState>
          )}
        </Panel>
      </div>
    </Revele>
  );
}

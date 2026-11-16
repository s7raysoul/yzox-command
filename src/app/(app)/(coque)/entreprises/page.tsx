import { Building2, ChevronRight, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { markLettersFor } from "@/brand/mark";
import { materialFor } from "@/brand/material";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel, listClass } from "@/components/ui/panel";
import { Sceau } from "@/components/ui/sceau";
import { Tag } from "@/components/ui/tag";
import { requireUser } from "@/lib/auth";
import { CFC_LABELS } from "@/lib/referentiels";
import { companiesWithMail } from "@/mail/send";
import { texteLettresCompletees } from "@/offers/carte-lettres";
import { PageHeader } from "../page-header";
import { VitrineBadge, vitrineChecklist } from "./[id]/vitrine-section";

export const metadata: Metadata = { title: "Entreprises" };

// Métiers affichés par ligne ; le reste est résumé (« +3 »).
const TRADES_SHOWN = 4;

// Ligne cliquable alignée en haut (contenu sur plusieurs lignes).
const companyRowClass = "flex min-w-0 items-start gap-4 px-5 py-4 transition-colors hover:bg-surface-2 lg:px-6";

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<{ reprises?: string | string[]; lettres?: string | string[] }> }) {
  const { supabase } = await requireUser();
  const params = await searchParams;
  // Après l'enregistrement d'une fiche : combien de lettres en préparation ont repris ses coordonnées.
  const completees = texteLettresCompletees(params.reprises, params.lettres);
  const [{ data: companies }, { data: signatures }, withMail] = await Promise.all([
    supabase
      .from("companies")
      .select("id, name, activity_description, cfc_codes, cantons, is_active, mark_letters, signatory_name, phone, email, uid_number, logo_path")
      .order("name"),
    supabase.from("company_signatures").select("company_id, signer_name"),
    companiesWithMail(),
  ]);
  const signers = new Map((signatures ?? []).map((s) => [s.company_id, s.signer_name]));
  // Lettres avec voisines (« FSC », « FSP ») : les mêmes sceaux que dans le reste de l'application.
  const letters = markLettersFor(companies ?? []);

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader
        title="Entreprises"
        description="Métiers, zones et coordonnées utilisés pour trier les projets et rédiger les offres."
        actions={
          <ButtonLink href="/entreprises/nouvelle" icon={<Plus aria-hidden />}>
            Ajouter une entreprise
          </ButtonLink>
        }
      />

      {completees && (
        <Notice tone={completees.tone}>
          {completees.texte}
        </Notice>
      )}

      <Panel flush className="pt-2">
        {companies && companies.length > 0 ? (
          <ul className={listClass}>
            {companies.map((c) => {
              const trades = c.cfc_codes.map((code) => CFC_LABELS[code] ?? `CFC ${code}`);
              const more = trades.length - TRADES_SHOWN;
              return (
                <li key={c.id}>
                  <Link href={`/entreprises/${c.id}`} className={companyRowClass}>
                    {/* Sceau carré de l'entreprise, à côté de son nom (jamais rond : il ne se confond pas avec un membre de l'équipe). */}
                    <Sceau letters={letters.get(c.id) ?? "?"} material={materialFor(c.cfc_codes)} size={40} className="mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                        <h2 className="min-w-0 truncate font-sans text-body font-medium text-fg">{c.name}</h2>
                        <VitrineBadge checklist={vitrineChecklist(c, { signer: signers.get(c.id) ?? null, mail: withMail.has(c.id) })} />
                        {!c.is_active && <Badge>Inactive</Badge>}
                      </div>
                      {c.activity_description && <p className="mt-0.5 line-clamp-2 text-small text-muted">{c.activity_description}</p>}
                      {trades.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {trades.slice(0, TRADES_SHOWN).map((trade) => (
                            <Tag key={trade} className="max-w-full">
                              <span className="truncate">{trade}</span>
                            </Tag>
                          ))}
                          {more > 0 && (
                            <span title={trades.slice(TRADES_SHOWN).join(", ")}>
                              <Tag>
                                +{more}
                                <span className="sr-only"> autres métiers</span>
                              </Tag>
                            </span>
                          )}
                        </div>
                      )}
                      <Meta className="mt-2.5">
                        <MetaItem kind="place" title="Cantons">
                          {c.cantons.join(", ")}
                        </MetaItem>
                      </Meta>
                    </div>
                    <ChevronRight className="mt-2.5 shrink-0 text-faint" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            icon={<Building2 aria-hidden />}
            title="Aucune entreprise pour l'instant"
            action={
              <ButtonLink href="/entreprises/nouvelle" icon={<Plus aria-hidden />}>
                Ajouter une entreprise
              </ButtonLink>
            }
          >
            Ajoutez les entreprises du groupe : leurs métiers et leurs cantons servent à trier les projets.
          </EmptyState>
        )}
      </Panel>
    </div>
  );
}

import { Building2, ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel, listClass } from "@/components/ui/panel";
import { Tag } from "@/components/ui/tag";
import { requireUser } from "@/lib/auth";
import { CFC_LABELS } from "@/lib/referentiels";
import { PageHeader } from "../page-header";

// Métiers affichés par ligne ; le reste est résumé (« +3 »).
const TRADES_SHOWN = 4;

// Ligne cliquable alignée en haut (contenu sur plusieurs lignes).
const companyRowClass = "flex min-w-0 items-start gap-4 px-5 py-4 transition-colors hover:bg-surface-2 lg:px-6";

export default async function CompaniesPage() {
  const { supabase } = await requireUser();
  const { data: companies } = await supabase
    .from("companies")
    .select("id, name, activity_description, cfc_codes, cantons, is_active")
    .order("name");

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader
        title="Entreprises"
        description="Métiers, zones et coordonnées utilisés pour trier les projets et rédiger les offres."
        actions={
          <ButtonLink href="/entreprises/nouvelle" variant="primary" icon={<Plus aria-hidden />}>
            Ajouter une entreprise
          </ButtonLink>
        }
      />

      <Panel flush className="pt-2">
        {companies && companies.length > 0 ? (
          <ul className={listClass}>
            {companies.map((c) => {
              const trades = c.cfc_codes.map((code) => CFC_LABELS[code] ?? `CFC ${code}`);
              const more = trades.length - TRADES_SHOWN;
              return (
                <li key={c.id}>
                  <Link href={`/entreprises/${c.id}`} className={companyRowClass}>
                    {/* Pastille neutre d'entreprise (pas d'initiales : elles se confondent avec les membres de l'équipe). */}
                    <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-[10px] bg-surface-2 text-muted">
                      <Building2 aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                        <h2 className="min-w-0 truncate font-sans text-body font-medium text-fg">{c.name}</h2>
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

import { Send } from "lucide-react";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Deadline } from "@/components/ui/deadline";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel, listClass } from "@/components/ui/panel";
import { requireUser } from "@/lib/auth";
import { projectHeading, shortDate, todayZurich } from "@/lib/format";
import { CLOSED_OUTCOMES, OUTCOMES, formatChf } from "@/offers/outcomes";
import { PageHeader } from "../page-header";
import { OutcomeForm } from "./outcome-form";
import { STAGE_DOTS } from "./stages";

const LIMIT = 500;

type Filters = { entreprise?: string; etape?: string };

function filterHref(entreprise?: string, etape?: string) {
  const params = new URLSearchParams();
  if (entreprise) params.set("entreprise", entreprise);
  if (etape) params.set("etape", etape);
  const query = params.toString();
  return query ? `/suivi?${query}` : "/suivi";
}

export default async function FollowUpPage({ searchParams }: { searchParams: Promise<Filters> }) {
  const filters = await searchParams;
  const { supabase } = await requireUser();
  const today = todayZurich();

  const { data: companies } = await supabase.from("companies").select("id, name").eq("is_active", true).order("name");
  const company = companies?.find((c) => c.id === filters.entreprise);

  let query = supabase
    .from("offer_drafts")
    .select(
      "id, kind, recipient_email, sent_at, outcome, outcome_amount, outcome_note, next_action_on, project_id, company_id, projects(title, description, nature, commune, canton, project_analyses(summary)), companies(name)",
    )
    .eq("status", "envoye")
    .order("sent_at", { ascending: false, nullsFirst: false })
    .limit(LIMIT);
  if (company) query = query.eq("company_id", company.id);
  const { data: sent } = await query;
  const items = sent ?? [];

  const allColumns = OUTCOMES.map((o) => ({ ...o, items: items.filter((d) => (d.outcome ?? "en_attente") === o.code) }));
  // ?etape= : une seule colonne affichée (filtre d'affichage, les envois chargés ne changent pas).
  const stage = allColumns.find((c) => c.code === filters.etape);
  const columns = stage ? [stage] : allColumns;

  return (
    <div className="space-y-8 lg:space-y-10">
      <div className="space-y-5">
        <PageHeader
          title="Suivi"
          description="Notez à la main la suite donnée à chaque envoi : réponse, visite, devis, affaire gagnée ou perdue."
        />
        {companies && companies.length > 0 && (
          <FilterTabs
            label="Filtrer par entreprise"
            tabs={[
              { href: filterHref(undefined, stage?.code), label: "Toutes les entreprises", active: !company },
              ...companies.map((c) => ({ href: filterHref(c.id, stage?.code), label: c.name, active: company?.id === c.id })),
            ]}
          />
        )}
      </div>

      {items.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Send aria-hidden />}
            title={company ? `Aucun envoi à suivre pour ${company.name}` : "Aucun envoi à suivre"}
            action={
              <ButtonLink href="/a-valider" size="sm">
                Ouvrir « À valider »
              </ButtonLink>
            }
          >
            Les e-mails et offres envoyés depuis la page « À valider » apparaissent ici.
          </EmptyState>
        </Panel>
      ) : (
        <div className="space-y-4">
          {/* Filtre par étape, avec le nombre d'envois de chaque étape. */}
          <FilterTabs
            label="Filtrer par étape"
            tabs={[
              { href: filterHref(company?.id), label: "Toutes les étapes", count: items.length, active: !stage },
              ...allColumns.map((c) => ({
                href: filterHref(company?.id, c.code),
                label: (
                  <>
                    <span className={cn("size-2 shrink-0 rounded-full", STAGE_DOTS[c.code])} aria-hidden />
                    {c.label}
                  </>
                ),
                count: c.items.length,
                active: stage?.code === c.code,
              })),
            ]}
          />
          {items.length === LIMIT && <p className="text-small text-muted">Les {LIMIT} envois les plus récents.</p>}

          {/* Colonnes empilées sur téléphone, sur deux colonnes sur tablette, côte à côte (défilement horizontal) sur grand écran. */}
          <div className="grid gap-4 md:grid-cols-2 lg:flex lg:items-start lg:overflow-x-auto lg:pb-2">
            {columns.map((column) => (
              <section
                key={column.code}
                id={column.code}
                aria-labelledby={`etape-${column.code}`}
                className={cn("min-w-0 scroll-mt-24 rounded-panel border border-line bg-surface", stage ? "md:col-span-2 lg:flex-1" : "lg:w-[18rem] lg:shrink-0")}
              >
                <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
                  <h2 id={`etape-${column.code}`} className="flex min-w-0 items-center gap-2 font-display text-[15px] text-fg">
                    <span className={cn("size-2 shrink-0 rounded-full", STAGE_DOTS[column.code])} aria-hidden />
                    <span className="truncate">{column.label}</span>
                  </h2>
                  <span className="inline-grid h-6 min-w-6 place-items-center rounded-full bg-surface-2 px-2 text-micro font-semibold text-fg-2 tabular-nums">
                    {column.items.length}
                    <span className="sr-only"> {column.items.length > 1 ? "envois" : "envoi"}</span>
                  </span>
                </header>
                {column.items.length === 0 ? (
                  <p className="px-4 py-6 text-center text-small text-muted">Aucun envoi</p>
                ) : (
                  <ul className={cn(listClass, "lg:max-h-[70vh] lg:overflow-y-auto")}>
                    {column.items.map((d) => {
                      const title = projectHeading(d.projects, "Projet");
                      const open = !CLOSED_OUTCOMES.includes(d.outcome ?? "en_attente");
                      const kind = d.kind === "offre" ? "Offre" : "Prise de contact";
                      return (
                        <li key={d.id} className="min-w-0 space-y-2 px-4 py-3.5">
                          <Link
                            href={`/projets/${d.project_id}/offre/${d.company_id}`}
                            className="line-clamp-2 text-[15px] font-medium text-fg hover:text-accent hover:underline"
                          >
                            {title}
                          </Link>
                          <Meta>
                            <MetaItem kind="company">{d.companies?.name}</MetaItem>
                            <MetaItem kind="place">{[d.projects?.commune, d.projects?.canton].filter(Boolean).join(", ")}</MetaItem>
                            <MetaItem kind="date">{d.sent_at ? `${kind} envoyée le ${shortDate(d.sent_at, today)}` : kind}</MetaItem>
                            <MetaItem kind="email" title="Destinataire">
                              {d.recipient_email}
                            </MetaItem>
                          </Meta>
                          {(d.outcome_amount != null || d.next_action_on) && (
                            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                              {d.outcome_amount != null && <p className="font-semibold text-fg tabular-nums">{formatChf(d.outcome_amount)}</p>}
                              {d.next_action_on &&
                                (open ? (
                                  <Deadline date={d.next_action_on} label="Prochaine action" today={today} showDate />
                                ) : (
                                  <p className="text-small text-muted tabular-nums">Prochaine action le {shortDate(d.next_action_on, today)}</p>
                                ))}
                            </div>
                          )}
                          {d.outcome_note && (
                            <p title={d.outcome_note} className="line-clamp-3 text-small whitespace-pre-line text-muted">
                              {d.outcome_note}
                            </p>
                          )}
                          <OutcomeForm
                            draftId={d.id}
                            projectTitle={title}
                            outcome={d.outcome ?? "en_attente"}
                            amount={d.outcome_amount}
                            note={d.outcome_note}
                            nextActionOn={d.next_action_on}
                          />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

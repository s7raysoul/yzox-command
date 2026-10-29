import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { formatDate, todayZurich } from "@/lib/format";
import { CLOSED_OUTCOMES, OUTCOMES, formatChf } from "@/offers/outcomes";
import { PageHeader } from "../page-header";
import { OutcomeForm } from "./outcome-form";

const LIMIT = 500;

type Filters = { entreprise?: string };

function filterHref(entreprise?: string) {
  return entreprise ? `/suivi?entreprise=${entreprise}` : "/suivi";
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
      "id, kind, recipient_email, sent_at, outcome, outcome_amount, outcome_note, next_action_on, project_id, company_id, projects(title, description, commune, canton), companies(name)",
    )
    .eq("status", "envoye")
    .order("sent_at", { ascending: false, nullsFirst: false })
    .limit(LIMIT);
  if (company) query = query.eq("company_id", company.id);
  const { data: sent } = await query;
  const items = sent ?? [];

  const columns = OUTCOMES.map((o) => ({ ...o, items: items.filter((d) => (d.outcome ?? "en_attente") === o.code) }));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Après l'envoi"
        title="Suivi"
        description="Notez la suite donnée à chaque envoi : réponse, visite, devis, affaire gagnée ou perdue. Les résultats se saisissent à la main."
      />

      <div className="space-y-2">
        <nav className="flex flex-wrap gap-2" aria-label="Filtrer par entreprise">
          <FilterChip href={filterHref()} active={!company}>
            Toutes les entreprises
          </FilterChip>
          {companies?.map((c) => (
            <FilterChip key={c.id} href={filterHref(c.id)} active={company?.id === c.id}>
              {c.name}
            </FilterChip>
          ))}
        </nav>
        {/* Résumé par étape, et raccourci vers chaque colonne (empilées sur téléphone, défilantes sur grand écran). */}
        <nav className="flex flex-wrap gap-2" aria-label="Aller à une étape">
          {columns.map((c) => (
            <a key={c.code} href={`#${c.code}`} className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${c.className}`}>
              {c.label} · {c.items.length}
            </a>
          ))}
        </nav>
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line-strong bg-surface p-8 text-center">
          <p className="font-medium text-fg-2">Aucun envoi à suivre</p>
          <p className="mt-1 text-sm text-muted">
            Les e-mails et offres envoyés depuis la page{" "}
            <Link href="/a-valider" className="font-medium text-accent hover:underline">
              À valider
            </Link>{" "}
            apparaissent ici.
          </p>
        </div>
      ) : (
        <>
          {items.length === LIMIT && <p className="text-sm text-muted">Les {LIMIT} envois les plus récents.</p>}
          {/* Colonnes empilées sur téléphone, côte à côte (défilement horizontal) sur grand écran. */}
          <div className="grid gap-4 md:grid-cols-2 lg:flex lg:items-start lg:overflow-x-auto lg:pb-2">
            {columns.map((column) => (
              <section
                key={column.code}
                id={column.code}
                aria-label={column.label}
                className="min-w-0 scroll-mt-24 rounded-2xl border border-line bg-surface lg:w-64 lg:shrink-0"
              >
                <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
                  <span className={`truncate rounded-full px-2 py-0.5 text-xs font-medium ${column.className}`}>{column.label}</span>
                  <span className="text-sm font-semibold tabular-nums text-fg-2">{column.items.length}</span>
                </header>
                {column.items.length === 0 ? (
                  <p className="px-4 py-6 text-center text-sm text-faint">Aucun envoi</p>
                ) : (
                  <ul className="space-y-3 p-3 lg:max-h-[70vh] lg:overflow-y-auto">
                    {column.items.map((d) => {
                      const title = d.projects?.title ?? d.projects?.description ?? "Projet";
                      const open = !CLOSED_OUTCOMES.includes(d.outcome ?? "en_attente");
                      const due = open && d.next_action_on != null && d.next_action_on <= today;
                      return (
                        <li key={d.id} className="min-w-0 space-y-2 rounded-xl border border-line bg-bg p-3">
                          <div className="min-w-0 space-y-1">
                            <Link
                              href={`/projets/${d.project_id}/offre/${d.company_id}`}
                              className="line-clamp-2 text-sm font-medium hover:text-accent hover:underline"
                            >
                              {title}
                            </Link>
                            <p className="truncate text-xs text-muted">
                              {[d.companies?.name, d.projects?.commune, d.projects?.canton].filter(Boolean).join(" · ")}
                            </p>
                            <p className="truncate text-xs text-muted">
                              {d.kind === "offre" ? "Offre" : "Prise de contact"}
                              {d.sent_at && ` envoyée le ${formatDate(d.sent_at)}`}
                              {d.recipient_email && ` à ${d.recipient_email}`}
                            </p>
                          </div>
                          {d.outcome_amount != null && (
                            <p className="text-sm font-semibold tabular-nums">{formatChf(d.outcome_amount)}</p>
                          )}
                          {d.next_action_on && (
                            <p className={`text-xs ${due ? "font-medium text-danger" : "text-fg-2"}`}>
                              Prochaine action le {formatDate(d.next_action_on)}
                            </p>
                          )}
                          {d.outcome_note && (
                            <p title={d.outcome_note} className="line-clamp-3 whitespace-pre-line text-xs text-muted">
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
        </>
      )}
    </div>
  );
}

function FilterChip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`rounded-full border px-3 py-1 text-sm ${
        active ? "border-accent bg-accent text-white" : "border-line-strong bg-surface text-fg-2 hover:border-muted"
      }`}
    >
      {children}
    </Link>
  );
}

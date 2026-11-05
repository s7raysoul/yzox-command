import { Check, ChevronDown, Minus, Phone, TriangleAlert } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { Meta, MetaItem } from "@/components/ui/meta";
import { ScoreBars } from "@/components/ui/score";
import { Tag } from "@/components/ui/tag";
import type { DossierExtraction } from "@/dossiers/schema";
import type { FileReport } from "@/dossiers/files";
import { longDate } from "@/lib/format";
import { CFC_LABELS } from "@/lib/referentiels";

// Adéquation de l'entreprise, lue comme un score : forte = 3 barres, moyenne = 2, faible = 1.
const FIT = {
  forte: { label: "Forte", bars: 3 },
  moyenne: { label: "Moyenne", bars: 2 },
  faible: { label: "Faible", bars: 1 },
} as const;

/** Heure lue dans le dossier (« 11:00 », « 09:30 ») écrite comme partout à l'écran : « 11 h », « 9 h 30 » ; autre forme gardée. */
function clockTime(time: string) {
  const match = /^(\d{1,2})[:.h](\d{2})$/.exec(time.trim());
  if (!match) return time;
  const minutes = match[2] === "00" ? "" : ` ${match[2]}`;
  return `${Number(match[1])} h${minutes}`;
}

/** Liste bordée à filets (dates clés, critères). */
const boxedList = "divide-y divide-line rounded-row border border-line";

export function DossierFiche({ fiche, files, today }: { fiche: DossierExtraction; files: FileReport[]; today: string }) {
  const ignored = files.filter((f) => !f.used);
  const read = files.length - ignored.length;

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <p className="max-w-[72ch] text-fg">{fiche.summary}</p>
        {(fiche.object || fiche.contracting_authority || fiche.procedure) && (
          <dl className="grid gap-x-6 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)] sm:gap-y-2">
            {fiche.object && <Row label="Objet">{fiche.object}</Row>}
            {fiche.contracting_authority && <Row label="Adjudicateur">{fiche.contracting_authority}</Row>}
            {fiche.procedure && <Row label="Procédure">{fiche.procedure}</Row>}
          </dl>
        )}
      </div>

      {fiche.key_dates.length > 0 && (
        <Block title="Dates clés">
          <ul className={boxedList}>
            {fiche.key_dates.map((d, i) => {
              const past = d.date !== "" && d.date < today;
              return (
                <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3">
                  <span className="min-w-0">
                    <span className={cn("font-medium", past ? "text-muted" : "text-fg")}>{d.label}</span>
                    {/* « Obligatoire » au contour d'encre, comme dans l'Agenda : ni un jour ni une erreur. */}
                    {d.mandatory && (
                      <span className="ml-2 inline-flex h-6 items-center rounded-full px-2.5 align-middle text-micro font-semibold whitespace-nowrap text-fg ring-1 ring-ink ring-inset">
                        Obligatoire
                      </span>
                    )}
                    {d.note && <span className="block text-small text-muted">{d.note}</span>}
                  </span>
                  <span className={cn("text-small tabular-nums", past ? "text-muted" : "font-medium text-fg-2")}>
                    {d.date ? (/^\d{4}-\d{2}-\d{2}$/.test(d.date) ? longDate(d.date) : d.date) : "Date non précisée"}
                    {d.time && ` à ${clockTime(d.time)}`}
                    {past && <span className="sr-only"> (passée)</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </Block>
      )}

      {fiche.company_fit.length > 0 && (
        <Block title="Pour quelle entreprise ?">
          <ul className="space-y-3">
            {fiche.company_fit.map((c, i) => {
              const fit = FIT[c.fit] ?? FIT.faible;
              return (
                <li key={i} className="flex items-start gap-3">
                  <span className="inline-flex w-24 shrink-0 items-center gap-2 pt-1 text-small font-medium text-fg-2">
                    <ScoreBars score={fit.bars} />
                    <span>
                      <span className="sr-only">Adéquation </span>
                      {fit.label}
                    </span>
                  </span>
                  <span className="min-w-0">
                    <span className="block font-medium text-fg">{c.company}</span>
                    {c.comment && <span className="block text-small text-muted">{c.comment}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </Block>
      )}

      {fiche.lots.length > 0 && (
        <Block title="Lots">
          <ul className={boxedList}>
            {fiche.lots.map((l, i) => (
              <li key={i} className="px-4 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                  <span className="min-w-0 font-medium text-fg">{l.name}</span>
                  {l.estimated_value && <span className="text-small text-fg-2 tabular-nums">{l.estimated_value}</span>}
                </div>
                {l.description && <p className="mt-0.5 text-small text-muted">{l.description}</p>}
              </li>
            ))}
          </ul>
        </Block>
      )}

      {fiche.award_criteria.length > 0 && (
        <Block title="Critères d'adjudication">
          <ul className={boxedList}>
            {fiche.award_criteria.map((c, i) => (
              <li key={i} className="px-4 py-3">
                <div className="flex justify-between gap-4">
                  <span className="min-w-0 font-medium text-fg">{c.criterion}</span>
                  <span className="shrink-0 font-semibold text-fg tabular-nums">{c.weight}</span>
                </div>
                {c.details && <p className="mt-0.5 text-small text-muted">{c.details}</p>}
              </li>
            ))}
          </ul>
        </Block>
      )}

      {fiche.attention_points.length > 0 && (
        // Points d'attention « à vérifier » : cadre tireté, lavis et triangle (le sens ne passe pas par la couleur seule).
        <section className="a-verifier rounded-row p-4 sm:p-5">
          <h3 className="flex items-center gap-2 text-body font-semibold font-stretch-normal tracking-normal text-fg">
            <TriangleAlert className="text-accent" aria-hidden />
            Points d&apos;attention
          </h3>
          <List items={fiche.attention_points} className="mt-2 text-fg-2 marker:text-accent" />
        </section>
      )}

      {fiche.offer_checklist.length > 0 && (
        <Block title="Pour déposer l'offre">
          <ol className="space-y-2">
            {fiche.offer_checklist.map((item, i) => (
              <li key={i} className="flex gap-3 text-fg-2">
                <span className="mt-[3px] size-4 shrink-0 rounded-[4px] border border-line-strong bg-surface" aria-hidden />
                <span className="min-w-0">{item}</span>
              </li>
            ))}
          </ol>
        </Block>
      )}

      <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
        <ListBlock title="Conditions de participation" items={fiche.participation_conditions} />
        <ListBlock title="Documents à fournir" items={fiche.documents_to_provide} />
        <ListBlock title="Garanties et assurances" items={fiche.guarantees_insurance} />
        <ListBlock title="Quantités principales" items={fiche.key_quantities} />
        <ListBlock title="Exigences techniques" items={fiche.technical_requirements} />
        {fiche.contacts.length > 0 && (
          <Block title="Contacts">
            <ul className="space-y-3">
              {fiche.contacts.map((c, i) => (
                <li key={i} className="min-w-0">
                  <p className="text-fg">
                    <span className="font-medium">{c.name || c.role}</span>
                    {c.name && c.role && <span className="text-muted">, {c.role}</span>}
                  </p>
                  {(c.email || c.phone) && (
                    <Meta className="mt-0.5">
                      {[c.email, c.phone]
                        .filter(Boolean)
                        .map((v, j) =>
                          v.includes("@") ? (
                            <MetaItem key={j} kind="email">
                              <a href={`mailto:${v}`} className="text-accent hover:underline">
                                {v}
                              </a>
                            </MetaItem>
                          ) : (
                            <MetaItem key={j} icon={<Phone aria-hidden />}>
                              <span className="tabular-nums">{v}</span>
                            </MetaItem>
                          ),
                        )}
                    </Meta>
                  )}
                </li>
              ))}
            </ul>
          </Block>
        )}
      </div>

      {fiche.trades.length > 0 && (
        <Block title="Métiers concernés">
          <ul className="flex flex-wrap gap-1.5">
            {fiche.trades.map((t) => (
              <li key={t.cfc} title={t.reason}>
                <Tag>{CFC_LABELS[t.cfc] ?? `CFC ${t.cfc}`}</Tag>
              </li>
            ))}
          </ul>
        </Block>
      )}

      <details className="group text-small text-muted">
        <summary className="inline-flex h-10 cursor-pointer list-none items-center gap-1.5 rounded-control font-medium text-fg-2 hover:text-fg pointer-fine:lg:h-8 [&::-webkit-details-marker]:hidden">
          <ChevronDown className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
          {read} fichier{read > 1 ? "s" : ""} lu{read > 1 ? "s" : ""}
          {ignored.length > 0 && `, ${ignored.length} ignoré${ignored.length > 1 ? "s" : ""}`}
        </summary>
        <ul className="mt-2 space-y-1 pl-1">
          {files.map((f, i) => (
            <li key={i} className={cn("flex items-start gap-2", f.used ? "text-fg-2" : "text-muted")}>
              {f.used ? (
                <Check className="mt-px size-4 text-success" aria-label="Lu" />
              ) : (
                <Minus className="mt-px size-4 text-faint" aria-label="Ignoré" />
              )}
              <span className="min-w-0 break-words">
                {f.name}
                {f.note && ` (${f.note})`}
              </span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-small text-muted sm:text-body">{label}</dt>
      <dd className="mb-2 min-w-0 break-words text-fg sm:mb-0">{children}</dd>
    </>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0">
      <h3 className="mb-3 text-body font-semibold font-stretch-normal tracking-normal text-fg">{title}</h3>
      {children}
    </section>
  );
}

function List({ items, className = "" }: { items: string[]; className?: string }) {
  return (
    <ul className={cn("list-disc space-y-1.5 pl-5 marker:text-faint", className)}>
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}

function ListBlock({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <Block title={title}>
      <List items={items} className="text-fg-2" />
    </Block>
  );
}

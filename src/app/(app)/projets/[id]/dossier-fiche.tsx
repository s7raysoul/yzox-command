import type { DossierExtraction } from "@/dossiers/schema";
import type { FileReport } from "@/dossiers/files";
import { formatDate } from "@/lib/format";
import { CFC_LABELS } from "@/lib/referentiels";

const FIT_STYLES = {
  forte: "bg-success text-on-solid",
  moyenne: "bg-success-soft text-success",
  faible: "bg-surface-2 text-muted",
} as const;

export function DossierFiche({ fiche, files, today }: { fiche: DossierExtraction; files: FileReport[]; today: string }) {
  const ignored = files.filter((f) => !f.used);

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className="leading-relaxed text-fg">{fiche.summary}</p>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
          {fiche.object && <Row label="Objet">{fiche.object}</Row>}
          {fiche.contracting_authority && <Row label="Adjudicateur">{fiche.contracting_authority}</Row>}
          {fiche.procedure && <Row label="Procédure">{fiche.procedure}</Row>}
        </dl>
      </div>

      {fiche.key_dates.length > 0 && (
        <Block title="Dates clés">
          <ul className="divide-y divide-line rounded-lg border border-line">
            {fiche.key_dates.map((d, i) => {
              const past = d.date !== "" && d.date < today;
              return (
                <li key={i} className={`flex flex-wrap items-baseline justify-between gap-2 px-3 py-2 text-sm ${past ? "text-faint" : ""}`}>
                  <span className="font-medium">
                    {d.label}
                    {d.mandatory && (
                      <span className="ml-2 rounded-full bg-danger-soft px-2 py-0.5 text-xs font-medium text-danger">Obligatoire</span>
                    )}
                    {d.note && <span className="block font-normal text-muted">{d.note}</span>}
                  </span>
                  <span className="tabular-nums">
                    {d.date ? formatDate(d.date) : "—"}
                    {d.time && ` · ${d.time}`}
                  </span>
                </li>
              );
            })}
          </ul>
        </Block>
      )}

      {fiche.company_fit.length > 0 && (
        <Block title="Pour quelle entreprise ?">
          <ul className="space-y-2">
            {fiche.company_fit.map((c, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-2 text-sm">
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${FIT_STYLES[c.fit]}`}>{c.fit}</span>
                <span className="font-medium">{c.company}</span>
                <span className="text-muted">{c.comment}</span>
              </li>
            ))}
          </ul>
        </Block>
      )}

      {fiche.lots.length > 0 && (
        <Block title="Lots">
          <ul className="space-y-2 text-sm">
            {fiche.lots.map((l, i) => (
              <li key={i}>
                <span className="font-medium">{l.name}</span>
                {l.estimated_value && <span className="text-muted"> · {l.estimated_value}</span>}
                {l.description && <p className="text-muted">{l.description}</p>}
              </li>
            ))}
          </ul>
        </Block>
      )}

      {fiche.award_criteria.length > 0 && (
        <Block title="Critères d'adjudication">
          <ul className="divide-y divide-line rounded-lg border border-line text-sm">
            {fiche.award_criteria.map((c, i) => (
              <li key={i} className="px-3 py-2">
                <div className="flex justify-between gap-4">
                  <span className="font-medium">{c.criterion}</span>
                  <span className="shrink-0 font-semibold tabular-nums">{c.weight}</span>
                </div>
                {c.details && <p className="text-muted">{c.details}</p>}
              </li>
            ))}
          </ul>
        </Block>
      )}

      {fiche.attention_points.length > 0 && (
        <div className="rounded-xl border border-warning/30 bg-warning-soft p-4">
          <h3 className="mb-2 font-semibold text-warning">Points d&apos;attention</h3>
          <List items={fiche.attention_points} className="text-warning" />
        </div>
      )}

      {fiche.offer_checklist.length > 0 && (
        <Block title="Pour déposer l'offre">
          <ol className="space-y-1.5 text-sm">
            {fiche.offer_checklist.map((item, i) => (
              <li key={i} className="flex gap-2">
                <span className="mt-0.5 size-4 shrink-0 rounded border border-line-strong" aria-hidden />
                {item}
              </li>
            ))}
          </ol>
        </Block>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <ListBlock title="Conditions de participation" items={fiche.participation_conditions} />
        <ListBlock title="Documents à fournir" items={fiche.documents_to_provide} />
        <ListBlock title="Garanties et assurances" items={fiche.guarantees_insurance} />
        <ListBlock title="Quantités principales" items={fiche.key_quantities} />
        <ListBlock title="Exigences techniques" items={fiche.technical_requirements} />
        {fiche.contacts.length > 0 && (
          <Block title="Contacts">
            <ul className="space-y-1.5 text-sm">
              {fiche.contacts.map((c, i) => (
                <li key={i}>
                  <span className="font-medium">{c.name || c.role}</span>
                  {c.name && c.role && <span className="text-muted"> · {c.role}</span>}
                  <span className="block text-muted">
                    {[c.email, c.phone].filter(Boolean).map((v, j) =>
                      v.includes("@") ? (
                        <a key={j} href={`mailto:${v}`} className="mr-3 text-accent hover:underline">
                          {v}
                        </a>
                      ) : (
                        <span key={j} className="mr-3">
                          {v}
                        </span>
                      ),
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </Block>
        )}
      </div>

      {fiche.trades.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {fiche.trades.map((t) => (
            <span key={t.cfc} title={t.reason} className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">
              {CFC_LABELS[t.cfc] ?? `CFC ${t.cfc}`}
            </span>
          ))}
        </div>
      )}

      <details className="text-sm text-muted">
        <summary className="cursor-pointer">
          {files.length - ignored.length} fichier{files.length - ignored.length > 1 ? "s" : ""} lu
          {files.length - ignored.length > 1 ? "s" : ""}
          {ignored.length > 0 && `, ${ignored.length} ignoré${ignored.length > 1 ? "s" : ""}`}
        </summary>
        <ul className="mt-2 space-y-0.5">
          {files.map((f, i) => (
            <li key={i} className={f.used ? "" : "text-faint"}>
              {f.used ? "✓" : "–"} {f.name}
              {f.note && ` (${f.note})`}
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
      <dt className="text-muted">{label}</dt>
      <dd className="text-fg">{children}</dd>
    </>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function List({ items, className = "" }: { items: string[]; className?: string }) {
  return (
    <ul className={`list-disc space-y-1 pl-5 text-sm ${className}`}>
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

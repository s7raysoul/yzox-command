import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { mailSettingsSummary } from "@/mail/send";
import { deleteCompany, updateCompany } from "../actions";
import { CompanyForm } from "../company-form";
import { DeleteCompanyButton } from "../delete-button";
import { saveMailSettings } from "../mail-actions";
import { MailSettingsForm } from "../mail-settings-form";
import { DocumentsSection } from "./documents-section";

export default async function EditCompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireUser();
  const { data: company } = await supabase.from("companies").select("*").eq("id", id).maybeSingle();

  if (!company) notFound();
  const [mailSummary, { count: priceCount }] = await Promise.all([
    mailSettingsSummary(company.id),
    supabase.from("price_items").select("id", { count: "exact", head: true }).eq("company_id", company.id),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{company.name}</h1>
        <DeleteCompanyButton action={deleteCompany.bind(null, company.id)} name={company.name} />
      </div>
      <CompanyForm company={company} action={updateCompany.bind(null, company.id)} submitLabel="Enregistrer" />
      <DocumentsSection companyId={company.id} />
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-5">
        <div className="min-w-0">
          <h2 className="font-semibold">Bibliothèque de prix</h2>
          <p className="mt-1 text-sm text-muted">
            {priceCount
              ? `${priceCount} prix unitaire${priceCount > 1 ? "s" : ""}, utilisés par l'aide au chiffrage des appels d'offres.`
              : "Aucun prix : importez votre liste pour que l'IA retrouve vos prix dans les séries de prix des appels d'offres."}
          </p>
        </div>
        <Link href={`/entreprises/${company.id}/prix`} className="text-sm font-medium text-accent hover:underline">
          Bibliothèque de prix →
        </Link>
      </section>
      <section className="space-y-4 rounded-2xl border border-line bg-surface p-5">
        <h2 className="font-semibold">Envoi des e-mails (Infomaniak)</h2>
        <MailSettingsForm
          summary={mailSummary}
          defaultEmail={company.email}
          defaultName={company.legal_name ?? company.name}
          action={saveMailSettings.bind(null, company.id)}
        />
      </section>
    </div>
  );
}

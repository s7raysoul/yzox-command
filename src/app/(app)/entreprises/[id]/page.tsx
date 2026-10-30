import { Calculator } from "lucide-react";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { requireUser } from "@/lib/auth";
import { mailSettingsSummary } from "@/mail/send";
import { PageHeader } from "../../page-header";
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
  const pricesHref = `/entreprises/${company.id}/prix`;

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader
        back={{ href: "/entreprises", label: "Entreprises" }}
        title={company.name}
        description={
          company.is_active ? (
            "Sa fiche sert à trier les projets et à rédiger ses offres."
          ) : (
            <>
              <Badge className="mr-2">Inactive</Badge>
              Cette entreprise ne reçoit pas de projets.
            </>
          )
        }
        actions={
          <ButtonLink href={pricesHref} icon={<Calculator aria-hidden />}>
            Bibliothèque de prix
          </ButtonLink>
        }
      />

      <CompanyForm company={company} action={updateCompany.bind(null, company.id)} submitLabel="Enregistrer" />

      <DocumentsSection companyId={company.id} />

      <Panel
        title="Bibliothèque de prix"
        description={
          priceCount
            ? `${priceCount.toLocaleString("fr-CH")} prix unitaire${priceCount > 1 ? "s" : ""}, utilisés par l'aide au chiffrage des appels d'offres.`
            : "Aucun prix : importez votre liste pour que l'IA retrouve vos prix dans les séries de prix des appels d'offres."
        }
        action={
          <ButtonLink href={pricesHref} size="sm" variant={priceCount ? "secondary" : "primary"}>
            {priceCount ? "Ouvrir la bibliothèque" : "Importer des prix"}
          </ButtonLink>
        }
        className="pb-5"
      />

      <Panel
        id="envoi"
        title="Envoi des e-mails"
        description={
          mailSummary
            ? <>Les offres validées partent de <span className="break-all text-fg-2">{mailSummary.smtp_user}</span> (Infomaniak), avec une copie dans votre boîte.</>
            : "Pas encore configuré. Les e-mails validés partiront de l'adresse Infomaniak ci-dessous, avec une copie dans votre boîte."
        }
        action={
          mailSummary ? (
            mailSummary.verified_at ? (
              <Badge tone="success" dot>
                Connexion vérifiée
              </Badge>
            ) : (
              <Badge tone="warning" dot>
                Connexion non vérifiée
              </Badge>
            )
          ) : (
            <Badge dot>Non configuré</Badge>
          )
        }
      >
        <MailSettingsForm
          summary={mailSummary}
          defaultEmail={company.email}
          defaultName={company.legal_name ?? company.name}
          action={saveMailSettings.bind(null, company.id)}
        />
      </Panel>

      <Panel
        title="Supprimer l'entreprise"
        description="Sa fiche, ses offres, ses documents et ses prix sont effacés. Une confirmation vous est demandée."
        action={<DeleteCompanyButton action={deleteCompany.bind(null, company.id)} name={company.name} />}
        className="pb-5"
      />
    </div>
  );
}

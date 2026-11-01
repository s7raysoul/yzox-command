import { Calculator, FileText } from "lucide-react";
import { notFound } from "next/navigation";
import { materialFor } from "@/brand/material";
import { markLetters } from "@/brand/mark";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { isAdmin, requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { mailSettingsSummary } from "@/mail/send";
import { LOGO_BUCKET } from "@/quotes/limits";
import { pngDataUrl, signerMatches } from "@/quotes/presign";
import { PageHeader } from "../../page-header";
import { deleteCompany, updateCompany } from "../actions";
import { CompanyForm } from "../company-form";
import { DeleteCompanyButton } from "../delete-button";
import { saveMailSettings } from "../mail-actions";
import { MailSettingsForm } from "../mail-settings-form";
import { DocumentsSection } from "./documents-section";
import { LogoSection } from "./logo-section";
import { VitrineSection, vitrineChecklist } from "./vitrine-section";

export default async function EditCompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const { supabase, user } = await requireUser();
  const { data: company } = await supabase.from("companies").select("*").eq("id", id).maybeSingle();

  if (!company) notFound();
  const [mailSummary, { count: priceCount }, quoteCount, { data: signature }, { data: otherCompanies }, admin, logoUrl] = await Promise.all([
    mailSettingsSummary(company.id),
    supabase.from("price_items").select("id", { count: "exact", head: true }).eq("company_id", company.id),
    // Compte des devis facultatif : en cas d'échec, le panneau s'affiche sans nombre.
    supabase
      .from("quotes")
      .select("id", { count: "exact", head: true })
      .eq("company_id", company.id)
      .then(
        ({ count, error }) => (error ? null : count),
        () => null,
      ),
    supabase.from("company_signatures").select("png, signer_name, presign_quotes").eq("company_id", company.id).maybeSingle(),
    // Entreprises du même signataire : la signature tracée ici peut leur servir aussi.
    supabase.from("companies").select("id, name, signatory_name").neq("id", company.id).order("name"),
    isAdmin(supabase, user.id),
    // Aperçu du logo (lien signé valable une heure), pour la vitrine et le panneau du logo.
    company.logo_path
      ? supabase.storage
          .from(LOGO_BUCKET)
          .createSignedUrl(company.logo_path, 3600)
          .then(({ data }) => data?.signedUrl ?? null)
      : null,
  ]);
  const pricesHref = `/entreprises/${company.id}/prix`;
  const quotesHref = `/entreprises/${company.id}/devis`;
  const signatory = company.signatory_name?.replace(/\s+/g, " ").trim() || null;
  const defaultLetters = markLetters(company.name);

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
          <>
            <ButtonLink href={pricesHref} icon={<Calculator aria-hidden />}>
              Bibliothèque de prix
            </ButtonLink>
            <ButtonLink href={quotesHref} icon={<FileText aria-hidden />}>
              Devis sur plans
            </ButtonLink>
          </>
        }
      />

      <VitrineSection
        companyId={company.id}
        name={company.name}
        displayName={company.legal_name ?? company.name}
        letters={markLetters(company.name, company.mark_letters)}
        savedLetters={company.mark_letters}
        defaultLetters={defaultLetters}
        material={materialFor(company.cfc_codes)}
        brandColor={company.brand_color}
        logoUrl={logoUrl}
        checklist={vitrineChecklist(company, { signer: signature?.signer_name ?? null, mail: mailSummary !== null })}
        signature={{
          companyId: company.id,
          signatory,
          canEdit: admin,
          signature: signature
            ? {
                // bytea renvoyé par l'API en hexadécimal (« \x8950… »).
                src: pngDataUrl(Buffer.from(signature.png.replace(/^\\x/, ""), "hex")),
                signer: signature.signer_name,
                presignQuotes: signature.presign_quotes,
                matches: signerMatches(signature.signer_name, signatory),
              }
            : null,
          others: signatory ? (otherCompanies ?? []).filter((c) => signerMatches(signatory, c.signatory_name)).map(({ id, name }) => ({ id, name })) : [],
        }}
      />

      <CompanyForm company={company} action={updateCompany.bind(null, company.id)} submitLabel="Enregistrer" />

      <DocumentsSection companyId={company.id} />

      <div className="grid gap-6 lg:grid-cols-2 lg:gap-8">
        <Panel
          title="Bibliothèque de prix"
          description={
            priceCount
              ? `${priceCount.toLocaleString("fr-CH")} prix unitaire${priceCount > 1 ? "s" : ""}, utilisés par l'aide au chiffrage et les devis sur plans.`
              : "Aucun prix : importez votre liste pour que l'IA retrouve vos prix dans les séries de prix des appels d'offres."
          }
          action={
            <ButtonLink href={pricesHref} size="sm">
              {priceCount ? "Ouvrir la bibliothèque" : "Importer des prix"}
            </ButtonLink>
          }
          className="pb-5"
        />
        <Panel
          title="Devis sur plans"
          description={
            quoteCount
              ? `${quoteCount.toLocaleString("fr-CH")} devis établi${quoteCount > 1 ? "s" : ""} d'après des plans d'architecte.`
              : "Déposez des plans d'architecte : l'IA établit le devis avec vos prix."
          }
          action={
            <ButtonLink href={quotesHref} size="sm">
              {quoteCount === 0 ? "Créer un devis" : "Ouvrir les devis"}
            </ButtonLink>
          }
          className="pb-5"
        />
      </div>

      <LogoSection companyId={company.id} companyName={company.name} hasLogo={Boolean(company.logo_path)} previewUrl={logoUrl} />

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
        description="Sa fiche, ses offres, ses documents, ses prix, ses devis et son logo sont effacés. Une confirmation vous est demandée."
        action={<DeleteCompanyButton action={deleteCompany.bind(null, company.id)} name={company.name} />}
        className="pb-5"
      />
    </div>
  );
}

import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "../../page-header";
import { createCompany } from "../actions";
import { CompanyForm } from "../company-form";

export const metadata: Metadata = { title: "Nouvelle entreprise" };

export default async function NewCompanyPage() {
  await requireUser();

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader
        back={{ href: "/entreprises", label: "Entreprises" }}
        title="Nouvelle entreprise"
        description="Seuls le nom et un canton sont obligatoires : vous pourrez compléter la fiche plus tard."
      />
      <CompanyForm action={createCompany} submitLabel="Créer l'entreprise" />
    </div>
  );
}

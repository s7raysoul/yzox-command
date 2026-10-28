import { requireUser } from "@/lib/auth";
import { createCompany } from "../actions";
import { CompanyForm } from "../company-form";

export default async function NewCompanyPage() {
  await requireUser();

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Nouvelle entreprise</h1>
      <CompanyForm action={createCompany} submitLabel="Créer l'entreprise" />
    </div>
  );
}

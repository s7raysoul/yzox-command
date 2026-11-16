import type { Metadata } from "next";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { requireUser } from "@/lib/auth";
import { createCompany } from "@/app/(app)/(coque)/entreprises/actions";
import { CompanyForm } from "@/app/(app)/(coque)/entreprises/company-form";

export const metadata: Metadata = { title: "Nouvelle entreprise" };

/** Ajouter une entreprise (lot 7b) : le nom, les métiers et la zone ouverts ; le reste se complète plus tard. */
export default async function NewCompanyPage() {
  await requireUser();

  return (
    <>
      <EnTeteSousPage retour={{ href: "/entreprises", label: "Entreprises" }} titre="Nouvelle entreprise" />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre">Ajouter une entreprise</h1>
        <p className="mt-1.5 text-second text-encre-2">Seuls le nom et un canton sont obligatoires : le reste peut attendre.</p>
      </div>
      <div className="px-3 pt-4">
        <CompanyForm action={createCompany} submitLabel="Ajouter l'entreprise" />
      </div>
    </>
  );
}

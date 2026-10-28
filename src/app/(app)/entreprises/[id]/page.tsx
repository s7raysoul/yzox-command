import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { deleteCompany, updateCompany } from "../actions";
import { CompanyForm } from "../company-form";
import { DeleteCompanyButton } from "../delete-button";

export default async function EditCompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireUser();
  const { data: company } = await supabase.from("companies").select("*").eq("id", id).maybeSingle();

  if (!company) notFound();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{company.name}</h1>
        <DeleteCompanyButton action={deleteCompany.bind(null, company.id)} name={company.name} />
      </div>
      <CompanyForm company={company} action={updateCompany.bind(null, company.id)} submitLabel="Enregistrer" />
    </div>
  );
}

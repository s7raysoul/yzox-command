import type { Metadata } from "next";
import { estUnCanton } from "@/architects/cantons";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { requireUser } from "@/lib/auth";
import { FormulaireAjout } from "./formulaire-ajout";

export const metadata: Metadata = { title: "Ajouter un architecte" };

/**
 * « Ajouter un architecte » (4.12.2026) : une page à soi plutôt qu'un panneau, pour un formulaire de sept champs tapé au
 * téléphone (le clavier, le retour, le lien). Préremplie depuis le carnet : le canton choisi, le nom cherché. Aucune lecture.
 */
export default async function AjouterArchitectePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const p = await searchParams;
  const un = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const canton = un(p.canton).toUpperCase();
  return (
    <>
      <EnTeteSousPage retour={{ href: "/architectes", label: "Architectes", arriere: true }} titre="Architectes" />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre">Ajouter un architecte</h1>
        <p className="mt-1.5 text-second text-encre-2">Un bureau ou une personne que vous connaissez. Seul le nom est obligatoire.</p>
      </div>
      <FormulaireAjout nom={un(p.nom).slice(0, 200)} canton={estUnCanton(canton) ? canton : ""} />
    </>
  );
}

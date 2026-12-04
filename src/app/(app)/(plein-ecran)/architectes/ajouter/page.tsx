import type { Metadata } from "next";
import { estUnCanton } from "@/architects/cantons";
import { lieuDeLaFiche } from "@/architects/carnet";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { FormulaireAjout } from "./formulaire-ajout";

export const metadata: Metadata = { title: "Ajouter un architecte" };

/**
 * « Ajouter un architecte » (4.12.2026) : un bureau ou une personne. Une page à soi plutôt qu'un panneau, pour un formulaire
 * tapé au téléphone (le clavier, le retour, le lien). Préremplie depuis le carnet (le canton choisi, le nom cherché, la
 * nature) ou depuis la fiche d'un bureau (« Ajouter une personne à ce bureau »). Aucune lecture, sauf ce dernier cas : le nom
 * du bureau, une lecture légère.
 */
export default async function AjouterArchitectePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { supabase } = await requireUser();
  const p = await searchParams;
  const un = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const canton = un(p.canton).toUpperCase();
  const idBureau = un(p.bureau);
  let bureau: { id: string; nom: string; lieu: string | null; canton: string | null } | null = null;
  if (UUID_RE.test(idBureau)) {
    const { data } = await supabase.from("architects").select("id, name, address, canton, nature").eq("id", idBureau).maybeSingle();
    if (data?.nature === "bureau") bureau = { id: data.id, nom: data.name, lieu: lieuDeLaFiche(data), canton: data.canton };
  }
  const nature = bureau || un(p.nature) === "personne" ? "personne" : un(p.nature) === "bureau" ? "bureau" : null;
  return (
    <>
      <EnTeteSousPage retour={{ href: bureau ? `/architectes/${bureau.id}` : "/architectes", label: bureau ? bureau.nom : "Architectes", arriere: true }} titre="Architectes" />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre">Ajouter un architecte</h1>
        <p className="mt-1.5 text-second text-encre-2">Un bureau ou une personne que vous connaissez. Seul le nom est obligatoire.</p>
      </div>
      <FormulaireAjout nom={un(p.nom).slice(0, 200)} canton={estUnCanton(canton) ? canton : ""} nature={nature} bureau={bureau} />
    </>
  );
}

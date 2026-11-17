import { Building2, Plus } from "lucide-react";
import type { Metadata } from "next";
import { materialFor } from "@/brand/material";
import { nomCourt } from "@/companies/nom-court";
import { BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { EtatVide } from "@/kit/etat-vide";
import { iconeDuMetier } from "@/kit/icone-entreprise";
import { Ligne } from "@/kit/ligne";
import { Pastille } from "@/kit/pastille";
import { requireUser } from "@/lib/auth";
import { CFC_LABELS } from "@/lib/referentiels";
import { Avis } from "@/app/(app)/_outils/avis";
import { messageSuppression } from "./suppression";

export const metadata: Metadata = { title: "Entreprises" };

// Métiers nommés sous le nom ; le reste est compté (« et 3 autres »).
const METIERS_MONTRES = 2;

/** « Plâtrerie, Peinture intérieure et 3 autres » ; « Pas encore de métier » sans métier coché. */
function resumeMetiers(codes: readonly string[]): string {
  if (codes.length === 0) return "Pas encore de métier";
  const noms = codes.map((code) => CFC_LABELS[code] ?? `CFC ${code}`);
  const reste = noms.length - METIERS_MONTRES;
  return reste > 0 ? `${noms.slice(0, METIERS_MONTRES).join(", ")} et ${reste} autre${reste > 1 ? "s" : ""}` : noms.join(", ");
}

/**
 * Entreprises (lot 7b) : une ligne par entreprise du groupe (icône du métier, nom court, nom de la société et cantons) qui ouvre
 * sa page.
 * L'enregistrement d'une fiche ramène sur la page de l'entreprise, qui le dit.
 */
export default async function CompaniesPage({ searchParams }: { searchParams: Promise<{ supprimee?: string | string[] }> }) {
  const { supprimee } = await searchParams;
  // Après « Supprimer l'entreprise » : ce qui s'est passé, vrai (« Entreprise supprimée. », ou des fichiers retirés plus tard).
  const restes = typeof supprimee === "string" && /^\d{1,4}$/.test(supprimee) ? Number(supprimee) : null;
  const { supabase } = await requireUser();
  const { data: companies, error } = await supabase.from("companies").select("id, name, short_name, cfc_codes, cantons, is_active").order("name");
  if (error) throw new Error(`Entreprises : lecture impossible : ${error.message}`);
  const liste = companies ?? [];
  const actives = liste.filter((c) => c.is_active).length;

  return (
    <div className="space-y-3.5 lg:max-w-[760px] lg:space-y-5">
      <div className="flex flex-col gap-3 px-1 pt-1 sm:flex-row sm:items-end sm:justify-between lg:pt-0">
        <div>
          <h1 className="text-titre">Entreprises</h1>
          {liste.length > 0 && (
            <p className="mt-1.5 text-second text-encre-2">
              {actives === liste.length ? `${liste.length} entreprise${liste.length > 1 ? "s" : ""}` : `${actives} active${actives > 1 ? "s" : ""} sur ${liste.length}`}. Métiers, zone, prix et page des clients de chacune.
            </p>
          )}
        </div>
        {liste.length > 0 && (
          <BoutonLien href="/entreprises/nouvelle" icone={Plus} variante="secondaire" taille="compacte">
            Ajouter une entreprise
          </BoutonLien>
        )}
      </div>

      {restes !== null && <Avis ton="fait">{messageSuppression(restes)}</Avis>}
      <Carte>
        {liste.length === 0 ? (
          <EtatVide icone={Building2} titre="Pas encore d'entreprise" action={<BoutonLien href="/entreprises/nouvelle" icone={Plus}>Ajouter une entreprise</BoutonLien>}>
            Ajoutez les entreprises du groupe : leurs métiers et leurs cantons servent à trier les chantiers.
          </EtatVide>
        ) : (
          liste.map((c) => {
            const Icone = iconeDuMetier(materialFor(c.cfc_codes));
            const court = nomCourt(c);
            return (
              <Ligne
                key={c.id}
                href={`/entreprises/${c.id}`}
                pastille={<Icone />}
                titre={court}
                // Sous le nom court (« Carrelage »), le vrai nom de la société (« FS Carrelage ») : le nom court seul ne dit pas de
                // quelle société il s'agit. Ses métiers sont sur sa page ; une entreprise sans métier le dit ici.
                sousTitre={court !== c.name ? c.name : resumeMetiers(c.cfc_codes)}
                sousTitreLong
                detail={c.cantons.join(", ")}
                etat={!c.is_active ? <Pastille>Inactive</Pastille> : c.cfc_codes.length === 0 ? <Pastille ton="presse">Sans métier</Pastille> : undefined}
                fleche
              />
            );
          })
        )}
      </Carte>
    </div>
  );
}

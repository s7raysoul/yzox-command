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
import { texteLettresCompletees } from "@/offers/carte-lettres";
import { MessageArrivee } from "@/app/(app)/_outils/message-arrivee";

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
 * Entreprises (lot 7b) : une ligne par entreprise du groupe (icône du métier, nom, métiers et cantons) qui ouvre sa page.
 * Après l'enregistrement d'une fiche, un message dit combien de lettres en préparation ont repris ses coordonnées.
 */
export default async function CompaniesPage({ searchParams }: { searchParams: Promise<{ reprises?: string | string[]; lettres?: string | string[] }> }) {
  const { supabase } = await requireUser();
  const params = await searchParams;
  const completees = texteLettresCompletees(params.reprises, params.lettres);
  const { data: companies, error } = await supabase.from("companies").select("id, name, short_name, cfc_codes, cantons, is_active").order("name");
  if (error) throw new Error(`Entreprises : lecture impossible : ${error.message}`);
  const liste = companies ?? [];
  const actives = liste.filter((c) => c.is_active).length;

  return (
    <div className="space-y-3.5 lg:max-w-[760px] lg:space-y-5">
      <MessageArrivee texte={completees?.texte ?? null} duree={8000} />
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
                sousTitre={resumeMetiers(c.cfc_codes)}
                sousTitreLong
                detail={c.cantons.join(", ")}
                etat={c.is_active ? undefined : <Pastille>Inactive</Pastille>}
                fleche
              />
            );
          })
        )}
      </Carte>
    </div>
  );
}

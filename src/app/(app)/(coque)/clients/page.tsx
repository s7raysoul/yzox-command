import type { Metadata } from "next";
import { getChoix } from "@/companies/choix-serveur";
import { requireUser } from "@/lib/auth";
import { Carnet, type FicheListe } from "../../_carnet/carnet";

export const metadata: Metadata = { title: "Clients" };

/**
 * Le carnet de clients (lot 5) : régies, architectes, particuliers, pour toute l'équipe. Une fiche ne naît que de ce que le
 * patron tape (ici ou en créant un devis) ou d'un architecte déjà connu qu'il reprend. Avec une entreprise choisie en haut, le
 * nombre de devis de chaque fiche ne compte que les siens. Lu avec la session de l'équipe (RLS).
 */
export default async function ClientsPage() {
  const { supabase } = await requireUser();
  const choix = await getChoix();
  const [{ data: fiches, error }, { data: devis }] = await Promise.all([
    supabase.from("clients").select("id, name, email, phone, address, kind").order("name").limit(5000),
    (() => {
      const q = supabase.from("quotes").select("client_id").not("client_id", "is", null).limit(20000);
      return choix ? q.eq("company_id", choix.id) : q;
    })(),
  ]);
  const parClient = new Map<string, number>();
  for (const d of devis ?? []) if (d.client_id) parClient.set(d.client_id, (parClient.get(d.client_id) ?? 0) + 1);
  const liste: FicheListe[] = (fiches ?? []).map((f) => ({ ...f, devis: parClient.get(f.id) ?? 0 }));

  return (
    <div className="space-y-3.5 lg:max-w-[760px] lg:space-y-5">
      <div className="px-1 pt-1 lg:pt-0">
        <h1 className="text-titre">Clients</h1>
        <p className="mt-0.5 text-courant text-encre-2">
          {error ? "Le carnet n'a pas pu être lu : rechargez la page dans un instant." : `${liste.length} dans le carnet${choix ? ` · devis de ${choix.name}` : ""}`}
        </p>
      </div>
      {!error && <Carnet fiches={liste} />}
    </div>
  );
}

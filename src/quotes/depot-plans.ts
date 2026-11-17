import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { UUID_RE } from "@/lib/validation";
import { lectureDuDevis } from "./lecture-plans";
import { lienDuDevis } from "./lien-du-devis";

// Un dépôt de plans (« Partir des plans ») : le dossier plans/<première entreprise>/<uuid> où le navigateur a déposé les
// plans. Il ne sert qu'une fois :
//   - le premier devis le réserve dans la base en naissant avec lui (quotes.plans_folder, index unique
//     quotes_plans_folder_key) : un second appui échoue (23505) avant d'avoir rien copié ni créé ;
//   - chaque devis créé à partir de lui porte son identifiant (quotes.group_id = l'uuid du dépôt), même ceux des autres
//     entreprises, qui lisent une copie ailleurs. C'est la trace qui reste quand la lecture a fini et libéré le dossier :
//     « le devis de ce dossier de plans » se retrouve toujours.

type Client = SupabaseClient<Database>;

/** L'identifiant du dépôt (l'uuid du dossier), ou null si ce n'est pas un dossier de plans. */
export function depotDuDossier(folder: string): string | null {
  const [root, company, unique, ...rest] = String(folder ?? "").split("/");
  return root === "plans" && UUID_RE.test(company ?? "") && UUID_RE.test(unique ?? "") && rest.length === 0 ? unique : null;
}

export type DevisDuDepot = {
  id: string;
  number: string;
  companyId: string;
  entreprise: string;
  /** processing : la lecture tourne (ou se prépare) ; done : prêt ; error : la lecture, ou sa préparation, a échoué. */
  status: string;
  /**
   * Les plans se préparent encore, ou leur préparation a échoué : aucune lecture n'a eu lieu (lectureDuDevis, la même règle
   * que devis.lecture.preparation sur la page du devis).
   */
  preparation: boolean;
  lien: string;
};

/**
 * Les devis nés de ce dépôt (group_id), et celui qui lit ce dossier en ce moment (plans_folder : aussi un devis existant qui
 * l'a joint). Le plus ancien d'abord. null : lecture impossible (on ne devine pas).
 */
export async function devisDuDepot(client: Client, folder: string): Promise<DevisDuDepot[] | null> {
  const depot = depotDuDossier(folder);
  if (!depot) return [];
  const colonnes = "id, number, company_id, status, created_at, updated_at, error, description, companies(name)";
  const [parDepot, parDossier] = await Promise.all([
    client.from("quotes").select(colonnes).eq("group_id", depot).order("created_at").limit(20),
    client.from("quotes").select(colonnes).eq("plans_folder", folder).limit(5),
  ]);
  if (parDepot.error || parDossier.error) return null;
  const lignes = new Map([...(parDepot.data ?? []), ...(parDossier.data ?? [])].map((q) => [q.id, q]));
  return [...lignes.values()]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((q) => ({
      id: q.id,
      number: q.number,
      companyId: q.company_id,
      entreprise: (Array.isArray(q.companies) ? q.companies[0] : q.companies)?.name ?? "",
      status: q.status,
      preparation: lectureDuDevis(q).preparation,
      lien: lienDuDevis(q.id),
    }));
}

/** La phrase d'un nouvel essai sur un dépôt qui a déjà servi : où est le devis. */
export function phraseDuDepotPris(devis: DevisDuDepot[]): string {
  const [premier] = devis;
  if (!premier) return "Ces plans ont déjà servi pour un devis : ouvrez Chantiers › Devis. Rien de nouveau n'est créé.";
  const autres = devis.length > 1 ? ` (et ${devis.length - 1} autre${devis.length > 2 ? "s" : ""} pour les autres entreprises)` : "";
  return `Ces plans ont déjà servi : c'est le devis n° ${premier.number}${premier.entreprise ? ` de ${premier.entreprise}` : ""}${autres}. Ouvrez-le ; rien de nouveau n'est créé.`;
}

import { Receipt, SearchX } from "lucide-react";
import { lireBibliotheque, type LienVu } from "@/achats/poste-materiel";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { nomCourt } from "@/companies/nom-court";
import { formatCount } from "@/estimates/numbers";
import { deNom } from "@/lettres/mots";
import { BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { ChampRecherche } from "@/kit/champ";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { EtatVide } from "@/kit/etat-vide";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { grouperPrix, type Prix } from "./groupes";
import { ListePrix } from "./liste-prix";
import { OutilsPrix } from "./outils-prix";

const PAGE = 1000;
const MAX_ITEMS = 10_000;
/** Au-delà de ce nombre de prix (sans recherche), la liste se range en chapitres repliés. */
const CHAPITRES_DES = 30;

/** L'entreprise, lue une fois pour le titre de l'onglet et la page (cache de React). */
const loadCompany = cache(async (id: string) => {
  if (!UUID_RE.test(id)) return null;
  const { supabase } = await requireUser();
  const { data } = await supabase.from("companies").select("id, name, short_name").eq("id", id).maybeSingle();
  return data;
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const company = await loadCompany((await params).id);
  // « Prix posés » : jamais confondus avec les prix d'achat des fournisseurs (/prix-achat).
  return { title: company ? `Prix posés ${deNom(nomCourt(company))}` : "Page introuvable" };
}

/** Les liens « ce prix posé utilise cet article », par prix posé ; vide sans lien, ou si la lecture échoue. */
async function lireLiens(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], companyId: string): Promise<Record<string, LienVu>> {
  const { count, error } = await supabase.from("poste_materiel_liens").select("id", { count: "exact", head: true }).eq("company_id", companyId);
  if (error || !count) return {};
  try {
    const { postes } = await lireBibliotheque(supabase, companyId);
    return Object.fromEntries(postes.filter((p) => p.lien).map((p) => [p.id, p.lien!]));
  } catch {
    return {};
  }
}

/**
 * Les prix d'une entreprise (lot 7b) : on vient y retrouver un prix. La recherche d'abord, puis la liste rangée par code CFC ;
 * un prix s'ouvre pour être modifié ou supprimé. Ajouter, importer et changer tous les prix sont des boutons au-dessus. Mêmes
 * lectures et mêmes actions qu'avant ; le nombre affiché vient de la lecture de la liste.
 */
export default async function PriceLibraryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string }> }) {
  const { id } = await params;
  const { q } = await searchParams;
  const search = (q ?? "").trim().slice(0, 100);
  const company = await loadCompany(id);
  if (!company) notFound();
  const { supabase } = await requireUser();
  const court = nomCourt(company);

  // Toute la liste, par pages de 1000 lignes (limite du serveur).
  const items: Prix[] = [];
  let total: number | null = null;
  for (let from = 0; from < MAX_ITEMS; from += PAGE) {
    let query = supabase
      .from("price_items")
      .select("id, cfc, designation, unit, unit_price, notes", { count: from === 0 ? "exact" : undefined })
      .eq("company_id", company.id);
    if (search) {
      // Caractères qui ont un sens dans un filtre PostgREST retirés de la recherche.
      const term = search.replace(/[%_,()*"\\]/g, " ").trim();
      if (term) query = query.or(`designation.ilike.%${term}%,cfc.ilike.${term}%`);
    }
    const { data, count } = await query.order("cfc", { ascending: true, nullsFirst: false }).order("designation").order("id").range(from, from + PAGE - 1);
    if (from === 0) total = count;
    items.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }

  // Toute la liste, sans la recherche : nombre de prix et premier prix pour l'aperçu de « Changer tous les prix ».
  const { data: firstItems, count: libraryCount } = await supabase
    .from("price_items")
    .select("designation, unit_price", { count: "exact" })
    .eq("company_id", company.id)
    .order("cfc", { ascending: true, nullsFirst: false })
    .order("designation")
    .order("id")
    .limit(1);

  // Le matériel relié à chaque prix (lot « poste-materiel ») : un compte des liens de l'entreprise (lecture de table) ; une
  // lecture légère de plus (poste_materiel_de_entreprise) seulement s'il y en a. Une lecture qui échoue n'empêche pas la page.
  const liens = await lireLiens(supabase, company.id);

  const groupes = grouperPrix(items);
  const nombre = total ?? items.length;

  return (
    <>
      <EnTeteSousPage retour={{ href: `/entreprises/${company.id}`, label: court, arriere: true }} titre={court} />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre">{`Prix posés ${deNom(court)}`}</h1>
        <p className="mt-1.5 text-second text-encre-2">
          {search
            ? `${formatCount(nombre)} prix pour « ${search} ».`
            : nombre > 0
              ? `${formatCount(nombre)} prix, rangés par code CFC. Ils servent à chiffrer les séries de prix et les devis sur plans.`              : "Vos prix servent à chiffrer les séries de prix des appels d'offres et les devis sur plans."}
        </p>
      </div>

      <div className="flex flex-col gap-3 px-3 pt-4">
        <form role="search" action={`/entreprises/${company.id}/prix`}>
          <ChampRecherche label="Chercher un prix" name="q" defaultValue={search} placeholder="Désignation ou code CFC" enterKeyHint="search" />
        </form>
        <div className="px-1">
          <OutilsPrix companyId={company.id} count={libraryCount ?? 0} first={firstItems?.[0] ?? null} />
        </div>

        <Carte titre={search ? "Résultats" : "Tous les prix"} compteur={nombre > 0 ? formatCount(nombre) : undefined}>
          {items.length === 0 ? (
            search ? (
              <EtatVide
                icone={SearchX}
                titre="Aucun prix ne correspond"
                action={
                  <BoutonLien href={`/entreprises/${company.id}/prix`} variante="secondaire" taille="compacte">
                    Voir tous les prix
                  </BoutonLien>
                }
              >
                Essayez un autre mot de la désignation, ou un code CFC.
              </EtatVide>
            ) : (
              <EtatVide icone={Receipt} titre="Pas encore de prix">
                Importez votre liste (Excel ou CSV), ou ajoutez les prix un par un avec les boutons ci-dessus.
              </EtatVide>
            )
          ) : (
            // Sans recherche, une longue liste se range en chapitres repliés (un par code CFC) : on ouvre celui qu'on cherche.
            <ListePrix groupes={groupes} replie={!search && groupes.length > 1 && items.length > CHAPITRES_DES} liens={liens} />
          )}
          {total != null && total > items.length && (
            <p className="px-[18px] pt-2 pb-2 text-second text-encre-2">
              Les {formatCount(items.length)} premiers sur {formatCount(total)} : précisez la recherche.
            </p>
          )}
        </Carte>
      </div>
    </>
  );
}

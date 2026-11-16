import { Building2, MailSearch, SearchX } from "lucide-react";
import type { Metadata } from "next";
import { localityOf, searchKey } from "@/architects/normalize";
import { BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { ChampRecherche } from "@/kit/champ";
import { EtatVide } from "@/kit/etat-vide";
import { Ligne } from "@/kit/ligne";
import { requireUser } from "@/lib/auth";
import { BoutonTache } from "@/app/(app)/_outils/bouton-tache";
import { compte, ligneArchitecte, phraseArchitectes, phraseCoupee } from "@/app/(app)/_outils/textes";
import { startArchitects } from "../jobs-actions";

export const metadata: Metadata = { title: "Architectes" };

const LIMIT = 200;

/**
 * Architectes (lot 7b) : le carnet des bureaux. On y vient retrouver un bureau et son adresse : la recherche d'abord, puis une
 * ligne par bureau (sa localité, son e-mail, ses chantiers pertinents des trois derniers mois) qui ouvre sa page. Les autres
 * compteurs (projets, envois, réponses, gagnés) sont sur la page du bureau. Le total et le nombre avec e-mail sortent de la
 * même vue que la liste (architect_overview), avec la même recherche.
 */
export default async function ArchitectsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const search = (q ?? "").trim().slice(0, 100);
  // Recherche sur le nom normalisé : sans accents ni forme juridique, donc seulement lettres, chiffres et espaces.
  const key = search ? searchKey(search) : "";
  const { supabase } = await requireUser();

  let query = supabase
    .from("architect_overview")
    .select("id, name, address, email, relevant_90d", { count: "exact" })
    .order("relevant_90d", { ascending: false })
    .order("projects_total", { ascending: false })
    .order("name")
    .limit(LIMIT);
  let withEmailQuery = supabase.from("architect_overview").select("id", { count: "exact", head: true }).not("email", "is", null);
  if (key) {
    query = query.ilike("name_key", `%${key}%`);
    withEmailQuery = withEmailQuery.ilike("name_key", `%${key}%`);
  }
  const [{ data: architects, count, error }, { count: withEmail }] = await Promise.all([query, withEmailQuery]);
  if (error) throw new Error(`Architectes : lecture impossible : ${error.message}`);
  const rows = architects ?? [];
  const total = count ?? rows.length;
  const coupee = phraseCoupee(rows.length, total, "bureaux");

  return (
    <div className="space-y-3.5 lg:max-w-[1040px] lg:space-y-5">
      <div className="px-1 pt-1 lg:pt-0">
        <h1 className="text-titre">Architectes</h1>
        <p className="mt-1.5 text-second text-encre-2">{phraseArchitectes(total, withEmail ?? 0, search)}</p>
      </div>

      {/* Formulaire GET : la recherche part à la touche Entrée (ou « Rechercher » du clavier), l'adresse la garde. */}
      <form role="search" action="/architectes" className="lg:max-w-[560px]">
        <ChampRecherche label="Chercher un bureau par son nom" name="q" defaultValue={search} placeholder="Nom du bureau" enterKeyHint="search" />
      </form>

      <Carte titre={search ? "Résultats" : "Bureaux"} compteur={total > 0 ? total : undefined}>
        {rows.length === 0 ? (
          search ? (
            <EtatVide icone={SearchX} titre="Aucun bureau ne correspond" action={<BoutonLien href="/architectes" variante="secondaire" taille="compacte">Voir tous les bureaux</BoutonLien>}>
              Essayez une partie du nom seulement.
            </EtatVide>
          ) : (
            <EtatVide icone={Building2} titre="Pas encore d'architecte">
              Les bureaux cités dans les avis de Fribourg et de Neuchâtel s&apos;ajoutent ici à chaque collecte.
            </EtatVide>
          )
        ) : (
          <>
            {/* Ordinateur : deux colonnes de lignes, la liste se lit sans défiler sans fin. */}
            <div className="lg:grid lg:grid-cols-2">
              {rows.map((a) => (
                <Ligne
                  key={a.id}
                  href={`/architectes/${a.id}`}
                  pastille={<Building2 />}
                  titre={a.name}
                  titreSurDeuxLignes
                  sousTitre={ligneArchitecte(localityOf(a.address), a.email) ?? undefined}
                  // « 6 chantiers / pour vous en 3 mois » : le nombre dit ce qu'il compte (ceux pour vos métiers, relevant_90d), pas
                  // tous les chantiers du bureau, qui se comptent sur sa page.
                  chiffre={a.relevant_90d ? compte(a.relevant_90d, "chantier", "chantiers") : undefined}
                  sousChiffre={a.relevant_90d ? "pour vous en 3 mois" : undefined}
                />
              ))}
            </div>
            {coupee && <p className="px-[18px] pt-2 pb-2 text-second text-encre-2">{coupee}</p>}
          </>
        )}
      </Carte>

      <Carte titre="E-mails qui manquent">
        <div className="space-y-3 px-[18px] pb-3">
          <p className="text-courant text-encre-2">
            L&apos;IA cherche l&apos;e-mail des bureaux à qui une lettre est prête, sur leur site ou dans un annuaire professionnel, et le vérifie sur la page
            d&apos;où il vient. Elle le fait chaque matin ; vous pouvez aussi la lancer maintenant.
          </p>
          <BoutonTache start={startArchitects} label="Chercher les e-mails maintenant" enCoursLabel="Recherche sur le web…" aide="En arrière-plan : quelques minutes." icone={<MailSearch aria-hidden />} />
          <p className="text-second text-encre-2">Deux bureaux au même nom dans des localités différentes partagent une page : corrigez-la au besoin.</p>
        </div>
      </Carte>
    </div>
  );
}

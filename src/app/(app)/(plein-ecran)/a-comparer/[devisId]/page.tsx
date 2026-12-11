import { SearchX } from "lucide-react";
import type { Metadata } from "next";
import { getLectureEntreprises } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { EtatVide } from "@/kit/etat-vide";
import { requireUser } from "@/lib/auth";
import { displayHeading } from "@/lib/sentence-case";
import { estAdministrateur } from "../../../_devis-a-comparer-ecrans/administrateur";
import { listeDesDevis, ouvrirLaComparaison } from "../../../_devis-a-comparer-ecrans/appels";
import { estUnId, LISTE, premier } from "../../../_devis-a-comparer-ecrans/ecran";
import { ReserveAuxAdministrateurs } from "../../../_devis-a-comparer-ecrans/reserve";
import { ChoixDeLaCible } from "./choix-de-la-cible";
import { EcranComparaison } from "./comparaison";

export const metadata: Metadata = { title: "Devis à comparer" };

// Un devis reçu face aux prix du patron (lot « devis reçus ») : la comparaison choisie (`c`), sinon la première du devis ;
// un devis encore jamais comparé demande d'abord à quels prix le comparer (la création lance le rapprochement, un appel payant :
// jamais au chargement de la page, toujours sur un appui). Pendant que chaque ligne cherche son poste, l'écran suit le
// rapprochement par etatDuRapprochement (une question légère), puis relit la comparaison une fois.
//
// Lectures : 0 lourde. La comparaison (ouvrirLaComparaison : lectures de tables simples, la bibliothèque comprise) ; sans `c`,
// la liste des devis (trois lectures simples) pour trouver la première comparaison ; le titre du chantier et de son devis
// cible quand il y en a (une ligne chacun).

type Params = { c?: string | string[] };

function Probleme({ titre, texte }: { titre: string; texte: string }) {
  return (
    <>
      <EnTeteSousPage retour={{ href: LISTE, label: "Devis à comparer", arriere: true }} titre="Devis à comparer" />
      <Carte className="mx-3 mt-4">
        <EtatVide
          icone={SearchX}
          titre={titre}
          action={
            <BoutonLien href={LISTE} variante="secondaire" taille="compacte">
              Revenir à la liste
            </BoutonLien>
          }
        >
          {texte}
        </EtatVide>
      </Carte>
    </>
  );
}

export default async function PageDuDevisRecu({ params, searchParams }: { params: Promise<{ devisId: string }>; searchParams: Promise<Params> }) {
  const [{ devisId }, sp] = await Promise.all([params, searchParams]);
  if (!(await estAdministrateur())) {
    return (
      <>
        <EnTeteSousPage retour={{ href: "/", label: "Aujourd'hui", arriere: true }} titre="Devis à comparer" />
        <ReserveAuxAdministrateurs className="mx-3 mt-4" />
      </>
    );
  }
  if (!estUnId(devisId)) return <Probleme titre="Devis introuvable" texte="Il a peut-être été effacé." />;
  const entreprises = await getLectureEntreprises();
  const noms = entreprises.toutes.map((e) => ({ id: e.id, nom: nomCourt(e), active: e.is_active }));

  let c = estUnId(premier(sp.c)) ? premier(sp.c) : null;
  if (!c) {
    const liste = await listeDesDevis();
    if ("error" in liste) return <Probleme titre="Le devis n'a pas pu être lu" texte={liste.error} />;
    const devis = liste.flatMap((g) => g.devis).find((d) => d.id === devisId);
    if (!devis) return <Probleme titre="Devis introuvable" texte="Il a peut-être été effacé." />;
    if (devis.comparaisons.length === 0) {
      const chantier = liste.find((g) => g.devis.some((d) => d.id === devisId))?.chantier ?? null;
      return (
        <>
          <EnTeteSousPage retour={{ href: LISTE, label: "Devis à comparer", arriere: true }} titre="Devis à comparer" />
          <ChoixDeLaCible devisId={devisId} libelle={devis.libelle} entreprises={noms.filter((e) => e.active)} projectId={chantier?.id ?? null} />
        </>
      );
    }
    c = devis.comparaisons[0].id;
  }

  const ouverte = await ouvrirLaComparaison({ comparaisonId: c });
  if ("error" in ouverte) return <Probleme titre="La comparaison n'a pas pu être ouverte" texte={ouverte.error} />;
  if (ouverte.devisId !== devisId) return <Probleme titre="Comparaison introuvable" texte="Elle appartient à un autre devis : revenez à la liste." />;

  const { supabase } = await requireUser();
  const [chantier, cible, architecte] = await Promise.all([
    ouverte.projectId ? supabase.from("projects").select("title, description, nature, commune").eq("id", ouverte.projectId).maybeSingle() : Promise.resolve({ data: null }),
    ouverte.quoteId ? supabase.from("quotes").select("title").eq("id", ouverte.quoteId).maybeSingle() : Promise.resolve({ data: null }),
    ouverte.architecteId ? supabase.from("architects").select("id, name").eq("id", ouverte.architecteId).maybeSingle() : Promise.resolve({ data: null }),
  ]);

  return (
    <EcranComparaison
      key={ouverte.comparaisonId}
      ouverte={ouverte}
      entreprises={noms}
      chantier={ouverte.projectId ? { id: ouverte.projectId, titre: chantier.data ? displayHeading(chantier.data, { fallback: "Chantier", max: 90 }) : "Chantier" } : null}
      architecte={architecte.data ? { id: architecte.data.id, nom: architecte.data.name } : null}
      titreDuDevisCible={cible.data?.title ?? null}
    />
  );
}

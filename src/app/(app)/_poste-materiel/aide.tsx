"use client";

import { Check, ChevronRight, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { quantiteLue, sansMateriel, trouverMateriel } from "@/achats/poste-sans-prix";
import type { ArticleVu } from "@/achats/poste-materiel";
import { cn } from "@/kit/cn";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { useMateriels } from "./articles";
import { FeuilleMateriel } from "./feuille-materiel";
import { LIEN, LIEN_GRIS, nomArticle, PrixDuMateriel, prixCourt, Recu } from "./pieces";
import { PropositionDePrix } from "./proposition";

// L'aide devant un poste sans prix (lot « poste-materiel », maquette validée le 27.11.2026), la même pièce dans le panneau d'un
// poste du devis et dans les postes à chiffrer d'une offre. Trois étapes :
//   1. « Matériel : … » sous le champ Prix : le prix d'achat se montre, il ne remplit jamais la case ; pas sûr du matériel :
//      « Trouver le matériel dans les prix d'achat » ; de la main-d'œuvre ou de la régie : rien ;
//   2. la recherche du matériel (FeuilleMateriel) : ce que le patron choisit pour CE poste est un état de l'écran, gardé nulle
//      part (décision de l'orchestrateur) ; le lien d'un poste de la bibliothèque, lui, se retient une fois (proposition.tsx) ;
//   3. « Proposer un prix » (PropositionDePrix) : seul « Prendre » met le prix dans la case, par onPrendre, comme une frappe.
// Rien ici n'écrit la désignation du poste, ses notes, ni ce que voit le client. Lectures : les articles payés, une fois pour
// tout l'écran, seulement quand un poste sans prix qui nomme un matériel est montré (articles.ts) ; puis celles de
// PropositionDePrix, au geste.

type Choix = { article: ArticleVu; quantite: number; lu: string | null };

/** Le nom du panneau d'un poste (devis, offre) qui accueille les messages de l'aide (règle 6 du message). */
export const ACCUEIL_POSTE = "materiel-du-poste";

/** Le matériel du poste : celui que le patron a choisi, sinon celui que les règles strictes trouvent (sûr), sinon rien. */
function useMaterielDuPoste(designation: string, unite: string, articles: readonly ArticleVu[] | null, choix: Choix | null): Choix | null {
  return useMemo(() => {
    if (choix) return choix;
    if (!articles) return null;
    const t = trouverMateriel({ texte: designation, unit: unite || null }, articles);
    if (!t.trouve) return null;
    const article = articles.find((a) => a.cle === t.materiel.article.cle) ?? null;
    return article ? { article, quantite: t.materiel.facteur, lu: quantiteLue(designation)?.texte ?? null } : null;
  }, [designation, unite, articles, choix]);
}

export function AideMateriel({
  companyId,
  entreprise,
  designation,
  unite,
  prix,
  compact = false,
  titre,
  onPrendre,
  onTaperPrix,
  accueil = ACCUEIL_POSTE,
}: {
  /** Le nom du panneau du poste qui accueille les messages de l'aide et leur « Annuler » (Panneau accueille). */
  accueil?: string;
  companyId: string;
  entreprise?: string;
  designation: string;
  unite: string;
  /** Le prix tapé dans la case : l'aide se tait dès qu'il y en a un (elle revient si la case est vidée). */
  prix: string;
  /** Dans les postes à chiffrer d'une offre : une seule ligne sous la quantité, qui ouvre le panneau du poste. */
  compact?: boolean;
  /** Le titre du panneau du poste (version compacte) : « Poste 212.1 ». */
  titre?: string;
  onPrendre: (prix: string) => void;
  onTaperPrix: () => void;
}) {
  const montrer = useMessage();
  const muet = sansMateriel(designation, unite);
  const sansPrix = !prix.trim();
  const m = useMateriels(!muet && sansPrix);
  const articles = m.sorte === "pret" ? m.articles : null;
  const [choix, setChoix] = useState<Choix | null>(null);
  const materiel = useMaterielDuPoste(designation, unite, articles, choix);
  const [ouvert, setOuvert] = useState(false);
  const [feuille, setFeuille] = useState(false);
  const [pris, setPris] = useState<string | null>(null);

  // Un prix venu de « Prendre », encore tel quel dans la case : d'où il vient, une ligne.
  if (pris && prix === pris) {
    return (
      <p className="mx-1 flex items-start gap-1.5 text-second text-encre-2">
        <Check aria-hidden className="mt-px size-4 shrink-0 stroke-[2.6] text-action-texte" />
        <span>{`${pris} vient du calcul sur votre poste voisin. Vous pouvez le changer.`}</span>
      </p>
    );
  }
  if (muet || !sansPrix) return null;
  if (m.sorte === "attente") return null;
  if (m.sorte === "erreur") return <p className="mx-1 text-second text-encre-2">{m.message}</p>;

  const prendre = (p: string) => {
    setPris(p);
    setOuvert(false);
    onPrendre(p);
  };
  const taper = () => {
    setOuvert(false);
    onTaperPrix();
  };
  const choisirPourLePoste = (article: ArticleVu, quantite: number) => {
    const avant = choix;
    setChoix({ article, quantite, lu: quantite !== 1 ? (quantiteLue(designation)?.texte ?? null) : null });
    setFeuille(false);
    montrer("Matériel retenu pour ce poste. Aucun prix n'est mis dans le devis.", { annuler: () => setChoix(avant), accueil });
  };

  const proposition = materiel && (
    <PropositionDePrix
      companyId={companyId}
      entreprise={entreprise}
      poste={{ designation, unite }}
      nouveau={materiel}
      articles={m.articles}
      aujourdhui={m.aujourdhui}
      onPrendre={prendre}
      onNon={() => setOuvert(false)}
      onTaperPrix={taper}
      accueil={accueil}
    />
  );
  const ligneMateriel = materiel && (
    <p className="flex items-start gap-1.5">
      <Recu className="mt-px" />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        Matériel : {nomArticle(materiel.article)}, <PrixDuMateriel a={materiel.article} aujourdhui={m.aujourdhui} />
      </span>
    </p>
  );
  const feuilleDuPoste = (
    <FeuilleMateriel
      ouvert={feuille}
      onFermer={() => setFeuille(false)}
      titre="Choisir le matériel"
      intro="Le matériel que ce poste utilise. Ce choix ne met aucun prix dans le devis."
      poste={{ designation, unite: unite || null }}
      articles={m.articles}
      aujourdhui={m.aujourdhui}
      libelleRetenir="Prendre ce matériel"
      onChoisir={choisirPourLePoste}
    />
  );

  if (compact) {
    return (
      <>
        {materiel ? (
          <button
            type="button"
            onClick={() => setOuvert(true)}
            aria-label={`Matériel ${prixCourt(materiel.article)} : ouvrir le poste pour proposer un prix`}
            className="-my-1 inline-flex min-h-11 max-w-full items-center gap-1.5 text-left text-second text-encre-2 hover:text-encre"
          >
            <Recu />
            <span className="min-w-0">
              Matériel <b className="font-bold whitespace-nowrap text-encre">{prixCourt(materiel.article)}</b>
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 stroke-[2.4] text-action-texte" />
          </button>
        ) : (
          <button type="button" onClick={() => setFeuille(true)} className={cn(LIEN_GRIS, "-ml-0.5 gap-1.5 text-second")}>
            <Search aria-hidden className="size-4 shrink-0 stroke-2" />
            Trouver le matériel
          </button>
        )}
        <Panneau ouvert={ouvert && materiel !== null} onFermer={() => setOuvert(false)} titre={titre ?? "Poste"} intro={designation} accueille={accueil}>
          {materiel && ouvert && (
            <div className="flex flex-col gap-3">
              <div className="mx-1 text-second text-encre-2">
                {ligneMateriel}
                <p className="mt-1 pl-[22px]">
                  <button type="button" onClick={() => setFeuille(true)} className={LIEN_GRIS}>
                    Autre matériel
                  </button>
                </p>
              </div>
              {proposition}
            </div>
          )}
        </Panneau>
        {feuilleDuPoste}
      </>
    );
  }

  return (
    <>
      {!materiel ? (
        <button type="button" onClick={() => setFeuille(true)} className={cn(LIEN_GRIS, "mx-1 gap-1.5 text-second")}>
          <Search aria-hidden className="size-4 shrink-0 stroke-2" />
          Trouver le matériel dans les prix d&apos;achat
        </button>
      ) : (
        <>
          <div className="mx-1 text-second text-encre-2">
            {ligneMateriel}
            {!ouvert && (
              <p className="mt-1 flex flex-wrap gap-x-5 pl-[22px]">
                <button type="button" onClick={() => setOuvert(true)} className={LIEN}>
                  Proposer un prix
                </button>
                <button type="button" onClick={() => setFeuille(true)} className={LIEN_GRIS}>
                  Autre matériel
                </button>
              </p>
            )}
          </div>
          {ouvert && proposition}
        </>
      )}
      {feuilleDuPoste}
    </>
  );
}

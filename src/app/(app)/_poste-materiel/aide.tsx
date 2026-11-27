"use client";

import { Check, ChevronRight, Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { QuantiteDemandee } from "@/achats/aide-poste";
import { famillesDe, sansMateriel, trouverMateriel, unitesEgales } from "@/achats/poste-sans-prix";
import type { ArticleVu } from "@/achats/poste-materiel";
import { cn } from "@/kit/cn";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { useMateriels } from "./articles";
import { FeuilleMateriel } from "./feuille-materiel";
import { coutParUnite, LIEN, LIEN_GRIS, nomArticle, PrixDuMateriel, prixCourt, Recu } from "./pieces";
import { PropositionDePrix } from "./proposition";

// L'aide devant un poste sans prix (lot « poste-materiel », maquette validée le 27.11.2026), la même pièce dans le panneau d'un
// poste du devis et dans les postes à chiffrer d'une offre. Trois étapes :
//   1. « Matériel : … » sous le champ Prix : le prix d'achat se montre, il ne remplit jamais la case ; avec sa quantité par
//      unité du poste et ce qu'elle coûte (« 2 m² × 20.75 = 41.50 CHF par m² ») ; pas sûr du matériel : « Trouver le matériel
//      dans les prix d'achat » ; de la main-d'œuvre ou de la régie : rien ;
//   2. la recherche du matériel (FeuilleMateriel) : ce que le patron choisit pour CE poste est un état de l'écran, gardé nulle
//      part (décision de l'orchestrateur), et oublié dès que la désignation ou l'unité du poste change ;
//   3. « Proposer un prix » (PropositionDePrix) : seul « Prendre » met le prix dans la case, par onPrendre, comme une frappe.
// Rien ici n'écrit la désignation du poste, ses notes, ni ce que voit le client.
// Lectures : les articles payés (prix_achat_articles), une fois pour tout l'écran, seulement quand un poste sans prix qui nomme
// un matériel reconnu est montré, ou quand le patron ouvre « Trouver le matériel » ; rien pour la régie, les heures, ni un
// poste qui ne nomme aucun matériel. Puis celles de PropositionDePrix, au geste.

/** Le matériel choisi par le patron pour ce poste, valable pour cette désignation et cette unité seulement. */
type Choix = { article: ArticleVu; quantite: QuantiteDemandee; pour: string };
type Materiel = { article: ArticleVu; quantite: QuantiteDemandee };

/** Le nom du panneau d'un poste (devis, offre) qui accueille les messages de l'aide (règle 6 du message). */
export const ACCUEIL_POSTE = "materiel-du-poste";

const clePoste = (designation: string, unite: string) => `${designation.trim()}|${unite.trim()}`;

/**
 * Le matériel du poste : celui que le patron a choisi pour cette désignation et cette unité, sinon celui que les règles
 * strictes trouvent (sûr, avec la quantité que dit la désignation), sinon rien.
 */
function useMaterielDuPoste(designation: string, unite: string, articles: readonly ArticleVu[] | null, choix: Choix | null): Materiel | null {
  return useMemo(() => {
    if (choix && choix.pour === clePoste(designation, unite)) return { article: choix.article, quantite: choix.quantite };
    if (!articles) return null;
    const t = trouverMateriel({ texte: designation, unit: unite || null }, articles);
    if (!t.trouve) return null;
    const article = articles.find((a) => a.cle === t.materiel.article.cle) ?? null;
    return article ? { article, quantite: { nombre: t.materiel.facteur, origine: "regles" } } : null;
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
  const [feuille, setFeuille] = useState<null | "chercher" | "quantite">(null);
  // La lecture des prix d'achat ne part que pour un poste qui nomme un matériel reconnu, ou quand on ouvre la recherche.
  const m = useMateriels(!muet && sansPrix && (famillesDe(designation).length > 0 || feuille !== null));
  const articles = m.sorte === "pret" ? m.articles : null;
  const [choix, setChoix] = useState<Choix | null>(null);
  const materiel = useMaterielDuPoste(designation, unite, articles, choix);
  const [ouvert, setOuvert] = useState(false);
  const [pris, setPris] = useState<string | null>(null);
  // Lequel des deux prix proposés a été pris, quand il y en avait deux.
  const [originePrise, setOriginePrise] = useState<string | null>(null);
  // Le prix d’achat que prend le calcul ouvert dessous : la ligne « Pour ce poste » le dit, jamais un autre sans le dire.
  const [prixDuCalcul, setPrixDuCalcul] = useState<{ prix: number; quantite: number } | null>(null);

  // Un prix venu de « Prendre », encore tel quel dans la case : d'où il vient, une ligne.
  if (pris && prix === pris) {
    return (
      <p className="mx-1 flex items-start gap-1.5 text-second text-encre-2">
        <Check aria-hidden className="mt-px size-4 shrink-0 stroke-[2.6] text-action-texte" />
        <span>{`${pris} vient du calcul sur votre poste voisin${originePrise ? `, ${originePrise}` : ""}. Vous pouvez le changer.`}</span>
      </p>
    );
  }
  if (muet || !sansPrix) return null;
  if (m.sorte === "erreur") return <p className="mx-1 text-second text-encre-2">{m.message}</p>;

  const lienTrouver = (court: boolean) => (
    <button type="button" onClick={() => setFeuille("chercher")} className={cn(LIEN_GRIS, court ? "-ml-0.5 gap-1.5 text-second" : "mx-1 gap-1.5 text-second")}>
      <Search aria-hidden className="size-4 shrink-0 stroke-2" />
      {court ? "Trouver le matériel" : "Trouver le matériel dans les prix d'achat"}
    </button>
  );
  // Rien n'est encore lu (poste sans matériel reconnu, ou lecture en route) : seulement « Trouver le matériel ».
  if (m.sorte === "attente") return famillesDe(designation).length > 0 ? null : lienTrouver(compact);

  const prendre = (p: string, origine?: string | null) => {
    setOriginePrise(origine ?? null);
    setPris(p);
    setOuvert(false);
    onPrendre(p);
  };
  const taper = () => {
    setOuvert(false);
    onTaperPrix();
  };
  const choisir = (article: ArticleVu, quantite: number, message: string) => {
    const avant = choix;
    setChoix({ article, quantite: { nombre: quantite, origine: "vous" }, pour: clePoste(designation, unite) });
    setFeuille(null);
    montrer(message, { annuler: () => setChoix(avant), accueil });
  };

  const q = materiel?.quantite.nombre ?? null;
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
      onQuantite={(n) => choisir(materiel.article, n, "Quantité retenue pour ce poste. Aucun prix n'est mis dans le devis.")}
      onPrixDuCalcul={setPrixDuCalcul}
      accueil={accueil}
    />
  );
  const duCalcul = ouvert ? prixDuCalcul : null;
  const qLigne = duCalcul?.quantite ?? q;
  const cout = materiel && qLigne !== null ? coutParUnite(materiel.article, qLigne, unite || null, duCalcul?.prix ?? null) : null;
  const ligneMateriel = materiel && (
    <div className="flex items-start gap-1.5">
      <Recu className="mt-px" />
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <p>
          Matériel : {nomArticle(materiel.article)}, <PrixDuMateriel a={materiel.article} aujourdhui={m.aujourdhui} />
        </p>
        {cout && <p className="mt-0.5">{`Pour ce poste : ${cout}`}</p>}
        {q === null && !unitesEgales(materiel.article.unite, unite) && <p className="mt-0.5 font-semibold text-presse">Quantité par unité du poste à dire : le matériel ne se compte pas dans l&apos;unité du poste.</p>}
      </div>
    </div>
  );
  const liens = (avecProposer: boolean) =>
    materiel && (
      <p className="mt-1 flex flex-wrap gap-x-5 pl-[22px]">
        {avecProposer && (
          <button type="button" onClick={() => setOuvert(true)} className={LIEN}>
            Proposer un prix
          </button>
        )}
        <button type="button" onClick={() => setFeuille("quantite")} className={LIEN_GRIS}>
          {q === null ? "Dire la quantité" : "Changer la quantité"}
        </button>
        <button type="button" onClick={() => setFeuille("chercher")} className={LIEN_GRIS}>
          Autre matériel
        </button>
      </p>
    );
  const feuilles = (
    <>
      <FeuilleMateriel
        ouvert={feuille === "chercher"}
        onFermer={() => setFeuille(null)}
        titre="Choisir le matériel"
        intro="Le matériel que ce poste utilise. Ce choix ne met aucun prix dans le devis."
        poste={{ designation, unite: unite || null }}
        articles={m.articles}
        aujourdhui={m.aujourdhui}
        libelleRetenir="Prendre ce matériel"
        onChoisir={(a, n) => choisir(a, n, "Matériel retenu pour ce poste. Aucun prix n'est mis dans le devis.")}
      />
      {materiel && (
        <FeuilleMateriel
          ouvert={feuille === "quantite"}
          onFermer={() => setFeuille(null)}
          titre="Combien en faut-il ?"
          intro=""
          poste={{ designation, unite: unite || null }}
          articles={m.articles}
          aujourdhui={m.aujourdhui}
          libelleRetenir="Prendre cette quantité"
          articleDeDepart={materiel.article}
          quantiteDeDepart={q}
          onChoisir={(a, n) => choisir(a, n, "Quantité retenue pour ce poste. Aucun prix n'est mis dans le devis.")}
        />
      )}
    </>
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
          lienTrouver(true)
        )}
        <Panneau ouvert={ouvert && materiel !== null} onFermer={() => setOuvert(false)} titre={titre ?? "Poste"} intro={designation} accueille={accueil}>
          {materiel && ouvert && (
            <div className="flex flex-col gap-3">
              <div className="mx-1 text-second text-encre-2">
                {ligneMateriel}
                {liens(false)}
              </div>
              {proposition}
            </div>
          )}
        </Panneau>
        {feuilles}
      </>
    );
  }

  return (
    <>
      {!materiel ? (
        lienTrouver(false)
      ) : (
        <>
          <div className="mx-1 text-second text-encre-2">
            {ligneMateriel}
            {!ouvert && liens(true)}
          </div>
          {ouvert && proposition}
        </>
      )}
      {feuilles}
    </>
  );
}

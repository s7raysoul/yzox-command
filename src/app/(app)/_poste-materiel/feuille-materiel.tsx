"use client";

import { Minus, Plus, SearchX } from "lucide-react";
import { useState } from "react";
import { quantiteValable } from "@/achats/aide-poste";
import { articlesPourLePoste, quantiteLue, rechercheDuPoste, uniteCanonique } from "@/achats/poste-sans-prix";
import { fournisseurCourt, parUnite, prixEnClair } from "@/achats/prix-achat";
import type { ArticleVu } from "@/achats/poste-materiel";
import { shortDate } from "@/lib/format";
import { Bouton } from "@/kit/bouton";
import { ChampRecherche } from "@/kit/champ";
import { EtatVide } from "@/kit/etat-vide";
import { Panneau } from "@/kit/panneau";
import { Pastille } from "@/kit/pastille";
import { nomArticle, Recu, uniteEnMots } from "./pieces";

// La recherche du matériel (étape 2 de l'aide), en second panneau par-dessus le poste : les prix d'achat payés, ceux que les
// règles strictes retiennent pour ce poste d'abord (même famille, mêmes cotes), puis la recherche libre par texte, préremplie
// avec la famille et la cote du poste (« laine 200 » trouve « PBM 030 ép. 200 mm »). Un appui choisit ; si la désignation dit
// une quantité (« 1 plaque par face »), ou si l'unité de l'article n'est pas celle du poste, la feuille demande combien il en
// faut par unité du poste : 1 par défaut, ce que dit la désignation se prend d'un appui, jamais posé d'office. Aucune lecture
// ici : les articles sont ceux déjà lus pour l'écran (articles.ts).

export function FeuilleMateriel({
  ouvert,
  onFermer,
  titre,
  intro,
  poste,
  articles,
  aujourdhui,
  libelleRetenir = "Retenir",
  enCours = false,
  onChoisir,
}: {
  ouvert: boolean;
  onFermer: () => void;
  titre: string;
  intro: string;
  /** Le poste dont on cherche le matériel (le poste sans prix, ou le poste voisin de la bibliothèque). */
  poste: { designation: string; unite: string | null };
  articles: readonly ArticleVu[];
  aujourdhui: string;
  libelleRetenir?: string;
  enCours?: boolean;
  onChoisir: (a: ArticleVu, quantite: number) => void;
}) {
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre={titre} intro={intro} verrouille={enCours}>
      {/* Montée à chaque ouverture : la recherche repart des mots du poste, la quantité de 1. La feuille peut s'ouvrir dans un
          formulaire (le panneau d'un prix posé) : Entrée dans un de ses champs n'envoie jamais ce formulaire. */}
      <div
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
        }}
      >
      {ouvert && <Contenu poste={poste} articles={articles} aujourdhui={aujourdhui} libelleRetenir={libelleRetenir} enCours={enCours} onFermer={onFermer} onChoisir={onChoisir} />}
      </div>
    </Panneau>
  );
}

function Contenu({
  poste,
  articles,
  aujourdhui,
  libelleRetenir,
  enCours,
  onFermer,
  onChoisir,
}: {
  poste: { designation: string; unite: string | null };
  articles: readonly ArticleVu[];
  aujourdhui: string;
  libelleRetenir: string;
  enCours: boolean;
  onFermer: () => void;
  onChoisir: (a: ArticleVu, quantite: number) => void;
}) {
  const [q, setQ] = useState(() => rechercheDuPoste(poste.designation));
  const [choisi, setChoisi] = useState<ArticleVu | null>(null);
  const { articles: trouves, pourLePoste } = articlesPourLePoste({ designation: poste.designation, unit: poste.unite }, articles, q);
  const lu = quantiteLue(poste.designation);

  if (choisi) {
    return <Quantite poste={poste} article={choisi} lu={lu} aujourdhui={aujourdhui} libelleRetenir={libelleRetenir} enCours={enCours} onRetour={() => setChoisi(null)} onRetenir={(n) => onChoisir(choisi, n)} />;
  }

  // Une question de quantité seulement quand elle a un sens : la désignation en dit une, ou les unités diffèrent.
  const demander = (a: ArticleVu) => lu !== null || uniteCanonique(a.unite) !== uniteCanonique(poste.unite);

  return (
    <div className="flex flex-col gap-3">
      <ChampRecherche
        label="Chercher dans les prix d'achat payés"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Désignation, épaisseur, n° d'article"
        className="shadow-[inset_0_0_0_1.5px_var(--filet-fort)]"
      />
      {trouves.length > 0 ? (
        <div>
          <p className="mx-1 mb-1 text-second font-semibold text-encre-2">{trouves.length === 1 ? "1 prix payé" : `${trouves.length} prix payés`}</p>
          <ul className="overflow-hidden rounded-tuile bg-carte shadow-[inset_0_0_0_1.5px_var(--filet)]">
            {trouves.slice(0, 60).map((a) => (
              <li key={a.cle} className="border-t border-filet first:border-t-0">
                <button
                  type="button"
                  disabled={enCours}
                  onClick={() => (demander(a) ? setChoisi(a) : onChoisir(a, 1))}
                  className="flex min-h-15 w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-carte-2 disabled:opacity-60"
                >
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-courant leading-snug font-semibold [overflow-wrap:anywhere]">{nomArticle(a)}</span>
                    {a.complement && <span className="mt-0.5 line-clamp-2 text-second text-encre-2 [overflow-wrap:anywhere]">{a.complement.split(/\s*\|\s*/).filter(Boolean).join(", ")}</span>}
                    <span className="block text-second text-encre-2">
                      {`${fournisseurCourt(a.fournisseur)}${a.dernier_le ? `, payé le ${shortDate(a.dernier_le, aujourdhui)}` : ""}`}
                    </span>
                    {pourLePoste.has(a.cle) && (
                      <Pastille ton="action" className="mt-1 py-0.5">
                        Mêmes cotes que le poste
                      </Pastille>
                    )}
                  </span>
                  <span className="shrink-0 text-right text-courant font-bold tabular-nums">
                    {prixEnClair(a.dernier_prix)}
                    <span className="mt-0.5 block text-second font-semibold text-encre-2">{parUnite(a.unite, a.monnaie)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {trouves.length > 60 && <p className="mx-1 mt-2 text-second text-encre-2">{`Les 60 premiers sur ${trouves.length} : précisez la recherche.`}</p>}
          <p className="mx-1 mt-2 text-second text-encre-2">Seuls les prix payés servent ici, jamais les offres.</p>
        </div>
      ) : (
        <EtatVide
          icone={SearchX}
          titre={q.trim() ? `Rien pour « ${q.trim()} »` : "Tapez un mot du matériel"}
          className="pt-4"
          action={
            <Bouton variante="secondaire" taille="compacte" onClick={onFermer}>
              Laisser
            </Bouton>
          }
        >
          Ce matériel n&apos;a pas encore été payé, ou il porte un autre nom. Vous pourrez toujours taper votre prix.
        </EtatVide>
      )}
    </div>
  );
}

/** « Combien en faut-il ? » : la quantité de matériel pour une unité du poste. 1 au départ ; ce que lit la désignation, d'un appui. */
function Quantite({
  poste,
  article,
  lu,
  aujourdhui,
  libelleRetenir,
  enCours,
  onRetour,
  onRetenir,
}: {
  poste: { designation: string; unite: string | null };
  article: ArticleVu;
  lu: { texte: string; nombre: number } | null;
  aujourdhui: string;
  libelleRetenir: string;
  enCours: boolean;
  onRetour: () => void;
  onRetenir: (n: number) => void;
}) {
  const [texte, setTexte] = useState("1");
  const nombre = quantiteValable(texte);
  const uPoste = uniteEnMots(poste.unite);
  const uArticle = uniteEnMots(article.unite);
  const court = poste.designation.length > 70 ? `${poste.designation.slice(0, 69).trimEnd()}…` : poste.designation;
  const pas = (d: number) => {
    const n = quantiteValable(texte) ?? 1;
    setTexte(String(Math.max(1, Math.round(n) + d)));
  };
  return (
    <div className="flex flex-col gap-4">
      <p className="mx-1 text-titre-carte font-bold">Combien en faut-il ?</p>
      <p className="mx-1 text-courant">{`Pour 1 ${uPoste} de « ${court} », combien de ${uArticle} de ce matériel ?`}</p>
      <p className="flex items-start gap-1.5 rounded-[14px] bg-carte-2 px-3.5 py-2.5 text-second text-encre-2">
        <Recu className="mt-px" />
        <span>
          <b className="font-bold text-encre">{nomArticle(article)}</b>
          {`, ${prixEnClair(article.dernier_prix)} ${parUnite(article.unite, article.monnaie)}${article.dernier_le ? `, payé le ${shortDate(article.dernier_le, aujourdhui)}` : ""}`}
        </span>
      </p>
      <div className="flex items-center justify-center gap-5" role="group" aria-label={`Nombre de ${uArticle} par ${uPoste}`}>
        <button
          type="button"
          aria-label="Un de moins"
          disabled={(nombre ?? 1) <= 1 || enCours}
          onClick={() => pas(-1)}
          className="grid size-14 place-items-center rounded-full bg-carte-2 text-encre hover:bg-filet disabled:opacity-45"
        >
          <Minus aria-hidden className="size-6 stroke-[2.4]" />
        </button>
        <input
          aria-label={`${uArticle} par ${uPoste}`}
          inputMode="decimal"
          value={texte}
          onChange={(e) => setTexte(e.target.value)}
          className="w-24 rounded-champ bg-transparent text-center text-[44px] leading-none font-extrabold tabular-nums focus:bg-carte-2 focus-visible:outline-none"
        />
        <button type="button" aria-label="Un de plus" disabled={enCours} onClick={() => pas(1)} className="grid size-14 place-items-center rounded-full bg-carte-2 text-encre hover:bg-filet disabled:opacity-45">
          <Plus aria-hidden className="size-6 stroke-[2.4]" />
        </button>
      </div>
      {/* Ce que dit la désignation, en suggestion d'un appui : jamais posé d'office. */}
      {lu && nombre !== lu.nombre && (
        <button
          type="button"
          onClick={() => setTexte(String(lu.nombre))}
          className="mx-auto inline-flex min-h-12 items-center gap-2 rounded-full px-4 text-courant font-semibold text-action-texte shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2"
        >
          {`La désignation dit « ${lu.texte} » : ${lu.nombre}`}
        </button>
      )}
      {nombre === null && <p className="text-center text-second font-semibold text-erreur">Un nombre de plus de 0 à 1000, par exemple 2 ou 0.5.</p>}
      <p className="text-center text-second text-encre-2">Le plus souvent 1. Une cloison avec une plaque de chaque côté en compte 2.</p>
      <Bouton large enCours={enCours} disabled={nombre === null} onClick={() => nombre !== null && onRetenir(nombre)}>
        {`${libelleRetenir} : ${nombre ?? "…"} par ${uPoste}`}
      </Bouton>
      <Bouton variante="discret" taille="compacte" large disabled={enCours} onClick={onRetour}>
        Choisir un autre article
      </Bouton>
    </div>
  );
}

"use client";

import { Check, CircleAlert, Minus, Plus, SearchX } from "lucide-react";
import { useState } from "react";
import { quantiteValable } from "@/achats/aide-poste";
import { articlesPourLePoste, famillesDe, quantiteLue, rechercheDuPoste, unitesEgales } from "@/achats/poste-sans-prix";
import { fournisseurCourt, parUnite, prixEnClair } from "@/achats/prix-achat";
import type { ArticleVu } from "@/achats/poste-materiel";
import { shortDate } from "@/lib/format";
import { Bouton } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import { ChampRecherche } from "@/kit/champ";
import { EtatVide } from "@/kit/etat-vide";
import { Panneau } from "@/kit/panneau";
import { Pastille } from "@/kit/pastille";
import { coupe, coutParUnite, nomArticle, nombre, Recu, uniteEnMots } from "./pieces";

// La recherche du matériel (étape 2 de l'aide), en second panneau par-dessus le poste : les prix d'achat payés, ceux que les
// règles strictes retiennent pour ce poste d'abord (même matière, même épaisseur), puis la recherche libre par texte,
// préremplie avec la matière et l'épaisseur du poste (« laine 200 » trouve « PBM 030 ép. 200 mm »). Un appui choisit, puis la
// feuille demande toujours combien il en faut par unité du poste :
//   - même unité (des m² de plaque pour un m² de cloison) : elle part de la suggestion la plus sûre (celle du voisin, puis ce
//     que dit la désignation), déjà choisie, sinon de 1 ;
//   - unités différentes (des mètres de latte pour un m² de lattage) : elle part vide, et « Retenir » reste éteint tant que
//     rien n'est tapé. Aucun ordre de grandeur n'est proposé : on ne devine pas.
// Aucune lecture ici : les articles sont ceux déjà lus pour l'écran (articles.ts).

/** Une quantité qu'on peut reprendre d'un appui : « comme votre poste voisin », « la désignation dit 1 plaque par face ». */
export type Suggestion = { texte: string; nombre: number; uniteArticle: string | null };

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
  erreur = null,
  suggestions = [],
  articleDeDepart = null,
  sorties = [],
  quantiteDeDepart = null,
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
  /** Le geste a échoué (hors ligne, refus de la base) : dit ici, dans la feuille ouverte, jamais derrière elle. */
  erreur?: string | null;
  /** Des quantités à reprendre d'un appui, la plus sûre d'abord (celle du voisin) ; celle de la désignation s'ajoute seule. */
  suggestions?: readonly Suggestion[];
  /** S'ouvrir directement sur la quantité de cet article (« Changer la quantité »). */
  articleDeDepart?: ArticleVu | null;
  /** La quantité déjà dite pour cet article. */
  quantiteDeDepart?: number | null;
  /** Quand la recherche ne trouve rien : d'autres sorties que « Laisser » (« Autre poste voisin », « Taper mon prix »). */
  sorties?: readonly { texte: string; faire: () => void }[];
  onChoisir: (a: ArticleVu, quantite: number) => void;
}) {
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre={articleDeDepart ? "Combien en faut-il ?" : titre} intro={articleDeDepart ? undefined : intro} verrouille={enCours}>
      {/* Montée à chaque ouverture : la recherche repart des mots du poste. La feuille peut s'ouvrir dans un formulaire (le
          panneau d'un prix posé) : Entrée dans un de ses champs n'envoie jamais ce formulaire. */}
      <div
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
        }}
      >
        {ouvert && (
          <Contenu
            poste={poste}
            articles={articles}
            aujourdhui={aujourdhui}
            libelleRetenir={libelleRetenir}
            enCours={enCours}
            erreur={erreur}
            suggestions={suggestions}
            articleDeDepart={articleDeDepart}
            sorties={sorties}
            quantiteDeDepart={quantiteDeDepart}
            onFermer={onFermer}
            onChoisir={onChoisir}
          />
        )}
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
  erreur,
  suggestions,
  articleDeDepart,
  sorties,
  quantiteDeDepart,
  onFermer,
  onChoisir,
}: {
  poste: { designation: string; unite: string | null };
  articles: readonly ArticleVu[];
  aujourdhui: string;
  libelleRetenir: string;
  enCours: boolean;
  erreur: string | null;
  suggestions: readonly Suggestion[];
  articleDeDepart: ArticleVu | null;
  sorties: readonly { texte: string; faire: () => void }[];
  quantiteDeDepart: number | null;
  onFermer: () => void;
  onChoisir: (a: ArticleVu, quantite: number) => void;
}) {
  const [q, setQ] = useState(() => rechercheDuPoste(poste.designation));
  const [choisi, setChoisi] = useState<ArticleVu | null>(articleDeDepart);
  const { articles: trouves, pourLePoste } = articlesPourLePoste({ designation: poste.designation, unit: poste.unite }, articles, q);

  if (choisi) {
    return (
      <Quantite
        poste={poste}
        article={choisi}
        suggestions={suggestions}
        depart={choisi === articleDeDepart ? quantiteDeDepart : null}
        aujourdhui={aujourdhui}
        libelleRetenir={libelleRetenir}
        enCours={enCours}
        erreur={erreur}
        onRetour={articleDeDepart ? null : () => setChoisi(null)}
        onRetenir={(n) => onChoisir(choisi, n)}
      />
    );
  }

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
                <button type="button" disabled={enCours} onClick={() => setChoisi(a)} className="flex min-h-15 w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-carte-2 disabled:opacity-60">
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-courant leading-snug font-semibold [overflow-wrap:anywhere]">{nomArticle(a)}</span>
                    {a.complement && <span className="mt-0.5 line-clamp-2 text-second text-encre-2 [overflow-wrap:anywhere]">{a.complement.split(/\s*\|\s*/).filter(Boolean).join(", ")}</span>}
                    <span className="block text-second text-encre-2">{`${fournisseurCourt(a.fournisseur)}${a.dernier_le ? `, payé le ${shortDate(a.dernier_le, aujourdhui)}` : ""}`}</span>
                    {pourLePoste.has(a.cle) && (
                      <Pastille ton="action" className="mt-1 py-0.5">
                        Même épaisseur que le poste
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
            <div className="flex flex-col items-center gap-1">
              {sorties.map((s, i) => (
                <Bouton key={s.texte} variante={i === 0 ? "secondaire" : "discret"} taille="compacte" onClick={s.faire}>
                  {s.texte}
                </Bouton>
              ))}
              <Bouton variante={sorties.length ? "discret" : "secondaire"} taille="compacte" onClick={onFermer}>
                Laisser
              </Bouton>
            </div>
          }
        >
          Ce matériel n&apos;a pas encore été payé, ou il porte un autre nom. Vous pourrez toujours taper votre prix.
        </EtatVide>
      )}
    </div>
  );
}

/**
 * Les quantités à reprendre d'un appui, la première choisie d'avance : ce que dit la désignation du poste d'abord (même unité
 * que le poste), puis celles données par l'écran (celle du voisin, même unité d'article), sans doublon.
 */
export function suggestionsPour(article: Pick<ArticleVu, "unite">, poste: { designation: string; unite: string | null }, suggestions: readonly Suggestion[]): Suggestion[] {
  const rendu: Suggestion[] = [];
  const lu = quantiteLue(poste.designation);
  if (lu && unitesEgales(article.unite, poste.unite)) rendu.push({ texte: `La désignation dit « ${lu.texte} »`, nombre: lu.nombre, uniteArticle: article.unite });
  for (const s of suggestions) if (unitesEgales(s.uniteArticle, article.unite) && !rendu.some((x) => x.nombre === s.nombre)) rendu.push(s);
  return rendu;
}

/**
 * « Combien en faut-il ? » : la quantité de matériel pour une unité du poste. Même unité : la suggestion la plus sûre déjà
 * choisie, sinon 1, avec − et +. Unités différentes : vide, sans − ni +, « Retenir » éteint tant que rien n'est tapé.
 */
function Quantite({
  poste,
  article,
  suggestions,
  depart,
  aujourdhui,
  libelleRetenir,
  enCours,
  erreur,
  onRetour,
  onRetenir,
}: {
  poste: { designation: string; unite: string | null };
  article: ArticleVu;
  suggestions: readonly Suggestion[];
  depart: number | null;
  aujourdhui: string;
  libelleRetenir: string;
  enCours: boolean;
  erreur: string | null;
  onRetour: (() => void) | null;
  onRetenir: (n: number) => void;
}) {
  const memeUnite = unitesEgales(article.unite, poste.unite);
  const proposees = suggestionsPour(article, poste, suggestions);
  const [texte, setTexte] = useState(() => (depart != null ? nombre(depart) : proposees[0] ? nombre(proposees[0].nombre) : memeUnite ? "1" : ""));
  const n = quantiteValable(texte);
  const uPoste = uniteEnMots(poste.unite);
  const uArticleDes = uniteEnMots(article.unite, true);
  const plaques = ["fibres-gypse", "plaque-platre"].includes(famillesDe(poste.designation)[0] ?? "");
  const cout = n !== null ? coutParUnite(article, n, poste.unite) : null;
  return (
    <div className="flex flex-col gap-4">
      {onRetour && <p className="mx-1 text-titre-carte font-bold">Combien en faut-il ?</p>}
      <p className="mx-1 text-courant">{`Combien de ${uArticleDes} de ce matériel pour 1 ${uPoste} de « ${coupe(poste.designation, 70)} » ?`}</p>
      <p className="flex items-start gap-1.5 rounded-[14px] bg-carte-2 px-3.5 py-2.5 text-second text-encre-2">
        <Recu className="mt-px" />
        <span className="min-w-0 [overflow-wrap:anywhere]">
          <b className="font-bold text-encre">{nomArticle(article)}</b>
          {`, ${prixEnClair(article.dernier_prix)} ${parUnite(article.unite, article.monnaie)}${article.dernier_le ? `, payé le ${shortDate(article.dernier_le, aujourdhui)}` : ""}`}
        </span>
      </p>
      {!memeUnite && (
        <p className="mx-1 text-second text-encre-2">{`Ce matériel se compte en ${uArticleDes}, le poste en ${uniteEnMots(poste.unite, true)} : tapez la quantité, elle ne se devine pas.`}</p>
      )}
      <div className="flex items-center justify-center gap-5" role="group" aria-label={`Nombre de ${uArticleDes} par ${uPoste}`}>
        {memeUnite && (
          <button
            type="button"
            aria-label="Un de moins"
            disabled={n === null || n < 2 || enCours}
            onClick={() => n !== null && setTexte(nombre(n - 1))}
            className="grid size-14 place-items-center rounded-full bg-carte-2 text-encre hover:bg-filet disabled:opacity-45"
          >
            <Minus aria-hidden className="size-6 stroke-[2.4]" />
          </button>
        )}
        <input
          aria-label={`${uArticleDes} par ${uPoste}`}
          inputMode="decimal"
          value={texte}
          placeholder={memeUnite ? undefined : "Quantité"}
          onChange={(e) => setTexte(e.target.value)}
          className={cn(
            "rounded-champ text-center text-[44px] leading-none font-extrabold tabular-nums placeholder:text-[24px] placeholder:font-semibold placeholder:text-encre-3 focus-visible:outline-none",
            memeUnite ? "w-24 bg-transparent focus:bg-carte-2" : "w-44 border-2 border-filet-fort bg-carte py-2 focus:border-encre",
          )}
        />
        {memeUnite && (
          <button type="button" aria-label="Un de plus" disabled={enCours} onClick={() => setTexte(nombre((n ?? 0) + 1))} className="grid size-14 place-items-center rounded-full bg-carte-2 text-encre hover:bg-filet disabled:opacity-45">
            <Plus aria-hidden className="size-6 stroke-[2.4]" />
          </button>
        )}
      </div>
      {/* Les suggestions, d'un appui : jamais posées d'office au-delà de la plus sûre. */}
      {proposees.map((s) =>
        s.nombre === n ? (
          <p key={s.texte} className="mx-auto inline-flex items-center gap-1.5 text-courant font-semibold text-action-texte">
            <Check aria-hidden className="size-4 stroke-[2.6]" />
            {`${s.texte} : ${nombre(s.nombre)}`}
          </p>
        ) : (
          <button
            key={s.texte}
            type="button"
            onClick={() => setTexte(nombre(s.nombre))}
            className="mx-auto inline-flex min-h-12 items-center gap-2 rounded-full px-4 text-courant font-semibold text-action-texte shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2"
          >
            {`${s.texte} : ${nombre(s.nombre)}`}
          </button>
        ),
      )}
      {cout && <p className="text-center text-second text-encre-2">{cout}</p>}
      {texte.trim() !== "" && n === null && <p className="text-center text-second font-semibold text-erreur">Un nombre de plus de 0 à 1000, par exemple 2 ou 0.5.</p>}
      {memeUnite && plaques && <p className="text-center text-second text-encre-2">Une cloison avec une plaque de chaque côté en compte 2.</p>}
      {erreur && (
        <p role="alert" className="flex items-start gap-1.5 rounded-[14px] bg-carte-2 px-3.5 py-2.5 text-second font-semibold text-erreur">
          <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
          {erreur}
        </p>
      )}
      <Bouton large enCours={enCours} disabled={n === null} onClick={() => n !== null && onRetenir(n)}>
        {n === null ? `${libelleRetenir} : tapez la quantité` : `${libelleRetenir} : ${nombre(n)} par ${uPoste}`}
      </Bouton>
      {onRetour && (
        <Bouton variante="discret" taille="compacte" large disabled={enCours} onClick={onRetour}>
          Choisir un autre article
        </Bouton>
      )}
    </div>
  );
}

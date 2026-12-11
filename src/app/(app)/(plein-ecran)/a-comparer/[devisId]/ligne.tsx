"use client";

import { CircleAlert, Check } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Bouton } from "@/kit/bouton";
import { formatCount } from "@/estimates/numbers";
import { cn } from "@/kit/cn";
import { Pastille } from "@/kit/pastille";
import {
  chf,
  confirmee,
  ecartEnMots,
  etatEnMots,
  motDeLaLigne,
  origineDuPrix,
  parUniteEnMots,
  quantiteEnMots,
  tonDuSens,
  type LigneEcran,
} from "../../../_devis-a-comparer-ecrans/ecran";
import type { Geste, Panneaux } from "./comparaison";
import { useVerrou } from "@/app/(app)/_devis-a-comparer-ecrans/verrou";

// Une ligne du devis reçu face à son prix : son état (comparée, sans prix, à la main) en pastille, leur désignation, leur prix
// et le sien côte à côte, l'écart en francs, la raison telle que le moteur l'écrit, puis ses gestes. Une ligne sans prix
// propose la case « Votre prix » sur place (le panneau demande ensuite ses mots et la case « aussi dans mes prix posés ») et
// « Ou choisir un de mes postes » ; un chapitre au forfait, la même case et un lien discret vers les autres façons. Rien n'est
// caché : une ligne « à la main » se montre aussi, avec sa raison.

const TONS = { action: "action", presse: "presse", neutre: "neutre" } as const;

/**
 * Une case de prix : « Leur prix, 2'650.00, la pièce » ou « Votre prix, à donner ». `imprime` : leur prix tel qu'imprimé, dit
 * seulement quand il s'écarte d'au moins 1 % du prix comparé (leur rabais) ; un écart d'arrondi ne se dit pas.
 */
function CasePrix({ qui, prix, unite, imprime, rien, tonRien = "presse", accent }: { qui: string; prix: number | null; unite: string | null; imprime?: number | null; rien: string; tonRien?: "presse" | "neutre"; accent?: boolean }) {
  const ecartImprime = imprime != null && prix !== null && imprime !== 0 && Math.abs(imprime - prix) / Math.abs(imprime) >= 0.01;
  return (
    <div className={cn("min-w-0 rounded-champ px-3 py-2.5", accent ? "bg-carte" : "bg-carte-2")}>
      <p className="truncate text-second font-semibold text-encre-2">{qui}</p>
      {prix === null ? (
        <p className={cn("mt-0.5 text-courant font-bold", tonRien === "presse" ? "text-presse" : "text-encre-2")}>{rien}</p>
      ) : (
        <p className="mt-0.5 text-titre-carte font-bold text-encre tabular-nums">{chf(prix)}</p>
      )}
      {prix !== null && unite && <p className="text-second text-encre-2">{unite}</p>}
      {ecartImprime && <p className="text-second text-encre-2">imprimé {chf(imprime!)}, avant leur rabais</p>}
    </div>
  );
}

/** Ce que la lecture peut porter en plus sur une ligne (numéro de position, descriptif, cotes), quand la comparaison le rend. */
type Details = { numero?: string | null; complement?: string | null; cotes?: { largeur_mm: number; hauteur_mm: number; surface_m2: number } | null };

/** « 1'400 × 2'100 mm » */
const cotesEnMots = (c: NonNullable<Details["cotes"]>) => `${formatCount(c.largeur_mm)} × ${formatCount(c.hauteur_mm)} mm`;

export function CarteDeLigne({
  l,
  geste,
  ouvrir,
  lectureSeule = false,
}: {
  l: LigneEcran;
  geste: Geste;
  ouvrir: (p: Panneaux) => void;
  /** Son devis cible est effacé : la comparaison se lit seulement, aucun geste. */
  lectureSeule?: boolean;
}) {
  const [lireTout, setLireTout] = useState(false);
  const [prix, setPrix] = useState("");
  const { enCours, prendre, rendre } = useVerrou();
  const [erreur, setErreur] = useState<string | null>(null);
  const idPrix = useId();
  const chapitre = l.niveau === "chapitre";
  const etat = etatEnMots(l);
  const mot = motDeLaLigne(l);
  const ecart = ecartEnMots(l);
  const sansPrix = l.etat === "sans_prix";
  const deduction = l.sorte === "deduction";
  // Rien à donner quand leur prix manque (illisible, sur demande, à 0) ou pour une déduction.
  const prixPossible = !lectureSeule && !deduction && l.leur.prixNet !== null && l.leur.prixNet > 0;
  // Rien à comparer chez eux (à 0, sur demande, illisible) : sa case ne dit pas « à donner ».
  const rienChezEux = l.leur.prixNet === null || l.leur.prixNet <= 0;
  const details = l.leur as LigneEcran["leur"] & Details;
  const complement = details.complement?.trim() || null;
  const parUnite = chapitre ? "le chapitre" : parUniteEnMots(l.leur.unite);
  const parUniteVous = chapitre ? "le chapitre" : parUniteEnMots(l.vous?.unite ?? l.leur.unite);
  const quantite = chapitre ? null : quantiteEnMots(l.leur.quantite, l.leur.unite);
  // « Lire tout » seulement quand le texte est vraiment coupé (mesuré à l'écran, et à chaque changement de largeur).
  const titreRef = useRef<HTMLHeadingElement>(null);
  const complementRef = useRef<HTMLParagraphElement>(null);
  const [coupee, setCoupee] = useState(false);
  useEffect(() => {
    const mesurer = () => {
      const trop = (el: HTMLElement | null) => Boolean(el && el.scrollHeight > el.clientHeight + 1);
      setCoupee((avant) => (lireTout ? avant : trop(titreRef.current) || trop(complementRef.current)));
    };
    mesurer();
    window.addEventListener("resize", mesurer);
    return () => window.removeEventListener("resize", mesurer);
  }, [lireTout, complement, l.leur.designation]);

  async function faire(g: Parameters<Geste>[1], message: string) {
    if (!prendre()) return;
    setErreur(null);
    const e = await geste(l.rang, g, message);
    rendre();
    if (e) setErreur(e);
  }

  return (
    <article
      aria-label={l.leur.designation}
      className={cn("rounded-carte px-[18px] pt-3.5 pb-4", sansPrix ? "bg-presse-fond" : "bg-carte shadow-carte", l.etat === "a_la_main" && "shadow-[inset_0_0_0_1.5px_var(--filet-fort)]")}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Pastille ton={TONS[etat.ton]} className="py-0.5">
          {etat.mot}
        </Pastille>
        {mot && l.etat === "comparee" && (
          <Pastille ton={TONS[tonDuSens(l.sens)]} className="py-0.5">
            {mot}
          </Pastille>
        )}
        {l.hors_total && <Pastille className="py-0.5">{l.sorte === "option" ? "Option" : l.sorte === "variante" ? "Variante" : "Hors du total"}</Pastille>}
        {chapitre && <Pastille className="py-0.5">Chapitre au forfait</Pastille>}
      </div>

      <h3 ref={titreRef} className={cn("mt-2 text-[17px] leading-snug font-bold text-encre [overflow-wrap:anywhere]", !lireTout && "line-clamp-2")}>
        {details.numero && <span className="mr-1.5 font-semibold text-encre-2">{details.numero}</span>}
        {l.leur.designation}
      </h3>
      {complement && <p ref={complementRef} className={cn("mt-1 text-second text-encre-2 [overflow-wrap:anywhere]", !lireTout && "line-clamp-2")}>{complement}</p>}
      {coupee && (
        <button type="button" onClick={() => setLireTout((x) => !x)} className="-my-1.5 min-h-11 text-second font-bold text-action-texte underline underline-offset-2">
          {lireTout ? "Replier" : "Lire tout"}
        </button>
      )}
      {(quantite || details.cotes) && (
        <p className="mt-0.5 text-second text-encre-2">{[details.cotes ? cotesEnMots(details.cotes) : null, quantite].filter(Boolean).join(" · ")}</p>
      )}

      {!deduction && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <CasePrix qui="Leur prix" prix={chapitre ? l.leur.montantNet : l.leur.prixNet} imprime={chapitre ? null : l.leur.prix} unite={parUnite} rien="pas de prix" tonRien="neutre" accent={sansPrix} />
          <CasePrix
            qui="Votre prix"
            prix={l.vous?.prix ?? null}
            unite={parUniteVous}
            rien={rienChezEux ? "rien à comparer" : lectureSeule ? "pas de prix" : "à donner"}
            tonRien={rienChezEux ? "neutre" : "presse"}
            accent={sansPrix}
          />
        </div>
      )}

      {ecart && l.etat === "comparee" && (
        <p className={cn("mt-2 text-courant font-bold tabular-nums", tonDuSens(l.sens) === "presse" ? "text-presse" : "text-action-texte")}>{ecart}</p>
      )}
      {l.vous && <p className="mt-1.5 text-second text-encre-2 [overflow-wrap:anywhere]">{origineDuPrix(l.vous)}</p>}
      {l.raison && <p className="mt-1.5 text-second text-encre [overflow-wrap:anywhere]">{l.raison}</p>}

      {/* En lecture seule (son devis cible effacé) : l'alerte se lit, sans bouton. */}
      {l.alerte && l.etat === "comparee" && lectureSeule && <p className="mt-1.5 text-second font-semibold text-presse [overflow-wrap:anywhere]">{l.alerte}</p>}
      {/* Un écart très grand : hors du verdict tant qu'il n'a pas dit que c'est le même travail. */}
      {l.alerte && l.etat === "comparee" && !lectureSeule && (
        <div className="mt-2.5 rounded-champ bg-presse-fond px-3 py-2.5">
          <p className="flex items-start gap-2 text-second font-semibold text-presse">
            <CircleAlert aria-hidden className="mt-px size-4 shrink-0" />
            {l.alerte}
          </p>
          {confirmee(l) ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3">
              <span className="flex items-center gap-1.5 text-second font-semibold text-action-texte">
                <Check aria-hidden className="size-4" />
                Vous avez confirmé : elle compte au verdict.
              </span>
              <Bouton variante="discret" taille="compacte" className="-ml-3" enCours={enCours} onClick={() => void faire({ sorte: "deconfirmer" }, "Confirmation retirée : la ligne sort du verdict.")}>
                Défaire
              </Bouton>
            </div>
          ) : (
            <Bouton variante="secondaire" taille="compacte" className="mt-2" enCours={enCours} onClick={() => void faire({ sorte: "confirme" }, "Confirmé : la ligne compte au verdict.")}>
              C&apos;est bien le même travail
            </Bouton>
          )}
        </div>
      )}

      {/* Sans prix : une proposition peu sûre se prend d'un appui ; sinon la case « Votre prix » sur place. */}
      {sansPrix && prixPossible && (
        <div className="mt-3 space-y-2.5">
          {l.propose?.poste && (
            <Bouton
              variante="secondaire"
              taille="compacte"
              large
              enCours={enCours}
              onClick={() => void faire({ sorte: "poste", poste: { id: l.propose!.poste!.id, designation: l.propose!.poste!.designation, prix: l.propose!.poste!.prix } }, "Poste pris : la ligne est comparée.")}
            >
              Prendre ce poste proposé
            </Bouton>
          )}
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              ouvrir({ sorte: "prix", ligne: l, prix });
            }}
          >
            <div className="min-w-0 flex-1">
              <label htmlFor={idPrix} className="mx-1 mb-1.5 block text-second font-semibold text-encre-2">
                {chapitre ? "Votre prix pour ce chapitre" : `Votre prix${parUnite ? `, ${parUnite}` : ""}`}
              </label>
              <div className="flex min-h-13 items-center rounded-champ border-2 border-filet-fort bg-carte px-4 focus-within:border-encre">
                <input
                  id={idPrix}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0.00"
                  value={prix}
                  onChange={(e) => setPrix(e.target.value)}
                  className="min-w-0 flex-1 bg-transparent text-[17px] text-encre tabular-nums placeholder:text-encre-3 focus-visible:outline-none"
                />
                <span aria-hidden className="text-second font-semibold text-encre-2">
                  CHF
                </span>
              </div>
            </div>
            <Bouton type="submit" taille="normale">
              Comparer
            </Bouton>
          </form>
          <button
            type="button"
            onClick={() => ouvrir(chapitre ? { sorte: "options", ligne: l } : { sorte: "postes", ligne: l, composer: false })}
            className="min-h-11 text-second font-bold text-action-texte underline underline-offset-2"
          >
            {chapitre ? "Autres façons : avec mes postes, ou depuis mon devis" : "Ou choisir un de mes postes"}
          </button>
          {/* Il a retiré le poste trouvé : il peut le remettre (le geste « effacer » défait sa saisie). */}
          {/retiré le rapprochement/.test(l.raison ?? "") && (
            <Bouton variante="discret" taille="compacte" className="-ml-3 block" enCours={enCours} onClick={() => void faire({ sorte: "effacer" }, "Rapprochement remis.")}>
              Remettre le rapprochement
            </Bouton>
          )}
        </div>
      )}

      {/* Comparée, ou à la main avec un prix possible : changer son prix, discrètement. */}
      {!sansPrix && prixPossible && (
        <Bouton variante="discret" taille="compacte" className="mt-1.5 -ml-3" onClick={() => ouvrir({ sorte: "options", ligne: l })}>
          {l.vous ? "Changer mon prix" : chapitre ? "Donner mon total" : "Donner mon prix"}
        </Bouton>
      )}

      {erreur && (
        <p role="alert" className="mt-2 text-second font-semibold text-erreur">
          {erreur}
        </p>
      )}
    </article>
  );
}

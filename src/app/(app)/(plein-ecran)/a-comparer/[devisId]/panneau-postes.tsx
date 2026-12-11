"use client";

import { Minus, Plus, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Bouton, BoutonRond } from "@/kit/bouton";
import { ChampRecherche } from "@/kit/champ";
import { Panneau } from "@/kit/panneau";
import { postesAChoisir, type PosteAChoisir } from "../../../_devis-a-comparer-ecrans/appels";
import { chf, parUniteEnMots, quantiteTapee, type CibleEcran, type LigneEcran } from "../../../_devis-a-comparer-ecrans/ecran";
import { normalizeUnit } from "@/estimates/numbers";
import type { Geste } from "./comparaison";
import { useVerrou } from "@/app/(app)/_devis-a-comparer-ecrans/verrou";

// « Choisir un de mes postes » et « Composer avec mes postes » : ses postes (ses prix posés, ou les postes de son devis quand
// il compare à un devis), lus à l'ouverture du panneau seulement. Les postes dans la même unité que leur ligne d'abord ; une
// recherche par mots. Choisir : un appui, la ligne est comparée. Composer : chaque poste avec sa quantité, puis « Comparer ».
// L'écran renvoie l'identifiant, la désignation et le prix montrés : le serveur relit chaque poste (et refuse un poste de devis
// qui a changé depuis).

const MAX_MONTRES = 60;

const sansAccents = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function PanneauPostes({
  comparaisonId,
  ligne: l,
  composer,
  cible,
  geste,
  fermer,
}: {
  comparaisonId: string;
  ligne: LigneEcran;
  composer: boolean;
  cible: CibleEcran;
  geste: Geste;
  fermer: () => void;
}) {
  const [postes, setPostes] = useState<PosteAChoisir[] | { erreur: string } | null>(null);
  const [recherche, setRecherche] = useState("");
  const [composition, setComposition] = useState<{ poste: PosteAChoisir; quantite: string }[]>([]);
  const { enCours, prendre, rendre } = useVerrou();
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let arrete = false;
    void postesAChoisir(comparaisonId)
      .catch(() => ({ error: "Pas de réseau : réessayez." }))
      .then((r) => {
        if (!arrete) setPostes("error" in r ? { erreur: r.error } : r);
      });
    return () => {
      arrete = true;
    };
  }, [comparaisonId]);

  const uniteLigne = normalizeUnit(l.leur.unite);
  const montres = useMemo(() => {
    if (!Array.isArray(postes)) return [];
    const mots = sansAccents(recherche).split(/\s+/).filter(Boolean);
    return postes
      .filter((p) => mots.every((m) => sansAccents(p.designation).includes(m)))
      .map((p) => ({ p, meme: uniteLigne !== null && normalizeUnit(p.unite) === uniteLigne }))
      .sort((a, b) => Number(b.meme) - Number(a.meme) || a.p.designation.localeCompare(b.p.designation, "fr"));
  }, [postes, recherche, uniteLigne]);

  const envoyer = async (g: Parameters<Geste>[1], message: string) => {
    if (!prendre()) return;
    setErreur(null);
    const e = await geste(l.rang, g, message);
    rendre();
    if (e) setErreur(e);
    else fermer();
  };

  function choisir(p: PosteAChoisir) {
    if (enCours) return;
    if (!composer) return void envoyer({ sorte: "poste", poste: { id: p.id, designation: p.designation, prix: p.prix } }, "Poste choisi : la ligne est comparée.");
    if (composition.some((x) => x.poste.id === p.id)) return;
    setComposition((c) => [...c, { poste: p, quantite: "1" }]);
  }

  function composerLePrix() {
    if (composition.length === 0) return setErreur("Choisissez au moins un de vos postes.");
    const lus = composition.map((x) => ({ poste: { id: x.poste.id, designation: x.poste.designation, prix: x.poste.prix }, quantite: quantiteTapee(x.quantite) }));
    const mauvais = lus.find((x) => x.quantite === null);
    if (mauvais) return setErreur(`Quantité à donner pour « ${mauvais.poste.designation.slice(0, 60)} ».`);
    void envoyer({ sorte: "postes", postes: lus.map((x) => ({ poste: x.poste, quantite: x.quantite! })) }, "Composé avec vos postes : la ligne est comparée.");
  }

  const total = composition.reduce((t, x) => t + (quantiteTapee(x.quantite) ?? 0) * x.poste.prix, 0);

  return (
    <Panneau
      ouvert
      onFermer={fermer}
      titre={composer ? "Composer avec mes postes" : "Choisir un de mes postes"}
      intro={<span className="line-clamp-2">{l.leur.designation}</span>}
      verrouille={enCours}
      pied={
        composer || erreur ? (
          <div className="space-y-2">
            {erreur && (
              <p role="alert" className="px-1 text-second font-semibold text-erreur">
                {erreur}
              </p>
            )}
            {composer && (
              <Bouton large enCours={enCours} onClick={composerLePrix}>
                {composition.length === 0 ? "Comparer" : `Comparer avec ${composition.length === 1 ? "ce poste" : `ces ${composition.length} postes`}, CHF ${chf(total)}`}
              </Bouton>
            )}
          </div>
        ) : undefined
      }
    >
      {composer && composition.length > 0 && (
        <ul className="mb-4 max-h-[45dvh] space-y-2 overflow-y-auto rounded-tuile bg-carte-2 p-3">
          {composition.map((x, i) => (
            <li key={x.poste.id} className="border-b border-filet pb-2 last:border-b-0 last:pb-0">
              {/* Le nom de son poste sur sa propre rangée (deux lignes au plus), la quantité dessous : au téléphone, un nom long ne
                  se tasse plus dans une colonne étroite à côté des boutons. */}
              <p className="line-clamp-2 text-second font-semibold text-encre [overflow-wrap:anywhere]">{x.poste.designation}</p>
              <div className="mt-1.5 flex items-center gap-2">
                <span className="min-w-0 flex-1 text-second text-encre-2">
                  CHF {chf(x.poste.prix)} {parUniteEnMots(x.poste.unite) ?? ""}
                </span>
                <BoutonRond icone={Minus} variante="blanc" label="Moins" onClick={() => setComposition((c) => c.map((y, j) => (j === i ? { ...y, quantite: String(Math.max(0, (quantiteTapee(y.quantite) ?? 1) - 1)) } : y)))} />
                <input
                  aria-label={`Quantité de ${x.poste.designation}`}
                  inputMode="decimal"
                  value={x.quantite}
                  onChange={(e) => setComposition((c) => c.map((y, j) => (j === i ? { ...y, quantite: e.target.value } : y)))}
                  className="h-12 w-16 rounded-champ border-2 border-filet-fort bg-carte text-center text-[17px] tabular-nums focus:border-encre focus-visible:outline-none"
                />
                <BoutonRond icone={Plus} variante="blanc" label="Plus" onClick={() => setComposition((c) => c.map((y, j) => (j === i ? { ...y, quantite: String((quantiteTapee(y.quantite) ?? 0) + 1) } : y)))} />
                <BoutonRond icone={X} variante="nu" label={`Retirer ${x.poste.designation}`} onClick={() => setComposition((c) => c.filter((_, j) => j !== i))} />
              </div>
            </li>
          ))}
        </ul>
      )}
      <ChampRecherche label="Chercher dans vos postes" placeholder={cible === "devis" ? "Un mot du poste de votre devis" : "Un mot de vos prix posés"} value={recherche} onChange={(e) => setRecherche(e.target.value)} />
      <div className="mt-3">
        {postes === null ? (
          <p className="px-1 py-3 text-second text-encre-2">Vos postes se lisent…</p>
        ) : "erreur" in postes ? (
          <p role="alert" className="px-1 py-3 text-second font-semibold text-erreur">
            {postes.erreur}
          </p>
        ) : montres.length === 0 ? (
          <p className="px-1 py-3 text-second text-encre-2">{recherche ? `Rien pour « ${recherche} » : essayez un seul mot.` : "Aucun poste ici."}</p>
        ) : (
          <ul className="divide-y divide-filet">
            {montres.slice(0, MAX_MONTRES).map(({ p, meme }) => (
              <li key={p.id}>
                <button
                  type="button"
                  disabled={enCours}
                  onClick={() => choisir(p)}
                  className="flex min-h-14 w-full items-center gap-3 px-1.5 py-2 text-left hover:bg-carte-2 disabled:opacity-45"
                >
                  <span className="min-w-0 flex-1 text-courant font-semibold text-encre [overflow-wrap:anywhere]">
                    <span className="line-clamp-3">{p.designation}</span>
                    {meme && <span className="block text-second font-medium text-action-texte">Même unité que leur ligne</span>}
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-courant font-bold tabular-nums">{chf(p.prix)}</span>
                    <span className="block text-second text-encre-2">{parUniteEnMots(p.unite) ?? "CHF"}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {montres.length > MAX_MONTRES && <p className="px-1 pt-2 text-second text-encre-2">Les {MAX_MONTRES} premiers sur {montres.length} : ajoutez un mot pour préciser.</p>}
      </div>
    </Panneau>
  );
}

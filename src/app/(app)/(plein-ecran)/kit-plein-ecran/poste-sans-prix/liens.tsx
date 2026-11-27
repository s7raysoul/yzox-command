"use client";

import { Link2Off, Pencil, ReceiptSwissFranc, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { formatAmount } from "@/estimates/numbers";
import { shortDate } from "@/lib/format";
import { NOM_APPLICATION } from "@/brand/nom";
import { Bouton } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { Ligne } from "@/kit/ligne";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { ChampsPrix } from "@/app/(app)/(plein-ecran)/entreprises/[id]/prix/liste-prix";
import { article, AUJOURDHUI, BIBLIOTHEQUE, posteBiblio, prixEnClair } from "./donnees";

// MAQUETTE : où retrouver et défaire un lien « ce poste utilise cet article ». Deux places, sobres : la fiche d'un article des
// prix d'achat (« Dans vos prix posés ») et le panneau d'un prix posé (« Son matériel »). Retirer un lien se fait d'un appui, avec
// « Annuler » dans le message ; aucun prix ne change, ni le prix posé ni le prix d'achat.

const date = (iso: string) => shortDate(iso, AUJOURDHUI);

/** Les liens de la maquette : la cloison fibres-gypse 12.5 mm de FS Plâtrerie utilise la plaque Fermacell 12,5 mm à bordure TB. */
const LIEN_DEPART = { poste: "cloison-fg-125", article: "fermacell-125-tb", parUnite: 2 };

export function FicheArticleAvecLiens() {
  const montrer = useMessage();
  const [lie, setLie] = useState(true);
  const a = article(LIEN_DEPART.article);
  const p = a.prix[0];
  const v = posteBiblio(LIEN_DEPART.poste);
  return (
    <>
      <div className="px-5 pt-2.5">
        <h1 className="text-phrase font-extrabold [overflow-wrap:anywhere]">{a.designation}</h1>
        <p className="mt-1 text-courant text-encre-2">{a.complement}</p>
        <p className="mt-1.5 text-courant font-semibold text-encre">
          Gétaz-Miauton SA<span className="font-normal text-encre-2">, article n° 71324</span>
        </p>
      </div>
      <div className="flex flex-col gap-3 px-3 pt-4 lg:gap-4">
        <Carte as="section" aria-label="Dernier prix payé" className="px-[18px] pt-4 pb-4">
          <p className="text-courant font-semibold text-encre-2">Dernier prix payé</p>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2.5">
            <span className="text-[44px] leading-[1.05] font-extrabold tracking-[-0.02em] tabular-nums">{prixEnClair(p.prix)}</span>
            <span className="text-bouton font-semibold text-encre-2">CHF le m²</span>
          </p>
          <p className="mt-1.5 text-courant text-encre-2">le 19 août 2026, facture</p>
        </Carte>

        {/* Nouveau : les postes des bibliothèques qui utilisent cet article. */}
        <Carte titre="Dans vos prix posés" compteur={lie ? 1 : 0}>
          {lie ? (
            <>
              <p className="px-[18px] pb-1 text-second text-encre-2">Ce poste utilise cet article : {NOM_APPLICATION} s&apos;en sert pour proposer un prix voisin. Retirer le lien ne change aucun prix.</p>
              <Ligne
                titre={v.designation}
                titreSurDeuxLignes
                sousTitre={`${v.entreprise}, ${LIEN_DEPART.parUnite} m² de plaque par m²`}
                actionRonde={{
                  icone: Link2Off,
                  label: `Retirer le lien avec « ${v.court} »`,
                  onClick: () => {
                    setLie(false);
                    montrer(`Lien retiré : « ${v.court} » n'a plus de matériel.`, { annuler: () => setLie(true) });
                  },
                }}
              />
            </>
          ) : (
            <p className="px-[18px] pt-1 pb-3 text-second text-encre-2">Aucun poste de vos bibliothèques n&apos;utilise cet article. Le lien se fait depuis un devis, avec « Proposer un prix ».</p>
          )}
        </Carte>

        <Carte titre="Achats" compteur={1}>
          <Ligne titre="19 août 2026" sousTitre={`Facture, 200 panneaux, payé le ${date(p.le)}`} chiffre={<span className="tabular-nums">{prixEnClair(p.prix)}</span>} sousChiffre="CHF le m²" />
        </Carte>
      </div>
    </>
  );
}

export function PrixPosesAvecLiens({ ouvertAuDepart }: { ouvertAuDepart: boolean }) {
  const montrer = useMessage();
  const [ouvert, setOuvert] = useState<string | null>(ouvertAuDepart ? LIEN_DEPART.poste : null);
  const [lie, setLie] = useState(true);
  const fs = BIBLIOTHEQUE.filter((p) => p.entreprise === "FS Plâtrerie");
  const a = article(LIEN_DEPART.article);
  const choisi = ouvert ? posteBiblio(ouvert) : null;
  const aSonMateriel = (id: string) => lie && id === LIEN_DEPART.poste;

  return (
    <>
      <div className="px-5 pt-2.5">
        <h1 className="text-phrase font-extrabold">Prix posés de FS Plâtrerie</h1>
      </div>
      <div className="px-3 pt-4">
        <Carte titre="Cloisons" compteur={fs.length}>
          {fs.map((p) => (
            <Ligne
              key={p.id}
              onClick={() => setOuvert(p.id)}
              titre={p.designation}
              titreSurDeuxLignes
              sousTitre={
                aSonMateriel(p.id) ? (
                  <span className="inline-flex items-center gap-1.5">
                    <ReceiptSwissFranc aria-hidden className="size-4 shrink-0 stroke-2" />
                    {`Matériel : ${a.court}`}
                  </span>
                ) : undefined
              }
              chiffre={formatAmount(p.prix)}
              sousChiffre="CHF le m2"
            />
          ))}
        </Carte>
      </div>

      <Panneau ouvert={choisi !== null} onFermer={() => setOuvert(null)} titre="Modifier le prix">
        {choisi && (
          <div className="space-y-4">
            <ChampsPrix prix={{ id: choisi.id, cfc: "271.1", designation: choisi.designation, unit: "m2", unit_price: choisi.prix, notes: null }} />

            {/* Nouveau : son matériel, pris dans les prix d'achat ; gris et à part, jamais dans les champs du prix. */}
            <section aria-label="Son matériel" className="rounded-tuile bg-carte-2 px-4 pt-3 pb-3">
              <h3 className="text-second font-bold text-encre-2">Son matériel, dans les prix d&apos;achat</h3>
              {aSonMateriel(choisi.id) ? (
                <>
                  <p className="mt-1.5 flex items-start gap-1.5 text-courant">
                    <ReceiptSwissFranc aria-hidden className="mt-0.5 size-[18px] shrink-0 stroke-2 text-encre-2" />
                    <span>
                      <b className="font-semibold">{a.court}</b>
                      <span className="block text-second text-encre-2">{`${LIEN_DEPART.parUnite} m² de plaque par m², ${prixEnClair(a.prix[0].prix)} CHF le m² payé le ${date(a.prix[0].le)}`}</span>
                    </span>
                  </p>
                  <div className="mt-1 flex gap-5 pl-6">
                    <button
                      type="button"
                      onClick={() => {
                        setLie(false);
                        montrer(`Lien retiré : « ${choisi.court} » n'a plus de matériel.`, { annuler: () => setLie(true) });
                      }}
                      className="inline-flex min-h-11 items-center gap-1.5 text-second font-bold text-encre-2 underline decoration-filet-fort underline-offset-4 hover:text-encre"
                    >
                      <Link2Off aria-hidden className="size-4 stroke-2" />
                      Retirer le lien
                    </button>
                  </div>
                </>
              ) : (
                <div className="mt-1">
                  <p className="text-second text-encre-2">Pas encore dit. Il se choisit la première fois qu&apos;un devis demande un prix voisin.</p>
                  <button type="button" className="mt-0.5 inline-flex min-h-11 items-center gap-1.5 text-second font-bold text-action-texte hover:underline">
                    <Search aria-hidden className="size-4 stroke-2" />
                    Choisir son matériel
                  </button>
                </div>
              )}
              <p className="mt-1 text-second text-encre-2">Il sert seulement à proposer un prix quand un poste de devis n&apos;en a pas. Ce prix posé ne change pas.</p>
            </section>

            <Bouton large icone={Pencil}>
              Enregistrer le prix
            </Bouton>
            <Bouton variante="discret" large icone={Trash2}>
              Supprimer ce prix
            </Bouton>
          </div>
        )}
      </Panneau>
    </>
  );
}

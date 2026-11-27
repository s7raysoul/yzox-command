"use client";

import { Calculator, Check, ChevronRight, CircleSlash, Eye, Minus, Plus, ReceiptSwissFranc, Search, SearchX } from "lucide-react";
import { useState } from "react";
import { shortDate } from "@/lib/format";
import { NOM_APPLICATION } from "@/brand/nom";
import { Bouton } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import { ChampRecherche } from "@/kit/champ";
import { EtatVide } from "@/kit/etat-vide";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { Pastille } from "@/kit/pastille";
import {
  arrondi5,
  article,
  AUJOURDHUI,
  chercher,
  posteBiblio,
  prixRetenu,
  VERDICTS,
  type ArticleMaquette,
  type PosteBiblio,
  type PosteDevis,
  type Verdict,
  prixEnClair,
} from "./donnees";

// MAQUETTE : l'aide devant un poste sans prix, la même pièce dans le panneau d'un poste du devis et dans les postes à chiffrer
// d'une offre. Trois étapes (choix du patron, 27.11.2026) :
//   1. « Matériel : … (payé le …) » sous le champ Prix : le prix d'achat se montre, il ne remplit jamais la case ;
//   2. « ce poste utilise cet article », choisi une fois dans une feuille de recherche (le lien est gardé à part, la bibliothèque
//      de prix ne change pas) ;
//   3. « Proposer un prix » : le poste voisin − son matériel + ce matériel, avec « Proche » ou « À vérifier », seulement quand les
//      deux postes sont reliés à leur article ; sinon Erigo demande une fois l'article du voisin.
// Le prix d'achat a sa propre allure, partout la même : l'icône du reçu, en gris, dans une phrase, jamais dans une case ni dans
// la colonne des prix. Rien ici n'écrit la désignation du poste ni ce que voit le client.

const date = (iso: string) => shortDate(iso, AUJOURDHUI);
const deux = (n: number) => n.toFixed(2);

/** « 27.42 CHF le m² » : un prix d'achat dans une phrase. */
function PrixAchat({ a }: { a: ArticleMaquette }) {
  const prix = a.prix.map((p) => p.prix);
  const bas = Math.min(...prix);
  const haut = Math.max(...prix);
  // Payé à des prix qui varient de plus de 15 % (VARIATION_MAX) : les deux bornes, jamais un seul chiffre qui tromperait.
  if (haut > bas * 1.15) {
    return (
      <>
        <b className="font-bold text-encre">{`de ${prixEnClair(bas)} à ${prixEnClair(haut)} CHF le m²`}</b>
        {` (${a.prix.length} factures, la dernière le ${date(a.prix[0].le)})`}
      </>
    );
  }
  return (
    <>
      <b className="font-bold text-encre">{`${prixEnClair(a.prix[0].prix)} CHF le m²`}</b>
      {` (payé le ${date(a.prix[0].le)})`}
    </>
  );
}

/** Le signe du prix d'achat : l'icône du reçu, en gris. */
function Recu({ className }: { className?: string }) {
  return <ReceiptSwissFranc aria-hidden className={cn("size-4 shrink-0 stroke-2 text-encre-2", className)} />;
}

const LIEN = "-my-2 inline-flex min-h-11 items-center font-bold text-action-texte hover:underline";
const LIEN_GRIS = "-my-2 inline-flex min-h-11 items-center font-semibold text-encre-2 underline decoration-filet-fort underline-offset-4 hover:text-encre";

export type Depart = "ligne" | "chercher" | "voisin" | "voisin-feuille" | "quantite" | "calcul";

type Lien = { article: string; parUnite: number; lu?: string };

/**
 * L'aide sous le champ Prix. depart : l'état où la maquette s'ouvre (pour les captures) ; ensuite tout se touche. onPrendre :
 * le prix proposé va dans la case (seul geste qui l'écrit) ; onTaperPrix : le curseur va dans la case.
 */
export function AideMateriel({
  poste,
  depart = "ligne",
  compact = false,
  prixTape,
  onPrendre,
  onTaperPrix,
}: {
  poste: PosteDevis;
  depart?: Depart;
  /** Dans les postes à chiffrer d'une offre : une seule ligne, qui ouvre le panneau du poste. */
  compact?: boolean;
  /** Le prix déjà tapé : l'aide se tait. */
  prixTape: string;
  onPrendre: (prix: string) => void;
  onTaperPrix: () => void;
}) {
  const montrer = useMessage();
  const sur = poste.materiel.sorte === "sur" ? poste.materiel : null;
  const [lienPoste, setLienPoste] = useState<Lien | null>(sur ? { article: sur.article, parUnite: sur.parUnite, lu: sur.lu } : null);
  // Les liens des postes de la bibliothèque (« ce poste utilise cet article ») : gardés à part, jamais dans price_items.
  const [liensBiblio, setLiensBiblio] = useState<Record<string, Lien>>(() => {
    const depuis: Record<string, Lien> = {};
    for (const id of poste.voisins) {
      const v = posteBiblio(id);
      if (v.lie) depuis[id] = v.lie;
    }
    // Les captures C (quantité) et D partent d'un voisin déjà relié.
    if (depart === "calcul" && poste.id === "fermacell") depuis["cloison-fg-125"] = { article: "fermacell-125-tb", parUnite: 2 };
    return depuis;
  });
  const [voisinId, setVoisinId] = useState<string | null>(poste.voisins[0] ?? null);
  const [ouvert, setOuvert] = useState(depart === "voisin" || depart === "voisin-feuille" || depart === "quantite" || depart === "calcul");
  const [feuille, setFeuille] = useState<null | "poste" | "voisin" | "voisins">(depart === "chercher" ? "poste" : depart === "quantite" || depart === "voisin-feuille" ? "voisin" : null);
  const [pris, setPris] = useState<string | null>(null);

  // Un prix tapé à la main : l'aide se tait (elle revient si la case est vidée).
  if (prixTape && prixTape !== pris) return null;
  if (poste.materiel.sorte === "aucun") return null;
  if (pris && prixTape === pris) {
    return (
      <p className="mx-1 flex items-start gap-1.5 text-second text-encre-2">
        <Check aria-hidden className="mt-px size-4 shrink-0 stroke-[2.6] text-action-texte" />
        <span>{`${pris} vient du calcul sur votre poste voisin. Vous pouvez le changer.`}</span>
      </p>
    );
  }

  const voisin = voisinId ? posteBiblio(voisinId) : null;
  const choisirPourPoste = (a: ArticleMaquette, parUnite: number) => {
    const avant = lienPoste;
    setLienPoste({ article: a.id, parUnite });
    setFeuille(null);
    montrer("Matériel retenu pour ce poste. Aucun prix n'est mis dans le devis.", { annuler: () => setLienPoste(avant) });
  };
  const choisirPourVoisin = (a: ArticleMaquette, parUnite: number) => {
    if (!voisinId) return;
    const id = voisinId;
    setLiensBiblio((l) => ({ ...l, [id]: { article: a.id, parUnite } }));
    setFeuille(null);
    setOuvert(true);
    montrer("C'est retenu pour la prochaine fois. Votre prix posé ne change pas.", {
      annuler: () =>
        setLiensBiblio((l) => {
          const suite = { ...l };
          delete suite[id];
          return suite;
        }),
    });
  };

  return (
    <>
      {compact ? (
        <LigneCompacte lien={lienPoste} onOuvrir={() => (lienPoste ? setOuvert(true) : setFeuille("poste"))} />
      ) : !lienPoste ? (
        <button type="button" onClick={() => setFeuille("poste")} className={cn(LIEN_GRIS, "mx-1 gap-1.5 text-second")}>
          <Search aria-hidden className="size-4 shrink-0 stroke-2" />
          Trouver le matériel dans les prix d&apos;achat
        </button>
      ) : (
        !ouvert && (
          <div className="mx-1 text-second text-encre-2">
            <p className="flex items-start gap-1.5">
              <Recu className="mt-px" />
              <span>
                Matériel : {article(lienPoste.article).court}, <PrixAchat a={article(lienPoste.article)} />
              </span>
            </p>
            <p className="mt-1 flex flex-wrap gap-x-5 pl-[22px]">
              {voisin && (
                <button type="button" onClick={() => setOuvert(true)} className={LIEN}>
                  Proposer un prix
                </button>
              )}
              <button type="button" onClick={() => setFeuille("poste")} className={LIEN_GRIS}>
                Autre matériel
              </button>
            </p>
          </div>
        )
      )}

      {/* Le calcul : sous la case au téléphone et sur ordinateur (dans le panneau du poste) ; dans l'offre, dans le panneau du poste. */}
      {!compact && ouvert && lienPoste && voisin && (
        <Proposition
          poste={poste}
          lienPoste={lienPoste}
          voisin={voisin}
          lienVoisin={liensBiblio[voisin.id] ?? null}
          onAutreVoisin={() => setFeuille("voisins")}
          onChoisirMaterielVoisin={() => setFeuille("voisin")}
          onPrendre={(p) => {
            setPris(p);
            setOuvert(false);
            onPrendre(p);
          }}
          onNon={() => setOuvert(false)}
          onTaperPrix={() => {
            setOuvert(false);
            onTaperPrix();
          }}
        />
      )}

      {compact && (
        <Panneau ouvert={ouvert} onFermer={() => setOuvert(false)} titre={`Poste ${poste.position}`} intro={poste.designation}>
          {lienPoste && (
            <div className="flex flex-col gap-3">
              <p className="mx-1 flex items-start gap-1.5 text-second text-encre-2">
                <Recu className="mt-px" />
                <span>
                  Matériel : {article(lienPoste.article).court}, <PrixAchat a={article(lienPoste.article)} />
                </span>
              </p>
              {voisin ? (
                <Proposition
                  poste={poste}
                  lienPoste={lienPoste}
                  voisin={voisin}
                  lienVoisin={liensBiblio[voisin.id] ?? null}
                  onAutreVoisin={() => setFeuille("voisins")}
                  onChoisirMaterielVoisin={() => setFeuille("voisin")}
                  onPrendre={(p) => {
                    setOuvert(false);
                    onPrendre(p);
                  }}
                  onNon={() => setOuvert(false)}
                  onTaperPrix={() => {
                    setOuvert(false);
                    onTaperPrix();
                  }}
                />
              ) : (
                <p className="mx-1 text-second text-encre-2">Aucun poste voisin dans votre bibliothèque : pas de calcul. Tapez votre prix dans la case.</p>
              )}
            </div>
          )}
        </Panneau>
      )}

      {feuille === "poste" && (
        <FeuilleMateriel
        ouvert
        onFermer={() => setFeuille(null)}
        titre="Choisir le matériel"
        intro="Le matériel que ce poste utilise. Ce choix ne met aucun prix dans le devis."
        depart={poste.materiel.sorte === "choisir" ? poste.materiel.recherche : lienPoste ? article(lienPoste.article).court.toLowerCase() : ""}
        quantite={null}
        onChoisir={choisirPourPoste}
      />
      )}
      {voisin && feuille === "voisin" && (
        <FeuilleMateriel
          ouvert
          onFermer={() => setFeuille(null)}
          titre="Le matériel de votre poste"
          intro={`« ${voisin.court} », de votre bibliothèque, utilise quel matériel ? ${NOM_APPLICATION} le retient pour la prochaine fois. Votre prix posé ne change pas.`}
          depart={voisin.id === "cloison-fg-125" ? "fermacell 12.5" : voisin.id === "3plis-19" ? "3 plis 19" : voisin.court.toLowerCase().replace(/^cloison /, "plaque ").replace(" mm", "")}
          quantite={voisin.quantiteLue ? { ...voisin.quantiteLue, pour: voisin.court } : null}
          // La capture « C avec quantité » s'ouvre sur la question, l'article déjà touché.
          choisiAuDepart={depart === "quantite" ? "fermacell-125-tb" : null}
          onChoisir={choisirPourVoisin}
        />
      )}
      <FeuilleVoisins
        ouvert={feuille === "voisins"}
        onFermer={() => setFeuille(null)}
        ids={poste.voisins}
        pris={voisinId}
        liens={liensBiblio}
        onChoisir={(id) => {
          setVoisinId(id);
          setFeuille(null);
        }}
      />
    </>
  );
}

/** Dans l'offre : une seule ligne sous la quantité, qui ouvre le panneau du poste. */
function LigneCompacte({ lien, onOuvrir }: { lien: Lien | null; onOuvrir: () => void }) {
  if (!lien) {
    return (
      <button type="button" onClick={onOuvrir} className={cn(LIEN_GRIS, "-ml-0.5 gap-1.5 text-second")}>
        <Search aria-hidden className="size-4 shrink-0 stroke-2" />
        Trouver le matériel
      </button>
    );
  }
  const a = article(lien.article);
  const prix = a.prix.map((p) => p.prix);
  const bas = Math.min(...prix);
  const haut = Math.max(...prix);
  // Même règle que la ligne du devis : un prix qui a varié de plus de 15 % se montre avec ses deux bornes.
  const texte = haut > bas * 1.15 ? `${prixEnClair(bas)} à ${prixEnClair(haut)}` : `${prixEnClair(a.prix[0].prix)} le m²`;
  return (
    <button
      type="button"
      onClick={onOuvrir}
      aria-label={`Matériel ${texte} : ouvrir le poste pour proposer un prix`}
      className="-my-1 inline-flex min-h-11 max-w-full items-center gap-1.5 text-left text-second text-encre-2 hover:text-encre"
    >
      <Recu />
      <span className="min-w-0">
        Matériel <b className="font-bold whitespace-nowrap text-encre">{texte}</b>
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0 stroke-[2.4] text-action-texte" />
    </button>
  );
}

// ——— Le calcul ———

type Calcul = { pv: number; a: number; n: number; brut: number; propose: number; A: ArticleMaquette; N: ArticleMaquette };

function verdictDe(voisin: PosteBiblio, poste: PosteDevis, A: ArticleMaquette, N: ArticleMaquette): Verdict {
  const connu = VERDICTS[`${voisin.id}|${poste.id}`];
  if (connu && !(A.id === N.id)) return connu;
  if (A.id === N.id) return { sorte: "refuse", raison: "Votre poste voisin et ce poste utilisent le même article : le calcul ne change rien." };
  const ra = prixRetenu(A).rabais ?? 0;
  const rn = prixRetenu(N).rabais ?? 0;
  if (Math.abs(ra - rn) > 10) return { sorte: "refuse", raison: `Les rabais des deux matériels sont trop différents pour comparer (${ra} % et ${rn} %).` };
  return { sorte: "verifier", raison: `${NOM_APPLICATION} n'a jamais comparé ces deux matériels : vérifiez qu'ils se valent.`, autres: [] };
}

function Proposition({
  poste,
  lienPoste,
  voisin,
  lienVoisin,
  onAutreVoisin,
  onChoisirMaterielVoisin,
  onPrendre,
  onNon,
  onTaperPrix,
}: {
  poste: PosteDevis;
  lienPoste: Lien;
  voisin: PosteBiblio;
  lienVoisin: Lien | null;
  onAutreVoisin: () => void;
  onChoisirMaterielVoisin: () => void;
  onPrendre: (prix: string) => void;
  onNon: () => void;
  onTaperPrix: () => void;
}) {
  const N = article(lienPoste.article);
  const A = lienVoisin ? article(lienVoisin.article) : null;
  const c: Calcul | null = A
    ? (() => {
        const a = prixRetenu(A).prix * lienVoisin!.parUnite;
        const n = prixRetenu(N).prix * lienPoste.parUnite;
        const brut = voisin.prix - a + n;
        return { pv: voisin.prix, a, n, brut, propose: arrondi5(brut), A, N };
      })()
    : null;
  const verdict = c ? verdictDe(voisin, poste, c.A, c.N) : null;

  return (
    <section aria-label="Prix tiré d'un poste voisin" className="rounded-tuile bg-carte-2 px-4 pt-3 pb-4">
      <h3 className="flex items-center gap-2 text-second font-bold text-encre-2">
        <Calculator aria-hidden className="size-4 stroke-2" />
        Prix tiré d&apos;un poste voisin
      </h3>

      {/* Le poste voisin : un prix posé de la bibliothèque, à l'encre ; un autre se choisit d'un appui. Avec un calcul, il en est la
          première ligne. */}
      {(!c || verdict?.sorte === "refuse") && (
      <div className="mt-2.5 rounded-[14px] bg-carte px-3.5 pt-2.5 pb-1.5">
        <p className="text-second font-semibold text-encre-2">Votre poste voisin, {voisin.entreprise}</p>
        <p className="mt-0.5 line-clamp-2 text-courant leading-snug font-semibold">{voisin.designation}</p>
        <p className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-second text-encre-2">
          <span>
            Prix posé <b className="font-bold text-encre tabular-nums">{deux(voisin.prix)} CHF le m²</b>
          </span>
          <button type="button" onClick={onAutreVoisin} className={LIEN_GRIS}>
            Autre poste voisin
          </button>
        </p>
      </div>
      )}

      {!c ? (
        // Le voisin n'est pas encore relié : la question, une seule fois.
        <div className="mt-3">
          <p className="text-courant font-bold">Ce poste de votre bibliothèque utilise quel matériel ?</p>
          <p className="mt-0.5 text-second text-encre-2">À dire une seule fois : {NOM_APPLICATION} le retient pour les prochains devis.</p>
          <div className="mt-3 flex flex-col gap-1">
            <Bouton taille="compacte" large icone={Search} onClick={onChoisirMaterielVoisin}>
              Choisir son matériel
            </Bouton>
            <Bouton variante="discret" taille="compacte" large onClick={onNon}>
              Plus tard
            </Bouton>
          </div>
        </div>
      ) : verdict?.sorte === "refuse" ? (
        <Refus c={c} lienPoste={lienPoste} lienVoisin={lienVoisin!} raison={verdict.raison} onTaperPrix={onTaperPrix} onAutreVoisin={onAutreVoisin} />
      ) : (
        <>
          <Addition c={c} voisin={voisin} onAutreVoisin={onAutreVoisin} lienPoste={lienPoste} lienVoisin={lienVoisin!} />
          {verdict && <Confiance verdict={verdict} />}
          <div className="mt-3.5 flex gap-2">
            <Bouton taille="compacte" className="flex-1" onClick={() => onPrendre(deux(c.propose))}>
              {`Prendre ${deux(c.propose)}`}
            </Bouton>
            <Bouton variante="secondaire" taille="compacte" className="flex-1 bg-carte! hover:bg-filet!" onClick={onNon}>
              Non
            </Bouton>
          </div>
        </>
      )}
    </section>
  );
}

/**
 * Le calcul posé comme une addition sur un carnet : les signes dans leur colonne, les montants alignés à droite. Le prix posé du
 * voisin et le prix proposé sont à l'encre ; les deux prix d'achat en gris, avec le reçu : ils ne se confondent jamais avec un
 * prix du devis.
 */
function Addition({ c, voisin, onAutreVoisin, lienPoste, lienVoisin }: { c: Calcul; voisin: PosteBiblio; onAutreVoisin: () => void; lienPoste: Lien; lienVoisin: Lien }) {
  const fois = (k: number) => (k !== 1 ? `${k} × ` : "");
  const ligneAchat = (signe: string, titre: string, a: ArticleMaquette, k: number, montant: number, lu?: string) => {
    const p = prixRetenu(a);
    return (
      <>
        <dt className="col-start-1 row-span-2 pt-px text-bouton font-bold text-encre-2" aria-hidden>
          {signe}
        </dt>
        <dd className="col-start-2 min-w-0">
          <span className="sr-only">{signe === "−" ? "moins " : "plus "}</span>
          <span className="font-semibold">{titre}</span>
          <span className="mt-0.5 flex items-start gap-1.5 text-second text-encre-2">
            <Recu className="mt-px" />
            <span className="min-w-0">
              {`${fois(k)}${a.court}, ${prixEnClair(p.prix)} payé le ${date(p.le)}`}
              {lu && k !== 1 ? ` (${lu})` : ""}
              {a.exemple ? " (exemple)" : ""}
            </span>
          </span>
        </dd>
        <dd className="col-start-3 text-right font-semibold text-encre-2 tabular-nums">{deux(montant)}</dd>
      </>
    );
  };
  return (
    <dl className="mt-3 grid grid-cols-[1.25rem_minmax(0,1fr)_auto] gap-x-2 gap-y-2.5 text-courant">
      <dt className="col-start-1" aria-hidden />
      <dd className="col-start-2 min-w-0">
        <span className="font-semibold">{`Votre poste voisin, ${voisin.entreprise}`}</span>
        <span className="mt-0.5 line-clamp-2 text-second text-encre-2">{voisin.designation}</span>
        <button type="button" onClick={onAutreVoisin} className={cn(LIEN_GRIS, "text-second")}>
          Autre poste voisin
        </button>
      </dd>
      <dd className="col-start-3 text-right font-bold tabular-nums">
        {deux(c.pv)}
        <span className="mt-0.5 block text-second font-semibold text-encre-2">prix posé</span>
      </dd>
      {ligneAchat("−", "Son matériel", c.A, lienVoisin.parUnite, c.a)}
      {ligneAchat("+", "Le matériel de ce poste", c.N, lienPoste.parUnite, c.n, lienPoste.lu)}
      {/* Le trait de l'addition, puis le résultat. */}
      <div aria-hidden className="col-span-3 h-0.5 rounded-full bg-encre" />
      <dt className="col-start-1 text-bouton font-bold" aria-hidden>
        =
      </dt>
      <dd className="col-start-2 min-w-0 font-bold">
        Prix proposé
        {Math.abs(c.brut - c.propose) > 0.001 && <span className="block text-second font-normal text-encre-2">{`${deux(c.brut)}, arrondi aux 5 centimes`}</span>}
      </dd>
      <dd className="col-start-3 text-right">
        <span className="block text-[26px] leading-none font-extrabold tracking-[-0.01em] tabular-nums">{deux(c.propose)}</span>
        <span className="mt-1 block text-second font-semibold text-encre-2">CHF le m²</span>
      </dd>
    </dl>
  );
}

/** La confiance en mots : « Proche » (rien à redire) ou « À vérifier » et sa raison en une phrase ; les autres points repliés. */
function Confiance({ verdict }: { verdict: Exclude<Verdict, { sorte: "refuse" }> }) {
  const [tout, setTout] = useState(false);
  const autres = verdict.sorte === "verifier" ? verdict.autres : [];
  return (
    <div className={cn("mt-3.5 rounded-[14px] px-3.5 py-2.5", verdict.sorte === "proche" ? "bg-action-douce" : "bg-presse-fond")}>
      <p className="text-second">
        {verdict.sorte === "proche" ? (
          <Pastille ton="action" icone={Check} className="bg-carte py-0.5">
            Proche
          </Pastille>
        ) : (
          <Pastille ton="presse" icone={Eye} className="bg-carte py-0.5">
            À vérifier
          </Pastille>
        )}
        <span className={cn("mt-1.5 block font-semibold", verdict.sorte === "proche" ? "text-action-texte" : "text-presse")}>{verdict.raison}</span>
      </p>
      {autres.length > 0 &&
        (tout ? (
          <ul className="mt-2 list-disc space-y-1 pl-5 text-second text-presse">
            {autres.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        ) : (
          <button type="button" aria-expanded={false} onClick={() => setTout(true)} className="-mb-2 inline-flex min-h-11 items-center text-second font-bold text-presse underline underline-offset-4">
            {autres.length === 1 ? "Voir l'autre point" : `Voir les ${autres.length} autres points`}
          </button>
        ))}
    </div>
  );
}

/** Erigo ne propose rien : pourquoi en une phrase, ce qu'il a comparé, et deux sorties (taper son prix, un autre voisin). */
function Refus({
  c,
  lienPoste,
  lienVoisin,
  raison,
  onTaperPrix,
  onAutreVoisin,
}: {
  c: Calcul;
  lienPoste: Lien;
  lienVoisin: Lien;
  raison: string;
  onTaperPrix: () => void;
  onAutreVoisin: () => void;
}) {
  const ligne = (titre: string, a: ArticleMaquette, k: number) => {
    const p = prixRetenu(a);
    return (
      <li className="flex items-start gap-1.5">
        <Recu className="mt-px" />
        <span>
          {`${titre} : ${k !== 1 ? `${k} × ` : ""}${a.court}, ${prixEnClair(p.prix)} payé le ${date(p.le)}`}
          {p.rabais !== null && <b className="font-bold text-encre">{`, rabais ${p.rabais} %`}</b>}
        </span>
      </li>
    );
  };
  return (
    <div className="mt-3">
      <p className="flex items-start gap-2 text-courant font-bold">
        <CircleSlash aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
        Pas de prix proposé
      </p>
      <p className="mt-1 text-courant">{raison}</p>
      <ul className="mt-2 space-y-1 text-second text-encre-2">
        {ligne("Son matériel", c.A, lienVoisin.parUnite)}
        {ligne("Le matériel de ce poste", c.N, lienPoste.parUnite)}
      </ul>
      <div className="mt-3.5 flex flex-col gap-1">
        <Bouton taille="compacte" large onClick={onTaperPrix}>
          Taper mon prix
        </Bouton>
        <Bouton variante="discret" taille="compacte" large onClick={onAutreVoisin}>
          Essayer un autre poste voisin
        </Bouton>
      </div>
    </div>
  );
}

// ——— Les feuilles ———

/**
 * La feuille de recherche dans les prix d'achat payés, préremplie avec les mots du poste ; des lignes comme celles de /prix-achat,
 * un appui choisit. quantite : ce que dit la désignation (« 1 plaque par face ») ; la feuille demande alors, après le choix,
 * combien il en faut pour une unité du poste, 1 par défaut.
 */
export function FeuilleMateriel({
  ouvert,
  onFermer,
  titre,
  intro,
  depart,
  quantite,
  choisiAuDepart = null,
  onChoisir,
}: {
  ouvert: boolean;
  onFermer: () => void;
  titre: string;
  intro: string;
  depart: string;
  quantite: { texte: string; nombre: number; pour: string } | null;
  choisiAuDepart?: string | null;
  onChoisir: (a: ArticleMaquette, parUnite: number) => void;
}) {
  const [q, setQ] = useState(depart);
  const [choisi, setChoisi] = useState<ArticleMaquette | null>(choisiAuDepart ? article(choisiAuDepart) : null);
  const [nombre, setNombre] = useState(1);
  // Montée à chaque ouverture (le parent ne la pose qu'ouverte) : la recherche repart des mots du poste, la quantité de 1.
  const trouves = chercher(q);

  if (choisi && quantite) {
    return (
      <Panneau
        ouvert={ouvert}
        onFermer={onFermer}
        titre="Combien en faut-il ?"
        pied={
          <Bouton large onClick={() => onChoisir(choisi, nombre)}>
            {`Retenir : ${nombre} par m²`}
          </Bouton>
        }
      >
        <div className="flex flex-col gap-4">
          <p className="mx-1 text-courant">{`Pour 1 m² de « ${quantite.pour} », combien de m² de ce matériel ?`}</p>
          <p className="flex items-start gap-1.5 rounded-[14px] bg-carte-2 px-3.5 py-2.5 text-second text-encre-2">
            <Recu className="mt-px" />
            <span>
              <b className="font-bold text-encre">{choisi.court}</b>, {`${prixEnClair(choisi.prix[0].prix)} CHF le m², payé le ${date(choisi.prix[0].le)}`}
            </span>
          </p>
          <div className="flex items-center justify-center gap-5" role="group" aria-label="Nombre par m²">
            <button
              type="button"
              aria-label="Un de moins"
              disabled={nombre <= 1}
              onClick={() => setNombre((n) => Math.max(1, n - 1))}
              className="grid size-14 place-items-center rounded-full bg-carte-2 text-encre hover:bg-filet disabled:opacity-45"
            >
              <Minus aria-hidden className="size-6 stroke-[2.4]" />
            </button>
            <output aria-live="polite" className="min-w-16 text-center text-[44px] leading-none font-extrabold tabular-nums">
              {nombre}
            </output>
            <button
              type="button"
              aria-label="Un de plus"
              onClick={() => setNombre((n) => Math.min(9, n + 1))}
              className="grid size-14 place-items-center rounded-full bg-carte-2 text-encre hover:bg-filet"
            >
              <Plus aria-hidden className="size-6 stroke-[2.4]" />
            </button>
          </div>
          {/* Ce que dit la désignation, en suggestion d'un appui : jamais posé d'office. */}
          {nombre !== quantite.nombre && (
            <button
              type="button"
              onClick={() => setNombre(quantite.nombre)}
              className="mx-auto inline-flex min-h-12 items-center gap-2 rounded-full px-4 text-courant font-semibold text-action-texte shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2"
            >
              {`La désignation dit « ${quantite.texte} » : ${quantite.nombre}`}
            </button>
          )}
          <p className="text-center text-second text-encre-2">Le plus souvent 1. Une cloison avec une plaque de chaque côté en compte 2.</p>
        </div>
      </Panneau>
    );
  }

  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre={titre} intro={intro}>
      <div className="flex flex-col gap-3">
        <ChampRecherche label="Chercher dans les prix d'achat payés" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Désignation, épaisseur" className="shadow-[inset_0_0_0_1.5px_var(--filet-fort)]" />
        {trouves.length > 0 ? (
          <div>
            <p className="mx-1 mb-1 text-second font-semibold text-encre-2">{trouves.length === 1 ? "1 prix payé" : `${trouves.length} prix payés`}</p>
            <ul className="overflow-hidden rounded-tuile bg-carte shadow-[inset_0_0_0_1.5px_var(--filet)]">
              {trouves.map((a) => (
                <li key={a.id} className="border-t border-filet first:border-t-0">
                  <button
                    type="button"
                    onClick={() => (quantite ? setChoisi(a) : onChoisir(a, 1))}
                    className="flex min-h-15 w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-carte-2"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-courant leading-snug font-semibold">{a.designation}</span>
                      <span className="mt-0.5 line-clamp-2 text-second text-encre-2 [overflow-wrap:anywhere]">{a.complement}</span>
                      <span className="block text-second text-encre-2">{`${a.fournisseur}, payé le ${date(a.prix[0].le)}`}</span>
                    </span>
                    <span className="shrink-0 text-right text-courant font-bold tabular-nums">
                      {prixEnClair(a.prix[0].prix)}
                      <span className="mt-0.5 block text-second font-semibold text-encre-2">CHF le m²</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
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
    </Panneau>
  );
}

/** Choisir un autre poste voisin dans la bibliothèque de l'entreprise : prix posés, le pris coché. */
function FeuilleVoisins({
  ouvert,
  onFermer,
  ids,
  pris,
  liens,
  onChoisir,
}: {
  ouvert: boolean;
  onFermer: () => void;
  ids: string[];
  pris: string | null;
  liens: Record<string, Lien>;
  onChoisir: (id: string) => void;
}) {
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre="Choisir le poste voisin" intro="Un poste de votre bibliothèque qui ressemble à celui-ci. Son prix posé sert de départ au calcul.">
      <ul role="radiogroup" aria-label="Postes voisins" className="overflow-hidden rounded-tuile bg-carte shadow-[inset_0_0_0_1.5px_var(--filet)]">
        {ids.map((id) => {
          const v = posteBiblio(id);
          const choisi = id === pris;
          return (
            <li key={id} className="border-t border-filet first:border-t-0">
              <button type="button" role="radio" aria-checked={choisi} onClick={() => onChoisir(id)} className="flex min-h-15 w-full items-start gap-3 px-4 py-3 text-left hover:bg-carte-2">
                <span aria-hidden className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full", choisi ? "bg-action text-sur-action" : "shadow-[inset_0_0_0_2px_var(--filet-fort)]")}>
                  {choisi && <Check className="size-4 stroke-[3]" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-3 text-courant leading-snug font-semibold">{v.designation}</span>
                  <span className="mt-0.5 block text-second text-encre-2">{liens[id] ? `Matériel retenu : ${article(liens[id].article).court}` : "Matériel pas encore dit"}</span>
                </span>
                <span className="shrink-0 text-right text-courant font-bold tabular-nums">
                  {deux(v.prix)}
                  <span className="mt-0.5 block text-second font-semibold text-encre-2">CHF le m²</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Panneau>
  );
}

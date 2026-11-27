"use client";

import { Calculator, Check, CircleAlert, CircleSlash, Eye, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cleDeCalcul, type OrigineQuantite, type PosteVoisinVu, type QuantiteDemandee } from "@/achats/aide-poste";
import type { ArticleVu, LienVu } from "@/achats/poste-materiel";
import { annulerRetenir, proposerUnPrix, retenirLeMateriel, type ReponseProposition } from "@/achats/poste-materiel-actions";
import { quantiteLue, uniteDite, type ArticleAchat, type Proposition as Calcul } from "@/achats/poste-sans-prix";
import { prixEnClair } from "@/achats/prix-achat";
import { formatAmount } from "@/estimates/numbers";
import { shortDate } from "@/lib/format";
import { NOM_APPLICATION } from "@/brand/nom";
import { Bouton } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import { useMessage } from "@/kit/message";
import { Pastille } from "@/kit/pastille";
import { FeuilleMateriel, type Suggestion } from "./feuille-materiel";
import { FeuilleVoisins, MaterielDuVoisin } from "./feuille-voisins";
import { coupe, fois, LIEN_GRIS, quantiteParUnite, Recu } from "./pieces";

// « Proposer un prix » (étape 3 de l'aide) : le poste voisin de la bibliothèque (le plus proche selon la règle stricte, ou
// celui que le patron choisit dans une liste rangée par ressemblance), son matériel (le lien confirmé une fois ; demandé s'il
// n'y en a pas), la quantité de matériel du poste (vue, changeable), le calcul posé comme une addition, la confiance en mots,
// puis « Prendre » ou « Non ». Seul « Prendre » met un prix dans la case, par onPrendre (comme une frappe), et seulement un
// résultat calculé pour la saisie d'aujourd'hui (cleDeCalcul).
// Lectures : proposerUnPrix à l'ouverture, puis un court instant après la dernière frappe ou à chaque changement de voisin, de
// matériel ou de quantité (2 lectures légères, 1 sans voisin relié) ; « Retenir » : une écriture (poste_materiel_lier), puis
// proposerUnPrix. Un échec se dit là où le geste a été fait (la feuille ouverte, ou la carte du calcul), jamais derrière.

type Nouveau = { article: ArticleVu; quantite: QuantiteDemandee };

const deux = (n: number) => n.toFixed(2);
/** Le court instant après la dernière frappe avant de relancer le calcul : pas une lecture par lettre. */
const PAUSE_MS = 600;

/** Le nom d'un article et le début de son complément, qui porte souvent l'épaisseur (« OSB-3 …, S/FORMALDEHIDE 25MM … »). */
function avecCotes(designation: string | null, complement: string | null) {
  const c = (complement ?? "").split(/\s*\|\s*/)[0].trim();
  return `${designation ?? "un article"}${c ? `, ${c}` : ""}`;
}

/** « le m² », « la pièce », « l'heure » : comme le libellé du prix du devis. */
function uniteDuPrix(u: string): string {
  const clair = u.trim().replace(/^m2$/i, "m²").replace(/^m3$/i, "m³");
  if (!clair) return "";
  const dites: Record<string, string> = { pce: "la pièce", pièce: "la pièce", pc: "la pièce", h: "l'heure", heure: "l'heure", forfait: "le forfait", jour: "le jour", j: "le jour" };
  return dites[clair.toLowerCase()] ?? `le ${clair}`;
}

export function PropositionDePrix({
  companyId,
  entreprise,
  poste,
  nouveau,
  articles,
  aujourdhui,
  onPrendre,
  onNon,
  onTaperPrix,
  onQuantite,
  onPrixDuCalcul,
  accueil,
}: {
  companyId: string;
  entreprise?: string;
  poste: { designation: string; unite: string };
  nouveau: Nouveau;
  articles: readonly ArticleVu[];
  aujourdhui: string;
  onPrendre: (prix: string, origine?: string | null) => void;
  onNon: () => void;
  onTaperPrix: () => void;
  /** La quantité de matériel de ce poste, dite par le patron (« Changer la quantité », « Dire la quantité »). */
  onQuantite: (n: number) => void;
  /** Le prix d'achat et la quantité que prend le calcul montré (null sans calcul) : la ligne « Pour ce poste » les reprend. */
  onPrixDuCalcul?: (p: { prix: number; quantite: number } | null) => void;
  /** Le nom du panneau qui accueille le message et son « Annuler » (règle 6 du message), sinon il resterait derrière. */
  accueil?: string;
}) {
  const montrer = useMessage();
  const [voisinId, setVoisinId] = useState<string | null>(null);
  const [tour, setTour] = useState(0);
  const [reponse, setReponse] = useState<ReponseProposition | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [erreurGeste, setErreurGeste] = useState<string | null>(null);
  const [feuille, setFeuille] = useState<null | "voisin" | "voisins" | "quantite">(null);
  const [enCours, setEnCours] = useState(false);
  const parUnite = `CHF ${uniteDuPrix(poste.unite)}`;
  const demande = { companyId, designation: poste.designation, unite: poste.unite, k: nouveau.article.k, quantite: nouveau.quantite, voisinId };
  const cle = cleDeCalcul(demande);
  const premier = useRef(true);
  const resultatRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let vivant = true;
    // La première demande part tout de suite ; les suivantes attendent la fin de la frappe.
    const delai = premier.current ? 0 : PAUSE_MS;
    premier.current = false;
    const t = setTimeout(() => {
      void proposerUnPrix({ companyId: demande.companyId, designation: demande.designation, unite: demande.unite, nouveau: { k: demande.k, quantite: demande.quantite }, voisinId: demande.voisinId })
        .catch(() => ({ error: "Pas de réseau : le calcul ne se fait pas. Vous pouvez taper votre prix." }))
        .then((r) => {
          if (!vivant) return;
          if ("error" in r) {
            setErreur(r.error);
            setReponse(null);
          } else {
            setErreur(null);
            setReponse(r);
          }
        });
    }, delai);
    return () => {
      vivant = false;
      clearTimeout(t);
    };
    // cle porte tout ce dont le calcul dépend ; tour relance après « Retenir ».
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cle, tour]);

  // Le résultat arrivé est amené à la vue (au téléphone, il tombait sous la barre du bas), mais seulement après un appui
  // (« Proposer un prix », un voisin, « Retenir », une quantité) : jamais après une pause de frappe, ni pendant qu'un champ
  // du panneau a le curseur (la désignation qu'on tape ne sort pas de la vue).
  const amener = useRef(true);
  const cleVue = reponse ? `${reponse.cle}|${reponse.etat.sorte}` : null;
  useEffect(() => {
    if (!cleVue || !amener.current) return;
    amener.current = false;
    const actif = document.activeElement;
    if (actif instanceof HTMLInputElement || actif instanceof HTMLTextAreaElement) return;
    resultatRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [cleVue]);

  const etat = reponse?.etat ?? null;
  const prixUtilise = etat?.sorte === "calcul" && etat.proposition.propose ? etat.proposition.prixN.prix : null;
  const quantiteUtilisee = etat?.sorte === "calcul" ? etat.quantite : null;
  useEffect(() => {
    onPrixDuCalcul?.(prixUtilise !== null && quantiteUtilisee !== null ? { prix: prixUtilise, quantite: quantiteUtilisee } : null);
    return () => onPrixDuCalcul?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prixUtilise, quantiteUtilisee]);
  // Un résultat calculé pour une autre saisie (une lettre tapée depuis) ne se prend jamais.
  const perime = reponse !== null && reponse.cle !== cle;
  const voisin = etat && etat.sorte !== "sans_voisin" ? (reponse!.liste.find((p) => p.id === etat.voisin) ?? null) : null;

  async function retenir(k: ArticleVu["k"], quantite: number) {
    if (!voisin) return;
    setEnCours(true);
    setErreurGeste(null);
    const r = await retenirLeMateriel({ posteId: voisin.id, k, quantite }).catch(() => ({ error: "Pas de réseau : rien n'est retenu. Réessayez." }));
    setEnCours(false);
    if ("error" in r) return setErreurGeste(r.error);
    setFeuille(null);
    amener.current = true;
    setTour((t) => t + 1);
    const posteId = voisin.id;
    const annulation = r.annulation;
    montrer(
      r.message,
      annulation
        ? {
            // Une annulation refusée se dit ici, dans le panneau ouvert (le message commun d'échec, sans action, resterait
            // derrière) : rien n'est rendu au message, qui ne dit donc rien de plus.
            annuler: async () => {
              const a2 = await annulerRetenir({ posteId, lienId: r.lienId, annulation }).catch(() => ({ error: "pas de réseau, réessayez." }));
              if (a2.error) setErreurGeste(`Annulation impossible : ${a2.error}`);
              amener.current = true;
              setTour((t) => t + 1);
            },
            accueil,
          }
        : undefined,
    );
  }

  const choisirVoisin = (id: string) => {
    amener.current = true;
    setFeuille(null);
    setVoisinId(id);
  };

  /** Les quantités à reprendre d'un appui pour le matériel de ce poste : celle du voisin (même sorte de matériel) d'abord. */
  const suggestionsDuPoste: Suggestion[] = voisin?.lien ? [{ texte: "Comme votre poste voisin", nombre: voisin.lien.quantite, uniteArticle: voisin.lien.unite }] : [];
  const quantiteActuelle = etat?.sorte === "calcul" ? etat.quantite : nouveau.quantite.nombre;

  return (
    <section aria-label="Prix tiré d'un poste voisin" aria-busy={!reponse && !erreur} className="scroll-mb-4 rounded-tuile bg-carte-2 px-4 pt-3 pb-4">
      <h3 className="flex items-center gap-2 text-second font-bold text-encre-2">
        <Calculator aria-hidden className="size-4 stroke-2" />
        Prix tiré d&apos;un poste voisin
      </h3>

      <div>
        {erreurGeste && feuille === null && <ErreurGeste texte={erreurGeste} />}
        {erreur ? (
          <div className="mt-2.5">
            <ErreurGeste texte={erreur} />
            <SortiesSansCalcul onTaperPrix={onTaperPrix} onNon={onNon} />
          </div>
        ) : !etat ? (
          <p className="mt-2.5 text-second text-encre-2" role="status">
            Recherche du poste voisin dans votre bibliothèque…
          </p>
        ) : etat.sorte === "sans_voisin" ? (
          <SansVoisin liste={reponse!.liste} parUnite={parUnite} onChoisir={choisirVoisin} onTous={() => setFeuille("voisins")} onTaperPrix={onTaperPrix} />
        ) : (
          <>
            {voisin && etat.sorte !== "calcul" && <CarteVoisin voisin={voisin} entreprise={entreprise} parUnite={parUnite} onAutre={() => setFeuille("voisins")} />}
            {etat.sorte === "a_relier" && <QuestionMateriel onChoisir={() => setFeuille("voisin")} onPlusTard={onNon} />}
            {etat.sorte === "a_confirmer" && voisin && (
              <AConfirmer lien={etat.lien} enCours={enCours} onGarder={() => void retenir(etat.lien.k, etat.lien.quantite)} onChoisir={() => setFeuille("voisin")} onPlusTard={onNon} />
            )}
            {etat.sorte === "sans_prix" && <SansPrix lien={etat.lien} onChoisir={() => setFeuille("voisin")} onTaperPrix={onTaperPrix} />}
            {etat.sorte === "quantite_a_dire" && <QuantiteADire article={nouveau.article} unitePoste={poste.unite} onDire={() => setFeuille("quantite")} onTaperPrix={onTaperPrix} />}
            {etat.sorte === "calcul" && voisin && (
              <LeCalcul
                calcul={etat.proposition}
                quantite={etat.quantite}
                origine={etat.origine}
                designationPoste={poste.designation}
                unitePoste={poste.unite}
                voisin={voisin}
                entreprise={entreprise}
                parUnite={parUnite}
                aujourdhui={aujourdhui}
                perime={perime}
                onAutre={() => setFeuille("voisins")}
                onChangerQuantite={() => setFeuille("quantite")}
                onPrendre={onPrendre}
                onNon={onNon}
                onTaperPrix={onTaperPrix}
              />
            )}
          </>
        )}
      </div>
      {/* Le bas du résultat (« Prendre », « Taper mon prix ») : c'est lui qu'on amène à la vue, au-dessus de la barre du bas. */}
      <div ref={resultatRef} aria-hidden className="h-px scroll-mb-3" />

      {voisin && (
        <FeuilleMateriel
          ouvert={feuille === "voisin"}
          onFermer={() => {
            setFeuille(null);
            setErreurGeste(null);
          }}
          titre="Le matériel de votre poste"
          intro={`Ce poste de votre bibliothèque utilise quel matériel ? ${NOM_APPLICATION} le retient pour la prochaine fois. Votre prix posé ne change pas.`}
          poste={{ designation: voisin.designation, unite: voisin.unite }}
          articles={articles}
          aujourdhui={aujourdhui}
          enCours={enCours}
          erreur={erreurGeste}
          // Le matériel du voisin n'a jamais été acheté : d'autres sorties que « Laisser ».
          sorties={[
            { texte: "Autre poste voisin", faire: () => setFeuille("voisins") },
            {
              texte: "Taper mon prix",
              faire: () => {
                setFeuille(null);
                onTaperPrix();
              },
            },
          ]}
          onChoisir={(a, q) => void retenir(a.k, q)}
        />
      )}
      <FeuilleMateriel
        ouvert={feuille === "quantite"}
        onFermer={() => setFeuille(null)}
        titre="Combien en faut-il ?"
        intro=""
        poste={{ designation: poste.designation, unite: poste.unite || null }}
        articles={articles}
        aujourdhui={aujourdhui}
        libelleRetenir="Prendre cette quantité"
        suggestions={suggestionsDuPoste}
        articleDeDepart={nouveau.article}
        quantiteDeDepart={quantiteActuelle}
        onChoisir={(_, q) => {
          setFeuille(null);
          amener.current = true;
          onQuantite(q);
        }}
      />
      {reponse && (
        <FeuilleVoisins
          ouvert={feuille === "voisins"}
          onFermer={() => setFeuille(null)}
          liste={reponse.liste}
          pris={voisin?.id ?? null}
          parUnite={parUnite}
          onChoisir={choisirVoisin}
        />
      )}
    </section>
  );
}

function ErreurGeste({ texte }: { texte: string }) {
  return (
    <p role="alert" className="mt-2.5 flex items-start gap-1.5 rounded-[14px] bg-carte px-3.5 py-2.5 text-second font-semibold text-erreur">
      <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
      {texte}
    </p>
  );
}

function CarteVoisin({ voisin, entreprise, parUnite, onAutre }: { voisin: PosteVoisinVu; entreprise?: string; parUnite: string; onAutre: () => void }) {
  return (
    <div className="mt-2.5 rounded-[14px] bg-carte px-3.5 pt-2.5 pb-1.5">
      <p className="text-second font-semibold text-encre-2">{entreprise ? `Votre poste voisin, ${entreprise}` : "Votre poste voisin"}</p>
      <p className="mt-0.5 line-clamp-2 text-courant leading-snug font-semibold">{voisin.designation}</p>
      <p className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-second text-encre-2">
        <span>
          Prix posé <b className="font-bold text-encre tabular-nums">{`${formatAmount(voisin.prix)} ${parUnite}`}</b>
        </span>
        <button type="button" onClick={onAutre} className={LIEN_GRIS}>
          Autre poste voisin
        </button>
      </p>
    </div>
  );
}

/**
 * Aucun voisin trouvé tout seul (la règle reste stricte) : les trois postes de même unité qui ressemblent le plus, d'un appui ;
 * « Voir tous mes postes » ouvre la liste entière, rangée de la même façon. C'est toujours le patron qui choisit.
 */
function SansVoisin({ liste, parUnite, onChoisir, onTous, onTaperPrix }: { liste: readonly PosteVoisinVu[]; parUnite: string; onChoisir: (id: string) => void; onTous: () => void; onTaperPrix: () => void }) {
  // D'un appui, seulement des postes du même ouvrage (même matière, pas un contre-lattage pour un lattage) : trois au plus,
  // moins s'il y en a moins ; les autres restent dans « Voir tous mes postes ».
  const premiers = liste.filter((p) => p.memeOuvrage).slice(0, 3);
  return (
    <div className="mt-2.5">
      <p className="text-courant">
        {premiers.length > 0
          ? "Aucun poste de votre bibliothèque n'est sûrement le même ouvrage. Choisissez-en un qui ressemble :"
          : "Aucun poste de votre bibliothèque n'est du même ouvrage. Vous pouvez en choisir un parmi tous vos postes, ou taper votre prix."}
      </p>
      {premiers.length > 0 && (
        <ul className="mt-2.5 overflow-hidden rounded-[14px] bg-carte shadow-[inset_0_0_0_1.5px_var(--filet)]">
          {premiers.map((p) => (
            <li key={p.id} className="border-t border-filet first:border-t-0">
              <button type="button" onClick={() => onChoisir(p.id)} className="flex min-h-15 w-full items-start gap-3 px-3.5 py-2.5 text-left hover:bg-carte-2">
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-courant leading-snug font-semibold">{p.designation}</span>
                  {p.cote && <span className="mt-0.5 block text-second font-semibold text-encre">{p.cote}</span>}
                  <MaterielDuVoisin voisin={p} />
                </span>
                <span className="shrink-0 text-right text-courant font-bold tabular-nums">
                  {formatAmount(p.prix)}
                  <span className="mt-0.5 block text-second font-semibold text-encre-2">{parUnite}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-col gap-1">
        {liste.length > premiers.length && (
          <Bouton taille="compacte" large variante="secondaire" className="bg-carte! hover:bg-filet!" onClick={onTous}>
            {`Voir tous mes postes (${liste.length})`}
          </Bouton>
        )}
        <Bouton taille="compacte" large variante={premiers.length > 0 ? "discret" : undefined} onClick={onTaperPrix}>
          Taper mon prix
        </Bouton>
      </div>
    </div>
  );
}

function QuestionMateriel({ onChoisir, onPlusTard }: { onChoisir: () => void; onPlusTard: () => void }) {
  return (
    <div className="mt-3">
      <p className="text-courant font-bold">Ce poste de votre bibliothèque utilise quel matériel ?</p>
      <p className="mt-0.5 text-second text-encre-2">À dire une seule fois : {NOM_APPLICATION} le retient pour les prochains devis.</p>
      <div className="mt-3 flex flex-col gap-1">
        <Bouton taille="compacte" large icone={Search} onClick={onChoisir}>
          Choisir son matériel
        </Bouton>
        <Bouton variante="discret" taille="compacte" large onClick={onPlusTard}>
          Plus tard
        </Bouton>
      </div>
    </div>
  );
}

function AConfirmer({ lien, enCours, onGarder, onChoisir, onPlusTard }: { lien: LienVu; enCours: boolean; onGarder: () => void; onChoisir: () => void; onPlusTard: () => void }) {
  return (
    <div className="mt-3">
      <p className="text-courant font-bold">Ce poste a changé depuis que vous avez dit son matériel.</p>
      <p className="mt-0.5 text-second text-encre-2">
        {`Il était « ${coupe(lien.designationConfirmee, 120)} ». Utilise-t-il toujours ${fois(lien.quantite)}« ${lien.article.designation ?? "cet article"} » ?`}
      </p>
      <div className="mt-3 flex flex-col gap-1">
        <Bouton taille="compacte" large icone={Check} enCours={enCours} onClick={onGarder}>
          Oui, toujours le même
        </Bouton>
        <Bouton variante="secondaire" taille="compacte" large className="bg-carte! hover:bg-filet!" disabled={enCours} onClick={onChoisir}>
          Choisir son matériel
        </Bouton>
        <Bouton variante="discret" taille="compacte" large disabled={enCours} onClick={onPlusTard}>
          Plus tard
        </Bouton>
      </div>
    </div>
  );
}

function SansPrix({ lien, onChoisir, onTaperPrix }: { lien: LienVu; onChoisir: () => void; onTaperPrix: () => void }) {
  return (
    <div className="mt-3">
      <p className="flex items-start gap-2 text-courant font-bold">
        <CircleSlash aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
        Pas de prix proposé
      </p>
      <p className="mt-1 text-courant">
        {`Le matériel de votre poste voisin (« ${lien.article.designation ?? "son article"} ») n'a plus de prix payé : la facture a été retirée, ou il n'y a que des offres.`}
      </p>
      <div className="mt-3.5 flex flex-col gap-1">
        <Bouton taille="compacte" large onClick={onTaperPrix}>
          Taper mon prix
        </Bouton>
        <Bouton variante="discret" taille="compacte" large onClick={onChoisir}>
          Choisir un autre matériel pour ce voisin
        </Bouton>
      </div>
    </div>
  );
}

/** L'article de ce poste ne se compte pas dans l'unité du poste, et rien ne dit combien il en faut : on le demande. */
function QuantiteADire({ article, unitePoste, onDire, onTaperPrix }: { article: ArticleVu; unitePoste: string; onDire: () => void; onTaperPrix: () => void }) {
  return (
    <div className="mt-3">
      <p className="text-courant font-bold">{`Combien de ${uniteDite(article.unite, true)} de ce matériel pour 1 ${uniteDite(unitePoste)} de ce poste ?`}</p>
      <p className="mt-0.5 text-second text-encre-2">Le matériel ne se compte pas dans l&apos;unité du poste : la quantité ne se devine pas.</p>
      <div className="mt-3 flex flex-col gap-1">
        <Bouton taille="compacte" large onClick={onDire}>
          Dire la quantité
        </Bouton>
        <Bouton variante="discret" taille="compacte" large onClick={onTaperPrix}>
          Taper mon prix
        </Bouton>
      </div>
    </div>
  );
}

function SortiesSansCalcul({ onTaperPrix, onNon }: { onTaperPrix: () => void; onNon: () => void }) {
  return (
    <div className="mt-3 flex flex-col gap-1">
      <Bouton taille="compacte" large onClick={onTaperPrix}>
        Taper mon prix
      </Bouton>
      <Bouton variante="discret" taille="compacte" large onClick={onNon}>
        Fermer
      </Bouton>
    </div>
  );
}

const ORIGINES: Record<OrigineQuantite, string> = { vous: "la vôtre", voisin: "comme votre poste voisin", designation: "lue dans la désignation", defaut: "1 par défaut" };

/** Le calcul posé, ou le refus qui dit pourquoi. */
function LeCalcul({
  calcul,
  quantite,
  origine,
  designationPoste,
  unitePoste,
  voisin,
  entreprise,
  parUnite,
  aujourdhui,
  perime,
  onAutre,
  onChangerQuantite,
  onPrendre,
  onNon,
  onTaperPrix,
}: {
  calcul: Calcul;
  quantite: number;
  origine: OrigineQuantite;
  designationPoste: string;
  unitePoste: string;
  voisin: PosteVoisinVu;
  entreprise?: string;
  parUnite: string;
  aujourdhui: string;
  perime: boolean;
  onAutre: () => void;
  onChangerQuantite: () => void;
  onPrendre: (prix: string, origine?: string | null) => void;
  onNon: () => void;
  onTaperPrix: () => void;
}) {
  const le = (iso: string | null) => (iso ? shortDate(iso, aujourdhui) : null);
  const lu = quantiteLue(designationPoste);
  const quantiteDite = (
    <span className="mt-0.5 flex flex-wrap items-center gap-x-3 text-second text-encre-2">
      <span>{`Quantité : ${quantiteParUnite(quantite, calcul.propose ? calcul.nouveau.article.unite : (calcul.materiel?.article.unite ?? null), unitePoste)} (${origine === "designation" && lu ? `la désignation dit « ${lu.texte} »` : ORIGINES[origine]})`}</span>
      <button type="button" onClick={onChangerQuantite} className={LIEN_GRIS}>
        Changer la quantité
      </button>
    </span>
  );
  if (!calcul.propose) {
    return (
      <>
        <CarteVoisin voisin={voisin} entreprise={entreprise} parUnite={parUnite} onAutre={onAutre} />
        <div className="mt-3">
          <p className="flex items-start gap-2 text-courant font-bold">
            <CircleSlash aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
            Pas de prix proposé
          </p>
          <p className="mt-1 text-courant">{calcul.raison}</p>
          <ul className="mt-2 space-y-1 text-second text-encre-2">
            {voisin.lien && (
              <li className="flex items-start gap-1.5">
                <Recu className="mt-px" />
                <span className="[overflow-wrap:anywhere]">{`Son matériel : ${fois(voisin.lien.quantite)}${avecCotes(voisin.lien.designation, voisin.lien.complement)}`}</span>
              </li>
            )}
            {calcul.materiel && (
              <li className="flex items-start gap-1.5">
                <Recu className="mt-px" />
                <span className="[overflow-wrap:anywhere]">{`Le matériel de ce poste : ${fois(calcul.materiel.facteur)}${avecCotes(calcul.materiel.article.designation, calcul.materiel.article.complement)}`}</span>
              </li>
            )}
          </ul>
          {quantiteDite}
          <div className="mt-3.5 flex flex-col gap-1">
            <Bouton taille="compacte" large onClick={onTaperPrix}>
              Taper mon prix
            </Bouton>
            <Bouton variante="discret" taille="compacte" large onClick={onAutre}>
              Essayer un autre poste voisin
            </Bouton>
          </div>
        </div>
      </>
    );
  }
  const prix = deux(calcul.prix);
  const second = calcul.avecDernier;
  const prixSecond = second ? deux(second.prix) : null;
  const ligneAchat =(signe: "−" | "+", titre: string, quantiteLigne: number, art: ArticleAchat, p: { prix: number; le: string | null }, montant: number, enPlus?: React.ReactNode) => (
    <>
      <dt className="col-start-1 row-span-2 pt-px text-bouton font-bold text-encre-2" aria-hidden>
        {signe}
      </dt>
      <dd className="col-start-2 min-w-0">
        <span className="sr-only">{signe === "−" ? "moins " : "plus "}</span>
        <span className="font-semibold">{titre}</span>
        <span className="mt-0.5 flex items-start gap-1.5 text-second text-encre-2">
          <Recu className="mt-px" />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {`${fois(quantiteLigne)}${art.designation ?? "article"}, calculé avec ${prixEnClair(p.prix)} ${art.monnaie}${p.le ? `, facture du ${le(p.le)}` : ""}`}
            {/* Le dernier prix payé plus haut : dit ici, sauf quand le second résultat le montre déjà (pas deux fois la même chose). */}
            {art.dernier_prix > p.prix + 1e-9 && !(signe === "+" && calcul.avecDernier) && (
              <b className="block font-semibold text-presse">{`Dernier prix payé : ${prixEnClair(art.dernier_prix)}${art.dernier_le ? ` (${le(art.dernier_le)})` : ""}`}</b>
            )}
          </span>
        </span>
        {enPlus}
      </dd>
      <dd className="col-start-3 text-right font-semibold text-encre-2 tabular-nums">{deux(montant)}</dd>
    </>
  );
  // L'arrondi aux 5 centimes se dit quand il change le montant au centime.
  const arrondiChange = Math.abs(Math.round(calcul.brut * 100) / 100 - calcul.prix) > 0.001;
  return (
    <div className={cn(perime && "opacity-60")}>
      <dl className="mt-3 grid grid-cols-[1.25rem_minmax(0,1fr)_auto] gap-x-2 gap-y-2.5 text-courant">
        <dt className="col-start-1" aria-hidden />
        <dd className="col-start-2 min-w-0">
          <span className="font-semibold">{entreprise ? `Votre poste voisin, ${entreprise}` : "Votre poste voisin"}</span>
          <span className="mt-0.5 line-clamp-2 text-second text-encre-2">{voisin.designation}</span>
          <button type="button" onClick={onAutre} className={cn(LIEN_GRIS, "text-second")}>
            Autre poste voisin
          </button>
        </dd>
        <dd className="col-start-3 text-right font-bold tabular-nums">
          {deux(Number(calcul.voisin.poste.unit_price))}
          <span className="mt-0.5 block text-second font-semibold text-encre-2">prix posé</span>
        </dd>
        {calcul.memeMateriel ? (
          <>
            <dt className="col-start-1" aria-hidden />
            <dd className="col-span-2 col-start-2 min-w-0 text-second text-encre-2">
              <span className="flex items-start gap-1.5">
                <Recu className="mt-px" />
                <span className="[overflow-wrap:anywhere]">{`Même matériel que ce poste de vos prix (${fois(calcul.nouveau.facteur)}${calcul.nouveau.article.designation ?? "article"}) : son prix posé.`}</span>
              </span>
              {quantiteDite}
            </dd>
          </>
        ) : (
          <>
            {ligneAchat("−", "Son matériel", calcul.ancien.facteur, calcul.ancien.article, calcul.prixA, calcul.a)}
            {ligneAchat("+", "Le matériel de ce poste", calcul.nouveau.facteur, calcul.nouveau.article, calcul.prixN, calcul.n, quantiteDite)}
          </>
        )}
        <div aria-hidden className="col-span-3 h-0.5 rounded-full bg-encre" />
        <dt className="col-start-1 text-bouton font-bold" aria-hidden>
          =
        </dt>
        <dd className="col-start-2 min-w-0 font-bold">
          Prix proposé
          {second && <span className="block text-second font-normal text-encre-2">{`avec ${prixEnClair(calcul.prixN.prix)} CHF${calcul.prixN.le ? `, facture du ${le(calcul.prixN.le)}` : ""}`}</span>}
          {arrondiChange && <span className="block text-second font-normal text-encre-2">{`${deux(calcul.brut)}, arrondi aux 5 centimes`}</span>}
        </dd>
        <dd className="col-start-3 text-right">
          <span className="block text-[26px] leading-none font-extrabold tracking-[-0.01em] tabular-nums">{prix}</span>
          <span className="mt-1 block text-second font-semibold text-encre-2">{parUnite}</span>
        </dd>
        {/* Le second résultat (décision du patron, 27.11.2026) : le même calcul avec le dernier prix payé du matériel du poste. */}
        {second && (
          <>
            <dt className="col-start-1 text-bouton font-bold" aria-hidden>
              =
            </dt>
            <dd className="col-start-2 min-w-0 font-bold">
              Ou, avec le dernier prix payé
              <span className="block text-second font-normal text-encre-2">
                {`${prixEnClair(second.prixN.prix)} CHF${second.prixN.le ? `, facture du ${le(second.prixN.le)}` : ""} : ${deux(Number(calcul.voisin.poste.unit_price))} − ${deux(calcul.a)} + ${deux(second.n)}`}
                {Math.abs(Math.round(second.brut * 100) / 100 - second.prix) > 0.001 ? ` = ${deux(second.brut)}, arrondi aux 5 centimes` : ""}
              </span>
            </dd>
            <dd className="col-start-3 text-right">
              <span className="block text-[26px] leading-none font-extrabold tracking-[-0.01em] tabular-nums">{prixSecond}</span>
              <span className="mt-1 block text-second font-semibold text-encre-2">{parUnite}</span>
            </dd>
          </>
        )}
      </dl>
      <Confiance calcul={calcul} />
      {perime && (
        <p role="status" className="mt-2 text-second font-semibold text-encre-2">
          Le poste a changé : nouveau calcul en cours…
        </p>
      )}
      {/* Un bouton par prix proposé ; un résultat périmé les éteint tous. Chacun écrit le prix comme une frappe. */}
      <div className={cn("mt-3.5 flex gap-2", second && "flex-wrap")}>
        <Bouton taille="compacte" className="flex-1" disabled={perime} onClick={() => !perime && onPrendre(prix, second ? "avec le prix au rabais le plus proche de celui de son matériel" : null)}>
          {`Prendre ${prix}`}
        </Bouton>
        {second && prixSecond && (
          <Bouton taille="compacte" className="flex-1" disabled={perime} onClick={() => !perime && onPrendre(prixSecond, "avec le dernier prix payé du matériel")}>
            {`Prendre ${prixSecond}`}
          </Bouton>
        )}
        <Bouton variante="secondaire" taille="compacte" className={cn("flex-1 bg-carte! hover:bg-filet!", second && "basis-full")} onClick={onNon}>
          Non
        </Bouton>
      </div>
    </div>
  );
}

/** La confiance en mots : « Proche » (rien à redire) ou « À vérifier » et sa raison la plus importante ; les autres repliées. */
function Confiance({ calcul }: { calcul: Extract<Calcul, { propose: true }> }) {
  const [tout, setTout] = useState(false);
  const proche = calcul.confiance === "proche";
  const phraseProche = calcul.memeMateriel ? "Même matériel que votre poste voisin : son prix posé." : "Même fournisseur, même rabais, prix payés il y a moins d'un an.";
  const [raison, ...autres] = proche ? [phraseProche] : calcul.remarques;
  return (
    <div className={cn("mt-3.5 rounded-[14px] px-3.5 py-2.5", proche ? "bg-action-douce" : "bg-presse-fond")}>
      <p className="text-second">
        {proche ? (
          <Pastille ton="action" icone={Check} className="bg-carte py-0.5">
            Proche
          </Pastille>
        ) : (
          <Pastille ton="presse" icone={Eye} className="bg-carte py-0.5">
            À vérifier
          </Pastille>
        )}
        <span className={cn("mt-1.5 block font-semibold", proche ? "text-action-texte" : "text-presse")}>{raison}</span>
      </p>
      {autres.length > 0 && (
        <>
          {tout && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-second text-presse">
              {autres.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          )}
          {/* Les autres points se déplient et se replient d'un appui. */}
          <button type="button" aria-expanded={tout} onClick={() => setTout((t) => !t)} className="-mb-2 inline-flex min-h-11 items-center text-second font-bold text-presse underline underline-offset-4">
            {tout ? "Replier" : autres.length === 1 ? "Voir l'autre point" : `Voir les ${autres.length} autres points`}
          </button>
        </>
      )}
    </div>
  );
}


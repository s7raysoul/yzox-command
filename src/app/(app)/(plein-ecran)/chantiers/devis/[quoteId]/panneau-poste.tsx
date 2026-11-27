"use client";

import { ArrowDown, ArrowUp, BookPlus, CircleAlert, Library, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { proposerDesPrix } from "@/app/(app)/_devis/actions";
import { savePriceToLibrary } from "@/app/(app)/_devis/devis-actions";
import { formatAmount, normalizeUnit } from "@/estimates/numbers";
import { DictationButton } from "@/components/ui/dictation-button";
import { Bouton } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import type { PrixPropose } from "@/quotes/propositions-prix";
import { gesteBibliotheque, lu, parUnite, prixPris, prixTape, refusDuPrix, probleme, quantiteEnClair, totalLigne, uniteEnClair, UNITES, type Poste } from "./postes";
import { ACCUEIL_POSTE, AideMateriel } from "@/app/(app)/_poste-materiel/aide";

export { parUnite };
import { auReseau } from "@/lib/au-reseau";
import type { Disponibilite } from "./consigne-ecran";
import { BoutonIA } from "./bouton-ia";

// Un poste du devis, en panneau (lot 5, maquette écrans 9 et 10) : la désignation sur plusieurs lignes, et pendant la frappe les
// articles de la bibliothèque de l'entreprise (désignation, unité, prix) ; un appui remplit le poste. Quantité, prix, unité
// d'un appui, « En option », monter, descendre, retirer. Tout s'enregistre seul.
// La bibliothèque se lit ici ; elle ne s'écrit que par « L'ajouter à ma bibliothèque » / « Mettre à jour le prix de ma
// bibliothèque », prix par prix, après le oui du patron (savePriceToLibrary, l'action d'aujourd'hui).

const CHAMP =
  "w-full rounded-champ border-2 border-filet-fort bg-carte px-4 text-[17px] text-encre placeholder:text-encre-3 transition-colors focus:border-encre focus-visible:outline-none disabled:opacity-60";

export function PanneauPoste({
  ouvert,
  poste,
  rang,
  nombre,
  companyId,
  entreprise,
  quoteId,
  enregistre,
  version,
  focaliserPrix,
  onChanger,
  onMonter,
  onDescendre,
  onRetirer,
  onFermer,
  onSuivant,
  apresBibliotheque,
  ia = null,
}: {
  ouvert: boolean;
  poste: Poste | null;
  rang: number;
  nombre: number;
  companyId: string;
  entreprise: string;
  quoteId: string;
  /** Tout est enregistré (aucun changement en attente) : condition pour écrire un prix dans la bibliothèque. */
  enregistre: boolean;
  version: () => number;
  focaliserPrix: boolean;
  onChanger: (patch: Partial<Poste>) => void;
  onMonter: () => void;
  onDescendre: () => void;
  onRetirer: () => void;
  onFermer: () => void;
  onSuivant: () => void;
  apresBibliotheque: (r: { version?: number; empreinte?: string }) => void;
  /** « Changer ce poste avec l'IA » (un poste enregistré) : grisé avec sa raison pendant une lecture des plans ; null : absent. */
  ia?: { dispo: Disponibilite; onChanger: () => void } | null;
}) {
  const montrer = useMessage();
  const [propositions, setPropositions] = useState<PrixPropose[]>([]);
  const [frappe, setFrappe] = useState(false);
  const [confirmer, setConfirmer] = useState(false);
  const [erreurBiblio, setErreurBiblio] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const quantiteRef = useRef<HTMLInputElement>(null);
  const prixRef = useRef<HTMLInputElement>(null);
  const designationRef = useRef<HTMLTextAreaElement>(null);
  const designation = poste?.designation ?? "";

  // Propositions de la bibliothèque pendant la frappe (au moins 2 lettres), sans attendre l'enregistrement. Un poste lu par
  // l'IA garde son unité : il ne reçoit que des articles de la même unité.
  useEffect(() => {
    if (!frappe || designation.trim().length < 2) return;
    let actif = true;
    const t = setTimeout(async () => {
      const r = await proposerDesPrix(companyId, designation, 6).catch(() => ({ prix: [] as PrixPropose[] }));
      if (!actif) return;
      setPropositions(r.prix);
    }, 250);
    return () => {
      actif = false;
      clearTimeout(t);
    };
  }, [designation, frappe, companyId]);

  // Un autre poste (suivant, ajouté, rouvert) : les prix proposés et la confirmation du poste d'avant ne le suivent pas.
  const cle = poste?.cle ?? null;

  // Le curseur va où l'on tape : au prix qui manque, ou à la désignation d'un poste neuf. Aussi quand le panneau reste
  // ouvert d'un poste au suivant (« Suivant » du clavier sur le prix, « Ajouter un autre poste ») : le clavier reste sorti.
  const cible = focaliserPrix ? "prix" : designation ? null : "designation";
  useEffect(() => {
    if (!ouvert || !cible) return;
    const t = setTimeout(() => (cible === "prix" ? prixRef.current : designationRef.current)?.focus(), 80);
    return () => clearTimeout(t);
  }, [ouvert, cle, cible]);
  // « Changer ce poste avec l'IA » se décide à l'ouverture du poste : un poste neuf qui s'enregistre pendant qu'on le tape ne
  // fait pas surgir le bouton en haut du panneau (tout sautait d'un cran sous le doigt). Il sera là à la prochaine ouverture.
  const [iaAuDepart, setIaAuDepart] = useState(Boolean(ia));
  const [ouvertPrecedent, setOuvertPrecedent] = useState(ouvert);
  if (ouvert !== ouvertPrecedent) {
    setOuvertPrecedent(ouvert);
    if (ouvert) setIaAuDepart(Boolean(ia));
  }
  const [clePrecedente, setClePrecedente] = useState(cle);
  if (cle !== clePrecedente) {
    setClePrecedente(cle);
    setIaAuDepart(Boolean(ia));
    setPropositions([]);
    setFrappe(false);
    setConfirmer(false);
    setErreurBiblio(null);
  }

  // La confirmation de la bibliothèque s'ouvre sous les boutons : on l'amène sous les yeux.
  const confirmationRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (confirmer) confirmationRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [confirmer]);

  if (!poste) return <Panneau ouvert={false} onFermer={onFermer} titre="Poste">{null}</Panneau>;
  // Un poste neuf encore vide ne fait pas de reproche : ce qui manque se dit dès qu'on a commencé à l'écrire.
  const commence = poste.origin !== null || Boolean(poste.designation.trim() || poste.quantite.trim() || poste.prix.trim());
  const souci = commence ? probleme(poste) : null;
  const total = totalLigne(poste);
  const prix = lu(poste).prix;
  // Le seul endroit du devis qui écrit un prix : un poste enregistré, corrigé à la main, avec un prix, qui n'est pas déjà
  // celui de la bibliothèque (ni un article qu'on vient d'y choisir).
  const biblio = gesteBibliotheque(poste, enregistre);

  function choisir(p: PrixPropose) {
    onChanger({
      designation: p.designation,
      unite: uniteEnClair(p.unit),
      prix: p.unitPrice.toFixed(2),
      cfc: poste?.ia ? (poste.cfc ?? "") : (p.cfc ?? ""),
      depuisBibliotheque: p.id,
    });
    setPropositions([]);
    setFrappe(false);
    setTimeout(() => quantiteRef.current?.focus(), 30);
  }

  function ecrireDansLaBibliotheque() {
    if (poste?.origin == null) return;
    setErreurBiblio(null);
    demarrer(async () => {
      const r = await auReseau(() => savePriceToLibrary(quoteId, { index: poste.origin!, version: version(), libraryPrice: poste.lie ? poste.prixBibliotheque : null, confirme: true }));
      if (r.error) return setErreurBiblio(r.error);
      setConfirmer(false);
      montrer(r.message ?? "Bibliothèque mise à jour.");
      apresBibliotheque({ version: r.version, empreinte: r.empreinte });
    });
  }

  return (
    <Panneau
      ouvert={ouvert}
      onFermer={() => {
        setConfirmer(false);
        setPropositions([]);
        onFermer();
      }}
      titre={`Poste ${rang}`}
      // Les messages de l'aide devant un poste sans prix (« Annuler » d'un matériel retenu) se posent ici, pas derrière.
      accueille={ACCUEIL_POSTE}
      pied={
        <div className="flex flex-col gap-2">
          {souci && (
            <p className="flex items-start gap-1.5 text-second font-semibold text-presse">
              <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
              {poste.origin === null ? `Pas encore enregistré : ${souci.charAt(0).toLowerCase()}${souci.slice(1)}` : souci}
            </p>
          )}
          <Bouton large onClick={onSuivant}>
            {rang < nombre ? "Poste suivant" : "Ajouter un autre poste"}
          </Bouton>
          <Bouton large variante="discret" taille="compacte" onClick={onFermer}>
            C&apos;est bon
          </Bouton>
        </div>
      }
    >
      {/* pb-8 : le dernier réglage (« En option », la bibliothèque) ne passe jamais sous le pied de la feuille à 390 px. */}
      <div className="flex flex-col gap-4 pb-8">
        {/* Maquette, écran 7 : l'IA change ce poste (et propose les postes liés) ; rien n'est écrit avant « Appliquer ». */}
        {ia && iaAuDepart && <BoutonIA dispo={ia.dispo} onClick={ia.onChanger}>Changer ce poste avec l&apos;IA</BoutonIA>}
        <div>
          <label htmlFor="poste-designation" className="mx-1 mb-1.5 block text-second font-semibold text-encre-2">
            Désignation
          </label>
          <textarea
            id="poste-designation"
            ref={designationRef}
            data-autofocus={!focaliserPrix && !designation ? true : undefined}
            value={designation}
            rows={3}
            maxLength={500}
            onChange={(e) => {
              setFrappe(true);
              onChanger({ designation: e.target.value, depuisBibliotheque: null });
            }}
            // Entrée passe à la quantité (Maj+Entrée : à la ligne) : un poste se tape d'une traite, sans aller toucher le champ.
            enterKeyHint="next"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                setPropositions([]);
                quantiteRef.current?.focus();
              }
            }}
            placeholder="Ce que vous faites : « dépose carrelage », « chape »…"
            className={cn(CHAMP, "min-h-24 py-3 leading-normal [field-sizing:content]")}
          />
          {/* Les prix proposés juste sous le texte qu'on tape (maquette écran 9), avant la dictée. */}
          {propositions.length > 0 && (
            <div className="mt-2 overflow-hidden rounded-tuile bg-carte shadow-[inset_0_0_0_1.5px_var(--filet)]" role="listbox" aria-label={`Prix de la bibliothèque de ${entreprise}`}>
              <p className="flex items-center gap-1.5 px-4 pt-2.5 pb-1 text-second font-bold text-encre-2">
                <Library aria-hidden className="size-4 shrink-0 stroke-2" />
                Bibliothèque de {entreprise} : un appui remplit le poste
              </p>
              {propositions.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="option"
                  aria-selected={false}
                  onClick={() => choisir(p)}
                  className="flex min-h-15 w-full items-start gap-3 border-t border-filet px-4 py-2.5 text-left first-of-type:border-t-0 hover:bg-carte-2"
                >
                  <span className="line-clamp-3 min-w-0 flex-1 text-[15px] leading-snug">{p.designation}</span>
                  <span className="shrink-0 text-right text-courant font-bold">
                    {formatAmount(p.unitPrice)}
                    <span className="block text-second font-medium text-encre-2">{parUnite(p.unit)}</span>
                  </span>
                </button>
              ))}
              <button type="button" onClick={() => setPropositions([])} className="min-h-12 w-full border-t border-filet px-4 text-left text-second font-semibold text-action-texte hover:bg-carte-2">
                Garder mon texte et donner le prix moi-même
              </button>
            </div>
          )}
          {/* Dicter : la dictée du navigateur, ajoutée à la désignation (le micro du clavier marche aussi). */}
          <DictationButton
            className="mt-2"
            aide="Parlez, le texte s'écrit."
            classeBouton="h-11"
            onText={(texte) => {
              setFrappe(true);
              onChanger({ designation: `${designation.trim()} ${texte}`.trim(), depuisBibliotheque: null });
            }}
          />
        </div>

        <div className="grid grid-cols-[1fr_1fr] gap-3">
          <div>
            <label htmlFor="poste-quantite" className="mx-1 mb-1.5 block text-second font-semibold text-encre-2">
              Quantité
            </label>
            <input
              id="poste-quantite"
              ref={quantiteRef}
              inputMode="decimal"
              enterKeyHint="next"
              value={poste.quantite}
              onChange={(e) => onChanger({ quantite: e.target.value })}
              onKeyDown={(e) => {
                // Entrée : au prix ; s'il vient de la bibliothèque, déjà rempli, droit au poste suivant.
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (poste.prix.trim()) onSuivant();
                else prixRef.current?.focus();
              }}
              placeholder="ex. 20"
              className={cn(CHAMP, "min-h-13")}
            />
          </div>
          <div>
            <label htmlFor="poste-prix" className="mx-1 mb-1.5 block text-second font-semibold text-encre-2">
              Prix CHF{poste.unite ? ` ${parUnite(poste.unite)}` : ""}
            </label>
            <input
              id="poste-prix"
              ref={prixRef}
              inputMode="decimal"
              value={poste.prix}
              onChange={(e) => onChanger(prixTape(e.target.value))}
              enterKeyHint="next"
              onKeyDown={(e) => {
                // Entrée : le poste suivant (ou un nouveau), comme le bouton du bas.
                if (e.key !== "Enter") return;
                e.preventDefault();
                onSuivant();
              }}
              placeholder="Prix"
              aria-invalid={refusDuPrix(poste) ? true : undefined}
              aria-describedby={refusDuPrix(poste) ? "poste-prix-refus" : undefined}
              className={cn(CHAMP, "min-h-13", commence && !poste.prix.trim() && !poste.option && "border-presse-point", refusDuPrix(poste) && "border-erreur")}
            />
            {refusDuPrix(poste) && (
              <p id="poste-prix-refus" role="alert" className="mx-1 mt-1.5 text-second font-semibold text-erreur">
                {refusDuPrix(poste)}
              </p>
            )}
          </div>
        </div>
        {/* L'aide devant un poste sans prix (lot « poste-materiel ») : juste sous la case, au-dessus du clavier des chiffres.
            Elle ne remplit jamais la case ; seul « Prendre » y met un prix, comme une frappe (prixPris). */}
        <div className="-mt-2 empty:hidden">
          <AideMateriel
            key={poste.cle}
            companyId={companyId}
            entreprise={entreprise}
            designation={poste.designation}
            unite={poste.unite}
            prix={poste.prix}
            onPrendre={(p) => onChanger(prixPris(p))}
            onTaperPrix={() => setTimeout(() => prixRef.current?.focus(), 30)}
          />
        </div>
        <p className="-mt-2 mx-1 text-second text-encre-2">
          {total !== null ? (
            <>
              {quantiteEnClair(poste)} : <b className="text-encre">CHF {formatAmount(total)}</b> hors TVA{poste.option ? ", en option" : ""}
            </>
          ) : (
            "Sans prix, le devis ne peut pas partir."
          )}
        </p>

        <div>
          <p className="mx-1 mb-1.5 text-second font-semibold text-encre-2">Unité</p>
          {poste.ia && <p className="mx-1 mb-1.5 text-second text-encre-2">Lue sur le plan : {uniteEnClair(poste.unite) || "sans unité"}. Vous pouvez la changer.</p>}
          {!poste.ia && poste.uniteReprise && poste.unite && (
            <p className="mx-1 mb-1.5 text-second text-encre-2">Reprise du poste précédent : {uniteEnClair(poste.unite)}.</p>
          )}
          <div className="flex flex-wrap gap-2">
            {UNITES.map((u) => {
              const prise = normalizeUnit(poste.unite) === normalizeUnit(u) || poste.unite === u;
              return (
                <button
                  key={u}
                  type="button"
                  aria-pressed={prise}
                  onClick={() => onChanger({ unite: u, depuisBibliotheque: null, uniteReprise: false })}
                  className={cn("min-h-12 min-w-12 rounded-full px-4 text-courant font-semibold", prise ? "bg-encre text-fond" : "shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2")}
                >
                  {u}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={poste.option}
          onClick={() => onChanger({ option: !poste.option })}
          className="flex min-h-16 w-full items-center gap-3.5 rounded-champ px-1 text-left hover:bg-carte-2/60"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-[17px] font-bold">En option</span>
            <span className="block text-second text-encre-2">Pas comptée dans le total : le client la choisit s&apos;il la veut. Elle doit avoir un prix.</span>
          </span>
          <span aria-hidden className={cn("relative h-8 w-13 shrink-0 rounded-full transition-colors", poste.option ? "bg-action" : "bg-filet-fort")}>
            <span className={cn("absolute top-[3px] size-[26px] rounded-full bg-white shadow transition-[left]", poste.option ? "left-[23px]" : "left-[3px]")} />
          </span>
        </button>

        <div className="flex gap-2">
          <Bouton variante="secondaire" taille="compacte" icone={ArrowUp} className="flex-1" disabled={rang <= 1} onClick={onMonter}>
            Monter
          </Bouton>
          <Bouton variante="secondaire" taille="compacte" icone={ArrowDown} className="flex-1" disabled={rang >= nombre} onClick={onDescendre}>
            Descendre
          </Bouton>
          <Bouton variante="secondaire" taille="compacte" icone={Trash2} onClick={onRetirer} aria-label="Retirer ce poste du devis">
            Retirer
          </Bouton>
        </div>

        {biblio && !confirmer && (
          <Bouton variante="discret" taille="compacte" icone={BookPlus} className="self-start" onClick={() => setConfirmer(true)}>
            {biblio === "maj" ? "Mettre à jour le prix de ma bibliothèque" : "L'ajouter à ma bibliothèque"}
          </Bouton>
        )}
        {biblio && confirmer && (
          <div ref={confirmationRef} className="scroll-mb-4 rounded-tuile bg-carte-2 px-4 py-3">
            <p className="text-courant">
              {biblio === "maj" ? (
                <>
                  Le prix de cet article dans la bibliothèque de {entreprise} passe de <b>CHF {formatAmount(poste.prixBibliotheque ?? 0)}</b> à <b>CHF {formatAmount(prix!)}</b>
                  {poste.unite ? ` ${parUnite(poste.unite)}` : ""}. Les prochains devis le reprendront.
                </>
              ) : (
                <>
                  Ce poste entre dans la bibliothèque de {entreprise} à <b>CHF {formatAmount(prix!)}</b>
                  {poste.unite ? ` ${parUnite(poste.unite)}` : ""}. Les prochains devis le proposeront.
                </>
              )}
            </p>
            {erreurBiblio && <p className="mt-1.5 text-second font-semibold text-erreur">{erreurBiblio}</p>}
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Bouton taille="compacte" enCours={enCours} onClick={ecrireDansLaBibliotheque}>
                {biblio === "maj" ? "Oui, mettre à jour" : "Oui, l'ajouter"}
              </Bouton>
              <Bouton taille="compacte" variante="secondaire" onClick={() => setConfirmer(false)}>
                Non
              </Bouton>
            </div>
          </div>
        )}
        {poste.ia && (poste.source || poste.cfc) && (
          <p className="mx-1 text-second text-encre-2">
            {poste.source ? `D'où vient la quantité : ${poste.source}.` : ""}
            {poste.cfc ? ` CFC ${poste.cfc}.` : ""}
          </p>
        )}
      </div>
    </Panneau>
  );
}

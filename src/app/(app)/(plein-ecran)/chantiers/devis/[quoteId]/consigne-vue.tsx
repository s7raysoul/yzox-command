"use client";

import { Check, CircleAlert, Library, LoaderCircle, Plus, Sparkles, Undo2 } from "lucide-react";
import { formatAmount } from "@/estimates/numbers";
import { Bouton } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { ZoneTexte } from "@/kit/champ";
import { cn } from "@/kit/cn";
import { Panneau } from "@/kit/panneau";
import { Pastille } from "@/kit/pastille";
import { ajouterLaPhrase, BoutonParler } from "@/kit/parler";
import { TOUT_LE_DEVIS, type LigneChangee, type PosteResume, type Proposition } from "@/quotes/consigne";
import { quoteLineTotal } from "@/quotes/positions";
import {
  accrocheDeLaSaisie,
  avecCases,
  avecLExemple,
  carteDuHaut,
  ceQueLeTotalNeComptePas,
  choixDeLaQuestion,
  demandeEtReponse,
  DEPASSE_LE_POSTE,
  differenceDeMots,
  exemplesDeLaSaisie,
  groupesDeLaRelecture,
  introDeLaSaisie,
  libelleDeLaDemande,
  OPTION_HORS_TOTAL,
  pastillesDeLaRelecture,
  phraseDeLApplication,
  phraseDeLEchec,
  phraseDOption,
  phraseDuDepassement,
  prixADonner,
  prixEncoreADonner,
  prixObligatoire,
  prixTape,
  PROPOSITION_PERIMEE,
  quantiteADonner,
  quantitesEncoreADonner,
  RAPPEL_SAISIE,
  resumeDesChangements,
  texteDuBoutonPreparer,
  titreDeLaRelecture,
  titreDeLaSaisie,
  type Choix,
} from "./consigne-ecran";
import type { useConsigne } from "./consigne-etat";
import { parUnite } from "./postes";

// « Modifier avec l'IA » (maquette acceptée le 25.11.2026) : trois entrées (tout le devis, un poste, des postes à ajouter), un
// seul panneau, une seule relecture. Au téléphone, tout passe par un panneau qui monte du bas ; sur ordinateur large, la demande
// vit dans la colonne de droite et les changements d'une demande sur tout le devis prennent la place de la liste des postes.
// Rien n'est écrit dans le devis avant « Appliquer » (src/quotes/consigne-serveur.ts) ; la logique de l'écran est dans
// consigne-ecran.ts (testée).

/** L'état de la demande à l'IA et ses gestes (consigne-etat.ts, useConsigne). */
export type Consigne = ReturnType<typeof useConsigne>;

// ——— Ce qui attend, en haut du devis ———

/** Au téléphone, panneau fermé : ce qui attend le patron (l'IA travaille, ses changements sont prêts, une question…). */
export function CarteEtatConsigne({ c }: { c: Consigne }) {
  const carte = carteDuHaut(c.etat);
  if (!carte) return null;
  const doux = carte.sorte === "prete" || carte.sorte === "question";
  return (
    <section
      aria-live="polite"
      className={cn("flex flex-col gap-3 rounded-carte px-[18px] py-4", doux ? "bg-action-douce" : carte.sorte === "perimee" || carte.sorte === "echec" ? "bg-presse-fond" : "bg-carte shadow-carte")}
    >
      <p className={cn("flex items-start gap-2.5 text-courant font-bold", doux ? "text-action-texte" : carte.sorte === "travail" || carte.sorte === "sans_effet" ? "text-encre" : "text-presse")}>
        {carte.sorte === "travail" ? (
          <LoaderCircle aria-hidden className="mt-0.5 size-5 shrink-0 animate-spin stroke-2 motion-reduce:animate-none" />
        ) : carte.sorte === "perimee" || carte.sorte === "echec" ? (
          <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
        ) : (
          <Sparkles aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
        )}
        <span>{carte.texte}</span>
      </p>
      <Bouton large variante={doux ? "principal" : "secondaire"} onClick={c.voir}>
        {carte.bouton}
      </Bouton>
    </section>
  );
}

/** Après « Appliquer », tant que rien n'a changé depuis dans le devis : revenir au devis d'avant. */
export function LigneRevenir({ c, versionEcran }: { c: Consigne; versionEcran: number }) {
  const e = c.etat;
  if (e.etat !== "appliquee" || !e.defaisable || e.version !== versionEcran) return null;
  const { demande, reponse } = demandeEtReponse(e);
  return (
    <button
      type="button"
      onClick={c.revenir}
      disabled={c.enCours}
      className="flex min-h-16 w-full items-center gap-3.5 rounded-carte bg-carte px-[18px] py-3 text-left shadow-carte hover:bg-carte-2/60 disabled:opacity-60"
    >
      {c.enCours ? <LoaderCircle aria-hidden className="size-[22px] shrink-0 animate-spin stroke-2 text-encre-2 motion-reduce:animate-none" /> : <Undo2 aria-hidden className="size-[22px] shrink-0 stroke-2 text-encre-2" />}
      <span className="min-w-0 flex-1">
        <span className="block text-courant font-semibold">Revenir au devis d&apos;avant les changements de l&apos;IA</span>
        <span className="mt-0.5 block text-second text-encre-2">{phraseDeLApplication(e)}</span>
        <span className="mt-0.5 line-clamp-2 text-second text-encre-2">Votre demande : « {demande} »</span>
        {reponse !== null && <span className="mt-0.5 line-clamp-2 text-second text-encre-2">Votre réponse : « {reponse} »</span>}
      </span>
    </button>
  );
}

// ——— Les morceaux du panneau ———

/**
 * La demande du patron : son texte ; après une question de l'IA, la demande de départ, puis sa réponse (`e.depart`, gardé
 * par le serveur dans la tâche de suite).
 */
function BlocDemande({ libelle, e, lignes = 6 }: { libelle: string; e: { consigne: string; depart?: string | null }; lignes?: 3 | 6 }) {
  const { demande, reponse } = demandeEtReponse(e);
  const coupe = lignes === 3 ? "line-clamp-3" : "line-clamp-6";
  return (
    <div className="rounded-tuile bg-carte-2 px-4 py-3">
      <p className="text-second font-semibold text-encre-2">{libelle}</p>
      <p className={cn("mt-0.5 text-courant [overflow-wrap:anywhere]", coupe)}>« {demande} »</p>
      {reponse !== null && (
        <>
          <p className="mt-2 text-second font-semibold text-encre-2">Votre réponse</p>
          <p className={cn("mt-0.5 text-courant [overflow-wrap:anywhere]", lignes === 3 ? "line-clamp-2" : "line-clamp-3")}>« {reponse} »</p>
        </>
      )}
    </div>
  );
}

function Erreur({ texte }: { texte: string | null }) {
  if (!texte) return null;
  return (
    <p role="alert" className="flex items-start gap-1.5 text-second font-semibold text-erreur">
      <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
      {texte}
    </p>
  );
}

/** Ce que fait l'écran de lui-même (le devis se relit avant que la demande reparte), puis l'erreur s'il y en a une. */
function Messages({ c }: { c: Consigne }) {
  return (
    <>
      {c.statut && (
        <p role="status" className="flex items-start gap-1.5 text-second font-semibold text-encre-2">
          <LoaderCircle aria-hidden className="mt-px size-4 shrink-0 animate-spin stroke-2 motion-reduce:animate-none" />
          {c.statut}
        </p>
      )}
      <Erreur texte={c.erreur} />
    </>
  );
}

/** Une entrée a ouvert une autre demande qui attend : la phrase en tête, puis cette demande-là. */
function Avis({ texte }: { texte: string | null }) {
  if (!texte) return null;
  return (
    <p role="status" className="flex items-start gap-2.5 rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">
      <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
      <span>{texte}</span>
    </p>
  );
}

function Saisie({ c, compacte = false }: { c: Consigne; compacte?: boolean }) {
  const portee = c.phase === "saisie" ? c.portee : TOUT_LE_DEVIS;
  const id = compacte ? "consigne-colonne" : "consigne-panneau";
  // La dictée de ce navigateur n'a pas répondu pendant cette visite : le champ passe devant (et prend le focus du panneau).
  const muette = c.dicteeMuette;
  // Des clés : changer l'ordre déplace le champ et le bouton sans les recréer (le texte, l'erreur de la dictée restent).
  const parler = <BoutonParler key="parler" champ={id} coupee={c.enCours || (!c.ouvert && !compacte)} onTexte={(t) => c.setTexte((x) => ajouterLaPhrase(x, t))} />;
  const champ = (
    <ZoneTexte
      key="champ"
      id={id}
      label={muette ? "Écrivez votre demande" : "Ou écrivez"}
      value={c.texte}
      maxLength={2000}
      rows={compacte ? 3 : 4}
      onChange={(e) => c.setTexte(e.target.value)}
      placeholder={accrocheDeLaSaisie(portee)}
      className={compacte ? "[&_textarea]:min-h-24" : undefined}
      data-autofocus={muette && !compacte ? "" : undefined}
    />
  );
  return (
    <div className="flex flex-col gap-3.5">
      {muette ? [champ, parler] : [parler, champ]}
      <div>
        <p className="mx-1 mb-1.5 text-second font-semibold text-encre-2">Par exemple</p>
        {/* Une rangée qui défile au doigt : chaque exemple pose son début de phrase, le patron finit. Le bord droit s'efface en
            fondu : un exemple qui dépasse se devine (jamais coupé net au milieu d'un mot) ; la marge de droite laisse le dernier
            sortir entier du fondu une fois la rangée défilée. */}
        <div className="-mx-1 flex gap-2 overflow-x-auto pr-10 pb-1 pl-1 [mask-image:linear-gradient(to_right,#000_calc(100%-2.5rem),transparent)] [scrollbar-width:none]">
          {exemplesDeLaSaisie(portee).map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                c.setTexte((x) => avecLExemple(x, ex));
                document.getElementById(id)?.focus();
              }}
              className="min-h-12 shrink-0 rounded-full px-4 text-courant font-semibold whitespace-nowrap shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2"
            >
              {ex.trim()}
            </button>
          ))}
        </div>
      </div>
      <p className="flex items-start gap-2 text-second text-encre-2">
        <Check aria-hidden className="mt-px size-4 shrink-0 stroke-2 text-action-texte" />
        {RAPPEL_SAISIE}
      </p>
      <Messages c={c} />
    </div>
  );
}

function Travail({ c }: { c: Consigne }) {
  return (
    <div className="flex flex-col gap-3.5">
      {c.etat.etat !== "aucune" && <BlocDemande libelle={libelleDeLaDemande(c.portee)} e={c.etat} />}
      <p role="status" className="flex items-center gap-2.5 text-courant font-semibold">
        <LoaderCircle aria-hidden className="size-5 shrink-0 animate-spin stroke-2 text-action-texte motion-reduce:animate-none" />
        L&apos;IA relit vos postes et cherche vos prix…
      </p>
      <p className="flex items-start gap-2.5 rounded-tuile bg-carte-2 px-4 py-3 text-courant">
        <Check aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-action-texte" />
        Rien ne change tant que vous n&apos;avez pas dit oui. Vous pouvez fermer : la réponse vous attendra en haut du devis.
      </p>
      <Erreur texte={c.erreur} />
    </div>
  );
}

function Question({ c }: { c: Consigne }) {
  if (c.etat.etat !== "question") return null;
  const muette = c.dicteeMuette;
  const choix = choixDeLaQuestion(c.etat);
  const parler = <BoutonParler key="parler" champ="consigne-reponse" coupee={c.enCours || !c.ouvert} onTexte={(t) => c.setReponse((x) => ajouterLaPhrase(x, t))} />;
  const champ = (
    <ZoneTexte
      key="champ"
      id="consigne-reponse"
      label={choix.length > 0 ? "Ou écrivez autre chose" : muette ? "Écrivez votre réponse" : "Ou écrivez votre réponse"}
      value={c.reponse}
      maxLength={2000}
      rows={3}
      onChange={(e) => c.setReponse(e.target.value)}
      placeholder="Votre réponse"
      data-autofocus={muette && choix.length === 0 ? "" : undefined}
    />
  );
  return (
    <div className="flex flex-col gap-3.5">
      <BlocDemande libelle={libelleDeLaDemande(c.portee)} e={c.etat} />
      <div>
        <p className="mx-1 text-second font-semibold text-encre-2">L&apos;IA vous demande</p>
        <p className="mx-1 mt-0.5 text-titre-carte font-bold">{c.etat.question}</p>
      </div>
      {/* Des réponses à toucher (maquette m05) : une seule touche, et la réponse part comme si elle était écrite. */}
      {choix.length > 0 && (
        <div role="group" aria-label="Réponses proposées par l'IA" className="flex flex-col gap-2">
          {choix.map((t) => (
            <button
              key={t}
              type="button"
              disabled={c.enCours}
              onClick={() => c.repondreAvec(t)}
              className="min-h-14 w-full rounded-tuile bg-carte px-4 py-3 text-left text-courant font-bold [overflow-wrap:anywhere] shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2 disabled:opacity-60"
            >
              {t}
            </button>
          ))}
          <p className="mx-1 mt-1.5 text-second font-semibold text-encre-2">Autre chose : dites-le ou écrivez-le</p>
        </div>
      )}
      {muette ? [champ, parler] : [parler, champ]}
      <Messages c={c} />
    </div>
  );
}

function Perimee({ c }: { c: Consigne }) {
  if (c.etat.etat === "aucune") return null;
  return (
    <div className="flex flex-col gap-3.5">
      <BlocDemande libelle={libelleDeLaDemande(c.portee)} e={c.etat} />
      {/* Que le devis ait changé pendant le travail de l'IA ou après (dans cet onglet, un autre, un autre appareil). */}
      <p className="flex items-start gap-2.5 rounded-tuile bg-presse-fond px-4 py-3 text-courant text-presse">
        <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
        <span>{PROPOSITION_PERIMEE} Rien n&apos;a été modifié.</span>
      </p>
      <Messages c={c} />
    </div>
  );
}

function SansEffet({ c }: { c: Consigne }) {
  if (c.etat.etat !== "sans_effet") return null;
  return (
    <div className="flex flex-col gap-3.5">
      <BlocDemande libelle={libelleDeLaDemande(c.portee)} e={c.etat} />
      <div className="rounded-tuile bg-carte-2 px-4 py-3 text-courant">
        <p className="font-bold">L&apos;IA n&apos;a rien trouvé à changer.</p>
        {c.etat.resume && <p className="mt-1 text-encre-2">{c.etat.resume}</p>}
        {c.etat.nonFait.length > 0 && (
          <ul className="mt-1.5 flex list-disc flex-col gap-1 pl-5 text-second text-encre-2">
            {c.etat.nonFait.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        )}
      </div>
      {c.offreToutLeDevis && <p className="mx-1 text-courant font-semibold">{DEPASSE_LE_POSTE}</p>}
      <Messages c={c} />
    </div>
  );
}

/** Une demande sur un poste qui allait au-delà : la phrase, puis « Le faire sur tout le devis » (un nouvel appel, sur ce geste). */
function ToutLeDevis({ c }: { c: Consigne }) {
  if (!c.offreToutLeDevis) return null;
  return (
    <div className="flex flex-col gap-2 rounded-tuile bg-carte-2 px-4 py-3">
      <p className="text-courant font-semibold">{phraseDuDepassement(c.etat)}</p>
      <Bouton large variante="secondaire" enCours={c.enCours} onClick={c.toutLeDevis}>
        Le faire sur tout le devis
      </Bouton>
    </div>
  );
}

function Echec({ c }: { c: Consigne }) {
  if (c.etat.etat !== "echec") return null;
  const { titre, suite } = phraseDeLEchec(c.etat.erreur);
  return (
    <div className="flex flex-col gap-3.5">
      <BlocDemande libelle={libelleDeLaDemande(c.portee)} e={c.etat} />
      <p className="flex items-start gap-2.5 rounded-tuile bg-presse-fond px-4 py-3 text-courant text-presse">
        <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
        <span>
          <b>{titre}</b> {suite}
        </span>
      </p>
      <Messages c={c} />
    </div>
  );
}

// ——— La relecture ———

const uniteLue = (u: string | null) => (u ?? "").replace(/^m2$/i, "m²").replace(/^m3$/i, "m³");
const nombre = (n: number) => String(Number(n.toFixed(3)));

function Designation({ avant, apres }: { avant: string; apres: string }) {
  return (
    <p className="text-courant leading-snug font-semibold [overflow-wrap:anywhere]">
      {differenceDeMots(avant, apres).map((m, i) => (
        <span key={i}>
          {i > 0 && " "}
          {m.sorte === "retire" ? (
            <del className="font-medium text-encre-2 decoration-[1.5px]">
              <span className="sr-only">avant : </span>
              {m.texte}
            </del>
          ) : m.sorte === "ajoute" ? (
            <ins className="font-extrabold no-underline">
              <span className="sr-only">après : </span>
              {m.texte}
            </ins>
          ) : (
            m.texte
          )}
        </span>
      ))}
    </p>
  );
}

/** « 24 m × ~~96.00~~ 68.50 = 1'644.00 », ou « prix à donner » en orangé. */
function Calcul({ avant, apres: proposee, prixADonner: aDonner, prixTape: tape = null }: { avant: PosteResume | null; apres: PosteResume; prixADonner: boolean; prixTape?: number | null }) {
  // Un prix tapé dans la relecture : le calcul le montre, comme le total qui suit.
  const apres = tape !== null && proposee.prix === null ? { ...proposee, prix: tape, total: proposee.quantite !== null ? quoteLineTotal(proposee.quantite, tape) : null } : proposee;
  const qChange = avant && avant.quantite !== apres.quantite;
  const pChange = avant && avant.prix !== apres.prix;
  return (
    <p className="text-courant text-encre-2">
      {qChange && avant.quantite !== null && <del className="mr-1">{nombre(avant.quantite)}</del>}
      <span className={cn(qChange && "font-bold text-encre")}>{apres.quantite !== null ? nombre(apres.quantite) : ""}</span> {uniteLue(apres.unite)} ×{" "}
      {pChange && avant.prix !== null && <del className="mr-1">{formatAmount(avant.prix)}</del>}
      {apres.prix !== null ? (
        <>
          <span className={cn(pChange && "font-bold text-encre")}>{formatAmount(apres.prix)}</span> = <b className="text-encre">{apres.total !== null ? formatAmount(apres.total) : "—"}</b>
        </>
      ) : (
        <b className={cn(aDonner ? "text-presse" : "text-encre")}>prix à donner</b>
      )}
    </p>
  );
}

const CHAMP_RELECTURE =
  "w-full min-h-12 rounded-champ border-2 bg-carte px-3.5 text-[17px] text-encre placeholder:text-encre-3 focus:border-encre focus-visible:outline-none";

function CarteChangement({
  index,
  ligne,
  garde,
  case: avecCase,
  choix,
  erreurs,
  onBasculer,
  onQuantite,
  onPrix,
}: {
  index: number;
  ligne: LigneChangee;
  garde: boolean;
  case: boolean;
  choix: Choix;
  erreurs: Record<string, string>;
  onBasculer: () => void;
  onQuantite: (t: string) => void;
  onPrix: (t: string) => void;
}) {
  const cle = String(index);
  const apres = ligne.sorte === "ajoute" ? ligne.poste : ligne.sorte === "modifie" ? ligne.apres : null;
  const unite = apres?.unite ?? null;
  const aDonnerPrix = prixADonner(ligne);
  // Une option sans prix : le prix se donne ici, avant « Appliquer » (une option a toujours un prix).
  const prixDOption = prixObligatoire(ligne);
  const aDonnerQuantite = quantiteADonner(ligne);
  const qId = `consigne-quantite-${index}`;
  const pId = `consigne-prix-${index}`;
  const tape = prixTape(choix.prix[cle]);
  const prixValable = garde && typeof tape === "number" ? tape : null;
  const verbe = ligne.sorte === "ajoute" ? "Garder cet ajout" : ligne.sorte === "retire" ? "Garder ce retrait" : "Garder ce changement";
  return (
    <article className={cn("overflow-hidden rounded-tuile border-2", garde ? "border-filet bg-carte" : "border-dashed border-filet-fort bg-fond")}>
      <div className="grid grid-cols-[32px_minmax(0,1fr)] gap-x-3 px-3.5 pt-3.5 pb-3">
        <span aria-hidden className={cn("grid size-8 place-items-center rounded-full text-[15px] font-bold", ligne.sorte === "ajoute" ? "bg-action-douce text-action-texte" : "bg-carte-2")}>
          {ligne.sorte === "ajoute" ? <Plus className="size-4 stroke-[2.6]" /> : ligne.rang + 1}
        </span>
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap gap-1.5">
            {!garde ? (
              <Pastille>{ligne.sorte === "ajoute" ? "Pas ajouté" : ligne.sorte === "retire" ? "Reste dans le devis" : "Reste comme avant"}</Pastille>
            ) : ligne.sorte === "ajoute" ? (
              <Pastille ton="action">Ajouté</Pastille>
            ) : ligne.sorte === "retire" ? (
              <Pastille>Retiré</Pastille>
            ) : (
              <Pastille>{ligne.lie ? "Lié" : "Changé"}</Pastille>
            )}
            {garde && aDonnerQuantite && <Pastille ton="presse">Quantité à donner</Pastille>}
            {garde && aDonnerPrix && <Pastille ton="presse">Prix à donner</Pastille>}
          </div>
          <span className="sr-only">{ligne.sorte === "ajoute" ? "Poste ajouté" : `Poste ${ligne.rang + 1}`}</span>
          {ligne.sorte === "modifie" && <Designation avant={ligne.avant.designation} apres={ligne.apres.designation} />}
          {ligne.sorte === "ajoute" && <p className="text-courant leading-snug font-bold [overflow-wrap:anywhere]">{ligne.poste.designation}</p>}
          {ligne.sorte === "retire" && (
            <p className="text-courant leading-snug font-semibold text-encre-2 [overflow-wrap:anywhere]">
              <del>{ligne.avant.designation}</del>
            </p>
          )}
          {ligne.sorte === "ajoute" && <p className="text-second text-encre-2">{ligne.apres === 0 ? "Se place au début du devis" : `Se place après le poste ${ligne.apres}`}</p>}

          {ligne.sorte === "modifie" && <Calcul avant={ligne.avant} apres={ligne.apres} prixADonner={aDonnerPrix && garde} prixTape={prixValable} />}
          {ligne.sorte === "modifie" && phraseDOption(ligne) && <p className="text-second font-semibold text-encre">{phraseDOption(ligne)}</p>}
          {ligne.sorte === "retire" && (
            <p className="text-courant text-encre-2">
              <del>
                {nombre(ligne.avant.quantite ?? 0)} {uniteLue(ligne.avant.unite)} {ligne.avant.total !== null ? `= ${formatAmount(ligne.avant.total)}` : ""}
              </del>{" "}
              · sort du devis
            </p>
          )}
          {ligne.sorte === "ajoute" && !aDonnerQuantite && <Calcul avant={null} apres={ligne.poste} prixADonner={aDonnerPrix && garde} prixTape={prixValable} />}
          {ligne.sorte === "ajoute" && phraseDOption(ligne) && <p className="text-second font-semibold text-encre">{phraseDOption(ligne)}</p>}

          {/* Quantité inconnue d'un poste ajouté : elle se donne ici, avant « Appliquer » (le serveur n'écrit jamais un poste sans
              quantité). Décoché, le poste ne bloque plus rien. */}
          {ligne.sorte === "ajoute" && aDonnerQuantite && garde && (
            <div className="mt-1 grid max-w-md grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
              <div>
                <label htmlFor={qId} className="mx-1 mb-1 block text-second font-semibold text-presse">
                  Quantité{unite ? ` en ${uniteLue(unite)}` : ""}
                </label>
                <input
                  id={qId}
                  inputMode="decimal"
                  value={choix.quantites[cle] ?? ""}
                  onChange={(e) => onQuantite(e.target.value)}
                  placeholder="à donner"
                  aria-invalid={erreurs[cle] ? true : undefined}
                  aria-describedby={erreurs[cle] ? `${qId}-erreur` : undefined}
                  className={cn(CHAMP_RELECTURE, erreurs[cle] ? "border-erreur" : (choix.quantites[cle] ?? "").trim() ? "border-filet-fort" : "border-presse-point")}
                />
              </div>
              <p className="pb-3 text-courant text-encre-2">× {ligne.poste.prix !== null ? formatAmount(ligne.poste.prix) : <b className="text-presse">prix à donner</b>}</p>
              {erreurs[cle] && (
                <p id={`${qId}-erreur`} className="col-span-2 mx-1 text-second font-semibold text-erreur">
                  {erreurs[cle]}
                </p>
              )}
            </div>
          )}

          {apres?.article && ligne.sorte !== "retire" && ligne.prix === "bibliotheque" && (
            <p className="flex items-start gap-1.5 text-second text-encre-2">
              <Library aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
              <span className="line-clamp-2" title={apres.article.designation}>
                Votre bibliothèque : {apres.article.designation}
              </span>
            </p>
          )}
          {aDonnerPrix && garde && (
            <div className="mt-1 flex flex-col gap-1.5">
              <p className="flex items-start gap-1.5 text-second font-semibold text-presse">
                <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
                <span>
                  {prixDOption
                    ? "Pas de prix de votre bibliothèque pour ce poste. C'est une option : son prix est obligatoire, tapez-le ici."
                    : "Pas de prix de votre bibliothèque pour ce poste : tapez-le ici, ou donnez-le plus tard dans le devis."}
                </span>
              </p>
              <label htmlFor={pId} className="mx-1 block text-second font-semibold text-encre-2">
                Prix CHF{unite ? ` ${parUnite(unite)}` : ""}
                {prixDOption ? "" : " (facultatif)"}
              </label>
              <input
                id={pId}
                inputMode="decimal"
                value={choix.prix[cle] ?? ""}
                onChange={(e) => onPrix(e.target.value)}
                placeholder={prixDOption ? undefined : "Plus tard"}
                required={prixDOption || undefined}
                aria-invalid={erreurs[`prix-${cle}`] ? true : undefined}
                aria-describedby={erreurs[`prix-${cle}`] ? `${pId}-erreur` : undefined}
                className={cn(
                  CHAMP_RELECTURE,
                  "max-w-48",
                  erreurs[`prix-${cle}`] ? "border-erreur" : prixDOption && !(choix.prix[cle] ?? "").trim() ? "border-presse-point" : "border-filet-fort",
                )}
              />
              {erreurs[`prix-${cle}`] && (
                <p id={`${pId}-erreur`} className="mx-1 text-second font-semibold text-erreur">
                  {erreurs[`prix-${cle}`]}
                </p>
              )}
            </div>
          )}
          {ligne.sorte !== "retire" && ligne.quantite === "postes" && <p className="text-second text-encre-2">Quantité reprise des postes du devis.</p>}
          {ligne.sorte !== "retire" && ligne.quantite === "consigne" && <p className="text-second text-encre-2">Quantité de votre demande.</p>}
          {ligne.raison && (
            <p className="flex items-start gap-1.5 text-second text-encre-2">
              <Sparkles aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
              <span>{ligne.raison}</span>
            </p>
          )}
        </div>
      </div>
      {avecCase && (
        <button
          type="button"
          role="checkbox"
          aria-checked={garde}
          onClick={onBasculer}
          className="flex min-h-14 w-full items-center gap-3.5 border-t border-filet px-3.5 py-2 text-left text-courant font-semibold hover:bg-carte-2/60"
        >
          <span aria-hidden className={cn("grid size-10 shrink-0 place-items-center rounded-full transition-colors motion-reduce:transition-none", garde ? "bg-action text-sur-action" : "bg-carte shadow-[inset_0_0_0_2px_var(--filet-fort)]")}>
            {garde && <Check className="size-5 stroke-[2.6]" />}
          </span>
          {verbe}
        </button>
      )}
    </article>
  );
}

/** Les changements, chacun dans sa carte : le poste visé d'abord, puis les postes liés sous leur titre. */
export function ListeDesChangements({ c, proposition }: { c: Consigne; proposition: Proposition }) {
  const lignes = proposition.changements;
  const { principaux, lies } = groupesDeLaRelecture(lignes);
  const cases = avecCases(lignes);
  const ecartes = new Set(c.choix.ecartes);
  const erreurs = c.relecture?.erreurs ?? {};
  const carte = ({ index, ligne }: { index: number; ligne: LigneChangee }) => (
    <CarteChangement
      key={index}
      index={index}
      ligne={ligne}
      garde={!ecartes.has(index)}
      case={cases}
      choix={c.choix}
      erreurs={erreurs}
      onBasculer={() => c.setChoix((x) => ({ ...x, ecartes: x.ecartes.includes(index) ? x.ecartes.filter((i) => i !== index) : [...x.ecartes, index] }))}
      onQuantite={(t) => c.setChoix((x) => ({ ...x, quantites: { ...x.quantites, [String(index)]: t } }))}
      onPrix={(t) => c.setChoix((x) => ({ ...x, prix: { ...x.prix, [String(index)]: t } }))}
    />
  );
  return (
    <div className="flex flex-col gap-3">
      {principaux.map(carte)}
      {lies.length > 0 && (
        <>
          <h3 className="mx-1 mt-2 text-titre-carte font-bold">Postes liés</h3>
          <p className="-mt-2 mx-1 text-second text-encre-2">L&apos;IA les propose avec ce poste : gardez ceux que vous voulez.</p>
          {lies.map(carte)}
        </>
      )}
    </div>
  );
}

/** Le haut de la relecture : la demande, ce qui change en une phrase, les prix et quantités à donner, ce que l'IA n'a pas fait. */
function EnTeteRelecture({ c, proposition, colonne = false }: { c: Consigne; proposition: Proposition; colonne?: boolean }) {
  const pastilles = pastillesDeLaRelecture(proposition.changements);
  const { options } = prixEncoreADonner(proposition.changements);
  // La demande telle que le patron l'a donnée (après une question : la demande de départ, puis sa réponse).
  const demande = c.etat.etat === "prete" ? c.etat : { consigne: proposition.consigne };
  return (
    <div className="flex flex-col gap-3">
      <BlocDemande libelle={libelleDeLaDemande(proposition.portee)} e={demande} lignes={colonne ? 3 : 6} />
      <div>
        <p className="mx-1 text-titre-carte font-bold">{resumeDesChangements(proposition.changements)}</p>
        {pastilles.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {pastilles.map((t) => (
              <Pastille key={t} ton="presse">
                {t}
              </Pastille>
            ))}
          </div>
        )}
        {options > 0 && <p className="mx-1 mt-2 text-second text-encre-2">{OPTION_HORS_TOTAL}</p>}
        {avecCases(proposition.changements) && <p className="mx-1 mt-2 text-second text-encre-2">Décochez ce que vous ne voulez pas. Le total suit.</p>}
      </div>
      {/* La colonne de droite reste plus courte que l'écran (elle reste en place pendant le défilement) : ce que l'IA n'a pas
          fait se lit en tête de la liste des changements, à gauche. */}
      {!colonne && <NonFait liste={proposition.nonFait} />}
      {/* Une demande sur un poste dont une partie allait au-delà : la refaire sur tout le devis (remplace cette proposition). */}
      {!colonne && <ToutLeDevis c={c} />}
      <span className="sr-only">{c.enCours ? "Un instant…" : ""}</span>
    </div>
  );
}

/** Ce que l'IA n'a pas pu faire, et les changements écartés par le contrôle du serveur (une phrase chacun). */
function NonFait({ liste }: { liste: string[] }) {
  if (liste.length === 0) return null;
  return (
    <div className="rounded-tuile bg-carte-2 px-4 py-3">
      <p className="text-second font-bold">Ce que l&apos;IA n&apos;a pas fait</p>
      <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-second text-encre-2">
        {liste.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </div>
  );
}

/** Le pied de la relecture : le nouveau total qui suit les cases, « Appliquer » (ou sa raison), « Annuler ». */
function PiedRelecture({ c, proposition }: { c: Consigne; proposition: Proposition }) {
  const r = c.relecture;
  if (!r) return null;
  // Une quantité qui manque bloque déjà « Appliquer » (sa raison est dite juste dessous) : le total ne le répète pas. Les prix
  // à donner se comptent comme dans l'en-tête : ceux du devis de base (le total les attend) et ceux d'option, dits à part.
  const sans = ceQueLeTotalNeComptePas(r.totaux, r.bouton.disponible ? quantitesEncoreADonner(proposition.changements, c.choix) : 0, prixEncoreADonner(proposition.changements, c.choix).options);
  const raison = !r.bouton.disponible ? r.bouton.raison : null;
  // Fenêtre basse (clavier ouvert sur Android, petit téléphone, fenêtre réduite) : le pied se resserre pour rendre la place à
  // la liste des changements. « Nouveau total » et « TVA comprise » sur une ligne, la raison du blocage sur une ligne (le texte
  // entier reste lu par le lecteur d'écran et au survol), « Annuler » à côté du bouton. Rien n'est retiré.
  return (
    <div className="flex flex-col gap-2 [@media(max-height:640px)]:gap-1.5">
      <div className="flex items-start justify-between gap-3 px-1">
        <div className="min-w-0">
          <p className="text-titre-carte font-bold [@media(max-height:640px)]:inline [@media(max-height:640px)]:text-courant">Nouveau total</p>
          <p className="text-second text-encre-2 [@media(max-height:640px)]:ml-1.5 [@media(max-height:640px)]:inline">TVA comprise</p>
          {sans && <p className="text-second font-semibold text-presse [@media(max-height:640px)]:hidden">{sans}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p aria-live="polite" className="text-[22px] leading-tight font-extrabold whitespace-nowrap [@media(max-height:640px)]:text-[19px]">
            CHF {formatAmount(r.totaux.gross)}
          </p>
          <p className="text-second whitespace-nowrap text-encre-2">avant : {formatAmount(r.avant.gross)}</p>
        </div>
      </div>
      {/* Fenêtre basse : ce que le total ne compte pas, sur toute la largeur (une ligne au lieu de deux sous « Nouveau total »). */}
      {sans && <p className="hidden px-1 text-second font-semibold text-presse [@media(max-height:640px)]:-mt-1 [@media(max-height:640px)]:block">{sans}</p>}
      {raison && (
        <p title={raison} className="px-1 text-second font-semibold text-presse [@media(max-height:640px)]:truncate">
          {raison}
        </p>
      )}
      <Erreur texte={c.erreur} />
      <div className="flex flex-col gap-2 [@media(max-height:640px)]:flex-row-reverse [@media(max-height:640px)]:items-center">
        <Bouton large enCours={c.enCours} disabled={!r.bouton.disponible} onClick={c.appliquer} className="[@media(max-height:640px)]:min-h-12 [@media(max-height:640px)]:flex-1 [@media(max-height:640px)]:px-4 [@media(max-height:640px)]:text-courant">
          {r.bouton.texte}
        </Bouton>
        <Bouton large variante="discret" taille="compacte" disabled={c.enCours} onClick={() => c.annuler()} className="[@media(max-height:640px)]:w-auto [@media(max-height:640px)]:px-3">
          Annuler
        </Bouton>
      </div>
    </div>
  );
}

/** Les boutons du bas de chaque état (panneau au téléphone, carte de la colonne sur ordinateur). */
function Pied({ c, dansLaColonne }: { c: Consigne; dansLaColonne: boolean }) {
  const e = c.etat;
  switch (c.phase) {
    case "saisie":
      return (
        <div className="flex flex-col gap-2">
          <Bouton large enCours={c.enCours} disabled={!c.texte.trim()} onClick={c.lancer}>
            {texteDuBoutonPreparer(c.portee)}
          </Bouton>
        </div>
      );
    case "travail":
      return (
        <div className="flex flex-col gap-2">
          {!dansLaColonne && (
            <Bouton large variante="secondaire" onClick={c.fermer}>
              Fermer, l&apos;IA continue
            </Bouton>
          )}
          <Bouton large variante="discret" taille="compacte" enCours={c.enCours} onClick={() => c.annuler(true)}>
            Arrêter l&apos;IA
          </Bouton>
        </div>
      );
    case "question":
      return (
        <div className="flex flex-col gap-2">
          <Bouton large enCours={c.enCours} disabled={!c.reponse.trim()} onClick={c.repondre}>
            Envoyer ma réponse
          </Bouton>
          <Bouton large variante="discret" taille="compacte" disabled={c.enCours} onClick={() => c.annuler()}>
            Annuler
          </Bouton>
        </div>
      );
    case "relecture":
      return e.etat === "prete" ? <PiedRelecture c={c} proposition={e.proposition} /> : null;
    case "perimee":
      return (
        <div className="flex flex-col gap-2">
          <Bouton large enCours={c.enCours} onClick={c.refaire}>
            Refaire avec la même demande
          </Bouton>
          <Bouton large variante="discret" taille="compacte" disabled={c.enCours} onClick={() => c.annuler()}>
            Annuler
          </Bouton>
        </div>
      );
    case "sans_effet":
      return (
        <div className="flex flex-col gap-2">
          {/* La demande sur un poste allait au-delà : « Le faire sur tout le devis » d'abord (un nouvel appel, sur ce geste). */}
          {c.offreToutLeDevis && (
            <Bouton large enCours={c.enCours} onClick={c.toutLeDevis}>
              Le faire sur tout le devis
            </Bouton>
          )}
          <Bouton large variante={c.offreToutLeDevis ? "secondaire" : "principal"} disabled={c.enCours} onClick={c.changerLaDemande}>
            Changer la demande
          </Bouton>
          <Bouton large variante="discret" taille="compacte" onClick={c.ecarter}>
            Fermer
          </Bouton>
        </div>
      );
    case "echec":
      return (
        <div className="flex flex-col gap-2">
          {c.porteeConnue && e.etat === "echec" && (
            <Bouton large enCours={c.enCours} onClick={c.refaire}>
              Réessayer
            </Bouton>
          )}
          <Bouton large variante="secondaire" onClick={c.changerLaDemande}>
            Changer la demande
          </Bouton>
          <Bouton large variante="discret" taille="compacte" onClick={c.ecarter}>
            Fermer
          </Bouton>
        </div>
      );
    default:
      return null;
  }
}

function Corps({ c, compacte = false }: { c: Consigne; compacte?: boolean }) {
  const e = c.etat;
  switch (c.phase) {
    case "saisie":
      return <Saisie c={c} compacte={compacte} />;
    case "travail":
      return <Travail c={c} />;
    case "question":
      return <Question c={c} />;
    case "relecture":
      return e.etat === "prete" ? (
        <div className="flex flex-col gap-4">
          <EnTeteRelecture c={c} proposition={e.proposition} />
          <ListeDesChangements c={c} proposition={e.proposition} />
        </div>
      ) : null;
    case "perimee":
      return <Perimee c={c} />;
    case "sans_effet":
      return <SansEffet c={c} />;
    case "echec":
      return <Echec c={c} />;
    default:
      return null;
  }
}

/** Le titre du panneau, selon ce qu'il montre. */
export function titreDuPanneau(c: Pick<Consigne, "phase" | "portee" | "etat">): string {
  if (c.phase === "relecture" && c.etat.etat === "prete") return titreDeLaRelecture(c.etat.proposition);
  return titreDeLaSaisie(c.portee);
}

/**
 * Le panneau (téléphone, ordinateur moyen ; sur ordinateur large, seulement pour un poste ou des ajouts). `onRevenirAuPoste` :
 * ouvert depuis le panneau d'un poste, « Revenir au poste » y ramène tant que rien n'est parti.
 */
export function PanneauConsigne({ c, ouvert, onRevenirAuPoste }: { c: Consigne; ouvert: boolean; onRevenirAuPoste?: (() => void) | null }) {
  const intro = c.phase === "saisie" ? (c.entree.sorte === "poste" ? c.entree.designation : introDeLaSaisie(c.portee)) : undefined;
  return (
    <Panneau
      ouvert={ouvert}
      onFermer={c.fermer}
      titre={titreDuPanneau(c)}
      intro={intro}
      verrouille={c.enCours}
      pied={
        <div className="flex flex-col gap-2">
          <Pied c={c} dansLaColonne={false} />
          {c.phase === "saisie" && onRevenirAuPoste && (
            <Bouton large variante="discret" taille="compacte" onClick={onRevenirAuPoste}>
              Revenir au poste
            </Bouton>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-3.5 pb-2">
        <Avis texte={c.avis} />
        <Corps c={c} />
      </div>
    </Panneau>
  );
}

/**
 * Sur ordinateur large : la carte « Modifier avec l'IA » de la colonne de droite, sous le total. La demande s'y écrit ; le
 * travail, la question et le total de la relecture s'y lisent ; les changements d'une demande sur tout le devis prennent la
 * place de la liste des postes (CarteRelectureColonne).
 */
export function CarteConsigneColonne({ c }: { c: Consigne }) {
  const e = c.etat;
  // Un poste ou des ajouts : la relecture est dans le panneau ; la carte dit seulement qu'elle attend.
  const ailleurs = c.phase === "relecture" && !c.dansLaColonne && e.etat === "prete";
  // La saisie d'un poste ou d'ajouts vit dans son panneau : la carte garde la demande sur tout le devis.
  const saisieAilleurs = c.phase === "saisie" && c.entree.sorte !== "devis";
  return (
    <Carte titre="Modifier avec l'IA" id="consigne-colonne-carte" className="scroll-mt-4">
      <div className="flex flex-col gap-3.5 px-[18px] pt-1 pb-3">
        {/* Une entrée (un poste, des ajouts) touchée pendant qu'une demande sur tout le devis attend ici : la phrase le dit. */}
        {c.dansLaColonne && <Avis texte={c.avis} />}
        {ailleurs ? (
          <>
            <BlocDemande libelle={libelleDeLaDemande(e.proposition.portee)} e={e} />
            <p className="text-titre-carte font-bold">{resumeDesChangements(e.proposition.changements)}</p>
            <Bouton large onClick={c.voir}>
              Voir les changements
            </Bouton>
          </>
        ) : c.phase === "relecture" && e.etat === "prete" ? (
          <>
            <EnTeteRelecture c={c} proposition={e.proposition} colonne />
            <PiedRelecture c={c} proposition={e.proposition} />
          </>
        ) : saisieAilleurs ? (
          <p className="text-courant text-encre-2">{titreDeLaSaisie(c.portee)} : la demande s&apos;écrit dans le panneau ouvert.</p>
        ) : (
          <>
            <Corps c={c} compacte />
            <Pied c={c} dansLaColonne />
          </>
        )}
      </div>
    </Carte>
  );
}

/** Sur ordinateur large, une demande sur tout le devis : ses changements à la place de la liste des postes. */
export function CarteRelectureColonne({ c }: { c: Consigne }) {
  const e = c.etat;
  if (!(c.dansLaColonne && c.phase === "relecture" && e.etat === "prete")) return null;
  const n = e.proposition.changements.length;
  return (
    <Carte titre="Ce que l'IA propose" compteur={`${n} ${n === 1 ? "changement" : "changements"}`}>
      <p className="px-[18px] pb-3 text-second text-encre-2">Rien ne change tant que vous n&apos;avez pas appliqué. Les postes du devis reviennent ici ensuite.</p>
      <div className="flex flex-col gap-3 px-3 pb-2">
        <NonFait liste={e.proposition.nonFait} />
        <ListeDesChangements c={c} proposition={e.proposition} />
      </div>
    </Carte>
  );
}

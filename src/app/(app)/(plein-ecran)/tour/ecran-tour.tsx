"use client";

import { Building2, Check, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { titreAffiche } from "@/chantiers/aujourdhui";
import type { LigneChantier } from "@/chantiers/rail";
import {
  apresGeste,
  boutonsDuTour,
  courante,
  debutTour,
  echeanceCarte,
  estFini,
  passer,
  questionDuTour,
  sorteEnClair,
  texteAvancement,
  texteFin,
  traits,
  type DecisionDuTour,
} from "@/chantiers/tour";
import { Bouton, BoutonLien } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import { iconeDuMetier } from "@/kit/icone-entreprise";
import { couperAuMot, NoteChiffre } from "@/kit/notes";
import { useDecisions, type EntrepriseCourte, type ListeDecidable } from "../../_decisions/decisions";
import { notesADecider } from "../../_decisions/raison";

// L'écran du tour (maquette D, captures d-tel-4, 4b, 4c, 4d, 4e) : en haut « Quitter » (toujours là) et « 4 sur 12 », la barre
// d'avancement ; la carte de la décision (ce que c'est et où, l'échéance, ce qui se fait, les entreprises avec leur note, qui
// l'a déposé) ; la question ; deux ou trois gros boutons en bas. Les gestes passent par le module des décisions : « Garder »
// (avec « Toutes », le panneau demande pour qui), « Écarter » (le panneau des raisons), « Plus tard » (le panneau des dates) ;
// le message de chaque geste porte « Annuler ». Le tour avance quand la décision est écrite ; « Passer » n'écrit rien.

export function EcranTour({
  jour,
  tour,
  encore,
  reste,
  entreprises,
  lu,
}: {
  jour: string;
  tour: DecisionDuTour[];
  /** Ce qui reste à décider dans la lecture (relue après chaque geste) : une décision prise ailleurs se saute. */
  encore: string[];
  /** Le nombre de Nouveau (phrase du matin, carte « À trier ») ; null : lecture manquée. */
  reste: number | null;
  entreprises: EntrepriseCourte[];
  lu: boolean;
}) {
  const { garder, ecarter, plusTard, plusTardPossible, etatDe, cochees, noms, idChoisie, erreurDe, decidable } = useDecisions();
  // Le tour est figé à l'ouverture : la page relue après un geste ne change ni l'ordre ni le nombre.
  const [decisions] = useState(tour);
  const [etat, setEtat] = useState(() => debutTour(tour.map((d) => d.ligne.cle)));
  const cle = courante(etat);
  const enCours = decisions.find((d) => d.ligne.cle === cle) ?? null;
  const place = cle ? etatDe(cle) : null;

  // La décision montrée est écrite (garder, écarter, plus tard, réponse du serveur reçue) : la suivante. Elle a été prise
  // ailleurs entre-temps (plus rien à décider dans la lecture relue) : elle se saute. Mise à jour pendant le rendu (l'état
  // suit ce que le module des décisions dit), jamais une écriture.
  if (cle && ((place && !place.enCours) || (!place && !encore.includes(cle)))) setEtat(apresGeste(etat, cle));

  // Le focus suit la décision montrée (lecteurs d'écran, clavier) : la question est lue à chaque changement.
  const question = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    question.current?.focus();
  }, [cle]);

  if (!lu) {
    return (
      <Cadre etat={null}>
        <Fin titre="Le tour n'a pas pu être préparé." texte="Les chantiers n'ont pas pu être lus. Rien n'est perdu : revenez à l'accueil et réessayez." passees={null} reste={0} />
      </Cadre>
    );
  }
  if (decisions.length === 0 || estFini(etat) || !enCours) {
    const fin = texteFin({ reste: reste ?? 0, passees: etat.passees.length, vide: decisions.length === 0 });
    return (
      <Cadre etat={decisions.length === 0 ? null : etat}>
        <Fin titre={fin.titre} texte={fin.texte} passees={fin.passees} reste={reste ?? 0} />
      </Cadre>
    );
  }

  const ligne = enCours.ligne;
  const liste: ListeDecidable = ligne.listes.includes("offres_a_decider") ? "decider" : "trier";
  const index = etat.position;
  const boutons = boutonsDuTour(enCours.sorte, plusTardPossible(ligne));
  const choisie = idChoisie ? (entreprises.find((e) => e.id === idChoisie)?.court ?? null) : null;
  const texteQuestion = questionDuTour(enCours.sorte, { choisie, cochees: noms(cochees(ligne)) });
  const ecrit = Boolean(place);
  const erreur = erreurDe(ligne.cle);
  // La base dit « encore à décider » (la règle de Nouveau) ; le module des décisions refuse un geste quand aucune entreprise de
  // l'écran n'est sans décision (resteADecider). Les deux s'accordent sur les données connues ; s'ils divergent un jour, la
  // carte ne montre pas de boutons sans effet : elle le dit, et « Suivante » passe sans rien écrire.
  const sansGeste = !ecrit && !decidable(ligne);

  return (
    <Cadre etat={etat}>
      <CarteDecision ligne={ligne} jour={jour} entreprises={entreprises} idChoisie={idChoisie} />
      <h2 ref={question} tabIndex={-1} className="px-5 pt-6 text-[24px] leading-tight font-bold tracking-[-0.01em] text-encre outline-none">
        {texteQuestion}
      </h2>
      {erreur && (
        <p role="alert" className="mx-5 mt-2 text-courant font-semibold text-erreur">
          {erreur}
        </p>
      )}
      {sansGeste && <p className="mx-5 mt-2 text-courant text-encre-2">{TEXTE_SANS_GESTE}</p>}
      {/* Les réponses en bas, sous le pouce ; elles restent visibles sur une petite hauteur d'écran. */}
      {sansGeste ? (
        <div className="sticky bottom-0 mt-auto flex flex-col gap-2.5 bg-fond px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {ligne.projectId && (
            <BoutonLien href={`/chantiers/${ligne.projectId}?depuis=accueil`} large variante="secondaire" className="min-h-14 text-[18px]">
              Ouvrir le chantier
            </BoutonLien>
          )}
          <Bouton large className="min-h-14 text-[18px]" onClick={() => setEtat(passer(etat, ligne.cle))}>
            Suivante
          </Bouton>
        </div>
      ) : (
      <div className="sticky bottom-0 mt-auto flex flex-col gap-2.5 bg-fond px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <Bouton large className="min-h-14 text-[18px]" disabled={ecrit} onClick={() => garder(ligne, index, liste)}>
          {boutons.oui}
        </Bouton>
        <div className="flex gap-2.5">
          <Bouton large variante="secondaire" className="min-h-14 flex-1 text-[18px]" disabled={ecrit} onClick={() => ecarter(ligne, index, liste)}>
            {boutons.non}
          </Bouton>
          <Bouton
            large
            variante="secondaire"
            className="min-h-14 flex-1 text-[18px]"
            disabled={ecrit}
            onClick={() => (boutons.troisieme.geste === "plus_tard" ? plusTard(ligne, index, liste) : setEtat(passer(etat, ligne.cle)))}
          >
            {boutons.troisieme.texte}
          </Bouton>
        </div>
      </div>
      )}
    </Cadre>
  );
}

/** Une ligne du tour sur laquelle le module des décisions n'a plus de geste (toutes les entreprises de l'écran ont décidé). */
export const TEXTE_SANS_GESTE = "Vos entreprises ont déjà décidé pour ce chantier : rien à décider d'ici. Ouvrez-le pour voir où il en est.";

/** Le haut du tour (« Quitter », « 4 sur 12 », la barre d'avancement), puis l'écran ; etat null : ni nombre ni barre. */
function Cadre({ etat, children }: { etat: ReturnType<typeof debutTour> | null; children: React.ReactNode }) {
  return (
    <div className="flex min-h-[calc(100dvh-env(safe-area-inset-top)-1.5rem)] flex-1 flex-col">
      <div className="flex items-center gap-3 px-4 pt-2">
        {/* « Quitter » toujours visible : ce qui est décidé reste décidé, le reste attend dans les listes. */}
        <Link
          href="/"
          className="inline-flex min-h-12 items-center gap-1.5 rounded-full bg-carte pr-4 pl-3 text-courant font-bold text-encre shadow-carte hover:bg-carte-2 focus-visible:outline-3 focus-visible:outline-focus"
        >
          <X aria-hidden className="size-5 stroke-2" />
          Quitter
        </Link>
        {etat && etat.cles.length > 0 && (
          <span aria-live="polite" className="ml-auto text-courant font-bold text-encre-2 tabular-nums">
            {texteAvancement(etat)}
          </span>
        )}
      </div>
      {etat && etat.cles.length > 0 && (
        <div aria-hidden className="flex gap-1 px-4 pt-3.5">
          {traits(etat).map((t, k) => (
            <i key={k} className={cn("h-[5px] flex-1 rounded-full", t === "fait" ? "bg-action" : t === "courant" ? "bg-encre" : "bg-carte-2")} />
          ))}
        </div>
      )}
      {children}
    </div>
  );
}

/** La carte de la décision : « Appel d'offres, GE » et l'échéance, le lieu, ce qui se fait, les entreprises et leur note, qui. */
function CarteDecision({ ligne, jour, entreprises, idChoisie }: { ligne: LigneChantier; jour: string; entreprises: EntrepriseCourte[]; idChoisie: string | null }) {
  const echeance = echeanceCarte(ligne, jour);
  const lieu = ligne.commune ?? titreAffiche(ligne) ?? "Chantier";
  const objet = ligne.titreCourt?.trim() || titreAffiche(ligne);
  const parId = new Map(entreprises.map((e) => [e.id, e]));
  // Avec une entreprise choisie : sa note et sa raison ; avec « Toutes » : les entreprises encore à décider, les mieux notées
  // d'abord (tout est montré, avec une note sur 5 : le patron décide).
  const notes = idChoisie ? ligne.notes.filter((n) => n.entreprise === idChoisie) : [...notesADecider(ligne)].sort((a, b) => (b.note ?? -1) - (a.note ?? -1));
  const raison = idChoisie ? notes[0]?.raison : null;
  const qui = ligne.architecte?.trim() || ligne.client?.trim() || null;
  return (
    <article className="mx-4 mt-[18px] rounded-[28px] bg-carte px-5 pt-5 pb-[18px] shadow-carte">
      <div className="flex items-center justify-between gap-2.5 text-[15px] font-semibold text-encre-2">
        <span className="min-w-0">{sorteEnClair(ligne)}</span>
        {echeance && (
          <span className={cn("shrink-0 rounded-full px-3 py-1 font-bold whitespace-nowrap", echeance.presse ? "bg-presse-fond text-presse" : "bg-carte-2 text-encre")}>{echeance.texte}</span>
        )}
      </div>
      <h1 className="mt-2.5 text-[30px] leading-[1.1] font-extrabold tracking-[-0.02em] text-encre [overflow-wrap:anywhere]">{lieu}</h1>
      {objet && objet !== lieu && <p className="mt-2 text-[17px] leading-[1.45] text-encre">{objet.replace(/\.?$/, ".")}</p>}
      {notes.length > 0 && (
        <ul className="flex flex-wrap gap-2 pt-3.5" aria-label="Entreprises concernées et leur note">
          {notes.map((n) => {
            const e = parId.get(n.entreprise);
            const Icone = e ? iconeDuMetier(e.material) : null;
            return (
              <li
                key={n.entreprise}
                className={cn("inline-flex min-h-11 items-center gap-2 rounded-full py-1.5 pr-2 pl-3.5 text-courant font-semibold", (n.note ?? 0) >= 4 ? "bg-action-douce text-action-texte" : "bg-carte-2 text-encre")}
              >
                {Icone && <Icone aria-hidden className="size-5 stroke-2" />}
                {e?.court ?? n.nomCourt}
                <NoteChiffre note={n.note} className="bg-carte" />
              </li>
            );
          })}
        </ul>
      )}
      {raison && <p className="pt-2 text-second text-encre-2">{couperAuMot(raison)}</p>}
      {qui && (
        <p className="mt-4 flex items-center gap-2.5 border-t border-filet pt-3.5 text-[15px] text-encre-2">
          <Building2 aria-hidden className="size-5 shrink-0 stroke-2" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{qui}</span>
        </p>
      )}
    </article>
  );
}

/** La fin (capture d-tel-4d) : « Le plus pressé est fait. », ce qui reste, puis « Revenir à l'accueil » et « Voir la liste ». */
function Fin({ titre, texte, passees, reste }: { titre: string; texte: string; passees: string | null; reste: number }) {
  const titreRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    titreRef.current?.focus();
  }, []);
  return (
    <>
      <div className="px-6 pt-10">
        <span className="mb-[22px] flex size-[72px] items-center justify-center rounded-full bg-action text-sur-action">
          <Check aria-hidden className="size-[34px] stroke-[2.6]" />
        </span>
        <h1 ref={titreRef} tabIndex={-1} className="text-[30px] leading-[1.1] font-extrabold tracking-[-0.02em] text-encre outline-none">
          {titre}
        </h1>
        <p className="mt-3 text-[18px] leading-[1.45] text-encre-2">{texte}</p>
        {passees && <p className="mt-2 text-courant text-encre-2">{passees}</p>}
      </div>
      <div className="sticky bottom-0 mt-auto flex flex-col gap-2.5 bg-fond px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <BoutonLien href="/" large className="min-h-14 text-[18px]">
          Revenir à l&apos;accueil
        </BoutonLien>
        {reste > 0 && (
          <BoutonLien href="/chantiers?etape=nouveau" large variante="secondaire" className="min-h-14 text-[18px]">
            Voir la liste
          </BoutonLien>
        )}
      </div>
    </>
  );
}

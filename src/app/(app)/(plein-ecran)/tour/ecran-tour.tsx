"use client";

import { Building2, Check, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { titreAffiche } from "@/chantiers/aujourdhui";
import type { LigneDuTour } from "@/chantiers/lecture-tour";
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
  deposantEnClair,
  appuiPermisDansLeTour,
  carteFaite,
  boutonEnCours,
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
import { hauteurAReserver } from "../../_outils/reserve-barre";
import { useDecisions, type EntrepriseCourte, type ListeDecidable } from "../../_decisions/decisions";
import { textePasse } from "../../_decisions/message-geste";
import { useMessage } from "@/kit/message";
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
  fraiches,
  reste,
  entreprises,
  lu,
}: {
  jour: string;
  tour: DecisionDuTour[];
  /** Ce qui reste à décider dans la lecture (relue après chaque geste) : une décision prise ailleurs se saute. */
  encore: string[];
  /** Les lignes relues après chaque geste (décisions à jour) : la carte affichée prend la sienne. */
  fraiches: LigneDuTour[];
  /** Les nombres de la phrase du matin (chantiers à trier, appels d'offres à décider), relus après chaque geste ; null : lecture
   * manquée (la fin ne dit alors aucun nombre, jamais « Tout est trié »). */
  reste: { aTrier: number; offres: number } | null;
  entreprises: EntrepriseCourte[];
  lu: boolean;
}) {
  const { garder, ecarter, plusTard, plusTardPossible, etatDe, cochees, noms, idChoisie, erreurDe, decidable } = useDecisions();
  const router = useRouter();
  const montrer = useMessage();
  // Le tour est figé à l'ouverture : la page relue après un geste ne change ni l'ordre ni le nombre.
  const [decisions] = useState(tour);
  // Le tour a été lu à l'ouverture : une relecture manquée ensuite (après un geste) ne le défait pas.
  const [luALOuverture] = useState(lu);
  const [etat, setEtat] = useState(() => debutTour(tour.map((d) => d.ligne.cle)));
  const cle = courante(etat);
  const enCours = decisions.find((d) => d.ligne.cle === cle) ?? null;
  const place = cle ? etatDe(cle) : null;

  // La décision montrée est écrite (garder, écarter, plus tard, réponse du serveur reçue) : la suivante. Elle a été prise
  // ailleurs entre-temps (plus rien à décider dans la lecture relue, et seulement si la relecture a réussi : une relecture
  // manquée ne fait jamais sauter de cartes) : elle se saute. Mise à jour pendant le rendu, jamais une écriture.
  if (cle && carteFaite({ ecrite: Boolean(place), enCours: Boolean(place?.enCours), relue: lu, encoreADecider: encore.includes(cle) })) setEtat(apresGeste(etat, cle));

  // Le focus suit la décision montrée (lecteurs d'écran, clavier) : la question est lue à chaque changement, et ramenée à
  // l'écran au-dessus de la barre des réponses (scroll-margin : la carte peut la pousser dessous sur un petit téléphone).
  // L'heure du changement de carte : les appuis sur les réponses sont ignorés un instant (appuiPermisDansLeTour).
  const question = useRef<HTMLHeadingElement>(null);
  const carteDepuis = useRef(0);
  useEffect(() => {
    carteDepuis.current = Date.now();
    const q = question.current;
    if (!q) return;
    q.focus({ preventScroll: true });
    q.scrollIntoView({ block: "nearest" });
  }, [cle]);
  /** Un appui sur les réponses compte-t-il ? Seulement passé l'instant qui suit un changement de carte (lu au moment de l'appui). */
  const permis = () => appuiPermisDansLeTour(carteDepuis.current, Date.now());

  if (!lu && !luALOuverture) {
    return (
      <Cadre etat={null}>
        <Fin titre="Le tour n'a pas pu être préparé." texte="Les chantiers n'ont pas pu être lus. Rien n'est perdu : revenez à l'accueil et réessayez." passees={null} liste={false} reussi={false} />
      </Cadre>
    );
  }
  if (decisions.length === 0 || estFini(etat) || !enCours) {
    const fin = texteFin({ reste: reste?.aTrier ?? 0, offres: reste?.offres ?? 0, decidees: etat.decidees.length, passees: etat.passees.length, vide: decisions.length === 0 });
    return (
      <Cadre etat={decisions.length === 0 ? null : etat}>
        <Fin
          titre={fin.titre}
          // Sans les nombres du jour (lecture manquée), aucun nombre ; « Rien n'a été décidé » dit toujours ce qui reviendra.
          texte={reste || !fin.reussi ? fin.texte : "Ce qui reste attend dans la liste."}
          passees={fin.passees}
          liste={!reste || reste.aTrier + reste.offres > 0}
          reussi={fin.reussi}
        />
      </Cadre>
    );
  }

  // La ligne relue après le dernier geste quand la base la rend encore (décisions à jour), sinon celle de l'ouverture.
  const ligne: LigneChantier = fraiches.find((l) => l.cle === enCours.ligne.cle) ?? enCours.ligne;
  const liste: ListeDecidable = ligne.listes.includes("offres_a_decider") ? "decider" : "trier";
  const index = etat.position;
  const boutons = boutonsDuTour(enCours.sorte, plusTardPossible(ligne));
  const choisie = idChoisie ? (entreprises.find((e) => e.id === idChoisie)?.court ?? null) : null;
  // Les entreprises que le geste coche d'avance, dans l'ordre de la carte (la meilleure note d'abord).
  const noteDe = new Map(ligne.notes.map((n) => [n.entreprise, n.note ?? -1]));
  const ids = [...cochees(ligne)].sort((a, b) => (noteDe.get(b) ?? -1) - (noteDe.get(a) ?? -1));
  const toutLeGroupe = entreprises.length > 2 && entreprises.every((e) => ids.includes(e.id));
  const texteQuestion = questionDuTour(enCours.sorte, { choisie, cochees: noms(ids), toutLeGroupe });
  const ecrit = Boolean(place);
  // « Passer » n'écrit rien ; son message remplace celui du geste d'avant (tenu jusqu'au geste suivant, message-geste.ts).
  const passerIci = () => {
    setEtat(passer(etat, ligne.cle));
    montrer(textePasse(ligne.commune ?? titreAffiche(ligne) ?? "Le chantier"));
  };
  const erreur = erreurDe(ligne.cle);
  // Le bouton du geste qui s'enregistre dit « Enregistrement… » (les trois sont grisés pendant l'écriture).
  const enregistre = place?.enCours ? boutonEnCours(place.decision) : null;
  // La base dit « encore à décider » (la règle de Nouveau) ; le module des décisions refuse un geste quand aucune entreprise de
  // l'écran n'est sans décision (resteADecider). Les deux s'accordent sur les données connues ; s'ils divergent un jour, la
  // carte ne montre pas de boutons sans effet : elle le dit, et « Suivante » passe sans rien écrire.
  const sansGeste = !ecrit && !decidable(ligne);

  return (
    <Cadre etat={etat}>
      <CarteDecision ligne={ligne} jour={jour} entreprises={entreprises} idChoisie={idChoisie} />
      <h2 ref={question} tabIndex={-1} className="scroll-mt-28 scroll-mb-[calc(var(--barre-actions-reserve,0px)+0.75rem)] px-5 pt-6 text-[24px] leading-tight font-bold tracking-[-0.01em] text-balance text-encre outline-none lg:px-1 lg:pt-8 lg:text-[28px]">
        {texteQuestion}
      </h2>
      {erreur && (
        <p role="alert" className="mx-5 mt-2 text-courant font-semibold text-erreur lg:mx-1">
          {erreur}
        </p>
      )}
      {sansGeste && <p className="mx-5 mt-2 text-courant text-encre-2 lg:mx-1">{TEXTE_SANS_GESTE}</p>}
      {/* La relecture après un geste a manqué : la carte reste, rien ne se saute ; les décisions déjà prises sont écrites. */}
      {!lu && (
        <div role="alert" className="mx-5 mt-3 rounded-tuile bg-presse-fond px-4 py-3 text-courant text-presse lg:mx-1">
          <p className="font-semibold">{TEXTE_RELECTURE_MANQUEE}</p>
          <button type="button" onClick={() => router.refresh()} className="mt-1 inline-flex min-h-12 items-center font-bold underline underline-offset-4">
            Relire
          </button>
        </div>
      )}
      {/* Les réponses sous le pouce (voir Reponses) ; sur ordinateur, juste sous la question. */}
      {sansGeste ? (
        <Reponses>
          {ligne.projectId && (
            <BoutonLien href={`/chantiers/${ligne.projectId}?depuis=accueil`} large variante="secondaire" className={cn(GRAND, "lg:flex-1")}>
              Ouvrir le chantier
            </BoutonLien>
          )}
          <Bouton large className={cn(GRAND, "lg:flex-1")} onClick={() => permis() && passerIci()}>
            Suivante
          </Bouton>
        </Reponses>
      ) : (
        <Reponses>
          <Bouton large className={cn(GRAND, "lg:flex-[1.3]")} disabled={ecrit} enCours={enregistre === "oui"} onClick={() => permis() && garder(ligne, index, liste)}>
            {enregistre === "oui" ? ENREGISTREMENT : boutons.oui}
          </Bouton>
          <div className="flex gap-2.5 lg:flex-[2]">
            <Bouton large variante="secondaire" className={cn(GRAND, "flex-1")} disabled={ecrit} enCours={enregistre === "non"} onClick={() => permis() && ecarter(ligne, index, liste)}>
              {enregistre === "non" ? ENREGISTREMENT : boutons.non}
            </Bouton>
            <Bouton
              large
              variante="secondaire"
              className={cn(GRAND, "flex-1")}
              disabled={ecrit}
              enCours={enregistre === "troisieme"}
              onClick={() => permis() && (boutons.troisieme.geste === "plus_tard" ? plusTard(ligne, index, liste) : passerIci())}
            >
              {enregistre === "troisieme" ? ENREGISTREMENT : boutons.troisieme.texte}
            </Bouton>
          </div>
        </Reponses>
      )}
    </Cadre>
  );
}

const ENREGISTREMENT = "Enregistrement…";

/** La relecture après un geste a manqué (le tour continue sur la carte en cours). */
export const TEXTE_RELECTURE_MANQUEE = "La page n'a pas pu se relire. Ce que vous avez décidé est enregistré ; la carte reste là.";

/** Une ligne du tour sur laquelle le module des décisions n'a plus de geste (toutes les entreprises de l'écran ont décidé). */
export const TEXTE_SANS_GESTE = "Vos entreprises ont déjà décidé pour ce chantier : rien à décider d'ici. Ouvrez-le pour voir où il en est.";

/** Les gros boutons du tour : 56 px, 18 px. */
const GRAND = "min-h-14 text-[18px]";

/**
 * Les réponses. Téléphone : une barre fixée en bas, sous le pouce, qui ne bouge jamais d'une décision à l'autre ; elle réserve sa
 * hauteur (--barre-actions-reserve, comme la barre d'actions du kit) : le message « … Annuler » se pose au-dessus d'elle, sans
 * cacher « Non, écarter » ni « Plus tard » de la décision suivante, et la carte ne passe jamais dessous. Ordinateur : une rangée
 * juste sous la question (l'œil ne traverse pas l'écran), rien de réservé.
 */
function Reponses({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const barre = ref.current;
    if (!barre) return;
    const racine = document.documentElement;
    const mesurer = () => {
      const style = getComputedStyle(barre);
      if (style.position === "fixed") racine.style.setProperty("--barre-actions-reserve", `${hauteurAReserver(barre.offsetHeight, parseFloat(style.paddingBottom) || 0, 16)}px`);
      else racine.style.removeProperty("--barre-actions-reserve");
    };
    mesurer();
    const observateur = new ResizeObserver(mesurer);
    observateur.observe(barre);
    return () => {
      observateur.disconnect();
      racine.style.removeProperty("--barre-actions-reserve");
    };
  }, []);
  return (
    <div
      ref={ref}
      className="fixed inset-x-0 bottom-0 z-20 flex flex-col gap-2.5 bg-fond px-[max(1rem,env(safe-area-inset-right))] pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] lg:static lg:mt-6 lg:flex-row lg:bg-transparent lg:px-0 lg:pt-0 lg:pb-0"
    >
      {children}
    </div>
  );
}

/** Le haut du tour (« Quitter », « 4 sur 12 », la barre d'avancement), puis l'écran ; etat null : ni nombre ni barre. */
function Cadre({ etat, children }: { etat: ReturnType<typeof debutTour> | null; children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col lg:mx-auto lg:w-full lg:max-w-[640px] lg:pt-8">
      {/* Le haut reste collé en haut quand une longue carte fait défiler l'écran : « Quitter » toujours à portée. */}
      <div className="sticky top-0 z-10 -mt-[env(safe-area-inset-top)] bg-fond pt-[env(safe-area-inset-top)] pb-1 lg:static lg:mt-0">
        <div className="flex items-center gap-3 px-4 pt-2 lg:px-0">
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
          <div aria-hidden className="flex gap-1 px-4 pt-3.5 lg:px-0">
            {traits(etat).map((t, k) => (
              <i key={k} className={cn("h-[5px] flex-1 rounded-full", t === "fait" ? "bg-action" : t === "courant" ? "bg-encre" : "bg-carte-2")} />
            ))}
          </div>
        )}
      </div>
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
  // L'adjudicateur d'un appel d'offres dès que la base le rend dans la ligne (champ à venir), sinon l'architecte ou le client.
  // Qui a déposé, avec sa qualité (la base : deposant, deposant_qualite) ; sans, l'architecte ; sinon rien.
  const qui = deposantEnClair(ligne as LigneChantier & Partial<Pick<LigneDuTour, "deposant" | "deposantQualite">>);
  return (
    <article className="mx-4 mt-[18px] rounded-[28px] bg-carte px-5 pt-5 pb-[18px] shadow-carte lg:mx-0 lg:mt-6 lg:px-8 lg:pt-7 lg:pb-6">
      <div className="flex items-center justify-between gap-2.5 text-[15px] font-semibold text-encre-2">
        <span className="min-w-0">{sorteEnClair(ligne)}</span>
        {echeance && (
          <span className={cn("shrink-0 rounded-full px-3 py-1 font-bold whitespace-nowrap", echeance.presse ? "bg-presse-fond text-presse" : "bg-carte-2 text-encre")}>{echeance.texte}</span>
        )}
      </div>
      <h1 className="mt-2.5 text-[30px] leading-[1.1] font-extrabold tracking-[-0.02em] text-encre [overflow-wrap:anywhere] lg:text-[36px]">{lieu}</h1>
      {objet && objet !== lieu && <p className="mt-2 text-[17px] leading-[1.45] text-encre">{objet.replace(/\.?$/, ".")}</p>}
      {notes.length > 0 && (
        // Des étiquettes à lire, pas à toucher : 36 px suffisent, et deux tiennent côte à côte à 390 px (avec « Toutes », les cinq
        // entreprises restent sur trois lignes au lieu de cinq, et la question reste à l'écran).
        <ul className="flex flex-wrap gap-1.5 pt-3.5" aria-label="Entreprises concernées et leur note">
          {notes.map((n) => {
            const e = parId.get(n.entreprise);
            const Icone = e ? iconeDuMetier(e.material) : null;
            return (
              <li
                key={n.entreprise}
                className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-full py-1 pr-1.5 pl-2.5 text-[15px] font-semibold", (n.note ?? 0) >= 4 ? "bg-action-douce text-action-texte" : "bg-carte-2 text-encre")}
              >
                {Icone && <Icone aria-hidden className="size-[18px] shrink-0 stroke-2" />}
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
function Fin({ titre, texte, passees, liste, reussi }: { titre: string; texte: string; passees: string | null; liste: boolean; reussi: boolean }) {
  const titreRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    titreRef.current?.focus();
  }, []);
  return (
    <>
      <div className="px-6 pt-10 lg:px-1">
        {/* Le rond coché seulement quand le tour est vraiment fait : jamais sur une lecture manquée. */}
        {reussi && (
          <span className="mb-[22px] flex size-[72px] items-center justify-center rounded-full bg-action text-sur-action">
            <Check aria-hidden className="size-[34px] stroke-[2.6]" />
          </span>
        )}
        <h1 ref={titreRef} tabIndex={-1} className="text-[30px] leading-[1.1] font-extrabold tracking-[-0.02em] text-encre outline-none lg:text-[36px]">
          {titre}
        </h1>
        <p className="mt-3 text-[18px] leading-[1.45] text-encre-2">{texte}</p>
        {passees && <p className="mt-2 text-courant text-encre-2">{passees}</p>}
      </div>
      <Reponses>
        <BoutonLien href="/" large className={cn(GRAND, "lg:flex-1")}>
          Revenir à l&apos;accueil
        </BoutonLien>
        {liste && (
          <BoutonLien href="/chantiers?etape=nouveau" large variante="secondaire" className={cn(GRAND, "lg:flex-1")}>
            Voir la liste
          </BoutonLien>
        )}
      </Reponses>
    </>
  );
}

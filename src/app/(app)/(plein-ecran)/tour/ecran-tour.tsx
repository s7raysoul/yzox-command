"use client";

import { Building2, Check, ChevronDown, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { titreAffiche } from "@/chantiers/aujourdhui";
import type { LigneDuTour } from "@/chantiers/lecture-tour";
import type { LigneChantier } from "@/chantiers/rail";
import {
  apresEcartGroupe,
  apresGeste,
  appuiPermisDansLeTour,
  bilanDuTour,
  boutonEnCours,
  boutonsDuTour,
  carteFaite,
  composerTour,
  CARTES_PAR_TOUR,
  courante,
  debutTour,
  decisionsDuTour,
  deposantEnClair,
  echeanceCarte,
  estFini,
  etapeApresCartes,
  fermeAujourdhui,
  lettresAnnoncees,
  lieuDuTour,
  messageAnnulationGroupe,
  noteDansLaGroupee,
  POUR_TOUTES,
  passer,
  pourquoiIciMalNote,
  pressesAMontrer,
  questionDuTour,
  refusAnnulation,
  raisonAMontrer,
  sorteEnClair,
  texteAvancement,
  texteReprise,
  annonceDeReprise,
  texteFin,
  texteGroupe,
  textePasseDuTour,
  traits,
  type DecisionDuTour,
  type EtatTour,
  type MalNotes,
} from "@/chantiers/tour";
import { Bouton, BoutonLien } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import { iconeDuMetier } from "@/kit/icone-entreprise";
import { useMessage } from "@/kit/message";
import { couperAuMot, NoteChiffre } from "@/kit/notes";
import { hauteurAReserver } from "../../_outils/reserve-barre";
import { useDecisions, type EntrepriseCourte, type ListeDecidable } from "../../_decisions/decisions";
import { JUSQU_AU_GESTE_SUIVANT } from "../../_decisions/message-geste";
import { annulerEcartsAction, ecarterMalNotesAction, lireSuiteDuTourAction } from "../../_tour/actions";
import { notesADecider } from "../../_decisions/raison";
import { aGarder, cleEnCours, cleGroupee, clesEnCoursAnciennes, lireEnCours, lireGroupee, reprendre } from "../../_tour/en-cours";
import { clePasses } from "../../_tour/passes";
import { usePasses } from "../../_tour/use-passes";

// L'écran du tour (maquette D, captures d-tel-4, 4b, 4c, 4d, 4e) : en haut « Quitter » (toujours là) et « 4 sur 12 », la barre
// d'avancement ; la carte de la décision (ce que c'est et où, l'échéance, ce qui se fait, les entreprises avec leur note, qui
// l'a déposé ; le lieu ouvre la page du chantier) ; la question ; trois boutons en bas : Oui, Non, Passer (décision du patron,
// 17.11.2026), et « Plus tard » en lien discret quand une date existe. Les gestes passent par le module des décisions
// en mode tour (« Oui » d'un appui pour les entreprises nommées, « Non » : les raisons seules) ; le message de chaque geste
// porte « Annuler ». Les cartes passées sont gardées sur l'appareil pour la journée : « Quitter » puis revenir reprend où l'on
// s'était arrêté. Après les cartes : la carte groupée des mal notés (quand la base la rend), puis la fin.

export function EcranTour({
  jour,
  choix,
  lignes,
  encore,
  total,
  malNotes,
  nomChoisi,
  reste,
  entreprises,
  lu,
}: {
  jour: string;
  /** L'entreprise de l'appareil (null : toutes) : les passées du jour se gardent par choix. */
  choix: string | null;
  /** Les lignes de la base, dans son ordre, relues après chaque geste. */
  lignes: LigneDuTour[];
  /** Ce qui reste à décider dans la lecture (relue après chaque geste) : une décision prise ailleurs se saute. */
  encore: string[];
  /** Ce qui presse encore selon la base (relu). */
  total: number;
  /** La carte groupée des chantiers pressés notés 2 ou moins (la base) ; null : lecture manquée. */
  malNotes: MalNotes | null;
  /** Le nom court de l'entreprise choisie (null : toutes) : la carte groupée dit pour qui elle écarte. */
  nomChoisi: string | null;
  /** Les nombres de la phrase du matin (chantiers à trier, appels d'offres à décider), relus après chaque geste ; null : lecture
   * manquée (la fin ne dit alors aucun nombre, jamais « Tout est trié »). */
  reste: { aTrier: number; offres: number } | null;
  entreprises: EntrepriseCourte[];
  lu: boolean;
}) {
  const { garder, choisirPourQui, ecarter, plusTard, plusTardPossible, etatDe, cochees, noms, idChoisie, erreurDe, decidable, annulees } = useDecisions();
  const montrer = useMessage();
  const router = useRouter();
  const { passes, ajouter, oublier } = usePasses(clePasses(jour, choix), jour);
  const passesDuJour = new Set(passes ?? []);
  // Le tour, composé une fois les passées du jour lues sur l'appareil, puis figé : la page relue après un geste ne change ni
  // l'ordre ni le nombre. « Continuer » et « Revoir les chantiers passés » le recomposent.
  const [tour, setTour] = useState<{ decisions: DecisionDuTour[]; etat: EtatTour } | null>(null);
  // La carte groupée : vue (écartée ou laissée), et combien elle a écarté (la fin le compte) ou laissé dans la liste.
  const [groupe, setGroupe] = useState<{ vu: boolean; ecartes: number; laisses: number }>({ vu: false, ecartes: 0, laisses: 0 });
  // Le tour a été lu à l'ouverture : une relecture manquée ensuite (après un geste) ne le défait pas.
  const [luALOuverture] = useState(lu);
  // Ce que dit la reprise d'un tour commencé (« Vous reprenez à la carte 4 sur 12. »), et sur quelle carte : une ligne dans le
  // haut du tour, sous la barre, tant que cette carte est montrée. Plus un message en bas (vu à l'écran : il cachait quelques
  // secondes la ligne des lettres sous la question).
  const [reprise, setReprise] = useState<{ texte: string; cle: string } | null>(null);
  // La suite lue en plus (toutes les cartes lues passées aujourd'hui, et la base en a d'autres) : ajoutée aux lignes, dans
  // l'ordre de la base. « echec » : la suite n'a pas pu être lue (rien n'est inventé).
  const [suite, setSuite] = useState<{ lignes: LigneDuTour[]; etat: "repos" | "echec" }>({ lignes: [], etat: "repos" });
  const dejaLues = new Set(lignes.map((l) => l.cle));
  const enPlus = suite.lignes.filter((l) => !dejaLues.has(l.cle));
  const lignesDuTour = [...lignes, ...enPlus];
  const encoreDuTour = [...encore, ...enPlus.map((l) => l.cle)];
  // Il faut la suite : le tour est à composer, il resterait moins de douze cartes non passées, et la base a d'autres bons.
  const aComposer = tour === null && passes !== null && lu;
  const nonPassees = aComposer ? lignesDuTour.filter((l) => !passesDuJour.has(l.cle)).length : 0;
  const besoinSuite = aComposer && nonPassees < CARTES_PAR_TOUR && total > lignesDuTour.length && suite.etat !== "echec";
  const decalageSuite = lignesDuTour.length;
  useEffect(() => {
    if (!besoinSuite) return;
    let quitte = false;
    lireSuiteDuTourAction(choix, decalageSuite)
      .catch(() => ({ error: "réseau" }))
      .then((r) => {
        if (quitte) return;
        setSuite((s) => ("error" in r || r.lignes.length === 0 ? { ...s, etat: "echec" } : { lignes: [...s.lignes, ...r.lignes], etat: "repos" }));
      });
    return () => {
      quitte = true;
    };
  }, [besoinSuite, choix, decalageSuite]);
  if (aComposer && !besoinSuite) {
    // Un tour en cours dans cet onglet (la page d'un chantier ouverte depuis la carte, « Quitter » puis revenir) : repris à la
    // même carte, avec son avancement ; sinon le tour se compose (sans les passées du jour).
    const repris = reprendre(lireEnCours(lireOnglet(cleEnCours(jour, choix))) ?? debutTour([]), new Set(lignesDuTour.map((l) => l.cle)));
    // Revenu de la page d'un chantier ouverte depuis la carte groupée : la même carte groupée, avec le bilan du tour.
    const aLaGroupee = !repris && malNotes ? lireGroupee(lireOnglet(cleGroupee(jour, choix))) : null;
    if (repris) {
      const aVenir = new Set(repris.cles.slice(repris.position));
      setTour({ decisions: decisionsDuTour(lignesDuTour.filter((l) => aVenir.has(l.cle))), etat: repris });
      // Le tour reprend en le disant (ergonome 2, N6) : « Vous reprenez à la carte 4 sur 12. »
      const texte = texteReprise(repris);
      setReprise(texte ? { texte, cle: repris.cles[repris.position] } : null);
    } else if (aLaGroupee) {
      setTour({ decisions: [], etat: aLaGroupee });
      setReprise(null);
    } else {
      const decisions = composerTour(lignesDuTour, passesDuJour);
      setTour({ decisions, etat: debutTour(decisions.map((d) => d.ligne.cle)) });
      // Un tour recomposé (« Continuer », « Revoir les chantiers passés ») ne reprend rien : l'annonce d'une reprise d'avant
      // ne revient pas sur la même carte (petites gênes, 7a : « Vous reprenez à la carte 2 sur 12 » après « Revoir »).
      setReprise(null);
    }
  }
  const etat = tour?.etat ?? debutTour([]);
  const decisions = tour?.decisions ?? [];
  const majEtat = (f: (e: EtatTour) => EtatTour) => setTour((t) => (t ? { ...t, etat: f(t.etat) } : t));
  // Le tour en cours se garde dans l'onglet à chaque pas (le bilan juste : une annulée compte comme passée) ; fini : effacé.
  const etatGarde = tour?.etat ?? null;
  useEffect(() => {
    if (!etatGarde || !jour) return;
    garderOnglet(cleEnCours(jour, choix), jour, estFini(etatGarde) ? null : aGarder(etatGarde, annulees));
  }, [etatGarde, annulees, jour, choix]);
  // À la carte groupée, le tour fini se garde à part (y revenir depuis la page d'un chantier de sa liste) ; répondue : effacé.
  const aLaCarteGroupee =
    etatGarde !== null && (etatGarde.cles.length === 0 || estFini(etatGarde)) && malNotes !== null && etapeApresCartes({ malNotes, ecartPossible: lu, groupeVu: groupe.vu }) === "groupe";
  const groupeeAGarder = aLaCarteGroupee && etatGarde ? aGarder(etatGarde, annulees) : null;
  const groupeVu = groupe.vu;
  useEffect(() => {
    if (groupeeAGarder) garderOnglet(cleGroupee(jour, choix), jour, groupeeAGarder);
    else if (groupeVu) garderOnglet(cleGroupee(jour, choix), jour, null);
  }, [groupeeAGarder, groupeVu, jour, choix]);
  // Une décision du tour annulée (« Annuler » du message) compte comme passée : elle rejoint les passées du jour, comme la fin
  // le dit (« ils reviendront au tour de demain »), au lieu de revenir dans « Continuer ».
  const aAjouter = etatGarde ? etatGarde.decidees.filter((c) => annulees.has(c) && !passesDuJour.has(c)).join(" ") : "";
  useEffect(() => {
    if (aAjouter) for (const c of aAjouter.split(" ")) ajouter(c);
  }, [aAjouter, ajouter]);
  const cle = courante(etat);
  const enCours = decisions.find((d) => d.ligne.cle === cle) ?? null;
  const place = cle ? etatDe(cle) : null;

  // La carte montrée est faite (sa décision écrite, ou prise ailleurs selon une relecture réussie) : la suivante. Mise à jour
  // pendant le rendu, jamais une écriture.
  if (tour && cle && carteFaite({ ecrite: Boolean(place), enCours: Boolean(place?.enCours), relue: lu, encoreADecider: encoreDuTour.includes(cle) })) {
    setTour({ ...tour, etat: apresGeste(tour.etat, cle) });
  }

  // Le focus suit la décision montrée (lecteurs d'écran, clavier) : la question est lue à chaque changement, et ramenée à
  // l'écran au-dessus de la barre des réponses et du message, un instant après (le message se pose d'abord). La place de la
  // barre et du message est déjà réservée par la page (scroll-padding de la coque, globals.css) : la question ne la compte pas
  // une seconde fois, sinon l'écran défile trop et le haut de la carte passe sous la barre du haut.
  // L'heure du changement de carte : les appuis sur les réponses sont ignorés un instant (appuiPermisDansLeTour).
  const question = useRef<HTMLHeadingElement>(null);
  // La question et sa ligne dessous (« Une lettre se prépare… Rien n'est envoyé. ») : ramenées ensemble au-dessus du message
  // (petites gênes, 7b : le message du geste précédent cachait la ligne).
  const blocQuestion = useRef<HTMLDivElement>(null);
  const carteDepuis = useRef(0);
  useEffect(() => {
    carteDepuis.current = Date.now();
    const q = question.current;
    if (!q) return;
    q.focus({ preventScroll: true });
    const t = setTimeout(() => (blocQuestion.current ?? q).scrollIntoView({ block: "nearest" }), 80);
    return () => clearTimeout(t);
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
  // Les passées du jour pas encore lues sur l'appareil (le premier rendu) : rien encore, la carte arrive tout de suite.
  if (!tour) return <Cadre etat={null}>{null}</Cadre>;

  if (etat.cles.length === 0 || estFini(etat) || !enCours) {
    // Après les cartes : la carte groupée des mal notés (quand la base la rend et que l'écart en bloc existe), puis la fin.
    if (malNotes && etapeApresCartes({ malNotes, ecartPossible: lu, groupeVu: groupe.vu }) === "groupe") {
      return (
        // Après la dernière carte, la carte groupée n'est pas « 12 sur 12 » : « Pour finir » (ergonome 2).
        <Cadre etat={etat.cles.length > 0 ? etat : null} libelle="Pour finir">
          <CarteGroupee
            malNotes={malNotes}
            jour={jour}
            choix={choix}
            pour={nomChoisi ?? POUR_TOUTES}
            fini={(r) => setGroupe({ vu: true, ecartes: r.ecartes, laisses: r.laisses })}
          />
        </Cadre>
      );
    }
    const bilan = bilanDuTour(etat, annulees);
    // Les passées qui ferment aujourd'hui : elles ne reviendront pas au tour de demain (la fin les distingue).
    const parCle = new Map(lignesDuTour.map((l) => [l.cle, l]));
    const sansRetour = bilan.clesPassees.filter((c) => {
      const l = parCle.get(c);
      return l ? fermeAujourdhui(l, jour) : false;
    }).length;
    const aMontrer = pressesAMontrer({ total, encore: encoreDuTour, passesDuJour });
    const fin = texteFin({
      reste: reste?.aTrier ?? 0,
      offres: reste?.offres ?? 0,
      decidees: bilan.decidees,
      passees: bilan.passees,
      passeesSansRetour: sansRetour,
      presses: lu ? total : 0,
      aMontrer: lu ? aMontrer : 0,
      // Rien de pressé : ni bon ni mal noté (avec la seule carte groupée, le tour n'était pas vide).
      vide: etat.cles.length === 0 && !groupe.vu,
      malNotesEcartes: groupe.ecartes,
      malNotesLaisses: groupe.laisses,
    });
    return (
      <Cadre etat={etat.cles.length === 0 ? null : etat}>
        <Fin
          titre={fin.titre}
          // Sans les nombres du jour (lecture manquée), aucun nombre ; ce qui presse encore se dit toujours.
          texte={reste || fin.pressent || !fin.reussi ? fin.texte : "Ce qui reste attend dans la liste."}
          passees={fin.passees}
          liste={!reste || reste.aTrier + reste.offres > 0}
          reussi={fin.reussi}
          continuer={fin.continuer ? { texte: fin.continuer, faire: () => setTour(null) } : null}
          revoirPassees={passesDuJour.size > 0 ? () => (oublier(), setTour(null)) : null}
        />
      </Cadre>
    );
  }

  // La ligne relue après le dernier geste quand la base la rend encore (décisions à jour), sinon celle de l'ouverture.
  const ligne: LigneChantier = lignesDuTour.find((l) => l.cle === enCours.ligne.cle) ?? enCours.ligne;
  const liste: ListeDecidable = ligne.listes.includes("offres_a_decider") ? "decider" : "trier";
  const index = etat.position;
  const boutons = boutonsDuTour(enCours.sorte, plusTardPossible(ligne));
  const choisie = idChoisie ? (entreprises.find((e) => e.id === idChoisie)?.court ?? null) : null;
  // Les entreprises que « Oui » garde d'un appui (les cochées d'avance), dans l'ordre de la carte (la meilleure note d'abord).
  const noteDe = new Map(ligne.notes.map((n) => [n.entreprise, n.note ?? -1]));
  const ids = [...cochees(ligne)].sort((a, b) => (noteDe.get(b) ?? -1) - (noteDe.get(a) ?? -1));
  const toutLeGroupe = entreprises.length > 2 && entreprises.every((e) => ids.includes(e.id));
  const pourQui = { choisie, cochees: noms(ids), toutLeGroupe, nombre: entreprises.length };
  const texteQuestion = questionDuTour(enCours.sorte, pourQui);
  // Ce que « Oui, le garder » prépare, dit avant l'appui (une ligne discrète) ; le geste ne change pas.
  const lettres = lettresAnnoncees(enCours.sorte, pourQui);
  const ecrit = Boolean(place);
  // « Passer » n'écrit rien en base : la carte est gardée sur l'appareil pour la journée ; son message remplace celui du
  // geste d'avant.
  const passerIci = () => {
    majEtat((e) => passer(e, ligne.cle));
    ajouter(ligne.cle);
    // Il ferme aujourd'hui : il ne reviendra pas au tour de demain, le message le dit (ergonome 2, point 8).
    montrer(textePasseDuTour(ligne, lieuDuTour(ligne), jour));
  };
  const erreur = erreurDe(ligne.cle);
  // Le geste qui s'enregistre dit « Enregistrement… » (les trois boutons sont grisés pendant l'écriture).
  const enregistre = place?.enCours ? boutonEnCours(place.decision) : null;
  // La base dit « encore à décider » (la règle de Nouveau) ; le module des décisions refuse un geste quand aucune entreprise de
  // l'écran n'est sans décision (resteADecider). S'ils divergent un jour, la carte ne montre pas de boutons sans effet.
  const sansGeste = !ecrit && !decidable(ligne);
  // « Modifier pour qui » : en « Toutes », avec plusieurs entreprises, tant que rien n'est décidé sur cette carte.
  const choixPourQui = !idChoisie && entreprises.length > 1 && !ecrit && !sansGeste;

  return (
    <Cadre etat={etat} annonce={annonceDeReprise(reprise, cle)}>
      <CarteDecision ligne={ligne} jour={jour} entreprises={entreprises} idChoisie={idChoisie} />
      <div ref={blocQuestion} className="scroll-mt-28">
        <h2
          ref={question}
          tabIndex={-1}
          className="scroll-mt-28 px-5 pt-6 text-[24px] leading-tight font-bold tracking-[-0.01em] text-balance text-encre outline-none lg:px-1 lg:pt-8 lg:text-[28px] serre:pt-4 serre:text-[21px]"
        >
          {texteQuestion}
        </h2>
        {lettres && !ecrit && <p className="mx-5 mt-1.5 text-courant text-encre-2 lg:mx-1 serre:mt-1">{lettres}</p>}
        {/* « Pour qui » avant « Oui » (contrôle d'ensemble, B1) : les mêmes mots que le panneau Écarter ; le panneau « Garder
            pour » s'ouvre avec les entreprises bien notées cochées, décochables. « Oui » reste un seul appui pour celles que la
            question nomme. */}
        {choixPourQui && (
          <button
            type="button"
            onClick={() => permis() && choisirPourQui(ligne, index, liste)}
            className="mx-3.5 inline-flex min-h-11 items-center px-1.5 text-second font-bold text-action-texte underline underline-offset-4 lg:mx-0"
          >
            Modifier pour qui
          </button>
        )}
      </div>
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
            <BoutonLien href={`/chantiers/${ligne.projectId}?depuis=tour`} large variante="secondaire" className={cn(GRAND, "lg:flex-1")}>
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
            <Bouton large variante="secondaire" className={cn(GRAND, "flex-1")} disabled={ecrit} onClick={() => permis() && passerIci()}>
              {boutons.passer}
            </Bouton>
          </div>
          {/* « Plus tard » : discret, seulement quand une date de report existe. */}
          {boutons.revoir && (
            <button
              type="button"
              disabled={ecrit}
              onClick={() => permis() && plusTard(ligne, index, liste)}
              className="-mt-1 inline-flex min-h-11 items-center justify-center self-center px-3 text-second font-bold text-action-texte underline underline-offset-4 disabled:opacity-45 lg:mt-0 lg:basis-full lg:justify-start lg:self-start lg:px-1"
            >
              {enregistre === "revoir" ? ENREGISTREMENT : boutons.revoir}
            </button>
          )}
        </Reponses>
      )}
    </Cadre>
  );
}

const ENREGISTREMENT = "Enregistrement…";

/** Le tour en cours, lu dans l'onglet (stockage refusé : rien, le tour se compose). */
function lireOnglet(cle: string): string | null {
  try {
    return window.sessionStorage.getItem(cle);
  } catch {
    return null;
  }
}

/** Garde (ou efface, brut null) le tour en cours dans l'onglet ; les jours d'avant s'effacent. */
function garderOnglet(cle: string, jour: string, brut: string | null) {
  try {
    const stockage = window.sessionStorage;
    const toutes = Array.from({ length: stockage.length }, (_, i) => stockage.key(i)).filter((k): k is string => Boolean(k));
    for (const k of clesEnCoursAnciennes(toutes, jour)) stockage.removeItem(k);
    if (brut) stockage.setItem(cle, brut);
    else stockage.removeItem(cle);
  } catch {
    // Stockage refusé : le tour marche quand même (il se recompose à la prochaine ouverture).
  }
}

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
      className="fixed inset-x-0 bottom-0 z-20 flex flex-col gap-2.5 bg-fond px-[max(1rem,env(safe-area-inset-right))] pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] lg:static lg:mt-6 lg:flex-row lg:flex-wrap lg:bg-transparent lg:px-0 lg:pt-0 lg:pb-0"
    >
      {children}
    </div>
  );
}

/** Le haut du tour (« Quitter », « 4 sur 12 », la barre d'avancement), puis l'écran ; etat null : ni nombre ni barre. */
function Cadre({
  etat,
  libelle,
  annonce = null,
  children,
}: {
  etat: ReturnType<typeof debutTour> | null;
  libelle?: string;
  /** Une ligne sous la barre (la reprise d'un tour commencé) : elle ne cache rien de la carte. */
  annonce?: string | null;
  children: React.ReactNode;
}) {
  // Une décision annulée a la couleur d'une passée, comme dans le bilan de la fin.
  const { annulees } = useDecisions();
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
              {libelle ?? texteAvancement(etat)}
            </span>
          )}
        </div>
        {etat && etat.cles.length > 0 && (
          <div aria-hidden className="flex gap-1 px-4 pt-3.5 lg:px-0">
            {traits(etat, annulees).map((t, k) => (
              <i key={k} className={cn("h-[5px] flex-1 rounded-full", t === "fait" ? "bg-action" : t === "passe" ? "bg-filet-fort" : t === "courant" ? "bg-encre" : "bg-carte-2")} />
            ))}
          </div>
        )}
        {/* La reprise, dite sous la barre (lue une fois par les lecteurs d'écran) : rien de la carte n'est caché. */}
        <p role="status" className="min-h-0 px-4 text-second font-semibold text-encre-2 empty:hidden lg:px-0 [&:not(:empty)]:pt-2">
          {annonce ?? ""}
        </p>
      </div>
      {children}
    </div>
  );
}

/** La carte de la décision : la sorte et l'échéance, le lieu (lien vers le chantier), ce qui se fait, les entreprises, qui. */
function CarteDecision({ ligne, jour, entreprises, idChoisie }: { ligne: LigneChantier; jour: string; entreprises: EntrepriseCourte[]; idChoisie: string | null }) {
  const echeance = echeanceCarte(ligne, jour);
  const lieu = lieuDuTour(ligne);
  const objet = ligne.titreCourt?.trim() || titreAffiche(ligne);
  const parId = new Map(entreprises.map((e) => [e.id, e]));
  // Avec une entreprise choisie : sa note et sa raison ; avec « Toutes » : les entreprises encore à décider, les mieux notées
  // d'abord (tout est montré, avec une note sur 5 : le patron décide), et la raison de la meilleure note.
  const notes = idChoisie
    ? ligne.notes.filter((n) => n.entreprise === idChoisie)
    : [...notesADecider(ligne)].filter((n) => n.choisie).sort((a, b) => (b.note ?? -1) - (a.note ?? -1));
  // La raison de la meilleure note, sauf quand elle répète l'objet (ergonome 2, N11).
  // Noté 2 ou moins mais pas dans la carte groupée (une lettre a pu partir) : la carte dit pourquoi elle est là, et pour quelle
  // entreprise (la base : lettreAPuPartir, lettresAPuPartirPour sur la ligne du tour) ; une ligne d'ailleurs, rien.
  const pourquoiIci = pourquoiIciMalNote(notes, ligne as LigneChantier & Partial<Pick<LigneDuTour, "lettreAPuPartir" | "lettresAPuPartirPour">>);
  const raison = pourquoiIci ?? raisonAMontrer(notes[0]?.raison, objet);
  // Qui a déposé, avec sa qualité (la base : deposant, deposant_qualite) ; sans, l'architecte ; sinon rien.
  const qui = deposantEnClair(ligne as LigneChantier & Partial<Pick<LigneDuTour, "deposant" | "deposantQualite">>);
  // Petit téléphone (moins de 704 px de haut : la variante serre de globals.css) : la carte se resserre, les notes tiennent sur
  // une ligne (« +4 »), pour que la question et les boutons restent à l'écran.
  return (
    <article className={cn("mx-4 mt-[18px] rounded-[28px] bg-carte px-5 pt-5 pb-[18px] shadow-carte lg:mx-0 lg:mt-6 lg:px-8 lg:pt-7 lg:pb-6", "serre:mt-2 serre:pt-3.5 serre:pb-3.5")}>
      <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1 text-[15px] font-semibold text-encre-2">
        <span className="min-w-0">{sorteEnClair(ligne)}</span>
        {echeance && (
          <span className={cn("rounded-full px-3 py-1 font-bold", echeance.presse ? "bg-presse-fond text-presse" : "bg-carte-2 text-encre")}>{echeance.texte}</span>
        )}
      </div>
      {/* Le lieu ouvre la page du chantier (l'avis, les lots, les pièces) ; son retour ramène au tour, à la même carte. Le lien
          fait 44 px de haut au moins (ergonome 2, N8) : sa marge intérieure est reprise sur l'espace autour, la carte ne grandit
          pas. */}
      <h1 className={cn("mt-1 text-[30px] leading-[1.1] font-extrabold tracking-[-0.02em] text-encre [overflow-wrap:anywhere] lg:text-[36px]", "serre:mt-0 serre:text-[26px]")}>
        {ligne.projectId ? (
          <Link href={`/chantiers/${ligne.projectId}?depuis=tour`} className="inline-block py-1.5 underline decoration-filet-fort decoration-2 underline-offset-4 hover:decoration-encre serre:py-2">
            {lieu}
          </Link>
        ) : (
          lieu
        )}
      </h1>
      {objet && objet !== lieu && <p className={cn("mt-0.5 text-[17px] leading-[1.45] text-encre", "serre:line-clamp-2 serre:mt-0")}>{objet.replace(/\.?$/, ".")}</p>}
      {notes.length > 0 && (
        // Des étiquettes à lire, pas à toucher. Petit téléphone : la première seule, puis « +4 ».
        <ul className={cn("flex flex-wrap gap-1.5 pt-3.5", "serre:pt-2")} aria-label="Entreprises concernées et leur note">
          {notes.map((n, i) => {
            const e = parId.get(n.entreprise);
            const Icone = e ? iconeDuMetier(e.material) : null;
            return (
              <li
                key={n.entreprise}
                className={cn(
                  "inline-flex min-h-9 items-center gap-1.5 rounded-full py-1 pr-1.5 pl-2.5 text-[15px] font-semibold",
                  (n.note ?? 0) >= 4 ? "bg-action-douce text-action-texte" : "bg-carte-2 text-encre",
                  i > 0 && "serre:hidden",
                )}
              >
                {Icone && <Icone aria-hidden className="size-[18px] shrink-0 stroke-2" />}
                {e?.court ?? n.nomCourt}
                <NoteChiffre note={n.note} className="bg-carte" />
              </li>
            );
          })}
          {notes.length > 1 && (
            <li aria-hidden className={cn("hidden min-h-9 items-center px-1 text-[15px] font-semibold text-encre-2", "serre:inline-flex")}>{`+${notes.length - 1}`}</li>
          )}
        </ul>
      )}
      {raison && <p className={cn("pt-2 text-second text-encre-2", !pourquoiIci && "serre:line-clamp-1")}>{pourquoiIci ?? couperAuMot(raison)}</p>}
      {qui && (
        <p className={cn("mt-4 flex items-center gap-2.5 border-t border-filet pt-3.5 text-[15px] text-encre-2", "serre:mt-2.5 serre:pt-2")}>
          <Building2 aria-hidden className="size-5 shrink-0 stroke-2" />
          <span className={cn("min-w-0 [overflow-wrap:anywhere]", "serre:truncate")}>{qui}</span>
        </p>
      )}
    </article>
  );
}

/**
 * La carte groupée (décision du patron, 17.11.2026) : les chantiers pressés notés 2 ou moins, en une seule carte en fin de
 * tour. Elle dit exactement ce qu'elle va faire : le nombre en gros, pour qui, la raison, la liste dépliable (les premiers, « et
 * 97 autres »). « Oui, les écarter » (tri_ecarter_mal_notes : exactement cette carte) en deux temps au-delà de vingt ; « Les
 * laisser dans la liste ». Après l'écart, le message avec « Annuler » reste jusqu'à ce que l'on quitte la fin du tour (dix
 * minutes au plus). Une carte périmée (une décision prise ailleurs) : rien n'est écrit, la carte se relit.
 */
function CarteGroupee({
  malNotes,
  jour,
  choix,
  pour,
  fini,
}: {
  malNotes: MalNotes;
  jour: string;
  choix: string | null;
  pour: string;
  fini: (r: { ecartes: number; laisses: number }) => void;
}) {
  const montrer = useMessage();
  const router = useRouter();
  const [enCours, setEnCours] = useState(false);
  // La confirmation vaut pour la carte lue (son empreinte) : relue après un refus (carte périmée), elle recommence. La carte
  // n'est pas remontée à la relecture : le message du refus reste à l'écran au-dessus de la carte mise à jour.
  const [confirmePour, setConfirmePour] = useState<string | null>(null);
  const confirme = confirmePour !== null && confirmePour === (malNotes.empreinte ?? null);
  const [erreur, setErreur] = useState<string | null>(null);
  const t = texteGroupe(malNotes.total, { pour, montrees: malNotes.lignes.length });
  // Les appuis de la carte sont ignorés un instant après son arrivée (comme les autres cartes du tour).
  const depuis = useRef(0);
  useEffect(() => {
    depuis.current = Date.now();
  }, []);
  const permis = () => appuiPermisDansLeTour(depuis.current, Date.now());
  const questionGroupee = useRef<HTMLHeadingElement>(null);

  async function oui() {
    // Au-delà de vingt, un premier appui demande de confirmer le nombre (jamais un écart en bloc par mégarde).
    if (t.confirmer && !confirme) {
      // Le second temps ne se prend pas dans le même double appui : l'instant d'attente repart.
      depuis.current = Date.now();
      setErreur(null);
      return setConfirmePour(malNotes.empreinte ?? null);
    }
    if (!malNotes.empreinte) return;
    setEnCours(true);
    setErreur(null);
    let r: Awaited<ReturnType<typeof ecarterMalNotesAction>>;
    try {
      r = await ecarterMalNotesAction(choix, malNotes.total, malNotes.empreinte);
    } catch {
      r = { error: "Pas de réseau : rien n'a été écarté. Réessayez.", perimee: false };
    }
    setEnCours(false);
    const suite = apresEcartGroupe(r, pour);
    if (suite.erreur) {
      setErreur(suite.erreur);
      // Périmée : rien n'est écrit ; la carte se relit (nouveau nombre, nouvelle empreinte, la confirmation recommence).
      if (suite.relire) router.refresh();
      return;
    }
    const gestes = suite.gestes;
    montrer(suite.message ?? "", {
      annuler: async () => {
        const a = await annulerEcartsAction(gestes);
        router.refresh();
        // Un refus arrête tout (rien n'est défait) : la phrase de la base, telle quelle.
        if ("error" in a) return { error: refusAnnulation(a.error) };
        // Défait : la fin ne les compte plus comme décidés ; ils sont de nouveau dans la liste, et le message le dit (ergonome
        // 2, point 9 ; en partie quand la base le dit : « 4 écarts annulés, 1 l'était déjà »). La fin compte les chantiers que
        // la base a rendus à trier (relecteur) : ni ceux repris depuis, ni rien quand rien n'a été annulé.
        fini({ ecartes: 0, laisses: a.chantiers });
        montrer(messageAnnulationGroupe(suite.ecartes, a));
        return undefined;
      },
      // Il reste jusqu'à ce que l'on quitte la fin du tour (changement de page), dix minutes au plus ; un appui ailleurs ne le
      // fait pas partir.
      duree: JUSQU_AU_GESTE_SUIVANT,
      partAuToucher: false,
    });
    fini({ ecartes: suite.ecartes, laisses: 0 });
  }

  return (
    <>
      <article className="mx-4 mt-[18px] rounded-[28px] bg-carte px-5 pt-5 pb-[18px] shadow-carte lg:mx-0 lg:mt-6 lg:px-8 lg:pt-7 lg:pb-6">
        <p className="text-[56px] leading-none font-extrabold tracking-[-0.03em] text-encre tabular-nums">{t.nombre}</p>
        <p className="mt-2 text-[18px] leading-snug font-semibold text-encre">{t.detail}</p>
        <details
          className="group/liste mt-3"
          // Dépliée sur un petit téléphone, la liste poussait la question sous les boutons (ergonome 2, N9) : la question revient
          // à l'écran, au-dessus de la barre des réponses.
          onToggle={(e) => {
            if (!e.currentTarget.open) return;
            const q = questionGroupee.current;
            if (q) setTimeout(() => q.scrollIntoView({ block: "nearest" }), 60);
          }}
        >
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-courant font-bold text-action-texte [&::-webkit-details-marker]:hidden">
            <span className="group-open/liste:hidden">{t.liste}</span>
            <span className="hidden group-open/liste:inline">{t.masquer}</span>
            <ChevronDown aria-hidden className="size-5 transition-transform group-open/liste:rotate-180 motion-reduce:transition-none" />
          </summary>
          {/* La liste dépliée défile dans la carte : la question et les boutons restent à l'écran (ordinateur compris) ; « et 3
              autres » est au bout de la liste, pas sous les premières lignes. */}
          <div
            tabIndex={0}
            aria-label="Les chantiers à écarter"
            className="mt-1 max-h-[min(34vh,22rem)] overflow-y-auto serre:max-h-[24vh] overscroll-contain rounded-tuile focus-visible:outline-3 focus-visible:outline-focus"
          >
            <ul className="divide-y divide-filet">
            {malNotes.lignes.map((l) => {
              const ech = echeanceCarte(l, jour);
              // La note de l'entreprise choisie (jamais celle d'une autre) ; avec « Toutes », la meilleure, « au mieux ».
              // Les entreprises choisies qui l'ont encore à trier (comme note_tri et la carte du tour), jamais une autre.
              const n = noteDansLaGroupee(notesADecider(l), choix);
              const objet = couperAuMot(titreAffiche(l) ?? "", 60);
              const contenu = (
                <>
                  <span className="min-w-0">
                    <span className="block text-courant font-semibold [overflow-wrap:anywhere]">{lieuDuTour(l)}</span>
                    {objet && objet !== lieuDuTour(l) && <span className="block text-second text-encre [overflow-wrap:anywhere]">{objet}</span>}
                    <span className="block text-second text-encre-2">{[sorteEnClair(l), ech?.texte].filter(Boolean).join(" · ")}</span>
                  </span>
                  {n && (
                    <span className="flex shrink-0 flex-col items-end gap-0.5 text-second text-encre-2">
                      <NoteChiffre note={n.note.note} />
                      <span>{n.auMieux ? "au mieux" : n.note.nomCourt}</span>
                    </span>
                  )}
                </>
              );
              return (
                <li key={l.cle}>
                  {/* La ligne ouvre la page du chantier ; son retour ramène à cette carte (gardée dans l'onglet). */}
                  {l.projectId ? (
                    <Link href={`/chantiers/${l.projectId}?depuis=tour`} className="flex min-h-11 items-start justify-between gap-3 py-2.5 hover:bg-carte-2 focus-visible:outline-3 focus-visible:outline-focus">
                      {contenu}
                    </Link>
                  ) : (
                    <div className="flex items-start justify-between gap-3 py-2.5">{contenu}</div>
                  )}
                </li>
              );
            })}
            </ul>
            {t.autres && <p className="border-t border-filet py-2.5 text-second text-encre-2">{t.autres}</p>}
          </div>
        </details>
      </article>
      <h2
        ref={questionGroupee}
        className="scroll-mt-28 px-5 pt-6 text-[24px] leading-tight font-bold tracking-[-0.01em] text-balance text-encre lg:px-1 lg:pt-8 lg:text-[28px]"
      >
        {t.question}
      </h2>
      {erreur && (
        <p role="alert" className="mx-5 mt-2 text-courant font-semibold text-erreur lg:mx-1">
          {erreur}
        </p>
      )}
      <Reponses>
        {/* « Les laisser » est le geste facile (principal) ; écarter en bloc est secondaire, et en deux temps au-delà de vingt. */}
        <Bouton large className={cn(GRAND, "lg:flex-1")} disabled={enCours} onClick={() => permis() && fini({ ecartes: 0, laisses: malNotes.total })}>
          {t.non}
        </Bouton>
        <Bouton large variante="secondaire" className={cn(GRAND, "lg:flex-1")} enCours={enCours} onClick={() => permis() && void oui()}>
          {enCours ? ENREGISTREMENT : confirme && t.confirmer ? t.confirmer : t.oui}
        </Bouton>
      </Reponses>
    </>
  );
}

/**
 * La fin : le bilan juste, ce qui presse encore (« Il en reste 14 qui pressent », « Continuer : les 12 suivantes » en premier),
 * sinon « Le plus pressé est fait. » ; « Revoir les chantiers passés » quand il y en a.
 */
function Fin({
  titre,
  texte,
  passees,
  liste,
  reussi,
  continuer = null,
  revoirPassees = null,
}: {
  titre: string;
  texte: string;
  passees: string | null;
  liste: boolean;
  reussi: boolean;
  continuer?: { texte: string; faire: () => void } | null;
  revoirPassees?: (() => void) | null;
}) {
  const titreRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    titreRef.current?.focus();
  }, []);
  return (
    <>
      <div className="px-6 pt-10 lg:px-1">
        {/* Le rond coché seulement quand quelque chose a été fait : jamais sur un tour tout passé ni une lecture manquée. */}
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
        {revoirPassees && (
          <button type="button" onClick={revoirPassees} className="mt-2 inline-flex min-h-12 items-center text-courant font-bold text-action-texte underline underline-offset-4">
            Revoir les chantiers passés
          </button>
        )}
      </div>
      <Reponses>
        {continuer && (
          <Bouton large className={cn(GRAND, "lg:flex-1")} onClick={continuer.faire}>
            {continuer.texte}
          </Bouton>
        )}
        <BoutonLien href="/" large variante={continuer ? "secondaire" : "principal"} className={cn(GRAND, "lg:flex-1")}>
          Revenir à l&apos;accueil
        </BoutonLien>
        {liste && !continuer && (
          <BoutonLien href="/chantiers?etape=nouveau" large variante="secondaire" className={cn(GRAND, "lg:flex-1")}>
            Voir la liste
          </BoutonLien>
        )}
      </Reponses>
    </>
  );
}

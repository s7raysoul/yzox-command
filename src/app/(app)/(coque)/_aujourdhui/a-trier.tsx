"use client";

import { FileX, Hourglass, RotateCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { Fragment, useState, useTransition } from "react";
import { delaiCourt, ecartJours, finEnqueteCourte, jourDelaiOffre, jourMois, jourRelatif, lotsEnClair, motBlocage, titreAffiche } from "@/chantiers/aujourdhui";
import { avecEntreprise, lignesDevis, nomDevis } from "@/chantiers/chantiers";
import { useEntrepriseDuLien } from "@/kit/entreprise-du-lien";
import type { LigneChantier, NoteCle } from "@/chantiers/rail";
import { Bouton } from "@/kit/bouton";
import { BoutonCarte, Carte, LienCarte } from "@/kit/carte";
import { EtatVide } from "@/kit/etat-vide";
import { Ligne } from "@/kit/ligne";
import { LigneADecider } from "@/kit/ligne-a-decider";
import { couperAuMot, NoteChoisie, ResumeNotes } from "@/kit/notes";
import { SousTitreGroupe, Tuile } from "@/kit/tuile";
import { EtAutres, ICONES_A_FAIRE, titreBloquees, type AFaire } from "./cartes";
import { useDecisions, type ListeDecidable } from "../../_decisions/decisions";
import { notesADecider } from "../../_decisions/raison";
import { deciseesEnClair } from "../../_decisions/decision-entreprise";

// Parties de l'écran Aujourd'hui qui décident (✕ ✓, mise de côté, « Ne pas l'envoyer ») : les cartes du téléphone et les
// colonnes de l'ordinateur. Les nombres viennent de chantiers_page (chiffres) ; les lignes, de la même lecture.


/** Trois lignes à décider montrées, partout (téléphone et ordinateur) : « Voir les N autres » compte la même chose. */
export const LIGNES_MONTREES = 3;

/** « Fin d'enquête demain », « Délai d'offre le 18 novembre » ; null sans échéance lisible. */
function echeanceDe(l: LigneChantier, jour: string): { texte: string; presse: boolean } | null {
  if (!l.echeance) return null;
  const ecart = ecartJours(jour, l.echeance.jour);
  if (ecart === null) return null;
  const quand = ecart >= 0 && ecart <= 2 ? jourRelatif(l.echeance.jour, jour) : jourMois(l.echeance.jour) && `le ${jourMois(l.echeance.jour)}`;
  if (!quand) return null;
  const presse = ecart <= 2;
  switch (l.echeance.type) {
    case "fin_enquete":
      return { texte: `Fin d'enquête ${quand}`, presse };
    case "offre":
      return { texte: `Délai d'offre ${quand}`, presse };
    case "questions":
      return { texte: `Questions ${quand}`, presse };
    default:
      return null;
  }
}

/** Le délai d'offre tombe dans les 7 jours (aujourd'hui compris). */
function delaiProche(l: LigneChantier, jour: string) {
  const ecart = ecartJours(jour, jourDelaiOffre(l));
  return ecart !== null && ecart <= 7;
}

function Changer({ cle, lieu }: { cle: string; lieu: string }) {
  const { changer } = useDecisions();
  return (
    <button type="button" onClick={() => changer(cle)} aria-label={`Changer les entreprises pour ${lieu}`} className="min-h-12 rounded-full px-3 text-second font-bold text-action-texte hover:bg-carte-2">
      Changer
    </button>
  );
}

/**
 * Lignes à décider (✕ ✓), au téléphone comme sur ordinateur : le lieu et le délai, ce qui se fait sur deux lignes entières, les
 * entreprises (deux au plus, sinon « Menuiserie + 4 autres ») et les ronds à droite. Les lignes décidées restent à leur place.
 */
export function LignesADecider({
  jour,
  lignes,
  max,
  liste,
  avecDelai,
  surTuile = false,
  depuis = "accueil",
  groupes = "echeance",
  parNote = null,
  rangee = false,
}: {
  jour: string;
  lignes: LigneChantier[];
  max: number | "toutes";
  liste: ListeDecidable;
  /** Titres de groupe : par échéance (Aujourd'hui), ou par note (Nouveau, trié par note : « 456 avis notés 5 »). */
  groupes?: "echeance" | "note";
  /** Le nombre d'avis de chaque note (chiffres.nouveau_par_note), pour les titres de groupe par note. */
  parNote?: Record<NoteCle, number> | null;
  /** Appels d'offres : le délai d'offre en gras à droite, et le lot quand il n'y a pas de titre court. */
  avecDelai: boolean;
  /** Ordinateur : chaque ligne sur une tuile grise, sans titres de groupe. */
  surTuile?: boolean;
  /** D'où l'on ouvre la page du chantier (son retour y mène) : « accueil », ou la liste « chantiers:nouveau ». */
  depuis?: string;
  /** Ordinateur large : chaque ligne en une rangée (liste Nouveau pleine largeur). */
  rangee?: boolean;
}) {
  const { affichees, garder, ecarter, nomsLigne, cochees, erreurDe, idChoisie, decidable } = useDecisions();
  const lienEntreprise = useEntrepriseDuLien();
  const vues = affichees(lignes, max, liste);
  const echeances = vues.map(({ ligne }) =>
    groupes === "note" ? (surTuile ? null : titreNote(ligne.noteTri, parNote)) : avecDelai || surTuile ? null : echeanceDe(ligne, jour),
  );
  return vues.map(({ ligne, enPlace }, index) => {
    const ech = echeances[index];
    const titreGroupe = ech && ech.texte !== echeances[index - 1]?.texte ? ech : null;
    const qui = enPlace?.decision === "garde" ? nomsLigne(enPlace.entreprises) : nomsLigne(cochees(ligne));
    const lieu = ligne.commune ?? titreAffiche(ligne) ?? "Chantier";
    // Un appel d'offres reste reconnaissable dans « À trier » aussi (M8) : son délai à droite, « Appel d'offres » devant l'objet.
    const ao = ligne.sorte === "appel_offres";
    const delai = avecDelai || ao ? delaiCourt(ligne, jour) : null;
    // Une mise à l'enquête dit sa fin sur sa ligne (le classement par échéance se voit), orangée à 3 jours ou moins.
    const finEnquete = !delai && !surTuile ? finEnqueteCourte(ligne, jour) : null;
    const objetBrut = avecDelai || ao ? ligne.titreCourt?.trim() || lotsEnClair(ligne.lots) || ligne.titre : titreAffiche(ligne);
    const objetTexte = ao && !avecDelai ? `Appel d'offres : ${objetBrut ?? ""}` : objetBrut;
    // Sans titres par échéance (délai à droite, liste triée par note, tuile) et sans délai d'offre : l'échéance qui presse se
    // dit sur la ligne (« Fin d'enquête aujourd'hui »), elle ne disparaît pas.
    const echeanceLigne = (avecDelai || groupes === "note" || surTuile) && !delai && !finEnquete ? echeanceDe(ligne, jour) : null;
    const presseLigne = echeanceLigne?.presse ? echeanceLigne.texte : null;
    // Repères du lot 13 : arrivé ce matin, et se termine bientôt (quand ni le délai ni l'échéance ne le disent déjà).
    const reperes = [ligne.nouveauDuMatin ? "Arrivé ce matin" : null, presseLigne, ligne.finProche && !delai && !presseLigne ? "Se termine bientôt" : null].filter(Boolean);
    const objet =
      reperes.length > 0 ? (
        <>
          <span className="font-semibold text-presse">{reperes.join(" · ")}</span>
          {objetTexte ? ` · ${objetTexte}` : null}
        </>
      ) : (
        objetTexte
      );
    // La note de chaque entreprise (lot 13) : celle de l'entreprise choisie et sa raison ; avec « Toutes », les mieux notées.
    // « Toutes » : seulement les entreprises encore à décider (celles que compte la note de la ligne) ; les autres se lisent
    // sur la page du chantier.
    const noteChoisie = idChoisie ? (ligne.notes.find((n) => n.entreprise === idChoisie) ?? null) : null;
    const notes = ligne.notes.length === 0 ? null : idChoisie ? <NoteChoisie note={noteChoisie} /> : <ResumeNotes notes={notesADecider(ligne)} />;
    // La raison de la note de l'entreprise choisie : sur toute la largeur, coupée entre deux mots (deux lignes au téléphone).
    // « Toutes » : les entreprises qui ont déjà décidé, en gris (« Chauffage : écarté »), pour reconnaître un avis redescendu.
    const decisees = !idChoisie && !enPlace ? deciseesEnClair(ligne) : null;
    const precision =
      noteChoisie?.raison && enPlace?.decision !== "garde" ? couperAuMot(noteChoisie.raison) : decisees ? <span className="text-encre-2">{decisees}</span> : null;
    const corps = (
      <LigneADecider
        lieu={lieu}
        canton={ligne.canton}
        // L'orangé seulement pour un délai proche (7 jours au plus), pas pour tout délai.
        delai={delai ? { texte: delai, presse: avecDelai && delaiProche(ligne, jour) } : finEnquete}
        objet={objet}
        precision={precision}
        entreprises={enPlace?.decision === "garde" ? (qui ? `Pour ${qui}` : null) : (notes ?? (qui || null))}
        href={ligne.projectId ? avecEntreprise(`/chantiers/${ligne.projectId}?depuis=${depuis}`, lienEntreprise) : undefined}
        ecarter={{ label: `Écarter ${lieu}`, onClick: () => ecarter(ligne, index, liste) }}
        garder={{ label: `Garder ${lieu}${qui && (idChoisie || ligne.notes.length === 0) ? ` pour ${qui}` : ""}`, onClick: () => garder(ligne, index, liste) }}
        decision={enPlace?.decision ?? null}
        enCours={enPlace?.enCours ?? false}
        apresDecision={enPlace?.decision === "garde" && enPlace.pile.length > 0 && !enPlace.enCours ? <Changer cle={ligne.cle} lieu={lieu} /> : undefined}
        erreur={erreurDe(ligne.cle)}
        // Toutes les entreprises ont déjà décidé : pas de ✕ ✓ (jamais un écart qui remplacerait leurs décisions).
        sansGeste={!enPlace && !decidable(ligne) ? "Toutes ont décidé" : null}
        surTuile={surTuile}
        rangee={rangee}
        className={surTuile ? "rounded-tuile bg-carte-2 px-3" : undefined}
      />
    );
    return (
      // Titre de groupe et ligne côte à côte (pas d'enveloppe) : au clavier, après ✕ ou ✓, le focus trouve la ligne voisine.
      <Fragment key={ligne.cle}>
        {titreGroupe && (
          <SousTitreGroupe ton={titreGroupe.presse ? "presse" : "normal"} className={groupes === "note" ? "pt-1!" : undefined}>
            {titreGroupe.texte}
          </SousTitreGroupe>
        )}
        {corps}
      </Fragment>
    );
  });
}

/**
 * « Appels d'offres à décider » : ceux qui ferment d'ici après-demain et sur lesquels personne n'a encore décidé de répondre
 * (offres_a_decider), avec ✕ et ✓. Trois montrés (les plus pressés), puis « Voir les N autres » qui déplie sur place ; le
 * compteur reste le vrai nombre. Les lignes décidées encore affichées comptent dans le plafond : rien n'est caché.
 */
export function CarteADecider({ jour, nombre, lignes, className }: { jour: string; nombre: number; lignes: LigneChantier[]; className?: string }) {
  const { affichees } = useDecisions();
  const [deplie, setDeplie] = useState(false);
  const toutes = affichees(lignes, "toutes", "decider");
  if (nombre === 0 && toutes.length === 0) return null;
  // Lignes cachées quand la carte est repliée : toutes moins celles montrées repliée (une ligne décidée y tient sa place).
  const caches = Math.max(0, toutes.length - affichees(lignes, LIGNES_MONTREES, "decider").length);
  return (
    <Carte ton="presse" titre="Appels d'offres qui ferment bientôt" compteur={nombre} className={className}>
      <LignesADecider jour={jour} lignes={lignes} max={deplie ? "toutes" : LIGNES_MONTREES} liste="decider" avecDelai />
      {caches > 0 && (
        <BoutonCarte aria-expanded={deplie} onClick={() => setDeplie((d) => !d)} className="text-presse">
          {deplie ? "Voir moins" : caches === 1 ? "Voir l'autre" : `Voir les ${caches} autres`}
        </BoutonCarte>
      )}
      {/* Dépliée (ou rien à déplier) : ceux que la lecture n'a pas rendus (500 au plus) se disent, avec la liste entière. */}
      {(deplie || caches === 0) && <EtAutres nombre={nombre} montres={toutes.filter((v) => !v.enPlace).length} href="/chantiers?etape=nouveau" className="text-presse" />}
    </Carte>
  );
}


/** Carte « À trier » du téléphone (et de l'ordinateur moyen) : trois chantiers, « Voir les N autres », les chantiers à part. */
export function CarteATrier({
  jour,
  aTrier,
  nouveau,
  aDecider,
  lignes,
  notes = null,
}: {
  jour: string;
  aTrier: number;
  nouveau: number;
  aDecider: number;
  lignes: LigneChantier[];
  /** Nouveau en notes (« 458 notés 5, 443 notés 4… ») : la phrase du haut ne les dit plus (G14), le bloc Nouveau les dit. */
  notes?: string | null;
}) {
  const { affichees } = useDecisions();
  const vues = affichees(lignes, LIGNES_MONTREES, "trier");
  const montrees = vues.filter((v) => !v.enPlace).length;
  const reste = Math.max(0, aTrier - montrees);
  if (aTrier === 0 && vues.length === 0) return null;
  return (
    // Un seul nombre pour Nouveau partout (celui du rail et de Chantiers) ; la différence avec la carte du dessus dite en une
    // phrase (« dont 16 appels d'offres à décider », listés plus haut).
    <Carte titre="Nouveau" compteur={nouveau}>
      {/* Lot 13 : les mieux notés d'abord. Le délai est sur chaque ligne (des titres par échéance se répéteraient). */}
      {notes && <p className="px-[18px] pb-0.5 text-courant font-semibold">{`${notes.charAt(0).toUpperCase()}${notes.slice(1)}.`}</p>}
      <p className="px-[18px] pb-1 text-second text-encre-2">
        {aDecider > 0 ? `Les mieux notés d'abord · dont ${aDecider} appel${aDecider > 1 ? "s" : ""} d'offres à décider, plus haut` : "Les mieux notés d'abord"}
      </p>
      <LignesADecider jour={jour} lignes={lignes} max={LIGNES_MONTREES} liste="trier" avecDelai />
      {reste > 0 && <LienCarte href="/chantiers?etape=nouveau">{VOIR_NOUVEAU}</LienCarte>}
      {aTrier === 0 && vues.length === 0 && <p className="px-[18px] pt-1 pb-2 text-courant text-encre-2">Tout est trié un par un.</p>}
    </Carte>
  );
}

/** Le lien vers Nouveau : sans nombre (celui de Nouveau est dans le titre de la carte, le même partout). */
const VOIR_NOUVEAU = "Voir tout Nouveau";

/** Contenu de la colonne « Nouveaux » de l'ordinateur : trois chantiers à trier (comme au téléphone), puis les chantiers à part. */
export function ColonneNouveaux({ jour, aTrier, detail, lignes }: { jour: string; aTrier: number; detail: string | null; lignes: LigneChantier[] }) {
  const { affichees } = useDecisions();
  const vues = affichees(lignes, LIGNES_MONTREES, "trier");
  const montrees = vues.filter((v) => !v.enPlace).length;
  const reste = Math.max(0, aTrier - montrees);
  if (vues.length === 0 && !detail) return null;
  return (
    <>
      {detail && <p className="px-1.5 pb-1 text-second text-encre-2">{detail}</p>}
      <LignesADecider jour={jour} lignes={lignes} max={LIGNES_MONTREES} liste="trier" avecDelai={false} surTuile />
      {reste > 0 && (
        <LienCarte href="/chantiers?etape=nouveau" className="min-h-12 justify-start px-1.5 text-[15px]">
          {VOIR_NOUVEAU}
        </LienCarte>
      )}
    </>
  );
}

/**
 * « À relire et envoyer » : d'abord les clients qui attendent une réponse, puis ce qui est prêt (trois lignes au plus) et
 * « Voir les N autres » (N : nombres du rail moins les lignes du rail montrées) ; à part, les lettres et offres bloquées. Le
 * devis porte « Ne pas l'envoyer », en toutes lettres.
 */
export function CarteARelire({
  clients,
  items,
  prets,
  enAttente,
  manques,
}: {
  clients: AFaire[];
  items: AFaire[];
  prets: number;
  enAttente: number;
  /** Ce qui manque aux lettres bloquées, en clair (le même texte qu'à l'ordinateur). */
  manques: string;
}) {
  const { nePasEnvoyer } = useDecisions();
  if (clients.length === 0 && prets === 0 && enAttente === 0) return null;
  const montres = items.slice(0, 3);
  const autres = Math.max(0, prets - montres.length);
  return (
    <Carte titre="À relire et envoyer">
      {[...clients, ...montres].map((a) => {
        const Icone = ICONES_A_FAIRE[a.icone];
        const devis = a.devis;
        return (
          <Fragment key={a.cle}>
            <Ligne
              pastille={<Icone />}
              tonPastille={a.icone === "devis" ? "document" : "neutre"}
              titre={a.titre}
              titreSurDeuxLignes
              // Ce qui attend en couleur (et le montant pour un devis), puis ce que c'est : le titre garde la largeur.
              sousTitreLong={a.icone === "devis"}
              sousTitre={
                <>
                  <span className={a.presse ? "font-bold text-presse" : "font-bold text-action-texte"}>{a.etat}</span>
                  {a.montant && (
                    <>
                      {" · "}
                      <Montant texte={a.montant} />
                    </>
                  )}
                  {a.sousTitre && `, ${a.sousTitre}`}
                </>
              }
              href={a.href}
            />
            {devis?.quoteId && (
              <div className="-mt-2 flex justify-end px-[18px] pb-1">
                <Bouton variante="discret" taille="compacte" icone={FileX} onClick={() => nePasEnvoyer(devis)}>
                  Ne pas l&apos;envoyer
                </Bouton>
              </div>
            )}
          </Fragment>
        );
      })}
      {autres > 0 && <LienCarte href="/a-valider">{autres === 1 ? "Voir l'autre" : `Voir les ${autres} autres`}</LienCarte>}
      {enAttente > 0 && (
        <Ligne
          pastille={<Hourglass />}
          titre={titreBloquees(enAttente)}
          titreSurDeuxLignes
          sousTitre={manques}
          sousTitreEntier
          fleche
          href="/a-valider"
          className={montres.length + clients.length > 0 ? "mt-1 border-t border-filet pt-3" : undefined}
        />
      )}
    </Carte>
  );
}

/** Tuile d'un devis dans la colonne Devis de l'ordinateur, avec « Ne pas l'envoyer » quand il est prêt et jamais envoyé. */
export function TuileDevis({ l, href, qui, montant }: { l: LigneChantier; href: string; qui: string; montant: string | null }) {
  const { nePasEnvoyer } = useDecisions();
  const blocage = motBlocage({ blocage: l.blocage, prixManquants: l.devis?.prixManquants ?? l.prixManquants, sorte: l.sorte });
  const pret = l.listes.includes("devis_a_envoyer") || l.listes.includes("devis_a_completer");
  return (
    <div className="rounded-tuile bg-carte-2">
      <Tuile
        titre={nomDevis(l).lieu}
        sousTitre={
          <>
            {/* Le même texte que la carte du téléphone : « 1 prix à compléter · CHF 136.80 HT pour l'instant ». */}
            {(blocage || montant) && (
              <span className="block">
                {blocage && <span className="font-bold text-presse">{blocage}</span>}
                {blocage && montant && " · "}
                {montant && <Montant texte={montant} />}
              </span>
            )}
            {lignesDevis(l).map((t) => (
              <span key={t} className="block font-semibold text-encre">
                {t}
              </span>
            ))}
            {titreAffiche(l) && <span className="line-clamp-2">{titreAffiche(l)}</span>}
            {qui && <span className="mt-0.5 block font-semibold text-encre">{qui}</span>}
          </>
        }
        href={href}
      />
      {pret && l.quoteId && (
        <div className="px-1 pb-1.5">
          <Bouton variante="discret" taille="compacte" icone={FileX} onClick={() => nePasEnvoyer(l)}>
            Ne pas l&apos;envoyer
          </Bouton>
        </div>
      )}
    </div>
  );
}

/** « CHF 136.80 HT pour l'instant » : le montant et « HT » ne se séparent jamais (seul « pour l'instant » peut passer à la ligne). */
function Montant({ texte }: { texte: string }) {
  const [montant, reste] = texte.split(/(?<= HT)/);
  return (
    <span className="font-semibold text-encre">
      <span className="whitespace-nowrap">{montant}</span>
      {reste}
    </span>
  );
}

/** Une lecture qui a échoué : on le dit, avec « Réessayer ». Jamais un écran qui ferait croire qu'il n'y a rien à faire. */
export function LectureImpossible({ titre, texte }: { titre: string; texte: string }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  return (
    <Carte className="lg:max-w-[640px]">
      <EtatVide
        icone={RotateCw}
        titre={titre}
        action={
          <Bouton icone={RotateCw} enCours={enCours} onClick={() => demarrer(() => router.refresh())}>
            Réessayer
          </Bouton>
        }
      >
        {texte}
      </EtatVide>
    </Carte>
  );
}

/** Titre de groupe d'une liste triée par note : « 456 avis notés 5 », « Pas encore notés ». */
function titreNote(note: number | null, parNote: Record<NoteCle, number> | null): { texte: string; presse: boolean } {
  if (note === null) return { texte: "Pas encore notés", presse: false };
  const n = parNote?.[String(note) as NoteCle];
  return { texte: n === undefined ? `Notés ${note}` : `${n} avis noté${n > 1 ? "s" : ""} ${note}`, presse: false };
}


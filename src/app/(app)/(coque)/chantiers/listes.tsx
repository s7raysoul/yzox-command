"use client";

import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { aRendre, delaiTresCourt, etatContacte, etatDevis, etatGarde, lienChantier, nomLigne, type AutreListe } from "@/chantiers/chantiers";
import { montantProvisoire, titreAffiche } from "@/chantiers/aujourdhui";
import { appartient, type Etape, type LigneChantier } from "@/chantiers/rail";
import { formatChf } from "@/offers/outcomes";
import { Bouton } from "@/kit/bouton";
import { BoutonCarte, Carte } from "@/kit/carte";
import { LigneSuivi, type LigneSuiviProps } from "@/kit/ligne-suivi";
import { RailEtapes } from "@/kit/etapes";
import { useDecisions, type Groupe } from "../../_decisions/decisions";
import type { Reprise } from "../../_decisions/reprise";
import { LigneEnBloc, LignesADecider } from "../_aujourdhui/a-trier";

// Listes de la page Chantiers (lot 3), rendues dans le fournisseur des décisions : Nouveau (les mêmes lignes et les mêmes
// gestes qu'Aujourd'hui), Gardé à Signé (une ligne qui dit ce qui est prêt ou ce qui bloque), et les listes hors des étapes
// (avec « Remettre à trier »). Les lignes viennent toutes de la même lecture que les nombres (page.tsx) ; « Voir la suite »
// montre les lignes déjà lues, par paquets, sans rien recompter.

/** Lignes montrées d'un coup, puis à chaque « Voir la suite ». */
export const PAQUET = 20;

/** « Voir la suite (48 de plus) » : le nombre qui reste, jamais un nombre inventé. */
function texteSuite(reste: number) {
  return reste === 1 ? "Voir le dernier" : `Voir la suite (${reste} de plus)`;
}

/** Ce que dit la ligne d'un chantier suivi, selon son étape. noms : les noms courts de ses entreprises. */
export function proprietesSuivi(l: LigneChantier, etape: Etape, jour: string, noms: string, depuis: string, court = false): LigneSuiviProps {
  const commun = {
    lieu: nomLigne(l),
    canton: l.sorte === "devis_plans" ? null : l.canton,
    objet: titreAffiche(l),
    entreprises: noms || null,
    href: lienChantier(l, depuis),
  };
  switch (etape) {
    case "garde": {
      const offre = l.sorte === "appel_offres";
      const delai = offre ? delaiTresCourt(l, jour) : null;
      const etat = etatGarde(l, jour, !delai, court);
      return { ...commun, droite: delai ? { texte: delai, presse: etat.ton === "presse" } : null, etat };
    }
    case "contacte": {
      const c = etatContacte(l, jour);
      return { ...commun, objet: c.parti, etat: c.relance };
    }
    case "devis":
    case "signe": {
      const montant = l.devis?.ht != null ? montantProvisoire(formatChf(l.devis.ht), appartient(l, "devis_a_completer")) : null;
      const etat = etatDevis(l, jour);
      return { ...commun, objet: [titreAffiche(l), l.sorte === "devis_plans" ? l.commune : null].filter(Boolean).join(", ") || null, droite: montant ? { texte: montant.replace(" pour l'instant", "") } : null, etat };
    }
    default:
      return commun;
  }
}

/** Chantiers à trier pas encore montrés : ceux de la lecture, moins les lignes décidées restées en place et celles montrées. */
function resteATrier(aTrier: readonly LigneChantier[], vues: readonly { ligne: LigneChantier; enPlace: unknown }[]) {
  const posees = new Set(vues.filter((v) => v.enPlace).map((v) => v.ligne.cle));
  return Math.max(0, aTrier.filter((l) => !posees.has(l.cle)).length - vues.filter((v) => !v.enPlace).length);
}

/** Lignes d'une étape suivie (Gardé à Signé), par paquets de 20. */
export function LignesSuivies({
  etape,
  jour,
  lignes,
  surTuile = false,
  vide,
}: {
  etape: Etape;
  jour: string;
  lignes: LigneChantier[];
  surTuile?: boolean;
  /** Ce que la colonne dit quand toutes ses lignes sont décidées ailleurs et tenues à leur place (texte d'état vide). */
  vide?: { titre: string; texte?: string };
}) {
  const { noms, tenues } = useDecisions();
  const [montrees, setMontrees] = useState(PAQUET);
  // Une ligne décidée ailleurs (tenue à sa place dans Nouveau tant que son message est là) n'apparaît pas une seconde fois ici.
  const visibles = lignes.filter((l) => !tenues.has(l.cle));
  const reste = Math.max(0, visibles.length - montrees);
  if (visibles.length === 0 && vide) {
    return (
      <p className="px-1.5 py-1.5 text-second leading-[1.45] text-encre-2">
        <b className="mb-1 block text-[15px] text-encre">{vide.titre}</b>
        {vide.texte}
      </p>
    );
  }
  return (
    <>
      {visibles.slice(0, montrees).map((l) => (
        <LigneSuivi key={l.cle} {...proprietesSuivi(l, etape, jour, noms(l.entreprises), `chantiers:${etape}`, surTuile)} surTuile={surTuile} />
      ))}
      {reste > 0 && (
        <BoutonCarte onClick={() => setMontrees((n) => n + PAQUET)} className={surTuile ? "min-h-12 justify-start px-1.5 text-[15px]" : undefined}>
          {texteSuite(reste)}
        </BoutonCarte>
      )}
    </>
  );
}

/**
 * Le nombre d'une étape tel qu'on le voit : celui de la lecture, moins les lignes de cette étape tenues à leur place après une
 * décision (elles sont décidées, et ne s'affichent pas ici). Rien quand il tombe à zéro.
 */
export function NombreEtape({ nombre, cles }: { nombre: number; cles: readonly string[] }) {
  const { tenues } = useDecisions();
  const n = nombre - cles.filter((c) => tenues.has(c)).length;
  return n > 0 ? <>{n}</> : null;
}

/** Le sélecteur des étapes, avec les mêmes nombres ajustés que les colonnes. */
export function RailChantiers({ nombres, cles, choisie, liens, className }: { nombres: number[]; cles: string[][]; choisie?: number; liens: string[]; className?: string }) {
  const { tenues } = useDecisions();
  const ajustes = nombres.map((n, i) => n - cles[i].filter((c) => tenues.has(c)).length);
  return <RailEtapes nombres={ajustes} choisie={choisie} lien={(i) => liens[i]} className={className} />;
}

/**
 * Nouveau, au téléphone : les appels d'offres à décider (tous), puis les chantiers à trier (par paquets de 20), avec les gestes
 * d'Aujourd'hui, puis la ligne des chantiers à mettre de côté en bloc. Les nombres des cartes sont ceux de la lecture.
 */
export function ListeNouveau({
  jour,
  aDecider,
  aTrier,
  nombreADecider,
  nombreATrier,
  groupes,
  vide,
}: {
  jour: string;
  aDecider: LigneChantier[];
  aTrier: LigneChantier[];
  nombreADecider: number;
  nombreATrier: number;
  groupes: Groupe[];
  /** Ce qui s'affiche quand il n'y a plus rien (ni ligne relue, ni ligne décidée restée en place). */
  vide: React.ReactNode;
}) {
  const { affichees } = useDecisions();
  const [montrees, setMontrees] = useState(PAQUET);
  const vues = affichees(aTrier, montrees, "trier");
  const reste = resteATrier(aTrier, vues);
  // Une ligne décidée reste à sa place tant que son message est là, même si la liste relue est vide.
  const decider = affichees(aDecider, "toutes", "decider");
  // Les nombres des cartes : ceux de la lecture, moins les lignes décidées encore tenues à leur place (elles ne comptent plus).
  const { tenues } = useDecisions();
  const compteDecider = nombreADecider - aDecider.filter((l) => tenues.has(l.cle)).length;
  const compteTrier = nombreATrier - aTrier.filter((l) => tenues.has(l.cle)).length;
  if (nombreADecider === 0 && nombreATrier === 0 && decider.length === 0 && vues.length === 0 && groupes.length === 0) return vide;
  return (
    <>
      {(nombreADecider > 0 || decider.length > 0) && (
        <Carte ton="presse" titre="Appels d'offres à décider" compteur={compteDecider}>
          <LignesADecider jour={jour} lignes={aDecider} max="toutes" liste="decider" avecDelai depuis="chantiers:nouveau" />
        </Carte>
      )}
      {(nombreATrier > 0 || vues.length > 0 || groupes.length > 0) && (
        <Carte titre="À trier" compteur={compteTrier}>
          <LignesADecider jour={jour} lignes={aTrier} max={montrees} liste="trier" avecDelai={false} depuis="chantiers:nouveau" />
          {reste > 0 && <BoutonCarte onClick={() => setMontrees((n) => n + PAQUET)}>{texteSuite(reste)}</BoutonCarte>}
          {nombreATrier === 0 && vues.length === 0 && <p className="px-[18px] pt-1 pb-2 text-courant text-encre-2">Tout est trié un par un.</p>}
          <LigneEnBloc groupes={groupes} />
        </Carte>
      )}
    </>
  );
}

/** Colonne Nouveau de l'ordinateur : les mêmes listes, sur des tuiles. */
export function ColonneNouveau({ jour, aDecider, aTrier, groupes }: { jour: string; aDecider: LigneChantier[]; aTrier: LigneChantier[]; groupes: Groupe[] }) {
  const { affichees } = useDecisions();
  const [montrees, setMontrees] = useState(PAQUET);
  const vues = affichees(aTrier, montrees, "trier");
  const reste = resteATrier(aTrier, vues);
  const decider = affichees(aDecider, "toutes", "decider");
  return (
    <>
      {decider.length > 0 && (
        <>
          <p className="px-1.5 pt-1 text-second font-bold text-presse">Appels d&apos;offres à décider</p>
          <LignesADecider jour={jour} lignes={aDecider} max="toutes" liste="decider" avecDelai surTuile depuis="chantiers:nouveau" />
        </>
      )}
      {vues.length > 0 && decider.length > 0 && <p className="px-1.5 pt-2 text-second font-bold text-encre-2">À trier</p>}
      <LignesADecider jour={jour} lignes={aTrier} max={montrees} liste="trier" avecDelai={false} surTuile depuis="chantiers:nouveau" />
      {reste > 0 && (
        <BoutonCarte onClick={() => setMontrees((n) => n + PAQUET)} className="min-h-12 justify-start px-1.5 text-[15px]">
          {texteSuite(reste)}
        </BoutonCarte>
      )}
      <LigneEnBloc groupes={groupes} surTuile />
    </>
  );
}

/**
 * Une liste hors des étapes : chaque chantier s'ouvre. « Remettre à trier » sous la ligne seulement quand le serveur l'a jugé
 * possible pour ce chantier (reprises : une décision du Tri, rien de parti ni d'engagé) ; il vise la décision montrée.
 * decisions : la décision enregistrée de chaque chantier (« Mis de côté » en contient d'écartés et de reportés). Les lignes
 * sont celles de la lecture de cette liste (page.tsx), la suite se lit par l'adresse (?n=).
 */
export function LignesAutres({
  liste,
  jour,
  lignes,
  reprises,
  decisions,
}: {
  liste: AutreListe;
  jour: string;
  lignes: LigneChantier[];
  reprises: Record<string, Reprise>;
  decisions: Record<string, string>;
}) {
  const { noms, reprendre, reprise, erreurDe } = useDecisions();
  return lignes.map((l) => {
    const aReprendre = l.projectId ? reprises[l.projectId] : undefined;
    const rendre = l.sorte === "appel_offres" ? aRendre(l, jour) : null;
    const decision = l.projectId ? decisions[l.projectId] : undefined;
    const etat =
      liste === "mis_de_cote" && decision
        ? decision === "ecarter"
          ? { texte: "Écarté avec d'autres : pas notre métier", ton: "neutre" as const }
          : { texte: "Reviendra à trier plus tard", ton: "neutre" as const }
        : liste === "reserve" && rendre
          ? { texte: `Offre ${rendre}`, ton: "neutre" as const }
          : null;
    return (
      <LigneSuivi
        key={l.cle}
        lieu={nomLigne(l)}
        canton={l.sorte === "devis_plans" ? null : l.canton}
        objet={titreAffiche(l)}
        etat={etat}
        entreprises={noms(l.entreprises) || null}
        href={lienChantier(l, `chantiers:${liste}`)}
        erreur={erreurDe(l.cle)}
        action={
          aReprendre ? (
            <Bouton variante="secondaire" taille="compacte" icone={RotateCcw} enCours={reprise(l.cle) === "en_cours"} onClick={() => reprendre(l, aReprendre)} aria-label={`Remettre ${nomLigne(l)} à trier`}>
              Remettre à trier
            </Bouton>
          ) : undefined
        }
      />
    );
  });
}

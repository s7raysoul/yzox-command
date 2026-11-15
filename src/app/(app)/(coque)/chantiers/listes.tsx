"use client";

import { ChevronRight, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { actionGarde, aRendre, bannieresGarde, echeanceLigne, etatContacte, besoinFiche, etatDevis, lienChantier, lignesDevis, nomDevis, nomLigne, RAISONS_ECART, type AutreListe } from "@/chantiers/chantiers";
import { texteEnvoi } from "@/offers/texte-envoi";
import type { EtatsEnvoi } from "@/chantiers/envois-suspens";
import { majuscule, montantProvisoire, titreAffiche } from "@/chantiers/aujourdhui";
import { appartient, type Etape, type LigneChantier } from "@/chantiers/rail";
import { formatChf } from "@/offers/outcomes";
import { Bouton } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import { BoutonCarte, Carte } from "@/kit/carte";
import { OptionLien, Panneau } from "@/kit/panneau";
import { LigneSuivi, type LigneSuiviProps } from "@/kit/ligne-suivi";
import { RailEtapes } from "@/kit/etapes";
import { useDepliee } from "@/kit/memoire-liste";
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
export function proprietesSuivi(l: LigneChantier, etape: Etape, jour: string, noms: string, depuis: string, envoi: EtatsEnvoi[string] | null = null): LigneSuiviProps {
  const commun = {
    lieu: nomLigne(l),
    canton: l.sorte === "devis_plans" ? null : l.canton,
    objet: titreAffiche(l),
    entreprises: noms || null,
    href: lienChantier(l, depuis),
  };
  switch (etape) {
    case "garde":
      // L'échéance qui range la ligne (la base trie sur elle), puis l'action à faire en ton neutre (G1, G3).
      return { ...commun, echeance: echeanceLigne(l, jour), etat: actionGarde(l, jour) };
    case "contacte": {
      const c = etatContacte(l, jour);
      // Une offre réservée dont l'envoi n'a jamais été confirmé : on le dit, plutôt que « Lettre envoyée ».
      // Une offre réservée pas encore confirmée : « Envoi en cours… » (neutre), puis « Envoi non confirmé » (orangé).
      if (envoi) return { ...commun, etat: { texte: texteEnvoi(envoi)!, ton: envoi === "non_confirme" ? "presse" : "neutre" } };
      return { ...commun, objet: c.parti, etat: c.relance };
    }
    case "devis":
    case "signe": {
      const montant = l.devis?.ht != null ? montantProvisoire(formatChf(l.devis.ht), appartient(l, "devis_a_completer")) : null;
      const etat = etatDevis(l, jour);
      // Le lieu (sans canton, comme partout), puis « Devis n° … », puis le client sur sa ligne (nomDevis, lignesDevis).
      return { ...commun, lieu: nomDevis(l).lieu, canton: null, objetEntier: true, objet: <>{lignesDevis(l).map((t) => <span key={t} className="block">{t}</span>)}</>, droite: montant ? { texte: montant.replace(" pour l'instant", "") } : null, etat };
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
  envois = {},
  fiches = {},
  entreprisesDesLettres = {},
  tenir = true,
}: {
  etape: Etape;
  jour: string;
  lignes: LigneChantier[];
  surTuile?: boolean;
  /** Ce que la colonne dit quand elle n'a aucune ligne (texte d'état vide). */
  vide?: { titre: string; texte?: string };
  /** Chantiers dont une offre attend la confirmation de son envoi (Contacté), avec l'état de cet envoi. */
  envois?: EtatsEnvoi;
  /** Adresse de la fiche de chaque entreprise (bannière des coordonnées). */
  fiches?: Record<string, string>;
  /** L'entreprise de la lettre de chaque ligne (identifiant de la lettre → entreprise), pour nommer la bonne fiche. */
  entreprisesDesLettres?: Record<string, string>;
  /**
   * Les lignes décidées dans Nouveau y restent tenues le temps de leur message : ici, elles ne s'affichent pas une seconde
   * fois, tant que Nouveau est à l'écran (colonnes de l'ordinateur). Sans Nouveau à l'écran (une seule étape au téléphone),
   * false : elles s'affichent et comptent ici tout de suite.
   */
  tenir?: boolean;
}) {
  const { noms, tenues: toutesTenues } = useDecisions();
  const tenues = tenir ? toutesTenues : new Set<string>();
  // Dépliée comme on l'a laissée quand on revient à la liste par l'historique (kit/memoire-liste.ts).
  const [montrees, voirLaSuite] = useDepliee(`${etape}${surTuile ? ":colonne" : ""}`, PAQUET);
  // Une ligne décidée ailleurs (tenue à sa place dans Nouveau tant que son message est là) n'apparaît pas une seconde fois ici.
  const visibles = lignes.filter((l) => !tenues.has(l.cle));
  const reste = Math.max(0, visibles.length - montrees);
  if (visibles.length === 0 && vide) {
    // Toutes ses lignes viennent d'être décidées dans Nouveau (tenues à leur place le temps du message) : jamais « aucun ».
    const tenu = lignes.length > 0;
    return (
      <p className="px-1.5 py-1.5 text-second leading-[1.45] text-encre-2">
        <b className="mb-1 block text-[15px] text-encre">{tenu ? "Arrive dans un instant" : vide.titre}</b>
        {tenu ? "Le chantier que vous venez de décider se range ici dès que son message se ferme." : vide.texte}
      </p>
    );
  }
  const bannieres = etape === "garde" ? bannieresGarde(visibles, entreprisesDesLettres) : [];
  return (
    <>
      {/* Une seule bannière pour la cause commune, en tête (G1) : les lignes disent ensuite l'action, sans répéter la cause. */}
      {bannieres.length > 0 && <BanniereFiches bannieres={bannieres} noms={noms} fiches={fiches} surTuile={surTuile} />}
      {visibles.slice(0, montrees).map((l) => (
        <LigneSuivi
          key={l.cle}
          {...proprietesSuivi(l, etape, jour, noms(l.entreprises), `chantiers:${etape}`, l.projectId ? (envois[l.projectId] ?? null) : null)}
          surTuile={surTuile}
        />
      ))}
      {reste > 0 && (
        <BoutonCarte onClick={voirLaSuite} className={surTuile ? "min-h-12 justify-start px-1.5 text-[15px]" : undefined}>
          {texteSuite(reste)}
        </BoutonCarte>
      )}
    </>
  );
}


/**
 * La cause commune des gardés, dite une fois : les coordonnées d'une entreprise (sa fiche) qui manquent à ses lettres. Une
 * seule bannière, même pour plusieurs entreprises (un lien par fiche) : jamais un mur de bannières au-dessus de la liste.
 */
function BanniereFiches({
  bannieres,
  noms,
  fiches,
  surTuile,
}: {
  bannieres: { companyId: string; n: number; offres: number; debloque: boolean }[];
  noms: (ids: readonly string[]) => string;
  fiches: Record<string, string>;
  surTuile: boolean;
}) {
  const lien = (id: string) => fiches[id] ?? `/entreprises/${id}#administratif`;
  const seule = bannieres.length === 1 ? bannieres[0] : null;
  const n = bannieres.reduce((t, b) => t + b.n, 0);
  const debloque = bannieres.every((b) => b.debloque);
  const offres = bannieres.reduce((t, b) => t + b.offres, 0);
  return (
    <div className={surTuile ? "rounded-tuile bg-action-douce px-3 py-2.5" : "bg-action-douce/60 px-[18px] py-3"}>
      <p className="text-second font-semibold text-encre">
        {seule
          ? `${majuscule(besoinFiche(seule.n, seule.offres, seule.debloque, noms([seule.companyId]) || null))}.`
          : `${majuscule(besoinFiche(n, offres, debloque))} :`}
      </p>
      {seule ? (
        <Link href={lien(seule.companyId)} className="inline-flex min-h-12 items-center text-courant font-bold text-action-texte hover:underline">
          Compléter la fiche, une fois
        </Link>
      ) : (
        // Sur la tuile d'une colonne étroite, des liens plus serrés : deux par ligne, au lieu d'une pile.
        <ul className={cn("mt-1 flex flex-wrap", surTuile ? "gap-x-3" : "gap-x-4")}>
          {bannieres.map((b) => (
            <li key={b.companyId}>
              <Link
                href={lien(b.companyId)}
                className={cn("inline-flex items-center gap-0.5 font-bold text-action-texte hover:underline", surTuile ? "min-h-11 text-second" : "min-h-12 text-courant")}
              >
                {noms([b.companyId]) || "Fiche"}
                <ChevronRight aria-hidden className="size-4" />
                <span className="sr-only">{`: compléter la fiche (${besoinFiche(b.n, b.offres, b.debloque)})`}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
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
export function RailChantiers({
  nombres,
  cles,
  choisie,
  liens,
  tenir = true,
  className,
}: {
  nombres: number[];
  cles: string[][];
  choisie?: number;
  liens: string[];
  /** false quand la liste montrée n'est pas Nouveau : aucune ligne n'y est tenue, les nombres sont ceux de la lecture. */
  tenir?: boolean;
  className?: string;
}) {
  const { tenues } = useDecisions();
  const ajustes = nombres.map((n, i) => n - (tenir ? cles[i].filter((c) => tenues.has(c)).length : 0));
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
  const [montrees, voirLaSuite] = useDepliee("a-trier", PAQUET);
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
        <Carte ton="presse" titre="Appels d'offres qui ferment bientôt" compteur={compteDecider}>
          <LignesADecider jour={jour} lignes={aDecider} max="toutes" liste="decider" avecDelai depuis="chantiers:nouveau" />
        </Carte>
      )}
      {(nombreATrier > 0 || vues.length > 0 || groupes.length > 0) && (
        <Carte titre="À trier" compteur={compteTrier}>
          <LignesADecider jour={jour} lignes={aTrier} max={montrees} liste="trier" avecDelai={false} depuis="chantiers:nouveau" />
          {reste > 0 && <BoutonCarte onClick={voirLaSuite}>{texteSuite(reste)}</BoutonCarte>}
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
  const [montrees, voirLaSuite] = useDepliee("a-trier:colonne", PAQUET);
  const vues = affichees(aTrier, montrees, "trier");
  const reste = resteATrier(aTrier, vues);
  const decider = affichees(aDecider, "toutes", "decider");
  return (
    <>
      {decider.length > 0 && (
        <>
          <p className="px-1.5 pt-1 text-second font-bold text-presse">Appels d&apos;offres qui ferment bientôt</p>
          <LignesADecider jour={jour} lignes={aDecider} max="toutes" liste="decider" avecDelai surTuile depuis="chantiers:nouveau" />
        </>
      )}
      {vues.length > 0 && decider.length > 0 && <p className="px-1.5 pt-2 text-second font-bold text-encre-2">À trier</p>}
      <LignesADecider jour={jour} lignes={aTrier} max={montrees} liste="trier" avecDelai={false} surTuile depuis="chantiers:nouveau" />
      {reste > 0 && (
        <BoutonCarte onClick={voirLaSuite} className="min-h-12 justify-start px-1.5 text-[15px]">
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
  decisions: Record<string, { decision: string; raison: string | null }>;
}) {
  const { noms, reprendre, reprise, erreurDe } = useDecisions();
  return lignes.map((l) => {
    const aReprendre = l.projectId ? reprises[l.projectId] : undefined;
    const rendre = l.sorte === "appel_offres" ? aRendre(l, jour) : null;
    const lue = l.projectId ? decisions[l.projectId] : undefined;
    const decision = lue?.decision;
    // Écartés : la raison, comme la liste le promet (M4).
    const raison = lue?.raison ? RAISONS_ECART[lue.raison] : null;
    const etat =
      liste === "ecarte" && decision === "ecarter"
        ? { texte: raison ? `Écarté : ${raison.toLowerCase()}` : "Écarté", ton: "neutre" as const }
        : liste === "mis_de_cote" && decision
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

/**
 * Les listes hors des étapes, au téléphone : une ligne « Autres listes › » qui ouvre un panneau (toutes les listes, avec leur
 * nombre), et « Délai manqué » en évidence s'il compte (un gardé dont le délai a filé ne doit pas rester caché).
 */
export function AutresListesTelephone({
  autres,
  choisie,
  montrerManque = true,
}: {
  autres: { code: AutreListe; titre: string; nombre: number; href: string }[];
  choisie: AutreListe | null;
  /** « Délai manqué : N » en bande : seulement sur Nouveau et Gardé. */
  montrerManque?: boolean;
}) {
  const [ouvert, setOuvert] = useState(false);
  const prise = autres.find((l) => l.code === choisie);
  const manque = montrerManque ? autres.find((l) => l.code === "delai_passe" && l.nombre > 0 && l.code !== choisie) : undefined;
  return (
    <div className="flex flex-col gap-2 lg:hidden">
      <button
        type="button"
        onClick={() => setOuvert(true)}
        className="flex min-h-12 w-full items-center gap-2 rounded-full px-4 text-left text-[15px] font-semibold text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte"
      >
        <span className="min-w-0 flex-1">{prise ? `Autres listes : ${prise.titre} (${prise.nombre})` : "Autres listes"}</span>
        <ChevronRight aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
      </button>
      {manque && (
        <Link href={manque.href} className="flex min-h-12 items-center gap-2 rounded-full bg-presse-fond px-4 text-[15px] font-bold text-presse">
          {`${manque.titre} : ${manque.nombre}`}
          <ChevronRight aria-hidden className="ml-auto size-5 shrink-0 stroke-2" />
        </Link>
      )}
      <Panneau ouvert={ouvert} onFermer={() => setOuvert(false)} titre="Autres listes" intro="Ce qui n'est pas dans les cinq étapes : reporté, mis de côté, écarté, fermé…">
        <div className="flex flex-col gap-1">
          {autres.map((l) => (
            <OptionLien key={l.code} titre={`${l.titre} (${l.nombre})`} href={l.href} onClick={() => setOuvert(false)} aria-current={l.code === choisie ? "page" : undefined} />
          ))}
        </div>
      </Panneau>
    </div>
  );
}

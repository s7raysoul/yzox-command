"use client";

import { ChevronRight, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { actionGarde, aRendre, bannieresGarde, echeanceLigne, etatContacte, besoinFiche, etatDevis, lienChantier, lignesDevis, nomDevis, nomLigne, RAISONS_ECART, type AutreListe } from "@/chantiers/chantiers";
import { texteEnvoi } from "@/offers/texte-envoi";
import { etatLigneDevis, MOTS_ETAT } from "@/quotes/etat-devis";
import { lienDuDevis } from "@/quotes/lien-du-devis";
import { ETATS_DES_DEVIS, type DevisParEtat, type LigneDevis } from "@/quotes/par-etat";
import type { EtatsEnvoi } from "@/chantiers/envois-suspens";
import { majuscule, titreAffiche } from "@/chantiers/aujourdhui";
import { type Etape, type LigneChantier, type NoteCle } from "@/chantiers/rail";
import { formatChf } from "@/offers/outcomes";
import { montantDeLaLigne, sansDevisPerduEnSigne } from "@/chantiers/montant-ligne";
import { Bouton } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import { BoutonCarte, Carte, LienCarte } from "@/kit/carte";
import { OptionLien, Panneau } from "@/kit/panneau";
import { LigneSuivi, type LigneSuiviProps } from "@/kit/ligne-suivi";
import { RailEtapes } from "@/kit/etapes";
import { useDepliee } from "@/kit/memoire-liste";
import { useDecisions } from "../../_decisions/decisions";
import type { FiltresChantiers } from "@/chantiers/type-chantier";
import { useEntrepriseDuLien, useFiltresDuLien } from "@/kit/entreprise-du-lien";
import { ResumeNotes } from "@/kit/notes";
import type { Reprise } from "../../_decisions/reprise";
import { LignesADecider } from "../_aujourdhui/a-trier";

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
export function proprietesSuivi(
  l: LigneChantier,
  etape: Etape,
  jour: string,
  noms: string,
  depuis: string,
  envoi: EtatsEnvoi[string] | null = null,
  entreprise: string | null = null,
  filtres: Partial<FiltresChantiers> = {},
): LigneSuiviProps {
  const commun = {
    lieu: nomLigne(l),
    canton: l.sorte === "devis_plans" ? null : l.canton,
    objet: titreAffiche(l),
    entreprises: noms || null,
    href: lienChantier(l, depuis, entreprise, filtres),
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
      return { ...commun, objet: filtres.type ? commun.objet : c.parti, etat: c.relance };
    }
    case "devis":
    case "signe": {
      // Une offre déposée ouvre son avis, même si le chantier porte aussi un devis abandonné.
      if (l.sousEtat === "offre_deposee") return { ...commun, etat: etatDevis(l, jour) };
      // Signé par une lettre ou une offre, avec un devis perdu sur la ligne : montrée sans ce devis (sansDevisPerduEnSigne).
      const ld = sansDevisPerduEnSigne(l);
      // En Signé, le montant gagné de la ligne (signe_ht) ; sinon celui du devis (montantDeLaLigne : jamais les deux additionnés).
      const montant = montantDeLaLigne(ld);
      const etat = etatDevis(ld, jour);
      // Sous un type, c'est l'avis qui est compté. Son devis ou sa lettre reste accessible depuis la fiche.
      if (filtres.type && l.projectId) return { ...commun, etat };
      // Le lieu (sans canton, comme partout), puis « Devis n° … », puis le client sur sa ligne (nomDevis, lignesDevis).
      // La ligne ouvre le devis lui-même (lot 5) ; une offre déposée (sans devis) ouvre son chantier.
      // Sans devis (offre déposée ou gagnée, lettre signée) : l'objet du chantier, pas un « Devis » qui n'existe pas (lot 8).
      const objet = ld.devis ? <>{lignesDevis(ld).map((t) => <span key={t} className="block">{t}</span>)}</> : commun.objet;
      return { ...commun, href: ld.quoteId ? lienDuDevis(ld.quoteId) : commun.href, lieu: nomDevis(ld).lieu, canton: null, objetEntier: Boolean(ld.devis), objet, droite: montant ? { texte: montant.replace(" pour l'instant", "") } : null, etat };
    }
    default:
      return commun;
  }
}


/**
 * Une ligne de devis (maquette écran 3) : le client d'abord (à qui on pense pour un devis), puis le lieu et l'entreprise, l'état
 * en couleur, le total TVA comprise à droite ; elle ouvre le devis. Sur la fiche d'un client (`parClient` faux), le client est
 * déjà en titre de page : la ligne commence par le lieu et dit le numéro.
 */
export function proprietesDevis(l: LigneDevis, jour: string, nom: string, parClient = true): LigneSuiviProps {
  // Le chantier tapé (« Villa Dupont, Pully »), la commune ou la ville du client seulement à défaut (chantierDuDevis) ; un titre
  // qui redit le client n'est pas un chantier (titre-redit).
  const titre = parClient ? (l.client ?? l.chantier ?? l.titre) : (l.chantier ?? l.titre);
  const lieu = parClient && l.client ? l.chantier : null;
  return {
    lieu: titre,
    canton: null,
    objetEntier: true,
    objet: [lieu, nom || null, parClient ? null : `n° ${l.number}`].filter(Boolean).join(" · ") || null,
    // Chaque montant dit ce qu'il est (TTC : TVA comprise), aussi quand un prix manque encore.
    droite: l.montantTTC !== null ? { texte: `${formatChf(l.montantTTC)} TVA comprise` } : null,
    etat: etatLigneDevis(l, jour),
    href: lienDuDevis(l.id),
  };
}

/** Des lignes de devis hors de Chantiers (la fiche d'un client) : mêmes lignes, noms des entreprises donnés par la page. */
export function LignesDevis({ lignes, jour, noms }: { lignes: LigneDevis[]; jour: string; noms: Record<string, string> }) {
  return lignes.map((l) => <LigneSuivi key={l.id} {...proprietesDevis(l, jour, noms[l.companyId] ?? "", false)} />);
}

/**
 * L'étape Devis (lot 5) : tous les devis, rangés par état, d'une seule lecture (lireLesDevisParEtat : listes et nombres
 * ensemble) ; À finir d'abord, puis À relancer, Envoyés, Signés et Perdus (seulement s'il y en a). Les offres déposées (appels d'offres, sans devis) viennent du
 * rail, à part. Un état sans devis dit ce qui viendra là, au lieu de disparaître. Chaque ligne ouvre le devis lui-même.
 */
export function ListeDevis({ jour, devis, offres, totalOffres, nombres = null }: { jour: string; devis: DevisParEtat; offres: LigneChantier[]; totalOffres?: number; nombres?: string | null }) {
  const { noms } = useDecisions();
  const VIDES = {
    a_finir: "Rien à finir : chaque devis est parti.",
    a_relancer: "Rien à relancer. Un devis envoyé sans réponse vient ici quand sa relance est due.",
    envoye: "Aucun devis chez un client pour l'instant.",
    signe: "Aucun devis signé pour l'instant. Un devis signé par le client, en ligne ou sur papier, vient ici.",
    perdu: "",
  } as const;
  const bordure = "[&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet";
  // Les cinq états, dans l'ordre du travail ; Perdus seulement quand il y en a (rien à y faire).
  const etats = ETATS_DES_DEVIS.filter((e) => e !== "perdu" || devis.nombres.perdu > 0);
  return (
    <>
      {devis.erreur && <p className="rounded-carte bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">{devis.erreur}</p>}
      {nombres && <p className="px-1 text-second text-encre-2">{nombres}</p>}
      {etats.map((etat) => {
        const liste = devis.listes[etat];
        return (
          <Carte key={etat} titre={MOTS_ETAT[etat].plusieurs} compteur={devis.nombres[etat]} className={bordure}>
            {liste.length === 0 ? (
              <p className="px-[18px] pt-0.5 pb-3 text-courant text-encre-2">{VIDES[etat]}</p>
            ) : (
              liste.map((l) => <LigneSuivi key={l.id} {...proprietesDevis(l, jour, noms([l.companyId]))} />)
            )}
          </Carte>
        );
      })}
      <ListeOffresDeposees jour={jour} offres={offres} total={totalOffres} />
    </>
  );
}

/** Les offres déposées (appels d'offres rendus, sans devis), venues du rail : à part des devis. */
export function ListeOffresDeposees({ jour, offres, total = offres.length }: { jour: string; offres: LigneChantier[]; total?: number }) {
  const { noms } = useDecisions();
  const lienEntreprise = useEntrepriseDuLien();
  const filtres = useFiltresDuLien();
  if (offres.length === 0) return null;
  return (
    <Carte titre="Offres déposées" compteur={total} className="xl:max-w-[760px] [&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
      {offres.map((l) => (
        <LigneSuivi key={l.cle} {...proprietesSuivi(l, "devis", jour, noms(l.entreprises), "chantiers:devis", null, lienEntreprise, filtres)} />
      ))}
    </Carte>
  );
}

const TON_TABLEAU: Record<"pret" | "presse" | "bloque" | "neutre", string> = {
  pret: "font-semibold text-action-texte",
  presse: "font-semibold text-presse",
  bloque: "font-semibold text-presse",
  neutre: "text-encre-2",
};

/**
 * L'étape Devis sur ordinateur large (maquette écran 5) : un seul tableau rangé par état, client, chantier, entreprise, où il en
 * est, total TVA comprise. Les mêmes lignes, les mêmes mots et les mêmes montants que la liste du téléphone ; toute la rangée
 * ouvre le devis. Signés et Perdus en dernier, Perdus seulement s'il y en a.
 */
export function TableauDevis({ jour, devis }: { jour: string; devis: DevisParEtat }) {
  const { noms } = useDecisions();
  const etats = ETATS_DES_DEVIS.filter((e) => devis.listes[e].length > 0);
  if (etats.length === 0) return null;
  return (
    <Carte as="div" className="overflow-hidden py-0!">
      <table className="w-full border-collapse text-courant">
        <caption className="sr-only">Vos devis, rangés par état</caption>
        <thead>
          <tr className="border-b border-filet text-left text-second font-bold text-encre-2">
            <th scope="col" className="px-[18px] py-3">Client</th>
            <th scope="col" className="px-3 py-3">Chantier</th>
            <th scope="col" className="px-3 py-3">Entreprise</th>
            <th scope="col" className="px-3 py-3">Où il en est</th>
            <th scope="col" className="px-[18px] py-3 text-right">Total TVA comprise</th>
          </tr>
        </thead>
        {etats.map((etat) => (
          <tbody key={etat}>
            <tr className="bg-carte-2">
              <th scope="colgroup" colSpan={5} className="px-[18px] py-2 text-left text-[15px] font-bold">
                {MOTS_ETAT[etat].plusieurs}
                <span className="ml-2 font-semibold text-encre-2">{devis.nombres[etat]}</span>
              </th>
            </tr>
            {devis.listes[etat].map((l) => {
              const e = etatLigneDevis(l, jour);
              return (
                <tr
                  key={l.id}
                  className="relative border-t border-filet align-top first:border-t-0 hover:bg-carte-2/60 has-[a:focus-visible]:outline-3 has-[a:focus-visible]:-outline-offset-3 has-[a:focus-visible]:outline-focus"
                >
                  <td className="px-[18px] py-3">
                    <Link
                      href={lienDuDevis(l.id)}
                      className="font-semibold [overflow-wrap:anywhere] after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
                    >
                      {l.client ?? l.chantier ?? l.titre}
                    </Link>
                    <span className="block text-second text-encre-2">n°&nbsp;{l.number}</span>
                  </td>
                  <td className="px-3 py-3 [overflow-wrap:anywhere]">{l.client ? (l.chantier ?? "") : ""}</td>
                  <td className="px-3 py-3">{noms([l.companyId])}</td>
                  <td className={cn("px-3 py-3", TON_TABLEAU[e.ton])}>{e.texte}</td>
                  <td className="px-[18px] py-3 text-right font-bold whitespace-nowrap">{l.montantTTC !== null ? formatChf(l.montantTTC) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </Carte>
  );
}

/** Une seule pagination pour les avis à décider et ceux déjà gardés. Les regrouper par étape changerait
 * l'ordre de pertinence et un second bouton de suite pourrait laisser des avis repliés au changement de page. */
export function LignesAvecSuivi({
  liste, jour, lignes, envois, entreprisesDesLettres,
}: {
  liste: "fin_proche" | "nouveaux_du_matin";
  jour: string;
  lignes: LigneChantier[];
  envois: EtatsEnvoi;
  entreprisesDesLettres: Record<string, string>;
}) {
  const { noms } = useDecisions();
  const entreprise = useEntrepriseDuLien();
  const filtres = useFiltresDuLien();
  const depuis = `chantiers:${liste}`;
  const bannieres = bannieresGarde(lignes.filter((l) => l.etape === "garde"), entreprisesDesLettres);
  const suivies = new Map<string, React.ReactNode>();
  for (const l of lignes) {
    if (!l.etape || l.etape === "nouveau") continue;
    const envoi = l.projectId ? (envois[l.projectId] ?? null) : null;
    suivies.set(l.cle, <LigneSuivi {...proprietesSuivi(l, l.etape, jour, noms(l.entreprises), depuis, envoi, entreprise, filtres)} />);
  }
  return (
    <>
      {bannieres.length > 0 && <BanniereFiches bannieres={bannieres} noms={noms} fiches={{}} surTuile={false} />}
      <LignesADecider jour={jour} lignes={lignes} max="toutes" liste="trier" avecDelai depuis={depuis} suivies={suivies} />
    </>
  );
}

/** Lignes d'une étape suivie (Gardé à Signé), par paquets de 20. */
export function LignesSuivies({
  etape,
  suiteEtape,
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
  /** Après le dernier paquet de cette page, reprendre sur la clé de l'étape. */
  suiteEtape?: string | null;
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
  const lienEntreprise = useEntrepriseDuLien();
  const filtres = useFiltresDuLien();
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
          {...proprietesSuivi(l, etape, jour, noms(l.entreprises), `chantiers:${etape}`, l.projectId ? (envois[l.projectId] ?? null) : null, lienEntreprise, filtres)}
          surTuile={surTuile}
        />
      ))}
      {reste > 0 && (
        <BoutonCarte onClick={voirLaSuite} className={surTuile ? "min-h-12 justify-start px-1.5 text-[15px]" : undefined}>
          {texteSuite(Math.min(reste, PAQUET))}
        </BoutonCarte>
      )}
      {reste === 0 && suiteEtape && (
        <LienCarte href={suiteEtape} prefetch={false} className={surTuile ? "min-h-12 justify-start px-1.5 text-[15px]" : undefined}>
          Voir la suite
        </LienCarte>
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
  // Sans adresse donnée : /completer mène à la carte quand ce qui manque s'y saisit, sinon au bloc administratif.
  const lien = (id: string) => fiches[id] ?? `/entreprises/${id}/completer`;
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
 * « Voir la suite » de Nouveau et des autres listes : l'adresse de la page suivante, calculée par le serveur (suiteNouveau : même départ sous
 * 500 lignes, puis la clé de place de la dernière ligne lue). reste : avis après ceux montrés ; null quand la position n'est
 * pas un nombre (liste reprise après une clé).
 */
export type SuiteNouveau = { href: string; reste: number | null; repli?: boolean } | null;

/** Repère posé au clic sur un « Voir la suite » qui replie le début de la liste : la page suivante s'ouvre sur ses avis. */
const CLE_REPLI = "chantiers:nouveau-repli";

/** « Voir la suite » qui replie : retenir qu'on arrive par là (le stockage peut manquer : rien ne casse). */
function poserRepli() {
  try {
    sessionStorage.setItem(CLE_REPLI, "1");
  } catch {}
}

/**
 * Arrivée par un « Voir la suite » qui a replié le début de la liste (au-delà de 500 avis) : la carte s'ouvre sur ses
 * nouveaux avis, en haut de l'écran, au lieu d'un saut de position. Le retour par l'historique n'est pas touché.
 */
function useArriveeApresRepli(id: string) {
  // La liste ne se remonte pas d'une page à l'autre : l'effet suit la clé de l'adresse (chaque repli en donne une nouvelle).
  const cle = useSearchParams().get("apres");
  useEffect(() => {
    let arrive = false;
    try {
      arrive = sessionStorage.getItem(CLE_REPLI) === "1";
      sessionStorage.removeItem(CLE_REPLI);
    } catch {}
    if (!arrive) return;
    // Sur « Avis 501 à 550 sur 1 317 », juste au-dessus du premier nouvel avis ; sinon sur la carte.
    (document.getElementById("nouveau-plage") ?? document.getElementById(id))?.scrollIntoView({ block: "start" });
  }, [id, cle]);
}

/** Après une clé, il peut rester moins de 50 avis. On ne promet un nombre que si on le connaît. */
function texteSuiteNouveau(reste: number | null, avecTotal: boolean) {
  if (reste === null) return "Voir la suite";
  return reste > PAQUET_NOUVEAU ? `Voir la suite (${PAQUET_NOUVEAU} de plus${avecTotal ? ` sur ${reste}` : ""})` : texteSuite(reste);
}

export function LienSuite({ suite, dans }: { suite: NonNullable<SuiteNouveau>; dans: "nouveau" | "colonne" | "autre" }) {
  const versPlage = dans === "autre" && suite.repli;
  return (
    <LienCarte
      href={versPlage ? `${suite.href}#autre-plage` : suite.href}
      prefetch={false}
      replace={dans !== "autre"}
      scroll={Boolean(versPlage)}
      onClick={dans === "nouveau" && suite.repli ? poserRepli : undefined}
      className={dans === "colonne" ? "min-h-12 justify-start px-1.5 text-[15px]" : undefined}
    >
      {texteSuiteNouveau(suite.reste, dans !== "colonne")}
    </LienCarte>
  );
}

/**
 * Nouveau (lot 13 : tout montré, trié par note), au téléphone : tous les avis, les mieux notés d'abord, avec un titre par note
 * (« 456 avis notés 5 ») et la note de chaque entreprise sur chaque ligne ; ✕ ✓ comme partout. Lu par pages de 50 dans
 * l'adresse (« Voir la suite » : ?n=, puis ?apres=<clé de place>), ce qui garde la liste dépliée et sa position au retour d'un chantier. Le compteur de
 * la carte est le nombre d'avis de la liste (filtre compris).
 */
export function ListeNouveau({
  jour,
  lignes,
  total,
  parNote,
  suite,
  vide,
}: {
  jour: string;
  lignes: LigneChantier[];
  total: number;
  parNote: Record<NoteCle, number> | null;
  suite: SuiteNouveau;
  vide: React.ReactNode;
}) {
  const { affichees, tenues } = useDecisions();
  useArriveeApresRepli("liste-nouveau");
  const vues = affichees(lignes, "toutes", "trier");
  if (total === 0 && vues.length === 0) return vide;
  const compte = total - lignes.filter((l) => tenues.has(l.cle)).length;
  return (
    // Au téléphone, la carte commence plus près de son titre : deux lignes de liste visibles sans défiler (390 × 844).
    <Carte id="liste-nouveau" titre="Nouveau" compteur={compte} className="max-lg:pt-1! scroll-mt-4">
      <LignesADecider jour={jour} lignes={lignes} max="toutes" liste="trier" avecDelai={false} groupes="note" parNote={parNote} depuis="chantiers:nouveau" rangee />
      {vues.length === 0 && total > 0 && <p className="px-[18px] py-2 text-courant text-encre-2">Il ne reste plus d’avis après cette position.</p>}
      {suite && <LienSuite suite={suite} dans="nouveau" />}
    </Carte>
  );
}

/** Avis ajoutés à chaque « Voir la suite » de Nouveau. */
const PAQUET_NOUVEAU = 50;

/** Colonne Nouveau de l'ordinateur : les mêmes avis, sur des tuiles, avec la même suite. */
export function ColonneNouveau({ jour, lignes, suite }: { jour: string; lignes: LigneChantier[]; suite: SuiteNouveau }) {
  return (
    <>
      <LignesADecider jour={jour} lignes={lignes} max="toutes" liste="trier" avecDelai={false} surTuile groupes="note" depuis="chantiers:nouveau" />
      {suite && <LienSuite suite={suite} dans="colonne" />}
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
  const lienEntreprise = useEntrepriseDuLien();
  const filtres = useFiltresDuLien();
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
        // Fermés sans décision : la meilleure note (« Chauffage 5/5 »), pas les noms de toutes les entreprises sur chaque ligne.
        entreprises={liste === "clos" && l.notes.length > 0 ? <ResumeNotes notes={l.notes} max={1} /> : noms(l.entreprises) || null}
        href={lienChantier(l, `chantiers:${liste}`, lienEntreprise, filtres)}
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
  forme = "complet",
}: {
  /** detail : ce que la liste contient, en une ligne sous son nom (« Plus tard » et « Mis de côté » se distinguent). */
  autres: { code: AutreListe; titre: string; nombre: number; href: string; detail?: string }[];
  choisie: AutreListe | null;
  /** « Délai manqué : N » en bande : seulement sur Nouveau et Gardé. */
  montrerManque?: boolean;
  /**
   * « pastille » : le seul bouton, à sa largeur, sur la ligne du titre (gagne une ligne au-dessus de la liste) ; « bande » : la
   * seule bande « Délai manqué » quand elle compte ; « complet » : les deux, l'un sous l'autre.
   */
  forme?: "complet" | "pastille" | "bande";
}) {
  const [ouvert, setOuvert] = useState(false);
  const prise = autres.find((l) => l.code === choisie);
  const manque = montrerManque ? autres.find((l) => l.code === "delai_passe" && l.nombre > 0 && l.code !== choisie) : undefined;
  if (forme === "bande" && !manque) return null;
  return (
    <div className={cn("flex flex-col gap-2 lg:hidden", forme === "pastille" && "shrink-0")}>
      {forme !== "bande" && (
        <button
          type="button"
          onClick={() => setOuvert(true)}
          className={cn(
            "flex min-h-12 items-center gap-2 rounded-full px-4 text-left text-[15px] font-semibold text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte",
            forme === "pastille" ? "max-w-[11rem] max-[360px]:px-2!" : "w-full",
          )}
        >
          {/* Pastille de la ligne du titre : « Autres listes » seulement (la liste ouverte est dite par le titre de sa carte). */}
          <span className="min-w-0 flex-1 truncate">{prise && forme !== "pastille" ? `Autres listes : ${prise.titre} (${prise.nombre})` : "Autres listes"}</span>
          <ChevronRight aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
        </button>
      )}
      {forme !== "pastille" && manque && (
        <Link href={manque.href} prefetch={false} className="flex min-h-12 items-center gap-2 rounded-full bg-presse-fond px-4 text-[15px] font-bold text-presse">
          {`${manque.titre} : ${manque.nombre}`}
          <ChevronRight aria-hidden className="ml-auto size-5 shrink-0 stroke-2" />
        </Link>
      )}
      <Panneau ouvert={ouvert} onFermer={() => setOuvert(false)} titre="Autres listes" intro="Ce qui n'est pas dans les cinq étapes : plus tard, mis de côté, écarté, fermé…">
        <div className="flex flex-col gap-1">
          {autres.map((l) => (
            <OptionLien key={l.code} titre={`${l.titre} (${l.nombre})`} detail={l.detail} href={l.href} prefetch={false} onClick={() => setOuvert(false)} aria-current={l.code === choisie ? "page" : undefined} />
          ))}
        </div>
      </Panneau>
    </div>
  );
}

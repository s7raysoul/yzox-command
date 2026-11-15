"use client";

import { Check, FileX, Hourglass, Info, Layers, RotateCw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { Fragment, useTransition } from "react";
import { ecartJours, jourMois, jourRelatif, lotsEnClair, motBlocage, MOTS_GROUPE, nomClient, quandDelaiOffre, titreAffiche } from "@/chantiers/aujourdhui";
import { formatChf } from "@/offers/outcomes";
import type { LigneChantier } from "@/chantiers/rail";
import { Bouton, BoutonRond } from "@/kit/bouton";
import { Carte, LienCarte } from "@/kit/carte";
import { EtatVide } from "@/kit/etat-vide";
import { Ligne } from "@/kit/ligne";
import { Pastille } from "@/kit/pastille";
import { SousTitreGroupe, Tuile } from "@/kit/tuile";
import { ICONES_A_FAIRE, titreBloquees, type AFaire } from "./cartes";
import { useDecisions, type Groupe, type ListeDecidable } from "./decisions";

// Parties de l'écran Aujourd'hui qui décident (✕ ✓, mise de côté, « Ne pas l'envoyer ») : les cartes du téléphone et les
// colonnes de l'ordinateur. Les nombres viennent de chantiers_page (chiffres) ; les lignes, de la même lecture.

export type { Groupe } from "./decisions";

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

/**
 * Une seule ligne pour les groupes à mettre de côté : « 82 chantiers à part, en plus des 68 », ce qu'ils sont (« 80 sans
 * personne à qui écrire, 2 pas pour vos entreprises ») et le bouton « Mettre de côté ». Le nombre est la somme des groupes de la
 * lecture (chiffres.groupes, soit chiffres.enBloc) ; « en plus des 68 » reprend chiffres.aTrier.
 */
function texteEnBloc(groupes: readonly Groupe[], aTrier: number) {
  const n = groupes.reduce((t, g) => t + g.n, 0);
  const chantiers = `${n} chantier${n > 1 ? "s" : ""}`;
  return {
    titre: aTrier > 0 ? `${chantiers} à part, en plus des ${aTrier}` : `${chantiers} à part`,
    sousTitre: groupes.length === 1 ? MOTS_GROUPE[groupes[0].groupe].libelle : groupes.map((g) => `${g.n} ${MOTS_GROUPE[g.groupe].court}`).join(", "),
    nom: `${chantiers} à mettre de côté`,
  };
}

function Changer({ cle, surTuile = false }: { cle: string; surTuile?: boolean }) {
  const { changer } = useDecisions();
  return (
    <button type="button" onClick={() => changer(cle)} className={`min-h-12 rounded-full px-3 text-second font-bold text-action-texte ${surTuile ? "hover:bg-carte" : "hover:bg-carte-2"}`}>
      Changer
    </button>
  );
}

/** Lignes à décider (✕ ✓) d'une carte du téléphone. */
function LignesADecider({
  jour,
  lignes,
  max,
  liste,
  sousTitre,
  groupes = true,
  entreprisesDansSousTitre = false,
}: {
  jour: string;
  lignes: LigneChantier[];
  max: number;
  liste: ListeDecidable;
  /** Ligne grise d'une ligne : ce qui se construit (à trier), ou quand l'appel d'offres ferme (à décider). */
  sousTitre: (l: LigneChantier, qui: string) => React.ReactNode;
  /** Titre de groupe par échéance (« Fin d'enquête demain »). */
  groupes?: boolean;
  /** Les entreprises dans la ligne grise (sousTitre les place) plutôt que sur une ligne à part. */
  entreprisesDansSousTitre?: boolean;
}) {
  const { affichees, garder, ecarter, noms, cochees } = useDecisions();
  const vues = affichees(lignes, max, liste);
  const echeances = vues.map(({ ligne }) => (groupes ? echeanceDe(ligne, jour) : null));
  return vues.map(({ ligne, enPlace }, index) => {
    const ech = echeances[index];
    const titreGroupe = ech && ech.texte !== echeances[index - 1]?.texte ? ech : null;
    // Avant l'appui : les entreprises que « Garder » cochera (toutes celles concernées, pas seulement celle choisie à l'écran).
    const qui = noms(enPlace?.decision === "garde" ? enPlace.entreprises : cochees(ligne));
    const commune = ligne.commune ?? "ce chantier";
    return (
      // Titre de groupe et ligne côte à côte (pas d'enveloppe) : au clavier, après ✕ ou ✓, le focus trouve la ligne voisine.
      <Fragment key={ligne.cle}>
        {titreGroupe && <SousTitreGroupe ton={titreGroupe.presse ? "presse" : "normal"}>{titreGroupe.texte}</SousTitreGroupe>}
        <Ligne
          pastille={ligne.canton ?? <Info />}
          titre={ligne.commune ?? titreAffiche(ligne) ?? "Chantier"}
          sousTitre={sousTitre(ligne, enPlace?.decision === "garde" ? (qui ? `pour ${qui}` : "") : qui)}
          sousTitreEntier
          detail={
            entreprisesDansSousTitre ? undefined : enPlace?.decision === "garde" ? (qui ? `Pour ${qui}` : "Pour toutes les entreprises concernées") : qui || undefined
          }
          href={ligne.projectId ? `/projets/${ligne.projectId}` : undefined}
          actions={{
            ecarter: { label: `Écarter ${commune}`, onClick: () => ecarter(ligne, index, liste) },
            garder: { label: `Garder ${commune}${qui ? ` pour ${qui}` : ""}`, onClick: () => garder(ligne, index, liste) },
          }}
          decision={enPlace?.decision ?? null}
          apresDecision={enPlace?.decision === "garde" && enPlace.undo ? <Changer cle={ligne.cle} /> : undefined}
        />
      </Fragment>
    );
  });
}

/**
 * « À décider » : les appels d'offres qui ferment d'ici après-demain et sur lesquels personne n'a encore décidé de répondre
 * (offres_a_decider), avec ✕ et ✓ comme les autres chantiers à trier. Orange : c'est ce qui presse.
 */
export function CarteADecider({ jour, nombre, lignes, className }: { jour: string; nombre: number; lignes: LigneChantier[]; className?: string }) {
  // Le titre dit ce que c'est (personne n'a encore décidé d'y répondre) ; chaque ligne dit quand le délai d'offre tombe.
  const { affichees } = useDecisions();
  if (nombre === 0 && affichees(lignes, lignes.length, "decider").length === 0) return null;
  return (
    <Carte ton="presse" titre="Appels d'offres à décider" compteur={nombre} className={className}>
      <LignesADecider
        jour={jour}
        lignes={lignes}
        max={lignes.length}
        liste="decider"
        groupes={false}
        entreprisesDansSousTitre
        sousTitre={(l, qui) => {
          const ferme = quandDelaiOffre(l, jour);
          // Le délai et les entreprises se lisent toujours.
          return (
            <>
              {(ferme || qui) && (
                <span className="block">
                  {ferme && <span className="font-bold text-presse">{ferme}</span>}
                  {ferme && qui && ", "}
                  {qui && <span className="font-semibold text-encre">{qui}</span>}
                </span>
              )}
              {/* Une seule ligne de texte : le titre court s'il existe, sinon le lot officiel, sinon le titre. */}
              <span className="line-clamp-1">{l.titreCourt?.trim() || lotsEnClair(l.lots) || l.titre}</span>
            </>
          );
        }}
      />
    </Carte>
  );
}

/** Carte « À trier » du téléphone (et de l'ordinateur moyen). */
export function CarteATrier({
  jour,
  aTrier,
  lignes,
  groupes,
  horsMetier,
  entrepriseChoisie,
}: {
  jour: string;
  /** chiffres.aTrier */
  aTrier: number;
  /** Les premières lignes de la liste a_trier, dans l'ordre de la lecture. */
  lignes: LigneChantier[];
  groupes: Groupe[];
  /** chiffres.horsRail.hors_metier */
  horsMetier: number;
  entrepriseChoisie: string | null;
}) {
  const { affichees, mettreDeCote } = useDecisions();
  const vues = affichees(lignes, 3, "trier");
  const montrees = vues.filter((v) => !v.enPlace).length;
  const reste = Math.max(0, aTrier - montrees);
  if (aTrier === 0 && vues.length === 0 && groupes.length === 0 && horsMetier === 0) return null;
  const bloc = texteEnBloc(groupes, aTrier);
  return (
    <Carte titre="À trier" compteur={aTrier}>
      <LignesADecider jour={jour} lignes={lignes} max={3} liste="trier" sousTitre={(l) => (titreAffiche(l) ? <span className="line-clamp-2">{titreAffiche(l)}</span> : undefined)} />
      {reste > 0 && <LienCarte href="/tri">{reste === 1 ? "Voir l'autre" : `Voir les ${reste} autres`}</LienCarte>}
      {aTrier === 0 && vues.length === 0 && <p className="px-[18px] pt-1 pb-2 text-courant text-encre-2">Tout est trié un par un.</p>}
      {groupes.length > 0 && (
        // Le bouton sous le texte : le nombre et ce que sont ces chantiers se lisent en entier.
        <div className="mt-1 border-t border-filet pt-1">
          <Ligne pastille={<Layers />} titre={bloc.titre} titreSurDeuxLignes sousTitre={bloc.sousTitre} sousTitreEntier />
          <div className="px-[18px] pb-2 pl-[76px]">
            <Bouton variante="secondaire" taille="compacte" onClick={() => mettreDeCote(groupes)} aria-label={`Mettre de côté : ${bloc.nom}`}>
              Mettre de côté
            </Bouton>
          </div>
        </div>
      )}
      {horsMetier > 0 && (
        <Ligne
          pastille={<Info />}
          titre={`${horsMetier} appel${horsMetier > 1 ? "s" : ""} d'offres`}
          titreSurDeuxLignes
          sousTitre={`Pas pour ${entrepriseChoisie ?? "cette entreprise"} : le lot est celui d'une autre entreprise du groupe. Rien à décider ici.`}
          sousTitreEntier
          className={groupes.length === 0 ? "mt-1 border-t border-filet pt-3" : undefined}
        />
      )}
    </Carte>
  );
}

/** Contenu de la colonne « Nouveaux » de l'ordinateur : groupes à mettre de côté, puis quatre tuiles à trier. */
export function ColonneNouveaux({
  jour,
  aTrier,
  detail,
  lignes,
  groupes,
  horsMetier,
}: {
  jour: string;
  aTrier: number;
  /** « 4 appels d'offres à décider et 68 à trier. » (le nombre de l'étape est dans le titre de la colonne) */
  detail: string | null;
  lignes: LigneChantier[];
  groupes: Groupe[];
  horsMetier: number;
}) {
  const { affichees, garder, ecarter, mettreDeCote, noms, cochees } = useDecisions();
  const vues = affichees(lignes, 4, "trier");
  const montrees = vues.filter((v) => !v.enPlace).length;
  const reste = Math.max(0, aTrier - montrees);
  if (vues.length === 0 && groupes.length === 0 && horsMetier === 0 && !detail) return null;
  const bloc = texteEnBloc(groupes, aTrier);
  return (
    <>
      {detail && <p className="px-1.5 pb-1 text-second text-encre-2">{detail}</p>}
      {vues.map(({ ligne, enPlace }, index) => {
        const ech = echeanceDe(ligne, jour);
        const qui = noms(enPlace?.decision === "garde" ? enPlace.entreprises : cochees(ligne));
        const commune = ligne.commune ?? "ce chantier";
        return (
          <Tuile
            key={ligne.cle}
            className={enPlace && enPlace.decision !== "garde" ? "opacity-60" : undefined}
            titre={ligne.commune ?? titreAffiche(ligne) ?? "Chantier"}
            href={ligne.projectId ? `/projets/${ligne.projectId}` : undefined}
            sousTitre={
              <>
                {titreAffiche(ligne) && <span className="line-clamp-3">{titreAffiche(ligne)}</span>}
                {(qui || enPlace?.decision === "garde") && (
                  <span className="mt-0.5 block font-semibold text-encre">
                    {enPlace?.decision === "garde" ? (qui ? `Pour ${qui}` : "Pour toutes les entreprises concernées") : qui}
                  </span>
                )}
              </>
            }
            pastille={ech ? <Pastille ton={ech.presse ? "presse" : "neutre"} className="whitespace-normal!">{ech.texte}</Pastille> : undefined}
            actions={
              enPlace ? (
                <span className="flex w-24 flex-col items-center">
                  <Pastille ton={enPlace.decision === "garde" ? "action" : "neutre"} icone={enPlace.decision === "garde" ? Check : X} className="bg-carte">
                    {enPlace.decision === "garde" ? "Gardé" : enPlace.decision === "plus_tard" ? "Plus tard" : "Écarté"}
                  </Pastille>
                  {enPlace.decision === "garde" && enPlace.undo && <Changer cle={ligne.cle} surTuile />}
                </span>
              ) : (
                <>
                  <BoutonRond icone={X} label={`Écarter ${commune}`} variante="blanc" onClick={() => ecarter(ligne, index, "trier")} className="[&_svg]:stroke-[2.6]" />
                  <BoutonRond
                    icone={Check}
                    label={`Garder ${commune}${qui ? ` pour ${qui}` : ""}`}
                    variante="principal"
                    onClick={() => garder(ligne, index, "trier")}
                    className="[&_svg]:stroke-[2.6]"
                  />
                </>
              )
            }
          />
        );
      })}
      {reste > 0 && (
        <LienCarte href="/tri" className="min-h-12 justify-start px-1.5 text-[15px]">
          {reste === 1 ? "Voir l'autre" : `Voir les ${reste} autres`}
        </LienCarte>
      )}
      {groupes.length > 0 && (
        <Tuile
          titre={bloc.titre}
          sousTitre={bloc.sousTitre}
          actions={
            <Bouton variante="secondaire" taille="compacte" className="bg-carte! hover:bg-fond!" onClick={() => mettreDeCote(groupes)} aria-label={`Mettre de côté : ${bloc.nom}`}>
              Mettre de côté
            </Bouton>
          }
        />
      )}
      {horsMetier > 0 && <Tuile titre={`${horsMetier} appel${horsMetier > 1 ? "s" : ""} d'offres`} sousTitre="Pas pour cette entreprise : rien à décider ici." />}
    </>
  );
}

/**
 * « À relire et envoyer » : d'abord les clients qui ont écrit (plan du jour, autre source), puis ce qui est prêt dans le rail
 * (trois lignes au plus) et « Voir les N autres » (N : nombres du rail moins les lignes du rail montrées) ; à part, les lettres
 * et offres bloquées. Le devis porte « Ne pas l'envoyer ».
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
  /** Ce qui manque aux lettres bloquées (manquesDesBloquees). */
  manques: string | null;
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
          <Ligne
            key={a.cle}
            pastille={<Icone />}
            tonPastille={a.icone === "devis" ? "document" : "neutre"}
            titre={a.titre}
            titreSurDeuxLignes
            // Ce qui attend en couleur, puis le montant (hors taxe), puis ce que c'est : le titre garde la largeur.
            // Le devis garde deux lignes (son montant se lit en entier) ; les autres, une.
            sousTitreLong={a.icone === "devis"}
            sousTitre={
              <>
                <span className={a.presse ? "font-bold text-presse" : "font-bold text-action-texte"}>{a.etat}</span>
                {a.montant && (
                  <>
                    {", "}
                    <span className="font-semibold whitespace-nowrap text-encre">{`${a.montant}\u00a0HT`}</span>
                  </>
                )}
                {a.sousTitre && `, ${a.sousTitre}`}
              </>
            }
            href={a.href}
            actionRonde={
              devis?.quoteId
                ? { icone: FileX, label: `Ne pas envoyer le devis${nomClient(devis.client) ? ` de ${nomClient(devis.client)}` : ""}`, onClick: () => nePasEnvoyer(devis) }
                : undefined
            }
          />
        );
      })}
      {autres > 0 && <LienCarte href="/a-valider">{autres === 1 ? "Voir l'autre" : `Voir les ${autres} autres`}</LienCarte>}
      {enAttente > 0 && (
        <Ligne
          pastille={<Hourglass />}
          titre={titreBloquees(enAttente)}
          titreSurDeuxLignes
          sousTitre={`Il manque ${(manques ?? "à qui écrire ou une information").replace(" dans le texte", "")}.`}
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
export function TuileDevis({ l, href, qui }: { l: LigneChantier; href: string; qui: string }) {
  const { nePasEnvoyer } = useDecisions();
  const client = nomClient(l.client);
  const blocage = motBlocage({ blocage: l.blocage, prixManquants: l.devis?.prixManquants ?? l.prixManquants });
  const pret = l.listes.includes("devis_a_envoyer") || l.listes.includes("devis_a_completer");
  return (
    <Tuile
      titre={client ?? l.commune ?? l.titre ?? "Devis"}
      sousTitre={
        <>
          {l.devis?.ht != null && <span className="block font-semibold text-encre">{`${formatChf(l.devis.ht)} HT`}</span>}
          {titreAffiche(l) && <span className="line-clamp-2">{titreAffiche(l)}</span>}
          {qui && <span className="mt-0.5 block font-semibold text-encre">{qui}</span>}
        </>
      }
      pastille={blocage ? <Pastille ton="presse" className="whitespace-normal!">{blocage}</Pastille> : undefined}
      href={href}
      actions={
        pret && l.quoteId ? (
          <BoutonRond icone={FileX} label={`Ne pas envoyer le devis${client ? ` de ${client}` : ""}`} variante="blanc" onClick={() => nePasEnvoyer(l)} />
        ) : undefined
      }
    />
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


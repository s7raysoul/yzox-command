"use client";

import { Check, ChevronDown, Copy, Ellipsis, Sparkles, FileCheck2, FileDown, FileSpreadsheet, FolderOpen, Mail, PenLine, RotateCw, Send, TableProperties, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { BarreActions } from "@/kit/barre-actions";
import { Bouton, boutonClass, BoutonRond } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { useMessage } from "@/kit/message";
import { Option, OptionLien, Panneau } from "@/kit/panneau";
import { Pastille } from "@/kit/pastille";
import { deNom } from "@/lettres/mots";
import { formatChf } from "@/offers/outcomes";
import { FACONS_DEPOT, gesteBordereau, texteFacon, texteReste } from "@/offres/bordereau";
import { apresTelechargement, avecPoint, messageDuChoixDeSerie, depotPropose, origineDesPrix, prochainGesteOffre, texteDelaiPasse, proposerRelance, texteAChiffrer, texteDepotSerie, texteSerie } from "@/offres/bordereau-ecran";
import { formulaireCorrection, texteACopier, textesChangesAilleurs, texteOffreChangee } from "@/lettres/correction";
import type { EtatLu } from "@/offers/etat-lu";
import { shortDate } from "@/lib/format";
import { markDraftSent, saveDraft, sendDraftFromList } from "@/app/(app)/_lettres/lettre-actions";
import { deposerOffre, retirerDepot } from "@/app/(app)/_offre/actions";
import { choisirSerie, relancerLeChiffrage } from "@/app/(app)/_bordereau/actions";
import { lireEtatDeLaLettre, noterOuverteDansLaMessagerie } from "@/app/(app)/_lettres/actions";
import { Attestations, type AttestationVue } from "@/app/(app)/_offre/attestations";
import type { Trou } from "@/offers/holes";
import { nouvellePiece, type Piece } from "@/offers/pieces";
import { basculerPiece, changementsDeLOffre } from "./changements";
import { piecesChangees } from "@/offers/pieces";
import type { Connu } from "@/lettres/passages";
import { avecRetour } from "@/lettres/retour";
import { AVerifier } from "@/app/(app)/_lettres/a-verifier";
import { texteSoumissionnaire } from "@/offers/bidder";
import { ficheHref } from "@/offers/readiness";
import { AjouterReference } from "@/app/(app)/_offre/ajouter-reference";
import { AjouterUneSerie } from "@/app/(app)/_offre/ajouter-serie";
import { CarteCtx, PanneauTrou, Paragraphes } from "../../lettre/[companyId]/ecran-lettre";
import { CarteResultat, type ResultatVu } from "./resultat-offre";
import type { DebutVu } from "@/app/(app)/_outils/debut-travaux";
import { resultatAEffacer } from "@/app/(app)/_offre/resultat";
import { PanneauRefaire } from "../../refaire-ia";
import { RelanceEnSuspens, RelanceProposee, type RelanceVue, type SuspensVu } from "../../relance-proposee";

// L'écran « L'offre » côté navigateur (lot 4) : le délai et ce qui reste, le dossier, le bordereau à chiffrer (au téléphone :
// l'avancement, les postes sans prix à chiffrer sur place ; sur ordinateur : le tableau), les pièces, la lettre et les
// questions repliées, et « Offre déposée » en bas. Chaque geste appelle une action existante ou une action mince de _offre/.
// Étape 4 : le bordereau d'abord ; le dossier en une ligne courte au-dessus (G10) ; sur ordinateur, le tableau sur toute la
// largeur et les pièces dessous (G11) ; les passages de la lettre d'accompagnement se complètent sur place (G9) ; « Retirer le
// dépôt » demande confirmation (D5) ; « Offre déposée » n'a jamais l'air désactivé (D7).

export type DonneesOffre = {
  projectId: string;
  companyId: string;
  lieu: string;
  objet: string;
  entreprise: { nom: string; court: string };
  retour: { href: string; label: string };
  draftId: string | null;
  /** L'empreinte des textes affichés (empreinteLettre) ; null sans offre. */
  empreinte: string | null;
  statut: string | null;
  remise: string | null;
  /** Le délai de remise est passé depuis tant de jours (0 : aujourd'hui) ; null : pas passé, ou inconnu. */
  delaiPasseDepuis: number | null;
  reste: { prix: number; pieces: number; piecesCodes: string[] } | null;
  depot: { le: string; par: string | null } | null;
  /** La relance proposée d'une offre partie par e-mail (lot 8) et une relance dont l'envoi n'est pas confirmé ; null sinon. */
  relance: RelanceVue | null;
  relanceSuspens: SuspensVu | null;
  /** Le résultat de l'offre déposée (ou partie) : gagnée, perdue, ou pas encore ; null avant le dépôt. */
  resultat: ResultatVu | null;
  /** Gagnée : le début des travaux (lireDebutDeLEnvoi), dans « Le résultat » ; null sinon. */
  debut: DebutVu | null;
  /** L'état du bordereau selon la base (a_choisir, non_remplissable, aucun_fichier, a_relancer…) et sa raison en clair. */
  bordereauEtat: string | null;
  bordereauRaison: string | null;
  dossier: { statut: string; maj: string; erreur: string | null } | null;
  bordereau: {
    id: string;
    statut: string;
    fichier: string | null;
    erreur: string | null;
    tronque: boolean;
    resume: { postes: number; avecPrix: number; bibliotheque: number; sansPrix: number; aVerifier: number; total: number };
    /** La date d'enregistrement du chiffrage affiché (champ « lu » de updateEstimatePrices). */
    lu: string;
    /** L'état du chiffrage (etatDuChiffrage) et sa phrase (texteDuChiffrage : en cours, bloqué, dernier échec). */
    etat: "en_cours" | "bloque" | "termine" | "termine_dernier_echec" | "erreur";
    texte: string | null;
    /** L'échec du dernier chiffrage : relançable ou non, et sinon ce qu'il faut faire (echecDuChiffrage). */
    echec: { phrase: string; relancable: boolean; aFaire: string | null } | null;
    /** Le téléchargement du bordereau rempli, gardé par la base (bordereau_telecharge) ; null : inconnu, rien n'est dit. */
    telechargeLe: string | null;
  } | null;
  /** Les séries de prix gardées du chantier, pour « Choisir la série » (seulement quand la base dit « à choisir »). */
  series: { id: string; nom: string; lisible: boolean; remplissable: boolean; raison: string | null; choisie: boolean; deposeeLe: string; chiffree: boolean }[];
  attestations: AttestationVue[];
  /** Le nombre d'attestations demandées dans chaque offre (attestations_demandees) et celles qui manquent (la base). */
  piecesDemandees: number;
  piecesManquantes: number | null;
  sortesDemandees: string[];
  references: { id: string; objet: string; detail: string }[];
  lettre: string;
  /** Les passages à compléter de la lettre d'accompagnement (draft_holes, champ cover_letter). */
  trous: Trou[];
  /** Les notes de l'analyse encore vraies (notesEncoreVraies) : « À vérifier », pour le patron ; elles ne partent jamais. */
  aVerifier: string[];
  /** Ce que le Word laisserait vide dans les renseignements du soumissionnaire, par endroit où cela se complète. */
  soumissionnaire: { carte: string[]; fiche: string[] };
  valeursFiche: { signatory_name: string | null; phone: string | null; email: string | null; base_locality: string | null };
  connu: Connu;
  questions: string[];
  questionsParties: string | null;
  /** Les questions, quand la base les laisse partir (lienDeMessagerieLettre) ; null sinon. */
  questionsEnvoi: { direct: boolean; de: string | null; mailto: string | null; copyText: string | null; a: string } | null;
  /** Pourquoi elles ne peuvent pas partir (crochet, enquête…), dit tel quel ; null sinon. */
  questionsRefus: string | null;
  /** Un envoi en cours ou non confirmé : aucun bouton, elles pourraient partir deux fois. */
  questionsSuspens: "en_cours" | "non_confirme" | null;
  /** Des questions, mais pas d'adresse d'envoi enregistrée pour cette offre. */
  questionsSansAdresse: boolean;
  wordHref: string | null;
  /** Les autres textes de l'offre (étape 14) et les passages à compléter de tous ses textes (passagesDeLOffre). */
  textes: { approach: string; references_intro: string; pieces: string[] };
  /** Les pièces à joindre telles qu'enregistrées (nom, état, note), pour les retirer, remettre ou ajouter (lot 8). */
  piecesDetail: Piece[];
  /** L'adresse de l'adjudicateur à qui partent les questions (recipient_email) ; null si aucune. */
  destinataire: string | null;
  passages: { total: number; parChamp: Partial<Record<string, number>> };
  prixBibliotheque: number;
  today: string;
};

// Montants et quantités écrits par les fonctions de l'application (jamais toLocaleString : le serveur et le navigateur ne
// groupent pas les milliers pareil, et la page se redessinerait).
const chf = (n: number) => formatChf(n);

/** « 16 novembre » pour un instant. */
function jourDit(iso: string) {
  return new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", timeZone: "Europe/Zurich" }).format(new Date(iso)).replace(/^1 /, "1er ");
}

export function EcranOffre({
  donnees: d,
  dossierLu,
  deposerDossier,
  deposerBordereau,
  tableau,
}: {
  donnees: DonneesOffre;
  /** La fiche du dossier lue par l'IA (DossierFiche), rendue par le serveur. */
  dossierLu: React.ReactNode;
  /** Le dépôt du dossier (DossierUpload, l'action existante). */
  deposerDossier: React.ReactNode;
  /** Le dépôt de la série de prix (EstimateUpload, l'action existante). */
  deposerBordereau: React.ReactNode;
  /** Le tableau du chiffrage (EstimateTable), sur ordinateur. */
  tableau: React.ReactNode;
}) {
  const router = useRouter();
  const montrer = useMessage();
  const [plus, setPlus] = useState(false);
  const [deposer, setDeposer] = useState(false);
  const [facon, setFacon] = useState<string>("simap");
  const [envoyerQuestions, setEnvoyerQuestions] = useState(false);
  const [questionsParties, setQuestionsParties] = useState(false);
  const [retrait, setRetrait] = useState(false);
  const [trou, setTrou] = useState<Trou | null>(null);
  const [corriger, setCorriger] = useState(false);
  const [refaire, setRefaire] = useState(false);
  const [pending, startTransition] = useTransition();
  const reste = d.reste ? texteReste(d.reste.prix, d.reste.pieces, d.passages.total, "à compléter") : null;

  function confirmerDepot() {
    if (!d.draftId) return;
    startTransition(async () => {
      let r;
      try {
        r = await deposerOffre(d.draftId!, facon, d.reste ? { prix: d.reste.prix, pieces: d.reste.piecesCodes } : null);
      } catch {
        r = { error: "Pas de réseau : rien n'a été noté. Réessayez." };
      }
      if (r.error) {
        montrer(r.error, { duree: 8000 });
        return;
      }
      setDeposer(false);
      montrer(r.message ?? "Offre déposée.", { suivre: true });
      router.push(d.retour.href);
    });
  }

  function retirer() {
    if (!d.draftId) return;
    startTransition(async () => {
      let r;
      try {
        r = await retirerDepot(d.draftId!);
      } catch {
        r = { error: "Pas de réseau : rien n'a changé. Réessayez." };
      }
      setRetrait(false);
      montrer(r.error ?? r.message ?? "Dépôt retiré : l'offre est de nouveau à préparer.", r.error ? { duree: 8000 } : undefined);
      router.refresh();
    });
  }

  function questionsDirect() {
    if (!d.draftId) return;
    startTransition(async () => {
      let r;
      try {
        r = await sendDraftFromList(d.draftId!);
      } catch {
        r = { error: "La réponse n'est pas arrivée : regardez dans « Envoyés » de votre messagerie avant de renvoyer." };
      }
      setEnvoyerQuestions(false);
      montrer(r?.error ?? r?.message ?? "Questions envoyées.", r?.error ? { duree: 8000 } : undefined);
      router.refresh();
    });
  }

  function noterQuestionsParties() {
    if (!d.draftId) return;
    startTransition(async () => {
      let r;
      try {
        r = await markDraftSent(d.draftId!);
      } catch {
        r = { error: "Pas de réseau : rien n'a été noté. Réessayez." };
      }
      setQuestionsParties(false);
      montrer(r?.error ?? "Questions notées parties.", r?.error ? { duree: 8000 } : undefined);
      router.refresh();
    });
  }

  // Le résultat noté (gagnée, perdue) sans dépôt : plus de « J'ai déposé l'offre » (depotPropose).
  const deposable = depotPropose({ draft: Boolean(d.draftId), statut: d.statut, depose: Boolean(d.depot), outcome: d.resultat?.outcome });

  return (
    <>
      <div className="lg:relative lg:left-1/2 lg:w-[min(1180px,calc(100vw-var(--menu-largeur,0px)-56px))] lg:-translate-x-1/2">
        <EnTeteSousPage retour={d.retour} titre="L'offre" action={<BoutonRond icone={Ellipsis} label="Plus : refaire avec l'IA, Word" variante="flottant" onClick={() => setPlus(true)} />} />
        {/* Sur ordinateur, « Offre déposée » à droite du titre : la page garde toute sa largeur pour le bordereau. */}
        <div className="lg:flex lg:items-start lg:gap-7 lg:px-3">
          <div className="min-w-0 px-5 pt-2.5 lg:flex-1 lg:px-2">
            <h1 className="text-titre [overflow-wrap:anywhere]">{d.lieu}</h1>
            <p className="mt-1 text-second text-encre-2">
              {"Offre "}
              <b className="font-bold text-encre">{deNom(d.entreprise.nom)}</b>
              {` · ${d.objet}`}
            </p>
            {d.depot ? (
              <p className="mt-1.5 text-[17px] leading-[1.4] font-medium">
                <b className="font-bold">{`Offre déposée le ${jourDit(d.depot.le)}`}</b>
                {d.depot.par ? ` ${texteFacon(d.depot.par)}` : ""}
                {/* Avec un résultat, la carte « Le résultat » le dit ; sinon, on attend la décision. */}
                {d.resultat?.outcome === "gagne" || d.resultat?.outcome === "perdu" ? "." : ", en attente de la décision."}
              </p>
            ) : (
              <p className="mt-1.5 text-[17px] leading-[1.4] font-medium">
                {d.remise ? (
                  <>
                    {"Remise le "}
                    <b className="font-bold">{d.remise}</b>.
                  </>
                ) : (
                  "Délai de remise inconnu."
                )}
                {d.delaiPasseDepuis === null && (reste ? ` Encore à faire : ${reste}.` : d.reste ? " Rien ne manque dans l'application." : "")}
              </p>
            )}
            {/* Le délai passé se dit (contrôle d'ensemble, G8), avec l'échelle du temps et ce qui reste à faire. */}
            {!d.depot && d.delaiPasseDepuis !== null && (
              <p role="status" className="mt-2.5 rounded-tuile bg-presse-fond px-4 py-3 text-courant text-presse">
                <b className="font-bold">{texteDelaiPasse(d.delaiPasseDepuis)}</b>
                {" Si vous l'avez remise, dites-le avec « J'ai déposé l'offre » ; sinon, elle ne peut plus l'être."}
              </p>
            )}
          </div>
          {deposable && (
            <Carte as="div" className="hidden shrink-0 px-3.5 py-3.5 lg:mt-3 lg:block lg:w-[380px]">
              <BoutonDepot d={d} onClick={() => setDeposer(true)} />
            </Carte>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-3 px-3 pt-3 lg:mt-2">
          {/* Le résultat, après « Offre déposée » (lot 8) : gagnée, perdue, et le changer ensuite. */}
          {d.resultat && d.draftId && <CarteResultat draftId={d.draftId} entreprise={d.entreprise.court} resultat={d.resultat} debut={d.debut} />}
          {/* La relance proposée, comme pour la lettre : se relit, se corrige, part sur un geste confirmé, ou « Ne pas relancer ». */}
          {d.draftId && (d.relanceSuspens ? <RelanceEnSuspens draftId={d.draftId} suspens={d.relanceSuspens} className="" /> : d.relance && <RelanceProposee draftId={d.draftId} relance={d.relance} className="" />)}
          {/* « Annuler le dépôt » tant que rien n'est décidé : avec un résultat, on l'efface d'abord. */}
          {d.depot && !resultatAEffacer(d.resultat?.outcome) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-tuile bg-action-douce px-4 py-2 text-courant text-action-texte">
              <span className="flex items-center gap-2 py-2 font-semibold">
                <Check aria-hidden className="size-5 stroke-[2.6]" />
                {`Le chantier est rangé en « Devis » pour ${d.entreprise.court}.`}
              </span>
              <button type="button" onClick={() => setRetrait(true)} disabled={pending} className="inline-flex min-h-12 items-center font-bold underline underline-offset-4 disabled:opacity-45">
                Annuler le dépôt
              </button>
            </div>
          )}
          <LigneDossier d={d} lu={dossierLu} deposer={deposerDossier} />
          <CarteBordereau d={d} deposer={deposerBordereau} tableau={tableau} />
          <div className="flex flex-col gap-3 lg:grid lg:grid-cols-2 lg:items-start lg:gap-3.5">
            <CartePieces d={d} />
            <div className="flex min-w-0 flex-col gap-3">
              <CarteLettreEtQuestions
                d={d}
                corriger={corriger}
                setCorriger={setCorriger}
                onTrou={setTrou}
                onEnvoyer={() => setEnvoyerQuestions(true)}
                onMessagerie={() => {
                  // Le texte, quand le lien ne porte que l'objet : copié, à coller dans la messagerie.
                  if (d.questionsEnvoi?.copyText) void navigator.clipboard?.writeText(d.questionsEnvoi.copyText).catch(() => undefined);
                  if (d.draftId) void noterOuverteDansLaMessagerie(d.draftId).catch(() => undefined);
                  window.setTimeout(() => setQuestionsParties(true), 1500);
                }}
              />
              {/* Les notes de l'analyse, là où l'on relit l'offre avant de la déposer : elles ne partent pas. */}
              <AVerifier
                notes={d.aVerifier}
                carte={{ href: avecRetour(`/carte-entreprise/${d.companyId}`, `/chantiers/${d.projectId}/offre/${d.companyId}`), deNom: deNom(d.entreprise.court) }}
                className=""
              />
            </div>
          </div>
        </div>
        <div className="h-6" />
      </div>

      {/* Pendant « Corriger le texte », la barre du bas est celle de l'enregistrement (vu au navigateur, étape 14). */}
      {deposable && !corriger && (
          <BarreActions className="min-[760px]:right-[calc(50%-380px)] min-[760px]:left-[calc(50%-380px)] lg:hidden" principal={<BoutonDepot d={d} onClick={() => setDeposer(true)} />} />
      )}

      <Panneau ouvert={deposer} onFermer={() => setDeposer(false)} verrouille={pending} titre={d.depot ? "Corriger le dépôt" : "Offre déposée ?"} intro={`L'offre ${deNom(d.entreprise.court)} pour ${d.lieu}.`}>
        <div className="flex flex-col gap-3">
          {reste && (
            <p className="rounded-tuile bg-presse-fond px-4 py-3 text-courant text-presse">
              {`Il manquait encore ${reste} dans l'application. Si vous les avez complétés ailleurs, c'est en ordre : rien ne bloque.`}
            </p>
          )}
          {!d.depot && d.trous.length > 0 && (
            <div className="rounded-tuile bg-presse-fond px-4 py-3 text-courant text-presse">
              <p>{`La lettre d'accompagnement a encore ${d.trous.length > 1 ? `${d.trous.length} passages` : "un passage"} à compléter.`}</p>
              <button
                type="button"
                onClick={() => {
                  setDeposer(false);
                  setTrou(d.trous[0]);
                }}
                className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
              >
                La compléter maintenant
              </button>
            </div>
          )}
          <fieldset>
            <legend className="px-1 pb-1.5 text-second font-semibold text-encre-2">Remise</legend>
            <div className="flex flex-wrap gap-2">
              {FACONS_DEPOT.map((f) => (
                <button
                  key={f.code}
                  type="button"
                  aria-pressed={facon === f.code}
                  onClick={() => setFacon(f.code)}
                  className={cn("min-h-12 rounded-full px-4 text-[16px] font-semibold", facon === f.code ? "bg-encre text-fond" : "shadow-[inset_0_0_0_1.5px_var(--filet-fort)]")}
                >
                  {f.texte}
                </button>
              ))}
            </div>
          </fieldset>
          <p className="rounded-tuile bg-action-douce px-4 py-3 text-courant text-action-texte">
            {/* Corriger un dépôt ne change que la façon de remettre : le chantier reste où il est (« Signé » après une offre gagnée). */}
            {d.depot
              ? "Seule la façon de remettre l'offre change : le chantier reste à son étape."
              : "Le chantier passe en « Devis » (offre remise) et sort de Nouveau. Le résultat se note ensuite, quand l'adjudicateur a décidé. Pour l'écarter ensuite, annulez d'abord le dépôt."}
          </p>
          <Bouton large icone={Check} onClick={confirmerDepot} enCours={pending}>
            {d.depot ? "Corriger le dépôt" : "Oui, elle est déposée"}
          </Bouton>
          <Bouton large variante="secondaire" disabled={pending} onClick={() => setDeposer(false)}>
            Pas encore
          </Bouton>
        </div>
      </Panneau>

      <Panneau ouvert={retrait} onFermer={() => setRetrait(false)} verrouille={pending} titre="Annuler le dépôt ?" intro={`L'offre ${deNom(d.entreprise.court)} pour ${d.lieu}.`}>
        <div className="flex flex-col gap-3">
          <p className="rounded-tuile bg-carte-2 px-4 py-3 text-courant">L&apos;offre redevient « à préparer » et le chantier revient à l&apos;étape où il était. Rien n&apos;est envoyé ni effacé : le bordereau, les prix et la lettre restent.</p>
          <Bouton large icone={Undo2} onClick={retirer} enCours={pending}>
            Oui, annuler le dépôt
          </Bouton>
          <Bouton large variante="secondaire" disabled={pending} onClick={() => setRetrait(false)}>
            Non, elle est déposée
          </Bouton>
        </div>
      </Panneau>

      {d.draftId && (
        <PanneauTrou
          cible={trou}
          draftId={d.draftId}
          valeursFiche={d.valeursFiche}
          entreprise={d.entreprise.court}
          connu={d.connu}
          onFermer={() => setTrou(null)}
          onFait={(texte) => {
            setTrou(null);
            montrer(texte);
            router.refresh();
          }}
        />
      )}

      <Panneau ouvert={envoyerQuestions} onFermer={() => setEnvoyerQuestions(false)} verrouille={pending} titre="Envoyer les questions ?" intro={d.questionsEnvoi ? `À ${d.questionsEnvoi.a}${d.questionsEnvoi.de ? `, de ${d.questionsEnvoi.de}` : ""}. L'e-mail partira tout de suite.` : undefined}>
        <div className="flex flex-col gap-2">
          <Bouton large icone={Send} onClick={questionsDirect} enCours={pending}>
            Envoyer
          </Bouton>
          <Bouton large variante="secondaire" disabled={pending} onClick={() => setEnvoyerQuestions(false)}>
            Pas maintenant
          </Bouton>
        </div>
      </Panneau>

      <Panneau ouvert={questionsParties} onFermer={() => setQuestionsParties(false)} verrouille={pending} titre="Les questions sont parties ?" intro="Ouvertes dans votre messagerie : dites-le une fois envoyées.">
        <div className="flex flex-col gap-2">
          <Bouton large icone={Check} onClick={noterQuestionsParties} enCours={pending}>
            Oui, elles sont parties
          </Bouton>
          <Bouton large variante="secondaire" disabled={pending} onClick={() => setQuestionsParties(false)}>
            Pas encore
          </Bouton>
        </div>
      </Panneau>

      <Panneau ouvert={plus} onFermer={() => setPlus(false)} titre="L'offre">
        <div className="flex flex-col">
          {/* Lot 8 : une nouvelle version par l'IA, jamais pour une offre déposée ou partie (le serveur le refuse aussi). */}
          {d.draftId && !d.depot && (d.statut === "brouillon" || d.statut === "pret") && (
            <Option
              icone={Sparkles}
              titre="Refaire avec l'IA"
              detail="Une nouvelle version de l'offre, à la place de celle-ci"
              onClick={() => {
                setPlus(false);
                setRefaire(true);
              }}
            />
          )}
          {d.wordHref && <OptionLien icone={FileDown} href={d.wordHref} prefetch={false} titre="Télécharger l'offre (Word)" detail="La lettre et le dossier de l'offre, à déposer vous-même" />}
        </div>
      </Panneau>
      <PanneauRefaire ouvert={refaire} onFermer={() => setRefaire(false)} projectId={d.projectId} companyId={d.companyId} kind="offre" />
    </>
  );
}

/** Le bordereau de l'adjudicateur peut être rempli d'ici (« Remplir le bordereau de l'adjudicateur ») ; l'état dit par la base. */
function bordereauARemplir(d: DonneesOffre) {
  return d.bordereau?.statut === "done" && (d.bordereauEtat === "chiffre" || (d.bordereauEtat === "dernier_echec" && Boolean(d.bordereauRaison?.trim())));
}

function BoutonDepot({ d, onClick }: { d: DonneesOffre; onClick: () => void }) {
  const reste = d.reste ? texteReste(d.reste.prix, d.reste.pieces, d.passages.total, "à compléter") : null;
  // Un seul bouton principal à la fois (étape 14, point 7) : « J'ai déposé l'offre » ne l'est qu'une fois le bordereau
  // téléchargé (ou quand il n'y a rien à remplir) ; avant, c'est « Remplir le bordereau ».
  // Un téléchargement ne compte que s'il a les prix d'aujourd'hui (dernier tour du lot 4) : un prix changé depuis, et le dépôt
  // redevient secondaire jusqu'au nouveau téléchargement.
  const telecharge = apresTelechargement(d.bordereau?.telechargeLe ?? null, () => null, d.bordereau?.lu ?? null);
  // Le prochain geste utile (contrôle d'ensemble, G8) : compléter les pièces tant qu'il en manque, puis les textes ;
  // « J'ai déposé l'offre » reste dessous, atteignable.
  const b = prochainGesteOffre({
    depose: Boolean(d.depot),
    bordereauARemplir: bordereauARemplir(d),
    telecharge: Boolean(telecharge && !telecharge.perime),
    // Le même compte que la carte « Les pièces » (« 0 sur 4 »).
    piecesManquantes: piecesManquantesDe(d),
    passages: d.passages.total,
    delaiPasse: d.delaiPasseDepuis !== null,
  });
  const aller = (id: string) => {
    const cible = document.getElementById(id);
    // Les textes sont repliés : ils s'ouvrent avant qu'on y aille.
    if (cible instanceof HTMLDetailsElement) cible.open = true;
    cible?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  };
  if (b.geste !== "deposer") {
    return (
      <div className="flex w-full flex-col items-stretch gap-0.5">
        <Bouton large icone={b.geste === "pieces" ? FileCheck2 : PenLine} onClick={() => aller(b.geste === "pieces" ? "offre-pieces" : "offre-textes")}>
          {b.texte}
        </Bouton>
        {reste && <p className="text-center text-second text-encre-2">{`Encore ${reste}.`}</p>}
        <button type="button" onClick={onClick} className="inline-flex min-h-11 items-center justify-center self-center px-3 text-second font-bold text-action-texte underline underline-offset-4">
          J&apos;ai déposé l&apos;offre
        </button>
      </div>
    );
  }
  return (
    <div className="flex w-full flex-col items-stretch gap-1">
      <Bouton large variante={b.principal ? "principal" : "secondaire"} icone={Check} onClick={onClick}>
        {b.texte}
      </Bouton>
      {!d.depot && <p className="text-center text-second text-encre-2">{reste && d.delaiPasseDepuis === null ? `Encore ${reste}. Quand vous l'avez remise, dites-le ici.` : "Quand vous l'avez remise, dites-le ici."}</p>}
    </div>
  );
}

/**
 * Le dossier de l'appel d'offres en une ligne courte (G10) : « Dossier : pas encore déposé — Déposer », puis « Dossier lu —
 * Voir, remplacer ». Le dépôt (DossierUpload, l'action existante) et ce que l'analyse en a tiré s'ouvrent dessous ; jamais
 * deux zones de dépôt ouvertes l'une sur l'autre (celle du bordereau reste seule ouverte). Replié une fois l'offre déposée.
 */
function LigneDossier({ d, lu, deposer }: { d: DonneesOffre; lu: React.ReactNode; deposer: React.ReactNode }) {
  const statut = d.dossier?.statut ?? null;
  const etat =
    statut === "done"
      ? { texte: "Dossier lu", geste: "Voir, remplacer", ton: "text-encre" }
      : statut === "processing"
        ? { texte: "Dossier : lecture en cours", geste: "Voir", ton: "text-encre" }
        : statut === "error"
          ? { texte: "Dossier : la lecture n'a pas abouti", geste: "Ajouter de nouveau", ton: "text-erreur" }
          : { texte: "Dossier : pas encore ajouté", geste: "Ajouter", ton: "text-encre" };
  return (
    <details className={cn("group/dossier rounded-carte bg-carte shadow-carte", AU_MOINS_14)}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-carte px-[18px] py-2 hover:bg-carte-2/60 [&::-webkit-details-marker]:hidden">
        {statut === "done" ? <Check aria-hidden className="size-5 shrink-0 stroke-[2.6] text-action-texte" /> : <FolderOpen aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />}
        <span className={cn("min-w-0 flex-1 text-courant font-semibold", etat.ton)}>{etat.texte}</span>
        <span className="shrink-0 text-[15px] font-bold text-action-texte">{etat.geste}</span>
        <ChevronDown aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2 transition-transform group-open/dossier:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="px-[18px] pb-3">
        {statut === "done" && <div className="pb-3">{lu}</div>}
        {statut === "processing" && <p className="pb-2 text-courant">La page se met à jour quand la lecture est finie.</p>}
        {statut === "error" && d.dossier?.erreur && <p className="pb-2 text-courant text-erreur">{d.dossier.erreur}</p>}
        {statut === null && (
          <ol className="list-decimal pb-2 pl-5 text-courant leading-normal">
            <li>Téléchargez le dossier sur simap.ch, connecté à votre compte.</li>
            <li>Ajoutez-le ici (le ZIP tel quel, ou les PDF) : l&apos;analyse en tire le délai, les critères et les pièces demandées.</li>
          </ol>
        )}
        <div className={statut === "done" ? "border-t border-filet pt-3" : ""}>{deposer}</div>
      </div>
    </details>
  );
}

// Les composants repris de l'ancienne fiche (dépôt du dossier, dépôt et tableau du chiffrage) écrivent en 12 et 13 px : sur cet
// écran, rien sous 14 px (étape 7 ; la règle est dans globals.css, classe au-moins-14).
const AU_MOINS_14 = "au-moins-14";

/** Le bordereau à chiffrer (l'aide au chiffrage existante). Un prix changé ici ne vaut que pour cette offre. */
function CarteBordereau({ d, deposer, tableau }: { d: DonneesOffre; deposer: React.ReactNode; tableau: React.ReactNode }) {
  const b = d.bordereau;
  // Ce qui empêche de remplir le bordereau de l'adjudicateur, dit par la base, et le geste à faire (les gestes « Choisir la
  // série » et « Télécharger le bordereau rempli » ne sont pas encore branchés : pas de bouton mort).
  const geste = gesteBordereau(d.bordereauEtat, b?.statut === "done");
  // Deux séries dans le dossier : le choix vient d'abord, pas un nouveau dépôt.
  const choisirDabord = d.bordereauEtat === "a_choisir";
  // L'offre déposée : la base refuse toute modification du chiffrage (migration 20261116170000) ; le bordereau se lit seulement.
  const fige = Boolean(d.depot);
  // Un chiffrage d'avant la lecture fidèle (N8) : une seule phrase, qui dit quoi faire et où.
  const avant = d.bordereauEtat === "a_relancer" && /^Chiffrage d'avant/.test(d.bordereauRaison ?? "");
  // La base dit que le chiffrage s'est arrêté en route (réservation trop vieille) : c'est elle qui fait foi, pas « en cours ».
  const arrete = d.bordereauEtat === "a_relancer" && /arrêté en route/.test(d.bordereauRaison ?? "");
  // Le dernier chiffrage a échoué (migration 20261116230000, état facultatif) : la raison de la base telle quelle, « Relancer le
  // chiffrage », et l'ancien chiffrage reste utilisable (son tableau, et le bordereau à remplir).
  const dernierEchec = d.bordereauEtat === "dernier_echec" && Boolean(d.bordereauRaison?.trim());
  const relanceSeule = !fige && (arrete || (d.bordereauEtat === "a_relancer" && !avant && /relancez/i.test(d.bordereauRaison ?? "") && !/déposez/i.test(d.bordereauRaison ?? "")));
  const avis = !fige && d.bordereauRaison && (geste || dernierEchec) ? (
    <div className="mx-3.5 mb-3 rounded-tuile bg-presse-fond px-4 py-3 text-courant text-presse">
      {avant ? (
        <p className="font-semibold">Ce chiffrage date d&apos;avant : ajoutez de nouveau la série de prix (« Ajouter », en haut) pour que l&apos;application puisse préparer le fichier à remplir.</p>
      ) : (
        <>
          <p className="font-semibold">{d.bordereauRaison}</p>
          {/* Quand « Relancer le chiffrage » suit, pas de second geste (« déposez de nouveau ») qui le contredirait. */}
          {/* « Choisissez la série » est déjà dans la phrase de la base quand il faut choisir : pas deux fois (vu au navigateur). */}
          {!relanceSeule && geste && !choisirDabord && <p className="mt-0.5 text-second">{geste}</p>}
        </>
      )}
    </div>
  ) : null;
  // Étape 11 : les gestes du bordereau, branchés sur les actions du développeur. « Relancer le chiffrage » quand la base dit
  // qu'il s'est arrêté (ou qu'il faut le refaire sur la série retenue) ; « Choisir la série » quand il y en a plusieurs ;
  // « Remplir le bordereau de l'adjudicateur » quand il se remplit (l'écran « Voici où iront vos prix »).
  // « Relancer le chiffrage » seulement quand une relance peut réussir (étape 14) ; sinon, ce qu'il faut faire à la place.
  const nonRelancable = Boolean(b?.echec && !b.echec.relancable);
  const relancer = proposerRelance(relanceSeule || (!fige && (dernierEchec || b?.etat === "bloque" || b?.etat === "erreur")), b?.echec ?? null);
  const remplir = bordereauARemplir(d);
  const telecharge = apresTelechargement(b?.telechargeLe ?? null, (iso) => shortDate(iso), b?.lu ?? null);
  const aJour = Boolean(telecharge && !telecharge.perime);
  return (
    <Carte
      id="bordereau"
      className={cn(AU_MOINS_14, "scroll-mt-20")}
      titre={
        <span className="flex flex-wrap items-center gap-2">
          Le bordereau à chiffrer
          {b?.statut === "done" && b.resume.sansPrix > 0 && <Pastille ton="presse">{`${b.resume.sansPrix} sans prix`}</Pastille>}
        </span>
      }
    >
      {fige && (
        <p className="mx-3.5 mb-3 rounded-tuile bg-carte-2 px-4 py-3 text-courant">
          {/* Avec un résultat noté, « Annuler le dépôt » est caché : le dire autrement (vu au navigateur, lot 8). */}
          {resultatAEffacer(d.resultat?.outcome)
            ? "Offre déposée et résultat noté : le chiffrage ne se modifie plus. Pour le changer, effacez d'abord le résultat, puis annulez le dépôt."
            : "Offre déposée : le chiffrage ne se modifie plus. Annulez le dépôt pour le changer."}
        </p>
      )}
      {/* L'état du chiffrage (en cours, bloqué, dernier échec avec l'ancien tableau gardé), dit par le développeur. */}
      {b?.texte && !arrete && !dernierEchec && (
        <p className={cn("mx-3.5 mb-3 rounded-tuile px-4 py-3 text-courant", b.etat === "en_cours" ? "bg-carte-2" : "bg-presse-fond font-semibold text-presse")}>{avecPoint(b.texte)}</p>
      )}
      {avis}
      {relancer && <RelancerLeChiffrage projectId={d.projectId} companyId={d.companyId} />}
      {!fige && nonRelancable && b?.echec?.aFaire && <p className="mx-3.5 mb-3 text-courant font-semibold">{b.echec.aFaire}</p>}
      {choisirDabord && !fige && d.series.length > 0 && <ChoisirLaSerie projectId={d.projectId} companyId={d.companyId} series={d.series} pour={d.entreprise.court} />}
      {remplir && (
        <div className="px-3.5 pb-3">
          {/* Déjà téléchargé (étape 14, point 10) : la trace, et le bouton n'est plus le principal (le dépôt de l'offre l'est). */}
          {/* Périmé, la trace n'est plus une bonne nouvelle : en gris, l'alerte orangée dessous dit la suite. */}
          {telecharge && <p className={cn("pb-1.5 text-courant font-semibold", telecharge.perime && !fige ? "text-encre-2" : "text-action-texte")}>{telecharge.trace}</p>}
          {/* Un prix changé depuis (dernier tour du lot 4) : le fichier téléchargé n'a plus les bons prix. */}
          {telecharge?.perime && !fige && <p className="mb-2 rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">{telecharge.suite}</p>}
          {/* Pleine largeur au téléphone ; à sa taille sur ordinateur (vu au navigateur : 1 100 px de large à 1440). */}
          <Link
            href={`/chantiers/${d.projectId}/offre/${d.companyId}/bordereau-rempli`}
            className={boutonClass({ large: true, variante: aJour || fige ? "secondaire" : "principal", className: "lg:w-auto lg:px-8" })}
          >
            <TableProperties aria-hidden />
            {fige || aJour ? "Voir le bordereau rempli" : telecharge?.perime ? "Télécharger le bordereau à jour" : "Remplir le bordereau de l'adjudicateur"}
          </Link>
          {/* Téléchargé et à jour : plus rien à confirmer (vu au navigateur, étape 15 : la phrase d'avant restait sous « Voir »). */}
          {(fige || !aJour) && (
            <p className="pt-1.5 text-center text-second text-encre-2 lg:text-left">
              {fige ? "Offre déposée : il se lit seulement." : telecharge?.perime ? "Le fichier se refait avec vos nouveaux prix." : "Vous confirmez d'abord, feuille par feuille, où iront vos prix."}
            </p>
          )}
        </div>
      )}
      {/* Chiffrage à refaire sur un bordereau déjà chiffré : la zone de dépôt revient sous la raison. */}
      {avis && !avant && b?.statut === "done" && d.bordereauEtat === "a_relancer" && <div className="px-[18px] pb-3">{deposer}</div>}
      {(choisirDabord || fige) && (!b || b.statut !== "done") ? null : !b || b.statut !== "done" ? (
        <div className="px-[18px] pb-3">
          {b?.statut === "processing" && !arrete && b.etat !== "bloque" && <p className="pb-2 text-courant font-semibold">Rapprochement avec votre bibliothèque de prix en cours.</p>}
          {/* L'échec n'est dit qu'une fois (étape 14, point 9) : la phrase de l'état du chiffrage, en tête, quand elle est là. */}
          {b?.statut === "error" && !b.texte && <p className="pb-2 text-courant font-semibold text-erreur">{avecPoint(`Le chiffrage n'a pas abouti${b.erreur ? ` : ${b.erreur}` : ""}`)}</p>}
          <p className="pb-2 text-courant text-encre-2">
            {texteDepotSerie(d.prixBibliotheque)}
          </p>
          {deposer}
        </div>
      ) : (
        <>
          <p className="px-[18px] pb-2 text-second text-encre-2">
            {`${b.fichier ?? "Série de prix"}. ${
              origineDesPrix(b.resume)
            } ; un prix changé ici ne vaut que pour cette offre : la bibliothèque ne change pas.`}
          </p>
          {b.tronque && <p className="px-[18px] pb-2 text-second font-semibold text-presse">Fichier coupé : une partie des postes n&apos;a pas été rapprochée.</p>}
          {/* Au téléphone, l'avancement en trois nombres ; sur ordinateur, le tableau dit les siens (une seule fois). */}
          <div className="grid grid-cols-3 gap-2 px-3.5 pb-2 lg:hidden">
            {/* « 41 sur 46 » puis « avec un prix », comme la maquette (capture 23) ; d'où viennent les prix est dit au-dessus. */}
            <Chiffre grand={`${b.resume.avecPrix}`} sur={`sur ${b.resume.postes}`} petit="avec un prix" />
            <Chiffre grand={`${b.resume.sansPrix}`} petit="sans prix" presse={b.resume.sansPrix > 0} />
            <Chiffre grand={`${b.resume.aVerifier}`} petit="à vérifier" />
          </div>
          {/* Le total seulement quand un prix existe : « CHF 0 » ne dit rien. */}
          {b.resume.avecPrix > 0 && (
            <>
              <div className="flex items-baseline justify-between gap-3 px-[18px] pb-1 lg:hidden">
                <span className="text-courant font-semibold">Total des postes chiffrés</span>
                <b className="text-[19px] whitespace-nowrap">{chf(b.resume.total)}</b>
              </div>
              {b.resume.sansPrix > 0 && <p className="px-[18px] pb-2 text-second text-encre-2 lg:hidden">Sans les postes sans prix.</p>}
            </>
          )}
          {/* Au téléphone : les postes sans prix à chiffrer sur place ; le tableau entier est sur ordinateur. */}
          <div className="lg:hidden">
            {/* Les postes à chiffrer, dans un écran à part (étape 14, G6) : l'offre garde une ligne qui y mène, avec le nombre. */}
            {!fige && b.resume.sansPrix > 0 && (
              <Link
                href={`/chantiers/${d.projectId}/offre/${d.companyId}/postes-a-chiffrer`}
                className="mx-3.5 mb-1 flex min-h-14 items-center gap-3 rounded-tuile bg-presse-fond px-4 py-2 text-courant font-bold text-presse"
              >
                <span className="min-w-0 flex-1">{texteAChiffrer(b.resume.sansPrix)}</span>
                <span className="shrink-0 underline underline-offset-4">Les chiffrer</span>
              </Link>
            )}
            <div className="px-[18px] pb-1">
              <Link href={`/chantiers/${d.projectId}/offre/${d.companyId}/bordereau`} className="inline-flex min-h-12 items-center text-courant font-bold text-action-texte hover:underline">
                {`Voir tous les postes (${b.resume.postes})`}
              </Link>
            </div>
            {!fige && <p className="mx-3.5 mb-2 rounded-tuile bg-carte-2 px-4 py-3 text-second text-encre">{`Relire ${b.resume.postes} postes se fait mieux sur l'ordinateur. Le téléphone suffit pour les postes sans prix et pour le total.`}</p>}
          </div>
          <div className="hidden px-3.5 pb-3 lg:block">
            {/* Déposée : le tableau se lit, ses champs et « Enregistrer les prix » sont désactivés. */}
            {fige ? (
              <fieldset disabled className="lecture-seule min-w-0">
                {tableau}
              </fieldset>
            ) : (
              tableau
            )}
            <p className="pt-2 text-second text-encre-2">La feuille de travail porte vos notes internes : elle sert à vérifier, pas à remettre à l&apos;adjudicateur.</p>
          </div>
          <div className="flex flex-col gap-1 px-3.5 pb-3 lg:hidden">
            <a href={`/api/estimations/${b.id}/xlsx`} className={boutonClass({ variante: "secondaire", large: true })}>
              <FileSpreadsheet aria-hidden />
              Télécharger la feuille de travail
            </a>
            <p className="px-1 text-center text-second text-encre-2">Avec vos notes internes : pour vérifier, pas pour l&apos;adjudicateur.</p>
          </div>
        </>
      )}
      {/* Une série arrivée plus tard (un rectificatif), même après le chiffrage : gardée sans rien chiffrer, puis le choix. */}
      {!fige && b?.statut === "done" && <AjouterUneSerie projectId={d.projectId} companyId={d.companyId} />}
    </Carte>
  );
}

/** « Relancer le chiffrage » (relancerLeChiffrage du développeur) : un appui, le refus dit tel quel. */
function RelancerLeChiffrage({ projectId, companyId }: { projectId: string; companyId: string }) {
  const router = useRouter();
  const montrer = useMessage();
  const [pending, startTransition] = useTransition();
  return (
    <div className="px-3.5 pb-3">
      <Bouton
        large
        variante="secondaire"
        icone={RotateCw}
        enCours={pending}
        onClick={() =>
          startTransition(async () => {
            let r;
            try {
              r = await relancerLeChiffrage(projectId, companyId);
            } catch {
              r = { error: "Pas de réseau : le chiffrage n'a pas été relancé. Réessayez." };
            }
            montrer(r.error ?? r.message ?? "Le chiffrage est relancé.", r.error ? { duree: 8000 } : undefined);
            router.refresh();
          })
        }
      >
        Relancer le chiffrage
      </Bouton>
    </div>
  );
}

/** « Choisir la série » quand le dossier en a plusieurs (choisirSerie du développeur) : la choisie est chiffrée ensuite. */
function ChoisirLaSerie({ projectId, companyId, series, pour }: { projectId: string; companyId: string; series: DonneesOffre["series"]; pour: string }) {
  const router = useRouter();
  const montrer = useMessage();
  const [pending, startTransition] = useTransition();
  const [choix, setChoix] = useState<string | null>(null);
  return (
    <div className="mx-3.5 mb-3 flex flex-col gap-2">
      {series.map((s) => {
        // Le nom en entier (jamais une lettre par ligne), quand elle est arrivée et ce que l'application peut en faire ; le
        // bouton dessous, en pleine largeur (étape 14, G1).
        const t = texteSerie(s, series, (iso) => shortDate(iso));
        return (
        <div key={s.id} className="flex flex-col gap-2 rounded-tuile bg-carte-2 px-3 py-3">
          <div className="flex items-start gap-3">
          <FileSpreadsheet aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
          <div className="min-w-0 flex-1">
            <p className="text-courant font-semibold [overflow-wrap:anywhere]">{s.nom}</p>
            {t.quand && <p className="text-second font-semibold text-encre">{t.quand}</p>}
            <p className="text-second text-encre-2">{t.quoi}</p>
          </div>
          </div>
          {/* La série déjà chiffrée a aussi son bouton, même choisie : « Garder celle-ci » répond à « choisissez laquelle »
              (vu au navigateur, étape 15 : après « Ajouter une autre série », seule la nouvelle avait un bouton). */}
          {s.lisible && (!s.choisie || s.chiffree) && (
            <Bouton
              large
              variante={s.chiffree ? "secondaire" : "principal"}
              taille="compacte"
              // Pleine largeur au téléphone ; sur ordinateur, sous le nom, à sa taille (vu au navigateur : 1 080 px de large).
              className="lg:ml-8 lg:w-auto lg:self-start"
              enCours={pending && choix === s.id}
              disabled={pending && choix !== s.id}
              onClick={() => {
                setChoix(s.id);
                startTransition(async () => {
                  let r;
                  try {
                    // Le choix vaut pour cette entreprise seule (étape 13) ; le message de l'action, tel quel.
                    r = await choisirSerie(projectId, s.id, companyId);
                  } catch {
                    r = { error: "Pas de réseau : rien n'a été choisi. Réessayez." };
                  }
                  // « Garder celle-ci » (la série déjà chiffrée) : « Série gardée : vos prix restent. ».
                  const m = messageDuChoixDeSerie(s.chiffree, r);
                  montrer(m.texte, m.erreur ? { duree: 8000 } : undefined);
                  router.refresh();
                });
              }}
            >
              {/* Le choix vaut pour cette entreprise seule (étape 13) ; le bouton dit pour qui. */}
              {`${s.chiffree ? "Garder celle-ci" : "Chiffrer celle-ci"} pour ${pour}`}
            </Bouton>
          )}
        </div>
        );
      })}
    </div>
  );
}

function Chiffre({ grand, sur, petit, presse = false }: { grand: string; sur?: string; petit: string; presse?: boolean }) {
  return (
    <div className={cn("rounded-tuile px-3 py-2.5", presse ? "bg-presse-fond text-presse" : "bg-carte-2")}>
      <p className="text-[22px] leading-tight font-extrabold">
        {grand}
        {sur && <span className="text-second font-semibold whitespace-nowrap">{` ${sur}`}</span>}
      </p>
      <p className={cn("text-second leading-tight", presse ? "" : "text-encre-2")}>{petit}</p>
    </div>
  );
}

/** Les pièces demandées qui manquent (ou sont à renouveler) : la base quand elle le dit, sinon les attestations lues. */
function piecesManquantesDe(d: DonneesOffre): number {
  const demandees = d.attestations.filter((a) => d.sortesDemandees.includes(a.sorte));
  return d.piecesManquantes ?? demandees.filter((a) => a.etat === "manque" || a.etat === "a_renouveler").length;
}

/** Les pièces : les attestations de l'entreprise à la date de remise, et ses références. */
function CartePieces({ d }: { d: DonneesOffre }) {
  // « N sur M » : les attestations demandées dans chaque offre seulement (la base) ; les autres documents s'affichent à part.
  const demandees = d.attestations.filter((a) => d.sortesDemandees.includes(a.sorte));
  const autres = d.attestations.filter((a) => !d.sortesDemandees.includes(a.sorte));
  const manquantes = piecesManquantesDe(d);
  const pretes = Math.max(0, d.piecesDemandees - manquantes);
  return (
    <Carte id="offre-pieces" titre="Les pièces" compteur={`${pretes} sur ${d.piecesDemandees}`} className="scroll-mt-4 lg:mt-0">
      <p className="px-[18px] pb-1 text-second text-encre-2">{`Ajoutées une fois pour ${d.entreprise.court}, proposées d'office dans chaque offre.`}</p>
      <Attestations companyId={d.companyId} lignes={demandees} quand="avant la remise de l'offre" />
      {autres.length > 0 && (
        <div className="border-t border-filet pt-1">
          <p className="px-[18px] pt-1.5 text-courant font-bold">Autres documents de l&apos;entreprise</p>
          <Attestations companyId={d.companyId} lignes={autres} quand="avant la remise de l'offre" />
        </div>
      )}
      <div className="border-t border-filet px-[18px] pt-2.5 pb-1">
        <p className="text-courant font-bold">Références</p>
        {d.references.length === 0 ? (
          <p className="text-second text-encre-2">Aucune référence rangée pour l&apos;instant.</p>
        ) : (
          <ul className="pt-1">
            {d.references.map((r) => (
              <li key={r.id} className="py-1 text-courant">
                <span className="font-semibold">{r.objet}</span>
                {r.detail && <span className="block text-second text-encre-2">{r.detail}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <AjouterReference companyId={d.companyId} nom={d.entreprise.court} />
      <RenseignementsDuSoumissionnaire d={d} />
      {/* Petites gênes (6) : « La carte de … » sous « Compléter la fiche de … » faisait deux mots proches côte à côte ; elle
          ne reste que quand rien ne manque au soumissionnaire. */}
      {!texteSoumissionnaire(d.soumissionnaire, deNom(d.entreprise.court)) && (
        <Link href={avecRetour(`/carte-entreprise/${d.companyId}`, `/chantiers/${d.projectId}/offre/${d.companyId}`)} className="flex min-h-12 items-center px-[18px] text-courant font-bold text-action-texte hover:underline">
          {`La carte ${deNom(d.entreprise.court)}`}
        </Link>
      )}
    </Carte>
  );
}

/**
 * Les renseignements du soumissionnaire (la page du Word) : ce qui y resterait « [à compléter] », dit en une ligne, et où le
 * compléter (la carte de l'entreprise, ou sa fiche pour le reste). Rien ne manque : rien.
 */
function RenseignementsDuSoumissionnaire({ d }: { d: DonneesOffre }) {
  const texte = texteSoumissionnaire(d.soumissionnaire, deNom(d.entreprise.court));
  if (!texte) return null;
  const retour = `/chantiers/${d.projectId}/offre/${d.companyId}`;
  return (
    <div className="border-t border-filet px-[18px] pt-2.5 pb-1">
      <p className="text-courant font-bold">Renseignements du soumissionnaire</p>
      <p className="text-second text-encre-2">{texte}</p>
      {/* Un seul geste, le mot du reste de l'application (« Compléter la fiche », ficheHref) : /completer mène là où le premier
          manque se saisit (la carte, sinon le bloc administratif), et le retour ramène à cette offre. */}
      <Link href={avecRetour(ficheHref(d.companyId), retour)} className="inline-flex min-h-12 items-center text-courant font-bold text-action-texte hover:underline">
        {`Compléter la fiche ${deNom(d.entreprise.court)}`}
      </Link>
    </div>
  );
}

/** Les autres textes de l'offre, en une ligne chacun, avec leurs passages à compléter (étape 14). */
function AutresTextes({ d }: { d: DonneesOffre }) {
  const p = d.passages.parChamp;
  const lignes = [
    { nom: "Organisation et méthodologie", vide: !d.textes.approach.trim(), n: p.approach },
    { nom: "Références", vide: !d.textes.references_intro.trim(), n: p.references_intro },
    { nom: "Pièces à joindre", vide: d.textes.pieces.length === 0, n: p.documents_checklist },
    { nom: "Questions à l'adjudicateur", vide: d.questions.length === 0, n: p.questions },
  ].filter((l) => !l.vide || l.n);
  if (lignes.length === 0) return null;
  return (
    <ul className="mt-3 border-t border-filet pt-2">
      {lignes.map((l) => (
        <li key={l.nom} className="flex min-h-10 items-center gap-2 text-courant">
          <span className="min-w-0 flex-1">{l.nom}</span>
          <CompteDuChamp n={l.n} />
        </li>
      ))}
    </ul>
  );
}

/** Le compte des passages d'un texte de l'offre, dit à côté de son nom (« 2 à compléter »). */
function CompteDuChamp({ n }: { n: number | undefined }) {
  return n ? <Pastille ton="presse">{`${n} à compléter`}</Pastille> : null;
}

/**
 * « Corriger le texte » de l'offre, sur place (étape 14, G2) : tous ses textes, avec le compte de leurs passages à compléter
 * (passagesDeLOffre, le même que la base) : la lettre, la méthodologie, les références, les questions (une par ligne), les
 * pièces à joindre (retirer, remettre, ajouter : lot 8) et l'adresse de l'adjudicateur. L'état de l'offre est relu
 * à l'ouverture (lireEtatDeLaLettre), comme pour la lettre : changée ailleurs depuis l'affichage, ou pendant la correction, rien
 * n'est écrasé et l'écran dit quel texte a changé. Seuls les textes changés sont envoyés (saveDraft, intent « save »).
 */
export function CorrigerOffre({ d, draftId, onFermer }: { d: DonneesOffre; draftId: string; onFermer: () => void }) {
  const router = useRouter();
  const montrer = useMessage();
  const maintenant = { cover_letter: d.lettre, approach: d.textes.approach, references_intro: d.textes.references_intro, questions: d.questions.join("\n") };
  // Les textes et l'empreinte de l'ouverture, figés : une page relue entre-temps ne change ni ce qui est comparé ni ce qui part.
  const [avant] = useState(maintenant);
  const [empreinteOuverture] = useState(d.empreinte);
  const [valeurs, setValeurs] = useState(avant);
  // Lot 8 : les pièces à joindre (retirer, remettre avant d'enregistrer, ajouter) et l'adresse de l'adjudicateur.
  const [piecesAvant] = useState(d.piecesDetail);
  const [pieces, setPieces] = useState(() => d.piecesDetail.map((p) => ({ p, retiree: false })));
  const [nouvelle, setNouvelle] = useState("");
  const [adresseAvant] = useState(d.destinataire ?? "");
  const [adresse, setAdresse] = useState(d.destinataire ?? "");
  const [erreur, setErreur] = useState<string | null>(null);
  const [lu, setLu] = useState<EtatLu | null>(null);
  const [changee, setChangee] = useState(false);
  const [pending, startTransition] = useTransition();
  const changeeEntreTemps = changee || d.empreinte !== empreinteOuverture;
  // Le refus (« … a changé entre-temps, sur un autre écran ») se montre : au téléphone, « Enregistrer les textes » est en bas
  // et la phrase restait sous la ligne de flottaison (vu au navigateur, étape 16).
  const alerte = useRef<HTMLParagraphElement>(null);
  const aDire = Boolean(erreur) || changeeEntreTemps;
  useEffect(() => {
    if (aDire) alerte.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [aDire, erreur]);
  useEffect(() => {
    let actif = true;
    lireEtatDeLaLettre(draftId)
      .then((r) => {
        if (!actif) return;
        if ("error" in r) setErreur(r.error);
        else if (r.empreinte !== empreinteOuverture) {
          // Changée depuis l'affichage : la page est relue pour dire lequel de ses textes.
          setChangee(true);
          router.refresh();
        } else setLu(r);
      })
      .catch(() => {
        if (actif) setErreur("Pas de réseau : l'offre n'a pas pu être relue. Réessayez.");
      });
    return () => {
      actif = false;
    };
  }, [draftId, empreinteOuverture, router]);
  const p = d.passages.parChamp;
  // Ce que « Copier mon texte » copie : ce qui a été corrigé (textes, pièces, adresse), chaque partie sous son nom.
  const gardees = pieces.filter((x) => !x.retiree).map((x) => x.p);
  const aCopier = texteACopier(avant, valeurs, {
    pieces: { changees: piecesChangees(piecesAvant, gardees), gardees: gardees.map((x) => x.item) },
    adresse: { avant: adresseAvant, apres: adresse },
  });
  const [copie, setCopie] = useState<"non" | "oui" | "rate">("non");
  async function copier() {
    try {
      await navigator.clipboard.writeText(aCopier);
      setCopie("oui");
    } catch {
      setCopie("rate");
    }
  }
  function enregistrer() {
    // Seulement ce qui a changé (changementsDeLOffre) : textes, pièces gardées, adresse de l'adjudicateur.
    const changes = changementsDeLOffre({ avant, valeurs, piecesAvant, pieces, adresseAvant, adresse });
    if (Object.keys(changes).length === 0) {
      onFermer();
      return;
    }
    if (!lu || changeeEntreTemps) return;
    setErreur(null);
    startTransition(async () => {
      let r;
      try {
        // L'état lu à l'ouverture : saveDraft refuse si l'offre a changé depuis (jamais d'écrasement).
        r = await saveDraft(draftId, null, formulaireCorrection(lu, changes));
      } catch {
        r = { error: "Pas de réseau : rien n'a été enregistré. Réessayez." };
      }
      if (r?.error) {
        setErreur(r.error);
        // Refusée parce qu'elle a changé ? La page relue le dit (l'empreinte affichée change).
        router.refresh();
        return;
      }
      montrer("Texte corrigé.");
      onFermer();
      router.refresh();
    });
  }
  const zone = (cle: keyof typeof avant, label: string, n: number | undefined, aide?: string) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={`corriger-${cle}`} className="flex items-center gap-2 px-1 text-second font-semibold text-encre-2">
        <span className="min-w-0 flex-1">{label}</span>
        <CompteDuChamp n={n} />
      </label>
      {aide && <p className="px-1 text-second text-encre-2">{aide}</p>}
      <textarea
        id={`corriger-${cle}`}
        value={valeurs[cle]}
        rows={Math.min(20, Math.max(cle === "cover_letter" ? 8 : 3, valeurs[cle].split("\n").length + 1))}
        onChange={(e) => setValeurs({ ...valeurs, [cle]: e.target.value })}
        className="w-full rounded-[14px] border-[1.5px] border-filet-fort bg-carte px-3.5 py-3 text-[17px] leading-relaxed text-encre [field-sizing:content] focus:border-action focus:outline-none"
      />
    </div>
  );
  return (
    <div className="flex flex-col gap-3">
      <p className="text-second text-encre-2">
        {d.passages.total > 0
          ? `${d.passages.total} ${d.passages.total > 1 ? "passages" : "passage"} entre crochets à compléter dans l'offre. Rien ne part en enregistrant.`
          : "Corrigez directement. Rien ne part en enregistrant."}
      </p>
      {zone("cover_letter", "La lettre d'accompagnement", p.cover_letter)}
      {zone("approach", "Organisation et méthodologie", p.approach)}
      {zone("references_intro", "Références", p.references_intro)}
      {zone("questions", "Questions à l'adjudicateur", p.questions, "Une question par ligne.")}
      <fieldset className="flex flex-col gap-1.5">
        <legend className="flex w-full items-center gap-2 px-1 pb-1 text-second font-semibold text-encre-2">
          <span className="min-w-0 flex-1">Pièces à joindre</span>
          <CompteDuChamp n={p.documents_checklist} />
        </legend>
        {pieces.length === 0 && <p className="px-1 text-courant text-encre-2">Aucune pièce dans la liste.</p>}
        <ul className="flex flex-col gap-1">
          {pieces.map((x, i) => (
            <li key={i} className="flex items-center gap-2 rounded-tuile bg-carte-2 py-1 pr-1 pl-3.5" data-piece>
              <span className={cn("min-w-0 flex-1 text-courant [overflow-wrap:anywhere]", x.retiree && "text-encre-2 line-through")}>{x.p.item}</span>
              <button
                type="button"
                onClick={() => setPieces(basculerPiece(pieces, i))}
                aria-label={`${x.retiree ? "Remettre" : "Retirer"} « ${x.p.item} »`}
                className="inline-flex min-h-12 shrink-0 items-center rounded-full px-3 text-courant font-bold text-action-texte hover:bg-carte"
              >
                {x.retiree ? "Remettre" : "Retirer"}
              </button>
            </li>
          ))}
        </ul>
        <div className="flex items-end gap-2 pt-1">
          <label htmlFor="corriger-nouvelle-piece" className="sr-only">
            Ajouter une pièce
          </label>
          <input
            id="corriger-nouvelle-piece"
            value={nouvelle}
            onChange={(e) => setNouvelle(e.target.value)}
            // La touche « Entrée » du clavier ajoute la pièce (sans enregistrer les textes).
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              const n = nouvellePiece(nouvelle);
              if (!n) return;
              setPieces([...pieces, { p: n, retiree: false }]);
              setNouvelle("");
            }}
            enterKeyHint="done"
            // Court : à 390, l'exemple long était coupé (vu au navigateur, lot 8).
            placeholder="Une autre pièce"
            maxLength={300}
            className="min-h-12 w-full min-w-0 flex-1 rounded-[14px] border-[1.5px] border-filet-fort bg-carte px-3.5 text-[17px] text-encre placeholder:text-encre-3 focus:border-action focus:outline-none"
          />
          <Bouton
            taille="compacte"
            variante="secondaire"
            disabled={!nouvellePiece(nouvelle)}
            onClick={() => {
              const n = nouvellePiece(nouvelle);
              if (!n) return;
              setPieces([...pieces, { p: n, retiree: false }]);
              setNouvelle("");
            }}
          >
            Ajouter
          </Bouton>
        </div>
        <p className="px-1 text-second text-encre-2">Une pièce retirée ne figure plus dans l&apos;offre ni dans le Word, une fois enregistré.</p>
      </fieldset>
      <div className="flex flex-col gap-1">
        <label htmlFor="corriger-adresse" className="px-1 text-second font-semibold text-encre-2">
          Adresse de l&apos;adjudicateur (pour les questions)
        </label>
        <input
          id="corriger-adresse"
          type="email"
          inputMode="email"
          autoComplete="off"
          value={adresse}
          onChange={(e) => setAdresse(e.target.value)}
          placeholder="marches@commune.ch"
          className="min-h-13 w-full rounded-[14px] border-[1.5px] border-filet-fort bg-carte px-3.5 text-[17px] text-encre placeholder:text-encre-3 focus:border-action focus:outline-none"
        />
        <p className="px-1 text-second text-encre-2">Les questions partent à cette adresse, sur votre geste seulement.</p>
      </div>
      {(erreur || changeeEntreTemps) && (
        <div className="scroll-mb-32 rounded-tuile bg-presse-fond px-4 py-2.5 text-courant text-presse">
          <p ref={alerte} role="alert" className="font-semibold">
            {changeeEntreTemps ? texteOffreChangee(textesChangesAilleurs(avant, maintenant)) : erreur}
          </p>
          {/* Rien n'est enregistré : le texte tapé reste dans les champs, et se copie d'un appui (comme sur la lettre). */}
          {changeeEntreTemps && (
            <GestesOffreChangee
              aCopier={aCopier}
              copie={copie}
              onCopier={copier}
              onRecharger={() => {
                onFermer();
                router.refresh();
              }}
            />
          )}
        </div>
      )}
      {/* Sur ordinateur, sous les champs ; au téléphone, collés en bas, à portée du pouce où que l'on soit dans la lettre. */}
      <div className="hidden gap-2 lg:flex">
        <Bouton icone={Check} onClick={enregistrer} enCours={pending} disabled={!lu || changeeEntreTemps}>
          Enregistrer les textes
        </Bouton>
        <Bouton variante="secondaire" onClick={onFermer} disabled={pending}>
          Annuler
        </Bouton>
      </div>
      <BarreActions
        className="lg:hidden"
        secondaires={[{ icone: X, label: "Annuler", onClick: () => !pending && onFermer() }]}
        principal={
          <Bouton large icone={Check} onClick={enregistrer} enCours={pending} disabled={!lu || changeeEntreTemps}>
            Enregistrer les textes
          </Bouton>
        }
      />
    </div>
  );
}

/**
 * L'offre a changé ailleurs pendant la correction : rien n'est enregistré, le texte tapé reste dans les champs. « Copier mon
 * texte » (seulement si quelque chose a été corrigé) copie les textes corrigés ; « Recharger l'offre » ferme la correction et
 * relit la page.
 */
export function GestesOffreChangee({
  aCopier,
  copie,
  onCopier,
  onRecharger,
}: {
  aCopier: string;
  copie: "non" | "oui" | "rate";
  onCopier: () => void;
  onRecharger: () => void;
}) {
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {aCopier && (
        <Bouton taille="compacte" variante="secondaire" icone={copie === "oui" ? Check : Copy} onClick={onCopier}>
          {copie === "oui" ? "Texte copié" : "Copier mon texte"}
        </Bouton>
      )}
      <Bouton taille="compacte" icone={RotateCw} onClick={onRecharger}>
        Recharger l&apos;offre
      </Bouton>
      {copie === "rate" && <p className="basis-full text-second">La copie n&apos;a pas marché : sélectionnez le texte dans le champ, puis copiez-le.</p>}
    </div>
  );
}

/** La lettre d'accompagnement et les questions à l'adjudicateur, repliées ; les questions ne partent que sur un geste confirmé. */
function CarteLettreEtQuestions({
  d,
  corriger,
  setCorriger,
  onTrou,
  onEnvoyer,
  onMessagerie,
}: {
  d: DonneesOffre;
  /** « Corriger le texte » ouvert : tenu par l'écran, qui retire alors la barre « J'ai déposé l'offre ». */
  corriger: boolean;
  setCorriger: (v: boolean) => void;
  onTrou: (t: Trou) => void;
  onEnvoyer: () => void;
  onMessagerie: () => void;
}) {
  // Le même compte que l'ancien « Remplir les trous » : tous les textes de l'offre (étape 14), pas seulement la lettre.
  const n = d.passages.total;
  return (
    <>
      {/* Ouverte d'office tant qu'un passage reste à compléter : il est surligné et se complète d'un appui (G9). */}
      <details id="offre-textes" open={n > 0 || undefined} className="group/repli scroll-mt-4 rounded-carte bg-carte shadow-carte">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-[18px] py-3 text-titre-carte font-bold [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">Les textes de l&apos;offre</span>
          {n > 0 && <Pastille ton="presse">{`${n} à compléter`}</Pastille>}
          <ChevronDown aria-hidden className="size-5 shrink-0 text-encre-2 transition-transform group-open/repli:rotate-180" />
        </summary>
        <div className="px-[18px] pb-3">
          {/* Corriger le texte sur place, comme la lettre (étape 14, G2) : l'ancien éditeur reste dans « Plus ». */}
          {corriger && d.draftId ? (
            <CorrigerOffre d={d} draftId={d.draftId} onFermer={() => setCorriger(false)} />
          ) : d.lettre.trim() ? (
            <div className="text-courant leading-[1.7]">
              <CarteCtx value={new Set()}>
                <Paragraphes texte={d.lettre} champ="cover_letter" trous={d.trous} onTrou={onTrou} />
              </CarteCtx>
            </div>
          ) : (
            <p className="text-courant text-encre-2">Pas encore écrite.</p>
          )}
          {/* Les autres textes de l'offre et leurs passages à compléter (le même compte que la base), sous la lettre. */}
          {!corriger && <AutresTextes d={d} />}
          {d.draftId && !d.depot && !corriger && (
            <button type="button" onClick={() => setCorriger(true)} className="inline-flex min-h-12 items-center gap-2 text-courant font-bold text-action-texte hover:underline">
              <PenLine aria-hidden className="size-5" />
              Corriger le texte
            </button>
          )}
        </div>
      </details>
      <details className="group/repli rounded-carte bg-carte shadow-carte">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-[18px] py-3 text-titre-carte font-bold [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">{`Questions à l'adjudicateur${d.questions.length ? ` (${d.questions.length})` : ""}`}</span>
          <ChevronDown aria-hidden className="size-5 shrink-0 text-encre-2 transition-transform group-open/repli:rotate-180" />
        </summary>
        <div className="px-[18px] pb-3">
          {d.questions.length === 0 ? (
            <p className="text-courant text-encre-2">Aucune question préparée.</p>
          ) : (
            <ol className="list-decimal pb-2 pl-5 text-courant leading-normal">
              {d.questions.map((q, i) => (
                <li key={i} className="mb-1">
                  {q}
                </li>
              ))}
            </ol>
          )}
          {d.questionsParties ? (
            <p className="flex items-center gap-2 text-courant font-semibold text-action-texte">
              <Check aria-hidden className="size-5" />
              {`Questions envoyées le ${jourDit(d.questionsParties)}`}
            </p>
          ) : d.questions.length > 0 && d.questionsSuspens ? (
            <p role="status" className="text-courant font-semibold text-presse">
              {d.questionsSuspens === "en_cours" ? "Envoi des questions en cours…" : "Envoi des questions non confirmé : regardez dans « Envoyés » de votre messagerie avant de les renvoyer."}
            </p>
          ) : d.questionsSansAdresse ? (
            <p role="status" className="text-courant font-semibold text-presse">
              Pas d&apos;adresse e-mail de l&apos;adjudicateur pour cette offre : indiquez-la dans « Corriger le texte ».
            </p>
          ) : d.questions.length > 0 && d.questionsRefus ? (
            <p role="status" className="text-courant font-semibold text-presse">
              {d.questionsRefus}
            </p>
          ) : d.questions.length > 0 && d.questionsEnvoi ? (
            d.questionsEnvoi.direct ? (
              <Bouton large variante="secondaire" icone={Send} onClick={onEnvoyer}>
                {`Envoyer les ${d.questions.length > 1 ? `${d.questions.length} questions` : "questions"}`}
              </Bouton>
            ) : (
              <a href={d.questionsEnvoi.mailto ?? "#"} onClick={onMessagerie} className={boutonClass({ variante: "secondaire", large: true })}>
                <Mail aria-hidden />
                Ouvrir dans ma messagerie
              </a>
            )
          ) : null}
        </div>
      </details>
    </>
  );
}

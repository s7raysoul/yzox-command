"use client";

import { Building2, CalendarDays, Check, ChevronDown, Copy, Ellipsis, FileDown, FileText, Mail, MapPin, PenLine, Phone, Printer, RotateCw, Send, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition } from "react";
import { BarreActions } from "@/kit/barre-actions";
import { Bouton, BoutonLien, boutonClass, BoutonRond } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { useMessage } from "@/kit/message";
import { OptionLien, Panneau } from "@/kit/panneau";
import { decouper, decouperBloc, paragraphesEnMorceaux, texteACompleter, type Morceau } from "@/lettres/morceaux";
import { nomDuTrou, valeurDeFiche, type Trou, type TrouChamp } from "@/offers/holes";
import { fillHole, markDraftSent, saveDraft, sendDraftFromList } from "@/app/(app)/(coque)/projets/[id]/offre/actions";
import { lireEtatDeLaLettre, noterOuverteDansLaMessagerie, preparerDeuxiemeLettreAction, relancerLettre, reporterCarteDansLaLettre } from "@/app/(app)/_lettres/actions";
import { lienDeuxiemeLettre } from "@/lettres/deuxieme-lettre";
import type { CarteLue } from "@/app/(app)/_carte/lecture";
import { PanneauCarte } from "@/app/(app)/_carte/panneau-carte";
import { texteReprisDe, type Repris } from "@/offers/carte-lettres";
import { todayZurich } from "@/lib/format";
import { deNom, prepositionDe } from "@/lettres/mots";
import { avecRetour } from "@/lettres/retour";
import { estAdresseRefusee } from "@/lettres/refus";
import { finAuMot, notesUniques, preremplirPassage, type Connu } from "@/lettres/passages";
import { phraseSousLaSignature, texteCarteEnregistree } from "@/app/(app)/_carte/textes";
import type { EtatLu } from "@/offers/etat-lu";

const LETTRE_CHANGEE = "La lettre a changé entre-temps : rechargez.";
import { ChoixRelance, PanneauAppel, PanneauDestinataire } from "./panneaux-lettre";
import { markFollowUpSent, saveFollowUp } from "@/app/(app)/(coque)/a-valider/followup-actions";
import { ReecriteUneFois, ReecritureEnCours } from "../../reecriture";
import { SaReponse } from "../../sa-reponse";
import { suitesDeRelance } from "@/offres/bordereau-ecran";
import { EnvoiNonConfirme } from "@/app/(app)/(coque)/projets/[id]/offre/envoi-non-confirme";
import { mettreLettreAuCourrier } from "@/app/(app)/(coque)/tri/courrier-lettres";

// L'écran « La lettre » (lot 4) côté navigateur : à qui et comment elle part, la lettre lisible avec ses passages à compléter
// touchés sur place, un seul bouton (en bas au téléphone, en haut de la colonne de droite sur ordinateur). Le bouton ne fait le
// geste que quand la base dit que la lettre peut partir (draft_readiness) ; avant, il dit ce qui reste. Au retour de la
// messagerie, « Elle est partie ? » vient d'elle-même, avec la date de relance proposée et modifiable ; au retour d'un appel,
// « Comment s'est passé l'appel ? ». Étape 2 : les passages qui viennent de l'entreprise mènent à sa carte (un seul panneau),
// reportée ensuite dans la lettre (« Repris de la carte de … ») ; « Modifier » corrige le destinataire et la façon de partir.

type Base = {
  projectId: string;
  companyId: string;
  lieu: string;
  canton: string | null;
  objet: string;
  finEnquete: string | null;
  entreprise: { nom: string; court: string };
  retour: { href: string; label: string };
  ancienHref: string;
};

export type DonneesLettre =
  | (Base & { sorte: "absente" })
  | (Base & {
      sorte: "lettre";
      draftId: string;
      statut: string;
      canal: "email" | "courrier" | "telephone" | null;
      destinataire: { nom: string | null; role: string | null; email: string | null; telephone: string | null; adresse: string[] };
      mail: { objet: string; corps: string; signature: string };
      postale: { entete: { nom: string; lignes: string[] }; destinataire: string[]; lieuDate: string; lettre: string; signature: string[] };
      trous: Trou[];
      valeursFiche: { signatory_name: string | null; phone: string | null; email: string | null; base_locality: string | null };
      aCompleter: number;
      /** Les passages de la lettre Word selon la base (holes_lettre) ; null : la base ne le dit pas. */
      aCompleterLettre: number | null;
      pret: boolean;
      bloquee: string | null;
      envoiDirect: { de: string | null } | null;
      mailto: string | null;
      /** Le texte à coller quand le lien de messagerie ne porte que l'objet (lienDeMessagerieLettre). */
      copyText: string | null;
      /** Pourquoi le lien de messagerie est refusé (un crochet reste dans ce qui part…), dit tel quel. */
      messagerieRefus: string | null;
      /** La carte de l'entreprise retient le départ (étape 10) : le refus en clair, et si c'est l'en-tête (la poste) qui manque. */
      carteRetient: { texte: string; poste: boolean } | null;
      /** Lettre de l'ancienne version, jamais modifiée, d'un chantier pas encore gardé : réécrite au « Garder » (N1). */
      attenteAuGarder: boolean;
      /** Les phrases du développeur (TEXTE_EN_ATTENTE), lues côté serveur. */
      textesAttente: Record<"a_reecrire_au_garder" | "reecriture_en_cours", string>;
      /** L'aide-mémoire d'un appel (aideMemoireDe) ; null : lettre écrite avant, ou pas par téléphone. */
      aideMemoire: { points: string[]; question: string } | null;
      /** La relance proposée d'une lettre partie par e-mail (relancerLettre) ; l'envoi passe par À valider. */
      relance: {
        id: string;
        objet: string;
        texte: string;
        destinataire: string | null;
        le: string | null;
        parEmail: boolean;
        raison: string | null;
        direct: { de: string | null } | null;
        lienMessagerie: { href: string; copyText: string | null } | null;
      } | null;
      /** Un appel où personne n'a répondu : quand, et la date du rappel. */
      appelManque: { le: string | null; rappel: string | null } | null;
      /** La réécriture au « Garder » : en cours, ou faite (moment et texte). */
      reecriture: { enCours: boolean; faite: { le: string; texte: string } | null };
      /** La relance réservée dont l'envoi n'est pas confirmé ; null sinon. */
      relanceSuspens: { id: string; etat: "en_cours" | "non_confirme" } | null;
      appeler: { label: string; href: string } | null;
      aVerifier: string[];
      /** Le texte de l'e-mail finit par la signature que le bloc ajoute déjà (signatureEnDouble). */
      /** La signature en double : ce qui serait retiré du texte de l'e-mail, et le texte qui resterait. */
      signatureDouble: { texte: string; retire: string } | null;
      wordHref: string;
      envoi: {
        le: string | null;
        poste: boolean;
        appel: boolean;
        relance: string | null;
        visite: string | null;
        reponse: string | null;
        /** Le suivi de la lettre partie : « Sa réponse ? » et la relance d'une lettre postée ou d'un appel (étape 14, G3). */
        suivi: {
          jour: string;
          relance: string | null;
          outcome: string | null;
          note: string | null;
          montant: number | null;
          telephone: string | null;
          aideMemoire: { points: string[]; question: string } | null;
        };
        /**
         * La deuxième lettre par la poste (lettre partie par la poste) : celle en préparation (à ouvrir), la dernière postée, et
         * le geste pour en écrire une (« Lui écrire une deuxième lettre ») ; null pour une lettre partie autrement.
         */
        deuxieme: {
          enPreparation: { href: string; nom: string; imprimee: boolean } | null;
          dernierePostee: { nom: string; le: string | null; href: string } | null;
          /** La dernière lettre de relance, annulée d'office par la base quand le suivi s'est terminé ; null sinon. */
          annulee: { nom: string; le: string | null; href: string } | null;
          geste: string;
        } | null;
      } | null;
      enSuspens: { etat: "en_cours" | "non_confirme"; destinataire: string | null; reserveLe: string | null } | null;
      marquee: boolean;
      /** La carte de l'entreprise (null : lecture manquée). */
      carte: CarteLue | null;
      /** Les passages qui viennent de la carte de l'entreprise (ordre de draft_holes), et ce qu'ils demandent. */
      deCarte: { ordre: number; champ: string; libelle: string }[];
      finEnqueteIso: string | null;
      /** Ce que la carte a déjà rempli dans cette lettre (trace durable repris_de_la_carte). */
      trace: { libelle: string }[];
      /** Pour « Corriger le texte » (saveDraft) : l'état et l'empreinte lus, l'adresse e-mail renvoyée telle quelle, les textes. */
      correction: { empreinte: string; objet: string; corps: string; lettre: string };
      /** Ce que la carte sait, pour préremplir un passage qui demande plusieurs choses (G2). */
      connu: Connu;
      /** Le destinataire tel qu'enregistré, pour « Modifier ». */
      brut: { nom: string; adresse: string; telephone: string; email: string; civilite: string };
    });

type Lettre = Extract<DonneesLettre, { sorte: "lettre" }>;

// Le bouton qui dit ce qui reste : la forme du bouton principal, en orangé (classes écrites à part : la fusion des classes
// prendrait text-presse pour une taille de texte).
const RESTE =
  "inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-full bg-presse-fond px-[22px] py-2 text-center text-bouton leading-tight font-bold text-presse select-none hover:bg-presse-filet disabled:cursor-not-allowed disabled:opacity-45";

/** « Repris de la carte d'Uniform : … » (texteReprisDe du développeur, avec l'élision devant une voyelle). */
function reprisDe(court: string, repris: readonly Repris[]): string | null {
  return texteReprisDe(court, repris)?.replace(`de la carte de ${court}`, `de la carte ${deNom(court)}`) ?? null;
}

/**
 * Après l'envoi (étape 14, G3) : la relance d'une lettre postée ou d'un appel (« L'appeler », avec l'aide-mémoire écrit avec la
 * lettre), et « Sa réponse ? » (le suivi existant, comme sur la page du chantier). Rien ne part chez un tiers d'ici.
 */
function SuiteLettrePartie({ d }: { d: Lettre }) {
  const router = useRouter();
  const montrer = useMessage();
  const [appel, setAppel] = useState(false);
  const [refusDeuxieme, setRefusDeuxieme] = useState<string | null>(null);
  const [prepare, startPrepare] = useTransition();
  const e = d.envoi;
  if (!e) return null;
  const dl = e.deuxieme;
  // La deuxième lettre par la poste : seulement pour une lettre partie par la poste (décision du patron, 17.11.2026).
  const suites = suitesDeRelance({ parEmail: !e.poste && !e.appel, reponse: e.reponse, telephone: e.suivi.telephone, deuxiemeLettrePossible: e.poste && Boolean(dl) });
  const appeler = suites.includes("appeler") && Boolean(e.suivi.telephone);
  // Celle en préparation reste à portée même après une réponse notée (pour l'imprimer ou l'annuler).
  const lettre = Boolean(dl) && (suites.includes("deuxiemeLettre") || Boolean(dl?.enPreparation));
  const a = e.suivi.aideMemoire;

  function ecrire() {
    setRefusDeuxieme(null);
    startPrepare(async () => {
      let r: { id: string } | { error: string };
      try {
        r = await preparerDeuxiemeLettreAction(d.draftId);
      } catch {
        r = { error: "Pas de réseau : rien n'a été changé. Réessayez." };
      }
      // Le refus de l'action, tel quel (« … pas encore installée dans la base : rien n'a été changé. ») et gardé à l'écran.
      if ("error" in r) setRefusDeuxieme(r.error);
      else router.push(lienDeuxiemeLettre(d.projectId, d.companyId, r.id));
    });
  }

  return (
    <div className="mx-3 mt-3 flex flex-col gap-3 lg:mx-0">
      {(appeler || lettre) && (
        <Carte titre={appeler && lettre ? "La relancer" : appeler ? (e.appel ? "Le rappeler" : "La relancer : l'appeler") : "La relancer par la poste"}>
          {appeler && e.suivi.telephone && (
            <div className="flex flex-col gap-2 px-[18px] pb-3">
              <a href={`tel:${e.suivi.telephone.replace(/[^\d+]/g, "")}`} className={boutonClass({ large: true })}>
                <Phone aria-hidden />
                {`Appeler le ${e.suivi.telephone}`}
              </a>
              {a && (
                <div className="text-courant">
                  <p className="pb-1 text-second font-semibold text-encre-2">Ce que vous direz, d&apos;après la lettre</p>
                  <ul className="list-disc pl-5 leading-normal">
                    {a.points.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                  {a.question && <p className="pt-1 font-semibold">{a.question}</p>}
                </div>
              )}
              {/* L'appel de relance se note (noterAppelDeRelanceLettre) : la lettre ne change pas, le suivi oui. */}
              <Bouton large variante="secondaire" icone={Phone} onClick={() => setAppel(true)}>
                J&apos;ai appelé
              </Bouton>
            </div>
          )}
          {lettre && dl && (
            <div className={cn("flex flex-col gap-2 px-[18px] pb-3", appeler && "border-t border-filet pt-3")}>
              {dl.dernierePostee && (
                // La phrase et « La revoir » sur une ligne, le lien à droite avec sa zone de 44 px (vu au navigateur, étape 15).
                <div className="flex items-center gap-2">
                  <p className="min-w-0 flex-1 text-second text-encre-2">{`${dl.dernierePostee.nom} postée${dl.dernierePostee.le ? ` le ${dl.dernierePostee.le}` : ""}.`}</p>
                  <Link href={dl.dernierePostee.href} className="-mr-2 inline-flex min-h-11 shrink-0 items-center px-2 text-second font-bold text-action-texte underline underline-offset-4">
                    La revoir
                  </Link>
                </div>
              )}
              {dl.enPreparation ? (
                <>
                  <p className="text-courant">{dl.enPreparation.imprimee ? `${dl.enPreparation.nom} imprimée : est-elle postée ?` : `${dl.enPreparation.nom} en préparation, à relire puis imprimer.`}</p>
                  <BoutonLien href={dl.enPreparation.href} large variante={appeler ? "secondaire" : "principal"} icone={FileText}>
                    {`Ouvrir la ${dl.enPreparation.nom.toLowerCase()}`}
                  </BoutonLien>
                </>
              ) : (
                <>
                  {!dl.dernierePostee && <p className="text-second text-encre-2">Une lettre courte qui rappelle la première : vous la relisez avant de l&apos;imprimer.</p>}
                  {/* Une lettre de relance déjà postée : la suivante n'est pas l'urgence (vu au navigateur, étape 15 : « troisième
                      lettre » en vert le jour même où la deuxième part), elle reste à portée en secondaire. */}
                  <Bouton large variante={appeler || dl.dernierePostee ? "secondaire" : "principal"} icone={FileText} onClick={ecrire} enCours={prepare}>
                    {dl.geste}
                  </Bouton>
                </>
              )}
              {refusDeuxieme && (
                <p role="alert" className="text-second font-semibold text-erreur">
                  {refusDeuxieme}
                </p>
              )}
            </div>
          )}
          <PanneauAppel
            ouvert={appel}
            draftId={d.draftId}
            qui={d.destinataire.nom ?? "l'architecte"}
            jour={e.suivi.jour}
            relance
            onFermer={() => setAppel(false)}
            onFait={(m) => {
              setAppel(false);
              montrer(m);
              router.refresh();
            }}
          />
        </Carte>
      )}
      {/* « Le suivi » : « Sa réponse ? » est déjà dit dedans (vu au navigateur, étape 14 : deux fois de suite). */}
      <Carte titre="Le suivi">
        {/* La lettre de relance en préparation annulée d'office (le suivi terminé : la base, 20261117340000) : dite, avec « La
            revoir », jamais un geste d'impression. */}
        {dl?.annulee && !dl.enPreparation && (
          <div className="flex items-center gap-2 px-[18px] pb-2.5">
            <p className="min-w-0 flex-1 text-second text-encre-2">{`${dl.annulee.nom} annulée${dl.annulee.le ? ` le ${dl.annulee.le}` : ""} : le suivi de la lettre est terminé.`}</p>
            <Link href={dl.annulee.href} className="-mr-2 inline-flex min-h-11 shrink-0 items-center px-2 text-second font-bold text-action-texte underline underline-offset-4">
              La revoir
            </Link>
          </div>
        )}
        {/* Postée ou appelée, pas de réponse, et aucun numéro : on le dit, plutôt qu'une relance sans geste. */}
        {(e.poste || e.appel) && !e.suivi.telephone && !suites.includes("appeler") && !lettre && (!e.reponse || e.reponse === "pas_joint" || e.reponse === "en_attente") && (
          <p className="px-[18px] pb-2.5 text-second text-encre-2">
            Aucun numéro de téléphone connu pour la relancer par un appel : notez sa réponse dès qu&apos;elle arrive.
          </p>
        )}
        <div className="pb-1">
          <SaReponse
            draftId={d.draftId}
            nom={d.entreprise.court}
            jour={e.suivi.jour}
            relance={e.suivi.relance}
            outcome={e.suivi.outcome}
            note={e.suivi.note}
            montant={e.suivi.montant}
            appel={e.appel ? (e.le?.replace(/ \d{4}$/, "") ?? null) : undefined}
          />
        </div>
      </Carte>
    </div>
  );
}

/** La réponse notée, en mots (les mêmes que « Sa réponse » de la page du chantier). */
const REPONSES: Record<string, string> = { reponse: "Il a répondu", visite: "Une visite", devis: "Devis envoyé", gagne: "Gagné", perdu: "Pas intéressé", pas_joint: "Personne n'a répondu" };

const CLE_ATTENTE = (draftId: string) => `lettre:retour:${draftId}`;
type Attente = "messagerie" | "appel";

/** Un passage à compléter de la lettre, désigné comme fillHole le demande. */
type Cible = Trou;

export function EcranLettre({ donnees }: { donnees: DonneesLettre }) {
  if (donnees.sorte === "absente") {
    return (
      <>
        <EnTeteSousPage retour={donnees.retour} titre="La lettre" />
        <Titre d={donnees} />
        <div className="px-3 pt-4">
          <Carte titre={`Pas encore de lettre ${deNom(donnees.entreprise.court)}`}>
            <p className="px-[18px] pb-3 text-courant text-encre-2">
              Elle s&apos;écrit quand vous gardez le chantier pour {donnees.entreprise.court}. Revenez au chantier pour la préparer.
            </p>
            <div className="px-[18px] pb-3">
              <BoutonLien href={donnees.retour.href} variante="secondaire" taille="compacte">
                Retour au chantier
              </BoutonLien>
            </div>
          </Carte>
        </div>
      </>
    );
  }
  return <EcranOuvert d={donnees} />;
}

function Titre({ d }: { d: Base & { canal?: string | null } }) {
  // Un appel n'est pas une lettre (N3) : « Appel de … ».
  const appel = d.canal === "telephone";
  return (
    <div className="px-5 pt-2.5">
      <h1 className="text-titre [overflow-wrap:anywhere]">{d.lieu}</h1>
      <p className="mt-1 text-second text-encre-2">
        {`${appel ? "Appel" : "Lettre"} ${prepositionDe(d.entreprise.nom)}`}
        <b className="font-bold text-encre">{d.entreprise.nom}</b>
        {" · prise de contact"}
      </p>
    </div>
  );
}

function EcranOuvert({ d }: { d: Lettre }) {
  const router = useRouter();
  const montrer = useMessage();
  const [trou, setTrou] = useState<Cible | null>(null);
  const [confirmer, setConfirmer] = useState(false);
  const [partie, setPartie] = useState(false);
  const [plus, setPlus] = useState(false);
  const [appel, setAppel] = useState(false);
  // « Modifier » le destinataire : false, ou le canal proposé à l'ouverture (« Par la poste » après une adresse refusée).
  const [modifier, setModifier] = useState<false | "actuel" | "email" | "courrier">(false);
  // L'envoi direct refusé par le serveur (« La lettre n'est pas partie : l'adresse a été refusée… ») : dit avec ses deux gestes.
  const [refusee, setRefusee] = useState<string | null>(null);
  const [carteOuverte, setCarteOuverte] = useState(false);
  // La carte ouverte pour la poste (N11) : « Pour les lettres par la poste » déplié d'office.
  const [cartePoste, setCartePoste] = useState(false);
  const [corriger, setCorriger] = useState(false);
  const [retirerSignature, setRetirerSignature] = useState(false);
  // « Repris de la carte de … » : la trace durable de la lettre (repris_de_la_carte), tant qu'elle n'est pas partie.
  const [repris, setRepris] = useState<string | null>(() => (d.trace.length > 0 && (d.statut === "brouillon" || d.statut === "pret") ? reprisDe(d.entreprise.court, d.trace as Repris[]) : null));
  const [relance, setRelance] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const ouverte = d.statut === "brouillon" || d.statut === "pret";
  const attenteRef = useRef<Attente | null>(null);
  // L'adresse de cet écran, pour que « Lettres à imprimer » y ramène (G12).
  const ici = `/chantiers/${d.projectId}/lettre/${d.companyId}`;
  const ordresCarte = new Set(d.deCarte.map((c) => c.ordre));
  const carteIncomplete = Boolean(d.carte && !d.carte.complete);

  // Au retour de la messagerie ou d'un appel (la page redevient visible, ou le patron revient sur cet écran plus tard) : « Elle
  // est partie ? » ou « Comment s'est passé l'appel ? ».
  const demanderSiPartie = useCallback(() => {
    const attente = attenteRef.current;
    if (!attente) return;
    attenteRef.current = null;
    if (attente === "appel") setAppel(true);
    else setPartie(true);
  }, []);
  useEffect(() => {
    if (!ouverte) return;
    try {
      const garde = sessionStorage.getItem(CLE_ATTENTE(d.draftId));
      if (garde === "messagerie" || garde === "appel") {
        attenteRef.current = garde;
        // Au prochain dessin : jamais d'état posé pendant l'effet lui-même.
        requestAnimationFrame(demanderSiPartie);
      }
    } catch {}
    const visible = () => {
      if (document.visibilityState === "visible") demanderSiPartie();
    };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("focus", visible);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("focus", visible);
    };
  }, [d.draftId, ouverte, demanderSiPartie]);

  const oublierAttente = () => {
    try {
      sessionStorage.removeItem(CLE_ATTENTE(d.draftId));
    } catch {}
  };

  function attendreRetour(attente: Attente) {
    attenteRef.current = attente;
    try {
      sessionStorage.setItem(CLE_ATTENTE(d.draftId), attente);
    } catch {}
    // La lettre passe dans « Est-elle partie ? » de l'accueil si le patron ne répond pas tout de suite (trace de la base).
    if (attente === "messagerie") void noterOuverteDansLaMessagerie(d.draftId).catch(() => undefined);
    // Sur un ordinateur, la messagerie s'ouvre souvent sans cacher la page : la question vient quand même, un peu après.
    window.setTimeout(demanderSiPartie, 1500);
  }

  // Venu de l'accueil (« Est-elle partie ? ») : la question est posée tout de suite, une fois.
  const parametres = useSearchParams();
  const partieDemandee = useRef(false);
  useEffect(() => {
    if (partieDemandee.current || !ouverte || parametres.get("partie") !== "1" || d.canal === "courrier" || d.canal === "telephone") return;
    partieDemandee.current = true;
    requestAnimationFrame(() => setPartie(true));
  }, [d.canal, ouverte, parametres]);

  // Une lettre écrite avant que la carte soit remplie : à l'ouverture, la carte complète est reportée dans son texte (seuls les
  // passages de l'entreprise changent ; action du développeur), et l'écran dit ce qui a été repris.
  const reportFait = useRef(false);
  useEffect(() => {
    // Pendant une réécriture au « Garder », jamais : toucher la lettre l'annulerait (elle n'écrit que sur une lettre intacte).
    if (reportFait.current || !ouverte || d.marquee || d.reecriture.enCours || !d.carte?.complete || d.deCarte.length === 0) return;
    reportFait.current = true;
    void reporterCarteDansLaLettre(d.draftId)
      .then((r) => {
        if (r.error || r.repris.length === 0) return;
        setRepris(reprisDe(d.entreprise.court, r.repris));
        router.refresh();
      })
      .catch(() => undefined);
  }, [d.carte?.complete, d.deCarte.length, d.draftId, d.entreprise.court, d.marquee, d.reecriture.enCours, ouverte, router]);

  /** Un passage touché : celui de l'entreprise mène à sa carte tant qu'elle est incomplète ; les autres se complètent sur place. */
  const ouvrirTrou = (t: Trou) => {
    if (ordresCarte.has(t.ordre) && carteIncomplete) setCarteOuverte(true);
    else setTrou(t);
  };

  // Une lettre par e-mail (B2) : ce qui part, c'est l'e-mail (objet et texte) ; ses passages viennent d'abord. La lettre à
  // imprimer (cover_letter, champ donné par draft_holes) vient après, repliée.
  const parEmail = d.canal === "email" || d.canal === null;
  const trousEmail = parEmail ? d.trous.filter((t) => t.champ !== "cover_letter") : d.trous;
  const trousWord = parEmail ? d.trous.filter((t) => t.champ === "cover_letter") : [];
  const ordonnes = [...trousEmail, ...trousWord];
  // Le compte de la lettre Word : celui de la base (holes_lettre) quand elle le dit.
  const nWord = d.aCompleterLettre ?? trousWord.length;
  const premierTrou = ordonnes[0] ?? null;
  // Un passage complété : quand la page relue arrive, le suivant s'ouvre de lui-même s'il en reste (selon la base), sinon le
  // message dit qu'il ne reste rien (une réponse, puis Entrée, passage après passage).
  const enchainer = useRef(false);
  useEffect(() => {
    if (!enchainer.current) return;
    enchainer.current = false;
    const suivant = ordonnes[0];
    requestAnimationFrame(() => {
      if (d.aCompleter > 0 && suivant) {
        if (ordresCarte.has(suivant.ordre) && carteIncomplete) setCarteOuverte(true);
        else setTrou(suivant);
      } else if (d.aCompleter === 0) {
        // « Elle peut partir » seulement si rien d'autre ne la retient (la base, et le refus du lien de messagerie).
        montrer(d.pret && !d.messagerieRefus ? "Il ne reste rien à compléter : elle peut partir." : "Il ne reste rien à compléter.");
      }
    });
    // Seulement quand la lettre relue arrive (ses passages changent).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.trous]);

  function noterPartie() {
    startTransition(async () => {
      let r;
      try {
        r = await markDraftSent(d.draftId, relance);
      } catch {
        r = { error: "Pas de réseau : rien n'a été noté. Réessayez." };
      }
      if (r?.error) {
        montrer(r.error, { duree: 8000 });
        return;
      }
      oublierAttente();
      setPartie(false);
      montrer(`Lettre ${deNom(d.entreprise.court)} notée partie.`, { suivre: true });
      router.push(d.retour.href);
    });
  }

  /** La carte, ouverte sur la partie « Pour les lettres par la poste » quand c'est l'en-tête qui manque. */
  function ouvrirCarte(poste: boolean) {
    setCartePoste(poste);
    setCarteOuverte(true);
  }

  /** Un refus du serveur parce que la carte est incomplète (« … : remplissez la carte de l'entreprise. ») ouvre la carte. */
  function refusDeLaCarte(erreur: string): boolean {
    if (!/remplissez la carte de l'entreprise/.test(erreur)) return false;
    ouvrirCarte(/l'en-tête|l'adresse|la rue|numéro postal|un téléphone ou un e-mail/.test(erreur));
    montrer(erreur, { duree: 8000 });
    return true;
  }

  function envoyerDirect() {
    startTransition(async () => {
      let r;
      try {
        r = await sendDraftFromList(d.draftId, relance);
      } catch {
        r = { error: "La réponse n'est pas arrivée : regardez dans « Envoyés » de votre messagerie avant de renvoyer." };
      }
      setConfirmer(false);
      if (r?.error) {
        // L'adresse refusée par le serveur d'envoi : la phrase reste à l'écran, avec « Modifier » et « Par la poste ».
        if (estAdresseRefusee(r.error)) setRefusee(r.error);
        else if (!refusDeLaCarte(r.error)) montrer(r.error, { duree: 8000 });
        router.refresh();
        return;
      }
      montrer(r?.message ?? `L'e-mail ${deNom(d.entreprise.court)} est parti.`, { suivre: true });
      router.push(d.retour.href);
    });
  }

  function mettreALaPoste() {
    startTransition(async () => {
      let r;
      try {
        r = await mettreLettreAuCourrier(d.draftId);
      } catch {
        r = { error: "Pas de réseau : la lettre n'a pas été mise à la poste. Réessayez." };
      }
      if (r?.error) {
        if (!refusDeLaCarte(r.error)) montrer(r.error, { duree: 8000 });
        return;
      }
      // Le bouton du bas devient « Voir les lettres à imprimer » : le message ne double pas ce lien.
      montrer("Mise à la poste.");
      router.refresh();
    });
  }

  // Le bouton unique : ce qui reste, puis le geste.
  const bouton: { noeud: React.ReactNode; note: React.ReactNode; avant?: React.ReactNode } | null = (() => {
    if (!ouverte || d.enSuspens || d.marquee || corriger) return null;
    // Un appel n'attend pas la lettre (G7) : ses passages à compléter ne retiennent pas « Appeler » ; ils comptent seulement si
    // la personne demande un écrit.
    const parTel = d.canal === "telephone";
    // Pendant la réécriture (N4) : ni « il manque », ni « Compléter » : le texte va changer ; le bouton le dit, inactif.
    if (d.reecriture.enCours) {
      return {
        noeud: (
          <Bouton large variante="secondaire" enCours aria-live="polite">
            La lettre se réécrit…
          </Bouton>
        ),
        note: "Elle apparaîtra ici d'elle-même : rien à faire en attendant.",
      };
    }
    if (d.aCompleter > 0 && !parTel) {
      return {
        noeud: (
          // Pas un bouton d'envoi : il mène au premier passage à compléter (orangé, jamais le vert du geste qui fait partir).
          <button type="button" onClick={() => premierTrou && ouvrirTrou(premierTrou)} disabled={!premierTrou} className={RESTE}>
            {texteACompleter(d.aCompleter)}
          </button>
        ),
        // Le nombre est celui de la base (draft_readiness) : pour un e-mail, seulement ce qui bloque l'e-mail ; la lettre à
        // imprimer garde son propre compte, repliée dessous.
        // La base compte des passages, mais leur lecture (draft_holes) n'a rien rendu : on le dit, le bouton reste inerte.
        note: premierTrou ? (parEmail ? "Dans l'e-mail : touchez un passage surligné, ou ce bouton." : "Touchez un passage surligné dans la lettre, ou ce bouton.") : "Lecture impossible : rechargez la page.",
      };
    }
    // La carte retient le départ (étape 10) : le bouton du bas ne propose pas « Mettre à la poste » ni « Envoyer » qui seraient
    // refusés ; il ouvre la carte, sur la partie qui manque.
    if (d.carteRetient && !parTel) {
      const retient = d.carteRetient;
      return {
        noeud: (
          <button type="button" onClick={() => ouvrirCarte(retient.poste)} className={RESTE}>
            {`Compléter la carte ${deNom(d.entreprise.court)}`}
          </button>
        ),
        note: retient.texte,
      };
    }
    // La signature apparaît deux fois (étape 9, N1) : l'avertissement au-dessus, et le geste principal la retire ; « Envoyer
    // l'e-mail » vient ensuite.
    if (d.signatureDouble && parEmail) {
      return {
        avant: (
          <p role="status" className="rounded-tuile bg-presse-fond px-4 py-2.5 text-second font-semibold text-presse">
            La signature apparaît deux fois : le bloc de signature s&apos;ajoute déjà sous l&apos;e-mail.
          </p>
        ),
        noeud: (
          <button type="button" onClick={() => setRetirerSignature(true)} className={RESTE}>
            Retirer la signature en double
          </button>
        ),
        note: "Un appui montre ce qui sera retiré, puis vous confirmez.",
      };
    }
    if (!d.pret && !parTel) return { noeud: null, note: null };
    // Un appel reste retenu par ce qui l'empêche vraiment (enquête close, message commun) : la phrase le dit.
    if (parTel && d.bloquee) return { noeud: null, note: null };
    if (d.canal === "courrier") {
      if (d.statut === "pret")
        return {
          noeud: (
            <BoutonLien href={avecRetour("/lettres-a-imprimer", ici)} large icone={Printer}>
              Voir les lettres à imprimer
            </BoutonLien>
          ),
          note: "Imprimez-la avec les autres, puis dites « C'est posté ».",
        };
      return {
        noeud: (
          <Bouton large icone={Printer} onClick={mettreALaPoste} enCours={pending}>
            Mettre à la poste
          </Bouton>
        ),
        note: "Elle rejoint « Lettres à imprimer », prête pour le PDF.",
      };
    }
    if (d.canal === "telephone") {
      return d.appeler
        ? {
            noeud: (
              <a href={d.appeler.href} onClick={() => attendreRetour("appel")} className={boutonClass({ large: true })}>
                <Phone aria-hidden />
                {d.appeler.label}
              </a>
            ),
            note: (
              <>
                {d.destinataire.nom ? `${d.destinataire.nom} · ` : ""}
                <button type="button" onClick={() => setAppel(true)} className="inline-flex min-h-12 items-center font-bold text-action-texte underline-offset-4 hover:underline">
                  J&apos;ai appelé
                </button>
              </>
            ),
          }
        : { noeud: null, note: null };
    }
    if (d.envoiDirect) {
      return {
        noeud: (
          <Bouton large icone={Send} onClick={() => setConfirmer(true)}>
            Envoyer l&apos;e-mail
          </Bouton>
        ),
        note: d.envoiDirect.de ? `Part de ${d.envoiDirect.de}, après votre confirmation.` : "Part depuis l'application, après votre confirmation.",
      };
    }
    if (d.mailto) {
      const copie = d.copyText;
      return {
        noeud: (
          <a
            href={d.mailto}
            onClick={() => {
              // Le lien ne porte que l'objet (texte trop long) : le texte est copié, à coller dans la messagerie.
              if (copie) void navigator.clipboard?.writeText(copie).catch(() => undefined);
              attendreRetour("messagerie");
            }}
            className={boutonClass({ large: true })}
          >
            <Mail aria-hidden />
            Envoyer l&apos;e-mail
          </a>
        ),
        note: copie ? "S'ouvre dans votre messagerie avec l'objet ; le texte est copié : collez-le, puis envoyez." : "S'ouvre dans votre messagerie : vous l'envoyez de là.",
      };
    }
    return { noeud: null, note: null };
  })();

  // Une lettre partie, en cours d'envoi ou au courrier à poster ne se corrige pas ici (l'action le refuse aussi).
  const peutModifier = ouverte && !d.marquee && !d.enSuspens && !(d.canal === "courrier" && d.statut === "pret");

  const lettreVue = corriger ? (
    <CorrigerTexte
      d={d}
      onFermer={() => setCorriger(false)}
      onFait={(texte) => {
        setCorriger(false);
        montrer(texte);
        router.refresh();
      }}
    />
  ) : d.canal === "courrier" ? (
    <PapierPostal d={d} onTrou={ouvrirTrou} />
  ) : d.canal === "telephone" ? (
    <PourLAppel d={d} onTrou={ouvrirTrou} onChanger={(canal) => setModifier(canal)} />
  ) : (
    <>
      <PapierEmail d={d} onTrou={ouvrirTrou} />
      {/* La lettre à imprimer (Word) : repliée sous l'e-mail, avec son propre compte ; elle ne retient pas l'e-mail. */}
      {d.postale.lettre.trim() && (
        <details className="group/word mt-3">
          <summary className="mx-3 flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-carte px-3 py-2 hover:bg-carte-2/60 lg:mx-0 [&::-webkit-details-marker]:hidden">
            <Printer aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
            <span className="min-w-0 flex-1 text-courant">
              <b className="font-bold">La lettre en Word</b>
              <span className="block text-second text-encre-2">
                {nWord > 0 ? `${nWord} ${nWord > 1 ? "passages" : "passage"} à compléter si vous l'imprimez` : "Complète, si vous l'imprimez aussi"}
              </span>
            </span>
            <ChevronDown aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2 transition-transform group-open/word:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="pt-1">
            <PapierPostal d={d} onTrou={ouvrirTrou} />
          </div>
        </details>
      )}
    </>
  );

  const etat = (
    <>
      {d.envoi && (
        <p className="mx-3 mt-3 flex items-start gap-2.5 rounded-tuile bg-action-douce px-4 py-3 text-courant text-action-texte lg:mx-0">
          {d.envoi.visite !== null ? <CalendarDays aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" /> : d.envoi.appel ? <Phone aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" /> : <Check aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[2.6]" />}
          <span>
            <b className="font-bold">
              {d.envoi.appel
                ? `Appel du ${d.envoi.le?.replace(/ \d{4}$/, "")}${d.envoi.reponse ? ` : ${(REPONSES[d.envoi.reponse] ?? "noté").toLowerCase()}` : ""}`
                : d.envoi.poste
                  ? `Postée le ${d.envoi.le}`
                  : `Partie le ${d.envoi.le}`}
            </b>
            {d.envoi.visite !== null
              ? `. ${d.envoi.visite ? `Visite ${d.envoi.visite}` : "Visite, date à fixer"}.`
              : d.envoi.relance && (!d.envoi.reponse || d.envoi.reponse === "pas_joint")
                ? `. ${d.envoi.appel ? "Rappel prévu" : "Relance prévue"} le ${d.envoi.relance}.`
                : "."}
          </span>
        </p>
      )}
      {d.envoi && <SuiteLettrePartie d={d} />}
      {d.enSuspens && (
        <div className="mx-3 mt-3">
          <EnvoiNonConfirme draftId={d.draftId} nom={d.entreprise.court} etat={d.enSuspens.etat} destinataire={d.enSuspens.destinataire} reserveLe={d.enSuspens.reserveLe} />
        </div>
      )}
      {d.appelManque && (
        <p role="status" className="mx-3 mt-3 flex items-start gap-2.5 rounded-tuile bg-presse-fond px-4 py-3 text-courant text-presse lg:mx-0">
          <Phone aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
          <span>
            <b className="font-bold">{`Appel${d.appelManque.le ? ` du ${d.appelManque.le.replace(/ \d{4}$/, "")}` : ""} : personne n'a répondu.`}</b>
            {d.appelManque.rappel ? ` À rappeler le ${d.appelManque.rappel}.` : " À rappeler."}
          </span>
        </p>
      )}
      {/* Une lettre de l'ancienne version, jamais modifiée, d'un chantier pas encore gardé : la carte ne la touche pas, elle sera
          réécrite au « Garder » (étape 10, N1). Dit une fois, en haut ; la compléter à la main empêcherait la réécriture. */}
      {ouverte && !d.reecriture.enCours && d.attenteAuGarder && (
        <p role="status" className="mx-3 mt-3 rounded-tuile bg-carte-2 px-4 py-3 text-courant lg:mx-0">
          {d.textesAttente.a_reecrire_au_garder}
        </p>
      )}
      {d.reecriture.enCours && <ReecritureEnCours className="mx-3 mt-3 rounded-tuile bg-carte-2 px-4 py-3 text-courant font-semibold lg:mx-0" />}
      {!d.reecriture.enCours && d.reecriture.faite && (
        <ReecriteUneFois draftId={d.draftId} le={d.reecriture.faite.le} texte={d.reecriture.faite.texte} className="mx-3 mt-3 px-1 text-second text-encre-2 lg:mx-0" />
      )}
      {repris && (
        <p role="status" className="mx-3 mt-3 flex items-start gap-2.5 rounded-tuile bg-action-douce px-4 py-3 text-courant text-action-texte lg:mx-0">
          <Check aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[2.6]" />
          <span className="font-semibold">{repris}</span>
        </p>
      )}
      {ouverte && !d.marquee && !corriger && carteIncomplete && d.deCarte.length > 0 && (
        <div className="mx-3 mt-3 rounded-tuile bg-carte-2 px-4 py-3 text-courant lg:mx-0">
          <p>
            <b className="font-bold">{`${d.deCarte.length} ${d.deCarte.length > 1 ? "passages viennent" : "passage vient"} ${deNom(d.entreprise.court)}`}</b>
            {` (${[...new Set(d.deCarte.map((c) => c.libelle))].join(", ")}). Remplissez sa carte une seule fois : ils se mettront dans cette lettre et dans les suivantes.`}
          </p>
          <Bouton taille="compacte" className="mt-2" onClick={() => setCarteOuverte(true)}>
            {`Remplir la carte ${deNom(d.entreprise.court)}`}
          </Bouton>
        </div>
      )}
      {ouverte && d.messagerieRefus && !d.carteRetient && d.aCompleter === 0 && !d.bloquee && (
        <p role="status" className="mx-3 mt-3 rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse lg:mx-0">
          {d.messagerieRefus}
        </p>
      )}
      {refusee && (
        <div role="alert" className="mx-3 mt-3 rounded-tuile bg-presse-fond px-4 py-3 text-courant text-presse lg:mx-0">
          <p className="font-semibold">{refusee}</p>
          <div className="mt-1 flex flex-wrap gap-x-4">
            <button type="button" onClick={() => setModifier("email")} className="inline-flex min-h-12 items-center font-bold underline underline-offset-4">
              Modifier le destinataire
            </button>
            <button type="button" onClick={() => setModifier("courrier")} className="inline-flex min-h-12 items-center font-bold underline underline-offset-4">
              Par la poste
            </button>
          </div>
        </div>
      )}
      {d.relanceSuspens ? <RelanceEnSuspens d={d} /> : d.relance && <Relance d={d} />}
      {d.statut === "ignore" && <p className="mx-3 mt-3 rounded-tuile bg-carte-2 px-4 py-3 text-courant text-encre-2">Cette lettre a été mise de côté : elle ne part pas.</p>}
      {d.statut === "preparation" && <p className="mx-3 mt-3 rounded-tuile bg-carte-2 px-4 py-3 text-courant text-encre-2">Elle s&apos;écrit : elle apparaîtra ici d&apos;elle-même.</p>}
      {ouverte && d.bloquee && (d.aCompleter === 0 || d.canal === "telephone") && (
        <p role="status" className="mx-3 mt-3 rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">
          {d.bloquee}{" "}
          <Link href={d.ancienHref} className="inline-flex min-h-12 items-center underline underline-offset-4">
            Modifier
          </Link>
        </p>
      )}
    </>
  );

  return (
    <>
      {/* Sur ordinateur, la page sort de la colonne de lecture (760 px) : la lettre à gauche, comme une page, et à droite ce qui
          la fait partir, avec le bouton en haut. */}
      <div className="lg:relative lg:left-1/2 lg:w-[min(1180px,calc(100vw-var(--menu-largeur,0px)-56px))] lg:-translate-x-1/2">
        <EnTeteSousPage retour={d.retour} titre={d.canal === "telephone" ? "L'appel" : "La lettre"} action={<BoutonRond icone={Ellipsis} label="Plus : l'éditeur complet, Word" variante="flottant" onClick={() => setPlus(true)} />} />
        <Titre d={d} />
        <div className="lg:mt-4 lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-7 lg:px-3">
          <div className="min-w-0 lg:order-1">
            {etat}
            <div className="lg:hidden">
              <AQui d={d} onModifier={peutModifier ? () => setModifier("actuel") : null} />
            </div>
            <h2 className="flex min-h-12 items-end px-6 pb-1 text-second font-bold text-encre-2 lg:hidden">
              {d.canal === "telephone" ? (d.envoi ? "L'appel" : "Pour l'appel") : d.envoi ? (d.envoi.poste ? "La lettre postée" : "La lettre envoyée") : "La lettre, telle qu'elle partira"}
            </h2>
            {/* Sur ordinateur, « À qui » est à droite : la lettre garde un écart sous ce qui la précède. */}
            <div className="lg:mt-3.5">
              <CarteCtx value={ordresCarte}>{lettreVue}</CarteCtx>
            </div>
            {peutModifier && !corriger && (
              <div className="px-3 pt-2 lg:px-0">
                <Bouton variante="secondaire" taille="compacte" icone={PenLine} onClick={() => setCorriger(true)}>
                  Corriger le texte
                </Bouton>
              </div>
            )}
            <div className="lg:hidden">
              <AVerifier notes={d.aVerifier} />
            </div>
          </div>
          <aside className="hidden min-w-0 lg:order-2 lg:sticky lg:top-4 lg:flex lg:flex-col lg:gap-3.5">
            {bouton?.noeud && (
              <Carte as="div" className="px-3.5 py-3.5">
                {bouton.avant && <div className="mb-2.5">{bouton.avant}</div>}
                <div className="flex [&>*]:w-full">{bouton.noeud}</div>
                {bouton.note && <p className="mt-2 text-center text-second text-encre-2">{bouton.note}</p>}
              </Carte>
            )}
            <AQui d={d} onModifier={peutModifier ? () => setModifier("actuel") : null} />
            <AVerifier notes={d.aVerifier} />
          </aside>
        </div>
      </div>

      {bouton?.noeud && (
        <BarreActions
          className="flex-col items-stretch gap-1 min-[760px]:right-[calc(50%-380px)] min-[760px]:left-[calc(50%-380px)] lg:hidden"
          principal={
            <div className="flex flex-col items-stretch gap-1">
              {bouton.avant}
              {bouton.noeud}
              {bouton.note && <p className="text-center text-second text-encre-2">{bouton.note}</p>}
            </div>
          }
        />
      )}

      <PanneauTrou
        cible={trou}
        draftId={d.draftId}
        valeursFiche={d.valeursFiche}
        entreprise={d.entreprise.court}
        onFermer={() => setTrou(null)}
        connu={d.connu}
        onFait={(texte) => {
          setTrou(null);
          montrer(texte);
          enchainer.current = true;
          router.refresh();
        }}
      />

      <Panneau ouvert={confirmer} onFermer={() => setConfirmer(false)} verrouille={pending} titre="Envoyer l'e-mail ?" intro={`À ${d.destinataire.email ?? "?"}${d.envoiDirect?.de ? `, de ${d.envoiDirect.de}` : ""}. Il partira tout de suite.`}>
        <div className="flex flex-col gap-2">
          {confirmer && <ChoixRelance draftId={d.draftId} finEnquete={d.finEnqueteIso} onChoix={setRelance} />}
          <Bouton large icone={Send} onClick={envoyerDirect} enCours={pending}>
            Envoyer
          </Bouton>
          <Bouton large variante="secondaire" onClick={() => setConfirmer(false)} disabled={pending}>
            Pas maintenant
          </Bouton>
        </div>
      </Panneau>

      <Panneau
        ouvert={partie}
        onFermer={() => setPartie(false)}
        verrouille={pending}
        titre="Elle est partie ?"
        intro={`La lettre ${deNom(d.entreprise.court)}${d.destinataire.nom ? ` à ${d.destinataire.nom}` : ""}, par e-mail.`}
      >
        <div className="flex flex-col gap-2">
          {partie && <ChoixRelance draftId={d.draftId} finEnquete={d.finEnqueteIso} onChoix={setRelance} />}
          <Bouton large icone={Check} onClick={noterPartie} enCours={pending}>
            Oui, elle est partie
          </Bouton>
          <Bouton
            large
            variante="secondaire"
            disabled={pending}
            onClick={() => {
              oublierAttente();
              setPartie(false);
              // Pas encore partie : elle revient dans « Lettres à relire » (la trace « ouverte dans la messagerie » est retirée).
              void noterOuverteDansLaMessagerie(d.draftId, false).catch(() => undefined);
            }}
          >
            Pas encore
          </Bouton>
        </div>
      </Panneau>

      {d.signatureDouble && (
        <PanneauSignatureDouble
          ouvert={retirerSignature}
          draftId={d.draftId}
          empreinte={d.correction.empreinte}
          retire={d.signatureDouble.retire}
          texte={d.signatureDouble.texte}
          bloc={d.mail.signature}
          onFermer={() => setRetirerSignature(false)}
          onFait={() => {
            setRetirerSignature(false);
            montrer("Signature en double retirée du texte.");
            router.refresh();
          }}
        />
      )}

      <PanneauCarte
        carte={carteOuverte ? d.carte : null}
        lettreOuverte={d.draftId}
        poste={cartePoste || d.canal === "courrier" || d.deCarte.some((c) => ["raison_sociale", "adresse", "npa_localite", "localite"].includes(c.champ))}
        intro={`Une seule fois : les coordonnées qui signent les lettres ${deNom(d.entreprise.court)}. Elles se mettront dans cette lettre ; ceux qui la reçoivent ne voient jamais le nom de l'application.`}
        onFermer={() => {
          setCarteOuverte(false);
          setCartePoste(false);
        }}
        onEnregistree={(r) => {
          setCarteOuverte(false);
          // Ce que la carte a remis dans la lettre : les passages de l'entreprise qu'elle remplissait (l'enregistrement les reporte).
          const libelles = [...new Set(d.deCarte.map((c) => c.libelle))];
          // Ce que le bloc de signature porte vraiment (étape 9, N5 : jamais « e-mail » quand il ne l'a pas).
          const sous = phraseSousLaSignature(r.valeurs, d.carte?.signature ?? null, d.canal) ? ` ${phraseSousLaSignature(r.valeurs, d.carte?.signature ?? null, d.canal)}` : "";
          // Les lettres jamais modifiées que la carte ne touche pas (étape 10, N1) : celle-ci le dit à sa place ; les autres, en
          // une phrase.
          const attendIci = r.enAttente?.lettreOuverteEnAttente ? d.textesAttente[r.enAttente.lettreOuverteEnAttente] : null;
          const ensuite = [attendIci, r.enAttente?.phrase ?? null].filter(Boolean).join(" ");
          const plus = ensuite ? ` ${ensuite}` : "";
          if (!attendIci && r.reprisDansLaLettre && r.reprisDansLaLettre.length > 0) setRepris(`${reprisDe(d.entreprise.court, r.reprisDansLaLettre) ?? ""}${sous}${plus}`.trim());
          else if (!attendIci && r.reprisDansLaLettre === undefined && r.repris > 0 && libelles.length > 0) {
            setRepris(`${reprisDe(d.entreprise.court, libelles.map((l) => ({ libelle: l }) as Repris)) ?? ""}${sous}${plus}`.trim());
          } else montrer(`${texteCarteEnregistree(deNom(d.entreprise.court), null, r.valeurs, d.carte?.signature ?? null, d.canal)}${plus}`, ensuite ? { duree: 8000 } : undefined);
          router.refresh();
        }}
      />

      <PanneauDestinataire
        ouvert={modifier !== false}
        draftId={d.draftId}
        canal={d.canal}
        canalPropose={modifier === "courrier" || modifier === "email" ? modifier : null}
        brut={d.brut}
        onFermer={() => setModifier(false)}
        onFait={(texte, canal) => {
          setModifier(false);
          setRefusee(null);
          montrer(texte, { duree: 8000 });
          // La poste demande la rue de l'entreprise (N11) : sans elle, la carte s'ouvre sur « Pour les lettres par la poste ».
          if (canal === "courrier" && d.carte && !d.carte.valeurs.address.trim()) {
            setCartePoste(true);
            setCarteOuverte(true);
          }
          router.refresh();
        }}
      />

      <PanneauAppel
        ouvert={appel}
        draftId={d.draftId}
        qui={d.destinataire.nom ?? "le destinataire"}
        jour={todayZurich()}
        onFermer={() => {
          setAppel(false);
          oublierAttente();
        }}
        onFait={(texte) => {
          setAppel(false);
          oublierAttente();
          montrer(texte, { suivre: true });
          router.push(d.retour.href);
        }}
      />

      <Panneau ouvert={plus} onFermer={() => setPlus(false)} titre="La lettre">
        <div className="flex flex-col">
          {ouverte && !d.marquee && <OptionLien icone={PenLine} href={d.ancienHref} titre="L'éditeur complet" detail="Tous les textes, le destinataire, la réécriture" />}
          {/* Une lettre postée se réimprime comme elle est partie (le PDF du courrier la date du jour de la poste). Vu au
              navigateur, étape 15 : seul le Word était proposé. */}
          {d.envoi?.poste && (
            <OptionLien icone={Printer} href={`/api/courrier?lettres=${d.draftId}`} prefetch={false} target="_blank" rel="noreferrer" titre="Réimprimer la lettre (PDF)" detail={`Datée du ${d.envoi.le}, comme elle est partie`} />
          )}
          <OptionLien icone={FileDown} href={d.wordHref} prefetch={false} titre="Télécharger en Word" detail="La lettre telle qu'elle est enregistrée" />
        </div>
      </Panneau>
    </>
  );
}

/** « À qui » : le destinataire et la façon dont la lettre part (lue sur la lettre ; la changer viendra à l'étape 2). */
function AQui({ d, onModifier }: { d: Lettre; onModifier: (() => void) | null }) {
  const r = d.destinataire;
  const canal = d.canal ?? (r.email ? "email" : null);
  // Sans nom, l'adresse (ou le numéro) qui servira est le destinataire : jamais « Destinataire à trouver » quand elle est là.
  const contact = canal === "telephone" ? r.telephone : canal === "courrier" ? null : r.email;
  const sansNom = !r.nom && Boolean(contact);
  const comment =
    canal === "courrier"
      ? { icone: MapPin, texte: "Par la poste", detail: r.adresse.join(", ") || "Adresse à compléter" }
      : canal === "telephone"
        ? { icone: Phone, texte: "Par téléphone", detail: r.telephone ?? "Numéro à trouver" }
        : canal === "email"
          ? { icone: Mail, texte: "Par e-mail", detail: r.email ?? "Adresse e-mail à trouver" }
          : null;
  return (
    <Carte className="mx-3 mt-3 lg:mx-0 lg:mt-0">
      {/* Le titre et « Modifier » sur une ligne : le geste à droite, hors du titre (le titre reste « À qui » pour les lecteurs d'écran). */}
      <div className="flex items-center justify-between gap-3 px-[18px] pt-1.5">
        <h2 className="text-titre-carte font-bold">À qui</h2>
        {onModifier && (
          <button type="button" onClick={onModifier} className="inline-flex min-h-12 items-center text-[15px] font-bold text-action-texte hover:underline">
            Modifier
          </button>
        )}
      </div>
      <div className="flex items-start gap-3.5 px-[18px] py-2.5">
        <Building2 aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
        <div className="min-w-0 text-courant [overflow-wrap:anywhere]">
          <p className="font-semibold">{r.nom ?? contact ?? "Destinataire à trouver"}</p>
          {r.role && <p className="text-second text-encre-2">{r.role}</p>}
        </div>
      </div>
      {comment && (
        <div className="flex items-start gap-3.5 border-t border-filet px-[18px] py-2.5">
          <comment.icone aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
          <div className="min-w-0 text-courant [overflow-wrap:anywhere]">
            <p className="font-semibold">{comment.texte}</p>
            <p className="text-second text-encre-2">
              {sansNom ? (canal === "email" ? "À l'adresse ci-dessus" : "Au numéro ci-dessus") : comment.detail}
              {canal === "email" && (d.envoiDirect ? " · part depuis l'application" : " · part par votre messagerie")}
            </p>
          </div>
        </div>
      )}
    </Carte>
  );
}

function AVerifier({ notes: brutes }: { notes: string[] }) {
  // Trois notes au plus, sans répétition ; le reste replié (D3).
  const notes = notesUniques(brutes);
  // S'il ne reste rien de vrai, pas de bloc (étape 9, N2).
  if (notes.length === 0) return null;
  const premieres = notes.slice(0, 3);
  const autres = notes.slice(3);
  const total = notes.length;
  return (
    <details className="group/repli mx-3 mt-3 rounded-carte bg-carte shadow-carte lg:mx-0 lg:mt-0">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-carte px-[18px] py-3 text-titre-carte font-bold hover:bg-carte-2/60 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">{`À vérifier (${total})`}</span>
        <ChevronDown aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2 transition-transform group-open/repli:rotate-180 motion-reduce:transition-none" />
      </summary>
      {notes.length > 0 && <p className="px-[18px] text-second text-encre-2">Notes de l&apos;analyse, pour vous : elles ne partent pas.</p>}
      <ul className="list-disc px-[18px] pt-1.5 pb-2 pl-9 text-second leading-normal text-encre-2 marker:text-encre-3">
        {premieres.map((n, i) => (
          <li key={i} className="mb-1">
            {n}
          </li>
        ))}
      </ul>
      {autres.length > 0 && (
        <details className="px-[18px] pb-3">
          <summary className="inline-flex min-h-12 cursor-pointer list-none items-center text-[15px] font-bold text-action-texte hover:underline [&::-webkit-details-marker]:hidden">
            {autres.length > 1 ? `Voir les ${autres.length} autres` : "Voir l'autre"}
          </summary>
          <ul className="list-disc pl-[18px] text-second leading-normal text-encre-2 marker:text-encre-3">
            {autres.map((n, i) => (
              <li key={i} className="mb-1">
                {n}
              </li>
            ))}
          </ul>
        </details>
      )}
      {autres.length === 0 && <div className="pb-1.5" />}
    </details>
  );
}

// La feuille de la lettre : le fond de carte, un filet ; la lettre se lit comme du texte, jamais dans un champ.
const PAPIER = "mx-3 rounded-[10px] border border-filet bg-carte px-5 py-5 text-courant leading-[1.75] text-encre shadow-carte lg:mx-0 lg:px-12 lg:py-11";

/** Les passages de l'entreprise (ordres de draft_holes) : ils se montrent autrement que ceux du chantier. */
export const CarteCtx = createContext<ReadonlySet<number>>(new Set());

const TROU_CHANTIER = "bg-presse-fond text-presse shadow-[inset_0_-2px_0_var(--presse-point)] hover:bg-presse-filet";
const TROU_ENTREPRISE = "bg-carte-2 text-encre shadow-[inset_0_-2px_0_var(--filet-fort)] hover:bg-filet";

/**
 * Les morceaux d'un bloc : du texte, et des passages à compléter qui s'ouvrent au toucher. Le passage reste dans le fil de la
 * phrase (un élément en ligne, jamais un bloc : un <button> se met en bloc dans la ligne et casse la phrase) ; sa cible est
 * agrandie par un remplissage vertical qui ne pousse pas les lignes voisines.
 */
function Morceaux({ morceaux, champ, trous, onTrou }: { morceaux: Morceau[]; champ: TrouChamp; trous: Trou[]; onTrou: (t: Trou) => void }) {
  const deCarte = useContext(CarteCtx);
  return (
    <>
      {morceaux.map((m, i) => {
        if (m.sorte === "texte") return <span key={i}>{m.texte}</span>;
        const t = trous.find((x) => x.champ === champ && x.rang === m.rang && x.jeton === m.jeton);
        const classe = cn("rounded-md px-1 py-1 font-semibold box-decoration-clone", t && deCarte.has(t.ordre) ? TROU_ENTREPRISE : TROU_CHANTIER);
        return t ? (
          <span
            key={i}
            role="button"
            tabIndex={0}
            onClick={() => onTrou(t)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onTrou(t);
              }
            }}
            className={cn(classe, "cursor-pointer focus-visible:outline-3 focus-visible:outline-focus")}
          >
            {m.jeton}
          </span>
        ) : (
          <span key={i} className={classe}>
            {m.jeton}
          </span>
        );
      })}
    </>
  );
}

/** Les jetons que la base a trouvés dans un champ, dans l'ordre de leurs rangs (draft_holes). */
function jetonsBase(trous: readonly Trou[], champ: TrouChamp): string[] {
  return trous
    .filter((t) => t.champ === champ && t.indice === null)
    .sort((a, b) => a.rang - b.rang)
    .map((t) => t.jeton);
}

export function Paragraphes({ texte, complet = texte, champ, trous, onTrou }: { texte: string; complet?: string; champ: TrouChamp; trous: Trou[]; onTrou: (t: Trou) => void }) {
  return (
    <>
      {paragraphesEnMorceaux(complet, texte, jetonsBase(trous, champ)).map((morceaux, i) => (
        <p key={i} className="mb-3.5 whitespace-pre-line last:mb-0">
          <Morceaux morceaux={morceaux} champ={champ} trous={trous} onTrou={onTrou} />
        </p>
      ))}
    </>
  );
}

/** L'e-mail tel qu'il partira : destinataire, objet, texte, puis la signature que l'e-mail ajoute. */
function PapierEmail({ d, onTrou }: { d: Lettre; onTrou: (t: Trou) => void }) {
  return (
    <div className={PAPIER}>
      <div className="mb-4 border-b border-filet pb-3 text-second leading-normal text-encre-2">
        <p>
          {"À : "}
          <b className="font-semibold text-encre">{d.destinataire.email ?? "(adresse à trouver)"}</b>
        </p>
        <p>
          {"Objet : "}
          <b className="font-semibold text-encre">
            <Morceaux morceaux={decouper(d.mail.objet, jetonsBase(d.trous, "email_subject"))} champ="email_subject" trous={d.trous} onTrou={onTrou} />
          </b>
        </p>
      </div>
      <Paragraphes texte={d.mail.corps} champ="email_body" trous={d.trous} onTrou={onTrou} />
      {d.mail.signature.trim() && <p className="mt-3.5 whitespace-pre-line">{d.mail.signature}</p>}
    </div>
  );
}

/** La lettre postale comme le PDF la met en page : en-tête, destinataire, lieu et date, objet, paragraphes, signature. */
function PapierPostal({ d, onTrou }: { d: Lettre; onTrou: (t: Trou) => void }) {
  const p = d.postale;
  const lignes = p.lettre.replace(/\r\n?/g, "\n").split("\n");
  const objet = lignes.find((l) => /^\s*objet\s*:/i.test(l))?.trim() ?? null;
  const corps = objet ? p.lettre.replace(objet, "") : p.lettre;
  return (
    <div className={PAPIER}>
      <div className="text-second leading-snug text-encre-2">
        <p className="text-courant font-bold text-encre">{p.entete.nom}</p>
        {p.entete.lignes.map((l, i) => (
          <p key={i}>{l}</p>
        ))}
      </div>
      <div className="mt-5 ml-[34%] text-second leading-snug">
        {p.destinataire.length > 0 ? p.destinataire.map((l, i) => <p key={i}>{l}</p>) : <p className="text-encre-2">(destinataire à compléter)</p>}
      </div>
      <p className="mt-4 ml-[34%] text-second">{p.lieuDate}</p>
      {objet && (
        <p className="mt-5 mb-3 font-bold">
          <Morceaux morceaux={decouperBloc(p.lettre, objet, 0, jetonsBase(d.trous, "cover_letter")).morceaux} champ="cover_letter" trous={d.trous} onTrou={onTrou} />
        </p>
      )}
      <Paragraphes complet={p.lettre} texte={corps} champ="cover_letter" trous={d.trous} onTrou={onTrou} />
      {p.signature.length > 0 && (
        <div className="mt-6">
          {p.signature.map((l, i) => (
            <p key={i}>{l}</p>
          ))}
        </div>
      )}
    </div>
  );
}


/**
 * Par téléphone (G7, décision du patron) : l'aide-mémoire écrit avec la lettre (aideMemoireDe : trois points, la question à
 * poser), « Appeler le … » juste dessous (la barre du bas, ou la colonne de droite sur ordinateur), puis le chantier en bref ; la lettre est repliée sous « Si la personne demande un écrit », et passer à l'e-mail ou à
 * la poste reste à un appui. Une lettre écrite avant l'aide-mémoire garde la lettre à lire, comme avant.
 */
function PourLAppel({ d, onTrou, onChanger }: { d: Lettre; onTrou: (t: Trou) => void; onChanger: (canal: "email" | "courrier") => void }) {
  const a = d.aideMemoire;
  const chantier = (
    // Sans aide-mémoire, la carte suit directement le titre « Pour l'appel », comme avant (pas d'écart en plus).
    <Carte titre="Le chantier en bref" className={cn("mx-3 lg:mx-0", a && "mt-3")}>
      <ul className="list-disc px-[18px] pb-3 pl-9 text-courant leading-normal">
        <li>{d.objet}</li>
        <li>{[d.lieu, d.canton].filter(Boolean).join(", ")}</li>
        {d.finEnquete && <li>{`Fin de l'enquête le ${d.finEnquete}`}</li>}
      </ul>
    </Carte>
  );
  if (!a) {
    return (
      <>
        {chantier}
        <h2 className="flex min-h-12 items-end px-6 pb-1 text-second font-bold text-encre-2 lg:px-1">Ce que vous direz, d&apos;après la lettre</h2>
        <div className={PAPIER}>
          <Paragraphes texte={d.mail.corps} champ="email_body" trous={d.trous} onTrou={onTrou} />
        </div>
      </>
    );
  }
  return (
    <>
      <Carte titre="Ce que vous direz" className="mx-3 lg:mx-0">
        <ul className="flex flex-col gap-2 px-[18px] pb-3">
          {a.points.map((p, i) => (
            <li key={i} className="flex items-start gap-3 text-[17px] leading-snug">
              <span aria-hidden className="mt-2 size-2 shrink-0 rounded-full bg-action" />
              <span>{p}</span>
            </li>
          ))}
        </ul>
        {a.question && (
          <p className="mx-3.5 mb-3.5 rounded-tuile bg-action-douce px-4 py-3 text-[17px] leading-snug text-action-texte">
            <b className="font-bold">À demander : </b>
            {a.question}
          </p>
        )}
      </Carte>
      {chantier}
      <details className="group/ecrit mt-3">
        <summary className="mx-3 flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-carte px-3 py-2 hover:bg-carte-2/60 lg:mx-0 [&::-webkit-details-marker]:hidden">
          <FileDown aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
          <span className="min-w-0 flex-1 text-courant">
            <b className="font-bold">Si la personne demande un écrit</b>
            <span className="block text-second text-encre-2">La lettre est prête : envoyez-la par e-mail ou par la poste</span>
          </span>
          <ChevronDown aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2 transition-transform group-open/ecrit:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="flex flex-wrap gap-2 px-3 pt-1 pb-3 lg:px-0">
          <Bouton variante="secondaire" taille="compacte" icone={Mail} onClick={() => onChanger("email")}>
            Par e-mail
          </Bouton>
          <Bouton variante="secondaire" taille="compacte" icone={MapPin} onClick={() => onChanger("courrier")}>
            Par la poste
          </Bouton>
        </div>
        <div className={PAPIER}>
          <Paragraphes texte={d.mail.corps} champ="email_body" trous={d.trous} onTrou={onTrou} />
        </div>
      </details>
    </>
  );
}

/**
 * Une relance réservée dont l'envoi n'est pas confirmé (relancerLettre) : dans les cinq premières minutes, « Envoi en cours… »
 * sans geste ; ensuite, « La relance : est-elle partie ? » avec « Oui, elle est partie » ({ confirmer } : rien ne part) et
 * « Renvoyer » ({ renvoyer } : elle repart, sur ce geste confirmé seulement).
 */
function RelanceEnSuspens({ d }: { d: Lettre }) {
  const router = useRouter();
  const montrer = useMessage();
  const s = d.relanceSuspens!;
  const [renvoi, setRenvoi] = useState(false);
  const [pending, startTransition] = useTransition();

  function geste(g: { confirmer: string } | { renvoyer: string }, apres: string) {
    startTransition(async () => {
      let r;
      try {
        r = await relancerLettre(d.draftId, g);
      } catch {
        r = { error: "La réponse n'est pas arrivée : regardez dans « Envoyés » de votre messagerie avant de renvoyer." };
      }
      setRenvoi(false);
      if (r && "error" in r && r.error) {
        montrer(r.error, { duree: 8000 });
        router.refresh();
        return;
      }
      montrer((r && "message" in r && r.message) || apres);
      router.refresh();
    });
  }

  if (s.etat === "en_cours") {
    return (
      <p role="status" className="mx-3 mt-3 flex items-center gap-2.5 rounded-tuile bg-carte-2 px-4 py-3 text-courant font-semibold lg:mx-0">
        <Send aria-hidden className="size-5 shrink-0" />
        La relance : envoi en cours…
      </p>
    );
  }
  return (
    <Carte titre="La relance : est-elle partie ?" className="mx-3 mt-3 lg:mx-0">
      <p className="px-[18px] text-second text-encre-2">Son envoi n&apos;a pas été confirmé. Regardez dans « Envoyés » de votre messagerie avant de la renvoyer.</p>
      <div className="flex flex-col gap-2 px-3.5 pt-2.5 pb-3.5">
        <Bouton icone={Check} onClick={() => geste({ confirmer: s.id }, "Relance notée partie.")} enCours={pending && !renvoi}>
          Oui, elle est partie
        </Bouton>
        <Bouton variante="secondaire" icone={Send} disabled={pending} onClick={() => setRenvoi(true)}>
          Renvoyer
        </Bouton>
      </div>
      <Panneau ouvert={renvoi} onFermer={() => setRenvoi(false)} verrouille={pending} titre="Renvoyer la relance ?" intro="Elle repartira tout de suite. Si elle est déjà dans « Envoyés », elle arriverait deux fois.">
        <div className="flex flex-col gap-2">
          <Bouton large icone={Send} onClick={() => geste({ renvoyer: s.id }, "Relance renvoyée.")} enCours={pending}>
            Renvoyer
          </Bouton>
          <Bouton large variante="secondaire" disabled={pending} onClick={() => setRenvoi(false)}>
            Pas maintenant
          </Bouton>
        </div>
      </Panneau>
    </Carte>
  );
}

/**
 * « Retirer la signature en double » (étape 9, N1) : ce qui sera retiré du texte de l'e-mail (les lignes qui reprennent le
 * début du bloc de signature), le bloc qui reste dessous, puis, sur confirmation, l'enregistrement du texte corrigé comme
 * « Corriger le texte » (saveDraft, l'état relu, seul le texte de l'e-mail). Rien ne part.
 */
function PanneauSignatureDouble({
  ouvert,
  draftId,
  empreinte,
  retire,
  texte,
  bloc,
  onFermer,
  onFait,
}: {
  ouvert: boolean;
  draftId: string;
  empreinte: string;
  retire: string;
  texte: string;
  bloc: string;
  onFermer: () => void;
  onFait: () => void;
}) {
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function confirmer() {
    setErreur(null);
    startTransition(async () => {
      let r;
      try {
        const lu = await lireEtatDeLaLettre(draftId);
        if ("error" in lu) {
          setErreur(lu.error);
          return;
        }
        // La lettre a changé depuis l'ouverture de la page : rien n'est écrit.
        if (lu.empreinte !== empreinte) {
          setErreur(LETTRE_CHANGEE);
          return;
        }
        const form = new FormData();
        form.set("statut_lu", lu.statut);
        form.set("envoye_le", lu.envoyeLe ?? "");
        form.set("contenu_lu", lu.empreinte ?? "");
        form.set("intent", "save");
        form.set("email_body", texte);
        r = await saveDraft(draftId, null, form);
      } catch {
        r = { error: "Pas de réseau : rien n'a été retiré. Réessayez." };
      }
      if (r?.error) {
        setErreur(r.error);
        return;
      }
      onFait();
    });
  }

  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} verrouille={pending} titre="Retirer la signature en double" intro="Ceci sera retiré de la fin du texte de l'e-mail :">
      <div className="flex flex-col gap-3">
        <p className="rounded-[10px] border border-presse-filet bg-presse-fond px-4 py-3 text-courant whitespace-pre-line text-presse line-through decoration-2">{retire}</p>
        <div>
          <p className="px-1 text-second font-semibold text-encre-2">Le bloc de signature reste sous l&apos;e-mail :</p>
          <p className="mt-1 rounded-[10px] border border-filet px-4 py-3 text-courant whitespace-pre-line">{bloc}</p>
        </div>
        {erreur && (
          <div role="alert" className="text-second font-semibold text-erreur">
            <p>{erreur}</p>
            {/changé entre-temps|rechargez/i.test(erreur) && (
              <button
                type="button"
                onClick={() => {
                  onFermer();
                  router.refresh();
                }}
                className="inline-flex min-h-12 items-center underline underline-offset-4"
              >
                Recharger la lettre
              </button>
            )}
          </div>
        )}
        <Bouton large icone={Check} onClick={confirmer} enCours={pending}>
          Retirer du texte
        </Bouton>
        <Bouton large variante="secondaire" disabled={pending} onClick={onFermer}>
          Pas maintenant
        </Bouton>
      </div>
    </Panneau>
  );
}

/**
 * La relance proposée d'une lettre partie (étape 9, N6) : elle se lit, se corrige (saveFollowUp : objet, texte, destinataire)
 * et part d'ici. Envoi réglé pour l'entreprise : « Envoyer la relance », confirmé (à qui, de quelle adresse), par
 * relancerLettre (réservée avant l'e-mail : jamais deux fois). Sinon : la messagerie, puis « Oui, elle est partie »
 * (markFollowUpSent). Une lettre partie par la poste ou par téléphone ne se relance pas par e-mail : la raison est dite.
 */
function Relance({ d }: { d: Lettre }) {
  const r = d.relance!;
  const router = useRouter();
  const montrer = useMessage();
  const [corriger, setCorriger] = useState(false);
  const [objet, setObjet] = useState(r.objet);
  const [texte, setTexte] = useState(r.texte);
  const [confirmer, setConfirmer] = useState(false);
  const [partie, setPartie] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const refusee = r.parEmail && !r.direct && !r.lienMessagerie;

  function enregistrer() {
    const form = new FormData();
    form.set("subject", objet);
    form.set("body", texte);
    form.set("recipient_email", r.destinataire ?? "");
    setErreur(null);
    startTransition(async () => {
      let res;
      try {
        res = await saveFollowUp(r.id, null, form);
      } catch {
        res = { error: "Pas de réseau : rien n'a été enregistré. Réessayez." };
      }
      if (res?.error) return setErreur(res.error);
      setCorriger(false);
      montrer("Relance corrigée.");
      router.refresh();
    });
  }

  function envoyer() {
    startTransition(async () => {
      let res;
      try {
        res = await relancerLettre(d.draftId, { envoyer: r.id });
      } catch {
        res = { error: "La réponse n'est pas arrivée : regardez dans « Envoyés » de votre messagerie avant de renvoyer." };
      }
      setConfirmer(false);
      const e = res && "error" in res ? res.error : undefined;
      montrer(e ?? ((res && "message" in res && res.message) || "La relance est partie."), e ? { duree: 8000 } : undefined);
      router.refresh();
    });
  }

  function noterPartie() {
    startTransition(async () => {
      let res;
      try {
        res = await markFollowUpSent(r.id);
      } catch {
        res = { error: "Pas de réseau : rien n'a été noté. Réessayez." };
      }
      setPartie(false);
      montrer(res?.error ?? "Relance notée partie.", res?.error ? { duree: 8000 } : undefined);
      router.refresh();
    });
  }

  return (
    <Carte titre="La relance proposée" className="mx-3 mt-3 lg:mx-0">
      <p className="px-[18px] text-second text-encre-2">{[r.le ? `Prévue le ${r.le}` : null, r.destinataire ? `À ${r.destinataire}` : null].filter(Boolean).join(" · ")}</p>
      {corriger ? (
        <div className="flex flex-col gap-3 px-3.5 pt-2.5 pb-3.5">
          <div className="flex flex-col gap-1">
            <label htmlFor="relance-objet" className="px-1 text-second font-semibold text-encre-2">
              Objet
            </label>
            <input id="relance-objet" value={objet} onChange={(e) => setObjet(e.target.value)} className={cn(CHAMP_TEXTE, "min-h-13 py-2")} />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="relance-texte" className="px-1 text-second font-semibold text-encre-2">
              Texte
            </label>
            <textarea id="relance-texte" value={texte} rows={lignesPour(texte)} onChange={(e) => setTexte(e.target.value)} className={cn(CHAMP_TEXTE, "[field-sizing:content]")} />
          </div>
          {erreur && (
            <p role="alert" className="text-second font-semibold text-erreur">
              {erreur}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Bouton icone={Check} onClick={enregistrer} enCours={pending}>
              Enregistrer la relance
            </Bouton>
            <Bouton variante="discret" disabled={pending} onClick={() => setCorriger(false)}>
              Annuler
            </Bouton>
          </div>
        </div>
      ) : (
        <>
          <div className="mx-3.5 mt-2 mb-1 rounded-[10px] border border-filet px-4 py-3 text-courant leading-relaxed">
            <p className="text-second text-encre-2">
              {"Objet : "}
              <b className="font-semibold text-encre">{r.objet}</b>
            </p>
            <p className="mt-2 whitespace-pre-line">{r.texte}</p>
            <p className="mt-2 text-second text-encre-2">La signature de l&apos;entreprise s&apos;ajoute dessous.</p>
          </div>
          <div className="px-[18px]">
            <button type="button" onClick={() => setCorriger(true)} className="inline-flex min-h-12 items-center gap-2 text-courant font-bold text-action-texte hover:underline">
              <PenLine aria-hidden className="size-[18px]" />
              Corriger le texte
            </button>
          </div>
          <div className="flex flex-col gap-1 px-3.5 pb-3.5">
            {!r.parEmail ? (
              <p className="rounded-tuile bg-carte-2 px-4 py-3 text-courant">{r.raison}</p>
            ) : refusee ? (
              <p className="rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">
                Il reste un passage entre crochets dans la relance : corrigez son texte avant de l&apos;envoyer.
              </p>
            ) : r.direct ? (
              <Bouton large icone={Send} onClick={() => setConfirmer(true)}>
                Envoyer la relance
              </Bouton>
            ) : r.lienMessagerie ? (
              <>
                <a
                  href={r.lienMessagerie.href}
                  onClick={() => {
                    if (r.lienMessagerie?.copyText) void navigator.clipboard?.writeText(r.lienMessagerie.copyText).catch(() => undefined);
                    window.setTimeout(() => setPartie(true), 1500);
                  }}
                  className={boutonClass({ large: true })}
                >
                  <Mail aria-hidden />
                  Envoyer la relance
                </a>
                <p className="text-center text-second text-encre-2">S&apos;ouvre dans votre messagerie : vous l&apos;envoyez de là.</p>
              </>
            ) : null}
          </div>
        </>
      )}
      <Panneau ouvert={confirmer} onFermer={() => setConfirmer(false)} verrouille={pending} titre="Envoyer la relance ?" intro={`À ${r.destinataire ?? "?"}${r.direct?.de ? `, de ${r.direct.de}` : ""}. Elle partira tout de suite.`}>
        <div className="flex flex-col gap-2">
          <Bouton large icone={Send} onClick={envoyer} enCours={pending}>
            Envoyer
          </Bouton>
          <Bouton large variante="secondaire" onClick={() => setConfirmer(false)} disabled={pending}>
            Pas maintenant
          </Bouton>
        </div>
      </Panneau>
      <Panneau ouvert={partie} onFermer={() => setPartie(false)} verrouille={pending} titre="La relance est partie ?" intro="Ouverte dans votre messagerie : dites-le une fois envoyée.">
        <div className="flex flex-col gap-2">
          <Bouton large icone={Check} onClick={noterPartie} enCours={pending}>
            Oui, elle est partie
          </Bouton>
          <Bouton large variante="secondaire" disabled={pending} onClick={() => setPartie(false)}>
            Pas encore
          </Bouton>
        </div>
      </Panneau>
    </Carte>
  );
}

const CHAMP_TEXTE =
  "w-full rounded-[14px] border-[1.5px] border-filet-fort bg-carte px-3.5 py-3 text-[17px] leading-relaxed text-encre placeholder:text-encre-3 focus:border-action focus:outline-none";

/** Assez de lignes pour lire le texte entier sans défiler dans le champ (le champ grandit aussi de lui-même où c'est possible). */
const lignesPour = (t: string) => Math.min(28, Math.max(5, t.split("\n").length + Math.ceil(t.length / 46)));

/**
 * « Corriger le texte » (G1) : sur place, dans la lettre, l'objet et le texte de l'e-mail (la lettre à imprimer repliée
 * dessous), ou la lettre postale, ou ce qui se dit au téléphone. Enregistré par l'action de l'ancien éditeur (saveDraft), avec
 * l'état relu à l'ouverture de la correction (lireEtatDeLaLettre) : une lettre changée ailleurs n'est jamais écrasée ; le texte saisi se
 * copie alors avant de recharger. Rien ne part : seul le texte enregistré change.
 */
function CorrigerTexte({ d, onFermer, onFait }: { d: Lettre; onFermer: () => void; onFait: (texte: string) => void }) {
  const router = useRouter();
  const c = d.correction;
  const parEmail = d.canal === "email" || d.canal === null;
  const [objet, setObjet] = useState(c.objet);
  const [corps, setCorps] = useState(c.corps);
  const [lettre, setLettre] = useState(c.lettre);
  const [erreur, setErreur] = useState<string | null>(null);
  const [changee, setChangee] = useState(false);
  const [copie, setCopie] = useState(false);
  const [pending, startTransition] = useTransition();
  // L'état de la lettre relu à l'ouverture de la correction (lireEtatDeLaLettre), renvoyé tel quel à l'enregistrement. S'il ne
  // porte pas l'empreinte de la lettre affichée, elle a changé depuis l'ouverture de la page : on le dit avant toute saisie.
  const [lu, setLu] = useState<EtatLu | null>(null);
  // L'empreinte de la lettre au moment où la correction s'ouvre, figée : une page relue entre-temps (la carte reportée dans la
  // lettre) change c.empreinte, et le texte tapé avant ne doit jamais remettre l'ancien (étape 7, relecteur).
  const [empreinteOuverture] = useState(c.empreinte);
  const changeeEntreTemps = c.empreinte !== empreinteOuverture;
  useEffect(() => {
    let actif = true;
    lireEtatDeLaLettre(d.draftId)
      .then((r) => {
        if (!actif) return;
        if ("error" in r) setErreur(r.error);
        else if (r.empreinte !== empreinteOuverture) {
          setErreur(LETTRE_CHANGEE);
          setChangee(true);
        } else setLu(r);
      })
      .catch(() => {
        if (actif) setErreur("Pas de réseau : la lettre n'a pas pu être relue. Réessayez.");
      });
    return () => {
      actif = false;
    };
  }, [d.draftId, empreinteOuverture]);

  const champs: { cle: "email_subject" | "email_body" | "cover_letter"; avant: string; apres: string }[] = [
    { cle: "email_subject", avant: c.objet, apres: objet },
    { cle: "email_body", avant: c.corps, apres: corps },
    { cle: "cover_letter", avant: c.lettre, apres: lettre },
  ];

  function enregistrer() {
    const changes = champs.filter((x) => x.apres.trim() !== x.avant.trim());
    if (changes.length === 0) {
      onFermer();
      return;
    }
    if (!lu || changeeEntreTemps) return;
    // L'état lu et les seuls textes corrigés : sans statut ni destinataire, ils ne changent pas (saveDraft, intent « save »).
    const form = new FormData();
    form.set("statut_lu", lu.statut);
    form.set("envoye_le", lu.envoyeLe ?? "");
    form.set("contenu_lu", lu.empreinte ?? "");
    form.set("intent", "save");
    for (const x of changes) form.set(x.cle, x.apres);
    setErreur(null);
    startTransition(async () => {
      let r;
      try {
        r = await saveDraft(d.draftId, null, form);
      } catch {
        r = { error: "Pas de réseau : rien n'a été enregistré. Réessayez." };
      }
      if (r?.error) {
        setErreur(r.error);
        setChangee(/chang[ée]e? entre-temps|rechargez/i.test(r.error));
        return;
      }
      if (r?.lu) setLu(r.lu);
      onFait(r?.message === "Enregistré." || !r?.message ? "Texte corrigé." : r.message);
    });
  }

  async function copier() {
    const texte = parEmail ? [objet && `Objet : ${objet}`, corps, lettre.trim() !== c.lettre.trim() ? `\n${lettre}` : ""].filter(Boolean).join("\n\n") : d.canal === "courrier" ? lettre : corps;
    try {
      await navigator.clipboard.writeText(texte);
      setCopie(true);
    } catch {
      setErreur("La copie n'a pas marché : sélectionnez le texte dans le champ, puis copiez-le.");
    }
  }

  const zone = (id: string, label: string, valeur: string, set: (v: string) => void) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="px-1 text-second font-semibold text-encre-2">
        {label}
      </label>
      <textarea id={id} value={valeur} rows={lignesPour(valeur)} onChange={(e) => set(e.target.value)} className={cn(CHAMP_TEXTE, "[field-sizing:content]")} />
    </div>
  );

  return (
    <div className="mx-3 flex flex-col gap-3 rounded-[10px] border border-filet bg-carte px-4 py-4 shadow-carte lg:mx-0 lg:px-8 lg:py-7">
      <p className="text-second text-encre-2">Corrigez directement : les passages entre crochets restent à compléter. Rien ne part en enregistrant.</p>
      {parEmail ? (
        <>
          <div className="flex flex-col gap-1">
            <label htmlFor="corriger-objet" className="px-1 text-second font-semibold text-encre-2">
              Objet de l&apos;e-mail
            </label>
            <input id="corriger-objet" value={objet} onChange={(e) => setObjet(e.target.value)} className={cn(CHAMP_TEXTE, "min-h-13 py-2")} />
          </div>
          {zone("corriger-corps", "Texte de l'e-mail", corps, setCorps)}
          {c.lettre.trim() && (
            <details className="group/cw">
              <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-1 text-courant font-bold hover:underline [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1">Si vous l&apos;imprimez aussi : la lettre en Word</span>
                <ChevronDown aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2 transition-transform group-open/cw:rotate-180 motion-reduce:transition-none" />
              </summary>
              <div className="pt-1">{zone("corriger-lettre", "La lettre à imprimer", lettre, setLettre)}</div>
            </details>
          )}
        </>
      ) : d.canal === "courrier" ? (
        zone("corriger-lettre", "La lettre", lettre, setLettre)
      ) : (
        zone("corriger-corps", "Ce que vous direz", corps, setCorps)
      )}
      {(erreur || changeeEntreTemps) && (
        <div role="alert" className="rounded-tuile bg-presse-fond px-4 py-3 text-courant text-presse">
          <p className="font-semibold">{changee || changeeEntreTemps ? "La lettre a changé entre-temps (complétée par la carte, ou corrigée ailleurs)." : erreur}</p>
          {(changee || changeeEntreTemps) && (
            <>
              <p className="mt-1 text-second">Copiez votre texte avant de recharger : vous pourrez le recoller dans la lettre à jour.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Bouton taille="compacte" variante="secondaire" icone={copie ? Check : Copy} onClick={copier}>
                  {copie ? "Texte copié" : "Copier mon texte"}
                </Bouton>
                <Bouton
                  taille="compacte"
                  icone={RotateCw}
                  onClick={() => {
                    onFermer();
                    router.refresh();
                  }}
                >
                  Recharger la lettre
                </Bouton>
              </div>
            </>
          )}
        </div>
      )}
      {!changee && !changeeEntreTemps && (
        <div className="flex flex-wrap items-center gap-2">
          <Bouton icone={Check} onClick={enregistrer} enCours={pending} disabled={!lu}>
            Enregistrer le texte
          </Bouton>
          <Bouton variante="discret" disabled={pending} onClick={onFermer}>
            Annuler
          </Bouton>
        </div>
      )}
    </div>
  );
}

// Un passage sans libellé que la base rattache à ce que l'on sait de l'entreprise : nommé par ce qu'il demande.
const NOMS_FICHE = {
  signataire: "le signataire",
  telephone: "le téléphone",
  email: "l'e-mail de l'entreprise",
  localite: "la localité",
  signature: "la signature",
  raison_sociale: "la raison sociale",
  adresse: "l'adresse de l'entreprise",
  npa_localite: "le numéro postal et la localité",
  fonction: "la fonction du signataire",
} as const;

/** Le nom d'un passage à compléter, dit simplement (« la localité », « l'effectif engagé »). */
function nomPassage(t: Trou): string {
  if (t.libelle?.trim()) return nomDuTrou(t);
  return t.champ_fiche ? NOMS_FICHE[t.champ_fiche] : "ce qui manque";
}

/** Compléter un passage sur place : son nom, sa phrase, une réponse (préremplie par la fiche quand on la connaît). */
export function PanneauTrou({
  cible,
  draftId,
  valeursFiche,
  entreprise,
  connu,
  onFermer,
  onFait,
}: {
  cible: Trou | null;
  draftId: string;
  valeursFiche: Lettre["valeursFiche"];
  entreprise: string;
  connu: Connu;
  onFermer: () => void;
  onFait: (texte: string) => void;
}) {
  const [valeur, setValeur] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [pour, setPour] = useState<Trou | null>(null);
  // Un nouveau passage ouvert : la réponse repart de la valeur de la fiche (ou de rien).
  // Un passage qui demande plusieurs choses (« localité de base, années d'activité ») : ce que la carte sait se préremplit (G2).
  const multiple = cible && cible.champ_fiche !== "signature" ? preremplirPassage(cible.libelle, connu) : null;
  if (cible !== pour) {
    setPour(cible);
    setValeur(cible ? (multiple?.valeur ?? valeurDeFiche(cible, valeursFiche) ?? "") : "");
    setErreur(null);
  }
  const signature = cible?.champ_fiche === "signature";
  const prerempli = cible && cible.champ_fiche && !signature && !multiple ? valeurDeFiche(cible, valeursFiche) : null;

  function ecrire(retirer: boolean) {
    if (!cible) return;
    const reponse = valeur.trim();
    if (!retirer && !reponse) {
      setErreur("Écrivez la réponse.");
      return;
    }
    startTransition(async () => {
      let r;
      try {
        r = await fillHole(draftId, { champ: cible.champ, indice: cible.indice, rang: cible.rang, jeton: cible.jeton }, retirer ? "" : reponse, retirer || undefined);
      } catch {
        r = { error: "Pas de réseau : rien n'a été écrit. Réessayez." };
      }
      if (r.error) {
        setErreur(r.error);
        return;
      }
      // Ce qui reste se dit quand la lettre relue arrive, d'après la base (draft_readiness) : jamais d'après un compte fait ici.
      onFait(retirer ? "Passage retiré de la lettre." : "Mis dans la lettre.");
    });
  }

  return (
    <Panneau
      ouvert={cible !== null}
      onFermer={onFermer}
      verrouille={pending}
      titre="À compléter"
      intro={
        cible ? (
          <>
            {"Dans la lettre : « "}
            {cible.contexte.trim() ? `${finAuMot(cible.contexte, 90)} ` : ""}
            <b className="font-bold text-encre">{nomPassage(cible)}</b>
            {" »."}
          </>
        ) : undefined
      }
    >
      {cible && (
        <div className="flex flex-col gap-3">
          {signature ? (
            <p className="text-courant text-encre-2">L&apos;e-mail et la lettre ajoutent déjà la signature de {entreprise} : ce passage peut être retiré.</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="reponse-trou" className="px-1 text-second font-semibold text-encre-2">
                {nomPassage(cible).charAt(0).toUpperCase() + nomPassage(cible).slice(1)}
              </label>
              <input
                id="reponse-trou"
                data-autofocus
                value={valeur}
                enterKeyHint="done"
                onChange={(e) => setValeur(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    ecrire(false);
                  }
                }}
                className="min-h-13 rounded-[14px] border-[1.5px] border-filet-fort bg-carte px-3.5 text-[17px] text-encre placeholder:text-encre-3 focus:border-action focus:outline-none"
              />
              {prerempli && <p className="px-1 text-second text-encre-2">{`Repris de ce que l'on sait ${deNom(entreprise)} : vérifiez-le.`}</p>}
              {multiple && (
                <p className="px-1 text-second text-encre-2">
                  {multiple.reste.length > 0
                    ? `Repris de la carte : vérifiez-le, et ajoutez ${multiple.reste.join(", ")}. Écrivez-le comme la phrase doit se lire.`
                    : "Repris de la carte : vérifiez-le."}
                </p>
              )}
            </div>
          )}
          {erreur && (
            <p role="alert" className="text-second font-semibold text-erreur">
              {erreur}
            </p>
          )}
          <Bouton large onClick={() => ecrire(signature)} enCours={pending} icone={signature ? X : Check}>
            {signature ? "Retirer ce passage" : "Mettre dans la lettre"}
          </Bouton>
        </div>
      )}
    </Panneau>
  );
}

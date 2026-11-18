"use client";

import { deNom } from "@/lettres/mots";
import { ArrowLeftRight, Check, FileText, History, Mail, Mailbox, Phone, Repeat, RotateCcw, Sparkles, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ActionSuivante } from "@/chantiers/chantiers";
import type { LigneChantier } from "@/chantiers/rail";
import type { Reprise } from "@/app/(app)/_decisions/reprise";
import { BarreActions } from "@/kit/barre-actions";
import { Bouton, BoutonLien } from "@/kit/bouton";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { useDecisions } from "@/app/(app)/_decisions/decisions";
import { markLettersPosted } from "@/app/(app)/_lettres/lettre-commune-actions";
import { startDraft } from "@/app/(app)/(coque)/jobs-actions";
import { useJob } from "@/app/(app)/(coque)/use-job";
import { planRelectures } from "./redactions";

// Barre d'actions de la page d'un chantier (maquette D) : un seul bouton principal, en bas, qui fait l'étape suivante, et au
// plus deux ronds à côté (« Écarter », « Plus tard », ou « Changer » après un « Garder »). Les décisions passent par le module
// commun (useDecisions) : mêmes gestes, mêmes messages, même « Annuler » qu'Aujourd'hui et que la liste.

const ICONES = { lettre: Mail, offre: FileText, relance: Repeat, devis: FileText, appel: Phone } as const;

/** Sur un écran large, la barre suit la colonne de la page (760 px), au lieu de traverser tout l'écran. */
// La barre suit la colonne de lecture (760 px) : centrée sur l'écran au téléphone et sur une tablette, centrée à droite du
// menu de gauche sur ordinateur (--menu-largeur).
const COLONNE =
  "min-[760px]:right-[calc(50%-380px)] min-[760px]:left-[calc(50%-380px)] min-[760px]:px-4! lg:right-[calc((100%-var(--menu-largeur)-760px)/2)] lg:left-[calc(var(--menu-largeur)+(100%-var(--menu-largeur)-760px)/2)]";

export function BarreChantier({
  ligne,
  action,
  aReprendre,
  sansDecision = false,
  avisRedaction = null,
  relancer = null,
}: {
  /** Une lettre partie dont la relance est due : « Relancer » à côté de « Noter sa réponse » (le chemin existant des relances). */
  relancer?: string | null;
  ligne: LigneChantier;
  action: ActionSuivante;
  aReprendre: Reprise | null;
  /** « Gardé » sans aucune décision (une lettre préparée automatiquement l'y range) : « Écarter » reste proposé. */
  sansDecision?: boolean;
  /** Une rédaction par l'IA qui n'a pas abouti, ou son état illisible : dit au-dessus du bouton. */
  avisRedaction?: string | null;
}) {
  const { garder, ecarter, plusTard, plusTardPossible, changer, etatDe, cochees, noms, nomsLigne, reprendre, reprise, erreurDe, decidable } = useDecisions();
  const etat = etatDe(ligne.cle);
  // Un geste qui a échoué (garder, écarter, plus tard, remettre à trier) le dit juste au-dessus du bouton, jusqu'au geste suivant.
  const erreur = erreurDe(ligne.cle);
  const avecErreur = (principal: React.ReactNode) =>
    erreur ? (
      <div className="flex flex-col gap-2">
        {/* Lue une seule fois, par le message de retour : pas de seconde annonce ici. */}
        <p className="text-second font-semibold text-erreur">
          {erreur}
        </p>
        {principal}
      </div>
    ) : (
      principal
    );
  const lieu = ligne.commune ?? "ce chantier";
  // « Changer » : seulement juste après un « Garder » écrit (sa pile d'annulations est connue), comme sur la ligne d'Aujourd'hui.
  const changerPossible = etat?.decision === "garde" && etat.pile.length > 0 && !etat.enCours;
  // Un gardé garde toujours un accès en bas (M2) : « Changer » juste après le geste, puis « Remettre à trier » (même après
  // un rechargement, quand la pile d'annulation n'est plus connue).
  const rondRemettre =
    ligne.etape === "garde" && aReprendre && !changerPossible
      ? [{ icone: RotateCcw, label: "Remettre à trier", onClick: () => reprendre(ligne, aReprendre) }]
      : [];
  // Gardé sans décision (B1) : rien à remettre à trier, mais une sortie, « Écarter » (avec sa raison ; les brouillons sont mis
  // de côté).
  const rondEcarter = ligne.etape === "garde" && sansDecision && !etat && decidable(ligne) ? [{ icone: X, label: "Écarter", onClick: () => ecarter(ligne, 0, "page") }] : [];
  const rondChanger = changerPossible ? [{ icone: ArrowLeftRight, label: "Changer", onClick: () => changer(ligne.cle) }] : rondRemettre.length > 0 ? rondRemettre : rondEcarter;

  if (!action) return changerPossible || rondEcarter.length > 0 ? <BarreActions className={COLONNE} secondaires={rondChanger} principal={avecErreur(<span />)} /> : null;

  if (action.sorte === "decider") {
    // La décision vient d'être prise (son message est là) : l'état, et « Changer » pour un « Garder ».
    if (etat) {
      const mot = etat.decision === "garde" ? `Gardé${etat.entreprises.length ? ` pour ${nomsLigne(etat.entreprises)}` : ""}` : etat.decision === "plus_tard" ? "Mis à plus tard" : "Écarté";
      return (
        <BarreActions className={COLONNE}
          secondaires={rondChanger}
          principal={avecErreur(
            <Bouton large variante="secondaire" enCours={etat.enCours} icone={etat.decision === "garde" ? Check : etat.decision === "plus_tard" ? History : X} aria-live="polite">
              {etat.enCours ? "Enregistrement…" : mot}
            </Bouton>
          )}
        />
      );
    }
    // Toutes les entreprises ont déjà décidé : aucun geste de tri ici (la carte « Décision » dit qui a décidé quoi).
    if (!decidable(ligne)) return null;
    const ids = cochees(ligne);
    const secondaires = [
      { icone: X, label: "Écarter", onClick: () => ecarter(ligne, 0, "page") },
      ...(plusTardPossible(ligne) ? [{ icone: History, label: "Plus tard", onClick: () => plusTard(ligne, 0, "page") }] : []),
    ];
    return (
      <BarreActions className={COLONNE}
        secondaires={secondaires}
        principal={avecErreur(
          // Deux noms au plus sur le bouton, sinon leur nombre (elles sont toutes dans « Le chantier ») ; le nom lu les dit toutes.
          <Bouton large icone={Check} aria-label={ids.length > 0 ? `Garder pour ${noms(ids)}` : "Garder"} onClick={() => garder(ligne, 0, "page")}>
            {/* « Garder », puis pour qui en plus petit : deux lignes au plus, jamais trois. */}
            <span className="flex flex-col items-center leading-tight">
              <span>Garder</span>
              {ids.length > 0 && (
                <span className="text-second font-semibold">{ids.length <= 2 ? `pour ${noms(ids)}` : `pour ${ids.length} entreprises`}</span>
              )}
            </span>
          </Bouton>
        )}
      />
    );
  }

  if (action.sorte === "reprendre") {
    if (!aReprendre) return null;
    return (
      <BarreActions className={COLONNE}
        principal={avecErreur(
          <Bouton large icone={RotateCcw} enCours={reprise(ligne.cle) === "en_cours"} onClick={() => reprendre(ligne, aReprendre)}>
            Remettre à trier
          </Bouton>
        )}
      />
    );
  }

  if (action.sorte === "redaction") return <BarreRedaction libelle={action.libelle} secondaires={rondChanger} />;
  if (action.sorte === "preparer") return <BarrePreparer projectId={ligne.projectId ?? ""} action={action} lieu={lieu} secondaires={rondChanger} avis={avisRedaction} />;
  if (action.sorte === "poste") return <BarrePoste contactId={action.contactId} lieu={lieu} secondaires={rondChanger} />;

  const Icone = ICONES[action.icone];
  return (
    <BarreActions className={COLONNE}
      secondaires={relancer ? [{ icone: Repeat, label: "Relancer", href: relancer }] : rondChanger}
      principal={avecErreur(
        <BoutonLien large href={action.href} icone={Icone}>
          {action.libelle}
        </BoutonLien>
      )}
    />
  );
}

type Rond = { icone: typeof X; label: string; onClick: () => void };

/** « Préparer l'offre » ou « Préparer la lettre » : la rédaction par l'IA part en tâche de fond, puis la lettre s'ouvre. */
function BarrePreparer({
  projectId,
  action,
  lieu,
  secondaires,
  avis,
}: {
  projectId: string;
  action: Extract<ActionSuivante, { sorte: "preparer" }>;
  lieu: string;
  secondaires: Rond[];
  avis: string | null;
}) {
  const router = useRouter();
  const { run, running, error } = useJob(() => router.push(action.href));
  const message = error ?? (running ? null : avis);
  const bouton = (
    <Bouton large icone={Sparkles} enCours={running} aria-label={`${action.libelle} pour ${lieu}`} onClick={() => run(() => startDraft(projectId, action.companyId))}>
      {running ? `${action.libelle.includes("offre") ? "L'offre se rédige" : "La lettre se rédige"}… environ une minute` : action.libelle}
    </Bouton>
  );
  // La raison (« La rédaction de la lettre n'a pas abouti… ») se lit dans la barre, juste au-dessus du bouton : posée dans la
  // page, elle tombait tout en bas d'une page longue, et « Réessayer la lettre » s'affichait seul en arrivant.
  return (
    <BarreActions className={COLONNE}
      secondaires={secondaires}
      principal={
        message ? (
          <div className="flex flex-col gap-2">
            <p role="alert" className="text-second font-semibold text-erreur">
              {message}
            </p>
            {bouton}
          </div>
        ) : (
          bouton
        )
      }
    />
  );
}

/**
 * La lettre ou l'offre se rédige (après « Garder », ou lancée d'ici puis la page rechargée) : le bouton le dit, sans geste, et
 * la page se relit (de plus en plus espacé) jusqu'à ce que la lettre existe (le bouton devient alors « Relire la lettre »).
 */
function BarreRedaction({ libelle, secondaires }: { libelle: string; secondaires: Rond[] }) {
  const router = useRouter();
  // Relectures espacées (5 s, 10 s, puis 30 s) pendant 20 minutes, puis une dernière : la page dit ensuite ce que la base sait.
  useEffect(() => {
    const plan = planRelectures();
    let n = 0;
    let t: ReturnType<typeof setTimeout>;
    const suivante = () => {
      if (n >= plan.length) return;
      t = setTimeout(() => {
        router.refresh();
        suivante();
      }, plan[n++]);
    };
    suivante();
    return () => clearTimeout(t);
  }, [router]);
  return (
    <BarreActions className={COLONNE}
      secondaires={secondaires}
      principal={
        <Bouton large variante="secondaire" enCours icone={Sparkles} aria-live="polite">
          {libelle}
        </Bouton>
      }
    />
  );
}

/** « C'est posté » : une lettre imprimée est partie à la poste. On le demande une fois, puis le chantier passe à Contacté. */
function BarrePoste({ contactId, lieu, secondaires }: { contactId: string; lieu: string; secondaires: Rond[] }) {
  const montrer = useMessage();
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [enCours, setEnCours] = useState(false);
  async function confirmer() {
    setEnCours(true);
    const r = await markLettersPosted([contactId]).catch(() => ({ error: "La réponse n'est pas arrivée : la page se relit." }) as { error?: string });
    setEnCours(false);
    setOuvert(false);
    const erreur = r?.error ?? null;
    montrer(erreur ? `${lieu} : ${erreur}` : `${lieu} : lettre postée, le chantier passe à Contacté`);
    router.refresh();
  }
  return (
    <>
      <BarreActions className={COLONNE}
        secondaires={secondaires}
        principal={
          <Bouton large icone={Mailbox} onClick={() => setOuvert(true)}>
            C&apos;est posté
          </Bouton>
        }
      />
      <Panneau
        ouvert={ouvert}
        onFermer={() => setOuvert(false)}
        verrouille={enCours}
        titre="La lettre est-elle partie à la poste ?"
        intro="Le chantier passe à Contacté, et la date de relance se pose d'elle-même."
      >
        <Bouton large icone={Check} enCours={enCours} onClick={() => void confirmer()}>
          Oui, c&apos;est posté
        </Bouton>
      </Panneau>
    </>
  );
}

/**
 * « Remettre à trier » d'un chantier gardé, à part du bouton principal. S'il a des lettres ou des offres jamais envoyées, un
 * panneau dit d'abord combien seront supprimées.
 */
export function RemettreATrier({ ligne, aReprendre }: { ligne: LigneChantier; aReprendre: Reprise }) {
  const { reprendre, reprise, erreurDe } = useDecisions();
  return (
    <div className="flex flex-col gap-1">
      <Bouton variante="secondaire" taille="compacte" icone={RotateCcw} enCours={reprise(ligne.cle) === "en_cours"} onClick={() => reprendre(ligne, aReprendre)} className="self-start">
        Remettre à trier
      </Bouton>
      {erreurDe(ligne.cle) && (
        <p className="text-second font-semibold text-erreur">
          {erreurDe(ligne.cle)}
        </p>
      )}
    </div>
  );
}

/** « Préparer avec l'IA » la lettre ou l'offre d'une entreprise qui n'en a pas encore (rédaction en tâche de fond, puis ouverture). */
export function PreparerPour({ projectId, companyId, nom, href, offre }: { projectId: string; companyId: string; nom: string; href: string; offre: boolean }) {
  const router = useRouter();
  const { run, running, error } = useJob(() => router.push(href));
  return (
    <div className="flex flex-col gap-1">
      <Bouton variante="secondaire" taille="compacte" icone={Sparkles} enCours={running} aria-label={`Préparer ${offre ? "l'offre" : "la lettre"} ${deNom(nom)}`} onClick={() => run(() => startDraft(projectId, companyId))} className="self-start">
        {running ? "Rédaction… environ une minute" : offre ? "Préparer l'offre" : "Préparer la lettre"}
      </Bouton>
      {error && (
        <p role="alert" className="text-second font-semibold text-erreur">
          {error}
        </p>
      )}
    </div>
  );
}

"use client";

import { ArrowRight, Undo2 } from "lucide-react";
import { createContext, useContext, useState, useTransition } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { remettreATrier } from "@/app/(app)/_decisions/actions";
import { enPhrase, type Reprise } from "@/app/(app)/_decisions/reprise";

// Décision du tri sur la fiche complète d'un projet (/projets/[id]?fiche=…, gardée pour le dossier d'appel d'offres et l'aide au
// chiffrage). Depuis la décision par entreprise (lot 11), la fiche ne décide plus : elle dit la décision de chaque entreprise et
// renvoie à la page du chantier pour garder, écarter ou reporter. « Annuler la décision » reste : il passe par le même chemin
// que « Remettre à trier » (bilanReprise, remettreATrier) pour tout le groupe : refusé quand une lettre est au courrier à
// poster, imprimée ou partie (le refus est dit à l'avance) ; sinon il annonce ce qui sera supprimé, puis remet le chantier à trier.

const NETWORK_ERROR = "Pas de réseau : rien n'a été annulé.";

/** Une ligne de la décision : « FS Sanitaire et Chauffage : Écarté : trop petit ». */
export type DecisionEntreprise = { nom: string; texte: string; note: string | null };

type FeedbackState = { text: string; error: boolean } | null;

type Valeur = {
  projectId: string;
  decisions: DecisionEntreprise[];
  /** Ce qui sera supprimé, entreprise par entreprise (texteSuppressionsParEntreprise) ; null : rien. */
  suppression: string | null;
  /** Ce que « Annuler la décision » fera (bilan de « Remettre à trier », pour tout le groupe), lu au serveur ; null : rien. */
  reprise: Reprise | null;
  /** Pourquoi elle est refusée (une lettre au courrier, imprimée ou partie, un devis…) ; null : possible. */
  refus: string | null;
};

const Contexte = createContext<Valeur | null>(null);

export function TriageDecisionProvider({ children, ...valeur }: Valeur & { children: React.ReactNode }) {
  return <Contexte.Provider value={valeur}>{children}</Contexte.Provider>;
}

/**
 * Ligne « Décision » du panneau « Pour vos entreprises » : la décision de chaque entreprise (ou « Pas encore trié »), le lien
 * pour décider sur la page du chantier et, s'il y a une décision, « Annuler la décision » avec sa portée, confirmée d'abord.
 */
export function TriageDecisionRow() {
  const valeur = useContext(Contexte);
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<FeedbackState>(null);
  const [confirme, setConfirme] = useState(false);
  if (!valeur) return null;
  const { projectId, decisions, suppression, reprise, refus } = valeur;
  // « Annuler la décision » vaut toujours pour tout le groupe (remettreATrier, pour null) : le texte dit cette portée vraie.
  const porteeAnnulation = "pour tout le groupe";

  function annuler() {
    setFeedback(null);
    setConfirme(false);
    startTransition(async () => {
      let r: { error?: string; message?: string };
      try {
        // Montrée seule : la phrase de refus reprend sa majuscule (enPhrase ; elle est écrite pour se lire derrière un préfixe).
        if (!reprise) r = { error: refus ? enPhrase(refus) : "Rien à annuler : rechargez la page." };
        else {
          const apres = await remettreATrier(projectId, reprise, null);
          r = "error" in apres ? { error: enPhrase(apres.error) } : { message: "Décision annulée : le chantier revient à trier." };
        }
      } catch {
        r = { error: NETWORK_ERROR };
      }
      setFeedback(r.error ? { text: r.error, error: true } : { text: r.message ?? "Décision annulée.", error: false });
    });
  }

  return (
    <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6 lg:px-6">
      <div className="min-w-0">
        <p className="font-medium text-fg">Décision</p>
        {decisions.length === 0 ? (
          <p className="mt-1 text-small text-fg-2">Pas encore trié</p>
        ) : (
          <ul className="mt-1 space-y-0.5">
            {decisions.map((d) => (
              <li key={d.nom} className="text-small text-fg-2">
                {`${d.nom} : ${d.texte}`}
                {d.note && <span className="line-clamp-2 block text-muted">« {d.note} »</span>}
              </li>
            ))}
          </ul>
        )}
        {confirme && (
          <p className="mt-2 text-small text-fg">
            {[
              `Annuler la décision ${porteeAnnulation} ?`,
              suppression ? `${suppression} Définitivement.` : null,
              reprise?.effaces ?? null,
              `Le chantier revient à trier ${porteeAnnulation}, sauf si son délai est passé.`,
            ]
              .filter(Boolean)
              .join(" ")}
          </p>
        )}
        {decisions.length > 0 && refus && !reprise && <p className="mt-2 text-small text-fg-2">{enPhrase(refus)}</p>}
        {feedback && (
          <p role={feedback.error ? "alert" : "status"} className={cn("mt-1.5 text-small", feedback.error ? "text-danger" : "text-success")}>
            {feedback.text}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2 sm:shrink-0 sm:justify-end">
        <ButtonLink href={`/chantiers/${projectId}`} size="sm" icon={<ArrowRight aria-hidden />}>
          Décider sur la page du chantier
        </ButtonLink>
        {decisions.length > 0 && reprise && (
          <Button size="sm" icon={<Undo2 aria-hidden />} loading={pending} onClick={() => (confirme ? annuler() : setConfirme(true))}>
            {confirme ? `Oui, annuler ${porteeAnnulation}` : "Annuler la décision"}
          </Button>
        )}
      </div>
    </li>
  );
}

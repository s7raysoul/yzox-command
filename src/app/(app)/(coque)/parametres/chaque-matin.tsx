import { Carte } from "@/kit/carte";
import { texteArretee, type CollecteDuMatin } from "@/jobs/collecte-du-matin";
import type { Echec } from "@/jobs/echecs-du-matin";
import { relativeDateTime } from "@/lib/format";
import { InterrupteurCollecte } from "./interrupteur-collecte";
import { PushAlerts } from "./push-alerts";

/**
 * Réglages, « Chaque matin » : l'interrupteur de la collecte du matin, et juste dessous les alertes de cet appareil (pour
 * savoir dès le matin ce que la collecte a trouvé). Alertes sans clés VAPID : on dit qu'elles ne sont pas configurées.
 */
export function ChaqueMatin({
  reglage,
  auteur,
  peutChanger,
  alertes,
  echecAlerte = null,
  className,
}: {
  reglage: CollecteDuMatin;
  auteur: string | null;
  /** Administrateur : l'interrupteur se touche ; sinon l'état seul. */
  peutChanger: boolean;
  alertes: { publicKey: string; knownEndpoints: string[] } | null;
  /** L'alerte du matin n'a pas pu partir (lecture des nombres manquée) et le rattrapage ne l'a pas encore reprise. */
  echecAlerte?: Echec | null;
  className?: string;
}) {
  return (
    <Carte id="collecte-du-matin" titre="Chaque matin" className={className}>
      <InterrupteurCollecte active={reglage.active} arreteeLe={texteArretee(reglage, auteur)} illisible={!reglage.lu} peutChanger={peutChanger} />
      <div className="mx-[18px] border-t border-filet" />
      <section aria-labelledby="alertes-appareil" className="px-[18px] py-3">
        <h3 id="alertes-appareil" className="text-courant font-bold text-encre">
          Alertes sur cet appareil
        </h3>
        <p className="mt-0.5 mb-3 text-second text-encre-2">
          Une alerte arrive quand la collecte trouve de nouveaux chantiers pour vos entreprises, et quand un client consulte,
          questionne ou accepte un devis. À activer sur chaque téléphone ou ordinateur.
        </p>
        {echecAlerte && (
          <p role="status" className="mb-3 text-second font-semibold text-erreur">
            {`L'alerte de ${relativeDateTime(echecAlerte.le)} n'est pas partie (${echecAlerte.message}) : elle sera reprise à 6 h 15.`}
          </p>
        )}
        {alertes ? (
          <PushAlerts publicKey={alertes.publicKey} knownEndpoints={alertes.knownEndpoints} />
        ) : (
          <p className="text-courant font-semibold text-encre-2">Les alertes ne sont pas encore configurées sur ce site.</p>
        )}
      </section>
    </Carte>
  );
}

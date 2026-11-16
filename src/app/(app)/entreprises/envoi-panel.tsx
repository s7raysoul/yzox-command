import { ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { REGLAGES_ADMIN_SEULEMENT } from "@/mail/reglages-acces";
import type { MailSettingsState } from "./mail-actions";
import { MailSettingsForm } from "./mail-settings-form";

type Summary = { smtp_host: string; smtp_port: number; smtp_user: string; from_name: string | null; verified_at: string | null } | null;

/**
 * Panneau « Envoi des e-mails » de la fiche entreprise. La boîte d'envoi est réservée aux administrateurs (décision du patron,
 * 17.11.2026) : un administrateur a le formulaire ; un membre voit seulement l'adresse d'expédition et l'état de la connexion,
 * sans formulaire ni bouton (ni serveur, ni port : ils ne lui servent à rien). L'action refuse aussi un membre, côté serveur.
 */
export function EnvoiPanel({
  admin,
  summary,
  defaultEmail,
  defaultName,
  action,
}: {
  admin: boolean;
  summary: Summary;
  defaultEmail: string | null;
  defaultName: string;
  action: (state: MailSettingsState, formData: FormData) => Promise<MailSettingsState>;
}) {
  return (
    <Panel
      id="envoi"
      title="Envoi des e-mails"
      description={
        summary ? (
          <>
            Les offres validées partent de <span className="break-all text-fg-2">{summary.smtp_user}</span> (Infomaniak), avec une copie dans votre boîte.
          </>
        ) : admin ? (
          "Pas encore configuré. Les e-mails validés partiront de l'adresse Infomaniak ci-dessous, avec une copie dans votre boîte."
        ) : (
          "Pas encore configuré."
        )
      }
      action={
        summary ? (
          summary.verified_at ? (
            <Badge tone="success" dot>
              Connexion vérifiée
            </Badge>
          ) : (
            <Badge tone="warning" dot>
              Connexion non vérifiée
            </Badge>
          )
        ) : (
          <Badge dot>Non configuré</Badge>
        )
      }
    >
      {admin ? (
        <MailSettingsForm summary={summary} defaultEmail={defaultEmail} defaultName={defaultName} action={action} />
      ) : (
        <Notice icon={<ShieldCheck aria-hidden />}>{REGLAGES_ADMIN_SEULEMENT}</Notice>
      )}
    </Panel>
  );
}

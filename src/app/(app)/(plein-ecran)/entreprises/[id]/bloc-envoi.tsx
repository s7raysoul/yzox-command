import { Lock } from "lucide-react";
import type { MailSettingsState } from "@/app/(app)/(coque)/entreprises/mail-actions";
import { MailSettingsForm } from "@/app/(app)/(coque)/entreprises/mail-settings-form";
import { REGLAGES_ADMIN_SEULEMENT } from "@/mail/reglages-acces";

type Summary = { smtp_host: string; smtp_port: number; smtp_user: string; from_name: string | null; verified_at: string | null } | null;

/**
 * Le contenu du bloc « Envoi des e-mails » : le formulaire pour un administrateur, l'adresse d'expédition et une phrase pour un
 * membre (décision du patron, 17.11.2026 ; le serveur refuse de toute façon : accesReglagesEnvoi). Ni serveur ni port pour un
 * membre : ils ne lui servent à rien. Pièce à part pour que le test dessine les deux vues.
 */
export function BlocEnvoi({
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
  if (admin) {
    return (
      <>
        <p className="px-[18px] pb-3 text-second text-encre-2">
          Les lettres et les offres validées partent de la boîte Infomaniak de l&apos;entreprise, avec une copie dans cette boîte.
        </p>
        <MailSettingsForm summary={summary} defaultEmail={defaultEmail} defaultName={defaultName} action={action} />
      </>
    );
  }
  return (
    <div className="space-y-3 px-[18px] pb-2">
      <p className="text-second text-encre-2">
        {summary ? (
          <>
            Les lettres et les offres validées partent de <span className="break-all font-semibold">{summary.smtp_user}</span>, avec une copie dans cette
            boîte.
          </>
        ) : (
          "La boîte d'envoi n'est pas encore réglée."
        )}
      </p>
      <p className="flex items-start gap-2 text-courant font-semibold text-encre-2">
        <Lock aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
        {REGLAGES_ADMIN_SEULEMENT}
      </p>
    </div>
  );
}

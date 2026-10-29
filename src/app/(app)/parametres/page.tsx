import { getAppSettings } from "@/digest/settings";
import { isAdmin, requireUser } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { companiesWithMail } from "@/mail/send";
import { PageHeader } from "../page-header";
import { DigestForm } from "./digest-form";
import { TestDigestButton } from "./test-digest-button";

export default async function SettingsPage() {
  const { supabase, user } = await requireUser();
  const [settings, withMail, { data: companies }, canEdit] = await Promise.all([
    // Réglages lus avec le client admin (table réservée au serveur).
    getAppSettings(createAdminClient()),
    companiesWithMail(),
    supabase.from("companies").select("id, name").order("name"),
    isAdmin(supabase, user.id),
  ]);
  const senders = (companies ?? []).filter((c) => withMail.has(c.id));
  const senderMissing = Boolean(settings.digest_sender_company_id) && !withMail.has(settings.digest_sender_company_id!);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Réglages" title="Paramètres" description="Réglages communs à toute l'équipe." />

      <section className="space-y-4 rounded-2xl border border-line bg-surface p-5">
        <div>
          <h2 className="font-semibold">Récapitulatif du matin</h2>
          <p className="mt-1 text-sm text-muted">
            Chaque matin à 7h45 (8h45 en été, heure suisse), un e-mail résume pour l&apos;équipe les nouveaux projets pertinents de chaque entreprise,
            les brouillons et relances à valider, les échéances des 7 prochains jours, les documents à renouveler et les actions du suivi à faire. Rien
            n&apos;est envoyé s&apos;il n&apos;y a rien à signaler.
          </p>
        </div>
        <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm text-fg-2">
          E-mail interne à l&apos;équipe : il part de la boîte de l&apos;entreprise choisie, qui en garde une copie (copie cachée), et les destinataires voient
          les adresses des autres.
        </p>
        {senderMissing && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            La boîte d&apos;envoi choisie n&apos;est plus configurée : choisissez-en une autre, sinon le récapitulatif ne part pas.
          </p>
        )}
        <DigestForm
          enabled={settings.digest_enabled}
          recipients={settings.digest_recipients}
          senderId={senderMissing ? null : settings.digest_sender_company_id}
          senders={senders}
          readOnly={!canEdit}
        />
        <div className="space-y-3 border-t border-line pt-4">
          <p className="text-sm text-muted">
            {settings.digest_last_sent_at
              ? `Dernier récapitulatif : ${formatDateTime(settings.digest_last_sent_at)}.`
              : "Aucun récapitulatif quotidien envoyé pour l'instant."}{" "}
            {canEdit &&
              "Le test part tout de suite aux destinataires enregistrés, sur les dernières 24 heures, avec « [Test] » dans l'objet."}
          </p>
          {canEdit && <TestDigestButton />}
        </div>
      </section>
    </div>
  );
}

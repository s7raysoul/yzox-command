import { CalendarClock, FileWarning, History, Inbox, SquareKanban, Target, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { FormMessage } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { getEntreprisesActives } from "@/companies/choix-serveur";
import { getAppSettings } from "@/digest/settings";
import { lireCollecteDuMatin } from "@/jobs/collecte-du-matin";
import { lireEchecsDuMatin } from "@/jobs/echecs-du-matin";
import { getProfile, isAdmin, requireUser } from "@/lib/auth";
import { relativeDateTime } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { companiesWithMail } from "@/mail/send";
import { pushConfigured } from "@/push/send";
import { displayName } from "@/team/rules";
import { PageHeader } from "../page-header";
import { AffichageChoix } from "@/app/(app)/shell/affichage-choix";
import { EntrepriseChoixListe } from "@/app/(app)/shell/entreprise-choix";
import { ChaqueMatin } from "./chaque-matin";
import { DigestForm } from "./digest-form";
import { MonCompte } from "./mon-compte";
import { SourcesPanel } from "./sources-panel";
import { TestDigestButton } from "./test-digest-button";

export const metadata: Metadata = { title: "Réglages" };

// Contenu du récapitulatif, dans l'ordre de l'e-mail.
const DIGEST_CONTENTS: { icon: LucideIcon; text: string }[] = [
  { icon: Target, text: "Les nouveaux projets pertinents de chaque entreprise" },
  { icon: Inbox, text: "Les brouillons et relances à valider" },
  { icon: CalendarClock, text: "Les échéances des 7 prochains jours" },
  { icon: FileWarning, text: "Les documents à renouveler" },
  { icon: SquareKanban, text: "Les actions du suivi à faire" },
];

export default async function SettingsPage() {
  const { supabase, user } = await requireUser();
  // Alertes masquées tant que les clés VAPID ne sont pas configurées.
  const alerts = pushConfigured();
  const admin = createAdminClient();
  const [settings, withMail, { data: companies }, canEdit, { data: subscriptions }, actives, profile, collecte, echecs] = await Promise.all([
    // Réglages lus avec le client admin (table réservée au serveur).
    getAppSettings(admin),
    companiesWithMail(),
    supabase.from("companies").select("id, name").order("name"),
    isAdmin(supabase, user.id),
    alerts ? supabase.from("push_subscriptions").select("endpoint").eq("user_id", user.id) : Promise.resolve({ data: [] }),
    // Déjà lues par la mise en page (cache de la requête) : rien à choisir sous 2 entreprises actives, pas de panneau.
    getEntreprisesActives(),
    getProfile(supabase, user.id),
    lireCollecteDuMatin(admin),
    // Le récapitulatif en erreur, l'alerte du matin pas partie (dernières 24 heures).
    lireEchecsDuMatin(supabase),
  ]);
  // « Arrêtée le … par … » : le nom de la personne qui l'a arrêtée (compte supprimé : la date seule).
  const { data: auteur } =
    !collecte.active && collecte.changeePar
      ? await supabase.from("profiles").select("full_name").eq("id", collecte.changeePar).maybeSingle()
      : { data: null };
  const senders = (companies ?? []).filter((c) => withMail.has(c.id));
  const senderMissing = Boolean(settings.digest_sender_company_id) && !withMail.has(settings.digest_sender_company_id!);

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader title="Réglages" description="Réglages de l'équipe, de la collecte et de cet appareil." />

      <div className="grid items-start gap-6 xl:grid-cols-12 xl:gap-8">
        {/* En premier : la collecte de chaque matin et les alertes de cet appareil, ce qu'on vient le plus souvent régler. */}
        <ChaqueMatin
          reglage={collecte}
          auteur={auteur ? displayName(auteur.full_name) : null}
          peutChanger={canEdit}
          alertes={
            alerts
              ? { publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "", knownEndpoints: (subscriptions ?? []).map((s) => s.endpoint) }
              : null
          }
          echecAlerte={echecs.alerte}
          className="scroll-mt-24 xl:col-span-12 xl:max-w-[760px]"
        />
        <div className="xl:col-span-12">
          <MonCompte nom={displayName(profile?.full_name, user.email)} email={user.email ?? ""} />
        </div>
        {/* Réglages de cet appareil (cookies), les mêmes que dans la feuille « Plus » ; le titre du panneau remplace celui du groupe. */}
        {actives.length >= 2 && (
          <Panel
            title="Je travaille pour"
            description={"Réglage de cet appareil\u00a0: il ne change rien sur les autres téléphones et ordinateurs de l'équipe."}
            className="xl:col-span-12"
          >
            <div className="[&_h3]:sr-only">
              <EntrepriseChoixListe />
            </div>
          </Panel>
        )}
        <Panel
          title="Affichage"
          description={"Réglage de cet appareil\u00a0: il ne change rien sur les autres téléphones et ordinateurs de l'équipe."}
          className="xl:col-span-12"
        >
          <div className="[&_h3]:sr-only">
            <AffichageChoix />
          </div>
        </Panel>

        <Panel
          title="Récapitulatif du matin"
          description="Un e-mail pour l'équipe chaque matin à 7 h 45 (8 h 45 en été, heure suisse)."
          className="xl:col-span-7"
        >
          <div className="space-y-5">
            {/* État enregistré : activé ou non, et dernier envoi. */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              {settings.digest_enabled ? (
                <Badge tone="success" dot>
                  Activé
                </Badge>
              ) : (
                <Badge dot>Désactivé</Badge>
              )}
              <p className="flex min-w-0 gap-1.5 text-small text-muted">
                <History className="mt-px size-[15px] shrink-0 text-faint" aria-hidden />
                <span className="min-w-0">
                  {settings.digest_last_sent_at
                    ? `Dernier récapitulatif envoyé ${relativeDateTime(settings.digest_last_sent_at)}.`
                    : "Aucun récapitulatif quotidien envoyé pour l'instant."}
                </span>
              </p>
            </div>
            {echecs.recap && (
              <FormMessage>{`Le récapitulatif de ${relativeDateTime(echecs.recap.le)} n'est pas parti : ${echecs.recap.message}`}</FormMessage>
            )}
            {senderMissing && (
              <FormMessage>La boîte d&apos;envoi choisie n&apos;est plus configurée : choisissez-en une autre, sinon le récapitulatif ne part pas.</FormMessage>
            )}
            <DigestForm
              enabled={settings.digest_enabled}
              recipients={settings.digest_recipients}
              senderId={senderMissing ? null : settings.digest_sender_company_id}
              senders={senders}
              readOnly={!canEdit}
            />
          </div>
        </Panel>

        <div className="space-y-6 xl:col-span-5">
          <Panel title="Ce que contient l'e-mail" description="Rien n'est envoyé s'il n'y a rien à signaler.">
            <ul className="space-y-3">
              {DIGEST_CONTENTS.map(({ icon: Icon, text }) => (
                <li key={text} className="flex gap-3 text-fg-2">
                  <Icon className="mt-0.5 shrink-0 text-muted" aria-hidden />
                  <span className="min-w-0">{text}</span>
                </li>
              ))}
            </ul>
          </Panel>

          {canEdit && (
            <Panel title="Tester le récapitulatif" description="Pour voir l'e-mail tel que l'équipe le recevra.">
              <div className="space-y-4">
                <p className="text-small text-muted">
                  Le test part tout de suite aux destinataires enregistrés, sur les dernières 24 heures, avec « [Test] » dans l&apos;objet.
                  Enregistrez d&apos;abord vos changements.
                </p>
                <TestDigestButton />
              </div>
            </Panel>
          )}
        </div>

        {/* Ancien panneau « Sources » de l'accueil : état de chaque source et collecte à la demande. */}
        <SourcesPanel className="xl:col-span-12" arretee={!collecte.active} />
      </div>
    </div>
  );
}

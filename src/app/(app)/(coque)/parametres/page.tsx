import { CalendarClock, FileWarning, Inbox, SquareKanban, Target, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import { Repli } from "@/kit/repli";
import { lireEtatRecherche, retourVersUneFiche } from "@/architects/reglages";
import { getAppSettings } from "@/digest/settings";
import { lireCollecteDuMatin } from "@/jobs/collecte-du-matin";
import { lireEchecsDuMatin, texteEchecRecap } from "@/jobs/echecs-du-matin";
import { getProfile, isAdmin, requireUser } from "@/lib/auth";
import { relativeDateTime } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { companiesWithMail } from "@/mail/send";
import { pushConfigured } from "@/push/send";
import { displayName } from "@/team/rules";
import { Avis } from "@/app/(app)/_outils/avis";
import { OuvrirAncre } from "@/app/(app)/_outils/ouvrir-ancre";
import { CetAppareil } from "./cet-appareil";
import { ChaqueMatin } from "./chaque-matin";
import { DigestForm } from "./digest-form";
import { MonCompte } from "./mon-compte";
import { RechercheCoordonnees } from "./recherche-coordonnees";
import { lireLePlafond } from "../../_devis-a-comparer-ecrans/appels";
import { PlafondDevisAComparer } from "./plafond-devis-a-comparer";
import { SourcesPanel } from "./sources-panel";
import { TestDigestButton } from "./test-digest-button";

export const metadata: Metadata = { title: "Réglages" };

// Contenu du récapitulatif, dans l'ordre de l'e-mail.
const DIGEST_CONTENTS: { icon: LucideIcon; text: string }[] = [
  { icon: Target, text: "Les nouveaux chantiers pour chaque entreprise" },
  { icon: Inbox, text: "Les lettres et relances à relire" },
  { icon: CalendarClock, text: "Les délais des 7 prochains jours" },
  { icon: FileWarning, text: "Les attestations à renouveler" },
  { icon: SquareKanban, text: "Ce qu'il y a à faire dans le suivi" },
];

/**
 * Réglages (lot 7b) : d'abord ce qu'on vient régler (la collecte de chaque matin et les alertes de cet appareil), puis son
 * compte et cet appareil ; le récapitulatif du matin et l'état des sources viennent ensuite, le récapitulatif replié. Les
 * ancres des autres écrans restent : #collecte-du-matin, #compte, #recapitulatif, #collecte.
 */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Venu d'une fiche d'architecte (« Régler le plafond ») : « Revenir à la fiche » sous « Enregistrer ». Seulement un chemin
  // interne /architectes/<uuid>, jamais une adresse libre.
  const retourBrut = (await searchParams).retour;
  const retour = retourVersUneFiche(Array.isArray(retourBrut) ? retourBrut[0] : retourBrut);
  const { supabase, user } = await requireUser();
  // Alertes masquées tant que les clés VAPID ne sont pas configurées.
  const alerts = pushConfigured();
  const admin = createAdminClient();
  const [settings, withMail, { data: companies }, canEdit, { data: subscriptions }, profile, collecte, echecs, coordonnees] = await Promise.all([
    // Réglages lus avec le client admin (table réservée au serveur).
    getAppSettings(admin),
    companiesWithMail(),
    supabase.from("companies").select("id, name").order("name"),
    isAdmin(supabase, user.id),
    alerts ? supabase.from("push_subscriptions").select("endpoint").eq("user_id", user.id) : Promise.resolve({ data: [] }),
    getProfile(supabase, user.id),
    lireCollecteDuMatin(admin),
    // Le récapitulatif en erreur, l'alerte du matin pas partie (dernières 24 heures).
    lireEchecsDuMatin(supabase),
    // La recherche des coordonnées des architectes : une lecture lourde (le plafond), un compte et huit lignes du registre.
    lireEtatRecherche(supabase),
  ]);
  // « Devis à comparer » : le plafond du mois, pour un administrateur seulement (devis_recus_budget, une lecture légère).
  const plafondDevis = canEdit ? await lireLePlafond() : null;
  // « Arrêtée le … par … » : le nom de la personne qui l'a arrêtée (compte supprimé : la date seule).
  const { data: auteur } =
    !collecte.active && collecte.changeePar ? await supabase.from("profiles").select("full_name").eq("id", collecte.changeePar).maybeSingle() : { data: null };
  const senders = (companies ?? []).filter((c) => withMail.has(c.id));
  const senderMissing = Boolean(settings.digest_sender_company_id) && !withMail.has(settings.digest_sender_company_id!);
  // Un souci avec le récapitulatif : le bloc s'ouvre de lui-même pour le montrer.
  const soucisRecap = Boolean(echecs.recap) || senderMissing;

  return (
    <div className="space-y-3.5 lg:max-w-[1040px] lg:space-y-6">
      <OuvrirAncre />
      <h1 className="px-1 pt-1 text-titre lg:pt-0">Réglages</h1>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-5">
        <div className="flex min-w-0 flex-col gap-3.5 lg:gap-5">
          {/* En premier : la collecte de chaque matin et les alertes de cet appareil, ce qu'on vient le plus souvent régler. */}
          <ChaqueMatin
            reglage={collecte}
            auteur={auteur ? displayName(auteur.full_name) : null}
            peutChanger={canEdit}
            alertes={alerts ? { publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "", knownEndpoints: (subscriptions ?? []).map((s) => s.endpoint) } : null}
            echecAlerte={echecs.alerte}
            className="scroll-mt-6"
          />
          <MonCompte nom={displayName(profile?.full_name, user.email)} email={user.email ?? ""} />
          <CetAppareil />
        </div>

        <div className="flex min-w-0 flex-col gap-3.5 lg:gap-5">
          <Repli id="recapitulatif" titre="Récapitulatif du matin" apercu={settings.digest_enabled ? "Envoyé" : "Arrêté"} ouvert={soucisRecap}>
            <p className="px-[18px] pb-2 text-second text-encre-2">
              Un e-mail pour l&apos;équipe chaque matin à 7 h 45 (8 h 45 en été). Rien n&apos;est envoyé s&apos;il n&apos;y a rien à dire.{" "}
              {settings.digest_last_sent_at ? `Dernier envoi ${relativeDateTime(settings.digest_last_sent_at)}.` : "Aucun envoi pour l'instant."}
            </p>
            {(echecs.recap || senderMissing) && (
              <div className="space-y-2 px-[18px] pb-2">
                {echecs.recap && <Avis ton="erreur">{texteEchecRecap(echecs.recap, (iso) => relativeDateTime(iso))}</Avis>}
                {senderMissing && <Avis ton="erreur">La boîte d&apos;envoi choisie n&apos;est plus réglée : choisissez-en une autre, sinon le récapitulatif ne part pas.</Avis>}
              </div>
            )}
            <DigestForm
              enabled={settings.digest_enabled}
              recipients={settings.digest_recipients}
              senderId={senderMissing ? null : settings.digest_sender_company_id}
              senders={senders}
              readOnly={!canEdit}
            />
            <div className="mt-1 border-t border-filet px-[18px] pt-3">
              <h3 className="text-courant font-bold">Ce que contient l&apos;e-mail</h3>
              <ul className="mt-2 space-y-2 pb-2">
                {DIGEST_CONTENTS.map(({ icon: Icon, text }) => (
                  <li key={text} className="flex items-start gap-3 text-courant text-encre-2">
                    <Icon aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
                    <span className="min-w-0">{text}</span>
                  </li>
                ))}
              </ul>
            </div>
            {canEdit && (
              <div className="border-t border-filet px-[18px] pt-3 pb-2">
                <p className="mb-2.5 text-second text-encre-2">
                  Le test part tout de suite aux destinataires enregistrés, avec « [Test] » dans l&apos;objet. Enregistrez d&apos;abord vos changements.
                </p>
                <TestDigestButton />
              </div>
            )}
          </Repli>
          <RechercheCoordonnees etat={coordonnees} peutChanger={canEdit} retour={retour} />
          {canEdit && <PlafondDevisAComparer depart={plafondDevis && !("error" in plafondDevis) ? plafondDevis : null} />}
          <SourcesPanel arretee={!collecte.active} />
        </div>
      </div>
    </div>
  );
}

import { Link2Off, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { cn } from "@/components/ui/cn";
import { ACCEPT_LINK_INVALID, acceptView, expiredMessage, type AcceptCompany } from "@/quotes/accept";
import { AcceptForm } from "./accept-form";
import { NewVersionRequest, QuestionForm } from "./message-forms";
import { OptionsPanel, OptionsProvider } from "./options";
import {
  Cartouche,
  ChosenOptionsSection,
  CompanySection,
  ContactSection,
  DetailSection,
  Hero,
  MobileActionBar,
  SideActions,
  ThankYouSection,
  containerClass,
  type OpenView,
} from "./sections";
import { ViewBeacon } from "./view-beacon";

// Espace client du devis : page publique du lien envoyé par e-mail, jamais indexée, et le jeton de l'adresse n'est
// transmis à aucun autre site. Description neutre : l'aperçu du lien transféré par le client ne présente pas l'application interne.
export const metadata: Metadata = {
  title: "Votre devis",
  description: "Consultez et acceptez votre devis en ligne.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function QuoteClientPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await acceptView(token);

  if (view.state === "invalid") {
    return view.company ? <InvalidLink company={view.company} number={view.number} token={token} /> : <UnknownLink />;
  }
  return <ClientSpace view={view} token={token} />;
}

function ClientSpace({ view, token }: { view: OpenView; token: string }) {
  const { company } = view;
  const client = [view.clientName, view.clientAddress?.split(/\r?\n/)[0]?.trim()].filter(Boolean);
  // Barre du téléphone plus haute quand elle porte aussi le total (devis ouvert avec des options).
  const hasOptions = view.state === "open" && Boolean(view.detail?.positions.some((p) => p.option));
  return (
    <main
      className={cn(
        "flex-1",
        view.state === "accepted" ? "pb-16" : hasOptions ? "pb-[calc(8rem+env(safe-area-inset-bottom))] lg:pb-16" : "pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-16",
      )}
    >
      <OptionsProvider positions={view.detail?.positions ?? []} token={token} editable={view.state === "open"}>
        <Hero
          company={company}
          title={view.title}
          subtitle={client.length > 0 && <p className="break-words">Devis pour {client.join(", ")}</p>}
        />
        <div className={containerClass}>
          <div className="grid gap-8 lg:grid-cols-12 lg:gap-10">
            {/* Premier dans l'ordre de lecture : au téléphone le résumé chevauche l'en-tête, sur ordinateur il est collé à droite. */}
            <aside className="relative z-10 -mt-10 self-start lg:sticky lg:top-6 lg:col-span-4 lg:col-start-9 lg:row-start-1 lg:-mt-48">
              <Cartouche view={view} token={token} />
              <SideActions view={view} />
            </aside>
            <div className="min-w-0 space-y-6 lg:col-span-8 lg:row-start-1 lg:space-y-8 lg:pt-10">
              {view.state === "accepted" && <ThankYouSection view={view} token={token} />}
              {view.state === "expired" && view.validUntil && (
                <Notice tone="warning" icon={<TriangleAlert aria-hidden />}>
                  {expiredMessage(view.validUntil)}
                </Notice>
              )}
              {/* Ce que le client paie avant tout le reste ; la question vient après le détail et l'interlocuteur. */}
              <DetailSection view={view} token={token} />
              {/* Juste après le détail : le client compose son devis avant de lire la suite et de signer. */}
              {view.state === "accepted" ? <ChosenOptionsSection view={view} /> : <OptionsPanel />}
              <ContactSection company={company} number={view.number} />
              <Panel id="question" title="Poser une question" description={`Votre message arrive directement à ${company.name}.`}>
                <QuestionForm token={token} />
              </Panel>
              <CompanySection company={company} />
              {view.state === "open" && (
                <Panel id="accepter" title="Accepter le devis" description={`Signez avec le doigt ou la souris : ${company.name} est prévenue aussitôt.`}>
                  <AcceptForm token={token} />
                </Panel>
              )}
              {view.state === "expired" && (
                <Panel id="nouvelle-version" title="Ce devis n'est plus valable" description="Les prix et les délais sont à reconfirmer.">
                  <p className="text-body text-fg-2">Demandez une nouvelle version à {company.name} : votre demande lui parvient aussitôt.</p>
                  <NewVersionRequest token={token} className="mt-3" />
                </Panel>
              )}
            </div>
          </div>
        </div>
        <MobileActionBar view={view} />
      </OptionsProvider>
      <ViewBeacon token={token} />
    </main>
  );
}

/** Lien d'un devis modifié depuis l'envoi, classé « Perdu » ou renvoyé depuis : pas d'impasse, l'entreprise reste joignable. */
function InvalidLink({ company, number, token }: { company: AcceptCompany; number: string | null; token: string }) {
  return (
    <main className="flex-1 pb-16">
      <Hero company={company} title="Ce lien n'est plus valable" />
      <div className={cn(containerClass, "max-w-[720px] lg:max-w-[720px]")}>
        <div className="relative z-10 -mt-10 space-y-6">
          <Panel>
            <div className="flex items-start gap-3">
              <Link2Off aria-hidden className="mt-0.5 size-5 text-muted" />
              <div className="min-w-0">
                <p className="text-body text-fg">
                  {number ? `Le devis n° ${number}` : "Ce devis"} a pu être modifié ou renvoyé depuis : ce lien ne permet plus de le consulter.
                </p>
                <p className="mt-1 text-body text-muted">Demandez-en une nouvelle version à {company.name} : votre demande lui parvient aussitôt.</p>
              </div>
            </div>
            <NewVersionRequest token={token} className="mt-4" />
          </Panel>
          <ContactSection company={company} number={number} title="Contact" />
        </div>
      </div>
    </main>
  );
}

/** Jeton inconnu : aucune donnée à montrer. */
function UnknownLink() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-5 py-12">
      <div className="w-full max-w-[480px] min-w-0 rounded-panel border border-line bg-surface p-6 sm:p-8">
        <Link2Off aria-hidden className="size-6 text-muted" />
        <h1 className="mt-3 font-display text-page-sm text-fg">Ce lien n&apos;est plus valable</h1>
        <p className="mt-1 text-body text-muted">{ACCEPT_LINK_INVALID}</p>
      </div>
    </main>
  );
}

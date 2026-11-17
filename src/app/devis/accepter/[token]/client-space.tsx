import { TriangleAlert } from "lucide-react";
import { chantierEcrit } from "@/quotes/chantier-ecrit";
import { nomDuClient } from "@/quotes/ecriture";
import { cn } from "@/components/ui/cn";
import { Notice } from "./vitrine-kit";
import { Panel } from "@/components/ui/panel";
import { expiredMessage, type AcceptCompany, type OpenAcceptView } from "@/quotes/accept";
import { AcceptForm } from "./accept-form";
import { NewVersionRequest, QuestionForm } from "./message-forms";
import { OptionsPanel, OptionsProvider } from "./options";
import { PreviewAccept, PreviewQuestion } from "./preview-blocks";
import {
  Cartouche,
  ChosenOptionsSection,
  CompanySection,
  ContactSection,
  Couverture,
  DetailSection,
  EnTete,
  MobileActionBar,
  SideActions,
  ThankYouSection,
  TitleBlock,
  containerClass,
} from "./sections";
import { ViewBeacon } from "./view-beacon";
import { Visa } from "./visa";

/** Couleur de l'entreprise pour la portée .vitrine de globals.css ; sans elle, l'encre neutre. */
export function vitrineStyle(company: AcceptCompany): React.CSSProperties | undefined {
  return company.brandColor ? ({ "--vitrine-brand": company.brandColor } as React.CSSProperties) : undefined;
}

// Localité d'une ligne « 2022 Bevaix » ou « Chemin des Vignes 4, 2022 Bevaix ».
const LOCALITY_RE = /(?:^|[\s,])(?:CH-)?[1-9]\d{3}\s+([^,]+)$/;

/** « Devis n° 2026-003 pour Client Exemple, Bevaix » : le client et la localité de son adresse, s'ils sont connus. */
function subtitleOf(view: OpenAcceptView) {
  const lines = view.clientAddress?.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) ?? [];
  const locality = lines.map((line) => LOCALITY_RE.exec(line)?.[1].trim()).findLast(Boolean);
  const to = [nomDuClient(view.clientName), locality].filter(Boolean).join(", ");
  return `Devis n° ${view.number}${to ? ` pour ${to}` : ""}`;
}

/**
 * Espace client d'un devis lisible (ouvert, accepté ou échu), aux couleurs de l'entreprise. mode « client » : la page du
 * lien envoyé, seule à signaler la consultation (ViewBeacon). mode « apercu » : la même page vue par l'équipe, formulaires
 * remplacés par des blocs inertes ; token n'y sert qu'à garder les options cochées dans l'onglet. pdfHref : le PDF à
 * télécharger, null si aucun.
 */
export function ClientSpace({ view, token, mode, pdfHref }: { view: OpenAcceptView; token: string; mode: "client" | "apercu"; pdfHref: string | null }) {
  const { company } = view;
  const preview = mode === "apercu";
  // Barre du téléphone plus haute quand elle porte aussi le total (devis ouvert avec des options).
  const hasOptions = view.state === "open" && Boolean(view.detail?.positions.some((p) => p.option));
  return (
    <main
      className={cn(
        "vitrine flex-1",
        view.state === "accepted" ? "pb-16" : hasOptions ? "pb-[calc(8rem+env(safe-area-inset-bottom))] lg:pb-16" : "pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-16",
      )}
      style={vitrineStyle(company)}
    >
      <OptionsProvider positions={view.detail?.positions ?? []} remise={view.remise} token={token} editable={view.state === "open"}>
        <EnTete company={company} number={view.number} />
        <div className={cn(containerClass, "grid pt-4 lg:grid-cols-12 lg:gap-x-10 lg:pt-10")}>
          <div className="min-w-0 lg:col-span-8 lg:col-start-1 lg:row-start-1">
            {/* Sans chantier indiqué (le titre ne redit que le client), le titre est « Devis n° … pour … », sans redire le client
                comme chantier (décision du patron du 17.11.2026). */}
            {chantierEcrit(view.title, view.clientName) ? (
              <TitleBlock title={chantierEcrit(view.title, view.clientName)!} subtitle={subtitleOf(view)} />
            ) : (
              <TitleBlock title={subtitleOf(view)} />
            )}
            <Couverture company={company} site={view.site} />
          </div>
          {/* Au téléphone, le cartouche suit la couverture ; sur ordinateur, il est collé à droite sur toute la hauteur. */}
          <aside className="mt-4 min-w-0 self-start lg:sticky lg:top-6 lg:col-span-4 lg:col-start-9 lg:row-span-2 lg:row-start-1 lg:mt-0">
            <Cartouche view={view} pdfHref={pdfHref} />
            <SideActions view={view} />
          </aside>
          <div className="mt-8 min-w-0 space-y-6 lg:col-span-8 lg:col-start-1 lg:row-start-2 lg:mt-10 lg:space-y-8">
            {view.state === "accepted" && <ThankYouSection view={view} pdfHref={pdfHref} />}
            {view.state === "expired" && view.validUntil && (
              <Notice tone="warning" icon={<TriangleAlert aria-hidden />}>
                {expiredMessage(view.validUntil)}
              </Notice>
            )}
            {/* Ce que le client paie avant tout le reste ; la question vient après le détail et l'interlocuteur. */}
            <DetailSection view={view} pdfHref={pdfHref} />
            {/* Juste après le détail : le client compose son devis avant de lire la suite et de signer. */}
            {view.state === "accepted" ? <ChosenOptionsSection view={view} /> : <OptionsPanel />}
            <ContactSection company={company} number={view.number} />
            <Panel id="question" title="Poser une question" description={`Votre message arrive directement à ${company.name}.`}>
              {preview ? <PreviewQuestion /> : <QuestionForm token={token} />}
            </Panel>
            <CompanySection company={company} />
            {view.state === "open" && (
              <Visa company={company} presign={view.presign}>
                {preview ? <PreviewAccept /> : <AcceptForm token={token} />}
              </Visa>
            )}
            {view.state === "expired" && !preview && (
              <Panel id="nouvelle-version" title="Ce devis n'est plus valable" description="Les prix et les délais sont à reconfirmer.">
                <p className="text-body text-fg-2">Demandez une nouvelle version à {company.name} : votre demande lui parvient aussitôt.</p>
                <NewVersionRequest token={token} className="mt-3" />
              </Panel>
            )}
          </div>
        </div>
        <MobileActionBar view={view} />
      </OptionsProvider>
      {mode === "client" && <ViewBeacon token={token} />}
    </main>
  );
}

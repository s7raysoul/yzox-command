import { Link2Off } from "lucide-react";
import type { Metadata, Viewport } from "next";
import { cache } from "react";
import { shortCompanyName } from "@/app/(app)/tri/labels";
import { Panel } from "@/components/ui/panel";
import { cn } from "@/components/ui/cn";
import { ACCEPT_LINK_INVALID, acceptView, type AcceptCompany } from "@/quotes/accept";
import { ClientSpace, vitrineStyle } from "./client-space";
import { NewVersionRequest } from "./message-forms";
import { ContactSection, EnTete, TitleBlock, containerClass } from "./sections";

// Espace client du devis : page publique du lien envoyé par e-mail, jamais indexée, et le jeton de l'adresse n'est
// transmis à aucun autre site (ni les tuiles de la vue aérienne). Description neutre : l'aperçu du lien transféré par le
// client ne présente pas l'application interne.

// Une seule lecture du devis par requête, pour le titre de l'onglet et pour la page.
const readView = cache(acceptView);

// Barre du navigateur aux couleurs v3.3 de la page du client, quel que soit le réglage d'Affichage de l'équipe.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f1f2ee" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1113" },
  ],
};

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const view = await readView(token);
  const company = view.company;
  return {
    title: company && view.number ? `Devis n° ${view.number} de ${company.name}` : "Votre devis",
    description: "Consultez et acceptez votre devis en ligne.",
    robots: { index: false, follow: false },
    referrer: "no-referrer",
    // Ajoutée à l'écran d'accueil : le nom de l'entreprise sous l'icône, jamais celui de l'application (la fusion des
    // métadonnées est superficielle : sans cette clé, la page reprendrait celle de la mise en page racine).
    appleWebApp: { title: company ? shortCompanyName(company.name) : "Votre devis" },
  };
}

export default async function QuoteClientPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await readView(token);

  if (view.state === "invalid") {
    return view.company ? <InvalidLink company={view.company} number={view.number} token={token} /> : <UnknownLink />;
  }
  return <ClientSpace view={view} token={token} mode="client" pdfHref={view.pdf ? `/devis/accepter/${token}/pdf` : null} />;
}

/** Lien d'un devis modifié depuis l'envoi, classé « Perdu » ou renvoyé depuis : pas d'impasse, l'entreprise reste joignable. */
function InvalidLink({ company, number, token }: { company: AcceptCompany; number: string | null; token: string }) {
  return (
    <main className="vitrine flex-1 pb-16" style={vitrineStyle(company)}>
      <EnTete company={company} number={number} />
      {/* Colonne étroite alignée sur l'en-tête : le message se lit d'un trait. */}
      <div className={cn(containerClass, "pt-6 lg:pt-10")}>
        <div className="max-w-[720px] space-y-6">
          <TitleBlock title="Ce lien n'est plus valable" subtitle={number ? `Devis n° ${number}` : null} />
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

/** Jeton inconnu : aucune donnée à montrer, aucune entreprise ni couleur. */
function UnknownLink() {
  return (
    <main className="vitrine flex flex-1 flex-col items-center justify-center px-5 py-12">
      <div className="w-full max-w-[480px] min-w-0 rounded-panel border border-line bg-surface p-6 sm:p-8">
        <Link2Off aria-hidden className="size-6 text-muted" />
        <h1 className="mt-3 font-display text-page-sm text-fg">Ce lien n&apos;est plus valable</h1>
        <p className="mt-1 text-body text-muted">{ACCEPT_LINK_INVALID}</p>
      </div>
    </main>
  );
}

import { Link2Off } from "lucide-react";
import type { Metadata, Viewport } from "next";
import { cache } from "react";
import { Panel } from "@/components/ui/panel";
import { cn } from "@/components/ui/cn";
import { acceptView, type AcceptCompany } from "@/quotes/accept";
import { texteNouvelleVersion } from "@/quotes/corriger-envoye";
import { iconePossible } from "@/quotes/icone";
import { LienInvalide } from "../../lien-invalide";
import { teteClient, VIEWPORT_CLIENT } from "../../tete-client";
import { ClientSpace, vitrineStyle } from "./client-space";
import { NewVersionRequest } from "./message-forms";
import { ContactSection, EnTete, TitleBlock, containerClass } from "./sections";

// Espace client du devis : page publique du lien envoyé par e-mail, jamais indexée, et le jeton de l'adresse n'est
// transmis à aucun autre site (ni les tuiles de la vue aérienne). Description neutre : l'aperçu du lien transféré par le
// client ne présente pas l'application interne.

// Une seule lecture du devis par requête, pour le titre de l'onglet et pour la page.
const readView = cache(acceptView);

// Barre du navigateur aux couleurs v3.3 de la page du client, quel que soit le réglage d'Affichage de l'équipe.
export const viewport: Viewport = VIEWPORT_CLIENT;

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const view = await readView(token);
  const company = view.company;
  // Icône de l'onglet et de l'écran d'accueil : le logo de l'entreprise (route ./icone, qui exige ce même lien), s'il existe.
  return teteClient({
    titre: company && view.number ? `Devis n° ${view.number} de ${company.name}` : "Votre devis",
    entreprise: company?.name ?? null,
    icone: company?.logo && iconePossible(company.logo) ? `/devis/accepter/${token}/icone` : null,
  });
}

export default async function QuoteClientPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await readView(token);

  if (view.state === "invalid") {
    // Jeton inconnu (jamais envoyé, ou devis supprimé) : la page neutre, rendue ici, dans un document complet (langue,
    // titre « Votre devis » posé par generateMetadata), en 200 comme avant le lot 9 ; jamais indexée ni mise en cache. Pas
    // de notFound() : Next servirait un document d'erreur vide (sans langue ni titre) rempli plus tard par le JavaScript.
    if (!view.company) return <LienInvalide />;
    return <InvalidLink company={view.company} number={view.number} token={token} nouvelleVersion={view.nouvelleVersion === true} corrige={view.corrige === true} />;
  }
  return <ClientSpace view={view} token={token} mode="client" pdfHref={view.pdf ? `/devis/accepter/${token}/pdf` : null} />;
}

/** Lien d'un devis modifié depuis l'envoi, classé « Perdu » ou renvoyé depuis : pas d'impasse, l'entreprise reste joignable. */
function InvalidLink({
  company,
  number,
  token,
  nouvelleVersion,
  corrige,
}: {
  company: AcceptCompany;
  number: string | null;
  token: string;
  nouvelleVersion: boolean;
  corrige: boolean;
}) {
  // Devis corrigé puis renvoyé (décision du patron du 17.11.2026) : la même page, avec des mots qui le disent.
  const renvoye = nouvelleVersion ? texteNouvelleVersion(number, company.name, corrige) : null;
  return (
    <main className="vitrine flex-1 pb-16" style={vitrineStyle(company)}>
      <EnTete company={company} number={number} />
      {/* Colonne étroite alignée sur l'en-tête : le message se lit d'un trait. */}
      <div className={cn(containerClass, "pt-6 lg:pt-10")}>
        <div className="max-w-[720px] space-y-6">
          <TitleBlock title={renvoye?.titre ?? "Ce lien n'est plus valable"} subtitle={number ? `Devis n° ${number}` : null} />
          <Panel>
            <div className="flex items-start gap-3">
              <Link2Off aria-hidden className="mt-0.5 size-5 text-muted" />
              <div className="min-w-0">
                <p className="text-body text-fg">
                  {renvoye?.phrase ?? `${number ? `Le devis n° ${number}` : "Ce devis"} a pu être modifié ou renvoyé depuis : ce lien ne permet plus de le consulter.`}
                </p>
                <p className="mt-1 text-body text-muted">
                  {renvoye?.suite ?? `Demandez-en une nouvelle version à ${company.name} : votre demande lui parvient aussitôt.`}
                </p>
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

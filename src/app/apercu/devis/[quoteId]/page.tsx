import { ChevronLeft, Eye } from "lucide-react";
import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE } from "@/lib/validation";
import { previewView } from "@/quotes/preview";
import { resolveQuoteSite } from "@/quotes/site";
import { ClientSpace, vitrineStyle } from "@/app/devis/accepter/[token]/client-space";
import { containerClass } from "@/app/devis/accepter/[token]/sections";

// « Voir comme le client » : l'espace client du devis tel qu'il partirait maintenant, hors du cadre de l'application.
// Réservé à l'équipe (session exigée par le proxy, revérifiée ici) ; aucune consultation comptée. Seule écriture : la
// localisation de l'adresse du client que l'envoi ferait, pour que l'aperçu montre le même lieu des travaux.

// Une seule lecture du devis par requête, pour le titre de l'onglet et pour la page. L'adresse jamais localisée l'est avant
// cette lecture (sans effet si elle l'a déjà été) : relue après, la vue serait servie par la mémoïsation de fetch.
const readPreview = cache(async (quoteId: string) => {
  const { supabase } = await requireUser();
  // Clé de service seulement pour un devis que l'équipe peut lire (RLS).
  const { data: readable } = UUID_RE.test(quoteId) ? await supabase.from("quotes").select("id").eq("id", quoteId).maybeSingle() : { data: null };
  if (readable) await resolveQuoteSite(createAdminClient(), quoteId);
  return previewView(supabase, quoteId);
});

// Barre du navigateur aux couleurs v3.3 de la page du client, quel que soit le réglage d'Affichage de l'équipe.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f1f2ee" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1113" },
  ],
};

export async function generateMetadata({ params }: { params: Promise<{ quoteId: string }> }): Promise<Metadata> {
  const { quoteId } = await params;
  const preview = await readPreview(quoteId);
  return {
    // Même titre d'onglet que la page du client ; devis introuvable : celui de l'application.
    ...(preview ? { title: `Devis n° ${preview.view.number} de ${preview.view.company.name}` } : {}),
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default async function QuotePreviewPage({ params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  const preview = await readPreview(quoteId);
  if (!preview) notFound();
  const { view, companyId } = preview;
  return (
    <>
      <div className="vitrine border-b border-line bg-surface-2 text-small" style={vitrineStyle(view.company)}>
        <div className={cn(containerClass, "flex items-center justify-between gap-3 py-2")}>
          <p className="flex min-w-0 items-start gap-2 text-fg-2">
            <Eye aria-hidden className="mt-px size-4 shrink-0 text-muted" />
            <span>Aperçu : votre client verra cette page. Rien n&apos;est compté ni envoyé.</span>
          </p>
          <ButtonLink href={`/entreprises/${companyId}/devis/${quoteId}`} size="sm" icon={<ChevronLeft aria-hidden />}>
            Revenir au devis
          </ButtonLink>
        </div>
      </div>
      <ClientSpace view={view} token={`apercu-${quoteId}`} mode="apercu" pdfHref={`/api/devis/${quoteId}/pdf?apercu=1`} />
    </>
  );
}

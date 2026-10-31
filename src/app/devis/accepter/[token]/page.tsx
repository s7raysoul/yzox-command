import { CircleCheck, Download, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import { buttonClass } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { formatAmount } from "@/estimates/numbers";
import { formatDate } from "@/lib/format";
import { ACCEPT_LINK_INVALID, acceptView, expiredMessage } from "@/quotes/accept";
import { AcceptForm } from "./accept-form";

// Page publique du lien d'acceptation : jamais indexée, et le jeton de l'adresse n'est transmis à aucun autre site.
// Description neutre : l'aperçu du lien transféré par le client ne présente pas l'application interne.
export const metadata: Metadata = {
  title: "Acceptation du devis",
  description: "Consultez et acceptez votre devis en ligne.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** Cadre sobre, sans menu : l'en-tête est celui de l'entreprise (logo et nom), pas celui de l'application. */
function Frame({ header, children }: { header?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-5 py-12">
      <div className="w-full max-w-[480px] min-w-0">
        {header && <div className="mb-8 flex flex-col items-center gap-3 text-center">{header}</div>}
        <div className="rounded-panel border border-line bg-surface p-6 sm:p-8">{children}</div>
      </div>
    </main>
  );
}

export default async function AcceptQuotePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await acceptView(token);

  if (view.state === "invalid") {
    return (
      <Frame>
        <h1 className="font-display text-page-sm text-fg">Acceptation du devis</h1>
        <p className="mt-1 text-body text-muted">{ACCEPT_LINK_INVALID}</p>
      </Frame>
    );
  }

  const logo = view.logo ? `data:image/${view.logo.format === "png" ? "png" : "jpeg"};base64,${view.logo.data.toString("base64")}` : null;
  return (
    <Frame
      header={
        <>
          {logo && (
            // Fond blanc dans les deux modes : le logo est vu comme sur le devis imprimé.
            <div className="inline-flex max-w-full rounded-row bg-white p-3 ring-1 ring-line ring-inset">
              {/* eslint-disable-next-line @next/next/no-img-element -- logo privé, transmis dans la page */}
              <img src={logo} alt="" className="block h-auto max-h-16 w-auto max-w-full object-contain" />
            </div>
          )}
          <p className="font-display text-section break-words text-fg">{view.companyName}</p>
        </>
      }
    >
      <h1 className="font-display text-page-sm break-words text-fg">
        Devis n° {view.number} – {view.title}
      </h1>
      <dl className="mt-4 divide-y divide-line border-y border-line">
        <div className="flex items-baseline justify-between gap-4 py-3">
          <dt className="text-body text-fg-2">Total TTC</dt>
          <dd className="font-display text-section whitespace-nowrap text-fg tabular-nums">CHF {formatAmount(view.gross)}</dd>
        </div>
        {view.validUntil && (
          <div className="flex items-baseline justify-between gap-4 py-3">
            <dt className="text-body text-fg-2">Valable jusqu&apos;au</dt>
            <dd className="text-body whitespace-nowrap text-fg tabular-nums">{formatDate(view.validUntil)}</dd>
          </div>
        )}
      </dl>
      {view.pdf && (
        <a href={`/devis/accepter/${token}/pdf`} className={buttonClass({ variant: "secondary", className: "mt-4 w-full" })}>
          <Download aria-hidden />
          Télécharger le devis (PDF)
        </a>
      )}
      <div className="mt-6">
        {view.state === "accepted" ? (
          <Notice tone="success" icon={<CircleCheck aria-hidden />}>
            Ce devis a été accepté le {formatDate(view.acceptedAt)}.
          </Notice>
        ) : view.state === "expired" && view.validUntil ? (
          <Notice tone="warning" icon={<TriangleAlert aria-hidden />}>
            {expiredMessage(view.validUntil)}
          </Notice>
        ) : (
          <AcceptForm token={token} />
        )}
      </div>
    </Frame>
  );
}

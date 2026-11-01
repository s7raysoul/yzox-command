import { Panel } from "@/components/ui/panel";
import type { AcceptCompany, AcceptPresign } from "@/quotes/accept";
import { longDate } from "./sections";

/**
 * Bloc de signature d'un devis ouvert. Avec une signature d'avance, la signature du patron « Pour {entreprise} » est déjà
 * posée à côté du cadre du client (« Bon pour accord ») : au téléphone, elle vient d'abord, en compact. Sans elle, le
 * panneau « Accepter le devis » d'origine. children : le formulaire de signature, ou ses blocs inertes dans l'aperçu.
 */
export function Visa({ company, presign, children }: { company: AcceptCompany; presign: AcceptPresign | null; children: React.ReactNode }) {
  if (!presign) {
    return (
      <Panel id="accepter" title="Accepter le devis" description={`Signez avec le doigt ou la souris : ${company.name} est prévenue aussitôt.`}>
        {children}
      </Panel>
    );
  }
  return (
    <Panel
      id="accepter"
      title="Signer le devis"
      description={`${presign.name} a signé ce devis le ${longDate(presign.at)} pour ${company.name}. Il ne manque que votre signature.`}
    >
      <div className="grid gap-6 sm:grid-cols-2 sm:gap-8">
        <div className="min-w-0">
          <h3 className="text-small font-medium text-fg-2">Pour {company.name}</h3>
          {/* Plaque blanche dans les deux modes : la signature est vue comme sur le devis imprimé. */}
          <div className="mt-1.5 flex rounded-row bg-white p-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- signature figée à l'envoi, transmise dans la page */}
            <img src={presign.src} alt={`Signature de ${presign.name}`} className="block h-12 w-auto max-w-full object-contain object-left sm:h-24" />
          </div>
          <p className="mt-1.5 text-small break-words text-fg-2">{[presign.name, presign.role].filter(Boolean).join(", ")}</p>
        </div>
        <div className="min-w-0">
          <h3 className="text-small font-medium text-fg-2">Bon pour accord</h3>
          <div className="mt-1.5">{children}</div>
        </div>
      </div>
    </Panel>
  );
}

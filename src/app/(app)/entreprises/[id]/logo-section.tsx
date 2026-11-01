import { Panel } from "@/components/ui/panel";
import { LogoUpload } from "./logo-upload";

/** Logo repris en tête des devis de l'entreprise, avec un aperçu (lien signé valable une heure, préparé par la fiche). */
export function LogoSection({ companyId, companyName, hasLogo, previewUrl }: { companyId: string; companyName: string; hasLogo: boolean; previewUrl: string | null }) {
  return (
    <Panel id="logo" title="Logo des devis" description="Il figure en tête de vos devis, en PDF et en Excel. PNG ou JPEG, 2 Mo au maximum.">
      <LogoUpload companyId={companyId} companyName={companyName} hasLogo={hasLogo} previewUrl={previewUrl} />
    </Panel>
  );
}

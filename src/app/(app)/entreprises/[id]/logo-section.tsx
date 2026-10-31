import { Panel } from "@/components/ui/panel";
import { requireUser } from "@/lib/auth";
import { LOGO_BUCKET } from "@/quotes/limits";
import { LogoUpload } from "./logo-upload";

/** Logo repris en tête des devis de l'entreprise, avec un aperçu (lien signé valable une heure). */
export async function LogoSection({ companyId, companyName }: { companyId: string; companyName: string }) {
  const { supabase } = await requireUser();
  const { data: company } = await supabase.from("companies").select("logo_path").eq("id", companyId).maybeSingle();
  const logoPath = company?.logo_path ?? null;
  const preview = logoPath ? (await supabase.storage.from(LOGO_BUCKET).createSignedUrl(logoPath, 3600)).data?.signedUrl ?? null : null;

  return (
    <Panel title="Logo des devis" description="Il figure en tête de vos devis, en PDF et en Excel. PNG ou JPEG, 2 Mo au maximum.">
      <LogoUpload companyId={companyId} companyName={companyName} hasLogo={Boolean(logoPath)} previewUrl={preview} />
    </Panel>
  );
}

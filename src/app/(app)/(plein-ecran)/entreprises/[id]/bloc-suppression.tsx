import { Lock } from "lucide-react";
import { DeleteCompanyButton } from "@/app/(app)/(coque)/entreprises/delete-button";
import { SUPPRESSION_RESERVEE } from "@/app/(app)/(coque)/entreprises/suppression";

/**
 * Le contenu du bloc « Supprimer l'entreprise » : le bouton pour un administrateur, une phrase pour un membre (le serveur refuse
 * de toute façon : deleteCompany). Pièce à part pour que le test dessine les deux vues.
 */
export function BlocSuppression({ admin, name, action }: { admin: boolean; name: string; action: () => Promise<{ error?: string }> }) {
  return (
    <div className="space-y-3 px-[18px] pb-2">
      {admin ? (
        <>
          <p className="text-courant text-encre-2">Sa fiche, ses lettres et offres, ses documents, ses prix, ses devis et son logo sont effacés. Une confirmation est demandée.</p>
          <DeleteCompanyButton action={action} name={name} />
        </>
      ) : (
        <p className="flex items-start gap-2 text-courant font-semibold text-encre-2">
          <Lock aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
          {SUPPRESSION_RESERVEE}
        </p>
      )}
    </div>
  );
}

"use client";

import { RotateCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Bouton } from "@/kit/bouton";
import { useMessage } from "@/kit/message";
import { relancerLeChiffrage } from "@/app/(app)/_bordereau/actions";

// « Relancer le chiffrage » sous la ligne d'une offre dont le dernier chiffrage a échoué (étape 11) : l'action du développeur,
// son refus dit tel quel. L'ancien chiffrage reste affiché en attendant.
export function RelancerChiffrage({ projectId, companyId }: { projectId: string; companyId: string }) {
  const router = useRouter();
  const montrer = useMessage();
  const [pending, startTransition] = useTransition();
  return (
    <div data-ligne className="px-[18px] py-2">
      <Bouton
        taille="compacte"
        variante="secondaire"
        icone={RotateCw}
        enCours={pending}
        onClick={() =>
          startTransition(async () => {
            let r;
            try {
              r = await relancerLeChiffrage(projectId, companyId);
            } catch {
              r = { error: "Pas de réseau : le chiffrage n'a pas été relancé. Réessayez." };
            }
            montrer(r.error ?? r.message ?? "Le chiffrage est relancé.", r.error ? { duree: 8000 } : undefined);
            router.refresh();
          })
        }
      >
        Relancer le chiffrage
      </Bouton>
    </div>
  );
}

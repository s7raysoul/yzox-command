"use client";

import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PHRASE_EN_COURS, PHRASE_NE_REPOND_PAS, suivreLaTache } from "@/architects/suivi";
import { useMessage } from "@/kit/message";
import { Avis } from "@/app/(app)/_outils/avis";
import { getJobStatus } from "@/app/(app)/(coque)/jobs-actions";
import { FindButton } from "./find-button";

/**
 * La recherche de l'e-mail et du téléphone de cette fiche tourne (lancée juste après l'ajout, ou par le bouton) : la fiche le
 * dit et suit la tâche, de plus en plus espacé (3 s au début, puis plus lentement : src/architects/suivi.ts), puis se relit
 * d'elle-même et dit ce qui a été trouvé. Le suivi s'arrête toujours : après la durée maximale d'une recherche plus une marge,
 * ou après quelques réponses vides ou en erreur (session expirée comprise) ; la fiche dit alors « La recherche ne répond pas :
 * réessayez » et le bouton revient.
 */
export function RechercheEnCours({ jobId, creeeLe, architectId, hasEmail }: { jobId: string; creeeLe: string; architectId: string; hasEmail: boolean }) {
  const router = useRouter();
  const montrer = useMessage();
  const [etat, setEtat] = useState<"tourne" | "erreur" | "ne-repond-pas">("tourne");
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let fini = false;
    // Le temps se compte depuis la création de la tâche, pas depuis l'ouverture de la page.
    const debut = new Date(creeeLe).getTime() || Date.now();
    void suivreLaTache({
      lire: () => getJobStatus(jobId),
      attendre: (ms) => new Promise((r) => setTimeout(r, ms)),
      debut,
      arrete: () => fini,
    }).then((f) => {
      if (f.fin === "fini") {
        if (f.message) montrer(f.message);
        router.refresh();
      } else if (f.fin === "erreur") {
        // Dit deux fois : ici tant que la fiche n'est pas relue, puis par le message (la relecture retire ce bloc).
        setErreur(f.erreur);
        setEtat("erreur");
        montrer(f.erreur);
        router.refresh();
      } else if (f.fin === "ne-repond-pas") {
        setEtat("ne-repond-pas");
      }
    });
    return () => {
      fini = true;
    };
  }, [jobId, creeeLe, montrer, router]);

  if (etat === "erreur") return <Avis ton="erreur">{erreur}</Avis>;
  if (etat === "ne-repond-pas") {
    return (
      <div className="flex flex-col gap-2.5">
        <Avis ton="attention">{PHRASE_NE_REPOND_PAS}</Avis>
        <FindButton architectId={architectId} hasEmail={hasEmail} borne />
      </div>
    );
  }
  return (
    <p role="status" className="flex items-start gap-2.5 rounded-champ bg-action-douce px-4 py-3 text-second font-semibold text-action-texte">
      <LoaderCircle aria-hidden className="mt-px size-[18px] shrink-0 animate-spin stroke-2 motion-reduce:animate-none" />
      <span className="min-w-0">{PHRASE_EN_COURS}</span>
    </p>
  );
}

"use client";

import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PHRASE_EN_COURS, PHRASE_NE_REPOND_PAS, delaiDuSuivi, suiteDuSuivi } from "@/architects/suivi";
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
export function RechercheEnCours({ jobId, architectId, hasEmail }: { jobId: string; architectId: string; hasEmail: boolean }) {
  const router = useRouter();
  const montrer = useMessage();
  const [etat, setEtat] = useState<"tourne" | "erreur" | "ne-repond-pas">("tourne");
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let fini = false;
    const debut = Date.now();
    const suivre = async () => {
      let rates = 0;
      for (let n = 0; !fini; n++) {
        await new Promise((r) => setTimeout(r, delaiDuSuivi(n)));
        if (fini) return;
        const s = await getJobStatus(jobId).catch(() => null);
        if (fini) return;
        if (s?.status === "done") {
          if (s.message) montrer(s.message);
          router.refresh();
          return;
        }
        // « Tâche introuvable » (ou session expirée) : une réponse ratée, comme une absence de réponse.
        const introuvable = s?.status === "error" && s.error === "Tâche introuvable.";
        if (s?.status === "error" && !introuvable) {
          // Dit deux fois : ici tant que la fiche n'est pas relue, puis par le message (la relecture retire ce bloc).
          setErreur(s.error ?? "La recherche a échoué.");
          setEtat("erreur");
          montrer(s.error ?? "La recherche a échoué.");
          router.refresh();
          return;
        }
        rates = !s || introuvable ? rates + 1 : 0;
        if (suiteDuSuivi({ depuisMs: Date.now() - debut, ratesDeSuite: rates }) === "ne-repond-pas") {
          setEtat("ne-repond-pas");
          return;
        }
      }
    };
    void suivre();
    return () => {
      fini = true;
    };
  }, [jobId, montrer, router]);

  if (etat === "erreur") return <Avis ton="erreur">{erreur}</Avis>;
  if (etat === "ne-repond-pas") {
    return (
      <div className="flex flex-col gap-2.5">
        <Avis ton="attention">{PHRASE_NE_REPOND_PAS}</Avis>
        <FindButton architectId={architectId} hasEmail={hasEmail} />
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

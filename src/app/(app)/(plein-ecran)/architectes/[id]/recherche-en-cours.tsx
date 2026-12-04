"use client";

import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useMessage } from "@/kit/message";
import { Avis } from "@/app/(app)/_outils/avis";
import { getJobStatus } from "@/app/(app)/(coque)/jobs-actions";

const SUIVI_MS = 3000;

/**
 * La recherche de l'e-mail et du téléphone de cette fiche tourne (lancée juste après l'ajout, ou par le bouton ailleurs) : la
 * fiche le dit, suit la tâche toutes les trois secondes, puis se relit d'elle-même et dit ce qui a été trouvé. Rien à deviner
 * ni à recharger.
 */
export function RechercheEnCours({ jobId }: { jobId: string }) {
  const router = useRouter();
  const montrer = useMessage();
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let fini = false;
    const suivre = async () => {
      while (!fini) {
        await new Promise((r) => setTimeout(r, SUIVI_MS));
        if (fini) return;
        const s = await getJobStatus(jobId).catch(() => null);
        if (s?.status === "done") {
          if (s.message) montrer(s.message);
          router.refresh();
          return;
        }
        if (s?.status === "error") {
          // Dit deux fois : ici tant que la fiche n'est pas relue, puis par le message (la relecture retire ce bloc).
          setErreur(s.error ?? "La recherche a échoué.");
          montrer(s.error ?? "La recherche a échoué.");
          router.refresh();
          return;
        }
      }
    };
    void suivre();
    return () => {
      fini = true;
    };
  }, [jobId, montrer, router]);

  if (erreur) return <Avis ton="erreur">{erreur}</Avis>;
  return (
    <p role="status" className="flex items-start gap-2.5 rounded-champ bg-action-douce px-4 py-3 text-second font-semibold text-action-texte">
      <LoaderCircle aria-hidden className="mt-px size-[18px] shrink-0 animate-spin stroke-2 motion-reduce:animate-none" />
      <span className="min-w-0">Recherche de son e-mail et de son téléphone en cours (environ 30 secondes). La fiche se met à jour toute seule.</span>
    </p>
  );
}

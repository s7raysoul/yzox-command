"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { PHRASE_NE_REPOND_PAS, delaiDuSuivi, suiteDuSuivi } from "@/architects/suivi";
import { getJobStatus, type JobStart } from "./jobs-actions";

const POLL_MS = 3000;

/**
 * Lance une tâche de fond puis suit son avancement jusqu'à la fin.
 * La page est rafraîchie automatiquement quand la tâche se termine.
 * `borne` (la recherche des coordonnées d'une fiche, relancée après « La recherche ne répond pas ») : le suivi s'espace et
 * s'arrête toujours (src/architects/suivi.ts) ; sans lui, rien ne change pour les autres écrans.
 */
export function useJob(onDone?: (fin: { message?: string; sautee?: boolean }) => void, { borne = false }: { borne?: boolean } = {}) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(
    async (start: () => Promise<JobStart>) => {
      setRunning(true);
      setMessage(null);
      setError(null);
      const { jobId, error: startError } = await start();
      if (!jobId) {
        setRunning(false);
        setError(startError ?? "Impossible de lancer la tâche.");
        return;
      }
      // Suivi jusqu'à la fin (ou jusqu'à ce que l'utilisateur quitte la page) ; borné : jusqu'à ce que suiteDuSuivi dise stop.
      const debut = Date.now();
      let rates = 0;
      for (let n = 0; mounted.current; n++) {
        await new Promise((resolve) => setTimeout(resolve, borne ? delaiDuSuivi(n) : POLL_MS));
        const status = await getJobStatus(jobId).catch(() => null);
        if (borne) {
          const introuvable = status?.status === "error" && status.error === "Tâche introuvable.";
          rates = !status || introuvable ? rates + 1 : 0;
          // Une tâche finie se dit finie, même à la limite de la durée : on ne la déclare pas muette (comme suivreLaTache).
          const finie = !introuvable && (status?.status === "done" || status?.status === "error");
          if (!finie && suiteDuSuivi({ depuisMs: Date.now() - debut, ratesDeSuite: rates, enFile: status?.status === "queued" }) === "ne-repond-pas") {
            setRunning(false);
            setError(PHRASE_NE_REPOND_PAS);
            return;
          }
          if (introuvable) continue;
        }
        if (status?.status === "done" || status?.status === "error") {
          setRunning(false);
          setMessage(status.message ?? null);
          setError(status.error ?? null);
          router.refresh();
          // sautee : finie sans rien faire (le message dit pourquoi) ; l'écran ne dit alors jamais « prête ».
          if (status.status === "done") onDone?.({ message: status.message, sautee: status.sautee === true });
          return;
        }
      }
    },
    [router, onDone, borne],
  );

  return { run, running, message, error };
}

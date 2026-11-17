"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { getJobStatus, type JobStart } from "./jobs-actions";

const POLL_MS = 3000;

/**
 * Lance une tâche de fond puis suit son avancement jusqu'à la fin.
 * La page est rafraîchie automatiquement quand la tâche se termine.
 */
export function useJob(onDone?: (fin: { message?: string; sautee?: boolean }) => void) {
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
      // Suivi jusqu'à la fin (ou jusqu'à ce que l'utilisateur quitte la page).
      while (mounted.current) {
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
        const status = await getJobStatus(jobId).catch(() => null);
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
    [router, onDone],
  );

  return { run, running, message, error };
}

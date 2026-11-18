"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { chantiersEnRedaction } from "@/app/(app)/_decisions/gestes-actions";
import { useDecisions } from "@/app/(app)/_decisions/decisions";
import { redactionsFinies } from "@/triage/lettres";

// Étape 9 (N13) : après un « Garder » fait sur l'accueil, la lettre qui se prépare se dit tout de suite (« La lettre
// d'Essai-le-Bourg se prépare… »), et « Vos lettres et offres » la montre d'elle-même quand elle est rédigée ; rien à recharger.
//
// 18.11.2026 : l'accueil ne se relit plus toutes les 5 secondes (chaque relecture relançait toutes les lectures lourdes de
// l'écran, que la base de production fait passer une par une : elles s'empilaient). Toutes les 5 secondes, une seule question
// légère au serveur (la rédaction est-elle finie ? une lecture de table) ; la suivante ne part qu'après la réponse de la
// précédente. L'écran ne se relit qu'une fois par lettre, quand sa rédaction est finie, et jamais pendant qu'une relecture est
// encore en route.

/** Entre deux questions au serveur, et le nombre de questions au plus (3 minutes : la rédaction prend d'ordinaire moins d'une minute). */
const PAUSE_MS = 5_000;
const QUESTIONS_MAX = 36;

export function LettresQuiSePreparent({ dejaLa }: { /** Les chantiers que la lecture montre déjà dans « Vos lettres et offres ». */ dejaLa: readonly string[] }) {
  const router = useRouter();
  const { lettresQuiSePreparent } = useDecisions();
  const attendues = lettresQuiSePreparent.filter((l) => !dejaLa.includes(l.projectId));
  const nombre = attendues.length;
  // Les chantiers attendus, en une clé stable : le suivi ne repart que quand la liste change (une lettre arrivée, un autre « Garder »).
  const cle = attendues.map((l) => l.projectId).join(",");
  const [enRelecture, relire] = useTransition();
  const relectureEnRoute = useRef(false);
  useEffect(() => {
    relectureEnRoute.current = enRelecture;
  }, [enRelecture]);
  useEffect(() => {
    if (!cle) return;
    const chantiers = cle.split(",");
    const relus = new Set<string>();
    let arrete = false;
    let questions = 0;
    let minuteur: ReturnType<typeof setTimeout>;
    const demander = async () => {
      questions += 1;
      // null : la question a manqué (on ne sait pas) ; on ne relit rien, on redemandera.
      const enRedaction = await chantiersEnRedaction(chantiers).catch(() => null);
      if (arrete) return;
      const finies = enRedaction === null ? [] : redactionsFinies(chantiers, enRedaction, relus);
      // Une relecture encore en route les montrera peut-être déjà : on attend la question suivante pour le savoir.
      if (finies.length > 0 && !relectureEnRoute.current) {
        for (const id of finies) relus.add(id);
        relectureEnRoute.current = true;
        relire(() => router.refresh());
      }
      if (questions < QUESTIONS_MAX && relus.size < chantiers.length) minuteur = setTimeout(demander, PAUSE_MS);
    };
    minuteur = setTimeout(demander, PAUSE_MS);
    return () => {
      arrete = true;
      clearTimeout(minuteur);
    };
  }, [cle, router]);
  if (nombre === 0) return null;
  return (
    <p className="flex items-center gap-2.5 px-2 text-courant text-encre-2" aria-live="polite">
      <span aria-hidden className="flex shrink-0 gap-1">
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-2 animate-pulse rounded-full bg-action motion-reduce:animate-none" style={{ animationDelay: `${i * 200}ms` }} />
        ))}
      </span>
      {/* Un seul mot pour la rédaction en cours, partout (page du chantier, carte, bouton) : « se rédige ». */}
      {nombre === 1 ? `La lettre pour ${attendues[0].nom} se rédige… Elle apparaîtra ici d'elle-même.` : `${nombre} lettres se rédigent… Elles apparaîtront ici d'elles-mêmes.`}
    </p>
  );
}

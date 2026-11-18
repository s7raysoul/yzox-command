"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useDecisions } from "@/app/(app)/_decisions/decisions";

// Étape 9 (N13) : après un « Garder » fait sur l'accueil, la lettre qui se prépare se dit tout de suite (« La lettre
// d'Essai-le-Bourg se prépare… »), et la page se relit jusqu'à ce que « Vos lettres et offres » la montre ; rien à recharger.

export function LettresQuiSePreparent({ dejaLa }: { /** Les chantiers que la lecture montre déjà dans « Vos lettres et offres ». */ dejaLa: readonly string[] }) {
  const router = useRouter();
  const { lettresQuiSePreparent } = useDecisions();
  const attendues = lettresQuiSePreparent.filter((l) => !dejaLa.includes(l.projectId));
  const nombre = attendues.length;
  useEffect(() => {
    if (nombre === 0) return;
    // Toutes les 5 s pendant 3 minutes au plus : la rédaction prend d'ordinaire moins d'une minute.
    let n = 0;
    const t = setInterval(() => {
      router.refresh();
      if (++n >= 36) clearInterval(t);
    }, 5_000);
    return () => clearInterval(t);
  }, [nombre, router]);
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

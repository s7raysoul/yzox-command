"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { redactionsDesChantiers } from "@/app/(app)/_decisions/gestes-actions";
import { useDecisions } from "@/app/(app)/_decisions/decisions";
import { suiteDuSuivi, type SuiviDesRedactions } from "@/triage/lettres";

// Étape 9 (N13) : après un « Garder » fait sur l'accueil, la lettre qui se prépare se dit tout de suite (« La lettre
// d'Essai-le-Bourg se prépare… »), et « Vos lettres et offres » la montre d'elle-même quand elle est rédigée ; rien à recharger.
//
// 18.11.2026 : l'accueil ne se relit plus toutes les 5 secondes (chaque relecture relançait toutes les lectures lourdes de
// l'écran, que la base de production fait passer une par une : elles s'empilaient). Toutes les 5 secondes, une seule question
// légère au serveur (où en sont les rédactions de ces chantiers ? une lecture de table) ; la suivante ne part qu'après la
// réponse de la précédente. L'écran se relit chaque fois qu'une rédaction de plus est finie (une lettre écrite ou en échec :
// une relecture ; les lettres d'un chantier gardé pour plusieurs entreprises arrivent une à une), jamais pendant qu'une
// relecture est encore en route, et une dernière fois quand les questions sont épuisées. Un chantier dont plus aucune lettre
// ne se rédige cesse de dire « se rédige… », que sa lettre soit là ou que sa rédaction ait échoué.

/** Entre deux questions au serveur, et le nombre de questions au plus (3 minutes : la rédaction prend d'ordinaire moins d'une minute). */
const PAUSE_MS = 5_000;
const QUESTIONS_MAX = 36;

export function LettresQuiSePreparent({ dejaLa }: { /** Les chantiers que la lecture montre déjà dans « Vos lettres et offres ». */ dejaLa: readonly string[] }) {
  const router = useRouter();
  const { lettresQuiSePreparent } = useDecisions();
  // Les chantiers dont plus aucune lettre ne se rédige (le serveur l'a dit, l'écran a été relu) : ils ne sont plus suivis.
  const [termines, setTermines] = useState<readonly string[]>([]);
  const suivies = lettresQuiSePreparent.filter((l) => !termines.includes(l.projectId));
  // Dites « se rédige… » : celles que « Vos lettres et offres » ne montre pas encore. Un chantier reste suivi tant qu'une de
  // ses lettres se rédige, même si une autre est déjà là.
  const attendues = suivies.filter((l) => !dejaLa.includes(l.projectId));
  const nombre = attendues.length;
  // Les chantiers suivis, en une clé stable : le suivi ne repart que quand la liste change (un autre « Garder », un chantier fini).
  const cle = suivies.map((l) => l.projectId).join(",");
  const [enRelecture, relire] = useTransition();
  const relectureEnRoute = useRef(false);
  useEffect(() => {
    relectureEnRoute.current = enRelecture;
  }, [enRelecture]);
  useEffect(() => {
    if (!cle) return;
    const chantiers = cle.split(",");
    const vu: SuiviDesRedactions = { finies: new Map(), aZero: new Set() };
    let arrete = false;
    let questions = 0;
    let minuteur: ReturnType<typeof setTimeout>;
    const relireLEcran = () => {
      relectureEnRoute.current = true;
      relire(() => router.refresh());
    };
    const demander = async () => {
      questions += 1;
      // null : la question a manqué (on ne sait pas) ; on ne relit rien, on redemandera.
      const etats = await redactionsDesChantiers(chantiers).catch(() => null);
      if (arrete) return;
      const suite = etats === null ? null : suiteDuSuivi(chantiers, etats, vu, relectureEnRoute.current);
      if (suite?.relire) relireLEcran();
      if (suite && suite.termines.length > 0) setTermines((avant) => [...new Set([...avant, ...suite.termines])]);
      if (suite && !suite.encore) return;
      if (questions < QUESTIONS_MAX) minuteur = setTimeout(demander, PAUSE_MS);
      // Questions épuisées (une rédaction bloquée, des réponses manquées) : une dernière relecture, puis plus rien.
      else if (!suite?.relire && !relectureEnRoute.current) relireLEcran();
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

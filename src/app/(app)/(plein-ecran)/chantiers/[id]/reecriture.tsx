"use client";

import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { planRelectures } from "./redactions";

// La réécriture au « Garder » d'une lettre jamais relue de l'ancienne version (décision du patron du 16.11.2026), sur la page
// du chantier et sur la lettre : pendant qu'elle se fait, « La lettre se réécrit… » et la page se relit (comme pendant une
// rédaction) ; ensuite, « Réécrite avec la nouvelle mise en forme. », discret, une seule fois sur cet appareil.

/** « La lettre se réécrit avec la nouvelle mise en forme… », et la page se relit jusqu'à ce qu'elle le soit. */
export function ReecritureEnCours({ className }: { className?: string }) {
  const router = useRouter();
  useEffect(() => {
    // Une réécriture prend souvent moins d'une minute : toutes les 3 s pendant 3 minutes (étape 9, N4), puis le plan des
    // rédactions (10 s, puis 30 s).
    const plan = [...Array.from({ length: 60 }, () => 3_000), ...planRelectures().slice(2)];
    let n = 0;
    let t: ReturnType<typeof setTimeout>;
    const suivante = () => {
      if (n >= plan.length) return;
      t = setTimeout(() => {
        router.refresh();
        suivante();
      }, plan[n++]);
    };
    suivante();
    return () => clearTimeout(t);
  }, [router]);
  return (
    <p className={className} aria-live="polite">
      <span aria-hidden className="mr-2 inline-flex gap-1 align-middle">
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-2 animate-pulse rounded-full bg-action motion-reduce:animate-none" style={{ animationDelay: `${i * 200}ms` }} />
        ))}
      </span>
      La lettre se réécrit avec la nouvelle mise en forme… Elle apparaîtra ici d&apos;elle-même.
    </p>
  );
}

const CLE = (draftId: string, le: string) => `lettre:reecrite:${draftId}:${le}`;

/** « Réécrite avec la nouvelle mise en forme. » : montré une fois (mémoire de l'appareil), puis plus. */
export function ReecriteUneFois({ draftId, le, texte, className }: { draftId: string; le: string; texte: string; className?: string }) {
  const [montrer, setMontrer] = useState(false);
  useEffect(() => {
    let dejaVu = false;
    try {
      dejaVu = localStorage.getItem(CLE(draftId, le)) === "1";
      if (!dejaVu) localStorage.setItem(CLE(draftId, le), "1");
    } catch {}
    // Au prochain dessin : jamais d'état posé pendant l'effet lui-même.
    if (!dejaVu) requestAnimationFrame(() => setMontrer(true));
  }, [draftId, le]);
  if (!montrer) return null;
  return (
    <p className={className} role="status">
      <Sparkles aria-hidden className="mr-1.5 inline size-4 align-[-2px]" />
      {`${texte}.`}
    </p>
  );
}

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { cn } from "@/kit/cn";
import { vientDeLaCarte } from "@/lettres/a-verifier";
import { notesUniques } from "@/lettres/passages";

/**
 * « À vérifier » (D3, étape 9 N2), commun à la lettre et à l'offre : les notes de l'analyse encore vraies (notesEncoreVraies,
 * côté serveur), sans répétition, trois au plus et le reste replié. Elles ne partent pas. Quand l'une demande une information
 * de l'entreprise, « Compléter la carte de … » y mène (l'ancien encadré « À compléter » menait à sa fiche).
 */
export function AVerifier({
  notes: brutes,
  carte = null,
  className = "mx-3 mt-3 lg:mx-0 lg:mt-0",
}: {
  notes: readonly string[];
  /** La carte de l'entreprise (lien avec retour) et « de Charpente » ; null : pas de lien. */
  carte?: { href: string; deNom: string } | null;
  className?: string;
}) {
  const notes = notesUniques(brutes);
  // S'il ne reste rien de vrai, pas de bloc (étape 9, N2).
  if (notes.length === 0) return null;
  const premieres = notes.slice(0, 3);
  const autres = notes.slice(3);
  const completer = carte && notes.some(vientDeLaCarte) ? carte : null;
  return (
    <details className={cn("group/repli rounded-carte bg-carte shadow-carte", className)}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-carte px-[18px] py-3 text-titre-carte font-bold hover:bg-carte-2/60 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">{`À vérifier (${notes.length})`}</span>
        <ChevronDown aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2 transition-transform group-open/repli:rotate-180 motion-reduce:transition-none" />
      </summary>
      <p className="px-[18px] text-second text-encre-2">Notes de l&apos;analyse, pour vous : elles ne partent pas.</p>
      <ul className="list-disc px-[18px] pt-1.5 pb-2 pl-9 text-second leading-normal text-encre-2 marker:text-encre-3">
        {premieres.map((n, i) => (
          <li key={i} className="mb-1">
            {n}
          </li>
        ))}
      </ul>
      {autres.length > 0 && (
        <details className="px-[18px] pb-3">
          <summary className="inline-flex min-h-12 cursor-pointer list-none items-center text-[15px] font-bold text-action-texte hover:underline [&::-webkit-details-marker]:hidden">
            {autres.length > 1 ? `Voir les ${autres.length} autres` : "Voir l'autre"}
          </summary>
          <ul className="list-disc pl-[18px] text-second leading-normal text-encre-2 marker:text-encre-3">
            {autres.map((n, i) => (
              <li key={i} className="mb-1">
                {n}
              </li>
            ))}
          </ul>
        </details>
      )}
      {completer && (
        <Link href={completer.href} className="flex min-h-12 items-center px-[18px] pb-1.5 text-courant font-bold text-action-texte hover:underline">
          {`Compléter la carte ${completer.deNom}`}
        </Link>
      )}
      {autres.length === 0 && !completer && <div className="pb-1.5" />}
    </details>
  );
}

import { CheckCheck } from "lucide-react";
import { LineIllustration } from "@/components/ui/line-illustration";
import { journeeBoucleeTitre } from "@/today/rules";
import type { DayCounts } from "@/today/types";

function count(n: number, one: string, many: string) {
  return `${n} ${n > 1 ? many : one}`;
}

/** « Aujourd'hui : 20 chantiers triés, 3 messages partis, 1 devis envoyé, 2 relances envoyées. », sans les morceaux à zéro. */
export function dayDoneSummary(counts: Pick<DayCounts, "triage_decided_today" | "done_contacts_sent" | "done_quotes_sent" | "done_followups_sent">) {
  const parts = [
    counts.triage_decided_today > 0 && count(counts.triage_decided_today, "chantier trié", "chantiers triés"),
    counts.done_contacts_sent > 0 && count(counts.done_contacts_sent, "message parti", "messages partis"),
    counts.done_quotes_sent > 0 && count(counts.done_quotes_sent, "devis envoyé", "devis envoyés"),
    counts.done_followups_sent > 0 && count(counts.done_followups_sent, "relance envoyée", "relances envoyées"),
  ].filter(Boolean);
  return parts.length > 0 ? `Aujourd'hui : ${parts.join(", ")}.` : "Rien ne vous attend pour l'instant.";
}

/**
 * « Journée bouclée » : à la place de « Maintenant » quand plus rien n'attend ; ce qui a été fait aujourd'hui, en mots (les
 * décomptes de la portée du choix). nom : nom court de l'entreprise choisie (« Journée bouclée pour MS Charpente »), sinon null.
 */
export function DayDone({ counts, nom }: { counts: DayCounts; nom: string | null }) {
  return (
    <section
      aria-labelledby="maintenant-titre"
      className="flex min-w-0 flex-col items-center rounded-panel border border-line-strong bg-surface px-5 py-8 text-center lg:px-6"
    >
      <LineIllustration
        src="/plan/journee-bouclee.svg"
        fallback={
          <span className="grid size-16 place-items-center rounded-full bg-success-soft text-success">
            <CheckCheck className="size-7" aria-hidden />
          </span>
        }
      />
      <h2 id="maintenant-titre" tabIndex={-1} className="mt-4 font-display text-[22px] leading-[26px] text-fg lg:text-[26px] lg:leading-[30px]">
        {journeeBoucleeTitre(nom)}
      </h2>
      <p className="mt-1.5 max-w-md text-body text-fg-2">{dayDoneSummary(counts)}</p>
      <p className="mt-1 max-w-md text-body text-muted">Les nouveaux chantiers arrivent demain matin, après la collecte.</p>
    </section>
  );
}

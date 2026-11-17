import type { AvantSigne } from "@/offers/signe";

// Le message de « C'est signé » sur une lettre partie (finitions du lot 8, vu au navigateur) : la base retire la relance proposée
// avec la signature, l'écran le dit au moment du geste, comme « Gagnée » sur une offre. « Annuler » dit ensuite qu'elle ne revient
// pas (RELANCE_RETIREE, signe-serveur.ts).

/** Un chantier écarté pour l'entreprise : la phrase de la base (20261117460000), mot pour mot, à la place de « Prévoir ». */
export const PLUS_DE_RELANCE_ECARTE = "Ce chantier est écarté : il n'y a plus de relance à prévoir.";

export const RELANCE_RETIREE_SIGNE = "La relance qui était proposée est retirée.";
export const RELANCES_RETIREES_SIGNE = "Les relances qui étaient proposées sont retirées.";

export function messageSigne(message: string | undefined, avant: Pick<AvantSigne, "relancesProposees"> | undefined): string {
  const base = message ?? "C'est signé.";
  const n = avant?.relancesProposees ?? 0;
  return n > 1 ? `${base} ${RELANCES_RETIREES_SIGNE}` : n === 1 ? `${base} ${RELANCE_RETIREE_SIGNE}` : base;
}

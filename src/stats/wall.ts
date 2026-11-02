import type { Material } from "@/brand/material";
import { formatCount } from "@/estimates/numbers";
import { MONTHS, MONTHS_SHORT } from "@/lib/format";
import { formatChf } from "@/offers/outcomes";

// Le mur de l'année (Statistiques) : une assise par mois écoulé, une pierre par affaire gagnée. Module pur, dessiné par
// components/ui/mur.tsx ; les gains viennent de la fonction SQL won_wall.

export type WallWin = { month: number; kind: "devis" | "envoi"; id: string; companyId: string; amount: number; signed: boolean; wonAt: string; title: string };
/** ratio : part de la largeur du mur. */
export type WallStone = WallWin & { key: string; ratio: number; material: Material };
export type WallRow = { month: number; label: string; total: number; ratio: number; stones: WallStone[] };
/** Mois vides consécutifs réunis : « janv. à sept. », months = [1…9]. */
export type WallGap = { months: number[]; label: string };

export function isWallGap(item: WallRow | WallGap): item is WallGap {
  return "months" in item;
}

function gapOf(months: number[]): WallGap {
  const sorted = [...months].sort((a, b) => a - b);
  const first = MONTHS_SHORT[sorted[0] - 1];
  const last = MONTHS_SHORT[sorted[sorted.length - 1] - 1];
  return { months: sorted, label: sorted.length === 1 ? first : `${first} à ${last}` };
}

/** Une assise par mois écoulé (janvier à `currentMonth`), le mois en cours en premier ; les mois sans gain consécutifs forment un WallGap. */
export function buildWall(wins: WallWin[], options: { currentMonth: number; materials: Map<string, Material> }): (WallRow | WallGap)[] {
  const last = Math.min(12, Math.max(1, Math.floor(options.currentMonth)));
  const byMonth = new Map<number, WallWin[]>();
  for (const win of wins) {
    if (win.month < 1 || win.month > last) continue;
    byMonth.set(win.month, [...(byMonth.get(win.month) ?? []), win]);
  }
  const totals = new Map([...byMonth].map(([month, list]) => [month, list.reduce((sum, win) => sum + win.amount, 0)]));
  const max = Math.max(0, ...totals.values());

  const items: (WallRow | WallGap)[] = [];
  let empty: number[] = [];
  for (let month = last; month >= 1; month -= 1) {
    const list = byMonth.get(month);
    if (!list) {
      empty.push(month);
      continue;
    }
    if (empty.length > 0) items.push(gapOf(empty));
    empty = [];
    // Pierres dans l'ordre du gain.
    const stones = [...list]
      .sort((a, b) => a.wonAt.localeCompare(b.wonAt) || a.id.localeCompare(b.id))
      .map((win) => ({
        ...win,
        key: `${win.kind}:${win.id}`,
        ratio: max > 0 ? win.amount / max : 0,
        material: options.materials.get(win.companyId) ?? "generique",
      }));
    const total = totals.get(month) ?? 0;
    items.push({ month, label: MONTHS_SHORT[month - 1], total, ratio: max > 0 ? total / max : 0, stones });
  }
  if (empty.length > 0) items.push(gapOf(empty));
  return items;
}

/** « 2 chantiers, CHF 226'144 HT » ; « Rien encore cette année ». */
export function companyLine(count: number, amount: number): string {
  if (count <= 0) return "Rien encore cette année";
  const amountText = formatChf(amount, { round: true }).replace("CHF ", "CHF ");
  return `${formatCount(count)} chantier${count > 1 ? "s" : ""}, ${amountText} HT`;
}

/** Phrase lue d'une assise : « Octobre : 2 chantiers, CHF 226'144 HT. » */
export function rowSentence(row: WallRow): string {
  const month = MONTHS[row.month - 1];
  return `${month.charAt(0).toUpperCase()}${month.slice(1)} : ${companyLine(row.stones.length, row.total)}.`;
}

/** Phrase lue d'un bloc de mois vides : « De janvier à septembre : aucun chantier gagné. », « Juin : aucun chantier gagné. » */
export function gapSentence(gap: WallGap): string {
  const first = MONTHS[gap.months[0] - 1];
  const last = MONTHS[gap.months[gap.months.length - 1] - 1];
  if (gap.months.length === 1) return `${first.charAt(0).toUpperCase()}${first.slice(1)} : aucun chantier gagné.`;
  return `${/^[aeiou]/.test(first) ? "D'" : "De "}${first} à ${last} : aucun chantier gagné.`;
}

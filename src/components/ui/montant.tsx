import { formatChf } from "@/offers/outcomes";
import { cn } from "./cn";

export type MontantSize = "s" | "m" | "l" | "xl" | "xxl" | "cartouche";

// Chiffres de cote (font-cote) à partir de 20 px seulement ; en dessous, la largeur normale.
const SIZES: Record<MontantSize, string> = {
  s: "text-small font-medium tabular-nums",
  m: "text-body font-medium tabular-nums",
  l: "font-cote text-[20px] leading-[26px]",
  // 24 px à toutes les tailles : 28 px sur ordinateur rivaliserait avec le h1 de 30 px.
  cartouche: "font-cote text-[24px] leading-[30px]",
  xl: "font-cote text-[28px] leading-8",
  xxl: "font-cote text-[44px] leading-[48px]",
};

/**
 * Un montant, toujours avec « HT » ou « TTC » : « CHF 17'915.50 HT » (formatChf, round pour l'arrondi au franc). Jamais coupé :
 * espace insécable après « CHF » et avant la taxe, le tout sur une ligne. La couleur du nombre est celle du parent ; la taxe
 * est en petit, en gris. null : rien n'est rendu.
 */
export function Montant({
  value,
  tax,
  size = "m",
  round = false,
  className,
}: {
  value: number | null | undefined;
  tax: "HT" | "TTC";
  size?: MontantSize;
  round?: boolean;
  className?: string;
}) {
  if (value == null || !Number.isFinite(value)) return null;
  return (
    <span className={cn("whitespace-nowrap", SIZES[size], className)}>
      {formatChf(value, { round }).replace("CHF ", "CHF ")}
      {" "}
      <span className="text-small font-medium tracking-normal text-muted [font-stretch:100%]">{tax}</span>
    </span>
  );
}

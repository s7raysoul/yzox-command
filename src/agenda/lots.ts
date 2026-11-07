// Lots CFC officiels d'un appel d'offres (simap : raw.detail.procurement.bkpCodes) face aux métiers des entreprises
// concernées (module pur) : « Lot CFC 242 : votre métier » ou « Lot d'un autre métier ».

/** Codes d'un texte (« 271/283.2 » : 271 et 283.2), réduits à leurs chiffres ; un code de moins de 2 chiffres est ignoré. */
export function digitCodes(code: string): { text: string; digits: string }[] {
  return code
    .split(/[^0-9.]+/)
    .map((part) => part.replace(/^\.+|\.+$/g, ""))
    .map((text) => ({ text, digits: text.replace(/\D/g, "") }))
    .filter((c) => c.digits.length >= 2);
}

function sameTrade(a: string, b: string) {
  return a.startsWith(b) || b.startsWith(a);
}

/** Un lot est « votre métier » si l'un de ses codes et un code CFC d'une entreprise concernée par le projet commencent l'un
 *  par l'autre (chiffres seuls, au moins 2) : « 242 » et « 24 » oui ; « 23 » et « 242 » non. ownCompanyId : la première
 *  entreprise concernée (ordre reçu : score décroissant) dont un code correspond ; ownCode : le code du lot qui correspond. */
export function lotOwnership(
  codes: { code: string; label: string }[],
  companies: readonly { id: string; cfc: readonly string[] }[],
): { own: boolean; ownCode: string | null; ownCompanyId: string | null } {
  const lotCodes = codes.flatMap((c) => digitCodes(c.code));
  for (const company of companies) {
    const trades = company.cfc.flatMap(digitCodes);
    const match = lotCodes.find((lot) => trades.some((trade) => sameTrade(lot.digits, trade.digits)));
    if (match) return { own: true, ownCode: match.text, ownCompanyId: company.id };
  }
  return { own: false, ownCode: null, ownCompanyId: null };
}

/** Délai d'offre d'un lot d'un autre métier (lotOwnership) : replié, hors des lignes de « Cette semaine » et de l'Agenda. */
export function autreMetier(event: { type: string; lot?: { own: boolean } | null }): boolean {
  return event.type === "delai_offre" && event.lot != null && !event.lot.own;
}

/** Codes CFC officiels d'un marché, lus dans la réponse de simap ([{ code, label: { fr, de… } }]) ; libellé français. */
export function procurementLots(value: unknown): { code: string; label: string }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const { code, label } = item as { code?: unknown; label?: unknown };
    const text = typeof code === "string" ? code.trim() : typeof code === "number" ? String(code) : "";
    if (!text) return [];
    const labels = label && typeof label === "object" ? (label as Record<string, unknown>) : {};
    const name = [labels.fr, labels.de, labels.it, labels.en, label].find((l): l is string => typeof l === "string" && l.trim() !== "");
    return [{ code: text, label: name?.trim() ?? "" }];
  });
}

import { CFC_LABELS, CFC_MATERIAUX_FAUX_PLAFONDS } from "@/lib/referentiels";

/**
 * Groupe CFC d'un poste : le code connu le plus précis dont il dépend (« 214.1 » et « 214.6 » : 214 Charpente ;
 * « 281.6 » : Carrelage (sols)), sinon son code principal sans les décimales. Lu par la page du client et par la coupe.
 * Les sous-codes de matériau des faux-plafonds (283.2, 283.3, 283.4) ne font pas de groupe : « 283.4 » reste sous 283.
 */
export function cfcGroup(cfc: string): { code: string; label: string | null } {
  let best: string | null = null;
  for (const code of Object.keys(CFC_LABELS)) {
    if (CFC_MATERIAUX_FAUX_PLAFONDS.includes(code)) continue;
    if ((cfc === code || cfc.startsWith(`${code}.`) || (cfc.startsWith(code) && !code.includes("."))) && (!best || code.length > best.length)) best = code;
  }
  return best ? { code: best, label: CFC_LABELS[best] } : { code: cfc.split(".")[0], label: null };
}

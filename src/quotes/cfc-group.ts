import { CFC_LABELS, CFC_SANS_GROUPE_DEVIS } from "@/lib/referentiels";

/**
 * Groupe CFC d'un poste : le code connu le plus précis dont il dépend (« 214.1 » et « 214.6 » : 214 Charpente ;
 * « 281.6 » : Carrelage (sols)), sinon son code principal sans les décimales. Lu par la page du client et par la coupe.
 * Les codes de CFC_SANS_GROUPE_DEVIS (matériaux des faux-plafonds, pierre naturelle) ne font pas de groupe :
 * « 283.4 » reste sous 283, « 281.4 » sous 281, « 282.2 » sous CFC 282.
 */
export function cfcGroup(cfc: string): { code: string; label: string | null } {
  let best: string | null = null;
  for (const code of Object.keys(CFC_LABELS)) {
    if (CFC_SANS_GROUPE_DEVIS.includes(code)) continue;
    if ((cfc === code || cfc.startsWith(`${code}.`) || (cfc.startsWith(code) && !code.includes("."))) && (!best || code.length > best.length)) best = code;
  }
  return best ? { code: best, label: CFC_LABELS[best] } : { code: cfc.split(".")[0], label: null };
}

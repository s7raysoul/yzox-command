import { CFC_LABELS } from "@/lib/referentiels";

// Rangement des prix d'une entreprise par code CFC (lot 7b), module pur : un groupe par code principal (« 281 » pour 281.1 et
// 281.6), dans l'ordre où la lecture les donne (triés par code), les prix sans code à la fin.

export type Prix = { id: string; cfc: string | null; designation: string; unit: string | null; unit_price: number; notes: string | null };
export type GroupePrix = { cle: string; titre: string; prix: Prix[] };

/** Le code principal d'un code CFC : « 281 » pour « 281.1 », « 23 » pour « 23 » ; null sans code. */
export function codePrincipal(cfc: string | null | undefined): string | null {
  const net = (cfc ?? "").trim();
  if (!net) return null;
  return net.split(/[.\s]/)[0] || null;
}

/** « 281 Chapes et revêtements de sol », « CFC 299 » quand le code n'a pas de nom connu, « Sans code CFC ». */
export function titreGroupe(code: string | null): string {
  if (!code) return "Sans code CFC";
  const nom = Object.hasOwn(CFC_LABELS, code) ? CFC_LABELS[code] : null;
  return nom ? `${code} ${nom}` : `CFC ${code}`;
}

export function grouperPrix(prix: readonly Prix[]): GroupePrix[] {
  const groupes = new Map<string, GroupePrix>();
  const sansCode: Prix[] = [];
  for (const p of prix) {
    const code = codePrincipal(p.cfc);
    if (!code) {
      sansCode.push(p);
      continue;
    }
    const groupe = groupes.get(code) ?? { cle: code, titre: titreGroupe(code), prix: [] };
    groupe.prix.push(p);
    groupes.set(code, groupe);
  }
  const liste = [...groupes.values()];
  if (sansCode.length) liste.push({ cle: "", titre: titreGroupe(null), prix: sansCode });
  return liste;
}

import { comparer, decimal, diviser, enNombre, enTexte, type Dec } from "@/achats/lecture-facture";

// Les totaux d'un devis reçu (lot « devis reçus ») : la chaîne lignes → rabais → arrondi → hors TVA → TVA → TTC, contrôlée
// en décimales exactes, et le facteur qui ramène leurs prix à ce que l'architecte paierait vraiment, hors TVA. Module pur.
//
// Les formes tenues (deuxième relecture du 11.12.2026) :
//   - les ajustements (rabais généraux, un ou plusieurs, puis l'arrondi) posés AVANT la TVA : lignes − rabais + arrondi = HT ;
//   - ou posés APRÈS la TVA : HT + TVA − rabais + arrondi = TTC (le HT effectif est alors HT × TTC ÷ (HT + TVA)) ;
//   - des lignes TVA comprise (seulement si le taux se lit : sans taux, jamais) : lignes − rabais + arrondi = TTC, et la TVA
//     imprimée est celle comprise dans le TTC ; le HT est TTC − TVA ;
//   - un chapitre qui a ses propres déductions et un sous-total juste : ses lignes reçoivent leur facteur de chapitre
//     (facteursDesChapitres), ses déductions ne pèsent pas sur les autres chapitres.
// Le facteur est inconnu (null) dès qu'un contrôle est en écart ; un facteur nul, négatif ou plus grand que 2 est refusé (en
// écart). Le code dit « les totaux tombent juste », jamais « la lecture est juste ».

const B0 = BigInt(0);
const plus = (a: Dec, b: Dec): Dec => {
  const e = Math.max(a.e, b.e);
  return { v: a.v * BigInt(10) ** BigInt(e - a.e) + b.v * BigInt(10) ** BigInt(e - b.e), e };
};
const oppose = (a: Dec): Dec => ({ v: -a.v, e: a.e });
const moins = (a: Dec, b: Dec): Dec => plus(a, oppose(b));
const fois = (a: Dec, b: Dec): Dec => ({ v: a.v * b.v, e: a.e + b.e });
const absolu = (a: Dec): Dec => (a.v < B0 ? oppose(a) : a);
const ZERO = decimal("0");
const UN = decimal("1");
const CENTIME = decimal("0.01");
const egal = (a: Dec, b: Dec) => comparer(a, b) === 0;
const estZero = (a: Dec) => a.v === B0;
const aux5 = (a: Dec) => fois(diviser(fois(a, decimal("20")), UN, 0), decimal("0.05"));
const auCentime = (a: Dec) => diviser(a, UN, 2);
const dec = (n: number) => decimal(String(n));

/** Deux montants égaux au centime, ou l'un égal à l'autre arrondi aux 5 centimes (l'usage suisse des totaux). */
export function montantsEgaux(calcule: Dec, imprime: Dec): boolean {
  return egal(auCentime(calcule), imprime) || egal(aux5(calcule), imprime);
}

/** Une TVA calculée et la TVA imprimée : à un centime près (un logiciel tronque, un autre arrondit), ou arrondie aux 5 centimes. */
export function tvaEgale(calcule: Dec, imprime: Dec): boolean {
  return comparer(absolu(moins(calcule, imprime)), CENTIME) <= 0 || egal(aux5(calcule), imprime);
}

export type EtatControle = "juste" | "écart" | "absent";
export type ControleTotal = { nom: "lignes" | "chapitre" | "ajustements" | "tva" | "ttc"; etat: EtatControle; detail: string };

/** Un rabais général : en pour-cent, ou en montant, ou les deux (qui doivent alors tomber ensemble). */
export type RabaisGeneral = { pct: Dec | null; montant: Dec | null };

export type EntreeTotaux = {
  /** Somme des éléments qui entrent dans le total, déductions comprises (nette), et sans elles (brute). */
  nette: Dec;
  brute: Dec;
  /** La base du facteur : les lignes sans déductions, chacune × son facteur de chapitre (= brute sans chapitre à déductions). */
  baseFacteur: Dec;
  totalLignes: Dec | null;
  totalHt: Dec | null;
  rabais: readonly RabaisGeneral[];
  arrondi: Dec | null;
  /** Le taux de TVA en pour-cent (8.1), s'il se lit ; sans taux, des lignes ne sont jamais prises pour TTC. */
  tvaPct: Dec | null;
  tvaMontant: Dec | null;
  totalTtc: Dec | null;
};

export type SortieTotaux = {
  controles: ControleTotal[];
  lignesTtc: boolean;
  /** Le total des rabais généraux retirés, et le pour-cent s'il n'y en a qu'un. */
  rabaisMontant: Dec | null;
  rabaisPct: Dec | null;
  facteur: number | null;
  /** Une phrase fermée pour les notes, quand le facteur est refusé ou inconnu. */
  note: string | null;
  /** Les ajustements ont pu être contrôlés (avant ou après la TVA, ou sur des lignes TTC). */
  ajustementJuste: boolean;
};

/** base − chaque rabais (son montant, sinon son pour-cent de ce qui reste) + arrondi ; et le total retiré ; null si un rabais se contredit. */
function ajuster(base: Dec, rabais: readonly RabaisGeneral[], arrondi: Dec | null): { reste: Dec; retire: Dec } | null {
  let reste = base;
  let retire = ZERO;
  for (const r of rabais) {
    const parPct = r.pct ? auCentime(fois(reste, fois(r.pct, CENTIME))) : null;
    if (r.pct && r.montant && !montantsEgaux(fois(reste, fois(r.pct, CENTIME)), r.montant)) return null;
    const m = r.montant ?? parPct ?? ZERO;
    reste = moins(reste, m);
    retire = plus(retire, m);
  }
  return { reste: plus(reste, arrondi ?? ZERO), retire };
}

/** La chaîne des totaux, ses contrôles et le facteur. */
export function controlerTotaux(e: EntreeTotaux): SortieTotaux {
  const { nette, brute, baseFacteur, totalLignes, totalHt, arrondi, tvaMontant, totalTtc } = e;
  const rabais = e.rabais.filter((r) => (r.pct && !estZero(r.pct)) || (r.montant && !estZero(r.montant)));
  const aAjustement = rabais.length > 0 || Boolean(arrondi && !estZero(arrondi));
  const r = e.tvaPct && !estZero(e.tvaPct) ? fois(absolu(e.tvaPct), CENTIME) : null;
  const egalA = (x: Dec, y: Dec | null) => Boolean(y && montantsEgaux(x, y));
  const tvaComprise = (ttc: Dec) => (r ? diviser(fois(ttc, r), plus(UN, r), 4) : null);
  const controles: ControleTotal[] = [];

  // La base des ajustements : le total des positions imprimé, sinon la somme nette des lignes.
  const base = totalLignes ?? nette;
  const avant = ajuster(base, rabais, arrondi);
  const rabaisPct = rabais.length === 1 ? rabais[0].pct : null;
  let rabaisMontant: Dec | null = avant && rabais.length > 0 ? avant.retire : null;

  // Les interprétations, de la plus courante à la plus rare ; chacune se vérifie entièrement. Un rabais en pour-cent se
  // vérifie sur ce qu'il réduit : avant la TVA, le total des lignes ; après, le total TVA comprise.
  type Mode = "ht" | "ht_apres_tva" | "ttc" | null;
  let mode: Mode = null;
  let htReference: Dec | null = null;
  let ajustementJuste = false;
  if (aAjustement) {
    if (avant && totalHt && egal(auCentime(avant.reste), totalHt)) {
      mode = "ht";
      htReference = totalHt;
      ajustementJuste = true;
      controles.push({ nom: "ajustements", etat: "juste", detail: `après ${rabais.length ? "rabais" : "arrondi"} ${enTexte(totalHt)}` });
    } else if (totalHt && tvaMontant && totalTtc && montantsEgaux(base, totalHt)) {
      const apres = ajuster(plus(totalHt, tvaMontant), rabais, arrondi);
      if (apres && montantsEgaux(apres.reste, totalTtc)) {
        mode = "ht_apres_tva";
        // Le HT effectif : le rabais posé sur le TTC porte aussi sur le HT, dans la même proportion.
        htReference = diviser(fois(totalHt, totalTtc), plus(totalHt, tvaMontant), 4);
        rabaisMontant = rabais.length > 0 ? apres.retire : null;
        ajustementJuste = true;
        controles.push({ nom: "ajustements", etat: "juste", detail: `${rabais.length ? "rabais" : "arrondi"} après la TVA : total TTC ${enTexte(totalTtc)}` });
      }
    }
    if (!mode && avant && r && tvaMontant && totalTtc && egal(auCentime(avant.reste), totalTtc) && !egalA(avant.reste, totalHt)) {
      const comprise = tvaComprise(totalTtc)!;
      if (tvaEgale(comprise, tvaMontant)) {
        mode = "ttc";
        htReference = moins(totalTtc, tvaMontant);
        ajustementJuste = true;
        controles.push({ nom: "ajustements", etat: "juste", detail: `${rabais.length ? "rabais" : "arrondi"} sur des lignes TVA comprise : total TTC ${enTexte(totalTtc)}` });
      }
    }
    if (!mode) {
      if (!avant) controles.push({ nom: "ajustements", etat: "écart", detail: "un rabais en pour-cent ne tombe pas sur son montant" });
      else if (!totalHt && !totalTtc) controles.push({ nom: "ajustements", etat: "absent", detail: "ni total hors TVA ni total TTC imprimé" });
      else controles.push({ nom: "ajustements", etat: "écart", detail: `après ajustements ${enTexte(auCentime(avant.reste))}, ${totalHt ? `total hors TVA imprimé ${enTexte(totalHt)}` : `total TTC imprimé ${enTexte(totalTtc!)}`}` });
    }
  } else {
    // Sans ajustement : des lignes TVA comprise, seulement si le taux se lit et que la TVA comprise tombe.
    const comprise = totalTtc ? tvaComprise(totalTtc) : null;
    if (r && tvaMontant && totalTtc && comprise && egalA(base, totalTtc) && !egalA(nette, totalHt) && tvaEgale(comprise, tvaMontant)) {
      mode = "ttc";
      htReference = moins(totalTtc, tvaMontant);
    } else {
      mode = "ht";
      htReference = totalHt;
      if (totalLignes && totalHt && !montantsEgaux(totalLignes, totalHt) && !montantsEgaux(nette, totalHt)) {
        controles.push({ nom: "ajustements", etat: "écart", detail: `total des positions ${enTexte(totalLignes)}, total hors TVA ${enTexte(totalHt)} : un rabais non lu ?` });
      }
    }
  }
  const lignesTtc = mode === "ttc";

  // 1. La somme des éléments : le total des positions (avant ou après les lignes de déduction), sinon le total TTC pour des
  //    lignes TTC sans ajustement, sinon (sans ajustement) le total hors TVA.
  const cibleLignes = totalLignes ?? (mode === "ht_apres_tva" ? totalHt : aAjustement ? null : lignesTtc ? totalTtc : totalHt);
  const ligneControle: ControleTotal = !cibleLignes
    ? { nom: "lignes", etat: "absent", detail: "aucun total des positions imprimé" }
    : egalA(nette, cibleLignes) || egalA(brute, cibleLignes)
      ? { nom: "lignes", etat: "juste", detail: `somme des lignes ${enTexte(auCentime(nette))}${lignesTtc ? " (TVA comprise)" : ""}` }
      : { nom: "lignes", etat: "écart", detail: `somme des lignes ${enTexte(auCentime(nette))}, total imprimé ${enTexte(cibleLignes)}` };
  controles.unshift(ligneControle);

  // 2. La TVA et le total TTC.
  if (r && tvaMontant) {
    if (lignesTtc) {
      const comprise = tvaComprise(totalTtc!)!;
      controles.push(tvaEgale(comprise, tvaMontant)
        ? { nom: "tva", etat: "juste", detail: `TVA ${enTexte(e.tvaPct!)} % comprise` }
        : { nom: "tva", etat: "écart", detail: `TVA ${enTexte(e.tvaPct!)} % comprise dans ${enTexte(totalTtc!)} = ${enTexte(auCentime(comprise))}, imprimée ${enTexte(tvaMontant)}` });
    } else {
      const baseTva = totalHt ?? (aAjustement ? (mode === "ht" && avant ? avant.reste : null) : nette);
      if (baseTva) {
        const calc = fois(baseTva, r);
        controles.push(tvaEgale(calc, tvaMontant)
          ? { nom: "tva", etat: "juste", detail: `TVA ${enTexte(e.tvaPct!)} %` }
          : { nom: "tva", etat: "écart", detail: `TVA ${enTexte(e.tvaPct!)} % de ${enTexte(baseTva)} = ${enTexte(auCentime(calc))}, imprimée ${enTexte(tvaMontant)}` });
      }
    }
  }
  if (!lignesTtc && totalTtc && tvaMontant && mode !== "ht_apres_tva") {
    const baseTva = totalHt ?? (aAjustement ? (avant ? avant.reste : null) : nette);
    if (baseTva) {
      const calc = plus(baseTva, tvaMontant);
      controles.push(egal(auCentime(calc), totalTtc)
        ? { nom: "ttc", etat: "juste", detail: `total TTC ${enTexte(totalTtc)}` }
        : { nom: "ttc", etat: "écart", detail: `${enTexte(baseTva)} + ${enTexte(tvaMontant)} = ${enTexte(auCentime(calc))}, imprimé ${enTexte(totalTtc)}` });
    }
  }

  // 3. Le facteur.
  const enEcart = controles.some((c) => c.etat === "écart");
  let facteur: number | null = null;
  let note: string | null = enEcart ? "un total ne tombe pas juste : leurs prix sont comparés tels qu'imprimés, sans verdict net" : null;
  if (!enEcart && !estZero(baseFacteur)) {
    let f: Dec | null = null;
    if (htReference && (ligneControle.etat === "juste" || ajustementJuste)) f = diviser(htReference, baseFacteur, 6);
    else if (!htReference && !aAjustement) f = diviser(nette, baseFacteur, 6);
    if (f && (comparer(f, ZERO) <= 0 || comparer(f, decimal("2")) > 0)) {
      controles.push({ nom: "ajustements", etat: "écart", detail: `facteur ${enTexte(f)} : des déductions plus grandes que les lignes, ou un total qui ne leur correspond pas` });
      note = "les déductions ou les totaux ne correspondent pas aux lignes : leurs prix sont comparés tels qu'imprimés, sans verdict net";
      f = null;
    }
    facteur = f ? enNombre(f) : null;
  }
  return { controles, lignesTtc, rabaisMontant, rabaisPct, facteur, note, ajustementJuste };
}

/**
 * Le facteur de chaque chapitre qui a ses propres déductions et un sous-total juste : sous-total ÷ ses lignes brutes. Les
 * autres chapitres : 1 (absents de la table). Ses déductions sont alors « absorbées » : elles ne pèsent pas sur le reste.
 */
export function facteursDesChapitres(
  chapitres: readonly { rang: number; controle: EtatControle | null; montant: number | null; hors_total: boolean }[],
  lignes: readonly { chapitre: number | null; sorte: string; montant: number | null; hors_total: boolean }[],
): Map<number, number> {
  const out = new Map<number, number>();
  for (const c of chapitres) {
    if (c.controle !== "juste" || c.montant === null || c.hors_total) continue;
    const siennes = lignes.filter((l) => l.chapitre === c.rang && l.montant !== null && !l.hors_total);
    if (!siennes.some((l) => l.sorte === "deduction")) continue;
    const brute = siennes.filter((l) => l.sorte !== "deduction").reduce((t, l) => plus(t, dec(l.montant!)), ZERO);
    if (estZero(brute)) continue;
    const f = diviser(dec(c.montant), brute, 6);
    if (comparer(f, ZERO) > 0 && comparer(f, UN) <= 0) out.set(c.rang, enNombre(f));
  }
  return out;
}

/** La base du facteur général : les lignes sans déductions, × leur facteur de chapitre. */
export function baseDuFacteur(
  lignes: readonly { chapitre: number | null; sorte: string; montant: number | null; hors_total: boolean }[],
  facteurs: ReadonlyMap<number, number>,
): Dec {
  let base = ZERO;
  for (const l of lignes) {
    if (l.hors_total || l.montant === null || l.sorte === "deduction") continue;
    const fc = l.chapitre !== null ? facteurs.get(l.chapitre) : undefined;
    base = plus(base, fc === undefined ? dec(l.montant) : fois(dec(l.montant), dec(fc)));
  }
  return base;
}

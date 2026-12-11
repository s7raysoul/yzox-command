import { formatAmount, normalizeUnit, parseSwissNumber } from "@/estimates/numbers";
import type { ComparaisonOuverte } from "../_devis-a-comparer/lire";

// « Devis à comparer » : la partie pure des écrans (mots, nombres, filtres, ordre, adresses). Aucune lecture, aucun appel.
// Les types viennent de ce que rendent les actions (`_devis-a-comparer/actions.ts`), jamais du module des devis reçus
// directement : les écrans ne le chargent pas (garde `src/devis-recus/garde.test.ts`). Les phrases (raisons, signaux,
// verdict) viennent du moteur et ne sont jamais réécrites ici ; ce module ne pose que les mots courts décidés par le patron
// (« au même niveau », « plus cher », « beaucoup plus cher ») et l'écart exact.

export type Ouverte = ComparaisonOuverte;
export type LigneEcran = Ouverte["comparaison"]["lignes"][number];
export type VerdictEcran = Ouverte["comparaison"]["verdict"];
export type SensEcran = NonNullable<LigneEcran["sens"]>;
export type CibleEcran = Ouverte["cible"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const estUnId = (x: unknown): x is string => typeof x === "string" && UUID.test(x);

/** La première lettre en majuscule (un nom de chantier cité entre guillemets en tête de phrase). */
export const majuscule = (t: string) => (t ? t.charAt(0).toLocaleUpperCase("fr-CH") + t.slice(1) : t);

/** Le premier texte d'un paramètre d'adresse. */
export const premier = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

// ---------------------------------------------------------------------------------------------------------------------------
// Les nombres.

/** « 2'650.00 » ; jusqu'à 4 décimales sous 1 franc (« 0.0579 »). */
export function chf(x: number): string {
  if (Math.abs(x) >= 1 || x === 0) return formatAmount(x);
  const [ent, dec = ""] = x.toFixed(4).split(".");
  return `${ent}.${dec.replace(/0+$/, "").padEnd(2, "0")}`;
}

/** « +14 % », « −3 % », « 0 % » (le signe moins typographique). */
export const pctSigne = (p: number) => (p === 0 ? "0 %" : `${p > 0 ? "+" : "−"}${Math.abs(p)} %`);

/** « + CHF 650.00 », « − CHF 15.50 ». */
export const chfSigne = (x: number) => (Math.round(x * 100) === 0 ? "CHF 0.00" : `${x > 0 ? "+" : "−"} CHF ${formatAmount(Math.abs(x))}`);

const PAR_UNITE: Record<string, string> = {
  pce: "la pièce",
  m2: "le m²",
  m3: "le m³",
  m: "le mètre",
  h: "l'heure",
  j: "le jour",
  kg: "le kilo",
  t: "la tonne",
  l: "le litre",
  fft: "le forfait",
};

/**
 * L'unité ramenée à sa forme connue, telle que les devis l'impriment : « Pce(s) », « Pièces », « Jours », « m2 » → pce, pce,
 * j, m2. Inconnue : null.
 */
export function uniteConnue(unite: string | null | undefined): string | null {
  const u = (unite ?? "").trim().replace(/\(s\)$/i, "").trim();
  if (!u) return null;
  return normalizeUnit(u) ?? (/s$/i.test(u) ? normalizeUnit(u.slice(0, -1)) : null);
}

/** « la pièce », « le m² », « le forfait » ; une unité inconnue telle qu'imprimée (« par BOU ») ; sans unité : null. */
export function parUniteEnMots(unite: string | null | undefined): string | null {
  const u = (unite ?? "").trim();
  if (!u) return null;
  return PAR_UNITE[uniteConnue(u) ?? ""] ?? `par ${u}`;
}

/** Les unités qu'on propose quand le devis reçu n'en imprime pas (la case garde aussi « Autre »). */
export const UNITES_A_CHOISIR = [
  { valeur: "pce", texte: "La pièce" },
  { valeur: "m2", texte: "Le m²" },
  { valeur: "m", texte: "Le mètre" },
  { valeur: "m3", texte: "Le m³" },
  { valeur: "h", texte: "L'heure" },
  { valeur: "fft", texte: "Le forfait" },
] as const;

/** Un prix tapé à la suisse (« 2'890 », « 12,50 ») ; null s'il ne se lit pas ou s'il est négatif. */
export function prixTape(texte: string): number | null {
  const n = parseSwissNumber(texte.replace(/chf/i, "").trim());
  return n === null || !Number.isFinite(n) || n < 0 ? null : n;
}

/** Une quantité tapée, plus grande que 0. */
export function quantiteTapee(texte: string): number | null {
  const n = parseSwissNumber(texte.trim());
  return n === null || !Number.isFinite(n) || n <= 0 ? null : n;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Les mots du verdict et des lignes (décision du patron du 11.12.2026 : 10 % et 25 %, l'écart exact toujours dit).

export type TonEcran = "action" | "presse" | "neutre";

/** Le mot court d'un sens (« Plus cher »), sans le chiffre. */
export const MOT_DU_SENS: Record<SensEcran, string> = {
  meme_niveau: "Au même niveau",
  plus_cher: "Plus cher",
  beaucoup_plus_cher: "Beaucoup plus cher",
  moins_cher: "Moins cher",
  beaucoup_moins_cher: "Beaucoup moins cher",
};

/** Le mot d'une ligne comparée, avec l'écart exact : « Plus cher, +14 % ». */
export function motDeLaLigne(l: Pick<LigneEcran, "sens" | "ecart">): string | null {
  if (!l.sens || !l.ecart) return null;
  return `${MOT_DU_SENS[l.sens]}, ${pctSigne(l.ecart.pct)}`;
}

/** Le grand titre du verdict : le mot du patron et l'écart exact ; sans verdict net, « Pas encore de verdict ». */
export function titreDuVerdict(v: VerdictEcran): { titre: string; ton: TonEcran } {
  if (!v.net) return { titre: "Pas encore de verdict", ton: "neutre" };
  const p = Math.abs(v.pct);
  switch (v.sens) {
    case "meme_niveau":
      return { titre: `Au même niveau, ${pctSigne(v.pct)}`, ton: "action" };
    case "plus_cher":
      return { titre: `Vous êtes ${p} % plus cher`, ton: "presse" };
    case "beaucoup_plus_cher":
      return { titre: `Vous êtes beaucoup plus cher, ${p} %`, ton: "presse" };
    case "moins_cher":
      return { titre: `Vous êtes ${p} % moins cher`, ton: "action" };
    case "beaucoup_moins_cher":
      return { titre: `Vous êtes beaucoup moins cher, ${p} %`, ton: "action" };
  }
}

/** Le ton d'une ligne comparée : plus cher en orangé, au même niveau ou moins cher en vert. */
export function tonDuSens(sens: SensEcran | null): TonEcran {
  if (!sens) return "neutre";
  return sens === "plus_cher" || sens === "beaucoup_plus_cher" ? "presse" : "action";
}

/** L'état d'une ligne en mots, pour sa pastille. */
export function etatEnMots(l: Pick<LigneEcran, "etat" | "alerte" | "horsVerdict">): { mot: string; ton: TonEcran } {
  if (l.etat === "sans_prix") return { mot: "Vous n'avez pas de prix", ton: "presse" };
  if (l.etat === "a_la_main") return { mot: "À comparer à la main", ton: "neutre" };
  if (l.alerte && l.horsVerdict) return { mot: "Écart très grand, à vérifier", ton: "presse" };
  return { mot: "Comparée", ton: "action" };
}

/** Une ligne en alerte que le patron a confirmée (« c'est bien le même travail »). */
export const confirmee = (l: Pick<LigneEcran, "alerte" | "horsVerdict" | "etat">) => l.etat === "comparee" && Boolean(l.alerte) && !l.horsVerdict;

/** L'écart d'une ligne sur son montant (« + CHF 650.00 sur cette ligne ») ; sans quantité, par unité. */
export function ecartEnMots(l: Pick<LigneEcran, "ecart" | "leur">): string | null {
  if (!l.ecart) return null;
  if (l.ecart.montantFr !== null) return `${chfSigne(l.ecart.montantFr)} sur cette ligne`;
  const par = parUniteEnMots(l.leur.unite);
  return `${chfSigne(l.ecart.prixFr)}${par ? ` ${par}` : ""}`;
}

/** « 12 m² », « 1 pièce » : la quantité de leur ligne, telle qu'imprimée. */
export function quantiteEnMots(q: number | null, unite: string | null): string | null {
  if (q === null) return null;
  const n = Number.isInteger(q) ? String(q) : String(q).replace(/(\.\d*?)0+$/, "$1");
  const u = (unite ?? "").trim();
  if (!u) return n;
  const nu = uniteConnue(u);
  if (nu === "m2") return `${n} m²`;
  if (nu === "m3") return `${n} m³`;
  if (nu === "pce") return `${n} ${q < 2 ? "pièce" : "pièces"}`;
  if (nu === "fft") return q === 1 ? "forfait" : `${n} forfaits`;
  if (nu === "j") return `${n} ${q < 2 ? "jour" : "jours"}`;
  if (nu === "h") return `${n} ${q < 2 ? "heure" : "heures"}`;
  if (nu === "m") return `${n} m`;
  return `${n} ${u}`;
}

/**
 * Leur unité n'est pas imprimée (ou supposée par le code : le drapeau `leur.uniteSupposee`) : son prix demande l'unité qu'il
 * choisit. Un chapitre au forfait porte l'unité « fft » posée par le code : rien à demander (« le forfait » est juste).
 */
export function uniteADemander(l: Pick<LigneEcran, "leur" | "niveau"> & Partial<Pick<LigneEcran, "raison">>): boolean {
  if (l.niveau === "chapitre") return false;
  return !(l.leur.unite ?? "").trim() || l.leur.uniteSupposee === true;
}

/** Ce que vaut son prix, en une ligne grise sous « Vous » : d'où il vient. */
export function origineDuPrix(v: NonNullable<LigneEcran["vous"]>): string {
  switch (v.trace) {
    case "saisi":
      return v.designation ? `Votre prix tapé : ${v.designation}` : "Votre prix tapé";
    case "compose":
      return `Composé de ${v.postes?.length ?? 0} de vos postes`;
    case "devis":
      return `Votre devis : ${v.poste?.designation ?? "un poste"}`;
    case "bibliotheque":
      return `Votre prix posé : ${v.poste?.designation ?? "un poste"}`;
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// Filtres et ordre : rien n'est caché, « Toutes » montre tout ; les autres vues ne font que trier ce qu'on regarde.

export type Filtre = "toutes" | "sans_prix" | "a_la_main" | "comparees";
export type Ordre = "devis" | "poids";

export function compter(lignes: readonly LigneEcran[]): Record<Filtre, number> {
  return {
    toutes: lignes.length,
    sans_prix: lignes.filter((l) => l.etat === "sans_prix").length,
    a_la_main: lignes.filter((l) => l.etat === "a_la_main").length,
    comparees: lignes.filter((l) => l.etat === "comparee").length,
  };
}

export function filtrer(lignes: readonly LigneEcran[], f: Filtre): LigneEcran[] {
  if (f === "toutes") return [...lignes];
  if (f === "comparees") return lignes.filter((l) => l.etat === "comparee");
  return lignes.filter((l) => l.etat === f);
}

/** « Ordre du devis » : leur rang. « Ce qui pèse le plus » : leur montant, du plus grand au plus petit (sans montant à la fin). */
export function ordonner(lignes: readonly LigneEcran[], o: Ordre): LigneEcran[] {
  const copie = [...lignes];
  if (o === "devis") return copie.sort((a, b) => a.rang - b.rang);
  const poids = (l: LigneEcran) => (l.leur.montantNet === null ? -Infinity : Math.abs(l.leur.montantNet));
  return copie.sort((a, b) => poids(b) - poids(a) || a.rang - b.rang);
}

/** Les lignes rangées sous leur chapitre (ordre du devis) : un groupe par chapitre qui se suit. */
export function parChapitre(lignes: readonly LigneEcran[], chapitres: Ouverte["chapitres"]): { titre: string | null; lignes: LigneEcran[] }[] {
  const groupes: { cle: number | null; titre: string | null; lignes: LigneEcran[] }[] = [];
  for (const l of lignes) {
    const dernier = groupes.at(-1);
    if (dernier && dernier.cle === l.chapitre) dernier.lignes.push(l);
    else {
      const c = l.chapitre === null ? null : chapitres.find((x) => x.rang === l.chapitre);
      // Un chapitre au forfait est lui-même l'élément : pas de sous-titre qui redirait son titre.
      const titre = c && l.niveau !== "chapitre" ? [c.numero, c.titre].filter(Boolean).join(" ") || null : null;
      groupes.push({ cle: l.chapitre, titre, lignes: [l] });
    }
  }
  return groupes.map(({ titre, lignes: ls }) => ({ titre, lignes: ls }));
}

// ---------------------------------------------------------------------------------------------------------------------------
// Les adresses.

// « /a-comparer », pas « /devis-a-comparer » : le proxy range toute adresse qui commence par « /devis » dans l'espace du client
// (src/lib/chemins-client.ts, cheminDevis) et y répond par la page neutre.
export const LISTE = "/a-comparer";
export const NOUVEAU = "/a-comparer/nouveau";
export const PRIX_DES_AUTRES = "/a-comparer/prix-des-autres";

/** La page d'un devis reçu, sur une comparaison (c) ; `suivi` : la tâche à suivre pendant le rapprochement. */
export function adresseDuDevis(devisId: string, o: { c?: string | null; suivi?: string | null } = {}): string {
  const p = new URLSearchParams();
  if (o.c) p.set("c", o.c);
  if (o.suivi) p.set("suivi", o.suivi);
  const q = p.toString();
  return `${LISTE}/${devisId}${q ? `?${q}` : ""}`;
}

/** Le dépôt, venu d'un chantier ou d'une fiche d'architecte (le retour y ramène ; le chantier est relié au dépôt). */
export function adresseDuDepot(o: { chantier?: string | null; depuis?: string | null } = {}): string {
  const p = new URLSearchParams();
  if (o.chantier) p.set("chantier", o.chantier);
  if (o.depuis) p.set("depuis", o.depuis);
  const q = p.toString();
  return `${NOUVEAU}${q ? `?${q}` : ""}`;
}

/** Venu de la fiche d'un architecte (« depuis=architecte:<id> ») : son identifiant, à relier au devis déposé ; sinon null. */
export function architecteDuDepot(depuis: string): string | null {
  const m = /^architecte:([0-9a-f-]{36})$/i.exec(depuis ?? "");
  return m && estUnId(m[1]) ? m[1] : null;
}

/** D'où l'on vient (« depuis ») : seulement une fiche de chantier ou d'architecte, jamais une adresse libre. */
export function retourDuDepot(depuis: string, chantier: string | null): { href: string; label: string } {
  const m = /^architecte:([0-9a-f-]{36})$/i.exec(depuis);
  if (m && estUnId(m[1])) return { href: `/architectes/${m[1]}`, label: "Architecte" };
  if (chantier && estUnId(chantier)) return { href: `/chantiers/${chantier}`, label: "Chantier" };
  return { href: LISTE, label: "Devis à comparer" };
}

export function adressePrixDesAutres(o: { entreprise?: string | null; q?: string; page?: number }): string {
  const p = new URLSearchParams();
  if (o.entreprise) p.set("entreprise", o.entreprise);
  if (o.q) p.set("q", o.q);
  if (o.page) p.set("page", String(o.page));
  const s = p.toString();
  return `${PRIX_DES_AUTRES}${s ? `?${s}` : ""}`;
}

/** Le nom de la cible : « Vos prix posés, Menuiserie » ou « Votre devis « … » ». */
export function nomDeLaCible(cible: CibleEcran, entreprise: string, devis?: string | null): string {
  return cible === "devis" ? `Votre devis${devis ? ` « ${devis} »` : ""}, ${entreprise}` : `Vos prix posés, ${entreprise}`;
}

/** « 26 mars 2026 » depuis AAAA-MM-JJ. */
export function dateEnMots(iso: string | null | undefined): string | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null;
  const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  return `${Number(iso.slice(8, 10))} ${MOIS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
}

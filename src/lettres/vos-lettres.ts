import { shortDate, todayZurich } from "@/lib/format";
import { lienDeuxiemeLettre, nomDeLaRelance, nomDeLaRelanceEnPhrase } from "./deuxieme-lettre";
import { deNom } from "./mots";
import { lienDepuisLaListe } from "./retour";

// La carte « Vos lettres et offres » de l'accueil (lot 4, variante 1 choisie par le patron) : module pur. Une seule lecture,
// lettres_et_offres (migration 20261116120000) : le nombre d'une famille est le nombre de ses lignes, et la phrase du haut
// compte avec les mêmes nombres. Une famille vide ne s'affiche pas ; un appui sur une famille d'une seule ligne mène droit à
// elle, sinon à la liste courte de ses lignes.

/**
 * Une ligne de lettres_et_offres. Les types générés disent toutes les colonnes non nulles, à tort : chaque famille ne remplit
 * que les siennes (passages_lettre, bordereau et bordereau_raison pour une offre ; relire_sorte pour « Lettres à relire » ;
 * partie_sorte pour « Est-elle partie ? ») ; ici, elles sont dites telles que la base les rend.
 */
export type LigneLettres = {
  famille: string;
  famille_ordre: number;
  rang: number;
  /** Vide pour une relance de devis (« Est-elle partie ? », partie_sorte = 'relance_devis') : ce n'est pas une lettre. */
  draft_id: string | null;
  /** Vide pour la relance d'un devis sans chantier. */
  project_id: string | null;
  company_id: string;
  nom_court: string | null;
  commune: string | null;
  titre_court: string | null;
  kind: string;
  canal: string | null;
  manque: string[] | null;
  ouverte_le: string | null;
  envoi_non_confirme: boolean | null;
  remise: string | null;
  prix_sans_valeur: number | null;
  pieces_manquantes: number | null;
  pieces: string[] | null;
  envoye_le: string | null;
  depose_le: string | null;
  relance_le: string | null;
  relance_proposee: boolean | null;
  /** Les passages de la lettre (Word, ou d'accompagnement d'une offre) selon la base (holes_lettre). */
  passages_lettre: number | null;
  /** L'état du bordereau d'une offre et sa raison en clair. */
  bordereau: string | null;
  bordereau_raison: string | null;
  /** « appel » ou « lettre », pour une ligne de « Lettres à relire ». */
  relire_sorte: string | null;
  /**
   * « relance » : une relance réservée dont l'envoi n'est pas confirmé, dans « Est-elle partie ? » (sinon la lettre) ;
   * « relance_devis » : la relance d'un devis (quote_id rempli, draft_id vide).
   */
  partie_sorte: string | null;
  /** Le devis d'une relance de devis (sinon vide). */
  quote_id?: string | null;
  /** Son numéro (« 2026-001 »), rendu par la base (migration 20261116220000) ; absent : on ne le dit pas. */
  devis_numero?: string | null;
  /** Ce qui manque à la carte de l'entreprise pour que la lettre parte (draft_readiness.carte_manques). */
  carte_manques?: string[] | null;
  /**
   * La deuxième lettre par la poste de la ligne (migration 20261117330000 : relance_sorte et partie_sorte valent alors
   * 'relance_postale') ; absente avec la base d'avant.
   */
  relance_postale_id?: string | null;
  relance_sorte?: string | null;
  /** Son numéro (2 : la deuxième lettre, 3 : la troisième…), rendu par la base (20261117340000) ; absent : 2. */
  relance_postale_numero?: number | null;
};

/** Le numéro de la lettre de relance d'une ligne (la base ; 2 avant sa migration). */
const numeroDe = (l: { relance_postale_numero?: number | null }) => l.relance_postale_numero ?? 2;

/** Une ligne qui parle d'une deuxième lettre par la poste (à compléter, à imprimer, ou imprimée : est-elle postée ?). */
export const estDeuxiemeLettre = (l: { relance_postale_id?: string | null }): l is { relance_postale_id: string } => Boolean(l.relance_postale_id);

/** Une ligne « Est-elle partie ? » qui parle d'une relance, pas de la lettre. */
const estRelance = (l: { partie_sorte?: string | null }) => l.partie_sorte === "relance";

/**
 * Le dernier chiffrage d'une offre a échoué, l'ancien reste affiché (lettres_et_offres.bordereau = 'dernier_echec', migration
 * 20261116230000) : lu comme facultatif, la base d'avant ne le rend pas.
 */
export const estDernierEchec = (l: { bordereau?: string | null; bordereau_raison?: string | null }) => l.bordereau === "dernier_echec" && Boolean(l.bordereau_raison?.trim());

/** Une ligne « Est-elle partie ? » qui parle de la relance d'un devis : pas une lettre, pas d'écran de lettre. */
export const estRelanceDevis = (l: { partie_sorte?: string | null }) => l.partie_sorte === "relance_devis";

/** La clé d'une ligne (une relance de devis n'a pas de lettre). */
export const cleLigne = (l: Pick<LigneLettres, "famille" | "draft_id"> & { quote_id?: string | null; relance_postale_id?: string | null }) =>
  l.relance_postale_id ? `${l.famille}:relance-${l.relance_postale_id}` : `${l.famille}:${l.draft_id ?? `devis-${l.quote_id ?? ""}`}`;

/** Un appel (lettre par téléphone), d'après la base (relire_sorte). */
const estAppel = (l: Pick<LigneLettres, "relire_sorte">) => l.relire_sorte === "appel";

export const FAMILLES = ["lettres_a_relire", "est_elle_partie", "offres_a_preparer", "lettres_a_imprimer", "a_relancer"] as const;
export type Famille = (typeof FAMILLES)[number];

export const TITRES_FAMILLE: Record<Famille, string> = {
  lettres_a_relire: "Lettres à relire",
  est_elle_partie: "Est-elle partie ?",
  offres_a_preparer: "Offres à préparer",
  lettres_a_imprimer: "Lettres à imprimer",
  a_relancer: "À relancer",
};

export function estFamille(v: unknown): v is Famille {
  return typeof v === "string" && (FAMILLES as readonly string[]).includes(v);
}

/** Les familles non vides, dans l'ordre de la base, chacune avec ses lignes (triées par rang). */
export function parFamille(lignes: readonly LigneLettres[]): { famille: Famille; lignes: LigneLettres[] }[] {
  const groupes = new Map<Famille, LigneLettres[]>();
  for (const l of lignes) {
    if (!estFamille(l.famille)) continue;
    const g = groupes.get(l.famille) ?? [];
    g.push(l);
    groupes.set(l.famille, g);
  }
  return FAMILLES.filter((f) => groupes.has(f)).map((famille) => ({ famille, lignes: [...groupes.get(famille)!].sort((a, b) => a.rang - b.rang) }));
}

/** Les nombres de chaque famille (le nombre de ses lignes). */
export function nombresParFamille(lignes: readonly LigneLettres[]): Record<Famille, number> {
  const n = Object.fromEntries(FAMILLES.map((f) => [f, 0])) as Record<Famille, number>;
  for (const l of lignes) if (estFamille(l.famille)) n[l.famille]++;
  return n;
}

/**
 * Le total de la carte : chaque lettre ou offre une fois. Une offre à préparer dont la relance est due est dans deux familles
 * (« Offres à préparer » et « À relancer », 20261117460000) : deux lignes, une offre. Une deuxième lettre par la poste et la
 * relance d'un devis gardent leur ligne à elles (comme avant).
 */
export function nombreDeLettresEtOffres(lignes: readonly (Pick<LigneLettres, "famille" | "draft_id"> & { quote_id?: string | null; relance_postale_id?: string | null })[]): number {
  return new Set(lignes.filter((l) => estFamille(l.famille)).map((l) => cleLigne(l).slice(l.famille.length + 1))).size;
}

/** L'adresse d'une ligne : la lettre, l'offre (ou « Elle est partie ? » sur la lettre), les lettres à imprimer, les relances. */
export function lienLigne(l: Pick<LigneLettres, "famille" | "kind" | "project_id" | "company_id"> & Partial<Pick<LigneLettres, "partie_sorte" | "relance_postale_id" | "quote_id">>): string {
  const offre = l.kind === "offre";
  // La deuxième lettre par la poste : son écran (à compléter, ou « est-elle postée ? ») ; à imprimer : avec les autres.
  if (estDeuxiemeLettre(l) && l.project_id && l.famille !== "lettres_a_imprimer") return lienDeuxiemeLettre(l.project_id, l.company_id, l.relance_postale_id);
  const ecran = `/chantiers/${l.project_id}/${offre ? "offre" : "lettre"}/${l.company_id}?depuis=accueil`;
  switch (l.famille) {
    case "est_elle_partie":
      // La relance d'un devis (étape 10) : elle se confirme sur la page du devis, qui ouvre sa relance (« La relance est-elle
      // partie ? », « Oui, elle est partie » / « Renvoyer ») ; aucun écran de lettre. Lot 8 : plus par À valider.
      if (estRelanceDevis(l)) return l.quote_id ? `/chantiers/devis/${encodeURIComponent(l.quote_id)}?relance=1&depuis=accueil` : "/lettres-et-offres?famille=est_elle_partie";
      // Une relance : l'écran de la lettre pose lui-même « La relance : est-elle partie ? » ; jamais la question de la lettre.
      return offre || estRelance(l) ? ecran : `${ecran}&partie=1`;
    case "lettres_a_imprimer":
      return "/lettres-a-imprimer";
    case "a_relancer":
      // Étape 9 (N6), lot 8 : la relance d'une lettre ou d'une offre se lit, se corrige, part ou s'écarte sur son écran.
      return ecran;
    default:
      return ecran;
  }
}

/** L'adresse d'une famille : sa seule ligne, sinon la liste courte de ses lignes. */
export function lienFamille(famille: Famille, lignes: readonly LigneLettres[]): string {
  if (famille === "lettres_a_imprimer") return "/lettres-a-imprimer";
  if (lignes.length === 1) return lienLigne(lignes[0]);
  return `/lettres-et-offres?famille=${famille}`;
}

/** La même adresse, appuyée sur la page « Vos lettres et offres » : le rond retour de ce qui s'ouvre y ramène. */
export function lienFamilleDepuisLaListe(famille: Famille, lignes: readonly LigneLettres[]): string {
  if (famille === "lettres_a_imprimer") return "/lettres-a-imprimer";
  if (lignes.length === 1) return lienDepuisLaListe(lienLigne(lignes[0]), "/lettres-et-offres");
  return `/lettres-et-offres?famille=${famille}&depuis=liste`;
}

/** L'adresse d'une ligne dans la liste d'une famille : sa lettre, son offre ou son devis ramène à cette liste (N19). */
export function lienLigneDansLaFamille(l: LigneLettres, famille: Famille, depuis: string | null): string {
  return lienDepuisLaListe(lienLigne(l), `/lettres-et-offres?famille=${famille}${depuis === "liste" ? "&depuis=liste" : ""}`);
}

const pluriel = (n: number, un: string, plusieurs: string) => (n > 1 ? plusieurs : un);

/** Le titre d'une famille sur la carte : « Offre à préparer : Montreux » pour une seule offre, sinon le nom de la famille. */
export function titreFamille(famille: Famille, lignes: readonly LigneLettres[]): string {
  if (famille === "offres_a_preparer" && lignes.length === 1) return `Offre à préparer${lignes[0].commune ? ` : ${lignes[0].commune}` : ""}`;
  // Un appel n'est pas une lettre (G15).
  if (famille === "lettres_a_relire" && lignes.length === 1) return estAppel(lignes[0]) ? "Appel à préparer" : "Lettre à relire";
  if (famille === "lettres_a_relire" && lignes.every(estAppel)) return "Appels à préparer";
  if (famille === "lettres_a_imprimer" && lignes.length === 1 && estDeuxiemeLettre(lignes[0])) return `${nomDeLaRelance(numeroDe(lignes[0]))} à imprimer`;
  if (famille === "lettres_a_imprimer" && lignes.length === 1) return "Lettre à imprimer";
  if (famille === "est_elle_partie" && lignes.length === 1 && estRelance(lignes[0])) return "Relance : est-elle partie ?";
  if (famille === "est_elle_partie" && lignes.length === 1 && estDeuxiemeLettre(lignes[0])) return `${nomDeLaRelance(numeroDe(lignes[0]))} : est-elle postée ?`;
  if (famille === "est_elle_partie" && lignes.length === 1 && estRelanceDevis(lignes[0])) return titreRelanceDevis(lignes[0]);
  if (famille === "est_elle_partie" && lignes.every(estRelanceDevis)) return "Relances de devis : sont-elles parties ?";
  return TITRES_FAMILLE[famille];
}

/** « Relance du devis n° 2026-001 : est-elle partie ? » (sans numéro lu : « Relance du devis : est-elle partie ? »). */
export function titreRelanceDevis(l: Pick<LigneLettres, "devis_numero">): string {
  return `Relance du devis${l.devis_numero ? ` n° ${l.devis_numero}` : ""} : est-elle partie ?`;
}

/** La ligne sous le titre d'une famille, avec les colonnes de la lecture (jamais un nombre d'ailleurs). */
export function detailFamille(famille: Famille, lignes: readonly LigneLettres[], aujourdhui = todayZurich()): string {
  const communes = [...new Set(lignes.map((l) => l.commune).filter((c): c is string => Boolean(c)))].slice(0, 2);
  const lieux = communes.join(" · ");
  switch (famille) {
    case "lettres_a_relire": {
      const aCompleter = lignes.filter((l) => (l.manque ?? []).length > 0).length;
      // Une seule lettre retenue par la carte de l'entreprise (étape 11, la base : manque « carte ») : le dire tel quel.
      if (lignes.length === 1 && (lignes[0].manque ?? []).includes("carte")) return [lieux, "carte de l'entreprise à compléter"].filter(Boolean).join(" · ");
      // Un appel ne « part » pas : il est à préparer (« Appel à préparer », migration 20261116180000).
      const fin = lignes.every(estAppel) ? (lignes.length > 1 ? "appels à préparer" : "appel à préparer") : lignes.length > 1 ? "prêtes à partir" : "prête à partir";
      return [lieux, aCompleter > 0 ? `${aCompleter} à compléter` : fin].filter(Boolean).join(" · ");
    }
    case "est_elle_partie": {
      const l = lignes[0];
      if (lignes.length > 1) return lieux;
      if (estRelance(l)) return [l.commune, "relance, envoi non confirmé"].filter(Boolean).join(" · ");
      if (estDeuxiemeLettre(l)) return [l.commune, `${nomDeLaRelanceEnPhrase(numeroDe(l))} imprimée, pas encore dite postée`].filter(Boolean).join(" · ");
      if (estRelanceDevis(l)) return [l.nom_court, l.commune, "relance du devis, envoi non confirmé"].filter(Boolean).join(" · ");
      if (l.envoi_non_confirme) return [l.commune, "envoi non confirmé"].filter(Boolean).join(" · ");
      return [l.commune, l.ouverte_le ? `ouverte dans la messagerie le ${shortDate(l.ouverte_le, aujourdhui)}` : null].filter(Boolean).join(" · ");
    }
    case "offres_a_preparer": {
      if (lignes.length > 1) {
        const prochaine = lignes[0].remise ? shortDate(lignes[0].remise, aujourdhui) : null;
        return [lieux, prochaine ? `première remise le ${prochaine}` : null].filter(Boolean).join(" · ");
      }
      const l = lignes[0];
      const prix = l.prix_sans_valeur ?? 0;
      const pieces = l.pieces_manquantes ?? 0;
      return [
        l.nom_court,
        l.remise ? `remise le ${shortDate(l.remise, aujourdhui)}` : null,
        prix > 0 ? `${prix} prix à compléter` : null,
        pieces > 0 ? `${pieces} ${pluriel(pieces, "pièce", "pièces")} à fournir` : null,
        (l.passages_lettre ?? 0) > 0 ? `${l.passages_lettre} ${pluriel(l.passages_lettre ?? 0, "passage", "passages")} dans la lettre` : null,
        // Le dernier chiffrage a échoué (migration 20261116230000, état facultatif) : la raison de la base, telle quelle.
        estDernierEchec(l) ? l.bordereau_raison : null,
      ]
        .filter(Boolean)
        .join(" · ");
    }
    case "lettres_a_imprimer":
      return lignes.length > 1 ? `Un seul PDF pour les ${lignes.length}` : [lignes[0].commune, "à imprimer, puis poster"].filter(Boolean).join(" · ");
    case "a_relancer": {
      const l = lignes[0];
      const depuis = l.depose_le ?? l.envoye_le;
      if (lignes.length > 1) return lieux;
      // La deuxième lettre dans « À relancer » : un passage ou le destinataire retient son impression (la base).
      if (estDeuxiemeLettre(l)) return [l.commune, `${nomDeLaRelanceEnPhrase(numeroDe(l))} à compléter`].filter(Boolean).join(" · ");
      return [l.commune, l.relance_proposee ? "relance proposée à relire" : depuis ? `sans réponse depuis le ${shortDate(depuis, aujourdhui)}` : null].filter(Boolean).join(" · ");
    }
  }
}

/** Ce que dit une ligne seule dans la liste courte, sans répéter sa commune (son titre). */
export function detailLigne(famille: Famille, l: LigneLettres, aujourdhui = todayZurich()): string {
  const d = detailFamille(famille, [l], aujourdhui);
  return l.commune && d.startsWith(`${l.commune} · `) ? d.slice(l.commune.length + 3) : d === l.commune ? "" : d;
}

/** Une ligne d'une famille, dans la liste courte : son titre et sa précision. */
export function titreLigne(l: LigneLettres): { titre: string; detail: string } {
  const titre = l.commune ?? l.titre_court ?? "Chantier";
  return { titre, detail: [l.nom_court, l.titre_court && l.titre_court !== titre ? l.titre_court : null].filter(Boolean).join(" · ") };
}

/**
 * La phrase du haut, avec les mêmes nombres que la carte : « 2 lettres à relire, 1 offre à préparer, 3 lettres à imprimer et 1
 * relance. » ; null s'il n'y a rien. Le premier morceau en gras.
 */
export function phraseLettres(n: Record<Famille, number>, appels = 0, devis = 0): { fort: string; suite: string } | null {
  const parts: string[] = [];
  // Que des appels parmi les lettres à relire (étape 10) : « 1 appel à préparer », jamais « 1 lettre à relire ».
  const queDesAppels = n.lettres_a_relire > 0 && appels >= n.lettres_a_relire;
  if (n.lettres_a_relire) parts.push(queDesAppels ? `${n.lettres_a_relire} ${pluriel(n.lettres_a_relire, "appel", "appels")} à préparer` : `${n.lettres_a_relire} ${pluriel(n.lettres_a_relire, "lettre", "lettres")} à relire`);
  // Les relances de devis de « Est-elle partie ? » ne sont pas des lettres (étape 10) : dites à part.
  const lettresPeutEtre = n.est_elle_partie - devis;
  if (lettresPeutEtre > 0) parts.push(`${lettresPeutEtre} ${pluriel(lettresPeutEtre, "lettre peut-être partie", "lettres peut-être parties")}`);
  if (devis > 0) parts.push(`${devis} ${pluriel(devis, "relance de devis peut-être partie", "relances de devis peut-être parties")}`);
  if (n.offres_a_preparer) parts.push(`${n.offres_a_preparer} ${pluriel(n.offres_a_preparer, "offre", "offres")} à préparer`);
  if (n.lettres_a_imprimer) parts.push(`${n.lettres_a_imprimer} ${pluriel(n.lettres_a_imprimer, "lettre", "lettres")} à imprimer`);
  if (n.a_relancer) parts.push(`${n.a_relancer} ${pluriel(n.a_relancer, "relance", "relances")}`);
  if (parts.length === 0) return null;
  const [premier, ...reste] = parts;
  const suite = reste.length === 0 ? "." : reste.length === 1 ? ` et ${reste[0]}.` : `, ${reste.slice(0, -1).join(", ")} et ${reste[reste.length - 1]}.`;
  return { fort: premier.charAt(0).toUpperCase() + premier.slice(1), suite };
}

/**
 * La phrase courte de l'accueil (G14) : la première famille (« 2 lettres à relire ») et, s'il y en a, l'offre à préparer
 * (étape 7 : « 2 lettres à relire et 1 offre à préparer. ») ; la carte dit les autres.
 */
export function phraseLettresCourte(n: Record<Famille, number>, appels = 0, devis = 0): { fort: string; suite: string } | null {
  const p = phraseLettres(n, appels, devis);
  const queDesAppels = n.lettres_a_relire > 0 && appels >= n.lettres_a_relire;
  if (!p) return null;
  const offres = n.offres_a_preparer;
  const premiereEstOffre = !n.lettres_a_relire && !n.est_elle_partie && offres > 0;
  // Des lettres à relire et des offres : « 2 lettres et 1 offre à préparer » (deux lignes au plus au téléphone).
  if (offres > 0 && n.lettres_a_relire > 0) {
    const mot = queDesAppels ? pluriel(n.lettres_a_relire, "appel", "appels") : pluriel(n.lettres_a_relire, "lettre", "lettres");
    return { fort: `${n.lettres_a_relire} ${mot}`, suite: ` et ${offres} ${pluriel(offres, "offre", "offres")} à préparer.` };
  }
  if (offres > 0 && !premiereEstOffre) return { fort: p.fort, suite: ` et ${offres} ${pluriel(offres, "offre", "offres")} à préparer.` };
  return { fort: p.fort, suite: "." };
}

/** Comment part une lettre (G15) : un mot, et la sorte d'icône (l'écran choisit l'icône). */
export function commentPart(canal: string | null): { mot: string; sorte: "email" | "courrier" | "telephone" } {
  if (canal === "courrier") return { mot: "À poster", sorte: "courrier" };
  if (canal === "telephone") return { mot: "À appeler", sorte: "telephone" };
  return { mot: "À envoyer", sorte: "email" };
}

/** « L'attestation des impôts de FS Carrelage expire le 30 novembre » ; « est expirée depuis le … » ; null sans attestation. */
export function texteAttestation(a: { libelle: string; nom_court: string | null; valable_jusquau: string; raison: string }, aujourdhui = todayZurich()): string {
  const quand = shortDate(a.valable_jusquau, aujourdhui);
  const de = a.nom_court ? ` ${deNom(a.nom_court)}` : "";
  const quoi = `${a.libelle.charAt(0).toUpperCase()}${a.libelle.slice(1)}${de}`;
  if (a.raison === "expiree") return `${quoi} : expirée depuis le ${quand}`;
  if (a.raison === "avant_une_offre") return `${quoi} expire le ${quand}, avant la remise d'une offre`;
  return `${quoi} expire le ${quand}`;
}

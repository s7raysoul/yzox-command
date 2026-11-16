import type { LigneChantier } from "@/chantiers/rail";

// Les états d'un devis pour l'équipe (lot 5, module pur) : un seul mot par état, partout (Chantiers › Devis, Aujourd'hui, la
// page du devis). « À finir » : pas encore parti ; « Envoyé » : chez le client ; « À relancer » : envoyé, sans réponse, la
// relance est due ; « Signé » : signé par le client (en ligne ou noté à la main) ; « Perdu » : abandonné ou pas retenu.
// Les anciens mots disparaissent des écrans v4 : « Gagné » et « Accepté » deviennent « Signé », « Pas retenu » et « refusé »
// deviennent « Perdu », « Lu par le client » devient « Ouvert par le client ».

export type EtatDevis = "a_finir" | "a_relancer" | "envoye" | "signe" | "perdu";

export const MOTS_ETAT: Record<EtatDevis, { un: string; plusieurs: string }> = {
  a_finir: { un: "À finir", plusieurs: "À finir" },
  a_relancer: { un: "À relancer", plusieurs: "À relancer" },
  envoye: { un: "Envoyé", plusieurs: "Envoyés" },
  signe: { un: "Signé", plusieurs: "Signés" },
  perdu: { un: "Perdu", plusieurs: "Perdus" },
};

/** Adresse de la page d'un devis (écrans v4). Sous Chantiers : jamais sous /devis, réservé aux pages du client. */
export function adresseDuDevis(quoteId: string) {
  return `/chantiers/devis/${quoteId}`;
}

/** Adresse du nouveau devis ; depuis un chantier, son identifiant et l'entreprise pour laquelle il est gardé. */
export function adresseNouveauDevis(depuis?: { projet?: string | null; entreprise?: string | null }) {
  const p = new URLSearchParams();
  if (depuis?.projet) p.set("projet", depuis.projet);
  if (depuis?.entreprise) p.set("entreprise", depuis.entreprise);
  const q = p.toString();
  return `/chantiers/devis/nouveau${q ? `?${q}` : ""}`;
}

/**
 * Où ranger une ligne de l'étape Devis du rail : à finir (pas parti : lecture des plans, prix à compléter, prêt), à relancer
 * (envoyé, relance due), envoyé (chez le client, ouvert ou non), ou offre déposée (un appel d'offres, pas un devis : il garde
 * sa propre rubrique). Lu sur ce que la base a mis dans la ligne, jamais recalculé.
 */
export function rangDansDevis(l: Pick<LigneChantier, "devis" | "sousEtat" | "blocage" | "relanceAFaire">): "a_finir" | "a_relancer" | "envoye" | "offre" {
  const statut = l.devis?.statut ?? l.sousEtat;
  if (!l.devis && statut === "offre_deposee") return "offre";
  if (statut === "envoye" || statut === "lu") return l.blocage === "relance_due" || l.relanceAFaire ? "a_relancer" : "envoye";
  return "a_finir";
}

/** Les lignes de l'étape Devis, rangées par état, dans l'ordre de l'écran ; chaque ligne une seule fois, l'ordre lu gardé. */
export function rangerLesDevis<T extends Pick<LigneChantier, "devis" | "sousEtat" | "blocage" | "relanceAFaire">>(lignes: readonly T[]) {
  const groupes = { a_finir: [] as T[], a_relancer: [] as T[], envoye: [] as T[], offre: [] as T[] };
  for (const l of lignes) groupes[rangDansDevis(l)].push(l);
  return groupes;
}

/** Ce qu'il faut savoir d'un devis pour dire son état (une ligne de quotes). */
export type DevisPourEtat = {
  sent_at: string | null;
  sent_version: number | null;
  version: number;
  accepted_at: string | null;
  outcome: string | null;
  next_action_on: string | null;
};

/**
 * L'état d'un devis sur sa propre page : signé (une signature du client, ou « gagné » noté à la main), perdu, à finir (jamais
 * parti), à relancer (parti, la prochaine action est aujourd'hui ou passée), envoyé. `modifie` : parti, puis changé depuis
 * (le lien du client ne vaut plus, il faut le renvoyer).
 */
export function etatDuDevis(q: DevisPourEtat, aujourdhui: string): { etat: EtatDevis; modifie: boolean } {
  if (q.accepted_at || q.outcome === "gagne") return { etat: "signe", modifie: false };
  if (q.outcome === "perdu") return { etat: "perdu", modifie: false };
  if (!q.sent_at) return { etat: "a_finir", modifie: false };
  const modifie = q.sent_version !== null && q.sent_version !== q.version;
  if (modifie) return { etat: "a_finir", modifie };
  if (q.next_action_on && q.next_action_on <= aujourdhui) return { etat: "a_relancer", modifie };
  return { etat: "envoye", modifie };
}

/** Texte lisible d'une remarque de l'IA : sans les restes techniques (« ```Wait``` ») ni les espaces en trop. */
export function remarqueLisible(texte: string | null | undefined): string {
  return (texte ?? "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

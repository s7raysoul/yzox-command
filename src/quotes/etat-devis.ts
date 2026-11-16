import { shortDate } from "@/lib/format";
import { lienDuDevis } from "./lien-du-devis";
import type { DevisDuMatin } from "@/chantiers/aujourdhui";
import type { DevisParEtat, EtatDuDevis, LigneDevis } from "./par-etat";

// Les mots et les adresses des devis pour les écrans v4 (lot 5, module pur). La règle des états est celle de
// src/quotes/par-etat.ts (une seule lecture, un seul mot par état) : ce module ne fait que nommer et adresser.
// Les anciens mots disparaissent des écrans v4 : « Gagné » et « Accepté » deviennent « Signé », « Pas retenu » et « refusé »
// deviennent « Perdu », « Lu par le client » devient « Ouvert par le client ».

/**
 * Le mot d'un état, au singulier (la page d'un devis) et au pluriel (les listes) : le pluriel est celui de MOTS_DES_ETATS
 * (par-etat.ts, vérifié par le test), écrit ici pour que les écrans du navigateur n'emportent pas la lecture.
 */
export const MOTS_ETAT: Record<EtatDuDevis, { un: string; plusieurs: string }> = {
  a_finir: { un: "À finir", plusieurs: "À finir" },
  a_relancer: { un: "À relancer", plusieurs: "À relancer" },
  envoye: { un: "Envoyé", plusieurs: "Envoyés" },
  signe: { un: "Signé", plusieurs: "Signés" },
  perdu: { un: "Perdu", plusieurs: "Perdus" },
};

/** Adresse de la page d'un devis (écrans v4) : celle de lienDuDevis, fabriquée à un seul endroit (jamais sous /devis). */
export function adresseDuDevis(quoteId: string) {
  return lienDuDevis(quoteId);
}

/** Adresse du nouveau devis ; depuis un chantier (et l'entreprise pour laquelle il est gardé) ou la fiche d'un client. */
export function adresseNouveauDevis(depuis?: { projet?: string | null; entreprise?: string | null; client?: string | null }) {
  const p = new URLSearchParams();
  if (depuis?.client) p.set("client", depuis.client);
  if (depuis?.projet) p.set("projet", depuis.projet);
  if (depuis?.entreprise) p.set("entreprise", depuis.entreprise);
  const q = p.toString();
  return `/chantiers/devis/nouveau${q ? `?${q}` : ""}`;
}

/** Texte lisible d'une remarque de l'IA : sans les restes techniques (« ```Wait``` ») ni les espaces en trop. */
export function remarqueLisible(texte: string | null | undefined): string {
  return (texte ?? "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Ce que dit une ligne de devis, en couleur : ce qui le retient, ou ce que le client en a fait (un mot par état). */
export function etatLigneDevis(l: LigneDevis, jour: string): { texte: string; ton: "pret" | "presse" | "bloque" | "neutre" } {
  const le = (iso: string | null) => (iso ? (shortDate(iso, jour) ?? "") : "");
  if (l.etat === "a_finir") {
    switch (l.aFinir) {
      case "lecture":
        return { texte: "Lecture des plans en cours", ton: "neutre" };
      case "echec_lecture":
        return { texte: "La lecture des plans a échoué", ton: "bloque" };
      case "envoi_en_cours":
        return { texte: "Envoi en cours…", ton: "neutre" };
      case "envoi_non_confirme":
        return { texte: "Est-il parti ? À confirmer", ton: "presse" };
      case "a_renvoyer":
        return { texte: "Corrigé, pas encore renvoyé", ton: "presse" };
      case "prix_manquant":
        return { texte: `${l.prixManquants} prix à compléter`, ton: "presse" };
      default:
        return { texte: "Prêt à envoyer", ton: "presse" };
    }
  }
  if (l.questions > 0) return { texte: l.questions > 1 ? `${l.questions} questions à lire` : "Une question à lire", ton: "presse" };
  if (l.etat === "a_relancer") return { texte: `Envoyé le ${le(l.envoyeLe)}, pas de réponse`, ton: "presse" };
  if (l.etat === "envoye") return l.consulte ? { texte: "Ouvert par le client", ton: "pret" } : { texte: `Envoyé le ${le(l.envoyeLe)}`, ton: "neutre" };
  if (l.etat === "signe") return { texte: `Signé le ${le(l.signeLe)}${l.signePar ? ` par ${l.signePar}` : ""}`, ton: "pret" };
  return { texte: l.perduLe ? `Perdu le ${le(l.perduLe)}` : "Perdu", ton: "neutre" };
}


/**
 * Les devis pour la phrase du matin, tirés de la lecture des devis par état (les mêmes nombres que « Vos devis ») : à envoyer
 * (prêts, ou corrigés à renvoyer), à compléter (un prix manque), à relancer, et « Est-il parti ? » (envois à confirmer).
 */
export function devisDuMatin(p: DevisParEtat): DevisDuMatin {
  const af = p.listes.a_finir;
  const aEnvoyer = af.filter((l) => l.aFinir === "pret" || l.aFinir === "a_renvoyer");
  const aCompleter = af.filter((l) => l.aFinir === "prix_manquant");
  const aConfirmer = af.filter((l) => l.aFinir === "envoi_non_confirme");
  return {
    aEnvoyer: aEnvoyer.length,
    clientAEnvoyer: aEnvoyer.length === 1 ? aEnvoyer[0].client : null,
    aCompleter: aCompleter.length,
    completer: aCompleter.length === 1 ? { client: aCompleter[0].client, prix: aCompleter[0].prixManquants } : null,
    aRelancer: p.nombres.a_relancer,
    aConfirmer: p.nombres.envoisAConfirmer,
    clientAConfirmer: aConfirmer.length === 1 ? aConfirmer[0].client : null,
  };
}

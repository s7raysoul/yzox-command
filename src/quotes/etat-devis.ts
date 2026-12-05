import { formatAmount } from "@/estimates/numbers";
import { shortDate } from "@/lib/format";
import type { DevisDuMatin } from "@/chantiers/aujourdhui";
import { etatDuDevis, type DevisParEtat, type EtatDuDevis, type LigneDevis } from "./par-etat";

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

/** Adresse du nouveau devis ; depuis un chantier (et l'entreprise pour laquelle il est gardé) ou la fiche d'un client. */
export function adresseNouveauDevis(depuis?: { projet?: string | null; entreprise?: string | null; client?: string | null; plans?: boolean }) {
  const p = new URLSearchParams();
  if (depuis?.client) p.set("client", depuis.client);
  if (depuis?.projet) p.set("projet", depuis.projet);
  if (depuis?.entreprise) p.set("entreprise", depuis.entreprise);
  // « Partir des plans » ouvert d'office : le dépôt des plans est là dès l'ouverture de la feuille.
  if (depuis?.plans) p.set("plans", "1");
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

/**
 * Les mots de deux états d'un devis à finir, les mêmes que le rail des chantiers (chantiers.ts, etatDevis : statuts
 * « a_renvoyer » et « envoi_en_suspens ») : la liste des devis, « Vos devis », la page d'un chantier et la page du devis.
 */
export const MOT_CORRIGE = "Corrigé, à renvoyer";
export const MOT_ENVOI_A_CONFIRMER = "Envoi à confirmer";

/** Par quelle voie part un envoi à confirmer, dit à la suite du mot (« Envoi à confirmer (lien à partager) »). */
export const VOIE_DE_L_ENVOI: Record<"email" | "lien" | "main_propre", string> = { email: "e-mail", lien: "lien à partager", main_propre: "remis en main propre" };

/** « Envoi à confirmer », avec sa voie quand elle est connue (lecture par état : envoiPar). */
export function motEnvoiAConfirmer(voie: "email" | "lien" | "main_propre" | null | undefined) {
  return voie ? `${MOT_ENVOI_A_CONFIRMER} (${VOIE_DE_L_ENVOI[voie]})` : MOT_ENVOI_A_CONFIRMER;
}

/**
 * Le mot d'un devis sur la page de son chantier : les mêmes que les listes (etatDuDevis, MOTS_ETAT : « À relancer »), avec ce
 * qui le retient dit pareil (« Envoi à confirmer », « Corrigé, à renvoyer »), et la lecture des plans.
 */
export function motDuDevisDeChantier(
  q: { status: string; created_at?: string; sent_at: string | null; accepted_at: string | null; accepted_version?: number | null; outcome: string | null; version?: number | null; sent_version?: number | null; next_action_on?: string | null; reserve?: boolean; relanceAValider?: boolean },
  jour: string,
) {
  if (q.status === "error") return "Échec de la lecture";
  if (q.status === "processing") return "Lecture des plans en cours";
  const etat = etatDuDevis(
    { status: q.status, created_at: q.created_at ?? "", version: q.version ?? 0, sent_at: q.sent_at, sent_version: q.sent_version ?? null, outcome: q.outcome, accepted_at: q.accepted_at, accepted_version: q.accepted_version ?? null, next_action_on: q.next_action_on ?? null },
    jour,
    { reserve: q.reserve === true, relanceAValider: q.relanceAValider === true },
  );
  if (etat === "a_finir" && q.reserve) return MOT_ENVOI_A_CONFIRMER;
  if (etat === "a_finir" && q.sent_at) return MOT_CORRIGE;
  return MOTS_ETAT[etat].un;
}

/** La phrase d'un devis perdu sur sa page : abandonné ou pas retenu, avec sa raison quand elle est connue (interne). */
export function phrasePerdu(envoye: boolean, raison: string | null) {
  return `${envoye ? "Classé perdu" : "Abandonné : classé perdu"}${raison ? `. Raison : ${raison.replace(/[.\s]+$/, "")}` : ""}.`;
}

/** Ce que dit une ligne de devis, en couleur : ce qui le retient, ou ce que le client en a fait (un mot par état). */
export function etatLigneDevis(l: LigneDevis, jour: string): { texte: string; ton: "pret" | "presse" | "bloque" | "neutre" } {
  const le = (iso: string | null) => (iso ? (shortDate(iso, jour) ?? "") : "");
  if (l.etat === "a_finir") {
    switch (l.aFinir) {
      // La même règle que la page du devis (lectureDuDevis) : « préparation » quand aucune lecture n'a eu lieu.
      case "lecture":
        return { texte: l.lecture?.preparation ? "Les plans se préparent" : "Lecture des plans en cours", ton: "neutre" };
      case "echec_lecture":
        return { texte: l.lecture?.titre ?? "La lecture des plans a échoué", ton: "bloque" };
      case "envoi_en_cours":
      case "envoi_non_confirme":
        return { texte: motEnvoiAConfirmer(l.envoiPar), ton: "presse" };
      case "a_renvoyer":
        return { texte: MOT_CORRIGE, ton: "presse" };
      case "prix_manquant":
        return { texte: `Il manque ${Math.max(1, l.prixManquants)} prix`, ton: "presse" };
      default:
        return { texte: "Prêt à envoyer", ton: "presse" };
    }
  }
  // Une question du client qui attend : la dire, avec son jour, au lieu de « pas de réponse » (questionLe, question-attente.ts).
  if (l.questionLe) return { texte: `Question du ${le(l.questionLe)} : répondez-lui`, ton: "presse" };
  if (l.questions > 0) return { texte: l.questions > 1 ? `${l.questions} messages à lire` : "Un message à lire", ton: "presse" };
  if (l.etat === "a_relancer") return { texte: `Envoyé le ${le(l.envoyeLe)}, pas de réponse`, ton: "presse" };
  if (l.etat === "envoye") return l.consulte ? { texte: "Ouvert par le client", ton: "pret" } : { texte: `Envoyé le ${le(l.envoyeLe)}`, ton: "neutre" };
  if (l.etat === "signe") return { texte: `Signé le ${le(l.signeLe)}${l.signePar ? ` par ${l.signePar}` : ""}`, ton: "pret" };
  return { texte: [l.perduLe ? `Perdu le ${le(l.perduLe)}` : "Perdu", l.raisonPerte].filter(Boolean).join(" · "), ton: "neutre" };
}


/**
 * Les lignes de la carte « Vos devis » et de la phrase du matin : UNE règle pour les deux (elles comptent la même chose).
 * Un devis dont le client a posé une question qui attend (questionLe) n'est que dans « Une question de… » : ni à envoyer, ni
 * à compléter, ni à relancer. Sauf « Est-il parti ? » : un envoi à confirmer se dit toujours, question ou pas (rien d'autre
 * ne peut partir tant qu'on n'a pas répondu).
 */
export function lignesDeVosDevis(p: DevisParEtat) {
  const { a_finir, a_relancer, envoye } = p.listes;
  const enCours = [...a_finir, ...a_relancer, ...envoye];
  const sansQuestion = (l: LigneDevis) => l.questionLe == null;
  const questions = enCours.filter((l) => l.questionLe != null);
  const parti = a_finir.filter((l) => l.aFinir === "envoi_non_confirme");
  const aFinir = a_finir.filter((l) => l.aFinir !== "envoi_non_confirme" && sansQuestion(l));
  const aEnvoyer = aFinir.filter((l) => l.aFinir === "pret" || l.aFinir === "a_renvoyer");
  const aCompleter = aFinir.filter((l) => l.aFinir === "prix_manquant");
  const aRelancer = a_relancer.filter(sansQuestion);
  return { enCours, questions, parti, aFinir, aEnvoyer, aCompleter, aRelancer, total: aFinir.length + parti.length + aRelancer.length + questions.length };
}

/**
 * Les devis pour la phrase du matin, tirés de lignesDeVosDevis (les mêmes nombres que la carte « Vos devis ») : à envoyer
 * (prêts, ou corrigés à renvoyer), à compléter (un prix manque), à relancer, et « Est-il parti ? » (envois à confirmer).
 */
export function devisDuMatin(p: DevisParEtat): DevisDuMatin {
  const { aEnvoyer, aCompleter, aRelancer, parti } = lignesDeVosDevis(p);
  return {
    aEnvoyer: aEnvoyer.length,
    clientAEnvoyer: aEnvoyer.length === 1 ? aEnvoyer[0].client : null,
    aCompleter: aCompleter.length,
    completer: aCompleter.length === 1 ? { client: aCompleter[0].client, prix: aCompleter[0].prixManquants } : null,
    aRelancer: aRelancer.length,
    aConfirmer: parti.length,
    clientAConfirmer: parti.length === 1 ? parti[0].client : null,
  };
}

/** Le message qui accompagne un lien de devis partagé (envoi par un lien, lien redonné : WhatsApp, SMS, copier). */
export function texteDuLien(numero: string, totalTTC: number, lien: string, { corrige = false }: { corrige?: boolean } = {}) {
  // Renvoi d'un devis déjà parti et changé depuis (estUnRenvoiCorrige) : « voici notre devis corrigé » (patron, 17.11.2026).
  // Ce texte part chez le client : « TTC », comme l'e-mail, le PDF et sa page (décision du patron : TTC / HT chez le client).
  return `Bonjour, voici notre devis${corrige ? " corrigé" : ""} n° ${numero}${totalTTC ? ` (CHF ${formatAmount(totalTTC)} TTC)` : ""}. Vous pouvez le lire et le signer ici : ${lien}`;
}

/** Le lien « tel: » d'un numéro tapé (« 032 000 11 22 », « +41 79… ») ; null sans chiffres utilisables. */
export function lienTelephone(numero: string | null | undefined): string | null {
  const n = (numero ?? "").replace(/[^\d+]/g, "");
  return n.replace(/\D/g, "").length >= 6 ? `tel:${n}` : null;
}

/**
 * L'onglet « Devis » compte des chantiers, la liste compte des devis (un chantier peut en avoir plusieurs, un devis sans
 * chantier n'en a pas) : quand les deux nombres diffèrent, une demi-phrase le dit ; sinon rien.
 */
export function phraseDesNombresDevis(chantiers: number, devis: number) {
  if (chantiers === devis) return null;
  return `${devis} devis pour ${chantiers} chantier${chantiers > 1 ? "s" : ""}.`;
}

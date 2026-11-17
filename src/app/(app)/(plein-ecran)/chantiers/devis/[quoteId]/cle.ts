import { MOT_CORRIGE } from "@/quotes/etat-devis";
import { longDate } from "@/lib/format";
import { nomRetour, retourSur } from "@/lettres/retour";
// La clé de l'écran d'un devis (lot 5) : quand elle change, l'écran repart des données lues (panneaux fermés, frappe
// reprise du serveur). Elle change avec le client du carnet, l'issue (signé, perdu), la signature, le statut du devis
// (lecture des plans en cours, prêt, échec : relecture B1), l'envoi en suspens et la relance préparée. Jamais avec la version
// ni avec l'envoi : chaque enregistrement tout seul les change, et l'écran se refermerait à chaque fois.
export function cleDeLEcran(q: {
  client_id: string | null;
  outcome: string | null;
  accepted_at: string | null;
  statut: "processing" | "done" | "error";
  enSuspens: string | null;
  relance: string | null;
}) {
  const issue = q.outcome === "gagne" || q.outcome === "perdu" ? q.outcome : "";
  return [q.client_id ?? "", issue, q.accepted_at ?? "", q.statut, q.enSuspens ?? "", q.relance ?? ""].join(":");
}

/** Tant que l'IA lit les plans : aucun poste ne s'ajoute ni ne s'enregistre (relecture B1), et l'écran le dit. */
export const LECTURE_EN_COURS = "La lecture des plans est en cours : vos postes arrivent.";
/** « Partir des plans » : les plans se préparent ; rien ne se tape encore, la lecture part d'elle-même. */
export const PREPARATION_EN_COURS = "Les plans se préparent : la lecture par l'IA commence ensuite d'elle-même.";

/**
 * Le rond retour de la page d'un devis, selon d'où l'on vient (lienDuDevis(id, depuis)) : Aujourd'hui, la recherche (la
 * palette rouvre ses résultats : marque « recherche:retour »), Vos lettres et offres, Devis (venu des anciens écrans) ; sinon le chantier du devis, sinon
 * Chantiers › Devis. Toujours un vrai retour en arrière quand l'historique le permet.
 */
export function retourDuDevis(depuis: string | null | undefined, projet: { id: string; titre: string } | null): { href: string; label: string; arriere: true; marque?: string } {
  if (depuis === "accueil") return { href: "/", label: "Aujourd'hui", arriere: true };
  if (depuis === "recherche") return { href: "/chercher", label: "la recherche", arriere: true, marque: "recherche:retour" };
  if (depuis === "a-valider") return { href: "/lettres-et-offres", label: "Vos lettres et offres", arriere: true };
  // Ouvert depuis une liste de « Vos lettres et offres » (lienDepuisLaListe) : ce chemin, s'il est sûr.
  const liste = retourSur(depuis);
  if (liste?.startsWith("/lettres-et-offres")) return { href: liste, label: nomRetour(liste), arriere: true };
  if (depuis === "suivi") return { href: "/chantiers?etape=devis", label: "Devis", arriere: true };
  if (projet) return { href: `/chantiers/${projet.id}`, label: projet.titre, arriere: true };
  return { href: "/chantiers?etape=devis", label: "Devis", arriere: true };
}

/**
 * La ligne du PDF dans « ⋯ ». Signé sur papier, il n'y a pas de PDF signé en ligne : « Le PDF remis au client » s'il est parti
 * par l'application (daté du jour de son envoi), sinon « Le PDF du devis ».
 */
export function lignePdf(d: { signePapierLe: string | null; sentAt: string | null }): { titre: string; detail: string } {
  if (d.signePapierLe) return d.sentAt ? { titre: "Le PDF remis au client", detail: "Daté du jour de son envoi" } : { titre: "Le PDF du devis", detail: "Il n'est pas parti par l'application : daté d'aujourd'hui" };
  return { titre: "Télécharger le PDF", detail: d.sentAt ? "Daté du jour de son envoi" : "Daté d'aujourd'hui tant qu'il n'est pas parti" };
}

/**
 * D'où vient le montant final (quotes.outcome_amount_origine, migration 20261117260000) : « saisi le … », « repris du total
 * envoyé », « repris d'avant la mise à jour : vérifiez-le ». null : pas de montant, ou base sans la trace (rien à dire).
 */
export function origineDuMontant(origine: "envoi" | "saisi" | "avant" | null, saisiLe: string | null): string | null {
  if (origine === "saisi") return saisiLe ? `Saisi le ${longDate(saisiLe)}.` : "Saisi à la main.";
  if (origine === "envoi") return "Repris du total envoyé.";
  if (origine === "avant") return "Repris d'avant la mise à jour : vérifiez-le.";
  return null;
}

/**
 * Après « Donner le prix », « Retirer le poste » ou « En faire une option » lancés par l'envoi : l'envoi reprend tout seul quand
 * la page a relu la version que ce geste a écrite (versionLue au-delà de celle d'avant le geste, et l'écran reparti d'elle).
 * Rien ne part pour autant : « Envoyer l'e-mail » (ou « Créer le lien », « Je l'ai remis ») reste la confirmation. Seulement
 * si le patron n'a rien touché d'autre entre-temps (`libre` : aucun panneau ouvert, tout enregistré).
 */
export function repriseDeLEnvoi(o: { avantLeGeste: number | null; versionLue: number; versionEcran: number; libre: boolean }): "attendre" | "reprendre" | "abandonner" {
  if (o.avantLeGeste === null || !(o.versionLue > o.avantLeGeste && o.versionEcran >= o.versionLue)) return "attendre";
  // La relecture est arrivée tard et le patron est passé à autre chose (un autre panneau, une saisie pas encore enregistrée) :
  // l'envoi ne s'ouvre pas par-dessus ; « Envoyer au client » reste là.
  return o.libre ? "reprendre" : "abandonner";
}

/**
 * La manière proposée d'office en ouvrant l'envoi. Un renvoi après correction reprend celle du dernier envoi (un lien, une
 * remise en main propre, un e-mail s'il est encore possible) ; sinon l'e-mail quand il est réglé et que le client a une
 * adresse valable ; sinon le choix de la manière.
 */
export function vueDEnvoi(o: { renvoi: boolean; dernierEnvoi: string | null; expediteur: boolean; emailValable: boolean }): "maniere" | "email" | "lien" | "main_propre" {
  const email = o.expediteur && o.emailValable;
  if (o.renvoi && o.dernierEnvoi === "lien") return "lien";
  if (o.renvoi && o.dernierEnvoi === "main_propre") return "main_propre";
  return email ? "email" : "maniere";
}

/** Sans chantier indiqué (chantierEcrit nul), la carte du client le dit au patron : rien ne s'écrira chez le client. */
// Espaces insécables dans les guillemets (vu au navigateur, 390 px : « s'en allait seul au bout de la ligne).
export const LE_CLIENT_NE_LIRA_PAS = "Le client ne lira pas de ligne « Chantier ». Touchez pour en indiquer un.";

/**
 * « Annuler » après « Poste retiré » : il attend d'abord que tout soit enregistré (comme le retrait), sinon une frappe en
 * route et la remise du poste se croiseraient (refus « le devis a changé », ou un conflit qui jetterait la frappe). Il rend
 * toujours un résultat au message : si l'enregistrement en cours échoue, il dit pourquoi le poste n'a pas pu revenir.
 */
export async function annulerApresEnregistrement<R extends { error?: string }>(o: {
  enregistrer: () => Promise<boolean>;
  remettre: () => Promise<R>;
  /** La raison donnée par l'indicateur d'enregistrement quand il n'a pas pu enregistrer. */
  raison: () => string | null;
}): Promise<R | { error: string }> {
  let ok = false;
  try {
    ok = await o.enregistrer();
  } catch {
    ok = false;
  }
  if (!ok) return { error: `le devis n'a pas pu être enregistré d'abord (${(o.raison() ?? "réessayez dans un instant").replace(/[.\s]+$/, "")}). Le poste n'est pas revenu.` };
  return o.remettre();
}

/**
 * L'en-tête d'un devis dont la version a avancé depuis l'envoi (le lien du client ne vaut plus) : « corrigé » seulement si le
 * contenu diffère de ce que le client a reçu (renvoiCorrige) ; une correction annulée le remet comme reçu, sans « corrigé ».
 */
export function phraseRenvoi(contenuChange: boolean): string {
  return contenuChange
    ? `${MOT_CORRIGE} : l'ancien lien du client ne vaut plus. Renvoyez-le, il garde son numéro.`
    : "Le devis est comme le client l'a reçu, mais son lien ne vaut plus : renvoyez-le.";
}

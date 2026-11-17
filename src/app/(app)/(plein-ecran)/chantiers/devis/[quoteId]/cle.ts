import { longDate } from "@/lib/format";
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

/**
 * Le rond retour de la page d'un devis, selon d'où l'on vient (lienDuDevis(id, depuis)) : Aujourd'hui, la recherche (la
 * palette rouvre ses résultats : marque « recherche:retour »), À valider, le Suivi ; sinon le chantier du devis, sinon
 * Chantiers › Devis. Toujours un vrai retour en arrière quand l'historique le permet.
 */
export function retourDuDevis(depuis: string | null | undefined, projet: { id: string; titre: string } | null): { href: string; label: string; arriere: true; marque?: string } {
  if (depuis === "accueil") return { href: "/", label: "Aujourd'hui", arriere: true };
  if (depuis === "recherche") return { href: "/chercher", label: "la recherche", arriere: true, marque: "recherche:retour" };
  if (depuis === "a-valider") return { href: "/a-valider", label: "À valider", arriere: true };
  if (depuis === "suivi") return { href: "/suivi", label: "Suivi des devis", arriere: true };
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

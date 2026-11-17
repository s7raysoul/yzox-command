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

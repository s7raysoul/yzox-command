// Ce que la page serveur du devis passe à l'écran (lot 5) : seulement ce qui s'affiche, jamais un jeton ni un mot de passe.

export type PosteServeur = {
  cfc: string | null;
  designation: string;
  quantity: number;
  unit: string | null;
  unitPrice: number | null;
  option: boolean;
  /** Lu sur les plans par l'IA (une confiance) : son unité et son code CFC restent ceux de la lecture. */
  ia: boolean;
  confiance: string | null;
  source: string | null;
  note: string | null;
  /** Corrigé ou ajouté à la main (seul un prix corrigé peut aller dans la bibliothèque). */
  modifie: boolean;
  /** Rattaché à un article de la bibliothèque ; son prix actuel (null : plus dans la bibliothèque). */
  lie: boolean;
  prixBibliotheque: number | null;
};

export type DevisServeur = {
  id: string;
  companyId: string;
  entreprise: string;
  numero: string;
  titre: string;
  client: { nom: string; adresse: string; email: string; telephone: string };
  version: number;
  status: "processing" | "done" | "error";
  /** Lecture des plans interrompue depuis trop longtemps, ou échouée : son message. */
  echec: string | null;
  fichiers: string[];
  remarques: string;
  postes: PosteServeur[];
  projet: { id: string; titre: string } | null;
  sentAt: string | null;
  sentVersion: number | null;
  sentChannel: string | null;
  sentTo: string | null;
  acceptedAt: string | null;
  acceptedName: string | null;
  outcome: string | null;
  outcomeNote: string | null;
  outcomeAmount: number | null;
  nextActionOn: string | null;
  acceptUntil: string | null;
  viewCount: number;
  lastViewedAt: string | null;
  /** Montants figés d'un devis signé (ceux de l'acceptation), sinon null : l'écran calcule. */
  signe: { net: number; gross: number } | null;
};

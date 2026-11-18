import type { GesteEnSuspens } from "@/quotes/envoi-reserve";
import type { EtatDuDevis } from "@/quotes/par-etat";
import type { Remise } from "@/quotes/positions";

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
  /** La question simple de l'IA sur ce poste (écran 15) et ses réponses (2 à 4) ; null : rien à demander. */
  question: { texte: string; choix: string[] } | null;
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
  /** Où en est la lecture des plans (etatDeLaLecture) et sa phrase (phraseDeLaLecture), la même partout. */
  /**
   * La lecture des plans : son état, sa phrase et le titre de sa carte (titreDeLaLecture). `preparation` : « Partir des
   * plans », aucune lecture n'a encore eu lieu (les plans se préparent, ou leur préparation a échoué ou s'est interrompue).
   */
  lecture: { etat: "aucune" | "en_cours" | "interrompue" | "echouee" | "echec_plans_joints"; phrase: string | null; titre: string | null; preparation: boolean };
  /** Lecture des plans interrompue depuis trop longtemps, ou échouée : son message. */
  echec: string | null;
  fichiers: string[];
  remarques: string;
  postes: PosteServeur[];
  /** Le chantier relié : son titre (la page du chantier) et sa commune (sous le nom du client). */
  projet: { id: string; titre: string; commune: string | null } | null;
  sentAt: string | null;
  sentVersion: number | null;
  sentChannel: string | null;
  sentTo: string | null;
  acceptedAt: string | null;
  acceptedName: string | null;
  outcome: string | null;
  outcomeNote: string | null;
  outcomeAmount: number | null;
  /** L'origine du montant final et le moment de sa saisie (lireSuivi) ; null : base sans la trace, ou pas de montant. */
  origineMontant: "envoi" | "saisi" | "avant" | null;
  montantSaisiLe: string | null;
  nextActionOn: string | null;
  /** La date de relance a été avancée par une consultation du client (src/quotes/relance-consultee.ts). */
  relanceAvancee?: boolean;
  /** Le rappel d'un mois après « Ne pas relancer » est dû : la question, et le nom du client pour le message. */
  rappel?: { question: string; client: string } | null;
  /** « Le laisser » a été choisi, sans date posée depuis. */
  laisse?: boolean;
  acceptUntil: string | null;
  viewCount: number;
  /** Signé sur papier (« Il l'a déjà signé sur le papier ») : le jour, AAAA-MM-JJ ; sinon null. */
  signePapierLe: string | null;
  /** Début des travaux (AAAA-MM-JJ), sinon null : setWorksStart pour le poser, effacerWorksStart pour l'effacer. */
  debutTravaux: string | null;
  /**
   * « Prévenir le client » : le lien mailto: de l'e-mail prêt dans la messagerie du patron (texte de l'ancienne page, mot pour
   * mot), seulement pour un devis gagné qui a sa date ; sinon null.
   */
  prevenirLeClient: string | null;
  /**
   * « La signature » d'un devis signé : en ligne (date et heure, la signature du client, celle du patron signée d'avance, les
   * options que le client a choisies, par leur nom), ou sur papier (le jour) ; null sinon.
   */
  signature:
    | { sorte: "en_ligne"; le: string; client: { nom: string; image: string | null }; patron: { image: string; legende: string } | null; options: string[] }
    | { sorte: "papier"; le: string }
    | null;
  /** Trois lundis proposés pour le début des travaux (startChoices) : date et libellé. */
  choixDuDebut: { date: string; label: string }[];
  /** Le jour de création du devis (AAAA-MM-JJ, heure suisse) : une signature sur papier ne peut pas être avant. */
  creeLe: string;
  /** « Supprimer ce devis » est permis : jamais envoyé (ni sent_at ni journal des envois), ni signé, ni noté gagné. */
  supprimable: boolean;
  /** L'empreinte des postes lus (empreinteDesPostes, serveur) : l'écran la renvoie avec chaque enregistrement. */
  empreinte: string;
  /** La question du client qui attend sa réponse (la plus ancienne, combien, la phrase de l'en-tête) ; null sinon. */
  question: { le: string; nombre: number; phrase: string } | null;
  /** Une copie : le devis d'origine (son numéro), s'il existe encore ; sinon null. */
  copieDe: { id: string; numero: string } | null;
  /** L'entreprise n'a aucun prix : la lecture des plans a besoin de sa bibliothèque (« Joindre des plans » met en garde). */
  sansPrix: boolean;
  /** Combien de fois le client a téléchargé le PDF (lien du client). */
  pdfTelecharge: number;
  /** Le lieu des travaux pour la vue aérienne du client : le projet lié, l'adresse localisée (montrée ou non), ou rien. */
  lieu: { sorte: "projet"; lat: number; lon: number; texte: string } | { sorte: "adresse"; lat: number; lon: number; texte: string; montre: boolean } | { sorte: "aucun"; adresse: boolean };
  /** Les devis faits des mêmes plans pour d'autres entreprises du groupe. */
  autresEntreprises: { id: string; numero: string; entreprise: string; pret: boolean }[];
  lastViewedAt: string | null;
  /** Montants figés d'un devis signé (ceux de l'acceptation), sinon null : l'écran calcule. */
  signe: { net: number; gross: number } | null;
  /** L'état, par la règle unique des devis (par-etat.ts), et s'il a été corrigé depuis l'envoi (à renvoyer). */
  etat: EtatDuDevis;
  modifie: boolean;
  /**
   * Le prochain envoi sera le renvoi d'un devis corrigé (renvoiCorrige : contenu différent du dernier envoi du journal) :
   * « voici notre devis corrigé ». Un poste retiré puis remis n'en est pas un : faux.
   */
  renvoiCorrige: boolean;
  /** Le dernier envoi était le renvoi d'une version corrigée (dernierEnvoiCorrige) : « Redonner le lien » redit « corrigé ». */
  dernierEnvoiCorrige: boolean;
  /** L'avertissement à donner avant de corriger un devis chez le client (corriger-envoye.ts), sinon null. */
  avertissement: string | null;
  /** Rabais et escompte du devis (la même règle de calcul que le serveur, le PDF et la page du client). */
  remise: Remise;
  /** « Pour ce devis » : ce qui est propre à ce devis (vide : comme la fiche de l'entreprise). */
  introduction: string;
  conditions: string;
  validiteJours: number | null;
  /** Ce que la fiche de l'entreprise met sur chaque devis : validité et conditions de paiement. */
  entreprisePar: { validiteJours: number; paiement: string | null };
  /** Fiche du carnet de clients à laquelle le devis est rattaché, sinon null (client en texte seulement). */
  clientId: string | null;
  /** Raison d'un abandon (quotes.lost_reason, interne : jamais chez le client), sur un devis perdu ; sinon null. */
  raisonPerte: string | null;
};

/** Ce qu'il faut pour envoyer et suivre (étape 4). */
export type EnvoiServeur = {
  /** L'adresse d'envoi réglée pour l'entreprise (null : pas d'envoi par e-mail depuis l'application). */
  expediteur: string | null;
  /** Signature d'avance proposée (le signataire de l'entreprise), sinon null. */
  signatureAvance: string | null;
  /** E-mail du devis réservé, en route ou jamais confirmé. */
  /**
   * Un envoi réservé, en route ou jamais confirmé (quoteSendPending) : sa voie, l'adresse (e-mail seulement), la phrase à dire
   * (texteEnvoiEnSuspens) et les seules réponses permises ; null sans réservation.
   */
  enSuspens: { etat: "en_cours" | "non_confirme"; canal: "email" | "lien" | "main_propre"; destinataire: string | null; phrase: string; gestes: GesteEnSuspens[] } | null;
  /** Questions et demandes du client, les plus récentes d'abord. */
  messages: {
    id: string;
    sorte: string;
    texte: string;
    le: string;
    telephone: string | null;
    /** Traitée (répondue autrement, ou la réponse est partie) : elle n'est plus à faire. */
    traitee: boolean;
    /** La réponse préparée, gardée ou partie (quote_message_replies), sinon null. */
    reponse: { id: string; texte: string; partie: boolean; enSuspens: boolean; /** Avant « Renvoyer » (avertissementRenvoiReponse). */ avertissementRenvoi: string } | null;
    /** L'objet et le modèle de l'e-mail de réponse (emailDeReponse, la réponse remplacée par ICI_LA_REPONSE) ; null sinon. */
    apercu: { objet: string; modele: string } | null;
  }[];
  /** L'envoi des réponses par e-mail est ouvert (accord du patron, REPONSES_AUX_CLIENTS) ; sinon la réponse est gardée. */
  reponsesOuvertes: boolean;
  /** La relance préparée le matin (à valider), ou en suspens, s'il y en a une. */
  relance: {
    id: string;
    objet: string;
    message: string;
    destinataire: string | null;
    enSuspens: boolean;
    /** La signature de l'entreprise, ajoutée dessous à l'envoi (signatureBlock). */
    signature: string;
    /** Envoi réglé pour l'entreprise : la relance part d'ici, de cette adresse ; sinon null. */
    direct: { de: string } | null;
    /** Envoi non réglé : le lien de la messagerie, prérempli comme dans « À valider » (copyText : quand le lien ne garde que l'objet). */
    messagerie: { href: string; copyText: string | null } | null;
    /** Un passage entre crochets resté (texte ou signature) : la raison, l'envoi est refusé tant qu'il reste. */
    crochets: string | null;
    /** Le texte porte le repère du lien du devis, remplacé à l'envoi. */
    avecLienDuDevis: boolean;
    /**
     * Envoi non réglé : où le régler (la carte de l'entreprise, bloc « Envoi des e-mails ») pour un administrateur ; href null
     * pour les autres (on dit qui le règle). null : l'envoi est réglé.
     */
    reglerLEnvoi?: { href: string | null } | null;
  } | null;
};

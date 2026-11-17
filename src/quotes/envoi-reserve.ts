import { DELAI_CONFIRMATION_MS, texteRenvoi } from "@/offers/texte-envoi";
import { LIEN_A_REFAIRE, lienManquant } from "./lien-reserve";
import { phraseDuRefus } from "./refus-de-la-base";

// Envoi d'un devis par e-mail, réservé avant de partir (accord du patron du 17.11.2026), comme les lettres
// (src/offers/send.ts) et les relances (src/followups/send.ts) : deux appuis en même temps ne font partir qu'un e-mail, et
// une erreur du serveur d'envoi après qu'il a peut-être reçu l'e-mail ne fait jamais repartir un second e-mail sans que le
// patron l'ait vérifié (« Envoi non confirmé » : « Oui, il est parti », « Renvoyer », ou « Non, il n'est pas parti »).
//
// La réservation est une ligne de quote_send_reservations (une au plus par devis : elle est le verrou), posée par la
// fonction reserver_envoi_devis sous le verrou du devis, avec tout ce qui part : destinataire, objet, texte, HTML, PDF, jeton.
// « Renvoyer » renvoie exactement le même e-mail, même lien : si les deux arrivent, les deux liens mènent au devis. Tant que
// l'envoi n'est pas confirmé, quotes.sent_* ne bouge pas (le devis n'est pas « parti »). Le texte, la forme et le transport
// de l'e-mail ne changent pas. Module sans PDF ni base : la base et le transport sont passés (Depot, Transport).

/** Ce qui part, figé dans la réservation. */
export type Preparation = {
  version: number;
  /**
   * Le jour que portent le PDF et l'e-mail (la date du devis à la préparation) : l'envoi est noté à cette date, même s'il est
   * confirmé ou renvoyé un autre jour (le PDF téléchargé ensuite porte la même date que le PDF parti).
   */
  datedAt: string;
  recipient: string;
  subject: string;
  text: string;
  html: string;
  /** Le lien du client mis dans text et html : la réservation garde le message sans lui (formes-base.md o). */
  lien?: string;
  acceptTokenHash: string;
  tokenEncrypted: string;
  acceptUntil: string;
  pdf: Buffer;
  fileName: string;
  presign: { png: Buffer; name: string; role: string | null; at: string } | null;
};

/**
 * `canal` : « email » pour un e-mail réservé ; « lien » ou « main_propre » pour le verrou que prennent le lien à partager et
 * « Remis en main propre » le temps d'écrire leur envoi (formes-base.md q) : rien ne part par e-mail pour eux.
 */
/**
 * `incomplet` : une réservation d'e-mail lue sans tout ce qui devait partir (reservation-lue.ts) ; elle bloque comme les
 * autres, mais ne se confirme ni ne se renvoie : seul « Non, il n'est pas parti » la retire.
 */
export type Reservation = Preparation & { reservedAt: string; canal?: "email" | "lien" | "main_propre"; incomplet?: boolean };

/** Les réponses possibles à un envoi en suspens, dans l'ordre des boutons. */
export type GesteEnSuspens = "confirmer" | "renvoyer" | "abandonner";

/**
 * Ce que dit « Envoi à confirmer », selon la voie de l'envoi en suspens : un e-mail (son adresse, les trois réponses), le
 * lien à partager ou « Remis en main propre » interrompus (aucune adresse : seul « Non, il n'est pas parti »), un e-mail lu
 * incomplet (pareil). Les cinq premières minutes, aucun geste.
 */
export function texteEnvoiEnSuspens(r: { etat: "en_cours" | "non_confirme"; canal: NonNullable<Reservation["canal"]>; recipient: string | null; incomplet?: boolean }): {
  phrase: string;
  gestes: GesteEnSuspens[];
} {
  const enCours = r.etat === "en_cours";
  if (r.canal === "lien") {
    return enCours
      ? { phrase: "Le lien à partager est en train d'être préparé… Rechargez la page dans un instant.", gestes: [] }
      : { phrase: "La préparation du lien à partager a été interrompue : le lien n'a pas été donné. Répondez « Non, il n'est pas parti », puis recommencez.", gestes: ["abandonner"] };
  }
  if (r.canal === "main_propre") {
    return enCours
      ? { phrase: "« Remis en main propre » est en train d'être noté… Rechargez la page dans un instant.", gestes: [] }
      : { phrase: "« Remis en main propre » a été interrompu avant d'être noté. Répondez « Non, il n'est pas parti », puis recommencez.", gestes: ["abandonner"] };
  }
  const a = r.recipient ? ` à ${r.recipient}` : "";
  if (enCours) return { phrase: `Envoi par e-mail en cours${a}… Rechargez la page dans quelques minutes.`, gestes: [] };
  if (r.incomplet || !r.recipient) return { phrase: ENVOI_INCOMPLET, gestes: ["abandonner"] };
  return { phrase: `Envoi par e-mail non confirmé${a} : vérifiez la copie dans votre boîte d'envoi.`, gestes: ["confirmer", "renvoyer", "abandonner"] };
}

/** Refus de confirmer ou de renvoyer un e-mail réservé lu incomplet : rien d'inventé ne part ni n'est noté. */
export const ENVOI_INCOMPLET =
  "Cet envoi par e-mail a été interrompu et ne peut pas être vérifié : répondez « Non, il n'est pas parti », puis envoyez le devis à nouveau.";

/** Refus de confirmer ou de renvoyer le verrou d'un lien ou d'une remise en main propre : ce n'est pas un e-mail. */
export const PAS_UN_EMAIL = "Ce n'était pas un e-mail mais un lien à partager ou une remise en main propre, interrompu : répondez « Non, il n'est pas parti », puis recommencez.";

/** Accès à la base (clé de service), passés par src/quotes/send.ts ; les tests en passent un faux. */
export type Depot = {
  lire(quoteId: string): Promise<Reservation | null>;
  /** reserver_envoi_devis : la date de la réservation, ou l'erreur de la base (code YZ0xx). */
  reserver(quoteId: string, p: Preparation): Promise<{ reservedAt: string } | { error: { code?: string; message: string } }>;
  /** Supprime la réservation, seulement si elle porte encore cette date. */
  liberer(quoteId: string, reservedAt: string): Promise<boolean>;
  /** Nouvelle date de réservation (« Renvoyer »), seulement si elle porte encore l'ancienne. */
  renouveler(quoteId: string, ancienne: string, nouvelle: string): Promise<boolean>;
  /** quotes.send_error (affiché sur la page du devis). */
  noterEchec(quoteId: string, message: string): Promise<void>;
  /**
   * L'envoi est parti : PDF et jeton gardés, colonnes d'envoi et suivi (envoyé le `datedAt`), puis la réservation
   * supprimée. null si tout est écrit ; SIGNE_PENDANT_L_ENVOI si le client a signé le devis entre-temps (rien n'est noté, la
   * réservation est libérée) ; sinon la raison (la réservation reste : « Oui, il est parti » réessaie).
   */
  enregistrer(quoteId: string, r: Reservation, messageId: string | null): Promise<string | null>;
};

export type Transport = (
  companyId: string,
  email: { to: string; subject: string; text: string; html: string; attachments: { filename: string; content: Buffer; contentType: string }[] },
) => Promise<string>;

export const ENVOI_DEVIS_EN_COURS = "Un envoi de ce devis est déjà en cours : rien n'est reparti.";
export const ENVOI_DEVIS_NON_CONFIRME =
  "Envoi non confirmé : vérifiez la copie dans votre boîte, puis répondez « Oui, il est parti », « Renvoyer » ou « Non, il n'est pas parti ». Rien n'est reparti.";
export const ENVOI_DEVIS_INCERTAIN =
  "Le serveur d'envoi a répondu une erreur après avoir peut-être reçu l'e-mail : vérifiez la copie dans votre boîte, puis répondez « Oui, il est parti », « Renvoyer » ou « Non, il n'est pas parti » (quelques minutes après l'envoi). Rien n'est reparti.";
/** Rendu par Depot.enregistrer quand le devis a été signé pendant l'envoi : rien n'est noté, la réservation est libérée. */
export const SIGNE_PENDANT_L_ENVOI = "signe_pendant_l_envoi";
export const MESSAGE_SIGNE_PENDANT_L_ENVOI =
  "Ce devis a été signé pendant l'envoi (en ligne par le client, ou noté signé sur papier) : il est signé, l'envoi n'est pas noté et la réservation est libérée. Rien d'autre à faire.";

export const DEVIS_CHANGE_ENVOI = "Le devis a été modifié entre-temps : rechargez la page avant de l'envoyer. Rien n'est parti.";

/** « en_cours » : réservé il y a moins de cinq minutes ; « non_confirme » : plus vieux ; null : rien en suspens. */
export function etatReservation(r: { reservedAt: string } | null, maintenant = Date.now()): "en_cours" | "non_confirme" | null {
  if (!r) return null;
  const reserve = Date.parse(r.reservedAt);
  return Number.isFinite(reserve) && maintenant - reserve < DELAI_CONFIRMATION_MS ? "en_cours" : "non_confirme";
}

/** Refus de reserver_envoi_devis reconnus à leur code (formes-base.md, b). */
function refusReservation(error: { code?: string; message: string }, signe: string, perdu: string, prix: string): string {
  return (
    phraseDuRefus(error, { YZ013: ENVOI_DEVIS_EN_COURS, YZ014: DEVIS_CHANGE_ENVOI, YZ010: signe, YZ015: perdu, YZ012: prix }) ??
    "Enregistrement impossible : réessayez. Rien n'est parti."
  );
}

function emailDe(r: Preparation) {
  return {
    to: r.recipient,
    subject: r.subject,
    text: r.text,
    html: r.html,
    attachments: [{ filename: r.fileName, content: r.pdf, contentType: "application/pdf" }],
  };
}

type Issue = { error?: string; message?: string; written?: boolean };

/** Le transport a échoué : « incertain » garde la réservation ; « avant » (rien n'est parti) la relâche, avec l'erreur. */
async function apresEchec(depot: Depot, quoteId: string, reservedAt: string, e: unknown, renvoi: boolean): Promise<Issue> {
  const message = (e as Error)?.message ?? "erreur inconnue";
  if ((e as { moment?: unknown })?.moment === "incertain") {
    console.error("Envoi d'un devis : erreur après l'envoi possible, réservation gardée", { quoteId, code: (e as { code?: unknown }).code ?? null });
    return { error: ENVOI_DEVIS_INCERTAIN };
  }
  // Un renvoi qui échoue avant de partir garde la réservation : le premier envoi n'est toujours pas confirmé.
  if (!renvoi) await depot.liberer(quoteId, reservedAt);
  await depot.noterEchec(quoteId, message);
  const fin = renvoi ? " Le premier envoi reste à confirmer." : "";
  if ((e as { adresseRefusee?: unknown })?.adresseRefusee === true) return { error: `${message} Corrigez l'adresse du destinataire.${fin}`, written: true };
  return { error: `Le devis n'est pas parti : ${message}${fin}`, written: true };
}

/**
 * Réserve, envoie, enregistre. Les refus (signé, perdu, prix) ont déjà été dits par l'appelant ; la base les redit sous son
 * verrou. `refus` : les phrases de l'appelant pour ces codes.
 */
export async function envoyerReserve(
  depot: Depot,
  envoyer: Transport,
  quoteId: string,
  companyId: string,
  p: Preparation,
  refus: { signe: string; perdu: string; prix: string },
): Promise<Issue> {
  const existante = await depot.lire(quoteId);
  if (existante) return { error: etatReservation(existante) === "en_cours" ? ENVOI_DEVIS_EN_COURS : ENVOI_DEVIS_NON_CONFIRME };
  const reserve = await depot.reserver(quoteId, p);
  if ("error" in reserve) return { error: refusReservation(reserve.error, refus.signe, refus.perdu, refus.prix) };
  const r: Reservation = { ...p, reservedAt: reserve.reservedAt };
  let messageId: string;
  try {
    messageId = await envoyer(companyId, emailDe(r));
  } catch (e) {
    return apresEchec(depot, quoteId, r.reservedAt, e, false);
  }
  const echec = await depot.enregistrer(quoteId, r, messageId);
  if (echec === SIGNE_PENDANT_L_ENVOI) return { message: MESSAGE_SIGNE_PENDANT_L_ENVOI, written: true };
  if (echec) return { error: `Le devis est parti à ${r.recipient}, mais l'envoi n'a pas pu être enregistré (${echec}) : répondez « Oui, il est parti ».`, written: true };
  return { message: `Devis envoyé à ${r.recipient}.`, written: true };
}

/** « Oui, il est parti » : l'envoi jamais confirmé est noté, daté de la réservation. Refusé pendant les cinq premières minutes. */
export async function confirmerEnvoi(depot: Depot, quoteId: string, maintenant = Date.now()): Promise<Issue> {
  const r = await depot.lire(quoteId);
  const etat = etatReservation(r, maintenant);
  if (!r || !etat) return { error: "Aucun envoi de ce devis n'attend de confirmation : rechargez la page." };
  if (etat === "en_cours") return { error: "L'envoi est encore en cours : attendez quelques minutes avant de confirmer." };
  if (r.canal && r.canal !== "email") return { error: PAS_UN_EMAIL };
  if (r.incomplet) return { error: ENVOI_INCOMPLET };
  const echec = await depot.enregistrer(quoteId, r, null);
  if (echec === SIGNE_PENDANT_L_ENVOI) return { message: MESSAGE_SIGNE_PENDANT_L_ENVOI, written: true };
  if (echec) return { error: `Enregistrement impossible (${echec}) : réessayez.` };
  return { message: `Devis noté comme envoyé à ${r.recipient}.`, written: true };
}

/** « Non, il n'est pas parti » : la réservation est retirée (rien n'est noté envoyé) ; le devis peut repartir ou changer. */
export async function abandonnerEnvoi(depot: Depot, quoteId: string, maintenant = Date.now()): Promise<Issue> {
  const r = await depot.lire(quoteId);
  const etat = etatReservation(r, maintenant);
  if (!r || !etat) return { error: "Aucun envoi de ce devis n'attend de confirmation : rechargez la page." };
  if (etat === "en_cours") return { error: "L'envoi est encore en cours : attendez quelques minutes." };
  if (!(await depot.liberer(quoteId, r.reservedAt))) return { error: "L'envoi a changé entre-temps : rechargez la page." };
  return { message: "Noté : le devis n'est pas parti. Vous pouvez le corriger ou l'envoyer à nouveau.", written: true };
}

/**
 * « Renvoyer » : le même e-mail (même lien, même PDF) part à nouveau ; seulement un envoi non confirmé (plus de cinq
 * minutes), et un seul renvoi à la fois (nouvelle date posée seulement si l'ancienne est encore là). `avertissement` : la
 * phrase de la confirmation à montrer avant (texteRenvoi).
 */
export async function renvoyerEnvoi(depot: Depot, envoyer: Transport, quoteId: string, companyId: string, maintenant = Date.now()): Promise<Issue> {
  const r = await depot.lire(quoteId);
  const etat = etatReservation(r, maintenant);
  if (!r || !etat) return { error: "Aucun envoi de ce devis n'attend de confirmation : rechargez la page." };
  if (etat === "en_cours") return { error: "Un envoi de ce devis est en cours : attendez quelques minutes avant de renvoyer. Rien n'est reparti." };
  if (r.canal && r.canal !== "email") return { error: PAS_UN_EMAIL };
  if (r.incomplet) return { error: ENVOI_INCOMPLET };
  // Le lien du client n'a pas pu être remis dans le message gardé : jamais un e-mail sans lien, ou avec le repère.
  if (lienManquant(r.text, r.html)) return { error: LIEN_A_REFAIRE };
  const nouvelle = new Date(maintenant).toISOString();
  if (!(await depot.renouveler(quoteId, r.reservedAt, nouvelle))) return { error: "L'envoi a changé entre-temps (un renvoi est peut-être parti) : rechargez la page. Rien n'est reparti." };
  const renvoi: Reservation = { ...r, reservedAt: nouvelle };
  let messageId: string;
  try {
    messageId = await envoyer(companyId, emailDe(renvoi));
  } catch (e) {
    return apresEchec(depot, quoteId, nouvelle, e, true);
  }
  const echec = await depot.enregistrer(quoteId, renvoi, messageId);
  if (echec === SIGNE_PENDANT_L_ENVOI) return { message: MESSAGE_SIGNE_PENDANT_L_ENVOI, written: true };
  if (echec) return { error: `Le devis est reparti à ${r.recipient}, mais l'envoi n'a pas pu être enregistré (${echec}) : répondez « Oui, il est parti ».`, written: true };
  return { message: `Devis renvoyé à ${r.recipient}.`, written: true };
}

/** La phrase de la confirmation de « Renvoyer », qui dit la vérité (celle des lettres). */
export function avertissementRenvoi(destinataire: string | null) {
  return texteRenvoi(destinataire);
}

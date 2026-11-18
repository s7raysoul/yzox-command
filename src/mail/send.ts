import { domainToASCII } from "node:url";
import nodemailer from "nodemailer";
import { decryptSecret } from "@/lib/crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { masquerAdresses } from "@/lib/journal";

export { masquerAdresses };

export const DEFAULT_SMTP = { host: "mail.infomaniak.com", port: 465 };

/** Réglages d'envoi d'une entreprise, sans le mot de passe (affichables). */
export async function mailSettingsSummary(companyId: string) {
  const { data } = await createAdminClient()
    .from("company_mail_settings")
    .select("smtp_host, smtp_port, smtp_user, from_name, verified_at")
    .eq("company_id", companyId)
    .maybeSingle();
  return data;
}

/** Entreprises dont l'envoi d'e-mails est configuré. */
export async function companiesWithMail() {
  const { data } = await createAdminClient().from("company_mail_settings").select("company_id");
  return new Set((data ?? []).map((row) => row.company_id));
}

async function transportFor(companyId: string) {
  const { data } = await createAdminClient()
    .from("company_mail_settings")
    .select("*")
    .eq("company_id", companyId)
    .maybeSingle();
  if (!data) throw new Error("L'envoi d'e-mails n'est pas configuré pour cette entreprise.");
  const transport = nodemailer.createTransport(reglagesTransport(data, decryptSecret(data.password_encrypted)));
  return { transport, settings: data };
}

/**
 * Les réglages du transport, les mêmes qu'avant le lot 3 (testés à part, pour qu'ils ne changent pas sans le vouloir) : seule
 * la connexion est bornée (15 s). Ni délai d'accueil ni délai de silence (socketTimeout) : ce dernier se déclencherait aussi
 * pendant que le serveur d'envoi analyse le message reçu, avant son « 250 OK » (la norme conseille dix minutes à cet
 * endroit) ; un serveur lent donnerait « Envoi impossible » pour un e-mail parti, et un second envoi au premier essai suivant.
 * Depuis nodemailer 10.1, ces 15 s couvrent toute la mise en route : trouver le serveur, se connecter, chiffrer, recevoir son
 * accueil (avant, l'accueil avait en plus jusqu'à 30 s). Un serveur plus lent que cela donne une erreur « avant » : rien n'est parti.
 * Le mot de passe ne part jamais sans chiffrement : SSL dès la connexion sur le port 465 (Infomaniak), STARTTLS exigé sur tout
 * autre port (sans lui, nodemailer s'identifierait en clair auprès d'un serveur qui ne propose pas le chiffrement). Un serveur
 * qui refuse STARTTLS donne ETLS, classé « avant ». Un serveur qui l'accepte puis échoue (certificat refusé, réponse qui n'est
 * pas du TLS, coupure) donne ESOCKET, classé « incertain » : rien n'est parti non plus, mais le code ne dit pas à quel moment
 * la connexion a lâché, donc on reste prudent (moment.test.ts).
 * Ce fichier sert à tous les envois (lettres, offres, devis, relances, récapitulatif).
 */
export function reglagesTransport(
  data: { smtp_host: string; smtp_port: number; smtp_user: string },
  pass: string,
) {
  const ssl = data.smtp_port === 465;
  return {
    host: data.smtp_host,
    port: data.smtp_port,
    secure: ssl,
    ...(ssl ? {} : { requireTLS: true }),
    auth: { user: data.smtp_user, pass },
    connectionTimeout: 15_000,
  };
}

/** Vérifie la connexion et l'identifiant auprès du serveur d'envoi. */
export async function verifyCompanyMail(companyId: string) {
  const { transport } = await transportFor(companyId);
  await transport.verify();
  await createAdminClient()
    .from("company_mail_settings")
    .update({ verified_at: new Date().toISOString() })
    .eq("company_id", companyId);
}

/**
 * Envoie un e-mail depuis l'adresse de l'entreprise, avec une copie cachée à cette même adresse (trace de l'envoi),
 * sauf s'il lui est adressé.
 * `html` (facultatif) ajoute une version mise en forme à côté du texte brut ; `attachments` joint des fichiers (devis PDF) ;
 * `replyTo` : adresse de réponse (question d'un client transmise à l'entreprise : « Répondre » écrit au client).
 * Renvoie le Message-ID attribué à l'e-mail.
 */
export async function sendCompanyEmail(
  companyId: string,
  message: {
    to: string;
    subject: string;
    text: string;
    html?: string;
    replyTo?: string;
    attachments?: { filename: string; content: Buffer; contentType?: string }[];
  },
) {
  const { transport, settings } = await transportFor(companyId);
  let info: { messageId: string; rejected?: unknown };
  try {
    info = await transport.sendMail(contenuEnvoi(settings, message));
  } catch (e) {
    throw erreurDEnvoi(e, message.to);
  }
  // Le serveur a refusé le destinataire mais accepté la copie cachée : rien n'est parti chez le destinataire (accord du patron
  // du 16.11.2026) ; l'envoi n'est jamais noté parti.
  if (adresseRefusee(info.rejected, message.to)) throw adresseRefuseeErreur();
  return info.messageId;
}

/** Le serveur d'envoi a refusé l'adresse du destinataire : rien n'est parti chez lui (chaque appelant dit la suite). */
export const ADRESSE_REFUSEE = "L'e-mail n'est pas parti : l'adresse a été refusée.";

const adresseRefuseeErreur = () => Object.assign(new Error(ADRESSE_REFUSEE), { code: "EENVELOPE", moment: "avant" as const, adresseRefusee: true });

/**
 * Une adresse comme la bibliothèque d'envoi l'écrit dans l'enveloppe : sans caractères de contrôle ni chevrons, le domaine en
 * minuscules et en punycode (« bureau@müller.ch » → « bureau@xn--mller-kva.ch ») ; comparée sans la casse.
 */
export function adresseNormalisee(adresse: string): string {
  const a = adresse.replace(/[\x00-\x1F<>]+/g, " ").trim();
  const at = a.lastIndexOf("@");
  if (at < 0) return a.toLowerCase();
  const domaine = a.slice(at + 1).toLowerCase();
  return `${a.slice(0, at)}@${domainToASCII(domaine) || domaine}`.toLowerCase();
}

/** Le destinataire est-il dans les adresses refusées par le serveur (nodemailer : rejected) ? */
export function adresseRefusee(rejected: unknown, to: string): boolean {
  const cible = adresseNormalisee(to);
  return Array.isArray(rejected) && rejected.some((a) => {
    const adresse = typeof a === "string" ? a : (a as { address?: unknown })?.address;
    return typeof adresse === "string" && adresseNormalisee(adresse) === cible;
  });
}

/** Toute adresse e-mail d'un texte d'erreur du serveur remplacée par « [adresse] » (jamais gardée ni affichée). */
/**
 * L'erreur d'un envoi, prête à être gardée et affichée : le moment de l'erreur (momentDeLErreur) l'accompagne (« avant », rien
 * n'a pu partir ; « incertain », le serveur a peut-être reçu l'e-mail) ; le destinataire refusé donne ADRESSE_REFUSEE ; toute
 * adresse e-mail du texte du serveur est masquée.
 */
export function erreurDEnvoi(e: unknown, to: string): unknown {
  if (!(e instanceof Error)) return e;
  if (adresseRefusee((e as { rejected?: unknown }).rejected, to)) return adresseRefuseeErreur();
  const moment = momentDeLErreur(e);
  // Les adresses que nodemailer joint à l'erreur (refusées, acceptées, l'enveloppe) ne la suivent pas plus loin.
  for (const champ of ["rejected", "rejectedErrors", "accepted", "envelope"]) delete (e as unknown as Record<string, unknown>)[champ];
  e.message = masquerAdresses(e.message);
  const avecReponse = e as Error & { response?: unknown };
  if (typeof avecReponse.response === "string") avecReponse.response = masquerAdresses(avecReponse.response);
  return Object.assign(e, { moment });
}

/**
 * Quand une erreur d'envoi est-elle arrivée ? « avant » : rien n'a pu partir (connexion impossible, identification refusée,
 * destinataire ou message refusé par le serveur, chiffrement refusé) ; « incertain » : la connexion s'est coupée ou a répondu de
 * travers en route, le serveur a peut-être déjà reçu l'e-mail. Toute erreur qu'on ne sait pas classer est « incertain ».
 */
export type MomentErreur = "avant" | "incertain";

const AVANT = new Set(["EAUTH", "EENVELOPE", "EMESSAGE", "EDNS", "ETLS", "EREQUIRETLS"]);
// Erreurs de la connexion elle-même, avant toute commande : délai de connexion, accueil jamais reçu, serveur introuvable ou
// refusant la connexion.
const CONNEXION_IMPOSSIBLE = /^(Connection timeout|Greeting never received)|\b(connect|getaddrinfo)\b|ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|EAI_AGAIN/;

export function momentDeLErreur(e: unknown): MomentErreur {
  const err = (e ?? {}) as { code?: unknown; message?: unknown };
  const code = typeof err.code === "string" ? err.code : null;
  if (code && AVANT.has(code)) return "avant";
  const message = typeof err.message === "string" ? err.message : "";
  if ((code === "ECONNECTION" || code === "ETIMEDOUT" || code === "ESOCKET") && CONNEXION_IMPOSSIBLE.test(message)) return "avant";
  return "incertain";
}

/** Ce qui part, exactement : expéditeur, destinataire, copie cachée, objet, texte (et le reste s'il y en a). Testé à part. */
export function contenuEnvoi(
  settings: { smtp_user: string; from_name: string | null },
  message: { to: string; subject: string; text: string; html?: string; replyTo?: string; attachments?: { filename: string; content: Buffer; contentType?: string }[] },
) {
  const from = settings.from_name ? `"${settings.from_name.replace(/"/g, "")}" <${settings.smtp_user}>` : settings.smtp_user;
  return {
    from,
    to: message.to,
    // Pas de copie cachée quand l'e-mail est adressé à la boîte elle-même (avis d'acceptation d'un devis) : il arriverait en double.
    ...(message.to.trim().toLowerCase() === settings.smtp_user.trim().toLowerCase() ? {} : { bcc: settings.smtp_user }),
    subject: message.subject,
    text: message.text,
    ...(message.html ? { html: message.html } : {}),
    ...(message.replyTo ? { replyTo: message.replyTo } : {}),
    ...(message.attachments?.length ? { attachments: message.attachments } : {}),
  };
}

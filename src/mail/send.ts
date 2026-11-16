import nodemailer from "nodemailer";
import { decryptSecret } from "@/lib/crypto";
import { createAdminClient } from "@/lib/supabase/admin";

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
 * Ce fichier sert à tous les envois (lettres, offres, devis, relances, récapitulatif).
 */
export function reglagesTransport(
  data: { smtp_host: string; smtp_port: number; smtp_user: string },
  pass: string,
) {
  return {
    host: data.smtp_host,
    port: data.smtp_port,
    secure: data.smtp_port === 465,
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
  try {
    const info = await transport.sendMail(contenuEnvoi(settings, message));
    return info.messageId;
  } catch (e) {
    // Le moment de l'erreur (momentDeLErreur) accompagne l'erreur, inchangée : « avant », rien n'a pu partir ; « incertain »,
    // le serveur a peut-être reçu l'e-mail (l'envoi ne doit pas se refaire sans vérifier).
    if (e instanceof Error) Object.assign(e, { moment: momentDeLErreur(e) });
    throw e;
  }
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

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { ACCEPT_LINK_MARKER } from "./email";
import { etatReservation, texteEnvoiEnSuspens } from "./envoi-reserve";
import { hashAcceptToken } from "./jeton";
import { lireLesDevisParEtat } from "./par-etat";
import { lirePdfSigne } from "./pdf-signe";
import { reservationDeLaLigne } from "./reservation-lue";
import { sha256Hex } from "./signature";
import nodemailer from "nodemailer";
import { contenuEnvoi } from "@/mail/send";
import { ouvrirFauxSmtp } from "@/test/faux-smtp";
import { boiteNonReglee, envoyerReponse, preparerReponse } from "./reponses";

// Deux états qu'on ne peut pas déclencher à l'écran, joués contre la BASE LOCALE (jamais la production) : « Envoi à
// confirmer » (e-mail, puis lien) et le PDF signé en ligne. Ce que l'écran recevrait est relu avec le même code que les
// pages. Aucun e-mail ne part, aucune IA. Les devis « [Essai] » créés ici sont supprimés à la fin, et le compteur de numéros
// de l'entreprise d'essai remis comme avant. Lancé seulement sur demande :
//   BASE_LOCALE=1 pnpm exec tsx --env-file=.env.local --test src/quotes/base-locale.test.ts

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const ACTIF = process.env.BASE_LOCALE === "1" && /^http:\/\/(127\.0\.0\.1|localhost):/.test(URL);
const C = "9dc6945b-4b3d-4c5d-81dd-3958bb2cd791";
const psql = (sql: string) => execFileSync("docker", ["exec", "-i", "supabase_db_yzox-command", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-tAq"], { input: sql }).toString().trim();

let admin: SupabaseClient<Database>;
let equipe: SupabaseClient<Database>;
let compteurAvant = "";
const poste = { cfc: null, designation: "[Essai] Carrelage", quantity: 10, unit: "m2", matched_item_id: null, item_label: null, unit_price: 100, total: 1000, confidence: null, source: null, note: null };

async function nouveau(titre: string) {
  const { data, error } = await admin
    .from("quotes")
    .insert({ company_id: C, title: `[Essai] ${titre}`, description: "[Essai]", status: "done", positions: [poste], total: 1000, version: 1, client_name: "[Essai] Client" } as never)
    .select("id, number")
    .single();
  if (error || !data) throw new Error(`création : ${error?.message}`);
  return data;
}

before(async () => {
  if (!ACTIF) return;
  admin = createClient<Database>(URL, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  equipe = createClient<Database>(URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  const { error } = await equipe.auth.signInWithPassword({ email: process.env.DEV_USER_EMAIL!, password: process.env.DEV_USER_PASSWORD! });
  if (error) throw new Error("connexion impossible");
  compteurAvant = psql(`select coalesce((select last_number::text from public.quote_counters where company_id = '${C}' and year = extract(year from now())::int), 'absent');`);
});

after(() => {
  if (!ACTIF) return;
  // Les devis signés refusent la suppression (garde de la base) : levée le temps de la transaction, sur les lignes d'essai.
  psql(`begin;
    alter table public.quotes disable trigger quotes_signe_garde;
    alter table public.quote_sent_pdfs disable trigger quote_sent_pdfs_signe_garde;
    alter table public.quote_acceptances disable trigger quote_acceptances_garde;
    delete from public.quotes where company_id = '${C}' and title like '[Essai]%';
    alter table public.quote_acceptances enable trigger quote_acceptances_garde;
    alter table public.quote_sent_pdfs enable trigger quote_sent_pdfs_signe_garde;
    alter table public.quotes enable trigger quotes_signe_garde;
    ${compteurAvant === "absent" ? `delete from public.quote_counters where company_id = '${C}' and year = extract(year from now())::int;` : `update public.quote_counters set last_number = ${Number(compteurAvant)} where company_id = '${C}' and year = extract(year from now())::int;`}
    commit;`);
  const reste = psql(`select count(*) from public.quotes where company_id = '${C}' and title like '[Essai]%';`);
  assert.equal(reste, "0");
});

test("« Envoi à confirmer » : ce que l'écran reçoit pour un e-mail non confirmé, puis pour un lien interrompu", { skip: !ACTIF && "base locale seulement (BASE_LOCALE=1)" }, async () => {
  const d = await nouveau("envoi à confirmer");
  const jeton = randomBytes(32).toString("base64url");
  const { error: res } = await admin.rpc("reserver_envoi_devis", {
    p_quote_id: d.id, p_version: 1, p_recipient: "client@example.invalid", p_subject: "[Essai] Devis", p_text_body: `[Essai] ${ACCEPT_LINK_MARKER}`,
    p_html_body: `<a href="${ACCEPT_LINK_MARKER}">[Essai]</a>`, p_accept_token_hash: hashAcceptToken(jeton), p_token_encrypted: encryptSecret(jeton),
    p_accept_until: "2099-12-31", p_pdf: "\\x255044462d", p_file_name: "essai.pdf",
  } as never);
  assert.equal(res, null);
  // Six minutes plus tard : plus « en cours », mais « non confirmé ».
  await admin.from("quote_send_reservations").update({ reserved_at: new Date(Date.now() - 6 * 60_000).toISOString() }).eq("quote_id", d.id);
  const { data: ligne } = await admin.from("quote_send_reservations").select("*").eq("quote_id", d.id).single();
  // Le lien refait depuis le jeton chiffré, comme lireReservation (l'adresse de l'hôte, lue dans la requête, est fixée ici).
  const lien = `https://app.exemple.ch/devis/accepter/${decryptSecret(ligne!.token_encrypted!)}`;
  assert.equal(lien.endsWith(jeton), true);
  const r = reservationDeLaLigne(ligne!, lien);
  const etat = etatReservation(r);
  assert.equal(etat, "non_confirme");
  assert.equal(r.text, `[Essai] ${lien}`);
  assert.deepEqual(texteEnvoiEnSuspens({ etat: etat!, canal: r.canal!, recipient: r.recipient }), {
    phrase: "Envoi par e-mail non confirmé à client@example.invalid : vérifiez la copie dans votre boîte d'envoi.",
    gestes: ["confirmer", "renvoyer", "abandonner"],
  });
  const lu = await lireLesDevisParEtat(equipe, { companyId: C });
  const l = lu.listes.a_finir.find((x) => x.id === d.id);
  assert.deepEqual([l?.aFinir, l?.envoiPar, lu.nombres.envoisAConfirmer >= 1], ["envoi_non_confirme", "email", true]);

  // Un lien à partager interrompu : la même réservation, sans adresse.
  await admin.from("quote_send_reservations").delete().eq("quote_id", d.id);
  const { error: verrou } = await admin.rpc("reserver_envoi_devis", { p_quote_id: d.id, p_version: 1, p_channel: "lien" } as never);
  assert.equal(verrou, null);
  await admin.from("quote_send_reservations").update({ reserved_at: new Date(Date.now() - 6 * 60_000).toISOString() }).eq("quote_id", d.id);
  const { data: ligne2 } = await admin.from("quote_send_reservations").select("*").eq("quote_id", d.id).single();
  const r2 = reservationDeLaLigne(ligne2!, null);
  assert.deepEqual(texteEnvoiEnSuspens({ etat: etatReservation(r2)!, canal: r2.canal!, recipient: null }).gestes, ["abandonner"]);
  const lu2 = await lireLesDevisParEtat(equipe, { companyId: C });
  assert.equal(lu2.listes.a_finir.find((x) => x.id === d.id)?.envoiPar, "lien");
  await admin.from("quote_send_reservations").delete().eq("quote_id", d.id);
});

test("PDF signé en ligne : la signature écrite par la base, puis le PDF que l'équipe télécharge", { skip: !ACTIF && "base locale seulement (BASE_LOCALE=1)" }, async () => {
  const d = await nouveau("PDF signé");
  const jeton = randomBytes(32).toString("base64url");
  const hash = hashAcceptToken(jeton);
  const pdf = Buffer.from("%PDF-1.4 [Essai] devis signé");
  const { error: envoi } = await admin
    .from("quotes")
    .update({ sent_at: new Date().toISOString(), sent_version: 1, sent_channel: "lien", accept_token_hash: hash, accept_until: "2099-12-31", outcome: "devis" } as never)
    .eq("id", d.id);
  assert.equal(envoi, null);
  await admin.from("quote_sent_tokens").insert({ accept_token_hash: hash, quote_id: d.id });
  const { error: garde } = await admin.from("quote_sent_pdfs").upsert({ quote_id: d.id, accept_token_hash: hash, file_name: `Devis ${d.number} (Essai).pdf`, pdf: `\\x${pdf.toString("hex")}` });
  assert.equal(garde, null);
  // La signature, comme acceptQuote l'écrit (sans les e-mails qui suivent).
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c90000000049454e44ae426082", "hex");
  const { data: preuve, error } = await admin.rpc("accept_quote_signed", {
    p_quote_id: d.id, p_version: 1, p_token_hash: hash, p_accepted_at: new Date().toISOString(), p_name: "[Essai] Client", p_title: "[Essai] PDF signé",
    p_gross: 1081, p_net: 1000, p_consent_text: "[Essai] J'accepte ce devis.", p_signature_png: `\\x${png.toString("hex")}`, p_pdf_sha256: sha256Hex(pdf),
  } as never);
  assert.equal(error, null);
  assert.ok(preuve);
  const lu = await lirePdfSigne(equipe, admin, d.id);
  assert.ok("pdf" in lu, JSON.stringify(lu));
  assert.deepEqual([lu.pdf.equals(pdf), lu.fileName], [true, `Devis ${d.number} (Essai) (signé).pdf`]);
  // Le journal des envois garde aussi ce PDF (une ligne par envoi) : c'est lui qui est servi en premier.
  const { data: journal } = await admin.from("quote_envois").select("pdf").eq("quote_id", d.id).eq("accept_token_hash", hash);
  assert.ok(journal?.some((j) => j.pdf));
});

test("répondre à la question d'un client : boîte non réglée refusée, puis envoi au faux serveur local, noté dans la base", { skip: !ACTIF && "base locale seulement (BASE_LOCALE=1)" }, async () => {
  const d = await nouveau("réponse au client");
  await admin.from("quotes").update({ sent_at: new Date().toISOString(), sent_version: 1, sent_channel: "main_propre", sent_to: "client@example.invalid", outcome: "devis" } as never).eq("id", d.id);
  const { data: question, error: q } = await admin
    .from("quote_messages")
    .insert({ quote_id: d.id, quote_version: 1, kind: "question", body: "[Essai] Le délai de pose est-il de deux semaines ?", created_at: "2026-11-16T09:00:00Z" })
    .select("id")
    .single();
  assert.equal(q, null);
  const { data: utilisateur } = await equipe.auth.getUser();
  const p = await preparerReponse(equipe, utilisateur.user!.id, question!.id, "Bonjour,\n\nOui, deux semaines dès la commande. (Essai)");
  assert.ok("replyId" in p, JSON.stringify(p));
  const { data: entreprise } = await admin.from("companies").select("name").eq("id", C).single();
  // L'entreprise d'essai n'a pas de boîte réglée : refus clair, rien de réservé.
  const smtp = await ouvrirFauxSmtp();
  try {
    const transport = nodemailer.createTransport({ host: "127.0.0.1", port: smtp.port, secure: false, ignoreTLS: true });
    const envoyer = async (_c: string, m: { to: string; subject: string; text: string; html?: string }) =>
      (await transport.sendMail(contenuEnvoi({ smtp_user: "devis@entreprise-essai.invalid", from_name: "[Essai] Entreprise" }, m))).messageId;
    const refus = await envoyerReponse(equipe, utilisateur.user!.id, p.replyId, { envoyer, ouvert: true, admin });
    assert.deepEqual(refus, { error: boiteNonReglee(entreprise!.name) });
    assert.equal(smtp.recus.length, 0);
    // Boîte réglée (essai) : la réponse part au faux serveur, la base la note partie, la question est traitée.
    const r = await envoyerReponse(equipe, utilisateur.user!.id, p.replyId, { envoyer, ouvert: true, admin, boite: async () => ({ smtp_user: "devis@entreprise-essai.invalid" }) });
    assert.deepEqual(r, { message: "Réponse envoyée à client@example.invalid." });
    assert.equal(smtp.recus.length, 1);
    assert.match(smtp.recus[0].brut, /Re_=3A_votre_question_sur_le_devis_n/);
  } finally {
    await smtp.fermer();
  }
  const { data: rep } = await admin.from("quote_message_replies").select("status, sent_at, send_error").eq("id", p.replyId).single();
  assert.deepEqual([rep!.status, rep!.send_error, typeof rep!.sent_at], ["envoye", null, "string"]);
  const { data: m } = await admin.from("quote_messages").select("handled_at").eq("id", question!.id).single();
  assert.equal(typeof m!.handled_at, "string");
  // Partie : elle ne se modifie plus (YZ017), ni par l'écran ni par la clé de service.
  assert.deepEqual(await preparerReponse(equipe, utilisateur.user!.id, question!.id, "Autre. [Essai]"), { error: "La réponse à cette question est déjà partie." });
  const { error: yz } = await admin.from("quote_message_replies").update({ body: "Autre. [Essai]" }).eq("id", p.replyId);
  assert.equal(yz?.code, "YZ017");
});

test("montant final contre la base : écrit et relu, avec ou sans les colonnes de la trace (migration 20261117260000)", { skip: !ACTIF && "base locale seulement (BASE_LOCALE=1)" }, async () => {
  const { lireSuivi, noterSigneSurPapier, noterSuivi } = await import("./papier");
  const { data: colonne } = await admin.from("quotes").select("outcome_amount_origine").limit(1);
  const traceEnBase = colonne !== null;
  const d = await nouveau("montant final");
  const { data: utilisateur } = await equipe.auth.getUser();
  assert.ok("companyId" in (await noterSuivi(equipe, d.id, { montantFinal: "2500", note: "(Essai)" })));
  const lu = await lireSuivi(equipe, d.id);
  assert.equal(lu?.montantFinal, 2500);
  assert.equal(lu?.origineMontant, traceEnBase ? "saisi" : null);
  assert.ok("companyId" in (await noterSigneSurPapier(equipe, utilisateur.user!.id, d.id, { date: new Date().toISOString().slice(0, 10) })));
  const signe = await lireSuivi(equipe, d.id);
  assert.equal(signe?.montantFinal, 1000);
  assert.equal(signe?.origineMontant, traceEnBase ? "envoi" : null);
});

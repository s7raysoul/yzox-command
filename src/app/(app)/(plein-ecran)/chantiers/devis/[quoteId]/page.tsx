import type { Metadata } from "next";
import { relanceAvanceeParLaConsultation } from "@/quotes/relance-consultee";
import { notFound } from "next/navigation";
import { cache } from "react";
import { isAdmin, requireUser } from "@/lib/auth";
import { displayHeading } from "@/lib/sentence-case";
import { UUID_RE } from "@/lib/validation";
import { quoteAmounts, isAcceptedVersion } from "@/quotes/amounts";
import { QUOTE_STALE_MS } from "@/quotes/limits";
import { readPositions } from "@/quotes/positions";
import { optionsSignees } from "./options-signees";
import { pickQuoteSite } from "@/quotes/site";
import { empreinteDesPostes } from "@/quotes/empreinte";
import { signatureBlock } from "@/offers/emails";
import { ICI_LA_REPONSE } from "./reponse-vue";
import { refusEssaiDuDevis, refusSuppression } from "@/quotes/garde-envoi";
import { lireSuivi } from "@/quotes/papier";
import { phraseQuestionQuiAttend, questionQuiAttend } from "@/quotes/question-attente";
import { entreprisesSansPrix, etatDeLaLecture, lectureDuDevis, phraseDeLaLecture } from "@/quotes/lecture-plans";
import { lienPrevenirLeClient } from "@/quotes/prevenir-client";
import { dernierEnvoiCorrige, derniersEnvois, renvoiCorrige } from "@/quotes/renvoi-corrige";
import { cleDeLEcran } from "./cle";
import { EcranDevis } from "./ecran-devis";
import type { DevisServeur, EnvoiServeur } from "./types";
import { mailSettingsSummary } from "@/mail/send";
import { ENVOI_EN_COURS } from "@/offers/texte-envoi";
import { ecritsDeLaRelance, refusDesCrochets } from "@/offers/crochets";
import { contactMailto } from "@/contacts/content";
import { ACCEPT_LINK_MARKER, fillAcceptLink } from "@/quotes/email";
import { followUpAcceptUrl } from "@/quotes/signals";
import { remiseDuDevis } from "@/quotes/positions";
import { avertissementCorrection } from "@/quotes/corriger-envoye";
import { etatDuDevis } from "@/quotes/par-etat";
import { projectHeading, todayZurich } from "@/lib/format";
import { pngDataUrl, readSentPresign, signerMatches } from "@/quotes/presign";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientLabel, startChoices } from "@/today/rules";
import { lireLeRappel } from "@/quotes/rappel";
import { questionDuRappel } from "@/quotes/rappel-mots";
import { quoteSendPending } from "@/quotes/send";
import { reponsesOuvertes, avertissementRenvoiReponse, emailDeReponse } from "@/quotes/reponses";
import { lireLaConsigneDuDevis, type EtatConsigne } from "@/quotes/consigne-serveur";

// La page d'un devis (lot 5, maquette écrans 11, 14 à 16) : plein écran, sous Chantiers. Lue avec la session de l'équipe (RLS).

const lire = cache(async (quoteId: string) => {
  if (!UUID_RE.test(quoteId)) return null;
  const { supabase } = await requireUser();
  const { data: quote } = await supabase
    .from("quotes")
    .select(
      "id, company_id, number, title, client_name, client_address, client_email, client_phone, status, error, description, files, positions, total, remarks, version, created_at, updated_at, sent_at, sent_version, sent_to, sent_channel, accept_until, accepted_at, accepted_name, accepted_version, accepted_net, accepted_gross, outcome, outcome_amount, outcome_note, next_action_on, view_count, last_viewed_at, pdf_download_count, works_start_on, accepted_title, copied_from, signed_on_paper_on, group_id, site_lat, site_lon, site_label, show_site, discount_kind, discount_value, cash_discount_percent, cash_discount_days, intro_text, terms_text, validity_days, client_id, lost_reason, companies(name, legal_name, signature, signatory_name, signatory_role, phone, website, quote_validity_days, quote_payment_terms), projects(id, title, description, nature, commune, canton, address, lat, lon, project_analyses(summary))",
    )
    .eq("id", quoteId)
    .maybeSingle();
  return quote;
});

export async function generateMetadata({ params }: { params: Promise<{ quoteId: string }> }): Promise<Metadata> {
  const q = await lire((await params).quoteId);
  return { title: q ? `Devis ${q.number}` : "Devis introuvable" };
}

/**
 * Lecture « en cours » depuis trop longtemps : la tâche de fond a été interrompue. Comptée depuis le dernier changement du
 * devis (le début de la lecture), comme l'ancienne page : des plans joints à un devis créé hier ne passent pas pour échoués.
 */
function estPerime(depuis: string) {
  return Date.now() - Date.parse(depuis) > QUOTE_STALE_MS;
}

/** Prix actuel des articles de la bibliothèque rattachés aux postes, lus par lots ; jamais écrits. */
async function prixDesArticles(companyId: string, ids: string[]) {
  const { supabase } = await requireUser();
  const prix = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await supabase.from("price_items").select("id, unit_price").eq("company_id", companyId).in("id", ids.slice(i, i + 100));
    for (const item of data ?? []) prix.set(item.id, Number(item.unit_price));
  }
  return prix;
}

export default async function DevisPage({ params, searchParams }: { params: Promise<{ quoteId: string }>; searchParams: Promise<{ nouveau?: string; relance?: string; depuis?: string; plans?: string }> }) {
  const [{ quoteId }, recherche] = await Promise.all([params, searchParams]);
  const q = await lire(quoteId);
  if (!q) notFound();
  const stored = readPositions(q.positions);
  const ids = [...new Set(stored.flatMap((p) => (p.matched_item_id && UUID_RE.test(p.matched_item_id) ? [p.matched_item_id] : [])))];
  const { supabase, user } = await requireUser();
  // Lancés tout de suite, en même temps que les lectures ci-dessous (ils ne dépendent que du devis lu) : les deux derniers
  // envois du journal (« corrigé » se dit d'après le contenu parti, renvoi-corrige.ts) et le rappel d'un mois après « Ne pas
  // relancer » (la règle de la base, day_gestures, et « Le laisser », src/quotes/rappel.ts). Attendus plus bas, où ils servent.
  const envoisLus = q.sent_at ? derniersEnvois(supabase, q.id) : Promise.resolve(null);
  const rappelLance = q.sent_at ? lireLeRappel(supabase, { id: q.id, company_id: q.company_id }, todayZurich()) : Promise.resolve(null);
  // Lus après le contrôle d'accès (le devis a été lu par la session) : réglage d'envoi sans mot de passe, envoi en suspens.
  const [prix, mail, enSuspens, { data: messages }, { data: relances }, { data: signature }, { data: reponses }, { data: autres }, journal, suivi, { data: original }, { data: preuves }, sansPrix, admin, consigneLue] = await Promise.all([
    prixDesArticles(q.company_id, ids),
    q.status === "done" ? mailSettingsSummary(q.company_id) : null,
    q.status === "done" ? quoteSendPending(q.id).catch(() => null) : null,
    q.sent_at
      ? supabase.from("quote_messages").select("id, kind, body, phone, created_at, handled_at").eq("quote_id", q.id).order("created_at", { ascending: false }).limit(10)
      : { data: null },
    q.sent_at
      ? supabase.from("follow_ups").select("id, status, subject, body, recipient_email, send_error, created_at").eq("quote_id", q.id).in("status", ["a_valider", "envoye"]).order("created_at", { ascending: false }).limit(3)
      : { data: null },
    q.status === "done" ? supabase.from("company_signatures").select("signer_name, presign_quotes").eq("company_id", q.company_id).maybeSingle() : { data: null },
    q.sent_at ? supabase.from("quote_message_replies").select("id, message_id, body, status, send_error, recipient_email").eq("quote_id", q.id) : { data: null },
    // Devis créés en même temps pour d'autres entreprises (mêmes plans, mêmes travaux), comme l'ancienne page.
    q.group_id ? supabase.from("quotes").select("id, number, status, companies(name)").eq("group_id", q.group_id).neq("id", q.id).order("created_at") : { data: null },
    // Le journal des envois : la même donnée que le serveur pour « Supprimer » (déjà parti un jour : il s'abandonne).
    supabase.from("quote_envois").select("id", { count: "exact", head: true }).eq("quote_id", q.id),
    // L'origine du montant final, lue si la base a ses colonnes (lireSuivi s'en passe sinon, sans casser).
    lireSuivi(supabase, q.id).catch(() => null),
    // Une copie dit d'où elle vient (« Copie du devis 2026-002 ») : le numéro de l'original, s'il existe encore.
    q.copied_from ? supabase.from("quotes").select("id, number").eq("id", q.copied_from).maybeSingle() : { data: null },
    // Signé en ligne : la preuve de la version acceptée (signature du client, options choisies), la même lecture que l'ancienne
    // page « Chantier signé » (gagne/[kind]/[id]/page.tsx).
    q.accepted_at
      ? supabase.from("quote_acceptances").select("quote_version, signature_png, chosen_options, accept_token_hash").eq("quote_id", q.id).order("quote_version", { ascending: false }).limit(2)
      : { data: null },
    // « Joindre des plans » : l'entreprise a-t-elle des prix ? (entreprisesSansPrix, la règle de « Partir des plans »)
    entreprisesSansPrix(supabase, [q.company_id]).catch(() => ({ vides: [] as string[], illisibles: [] as string[] })),
    // La boîte d'envoi se règle par un administrateur (fiche de l'entreprise) : le lien « Régler l'envoi » ne va qu'à lui.
    isAdmin(supabase, user.id).catch(() => false),
    // « Modifier avec l'IA » : la dernière demande de ce devis (deux lectures de tables, aucune fonction de la base), seulement
    // pour un devis qui se modifie encore. Illisible : comme s'il n'y en avait pas (l'écran relira en cas de besoin).
    q.status === "done" && !q.accepted_at && !q.signed_on_paper_on && q.outcome !== "perdu" && q.outcome !== "gagne"
      ? lireLaConsigneDuDevis(supabase, q.id).catch(() => null)
      : null,
  ]);
  const consigne: EtatConsigne = consigneLue && !("error" in consigneLue) ? consigneLue : { etat: "aucune" };
  // La signature d'avance du patron figée avec l'envoi que le client a signé (clé de service, après le contrôle d'accès : le
  // devis a été lu par la session), comme l'ancienne page ; un renvoi après l'acceptation n'en montre aucune.
  const preuve = q.accepted_at ? (preuves ?? []).find((p) => p.quote_version === q.accepted_version) : undefined;
  const [signatureDAvance, envois] = await Promise.all([
    preuve?.accept_token_hash ? readSentPresign(createAdminClient(), q.id, preuve.accept_token_hash) : null,
    envoisLus,
  ]);
  const perime = q.status === "processing" && estPerime(q.updated_at);
  const montants = isAcceptedVersion(q) ? quoteAmounts(q) : null;
  const projet = Array.isArray(q.projects) ? q.projects[0] : q.projects;
  const entreprise = Array.isArray(q.companies) ? q.companies[0] : q.companies;

  // La question du client qui attend (src/quotes/question-attente.ts : une seule règle, une seule phrase, celles des listes).
  const questionAttente = questionQuiAttend(messages);
  // Le rappel d'un mois après « Ne pas relancer » (lancé plus haut, avec les autres lectures).
  const rappelLu = await rappelLance;
  const clientDuRappel = clientLabel(q);

  const devis: DevisServeur = {
    id: q.id,
    companyId: q.company_id,
    entreprise: entreprise?.name ?? "",
    numero: q.number,
    titre: q.title,
    client: { nom: q.client_name ?? "", adresse: q.client_address ?? "", email: q.client_email ?? "", telephone: q.client_phone ?? "" },
    version: q.version,
    status: perime ? "error" : (q.status as DevisServeur["status"]),
    lecture: (() => {
      const l = etatDeLaLecture({ status: q.status, updated_at: q.updated_at, error: q.error, description: q.description });
      // « Partir des plans » : les plans se préparent encore, ou la préparation a échoué (aucune lecture) : le titre le dit.
      // La même règle que les listes et « le devis de ce dossier » (lectureDuDevis).
      const { preparation, titre } = lectureDuDevis({ status: q.status, updated_at: q.updated_at, error: q.error, description: q.description });
      return { etat: l.etat, phrase: phraseDeLaLecture(l), titre, preparation };
    })(),
    echec: perime ? "la lecture a pris trop de temps et s'est arrêtée" : q.status === "error" ? (q.error ?? "erreur inconnue") : null,
    fichiers: (Array.isArray(q.files) ? q.files : []).flatMap((f) => (f && typeof f === "object" && "name" in f && typeof f.name === "string" ? [f.name] : [])),
    remarques: q.remarks ?? "",
    postes: stored.map((p) => ({
      cfc: p.cfc,
      designation: p.designation,
      quantity: p.quantity,
      unit: p.unit,
      unitPrice: p.unit_price,
      option: p.option === true,
      ia: p.confidence !== null,
      confiance: p.confidence,
      source: p.source,
      note: p.note,
      modifie: p.edited === true,
      lie: Boolean(p.matched_item_id),
      prixBibliotheque: p.matched_item_id ? (prix.get(p.matched_item_id) ?? null) : null,
      question: p.question && p.question.choix.length > 0 ? { texte: p.question.texte, choix: p.question.choix.map((c) => c.libelle) } : null,
    })),
    projet: projet ? { id: projet.id, titre: displayHeading(projet), commune: projet.commune?.trim() || null } : null,
    sentAt: q.sent_at,
    sentVersion: q.sent_version,
    sentChannel: q.sent_channel,
    sentTo: q.sent_to,
    acceptedAt: q.accepted_at,
    acceptedName: q.accepted_name,
    outcome: q.outcome,
    outcomeNote: q.outcome_note,
    outcomeAmount: q.outcome_amount,
    origineMontant: suivi?.origineMontant ?? null,
    montantSaisiLe: suivi?.montantSaisiLe ?? null,
    nextActionOn: q.next_action_on,
    relanceAvancee: relanceAvanceeParLaConsultation(q),
    rappel: rappelLu?.du ? { question: questionDuRappel(clientDuRappel, rappelLu.ecarteLe, todayZurich()), client: clientDuRappel } : null,
    // Laissé, sans date posée depuis : la page le dit, avec le moyen d'en poser une.
    laisse: Boolean(rappelLu?.laisse) && !q.next_action_on,
    acceptUntil: q.accept_until,
    viewCount: q.view_count ?? 0,
    lastViewedAt: q.last_viewed_at,
    signe: montants ? { net: montants.net, gross: montants.gross } : null,
    // Une question du client qui attend : le devis ne se dit pas « à relancer » (questionEnAttente, la règle des listes).
    etat: etatDuDevis(q, todayZurich(), { reserve: enSuspens !== null, relanceAValider: (relances ?? []).some((r) => r.status === "a_valider"), questionEnAttente: questionAttente !== null }),
    question: questionAttente ? { ...questionAttente, phrase: phraseQuestionQuiAttend(questionAttente, todayZurich()) } : null,
    modifie: q.sent_at !== null && q.sent_version !== q.version,
    renvoiCorrige: renvoiCorrige(q, envois),
    dernierEnvoiCorrige: dernierEnvoiCorrige(envois),
    avertissement: avertissementCorrection(q),
    remise: remiseDuDevis(q),
    introduction: q.intro_text ?? "",
    conditions: q.terms_text ?? "",
    validiteJours: q.validity_days,
    entreprisePar: { validiteJours: entreprise?.quote_validity_days ?? 30, paiement: entreprise?.quote_payment_terms?.trim() || null },
    clientId: q.client_id,
    raisonPerte: q.outcome === "perdu" ? q.lost_reason?.trim() || null : null,
    pdfTelecharge: q.pdf_download_count ?? 0,
    // Sans aucun prix (seulement « vides » : une lecture ratée ne bloque rien) : « Joindre des plans » met en garde.
    sansPrix: sansPrix.vides.includes(q.company_id),
    copieDe: original ? { id: original.id, numero: original.number } : null,
    empreinte: empreinteDesPostes(q.positions),
    // « Supprimer ce devis » par la règle du serveur (refusSuppression) ; journal illisible : pas proposé, à l'aveugle non plus.
    supprimable: !journal.error && refusSuppression(q, (journal.count ?? 0) > 0) === null,
    signePapierLe: q.signed_on_paper_on,
    // « La signature » d'un devis signé : en ligne (les deux signatures, le jour et l'heure, les options choisies), ou sur papier.
    signature: q.accepted_at
      ? {
          sorte: "en_ligne" as const,
          le: q.accepted_at,
          client: {
            nom: q.accepted_name?.trim() || "Le client",
            image: preuve?.signature_png ? pngDataUrl(Buffer.from(preuve.signature_png.replace(/^\\x/, ""), "hex")) : null,
          },
          patron: signatureDAvance ? { image: pngDataUrl(signatureDAvance.png), legende: [signatureDAvance.name, signatureDAvance.role].filter(Boolean).join(", ") } : null,
          options: optionsSignees(preuve?.chosen_options, stored),
        }
      : q.signed_on_paper_on
        ? { sorte: "papier" as const, le: q.signed_on_paper_on }
        : null,
    // Début des travaux : trois lundis proposés d'un appui (startChoices, comme l'ancienne page), la date libre reste.
    choixDuDebut: startChoices(todayZurich()),
    debutTravaux: q.works_start_on,
    // « Prévenir le client » du début des travaux (prevenir-client.ts) : un devis gagné avec sa date ; la messagerie du patron.
    prevenirLeClient:
      q.works_start_on && (q.outcome === "gagne" || q.accepted_at !== null || q.signed_on_paper_on !== null) && entreprise
        ? lienPrevenirLeClient(q.client_email?.trim() || q.sent_to?.trim() || null, {
            titre: q.accepted_title ?? q.title ?? projectHeading(projet, "Chantier"),
            debut: q.works_start_on,
            aujourdhui: todayZurich(),
            entreprise,
          })
        : null,
    creeLe: todayZurich(new Date(q.created_at)),
    lieu: (() => {
      // Le lieu des travaux que verra le client (vue aérienne) : celui du projet lié, sinon l'adresse localisée (montrée ou non).
      const vu = pickQuoteSite({ project: projet, quote: q });
      if (vu?.source === "projet") return { sorte: "projet" as const, lat: vu.lat, lon: vu.lon, texte: vu.label };
      if (q.site_lat !== null && q.site_lon !== null) return { sorte: "adresse" as const, lat: q.site_lat, lon: q.site_lon, texte: q.site_label ?? "", montre: q.show_site };
      return { sorte: "aucun" as const, adresse: Boolean(q.client_address?.trim()) };
    })(),
    autresEntreprises: (autres ?? []).map((a) => ({ id: a.id, numero: a.number, entreprise: (Array.isArray(a.companies) ? a.companies[0] : a.companies)?.name ?? "", pret: a.status === "done" })),
  };

  const relance = (relances ?? []).find((r) => r.status === "a_valider" || (r.status === "envoye" && r.send_error === ENVOI_EN_COURS));
  // La relance à relire, corriger et valider ici (comme « À valider ») : la signature ajoutée à l'envoi, l'adresse d'envoi
  // réglée, ou le lien de la messagerie prérempli de la même façon (le lien du devis s'il permet encore de l'accepter,
  // la signature) ; un crochet resté, sa raison. Lecture seule : rien ne part ici.
  const signatureRelance = entreprise ? signatureBlock(entreprise) : "";
  // Un devis d'essai : sa relance ne part pas (refusEssaiDuDevis, la garde de l'envoi), ni par l'adresse réglée ni par la messagerie.
  const crochetsRelance = relance ? (refusEssaiDuDevis(q) ?? refusDesCrochets(ecritsDeLaRelance(relance.subject, relance.body, ACCEPT_LINK_MARKER), signatureRelance)) : null;
  const messagerieRelance =
    relance && relance.status === "a_valider" && !mail && relance.recipient_email && !crochetsRelance
      ? await (async () => {
          const texte = `${fillAcceptLink(relance.body ?? "", await followUpAcceptUrl(q.id))}\n\n${signatureRelance}`;
          const lien = contactMailto(relance.recipient_email, relance.subject ?? "", texte);
          return { href: lien.href, copyText: lien.full ? null : texte };
        })()
      : null;
  const envoi: EnvoiServeur = {
    expediteur: mail ? (mail.smtp_user ?? mail.from_name ?? "l'adresse réglée") : null,
    signatureAvance:
      signature?.presign_quotes && entreprise?.signatory_name && signerMatches(signature.signer_name, entreprise.signatory_name) ? entreprise.signatory_name.replace(/\s+/g, " ").trim() : null,
    enSuspens: enSuspens ? { etat: enSuspens.etat, canal: enSuspens.canal, destinataire: enSuspens.recipient, phrase: enSuspens.phrase, gestes: enSuspens.gestes } : null,
    messages: (messages ?? []).map((m) => {
      const r = (reponses ?? []).find((x) => x.message_id === m.id);
      return {
        id: m.id,
        sorte: m.kind,
        texte: m.body ?? "",
        le: m.created_at,
        telephone: m.phone,
        traitee: m.handled_at !== null,
        reponse: r
          ? {
              id: r.id,
              texte: r.body,
              partie: r.status === "envoye" && r.send_error === null,
              enSuspens: r.status === "envoye" && r.send_error === ENVOI_EN_COURS,
              avertissementRenvoi: avertissementRenvoiReponse(r.recipient_email ?? null),
            }
          : null,
        // L'e-mail tel qu'il partira, par la même fonction que l'envoi (emailDeReponse) : l'écran met la réponse tapée à sa place.
        apercu:
          m.kind === "question" && m.body && entreprise
            ? (() => {
                const e = emailDeReponse({ number: q.number, question: m.body, poseeLe: m.created_at, reponse: ICI_LA_REPONSE, signature: signatureBlock(entreprise) });
                return { objet: e.subject, modele: e.text };
              })()
            : null,
      };
    }),
    reponsesOuvertes: reponsesOuvertes(),
    relance: relance
      ? {
          id: relance.id,
          objet: relance.subject ?? "",
          message: relance.body ?? "",
          destinataire: relance.recipient_email,
          enSuspens: relance.status === "envoye",
          signature: signatureRelance,
          direct: mail ? { de: mail.smtp_user ?? mail.from_name ?? "l'adresse réglée" } : null,
          messagerie: messagerieRelance,
          crochets: crochetsRelance,
          avecLienDuDevis: (relance.body ?? "").includes(ACCEPT_LINK_MARKER),
          reglerLEnvoi: !mail ? (admin ? { href: `/entreprises/${q.company_id}#envoi` } : { href: null }) : null,
        }
      : null,
  };

  // Rechargée (après un geste qui change le devis sur le serveur : bibliothèque, envoi, copie), la page repart des données
  // lues : la clé change avec le client du carnet, l'issue, la signature et le statut (la lecture des plans qui finit fait
  // repartir l'écran des postes lus : relecture B1). Ni avec la version ni avec les articles rattachés :
  // chaque enregistrement tout seul les change, et l'écran se remonterait à chaque fois (panneau du poste fermé, frappe en cours
  // perdue). Ni avec l'envoi (numéro de version envoyée, issue « devis » posée au départ) : « Le lien est prêt » (WhatsApp, SMS,
  // copier) s'ouvre juste après la création du lien, et la page relue l'aurait refermé avant que le patron ait pu le partager.
  // Une version écrite par un autre geste, ou la bibliothèque mise à jour, est reprise par l'écran lui-même (EcranDevis, relire).
  const cle = cleDeLEcran({ client_id: q.client_id, outcome: q.outcome, accepted_at: q.accepted_at, statut: devis.status, enSuspens: enSuspens?.etat ?? null, relance: relance?.id ?? null });
  return <EcranDevis key={cle} devis={devis} envoi={envoi} consigne={consigne} nouveau={recherche.nouveau === "1"} ouvrirRelance={recherche.relance === "1"} ouvrirPlans={recherche.plans === "1"} depuis={typeof recherche.depuis === "string" ? recherche.depuis : null} />;
}

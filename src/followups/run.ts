import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { ENVOI_EN_COURS, sansEnvoiEnSuspens } from "@/offers/texte-envoi";
import { withAcceptLinkLine } from "@/quotes/email";
import { signePourLaRelance } from "@/quotes/garde-envoi";
import { canRemindAcceptLink } from "@/quotes/follow-up-link";
import { GRANTED_DECISIONS, refreshVaudDecisions } from "./camac";
import { suiviTermine } from "./send";
import { MAX_PER_RUN, type FollowUpReason } from "./config";
import { relanceDue } from "./relance-due";
import { writeFollowUp, writeQuoteFollowUp } from "./write";
import { IA_PAS_BRANCHEE } from "@/lib/ia";

type Admin = SupabaseClient<Database>;

const CONCURRENCY = 3;

/**
 * Le temps de la préparation des relances, depuis le début de sa tâche : plus aucune décision vaudoise relue ni aucune relance
 * commencée au-delà. Le reste (une relance en cours de rédaction, une lecture de décisions en cours) finit dans la marge avant
 * la coupure de l'hébergeur à 15 minutes ; ce qui n'a pas été fait l'est le lendemain.
 */
export const RELANCES_DUREE_MS = 11 * 60_000;

/**
 * repriseDe : la relance écartée (« Ne pas relancer ») à reprendre, parce que le patron a redemandé une relance en posant une
 * date de relance, arrivée depuis (repriseDemandee). Sans elle, une relance neuve.
 */
type Candidate = { reason: FollowUpReason; draftId: string; repriseDe?: string } | { reason: "sans_reponse"; quoteId: string; repriseDe?: string };

type RelanceLue = { id: string; reason: string; status: string; send_error: string | null; updated_at?: string | null };

/**
 * Une relance écartée se reprend-elle ce matin ? Oui quand la date de relance de la lettre ou du devis est arrivée : « Ne pas
 * relancer » efface toujours la date, arrivée ou à venir (relance_ecarter, décision du 18.11.2026), une date présente ensuite a
 * donc été posée après l'écart, par le patron, qui redemande une relance ; la date posée par l'application à l'envoi ne fait
 * jamais rien revenir. Jamais quand une autre relance attend (à valider) ou part (envoi en cours) : une seule à la fois. Rend la
 * relance écartée à reprendre (la plus récente), ou null.
 */
export function repriseDemandee(relances: readonly RelanceLue[], relanceLe: string | null | undefined, aujourdhui: string, motifs?: readonly string[]): string | null {
  if (!relanceLe || relanceLe > aujourdhui) return null;
  if (relances.some((f) => f.status === "a_valider" || (f.status === "envoye" && f.send_error === ENVOI_EN_COURS))) return null;
  const ecartees = relances.filter((f) => f.status === "ignore" && (!motifs || motifs.includes(f.reason)));
  ecartees.sort((a, b) => String(b.updated_at ?? "").localeCompare(String(a.updated_at ?? "")));
  return ecartees[0]?.id ?? null;
}

/** Les lectures de la tâche du matin vont par pages de LIGNES_PAR_PAGE lignes, au plus PAGES_MAX pages par motif. */
export const LIGNES_PAR_PAGE = 1000;
export const PAGES_MAX = 10;

/**
 * Lit page après page (la plus récente d'abord) jusqu'à une page incomplète, au plus PAGES_MAX pages : la limite atteinte, un
 * mot au journal, et la tâche continue avec ce qu'elle a lu (les plus récents). Une erreur arrête la tâche, comme avant.
 */
export async function lireParPages<T>(
  motif: string,
  page: (de: number, a: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  garder: (lignes: T[]) => void,
): Promise<void> {
  for (let n = 0; n < PAGES_MAX; n++) {
    const de = n * LIGNES_PAR_PAGE;
    const { data, error } = await page(de, de + LIGNES_PAR_PAGE - 1);
    if (error) throw new Error(error.message);
    garder(data ?? []);
    if (!data || data.length < LIGNES_PAR_PAGE) return;
  }
  console.warn("Relances du matin : limite de lecture atteinte, la suite n'est pas lue ce matin", { motif, pages: PAGES_MAX, lignes: PAGES_MAX * LIGNES_PAR_PAGE });
}

/** Envois qui appellent une relance pour ce motif, du plus récent au plus ancien (identifiants seulement). */
export async function candidateIds(admin: Admin, reason: FollowUpReason, maintenant = Date.now()): Promise<Candidate[]> {
  const ids: string[] = [];
  const lus = new Map<string, { outcome: string | null; project_id: string; company_id: string; next_action_on: string | null }>();
  await lireParPages(
    `lettres, ${reason}`,
    (de, a) => {
      let query = admin
        .from("offer_drafts")
        .select("id, send_error, outcome, project_id, company_id, next_action_on, sent_at, projects!inner(source, decision)")
        .eq("status", "envoye")
        // Message commun : seule la ligne de l'entreprise signataire est relancée ; un courrier ou un appel n'a pas d'e-mail.
        .eq("group_member", false)
        .not("recipient_email", "is", null)
        // Une lettre par la poste ou par téléphone (canal renseigné, autre que l'e-mail), ou postée : aucun e-mail n'est parti,
        // aucune relance par e-mail (le suivi garde sa date de relance : un rappel, sans brouillon).
        .or("channel.is.null,channel.eq.email")
        .or("sent_via.is.null,sent_via.neq.courrier");
      query =
        reason === "sans_reponse"
          ? query.eq("kind", "prise_de_contact").or("outcome.is.null,outcome.eq.en_attente")
          : query
              .eq("projects.source", "vd_camac")
              .in("projects.decision", [...GRANTED_DECISIONS])
              .or("outcome.is.null,outcome.not.in.(gagne,perdu)");
      return query.order("sent_at", { ascending: false }).order("id").range(de, a);
    },
    (lignes) => {
      // Une offre réservée dont l'envoi n'a jamais été confirmé (src/offers/texte-envoi.ts) n'est pas relancée.
      for (const d of sansEnvoiEnSuspens(lignes)) {
        // « Sans réponse » : seulement quand la date de relance est arrivée (ou, sans date, dix jours après l'envoi : relanceDue).
        if (reason === "sans_reponse" && !relanceDue(d, maintenant)) continue;
        ids.push(d.id);
        lus.set(d.id, d);
      }
    },
  );

  // Sans les envois qui ont déjà leur relance pour ce motif (quel que soit son statut), sauf une relance « sans réponse »
  // écartée que le patron redemande par une date de relance arrivée (repriseDemandee) : elle est reprise, pas doublée.
  const relancesDe = new Map<string, RelanceLue[]>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await admin
      .from("follow_ups")
      .select("id, draft_id, reason, status, send_error, updated_at")
      .in("draft_id", ids.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const f of data ?? []) if (f.draft_id) relancesDe.set(f.draft_id, [...(relancesDe.get(f.draft_id) ?? []), f]);
  }
  const aujourdhui = todayZurich(new Date(maintenant));
  const done = new Set<string>();
  const reprises = new Map<string, string>();
  for (const id of ids) {
    const relances = relancesDe.get(id) ?? [];
    if (!relances.some((f) => f.reason === reason)) continue;
    const reprise = reason === "sans_reponse" ? repriseDemandee(relances, lus.get(id)?.next_action_on, aujourdhui, [reason]) : null;
    if (reprise) reprises.set(id, reprise);
    else done.add(id);
  }
  // Plus de relance à prévoir (gagné, perdu, chantier écarté pour l'entreprise : la règle de la base, suiviTermine) : aucune
  // rédaction n'est demandée. Sinon la base jette la relance écrite, et l'IA la rédigerait de nouveau chaque matin.
  const restants = ids.filter((id) => !done.has(id));
  const termines = new Set<string>();
  for (let i = 0; i < restants.length; i += 10) {
    const paquet = restants.slice(i, i + 10);
    const verdicts = await Promise.all(paquet.map(async (id) => [id, await suiviTermine(admin, lus.get(id)!)] as const));
    for (const [id, refus] of verdicts) if (refus) termines.add(id);
  }
  return restants.filter((id) => !termines.has(id)).map((draftId) => ({ reason, draftId, ...(reprises.has(draftId) ? { repriseDe: reprises.get(draftId)! } : {}) }));
}

/**
 * Devis sur plans envoyés par e-mail, toujours en attente de réponse, sans relance, dont la date de relance est arrivée (celle
 * que la page du devis montre) ; sans date, l'ancienne règle : FOLLOWUP_DAYS jours après l'envoi, FOLLOWUP_VIEWED_DAYS si le
 * client l'a consulté en ligne depuis l'envoi sans l'accepter (relanceDue).
 */
export async function quoteCandidates(admin: Admin, maintenant = Date.now()): Promise<Candidate[]> {
  const ids: string[] = [];
  await lireParPages(
    "devis, sans_reponse",
    (de, a) =>
      admin
        .from("quotes")
        .select("id, sent_at, last_viewed_at, next_action_on, version, sent_version, accepted_at, accepted_version, signed_on_paper_on")
        .eq("outcome", "devis")
        .not("sent_at", "is", null)
        .is("replied_at", null)
        .not("sent_to", "is", null)
        .order("sent_at", { ascending: false })
        .order("id")
        .range(de, a),
    (lignes) => {
      for (const q of lignes) {
        // Corrigé depuis l'envoi : il est à renvoyer, pas à relancer (« corriger puis renvoyer »).
        if (q.sent_version !== q.version) continue;
        // Signé (en ligne ou sur papier), même resté « Devis envoyé » dans le suivi : jamais de relance.
        if (signePourLaRelance(q)) continue;
        if (relanceDue(q, maintenant, { consulteLe: q.last_viewed_at })) ids.push(q.id);
      }
    },
  );

  const done = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await admin
      .from("follow_ups")
      .select("quote_id")
      // Déjà relancé le matin, une relance préparée à la demande attend dans À valider, ou une relance a été écartée
      // (« Ne pas relancer ») : pas une deuxième.
      .or("reason.eq.sans_reponse,status.in.(a_valider,ignore)")
      .in("quote_id", ids.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const f of data ?? []) if (f.quote_id) done.add(f.quote_id);
  }
  const neuves = ids.filter((id) => !done.has(id)).map((quoteId) => ({ reason: "sans_reponse" as const, quoteId }));
  // Une relance écartée met le devis dans `done` : il n'est jamais à la fois neuf et repris.
  return [...neuves, ...(await quoteReprises(admin, maintenant))];
}

/**
 * Devis dont une relance a été écartée et que le patron redemande par une date de relance arrivée (repriseDemandee) : toujours
 * en attente de réponse (envoyé par e-mail, dans sa dernière version, ni signé ni répondu). La relance écartée la plus récente
 * est reprise (« sans réponse » ou « à la demande »).
 */
async function quoteReprises(admin: Admin, maintenant = Date.now()): Promise<Candidate[]> {
  const aujourdhui = todayZurich(new Date(maintenant));
  const { data, error } = await admin
    .from("quotes")
    .select("id, next_action_on, version, sent_version, accepted_at, accepted_version, signed_on_paper_on")
    .eq("outcome", "devis")
    .not("sent_at", "is", null)
    .is("replied_at", null)
    .not("sent_to", "is", null)
    .lte("next_action_on", aujourdhui)
    .order("next_action_on")
    .limit(LIGNES_PAR_PAGE);
  if (error) throw new Error(error.message);
  if ((data ?? []).length >= LIGNES_PAR_PAGE) console.warn("Relances du matin : limite de lecture atteinte, la suite n'est pas lue ce matin", { motif: "devis, reprises", pages: 1, lignes: LIGNES_PAR_PAGE });
  const devis = (data ?? []).filter((q) => q.sent_version === q.version && !signePourLaRelance(q));
  const relancesDe = new Map<string, RelanceLue[]>();
  for (let i = 0; i < devis.length; i += 200) {
    const { data: relances, error: e } = await admin
      .from("follow_ups")
      .select("id, quote_id, reason, status, send_error, updated_at")
      .in("quote_id", devis.slice(i, i + 200).map((q) => q.id));
    if (e) throw new Error(e.message);
    for (const f of relances ?? []) if (f.quote_id) relancesDe.set(f.quote_id, [...(relancesDe.get(f.quote_id) ?? []), f]);
  }
  const reprises: Candidate[] = [];
  for (const q of devis) {
    const reprise = repriseDemandee(relancesDe.get(q.id) ?? [], q.next_action_on, aujourdhui);
    if (reprise) reprises.push({ reason: "sans_reponse", quoteId: q.id, repriseDe: reprise });
  }
  return reprises;
}

/**
 * Juste avant l'appel à l'IA pour une reprise : la relance est-elle toujours écartée, et sa lettre ou son devis a-t-il toujours
 * une date de relance ? Sinon la base refuserait la reprise (follow_ups_reprise_garde, 20261117550000 : une relance écartée par
 * le patron ne revient qu'avec une date posée depuis) : la tâche passe à la suivante sans rien payer. Une lecture manquée : non.
 */
export async function repriseEncorePossible(admin: Admin, c: Candidate): Promise<boolean> {
  if (!c.repriseDe) return true;
  const [{ data: f, error: e1 }, { data: suivi, error: e2 }] = await Promise.all([
    admin.from("follow_ups").select("status").eq("id", c.repriseDe).maybeSingle(),
    "quoteId" in c
      ? admin.from("quotes").select("next_action_on").eq("id", c.quoteId).maybeSingle()
      : admin.from("offer_drafts").select("next_action_on").eq("id", c.draftId).maybeSingle(),
  ]);
  return !e1 && !e2 && f?.status === "ignore" && Boolean(suivi?.next_action_on);
}

/** La relance écartée reprise : de nouveau à valider, avec son nouveau texte, seulement si elle est toujours écartée. */
function reprendreLaRelance(admin: Admin, id: string, valeurs: { subject: string; body: string; model?: string | null; recipient_email: string | null }) {
  return admin
    .from("follow_ups")
    .update({ ...valeurs, status: "a_valider", sent_at: null, send_error: null })
    .eq("id", id)
    .eq("status", "ignore")
    .select("id");
}

/**
 * Tâche quotidienne « followups » : relit les décisions vaudoises, puis rédige les relances à valider
 * (envois et devis sans réponse depuis FOLLOWUP_DAYS jours, devis consultés depuis FOLLOWUP_VIEWED_DAYS jours, permis
 * délivrés). Rien n'est envoyé ici.
 */
export async function runFollowUps(
  admin: Admin,
  {
    relireDecisions = refreshVaudDecisions,
    rediger = writeFollowUp,
    redigerDevis = writeQuoteFollowUp,
    debut = Date.now(),
  }: {
    /** Les tests passent des faux : aucune lecture des décisions vaudoises, aucun appel à l'IA. */
    relireDecisions?: typeof refreshVaudDecisions;
    rediger?: typeof writeFollowUp;
    redigerDevis?: typeof writeQuoteFollowUp;
    /**
     * Le début de la tâche « followups » (src/jobs/run.ts) : le temps des relances se compte depuis lui, filet du matin et
     * alerte compris, pour que la tâche finisse avant la coupure de l'hébergeur (15 minutes). Sans lui : maintenant.
     */
    debut?: number;
  } = {},
) {
  const deadline = debut + RELANCES_DUREE_MS;
  const decisions = await relireDecisions(admin, deadline);
  const errors = decisions.error ? [decisions.error] : [];
  const base = { checked: decisions.checked, granted: decisions.granted, unknown: decisions.unknown };
  if (!process.env.ANTHROPIC_API_KEY) return { skipped: IA_PAS_BRANCHEE, ...base, errors };

  // Permis délivrés d'abord : c'est le moment le plus utile pour proposer un devis. Puis les devis chiffrés qui
  // attendent une décision, avant les simples prises de contact.
  const todo = [
    ...(await candidateIds(admin, "permis_delivre")),
    ...(await quoteCandidates(admin)),
    ...(await candidateIds(admin, "sans_reponse")),
  ];
  const batch = todo.slice(0, MAX_PER_RUN);

  const draftIds = [...new Set(batch.flatMap((c) => ("draftId" in c ? [c.draftId] : [])))];
  const quoteIds = batch.flatMap((c) => ("quoteId" in c ? [c.quoteId] : []));
  const [{ data: drafts, error }, { data: quotes, error: quotesError }] = await Promise.all([
    admin
      .from("offer_drafts")
      .select("id, kind, content, sent_at, recipient_email, recipient_kind, projects(*, architects(ne_plus_contacter)), companies(*)")
      .in("id", draftIds),
    admin
      .from("quotes")
      .select("id, title, client_name, sent_at, sent_channel, sent_to, sent_subject, companies(*)")
      .in("id", quoteIds),
  ]);
  if (error) throw new Error(error.message);
  if (quotesError) throw new Error(quotesError.message);
  const byId = new Map((drafts ?? []).map((d) => [d.id, d]));
  const quotesById = new Map((quotes ?? []).map((q) => [q.id, q]));
  // « Ne plus contacter » (20261207100000) : les relances vers une fiche d'architecte marquée sont écartées AVANT la rédaction
  // (sinon l'IA serait payée pour une relance que la base refusera de poser, YZ020). Les adresses marquées, lues une fois.
  const adresses = [...new Set([...(drafts ?? []).map((d) => d.recipient_email), ...(quotes ?? []).map((q) => q.sent_to)].map((e) => e?.trim().toLowerCase()).filter(Boolean) as string[])];
  // La même comparaison que la base (lower(btrim(…))) : les adresses des fiches marquées, peu nombreuses, lues une fois.
  const marquees = new Set<string>();
  if (adresses.length > 0) {
    const { data, error: lecture } = await admin.from("architects").select("email").eq("ne_plus_contacter", true);
    if (lecture) throw new Error(lecture.message);
    for (const a of data ?? []) if (a.email) marquees.add(a.email.trim().toLowerCase());
  }
  const adresseMarquee = (e: string | null | undefined) => Boolean(e && marquees.has(e.trim().toLowerCase()));
  const lettreMarquee = (d: NonNullable<ReturnType<typeof byId.get>>) => {
    if (adresseMarquee(d.recipient_email)) return true;
    const architecte = (d.projects as { architects?: { ne_plus_contacter?: boolean } | null } | null)?.architects;
    return d.kind !== "offre" && architecte?.ne_plus_contacter === true && (d.recipient_kind === "architecte" || !d.recipient_kind);
  };
  let ecarteesNePlusContacter = 0;

  let created = 0;
  let createdGranted = 0;
  let attempted = 0;
  const queue = [...batch];
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (queue.length > 0 && Date.now() < deadline) {
        const candidate = queue.shift()!;
        const { reason } = candidate;
        attempted++;
        try {
          // Une reprise que la base refuserait (date retirée, relance qui a bougé entre-temps) : rien n'est rédigé ni payé.
          if (!(await repriseEncorePossible(admin, candidate))) continue;
          if ("quoteId" in candidate) {
            const quote = quotesById.get(candidate.quoteId);
            if (!quote?.companies) continue;
            if (adresseMarquee(quote.sent_to)) {
              ecarteesNePlusContacter++;
              continue;
            }
            const text = await redigerDevis({ quote, company: quote.companies });
            // Lien du devis en ligne remis au client, tant qu'il permet de l'accepter (revérifié à l'envoi).
            const body = (await canRemindAcceptLink(admin, quote.id)) ? withAcceptLinkLine(text.body) : text.body;
            const { data: ecrite, error: insertError } = candidate.repriseDe
              ? await reprendreLaRelance(admin, candidate.repriseDe, { ...text, body, recipient_email: quote.sent_to })
              : await admin
                  .from("follow_ups")
                  .upsert({ quote_id: quote.id, reason, ...text, body, recipient_email: quote.sent_to }, { onConflict: "quote_id,reason", ignoreDuplicates: true })
                  .select("id");
            // Signé entre la lecture et l'écriture : la base refuse la relance (YZ010) ; ce n'est pas une erreur, il n'y a rien à relancer.
            if (insertError?.code === "YZ010") continue;
            // Une reprise refusée par la base (follow_ups_reprise_garde, 55000 : plus de date depuis la lecture) : rien à relancer.
            if (insertError?.code === "55000" && candidate.repriseDe) continue;
            if (insertError) throw new Error("Enregistrement de la relance impossible.");
            // Rien d'écrit (déjà là, ou jetée par la base) : pas comptée.
            if (!ecrite?.length) continue;
          } else {
            const draft = byId.get(candidate.draftId);
            if (!draft?.projects || !draft.companies) continue;
            if (lettreMarquee(draft)) {
              ecarteesNePlusContacter++;
              continue;
            }
            const text = await rediger({ reason, draft, project: draft.projects, company: draft.companies });
            const { data: ecrite, error: insertError } = candidate.repriseDe
              ? await reprendreLaRelance(admin, candidate.repriseDe, { ...text, recipient_email: draft.recipient_email })
              : await admin
                  .from("follow_ups")
                  .upsert({ draft_id: draft.id, reason, ...text, recipient_email: draft.recipient_email }, { onConflict: "draft_id,reason", ignoreDuplicates: true })
                  .select("id");
            // Signée, gagnée ou perdue entre la lecture et l'écriture : la base refuse la relance (55000, 20261117460000) ; ce
            // n'est pas une erreur, il n'y a plus rien à relancer.
            if (insertError?.code === "55000") continue;
            if (insertError) throw new Error("Enregistrement de la relance impossible.");
            // Rien d'écrit (déjà là, ou jetée par la base : chantier écarté entre-temps) : pas comptée.
            if (!ecrite?.length) continue;
          }
          created++;
          if (reason === "permis_delivre") createdGranted++;
        } catch (e) {
          errors.push((e as Error).message);
        }
      }
    }),
  );

  return {
    created,
    createdGranted,
    ...base,
    ...(ecarteesNePlusContacter > 0 ? { ecarteesNePlusContacter } : {}),
    errors: errors.slice(0, 5),
    remaining: todo.length - attempted,
  };
}

import { CircleCheck, FileDown, Mail, PenLine, Sparkles, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getCompanyMarks } from "@/brand/company-marks";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { Deadline } from "@/components/ui/deadline";
import { EmptyState } from "@/components/ui/empty-state";
import { MetaItem } from "@/components/ui/meta";
import { Panel } from "@/components/ui/panel";
import { Tag } from "@/components/ui/tag";
import { latestDocumentsByType, type LatestDocument } from "@/documents/expiring";
import { isUsable } from "@/documents/status";
import { docTypeShort, matchDocTypes } from "@/documents/types";
import { contactMailto, placeholderCount } from "@/contacts/content";
import { requireUser } from "@/lib/auth";
import { longDate, relativeDateTime, shortDate, todayZurich } from "@/lib/format";
import { originHref, originParam } from "@/lib/origins";
import { displayHeading } from "@/lib/sentence-case";
import { UUID_RE } from "@/lib/validation";
import { mailSettingsSummary } from "@/mail/send";
import { bidderInfo } from "@/offers/bidder";
import type { OfferContent, OfferKind } from "@/offers/draft";
import { outgoingEmail, signatureBlock } from "@/offers/emails";
import { canalDeLaLettre, departDeLaLettre, partParEmail } from "@/offers/canal";
import { lireTrou, type Trou } from "@/offers/holes";
import { ficheHref, phraseWord } from "@/offers/readiness";
import { memberOptions } from "@/team/members";
import { AssignSelect } from "../../../../assign-select";
import { ENVOI_EN_COURS, etatEnvoi, TEXTE_EN_COURS } from "@/offers/texte-envoi";
import { EnvoiNonConfirme } from "@/app/(app)/_lettres/envoi-non-confirme";
import { ofName, shortCompanyName } from "@/lib/libelles";
import { PageHeader } from "../../../../page-header";
import { saveDraft } from "@/app/(app)/_lettres/lettre-actions";
import { GenerateButton } from "../generate-button";
import { MettreAuCourrierBouton } from "./courrier-bouton";
import { refusDesCrochets, textesQuiPartent } from "@/offers/crochets";
import { DraftEditor } from "./draft-editor";
import { empreinteLettre } from "@/offers/empreinte";
import { TrousEditeur, type TrousFinal } from "./trous";

// « À vérifier » : l'IA doute que la pièce soit exigée (draft.ts) ; le doute se lit au tireté et au triangle, comme partout.
// « Dans la fiche » reste neutre : le vert dit le passé (gagné, signé, parti).
const CHECKLIST_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  dans_le_profil: { label: "Dans la fiche", tone: "neutral" },
  a_preparer: { label: "À préparer", tone: "neutral" },
  a_verifier: { label: "À vérifier", tone: "warning" },
};

/** Pièces demandées couvertes par le dossier administratif de l'entreprise (correspondance par mots-clés : indication). */
function documentCoverage(item: string, documents: Map<string, LatestDocument>) {
  const types = matchDocTypes(item);
  const valid = types.flatMap((t) => {
    const doc = documents.get(t);
    return doc && isUsable(doc.status) ? [doc] : [];
  });
  const expired = types.flatMap((t) => {
    const doc = documents.get(t);
    return doc && !isUsable(doc.status) ? [doc] : [];
  });
  return { valid, expired, covered: types.length > 0 && valid.length === types.length };
}

function documentName(d: LatestDocument) {
  const name = docTypeShort(d.doc_type);
  return d.expires_on ? `${name} (jusqu'au ${shortDate(d.expires_on)})` : name;
}

/** Contenu d'un brouillon, champs absents remplacés par du vide (brouillon écrit hors de l'IA, données d'essai). */
function readOfferContent(json: unknown): OfferContent {
  const c = (json && typeof json === "object" && !Array.isArray(json) ? json : {}) as Partial<Record<keyof OfferContent, unknown>>;
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const list = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);
  return {
    email_subject: text(c.email_subject),
    email_body: text(c.email_body),
    cover_letter: text(c.cover_letter),
    approach: text(c.approach),
    references_intro: text(c.references_intro),
    documents_checklist: Array.isArray(c.documents_checklist) ? (c.documents_checklist as OfferContent["documents_checklist"]) : [],
    questions: list(c.questions),
    follow_up: text(c.follow_up),
    internal_notes: list(c.internal_notes),
    missing_info: list(c.missing_info),
  };
}

/** Projet et entreprise du brouillon, lus une fois par requête (page et titre de l'onglet) ; null si l'un manque. */
const readOffer = cache(async (id: string, companyId: string) => {
  if (!UUID_RE.test(id) || !UUID_RE.test(companyId)) return null;
  const { supabase } = await requireUser();
  const [{ data: project }, { data: company }] = await Promise.all([
    supabase.from("projects").select("*, project_analyses(summary)").eq("id", id).maybeSingle(),
    supabase.from("companies").select("*").eq("id", companyId).maybeSingle(),
  ]);
  return project && company ? { project, company } : null;
});

export async function generateMetadata({ params }: { params: Promise<{ id: string; companyId: string }> }): Promise<Metadata> {
  const { id, companyId } = await params;
  const offer = await readOffer(id, companyId);
  if (!offer) return { title: "Page introuvable" };
  const name = ofName(shortCompanyName(offer.company.name));
  return { title: offer.project.kind === "appel_offres" ? `Offre ${name}` : `Prise de contact ${name}` };
}

/**
 * Retour : vers À valider ou l'accueil quand le brouillon y a été ouvert ; sinon vers la fiche du projet (« Projet »), avec
 * l'origine que la fiche avait elle-même (Tri, Carte, Projets avec sa liste, Suivi), pour que son retour y mène encore.
 */
function backLink(projectId: string, depuis: string | null, liste: string | null, retour: string | null) {
  // Ouvert depuis la page d'un chantier (lot 3) : le retour y ramène, avec l'origine qu'elle avait (Aujourd'hui, Chantiers).
  if (retour === "chantier") return { href: `/chantiers/${projectId}${depuis ? `?depuis=${encodeURIComponent(depuis)}` : ""}`, label: "Chantier" };
  const origin = originHref(depuis, liste);
  if (origin && (origin.origin === "a-valider" || origin.origin === "accueil")) return { href: origin.href, label: origin.label };
  const query = new URLSearchParams();
  if (origin) query.set("depuis", originParam(depuis) ?? origin.origin);
  if (origin?.origin === "projets" && liste) query.set("liste", liste);
  const search = query.toString();
  return { href: `/chantiers/${projectId}${search ? `?${search}` : ""}`, label: "Chantier" };
}

export default async function OfferPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; companyId: string }>;
  searchParams: Promise<{ depuis?: string; liste?: string; trous?: string; retour?: string }>;
}) {
  const [{ id, companyId }, { depuis, liste, trous: trousParam, retour }] = await Promise.all([params, searchParams]);
  const modeTrous = trousParam === "1";
  const { supabase } = await requireUser();

  const [offer, { data: draft }, members, marks] = await Promise.all([
    readOffer(id, companyId),
    UUID_RE.test(id) && UUID_RE.test(companyId)
      ? supabase.from("offer_drafts").select("*").eq("project_id", id).eq("company_id", companyId).maybeSingle()
      : { data: null },
    memberOptions(supabase),
    getCompanyMarks(),
  ]);
  if (!offer) notFound();
  const { project, company } = offer;

  const kind: OfferKind = project.kind === "appel_offres" ? "offre" : "prise_de_contact";
  const title = displayHeading(project, { fallback: "Projet" });
  const mark = marks.get(company.id);
  const content = draft ? readOfferContent(draft.content) : null;
  const info = bidderInfo(company);
  const mailSettings = await mailSettingsSummary(company.id);
  const email = content ? outgoingEmail(kind, content, project, company) : null;
  // Refus de dernier recours : un crochet dans ce qui partirait (texte ou signature de la fiche) : ni lien de messagerie ni geste
  // final, la raison à la place.
  const crochets = content ? refusDesCrochets(textesQuiPartent(kind, "email", content), signatureBlock(company)) : null;
  const recipient = draft?.recipient_email ?? (kind === "offre" ? project.contact_email : null);
  // Une lettre par entreprise dit comment elle part (« Par courrier à … », « Par téléphone : … ») ; une lettre à poster ou à
  // téléphoner n'a ni envoi par e-mail ni lien vers la messagerie (src/offers/canal.ts).
  const depart = kind === "prise_de_contact" && draft ? departDeLaLettre(draft) : null;
  const parEmail = kind !== "prise_de_contact" || !draft || partParEmail(draft) || canalDeLaLettre(draft) === null;
  // Lettre par la poste : seulement le bloc « Courrier postal » ; ses trous sont ceux de la lettre (l'e-mail ne partira pas).
  const parCourrier = kind === "prise_de_contact" && Boolean(draft) && canalDeLaLettre(draft!) === "courrier";
  // Postée (« Oui, postée » dans Courrier à poster) : elle le dit, pas « Envoyé … à ».
  const postee = parCourrier && draft?.sent_via === "courrier";
  // Lettre par la poste déjà partie (datée) : en lecture seule, comme une lettre partie (ni éditeur, ni régénération).
  const figee = parCourrier && Boolean(draft?.sent_at);
  const checklist = content?.documents_checklist ?? [];
  const companyDocuments = checklist.length > 0 ? await latestDocumentsByType(supabase, company.id) : new Map<string, LatestDocument>();
  const coverage = checklist.map((d) => documentCoverage(d.item, companyDocuments));
  const coveredCount = coverage.filter((c) => c.covered).length;
  const today = todayZurich();
  const hasChecks = Boolean(content && (content.internal_notes.length > 0 || checklist.length > 0 || kind === "offre"));

  // Trous des textes qui sortent (draft_holes, brouillon ouvert seulement) : la liste du mode « trou par trou », sinon leur
  // nombre pour « Remplir les trous (8) ». Une lettre qui ne peut plus partir (fenêtre fermée, message commun) n'a aucun trou
  // à remplir : les remplir ne la ferait pas partir (comme À valider).
  const open = draft?.status === "brouillon" || draft?.status === "pret";
  const [holesRead, readinessRead] = await Promise.all([
    draft && open && modeTrous ? supabase.rpc("draft_holes", { p_draft: draft.id }) : null,
    draft && open ? supabase.rpc("draft_readiness", { p_today: today, p_draft: draft.id }) : null,
  ]);
  const trous = (holesRead?.data ?? []).flatMap((row): Trou[] => {
    const trou = lireTrou(row);
    return trou && (!parCourrier || trou.champ === "cover_letter") ? [trou] : [];
  });
  const readiness = readinessRead?.data?.[0];
  const vivante = Boolean(readiness && !readiness.window_closed_on && !readiness.common_message);
  // Les passages qui retiennent le départ (holes_depart) ; sans eux (base d'avant), pour la poste, ceux de la lettre seule.
  const trousDepart = (readiness as { holes_depart?: number | null } | undefined)?.holes_depart;
  const holeCount = vivante && readiness ? (typeof trousDepart === "number" ? trousDepart : parCourrier ? placeholderCount(content?.cover_letter) : readiness.holes) : 0;
  // Adresse de cette page, avec ou sans le mode « trou par trou » ; depuis et liste gardés pour le retour.
  const pageHref = (withHoles: boolean) => {
    const query = new URLSearchParams();
    if (withHoles) query.set("trous", "1");
    if (depuis) query.set("depuis", depuis);
    if (liste) query.set("liste", liste);
    if (retour === "chantier") query.set("retour", retour);
    const search = query.toString();
    return `/projets/${project.id}/offre/${company.id}${search ? `?${search}` : ""}`;
  };
  const feuilleOrigin = depuis === "a-valider" || depuis === "accueil" || depuis === "tri" ? `&depuis=${depuis}` : "";
  // Renseignements vides du Word d'une offre : à 0 trou, la lettre n'est pas prête pour autant (ils restent « [à compléter] »).
  const word =
    kind === "offre" && readiness && readiness.fiche_manques > 0
      ? {
          text: phraseWord(readiness.fiche_manques, mark?.short ?? shortCompanyName(company.name)),
          href: depuis === "a-valider" ? ficheHref(company.id) : `/entreprises/${company.id}#administratif`,
        }
      : null;
  // Geste final du mode « trou par trou », à 0 trou : rien ne part sans lui.
  const final: TrousFinal | null = !draft
    ? null
    : kind === "prise_de_contact" && recipient && email && parEmail && !crochets
      ? { kind: "mailto", label: "Ouvrir dans la messagerie", href: contactMailto(recipient, email.subject, email.text).href }
      : kind === "offre"
        ? { kind: "word", label: "Télécharger l'offre (Word)", href: `/api/offres/${draft.id}/docx` }
        : { kind: "lien", label: "Retour à À valider", href: "/a-valider" };
  // Signature de la fiche en une ligne, que l'e-mail et la lettre ajoutent déjà ; null sans signataire ni signature.
  const signatureLine =
    company.signatory_name?.trim() || company.signature?.trim()
      ? signatureBlock(company)
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean)
          .join(", ")
      : null;

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader
        back={backLink(project.id, depuis ?? null, liste ?? null, retour ?? null)}
        title={title}
        description={
          // Éléments en ligne seulement : la description de l'en-tête est un paragraphe.
          <span className="flex flex-wrap items-center gap-x-4 gap-y-2 text-small">
            <Tag>{kind === "offre" ? "Offre" : "Prise de contact"}</Tag>
            <MetaItem kind="company" marks={mark ? [{ letters: mark.letters, material: mark.material }] : undefined}>
              {company.name}
            </MetaItem>
            <Deadline date={project.offer_deadline} label="Délai d'offre" passe="Délai d'offre passé" today={today} showDate />
            {depart && <span className="text-fg-2">{depart}</span>}
          </span>
        }
        actions={
          draft && content ? (
            <>
              <a href={`/api/offres/${draft.id}/docx`} className={buttonClass({ variant: "secondary" })}>
                <FileDown aria-hidden />
                Télécharger en Word
              </a>
              {parCourrier && draft.status === "brouillon" && !draft.sent_at && <MettreAuCourrierBouton draftId={draft.id} />}
              {parCourrier && draft.status === "pret" && !draft.sent_at && (
                <ButtonLink href="/tri/courrier" variant="primary">
                  Voir le courrier à poster
                </ButtonLink>
              )}
              {/* Pas de « messagerie » pendant un envoi en cours ou non confirmé : ce serait un second envoi. */}
              {email && parEmail && draft.send_error !== ENVOI_EN_COURS && !crochets && (
                <a href={contactMailto(recipient, email.subject, email.text).href} className={buttonClass({ variant: "secondary" })}>
                  <Mail aria-hidden />
                  {kind === "offre" ? "Questions dans ma messagerie" : "Ouvrir l'e-mail dans ma messagerie"}
                </a>
              )}
              {email && parEmail && crochets && <span className="max-w-sm text-small text-danger">{crochets}</span>}
            </>
          ) : undefined
        }
      />
      {/* Offre réservée pour l'envoi, pas encore confirmée : « Envoi en cours… », puis après cinq minutes « Envoi non confirmé »
          avec les deux gestes qui tranchent. */}
      {draft && etatEnvoi(draft) && <EnvoiNonConfirme draftId={draft.id} nom={company.name} etat={etatEnvoi(draft)!} destinataire={draft.recipient_email} reserveLe={draft.sent_at} />}

      {!draft || !content ? (
        <Panel>
          <EmptyState
            icon={<Sparkles aria-hidden />}
            title={kind === "offre" ? "Aucune offre préparée pour l'instant" : "Aucune prise de contact préparée pour l'instant"}
            action={<GenerateButton projectId={project.id} companyId={company.id} label="Préparer avec l'IA" align="center" />}
          >
            L&apos;IA prépare{" "}
            {kind === "offre"
              ? "la lettre d'accompagnement, l'organisation du chantier, la présentation des références, la liste des pièces et les questions à poser"
              : "l'e-mail et le courrier à l'architecte ou au maître d'ouvrage"}{" "}
            à partir du projet et de la fiche de {company.name}.
          </EmptyState>
        </Panel>
      ) : (
        // Deux colonnes dès 1280 px : en dessous, l'éditeur prend toute la largeur et les informations passent dessous.
        <div className="grid items-start gap-6 xl:grid-cols-12 xl:gap-8">
          <Panel
            // Les mots de texte-envoi.ts : « Envoi en cours… », « Envoi non confirmé ».
            title={
              figee
                ? "Lettre postée"
                : draft.send_error === ENVOI_EN_COURS
                  ? etatEnvoi({ ...draft, status: "envoye" }) === "en_cours"
                    ? TEXTE_EN_COURS
                    : "Envoi non confirmé"
                  : "Brouillon"
            }
            description={
              // Pendant un envoi en suspens, des mots vrais pour cet état : le texte est figé, seuls les gestes du haut tranchent.
              figee
                ? "C'est le texte de la lettre postée : il ne se modifie plus."
                : draft.send_error === ENVOI_EN_COURS
                ? "C'est le texte qui est en train de partir, ou qui est peut-être parti : il ne se modifie pas tant que l'envoi n'est pas confirmé."
                : parCourrier
                  ? "Lettre par la poste. Enregistrez vos modifications, puis mettez-la au courrier à poster : rien ne part sans votre geste."
                  : mailSettings
                  ? "Enregistrez vos modifications avant d'exporter. Rien ne part sans votre clic sur « Valider et envoyer »."
                  : "Rien ne part sans votre geste : depuis l'application quand l'envoi est réglé, sinon depuis votre messagerie (À valider)."
            }
            className="xl:col-span-8"
            action={
              !modeTrous && holeCount > 0 ? (
                <ButtonLink href={pageHref(true)} size="sm" icon={<PenLine aria-hidden />}>
                  Remplir les trous ({holeCount})
                </ButtonLink>
              ) : undefined
            }
          >
            {/* « Envoyé … » seulement pour un envoi confirmé : pendant un envoi en cours ou non confirmé, le bandeau le dit. */}
            {postee && draft.sent_at && (
              <p className="mb-6 flex items-start gap-2.5 rounded-control bg-success-soft px-3 py-2.5 text-small text-success">
                <CircleCheck className="mt-px size-4" aria-hidden />
                <span className="min-w-0">
                  Postée le {longDate(draft.sent_at)}.
                  {draft.next_action_on && ` Relance prévue le ${longDate(draft.next_action_on)}, par courrier ou par téléphone.`}{" "}
                  <Link href="/suivi" className="font-medium underline underline-offset-2">
                    Suivre la réponse
                  </Link>
                </span>
              </p>
            )}
            {!postee && draft.sent_at && !etatEnvoi(draft) && (
              <p className="mb-6 flex items-start gap-2.5 rounded-control bg-success-soft px-3 py-2.5 text-small text-success">
                <CircleCheck className="mt-px size-4" aria-hidden />
                <span className="min-w-0">
                  Envoyé {relativeDateTime(draft.sent_at, today)}
                  {draft.recipient_email && ` à ${draft.recipient_email}`}.{" "}
                  <Link href="/suivi" className="font-medium underline underline-offset-2">
                    Suivre la réponse
                  </Link>
                </span>
              </p>
            )}
            {/* Trou par trou : un brouillon ouvert qui peut encore partir ; sinon l'éditeur complet, qui dit son état. */}
            {figee ? (
              <div className="space-y-2">
                <p className="text-small font-medium text-fg-2">Courrier postal</p>
                <p className="rounded-control border border-line bg-surface-2 p-4 text-small whitespace-pre-wrap text-fg">{content.cover_letter}</p>
              </div>
            ) : modeTrous && final && open && vivante && draft.send_error !== ENVOI_EN_COURS ? (
              <TrousEditeur
                key={draft.id}
                draftId={draft.id}
                trous={trous}
                content={content}
                company={{
                  short: mark?.short ?? shortCompanyName(company.name),
                  signatory_name: company.signatory_name,
                  phone: company.phone,
                  email: company.email,
                  base_locality: company.base_locality,
                }}
                signature={signatureLine}
                final={final}
                word={word}
                quitHref={pageHref(false)}
                feuilleHref={`/entreprises/feuille?entreprise=${company.id}${feuilleOrigin}`}
              />
            ) : (
              <DraftEditor
                kind={kind}
                content={content}
                status={draft.status}
                recipient={recipient}
                sendFrom={parEmail ? (mailSettings?.smtp_user ?? null) : null}
                sentAt={draft.sent_at}
                marquee={draft.send_error === ENVOI_EN_COURS}
                parCourrier={parCourrier}
                draftId={draft.id}
                empreinte={empreinteLettre(draft)}
                action={saveDraft.bind(null, draft.id)}
              />
            )}
          </Panel>

          <aside className="min-w-0 space-y-6 xl:col-span-4">
            <Panel title="Responsable">
              <div className="space-y-2">
                <AssignSelect draftId={draft.id} assignedTo={draft.assigned_to} members={members} />
                <p className="text-small text-muted">
                  Le brouillon apparaît dans «&nbsp;Mes brouillons&nbsp;» de la personne choisie (page À valider).
                </p>
              </div>
            </Panel>

            {content.missing_info.length > 0 && (
              <section className="rounded-panel a-verifier p-5 lg:p-6">
                <h2 className="flex items-center gap-2 font-display text-section text-fg">
                  <TriangleAlert className="text-accent" aria-hidden />
                  À compléter
                </h2>
                <ul className="mt-3 list-disc space-y-1.5 pl-5 text-fg-2 marker:text-faint">
                  {content.missing_info.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
                <Link
                  href={`/entreprises/${company.id}`}
                  className="mt-3 inline-flex min-h-11 items-center text-small font-medium text-accent underline underline-offset-2 pointer-fine:min-h-8"
                >
                  Compléter la fiche {ofName(company.name)}
                </Link>
              </section>
            )}

            {hasChecks && (
              <Panel flush>
                <div className="divide-y divide-line">
                  {content.internal_notes.length > 0 && (
                    <AsideSection title="À vérifier avant l'envoi">
                      <ul className="list-disc space-y-1.5 pl-5 text-small text-fg-2 marker:text-faint">
                        {content.internal_notes.map((n, i) => (
                          <li key={i}>{n}</li>
                        ))}
                      </ul>
                    </AsideSection>
                  )}

                  {checklist.length > 0 && (
                    <AsideSection title="Pièces à joindre">
                      <ul className="space-y-3 text-small">
                        {checklist.map((d, i) => {
                          const status = CHECKLIST_STATUS[d.status] ?? { label: d.status, tone: "neutral" as const };
                          return (
                            <li key={i} className="min-w-0 break-words">
                              <div className="flex items-start gap-2.5">
                                <Badge tone={status.tone} className="-mt-px shrink-0">
                                  {status.label}
                                </Badge>
                                <span className="min-w-0 pt-px text-fg">{d.item}</span>
                              </div>
                              {d.note && <p className="mt-1 text-muted">{d.note}</p>}
                              {coverage[i].valid.length > 0 && (
                                <p className="mt-1 flex items-start gap-1.5 text-success">
                                  <CircleCheck className="mt-px size-4" aria-hidden />
                                  <span className="min-w-0">
                                    {coverage[i].valid.length > 1 ? "Documents valides" : "Document valide"} :{" "}
                                    {coverage[i].valid.map(documentName).join(", ")}
                                  </span>
                                </p>
                              )}
                              {/* Document expiré : sorti du dossier (jaune biffé, comme dans le dossier de l'entreprise), pas une
                                  erreur ; le jaune n'est jamais un texte, il est dans le carré. */}
                              {coverage[i].expired.length > 0 && (
                                <p className="mt-1 flex items-start gap-1.5 text-fg-2">
                                  <span aria-hidden className="biffure mt-[calc((var(--interligne-petite)-10px)/2)] size-2.5 shrink-0 rounded-[2px]" />
                                  <span className="min-w-0">
                                    {coverage[i].expired.length > 1 ? "Documents expirés" : "Document expiré"} :{" "}
                                    {coverage[i].expired.map((e) => docTypeShort(e.doc_type)).join(", ")}
                                  </span>
                                </p>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                      <p className="mt-4 border-t border-line pt-3 text-small text-muted">
                        {coveredCount} pièce{coveredCount > 1 ? "s" : ""} sur {checklist.length} couverte{coveredCount > 1 ? "s" : ""} par le
                        dossier administratif (indication).{" "}
                        <Link href={`/entreprises/${company.id}#documents`} className="font-medium text-accent hover:underline">
                          Gérer les documents
                        </Link>
                      </p>
                    </AsideSection>
                  )}

                  {kind === "offre" && (
                    <AsideSection title="Renseignements du soumissionnaire">
                      <dl className="space-y-1.5 text-small">
                        {info.map(([label, value]) => (
                          <div key={label} className="flex justify-between gap-3">
                            <dt className="text-muted">{label}</dt>
                            <dd className={value ? "min-w-0 text-right break-words text-fg" : "text-right"}>
                              {value ?? <Badge tone="warning">À compléter</Badge>}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </AsideSection>
                  )}
                </div>
              </Panel>
            )}

            <div className="space-y-3 px-1">
              <p className="text-small text-muted">{figee ? "Lettre rédigée" : "Brouillon rédigé"} {relativeDateTime(draft.created_at, today)}.</p>
              {/* Pas de régénération pendant un envoi en cours ou non confirmé : le texte doit rester celui qui est (peut-être) parti. */}
              {draft.send_error === ENVOI_EN_COURS || figee ? null : (
                <GenerateButton
                  projectId={project.id}
                  companyId={company.id}
                  label="Régénérer avec l'IA"
                  variant="secondary"
                  size="sm"
                  confirmMessage={
                    draft.status === "envoye"
                      ? "Ce message a déjà été envoyé. Le remplacer par un nouveau brouillon efface aussi son suivi et ses relances. Continuer ?"
                      : "Remplacer le brouillon actuel (et vos modifications) par une nouvelle version ?"
                  }
                />
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

/** Section d'un panneau de la colonne latérale (titre court, contenu). */
function AsideSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="px-5 py-5 lg:px-6">
      <h2 className="mb-3 font-display text-[15px] leading-6 text-fg">{title}</h2>
      {children}
    </section>
  );
}

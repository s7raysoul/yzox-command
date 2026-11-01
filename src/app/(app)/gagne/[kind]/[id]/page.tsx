import type { SupabaseClient } from "@supabase/supabase-js";
import { FileText, MapPinOff, Phone, Route } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { zurichDate, zurichTime, zurichToUtc } from "@/agenda/time";
import { markLetters } from "@/brand/mark";
import { materialFor } from "@/brand/material";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { LineIllustration } from "@/components/ui/line-illustration";
import { Sceau } from "@/components/ui/sceau";
import { SiteThumb } from "@/components/ui/site-thumb";
import { addDays } from "@/documents/status";
import { requireUser } from "@/lib/auth";
import type { Database } from "@/lib/database.types";
import { projectHeading, todayZurich } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE } from "@/lib/validation";
import { formatChf } from "@/offers/outcomes";
import { pngDataUrl, readSentPresign } from "@/quotes/presign";
import { pickQuoteSite } from "@/quotes/site";
import { longWeekday, startChoices } from "@/today/rules";
import { Signatures, type SignatureBlock } from "./signatures";
import { ClientQuestion, WorksStart } from "./start-sheet";

type Client = SupabaseClient<Database>;

// Lu par la session (RLS de l'équipe). Un devis groupé n'est que la part de son entreprise : une ligne de quotes.
const QUOTE_COLUMNS =
  "id, company_id, number, title, accepted_title, client_name, client_email, sent_to, client_phone, outcome, outcome_amount, total, accepted_at, accepted_name, accepted_version, accepted_gross, outcome_updated_at, works_start_on, site_lat, site_lon, site_label, show_site, projects(title, description, nature, lat, lon, address, commune, canton, project_analyses(summary)), companies(id, name, cfc_codes, mark_letters, signatory_name, signatory_role)";

const ENVOI_COLUMNS =
  "id, project_id, company_id, status, group_member, outcome, outcome_amount, outcome_updated_at, works_start_on, recipient_email, projects(title, description, nature, lat, lon, commune, canton, architect, applicant, project_analyses(summary)), companies(id, name, cfc_codes, mark_letters, signatory_name, signatory_role), project_contacts(recipient_name, recipient_email, recipient_phone)";

type WinCompany = { id: string; name: string; cfc_codes: string[] | null; mark_letters: string | null; signatory_name: string | null; signatory_role: string | null };

/** Affaire gagnée, devis ou envoi d'offre, prête à afficher. */
type Win = {
  kind: "devis" | "envoi";
  id: string;
  /** Devis signé en ligne par le client (« Chantier signé ») ; sinon résultat noté dans le suivi (« Affaire gagnée »). */
  online: boolean;
  title: string;
  client: string | null;
  /** Devis : son numéro ; envoi : l'entreprise. */
  reference: { label: string; value: string };
  /** Signature du client, ou résultat noté. */
  at: string | null;
  /** TTC accepté en ligne. */
  gross: number | null;
  net: number | null;
  options: number;
  company: WinCompany;
  site: { lat: number; lon: number; label: string } | null;
  startOn: string | null;
  email: string | null;
  phone: string | null;
  /** Question (ou demande de nouvelle version) encore ouverte, en une phrase. */
  question: string | null;
  /** Signature du client, en ligne seulement (png : bytea en hexadécimal, null s'il n'a pas été conservé). */
  signature: { name: string; png: string | null } | null;
  /** Jeton (empreinte) du lien que le client a signé : la signature d'avance montrée est celle de cet envoi-là. */
  acceptTokenHash: string | null;
  href: string;
};

const dayMonthYearFormat = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const monthFormat = new Intl.DateTimeFormat("fr-CH", { month: "long", timeZone: "Europe/Zurich" });

/** « 1er novembre 2026 », jour suisse de l'instant. */
function longDate(iso: string) {
  return dayMonthYearFormat.format(new Date(`${zurichDate(iso)}T12:00:00Z`)).replace(/^1 /, "1er ");
}

/** « 1er novembre 2026 à 1 h 15 ». */
function longDateTime(iso: string) {
  return `${longDate(iso)} à ${zurichTime(iso).replace(":", " h ").replace(/^0/, "")}`;
}

function clip(text: string, max: number) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

function questionText(message: { kind: string; body: string | null }) {
  return message.kind === "question" && message.body
    ? `Le client demande : « ${clip(message.body, 300)} »`
    : "Le client demande une nouvelle version du devis : le lien n'était plus valable.";
}

function telHref(phone: string) {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

/** « Prévenir le client » : e-mail prêt dans la messagerie du patron, qui l'envoie lui-même (ou pas). */
function notifyHref(win: Win, startLabel: string) {
  const signer = win.company.signatory_name?.trim() || win.company.name;
  const subject = `Début des travaux : ${win.title}`;
  const body = `Bonjour,\n\nNous prévoyons de commencer les travaux (${win.title}) le ${startLabel}. Nous vous recontactons quelques jours avant pour l'organisation.\n\nMeilleures salutations\n${signer}`;
  return `mailto:${win.email ?? ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** null : rien de lisible ; une adresse : l'affaire existe mais n'est pas (ou plus) gagnée. */
async function quoteWin(supabase: Client, id: string): Promise<Win | string | null> {
  const [{ data: quote }, { data: messages }, { data: proofs }] = await Promise.all([
    supabase.from("quotes").select(QUOTE_COLUMNS).eq("id", id).maybeSingle(),
    supabase.from("quote_messages").select("kind, body, phone, handled_at").eq("quote_id", id).order("created_at", { ascending: false }).limit(20),
    // Preuve de la version acceptée : la plus récente, sauf si le devis a été accepté à nouveau entre-temps.
    supabase
      .from("quote_acceptances")
      .select("quote_version, signature_png, chosen_options, accept_token_hash")
      .eq("quote_id", id)
      .order("quote_version", { ascending: false })
      .limit(2),
  ]);
  if (!quote?.companies) return null;
  const href = `/entreprises/${quote.company_id}/devis/${quote.id}`;
  if (quote.outcome !== "gagne") return href;

  const online = quote.accepted_at !== null;
  const proof = online ? (proofs ?? []).find((p) => p.quote_version === quote.accepted_version) : undefined;
  const open = (messages ?? []).find((m) => !m.handled_at);
  const site = pickQuoteSite({ project: quote.projects, quote });
  return {
    kind: "devis",
    id: quote.id,
    online,
    title: quote.accepted_title ?? quote.title ?? projectHeading(quote.projects, "Chantier"),
    client: quote.client_name?.trim() || quote.accepted_name?.trim() || null,
    reference: { label: "Devis n°", value: quote.number },
    at: quote.accepted_at ?? quote.outcome_updated_at,
    gross: online ? quote.accepted_gross : null,
    net: quote.outcome_amount ?? quote.total,
    options: Array.isArray(proof?.chosen_options) ? proof.chosen_options.length : 0,
    company: quote.companies,
    site: site && { lat: site.lat, lon: site.lon, label: site.label },
    startOn: quote.works_start_on,
    email: quote.client_email?.trim() || quote.sent_to?.trim() || null,
    // Le numéro laissé avec une question est celui où le client veut être rappelé.
    phone: (messages ?? []).find((m) => m.phone?.trim())?.phone?.trim() || quote.client_phone?.trim() || null,
    question: open ? questionText(open) : null,
    signature: online ? { name: quote.accepted_name?.trim() || "Le client", png: proof?.signature_png ?? null } : null,
    acceptTokenHash: proof?.accept_token_hash ?? null,
    href,
  };
}

async function envoiWin(supabase: Client, id: string): Promise<Win | string | null> {
  const { data: draft } = await supabase.from("offer_drafts").select(ENVOI_COLUMNS).eq("id", id).maybeSingle();
  // Seule la ligne de l'entreprise signataire d'un envoi parti porte le suivi (comme setWorksStart).
  if (!draft?.companies || draft.status !== "envoye" || draft.group_member) return null;
  const href = `/projets/${draft.project_id}/offre/${draft.company_id}`;
  if (draft.outcome !== "gagne") return href;

  const project = draft.projects;
  const contact = draft.project_contacts;
  const client = contact?.recipient_name?.trim() || project?.architect?.trim() || project?.applicant?.trim();
  return {
    kind: "envoi",
    id: draft.id,
    online: false,
    title: projectHeading(project, "Projet"),
    client: client ? clip(client, 80) : null,
    reference: { label: "Entreprise", value: draft.companies.name },
    at: draft.outcome_updated_at,
    gross: null,
    net: draft.outcome_amount,
    options: 0,
    company: draft.companies,
    site:
      project?.lat != null && project.lon != null
        ? { lat: project.lat, lon: project.lon, label: [project.commune?.trim(), project.canton].filter(Boolean).join(", ") }
        : null,
    startOn: draft.works_start_on,
    email: contact?.recipient_email?.trim() || draft.recipient_email?.trim() || null,
    phone: contact?.recipient_phone?.trim() || null,
    question: null,
    signature: null,
    acceptTokenHash: null,
    href,
  };
}

/**
 * Rang du gain dans son mois (heure de Zurich) et total HT du mois jusqu'à lui compris, comptés comme day_stakes : devis
 * gagnés à leur signature (sinon au résultat noté), envois gagnés sauf si un devis gagné du même projet compte déjà.
 */
async function monthStanding(supabase: Client, kind: Win["kind"], id: string, at: string) {
  const first = `${zurichDate(at).slice(0, 7)}-01`;
  const [year, month] = first.split("-").map(Number);
  const from = zurichToUtc(first, "00:00");
  const to = zurichToUtc(new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10), "00:00");
  const [quotes, envois] = await Promise.all([
    supabase
      .from("quotes")
      .select("id, project_id, outcome_amount, total, accepted_at, outcome_updated_at")
      .eq("outcome", "gagne")
      .or(`and(accepted_at.gte."${from}",accepted_at.lt."${to}"),and(accepted_at.is.null,outcome_updated_at.gte."${from}",outcome_updated_at.lt."${to}")`),
    supabase
      .from("offer_drafts")
      .select("id, project_id, outcome_amount, outcome_updated_at")
      .eq("status", "envoye")
      .eq("group_member", false)
      .eq("outcome", "gagne")
      .gte("outcome_updated_at", from)
      .lt("outcome_updated_at", to),
  ]);
  if (quotes.error || envois.error) {
    console.error("Chantier signé : gains du mois illisibles", (quotes.error ?? envois.error)?.message);
    return null;
  }
  const quoteProjects = new Set(quotes.data.flatMap((q) => (q.project_id ? [q.project_id] : [])));
  const wins = [
    ...quotes.data.map((q) => ({ key: `devis:${q.id}`, at: q.accepted_at ?? q.outcome_updated_at ?? at, amount: q.outcome_amount ?? q.total ?? 0 })),
    ...envois.data
      .filter((d) => !quoteProjects.has(d.project_id))
      .map((d) => ({ key: `envoi:${d.id}`, at: d.outcome_updated_at ?? at, amount: d.outcome_amount ?? 0 })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.key < b.key ? -1 : 1));
  const index = wins.findIndex((w) => w.key === `${kind}:${id}`);
  if (index < 0) return null;
  return { month: monthFormat.format(new Date(at)), rank: index + 1, total: wins.slice(0, index + 1).reduce((sum, w) => sum + Number(w.amount), 0) };
}

function Fact({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0 px-4 py-3", className)}>
      <dt className="text-small text-muted">{label}</dt>
      <dd className="mt-0.5 font-medium break-words text-fg tabular-nums">{children}</dd>
    </div>
  );
}

export default async function WonPage({ params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  if ((kind !== "devis" && kind !== "envoi") || !UUID_RE.test(id)) notFound();
  const { supabase } = await requireUser();

  const loaded = kind === "devis" ? await quoteWin(supabase, id) : await envoiWin(supabase, id);
  if (!loaded) notFound();
  // Résultat changé depuis (agenda, ancienne alerte) : la fiche plutôt qu'un écran qui dirait l'affaire gagnée.
  if (typeof loaded === "string") redirect(loaded);
  const win = loaded;

  // Signature d'avance figée avec l'envoi que le client a signé (clé de service, après le contrôle d'accès ci-dessus) : un
  // renvoi après l'acceptation remplace la ligne du PDF envoyé, dont le jeton ne correspond alors plus et rien n'est montré.
  const [presign, standing] = await Promise.all([
    win.acceptTokenHash ? readSentPresign(createAdminClient(), win.id, win.acceptTokenHash) : null,
    win.at ? monthStanding(supabase, win.kind, win.id, win.at) : null,
  ]);

  const today = todayZurich();
  const startLabel = win.startOn ? longWeekday(win.startOn, today) : null;
  const main = win.gross ?? win.net;
  const options = win.options > 1 ? `, avec ${win.options} options` : win.options === 1 ? ", avec 1 option" : "";
  const presignBlock: SignatureBlock | null = presign
    ? { src: pngDataUrl(presign.png), caption: [presign.name, presign.role].filter(Boolean).join(", ") }
    : null;
  const clientBlock: SignatureBlock | null = win.signature
    ? {
        src: win.signature.png ? pngDataUrl(Buffer.from(win.signature.png.replace(/^\\x/, ""), "hex")) : null,
        caption: win.at ? `${win.signature.name}, le ${longDateTime(win.at)}` : win.signature.name,
      }
    : null;

  return (
    // Ordinateur : la colonne de droite couvre deux rangées ; la première suit la vue aérienne, la seconde prend le reste.
    <div className="lg:grid lg:grid-cols-12 lg:grid-rows-[auto_1fr] lg:items-start lg:gap-8">
      {/* Vue aérienne de la parcelle : pleine largeur au téléphone, sous la barre du haut. */}
      <div className="-mx-5 -mt-6 lg:col-span-7 lg:mx-0 lg:mt-0">
        {win.site ? (
          <SiteThumb
            lat={win.site.lat}
            lon={win.site.lon}
            label={win.site.label}
            zoom={18}
            className="h-[42vh] max-h-[360px] lg:h-[360px] lg:max-h-none lg:rounded-panel lg:border lg:border-line"
          />
        ) : (
          <div
            role="img"
            aria-label="Lieu des travaux non localisé"
            className="flex h-[42vh] max-h-[360px] items-center justify-center bg-surface-2 lg:h-[360px] lg:max-h-none lg:rounded-panel lg:border lg:border-line"
          >
            <LineIllustration src="/plan/sans-vue.svg" fallback={<MapPinOff className="size-8 text-muted" aria-hidden />} />
          </div>
        )}
      </div>

      <div className="mt-5 min-w-0 space-y-5 lg:col-span-5 lg:row-span-2 lg:mt-0">
        <header>
          <h1 className="font-display text-page-sm text-fg lg:text-page">{win.online ? "Chantier signé" : "Affaire gagnée"}</h1>
          <p className="mt-1 break-words text-fg-2">{win.title}</p>
        </header>

        {/* Cartouche, comme au bas d'un plan : la date passe sous les deux autres cases quand la colonne est étroite. */}
        <dl className="grid grid-cols-2 overflow-hidden rounded-panel border border-line-strong bg-surface sm:grid-cols-3 lg:grid-cols-2">
          <Fact label="Client" className="border-r border-line">
            {win.client ?? <span className="font-normal text-muted">Non renseigné</span>}
          </Fact>
          <Fact label={win.reference.label} className="border-line sm:border-r lg:border-r-0">
            {win.reference.value}
          </Fact>
          <Fact
            label={win.online ? "Signé le" : "Noté gagné le"}
            className="col-span-2 border-t border-line sm:col-span-1 sm:border-t-0 lg:col-span-2 lg:border-t"
          >
            {win.at ? (win.online ? longDateTime(win.at) : longDate(win.at)) : <span className="font-normal text-muted">Date non notée</span>}
          </Fact>
        </dl>

        {main != null && main > 0 ? (
          <div>
            <p className="flex flex-wrap items-baseline gap-x-2 text-fg">
              <span className="text-[44px] leading-[48px] font-semibold tabular-nums">{formatChf(main)}</span>
              <span className="text-small font-medium text-muted">{win.gross != null ? "TTC" : "HT"}</span>
            </p>
            {win.gross != null && win.net != null && (
              <p className="mt-1 text-fg-2 tabular-nums">
                {formatChf(win.net)} HT{options}.
              </p>
            )}
          </div>
        ) : (
          <p className="text-muted">Montant non noté dans le suivi.</p>
        )}

        <div className="space-y-2">
          <p className="flex min-w-0 items-center gap-2.5">
            <Sceau letters={markLetters(win.company.name, win.company.mark_letters)} material={materialFor(win.company.cfc_codes)} size={28} />
            <span className="min-w-0 font-medium break-words text-fg">{win.company.name}</span>
          </p>
          {standing && (
            <p className="text-fg-2 tabular-nums">
              En {standing.month} : {standing.rank === 1 ? "1er" : `${standing.rank}e`} chantier gagné
              {standing.total > 0 && <>, {formatChf(standing.total, { round: true })} HT au total</>}.
            </p>
          )}
        </div>

        {win.kind === "devis" && <ClientQuestion quoteId={win.id} text={win.question} />}

        <WorksStart
          kind={win.kind}
          id={win.id}
          startOn={win.startOn}
          startLabel={startLabel}
          notifyHref={startLabel ? notifyHref(win, startLabel) : null}
          choices={startChoices(today)}
          min={addDays(today, -30)}
          max={addDays(today, 730)}
          question={win.question !== null}
        >
          {win.phone && (
            <a href={telHref(win.phone)} className={buttonClass()}>
              <Phone aria-hidden />
              Appeler le client
            </a>
          )}
          {win.site && (
            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${win.site.lat.toFixed(6)},${win.site.lon.toFixed(6)}`}
              target="_blank"
              rel="noreferrer"
              className={buttonClass()}
            >
              <Route aria-hidden />
              Itinéraire
            </a>
          )}
          <ButtonLink href={win.href} icon={<FileText aria-hidden />}>
            {win.kind === "devis" ? "Voir le devis" : "Voir l'envoi"}
          </ButtonLink>
        </WorksStart>
      </div>

      <div className="mt-8 min-w-0 lg:col-span-7 lg:mt-0">
        <Signatures company={win.company.name} presign={presignBlock} client={clientBlock} notedOn={win.signature ? null : win.at ? longDate(win.at) : ""} />
      </div>
    </div>
  );
}

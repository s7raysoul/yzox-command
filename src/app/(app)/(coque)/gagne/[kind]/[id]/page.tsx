import type { SupabaseClient } from "@supabase/supabase-js";
import { ChevronLeft, FileText, Phone, Route } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { zurichDate } from "@/agenda/time";
import { getCompanyMarks } from "@/brand/company-marks";
import { markLetters } from "@/brand/mark";
import { materialFor, type Material } from "@/brand/material";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Coupe } from "@/components/ui/coupe";
import { Montant } from "@/components/ui/montant";
import { Assise } from "@/components/ui/mur";
import { Revele } from "@/components/ui/revele";
import { Sceau } from "@/components/ui/sceau";
import { SiteThumb } from "@/components/ui/site-thumb";
import { addDays } from "@/documents/status";
import { round2 } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import type { Database } from "@/lib/database.types";
import { longDate, longDateTime, projectHeading, todayZurich } from "@/lib/format";
import { keepOrigin, originHref } from "@/lib/origins";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE } from "@/lib/validation";
import { formatChf } from "@/offers/outcomes";
import { displayPositions, isAcceptedVersion, wonNet } from "@/quotes/amounts";
import { coupeGeometry, coupeLayers, hasCoupe, type CoupeLayer } from "@/quotes/coupe";
import { parseChosenOptions } from "@/quotes/positions";
import { pngDataUrl, readSentPresign } from "@/quotes/presign";
import { pickQuoteSite } from "@/quotes/site";
import { buildWall, isWallGap, type WallRow, type WallWin } from "@/stats/wall";
import { longWeekday, startChoices } from "@/today/rules";
import { Signatures, type SignatureBlock } from "./signatures";
import { ClientQuestion, WorksStart } from "./start-sheet";
import { lienDuDevis } from "@/quotes/lien-du-devis";

type Client = SupabaseClient<Database>;

// Lu par la session (RLS de l'équipe). Un devis groupé n'est que la part de son entreprise : une ligne de quotes.
const QUOTE_COLUMNS =
  "id, company_id, number, title, accepted_title, client_name, client_email, sent_to, client_phone, outcome, outcome_amount, total, version, sent_version, positions, accepted_at, accepted_name, accepted_version, accepted_net, accepted_gross, outcome_updated_at, works_start_on, site_lat, site_lon, site_label, show_site, projects(title, description, nature, lat, lon, address, commune, canton, project_analyses(summary)), companies(id, name, cfc_codes, signatory_name, signatory_role)";

const ENVOI_COLUMNS =
  "id, project_id, company_id, status, group_member, outcome, outcome_amount, outcome_updated_at, works_start_on, recipient_email, projects(title, description, nature, lat, lon, commune, canton, architect, applicant, project_analyses(summary)), companies(id, name, cfc_codes, signatory_name, signatory_role), project_contacts(recipient_name, recipient_email, recipient_phone)";

type WinCompany = { id: string; name: string; cfc_codes: string[] | null; signatory_name: string | null; signatory_role: string | null };

// Lien de retour dessiné comme celui de PageHeader (page-cartouche.tsx, classe non exportée).
const backClass =
  "-ml-1.5 inline-flex h-(--control-h) items-center gap-1 rounded-control pr-2 pl-0.5 text-small font-medium text-muted transition-colors hover:text-fg pointer-fine:lg:h-8";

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
  /** TTC accepté en ligne (seconde ligne, sous le HT). */
  gross: number | null;
  /** HT accepté en ligne (figé à la signature), sinon noté dans le suivi, sinon le total du devis. */
  net: number | null;
  options: number;
  company: WinCompany;
  site: { lat: number; lon: number; label: string } | null;
  /** Coupe d'un devis sans lieu, à partir de 2 couches comptées, qui dessine le HT affiché ; total : le HT accepté si signé. */
  coupe: { layers: CoupeLayer[]; title: string; total?: number } | null;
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

// Nom du mois d'une assise du mur (numéro de 1 à 12) : « novembre ».
const monthFormat = new Intl.DateTimeFormat("fr-CH", { month: "long", timeZone: "UTC" });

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
  const href = lienDuDevis(quote.id);
  if (quote.outcome !== "gagne") return href;

  const online = quote.accepted_at !== null;
  const proof = online ? (proofs ?? []).find((p) => p.quote_version === quote.accepted_version) : undefined;
  const open = (messages ?? []).find((m) => !m.handled_at);
  const site = pickQuoteSite({ project: quote.projects, quote });

  // Sans lieu : la coupe du devis, seulement si elle dessine le HT affiché. Signé en ligne : la version signée et les options
  // choisies par le client (un devis modifié depuis dessinerait d'autres postes que le HT accepté) ; noté gagné : des postes
  // dont la somme vaut le HT noté (un montant négocié n'a pas de coupe). Sinon le sceau, sans faux nombre.
  let coupe: Win["coupe"] = null;
  if (!site && (!online || isAcceptedVersion(quote))) {
    const positions = Array.isArray(quote.positions) ? (quote.positions as { option?: boolean }[]) : [];
    const chosen = (online && proof && parseChosenOptions(proof.chosen_options, positions)) || new Set<number>();
    const layers = coupeLayers({ positions: displayPositions(quote, chosen), chosen, fallbackMaterial: materialFor(quote.companies.cfc_codes) });
    const sum = round2(layers.reduce((total, layer) => total + (layer.state === "compte" ? (layer.amount ?? 0) : 0), 0));
    const net = wonNet(quote);
    if (hasCoupe(layers) && (online || (net != null && round2(net) === sum))) {
      coupe = { layers, title: `Devis n° ${quote.number}`, total: online ? (quote.accepted_net ?? undefined) : undefined };
    }
  }

  return {
    kind: "devis",
    id: quote.id,
    online,
    title: quote.accepted_title ?? quote.title ?? projectHeading(quote.projects, "Chantier"),
    client: quote.client_name?.trim() || quote.accepted_name?.trim() || null,
    reference: { label: "Devis n°", value: quote.number },
    at: quote.accepted_at ?? quote.outcome_updated_at,
    gross: online ? quote.accepted_gross : null,
    net: wonNet(quote),
    options: Array.isArray(proof?.chosen_options) ? proof.chosen_options.length : 0,
    company: quote.companies,
    site: site && { lat: site.lat, lon: site.lon, label: site.label },
    coupe,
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
    coupe: null,
    startOn: draft.works_start_on,
    email: contact?.recipient_email?.trim() || draft.recipient_email?.trim() || null,
    phone: contact?.recipient_phone?.trim() || null,
    question: null,
    signature: null,
    acceptTokenHash: null,
    href,
  };
}

/** Affaire gagnée lue par la session, partagée par le titre de l'onglet et la page (une lecture par requête). */
const loadWin = cache(async (kind: string, id: string): Promise<Win | string | null> => {
  if ((kind !== "devis" && kind !== "envoi") || !UUID_RE.test(id)) return null;
  const { supabase } = await requireUser();
  return kind === "devis" ? quoteWin(supabase, id) : envoiWin(supabase, id);
});

/** Affaires gagnées de l'année du gain (heure de Zurich), lues sur le mur (won_wall : mêmes règles que day_stakes, montants acceptés). */
async function yearWins(supabase: Client, at: string): Promise<{ year: number; wins: WallWin[] } | null> {
  const year = Number(zurichDate(at).slice(0, 4));
  const { data, error } = await supabase.rpc("won_wall", { p_year: year });
  if (error) {
    console.error("Chantier signé : gains de l'année illisibles", error.message);
    return null;
  }
  return {
    year,
    wins: data.map((w) => ({
      month: w.month,
      kind: w.kind === "envoi" ? ("envoi" as const) : ("devis" as const),
      id: w.id,
      companyId: w.company_id,
      amount: Number(w.amount_ht),
      signed: w.signed,
      wonAt: w.won_at,
      title: w.title,
    })),
  };
}

/**
 * Rang du gain dans son mois, total HT du mois jusqu'à lui compris, et l'assise de ce mois rapportée au mois le plus lourd
 * de l'année. null si le gain n'est pas sur le mur (envoi d'un projet dont un devis gagné compte déjà).
 */
function monthStanding(wall: { year: number; wins: WallWin[] }, win: Win, materials: Map<string, Material>, today: string) {
  const currentMonth = wall.year === Number(today.slice(0, 4)) ? Number(today.slice(5, 7)) : 12;
  const rows = buildWall(wall.wins, { currentMonth, materials }).filter((item): item is WallRow => !isWallGap(item));
  const key = `${win.kind}:${win.id}`;
  const row = rows.find((r) => r.stones.some((stone) => stone.key === key));
  if (!row) return null;
  const index = row.stones.findIndex((stone) => stone.key === key);
  return {
    month: monthFormat.format(Date.UTC(wall.year, row.month - 1, 15)),
    rank: index + 1,
    total: row.stones.slice(0, index + 1).reduce((sum, stone) => sum + stone.amount, 0),
    row,
    yearMax: Math.max(...rows.map((r) => r.total)),
  };
}

function Fact({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0 px-4 py-3", className)}>
      <dt className="text-small text-muted">{label}</dt>
      <dd className="mt-0.5 font-medium break-words text-fg tabular-nums">{children}</dd>
    </div>
  );
}

type Params = { params: Promise<{ kind: string; id: string }> };
type PageProps = Params & { searchParams: Promise<{ depuis?: string | string[] }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { kind, id } = await params;
  const win = await loadWin(kind, id);
  // Affaire absente : le titre de la page introuvable (celui d'un not-found imbriqué n'est pas garanti par Next).
  if (!win) return { title: "Page introuvable" };
  // Résultat changé depuis : la page redirige vers la fiche, qui a son propre titre.
  if (typeof win === "string") return {};
  return { title: win.online ? "Chantier signé" : "Affaire gagnée" };
}

export default async function WonPage({ params, searchParams }: PageProps) {
  const [{ kind, id }, query] = await Promise.all([params, searchParams]);
  const loaded = await loadWin(kind, id);
  if (!loaded) notFound();
  // Résultat changé depuis (agenda, ancienne alerte) : la fiche plutôt qu'un écran qui dirait l'affaire gagnée.
  if (typeof loaded === "string") redirect(loaded);
  const win = loaded;
  const { supabase } = await requireUser();
  const today = todayZurich();

  // Signature d'avance figée avec l'envoi que le client a signé (clé de service, après le contrôle d'accès ci-dessus) : un
  // renvoi après l'acceptation remplace la ligne du PDF envoyé, dont le jeton ne correspond alors plus et rien n'est montré.
  const [presign, marks, wall] = await Promise.all([
    win.acceptTokenHash ? readSentPresign(createAdminClient(), win.id, win.acceptTokenHash) : null,
    getCompanyMarks(),
    win.at ? yearWins(supabase, win.at) : null,
  ]);
  const standing = wall && monthStanding(wall, win, new Map([...marks].map(([companyId, m]) => [companyId, m.material])), today);
  // Sceau avec les lettres distinctes des voisines (« FSC », « FSP »).
  const mark = marks.get(win.company.id);
  const seal = { letters: mark?.letters ?? markLetters(win.company.name), material: mark?.material ?? materialFor(win.company.cfc_codes) };

  // Retour vers la page d'origine (`?depuis=`, Statistiques ou accueil), sinon l'accueil ; « Voir le devis » la garde.
  const depuis = typeof query.depuis === "string" ? query.depuis : null;
  const back = originHref(depuis) ?? { href: "/", label: "Aujourd'hui" };

  const startLabel = win.startOn ? longWeekday(win.startOn, today) : null;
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
    <Revele>
      {/* Ordinateur : la colonne de droite couvre deux rangées ; la première suit l'image, la seconde prend le reste. */}
      <div className="lg:grid lg:grid-cols-12 lg:grid-rows-[auto_1fr] lg:items-start lg:gap-8">
        {/* Téléphone : le retour en tête de la page, comme PageHeader (8 px dessous), avant l'image ; à l'ordinateur, il est
            au-dessus du titre, dans la colonne de droite. */}
        <div className="mb-2 lg:hidden">
          <Link href={back.href} className={backClass}>
            <ChevronLeft aria-hidden />
            {back.label}
          </Link>
        </div>
        {/* Vue aérienne de la parcelle, sinon la coupe du devis ou le sceau : pleine largeur au téléphone, sous le retour. */}
        <div className="-mx-5 lg:col-span-7 lg:mx-0">
          {win.site ? (
            <SiteThumb
              lat={win.site.lat}
              lon={win.site.lon}
              label={win.site.label}
              zoom={18}
              className="h-[42vh] max-h-[360px] lg:h-[360px] lg:max-h-none lg:rounded-panel lg:border lg:border-line"
            />
          ) : win.coupe ? (
            // Une géométrie par hauteur d'écran (240 px, puis 320 px dès 1024 px) : un SVG étiré déformerait la hachure. Le
            // cadre garde au moins la hauteur de la coupe sur un petit téléphone (42 vh ne font que 280 px sur un iPhone SE).
            <div className="flex h-[42vh] max-h-[360px] min-h-[280px] items-center justify-center border-b border-line bg-surface px-5 lg:h-[360px] lg:max-h-none lg:rounded-panel lg:border lg:px-8">
              <Coupe
                geometry={coupeGeometry(win.coupe.layers, { height: 240, title: win.coupe.title, total: win.coupe.total })}
                variant="planche"
                className="w-full max-w-xl lg:hidden"
              />
              <Coupe
                geometry={coupeGeometry(win.coupe.layers, { height: 320, title: win.coupe.title, total: win.coupe.total })}
                variant="planche"
                className="w-full max-w-xl max-lg:hidden"
              />
            </div>
          ) : (
            // Ni lieu ni coupe (envoi, devis d'une seule couche) : l'identité de l'entreprise, sans faux nombre.
            <div className="flex h-[200px] items-center justify-center border-b border-line bg-surface lg:rounded-panel lg:border">
              <Sceau letters={seal.letters} material={seal.material} size={96} />
            </div>
          )}
        </div>

        <div className="mt-5 min-w-0 space-y-5 lg:col-span-5 lg:row-span-2 lg:mt-0">
          <header>
            {/* Ordinateur : le retour au-dessus du titre (l'image garde le haut de la colonne de gauche). */}
            <div className="mb-2 max-lg:hidden">
              <Link href={back.href} className={backClass}>
                <ChevronLeft aria-hidden />
                {back.label}
              </Link>
            </div>
            <h1 className="font-display text-page-m text-fg lg:text-page">{win.online ? "Chantier signé" : "Affaire gagnée"}</h1>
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

          {win.net != null && win.net > 0 ? (
            <div>
              {/* HT en grand, comme partout dans l'application : signé en ligne, le HT accepté (figé à la signature) et dessous
                  le TTC accepté ; sinon le HT noté. */}
              <p className="text-fg">
                <Montant value={win.net} tax="HT" size="xxl" />
              </p>
              {win.gross != null && win.gross > 0 && (
                <p className="mt-1 text-fg-2">
                  <Montant value={win.gross} tax="TTC" />
                  {options}.
                </p>
              )}
            </div>
          ) : (
            <p className="text-muted">Montant non noté dans le suivi.</p>
          )}

          <div className="space-y-2">
            <p className="flex min-w-0 items-center gap-2.5">
              <Sceau letters={seal.letters} material={seal.material} size={28} />
              <span className="min-w-0 font-medium break-words text-fg">{win.company.name}</span>
            </p>
            {standing && (
              <p className="text-fg-2 tabular-nums">
                En {standing.month}&nbsp;: {standing.rank === 1 ? "1er" : `${standing.rank}e`} chantier gagné
                {standing.total > 0 && <>, {formatChf(standing.total, { round: true }).replace("CHF ", "CHF\u00a0")}&nbsp;HT au total</>}.
              </p>
            )}
            {/* L'assise du mois, la pierre de ce chantier cerclée : seulement à partir de 2 pierres dans le mois. */}
            {standing && <Assise row={standing.row} highlight={`${win.kind}:${win.id}`} yearMax={standing.yearMax} />}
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
            <ButtonLink href={keepOrigin(win.href, depuis)} icon={<FileText aria-hidden />}>
              {win.kind === "devis" ? "Voir le devis" : "Voir l'envoi"}
            </ButtonLink>
          </WorksStart>
        </div>

        <div className="mt-8 min-w-0 lg:col-span-7 lg:mt-0">
          <Signatures company={win.company.name} presign={presignBlock} client={clientBlock} notedOn={win.signature ? null : (longDate(win.at) ?? "")} />
        </div>
      </div>
    </Revele>
  );
}

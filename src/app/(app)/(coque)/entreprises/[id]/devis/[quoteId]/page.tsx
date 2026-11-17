import { ChevronDown, CircleAlert, CircleCheck, Eye, HandHelping, Hourglass, LayoutList, Link2, MailCheck, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { shortCompanyName } from "@/lib/libelles";
import { materialFor } from "@/brand/material";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Coupe } from "@/components/ui/coupe";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Montant } from "@/components/ui/montant";
import { Notice } from "@/components/ui/notice";
import { CartoucheCells, type CartoucheCell } from "@/components/ui/page-cartouche";
import { Panel, listClass, rowClass } from "@/components/ui/panel";
import { formatAmount } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import { longDate, shortDate, todayZurich } from "@/lib/format";
import { keepOrigin, originHref } from "@/lib/origins";
import { displayHeading } from "@/lib/sentence-case";
import { UUID_RE } from "@/lib/validation";
import { mailSettingsSummary } from "@/mail/send";
import { quoteDetail, readChosenOptions } from "@/quotes/accept";
import { displayPositions, isAcceptedVersion, isSignedOnline, quoteAmounts } from "@/quotes/amounts";
import { hasClientLink, isToSign, sentLabel } from "@/quotes/channel";
import { coupeGeometry, coupeLayers, hasCoupe } from "@/quotes/coupe";
import { quoteEmail } from "@/quotes/email";
import { derniersEnvois, renvoiCorrige } from "@/quotes/renvoi-corrige";
import { QUOTE_STALE_MS, SITN_PLAN_NAME } from "@/quotes/limits";
import { readPositions, remiseDuDevis, type QuotePosition } from "@/quotes/positions";
import { signerMatches } from "@/quotes/presign";
import { avertissementCorrection } from "@/quotes/corriger-envoye";
import { nomDuClient, sansRestesIA } from "@/quotes/ecriture";
import { linkSendLock, quoteSendPending } from "@/quotes/send";
import { pickQuoteSite } from "@/quotes/site";
import { clientLabel } from "@/today/rules";
import { PageHeader } from "../../../../page-header";
import { AutoRefresh } from "@/app/(app)/_devis/auto-refresh";
import { ClientActivity, type ClientActivityData } from "./client-activity";
import { DeleteQuoteButton } from "./delete-quote-button";
import { EnvoiEnSuspens } from "./envoi-en-suspens";
import { QuoteEditor, type EditorPosition } from "./quote-editor";
import { CopyShareLink } from "./send-quote-dialog";
import type { QuoteSiteRowData } from "./site-row";
import { lienDuDevis } from "@/quotes/lien-du-devis";

type PlanReport = { name: string; size?: number; note?: string };

/** Lecture « en cours » depuis trop longtemps : la tâche de fond a été interrompue. */
function isStale(createdAt: string) {
  return Date.now() - Date.parse(createdAt) > QUOTE_STALE_MS;
}

/** Message d'erreur repris au milieu d'une phrase : sans point final, minuscule initiale (sauf sigle). */
function clause(text: string) {
  const trimmed = text.trim().replace(/[.\s]+$/, "");
  return /^\p{Lu}\p{Ll}/u.test(trimmed) ? trimmed.charAt(0).toLowerCase() + trimmed.slice(1) : trimmed;
}

/** Prix actuel des articles rattachés aux postes (un article supprimé de la bibliothèque n'y figure plus), par lots d'identifiants. */
async function libraryPricesOf(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], companyId: string, positions: QuotePosition[]) {
  const ids = [...new Set(positions.flatMap((p) => (p.matched_item_id && UUID_RE.test(p.matched_item_id) ? [p.matched_item_id] : [])))];
  const prices = new Map<string, number>();
  for (let from = 0; from < ids.length; from += 100) {
    const { data } = await supabase
      .from("price_items")
      .select("id, unit_price")
      .eq("company_id", companyId)
      .in("id", ids.slice(from, from + 100));
    for (const item of data ?? []) prices.set(item.id, Number(item.unit_price));
  }
  return prices;
}

// Une seule lecture du devis et de son entreprise par requête, pour le titre de l'onglet et pour la page.
const readQuote = cache(async (id: string, quoteId: string) => {
  if (!UUID_RE.test(id) || !UUID_RE.test(quoteId)) return null;
  const { supabase } = await requireUser();
  const [{ data: quote }, { data: company }] = await Promise.all([
    supabase
      .from("quotes")
      .select(
        "id, company_id, number, title, client_name, client_address, client_email, client_phone, site_lat, site_lon, site_label, show_site, description, files, status, error, positions, total, remarks, version, created_at, updated_at, sent_at, sent_version, sent_to, sent_channel, send_error, group_id, accept_token_hash, accept_until, accepted_at, signed_on_paper_on, accepted_name, accepted_version, accepted_net, accepted_gross, outcome, outcome_amount, outcome_updated_at, discount_kind, discount_value, cash_discount_percent, cash_discount_days, intro_text, terms_text, validity_days, view_count, first_viewed_at, last_viewed_at, pdf_download_count, pdf_downloaded_at, views_tracked_since, projects(id, title, description, nature, lat, lon, address, commune, canton, project_analyses(summary))",
      )
      .eq("id", quoteId)
      .maybeSingle(),
    supabase
      .from("companies")
      .select("id, name, legal_name, cfc_codes, signature, signatory_name, signatory_role, phone, website")
      .eq("id", id)
      .maybeSingle(),
  ]);
  // Le devis doit appartenir à l'entreprise de l'adresse.
  return quote && company && quote.company_id === company.id ? { quote, company } : null;
});

export async function generateMetadata({ params }: { params: Promise<{ id: string; quoteId: string }> }): Promise<Metadata> {
  const { id, quoteId } = await params;
  const read = await readQuote(id, quoteId);
  return { title: read ? `Devis n° ${read.quote.number}, ${shortCompanyName(read.company.name)}` : "Page introuvable" };
}

/**
 * Case « État » du cartouche : acceptation de la version envoyée, signature en attente avec sa fin de validité (isToSign,
 * comme l'accueil et le Suivi : une version modifiée depuis l'envoi n'est plus « à signer »), envoi, ou rien encore.
 */
function stateLabel(quote: Parameters<typeof isToSign>[0], today: string) {
  if (isSignedOnline(quote)) return `Accepté le ${shortDate(quote.accepted_at, today)}`;
  if (isToSign(quote, today)) return `À signer jusqu'au ${shortDate(quote.accept_until, today)}`;
  return sentLabel(quote, today) ?? "Pas encore envoyé";
}

export default async function QuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; quoteId: string }>;
  searchParams: Promise<{ depuis?: string | string[] }>;
}) {
  const [{ id, quoteId }, query] = await Promise.all([params, searchParams]);
  const read = await readQuote(id, quoteId);
  if (!read) notFound();
  const { quote, company } = read;
  const { supabase } = await requireUser();
  const stored = readPositions(quote.positions);
  // Lu seulement après le contrôle d'accès ci-dessus (clé de service) : adresse d'envoi, sans le mot de passe.
  // Devis créés en même temps pour d'autres entreprises (mêmes plans, mêmes travaux).
  // Envoyé par e-mail ou par un lien de l'espace client : consultations, questions et preuve d'acceptation.
  const clientLink = quote.status === "done" && hasClientLink(quote);
  const [mail, { data: linkedRows }, libraryPrices, { data: messages }, { data: acceptance }, { data: signature }, pending] = await Promise.all([
    quote.status === "done" ? mailSettingsSummary(company.id) : null,
    quote.group_id
      ? supabase
          .from("quotes")
          .select(
            "id, company_id, number, status, positions, total, version, created_at, updated_at, sent_at, accepted_at, accepted_version, accepted_net, accepted_gross, outcome_amount, discount_kind, discount_value, cash_discount_percent, cash_discount_days, companies(name)",
          )
          .eq("group_id", quote.group_id)
          .neq("id", quote.id)
      : { data: null },
    quote.status === "done" ? libraryPricesOf(supabase, company.id, stored) : new Map<string, number>(),
    clientLink
      ? supabase
          .from("quote_messages")
          .select("id, kind, body, phone, created_at, quote_version")
          .eq("quote_id", quote.id)
          .order("created_at", { ascending: false })
          .limit(50)
      : { data: null },
    // Preuve de l'acceptation en cours seulement (la version acceptée) : rien pour un devis qui n'est pas accepté. Ses
    // options choisies désignent les lignes qui font le HT accepté.
    quote.status === "done" && quote.accepted_version !== null
      ? supabase
          .from("quote_acceptances")
          .select("accepted_at, accepted_name, consent_text, quote_version, signature_png, pdf_sha256, ip_hash, user_agent_hash, confirmation_sent_at, chosen_options")
          .eq("quote_id", quote.id)
          .eq("quote_version", quote.accepted_version)
          .maybeSingle()
      : { data: null },
    // Signature d'avance proposée à l'envoi : sans l'image, seulement de quoi savoir si elle est active.
    quote.status === "done"
      ? supabase.from("company_signatures").select("signer_name, presign_quotes").eq("company_id", company.id).maybeSingle()
      : { data: null },
    // E-mail du devis réservé, en route ou jamais confirmé (lu après le contrôle d'accès ci-dessus, clé de service).
    quote.status === "done" ? quoteSendPending(quote.id) : null,
  ]);
  const presignName =
    signature?.presign_quotes && company.signatory_name && signerMatches(signature.signer_name, company.signatory_name)
      ? company.signatory_name.replace(/\s+/g, " ").trim()
      : null;
  const activity: ClientActivityData | null = clientLink
    ? {
        channel: quote.sent_channel,
        sentAt: quote.sent_at,
        sentTo: quote.sent_to,
        viewCount: quote.view_count,
        firstViewedAt: quote.first_viewed_at,
        lastViewedAt: quote.last_viewed_at,
        pdfDownloadCount: quote.pdf_download_count,
        pdfDownloadedAt: quote.pdf_downloaded_at,
        viewsTracked: quote.views_tracked_since !== null,
        messages: messages ?? [],
        acceptance: acceptance ? { ...acceptance, chosen_options: readChosenOptions(acceptance.chosen_options) } : null,
      }
    : null;
  const linked = (linkedRows ?? [])
    .map((q) => ({
      ...q,
      name: q.companies?.name ?? "",
      failed: q.status === "error" || (q.status === "processing" && isStale(q.updated_at)),
      // Un devis accepté garde ses montants acceptés, comme sur sa fiche.
      total: q.status === "done" ? quoteAmounts(q).net : null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "fr-CH"));

  // Montants et lignes à l'écran : ceux de l'acceptation pour la version acceptée (jamais un recalcul à un centime près).
  const today = todayZurich();
  const chosen = new Set(isAcceptedVersion(quote) ? readChosenOptions(acceptance?.chosen_options).map((o) => o.index) : []);
  const amounts = quoteAmounts(quote, chosen);
  const detail = quoteDetail(quote, chosen);
  const displayed = displayPositions(quote, chosen);
  const optionCount = stored.filter((p) => p.option).length;
  const cells: CartoucheCell[] = [
    { label: "Devis n°", value: quote.number, kind: "objet" },
    {
      label: "Client",
      value: quote.client_name?.trim() ? clientLabel(quote) : quote.accepted_name?.trim() || "Non renseigné",
      kind: "objet",
    },
    { label: "État", value: stateLabel(quote, today), kind: "objet" },
    {
      label: "Total",
      value: <Montant value={amounts.net} tax="HT" size="cartouche" />,
      sub: (
        <>
          <Montant value={amounts.gross} tax="TTC" size="s" className="font-normal" />
          {amounts.source === "accepte" && chosen.size > 0
            ? `, avec ${chosen.size > 1 ? `${chosen.size} options` : "1 option"}`
            : amounts.source === "devis" && optionCount > 0 && ", sans option"}
        </>
      ),
    },
  ];
  // La coupe : une couche par groupe CFC (ou par poste), à partir de 2 couches comptées ; une géométrie par hauteur d'écran.
  const layers = coupeLayers({ positions: displayed, chosen, fallbackMaterial: materialFor(company.cfc_codes), maxLayers: 6 });
  const coupe = hasCoupe(layers)
    ? ([200, 320] as const).map((height) =>
        coupeGeometry(layers, { height, title: `Devis n° ${quote.number}`, total: amounts.source === "accepte" ? amounts.net : undefined }),
      )
    : null;
  // Éditeur : les totaux du devis de base (ses blocs disent « sans option »), et le TTC accepté pour la barre collée.
  const acceptedEditor =
    amounts.source === "accepte"
      ? {
          lineTotals: displayed.map((p) => p.total),
          net: detail.totals.net,
          vat: detail.totals.vat,
          gross: detail.totals.gross,
          acceptedGross: amounts.gross,
          chosen: chosen.size,
        }
      : null;

  // Origine de la fiche (`?depuis=`, Suivi ou accueil) : le retour y mène, et le projet et le chantier signé ouverts d'ici la
  // gardent ; sans origine, la liste des devis de l'entreprise.
  const depuis = typeof query.depuis === "string" ? query.depuis : null;
  const back = originHref(depuis) ?? { href: `/entreprises/${company.id}/devis`, label: "Devis sur plans" };

  const stale = quote.status === "processing" && isStale(quote.updated_at);
  const failed = quote.status === "error" || stale;
  const files = (Array.isArray(quote.files) ? quote.files : []) as unknown as PlanReport[];
  // Seul ce que l'éditeur affiche part au navigateur.
  const positions: EditorPosition[] = stored.map((p) => ({
    cfc: p.cfc,
    designation: p.designation,
    quantity: p.quantity,
    unit: p.unit,
    item_label: p.item_label,
    unit_price: p.unit_price,
    confidence: p.confidence,
    source: p.source ? sansRestesIA(p.source) || null : null,
    note: p.note ? sansRestesIA(p.note) || null : null,
    edited: p.edited === true,
    option: p.option === true,
    library_price: p.matched_item_id ? (libraryPrices.get(p.matched_item_id) ?? null) : null,
  }));
  const proposed = quoteEmail(quote, company, { ...detail.totals, options: optionCount }, { corrige: renvoiCorrige(quote, quote.sent_at !== null && quote.version !== quote.sent_version ? await derniersEnvois(supabase, quote.id) : null) });
  const SentIcon = quote.sent_channel === "lien" ? Link2 : quote.sent_channel === "main_propre" ? HandHelping : MailCheck;
  // « Gagné » noté dans le suivi sans signature en ligne : l'écran « Affaire gagnée » reste joignable depuis la fiche.
  const wonByHand = quote.outcome === "gagne" && quote.accepted_at === null;
  // Lieu des travaux : celui que verra le client (projet lié, sinon adresse localisée), ou l'adresse localisée qu'il ne voit pas.
  const shown = pickQuoteSite({ project: quote.projects, quote });
  const site: QuoteSiteRowData =
    shown?.source === "projet"
      ? { kind: "projet", lat: shown.lat, lon: shown.lon, label: shown.label }
      : quote.site_lat !== null && quote.site_lon !== null
        ? { kind: "adresse", lat: quote.site_lat, lon: quote.site_lon, label: quote.site_label ?? "", show: quote.show_site }
        : { kind: "aucun", hasAddress: Boolean(quote.client_address?.trim()) };

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader
        back={back}
        title={quote.title}
        description={
          <Meta>
            <MetaItem kind="reference">Devis n° {quote.number}</MetaItem>
            <MetaItem kind="person">{nomDuClient(quote.client_name) || null}</MetaItem>
            <MetaItem kind="date">Créé le {shortDate(quote.created_at)}</MetaItem>
            {/* Devis ouvert depuis la fiche d'un projet trouvé : retour vers le projet. */}
            <MetaItem icon={<LayoutList aria-hidden />} wrap>
              {quote.projects && (
                <>
                  Projet :{" "}
                  <Link href={keepOrigin(`/chantiers/${quote.projects.id}`, depuis)} className="font-medium text-accent hover:underline">
                    {displayHeading(quote.projects)}
                  </Link>
                </>
              )}
            </MetaItem>
          </Meta>
        }
        actions={
          quote.status === "done" && (
            <ButtonLink href={`/apercu/devis/${quote.id}`} icon={<Eye aria-hidden />}>
              Voir comme le client
            </ButtonLink>
          )
        }
      />

      {quote.status === "done" && (
        <div className="grid gap-4 xl:grid-cols-12 xl:items-start">
          {/* Cartouche et coupe côte à côte dès 1280 px seulement : plus étroite, la coupe n'a plus la place de ses cotes et de
              leurs libellés. Le total en chiffres de cote (« CHF 18'980.25 HT », 156 px) déborde d'une case de quatre colonnes
              sous 1280 px et d'une demi-largeur à 375 px : deux colonnes jusque-là, et au téléphone, l'état et le total sur
              toute la largeur (l'état « Lien de signature partagé le 1er nov. » ne tient pas non plus dans une demi-case). */}
          <CartoucheCells
            cells={cells}
            label="Le devis en bref"
            className={cn(
              "max-sm:[&>:nth-child(n+3)]:col-span-2 sm:max-xl:grid-cols-2",
              coupe ? "xl:col-span-6 xl:grid-cols-2" : "xl:col-span-12",
            )}
          />
          {coupe && (
            <div className="rounded-panel border border-line bg-surface p-4 lg:p-5 xl:col-span-6">
              <Coupe geometry={coupe[0]} variant="planche" className="lg:hidden" />
              <Coupe geometry={coupe[1]} variant="planche" className="max-lg:hidden" />
            </div>
          )}
        </div>
      )}

      {quote.status === "processing" && !stale && (
        <>
          <Notice icon={<Hourglass aria-hidden />}>
            Lecture des plans par l&apos;IA en cours. Comptez quelques minutes : vous pouvez quitter cette page, le devis s&apos;affichera ici dès
            qu&apos;il sera prêt.
          </Notice>
          <AutoRefresh />
        </>
      )}

      {failed && (
        <Notice tone="danger" icon={<CircleAlert aria-hidden />}>
          La lecture des plans a échoué : {stale ? "délai dépassé" : clause(quote.error ?? "erreur inconnue")}.{" "}
          {stale
            ? "Les plans seront effacés automatiquement ; supprimez ce devis pour les effacer tout de suite."
            : "Les plans n'ont pas été conservés."}{" "}
          Créez un nouveau devis en les déposant à nouveau.
        </Notice>
      )}

      {quote.status === "done" && (
        <>
          {pending && <EnvoiEnSuspens quoteId={quote.id} etat={pending.etat} recipient={pending.recipient} phrase={pending.phrase} gestes={pending.gestes} />}

          {(quote.sent_at || quote.send_error || wonByHand) && (
            <div className="space-y-3">
              {quote.send_error && (
                <Notice tone="danger" icon={<CircleAlert aria-hidden />}>
                  Le dernier envoi a échoué : {clause(quote.send_error)}.
                </Notice>
              )}
              {quote.accepted_at && (
                <Notice tone="success" icon={<CircleCheck aria-hidden />}>
                  Accepté en ligne par <span className="break-words">{quote.accepted_name}</span> le {longDate(quote.accepted_at)}
                  {quote.accepted_gross !== null && <>, CHF {formatAmount(Number(quote.accepted_gross))} TTC</>}
                  {activity?.acceptance && activity.acceptance.chosen_options.length > 0 && (
                    <>
                      {" "}
                      avec {activity.acceptance.chosen_options.length > 1 ? `${activity.acceptance.chosen_options.length} options` : "1 option"}
                    </>
                  )}
                  .
                  {quote.accepted_version !== quote.version && <> Modifié depuis l&apos;acceptation.</>}{" "}
                  <Link href={keepOrigin(`/gagne/devis/${quote.id}`, depuis)} className="font-medium text-accent hover:underline">
                    Voir le chantier signé
                  </Link>
                </Notice>
              )}
              {wonByHand && (
                <Notice tone="success" icon={<CircleCheck aria-hidden />}>
                  Noté gagné dans le suivi{quote.outcome_updated_at && <> le {longDate(quote.outcome_updated_at)}</>}.{" "}
                  <Link href={keepOrigin(`/gagne/devis/${quote.id}`, depuis)} className="font-medium text-accent hover:underline">
                    Voir l&apos;affaire gagnée
                  </Link>
                </Notice>
              )}
              {quote.sent_at && (
                <Notice icon={<SentIcon aria-hidden />}>
                  {quote.sent_channel === "lien" ? (
                    <>
                      Lien de signature partagé le {longDate(quote.sent_at)}.{" "}
                      {/* Signé par ce lien : il montre l'acceptation au client, il n'y a plus rien à partager. */}
                      {!isSignedOnline(quote) && <CopyShareLink quoteId={quote.id} />}
                    </>
                  ) : quote.sent_channel === "main_propre" ? (
                    <>Remis en main propre le {longDate(quote.sent_at)}.</>
                  ) : quote.sent_to ? (
                    <>
                      Envoyé le {longDate(quote.sent_at)} à <span className="break-all">{quote.sent_to}</span>.
                    </>
                  ) : (
                    <>Envoyé le {longDate(quote.sent_at)}.</>
                  )}{" "}
                  {quote.sent_version !== null && quote.version > quote.sent_version && (
                    <>Modifié depuis l&apos;envoi : renvoyez-le si le client doit avoir la dernière version. </>
                  )}
                  <Link href="/suivi" className="font-medium text-accent hover:underline">
                    Voir le suivi
                  </Link>
                </Notice>
              )}
            </div>
          )}

          {activity && <ClientActivity data={activity} />}

          <div className="space-y-3">
            <Notice tone="warning" icon={<TriangleAlert aria-hidden />}>
              Quantités lues sur les plans par l&apos;IA : vérifiez-les avant d&apos;envoyer le devis.
            </Notice>
            <details className="group rounded-row border border-line bg-surface">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-row px-4 py-2 font-medium text-fg hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
                Hypothèses de l&apos;IA
                <ChevronDown className="shrink-0 text-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
              </summary>
              <div className="space-y-4 border-t border-line px-4 py-4 text-small">
                {sansRestesIA(quote.remarks) && (
                  <section>
                    <p className="font-medium text-fg">Hypothèses et points à vérifier</p>
                    <p className="mt-1 whitespace-pre-line text-fg-2">{sansRestesIA(quote.remarks)}</p>
                  </section>
                )}
                <section>
                  <p className="font-medium text-fg">Travaux décrits</p>
                  <p className="mt-1 whitespace-pre-line text-fg-2">{quote.description}</p>
                </section>
                <section>
                  <p className="font-medium text-fg">Plans lus</p>
                  {files.length > 0 ? (
                    <ul className="mt-1 space-y-1 text-fg-2">
                      {files.map((f, i) => (
                        <li key={i} className="break-words">
                          {f.name}
                          {/* Plan récupéré auprès du SITN : la source est citée, comme l'exige son fair use. */}
                          {f.name === SITN_PLAN_NAME && <span className="text-muted">, © SITN</span>}
                          {f.note && <span className="text-muted"> ({clause(f.note)})</span>}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-muted">Aucun nom de plan conservé.</p>
                  )}
                </section>
              </div>
            </details>
          </div>

          <QuoteEditor
            quoteId={quote.id}
            companyName={company.name}
            version={quote.version}
            accepted={acceptedEditor}
            title={quote.title}
            clientName={quote.client_name}
            clientAddress={quote.client_address}
            clientEmail={quote.client_email}
            clientPhone={quote.client_phone}
            site={site}
            positions={positions}
            remise={remiseDuDevis(quote)}
            send={{
              companyId: company.id,
              from: mail?.smtp_user ?? null,
              subject: proposed.subject,
              body: proposed.body,
              sent: quote.sent_at !== null,
              sentVersion: quote.sent_version,
              emailed: quote.sent_channel === "email",
              lastTo: quote.sent_to,
              presignName,
              number: quote.number,
              pdfCompanyName: company.legal_name ?? company.name,
              lock: linkSendLock(quote),
              correction: avertissementCorrection(quote),
            }}
          />
        </>
      )}

      {linked.length > 0 && (
        <Panel title="Devis liés" description="Créés en même temps pour d'autres entreprises, avec les mêmes plans et les mêmes travaux." flush>
          <ul className={cn(listClass, "border-t border-line")}>
            {linked.map((q) => (
              <li key={q.id}>
                <Link href={lienDuDevis(q.id)} className={rowClass}>
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                      <p className="min-w-0 font-medium break-words text-fg">{q.name}</p>
                      {q.status === "processing" && !q.failed && <Badge dot>Lecture en cours</Badge>}
                      {q.failed && <Badge tone="danger">Échec</Badge>}
                      {q.accepted_at ? <Badge tone="success">Accepté</Badge> : q.sent_at && <Badge tone="success">Envoyé</Badge>}
                    </div>
                    <Meta className="mt-1">
                      <MetaItem kind="reference">N° {q.number}</MetaItem>
                    </Meta>
                  </div>
                  {q.total !== null && <Montant value={q.total} tax="HT" className="shrink-0 text-right text-fg" />}
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel
        title="Supprimer le devis"
        description="Le devis et ses postes sont effacés. Une confirmation vous est demandée."
        action={<DeleteQuoteButton quoteId={quote.id} title={quote.title} sent={quote.sent_at !== null} />}
        className="pb-5"
      />
    </div>
  );
}

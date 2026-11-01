import { CalendarClock, Check, ChevronRight, CircleCheck, Download, Globe, Mail, MailCheck, MapPin, MessageCircleQuestion, Phone, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { initials } from "@/components/ui/avatar";
import { cn } from "@/components/ui/cn";
import { Panel, panelLinkClass } from "@/components/ui/panel";
import { formatAmount, formatQuantity, round2 } from "@/estimates/numbers";
import { CFC_LABELS } from "@/lib/referentiels";
import { ambianceSrc } from "@/quotes/ambiance";
import type { AcceptCompany, AcceptPosition, AcceptView } from "@/quotes/accept";
import { VAT_RATE } from "@/quotes/positions";
import { AutoHideBar } from "./action-bar";
import { AmbianceImage } from "./ambiance-image";
import { AcceptLabel, LiveGross, MobileTotal } from "./options";
import { ScrollIntoViewOnHash } from "./scroll-into-view";

// Blocs de l'espace client du devis (page publique). Composants serveur : seule la photo d'ambiance est un composant client.

export type OpenView = Exclude<AcceptView, { state: "invalid" }>;

/** Largeur et marges de la page : 20 px au téléphone, 40 px sur ordinateur. */
export const containerClass = "mx-auto w-full max-w-[1120px] px-5 lg:px-10";

const longDay = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const longInstant = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Zurich" });

/** Date en mots pour le client : « 15 décembre 2026 » (jour AAAA-MM-JJ ou instant ISO). */
export function longDate(value: string) {
  return value.length === 10 ? longDay.format(new Date(`${value}T12:00:00Z`)) : longInstant.format(new Date(value));
}

function telHref(phone: string) {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

function websiteHref(website: string) {
  return /^https?:\/\//i.test(website) ? website : `https://${website}`;
}

function websiteLabel(website: string) {
  return website.replace(/^https?:\/\//i, "").replace(/\/$/, "");
}

function mailtoHref(email: string, subject: string, body?: string) {
  const params = [`subject=${encodeURIComponent(subject)}`, body ? `body=${encodeURIComponent(body)}` : null].filter(Boolean).join("&");
  return `mailto:${email}?${params}`;
}

/**
 * Groupe CFC d'un poste : le code connu le plus précis dont il dépend (« 214.1 » et « 214.6 » : 214 Charpente ;
 * « 281.6 » : Carrelage (sols)), sinon son code principal sans les décimales.
 */
function cfcGroup(cfc: string): { code: string; label: string | null } {
  let best: string | null = null;
  for (const code of Object.keys(CFC_LABELS)) {
    if ((cfc === code || cfc.startsWith(`${code}.`) || (cfc.startsWith(code) && !code.includes("."))) && (!best || code.length > best.length)) best = code;
  }
  return best ? { code: best, label: CFC_LABELS[best] } : { code: cfc.split(".")[0], label: null };
}

/** Dégradé « papier de plan » sous la photo : il reste seul si la photo manque. */
const HERO_FALLBACK: React.CSSProperties = {
  backgroundColor: "#16233d",
  backgroundImage:
    "linear-gradient(rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(160deg, #27406b 0%, #16233d 55%, #0f1113 100%)",
  backgroundSize: "28px 28px, 28px 28px, auto",
};

/** Logo de l'entreprise en data URL (logo privé, transmis dans la page). */
function logoSrc(company: AcceptCompany) {
  const logo = company.logo;
  return logo ? `data:image/${logo.format === "png" ? "png" : "jpeg"};base64,${logo.data.toString("base64")}` : null;
}

/**
 * En-tête visuel : photo du métier de l'entreprise (texte blanc sur un voile sombre, lisible dans les deux modes),
 * logo et nom de l'entreprise, titre de la page. Le bas reste libre pour le cartouche qui le chevauche. Plus bas au
 * téléphone : le total TTC du cartouche reste au-dessus de la barre d'actions dès le premier écran.
 */
export function Hero({ company, title, subtitle }: { company: AcceptCompany; title: string; subtitle?: React.ReactNode }) {
  const logo = logoSrc(company);
  return (
    <header className="relative isolate overflow-hidden" style={HERO_FALLBACK}>
      <AmbianceImage src={ambianceSrc(company.ambiance)} />
      <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-black/15" />
      {/* Second voile en haut : le nom de l'entreprise reste lisible sur un ciel ou un plafond clair. */}
      <div aria-hidden className="absolute inset-x-0 top-0 h-44 bg-gradient-to-b from-black/70 via-black/25 to-transparent lg:h-56" />
      <div className={cn(containerClass, "relative lg:grid lg:grid-cols-12 lg:gap-10")}>
        <div className="flex min-h-[240px] flex-col justify-between gap-6 pt-5 pb-16 sm:min-h-[300px] sm:gap-8 lg:col-span-8 lg:min-h-[420px] lg:pt-8 lg:pb-14">
          {/* Place réservée à la mention « Image d'illustration » en haut à droite dès 640 px ; au téléphone, elle passe en bas. */}
          <div className="flex min-w-0 items-center gap-3 sm:pr-28">
            {logo && (
              // Fond blanc dans les deux modes : le logo est vu comme sur le devis imprimé.
              <span className="inline-flex shrink-0 rounded-row bg-white p-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- logo privé, transmis dans la page */}
                <img src={logo} alt="" className="block h-auto max-h-10 w-auto max-w-[88px] object-contain sm:max-w-[120px]" />
              </span>
            )}
            <p className="min-w-0 font-display text-section break-words text-white">{company.name}</p>
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-[28px] leading-[32px] break-words text-white lg:text-[42px] lg:leading-[46px]">{title}</h1>
            {subtitle && <div className="mt-2 text-body text-white/85">{subtitle}</div>}
          </div>
        </div>
      </div>
    </header>
  );
}

function ValidityLine({ daysLeft }: { daysLeft: number }) {
  const text = daysLeft <= 0 ? "Dernier jour aujourd'hui" : daysLeft === 1 ? "Encore 1 jour" : `Encore ${daysLeft} jours`;
  return <span className={cn("block text-small", daysLeft <= 7 ? "font-medium text-warning" : "text-muted")}>{text}</span>;
}

/**
 * Cartouche du devis, comme celui d'un plan : numéro, date, validité et total TTC dans des cases à filets.
 * Au téléphone il chevauche l'en-tête ; sur ordinateur il ouvre la colonne latérale collée.
 */
export function Cartouche({ view, token }: { view: OpenView; token: string }) {
  const missing = view.detail?.totals.missing ?? 0;
  return (
    <section aria-label="Résumé du devis" className="overflow-hidden rounded-panel border border-line-strong bg-surface">
      <dl className="grid grid-cols-2">
        <div className="min-w-0 border-r border-line px-5 py-3.5">
          <dt className="text-small text-muted">Devis n°</dt>
          <dd className="mt-0.5 font-medium break-words text-fg tabular-nums">{view.number}</dd>
        </div>
        <div className="min-w-0 px-5 py-3.5">
          <dt className="text-small text-muted">Établi le</dt>
          <dd className="mt-0.5 font-medium text-fg tabular-nums">{view.sentAt ? longDate(view.sentAt) : "–"}</dd>
        </div>
        <div className="col-span-2 border-t border-line px-5 py-3.5">
          {view.state === "accepted" && view.acceptedAt ? (
            <>
              <dt className="text-small text-muted">Accepté le</dt>
              <dd className="mt-0.5 font-medium text-fg tabular-nums">
                {longDate(view.acceptedAt)}
                {view.acceptedName && <span className="block text-small font-normal text-success">par {view.acceptedName}</span>}
              </dd>
            </>
          ) : view.validUntil ? (
            <>
              <dt className="text-small text-muted">Valable jusqu&apos;au</dt>
              <dd className="mt-0.5 font-medium text-fg tabular-nums">
                {longDate(view.validUntil)}
                {view.state === "expired" ? (
                  <span className="block text-small font-medium text-danger">Délai de validité dépassé</span>
                ) : (
                  view.daysLeft !== null && <ValidityLine daysLeft={view.daysLeft} />
                )}
              </dd>
            </>
          ) : null}
        </div>
        <div className="col-span-2 border-t border-line bg-surface-2 px-5 pt-3.5 pb-4">
          <dt className="text-small text-muted">Total TTC</dt>
          {/* Devis ouvert avec des options : le total suit les options cochées par le client. */}
          <LiveGross fallback={view.gross} />
          {view.chosenOptions.length > 0 && (
            <dd className="mt-1 text-small text-success">
              Avec {view.chosenOptions.length === 1 ? "1 option retenue" : `${view.chosenOptions.length} options retenues`}
            </dd>
          )}
          {missing > 0 && (
            <dd className="mt-1 text-small text-warning">
              Sans {missing === 1 ? "le poste" : `les ${missing} postes`} au prix à confirmer
            </dd>
          )}
        </div>
      </dl>
      {view.pdf && (
        <a href={`/devis/accepter/${token}/pdf`} className="flex min-h-12 items-center gap-2 border-t border-line px-5 text-small font-medium text-accent hover:bg-surface-2">
          <Download aria-hidden className="size-4" />
          Télécharger le devis (PDF)
        </a>
      )}
    </section>
  );
}

/** Lien vers le bloc « Demander une nouvelle version » d'un devis échu (le bouton qui crée la demande y est). */
function NewVersionAnchor({ className }: { className?: string }) {
  return (
    <a href="#nouvelle-version" className={buttonClass({ variant: "primary", className })}>
      <RotateCcw aria-hidden />
      Demander une nouvelle version
    </a>
  );
}

/** Actions de la colonne latérale (ordinateur) ; au téléphone, la barre du bas les remplace. */
export function SideActions({ view }: { view: OpenView }) {
  if (view.state === "accepted") return null;
  return (
    <div className="mt-4 hidden flex-col gap-2 lg:flex">
      {view.state === "open" ? (
        <>
          <a href="#accepter" className={buttonClass({ variant: "primary", className: "h-12 w-full text-body" })}>
            <AcceptLabel />
          </a>
          <a href="#question" className={buttonClass({ className: "w-full" })}>
            <MessageCircleQuestion aria-hidden />
            Poser une question
          </a>
        </>
      ) : (
        <NewVersionAnchor className="h-12 w-full" />
      )}
    </div>
  );
}

/**
 * Barre collée en bas de l'écran au téléphone : l'action principale reste à portée de pouce. Elle se retire quand son bloc
 * (signature ou nouvelle version) est à l'écran. La marge de défilement de la page garde l'élément qui reçoit le focus au
 * clavier au-dessus d'elle.
 */
export function MobileActionBar({ view }: { view: OpenView }) {
  if (view.state === "accepted") return null;
  return (
    <AutoHideBar
      targetId={view.state === "open" ? "accepter" : "nouvelle-version"}
      className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/90 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur max-lg:[html:has(&)]:scroll-pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:hidden"
    >
      {view.state === "open" && <MobileTotal />}
      {view.state === "open" ? (
        <div className="mx-auto grid max-w-[560px] grid-cols-2 gap-2">
          <a href="#question" className={buttonClass({ className: "h-11 w-full px-3" })}>
            Poser une question
          </a>
          <a href="#accepter" className={buttonClass({ variant: "primary", className: "h-11 w-full px-3" })}>
            Accepter le devis
          </a>
        </div>
      ) : (
        <div className="mx-auto max-w-[560px]">
          <NewVersionAnchor className="h-11 w-full" />
        </div>
      )}
    </AutoHideBar>
  );
}

/** « Votre interlocuteur » : la personne qui signe les devis (à défaut le contact de la fiche) et les moyens de la joindre. */
export function ContactSection({ company, number, title = "Votre interlocuteur" }: { company: AcceptCompany; number: string | null; title?: string }) {
  const person = company.contactName;
  const subject = number ? `Devis n° ${number}` : "Votre devis";
  const addressLines = company.address?.split(/\r?\n|,\s*(?=\d{4}\b)/).map((l) => l.trim()).filter(Boolean) ?? [];
  return (
    <Panel id="interlocuteur" title={title}>
      <div className="flex min-w-0 items-center gap-3.5">
        <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-full bg-accent-soft font-semibold text-accent select-none">
          {initials(person ?? company.name)}
        </span>
        <div className="min-w-0">
          <p className="font-medium break-words text-fg">{person ?? company.name}</p>
          <p className="text-small break-words text-muted">{[company.contactRole, person ? company.name : null].filter(Boolean).join(", ")}</p>
        </div>
      </div>
      {(company.phone || company.email) && (
        <p className="mt-4 text-body text-fg-2">
          Une question sur ce devis, un point à préciser ? {person ? `${person} vous répond` : `${company.name} vous répond`} directement.
        </p>
      )}
      {(company.phone || company.email || company.website) && (
        <div className="mt-4 flex flex-wrap gap-2">
          {company.phone && (
            <a href={telHref(company.phone)} aria-label={`Appeler le ${company.phone}`} className={buttonClass({ className: "min-w-0" })}>
              <Phone aria-hidden />
              <span className="lg:hidden">Appeler</span>
              <span className="hidden tabular-nums lg:inline">{company.phone}</span>
            </a>
          )}
          {company.email && (
            <a href={mailtoHref(company.email, subject)} aria-label={`Écrire à ${company.email}`} className={buttonClass({ className: "max-w-full min-w-0" })}>
              <Mail aria-hidden />
              <span className="lg:hidden">Écrire</span>
              <span className="hidden truncate lg:inline">{company.email}</span>
            </a>
          )}
          {company.website && (
            <a href={websiteHref(company.website)} target="_blank" rel="noopener noreferrer" className={buttonClass({ variant: "ghost", className: "max-w-full min-w-0" })}>
              <Globe aria-hidden />
              <span className="truncate">{websiteLabel(company.website)}</span>
            </a>
          )}
        </div>
      )}
      {addressLines.length > 0 && (
        <address className="mt-4 flex gap-2 text-small text-muted not-italic">
          <MapPin aria-hidden className="mt-px size-4" />
          <span className="min-w-0 break-words">
            {addressLines.map((line, i) => (
              <span key={i} className="block">
                {line}
              </span>
            ))}
          </span>
        </address>
      )}
    </Panel>
  );
}

/**
 * Remerciement après la signature, avec les prochaines étapes : seulement ce qui est vrai (confirmation envoyée ou non,
 * PDF disponible ou non). Ancre « merci » : la page rechargée après la signature s'y ouvre.
 */
export function ThankYouSection({ view, token }: { view: OpenView; token: string }) {
  const { company } = view;
  const steps: { icon: React.ReactNode; title: string; text: React.ReactNode }[] = [
    {
      icon: <CircleCheck aria-hidden />,
      title: "Devis signé et transmis",
      text: (
        <>
          Devis signé
          {view.chosenOptions.length > 0 && `, avec ${view.chosenOptions.length === 1 ? "1 option" : `${view.chosenOptions.length} options`},`}
          {view.acceptedName ? ` par ${view.acceptedName}` : ""}
          {view.acceptedAt ? ` le ${longDate(view.acceptedAt)}` : ""} ; {company.name} est prévenue.
        </>
      ),
    },
  ];
  if (view.confirmationSent) {
    steps.push({
      icon: <MailCheck aria-hidden />,
      title: "Confirmation par e-mail",
      // Le PDF n'est joint à la confirmation que s'il avait été gardé à l'envoi : le même que celui de cette page.
      text: view.pdf ? "Vous avez reçu un e-mail de confirmation avec le devis accepté en PDF." : "Vous avez reçu un e-mail de confirmation.",
    });
  }
  steps.push({
    icon: <CalendarClock aria-hidden />,
    title: "Planification des travaux",
    text: `${company.name} vous contactera pour planifier les travaux${company.contactName ? ` (${company.contactName})` : ""}.`,
  });
  return (
    <Panel id="merci">
      <ScrollIntoViewOnHash hash="merci" />
      <div className="flex items-start gap-3.5">
        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-success-soft text-success [&_.lucide]:size-6">
          <CircleCheck />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-page-sm text-fg">Merci pour votre confiance</h2>
          <p className="mt-1 text-body text-fg-2">Votre acceptation du devis n° {view.number} est bien enregistrée.</p>
        </div>
      </div>
      <h3 className="mt-6 font-display text-body font-semibold text-fg">Prochaines étapes</h3>
      <ol className="mt-3 space-y-4">
        {steps.map((step, i) => (
          <li key={step.title} className="flex gap-3">
            <span
              aria-hidden
              className={cn(
                "grid size-8 shrink-0 place-items-center rounded-full [&_.lucide]:size-4",
                i === 0 ? "bg-success text-on-solid" : "bg-surface-2 text-fg-2 ring-1 ring-line ring-inset",
              )}
            >
              {step.icon}
            </span>
            <div className="min-w-0 pt-1">
              <p className="font-medium text-fg">{step.title}</p>
              <p className="text-small text-fg-2">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>
      {view.pdf && (
        <a href={`/devis/accepter/${token}/pdf`} className={buttonClass({ className: "mt-6 w-full sm:w-auto" })}>
          <Download aria-hidden />
          Télécharger le devis accepté (PDF)
        </a>
      )}
    </Panel>
  );
}

type Group = { cfc: string | null; label: string; positions: AcceptPosition[]; subtotal: number; missing: number };

/** Postes regroupés par code CFC principal, dans l'ordre de première apparition. */
function groupPositions(positions: AcceptPosition[]): Group[] {
  const groups = new Map<string, Group>();
  for (const p of positions) {
    const code = p.cfc?.trim() || null;
    const cfc = code ? cfcGroup(code) : null;
    const key = cfc?.code ?? "";
    let group = groups.get(key);
    if (!group) {
      group = { cfc: cfc?.code ?? null, label: cfc ? (cfc.label ?? `CFC ${cfc.code}`) : "Autres travaux", positions: [], subtotal: 0, missing: 0 };
      groups.set(key, group);
    }
    group.positions.push(p);
    group.subtotal = round2(group.subtotal + (p.total ?? 0));
    if (p.unit_price === null) group.missing += 1;
  }
  return [...groups.values()];
}

function PositionRow({ position }: { position: AcceptPosition }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 px-5 py-3 lg:pr-6 lg:pl-[3.25rem]">
      <p className="text-body break-words text-fg">{position.designation}</p>
      <p className="text-right font-medium whitespace-nowrap text-fg tabular-nums">
        {position.total !== null && position.unit_price !== null ? formatAmount(position.total) : <Badge tone="warning">Prix à confirmer</Badge>}
      </p>
      <p className="col-span-2 text-small text-muted tabular-nums">
        {formatQuantity(position.quantity)}
        {position.unit ? ` ${position.unit}` : ""}
        {position.unit_price !== null && ` × CHF ${formatAmount(position.unit_price)}`}
      </p>
    </li>
  );
}

/** « Détail des travaux » : groupes CFC dépliables, sous-totaux, totaux et conditions de paiement. */
export function DetailSection({ view, token }: { view: OpenView; token: string }) {
  const pdfLink = view.pdf && (
    <a href={`/devis/accepter/${token}/pdf`} className={panelLinkClass}>
      <Download aria-hidden className="size-4" />
      PDF
    </a>
  );
  if (!view.detail) {
    return (
      <Panel id="detail" title="Détail des travaux" action={pdfLink}>
        <p className="text-body text-fg-2">Le détail du devis accepté figure dans le PDF.</p>
      </Panel>
    );
  }
  const { totals } = view.detail;
  // Les options ont leur propre bloc : le détail et ses totaux sont ceux du devis de base.
  const positions = view.detail.positions.filter((p) => !p.option);
  const hasOptions = positions.length < view.detail.positions.length;
  const groups = groupPositions(positions);
  // Peu de postes : tout est déplié ; sinon le client ouvre les groupes qui l'intéressent.
  const openAll = groups.length === 1 || positions.length <= 8;
  return (
    <Panel
      id="detail"
      title="Détail des travaux"
      description={`${positions.length} ${positions.length === 1 ? "poste" : "postes"}, montants en CHF hors TVA`}
      action={pdfLink}
      flush
    >
      <div className="border-t border-line">
        {groups.map((group, i) => (
          <details key={group.cfc ?? `autres-${i}`} open={openAll} className="group border-b border-line last:border-b-0">
            <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3.5 transition-colors hover:bg-surface-2 lg:px-6 [&::-webkit-details-marker]:hidden">
              <ChevronRight aria-hidden className="size-4 text-muted transition-transform group-open:rotate-90 motion-reduce:transition-none" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium break-words text-fg">{group.label}</span>
                <span className="block text-small text-muted tabular-nums">
                  {group.cfc && group.label !== `CFC ${group.cfc}` ? `CFC ${group.cfc}, ` : ""}
                  {group.positions.length} {group.positions.length === 1 ? "poste" : "postes"}
                  {group.missing > 0 && `, ${group.missing} à confirmer`}
                </span>
              </span>
              {group.missing === group.positions.length ? (
                <Badge tone="warning">Prix à confirmer</Badge>
              ) : (
                <span className="text-right whitespace-nowrap tabular-nums">
                  <span className="block font-medium text-fg">{formatAmount(group.subtotal)}</span>
                  {group.missing > 0 && <span className="block text-small text-warning">+ à confirmer</span>}
                </span>
              )}
            </summary>
            <ul className="divide-y divide-line border-t border-line bg-surface-2/60">
              {group.positions.map((p, j) => (
                <PositionRow key={j} position={p} />
              ))}
            </ul>
          </details>
        ))}
      </div>
      <dl className="space-y-1.5 border-t border-line px-5 pt-4 pb-3 lg:px-6">
        <div className="flex items-baseline justify-between gap-4 text-fg-2">
          <dt>Total hors TVA</dt>
          <dd className="tabular-nums">{formatAmount(totals.net)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 text-fg-2">
          <dt>TVA {(VAT_RATE * 100).toFixed(1)} %</dt>
          <dd className="tabular-nums">{formatAmount(totals.vat)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 border-t border-line pt-2.5">
          <dt className="font-display text-section text-fg">{hasOptions ? "Total TTC sans option" : "Total TTC"}</dt>
          <dd className="font-display text-section whitespace-nowrap text-fg tabular-nums">CHF {formatAmount(totals.gross)}</dd>
        </div>
      </dl>
      {totals.missing > 0 && (
        <p className="px-5 pb-2 text-small text-warning lg:px-6">
          Total sans {totals.missing === 1 ? "le poste" : `les ${totals.missing} postes`} au prix à confirmer.
        </p>
      )}
      {view.paymentTerms && (
        <p className="px-5 pt-1 pb-3 text-small text-fg-2 lg:px-6">
          <span className="text-muted">Conditions de paiement : </span>
          {view.paymentTerms}
        </p>
      )}
    </Panel>
  );
}

/** Options cochées par le client en signant (devis accepté) : ce qu'il a ajouté au devis de base. */
export function ChosenOptionsSection({ view }: { view: OpenView }) {
  if (view.chosenOptions.length === 0) return null;
  return (
    <Panel id="options" title="Options retenues" description="Choisies au moment de signer, en plus du devis de base. Montants en CHF hors TVA." flush>
      <ul className="divide-y divide-line border-t border-line">
        {view.chosenOptions.map((o) => (
          <li key={o.index} className="flex items-start gap-3 px-5 py-3 lg:px-6">
            <span aria-hidden className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-success text-on-solid [&_.lucide]:size-3 [&_.lucide]:stroke-[3]">
              <Check />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block break-words text-fg">{o.designation}</span>
              <span className="block text-small text-muted tabular-nums">
                {formatQuantity(o.quantity)}
                {o.unit ? ` ${o.unit}` : ""}
                {o.unit_price !== null && ` × CHF ${formatAmount(o.unit_price)}`}
              </span>
            </span>
            <span className="shrink-0 font-medium whitespace-nowrap text-fg tabular-nums">{o.total !== null ? `+ ${formatAmount(o.total)}` : ""}</span>
          </li>
        ))}
      </ul>
      <div className="flex items-baseline justify-between gap-4 border-t border-line px-5 py-3.5 lg:px-6">
        <span className="font-display text-section text-fg">Total accepté TTC</span>
        <span className="font-display text-section whitespace-nowrap text-fg tabular-nums">CHF {formatAmount(view.gross)}</span>
      </div>
    </Panel>
  );
}

/** « L'entreprise » : seulement les champs remplis de sa fiche ; rien si la fiche est vide. */
export function CompanySection({ company }: { company: AcceptCompany }) {
  const facts: [string, string][] = [];
  if (company.foundedYear) facts.push(["Fondée en", String(company.foundedYear)]);
  if (company.employees) facts.push(["Collaborateurs", String(company.employees)]);
  if (company.certifications) facts.push(["Certifications", company.certifications]);
  if (company.insurance) facts.push(["Assurance RC", company.insurance]);
  if (company.uid) facts.push(["N° IDE", company.uid]);
  const references = company.references?.split(/\r?\n/).map((l) => l.replace(/^[\s\-–•*]+/, "").trim()).filter(Boolean) ?? [];
  if (!company.presentation && facts.length === 0 && references.length === 0) return null;
  return (
    <Panel id="entreprise" title="L'entreprise" description={company.name}>
      <div className="space-y-5">
        {company.presentation && <p className="max-w-[65ch] text-body whitespace-pre-line text-fg-2">{company.presentation}</p>}
        {facts.length > 0 && (
          <dl className="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)] gap-x-4 gap-y-2">
            {facts.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted">{label}</dt>
                <dd className="break-words whitespace-pre-line text-fg tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {references.length > 0 && (
          <div>
            <h3 className="font-display text-body font-semibold text-fg">Références</h3>
            <ul className="mt-2 space-y-1.5">
              {references.map((ref, i) => (
                <li key={i} className="flex gap-2.5 text-fg-2">
                  <span aria-hidden className="mt-[9px] size-1.5 shrink-0 rounded-full bg-faint" />
                  <span className="min-w-0 break-words">{ref}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  );
}

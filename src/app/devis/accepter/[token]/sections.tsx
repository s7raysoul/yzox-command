import { CalendarClock, Check, ChevronRight, CircleCheck, Download, Globe, Mail, MailCheck, MapPin, MessageCircleQuestion, Phone, RotateCcw } from "lucide-react";
import { MATERIAL_PATTERNS, type Material } from "@/brand/material";
import { Badge } from "./vitrine-kit";
import { buttonClass } from "@/components/ui/button";
import { initials } from "@/components/ui/avatar";
import { cn } from "@/components/ui/cn";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel, panelLinkClass } from "@/components/ui/panel";
import { Sceau } from "@/components/ui/sceau";
import { SiteThumb } from "@/components/ui/site-thumb";
import { formatAmount, formatQuantity, round2 } from "@/estimates/numbers";
import { uniteDuClient } from "@/quotes/ecriture";
import { ligneEscompte, ligneRabaisOptions, lignesDesTotaux, montantEcrit } from "@/quotes/lignes-totaux";
import { ambianceSrc } from "@/quotes/ambiance";
import type { AcceptCompany, AcceptPosition, OpenAcceptView } from "@/quotes/accept";
import { cfcGroup } from "@/quotes/cfc-group";
import type { QuoteSite } from "@/quotes/site";
import { AutoHideBar } from "./action-bar";
import { AmbianceImage } from "./ambiance-image";
import { AcceptLabel, LiveGross, MobileTotal } from "./options";
import { ScrollIntoViewOnHash } from "./scroll-into-view";

// Blocs de l'espace client du devis (page publique et aperçu de l'équipe). Composants serveur : seule la photo
// d'ambiance est un composant client.

export type OpenView = OpenAcceptView;

/** Largeur et marges de la page : 20 px au téléphone, 40 px sur ordinateur. */
export const containerClass = "mx-auto w-full max-w-[1120px] px-5 lg:px-10";

const longDay = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const longInstant = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Zurich" });

/** Date en mots pour le client : « 1er novembre 2026 », « 15 décembre 2026 » (jour AAAA-MM-JJ ou instant ISO). */
export function longDate(value: string) {
  const format = value.length === 10 ? longDay : longInstant;
  return format
    .formatToParts(value.length === 10 ? new Date(`${value}T12:00:00Z`) : new Date(value))
    .map((part) => (part.type === "day" && part.value === "1" ? "1er" : part.value))
    .join("");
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

/** Logo de l'entreprise en data URL (logo privé, transmis dans la page). */
function logoSrc(company: AcceptCompany) {
  const logo = company.logo;
  return logo ? `data:image/${logo.format === "png" ? "png" : "jpeg"};base64,${logo.data.toString("base64")}` : null;
}

/**
 * En-tête de l'entreprise. Avec un logo : le logo seul, assez grand pour se lire (48 px de haut au plus au téléphone, 56 px
 * sur ordinateur, 180 / 240 px de large au plus, proportions gardées), sur sa plaque blanche (vu comme sur le devis imprimé,
 * dans les deux modes) ; il porte déjà le nom, qui n'est pas répété (il reste lu, en texte de remplacement). Sans logo : le
 * sceau et le nom. Sur ordinateur, le numéro du devis à droite. Jamais le nom de l'application.
 */
export function EnTete({ company, number }: { company: AcceptCompany; number?: string | null }) {
  const logo = logoSrc(company);
  return (
    <header className="border-b border-line bg-surface">
      <div className={cn(containerClass, "flex min-h-16 items-center justify-between gap-4 py-2")}>
        <div className="flex min-w-0 items-center gap-3">
          {logo ? (
            <span className="inline-flex min-w-0 shrink rounded-row bg-white p-1.5 lg:p-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- logo privé, transmis dans la page */}
              <img src={logo} alt={company.name} className="block h-auto max-h-12 w-auto max-w-[180px] object-contain lg:max-h-14 lg:max-w-[240px]" />
            </span>
          ) : (
            <>
              <Sceau letters={company.mark} material={company.material} size={40} />
              <p className="min-w-0 font-display text-section break-words text-fg">{company.name}</p>
            </>
          )}
        </div>
        {number && <p className="hidden shrink-0 text-small text-muted tabular-nums lg:block">Devis n° {number}</p>}
      </div>
    </header>
  );
}

/** Titre de la page et, dessous, à qui le devis s'adresse. */
export function TitleBlock({ title, subtitle }: { title: string; subtitle?: string | null }) {
  return (
    <div className="pb-4 lg:pb-8">
      <h1 className="font-display text-[28px] leading-[32px] break-words text-fg lg:text-[42px] lg:leading-[46px]">{title}</h1>
      {subtitle && <p className="mt-0.5 text-body break-words text-muted lg:mt-1.5">{subtitle}</p>}
    </div>
  );
}

// Hachure de la matière en masque, comme Matiere : elle prend la couleur du texte du bloc.
function hatchMask(material: Material): React.CSSProperties | null {
  if (material === "generique") return null;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='8' height='8' viewBox='0 0 8 8'>${MATERIAL_PATTERNS[material]}</svg>`;
  const mask = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  return { maskImage: mask, WebkitMaskImage: mask, maskSize: "8px 8px", WebkitMaskSize: "8px 8px", maskRepeat: "repeat", WebkitMaskRepeat: "repeat" };
}

/** Pleine largeur au téléphone ; dans la colonne de 8 sur ordinateur, avec un filet. */
const COVER_FRAME = "relative -mx-5 h-[220px] overflow-hidden bg-surface-2 sm:h-[280px] lg:mx-0 lg:h-[360px] lg:rounded-panel lg:border lg:border-line";

/**
 * Couverture du devis, sans voile, dégradé ni texte posé sur l'image : la vraie vue aérienne du lieu des travaux s'il est
 * connu ; sinon la photo d'ambiance du métier (mentionnée comme illustration), posée sur une bande hachurée de la matière
 * avec le sceau, qui reste seule pendant le chargement ou si la photo manque.
 */
export function Couverture({ company, site }: { company: AcceptCompany; site: QuoteSite | null }) {
  if (site) {
    return (
      <figure className="min-w-0">
        <SiteThumb lat={site.lat} lon={site.lon} label={site.label} zoom={18} className={COVER_FRAME} />
        {site.label && (
          <figcaption className="mt-1 lg:mt-2">
            <Meta>
              <MetaItem kind="place" wrap>
                Lieu des travaux : {site.label}
              </MetaItem>
            </Meta>
          </figcaption>
        )}
      </figure>
    );
  }
  const hatch = hatchMask(company.material);
  return (
    <div className={COVER_FRAME}>
      <div className="absolute inset-0 grid place-items-center">
        {hatch && <span aria-hidden className="absolute inset-0 bg-current text-line-strong" style={hatch} />}
        <Sceau letters={company.mark} material={company.material} size={96} className="relative" />
      </div>
      <AmbianceImage src={ambianceSrc(company.ambiance)} />
    </div>
  );
}

function ValidityLine({ daysLeft }: { daysLeft: number }) {
  const text = daysLeft <= 0 ? "Dernier jour aujourd'hui" : daysLeft === 1 ? "Encore 1 jour" : `Encore ${daysLeft} jours`;
  return <span className={cn("block text-small", daysLeft <= 7 ? "font-medium text-warning" : "text-muted")}>{text}</span>;
}

// Cases du cartouche, plus serrées au téléphone : le total TTC reste au-dessus de la barre d'actions dès le premier écran.
const CELL = "px-4 py-3 lg:px-5 lg:py-3.5";

/**
 * Cartouche du devis, comme celui d'un plan : numéro, date, validité et total TTC dans des cases à filets.
 * Au téléphone il suit la couverture ; sur ordinateur il ouvre la colonne latérale collée.
 */
export function Cartouche({ view, pdfHref }: { view: OpenView; pdfHref: string | null }) {
  const missing = view.detail?.totals.missing ?? 0;
  return (
    <section aria-label="Résumé du devis" className="overflow-hidden rounded-panel border border-line-strong bg-surface">
      {/* Case de la date plus large que celle du numéro : « 1er novembre 2026 » tient sur une ligne. */}
      <dl className="grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className={cn(CELL, "min-w-0 border-r border-line")}>
          <dt className="text-small text-muted">Devis n°</dt>
          <dd className="mt-0.5 font-medium break-words text-fg tabular-nums">{view.number}</dd>
        </div>
        <div className={cn(CELL, "min-w-0")}>
          <dt className="text-small text-muted">Établi le</dt>
          <dd className="mt-0.5 font-medium text-fg tabular-nums">{view.sentAt ? longDate(view.sentAt) : "–"}</dd>
        </div>
        <div className={cn(CELL, "col-span-2 border-t border-line")}>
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
              {/* Jours restants à droite de la date (dessous si la place manque) : une ligne de moins au téléphone. */}
              <dd className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-3 font-medium text-fg tabular-nums">
                <span>{longDate(view.validUntil)}</span>
                {view.state === "expired" ? (
                  <span className="block text-small font-medium text-danger">Délai de validité dépassé</span>
                ) : (
                  view.daysLeft !== null && <ValidityLine daysLeft={view.daysLeft} />
                )}
              </dd>
            </>
          ) : null}
        </div>
        <div className="col-span-2 border-t border-line bg-surface-2 px-4 pt-3 pb-3.5 lg:px-5 lg:pt-3.5 lg:pb-4">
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
      {view.pdf && pdfHref && (
        <a href={pdfHref} className="flex min-h-12 items-center gap-2 border-t border-line px-4 text-small font-medium text-accent hover:bg-surface-2 lg:px-5">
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
export function ThankYouSection({ view, pdfHref }: { view: OpenView; pdfHref: string | null }) {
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
      {view.pdf && pdfHref && (
        <a href={pdfHref} className={buttonClass({ className: "mt-6 w-full sm:w-auto" })}>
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
        {position.unit ? ` ${uniteDuClient(position.unit)}` : ""}
        {position.unit_price !== null && ` × CHF ${formatAmount(position.unit_price)}`}
      </p>
    </li>
  );
}

/** « Détail des travaux » : groupes CFC dépliables, sous-totaux, totaux et conditions de paiement. */
export function DetailSection({ view, pdfHref }: { view: OpenView; pdfHref: string | null }) {
  const pdfLink = view.pdf && pdfHref && (
    <a href={pdfHref} className={panelLinkClass}>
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
      {/* Introduction propre au devis (deuxième vague), au-dessus des postes ; sans elle, rien. */}
      {view.intro && <p className="border-t border-line px-5 py-3.5 text-body whitespace-pre-line text-fg-2 lg:px-6">{view.intro}</p>}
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
        {/* « Total des travaux » et le rabais seulement s'il y en a un (lignesDesTotaux, les mêmes lignes que le PDF). */}
        {lignesDesTotaux(totals, view.remise).map((l) => (
          <div key={l.libelle} className="flex items-baseline justify-between gap-4 text-fg-2">
            <dt>{l.libelle}</dt>
            <dd className="tabular-nums">{montantEcrit(l.montant)}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-4 border-t border-line pt-2.5">
          <dt className="font-display text-section text-fg">{hasOptions ? "Total TTC sans option" : "Total TTC"}</dt>
          <dd className="font-display text-section whitespace-nowrap text-fg tabular-nums">CHF {formatAmount(totals.gross)}</dd>
        </div>
      </dl>
      {ligneEscompte(totals) && <p className="px-5 pb-2 text-small text-fg-2 tabular-nums lg:px-6">{ligneEscompte(totals)}</p>}
      {/* Rabais en pour cent et options : il vaut aussi pour les options choisies (accord du patron, 17.11.2026). */}
      {ligneRabaisOptions(view.remise, view.detail.positions.length - positions.length) && (
        <p className="px-5 pb-2 text-small text-fg-2 lg:px-6">{ligneRabaisOptions(view.remise, view.detail.positions.length - positions.length)}</p>
      )}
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
      {view.terms && <p className="px-5 pt-1 pb-3 text-small whitespace-pre-line text-fg-2 lg:px-6">{view.terms}</p>}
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

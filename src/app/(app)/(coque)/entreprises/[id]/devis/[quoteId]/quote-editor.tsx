"use client";

import { BookPlus, BookUp, Copy, Download, Plus, Send, Sparkles, Trash2, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useId, useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Bande } from "@/components/ui/bande";
import { Button, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, FormMessage, checkClass, inputClass, textareaClass } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { formatAmount, parseSwissNumber, round2 } from "@/estimates/numbers";
import { prixEcrit } from "@/quotes/ecriture";
import { MAX_QUOTE_POSITIONS, VAT_RATE, quoteLineTotal, quoteTotals, type QuotePosition, type Remise } from "@/quotes/positions";
import { duplicateQuote, savePriceToLibrary, saveQuote } from "@/app/(app)/_devis/devis-actions";
import { SendQuoteDialog } from "./send-quote-dialog";
import { SiteRow, type QuoteSiteRowData } from "./site-row";

/**
 * Poste envoyé au navigateur : ce que l'éditeur affiche, sans l'identifiant de l'article de la bibliothèque ;
 * library_price = prix actuel de l'article rattaché (null : aucun article, ou article supprimé de la bibliothèque) ;
 * edited = poste ajouté ou corrigé dans l'éditeur.
 */
export type EditorPosition = Pick<
  QuotePosition,
  "cfc" | "designation" | "quantity" | "unit" | "item_label" | "unit_price" | "confidence" | "source" | "note"
> & { edited: boolean; option: boolean; library_price: number | null };

type ActionResult = { error?: string; message?: string } | null;

/**
 * Ligne de l'éditeur : textes tels que saisis ; origin = rang du poste enregistré, null pour une ligne ajoutée ;
 * option = proposée au choix du client, hors du total.
 */
type Row = { key: string; origin: number | null; cfc: string; designation: string; quantity: string; unit: string; unitPrice: string; option: boolean };

/**
 * Envoi au client : boîte d'envoi de l'entreprise (null sans réglages : par un lien ou remis en main propre), e-mail
 * proposé, dernier envoi (version, destinataire, `emailed` = parti par e-mail depuis l'application), signataire dont la
 * signature peut partir d'avance (null sans signature active), n° du devis et nom de l'entreprise tel qu'au PDF (partage),
 * `lock` : raison qui empêche un envoi avec un nouveau lien, par e-mail ou par un lien (version acceptée, devis perdu).
 */
export type SendSetup = {
  companyId: string;
  from: string | null;
  subject: string;
  body: string;
  sent: boolean;
  sentVersion: number | null;
  emailed: boolean;
  lastTo: string | null;
  presignName: string | null;
  number: string;
  pdfCompanyName: string;
  lock: string | null;
  /** Avertissement avant de corriger un devis déjà chez le client (avertissementCorrection) ; null sinon. */
  correction: string | null;
};

/**
 * Montants de la version acceptée (null sinon) : totaux de ligne et totaux du devis de base tels que le client les a signés,
 * plus le TTC accepté (options choisies comprises) et le nombre d'options choisies, pour la barre collée. Affichés tant
 * qu'aucun poste n'est modifié dans le formulaire ; ensuite, le calcul en direct reprend.
 */
export type AcceptedAmounts = { lineTotals: (number | null)[]; net: number; vat: number; gross: number; acceptedGross: number; chosen: number };

type Props = {
  quoteId: string;
  companyName: string;
  version: number;
  accepted: AcceptedAmounts | null;
  title: string;
  clientName: string | null;
  clientAddress: string | null;
  clientEmail: string | null;
  clientPhone: string | null;
  site: QuoteSiteRowData;
  positions: EditorPosition[];
  /** Rabais et escompte du devis : le total en direct les applique, comme le serveur à l'enregistrement. */
  remise: Remise;
  send: SendSetup;
};

const MAX_AMOUNT = 1_000_000_000;
const VAT_LABEL = `TVA ${(VAT_RATE * 100).toFixed(1)} %`;

// Champs du tableau : 44 px au doigt, 40 px à la souris, 32 px dès 1024 px à la souris ; 16 px au téléphone (pas de zoom iOS).
const cellInputClass =
  "block h-(--control-h) w-full min-w-0 rounded-[8px] border border-line-strong bg-surface px-2 text-base text-fg transition-colors " +
  "placeholder:text-muted hover:border-faint focus:border-accent focus:ring-[3px] focus:ring-accent/25 focus:outline-none " +
  "aria-invalid:border-danger pointer-fine:lg:h-8 lg:text-small";
const numberInputClass = cn(cellInputClass, "text-right tabular-nums");
// Téléphone (< 768 px) : chaque ligne du tableau devient un bloc, avec un libellé au-dessus de chaque champ.
const cellClass = "px-2 py-2 max-md:p-0";
const phoneLabelClass = "mb-1 block text-small text-muted md:hidden";

function rowFromPosition(p: EditorPosition, index: number): Row {
  return {
    key: crypto.randomUUID(),
    origin: index,
    cfc: p.cfc ?? "",
    designation: p.designation,
    quantity: String(p.quantity),
    unit: p.unit ?? "",
    unitPrice: p.unit_price === null ? "" : prixEcrit(p.unit_price),
    option: p.option,
  };
}

/** Ce qui part au serveur (champ caché « positions ») ; sert aussi à repérer les modifications non enregistrées. */
function payloadOf(rows: Row[]) {
  return JSON.stringify(
    rows.map((r) => ({
      origin: r.origin,
      cfc: r.cfc,
      designation: r.designation,
      quantity: r.quantity,
      unit: r.unit,
      unit_price: r.unitPrice,
      option: r.option,
    })),
  );
}

/** Quantité et prix lus dans les champs, total de la ligne ; un prix vide est un prix manquant. */
function evaluate(row: Row) {
  const quantity = parseSwissNumber(row.quantity);
  const price = parseSwissNumber(row.unitPrice);
  const quantityValid = quantity !== null && Number.isFinite(quantity) && quantity > 0 && quantity <= MAX_AMOUNT;
  const priceValid = price === null || (Number.isFinite(price) && price >= 0 && price <= MAX_AMOUNT);
  const unitPrice = price !== null && priceValid ? price : null;
  return {
    quantityValid,
    priceValid,
    missing: price === null,
    unitPrice,
    total: quantityValid && unitPrice !== null ? quoteLineTotal(quantity, unitPrice) : null,
  };
}

function shortLabel(text: string, fallback: string) {
  const value = text.trim() || fallback;
  return value.length > 60 ? `${value.slice(0, 59)}…` : value;
}

/** Prix d'un poste repris dans la bibliothèque : résultat, poste en cours (rang enregistré), lancement après confirmation. */
type LibraryControl = {
  result: ActionResult;
  pending: boolean;
  index: number | null;
  run: (index: number, question: string, libraryPrice: number | null) => void;
  clear: () => void;
};

/** Éditeur d'un devis prêt : l'état des actions survit au rechargement des lignes après chaque enregistrement. */
export function QuoteEditor(props: Props) {
  const [state, formAction, pending] = useActionState(saveQuote.bind(null, props.quoteId), null);
  const [libraryResult, setLibraryResult] = useState<ActionResult>(null);
  const [libraryIndex, setLibraryIndex] = useState<number | null>(null);
  const [libraryPending, startLibrary] = useTransition();
  const router = useRouter();
  const library: LibraryControl = {
    result: libraryResult,
    pending: libraryPending,
    index: libraryIndex,
    run(index, question, libraryPrice) {
      if (!confirm(question)) return;
      setLibraryResult(null);
      setLibraryIndex(index);
      startLibrary(async () => {
        const result = await savePriceToLibrary(props.quoteId, { index, version: props.version, libraryPrice, confirme: true });
        setLibraryResult(result);
        if (!result.error) router.refresh();
      });
    },
    clear: () => setLibraryResult(null),
  };
  // Clé = version : après un enregistrement, les lignes reprennent les valeurs du serveur (message de réussite conservé).
  return <EditorForm key={props.version} {...props} state={state} formAction={formAction} pending={pending} library={library} />;
}

function EditorForm({
  quoteId,
  companyName,
  version,
  accepted,
  title: savedTitle,
  clientName,
  clientAddress,
  clientEmail,
  clientPhone,
  site,
  positions,
  remise,
  send,
  state,
  formAction,
  pending,
  library,
}: Props & { state: ActionResult; formAction: (formData: FormData) => void; pending: boolean; library: LibraryControl }) {
  const [initial] = useState(() => {
    const rows = positions.map(rowFromPosition);
    return { rows, payload: payloadOf(rows) };
  });
  const [rows, setRows] = useState(initial.rows);
  const [title, setTitle] = useState(savedTitle);
  const [client, setClient] = useState(clientName ?? "");
  const [address, setAddress] = useState(clientAddress ?? "");
  const [email, setEmail] = useState(clientEmail ?? "");
  const [phone, setPhone] = useState(clientPhone ?? "");
  // Un premier envoi enregistre l'e-mail du client sans changer la version : le champ le reprend s'il n'a pas été modifié.
  const [shownEmail, setShownEmail] = useState(clientEmail);
  if (clientEmail !== shownEmail) {
    setShownEmail(clientEmail);
    if (email === (shownEmail ?? "")) setEmail(clientEmail ?? "");
  }
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [sendOpen, setSendOpen] = useState(false);
  const [sendResult, setSendResult] = useState<ActionResult>(null);
  const [sending, startSending] = useTransition();
  const [duplicating, startDuplicating] = useTransition();
  const [duplicateError, setDuplicateError] = useState<string | null>(null);
  const router = useRouter();
  const downloadHintId = useId();

  const payload = payloadOf(rows);
  const dirty =
    payload !== initial.payload ||
    title !== savedTitle ||
    client !== (clientName ?? "") ||
    address !== (clientAddress ?? "") ||
    email !== (clientEmail ?? "") ||
    // Espaces resserrés comme au serveur : le téléphone seul s'enregistre sans nouvelle version, donc sans remonter le formulaire.
    phone.replace(/\s+/g, " ").trim() !== (clientPhone ?? "");
  // Version acceptée, postes intacts : les totaux de ligne et du devis sont ceux que le client a signés (jamais un recalcul à
  // un centime près) ; dès qu'un poste change, le calcul en direct reprend (l'enregistrement créera une nouvelle version).
  const frozen = accepted !== null && payload === initial.payload ? accepted : null;
  const lines = rows.map((row) => {
    const line = evaluate(row);
    return frozen && row.origin !== null ? { ...line, total: frozen.lineTotals[row.origin] ?? line.total } : line;
  });
  // Total du devis de base : les options n'y entrent pas, le client les ajoute en ligne.
  const live = quoteTotals(
    lines.map((l, i) => ({ total: l.total, unit_price: l.unitPrice, option: rows[i].option })),
    new Set(),
    remise,
  );
  const totals = frozen ? { ...live, net: frozen.net, vat: frozen.vat, gross: frozen.gross } : live;
  const missing = lines.filter((l, i) => l.missing && !rows[i].option).length;
  const optionCount = rows.filter((r) => r.option).length;
  const optionsTotal = round2(lines.reduce((sum, l, i) => sum + (rows[i].option ? (l.total ?? 0) : 0), 0));
  // Barre collée d'une version acceptée avec des options choisies : le TTC signé, comme le cartouche et l'avis d'acceptation.
  const chosenCount = frozen?.chosen ?? 0;
  // Après un enregistrement refusé, les champs obligatoires restés vides passent en rouge.
  const showErrors = Boolean(state?.error) && !pending;

  // Modifications non enregistrées : avertissement avant de quitter la page, par le navigateur (rechargement, fermeture)
  // ou par un lien de l'application (navigation côté client, sans « beforeunload »).
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const leave = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!link || link.getAttribute("target") === "_blank" || link.hasAttribute("download")) return;
      if (!confirm("Vos modifications ne sont pas enregistrées. Quitter la page sans enregistrer ?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", leave, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", leave, true);
    };
  }, [dirty]);

  function update(key: string, patch: Partial<Row>) {
    setRows((current) => current.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function addRow() {
    const key = crypto.randomUUID();
    setRows((current) => [...current, { key, origin: null, cfc: "", designation: "", quantity: "", unit: "", unitPrice: "", option: false }]);
    setFocusKey(key);
  }

  function removeRow(row: Row) {
    const blank = row.origin === null && !row.cfc && !row.designation && !row.quantity && !row.unit && !row.unitPrice;
    if (!blank && !confirm(`Supprimer le poste « ${shortLabel(row.designation, "sans désignation")} » ?`)) return;
    setRows((current) => current.filter((r) => r.key !== row.key));
  }

  const downloadClass = buttonClass({ variant: "secondary", size: "sm", className: "max-sm:w-full" });
  const missingWarning =
    missing > 0
      ? missing > 1
        ? `${missing} postes n'ont pas de prix : ils figurent dans le devis sans montant.`
        : "1 poste n'a pas de prix : il figure dans le devis sans montant."
      : null;

  // Remis en main propre : jamais pour un devis parti par e-mail, ni deux fois pour la même version (refus de markQuoteSent).
  // Remis en main propre : toujours possible, sauf pour une version déjà notée envoyée (même e-mail réglé ou déjà parti).
  const canHand = !(send.sent && send.sentVersion === version);

  // Réussite : l'action ouvre la copie ; seul un échec revient ici.
  function duplicate() {
    setDuplicateError(null);
    startDuplicating(async () => {
      const result = await duplicateQuote(quoteId);
      if (result?.error) setDuplicateError(result.error);
    });
  }

  return (
    <>
    <form
      action={formAction}
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        // Devis chez le client : « Corriger, puis le renvoyer », ou rien n'est enregistré (le serveur l'exige aussi).
        if (send.correction) {
          if (!confirm(`${send.correction}\n\nCorriger, puis le renvoyer ?`)) return;
          formData.set("confirme_correction", "1");
        }
        library.clear();
        startTransition(() => formAction(formData));
      }}
      noValidate
      className="space-y-6"
    >
      <input type="hidden" name="version" value={version} />
      <input type="hidden" name="positions" value={payload} />
      {/* Champs désactivés pendant l'enregistrement : une saisie faite entre-temps serait effacée par le rechargement. */}
      <fieldset disabled={pending} className="contents">

      <div className="space-y-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {(["pdf", "xlsx"] as const).map((format) => {
            const label = format === "pdf" ? "Télécharger en PDF" : "Télécharger en Excel";
            // Le fichier reprend le devis enregistré : rien à télécharger tant que des modifications attendent.
            return dirty ? (
              <a key={format} role="link" aria-disabled="true" aria-describedby={downloadHintId} className={downloadClass}>
                <Download aria-hidden />
                {label}
              </a>
            ) : (
              <a key={format} href={`/api/devis/${quoteId}/${format}`} className={downloadClass}>
                <Download aria-hidden />
                {label}
              </a>
            );
          })}
          {/* Toujours offert : par e-mail si l'envoi est réglé, sinon par un lien ou remis en main propre. Le PDF envoyé reprend
              le devis enregistré, comme les téléchargements. */}
          <Button
            size="sm"
            icon={<Send aria-hidden />}
            disabled={dirty || sending}
            aria-describedby={dirty ? downloadHintId : undefined}
            onClick={() => {
              setSendResult(null);
              setSendOpen(true);
            }}
            className="max-sm:w-full"
          >
            {send.sent ? "Renvoyer au client" : "Envoyer au client"}
          </Button>
          {/* La copie reprend le devis enregistré, comme les téléchargements. */}
          <Button
            size="sm"
            icon={<Copy aria-hidden />}
            disabled={dirty}
            aria-describedby={dirty ? downloadHintId : undefined}
            loading={duplicating}
            onClick={duplicate}
            className="max-sm:w-full"
          >
            Dupliquer
          </Button>
        </div>
        {dirty && (
          <p id={downloadHintId} className="text-small text-muted">
            Enregistrez vos modifications avant de télécharger, d&apos;envoyer ou de dupliquer le devis, ou d&apos;ajouter un prix à la
            bibliothèque.
          </p>
        )}
        {duplicateError && !duplicating && <FormMessage>{duplicateError}</FormMessage>}
        {missingWarning && <Notice tone="warning">{missingWarning}</Notice>}
        {sendResult?.error && !sending && <FormMessage>{sendResult.error}</FormMessage>}
        {sendResult?.message && !sending && <FormMessage tone="success">{sendResult.message}</FormMessage>}
      </div>

      <Panel title="Chantier et client">
        <div className="space-y-5">
          <Field label="Chantier">
            <input name="title" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2 sm:items-start">
            {/* Nom, e-mail et téléphone à gauche, adresse sur plusieurs lignes à droite. */}
            <div className="space-y-5">
              <Field label="Client" optional>
                <input
                  name="client_name"
                  maxLength={200}
                  autoComplete="off"
                  value={client}
                  onChange={(e) => setClient(e.target.value)}
                  className={inputClass}
                />
              </Field>
              <Field label="E-mail du client" optional>
                <input
                  name="client_email"
                  type="email"
                  maxLength={320}
                  autoComplete="off"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClass}
                />
              </Field>
              <Field label="Téléphone du client" optional>
                <input
                  name="client_phone"
                  type="tel"
                  maxLength={40}
                  autoComplete="off"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={inputClass}
                />
              </Field>
            </div>
            <Field label="Adresse du client" optional>
              <textarea
                name="client_address"
                rows={3}
                maxLength={500}
                autoComplete="off"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className={textareaClass}
              />
            </Field>
          </div>
          <SiteRow quoteId={quoteId} site={site} addressChanged={address !== (clientAddress ?? "")} />
        </div>
      </Panel>

      <Panel
        title="Postes"
        description="Cochez « En option » sur un poste pour le proposer au choix du client : il l'ajoute en ligne avant de signer et voit le total se mettre à jour."
        flush
      >
        <div className="px-5 pb-4 lg:px-6">
          <dl className="grid divide-y divide-line rounded-row border border-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <div className="min-w-0 px-4 py-3">
              <dt className="text-small text-muted">Postes</dt>
              <dd className="mt-0.5 font-display text-[22px] leading-8 text-fg tabular-nums">{rows.length}</dd>
            </div>
            <div className="min-w-0 px-4 py-3">
              <dt className="text-small text-muted">Prix manquants</dt>
              {/* Postes à chiffrer : le triangle « à vérifier », comme sur leurs lignes. */}
              <dd className="mt-0.5 flex items-center gap-1.5 font-display text-[22px] leading-8 text-fg tabular-nums">
                {missing > 0 && <TriangleAlert className="size-5 text-accent" aria-hidden />}
                {missing}
              </dd>
            </div>
            <div className="min-w-0 px-4 py-3">
              <dt className="text-small text-muted">{optionCount > 0 ? "Total HT sans option" : "Total HT"}</dt>
              <dd className="mt-0.5 font-display text-[22px] leading-8 text-fg tabular-nums">CHF {formatAmount(totals.net)}</dd>
              {optionCount > 0 && (
                <dd className="text-small text-accent tabular-nums">
                  + {optionCount > 1 ? `${optionCount} options` : "1 option"} : CHF {formatAmount(optionsTotal)}
                </dd>
              )}
            </div>
          </dl>
        </div>

        {rows.length === 0 ? (
          <p className="border-t border-line px-5 py-6 text-center text-muted lg:px-6">Aucun poste : ajoutez une ligne.</p>
        ) : (
          // Le tableau défile dans son cadre sur une tablette étroite, jamais la page ; au téléphone, il passe en blocs.
          <div className="relative overflow-x-auto border-t border-line">
            <table className="w-full text-small max-md:block md:min-w-[46rem]">
              <thead className="max-md:hidden">
                <tr className="border-b border-line text-left whitespace-nowrap text-muted">
                  <th scope="col" className="w-20 py-2.5 pr-2 pl-5 font-medium lg:pl-6">
                    CFC
                  </th>
                  <th scope="col" className="px-2 py-2.5 font-medium">
                    Désignation
                  </th>
                  <th scope="col" className="w-24 px-2 py-2.5 text-right font-medium">
                    Quantité
                  </th>
                  <th scope="col" className="w-20 px-2 py-2.5 font-medium">
                    Unité
                  </th>
                  <th scope="col" className="w-32 px-2 py-2.5 text-right font-medium">
                    Prix unitaire CHF
                  </th>
                  <th scope="col" className="w-28 px-2 py-2.5 text-right font-medium">
                    Total CHF
                  </th>
                  <th scope="col" className="w-12 py-2.5 pr-5 pl-2 lg:pr-6">
                    <span className="sr-only">Supprimer</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line tabular-nums max-md:block">
                {rows.map((row, index) => {
                  const line = lines[index];
                  const info = row.origin === null ? null : positions[row.origin];
                  // Poste lu sur les plans (avec une confiance) : CFC et unité figés. Poste ajouté à la main : modifiables.
                  const locked = info !== null && info.confidence !== null;
                  const label = shortLabel(row.designation, `ligne ${index + 1}`);
                  // Prix saisi ou corrigé dans le devis, absent de la bibliothèque ou différent de celui de l'article rattaché : il peut
                  // l'enrichir. Un poste intact garde le prix lu à l'époque, qu'il ne faut pas remettre dans la bibliothèque.
                  const toLibrary =
                    row.origin !== null && info !== null && info.edited && info.unit_price !== null && info.library_price !== info.unit_price
                      ? { origin: row.origin, saved: info.unit_price, current: info.library_price, item: info.item_label ? shortLabel(info.item_label, "") : null }
                      : null;
                  // Résultat affiché sous le bouton cliqué (le bouton disparaît quand la bibliothèque a repris le prix).
                  const libraryResult = row.origin !== null && library.index === row.origin && !library.pending ? library.result : null;
                  return (
                    // Poste sans prix « à vérifier » : bande tiretée au bord de la ligne et triangle dans la case du prix (il se
                    // distingue ainsi d'une option et de l'en-tête). La bande est dans la première cellule à partir de 768 px (une
                    // ligne de tableau positionnée n'est pas lue partout), dans le bloc de la ligne au téléphone.
                    <tr
                      key={row.key}
                      className={cn(
                        "align-top max-md:relative max-md:grid max-md:grid-cols-2 max-md:gap-x-3 max-md:gap-y-3 max-md:px-5 max-md:py-4",
                        row.option && "bg-accent-soft/50",
                      )}
                    >
                      <td className={cn(cellClass, "pl-5 md:relative lg:pl-6", locked && !row.cfc && "max-md:hidden", locked && "max-md:col-span-2")}>
                        {line.missing && <Bande ton="verifier" className="max-md:hidden" />}
                        {locked ? (
                          <span className="block whitespace-nowrap text-fg-2 md:py-2 pointer-fine:lg:py-1.5">
                            <span className="text-muted md:hidden">CFC </span>
                            {row.cfc || <span className="text-faint">—</span>}
                          </span>
                        ) : (
                          <label className="block">
                            <span className={phoneLabelClass}>CFC</span>
                            <input
                              maxLength={30}
                              value={row.cfc}
                              onChange={(e) => update(row.key, { cfc: e.target.value })}
                              aria-label={`CFC, « ${label} »`}
                              className={cn(cellInputClass, "tabular-nums")}
                            />
                          </label>
                        )}
                      </td>
                      <td className={cn(cellClass, "min-w-56 max-md:col-span-2 max-md:min-w-0")}>
                        {line.missing && <Bande ton="verifier" className="md:hidden" />}
                        <span className={phoneLabelClass} aria-hidden>
                          Désignation
                        </span>
                        <input
                          // Ligne ajoutée : le curseur va dans sa désignation (au montage seulement).
                          autoFocus={row.key === focusKey}
                          maxLength={500}
                          value={row.designation}
                          onChange={(e) => update(row.key, { designation: e.target.value })}
                          aria-label={`Désignation, ligne ${index + 1}`}
                          aria-invalid={(showErrors && !row.designation.trim()) || undefined}
                          className={cellInputClass}
                        />
                        <label className="mt-0.5 flex min-h-11 w-fit cursor-pointer items-center gap-2 pr-2 text-small text-fg-2 pointer-fine:mt-1.5 pointer-fine:min-h-0">
                          <input
                            type="checkbox"
                            checked={row.option}
                            onChange={(e) => update(row.key, { option: e.target.checked })}
                            aria-label={`En option, au choix du client : « ${label} »`}
                            className={checkClass}
                          />
                          <span aria-hidden>En option</span>
                          {row.option && (
                            <Badge tone="accent" className="max-sm:hidden">
                              Au choix du client
                            </Badge>
                          )}
                        </label>
                        {row.option && line.missing && (
                          <p className="mt-1 text-small text-danger">Indiquez son prix : une option est toujours chiffrée.</p>
                        )}
                        {((line.missing && !row.option) || info) && (
                          <div className="mt-1.5 space-y-0.5 text-micro text-muted">
                            {line.missing && !row.option && (
                              <Badge tone="warning" className="mb-1">
                                Prix manquant
                              </Badge>
                            )}
                            {info && (info.source || info.confidence === "faible") && (
                              <p className="line-clamp-3">
                                {info.source}
                                {info.confidence === "faible" && (
                                  <>
                                    {info.source ? " " : ""}
                                    {/* Triangle et mots d'un bloc : le triangle ne finit jamais seul une ligne. */}
                                    <span className="whitespace-nowrap text-fg-2">
                                      <TriangleAlert className="inline size-3 align-[-2px] text-accent" aria-hidden />
                                      {info.source ? " (confiance faible)" : " Confiance faible"}
                                    </span>
                                  </>
                                )}
                              </p>
                            )}
                            {info?.item_label && <p className="line-clamp-2">Bibliothèque : {info.item_label}</p>}
                            {info?.note && <p className={cn("line-clamp-3", line.missing && "text-fg-2")}>{info.note}</p>}
                          </div>
                        )}
                        {toLibrary && (
                          // Reprend le prix enregistré (relu par le serveur) : rien à reprendre tant que des modifications attendent.
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={toLibrary.current === null ? <BookPlus aria-hidden /> : <BookUp aria-hidden />}
                            disabled={dirty || library.pending}
                            loading={library.pending && library.index === toLibrary.origin}
                            aria-describedby={dirty ? downloadHintId : undefined}
                            aria-label={`${toLibrary.current === null ? "Ajouter à la bibliothèque" : "Mettre à jour la bibliothèque"}, « ${label} »`}
                            onClick={() =>
                              library.run(
                                toLibrary.origin,
                                toLibrary.current === null
                                  ? `Ajouter ce prix à la bibliothèque de ${companyName} ?`
                                  : `Remplacer le prix de ${toLibrary.item ? `« ${toLibrary.item} »` : "l'article"} dans la bibliothèque (CHF ${formatAmount(toLibrary.current)}) par CHF ${formatAmount(toLibrary.saved)} ?`,
                                toLibrary.current,
                              )
                            }
                            className="mt-1 -ml-3"
                          >
                            {toLibrary.current === null ? "Ajouter à la bibliothèque" : "Mettre à jour la bibliothèque"}
                          </Button>
                        )}
                        {libraryResult?.error && <FormMessage className="mt-1.5">{libraryResult.error}</FormMessage>}
                        {libraryResult?.message && (
                          <FormMessage tone="success" className="mt-1.5">
                            {libraryResult.message}
                          </FormMessage>
                        )}
                      </td>
                      <td className={cellClass}>
                        <span className={phoneLabelClass} aria-hidden>
                          Quantité
                        </span>
                        <input
                          inputMode="decimal"
                          value={row.quantity}
                          onChange={(e) => update(row.key, { quantity: e.target.value })}
                          aria-label={`Quantité, « ${label} »`}
                          aria-invalid={(row.quantity.trim() !== "" && !line.quantityValid) || (showErrors && !row.quantity.trim()) || undefined}
                          className={numberInputClass}
                        />
                      </td>
                      <td className={cellClass}>
                        <span className={phoneLabelClass} aria-hidden>
                          Unité
                        </span>
                        {locked ? (
                          <span className="block whitespace-nowrap text-fg-2 max-md:flex max-md:h-(--control-h) max-md:items-center md:py-2 pointer-fine:lg:py-1.5">
                            {row.unit || <span className="text-faint">—</span>}
                          </span>
                        ) : (
                          <input
                            maxLength={20}
                            value={row.unit}
                            onChange={(e) => update(row.key, { unit: e.target.value })}
                            aria-label={`Unité, « ${label} »`}
                            className={cellInputClass}
                          />
                        )}
                      </td>
                      <td className={cellClass}>
                        <span className={phoneLabelClass} aria-hidden>
                          Prix unitaire CHF
                        </span>
                        <span className="relative block">
                          {line.missing && (
                            <TriangleAlert className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-accent" aria-hidden />
                          )}
                          {/* Mot court : le triangle prend 28 px dans une case de 128 px, et « Prix manquant » (88 px à 13 px) y serait coupé. */}
                          <input
                            inputMode="decimal"
                            value={row.unitPrice}
                            onChange={(e) => update(row.key, { unitPrice: e.target.value })}
                            placeholder="À chiffrer"
                            aria-label={`Prix unitaire en CHF, « ${label} »`}
                            aria-invalid={!line.priceValid || undefined}
                            className={cn(numberInputClass, line.missing && "pl-7")}
                          />
                        </span>
                      </td>
                      <td className={cellClass}>
                        <span className={cn(phoneLabelClass, "text-right")} aria-hidden>
                          Total CHF
                        </span>
                        <span
                          className={cn(
                            "block text-right whitespace-nowrap max-md:flex max-md:h-(--control-h) max-md:items-center max-md:justify-end md:py-2 pointer-fine:lg:py-1.5",
                            row.option ? "text-accent" : "text-fg",
                          )}
                        >
                          {line.total === null ? <span className="text-faint">—</span> : `${row.option ? "+ " : ""}${formatAmount(line.total)}`}
                        </span>
                      </td>
                      <td className="py-2 pr-5 pl-2 text-right max-md:col-span-2 max-md:p-0 lg:pr-6">
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Trash2 aria-hidden />}
                          onClick={() => removeRow(row)}
                          aria-label={`Supprimer le poste « ${label} »`}
                          className="max-md:-ml-3 md:w-10 md:px-0 pointer-fine:lg:w-8"
                        >
                          <span className="md:hidden">Supprimer</span>
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-col gap-4 border-t border-line px-5 pt-4 pb-3 sm:flex-row sm:items-start sm:justify-between lg:px-6">
          <Button icon={<Plus aria-hidden />} onClick={addRow} disabled={rows.length >= MAX_QUOTE_POSITIONS} className="sm:self-start">
            Ajouter une ligne
          </Button>
          <div className="min-w-0 sm:w-80">
            <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-1 tabular-nums">
              <dt className="text-muted">Total HT</dt>
              <dd className="text-right text-fg">CHF {formatAmount(totals.net)}</dd>
              <dt className="text-muted">{VAT_LABEL}</dt>
              <dd className="text-right text-fg">CHF {formatAmount(totals.vat)}</dd>
              <dt className="font-medium text-fg">{optionCount > 0 ? "Total TTC sans option" : "Total TTC"}</dt>
              <dd className="text-right font-semibold text-fg">CHF {formatAmount(totals.gross)}</dd>
              {optionCount > 0 && (
                <>
                  <dt className="mt-1 text-accent">{optionCount > 1 ? `${optionCount} options proposées` : "1 option proposée"}</dt>
                  <dd className="mt-1 text-right text-accent">+ CHF {formatAmount(optionsTotal)} HT</dd>
                </>
              )}
            </dl>
            {missing > 0 && (
              <Notice tone="warning" className="mt-2">
                {missing > 1 ? `Total sans les ${missing} postes au prix manquant.` : "Total sans le poste au prix manquant."}
              </Notice>
            )}
          </div>
        </div>
      </Panel>

      {/* Barre d'enregistrement collée en bas de l'écran tant que l'éditeur défile (au-dessus de la barre d'onglets au téléphone). */}
      <div className="sticky bottom-[calc(var(--tab-bar-height)+1px+env(safe-area-inset-bottom))] z-10 rounded-panel border border-line bg-surface px-5 py-3 lg:bottom-0 lg:px-6">
        {state?.error && !pending && <FormMessage className="mb-3">{state.error}</FormMessage>}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <p className="font-medium text-fg tabular-nums">
              Total TTC CHF {formatAmount(frozen && chosenCount > 0 ? frozen.acceptedGross : totals.gross)}
              {chosenCount > 0 ? (
                <span className="ml-2 inline-flex items-center gap-1 text-small font-normal text-accent">
                  <Sparkles aria-hidden className="size-3.5" />
                  {chosenCount > 1 ? `avec ${chosenCount} options` : "avec 1 option"}
                </span>
              ) : (
                optionCount > 0 && (
                  <span className="ml-2 inline-flex items-center gap-1 text-small font-normal text-accent">
                    <Sparkles aria-hidden className="size-3.5" />+ {optionCount > 1 ? `${optionCount} options au choix` : "1 option au choix"}
                  </span>
                )
              )}
            </p>
            {dirty ? (
              // Pastille « à vérifier » plutôt qu'une Notice : la barre collée ne grandit que de 4 px quand on tape.
              <Badge tone="warning" className="mt-1">
                Modifications non enregistrées
              </Badge>
            ) : (
              state?.message &&
              !pending && (
                <p role="status" className="text-small text-success">
                  {state.message}
                </p>
              )
            )}
          </div>
          <Button type="submit" variant="primary" loading={pending}>
            {pending ? "Enregistrement…" : "Enregistrer"}
          </Button>
        </div>
      </div>
      </fieldset>
    </form>
    <SendQuoteDialog
      open={sendOpen}
      onClose={() => setSendOpen(false)}
      onSent={(message) => {
        setSendOpen(false);
        setSendResult({ message });
        router.refresh();
      }}
      onShared={() => router.refresh()}
      pending={sending}
      startTransition={startSending}
      quoteId={quoteId}
      version={version}
      companyId={send.companyId}
      from={send.from}
      // Renvoi : l'adresse du dernier e-mail, peut-être corrigée dans la fenêtre au premier envoi.
      draft={{ to: (send.emailed ? send.lastTo : null) ?? clientEmail ?? "", subject: send.subject, body: send.body }}
      missingWarning={missingWarning}
      presignName={send.presignName}
      lock={send.lock}
      share={{ number: send.number, companyName: send.pdfCompanyName, sent: send.sent }}
      hand={canHand ? null : "Cette version du devis est déjà enregistrée comme envoyée."}
    />
    </>
  );
}

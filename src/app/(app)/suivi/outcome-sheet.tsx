"use client";

import { Check, PenLine } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { createContext, startTransition, use, useActionState, useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Sheet } from "@/components/ui/dialog";
import { Field, FormMessage, inputClass, labelClass, textareaClass } from "@/components/ui/field";
import { formatAmount } from "@/estimates/numbers";
import { shortDate } from "@/lib/format";
import { OUTCOMES, OUTCOMES_WITH_AMOUNT, formatChf, parseChf, type OutcomeState } from "@/offers/outcomes";
import { nextActionChips } from "@/offers/pipeline";
import { STAGE_DOTS } from "./stages";

/** Ce que la feuille montre d'une affaire (lu par la page, sérialisable). */
export type SheetItem = {
  /** « devis-<id> » ou « envoi-<id> » : id de la ligne, et de son bouton « Mettre à jour » (updateButtonId). */
  key: string;
  title: string;
  outcome: string;
  amount: number | null;
  /** Devis signé en ligne : le HT signé, montré sans champ (il ne change plus après la signature). */
  signedNet: number | null;
  note: string | null;
  nextActionOn: string | null;
};

/** Server Action déjà liée à l'envoi ou au devis (updateOutcome ou updateQuoteOutcome). */
type OutcomeAction = (prev: OutcomeState, formData: FormData) => Promise<OutcomeState>;

type Opened = { item: SheetItem; action: OutcomeAction; session: number };

const SheetContext = createContext<{ show: (item: SheetItem, action: OutcomeAction) => void; saved: { key: string; message: string } | null } | null>(null);

const NBSP = "\u00a0";
const OTHER_DAY = "autre";

function updateButtonId(key: string) {
  return `maj-${key}`;
}

/** Montant que l'action refuse (même contrôle que readOutcomeForm) ; un champ vide n'est pas une erreur. */
function invalidAmount(text: string) {
  const value = parseChf(text);
  return value !== null && (Number.isNaN(value) || value < 0);
}

/**
 * Adresse de la page sans lien direct (devis, envoi) : ni un rechargement ni un retour ne rouvrent la feuille. Une affaire
 * close garde son repli ouvert (?etape=) quand le lien qui l'ouvrait disparaît, ou quand elle vient d'y entrer (keepFold),
 * sinon le bouton qui a le focus disparaîtrait au rendu suivant. null : l'adresse ne change pas.
 */
function settledHref(pathname: string, key: string, keepFold: boolean) {
  const params = new URLSearchParams(window.location.search);
  const before = params.toString();
  const linked = params.has("devis") || params.has("envoi");
  params.delete("devis");
  params.delete("envoi");
  const stage = document.getElementById(key)?.closest("details")?.id.replace(/^etape-/, "");
  if ((linked || keepFold) && (stage === "gagne" || stage === "perdu")) params.set("etape", stage);
  const query = params.toString();
  if (query === before) return null;
  return query ? `${pathname}?${query}` : pathname;
}

// Cartes et puces : de vrais boutons radio masqués, l'état et l'anneau de focus portés par l'étiquette ; la sélection en bleu
// plan, avec un repère qui ne tient pas qu'à la couleur (rond plein, coche).
const choiceClass = cn(
  "group cursor-pointer border border-line-strong bg-surface font-medium text-fg-2 hover:border-faint hover:text-fg",
  "has-checked:border-accent has-checked:bg-accent-soft has-checked:text-fg",
  "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
);

/**
 * Feuille « Mettre à jour le suivi », une seule pour toute la page : elle survit au nouveau rendu qui suit l'enregistrement,
 * même quand l'affaire change de groupe. openKey (lien direct /suivi?devis=<id> ou ?envoi=<id>) : la page fait défiler
 * jusqu'à la ligne, puis ouvre sa feuille, et l'adresse perd devis et envoi ; à la fermeture, le focus revient au bouton
 * « Mettre à jour » de la ligne, là où elle se trouve après l'enregistrement.
 */
export function OutcomeSheetProvider({ today, openKey, children }: { today: string; openKey: string | null; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<{ key: string; message: string } | null>(null);
  // Affaire sortie de la vue filtrée (?vue=) par son enregistrement : « Enregistré. » en tête de la liste, avec le focus.
  const [savedAway, setSavedAway] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const awayRef = useRef<HTMLDivElement>(null);

  const show = useCallback((item: SheetItem, action: OutcomeAction) => {
    setSaved(null);
    setSavedAway(false);
    setOpened((previous) => ({ item, action, session: (previous?.session ?? 0) + 1 }));
    setOpen(true);
  }, []);

  // Lien direct : d'abord la ligne à l'écran, puis sa feuille (le bouton de la ligne l'ouvre avec ses propres données).
  useEffect(() => {
    if (!openKey) return;
    // Seulement si l'adresse porte encore ce lien : un retour sur une page gardée en mémoire avec l'ancien rendu ne rouvre rien.
    const dash = openKey.indexOf("-");
    if (new URLSearchParams(window.location.search).get(openKey.slice(0, dash))?.toLowerCase() !== openKey.slice(dash + 1)) return;
    const row = document.getElementById(openKey);
    const button = document.getElementById(updateButtonId(openKey));
    if (!row || !button) return;
    row.scrollIntoView({ block: "center" });
    const frame = requestAnimationFrame(() => {
      button.click();
      // L'adresse perd le lien dès l'ouverture : « Gagné » quitte la page par la redirection de l'action (en push) sans
      // fermer la feuille, et le retour depuis « Chantier signé » la rouvrirait.
      const href = settledHref(pathname, openKey, false);
      if (href) router.replace(href, { scroll: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [openKey, pathname, router]);

  // Focus sur le titre de la feuille (et non sur sa croix) : il est lu avec l'affaire en description. Ce n'est pas une
  // commande (hors de l'ordre de tabulation) : pas d'anneau de focus, qui l'encadrerait à l'ouverture par lien direct.
  useEffect(() => {
    if (!open) return;
    const title = bodyRef.current?.closest("dialog")?.querySelector<HTMLElement>("h2");
    if (!title) return;
    title.tabIndex = -1;
    title.classList.add("outline-none");
    title.focus();
  }, [open, opened?.session]);

  useEffect(() => {
    if (savedAway) awayRef.current?.focus();
  }, [savedAway]);

  // Toute fermeture passe ici (Enregistrer, Annuler, Échap, croix, fond) : l'événement close de la fenêtre.
  function handleClose() {
    setOpen(false);
    if (!opened) return;
    const key = opened.item.key;
    // Une affaire passée à « Perdu » entre dans un repli fermé : il s'ouvre, sinon le focus rendu à son bouton se perdrait et
    // « Enregistré. » resterait caché.
    const fold = document.getElementById(key)?.closest("details");
    const foldWasClosed = fold != null && !fold.open;
    if (fold && foldWasClosed) fold.open = true;
    const button = document.getElementById(updateButtonId(key));
    if (button) button.focus();
    else setSavedAway(true);
    const href = settledHref(pathname, key, foldWasClosed);
    if (href) router.replace(href, { scroll: false });
  }

  const handleSaved = useCallback(
    (message: string) => {
      if (opened) setSaved({ key: opened.item.key, message });
      setOpen(false);
    },
    [opened],
  );

  return (
    <SheetContext value={{ show, saved }}>
      {savedAway && saved && (
        <div ref={awayRef} tabIndex={-1} className="outline-none">
          <FormMessage tone="success">{saved.message}</FormMessage>
        </div>
      )}
      {children}
      <Sheet open={open} onClose={handleClose} title="Mettre à jour le suivi" description={opened?.item.title}>
        <div ref={bodyRef} className="flex min-h-0 flex-1 flex-col">
          {opened && (
            <OutcomeForm
              key={opened.session}
              item={opened.item}
              action={opened.action}
              today={today}
              onSaved={handleSaved}
              onCancel={() => setOpen(false)}
            />
          )}
        </div>
      </Sheet>
    </SheetContext>
  );
}

/** Bouton « Mettre à jour » d'une ligne, et « Enregistré. » sous lui après l'enregistrement de sa feuille. */
export function UpdateButton({ item, action }: { item: SheetItem; action: OutcomeAction }) {
  const context = use(SheetContext);
  if (!context) return null;
  const title = item.title.length > 80 ? `${item.title.slice(0, 79)}…` : item.title;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        id={updateButtonId(item.key)}
        size="sm"
        icon={<PenLine aria-hidden />}
        aria-haspopup="dialog"
        aria-label={`Mettre à jour le suivi : ${title}`}
        onClick={() => context.show(item, action)}
      >
        Mettre à jour
      </Button>
      {context.saved?.key === item.key && (
        <FormMessage tone="success" className="w-fit">
          {context.saved.message}
        </FormMessage>
      )}
    </div>
  );
}

/** Contenu de la feuille : étape, montant (ou HT signé), prochaine action, note ; Enregistrer et Annuler toujours visibles. */
function OutcomeForm({
  item,
  action,
  today,
  onSaved,
  onCancel,
}: {
  item: SheetItem;
  action: OutcomeAction;
  today: string;
  onSaved: (message: string) => void;
  onCancel: () => void;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const errorId = useId();
  const amountRef = useRef<HTMLInputElement>(null);
  const chips = nextActionChips(today);
  // La date déjà prévue est présélectionnée : sa puce, sinon « Autre date » avec la date.
  const planned = item.nextActionOn ? (chips.find((chip) => chip.date === item.nextActionOn)?.date ?? OTHER_DAY) : null;
  const [outcome, setOutcome] = useState(item.outcome);
  const [choice, setChoice] = useState<string | null>(planned);
  const [otherDay, setOtherDay] = useState(planned === OTHER_DAY ? (item.nextActionOn ?? "") : "");
  const [amount, setAmount] = useState(item.amount != null ? formatAmount(item.amount) : "");

  useEffect(() => {
    if (state?.message) onSaved(state.message);
  }, [state, onSaved]);

  // Montant refusé par l'action : le champ est marqué (et montré, même à une étape sans montant), puis reprend le focus.
  const error = state?.error && !pending ? state.error : null;
  const amountRejected = error != null && item.signedNet == null && invalidAmount(amount);
  useEffect(() => {
    const input = amountRef.current;
    if (state?.error && input && invalidAmount(input.value)) input.focus();
  }, [state]);

  return (
    <form
      action={formAction}
      // Soumission manuelle : évite que React vide le formulaire quand la validation échoue.
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        startTransition(() => formAction(formData));
      }}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pt-4 pb-5">
        <fieldset>
          <legend className={labelClass}>Étape</legend>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            {OUTCOMES.map((o) => (
              <label key={o.code} className={cn(choiceClass, "flex h-12 min-w-0 items-center gap-2.5 rounded-control px-3 text-small")}>
                <input
                  type="radio"
                  name="outcome"
                  value={o.code}
                  checked={outcome === o.code}
                  onChange={(event) => setOutcome(event.target.value)}
                  className="sr-only"
                />
                <span className={cn("size-2 shrink-0 rounded-full", STAGE_DOTS[o.code])} aria-hidden />
                <span className="min-w-0 flex-1 leading-tight">{o.label}</span>
                <span aria-hidden className="size-4 shrink-0 rounded-full border-[1.5px] border-line-strong group-has-checked:border-[5px] group-has-checked:border-accent" />
              </label>
            ))}
          </div>
        </fieldset>

        {item.signedNet != null ? (
          // Devis signé en ligne : le montant affiché partout est le HT signé ; un montant changé ici ne se verrait nulle part.
          <div>
            <p className={labelClass}>Montant</p>
            <p className="mt-1.5 text-body text-fg tabular-nums">
              HT signé en ligne{NBSP}: {formatChf(item.signedNet).replace("CHF ", `CHF${NBSP}`)}
            </p>
          </div>
        ) : (
          // Champ masqué mais toujours envoyé : le montant n'est pas perdu si l'on revient à « Visite ».
          <label className={cn("block", OUTCOMES_WITH_AMOUNT.includes(outcome) || amountRejected ? undefined : "hidden")}>
            <span className={labelClass}>
              Montant<span className="sr-only"> en CHF, hors taxes</span>
            </span>
            <span className="relative mt-1.5 block">
              <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-small font-medium text-muted">
                CHF
              </span>
              <input
                ref={amountRef}
                name="outcome_amount"
                inputMode="decimal"
                autoComplete="off"
                aria-invalid={amountRejected || undefined}
                aria-describedby={amountRejected ? errorId : undefined}
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                // Montant relu à la sortie du champ : « 17 915,50 » devient « 17'915.50 » (une saisie illisible reste telle quelle).
                onBlur={() => {
                  const value = parseChf(amount);
                  if (value != null && Number.isFinite(value) && value >= 0) setAmount(formatAmount(value));
                }}
                placeholder="12'500.00"
                className={cn(inputClass, "pr-11 pl-12 tabular-nums")}
              />
              <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-small font-medium text-muted">
                HT
              </span>
            </span>
          </label>
        )}

        <fieldset>
          <legend className={labelClass}>Prochaine action</legend>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {[...chips, { date: OTHER_DAY, label: "Autre date" }].map((chip) => (
              <label key={chip.date} className={cn(choiceClass, "inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-small")}>
                <input
                  type="radio"
                  name="next_action_choice"
                  value={chip.date}
                  checked={choice === chip.date}
                  onChange={() => setChoice(chip.date)}
                  className="sr-only"
                />
                <Check className="hidden size-4 group-has-checked:block" aria-hidden />
                {chip.label}
              </label>
            ))}
          </div>
          {choice === OTHER_DAY ? (
            <Field label="Date" hint="Laissez vide : pas de prochaine action." className="mt-3">
              <input type="date" value={otherDay} onChange={(event) => setOtherDay(event.target.value)} className={inputClass} />
            </Field>
          ) : (
            <p className="mt-2 text-small text-muted tabular-nums">
              {choice ? `Le ${shortDate(choice, today)}`.replace(/(?<!\.)$/, ".") : "Aucune prochaine action prévue."}
            </p>
          )}
          <input type="hidden" name="next_action_on" value={choice === OTHER_DAY ? otherDay : (choice ?? "")} />
        </fieldset>

        <Field label="Note">
          <textarea name="outcome_note" rows={3} maxLength={2000} defaultValue={item.note ?? ""} className={textareaClass} />
        </Field>
      </div>
      {/* Pied fixe : l'erreur au-dessus des boutons reste visible, quelle que soit la position dans la zone qui défile. */}
      <div className="space-y-3 border-t border-line px-5 py-3">
        {error && (
          <div id={errorId}>
            <FormMessage>{error}</FormMessage>
          </div>
        )}
        <div className="flex gap-2">
          <Button type="submit" variant="primary" size="lg" loading={pending} className="max-sm:flex-1">
            {pending ? "Enregistrement…" : "Enregistrer"}
          </Button>
          <Button variant="ghost" size="lg" onClick={onCancel}>
            Annuler
          </Button>
        </div>
      </div>
    </form>
  );
}

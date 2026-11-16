"use client";

import { Check, PenLine, Sparkles } from "lucide-react";
import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Panel } from "@/components/ui/panel";
import { formatAmount, formatQuantity, round2 } from "@/estimates/numbers";
import { uniteDuClient } from "@/quotes/ecriture";
import type { AcceptPosition } from "@/quotes/accept";
import { quoteOptions, quoteTotals, SANS_REMISE, type Remise } from "@/quotes/positions";

// Devis à la carte : le client coche les options proposées par l'entreprise, le total TTC se met à jour partout sur la page
// (cartouche, barre du téléphone, récapitulatif avant la signature) et le formulaire de signature envoie les rangs cochés.
// Le serveur recalcule tout à l'acceptation : ce qui est affiché ici n'est jamais repris tel quel.

type Totals = ReturnType<typeof quoteTotals>;

type OptionsState = {
  /** Options du devis avec leur rang dans les postes. */
  options: (AcceptPosition & { index: number })[];
  chosen: ReadonlySet<number>;
  /** Le client peut cocher (devis ouvert) ; sinon la liste est seulement montrée. */
  editable: boolean;
  toggle: (index: number) => void;
  base: Totals;
  total: Totals;
};

const OptionsContext = createContext<OptionsState | null>(null);

function useOptions() {
  return useContext(OptionsContext);
}

/** Clé du choix gardé dans l'onglet : le client qui recharge la page retrouve ses options cochées. */
function storageKey(token: string) {
  return `devis-options:${token.slice(0, 16)}`;
}

// Choix des options gardé dans sessionStorage (tout accès protégé : stockage parfois indisponible), et en mémoire quand
// l'écriture est refusée : la page marche quand même.
const listeners = new Set<() => void>();
const memory = new Map<string, string>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readChoice(key: string) {
  if (memory.has(key)) return memory.get(key)!;
  try {
    return sessionStorage.getItem(key) ?? "[]";
  } catch {
    return "[]";
  }
}

function writeChoice(key: string, value: string) {
  memory.set(key, value);
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Stockage indisponible : le choix vaut pour la page ouverte seulement.
  }
  listeners.forEach((listener) => listener());
}

export function OptionsProvider({
  positions,
  remise = SANS_REMISE,
  token,
  editable,
  children,
}: {
  positions: AcceptPosition[];
  /** Rabais et escompte du devis : le total avec les options choisies les applique, comme le serveur à la signature. */
  remise?: Remise;
  token: string;
  editable: boolean;
  children: React.ReactNode;
}) {
  const key = storageKey(token);
  const options = useMemo(() => quoteOptions(positions), [positions]);
  // Rendu serveur et hydratation : aucune option cochée ; le choix gardé dans l'onglet est repris ensuite.
  const saved = useSyncExternalStore(subscribe, () => (editable ? readChoice(key) : "[]"), () => "[]");
  const chosen = useMemo<ReadonlySet<number>>(() => {
    try {
      const list: unknown = JSON.parse(saved);
      return new Set(Array.isArray(list) ? list.filter((i) => options.some((o) => o.index === i)) : []);
    } catch {
      return new Set();
    }
  }, [saved, options]);

  const value = useMemo<OptionsState>(
    () => ({
      options,
      chosen,
      editable,
      toggle(index) {
        const next = new Set(chosen);
        if (next.has(index)) next.delete(index);
        else next.add(index);
        writeChoice(key, JSON.stringify([...next].sort((a, b) => a - b)));
      },
      base: quoteTotals(positions, new Set(), remise),
      total: quoteTotals(positions, chosen, remise),
    }),
    [options, chosen, editable, positions, remise, key],
  );
  return <OptionsContext.Provider value={value}>{children}</OptionsContext.Provider>;
}

function optionsWord(count: number) {
  return count === 1 ? "1 option" : `${count} options`;
}

/**
 * Montant TTC du cartouche : le total avec les options cochées, et sous lui ce qui le compose. Sans option proposée (ou hors du
 * devis ouvert), le montant du serveur reste affiché tel quel.
 */
export function LiveGross({ fallback }: { fallback: number }) {
  const state = useOptions();
  const live = state?.editable && state.options.length > 0 ? state : null;
  const gross = live ? live.total.gross : fallback;
  return (
    <>
      <dd className="mt-1 flex items-baseline gap-2 font-display text-fg tabular-nums">
        <span className="text-section text-muted">CHF</span>
        {/* Annoncé aux lecteurs d'écran à chaque option cochée ou décochée. */}
        <span aria-live="polite" className="text-[34px] leading-[38px] break-all">
          {formatAmount(gross)}
        </span>
      </dd>
      {live &&
        (live.chosen.size > 0 ? (
          <dd className="mt-1 text-small text-accent">
            Avec {optionsWord(live.chosen.size)}, devis de base CHF {formatAmount(live.base.gross)}
          </dd>
        ) : (
          <dd className="mt-1 text-small text-muted">
            Sans option.{" "}
            <a href="#options" className="font-medium text-accent hover:underline">
              {live.options.length === 1 ? "1 option proposée" : `${live.options.length} options proposées`}
            </a>
          </dd>
        ))}
    </>
  );
}

/** Libellé du bouton « Accepter » : il dit ce que le client va signer. */
export function AcceptLabel() {
  const state = useOptions();
  const count = state?.editable ? state.chosen.size : 0;
  return <>{count > 0 ? `Accepter avec ${optionsWord(count)}` : "Accepter le devis"}</>;
}

/** Total en tête de la barre du téléphone, seulement quand le devis propose des options. */
export function MobileTotal() {
  const state = useOptions();
  if (!state?.editable || state.options.length === 0) return null;
  return (
    <p className="mx-auto mb-2 flex max-w-[560px] items-baseline justify-between gap-3 text-small tabular-nums">
      <span className="text-muted">{state.chosen.size > 0 ? `Total avec ${optionsWord(state.chosen.size)}` : "Total sans option"}</span>
      <span className="font-semibold text-fg">CHF {formatAmount(state.total.gross)} TTC</span>
    </p>
  );
}

function OptionLine({ option, checked, editable, onToggle }: { option: AcceptPosition & { index: number }; checked: boolean; editable: boolean; onToggle: () => void }) {
  const detail = (
    <>
      {formatQuantity(option.quantity)}
      {option.unit ? ` ${uniteDuClient(option.unit)}` : ""}
      {option.unit_price !== null && ` × CHF ${formatAmount(option.unit_price)}`}
    </>
  );
  const amount = option.total !== null ? `+ ${formatAmount(option.total)}` : "";
  if (!editable) {
    return (
      <li className="flex items-start gap-3.5 rounded-row border border-line px-4 py-3.5">
        <span className="min-w-0 flex-1">
          <span className="block break-words text-fg">{option.designation}</span>
          <span className="block text-small text-muted tabular-nums">{detail}</span>
        </span>
        <span className="shrink-0 font-medium whitespace-nowrap text-fg-2 tabular-nums">{amount}</span>
      </li>
    );
  }
  return (
    <li>
      <label
        className={cn(
          "group flex cursor-pointer items-start gap-3.5 rounded-row border px-4 py-3.5 transition-colors motion-reduce:transition-none",
          checked ? "border-accent bg-accent-soft" : "border-line-strong bg-surface hover:border-faint hover:bg-surface-2",
        )}
      >
        <input type="checkbox" checked={checked} onChange={onToggle} className="peer sr-only" />
        {/* Case ronde visible : la vraie case, masquée, garde le clavier et les lecteurs d'écran. */}
        <span
          aria-hidden
          className={cn(
            "mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border-2 transition-colors peer-focus-visible:ring-[3px] peer-focus-visible:ring-accent/35 motion-reduce:transition-none [&_.lucide]:size-3.5 [&_.lucide]:stroke-[3]",
            checked ? "border-accent bg-accent text-on-solid" : "border-line-strong bg-surface text-transparent",
          )}
        >
          <Check />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn("block break-words", checked ? "font-medium text-fg" : "text-fg")}>{option.designation}</span>
          <span className="block text-small text-muted tabular-nums">{detail}</span>
        </span>
        <span className={cn("shrink-0 text-right font-medium whitespace-nowrap tabular-nums", checked ? "text-accent" : "text-fg")}>
          {amount}
          <span className="block text-micro font-normal text-muted">CHF HT</span>
        </span>
      </label>
    </li>
  );
}

/**
 * « Options proposées » : une carte à cocher par option, puis le devis de base, les options choisies et le nouveau total TTC,
 * avec le bouton qui mène à la signature. Devis échu : la liste est seulement montrée.
 */
export function OptionsPanel() {
  const state = useOptions();
  if (!state || state.options.length === 0) return null;
  const { options, chosen, editable, toggle, base, total } = state;
  const extra = round2(total.gross - base.gross);
  return (
    <Panel
      id="options"
      title={editable ? "Personnalisez votre devis" : "Options proposées"}
      description={
        editable
          ? `${options.length === 1 ? "Une option" : `${options.length} options`} en plus du devis : cochez ce qui vous intéresse, le total se met à jour.`
          : "Elles n'étaient pas comprises dans le total du devis."
      }
    >
      <ul className="space-y-2.5">
        {options.map((o) => (
          <OptionLine key={o.index} option={o} checked={chosen.has(o.index)} editable={editable} onToggle={() => toggle(o.index)} />
        ))}
      </ul>
      {editable && (
        <div className="mt-5 rounded-row bg-surface-2 px-4 py-3.5">
          <dl className="space-y-1.5 tabular-nums">
            <div className="flex items-baseline justify-between gap-4 text-fg-2">
              <dt>Devis de base</dt>
              <dd>CHF {formatAmount(base.gross)}</dd>
            </div>
            <div className={cn("flex items-baseline justify-between gap-4", chosen.size > 0 ? "text-accent" : "text-muted")}>
              <dt>{chosen.size > 0 ? `Options choisies (${chosen.size})` : "Aucune option choisie"}</dt>
              <dd>+ CHF {formatAmount(extra)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 border-t border-line pt-2">
              <dt className="font-display text-section text-fg">Total TTC</dt>
              <dd className="font-display text-section whitespace-nowrap text-fg">CHF {formatAmount(total.gross)}</dd>
            </div>
          </dl>
          <a href="#accepter" className={buttonClass({ variant: "primary", className: "mt-4 h-12 w-full text-body" })}>
            <PenLine aria-hidden />
            <AcceptLabel />
          </a>
        </div>
      )}
    </Panel>
  );
}

/**
 * Récapitulatif au-dessus de la signature, quand le devis propose des options : ce que le client signe exactement.
 * Le champ caché envoie les rangs cochés ; le texte de la case d'accord en dépend.
 */
export function SignedSelection() {
  const state = useOptions();
  if (!state || state.options.length === 0) return <input type="hidden" name="options" value="[]" />;
  const picked = state.options.filter((o) => state.chosen.has(o.index));
  return (
    <div className="rounded-row border border-line bg-surface-2 px-4 py-3.5">
      <input type="hidden" name="options" value={JSON.stringify(picked.map((o) => o.index))} />
      <p className="flex items-center gap-2 font-medium text-fg">
        <Sparkles aria-hidden className="size-4 text-accent" />
        Vous signez
      </p>
      <ul className="mt-2 space-y-1 text-small text-fg-2">
        <li className="flex justify-between gap-4 tabular-nums">
          <span>Devis de base</span>
          <span className="whitespace-nowrap">CHF {formatAmount(state.base.net)} HT</span>
        </li>
        {picked.map((o) => (
          <li key={o.index} className="flex justify-between gap-4 tabular-nums">
            <span className="min-w-0 break-words">Option : {o.designation}</span>
            <span className="whitespace-nowrap">CHF {formatAmount(o.total ?? 0)} HT</span>
          </li>
        ))}
        {picked.length === 0 && (
          <li>
            Sans option.{" "}
            <a href="#options" className="font-medium text-accent hover:underline">
              Revoir les options
            </a>
          </li>
        )}
      </ul>
      <p className="mt-2 flex justify-between gap-4 border-t border-line pt-2 font-semibold text-fg tabular-nums">
        <span>Total TTC</span>
        <span className="whitespace-nowrap">CHF {formatAmount(state.total.gross)}</span>
      </p>
    </div>
  );
}

/** Nombre d'options cochées, pour le texte de la case d'accord. */
export function useChosenCount() {
  const state = useOptions();
  return state?.editable ? state.chosen.size : 0;
}

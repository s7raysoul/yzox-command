"use client";

import { ArrowLeft, ArrowRight, Check, CheckCheck, Clock, Inbox, Info, TriangleAlert, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { badgeClass } from "@/components/ui/badge";
import { Button, ButtonLink, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Deadline } from "@/components/ui/deadline";
import { EmptyState } from "@/components/ui/empty-state";
import { MetaItem } from "@/components/ui/meta";
import { Notice } from "@/components/ui/notice";
import { Panel, listClass, rowClass } from "@/components/ui/panel";
import { discardProject, keepProject, snoozeProject, undoDecision, type TriageReason, type TriageResult, type TriageUndo } from "./actions";
import { count, joinFr, longDay, lowerFirst, ofName, whyText } from "./labels";
import type { TriageCard } from "./load";
import { REASON_OPTIONS, ReasonSheet } from "./reason-sheet";
import { SnoozeSheet, type SnoozeChoice } from "./snooze-sheet";
import { useFirstVisitGuide, useOncePerSession } from "./storage";
import { TriIllustration } from "./tri-illustration";
import { TriageCardView } from "./triage-card";

// Paquet de cartes du tri : un lot de 20 chantiers figé à l'ouverture (un rafraîchissement du serveur ne fait ni sauter ni
// revenir de carte), décisions appliquées tout de suite à l'écran puis confirmées par le serveur, annulables 6 secondes.

const UNDO_MS = 6000;
const EXIT_MS = 150;
// Un glissement décide au-delà de 35 % de la largeur de la carte, ou lancé à plus de 0,5 px/ms.
const SWIPE_RATIO = 0.35;
const SWIPE_SPEED = 0.5;
// Un lancer rapide doit tout de même parcourir ce chemin : un frôlement du doigt ne décide rien.
const FLING_MIN = 64;
// Déplacement minimal avant de savoir si le doigt glisse la carte ou fait défiler la page.
const SLOP = 8;
// Un second « On y va » plus rapproché vient d'un double appui : il ne garde pas la carte suivante.
const KEEP_GAP_MS = 500;
const NEXT_SHOWN = 8;
const NETWORK_ERROR = "Pas de réseau : la décision n'a pas été enregistrée.";

type Toast = {
  token: number;
  text: string;
  tone: "info" | "error";
  /** Réponse du serveur attendue : la barre reste affichée. */
  pending: boolean;
  /** Carte de la décision annulable (null : message seul). */
  card: TriageCard | null;
  undo: TriageUndo | null;
};

type Drag = {
  pointerId: number;
  x0: number;
  y0: number;
  dx: number;
  active: boolean;
  width: number;
  samples: { x: number; t: number }[];
  reduced: boolean;
};

type SheetState = { kind: "reason" | "snooze"; card: TriageCard } | null;

export type DeckProps = {
  cards: TriageCard[];
  reserve: boolean;
  today: string;
  dueCount: number;
  reserveCount: number;
  decisionsToday: { garder: number; ecarter: number; plus_tard: number };
  /** Messages communs prêts à partir (prêts ou dans le courrier). */
  readyCount: number;
  /** Tous les messages du plateau (en préparation compris). */
  trayCount: number;
  stale: boolean;
  /** Jour de la dernière collecte réussie, en mots (« 28 octobre »). */
  lastCollection: string | null;
  /** Plateau « Prêts à partir » et appels d'offres retenus, rendus par le serveur. */
  aside: React.ReactNode;
};

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Position de la carte pendant le geste ; seule l'étiquette apparaît quand l'appareil réduit les animations. */
function paintSwipe(el: HTMLElement, dx: number, width: number, reduced: boolean) {
  const progress = width > 0 ? Math.min(1, Math.abs(dx) / (width * SWIPE_RATIO)) : 0;
  el.style.setProperty("--swipe-keep", dx > 0 ? String(progress) : "0");
  el.style.setProperty("--swipe-discard", dx < 0 ? String(progress) : "0");
  el.style.transform = reduced || dx === 0 ? "" : `translateX(${dx}px) rotate(${dx / 24}deg)`;
}

/** La carte revient au centre (geste trop court, feuille des motifs fermée sans choix). */
function settle(el: HTMLElement | null) {
  if (!el) return;
  el.style.transition = prefersReducedMotion() ? "" : `transform ${EXIT_MS}ms ease-out`;
  paintSwipe(el, 0, 0, true);
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd
      aria-hidden
      className="inline-grid h-5 min-w-5 place-items-center rounded-[5px] border border-current/30 px-1 font-sans text-micro opacity-80 max-lg:hidden [&_.lucide]:size-3"
    >
      {children}
    </kbd>
  );
}

function restSentence(reserve: boolean, restToday: number, restAll: number, reserveCount: number) {
  if (reserve) return restAll > 0 ? `Encore ${restAll} dans la file.` : "Plus rien dans la file.";
  if (restToday > 0) return reserveCount > 0 ? `Encore ${restToday} aujourd'hui, ${reserveCount} en réserve.` : `Encore ${restToday} aujourd'hui.`;
  return reserveCount > 0 ? `Rien d'autre aujourd'hui, ${reserveCount} en réserve.` : "Rien d'autre aujourd'hui.";
}

export function Deck({ cards, reserve, today, dueCount, reserveCount, decisionsToday, readyCount, trayCount, stale, lastCollection, aside }: DeckProps) {
  const router = useRouter();
  const hintId = useId();
  const [batch, setBatch] = useState(cards);
  const [decided, setDecided] = useState<ReadonlySet<string>>(() => new Set());
  const [promoted, setPromoted] = useState<string | null>(null);
  const [unchecked, setUnchecked] = useState<Record<string, string[]>>({});
  const [sheet, setSheet] = useState<SheetState>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const seq = useRef(0);
  const undoWanted = useRef<number | null>(null);
  const focusNext = useRef(false);
  const decidedOnce = useRef(false);
  const cardRef = useRef<HTMLElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const lastKeepAt = useRef(-Infinity);
  // Carte glissée en train de sortir : elle est encore la courante, la barre et les raccourcis attendent son départ.
  const leaving = useRef(false);
  const [guideVisible, dismissGuide] = useFirstVisitGuide();

  // Les cartes du lot prennent leurs données les plus récentes ; une carte décidée ailleurs garde sa dernière version.
  const latest = new Map(cards.map((c) => [c.projectId, c]));
  const open = batch.map((c) => latest.get(c.projectId) ?? c).filter((c) => !decided.has(c.projectId));
  const stack = promoted ? [...open.filter((c) => c.projectId === promoted), ...open.filter((c) => c.projectId !== promoted)] : open;
  const current = stack[0] ?? null;
  const position = batch.length - open.length + 1;

  // Compteurs : une décision pas encore prise en compte par le serveur (carte encore dans sa liste) est déjà déduite.
  const stillListed = cards.filter((c) => decided.has(c.projectId));
  const dueNow = Math.max(0, dueCount - stillListed.filter((c) => c.dueToday).length);
  const restToday = Math.max(0, dueNow - open.filter((c) => c.dueToday).length);
  const restAll = Math.max(0, dueCount + reserveCount - stillListed.length - open.length);
  const rest = restSentence(reserve, restToday, restAll, reserveCount);
  const intro = current
    ? `Chantier ${position} sur ${batch.length}${reserve ? ", réserve comprise" : ""}. ${rest}`
    : batch.length > 0
      ? rest
      : !reserve && reserveCount > 0
        ? `${count(reserveCount, "chantier", "chantiers")} en réserve.`
        : null;

  const checkedIds = (card: TriageCard) => card.companies.filter((c) => !c.sent && !(unchecked[card.projectId] ?? []).includes(c.id)).map((c) => c.id);
  const currentChecked = new Set(current ? checkedIds(current) : []);
  const lead = current ? (current.companies.find((c) => currentChecked.has(c.id)) ?? current.companies[0] ?? null) : null;
  const messageCard = current?.kind === "enquete";
  const mailNoticeWanted = Boolean(messageCard && current?.channel === "email" && lead && !lead.canSend);
  const mailNoticeAllowed = useOncePerSession("yzox:tri-envoi", mailNoticeWanted);
  const tender = current?.kind === "appel_offres";
  const noneChecked = currentChecked.size === 0;

  const toggle = (card: TriageCard, companyId: string) =>
    setUnchecked((prev) => {
      const list = prev[card.projectId] ?? [];
      return { ...prev, [card.projectId]: list.includes(companyId) ? list.filter((id) => id !== companyId) : [...list, companyId] };
    });

  // Après chaque décision : nombre de chantiers du jour sur l'icône de l'application (navigateurs qui le permettent).
  useEffect(() => {
    if (!decidedOnce.current) return;
    const nav = navigator as Navigator & { setAppBadge?: (count?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    try {
      void (dueNow > 0 ? nav.setAppBadge?.(dueNow) : nav.clearAppBadge?.())?.catch(() => {});
    } catch {
      // Pastille non prise en charge : rien à faire.
    }
  }, [dueNow]);

  // Le focus suit la carte courante après une décision, une annulation ou « À suivre » (ou la fin du tri).
  const currentId = current?.projectId ?? null;
  useEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    const target = cardRef.current ?? endRef.current;
    if (!target) return;
    target.focus({ preventScroll: true });
    if (target.getBoundingClientRect().top < 0) target.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [currentId]);

  // La barre « Annuler » reste 6 secondes après la réponse du serveur.
  useEffect(() => {
    if (!toast || toast.pending) return;
    const token = toast.token;
    const timer = window.setTimeout(() => setToast((cur) => (cur?.token === token ? null : cur)), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function runUndo(card: TriageCard, undo: TriageUndo) {
    const token = ++seq.current;
    setToast({ token, text: "Annulation…", tone: "info", pending: true, card: null, undo: null });
    let result: { error?: string; message?: string };
    try {
      result = await undoDecision(undo);
    } catch {
      result = { error: "Pas de réseau : l'annulation n'a pas été enregistrée." };
    }
    if (result.error) {
      setToast({ token, text: result.error, tone: "error", pending: false, card: null, undo: null });
      return;
    }
    setDecided((prev) => {
      const next = new Set(prev);
      next.delete(card.projectId);
      return next;
    });
    // Une carte d'un lot déjà terminé revient en tête du nouveau.
    setBatch((prev) => (prev.some((c) => c.projectId === card.projectId) ? prev : [card, ...prev]));
    setPromoted(card.projectId);
    focusNext.current = true;
    setToast({ token, text: result.message ?? "Décision annulée.", tone: "info", pending: false, card: null, undo: null });
  }

  /** Décision appliquée tout de suite (carte suivante), puis confirmée ; en cas d'échec, la carte revient en tête. */
  function decide(card: TriageCard, optimistic: string, run: () => Promise<TriageResult>) {
    const token = ++seq.current;
    const id = card.projectId;
    decidedOnce.current = true;
    focusNext.current = true;
    setDecided((prev) => new Set(prev).add(id));
    setPromoted((p) => (p === id ? null : p));
    setToast({ token, text: optimistic, tone: "info", pending: true, card, undo: null });
    void run()
      .catch((): TriageResult => ({ error: NETWORK_ERROR }))
      .then((result) => {
        if (result.error) {
          setDecided((prev) => {
            const next = new Set(prev);
            next.delete(id);
            return next;
          });
          setPromoted(id);
          focusNext.current = true;
          setToast({ token, text: result.error, tone: "error", pending: false, card: null, undo: null });
          return;
        }
        const undo = result.undo ?? null;
        // « Annuler » touché avant la réponse : l'annulation part dès qu'elle est possible.
        if (undoWanted.current === token) {
          undoWanted.current = null;
          if (undo) void runUndo(card, undo);
          return;
        }
        setToast((cur) => (cur?.token === token ? { ...cur, text: result.message ?? optimistic, pending: false, undo } : cur));
      });
  }

  /** Renvoie false quand l'appui est ignoré, pour que le glissement ramène sa carte au centre. */
  function keep(card: TriageCard): boolean {
    const ids = checkedIds(card);
    // Double appui, ou bouton touché pendant la sortie d'un glissement : une seule décision part.
    const now = performance.now();
    if (ids.length === 0 || leaving.current || now - lastKeepAt.current < KEEP_GAP_MS) return false;
    lastKeepAt.current = now;
    const text = card.kind === "appel_offres" ? "Gardé : l'offre est à préparer." : "Gardé : préparation du message.";
    decide(card, text, () => keepProject(card.projectId, ids));
    return true;
  }

  function discard(card: TriageCard, reason: TriageReason, note: string | null) {
    const label = REASON_OPTIONS.find((option) => option.value === reason)?.label;
    decide(card, label ? `Écarté : ${lowerFirst(label)}.` : "Écarté.", () => discardProject(card.projectId, reason, note));
  }

  function snooze(card: TriageCard, choice: SnoozeChoice) {
    const text = choice.permit ? "Reporté au permis délivré." : `Reporté au ${longDay(choice.until ?? today, today)}.`;
    decide(card, text, () => snoozeProject(card.projectId, choice));
  }

  function openSheet(kind: "reason" | "snooze", card: TriageCard) {
    if (!leaving.current) setSheet({ kind, card });
  }

  const canUndo = Boolean(toast?.card && toast.tone === "info" && (toast.undo || toast.pending));

  function undoLast() {
    if (!toast?.card || !canUndo) return;
    if (toast.pending) {
      undoWanted.current = toast.token;
      setToast({ ...toast, text: "Annulation…", card: null });
    } else if (toast.undo) {
      void runUndo(toast.card, toast.undo);
    }
  }

  function bringForward(projectId: string) {
    setPromoted(projectId);
    focusNext.current = true;
  }

  function continueBatch() {
    setBatch(cards.filter((c) => !decided.has(c.projectId)));
    setPromoted(null);
    focusNext.current = true;
  }

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])")) return;
    if (sheet || document.querySelector("dialog[open]")) return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (key === "z") {
      if (canUndo) {
        event.preventDefault();
        undoLast();
      }
      return;
    }
    if (!current) return;
    if (key === "ArrowRight" || key === "g") {
      event.preventDefault();
      keep(current);
    } else if (key === "ArrowLeft" || key === "e") {
      event.preventDefault();
      openSheet("reason", current);
    } else if (key === "p") {
      event.preventDefault();
      openSheet("snooze", current);
    } else if (key === "Enter" && (target === document.body || target === cardRef.current)) {
      event.preventDefault();
      router.push(`/projets/${current.projectId}`);
    }
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  // Glissement horizontal (Pointer Events) : à droite on garde, à gauche la feuille des motifs s'ouvre.
  function onPointerDown(event: React.PointerEvent<HTMLElement>) {
    // À la souris, la carte reste sélectionnable : boutons et raccourcis suffisent.
    if (!event.isPrimary || event.button !== 0 || event.pointerType === "mouse" || leaving.current || !current) return;
    if ((event.target as Element).closest("a, button, input, textarea, select, label, summary")) return;
    drag.current = {
      pointerId: event.pointerId,
      x0: event.clientX,
      y0: event.clientY,
      dx: 0,
      active: false,
      width: event.currentTarget.offsetWidth,
      samples: [{ x: event.clientX, t: event.timeStamp }],
      reduced: prefersReducedMotion(),
    };
  }

  function onPointerMove(event: React.PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || event.pointerId !== d.pointerId) return;
    const dx = event.clientX - d.x0;
    const dy = event.clientY - d.y0;
    const el = event.currentTarget;
    if (!d.active) {
      if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
      // Mouvement plutôt vertical : c'est un défilement, la carte ne bouge pas.
      if (Math.abs(dy) >= Math.abs(dx)) {
        drag.current = null;
        return;
      }
      d.active = true;
      el.setPointerCapture(event.pointerId);
      el.style.transition = "none";
      el.style.userSelect = "none";
      window.getSelection()?.removeAllRanges();
    }
    d.dx = dx;
    d.samples = [...d.samples, { x: event.clientX, t: event.timeStamp }].filter((s) => event.timeStamp - s.t <= 100);
    paintSwipe(el, dx, d.width, d.reduced);
  }

  function onPointerUp(event: React.PointerEvent<HTMLElement>) {
    const d = drag.current;
    // Un autre doigt (ou la paume) qui se lève ne termine pas le geste en cours.
    if (!d || event.pointerId !== d.pointerId) return;
    drag.current = null;
    if (!d.active || !current) return;
    const el = event.currentTarget;
    el.style.userSelect = "";
    const first = d.samples[0];
    const last = d.samples[d.samples.length - 1];
    const speed = first && last && last.t > first.t ? (last.x - first.x) / (last.t - first.t) : 0;
    const flung = Math.abs(speed) > SWIPE_SPEED && Math.sign(speed) === Math.sign(d.dx) && Math.abs(d.dx) >= FLING_MIN;
    const direction = d.dx > 0 ? 1 : -1;
    if ((Math.abs(d.dx) < d.width * SWIPE_RATIO && !flung) || (direction > 0 && noneChecked)) return settle(el);

    const card = current;
    const then = () => {
      leaving.current = false;
      if (direction < 0) openSheet("reason", card);
      // Un « On y va » trop rapproché du précédent est ignoré : la carte lancée revient au centre au lieu de rester hors de l'écran.
      else if (!keep(card)) settle(el);
    };
    if (d.reduced) {
      paintSwipe(el, 0, 0, true);
      return then();
    }
    leaving.current = true;
    el.style.transition = `transform ${EXIT_MS}ms ease-in`;
    el.style.transform = `translateX(${direction * (d.width * 1.2 + 40)}px) rotate(${direction * 12}deg)`;
    window.setTimeout(then, EXIT_MS);
  }

  function onPointerCancel(event: React.PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || event.pointerId !== d.pointerId) return;
    drag.current = null;
    if (d.active) {
      event.currentTarget.style.userSelect = "";
      settle(event.currentTarget);
    }
  }

  const decisions = [
    decisionsToday.garder > 0 && count(decisionsToday.garder, "gardé", "gardés"),
    decisionsToday.ecarter > 0 && count(decisionsToday.ecarter, "écarté", "écartés"),
    decisionsToday.plus_tard > 0 && `${decisionsToday.plus_tard} plus tard`,
  ].filter((part): part is string => Boolean(part));
  const continueLabel = reserve ? restAll : restToday;
  const continueAction =
    continueLabel > 0 ? (
      <Button variant={trayCount > 0 ? "secondary" : "primary"} onClick={continueBatch}>
        Continuer ({continueLabel})
      </Button>
    ) : !reserve && reserveCount > 0 ? (
      <ButtonLink href="/tri?reserve=1" variant={trayCount > 0 ? "secondary" : "primary"}>
        Continuer avec la réserve ({reserveCount})
      </ButtonLink>
    ) : null;
  const next = stack.slice(1, 1 + NEXT_SHOWN);

  return (
    <div className="space-y-6 lg:space-y-8">
      <div className="space-y-4">
        <header>
          <div className="flex items-start justify-between gap-3">
            <h1 className="font-display text-page-sm text-fg lg:text-page">Tri des chantiers</h1>
            {readyCount > 0 && (
              <a href="#prets" className="-my-1 inline-flex h-10 shrink-0 items-center rounded-full">
                <span className={badgeClass("signal")}>{count(readyCount, "prêt", "prêts")} à partir</span>
              </a>
            )}
          </div>
          {intro && <p className="mt-1.5 text-muted tabular-nums">{intro}</p>}
        </header>

        {stale && (
          <Notice tone="warning" icon={<TriangleAlert aria-hidden />}>
            {lastCollection ? `Dernière collecte le ${lastCollection}` : "Aucune collecte réussie pour l'instant"} : des chantiers récents manquent
            peut-être.
          </Notice>
        )}
        {mailNoticeWanted && mailNoticeAllowed && lead && (
          <Notice icon={<Info aria-hidden />}>
            Vos e-mails s&apos;ouvriront dans votre messagerie : l&apos;envoi depuis l&apos;application n&apos;est pas configuré.{" "}
            <Link href={`/entreprises/${lead.id}`} className="font-medium text-accent hover:underline">
              Configurer l&apos;envoi
            </Link>
          </Notice>
        )}
        {messageCard && lead && lead.missing.length > 0 && (
          <Notice tone="warning" icon={<TriangleAlert aria-hidden />}>
            Il manque {joinFr(lead.missing)} {ofName(lead.name)} : vos messages contiendront « [à compléter] ».{" "}
            <Link href={`/entreprises/${lead.id}`} className="font-medium underline">
              Compléter la fiche
            </Link>
          </Notice>
        )}
        {guideVisible && batch.length > 0 && (
          <section aria-label="Comment trier" className="flex flex-col items-center gap-4 rounded-panel border border-line bg-surface p-5 sm:flex-row lg:p-6">
            <TriIllustration name="guide" />
            <div className="min-w-0 flex-1 space-y-3 text-center sm:text-left">
              {/* Le glissement n'existe qu'au doigt et au stylet : à la souris, le guide n'en parle pas. */}
              <p className="text-fg-2">
                Trois gestes : « On y va »<span className="pointer-fine:hidden"> (ou glissez à droite)</span>, « Écarter »
                <span className="pointer-fine:hidden"> (ou glissez à gauche)</span>, « Plus tard ». Rien ne part sans votre confirmation.
              </p>
              <Button onClick={dismissGuide}>Compris</Button>
            </div>
          </section>
        )}
      </div>

      {/* Téléphone : sans boîte de grille, la barre collée dépend de toute la page du tri et reste au-dessus des onglets même quand la carte commence bas (guide, avis). */}
      <div className="grid gap-8 max-lg:contents lg:grid-cols-12 lg:items-start">
        <div className="max-lg:contents lg:col-span-7">
          {current ? (
            <section
              key={current.projectId}
              ref={cardRef}
              tabIndex={-1}
              aria-label={`Chantier ${position} sur ${batch.length} : ${current.heading}`}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerCancel}
              className="relative scroll-mt-20 touch-pan-y overflow-clip rounded-panel border border-line-strong bg-surface will-change-transform lg:rounded-b-none lg:border-b-0"
            >
              <span
                aria-hidden
                style={{ opacity: "var(--swipe-keep, 0)" }}
                className="pointer-events-none absolute top-3 left-3 z-10 inline-flex h-8 items-center gap-1.5 rounded-full bg-accent px-3 text-small font-semibold text-on-solid [&_.lucide]:size-4"
              >
                <Check aria-hidden />
                {tender ? "On répond" : "On y va"}
              </span>
              <span
                aria-hidden
                style={{ opacity: "var(--swipe-discard, 0)" }}
                className="pointer-events-none absolute top-3 right-3 z-10 inline-flex h-8 items-center gap-1.5 rounded-full bg-surface-2 px-3 text-small font-semibold text-fg-2 ring-1 ring-line [&_.lucide]:size-4"
              >
                <X aria-hidden />
                Écarter
              </span>
              <TriageCardView card={current} today={today} checked={currentChecked} onToggle={(id) => toggle(current, id)} />
            </section>
          ) : batch.length > 0 ? (
            <div ref={endRef} tabIndex={-1} className="rounded-panel border border-line bg-surface pt-8">
              <div className="flex justify-center">
                <TriIllustration
                  name="termine"
                  fallback={
                    <span className="grid size-12 place-items-center rounded-full bg-surface-2 text-muted [&_.lucide]:size-[22px]">
                      <CheckCheck aria-hidden />
                    </span>
                  }
                />
              </div>
              <EmptyState
                title="Tri terminé"
                className="pt-4"
                action={
                  trayCount > 0 || continueAction ? (
                    <>
                      {trayCount > 0 && (
                        <a href="#prets" className={buttonClass({ variant: "primary" })}>
                          Voir {trayCount > 1 ? `les ${trayCount} messages` : "le message"}
                        </a>
                      )}
                      {continueAction}
                    </>
                  ) : undefined
                }
              >
                {decisions.length > 0 ? `Aujourd'hui : ${decisions.join(", ")}.` : "Aucune décision aujourd'hui."}
              </EmptyState>
            </div>
          ) : (
            <div ref={endRef} tabIndex={-1} className="rounded-panel border border-line bg-surface pt-8">
              <div className="flex justify-center">
                <TriIllustration
                  name="vide"
                  fallback={
                    <span className="grid size-12 place-items-center rounded-full bg-surface-2 text-muted [&_.lucide]:size-[22px]">
                      <Inbox aria-hidden />
                    </span>
                  }
                />
              </div>
              <EmptyState
                title="Rien à trier pour l'instant"
                className="pt-4"
                action={
                  !reserve && reserveCount > 0 ? <ButtonLink href="/tri?reserve=1">Continuer avec la réserve ({reserveCount})</ButtonLink> : undefined
                }
              >
                Les nouveaux chantiers pertinents arrivent après la collecte du matin.
                {stale && ` ${lastCollection ? `Dernière collecte le ${lastCollection}` : "Aucune collecte réussie pour l'instant"}. Lancez-la depuis l'accueil.`}
              </EmptyState>
            </div>
          )}

          {/* Téléphone : barre collée au-dessus des onglets ; ordinateur : au bas de la carte, collée au bas de l'écran quand la carte dépasse. */}
          <div className="sticky bottom-[calc(var(--tab-bar-height)+1px+env(safe-area-inset-bottom))] z-20 -mx-5 flex flex-col lg:bottom-0 lg:mx-0 lg:bg-bg lg:pb-4">
            <div aria-live="polite" className="lg:order-last">
              {toast && (
                <div
                  className={cn(
                    "flex min-h-12 items-center gap-3 border-t border-line bg-surface-2 px-5 py-1.5 lg:mt-3 lg:rounded-control lg:border lg:pr-2",
                    !current && "max-lg:border-b",
                  )}
                >
                  <p className={cn("min-w-0 flex-1 text-small", toast.tone === "error" ? "text-danger" : "text-fg-2")}>{toast.text}</p>
                  {canUndo && (
                    <Button variant="ghost" size="sm" icon={<Undo2 aria-hidden />} aria-keyshortcuts="Z" onClick={undoLast}>
                      Annuler
                      <Kbd>Z</Kbd>
                    </Button>
                  )}
                </div>
              )}
            </div>
            {current && (
              <div className="border-t border-line bg-surface px-5 py-3 lg:rounded-b-panel lg:border lg:border-line-strong lg:border-t-line">
                <div className="grid grid-cols-[1fr_1fr_1.3fr] gap-2">
                  <Button
                    className="h-12 max-lg:gap-1.5 max-lg:px-2 max-lg:text-small"
                    icon={<X className="lg:hidden" aria-hidden />}
                    aria-keyshortcuts="ArrowLeft E"
                    onClick={() => openSheet("reason", current)}
                  >
                    <Kbd>
                      <ArrowLeft aria-hidden />
                    </Kbd>
                    Écarter
                  </Button>
                  <Button
                    className="h-12 max-lg:gap-1.5 max-lg:px-2 max-lg:text-small"
                    icon={<Clock className="lg:hidden" aria-hidden />}
                    aria-keyshortcuts="P"
                    onClick={() => openSheet("snooze", current)}
                  >
                    <Kbd>P</Kbd>
                    Plus tard
                  </Button>
                  <Button
                    variant="primary"
                    className="h-12 max-lg:gap-1.5 max-lg:px-2 max-lg:text-small"
                    icon={<Check className="lg:hidden" aria-hidden />}
                    aria-keyshortcuts="ArrowRight G"
                    disabled={noneChecked}
                    aria-describedby={noneChecked ? hintId : undefined}
                    onClick={() => keep(current)}
                  >
                    <Kbd>
                      <ArrowRight aria-hidden />
                    </Kbd>
                    {tender ? "On répond" : "On y va"}
                  </Button>
                </div>
                {noneChecked && (
                  <p id={hintId} className="mt-2 text-small text-muted">
                    Choisissez au moins une entreprise.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="min-w-0 space-y-8 max-lg:mt-8 lg:col-span-5">
          {next.length > 0 && (
            <Panel title="À suivre" flush className="max-lg:hidden">
              <ul className={listClass}>
                {next.map((card) => (
                  <li key={card.projectId}>
                    {/* Colonne étroite : le résumé a toute la largeur, l'échéance passe à droite de la commune. */}
                    <button type="button" onClick={() => bringForward(card.projectId)} className={cn(rowClass, "w-full text-left")}>
                      <span className="block min-w-0 flex-1 space-y-1">
                        <span className="block truncate font-medium text-fg">{card.heading}</span>
                        <span className="flex min-w-0 items-center justify-between gap-3 text-small text-muted">
                          <MetaItem kind="place">{[card.commune, card.canton].filter(Boolean).join(", ")}</MetaItem>
                          <Deadline
                            date={card.kind === "appel_offres" ? (card.offerDeadline ?? card.windowEnd) : card.windowEnd}
                            label={card.kind === "appel_offres" ? "Délai d'offre" : "Fin d'enquête"}
                            today={today}
                          />
                        </span>
                        {card.reasons.length > 0 && <span className="line-clamp-2 text-small text-fg-2">{whyText(card.reasons)}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          {aside}
        </div>
      </div>

      <ReasonSheet
        open={sheet?.kind === "reason"}
        tender={sheet?.card.kind === "appel_offres"}
        onClose={() => {
          setSheet(null);
          settle(cardRef.current);
        }}
        onChoose={(reason, note) => {
          const card = sheet?.card;
          setSheet(null);
          if (card) discard(card, reason, note);
        }}
      />
      <SnoozeSheet
        open={sheet?.kind === "snooze"}
        today={today}
        inquiryEnd={sheet?.card.kind === "enquete" ? sheet.card.windowEnd : null}
        permit={sheet?.card.source === "vd_camac" && sheet.card.kind === "enquete"}
        onClose={() => setSheet(null)}
        onChoose={(choice) => {
          const card = sheet?.card;
          setSheet(null);
          if (card) snooze(card, choice);
        }}
      />
    </div>
  );
}

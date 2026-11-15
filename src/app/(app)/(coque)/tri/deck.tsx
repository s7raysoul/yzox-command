"use client";

import { ArrowLeft, ArrowRight, Check, CheckCheck, Clock, Inbox, Info, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { Badge, badgeClass } from "@/components/ui/badge";
import { BarrePouce, BarrePouceMessage, barrePouceClass } from "@/components/ui/barre-pouce";
import { Button, ButtonLink, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Deadline } from "@/components/ui/deadline";
import { Sheet } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { MetaItem } from "@/components/ui/meta";
import { Metre } from "@/components/ui/metre";
import { Notice } from "@/components/ui/notice";
import { Panel, listClass, rowClass } from "@/components/ui/panel";
import { manquesTexte } from "@/companies/fiche";
import { triProgress } from "@/today/rules";
import type { TriDecision } from "@/today/types";
import { ailleursChantiers, pourEntreprises, type Liasse } from "@/triage/liasses";
import { whyText } from "@/triage/priority";
import { LienToutes } from "@/app/(app)/shell/entreprise-choix";
import { discardProject, keepProject, snoozeProject, undoDecision, undoLiasse, type TriageReason, type TriageResult, type TriageUndo } from "./actions";
import { count, joinFr, longDay, ofName } from "@/app/(app)/tri/labels";
import { LiassesEntree, type LiasseSceau } from "./liasses-sheet";
import type { DernierMotif, TriageCard, TriageDecisions } from "./load";
import { ReasonSheet, SANS_ICONE_ETROIT, reasonLabel } from "./reason-sheet";
import { SnoozeSheet, type SnoozeChoice } from "./snooze-sheet";
import { useFirstVisitGuide, useOncePerSession } from "./storage";
import { TriIllustration } from "./tri-illustration";
import { TriageCardView, cardHeading, suivanteParts } from "./triage-card";

// Paquet de cartes du tri : un lot de 20 chantiers figé à l'ouverture (un rafraîchissement du serveur ne fait ni sauter ni
// revenir de carte), décisions appliquées tout de suite à l'écran puis confirmées par le serveur, annulables 6 secondes.
// Au téléphone, une carte tient dans un écran : les décisions sont dans la barre du pouce, fixe au-dessus des onglets.

const UNDO_MS = 6000;
const EXIT_MS = 150;
// Un glissement décide au-delà de 35 % de la largeur de la carte, ou lancé à plus de 0,5 px/ms.
const SWIPE_RATIO = 0.35;
const SWIPE_SPEED = 0.5;
// Un lancer rapide doit tout de même parcourir ce chemin : un frôlement du doigt ne décide rien.
const FLING_MIN = 64;
// Déplacement minimal avant de savoir si le doigt glisse la carte ou fait défiler la page.
const SLOP = 8;
// Un second « Garder » plus rapproché vient d'un double appui : il ne garde pas la carte suivante.
const KEEP_GAP_MS = 500;
const NEXT_SHOWN = 8;
const NETWORK_ERROR = "Pas de réseau : la décision n'a pas été enregistrée.";
// À la souris, la touche s'ajoute au libellé : « Plus tard » et « P » tiennent dans un tiers de la colonne de la carte (147 px
// à 1280 px) avec 12 px de marge au lieu de 16.
const KBD_PLACE = "lg:px-3";

type Toast = {
  token: number;
  text: string;
  tone: "info" | "error";
  /** Réponse du serveur attendue : le message reste affiché. */
  pending: boolean;
  /** Carte de la décision annulable (null : message seul). */
  card: TriageCard | null;
  undo: TriageUndo | null;
  /** Visa de liasse annulable (« Annuler » appelle undoLiasse). */
  liasse: string | null;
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

/** Avis de « À vérifier » : ce qui concerne la carte courante, puis l'écran ; neutral pour l'envoi (rien à vérifier). */
type Avis = { key: string; tone: "warning" | "neutral"; content: React.ReactNode };

export type DeckProps = {
  cards: TriageCard[];
  /** Identifiants de ?carte= : quand ils changent, le lot repart des cartes du serveur (ces chantiers en tête). */
  cartes: string[];
  reserve: boolean;
  today: string;
  /** Décomptes du jour (day_counts, comme la pastille) : décisions carte par carte, pile du jour encore à trier, réserve. */
  decidedCount: number;
  dueCount: number;
  reserveCount: number;
  /** Chantiers du jour dans les liasses à viser (triage_en_liasse). */
  enLiasse: number;
  /** Liasses du jour (grouperLiasses), sans les chantiers mis en tête par ?carte=. */
  liasses: Liasse[];
  /** Sceaux des entreprises, pour les lignes d'une liasse ouverte. */
  sceaux: LiasseSceau[];
  /** Ce que la ligne des liasses affiche : chantiers du jour, pile, et le compteur du Tri (triageAViser, comme la pastille). */
  liasseCounts: { due: number; pile: number; aViser: { liasses: number; cartes: number; total: number } };
  decisionsToday: TriageDecisions;
  /** Motif du dernier écartement du jour, proposé en tête de la feuille des motifs. */
  dernierMotif: DernierMotif | null;
  /** Choses à faire ailleurs dans la journée (le tri mis à part). */
  otherCount: number;
  /** Messages communs prêts à partir (prêts ou dans le courrier). */
  readyCount: number;
  /** Tous les messages du plateau (en préparation compris). */
  trayCount: number;
  stale: boolean;
  /** Jour de la dernière collecte réussie, en mots (« 28 octobre ») et court (« 28 oct. »). */
  lastCollection: { long: string; short: string } | null;
  /** Plateau « Prêts à partir » et appels d'offres gardés, rendus par le serveur. */
  aside: React.ReactNode;
  /** Entreprise choisie sur cet appareil (Tri filtré), nom court ; null : toutes les entreprises. */
  entreprise: { id: string; short: string } | null;
  /** Chantiers du jour des autres entreprises (triage_due de toutes moins celui de l'entreprise) ; null sans entreprise. */
  ailleursDuJour: number | null;
};

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Vibration de 8 ms à chaque décision, sans réglage ; absente (iPhone) ou refusée par le navigateur : rien ne se passe. */
function buzz() {
  try {
    navigator.vibrate?.(8);
  } catch {
    // Vibration refusée par le navigateur : la décision reste prise.
  }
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

/**
 * « Suivante » : le lieu se tronque, jamais le mot court de l'échéance (« J-3 ») ; la phrase entière est lue et en title.
 * Un appui fait passer la carte courante en fin de lot, sans décision.
 */
function Suivante({ card, today, onClick }: { card: TriageCard; today: string; onClick: () => void }) {
  const s = suivanteParts(card, today);
  return (
    <button
      type="button"
      onClick={onClick}
      title={`Suivante : ${s.complet}`}
      className="mt-2 flex h-11 w-full items-center justify-between gap-3 border-b border-dashed border-line px-1 text-left"
    >
      <span className="sr-only">Suivante : {s.complet}</span>
      <span aria-hidden className="flex min-w-0 text-fg-2">
        <span className="truncate">Suivante : {s.lieu}</span>
        {s.court && <span className="shrink-0 whitespace-pre">, {s.court}</span>}
      </span>
      <span className="shrink-0 font-medium text-accent">Voir</span>
    </button>
  );
}

/** Signataire probable : meilleur score, puis ordre alphabétique (comme keepProject), quel que soit l'ordre des interrupteurs. */
function signataire<T extends { score: number; name: string }>(companies: readonly T[]): T | null {
  return [...companies].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "fr"))[0] ?? null;
}

/**
 * Décisions de cette page que le serveur ne compte pas encore (leur carte est toujours dans sa liste), dans l'ordre où elles
 * ont été prises : elles s'ajoutent au mètre ; une annulation retire la sienne.
 */
function pendingDecisions(decided: ReadonlyMap<string, TriDecision>, stillListed: TriageCard[]) {
  const listed = new Set(stillListed.map((c) => c.projectId));
  return Array.from(decided).flatMap(([id, decision]) => (listed.has(id) ? [decision] : []));
}

export function Deck({
  cards,
  cartes,
  reserve,
  today,
  decidedCount,
  dueCount,
  reserveCount,
  enLiasse,
  liasses,
  sceaux,
  liasseCounts,
  decisionsToday,
  dernierMotif,
  otherCount,
  readyCount,
  trayCount,
  stale,
  lastCollection,
  aside,
  entreprise,
  ailleursDuJour,
}: DeckProps) {
  const router = useRouter();
  const hintId = useId();
  const [batch, setBatch] = useState(cards);
  // Décisions prises sur cette page, dans l'ordre (l'ordre d'insertion de la Map est celui des segments du mètre).
  const [decided, setDecided] = useState<ReadonlyMap<string, TriDecision>>(() => new Map());
  const [promoted, setPromoted] = useState<string | null>(null);
  const [unchecked, setUnchecked] = useState<Record<string, string[]>>({});
  const [sheet, setSheet] = useState<SheetState>(null);
  // Carte de la dernière feuille ouverte : son avis reste affiché pendant la sortie de la feuille (150 ms), sans saut.
  const [carteFeuille, setCarteFeuille] = useState<TriageCard | null>(null);
  const [avisOpen, setAvisOpen] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [dernier, setDernier] = useState(dernierMotif);
  // Case du mètre remplie par la dernière décision de cette page : elle se remplit d'un cran ; une annulation l'efface.
  const [cran, setCran] = useState<number | null>(null);
  // ?carte= changé (chantiers retirés d'un visa, « Voir » d'un installateur) : le lot repart des cartes du serveur, sans
  // remonter le paquet, pour garder le message du visa et son « Annuler ».
  const cartesKey = cartes.join(",");
  const [batchCartes, setBatchCartes] = useState(cartesKey);
  if (batchCartes !== cartesKey) {
    setBatchCartes(cartesKey);
    setBatch(cards.filter((c) => !decided.has(c.projectId)));
    setPromoted(null);
  }
  const seq = useRef(0);
  const undoWanted = useRef<number | null>(null);
  const focusNext = useRef(false);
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
  const next = stack[1] ?? null;
  const position = batch.length - open.length + 1;

  // Compteurs : une décision pas encore prise en compte par le serveur (carte encore dans sa liste) est déjà déduite.
  const stillListed = cards.filter((c) => decided.has(c.projectId));
  const dueNow = Math.max(0, dueCount - stillListed.filter((c) => c.dueToday).length);
  const restToday = Math.max(0, dueNow - open.filter((c) => c.dueToday).length);
  const restAll = Math.max(0, dueCount + reserveCount - stillListed.length - open.length);
  const pending = pendingDecisions(decided, stillListed);
  const progress = triProgress({
    decided: decidedCount + pending.length,
    due: dueNow,
    segments: [...decisionsToday.segments, ...pending],
    closingSoon: 0,
    missed: 0,
    reserve: reserveCount,
    today,
  });
  // « 3 sur 20 » : la place de la carte dans le lot du jour (comme le Mètre) ; au-delà des 20, dans le lot affiché.
  const counter = current ? (progress.remaining > 0 ? `${progress.done + 1} sur ${progress.target}` : `${position} sur ${batch.length}`) : null;

  const checkedIds = (card: TriageCard) => card.companies.filter((c) => !c.sent && !(unchecked[card.projectId] ?? []).includes(c.id)).map((c) => c.id);
  const currentChecked = new Set(current ? checkedIds(current) : []);
  // L'entreprise choisie passe en tête des interrupteurs (Tri filtré) sans devenir pour autant celle qui signe.
  const lead = current ? (signataire(current.companies.filter((c) => currentChecked.has(c.id))) ?? signataire(current.companies)) : null;
  const messageCard = current?.kind === "enquete";
  const mailNoticeWanted = Boolean(messageCard && current?.channel === "email" && lead && !lead.canSend);
  const mailNoticeAllowed = useOncePerSession("yzox:tri-envoi", mailNoticeWanted);
  const noneChecked = currentChecked.size === 0;

  const toggle = (card: TriageCard, companyId: string) =>
    setUnchecked((prev) => {
      const list = prev[card.projectId] ?? [];
      return { ...prev, [card.projectId]: list.includes(companyId) ? list.filter((id) => id !== companyId) : [...list, companyId] };
    });

  // « À vérifier » : ce qui concerne la carte courante, puis l'écran ; la pastille de la ligne du titre en dit le nombre.
  const avis: Avis[] = [];
  if (current?.installateur) {
    avis.push({
      key: "installateur",
      tone: "warning",
      content: `L'auteur publié, ${current.installateur}, est peut-être l'installateur : vérifiez avant de garder.`,
    });
  }
  if (current?.contacted) avis.push({ key: "contact", tone: "warning", content: current.contacted });
  const drafts = current ? current.companies.filter((c) => c.draft && !c.sent).map((c) => c.shortName) : [];
  if (drafts.length > 0) avis.push({ key: "brouillon", tone: "warning", content: `Brouillon déjà prêt pour ${joinFr(drafts)}` });
  if (messageCard && lead && lead.missing.length > 0) {
    avis.push({
      key: "fiche",
      tone: "warning",
      content: (
        <>
          Il manque {manquesTexte(lead.missing)} {ofName(lead.shortName)} : vos messages auraient des trous.{" "}
          {/* 44 px de cible ; la marge négative garde l'interligne du paragraphe. */}
          <Link href="/entreprises/feuille?depuis=tri" className="-my-3 inline-flex min-h-11 items-center font-medium text-accent">
            Remplir la feuille
          </Link>
        </>
      ),
    });
  }
  if (mailNoticeWanted && mailNoticeAllowed && lead) {
    avis.push({
      key: "envoi",
      tone: "neutral",
      content: (
        <>
          Vos e-mails s&apos;ouvriront dans votre messagerie : l&apos;envoi depuis l&apos;application n&apos;est pas configuré.{" "}
          <Link href={`/entreprises/${lead.id}`} className="font-medium text-accent">
            Configurer l&apos;envoi
          </Link>
        </>
      ),
    });
  }
  if (stale) {
    avis.push({
      key: "collecte",
      tone: "warning",
      content: `${lastCollection ? `Dernière collecte le ${lastCollection.long}` : "Aucune collecte réussie pour l'instant"} : des chantiers récents manquent peut-être.`,
    });
  }

  // Le focus suit la carte courante après une décision, une annulation, « Suivante » ou « À suivre » (ou la fin du tri).
  const currentId = current?.projectId ?? null;
  useEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    const target = cardRef.current ?? endRef.current;
    if (!target) return;
    target.focus({ preventScroll: true });
    if (target.getBoundingClientRect().top < 0) target.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [currentId]);

  // Le message de la barre reste 6 secondes après la réponse du serveur.
  useEffect(() => {
    if (!toast || toast.pending) return;
    const token = toast.token;
    const timer = window.setTimeout(() => setToast((cur) => (cur?.token === token ? null : cur)), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function runUndo(card: TriageCard, undo: TriageUndo) {
    const token = ++seq.current;
    setToast({ token, text: "Annulation…", tone: "info", pending: true, card: null, undo: null, liasse: null });
    let result: { error?: string; message?: string };
    try {
      result = await undoDecision(undo);
    } catch {
      result = { error: "Pas de réseau : l'annulation n'a pas été enregistrée." };
    }
    if (result.error) {
      setToast({ token, text: result.error, tone: "error", pending: false, card: null, undo: null, liasse: null });
      return;
    }
    setDecided((prev) => {
      const next = new Map(prev);
      next.delete(card.projectId);
      return next;
    });
    setCran(null);
    // Une carte d'un lot déjà terminé revient en tête du nouveau.
    setBatch((prev) => (prev.some((c) => c.projectId === card.projectId) ? prev : [card, ...prev]));
    setPromoted(card.projectId);
    focusNext.current = true;
    setToast({ token, text: result.message ?? "Décision annulée.", tone: "info", pending: false, card: null, undo: null, liasse: null });
  }

  /** « Annuler » d'un visa de liasse : ses chantiers reviennent au Tri (l'action rafraîchit la page). */
  async function runUndoLiasse(liasse: string) {
    const token = ++seq.current;
    setToast({ token, text: "Annulation…", tone: "info", pending: true, card: null, undo: null, liasse: null });
    let result: { error?: string; message?: string };
    try {
      result = await undoLiasse(liasse);
    } catch {
      result = { error: "Pas de réseau : l'annulation n'a pas été enregistrée." };
    }
    setToast({
      token,
      text: result.error ?? result.message ?? "Liasse annulée.",
      tone: result.error ? "error" : "info",
      pending: false,
      card: null,
      undo: null,
      liasse: null,
    });
  }

  /** Résultat d'un visa (ligne des liasses) : une ligne dans la barre, avec « Annuler » quand un visa a été écrit. */
  function onLiasse({ message, liasse }: { message: string; liasse: string | null }) {
    setToast({ token: ++seq.current, text: message, tone: "info", pending: false, card: null, undo: null, liasse });
  }

  /**
   * Décision appliquée tout de suite (carte suivante), puis confirmée ; en cas d'échec, la carte revient en tête. n :
   * entreprises que la décision engage ; Tri filtré, n de 2 ou plus : le message le dit (« Écarté : trop loin, pour 5
   * entreprises. »), celui du serveur aussi, sauf un avis de décision concurrente, rendu tel quel.
   */
  function decide(card: TriageCard, decision: TriDecision, texte: string, n: number, run: () => Promise<TriageResult>) {
    const token = ++seq.current;
    const id = card.projectId;
    const dire = (t: string) => (entreprise ? pourEntreprises(t, n) : t);
    const optimistic = dire(texte);
    // Un premier geste montre le guide compris : il se retire.
    if (guideVisible) dismissGuide();
    focusNext.current = true;
    // La décision s'ajoute au bout des segments du mètre (décisions du jour, puis celles de cette page) : sa case prend le cran.
    setCran(decisionsToday.segments.length + pending.length);
    buzz();
    setDecided((prev) => new Map(prev).set(id, decision));
    setPromoted((p) => (p === id ? null : p));
    setToast({ token, text: optimistic, tone: "info", pending: true, card, undo: null, liasse: null });
    void run()
      .catch((): TriageResult => ({ error: NETWORK_ERROR }))
      .then((result) => {
        if (result.error) {
          setDecided((prev) => {
            const next = new Map(prev);
            next.delete(id);
            return next;
          });
          setCran(null);
          setPromoted(id);
          focusNext.current = true;
          setToast({ token, text: result.error, tone: "error", pending: false, card: null, undo: null, liasse: null });
          return;
        }
        const undo = result.undo ?? null;
        // « Annuler » touché avant la réponse : l'annulation part dès qu'elle est possible.
        if (undoWanted.current === token) {
          undoWanted.current = null;
          if (undo) void runUndo(card, undo);
          return;
        }
        setToast((cur) => (cur?.token === token ? { ...cur, text: dire(result.message ?? texte), pending: false, undo } : cur));
      });
  }

  /** Renvoie false quand l'appui est ignoré, pour que le glissement ramène sa carte au centre. */
  function keep(card: TriageCard): boolean {
    const ids = checkedIds(card);
    // Double appui, ou bouton touché pendant la sortie d'un glissement : une seule décision part.
    // eslint-disable-next-line react-hooks/purity -- keep n'est appelé que par un geste (clic, touche, glissement), jamais au rendu
    const now = performance.now();
    if (ids.length === 0 || leaving.current || now - lastKeepAt.current < KEEP_GAP_MS) return false;
    lastKeepAt.current = now;
    const text = card.kind === "appel_offres" ? "Gardé : l'offre est à préparer." : "Gardé : préparation du message.";
    decide(card, "garder", text, ids.length, () => keepProject(card.projectId, ids));
    return true;
  }

  function discard(card: TriageCard, reason: TriageReason, note: string | null) {
    const label = reasonLabel(reason);
    // « Comme la précédente » reprend ce motif à la carte suivante ; « Autre » n'est pas repris.
    setDernier(reason === "autre" ? null : reason);
    // Écarter et Plus tard décident le chantier pour toutes ses entreprises (tri/actions.ts, company_ids).
    decide(card, "ecarter", reason !== "autre" && label ? `Écarté : ${label}.` : "Écarté.", card.companies.length, () =>
      discardProject(card.projectId, reason, note ?? null, "tout_le_groupe"),
    );
  }

  function snooze(card: TriageCard, choice: SnoozeChoice) {
    const text = choice.permit ? "Plus tard : au permis délivré." : `Plus tard : le ${longDay(choice.until ?? today, today)}.`;
    decide(card, "plus_tard", text, card.companies.length, () => snoozeProject(card.projectId, choice, "tout_le_groupe"));
  }

  function openSheet(kind: "reason" | "snooze", card: TriageCard) {
    if (leaving.current) return;
    setSheet({ kind, card });
    setCarteFeuille(card);
  }

  // Tri filtré : les autres entreprises d'une carte partagée, que « Écarter » et « Plus tard » décident aussi ; sinon null.
  const autresFeuille = entreprise && carteFeuille ? carteFeuille.companies.filter((c) => c.id !== entreprise.id).map((c) => c.shortName) : [];
  const partage = autresFeuille.length > 0 ? { autres: autresFeuille } : null;

  const canUndo = Boolean(toast && toast.tone === "info" && (toast.liasse || (toast.card && (toast.undo || toast.pending))));

  function undoLast() {
    if (!toast || !canUndo) return;
    if (toast.liasse) {
      void runUndoLiasse(toast.liasse);
    } else if (toast.pending) {
      undoWanted.current = toast.token;
      setToast({ ...toast, text: "Annulation…", card: null });
    } else if (toast.card && toast.undo) {
      void runUndo(toast.card, toast.undo);
    }
  }

  function bringForward(projectId: string) {
    setPromoted(projectId);
    focusNext.current = true;
  }

  /** « Suivante » : la carte courante passe en fin de lot, sans décision ni appel au serveur. */
  function skip() {
    if (!current || leaving.current) return;
    const id = current.projectId;
    setBatch((prev) => {
      const card = prev.find((c) => c.projectId === id);
      return card ? [...prev.filter((c) => c.projectId !== id), card] : prev;
    });
    setPromoted(null);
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
    // Un menu ouvert (« Je travaille pour », compte) garde ses touches : une flèche n'y décide jamais la carte dessous.
    if (target?.closest('[role="menu"]')) return;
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
      router.push(`/projets/${current.projectId}?depuis=tri`);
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
    // La vue aérienne agrandie (dialog) est dans la carte : un geste dans la fenêtre ne glisse pas la carte dessous.
    if ((event.target as Element).closest("a, button, input, textarea, select, label, summary, dialog")) return;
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
      // Un « Garder » trop rapproché du précédent est ignoré : la carte lancée revient au centre au lieu de rester hors de l'écran.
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

  const tally = (decision: TriDecision) => decisionsToday[decision] + pending.filter((d) => d === decision).length;
  const decisions = [
    tally("garder") > 0 && count(tally("garder"), "gardé", "gardés"),
    tally("ecarter") > 0 && count(tally("ecarter"), "écarté", "écartés"),
    tally("plus_tard") > 0 && `${tally("plus_tard")} plus tard`,
  ].filter((part): part is string => Boolean(part));
  const finished = progress.target > 0 && progress.remaining === 0;
  // Fin du lot : les messages du plateau d'abord, sinon la suite de la journée ; continuer le tri passe alors en second.
  const leadAction =
    trayCount > 0 ? (
      <a href="#prets" className={buttonClass({ variant: "primary" })}>
        Voir {trayCount > 1 ? `les ${trayCount} messages` : "le message"}
      </a>
    ) : otherCount > 0 ? (
      <ButtonLink href="/" variant="primary">
        Voir la suite de la journée
      </ButtonLink>
    ) : null;
  const continueLabel = reserve ? restAll : restToday;
  const continueAction =
    continueLabel > 0 ? (
      <Button variant={leadAction ? "secondary" : "primary"} onClick={continueBatch}>
        Continuer ({continueLabel})
      </Button>
    ) : !reserve && reserveCount > 0 ? (
      <ButtonLink href="/tri?reserve=1" variant={leadAction ? "secondary" : "primary"}>
        Continuer avec la réserve ({reserveCount})
      </ButtonLink>
    ) : null;
  const later = stack.slice(1, 1 + NEXT_SHOWN);
  const guideShown = guideVisible && batch.length > 0;
  // Tri filtré : ce que le filtre cache des chantiers du jour, sous l'état vide et la fin du lot, à un appui de « Toutes ».
  const ailleurs = entreprise && ailleursDuJour ? ailleursChantiers(ailleursDuJour) : null;
  const ailleursPhrase = ailleurs && <span className="mt-2 block text-small">{ailleurs}</span>;
  const versToutes = ailleurs && <LienToutes />;

  // Message de la barre, une ligne : le retour d'une décision ou d'un visa (avec « Annuler »), sinon l'aide de « Garder ».
  const hintShown = Boolean(current && noneChecked && !toast);
  const message = toast ? (
    <BarrePouceMessage
      tone={toast.tone === "error" ? "erreur" : "info"}
      action={
        canUndo ? (
          <Button variant="ghost" size="sm" icon={<Undo2 aria-hidden />} aria-keyshortcuts="Z" onClick={undoLast}>
            Annuler
            <Kbd>Z</Kbd>
          </Button>
        ) : undefined
      }
    >
      {toast.text}
    </BarrePouceMessage>
  ) : hintShown ? (
    <BarrePouceMessage>
      <span id={hintId}>Choisissez au moins une entreprise.</span>
    </BarrePouceMessage>
  ) : null;

  return (
    <div>
      <header>
        <div className="flex h-[30px] items-center gap-2 lg:h-auto lg:min-h-[30px]">
          {/* 24/30 au téléphone : la carte, ses interrupteurs et « Joindre » tiennent au-dessus de la barre du pouce. Sous 390 px,
              22 px : à 375 px, avec « À vérifier (6) » et « 20 sur 20 », il reste 150 px au titre, qui en demande 155 en 24 px
              et passait à la ligne sur le Mètre. Une seule ligne toujours : plus étroit encore, il se tronque. */}
          <h1 className="min-w-0 flex-1 truncate font-display text-page-sm text-fg max-[389px]:text-[22px] lg:text-page">Tri des chantiers</h1>
          {/* Pastilles de 44 px de cible sans grandir la ligne de 30 px (marge négative). */}
          {avis.length > 0 && (
            <button type="button" aria-haspopup="dialog" onClick={() => setAvisOpen(true)} className="-my-2.5 inline-flex h-11 shrink-0 items-center">
              <Badge tone="warning">À vérifier ({avis.length})</Badge>
            </button>
          )}
          {/* Au téléphone, le plateau est sous la carte : la pastille n'y est pas. */}
          {readyCount > 0 && (
            <a href="#prets" className="-my-2.5 inline-flex h-11 shrink-0 items-center rounded-full max-lg:hidden">
              {/* Un état « prêt » n'est ni un jour ni un trou : pas de rouge (décision 3). */}
              <span className={badgeClass("neutral")}>{count(readyCount, "prêt", "prêts")} à partir</span>
            </a>
          )}
          {counter && <span className="shrink-0 text-small whitespace-nowrap text-muted tabular-nums">{counter}</span>}
        </div>
        {guideShown && (
          <section aria-label="Comment trier" className="mt-2 flex items-center gap-2">
            {/* Le glissement n'existe qu'au doigt et au stylet : à la souris, le guide n'en parle pas. */}
            <Notice className="min-w-0 flex-1">
              Trois gestes : Garder<span className="pointer-fine:hidden"> (ou glissez à droite)</span>, Écarter
              <span className="pointer-fine:hidden"> (ou glissez à gauche)</span>, Plus tard. Rien ne part sans votre confirmation.
            </Notice>
            <Button variant="ghost" className="h-11 shrink-0" onClick={dismissGuide}>
              Compris
            </Button>
          </section>
        )}
        {progress.target > 0 && (
          <Metre target={progress.target} segments={progress.segments} current={Boolean(current)} cranIndex={cran ?? undefined} className="mt-2" />
        )}
        <div className="mt-2 empty:hidden">
          <LiassesEntree
            liasses={liasses}
            today={today}
            due={liasseCounts.due}
            pile={liasseCounts.pile}
            aViser={liasseCounts.aViser}
            onResultat={onLiasse}
            sceaux={sceaux}
            entreprise={entreprise}
          />
        </div>
      </header>

      <div className="mt-3 lg:mt-8 lg:grid lg:grid-cols-12 lg:items-start lg:gap-8">
        <div className="min-w-0 lg:col-span-7">
          {current ? (
            <section
              key={current.projectId}
              ref={cardRef}
              tabIndex={-1}
              aria-label={`Chantier ${counter} : ${cardHeading(current)}`}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerCancel}
              className="relative scroll-mt-20 touch-pan-y overflow-clip rounded-panel border border-line-strong bg-surface will-change-transform"
            >
              <span
                aria-hidden
                style={{ opacity: "var(--swipe-keep, 0)" }}
                className="pointer-events-none absolute top-1.5 left-3 z-10 inline-flex h-6 items-center gap-1.5 rounded-full bg-ink px-3 text-small font-semibold text-on-ink [&_.lucide]:size-4"
              >
                <Check aria-hidden />
                Garder
              </span>
              <span
                aria-hidden
                style={{ opacity: "var(--swipe-discard, 0)" }}
                className="pointer-events-none absolute top-1.5 right-3 z-10 inline-flex h-6 items-center gap-1.5 rounded-full bg-surface-2 px-3 text-small font-semibold text-fg-2 ring-1 ring-line [&_.lucide]:size-4"
              >
                <X aria-hidden />
                Écarter
              </span>
              <TriageCardView card={current} today={today} checked={currentChecked} onToggle={(id) => toggle(current, id)} />
            </section>
          ) : (
            <>
              <div ref={endRef} tabIndex={-1} className="rounded-panel border border-line bg-surface pt-8">
                <div className="flex justify-center">
                  <TriIllustration
                    name={batch.length > 0 ? "termine" : "vide"}
                    fallback={
                      <span className="grid size-12 place-items-center rounded-full bg-surface-2 text-muted [&_.lucide]:size-[22px]">
                        {batch.length > 0 ? <CheckCheck aria-hidden /> : <Inbox aria-hidden />}
                      </span>
                    }
                  />
                </div>
                {batch.length > 0 ? (
                  <EmptyState
                    title={finished ? (progress.target > 1 ? `Les ${progress.target} du jour sont triés` : "Le chantier du jour est trié") : "Tri terminé"}
                    className="pt-4"
                    action={
                      leadAction || continueAction || versToutes ? (
                        <>
                          {leadAction}
                          {continueAction}
                          {versToutes}
                        </>
                      ) : undefined
                    }
                  >
                    {decisions.length > 0 ? `Aujourd'hui : ${decisions.join(", ")}.` : "Aucune décision aujourd'hui."}
                    {ailleursPhrase}
                  </EmptyState>
                ) : (
                  <EmptyState
                    title={entreprise ? `Rien à trier pour ${entreprise.short}` : "Rien à trier pour l'instant"}
                    className="pt-4"
                    action={
                      (!reserve && reserveCount > 0) || versToutes ? (
                        <>
                          {!reserve && reserveCount > 0 && <ButtonLink href="/tri?reserve=1">Continuer avec la réserve ({reserveCount})</ButtonLink>}
                          {versToutes}
                        </>
                      ) : undefined
                    }
                  >
                    {enLiasse > 0
                      ? enLiasse > 1
                        ? `Les ${enLiasse} chantiers du jour sont dans les liasses.`
                        : "Le chantier du jour est dans une liasse."
                      : "Les nouveaux chantiers pertinents arrivent après la collecte du matin."}
                    {stale && (
                      <>
                        {` ${lastCollection ? `Dernière collecte le ${lastCollection.long}` : "Aucune collecte réussie pour l'instant"}. `}
                        <Link href="/parametres#collecte" className="font-medium text-accent">
                          Lancez-la depuis les Réglages
                        </Link>
                        .
                      </>
                    )}
                    {ailleursPhrase}
                  </EmptyState>
                )}
              </div>
              {/* Sans carte, pas de barre du pouce : le retour de la dernière décision (et son « Annuler ») reste sous la fin du lot. */}
              <div aria-live="polite" className="mt-2 overflow-hidden rounded-row empty:hidden">
                {message}
              </div>
            </>
          )}

          {current && next && <Suivante card={next} today={today} onClick={skip} />}

          {/* Téléphone : fixe au-dessus des onglets, au même endroit pour toutes les cartes ; ordinateur : collée au bas de l'écran. */}
          {current && (
            <BarrePouce place="page" message={message}>
              <Button
                className={cn(barrePouceClass("secondaire"), SANS_ICONE_ETROIT, KBD_PLACE)}
                icon={<X aria-hidden />}
                aria-keyshortcuts="ArrowLeft E"
                onClick={() => openSheet("reason", current)}
              >
                <span className="truncate">Écarter</span>
                <Kbd>
                  <ArrowLeft aria-hidden />
                </Kbd>
              </Button>
              <Button
                className={cn(barrePouceClass("secondaire"), SANS_ICONE_ETROIT, KBD_PLACE)}
                icon={<Clock aria-hidden />}
                aria-keyshortcuts="P"
                onClick={() => openSheet("snooze", current)}
              >
                <span className="truncate">Plus tard</span>
                <Kbd>P</Kbd>
              </Button>
              <Button
                variant="primary"
                className={cn(barrePouceClass("principal"), KBD_PLACE)}
                icon={<Check aria-hidden />}
                aria-keyshortcuts="ArrowRight G"
                disabled={noneChecked}
                aria-describedby={hintShown ? hintId : undefined}
                onClick={() => keep(current)}
              >
                <span className="truncate">Garder</span>
                <Kbd>
                  <ArrowRight aria-hidden />
                </Kbd>
              </Button>
            </BarrePouce>
          )}
        </div>

        <div className="min-w-0 space-y-8 max-lg:mt-8 lg:col-span-5">
          {later.length > 0 && (
            <Panel title="À suivre" flush className="max-lg:hidden">
              <ul className={listClass}>
                {later.map((card) => (
                  <li key={card.projectId}>
                    {/* Colonne étroite : le résumé a toute la largeur, l'échéance passe à droite de la commune. */}
                    <button type="button" onClick={() => bringForward(card.projectId)} className={cn(rowClass, "w-full text-left")}>
                      <span className="block min-w-0 flex-1 space-y-1">
                        <span className="block truncate font-medium text-fg">{cardHeading(card)}</span>
                        <span className="flex min-w-0 items-center justify-between gap-3 text-small text-muted">
                          <MetaItem kind="place">{[card.commune, card.canton].filter(Boolean).join(", ")}</MetaItem>
                          <Deadline
                            date={card.kind === "appel_offres" ? (card.offerDeadline ?? card.windowEnd) : card.windowEnd}
                            label={card.kind === "appel_offres" ? "Délai d'offre" : "Fin d'enquête"}
                            passe={card.kind === "appel_offres" ? "Délai d'offre passé" : "Enquête close"}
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

      <Sheet open={avisOpen} onClose={() => setAvisOpen(false)} title="À vérifier">
        <div className="min-h-0 space-y-2 overflow-y-auto px-5 pt-4 pb-5">
          {avis.map((a) => (
            <Notice key={a.key} tone={a.tone} icon={a.tone === "neutral" ? <Info aria-hidden /> : undefined}>
              {a.content}
            </Notice>
          ))}
        </div>
      </Sheet>
      <ReasonSheet
        open={sheet?.kind === "reason"}
        tender={sheet?.card.kind === "appel_offres"}
        dernier={dernier}
        partage={partage}
        onClose={() => {
          setSheet(null);
          settle(cardRef.current);
        }}
        // « Le laisser aux autres entreprises » : rien n'est écrit, la carte passe en fin de lot comme « Suivante ».
        onLaisser={() => {
          setSheet(null);
          settle(cardRef.current);
          skip();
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
        partage={partage}
        finFenetre={
          carteFeuille?.windowEnd ? { date: carteFeuille.windowEnd, sorte: carteFeuille.kind === "appel_offres" ? "offre" : "enquete" } : null
        }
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

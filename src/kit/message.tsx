"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "./cn";

// Message de retour v4 : une bande sombre (claire le soir) en bas de l'écran, au-dessus des onglets et de toute barre fixée en
// bas, qui dit ce qui vient de se passer avec les mots du geste (« Fribourg écarté ») et propose « Annuler » quand le geste se
// défait. Il part seul, mais attend tant que la souris est dessus ou que le focus y est.
//
// RÈGLES POUR TOUS LES ÉCRANS
// 1. La décision s'écrit en base au moment du geste (action serveur), jamais plus tard.
// 2. « Annuler » la défait par une action serveur : l'option annuler appelle cette action et rend { error } si elle échoue ; le
//    message le dit alors (« Annulation impossible : … »).
// 3. onFin ne sert qu'à l'affichage (retirer une ligne restée en place, par exemple). Aucun écran n'attend onFin pour écrire :
//    il n'est pas appelé si l'on recharge ou quitte l'application.
// 4. Changement de page : le message est rangé sous l'adresse réelle au moment de montrer() ; il disparaît quand on quitte cette
//    adresse, sauf avec suivre: true. Un message montré à l'arrivée sur une page (« Lettre envoyée » après une redirection)
//    reste donc affiché. Un message montré juste avant router.push, ou par le tour guidé qui change d'adresse à chaque
//    chantier, prend suivre: true : il reste le temps prévu sur les pages suivantes, « Annuler » compris (son action serveur ne
//    dépend d'aucun écran monté).
// 5. Durée (décision du 17.11.2026 : le patron travaille au téléphone, souvent d'une main ; deux agents ont raté « Annuler ») :
//    un message qui porte une action (« Annuler », « Réessayer ») reste au moins 10 s, puis part au premier appui ailleurs,
//    30 s au plus (ou sa durée, si l'écran en donne une plus longue) ; un appui ailleurs pendant les 10 premières secondes le
//    fait partir à 10 s. Un message sans action garde 3,6 s. L'appui compte à la fin du clic (jamais au toucher) : la page ne
//    bouge jamais sous le doigt. Pause au survol, au clavier ou sous un panneau : l'appui ne compte pas.
// 6. Un message avec une action n'est jamais caché par le panneau qui découle de son geste : il nomme ce panneau (accueil), qui
//    l'accueille en tête (Panneau accueille). Aucun autre panneau ne le reçoit : il y reste derrière, comme avant.

/** Bande du message, sans position : posée par ZoneMessages, ou telle quelle dans la page des pièces. */
export function MessageRetour({
  texte,
  onAnnuler,
  onReessayer,
  voir,
  action,
  className,
  ref,
  ...props
}: {
  /** La bande posée (ZoneMessages : sa zone se règle à la pose, règle 6). */
  ref?: React.Ref<HTMLDivElement>;
  texte: string;
  onAnnuler?: () => void;
  onReessayer?: () => void;
  voir?: string;
  /** Un autre geste sur ce qui vient d'être fait (« Changer » : pour qui) ; le message reste. */
  action?: { texte: string; faire: () => void };
  className?: string;
} & Omit<React.HTMLAttributes<HTMLDivElement>, "className">) {
  return (
    <div
      ref={ref}
      className={cn("flex min-h-14 items-center justify-between gap-2 rounded-tuile bg-encre py-1 pr-2 pl-[18px] text-courant font-semibold text-fond shadow-flottante", className)}
      {...props}
    >
      <span className="min-w-0 py-2">{texte}</span>
      {/* « Voir » : où est passé ce dont parle le message (un chantier gardé, rangé dans une autre liste). */}
      {voir && (
        <Link href={voir} className="flex min-h-12 shrink-0 items-center rounded-full px-3 font-extrabold text-message-lien outline-fond hover:bg-fond/10">
          Voir
        </Link>
      )}
      {action && (
        <button type="button" onClick={action.faire} className="min-h-12 shrink-0 rounded-full px-3.5 font-extrabold text-message-lien outline-fond hover:bg-fond/10">
          {action.texte}
        </button>
      )}
      {onAnnuler && (
        <button type="button" onClick={onAnnuler} className="min-h-12 shrink-0 rounded-full px-3.5 font-extrabold text-message-lien outline-fond hover:bg-fond/10">
          Annuler
        </button>
      )}
      {/* « Réessayer » : un geste qui n'a pas pu s'enregistrer (pas de réseau) se relance d'un appui, sans rien retaper. */}
      {onReessayer && (
        <button type="button" onClick={onReessayer} className="min-h-12 shrink-0 rounded-full px-3.5 font-extrabold text-message-lien outline-fond hover:bg-fond/10">
          Réessayer
        </button>
      )}
    </div>
  );
}

/** Le geste qui se défait : il peut échouer (lever une erreur ou rendre { error }), et le message le dit. */
type Annuler = () => void | { error?: string; voir?: string } | Promise<void | { error?: string; voir?: string }>;
type Options = {
  annuler?: Annuler;
  /**
   * Appelé quand le message s'en va sans être annulé (temps écoulé, autre message, changement de page) ou quand l'annulation
   * échoue. Pour l'affichage seulement (règle 3) : jamais pour écrire en base.
   */
  onFin?: () => void;
  duree?: number;
  /** « Réessayer » à côté du texte : relance le geste qui n'a pas pu s'enregistrer. */
  reessayer?: () => void;
  /** Adresse de « Voir », à côté d'« Annuler » : là où se trouve maintenant ce dont parle le message. */
  voir?: string;
  /** Un autre geste à côté d'« Annuler » (« Changer » : pour qui) ; le toucher ne retire pas le message. */
  action?: { texte: string; faire: () => void };
  /** Le message suit les changements de page (redirection, tour guidé) et reste le temps prévu (règle 4). */
  suivre?: boolean;
  /**
   * Un message avec une action part au premier appui ailleurs, passé son minimum (règle 5) ; false : il ne part qu'au bout de sa
   * durée (le tour guidé : jusqu'au geste suivant).
   */
  partAuToucher?: boolean;
  /**
   * Règle 6 : le nom du panneau qui découle de ce geste et peut accueillir le message (« Changer », la carte de l'entreprise au
   * « Garder ») : seul un panneau ouvert qui porte ce nom (Panneau accueille) le reçoit. Sans nom, aucun panneau ne le reçoit.
   */
  accueil?: string;
};
type Message = { id: number; texte: string; page: string } & Options;
type Montrer = (texte: string, options?: Options) => void;

/**
 * Pourquoi un message est en pause : « survol » (le pointeur sur lui), « clavier » (le focus dans lui), « panneau » (un panneau
 * ouvert qui en dépend, sans plafond).
 */
export type CausePause = "survol" | "clavier" | "panneau";

/**
 * Ce que fait une cause de pause (règle 5) : un message ordinaire se met en pause au survol et au clavier, 10 s au plus
 * (PAUSE_MAX). Un message tenu (partAuToucher: false : le tour, une promesse de 20 s) ignore le survol (il partait après 10 s
 * de survol sur ordinateur) mais garde la pause au clavier, sans plafond : qui lit « Annuler » au clavier ne le voit pas partir
 * (relecture du lot 6, point 3). Un panneau qui en dépend : pause sans plafond.
 */
export function effetDeLaPause(cause: CausePause, tenu: boolean): "aucun" | "plafonnee" | "sans_plafond" {
  if (cause === "panneau") return "sans_plafond";
  if (tenu) return cause === "clavier" ? "sans_plafond" : "aucun";
  return "plafonnee";
}

type Contexte = {
  message: Message | null;
  montrer: Montrer;
  retirer: (fin: boolean) => void;
  pause: (oui: boolean, cause?: CausePause) => void;
  /** Les places offertes par les panneaux ouverts qui accueillent un message, avec leur nom (le dernier ouvert en dernier). */
  emplacements: Emplacement[];
  offrir: (e: Emplacement, oui: boolean) => void;
};
type Emplacement = { el: HTMLElement; nom: string };
const Contexte = createContext<Contexte | null>(null);

/**
 * Règle 6 (dernier passage, 18.11.2026) : le message d'un geste n'est jamais caché par le panneau qui découle de ce geste
 * (« Changer », la carte de l'entreprise au « Garder »). Un panneau ouvert est une fenêtre modale : tout ce qui est hors de lui
 * devient inerte et passe dessous. Le panneau qui porte le nom que le message demande (options.accueil) offre une place en
 * tête, où le message se pose tant qu'il est ouvert : visible, touchable, atteint au clavier et lu. C'est le même message et la
 * même action, pas une copie. Tout autre panneau n'offre rien (relecture : un « Annuler » d'un autre geste, en tête d'un panneau
 * sans rapport, se prenait pour celui du panneau) : le message y reste derrière, inerte, comme avant. Sans nom ou sans
 * fournisseur (une pièce rendue seule), rien.
 */
/**
 * Règle 6 (pure) : le panneau où se pose le message, ou null (il reste à sa place en bas, derrière un panneau ouvert). Seulement
 * un message avec une action, qui nomme son panneau, et seulement si ce panneau est le dernier ouvert : un panneau sans rapport
 * ouvert par-dessus (« Corriger la relance », « Supprimer ce devis ? ») ne le reçoit jamais.
 */
export function panneauDuMessage<T>(
  message: { annuler?: unknown; reessayer?: unknown; accueil?: string } | null,
  emplacements: readonly { el: T; nom: string }[],
): T | null {
  const dernier = emplacements.at(-1);
  if (!message?.accueil || !(message.annuler || message.reessayer) || !dernier) return null;
  return dernier.nom === message.accueil ? dernier.el : null;
}

export function useEmplacementMessage(ouvert: boolean, ref: React.RefObject<HTMLElement | null>, nom: string | undefined) {
  const offrir = useContext(Contexte)?.offrir;
  useEffect(() => {
    const el = ref.current;
    if (!ouvert || !el || !offrir || !nom) return;
    const e = { el, nom };
    offrir(e, true);
    return () => offrir(e, false);
  }, [ouvert, ref, offrir, nom]);
}

/** Montre un message de retour ; à appeler sous MessagesProvider (posé par (app)/layout.tsx). */
export function useMessage(): Montrer {
  const contexte = useContext(Contexte);
  if (!contexte) throw new Error("useMessage() doit être appelé sous <MessagesProvider>.");
  return contexte.montrer;
}

/**
 * Met le message affiché en pause (true) ou le relance (false) : un panneau qui travaille sur la décision du message (« Changer »)
 * l'empêche de finir, et donc de retirer la ligne, tant qu'il est ouvert. Sans message, rien.
 */
export function usePauseMessage(): (oui: boolean, cause?: CausePause) => void {
  const contexte = useContext(Contexte);
  if (!contexte) throw new Error("usePauseMessage() doit être appelé sous <MessagesProvider>.");
  return contexte.pause;
}

// Les durées (src/kit/durees.ts, module pur) : la même source pour le message et pour l'attente de la lettre d'un « Garder ».
import { ACTION_MAX, ACTION_MIN, DUREE_SANS_ACTION, PAUSE_MAX } from "./durees";
export { ACTION_MAX, ACTION_MIN, DUREE_SANS_ACTION, PAUSE_MAX };

/**
 * La règle de durée d'un message (règle 5, pure) : min (avant lequel un appui ailleurs ne le fait pas partir), max (il part de
 * lui-même), auToucher (un appui ailleurs le fait partir, passé min).
 */
export function regleDuMessage(o: { annuler?: unknown; reessayer?: unknown; duree?: number; partAuToucher?: boolean } | undefined): { min: number; max: number; auToucher: boolean } {
  if (!o?.annuler && !o?.reessayer) {
    const d = o?.duree ?? DUREE_SANS_ACTION;
    return { min: d, max: d, auToucher: false };
  }
  return { min: ACTION_MIN, max: Math.max(ACTION_MIN, o.duree ?? ACTION_MAX), auToucher: o.partAuToucher !== false };
}

/** Un message à la fois : le suivant remplace le précédent. Sa durée : regleDuMessage (règle 5), sans compter les pauses. */

export function MessagesProvider({ children }: { children: React.ReactNode }) {
  const [message, setMessage] = useState<Message | null>(null);
  const courant = useRef<Message | null>(null);
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reste = useRef(0);
  const depart = useRef(0);
  const enPause = useRef(false);
  /** Ce qui tient le message en pause : le pointeur sur lui (« survol »), le focus (« clavier »), un panneau qui en dépend. */
  const causes = useRef(new Set<CausePause>());
  /** La pause (pointeur ou clavier sur le message) dure 10 s au plus : un message ne reste jamais figé sous un pointeur oublié. */
  const plafond = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suivant = useRef(0);
  /** Quand le message affiché est paru, et sa règle (règle 5). */
  const paru = useRef(0);
  const regle = useRef(regleDuMessage(undefined));
  /** Un appui ailleurs pendant le minimum : le message part au minimum. */
  const auMinimum = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pathname = usePathname();

  const arreter = () => {
    if (minuteur.current) clearTimeout(minuteur.current);
    minuteur.current = null;
    if (auMinimum.current) clearTimeout(auMinimum.current);
    auMinimum.current = null;
  };

  /** Retire le message affiché ; fin : il part sans annulation (son onFin est appelé). */
  const retirer = useCallback((fin: boolean) => {
    arreter();
    causes.current.clear();
    enPause.current = false;
    const parti = courant.current;
    courant.current = null;
    setMessage(null);
    if (fin) parti?.onFin?.();
  }, []);

  const lancer = useCallback(() => {
    arreter();
    depart.current = Date.now();
    minuteur.current = setTimeout(() => retirer(true), reste.current);
  }, [retirer]);

  const montrer = useCallback<Montrer>(
    (texte, options) => {
      // Le message remplacé s'en va sans annulation : sa décision tient.
      const avant = courant.current;
      suivant.current += 1;
      // L'adresse réelle au moment du geste : un message montré au montage d'une page est rangé sous cette page, pas sous la
      // précédente (l'effet du fournisseur passe après ceux des pages).
      const nouveau: Message = { id: suivant.current, texte, page: window.location.pathname, ...options };
      courant.current = nouveau;
      setMessage(nouveau);
      avant?.onFin?.();
      // Règle 5 : avec une action, au moins 10 s, puis le premier appui ailleurs, 30 s au plus ; sans action, 3,6 s.
      regle.current = regleDuMessage(options);
      paru.current = Date.now();
      reste.current = regle.current.max;
      enPause.current = false;
      causes.current.clear();
      lancer();
    },
    [lancer],
  );

  const pause = useCallback(
    (oui: boolean, cause: CausePause = "survol") => {
      if (!courant.current) return;
      // Un message tenu (partAuToucher: false) ignore le survol ; le clavier le met en pause, sans plafond (effetDeLaPause).
      const tenu = courant.current.partAuToucher === false;
      if (effetDeLaPause(cause, tenu) === "aucun") return;
      const avant = causes.current.size > 0;
      if (oui) causes.current.add(cause);
      else causes.current.delete(cause);
      const apres = causes.current.size > 0;
      enPause.current = apres;
      if (plafond.current) clearTimeout(plafond.current);
      plafond.current = null;
      if (apres && !avant) {
        arreter();
        reste.current = Math.max(1200, reste.current - (Date.now() - depart.current));
      } else if (!apres && avant) lancer();
      // Plafond de PAUSE_MAX seulement pour une pause due au pointeur ou au clavier : passé ce temps, le message s'en va (sans
      // annulation, sa décision tient) et la carte décidée rejoint sa colonne. Tant qu'un panneau qui en dépend est ouvert
      // (« Changer »), le message et son « Annuler » restent, sans plafond.
      if (apres && [...causes.current].every((c) => effetDeLaPause(c, tenu) === "plafonnee")) {
        const enPauseDe = courant.current;
        plafond.current = setTimeout(() => {
          plafond.current = null;
          if (courant.current !== enPauseDe || causes.current.has("panneau")) return;
          causes.current.clear();
          enPause.current = false;
          retirer(true);
        }, PAUSE_MAX);
      }
    },
    [lancer, retirer],
  );

  // Changement de page : le message part, sans annulation possible (ZoneMessages ne montre que le message de la page
  // affichée ; ici, son minuteur s'arrête et sa décision est tenue pour acquise).
  useEffect(() => {
    const parti = courant.current;
    if (!parti || parti.page === pathname || parti.suivre) return;
    arreter();
    courant.current = null;
    parti.onFin?.();
    // Effacé aussi de l'état (hors du rendu en cours), pour qu'il ne revienne pas si l'on retourne sur la page.
    const efface = setTimeout(() => setMessage((m) => (m?.id === parti.id ? null : m)), 0);
    return () => clearTimeout(efface);
  }, [pathname]);

  useEffect(
    () => () => {
      arreter();
      if (plafond.current) clearTimeout(plafond.current);
    },
    [],
  );

  // Règle 5 : un appui ailleurs (un clic fini, hors du message) fait partir un message avec une action, passé son minimum. Lu
  // après le clic (setTimeout 0) : le geste de l'appui passe d'abord (un nouveau message remplace alors celui-ci), et rien ne
  // bouge sous le doigt pendant le clic.
  useEffect(() => {
    const appui = (e: MouseEvent) => {
      const vise = courant.current;
      if (!vise || !regle.current.auToucher || enPause.current) return;
      if ((e.target as Element | null)?.closest?.("[data-message-retour]")) return;
      setTimeout(() => {
        if (courant.current !== vise || enPause.current) return;
        const ecoule = Date.now() - paru.current;
        if (ecoule >= regle.current.min) return retirer(true);
        if (auMinimum.current) return;
        auMinimum.current = setTimeout(() => {
          auMinimum.current = null;
          if (courant.current === vise && !enPause.current) retirer(true);
        }, regle.current.min - ecoule);
      }, 0);
    };
    document.addEventListener("click", appui, true);
    return () => document.removeEventListener("click", appui, true);
  }, [retirer]);

  // Règle 6 : les places offertes par les panneaux ouverts, dans l'ordre d'ouverture.
  const [emplacements, setEmplacements] = useState<Emplacement[]>([]);
  const offrir = useCallback((e: Emplacement, oui: boolean) => {
    setEmplacements((liste) => {
      const sans = liste.filter((x) => x.el !== e.el);
      return oui ? [...sans, e] : sans;
    });
  }, []);

  const affiche = message && (message.suivre || message.page === pathname) ? message : null;
  const valeur = useMemo(() => ({ message: affiche, montrer, retirer, pause, emplacements, offrir }), [affiche, montrer, retirer, pause, emplacements, offrir]);
  return <Contexte value={valeur}>{children}</Contexte>;
}

/**
 * Zone des messages, placée par la mise en page juste après le contenu de la page et avant les onglets : au clavier, « Annuler »
 * vient tout de suite après la page. Toujours présente : la zone polie annonce chaque message aux lecteurs d'écran. Elle se pose
 * au-dessus des onglets, de la barre du pouce d'un ancien écran et de la barre d'actions (--onglets-reserve, --bas-reserve).
 */
/** Le dernier appui (doigt, souris) sur une ligne de liste, et quand : la ligne du geste qui fait paraître un message. */
let dernierAppui: { ligne: Element; quand: number } | null = null;
if (typeof document !== "undefined") {
  document.addEventListener(
    "pointerdown",
    (e) => {
      const ligne = (e.target as Element | null)?.closest?.("[data-ligne]");
      dernierAppui = ligne ? { ligne, quand: Date.now() } : null;
    },
    { capture: true, passive: true },
  );
}

/** La ligne du geste qui vient de faire paraître le message : celle de l'élément actif (clavier), sinon du dernier appui récent. */
function ligneDuGeste(): Element | null {
  const active = document.activeElement?.closest?.("[data-ligne]");
  if (active) return active;
  return dernierAppui && Date.now() - dernierAppui.quand < 3000 ? dernierAppui.ligne : null;
}

export function ZoneMessages() {
  const contexte = useContext(Contexte);
  if (!contexte) throw new Error("<ZoneMessages> doit être sous <MessagesProvider>.");
  const { message, montrer, retirer, pause, emplacements } = contexte;
  const zone = useRef<HTMLDivElement>(null);
  const dansPanneau = panneauDuMessage(message, emplacements);
  // Une seule annonce par message : passé du bas au panneau (ou l'inverse), il est démonté puis remonté. À sa pose, la zone qui le
  // reçoit est mise en silence (aria-live="off") s'il a déjà été lu, sinon remise en zone polie : le réglage se fait dans la même
  // mise à jour que l'insertion, avant que l'arbre lu par le lecteur d'écran ne soit recalculé.
  const lus = useRef(new Set<number>());
  const poser = (id: number) => (bande: HTMLDivElement | null) => {
    if (!bande) return;
    bande.parentElement?.setAttribute("aria-live", lus.current.has(id) ? "off" : "polite");
    lus.current.add(id);
  };

  // Tant qu'un message est affiché, sa hauteur est réservée en bas de la page (--message-reserve, lue par le padding de main et
  // le défilement) : on peut toujours faire remonter la dernière ligne et ses boutons ✕ ✓ au-dessus du message (B2).
  useEffect(() => {
    const racine = document.documentElement;
    const el = zone.current?.firstElementChild as HTMLElement | null | undefined;
    if (!message || !el) {
      racine.style.removeProperty("--message-reserve");
      return;
    }
    const mesurer = () => racine.style.setProperty("--message-reserve", `${Math.ceil(el.getBoundingClientRect().height) + 16}px`);
    mesurer();
    // Au téléphone, seule la ligne du geste (✕, ✓, « Changer »…) remonte, et seulement si le message la cache vraiment : une
    // fois, l'entrée du message finie (250 ms), et pas si l'on a fait défiler entre-temps. Dans le cas courant (geste en haut
    // ou au milieu de l'écran), rien ne bouge.
    const ligne = ligneDuGeste();
    const departY = window.scrollY;
    const minuteur = setTimeout(() => {
      if (!ligne || !ligne.isConnected || !window.matchMedia("(width < 64rem)").matches) return;
      if (Math.abs(window.scrollY - departY) > 2) return;
      const m = el.getBoundingClientRect();
      const r = ligne.getBoundingClientRect();
      if (!(r.bottom > m.top && r.top < m.bottom)) return;
      const reduit = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollBy({ top: r.bottom - m.top + 8, behavior: reduit ? "auto" : "smooth" });
    }, 300);
    const observateur = new ResizeObserver(mesurer);
    observateur.observe(el);
    return () => {
      clearTimeout(minuteur);
      observateur.disconnect();
      racine.style.removeProperty("--message-reserve");
    };
    // Relu quand le message passe d'un panneau à sa place en bas (ou l'inverse) : la réserve suit.
  }, [message, dansPanneau]);

  async function annuler(m: Message) {
    retirer(false);
    let echec: string | null = null;
    let voir: string | undefined;
    try {
      const resultat = await m.annuler?.();
      if (resultat && typeof resultat === "object" && resultat.error) {
        echec = `Annulation impossible : ${resultat.error}`;
        // Le refus dit où agir (« retirez d'abord le dépôt » : l'offre) : « Voir » y mène.
        voir = resultat.voir;
      }
    } catch {
      echec = "Annulation impossible. Vérifiez la connexion et réessayez.";
    }
    if (echec) {
      // La décision tient : l'écran retire ce qu'il gardait affiché en attendant (règle 3), puis le message le dit.
      m.onFin?.();
      montrer(echec, { suivre: m.suivre, voir });
    }
  }

  const bande = (m: Message, enPanneau: boolean) => (
    <MessageRetour
      key={m.id}
      ref={poser(m.id)}
      texte={m.texte}
      onAnnuler={m.annuler ? () => void annuler(m) : undefined}
      onReessayer={
        m.reessayer
          ? () => {
              const relancer = m.reessayer!;
              retirer(false);
              relancer();
            }
          : undefined
      }
      voir={m.voir}
      // Dans un panneau, l'autre geste (« Changer ») ouvrirait un second panneau par-dessus : il revient à la fermeture.
      action={enPanneau ? undefined : m.action}
      data-message-retour=""
      onPointerEnter={() => pause(true)}
      onPointerLeave={() => pause(false)}
      onFocus={() => pause(true, "clavier")}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) pause(false, "clavier");
      }}
      className={enPanneau ? "w-full shadow-none" : "pointer-events-auto w-full max-w-[480px] animate-[message-entree_250ms_ease-out] motion-reduce:animate-none"}
    />
  );

  return (
    <>
      <div
        ref={zone}
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed right-4 bottom-[calc(var(--onglets-reserve)+var(--bas-reserve)+var(--zone-bas)+16px)] left-[calc(var(--menu-largeur)+16px)] z-40 flex justify-center lg:left-[calc(var(--menu-largeur)+28px)] lg:justify-start"
      >
        {message && !dansPanneau && bande(message, false)}
      </div>
      {message && dansPanneau && createPortal(bande(message, true), dansPanneau)}
    </>
  );
}

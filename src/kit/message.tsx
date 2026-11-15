"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "./cn";

// Message de retour v4 : une bande sombre (claire le soir) en bas de l'écran, au-dessus des onglets et de toute barre fixée en
// bas, qui dit ce qui vient de se passer avec les mots du geste (« Fribourg écarté ») et propose « Annuler » quand le geste se
// défait. Il part seul, mais attend tant que la souris est dessus ou que le focus y est. Il disparaît au changement de page :
// l'annulation peut viser un écran qui n'est plus là.

/** Bande du message, sans position : posée par ZoneMessages, ou telle quelle dans la page des pièces. */
export function MessageRetour({
  texte,
  onAnnuler,
  className,
  ...props
}: { texte: string; onAnnuler?: () => void; className?: string } & Omit<React.HTMLAttributes<HTMLDivElement>, "className">) {
  return (
    <div
      className={cn("flex min-h-14 items-center justify-between gap-2 rounded-tuile bg-encre py-1 pr-2 pl-[18px] text-courant font-semibold text-fond shadow-flottante", className)}
      {...props}
    >
      <span className="min-w-0 py-2">{texte}</span>
      {onAnnuler && (
        <button type="button" onClick={onAnnuler} className="min-h-12 shrink-0 rounded-full px-3.5 font-extrabold text-message-lien hover:bg-fond/10">
          Annuler
        </button>
      )}
    </div>
  );
}

/** Le geste qui se défait : il peut échouer (lever une erreur ou rendre { error }), et le message le dit. */
type Annuler = () => void | { error?: string } | Promise<void | { error?: string }>;
type Options = {
  annuler?: Annuler;
  /** Appelé quand le message s'en va sans avoir été annulé (temps écoulé, autre message, changement de page). */
  onFin?: () => void;
  duree?: number;
};
type Message = { id: number; texte: string; page: string } & Options;
type Montrer = (texte: string, options?: Options) => void;

type Contexte = { message: Message | null; montrer: Montrer; retirer: (fin: boolean) => void; pause: (oui: boolean) => void };
const Contexte = createContext<Contexte | null>(null);

/** Montre un message de retour ; à appeler sous MessagesProvider (posé par (app)/layout.tsx). */
export function useMessage(): Montrer {
  const contexte = useContext(Contexte);
  if (!contexte) throw new Error("useMessage() doit être appelé sous <MessagesProvider>.");
  return contexte.montrer;
}

/** Un message à la fois : le suivant remplace le précédent. 3,6 s par défaut, 6 s avec « Annuler », sans compter les pauses. */
export function MessagesProvider({ children }: { children: React.ReactNode }) {
  const [message, setMessage] = useState<Message | null>(null);
  const courant = useRef<Message | null>(null);
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reste = useRef(0);
  const depart = useRef(0);
  const enPause = useRef(false);
  const suivant = useRef(0);
  const pathname = usePathname();
  const page = useRef(pathname);

  const arreter = () => {
    if (minuteur.current) clearTimeout(minuteur.current);
    minuteur.current = null;
  };

  /** Retire le message affiché ; fin : il part sans annulation (son onFin est appelé). */
  const retirer = useCallback((fin: boolean) => {
    arreter();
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
      const nouveau: Message = { id: suivant.current, texte, page: page.current, ...options };
      courant.current = nouveau;
      setMessage(nouveau);
      avant?.onFin?.();
      reste.current = options?.duree ?? (options?.annuler ? 6000 : 3600);
      enPause.current = false;
      lancer();
    },
    [lancer],
  );

  const pause = useCallback(
    (oui: boolean) => {
      if (!courant.current || oui === enPause.current) return;
      enPause.current = oui;
      if (oui) {
        arreter();
        reste.current = Math.max(1200, reste.current - (Date.now() - depart.current));
      } else lancer();
    },
    [lancer],
  );

  // Changement de page : le message part, sans annulation possible (ZoneMessages ne montre que le message de la page
  // affichée ; ici, son minuteur s'arrête et sa décision est tenue pour acquise).
  useEffect(() => {
    page.current = pathname;
    const parti = courant.current;
    if (!parti || parti.page === pathname) return;
    arreter();
    courant.current = null;
    parti.onFin?.();
    // Effacé aussi de l'état (hors du rendu en cours), pour qu'il ne revienne pas si l'on retourne sur la page.
    const efface = setTimeout(() => setMessage((m) => (m?.id === parti.id ? null : m)), 0);
    return () => clearTimeout(efface);
  }, [pathname]);

  useEffect(() => arreter, []);

  const affiche = message && message.page === pathname ? message : null;
  const valeur = useMemo(() => ({ message: affiche, montrer, retirer, pause }), [affiche, montrer, retirer, pause]);
  return <Contexte value={valeur}>{children}</Contexte>;
}

/**
 * Zone des messages, placée par la mise en page juste après le contenu de la page et avant les onglets : au clavier, « Annuler »
 * vient tout de suite après la page. Toujours présente : la zone polie annonce chaque message aux lecteurs d'écran. Elle se pose
 * au-dessus des onglets, de la barre du pouce d'un ancien écran et de la barre d'actions (--onglets-reserve, --bas-reserve).
 */
export function ZoneMessages() {
  const contexte = useContext(Contexte);
  if (!contexte) throw new Error("<ZoneMessages> doit être sous <MessagesProvider>.");
  const { message, montrer, retirer, pause } = contexte;

  async function annuler(m: Message) {
    retirer(false);
    try {
      const resultat = await m.annuler?.();
      if (resultat && typeof resultat === "object" && resultat.error) montrer(`Annulation impossible : ${resultat.error}`);
    } catch {
      montrer("Annulation impossible. Vérifiez la connexion et réessayez.");
    }
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-[calc(var(--onglets-reserve)+var(--bas-reserve)+var(--zone-bas)+16px)] left-[calc(var(--menu-largeur)+16px)] z-40 flex justify-center lg:left-[calc(var(--menu-largeur)+28px)] lg:justify-start"
    >
      {message && (
        <MessageRetour
          key={message.id}
          texte={message.texte}
          onAnnuler={message.annuler ? () => void annuler(message) : undefined}
          onPointerEnter={() => pause(true)}
          onPointerLeave={() => pause(false)}
          onFocus={() => pause(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) pause(false);
          }}
          className="pointer-events-auto w-full max-w-[480px] animate-[message-entree_250ms_ease-out] motion-reduce:animate-none"
        />
      )}
    </div>
  );
}

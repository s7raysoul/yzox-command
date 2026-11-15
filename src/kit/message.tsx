"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "./cn";

// Message de retour v4 : une bande sombre (claire le soir) en bas de l'écran, au-dessus des onglets, qui dit ce qui vient de
// se passer avec les mots du geste (« Fribourg écarté ») et propose « Annuler » quand le geste se défait. Il part seul.

/** Bande du message, sans position : posée par MessagesProvider, ou telle quelle dans la page des pièces. */
export function MessageRetour({ texte, onAnnuler, className }: { texte: string; onAnnuler?: () => void; className?: string }) {
  return (
    <div className={cn("flex min-h-14 items-center justify-between gap-2 rounded-tuile bg-encre py-1 pr-2 pl-[18px] text-courant font-semibold text-fond shadow-flottante", className)}>
      <span className="min-w-0 py-2">{texte}</span>
      {onAnnuler && (
        <button type="button" onClick={onAnnuler} className="min-h-12 shrink-0 rounded-full px-3.5 font-extrabold text-message-lien hover:bg-fond/10">
          Annuler
        </button>
      )}
    </div>
  );
}

type Message = { id: number; texte: string; annuler?: () => void };
type Montrer = (texte: string, options?: { annuler?: () => void; duree?: number }) => void;

const Contexte = createContext<Montrer | null>(null);

/** Montre un message de retour ; à appeler sous MessagesProvider (posé par la coque). */
export function useMessage(): Montrer {
  const montrer = useContext(Contexte);
  if (!montrer) throw new Error("useMessage() doit être appelé sous <MessagesProvider>.");
  return montrer;
}

/** Un message à la fois : le suivant remplace le précédent. 3,6 s par défaut, 6 s avec « Annuler ». */
export function MessagesProvider({ children }: { children: React.ReactNode }) {
  const [message, setMessage] = useState<Message | null>(null);
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suivant = useRef(0);

  const fermer = useCallback(() => setMessage(null), []);

  const montrer = useCallback<Montrer>((texte, options) => {
    if (minuteur.current) clearTimeout(minuteur.current);
    suivant.current += 1;
    setMessage({ id: suivant.current, texte, annuler: options?.annuler });
    minuteur.current = setTimeout(() => setMessage(null), options?.duree ?? (options?.annuler ? 6000 : 3600));
  }, []);

  useEffect(() => () => {
    if (minuteur.current) clearTimeout(minuteur.current);
  }, []);

  const valeur = useMemo(() => montrer, [montrer]);

  return (
    <Contexte value={valeur}>
      {children}
      {/* Toujours présente : la zone polie annonce chaque message aux lecteurs d'écran. */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 bottom-[calc(var(--tab-bar-height)+1px+env(safe-area-inset-bottom)+16px)] z-40 flex justify-center lg:bottom-6 lg:left-[calc(240px+28px)] lg:justify-start"
      >
        {message && (
          <MessageRetour
            key={message.id}
            texte={message.texte}
            onAnnuler={
              message.annuler
                ? () => {
                    message.annuler?.();
                    fermer();
                  }
                : undefined
            }
            className="pointer-events-auto w-full max-w-[480px] animate-[message-entree_250ms_ease-out] motion-reduce:animate-none"
          />
        )}
      </div>
    </Contexte>
  );
}

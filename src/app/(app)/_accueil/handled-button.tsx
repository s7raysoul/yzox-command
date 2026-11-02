"use client";

import { Check, X } from "lucide-react";
import { createContext, useContext, useEffect, useState, useTransition } from "react";
import { Button, type ButtonSize } from "@/components/ui/button";
import { dismissReadyQuote, markClientMessagesHandled } from "@/today/actions";

// Clé de la chose à faire réglée par « Marquer comme répondu » ou « Ne pas l'envoyer », transmise au plan affiché.
const HandledContext = createContext<(key: string) => void>(() => {});

/**
 * Plan affiché : titre de « Maintenant » et clés des choses à faire. Après « Marquer comme répondu » ou « Ne pas l'envoyer »,
 * dès que la liste rechargée ne contient plus la chose réglée, le focus va au titre de « Maintenant » et la zone polie
 * annonce la suivante.
 */
export function HandledFocus({ nowTitle, keys, children }: { nowTitle: string | null; keys: string[]; children: React.ReactNode }) {
  const [handled, setHandled] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ id: number; text: string } | null>(null);

  // La liste rechargée arrive après la réponse de l'action : l'annonce attend qu'elle soit affichée.
  if (handled && !keys.includes(handled)) {
    setHandled(null);
    setNotice({ id: (notice?.id ?? 0) + 1, text: nowTitle ? `Noté. Prochaine chose à faire : ${nowTitle}.` : "Noté. Journée bouclée." });
  }

  useEffect(() => {
    if (notice) document.getElementById("maintenant-titre")?.focus();
  }, [notice]);

  return (
    <HandledContext value={setHandled}>
      {children}
      <div aria-live="polite" className="sr-only">
        {notice && <span key={notice.id}>{notice.text}</span>}
      </div>
    </HandledContext>
  );
}

type GesteDoneProps = { gesteKey: string; size?: ButtonSize; className?: string };

/** Geste qui règle une chose à faire sans quitter l'accueil : l'action, puis le bouton reste occupé jusqu'au plan rechargé. */
function GesteDoneButton({
  run,
  icon,
  label,
  gesteKey,
  size,
  className,
}: GesteDoneProps & { run: () => Promise<{ error?: string }>; icon: React.ReactNode; label: string }) {
  const notifyHandled = useContext(HandledContext);
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handle() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await run();
        if (result.error) setError(result.error);
        else {
          // Le bouton reste occupé jusqu'au plan rechargé, où cette chose à faire a disparu.
          setDone(true);
          notifyHandled(gesteKey);
        }
      } catch {
        setError("Enregistrement impossible. Vérifiez votre connexion, puis réessayez.");
      }
    });
  }

  return (
    <>
      <Button variant="ghost" size={size} icon={icon} loading={pending || done} onClick={handle} className={className}>
        {label}
      </Button>
      {error && (
        <p role="alert" className="basis-full text-small text-danger">
          {error}
        </p>
      )}
    </>
  );
}

/** « Marquer comme répondu » : le patron a répondu au client hors de l'application (téléphone, e-mail) ; rien n'est envoyé. */
export function HandledButton({ quoteId, ...props }: GesteDoneProps & { quoteId: string }) {
  return <GesteDoneButton {...props} run={() => markClientMessagesHandled(quoteId)} icon={<Check aria-hidden />} label="Marquer comme répondu" />;
}

/**
 * « Ne pas l'envoyer » (devis prêt jamais envoyé : variante, devis abandonné) : le devis est classé perdu et quitte le plan
 * du jour ; envoyé plus tard, il rouvre son suivi.
 */
export function DismissButton({ quoteId, ...props }: GesteDoneProps & { quoteId: string }) {
  return <GesteDoneButton {...props} run={() => dismissReadyQuote(quoteId)} icon={<X aria-hidden />} label="Ne pas l'envoyer" />;
}

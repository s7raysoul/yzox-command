"use client";

import { Check, X } from "lucide-react";
import { createContext, useContext, useEffect, useState, useTransition } from "react";
import { BarrePouce, BarrePouceMessage, barrePouceClass } from "@/components/ui/barre-pouce";
import { Button, type ButtonSize, type ButtonVariant } from "@/components/ui/button";
import { dismissReadyQuote, markClientMessagesHandled } from "@/today/actions";
import type { Geste } from "@/today/types";
import { GesteButton } from "./geste-button";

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

type GesteDoneProps = {
  gesteKey: string;
  size?: ButtonSize;
  variant?: ButtonVariant;
  /** Dans la barre du pouce : libellé court et coupé avec « … », libellé complet en info-bulle. */
  pouce?: boolean;
  className?: string;
  /** Erreur montrée par l'appelant (message de la barre du pouce) au lieu d'une ligne sous le bouton ; null l'efface. */
  onError?: (error: string | null) => void;
};

/** Geste qui règle une chose à faire sans quitter l'accueil : l'action, puis le bouton reste occupé jusqu'au plan rechargé. */
function GesteDoneButton({
  run,
  icon,
  label,
  short,
  gesteKey,
  size,
  variant = "ghost",
  pouce = false,
  className,
  onError,
}: GesteDoneProps & { run: () => Promise<{ error?: string }>; icon: React.ReactNode; label: string; short: string }) {
  const notifyHandled = useContext(HandledContext);
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const report = onError ?? setError;

  function handle() {
    report(null);
    startTransition(async () => {
      try {
        const result = await run();
        if (result.error) report(result.error);
        else {
          // Le bouton reste occupé jusqu'au plan rechargé, où cette chose à faire a disparu.
          setDone(true);
          notifyHandled(gesteKey);
        }
      } catch {
        report("Enregistrement impossible. Vérifiez votre connexion, puis réessayez.");
      }
    });
  }

  return (
    <>
      <Button
        variant={variant}
        size={size}
        icon={icon}
        loading={pending || done}
        onClick={handle}
        title={pouce ? label : undefined}
        className={className}
      >
        {pouce ? <span className="truncate">{short}</span> : label}
      </Button>
      {error && !onError && (
        <p role="alert" className="basis-full text-small text-danger">
          {error}
        </p>
      )}
    </>
  );
}

/** « Marquer comme répondu » (« Répondu » dans la barre du pouce) : le patron a répondu au client hors de l'application ; rien n'est envoyé. */
export function HandledButton({ quoteId, ...props }: GesteDoneProps & { quoteId: string }) {
  return (
    <GesteDoneButton
      {...props}
      run={() => markClientMessagesHandled(quoteId)}
      icon={<Check aria-hidden />}
      label="Marquer comme répondu"
      short="Répondu"
    />
  );
}

/**
 * « Ne pas l'envoyer » (devis prêt jamais envoyé : variante, devis abandonné) : le devis est classé perdu et quitte le plan
 * du jour ; envoyé plus tard, il rouvre son suivi.
 */
export function DismissButton({ quoteId, ...props }: GesteDoneProps & { quoteId: string }) {
  return (
    <GesteDoneButton
      {...props}
      run={() => dismissReadyQuote(quoteId)}
      icon={<X aria-hidden />}
      label="Ne pas l'envoyer"
      short="Ne pas l'envoyer"
    />
  );
}

/**
 * Barre du pouce de l'accueil, au téléphone seulement (à l'ordinateur, les boutons sont dans la carte) : le bouton principal
 * de « Maintenant », et un secondaire : « Répondu » pour un message de client, sinon le second bouton de la chose à faire,
 * sinon « Ne pas l'envoyer ». Une erreur de ces gestes s'affiche en une ligne au-dessus des boutons.
 */
export function BarreMaintenant({ geste }: { geste: Geste }) {
  const [error, setError] = useState<string | null>(null);
  const secondaire = barrePouceClass("secondaire");
  return (
    // mb-0 : la barre est fixe, mais space-y du parent (Tailwind 4 : marge basse) la remonterait de 24 px.
    <BarrePouce
      place="page"
      className="mb-0 lg:hidden"
      message={error && <BarrePouceMessage tone="erreur">{error}</BarrePouceMessage>}
    >
      {geste.handleQuoteId ? (
        <HandledButton quoteId={geste.handleQuoteId} gesteKey={geste.key} variant="secondary" pouce className={secondaire} onError={setError} />
      ) : geste.secondary ? (
        <GesteButton action={geste.secondary} variant="secondary" pouce className={secondaire} />
      ) : geste.dismissQuoteId ? (
        <DismissButton quoteId={geste.dismissQuoteId} gesteKey={geste.key} variant="secondary" pouce className={secondaire} onError={setError} />
      ) : null}
      <GesteButton action={geste.primary} variant="primary" pouce className={barrePouceClass("principal")} />
    </BarrePouce>
  );
}

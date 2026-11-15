"use client";

import { Check } from "lucide-react";
import { useId, useRef, useState } from "react";
import { BoutonRond } from "./bouton";
import { cn } from "./cn";

// Panneau non modal en bas de l'écran (maquette D, la lettre : « Question 1 sur 3 ») : une question, un champ et son bouton ✓
// intégré. La page reste lisible et touchable au-dessus (ce n'est pas une fenêtre) ; le panneau colle au bas de l'écran
// pendant que le texte défile, au-dessus des onglets s'il y en a.

export function PanneauQuestion({
  etiquette,
  aDroite,
  question,
  label,
  valeur,
  onChange,
  onValider,
  placeholder,
  enCours = false,
  className,
  children,
}: {
  /** Petite ligne grise au-dessus (« Question 1 sur 3 »). */
  etiquette?: React.ReactNode;
  /** À droite de l'étiquette (« Passer »). */
  aDroite?: React.ReactNode;
  question: string;
  /** Nom lu du champ et du bouton (« Adresse de l'entreprise »). */
  label: string;
  valeur: string;
  onChange: (valeur: string) => void;
  onValider: () => void;
  placeholder?: string;
  enCours?: boolean;
  className?: string;
  /** Sous le champ (message d'erreur, réponse gardée). */
  children?: React.ReactNode;
}) {
  const id = useId();
  const champ = useRef<HTMLInputElement>(null);
  // ✓ avec un champ vide : le panneau dit quoi faire (lu tout de suite) et remet le curseur dans le champ.
  const [vide, setVide] = useState(false);
  return (
    <section
      aria-labelledby={`${id}-q`}
      className={cn(
        "sticky bottom-(--onglets-reserve) z-20 mt-auto rounded-t-panneau bg-panneau pt-4 pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(16px+var(--zone-bas))] pl-[max(1rem,env(safe-area-inset-left))] shadow-flottante",
        className,
      )}
    >
      {(etiquette || aDroite) && (
        <div className="mx-1 mb-1 flex items-center justify-between gap-3 text-second font-semibold text-encre-2">
          <span>{etiquette}</span>
          {aDroite}
        </div>
      )}
      <h2 id={`${id}-q`} className="mx-1 mb-3 text-titre-panneau font-bold">
        {question}
      </h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (enCours) return;
          if (!valeur.trim()) {
            setVide(true);
            champ.current?.focus();
            return;
          }
          setVide(false);
          onValider();
        }}
        className={cn("flex items-center gap-2 rounded-full border-2 bg-carte py-1 pr-1 pl-[18px]", vide ? "border-erreur" : "border-encre")}
      >
        <input
          ref={champ}
          aria-label={label}
          aria-invalid={vide || undefined}
          aria-describedby={vide ? `${id}-vide` : undefined}
          value={valeur}
          placeholder={placeholder}
          onChange={(event) => {
            if (vide && event.target.value.trim()) setVide(false);
            onChange(event.target.value);
          }}
          className="min-h-12 min-w-0 flex-1 bg-transparent text-[17px] text-encre placeholder:text-encre-3 focus-visible:outline-none"
        />
        <BoutonRond type="submit" icone={Check} label={`Valider : ${label}`} variante="principal" disabled={enCours} className="[&_svg]:stroke-[2.6]" />
      </form>
      <p id={`${id}-vide`} role="alert" className="mx-1 text-second font-semibold text-erreur [&:not(:empty)]:mt-2">
        {vide ? `Écrivez d'abord la réponse${aDroite ? ", ou passez la question" : ""}.` : ""}
      </p>
      {children}
    </section>
  );
}

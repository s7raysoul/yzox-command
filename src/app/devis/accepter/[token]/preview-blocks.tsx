"use client";

import { PenLine, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, checkClass, labelClass, textareaClass } from "@/components/ui/field";
import { acceptConsent } from "@/quotes/client-space-rules";
import { SignedSelection, useChosenCount } from "./options";

// Aperçu « Voir comme le client » : les formulaires de l'espace client remplacés par des blocs inertes, sans action
// serveur. Ce que le client verra, sans que rien puisse être signé ni envoyé.

/** À la place de la signature : cadre en pointillé, case d'accord et bouton désactivés. */
export function PreviewAccept() {
  // Même texte de case que le client, selon les options cochées dans l'aperçu.
  const consent = acceptConsent(useChosenCount());
  return (
    <div className="space-y-5">
      <SignedSelection />
      <div>
        <span className={labelClass}>Signature</span>
        {/* Plaque blanche dans les deux modes, avec les filets fixes du vrai cadre (signature-pad.tsx) : le client voit la
            même, et le pointillé reste visible sur le blanc en mode sombre. */}
        <div aria-hidden className="relative mt-1.5 h-44 rounded-control border-2 border-dashed border-[#cdd0c8] bg-white lg:h-48">
          <div className="absolute inset-x-5 bottom-10 flex items-end gap-2 border-b border-[#cdd0c8] pb-1 text-[#9a9fa6]">
            <span className="text-section leading-none">×</span>
            <span className="text-small">Signez ici avec le doigt ou la souris</span>
          </div>
        </div>
      </div>
      <label className="flex items-start gap-2.5 text-body text-fg-2">
        <input type="checkbox" disabled className={cn(checkClass, "mt-1")} />
        {consent}
      </label>
      <Button variant="primary" disabled icon={<PenLine aria-hidden />} className="h-12 w-full text-body">
        Accepter le devis
      </Button>
      <p className="text-small text-muted">Dans l&apos;aperçu, rien ne peut être signé.</p>
    </div>
  );
}

/** À la place de « Poser une question » : le champ et le bouton, désactivés. */
export function PreviewQuestion() {
  return (
    <div className="space-y-4">
      <Field label="Votre question">
        <textarea disabled rows={4} placeholder="Par exemple : le délai, un poste à préciser, une variante…" className={textareaClass} />
      </Field>
      <Button disabled icon={<Send aria-hidden />} className="w-full sm:w-auto">
        Envoyer la question
      </Button>
    </div>
  );
}

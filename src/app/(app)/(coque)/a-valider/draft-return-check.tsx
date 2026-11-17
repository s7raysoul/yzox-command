"use client";

import { useEffect, useEffectEvent, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Sheet } from "@/components/ui/dialog";
import { markDraftSent } from "@/app/(app)/_lettres/lettre-actions";
import { markFollowUpSent } from "@/app/(app)/_lettres/relance-actions";
import { noterOuverteDansLaMessagerie } from "../../_lettres/actions";

// Retour dans l'application après un brouillon ou une relance ouverts dans la messagerie : la question « L'e-mail est
// parti ? » est posée au retour, comme au Tri, pour que l'envoi soit noté (et la prochaine action posée) sans rien ressaisir.

const KEY = "yzox:brouillon-retour";
// En dessous, l'utilisateur n'a pas eu le temps d'écrire (lien touché par erreur, retour immédiat).
const DELAY_MS = 4000;
// Au-delà, la question n'a plus de sens : l'entrée est oubliée.
const EXPIRY_MS = 6 * 3600_000;

type Outbound = { kind: "brouillon" | "relance"; id: string; at: number; recipient: string; project: string };

/** À appeler au toucher de « Ouvrir dans ma messagerie » d'une lettre ou d'une relance (le stockage peut être bloqué). */
export function rememberDraftOutbound(outbound: Omit<Outbound, "at">) {
  // Une lettre ouverte dans la messagerie : « Est-elle partie ? » la montre aussi sur un autre appareil (lot 4). Sans attendre :
  // le lien s'ouvre de toute façon ; un refus (lettre déjà partie) ne change rien ici.
  if (outbound.kind === "brouillon") void noterOuverteDansLaMessagerie(outbound.id).catch(() => undefined);
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...outbound, at: Date.now() }));
  } catch {
    // Sans stockage, la question n'est pas posée : l'envoi se note depuis le brouillon (statut « Envoyé »).
  }
}

function readOutbound(): Outbound | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Partial<Outbound> | null;
    if (!value || typeof value.id !== "string" || (value.kind !== "brouillon" && value.kind !== "relance") || typeof value.at !== "number") return null;
    return { kind: value.kind, id: value.id, at: value.at, recipient: String(value.recipient ?? ""), project: String(value.project ?? "") };
  } catch {
    return null;
  }
}

function forget() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {}
}

/**
 * Feuille « L'e-mail est parti ? », posée au retour (onglet de nouveau visible, ou fenêtre de nouveau au premier plan) plus
 * de 4 secondes après l'ouverture de la messagerie. « Oui, il est parti » note l'envoi (markDraftSent ou markFollowUpSent) ;
 * le résultat (« Envoi noté. Prochaine action le 11 nov. ») est annoncé à l'endroit où le composant est placé.
 */
export function DraftReturnCheck({ className }: { className?: string }) {
  const [pending, setPending] = useState<Outbound | null>(null);
  const [result, setResult] = useState<{ text: string; error: boolean } | null>(null);
  const [saving, startTransition] = useTransition();

  const check = useEffectEvent(() => {
    if (document.visibilityState !== "visible" || pending) return;
    const outbound = readOutbound();
    if (!outbound) return;
    const elapsed = Date.now() - outbound.at;
    if (elapsed > EXPIRY_MS) forget();
    else if (elapsed > DELAY_MS) {
      setResult(null);
      setPending(outbound);
    }
  });

  useEffect(() => {
    const onChange = () => check();
    // Au chargement aussi (la messagerie a pu recharger la page) ; après coup pour ne pas écrire pendant l'hydratation.
    const timer = window.setTimeout(onChange, 0);
    document.addEventListener("visibilitychange", onChange);
    window.addEventListener("focus", onChange);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onChange);
      window.removeEventListener("focus", onChange);
    };
  }, []);

  function close() {
    // Pendant l'enregistrement, la feuille reste ouverte (verrouillée) jusqu'à la réponse.
    if (saving) return;
    forget();
    setPending(null);
    // Une erreur concerne cette feuille seulement : elle ne doit pas réapparaître au prochain retour.
    setResult((r) => (r?.error ? null : r));
  }

  function save() {
    const outbound = pending;
    if (!outbound) return;
    startTransition(async () => {
      let response;
      try {
        response = outbound.kind === "relance" ? await markFollowUpSent(outbound.id) : await markDraftSent(outbound.id);
      } catch {
        response = { error: "Pas de réseau : l'envoi n'a pas été noté. Réessayez." };
      }
      if (response?.error) {
        setResult({ text: response.error, error: true });
        return;
      }
      setResult({ text: response?.message ?? "Envoi noté.", error: false });
      forget();
      setPending(null);
    });
  }

  const project = pending?.project.replace(/[.\s]+$/, "");
  const about = pending
    ? `Pour ${pending.recipient || "le destinataire"}, au sujet de ${project ? `« ${project} »` : "ce chantier"}.`
    : "";

  const done = result && !result.error ? result.text : null;

  return (
    <>
      {/* Zone annoncée toujours présente (hors du flux) ; la phrase visible n'occupe de place que lorsqu'elle existe. */}
      <div aria-live="polite" className="sr-only">
        {done}
      </div>
      {done && (
        <p aria-hidden className={cn("text-small text-success", className)}>
          {done}
        </p>
      )}
      <Sheet open={pending !== null} onClose={close} title="L'e-mail est parti ?" description={about} locked={saving}>
        <div className="min-h-0 overflow-y-auto px-5 pt-4 pb-5">
          <div className="flex flex-col gap-2">
            <Button variant="primary" className="h-12 w-full" loading={saving} onClick={save}>
              Oui, il est parti
            </Button>
            <Button className="h-12 w-full" onClick={close}>
              Pas encore
            </Button>
          </div>
          {result?.error && (
            <p role="alert" className="mt-3 text-small text-danger">
              {result.text}
            </p>
          )}
        </div>
      </Sheet>
    </>
  );
}

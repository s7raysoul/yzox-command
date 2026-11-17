"use client";

import { useEffect, useEffectEvent, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";
import { Field, inputClass } from "@/components/ui/field";
import type { CallResponse } from "@/contacts/send";
import { addDays } from "@/documents/status";
import { todayZurich } from "@/lib/format";
import { markContactSent } from "@/app/(app)/_lettres/lettre-commune-actions";
import { sheetOptionClass } from "./reason-sheet";

// Retour dans l'application après un e-mail ouvert dans la messagerie ou un appel : la question « c'est parti ? » est posée
// au retour, pour que l'envoi soit noté (et la prochaine action posée) sans rien ressaisir.

const KEY = "yzox:tri-retour";
// En dessous, l'utilisateur n'a pas eu le temps d'écrire ni d'appeler (lien touché par erreur, retour immédiat).
const DELAY_MS = 4000;
// Au-delà, la question n'a plus de sens : l'entrée est oubliée.
const EXPIRY_MS = 6 * 3600_000;

type Outbound = { contactId: string; kind: "mail" | "call"; at: number; recipient: string; project: string };

/** À appeler au toucher de « Ouvrir dans ma messagerie » ou « Appeler » (dans un try : le stockage peut être bloqué). */
export function rememberOutbound(outbound: Omit<Outbound, "at">) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...outbound, at: Date.now() }));
  } catch {
    // Sans stockage, la question n'est pas posée : l'envoi se note depuis la page du message commun.
  }
}

function readOutbound(): Outbound | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Partial<Outbound> | null;
    if (!value || typeof value.contactId !== "string" || (value.kind !== "mail" && value.kind !== "call") || typeof value.at !== "number") return null;
    return { contactId: value.contactId, kind: value.kind, at: value.at, recipient: String(value.recipient ?? ""), project: String(value.project ?? "") };
  } catch {
    return null;
  }
}

function forget() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {}
}

const CALL_ANSWERS: { response: CallResponse; label: string; date?: "visite" | "rappel" }[] = [
  { response: "interesse", label: "Intéressé" },
  { response: "visite", label: "Visite prévue…", date: "visite" },
  { response: "rappeler", label: "Rappeler le…", date: "rappel" },
  { response: "injoignable", label: "Pas joignable" },
  { response: "pas_interesse", label: "Pas intéressé" },
];

/**
 * Feuille posée au retour (onglet de nouveau visible, ou fenêtre de nouveau au premier plan) plus de 4 secondes après
 * l'ouverture de la messagerie ou de l'appel : « L'e-mail est parti ? » ou « Comment s'est passé l'appel ? ».
 * Le message de résultat (« Envoyé. Prochaine action le 5 nov. ») s'affiche à l'endroit où le composant est placé, ou passe
 * à onSent quand la liste qui l'accueille peut disparaître avec l'envoi (plateau « Messages communs » vidé).
 */
export function ReturnCheck({ className, onSent }: { className?: string; onSent?: (text: string) => void }) {
  const [pending, setPending] = useState<Outbound | null>(null);
  const [dateFor, setDateFor] = useState<CallResponse | null>(null);
  const [day, setDay] = useState("");
  const [result, setResult] = useState<{ text: string; error: boolean } | null>(null);
  const [saving, startTransition] = useTransition();

  const check = useEffectEvent(() => {
    if (document.visibilityState !== "visible" || pending) return;
    const outbound = readOutbound();
    if (!outbound) return;
    const elapsed = Date.now() - outbound.at;
    if (elapsed > EXPIRY_MS) forget();
    else if (elapsed > DELAY_MS) setPending(outbound);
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
    forget();
    setPending(null);
    setDateFor(null);
    setDay("");
    // Une erreur concerne cette feuille seulement : elle ne doit pas réapparaître au prochain retour.
    setResult((r) => (r?.error ? null : r));
  }

  function save(call?: { response: CallResponse; date?: string | null }) {
    const outbound = pending;
    if (!outbound) return;
    startTransition(async () => {
      let response;
      try {
        response = await markContactSent(outbound.contactId, outbound.kind === "call" ? "telephone" : "messagerie", call);
      } catch {
        response = { error: "Pas de réseau : l'envoi n'a pas été noté. Réessayez." };
      }
      if (response?.error) {
        setResult({ text: response.error, error: true });
        return;
      }
      const text = response?.message ?? "Envoi noté.";
      if (onSent) onSent(text);
      setResult(onSent ? null : { text, error: false });
      close();
    });
  }

  const today = todayZurich();
  const mail = pending?.kind === "mail";
  const project = pending?.project.replace(/[.\s]+$/, "");
  const about = pending
    ? `${mail ? "Pour" : "Avec"} ${pending.recipient || "le destinataire"}, au sujet de ${project ? `« ${project} »` : "ce chantier"}.`
    : "";

  return (
    <>
      {!onSent && (
        <div aria-live="polite" className={className}>
          {result && !result.error && <p className="text-small text-success">{result.text}</p>}
        </div>
      )}
      <Sheet open={pending !== null} onClose={close} title={mail ? "L'e-mail est parti ?" : "Comment s'est passé l'appel ?"} description={about} locked={saving}>
        <div className="min-h-0 overflow-y-auto px-5 pt-4 pb-5">
          {mail ? (
            <div className="flex flex-col gap-2">
              <Button variant="primary" className="h-12 w-full" loading={saving} onClick={() => save()}>
                Oui, il est parti
              </Button>
              <Button className="h-12 w-full" disabled={saving} onClick={close}>
                Pas encore
              </Button>
            </div>
          ) : dateFor ? (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                save({ response: dateFor, date: day });
              }}
            >
              <Field label={dateFor === "visite" ? "Date de la visite" : "Rappeler le"}>
                <input type="date" autoFocus required min={today} value={day} onChange={(event) => setDay(event.target.value)} className={inputClass} />
              </Field>
              <Button type="submit" variant="primary" className="h-12 w-full" loading={saving} disabled={!day}>
                Enregistrer
              </Button>
              <Button className="w-full" variant="ghost" disabled={saving} onClick={() => setDateFor(null)}>
                Retour
              </Button>
            </form>
          ) : (
            <ul className="space-y-2">
              {CALL_ANSWERS.map((answer) => (
                <li key={answer.response}>
                  <button
                    type="button"
                    className={sheetOptionClass}
                    disabled={saving}
                    onClick={() => {
                      if (!answer.date) return save({ response: answer.response });
                      setDay(answer.date === "rappel" ? addDays(today, 2) : "");
                      setDateFor(answer.response);
                    }}
                  >
                    {answer.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {result?.error && <p className="mt-3 text-small text-danger">{result.text}</p>}
        </div>
      </Sheet>
    </>
  );
}

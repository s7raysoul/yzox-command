"use client";

import { CircleCheck, RotateCcw, Send } from "lucide-react";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { DictationButton } from "@/components/ui/dictation-button";
import { Field, FormMessage, inputClass, textareaClass } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { MESSAGE_MAX, PHONE_MAX } from "@/quotes/client-space-rules";
import { askQuestionAction, requestNewVersionAction, type MessageState } from "./actions";

// Formulaires des messages du client : question sur le devis, demande de nouvelle version. Champs contrôlés : React vide
// le formulaire après chaque envoi, le texte reste en place après un refus.

/** Phrase dictée ajoutée à la fin du texte, avec une majuscule en début de phrase. */
function appendDictation(current: string, text: string) {
  const sentenceStart = !current.trim() || /[.!?:]\s*$/.test(current);
  const phrase = sentenceStart ? text.charAt(0).toUpperCase() + text.slice(1) : text;
  return (current.trim() ? `${current.replace(/\s+$/, "")} ${phrase}` : phrase).slice(0, MESSAGE_MAX);
}

function PhoneField({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return (
    <Field label={label} optional>
      <input
        type="tel"
        name="phone"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={PHONE_MAX}
        autoComplete="tel"
        inputMode="tel"
        className={inputClass}
      />
    </Field>
  );
}

/** « Poser une question » : texte (dictée possible) et téléphone facultatif pour être rappelé. */
export function QuestionForm({ token }: { token: string }) {
  // Une nouvelle clé remet le formulaire à zéro pour une autre question.
  const [round, setRound] = useState(0);
  return <QuestionFormRound key={round} token={token} onAnother={() => setRound((r) => r + 1)} />;
}

function QuestionFormRound({ token, onAnother }: { token: string; onAnother: () => void }) {
  const [state, formAction, pending] = useActionState<MessageState, FormData>(askQuestionAction.bind(null, token), null);
  const [body, setBody] = useState("");
  const [phone, setPhone] = useState("");

  if (state?.message) {
    return (
      <div className="space-y-3">
        <Notice tone="success" icon={<CircleCheck aria-hidden />}>
          <span role="status">{state.message}</span>
        </Notice>
        <Button size="sm" variant="ghost" onClick={onAnother}>
          Poser une autre question
        </Button>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      <div className="space-y-2">
        <Field label="Votre question">
          <textarea
            name="body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            required
            maxLength={MESSAGE_MAX}
            rows={4}
            placeholder="Par exemple : le délai, un poste à préciser, une variante…"
            className={textareaClass}
          />
        </Field>
        <DictationButton disabled={pending} onText={(text) => setBody((current) => appendDictation(current, text))} />
      </div>
      <PhoneField value={phone} onChange={setPhone} label="Téléphone pour être rappelé" />
      {state?.error && <FormMessage>{state.error}</FormMessage>}
      <Button type="submit" icon={<Send aria-hidden />} loading={pending} className="w-full sm:w-auto">
        {pending ? "Envoi…" : "Envoyer la question"}
      </Button>
    </form>
  );
}

/**
 * « Demander une nouvelle version » : un clic suffit ; une précision et un téléphone peuvent être ajoutés (repliés).
 * Le message arrive à l'équipe comme une question.
 */
export function NewVersionRequest({ token, className }: { token: string; className?: string }) {
  const [state, formAction, pending] = useActionState<MessageState, FormData>(requestNewVersionAction.bind(null, token), null);
  const [body, setBody] = useState("");
  const [phone, setPhone] = useState("");

  if (state?.message) {
    return (
      <Notice tone="success" icon={<CircleCheck aria-hidden />} className={className}>
        <span role="status">{state.message}</span>
      </Notice>
    );
  }

  return (
    <form action={formAction} className={className}>
      <details className="group">
        <summary className="inline-flex min-h-10 cursor-pointer list-none items-center text-small font-medium text-accent [&::-webkit-details-marker]:hidden">
          <span className="group-open:hidden">Ajouter une précision ou un téléphone</span>
          <span className="hidden group-open:inline">Précision et téléphone</span>
        </summary>
        <div className="mt-2 space-y-4">
          <Field label="Précision" optional>
            <textarea name="body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={MESSAGE_MAX} rows={3} className={textareaClass} />
          </Field>
          <PhoneField value={phone} onChange={setPhone} label="Téléphone pour être rappelé" />
        </div>
      </details>
      {state?.error && <FormMessage className="mt-4">{state.error}</FormMessage>}
      <Button type="submit" variant="primary" icon={<RotateCcw aria-hidden />} loading={pending} className="mt-4 h-12 w-full text-body sm:w-auto">
        {pending ? "Envoi…" : "Demander une nouvelle version"}
      </Button>
    </form>
  );
}

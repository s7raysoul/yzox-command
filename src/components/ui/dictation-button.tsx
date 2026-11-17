"use client";

import { Mic, MicOff } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "./button";
import { cn } from "./cn";

// Reconnaissance vocale du navigateur (Web Speech API) : Chrome, Edge et Safari (iPhone compris), pas Firefox.
// Les types ne sont pas dans la bibliothèque DOM de TypeScript : seulement ce dont on se sert.
type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type RecognitionEvent = { resultIndex: number; results: { length: number; [index: number]: RecognitionResult } };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionConstructor = new () => Recognition;

const noop = () => () => {};

function recognitionClass() {
  const w = window as unknown as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const ERRORS: Record<string, string> = {
  "not-allowed": "Micro refusé : autorisez le micro pour ce site dans les réglages du navigateur.",
  "service-not-allowed": "Dictée refusée par le navigateur : autorisez le micro pour ce site.",
  "audio-capture": "Aucun micro détecté : branchez-en un ou utilisez le micro du clavier.",
  network: "Dictée impossible sans connexion internet.",
};

/**
 * Bouton de dictée : le texte reconnu est transmis phrase par phrase (onText) ; la phrase en cours s'affiche en gris
 * sous le bouton. La dictée continue jusqu'au clic sur « Arrêter » (le navigateur la coupe parfois après un silence :
 * elle reprend toute seule).
 */
export function DictationButton({
  onText,
  disabled = false,
  className,
  aide = "Reconnaissance vocale de votre navigateur (Apple ou Google).",
  classeBouton,
}: {
  onText: (text: string) => void;
  disabled?: boolean;
  className?: string;
  /** La phrase à côté de « Dicter » (par défaut : celle d'aujourd'hui, partout ailleurs inchangée). */
  aide?: string;
  /** Classe ajoutée au bouton (une hauteur au doigt, « h-11 ») ; sans elle, le bouton d'aujourd'hui. */
  classeBouton?: string;
}) {
  // Détection dans le navigateur seulement (null au rendu serveur, qui ne connaît pas le navigateur).
  const supported = useSyncExternalStore(noop, () => recognitionClass() !== null, () => null);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const recognition = useRef<Recognition | null>(null);
  // Dictée voulue par l'utilisateur : distingue un arrêt demandé d'une coupure du navigateur.
  const wanted = useRef(false);
  const onTextRef = useRef(onText);
  useEffect(() => {
    onTextRef.current = onText;
  });

  function stop() {
    wanted.current = false;
    recognition.current?.stop();
    setListening(false);
    setInterim("");
  }

  function start(lang = "fr-CH") {
    const Recognition = recognitionClass();
    if (!Recognition) return;
    setError(null);
    const rec = new Recognition();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (event) => {
      let pending = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result[0].transcript.trim();
        if (result.isFinal) {
          if (text) onTextRef.current(text);
        } else {
          pending += ` ${text}`;
        }
      }
      setInterim(pending.trim());
    };
    rec.onerror = (event) => {
      // Silence : le navigateur s'arrête puis la dictée reprend (onend). Abandon : arrêt demandé.
      if (event.error === "no-speech" || event.error === "aborted") return;
      if (event.error === "language-not-supported" && lang !== "fr-FR") {
        // Français de Suisse inconnu de ce navigateur : français de France.
        rec.onend = null;
        recognition.current = null;
        start("fr-FR");
        return;
      }
      wanted.current = false;
      setError(ERRORS[event.error] ?? "Dictée interrompue : réessayez.");
    };
    rec.onend = () => {
      if (wanted.current && recognition.current === rec) {
        try {
          rec.start();
          return;
        } catch {
          wanted.current = false;
        }
      }
      setListening(false);
      setInterim("");
    };
    recognition.current = rec;
    wanted.current = true;
    try {
      rec.start();
      setListening(true);
    } catch {
      wanted.current = false;
      setError("Dictée impossible pour le moment : réessayez.");
    }
  }

  // Formulaire envoyé ou page quittée : le micro est coupé.
  useEffect(() => {
    if (disabled && wanted.current) stop();
  }, [disabled]);
  useEffect(
    () => () => {
      wanted.current = false;
      recognition.current?.abort();
    },
    [],
  );

  if (supported === null) return null;
  if (!supported) {
    return (
      <p className={cn("text-small text-muted", className)}>
        Pour dicter, ouvrez l&apos;application dans Chrome, Edge ou Safari, ou utilisez le micro du clavier de votre téléphone.
      </p>
    );
  }

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {listening ? (
          <Button size="sm" icon={<MicOff aria-hidden />} onClick={stop} aria-pressed="true" className={classeBouton}>
            Arrêter la dictée
          </Button>
        ) : (
          <Button size="sm" icon={<Mic aria-hidden />} onClick={() => start()} disabled={disabled} aria-pressed="false" className={classeBouton}>
            Dicter
          </Button>
        )}
        {listening ? (
          <span role="status" className="flex items-center gap-2 text-small text-fg-2">
            <span className="size-2 rounded-full bg-danger motion-safe:animate-pulse" aria-hidden />
            À l&apos;écoute : parlez, le texte s&apos;ajoute au champ.
          </span>
        ) : (
          <span className="text-small text-muted">{aide}</span>
        )}
      </div>
      {interim && (
        <p className="text-small text-muted" aria-hidden>
          {interim}…
        </p>
      )}
      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

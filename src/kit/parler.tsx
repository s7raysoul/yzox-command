"use client";

import { Mic } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "./cn";

// « Parler » (kit v4) : la dictée du navigateur (Web Speech API : Chrome, Edge, Safari, iPhone compris ; pas Firefox), avec le
// même moteur et les mêmes messages que la dictée de l'ancien kit (src/components/ui/dictation-button.tsx, figée avec l'espace du
// client : elle n'est ni importée ni changée ici). Un gros bouton d'encre, « J'écoute… Touchez pour arrêter » pendant l'écoute ;
// le texte reconnu est rendu phrase par phrase (onTexte) : c'est l'écran qui le pose dans son champ.

type Resultat = { isFinal: boolean; 0: { transcript: string } };
type Evenement = { resultIndex: number; results: { length: number; [index: number]: Resultat } };
type Reconnaissance = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: Evenement) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type ConstructeurReconnaissance = new () => Reconnaissance;

const rien = () => () => {};

function classeDeReconnaissance() {
  const w = window as unknown as { SpeechRecognition?: ConstructeurReconnaissance; webkitSpeechRecognition?: ConstructeurReconnaissance };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Les refus du navigateur, dits avec les mots de la dictée de toujours. */
export const ERREURS_DICTEE: Record<string, string> = {
  "not-allowed": "Micro refusé : autorisez le micro pour ce site dans les réglages du navigateur.",
  "service-not-allowed": "Dictée refusée par le navigateur : autorisez le micro pour ce site.",
  "audio-capture": "Aucun micro détecté : branchez-en un ou utilisez le micro du clavier.",
  network: "Dictée impossible sans connexion internet.",
};

/** Ajoute une phrase dictée au texte déjà là (une espace entre les deux, jamais deux). */
export function ajouterLaPhrase(avant: string, phrase: string): string {
  const a = avant.replace(/\s+$/, "");
  const p = phrase.trim();
  if (!p) return avant;
  return a ? `${a} ${p}` : p;
}

/**
 * La dictée : `ecoute` (on écoute), `enCours` (la phrase pas encore finie, en gris), `erreur`, `possible` (null : on ne sait
 * pas encore, au rendu du serveur). Elle continue jusqu'à `arreter` (le navigateur la coupe parfois après un silence : elle
 * reprend toute seule).
 */
export function useDictee(onTexte: (texte: string) => void, { coupee = false }: { coupee?: boolean } = {}) {
  const possible = useSyncExternalStore(rien, () => classeDeReconnaissance() !== null, () => null);
  const [ecoute, setEcoute] = useState(false);
  const [enCours, setEnCours] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const reco = useRef<Reconnaissance | null>(null);
  // Dictée voulue : distingue un arrêt demandé d'une coupure du navigateur.
  const voulue = useRef(false);
  const onTexteRef = useRef(onTexte);
  useEffect(() => {
    onTexteRef.current = onTexte;
  });

  function arreter() {
    voulue.current = false;
    reco.current?.stop();
    setEcoute(false);
    setEnCours("");
  }

  function commencer(langue = "fr-CH") {
    const Classe = classeDeReconnaissance();
    if (!Classe) return;
    setErreur(null);
    const r = new Classe();
    r.lang = langue;
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (event) => {
      let attente = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const t = res[0].transcript.trim();
        if (res.isFinal) {
          if (t) onTexteRef.current(t);
        } else attente += ` ${t}`;
      }
      setEnCours(attente.trim());
    };
    r.onerror = (event) => {
      if (event.error === "no-speech" || event.error === "aborted") return;
      if (event.error === "language-not-supported" && langue !== "fr-FR") {
        r.onend = null;
        reco.current = null;
        commencer("fr-FR");
        return;
      }
      voulue.current = false;
      setErreur(ERREURS_DICTEE[event.error] ?? "Dictée interrompue : réessayez.");
    };
    r.onend = () => {
      if (voulue.current && reco.current === r) {
        try {
          r.start();
          return;
        } catch {
          voulue.current = false;
        }
      }
      setEcoute(false);
      setEnCours("");
    };
    reco.current = r;
    voulue.current = true;
    try {
      r.start();
      setEcoute(true);
    } catch {
      voulue.current = false;
      setErreur("Dictée impossible pour le moment : réessayez.");
    }
  }

  // Panneau fermé, demande envoyée : le micro est coupé.
  useEffect(() => {
    if (coupee && voulue.current) arreter();
  }, [coupee]);
  useEffect(
    () => () => {
      voulue.current = false;
      reco.current?.abort();
    },
    [],
  );

  return { possible, ecoute, enCours, erreur, commencer: () => commencer(), arreter };
}

/**
 * Le gros bouton « Parler » : d'encre, toute la largeur, 52 px. Pendant l'écoute, « J'écoute… Touchez pour arrêter », un point
 * qui bat (sans battement si l'appareil réduit les animations) et la phrase en cours dessous. Sans dictée dans ce navigateur :
 * une phrase dit comment faire (le micro du clavier), jamais un bouton mort.
 */
export function BoutonParler({ onTexte, coupee = false, className }: { onTexte: (texte: string) => void; coupee?: boolean; className?: string }) {
  const d = useDictee(onTexte, { coupee });
  if (d.possible === null) return null;
  if (!d.possible) {
    return <p className={cn("mx-1 text-second text-encre-2", className)}>Pour parler, ouvrez l&apos;application dans Chrome, Edge ou Safari, ou touchez le micro du clavier de votre téléphone.</p>;
  }
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <button
        type="button"
        aria-pressed={d.ecoute}
        disabled={coupee}
        onClick={() => (d.ecoute ? d.arreter() : d.commencer())}
        className="inline-flex min-h-13 w-full items-center justify-center gap-2.5 rounded-full bg-encre px-[22px] text-bouton font-bold text-fond transition-opacity hover:opacity-90 disabled:opacity-45 motion-reduce:transition-none"
      >
        {d.ecoute ? (
          <>
            <span aria-hidden className="size-2.5 rounded-full bg-erreur motion-safe:animate-pulse" />
            J&apos;écoute… Touchez pour arrêter
          </>
        ) : (
          <>
            <Mic aria-hidden className="size-[22px] stroke-2" />
            Parler
          </>
        )}
      </button>
      {d.ecoute && (
        <p role="status" className="mx-1 text-second text-encre-2">
          {d.enCours ? `${d.enCours}…` : "Parlez : votre phrase s'écrit dans la demande."}
        </p>
      )}
      {d.erreur && (
        <p role="alert" className="mx-1 text-second font-semibold text-erreur">
          {d.erreur}
        </p>
      )}
    </div>
  );
}

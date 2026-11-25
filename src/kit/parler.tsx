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

/**
 * Les refus du navigateur, dits avec les mots de la dictée de toujours. `network` : le service de dictée du navigateur ne
 * répond pas (un navigateur qui n'a pas ce service, un bloqueur, un VPN) ; la connexion du patron, elle, marche (25.11.2026 :
 * « Dictée impossible sans connexion internet » l'accusait à tort). Sur Mac, la dictée du système marche dans le champ.
 */
export const ERREURS_DICTEE: Record<string, string> = {
  "not-allowed": "Micro refusé : autorisez le micro pour ce site dans les réglages du navigateur.",
  "service-not-allowed": "Dictée refusée par le navigateur : autorisez le micro pour ce site.",
  "audio-capture": "Aucun micro détecté : branchez-en un ou utilisez le micro du clavier.",
  // Les mêmes mots sous une demande et sous la réponse à une question.
  network: "La dictée de ce navigateur ne répond pas. Écrivez, ou dictez avec le micro de votre clavier.",
};

/** La phrase d'un refus du navigateur. */
export function phraseDeLErreur(code: string): string {
  return ERREURS_DICTEE[code] ?? "Dictée interrompue : réessayez.";
}

// ——— La dictée qui ne répond pas, retenue pour la visite ———
//
// Après une erreur `network`, « Parler » n'est plus le premier geste proposé : le champ passe devant (et prend le focus), la
// phrase d'aide reste visible, le bouton reste (plus discret). Retenu pour la session de l'onglet (sessionStorage), simple
// confort d'affichage : sans stockage (navigation privée, stockage bloqué), seulement jusqu'au prochain chargement.

export const CLE_DICTEE_MUETTE = "dictee-muette";
type Stockage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const ecouteurs = new Set<() => void>();
/** La dernière valeur connue, quand le stockage manque. */
let muetteEnMemoire = false;

function stockageDeSession(): Stockage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** La dictée de ce navigateur a-t-elle déjà fait défaut pendant cette visite ? */
export function lireDicteeMuette(stockage: Stockage | null = stockageDeSession()): boolean {
  try {
    if (stockage) return stockage.getItem(CLE_DICTEE_MUETTE) === "1";
  } catch {
    // Stockage refusé : la mémoire de la page.
  }
  return muetteEnMemoire;
}

/** Retient (ou oublie, après une dictée réussie) que la dictée de ce navigateur ne répond pas. */
export function noterDicteeMuette(muette: boolean, stockage: Stockage | null = stockageDeSession()): void {
  muetteEnMemoire = muette;
  try {
    if (muette) stockage?.setItem(CLE_DICTEE_MUETTE, "1");
    else stockage?.removeItem(CLE_DICTEE_MUETTE);
  } catch {
    // Stockage refusé : la mémoire de la page suffit.
  }
  for (const e of ecouteurs) e();
}

function suivreDicteeMuette(rappel: () => void) {
  ecouteurs.add(rappel);
  return () => {
    ecouteurs.delete(rappel);
  };
}

/** La dictée ne répond pas dans ce navigateur (retenu pour la visite) ; au rendu du serveur : non. */
export function useDicteeMuette(): boolean {
  return useSyncExternalStore(suivreDicteeMuette, () => lireDicteeMuette(), () => false);
}

/**
 * Comment se montre la dictée : « rien » (on ne sait pas encore, au rendu du serveur), « phrase » (aucune dictée dans ce
 * navigateur : une phrase, jamais un bouton qui aurait l'air de marcher), « discret » (elle n'a pas répondu pendant cette
 * visite : le champ passe devant), « principal » (le gros bouton d'encre, avant le champ).
 */
export function presentationDeLaDictee({ possible, muette }: { possible: boolean | null; muette: boolean }): "rien" | "phrase" | "discret" | "principal" {
  if (possible === null) return "rien";
  if (!possible) return "phrase";
  return muette ? "discret" : "principal";
}

/** Sans dictée dans ce navigateur : ce que dit la phrase à la place du bouton. */
export const SANS_DICTEE = "Pour parler, ouvrez l'application dans Chrome, Edge ou Safari, ou touchez le micro du clavier de votre téléphone.";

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
export function useDictee(onTexte: (texte: string) => void, { coupee = false, onMuette }: { coupee?: boolean; onMuette?: () => void } = {}) {
  const possible = useSyncExternalStore(rien, () => classeDeReconnaissance() !== null, () => null);
  const [ecoute, setEcoute] = useState(false);
  const [enCours, setEnCours] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const reco = useRef<Reconnaissance | null>(null);
  // Dictée voulue : distingue un arrêt demandé d'une coupure du navigateur.
  const voulue = useRef(false);
  const onTexteRef = useRef(onTexte);
  const onMuetteRef = useRef(onMuette);
  useEffect(() => {
    onTexteRef.current = onTexte;
    onMuetteRef.current = onMuette;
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
          if (t) {
            onTexteRef.current(t);
            // La dictée a marché : elle redevient le premier geste proposé.
            if (lireDicteeMuette()) noterDicteeMuette(false);
          }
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
      setErreur(phraseDeLErreur(event.error));
      if (event.error === "network") {
        noterDicteeMuette(true);
        onMuetteRef.current?.();
      }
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
 * une phrase dit comment faire (le micro du clavier), jamais un bouton mort. La dictée n'a pas répondu pendant cette visite
 * (useDicteeMuette) : un bouton discret, la phrase d'aide visible ; `champ` (l'id du champ de la demande) prend le focus dès
 * l'erreur. L'écran met alors le champ avant le bouton.
 */
export function BoutonParler({ onTexte, coupee = false, className, champ }: { onTexte: (texte: string) => void; coupee?: boolean; className?: string; champ?: string }) {
  // Le focus va au champ après le rendu qui le passe devant le bouton (le déplacer plus tôt le lui ferait perdre).
  const d = useDictee(onTexte, { coupee, onMuette: () => (champ ? void setTimeout(() => document.getElementById(champ)?.focus(), 50) : undefined) });
  const muette = useDicteeMuette();
  const presentation = presentationDeLaDictee({ possible: d.possible, muette });
  if (presentation === "rien") return null;
  if (presentation === "phrase") return <p className={cn("mx-1 text-second text-encre-2", className)}>{SANS_DICTEE}</p>;
  const discret = presentation === "discret";
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {discret && !d.erreur && !d.ecoute && <p className="mx-1 text-second text-encre-2">{ERREURS_DICTEE.network}</p>}
      <button
        type="button"
        aria-pressed={d.ecoute}
        disabled={coupee}
        onClick={() => (d.ecoute ? d.arreter() : d.commencer())}
        className={cn(
          "inline-flex w-full items-center justify-center gap-2.5 rounded-full px-[22px] transition-opacity disabled:opacity-45 motion-reduce:transition-none",
          discret
            ? "min-h-12 text-courant font-semibold text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2"
            : "min-h-13 bg-encre text-bouton font-bold text-fond hover:opacity-90",
        )}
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

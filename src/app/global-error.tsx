"use client";

import "./globals.css";
import { useEffect } from "react";
import { Bouton } from "@/kit/bouton";
import { pourLeJournal } from "@/lib/journal";

/**
 * Dernier filet : une erreur que rien d'autre n'a rattrapée (mise en page racine, réponse du serveur coupée avant la fin).
 * Sans ce fichier, Next montre son propre écran, en anglais. Ici : les mots des autres écrans d'erreur (« Cette page n'a pas
 * pu s'afficher », « Réessayer »), sans nom ni signe de l'outil (cet écran peut aussi s'afficher sur une page du client).
 * « Réessayer » recharge la page entière : cet écran remplace tout le document, il n'y a rien à relire sur place.
 */
export default function ErreurGlobale({ error }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error("Écran d'erreur global :", pourLeJournal(error));
  }, [error]);

  // Erreur du serveur : seule sa référence arrive ici (le message reste dans les journaux du serveur).
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;

  return (
    <html lang="fr-CH" className="h-full antialiased">
      <body className="flex min-h-full flex-col items-center justify-center bg-fond px-4 py-10 font-sans text-encre">
        <title>Cette page n&apos;a pas pu s&apos;afficher</title>
        <main className="w-full max-w-[420px] rounded-carte bg-carte px-6 pt-7 pb-6 text-center shadow-carte">
          <h1 className="text-titre-panneau font-bold">Cette page n&apos;a pas pu s&apos;afficher</h1>
          <p className="mx-auto mt-2 max-w-[34ch] text-courant text-encre-2">Vérifiez votre connexion, puis réessayez.</p>
          <div className="mt-5 flex justify-center">
            <Bouton onClick={() => window.location.reload()}>Réessayer</Bouton>
          </div>
          {digest && <p className="mt-4 text-second text-encre-2 tabular-nums">Référence : {digest}</p>}
        </main>
      </body>
    </html>
  );
}

"use client";

import { useActionState, useRef, useState } from "react";
import { regenerateCalendarLink } from "./actions";

/** Lien d'abonnement au flux .ics : copie, ouverture dans Calendrier, consignes et régénération. */
export function SubscriptionCard({ url, canRegenerate }: { url: string | null; canRegenerate: boolean }) {
  const [state, formAction, pending] = useActionState(regenerateCalendarLink, null);
  const [copied, setCopied] = useState<"copie" | "selection" | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied("copie");
    } catch {
      // Presse-papiers refusé (page non sécurisée) : on sélectionne le lien pour une copie à la main.
      input.current?.select();
      setCopied("selection");
    }
    setTimeout(() => setCopied(null), 2500);
  }

  return (
    <section className="space-y-4 rounded-2xl border border-line bg-surface p-5">
      <div>
        <h2 className="font-semibold">S&apos;abonner depuis votre calendrier</h2>
        <p className="mt-1 text-sm text-muted">
          Les échéances des 7 derniers jours et des 6 prochains mois apparaissent dans votre calendrier et se mettent à jour toutes seules (en général toutes les heures, selon le calendrier).
        </p>
      </div>

      {url ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <input
              ref={input}
              readOnly
              value={url}
              aria-label="Lien d'abonnement"
              onFocus={(e) => e.currentTarget.select()}
              className="block min-w-0 flex-1 basis-64 rounded-lg border border-line-strong bg-surface-2 px-3 py-2 font-mono text-xs text-fg-2"
            />
            <button
              type="button"
              onClick={copy}
              className="shrink-0 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover"
            >
              {copied === "copie" ? "Copié" : "Copier le lien"}
            </button>
            <a
              href={url.replace(/^https?:\/\//, "webcal://")}
              className="shrink-0 rounded-lg border border-line-strong px-4 py-2 text-sm font-medium text-fg-2 hover:border-muted"
            >
              Ouvrir dans Calendrier
            </a>
          </div>
          {copied === "selection" && <p className="text-xs text-muted">Lien sélectionné : copiez-le avec ⌘C ou Ctrl+C.</p>}
        </div>
      ) : (
        <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">Le lien d&apos;abonnement est indisponible pour le moment. Rechargez la page.</p>
      )}

      <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
        Toute personne qui a ce lien voit les échéances : ne le partagez pas en dehors de l&apos;équipe.
      </p>

      <ul className="space-y-2 text-sm text-fg-2">
        <li>
          <span className="font-medium text-fg">Apple Calendrier (Mac)</span> : menu Fichier&nbsp;› Nouvel abonnement à un calendrier…, collez le lien, puis
          choisissez «&nbsp;Toutes les heures&nbsp;» pour l&apos;actualisation. Sur iPhone, touchez «&nbsp;Ouvrir dans Calendrier&nbsp;» ou passez par Réglages › Calendrier ›
          Comptes › Ajouter un compte › Autre › Ajouter un calendrier avec abonnement.
        </li>
        <li>
          <span className="font-medium text-fg">Infomaniak Calendar</span> : «&nbsp;Ajouter un calendrier&nbsp;», puis l&apos;abonnement par une adresse URL (iCal), et
          collez le lien.
        </li>
        <li>
          <span className="font-medium text-fg">Outlook ou Google Agenda</span> : ajoutez un calendrier «&nbsp;À partir de l&apos;URL&nbsp;» (ou «&nbsp;S&apos;abonner à partir
          du web&nbsp;») et collez le lien. Google l&apos;actualise moins souvent, parfois une fois par jour seulement.
        </li>
      </ul>

      {canRegenerate ? (
        <form
          action={formAction}
          onSubmit={(e) => {
            if (!confirm("Régénérer le lien ? L'ancien lien cessera de fonctionner dans tous les calendriers abonnés.")) e.preventDefault();
          }}
          className="flex flex-wrap items-center gap-3 border-t border-line pt-4"
        >
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg px-3 py-2 text-sm font-medium text-danger hover:bg-danger-soft disabled:opacity-60"
          >
            {pending ? "Régénération…" : "Régénérer le lien"}
          </button>
          <span className="text-xs text-muted">Si le lien a circulé hors de l&apos;équipe.</span>
          {state?.message && !pending && <span role="status" className="text-sm text-success">{state.message}</span>}
          {state?.error && !pending && <span role="alert" className="text-sm text-danger">{state.error}</span>}
        </form>
      ) : (
        <p className="border-t border-line pt-4 text-xs text-muted">
          Si le lien a circulé hors de l&apos;équipe, un administrateur peut le régénérer.
        </p>
      )}
    </section>
  );
}

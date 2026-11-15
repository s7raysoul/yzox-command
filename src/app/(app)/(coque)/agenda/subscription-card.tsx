"use client";

import { CalendarPlus, Check, ChevronDown, Copy, RotateCcw } from "lucide-react";
import { useActionState, useRef, useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { FormMessage } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { ofName } from "@/app/(app)/tri/labels";
import { regenerateCalendarLink } from "./actions";

const NBSP = "\u00a0";

/**
 * Lien d'abonnement au flux .ics : copie, ouverture dans Calendrier, consignes et régénération. Le lien proposé d'abord est
 * toujours celui de toutes les entreprises (un abonnement pris en mode filtré ne perd pas les autres pour toujours) ;
 * entreprise : le choix de l'appareil, dont le lien filtré (`&entreprise=`) se copie en second.
 */
export function SubscriptionCard({
  url,
  canRegenerate,
  entreprise,
}: {
  url: string | null;
  canRegenerate: boolean;
  entreprise: { id: string; short: string } | null;
}) {
  const [state, formAction, pending] = useActionState(regenerateCalendarLink, null);
  const [copied, setCopied] = useState<"copie" | "copie-entreprise" | "selection" | null>(null);
  // Lien filtré à copier à la main (presse-papiers refusé) : montré dans son propre champ, le premier restant celui de toutes.
  const [manuel, setManuel] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const urlEntreprise = url && entreprise ? `${url}&entreprise=${encodeURIComponent(entreprise.id)}` : null;

  async function copy(which: "toutes" | "entreprise") {
    const value = which === "toutes" ? url : urlEntreprise;
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(which === "toutes" ? "copie" : "copie-entreprise");
    } catch {
      // Presse-papiers refusé (page non sécurisée) : on sélectionne le lien pour une copie à la main.
      if (which === "toutes") input.current?.select();
      else setManuel(true);
      setCopied("selection");
    }
    setTimeout(() => setCopied(null), 2500);
  }

  return (
    <Panel
      title="S'abonner depuis votre calendrier"
      description="Les échéances des 7 derniers jours et des 6 prochains mois apparaissent dans votre calendrier et se mettent à jour toutes seules (en général toutes les heures, selon le calendrier)."
    >
      <div className="space-y-5">
        {url ? (
          <div className="space-y-2">
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                ref={input}
                readOnly
                value={url}
                aria-label="Lien d'abonnement"
                onFocus={(e) => e.currentTarget.select()}
                className="block h-(--control-h) w-full min-w-0 rounded-control sm:flex-1 border border-line-strong bg-surface-2 px-3 font-mono text-base text-fg-2 focus:border-accent focus:ring-[3px] focus:ring-accent/25 focus:outline-none lg:text-small"
              />
              <Button variant="primary" icon={copied === "copie" ? <Check aria-hidden /> : <Copy aria-hidden />} onClick={() => copy("toutes")}>
                {copied === "copie" ? "Copié" : "Copier le lien"}
              </Button>
              <a href={url.replace(/^https?:\/\//, "webcal://")} className={buttonClass({ variant: "secondary" })}>
                <CalendarPlus aria-hidden />
                Ouvrir dans Calendrier
              </a>
            </div>
            {entreprise && urlEntreprise && (
              <div className="space-y-2">
                <p className="flex flex-wrap items-center gap-x-1 text-small text-fg-2">
                  <span>
                    Seulement {entreprise.short}
                    {NBSP}:
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={copied === "copie-entreprise" ? <Check aria-hidden /> : <Copy aria-hidden />}
                    onClick={() => copy("entreprise")}
                  >
                    {copied === "copie-entreprise" ? "Copié" : "Copier ce lien"}
                  </Button>
                </p>
                {manuel && (
                  <input
                    readOnly
                    autoFocus
                    value={urlEntreprise}
                    aria-label={`Lien d'abonnement ${ofName(entreprise.short)}`}
                    onFocus={(e) => e.currentTarget.select()}
                    className="block h-(--control-h) w-full min-w-0 rounded-control border border-line-strong bg-surface-2 px-3 font-mono text-base text-fg-2 focus:border-accent focus:ring-[3px] focus:ring-accent/25 focus:outline-none lg:text-small"
                  />
                )}
              </div>
            )}
            <p role="status" className="text-small text-muted">
              {copied === "selection" ? (
                "Lien sélectionné : copiez-le avec ⌘C ou Ctrl+C."
              ) : copied === "copie" || copied === "copie-entreprise" ? (
                <span className="sr-only">Lien copié.</span>
              ) : null}
            </p>
          </div>
        ) : (
          <FormMessage>Le lien d&apos;abonnement est indisponible pour le moment. Rechargez la page.</FormMessage>
        )}

        {/* Point d'attention (cadre tireté et triangle du kit), pas une erreur. */}
        <Notice tone="warning">Toute personne qui a ce lien voit les échéances : ne le partagez pas en dehors de l&apos;équipe.</Notice>

        <details className="group rounded-row border border-line">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-row px-4 py-2 text-[15px] font-medium text-fg hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
            Comment s&apos;abonner, calendrier par calendrier
            <ChevronDown className="text-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
          </summary>
          <ul className="space-y-3 border-t border-line px-4 py-4 text-small text-fg-2">
            <li>
              <span className="font-medium text-fg">Apple Calendrier (Mac)</span> : menu Fichier&nbsp;› Nouvel abonnement à un calendrier…, collez le lien, puis
              choisissez «&nbsp;Toutes les heures&nbsp;» pour l&apos;actualisation. Sur iPhone, touchez «&nbsp;Ouvrir dans Calendrier&nbsp;» ou passez par Réglages ›
              Calendrier › Comptes › Ajouter un compte › Autre › Ajouter un calendrier avec abonnement.
            </li>
            <li>
              <span className="font-medium text-fg">Infomaniak Calendar</span> : «&nbsp;Ajouter un calendrier&nbsp;», puis l&apos;abonnement par une adresse URL (iCal),
              et collez le lien.
            </li>
            <li>
              <span className="font-medium text-fg">Outlook ou Google Agenda</span> : ajoutez un calendrier «&nbsp;À partir de l&apos;URL&nbsp;» (ou «&nbsp;S&apos;abonner
              à partir du web&nbsp;») et collez le lien. Google l&apos;actualise moins souvent, parfois une fois par jour seulement.
            </li>
          </ul>
        </details>

        {canRegenerate ? (
          // La fenêtre de confirmation est dans le formulaire : son bouton « Régénérer » l'envoie.
          <form action={formAction} onSubmit={() => setConfirming(false)} className="space-y-3 border-t border-line pt-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-small text-muted">Si le lien a circulé hors de l&apos;équipe, remplacez-le par un nouveau.</p>
              <Button size="sm" icon={<RotateCcw aria-hidden />} loading={pending} onClick={() => setConfirming(true)}>
                {pending ? "Régénération…" : "Régénérer le lien"}
              </Button>
            </div>
            {state?.message && !pending && <FormMessage tone="success">{state.message}</FormMessage>}
            {state?.error && !pending && <FormMessage>{state.error}</FormMessage>}
            <Dialog
              open={confirming}
              onClose={() => setConfirming(false)}
              title="Régénérer le lien ?"
              description="L'ancien lien cessera de fonctionner dans tous les calendriers abonnés."
            >
              <div className="flex flex-col-reverse gap-2 p-5 sm:flex-row sm:justify-end">
                <Button onClick={() => setConfirming(false)}>Annuler</Button>
                <Button type="submit" variant="danger" icon={<RotateCcw aria-hidden />}>
                  Régénérer
                </Button>
              </div>
            </Dialog>
          </form>
        ) : (
          <p className="border-t border-line pt-5 text-small text-muted">Si le lien a circulé hors de l&apos;équipe, un administrateur peut le régénérer.</p>
        )}
      </div>
    </Panel>
  );
}

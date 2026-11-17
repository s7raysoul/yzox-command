"use client";

import { LocateFixed, MapPinOff } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { checkClass } from "@/components/ui/field";
import { SiteThumb } from "@/components/ui/site-thumb";
import { locateQuoteSite, setShowSite } from "@/app/(app)/_devis/devis-actions";

/**
 * Lieu des travaux du devis, pour la vue aérienne de la page du client : position du projet lié, adresse du client localisée
 * (montrée ou non au client), ou rien encore.
 */
export type QuoteSiteRowData =
  | { kind: "projet"; lat: number; lon: number; label: string }
  | { kind: "adresse"; lat: number; lon: number; label: string; show: boolean }
  | { kind: "aucun"; hasAddress: boolean };

type ActionResult = { error?: string; message?: string } | null;

/**
 * Ligne compacte « Lieu des travaux » du devis, dans le formulaire de l'éditeur (boutons sans envoi du formulaire).
 * `addressChanged` : l'adresse du champ n'est pas encore enregistrée, elle sera localisée à l'enregistrement.
 */
export function SiteRow({ quoteId, site, addressChanged }: { quoteId: string; site: QuoteSiteRowData; addressChanged: boolean }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ActionResult>(null);
  // Case cochée tout de suite ; elle revient en arrière si l'enregistrement échoue.
  const savedShow = site.kind === "adresse" ? site.show : true;
  const [show, setShow] = useState(savedShow);
  // Adresse localisée après coup (« Localiser » ne change pas la version, la ligne n'est pas remontée) : la case reprend la base.
  const [shownSavedShow, setShownSavedShow] = useState(savedShow);
  if (savedShow !== shownSavedShow) {
    setShownSavedShow(savedShow);
    setShow(savedShow);
  }

  function locate() {
    setResult(null);
    startTransition(async () => setResult(await locateQuoteSite(quoteId)));
  }

  function toggle(next: boolean) {
    setResult(null);
    setShow(next);
    startTransition(async () => {
      const outcome = await setShowSite(quoteId, next);
      if (outcome.error) setShow(!next);
      setResult(outcome);
    });
  }

  const status =
    site.kind === "projet"
      ? `D'après le projet : ${site.label}`
      : addressChanged
        ? "L'adresse sera localisée à l'enregistrement du devis."
        : site.kind === "adresse"
          ? `D'après l'adresse du client : ${site.label}`
          : site.hasAddress
            ? "Pas encore localisé."
            : "Pas encore localisé. Indiquez l'adresse du client.";

  // Au téléphone, le bouton passe sous la vignette, sur toute la largeur : à côté d'elle, son libellé ne tient pas à 375 px.
  return (
    <div className="flex min-w-0 flex-wrap items-start gap-3 rounded-row border border-line p-3">
      {site.kind === "aucun" ? (
        <span className="grid h-16 w-24 shrink-0 place-items-center rounded-control bg-surface-2 text-muted">
          <MapPinOff aria-hidden />
        </span>
      ) : (
        <SiteThumb lat={site.lat} lon={site.lon} label={site.label} zoom={18} className="h-16 w-24 shrink-0 rounded-control" />
      )}
      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <p className="text-small font-medium text-fg-2">Lieu des travaux</p>
          <p className="text-small break-words text-muted">{status}</p>
        </div>
        {site.kind === "adresse" && (
          <label className="flex min-h-10 cursor-pointer items-center gap-3 text-small text-fg">
            <input
              type="checkbox"
              checked={show}
              disabled={pending}
              onChange={(e) => toggle(e.target.checked)}
              className={checkClass}
            />
            Montrer la vue aérienne au client
          </label>
        )}
        {result?.error && !pending && (
          <p role="alert" className="text-small text-danger">
            {result.error}
          </p>
        )}
        {result?.message && !pending && (
          <p role="status" className="text-small text-success">
            {result.message}
          </p>
        )}
      </div>
      {site.kind === "aucun" && (
        <div className="basis-full sm:basis-auto">
          <Button
            size="sm"
            icon={<LocateFixed aria-hidden />}
            loading={pending}
            disabled={!site.hasAddress || addressChanged}
            onClick={locate}
            className="max-sm:w-full"
          >
            Localiser d&apos;après l&apos;adresse
          </Button>
        </div>
      )}
    </div>
  );
}

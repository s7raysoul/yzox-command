"use client";

import { Check, Info, PenLine, ShieldCheck, Trash2, TriangleAlert } from "lucide-react";
import { useState, useTransition } from "react";
import { SignaturePad } from "@/app/devis/accepter/[token]/signature-pad";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { FormMessage, checkClass } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { removeCompanySignature, saveCompanySignature, setPresignQuotes } from "../vitrine-actions";

/**
 * Signature manuscrite de l'entreprise : signataire de la fiche (null s'il manque), droit d'enregistrer (administrateurs),
 * signature enregistrée (image en data URL, nom de qui l'a tracée, `matches` : c'est encore le signataire de la fiche) et
 * autres entreprises qui ont le même signataire.
 */
export type VitrineSignatureData = {
  companyId: string;
  signatory: string | null;
  canEdit: boolean;
  signature: { src: string; signer: string; presignQuotes: boolean; matches: boolean } | null;
  others: { id: string; name: string }[];
};

type ActionResult = { error?: string; message?: string } | null;

// Nom du champ caché du tracé ; son aide, écrite pour le client qui accepte un devis, n'est pas montrée ici.
const PAD_NAME = "signature-entreprise";
const INTRO_ID = "signature-entreprise-intro";

/** Sous-bloc « Signature manuscrite » de la vitrine (ancre #signature). */
export function VitrineSignature({ companyId, signatory, canEdit, signature, others }: VitrineSignatureData) {
  const [tracing, setTracing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<ActionResult>(null);
  const [pending, startTransition] = useTransition();
  const [presign, setPresign] = useState(signature?.presignQuotes ?? true);
  // Signature retracée ou supprimée puis enregistrée à nouveau : la case reprend la valeur de la base.
  const [savedPresign, setSavedPresign] = useState(signature?.presignQuotes);
  if (signature?.presignQuotes !== savedPresign) {
    setSavedPresign(signature?.presignQuotes);
    setPresign(signature?.presignQuotes ?? true);
  }

  function togglePresign(next: boolean) {
    setResult(null);
    setPresign(next);
    startTransition(async () => {
      const outcome = await setPresignQuotes(companyId, next);
      if (outcome.error) setPresign(!next);
      setResult(outcome);
    });
  }

  function remove() {
    setResult(null);
    startTransition(async () => {
      const outcome = await removeCompanySignature(companyId);
      setConfirming(false);
      setTracing(false);
      setResult(outcome);
    });
  }

  const showPad = canEdit && signatory !== null && (signature === null || tracing);

  return (
    <div className="space-y-4">
      {signatory === null && (
        <Notice icon={<Info aria-hidden />}>
          Indiquez d&apos;abord la personne habilitée à signer (
          <a href="#administratif" className="font-medium text-accent hover:underline">
            Renseignements administratifs
          </a>
          ).
        </Notice>
      )}

      {signature && !tracing && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:gap-4">
          {/* Plaque blanche dans les deux modes : la signature est vue comme sur le devis. */}
          <div className="inline-flex w-fit max-w-full rounded-row bg-white p-2 ring-1 ring-line ring-inset">
            {/* Image en data URL lue dans la base : pas d'optimisation d'image pour elle. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={signature.src} alt={`Signature de ${signature.signer}`} className="block h-16 w-auto max-w-full object-contain" />
          </div>
          <p className="text-small text-muted">Signée par {signature.signer}</p>
        </div>
      )}

      {signature && signatory !== null && !signature.matches && (
        <Notice tone="warning" icon={<TriangleAlert aria-hidden />}>
          La signature enregistrée est celle de {signature.signer} ; le signataire est maintenant {signatory}. Tracez-la à nouveau.
        </Notice>
      )}

      {!canEdit && signatory !== null && (
        <Notice icon={<ShieldCheck aria-hidden />}>Seul un administrateur peut enregistrer la signature.</Notice>
      )}

      {showPad && (
        <SignatureForm
          companyId={companyId}
          others={others}
          retrace={signature !== null}
          onCancel={() => setTracing(false)}
          onSaved={(message) => {
            setTracing(false);
            setResult({ message });
          }}
        />
      )}

      {canEdit && signature && !tracing && (
        <div className="space-y-3">
          {signature.matches && (
            <label className="flex min-h-10 cursor-pointer items-center gap-3">
              <input type="checkbox" checked={presign} disabled={pending} onChange={(e) => togglePresign(e.target.checked)} className={checkClass} />
              <span className="text-fg">Signer d&apos;avance les devis envoyés</span>
            </label>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            {signatory !== null && (
              <Button
                icon={<PenLine aria-hidden />}
                disabled={pending}
                onClick={() => {
                  setResult(null);
                  setTracing(true);
                }}
                className="max-sm:w-full"
              >
                Tracer à nouveau
              </Button>
            )}
            <Button variant="danger" icon={<Trash2 aria-hidden />} disabled={pending} onClick={() => setConfirming(true)} className="max-sm:w-full">
              Supprimer la signature
            </Button>
          </div>
          <Dialog
            open={confirming}
            onClose={() => setConfirming(false)}
            locked={pending}
            title="Supprimer la signature ?"
            description="Les devis déjà envoyés la gardent."
          >
            <div className="flex flex-col-reverse gap-2 p-5 sm:flex-row sm:justify-end">
              <Button onClick={() => setConfirming(false)} disabled={pending}>
                Annuler
              </Button>
              <Button variant="danger" loading={pending} onClick={remove}>
                {pending ? "Suppression…" : "Supprimer la signature"}
              </Button>
            </div>
          </Dialog>
        </div>
      )}

      {result?.error && !pending && <FormMessage>{result.error}</FormMessage>}
      {result?.message && !pending && <FormMessage tone="success">{result.message}</FormMessage>}
    </div>
  );
}

/** Tracé de la signature, et les autres entreprises du même signataire qui la reçoivent aussi (cochées). */
function SignatureForm({
  companyId,
  others,
  retrace,
  onCancel,
  onSaved,
}: {
  companyId: string;
  others: VitrineSignatureData["others"];
  retrace: boolean;
  onCancel: () => void;
  onSaved: (message: string) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [hasInk, setHasInk] = useState(false);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const formData = new FormData(event.currentTarget);
    const signature = String(formData.get(PAD_NAME) ?? "");
    if (!signature) return setError("Signez dans le cadre avant d'enregistrer.");
    setError(null);
    startTransition(async () => {
      const outcome = await saveCompanySignature(companyId, { signature, alsoFor: formData.getAll("also_for").map(String) });
      if (outcome.error) setError(outcome.error);
      else onSaved(outcome.message ?? "Signature enregistrée.");
    });
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <p id={INTRO_ID} className="max-w-[60ch] text-fg-2">
        Signez une fois avec le doigt : votre signature figurera sur les devis envoyés, à côté de celle du client.
      </p>
      {/* L'aide du cadre est écrite pour le client : ici, le cadre est décrit par le texte ci-dessus. */}
      <div className="max-w-xl">
        <SignaturePad name={PAD_NAME} disabled={pending} invalid={Boolean(error) && !hasInk} onInkChange={setHasInk} describedBy={INTRO_ID} />
      </div>
      {others.length > 0 && (
        <fieldset className="min-w-0" disabled={pending}>
          <legend className="mb-1 text-small font-medium text-fg-2">Utiliser aussi pour :</legend>
          {others.map((other) => (
            <label key={other.id} className="flex min-h-10 cursor-pointer items-center gap-3">
              <input type="checkbox" name="also_for" value={other.id} defaultChecked className={checkClass} />
              <span className="text-fg">{other.name}</span>
            </label>
          ))}
        </fieldset>
      )}
      {error && !pending && <FormMessage>{error}</FormMessage>}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="submit" variant="primary" icon={<Check aria-hidden />} loading={pending} className="max-sm:w-full">
          {pending ? "Enregistrement…" : "Enregistrer la signature"}
        </Button>
        {retrace && (
          <Button variant="ghost" disabled={pending} onClick={onCancel} className="max-sm:w-full">
            Annuler
          </Button>
        )}
      </div>
    </form>
  );
}

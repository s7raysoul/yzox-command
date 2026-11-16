"use client";

import { Check, PenLine, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { SignaturePad } from "@/app/devis/accepter/[token]/signature-pad";
import { Bouton } from "@/kit/bouton";
import { Panneau } from "@/kit/panneau";
import { Avis } from "@/app/(app)/_outils/avis";
import { CaseLigne } from "@/app/(app)/_outils/champs";
import { removeCompanySignature, saveCompanySignature, setPresignQuotes } from "@/app/(app)/(coque)/entreprises/vitrine-actions";

/**
 * Signature manuscrite de l'entreprise : signataire de la fiche (null s'il manque), droit d'enregistrer (administrateurs),
 * signature enregistrée (image en data URL, nom de qui l'a tracée, `matches` : c'est encore le signataire de la fiche) et
 * autres entreprises qui ont le même signataire.
 */
export type VitrineSignatureData = {
  companyId: string;
  signatory: string | null;
  canEdit: boolean;
  /** La carte de l'entreprise, où se dit qui signe. */
  carteHref: string;
  signature: { src: string; signer: string; presignQuotes: boolean; matches: boolean } | null;
  others: { id: string; name: string }[];
};

type ActionResult = { error?: string; message?: string } | null;

// Nom du champ caché du tracé ; son aide, écrite pour le client qui accepte un devis, n'est pas montrée ici.
const PAD_NAME = "signature-entreprise";
const INTRO_ID = "signature-entreprise-intro";

/** Sous-bloc « Signature manuscrite » de la vitrine (ancre #signature). */
export function VitrineSignature({ companyId, signatory, canEdit, carteHref, signature, others }: VitrineSignatureData) {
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
        <Avis>
          Indiquez d&apos;abord qui signe, sur{" "}
          <Link href={carteHref} className="underline">
            la carte de l&apos;entreprise
          </Link>
          .
        </Avis>
      )}

      {signature && !tracing && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:gap-4">
          {/* Plaque blanche dans les deux modes : la signature est vue comme sur le devis. */}
          <div className="inline-flex w-fit max-w-full rounded-[12px] bg-white p-2 ring-1 ring-filet ring-inset">
            {/* Image en data URL lue dans la base : pas d'optimisation d'image pour elle. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={signature.src} alt={`Signature de ${signature.signer}`} className="block h-16 w-auto max-w-full object-contain" />
          </div>
          <p className="text-second text-encre-2">Signée par {signature.signer}</p>
        </div>
      )}

      {signature && signatory !== null && !signature.matches && (
        <Avis ton="attention">
          La signature enregistrée est celle de {signature.signer} ; c&apos;est maintenant {signatory} qui signe. Tracez-la à nouveau.
        </Avis>
      )}

      {!canEdit && signatory !== null && (
        <Avis>Seul un administrateur peut enregistrer la signature.</Avis>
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
            <CaseLigne label="Signer d'avance les devis envoyés" checked={presign} disabled={pending} onChange={(e) => togglePresign(e.target.checked)} />
          )}
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {signatory !== null && (
              <Bouton
                variante="secondaire"
                taille="compacte"
                icone={PenLine}
                disabled={pending}
                onClick={() => {
                  setResult(null);
                  setTracing(true);
                }}
              >
                Tracer à nouveau
              </Bouton>
            )}
            <Bouton variante="discret" taille="compacte" icone={Trash2} disabled={pending} onClick={() => setConfirming(true)}>
              Supprimer la signature
            </Bouton>
          </div>
          <Panneau ouvert={confirming} onFermer={() => setConfirming(false)} verrouille={pending} titre="Supprimer la signature ?" intro="Les devis déjà envoyés la gardent.">
            <div className="flex flex-col gap-2.5">
              <Bouton variante="encre" large icone={Trash2} enCours={pending} onClick={remove}>
                {pending ? "Suppression…" : "Supprimer la signature"}
              </Bouton>
              <Bouton variante="secondaire" large disabled={pending} onClick={() => setConfirming(false)}>
                Garder la signature
              </Bouton>
            </div>
          </Panneau>
        </div>
      )}

      {result?.error && !pending && <Avis ton="erreur">{result.error}</Avis>}
      {result?.message && !pending && <Avis ton="fait">{result.message}</Avis>}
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
      <p id={INTRO_ID} className="max-w-[60ch] text-courant text-encre-2">
        Signez une fois avec le doigt : votre signature figurera sur les devis envoyés, à côté de celle du client.
      </p>
      {/* L'aide du cadre est écrite pour le client : ici, le cadre est décrit par le texte ci-dessus. */}
      <div className="max-w-xl">
        <SignaturePad name={PAD_NAME} disabled={pending} invalid={Boolean(error) && !hasInk} onInkChange={setHasInk} describedBy={INTRO_ID} />
      </div>
      {others.length > 0 && (
        <fieldset className="min-w-0" disabled={pending}>
          <legend className="mb-1 px-1 text-second font-bold text-encre-2">Utiliser aussi pour</legend>
          {others.map((other) => (
            <CaseLigne key={other.id} name="also_for" value={other.id} defaultChecked label={other.name} />
          ))}
        </fieldset>
      )}
      {error && !pending && <Avis ton="erreur">{error}</Avis>}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Bouton type="submit" variante="secondaire" taille="compacte" icone={Check} enCours={pending}>
          {pending ? "Enregistrement…" : "Enregistrer la signature"}
        </Bouton>
        {retrace && (
          <Bouton variante="discret" taille="compacte" disabled={pending} onClick={onCancel}>
            Annuler
          </Bouton>
        )}
      </div>
    </form>
  );
}

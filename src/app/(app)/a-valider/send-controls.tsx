"use client";

import { Send, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

/** Confirmation avant un envoi : l'e-mail part tout de suite vers le destinataire indiqué. */
export function ConfirmSendDialog({
  open,
  onClose,
  onConfirm,
  title,
  recipient,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  recipient: string;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={
        <>
          L&apos;e-mail part maintenant à <span className="font-medium break-all text-fg">{recipient}</span>, depuis l&apos;adresse de l&apos;entreprise.
        </>
      }
    >
      <div className="flex flex-col-reverse gap-2 p-5 sm:flex-row sm:justify-end">
        <Button onClick={onClose}>Annuler</Button>
        <Button
          variant="primary"
          icon={<Send aria-hidden />}
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          Envoyer
        </Button>
      </div>
    </Dialog>
  );
}

/**
 * Raisons pour lesquelles « Valider et envoyer » est indisponible, sous le bouton (relié par aria-describedby).
 * recipientHint : comment ajouter le destinataire. companyHref : fiche de l'entreprise, où se configure l'envoi.
 */
export function SendBlocked({
  id,
  missingRecipient,
  missingMailbox,
  recipientHint,
  companyHref,
}: {
  id: string;
  missingRecipient: boolean;
  missingMailbox: boolean;
  recipientHint: string;
  companyHref: string | null;
}) {
  if (!missingRecipient && !missingMailbox) return null;
  return (
    <ul id={id} className="space-y-1 text-small text-muted">
      {missingRecipient && (
        <li className="flex items-start gap-1.5 md:justify-end">
          <TriangleAlert className="mt-px size-4 shrink-0 text-accent" aria-hidden />
          <span>{recipientHint}</span>
        </li>
      )}
      {missingMailbox && (
        <li className="flex items-start gap-1.5 md:justify-end">
          <TriangleAlert className="mt-px size-4 shrink-0 text-accent" aria-hidden />
          <span>
            Envoi non configuré pour l&apos;entreprise.
            {companyHref && (
              <>
                {" "}
                <Link href={companyHref} className="font-medium text-accent hover:underline">
                  Configurer l&apos;envoi
                </Link>
              </>
            )}
          </span>
        </li>
      )}
    </ul>
  );
}

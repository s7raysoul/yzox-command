"use client";

import { Send } from "lucide-react";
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

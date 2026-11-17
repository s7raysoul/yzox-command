"use client";

import { Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { FormMessage } from "@/components/ui/field";
import { deleteQuote } from "@/app/(app)/_devis/devis-actions";

/** Suppression d'un devis, après confirmation dans une fenêtre ; l'action ramène à la liste des devis. */
export function DeleteQuoteButton({ quoteId, title, sent }: { quoteId: string; title: string; sent: boolean }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function remove() {
    setError(null);
    startTransition(async () => {
      const result = await deleteQuote(quoteId);
      if (result?.error) setError(result.error);
    });
  }

  return (
    <>
      <Button variant="danger" icon={<Trash2 aria-hidden />} onClick={() => setOpen(true)}>
        Supprimer le devis
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Supprimer « ${title} » ?`}
        description={sent ? "Cette action est définitive. Il disparaît aussi du suivi commercial." : "Cette action est définitive."}
      >
        <div className="space-y-3 p-5">
          {error && <FormMessage>{error}</FormMessage>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button onClick={() => setOpen(false)}>Annuler</Button>
            <Button variant="danger" loading={pending} onClick={remove}>
              {pending ? "Suppression…" : "Supprimer définitivement"}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}

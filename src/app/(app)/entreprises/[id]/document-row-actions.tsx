"use client";

import { Download, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { deleteCompanyDocument, getDocumentUrl } from "../document-actions";

/** Télécharger (lien signé de 60 secondes créé au clic) et supprimer un document. */
export function DocumentRowActions({ documentId, name }: { documentId: string; name: string }) {
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<"download" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);

  function download() {
    setError(null);
    setBusy("download");
    startTransition(async () => {
      const result = await getDocumentUrl(documentId);
      setBusy(null);
      if (result.url) window.location.assign(result.url);
      else setError(result.error ?? "Téléchargement impossible.");
    });
  }

  function remove() {
    if (!confirm(`Supprimer « ${name} » ? Le fichier sera effacé définitivement.`)) return;
    setError(null);
    setBusy("delete");
    startTransition(async () => {
      const result = await deleteCompanyDocument(documentId);
      setBusy(null);
      if (result.error) setError(result.error);
    });
  }

  return (
    <div className="flex shrink-0 flex-col gap-1 sm:items-end">
      <div className="flex items-center gap-1">
        <Button
          size="sm"
          icon={<Download aria-hidden />}
          onClick={download}
          disabled={pending}
          loading={busy === "download"}
          aria-label={`Télécharger « ${name} »`}
        >
          {busy === "download" ? "Ouverture…" : "Télécharger"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon={<Trash2 aria-hidden />}
          onClick={remove}
          disabled={pending}
          loading={busy === "delete"}
          aria-label={`Supprimer « ${name} »`}
        >
          {busy === "delete" ? "Suppression…" : "Supprimer"}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

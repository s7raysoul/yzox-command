"use client";

import { useState, useTransition } from "react";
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
    <div className="flex shrink-0 flex-col items-end gap-1">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={download}
          disabled={pending}
          className="rounded-lg border border-line-strong px-3 py-1.5 text-sm font-medium hover:bg-surface-2 disabled:opacity-60"
        >
          {busy === "download" ? "Ouverture…" : "Télécharger"}
        </button>
        <button
          type="button"
          onClick={remove}
          disabled={pending}
          className="rounded-lg px-3 py-1.5 text-sm font-medium text-danger hover:bg-danger-soft disabled:opacity-60"
        >
          {busy === "delete" ? "Suppression…" : "Supprimer"}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

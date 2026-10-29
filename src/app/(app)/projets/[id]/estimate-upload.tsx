"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { storageName } from "@/lib/storage-name";
import { createClient } from "@/lib/supabase/client";
import { startEstimate } from "../../jobs-actions";
import { useJob } from "../../use-job";

const MAX_BYTES = 20 * 1024 * 1024;
const TYPES: Record<string, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
};

type Company = { id: string; name: string; priceCount: number };

/**
 * Choix de l'entreprise et dépôt de la série de prix : le fichier va directement dans le stockage,
 * puis une tâche de fond le lit et rapproche les positions de la bibliothèque de prix.
 */
export function EstimateUpload({ projectId, companies, selectedId }: { projectId: string; companies: Company[]; selectedId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const { run, running, message, error } = useJob(() => {
    setFile(null);
    if (input.current) input.current.value = "";
  });
  const company = companies.find((c) => c.id === selectedId) ?? companies[0];
  const busy = uploading || running;

  function choose(next: File | null) {
    setUploadError(null);
    if (!next) return setFile(null);
    const extension = next.name.split(".").pop()?.toLowerCase() ?? "";
    if (!TYPES[extension]) {
      setFile(null);
      return setUploadError(
        extension === "xls" ? "Ancien format Excel (.xls) : enregistrez le fichier au format .xlsx." : "Format non accepté : Excel (.xlsx) ou CSV.",
      );
    }
    if (next.size > MAX_BYTES) {
      setFile(null);
      return setUploadError("Le fichier dépasse 20 Mo.");
    }
    setFile(next);
  }

  async function submit() {
    if (!file || !company) return;
    setUploading(true);
    setUploadError(null);
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    const path = `${projectId}/chiffrage/${crypto.randomUUID()}/${storageName(file.name)}`;
    const { error: uploadErr } = await createClient()
      .storage.from("dossiers")
      .upload(path, file, { contentType: file.type || TYPES[extension] });
    setUploading(false);
    if (uploadErr) return setUploadError(`Envoi du fichier impossible : ${uploadErr.message}`);
    run(() => startEstimate(projectId, company.id, path));
  }

  if (!company) return <p className="text-sm text-muted">Aucune entreprise active.</p>;

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] sm:items-end">
        <label className="block min-w-0">
          <span className="text-sm font-medium text-fg-2">Entreprise</span>
          <select
            value={company.id}
            disabled={busy}
            onChange={(e) => router.replace(`${pathname}?chiffrage=${e.target.value}`, { scroll: false })}
            className="mt-1 block w-full min-w-0 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-fg focus:border-accent focus:ring-2 focus:ring-accent/30 focus:outline-none"
          >
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.priceCount === 0 ? " (aucun prix)" : ""}
              </option>
            ))}
          </select>
        </label>
        {company.priceCount > 0 && (
          <label className="block min-w-0">
            <span className="text-sm font-medium text-fg-2">Série de prix de l&apos;appel d&apos;offres</span>
            <input
              ref={input}
              type="file"
              accept=".xlsx,.csv"
              disabled={busy}
              onChange={(e) => choose(e.target.files?.[0] ?? null)}
              className="mt-1 block w-full min-w-0 text-sm text-fg-2 file:mr-3 file:rounded-lg file:border-0 file:bg-surface-2 file:px-3 file:py-2 file:text-sm file:font-medium file:text-fg hover:file:bg-bg"
            />
          </label>
        )}
      </div>

      {company.priceCount === 0 ? (
        <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm text-muted">
          Bibliothèque de prix vide pour {company.name}.{" "}
          <Link href={`/entreprises/${company.id}/prix`} className="font-medium text-accent hover:underline">
            Ajouter les prix de l&apos;entreprise →
          </Link>
        </p>
      ) : (
        <>
          <p className="text-xs text-muted">
            Excel (.xlsx) ou CSV, 20 Mo au maximum, avec les colonnes « Désignation » et « Quantité » (et si possible « Position » et « Unité »).
            Fichiers CAN/SIA 451 (.01S…) non pris en charge : exportez en Excel. Le fichier est supprimé dès qu&apos;il a été lu.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={submit}
              disabled={!file || busy}
              className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
            >
              {uploading ? "Envoi du fichier…" : running ? "Rapprochement par l'IA…" : "Chiffrer avec la bibliothèque"}
            </button>
            {running && <span className="text-sm text-muted">En arrière-plan : de quelques secondes à quelques minutes.</span>}
            {message && !running && (
              <span role="status" className="text-sm text-success">
                {message}
              </span>
            )}
          </div>
        </>
      )}

      {(uploadError || error) && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {uploadError ?? error}
        </p>
      )}
    </div>
  );
}

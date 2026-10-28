"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

const ACCEPT = ".pdf,.zip,.docx,.xlsx,.txt,.csv";
const MAX_BYTES = 50 * 1024 * 1024;

export function DossierUpload({ projectId, replace = false }: { projectId: string; replace?: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const total = files.reduce((sum, f) => sum + f.size, 0);
  const tooBig = total > MAX_BYTES;

  async function submit() {
    if (files.length === 0 || tooBig) return;
    setPending(true);
    setMessage(null);
    const body = new FormData();
    for (const file of files) body.append("files", file);
    try {
      const res = await fetch(`/api/projets/${projectId}/dossier`, { method: "POST", body });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setMessage(data?.error ?? `Erreur ${res.status}`);
      } else {
        setFiles([]);
      }
    } catch {
      setMessage("Connexion interrompue. Réessayez.");
    } finally {
      setPending(false);
      router.refresh();
    }
  }

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          setFiles([...e.dataTransfer.files]);
        }}
        onClick={() => input.current?.click()}
        className={`cursor-pointer rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
          dragging ? "border-amber-500 bg-amber-50" : "border-slate-300 bg-slate-50 hover:border-slate-400"
        }`}
      >
        <p className="font-medium text-slate-700">
          {replace ? "Déposer un nouveau dossier" : "Déposez ici le dossier d'appel d'offres"}
        </p>
        <p className="mt-1 text-sm text-slate-500">
          ZIP téléchargé sur simap, ou fichiers PDF, Word, Excel — 50 Mo au maximum. Cliquez pour choisir.
        </p>
        <input
          ref={input}
          type="file"
          multiple
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => setFiles([...(e.target.files ?? [])])}
        />
      </div>

      {files.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <p className={`text-sm ${tooBig ? "text-red-700" : "text-slate-600"}`}>
            {files.length} fichier{files.length > 1 ? "s" : ""} · {(total / 1024 / 1024).toFixed(1)} Mo
            {tooBig && " — trop volumineux"}
          </p>
          <button
            type="button"
            onClick={submit}
            disabled={pending || tooBig}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {pending ? "Lecture du dossier par l'IA…" : "Analyser le dossier"}
          </button>
          {pending && <span className="text-sm text-slate-500">Cela peut prendre de une à plusieurs minutes.</span>}
        </div>
      )}

      {message && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {message}
        </p>
      )}
    </div>
  );
}

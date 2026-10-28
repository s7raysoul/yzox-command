"use client";

import { useRouter } from "next/navigation";
import { startDraft } from "../../../jobs-actions";
import { useJob } from "../../../use-job";

export function GenerateButton({
  projectId,
  companyId,
  label,
  confirmMessage,
}: {
  projectId: string;
  companyId: string;
  label: string;
  confirmMessage?: string;
}) {
  const router = useRouter();
  const { run, running, error } = useJob(() => router.push(`/projets/${projectId}/offre/${companyId}`));

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={running}
        onClick={() => {
          if (confirmMessage && !confirm(confirmMessage)) return;
          run(() => startDraft(projectId, companyId));
        }}
        className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
      >
        {running ? "Rédaction par l'IA…" : label}
      </button>
      {running && <span className="text-xs text-slate-500">Environ une minute.</span>}
      {error && (
        <span role="alert" className="text-sm text-red-700">
          {error}
        </span>
      )}
    </div>
  );
}

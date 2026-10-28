"use client";

export function DeleteCompanyButton({ action, name }: { action: () => Promise<void>; name: string }) {
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!confirm(`Supprimer « ${name} » ? Cette action est définitive.`)) e.preventDefault();
      }}
    >
      <button type="submit" className="rounded-lg px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50">
        Supprimer l&apos;entreprise
      </button>
    </form>
  );
}

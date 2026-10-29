/** Cadre des pages hors menu (arrivée par invitation, mot de passe), dans le style de la page de connexion. */
export function AuthCard({ title, description, children }: { title: string; description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm min-w-0">
        <div className="mb-8 flex flex-col items-center text-center">
          <span className="grid size-12 place-items-center rounded-xl bg-gradient-to-br from-[#5b8cff] to-[#2a4fd6] text-lg font-bold text-white shadow-[0_0_40px_rgba(91,140,255,0.4)]">
            Y
          </span>
          <h1 className="mt-5 text-2xl font-semibold tracking-tight text-fg">{title}</h1>
          {description && <p className="mt-1.5 text-sm break-words text-muted">{description}</p>}
        </div>
        <div className="rounded-2xl border border-line bg-surface/80 p-6 shadow-xl shadow-black/5 backdrop-blur">{children}</div>
      </div>
    </main>
  );
}

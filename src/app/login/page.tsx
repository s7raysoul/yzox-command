import { LoginForm } from "./login-form";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ erreur?: string }> }) {
  const { erreur } = await searchParams;

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <span className="grid size-12 place-items-center rounded-xl bg-gradient-to-br from-[#5b8cff] to-[#2a4fd6] text-lg font-bold text-white shadow-[0_0_40px_rgba(91,140,255,0.4)]">
            Y
          </span>
          <p className="mt-5 text-2xl font-semibold tracking-tight text-fg">
            Yzox <span className="font-normal text-muted">Command</span>
          </p>
          <p className="mt-1.5 text-sm text-muted">Mises à l&apos;enquête et appels d&apos;offres en Suisse romande</p>
        </div>
        <div className="rounded-2xl border border-line bg-surface/80 p-6 shadow-xl shadow-black/5 backdrop-blur">
          {erreur === "lien" && (
            <p role="alert" className="mb-4 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
              Ce lien n&apos;est plus valable (déjà utilisé ou expiré). Connectez-vous, ou demandez une nouvelle invitation à un administrateur.
            </p>
          )}
          <LoginForm />
        </div>
      </div>
    </main>
  );
}

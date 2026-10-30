import { Brand } from "@/components/ui/brand";

/** Cadre des pages hors menu (connexion, arrivée par invitation, mot de passe) : marque, titre, carte. */
export function AuthCard({
  title,
  description,
  footer,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-5 py-12">
      <div className="w-full max-w-[400px] min-w-0">
        <div className="mb-8 flex justify-center">
          <Brand href={null} size="lg" />
        </div>
        <div className="rounded-panel border border-line bg-surface p-6 sm:p-8">
          <h1 className="font-display text-page-sm text-fg">{title}</h1>
          {description && <p className="mt-1 text-body break-words text-muted">{description}</p>}
          <div className="mt-6">{children}</div>
        </div>
        {footer && <div className="mt-6 text-center">{footer}</div>}
      </div>
    </main>
  );
}

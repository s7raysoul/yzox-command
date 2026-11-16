import { CircleAlert, CircleCheck, Info } from "lucide-react";
import { cn } from "@/kit/cn";

// Avis posé dans une carte des outils (lot 7b : architectes, entreprises, équipe, réglages), dans l'allure v4 : une phrase sur un
// fond doux, une icône qui porte le sens avec la couleur (jamais la couleur seule), 14 px au moins.
// - erreur : ce qui n'a pas marché, et quoi faire (lu tout de suite : role="alert") ;
// - attention : ce qui demande un geste (orangé) ;
// - fait : ce qui vient d'être enregistré (vert doux, role="status") ;
// - neutre : une information.

export type TonAvis = "erreur" | "attention" | "fait" | "neutre";

const TONS: Record<TonAvis, string> = {
  erreur: "bg-erreur-douce text-erreur",
  attention: "bg-presse-fond text-presse",
  fait: "bg-action-douce text-action-texte",
  neutre: "bg-carte-2 text-encre-2",
};

const ICONES = { erreur: CircleAlert, attention: CircleAlert, fait: CircleCheck, neutre: Info } as const;

/** annonce : false quand l'avis est déjà dans une zone d'annonce de la page (rien n'est lu deux fois). */
export function Avis({ ton = "neutre", annonce = true, className, children }: { ton?: TonAvis; annonce?: boolean; className?: string; children: React.ReactNode }) {
  const Icone = ICONES[ton];
  return (
    <p
      role={!annonce ? undefined : ton === "erreur" ? "alert" : ton === "fait" ? "status" : undefined}
      className={cn("flex items-start gap-2.5 rounded-champ px-4 py-3 text-second font-semibold [overflow-wrap:anywhere]", TONS[ton], className)}
    >
      <Icone aria-hidden className="mt-px size-[18px] shrink-0 stroke-2" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/** Retour d'une action serveur ({ error } ou { message }) sous un formulaire ; rien pendant l'envoi ni sans retour. */
export function RetourAction({ etat, enCours = false, className }: { etat: { error?: string; message?: string } | null | undefined; enCours?: boolean; className?: string }) {
  if (enCours || !etat) return null;
  if (etat.error) return <Avis ton="erreur" className={className}>{etat.error}</Avis>;
  if (etat.message) return <Avis ton="fait" className={className}>{etat.message}</Avis>;
  return null;
}

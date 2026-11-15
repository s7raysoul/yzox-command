import { CircleAlert } from "lucide-react";

/**
 * Message sous un formulaire des écrans hors menu (connexion, mot de passe, invitation), dans l'allure v4 : texte à 14 px
 * (text-second), jamais moins. « erreur » : ce qui n'a pas marché (rouge doux) ; « attention » : un lien qui n'est plus
 * valable, à l'arrivée sur la page (orangé). Lu tout de suite par un lecteur d'écran (role="alert"), comme avant.
 */
export function MessageConnexion({ ton = "erreur", children, className }: { ton?: "erreur" | "attention"; children: React.ReactNode; className?: string }) {
  const couleurs = ton === "erreur" ? "bg-erreur-douce text-erreur" : "bg-presse-fond text-presse";
  return (
    <p role="alert" className={`flex items-start gap-2.5 rounded-champ px-4 py-3 text-second font-semibold ${couleurs} ${className ?? ""}`}>
      <CircleAlert aria-hidden className="mt-px size-[18px] shrink-0 stroke-2" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

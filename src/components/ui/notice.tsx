import { TriangleAlert } from "lucide-react";
import { cn } from "./cn";

const NOTICE_TONES = {
  neutral: "bg-surface-2 text-fg-2",
  success: "bg-success-soft text-success",
  // « À vérifier » : cadre tireté héliographique et triangle, la couleur ne porte pas seule le sens.
  warning: "border border-dashed border-accent bg-warning-soft text-warning",
  // Erreur : bord rouge de 4 px et glyphe barrage, sur la surface (pas de lavis rouge).
  danger: "border-l-4 border-danger bg-surface text-danger ring-1 ring-inset ring-line",
} as const;

export type NoticeTone = keyof typeof NOTICE_TONES;

/** Glyphe d'une ligne d'état : triangle « à vérifier » ou barrage de l'erreur ; sinon l'icône reçue. */
export function noticeGlyphe(tone: NoticeTone, icon?: React.ReactNode) {
  if (tone === "warning") return <TriangleAlert className="text-accent" aria-hidden />;
  if (tone === "danger") return <span className="mt-px h-4 w-3 shrink-0 rounded-[2px] barrage" aria-hidden />;
  return icon;
}

/**
 * Information d'état dans un panneau (lecture en cours, réussite, échec, à vérifier). warning et danger posent leur glyphe
 * (l'icône reçue est ignorée) ; « À vérifier : » s'écrit par l'appelant quand il le faut.
 */
export function Notice({ tone = "neutral", icon, children, className }: { tone?: NoticeTone; icon?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <p className={cn("flex items-start gap-2.5 rounded-control px-3 py-2.5 text-small [&_.lucide]:mt-px [&_.lucide]:size-4", NOTICE_TONES[tone], className)}>
      {noticeGlyphe(tone, icon)}
      <span className="min-w-0">{children}</span>
    </p>
  );
}

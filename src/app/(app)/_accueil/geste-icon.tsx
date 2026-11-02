import {
  BellRing,
  Building2,
  Eye,
  FileCheck,
  FileClock,
  FileStack,
  FileWarning,
  HardHat,
  Inbox,
  type LucideIcon,
  MessageCircleQuestion,
  Receipt,
  Send,
  SquareKanban,
  SquareStack,
} from "lucide-react";
import { cn } from "@/components/ui/cn";
import type { Geste, GesteKind } from "@/today/types";

const ICONS: Record<GesteKind, LucideIcon> = {
  client: MessageCircleQuestion,
  urgent: Send,
  signe: HardHat,
  relu: Eye,
  mise_en_route: Building2,
  tri: SquareStack,
  prets: Send,
  offre_gardee: FileClock,
  suivi: SquareKanban,
  relances: BellRing,
  brouillons: Inbox,
  devis_pret: FileCheck,
  sans_suite: Receipt,
  part_non_envoyee: FileStack,
  documents: FileWarning,
};

// Fond doux et icône pleine, comme les anciennes lignes « À faire » : jaune à traiter, vert gagné, orange attention, rouge retard.
const TONES: Record<Geste["tone"], string> = {
  signal: "bg-signal-soft text-on-signal dark:text-signal",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  neutral: "bg-surface-2 text-fg-2",
};

/** Rond teinté d'une chose à faire : 40 px pour « Maintenant », 36 px dans « Ensuite ». */
export function GesteIcon({ kind, tone, size = 40, className }: { kind: GesteKind; tone: Geste["tone"]; size?: 36 | 40; className?: string }) {
  const Icon = ICONS[kind];
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-full", size === 40 ? "size-10" : "size-9", TONES[tone], className)}>
      <Icon aria-hidden />
    </span>
  );
}

import { Building2, DoorClosed, Flame, Grid2x2, House, PaintRoller, type LucideIcon } from "lucide-react";
import type { Material } from "@/brand/material";

// Icône du métier d'une entreprise (maquette D : flamme, rouleau, toit, porte, carreaux), tirée de sa matière (codes CFC).
// Remplace le sceau à lettres dans la coque v4 ; jamais une couleur d'entreprise.

const ICONES: Record<Material, LucideIcon> = {
  conduite: Flame,
  enduit: PaintRoller,
  bois: House,
  panneau: DoorClosed,
  carreau: Grid2x2,
  generique: Building2,
};

export function iconeDuMetier(material: Material): LucideIcon {
  return ICONES[material];
}

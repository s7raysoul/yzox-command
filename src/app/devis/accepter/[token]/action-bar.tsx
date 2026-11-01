"use client";

import { useEffect, useState } from "react";
import { cn } from "@/components/ui/cn";

/**
 * Barre d'actions du téléphone, retirée de l'écran tant que le bloc vers lequel mène son bouton principal est visible :
 * sur « Accepter le devis », elle ne recouvre plus le formulaire de signature ni ne répète une action déjà à l'écran.
 */
export function AutoHideBar({ targetId, className, children }: { targetId: string; className?: string; children: React.ReactNode }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const target = document.getElementById(targetId);
    if (!target) return;
    const observer = new IntersectionObserver(([entry]) => setHidden(entry.isIntersecting));
    observer.observe(target);
    return () => observer.disconnect();
  }, [targetId]);
  return (
    <div inert={hidden} className={cn(className, "transition-transform duration-200 motion-reduce:transition-none", hidden && "translate-y-full")}>
      {children}
    </div>
  );
}

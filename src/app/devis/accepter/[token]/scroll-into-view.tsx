"use client";

import { useEffect, useRef } from "react";

/**
 * Amène à l'écran la section qui le contient quand l'adresse se termine par #`hash` : après la signature, la page rechargée
 * s'ouvre sur le remerciement (le navigateur ne fait pas défiler pour une ancre posée sans navigation).
 */
export function ScrollIntoViewOnHash({ hash }: { hash: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (window.location.hash !== `#${hash}`) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    ref.current?.closest("section")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  }, [hash]);
  return <span ref={ref} hidden />;
}

"use client";

import { RefreshCw } from "lucide-react";
import { JobButton } from "./job-button";
import { startCollect } from "./jobs-actions";

export function CollectButton() {
  return (
    <JobButton
      start={startCollect}
      label="Lancer la collecte"
      runningLabel="Collecte en cours…"
      hint="Collecte puis analyse IA, en arrière-plan : quelques minutes."
      icon={<RefreshCw aria-hidden />}
      align="end"
    />
  );
}

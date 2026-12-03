import { relativeDateTime, todayZurich, zurichNowTime } from "@/lib/format";
import { STALE_MS, phraseDuPassagePartiel, phraseDuSecours } from "./health";

// L'état de chaque source dans le panneau « Collecte des chantiers » des Réglages (module pur, lu par
// src/app/(app)/(coque)/parametres/sources-panel.tsx) : le mot de l'état, la date, et pour un passage partiel la phrase gardée
// par la collecte, en mots simples.

/** Heure suisse après laquelle la collecte du matin (5 h UTC) devrait être faite. */
export const MORNING_DEADLINE = "08:00";

/**
 * « arrete » : pas de collecte ce matin parce que la collecte automatique est arrêtée (attendu : ton neutre, sans alerte).
 * « partielle » : collectée, tous les avis lus enregistrés, mais quelque chose manque (communes, avis PDF) : repris au passage
 * suivant. Ni un succès sans nuance, ni un échec.
 * « secours » : collectée en entier, mais par un chemin de secours parce que l'adresse habituelle de la source est en panne
 * (Vaud depuis le 1.12.2026 : le service de carte de l'État). Pas un échec : la phrase dit ce qui s'est passé.
 */
export type HealthState = "ok" | "secours" | "partielle" | "old" | "arrete" | "error" | "running" | "idle" | "off";

export type PassageDeLaSource = { status: string; finished_at: string | null; started_at: string; error?: string | null };

export type EtatDeLaSource = { state: HealthState; label: string; when?: string; at?: string; detail?: string };

/**
 * État d'une source, en mots. La collecte tourne vers 6–7 h : après 8 h, une dernière collecte d'un jour précédent
 * est signalée « à vérifier » (« Pas de collecte ce matin », triangle) ; collecte automatique arrêtée : le même texte, en
 * neutre (point gris), puisque c'est attendu. Un passage partiel récent : « Collecte partielle aujourd'hui à 6 h 04 », avec
 * sa phrase (detail).
 */
export function sourceHealth(
  source: { authorized: boolean; ready: boolean },
  run: PassageDeLaSource | undefined,
  today: string,
  arretee = false,
  maintenant = Date.now(),
): EtatDeLaSource {
  if (!source.authorized || !source.ready) return { state: "off", label: "Source désactivée" };
  if (!run) return { state: "idle", label: "Jamais collectée" };
  if (run.status === "running" || run.status === "queued") return { state: "running", label: "Collecte en cours…" };
  const at = run.finished_at ?? run.started_at;
  const when = relativeDateTime(at, today);
  if (run.status === "error") return { state: "error", label: "Échec de la collecte", when, at };
  const age = maintenant - Date.parse(at);
  const missedThisMorning = todayZurich(new Date(at)) < today && zurichNowTime(new Date(maintenant)) >= MORNING_DEADLINE;
  if (age > STALE_MS || missedThisMorning) return { state: arretee ? "arrete" : "old", label: "Pas de collecte ce matin", when: `dernière ${when}`, at };
  const partiel = phraseDuPassagePartiel(run);
  if (partiel) return { state: "partielle", label: `Collecte partielle ${when}`, at, detail: partiel };
  const secours = phraseDuSecours(run);
  if (secours) return { state: "secours", label: `Collecté ${when}, par un chemin de secours`, at, detail: secours };
  return { state: "ok", label: `Collecté ${when}`, at };
}

/** Résumé d'un groupe de sources dans le même état (« Pas de collecte ce matin pour les 5 sources, dernière … »). */
export function groupSummary(state: HealthState, count: number, of: number, latest: string | undefined, today: string) {
  const scope = count === of ? `les ${count} sources` : `${count} sources sur ${of}`;
  const when = latest ? relativeDateTime(latest, today) : null;
  switch (state) {
    case "ok":
      return `Collecte faite pour ${scope}${when ? `, la dernière ${when}` : ""}.`;
    case "secours":
      return `Collecte faite pour ${scope} par un chemin de secours${when ? `, la dernière ${when}` : ""} : leur adresse habituelle est en panne.`;
    case "partielle":
      return `Collecte partielle pour ${scope}${when ? `, la dernière ${when}` : ""} : la suite sera reprise à la prochaine collecte.`;
    case "old":
      return `Pas de collecte ce matin pour ${scope}${when ? `, dernière ${when}` : ""}.`;
    case "arrete":
      return `Pas de collecte ce matin pour ${scope} : la collecte automatique est arrêtée${when ? ` (dernière ${when})` : ""}.`;
    case "error":
      return `Échec de la collecte pour ${scope}${when ? `, ${when}` : ""}.`;
    case "running":
      return `Collecte en cours pour ${scope}…`;
    case "idle":
      return `Jamais collectées : ${scope}.`;
    case "off":
      return `Désactivées : ${scope}.`;
  }
}

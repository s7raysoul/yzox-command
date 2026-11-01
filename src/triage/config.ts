// Réglages du tri des chantiers. DUE_DAYS, FRESH_HOURS et GE_RECENT_DAYS sont aussi écrits dans la vue triage_candidates
// (migration 20261102100000_tri_chantiers.sql) : les changer ici demande de recréer la vue avec les mêmes valeurs.

/** Cartes proposées par passage de tri. */
export const TRI_BATCH = 20;

/** Une fenêtre qui se ferme dans ce nombre de jours ou moins met le chantier dans le tri du jour. */
export const DUE_DAYS = 7;

/** Un chantier repéré depuis moins de ce nombre d'heures est aussi dans le tri du jour. */
export const FRESH_HOURS = 48;

/** Enquête sans date de fin publiée (Genève) : proposée pendant ce nombre de jours après le dépôt. */
export const GE_RECENT_DAYS = 45;

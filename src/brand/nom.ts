// Le nom de l'application, écrit une seule fois. Fichier sans dépendance : les fonctions de fond (e-mail du matin, alertes,
// calendrier, fichier de chiffrage) le lisent sans charger l'interface. L'interface le prend par src/brand/marque.tsx.
// Seul public/sw.js, fichier statique qui ne peut rien importer, le recopie.
export const NOM_APPLICATION = "Erigo";

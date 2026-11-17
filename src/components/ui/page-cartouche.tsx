// Classes des en-têtes de page à actions (l'en-tête à cartouche de l'ancienne interface est parti au ménage, lot 8).

/**
 * Actions d'en-tête : au téléphone, deux par rangée à parts égales (une action seule prend toute la largeur, jamais une pile
 * de boutons pleine largeur) ; un libellé trop long pour une demi-largeur prend sa rangée au lieu de déborder de l'écran ; un
 * message (p) prend toujours sa rangée. Dès 640 px une rangée ; dès 1024 px, une rangée à droite du titre, ou sous le titre
 * (toujours à droite) quand le titre n'aurait plus ses 28rem à côté : jamais une boîte plafonnée où elles s'empileraient.
 */
export const headerActionsClass =
  "flex min-w-0 flex-wrap gap-2 max-sm:[&>*]:grow max-sm:[&>*]:basis-[calc(50%-0.25rem)] max-sm:[&>p]:basis-full sm:items-center lg:ml-auto lg:max-w-full lg:shrink-0 lg:justify-end";

/** Colonne du titre d'un en-tête à actions : 28rem au moins à côté des actions dès 1024 px, sinon les actions passent dessous. */
export const headerTitleClass = "min-w-0 lg:flex-[1_1_min(100%,28rem)]";

// Les refus d'« Annuler » (message de retour du kit) : l'écran les affiche derrière « Annulation impossible : ». Ils
// s'écrivent donc pour se lire là comme seuls : une minuscule au début, pas de deux-points dedans, des phrases courtes
// (« Annulation impossible : le devis a changé depuis. Ajoutez le poste à nouveau. »).

/** Un refus venu d'ailleurs (« Ce devis est signé : il ne peut plus… »), récrit pour se lire derrière le préfixe. */
export function refusDAnnulation(phrase: string): string {
  const [premier, ...suite] = phrase.trim().split(" : ");
  const debut = premier.charAt(0).toLowerCase() + premier.slice(1);
  return [debut, ...suite.map((p) => p.charAt(0).toUpperCase() + p.slice(1))].join(". ");
}

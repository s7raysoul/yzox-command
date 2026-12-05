// Les prénoms courants en Suisse (romande, alémanique, italienne) et dans les communautés les plus nombreuses (portugaise,
// espagnole, albanaise, kosovare, turque, slaves), à plat (minuscules, sans accents, comme searchKey). Cinquième relecture :
// sert à ne jamais deviner une adresse de site faite du nom d'une personne (adresse-evidente.ts) et à ne pas prendre un prénom
// pour un mot distinctif d'un nom de bureau (page.ts). Module pur, sans Next.
//
// Choix : les prénoms les plus portés (listes publiques de l'Office fédéral de la statistique, toutes générations), plus les
// prénoms courants des communautés citées. Sont laissés de côté les prénoms qui sont aussi des mots courants d'un nom de bureau
// ou de lieu (« pierre » y est déjà, pour la pierre de taille ; « rose », « france », « marin », « gallus », « jordan » non).

export const PRENOMS_COURANTS: readonly string[] = [
  // Français (Suisse romande)
  "adrien", "agnes", "alain", "albert", "alexandre", "alexis", "alfred", "alice", "aline", "amandine", "amelie", "anais", "andre",
  "andree", "anne", "annick", "anthony", "antoine", "arnaud", "arthur", "aurelie", "aurelien", "baptiste", "benjamin", "benoit",
  "bernard", "bertrand", "blaise", "brigitte", "bruno", "camille", "carole", "caroline", "catherine", "cedric", "celine", "chantal",
  "charles", "charlotte", "christelle", "christian", "christiane", "christine", "christophe", "claire", "claude", "claudine",
  "clement", "colette", "corinne", "cyril", "damien", "daniel", "danielle", "david", "delphine", "denis", "denise", "didier",
  "dominique", "edouard", "elise", "eliane", "elodie", "emilie", "emmanuel", "emmanuelle", "eric", "estelle", "etienne", "eveline",
  "fabien", "fabienne", "fabrice", "fanny", "florence", "florian", "francine", "francois", "francoise", "frederic", "gabriel",
  "gael", "gaelle", "georges", "gerald", "gerard", "gilbert", "gilles", "guillaume", "guy", "helene", "henri", "herve", "hugo",
  "hugues", "isabelle", "jacqueline", "jacques", "jean", "jeanne", "jeremie", "jerome", "joel", "jose", "josiane", "joseph",
  "julia", "julie", "julien", "justine", "karine", "laetitia", "laure", "laurence", "laurent", "leon", "lionel", "loic", "lucie",
  "lucien", "ludovic", "luc", "lucas", "madeleine", "manon", "marc", "marcel", "marie", "marine", "marion", "martine", "mathias",
  "mathieu", "matthieu", "maurice", "maxime", "melanie", "michel", "micheline", "michele", "mireille", "monique", "muriel",
  "nadia", "nadine", "natacha", "nathalie", "nicolas", "nicole", "noemie", "odile", "olivia", "olivier", "pascal", "pascale",
  "patricia", "patrick", "paul", "pauline", "philippe", "pierre", "quentin", "raphael", "raymond", "regis", "remy", "renaud",
  "rene", "richard", "robert", "roger", "romain", "sandrine", "sebastien", "serge", "severine", "simone", "solange", "sophie",
  "stephane", "stephanie", "suzanne", "sylvain", "sylvie", "theo", "thierry", "thomas", "valentin", "valerie", "vanessa",
  "veronique", "victor", "vincent", "virginie", "xavier", "yann", "yannick", "yves", "yvette", "yvonne", "zoe",
  // Allemand (Suisse alémanique)
  "adrian", "andrea", "andreas", "anja", "anna", "barbara", "beat", "benedikt", "bernhard", "brigitta", "christa", "christoph",
  "claudia", "cornelia", "daniela", "dieter", "doris", "elisabeth", "erich", "erika", "ernst", "esther", "eva", "fabian", "felix",
  "franz", "fritz", "gabriela", "gerhard", "gertrud", "hans", "hanspeter", "heidi", "heinz", "helmut", "herbert", "hermann",
  "jan", "jakob", "jonas", "josef", "judith", "jurg", "juerg", "jorg", "karin", "karl", "katharina", "kathrin", "kevin", "klaus",
  "kurt", "lena", "lukas", "manfred", "manuel", "manuela", "marcel", "marco", "margrit", "markus", "marlene", "martin", "matthias",
  "max", "michael", "monika", "nicole", "niklaus", "noah", "otto", "patrik", "peter", "philipp", "priska", "rahel", "regula",
  "reto", "roland", "rolf", "rosmarie", "rudolf", "ruth", "sabine", "sandra", "silvia", "simon", "stefan", "stefanie", "susanne",
  "thomas", "tobias", "ueli", "urs", "ursula", "verena", "walter", "werner", "willi", "yvonne",
  // Italien (Tessin, Grisons italophones)
  "alessandro", "alessia", "andrea", "angelo", "antonella", "antonio", "carla", "carlo", "chiara", "claudio", "cristina",
  "daniele", "davide", "elena", "emanuele", "enrico", "fabio", "federica", "federico", "francesca", "francesco", "franco",
  "gabriele", "giacomo", "gianni", "giorgio", "giovanni", "giulia", "giuseppe", "lorenzo", "luca", "lucia", "luigi", "marcello",
  "mario", "massimo", "matteo", "maurizio", "michela", "michele", "nicola", "paola", "paolo", "pietro", "riccardo", "roberto",
  "sara", "sergio", "silvio", "simona", "stefano", "valentina", "vittorio",
  // Portugais, espagnol
  "ana", "antonio", "carlos", "catarina", "diogo", "eduardo", "fernando", "filipe", "goncalo", "helder", "joao", "joana",
  "jorge", "luis", "manuel", "marcos", "miguel", "nuno", "paulo", "pedro", "ricardo", "rui", "sergio", "tiago", "vitor",
  "alejandro", "carmen", "diego", "francisco", "javier", "jesus", "juan", "lucia", "maria", "pablo", "raul", "rafael", "teresa",
  // Albanais, kosovar, bosniaque
  "agim", "albin", "arben", "ardian", "arian", "arton", "astrit", "besart", "besnik", "blerim", "burim", "dardan", "driton",
  "ermal", "fatmir", "fitim", "gezim", "ilir", "kujtim", "labinot", "leart", "liridon", "lulzim", "naim", "petrit",
  "shkelzen", "valon", "visar", "edin", "emir", "kenan", "mirza", "nermin", "senad",
  // Turc, arabe courant
  "ahmet", "ali", "ayse", "burak", "cem", "emre", "fatma", "hakan", "hasan", "huseyin", "ibrahim", "kemal", "mehmet",
  "murat", "mustafa", "omer", "osman", "serkan", "volkan", "yusuf", "ahmed", "hassan", "karim", "khalid", "mohamed", "mohammed",
  "nabil", "omar", "rachid", "samir", "youssef",
  // Slaves
  "aleksandar", "aleksandra", "bojan", "dejan", "dragan", "goran", "igor", "ivan", "ivana", "jelena", "marko", "milan",
  "milos", "nemanja", "nikola", "petar", "sasa", "stefan", "vladimir", "zoran", "katarzyna", "piotr", "tomasz", "pavel",
  "dmitri", "sergei", "olga", "natalia", "irina", "tatiana",
];

// « Demander à ChatGPT » et « Demander à Claude » sur la fiche d'un architecte (demande du patron, 4.12.2026) : c'est le patron
// qui pose la question, dans SON assistant (ses abonnements) ; l'application ne fait que la préparer (module pur).
//
// Règles :
//   - aucune requête de l'application vers ces services, aucune clé, aucun coût : un simple lien qui ouvre l'assistant dans son
//     navigateur, avec la question déjà écrite (et toujours « Copier la question », car le préremplissage n'est pas garanti) ;
//   - la question ne contient QUE des champs de la fiche : le nom, l'adresse, le canton, le n° IDE, le site. Jamais les notes
//     de l'équipe, ni ses chantiers, ni le nom d'une entreprise du groupe ;
//   - une fiche qui n'est pas un bureau (personne, nature inconnue) : seulement des informations professionnelles, et la
//     question le dit ;
//   - courte et dense : QUESTION_MAX caractères au plus (l'adresse préremplie reste raisonnable).
//
// Les adresses qui préremplissent la question (vérifié le 4.12.2026) :
//   - ChatGPT : « https://chatgpt.com/?q=<question> » remplit la case sans l'envoyer, d'après les forums d'OpenAI ; AUCUNE
//     documentation officielle (comportement non garanti) ;
//   - Claude : la documentation officielle (support.claude.com, « Open Claude Desktop with a link ») décrit
//     « claude://claude.ai/new?q=<question> » pour l'application de bureau (texte coupé vers 14 000 caractères) ; pour le site
//     « https://claude.ai/new?q=<question> », rien d'officiel (signalé comme fonctionnant, sans garantie).

/** La question, au plus (caractères) : l'adresse préremplie reste courte, même encodée. */
export const QUESTION_MAX = 1500;

export type FichePourQuestion = {
  name: string;
  nature: string | null;
  address: string | null;
  canton: string | null;
  /** Le n° IDE du registre du commerce (« CHE106457290 »), s'il est connu. */
  ide?: string | null;
  website: string | null;
};

/** Une valeur de la fiche, propre : sans caractère de contrôle ni guillemets doubles, espaces simples, bornée. */
function propre(v: string | null | undefined, max: number): string {
  return (v ?? "")
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ")
    .replace(/["«»]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** « CHE106457290 » → « CHE-106.457.290 » ; autre chose : rien. */
function ideLisible(ide: string | null | undefined): string {
  const m = (ide ?? "").match(/^CHE-?(\d{3})\.?(\d{3})\.?(\d{3})$/);
  return m ? `CHE-${m[1]}.${m[2]}.${m[3]}` : "";
}

/** Le nom d'un canton (les quatre de l'application et les voisins) ; un sigle inconnu tel quel. */
const CANTONS: Record<string, string> = { VD: "Vaud", FR: "Fribourg", GE: "Genève", NE: "Neuchâtel", VS: "Valais", JU: "Jura", BE: "Berne" };

/** La question pour l'assistant, en français, à partir des seuls champs de la fiche. */
export function questionPourAssistant(f: FichePourQuestion): string {
  const nom = propre(f.name, 150) || "(sans nom)";
  const adresse = propre(f.address, 160);
  const canton = f.canton ? (CANTONS[f.canton] ?? propre(f.canton, 20)) : "";
  const ide = ideLisible(f.ide);
  const site = /^https?:\/\//i.test(f.website ?? "") ? propre(f.website, 150) : "";
  const bureau = f.nature === "bureau";
  const qui = bureau ? `le bureau d'architecture « ${nom} »` : f.nature === "personne" ? `l'architecte « ${nom} »` : `le bureau d'architecture ou l'architecte « ${nom} »`;
  const reperes = [adresse, canton ? `canton de ${canton}` : "", "Suisse", ide ? `n° IDE ${ide}` : "", site ? `site : ${site}` : ""].filter(Boolean).join(", ");
  const lignes = bureau
    ? [
        `Cherche les informations publiques sur ${qui} (${reperes}).`,
        "Pour chaque information, donne la source (l'adresse de la page). Je cherche :",
        "1. l'e-mail et le téléphone du bureau, et son site web ;",
        "2. le registre du commerce : forme juridique, but, capital, date d'inscription, associés et gérants avec leurs parts ;",
        "3. la taille du bureau et ses spécialités ;",
        "4. ses réalisations et projets récents ou en cours en Suisse romande (mises à l'enquête, concours).",
        "Dis nettement ce que tu n'as pas trouvé plutôt que de deviner.",
      ]
    : [
        `Cherche les informations professionnelles publiques sur ${qui} (${reperes}).`,
        "Seulement des informations professionnelles, aucune donnée privée. Pour chaque information, donne la source (l'adresse de la page). Je cherche :",
        "1. son bureau ou son employeur, l'e-mail et le téléphone professionnels, son site professionnel ;",
        "2. ses inscriptions au registre du commerce (entreprise, fonction) ;",
        "3. ses réalisations et projets récents ou en cours en Suisse romande (mises à l'enquête, concours).",
        "Dis nettement ce que tu n'as pas trouvé plutôt que de deviner.",
      ];
  return lignes.join("\n").slice(0, QUESTION_MAX);
}

/** Ouvre ChatGPT avec la question écrite (non garanti : voir l'en-tête). */
export function lienChatGPT(question: string): string {
  return `https://chatgpt.com/?q=${encodeURIComponent(question.slice(0, QUESTION_MAX))}`;
}

/** Ouvre Claude (le site) avec la question écrite (non garanti : voir l'en-tête). */
export function lienClaude(question: string): string {
  return `https://claude.ai/new?q=${encodeURIComponent(question.slice(0, QUESTION_MAX))}`;
}

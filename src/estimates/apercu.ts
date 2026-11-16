import { createHash } from "node:crypto";
import { formatQuantity } from "./numbers";
import type { ColonneLue, EstimatePosition, LectureBordereau } from "./positions";

// L'aperçu du bordereau (lot 4, relecture du 16.11.2026) : ce que l'application a compris du fichier de l'adjudicateur, montré
// au patron AVANT qu'un prix y soit écrit. L'application propose, le patron confirme : remplirBordereau exige la confirmation de
// cet aperçu-là (son empreinte) ; si l'aperçu change (autre lecture, autre fichier, autres postes), la confirmation ne vaut plus.
// Module pur : rien n'est lu ni écrit ailleurs que dans la lecture et les postes gardés avec le chiffrage.

/** Un poste tel que l'aperçu le montre : numéro, désignation, quantité, unité, et la case qui recevra son prix. */
export type PosteApercu = { numero: string | null; designation: string; quantite: number; unite: string | null; case: string | null };

export type FeuilleApercu = {
  nom: string;
  rang: number;
  lue: boolean;
  /** La feuille peut recevoir des prix (sinon raison). */
  remplissable: boolean;
  raison: string | null;
  /** La ligne d'en-tête retenue (1 pour la première) et ses textes, tels qu'ils sont écrits. */
  ligneEntete: number | null;
  entetes: ColonneLue[];
  /** La colonne où iront les prix (lettre et en-tête exact). */
  prix: ColonneLue | null;
  position: ColonneLue | null;
  designation: ColonneLue | null;
  quantite: ColonneLue | null;
  unite: ColonneLue | null;
  montant: ColonneLue | null;
  /** Le nombre de postes, les cinq premiers, les deux derniers (après les cinq premiers). */
  postes: number;
  premiers: PosteApercu[];
  derniers: PosteApercu[];
  douteux: string[];
};

export type ApercuBordereau = {
  fichier: { nom: string; empreinte: string };
  /** Au moins une feuille peut recevoir des prix, et rien n'empêche le remplissage du fichier entier. */
  remplissable: boolean;
  /** Ce qui empêche le remplissage du fichier entier (lecture coupée…). */
  douteux: string[];
  feuilles: FeuilleApercu[];
  /** L'empreinte de tout ce qui précède : le patron confirme celle-ci. */
  empreinte: string;
};

/** La réponse du patron pour une feuille : « Oui, c'est la bonne colonne » ou « Non, ce n'est pas ça ». */
export type ReponseFeuille = "oui" | "non";
/**
 * La confirmation du patron (décision du 16.11.2026, « Oui, je confirme d'abord ») : l'empreinte de l'aperçu qu'il a vu, et sa
 * réponse pour chaque feuille qui peut recevoir des prix (rang de la feuille). Qui et quand seront gardés avec le chiffrage.
 */
export type ConfirmationApercu = { empreinte: string; feuilles: { rang: number; reponse: ReponseFeuille }[] };

/** Les deux réponses, telles que l'écran les écrit. */
export const REPONSES: Record<ReponseFeuille, string> = { oui: "Oui, c'est la bonne colonne", non: "Non, ce n'est pas ça" };

const PREMIERS = 5;
const DERNIERS = 2;
const DESIGNATION_MAX = 80;

const clip = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);
const nombre = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;

function posteApercu(p: EstimatePosition): PosteApercu {
  return { numero: p.position, designation: clip(p.designation, DESIGNATION_MAX), quantite: p.quantity, unite: p.unit, case: p.case_prix ?? null };
}

/** Ce qui est douteux sur une feuille lue, d'après ses postes et ses lignes non chiffrées. */
function douteuxDe(postes: EstimatePosition[], nonLus: number, lecture: string[]): string[] {
  const compte = (f: (p: EstimatePosition) => boolean) => postes.filter(f).length;
  const valide = compte((p) => p.case_validee === true);
  const verrouillees = compte((p) => p.case_verrouillee === true);
  const masquees = compte((p) => p.case_masquee === true);
  const remplies = compte((p) => p.etat_case_prix === "nombre" || p.etat_case_prix === "texte" || p.etat_case_prix === "formule");
  const deuxLignes = compte((p) => p.deux_lignes === true);
  const sansUnite = compte((p) => !p.unit);
  return [
    ...lecture,
    ...(valide > 0 ? ["l'adjudicateur limite les valeurs de cette colonne : un prix hors des valeurs permises n'est pas écrit."] : []),
    ...(verrouillees > 0 ? [`${nombre(verrouillees, "case de prix verrouillée", "cases de prix verrouillées")} par l'adjudicateur : laissée${verrouillees > 1 ? "s" : ""} vide${verrouillees > 1 ? "s" : ""}.`] : []),
    ...(masquees > 0 ? [`${nombre(masquees, "case de prix sur une colonne masquée", "cases de prix sur une colonne masquée")} : jamais remplie${masquees > 1 ? "s" : ""}.`] : []),
    ...(remplies > 0 ? [`${nombre(remplies, "case de prix déjà remplie", "cases de prix déjà remplies")} par l'adjudicateur : jamais touchée${remplies > 1 ? "s" : ""}.`] : []),
    ...(deuxLignes > 0 ? [`${nombre(deuxLignes, "poste écrit", "postes écrits")} sur deux lignes : à remplir par vous.`] : []),
    ...(sansUnite > 0 ? [`${nombre(sansUnite, "poste sans unité", "postes sans unité")} : leur prix n'est pas écrit (l'unité ne peut pas être vérifiée).`] : []),
    ...(nonLus > 0 ? [`${nombre(nonLus, "ligne ne se lit pas", "lignes ne se lisent pas")} comme un poste chiffré : laissée${nonLus > 1 ? "s" : ""} vide${nonLus > 1 ? "s" : ""}, la liste est dans le compte rendu.`] : []),
  ];
}

/** L'empreinte (sha256) d'un aperçu sans son empreinte. */
function empreinteDe(apercu: Omit<ApercuBordereau, "empreinte">): string {
  return createHash("sha256").update(JSON.stringify(apercu)).digest("hex");
}

/**
 * L'aperçu à confirmer : pour chaque feuille, son nom, la ligne d'en-tête retenue (ses textes tels quels), la colonne où iront
 * les prix et les autres colonnes reconnues, le nombre de postes, les cinq premiers et les deux derniers (avec la case qui
 * recevra le prix), et tout ce qui est douteux. Seule la structure compte : un prix changé à la main ne change pas l'aperçu.
 */
export function apercuBordereau(lecture: LectureBordereau, postes: readonly EstimatePosition[]): ApercuBordereau {
  const feuilles: FeuilleApercu[] = lecture.feuilles.map((f) => {
    const siens = postes.filter((p) => p.feuille === f.nom && (p.feuille_rang ?? f.rang) === f.rang);
    const premiers = siens.slice(0, PREMIERS);
    const derniers = siens.slice(Math.max(PREMIERS, siens.length - DERNIERS));
    const nonLus = lecture.nonLus.filter((n) => n.feuille === f.nom && n.feuille_rang === f.rang).length;
    const c = f.colonnes;
    return {
      nom: f.nom,
      rang: f.rang,
      lue: f.lue,
      remplissable: f.lue && f.remplissable === true,
      raison: f.raison,
      ligneEntete: f.entete?.ligne ?? null,
      entetes: f.entete?.textes ?? [],
      prix: c?.prix ?? null,
      position: c?.position ?? null,
      designation: c?.designation ?? null,
      quantite: c?.quantite ?? null,
      unite: c?.unite ?? null,
      montant: c?.montant ?? null,
      postes: siens.length,
      premiers: premiers.map(posteApercu),
      derniers: derniers.map(posteApercu),
      douteux: f.lue ? douteuxDe(siens, nonLus, f.douteux ?? []) : [],
    };
  });
  const douteux = [
    ...(lecture.tronque ? ["le bordereau dépasse 1 500 postes : il n'a été lu qu'en partie, rien n'est rempli."] : []),
    ...(lecture.coupe ? ["des cases au-delà de la ligne 20 000 ou de la 60ᵉ colonne ne sont pas lues : rien n'est rempli."] : []),
    ...(lecture.nonLusTronque ? ["trop de lignes ne se lisent pas comme des postes : rien n'est rempli."] : []),
    ...(feuilles.some((f) => f.lue && f.entetes.length === 0) ? ["lecture d'avant l'aperçu : relancez le chiffrage."] : []),
  ];
  const sans: Omit<ApercuBordereau, "empreinte"> = {
    fichier: { nom: lecture.fichier.nom, empreinte: lecture.fichier.empreinte },
    remplissable: douteux.length === 0 && feuilles.some((f) => f.remplissable),
    douteux,
    feuilles,
  };
  return { ...sans, empreinte: empreinteDe(sans) };
}

const colonneEnTexte = (c: ColonneLue | null) => (c ? `${c.lettre} « ${c.entete} »` : "—");
const posteEnTexte = (p: PosteApercu) =>
  `${p.numero ?? "(sans n°)"} · ${p.designation} · ${formatQuantity(p.quantite)}${p.unite ? ` ${p.unite}` : " (sans unité)"} → ${p.case ?? "aucune case"}`;

/** L'aperçu en texte, tel que le patron le lit avant de confirmer. */
export function apercuEnTexte(a: ApercuBordereau): string {
  const lignes = [`Bordereau « ${a.fichier.nom} » : ce que l'application a compris. À confirmer avant qu'un prix y soit écrit.`, ""];
  for (const f of a.feuilles) {
    if (!f.lue) {
      lignes.push(`Feuille « ${f.nom} » : ${f.raison ?? "vide, non lue."}`, "");
      continue;
    }
    lignes.push(`Feuille « ${f.nom} » : ${nombre(f.postes, "poste", "postes")}${f.remplissable ? "" : ", NE SERA PAS REMPLIE"}`);
    if (f.raison) lignes.push(`  Pourquoi : ${f.raison}`);
    lignes.push(`  En-tête retenu, ligne ${f.ligneEntete} : ${f.entetes.map(colonneEnTexte).join(" · ")}`);
    lignes.push(
      f.prix && f.remplissable
        ? `  Les prix iront dans la colonne ${colonneEnTexte(f.prix)}. « ${REPONSES.oui} » ou « ${REPONSES.non} » ?`
        : "  Aucun prix ne sera écrit sur cette feuille.",
    );
    lignes.push(
      `  Colonnes reconnues : position ${colonneEnTexte(f.position)}, désignation ${colonneEnTexte(f.designation)}, quantité ${colonneEnTexte(f.quantite)}, unité ${colonneEnTexte(f.unite)}, montant ${colonneEnTexte(f.montant)}.`,
    );
    if (f.premiers.length > 0) lignes.push("  Premiers postes :", ...f.premiers.map((p) => `    ${posteEnTexte(p)}`));
    if (f.derniers.length > 0) lignes.push("  Derniers postes :", ...f.derniers.map((p) => `    ${posteEnTexte(p)}`));
    if (f.douteux.length > 0) lignes.push("  À vérifier :", ...f.douteux.map((d) => `    – ${d}`));
    lignes.push("");
  }
  if (a.douteux.length > 0) lignes.push("Pour tout le fichier :", ...a.douteux.map((d) => `  – ${d}`), "");
  lignes.push(
    a.remplissable
      ? "Pour chaque feuille : « Oui, c'est la bonne colonne » ou « Non, ce n'est pas ça » (alors cette feuille n'est pas remplie). Rien n'est rempli sans votre oui."
      : "Rien ne sera rempli dans ce fichier.",
  );
  return lignes.join("\n");
}

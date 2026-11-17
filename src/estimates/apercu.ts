import { createHash } from "node:crypto";
import { formatQuantity } from "./numbers";
import { ditUnSecondPrix, type ColonneLue, type EstimatePosition, type LectureBordereau } from "./positions";
import type { BordereauRempli } from "./remplir";

// L'aperçu du bordereau (lot 4, relecture du 16.11.2026) : ce que l'application a compris du fichier de l'adjudicateur, montré
// au patron AVANT qu'un prix y soit écrit. L'application propose, le patron confirme feuille par feuille ; la confirmation est
// gardée avec le chiffrage (estimates.confirmation : par feuille, oui ou non, qui, quand ; l'empreinte de l'aperçu confirmé ; la
// date de la lecture du chiffrage), jamais reçue d'une requête. remplirBordereau la lit telle que la base la garde ; si l'aperçu
// change (autre lecture, autre fichier, autres postes) ou si le chiffrage est refait, elle ne vaut plus. Module pur.

/**
 * Un poste tel que l'aperçu le montre : numéro, désignation, quantité, unité, la case qui recevra son prix, et la formule du
 * montant de l'adjudicateur sur sa ligne (« C8*E8 », ou null).
 */
export type PosteApercu = {
  /** Le numéro de la ligne du poste dans la feuille (1 pour la première), même quand il n'a pas de case de prix. */
  ligne: number;
  numero: string | null;
  designation: string;
  quantite: number;
  unite: string | null;
  case: string | null;
  formuleMontant: string | null;
  /**
   * Pour le premier poste d'un chapitre (le tout premier poste de la feuille compris, s'il a un titre au-dessus de lui) : le
   * titre du chapitre (le dernier titre lu au-dessus du poste) ; absent pour les autres.
   */
  chapitre?: string;
};

export type FeuilleApercu = {
  nom: string;
  rang: number;
  lue: boolean;
  /** La feuille peut recevoir des prix (sinon raison). */
  remplissable: boolean;
  raison: string | null;
  /** La ligne d'en-tête retenue (1 pour la première) et ses textes, tels qu'ils sont écrits ; la sous-ligne d'en-tête lue. */
  ligneEntete: number | null;
  entetes: ColonneLue[];
  sousLigne: ColonneLue[];
  /** Le numéro de la ligne de la sous-ligne d'en-tête lue (null : aucune, ou lecture d'avant). */
  ligneSousLigne: number | null;
  /**
   * S5 : les lignes plus bas, qui ne sont pas des postes, où « Fourniture », « Pose », « MO »… sont écrits au-dessus de la
   * colonne du prix ou de la suivante (trois au plus). Elles entrent dans l'empreinte : le oui de la feuille est donné en les
   * voyant.
   */
  lignesDeuxPrix: { ligne: number; textes: ColonneLue[] }[];
  /** Les montants de l'adjudicateur : des formules, une colonne sans formule, ou pas de colonne de montant. */
  montants: "formules" | "sans_formule" | "sans_colonne" | null;
  /** La colonne où iront les prix (lettre et en-tête exact). */
  prix: ColonneLue | null;
  position: ColonneLue | null;
  designation: ColonneLue | null;
  quantite: ColonneLue | null;
  unite: ColonneLue | null;
  montant: ColonneLue | null;
  /** Le nombre de postes, les cinq premiers, le premier de chaque chapitre (en plus), les deux derniers (après les cinq premiers). */
  postes: number;
  premiers: PosteApercu[];
  chapitres: PosteApercu[];
  derniers: PosteApercu[];
  /** Deux postes au plus dont le montant ne se calcule pas avec le prix (ligne, numéro, désignation, formule ou montant vide). */
  fautifs: { ligne: number; numero: string | null; designation: string; formuleMontant: string | null }[];
  douteux: string[];
  /**
   * M8 : les alertes « deux prix par poste » de la feuille (aussi dans douteux, dans le même ordre), pour que l'écran les
   * place sans les reconnaître à leurs mots ; hors de l'empreinte (elles ne disent rien de plus que douteux).
   */
  alertesDeuxPrix: string[];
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
/** Une réponse gardée : la feuille (rang et nom), oui ou non, qui (son identifiant), quand. */
export type ReponseGardee = { rang: number; nom: string; reponse: ReponseFeuille; par: string | null; le: string };
/**
 * La confirmation du patron (décision du 16.11.2026, « Oui, je confirme d'abord »), telle que la base la garde dans
 * estimates.confirmation : l'empreinte de l'aperçu confirmé, la date de la lecture du chiffrage confirmé (lecture.lue_le ;
 * un nouveau chiffrage en a une autre), et une réponse par feuille.
 */
export type ConfirmationApercu = { version: 1; empreinte: string; lecture_lue_le: string | null; feuilles: ReponseGardee[] };

/** La confirmation gardée, relue sans confiance (jsonb) ; null si elle n'a pas la forme attendue. */
export function confirmationLue(v: unknown): ConfirmationApercu | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const c = v as Record<string, unknown>;
  if (c.version !== 1 || typeof c.empreinte !== "string" || !/^[0-9a-f]{64}$/.test(c.empreinte)) return null;
  if (c.lecture_lue_le !== null && typeof c.lecture_lue_le !== "string") return null;
  if (!Array.isArray(c.feuilles) || c.feuilles.length > 200) return null;
  const feuilles: ReponseGardee[] = [];
  for (const f of c.feuilles) {
    const r = (f ?? {}) as Record<string, unknown>;
    if (!Number.isInteger(r.rang) || typeof r.nom !== "string" || (r.reponse !== "oui" && r.reponse !== "non") || typeof r.le !== "string") return null;
    if (r.par !== null && typeof r.par !== "string") return null;
    // Une feuille n'a qu'une réponse : deux réponses pour la même feuille, la confirmation n'est pas lisible.
    if (feuilles.some((x) => x.rang === r.rang)) return null;
    feuilles.push({ rang: r.rang as number, nom: r.nom, reponse: r.reponse, par: (r.par as string | null) ?? null, le: r.le });
  }
  return { version: 1, empreinte: c.empreinte, lecture_lue_le: (c.lecture_lue_le as string | null) ?? null, feuilles };
}

/** La confirmation vaut-elle pour cet aperçu et cette lecture (même aperçu, même chiffrage) ? */
export function confirmationValable(c: ConfirmationApercu | null, apercu: ApercuBordereau, lecture: LectureBordereau): c is ConfirmationApercu {
  return c !== null && c.empreinte === apercu.empreinte && c.lecture_lue_le === (lecture.lue_le ?? null);
}

/**
 * La confirmation avec une réponse de plus (ou remplacée, pour cette feuille) : repart de zéro si celle d'avant ne vaut plus
 * pour cet aperçu et ce chiffrage. null si la feuille ne peut pas recevoir de prix (rien à confirmer).
 */
export function avecReponse(
  avant: ConfirmationApercu | null,
  apercu: ApercuBordereau,
  lecture: LectureBordereau,
  reponse: { rang: number; reponse: ReponseFeuille; par: string | null; le: string },
): ConfirmationApercu | null {
  const feuille = apercu.feuilles.find((f) => f.rang === reponse.rang && f.remplissable);
  if (!feuille) return null;
  const base = confirmationValable(avant, apercu, lecture) ? avant.feuilles.filter((f) => f.rang !== reponse.rang) : [];
  return {
    version: 1,
    empreinte: apercu.empreinte,
    lecture_lue_le: lecture.lue_le ?? null,
    feuilles: [...base, { rang: feuille.rang, nom: feuille.nom, reponse: reponse.reponse, par: reponse.par, le: reponse.le }].sort((a, b) => a.rang - b.rang),
  };
}

/** Les feuilles qui peuvent recevoir des prix et attendent encore une réponse (rien n'est rempli tant qu'il en reste). */
export function feuillesSansReponse(c: ConfirmationApercu | null, apercu: ApercuBordereau, lecture: LectureBordereau): FeuilleApercu[] {
  const valable = confirmationValable(c, apercu, lecture) ? c : null;
  return apercu.feuilles.filter((f) => f.remplissable && !valable?.feuilles.some((r) => r.rang === f.rang));
}

/** Ce que l'aperçu dit, à côté du oui, de la suite (les prix ne font pas partie de ce qui est confirmé). */
export const PRIX_APRES_LE_OUI = "Les prix que vous corrigez ensuite partent sans nouvelle confirmation : relisez le compte rendu.";

/** Les deux réponses, telles que l'écran les écrit. */
export const REPONSES: Record<ReponseFeuille, string> = { oui: "Oui, c'est la bonne colonne", non: "Non, ce n'est pas ça" };

const PREMIERS = 5;
const DERNIERS = 2;
const DESIGNATION_MAX = 80;

const clip = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);
const nombre = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;

function posteApercu(p: EstimatePosition): PosteApercu {
  return {
    ligne: p.row,
    numero: p.position,
    designation: clip(p.designation, DESIGNATION_MAX),
    quantite: p.quantity,
    unite: p.unit,
    case: p.case_prix ?? null,
    formuleMontant: p.formule_total ?? null,
  };
}

const CHAPITRES_MAX = 20;

/** Le titre du chapitre d'un poste : le dernier titre lu au-dessus de lui (le contexte est « titre › titre › titre »). */
function titreDuChapitre(context: string | null): string {
  const titres = (context ?? "").split(" › ").map((t) => t.trim()).filter(Boolean);
  return clip(titres.at(-1) ?? "(sans titre)", DESIGNATION_MAX);
}

/** Le rang d'une colonne d'après sa lettre (A : 1, Z : 26, AA : 27). */
const rangDeLettre = (lettre: string) => [...lettre.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);


/**
 * L'en-tête qui suit la colonne du prix, ou la sous-ligne d'en-tête au-dessus de la colonne du prix ou de la suivante, s'il dit
 * un second prix (« Pose », « MO ») : la phrase d'alerte, sinon null.
 */
function secondPrixApres(prix: ColonneLue | null, entetes: readonly ColonneLue[], sousLigne: readonly ColonneLue[] = []): string | null {
  if (!prix) return null;
  const rang = rangDeLettre(prix.lettre);
  const texteDe = (c: ColonneLue | undefined) => c?.entete.trim().replace(/\s+/g, " ") ?? "";
  const enTete = texteDe(entetes.find((e) => rangDeLettre(e.lettre) === rang + 1));
  if (ditUnSecondPrix(enTete)) return `une colonne « ${enTete} » suit le prix : vérifiez qu'il n'y a pas deux prix par poste.`;
  const dessous = sousLigne.map(texteDe).find((t, i) => ditUnSecondPrix(t) && [rang, rang + 1].includes(rangDeLettre(sousLigne[i].lettre)));
  return dessous ? `la sous-ligne d'en-tête dit « ${dessous} » au-dessus du prix : vérifiez qu'il n'y a pas deux prix par poste.` : null;
}

/** Ce qui est douteux sur une feuille lue, d'après ses postes et ses lignes non chiffrées. */
function douteuxDe(postes: EstimatePosition[], nonLus: number, lecture: string[], montants: FeuilleApercu["montants"], enteteDuPrix: string | null): string[] {
  const compte = (f: (p: EstimatePosition) => boolean) => postes.filter(f).length;
  const valide = compte((p) => p.case_validee === true);
  const verrouillees = compte((p) => p.case_verrouillee === true);
  const masquees = compte((p) => p.case_masquee === true);
  const remplies = compte((p) => p.etat_case_prix === "nombre" || p.etat_case_prix === "texte" || p.etat_case_prix === "formule");
  const deuxLignes = compte((p) => p.deux_lignes === true);
  const sansUnite = compte((p) => !p.unit);
  const horsPrix = compte((p) => p.montant_hors_prix === true);
  return [
    ...lecture,
    ...(montants === "sans_formule" || montants === "sans_colonne"
      ? [
          // Ce qu'il faut faire : la case du dernier poste, sous l'en-tête retenu.
          (() => {
            const derniere = [...postes].reverse().find((p) => p.case_prix)?.case_prix;
            return derniere && enteteDuPrix
              ? `ce fichier ne calcule pas les montants : ouvrez le fichier et vérifiez que la case ${derniere} est bien sous « ${enteteDuPrix} ».`
              : "ce fichier ne calcule pas les montants : ouvrez le fichier et vérifiez la colonne du prix jusqu'au dernier poste.";
          })(),
        ]
      : []),
    ...(horsPrix > 0 ? [`${nombre(horsPrix, "poste dont le montant ne se calcule pas", "postes dont le montant ne se calcule pas")} avec la case du prix : jamais rempli${horsPrix > 1 ? "s" : ""}.`] : []),
    ...(valide > 0 ? ["l'adjudicateur limite les valeurs de cette colonne : un prix hors des valeurs permises n'est pas écrit."] : []),
    ...(verrouillees > 0 ? [`${nombre(verrouillees, "case de prix verrouillée", "cases de prix verrouillées")} par l'adjudicateur : laissée${verrouillees > 1 ? "s" : ""} vide${verrouillees > 1 ? "s" : ""}.`] : []),
    ...(masquees > 0 ? [`${nombre(masquees, "case de prix sur une colonne masquée", "cases de prix sur une colonne masquée")} : jamais remplie${masquees > 1 ? "s" : ""}.`] : []),
    ...(remplies > 0 ? [`${nombre(remplies, "case de prix déjà remplie", "cases de prix déjà remplies")} par l'adjudicateur : jamais touchée${remplies > 1 ? "s" : ""}.`] : []),
    ...(deuxLignes > 0 ? [`${nombre(deuxLignes, "poste écrit", "postes écrits")} sur deux lignes : à remplir par vous.`] : []),
    ...(sansUnite > 0
      ? [`${nombre(sansUnite, "poste sans unité", "postes sans unité")} : le prix de l'article n'y est pas écrit (l'unité ne peut pas être vérifiée) ; un prix que vous saisissez vous-même est écrit, et signalé à vérifier.`]
      : []),
    ...(nonLus > 0 ? [`${nombre(nonLus, "ligne ne se lit pas", "lignes ne se lisent pas")} comme un poste chiffré : laissée${nonLus > 1 ? "s" : ""} vide${nonLus > 1 ? "s" : ""}, la liste est dans le compte rendu.`] : []),
  ];
}

/** Le JSON d'une valeur, ses clés triées à chaque niveau : le même, qu'elle vienne de la mémoire ou d'un jsonb (clés réordonnées). */
export function jsonCanonique(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? "null" : jsonCanonique(x))).join(",")}]`;
  if (v && typeof v === "object") {
    const entrees = Object.entries(v as Record<string, unknown>)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entrees.map(([k, x]) => `${JSON.stringify(k)}:${jsonCanonique(x)}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

/** L'empreinte (sha256) d'un aperçu sans son empreinte, sur sa forme canonique (clés triées). */
function empreinteDe(apercu: Omit<ApercuBordereau, "empreinte">): string {
  // alertesDeuxPrix redit des phrases déjà dans douteux (pour l'écran, à part) : hors de l'empreinte, qui ne change pas.
  const sansAlertes = {
    ...apercu,
    feuilles: apercu.feuilles.map((f) => {
      const copie: Partial<FeuilleApercu> = { ...f };
      delete copie.alertesDeuxPrix;
      return copie;
    }),
  };
  return createHash("sha256").update(jsonCanonique(sansAlertes)).digest("hex");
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
    // Le premier poste après chaque changement de chapitre (hors des cinq premiers et des deux derniers) : c'est là qu'une
    // colonne change le plus souvent.
    const montres = new Set([...premiers, ...derniers]);
    const chapitres = siens.filter((p, i) => i > 0 && (p.context ?? "") !== (siens[i - 1].context ?? "") && !montres.has(p)).slice(0, CHAPITRES_MAX);
    // Un poste montré (premiers, derniers) qui ouvre un chapitre porte son titre : le premier de la feuille, s'il a un titre
    // au-dessus de lui, et tout poste après un changement de chapitre.
    const ouvre = (p: EstimatePosition) => {
      const i = siens.indexOf(p);
      return i === 0 ? Boolean(p.context?.trim()) : (p.context ?? "") !== (siens[i - 1].context ?? "");
    };
    const montre = (p: EstimatePosition): PosteApercu => (ouvre(p) ? { ...posteApercu(p), chapitre: titreDuChapitre(p.context) } : posteApercu(p));
    const nonLus = lecture.nonLus.filter((n) => n.feuille === f.nom && n.feuille_rang === f.rang).length;
    const c = f.colonnes;
    // M8 : les alertes « deux prix par poste » (le oui reste possible), à part : la colonne qui suit le prix ou la sous-ligne
    // (« Prix unitaire | Pose | Montant », « P.U. | MO | Total ») ; une ligne plus bas qui dit « Fourniture | Pose » (S5).
    const alertesDeuxPrix =
      f.lue && f.remplissable === true
        ? [
            secondPrixApres(c?.prix ?? null, f.entete?.textes ?? [], f.entete?.sousLigne ?? []),
            ...(f.lignesDeuxPrix ?? []).map(
              (l) => `la ligne ${l.ligne} dit ${l.textes.map((t) => `« ${t.entete} »`).join(" · ")} au-dessus de la colonne du prix : vérifiez qu'il n'y a pas deux prix par poste avant de répondre oui.`,
            ),
          ].filter((x): x is string => x !== null)
        : [];
    return {
      nom: f.nom,
      rang: f.rang,
      lue: f.lue,
      remplissable: f.lue && f.remplissable === true,
      raison: f.raison,
      ligneEntete: f.entete?.ligne ?? null,
      entetes: (f.entete?.textes ?? []).map((c) => ({ lettre: c.lettre, entete: c.entete })),
      sousLigne: (f.entete?.sousLigne ?? []).map((c) => ({ lettre: c.lettre, entete: c.entete })),
      ligneSousLigne: f.entete?.sousLigne?.length ? (f.entete.ligneSousLigne ?? null) : null,
      lignesDeuxPrix: (f.lignesDeuxPrix ?? []).map((l) => ({ ligne: l.ligne, textes: l.textes.map((t) => ({ lettre: t.lettre, entete: t.entete })) })),
      montants: f.montants ?? null,
      prix: c?.prix ?? null,
      position: c?.position ?? null,
      designation: c?.designation ?? null,
      quantite: c?.quantite ?? null,
      unite: c?.unite ?? null,
      montant: c?.montant ?? null,
      postes: siens.length,
      premiers: premiers.map(montre),
      chapitres: chapitres.map((p) => ({ ...posteApercu(p), chapitre: titreDuChapitre(p.context) })),
      derniers: derniers.map(montre),
      fautifs: siens
        .filter((p) => p.montant_hors_prix)
        .slice(0, 2)
        .map((p) => ({ ligne: p.row, numero: p.position, designation: clip(p.designation, DESIGNATION_MAX), formuleMontant: p.formule_total ?? null })),
      douteux: f.lue ? [...douteuxDe(siens, nonLus, f.douteux ?? [], f.montants ?? null, c?.prix?.entete ?? null), ...alertesDeuxPrix] : [],
      alertesDeuxPrix,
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
  `${p.chapitre ? `[${p.chapitre}] ` : ""}ligne ${p.ligne} · ${p.numero ?? "(sans n°)"} · ${p.designation} · ${formatQuantity(p.quantite)}${p.unite ? ` ${p.unite}` : " (sans unité)"} → ${p.case ?? "aucune case"}${p.formuleMontant ? ` (montant : =${p.formuleMontant})` : ""}`;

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
    if (f.sousLigne.length > 0) lignes.push(`  Sous l'en-tête${f.ligneSousLigne ? `, ligne ${f.ligneSousLigne}` : ""} : ${f.sousLigne.map(colonneEnTexte).join(" · ")}`);
    for (const l of f.lignesDeuxPrix) lignes.push(`  Plus bas, ligne ${l.ligne} : ${l.textes.map(colonneEnTexte).join(" · ")}`);
    lignes.push(
      f.prix && f.remplissable
        ? `  Les prix iront dans la colonne ${colonneEnTexte(f.prix)}. « ${REPONSES.oui} » ou « ${REPONSES.non} » ?`
        : "  Aucun prix ne sera écrit sur cette feuille.",
    );
    lignes.push(
      `  Colonnes reconnues : position ${colonneEnTexte(f.position)}, désignation ${colonneEnTexte(f.designation)}, quantité ${colonneEnTexte(f.quantite)}, unité ${colonneEnTexte(f.unite)}, montant ${colonneEnTexte(f.montant)}.`,
    );
    if (f.premiers.length > 0) lignes.push("  Premiers postes :", ...f.premiers.map((p) => `    ${posteEnTexte(p)}`));
    if (f.chapitres.length > 0) lignes.push("  Premier poste de chaque chapitre suivant :", ...f.chapitres.flatMap((p) => [`    Chapitre « ${p.chapitre ?? "(sans titre)"} » :`, `      ${posteEnTexte({ ...p, chapitre: undefined })}`]));
    if (f.derniers.length > 0) lignes.push("  Derniers postes :", ...f.derniers.map((p) => `    ${posteEnTexte(p)}`));
    if (f.fautifs.length > 0) {
      lignes.push(
        "  Postes dont le montant ne se calcule pas avec le prix :",
        ...f.fautifs.map((p) => `    ligne ${p.ligne} · ${p.numero ?? "(sans n°)"} · ${p.designation} · ${p.formuleMontant ? `montant : =${p.formuleMontant}` : "montant vide"}`),
      );
    }
    if (f.douteux.length > 0) lignes.push("  À vérifier :", ...f.douteux.map((d) => `    – ${d}`));
    lignes.push("");
  }
  if (a.douteux.length > 0) lignes.push("Pour tout le fichier :", ...a.douteux.map((d) => `  – ${d}`), "");
  lignes.push(
    a.remplissable
      ? `Pour chaque feuille : « Oui, c'est la bonne colonne » ou « Non, ce n'est pas ça » (alors cette feuille n'est pas remplie). Rien n'est rempli sans votre oui. ${PRIX_APRES_LE_OUI}`
      : "Rien ne sera rempli dans ce fichier.",
  );
  return lignes.join("\n");
}

/**
 * Ce qui ira dans une case montrée par l'aperçu, au moment où il est lu : le prix (et pourquoi le relire), ou la raison de la
 * laisser vide, ou « déjà remplie par l'adjudicateur ». Ce n'est PAS ce que le patron confirme (l'empreinte ne dépend que de la
 * structure) : les prix peuvent encore changer, le compte rendu les redit avant le fichier.
 */
export type PrevisionCase = { case: string; prix: number; aVerifier: string | null } | { case: string; vide: string } | { case: string; deja: string };

/** Par feuille : combien de cases recevront un prix, resteront vides, sont déjà remplies ; et chaque case montrée. */
export type PrevisionFeuille = {
  rang: number;
  nom: string;
  /** Les postes lus de la feuille : recevront + resterontVides + dejaRemplies = postes (tour 13, 4 : un seul compte). */
  recevront: number;
  resterontVides: number;
  dejaRemplies: number;
  /** À part : les lignes qui ne se lisent pas comme des postes chiffrés (masquées, sans quantité…), et les lignes de total. */
  nonLues: number;
  lignesDeTotal: number;
  /** Les cases des postes montrés (premiers, chapitres, derniers), par case (« E12 »). */
  cases: Record<string, PrevisionCase>;
  /** La réponse déjà donnée pour cette feuille (et qui vaut encore), ou null. */
  reponse: ReponseFeuille | null;
  /**
   * Ce qui se dit pour toute la feuille, ou null : « Vous avez répondu non : rien n'y sera écrit. » ; « Répondez non pour cette
   * feuille : sa colonne contient des unités. » ; « Rien n'y sera écrit : <raison>. » (feuille qui ne reçoit pas de prix).
   */
  phrase: string | null;
};

export const PHRASE_FEUILLE_REFUSEE = "Vous avez répondu non : rien n'y sera écrit.";
export const PHRASE_COLONNE_A_UNITES = "Répondez non pour cette feuille : sa colonne contient des unités.";

/** La prévision de l'aperçu : raison (null : rien n'empêche le remplissage), et par feuille. */
export type PrevisionApercu = { raison: string | null; feuilles: PrevisionFeuille[] };

/**
 * La prévision pour l'aperçu, d'après le remplissage à blanc (remplirBordereau, aBlanc : les réponses déjà données, « oui »
 * pour les feuilles sans réponse, les mêmes contrôles case par case, aucun fichier). reponses : celles qui valent encore pour
 * cet aperçu (celles passées au remplissage à blanc). Module pur.
 */
export function previsionDe(apercu: ApercuBordereau, aBlanc: BordereauRempli, reponses: readonly ReponseGardee[] = []): PrevisionApercu {
  const raison = aBlanc.mis.length === 0 ? aBlanc.raison : null;
  return {
    raison,
    feuilles: apercu.feuilles.map((f) => {
      const de = <T extends { feuille: string }>(l: readonly T[]) => l.filter((x) => x.feuille === f.nom);
      const mis = de(aBlanc.mis);
      const vides = de(aBlanc.vides);
      const deja = de(aBlanc.dejaRemplies);
      const montrees = new Set([...f.premiers, ...f.chapitres, ...f.derniers].flatMap((p) => (p.case ? [p.case] : [])));
      const cases: Record<string, PrevisionCase> = {};
      for (const m of mis) if (montrees.has(m.case)) cases[m.case] = { case: m.case, prix: m.prix, aVerifier: m.aVerifier };
      for (const v of vides) if (v.case && montrees.has(v.case) && !cases[v.case]) cases[v.case] = { case: v.case, vide: v.raison };
      for (const d of deja) if (d.case && montrees.has(d.case) && !cases[d.case]) cases[d.case] = { case: d.case, deja: d.raison };
      // Un refus du fichier entier (autre fichier, colonne pleine d'unités…) : chaque case montrée le dit.
      if (raison) for (const c of montrees) cases[c] ??= { case: c, vide: raison };
      const reponse = reponses.find((r) => r.rang === f.rang)?.reponse ?? null;
      const phrase =
        reponse === "non" && f.remplissable
          ? PHRASE_FEUILLE_REFUSEE
          : (aBlanc.colonnesAUnites ?? []).some((c) => c.feuille === f.nom)
            ? PHRASE_COLONNE_A_UNITES
            : !f.remplissable
              ? `Rien n'y sera écrit${f.raison ? ` : ${f.raison.replace(/[.\s]+$/, "")}` : ""}.`
              : null;
      return {
        rang: f.rang,
        nom: f.nom,
        recevront: mis.length,
        resterontVides: vides.filter((v) => !v.nonLue).length,
        dejaRemplies: deja.filter((d) => !d.nonLue).length,
        nonLues: vides.filter((v) => v.nonLue).length + deja.filter((d) => d.nonLue).length,
        lignesDeTotal: de(aBlanc.lignesDeTotal).length,
        cases,
        reponse,
        phrase,
      };
    }),
  };
}

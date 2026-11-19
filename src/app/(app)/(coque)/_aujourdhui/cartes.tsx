import { lienDuDevis } from "@/quotes/lien-du-devis";
import { CalendarCheck, ChevronRight, Clock, CloudOff, FileText, FileWarning, Hourglass, Mail, MessageCircleQuestion, PenLine, Repeat, ShieldAlert, Split, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { cn } from "@/kit/cn";
import {
  dIci,
  delaiCourt,
  ecartJours,
  ETAPE_VIDE,
  jourDelaiOffre,
  jourLong,
  jourMois,
  jourRelatif,
  jourZurich,
  lienLettre,
  majuscule,
  manquesEnClair,
  montantProvisoire,
  motBlocage,
  nomClient,
  ilManquePrix,
  rappelEnClair,
  texteCollecte,
  titreAffiche,
  type Phrase,
} from "@/chantiers/aujourdhui";
import { formatChf } from "@/offers/outcomes";
import { nomDevis } from "@/chantiers/chantiers";
import { appartient, ETAPES, type ChiffresDuJour, type Etape, type LigneChantier } from "@/chantiers/rail";
import { Carte, LienCarte } from "@/kit/carte";
import { RailEtapes } from "@/kit/etapes";
import { Ligne } from "@/kit/ligne";
import { Pastille } from "@/kit/pastille";
import { Raccourci, Tuile } from "@/kit/tuile";
import type { Geste } from "@/today/types";

// Morceaux de l'écran Aujourd'hui rendus au serveur. Deux sources, jamais mêlées :
// - le rail (chantiers_page, une lecture) : chaque nombre vient de chiffres, chaque liste des lignes de la même lecture, rangées
//   par rangerAujourdhui (src/chantiers/aujourdhui.ts) ;
// - les rappels de l'ancien calcul (computeRappels, src/today/plan.ts) : « Aussi à faire » (coordonnées, documents, devis
//   signés, relus, sans suite, part non envoyée), qui n'ont pas d'équivalent dans le rail. Ils ne s'ajoutent jamais au rail.

/** Noms courts des entreprises d'une ligne (« Chauffage et Charpente »). */
export type Noms = (ids: readonly string[]) => string;

// ——— La phrase du matin ———

/**
 * Jamais de coupure dans « après-demain », ni entre un nombre et son nom (« 68 nouveaux chantiers », « 5 appels d'offres ») : un
 * espace insécable après le nombre, et « après-demain » d'un seul tenant.
 */
function insecable(texte: string): React.ReactNode {
  const net = texte.replace(/(\d) /g, "$1\u00a0");
  return net.split(/(après-demain)/).map((bout, i) =>
    bout === "après-demain" ? (
      <span key={i} className="whitespace-nowrap">
        {bout}
      </span>
    ) : (
      bout
    ),
  );
}

/** La collecte : sa dernière réussite (plus d'un jour : on le dit), ou « inconnue » quand sa lecture a échoué. */
export type EtatCollecte = { derniere: string | null } | { inconnue: true } | null;

/** La phrase du matin : le titre de la page (h1), deux phrases au plus au téléphone, puis la suite en plus petit. */
export function TitreDuMatin({ phrases, balise: Balise = "h1" }: { phrases: Phrase[]; /** « p » : pour ne donner que sa taille (place grise), sans second titre de page. */ balise?: "h1" | "p" }) {
  const principales = phrases.filter((p) => !p.secondaire);
  const suite = phrases.filter((p) => p.secondaire);
  const morceaux = (p: Phrase, fort: string) =>
    p.map((m, j) =>
      m.entreprise ? (
        // L'entreprise choisie : au téléphone, sur sa petite ligne au-dessus (la phrase garde ses deux lignes, G14) ; sur
        // ordinateur, en tête de la phrase (« Essai Ergonome : … »).
        <span key={j}>
          <span className="block text-courant font-extrabold lg:hidden">{m.texte.replace(/\s*:\s*$/, "")}</span>
          <span className="hidden font-extrabold lg:inline">{insecable(m.texte)}</span>
        </span>
      ) : m.fort ? (
        <b key={j} className={fort}>
          {insecable(m.texte)}
        </b>
      ) : (
        <span key={j}>{insecable(m.texte)}</span>
      ),
    );
  // Le titre de la page. Les décisions sont annoncées par le message de retour, pas par une relecture de toute la phrase.
  // Deux lignes au plus au téléphone (G14) : une phrase longue (deux sujets, dont l'offre à préparer) y prend 19 px.
  return (
    <Balise
      className={cn(
        "mt-1.5 max-w-[38ch] font-medium text-encre text-pretty lg:text-[28px] lg:leading-[1.28] xl:text-[30px]",
        // La longueur sans le nom de l'entreprise, qui est sur sa ligne au téléphone.
        principales.map((p) => p.filter((m) => !m.entreprise).map((m) => m.texte).join("")).join(" ").length > 60 ? "text-[19px] leading-[1.32]" : "text-phrase",
      )}
    >
      {principales.map((p, i) => (
        <span key={i}>
          {i > 0 && " "}
          {morceaux(p, "font-extrabold")}
        </span>
      ))}
      {suite.length > 0 && (
        <span className="mt-2.5 block text-[18px] leading-[1.45] font-medium text-encre-2 lg:text-[19px]">
          {suite.map((p, i) => (
            <span key={i}>
              {i > 0 && " "}
              {morceaux(p, "font-bold text-encre")}
            </span>
          ))}
        </span>
      )}
    </Balise>
  );
}

/**
 * L'en-tête d'Aujourd'hui : la date et la collecte, connues dès la première lecture ; children : la phrase du matin (le titre
 * de la page), qui attend d'autres lectures et arrive à sa place.
 */
export function EnTeteDuMatin({ jour, collecte, nouveautes, children }: { jour: string; collecte: EtatCollecte; nouveautes?: React.ReactNode; children: React.ReactNode }) {
  return (
    <header className="px-1 lg:px-0">
      <p className="text-courant font-medium text-encre-2">{majuscule(jourLong(jour) ?? "")}</p>
      {/* Un seul message sur la collecte : celui de ce matin (il dit aussi la date de la dernière collecte quand elle n'est pas
          faite ou que son état n'a pas pu être lu) ; à défaut de ces nombres, l'âge des données. */}
      {nouveautes}
      {!nouveautes && collecte && (
        <Link
          href="/parametres#collecte"
          className="-mx-1 mt-0.5 flex min-h-12 items-center gap-2 rounded-tuile px-1 text-courant font-bold text-presse hover:bg-presse-fond"
        >
          <CloudOff aria-hidden className="size-5 shrink-0 stroke-2" />
          <span className="min-w-0 flex-1">
            {"inconnue" in collecte ? "On ne sait pas si la collecte est à jour : sa lecture a échoué" : texteCollecte(collecte.derniere, jour)}
          </span>
          <ChevronRight aria-hidden className="size-5 shrink-0 stroke-2" />
          <span className="sr-only"> : voir les sources</span>
        </Link>
      )}
      {children}
    </header>
  );
}

// ——— À rendre (offres gardées) ———

/** « À rendre demain » quand toutes les offres tombent le même jour, sinon « À rendre ». */
function titreParJour(prefixe: string, lignes: LigneChantier[], jour: string) {
  const jours = new Set(lignes.map(jourDelaiOffre));
  if (jours.size === 1) {
    const [seul] = jours;
    const quand = jourRelatif(seul, jour);
    if (quand) return `${prefixe} ${quand}`;
  }
  return prefixe;
}

/** Carte orange des offres gardées à rendre d'ici après-demain ; rien quand il n'y en a pas. */
export function CarteARendre({ jour, nombre, lignes, noms, className }: { jour: string; nombre: number; lignes: LigneChantier[]; noms: Noms; className?: string }) {
  if (nombre === 0) return null;
  return (
    <Carte ton="presse" titre={titreParJour("À rendre", lignes, jour)} compteur={nombre} className={className}>
      {lignes.map((l) => (
        <Ligne
          key={l.cle}
          pastille={<Clock />}
          titre={l.commune ? `${l.commune}${l.canton ? `, ${l.canton}` : ""}` : (titreAffiche(l) ?? "Appel d'offres")}
          sousTitre={titreAffiche(l) ?? undefined}
          sousTitreLong
          detail={noms(l.entreprises) || undefined}
          chiffre={delaiCourt(l, jour) ?? undefined}
          href={l.projectId ? `/chantiers/${l.projectId}?depuis=accueil` : undefined}
        />
      ))}
      <EtAutres nombre={nombre} montres={lignes.length} href="/chantiers?etape=garde" />
    </Carte>
  );
}

/**
 * Une carte qui montre moins de lignes que son nombre (lecture bornée à 500 lignes par liste) le dit, avec un lien vers la
 * liste entière : jamais une carte coupée sans le dire.
 */
export function EtAutres({ nombre, montres, href, className }: { nombre: number; montres: number; href: string; className?: string }) {
  const autres = nombre - montres;
  if (autres <= 0) return null;
  return (
    <LienCarte href={href} className={className}>
      {autres === 1 ? "Et 1 autre" : `Et ${autres} autres`}
    </LienCarte>
  );
}

// ——— À relire et envoyer ———

/** Icônes des lignes à faire, par nom (les lignes passent à un composant du navigateur). */
export const ICONES_A_FAIRE = { client: MessageCircleQuestion, devis: FileText, questions: MessageCircleQuestion, pret: Mail, relance: Repeat } as const;

export type AFaire = {
  cle: string;
  /** Montant à droite (« CHF 136.80 ») et sa précision dessous (« HT »). */
  montant?: string;
  icone: keyof typeof ICONES_A_FAIRE;
  titre: string;
  /** Ce qui attend, en couleur, en tête de la ligne grise (« Attend un prix »). */
  etat: string;
  sousTitre: string;
  presse: boolean;
  href: string;
  /** Devis prêt jamais envoyé : « Ne pas l'envoyer » sur la ligne. */
  devis?: LigneChantier;
};

/** Le devis de la ligne (lienDuDevis), sinon son chantier, sinon l'étape Devis de Chantiers (plus l'ancien suivi). */
function lienDevis(l: LigneChantier) {
  if (l.quoteId) return lienDuDevis(l.quoteId, "accueil");
  return l.projectId ? `/chantiers/${l.projectId}?depuis=accueil` : "/chantiers?etape=devis";
}

/** Lien d'une chose à faire du plan du jour : sa fiche quand elle en a une, sinon son geste (appel, e-mail, page). */
function lienGeste(g: Geste) {
  return g.devisHref ?? g.primary.href;
}

/**
 * Les clients qui ont écrit depuis la page de leur devis et attendent une réponse (liste messages_clients du rail), en tête :
 * ce qui presse le plus après les délais. Le lien ouvre le devis du plus ancien message.
 */
export function clientsAFaire(lignes: readonly LigneChantier[], jour: string, noms: Noms): AFaire[] {
  return lignes.flatMap((l) => {
    const m = l.messageClient;
    if (!m) return [];
    const client = nomClient(l.client);
    const jourDepuis = jourZurich(m.depuis);
    const depuis = jourMois(jourDepuis);
    return [
      {
        cle: `client:${l.cle}`,
        icone: "client" as const,
        titre: client ? `Répondez à ${client}` : "Répondez à votre client",
        etat: m.nombre > 1 ? `${m.nombre} messages sans réponse` : "Vous a écrit",
        sousTitre: [depuis && ecartJours(jour, jourDepuis) !== 0 ? `depuis le ${depuis}` : null, titreAffiche(l), noms(l.entreprises)].filter(Boolean).join(", "),
        presse: true,
        href: m.devisId ? lienDuDevis(m.devisId, "accueil") : l.projectId ? `/chantiers/${l.projectId}?depuis=accueil` : "/chantiers?etape=devis",
      },
    ];
  });
}

/**
 * Ce qui est prêt dans le rail, dans l'ordre : le devis (il se voit sans chercher), les questions à poser, les lettres et offres
 * prêtes, les relances. Une ligne peut revenir dans deux sujets (questions prêtes d'une offre encore bloquée) : chacun la compte.
 */
export function aFaire(vue: { devis: LigneChantier[]; questions: LigneChantier[]; prets: LigneChantier[]; relances: LigneChantier[] }, jour: string, noms: Noms): AFaire[] {
  const liste: AFaire[] = [];
  const detail = (l: LigneChantier) => [titreAffiche(l), noms(l.entreprises)].filter(Boolean).join(", ");
  for (const l of vue.devis) {
    const aCompleter = appartient(l, "devis_a_completer");
    liste.push({
      cle: `devis:${l.cle}`,
      icone: "devis",
      // Le lieu, puis « devis n° … », puis le client (nomDevis : une seule forme partout).
      titre: nomDevis(l).lieu,
      etat: aCompleter ? ilManquePrix(Math.max(1, l.devis?.prixManquants ?? l.prixManquants)) : "Pas envoyé",
      sousTitre: [majuscule(nomDevis(l).suite), detail(l)].filter(Boolean).join(", "),
      // « Il manque 1 prix · CHF 136.80 HT pour l'instant » : le hors taxe (décision 7g), dit provisoire tant qu'un prix manque.
      montant: l.devis?.ht != null ? montantProvisoire(formatChf(l.devis.ht), aCompleter) : undefined,
      presse: true,
      href: lienDevis(l),
      devis: l,
    });
  }
  for (const l of vue.questions) {
    const quand = dIci(l.questions, jour);
    liste.push({
      cle: `questions:${l.cle}`,
      icone: "questions",
      titre: l.commune ? `Questions pour l'offre de ${l.commune}` : "Questions pour une offre",
      etat: quand ? `À poser ${quand}` : "Prêtes à poser",
      sousTitre: detail(l),
      presse: (ecartJours(jour, l.questions) ?? 99) <= 2,
      href: lienLettre(l) ?? "/lettres-et-offres",
    });
  }
  for (const l of vue.prets) {
    const offre = l.sorte === "appel_offres";
    liste.push({
      cle: `pret:${l.cle}`,
      icone: "pret",
      titre: l.commune ?? l.titre ?? "Chantier",
      etat: offre ? "Offre prête" : "Lettre prête",
      sousTitre: detail(l),
      presse: false,
      href: lienLettre(l) ?? "/lettres-et-offres",
    });
  }
  for (const l of vue.relances) {
    liste.push({
      cle: `relance:${l.cle}`,
      icone: "relance",
      titre: l.commune ?? nomClient(l.client) ?? "Chantier",
      etat: "Relance à faire",
      sousTitre: detail(l),
      presse: false,
      href: lienDevis(l),
    });
  }
  return liste;
}

/** Nombre de choses prêtes dans le rail, tiré des chiffres (un par sujet) : devis, questions, lettres et offres prêtes, relances. */
export function pretsDesChiffres(c: ChiffresDuJour) {
  return c.devisAEnvoyer + c.devisACompleter + c.questionsAEnvoyer + c.aRelire + c.relances;
}

/** « 9 lettres et offres bloquées » (en_attente_infos du rail). */
export function titreBloquees(n: number) {
  return `${n} ${n === 1 ? "lettre ou offre bloquée" : "lettres et offres bloquées"}`;
}

/** Raccourcis de l'ordinateur, sous la phrase, avec le même titre que la carte du téléphone. */
export function Raccourcis({ items, prets, enAttente, manques }: { items: AFaire[]; prets: number; enAttente: number; manques: string }) {
  // Place réservée en tête pour « Faire le tour » (lot 6) : rien tant que le tour n'existe pas.
  const clients = items.filter((a) => a.icone === "client");
  const rail = items.filter((a) => a.icone !== "client").slice(0, 3);
  const autres = Math.max(0, prets - rail.length);
  if (clients.length === 0 && rail.length === 0 && enAttente === 0) return null;
  return (
    <section aria-label="À relire et envoyer" className="mt-5">
      <h2 className="mb-2 text-titre-carte font-bold">À relire et envoyer</h2>
      <div className="flex flex-wrap gap-2.5">
        {[...clients, ...rail].map((a) => (
          <Raccourci key={a.cle} href={a.href} icone={ICONES_A_FAIRE[a.icone]} titre={a.titre} detail={a.montant ? `${a.etat} · ${a.montant}` : a.etat} className="max-w-[300px]" />
        ))}
        {autres > 0 && <Raccourci href="/lettres-et-offres" icone={Mail} titre={autres === 1 ? "Voir l'autre" : `Voir les ${autres} autres`} />}
        {enAttente > 0 && <Raccourci href="/lettres-et-offres" icone={Hourglass} titre={titreBloquees(enAttente)} detail={manques} className="max-w-[300px]" />}
      </div>
    </section>
  );
}

// ——— Aussi à faire (plan du jour) ———

/** Les sortes du plan du jour qui n'ont pas d'équivalent dans le rail, et leur icône. */
const AUSSI: Partial<Record<Geste["kind"], LucideIcon>> = {
  signe: CalendarCheck,
  relu: FileText,
  sans_suite: Repeat,
  rappel_devis: Clock,
  part_non_envoyee: Split,
  mise_en_route: PenLine,
  documents: ShieldAlert,
};

/**
 * « Aussi à faire » : une ligne par chose du plan du jour sans équivalent dans le rail (devis signé à mettre en route, devis
 * relu par le client, devis sans suite, part manquante d'un devis groupé, fiche à remplir, documents à renouveler). erreur :
 * le plan du jour n'a pas pu être lu (on le dit, on ne fait pas croire qu'il n'y a rien).
 */
export function AussiAFaire({
  gestes,
  erreur,
  sansCoordonnees,
  attestation,
}: {
  gestes: readonly Geste[];
  erreur: boolean;
  sansCoordonnees: boolean;
  /**
   * Lot 4 : l'attestation qui expire (attestations_a_renouveler), en une ligne ; donnée (même nulle : rien n'expire), elle
   * remplace les rappels « documents » de l'ancien calcul. undefined : lecture manquée, les rappels d'avant restent.
   */
  attestation?: { texte: string; href: string } | null;
}) {
  // « Complétez les coordonnées » fait doublon avec la ligne des lettres bloquées qui le disent déjà (même endroit) : pas ici.
  const lignes = gestes
    .filter((g) => AUSSI[g.kind] && !(sansCoordonnees && g.kind === "mise_en_route") && !(attestation !== undefined && g.kind === "documents"))
    .map((g) => ({ g, ...rappelEnClair(g.kind, g.title, g.detail, g.companies.map((c) => c.name)) }));
  if (!erreur && lignes.length === 0 && !attestation) return null;
  // Un seul rappel sans urgence (coordonnées à compléter, devis sans suite) : une ligne seule, sous son titre.
  if (!erreur && !attestation && lignes.length === 1 && (lignes[0].g.kind === "mise_en_route" || lignes[0].g.kind === "sans_suite")) {
    const { g, titre } = lignes[0];
    const Icone = AUSSI[g.kind]!;
    return (
      <Carte titre="Aussi à faire">
        <Ligne pastille={<Icone />} titre={titre} titreEntier href={lienGeste(g)} fleche />
      </Carte>
    );
  }
  return (
    <Carte titre="Aussi à faire">
      {erreur && (
        <p className="flex items-start gap-3 px-[18px] pb-3 text-courant text-encre-2">
          <FileWarning aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
          Les autres choses à faire (documents, coordonnées, suites à donner) n&apos;ont pas pu être lues. Rechargez la page dans un instant.
        </p>
      )}
      {lignes.map(({ g, titre, detail }) => {
        const Icone = AUSSI[g.kind]!;
        // Chaque chose à faire se lit en entier : la question du rappel d'un devis ne perd jamais « ou le laisser ? ».
        return <Ligne key={g.key} pastille={<Icone />} titre={titre} titreEntier sousTitre={detail ?? undefined} sousTitreEntier href={lienGeste(g)} fleche />;
      })}
      {attestation && <Ligne pastille={<ShieldAlert />} titre={attestation.texte} titreEntier href={attestation.href} fleche />}
    </Carte>
  );
}

// ——— Vos chantiers ———

export function VosChantiers({ chiffres, detail }: { chiffres: ChiffresDuJour; detail: string | null }) {
  const nombres = ETAPES.map((e) => chiffres.etapes[e.code]);
  // Chaque étape mène à sa liste (/chantiers?etape=…), qui compte la même chose. Une seule phrase, seulement quand elle apprend
  // quelque chose (« Nouveau 74 : … »).
  return (
    <Carte titre="Vos chantiers">
      <RailEtapes nombres={nombres} lien={(i) => `/chantiers?etape=${ETAPES[i].code}`} className="mx-3 mt-1" />
      {detail && <p className="px-[18px] pt-1 pb-2 text-second text-encre-2">{detail}</p>}
    </Carte>
  );
}

// ——— Le tableau de l'ordinateur ———

function TuileEtape({ l, noms }: { l: LigneChantier; noms: Noms }) {
  // Ce qui manque à la lettre, dit en clair (base) ; sinon le blocage avec les mots de l'écran.
  const blocage = manquesEnClair(l.lettre?.manques) ?? motBlocage(l);
  const devis = l.etape === "devis" || l.sorte === "devis_plans";
  const client = nomClient(l.client);
  return (
    <Tuile
      titre={devis && client ? client : (l.commune ?? titreAffiche(l) ?? "Chantier")}
      sousTitre={
        <>
          {titreAffiche(l) && <span className="line-clamp-2">{titreAffiche(l)}</span>}
          {noms(l.entreprises) && <span className="mt-0.5 block font-semibold text-encre">{noms(l.entreprises)}</span>}
        </>
      }
      pastille={blocage ? <Pastille ton="presse" className="whitespace-normal! text-left">{blocage}</Pastille> : undefined}
      href={devis ? lienDevis(l) : l.projectId ? `/chantiers/${l.projectId}?depuis=accueil` : undefined}
    />
  );
}

/** Contenu d'une colonne Gardés à Signés : quatre tuiles au plus, puis « Voir les N autres ». */
export function ContenuEtape({ etape, nombre, lignes, noms, apres }: { etape: Etape; nombre: number; lignes: LigneChantier[]; noms: Noms; apres?: React.ReactNode }) {
  if (nombre === 0 && !apres) return null;
  const montres = lignes.slice(0, 4);
  const autres = Math.max(0, nombre - montres.length);
  return (
    <>
      {montres.map((l) => (
        <TuileEtape key={l.cle} l={l} noms={noms} />
      ))}
      {autres > 0 && (
        <LienCarte href={`/chantiers?etape=${etape}`} className="min-h-12 justify-start px-1.5 text-[15px]">
          {autres === 1 ? "Et 1 autre" : `Et ${autres} autres`}
        </LienCarte>
      )}
      {apres}
    </>
  );
}

/** Titre vide d'une colonne de l'ordinateur. */
export const VIDE_COLONNE: Record<Etape, { titre: string; texte: string }> = {
  nouveau: { titre: "Rien de nouveau", texte: ETAPE_VIDE.nouveau },
  garde: { titre: "Aucun chantier gardé", texte: ETAPE_VIDE.garde },
  contacte: { titre: "Rien n'est encore parti", texte: "Une lettre envoyée attend ici sa réponse." },
  devis: { titre: "Aucun devis en cours", texte: ETAPE_VIDE.devis },
  signe: { titre: "Pas encore de chantier signé", texte: ETAPE_VIDE.signe },
};

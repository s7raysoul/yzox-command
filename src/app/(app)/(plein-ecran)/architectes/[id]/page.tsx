import { ExternalLink, FileText, Globe, Landmark, Mail, MapPin, Phone, Send, UserPlus, UserRound } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { lieuDeLaFiche, natureLue, retourVersLaListe } from "@/architects/carnet";
import { localityOf } from "@/architects/normalize";
import { coutAuPireComplet, dossierLu, phrasePlafondComplet, rechercheCompleteRecente, reserveAffichee } from "@/architects/dossier";
import { phraseDerniereRecherche } from "@/architects/phrases";
import { PHRASE_ADMINISTRATEUR, phrasePlafondAZero, plafondDuMois, resteDuMois } from "@/architects/plafond";
import { isAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { lireRaison, PHRASES_PAS_DE_RECHERCHE } from "@/architects/annuaire";
import { enqueteEnCours, lienGoogle, mailtoSur, phraseDuJournal, phraseSansChantier, phraseSansEnqueteEnCours, provenance as provenanceDe, telSur } from "@/architects/fiche";
import { REGISTRE_LIEN, REGISTRE_MENTION, REGISTRE_SOURCE_NOM, uidLisible } from "@/architects/registre";
import { Avis } from "@/app/(app)/_outils/avis";
import { getCompanyMarks } from "@/brand/company-marks";
import { formatCount } from "@/estimates/numbers";
import { Carte } from "@/kit/carte";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { EtatVide } from "@/kit/etat-vide";
import { BoutonLien, boutonClass } from "@/kit/bouton";
import { Ligne } from "@/kit/ligne";
import { Pastille, type TonPastille } from "@/kit/pastille";
import { requireUser } from "@/lib/auth";
import { longDate, relativeDateTime, shortDate, todayZurich } from "@/lib/format";
import { originHref, withOrigin } from "@/lib/origins";
import { lienDeLaLettre } from "@/lettres/lien-de-la-lettre";
import { displayHeading } from "@/lib/sentence-case";
import { UUID_RE } from "@/lib/validation";
import { OUTCOMES, type OutcomeCode } from "@/offers/outcomes";
import { domaine, ligneEnvoi, phraseChantiersArchitecte, siteSur } from "@/app/(app)/_outils/textes";
import { CantonDuBureau } from "./canton-du-bureau";
import { BureauDeLaPersonne } from "./bureau-de-la-personne";
import { ContactForm } from "./contact-form";
import { FindButton } from "./find-button";
import { NatureDeLaFiche } from "./nature-de-la-fiche";
import { NePlusContacter } from "./ne-plus-contacter";
import { estAdministrateur } from "../../../_devis-a-comparer-ecrans/administrateur";
import { CarteDevisAComparerDeLArchitecte } from "../../../_devis-a-comparer-ecrans/entrees";
import { NotesForm } from "./notes-form";
import { CeQuOnSait } from "./ce-qu-on-sait";
import { Propositions, type Proposition } from "./propositions";
import { RechercheEnCours } from "./recherche-en-cours";
import { EN_FILE_RECENTE_MS, SUIVI_MAX_MS } from "@/architects/suivi";


// Où en est une lettre ou une offre envoyée : vert pour ce qui avance, neutre pour le reste.
const TON_RESULTAT: Record<OutcomeCode, TonPastille> = {
  en_attente: "neutre",
  reponse: "action",
  visite: "action",
  devis: "neutre",
  gagne: "action",
  perdu: "neutre",
};

const PROJECT_LIMIT = 100;

/** Le bureau, lu une fois pour le titre de l'onglet et la page (cache de React). */
const loadArchitect = cache(async (id: string) => {
  if (!UUID_RE.test(id)) return null;
  const { supabase } = await requireUser();
  const { data } = await supabase.from("architect_overview").select("*").eq("id", id).maybeSingle();
  return data;
});

/**
 * Ce que architect_overview n'a pas (figée à sa création) : le canton, l'origine, la nature, le bureau d'une personne, la
 * marque « ne plus contacter », la provenance du téléphone. Une lecture légère de la table.
 */
async function loadFiche(id: string) {
  const { supabase } = await requireUser();
  const { data } = await supabase
    .from("architects")
    .select(
      "canton, canton_source, origine, ajoute_le, ajoute_par, nature, bureau_id, ne_plus_contacter, ne_plus_contacter_le, ne_plus_contacter_par, ne_plus_contacter_raison, phone_confidence, phone_source_url, source_nom, source_id, source_lu_le",
    )
    .eq("id", id)
    .maybeSingle();
  return data;
}

/**
 * Une recherche des coordonnées de cette fiche qui tourne (lancée à l'ajout ou par le bouton) : une lecture légère des tâches.
 * Une tâche commencée compte si elle a moins de SUIVI_MAX_MS ; une tâche encore « en file » seulement si elle a moins de deux
 * minutes (au-delà, son déclenchement a échoué : elle ne partira plus, la fiche remontre le bouton).
 */
async function rechercheQuiTourne(id: string) {
  const { supabase } = await requireUser();
  const maintenant = Date.now();
  const enFile = new Date(maintenant - EN_FILE_RECENTE_MS).toISOString();
  return supabase
    .from("jobs")
    .select("id, created_at")
    .eq("type", "architects")
    .eq("payload->>architectId", id)
    .gte("created_at", new Date(maintenant - SUIVI_MAX_MS).toISOString())
    .or(`status.eq.running,and(status.eq.queued,created_at.gte.${enFile})`)
    .order("created_at", { ascending: false })
    .limit(1);
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const architect = await loadArchitect((await params).id);
  return { title: architect?.name ?? "Page introuvable" };
}

/**
 * La fiche d'un architecte, bureau ou personne : son nom, bureau ou personne (une tuile pour le dire quand le carnet ne le sait
 * pas), le bureau d'une personne, l'adresse, la marque « ne plus contacter » quand elle est posée, le canton ; puis comment le
 * joindre, les personnes d'un bureau, ce qu'ont donné les envois, ses chantiers, ce qui lui a été envoyé, les notes de l'équipe,
 * et en bas « Ne plus contacter ».
 */
export default async function ArchitectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ depuis?: string | string[]; recherche?: string | string[]; liste?: string | string[] }>;
}) {
  const { id } = await params;
  const parametres = await searchParams;
  // Venu d'une autre fiche (une personne → son bureau, un bureau → une personne) : le rond retour y ramène, pas à la liste.
  const depuis = parametres.depuis;
  // Juste après un ajout : pourquoi la recherche des coordonnées n'est pas partie (une phrase fixe par code).
  const pasDeRecherche = lireRaison(Array.isArray(parametres.recherche) ? parametres.recherche[0] : parametres.recherche);
  const origine = originHref(typeof depuis === "string" ? depuis : null);
  // Venu d'une recherche du carnet (`?liste=q=…`) : le rond retour ramène à cette recherche, relue comme une adresse du carnet.
  const versLaListe = retourVersLaListe(Array.isArray(parametres.liste) ? parametres.liste[0] : parametres.liste);
  const retour =
    origine?.origin === "architecte" && origine.href !== "/architectes"
      ? { href: origine.href, label: "la fiche précédente" }
      : versLaListe
        ? { href: versLaListe, label: "la recherche" }
        : { href: "/architectes", label: "Architectes" };
  if (!UUID_RE.test(id)) notFound();
  const { supabase } = await requireUser();

  const [architect, { data: projects, count: nbProjets }, { data: sent, count: nbEnvois }, marks, lieu, { data: membres }, { data: journal }, { data: taches }, { data: derniere }, { data: propositionsLues }, { data: dossiersComplets }, { data: dossiersGratuits }] = await Promise.all([
    loadArchitect(id),
    supabase
      .from("projects")
      .select("id, title, description, nature, commune, canton, kind, published_on, inquiry_end, offer_deadline, project_analyses(summary)", { count: "exact" })
      .eq("architect_id", id)
      .order("published_on", { ascending: false, nullsFirst: false })
      .limit(PROJECT_LIMIT),
    // Ce qui a été envoyé pour les projets du bureau ; un message commun compté une fois, comme « Envois » de architect_overview.
    supabase
      .from("offer_drafts")
      .select("id, kind, sent_at, recipient_email, outcome, project_id, company_id, companies(name), projects!inner(architect_id, title, description, nature, commune, project_analyses(summary))", { count: "exact" })
      .eq("projects.architect_id", id)
      .eq("status", "envoye")
      .eq("group_member", false)
      .order("sent_at", { ascending: false, nullsFirst: false })
      .limit(100),
    getCompanyMarks(),
    loadFiche(id),
    // Les personnes rattachées à ce bureau (vide pour une personne ou une fiche à classer) : une lecture légère.
    supabase.from("architects").select("id, name, email, phone, ne_plus_contacter").eq("bureau_id", id).order("name").limit(100),
    // L'historique de « ne plus contacter » (20261209100000) : la fiche ne garde rien d'une marque retirée, il faut donc le lire
    // pour toute fiche (une lecture légère, par l'index de la fiche) ; vide pour presque toutes.
    // Les 20 DERNIÈRES lignes (remises dans l'ordre plus bas) : une fiche marquée et démarquée souvent garde son état récent.
    supabase.from("architectes_ne_plus_contacter_journal").select("n, action, le, par, raison").eq("architect_id", id).order("n", { ascending: false }).limit(20),
    rechercheQuiTourne(id),
    // Qui a fait la dernière recherche aboutie des coordonnées (celle qui a posé email_checked_at : matin, bouton, session de travail…) : une lecture légère, par l'index
    // de la fiche dans le registre (20261208100000).
    supabase.from("architectes_recherches").select("declenchee_par, cherche_le, resultat").eq("architect_id", id).eq("etat", "solde").neq("resultat", "echec").order("cherche_le", { ascending: false }).limit(1),
    // « Trouvé, à vérifier » (20261213100000) et qui a gardé une coordonnée : une lecture légère, par l'index de la fiche.
    supabase.from("architectes_propositions").select("id, sorte, valeur, source_url, raison, etat, decide_par, decide_le").eq("architect_id", id).in("etat", ["a_verifier", "gardee"]).order("cree_le").limit(30),
    // Le dernier dossier d'une recherche complète (une recherche payante y est liée) et le dernier dossier gratuit, lus à part
    // (deux lectures légères, par l'index de la fiche) : des appuis refusés n'effacent jamais la recherche complète.
    supabase.from("architectes_dossiers").select("rapport, cherche_le, cout_usd").eq("architect_id", id).not("recherche_id", "is", null).order("cherche_le", { ascending: false }).limit(1),
    supabase.from("architectes_dossiers").select("rapport, cherche_le, cout_usd").eq("architect_id", id).is("recherche_id", null).order("cherche_le", { ascending: false }).limit(1),
  ]);
  if (!architect) notFound();

  // Ensuite, seulement si la fiche en a besoin : les noms de qui l'a ajoutée ou marquée (une lecture), le bureau d'une personne (une).
  const lignesJournal = [...(journal ?? [])].reverse();
  const propositions = (propositionsLues ?? []).filter((p) => p.etat === "a_verifier") as (Proposition & { etat: string })[];
  // La coordonnée de la fiche gardée par un membre (la dernière gardée de cette sorte, avec la même valeur).
  const gardee = (sorte: "email" | "telephone", valeur: string | null) =>
    valeur ? [...(propositionsLues ?? [])].reverse().find((p) => p.etat === "gardee" && p.sorte === sorte && p.valeur.toLowerCase() === valeur.toLowerCase()) ?? null : null;
  const qui = [
    ...new Set(
      [
        lieu?.origine === "main" ? lieu.ajoute_par : null,
        lieu?.ne_plus_contacter ? lieu.ne_plus_contacter_par : null,
        ...lignesJournal.map((l) => l.par),
        ...(propositionsLues ?? []).filter((p) => p.etat === "gardee").map((p) => p.decide_par),
      ].filter((x): x is string => Boolean(x)),
    ),
  ];
  const [{ data: profils }, { data: bureauLu }] = await Promise.all([
    qui.length ? supabase.from("profiles").select("id, full_name").in("id", qui) : Promise.resolve({ data: [] as { id: string; full_name: string | null }[] }),
    lieu?.bureau_id ? supabase.from("architects").select("id, name, address, canton").eq("id", lieu.bureau_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const nomDe = (uid: string | null | undefined) => (uid ? (profils ?? []).find((p) => p.id === uid)?.full_name ?? null : null);
  const nature = natureLue(lieu?.nature);
  const personnes = membres ?? [];
  const bureau = bureauLu ? { id: bureauLu.id, nom: bureauLu.name, lieu: lieuDeLaFiche(bureauLu), canton: bureauLu.canton } : null;
  const marque = lieu?.ne_plus_contacter && lieu.ne_plus_contacter_le ? { depuis: longDate(lieu.ne_plus_contacter_le) ?? "", par: nomDe(lieu.ne_plus_contacter_par), raison: lieu.ne_plus_contacter_raison } : null;
  const ajoutePar = nomDe(lieu?.ajoute_par);
  const feminin = nature === "personne";
  const provenanceTel = provenanceDe(lieu?.phone_confidence, nature);
  // L'historique ne se montre que s'il dit plus que la marque en cours (au moins un retrait ou une raison changée).
  const historique = lignesJournal.some((l) => l.action !== "pose") ? phraseDuJournal(lignesJournal, nomDe) : null;
  const mailto = mailtoSur(architect.email);
  const tel = telSur(architect.phone);
  const ceci = nature === "personne" ? "cette personne" : nature === "bureau" ? "ce bureau" : "cette fiche";

  const website = siteSur(architect.website);
  /** « gardé par Marie le 4 décembre 2026 » pour une coordonnée gardée depuis « Trouvé, à vérifier ». */
  const parQuiGardee = (sorte: "email" | "telephone", valeur: string | null) => {
    const g = gardee(sorte, valeur);
    if (!g?.decide_le) return null;
    const nom = nomDe(g.decide_par);
    return `trouvé par la recherche, gardé${nom ? ` par ${nom}` : ""} le ${longDate(g.decide_le)}`;
  };
  const google = lienGoogle(architect.name, localityOf(architect.address));
  const sourceUrl = siteSur(architect.email_source_url);
  const provenance = provenanceDe(architect.email_confidence, nature);
  const projets = projects ?? [];
  // Les mises à l'enquête en cours (l'enquête, ou le délai d'une offre, n'est pas encore passé) d'abord, puis les autres.
  const aujourdhui = todayZurich();
  const enCours = projets.filter((p) => enqueteEnCours(p, aujourdhui));
  const autres = projets.filter((p) => !enqueteEnCours(p, aujourdhui));
  // L'adresse dit « echec » (la tâche n'a pas pu partir) : la phrase d'échec et le bouton se montrent toujours.
  const parQui = derniere?.[0]?.declenchee_par ?? null;
  // La dernière recherche, quelle qu'elle soit (une lecture gratuite du jour compte aussi) : la plus récente de la date posée sur
  // la fiche et de la dernière recherche aboutie du registre.
  const derniereLe = [architect.email_checked_at, derniere?.[0]?.cherche_le].filter((x): x is string => Boolean(x)).sort().at(-1) ?? null;
  // Un essai sans IA (v4.13) qui n'a pas marqué la fiche « cherchée » (l'IA n'est pas partie) : la fiche le dit, sans « Jamais cherché ».
  const essaiSansIA =
    !architect.email_checked_at && derniere?.[0]?.declenchee_par === "sans_ia" && derniere[0].cherche_le
      ? `Lu sans IA ${relativeDateTime(derniere[0].cherche_le)} : ${derniere[0].resultat === "rien" ? "rien trouvé" : "une partie trouvée"}`
      : null;
  const tache = pasDeRecherche === "echec" ? null : (taches?.[0] ?? null);
  const rechercheEnCours = tache?.id ?? null;
  // Le plafond réel, lu au chargement (pas dans l'adresse), seulement si la fiche a encore quelque chose à chercher : une
  // lecture légère de app_settings par la clé de service (fermée à l'équipe ; coordonnees_budget, elle, est une lecture
  // lourde). Il ne dit que « à 0 » ; un plafond épuisé se dit au moment de chercher (la base refuse, le bouton le dit).
  // La recherche complète part même quand l'e-mail et le téléphone sont connus : le plafond se lit pour toute fiche non marquée.
  const aChercher = !lieu?.ne_plus_contacter;
  const plafond = aChercher && !rechercheEnCours ? await plafondDuMois(createAdminClient()) : null;
  // Les derniers dossiers : la dernière recherche complète, et la dernière lecture gratuite plus récente qu'elle.
  const lu = (x: { rapport: unknown; cherche_le: string; cout_usd: number } | undefined) => {
    // Relu par les mêmes règles qu'à l'écriture, avec le nom de la fiche (les adresses essayées d'un ancien dossier sont revues).
    const dossier = x ? dossierLu(x.rapport, { nomDuBureau: architect.name }) : null;
    return x && dossier ? { dossier, le: x.cherche_le, coutUsd: Number(x.cout_usd) } : null;
  };
  const dossierComplet = lu(dossiersComplets?.[0]);
  const dernierGratuit = lu(dossiersGratuits?.[0]);
  // La lecture gratuite n'est montrée que si elle est plus récente que la recherche complète.
  const dossierGratuit = dernierGratuit && (!dossierComplet || dernierGratuit.le > dossierComplet.le) ? dernierGratuit : null;
  const pireComplet = coutAuPireComplet();
  const plafondAZero = plafond !== null && plafond <= 0;
  // Ce qui reste du plafond ce mois (une lecture légère de plus, seulement pour un bureau avec un plafond réglé) : c'est lui, pas
  // le plafond réglé, qui dit si une recherche complète peut partir.
  const reste = nature === "bureau" && plafond !== null && plafond > 0 ? await resteDuMois(createAdminClient(), plafond) : null;
  const plafondCourt = reste !== null && reste < pireComplet;
  const phrasePlafond = plafondCourt ? phrasePlafondComplet({ resteUsd: reste, plafondUsd: plafond ?? 0, reserveUsd: pireComplet }) : null;
  const complementManquant =
    nature !== "bureau" || plafond === null ? null : plafondAZero ? "le plafond du mois est à 0 $." : phrasePlafond;
  // Seul un administrateur règle le plafond : le lien « Régler le plafond » n'est montré qu'à lui (un membre arriverait sur un
  // formulaire grisé) ; les autres lisent « Un administrateur peut régler le plafond dans les Réglages. ».
  // Lu dès que le bouton de recherche est montré (une lecture légère du profil, par sa clé) : un refus au clic (« plafond
  // atteint » entre-temps) garde aussi le lien « Régler le plafond » pour un administrateur.
  const admin = !lieu?.ne_plus_contacter && !rechercheEnCours ? await isAdmin(supabase, (await requireUser()).user.id) : false;
  const reglerLePlafond = `/parametres?retour=${encodeURIComponent(`/architectes/${id}`)}#coordonnees`;
  // Les codes du plafond dans l'adresse ne servent plus : c'est le plafond réel qui parle.
  const raisonAffichee = pasDeRecherche && !PHRASES_PAS_DE_RECHERCHE[pasDeRecherche].reglages ? pasDeRecherche : null;
  const duRegistre = lieu?.source_nom === REGISTRE_SOURCE_NOM;
  const envois = sent ?? [];
  // Les chantiers se comptent sous « Ses chantiers » (la liste, et ceux pour vos métiers, nommés) ; ici, ce qu'ont donné les envois.
  const chiffres: { label: string; valeur: number }[] = [
    { label: "réponses", valeur: architect.replies ?? 0 },
    { label: "gagnés", valeur: architect.won ?? 0 },
  ];

  return (
    <>
      <EnTeteSousPage retour={{ ...retour, arriere: true }} titre="Architecte" />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre [overflow-wrap:anywhere]">{architect.name}</h1>
        <NatureDeLaFiche architectId={architect.id} nature={nature} personnes={personnes.length} />
        {nature === "personne" && <BureauDeLaPersonne personneId={architect.id} bureau={bureau} />}
        {architect.address && (
          <p className="mt-1.5 flex items-start gap-1.5 text-second text-encre-2">
            <MapPin aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
            <span className="min-w-0">{architect.address}</span>
          </p>
        )}
        {lieu?.origine === "main" && (
          <p className="mt-1.5 flex items-start gap-1.5 text-second text-encre-2">
            <UserPlus aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
            <span className="min-w-0">
              {feminin ? "Ajoutée" : "Ajouté"} {ajoutePar ? `par ${ajoutePar} ` : "à la main "}
              {lieu.ajoute_le ? `le ${longDate(lieu.ajoute_le)}` : ""}
            </span>
          </p>
        )}
        {lieu?.origine === "annuaire" && (
          <p className="mt-1.5 flex items-start gap-1.5 text-second text-encre-2">
            <Landmark aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
            <span className="min-w-0">
              {feminin ? "Ajoutée" : "Ajouté"} depuis le registre du commerce{lieu.source_lu_le ? ` le ${longDate(lieu.source_lu_le)}` : ""}
            </span>
          </p>
        )}
        {marque && <NePlusContacter architectId={architect.id} nom={architect.name} nature={nature} marque={marque} historique={historique} />}
        <CantonDuBureau architectId={architect.id} nom={architect.name} nature={nature} canton={lieu?.canton ?? null} source={lieu?.canton_source ?? null} />
      </div>

      <div className="flex flex-col gap-3 px-3 pt-4">
        {/* Juste après un ajout : la recherche des coordonnées tourne, ou la fiche dit pourquoi elle n'est pas partie. */}
        {!marque && tache && <RechercheEnCours key={tache.id} jobId={tache.id} creeeLe={tache.created_at} architectId={architect.id} hasEmail={Boolean(architect.email)} />}
        {!rechercheEnCours && raisonAffichee && raisonAffichee !== "deja-connues" && (raisonAffichee === "echec" || !architect.email_checked_at) && (
          <Avis ton="attention" annonce={false}>
            {PHRASES_PAS_DE_RECHERCHE[raisonAffichee].phrase}
          </Avis>
        )}
        {/* Le plafond est à 0 $ (lu au chargement) : le geste principal est de le régler ; la recherche passe au second plan. */}
        {!marque && !rechercheEnCours && plafondAZero && (
          <div className="flex flex-col gap-2.5">
            <Avis ton="attention" annonce={false}>
              {phrasePlafondAZero(admin)}
            </Avis>
            {admin && (
              <BoutonLien href={reglerLePlafond} large className="sm:w-auto sm:self-start">
                Régler le plafond
              </BoutonLien>
            )}
          </div>
        )}
        <Carte titre={`Ce qu'on sait de ${ceci}`}>
          {architect.email ? (
            <Ligne
              // Marquée « ne plus contacter » : l'adresse se lit, mais ne s'ouvre plus d'un appui.
              // Un lien seulement pour une adresse simple (rien après elle : pas de copie ni d'objet préremplis).
              href={marque || !mailto ? undefined : mailto}
              pastille={<Mail />}
              titre={architect.email}
              // Gardée par un membre : la mention se lit en entier (qui, quand).
              sousTitreEntier={Boolean(parQuiGardee("email", architect.email))}
              sousTitre={marque ? "E-mail : ne plus contacter" : parQuiGardee("email", architect.email) ? `E-mail ${parQuiGardee("email", architect.email)}` : provenance ? `E-mail ${provenance}` : "E-mail"}
            />
          ) : (
            <Ligne
              pastille={<Mail />}
              titre="E-mail pas connu"
              sousTitreEntier
              sousTitre={architect.email_checked_at ? phraseDerniereRecherche(relativeDateTime(architect.email_checked_at), parQui) : (essaiSansIA ?? "Jamais cherché")}
            />
          )}
          {architect.phone && (
            <Ligne
              href={marque || !tel ? undefined : tel}
              pastille={<Phone />}
              titre={architect.phone}
              sousTitreEntier={Boolean(parQuiGardee("telephone", architect.phone))}
              sousTitre={marque ? "Téléphone : ne plus contacter" : parQuiGardee("telephone", architect.phone) ? `Téléphone ${parQuiGardee("telephone", architect.phone)}` : provenanceTel ? `Téléphone ${provenanceTel}` : "Téléphone"}
            />
          )}
          {website && (
            <Ligne
              pastille={<Globe />}
              // Le site s'ouvre à côté : l'application reste ouverte derrière.
              titre={
                <a href={website} target="_blank" rel="noreferrer" className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-3 focus-visible:outline-focus">
                  {domaine(website)}
                </a>
              }
              sousTitre="Site web"
            />
          )}
          {architect.email && sourceUrl && (
            <a href={sourceUrl} target="_blank" rel="noreferrer" className="flex min-h-12 items-center px-[18px] text-courant font-bold text-action-texte hover:underline">
              Voir la page d&apos;où vient l&apos;e-mail
            </a>
          )}
          {nature !== "bureau" && (
            <p className="border-t border-filet px-[18px] py-3 text-second text-encre-2">
              {nature === "personne" ? "Ce n'est pas un bureau" : "Cette fiche n'est pas classée comme un bureau"} : seules ses coordonnées professionnelles sont cherchées (ni site
              du bureau, ni registre du commerce).
            </p>
          )}
          {nature === "bureau" && (dossierComplet || dossierGratuit) && (
            <CeQuOnSait complet={dossierComplet} gratuit={dossierGratuit} masquerPersonnes={Boolean(marque)} complementManquant={complementManquant} />
          )}
          {!marque && !rechercheEnCours && plafondCourt && (
            <div className="space-y-2 border-t border-filet px-[18px] py-3">
              <p className="text-second text-encre-2">
                {phrasePlafond ? phrasePlafond.charAt(0).toUpperCase() + phrasePlafond.slice(1) : null} Seule la lecture gratuite du site et du registre se fera.
              </p>
              {admin ? (
                <BoutonLien href={reglerLePlafond} variante="secondaire" taille="compacte">
                  Régler le plafond
                </BoutonLien>
              ) : (
                <p className="text-second text-encre-2">{PHRASE_ADMINISTRATEUR}</p>
              )}
            </div>
          )}
          <div className="flex flex-col gap-2.5 border-t border-filet px-[18px] pt-3 pb-2 sm:flex-row sm:flex-wrap sm:items-start">
            {/* Marquée : ses coordonnées ne se cherchent plus. Le seul bouton de recherche : « Tout chercher » (v4.13). */}
            {!marque && !rechercheEnCours && <FindButton architectId={architect.id} hasEmail={Boolean(architect.email)} secondaire={plafondAZero} ceci={ceci} dejaCherche={Boolean(dossierComplet)} completRecente={rechercheCompleteRecente(dossierComplet?.le)} reserve={reserveAffichee(pireComplet)} pasUnBureau={nature !== "bureau"} plafond={plafondAZero ? "zero" : plafondCourt ? "court" : "ok"} reglerLePlafond={admin ? reglerLePlafond : null} />}
            <ContactForm architectId={architect.id} nom={architect.name} email={architect.email} website={architect.website} phone={architect.phone} address={architect.address} />
            {/* Chercher soi-même : une recherche Google ouverte dans votre navigateur (l'application n'interroge pas Google). */}
            {!marque && (
              <a href={google} target="_blank" rel="noreferrer" className={boutonClass({ variante: "secondaire", taille: "compacte" })}>
                <ExternalLink aria-hidden />
                Voir sur Google
              </a>
            )}
          </div>
          {architect.email && derniereLe && (
            <p className="px-[18px] pb-2 text-second text-encre-2">{phraseDerniereRecherche(relativeDateTime(derniereLe), parQui, "Dernière recherche de l’e-mail")}.</p>
          )}
        </Carte>

        {!marque && propositions.length > 0 && (
          <Carte titre="Trouvé, à vérifier" compteur={propositions.length}>
            <Propositions propositions={propositions.map(({ id: pid, sorte, valeur, source_url, raison }) => ({ id: pid, sorte, valeur, source_url, raison }))} />
          </Carte>
        )}

        {nature === "bureau" && (
          <Carte titre="Personnes de ce bureau" compteur={personnes.length || undefined}>
            {personnes.map((p) => (
              <Ligne
                key={p.id}
                href={withOrigin(`/architectes/${p.id}`, "architecte", id)}
                pastille={<UserRound />}
                titre={p.name}
                sousTitre={p.ne_plus_contacter ? "Ne plus contacter" : [p.email ? "e-mail connu" : null, p.phone ? "téléphone connu" : null].filter(Boolean).join(", ") || "Coordonnées pas connues"}
                fleche
              />
            ))}
            {personnes.length === 0 && <p className="px-[18px] pb-1 text-second text-encre-2">Aucune personne rattachée pour l&apos;instant.</p>}
            <div className="px-[18px] pt-2 pb-2">
              <BoutonLien href={`/architectes/ajouter?bureau=${architect.id}${lieu?.canton ? `&canton=${lieu.canton}` : ""}`} variante="secondaire" taille="compacte" icone={UserPlus}>
                Ajouter une personne à ce bureau
              </BoutonLien>
            </div>
          </Carte>
        )}

        {/* Lot « devis reçus » : c'est souvent l'architecte qui remet le devis d'un concurrent (administrateurs seulement). */}
        {(await estAdministrateur()) && <CarteDevisAComparerDeLArchitecte architecteId={architect.id} />}

        <Carte titre="Ce qu'ont donné les envois">
          <dl className="grid grid-cols-2 gap-2 px-3.5 pb-2">
            {chiffres.map((c) => (
              // Le chiffre en gros au-dessus de son libellé ; dans le code, le libellé d'abord (ordre d'une liste de définitions).
              // justify-end : en colonne inversée, le chiffre reste en haut de chaque tuile, même quand un libellé tient sur deux lignes.
              <div key={c.label} className="flex flex-col-reverse justify-end rounded-tuile bg-carte-2 px-3 py-2.5">
                <dt className="text-second text-encre-2">{c.label}</dt>
                <dd className="text-titre-carte font-bold">{formatCount(c.valeur)}</dd>
              </div>
            ))}
          </dl>
        </Carte>

        {projets.length === 0 ? (
          // Aucun chantier relié : une seule carte, qui dit pourquoi (pour Vaud et Genève, les avis ne nomment pas l'architecte).
          <Carte titre="Mises à l'enquête">
            <p className="px-[18px] pb-3 text-second text-encre-2">{phraseSansChantier(lieu?.canton ?? null, ceci)}</p>
          </Carte>
        ) : (
          <>
            {/* Le total se dit à part : chaque carte a son propre compteur, qui dit le même nombre que sa liste. */}
            {phraseChantiersArchitecte(nbProjets ?? projets.length, architect.relevant_90d ?? 0) && (
              <p className="px-2 text-second text-encre-2">{phraseChantiersArchitecte(nbProjets ?? projets.length, architect.relevant_90d ?? 0)}</p>
            )}
            <Carte titre="Mises à l'enquête en cours" compteur={enCours.length || undefined}>
              {enCours.length === 0 ? (
                <p className="px-[18px] pb-3 text-second text-encre-2">{phraseSansEnqueteEnCours(true)}</p>
              ) : (
                enCours.map((p) => <LigneChantier key={p.id} p={p} depuis={id} enCours />)
              )}
            </Carte>
            {autres.length > 0 && (
              <Carte titre={enCours.length > 0 ? "Ses autres chantiers" : "Ses chantiers"} compteur={Math.max(autres.length, (nbProjets ?? projets.length) - enCours.length)}>
                {autres.map((p) => (
                  <LigneChantier key={p.id} p={p} depuis={id} />
                ))}
                {(nbProjets ?? 0) > projets.length && <p className="px-[18px] pt-1 pb-2 text-second text-encre-2">Les {PROJECT_LIMIT} plus récents.</p>}
              </Carte>
            )}
          </>
        )}

        <Carte titre="Lettres et offres envoyées" compteur={nbEnvois || undefined}>
          {envois.length === 0 ? (
            <EtatVide icone={Send} titre={`Rien d'envoyé à ${ceci}`}>
              Les lettres et les offres envoyées pour ses chantiers apparaîtront ici.
            </EtatVide>
          ) : (
            envois.map((d) => {
              const outcome = OUTCOMES.find((o) => o.code === (d.outcome ?? "en_attente"));
              const entreprise = marks.get(d.company_id)?.short ?? d.companies?.name;
              return (
                <Ligne
                  key={d.id}
                  href={withOrigin(lienDeLaLettre(d), "architecte", id)}
                  pastille={d.kind === "offre" ? <FileText /> : <Send />}
                  titre={displayHeading(d.projects, { fallback: "Chantier" })}
                  // L'adresse à laquelle elle est partie : l'e-mail du bureau a pu changer depuis.
                  sousTitre={ligneEnvoi(d.kind === "offre" ? "offre" : "lettre", entreprise, d.sent_at ? shortDate(d.sent_at) : null, d.recipient_email)}
                  sousTitreEntier
                  etat={outcome ? <Pastille ton={TON_RESULTAT[outcome.code]}>{outcome.label}</Pastille> : undefined}
                />
              );
            })
          )}
        </Carte>

        {duRegistre && (
          <Carte titre="Registre du commerce">
            <div className="space-y-1.5 px-[18px] pb-3">
              {lieu?.source_id && <p className="text-courant">Numéro IDE : {uidLisible(lieu.source_id)}</p>}
              <p className="text-second text-encre-2">
                {REGISTRE_MENTION.replace(/\.$/, "")} (
                <a href={REGISTRE_LIEN} target="_blank" rel="noreferrer" className="font-semibold text-action-texte underline">
                  opendata.swiss
                </a>
                ).
              </p>
            </div>
          </Carte>
        )}

        <Carte titre="Notes de l'équipe">
          <NotesForm architectId={architect.id} notes={architect.notes} />
        </Carte>

        {!marque && (
          <Carte titre="Ne plus contacter">
            <NePlusContacter architectId={architect.id} nom={architect.name} nature={nature} marque={null} historique={historique} />
          </Carte>
        )}
      </div>
    </>
  );
}

type Chantier = { id: string; title: string | null; description: string | null; nature: string | null; commune: string | null; canton: string | null; published_on: string | null; inquiry_end: string | null; offer_deadline: string | null; project_analyses: { summary: string | null }[] | { summary: string | null } | null };

/** Un chantier de la fiche ; en cours : jusqu'à quand l'enquête (ou le délai de l'offre) court. */
function LigneChantier({ p, depuis, enCours = false }: { p: Chantier; depuis: string; enCours?: boolean }) {
  const fin = p.inquiry_end ?? p.offer_deadline;
  return (
    <Ligne
      // Le retour de la page du chantier ramène à cette fiche, pas à la liste.
      href={withOrigin(`/chantiers/${p.id}`, "architecte", depuis)}
      pastille={p.canton ?? <FileText />}
      titre={displayHeading(p)}
      titreSurDeuxLignes
      // En cours : la date de fin se lit en entier (retour à la ligne plutôt que points de suspension).
      sousTitreEntier={enCours}
      sousTitre={[p.commune, enCours && fin ? `${p.inquiry_end ? "enquête" : "offre"} jusqu'au ${shortDate(fin)}` : p.published_on && `publié le ${shortDate(p.published_on)}`].filter(Boolean).join(", ")}
      fleche
    />
  );
}

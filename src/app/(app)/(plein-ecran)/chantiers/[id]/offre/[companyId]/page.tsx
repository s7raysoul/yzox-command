import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ecartJours } from "@/chantiers/aujourdhui";
import { communePropre } from "@/chantiers/chantiers";
import { nomCourt } from "@/companies/nom-court";
import type { FileReport } from "@/dossiers/files";
import type { DossierExtraction } from "@/dossiers/schema";
import type { EstimatePosition } from "@/estimates/positions";
import { requireUser } from "@/lib/auth";
import { todayZurich } from "@/lib/format";
import { lireDebutDeLEnvoi } from "@/offers/debut-envoi";
import { displayHeading } from "@/lib/sentence-case";
import { UUID_RE } from "@/lib/validation";
import { mailSettingsSummary } from "@/mail/send";
import type { OfferContent } from "@/offers/draft";
import { outgoingEmail } from "@/offers/emails";
import { etatEnvoi } from "@/offers/texte-envoi";
import { empreinteLettre } from "@/offers/empreinte";
import { seriesDeLOffre, type SerieLue } from "@/offres/series-offre";
import { lienDeMessagerieLettre } from "@/app/(app)/_lettres/actions";
import { lireLettresEtOffres } from "@/lettres/lecture";
import { deNom } from "@/lettres/mots";
import { nomRetour, retourSur } from "@/lettres/retour";
import { postesVus, resumeBordereau } from "@/offres/bordereau";
import { ligneAPreparerPossible } from "@/offres/ligne-a-preparer";
import { echecDuChiffrage, etatDuChiffrage, lireDelaiDuChiffrage, texteDuChiffrage } from "@/estimates/reservation";
import { DossierFiche } from "@/app/(app)/_offre/dossier-fiche";
import { manquesDuSoumissionnaire } from "@/offers/bidder";
import { notesEncoreVraies } from "@/lettres/passages";
import { DossierUpload } from "@/app/(app)/_offre/dossier-upload";
import { EstimateTable, type EstimateRow } from "@/app/(app)/_bordereau/estimate-table";
import { EstimateUpload } from "@/app/(app)/_bordereau/estimate-upload";
import type { AttestationVue } from "@/app/(app)/_offre/attestations";
import { etatAttestation } from "@/offres/bordereau";
import { lireTrou, passagesDeLOffre, type Trou } from "@/offers/holes";
import { EcranOffre, type DonneesOffre } from "./ecran-offre";
import { resultatAEffacer } from "@/app/(app)/_offre/resultat";
import { lireRelanceProposee } from "../../relance-lecture";
import { ecartePourLEntreprise } from "@/lettres/relance-ecartee";

// « L'offre » (lot 4, captures 22 à 27 de la maquette validée ; décisions du patron du 16.11.2026) : au même endroit et avec la
// même allure que « La lettre », pour une offre d'appel d'offres. D'abord le délai et ce qui reste (la ligne « offres à
// préparer » de lettres_et_offres : les mêmes nombres que l'accueil) ; puis le dossier (dépôt et lecture tels qu'ils existent),
// le bordereau à chiffrer (l'aide au chiffrage existante : un prix changé ici ne vaut que pour cette offre, jamais pour la
// bibliothèque de prix), les pièces (attestations de l'entreprise, références), la lettre d'accompagnement et les questions
// (repliées) ; en bas, « Offre déposée », puis le résultat et la relance (lot 8). Tous les textes de l'offre, ses pièces et
// l'adresse de l'adjudicateur se corrigent sur place : plus de lien vers l'ancien éditeur.

type Params = { params: Promise<{ id: string; companyId: string }>; searchParams: Promise<{ depuis?: string | string[]; retour?: string | string[] }> };

const lire = cache(async (id: string, companyId: string) => {
  if (!UUID_RE.test(id) || !UUID_RE.test(companyId)) return null;
  const { supabase } = await requireUser();
  const [{ data: project }, { data: company }, { data: draft }] = await Promise.all([
    supabase.from("projects").select("*").eq("id", id).maybeSingle(),
    supabase.from("companies").select("*").eq("id", companyId).maybeSingle(),
    supabase.from("offer_drafts").select("*").eq("project_id", id).eq("company_id", companyId).maybeSingle(),
  ]);
  return project && company ? { supabase, project, company, draft } : null;
});

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id, companyId } = await params;
  const lu = await lire(id, companyId);
  if (!lu) return { title: "Page introuvable" };
  return { title: `Offre ${deNom(nomCourt({ name: lu.company.name, short_name: lu.company.short_name }))}` };
}

/** « mardi 15 décembre à 12 h » (heure de Zurich) ; sans heure à minuit. */
function remiseEnClair(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  const jour = new Intl.DateTimeFormat("fr-CH", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Zurich" }).format(d).replace(/ 1 /, " 1er ");
  const [h, m] = new Intl.DateTimeFormat("fr-CH", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/Zurich" }).format(d).split(":").map(Number);
  if (h === 0 && m === 0) return jour;
  return `${jour} à ${h} h${m ? ` ${String(m).padStart(2, "0")}` : ""}`;
}

function lireContenu(json: unknown): OfferContent {
  const c = (json && typeof json === "object" && !Array.isArray(json) ? json : {}) as Partial<Record<keyof OfferContent, unknown>>;
  const texte = (v: unknown) => (typeof v === "string" ? v : "");
  const liste = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return {
    email_subject: texte(c.email_subject),
    email_body: texte(c.email_body),
    cover_letter: texte(c.cover_letter),
    approach: texte(c.approach),
    references_intro: texte(c.references_intro),
    documents_checklist: Array.isArray(c.documents_checklist) ? (c.documents_checklist as OfferContent["documents_checklist"]) : [],
    questions: liste(c.questions),
    follow_up: texte(c.follow_up),
    internal_notes: liste(c.internal_notes),
    missing_info: liste(c.missing_info),
  };
}

export default async function OffrePage({ params, searchParams }: Params) {
  const [{ id, companyId }, recherche] = await Promise.all([params, searchParams]);
  const depuis = (Array.isArray(recherche.depuis) ? recherche.depuis[0] : recherche.depuis) ?? null;
  const lu = await lire(id, companyId);
  if (!lu) notFound();
  const { supabase, project, company, draft } = lu;
  // Une lettre de prise de contact a son propre écran (« La lettre ») : celui-ci n'est que pour les appels d'offres.
  if (project.kind !== "appel_offres") notFound();

  const today = todayZurich();
  const court = nomCourt({ name: company.name, short_name: company.short_name });
  const remiseJour = project.offer_deadline ? todayZurich(new Date(project.offer_deadline)) : null;
  // La ligne « offres à préparer » n'existe que pour une offre ni écartée ni déposée, avant la remise (ligneAPreparerPossible,
  // la règle de la base) : sinon, la lecture lourde de toutes les lettres de l'entreprise ne se fait pas (rien à y trouver).
  const lireLaLigne = ligneAPreparerPossible(draft, project.offer_deadline, company.is_active);
  const [lignes, { data: dossier }, { data: estimations }, attestationsLues, { data: references }, reglage, { data: series }, { data: choix }, delaiLu] = await Promise.all([
    lireLaLigne ? lireLettresEtOffres(supabase, [companyId]) : null,
    supabase.from("tender_dossiers").select("*").eq("project_id", id).maybeSingle(),
    supabase.from("estimates").select("*").eq("project_id", id).eq("company_id", companyId).order("updated_at", { ascending: false }).limit(1),
    supabase.rpc("attestations_de", { p_entreprise: companyId, ...(remiseJour ? { p_date: remiseJour } : {}) }),
    supabase.from("company_references").select("id, objet, maitre_ouvrage, lieu, annee, volume").eq("company_id", companyId).order("ordre").order("annee", { ascending: false }).limit(20),
    draft ? mailSettingsSummary(company.id) : null,
    // Les séries de prix gardées (dossier_series), pour « Choisir la série » : lecture de l'équipe (RLS).
    // « * » : la colonne company_id (20261117340000) n'est pas encore dans toutes les bases ; sans elle, toutes les séries.
    supabase.from("dossier_series").select("*").eq("project_id", id).order("deposee_le", { ascending: false }),
    // La série choisie par CETTE entreprise (migration 20261116250000 : un choix par chantier et par entreprise).
    supabase.from("dossier_series_choix").select("serie_id, choisie_le").eq("project_id", id).eq("company_id", companyId).maybeSingle(),
    // Le délai après lequel un chiffrage « en cours » est tenu pour bloqué : celui de la base (chiffrage_delai).
    lireDelaiDuChiffrage(supabase),
  ]);
  // Jamais nul : sans délai, un chiffrage bloqué serait dit « en cours » pour toujours. Lecture manquée : 15 minutes, la valeur
  // de la base (chiffrage_delai, migration 20261116220000).
  const delaiDuChiffrage = delaiLu ?? 15 * 60_000;
  // Les passages à compléter de la lettre d'accompagnement (G9), lus par la base (draft_holes), tant que l'offre est ouverte.
  const ouverte = draft && (draft.status === "brouillon" || draft.status === "pret") && !draft.depose_le;
  const { data: trousLus } = ouverte ? await supabase.rpc("draft_holes", { p_draft: draft.id }) : { data: null };
  const trous = (trousLus ?? []).flatMap((row): Trou[] => {
    const t = lireTrou(row);
    return t && t.champ === "cover_letter" ? [t] : [];
  });
  const ligne = lignes?.find((l) => l.famille === "offres_a_preparer" && l.project_id === id) ?? null;
  const estimation = estimations?.[0] ?? null;
  const postes = estimation?.status === "done" ? postesVus((estimation.positions ?? []) as unknown as EstimatePosition[]) : [];
  const contenu = draft ? lireContenu(draft.content) : null;
  const questions = draft && contenu ? outgoingEmail("offre", contenu, project, company) : null;
  // Le serveur n'envoie qu'à recipient_email (jamais à l'adresse de l'avis) : l'écran ne propose rien d'autre.
  const destinataire = draft?.recipient_email?.trim() || null;
  // Les questions, avec l'avis de la base (lienDeMessagerieLettre : draftSendBlocker, crochets) ; rien pendant un envoi en
  // cours ou non confirmé (elles pourraient partir deux fois).
  const suspensQuestions = draft ? etatEnvoi(draft) : null;
  const lienQuestions =
    draft && questions && destinataire && !suspensQuestions && (contenu?.questions.length ?? 0) > 0 && !(draft.status === "envoye" && !suspensQuestions)
      ? await lienDeMessagerieLettre(draft.id)
      : null;
  // La relance proposée d'une offre partie par e-mail (lot 8, point 2) : la même lecture que la lettre ; rien pendant un envoi
  // en cours ou non confirmé de l'offre elle-même.
  const relanceLue =
    // Une offre gagnée ou perdue ne se relance plus (la relance reste « à valider » dans la base : l'écran ne la propose pas).
    draft && draft.status === "envoye" && draft.outcome !== "gagne" && draft.outcome !== "perdu" && !suspensQuestions && draft.channel !== "courrier" && draft.sent_via !== "courrier" && draft.sent_via !== "telephone"
      ? await lireRelanceProposee(draft.id, reglage ? { de: reglage.smtp_user ?? null } : null)
      : { relance: null, suspens: null };
  // Un chantier écarté pour l'entreprise ne se relance plus (la base le refuse, 20261117460000) : une relance proposée avant
  // cette règle n'est pas proposée ; un envoi pas confirmé reste dit (« Oui, elle est partie » ne relance rien).
  if (relanceLue.relance && (await ecartePourLEntreprise(supabase, id, companyId))) relanceLue.relance = null;
  const lignesTableau: EstimateRow[] = postes.map((p) => ({
    cle: p.cle,
    row: p.row,
    position: p.position,
    designation: p.designation,
    context: null,
    quantity: p.quantity,
    unit: p.unit,
    itemLabel: p.itemLabel,
    unitPrice: p.unitPrice,
    total: p.total,
    confidence: p.confidence,
    note: null,
    edited: p.edited,
  }));
  const [{ count: prixBibliotheque }, { data: demandeesLues }] = await Promise.all([
    supabase.from("price_items").select("id", { count: "exact", head: true }).eq("company_id", companyId),
    // Les attestations demandées dans chaque offre (la base) : « N sur M » ne compte qu'elles ; les autres documents à part.
    supabase.rpc("attestations_demandees"),
  ]);
  const demandees = new Set(((demandeesLues ?? []) as { sorte: string }[]).map((x) => x.sorte));

  const donnees: DonneesOffre = {
    projectId: id,
    companyId,
    lieu: communePropre(project.commune) || displayHeading(project, { fallback: "Chantier" }),
    objet: displayHeading(project, { fallback: "Appel d'offres", max: 140 }),
    entreprise: { nom: company.legal_name ?? company.name, court },
    // Ouverte depuis une liste : la flèche y ramène (N19) ; sinon, le chantier.
    retour: retourSur(recherche.retour)
      ? { href: retourSur(recherche.retour)!, label: nomRetour(retourSur(recherche.retour)!) }
      : { href: `/chantiers/${id}${depuis ? `?depuis=${encodeURIComponent(depuis)}` : ""}`, label: "le chantier" },
    draftId: draft?.id ?? null,
    // L'empreinte des textes affichés : « Corriger le texte » la compare à l'état relu à l'ouverture (jamais d'écrasement).
    empreinte: draft ? empreinteLettre(draft) : null,
    statut: draft?.status ?? null,
    remise: remiseEnClair(project.offer_deadline),
    // Le délai de remise passé (G8) : depuis combien de jours, compté au jour de Zurich (le jour même, l'écran dit encore
    // « Remise le … à 11 h ») ; null s'il ne l'est pas, ou inconnu.
    delaiPasseDepuis: remiseJour && remiseJour < today ? Math.max(1, ecartJours(remiseJour, today) ?? 1) : null,
    // Les nombres de la ligne « offres à préparer » (lettres_et_offres) : jamais recalculés ici.
    reste: ligne ? { prix: ligne.prix_sans_valeur ?? 0, pieces: ligne.pieces_manquantes ?? 0, piecesCodes: ligne.pieces ?? [] } : null,
    // L'état du bordereau et sa raison en clair, de la même lecture (lettres_et_offres) ; jamais recalculés ici.
    bordereauEtat: ligne?.bordereau ?? null,
    bordereauRaison: ligne?.bordereau_raison ?? null,
    depot: draft?.depose_le ? { le: draft.depose_le, par: draft.depose_par } : null,
    relance: relanceLue.relance,
    relanceSuspens: relanceLue.suspens,
    // Le résultat se note une fois l'offre déposée (ou partie) ; « en attente » ne compte pas comme un résultat.
    // Vu au navigateur (lot 8) : des questions parties ne sont pas l'offre remise ; avant le délai de remise, une offre non
    // déposée n'a pas encore de résultat à noter (sauf s'il est déjà noté).
    // Gagnée : le début des travaux (lireDebutDeLEnvoi : une offre partie ou déposée, porteLeDebutDesTravaux).
    debut: draft && draft.outcome === "gagne" ? await lireDebutDeLEnvoi(supabase, draft.id, today).catch(() => null) : null,
    resultat:
      draft &&
      !draft.group_member &&
      (draft.depose_le ||
        resultatAEffacer(draft.outcome) ||
        (draft.status === "envoye" && (!remiseJour || remiseJour < today)))
        ? // Le résultat tel qu'il est noté (« réponse », « visite », « devis » de l'ancien suivi compris) : il s'efface avant
          // d'« Annuler le dépôt » (la base refuse le retrait tant qu'un résultat est noté).
          { outcome: draft.outcome, montant: draft.outcome_amount, note: draft.outcome_note }
        : null,
    dossier: dossier ? { statut: dossier.status, maj: dossier.updated_at, erreur: dossier.error } : null,
    bordereau: estimation
      ? {
          id: estimation.id,
          statut: estimation.status,
          fichier: estimation.file_name,
          erreur: estimation.error,
          tronque: estimation.truncated,
          resume: resumeBordereau(postes, estimation.total),
          lu: estimation.updated_at,
          etat: etatDuChiffrage(estimation, delaiDuChiffrage),
          texte: texteDuChiffrage(estimation, delaiDuChiffrage),
          // Un échec : une relance peut-elle réussir ? Sinon, ce qu'il faut faire à la place (echecDuChiffrage du développeur).
          echec: echecDuChiffrage(estimation),
          // La date du téléchargement du bordereau rempli (bordereau_telecharge, 20261117310000 : notée par la route quand le
          // fichier part, remise à nul par une nouvelle lecture du chiffrage) ; nulle, la ligne « Bordereau téléchargé le … » reste cachée.
          telechargeLe: estimation.bordereau_telecharge_le ?? null,
        }
      : null,
    // Les séries du dossier et celles ajoutées depuis l'offre de cette entreprise seulement (seriesPour, la règle de la base).
    series: seriesDeLOffre((series ?? []) as unknown as SerieLue[], companyId, choix?.serie_id, estimation?.serie_id),
    // N sur M de la base : M les attestations demandées, N celles qui ne manquent pas (pieces_manquantes de lettres_et_offres ;
    // une offre déposée n'a plus de ligne : on compte alors les mêmes états, sur les mêmes lignes).
    piecesDemandees: demandees.size,
    piecesManquantes: ligne ? (ligne.pieces_manquantes ?? 0) : null,
    sortesDemandees: [...demandees],
    attestations: ((attestationsLues.data ?? []) as { sorte: string; libelle: string; etat: string; document_id: string | null; fichier: string | null; valable_jusquau: string | null }[]).map(
      (a): AttestationVue => ({ sorte: a.sorte, libelle: a.libelle, etat: etatAttestation(a.etat), documentId: a.document_id, fichier: a.fichier, valableJusquau: a.valable_jusquau }),
    ),
    references: (references ?? []).map((r) => ({ id: r.id, objet: r.objet, detail: [r.maitre_ouvrage, r.lieu, r.annee, r.volume].filter(Boolean).join(" · ") })),
    lettre: contenu?.cover_letter ?? "",
    // Tous les textes de l'offre et leurs passages à compléter, comptés comme la base (passagesDeLOffre du développeur) :
    // la lettre, la méthodologie, les références, les pièces à joindre et les questions (étape 14).
    textes: {
      approach: contenu?.approach ?? "",
      references_intro: contenu?.references_intro ?? "",
      pieces: (contenu?.documents_checklist ?? []).map((x) => x.item).filter((x): x is string => typeof x === "string"),
    },
    piecesDetail: contenu?.documents_checklist ?? [],
    destinataire,
    passages: draft ? passagesDeLOffre(draft.content) : { total: 0, parChamp: {} },
    trous,
    // Les notes de l'analyse encore vraies (« À vérifier », comme la lettre) : jamais dans le Word ni dans l'e-mail.
    aVerifier: contenu
      ? notesEncoreVraies([...contenu.internal_notes, ...contenu.missing_info].filter((n) => n.trim()), {
          textes: [contenu.cover_letter, contenu.approach, contenu.references_intro, ...contenu.questions, ...(contenu.documents_checklist ?? []).map((x) => x.item ?? "")],
          carte: {
            telephone: company.phone,
            email: company.email,
            signataire: company.signatory_name,
            fonction: company.signatory_role,
            localite: company.base_locality,
            adresse: company.address,
            raisonSociale: company.legal_name,
          },
          partie: Boolean(draft?.depose_le),
          destinataire: { email: destinataire },
        })
      : [],
    // Ce que le Word laisserait « [à compléter] » dans les renseignements du soumissionnaire (l'ancien tableau), en mots.
    soumissionnaire: manquesDuSoumissionnaire(company),
    valeursFiche: { signatory_name: company.signatory_name, phone: company.phone, email: company.email, base_locality: company.base_locality },
    connu: { localite: company.base_locality, telephone: company.phone, email: company.email, signataire: company.signatory_name, fonction: company.signatory_role },
    questions: contenu?.questions ?? [],
    questionsParties: draft?.status === "envoye" && !etatEnvoi(draft) ? (draft.sent_at ?? null) : null,
    questionsSuspens: suspensQuestions,
    questionsSansAdresse: Boolean(draft && !destinataire && (contenu?.questions.length ?? 0) > 0 && draft.status !== "envoye"),
    questionsRefus: lienQuestions && "error" in lienQuestions ? lienQuestions.error : null,
    questionsEnvoi:
      destinataire && lienQuestions && "href" in lienQuestions
        ? reglage
          ? { direct: true, de: reglage.smtp_user ?? null, mailto: null, copyText: null, a: destinataire }
          : { direct: false, de: null, mailto: lienQuestions.href, copyText: lienQuestions.copyText, a: destinataire }
        : null,
    wordHref: draft ? `/api/offres/${draft.id}/docx` : null,
    prixBibliotheque: prixBibliotheque ?? 0,
    today,
  };

  // Les morceaux rendus par l'écran (dépôts, tableau, dossier lu) portent une clé : React signalait en développement une clé
  // manquante dans CarteBordereau (« passed a child from OffrePage », relecture finale du lot 4).
  return (
    <EcranOffre
      donnees={donnees}
      dossierLu={
        dossier?.status === "done" && dossier.extraction ? (
          <DossierFiche key="dossier-lu" fiche={dossier.extraction as unknown as DossierExtraction} files={(dossier.files ?? []) as unknown as FileReport[]} today={today} />
        ) : null
      }
      deposerDossier={<DossierUpload key="depot-dossier" projectId={id} replace={Boolean(dossier)} />}
      deposerBordereau={<EstimateUpload key="depot-bordereau" projectId={id} companies={[{ id: company.id, name: company.name, priceCount: prixBibliotheque ?? 0 }]} selectedId={company.id} />}
      tableau={estimation?.status === "done" ? <EstimateTable key="tableau" estimateId={estimation.id} updatedAt={estimation.updated_at} total={estimation.total} rows={lignesTableau} gardeEnQuittant={{ compteRenduHref: `/chantiers/${id}/offre/${companyId}/bordereau-rempli` }} /> : null}
    />
  );
}

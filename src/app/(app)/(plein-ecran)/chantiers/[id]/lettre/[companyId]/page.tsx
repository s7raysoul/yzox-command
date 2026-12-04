import type { Metadata } from "next";
import { refusEnvoiNePlusContacter } from "@/architects/ne-plus-contacter";
import { notFound } from "next/navigation";
import { cache } from "react";
import { communePropre } from "@/chantiers/chantiers";
import { nomCourt } from "@/companies/nom-court";
import { joinFr } from "@/lib/libelles";
import { gardePourEntreprise } from "@/offers/create";
import { jamaisTouchee, type LettreLue } from "@/offers/reecriture";
import { letterDocument } from "@/contacts/letters";
import { apercuAvecCivilite } from "@/lettres/apercu-civilite";
import { dateDeLaLettre } from "@/offers/courrier-pdf";
import { dateDeDepart } from "@/offers/depart";
import { CHANTIER_ECARTE } from "@/offers/brouillon";
import { decisionPour, type LigneTri } from "@/triage/decisions-lues";
import { lienDeuxiemeLettre, nomDeLaLettre, suiteDesRelances } from "@/lettres/deuxieme-lettre";
import { lireRelancesDeLaLettre } from "@/lettres/deuxieme-lettre-lecture";
import { ecartePourLEntreprise } from "@/lettres/relance-ecartee";
import { requireUser } from "@/lib/auth";
import { longDate, todayZurich } from "@/lib/format";
import { displayHeading } from "@/lib/sentence-case";
import { UUID_RE } from "@/lib/validation";
import { mailSettingsSummary } from "@/mail/send";
import { canalDeLaLettre, gesteHorsEmail } from "@/offers/canal";
import type { OfferContent } from "@/offers/draft";
import { signatureBlock } from "@/offers/emails";
import { lireTrou, type Trou } from "@/offers/holes";
import { aideMemoireDe } from "@/offers/draft";
import { empreinteLettre } from "@/offers/empreinte";
import { coordonneesDansLeTexte, notesEncoreVraies, retirerSignatureDouble } from "@/lettres/passages";
import { lienDeMessagerieLettre, lireAppelDeRelanceLettre, lireReecritureDeLaLettre, relancerLettre } from "@/app/(app)/_lettres/actions";
import { etatRedactions } from "../../redactions";
import { ENVOI_EN_COURS, etatEnvoi } from "@/offers/texte-envoi";
import { CHAMPS_REPRIS, champCarteDuTrou, LIBELLES_CHAMP_LETTRE, lireTrace, TEXTE_EN_ATTENTE } from "@/offers/carte-lettres";
import { lireCarte } from "@/app/(app)/_carte/lecture";
import { deNom } from "@/lettres/mots";
import { nomRetour, retourSur } from "@/lettres/retour";
import { EcranLettre, type DonneesLettre } from "./ecran-lettre";
import { raisonBloquee } from "./bloquee";
import { lienDuDevisVivant } from "../../devis-vivant";
import { lireDebutDeLEnvoi } from "@/offers/debut-envoi";

// « La lettre » (lot 4, maquette validée par le patron le 16.11.2026, captures 05 à 07, 10, 11, 12, 20) : un seul écran,
// en plein écran sous le chantier, pour une lettre de prise de contact d'une entreprise. En haut, à qui et comment elle part ;
// dessous, la lettre telle qu'elle partira (le texte de l'e-mail, ou la lettre postale comme le PDF la met en page), avec ses
// « [à compléter] » à toucher sur place ; un seul bouton en bas, qui dit ce qui reste puis fait le geste. Rien ne change de
// ce qui part chez un tiers : l'écran lit les textes et appelle les actions existantes (fillHole, markDraftSent,
// sendDraftFromList, mettreLettreAuCourrier). Les offres d'appel d'offres gardent l'ancien éditeur (étape suivante).

type Params = { params: Promise<{ id: string; companyId: string }>; searchParams: Promise<{ depuis?: string | string[]; retour?: string | string[] }> };

/** Contenu d'une lettre, champs absents remplacés par du vide (comme l'ancien éditeur). */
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
  return { title: `Lettre ${deNom(nomCourt({ name: lu.company.name, short_name: lu.company.short_name }))}` };
}

/** Ce qui empêche la lettre de partir, dit en clair ; null si rien (ou s'il reste des passages à compléter : ils se disent à part). */

export default async function LettrePage({ params, searchParams }: Params) {
  const [{ id, companyId }, recherche] = await Promise.all([params, searchParams]);
  const depuis = (Array.isArray(recherche.depuis) ? recherche.depuis[0] : recherche.depuis) ?? null;
  const lu = await lire(id, companyId);
  if (!lu) notFound();
  const { supabase, project, company, draft } = lu;
  // Une offre d'appel d'offres garde l'ancien éditeur pour l'instant : cette adresse n'est faite que pour les lettres.
  if (project.kind === "appel_offres") notFound();

  const today = todayZurich();
  const court = nomCourt({ name: company.name, short_name: company.short_name });
  const lieu = communePropre(project.commune) || displayHeading(project, { fallback: "Chantier" });
  const suiteChantier = depuis ? `?depuis=${encodeURIComponent(depuis)}` : "";
  // Ouverte depuis une liste (« Lettres à relire ») : la flèche y ramène (étape 9, N19) ; sinon, le chantier.
  const cheminRetour = retourSur(recherche.retour);
  const retour = cheminRetour ? { href: cheminRetour, label: nomRetour(cheminRetour) } : { href: `/chantiers/${id}${suiteChantier}`, label: "le chantier" };
  // Cette page elle-même (plus d'ancien éditeur) : le repli de gesteHorsEmail, que l'écran ne montre pas.
  const ici = `/chantiers/${id}/lettre/${companyId}${suiteChantier}`;

  const base = {
    projectId: id,
    companyId,
    lieu,
    canton: project.canton,
    objet: displayHeading(project, { fallback: "Chantier", max: 140 }),
    finEnquete: project.inquiry_end ? longDate(project.inquiry_end) : null,
    entreprise: { nom: company.legal_name ?? company.name, court },
    retour,
  };

  if (!draft) {
    return <EcranLettre donnees={{ ...base, sorte: "absente" }} />;
  }

  const contenu = lireContenu(draft.content);
  const canal = canalDeLaLettre(draft);
  const ouverte = draft.status === "brouillon" || draft.status === "pret";
  const [trousLus, readinessLu, reglage, carteLue] = await Promise.all([
    ouverte ? supabase.rpc("draft_holes", { p_draft: draft.id }) : null,
    ouverte ? supabase.rpc("draft_readiness", { p_today: today, p_draft: draft.id }) : null,
    canal === "email" || canal === null ? mailSettingsSummary(company.id) : null,
    lireCarte(company.id),
  ]);
  const trous = (trousLus?.data ?? []).flatMap((row): Trou[] => {
    const t = lireTrou(row);
    return t ? [t] : [];
  });
  // Les passages qui viennent de l'entreprise (sa carte) : ils se remplissent par la carte, une fois pour toutes, pas un par un.
  const deCarte = trous.flatMap((t) => {
    const champ = champCarteDuTrou(t);
    return champ && CHAMPS_REPRIS.includes(champ) ? [{ ordre: t.ordre, champ, libelle: LIBELLES_CHAMP_LETTRE[champ] }] : [];
  });
  const readiness = readinessLu?.data?.[0];
  // holes_depart : ce qui retient le départ (pour un e-mail, l'objet et le texte de l'e-mail seulement) ; holes_lettre : les
  // passages de la lettre Word.
  const trousDepart = readiness?.holes_depart ?? 0;
  const trousLettre = readiness?.holes_lettre ?? null;
  // La lettre postale telle que le PDF la met en page (même découpe : en-tête, destinataire, lieu et date, objet, paragraphes,
  // signature) ; elle est lue, jamais réécrite.
  const communesDuChantier = project.commune ? [project.commune] : [];
  // Une lettre partie se montre à sa date d'envoi (vu au navigateur, étape 14 : « Postée le 5 novembre », datée du jour).
  // La date que porte la lettre partie : celle gardée au départ (depart_date_lettre, le jour de l'impression), sinon sent_at.
  const postale = letterDocument(company, { name: draft.recipient_name, address: draft.recipient_address }, contenu.cover_letter, null, draft.sent_at ? dateDeLaLettre({ posteeLe: dateDeDepart(draft) }, new Date()) : new Date());
  const enSuspens = etatEnvoi(draft);
  // « Ne plus contacter » : une lettre à l'architecte marqué du chantier (ou à une adresse marquée) ne propose ni « Appeler »,
  // ni « Ouvrir dans ma messagerie », ni le téléphone ; la raison est dite (l'envoi est aussi refusé par le serveur).
  const nePlusContacter = await refusEnvoiNePlusContacter(supabase, { projectId: project.id, kind: draft.kind, recipientKind: draft.recipient_kind, email: draft.recipient_email });
  const destinataireEmail = draft.recipient_email?.trim() || null;
  const tel = canal === "telephone" && !nePlusContacter ? gesteHorsEmail(draft, ici) : null;
  const parEmail = canal === "email" || canal === null;
  const envoiDirect = parEmail && reglage && destinataireEmail ? { de: reglage.smtp_user ?? null } : null;
  // Le lien de messagerie, fabriqué par le serveur (lienDeMessagerieLettre) seulement quand la base dit que la lettre peut
  // partir ; il refuse tant qu'un crochet reste dans ce qui part : sa phrase est dite à l'écran.
  const lien = ouverte && parEmail && !envoiDirect && destinataireEmail && readiness?.sendable && !nePlusContacter ? await lienDeMessagerieLettre(draft.id) : null;
  // La relance proposée d'une lettre partie par e-mail (relancerLettre, sans geste) : son texte et sa date ; elle se relit,
  // part ou s'écarte sur cet écran (relance-proposee.tsx).
  // Une lettre de l'ancien format dont la carte a rempli la signature en fin de texte : elle apparaît deux fois (étapes 7 et
  // 9) ; ce que « Retirer la signature en double » retirerait, et le texte qui resterait.
  const signatureDouble = (canal === "email" || canal === null) && ouverte ? retirerSignatureDouble(contenu.email_body, signatureBlock(company)) : null;
  // La carte retient le départ (étapes 10 et 11) : ce qui manque à la carte pour ce canal, lu dans la base
  // (draft_readiness.carte_manques, les mots de manquesPourLeDepart). Le bouton du bas ne propose pas un geste qui serait
  // refusé ; poste : c'est l'en-tête (l'adresse, un moyen de joindre l'entreprise) qui manque.
  const carteManques = ouverte && canal !== "telephone" ? ((readiness as { carte_manques?: string[] | null } | undefined)?.carte_manques ?? []) : [];
  const ENTETE = ["l'adresse", "la rue de l'adresse", "le numéro postal et la localité", "un téléphone ou un e-mail"];
  const enTete = canal === "courrier" ? carteManques.filter((m) => ENTETE.includes(m)) : [];
  const ouCarte =
    canal !== "courrier"
      ? "la signature de l'e-mail"
      : enTete.length > 0 && enTete.length < carteManques.length
        ? "l'en-tête et la signature de la lettre"
        : enTete.length > 0
          ? "l'en-tête de la lettre"
          : "la signature de la lettre";
  const carteRetient =
    carteManques.length > 0
      ? { texte: `Il manque ${joinFr(carteManques)} ${deNom(court)} pour ${ouCarte} : remplissez la carte de l'entreprise.`, poste: enTete.length > 0 }
      : null;
  // Une lettre de l'ancienne version, jamais modifiée, d'un chantier pas encore gardé pour l'entreprise : la carte ne la touche
  // pas, elle sera réécrite au « Garder » (règles du développeur : jamaisTouchee, gardePourEntreprise).
  const attenteAuGarder = ouverte && jamaisTouchee(draft as unknown as LettreLue) ? !(await gardePourEntreprise(supabase, project.id, company.id)) : false;
  // L'appel de relance d'une lettre partie (postée, envoyée, ou un premier appel) : lireAppelDeRelanceLettre du développeur.
  const appelDeRelance = draft.sent_at ? await lireAppelDeRelanceLettre(draft.id).catch(() => null) : null;
  // La deuxième lettre par la poste (décision du patron, 17.11.2026) : pour une lettre partie par la poste, ses relances (celle
  // en préparation s'ouvre ; la dernière postée se dit) ; null tant que la base n'a pas la table (le geste dit alors le refus).
  const partiePoste = Boolean(draft.sent_at) && (draft.sent_via === "courrier" || canal === "courrier");
  const relancesPostales = partiePoste && !enSuspens ? await lireRelancesDeLaLettre(supabase, draft.id) : null;
  const suiteRelances = partiePoste ? suiteDesRelances(relancesPostales ?? []) : null;
  const partieParEmail = draft.sent_at && !enSuspens && draft.sent_via !== "courrier" && draft.sent_via !== "telephone" && canal !== "courrier" && canal !== "telephone";
  const relanceLue = partieParEmail ? await relancerLettre(draft.id).catch(() => null) : null;
  // La réécriture au « Garder » (décision du 16.11.2026) : en cours (dernière tâche « draft » de l'entreprise, reecrire), ou
  // faite (lireReecritureDeLaLettre) ; dite sur la lettre comme sur la page du chantier.
  const [enCours, reecrite] = await Promise.all([reecritureEnCours(supabase, id, companyId), ouverte ? lireReecritureDeLaLettre(draft.id).catch(() => null) : null]);
  const reecriture = { enCours, faite: reecrite && "le" in reecrite ? { le: reecrite.le, texte: reecrite.texte } : null };
  // La relance proposée, à lire, corriger et envoyer ici (étape 9, N6) : par l'application quand l'envoi est réglé pour
  // l'entreprise (relancerLettre, réservée contre le double envoi), sinon par la messagerie (lienMessagerie, puis « Oui »).
  // Vu au navigateur (lot 8) : après « C'est signé » ou « Pas intéressé », la relance proposée reste « à valider » dans la base ;
  // l'écran ne la propose plus (on ne relance pas un client qui a signé).
  // Un chantier écarté pour l'entreprise non plus (la base refuse sa relance, 20261117460000).
  // « C'est signé » devant un devis encore vivant de l'entreprise : le gain se note sur le devis (la règle du serveur) ; la
  // même lecture que la page du chantier. Seulement pour une lettre partie (« Sa réponse ? »).
  const devisHref = draft.sent_at && !enSuspens
    ? await supabase
        .from("quotes")
        .select("id, company_id, outcome")
        .eq("project_id", id)
        .eq("company_id", companyId)
        .order("created_at", { ascending: false })
        .then(({ data }) => lienDuDevisVivant(data ?? [], companyId))
    : null;
  // Écarté pour l'entreprise : lu pour une lettre partie seulement (plus de relance proposée, plus de date de relance à prévoir).
  const ecarte = draft.sent_at && !enSuspens ? await ecartePourLEntreprise(supabase, id, companyId) : false;
  // Signée sans devis : le début des travaux, posé dans « Sa réponse » (l'ancienne page « Chantier signé » le faisait seule).
  const debut = draft.sent_at && !enSuspens && draft.outcome === "gagne" ? await lireDebutDeLEnvoi(supabase, draft.id, today).catch(() => null) : null;
  const suiviTermine = draft.outcome === "gagne" || draft.outcome === "perdu" || (Boolean(relanceLue && "relance" in relanceLue && relanceLue.relance) && ecarte);
  const relance =
    !suiviTermine && relanceLue && "relance" in relanceLue && relanceLue.relance
      ? {
          id: relanceLue.relance.id,
          objet: relanceLue.relance.objet,
          texte: relanceLue.relance.texte,
          destinataire: relanceLue.relance.destinataire,
          le: relanceLue.relanceLe ? longDate(relanceLue.relanceLe) : null,
          parEmail: relanceLue.parEmail,
          raison: relanceLue.raison,
          direct: relanceLue.parEmail && !relanceLue.lienMessagerie && Boolean(reglage) ? { de: reglage?.smtp_user ?? null } : null,
          lienMessagerie: relanceLue.lienMessagerie,
          // « À qui » de la lettre : la relance sans adresse peut la reprendre d'un appui (petites gênes, 5).
          adresseDeLaLettre: draft.recipient_email,
        }
      : null;

  // Lot 8 : une lettre mise de côté sur un chantier que le Tri a écarté pour cette entreprise ne se reprend pas (reprendreBrouillon
  // le refuse : CHANTIER_ECARTE) ; l'écran ne propose donc pas « La reprendre » et dit pourquoi. Même lecture que le serveur.
  const repriseRefusee =
    draft.status === "ignore"
      ? await supabase
          .from("project_company_triage")
          .select("project_id, company_id, decision, cochees")
          .eq("project_id", id)
          .then(({ data, error }) => {
            if (error) return null;
            const decision = decisionPour((data ?? []) as LigneTri[], companyId)?.decision;
            return decision === "ecarter" || decision === "non_retenue" ? CHANTIER_ECARTE : null;
          })
      : null;

  const donnees: DonneesLettre = {
    ...base,
    sorte: "lettre",
    repriseRefusee,
    draftId: draft.id,
    statut: draft.status,
    canal,
    destinataire: {
      nom: draft.recipient_name?.trim() || project.architect?.trim() || null,
      role: draft.recipient_kind === "architecte" || (!draft.recipient_kind && project.architect) ? "Architecte, auteur des plans" : draft.recipient_kind === "requerant" ? "Requérant" : draft.recipient_kind === "proprietaire" ? "Propriétaire" : null,
      email: nePlusContacter ? null : destinataireEmail,
      telephone: nePlusContacter ? null : draft.recipient_phone?.trim() || null,
      adresse: (draft.recipient_address ?? "").split("\n").map((l) => l.trim()).filter(Boolean),
    },
    // L'aperçu « telle qu'elle partira » applique la civilité choisie (« Madame Dupont, », la politesse suit) : la mise en page
    // du développeur (avecLaCivilite), le texte gardé ne change pas. Une lettre partie garde la civilité du départ (comme le PDF).
    mail: { objet: contenu.email_subject, corps: apercuAvecCivilite(contenu.email_body, draft, communesDuChantier), signature: signatureBlock(company) },
    postale: {
      entete: { nom: postale.companyName, lignes: postale.companyLines },
      destinataire: postale.recipientLines,
      lieuDate: postale.place,
      lettre: apercuAvecCivilite(contenu.cover_letter, draft, communesDuChantier),
      signature: postale.signature,
    },
    trous,
    valeursFiche: { signatory_name: company.signatory_name, phone: company.phone, email: company.email, base_locality: company.base_locality },
    // Le nombre de la base seulement (draft_readiness), jamais un compte fait à l'écran (B1).
    aCompleter: ouverte ? trousDepart : 0,
    aCompleterLettre: ouverte ? trousLettre : null,
    pret: Boolean(readiness?.sendable),
    bloquee: ouverte ? (nePlusContacter ? { texte: nePlusContacter, geste: null } : raisonBloquee(readiness, canal)) : null,
    envoiDirect,
    mailto: lien && "href" in lien ? lien.href : null,
    copyText: lien && "href" in lien ? lien.copyText : null,
    messagerieRefus: lien && "error" in lien ? lien.error : null,
    aideMemoire: canal === "telephone" ? aideMemoireDe(draft.content) : null,
    relance,
    reecriture,
    // « Personne n'a répondu » (N3) : l'appel manqué, et le rappel à sa date.
    appelManque:
      canal === "telephone" && draft.outcome === "pas_joint"
        ? { le: draft.outcome_updated_at ? longDate(draft.outcome_updated_at) : null, rappel: draft.next_action_on ? jourLong(draft.next_action_on) : null }
        : null,
    // Une relance réservée dont l'envoi n'est pas confirmé (relancerLettre) : « Envoi en cours… », ou « est-elle partie ? ».
    relanceSuspens: relanceLue && "envoiEnSuspens" in relanceLue ? (relanceLue.envoiEnSuspens ?? null) : null,
    appeler: tel?.type === "tel" ? { label: tel.label, href: tel.href } : null,
    // Les notes de l'analyse encore vraies (étape 9, N2) : ni celles que la carte ou le destinataire couvrent, ni celles qui
    // citent un passage déjà complété ; et, quand l'e-mail reprend le téléphone ou l'e-mail de la carte, une note qui le dit.
    aVerifier: [
      ...notesEncoreVraies(
        [...contenu.internal_notes, ...contenu.missing_info].filter((n) => n.trim()),
        {
          textes: [contenu.email_subject, contenu.email_body, contenu.cover_letter],
          carte: {
            telephone: company.phone,
            email: company.email,
            signataire: company.signatory_name,
            fonction: company.signatory_role,
            localite: company.base_locality,
            adresse: company.address,
            // La raison sociale remplie sur la carte ferme la note qui la demandait (étape 14, N2).
            raisonSociale: company.legal_name,
          },
          partie: Boolean(draft.sent_at),
          destinataire: { email: draft.recipient_email, nom: draft.recipient_name, adresse: draft.recipient_address, telephone: draft.recipient_phone },
        },
      ),
      ...((canal === "email" || canal === null) && coordonneesDansLeTexte(signatureDouble?.texte ?? contenu.email_body, { telephone: company.phone, email: company.email })
        ? ["Vos coordonnées sont déjà sous la signature : vous pouvez les retirer du texte."]
        : []),
    ],
    signatureDouble,
    carteRetient,
    attenteAuGarder,
    textesAttente: TEXTE_EN_ATTENTE,
    wordHref: `/api/offres/${draft.id}/docx`,
    envoi:
      draft.sent_at && !enSuspens
        ? {
            le: longDate(draft.sent_at),
            poste: draft.sent_via === "courrier" || canal === "courrier",
            appel: draft.sent_via === "telephone",
            relance: draft.next_action_on ? longDate(draft.next_action_on) : null,
            // Une visite notée : sa date, à la place de la relance (G5).
            visite: draft.outcome === "visite" ? (draft.next_action_on ? jourLong(draft.next_action_on) : "") : null,
            reponse: draft.outcome && draft.outcome !== "en_attente" ? draft.outcome : null,
            // « Sa réponse ? » sur la lettre aussi (étape 14, G3), avec le suivi existant (SaReponse : updateOutcome).
            suivi: {
              jour: today,
              relance: draft.next_action_on,
              outcome: draft.outcome,
              note: draft.outcome_note,
              montant: draft.outcome_amount,
              devisHref,
              debut,
              ecarte,
              // « L'appeler » (étape 14) : le numéro (du destinataire, sinon de l'architecte) et l'aide-mémoire, lus par le développeur.
              telephone: appelDeRelance && !("error" in appelDeRelance) ? appelDeRelance.telephone : null,
              aideMemoire: appelDeRelance && !("error" in appelDeRelance) ? appelDeRelance.aideMemoire : null,
            },
            deuxieme: suiteRelances
              ? {
                  enPreparation: suiteRelances.enPreparation
                    ? {
                        href: lienDeuxiemeLettre(id, companyId, suiteRelances.enPreparation.id),
                        nom: nomDeLaLettre(suiteRelances.enPreparation.rang),
                        imprimee: Boolean(suiteRelances.enPreparation.imprimee_le),
                      }
                    : null,
                  dernierePostee: suiteRelances.dernierePostee
                    ? {
                        nom: nomDeLaLettre(suiteRelances.dernierePostee.rang),
                        le: longDate(suiteRelances.dernierePostee.postee_le),
                        href: lienDeuxiemeLettre(id, companyId, suiteRelances.dernierePostee.id),
                      }
                    : null,
                  // Annulée d'office quand le suivi s'est terminé (gagné, perdu) : dite dans « Le suivi », sans geste.
                  annulee: suiteRelances.derniereAnnulee
                    ? {
                        nom: nomDeLaLettre(suiteRelances.derniereAnnulee.rang),
                        le: suiteRelances.derniereAnnulee.annulee_le ? longDate(suiteRelances.derniereAnnulee.annulee_le) : null,
                        href: lienDeuxiemeLettre(id, companyId, suiteRelances.derniereAnnulee.id),
                      }
                    : null,
                  geste: suiteRelances.prochaine,
                }
              : null,
          }
        : null,
    enSuspens: enSuspens ? { etat: enSuspens, destinataire: draft.recipient_email, reserveLe: draft.sent_at } : null,
    marquee: draft.send_error === ENVOI_EN_COURS,
    carte: "error" in carteLue ? null : carteLue,
    deCarte,
    finEnqueteIso: project.inquiry_end,
    trace: lireTrace((draft as { repris_de_la_carte?: unknown }).repris_de_la_carte).map((t) => ({ libelle: t.libelle })),
    // « Corriger le texte » (G1) : les textes ; l'état lu vient de lireEtatDeLaLettre à l'ouverture de la correction.
    correction: {
      // L'empreinte de la lettre affichée : l'état relu à l'ouverture de la correction doit la porter, sinon la lettre a changé
      // depuis l'ouverture de la page et le texte montré n'est plus le bon.
      empreinte: empreinteLettre(draft),
      objet: contenu.email_subject,
      corps: contenu.email_body,
      lettre: contenu.cover_letter,
    },
    connu: {
      localite: company.base_locality,
      telephone: company.phone,
      email: company.email,
      signataire: company.signatory_name,
      fonction: company.signatory_role,
    },
    brut: {
      civilite: (draft as { recipient_civilite?: string | null }).recipient_civilite ?? "",
      nom: draft.recipient_name ?? "",
      adresse: draft.recipient_address ?? "",
      telephone: draft.recipient_phone ?? "",
      email: draft.recipient_email ?? "",
    },
  };
  return <EcranLettre donnees={donnees} />;
}

/** « mercredi 18 novembre ». */
function jourLong(jour: string) {
  return new Intl.DateTimeFormat("fr-CH", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${jour}T00:00:00Z`)).replace(/ 1 /, " 1er ");
}

/** La lettre de cette entreprise se réécrit-elle au « Garder » (sa dernière tâche « draft », reecrire, en cours) ? */
async function reecritureEnCours(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], projectId: string, companyId: string): Promise<boolean> {
  const { data } = await supabase
    .from("jobs")
    .select("payload, status, created_at, started_at")
    .eq("type", "draft")
    .eq("payload->>projectId", projectId)
    .eq("payload->>companyId", companyId)
    .order("created_at", { ascending: false })
    .limit(5);
  return etatRedactions(data ?? [], Date.now()).reecritures.has(companyId);
}

import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { communePropre } from "@/chantiers/chantiers";
import { nomCourt } from "@/companies/nom-court";
import { letterDocument } from "@/contacts/letters";
import { requireUser } from "@/lib/auth";
import { longDate, todayZurich } from "@/lib/format";
import { displayHeading } from "@/lib/sentence-case";
import { UUID_RE } from "@/lib/validation";
import { texteAImprimer } from "@/offers/relance-postale";
import { etatDeuxiemeLettre, formuleDuPapier, manqueDuDestinataire, nomDeLaLettre, phraseDeSuite } from "@/lettres/deuxieme-lettre";
import { lireRelancesDeLaLettre } from "@/lettres/deuxieme-lettre-lecture";
import { lienDImpressionRelance, lireDeuxiemeLettre } from "@/app/(app)/_lettres/actions";
import { jourLong } from "@/chantiers/aujourdhui";
import { EcranDeuxieme, type DonneesDeuxieme } from "./ecran-deuxieme";

// La deuxième lettre par la poste (décision du patron, 17.11.2026) : un modèle court et fixe, sans IA, relu avant d'imprimer.
// Dans la manière de la lettre : à qui, la lettre telle qu'elle partira (la civilité appliquée comme le PDF, letterDocument),
// ses passages à compléter qui retiennent l'impression, le texte à retoucher, « Imprimer », puis « Oui, postée » avec la date
// de la prochaine relance. Tout passe par les actions du développeur (_lettres/actions.ts) ; rien ne part seul.

type Params = { params: Promise<{ id: string; companyId: string; relanceId: string }> };

// La relance lue une fois par rendu (le titre de l'onglet et la page) : son nom suit son rang (« Troisième lettre »).
const lire = cache((relanceId: string) => lireDeuxiemeLettre(relanceId));

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { relanceId } = await params;
  if (!UUID_RE.test(relanceId)) return { title: "Lettre de relance" };
  const lue = await lire(relanceId);
  return { title: "error" in lue ? "Lettre de relance" : nomDeLaLettre(lue.relance.rang) };
}

export default async function DeuxiemeLettrePage({ params }: Params) {
  const { id, companyId, relanceId } = await params;
  if (!UUID_RE.test(id) || !UUID_RE.test(companyId) || !UUID_RE.test(relanceId)) notFound();
  const { supabase } = await requireUser();
  const [{ data: project }, { data: company }, lue] = await Promise.all([
    supabase.from("projects").select("id, title, description, nature, commune").eq("id", id).maybeSingle(),
    supabase.from("companies").select("name, short_name, legal_name, address, phone, email, base_locality, signatory_name, signatory_role").eq("id", companyId).maybeSingle(),
    lire(relanceId),
  ]);
  if (!project || !company) notFound();
  const court = nomCourt({ name: company.name, short_name: company.short_name });
  const base = {
    lieu: communePropre(project.commune) || displayHeading(project, { fallback: "Chantier" }),
    entreprise: { nom: company.legal_name ?? company.name, court },
    retour: { href: `/chantiers/${id}/lettre/${companyId}`, label: "la lettre" },
  };
  // La base n'a pas encore la table, ou la relance n'existe plus : la phrase de l'action, telle quelle.
  if ("error" in lue) return <EcranDeuxieme donnees={{ ...base, sorte: "refus", raison: lue.error }} />;

  const r = lue.relance;
  // La relance appartient à la lettre de ce chantier et de cette entreprise ; sinon, la page n'existe pas.
  const { data: draft } = await supabase.from("offer_drafts").select("id, project_id, company_id, sent_at").eq("id", r.draft_id).maybeSingle();
  if (!draft || draft.project_id !== id || draft.company_id !== companyId) notFound();

  // Comme le PDF (relancesDuPdf) : le texte gardé avec son objet, la civilité choisie appliquée à la mise en page, datée du jour
  // de l'impression (figée une fois postée). Postée, elle se montre telle qu'elle est partie : la formule d'appel gardée à son
  // impression (formuleDuPapier, la règle du PDF), même si la civilité a changé depuis.
  const date = r.date_lettre ? new Date(`${r.date_lettre}T12:00:00Z`) : new Date();
  const doc = letterDocument(
    company,
    { name: r.recipient_name, address: r.recipient_address, civilite: r.recipient_civilite, communes: project.commune ? [project.commune] : [], ...formuleDuPapier(r) },
    texteAImprimer(r),
    null,
    date,
  );
  // Postée, elle se réimprime aussi (la base garde sa date et son texte) : « Réimprimer le PDF » sous « Revenir à la lettre ».
  // Annulée, elle ne s'imprime plus (le PDF la refuse) : pas de lien.
  const etat = etatDeuxiemeLettre(r, lue.pret);
  const [impression, suite] = await Promise.all([etat === "annulee" ? null : lienDImpressionRelance(r.id), r.rang > 1 ? lireRelancesDeLaLettre(supabase, draft.id) : null]);
  // Une troisième lettre relance la dernière lettre de relance postée avant elle (celle que son texte cite), pas la première.
  const precedente = (suite ?? []).filter((x) => x.statut === "postee" && x.rang < r.rang).sort((a, b) => b.rang - a.rang)[0] ?? null;

  const donnees: DonneesDeuxieme = {
    ...base,
    sorte: "relance",
    relanceId: r.id,
    nom: nomDeLaLettre(r.rang),
    etat,
    suite: phraseDeSuite({
      annulee: etat === "annulee",
      premiereLe: draft.sent_at ? longDate(draft.sent_at) : null,
      precedente: precedente ? { nom: nomDeLaLettre(precedente.rang), le: precedente.postee_le ? longDate(precedente.postee_le) : null } : null,
    }),
    destinataire: { nom: r.recipient_name, adresse: r.recipient_address, civilite: r.recipient_civilite },
    manque: manqueDuDestinataire(r),
    texte: { objet: r.objet ?? "", corps: r.texte },
    papier: { entete: { nom: doc.companyName, lignes: doc.companyLines }, destinataire: doc.recipientLines, lieuDate: doc.place, objet: doc.subject, paragraphes: doc.paragraphs, signature: doc.signature },
    passages: lue.trous.map((t) => ({ jeton: t.jeton, libelle: t.libelle })),
    imprimerHref: impression && "href" in impression ? impression.href : null,
    imprimeeLe: r.imprimee_le ? longDate(r.imprimee_le) : null,
    posteeLe: r.postee_le ? longDate(r.postee_le) : null,
    // Annulée d'office quand le suivi de la lettre s'est terminé (gagné, perdu) : dite, sans geste.
    annuleeLe: r.annulee_le ? longDate(r.annulee_le) : null,
    prochaine: r.prochaine_relance_le ? jourLong(r.prochaine_relance_le) : null,
    prochaineProposee: lue.prochaineProposee,
    aujourdhui: todayZurich(),
  };
  return <EcranDeuxieme donnees={donnees} />;
}

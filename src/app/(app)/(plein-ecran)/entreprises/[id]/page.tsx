import { Calculator, FileText, IdCard, Mail } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache, createElement } from "react";
import { markLetters } from "@/brand/mark";
import { materialFor } from "@/brand/material";
import { texteManquesCarte } from "@/companies/carte";
import { nomCourt } from "@/companies/nom-court";
import { formatCount } from "@/estimates/numbers";
import { Carte } from "@/kit/carte";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { iconeDuMetier } from "@/kit/icone-entreprise";
import { Ligne, PastilleRonde } from "@/kit/ligne";
import { Pastille } from "@/kit/pastille";
import { Repli } from "@/kit/repli";
import { isAdmin, requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { mailSettingsSummary } from "@/mail/send";
import { LOGO_BUCKET } from "@/quotes/limits";
import { pngDataUrl, signerMatches } from "@/quotes/presign";
import { lireCarte } from "@/app/(app)/_carte/lecture";
import { lireAdresseDesDevis } from "@/app/(app)/_adresse-devis/actions";
import { MessageArrivee } from "@/app/(app)/_outils/message-arrivee";
import { OuvrirAncre } from "@/app/(app)/_outils/ouvrir-ancre";
import { texteLettresCompletees } from "@/offers/carte-lettres";
import { messageApresEnregistrement } from "@/app/(app)/(coque)/entreprises/fiche-formulaire";
import { deleteCompany, updateCompany } from "@/app/(app)/(coque)/entreprises/actions";
import { CompanyForm } from "@/app/(app)/(coque)/entreprises/company-form";
import { saveMailSettings } from "@/app/(app)/(coque)/entreprises/mail-actions";
import { MailSettingsForm } from "@/app/(app)/(coque)/entreprises/mail-settings-form";
import { BlocSuppression } from "./bloc-suppression";
import { DocumentsSection } from "./documents-section";
import { VitrineSection, vitrineChecklist, vitrineProgress } from "./vitrine-section";

/** L'icône du métier de l'entreprise (flamme, rouleau, toit…), jamais une couleur. */
function IconeMetier({ material }: { material: ReturnType<typeof materialFor> }) {
  return createElement(iconeDuMetier(material));
}

/** La fiche, lue une fois pour le titre de l'onglet et la page (cache de React). */
const loadCompany = cache(async (id: string) => {
  if (!UUID_RE.test(id)) return null;
  const { supabase } = await requireUser();
  const { data } = await supabase.from("companies").select("*").eq("id", id).maybeSingle();
  return data;
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const company = await loadCompany((await params).id);
  return { title: company?.name ?? "Page introuvable" };
}

/**
 * La page d'une entreprise (lot 7b), rangée autour de sa carte. En tête, ce qu'on vient y chercher : la carte (coordonnées,
 * qui signe, attestations), ses prix, ses devis, l'envoi des e-mails. Puis la fiche en blocs repliés (métiers d'abord), la
 * page que voient les clients (logo, lettres, couleur, signature), les documents, et la suppression tout en bas. Mêmes
 * lectures et mêmes actions qu'avant ; les anciens liens (#documents, #administratif, #envoi, #vitrine…) ouvrent leur bloc.
 */
export default async function EditCompanyPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ enregistree?: string | string[]; reprises?: string | string[]; lettres?: string | string[] }>;
}) {
  const [{ id }, retour] = await Promise.all([params, searchParams]);
  // Après « Enregistrer la fiche » : « Fiche enregistrée », et les lettres en préparation qui ont repris ses informations.
  const message = messageApresEnregistrement(retour, texteLettresCompletees(retour.reprises, retour.lettres)?.texte ?? null);
  const company = await loadCompany(id);
  if (!company) notFound();
  const { supabase, user } = await requireUser();
  const [carte, mailSummary, { count: priceCount }, quoteCount, { data: signature }, { data: otherCompanies }, admin, logoUrl, adresseDevis] = await Promise.all([
    lireCarte(company.id),
    mailSettingsSummary(company.id),
    supabase.from("price_items").select("id", { count: "exact", head: true }).eq("company_id", company.id),
    // Compte des devis facultatif : en cas d'échec, la ligne s'affiche sans nombre.
    supabase
      .from("quotes")
      .select("id", { count: "exact", head: true })
      .eq("company_id", company.id)
      .then(
        ({ count, error }) => (error ? null : count),
        () => null,
      ),
    supabase.from("company_signatures").select("png, signer_name, presign_quotes").eq("company_id", company.id).maybeSingle(),
    // Les autres entreprises : signature du même signataire, et voisines des lettres (« FSC », « FSP »).
    supabase.from("companies").select("id, name, signatory_name, mark_letters").neq("id", company.id).order("name"),
    isAdmin(supabase, user.id),
    // Aperçu du logo (lien signé valable une heure).
    company.logo_path
      ? supabase.storage
          .from(LOGO_BUCKET)
          .createSignedUrl(company.logo_path, 3600)
          .then(({ data }) => data?.signedUrl ?? null)
      : null,
    // L'adresse avec laquelle partent les liens de ses devis (lot 10) : réglée sur la carte, rappelée ici.
    lireAdresseDesDevis(company.id),
  ]);
  // Sans « retour » : la flèche de la carte ramène d'elle-même à cette page (« Retour à l'entreprise »).
  const carteHref = `/carte-entreprise/${company.id}`;
  const signatory = company.signatory_name?.replace(/\s+/g, " ").trim() || null;
  const neighbors = (otherCompanies ?? []).map((c) => ({ name: c.name, override: c.mark_letters }));
  const letters = markLetters(company.name, company.mark_letters, neighbors);
  const defaultLetters = markLetters(company.name, null, neighbors);
  // La page du client montre les lettres telles que companyCard les calcule, sans les voisines (« FS »).
  const clientLetters = markLetters(company.name, company.mark_letters);
  const material = materialFor(company.cfc_codes);
  const checklist = vitrineChecklist(company, { signer: signature?.signer_name ?? null, mail: mailSummary !== null });
  const vitrine = vitrineProgress(checklist);
  const court = nomCourt(company);
  const carteLue = "error" in carte ? null : carte;
  const manques = carteLue && !carteLue.complete ? texteManquesCarte(carteLue.manques) : null;

  return (
    <>
      <OuvrirAncre />
      <MessageArrivee texte={message} duree={8000} />
      <EnTeteSousPage retour={{ href: "/entreprises", label: "Entreprises", arriere: true }} titre="Entreprise" />
      <div className="flex items-center gap-3.5 px-5 pt-2.5">
        <PastilleRonde>
          <IconeMetier material={material} />
        </PastilleRonde>
        <div className="min-w-0">
          <h1 className="text-titre [overflow-wrap:anywhere]">{court}</h1>
          {court !== company.name && <p className="mt-1 text-second text-encre-2 [overflow-wrap:anywhere]">{company.name}</p>}
        </div>
      </div>
      {!company.is_active && (
        <p className="px-5 pt-2">
          <Pastille>Inactive : elle ne reçoit pas de chantiers</Pastille>
        </p>
      )}

      <div className="flex flex-col gap-3 px-3 pt-4">
        <Carte titre="L'essentiel">
          <Ligne
            href={carteHref}
            pastille={<IdCard />}
            titre="Carte de l'entreprise"
            // Sur deux lignes : avec « À compléter » à droite, le titre ne tient pas sur une ligne au téléphone.
            titreSurDeuxLignes
            sousTitre={manques ? `Il manque ${manques}` : "Coordonnées, qui signe, attestations, références"}
            sousTitreLong
            etat={carteLue ? <Pastille ton={carteLue.complete ? "action" : "presse"}>{carteLue.complete ? "Complète" : "À compléter"}</Pastille> : undefined}
            fleche
          />
          <Ligne
            href={`/entreprises/${company.id}/prix`}
            pastille={<Calculator />}
            titre="Prix"
            sousTitre={priceCount ? "Pour chiffrer les séries de prix et les devis" : "Pas encore de prix : importez votre liste"}
            sousTitreLong
            chiffre={priceCount ? formatCount(priceCount) : undefined}
            fleche
          />
          <Ligne
            href={`/entreprises/${company.id}/devis`}
            pastille={<FileText />}
            titre="Devis sur plans"
            sousTitre={quoteCount ? "D'après des plans d'architecte" : "Déposez des plans : le devis se calcule avec vos prix"}
            sousTitreLong
            chiffre={quoteCount ? formatCount(quoteCount) : undefined}
            fleche
          />
          <Ligne
            href="#envoi"
            pastille={<Mail />}
            titre="Envoi des e-mails"
            sousTitre={mailSummary ? mailSummary.smtp_user : "Pas encore réglé"}
            etat={
              mailSummary ? (
                <Pastille ton={mailSummary.verified_at ? "action" : "presse"}>{mailSummary.verified_at ? "Vérifié" : "Pas vérifié"}</Pastille>
              ) : (
                <Pastille ton="presse">À régler</Pastille>
              )
            }
            // Mène au bloc « Envoi des e-mails » plus bas, qui s'ouvre (OuvrirAncre) : la flèche dit qu'on y va, comme les autres.
            fleche
          />
        </Carte>

        <h2 className="px-2 pt-3 text-titre-carte font-bold">La fiche</h2>
        <CompanyForm company={company} action={updateCompany.bind(null, company.id)} submitLabel="Enregistrer la fiche" carteHref={carteHref} carteManque={manques} />

        <h2 className="px-2 pt-5 text-titre-carte font-bold">Envoi, page des clients, documents</h2>
        <Repli id="envoi" titre="Envoi des e-mails" apercu={mailSummary ? (mailSummary.verified_at ? "Vérifié" : "Pas vérifié") : "À régler"}>
          <p className="px-[18px] pb-3 text-second text-encre-2">
            Les lettres et les offres validées partent de la boîte Infomaniak de l&apos;entreprise, avec une copie dans cette boîte.
          </p>
          <MailSettingsForm summary={mailSummary} defaultEmail={company.email} defaultName={company.legal_name ?? company.name} action={saveMailSettings.bind(null, company.id)} />
        </Repli>

        <VitrineSection
          companyId={company.id}
          name={court}
          displayName={company.legal_name ?? company.name}
          letters={clientLetters}
          appLetters={letters}
          savedLetters={company.mark_letters}
          defaultLetters={defaultLetters}
          material={material}
          brandColor={company.brand_color}
          logoUrl={logoUrl}
          hasLogo={Boolean(company.logo_path)}
          checklist={checklist}
          progres={vitrine}
          carteHref={carteHref}
          adresseDevis={adresseDevis.adresse ?? null}
          signature={{
            companyId: company.id,
            signatory,
            canEdit: admin,
            carteHref,
            signature: signature
              ? {
                  // bytea renvoyé par l'API en hexadécimal (« \x8950… »).
                  src: pngDataUrl(Buffer.from(signature.png.replace(/^\\x/, ""), "hex")),
                  signer: signature.signer_name,
                  presignQuotes: signature.presign_quotes,
                  matches: signerMatches(signature.signer_name, signatory),
                }
              : null,
            others: signatory ? (otherCompanies ?? []).filter((c) => signerMatches(signatory, c.signatory_name)).map(({ id, name }) => ({ id, name })) : [],
          }}
        />

        <DocumentsSection companyId={company.id} carteHref={carteHref} />

        <Repli id="supprimer" titre="Supprimer l'entreprise">
          <BlocSuppression admin={admin} name={company.name} action={deleteCompany.bind(null, company.id)} />
        </Repli>
      </div>
    </>
  );
}

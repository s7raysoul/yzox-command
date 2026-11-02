import { Calculator, FileText } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { markLetters } from "@/brand/mark";
import { materialFor } from "@/brand/material";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Montant } from "@/components/ui/montant";
import { PageCartouche, type CartoucheCell } from "@/components/ui/page-cartouche";
import { Panel } from "@/components/ui/panel";
import { Sceau } from "@/components/ui/sceau";
import { formatCount } from "@/estimates/numbers";
import { isAdmin, requireUser } from "@/lib/auth";
import { todayZurich } from "@/lib/format";
import { UUID_RE } from "@/lib/validation";
import { mailSettingsSummary } from "@/mail/send";
import { wonNet } from "@/quotes/amounts";
import { LOGO_BUCKET } from "@/quotes/limits";
import { pngDataUrl, signerMatches } from "@/quotes/presign";
import { deleteCompany, updateCompany } from "../actions";
import { CompanyForm } from "../company-form";
import { DeleteCompanyButton } from "../delete-button";
import { saveMailSettings } from "../mail-actions";
import { MailSettingsForm } from "../mail-settings-form";
import { DocumentsSection } from "./documents-section";
import { LogoSection } from "./logo-section";
import { VitrineSection, vitrineChecklist, vitrineProgress } from "./vitrine-section";

// Au téléphone, les deux actions tiennent côte à côte dès 375 px : texte de 13 px, sans icône (hauteur inchangée, 44 px au doigt).
const PHONE_COMPACT = "max-sm:px-3 max-sm:text-small";

// Au téléphone, « Vitrine » et « Devis ouverts » n'ont qu'une demi-largeur (134 px de texte à 375 px) : les valeurs passent à
// 20 px, comme les cartouches à trois colonnes, pour qu'un total de six ou sept chiffres garde son « HT » au lieu d'être coupé.
const PHONE_VALUE = "max-sm:text-[20px] max-sm:leading-[26px]";

/** Valeur écrite d'une case (« 3 sur 7 », « 0 »), à la taille des montants voisins. */
function cellText(text: string) {
  return <span className={PHONE_VALUE}>{text}</span>;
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

/** Devis envoyés ni gagnés ni perdus : nombre et HT (wonNet, le montant noté dans le suivi s'il y en a un). */
function openQuotesCell(quotes: Parameters<typeof wonNet>[0][] | null): CartoucheCell {
  const list = quotes ?? [];
  if (list.length === 0) return { label: "Devis ouverts", value: cellText("0"), sub: "Aucun devis ouvert" };
  const amount = list.reduce((sum, q) => sum + (wonNet(q) ?? 0), 0);
  return {
    label: "Devis ouverts",
    value: <Montant value={amount} tax="HT" size="cartouche" round className={PHONE_VALUE} />,
    sub: `${formatCount(list.length)} devis`,
  };
}

export default async function EditCompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const company = await loadCompany(id);
  if (!company) notFound();
  const { supabase, user } = await requireUser();
  const year = Number(todayZurich().slice(0, 4));
  const [mailSummary, { count: priceCount }, quoteCount, { data: signature }, { data: otherCompanies }, admin, logoUrl, { data: openQuotes }, { data: wall }] =
    await Promise.all([
      mailSettingsSummary(company.id),
      supabase.from("price_items").select("id", { count: "exact", head: true }).eq("company_id", company.id),
      // Compte des devis facultatif : en cas d'échec, le panneau s'affiche sans nombre.
      supabase
        .from("quotes")
        .select("id", { count: "exact", head: true })
        .eq("company_id", company.id)
        .then(
          ({ count, error }) => (error ? null : count),
          () => null,
        ),
      supabase.from("company_signatures").select("png, signer_name, presign_quotes").eq("company_id", company.id).maybeSingle(),
      // Les autres entreprises : signature du même signataire, et voisines des lettres du sceau (« FSC », « FSP »).
      supabase.from("companies").select("id, name, signatory_name, mark_letters").neq("id", company.id).order("name"),
      isAdmin(supabase, user.id),
      // Aperçu du logo (lien signé valable une heure), pour la vitrine et le panneau du logo.
      company.logo_path
        ? supabase.storage
            .from(LOGO_BUCKET)
            .createSignedUrl(company.logo_path, 3600)
            .then(({ data }) => data?.signedUrl ?? null)
        : null,
      supabase
        .from("quotes")
        .select("accepted_at, accepted_version, sent_version, accepted_net, outcome_amount, total")
        .eq("company_id", company.id)
        .not("sent_at", "is", null)
        .or("outcome.is.null,outcome.not.in.(gagne,perdu)"),
      // Gains de l'année comptés comme le mur des statistiques (won_wall) : mêmes montants partout.
      supabase.rpc("won_wall", { p_year: year }),
    ]);
  const pricesHref = `/entreprises/${company.id}/prix`;
  const quotesHref = `/entreprises/${company.id}/devis`;
  const signatory = company.signatory_name?.replace(/\s+/g, " ").trim() || null;
  const neighbors = (otherCompanies ?? []).map((c) => ({ name: c.name, override: c.mark_letters }));
  const letters = markLetters(company.name, company.mark_letters, neighbors);
  const defaultLetters = markLetters(company.name, null, neighbors);
  // La vitrine montre le sceau tel que le client le voit : companyCard le calcule sans les voisines (« FS », arbitrage du § 13.5).
  const clientLetters = markLetters(company.name, company.mark_letters);
  const material = materialFor(company.cfc_codes);
  const checklist = vitrineChecklist(company, { signer: signature?.signer_name ?? null, mail: mailSummary !== null });
  const vitrine = vitrineProgress(checklist);
  const wins = (wall ?? []).filter((w) => w.company_id === company.id);
  const wonAmount = wins.reduce((sum, w) => sum + Number(w.amount_ht), 0);

  const cells: CartoucheCell[] = [
    {
      label: "Vitrine",
      value: cellText(`${vitrine.done} sur ${vitrine.total}`),
      sub: vitrine.done === vitrine.total ? "Complète" : "à compléter",
      href: "#vitrine",
    },
    openQuotesCell(openQuotes),
    wins.length > 0
      ? {
          label: `Gagné en ${year}`,
          value: <Montant value={wonAmount} tax="HT" size="cartouche" round className={PHONE_VALUE} />,
          sub: `${formatCount(wins.length)} chantier${wins.length > 1 ? "s" : ""}`,
        }
      : { label: `Gagné en ${year}`, value: cellText("0"), sub: "Rien encore cette année" },
  ];

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageCartouche
        back={{ href: "/entreprises", label: "Entreprises" }}
        lead={<Sceau letters={letters} material={material} size={40} />}
        title={<span className="break-words">{company.name}</span>}
        meta={
          company.is_active ? undefined : (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted">
              <Badge>Inactive</Badge>
              Cette entreprise ne reçoit pas de projets.
            </p>
          )
        }
        help="Sa fiche sert à trier les projets et à rédiger ses offres."
        actions={
          <>
            <ButtonLink href={pricesHref} icon={<Calculator aria-hidden className="max-sm:hidden" />} className={PHONE_COMPACT}>
              Bibliothèque de prix
            </ButtonLink>
            <ButtonLink href={quotesHref} icon={<FileText aria-hidden className="max-sm:hidden" />} className={PHONE_COMPACT}>
              Devis sur plans
            </ButtonLink>
          </>
        }
        cells={cells}
        label="L'entreprise en bref"
      />

      <VitrineSection
        companyId={company.id}
        name={company.name}
        displayName={company.legal_name ?? company.name}
        letters={clientLetters}
        appLetters={letters}
        savedLetters={company.mark_letters}
        defaultLetters={defaultLetters}
        material={material}
        brandColor={company.brand_color}
        logoUrl={logoUrl}
        checklist={checklist}
        signature={{
          companyId: company.id,
          signatory,
          canEdit: admin,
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

      <CompanyForm company={company} action={updateCompany.bind(null, company.id)} submitLabel="Enregistrer" />

      <DocumentsSection companyId={company.id} />

      <div className="grid gap-6 lg:grid-cols-2 lg:gap-8">
        <Panel
          title="Bibliothèque de prix"
          description={
            priceCount
              ? `${formatCount(priceCount)} prix unitaire${priceCount > 1 ? "s" : ""}, utilisés par l'aide au chiffrage et les devis sur plans.`
              : "Aucun prix : importez votre liste pour que l'IA retrouve vos prix dans les séries de prix des appels d'offres."
          }
          action={
            <ButtonLink href={pricesHref} size="sm">
              {priceCount ? "Ouvrir la bibliothèque" : "Importer des prix"}
            </ButtonLink>
          }
          className="pb-5"
        />
        <Panel
          title="Devis sur plans"
          description={
            quoteCount
              ? `${formatCount(quoteCount)} devis établi${quoteCount > 1 ? "s" : ""} d'après des plans d'architecte.`
              : "Déposez des plans d'architecte : l'IA établit le devis avec vos prix."
          }
          action={
            <ButtonLink href={quotesHref} size="sm">
              {quoteCount === 0 ? "Créer un devis" : "Ouvrir les devis"}
            </ButtonLink>
          }
          className="pb-5"
        />
      </div>

      <LogoSection companyId={company.id} companyName={company.name} hasLogo={Boolean(company.logo_path)} previewUrl={logoUrl} />

      <Panel
        id="envoi"
        title="Envoi des e-mails"
        description={
          mailSummary
            ? <>Les offres validées partent de <span className="break-all text-fg-2">{mailSummary.smtp_user}</span> (Infomaniak), avec une copie dans votre boîte.</>
            : "Pas encore configuré. Les e-mails validés partiront de l'adresse Infomaniak ci-dessous, avec une copie dans votre boîte."
        }
        action={
          mailSummary ? (
            mailSummary.verified_at ? (
              <Badge tone="success" dot>
                Connexion vérifiée
              </Badge>
            ) : (
              <Badge tone="warning" dot>
                Connexion non vérifiée
              </Badge>
            )
          ) : (
            <Badge dot>Non configuré</Badge>
          )
        }
      >
        <MailSettingsForm
          summary={mailSummary}
          defaultEmail={company.email}
          defaultName={company.legal_name ?? company.name}
          action={saveMailSettings.bind(null, company.id)}
        />
      </Panel>

      <Panel
        title="Supprimer l'entreprise"
        description="Sa fiche, ses offres, ses documents, ses prix, ses devis et son logo sont effacés. Une confirmation vous est demandée."
        action={<DeleteCompanyButton action={deleteCompany.bind(null, company.id)} name={company.name} />}
        className="pb-5"
      />
    </div>
  );
}

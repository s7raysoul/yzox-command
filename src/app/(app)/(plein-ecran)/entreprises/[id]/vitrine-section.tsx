import { Check, ChevronRight, Circle, Globe } from "lucide-react";
import Link from "next/link";
import type { Material } from "@/brand/material";
import { Sceau } from "@/components/ui/sceau";
import { Repli } from "@/kit/repli";
import type { Tables } from "@/lib/database.types";
import type { AdresseDesDevis } from "@/quotes/adresse-actions";
import { signerMatches } from "@/quotes/presign";
import { saveCompanyMark } from "@/app/(app)/(coque)/entreprises/vitrine-actions";
import { LogoUpload } from "./logo-upload";
import { VitrineMarkForm } from "./vitrine-mark-form";
import { VitrineSignature, type VitrineSignatureData } from "./vitrine-signature";

// Ce que voient les clients (lot 7b) : ce que la page du devis et le PDF montrent de l'entreprise, et ce qu'il reste à
// compléter. Les 7 points et leur compte sont les mêmes qu'avant (vitrineChecklist, vitrineProgress), lus aussi par la liste.

type VitrineCompany = Pick<Tables<"companies">, "signatory_name" | "phone" | "email" | "uid_number" | "logo_path">;

const VITRINE_ITEMS = [
  { key: "signatory", label: "Qui signe", ou: "carte" },
  { key: "phone", label: "Téléphone", ou: "carte" },
  { key: "email", label: "E-mail", ou: "carte" },
  { key: "uid", label: "Numéro IDE", ou: "#administratif" },
  { key: "logo", label: "Logo", ou: "#logo", hint: "Sans logo, les initiales de l'entreprise figurent sur vos devis." },
  { key: "signature", label: "Signature à la main", ou: "#signature" },
  { key: "mail", label: "Envoi des e-mails", ou: "#envoi" },
] as const;

export type VitrineChecklist = Record<(typeof VITRINE_ITEMS)[number]["key"], boolean>;

function filled(value: string | null | undefined) {
  return Boolean(value?.trim());
}

/**
 * Les 7 points. La signature compte seulement si elle est celle du signataire actuel (sinon elle n'est plus utilisée) ;
 * l'envoi des e-mails, dès que des réglages existent (companiesWithMail).
 */
export function vitrineChecklist(company: VitrineCompany, extra: { signer: string | null; mail: boolean }): VitrineChecklist {
  return {
    signatory: filled(company.signatory_name),
    phone: filled(company.phone),
    email: filled(company.email),
    uid: filled(company.uid_number),
    logo: Boolean(company.logo_path),
    signature: extra.signer !== null && signerMatches(extra.signer, company.signatory_name),
    mail: extra.mail,
  };
}

/** Points faits sur les 7. */
export function vitrineProgress(checklist: VitrineChecklist): { done: number; total: number } {
  return { done: VITRINE_ITEMS.filter((item) => checklist[item.key]).length, total: VITRINE_ITEMS.length };
}

const SOUS_TITRE = "text-courant font-bold text-encre";

export function VitrineSection({
  companyId,
  name,
  displayName,
  letters,
  appLetters,
  savedLetters,
  defaultLetters,
  material,
  brandColor,
  logoUrl,
  hasLogo,
  checklist,
  progres,
  carteHref,
  adresseDevis = null,
  signature,
}: {
  companyId: string;
  name: string;
  /** Nom vu par le client (raison sociale, sinon nom). */
  displayName: string;
  /**
   * Lettres vues par le client (companyCard, sans les voisines : « FS ») ; appLetters : celles de l'application, avec les
   * voisines (« FSP ») ; savedLetters : celles choisies (null : calculées, defaultLetters).
   */
  letters: string;
  appLetters: string;
  savedLetters: string | null;
  defaultLetters: string;
  material: Material;
  brandColor: string | null;
  logoUrl: string | null;
  hasLogo: boolean;
  checklist: VitrineChecklist;
  progres: { done: number; total: number };
  carteHref: string;
  /** L'adresse des liens de devis (lot 10), réglée sur la carte ; null si elle n'a pas pu être lue. */
  adresseDevis?: AdresseDesDevis | null;
  signature: VitrineSignatureData;
}) {
  return (
    <Repli id="vitrine" titre="Ce que voient vos clients" apercu={progres.done === progres.total ? "Complet" : `${progres.done} sur ${progres.total}`}>
      <div className="space-y-5 px-[18px] pb-3">
        <p className="text-second text-encre-2">{`Sur la page d'un devis et sur le PDF, voici ce que vos clients voient de ${name}.`}</p>

        <div className="flex min-w-0 flex-col items-center gap-3 rounded-tuile bg-carte-2 px-5 py-5 text-center">
          {logoUrl ? (
            // Plaque blanche dans les deux modes : le logo est vu comme sur la page du client et le devis imprimé.
            <div className="inline-flex max-w-full rounded-[12px] bg-white p-3">
              {/* Lien signé temporaire du stockage privé : pas d'optimisation d'image pour lui. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={logoUrl} alt={`Logo de ${displayName}`} className="block h-auto max-h-16 w-auto max-w-full object-contain" />
            </div>
          ) : (
            <Sceau letters={letters} material={material} size={96} />
          )}
          <p className="max-w-full text-titre-carte font-bold [overflow-wrap:anywhere]">{displayName}</p>
        </div>

        {/* L'adresse des liens que le client reçoit : réglée sur la carte de l'entreprise (bloc « Adresse des devis »). */}
        <Link
          href={`${carteHref}#adresse-des-devis`}
          data-renvoi-adresse-devis
          className="-mx-1 flex min-h-14 items-center gap-3 rounded-champ bg-carte-2 px-3.5 py-2.5 text-courant hover:bg-filet"
        >
          <Globe aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
          <span className="min-w-0 flex-1">
            <span className="block font-bold">Adresse des liens de devis</span>
            <span className="block text-second text-encre-2 [overflow-wrap:anywhere]">{adresseDevis ? adresseDevis.phrase : "À voir sur la carte de l'entreprise."}</span>
          </span>
          <ChevronRight aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
        </Link>

        <ul className="space-y-0.5" aria-label="Ce qui figure sur vos devis">
          {VITRINE_ITEMS.map((item) => {
            const fait = checklist[item.key];
            const href = item.ou === "carte" ? carteHref : item.ou;
            return (
              <li key={item.key}>
                <Link href={href} className="-mx-1 flex min-h-12 items-start gap-3 rounded-champ px-1 py-2.5 hover:bg-carte-2/60">
                  <span aria-hidden className={fait ? "grid size-6 shrink-0 place-items-center rounded-full bg-action text-sur-action" : "grid size-6 shrink-0 place-items-center text-encre-3"}>
                    {fait ? <Check className="size-4 stroke-[3]" /> : <Circle className="size-5 stroke-2" />}
                  </span>
                  <span className="min-w-0 flex-1 text-courant">
                    <span className={fait ? "font-semibold" : "font-semibold text-encre-2"}>{item.label}</span>
                    <span className="sr-only">{fait ? " : fait" : " : à compléter"}</span>
                    {"hint" in item && !fait && <span className="block text-second text-encre-2">{item.hint}</span>}
                  </span>
                  {/* Chaque point mène là où il se règle : la flèche le dit (sans elle, les ronds vides passaient pour des cases). */}
                  <ChevronRight aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
                </Link>
              </li>
            );
          })}
        </ul>

        <section id="logo" aria-labelledby="vitrine-logo" className="scroll-mt-20 space-y-3 border-t border-filet pt-4">
          <div>
            <h3 id="vitrine-logo" className={SOUS_TITRE}>
              Logo des devis
            </h3>
            <p className="mt-0.5 text-second text-encre-2">En tête de vos devis, en PDF et en Excel. PNG ou JPEG, 2 Mo au plus.</p>
          </div>
          <LogoUpload companyId={companyId} companyName={name} hasLogo={hasLogo} previewUrl={logoUrl} />
        </section>

        <section aria-labelledby="vitrine-sceau" className="space-y-3 border-t border-filet pt-4">
          <div>
            <h3 id="vitrine-sceau" className={SOUS_TITRE}>
              Initiales et couleur
            </h3>
            {/* « Initiales », jamais « lettres » : dans l'application, une lettre est le courrier envoyé à un architecte. */}
            <p className="mt-0.5 text-second text-encre-2">Les initiales remplacent le logo quand il n&apos;y en a pas ; la couleur est celle des boutons de la page du devis.</p>
            {/* Initiales calculées : l'application distingue les voisines (« FSP »), la page du client garde les siennes (« FS »). */}
            {letters !== appLetters && <p className="mt-1 text-second text-encre-2">Sur la page du client, les initiales sont «&nbsp;{letters}&nbsp;» tant qu&apos;elles ne sont pas choisies ici.</p>}
          </div>
          <VitrineMarkForm action={saveCompanyMark.bind(null, companyId)} letters={savedLetters} defaultLetters={defaultLetters} material={material} brandColor={brandColor} />
        </section>

        <section id="signature" aria-labelledby="vitrine-signature" className="scroll-mt-20 space-y-3 border-t border-filet pt-4">
          <h3 id="vitrine-signature" className={SOUS_TITRE}>
            Signature à la main
          </h3>
          <VitrineSignature {...signature} />
        </section>
      </div>
    </Repli>
  );
}

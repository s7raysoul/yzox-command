import { Circle, CircleCheck } from "lucide-react";
import type { Material } from "@/brand/material";
import { Badge } from "@/components/ui/badge";
import { Panel } from "@/components/ui/panel";
import { Sceau } from "@/components/ui/sceau";
import type { Tables } from "@/lib/database.types";
import { signerMatches } from "@/quotes/presign";
import { saveCompanyMark } from "../vitrine-actions";
import { VitrineMarkForm } from "./vitrine-mark-form";
import { VitrineSignature, type VitrineSignatureData } from "./vitrine-signature";

// Vitrine client : ce que la page du devis et le PDF montrent de l'entreprise, et ce qu'il reste à compléter.

type VitrineCompany = Pick<Tables<"companies">, "signatory_name" | "phone" | "email" | "uid_number" | "logo_path">;

const VITRINE_ITEMS = [
  { key: "signatory", label: "Signataire", href: "#administratif" },
  { key: "phone", label: "Téléphone", href: "#coordonnees" },
  { key: "email", label: "E-mail", href: "#coordonnees" },
  { key: "uid", label: "N° IDE", href: "#administratif" },
  { key: "logo", label: "Logo", href: "#logo", hint: "Sinon, le sceau figure sur vos devis." },
  { key: "signature", label: "Signature manuscrite", href: "#signature" },
  { key: "mail", label: "Envoi des e-mails", href: "#envoi" },
] as const;

export type VitrineChecklist = Record<(typeof VITRINE_ITEMS)[number]["key"], boolean>;

function filled(value: string | null | undefined) {
  return Boolean(value?.trim());
}

/**
 * Les 7 points de la vitrine. La signature compte seulement si elle est celle du signataire actuel (sinon elle n'est plus
 * utilisée) ; l'envoi des e-mails, dès que des réglages existent (companiesWithMail).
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

/** Points faits sur les 7 : même compte pour la pastille de la liste et la case « Vitrine » de la fiche. */
export function vitrineProgress(checklist: VitrineChecklist): { done: number; total: number } {
  return { done: VITRINE_ITEMS.filter((item) => checklist[item.key]).length, total: VITRINE_ITEMS.length };
}

/** Pastille de la liste des entreprises : « Vitrine 3 sur 7 » (orange sous 5), « Vitrine complète » à 7. */
export function VitrineBadge({ checklist }: { checklist: VitrineChecklist }) {
  const { done, total } = vitrineProgress(checklist);
  if (done === total) return <Badge tone="success">Vitrine complète</Badge>;
  return (
    <Badge tone={done < 5 ? "warning" : "neutral"}>
      Vitrine {done} sur {total}
    </Badge>
  );
}

/** Panneau « Vitrine client » de la fiche, premier sous l'en-tête : aperçu, points à compléter, sceau et couleur, signature. */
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
  checklist,
  signature,
}: {
  companyId: string;
  name: string;
  /** Nom vu par le client (raison sociale, sinon nom). */
  displayName: string;
  /**
   * Lettres du sceau vu par le client (companyCard, sans les voisines : « FS ») ; appLetters : celles de l'application, avec
   * les voisines (« FSP ») ; savedLetters : celles choisies (null : calculées, defaultLetters).
   */
  letters: string;
  appLetters: string;
  savedLetters: string | null;
  defaultLetters: string;
  material: Material;
  brandColor: string | null;
  logoUrl: string | null;
  checklist: VitrineChecklist;
  signature: VitrineSignatureData;
}) {
  return (
    <Panel id="vitrine" title="Vitrine client" description={`Ce que vos clients et les architectes voient de ${name}.`}>
      <div className="space-y-6">
        <div className="grid gap-6 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] md:items-start">
          <div className="flex min-w-0 flex-col items-center gap-3 rounded-row bg-surface-2 px-5 py-6 text-center">
            {logoUrl ? (
              // Fond blanc dans les deux modes : le logo est vu comme sur la page du client et le devis imprimé.
              <div className="inline-flex max-w-full rounded-row bg-white p-3 ring-1 ring-line ring-inset">
                {/* Lien signé temporaire du stockage privé : pas d'optimisation d'image pour lui. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={logoUrl} alt={`Logo de ${displayName}`} className="block h-auto max-h-16 w-auto max-w-full object-contain" />
              </div>
            ) : (
              <Sceau letters={letters} material={material} size={96} />
            )}
            <p className="max-w-full font-display text-section break-words text-fg">{displayName}</p>
          </div>

          <ul className="min-w-0 space-y-0.5" aria-label="Points de la vitrine">
            {VITRINE_ITEMS.map((item) => {
              const done = checklist[item.key];
              return (
                <li key={item.key}>
                  <a
                    href={item.href}
                    className="-mx-2 flex min-h-(--control-h) items-start gap-3 rounded-control px-2 py-2 transition-colors hover:bg-surface-2"
                  >
                    {done ? (
                      <CircleCheck className="mt-px shrink-0 text-success" aria-hidden />
                    ) : (
                      <Circle className="mt-px shrink-0 text-faint" aria-hidden />
                    )}
                    <span className="min-w-0">
                      <span className="block text-fg">
                        {item.label}
                        <span className="sr-only">{done ? " : fait" : " : à compléter"}</span>
                      </span>
                      {"hint" in item && !done && <span className="block text-small text-muted">{item.hint}</span>}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        </div>

        <section className="space-y-4 border-t border-line pt-6" aria-labelledby="vitrine-sceau">
          <div>
            <h3 id="vitrine-sceau" className="font-display text-body font-semibold text-fg">
              Sceau et couleur
            </h3>
            {/* Lettres calculées : l'application distingue les voisines (« FSP »), la page du client garde les siennes (« FS »). */}
            {letters !== appLetters && (
              <p className="mt-1 text-small text-muted">
                Sur la page du client, le sceau porte « {letters} » tant que les lettres ne sont pas choisies ici.
              </p>
            )}
          </div>
          <VitrineMarkForm
            action={saveCompanyMark.bind(null, companyId)}
            letters={savedLetters}
            defaultLetters={defaultLetters}
            material={material}
            brandColor={brandColor}
          />
        </section>

        <section id="signature" className="scroll-mt-24 space-y-4 border-t border-line pt-6" aria-labelledby="vitrine-signature">
          <h3 id="vitrine-signature" className="font-display text-body font-semibold text-fg">
            Signature manuscrite
          </h3>
          <VitrineSignature {...signature} />
        </section>
      </div>
    </Panel>
  );
}

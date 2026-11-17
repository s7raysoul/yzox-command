"use client";

import { Download, TriangleAlert } from "lucide-react";
import { startTransition, useActionState, useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Bande } from "@/components/ui/bande";
import { Button, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { FormMessage, checkClass } from "@/components/ui/field";
import { formatAmount, formatQuantity } from "@/estimates/numbers";
import type { Confidence } from "@/estimates/positions";
import { PRIX_CHANGES_APRES_OUI, texteAEnregistrer, texteDuPrix } from "@/offres/bordereau-ecran";
import { usePrixGardes } from "@/app/(app)/_offre/prix-gardes";
import { updateEstimatePrices } from "@/app/(app)/_bordereau/estimate-actions";

/** Position allégée envoyée au navigateur (textes raccourcis). */
export type EstimateRow = {
  /** La clé stable du poste (feuille et ligne) : le prix saisi se rattache à elle, jamais au rang. */
  cle: string;
  row: number;
  position: string | null;
  designation: string;
  context: string | null;
  quantity: number;
  unit: string | null;
  itemLabel: string | null;
  unitPrice: number | null;
  total: number | null;
  confidence: Confidence | null;
  note: string | null;
  edited: boolean;
};

// Confiance de la lecture du prix : « Haute » est une lecture, pas un fait passé (pas de vert ni de coche) ; « Faible » est à vérifier.
const CONFIDENCE: Record<Confidence, { label: string; tone: BadgeTone }> = {
  haute: { label: "Haute", tone: "neutral" },
  moyenne: { label: "Moyenne", tone: "neutral" },
  faible: { label: "Faible", tone: "warning" },
};

// Prix unitaire dans le tableau : 40 px au doigt, 32 px sur ordinateur ; 16 px au téléphone (pas de zoom iOS).
const priceInputClass =
  "ml-auto block h-10 w-28 rounded-[8px] border border-line-strong bg-surface px-2 text-right text-base text-fg tabular-nums transition-colors " +
  "placeholder:text-muted hover:border-faint focus:border-accent focus:ring-[3px] focus:ring-accent/25 focus:outline-none pointer-fine:lg:h-8 lg:text-small";

/**
 * Tableau du chiffrage : prix unitaires modifiables, totaux recalculés par le serveur à l'enregistrement. Sur l'offre (lot 4,
 * `gardeEnQuittant`) : chaque prix se garde en quittant sa case (usePrixGardes), comme au téléphone, sans « Enregistrer les
 * prix » ; l'ancienne fiche (`/projets`) garde son formulaire, sans rien de changé.
 */
export function EstimateTable({
  estimateId,
  updatedAt,
  total,
  rows,
  gardeEnQuittant,
}: {
  estimateId: string;
  updatedAt: string;
  total: number | null;
  rows: EstimateRow[];
  /** Le mode de l'offre : chaque prix gardé en quittant sa case ; le compte rendu à relire après un oui. */
  gardeEnQuittant?: { compteRenduHref: string };
}) {
  const [state, formAction, pending] = useActionState(updateEstimatePrices.bind(null, estimateId), null);
  const [onlyMissing, setOnlyMissing] = useState(false);
  const g = usePrixGardes({ estimateId, lu: updatedAt, initiaux: rows.map((r) => ({ cle: r.cle, prix: r.unitPrice })) });
  const enQuittant = Boolean(gardeEnQuittant);
  // Le total d'une ligne : celui rendu par le dernier prix gardé ici, sinon celui de la lecture.
  const totalDe = (r: EstimateRow) => {
    const t = enQuittant ? g.totalLigne(r.cle) : undefined;
    return t === undefined ? r.total : t;
  };
  // Un poste a un prix : d'après le dernier prix gardé ici (son total de ligne n'est nul que sans prix), sinon la lecture.
  const priced = rows.filter((r) => {
    const t = enQuittant ? g.totalLigne(r.cle) : undefined;
    return t === undefined ? r.unitPrice !== null : t !== null;
  }).length;
  const matched = rows.filter((r) => r.itemLabel !== null).length;
  const missing = rows.length - priced;

  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        e.preventDefault();
        // Sur l'offre, rien ne s'envoie d'un bloc : chaque case se garde elle-même.
        if (enQuittant) return;
        const formData = new FormData(e.currentTarget);
        startTransition(() => formAction(formData));
      }}
      className="min-w-0 space-y-4"
    >
      {/* La date d'enregistrement du chiffrage affiché : s'il a été refait entre-temps, rien n'est écrit. */}
      <input type="hidden" name="lu" value={updatedAt} />
      <dl className="grid divide-y divide-line rounded-row border border-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="min-w-0 px-4 py-3">
          {/* Les deux comptes sous leur vrai nom, comme au téléphone (étape 9, N22). */}
          <dt className="text-small text-muted">Avec un prix</dt>
          {/* Le nombre en titre (condensé) ; la précision en texte courant, à sa largeur normale (étape 10). */}
          <dd className="mt-0.5 text-fg">
            <span className="font-display text-[22px] leading-8 tabular-nums">{priced}</span>
            <span className="block text-small leading-5 text-muted">{`sur ${rows.length}, dont ${matched} de la bibliothèque`}</span>
          </dd>
        </div>
        <div className="min-w-0 px-4 py-3">
          <dt className="text-small text-muted">Postes sans prix</dt>
          {/* Postes à chiffrer : le triangle « à vérifier », comme sur leurs lignes. */}
          <dd className="mt-0.5 flex items-center gap-1.5 font-display text-[22px] leading-8 text-fg tabular-nums">
            {missing > 0 && <TriangleAlert className="size-5 text-accent" aria-hidden />}
            {missing}
          </dd>
        </div>
        <div className="min-w-0 px-4 py-3">
          <dt className="text-small text-muted">Total des postes chiffrés</dt>
          <dd className="mt-0.5 font-display text-[22px] leading-8 text-fg tabular-nums">CHF {formatAmount((enQuittant ? g.total : null) ?? total ?? 0)}</dd>
        </div>
      </dl>

      {enQuittant && g.apresUnOui && (
        <p role="status" className="rounded-row bg-surface-2 px-4 py-3 font-medium text-fg">
          {PRIX_CHANGES_APRES_OUI}{" "}
          <a href={gardeEnQuittant!.compteRenduHref} className="underline underline-offset-4">
            Le relire
          </a>
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-fg-2">
          <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} className={checkClass} />
          Seulement les postes sans prix
        </label>
        <a href={`/api/estimations/${estimateId}/xlsx`} className={buttonClass({ variant: "secondary", size: "sm" })}>
          <Download aria-hidden />
          Télécharger la feuille de travail
        </a>
      </div>

      {/* Le tableau défile dans son cadre (horizontalement au téléphone), jamais la page. */}
      <div className="max-h-[70vh] overflow-auto rounded-row border border-line">
        <table className="w-full min-w-[56rem] text-small">
          <thead className="sticky top-0 z-10 bg-surface-2">
            <tr className="border-b border-line text-left whitespace-nowrap text-muted">
              <th scope="col" className="py-2.5 pr-2 pl-4 font-medium">
                Pos.
              </th>
              <th scope="col" className="px-2 py-2.5 font-medium">
                Désignation
              </th>
              <th scope="col" className="px-2 py-2.5 text-right font-medium">
                Qté
              </th>
              <th scope="col" className="px-2 py-2.5 font-medium">
                Unité
              </th>
              <th scope="col" className="px-2 py-2.5 text-right font-medium">
                Prix unitaire CHF
              </th>
              <th scope="col" className="px-2 py-2.5 text-right font-medium">
                Total CHF
              </th>
              <th scope="col" className="py-2.5 pr-4 pl-2 font-medium">
                Confiance
              </th>
            </tr>
          </thead>
          {/* Clé = date d'enregistrement : les champs reprennent les valeurs du serveur après chaque enregistrement. */}
          <tbody key={updatedAt} className="divide-y divide-line tabular-nums">
            {rows.map((r) => {
              const unpriced = r.unitPrice === null;
              return (
                <tr key={r.cle} className={cn("align-top", onlyMissing && !unpriced && "hidden")}>
                  {/* Ligne sans prix « à vérifier » : bande tiretée au bord et triangle (la bande est dans la cellule : une ligne de
                      tableau positionnée n'est pas lue partout). */}
                  <td className="relative py-2.5 pr-2 pl-4 whitespace-nowrap text-fg-2">
                    {unpriced && <Bande ton="verifier" />}
                    <span className="inline-flex items-center gap-1.5">
                      {unpriced && (
                        <>
                          <TriangleAlert className="size-3.5 shrink-0 text-accent" aria-hidden />
                          <span className="sr-only">Sans prix, </span>
                        </>
                      )}
                      {r.position ?? <span className="text-muted">l. {r.row}</span>}
                    </span>
                  </td>
                  {/* La désignation passe à la ligne, en entier (étape 4, G11). */}
                  <td className="min-w-64 px-2 py-2.5">
                    {r.context && <p className="line-clamp-1 text-micro text-muted">{r.context}</p>}
                    <p className="text-fg [overflow-wrap:anywhere]">{r.designation}</p>
                    {r.itemLabel && (
                      <p className="mt-0.5 line-clamp-2 text-micro text-muted">
                        Bibliothèque : {r.itemLabel}
                        {r.edited && " (prix modifié)"}
                      </p>
                    )}
                    {!r.itemLabel && r.edited && r.unitPrice !== null && <p className="mt-0.5 text-micro text-muted">Prix saisi à la main</p>}
                    {r.note && <p className={cn("mt-0.5 line-clamp-2 text-micro", unpriced ? "text-fg-2" : "text-muted")}>{r.note}</p>}
                  </td>
                  <td className="px-2 py-2.5 text-right whitespace-nowrap text-fg">{formatQuantity(r.quantity)}</td>
                  <td className="px-2 py-2.5 whitespace-nowrap text-fg-2">{r.unit ?? "—"}</td>
                  <td className="px-2 py-1.5 text-right">
                    {enQuittant ? (
                      <CasePrix r={r} g={g} />
                    ) : (
                      <input
                        name={`price_${r.cle}`}
                        inputMode="decimal"
                        aria-label={`Prix unitaire, poste ${r.position ?? `ligne ${r.row}`}`}
                        defaultValue={prixAffiche(r.unitPrice)}
                        placeholder="à chiffrer"
                        className={priceInputClass}
                      />
                    )}
                  </td>
                  <td className="px-2 py-2.5 text-right whitespace-nowrap text-fg">
                    {totalDe(r) === null ? <span className="text-faint">—</span> : formatAmount(totalDe(r)!)}
                  </td>
                  <td className="py-2 pr-4 pl-2 whitespace-nowrap">
                    {r.confidence ? <Badge tone={CONFIDENCE[r.confidence].tone}>{CONFIDENCE[r.confidence].label}</Badge> : <span className="text-faint">—</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {enQuittant ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          {/* Plus de « Enregistrer les prix » : seulement, pour les prix refusés, un appui qui les renvoie. */}
          {g.echecs.length > 0 ? (
            <Button type="button" variant="primary" onClick={g.renvoyer}>
              {texteAEnregistrer(g.echecs.length)}
            </Button>
          ) : (
            <p className="text-small text-muted">Chaque prix se garde dès que vous quittez sa case.</p>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <Button type="submit" variant="primary" loading={pending}>
              {pending ? "Enregistrement…" : "Enregistrer les prix"}
            </Button>
            {state?.message && !pending && (
              <span role="status" className="text-small text-success">
                {state.message}
              </span>
            )}
          </div>
          {state?.error && !pending && <FormMessage>{state.error}</FormMessage>}
        </>
      )}
    </form>
  );
}

/** La case d'un prix sur l'offre : gardée en quittant la case, son état dessous (« Enregistré », « Pas enregistré. … »). */
function CasePrix({ r, g }: { r: EstimateRow; g: ReturnType<typeof usePrixGardes> }) {
  const etat = g.etat(r.cle);
  return (
    <>
      <input
        inputMode="decimal"
        aria-label={`Prix unitaire, poste ${r.position ?? `ligne ${r.row}`}`}
        aria-invalid={etat?.sorte === "echec" || undefined}
        value={g.valeur(r.cle)}
        onChange={(e) => g.changer(r.cle, e.target.value)}
        onBlur={() => g.quitter(r.cle)}
        // Entrée garde le prix (sortie de la case), jamais un envoi du tableau entier.
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
        enterKeyHint="done"
        placeholder="à chiffrer"
        // Le bord rouge d'un prix refusé l'emporte sur celui de la case (cn n'enlève pas border-line-strong : vu au navigateur,
        // étape 16, le bord restait gris).
        className={cn(priceInputClass, etat?.sorte === "echec" && "border-danger!")}
      />
      {etat && (
        <p role={etat.sorte === "echec" ? "alert" : undefined} className={cn("mt-1 ml-auto max-w-56 text-right text-small font-medium", etat.sorte === "echec" ? "text-danger" : etat.sorte === "garde" ? "text-success" : "text-muted")}>
          {texteDuPrix(etat)}
        </p>
      )}
    </>
  );
}

/** « 2.80 » plutôt que « 2.8 » (deux décimales) ; un prix plus fin reste tel quel, pour ne jamais l'arrondir en enregistrant. */
export function prixAffiche(prix: number | null): string {
  if (prix === null) return "";
  return Number.isInteger(Math.round(prix * 100 * 1e6) / 1e6) ? prix.toFixed(2) : String(prix);
}

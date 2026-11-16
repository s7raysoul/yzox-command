"use client";

import { CircleAlert, FileText, Percent, ReceiptText } from "lucide-react";
import { useState, useTransition } from "react";
import { reglerCeDevis, type ResultatDevis } from "@/app/(app)/_devis/actions";
import { formatAmount, parseSwissNumber } from "@/estimates/numbers";
import { Bouton } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { Champ, ZoneTexte } from "@/kit/champ";
import { cn } from "@/kit/cn";
import { Ligne } from "@/kit/ligne";
import { Panneau } from "@/kit/panneau";
import { pourcentEcrit, type Remise } from "@/quotes/positions";
import { totaux, type Poste } from "./postes";
import type { DevisServeur } from "./types";

// « Pour ce devis » (lot 5, maquette écran 16) : rabais (pour cent ou montant), escompte (pour cent, jours), introduction,
// conditions propres et validité, par reglerCeDevis (une écriture, version relue). Vide : comme la fiche de l'entreprise. La
// feuille dit en mots simples ce que le client lira, avec la règle de calcul du serveur (quoteTotals).

export type Executer = (action: (confirme: boolean) => Promise<ResultatDevis>, succes: (r: ResultatDevis) => void) => Promise<string | null>;

const PUCE = "min-h-12 rounded-full px-4 text-courant font-semibold";
const RABAIS = ["3", "5", "10"] as const;

function nombre(t: string) {
  const n = parseSwissNumber(t.replace(/\s*%$/, ""));
  return n !== null && Number.isFinite(n) && n > 0 ? n : null;
}

/** La carte sur la page du devis : trois lignes, chacune dit ce qui est réglé (ou « comme la fiche de l'entreprise »). */
export function CartePourCeDevis({ devis, verrouille, onOuvrir }: { devis: DevisServeur; verrouille: boolean; onOuvrir: () => void }) {
  const r = devis.remise;
  const rabais = r.rabais ? (r.rabais.sorte === "pourcent" ? `Rabais ${pourcentEcrit(r.rabais.valeur)}` : `Rabais de CHF ${formatAmount(r.rabais.valeur)}`) : null;
  const escompte = r.escompte ? `escompte ${pourcentEcrit(r.escompte.pourcent)} à ${r.escompte.jours} jours` : null;
  const validite = devis.validiteJours ?? devis.entreprisePar.validiteJours;
  const ouvrir = verrouille ? undefined : onOuvrir;
  return (
    <Carte titre="Pour ce devis" className="[&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
      <Ligne
        pastille={<FileText />}
        titre="Introduction"
        sousTitre={devis.introduction ? `« ${devis.introduction.slice(0, 80)}${devis.introduction.length > 80 ? "…" : ""} »` : "Aucune : le devis commence par les postes"}
        onClick={ouvrir}
        fleche={!verrouille}
      />
      <Ligne pastille={<Percent />} titre="Rabais et escompte" sousTitre={[rabais, escompte].filter(Boolean).join(", ") || "Aucun"} onClick={ouvrir} fleche={!verrouille} />
      <Ligne
        pastille={<ReceiptText />}
        titre="Conditions et validité"
        sousTitreLong
        sousTitre={[devis.entreprisePar.paiement, devis.conditions || null, `valable ${validite} jours`]
          .flatMap((x) => (x ? [x.replace(/\s+/g, " ").trim().replace(/[.;,]+$/, "")] : []))
          .join(" · ")}
        onClick={ouvrir}
        fleche={!verrouille}
      />
    </Carte>
  );
}

/** La feuille : ce qui se règle, et ce que le client lira. */
export function PanneauPourCeDevis({
  ouvert,
  onFermer,
  devis,
  postes,
  version,
  executer,
  apres,
}: {
  ouvert: boolean;
  onFermer: () => void;
  devis: DevisServeur;
  postes: Poste[];
  version: () => number;
  executer: Executer;
  apres: (message: string) => void;
}) {
  const r = devis.remise;
  const [sorte, setSorte] = useState<"aucun" | "pourcent" | "montant">(r.rabais?.sorte ?? "aucun");
  const [valeur, setValeur] = useState(r.rabais ? String(r.rabais.valeur) : "");
  const [escompte, setEscompte] = useState(Boolean(r.escompte));
  const [pourcent, setPourcent] = useState(r.escompte ? String(r.escompte.pourcent) : "2");
  const [jours, setJours] = useState(r.escompte ? String(r.escompte.jours) : "10");
  const [introduction, setIntroduction] = useState(devis.introduction);
  const [conditions, setConditions] = useState(devis.conditions);
  const [validite, setValidite] = useState(devis.validiteJours ? String(devis.validiteJours) : "");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  // Ce que le client lira, calculé par la règle du serveur avec ce qui est tapé.
  const v = nombre(valeur);
  const remise: Remise = {
    rabais: sorte !== "aucun" && v !== null ? { sorte, valeur: v } : null,
    escompte: escompte && nombre(pourcent) !== null && nombre(jours) !== null ? { pourcent: nombre(pourcent)!, jours: Math.trunc(nombre(jours)!) } : null,
  };
  const t = totaux(postes, remise);
  const options = postes.some((p) => p.option);

  function enregistrer() {
    setErreur(null);
    const reglages = {
      rabais: sorte === "aucun" ? null : { sorte, valeur },
      escompte: escompte ? { pourcent, jours } : null,
      introduction,
      conditions,
      validiteJours: validite.trim() || null,
    };
    demarrer(async () => {
      const e = await executer(
        (confirme) => reglerCeDevis(devis.id, { version: version(), confirmeCorrection: confirme, ...reglages }),
        (res) => apres(res.message ?? "Devis mis à jour."),
      );
      if (e) setErreur(e);
    });
  }

  return (
    <Panneau
      ouvert={ouvert}
      onFermer={onFermer}
      verrouille={enCours}
      titre="Pour ce devis"
      intro={`Seulement pour le devis ${devis.numero} : la fiche de ${devis.entreprise} ne change pas.`}
      pied={
        <div className="flex flex-col gap-2">
          {erreur && (
            <p role="alert" className="flex items-start gap-1.5 text-second font-semibold text-erreur">
              <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
              {erreur}
            </p>
          )}
          <Bouton large enCours={enCours} onClick={enregistrer}>
            C&apos;est noté
          </Bouton>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <fieldset>
          <legend className="mx-1 mb-1.5 text-second font-semibold text-encre-2">Rabais</legend>
          <div className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={sorte === "aucun"} onClick={() => setSorte("aucun")} className={cn(PUCE, sorte === "aucun" ? "bg-encre text-fond" : "shadow-[inset_0_0_0_1.5px_var(--filet-fort)]")}>
              Aucun
            </button>
            {RABAIS.map((p) => {
              const pris = sorte === "pourcent" && valeur === p;
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={pris}
                  onClick={() => {
                    setSorte("pourcent");
                    setValeur(p);
                  }}
                  className={cn(PUCE, pris ? "bg-encre text-fond" : "shadow-[inset_0_0_0_1.5px_var(--filet-fort)]")}
                >
                  {p} %
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={sorte === "montant"}
              onClick={() => {
                setSorte("montant");
                setValeur("");
              }}
              className={cn(PUCE, sorte === "montant" ? "bg-encre text-fond" : "shadow-[inset_0_0_0_1.5px_var(--filet-fort)]")}
            >
              Montant
            </button>
          </div>
          {sorte !== "aucun" && (
            <Champ
              label={sorte === "pourcent" ? "Rabais en %" : "Rabais en CHF"}
              inputMode="decimal"
              value={valeur}
              onChange={(e) => setValeur(e.target.value)}
              placeholder={sorte === "pourcent" ? "5" : "200"}
              className="mt-2.5"
            />
          )}
          {sorte === "pourcent" && options && (
            <p className="mx-1 mt-1.5 text-second text-encre-2">
              Un rabais en pour cent porte aussi sur les options que le client coche en signant. À vous de dire si cela vous convient.
            </p>
          )}
        </fieldset>

        <button
          type="button"
          role="switch"
          aria-checked={escompte}
          onClick={() => setEscompte((e) => !e)}
          className="flex min-h-16 w-full items-center gap-3.5 rounded-champ px-1 text-left hover:bg-carte-2/60"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-[17px] font-bold">Escompte</span>
            <span className="block text-second text-encre-2">Écrit sous le total : un montant plus bas s&apos;il paie vite. Le total ne change pas.</span>
          </span>
          <span aria-hidden className={cn("relative h-8 w-13 shrink-0 rounded-full transition-colors", escompte ? "bg-action" : "bg-filet-fort")}>
            <span className={cn("absolute top-[3px] size-[26px] rounded-full bg-white shadow transition-[left]", escompte ? "left-[23px]" : "left-[3px]")} />
          </span>
        </button>
        {escompte && (
          <div className="-mt-2 grid grid-cols-2 gap-3">
            <Champ label="Escompte en %" inputMode="decimal" value={pourcent} onChange={(e) => setPourcent(e.target.value)} />
            <Champ label="Payé dans (jours)" inputMode="numeric" value={jours} onChange={(e) => setJours(e.target.value)} />
          </div>
        )}

        <div className="rounded-tuile bg-carte-2 px-4 py-3 text-courant">
          <p className="text-second font-bold text-encre-2">Le client lira</p>
          <dl className="mt-1.5 grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5">
            {t.rabais > 0 && (
              <>
                <dt>Total des travaux</dt>
                <dd className="text-right">{formatAmount(t.travaux)}</dd>
                <dt>{remise.rabais?.sorte === "pourcent" ? `Rabais ${pourcentEcrit(remise.rabais.valeur)}` : "Rabais"}</dt>
                <dd className="text-right">−{formatAmount(t.rabais)}</dd>
              </>
            )}
            <dt>Total hors TVA</dt>
            <dd className="text-right">{formatAmount(t.net)}</dd>
            <dt className="font-bold">Total TVA comprise</dt>
            <dd className="text-right font-bold">CHF {formatAmount(t.gross)}</dd>
          </dl>
          {t.escompte && (
            <p className="mt-1.5 text-second">
              Escompte {pourcentEcrit(t.escompte.pourcent)} si payé dans les {t.escompte.jours} jours : <span className="whitespace-nowrap">CHF {formatAmount(t.escompte.apres)}</span>
            </p>
          )}
          {t.missing > 0 && <p className="mt-1.5 text-second text-presse">Sans les postes qui n&apos;ont pas encore de prix.</p>}
        </div>

        <ZoneTexte
          label="Introduction (facultatif)"
          value={introduction}
          maxLength={2000}
          onChange={(e) => setIntroduction(e.target.value)}
          placeholder="Madame, Monsieur, suite à notre visite…"
          aide="Au-dessus des postes, sur la page du client et sur le PDF."
        />
        <div>
          {devis.entreprisePar.paiement && (
            <p className="mx-1 mb-1.5 text-second text-encre-2">
              Déjà sur chaque devis (fiche de {devis.entreprise}) : « {devis.entreprisePar.paiement} »
            </p>
          )}
          <ZoneTexte
            label="Conditions de ce devis (facultatif)"
            value={conditions}
            maxLength={2000}
            onChange={(e) => setConditions(e.target.value)}
            placeholder="Acompte de 30 % à la commande."
            aide="Sous les totaux, après les conditions de la fiche."
            className="[&_textarea]:min-h-24"
          />
          <div className="mt-2 flex flex-wrap gap-2">
            {["Acompte de 30 % à la commande.", "Échafaudage non compris."].map((phrase) => (
              <button
                key={phrase}
                type="button"
                onClick={() => setConditions((c) => (c.includes(phrase) ? c : `${c.trim()}${c.trim() ? "\n" : ""}${phrase}`))}
                className={cn(PUCE, "shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2")}
              >
                + {phrase.replace(/\.$/, "")}
              </button>
            ))}
          </div>
        </div>
        <Champ
          label="Valable (jours)"
          inputMode="numeric"
          value={validite}
          onChange={(e) => setValidite(e.target.value)}
          placeholder={String(devis.entreprisePar.validiteJours)}
          aide={`À compter du jour où il part. Vide : ${devis.entreprisePar.validiteJours} jours, comme la fiche.`}
        />
      </div>
    </Panneau>
  );
}

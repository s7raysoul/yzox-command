"use client";

import { ChevronDown, Pencil, ReceiptSwissFranc, Trash2 } from "lucide-react";
import type { LienVu } from "@/achats/poste-materiel";
import { ACCUEIL_PRIX, MaterielDuPrixPose } from "@/app/(app)/_poste-materiel/materiel-du-prix";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useId, useState, useTransition } from "react";
import { formatAmount } from "@/estimates/numbers";
import { Bouton } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import { Champ, ZoneTexte } from "@/kit/champ";
import { Ligne } from "@/kit/ligne";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { SousTitreGroupe } from "@/kit/tuile";
import { Avis } from "@/app/(app)/_outils/avis";
import { marquer, retourDe, type Marque } from "@/app/(app)/_outils/ouverture";
import { compte } from "@/app/(app)/_outils/textes";
import { deletePriceItem, savePriceItem } from "./actions";
import type { GroupePrix, Prix } from "./groupes";

type Retour = { error?: string; message?: string } | null;

/**
 * Champs d'un prix, communs à l'ajout et à la modification (mêmes noms qu'avant : l'action les lit tels quels). La désignation
 * est une zone de texte : elle se lit en entier (l'action ramène les retours à la ligne à des espaces). Le curseur ne s'y pose
 * qu'à l'ajout : un prix ouvert pour être lu n'ouvre pas le clavier du téléphone par-dessus.
 */
export function ChampsPrix({ prix }: { prix?: Prix }) {
  return (
    <div className="space-y-4">
      <ZoneTexte
        label="Désignation"
        name="designation"
        required
        maxLength={500}
        rows={4}
        defaultValue={prix?.designation ?? ""}
        autoComplete="off"
        data-autofocus={prix ? undefined : true}
      />
      <div className="grid grid-cols-2 gap-3">
        <Champ label="Code CFC" name="cfc" maxLength={30} defaultValue={prix?.cfc ?? ""} placeholder="281.1" autoComplete="off" />
        <Champ label="Unité" name="unit" maxLength={20} defaultValue={prix?.unit ?? ""} placeholder="m2" autoComplete="off" />
      </div>
      <Champ label="Prix unitaire (CHF)" name="unit_price" required inputMode="decimal" defaultValue={prix ? String(prix.unit_price) : ""} placeholder="45.50" autoComplete="off" />
      <Champ label="Notes (facultatif)" name="notes" maxLength={1000} defaultValue={prix?.notes ?? ""} autoComplete="off" />
    </div>
  );
}

/** Sous la désignation : le code et les notes, puis le matériel relié, au reçu (« Matériel : Fermacell 12,5mm Art 71324 »). */
function sousTitrePrix(texte: string | undefined, lien: LienVu | undefined): React.ReactNode {
  if (!lien) return texte;
  return (
    <>
      {texte && <span className="block">{texte}</span>}
      <span className="inline-flex items-center gap-1.5">
        <ReceiptSwissFranc aria-hidden className="size-4 shrink-0 stroke-2" />
        {`Matériel : ${lien.article.designation ?? "un article"}${lien.etat === "a_confirmer" ? " (à reconfirmer)" : ""}`}
      </span>
    </>
  );
}

/** Le prix d'une ligne : « 45.50 » et « CHF le m2 ». */
function sousLePrix(unite: string | null) {
  return unite ? `CHF le ${unite}` : "CHF";
}

/**
 * La liste des prix d'une entreprise (lot 7b), rangée par code CFC : une ligne par prix (désignation, code, prix et unité). Un
 * appui ouvre le prix dans un panneau, pour le modifier ou le supprimer : savePriceItem et deletePriceItem, telles quelles
 * (une confirmation avant de supprimer, comme avant). Un seul panneau pour toute la liste.
 */
export function ListePrix({ groupes, replie = false, liens = {} }: { groupes: GroupePrix[]; replie?: boolean; liens?: Readonly<Record<string, LienVu>> }) {
  const [ouvert, setOuvert] = useState<Prix | null>(null);
  // Chapitres ouverts (liste repliée) : tous fermés à l'arrivée, chacun s'ouvre et se ferme d'un appui.
  const [ouverts, setOuverts] = useState<ReadonlySet<string>>(() => new Set());
  const idBase = useId();
  const basculer = (cle: string) =>
    setOuverts((prev) => {
      const suite = new Set(prev);
      if (suite.has(cle)) suite.delete(cle);
      else suite.add(cle);
      return suite;
    });
  const [cle, setCle] = useState(0);
  const [erreurSuppression, setErreurSuppression] = useState<string | null>(null);
  const [suppression, startSuppression] = useTransition();
  const router = useRouter();
  const montrer = useMessage();
  // Le retour est marqué de l'ouverture du panneau (cle) : l'erreur d'un prix ne s'affiche jamais sous un autre.
  const [etatMarque, formAction, enCours] = useActionState<Marque<NonNullable<Retour>> | null, FormData>(async (prev, formData) => {
    if (!ouvert) return prev;
    const rendu = await savePriceItem(ouvert.id, prev, formData);
    if (!rendu?.error) {
      setOuvert(null);
      montrer(rendu?.message ?? "Prix enregistré.");
      router.refresh();
    }
    return marquer(rendu, cle);
  }, null);
  const etat = retourDe(etatMarque, cle);

  function supprimer(prix: Prix) {
    if (!confirm(`Supprimer « ${prix.designation.slice(0, 80)} » de vos prix ?`)) return;
    setErreurSuppression(null);
    startSuppression(async () => {
      const rendu = await deletePriceItem(prix.id).catch(() => ({ error: "Suppression impossible. Réessayez.", message: undefined }));
      if (rendu.error) return setErreurSuppression(rendu.error);
      setOuvert(null);
      montrer(rendu.message ?? "Prix supprimé.");
      router.refresh();
    });
  }

  const lignes = (g: GroupePrix) =>
    g.prix.map((p) => (
      <Ligne
        key={p.id}
        onClick={() => {
          setCle((k) => k + 1);
          setErreurSuppression(null);
          setOuvert(p);
        }}
        titre={p.designation}
        titreSurDeuxLignes
        // Le code n'est redit que s'il précise celui du chapitre (« 227.1 » sous « 227 Peinture extérieure »). Un prix relié à son
        // matériel (lot « poste-materiel ») le dit sur une ligne au reçu.
        sousTitre={sousTitrePrix([p.cfc && p.cfc.trim() !== g.cle && `CFC ${p.cfc}`, p.notes].filter(Boolean).join(", ") || undefined, liens[p.id])}
        chiffre={formatAmount(Number(p.unit_price))}
        sousChiffre={sousLePrix(p.unit)}
      />
    ));

  return (
    <>
      {replie
        ? groupes.map((g) => {
            const visible = ouverts.has(g.cle);
            const idListe = `${idBase}-${g.cle || "sans-code"}`;
            return (
              <section key={g.cle} aria-label={g.titre} className="border-t border-filet first:border-t-0">
                <h3>
                  <button
                    type="button"
                    aria-expanded={visible}
                    aria-controls={idListe}
                    onClick={() => basculer(g.cle)}
                    className="flex min-h-14 w-full items-center gap-3 px-[18px] py-2.5 text-left hover:bg-carte-2/60 focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus"
                  >
                    <span className="min-w-0 flex-1 text-courant leading-[1.3] font-semibold [overflow-wrap:anywhere]">{g.titre}</span>
                    <span className="shrink-0 text-second font-semibold text-encre-2">{compte(g.prix.length, "prix", "prix")}</span>
                    <ChevronDown aria-hidden className={cn("size-5 shrink-0 stroke-2 text-encre-2 transition-transform motion-reduce:transition-none", visible && "rotate-180")} />
                  </button>
                </h3>
                {/* Les lignes d'un chapitre ne sont dessinées qu'ouvert : la page reste légère au téléphone. */}
                <div id={idListe} hidden={!visible}>
                  {visible && lignes(g)}
                </div>
              </section>
            );
          })
        : groupes.map((g) => (
            <section key={g.cle} aria-label={g.titre}>
              <SousTitreGroupe className="flex justify-between gap-3 pt-3">
                <span className="min-w-0">{g.titre}</span>
                <span className="shrink-0 font-semibold">{g.prix.length}</span>
              </SousTitreGroupe>
              {lignes(g)}
            </section>
          ))}

      <Panneau ouvert={ouvert !== null} onFermer={() => setOuvert(null)} verrouille={enCours || suppression} titre="Modifier le prix" accueille={ACCUEIL_PRIX}>
        {ouvert && (
          <form
            key={cle}
            action={formAction}
            // Soumission manuelle : React ne vide pas les champs quand l'enregistrement échoue.
            onSubmit={(e) => {
              e.preventDefault();
              const formData = new FormData(e.currentTarget);
              startTransition(() => formAction(formData));
            }}
            className="space-y-4"
          >
            <ChampsPrix prix={ouvert} />
            {/* Son matériel, pris dans les prix d'achat : gris et à part, jamais dans les champs du prix. */}
            <MaterielDuPrixPose posteId={ouvert.id} designation={ouvert.designation} unite={ouvert.unit} lien={liens[ouvert.id] ?? null} onChange={() => router.refresh()} />
            {etat?.error && !enCours && <Avis ton="erreur">{etat.error}</Avis>}
            {erreurSuppression && !suppression && <Avis ton="erreur">{erreurSuppression}</Avis>}
            <Bouton type="submit" large icone={Pencil} enCours={enCours} disabled={suppression}>
              {enCours ? "Enregistrement…" : "Enregistrer le prix"}
            </Bouton>
            <Bouton variante="discret" large icone={Trash2} enCours={suppression} disabled={enCours} onClick={() => supprimer(ouvert)}>
              {suppression ? "Suppression…" : "Supprimer ce prix"}
            </Bouton>
          </form>
        )}
      </Panneau>
    </>
  );
}

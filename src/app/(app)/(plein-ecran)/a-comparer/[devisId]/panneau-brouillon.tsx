"use client";

import { CircleAlert, FilePlus2, List, Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Bouton, BoutonLien } from "@/kit/bouton";
import { Champ } from "@/kit/champ";
import { Panneau } from "@/kit/panneau";
import { preparerMonDevis } from "../../../_devis-a-comparer-ecrans/appels";
import type { LigneEcran } from "../../../_devis-a-comparer-ecrans/ecran";
import { useVerrou } from "@/app/(app)/_devis-a-comparer-ecrans/verrou";

// « Préparer mon devis » (décision du patron du 11.12.2026) : un brouillon avec SES postes et SES prix, la quantité du devis
// reçu ; rien n'est recopié de leur texte, rien n'est envoyé. S'il reste des lignes à compléter, le panneau les dit avant
// d'ouvrir l'éditeur ; sinon l'éditeur s'ouvre tout de suite.

export function PanneauBrouillon({ comparaisonId, lignes, chantier, entreprise, fermer }: { comparaisonId: string; lignes: LigneEcran[]; chantier: string | null; entreprise: string; fermer: () => void }) {
  const router = useRouter();
  const [titre, setTitre] = useState("");
  const { enCours, prendre, rendre } = useVerrou();
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<{ adresse: string; aCompleter: { rang: number; raison: string }[] } | null>(null);

  async function creer() {
    if (enCours) return;
    if (!prendre()) return;
    setErreur(null);
    const r = await preparerMonDevis(comparaisonId, titre.trim() || undefined).catch(() => ({ error: "Pas de réseau : rien n'est créé, réessayez." }));
    rendre();
    if ("error" in r) return setErreur(r.error);
    if (r.aCompleter.length === 0) return router.push(r.adresse);
    setFait({ adresse: r.adresse, aCompleter: r.aCompleter });
  }

  const prevision = previsionDuBrouillon(lignes);
  const rien = prevision.postes + prevision.saisis === 0;
  const designation = (rang: number) => lignes.find((l) => l.rang === rang)?.leur.designation ?? `Ligne ${rang + 1}`;

  return (
    <Panneau
      ouvert
      onFermer={fermer}
      titre={fait ? "Votre brouillon est prêt" : "Préparer mon devis"}
      intro={
        fait ? (
          `${fait.aCompleter.length === 1 ? "1 ligne reste" : `${fait.aCompleter.length} lignes restent`} à compléter dans votre devis.`
        ) : (
          <>
            {chantier ? (
              <>
                Pour <strong className="text-encre">{chantier}</strong>, avec
              </>
            ) : (
              "Avec"
            )}{" "}
            vos postes et vos prix de <strong className="text-encre">{entreprise}</strong>.
          </>
        )
      }
      verrouille={enCours}
      pied={
        fait ? (
          <BoutonLien href={fait.adresse} icone={FilePlus2} large>
            Ouvrir mon devis
          </BoutonLien>
        ) : (
          <div className="space-y-2">
            {erreur && (
              <p role="alert" className="px-1 text-second font-semibold text-erreur">
                {erreur}
              </p>
            )}
            {!rien && (
              <Bouton icone={FilePlus2} large enCours={enCours} onClick={() => void creer()}>
                {enCours ? "Création…" : "Créer le brouillon"}
              </Bouton>
            )}
            <Bouton variante="secondaire" large onClick={fermer}>
              {rien ? "Fermer" : "Pas maintenant"}
            </Bouton>
            <p className="px-1 text-center text-second text-encre-2">Rien n&apos;est envoyé : vous relisez avant tout envoi.</p>
          </div>
        )
      }
    >
      {fait ? (
        <ul className="space-y-2.5">
          {fait.aCompleter.map((x) => (
            <li key={x.rang} className="flex items-start gap-2.5 rounded-champ bg-presse-fond px-3.5 py-3">
              <CircleAlert aria-hidden className="mt-0.5 size-[18px] shrink-0 text-presse" />
              <span className="min-w-0 text-second [overflow-wrap:anywhere]">
                <span className="block font-semibold text-encre">{designation(x.rang)}</span>
                <span className="text-encre-2">{x.raison}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="space-y-4">
          <ul className="divide-y divide-filet rounded-tuile bg-carte-2">
            {[
              { icone: List, n: prevision.postes, un: "ligne avec un de vos postes", plusieurs: "lignes avec un de vos postes", detail: "Vos désignations, vos prix posés", ton: "neutre" as const },
              { icone: Pencil, n: prevision.saisis, un: "prix tapé ici", plusieurs: "prix tapés ici", detail: "Repris avec vos mots", ton: "neutre" as const },
              { icone: CircleAlert, n: prevision.aCompleter, un: "ligne à compléter", plusieurs: "lignes à compléter", detail: "Pas encore de poste chez vous", ton: "presse" as const },
            ].map((x) => (
              <li key={x.un} className="flex items-center gap-3 px-3.5 py-2.5">
                <span aria-hidden className={x.ton === "presse" && x.n > 0 ? "grid size-10 shrink-0 place-items-center rounded-full bg-presse-fond text-presse" : "grid size-10 shrink-0 place-items-center rounded-full bg-carte text-encre"}>
                  <x.icone className="size-5 stroke-2" />
                </span>
                <span className="min-w-0 text-courant">
                  <span className="block font-bold">
                    {x.n} {x.n <= 1 ? x.un : x.plusieurs}
                  </span>
                  <span className="block text-second text-encre-2">{x.detail}</span>
                </span>
              </li>
            ))}
          </ul>
          {rien && (
            <p className="rounded-champ bg-presse-fond px-3.5 py-3 text-second font-semibold text-presse">
              Aucune ligne ne peut encore devenir un poste de votre devis : donnez vos prix, ou choisissez vos postes, d&apos;abord.
            </p>
          )}
          <p className="text-courant text-encre-2">
            Les désignations sont les vôtres : rien n&apos;est recopié du devis reçu. Les quantités sont reprises ; vous les vérifiez dans le devis.
          </p>
          {!rien && <Champ label="Titre du devis (facultatif)" autoComplete="off" value={titre} onChange={(e) => setTitre(e.target.value)} aide={chantier ? "Sinon, le titre du chantier." : "Sinon, la nature des travaux."} />}
        </div>
      )}
    </Panneau>
  );
}

/**
 * Ce que le brouillon prendra, annoncé avant de le créer (un aperçu ; le serveur fait foi et dit lui-même ce qui reste à
 * compléter après) : les lignes avec un de ses postes (trouvé, choisi ou composé), les prix qu'il a tapés, et le reste (sans
 * poste chez lui) ; les déductions et les lignes sans prix chez eux ne comptent pas.
 */
export function previsionDuBrouillon(lignes: readonly LigneEcran[]): { postes: number; saisis: number; aCompleter: number } {
  let postes = 0;
  let saisis = 0;
  let aCompleter = 0;
  for (const l of lignes) {
    if (l.sorte === "deduction" || l.leur.prixNet === null || l.leur.prixNet <= 0) continue;
    if (l.vous?.trace === "saisi") saisis++;
    else if (l.vous && l.etat === "comparee") postes++;
    else aCompleter++;
  }
  return { postes, saisis, aCompleter };
}

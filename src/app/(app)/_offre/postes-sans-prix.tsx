"use client";

import { RotateCw } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { formatQuantity } from "@/estimates/numbers";
import { BarreActions } from "@/kit/barre-actions";
import { Bouton } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import type { PosteVu } from "@/offres/bordereau";
import { doitGarderLePrix, PRIX_CHANGES_APRES_OUI, texteAEnregistrer, texteDuPrix, texteQuitter, type EtatDuPrix } from "@/offres/bordereau-ecran";
import { formatChf } from "@/offers/outcomes";
import { enregistrerPrix } from "@/app/(app)/(coque)/projets/[id]/estimate-actions";

// Les postes sans prix, chiffrés sur place (dernier tour du lot 4) : chaque prix se garde en quittant sa case, sans
// « Enregistrer » (enregistrerPrix du développeur : un prix à la fois, la ligne et le total recalculés). La version rendue se
// repasse au prix suivant ; les envois partent l'un après l'autre. Un prix tapé se garde aussi après un court arrêt de la frappe :
// le « retour » du téléphone ne fait plus rien perdre. Sous chaque case, son état (« Enregistré », « Pas enregistré. … ») ; la
// barre du bas ne reste que pour ce qui a échoué. Après un oui sur une feuille du bordereau : le compte rendu est à relire.

/** Un arrêt de la frappe : le prix tapé se garde sans attendre la sortie de la case. */
const PAUSE_MS = 1500;

export function PostesSansPrix({
  estimateId,
  lu,
  postes,
  compteRenduHref,
}: {
  estimateId: string;
  /** La version du chiffrage affiché (sa date d'enregistrement) : la première repassée à enregistrerPrix. */
  lu: string;
  postes: PosteVu[];
  /** « Voici où iront vos prix » : le compte rendu à relire après un oui. */
  compteRenduHref: string;
}) {
  // La liste de l'arrivée, figée : un poste chiffré ici reste à l'écran avec « Enregistré » (la page relue ne le compte plus).
  const [liste] = useState(postes);
  const [valeurs, setValeurs] = useState<Record<string, string>>({});
  const [etats, setEtats] = useState<Record<string, EtatDuPrix>>({});
  const [apresUnOui, setApresUnOui] = useState(false);
  const [total, setTotal] = useState<number | null>(null);

  // Lus au moment de l'envoi (jamais une valeur de rendu périmée) : la version, le dernier texte gardé et le prix connu de chaque
  // poste, ceux qui attendent leur tour, la file des envois.
  const version = useRef(lu);
  const valeursRef = useRef<Record<string, string>>({});
  const gardes = useRef<Record<string, string>>({});
  const avant = useRef<Record<string, number | null>>({});
  const enFile = useRef<Set<string>>(new Set());
  const file = useRef<Promise<void>>(Promise.resolve());
  const minuteurs = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const derniers = useRef<Record<string, EtatDuPrix>>({});

  function garder(cle: string) {
    clearTimeout(minuteurs.current[cle]);
    if (enFile.current.has(cle) || !doitGarderLePrix(valeursRef.current[cle] ?? "", gardes.current[cle])) return;
    enFile.current.add(cle);
    setEtats((e) => ({ ...e, [cle]: { sorte: "envoi" } }));
    file.current = file.current.then(async () => {
      enFile.current.delete(cle);
      const valeur = (valeursRef.current[cle] ?? "").trim();
      // Revenu au texte déjà gardé pendant l'attente : rien à envoyer, l'état d'avant revient.
      if (!doitGarderLePrix(valeur, gardes.current[cle])) {
        const precedent = derniers.current[cle];
        setEtats((e) => {
          const { [cle]: _retire, ...reste } = e;
          void _retire;
          return precedent ? { ...reste, [cle]: precedent } : reste;
        });
        return;
      }
      let r: Awaited<ReturnType<typeof enregistrerPrix>>;
      try {
        r = await enregistrerPrix(estimateId, cle, valeur, avant.current[cle] ?? null, version.current);
      } catch {
        r = { error: "Pas de réseau : réessayez." };
      }
      if ("error" in r) {
        setEtats((e) => ({ ...e, [cle]: { sorte: "echec", raison: r.error } }));
        return;
      }
      version.current = r.version;
      gardes.current[cle] = valeur;
      avant.current[cle] = r.prix;
      setTotal(r.total);
      if (r.apresUnOui) setApresUnOui(true);
      const garde: EtatDuPrix = { sorte: "garde", totalLigne: r.totalLigne !== null && r.prix !== null ? formatChf(r.totalLigne) : null };
      derniers.current[cle] = garde;
      setEtats((e) => ({ ...e, [cle]: garde }));
      // Tapé de nouveau pendant l'envoi : le texte d'après part à son tour.
      if (doitGarderLePrix(valeursRef.current[cle] ?? "", valeur)) garder(cle);
    });
  }

  const echecs = Object.entries(etats).filter(([, e]) => e.sorte === "echec").map(([cle]) => cle);

  // Ce qui serait perdu en quittant : un prix tapé ni gardé ni en route, ou refusé. Un envoi en route se termine (la demande est
  // partie) ; seule la fermeture de la page peut l'arrêter, d'où la question du navigateur aussi pendant un envoi.
  useEffect(() => {
    const perdus = () =>
      Object.keys(valeursRef.current).filter((cle) => !enFile.current.has(cle) && doitGarderLePrix(valeursRef.current[cle] ?? "", gardes.current[cle])).length;
    const avantDeFermer = (e: BeforeUnloadEvent) => {
      if (perdus() === 0 && enFile.current.size === 0) return;
      e.preventDefault();
      e.returnValue = "";
    };
    const lien = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!a || a.getAttribute("target") === "_blank" || a.hasAttribute("download")) return;
      const n = perdus();
      if (n > 0 && !window.confirm(texteQuitter(n))) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const minuteursEnCours = minuteurs.current;
    window.addEventListener("beforeunload", avantDeFermer);
    document.addEventListener("click", lien, true);
    return () => {
      window.removeEventListener("beforeunload", avantDeFermer);
      document.removeEventListener("click", lien, true);
      for (const t of Object.values(minuteursEnCours)) clearTimeout(t);
    };
  }, []);

  function changer(cle: string, v: string) {
    valeursRef.current = { ...valeursRef.current, [cle]: v };
    setValeurs(valeursRef.current);
    // Une case refusée qu'on retouche : son refus ne vaut plus, elle repart à la prochaine sortie (ou après l'arrêt de la frappe).
    if (etats[cle]?.sorte === "echec") setEtats((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== cle)));
    clearTimeout(minuteurs.current[cle]);
    minuteurs.current[cle] = setTimeout(() => garder(cle), PAUSE_MS);
  }

  if (liste.length === 0) return null;
  return (
    <div>
      {apresUnOui && (
        <p role="status" className="mb-3 rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">
          {PRIX_CHANGES_APRES_OUI}{" "}
          <Link href={compteRenduHref} className="underline underline-offset-4">
            Le relire
          </Link>
        </p>
      )}
      <ul className="rounded-carte bg-carte shadow-carte">
        {liste.map((p) => {
          const etat = etats[p.cle];
          return (
            <li key={p.cle} className="border-b border-filet px-[18px] py-2.5 last:border-b-0">
              <p className="text-courant font-semibold">{[p.position, p.designation].filter(Boolean).join(" · ")}</p>
              <div className="mt-1 flex items-center justify-between gap-3">
                <span className="text-second text-encre-2">{`${formatQuantity(p.quantity)} ${p.unit ?? ""}`.trim()}</span>
                <label className="flex items-center gap-2">
                  <span className="sr-only">{`Prix unitaire de ${p.position ?? `la ligne ${p.row}`}`}</span>
                  <input
                    inputMode="decimal"
                    placeholder="Prix CHF"
                    value={valeurs[p.cle] ?? ""}
                    onChange={(e) => changer(p.cle, e.target.value)}
                    onBlur={() => garder(p.cle)}
                    // Entrée garde le prix (et ferme le clavier du téléphone).
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        e.currentTarget.blur();
                      }
                    }}
                    enterKeyHint="done"
                    aria-invalid={etat?.sorte === "echec" || undefined}
                    className={cn(
                      "min-h-12 w-32 rounded-[12px] border-[1.5px] bg-carte px-3 text-right text-[16px] text-encre",
                      etat?.sorte === "echec" ? "border-erreur" : etat?.sorte === "garde" ? "border-filet-fort" : "border-presse-point",
                    )}
                  />
                </label>
              </div>
              {etat && (
                <p
                  role={etat.sorte === "echec" ? "alert" : undefined}
                  className={cn("mt-0.5 text-right text-second font-semibold", etat.sorte === "echec" ? "text-erreur" : etat.sorte === "garde" ? "text-action-texte" : "text-encre-2")}
                >
                  {texteDuPrix(etat)}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {total !== null && (
        <p className="mt-2 flex items-baseline justify-between gap-3 px-[18px] text-courant">
          <span className="font-semibold">Total des postes chiffrés</span>
          <b className="text-[19px] whitespace-nowrap">{formatChf(total)}</b>
        </p>
      )}
      {/* La barre ne reste que pour ce qui a échoué : un appui renvoie ces prix-là. */}
      {echecs.length > 0 && (
        <BarreActions
          principal={
            <Bouton
              large
              icone={RotateCw}
              onClick={() => {
                for (const cle of echecs) {
                  // Un refus ne change pas le dernier texte gardé : on renvoie le texte tapé tel quel.
                  setEtats((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== cle)));
                  garder(cle);
                }
              }}
            >
              {texteAEnregistrer(echecs.length)}
            </Bouton>
          }
        />
      )}
    </div>
  );
}

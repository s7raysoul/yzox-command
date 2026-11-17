"use client";

import { Check, Download, FileSpreadsheet, Lock, PenLine, RotateCw, TriangleAlert, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { ApercuLu, EtatDuBordereau } from "@/estimates/bordereau-serveur";
import type { FeuilleApercu, PosteApercu, PrevisionCase, PrevisionFeuille, ReponseGardee } from "@/estimates/apercu";
import type { BordereauRempli } from "@/estimates/remplir";
import { formatAmount, formatQuantity } from "@/estimates/numbers";
import { BarreActions } from "@/kit/barre-actions";
import { Bouton, boutonClass } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { useMessage } from "@/kit/message";
import { confirmerFeuille, relancerLeChiffrage } from "@/app/(app)/_bordereau/actions";
import { apresTelechargement, detailCaseVide, motCaseVide, separerVides, texteAutresLignes, texteOui } from "@/offres/bordereau-ecran";
import { shortDate } from "@/lib/format";

// « Voici où iront vos prix » (lot 4, étape 11), d'après la maquette corrigée (captures 40 à 46) : une feuille à la fois, la
// colonne qui recevra les prix, un extrait du fichier tel qu'il est (en-têtes, sous-ligne, premiers postes, premier poste de
// chaque chapitre, derniers postes, la formule du montant) avec, case par case, le prix qui ira ou pourquoi elle restera vide ;
// puis « Oui, c'est la bonne colonne » / « Non, ce n'est pas ça » — un appui par feuille, jamais « Tout confirmer ». Quand
// chaque feuille a sa réponse : le compte rendu, puis « Télécharger le fichier ». Rien n'est calculé ici : tout vient des
// actions du développeur (aperçu, prévision, réponses, compte rendu, route du fichier).

type CompteRendu = Omit<BordereauRempli, "fichier"> & { lu: string; chiffrage: EtatDuBordereau; avertissements: string[] };

/** Une feuille qui demande une réponse, telle que le compte rendu la nomme (la lettre de sa colonne quand l'aperçu est lu). */
type FeuilleNommee = { rang: number; nom: string; lettre: string | null };

type Base = { projectId: string; companyId: string; offreHref: string; lieu: string; deposee: boolean };
export type DonneesBordereau = Base &
  (
    | { sorte: "absent"; raison: string; travail?: string; titre?: string; relancer?: boolean }
    | {
        sorte: "apercu";
        estimateId: string;
        travail: string;
        /** L'aperçu ; null quand la page n'a lu que le compte rendu (chaque feuille a sa réponse : un seul appel). */
        lu: ApercuLu | null;
        compteRendu: CompteRendu | { error: string } | null;
        /** Les réponses gardées et les feuilles qui en demandent une (de l'aperçu, ou de la confirmation gardée). */
        reponses: ReponseGardee[];
        feuillesNommees: FeuilleNommee[];
        feuilleDemandee: number | null;
      }
  );

const PHRASE_EXCEL = "Ouvrez-le dans Excel sur l'ordinateur, relisez, enregistrez, puis déposez : les totaux se recalculent à l'ouverture.";

/** La réponse gardée, dite pour une offre déposée (elle ne se change plus). */
const texteReponse = (r: "oui" | "non") =>
  r === "oui" ? "Oui, c'est la bonne colonne. Offre déposée : la réponse ne se change plus." : "Non : rien n'y est écrit. Offre déposée : la réponse ne se change plus.";

/** La désignation courte du téléphone : coupée à un mot, jamais au milieu. */
function court(t: string, n = 38) {
  if (t.length <= n) return t;
  const coupe = t.lastIndexOf(" ", n);
  return `${t.slice(0, coupe > 10 ? coupe : n).replace(/[ ,;:]+$/, "")}…`;
}

/** Les feuilles qui demandent une réponse : lues et remplissables (les autres sont dites, sans question). */
const aConfirmer = (lu: ApercuLu) => lu.apercu.feuilles.filter((f) => f.lue && f.remplissable);

export function EcranBordereau({ d }: { d: DonneesBordereau }) {
  return (
    <>
      <EnTeteSousPage retour={{ href: d.offreHref, label: "l'offre" }} titre="Le bordereau rempli" />
      {d.sorte === "absent" ? <Absent d={d} /> : <Apercu d={d} />}
    </>
  );
}

function Absent({ d }: { d: Extract<DonneesBordereau, { sorte: "absent" }> }) {
  return (
    <div className="px-5 pt-2.5 lg:max-w-3xl">
      <h1 className="text-titre">{d.titre ?? "Le bordereau ne se remplit pas"}</h1>
      <p className="mt-2 rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">{d.raison}</p>
      {d.relancer && <RelancerIci projectId={d.projectId} companyId={d.companyId} />}
      {d.travail && <FeuilleDeTravail href={d.travail} />}
      <div className="pt-3">
        <Link href={d.offreHref} className="inline-flex min-h-12 items-center text-courant font-bold text-action-texte hover:underline">
          Revenir à l&apos;offre
        </Link>
      </div>
    </div>
  );
}

function FeuilleDeTravail({ href, pour }: { href: string; pour?: string }) {
  return (
    <section className="mt-3 rounded-carte bg-carte p-4 shadow-carte">
      <p className="text-courant font-bold">Votre feuille de travail</p>
      <p className="mt-0.5 text-second text-encre-2">{pour ?? "Tous vos prix, poste par poste, avec vos notes : pour les reporter vous-même dans le fichier de l'adjudicateur."}</p>
      <a href={href} className={boutonClass({ variante: "secondaire", large: true, className: "mt-3" })}>
        <FileSpreadsheet aria-hidden />
        Télécharger la feuille de travail
      </a>
    </section>
  );
}

function Apercu({ d }: { d: Extract<DonneesBordereau, { sorte: "apercu" }> }) {
  // Chaque feuille a sa réponse : la page n'a lu que le compte rendu.
  if (!d.lu) return <EcranCompteRendu d={d} />;
  const lu = d.lu;
  const feuilles = aConfirmer(lu);
  const reponseDe = (rang: number) => lu.reponses.find((r) => r.rang === rang) ?? null;
  const sans = feuilles.filter((f) => !reponseDe(f.rang));
  const demandee = d.feuilleDemandee ? feuilles.find((f) => f.rang === d.feuilleDemandee) : undefined;
  // Ce qui vaut pour tout le fichier (lecture coupée, autre série chiffrée…), dit en tête.
  // Les phrases de tête du développeur (l'autre série ou la plus récente, puis le dernier échec), puis ce qui vaut pour le fichier.
  const avertissements = [...lu.avertissements, lu.prevision.raison, ...lu.apercu.douteux].filter((t): t is string => Boolean(t?.trim()));
  const unique = [...new Set(avertissements)];
  // Rien ne se remplit : la raison de l'action (ou de la feuille), et la feuille de travail sous son vrai nom.
  if (!lu.apercu.remplissable || feuilles.length === 0) {
    const raisons = unique.length > 0 ? unique : lu.apercu.feuilles.filter((f) => f.raison).map((f) => `« ${f.nom} » : ${f.raison}`);
    return (
      <div className="px-5 pt-2.5 lg:max-w-3xl">
        <h1 className="text-titre">Le bordereau ne se remplit pas</h1>
        <p className="mt-1 text-second text-encre-2">{lu.apercu.fichier.nom}</p>
        <div className="mt-3 flex flex-col gap-2">
          {(raisons.length > 0 ? raisons : ["Aucune feuille ne peut recevoir de prix."]).map((r) => (
            <p key={r} className="rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">
              {r}
            </p>
          ))}
        </div>
        <FeuilleDeTravail href={d.travail} />
      </div>
    );
  }
  // Une offre déposée : sans feuille demandée, le compte rendu en lecture seule (même si une feuille n'avait pas de réponse).
  const courante = demandee ?? (d.deposee ? null : (sans[0] ?? null));
  return courante ? <EcranFeuille d={d} lu={lu} feuille={courante} feuilles={feuilles} avertissements={unique} /> : <EcranCompteRendu d={d} />;
}

// ——— Une feuille ———

type Ligne =
  | { sorte: "poste"; poste: PosteApercu; ligne: number | null }
  | { sorte: "chapitre"; titre: string; ligne: number | null }
  | { sorte: "saut"; n: number | null }
  | { sorte: "deuxPrix"; ligne: number; texte: string };

/** « E « Fourniture » · F « Pose » » : les textes d'une ligne à deux prix, sous leur lettre. */
const texteDeuxPrix = (l: FeuilleApercu["lignesDeuxPrix"][number]) => l.textes.map((t) => `${t.lettre} « ${t.entete} »`).join(" · ");

/** Les postes montrés, dans l'ordre du fichier, avec le titre de chapitre au-dessus de son premier poste et « … » entre deux trous. */
function lignesDeLExtrait(f: FeuilleApercu): Ligne[] {
  const vus = new Map<string, PosteApercu>();
  for (const p of [...f.premiers, ...f.chapitres, ...f.derniers]) vus.set(`${p.case ?? ""}|${p.numero ?? ""}|${p.designation}`, p);
  const postes = [...vus.values()].sort((a, b) => a.ligne - b.ligne);
  const out: Ligne[] = [];
  let avant: number | null = null;
  for (const p of postes) {
    const ligne = p.ligne;
    if (avant !== null && ligne - avant > 1 + (p.chapitre ? 1 : 0)) out.push({ sorte: "saut", n: null });
    if (p.chapitre) out.push({ sorte: "chapitre", titre: p.chapitre, ligne: null });
    out.push({ sorte: "poste", poste: p, ligne });
    avant = ligne;
  }
  // Les lignes « Fourniture | Pose » trouvées plus bas que l'en-tête (étape 13) : à leur place, entre les postes montrés.
  for (const d of [...(f.lignesDeuxPrix ?? [])].sort((a, b) => a.ligne - b.ligne)) {
    let ici = out.findIndex((l) => l.sorte === "poste" && l.ligne !== null && l.ligne > d.ligne);
    // Avant le titre de chapitre qui précède ce poste (le titre est plus bas que la ligne à deux prix).
    while (ici > 0 && out[ici - 1].sorte === "chapitre") ici--;
    const ligne: Ligne = { sorte: "deuxPrix", ligne: d.ligne, texte: `${texteDeuxPrix(d)} : deux prix possibles` };
    if (ici < 0) out.push(ligne);
    else out.splice(ici, 0, ligne);
    // Les « … » autour d'elle disent vrai (vu au navigateur, étape 14 : « … » entre la ligne 5 et la ligne 6) : un saut
    // seulement s'il manque des lignes entre le poste montré d'avant et elle, puis entre elle et le poste montré d'après.
    const pos = out.indexOf(ligne);
    const posteAvant = out.slice(0, pos).reverse().find((l) => l.sorte === "poste");
    const avantLigne = posteAvant && posteAvant.sorte === "poste" ? posteAvant.ligne : null;
    if (pos > 0 && out[pos - 1].sorte === "saut" && avantLigne !== null && d.ligne - avantLigne <= 1) out.splice(pos - 1, 1);
    const apres = out.indexOf(ligne) + 1;
    const posteApres = out.slice(apres).find((l) => l.sorte === "poste");
    const titreEntre = out[apres]?.sorte === "chapitre" ? 1 : 0;
    if (posteApres && posteApres.sorte === "poste" && posteApres.ligne !== null && posteApres.ligne - d.ligne > 1 + titreEntre && out[apres]?.sorte !== "saut")
      out.splice(apres, 0, { sorte: "saut", n: null });
  }
  // Des postes non montrés après le dernier : un saut aussi.
  const montres = out.filter((l) => l.sorte === "poste").length;
  if (f.postes > montres && out.length > 0 && out[out.length - 1].sorte !== "saut") {
    const iDerniers = f.derniers.length > 0 ? out.findIndex((l) => l.sorte === "poste" && f.derniers.includes(l.poste)) : -1;
    if (iDerniers > 0 && out[iDerniers - 1].sorte !== "saut") out.splice(iDerniers, 0, { sorte: "saut", n: f.postes - montres });
  }
  return out;
}

function CasePrix({ c }: { c: PrevisionCase | undefined }) {
  if (!c) return <span className="text-encre-2">—</span>;
  if ("prix" in c)
    return (
      <span className="flex flex-col items-end">
        <b className="font-bold tabular-nums text-action-texte">{formatAmount(c.prix)}</b>
        {c.aVerifier && (
          <span title={c.aVerifier} className="text-second font-semibold text-presse">
            à vérifier
          </span>
        )}
      </span>
    );
  if ("vide" in c)
    return (
      <span className="flex flex-col items-end text-right">
        <i className="text-encre-2">{motCaseVide(c.vide)}</i>
        <span className="text-second font-semibold text-presse">{detailCaseVide(c.vide)}</span>
      </span>
    );
  return (
    <span className="flex flex-col items-end text-right">
      <i className="text-encre-2">déjà remplie</i>
      <span className="text-second text-encre-2">{c.deja}</span>
    </span>
  );
}

function Extrait({ f, prevision }: { f: FeuilleApercu; prevision: PrevisionFeuille | undefined }) {
  const lignes = lignesDeLExtrait(f);
  const lettre = f.prix?.lettre ?? "";
  // Les colonnes montrées, sous leur lettre et leur en-tête tels qu'ils sont écrits ; la sous-ligne d'en-tête dessous.
  const colonnes = [f.position, f.designation, f.quantite, f.unite, f.prix, f.montant].map((c) => c ?? null);
  const sous = (l: string | undefined) => (l ? (f.sousLigne.find((s) => s.lettre === l)?.entete ?? "") : "");
  const vise = "bg-action-douce";
  return (
    <>
      {/* Ordinateur : l'extrait tel que le fichier le montre. */}
      <div className="hidden overflow-x-auto rounded-tuile border border-filet lg:block">
        <table className="w-full border-collapse text-courant">
          <thead>
            <tr className="bg-carte-2 text-second text-encre-2">
              <th className="w-12 px-2 py-1.5 text-right font-semibold">Ligne</th>
              {colonnes.map((c, i) => (
                <th key={i} className={cn("px-2 py-1.5 text-left font-semibold", c && c.lettre === lettre && cn(vise, "text-action-texte"))}>
                  {c?.lettre ?? ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-filet font-bold">
              <td className="px-2 py-2 text-right text-encre-2">{f.ligneEntete ?? ""}</td>
              {colonnes.map((c, i) => (
                <td key={i} className={cn("px-2 py-2", c && c.lettre === lettre && cn(vise, "text-right text-action-texte"))}>
                  {c?.entete ?? ""}
                </td>
              ))}
            </tr>
            {f.sousLigne.length > 0 && (
              <tr className="border-t border-filet text-second text-encre-2">
                <td className="px-2 py-1.5 text-right">{f.ligneSousLigne ?? ""}</td>
                {colonnes.map((c, i) => (
                  <td key={i} className={cn("px-2 py-1.5", c && c.lettre === lettre && cn(vise, "text-right"))}>
                    {sous(c?.lettre)}
                  </td>
                ))}
              </tr>
            )}
            {lignes.map((l, i) =>
              l.sorte === "saut" ? (
                <tr key={`s${i}`} className="border-t border-filet">
                  <td />
                  <td colSpan={6} className="px-2 py-1.5 text-center text-second text-encre-2 italic">
                    {l.n ? `… ${l.n} autres postes …` : "…"}
                  </td>
                </tr>
              ) : l.sorte === "chapitre" ? (
                <tr key={`c${i}`} className="border-t border-filet bg-carte-2">
                  <td />
                  <td colSpan={6} className="px-2 py-1.5 font-bold text-encre-2">
                    {l.titre}
                  </td>
                </tr>
              ) : l.sorte === "deuxPrix" ? (
                <tr key={`d${i}`} className="border-t border-filet bg-presse-fond">
                  <td className="px-2 py-1.5 text-right text-presse tabular-nums">{l.ligne}</td>
                  <td colSpan={6} className="px-2 py-1.5 font-semibold text-presse">
                    {l.texte}
                  </td>
                </tr>
              ) : (
                <tr key={`p${i}`} className="border-t border-filet align-top">
                  <td className="px-2 py-2 text-right text-encre-2 tabular-nums">{l.ligne ?? ""}</td>
                  <td className="px-2 py-2 whitespace-nowrap">{l.poste.numero ?? ""}</td>
                  <td className="px-2 py-2">{l.poste.designation}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{formatQuantity(l.poste.quantite)}</td>
                  <td className="px-2 py-2">{l.poste.unite ?? ""}</td>
                  <td className={cn("px-2 py-2 text-right", vise)}>
                    <CasePrix c={l.poste.case ? prevision?.cases[l.poste.case] : undefined} />
                  </td>
                  {/* La colonne du montant : sa formule telle qu'elle est écrite (elle doit calculer avec le prix). */}
                  <td className="px-2 py-2 text-second text-encre-2 tabular-nums">{f.montant ? (l.poste.formuleMontant ? `=${l.poste.formuleMontant}` : "vide") : ""}</td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
      {/* Téléphone : la ligne, le poste (numéro, désignation courte, unité), la case visée et ce qui y ira. */}
      <div className="overflow-hidden rounded-tuile border border-filet lg:hidden">
        <table className="w-full border-collapse text-courant">
          <thead>
            <tr className="bg-carte-2 text-second text-encre-2">
              <th className="w-12 px-2 py-1.5 text-right font-semibold">Ligne</th>
              <th className="px-2 py-1.5 text-left font-semibold">Poste</th>
              <th className={cn("px-2 py-1.5 text-right font-semibold text-action-texte", vise)}>{f.prix ? `${f.prix.lettre} · ${f.prix.entete}` : "Prix"}</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((l, i) =>
              l.sorte === "saut" ? (
                <tr key={`s${i}`} className="border-t border-filet">
                  <td colSpan={3} className="px-2 py-1.5 text-center text-second text-encre-2 italic">
                    {l.n ? `… ${l.n} autres postes …` : "…"}
                  </td>
                </tr>
              ) : l.sorte === "chapitre" ? (
                <tr key={`c${i}`} className="border-t border-filet bg-carte-2">
                  <td colSpan={3} className="px-2 py-1.5 font-bold text-encre-2">
                    {l.titre}
                  </td>
                </tr>
              ) : l.sorte === "deuxPrix" ? (
                <tr key={`d${i}`} className="border-t border-filet bg-presse-fond">
                  <td className="px-2 py-1.5 text-right text-presse tabular-nums">{l.ligne}</td>
                  <td colSpan={2} className="px-2 py-1.5 font-semibold text-presse">
                    {l.texte}
                  </td>
                </tr>
              ) : (
                <tr key={`p${i}`} className="border-t border-filet align-top">
                  <td className="px-2 py-2 text-right text-encre-2 tabular-nums">{l.ligne ?? ""}</td>
                  <td className="px-2 py-2">
                    <b className="block font-bold">{l.poste.numero ?? "—"}</b>
                    <span className="block text-second text-encre-2">{`${court(l.poste.designation)}${l.poste.unite ? ` · ${l.poste.unite}` : ""}`}</span>
                  </td>
                  <td className={cn("px-2 py-2 text-right", vise)}>
                    <CasePrix c={l.poste.case ? prevision?.cases[l.poste.case] : undefined} />
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

function AvantDeDireOui({ f, autres }: { f: FeuilleApercu; autres: FeuilleApercu[] }) {
  const deuxPrix = (t: string) => f.alertesDeuxPrix.includes(t);
  const majuscule = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const items = [
    // La phrase du développeur pour une ligne « Fourniture | Pose » plus bas que l'en-tête : en tête (étape 13).
    // Elle est la seule qui peut faire mettre les prix dans la mauvaise colonne : elle se voit (vu au navigateur, étape 14).
    ...f.douteux.filter(deuxPrix).map((t) => ({ t: majuscule(t), s: null as string | null, fort: true })),
    ...f.fautifs.map((p) => ({
      t: `Ligne ${p.ligne}${p.numero ? ` (${p.numero})` : ""} : le montant ne se calcule pas avec le prix`,
      s: `${p.designation} · montant : ${p.formuleMontant ? `=${p.formuleMontant}` : "vide"}. Le prix n'y sera pas mis.`,
      fort: false,
    })),
    ...f.douteux.filter((t) => !deuxPrix(t)).map((t) => ({ t: majuscule(t), s: null as string | null, fort: false })),
    ...autres.map((x) => ({ t: `Feuille « ${x.nom} » : ${x.raison ?? (x.lue ? "elle ne se remplit pas." : "non lue.")}`, s: "Rien n'y sera écrit.", fort: false })),
  ];
  if (items.length === 0) return null;
  return (
    <Carte titre="À regarder avant de dire oui" niveauTitre={2} className="[&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
      {items.map((x, i) => (
        <div key={i} data-ligne className={cn("flex items-start gap-3 px-[18px] py-2.5", x.fort && "bg-presse-fond text-presse")}>
          {x.fort ? (
            <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[2.4]" />
          ) : (
            <PenLine aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
          )}
          <div className="min-w-0 text-courant">
            <p className="font-semibold">{x.t}</p>
            {x.s && <p className="text-second text-encre-2">{x.s}</p>}
          </div>
        </div>
      ))}
    </Carte>
  );
}

function EcranFeuille({
  d,
  lu,
  feuille: f,
  feuilles,
  avertissements,
}: {
  d: Extract<DonneesBordereau, { sorte: "apercu" }>;
  lu: ApercuLu;
  feuille: FeuilleApercu;
  feuilles: FeuilleApercu[];
  avertissements: string[];
}) {
  const router = useRouter();
  const montrer = useMessage();
  const [pending, startTransition] = useTransition();
  const [non, setNon] = useState<number | null>(null);
  const ici = `/chantiers/${d.projectId}/offre/${d.companyId}/bordereau-rempli`;
  const rang = feuilles.findIndex((x) => x.rang === f.rang);
  const reponse = lu.reponses.find((r) => r.rang === f.rang) ?? null;
  const prevision = lu.prevision.feuilles.find((p) => p.rang === f.rang);
  // La suivante sans réponse (après celle-ci, puis depuis le début) ; aucune : le compte rendu.
  const suivante = (apres: number) => {
    const sans = feuilles.filter((x) => x.rang !== apres && !lu.reponses.some((r) => r.rang === x.rang));
    return sans.find((x) => x.rang > apres) ?? sans[0] ?? null;
  };
  const autres = lu.apercu.feuilles.filter((x) => !(x.lue && x.remplissable));
  // Les raisons « à vérifier » des cases montrées, dites une fois sous l'extrait (pas à chaque ligne).
  const aVerifierIci = [...new Set(Object.values(prevision?.cases ?? {}).flatMap((c) => ("prix" in c && c.aVerifier ? [c.aVerifier] : [])))];

  function repondre(r: "oui" | "non") {
    startTransition(async () => {
      let res;
      try {
        res = await confirmerFeuille(d.estimateId, f.rang, r, lu.apercu.empreinte);
      } catch {
        res = { error: "Pas de réseau : rien n'a été noté. Réessayez." };
      }
      if ("error" in res) {
        montrer(res.error, { duree: 8000 });
        router.refresh();
        return;
      }
      // « Non » : l'écran qui le dit (pas une impasse) quand d'autres feuilles attendent ; la dernière : droit au compte rendu,
      // qui le redit (« Vous avez répondu non : rien n'y est écrit »).
      // L'adresse de la feuille d'abord (?feuille=) : au rechargement, c'est elle qui revient, avec sa réponse.
      if (r === "non" && suivante(f.rang)) {
        router.replace(`${ici}?feuille=${f.rang}`);
        setNon(f.rang);
        router.refresh();
        return;
      }
      if (r === "non") {
        montrer(`« ${f.nom} » ne sera pas remplie ; les autres feuilles gardent leur réponse.`, { duree: 6000 });
        router.push(ici);
        router.refresh();
        return;
      }
      const s = suivante(f.rang);
      montrer(`« ${f.nom} » : oui, noté.`);
      router.push(s ? `${ici}?feuille=${s.rang}` : ici);
      router.refresh();
    });
  }

  // « Non, ce n'est pas ça » : pas une impasse (maquette 42).
  if (non === f.rang) {
    const s = suivante(f.rang);
    return (
      <div className="px-5 pt-2.5 lg:max-w-3xl">
        <h1 className="text-titre">Cette feuille ne sera pas remplie</h1>
        <p className="mt-1.5 text-courant">{`La feuille « ${f.nom} » reste telle qu'elle est : aucune case n'y sera touchée.`}</p>
        <section className="mt-3 rounded-carte bg-carte p-4 shadow-carte">
          <p className="text-courant font-bold">Les autres feuilles gardent leur propre réponse</p>
          <p className="mt-0.5 text-second text-encre-2">
            {s ? `Feuille ${feuilles.findIndex((x) => x.rang === s.rang) + 1} sur ${feuilles.length} : à confirmer de la même façon.` : "Toutes les feuilles ont leur réponse : le compte rendu suit."}
          </p>
          <Link href={s ? `${ici}?feuille=${s.rang}` : ici} onClick={() => setNon(null)} className={boutonClass({ large: true, className: "mt-3" })}>
            {s ? "Passer à la feuille suivante" : "Voir le compte rendu"}
          </Link>
        </section>
        <FeuilleDeTravail href={d.travail} pour="Tous vos prix, poste par poste, avec vos notes : pour reporter vous-même ceux de cette feuille." />
        <button type="button" onClick={() => setNon(null)} className="mt-2 inline-flex min-h-12 items-center text-courant font-bold text-action-texte hover:underline">
          Revoir cette feuille et changer ma réponse
        </button>
      </div>
    );
  }

  // Ce qui se dit pour toute la feuille (prévision du développeur) : « Répondez non pour cette feuille : sa colonne contient des
  // unités. », « Vous avez répondu non : rien n'y sera écrit. » ; quand la réponse conseillée est « non », c'est lui le principal.
  const phrase = prevision?.phrase ?? null;
  const nonConseille = Boolean(phrase && /^Répondez non/.test(phrase));
  // Une ligne « Fourniture | Pose » plus bas que l'en-tête (alertesDeuxPrix) : le oui la reprend (étape 14, B1).
  const lignesAlerte = f.alertesDeuxPrix.length > 0 ? f.lignesDeuxPrix.map((l) => l.ligne) : [];
  const alerte = f.alertesDeuxPrix.length > 0;
  const oui = (
    <Bouton key="oui" large variante={nonConseille ? "secondaire" : "principal"} icone={Check} onClick={() => repondre("oui")} enCours={pending && !nonConseille} disabled={pending && nonConseille}>
      {texteOui(lignesAlerte)}
    </Bouton>
  );
  const nonBouton = (
    <Bouton key="non" large variante={nonConseille ? "principal" : "secondaire"} icone={X} onClick={() => repondre("non")} enCours={pending && nonConseille} disabled={pending && !nonConseille}>
      Non, ce n&apos;est pas ça
    </Bouton>
  );
  const boutons = d.deposee ? null : <div className="flex w-full flex-col gap-2">{nonConseille ? [nonBouton, oui] : [oui, nonBouton]}</div>;
  // Déjà répondue : la suite (feuille sans réponse, ou le compte rendu), sans répondre de nouveau.
  const apres = reponse ? suivante(f.rang) : null;
  const continuer = reponse && !d.deposee && (
    <Link href={apres ? `${ici}?feuille=${apres.rang}` : ici} className="inline-flex min-h-12 items-center text-courant font-bold text-action-texte hover:underline">
      {apres ? "Garder ma réponse et passer à la feuille suivante" : "Garder ma réponse et voir le compte rendu"}
    </Link>
  );
  // Un seul nombre par sujet (étape 14, point 8) : la prévision compte les postes lus ; les lignes non lues (nonLues) à part.
  const compte = prevision
    ? [
        prevision.recevront === 0 ? "aucune case ne recevra de prix" : `${prevision.recevront} ${prevision.recevront > 1 ? "cases recevront" : "case recevra"} un prix`,
        prevision.resterontVides === 0 ? "aucune ne restera vide" : `${prevision.resterontVides} ${prevision.resterontVides > 1 ? "resteront vides" : "restera vide"}`,
        prevision.dejaRemplies > 0 ? `${prevision.dejaRemplies} déjà ${prevision.dejaRemplies > 1 ? "remplies restent telles quelles" : "remplie reste telle quelle"}` : null,
      ]
        .filter(Boolean)
        .join(", ")
    : null;
  const autresLignes = prevision ? texteAutresLignes(prevision.nonLues) : null;
  const montants = f.montants === "formules" ? "les montants se recalculent dans Excel" : f.montants === "sans_formule" ? "le fichier ne calcule pas les montants" : f.montants === "sans_colonne" ? "pas de colonne de montant" : null;
  return (
    <div className="bordereau-large pb-4">
      <div className="px-5 pt-2.5">
        <h1 className="text-titre">Voici où iront vos prix</h1>
        <p className="mt-1 text-second text-encre-2 [overflow-wrap:anywhere]">{`${lu.apercu.fichier.nom} · ${d.lieu}`}</p>
      </div>
      {d.deposee && (
        <p className="mx-3 mt-3 flex items-center gap-2 rounded-tuile bg-carte-2 px-4 py-3 text-courant lg:mx-5">
          <Lock aria-hidden className="size-5 shrink-0 stroke-2" />
          Offre déposée : le bordereau se lit seulement. Annulez le dépôt pour changer une réponse.
        </p>
      )}
      {avertissements.map((a) => (
        <p key={a} className="mx-3 mt-3 rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse lg:mx-5">
          {a}
        </p>
      ))}
      <p className="mx-3 mt-3 rounded-tuile bg-action-douce px-4 py-2.5 text-second text-action-texte lg:hidden">Mieux sur l&apos;ordinateur : on y voit le tableau entier. Ici, l&apos;essentiel pour décider.</p>
      {/* Au téléphone, « À regarder avant de dire oui » vient AVANT le tableau (étape 14, B1). */}
      <div className="mx-3 mt-3 lg:hidden">
        <AvantDeDireOui f={f} autres={autres} />
      </div>
      <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-3 px-3 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-5 lg:px-5">
        <section className="min-w-0 rounded-carte bg-carte py-3 shadow-carte">
          <div className="flex items-center gap-2 px-4 pb-2 text-second text-encre-2">
            <span aria-hidden className="flex gap-1">
              {feuilles.map((x, i) => (
                <span key={x.rang} className={cn("h-2 rounded-full", i === rang ? "w-5 bg-action" : "w-2 bg-filet-fort")} />
              ))}
            </span>
            {`Feuille ${rang + 1} sur ${feuilles.length} · « ${f.nom} »`}
          </div>
          {/* La phrase de la feuille, en tête : avant la colonne proposée, quand elle dit de répondre non. */}
          {phrase && <p className="mx-3 mb-3 rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">{phrase}</p>}
          {f.prix && (
            <div className="mx-3 mb-3 flex items-start gap-3 rounded-tuile bg-action-douce px-3 py-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-tuile bg-action text-[22px] font-extrabold text-sur-action">{f.prix.lettre}</span>
              <div className="min-w-0">
                <p className="text-courant font-bold text-action-texte">
                  {nonConseille
                    ? `La colonne ${f.prix.lettre}, « ${f.prix.entete} », était proposée pour les prix : elle contient des unités`
                    : reponse?.reponse === "non"
                      ? `La colonne ${f.prix.lettre}, « ${f.prix.entete} », était proposée pour les prix`
                      : `La colonne ${f.prix.lettre}, « ${f.prix.entete} », recevra les prix`}
                </p>
                <p className="text-second text-encre-2">
                  {`${f.postes} postes lus sur cette feuille`}
                  {compte && (
                    <>
                      {" · "}
                      <b className="font-bold text-encre">{compte}</b>
                    </>
                  )}
                  {autresLignes ? ` · ${autresLignes}` : ""}
                  {montants ? ` · ${montants}` : ""}
                </p>
              </div>
            </div>
          )}
          <div className="px-3">
            <Extrait f={f} prevision={prevision} />
          </div>
          <p className="px-4 pt-2 text-second text-encre-2">En vert : la colonne qui recevra vos prix, et ce qui ira dans chaque case. Le reste du fichier n&apos;est pas touché.</p>
          {aVerifierIci.length > 0 && <p className="px-4 pt-1 text-second text-presse">{`« à vérifier » : ${aVerifierIci.join(" ")}`}</p>}
        </section>
        <div className="flex min-w-0 flex-col gap-3">
          <section className="hidden rounded-carte bg-carte p-4 shadow-carte lg:block">
            <h2 className="text-titre-carte font-bold">{d.deposee ? "Votre réponse" : `Est-ce bien la colonne des prix${f.prix ? ` « ${f.prix.entete} »` : ""} ?`}</h2>
            {reponse && <p className="mt-1 text-second text-encre-2">{d.deposee ? texteReponse(reponse.reponse) : `Vous avez répondu ${reponse.reponse} : une nouvelle réponse remplace la précédente.`}</p>}
            {d.deposee && (
              <Link href={ici} className="mt-2 inline-flex min-h-12 items-center text-courant font-bold text-action-texte hover:underline">
                Voir le compte rendu
              </Link>
            )}
            <div className="mt-3">{boutons}</div>
            {continuer}
            {!d.deposee && <p className="mt-2 text-center text-second text-encre-2">Rien n&apos;est écrit avant votre oui.</p>}
            <p className="mt-2 border-t border-filet pt-2 text-second text-encre-2">{lu.prixApresLeOui}</p>
          </section>
          <div className="hidden lg:block">
            <AvantDeDireOui f={f} autres={autres} />
          </div>
          <div className="px-1 lg:hidden">
            {reponse && <p className="text-second text-encre-2">{d.deposee ? texteReponse(reponse.reponse) : `Vous avez répondu ${reponse.reponse} : une nouvelle réponse remplace la précédente.`}</p>}
            {d.deposee && (
              <Link href={ici} className="inline-flex min-h-12 items-center text-courant font-bold text-action-texte hover:underline">
                Voir le compte rendu
              </Link>
            )}
            {continuer}
            <p className="pt-1 text-second text-encre-2">{lu.prixApresLeOui}</p>
          </div>
        </div>
      </div>
      {/* Une alerte de deux prix : au téléphone, le oui n'est pas collé en bas dès l'arrivée ; il vient après l'alerte et le
          tableau, qu'il faut avoir fait défiler. Sans alerte : la barre collée en bas, comme avant. */}
      {boutons && alerte && <div className="mx-3 mt-4 lg:hidden">{boutons}</div>}
      {boutons && !alerte && <BarreActions className="lg:hidden" principal={boutons} />}
    </div>
  );
}

// ——— Le compte rendu ———

function EcranCompteRendu({ d }: { d: Extract<DonneesBordereau, { sorte: "apercu" }> }) {
  const router = useRouter();
  const montrer = useMessage();
  const [pending, startTransition] = useTransition();
  const [refus, setRefus] = useState<string | null>(null);
  const ici = `/chantiers/${d.projectId}/offre/${d.companyId}/bordereau-rempli`;
  const cr = d.compteRendu;
  const feuilles = d.feuillesNommees;
  // Téléchargé dans cette visite : l'étape suivante (la trace durable viendra de la base, bordereau_telecharge).
  const [telechargeLe, setTelechargeLe] = useState<string | null>(null);
  const telecharge = apresTelechargement(telechargeLe, (iso) => shortDate(iso));
  const reponseDe = (rang: number) => d.reponses.find((x) => x.rang === rang) ?? null;
  // Une feuille à « non » : la feuille de travail est proposée (sous son vrai nom, jamais comme le fichier à remettre).
  const unNon = feuilles.some((f) => reponseDe(f.rang)?.reponse === "non");

  function telecharger(c: CompteRendu) {
    setRefus(null);
    startTransition(async () => {
      try {
        const res = await fetch(`/api/estimations/${d.estimateId}/bordereau?lu=${encodeURIComponent(c.lu)}`, { cache: "no-store" });
        if (!res.ok) {
          // Un refus (409 : les prix ou les réponses ont changé depuis ce compte rendu) se dit tel quel.
          const corps = (await res.json().catch(() => null)) as { error?: string } | null;
          setRefus(corps?.error ?? "Le fichier n'a pas pu être préparé : rechargez la page.");
          return;
        }
        const blob = await res.blob();
        const nom = /filename\*=UTF-8''([^;]+)/i.exec(res.headers.get("Content-Disposition") ?? "")?.[1];
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = nom ? decodeURIComponent(nom) : c.nom;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
        // Téléchargé : l'étape suivante, dite sur la page (la trace durable viendra de la base, bordereau_telecharge).
        setTelechargeLe(new Date().toISOString());
        montrer("Fichier téléchargé : ouvrez-le dans Excel sur l'ordinateur.");
      } catch {
        setRefus("Pas de réseau : le fichier n'a pas été téléchargé. Réessayez.");
      }
    });
  }

  const reponses = (
    <Carte titre="Vos réponses" className="[&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
      {feuilles.map((f) => {
        const r = reponseDe(f.rang);
        return (
          <div key={f.rang} data-ligne className="flex items-center gap-3 px-[18px] py-2">
            <div className="min-w-0 flex-1">
              <p className="text-courant font-semibold">{`« ${f.nom} »`}</p>
              <p className="text-second text-encre-2">
                {r?.reponse === "oui"
                  ? `Oui${f.lettre ? ` : colonne ${f.lettre}` : ""}`
                  : r?.reponse === "non"
                    ? "Non : rien n'y sera écrit"
                    : d.deposee
                      ? "Cette feuille n'avait pas de réponse au moment du dépôt."
                      : "Sans réponse"}
              </p>
            </div>
            {!d.deposee && (
              <Link href={`${ici}?feuille=${f.rang}`} className="inline-flex min-h-12 items-center text-courant font-bold text-action-texte hover:underline">
                Revoir
              </Link>
            )}
          </div>
        );
      })}
    </Carte>
  );

  if (!cr || "error" in cr) {
    return (
      <div className="px-5 pt-2.5 lg:max-w-3xl">
        <h1 className="text-titre">Le compte rendu</h1>
        {d.deposee && <Depose />}
        <p className="mt-2 rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">
          {cr && "error" in cr ? cr.error : d.deposee ? "Le compte rendu n'est pas complet : une feuille n'avait pas de réponse au moment du dépôt." : "Le compte rendu n'a pas pu être lu : rechargez la page."}
        </p>
        <div className="mt-3">{reponses}</div>
        <FeuilleDeTravail href={d.travail} />
      </div>
    );
  }
  // Le chiffrage est celui d'une autre série que la retenue (le développeur : chiffrage.autreSerie) : la route refuserait le
  // fichier. Ni « Le bordereau est rempli » ni « Télécharger » : ce qui bloque, et le geste qui débloque.
  if (cr.chiffrage.autreSerie) {
    const phrases = cr.avertissements.filter((t) => Boolean(t.trim()));
    // Une série plus récente est arrivée : le geste est de choisir la série (sur l'offre) ; sinon, relancer le chiffrage.
    const choisir = /plus récente/i.test(cr.chiffrage.autreSerie);
    return (
      <div className="px-5 pt-2.5 lg:max-w-3xl">
        <h1 className="text-titre">Le fichier ne sera pas rempli</h1>
        <p className="mt-1 text-second text-encre-2 [overflow-wrap:anywhere]">{`${cr.nom} · ${d.lieu}`}</p>
        {d.deposee && <Depose />}
        <div className="mt-3 flex flex-col gap-2">
          {phrases.map((t) => (
            <p key={t} className="rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">
              {t}
            </p>
          ))}
        </div>
        {cr.chiffrage.serieRetenue && <p className="mt-2 px-1 text-second text-encre-2">{`Série retenue : « ${cr.chiffrage.serieRetenue.nom} »${cr.chiffrage.serieChiffree ? ` · chiffrée : « ${cr.chiffrage.serieChiffree.nom} »` : ""}.`}</p>}
        {!d.deposee && !choisir && <RelancerIci projectId={d.projectId} companyId={d.companyId} />}
        {!d.deposee && choisir ? (
          <Link href={`${d.offreHref}#bordereau`} className={boutonClass({ large: true, className: "mt-3" })}>
            <FileSpreadsheet aria-hidden />
            Choisir la série, sur l&apos;offre
          </Link>
        ) : (
          <Link href={d.offreHref} className="mt-1 inline-flex min-h-12 items-center text-courant font-bold text-action-texte hover:underline">
            Revenir à l&apos;offre
          </Link>
        )}
        <div className="mt-3">{reponses}</div>
        {unNon && <FeuilleDeTravail href={d.travail} pour="Pour les feuilles où vous avez répondu non : tous vos prix, poste par poste, à reporter vous-même." />}
      </div>
    );
  }
  const aVerifier = cr.mis.filter((m) => m.aVerifier);
  // Les cases vides des postes (le même nombre que « sans prix » sur l'offre), et les lignes non lues à part (point 8).
  const vides = separerVides(cr.vides);
  const rien = cr.mis.length === 0;
  // Ce qui vaut pour tout le fichier : le dernier échec (le tableau montré est l'ancien), dit une seule fois.
  const avertissements = cr.avertissements.filter((t) => Boolean(t.trim()));
  // Les feuilles dont la colonne du prix contient des unités, si le compte rendu ne les nomme pas déjà.
  const aUnites = (cr.colonnesAUnites ?? []).filter((c) => !cr.feuilles.some((t) => t.includes(`« ${c.feuille} »`)));
  const pos = (x: { position: string | null; designation: string }) => [x.position, x.designation].filter(Boolean).join(" · ");
  // Téléchargé : le fichier se retélécharge en secondaire ; l'étape suivante (revenir à l'offre) devient le principal.
  const telechargement = rien ? null : (
    <div className="flex w-full flex-col gap-1">
      <Bouton large variante={telecharge ? "secondaire" : "principal"} icone={Download} onClick={() => telecharger(cr)} enCours={pending}>
        {telecharge ? "Télécharger de nouveau" : "Télécharger le fichier"}
      </Bouton>
      <p className="text-center text-second text-encre-2 [overflow-wrap:anywhere]">{cr.nom}</p>
    </div>
  );
  const revenir = (
    <Link href={d.offreHref} className={boutonClass({ large: true })}>
      Revenir à l&apos;offre
    </Link>
  );
  // « Sans prix » : la raison est le titre de la liste ; sous chaque poste, seulement où il se trouve.
  const ou = (v: { feuille: string; case: string | null }) => `« ${v.feuille} »${v.case ? `, case ${v.case}` : ""}`;
  return (
    <div className="bordereau-large pb-4">
      <div className="px-5 pt-2.5">
        <h1 className="text-titre">{rien ? "Rien n'est rempli" : "Le bordereau est rempli"}</h1>
        <p className="mt-1 text-second text-encre-2 [overflow-wrap:anywhere]">{`${cr.nom} · ${d.lieu}`}</p>
        {d.deposee && <Depose />}
      </div>
      {avertissements.map((a) => (
        <p key={a} className="mx-3 mt-3 rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse lg:mx-5">
          {a}
        </p>
      ))}
      {/* Téléchargé : l'étape suivante, en tête (vu au navigateur, étape 14 : au téléphone, elle tombait sous toutes les
          listes, invisible) ; la barre du bas ramène à l'offre. */}
      {telecharge && !d.deposee && (
        <section role="status" className="mx-3 mt-3 rounded-carte bg-action-douce p-4 text-action-texte lg:mx-5">
          <p className="flex items-center gap-2 text-courant font-bold">
            <Check aria-hidden className="size-5 shrink-0 stroke-[2.6]" />
            {telecharge.trace}
          </p>
          <p className="mt-0.5 text-courant">{telecharge.suite}</p>
          <div className="mt-3 hidden lg:block lg:max-w-sm">{revenir}</div>
          <div className="mt-3 lg:hidden">{telechargement}</div>
        </section>
      )}
      <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-3 px-3 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-5 lg:px-5">
        <div className="flex min-w-0 flex-col gap-3">
          <section className="grid grid-cols-3 gap-2 rounded-carte bg-carte p-3 shadow-carte">
            <Nombre n={cr.mis.length} t={cr.mis.length > 1 ? "prix mis" : "prix mis"} ton="action" />
            <Nombre n={vides.postes.length} t={vides.postes.length > 1 ? "postes vides" : "poste vide"} />
            <Nombre n={aVerifier.length} t="à vérifier" ton={aVerifier.length > 0 ? "presse" : "neutre"} />
          </section>
          {rien ? (
            <p className="rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">{cr.raison ?? "Aucun prix n'a pu être mis."}</p>
          ) : (
            <p className="rounded-tuile bg-action-douce px-4 py-3 text-courant text-action-texte">{PHRASE_EXCEL}</p>
          )}
          {/* Rien de rempli, ou une feuille à « non » : la feuille de travail, sous son vrai nom. */}
          {(rien || unNon) && (
            <FeuilleDeTravail
              href={d.travail}
              pour={rien ? undefined : "Pour les feuilles où vous avez répondu non : tous vos prix, poste par poste, à reporter vous-même. Ce n'est pas le fichier à remettre."}
            />
          )}
          <Liste titre="À vérifier" ton="presse" lignes={aVerifier.map((m) => ({ cle: `${m.feuille}${m.case}`, t: pos(m), s: `${m.feuille} ${m.case} · ${formatAmount(m.prix)} · ${m.aVerifier ?? ""}` }))} />
          {/* Un mot chacun (étape 14) : « sans prix » (aucun prix connu) et « laissés vides » (un prix existe, il ne va pas dans la case). */}
          <Liste titre="Sans prix" lignes={vides.postes.filter((v) => motCaseVide(v.raison) === "sans prix").map((v, i) => ({ cle: `s${i}`, t: pos(v), s: `${ou(v)} · ${detailCaseVide(v.raison)}` }))} />
          <Liste titre="Laissés vides" lignes={vides.postes.filter((v) => motCaseVide(v.raison) === "laissée vide").map((v, i) => ({ cle: `v${i}`, t: pos(v), s: `${ou(v)} · ${v.raison.trim()}` }))} />
          <Liste titre="Lignes non lues comme des postes" lignes={vides.horsPostes.map((v, i) => ({ cle: `h${i}`, t: pos(v), s: `${ou(v)} · ${v.raison.trim()}` }))} />
          <Liste titre="Déjà remplies par l'adjudicateur" lignes={cr.dejaRemplies.map((v, i) => ({ cle: `d${i}`, t: pos(v), s: `${ou(v)} · ${v.raison.trim()} Jamais touchées.` }))} />
          <Liste titre="Lignes de total" lignes={cr.lignesDeTotal.map((v, i) => ({ cle: `t${i}`, t: pos(v), s: `${ou(v)} · ${v.raison.trim()}` }))} />
          <Liste
            titre="Feuilles non remplies"
            lignes={[
              ...cr.feuilles.map((t, i) => ({ cle: `f${i}`, t, s: "Rien n'y est écrit." })),
              ...aUnites.map((c) => ({ cle: `u${c.feuille}`, t: `« ${c.feuille} » : sa colonne du prix contient des unités (« ${c.texte} » en ${c.case}).`, s: "Rien n'y est écrit." })),
            ]}
          />
          {cr.mis.length > 0 && (
            <details className="group rounded-carte bg-carte shadow-carte">
              <summary className="flex min-h-12 cursor-pointer list-none items-center px-[18px] text-titre-carte font-bold [&::-webkit-details-marker]:hidden">
                {`Les ${cr.mis.length} prix mis`}
              </summary>
              <div className="[&>div+div]:border-t [&>div+div]:border-filet">
                {cr.mis.map((m) => (
                  <div key={`${m.feuille}${m.case}`} className="flex items-baseline gap-3 px-[18px] py-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-courant font-semibold">{pos(m)}</p>
                      <p className="text-second text-encre-2">{`${m.feuille} ${m.case}${m.article ? ` · bibliothèque : ${m.article}` : " · saisi à la main"}`}</p>
                    </div>
                    <b className="text-courant tabular-nums">{formatAmount(m.prix)}</b>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          {refus && (
            <div role="alert" className="rounded-tuile bg-presse-fond px-4 py-3 text-courant text-presse">
              <p className="font-semibold">{refus}</p>
              <button
                type="button"
                onClick={() => {
                  setRefus(null);
                  router.refresh();
                }}
                className="mt-1 inline-flex min-h-12 items-center font-bold underline underline-offset-4"
              >
                Relire le compte rendu
              </button>
            </div>
          )}
          {telechargement && <section className="hidden rounded-carte bg-carte p-4 shadow-carte lg:block">{telechargement}</section>}
          {reponses}
        </div>
      </div>
      {telechargement && <BarreActions className="lg:hidden" principal={telecharge && !d.deposee ? revenir : telechargement} />}
    </div>
  );
}

/** L'offre déposée : tout se lit seulement. */
function Depose() {
  return (
    <p className="mt-3 flex items-center gap-2 rounded-tuile bg-carte-2 px-4 py-3 text-courant">
      <Lock aria-hidden className="size-5 shrink-0 stroke-2" />
      Offre déposée : le bordereau se lit seulement.
    </p>
  );
}

/** « Relancer le chiffrage » sur la série retenue (relancerLeChiffrage du développeur) : son refus dit tel quel. */
function RelancerIci({ projectId, companyId }: { projectId: string; companyId: string }) {
  const router = useRouter();
  const montrer = useMessage();
  const [pending, startTransition] = useTransition();
  return (
    <Bouton
      large
      className="mt-3"
      icone={RotateCw}
      enCours={pending}
      onClick={() =>
        startTransition(async () => {
          let r;
          try {
            r = await relancerLeChiffrage(projectId, companyId);
          } catch {
            r = { error: "Pas de réseau : le chiffrage n'a pas été relancé. Réessayez." };
          }
          montrer(r.error ?? r.message ?? "Le chiffrage est relancé.", r.error ? { duree: 8000 } : undefined);
          router.refresh();
        })
      }
    >
      Relancer le chiffrage
    </Bouton>
  );
}

/** Au-delà de ce nombre de lignes, une liste du compte rendu se replie (vu au navigateur : 32 postes sans prix, 1 500 px). */
const LIGNES_MONTREES = 5;

/** Une liste du compte rendu : rien quand elle est vide ; repliée après cinq lignes, « Voir les N autres » la déplie. */
function Liste({ titre, lignes, ton = "normal" }: { titre: string; lignes: { cle: string; t: string; s: string }[]; ton?: "normal" | "presse" }) {
  const [toutes, setToutes] = useState(false);
  if (lignes.length === 0) return null;
  const replie = !toutes && lignes.length > LIGNES_MONTREES + 1;
  const montrees = replie ? lignes.slice(0, LIGNES_MONTREES) : lignes;
  return (
    <Carte titre={titre} compteur={lignes.length} className="[&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
      {montrees.map((l) => (
        <div key={l.cle} data-ligne className="px-[18px] py-2">
          <p className="text-courant font-semibold">{l.t}</p>
          <p className={cn("text-second", ton === "presse" ? "text-presse" : "text-encre-2")}>{l.s}</p>
        </div>
      ))}
      {replie && (
        <div data-ligne className="px-[18px]">
          <button type="button" onClick={() => setToutes(true)} className="inline-flex min-h-12 items-center text-courant font-bold text-action-texte hover:underline">
            {`Voir les ${lignes.length - LIGNES_MONTREES} autres`}
          </button>
        </div>
      )}
    </Carte>
  );
}

function Nombre({ n, t, ton = "neutre" }: { n: number; t: string; ton?: "action" | "presse" | "neutre" }) {
  return (
    <div className={cn("rounded-tuile px-3 py-2.5", ton === "action" ? "bg-action-douce" : ton === "presse" ? "bg-presse-fond" : "bg-carte-2")}>
      <b className={cn("block text-[26px] leading-tight font-extrabold tabular-nums", ton === "action" ? "text-action-texte" : ton === "presse" ? "text-presse" : "text-encre")}>{n}</b>
      <span className={cn("text-second", ton === "presse" ? "text-presse" : "text-encre-2")}>{t}</span>
    </div>
  );
}

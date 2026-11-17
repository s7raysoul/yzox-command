"use client";

import { CalendarClock, Check, PenLine, Printer, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { BarreActions } from "@/kit/barre-actions";
import { Bouton, BoutonLien, boutonClass } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { decouper } from "@/lettres/morceaux";
import { prepositionDe } from "@/lettres/mots";
import { datesDeRelance, introPostee, messagePostee, peutDirePostee, phraseDeLEtat, type EtatDeuxieme } from "@/lettres/deuxieme-lettre";
import { annulerDeuxiemeLettre, deuxiemeLettrePostee, enregistrerDeuxiemeLettre } from "@/app/(app)/_lettres/actions";
import { jourLong } from "../../panneaux-lettre";

// L'écran de la deuxième lettre par la poste, côté navigateur (dans la manière de « La lettre ») : à qui, ce qui reste à
// compléter, la lettre telle qu'elle partira, le texte à retoucher, un seul bouton en bas qui suit où elle en est (compléter,
// imprimer, « C'est posté »). Chaque geste appelle une action du développeur ; un refus se dit sur place, avec sa phrase.

type Base = { lieu: string; entreprise: { nom: string; court: string }; retour: { href: string; label: string } };

export type DonneesDeuxieme =
  | (Base & { sorte: "refus"; raison: string })
  | (Base & {
      sorte: "relance";
      relanceId: string;
      /** « Deuxième lettre », « Troisième lettre ». */
      nom: string;
      etat: EtatDeuxieme;
      /** La date de départ de la première lettre (« 5 novembre 2026 »). */
      premiereLe: string | null;
      destinataire: { nom: string | null; adresse: string | null; civilite: string | null };
      /** Ce qui manque au destinataire pour imprimer ; null : rien. */
      manque: string | null;
      /** Le texte gardé (la formule générique « Madame, Monsieur, » : la civilité s'applique à la mise en page). */
      texte: { objet: string; corps: string };
      /** La lettre comme le PDF la met en page (letterDocument). */
      papier: { entete: { nom: string; lignes: string[] }; destinataire: string[]; lieuDate: string; objet: string | null; paragraphes: string[]; signature: string[] };
      /** Les passages à compléter selon la base (relance_postale_trous). */
      passages: { jeton: string; libelle: string }[];
      imprimerHref: string | null;
      imprimeeLe: string | null;
      posteeLe: string | null;
      /** Le jour où la base l'a annulée d'office (le suivi de la lettre terminé) ; null sinon. */
      annuleeLe: string | null;
      /** La prochaine relance posée par « Oui, postée » (« vendredi 27 novembre »). */
      prochaine: string | null;
      /** La date que la base posera sans autre choix (AAAA-MM-JJ). */
      prochaineProposee: string;
      aujourdhui: string;
    });

type Relance = Extract<DonneesDeuxieme, { sorte: "relance" }>;

const PAPIER = "mx-3 rounded-[10px] border border-filet bg-carte px-5 py-5 text-courant leading-[1.75] text-encre shadow-carte lg:mx-0 lg:px-12 lg:py-11";
const TROU = "rounded-md px-1 py-1 font-semibold box-decoration-clone bg-presse-fond text-presse shadow-[inset_0_-2px_0_var(--presse-point)] hover:bg-presse-filet";
// Le bouton qui dit ce qui reste (la forme du bouton principal, en orangé), comme sur la lettre.
const RESTE =
  "inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-full bg-presse-fond px-[22px] py-2 text-center text-bouton leading-tight font-bold text-presse select-none hover:bg-presse-filet disabled:cursor-not-allowed disabled:opacity-45";
const CHAMP =
  "w-full rounded-[14px] border-[1.5px] border-filet-fort bg-carte px-3.5 py-3 text-[17px] leading-relaxed text-encre placeholder:text-encre-3 focus:border-action focus:outline-none";
const PAS_DE_RESEAU = "Pas de réseau : rien n'a été changé. Réessayez.";

export function EcranDeuxieme({ donnees: d }: { donnees: DonneesDeuxieme }) {
  if (d.sorte === "refus") {
    return (
      <>
        <EnTeteSousPage retour={d.retour} titre="Lettre de relance" />
        <Titre d={d} nom="Lettre de relance" />
        <div className="px-3 pt-4">
          <Carte titre="Pas de lettre de relance ici">
            <p role="alert" className="px-[18px] pb-3 text-courant text-encre-2">
              {d.raison}
            </p>
            <div className="px-[18px] pb-3">
              <BoutonLien href={d.retour.href} variante="secondaire" taille="compacte">
                Revenir à la lettre
              </BoutonLien>
            </div>
          </Carte>
        </div>
      </>
    );
  }
  return <EcranRelance d={d} />;
}

function Titre({ d, nom }: { d: Base; nom: string }) {
  return (
    <div className="px-5 pt-2.5">
      <h1 className="text-titre [overflow-wrap:anywhere]">{d.lieu}</h1>
      <p className="mt-1 text-second text-encre-2">
        {`${nom} ${prepositionDe(d.entreprise.nom)}`}
        <b className="font-bold text-encre">{d.entreprise.nom}</b>
        {" · relance par la poste"}
      </p>
    </div>
  );
}

function EcranRelance({ d }: { d: Relance }) {
  const router = useRouter();
  const montrer = useMessage();
  const [corriger, setCorriger] = useState(false);
  const [destinataire, setDestinataire] = useState(false);
  const [postee, setPostee] = useState(false);
  const [annuler, setAnnuler] = useState(false);
  // Imprimée dans cette visite (le PDF s'ouvre à côté) : « C'est posté » devient le geste principal, mais seulement pour le texte
  // et le destinataire imprimés (relecture finale du lot 4) : corrigée ensuite, elle est de nouveau « à imprimer ».
  const cleTexte = JSON.stringify([d.texte.objet, d.texte.corps, d.destinataire]);
  const [imprimeSur, setImprimeSur] = useState<string | null>(null);
  const imprimeeIci = imprimeSur === cleTexte;
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Postée ou annulée d'office (le suivi terminé) : elle ne change plus, aucun geste d'impression ni « C'est posté ».
  const annulee = d.etat === "annulee";
  const ouverte = d.etat !== "postee" && !annulee;
  const etat: EtatDeuxieme = imprimeeIci && d.etat === "a_imprimer" ? "imprimee" : d.etat;
  const postable = peutDirePostee(d.etat, imprimeeIci);
  // De retour du PDF (l'onglet reprend la main) : la base est relue, elle dit si l'impression a bien été notée.
  useEffect(() => {
    if (imprimeSur === null) return;
    const relire = () => router.refresh();
    window.addEventListener("focus", relire);
    return () => window.removeEventListener("focus", relire);
  }, [imprimeSur, router]);

  function geste(appel: () => Promise<{ error: string } | object>, suite: (r: object) => void) {
    setErreur(null);
    startTransition(async () => {
      let r: { error: string } | object;
      try {
        r = await appel();
      } catch {
        r = { error: PAS_DE_RESEAU };
      }
      if ("error" in r) {
        // Le refus de l'action, tel quel (« La deuxième lettre par la poste n'est pas encore installée dans la base : rien n'a
        // été changé. », une date hors des bornes, une relance déjà postée…) : dit sur place et gardé à l'écran.
        setErreur(r.error);
        return;
      }
      suite(r);
    });
  }

  const passages = d.passages.length;
  const aCompleter = () => (passages === 0 && d.manque ? setDestinataire(true) : setCorriger(true));

  return (
    <>
      <EnTeteSousPage retour={d.retour} titre={d.nom} />
      <Titre d={d} nom={d.nom} />
      <p className="mt-1.5 px-5 text-[18px] leading-[1.4] font-medium text-pretty">
        {phraseDeLEtat(etat, { passages, manque: d.manque, imprimeeLe: d.imprimeeLe, posteeLe: d.posteeLe, prochaine: d.prochaine, annuleeLe: d.annuleeLe })}
      </p>
      {d.premiereLe && (
        <p className="mt-1 px-5 text-second text-encre-2">
          {annulee ? `Elle devait relancer la lettre postée le ${d.premiereLe}. Elle ne s'imprime plus.` : `Elle relance la lettre postée le ${d.premiereLe}, restée sans réponse.`}
        </p>
      )}

      <div className="flex flex-col gap-3 pt-4">
        <Carte titre="À qui" className="mx-3 lg:mx-0">
          <div className="flex items-start justify-between gap-3 px-[18px] pb-3">
            <div className="min-w-0 text-courant [overflow-wrap:anywhere]">
              <p className="font-semibold">{d.destinataire.nom?.trim() || "Nom à compléter"}</p>
              {(d.destinataire.adresse ?? "")
                .split("\n")
                .filter((l) => l.trim())
                .map((l, i) => (
                  <p key={i} className="text-encre-2">
                    {l}
                  </p>
                ))}
              {ouverte && d.manque && <p className="mt-1 text-second font-semibold text-presse">{`Il manque ${d.manque}.`}</p>}
            </div>
            {ouverte && (
              <Bouton variante="discret" taille="compacte" onClick={() => setDestinataire(true)}>
                Modifier
              </Bouton>
            )}
          </div>
        </Carte>

        {ouverte && passages > 0 && (
          <Carte ton="presse" titre={passages > 1 ? `${passages} passages à compléter` : "1 passage à compléter"} className="mx-3 lg:mx-0">
            <ul className="px-[18px] pb-1 text-courant">
              {d.passages.map((p, i) => (
                <li key={`${p.jeton}-${i}`} className="py-1">
                  {p.libelle || p.jeton}
                </li>
              ))}
            </ul>
            <p className="px-[18px] pb-3 text-second text-encre-2">
              {passages > 1 ? "Ils retiennent l'impression : complétez-les dans le texte." : "Il retient l'impression : complétez-le dans le texte."}
            </p>
          </Carte>
        )}

        <p className="px-5 text-second font-semibold text-encre-2">{ouverte ? "Telle qu'elle partira" : annulee ? "Telle qu'elle était préparée" : "Telle qu'elle est partie"}</p>
        {corriger ? (
          <CorrigerTexte d={d} onFermer={() => setCorriger(false)} onFait={(m) => {
            setImprimeSur(null);
            setCorriger(false);
            montrer(m);
            router.refresh();
          }} />
        ) : (
          <Papier d={d} onPassage={ouverte ? () => setCorriger(true) : undefined} />
        )}

        {ouverte && !corriger && (
          <div className="flex flex-wrap gap-2 px-3 lg:px-0">
            <Bouton variante="secondaire" taille="compacte" icone={PenLine} onClick={() => setCorriger(true)}>
              Corriger le texte
            </Bouton>
            <Bouton variante="discret" taille="compacte" icone={Trash2} onClick={() => setAnnuler(true)}>
              {`Annuler cette ${d.nom.toLowerCase()}`}
            </Bouton>
          </div>
        )}

        {erreur && !postee && !destinataire && !annuler && (
          <p role="alert" className="mx-5 text-second font-semibold text-erreur">
            {erreur}
          </p>
        )}

        {!ouverte && (
          <div className="flex flex-col gap-1 px-3 lg:px-0">
            <BoutonLien href={d.retour.href} variante="secondaire" large>
              Revenir à la lettre
            </BoutonLien>
            {d.imprimerHref && (
              <a href={d.imprimerHref} target="_blank" rel="noreferrer" className="inline-flex min-h-12 items-center justify-center gap-2 text-[15px] font-bold text-action-texte hover:underline">
                <Printer aria-hidden className="size-[18px]" />
                Réimprimer le PDF
              </a>
            )}
          </div>
        )}
      </div>

      {ouverte && !corriger && (
        <BarreActions
          principal={
            etat === "a_completer" ? (
              <button type="button" onClick={aCompleter} className={RESTE}>
                <PenLine aria-hidden className="size-[22px]" />
                {passages > 0 ? (passages > 1 ? `Compléter les ${passages} passages` : "Compléter le passage") : "Compléter le destinataire"}
              </button>
            ) : etat === "imprimee" && postable ? (
              <div className="flex flex-col gap-1">
                <Bouton large icone={Check} onClick={() => setPostee(true)} enCours={pending}>
                  C&apos;est posté
                </Bouton>
                {d.imprimerHref && (
                  <a href={d.imprimerHref} target="_blank" rel="noreferrer" className="inline-flex min-h-12 items-center justify-center gap-2 text-[15px] font-bold text-action-texte hover:underline">
                    <Printer aria-hidden className="size-[18px]" />
                    Réimprimer le PDF
                  </a>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {d.imprimerHref ? (
                  <a href={d.imprimerHref} target="_blank" rel="noreferrer" onClick={() => setImprimeSur(cleTexte)} className={boutonClass({ large: true })}>
                    <Printer aria-hidden />
                    Imprimer la lettre (PDF)
                  </a>
                ) : (
                  <Bouton large icone={Printer} disabled>
                    Imprimer la lettre (PDF)
                  </Bouton>
                )}
                {/* Pas de « c'est posté » ici : le texte actuel n'a jamais été imprimé (la base le refuserait). */}
              </div>
            )
          }
        />
      )}

      <PanneauPostee
        d={d}
        imprimeeIci={imprimeeIci}
        ouvert={postee && postable}
        pending={pending}
        erreur={erreur}
        onFermer={() => setPostee(false)}
        onOui={(choisie) =>
          geste(
            () => deuxiemeLettrePostee(d.relanceId, choisie),
            (r) => {
              setPostee(false);
              const prochaine = (r as { prochaineRelanceLe?: string | null }).prochaineRelanceLe ?? null;
              montrer(messagePostee(d.nom, prochaine ? jourLong(prochaine) : null));
              router.refresh();
            },
          )
        }
      />

      <PanneauDestinataire
        d={d}
        ouvert={destinataire}
        pending={pending}
        erreur={erreur}
        onFermer={() => setDestinataire(false)}
        onEnregistrer={(modifs) =>
          geste(
            () => enregistrerDeuxiemeLettre(d.relanceId, modifs),
            () => {
              setImprimeSur(null);
              setDestinataire(false);
              montrer(d.etat === "imprimee" ? "Destinataire enregistré : la lettre est à réimprimer." : "Destinataire enregistré.");
              router.refresh();
            },
          )
        }
      />

      <Panneau
        ouvert={annuler}
        onFermer={() => setAnnuler(false)}
        verrouille={pending}
        titre={`Annuler cette ${d.nom.toLowerCase()} ?`}
        intro="Elle est retirée, et ce qui est déjà parti ne change pas. Vous pourrez en écrire une autre depuis la lettre."
      >
        <div className="flex flex-col gap-2">
          {erreur && annuler && (
            <p role="alert" className="text-second font-semibold text-erreur">
              {erreur}
            </p>
          )}
          <Bouton
            large
            icone={Trash2}
            enCours={pending}
            onClick={() =>
              geste(
                () => annulerDeuxiemeLettre(d.relanceId),
                () => {
                  setAnnuler(false);
                  montrer(`${d.nom} annulée.`);
                  router.push(d.retour.href);
                },
              )
            }
          >
            Oui, l&apos;annuler
          </Bouton>
          <Bouton large variante="secondaire" disabled={pending} onClick={() => setAnnuler(false)}>
            Non, la garder
          </Bouton>
        </div>
      </Panneau>
    </>
  );
}

/** Un bloc de la lettre : du texte, et les passages à compléter surlignés (au toucher : la correction du texte). */
function Passages({ texte, onPassage }: { texte: string; onPassage?: () => void }) {
  return (
    <>
      {decouper(texte).map((m, i) =>
        m.sorte === "texte" ? (
          <span key={i}>{m.texte}</span>
        ) : onPassage ? (
          <span
            key={i}
            role="button"
            tabIndex={0}
            onClick={onPassage}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onPassage();
              }
            }}
            className={cn(TROU, "cursor-pointer focus-visible:outline-3 focus-visible:outline-focus")}
          >
            {m.jeton}
          </span>
        ) : (
          <span key={i} className={TROU}>
            {m.jeton}
          </span>
        ),
      )}
    </>
  );
}

/** La lettre comme le PDF la met en page ; les passages à compléter, surlignés, ouvrent la correction du texte. */
function Papier({ d, onPassage }: { d: Relance; onPassage?: () => void }) {
  const p = d.papier;
  return (
    <div className={PAPIER}>
      <div className="text-second leading-snug text-encre-2">
        <p className="text-courant font-bold text-encre">{p.entete.nom}</p>
        {p.entete.lignes.map((l, i) => (
          <p key={i}>{l}</p>
        ))}
      </div>
      <div className="mt-5 ml-[34%] text-second leading-snug">
        {p.destinataire.length > 0 ? p.destinataire.map((l, i) => <p key={i}>{l}</p>) : <p className="text-encre-2">(destinataire à compléter)</p>}
      </div>
      <p className="mt-4 ml-[34%] text-second">{p.lieuDate}</p>
      {p.objet && (
        <p className="mt-5 mb-3 font-bold">
          <Passages texte={p.objet} onPassage={onPassage} />
        </p>
      )}
      {p.paragraphes.map((para, i) => (
        <p key={i} className="mb-3.5 whitespace-pre-line last:mb-0">
          <Passages texte={para} onPassage={onPassage} />
        </p>
      ))}
      {p.signature.length > 0 && (
        <div className="mt-6">
          {p.signature.map((l, i) => (
            <p key={i}>{l}</p>
          ))}
        </div>
      )}
    </div>
  );
}

const lignesPour = (t: string) => Math.min(24, Math.max(6, t.split("\n").length + Math.ceil(t.length / 46)));

/**
 * « Corriger le texte » : l'objet et le texte gardés (le modèle, retouché ou non), enregistrés par enregistrerDeuxiemeLettre.
 * Une lettre déjà imprimée repasse « à imprimer » (la base) : c'est dit. Rien ne part.
 */
function CorrigerTexte({ d, onFermer, onFait }: { d: Relance; onFermer: () => void; onFait: (message: string) => void }) {
  const [objet, setObjet] = useState(d.texte.objet);
  const [corps, setCorps] = useState(d.texte.corps);
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function enregistrer() {
    const modifs: { objet?: string; texte?: string } = {};
    if (objet.trim() !== d.texte.objet.trim()) modifs.objet = objet.trim();
    if (corps !== d.texte.corps) modifs.texte = corps;
    if (Object.keys(modifs).length === 0) {
      onFermer();
      return;
    }
    if (modifs.texte !== undefined && !modifs.texte.trim()) {
      setErreur("Le texte de la lettre ne peut pas être vide.");
      return;
    }
    setErreur(null);
    startTransition(async () => {
      let r: { imprimeeLe: string | null } | { error: string };
      try {
        r = await enregistrerDeuxiemeLettre(d.relanceId, modifs);
      } catch {
        r = { error: PAS_DE_RESEAU };
      }
      if ("error" in r) {
        setErreur(r.error);
        return;
      }
      onFait(d.etat === "imprimee" ? "Texte enregistré : la lettre est à réimprimer." : "Texte enregistré.");
    });
  }

  return (
    <div className="mx-3 flex flex-col gap-3 rounded-carte bg-carte px-[18px] py-4 shadow-carte lg:mx-0">
      {d.passages.length > 0 && (
        <p className="text-second font-semibold text-presse">{`Remplacez ${d.passages.length > 1 ? "chaque passage entre crochets" : "le passage entre crochets"}, ou retirez-le.`}</p>
      )}
      <label className="flex flex-col gap-1.5">
        <span className="text-second font-semibold text-encre-2">Objet</span>
        <input value={objet} onChange={(e) => setObjet(e.target.value)} className={cn(CHAMP, "min-h-12")} placeholder="Sans objet" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-second font-semibold text-encre-2">Texte</span>
        <textarea value={corps} onChange={(e) => setCorps(e.target.value)} rows={lignesPour(corps)} className={CHAMP} />
      </label>
      <p className="text-second text-encre-2">« Madame, Monsieur, » devient « Madame Dupont, » à l&apos;impression quand la civilité du destinataire est choisie.</p>
      {erreur && (
        <p role="alert" className="text-second font-semibold text-erreur">
          {erreur}
        </p>
      )}
      <div className="flex flex-col gap-2 min-[480px]:flex-row">
        <Bouton icone={Check} onClick={enregistrer} enCours={pending}>
          Enregistrer
        </Bouton>
        <Bouton variante="secondaire" disabled={pending} onClick={onFermer}>
          Annuler
        </Bouton>
      </div>
    </div>
  );
}

const CIVILITES = [
  { valeur: "madame", label: "Madame" },
  { valeur: "monsieur", label: "Monsieur" },
  { valeur: "", label: "Ni l'un ni l'autre" },
] as const;

/** « Modifier » le destinataire de la deuxième lettre seule (la lettre partie ne change pas). */
function PanneauDestinataire({
  d,
  ouvert,
  pending,
  erreur,
  onFermer,
  onEnregistrer,
}: {
  d: Relance;
  ouvert: boolean;
  pending: boolean;
  erreur: string | null;
  onFermer: () => void;
  onEnregistrer: (modifs: { recipient_name?: string; recipient_address?: string; recipient_civilite?: string }) => void;
}) {
  const [nom, setNom] = useState(d.destinataire.nom ?? "");
  const [adresse, setAdresse] = useState(d.destinataire.adresse ?? "");
  const [civilite, setCivilite] = useState(d.destinataire.civilite ?? "");
  function enregistrer() {
    const modifs: { recipient_name?: string; recipient_address?: string; recipient_civilite?: string } = {};
    if (nom.trim() !== (d.destinataire.nom ?? "").trim()) modifs.recipient_name = nom.trim();
    if (adresse.trim() !== (d.destinataire.adresse ?? "").trim()) modifs.recipient_address = adresse.trim();
    if (civilite !== (d.destinataire.civilite ?? "")) modifs.recipient_civilite = civilite;
    if (Object.keys(modifs).length === 0) onFermer();
    else onEnregistrer(modifs);
  }
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} verrouille={pending} titre={`À qui part la ${d.nom.toLowerCase()}`} intro="Pour cette lettre seulement : ce qui est déjà parti ne change pas.">
      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-second font-semibold text-encre-2">Nom</span>
          <input value={nom} onChange={(e) => setNom(e.target.value)} className={cn(CHAMP, "min-h-12")} autoComplete="off" />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-second font-semibold text-encre-2">Adresse, avec le numéro postal</span>
          <textarea value={adresse} onChange={(e) => setAdresse(e.target.value)} rows={3} className={CHAMP} autoComplete="off" />
        </label>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="pb-1.5 text-second font-semibold text-encre-2">Formule d&apos;appel</legend>
          <div className="flex flex-wrap gap-2">
            {CIVILITES.map((c) => (
              <button
                key={c.valeur}
                type="button"
                aria-pressed={civilite === c.valeur}
                onClick={() => setCivilite(c.valeur)}
                className={cn("min-h-12 rounded-full px-4 text-[16px] font-semibold", civilite === c.valeur ? "bg-encre text-fond" : "bg-carte text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)]")}
              >
                {c.label}
              </button>
            ))}
          </div>
        </fieldset>
        {erreur && ouvert && (
          <p role="alert" className="text-second font-semibold text-erreur">
            {erreur}
          </p>
        )}
        <Bouton large icone={Check} onClick={enregistrer} enCours={pending}>
          Enregistrer
        </Bouton>
        <Bouton large variante="secondaire" disabled={pending} onClick={onFermer}>
          Annuler
        </Bouton>
      </div>
    </Panneau>
  );
}

/** « C'est posté » : la date de la prochaine relance proposée (la règle de la base), à changer d'un appui, puis « Oui, postée ». */
function PanneauPostee({
  d,
  imprimeeIci,
  ouvert,
  pending,
  erreur,
  onFermer,
  onOui,
}: {
  d: Relance;
  imprimeeIci: boolean;
  ouvert: boolean;
  pending: boolean;
  erreur: string | null;
  onFermer: () => void;
  onOui: (prochaine: string | null) => void;
}) {
  const bornes = datesDeRelance(d.prochaineProposee, d.aujourdhui);
  const [date, setDate] = useState(d.prochaineProposee);
  const [changer, setChanger] = useState(false);
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} verrouille={pending} titre={`${d.nom} postée ?`} intro={introPostee(d.imprimeeLe, imprimeeIci)}>
      <div className="flex flex-col gap-2">
        <div className="rounded-tuile bg-action-douce px-4 py-2 text-courant text-action-texte">
          {/* La date et « Changer » sur une ligne, comme « Le suivi » de la lettre (vu au navigateur, étape 15 : le lien dans la
              phrase écartait les lignes). */}
          <div className="flex items-center gap-2">
            <CalendarClock aria-hidden className="size-5 shrink-0" />
            <p className="min-w-0 flex-1 py-1.5">{`Prochaine relance le ${jourLong(date)}.`}</p>
            {!changer && (
              <button type="button" onClick={() => setChanger(true)} className="-mr-2 inline-flex min-h-11 shrink-0 items-center px-2 font-bold underline underline-offset-4">
                Changer
              </button>
            )}
          </div>
          {changer && (
            <div className="mt-2 flex flex-wrap gap-2">
              {bornes.choix.map((j) => (
                <button
                  key={j}
                  type="button"
                  aria-pressed={date === j}
                  onClick={() => setDate(j)}
                  className={cn("min-h-12 rounded-full px-4 text-[16px] font-semibold", date === j ? "bg-encre text-fond" : "bg-carte text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)]")}
                >
                  {jourLong(j)}
                </button>
              ))}
              <label className="flex min-h-12 items-center gap-2 rounded-full bg-carte px-4 text-[16px] font-semibold text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)]">
                <span>Autre date</span>
                <input type="date" min={bornes.min} max={bornes.max} value={bornes.choix.includes(date) ? "" : date} onChange={(e) => e.target.value && setDate(e.target.value)} className="bg-transparent text-[16px]" />
              </label>
            </div>
          )}
        </div>
        {erreur && ouvert && (
          <p role="alert" className="text-second font-semibold text-erreur">
            {erreur}
          </p>
        )}
        {/* La date proposée telle quelle : la base la pose elle-même (null) ; une autre date est envoyée. */}
        <Bouton large icone={Check} onClick={() => onOui(date === d.prochaineProposee ? null : date)} enCours={pending}>
          Oui, postée
        </Bouton>
        <Bouton large variante="secondaire" disabled={pending} onClick={onFermer}>
          Pas encore
        </Bouton>
      </div>
    </Panneau>
  );
}

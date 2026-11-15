"use client";

import { ChevronLeft, ChevronRight, Eraser } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { barrePouceClass } from "@/components/ui/barre-pouce";
import { Button, ButtonLink, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { FormMessage, inputClass, labelClass, textareaClass } from "@/components/ui/field";
import type { OfferContent } from "@/offers/draft";
import { CHAMP_LABELS, PLACEHOLDER_RE, nomDuTrou, remplirTrou, valeurDeFiche, type Trou, type TrouChamp } from "@/offers/holes";
import { ofName } from "../../../../tri/labels";
import { fillHole } from "../actions";

/** Geste final, à 0 trou : la messagerie (prise de contact avec destinataire), le Word (offre) ou le retour à À valider. */
export type TrousFinal = { label: string; href: string; kind: "mailto" | "word" | "lien" };

type Ligne = { trou: Trou; fait: boolean };

const NBSP = " ";
// Champs longs : une zone de texte de 3 lignes ; les autres, un champ de 48 px où Entrée vaut « Trou suivant ».
const LONGS: readonly TrouChamp[] = ["cover_letter", "approach", "references_intro", "email_body"];
const champCourtClass = inputClass.replace("h-(--control-h)", "h-12");
// Libellé d'un bouton : sur deux lignes plutôt que coupé (« Trou précédent » dans 115 px à 390 de large ; les boutons ont
// 64 px de haut au doigt).
const libelleClass = "line-clamp-2 min-w-0 whitespace-normal text-center leading-tight";

function cle(t: Pick<Trou, "ordre">) {
  return String(t.ordre);
}

/** « Organisation et méthodologie », « Question 2 » : le champ qui contient le trou, au-dessus de son paragraphe. */
function nomDuChamp(t: Trou) {
  const nom = CHAMP_LABELS[t.champ];
  return `${nom.charAt(0).toUpperCase()}${nom.slice(1)}${t.indice !== null ? ` ${t.indice + 1}` : ""}`;
}

/** Texte désigné par le trou dans le contenu (champ, indice). */
function texteDuChamp(content: OfferContent, t: Trou): string | null {
  if (t.champ === "documents_checklist") return t.indice !== null ? (content.documents_checklist[t.indice]?.item ?? null) : null;
  if (t.champ === "questions") return t.indice !== null ? (content.questions[t.indice] ?? null) : null;
  return typeof content[t.champ] === "string" ? content[t.champ] : null;
}

// Trou courant : encadré ; scroll-mt-40 le garde sous l'en-tête collé (barre du haut et en-tête du trou : 145 px).
const courantClass = "scroll-mt-40 rounded-[3px] px-0.5 ring-2 ring-accent box-decoration-clone";

/**
 * Paragraphe du trou (texte entre deux lignes vides) : le trou courant encadré, les autres trous en lavis rouge, sans
 * soulignement (le souligné dit « pièce »). Sans texte lisible (contenu changé), le contexte lu en base.
 */
function Paragraphe({ texte, trou, courantRef }: { texte: string | null; trou: Trou; courantRef: React.Ref<HTMLSpanElement> }) {
  const jetons = texte ? [...texte.matchAll(new RegExp(PLACEHOLDER_RE.source, PLACEHOLDER_RE.flags))] : [];
  const courant = jetons[trou.rang - 1];
  if (!texte || !courant || courant[0] !== trou.jeton) {
    return (
      <p className="text-body text-fg-2">
        {trou.contexte}
        <span ref={courantRef} className={courantClass}>
          {trou.jeton}
        </span>
      </p>
    );
  }
  const at = courant.index;
  const debut = (() => {
    const avant = [...texte.slice(0, at).matchAll(/\n[ \t]*\n/g)].at(-1);
    return avant ? avant.index + avant[0].length : 0;
  })();
  const suite = /\n[ \t]*\n/.exec(texte.slice(at));
  const fin = suite ? at + suite.index : texte.length;
  const morceaux: React.ReactNode[] = [];
  let curseur = debut;
  for (const m of jetons) {
    if (m.index < debut || m.index >= fin) continue;
    if (m.index > curseur) morceaux.push(texte.slice(curseur, m.index));
    morceaux.push(
      <span
        key={m.index}
        ref={m === courant ? courantRef : undefined}
        className={m === courant ? courantClass : "rounded-[3px] px-0.5 bg-signal-soft font-medium box-decoration-clone"}
      >
        {m[0]}
      </span>,
    );
    curseur = m.index + m[0].length;
  }
  if (fin > curseur) morceaux.push(texte.slice(curseur, fin));
  return <p className="text-body whitespace-pre-line break-words text-fg-2">{morceaux}</p>;
}

/**
 * « Trou par trou » : chaque « [à compléter] » des textes qui sortent, dans l'ordre de lecture, avec son paragraphe et un
 * champ. Les boutons sont sous le champ, dans le flux (le clavier de l'iPhone cache les barres fixées en bas). Un trou de
 * fiche arrive prérempli par la fiche ; un trou de signature se retire. À 0 trou, le geste final ; rien ne part sans lui.
 * Les trous et le contenu sont gardés ici après le premier rendu : le rendu du serveur qui suit chaque écriture ne les
 * remplace pas (la position du patron resterait sinon sur une liste renumérotée).
 */
export function TrousEditeur({
  draftId,
  trous: trousLus,
  content: contentLu,
  company,
  signature,
  final,
  word,
  quitHref,
  feuilleHref,
}: {
  draftId: string;
  trous: Trou[];
  content: OfferContent;
  company: { short: string; signatory_name: string | null; phone: string | null; email: string | null; base_locality: string | null };
  /** Signature de la fiche en une ligne (signatureBlock) ; null si la fiche n'a ni signataire ni signature. */
  signature: string | null;
  final: TrousFinal;
  /** Offre : renseignements vides du Word (« Le Word laisse 11 renseignements vides : fiche d'Uniform. ») et la fiche. */
  word: { text: string; href: string } | null;
  quitHref: string;
  feuilleHref: string;
}) {
  const [lignes, setLignes] = useState<Ligne[]>(() => trousLus.map((trou) => ({ trou, fait: false })));
  const [content, setContent] = useState(contentLu);
  const [index, setIndex] = useState(0);
  const [valeurs, setValeurs] = useState<Record<string, string>>(() =>
    Object.fromEntries(trousLus.map((t) => [cle(t), valeurDeFiche(t, company) ?? ""])),
  );
  const [retour, setRetour] = useState<{ error?: string; message?: string } | null>(null);
  const [termine, setTermine] = useState(trousLus.length === 0);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const champ = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const zone = useRef<HTMLDivElement>(null);
  const rangee = useRef<HTMLDivElement>(null);
  const courant = useRef<HTMLSpanElement>(null);
  const total = lignes.length;

  // Le champ avait le focus quand le patron est passé au trou suivant : le nouveau champ le reprend.
  const garderClavier = useRef(false);

  // #trou-<ordre> : ce trou d'abord. L'ancre n'arrive qu'au navigateur : lue une fois, après le premier rendu, sur la liste
  // de l'ouverture (les rendus suivants du serveur ne la relisent pas).
  const ouverture = useRef(trousLus);
  useEffect(() => {
    const match = /^#trou-(\d+)$/.exec(window.location.hash);
    const at = match ? ouverture.current.findIndex((t) => t.ordre === Number(match[1])) : -1;
    if (at > 0) window.requestAnimationFrame(() => setIndex(at));
  }, []);

  const ligne = lignes[index];
  const trou = ligne?.trou;
  const precedent = lignes.slice(0, index).findLastIndex((l) => !l.fait);
  const suivant = lignes.findIndex((l, i) => i > index && !l.fait);
  const dernier = suivant < 0;
  const estSignature = trou?.champ_fiche === "signature";
  const long = trou ? LONGS.includes(trou.champ) : false;
  const valeur = trou ? (valeurs[cle(trou)] ?? "") : "";
  const prerempli = trou && trou.champ_fiche && !estSignature ? valeurDeFiche(trou, company) : null;

  // Nouveau trou : le champ reprend le focus (le clavier reste ouvert) et iOS le fait défiler au-dessus du clavier. Sans
  // clavier (ouverture, #trou-5, geste à la souris), le trou vient en haut de l'écran, sous la barre du haut (scroll-mt-24),
  // puis, si son paragraphe est long, juste assez plus bas pour que ses boutons sortent de sous la barre d'onglets ; l'en-tête
  // du trou reste collé sous la barre du haut, et le trou lui-même ne passe pas dessous.
  useEffect(() => {
    if (!garderClavier.current) {
      zone.current?.scrollIntoView({ block: "start" });
      rangee.current?.scrollIntoView({ block: "nearest" });
      courant.current?.scrollIntoView({ block: "nearest" });
      return;
    }
    garderClavier.current = false;
    if (champ.current && document.activeElement !== champ.current) champ.current.focus();
  }, [index]);

  /** Prochain trou à remplir après `at` ; au bout, le premier passé ; -1 s'il n'en reste aucun. */
  function prochain(liste: Ligne[], at: number) {
    const apres = liste.findIndex((l, i) => i > at && !l.fait);
    return apres >= 0 ? apres : liste.findIndex((l) => !l.fait);
  }

  function avancer(liste: Ligne[]) {
    const next = prochain(liste, index);
    if (next < 0) setTermine(true);
    else setIndex(next);
  }

  function valider() {
    if (!trou || pending) return;
    garderClavier.current = document.activeElement === champ.current;
    const reponse = valeur.trim();
    // Champ vide : on passe au trou suivant sans rien écrire.
    if (!estSignature && !reponse) {
      setRetour(null);
      avancer(lignes);
      return;
    }
    const cible = { champ: trou.champ, indice: trou.indice, rang: trou.rang, jeton: trou.jeton };
    startTransition(async () => {
      let result;
      try {
        result = await fillHole(draftId, cible, estSignature ? "" : reponse, estSignature || undefined);
      } catch (e) {
        // Une TypeError : la requête n'est pas partie (hors réseau). Toute autre erreur est une réponse inattendue : en pratique
        // la session expirée, que le proxy renvoie vers /login ; le rafraîchissement du routeur suit cette redirection.
        if (e instanceof TypeError) result = { error: "Pas de réseau : réessayez." };
        else {
          result = { error: "Session expirée : reconnectez-vous." };
          router.refresh();
        }
      }
      setRetour(result);
      if (result.error) return;
      // Même écriture qu'au serveur : le paragraphe suivant se lit sur le contenu à jour.
      setContent((c) => remplirTrou(c, cible, reponse, { retirer: estSignature }) ?? c);
      // Le jeton retiré décale les suivants du même texte : leur rang baisse d'un.
      const liste = lignes.map((l, i) => {
        if (i === index) return { ...l, fait: true };
        const memeTexte = l.trou.champ === trou.champ && l.trou.indice === trou.indice && l.trou.rang > trou.rang;
        return memeTexte && !l.fait ? { ...l, trou: { ...l.trou, rang: l.trou.rang - 1 } } : l;
      });
      setLignes(liste);
      if (result.restants === 0) setTermine(true);
      else avancer(liste);
    });
  }

  // Les boutons ne prennent pas le focus au doigt : le champ le garde, et le clavier de l'iPhone reste ouvert.
  const garderFocus = (e: React.PointerEvent) => {
    if (champ.current && document.activeElement === champ.current) e.preventDefault();
  };

  const quitter = (
    <ButtonLink href={quitHref} variant="ghost" size="sm" className="-ml-3">
      Quitter le mode trou par trou
    </ButtonLink>
  );

  if (termine || !trou) {
    const finalClass = buttonClass({ variant: "primary", className: barrePouceClass("principal") });
    return (
      <div data-trous className="space-y-4">
        {retour?.message && <FormMessage tone="success">{retour.message}</FormMessage>}
        <p className="font-display text-section text-fg">Aucun trou dans cette lettre.</p>
        {/* Le Word d'une offre garde ses « [à compléter] » tant que la fiche n'a pas ses renseignements : la lettre n'est pas
            prête pour autant. */}
        {word && (
          <p className="text-small text-fg-2">
            {word.text}{" "}
            <Link href={word.href} className="inline-flex min-h-11 items-center font-medium text-accent underline underline-offset-[3px] hover:text-accent-hover pointer-fine:min-h-0">
              Compléter la fiche
            </Link>
          </p>
        )}
        <div className="grid grid-cols-1">
          {final.kind === "lien" ? (
            <Link href={final.href} className={finalClass}>
              <span className="truncate">{final.label}</span>
            </Link>
          ) : (
            <a href={final.href} className={finalClass}>
              <span className="truncate">{final.label}</span>
            </a>
          )}
        </div>
        {quitter}
      </div>
    );
  }

  const position = index + 1;
  const principal = estSignature ? "Retirer ce trou" : dernier ? "Remplir ce dernier trou" : "Trou suivant";
  const idChamp = `trou-${trou.ordre}-reponse`;
  // Trou de signature : on peut le laisser et passer au suivant sans rien écrire (rien sans le geste) ; inactif s'il est le
  // seul trou qui reste.
  const ailleurs = prochain(lignes, index);
  const sansSuivant = ailleurs < 0 || ailleurs === index;

  return (
    <div ref={zone} data-trous id={`trou-${trou.ordre}`} className="scroll-mt-24 space-y-4">
      {/* En-tête collé sous la barre du haut (57 px au téléphone, 65 à l'ordinateur) : sur un long paragraphe, le défilement
          qui montre les boutons ne le cache plus. Il couvre la largeur du panneau (p-5, lg:p-6) ; -mt-2 et pt-2 : au repos, il
          garde sa place ; mb-0 l'emporte sur space-y-4, pb-1.5 garde 6 px avant le paragraphe. */}
      <div className="sticky top-[calc(3.5rem+1px+env(safe-area-inset-top))] z-10 -mx-5 -mt-2 mb-0 space-y-1.5 bg-surface px-5 pt-2 pb-1.5 lg:top-[calc(4rem+1px)] lg:-mx-6 lg:px-6">
        <h3 className="font-display text-section text-fg">
          Trou {position} sur {total}
          {NBSP}: {nomDuTrou(trou)}
        </h3>
        <p className="text-small text-muted">{nomDuChamp(trou)}</p>
      </div>
      <Paragraphe texte={texteDuChamp(content, trou)} trou={trou} courantRef={courant} />

      {estSignature ? (
        signature ? (
          <p className="text-small text-fg-2">
            L&apos;e-mail et la lettre ajoutent déjà la signature de la fiche{NBSP}: {signature}.
          </p>
        ) : (
          <p className="text-small text-fg-2">
            La fiche n&apos;a pas encore de signataire.{" "}
            <Link href={feuilleHref} className="inline-flex min-h-11 items-center font-medium text-accent hover:underline">
              Remplir la feuille
            </Link>
          </p>
        )
      ) : (
        <div className="min-w-0">
          <label htmlFor={idChamp} className={labelClass}>
            Réponse
          </label>
          {long ? (
            <textarea
              key="long"
              ref={champ}
              id={idChamp}
              rows={3}
              enterKeyHint="done"
              value={valeur}
              onChange={(e) => setValeurs((v) => ({ ...v, [cle(trou)]: e.target.value }))}
              className={cn(textareaClass, "mt-1.5")}
            />
          ) : (
            <input
              key="court"
              ref={champ}
              id={idChamp}
              enterKeyHint="next"
              value={valeur}
              onChange={(e) => setValeurs((v) => ({ ...v, [cle(trou)]: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  valider();
                }
              }}
              className={cn(champCourtClass, "mt-1.5")}
            />
          )}
          {prerempli && (
            <p className="mt-1.5 text-small text-muted">
              Valeur de la fiche {ofName(company.short)}{NBSP}: vérifiez-la avant de passer au trou suivant.
            </p>
          )}
        </div>
      )}

      {/* Même règle que la barre du pouce : deux boutons en 1fr / 1,6fr, trois en 1fr / 1fr / 1,3fr ; le principal en dernier ;
          items-end aligne les secondaires au bas du principal en Soleil. */}
      <div
        ref={rangee}
        className={cn(
          "mt-3 grid scroll-mb-[calc(var(--tab-bar-height)+1px+env(safe-area-inset-bottom)+0.5rem)] items-end gap-2 lg:scroll-mb-4",
          estSignature ? "grid-cols-[1fr_1fr_1.3fr]" : "grid-cols-[1fr_1.6fr]",
        )}
      >
        <Button
          className={barrePouceClass("secondaire")}
          icon={<ChevronLeft className="max-[399px]:hidden" aria-hidden />}
          disabled={precedent < 0 || pending}
          onPointerDown={garderFocus}
          onClick={() => {
            garderClavier.current = document.activeElement === champ.current;
            setRetour(null);
            setIndex(precedent);
          }}
        >
          <span className={libelleClass}>Trou précédent</span>
        </Button>
        {estSignature && (
          <Button
            className={barrePouceClass("secondaire")}
            icon={<ChevronRight className="max-[399px]:hidden" aria-hidden />}
            disabled={sansSuivant || pending}
            onPointerDown={garderFocus}
            onClick={() => {
              setRetour(null);
              avancer(lignes);
            }}
          >
            <span className={libelleClass}>Trou suivant</span>
          </Button>
        )}
        <Button
          variant="primary"
          className={barrePouceClass("principal")}
          icon={estSignature ? <Eraser className="max-[399px]:hidden" aria-hidden /> : <ChevronRight className="max-[399px]:hidden" aria-hidden />}
          loading={pending}
          onPointerDown={garderFocus}
          onClick={valider}
        >
          <span className={libelleClass}>{principal}</span>
        </Button>
      </div>
      <div aria-live="polite">{retour?.error ? <FormMessage>{retour.error}</FormMessage> : retour?.message ? <p className="text-small text-fg-2">{retour.message}</p> : null}</div>
      {quitter}
    </div>
  );
}

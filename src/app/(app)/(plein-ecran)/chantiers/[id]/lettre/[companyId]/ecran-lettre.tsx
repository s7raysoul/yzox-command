"use client";

import { Building2, Check, ChevronDown, Ellipsis, FileDown, Mail, MapPin, PenLine, Phone, Printer, Send, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { BarreActions } from "@/kit/barre-actions";
import { Bouton, BoutonLien, boutonClass, BoutonRond } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { useMessage } from "@/kit/message";
import { OptionLien, Panneau } from "@/kit/panneau";
import { decouper, decouperBloc, paragraphesEnMorceaux, texteACompleter, type Morceau } from "@/lettres/morceaux";
import { nomDuTrou, valeurDeFiche, type Trou, type TrouChamp } from "@/offers/holes";
import { fillHole, markDraftSent, sendDraftFromList } from "@/app/(app)/(coque)/projets/[id]/offre/actions";
import { EnvoiNonConfirme } from "@/app/(app)/(coque)/projets/[id]/offre/envoi-non-confirme";
import { mettreLettreAuCourrier } from "@/app/(app)/(coque)/tri/courrier-lettres";

// L'écran « La lettre » (lot 4) côté navigateur : à qui et comment elle part, la lettre lisible avec ses passages à compléter
// touchés sur place, un seul bouton (en bas au téléphone, en haut de la colonne de droite sur ordinateur). Le bouton ne fait le
// geste que quand la base dit que la lettre peut partir (draft_readiness) ; avant, il dit ce qui reste. Au retour de la
// messagerie, « Elle est partie ? » vient d'elle-même. Les gestes pas encore branchés (changer le destinataire ou la façon de
// partir, la date de relance, « J'ai appelé ») ne s'affichent pas : ils arrivent à l'étape 2.

type Base = {
  projectId: string;
  companyId: string;
  lieu: string;
  canton: string | null;
  objet: string;
  finEnquete: string | null;
  entreprise: { nom: string; court: string };
  retour: { href: string; label: string };
  ancienHref: string;
};

export type DonneesLettre =
  | (Base & { sorte: "absente" })
  | (Base & {
      sorte: "lettre";
      draftId: string;
      statut: string;
      canal: "email" | "courrier" | "telephone" | null;
      destinataire: { nom: string | null; role: string | null; email: string | null; telephone: string | null; adresse: string[] };
      mail: { objet: string; corps: string; signature: string };
      postale: { entete: { nom: string; lignes: string[] }; destinataire: string[]; lieuDate: string; lettre: string; signature: string[] };
      trous: Trou[];
      valeursFiche: { signatory_name: string | null; phone: string | null; email: string | null; base_locality: string | null };
      aCompleter: number;
      pret: boolean;
      bloquee: string | null;
      envoiDirect: { de: string | null } | null;
      mailto: string | null;
      appeler: { label: string; href: string } | null;
      aVerifier: string[];
      wordHref: string;
      envoi: { le: string | null; poste: boolean; relance: string | null } | null;
      enSuspens: { etat: "en_cours" | "non_confirme"; destinataire: string | null; reserveLe: string | null } | null;
      marquee: boolean;
    });

type Lettre = Extract<DonneesLettre, { sorte: "lettre" }>;

// Le bouton qui dit ce qui reste : la forme du bouton principal, en orangé (classes écrites à part : la fusion des classes
// prendrait text-presse pour une taille de texte).
const RESTE =
  "inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-full bg-presse-fond px-[22px] py-2 text-center text-bouton leading-tight font-bold text-presse select-none hover:bg-presse-filet disabled:cursor-not-allowed disabled:opacity-45";

const CLE_ATTENTE = (draftId: string) => `lettre:messagerie:${draftId}`;

/** Un passage à compléter de la lettre, désigné comme fillHole le demande. */
type Cible = Trou;

export function EcranLettre({ donnees }: { donnees: DonneesLettre }) {
  if (donnees.sorte === "absente") {
    return (
      <>
        <EnTeteSousPage retour={donnees.retour} titre="La lettre" />
        <Titre d={donnees} />
        <div className="px-3 pt-4">
          <Carte titre={`Pas encore de lettre de ${donnees.entreprise.court}`}>
            <p className="px-[18px] pb-3 text-courant text-encre-2">
              Elle s&apos;écrit quand vous gardez le chantier pour {donnees.entreprise.court}. Revenez au chantier pour la préparer.
            </p>
            <div className="px-[18px] pb-3">
              <BoutonLien href={donnees.retour.href} variante="secondaire" taille="compacte">
                Retour au chantier
              </BoutonLien>
            </div>
          </Carte>
        </div>
      </>
    );
  }
  return <EcranOuvert d={donnees} />;
}

function Titre({ d }: { d: Base }) {
  return (
    <div className="px-5 pt-2.5">
      <h1 className="text-titre [overflow-wrap:anywhere]">{d.lieu}</h1>
      <p className="mt-1 text-second text-encre-2">
        {"Lettre de "}
        <b className="font-bold text-encre">{d.entreprise.nom}</b>
        {" · prise de contact"}
      </p>
    </div>
  );
}

function EcranOuvert({ d }: { d: Lettre }) {
  const router = useRouter();
  const montrer = useMessage();
  const [trou, setTrou] = useState<Cible | null>(null);
  const [confirmer, setConfirmer] = useState(false);
  const [partie, setPartie] = useState(false);
  const [plus, setPlus] = useState(false);
  const [pending, startTransition] = useTransition();
  const ouverte = d.statut === "brouillon" || d.statut === "pret";
  const attenteRef = useRef(false);

  // Au retour de la messagerie (la page redevient visible, ou le patron revient sur cet écran plus tard) : « Elle est partie ? ».
  const demanderSiPartie = useCallback(() => {
    if (!attenteRef.current) return;
    attenteRef.current = false;
    setPartie(true);
  }, []);
  useEffect(() => {
    if (!ouverte) return;
    try {
      if (sessionStorage.getItem(CLE_ATTENTE(d.draftId))) {
        attenteRef.current = true;
        // Au prochain dessin : jamais d'état posé pendant l'effet lui-même.
        requestAnimationFrame(demanderSiPartie);
      }
    } catch {}
    const visible = () => {
      if (document.visibilityState === "visible") demanderSiPartie();
    };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("focus", visible);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("focus", visible);
    };
  }, [d.draftId, ouverte, demanderSiPartie]);

  const oublierAttente = () => {
    try {
      sessionStorage.removeItem(CLE_ATTENTE(d.draftId));
    } catch {}
  };

  function ouvrirMessagerie() {
    attenteRef.current = true;
    try {
      sessionStorage.setItem(CLE_ATTENTE(d.draftId), "1");
    } catch {}
    // Sur un ordinateur, la messagerie s'ouvre souvent sans cacher la page : la question vient quand même, un peu après.
    window.setTimeout(demanderSiPartie, 1500);
  }

  const premierTrou = d.trous[0] ?? null;
  // Un passage complété, il en reste : le suivant s'ouvre de lui-même dès que la page relue arrive (une réponse, puis Entrée,
  // passage après passage).
  const [enchainer, setEnchainer] = useState(false);
  const [trousVus, setTrousVus] = useState(d.trous);
  if (trousVus !== d.trous) {
    setTrousVus(d.trous);
    if (enchainer) {
      setEnchainer(false);
      if (d.trous[0]) setTrou(d.trous[0]);
    }
  }

  function noterPartie() {
    startTransition(async () => {
      let r;
      try {
        r = await markDraftSent(d.draftId);
      } catch {
        r = { error: "Pas de réseau : rien n'a été noté. Réessayez." };
      }
      if (r?.error) {
        montrer(r.error, { duree: 8000 });
        return;
      }
      oublierAttente();
      setPartie(false);
      montrer(`Lettre de ${d.entreprise.court} notée partie.`, { suivre: true });
      router.push(d.retour.href);
    });
  }

  function envoyerDirect() {
    startTransition(async () => {
      let r;
      try {
        r = await sendDraftFromList(d.draftId);
      } catch {
        r = { error: "La réponse n'est pas arrivée : regardez dans « Envoyés » de votre messagerie avant de renvoyer." };
      }
      setConfirmer(false);
      if (r?.error) {
        montrer(r.error, { duree: 8000 });
        router.refresh();
        return;
      }
      montrer(r?.message ?? `L'e-mail de ${d.entreprise.court} est parti.`, { suivre: true });
      router.push(d.retour.href);
    });
  }

  function mettreALaPoste() {
    startTransition(async () => {
      let r;
      try {
        r = await mettreLettreAuCourrier(d.draftId);
      } catch {
        r = { error: "Pas de réseau : la lettre n'a pas été mise à la poste. Réessayez." };
      }
      if (r?.error) {
        montrer(r.error, { duree: 8000 });
        return;
      }
      montrer("Elle est dans les lettres à imprimer.", { voir: "/lettres-a-imprimer" });
      router.refresh();
    });
  }

  // Le bouton unique : ce qui reste, puis le geste.
  const bouton = (() => {
    if (!ouverte || d.enSuspens || d.marquee) return null;
    if (d.aCompleter > 0) {
      return {
        noeud: (
          // Pas un bouton d'envoi : il mène au premier passage à compléter (orangé, jamais le vert du geste qui fait partir).
          <button type="button" onClick={() => premierTrou && setTrou(premierTrou)} disabled={!premierTrou} className={RESTE}>
            {texteACompleter(d.aCompleter)}
          </button>
        ),
        note: premierTrou ? "Touchez un passage surligné dans la lettre, ou ce bouton." : null,
      };
    }
    if (!d.pret) return { noeud: null, note: null };
    if (d.canal === "courrier") {
      if (d.statut === "pret")
        return {
          noeud: (
            <BoutonLien href="/lettres-a-imprimer" large icone={Printer}>
              Voir les lettres à imprimer
            </BoutonLien>
          ),
          note: "Elle attend avec les autres : un seul PDF pour toutes.",
        };
      return {
        noeud: (
          <Bouton large icone={Printer} onClick={mettreALaPoste} enCours={pending}>
            Mettre à la poste
          </Bouton>
        ),
        note: "Elle rejoint « Lettres à imprimer » : un seul PDF pour toutes.",
      };
    }
    if (d.canal === "telephone") {
      return d.appeler
        ? {
            noeud: (
              <a href={d.appeler.href} className={boutonClass({ large: true })}>
                <Phone aria-hidden />
                {d.appeler.label}
              </a>
            ),
            note: d.destinataire.nom ? `${d.destinataire.nom}` : null,
          }
        : { noeud: null, note: null };
    }
    if (d.envoiDirect) {
      return {
        noeud: (
          <Bouton large icone={Send} onClick={() => setConfirmer(true)}>
            Envoyer l&apos;e-mail
          </Bouton>
        ),
        note: d.envoiDirect.de ? `Part de ${d.envoiDirect.de}, après votre confirmation.` : "Part depuis l'application, après votre confirmation.",
      };
    }
    if (d.mailto) {
      return {
        noeud: (
          <a href={d.mailto} onClick={ouvrirMessagerie} className={boutonClass({ large: true })}>
            <Mail aria-hidden />
            Envoyer l&apos;e-mail
          </a>
        ),
        note: "S'ouvre dans votre messagerie : vous l'envoyez de là.",
      };
    }
    return { noeud: null, note: null };
  })();

  const lettreVue =
    d.canal === "courrier" ? (
      <PapierPostal d={d} onTrou={setTrou} />
    ) : d.canal === "telephone" ? (
      <PourLAppel d={d} onTrou={setTrou} />
    ) : (
      <>
        <PapierEmail d={d} onTrou={setTrou} />
        {/* La lettre (Word) compte aussi pour la base tant qu'elle a des passages à compléter : elle se montre et se complète ici. */}
        {d.trous.some((t) => t.champ === "cover_letter") && (
          <>
            <h2 className="flex min-h-12 items-end px-6 pb-1 text-second font-bold text-encre-2 lg:px-1">La lettre en Word, à compléter elle aussi</h2>
            <PapierPostal d={d} onTrou={setTrou} />
          </>
        )}
      </>
    );

  const etat = (
    <>
      {d.envoi && (
        <p className="mx-3 mt-3 flex items-start gap-2.5 rounded-tuile bg-action-douce px-4 py-3 text-courant text-action-texte">
          <Check aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[2.6]" />
          <span>
            <b className="font-bold">{d.envoi.poste ? `Postée le ${d.envoi.le}` : `Partie le ${d.envoi.le}`}</b>
            {d.envoi.relance ? `. Relance prévue le ${d.envoi.relance}.` : "."}
          </span>
        </p>
      )}
      {d.enSuspens && (
        <div className="mx-3 mt-3">
          <EnvoiNonConfirme draftId={d.draftId} nom={d.entreprise.court} etat={d.enSuspens.etat} destinataire={d.enSuspens.destinataire} reserveLe={d.enSuspens.reserveLe} />
        </div>
      )}
      {d.statut === "ignore" && <p className="mx-3 mt-3 rounded-tuile bg-carte-2 px-4 py-3 text-courant text-encre-2">Cette lettre a été mise de côté : elle ne part pas.</p>}
      {d.statut === "preparation" && <p className="mx-3 mt-3 rounded-tuile bg-carte-2 px-4 py-3 text-courant text-encre-2">Elle s&apos;écrit : elle apparaîtra ici d&apos;elle-même.</p>}
      {ouverte && d.bloquee && d.aCompleter === 0 && (
        <p role="status" className="mx-3 mt-3 rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">
          {d.bloquee}{" "}
          <Link href={d.ancienHref} className="inline-flex min-h-12 items-center underline underline-offset-4">
            Modifier
          </Link>
        </p>
      )}
    </>
  );

  return (
    <>
      {/* Sur ordinateur, la page sort de la colonne de lecture (760 px) : la lettre à gauche, comme une page, et à droite ce qui
          la fait partir, avec le bouton en haut. */}
      <div className="lg:relative lg:left-1/2 lg:w-[min(1180px,calc(100vw-var(--menu-largeur,0px)-56px))] lg:-translate-x-1/2">
        <EnTeteSousPage retour={d.retour} titre="La lettre" action={<BoutonRond icone={Ellipsis} label="Plus : modifier le texte, Word" variante="flottant" onClick={() => setPlus(true)} />} />
        <Titre d={d} />
        <div className="lg:mt-4 lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-7 lg:px-3">
          <div className="min-w-0 lg:order-1">
            {etat}
            <div className="lg:hidden">
              <AQui d={d} />
            </div>
            <h2 className="flex min-h-12 items-end px-6 pb-1 text-second font-bold text-encre-2 lg:hidden">
              {d.canal === "telephone" ? "Pour l'appel" : "La lettre, telle qu'elle partira"}
            </h2>
            {lettreVue}
            <div className="lg:hidden">
              <AVerifier notes={d.aVerifier} />
            </div>
          </div>
          <aside className="hidden min-w-0 lg:order-2 lg:sticky lg:top-4 lg:flex lg:flex-col lg:gap-3.5">
            {bouton?.noeud && (
              <Carte as="div" className="px-3.5 py-3.5">
                <div className="flex [&>*]:w-full">{bouton.noeud}</div>
                {bouton.note && <p className="mt-2 text-center text-second text-encre-2">{bouton.note}</p>}
              </Carte>
            )}
            <AQui d={d} />
            <AVerifier notes={d.aVerifier} />
          </aside>
        </div>
      </div>

      {bouton?.noeud && (
        <BarreActions
          className="flex-col items-stretch gap-1 min-[760px]:right-[calc(50%-380px)] min-[760px]:left-[calc(50%-380px)] lg:hidden"
          principal={
            <div className="flex flex-col items-stretch gap-1">
              {bouton.noeud}
              {bouton.note && <p className="text-center text-second text-encre-2">{bouton.note}</p>}
            </div>
          }
        />
      )}

      <PanneauTrou
        cible={trou}
        draftId={d.draftId}
        valeursFiche={d.valeursFiche}
        entreprise={d.entreprise.court}
        onFermer={() => setTrou(null)}
        onFait={(texte, restants) => {
          setTrou(null);
          montrer(texte);
          setEnchainer(restants > 0);
          router.refresh();
        }}
      />

      <Panneau ouvert={confirmer} onFermer={() => setConfirmer(false)} verrouille={pending} titre="Envoyer l'e-mail ?" intro={`À ${d.destinataire.email ?? "?"}${d.envoiDirect?.de ? `, de ${d.envoiDirect.de}` : ""}. Il partira tout de suite.`}>
        <div className="flex flex-col gap-2">
          <Bouton large icone={Send} onClick={envoyerDirect} enCours={pending}>
            Envoyer
          </Bouton>
          <Bouton large variante="secondaire" onClick={() => setConfirmer(false)} disabled={pending}>
            Pas maintenant
          </Bouton>
        </div>
      </Panneau>

      <Panneau
        ouvert={partie}
        onFermer={() => setPartie(false)}
        verrouille={pending}
        titre="Elle est partie ?"
        intro={`La lettre de ${d.entreprise.court}${d.destinataire.nom ? ` à ${d.destinataire.nom}` : ""}, par e-mail.`}
      >
        <div className="flex flex-col gap-2">
          <Bouton large icone={Check} onClick={noterPartie} enCours={pending}>
            Oui, elle est partie
          </Bouton>
          <Bouton
            large
            variante="secondaire"
            disabled={pending}
            onClick={() => {
              oublierAttente();
              setPartie(false);
            }}
          >
            Pas encore
          </Bouton>
        </div>
      </Panneau>

      <Panneau ouvert={plus} onFermer={() => setPlus(false)} titre="La lettre">
        <div className="flex flex-col">
          {ouverte && !d.marquee && <OptionLien icone={PenLine} href={d.ancienHref} titre="Modifier le texte" detail="Dans l'éditeur complet : texte, destinataire, réécriture" />}
          <OptionLien icone={FileDown} href={d.wordHref} prefetch={false} titre="Télécharger en Word" detail="La lettre telle qu'elle est enregistrée" />
        </div>
      </Panneau>
    </>
  );
}

/** « À qui » : le destinataire et la façon dont la lettre part (lue sur la lettre ; la changer viendra à l'étape 2). */
function AQui({ d }: { d: Lettre }) {
  const r = d.destinataire;
  const canal = d.canal ?? (r.email ? "email" : null);
  const comment =
    canal === "courrier"
      ? { icone: MapPin, texte: "Par la poste", detail: r.adresse.join(", ") || "Adresse à compléter" }
      : canal === "telephone"
        ? { icone: Phone, texte: "Par téléphone", detail: r.telephone ?? "Numéro à trouver" }
        : canal === "email"
          ? { icone: Mail, texte: "Par e-mail", detail: r.email ?? "Adresse e-mail à trouver" }
          : null;
  return (
    <Carte titre="À qui" className="mx-3 mt-3 lg:mx-0 lg:mt-0">
      <div className="flex items-start gap-3.5 px-[18px] py-2.5">
        <Building2 aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
        <div className="min-w-0 text-courant [overflow-wrap:anywhere]">
          <p className="font-semibold">{r.nom ?? "Destinataire à trouver"}</p>
          {r.role && <p className="text-second text-encre-2">{r.role}</p>}
        </div>
      </div>
      {comment && (
        <div className="flex items-start gap-3.5 border-t border-filet px-[18px] py-2.5">
          <comment.icone aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
          <div className="min-w-0 text-courant [overflow-wrap:anywhere]">
            <p className="font-semibold">{comment.texte}</p>
            <p className="text-second text-encre-2">
              {comment.detail}
              {canal === "email" && (d.envoiDirect ? " · part depuis l'application" : " · part par votre messagerie")}
            </p>
          </div>
        </div>
      )}
    </Carte>
  );
}

function AVerifier({ notes }: { notes: string[] }) {
  if (notes.length === 0) return null;
  return (
    <details className="group/repli mx-3 mt-3 rounded-carte bg-carte shadow-carte lg:mx-0 lg:mt-0">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-carte px-[18px] py-3 text-titre-carte font-bold hover:bg-carte-2/60 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">{`À vérifier (${notes.length})`}</span>
        <ChevronDown aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2 transition-transform group-open/repli:rotate-180 motion-reduce:transition-none" />
      </summary>
      <p className="px-[18px] text-second text-encre-2">Notes de l&apos;analyse, pour vous : elles ne partent pas.</p>
      <ul className="list-disc px-[18px] pt-1.5 pb-3.5 pl-9 text-second leading-normal text-encre-2 marker:text-encre-3">
        {notes.map((n, i) => (
          <li key={i} className="mb-1">
            {n}
          </li>
        ))}
      </ul>
    </details>
  );
}

// La feuille de la lettre : le fond de carte, un filet ; la lettre se lit comme du texte, jamais dans un champ.
const PAPIER = "mx-3 rounded-[10px] border border-filet bg-carte px-5 py-5 text-courant leading-[1.6] text-encre shadow-carte lg:mx-0 lg:px-12 lg:py-11";

/** Les morceaux d'un bloc : du texte, et des passages à compléter qui s'ouvrent au toucher. */
function Morceaux({ morceaux, champ, trous, onTrou }: { morceaux: Morceau[]; champ: TrouChamp; trous: Trou[]; onTrou: (t: Trou) => void }) {
  return (
    <>
      {morceaux.map((m, i) => {
        if (m.sorte === "texte") return <span key={i}>{m.texte}</span>;
        const t = trous.find((x) => x.champ === champ && x.rang === m.rang && x.jeton === m.jeton);
        const classe = "rounded-md bg-presse-fond px-1.5 py-0.5 font-semibold text-presse shadow-[inset_0_-2px_0_var(--presse-point)] box-decoration-clone";
        return t ? (
          <button key={i} type="button" onClick={() => onTrou(t)} className={cn(classe, "inline cursor-pointer text-left hover:bg-presse-filet")}>
            {m.jeton}
          </button>
        ) : (
          <span key={i} className={classe}>
            {m.jeton}
          </span>
        );
      })}
    </>
  );
}

function Paragraphes({ texte, complet = texte, champ, trous, onTrou }: { texte: string; complet?: string; champ: TrouChamp; trous: Trou[]; onTrou: (t: Trou) => void }) {
  return (
    <>
      {paragraphesEnMorceaux(complet, texte).map((morceaux, i) => (
        <p key={i} className="mb-3.5 whitespace-pre-line last:mb-0">
          <Morceaux morceaux={morceaux} champ={champ} trous={trous} onTrou={onTrou} />
        </p>
      ))}
    </>
  );
}

/** L'e-mail tel qu'il partira : destinataire, objet, texte, puis la signature que l'e-mail ajoute. */
function PapierEmail({ d, onTrou }: { d: Lettre; onTrou: (t: Trou) => void }) {
  return (
    <div className={PAPIER}>
      <div className="mb-4 border-b border-filet pb-3 text-second leading-normal text-encre-2">
        <p>
          {"À : "}
          <b className="font-semibold text-encre">{d.destinataire.email ?? "(adresse à trouver)"}</b>
        </p>
        <p>
          {"Objet : "}
          <b className="font-semibold text-encre">
            <Morceaux morceaux={decouper(d.mail.objet)} champ="email_subject" trous={d.trous} onTrou={onTrou} />
          </b>
        </p>
      </div>
      <Paragraphes texte={d.mail.corps} champ="email_body" trous={d.trous} onTrou={onTrou} />
      {d.mail.signature.trim() && <p className="mt-3.5 whitespace-pre-line">{d.mail.signature}</p>}
    </div>
  );
}

/** La lettre postale comme le PDF la met en page : en-tête, destinataire, lieu et date, objet, paragraphes, signature. */
function PapierPostal({ d, onTrou }: { d: Lettre; onTrou: (t: Trou) => void }) {
  const p = d.postale;
  const lignes = p.lettre.replace(/\r\n?/g, "\n").split("\n");
  const objet = lignes.find((l) => /^\s*objet\s*:/i.test(l))?.trim() ?? null;
  const corps = objet ? p.lettre.replace(objet, "") : p.lettre;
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
      {objet && (
        <p className="mt-5 mb-3 font-bold">
          <Morceaux morceaux={decouperBloc(p.lettre, objet, 0).morceaux} champ="cover_letter" trous={d.trous} onTrou={onTrou} />
        </p>
      )}
      <Paragraphes complet={p.lettre} texte={corps} champ="cover_letter" trous={d.trous} onTrou={onTrou} />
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


/** Par téléphone : ce qui se dit (le texte de la lettre, que la base compte pour un appel), et le chantier en bref. */
function PourLAppel({ d, onTrou }: { d: Lettre; onTrou: (t: Trou) => void }) {
  return (
    <>
      <Carte titre="Le chantier en bref" className="mx-3 lg:mx-0">
        <ul className="list-disc px-[18px] pb-3 pl-9 text-courant leading-normal">
          <li>{d.objet}</li>
          <li>{[d.lieu, d.canton].filter(Boolean).join(", ")}</li>
          {d.finEnquete && <li>{`Fin de l'enquête le ${d.finEnquete}`}</li>}
        </ul>
      </Carte>
      <h2 className="flex min-h-12 items-end px-6 pb-1 text-second font-bold text-encre-2 lg:px-1">Ce que vous direz, d&apos;après la lettre</h2>
      <div className={PAPIER}>
        <Paragraphes texte={d.mail.corps} champ="email_body" trous={d.trous} onTrou={onTrou} />
      </div>
    </>
  );
}

// Un passage sans libellé que la base rattache à ce que l'on sait de l'entreprise : nommé par ce qu'il demande.
const NOMS_FICHE = { signataire: "le signataire", telephone: "le téléphone", email: "l'e-mail de l'entreprise", localite: "la localité", signature: "la signature" } as const;

/** Le nom d'un passage à compléter, dit simplement (« la localité », « l'effectif engagé »). */
function nomPassage(t: Trou): string {
  if (t.libelle?.trim()) return nomDuTrou(t);
  return t.champ_fiche ? NOMS_FICHE[t.champ_fiche] : "ce qui manque";
}

/** Compléter un passage sur place : son nom, sa phrase, une réponse (préremplie par la fiche quand on la connaît). */
function PanneauTrou({
  cible,
  draftId,
  valeursFiche,
  entreprise,
  onFermer,
  onFait,
}: {
  cible: Trou | null;
  draftId: string;
  valeursFiche: Lettre["valeursFiche"];
  entreprise: string;
  onFermer: () => void;
  onFait: (texte: string, restants: number) => void;
}) {
  const [valeur, setValeur] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [pour, setPour] = useState<Trou | null>(null);
  // Un nouveau passage ouvert : la réponse repart de la valeur de la fiche (ou de rien).
  if (cible !== pour) {
    setPour(cible);
    setValeur(cible ? (valeurDeFiche(cible, valeursFiche) ?? "") : "");
    setErreur(null);
  }
  const signature = cible?.champ_fiche === "signature";
  const prerempli = cible && cible.champ_fiche && !signature ? valeurDeFiche(cible, valeursFiche) : null;

  function ecrire(retirer: boolean) {
    if (!cible) return;
    const reponse = valeur.trim();
    if (!retirer && !reponse) {
      setErreur("Écrivez la réponse.");
      return;
    }
    startTransition(async () => {
      let r;
      try {
        r = await fillHole(draftId, { champ: cible.champ, indice: cible.indice, rang: cible.rang, jeton: cible.jeton }, retirer ? "" : reponse, retirer || undefined);
      } catch {
        r = { error: "Pas de réseau : rien n'a été écrit. Réessayez." };
      }
      if (r.error) {
        setErreur(r.error);
        return;
      }
      const restants = r.restants ?? 0;
      onFait(retirer ? "Passage retiré de la lettre." : restants === 0 ? "Mis dans la lettre : il ne reste rien à compléter." : `Mis dans la lettre. Encore ${restants} à compléter.`, restants);
    });
  }

  return (
    <Panneau
      ouvert={cible !== null}
      onFermer={onFermer}
      verrouille={pending}
      titre="À compléter"
      intro={
        cible ? (
          <>
            {"Dans la lettre : « "}
            {cible.contexte.trim() ? `…${cible.contexte.trim().slice(-90)} ` : ""}
            <b className="font-bold text-encre">{nomPassage(cible)}</b>
            {" »."}
          </>
        ) : undefined
      }
    >
      {cible && (
        <div className="flex flex-col gap-3">
          {signature ? (
            <p className="text-courant text-encre-2">L&apos;e-mail et la lettre ajoutent déjà la signature de {entreprise} : ce passage peut être retiré.</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="reponse-trou" className="px-1 text-second font-semibold text-encre-2">
                {nomPassage(cible).charAt(0).toUpperCase() + nomPassage(cible).slice(1)}
              </label>
              <input
                id="reponse-trou"
                data-autofocus
                value={valeur}
                enterKeyHint="done"
                onChange={(e) => setValeur(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    ecrire(false);
                  }
                }}
                className="min-h-13 rounded-[14px] border-[1.5px] border-filet-fort bg-carte px-3.5 text-[17px] text-encre placeholder:text-encre-3 focus:border-action focus:outline-none"
              />
              {prerempli && <p className="px-1 text-second text-encre-2">{`Repris de ce que l'on sait de ${entreprise} : vérifiez-le.`}</p>}
            </div>
          )}
          {erreur && (
            <p role="alert" className="text-second font-semibold text-erreur">
              {erreur}
            </p>
          )}
          <Bouton large onClick={() => ecrire(signature)} enCours={pending} icone={signature ? X : Check}>
            {signature ? "Retirer ce passage" : "Mettre dans la lettre"}
          </Bouton>
        </div>
      )}
    </Panneau>
  );
}

import { Clock, CloudOff, FileText, Hourglass, Mail, MessageCircleQuestion, Repeat, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { ecartJours, ETAPE_VIDE, heure, jourLong, jourMois, jourRelatif, majuscule, nomClient, type Phrase } from "@/chantiers/aujourdhui";
import { appartient, ETAPES, libelleBlocage, type ChiffresDuJour, type Etape, type LigneChantier } from "@/chantiers/rail";
import { Carte, LienCarte } from "@/kit/carte";
import { RailEtapes } from "@/kit/etapes";
import { Ligne } from "@/kit/ligne";
import { Pastille } from "@/kit/pastille";
import { Raccourci, Tuile } from "@/kit/tuile";
import { cn } from "@/kit/cn";

// Morceaux de l'écran Aujourd'hui rendus au serveur. Chaque nombre affiché vient de chiffres (chantiers_page) ; chaque liste,
// des lignes de la même lecture, rangées par rangerAujourdhui (src/chantiers/aujourdhui.ts).

/** Noms courts des entreprises d'une ligne (« Chauffage et Charpente »). */
export type Noms = (ids: readonly string[]) => string;

// ——— La phrase du matin ———

export function PhraseDuMatin({ jour, phrases }: { jour: string; phrases: Phrase[] }) {
  const principales = phrases.filter((p) => !p.secondaire);
  const suite = phrases.filter((p) => p.secondaire);
  return (
    <header className="px-1 lg:px-0">
      <p className="text-courant font-medium text-encre-2">{majuscule(jourLong(jour))}</p>
      {/* Une seule balise de titre : la phrase est le titre de la page. aria-live : elle change après chaque décision. */}
      <h1 aria-live="polite" className="mt-1.5 max-w-[38ch] text-phrase font-medium text-encre text-pretty lg:text-[28px] lg:leading-[1.28] xl:text-[30px]">
        {principales.map((p, i) => (
          <span key={i}>
            {i > 0 && " "}
            {p.map((m, j) => (m.fort ? <b key={j} className="font-extrabold">{m.texte}</b> : <span key={j}>{m.texte}</span>))}
          </span>
        ))}
        {suite.length > 0 && (
          <span className="mt-2.5 block text-[18px] leading-[1.45] font-medium text-encre-2 lg:text-[19px]">
            {suite.map((p, i) => (
              <span key={i}>
                {i > 0 && " "}
                {p.map((m, j) => (m.fort ? <b key={j} className="font-bold text-encre">{m.texte}</b> : <span key={j}>{m.texte}</span>))}
              </span>
            ))}
          </span>
        )}
      </h1>
    </header>
  );
}

// ——— À rendre ———

function titreARendre(lignes: LigneChantier[], jour: string) {
  const jours = new Set(lignes.map((l) => l.echeance?.jour ?? l.delaiOffre));
  if (jours.size === 1) {
    const [seul] = jours;
    if (seul) return `À rendre ${jourRelatif(seul, jour)}`;
  }
  return "À rendre";
}

/** Carte orange des offres à rendre d'ici après-demain ; rien quand il n'y en a pas. */
export function CarteARendre({ jour, nombre, lignes, noms, className }: { jour: string; nombre: number; lignes: LigneChantier[]; noms: Noms; className?: string }) {
  if (nombre === 0) return null;
  return (
    <Carte ton="presse" titre={titreARendre(lignes, jour)} compteur={nombre} className={className}>
      {lignes.map((l) => {
        const jourDelai = l.echeance?.jour ?? l.delaiOffre;
        const instant = l.echeance?.type === "offre" ? l.echeance.instant : null;
        const qui = noms(l.entreprises);
        return (
          <Ligne
            key={l.cle}
            pastille={<Clock />}
            titre={l.commune ?? l.titre ?? "Appel d'offres"}
            sousTitre={[l.titre, qui].filter(Boolean).join(", ")}
            chiffre={instant ? heure(instant) : jourDelai ? majuscule(jourRelatif(jourDelai, jour)) : undefined}
            sousChiffre={instant && jourDelai ? jourRelatif(jourDelai, jour) : undefined}
            href={l.projectId ? `/projets/${l.projectId}` : undefined}
          />
        );
      })}
    </Carte>
  );
}

// ——— À relire et envoyer ———

export type AFaire = {
  cle: string;
  icone: LucideIcon;
  titre: string;
  sousTitre: string;
  etat: string;
  presse: boolean;
  href: string;
  document?: boolean;
};

/** « D'ici demain », « Aujourd'hui », « D'ici le 23 novembre ». */
function dIciCourt(jour: string, aujourdhui: string) {
  const e = ecartJours(aujourdhui, jour);
  if (e <= 0) return "Aujourd'hui";
  if (e <= 2) return `D'ici ${jourRelatif(jour, aujourdhui)}`;
  return `D'ici le ${jourMois(jour)}`;
}

function lienDevis(l: LigneChantier) {
  if (l.quoteId && l.entreprises[0]) return `/entreprises/${l.entreprises[0]}/devis/${l.quoteId}`;
  return l.projectId ? `/projets/${l.projectId}` : "/suivi";
}

/**
 * Ce qui est prêt, dans l'ordre : le devis (il se voit sans chercher), les questions à envoyer, les lettres et offres prêtes,
 * les relances. Une ligne peut revenir dans deux sujets (questions prêtes d'une offre encore incomplète) : chacun la compte.
 */
export function aFaire(vue: { devis: LigneChantier[]; questions: LigneChantier[]; prets: LigneChantier[]; relances: LigneChantier[] }, jour: string, noms: Noms): AFaire[] {
  const liste: AFaire[] = [];
  for (const l of vue.devis) {
    const client = nomClient(l.client);
    const aCompleter = appartient(l, "devis_a_completer");
    liste.push({
      cle: `devis:${l.cle}`,
      icone: FileText,
      document: true,
      titre: client ? `Devis ${client}` : `Devis ${l.commune ?? ""}`.trim(),
      sousTitre: [l.titre, noms(l.entreprises)].filter(Boolean).join(", "),
      etat: aCompleter ? (l.prixManquants > 1 ? `${l.prixManquants} prix à compléter` : "1 prix à compléter") : "Pas envoyé",
      presse: true,
      href: lienDevis(l),
    });
  }
  for (const l of vue.questions) {
    liste.push({
      cle: `questions:${l.cle}`,
      icone: MessageCircleQuestion,
      titre: l.commune ?? l.titre ?? "Appel d'offres",
      sousTitre: [l.titre, noms(l.entreprises)].filter(Boolean).join(", "),
      etat: l.questions ? `Questions à envoyer ${dIciCourt(l.questions, jour).toLowerCase()}` : "Questions prêtes",
      presse: Boolean(l.questions && ecartJours(jour, l.questions) <= 2),
      href: l.projectId ? `/projets/${l.projectId}` : "/a-valider",
    });
  }
  for (const l of vue.prets) {
    const offre = l.sorte === "appel_offres";
    liste.push({
      cle: `pret:${l.cle}`,
      icone: Mail,
      titre: l.commune ?? l.titre ?? "Chantier",
      sousTitre: [l.titre, noms(l.entreprises)].filter(Boolean).join(", "),
      etat: offre ? "Offre prête" : "Lettre prête",
      presse: false,
      href: l.projectId ? `/projets/${l.projectId}` : "/a-valider",
    });
  }
  for (const l of vue.relances) {
    liste.push({
      cle: `relance:${l.cle}`,
      icone: Repeat,
      titre: l.commune ?? nomClient(l.client) ?? "Chantier",
      sousTitre: [l.titre, noms(l.entreprises)].filter(Boolean).join(", "),
      etat: "Relance à faire",
      presse: false,
      href: l.quoteId ? lienDevis(l) : l.projectId ? `/projets/${l.projectId}` : "/suivi",
    });
  }
  return liste;
}

/** Nombre de choses prêtes, tiré des chiffres (un par sujet) : devis, questions, lettres et offres prêtes, relances. */
export function pretsDesChiffres(c: ChiffresDuJour) {
  return c.devisAEnvoyer + c.devisACompleter + c.questionsAEnvoyer + c.aRelire + c.relances;
}

export function CarteARelire({ items, prets, enAttente }: { items: AFaire[]; prets: number; enAttente: number }) {
  if (prets === 0 && enAttente === 0) return null;
  const montres = items.slice(0, 3);
  const autres = Math.max(0, prets - montres.length);
  return (
    <Carte titre={prets > 0 ? "À relire et envoyer" : "Lettres et offres"}>
      {montres.map((a) => (
        <Ligne
          key={a.cle}
          pastille={<a.icone />}
          tonPastille={a.document ? "document" : "neutre"}
          titre={a.titre}
          // L'état d'abord, en couleur (il se lit même quand la ligne est coupée), puis ce que c'est : le titre garde toute
          // la largeur.
          sousTitre={
            <>
              <span className={cn("font-bold", a.presse ? "text-presse" : "text-action-texte")}>{a.etat}</span>
              {a.sousTitre && `, ${a.sousTitre}`}
            </>
          }
          href={a.href}
        />
      ))}
      {autres > 0 && <LienCarte href="/a-valider">{autres === 1 ? "Voir l'autre" : `Voir les ${autres} autres`}</LienCarte>}
      {enAttente > 0 && (
        <Ligne
          pastille={<Hourglass />}
          titre="Attendent des informations"
          sousTitre="Destinataire à trouver ou informations à compléter"
          chiffre={enAttente}
          fleche
          href="/a-valider"
          className={montres.length > 0 ? "mt-1 border-t border-filet pt-3" : undefined}
        />
      )}
    </Carte>
  );
}

/** Raccourcis de l'ordinateur, à côté de la phrase : les choses prêtes (trois au plus), puis celles qui attendent. */
export function Raccourcis({ items, prets, enAttente }: { items: AFaire[]; prets: number; enAttente: number }) {
  // Place réservée en tête pour « Faire le tour » (lot 6) : rien tant que le tour n'existe pas.
  const montres = items.slice(0, 3);
  const autres = Math.max(0, prets - montres.length);
  if (montres.length === 0 && enAttente === 0) return null;
  return (
    <div className="mt-5 flex flex-wrap gap-2.5">
      {montres.map((a) => (
        <Raccourci key={a.cle} href={a.href} icone={a.icone} titre={a.titre} detail={a.etat} className="max-w-[280px]" />
      ))}
      {autres > 0 && <Raccourci href="/a-valider" icone={Mail} titre={`${autres} autre${autres > 1 ? "s" : ""} à relire`} />}
      {enAttente > 0 && (
        <Raccourci href="/a-valider" icone={Hourglass} titre="Lettres et offres" detail={`${enAttente} attendent des informations`} />
      )}
    </div>
  );
}

// ——— Vos chantiers ———

/** Où mène chaque étape, en attendant l'écran Chantiers (lot 3). */
export const LIEN_ETAPE: Record<Etape, string> = {
  nouveau: "/tri",
  garde: "/projets?etat=gardes",
  contacte: "/suivi",
  devis: "/suivi",
  signe: "/suivi",
};

export function VosChantiers({ chiffres, detail }: { chiffres: ChiffresDuJour; detail: string | null }) {
  const nombres = ETAPES.map((e) => chiffres.etapes[e.code]);
  // Une seule phrase pour les étapes vides : celle de la première, la prochaine à se remplir.
  const vides = ETAPES.filter((e) => chiffres.etapes[e.code] === 0).slice(0, 1);
  return (
    <Carte titre="Vos chantiers">
      <RailEtapes nombres={nombres} lien={(i) => LIEN_ETAPE[ETAPES[i].code]} className="mx-3 mt-1" />
      {(detail || vides.length > 0) && (
        <div className="flex flex-col gap-1.5 px-[18px] pt-2 pb-2 text-courant text-encre-2">
          {detail && <p className="text-encre">{detail}</p>}
          {vides.map((e) => (
            <p key={e.code}>{ETAPE_VIDE[e.code]}</p>
          ))}
        </div>
      )}
    </Carte>
  );
}

// ——— Le tableau de l'ordinateur ———

function TuileEtape({ l, noms }: { l: LigneChantier; noms: Noms }) {
  const blocage = libelleBlocage(l);
  const devis = l.etape === "devis" || l.sorte === "devis_plans";
  const client = nomClient(l.client);
  return (
    <Tuile
      titre={devis && client ? client : (l.commune ?? l.titre ?? "Chantier")}
      sousTitre={
        <>
          {l.titre && <span className="line-clamp-2">{l.titre}</span>}
          {noms(l.entreprises) && <span className="mt-0.5 block font-semibold text-encre">{noms(l.entreprises)}</span>}
        </>
      }
      pastille={blocage ? <Pastille ton="presse" className="whitespace-normal!">{blocage}</Pastille> : undefined}
      href={devis ? lienDevis(l) : l.projectId ? `/projets/${l.projectId}` : undefined}
    />
  );
}

/** Contenu d'une colonne Gardés à Signés : quatre tuiles au plus, puis « Voir les N autres ». */
export function ContenuEtape({ etape, nombre, lignes, noms, apres }: { etape: Etape; nombre: number; lignes: LigneChantier[]; noms: Noms; apres?: React.ReactNode }) {
  if (nombre === 0 && !apres) return null;
  const montres = lignes.slice(0, 4);
  const autres = Math.max(0, nombre - montres.length);
  return (
    <>
      {montres.map((l) => (
        <TuileEtape key={l.cle} l={l} noms={noms} />
      ))}
      {autres > 0 && <LienCarte href={LIEN_ETAPE[etape]} className="min-h-12 justify-start px-1.5 text-[15px]">{autres === 1 ? "Voir l'autre" : `Voir les ${autres} autres`}</LienCarte>}
      {apres}
    </>
  );
}

/** Titre vide d'une colonne de l'ordinateur. */
export const VIDE_COLONNE: Record<Etape, { titre: string; texte: string }> = {
  nouveau: { titre: "Rien de nouveau", texte: ETAPE_VIDE.nouveau },
  garde: { titre: "Aucun chantier gardé", texte: ETAPE_VIDE.garde },
  contacte: { titre: "Rien n'est encore parti", texte: "Une lettre envoyée attend ici sa réponse." },
  devis: { titre: "Aucun devis en cours", texte: ETAPE_VIDE.devis },
  signe: { titre: "Pas encore de chantier signé", texte: ETAPE_VIDE.signe },
};

// ——— La collecte ———

export function CollecteEnRetard({ derniere, className }: { derniere: string | null; className?: string }) {
  return (
    <div className={cn("flex items-start gap-3 px-1 text-courant text-encre-2", className)}>
      <CloudOff aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
      <div>
        <p>
          <b className="font-semibold text-encre">{derniere ? `Dernière collecte le ${jourMois(derniere)}.` : "Aucune collecte n'a encore réussi."}</b> Les
          chantiers publiés depuis n&apos;apparaissent pas encore.
        </p>
        <Link href="/parametres#collecte" className="-ml-1 inline-flex min-h-12 items-center rounded-full px-1 font-bold text-action-texte hover:underline">
          Voir les sources
        </Link>
      </div>
    </div>
  );
}

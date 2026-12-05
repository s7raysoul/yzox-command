import { lignesPasTrouve, phraseNonTrouve, phraseTaille, type Dossier, type EssaisDuRegistre, type FeuilleDuDossier } from "@/architects/dossier";
import { dollars } from "@/architects/phrases";
import { longDate } from "@/lib/format";

/** Le domaine d'une adresse, sans « www. ». */
function domaine(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** « vu sur <domaine> », lien qui s'ouvre à côté sans transmettre la page d'origine (la source est déjà validée). */
function VuSur({ url, libelle = "vu sur" }: { url: string | null; libelle?: string }) {
  if (!url) return null;
  return (
    <p className="text-second text-encre-2">
      {libelle}{" "}
      <a href={url} target="_blank" rel="noopener noreferrer" className="font-semibold text-action-texte underline [overflow-wrap:anywhere]">
        {domaine(url)}
      </a>
    </p>
  );
}

function Rubrique({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2 border-t border-filet px-[18px] py-3">
      <h3 className="text-courant font-bold text-encre">{titre}</h3>
      {children}
    </section>
  );
}

/** Des lignes courtes « libellé : valeur », lisibles sur téléphone (texte courant, contraste plein). */
function Lignes({ lignes }: { lignes: [string, string | null | undefined][] }) {
  const pleines = lignes.filter((l): l is [string, string] => Boolean(l[1]));
  if (pleines.length === 0) return null;
  return (
    <dl className="space-y-1">
      {pleines.map(([libelle, valeur]) => (
        <div key={libelle} className="text-courant text-encre [overflow-wrap:anywhere]">
          <dt className="inline font-semibold">{libelle} : </dt>
          <dd className="inline">{valeur}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Une ligne de la Feuille officielle : « libellé : valeur », puis « voir la publication du … » (le lien de CETTE publication). */
function LigneFeuille({ libelle, valeur, date, url }: { libelle: string; valeur: string; date: string; url: string }) {
  return (
    <div className="text-courant text-encre [overflow-wrap:anywhere]">
      <span className="font-semibold">{libelle} : </span>
      <span>{valeur}</span>
      <p className="text-second text-encre-2">
        <a href={url} target="_blank" rel="noopener noreferrer" className="font-semibold text-action-texte underline">
          publication du {longDate(date)}
        </a>{" "}
        dans la Feuille officielle suisse du commerce
      </p>
    </div>
  );
}

/** La faillite dite telle qu'elle est publiée ; un état inconnu renvoie à la publication, sans conclure. */
function ligneFaillite(f: NonNullable<FeuilleDuDossier["faillite"]>): { libelle: string; valeur: string } {
  const le = longDate(f.date) ?? f.date;
  if (f.etat === "prononcee") return { libelle: "En faillite", valeur: `depuis le ${le}` };
  if (f.etat === "revoquee") return { libelle: "Faillite révoquée", valeur: `le ${le}` };
  if (f.etat === "suspendue") return { libelle: "Faillite", valeur: `procédure suspendue faute d'actif le ${le}` };
  if (f.etat === "cloturee") return { libelle: "Faillite", valeur: `procédure clôturée le ${le}` };
  return { libelle: "Faillite", valeur: `une publication du ${le}, à lire` };
}

/** Ce que la Feuille officielle a donné : radiation, faillite, capital, inscription, chacun avec sa publication. */
function Feuille({ f }: { f: FeuilleDuDossier }) {
  const lignes = [
    f.radiation && <LigneFeuille key="r" libelle="Radiée" valeur={`le ${longDate(f.radiation.date)}`} date={f.radiation.date} url={f.radiation.url} />,
    f.faillite && <LigneFeuille key="f" {...ligneFaillite(f.faillite)} date={f.faillite.date} url={f.faillite.url} />,
    f.capital && <LigneFeuille key="c" libelle="Capital" valeur={f.capital.valeur} date={f.capital.date} url={f.capital.url} />,
    f.inscription && <LigneFeuille key="i" libelle="Inscription" valeur={longDate(f.inscription.journal) ?? f.inscription.journal} date={f.inscription.date} url={f.inscription.url} />,
  ].filter(Boolean);
  return lignes.length ? <div className="space-y-1.5">{lignes}</div> : null;
}

/** Ce que l'application a essayé au registre, en mots simples. */
export function phrasesDesEssais(e: EssaisDuRegistre | null | undefined): string[] {
  if (!e) return [];
  const registre = {
    lu: "Registre du commerce : lu.",
    absent: "Registre du commerce : pas d'entrée à ce nom.",
    plusieurs: "Registre du commerce : plusieurs entreprises à ce nom, aucune n'est choisie.",
    muet: "Registre du commerce : le registre n'a pas répondu.",
    sans_localite: "Registre du commerce : pas cherché, la fiche n'a pas de localité.",
    sans_canton: "Registre du commerce : pas cherché, la fiche n'a pas de canton.",
  }[e.registre];
  const feuille =
    e.feuille === "lue"
      ? `Feuille officielle : ${e.publications} publication${e.publications > 1 ? "s" : ""} lue${e.publications > 1 ? "s" : ""}.`
      : e.feuille === "aucune"
        ? "Feuille officielle : aucune publication depuis 2018."
        : e.feuille === "muette"
          ? "Feuille officielle : n'a pas répondu."
          : null;
  return [registre, feuille].filter((x): x is string => Boolean(x));
}

/** Une ligne « Pas trouvé » : le sujet en gras s'il est reconnu (« Réalisations : pas de page projets »). */
function LigneNonTrouve({ t }: { t: string }) {
  // Le sujet : ce qui précède le premier « : » suivi d'un espace (« https://… » n'en est pas un), moins de 60 caractères, sans
  // adresse (« http », « www. », un nom de domaine) ; « / » et parenthèses permis (« Réalisations/projets (y compris NE) »).
  const m = /^([^:]{1,59}?)\s?:\s/.exec(t);
  const sujet = m && !/https?|www\.|[a-z0-9-]\.(?:ch|com|net|org|swiss|li|de|fr|it)\b/i.test(m[1]) ? m[1].trim() : "";
  if (!sujet) return <li className="text-courant text-encre [overflow-wrap:anywhere]">{t}</li>;
  return (
    <li className="text-courant text-encre [overflow-wrap:anywhere]">
      <span className="font-semibold">{sujet} : </span>
      {t.slice(m![0].length).trim()}
    </li>
  );
}

export type DossierAffiche = { dossier: Dossier; le: string; coutUsd: number | null };

/**
 * Ce que l'application sait de ce bureau, sous les coordonnées de la carte « Ce qu'on sait de ce bureau » (v4.13, sixième
 * relecture : seulement des formes permises, d'où vient chaque ligne est fixé) :
 *   - « Registre du commerce » : uniquement ce que le CODE a lu : registre ouvert (raison, IDE, forme, adresse, but), Feuille
 *     officielle (radiation, faillite, capital, inscription, avec leur publication) et les personnes inscrites qu'il y a lues
 *     (nom, fonction, parts, signature ; jamais pour une fiche « ne plus contacter ») ;
 *   - « Le bureau » : ce que l'IA a rendu sous ses formes : taille (écrite par le code), spécialités, réalisations ;
 *   - « Pas trouvé » : des phrases écrites par le code (registre d'après ses lectures, activité d'après les codes de l'IA) ;
 *   - ce qui a été essayé, la lecture gratuite du site, la date et le coût de la recherche complète.
 * Tout est du texte (échappé par React) ; les liens viennent de sources validées (http(s), publiques, jamais un site interdit).
 */
export function CeQuOnSait({
  complet,
  gratuit,
  masquerPersonnes = false,
  complementManquant = null,
}: {
  /** Le dernier dossier de la recherche complète, ou null. */
  complet: DossierAffiche | null;
  /** Le dernier dossier gratuit (registre lu par l'application, lecture du site) plus récent que la recherche complète, ou null. */
  gratuit: DossierAffiche | null;
  masquerPersonnes?: boolean;
  /** Pourquoi la recherche complète n'est pas faite (« plafond à 0 $ »), ou null. */
  complementManquant?: string | null;
}) {
  const d = complet?.dossier ?? gratuit?.dossier;
  if (!d) return null;
  // Le registre : la lecture du code la plus récente (le dossier gratuit plus récent, sinon celui de la recherche complète).
  const registre = (gratuit ?? complet)!.dossier;
  const o = registre.registre.officiel;
  const f = o?.feuille ?? null;
  const personnes = masquerPersonnes ? [] : registre.registre.personnes;
  const b = complet?.dossier.bureau ?? null;
  const taille = b ? phraseTaille(b.taille) : null;
  const lecture = gratuit?.dossier.lectureGratuite ?? complet?.dossier.lectureGratuite ?? null;
  const leLecture = gratuit?.dossier.lectureGratuite ? gratuit.le : complet?.le;
  const essais = phrasesDesEssais(registre.essaye);
  // « Pas trouvé » : celles du registre (d'après la lecture du code la plus récente), puis celles de l'activité (recherche complète).
  const pasTrouve = [...lignesPasTrouve({ ...registre, nonTrouve: [] }), ...(complet ? complet.dossier.nonTrouve.map(phraseNonTrouve) : [])];
  return (
    <>
      {(o || personnes.length > 0) && (
        <Rubrique titre="Registre du commerce">
          {o && (
            <>
              <Lignes
                lignes={[
                  ["Raison sociale", o.raison],
                  ["N° IDE", o.ide],
                  ["Forme", o.forme],
                  ["Adresse", o.adresse],
                  ["But", o.but],
                ]}
              />
              <VuSur url={o.source} libelle="vu au registre du commerce ouvert :" />
              {f && <Feuille f={f} />}
            </>
          )}
          {personnes.length > 0 && (
            <ul className="space-y-1.5">
              {personnes.map((p, i) => (
                <li key={i} className="text-courant text-encre [overflow-wrap:anywhere]">
                  <span className="font-semibold">{p.nom}</span>
                  <span>, {[p.fonction, p.parts, p.signature].filter(Boolean).join(", ")}</span>
                  <VuSur url={p.source} libelle="publié dans la Feuille officielle :" />
                </li>
              ))}
            </ul>
          )}
        </Rubrique>
      )}
      {b && (taille || b.specialites.length > 0 || b.realisations.length > 0) && (
        <Rubrique titre="Le bureau">
          <Lignes
            lignes={[
              ["Taille", taille],
              ["Spécialités", b.specialites.length ? b.specialites.join(", ") : null],
            ]}
          />
          {(taille || b.specialites.length > 0) && <VuSur url={b.source} />}
          {b.realisations.length > 0 && (
            <ul className="space-y-1.5">
              {b.realisations.map((x, i) => (
                <li key={i} className="text-courant text-encre [overflow-wrap:anywhere]">
                  {[x.titre, x.lieu, x.annee ? String(x.annee) : null].filter(Boolean).join(", ")}
                  <VuSur url={x.source} />
                </li>
              ))}
            </ul>
          )}
        </Rubrique>
      )}
      {pasTrouve.length > 0 && (
        <Rubrique titre="Pas trouvé">
          <ul className="space-y-1">
            {pasTrouve.map((t, i) => (
              <LigneNonTrouve key={i} t={t} />
            ))}
          </ul>
        </Rubrique>
      )}
      {/* Ce qui a été essayé et lu : sous son propre titre (jamais sous « Pas trouvé », qui ne dit que ce qui manque). */}
      {(essais.length > 0 || (lecture && leLecture)) && (
      <Rubrique titre="Ce qui a été consulté">
        <div className="space-y-1 text-second text-encre-2">
          {essais.map((e) => (
            <p key={e}>{e}</p>
          ))}
          {lecture && leLecture && (
            <p className="[overflow-wrap:anywhere]">
              Site lu sans IA le {longDate(leLecture)} : {lecture}
            </p>
          )}
        </div>
      </Rubrique>
      )}
      <div className="space-y-1 border-t border-filet px-[18px] py-3 text-second text-encre-2">
        {(complet?.dossier.lignesEcartees ?? 0) > 0 && (
          <p>
            {complet!.dossier.lignesEcartees === 1
              ? "1 élément de la recherche écarté : hors des formes permises, ou il parlait d'une personne."
              : `${complet!.dossier.lignesEcartees} éléments de la recherche écartés : hors des formes permises, ou ils parlaient d'une personne.`}
          </p>
        )}
        {complet ? (
          <p>
            Recherche complète du {longDate(complet.le)}
            {complet.coutUsd !== null && complet.coutUsd > 0 ? ` (${dollars(complet.coutUsd)})` : ""}.
          </p>
        ) : (
          <p>Recherche complète pas encore faite{complementManquant ? ` : ${complementManquant}` : "."}</p>
        )}
      </div>
    </>
  );
}

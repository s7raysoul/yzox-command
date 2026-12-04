import type { Dossier } from "@/architects/dossier";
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

export type DossierAffiche = { dossier: Dossier; le: string; coutUsd: number | null };

/**
 * Ce que l'application sait de ce bureau, sous les coordonnées de la carte « Ce qu'on sait de ce bureau » (v4.13) :
 *   - « Registre du commerce » : ce que l'application a lu elle-même au registre ouvert (raison, IDE, forme, adresse, but) et
 *     dans la Feuille officielle suisse du commerce (capital, inscription),
 *     puis ce que la recherche complète a trouvé (capital, inscription, siège, associés et gérants avec leurs parts, un par
 *     ligne ; jamais pour une fiche « ne plus contacter ») ;
 *   - « Le bureau » : spécialités, réalisations ;
 *   - « Pas trouvé » ;
 *   - la lecture gratuite du site (« Site lu sans IA le … »), durable, et la date et le coût de la recherche complète.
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
  const r = complet?.dossier.registre ?? null;
  const o = complet?.dossier.registre.officiel ?? gratuit?.dossier.registre.officiel ?? null;
  const b = complet?.dossier.bureau ?? null;
  const personnes = masquerPersonnes ? [] : (r?.personnes ?? []);
  const lecture = gratuit?.dossier.lectureGratuite ?? complet?.dossier.lectureGratuite ?? null;
  const leLecture = gratuit?.dossier.lectureGratuite ? gratuit.le : complet?.le;
  const champsIA: [string, string | null | undefined][] = r
    ? [
        ["Forme", r.forme],
        // Le capital et l'inscription lus par le code dans la Feuille officielle passent avant ceux de l'IA.
        ["Capital", o?.capital ? null : r.capital],
        ["Inscription", o?.dateInscription ? null : r.dateInscription],
        ["Siège", r.siege],
      ]
    : [];
  return (
    <>
      {(o || champsIA.some((c) => c[1]) || personnes.length > 0) && (
        <Rubrique titre="Registre du commerce">
          {o && (
            <>
              <Lignes
                lignes={[
                  ["Raison sociale", o.raison],
                  ["N° IDE", o.ide],
                  ["Forme", r?.forme ? null : o.forme],
                  ["Adresse", o.adresse],
                  ["But", o.but],
                ]}
              />
              <VuSur url={o.source} libelle="vu au registre du commerce ouvert :" />
              {(o.capital || o.dateInscription) && (
                <>
                  <Lignes
                    lignes={[
                      ["Capital", o.capital],
                      ["Inscription", o.dateInscription ? longDate(o.dateInscription) : null],
                    ]}
                  />
                  <VuSur url={o.feuilleOfficielle ?? null} libelle="vu dans la Feuille officielle suisse du commerce :" />
                </>
              )}
            </>
          )}
          {champsIA.some((c) => c[1]) && (
            <>
              <Lignes lignes={champsIA} />
              <VuSur url={r?.source ?? null} />
            </>
          )}
          {personnes.length > 0 && (
            <ul className="space-y-1.5">
              {personnes.map((p, i) => (
                <li key={i} className="text-courant text-encre [overflow-wrap:anywhere]">
                  <span className="font-semibold">{p.nom}</span>
                  <span>, {[p.fonction, p.parts, p.signature].filter(Boolean).join(", ")}</span>
                  {p.source !== r?.source && <VuSur url={p.source} />}
                </li>
              ))}
            </ul>
          )}
        </Rubrique>
      )}
      {b && (b.taille || b.specialites.length > 0 || b.realisations.length > 0) && (
        <Rubrique titre="Le bureau">
          <Lignes
            lignes={[
              ["Taille", b.taille],
              ["Spécialités", b.specialites.length ? b.specialites.join(", ") : null],
            ]}
          />
          {(b.taille || b.specialites.length > 0) && <VuSur url={b.source} />}
          {b.realisations.length > 0 && (
            <ul className="space-y-1.5">
              {b.realisations.map((x, i) => (
                <li key={i} className="text-courant text-encre [overflow-wrap:anywhere]">
                  {[x.titre, x.lieu, x.annee].filter(Boolean).join(", ")}
                  <VuSur url={x.source} />
                </li>
              ))}
            </ul>
          )}
        </Rubrique>
      )}
      {complet && complet.dossier.nonTrouve.length > 0 && (
        <Rubrique titre="Pas trouvé">
          <ul className="space-y-1">
            {complet.dossier.nonTrouve.map((t, i) => (
              <li key={i} className="text-courant text-encre [overflow-wrap:anywhere]">
                {t}
              </li>
            ))}
          </ul>
        </Rubrique>
      )}
      <div className="space-y-1 border-t border-filet px-[18px] py-3 text-second text-encre-2">
        {lecture && leLecture && (
          <p className="[overflow-wrap:anywhere]">
            Site lu sans IA le {longDate(leLecture)} : {lecture}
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

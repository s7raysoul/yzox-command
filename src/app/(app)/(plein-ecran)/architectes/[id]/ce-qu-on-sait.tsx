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
function VuSur({ url }: { url: string | null }) {
  if (!url) return null;
  return (
    <span className="text-encre-2">
      {" "}
      · vu sur{" "}
      <a href={url} target="_blank" rel="noopener noreferrer" className="font-semibold text-action-texte underline [overflow-wrap:anywhere]">
        {domaine(url)}
      </a>
    </span>
  );
}

function Rubrique({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5 border-t border-filet px-[18px] py-3">
      <h3 className="text-second font-bold text-encre">{titre}</h3>
      {children}
    </div>
  );
}

/**
 * Ce que la recherche complète a appris (v4.13), sous les coordonnées de la carte « Ce qu'on sait de ce bureau » : le registre
 * du commerce (lu par l'application, puis par l'IA : forme, capital, associés et gérants avec leurs parts), puis le bureau
 * (spécialités, réalisations), puis ce qui n'a pas été trouvé ; chaque bloc avec sa page. Tout est du texte (échappé par
 * React) ; les liens viennent de sources validées (http(s), publiques, jamais un site interdit).
 */
export function CeQuOnSait({ dossier, le, coutUsd }: { dossier: Dossier; le: string; coutUsd: number | null }) {
  const r = dossier.registre;
  const o = r.officiel;
  const b = dossier.bureau;
  const champs = [
    r.forme ?? o?.forme ? `Forme : ${r.forme ?? o?.forme}` : null,
    r.capital ? `Capital : ${r.capital}` : null,
    r.dateInscription ? `Inscrite le ${r.dateInscription}` : null,
    r.siege ? `Siège : ${r.siege}` : null,
  ].filter(Boolean);
  return (
    <>
      {(o || champs.length > 0 || r.personnes.length > 0) && (
        <Rubrique titre="Registre du commerce">
          {o && (
            <p className="text-second text-encre [overflow-wrap:anywhere]">
              {[o.raison, o.ide ? `IDE ${o.ide}` : null, o.adresse].filter(Boolean).join(" · ")}
              <VuSur url={o.source} />
            </p>
          )}
          {o?.but && <p className="text-second text-encre-2 [overflow-wrap:anywhere]">But : {o.but}</p>}
          {champs.length > 0 && (
            <p className="text-second text-encre [overflow-wrap:anywhere]">
              {champs.join(" · ")}
              <VuSur url={r.source} />
            </p>
          )}
          {r.personnes.length > 0 && (
            <ul className="space-y-1">
              {r.personnes.map((p, i) => (
                <li key={i} className="text-second text-encre [overflow-wrap:anywhere]">
                  <span className="font-semibold">{p.nom}</span> — {[p.fonction, p.parts, p.signature].filter(Boolean).join(" · ")}
                  {p.source !== r.source && <VuSur url={p.source} />}
                </li>
              ))}
            </ul>
          )}
        </Rubrique>
      )}
      {(b.taille || b.specialites.length > 0 || b.realisations.length > 0) && (
        <Rubrique titre="Le bureau">
          {(b.taille || b.specialites.length > 0) && (
            <p className="text-second text-encre [overflow-wrap:anywhere]">
              {[b.taille, b.specialites.length ? `Spécialités : ${b.specialites.join(", ")}` : null].filter(Boolean).join(" · ")}
              <VuSur url={b.source} />
            </p>
          )}
          {b.realisations.length > 0 && (
            <ul className="space-y-1">
              {b.realisations.map((x, i) => (
                <li key={i} className="text-second text-encre [overflow-wrap:anywhere]">
                  {[x.titre, x.lieu, x.annee].filter(Boolean).join(", ")}
                  <VuSur url={x.source} />
                </li>
              ))}
            </ul>
          )}
        </Rubrique>
      )}
      {dossier.nonTrouve.length > 0 && (
        <Rubrique titre="Pas trouvé">
          <p className="text-second text-encre-2 [overflow-wrap:anywhere]">{dossier.nonTrouve.join(" · ")}</p>
        </Rubrique>
      )}
      <p className="border-t border-filet px-[18px] pt-2 text-second text-encre-2">
        Recherche complète du {longDate(le)}
        {coutUsd !== null && coutUsd > 0 ? ` (${dollars(coutUsd)})` : ""}.
      </p>
    </>
  );
}

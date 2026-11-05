import { Panel } from "@/components/ui/panel";
import type { PlaceFacts } from "@/places/store";
import { buildingLines, buildingSource } from "@/places/regbl-codes";

/**
 * « Ce qui existe sur la parcelle » : le bâtiment existant, qui n'est pas forcément celui du projet, lu au registre fédéral
 * (époque, niveaux, logements, chauffage, eau chaude) avec sa source, ou « Aucun bâtiment trouvé au point publié. » quand la
 * lecture n'a rien trouvé à 25 m. Rien sans cache ni après un échec (échec silencieux). Usage interne : ni montant, ni
 * subvention, ni conseil.
 */
export function LieuBatiment({ place }: { place: PlaceFacts | null }) {
  if (!place) return null;
  const { building } = place;
  if (!building && place.status !== "vide" && place.status !== "partiel") return null;
  const lines = building ? buildingLines(building) : [];

  return (
    <Panel title="Ce qui existe sur la parcelle">
      {building ? (
        <div className="space-y-3">
          {lines.length > 0 && (
            <ul className="space-y-1 text-body text-fg">
              {lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          <p className="text-small text-muted">{buildingSource(building)}</p>
        </div>
      ) : (
        <div className="space-y-1">
          <p className="text-body text-fg">Aucun bâtiment trouvé au point publié.</p>
          <p className="text-small text-muted">Recherche dans un rayon de 25 m, Registre fédéral des bâtiments et des logements (OFS).</p>
        </div>
      )}
    </Panel>
  );
}

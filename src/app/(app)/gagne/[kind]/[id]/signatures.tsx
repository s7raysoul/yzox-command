import { Panel } from "@/components/ui/panel";

export type SignatureBlock = {
  /** Image PNG en data URL ; null si elle n'a pas été conservée. */
  src: string | null;
  /** « Fabrice Sousa, directeur », « Client Exemple, le 1er novembre 2026 à 1 h 15 ». */
  caption: string;
};

function Signature({ label, block }: { label: string; block: SignatureBlock }) {
  return (
    <figure className="min-w-0">
      <p className="text-small text-muted">{label}</p>
      {block.src ? (
        // Plaque blanche dans les deux modes : l'encre de la signature est sombre sur fond transparent.
        <div className="mt-1.5 rounded-row border border-line bg-white p-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- image en data URL, sans optimisation possible */}
          <img src={block.src} alt={`Signature : ${block.caption}`} className="mx-auto h-24 w-full object-contain" />
        </div>
      ) : (
        <p className="mt-1.5 flex h-28 items-center justify-center rounded-row border border-dashed border-line-strong px-3 text-center text-small text-muted">
          Signature non conservée
        </p>
      )}
      <figcaption className="mt-2 font-medium break-words text-fg">{block.caption}</figcaption>
    </figure>
  );
}

/**
 * Signatures du devis accepté en ligne : celle du patron, signée d'avance à l'envoi (s'il y en a une), à côté de celle du
 * client. Un résultat noté à la main n'a pas de signature : une ligne le dit.
 */
export function Signatures({
  company,
  presign,
  client,
  notedOn,
}: {
  company: string;
  presign: SignatureBlock | null;
  client: SignatureBlock | null;
  /** Résultat noté : « 31 octobre 2026 », ou "" si la date n'est pas connue. */
  notedOn: string | null;
}) {
  return (
    <Panel title="Signatures">
      {client ? (
        <div className={presign ? "grid gap-6 sm:grid-cols-2" : "max-w-sm"}>
          {presign && <Signature label={`Pour ${company}`} block={presign} />}
          <Signature label="Bon pour accord" block={client} />
        </div>
      ) : (
        <p className="text-fg-2">{notedOn ? `Notée gagnée le ${notedOn}.` : "Notée gagnée dans le suivi."}</p>
      )}
    </Panel>
  );
}

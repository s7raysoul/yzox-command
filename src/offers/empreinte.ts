import { createHash } from "node:crypto";

// L'empreinte de ce que l'éditeur d'une offre écrit (lot 4, point 11) : le texte, l'adresse du destinataire et la façon de
// partir. L'onglet renvoie celle qu'il a lue : une lettre complétée par la carte, ou dont le destinataire a été corrigé, depuis
// l'ouverture de l'onglet n'est jamais écrasée par l'ancien texte. « Responsable », la relance ou un envoi refusé ne la changent
// pas : ils ne bloquent pas l'éditeur (défaut de l'onglet périmé, corrigé au lot précédent).

/** JSON aux clés triées : la base (jsonb) ne rend pas les clés dans l'ordre où elles ont été écrites. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

export function empreinteLettre(d: { content: unknown; recipient_email: string | null; channel: string | null }): string {
  return createHash("sha256")
    .update(stable({ content: d.content, recipient_email: d.recipient_email ?? null, channel: d.channel ?? null }))
    .digest("hex")
    .slice(0, 32);
}

/** Deux textes de lettre (content, jsonb) sont-ils les mêmes, quel que soit l'ordre de leurs clés ? */
export function memeTexte(a: unknown, b: unknown): boolean {
  return stable(a) === stable(b);
}

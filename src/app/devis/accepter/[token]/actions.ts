"use server";

import { acceptQuote } from "@/quotes/accept";

export type AcceptState = { error?: string; message?: string } | null;

/** Acceptation par le client, sans compte : le jeton du lien fait office d'accès et il est revérifié à l'écriture. */
export async function acceptQuoteAction(token: string, _prev: AcceptState, formData: FormData): Promise<AcceptState> {
  return acceptQuote(String(token ?? ""), {
    name: String(formData.get("name") ?? ""),
    agreed: formData.get("agree") === "on",
  });
}

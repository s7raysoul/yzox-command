"use server";

import { headers } from "next/headers";
import { acceptQuote } from "@/quotes/accept";
import { sendClientMessage } from "@/quotes/client-messages";

export type AcceptState = { error?: string; message?: string } | null;
export type MessageState = { error?: string; message?: string } | null;

/** Adresse IP du client : en-tête de Netlify, sinon la première adresse transmise par le proxy. */
function clientIp(h: Headers) {
  const ip = h.get("x-nf-client-connection-ip") ?? h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip");
  return ip?.trim().slice(0, 100) || null;
}

/** Acceptation signée par le client, sans compte : le jeton du lien fait office d'accès et il est revérifié à l'écriture. */
export async function acceptQuoteAction(token: string, _prev: AcceptState, formData: FormData): Promise<AcceptState> {
  const h = await headers();
  return acceptQuote(String(token ?? ""), {
    name: String(formData.get("name") ?? ""),
    agreed: formData.get("agree") === "on",
    signature: String(formData.get("signature") ?? ""),
    options: String(formData.get("options") ?? ""),
    ip: clientIp(h),
    userAgent: h.get("user-agent")?.slice(0, 500) || null,
  });
}

/** Question du client sur le devis, avec un téléphone facultatif pour être rappelé. */
export async function askQuestionAction(token: string, _prev: MessageState, formData: FormData): Promise<MessageState> {
  return sendClientMessage(String(token ?? ""), "question", { body: String(formData.get("body") ?? ""), phone: String(formData.get("phone") ?? "") });
}

/** Demande d'une nouvelle version d'un devis échu ou d'un lien qui ne vaut plus. */
export async function requestNewVersionAction(token: string, _prev: MessageState, formData: FormData): Promise<MessageState> {
  return sendClientMessage(String(token ?? ""), "nouvelle_version", { body: String(formData.get("body") ?? ""), phone: String(formData.get("phone") ?? "") });
}

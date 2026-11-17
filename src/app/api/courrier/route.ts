import { NextResponse, type NextRequest } from "next/server";
import { buildLettersPdf, letterDocument, type LetterDocument } from "@/contacts/letters";
import { formatDate, todayZurich } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/validation";
import { dateDeLaLettre, lettresDuPdf, noterLettresImprimees, type LettreAImprimer } from "@/offers/courrier-pdf";
import { noterRelancesImprimees, relancesDuPdf, type LettreDeRelance } from "@/offers/relance-postale-serveur";
import { loadLogo, type Logo } from "@/quotes/logo";

// Lettres du courrier à poster, en un seul PDF à imprimer : GET /api/courrier?ids=uuid,uuid (messages communs),
// &lettres=uuid,uuid (lettres par entreprise par la poste) et &relances=uuid,uuid (deuxièmes lettres par la poste, notées
// imprimées par la base juste avant), même modèle de lettre (src/contacts/letters.tsx), lus avec la
// session de l'utilisateur (RLS de l'équipe). Affiché dans le navigateur, jamais mis en cache (noms et adresses).

const MAX_LETTERS = 100;

const liste = (valeur: string | null) => [...new Set((valeur ?? "").split(",").map((id) => id.trim()).filter(Boolean))];

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Session expirée : reconnectez-vous." }, { status: 401 });

  const ids = liste(request.nextUrl.searchParams.get("ids"));
  const lettres = liste(request.nextUrl.searchParams.get("lettres"));
  const relances = liste(request.nextUrl.searchParams.get("relances"));
  const tous = [...ids, ...lettres, ...relances];
  if (tous.length === 0 || tous.length > MAX_LETTERS || tous.some((id) => !UUID_RE.test(id))) {
    return NextResponse.json({ error: "Lettres introuvables." }, { status: 404 });
  }

  // Les lettres vérifiées (src/offers/courrier-pdf.ts) : une lettre par entreprise incomplète, d'une enquête close ou d'un
  // chantier qui a déjà son message commun ne s'imprime pas.
  let choisies: { lettres: (LettreAImprimer & Partial<Pick<LettreDeRelance, "date" | "relanceId" | "aNoter" | "formulesAGarder">>)[]; refusees: { id: string; raison: string }[] };
  try {
    const [a, b] = [await lettresDuPdf(supabase, ids, lettres), await relancesDuPdf(supabase, relances)];
    choisies = { lettres: [...a.lettres, ...b.lettres], refusees: [...a.refusees, ...b.refusees] };
  } catch {
    return NextResponse.json({ error: "Lecture des lettres impossible." }, { status: 500 });
  }

  // La date du jour pour une lettre à poster ; une lettre déjà postée ressort datée du jour où elle est partie (dateDeLaLettre).
  const now = new Date();
  const logos = new Map<string, Promise<Logo | null>>();
  const letters: LetterDocument[] = [];
  for (const lettre of choisies.lettres) {
    const company = lettre.company;
    const path = company.logo_path ?? "";
    if (!logos.has(path)) logos.set(path, loadLogo(supabase, company.logo_path));
    letters.push(letterDocument(company, { name: lettre.name, address: lettre.address, civilite: lettre.civilite, communes: lettre.communes, partie: lettre.partie, formule: lettre.formule }, lettre.texte, await logos.get(path)!, lettre.date ?? dateDeLaLettre(lettre, now)));
  }
  if (letters.length === 0 && choisies.refusees.length > 0) {
    return NextResponse.json({ error: `Aucune lettre à imprimer : ${choisies.refusees[0].raison}` }, { status: 409 });
  }
  if (letters.length === 0) return NextResponse.json({ error: "Aucune lettre à imprimer." }, { status: 404 });

  const today = todayZurich(now);
  const pdf = await buildLettersPdf(letters, `Courrier à poster du ${formatDate(now.toISOString())}`);
  // Le PDF est fabriqué : alors seulement, les deuxièmes lettres en préparation qu'il contient sont notées imprimées (un PDF qui
  // échoue lève avant et n'en note aucune).
  await noterRelancesImprimees(
    supabase,
    choisies.lettres.flatMap((l) => (l.aNoter && l.relanceId ? [{ id: l.relanceId, appel: l.formulesAGarder?.appel, politesse: l.formulesAGarder?.politesse }] : [])),
  );
  // Et les lettres par entreprise pas encore parties : la date qu'elles porteront une fois postées (lettre_imprimee).
  await noterLettresImprimees(supabase, choisies.lettres.flatMap((l) => (l.lettreANoter ? [l.lettreANoter] : [])));
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="courrier-${today}.pdf"`,
      "Cache-Control": "private, no-store",
      // Une demande qui mêle des lettres valables et des lettres refusées : celles qui n'ont pas été imprimées, et pourquoi
      // (identifiants et raisons, jamais un nom ni une adresse). « Courrier à poster » ne demande jamais une lettre refusée.
      ...(choisies.refusees.length > 0
        ? {
            "X-Lettres-Non-Imprimees": choisies.refusees.map((r) => r.id).join(","),
            "X-Lettres-Non-Imprimees-Raisons": encodeURIComponent(choisies.refusees.map((r) => r.raison).join(" | ")),
          }
        : {}),
    },
  });
}

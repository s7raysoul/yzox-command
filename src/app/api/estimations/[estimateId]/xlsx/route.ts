import { NextResponse, type NextRequest } from "next/server";
import type { EstimatePosition } from "@/estimates/positions";
import { buildEstimateXlsx } from "@/estimates/xlsx";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/validation";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ estimateId: string }> }) {
  const { estimateId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Session expirée : reconnectez-vous." }, { status: 401 });
  if (!UUID_RE.test(estimateId)) return NextResponse.json({ error: "Chiffrage introuvable." }, { status: 404 });

  const { data: estimate } = await supabase
    .from("estimates")
    .select("status, file_name, positions, updated_at, projects(title, description), companies(name)")
    .eq("id", estimateId)
    .maybeSingle();
  if (!estimate?.projects || !estimate.companies || estimate.status !== "done") {
    return NextResponse.json({ error: "Chiffrage introuvable." }, { status: 404 });
  }

  const title = estimate.projects.title ?? estimate.projects.description ?? "Projet";
  const buffer = await buildEstimateXlsx({
    projectTitle: title.slice(0, 200),
    companyName: estimate.companies.name,
    fileName: estimate.file_name,
    date: estimate.updated_at,
    positions: (estimate.positions ?? []) as unknown as EstimatePosition[],
  });

  const filename = `Chiffrage - ${estimate.companies.name} - ${title.slice(0, 60)}.xlsx`.replace(/[\\/:*?"<>|]/g, "-");
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="chiffrage.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    },
  });
}

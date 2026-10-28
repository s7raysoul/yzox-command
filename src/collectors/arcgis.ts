import { fetchJson, sleep } from "./http";

type QueryResponse<A> = {
  features?: { attributes: A; geometry?: { x: number; y: number } }[];
  exceededTransferLimit?: boolean;
  error?: { message: string };
};

/** Interroge une couche ArcGIS REST en suivant la pagination. */
export async function queryArcgis<A>(layerUrl: string, params: Record<string, string>) {
  const features: { attributes: A; geometry?: { x: number; y: number } }[] = [];
  let offset = 0;

  for (;;) {
    const query = new URLSearchParams({
      outFields: "*",
      returnGeometry: "true",
      outSR: "2056",
      f: "json",
      resultRecordCount: "1000",
      resultOffset: String(offset),
      ...params,
    });
    const page = await fetchJson<QueryResponse<A>>(`${layerUrl}/query?${query}`);
    if (page.error) throw new Error(`ArcGIS : ${page.error.message}`);

    const batch = page.features ?? [];
    features.push(...batch);
    if (!page.exceededTransferLimit || batch.length === 0) break;
    offset += batch.length;
    await sleep(300);
  }
  return features;
}

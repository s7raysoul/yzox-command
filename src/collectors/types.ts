import type { TablesInsert } from "@/lib/database.types";

export type SourceCode = "simap" | "vd_camac" | "ge_sitg" | "ne_sitn" | "vs_amtsblatt" | "fr_fo";

export type ProjectRecord = Omit<TablesInsert<"projects">, "id" | "created_at" | "updated_at"> & {
  source: SourceCode;
};

export type CollectContext = {
  /** Date à partir de laquelle chercher les nouvelles publications. */
  since: Date;
  log: (message: string) => void;
};

export type Collector = {
  source: SourceCode;
  collect(ctx: CollectContext): Promise<ProjectRecord[]>;
};

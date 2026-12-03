import type { TablesInsert } from "@/lib/database.types";

export type SourceCode = "simap" | "vd_camac" | "ge_sitg" | "ne_sitn" | "fr_fo";

export type ProjectRecord = Omit<TablesInsert<"projects">, "id" | "created_at" | "updated_at"> & {
  source: SourceCode;
};

export type CollectContext = {
  /** Date à partir de laquelle chercher les nouvelles publications. */
  since: Date;
  log: (message: string) => void;
  /**
   * La source a été lue par un chemin de secours (son adresse habituelle est en panne) : la phrase, en mots simples, est gardée
   * avec le passage et montrée dans les Réglages (src/collectors/run.ts, CHEMIN_DE_SECOURS). Les avis enregistrés sont les
   * mêmes que par l'adresse habituelle.
   */
  secours?: (phrase: string) => void;
};

export type Collector = {
  source: SourceCode;
  collect(ctx: CollectContext): Promise<ProjectRecord[]>;
  /**
   * Complète les projets avec des informations plus coûteuses à obtenir (ex. noms lus dans un PDF).
   * Appelé après la reprise des valeurs déjà connues en base : ne traite que ce qui manque encore.
   */
  enrich?(records: ProjectRecord[], ctx: CollectContext): Promise<void>;
};

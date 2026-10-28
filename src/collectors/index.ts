import { SOURCES } from "@/lib/referentiels";
import { frFo } from "./fr-fo";
import { geSitg } from "./ge-sitg";
import { neSitn } from "./ne-sitn";
import { simap } from "./simap";
import type { Collector, SourceCode } from "./types";
import { vdCamac } from "./vd-camac";

export const COLLECTORS: Partial<Record<SourceCode, Collector>> = {
  simap,
  vd_camac: vdCamac,
  ge_sitg: geSitg,
  ne_sitn: neSitn,
  fr_fo: frFo,
};

/** Sources collectées automatiquement : autorisées et codées. */
export const ACTIVE_SOURCES: SourceCode[] = SOURCES.filter((s) => s.authorized && s.code in COLLECTORS).map(
  (s) => s.code,
);

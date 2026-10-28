import { SOURCES } from "@/lib/referentiels";
import { geSitg } from "./ge-sitg";
import { neSitn } from "./ne-sitn";
import { simap } from "./simap";
import type { Collector, SourceCode } from "./types";
import { vdCamac } from "./vd-camac";
import { vsAmtsblatt } from "./vs-amtsblatt";

// Fribourg (Feuille officielle) : pas encore codé, en attente de l'autorisation de la Chancellerie.
export const COLLECTORS: Partial<Record<SourceCode, Collector>> = {
  simap,
  vd_camac: vdCamac,
  ge_sitg: geSitg,
  ne_sitn: neSitn,
  vs_amtsblatt: vsAmtsblatt,
};

/** Sources collectées automatiquement : autorisées et codées. */
export const ACTIVE_SOURCES: SourceCode[] = SOURCES.filter((s) => s.authorized && s.code in COLLECTORS).map(
  (s) => s.code,
);

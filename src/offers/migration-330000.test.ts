import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// La migration 20261117330000 (la relance par la poste) : les formes que le code suit (relance-postale-serveur.ts, la route du
// courrier). Lue dans cette branche : sans elle, le test échoue (il ne se saute jamais).

const sql = () => readFileSync("supabase/migrations/20261117330000_relance_postale.sql", "utf8");

/** Le corps d'une fonction de la migration, de « create function public.<nom>( » à sa fin « $$; ». */
function fonction(nom: string): string {
  const s = sql();
  const debut = s.indexOf(`create function public.${nom}(`);
  assert.ok(debut >= 0, `fonction ${nom} absente`);
  return s.slice(debut, s.indexOf("$$;", debut));
}

test("20261117330000 : relances_postales, écrite seulement par ses fonctions ; une seule en préparation par lettre", () => {
  const s = sql();
  for (const morceau of [
    "draft_id uuid not null references public.offer_drafts (id) on delete cascade",
    "statut text not null default 'preparation' check (statut in ('preparation', 'postee'))",
    "texte text not null check (char_length(btrim(texte)) between 1 and 20000)",
    "date_lettre date,",
    "create unique index relances_postales_une_en_preparation on public.relances_postales (draft_id) where statut = 'preparation';",
    "revoke insert, update, delete, truncate, references, trigger on public.relances_postales from authenticated;",
  ]) {
    assert.ok(s.includes(morceau), morceau);
  }
  // Une table à part : la tâche d'envoi des relances (follow_ups) ne la lit jamais.
  assert.ok(!/(insert into|update|delete from) public\.follow_ups/.test(s), "aucune écriture dans follow_ups");
});

test("20261117330000 : preparer, modifier, imprimee, postee, retirer — paramètres, réponses et refus que le code traduit", () => {
  const p = fonction("relance_postale_preparer");
  assert.ok(p.startsWith("create function public.relance_postale_preparer(p_draft uuid, p_texte text, p_objet text default null)\nreturns jsonb"));
  assert.ok(p.includes("v_d.sent_via is distinct from 'courrier'"), "partie par la poste : la même règle que preparerDeuxiemeLettre");
  assert.ok(p.includes("raise exception 'Cette lettre n''est pas partie par la poste : pas de relance par la poste.' using errcode = '55000'"));
  assert.ok(p.includes("raise exception 'Une relance par la poste est déjà en préparation pour cette lettre.' using errcode = '55000'"));
  assert.ok(p.includes("v_d.recipient_civilite, v_d.recipient_name, v_d.recipient_address"), "le destinataire copié");
  assert.ok(p.includes("return jsonb_build_object('id', v_r.id, 'draft', v_r.draft_id, 'rang', v_r.rang, 'statut', v_r.statut);"));
  assert.ok(fonction("relance_postale_modifier").startsWith("create function public.relance_postale_modifier(p_relance uuid, p_modifs jsonb)"));
  const i = fonction("relance_postale_imprimee");
  assert.ok(i.includes("date_lettre = (now() at time zone 'Europe/Zurich')::date"));
  assert.ok(i.includes("return jsonb_build_object('id', v_r.id, 'statut', v_r.statut, 'date_lettre', v_r.date_lettre, 'imprimee_le', v_r.imprimee_le);"));
  assert.ok(i.includes("if v_r.statut = 'preparation' then"), "postée : la date figée, rien ne change");
  const o = fonction("relance_postale_postee");
  assert.ok(o.startsWith("create function public.relance_postale_postee(p_relance uuid, p_prochaine date default null)"));
  // La règle que prochaineRelanceProposee montre avant le geste : 10 jours, un week-end au lundi.
  assert.ok(o.includes("v_prochaine := coalesce(p_prochaine, v_jour + 10);"));
  assert.ok(o.includes("case extract(isodow from v_prochaine) when 6 then 2 when 7 then 1 else 0 end"));
  assert.ok(o.includes("'postee_le', v_r.postee_le, 'date_lettre', v_r.date_lettre, 'prochaine_relance_le', v_r.prochaine_relance_le"));
  assert.ok(fonction("relance_postale_retirer").includes("return jsonb_build_object('id', p_relance, 'retiree', true);"));
  // Les passages : la même règle que la lettre, sur l'objet et le texte.
  assert.ok(fonction("relance_postale_trous").includes("jsonb_build_object('cover_letter', concat_ws(E'\\n', 'Objet : ' || nullif(btrim(r.objet), ''), r.texte))"));
});

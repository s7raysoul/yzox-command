#!/usr/bin/env node
// Refus lisibles (migration 20261117400000) : produit la migration, son script pour défaire et la liste des refus, à partir
// des définitions EN VIGUEUR d'une base (pg_get_functiondef). Chaque « raise exception … using errcode = '55000' » (409,
// un état) ou « … = 'P0002' » (404, introuvable) devient « perform public.refuser(code, message, statut) », qui lève
// SQLSTATE 'PGRST' : PostgREST rend alors un 4xx avec le même code et le même message (voir
// maquettes/deploiement-notes/refus-de-la-base.md). Le reste de chaque fonction est repris tel quel, octet pour octet.
//
//   node scripts/refus-lisibles.mjs                 base « essai_refus » du conteneur supabase_db_yzox-command
//   BASE=postgres node scripts/refus-lisibles.mjs   une autre base du même conteneur (lecture seule : seuls des select)
//
// Sorties (écrasées) : supabase/migrations/20261117400000_refus_lisibles.sql, docs/defaire/20261117400000_refus_lisibles.sql,
// supabase/tests/refus_lisibles.sql (le test : gabarit scripts/refus-lisibles-test.sql + la liste des refus, à la lettre).
// Une forme de refus inconnue arrête l'outil (rien n'est écrit) : à traiter à la main.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const BASE = process.env.BASE ?? "essai_refus";
const CONTENEUR = process.env.CONTENEUR ?? "supabase_db_yzox-command";
const VERSION = "20261117400000";
const STATUT = { "55000": 409, P0002: 404 };

// Un refus qui part en 5xx, sous toutes ses écritures : « errcode = '55000' | 'P0002' | 'object_not_in_prerequisite_state' |
// 'no_data_found' », « raise [exception] sqlstate '55000' | 'P0002' », « raise [exception] object_not_in_prerequisite_state |
// no_data_found ». La même expression sert à choisir les fonctions, à la garde de la migration et au test (relecture du
// 17.11.2026 : une seule écriture était vue).
const CINQ_CENTS =
  "errcode\\s*=\\s*'(55000|P0002|object_not_in_prerequisite_state|no_data_found)'" +
  "|raise\\s+(exception\\s+)?sqlstate\\s+'(55000|P0002)'" +
  "|raise\\s+(exception\\s+)?(object_not_in_prerequisite_state|no_data_found)\\M";
const CINQ_CENTS_SQL = CINQ_CENTS.replaceAll("'", "''");
const CINQ_CENTS_JS = new RegExp(CINQ_CENTS.replace("\\M", "\\b"), "i");

const psql = (sql) =>
  execFileSync("docker", ["exec", "-i", CONTENEUR, "psql", "-U", "postgres", "-d", BASE, "-X", "-At", "-v", "ON_ERROR_STOP=1"], {
    input: sql,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });

// Les fonctions du schéma public qui lèvent un 55000 ou un P0002, avec leur définition en vigueur.
const lignes = JSON.parse(
  psql(`select coalesce(json_agg(json_build_object('fn', p.oid::regprocedure::text, 'def', pg_get_functiondef(p.oid)) order by p.oid::regprocedure::text), '[]')
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.prosrc ~* '${CINQ_CENTS_SQL}';`).trim(),
);
if (lignes.some((l) => l.fn.startsWith("refuser("))) throw new Error("refuser lève elle-même un 55000/P0002 : impossible");

// Un refus : « raise exception '<texte>' [, <variable>] using errcode = '<code>'; », sur une ou plusieurs lignes.
const RAISE = /raise\s+exception\s+'((?:[^']|'')*)'(\s*,\s*([a-z_][a-z0-9_]*))?\s+using\s+errcode\s*=\s*'(55000|P0002)'\s*;/gi;
const md5 = (t) => createHash("md5").update(t, "utf8").digest("hex");
const refus = [];
const fonctions = lignes.map(({ fn, def }) => {
  let n = 0;
  const nouvelle = def.replace(RAISE, (tout, texte, avecArg, arg, code) => {
    let message;
    if (avecArg) {
      // Un message calculé : seulement « '%', variable » (le message entier est la variable).
      if (texte !== "%") throw new Error(`${fn} : forme de refus inconnue : ${tout}`);
      message = `coalesce((${arg})::text, '')`;
      refus.push({ fn, code, statut: STATUT[code], message: null, calcule: arg });
    } else {
      // Un texte sans argument : « %% » s'écrit « % » (règle de RAISE).
      const lisible = texte.replaceAll("''", "'").replaceAll("%%", "%");
      if (lisible.includes("%")) throw new Error(`${fn} : « % » sans argument : ${tout}`);
      message = `'${lisible.replaceAll("'", "''")}'`;
      refus.push({ fn, code, statut: STATUT[code], message: lisible, calcule: null });
    }
    n += 1;
    return `perform public.refuser('${code}', ${message}, ${STATUT[code]});`;
  });
  // Toute autre écriture d'un refus en 5xx (nom de condition, raise sqlstate…) n'est pas remplacée : l'outil s'arrête.
  if (CINQ_CENTS_JS.test(nouvelle)) throw new Error(`${fn} : un refus 55000/P0002 n'a pas été reconnu (écriture à traiter à la main)`);
  if (n === 0) throw new Error(`${fn} : aucun refus remplacé`);
  return { fn, def, nouvelle, n, empreinte: md5(def) };
});

const sqlTexte = (t) => `'${t.replaceAll("'", "''")}'`;
const fin = (def) => `${def.replace(/\s+$/, "")}\n;\n`;
const total = refus.length;
const table = refus
  .map((r) => `--   ${r.code} → ${r.statut}  ${r.fn.split("(")[0]} : ${r.message ?? `(message calculé : ${r.calcule})`}`)
  .join("\n");

const refuser = `-- Le refus d'une règle métier, toujours en 4xx : RAISE SQLSTATE 'PGRST' (PostgREST v12 et plus) rend le statut choisi et
-- le corps { code, message } tels quels ; un 5xx accentué serait avalé par PostgREST (« Something went wrong »).
create function public.refuser(p_code text, p_message text, p_statut integer)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_code is null or p_code !~ '^[0-9A-Z]{5}$' or p_statut is null or p_statut not between 400 and 499 then
    raise exception 'refuser : un code de cinq caractères et un statut de 400 à 499' using errcode = '22023';
  end if;
  raise sqlstate 'PGRST' using
    message = json_build_object('code', p_code, 'message', coalesce(p_message, ''), 'details', null, 'hint', null)::text,
    detail = json_build_object('status', p_statut, 'headers', json_build_object())::text;
end;
$$;
revoke execute on function public.refuser(text, text, integer) from public, anon;
grant execute on function public.refuser(text, text, integer) to authenticated, service_role;
`;

const garde = `-- La garde contre le décalage : chaque fonction doit être exactement celle d'où la migration a été produite (empreinte md5
-- de pg_get_functiondef) ; sinon rien ne s'applique : relancer « node scripts/refus-lisibles.mjs » sur une copie à jour.
do $$
declare
  v record;
  v_ecarts text[] := '{}';
begin
  for v in select * from (values
${fonctions.map((f) => `    (${sqlTexte(f.fn)}, '${f.empreinte}')`).join(",\n")}
  ) as x(fn, empreinte) loop
    if to_regprocedure('public.' || v.fn) is null then
      v_ecarts := v_ecarts || (v.fn || ' (absente)');
    elsif md5(pg_get_functiondef(to_regprocedure('public.' || v.fn))) <> v.empreinte then
      v_ecarts := v_ecarts || (v.fn || ' (changée)');
    end if;
  end loop;
  if cardinality(v_ecarts) > 0 then
    raise exception 'refus lisibles : % fonction(s) ont changé depuis la production de la migration : % ; régénérez-la', cardinality(v_ecarts), array_to_string(v_ecarts, ', ');
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.prosrc ~* '${CINQ_CENTS_SQL}'
               -- Par oid (to_regprocedure qualifié), jamais par le texte de regprocedure, qui dépend du search_path.
               and p.oid not in (select to_regprocedure('public.' || x.fn)
                                 from unnest(array[${fonctions.map((f) => sqlTexte(f.fn)).join(", ")}]) as x(fn))) then
    raise exception 'refus lisibles : une fonction nouvelle lève un 55000/P0002 : régénérez la migration';
  end if;
end;
$$;
`;

const migration = `-- Refus lisibles (17.11.2026, voie A de maquettes/deploiement-notes/refus-de-la-base.md). Produite par
-- scripts/refus-lisibles.mjs à partir des définitions en vigueur (base ${BASE}) : ne pas l'éditer à la main, la régénérer.
--
-- PostgREST rend un 55000 ou un P0002 en 500, et avale un 500 au message accentué (« Something went wrong », sans code).
-- Chaque refus 55000 (un état : 409) et P0002 (introuvable : 404) passe par public.refuser, qui lève SQLSTATE 'PGRST' :
-- même code, même message dans le corps, statut 4xx. Le reste de chaque fonction est repris tel quel. Les refus déjà en
-- 4xx (22023, 42501, 23505, YZ0xx, P0001) ne changent pas. ${total} refus dans ${fonctions.length} fonctions :
--
${table}
--
-- Pour l'application : error.code et error.message ne changent pas. En SQL (tests, psql), le code d'erreur devient PGRST
-- et le message un JSON { code, message } : lire le code et le message dans le JSON. Défaire :
-- docs/defaire/${VERSION}_refus_lisibles.sql.

${garde}
${refuser}
${fonctions.map((f) => `-- ${f.fn} : ${f.n} refus\n${fin(f.nouvelle)}`).join("\n")}`;

const defaire = `-- Défaire la migration ${VERSION}_refus_lisibles, en une seule transaction : les ${fonctions.length} fonctions reprennent leur
-- définition d'avant (celle d'où la migration a été produite, reprise telle quelle : leurs refus redeviennent des 55000 et
-- P0002, rendus en 500), public.refuser est retirée ; puis la migration quitte supabase_migrations.schema_migrations.
-- Produit par scripts/refus-lisibles.mjs.
--
-- Perdu : rien (aucune donnée). Quand : à tout moment (l'application lit le même code et le même message) ; en premier si une
-- migration plus récente touche ces fonctions (le script refuse si une migration plus récente est en place).
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/${VERSION}_refus_lisibles.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/${VERSION}_refus_lisibles.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '${VERSION}') then
    raise exception 'une migration plus récente que ${VERSION} est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '${VERSION}') then
    raise exception 'la migration ${VERSION} n''est pas en place : rien à défaire';
  end if;
end;
$$;

${fonctions.map((f) => fin(f.def)).join("\n")}
drop function public.refuser(text, text, integer);

delete from supabase_migrations.schema_migrations where version = '${VERSION}';

commit;

notify pgrst, 'reload schema';
`;

// Le test : refuser elle-même, plus aucun 55000/P0002 hors d'elle, et chaque refus à la lettre (la liste, tirée des
// définitions d'avant, est la preuve qu'aucun message n'a changé). Le gabarit est dans scripts/refus-lisibles-test.sql.
const gabarit = readFileSync(new URL("./refus-lisibles-test.sql", import.meta.url), "utf8");
const liste = refus
  .map((r) => `  (${sqlTexte(r.fn)}, '${r.code}', ${r.statut}, ${r.message === null ? "null" : sqlTexte(r.message)}, ${r.calcule === null ? "null" : sqlTexte(r.calcule)})`)
  .join(",\n");
const test = gabarit
  .replaceAll("{{VERSION}}", VERSION)
  .replaceAll("{{TOTAL}}", String(total))
  .replace("{{LISTE}}", liste)
  .replaceAll("{{CINQ_CENTS}}", CINQ_CENTS_SQL);

writeFileSync(`supabase/migrations/${VERSION}_refus_lisibles.sql`, migration);
writeFileSync(`docs/defaire/${VERSION}_refus_lisibles.sql`, defaire);
writeFileSync("supabase/tests/refus_lisibles.sql", test);
console.log(`${total} refus remplacés dans ${fonctions.length} fonctions (base ${BASE}).`);
for (const f of fonctions) console.log(`  ${f.empreinte}  ${f.fn}  (${f.n})`);

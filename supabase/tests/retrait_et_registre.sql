-- Essais de la migration 20261115220000 (retrait et registre) sur la base locale, sans rien y laisser : transaction
-- annulée. Entreprises, compte et chantiers « [Essai] » au code 9981 qu'aucune vraie entreprise ni l'IA n'utilisent.
-- Les visas de l'ancien chemin sont posés comme l'ancien Tri les écrivait, mais une heure plus tôt (horodatage forcé :
-- dans une transaction, now() ne bouge pas) : le résumé qu'un retrait réécrit ou efface n'a plus l'heure du visa, comme en
-- vrai le lendemain du visa.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/retrait_et_registre.sql

\set ON_ERROR_STOP on
-- L'heure des lignes d'essai « une heure plus tôt » ne passe jamais la veille (minuit à Zurich) : au plus tôt, la moitié
-- du temps écoulé depuis le début du jour de Zurich. Les visas du jour cherchent le jour de Zurich.
\set debut_du_jour '((now() at time zone ''Europe/Zurich'')::date::timestamp at time zone ''Europe/Zurich'')'
begin isolation level repeatable read;
set local client_min_messages = warning;
-- 20261117400000 : un refus 55000 / P0002 lève SQLSTATE PGRST, son code et son message dans un JSON ; ces aides les lisent
-- (pour toute autre erreur, elles rendent le SQLSTATE et le message d'origine).
create function pg_temp.code_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'code' else p_etat end
$aide$;
create function pg_temp.message_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'message' else p_message end
$aide$;

-- La copie du registre (tri_visas_du_jour, telle qu'avant 20261117560000).
create function pg_temp.visas_du_jour(p_jour date DEFAULT NULL::date, p_company uuid DEFAULT NULL::uuid)
 RETURNS TABLE(liasse uuid, regle text, n integer, restants integer, chantiers uuid[], concernes integer, nouveau_chemin boolean, decided_at timestamp with time zone, decided_by uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select v.id, v.regle, v.n,
    (select count(distinct l.project_id)::int from public.project_company_triage l where l.liasse = v.id),
    (select coalesce(array_agg(distinct l.project_id order by l.project_id), '{}'::uuid[])
     from public.project_company_triage l where l.liasse = v.id),
    case when p_company is not null then (
      select count(distinct l.project_id)::int
      from public.project_company_triage l
      where l.liasse = v.id and (l.company_id = p_company or l.company_id is null)
        and exists (select 1 from public.project_matches m where m.project_id = l.project_id and m.company_id = p_company and m.score >= 2)
    ) end,
    exists (select 1 from public.project_company_triage l where l.liasse = v.id and l.origine = 'entreprise'),
    v.decided_at, v.decided_by
  from public.triage_visas v
  where v.annule_at is null
    and v.decided_at >= coalesce(p_jour, (now() at time zone 'Europe/Zurich')::date)::timestamp at time zone 'Europe/Zurich'
    and v.decided_at < (coalesce(p_jour, (now() at time zone 'Europe/Zurich')::date) + 1)::timestamp at time zone 'Europe/Zurich'
  order by v.decided_at desc, v.id;
$function$;

do $$
begin
  assert (select pg_get_constraintdef(oid) from pg_constraint where conname = 'project_company_triage_origine_check')
    like '%recopie%', 'origine : recopie';
  -- 20261117560000 : le registre (tri_visas_du_jour) et « Annuler la liasse » (undo_liasse) sont retirés ; le retrait d'une
  -- décision défait toujours les visas d'avant. Le registre est lu ici par sa copie (pg_temp.visas_du_jour).
  assert to_regprocedure('public.tri_visas_du_jour(date, uuid)') is null and to_regprocedure('public.undo_liasse(uuid)') is null,
    'registre et « Annuler la liasse » retirés';
  assert not has_function_privilege('authenticated', 'public.tri_entreprise_supprimee()', 'execute'), 'déclencheur : interne';
  assert exists (select 1 from pg_trigger where tgname = 'project_company_triage_entreprise_supprimee'), 'déclencheur posé';
end;
$$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a40000-0000-4000-8000-00000000d001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-retrait@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5a40000-0000-4000-8000-00000000d001';
insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000081a0', '[Essai] Retrait A', '{9981}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000081b0', '[Essai] Retrait B', '{9981}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000081c0', '[Essai] Retrait C', '{9981}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000081d0', '[Essai] Retrait Z, à supprimer', '{9981}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, architect, inquiry_end)
select x.id::uuid, 'vd_camac', '[Essai] ' || x.ref, 'enquete', 'VD', 'Vevey', '[Essai] ' || x.ref, null,
  (now() at time zone 'Europe/Zurich')::date + 20
from (values
  ('00000000-0000-4000-8000-000000008201', 'R1 visa, deux chantiers'),
  ('00000000-0000-4000-8000-000000008202', 'R2 visa, deux chantiers'),
  ('00000000-0000-4000-8000-000000008203', 'R3 visa, un seul chantier'),
  ('00000000-0000-4000-8000-000000008204', 'R4 écarté aujourd''hui pour tout le chantier'),
  ('00000000-0000-4000-8000-000000008205', 'R5 écarté par la v3.5, lettres mises de côté'),
  ('00000000-0000-4000-8000-000000008206', 'R6 gardé pour Z seule'),
  ('00000000-0000-4000-8000-000000008207', 'R7 sans décision, une lettre envoyée')
) as x(id, ref);
insert into public.project_analyses (project_id, summary, size, trades, model)
select p.id, '[Essai]', 'petit', '[{"cfc": "9981", "confidence": "haute"}]'::jsonb, '[Essai]'
from public.projects p where p.id::text like '00000000-0000-4000-8000-0000000082%';
-- R5 : deux lettres (A et B) que la v3.5 a mises de côté en écartant le chantier ; R7 : une lettre de A envoyée.
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, recipient_email) values
  ('00000000-0000-4000-8000-0000000083a5', '00000000-0000-4000-8000-000000008205', '00000000-0000-4000-8000-0000000081a0',
   'prise_de_contact', 'ignore', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}', 'essai@example.invalid'),
  ('00000000-0000-4000-8000-0000000083b5', '00000000-0000-4000-8000-000000008205', '00000000-0000-4000-8000-0000000081b0',
   'prise_de_contact', 'ignore', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}', 'essai@example.invalid'),
  ('00000000-0000-4000-8000-0000000083a7', '00000000-0000-4000-8000-000000008207', '00000000-0000-4000-8000-0000000081a0',
   'prise_de_contact', 'envoye', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}', 'essai@example.invalid');

-- L'ancien chemin, une heure plus tôt : deux visas « sans personne à joindre » (V1 : R1 et R2 ; V2 : R3 seul) ; l'écart de
-- R5 par la v3.5 avec la liste de ses lettres mises de côté. R4 : écarté pour tout le chantier, aujourd'hui (à l'heure de
-- la transaction). Le déclencheur de l'ancien chemin les recopie chacun en une ligne pour tout le chantier.
insert into public.triage_visas (id, regle, n, decided_at) values
  ('00000000-0000-4000-8000-0000000084f1', 'sans_contact', 2, now() - least(interval '1 hour', (now() - :debut_du_jour) / 2)),
  ('00000000-0000-4000-8000-0000000084f2', 'sans_contact', 1, now() - least(interval '1 hour', (now() - :debut_du_jour) / 2));
insert into public.project_triage (project_id, decision, company_ids, reason, snooze_until, decided_at, liasse, liasse_regle, undo)
select x.p::uuid, x.decision, '{}', x.reason, case when x.decision = 'plus_tard' then (now() at time zone 'Europe/Zurich')::date + 80 end,
  now() - least(x.avant, (now() - :debut_du_jour) / 2), x.liasse::uuid, case when x.liasse is not null then 'sans_contact' end, x.undo::jsonb
from (values
  ('00000000-0000-4000-8000-000000008201', 'plus_tard', null, interval '1 hour', '00000000-0000-4000-8000-0000000084f1', null),
  ('00000000-0000-4000-8000-000000008202', 'plus_tard', null, interval '1 hour', '00000000-0000-4000-8000-0000000084f1', null),
  ('00000000-0000-4000-8000-000000008203', 'plus_tard', null, interval '1 hour', '00000000-0000-4000-8000-0000000084f2', null),
  ('00000000-0000-4000-8000-000000008204', 'ecarter', 'trop_loin', interval '0', null, null),
  ('00000000-0000-4000-8000-000000008205', 'ecarter', 'carnet_plein', interval '1 hour', null,
   '{"projectId": "00000000-0000-4000-8000-000000008205", "previous": null, "drafts": [{"id": "00000000-0000-4000-8000-0000000083a5", "status": "brouillon"}, {"id": "00000000-0000-4000-8000-0000000083b5", "status": "pret"}]}')
) as x(p, decision, reason, avant, liasse, undo);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000d001","role":"authenticated"}', true) \g /dev/null

create function pg_temp.etape(p uuid, sel uuid[]) returns text language sql as $f$
  select coalesce(r.etape, r.hors_rail) from public.chantiers_rail(sel) r where r.project_id = p
$f$;
-- Ce que compte l'ancien registre (project_overview, visas_du_jour.restants) : le résumé encore à l'heure du visa.
create function pg_temp.restants_avant(v uuid) returns integer language sql as $f$
  select count(*)::int from public.project_triage t where t.liasse = v and t.decided_at = (select decided_at from public.triage_visas where id = v)
$f$;
create function pg_temp.visa(v uuid) returns table (restants integer, chantiers uuid[], concernes integer, nouveau_chemin boolean)
language sql as $f$
  select x.restants, x.chantiers, x.concernes, x.nouveau_chemin from pg_temp.visas_du_jour() x where x.liasse = v
$f$;

do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000081a0';
  b constant uuid := '00000000-0000-4000-8000-0000000081b0';
  c constant uuid := '00000000-0000-4000-8000-0000000081c0';
  v1 constant uuid := '00000000-0000-4000-8000-0000000084f1';
  v2 constant uuid := '00000000-0000-4000-8000-0000000084f2';
  r1 constant uuid := '00000000-0000-4000-8000-000000008201';
  r3 constant uuid := '00000000-0000-4000-8000-000000008203';
  r4 constant uuid := '00000000-0000-4000-8000-000000008204';
  r5 constant uuid := '00000000-0000-4000-8000-000000008205';
  j jsonb;
  g uuid;
  actives integer := (select count(*) from public.companies where is_active);
  x record;
begin
  -- M1 : avant le retrait, les deux comptes disent la même chose.
  assert pg_temp.restants_avant(v1) = 2 and (select restants from pg_temp.visa(v1)) = 2 and not (select nouveau_chemin from pg_temp.visa(v1)),
    'V1 : deux chantiers restants, ancien chemin';
  assert (select concernes from pg_temp.visa(v1)) is null and (select concernes from pg_temp.visas_du_jour(null, a) where liasse = v1) = 2,
    'V1 : avec A, les deux la concernent';

  -- A retire sa décision sur R1 : les autres entreprises gardent le visa sur R1 (copies), le résumé de R1 est effacé.
  j := public.tri_retirer_decision(r1, a);
  assert (j ->> 'recopiees')::int = actives - 1, format('R1 : %s', j);
  assert pg_temp.etape(r1, array[a]) = 'nouveau' and pg_temp.etape(r1, array[b]) = 'mis_de_cote', 'R1 : à trier pour A, de côté pour B';
  -- L'ancien compte baisse ; tri_visas_du_jour compte ce que « Annuler la liasse » défait : toujours deux chantiers.
  assert pg_temp.restants_avant(v1) = 1, 'ancien registre : un seul chantier (le défaut)';
  select * into x from pg_temp.visa(v1);
  assert x.restants = 2 and x.chantiers @> array[r1] and not x.nouveau_chemin, format('registre : deux chantiers, ancien chemin : %s', row_to_json(x));
  assert (select concernes from pg_temp.visas_du_jour(null, a) where liasse = v1) = 1
    and (select concernes from pg_temp.visas_du_jour(null, b) where liasse = v1) = 2, 'concernes : R1 ne concerne plus A';
  -- M3 : les copies ont leur origine et chacune son geste.
  assert (select count(*) = actives - 1 and count(distinct geste) = actives - 1 and bool_and(origine = 'recopie' and liasse = v1)
          from public.project_company_triage where project_id = r1), 'copies : origine recopie, un geste chacune, le visa gardé';

  -- Le dernier chantier d'un panneau : V2 n'a que R3. Après le retrait de A, l'ancien registre n'en voit plus aucun.
  perform public.tri_retirer_decision(r3, a);
  assert pg_temp.restants_avant(v2) = 0 and (select restants from pg_temp.visa(v2)) = 1, 'V2 : le panneau reste (un chantier sous le visa)';

  -- (« Annuler la liasse », undo_liasse, est retirée par 20261117560000 : ses essais sont partis avec elle.)

  -- M3 : R4, écarté aujourd'hui pour tout le chantier. Les copies ne comptent pas comme des décisions du jour, et
  -- « Annuler » sur la ligne de B ne touche qu'elle.
  j := public.tri_retirer_decision(r4, a);
  -- 20261117560000 (ménage élargi) : tri_gestes_du_jour est retirée ; sa règle, lue sur la source : un geste du jour est une
  -- ligne d'origine « entreprise », hors visa, décidée aujourd'hui (à Zurich).
  assert not exists (select 1 from public.project_company_triage l
                     where l.company_id in (b, c) and l.origine = 'entreprise' and l.liasse is null
                       and l.decided_at >= (now() at time zone 'Europe/Zurich')::date::timestamp at time zone 'Europe/Zurich'),
    'copies : pas des décisions du jour';
  g := (select geste from public.project_company_triage where project_id = r4 and company_id = b);
  j := public.tri_annuler_geste(g);
  assert (j ->> 'n')::int = 1, format('annuler la copie de B : %s', j);
  assert pg_temp.etape(r4, array[b]) = 'nouveau' and pg_temp.etape(r4, array[c]) = 'ecarte', 'annuler la copie de B : C reste écartée';

  -- M4 : R5, écarté par la v3.5 avec deux lettres mises de côté. Le retrait de A rend la lettre de A ; celle de B reste de
  -- côté, gardée dans la copie de B, et revient quand on l'annule.
  j := public.tri_retirer_decision(r5, a);
  assert (j ->> 'brouillons_rendus')::int = 1, format('R5 : %s', j);
  assert (select status from public.offer_drafts where id = '00000000-0000-4000-8000-0000000083a5') = 'brouillon', 'R5 : lettre de A rendue';
  assert (select status from public.offer_drafts where id = '00000000-0000-4000-8000-0000000083b5') = 'ignore', 'R5 : lettre de B encore de côté';
  assert (select brouillons @> '[{"id": "00000000-0000-4000-8000-0000000083b5", "status": "pret"}]'::jsonb
          from public.project_company_triage where project_id = r5 and company_id = b), 'R5 : la trace dans la copie de B';
  perform public.tri_annuler_geste((select geste from public.project_company_triage where project_id = r5 and company_id = b));
  assert (select status from public.offer_drafts where id = '00000000-0000-4000-8000-0000000083b5') = 'pret', 'R5 : lettre de B rendue';

  -- M6 : les messages pour tout le chantier.
  begin
    perform public.tri_retirer_decision('00000000-0000-4000-8000-000000008207', null);
    assert false, 'R7 : envoi';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if;
    assert pg_temp.message_de(sqlstate, sqlerrm) = 'Ce chantier a déjà une lettre envoyée, un message commun ou un devis : ses décisions restent.', pg_temp.message_de(sqlstate, sqlerrm);
  end;
  begin
    perform public.tri_retirer_decision('00000000-0000-4000-8000-000000008206', null);
    assert false, 'R6 : rien';
  exception when no_data_found or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> 'P0002' then raise; end if;
    assert pg_temp.message_de(sqlstate, sqlerrm) = 'rien à retirer : aucune décision sur ce chantier', pg_temp.message_de(sqlstate, sqlerrm);
  end;
end;
$$;

-- M7 : Z garde R6 seule ; puis Z est supprimée (comme entreprises/actions.ts) : le résumé ne dit plus « gardé ».
do $$
begin
  perform public.tri_decider('00000000-0000-4000-8000-000000008206', array['00000000-0000-4000-8000-0000000081d0'::uuid], 'garder');
  assert (select decision = 'garder' from public.project_triage where project_id = '00000000-0000-4000-8000-000000008206'), 'R6 : gardé pour Z';
end;
$$;
reset role;
delete from public.companies where id = '00000000-0000-4000-8000-0000000081d0';
do $$
begin
  assert not exists (select 1 from public.project_company_triage where company_id = '00000000-0000-4000-8000-0000000081d0'), 'Z : lignes parties';
  assert not exists (select 1 from public.project_triage where project_id = '00000000-0000-4000-8000-000000008206'),
    'Z supprimée : plus de résumé « gardé » (les autres n''ont rien décidé)';
end;
$$;

rollback;

\echo 'retrait_et_registre : tous les essais passent'

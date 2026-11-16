-- Essais de la migration 20261116130000 (la carte de l'entreprise dans la lettre : civilité, trace des reports, zone des
-- trous, trous reliés à la carte) sur la base locale, sans rien y laisser : transaction annulée. Une entreprise, un
-- chantier et une lettre « [Essai] » (code 9987).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/carte_dans_la_lettre.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000090a0', '[Essai] Carte', '{9987}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end) values
  ('00000000-0000-4000-8000-000000009001', 'vd_camac', '[Essai] carte', 'enquete', 'VD', 'Vevey', '[Essai] carte', (now() at time zone 'Europe/Zurich')::date + 20);
-- Une lettre : l'objet, le corps (avec des libellés qui peuvent désigner le chantier), la signature.
insert into public.offer_drafts (id, project_id, company_id, kind, status, content) values
  ('00000000-0000-4000-8000-00000009f001', '00000000-0000-4000-8000-000000009001', '00000000-0000-4000-8000-0000000090a0', 'prise_de_contact', 'brouillon',
   jsonb_build_object(
     'email_subject', '[Essai] Chantier [à compléter : adresse]',
     'email_body', E'Madame, Monsieur,\n\nLe chantier se situe [à compléter : adresse postale], à [à compléter : ville], NPA [à compléter : numéro postal]. '
       || E'Nous, [à compléter : raison sociale], pouvons être joints au [à compléter : téléphone de l''entreprise] ou à l''adresse [à compléter]. '
       || E'Envoyez les plans à l''adresse [à compléter]. Notre [à compléter : fonction du signataire] vous rappellera. Surface : [à compléter : surface du chantier].\n\n'
       || E'Avec nos meilleures salutations.\n\n[à compléter : nom du signataire]\n[à compléter : fonction]\n[à compléter : adresse postale]\n'
       || E'[à compléter : numéro postal et localité]\n[à compléter : ville]\n[à compléter : e-mail de l’entreprise]'));

do $$
declare
  v jsonb;
begin
  -- La civilité : monsieur, madame ou rien ; la trace des reports : un tableau, vide au départ.
  assert (select repris_de_la_carte = '[]'::jsonb and recipient_civilite is null from public.offer_drafts where id = '00000000-0000-4000-8000-00000009f001'),
    'au départ : rien de repris, pas de civilité';
  update public.offer_drafts set recipient_civilite = 'madame',
    repris_de_la_carte = '[{"champ": "telephone", "libelle": "téléphone", "valeur": "000 000 00 00", "le": "2026-11-16T10:00:00Z"}]'
  where id = '00000000-0000-4000-8000-00000009f001';
  begin
    update public.offer_drafts set recipient_civilite = 'Mme' where id = '00000000-0000-4000-8000-00000009f001';
    assert false, 'civilité inconnue';
  exception when check_violation then null;
  end;
  begin
    update public.offer_drafts set repris_de_la_carte = '{"champ": "telephone"}' where id = '00000000-0000-4000-8000-00000009f001';
    assert false, 'trace : un tableau';
  exception when check_violation then null;
  end;
  begin
    update public.offer_drafts set repris_de_la_carte = null where id = '00000000-0000-4000-8000-00000009f001';
    assert false, 'trace : jamais nulle';
  exception when not_null_violation then null;
  end;

  -- Chaque trou : sa zone et le champ de la carte, seulement quand le libellé est sans équivoque ; dans le corps,
  -- « adresse postale », « ville », « numéro postal », « fonction » restent sans champ (ils peuvent désigner le chantier) ;
  -- « l'adresse » sans libellé : rien (20261116190000, règle fermée : seules les tournures de la liste relient).
  select jsonb_agg(jsonb_build_array(coalesce(h.libelle, '∅'), h.zone, h.champ_fiche) order by h.ordre) into v
  from public.draft_holes('00000000-0000-4000-8000-00000009f001') h;
  assert v = '[["adresse", "objet", null],
               ["adresse postale", "corps", null], ["ville", "corps", null], ["numéro postal", "corps", null],
               ["raison sociale", "corps", "raison_sociale"], ["téléphone de l''entreprise", "corps", "telephone"], ["∅", "corps", null],
               ["∅", "corps", null], ["fonction du signataire", "corps", "fonction"], ["surface du chantier", "corps", null],
               ["nom du signataire", "signature", "signataire"], ["fonction", "signature", "fonction"], ["adresse postale", "signature", "adresse"],
               ["numéro postal et localité", "signature", "npa_localite"], ["ville", "signature", "localite"],
               ["e-mail de l’entreprise", "signature", "email"]]'::jsonb, format('trous : %s', v);
  -- Le nombre de trous ne change pas : draft_readiness en compte autant que draft_holes.
  assert (select holes from public.draft_readiness((now() at time zone 'Europe/Zurich')::date, '00000000-0000-4000-8000-00000009f001'))
    = (select count(*) from public.draft_holes('00000000-0000-4000-8000-00000009f001')), 'autant de trous';
  -- Les anciens liens qui restent (20261116150000 : « Tél. » seul, dans le corps, ne dit pas que c'est l'entreprise :
  -- plus de lien ; 20261116180000 : « […], basée à » n'est pas en tête de phrase, plus de lien non plus ; le signataire
  -- et la signature restent ; la ligne « Objet : » d'une lettre sur une seule
  -- ligne est l'objet).
  assert (select array_agg(coalesce(champ_fiche, '-') order by ordre) from public.content_holes(
    '{"email_body": "Bonjour,\nTél. [à compléter : téléphone], basée à [à compléter]. [à compléter : signataire]\n\nCordialement,\n[à compléter]"}', 'prise_de_contact'))
    = array['-', '-', 'signataire', 'signature'], 'les anciens liens';
  assert (select array_agg(zone order by ordre) from public.content_holes(
    '{"cover_letter": "Objet : chantier [à compléter : adresse] Madame, Monsieur, Nous [à compléter : x]. Salutations. [à compléter : nom du signataire]"}', 'prise_de_contact', 'courrier'))
    = array['objet', 'corps', 'signature'], 'zones d''une lettre sur une seule ligne';
end;
$$;

rollback;

\echo 'carte_dans_la_lettre : tous les essais passent'

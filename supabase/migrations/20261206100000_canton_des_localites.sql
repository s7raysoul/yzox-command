-- Le canton des localités (20261206100000) : trois règles de qualité des données, tranchées par l'orchestrateur le
-- 4.12.2026, pour lire le canton d'une adresse dans le répertoire officiel des localités (20261205100000). Rien n'est
-- deviné : chaque règle lit ce que le répertoire écrit.
--
-- 1. Localité à cheval sur deux cantons : depuis 2023, le répertoire liste aussi une commune d'un autre canton qui ne touche
--    la localité que par un bout (1564 Domdidier : 99,889 % des adresses à FR, 0,111 % à VD). Quand un canton porte AU
--    MOINS 95 % des adresses de la localité (part_adresses), la localité prend ce canton ; en dessous (2108 Couvet : NE
--    94,5 %, VD 5,5 %), elle reste sans canton. Le canton trouvé reste de source « adresse » ; la fonction de diagnostic
--    dit que la localité est à cheval (a_cheval) et la part du canton retenu.
-- 2. Localité écrite avec une précision entre parenthèses dans le répertoire (« Chapelle (Glâne) », « Môtier (Vully) ») :
--    l'adresse qui dit « Chapelle » est comparée aussi sans la parenthèse, seulement quand cela ne laisse qu'une localité
--    possible pour ce numéro postal (sinon, sans canton).
-- 3. Adresse qui finit par « 1000 Lausanne 12 » (case postale) : la localité peut porter des chiffres après la première
--    lettre ; le répertoire nomme ces localités « Lausanne 12 ». Elle doit toujours commencer par une lettre.
--
-- public.canton_de_adresse_detail(p_adresse) (nouvelle) rend { canton, raison, npa, localite_lue, localite, a_cheval,
-- part } ; raison :
--   « sans_adresse », « sans_numero_postal » (rien de lisible à la fin de l'adresse), « numero_inconnu » (absent du
--   répertoire : cases postales d'entreprise, étranger) — canton nul ;
--   « numero_un_canton » : le numéro postal n'est que dans un canton ;
--   « localite_un_canton » : le numéro est dans plusieurs cantons, la localité dans un seul ;
--   « localite_majoritaire » : la localité est à cheval, un canton a au moins 95 % de ses adresses (a_cheval vrai) ;
--   « localite_partagee » : la localité est à cheval, aucun canton n'a 95 % (a_cheval vrai, canton nul) ;
--   « localite_inconnue » : le numéro est dans plusieurs cantons, la localité n'y est pas (ou plusieurs localités sans
--     parenthèse) — canton nul.
-- localite : le nom du répertoire retenu (avec sa parenthèse) ; part : la part des adresses du canton retenu (null sans
-- part connue).
-- public.canton_de_adresse(p_adresse) : même signature, rend désormais canton_de_adresse_detail(p_adresse) ->> 'canton'
-- (une seule règle, à un seul endroit). Le déclencheur des bureaux et architectes_canton_recalculer s'en servent sans
-- changer. Aucune signature de architectes_chercher, architecte_ajouter, cantons_suisses ne change.
--
-- Fin : public.architectes_canton_recalculer() ; un canton donné à la main ne bouge pas.
-- Compatible avec le code déjà en ligne (il n'appelle aucune de ces fonctions). Aucune fonction de note touchée.
-- Essais : supabase/tests/repertoire_des_localites.sql et architectes_canton.sql.
-- Défaire : docs/defaire/20261206100000_canton_des_localites.sql.

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

create function public.canton_de_adresse_detail(p_adresse text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_m text[];
  v_npa integer;
  v_lue text;
  v_cle text;
  v_cantons text[];
  v_locs text[];
  v_canton text;
  v_part numeric;
  v_nb integer;
  v_raison text;
  v_a_cheval boolean := false;
begin
  if p_adresse is null or btrim(p_adresse) = '' then
    return jsonb_build_object('canton', null, 'raison', 'sans_adresse', 'a_cheval', false);
  end if;
  -- « …, 1700 Fribourg », « CH-1700 Fribourg », « 1000 Lausanne 12 » : le numéro postal, puis la localité (une lettre
  -- d'abord, puis tout jusqu'à la fin, sans virgule).
  v_m := regexp_match(p_adresse, '(?:^|[\s,])(?:CH-?)?([1-9][0-9]{3})\s+([^,0-9\s][^,]*?)\s*$', 'i');
  if v_m is null then
    return jsonb_build_object('canton', null, 'raison', 'sans_numero_postal', 'a_cheval', false);
  end if;
  v_npa := v_m[1]::integer;
  v_lue := btrim(v_m[2]);
  v_cle := public.cle_texte(v_lue);

  select array_agg(distinct n.canton) into v_cantons from public.npa_localites n where n.npa = v_npa;
  if v_cantons is null then
    return jsonb_build_object('canton', null, 'raison', 'numero_inconnu', 'npa', v_npa, 'localite_lue', v_lue, 'a_cheval', false);
  end if;
  if cardinality(v_cantons) = 1 then
    return jsonb_build_object('canton', v_cantons[1], 'raison', 'numero_un_canton', 'npa', v_npa, 'localite_lue', v_lue,
                              'a_cheval', false);
  end if;

  -- Le numéro est dans plusieurs cantons : la localité tranche. Le nom tel quel d'abord…
  select array_agg(distinct n.localite) into v_locs from public.npa_localites n where n.npa = v_npa and n.localite_cle = v_cle;
  -- … sinon sans la précision entre parenthèses du répertoire, s'il ne reste qu'une localité possible.
  if v_locs is null then
    select array_agg(distinct n.localite) into v_locs
    from public.npa_localites n
    where n.npa = v_npa and n.localite ~ '\)\s*$'
      and public.cle_texte(regexp_replace(n.localite, '\s*\([^()]*\)\s*$', '')) = v_cle;
    if cardinality(v_locs) is distinct from 1 then
      return jsonb_build_object('canton', null, 'raison', 'localite_inconnue', 'npa', v_npa, 'localite_lue', v_lue, 'a_cheval', false);
    end if;
  end if;

  select count(distinct n.canton) into v_nb from public.npa_localites n where n.npa = v_npa and n.localite = any (v_locs);
  if v_nb = 1 then
    select n.canton into v_canton from public.npa_localites n where n.npa = v_npa and n.localite = any (v_locs) limit 1;
    v_raison := 'localite_un_canton';
  else
    v_a_cheval := true;
    select x.canton, x.part into v_canton, v_part
    from (select n.canton, sum(n.part_adresses) as part
          from public.npa_localites n where n.npa = v_npa and n.localite = any (v_locs)
          group by n.canton) x
    order by x.part desc nulls last, x.canton
    limit 1;
    if v_part >= 95 then
      v_raison := 'localite_majoritaire';
    else
      v_canton := null;
      v_raison := 'localite_partagee';
    end if;
  end if;
  return jsonb_build_object('canton', v_canton, 'raison', v_raison, 'npa', v_npa, 'localite_lue', v_lue,
                            'localite', (select string_agg(l, ' / ' order by l) from unnest(v_locs) l),
                            'a_cheval', v_a_cheval, 'part', v_part);
end;
$$;

comment on function public.canton_de_adresse_detail(text) is
  'Le canton d''une adresse suisse et pourquoi (raison, localité à cheval, part du canton retenu), lu dans npa_localites ; seuil de 95 % des adresses pour une localité à cheval (20261206100000).';

revoke all on function public.canton_de_adresse_detail(text) from public, anon, authenticated, service_role;
grant execute on function public.canton_de_adresse_detail(text) to authenticated, service_role;

create or replace function public.canton_de_adresse(p_adresse text)
returns text
language sql
stable
set search_path = ''
as $$
  select public.canton_de_adresse_detail(p_adresse) ->> 'canton';
$$;

comment on function public.canton_de_adresse(text) is
  'Le canton d''une adresse suisse, ou null : canton_de_adresse_detail(p_adresse) ->> ''canton'' (20261206100000).';

select public.architectes_canton_recalculer();

notify pgrst, 'reload schema';

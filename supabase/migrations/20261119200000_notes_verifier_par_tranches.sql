-- Le contrôle du matin des notes, par tranches (20261119200000). En production, public.notes_verifier() compare toute la
-- table notes_des_paires au calcul en une lecture : 14,6 s pour 13 615 paires au repos, au-delà des 8 s du serveur (la clé
-- de service passe par l'API, coupée comme l'équipe). Le contrôle n'y passe jamais, et la réparation qu'il lance non plus.
--
-- public.notes_verifier_tranche(p_tranche, p_tranches) fait le même contrôle sur une part des avis seulement : la tâche du
-- matin l'appelle tranche après tranche (0, 1, …, p_tranches - 1), chaque appel restant court.
--   - Le découpage : par l'identifiant de l'avis (project_id), en p_tranches intervalles contigus de même largeur sur ses
--     32 premiers bits (les identifiants sont tirés au hasard : les tranches ont à peu près le même nombre d'avis). Les
--     bornes vont de 00000000-… (le plus petit identifiant) à l'infini pour la dernière : chaque avis, et chaque paire de
--     la table (y compris une paire en trop, dont l'entreprise n'est plus active), est dans une tranche et une seule. Le
--     découpage ne dépend que de l'identifiant : un avis ne change jamais de tranche.
--   - Le filtre est posé des deux côtés, la table et le calcul, avant leur rapprochement (posé au-dessus d'un full join, il
--     ne descendrait pas dans le calcul) : dans le calcul, il devient une lecture des seuls avis de la tranche par la clé
--     primaire de projects, et le coût d'une tranche suit sa taille.
--   - Mêmes colonnes comparées que notes_verifier(), en une requête (un seul instantané, aucun verrou).
--   - S'il y a des écarts, seuls les avis en écart de la tranche sont recalculés (notes_recalculer(<ces avis>, null),
--     avec son verrou : il attend son tour, il ne fait échouer personne), jamais tout ; une paire dont l'avis n'existe plus
--     (impossible tant que la clé étrangère en cascade tient) est retirée.
--   - Rend {"ecarts": n, "repare": bool, "paires": n}, la forme de notes_verifier(), pour la tranche ; « paires » : les
--     lignes de la table dans la tranche après la réparation.
--   - Droits de notes_verifier() : du propriétaire, search_path vide, la clé de service seulement (ni l'équipe ni anon).
--     Paramètres invalides : erreur 22023.
--
-- public.notes_verifier() ne change pas (même signature, mêmes droits, même réponse) : le code en ligne l'appelle encore.
-- Aucune table, aucune donnée, aucune fonction de note touchée : pas de recalcul. Défaire :
-- docs/defaire/20261119200000_notes_verifier_par_tranches.sql.

create function public.notes_verifier_tranche(p_tranche integer, p_tranches integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
-- Un plan sur mesure à chaque appel : les bornes de la tranche sont des constantes, la dernière tranche n'a pas de borne
-- haute, et le filtre descend dans le calcul (un plan générique, après cinq appels dans une session, pourrait l'oublier).
set plan_cache_mode = force_custom_plan
as $$
declare
  v_bas uuid;
  v_haut uuid;
  v_en_trop bigint;
  v_en_moins bigint;
  v_differentes bigint;
  v_ecarts bigint;
  v_avis uuid[];
  v_paires bigint;
begin
  if p_tranches is null or p_tranches < 1 then
    raise exception 'notes_verifier_tranche : au moins une tranche (p_tranches = %)', p_tranches using errcode = '22023';
  end if;
  if p_tranche is null or p_tranche < 0 or p_tranche >= p_tranches then
    raise exception 'notes_verifier_tranche : la tranche va de 0 à % (p_tranche = %)', p_tranches - 1, p_tranche
      using errcode = '22023';
  end if;
  -- Les bornes : le début de la tranche k est floor(k × 2^32 / n) sur les 32 premiers bits, le reste à zéro ; la borne
  -- haute est le début de la suivante (exclue), aucune pour la dernière. n < 2^31 : les débuts croissent strictement.
  v_bas := (lpad(to_hex(floor(p_tranche::numeric * 4294967296 / p_tranches)::bigint), 8, '0') || '-0000-0000-0000-000000000000')::uuid;
  if p_tranche < p_tranches - 1 then
    v_haut := (lpad(to_hex(floor((p_tranche + 1)::numeric * 4294967296 / p_tranches)::bigint), 8, '0') || '-0000-0000-0000-000000000000')::uuid;
  end if;

  -- Une seule requête, un seul instantané : la table et le calcul de la tranche, chacun filtré avant le rapprochement.
  select count(*) filter (where c.project_id is null),
         count(*) filter (where t.project_id is null),
         count(*) filter (where t.project_id is not null and c.project_id is not null
           and (t.note, t.motif, t.raison, t.code, t.confiance, t.departage, t.hors_zone, t.hors_choix, t.mention)
               is distinct from (c.note, c.motif, c.raison, c.code, c.confiance, c.departage, c.hors_zone, c.hors_choix, c.mention)),
         array_agg(distinct coalesce(t.project_id, c.project_id)) filter (where c.project_id is null or t.project_id is null
           or (t.note, t.motif, t.raison, t.code, t.confiance, t.departage, t.hors_zone, t.hors_choix, t.mention)
               is distinct from (c.note, c.motif, c.raison, c.code, c.confiance, c.departage, c.hors_zone, c.hors_choix, c.mention))
  into v_en_trop, v_en_moins, v_differentes, v_avis
  from (select n.* from public.notes_des_paires n
        where n.project_id >= v_bas and (v_haut is null or n.project_id < v_haut)) t
  full join (select n.* from public.notes_par_entreprise_calcul n
             where n.project_id >= v_bas and (v_haut is null or n.project_id < v_haut)) c
    on c.project_id = t.project_id and c.company_id = t.company_id;
  v_ecarts := v_en_trop + v_en_moins + v_differentes;
  if v_ecarts > 0 then
    raise warning 'notes_verifier_tranche % sur % : % écarts entre notes_des_paires et le calcul (% en trop, % en moins, % différentes) : % avis recalculés',
      p_tranche, p_tranches, v_ecarts, v_en_trop, v_en_moins, v_differentes, cardinality(v_avis);
    -- Une paire dont l'avis n'existe plus (impossible tant que la clé étrangère en cascade est active, mais notes_recalculer
    -- ne la retirerait pas : elle ne retire que les paires d'une entreprise inactive) : retirée ici.
    delete from public.notes_des_paires n
    where n.project_id = any (v_avis) and not exists (select 1 from public.projects p where p.id = n.project_id);
    perform public.notes_recalculer(v_avis, null);
  end if;
  select count(*) into v_paires from public.notes_des_paires n
  where n.project_id >= v_bas and (v_haut is null or n.project_id < v_haut);
  return jsonb_build_object('ecarts', v_ecarts, 'repare', v_ecarts > 0, 'paires', v_paires);
end;
$$;
comment on function public.notes_verifier_tranche(integer, integer) is
  'Le contrôle du matin par tranches (20261119200000) : pour les avis de la tranche p_tranche (de 0 à p_tranches - 1, découpage par project_id), compte les écarts entre notes_des_paires et notes_par_entreprise_calcul et, s''il y en a, recalcule ces avis seulement. Rend {"ecarts", "repare", "paires"} pour la tranche. La clé de service seulement.';
revoke all on function public.notes_verifier_tranche(integer, integer) from public, anon, authenticated;
grant execute on function public.notes_verifier_tranche(integer, integer) to service_role;

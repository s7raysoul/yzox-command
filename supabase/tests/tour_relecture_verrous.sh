#!/bin/sh
# Essai à deux sessions de tri_annuler_gestes (migration 20261117500000 appliquée) : « Annuler » de l'écart groupé pendant qu'un
# de ses gestes est défait ailleurs (Autres listes › Écartés). Deux entreprises « [Essai] » V1 et V2 (tout est à trier pour
# elles), l'écart groupé fait pour les deux : un geste chacune.
#   1. La session A défait le geste de V1 (tri_annuler_geste) sans finir ; la session B annule l'écart groupé (les deux
#      gestes). B attend A ; A valide ; B défait V2 et compte V1 comme déjà défait (gestes_annules 1, gestes_deja 1).
#   2. Dans l'autre sens : B annule l'écart groupé sans finir ; A défait le geste de V1. A attend B ; B valide ; A est refusée
#      (P0002, « rien à annuler » : déjà défait).
# Ni l'un ni l'autre ne doit finir en interblocage. Les lignes d'essai sont retirées à la fin.
#
#   sh supabase/tests/tour_relecture_verrous.sh            copie jetable de la base locale, créée puis supprimée
#   sh supabase/tests/tour_relecture_verrous.sh <base>     une copie jetable donnée du même serveur

# Jamais sur la base partagée (postgres) : ces essais valident des lignes « [Essai] » le temps de l'essai, ce qui fausse les
# relevés et les tests des autres pendant qu'elles existent. Sans argument, une copie jetable est faite (et supprimée).
if [ "$1" = postgres ]; then
  echo "refusé : jamais sur la base partagée (postgres) ; lancez sans argument pour une copie jetable"
  exit 1
fi
CONTENEUR=supabase_db_yzox-command
if [ -n "$1" ]; then
  BASE="$1"
else
  BASE="essai_verrous_$$"
  echo "copie jetable : $BASE"
  docker exec "$CONTENEUR" sh -c "pg_dump -U supabase_admin -d postgres -Fc -f /tmp/$BASE.dump \
    && psql -U supabase_admin -d postgres -qAt -c 'create database $BASE' -c 'alter database $BASE owner to postgres' \
    && pg_restore -U supabase_admin -d $BASE /tmp/$BASE.dump > /dev/null 2>&1; rm -f /tmp/$BASE.dump" || exit 1
  SUPPRIMER=1
fi
PSQL="docker exec -i $CONTENEUR psql -U postgres -d $BASE -X -q -At"
U=e5c10000-0000-4000-8000-00000000d802
V1=00000000-0000-4000-8000-00000000d8c0
V2=00000000-0000-4000-8000-00000000d8d0
W=00000000-0000-4000-8000-0000000d80e1
EQUIPE="set local role authenticated; select set_config('request.jwt.claims', '{\"sub\":\"$U\",\"role\":\"authenticated\"}', true) \\g /dev/null"
DIR=$(mktemp -d)
fin() {
  $PSQL -c "delete from public.projects where id = '$W'" -c "delete from public.companies where id in ('$V1', '$V2')" -c "delete from auth.users where id = '$U'" > /dev/null 2>&1
  rm -rf "$DIR"
  if [ -n "$SUPPRIMER" ]; then docker exec "$CONTENEUR" psql -U supabase_admin -d postgres -qAt -c "drop database if exists $BASE" > /dev/null; fi
}
trap fin EXIT

$PSQL -v ON_ERROR_STOP=1 <<SQL || exit 1
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('$U', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-tour-relecture-verrous@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = '$U';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('$V1', '[Essai] Verrou relu 1', '[Essai] VR1', '{271}', '{VD}', true), ('$V2', '[Essai] Verrou relu 2', '[Essai] VR2', '{271}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, published_on, created_at)
values ('$W', 'vd_camac', '[Essai] verrou relu', 'enquete', 'VD', 'Nyon', '[Essai] verrou relu',
  (now() at time zone 'Europe/Zurich')::date + 1, (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days');
insert into public.project_analyses (project_id, summary, size, work_type, is_relevant_work, trades, model)
values ('$W', '[Essai]', 'petit', 'transformation', true, '[]', '[Essai]');
SQL

# L'écart groupé pour V1 et V2 (validé) ; ses deux gestes, celui de V1 d'abord.
ecart() { printf 'begin;\n%s\nselect public.tri_ecarter_mal_notes(array[%s::uuid, %s::uuid], 7, (t -> %s ->> %s)::integer, t -> %s ->> %s) from (select public.tour_du_jour(array[%s::uuid, %s::uuid], 7, 0) t) x \\g /dev/null\nselect string_agg(j.geste::text, %s order by j.company_id) from (select distinct on (company_id) geste, company_id from public.triage_ecarts_en_bloc where company_id in (%s, %s) order by company_id, decided_at desc) j;\ncommit;\n' \
  "$EQUIPE" "'$V1'" "'$V2'" "'mal_notes'" "'total'" "'mal_notes'" "'empreinte'" "'$V1'" "'$V2'" "' '" "'$V1'" "'$V2'" | $PSQL | grep -v '^$' | tail -1; }
attente() { echo "select '$1 attend : ' || exists (select 1 from pg_locks l join pg_stat_activity a on a.pid = l.pid
  where a.application_name = 'essai_$1' and not l.granted);"; }
ANNULE_GROUPE() { echo "select 'B annule : ' || (r ->> 'gestes_annules') || ' annulé(s), ' || (r ->> 'gestes_deja') || ' déjà' from (select public.tri_annuler_gestes(array['$1'::uuid, '$2'::uuid]) r) x;"; }
ANNULE_UN() { echo "do \$\$ begin perform public.tri_annuler_geste('$1'); raise notice 'A défait V1';
exception when sqlstate 'PGRST' then raise notice 'A refusée : %', sqlerrm::jsonb ->> 'code'; end \$\$;"; }

# 1. A défait le geste de V1 d'abord ; B annule l'écart groupé pendant ce temps.
set -- $(ecart); G1=$1; G2=$2
{ printf 'set application_name = %s;\nbegin;\n%s\n%s\nselect pg_sleep(2);\n%s\ncommit;\n' essai_a "$EQUIPE" "$(ANNULE_UN "$G1")" "$(attente b)"; } | $PSQL > "$DIR/a1" 2>&1 &
A=$!; sleep 1
{ printf 'set application_name = %s;\nbegin;\nset local lock_timeout = %s;\n%s\n%s\ncommit;\n' essai_b "'30s'" "$EQUIPE" "$(ANNULE_GROUPE "$G1" "$G2")"; } | $PSQL > "$DIR/b1" 2>&1 &
B=$!; wait $A; wait $B
echo "1. A défait V1, B annule le groupe :"; cat "$DIR/a1" "$DIR/b1" | grep -v '^$' | sed 's/^psql:[^N]*NOTICE: */NOTICE: /'

# 2. B annule l'écart groupé d'abord ; A défait le geste de V1 pendant ce temps.
set -- $(ecart); G1=$1; G2=$2
{ printf 'set application_name = %s;\nbegin;\n%s\n%s\nselect pg_sleep(2);\n%s\ncommit;\n' essai_b "$EQUIPE" "$(ANNULE_GROUPE "$G1" "$G2")" "$(attente a)"; } | $PSQL > "$DIR/b2" 2>&1 &
B=$!; sleep 1
{ printf 'set application_name = %s;\nbegin;\nset local lock_timeout = %s;\n%s\n%s\ncommit;\n' essai_a "'30s'" "$EQUIPE" "$(ANNULE_UN "$G1")"; } | $PSQL > "$DIR/a2" 2>&1 &
A=$!; wait $A; wait $B
echo "2. B annule le groupe, A défait V1 :"; cat "$DIR/b2" "$DIR/a2" | grep -v '^$' | sed 's/^psql:[^N]*NOTICE: */NOTICE: /'

cat "$DIR/a1" "$DIR/b1" > "$DIR/r1"; cat "$DIR/a2" "$DIR/b2" > "$DIR/r2"
if grep -q "b attend : true" "$DIR/r1" && grep -q "A défait V1" "$DIR/r1" && grep -q "B annule : 1 annulé(s), 1 déjà" "$DIR/r1" \
   && grep -q "a attend : true" "$DIR/r2" && grep -q "B annule : 2 annulé(s), 0 déjà" "$DIR/r2" && grep -q "A refusée : P0002" "$DIR/r2" \
   && ! grep -qi "deadlock\|ERROR" "$DIR/r1" "$DIR/r2"; then
  echo "tour_relecture_verrous : tout est passé"
else
  echo "tour_relecture_verrous : ÉCHEC"; exit 1
fi

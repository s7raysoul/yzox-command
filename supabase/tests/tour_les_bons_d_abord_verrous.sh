#!/bin/sh
# Essai à deux sessions de tri_ecarter_mal_notes (migration 20261117470000 appliquée) : « Oui, les écarter » de la carte
# groupée pendant qu'une décision est prise ailleurs sur un des chantiers de la carte. Une entreprise « [Essai] » V (tout est
# à trier pour elle) et un chantier W noté 1 qui ferme demain.
#   1. La session A garde W pour V (tri_decider) sans finir ; la session B écarte la carte lue avant (nombre et empreinte).
#      B attend A ; A valide ; B est refusée (YZ001, « La liste a changé : rechargez. ») : rien n'est écarté.
#   2. Dans l'autre sens : B écarte la carte relue sans finir ; A écarte W pour V. A attend B ; B annule ; A passe.
# Ni l'un ni l'autre ne doit finir en interblocage. Rien n'est laissé sur les chantiers réels : B ne valide jamais d'écart,
# et la décision de A ne porte que sur W ; les lignes d'essai sont retirées à la fin.
#
#   sh supabase/tests/tour_les_bons_d_abord_verrous.sh            copie jetable de la base locale, créée puis supprimée
#   sh supabase/tests/tour_les_bons_d_abord_verrous.sh <base>     une base donnée du même serveur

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
U=e5be0000-0000-4000-8000-00000000af02
V=00000000-0000-4000-8000-00000000afc0
W=00000000-0000-4000-8000-0000000af0e1
EQUIPE="set local role authenticated; select set_config('request.jwt.claims', '{\"sub\":\"$U\",\"role\":\"authenticated\"}', true) \\g /dev/null"
DIR=$(mktemp -d)
fin() {
  $PSQL -c "delete from public.projects where id = '$W'" -c "delete from public.companies where id = '$V'" -c "delete from auth.users where id = '$U'" > /dev/null 2>&1
  rm -rf "$DIR"
  if [ -n "$SUPPRIMER" ]; then docker exec "$CONTENEUR" psql -U supabase_admin -d postgres -qAt -c "drop database if exists $BASE" > /dev/null; fi
}
trap fin EXIT

$PSQL -v ON_ERROR_STOP=1 <<SQL || exit 1
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('$U', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-tour-bons-verrous@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = '$U';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values ('$V', '[Essai] Verrou tour', '[Essai] VT', '{271}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, published_on, created_at)
values ('$W', 'vd_camac', '[Essai] verrou tour', 'enquete', 'VD', 'Nyon', '[Essai] verrou tour',
  (now() at time zone 'Europe/Zurich')::date + 1, (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days');
insert into public.project_analyses (project_id, summary, size, work_type, is_relevant_work, trades, model)
values ('$W', '[Essai]', 'petit', 'transformation', true, '[]', '[Essai]');
SQL

attente() { echo "select '$1 attend : ' || exists (select 1 from pg_locks l join pg_stat_activity a on a.pid = l.pid
  where a.application_name = 'essai_$1' and not l.granted);"; }
# La carte lue (nombre, empreinte) dans un fichier, puis le geste avec elle.
carte() { printf 'begin;\n%s\nselect (j -> %s ->> %s) || %s || (j -> %s ->> %s) from (select public.tour_du_jour(array[%s::uuid], 7, 0) j) x;\nrollback;\n' \
  "$EQUIPE" "'mal_notes'" "'total'" "' '" "'mal_notes'" "'empreinte'" "'$V'" | $PSQL | grep -v '^$' | tail -1; }
ECARTE() { echo "do \$\$ declare r jsonb; begin
  r := public.tri_ecarter_mal_notes(array['$V'::uuid], 7, $1, '$2'); raise notice 'B écarte : %', r ->> 'n';
exception when sqlstate 'PGRST' then raise notice 'B refusée : %', sqlerrm;
end \$\$;"; }

# 1. A garde W d'abord ; B écarte la carte lue avant.
set -- $(carte); N=$1; E=$2
{ printf 'set application_name = %s;\nbegin;\n%s\nselect %s;\nselect pg_sleep(2);\n%s\ncommit;\n' essai_a "$EQUIPE" \
    "'A garde : ' || (public.tri_decider('$W', array['$V'::uuid], 'garder') ->> 'geste')" "$(attente b)"; } | $PSQL > "$DIR/a1" 2>&1 &
A=$!; sleep 1
{ printf 'set application_name = %s;\nbegin;\nset local lock_timeout = %s;\n%s\n%s\nrollback;\n' essai_b "'30s'" "$EQUIPE" "$(ECARTE "$N" "$E")"; } | $PSQL > "$DIR/b1" 2>&1 &
B=$!; wait $A; wait $B
echo "1. A garde, B écarte (carte de $N) :"; cat "$DIR/a1" "$DIR/b1" | grep -v '^$' | sed 's/^psql:[^N]*NOTICE: */NOTICE: /'
$PSQL -c "delete from public.project_company_triage where project_id = '$W'" -c "select public.tri_resumer('$W')" > /dev/null

# 2. B écarte la carte relue d'abord (puis annule) ; A écarte W pendant ce temps.
set -- $(carte); N=$1; E=$2
{ printf 'set application_name = %s;\nbegin;\n%s\n%s\nselect pg_sleep(2);\n%s\nrollback;\n' essai_b "$EQUIPE" "$(ECARTE "$N" "$E")" "$(attente a)"; } | $PSQL > "$DIR/b2" 2>&1 &
B=$!; sleep 1
{ printf 'set application_name = %s;\nbegin;\nset local lock_timeout = %s;\n%s\nselect %s;\nrollback;\n' essai_a "'30s'" "$EQUIPE" \
    "'A écarte : ' || (public.tri_decider('$W', array['$V'::uuid], 'ecarter', 'autre') ->> 'geste')"; } | $PSQL > "$DIR/a2" 2>&1 &
A=$!; wait $A; wait $B
echo "2. B écarte (carte de $N), A écarte W :"; cat "$DIR/b2" "$DIR/a2" | grep -v '^$' | sed 's/^psql:[^N]*NOTICE: */NOTICE: /'

cat "$DIR/a1" "$DIR/b1" > "$DIR/r1"; cat "$DIR/a2" "$DIR/b2" > "$DIR/r2"
if grep -q "b attend : true" "$DIR/r1" && grep -q "A garde : " "$DIR/r1" && grep -q "B refusée : .*La liste a changé : rechargez" "$DIR/r1" \
   && grep -q "a attend : true" "$DIR/r2" && grep -q "B écarte : $N" "$DIR/r2" && grep -q "A écarte : " "$DIR/r2" \
   && ! grep -qi "deadlock\|ERROR" "$DIR/r1" "$DIR/r2"; then
  echo "tour_les_bons_d_abord_verrous : tout est passé"
else
  echo "tour_les_bons_d_abord_verrous : ÉCHEC"; exit 1
fi

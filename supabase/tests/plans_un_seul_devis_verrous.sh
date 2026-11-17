#!/bin/sh
# Essai à deux sessions de l'index quotes_plans_folder_key (migration 20261117430000 appliquée) : deux appuis simultanés
# sur les mêmes plans. La session A pose le dossier X sur le devis 1 (sans finir) ; la session B pose X sur le devis 2.
# B attend A ; A valide ; B est refusée (23505, quotes_plans_folder_key) : une seule lecture part. Puis dans l'autre sens :
# A annule, B passe. Les lignes d'essai sont retirées à la fin.
#
#   sh supabase/tests/plans_un_seul_devis_verrous.sh            copie jetable de la base locale, créée puis supprimée
#   sh supabase/tests/plans_un_seul_devis_verrous.sh <base>     une base donnée du même serveur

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
E=00000000-0000-4000-8000-00000000abc0
Q1=00000000-0000-4000-8000-0000000ab0d1
Q2=00000000-0000-4000-8000-0000000ab0e1
X=plans/$E/00000000-0000-4000-8000-0000000ab006
SERVEUR="set local role service_role; select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true) \\g /dev/null"
DIR=$(mktemp -d)
fin() {
  $PSQL -c "delete from public.quotes where company_id = '$E'" -c "delete from public.companies where id = '$E'" > /dev/null 2>&1
  rm -rf "$DIR"
  if [ -n "$SUPPRIMER" ]; then docker exec "$CONTENEUR" psql -U supabase_admin -d postgres -qAt -c "drop database if exists $BASE" > /dev/null; fi
}
trap fin EXIT

$PSQL -v ON_ERROR_STOP=1 <<SQL || exit 1
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values ('$E', '[Essai] Verrou plans', '[Essai] VP', '{9979}', '{VD}', true);
insert into public.quotes (id, company_id, title, description, status, positions, total, version) values
  ('$Q1', '$E', '[Essai] 1', '[Essai]', 'done', '[]', 0, 1), ('$Q2', '$E', '[Essai] 2', '[Essai]', 'done', '[]', 0, 1);
SQL

ATTENTE="select 'B attend : ' || exists (select 1 from pg_locks l join pg_stat_activity a on a.pid = l.pid
         where a.application_name = 'essai_b' and l.locktype = 'transactionid' and not l.granted);"
B_POSE="do \$\$ declare c text; begin
  update public.quotes set status = 'processing', plans_folder = '$X' where id = '$Q2' and status = 'done';
  raise notice 'B passe';
exception when unique_violation then get stacked diagnostics c = constraint_name; raise notice 'B refusée : % %', sqlstate, c;
end \$\$;"

essai() { # $1 : commit ou rollback pour A
  { cat <<SQL
begin;
$SERVEUR
update public.quotes set status = 'processing', plans_folder = '$X' where id = '$Q1' and status = 'done';
select 'A pose X';
select pg_sleep(2);
$ATTENTE
$1;
SQL
  } | $PSQL > "$DIR/a" 2>&1 &
  A=$!
  sleep 1
  { cat <<SQL
set application_name = 'essai_b';
begin;
set local lock_timeout = '20s';
$SERVEUR
$B_POSE
rollback;
SQL
  } | $PSQL > "$DIR/b" 2>&1 &
  B=$!
  wait $A; wait $B
  cat "$DIR/a" "$DIR/b" | sed 's/^psql:[^N]*NOTICE: */NOTICE: /'
  $PSQL -c "update public.quotes set status = 'done', plans_folder = null where company_id = '$E'" > /dev/null
}

echo "1. A valide :"; essai commit > "$DIR/r1"; cat "$DIR/r1"
echo "2. A annule :"; essai rollback > "$DIR/r2"; cat "$DIR/r2"
if grep -q "B attend : true" "$DIR/r1" && grep -q "B refusée : 23505 quotes_plans_folder_key" "$DIR/r1" \
   && grep -q "B attend : true" "$DIR/r2" && grep -q "B passe" "$DIR/r2" && ! grep -qi "deadlock\|interblocage" "$DIR/r1" "$DIR/r2"; then
  echo "plans_un_seul_devis_verrous : tout est passé"
else
  echo "plans_un_seul_devis_verrous : ÉCHEC"; exit 1
fi

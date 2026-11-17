#!/bin/sh
# Essai à deux sessions du verrou de serie_choisir et chiffrage_reserver (migration 20261116260000 appliquée). Un chantier
# « [Essai] », une entreprise avec son offre, deux séries X et Y ; X est choisie.
#
#   1. Le choix ne glisse plus entre la vérification et la réservation : la session A choisit Y (sans finir), la session B
#      réserve le chiffrage de X. Avant la correction, B ne voyait pas le choix de A pas encore validé et réservait X :
#      une réservation sur une série qui n'est plus la choisie. Après, B attend le verrou de A, voit Y choisie et refuse
#      (faux, rien d'écrit).
#   2. Dans l'autre sens : A réserve X (sans finir), B choisit Y : B attend que A ait fini, puis passe.
# Ni l'un ni l'autre ne doit finir en interblocage. Les sessions du cas 2 annulent ; les lignes d'essai sont retirées à la fin.
#
#   sh supabase/tests/choix_serie_verrous.sh            copie jetable de la base locale, créée puis supprimée
#   sh supabase/tests/choix_serie_verrous.sh <base>     une base donnée du même serveur (jamais la base partagée par défaut)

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
P=00000000-0000-4000-8000-00000000fc01
E=00000000-0000-4000-8000-00000000fca0
X=00000000-0000-4000-8000-0000000fc0a1
Y=00000000-0000-4000-8000-0000000fc0b1
SERVEUR="set local role service_role; select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true) \\g /dev/null"
DIR=$(mktemp -d)
fin() {
  $PSQL -c "delete from public.projects where id = '$P'" -c "delete from public.companies where id = '$E'" > /dev/null 2>&1
  rm -rf "$DIR"
  if [ -n "$SUPPRIMER" ]; then docker exec "$CONTENEUR" psql -U supabase_admin -d postgres -qAt -c "drop database if exists $BASE" > /dev/null; fi
}
trap fin EXIT

$PSQL -v ON_ERROR_STOP=1 <<SQL || exit 1
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values ('$E', '[Essai] Verrou série', '[Essai] V', '{9995}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline)
values ('$P', 'simap', '[Essai] verrou série', 'appel_offres', 'VD', 'Nyon', '[Essai] verrou série', now() + interval '20 days');
insert into public.offer_drafts (project_id, company_id, kind, status, content) values ('$P', '$E', 'offre', 'brouillon', '{"cover_letter": "[Essai]"}');
insert into public.dossier_series (id, project_id, path, name, empreinte, taille, format, lisible, remplissable) values
  ('$X', '$P', 'dossier-series/$P/x/[Essai] X.xlsx', '[Essai] X.xlsx', repeat('a', 64), 1, 'xlsx', true, true),
  ('$Y', '$P', 'dossier-series/$P/y/[Essai] Y.xlsx', '[Essai] Y.xlsx', repeat('b', 64), 1, 'xlsx', true, true);
insert into public.dossier_series_choix (project_id, company_id, serie_id) values ('$P', '$E', '$X');
SQL

ATTENTE="select 'B attend : ' || exists (select 1 from pg_locks l join pg_stat_activity a on a.pid = l.pid
         where a.application_name = 'essai_b' and l.locktype = 'advisory' and l.classid = 7314 and not l.granted);"

# 1. A choisit Y et valide après coup ; B réserve X entre-temps.
{
  cat <<SQL
begin;
$SERVEUR
select 'A choisit : ' || (public.serie_choisir('$P', '$E', '$Y') ->> 'serie');
select pg_sleep(2);
$ATTENTE
commit;
SQL
} | $PSQL > "$DIR/a1" 2>&1 &
A=$!
sleep 1
{
  cat <<SQL
set application_name = 'essai_b';
begin;
set local lock_timeout = '20s';
$SERVEUR
select 'B réserve X : ' || public.chiffrage_reserver('$P', '$E', repeat('a', 64));
rollback;
SQL
} | $PSQL > "$DIR/b1" 2>&1 &
B=$!
wait $A; wait $B

# 2. A réserve X (le choix remis sur X) et annule après coup ; B choisit Y entre-temps.
$PSQL -c "update public.dossier_series_choix set serie_id = '$X' where project_id = '$P' and company_id = '$E'" > /dev/null
{
  cat <<SQL
begin;
$SERVEUR
select 'A réserve X : ' || public.chiffrage_reserver('$P', '$E', repeat('a', 64));
select pg_sleep(2);
$ATTENTE
rollback;
SQL
} | $PSQL > "$DIR/a2" 2>&1 &
A=$!
sleep 1
{
  cat <<SQL
set application_name = 'essai_b';
begin;
set local lock_timeout = '20s';
$SERVEUR
select 'B choisit : ' || (public.serie_choisir('$P', '$E', '$Y') ->> 'serie');
rollback;
SQL
} | $PSQL > "$DIR/b2" 2>&1 &
B=$!
wait $A; wait $B

for f in a1 b1 a2 b2; do echo "--- session $f"; cat "$DIR/$f"; done
if grep -qi "deadlock" "$DIR"/a1 "$DIR"/b1 "$DIR"/a2 "$DIR"/b2; then
  echo "choix_serie_verrous : ÉCHEC, interblocage"; exit 1
fi
if ! grep -q "B réserve X : false" "$DIR/b1"; then
  echo "choix_serie_verrous : ÉCHEC, un choix a glissé entre la vérification et la réservation (B a réservé X alors que Y est choisie)"; exit 1
fi
if ! grep -q "B attend : true" "$DIR/a1" || ! grep -q "B attend : true" "$DIR/a2"; then
  echo "choix_serie_verrous : ÉCHEC, la session B n'attendait pas le verrou de A : le croisement n'est pas exercé"; exit 1
fi
if grep -q "A choisit : $Y" "$DIR/a1" && grep -q "A réserve X : true" "$DIR/a2" && grep -q "B choisit : $Y" "$DIR/b2"; then
  echo "choix_serie_verrous : tous les essais passent"
else
  echo "choix_serie_verrous : ÉCHEC, une session n'a pas fini"; exit 1
fi

#!/bin/sh
# Essai à deux sessions des verrous du Tri (migration 20261115190000 appliquée) : un geste qui prend ses paquets dans
# l'ordre (session A, tri_verrouiller) et l'ancien chemin qui écrit plusieurs chantiers d'une instruction (session B,
# decide_liasse sur tout le groupe « sans personne à joindre ») ne doivent pas s'interbloquer. Rien ne reste : les deux
# sessions annulent leur transaction ; les chantiers sont les vrais avis du groupe.
#
#   A prend le paquet le plus bas du groupe, puis B part et attend ce paquet ; A vérifie que B attend bien (sinon l'essai
#   n'exerce pas le croisement : échec), puis demande le paquet le plus haut que B tient déjà (ou, si B n'en tient aucun,
#   le plus haut du groupe). Avant la correction, B prenait les paquets dans l'ordre des lignes et en tenait de plus hauts :
#   « deadlock detected ». Après, B prend tout dans l'ordre d'abord : il n'en tient aucun au-dessus du plus bas, A passe,
#   puis B.
#
#   sh supabase/tests/tout_montrer_verrous.sh            copie jetable de la base locale, créée puis supprimée
#   sh supabase/tests/tout_montrer_verrous.sh <base>     une base donnée du même serveur (jamais la base partagée par défaut)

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
DIR=$(mktemp -d)
fin() {
  rm -rf "$DIR"
  if [ -n "$SUPPRIMER" ]; then docker exec "$CONTENEUR" psql -U supabase_admin -d postgres -qAt -c "drop database if exists $BASE" > /dev/null; fi
}
trap fin EXIT

GROUPE=$($PSQL -c "select coalesce(string_agg(c.project_id::text, ',' order by c.project_id), '') from public.triage_classee c where c.liasse_regle = 'sans_contact'")
N=$(printf '%s' "$GROUPE" | tr ',' '\n' | grep -c .)
if [ "$N" -lt 10 ]; then
  echo "tout_montrer_verrous : ÉCHEC, groupe trop petit ($N chantiers), essai impossible"; exit 1
fi
BAS=$($PSQL -c "select x from unnest('{$GROUPE}'::uuid[]) x order by public.tri_paquet(x), x limit 1")

# Session A : le paquet le plus bas ; puis (B parti) vérifie que B l'attend, et demande le plus haut que B tient.
{
  cat <<SQL
begin;
select public.tri_verrouiller(array['$BAS'::uuid]);
select pg_sleep(2);
select exists (select 1 from pg_locks l join pg_stat_activity a on a.pid = l.pid
               where a.application_name = 'essai_b' and l.locktype = 'advisory' and l.classid = 7313 and not l.granted) as attend \gset
select 'B attend : ' || :'attend';
select coalesce(
  (select x from unnest('{$GROUPE}'::uuid[]) x
   where public.tri_paquet(x) = (select max(l.objid)::int from pg_locks l join pg_stat_activity a on a.pid = l.pid
                                  where a.application_name = 'essai_b' and l.locktype = 'advisory' and l.classid = 7313
                                    and l.granted and l.objsubid = 2)
   limit 1),
  (select x from unnest('{$GROUPE}'::uuid[]) x order by public.tri_paquet(x) desc, x limit 1)) as haut \gset
select 'A tient le plus bas, demande le paquet ' || public.tri_paquet(:'haut'::uuid);
select public.tri_verrouiller(array[:'haut'::uuid]);
select 'A : passé';
rollback;
SQL
} | $PSQL > "$DIR/a" 2>&1 &
A=$!
sleep 1
{
  cat <<SQL
set application_name = 'essai_b';
begin;
select (public.decide_liasse('sans_contact', '{$GROUPE}'::uuid[], (now() at time zone 'Europe/Zurich')::date) ->> 'n') || ' chantiers visés par B';
rollback;
SQL
} | $PSQL > "$DIR/b" 2>&1 &
B=$!
wait $A; wait $B
echo "--- session A"; cat "$DIR/a"; echo "--- session B"; cat "$DIR/b"
if grep -qi "deadlock" "$DIR/a" "$DIR/b"; then
  echo "tout_montrer_verrous : ÉCHEC, interblocage"; exit 1
fi
if ! grep -q "B attend : t" "$DIR/a"; then
  echo "tout_montrer_verrous : ÉCHEC, la session B n'attendait pas encore le paquet de A (partie trop tard) : le croisement n'est pas exercé"; exit 1
fi
if grep -q "A : passé" "$DIR/a" && grep -q "chantiers visés par B" "$DIR/b"; then
  echo "tout_montrer_verrous : tous les essais passent ($N chantiers)"
else
  echo "tout_montrer_verrous : ÉCHEC, une session n'a pas fini"; exit 1
fi

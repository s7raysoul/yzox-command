#!/bin/sh
# Essai à deux sessions de la migration 20261117460000 (appliquée) : un résultat noté pendant qu'une relance part.
#   1. La session A note « C'est signé » (outcome gagne) sans finir ; la session B réserve la relance (l'écriture de
#      sendFollowUp : « a_valider » → « envoye », « Envoi en cours »). B attend A ; A valide (la relance proposée est retirée) ;
#      B ne réserve rien (0 ligne : « la relance a changé entre-temps »). Rien ne part.
#   2. Dans l'autre sens : B réserve d'abord sans finir ; A note le résultat. A attend B ; B valide (la relance part) ; A
#      passe, la relance réservée reste (elle est partie).
# Ni l'un ni l'autre ne doit finir en interblocage. Les lignes d'essai sont retirées à la fin.
#
#   sh supabase/tests/resultat_et_relances_verrous.sh            copie jetable de la base locale, créée puis supprimée
#   sh supabase/tests/resultat_et_relances_verrous.sh <base>     une base donnée du même serveur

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
E=00000000-0000-4000-8000-00000000aed0
P=00000000-0000-4000-8000-00000000ae09
D=00000000-0000-4000-8000-0000000ae0e1
F=00000000-0000-4000-8000-0000000ae1e1
SERVEUR="set local role service_role; select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true) \\g /dev/null"
DIR=$(mktemp -d)
fin() {
  $PSQL -c "delete from public.projects where id = '$P'" -c "delete from public.companies where id = '$E'" > /dev/null 2>&1
  rm -rf "$DIR"
  if [ -n "$SUPPRIMER" ]; then docker exec "$CONTENEUR" psql -U supabase_admin -d postgres -qAt -c "drop database if exists $BASE" > /dev/null; fi
}
trap fin EXIT

preparer() { $PSQL -v ON_ERROR_STOP=1 <<SQL || exit 1
delete from public.projects where id = '$P';
delete from public.companies where id = '$E';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values ('$E', '[Essai] Verrou relances', '[Essai] VR', '{9976}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end)
values ('$P', 'vd_camac', '[Essai] verrou relances', 'enquete', 'VD', 'Nyon', '[Essai] verrou relances', (now() at time zone 'Europe/Zurich')::date + 10);
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, sent_at, recipient_email) values
  ('$D', '$P', '$E', 'prise_de_contact', 'envoye', '{"email_subject": "[Essai]", "email_body": "[Essai]"}', now() - interval '10 days', 'client@exemple.local');
insert into public.follow_ups (id, draft_id, reason, status, subject, body, recipient_email) values
  ('$F', '$D', 'sans_reponse', 'a_valider', '[Essai]', '[Essai]', 'client@exemple.local');
SQL
}
attente() { echo "select '$1 attend : ' || exists (select 1 from pg_locks l join pg_stat_activity a on a.pid = l.pid
  where a.application_name = 'essai_$1' and l.locktype = 'transactionid' and not l.granted);"; }
SIGNE="with x as (update public.offer_drafts set outcome = 'gagne', outcome_amount = 1000, outcome_updated_at = now() where id = '$D' returning 1)
  select 'A signe : ' || count(*) from x;"
RESERVE="with x as (update public.follow_ups set status = 'envoye', sent_at = now(), send_error = 'Envoi en cours' where id = '$F' and status = 'a_valider' returning 1)
  select 'B réserve : ' || count(*) from x;"
etat() { $PSQL -c "select 'fin : lettre ' || coalesce(d.outcome, 'sans résultat') || ', relance ' || coalesce((select f.status from public.follow_ups f where f.id = '$F'), 'retirée')
  from public.offer_drafts d where d.id = '$D'"; }

# 1. A note le résultat d'abord ; B réserve pendant ce temps.
preparer
{ printf 'set application_name = %s;\nbegin;\n%s\n%s\nselect pg_sleep(2);\n%s\ncommit;\n' essai_a "$SERVEUR" "$SIGNE" "$(attente b)"; } | $PSQL > "$DIR/a1" 2>&1 &
A=$!; sleep 1
{ printf 'set application_name = %s;\nbegin;\nset local lock_timeout = %s;\n%s\n%s\ncommit;\n' essai_b "'20s'" "$SERVEUR" "$RESERVE"; } | $PSQL > "$DIR/b1" 2>&1 &
B=$!; wait $A; wait $B
echo "1. A signe, B réserve :"; cat "$DIR/a1" "$DIR/b1" | grep -v '^$'; etat | tee "$DIR/e1"

# 2. B réserve d'abord ; A note le résultat pendant ce temps.
preparer
{ printf 'set application_name = %s;\nbegin;\n%s\n%s\nselect pg_sleep(2);\n%s\ncommit;\n' essai_b "$SERVEUR" "$RESERVE" "$(attente a)"; } | $PSQL > "$DIR/b2" 2>&1 &
B=$!; sleep 1
{ printf 'set application_name = %s;\nbegin;\nset local lock_timeout = %s;\n%s\n%s\ncommit;\n' essai_a "'20s'" "$SERVEUR" "$SIGNE"; } | $PSQL > "$DIR/a2" 2>&1 &
A=$!; wait $A; wait $B
echo "2. B réserve, A signe :"; cat "$DIR/b2" "$DIR/a2" | grep -v '^$'; etat | tee "$DIR/e2"

cat "$DIR/a1" "$DIR/b1" > "$DIR/r1"; cat "$DIR/a2" "$DIR/b2" > "$DIR/r2"
if grep -q "b attend : true" "$DIR/r1" && grep -q "A signe : 1" "$DIR/r1" && grep -q "B réserve : 0" "$DIR/r1" \
   && grep -q "fin : lettre gagne, relance retirée" "$DIR/e1" \
   && grep -q "a attend : true" "$DIR/r2" && grep -q "B réserve : 1" "$DIR/r2" && grep -q "A signe : 1" "$DIR/r2" \
   && grep -q "fin : lettre gagne, relance envoye" "$DIR/e2" && ! grep -qi "deadlock\|ERROR" "$DIR/r1" "$DIR/r2"; then
  echo "resultat_et_relances_verrous : tout est passé"
else
  echo "resultat_et_relances_verrous : ÉCHEC"; exit 1
fi

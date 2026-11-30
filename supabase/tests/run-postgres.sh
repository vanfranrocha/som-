#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
name="some-financas-test-$$"
docker run --rm --pull=never -d --name "$name" -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine >/dev/null
trap 'docker stop "$name" >/dev/null' EXIT
for attempt in {1..30}; do
  if docker exec "$name" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done
for file in supabase/tests/auth-shim.sql supabase/migrations/*.sql supabase/tests/rls.sql; do
  docker exec -i "$name" psql -X -v ON_ERROR_STOP=1 -U postgres < "$file"
done

docker exec -i "$name" psql -X -q -v ON_ERROR_STOP=1 -U postgres < supabase/tests/concurrency-setup.sql
docker exec -i "$name" psql -X -q -v ON_ERROR_STOP=1 -U postgres \
  -v identity=b0000000-0000-4000-8000-000000000001 -v delay=1 < supabase/tests/concurrency-post.sql &
first=$!
docker exec -i "$name" psql -X -q -v ON_ERROR_STOP=1 -U postgres \
  -v identity=b0000000-0000-4000-8000-000000000002 -v delay=0 < supabase/tests/concurrency-post.sql &
second=$!
wait "$first"
wait "$second"
docker exec -i "$name" psql -X -q -v ON_ERROR_STOP=1 -U postgres < supabase/tests/concurrency-assert.sql

xlsx_batch=$(node supabase/tests/xlsx-payload.mjs)
docker exec -i "$name" psql -X -q -v ON_ERROR_STOP=1 -U postgres -v "xlsx_batch=$xlsx_batch" < supabase/tests/xlsx-import.sql

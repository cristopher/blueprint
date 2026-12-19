#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
project="destraba-upgrade-$$"
compose() { docker compose -p "$project" -f qa/compose.yaml "$@"; }
sql() { compose exec -T db psql -qAt -v ON_ERROR_STOP=1 -U qa -d qa; }
trap 'compose down' EXIT
compose up -d --wait db
compose build api
sql < back/packages/database/prisma/migrations/0001_baseline/migration.sql
if [ "${FROM_MAIN:-0}" = 1 ]; then
  sql < back/packages/database/prisma/migrations/0002_main/migration.sql
fi
sql <<'SQL'
INSERT INTO "Tenant" (id,slug,name,"updatedAt") VALUES ('t','legacy','Constructora',now());
INSERT INTO "Tenant" (id,slug,name,"updatedAt") VALUES ('a','andes','Constructora Andes SpA',now());
INSERT INTO "User" (id,"tenantId",email,"passwordHash","fullName","tenantRole","updatedAt")
  VALUES ('s','a','admin@andes.cl','unused','Admin de prueba','TENANT_ADMIN',now());
INSERT INTO "User" (id,"tenantId",email,"passwordHash","fullName","tenantRole","updatedAt")
  VALUES ('u','t','admin@example.com','unused','Admin','TENANT_ADMIN',now());
INSERT INTO "Project" (id,"tenantId",code,name,"workingHoursJson","updatedAt")
  VALUES ('p','t','CORD-01','Obra','{}',now());
INSERT INTO "UserProjectRole" (id,"tenantId","userId","projectId",role) VALUES ('r','t','u','p','SITE_ADMIN');
INSERT INTO "BudgetAccount" (id,"tenantId","projectId",code,"accountType","budgetClp","updatedAt")
  VALUES ('b','t','p','01','MATERIALES',12345,now());
SQL
if [ "${FROM_MAIN:-0}" = 1 ]; then
  sql <<'SQL'
INSERT INTO "PlanVersion" (id,"tenantId","projectId","versionNumber",label,"calendarJson","siteFixedDailyClp")
 VALUES ('legacy','t','p',1,'Primera versión','{}',1234);
INSERT INTO "GanttTask" (id,"tenantId","projectId","planVersionId","wbsCode",name,"durationDays","predecessorsJson","plannedStart","updatedAt")
 VALUES ('task','t','p','legacy','A','Fundaciones',3,'[]','2026-04-03',now());
INSERT INTO "PlanningConstraint" (id,"tenantId","projectId","wbsCode","taskName",cause,"sourceRef","sourceText","updatedAt")
 VALUES ('delay','t','p','A','Fundaciones','Demora','test','Test',now());
INSERT INTO "PlanVersion" (id,"tenantId","projectId","versionNumber",label,"calendarJson","siteFixedDailyClp",kind,"createdAt")
 VALUES ('revision','t','p',2,'Revisión','{}',1234,'REVISION',now() + interval '1 day');
SQL
fi
for run in 1 2; do
  compose run --rm --no-deps -e AUTO_SEED_DEMO=false --entrypoint npm api run db:migrate
done
result=$(sql <<'SQL'
SELECT m.role, r.role, b."budgetClp", u."isDemo", p."demoKey" IS NULL
FROM "UserTenantRole" m JOIN "UserProjectRole" r USING ("tenantId","userId")
JOIN "User" u ON u.id=m."userId"
JOIN "Project" p ON p.id=r."projectId"
JOIN "BudgetAccount" b ON b."projectId"=p.id;
SQL
)
if [ "${FROM_MAIN:-0}" = 1 ]; then
  test "$(echo 'SELECT name FROM "GanttTask" WHERE "planVersionId"=$$legacy$$' | sql)" = Fundaciones
  test "$(echo 'SELECT "planVersion" FROM "PlanningConstraint" WHERE id=$$delay$$' | sql)" = 1
fi
test "$result" = 'TENANT_ADMIN|SITE_ADMIN|12345|f|t'
test "$(echo 'SELECT "isDemo" FROM "User" WHERE id=$$s$$' | sql)" = t
if startup=$(compose run --rm --no-deps -e NODE_ENV=production -e AUTO_SEED_DEMO=true --entrypoint node api -e "require('@destraba/database').demoEnabled()" 2>&1); then
  echo 'Production accepted demo mode' >&2
  exit 1
fi
echo "$startup" | grep -q 'AUTO_SEED_DEMO requiere NODE_ENV=demo o test'
echo "D03 upgrade and startup checks passed"

BEGIN;

ALTER TABLE "PlanningDecision" ADD COLUMN "idempotencyKey" TEXT,
  ADD COLUMN "requestFingerprint" TEXT, ADD COLUMN "legacyFolio" TEXT;
-- Keep both receipts from historical races. Flag the duplicate for reconciliation
-- without altering recorded costs, tasks or signed audit entries.
WITH numbered AS (
  SELECT id, row_number() OVER (PARTITION BY "tenantId", "projectId", folio ORDER BY "createdAt", id) AS n
  FROM "PlanningDecision"
)
UPDATE "PlanningDecision" d SET "legacyFolio" = folio, folio = folio || '-legacy-' || d.id
  FROM numbered WHERE numbered.id = d.id AND numbered.n > 1;
CREATE UNIQUE INDEX "PlanningDecision_tenantId_projectId_folio_key"
  ON "PlanningDecision" ("tenantId", "projectId", folio);
CREATE UNIQUE INDEX "PlanningDecision_request_key"
  ON "PlanningDecision" ("tenantId", "projectId", "decidedByUserId", "idempotencyKey");

WITH starters AS (
  SELECT id, row_number() OVER (PARTITION BY "tenantId", "starterKey" ORDER BY "createdAt", id) AS n
  FROM "AutomationRule" WHERE "starterKey" IS NOT NULL
)
UPDATE "AutomationRule" r SET enabled = false, "starterKey" = NULL, "isStarter" = false
  FROM starters WHERE starters.id = r.id AND starters.n > 1;
CREATE UNIQUE INDEX "AutomationRule_tenantId_starterKey_key" ON "AutomationRule" ("tenantId", "starterKey");

ALTER TABLE "AutomationRun" ADD COLUMN "actorUserId" TEXT,
  ADD COLUMN "deferredEntityIds" JSONB, ADD COLUMN "nextRetryAt" TIMESTAMP(3);
CREATE INDEX "AutomationRun_status_nextRetryAt_idx" ON "AutomationRun" (status, "nextRetryAt");

ALTER TABLE "AgentMission" ADD COLUMN "actorUserId" TEXT, ADD COLUMN "targetUserId" TEXT,
  ADD COLUMN "targetRole" TEXT, ADD COLUMN simulated BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "AgentMission_status_nextRetryAt_idx" ON "AgentMission" (status, "nextRetryAt");
WITH jobs AS (
  SELECT id, row_number() OVER (PARTITION BY "tenantId", "ruleId", "entityId" ORDER BY "createdAt", id) AS n
  FROM "AgentMission" WHERE "ruleId" IS NOT NULL AND status IN ('IN_PROGRESS','WAITING_REPLY','PROCESSING')
)
UPDATE "AgentMission" m SET status = 'CANCELLED', "resolvedAt" = now(), "nextRetryAt" = NULL,
  "outcomeSummary" = 'Misión duplicada cancelada durante la migración'
  FROM jobs WHERE jobs.id = m.id AND jobs.n > 1;
CREATE UNIQUE INDEX "AgentMission_active_rule_entity_key"
  ON "AgentMission" ("tenantId","ruleId","entityId") WHERE status IN ('IN_PROGRESS','WAITING_REPLY','PROCESSING');
CREATE TABLE "AuditCounter" (id TEXT PRIMARY KEY, sequence INTEGER NOT NULL);
-- Start after both kinds of legacy receipts, which used separate counters.
WITH existing AS (
  SELECT CASE WHEN "projectId" IS NULL THEN 'tenant/' || "tenantId"
              ELSE 'project/' || "projectId" END AS scope, folio FROM "AuditLog"
  UNION ALL SELECT 'project/' || "projectId", folio FROM "PlanningDecision"
)
INSERT INTO "AuditCounter" (id, sequence)
  SELECT scope || '/' || split_part(folio, '-', 1), max(split_part(folio, '-', 2)::int)
  FROM existing WHERE folio ~ '^[A-Z_]+-[0-9]{1,9}$' GROUP BY 1;
COMMIT;

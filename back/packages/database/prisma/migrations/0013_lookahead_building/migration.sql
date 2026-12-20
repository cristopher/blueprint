-- Associate lookahead planning to a building (one plan per building).

CREATE UNIQUE INDEX "ProjectBuilding_tenantId_projectId_id_key" ON "ProjectBuilding"("tenantId", "projectId", "id");

ALTER TABLE "LookaheadState" ADD COLUMN "buildingId" TEXT;

-- Backfill existing project-scoped plans to the first building of the project.
UPDATE "LookaheadState" ls
SET "buildingId" = b.id
FROM (
  SELECT DISTINCT ON ("projectId") id, "projectId"
  FROM "ProjectBuilding"
  ORDER BY "projectId", "createdAt" ASC, "id" ASC
) b
WHERE b."projectId" = ls."projectId";

-- Plans without any building cannot be mapped; remove them.
DELETE FROM "LookaheadState" WHERE "buildingId" IS NULL;

ALTER TABLE "LookaheadState" ALTER COLUMN "buildingId" SET NOT NULL;

-- Keep payload JSON consistent with the new column.
UPDATE "LookaheadState" ls
SET "payload" = jsonb_set(
  jsonb_set(
    jsonb_set(ls."payload"::jsonb, '{buildingId}', to_jsonb(ls."buildingId")),
    '{buildingName}',
    to_jsonb(COALESCE(b.name, ''))
  ),
  '{buildingCode}',
  to_jsonb(COALESCE(b.code, ''))
)
FROM "ProjectBuilding" b
WHERE b.id = ls."buildingId";

ALTER TABLE "LookaheadState" DROP CONSTRAINT "LookaheadState_pkey";
ALTER TABLE "LookaheadState" ADD CONSTRAINT "LookaheadState_pkey" PRIMARY KEY ("tenantId", "projectId", "buildingId");

CREATE INDEX "LookaheadState_tenantId_projectId_idx" ON "LookaheadState"("tenantId", "projectId");

ALTER TABLE "LookaheadState" ADD CONSTRAINT "LookaheadState_tenantId_projectId_buildingId_fkey"
  FOREIGN KEY ("tenantId", "projectId", "buildingId") REFERENCES "ProjectBuilding"("tenantId", "projectId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

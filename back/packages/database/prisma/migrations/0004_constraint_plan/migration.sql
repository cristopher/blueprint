BEGIN;

-- The cited immutable plan plus slipDays determines an absolute start bound.
-- Weekly uploads share the sequence, but are never a scheduling reference.
CREATE UNIQUE INDEX "PlanVersion_tenantId_projectId_versionNumber_key"
  ON "PlanVersion" ("tenantId", "projectId", "versionNumber");
ALTER TABLE "PlanningConstraint" ADD COLUMN "planVersion" INTEGER;
UPDATE "PlanningConstraint" AS c
SET "planVersion" = (
  SELECT max(p."versionNumber") FROM "PlanVersion" AS p
  WHERE p."tenantId" = c."tenantId" AND p."projectId" = c."projectId"
    AND p.kind IN ('BASE', 'REVISION') AND p."createdAt" <= c."createdAt"
);
ALTER TABLE "PlanningConstraint" ADD CONSTRAINT "PlanningConstraint_tenantId_projectId_planVersion_fkey"
  FOREIGN KEY ("tenantId", "projectId", "planVersion")
  REFERENCES "PlanVersion" ("tenantId", "projectId", "versionNumber")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- All intake paths (weekly, messages, automations) cite the same plan.
-- A repeated report about the same task retains the original reference.
CREATE FUNCTION cite_published_plan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW."wbsCode" IS DISTINCT FROM OLD."wbsCode" THEN
    SELECT max(p."versionNumber") INTO NEW."planVersion" FROM "PlanVersion" p
      WHERE p."tenantId" = NEW."tenantId" AND p."projectId" = NEW."projectId"
        AND p.kind IN ('BASE', 'REVISION');
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER constraint_plan_reference BEFORE INSERT OR UPDATE OF "wbsCode"
  ON "PlanningConstraint" FOR EACH ROW EXECUTE FUNCTION cite_published_plan();
COMMIT;

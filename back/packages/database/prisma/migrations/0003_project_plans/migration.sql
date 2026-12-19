BEGIN;
-- DropForeignKey
ALTER TABLE "ProjectBuilding" DROP CONSTRAINT "ProjectBuilding_projectId_fkey";

-- DropForeignKey
ALTER TABLE "UserProjectRole" DROP CONSTRAINT "UserProjectRole_userId_fkey";

-- DropForeignKey
ALTER TABLE "UserProjectRole" DROP CONSTRAINT "UserProjectRole_projectId_fkey";

-- DropForeignKey
ALTER TABLE "BudgetAccount" DROP CONSTRAINT "BudgetAccount_projectId_fkey";

-- DropForeignKey
ALTER TABLE "ResourceItem" DROP CONSTRAINT "ResourceItem_projectId_fkey";

-- DropForeignKey
ALTER TABLE "InventoryStock" DROP CONSTRAINT "InventoryStock_projectId_fkey";

-- DropForeignKey
ALTER TABLE "InventoryStock" DROP CONSTRAINT "InventoryStock_resourceId_fkey";

-- DropForeignKey
ALTER TABLE "PurchaseOrder" DROP CONSTRAINT "PurchaseOrder_projectId_fkey";

-- DropForeignKey
ALTER TABLE "PurchaseOrder" DROP CONSTRAINT "PurchaseOrder_resourceId_fkey";

-- DropForeignKey
ALTER TABLE "SiteEvent" DROP CONSTRAINT "SiteEvent_projectId_fkey";

-- DropForeignKey
ALTER TABLE "AuditLog" DROP CONSTRAINT "AuditLog_projectId_fkey";

-- DropForeignKey
ALTER TABLE "ExternalContact" DROP CONSTRAINT "ExternalContact_projectId_fkey";

-- DropForeignKey
ALTER TABLE "QrPoint" DROP CONSTRAINT "QrPoint_projectId_fkey";

-- DropForeignKey
ALTER TABLE "PlanVersion" DROP CONSTRAINT "PlanVersion_projectId_fkey";

-- DropForeignKey
ALTER TABLE "GanttTask" DROP CONSTRAINT "GanttTask_projectId_fkey";

-- DropForeignKey
ALTER TABLE "GanttTask" DROP CONSTRAINT "GanttTask_planVersionId_fkey";

-- DropForeignKey
ALTER TABLE "PlanningConstraint" DROP CONSTRAINT "PlanningConstraint_projectId_fkey";

-- DropForeignKey
ALTER TABLE "PlanningDecision" DROP CONSTRAINT "PlanningDecision_projectId_fkey";

-- DropForeignKey
ALTER TABLE "PlanningDecision" DROP CONSTRAINT "PlanningDecision_constraintId_fkey";

-- DropForeignKey
ALTER TABLE "ActionItem" DROP CONSTRAINT "ActionItem_projectId_fkey";

-- DropForeignKey
ALTER TABLE "ActionItem" DROP CONSTRAINT "ActionItem_decisionId_fkey";

-- DropForeignKey
ALTER TABLE "NotificationRule" DROP CONSTRAINT "NotificationRule_userId_fkey";

-- DropForeignKey
ALTER TABLE "AutomationRule" DROP CONSTRAINT "AutomationRule_projectId_fkey";

-- DropForeignKey
ALTER TABLE "AutomationRun" DROP CONSTRAINT "AutomationRun_projectId_fkey";

-- DropForeignKey
ALTER TABLE "AutomationRun" DROP CONSTRAINT "AutomationRun_ruleId_fkey";

-- DropForeignKey
ALTER TABLE "AgentMission" DROP CONSTRAINT "AgentMission_projectId_fkey";

-- DropForeignKey
ALTER TABLE "AgentMission" DROP CONSTRAINT "AgentMission_ruleId_fkey";

-- DropForeignKey
ALTER TABLE "AgentMission" DROP CONSTRAINT "AgentMission_runId_fkey";

-- DropForeignKey
ALTER TABLE "AgentMission" DROP CONSTRAINT "AgentMission_contactId_fkey";

-- DropForeignKey
ALTER TABLE "MissionAttempt" DROP CONSTRAINT "MissionAttempt_missionId_fkey";

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "isDemo" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "demoKey" TEXT;

-- AlterTable
ALTER TABLE "PlanVersion" ADD COLUMN     "authorId" TEXT,
ADD COLUMN     "publicationTxn" BIGINT NOT NULL DEFAULT txid_current(),
ADD COLUMN     "startDate" TEXT,
ADD COLUMN     "ufRateJson" JSONB,
ADD COLUMN     "valuationDate" TEXT,
ALTER COLUMN "siteFixedDailyClp" SET DATA TYPE BIGINT;

-- AlterTable
ALTER TABLE "GanttTask" ADD COLUMN     "progressJson" JSONB;

-- CreateTable
CREATE TABLE "UserTenantRole" (
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "TenantRole" NOT NULL DEFAULT 'MEMBER',
    "rolesVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "UserTenantRole_pkey" PRIMARY KEY ("tenantId","userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_tenantId_id_key" ON "User"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Project_tenantId_id_key" ON "Project"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ResourceItem_tenantId_projectId_id_key" ON "ResourceItem"("tenantId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalContact_tenantId_id_key" ON "ExternalContact"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PlanVersion_tenantId_projectId_id_key" ON "PlanVersion"("tenantId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PlanningConstraint_tenantId_projectId_id_key" ON "PlanningConstraint"("tenantId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PlanningDecision_tenantId_projectId_id_key" ON "PlanningDecision"("tenantId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AutomationRule_tenantId_id_key" ON "AutomationRule"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AutomationRun_tenantId_id_key" ON "AutomationRun"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AgentMission_tenantId_id_key" ON "AgentMission"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "ProjectBuilding" ADD CONSTRAINT "ProjectBuilding_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserProjectRole" ADD CONSTRAINT "UserProjectRole_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserProjectRole" ADD CONSTRAINT "UserProjectRole_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetAccount" ADD CONSTRAINT "BudgetAccount_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceItem" ADD CONSTRAINT "ResourceItem_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryStock" ADD CONSTRAINT "InventoryStock_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryStock" ADD CONSTRAINT "InventoryStock_tenantId_projectId_resourceId_fkey" FOREIGN KEY ("tenantId", "projectId", "resourceId") REFERENCES "ResourceItem"("tenantId", "projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_tenantId_projectId_resourceId_fkey" FOREIGN KEY ("tenantId", "projectId", "resourceId") REFERENCES "ResourceItem"("tenantId", "projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteEvent" ADD CONSTRAINT "SiteEvent_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalContact" ADD CONSTRAINT "ExternalContact_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QrPoint" ADD CONSTRAINT "QrPoint_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanVersion" ADD CONSTRAINT "PlanVersion_tenantId_authorId_fkey" FOREIGN KEY ("tenantId", "authorId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanVersion" ADD CONSTRAINT "PlanVersion_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GanttTask" ADD CONSTRAINT "GanttTask_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GanttTask" ADD CONSTRAINT "GanttTask_tenantId_projectId_planVersionId_fkey" FOREIGN KEY ("tenantId", "projectId", "planVersionId") REFERENCES "PlanVersion"("tenantId", "projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanningConstraint" ADD CONSTRAINT "PlanningConstraint_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanningDecision" ADD CONSTRAINT "PlanningDecision_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanningDecision" ADD CONSTRAINT "PlanningDecision_tenantId_projectId_constraintId_fkey" FOREIGN KEY ("tenantId", "projectId", "constraintId") REFERENCES "PlanningConstraint"("tenantId", "projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionItem" ADD CONSTRAINT "ActionItem_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionItem" ADD CONSTRAINT "ActionItem_tenantId_projectId_decisionId_fkey" FOREIGN KEY ("tenantId", "projectId", "decisionId") REFERENCES "PlanningDecision"("tenantId", "projectId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationRule" ADD CONSTRAINT "NotificationRule_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutomationRule" ADD CONSTRAINT "AutomationRule_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutomationRun" ADD CONSTRAINT "AutomationRun_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutomationRun" ADD CONSTRAINT "AutomationRun_tenantId_ruleId_fkey" FOREIGN KEY ("tenantId", "ruleId") REFERENCES "AutomationRule"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentMission" ADD CONSTRAINT "AgentMission_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentMission" ADD CONSTRAINT "AgentMission_tenantId_ruleId_fkey" FOREIGN KEY ("tenantId", "ruleId") REFERENCES "AutomationRule"("tenantId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentMission" ADD CONSTRAINT "AgentMission_tenantId_runId_fkey" FOREIGN KEY ("tenantId", "runId") REFERENCES "AutomationRun"("tenantId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentMission" ADD CONSTRAINT "AgentMission_tenantId_contactId_fkey" FOREIGN KEY ("tenantId", "contactId") REFERENCES "ExternalContact"("tenantId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MissionAttempt" ADD CONSTRAINT "MissionAttempt_tenantId_missionId_fkey" FOREIGN KEY ("tenantId", "missionId") REFERENCES "AgentMission"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserTenantRole" ADD CONSTRAINT "UserTenantRole_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Preserve the existing role before retiring the old column. Existing demo
-- identities must not authenticate against a non-demo deployment after upgrade.
INSERT INTO "UserTenantRole" ("tenantId","userId","role")
SELECT "tenantId","id","tenantRole" FROM "User";
ALTER TABLE "User" DROP COLUMN "tenantRole";

UPDATE "User" u SET "isDemo"=true FROM "Tenant" t WHERE u."tenantId"=t.id AND
 ((t.slug='andes' AND u.email IN ('admin@andes.cl','jefe@andes.cl','bodega@andes.cl','prevencion@andes.cl'))
  OR (t.slug='litoral' AND u.email='admin@litoral.cl'));

UPDATE "Project" p SET "demoKey" = CASE p.code WHEN 'CORD-01' THEN 'norte' WHEN 'PON-02' THEN 'sur' END
WHERE p.code IN ('CORD-01','PON-02') AND EXISTS
 (SELECT 1 FROM "User" u WHERE u."tenantId"=p."tenantId" AND u."isDemo" AND u.email='admin@andes.cl');

UPDATE "Project" p SET "demoKey" = 'puerto'
WHERE p.code='PTO-01' AND EXISTS
 (SELECT 1 FROM "User" u WHERE u."tenantId"=p."tenantId" AND u."isDemo" AND u.email='admin@litoral.cl');

-- Snapshot previously seeded conversion rates only for the known examples.
UPDATE "PlanVersion" v SET "valuationDate" = u."rateDate",
  "ufRateJson" = jsonb_build_object('clpPerUf', u."valueClp"::text, 'source', u.source)
FROM "Project" p, "UfDailyRate" u WHERE v."projectId" = p.id AND p."demoKey"='norte'
  AND v.kind='BASE' AND u."rateDate"='2026-12-16';
ALTER TABLE "PlanVersion" ADD CHECK ("versionNumber" > 0 AND "siteFixedDailyClp" >= 0);
ALTER TABLE "GanttTask" ADD CHECK ("durationDays" >= 0);


-- Publications are append-only, including task and rate snapshots.
CREATE FUNCTION reject_plan_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Published plans are immutable';
END;
$$;
CREATE TRIGGER immutable_plan BEFORE UPDATE OR DELETE ON "PlanVersion" FOR EACH ROW EXECUTE FUNCTION reject_plan_mutation();
CREATE TRIGGER immutable_tasks BEFORE UPDATE OR DELETE ON "GanttTask" FOR EACH ROW EXECUTE FUNCTION reject_plan_mutation();

-- Children may only be inserted by the transaction publishing their parent.
-- Otherwise a later INSERT could silently change the baseline or add a rate.
CREATE FUNCTION check_publication_transaction() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "PlanVersion" v
    WHERE v."tenantId" = NEW."tenantId" AND v."projectId" = NEW."projectId"
      AND v.id = NEW."planVersionId" AND v."publicationTxn" = txid_current()
  ) THEN
    RAISE EXCEPTION 'Published plans are immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER seal_tasks BEFORE INSERT ON "GanttTask" FOR EACH ROW EXECUTE FUNCTION check_publication_transaction();
COMMIT;

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "entryHash" TEXT,
ADD COLUMN     "folio" TEXT,
ADD COLUMN     "prevHash" TEXT;

-- CreateTable
CREATE TABLE "ExternalContact" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT,
    "name" TEXT NOT NULL,
    "company" TEXT,
    "contactType" TEXT NOT NULL DEFAULT 'SUPPLIER',
    "specialty" TEXT,
    "roleLabel" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "preferredChannel" TEXT NOT NULL DEFAULT 'CALL',
    "slaMinutes" INTEGER NOT NULL DEFAULT 30,
    "erpSupplierMatch" TEXT,
    "agentNotes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExternalContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QrPoint" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "floor" TEXT,
    "sector" TEXT,
    "machineRef" TEXT,
    "tokenHash" TEXT NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QrPoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanVersion" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'BASE',
    "label" TEXT NOT NULL,
    "calendarJson" JSONB NOT NULL,
    "siteFixedDailyClp" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GanttTask" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "planVersionId" TEXT NOT NULL,
    "wbsCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "durationDays" INTEGER NOT NULL,
    "predecessorsJson" JSONB NOT NULL,
    "plannedStart" TEXT,
    "plannedEnd" TEXT,
    "actualEnd" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GanttTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UfDailyRate" (
    "id" TEXT NOT NULL,
    "rateDate" TEXT NOT NULL,
    "valueClp" DOUBLE PRECISION NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'SEED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UfDailyRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanningConstraint" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "wbsCode" TEXT NOT NULL,
    "taskName" TEXT NOT NULL,
    "cause" TEXT NOT NULL,
    "sourceRef" TEXT NOT NULL,
    "sourceText" TEXT NOT NULL,
    "slipDays" INTEGER NOT NULL DEFAULT 2,
    "materialName" TEXT,
    "requiredQty" DOUBLE PRECISION,
    "availableQty" DOUBLE PRECISION,
    "shortageQty" DOUBLE PRECISION,
    "unit" TEXT,
    "erpPoNumber" TEXT,
    "erpSummary" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlanningConstraint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanningDecision" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "constraintId" TEXT NOT NULL,
    "folio" TEXT NOT NULL,
    "wbsCode" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "costClp" TEXT NOT NULL,
    "recoverDays" INTEGER NOT NULL,
    "projectedBenefitClp" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "decidedByUserId" TEXT NOT NULL,
    "decidedByEmail" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanningDecision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActionItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "decisionId" TEXT,
    "title" TEXT NOT NULL,
    "ownerRole" TEXT NOT NULL,
    "dueDate" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ActionItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationRule" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AutomationRule" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "isStarter" BOOLEAN NOT NULL DEFAULT false,
    "starterKey" TEXT,
    "respectWorkingHours" BOOLEAN NOT NULL DEFAULT true,
    "triggerJson" JSONB NOT NULL,
    "conditionsJson" JSONB NOT NULL,
    "actionsJson" JSONB NOT NULL,
    "lastRunAt" TIMESTAMP(3),
    "runCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AutomationRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AutomationRun" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT,
    "ruleId" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'DRY_RUN',
    "triggerSource" TEXT NOT NULL DEFAULT 'MANUAL',
    "status" TEXT NOT NULL DEFAULT 'COMPLETED',
    "itemsEvaluated" INTEGER NOT NULL DEFAULT 0,
    "itemsMatched" INTEGER NOT NULL DEFAULT 0,
    "missionsCreated" INTEGER NOT NULL DEFAULT 0,
    "summary" TEXT NOT NULL,
    "traceJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AutomationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentMission" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT,
    "ruleId" TEXT,
    "runId" TEXT,
    "contactId" TEXT,
    "targetName" TEXT NOT NULL,
    "targetRoleOrType" TEXT NOT NULL,
    "targetPhone" TEXT,
    "targetEmail" TEXT,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "entityTitle" TEXT NOT NULL,
    "objectivePrompt" TEXT NOT NULL,
    "expectedFieldsJson" JSONB NOT NULL,
    "channelLadderJson" JSONB NOT NULL,
    "currentStepIndex" INTEGER NOT NULL DEFAULT 0,
    "currentChannel" TEXT NOT NULL DEFAULT 'CALL',
    "slaMinutes" INTEGER NOT NULL DEFAULT 30,
    "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
    "outcomeSummary" TEXT,
    "extractedDataJson" JSONB,
    "nextRetryAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentMission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MissionAttempt" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "missionId" TEXT NOT NULL,
    "stepIndex" INTEGER NOT NULL,
    "channel" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "outboundPayload" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SENT',
    "responseSummary" TEXT,
    "transcriptJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MissionAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExternalContact_tenantId_projectId_idx" ON "ExternalContact"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX "ExternalContact_tenantId_contactType_isActive_idx" ON "ExternalContact"("tenantId", "contactType", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "QrPoint_tokenHash_key" ON "QrPoint"("tokenHash");

-- CreateIndex
CREATE INDEX "QrPoint_tenantId_projectId_idx" ON "QrPoint"("tenantId", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "QrPoint_projectId_code_key" ON "QrPoint"("projectId", "code");

-- CreateIndex
CREATE INDEX "PlanVersion_tenantId_projectId_idx" ON "PlanVersion"("tenantId", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "PlanVersion_projectId_versionNumber_key" ON "PlanVersion"("projectId", "versionNumber");

-- CreateIndex
CREATE INDEX "GanttTask_tenantId_projectId_planVersionId_idx" ON "GanttTask"("tenantId", "projectId", "planVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "GanttTask_planVersionId_wbsCode_key" ON "GanttTask"("planVersionId", "wbsCode");

-- CreateIndex
CREATE UNIQUE INDEX "UfDailyRate_rateDate_key" ON "UfDailyRate"("rateDate");

-- CreateIndex
CREATE INDEX "PlanningConstraint_tenantId_projectId_status_idx" ON "PlanningConstraint"("tenantId", "projectId", "status");

-- CreateIndex
CREATE INDEX "PlanningDecision_tenantId_projectId_createdAt_idx" ON "PlanningDecision"("tenantId", "projectId", "createdAt");

-- CreateIndex
CREATE INDEX "ActionItem_tenantId_projectId_status_idx" ON "ActionItem"("tenantId", "projectId", "status");

-- CreateIndex
CREATE INDEX "NotificationRule_tenantId_eventType_enabled_idx" ON "NotificationRule"("tenantId", "eventType", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationRule_userId_eventType_channel_key" ON "NotificationRule"("userId", "eventType", "channel");

-- CreateIndex
CREATE INDEX "AutomationRule_tenantId_enabled_idx" ON "AutomationRule"("tenantId", "enabled");

-- CreateIndex
CREATE INDEX "AutomationRule_tenantId_projectId_idx" ON "AutomationRule"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX "AutomationRun_tenantId_createdAt_idx" ON "AutomationRun"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "AutomationRun_tenantId_ruleId_createdAt_idx" ON "AutomationRun"("tenantId", "ruleId", "createdAt");

-- CreateIndex
CREATE INDEX "AgentMission_tenantId_status_createdAt_idx" ON "AgentMission"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "AgentMission_tenantId_projectId_createdAt_idx" ON "AgentMission"("tenantId", "projectId", "createdAt");

-- CreateIndex
CREATE INDEX "MissionAttempt_tenantId_missionId_stepIndex_idx" ON "MissionAttempt"("tenantId", "missionId", "stepIndex");

-- CreateIndex
CREATE INDEX "AuditLog_tenantId_projectId_createdAt_idx" ON "AuditLog"("tenantId", "projectId", "createdAt");

-- AddForeignKey
ALTER TABLE "ExternalContact" ADD CONSTRAINT "ExternalContact_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalContact" ADD CONSTRAINT "ExternalContact_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QrPoint" ADD CONSTRAINT "QrPoint_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QrPoint" ADD CONSTRAINT "QrPoint_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanVersion" ADD CONSTRAINT "PlanVersion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanVersion" ADD CONSTRAINT "PlanVersion_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GanttTask" ADD CONSTRAINT "GanttTask_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GanttTask" ADD CONSTRAINT "GanttTask_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GanttTask" ADD CONSTRAINT "GanttTask_planVersionId_fkey" FOREIGN KEY ("planVersionId") REFERENCES "PlanVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanningConstraint" ADD CONSTRAINT "PlanningConstraint_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanningConstraint" ADD CONSTRAINT "PlanningConstraint_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanningDecision" ADD CONSTRAINT "PlanningDecision_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanningDecision" ADD CONSTRAINT "PlanningDecision_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanningDecision" ADD CONSTRAINT "PlanningDecision_constraintId_fkey" FOREIGN KEY ("constraintId") REFERENCES "PlanningConstraint"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionItem" ADD CONSTRAINT "ActionItem_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionItem" ADD CONSTRAINT "ActionItem_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionItem" ADD CONSTRAINT "ActionItem_decisionId_fkey" FOREIGN KEY ("decisionId") REFERENCES "PlanningDecision"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationRule" ADD CONSTRAINT "NotificationRule_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationRule" ADD CONSTRAINT "NotificationRule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutomationRule" ADD CONSTRAINT "AutomationRule_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutomationRule" ADD CONSTRAINT "AutomationRule_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutomationRun" ADD CONSTRAINT "AutomationRun_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutomationRun" ADD CONSTRAINT "AutomationRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutomationRun" ADD CONSTRAINT "AutomationRun_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "AutomationRule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentMission" ADD CONSTRAINT "AgentMission_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentMission" ADD CONSTRAINT "AgentMission_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentMission" ADD CONSTRAINT "AgentMission_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "AutomationRule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentMission" ADD CONSTRAINT "AgentMission_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AutomationRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentMission" ADD CONSTRAINT "AgentMission_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "ExternalContact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MissionAttempt" ADD CONSTRAINT "MissionAttempt_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MissionAttempt" ADD CONSTRAINT "MissionAttempt_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "AgentMission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

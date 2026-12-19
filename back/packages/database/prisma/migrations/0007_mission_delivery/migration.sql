ALTER TABLE "MissionAttempt" ADD COLUMN "providerJobId" TEXT;
ALTER TABLE "AutomationRule" ALTER COLUMN enabled SET DEFAULT false;

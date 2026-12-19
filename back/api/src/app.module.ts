import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { GovernanceModule } from './governance/governance.module';
import { OmnichannelModule } from './omnichannel/omnichannel.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { ProjectsModule } from './projects/projects.module';
import { AiModule } from './ai/ai.module';
import { WhatsappModule } from './whatsapp/whatsapp.module';
import { VoiceModule } from './voice/voice.module';
import { WeeklyPlanningModule } from './planning/weekly-planning.module';
import { ContactsModule } from './contacts/contacts.module';
import { AutomationsModule } from './automations/automations.module';
import { HealthController } from './health.controller';
import { ErpModule } from './integrations/erp/erp.module';

@Module({
  imports: [
    PrismaModule,
    GovernanceModule,
    OmnichannelModule,
    AuthModule,
    UsersModule,
    ProjectsModule,
    ErpModule,
    ContactsModule,
    AutomationsModule,
    AiModule,
    WhatsappModule,
    VoiceModule,
    WeeklyPlanningModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}

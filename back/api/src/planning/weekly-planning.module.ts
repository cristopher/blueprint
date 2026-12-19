import { PlanRepository } from './plan-repository';
import { ProjectGuard } from '../auth/project.guard';
import { Module } from '@nestjs/common';
import { VoiceModule } from '../voice/voice.module';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { WeeklyPlanningController } from './weekly-planning.controller';
import { WeeklyPlanningService } from './weekly-planning.service';
import { PlanningApiController } from './planning-api.controller';
import { PlanningApiService } from './planning-api.service';

@Module({
  imports: [VoiceModule, WhatsappModule],
  controllers: [WeeklyPlanningController, PlanningApiController],
  providers: [PlanRepository, ProjectGuard, WeeklyPlanningService, PlanningApiService],
  exports: [WeeklyPlanningService, PlanningApiService],
})
export class WeeklyPlanningModule {}

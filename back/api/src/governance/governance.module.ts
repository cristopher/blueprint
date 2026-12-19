import { Global, Module } from '@nestjs/common';
import { GovernanceService } from './governance.service';
import { RealtimeEventsService } from './realtime-events.service';
import { EventsController } from './events.controller';

@Global()
@Module({
  controllers: [EventsController],
  providers: [GovernanceService, RealtimeEventsService],
  exports: [GovernanceService, RealtimeEventsService],
})
export class GovernanceModule {}

import { Global, Module, forwardRef } from '@nestjs/common';
import { VoiceModule } from '../voice/voice.module';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { RoleSimulatorService } from './role-simulator.service';
import { NotificationDispatcherService } from './notification-dispatcher.service';

@Global()
@Module({
  imports: [forwardRef(() => VoiceModule), forwardRef(() => WhatsappModule)],
  providers: [RoleSimulatorService, NotificationDispatcherService],
  exports: [RoleSimulatorService, NotificationDispatcherService],
})
export class OmnichannelModule {}

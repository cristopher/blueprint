import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { WhatsappService } from './whatsapp.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators';
import type { AuthUserContext } from '../common/tenant-context';

@Controller('whatsapp')
@UseGuards(JwtAuthGuard)
export class WhatsappController {
  constructor(private readonly whatsappService: WhatsappService) {}

  @Get('status')
  status() {
    return this.whatsappService.getStatus();
  }

  @Post('send')
  send(@CurrentUser() user: AuthUserContext, @Body() body: unknown) {
    return this.whatsappService.sendMessage(user, body);
  }

  @Get('messages')
  messages(@CurrentUser() user: AuthUserContext) {
    return this.whatsappService.listMessages(user);
  }
}

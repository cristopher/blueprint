import { Body, Controller, Get, Header, Param, Post, UseGuards } from '@nestjs/common';
import { WhatsappService } from './whatsapp.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators';
import type { AuthUserContext } from '../common/tenant-context';

@Controller('whatsapp')
@UseGuards(JwtAuthGuard)
export class WhatsappController {
  constructor(private readonly whatsappService: WhatsappService) {}

  @Get('status')
  @Header('Cache-Control', 'no-store')
  status(@CurrentUser() user: AuthUserContext) {
    return this.whatsappService.getStatus(user);
  }

  @Post('send')
  send(@CurrentUser() user: AuthUserContext, @Body() body: unknown) {
    return this.whatsappService.sendMessage(user, body);
  }

  @Get('send/:jobId')
  @Header('Cache-Control', 'no-store')
  sendStatus(@CurrentUser() user: AuthUserContext, @Param('jobId') jobId: string) {
    return this.whatsappService.getSendStatus(user, jobId);
  }

  @Get('messages')
  @Header('Cache-Control', 'no-store')
  messages(@CurrentUser() user: AuthUserContext) {
    return this.whatsappService.listMessages(user);
  }
}

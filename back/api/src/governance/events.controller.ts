import {
  Controller,
  Get,
  Param,
  Post,
  Query,
  Sse,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Observable } from 'rxjs';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators';
import type { AuthUserContext } from '../common/tenant-context';
import { RealtimeEventsService, type DomainStreamEvent } from './realtime-events.service';

@Controller('events')
export class EventsController {
  constructor(
    private readonly events: RealtimeEventsService,
    private readonly jwt: JwtService,
  ) {}

  @Sse('stream')
  async stream(@Query('token') token?: string): Promise<Observable<{ data: DomainStreamEvent }>> {
    if (!token) {
      throw new UnauthorizedException('Token requerido para suscribirse a eventos.');
    }
    try {
      const payload = await this.jwt.verifyAsync<{ tenantId?: string }>(token);
      if (!payload?.tenantId) {
        throw new UnauthorizedException('Token inválido.');
      }
      return this.events.streamForTenant(payload.tenantId);
    } catch {
      throw new UnauthorizedException('Sesión inválida o expirada para SSE.');
    }
  }

  @Get('hse')
  @UseGuards(JwtAuthGuard)
  recentHse(@CurrentUser() user: AuthUserContext) {
    return this.events.getRecentHse(user.tenantId);
  }

  @Post('hse/:id/dismiss')
  @UseGuards(JwtAuthGuard)
  dismissHse(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    return this.events.dismissHse(user.tenantId, id);
  }
}

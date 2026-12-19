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
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeEventsService, type DomainStreamEvent } from './realtime-events.service';

@Controller('events')
export class EventsController {
  constructor(
    private readonly events: RealtimeEventsService,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  @Sse('stream')
  async stream(@Query('token') token?: string): Promise<Observable<{ data: DomainStreamEvent }>> {
    if (!token) {
      throw new UnauthorizedException('Token requerido para suscribirse a eventos.');
    }
    let payload: { sub?: string; tenantId?: string };
    try {
      payload = await this.jwt.verifyAsync<{ sub?: string; tenantId?: string }>(token);
    } catch {
      throw new UnauthorizedException('Sesión inválida o expirada para SSE.');
    }
    if (!payload?.sub || !payload?.tenantId) {
      throw new UnauthorizedException('Token inválido.');
    }
    const user = await this.prisma.user.findFirst({
      where: {
        id: payload.sub,
        tenantId: payload.tenantId,
        isActive: true,
      },
      include: { tenant: { select: { status: true } } },
    });
    if (!user || user.tenant.status !== 'ACTIVE') {
      throw new UnauthorizedException('Usuario o constructora inactivos.');
    }
    return this.events.streamForTenant(user.tenantId);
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

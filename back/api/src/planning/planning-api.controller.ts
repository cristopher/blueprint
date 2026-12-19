import { PlanRepository } from './plan-repository';
import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators';
import type { AuthUserContext } from '../common/tenant-context';
import { PlanningApiService } from './planning-api.service';

@Controller('planning')
@UseGuards(JwtAuthGuard)
export class PlanningApiController {
  constructor(private readonly planningApi: PlanningApiService, private readonly plans: PlanRepository) {}

  @Post('projects/:projectId/plans')
  publish(@CurrentUser() user: AuthUserContext, @Param('projectId') id: string, @Body() body: unknown) {
    return this.plans.publish(user, id, body);
  }

  @Get('portfolio')
  portfolio(@CurrentUser() user: AuthUserContext) {
    return this.planningApi.getPortfolio(user);
  }

  @Get('projects/:projectId')
  project(@CurrentUser() user: AuthUserContext, @Param('projectId') projectId: string) {
    return this.planningApi.getProjectDetail(user, projectId);
  }

  @Post('projects/:projectId/simulate')
  simulate(
    @CurrentUser() user: AuthUserContext,
    @Param('projectId') projectId: string,
    @Body() body: unknown,
  ) {
    return this.planningApi.simulateDecision(user, projectId, body);
  }

  @Post('projects/:projectId/decisions')
  decide(
    @CurrentUser() user: AuthUserContext,
    @Param('projectId') projectId: string,
    @Body() body: unknown,
  ) {
    return this.planningApi.resolveDecision(user, projectId, body);
  }
}

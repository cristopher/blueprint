import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AutomationsService } from './automations.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CurrentUser } from '../common/decorators';
import type { AuthUserContext } from '../common/tenant-context';

@Controller('automations')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AutomationsController {
  constructor(private readonly automationsService: AutomationsService) {}

  @Get('catalog')
  getCatalog() {
    return this.automationsService.getCatalog();
  }

  @Get()
  listRules(
    @CurrentUser() user: AuthUserContext,
    @Query('projectId') projectId?: string,
  ) {
    return this.automationsService.listRules(user, projectId);
  }

  @Post()
  createRule(@CurrentUser() user: AuthUserContext, @Body() body: unknown) {
    return this.automationsService.createRule(user, body);
  }

  @Patch(':id')
  updateRule(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.automationsService.updateRule(user, id, body);
  }

  @Delete(':id')
  deleteRule(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    return this.automationsService.deleteRule(user, id);
  }

  @Post('preview')
  preview(@CurrentUser() user: AuthUserContext, @Body() body: unknown) {
    return this.automationsService.preview(user, body);
  }

  @Post(':id/run')
  runRule(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.automationsService.runRule(user, id, body);
  }

  @Get('runs')
  listRuns(
    @CurrentUser() user: AuthUserContext,
    @Query('ruleId') ruleId?: string,
    @Query('projectId') projectId?: string,
  ) {
    return this.automationsService.listRuns(user, { ruleId, projectId });
  }

  @Get('missions')
  listMissions(
    @CurrentUser() user: AuthUserContext,
    @Query('projectId') projectId?: string,
    @Query('status') status?: string,
  ) {
    return this.automationsService.listMissions(user, { projectId, status });
  }

  @Post('missions/:id/advance')
  advanceMission(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.automationsService.advanceMission(user, id, body);
  }
}

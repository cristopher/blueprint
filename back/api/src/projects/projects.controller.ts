import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ProjectsService } from './projects.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CurrentUser, RequireTenantRoles } from '../common/decorators';
import type { AuthUserContext } from '../common/tenant-context';

@Controller('projects')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Get()
  list(@CurrentUser() user: AuthUserContext) {
    return this.projectsService.list(user);
  }

  @Post()
  @RequireTenantRoles('TENANT_ADMIN', 'OPERATIONS_MANAGER')
  create(@CurrentUser() user: AuthUserContext, @Body() body: unknown) {
    return this.projectsService.create(user, body);
  }

  @Post(':id/buildings')
  @RequireTenantRoles('TENANT_ADMIN', 'OPERATIONS_MANAGER')
  addBuilding(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.projectsService.addBuilding(user, id, body);
  }

  @Post(':id/material-receipts')
  @RequireTenantRoles('TENANT_ADMIN', 'OPERATIONS_MANAGER')
  receiveMaterial(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.projectsService.receiveMaterial(user, id, body);
  }

  @Get(':id/purchase-orders/:orderId/dispatch-preview')
  @Header('Cache-Control', 'no-store')
  @RequireTenantRoles('TENANT_ADMIN', 'OPERATIONS_MANAGER')
  dispatchPreview(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Param('orderId') orderId: string,
  ) {
    return this.projectsService.dispatchPreview(user, id, orderId);
  }

  @Patch(':id/purchase-orders/:orderId/dispatch-request')
  @RequireTenantRoles('TENANT_ADMIN', 'OPERATIONS_MANAGER')
  requestDispatch(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Param('orderId') orderId: string,
    @Body() body: unknown,
  ) {
    return this.projectsService.requestDispatch(user, id, orderId, body);
  }

  @Patch(':id/working-hours')
  @RequireTenantRoles('TENANT_ADMIN', 'OPERATIONS_MANAGER')
  updateWorkingHours(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.projectsService.updateWorkingHours(user, id, body);
  }

  @Patch(':id')
  @RequireTenantRoles('TENANT_ADMIN', 'OPERATIONS_MANAGER')
  updateProject(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.projectsService.updateProject(user, id, body);
  }

  @Patch(':id/buildings/:buildingId')
  @RequireTenantRoles('TENANT_ADMIN', 'OPERATIONS_MANAGER')
  updateBuilding(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Param('buildingId') buildingId: string,
    @Body() body: unknown,
  ) {
    return this.projectsService.updateBuilding(user, id, buildingId, body);
  }

  @Delete(':id/buildings/:buildingId')
  @RequireTenantRoles('TENANT_ADMIN', 'OPERATIONS_MANAGER')
  deleteBuilding(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Param('buildingId') buildingId: string,
    @Query() query: unknown,
  ) {
    return this.projectsService.deleteBuilding(user, id, buildingId, query);
  }
}

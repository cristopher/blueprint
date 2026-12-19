import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { UsersService } from './users.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CurrentUser, RequireTenantRoles } from '../common/decorators';
import type { AuthUserContext } from '../common/tenant-context';

@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  list(@CurrentUser() user: AuthUserContext) {
    return this.usersService.listByTenant(user);
  }

  @Post()
  @RequireTenantRoles('TENANT_ADMIN', 'OPERATIONS_MANAGER')
  create(@CurrentUser() user: AuthUserContext, @Body() body: unknown) {
    return this.usersService.create(user, body);
  }

  @Patch(':id/roles')
  @RequireTenantRoles('TENANT_ADMIN')
  updateRoles(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.usersService.updateRoles(user, id, body);
  }

  @Patch(':id/notifications')
  @RequireTenantRoles('TENANT_ADMIN', 'OPERATIONS_MANAGER')
  updateNotifications(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.usersService.updateNotificationRules(user, id, body);
  }
}

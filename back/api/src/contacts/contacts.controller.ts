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
import { ContactsService } from './contacts.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CurrentUser } from '../common/decorators';
import type { AuthUserContext } from '../common/tenant-context';

@Controller('contacts')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ContactsController {
  constructor(private readonly contactsService: ContactsService) {}

  @Get('types')
  getTypes() {
    return this.contactsService.getTypesCatalog();
  }

  @Get()
  list(
    @CurrentUser() user: AuthUserContext,
    @Query('projectId') projectId?: string,
    @Query('contactType') contactType?: string,
    @Query('search') search?: string,
  ) {
    return this.contactsService.list(user, { projectId, contactType, search });
  }

  @Post()
  create(@CurrentUser() user: AuthUserContext, @Body() body: unknown) {
    return this.contactsService.create(user, body);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.contactsService.update(user, id, body);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    return this.contactsService.remove(user, id);
  }
}

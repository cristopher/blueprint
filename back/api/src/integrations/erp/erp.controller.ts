import {
  BadRequestException, Body, Controller, HttpCode, Param, Post, Query,
  UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser, RequireTenantRoles } from '../../common/decorators';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import type { AuthUserContext } from '../../common/tenant-context';
import { ERP_ROLES } from './config';
import { ErpService } from './erp.service';

@Controller('projects/:id/erp')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ErpController {
  constructor(private readonly erp: ErpService) {}

  @Post('preview')
  @HttpCode(200)
  @RequireTenantRoles(...ERP_ROLES)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  preview(
    @CurrentUser() user: AuthUserContext, @Param('id') id: string,
    @Query() query: Record<string, unknown>, @Body() body: unknown, @UploadedFile() file?: Express.Multer.File,
  ) {
    if (Object.keys(query).length) throw new BadRequestException('La vista previa solo acepta datos de formulario.');
    return this.erp.preview(user, id, body, file);
  }
}

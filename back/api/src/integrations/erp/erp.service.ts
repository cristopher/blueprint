import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUserContext } from '../../common/tenant-context';
import { parseWeeklyPlan } from '../../planning/weekly-import';
import { PrismaService } from '../../prisma/prisma.service';
import { erpBinding } from './config';
import { DefontanaProvider } from './defontana';
import { previewSupply } from './preview';

@Injectable()
export class ErpService {
  constructor(private readonly prisma: PrismaService) {}

  async preview(user: AuthUserContext, projectId: string, input: unknown, file?: Express.Multer.File) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, tenantId: user.tenantId, status: 'ACTIVE' },
      select: { id: true, code: true, status: true },
    });
    const binding = project && erpBinding(user, project);
    if (!binding) throw new NotFoundException('No hay un ERP configurado para esta obra.');
    if (!z.object({}).strict().safeParse(input ?? {}).success || (file && !/\.(csv|xlsx)$/i.test(file.originalname))) {
      throw new BadRequestException('Solo se admite un archivo opcional CSV o XLSX.');
    }
    const rows = file ? parseWeeklyPlan(file.buffer, file.originalname) : null;
    const data = await previewSupply(new DefontanaProvider(binding.connection), binding.ref, rows);
    return { projectId, source: binding.name, queriedAt: new Date().toISOString(), ...data };
  }
}

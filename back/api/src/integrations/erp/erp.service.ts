import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUserContext } from '../../common/tenant-context';
import { parseWeeklyPlan } from '../../planning/weekly-import';
import { PrismaService } from '../../prisma/prisma.service';
import { mockErpUrl } from './config';
import { DefontanaMockProvider } from './defontana-mock';
import { previewSupply } from './preview';
import type { ErpScenario } from './provider';

const previewSchema = z.object({ scenario: z.enum(['partial', 'complete', 'outage']).default('partial') }).strict();
const wcSchema = z.object({ floor: z.number().int().min(1).max(120) }).strict();

@Injectable()
export class ErpService {
  constructor(private readonly prisma: PrismaService) {}

  private async connection(user: AuthUserContext, projectId: string, scenario: ErpScenario = 'partial') {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, tenantId: user.tenantId, status: 'ACTIVE' },
      select: {
        code: true, status: true, demoKey: true,
        buildings: { where: { tenantId: user.tenantId, status: 'ACTIVE' }, select: { id: true, floors: true } },
      },
    });
    const url = project && mockErpUrl(user, project);
    if (!project || !url) throw new NotFoundException('El ERP simulado no está habilitado en esta obra.');
    return {
      provider: new DefontanaMockProvider(url, scenario),
      ref: { companyId: 'ANDES', businessCenterId: project.code, storageId: 'BOD-CORD' },
      buildings: project.buildings,
    };
  }

  async preview(user: AuthUserContext, projectId: string, input: unknown, file?: Express.Multer.File) {
    const parsed = previewSchema.safeParse(input ?? {});
    if (!parsed.success) throw new BadRequestException('Revisa el escenario del ERP simulado.');
    if (file && !/\.(csv|xlsx)$/i.test(file.originalname)) {
      throw new BadRequestException('Adjunta un archivo CSV o XLSX.');
    }
    const { provider, ref } = await this.connection(user, projectId, parsed.data.scenario);
    const rows = file ? parseWeeklyPlan(file.buffer, file.originalname) : null;
    return { simulated: true, projectId, ...await previewSupply(provider, ref, rows) };
  }

  // This extension only exists in the simulator. The ERP reader never writes stock or orders.
  async listWcs(user: AuthUserContext, projectId: string) {
    const { provider, buildings } = await this.connection(user, projectId);
    const wcs = await provider.getWcs(projectId);
    return { wcs: wcs.filter(wc => buildings.some(b => b.id === wc.buildingId && wc.floor <= b.floors)) };
  }

  async putWc(user: AuthUserContext, projectId: string, buildingId: string, code: string, input: unknown) {
    const { provider, buildings } = await this.connection(user, projectId);
    const building = buildings.find(b => b.id === buildingId);
    if (!building) throw new NotFoundException('El edificio no pertenece a esta obra.');
    if (!/^WC-[0-9]{1,6}$/.test(code)) throw new BadRequestException('Usa WC- seguido de uno a seis dígitos.');
    const parsed = wcSchema.safeParse(input);
    if (!parsed.success || parsed.data.floor > building.floors) {
      throw new BadRequestException(`Indica un piso del 1 al ${building.floors} para este edificio.`);
    }
    return provider.putWc(projectId, { buildingId, code, floor: parsed.data.floor, sku: 'SAN-WC-01' });
  }
}

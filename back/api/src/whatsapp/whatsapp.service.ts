import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { z } from 'zod';
import {
  WA_QUEUES,
  WA_REDIS_KEYS,
  type WaInboundJob,
  type WaOutboundJob,
} from '@destraba/shared';
import { EventChannel } from '@destraba/database';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUserContext } from '../common/tenant-context';

const SendMessageSchema = z.object({
  to: z.string().min(6).max(40),
  message: z.string().min(1).max(2000),
  projectId: z.string().optional(),
});

@Injectable()
export class WhatsappService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WhatsappService.name);
  private redis: Redis;
  private outboundQueue: Queue<WaOutboundJob>;
  private inboundWorker: Worker<WaInboundJob>;

  constructor(private readonly prisma: PrismaService) {}

  private getRedisConnection() {
    return {
      host: process.env.REDIS_HOST || 'localhost',
      port: Number(process.env.REDIS_PORT || '6379'),
      maxRetriesPerRequest: null as null,
    };
  }

  async onModuleInit() {
    const conn = this.getRedisConnection();
    this.redis = new Redis(conn);
    this.outboundQueue = new Queue<WaOutboundJob>(WA_QUEUES.OUTBOUND, {
      connection: conn,
    });

    this.inboundWorker = new Worker<WaInboundJob>(
      WA_QUEUES.INBOUND,
      async (job) => {
        await this.handleInbound(job.data);
      },
      { connection: conn },
    );

    this.inboundWorker.on('failed', (job, err) => {
      this.logger.error(`Error procesando mensaje entrante WA (${job?.id}): ${err.message}`);
    });
  }

  async onModuleDestroy() {
    await this.inboundWorker?.close();
    await this.outboundQueue?.close();
    await this.redis?.quit();
  }

  private async handleInbound(msg: WaInboundJob) {
    const normalizedPhone = msg.from.replace(/@.*$/, '');

    // Intentar resolver tenant por teléfono de usuario registrado, o fallback a WA_DEFAULT_TENANT_SLUG
    const matchedUser = await this.prisma.user.findFirst({
      where: {
        phone: { contains: normalizedPhone.slice(-8) },
      },
      select: { tenantId: true, fullName: true },
    });

    let tenantId = matchedUser?.tenantId;
    if (!tenantId) {
      const defaultSlug = process.env.WA_DEFAULT_TENANT_SLUG || 'andes';
      const defaultTenant = await this.prisma.tenant.findUnique({
        where: { slug: defaultSlug },
        select: { id: true },
      });
      tenantId = defaultTenant?.id;
    }

    if (!tenantId) {
      this.logger.warn(`Mensaje WA descartado: no se encontró tenant para ${msg.from}`);
      return;
    }

    const channel = msg.isGroup
      ? EventChannel.WHATSAPP_GROUP
      : EventChannel.WHATSAPP_DM;

    await this.prisma.siteEvent.upsert({
      where: {
        tenantId_channel_externalId: {
          tenantId,
          channel,
          externalId: msg.externalId,
        },
      },
      update: {},
      create: {
        tenantId,
        channel,
        externalId: msg.externalId,
        senderRef: msg.from,
        senderName: matchedUser?.fullName || msg.chatName || msg.from,
        rawText: msg.body,
        capturedAt: new Date(msg.timestampIso),
      },
    });

    this.logger.log(`Mensaje WA guardado para tenant ${tenantId} desde ${msg.from}`);
  }

  async getStatus() {
    const [status, qr, infoRaw, updatedAt] = await Promise.all([
      this.redis.get(WA_REDIS_KEYS.STATUS),
      this.redis.get(WA_REDIS_KEYS.QR),
      this.redis.get(WA_REDIS_KEYS.INFO),
      this.redis.get(WA_REDIS_KEYS.UPDATED_AT),
    ]);

    let info: Record<string, unknown> | null = null;
    if (infoRaw) {
      try {
        info = JSON.parse(infoRaw) as Record<string, unknown>;
      } catch {
        info = null;
      }
    }

    return {
      status: status || 'OFFLINE',
      qrDataUrl: qr || null,
      info,
      updatedAt: updatedAt || null,
    };
  }

  async sendMessage(ctx: AuthUserContext, input: unknown) {
    const parsed = SendMessageSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException('Ingresa un número y mensaje válidos.');
    }

    const job = await this.outboundQueue.add('send-wa', {
      tenantId: ctx.tenantId,
      projectId: parsed.data.projectId,
      to: parsed.data.to,
      message: parsed.data.message,
      requestedByUserId: ctx.userId,
    });

    await this.prisma.auditLog.create({
      data: {
        tenantId: ctx.tenantId,
        projectId: parsed.data.projectId,
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        action: 'WA_MESSAGE_QUEUED',
        payloadJson: { to: parsed.data.to, jobId: job.id },
      },
    });

    return {
      queued: true,
      jobId: job.id,
    };
  }

  async listMessages(ctx: AuthUserContext) {
    return this.prisma.siteEvent.findMany({
      where: {
        tenantId: ctx.tenantId,
        channel: { in: [EventChannel.WHATSAPP_DM, EventChannel.WHATSAPP_GROUP] },
      },
      orderBy: { capturedAt: 'desc' },
      take: 30,
    });
  }
}

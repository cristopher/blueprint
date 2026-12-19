import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import {
  getWaConfig,
  WA_QUEUES,
  WaSendSchema,
  WaStatusSchema,
  type WaInboundJob,
  type WaOutboundJob,
  type WaStatus,
} from '@destraba/shared';
import { EventChannel } from '@destraba/database';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUserContext } from '../common/tenant-context';

@Injectable()
export class WhatsappService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WhatsappService.name);
  private readonly config = getWaConfig();
  private redis: Redis;
  private outboundQueue: Queue<WaOutboundJob>;
  private inboundWorker: Worker<WaInboundJob>;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    const { redisUrl, prefix } = this.config;
    this.redis = new Redis(redisUrl, { maxRetriesPerRequest: 1, commandTimeout: 3000 });
    this.outboundQueue = new Queue<WaOutboundJob>(WA_QUEUES.OUTBOUND, {
      prefix,
      connection: { url: redisUrl, maxRetriesPerRequest: 1, enableOfflineQueue: false },
      defaultJobOptions: {
        removeOnComplete: { age: 3600, count: 500 },
        removeOnFail: { age: 86400, count: 500 },
      },
    });
    this.inboundWorker = new Worker<WaInboundJob>(
      WA_QUEUES.INBOUND,
      job => this.handleInbound(job.data),
      { prefix, connection: { url: redisUrl } },
    );

    const logError = (err: Error) => this.logger.error(`Error de Redis WhatsApp: ${err.message}`);
    this.redis.on('error', logError);
    this.outboundQueue.on('error', logError);
    this.inboundWorker.on('error', logError);
    this.inboundWorker.on('failed', (_job, err) => {
      this.logger.error(`Error procesando mensaje entrante WA: ${err.message}`);
    });
  }

  async onModuleDestroy() {
    await this.inboundWorker?.close();
    await this.outboundQueue?.close();
    this.redis?.disconnect();
  }

  private async handleInbound(msg: WaInboundJob) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { slug: this.config.tenantSlug },
      select: { id: true, status: true },
    });
    if (tenant?.status !== 'ACTIVE') {
      throw new Error('La constructora configurada para WhatsApp no existe o está inactiva.');
    }

    const tenantId = tenant.id;
    let projectId: string | undefined;
    if (msg.projectCode) {
      const project = await this.prisma.project.findFirst({
        where: { tenantId, code: msg.projectCode },
        select: { id: true },
      });
      if (!project) throw new Error('La obra configurada para WhatsApp no pertenece a esta constructora.');
      projectId = project.id;
    }
    const senderRef = (msg.isGroup && msg.author) || msg.from;
    // LIDs and group identifiers are not telephone numbers.
    const digits = /^(\d+)@c\.us$/.exec(senderRef)?.[1];
    const matchedUser = digits ? await this.prisma.user.findFirst({
      where: { tenantId, isActive: true, phone: { in: [digits, `+${digits}`] } },
      select: { fullName: true },
    }) : null;
    const channel = msg.isGroup ? EventChannel.WHATSAPP_GROUP : EventChannel.WHATSAPP_DM;

    await this.prisma.siteEvent.upsert({
      where: { tenantId_channel_externalId: { tenantId, channel, externalId: msg.externalId } },
      update: {},
      create: {
        tenantId,
        projectId,
        channel,
        externalId: msg.externalId,
        senderRef,
        senderName: matchedUser?.fullName || (msg.isGroup ? senderRef : msg.chatName) || senderRef,
        extractedJson: msg.isGroup ? { chatId: msg.from, chatName: msg.chatName } : undefined,
        rawText: msg.body,
        capturedAt: new Date(msg.timestampIso),
      },
    });
  }

  private canSend(ctx: AuthUserContext) {
    return ctx.tenantSlug === this.config.tenantSlug &&
      (ctx.tenantRole === 'TENANT_ADMIN' || ctx.tenantRole === 'OPERATIONS_MANAGER');
  }

  private async readStatus(): Promise<WaStatus | null> {
    const raw = await this.redis.get(this.config.statusKey).catch(() => {
      throw new ServiceUnavailableException('No se pudo consultar la conexión con WhatsApp.');
    });
    if (!raw) return null;
    try {
      return WaStatusSchema.parse(JSON.parse(raw));
    } catch {
      this.logger.warn('Estado de WhatsApp inválido en Redis.');
      return null;
    }
  }

  async getStatus(ctx: AuthUserContext) {
    const configured = ctx.tenantSlug === this.config.tenantSlug;
    const state = configured ? await this.readStatus() : null;
    const canLink = configured && ctx.tenantRole === 'TENANT_ADMIN';
    return {
      status: configured ? state?.status ?? 'OFFLINE' : 'NOT_CONFIGURED',
      qrDataUrl: canLink && state?.status === 'QR_READY' ? state.qrDataUrl : null,
      info: state?.status === 'CONNECTED' && this.canSend(ctx) ? state.info : null,
      updatedAt: state?.updatedAt ?? null,
      canLink,
      canSend: this.canSend(ctx),
    };
  }

  async sendMessage(ctx: AuthUserContext, input: unknown) {
    if (!this.canSend(ctx)) throw new ForbiddenException('No tienes permiso para enviar por WhatsApp.');
    const parsed = WaSendSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException('Ingresa un número con código de país y un mensaje de hasta 2000 caracteres.');
    }
    const { to, projectId } = parsed.data;
    if (projectId && !await this.prisma.project.findFirst({
      where: { id: projectId, tenantId: ctx.tenantId },
      select: { id: true },
    })) {
      throw new BadRequestException('La obra no pertenece a tu constructora.');
    }

    const state = await this.readStatus();
    if (state?.status !== 'CONNECTED' || !state.sessionId) {
      throw new ServiceUnavailableException('WhatsApp no está conectado. Verifica el vínculo antes de enviar.');
    }
    const job = await this.outboundQueue.add('send-wa', {
      ...parsed.data,
      tenantId: ctx.tenantId,
      sessionId: state.sessionId,
      requestedByUserId: ctx.userId,
    }).catch(() => {
      throw new ServiceUnavailableException('No se pudo confirmar el envío a la cola de WhatsApp.');
    });

    // The worker can already have sent the message. Never invite a retry on an audit failure.
    await this.prisma.auditLog.create({
      data: {
        tenantId: ctx.tenantId,
        projectId,
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        action: 'WA_MESSAGE_QUEUED',
        payloadJson: { to, jobId: job.id },
      },
    }).catch(() => this.logger.error(`No se pudo auditar el envío WA ${job.id}.`));

    return { queued: true, jobId: job.id };
  }

  async getSendStatus(ctx: AuthUserContext, jobId: string) {
    if (!this.canSend(ctx)) throw new ForbiddenException();
    const job = /^\d+$/.test(jobId) ? await this.outboundQueue.getJob(jobId) : null;
    if (!job || job.data.tenantId !== ctx.tenantId || job.data.requestedByUserId !== ctx.userId) {
      throw new NotFoundException('Envío de WhatsApp no encontrado.');
    }
    const state = await job.getState();
    return { status: state === 'completed' ? 'SENT' : state === 'failed' ? 'FAILED' : 'PENDING' };
  }

  async listMessages(ctx: AuthUserContext) {
    return this.prisma.siteEvent.findMany({
      where: {
        tenantId: ctx.tenantId,
        projectId: ctx.tenantRole === 'MEMBER' ? { in: ctx.projectRoles.map(r => r.projectId) } : undefined,
        channel: { in: [EventChannel.WHATSAPP_DM, EventChannel.WHATSAPP_GROUP] },
      },
      orderBy: { capturedAt: 'desc' },
      take: 30,
    });
  }
}

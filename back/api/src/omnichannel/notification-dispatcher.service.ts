import { Inject, Injectable, Logger, Optional, forwardRef } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { GovernanceService } from '../governance/governance.service';
import { RealtimeEventsService } from '../governance/realtime-events.service';
import { VoiceService } from '../voice/voice.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import type { AuthUserContext } from '../common/tenant-context';

export type NotificationEventType =
  | 'HSE_CRITICAL'
  | 'STOCK_SHORTAGE'
  | 'SCHEDULE_BLOCKER'
  | 'DECISION_APPROVED';

export interface DispatchNotificationInput {
  ctx?: AuthUserContext;
  tenantId: string;
  tenantName?: string;
  projectId?: string | null;
  projectName?: string;
  eventType: NotificationEventType;
  whatsappMessage: string;
  voiceObjective: string;
  excludePhone?: string;
  maxRecipientsPerChannel?: number;
}

export interface DispatchedDelivery {
  userId: string;
  userName: string;
  phone: string;
  channel: 'WHATSAPP' | 'CALL';
  status: 'ok' | 'error';
  detail: string;
  summary?: string;
  replyText?: string;
  transcript?: Array<{ role: 'user' | 'assistant'; text: string; timestamp: string }>;
  timestamp: string;
}

@Injectable()
export class NotificationDispatcherService {
  private readonly logger = new Logger(NotificationDispatcherService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly governance?: GovernanceService,
    @Optional() private readonly realtimeEvents?: RealtimeEventsService,
    @Optional() @Inject(forwardRef(() => VoiceService)) private readonly voiceService?: VoiceService,
    @Optional()
    @Inject(forwardRef(() => WhatsappService))
    private readonly whatsappService?: WhatsappService,
  ) {}

  private normalizeDigits(raw?: string | null): string {
    return (raw || '').replace(/[^\d]/g, '').slice(-9);
  }

  private async resolveSystemContext(
    tenantId: string,
    explicitCtx?: AuthUserContext,
  ): Promise<AuthUserContext | null> {
    if (explicitCtx) return explicitCtx;
    const admin = await this.prisma.user.findFirst({
      where: { tenantId, isActive: true },
      orderBy: { createdAt: 'asc' },
      include: { tenant: true, membership: true, projectRoles: true },
    });
    if (!admin?.membership) return null;
    return {
      userId: admin.id,
      tenantId: admin.tenantId,
      tenantSlug: admin.tenant.slug,
      tenantName: admin.tenant.name,
      email: admin.email,
      fullName: admin.fullName,
      tenantRole: admin.membership.role,
      rolesVersion: admin.membership.rolesVersion,
      projectRoles: admin.projectRoles.map((r) => ({
        projectId: r.projectId,
        role: r.role,
      })),
    };
  }

  async dispatch(input: DispatchNotificationInput): Promise<DispatchedDelivery[]> {
    const rules = await this.prisma.notificationRule.findMany({
      where: {
        tenantId: input.tenantId,
        eventType: input.eventType,
        enabled: true,
        user: {
          isActive: true,
          membership: { isNot: null },
          phone: { not: null },
        },
      },
      include: {
        user: {
          include: {
            membership: true, projectRoles: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    if (rules.length === 0) return [];

    const authCtx = await this.resolveSystemContext(input.tenantId, input.ctx);
    if (!authCtx) return [];

    const excludeDigits = this.normalizeDigits(input.excludePhone);
    const maxPerChannel = input.maxRecipientsPerChannel ?? 4;
    const channelCounts = { WHATSAPP: 0, CALL: 0 };
    const selectedRules: Array<{
      rule: (typeof rules)[number];
      phone: string;
      channel: 'WHATSAPP' | 'CALL';
    }> = [];

    for (const rule of rules) {
      const phone = rule.user.phone?.trim();
      if (!phone) continue;
      if (excludeDigits && this.normalizeDigits(phone) === excludeDigits) continue;

      // Respect project scoping for MEMBER users
      if (
        input.projectId &&
        (rule.user.membership?.role ?? 'MEMBER') === 'MEMBER' &&
        !rule.user.projectRoles.some((pr) => pr.projectId === input.projectId)
      ) {
        continue;
      }

      const channel = rule.channel === 'CALL' ? 'CALL' : 'WHATSAPP';
      if (channelCounts[channel] >= maxPerChannel) continue;
      channelCounts[channel] += 1;
      selectedRules.push({ rule, phone, channel });
    }

    const deliveriesRaw = await Promise.all(
      selectedRules.map(async ({ rule, phone, channel }): Promise<DispatchedDelivery | null> => {
        if (channel === 'CALL' && this.voiceService) {
          try {
            const call = await this.voiceService.createOutboundCall(authCtx, {
              to: phone,
              projectId: input.projectId || undefined,
              objective: `Llamar a ${rule.user.fullName}. ${input.voiceObjective}`,
            });
            return {
              userId: rule.user.id,
              userName: rule.user.fullName,
              phone,
              channel: 'CALL',
              status: 'ok',
              detail: call.summary
                ? `Llamada completada · ${call.summary}`
                : `Llamada iniciada (${call.callSid || call.id})`,
              summary: call.summary,
              transcript: call.transcript?.length ? call.transcript : undefined,
              timestamp: new Date().toISOString(),
            };
          } catch (err) {
            return {
              userId: rule.user.id,
              userName: rule.user.fullName,
              phone,
              channel: 'CALL',
              status: 'error',
              detail: err instanceof Error ? err.message : 'Error al llamar',
              timestamp: new Date().toISOString(),
            };
          }
        }
        if (channel === 'WHATSAPP' && this.whatsappService) {
          try {
            const res = await this.whatsappService.sendMessage(
              authCtx,
              {
                to: phone,
                message: input.whatsappMessage,
                projectId: input.projectId || undefined,
              },
              { skipOperationalSignals: true },
            );
            const reply = (res as { simulatedReply?: { senderName: string; text: string } })
              .simulatedReply;
            return {
              userId: rule.user.id,
              userName: rule.user.fullName,
              phone,
              channel: 'WHATSAPP',
              status: 'ok',
              detail: reply
                ? `WhatsApp enviado y respondido por ${reply.senderName}`
                : `WhatsApp encolado (job ${res.jobId})`,
              replyText: reply?.text,
              timestamp: new Date().toISOString(),
            };
          } catch (err) {
            return {
              userId: rule.user.id,
              userName: rule.user.fullName,
              phone,
              channel: 'WHATSAPP',
              status: 'error',
              detail: err instanceof Error ? err.message : 'Error al enviar WhatsApp',
              timestamp: new Date().toISOString(),
            };
          }
        }
        return null;
      }),
    );

    const deliveries = deliveriesRaw.filter((d): d is DispatchedDelivery => d !== null);

    if (deliveries.length > 0) {
      const audit = this.governance
        ? await this.governance
            .appendAuditEntry(this.prisma, {
              tenantId: input.tenantId,
              projectId: input.projectId ?? null,
              actorUserId: authCtx.userId,
              actorEmail: authCtx.email,
              folioPrefix: 'NTF',
              action: `NOTIFICATIONS_DISPATCHED_${input.eventType}`,
              payload: {
                eventType: input.eventType,
                count: deliveries.length,
                recipients: deliveries.map((d) => ({
                  user: d.userName,
                  channel: d.channel,
                  status: d.status,
                })),
              },
            })
            .catch((e) => {
              this.logger.warn(`Audit error on dispatch: ${String(e)}`);
              return null;
            })
        : null;

      const byPerson = new Map<string, string[]>();
      for (const d of deliveries.filter((x) => x.status === 'ok')) {
        const ch = d.channel === 'CALL' ? 'Llamada' : 'WhatsApp';
        const list = byPerson.get(d.userName) || [];
        if (!list.includes(ch)) list.push(ch);
        byPerson.set(d.userName, list);
      }
      const summaryLine = Array.from(byPerson.entries())
        .map(([name, chs]) => `${name} (${chs.join(' + ')})`)
        .join(' · ');

      if (summaryLine) {
        this.realtimeEvents?.emit({
          tenantId: input.tenantId,
          projectId: input.projectId ?? null,
          projectName: input.projectName,
          type: 'notifications_dispatched',
          folio: audit?.folio || 'NTF',
          title: `Aviso enviado automáticamente: ${summaryLine}`,
          detail: input.eventType,
        });
      }
    }

    return deliveries;
  }
}

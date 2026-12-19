import { Injectable, Logger, Optional } from '@nestjs/common';
import { EventChannel, type Prisma } from '@destraba/database';
import { PrismaService } from '../prisma/prisma.service';
import { RoleSimulatorService } from './role-simulator.service';

export interface SendMissionEmailInput {
  tenantId: string;
  projectId?: string | null;
  toEmail: string;
  recipientName: string;
  subject: string;
  body: string;
  objective?: string;
  simulateReply?: boolean;
}

export interface SendMissionEmailResult {
  transport: 'resend' | 'sim';
  messageId: string;
  sentAt: string;
  simulatedReply?: {
    senderName: string;
    subject: string;
    body: string;
  };
}

@Injectable()
export class EmailChannelService {
  private readonly logger = new Logger(EmailChannelService.name);
  private transportMode: 'real' | 'sim' =
    process.env.EMAIL_TRANSPORT === 'sim'
      ? 'sim'
      : process.env.EMAIL_TRANSPORT === 'real' || Boolean((process.env.RESEND_API_KEY || '').trim())
        ? 'real'
        : 'sim';

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly roleSimulator?: RoleSimulatorService,
  ) {}

  get isRealConfigured(): boolean {
    return Boolean((process.env.RESEND_API_KEY || '').trim());
  }

  getStatus() {
    return {
      configured: this.transportMode === 'sim' ? true : this.isRealConfigured,
      transportMode: this.transportMode,
      provider: this.isRealConfigured ? 'Resend HTTP API' : 'Bandeja Simulada / Local',
      fromAddress: process.env.EMAIL_FROM || 'Destraba Obras <onboarding@resend.dev>',
    };
  }

  setTransportMode(mode: 'real' | 'sim') {
    this.transportMode = mode;
    return this.getStatus();
  }

  async sendMissionEmail(input: SendMissionEmailInput): Promise<SendMissionEmailResult> {
    const sentAt = new Date().toISOString();
    let messageId = `mail_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let transport: 'resend' | 'sim' = 'sim';

    const resendKey = (process.env.RESEND_API_KEY || '').trim();
    const fromAddr = (process.env.EMAIL_FROM || 'Destraba Obras <onboarding@resend.dev>').trim();

    this.logger.log(
      `[EMAIL] Preparando envío mode=${this.transportMode} resendConfigured=${Boolean(resendKey)} from="${fromAddr}" to="${input.toEmail}" subject="${input.subject}"`,
    );

    if (this.transportMode === 'real' && resendKey) {
      try {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromAddr,
            to: [input.toEmail],
            subject: input.subject,
            text: input.body,
          }),
        });
        const rawText = await res.text();
        if (res.ok) {
          const json = JSON.parse(rawText || '{}') as { id?: string };
          if (json.id) messageId = json.id;
          transport = 'resend';
          this.logger.log(
            `[EMAIL][RESEND OK] status=${res.status} id=${messageId} to=${input.toEmail}`,
          );
        } else {
          this.logger.warn(
            `[EMAIL][RESEND ERROR] status=${res.status} to=${input.toEmail} body=${rawText.slice(0, 300)} — registrando respaldo en bandeja local.`,
          );
        }
      } catch (err) {
        this.logger.error(
          `[EMAIL][RESEND EXCEPTION] to=${input.toEmail} error=${err instanceof Error ? err.message : String(err)}`,
        );
      }
    } else {
      this.logger.log(
        `[EMAIL][SIM] Envío registrado en bandeja local to=${input.toEmail} id=${messageId}`,
      );
    }

    await this.prisma.siteEvent
      .create({
        data: {
          tenantId: input.tenantId,
          projectId: input.projectId ?? null,
          channel: EventChannel.EMAIL,
          externalId: messageId,
          senderRef: fromAddr,
          senderName: 'Destraba (Correo saliente)',
          rawText: `Para: ${input.recipientName} <${input.toEmail}>\nAsunto: ${input.subject}\n\n${input.body}`,
          extractedJson: {
            direction: 'outbound',
            toEmail: input.toEmail,
            recipientName: input.recipientName,
            subject: input.subject,
            transport,
          } as Prisma.InputJsonValue,
        },
      })
      .catch(() => null);

    let simulatedReply: SendMissionEmailResult['simulatedReply'];

    if (input.simulateReply && transport === 'sim' && this.roleSimulator) {
      const sim = await this.roleSimulator.simulateEmailReply({
        tenantId: input.tenantId,
        projectId: input.projectId ?? undefined,
        toEmail: input.toEmail,
        subject: input.subject,
        outboundBody: input.body,
        objective: input.objective,
      });

      simulatedReply = {
        senderName: sim.senderName,
        subject: sim.replySubject,
        body: sim.replyText,
      };

      await this.prisma.siteEvent
        .create({
          data: {
            tenantId: input.tenantId,
            projectId: input.projectId ?? null,
            channel: EventChannel.EMAIL,
            externalId: `${messageId}_reply`,
            senderRef: input.toEmail,
            senderName: sim.senderName,
            rawText: `Asunto: ${sim.replySubject}\n\n${sim.replyText}`,
            extractedJson: {
              direction: 'inbound',
              fromEmail: input.toEmail,
              subject: sim.replySubject,
              simulated: true,
            } as Prisma.InputJsonValue,
          },
        })
        .catch(() => null);
    }

    return {
      transport,
      messageId,
      sentAt,
      simulatedReply,
    };
  }
}

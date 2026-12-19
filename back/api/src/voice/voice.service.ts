import * as fs from 'fs';
import * as path from 'path';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request } from 'express';
import twilio from 'twilio';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { RoleSimulatorService } from '../omnichannel/role-simulator.service';
import { authorizeProjectAccess } from '../common/guards/project.guard';
import type { AuthUserContext } from '../common/tenant-context';

export interface VoiceTranscriptEntry {
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

export interface VoiceLogEntry {
  timestamp: string;
  source: 'twilio' | 'openai' | 'system';
  event: string;
  detail?: string;
}

export interface VoiceCallContext {
  id: string;
  tenantId?: string;
  tenantName: string;
  projectId?: string;
  projectName?: string;
  objective?: string;
  voice: string;
  direction: 'outbound' | 'inbound';
  to: string;
  from: string;
  callSid?: string;
  streamSid?: string;
  status: string;
  summary?: string;
  endedReason?: string;
  createdAt: string;
  endedAt?: string;
  transcript: VoiceTranscriptEntry[];
  logs: VoiceLogEntry[];
}

export interface CreateOutboundCallInput {
  to: string;
  projectId?: string;
  objective?: string;
  voice?: 'alloy' | 'ash' | 'ballad' | 'coral' | 'echo' | 'sage' | 'shimmer' | 'verse';
}

const createCallSchema = z.object({
  to: z.string().min(6, 'Ingresa un número de teléfono válido'),
  projectId: z.string().min(1).optional(),
  objective: z.string().max(1000).optional(),
  voice: z
    .enum(['alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse'])
    .optional(),
});

@Injectable()
export class VoiceService {
  private readonly callContexts = new Map<string, VoiceCallContext>();
  private readonly recentCalls: VoiceCallContext[] = [];
  private readonly storagePath: string;
  private transportMode: 'real' | 'sim' =
    process.env.VOICE_TRANSPORT === 'sim' ? 'sim' : 'real';

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly roleSimulator?: RoleSimulatorService,
  ) {
    this.storagePath =
      process.env.VOICE_LOG_PATH ||
      path.join(process.cwd(), 'data', 'voice-calls-log.json');
    this.loadFromDisk();
  }

  getTransportMode(): 'real' | 'sim' {
    return this.transportMode;
  }

  setTransportMode(mode: 'real' | 'sim') {
    this.transportMode = mode;
    return { transportMode: this.transportMode };
  }

  private getTwilioClient() {
    return twilio(this.apiKeySid, this.apiKeySecret, {
      accountSid: this.accountSid,
    });
  }

  private loadFromDisk() {
    try {
      if (fs.existsSync(this.storagePath)) {
        const raw = fs.readFileSync(this.storagePath, 'utf-8');
        const parsed = JSON.parse(raw) as VoiceCallContext[];
        if (Array.isArray(parsed)) {
          for (const item of parsed.slice(0, 50)) {
            this.callContexts.set(item.id, item);
            this.recentCalls.push(item);
          }
        }
      }
    } catch (err) {
      console.error('[Voice] Could not load persisted call logs:', err);
    }
  }

  private persistToDisk() {
    try {
      const dir = path.dirname(this.storagePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(
        this.storagePath,
        JSON.stringify(this.recentCalls.slice(0, 50), null, 2),
        'utf-8',
      );
    } catch (err) {
      console.error('[Voice] Could not persist call logs:', err);
    }
  }

  get accountSid(): string {
    return (process.env.TWILIO_ACCOUNT_SID || '').trim();
  }

  get apiKeySid(): string {
    return (process.env.TWILIO_API_KEY_SID || '').trim();
  }

  get apiKeySecret(): string {
    return (process.env.TWILIO_API_KEY_SECRET || '').trim();
  }

  get twimlAppSid(): string {
    return (process.env.TWILIO_TWIML_APP_SID || '').trim();
  }

  get phoneNumber(): string {
    return (process.env.TWILIO_PHONE_NUMBER || '').trim();
  }

  get publicBaseUrl(): string {
    return (process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
  }

  get openaiConfigured(): boolean {
    return Boolean((process.env.OPENAI_API_KEY || '').trim());
  }

  get isConfigured(): boolean {
    return Boolean(
      this.accountSid &&
        this.apiKeySid &&
        this.apiKeySecret &&
        this.phoneNumber,
    );
  }

  getContext(contextId?: string): VoiceCallContext | undefined {
    if (!contextId) return undefined;
    return this.callContexts.get(contextId);
  }

  private canAccessCall(user: AuthUserContext, call: VoiceCallContext, action: 'read' | 'write') {
    if (call.tenantId !== user.tenantId) return false;
    // Legacy logs have no stable project ID. Never infer access from a name.
    if (!call.projectId) return user.tenantRole === 'TENANT_ADMIN';
    try {
      authorizeProjectAccess(user, call.projectId, action);
      return true;
    } catch {
      return false;
    }
  }

  createInboundContext(streamSid?: string, callSid?: string): VoiceCallContext {
    const id = `in_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const ctx: VoiceCallContext = {
      id,
      tenantName: 'Destraba',
      voice: process.env.OPENAI_REALTIME_VOICE || 'coral',
      direction: 'inbound',
      to: this.phoneNumber || 'Destraba',
      from: 'Llamada entrante',
      callSid,
      streamSid,
      status: 'in-progress',
      createdAt: new Date().toISOString(),
      transcript: [],
      logs: [],
    };
    this.callContexts.set(id, ctx);
    this.recentCalls.unshift(ctx);
    if (this.recentCalls.length > 50) this.recentCalls.pop();
    this.persistToDisk();
    return ctx;
  }

  appendTranscript(
    ctx: VoiceCallContext | undefined,
    role: 'user' | 'assistant',
    text: string,
  ) {
    if (!ctx) return;
    const cleaned = text.trim();
    if (!cleaned) return;
    ctx.transcript.push({
      role,
      text: cleaned,
      timestamp: new Date().toISOString(),
    });
    this.persistToDisk();
  }

  appendLog(
    ctx: VoiceCallContext | undefined,
    source: 'twilio' | 'openai' | 'system',
    event: string,
    detail?: string,
  ) {
    if (!ctx) return;
    ctx.logs.push({
      timestamp: new Date().toISOString(),
      source,
      event,
      detail,
    });
    if (ctx.logs.length > 250) {
      ctx.logs.shift();
    }
    this.persistToDisk();
  }

  setCallMetadata(
    ctx: VoiceCallContext | undefined,
    patch: Partial<Pick<VoiceCallContext, 'callSid' | 'streamSid' | 'summary' | 'endedReason'>>,
  ) {
    if (!ctx) return;
    if (patch.callSid) ctx.callSid = patch.callSid;
    if (patch.streamSid) ctx.streamSid = patch.streamSid;
    if (patch.summary) ctx.summary = patch.summary;
    if (patch.endedReason) ctx.endedReason = patch.endedReason;
    this.persistToDisk();
  }

  markStatus(ctx: VoiceCallContext | undefined, status: string) {
    if (!ctx) return;
    ctx.status = status;
    if (status === 'completed' || status === 'failed') {
      ctx.endedAt = ctx.endedAt || new Date().toISOString();
    }
    this.persistToDisk();
  }

  async hangupCall(callSid: string, ctx?: VoiceCallContext, reason?: string): Promise<boolean> {
    if (!this.isConfigured || !callSid) return false;
    try {
      const client = this.getTwilioClient();
      await client.calls(callSid).update({ status: 'completed' });
      this.appendLog(ctx, 'twilio', 'call.hangup', `callSid=${callSid} reason=${reason || 'agent'}`);
      if (reason && ctx) {
        ctx.endedReason = ctx.endedReason || reason;
      }
      this.markStatus(ctx, 'completed');
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.appendLog(ctx, 'twilio', 'call.hangup_error', msg);
      console.error('[Voice] Error hanging up call via Twilio:', msg);
      return false;
    }
  }

  async hangupByContextId(user: AuthUserContext, contextId: string) {
    const ctx = this.callContexts.get(contextId);
    if (!ctx || !this.canAccessCall(user, ctx, 'write')) {
      throw new NotFoundException('Llamada no encontrada');
    }
    if (!ctx.callSid) {
      this.markStatus(ctx, 'completed');
      return ctx;
    }
    await this.hangupCall(ctx.callSid, ctx, 'Colgada manualmente desde panel');
    return ctx;
  }

  getStatus(user: AuthUserContext) {
    const base = this.publicBaseUrl || 'https://<tu-dominio-ngrok>';
    const wsBase = base.replace(/^https?:\/\//, 'wss://');
    const isAdmin = user.tenantRole === 'TENANT_ADMIN';
    return {
      configured: this.transportMode === 'sim' ? true : this.isConfigured,
      transportMode: this.transportMode,
      openaiConfigured: this.openaiConfigured,
      accountSid: isAdmin ? this.accountSid || null : null,
      twimlAppSid: isAdmin ? this.twimlAppSid || null : null,
      phoneNumber: this.phoneNumber || null,
      publicBaseUrl: this.publicBaseUrl || null,
      incomingWebhookUrl: `${base}/api/v1/voice/incoming`,
      mediaStreamUrl: `${wsBase}/api/v1/voice/media-stream`,
      realtimeModel: process.env.OPENAI_REALTIME_MODEL || 'gpt-realtime',
      recentCalls: this.recentCalls.filter(call => this.canAccessCall(user, call, 'read')).slice(0, 20),
    };
  }

  private normalizePhone(raw: string): string {
    const cleaned = raw.replace(/[\s\-()]/g, '');
    if (cleaned.startsWith('+')) return cleaned;
    if (cleaned.startsWith('56') && cleaned.length >= 11) return `+${cleaned}`;
    if (cleaned.startsWith('9') && cleaned.length === 9) return `+56${cleaned}`;
    return `+${cleaned}`;
  }

  async createOutboundCall(user: AuthUserContext, body: unknown) {
    if (this.transportMode === 'real') {
      if (!this.isConfigured) {
        throw new ServiceUnavailableException(
          'Twilio no está completamente configurado en el servidor (.env).',
        );
      }

      if (!this.publicBaseUrl) {
        throw new BadRequestException(
          'Configura PUBLIC_BASE_URL en .env con tu URL pública (ej. ngrok o cloudflared) para que Twilio pueda conectar el audio en tiempo real.',
        );
      }
    }

    const parsed = createCallSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message || 'Datos de llamada inválidos',
      );
    }

    const to = this.normalizePhone(parsed.data.to);
    let projectName: string | undefined;

    if (!parsed.data.projectId && user.tenantRole !== 'TENANT_ADMIN') {
      throw new BadRequestException('Selecciona una obra para llamar.');
    }
    if (parsed.data.projectId) {
      authorizeProjectAccess(user, parsed.data.projectId, 'write');
      const project = await this.prisma.project.findFirst({
        where: { id: parsed.data.projectId, tenantId: user.tenantId, status: 'ACTIVE' },
        select: { name: true },
      });
      if (!project) throw new NotFoundException('Obra no disponible.');
      projectName = project.name;
    }

    const contextId = `call_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const ctx: VoiceCallContext = {
      id: contextId,
      tenantId: user.tenantId,
      tenantName: user.tenantName,
      projectId: parsed.data.projectId,
      projectName,
      objective: parsed.data.objective?.trim() || undefined,
      voice: parsed.data.voice || process.env.OPENAI_REALTIME_VOICE || 'coral',
      direction: 'outbound',
      to,
      from: this.phoneNumber || 'Destraba Voice',
      status: 'initiating',
      createdAt: new Date().toISOString(),
      transcript: [],
      logs: [],
    };

    this.callContexts.set(contextId, ctx);
    this.recentCalls.unshift(ctx);
    if (this.recentCalls.length > 50) this.recentCalls.pop();
    this.appendLog(
      ctx,
      'system',
      'call.initiating',
      `mode=${this.transportMode} to=${to} project=${projectName || '-'}`,
    );

    // Channel-agnostic LLM Role Simulator transport (identical VoiceCallContext output)
    if (this.transportMode === 'sim') {
      ctx.callSid = `SIM_${Date.now()}`;
      this.markStatus(ctx, 'in-progress');
      this.appendLog(ctx, 'system', 'sim.dialogue_start', `to=${to}`);

      const simResult = this.roleSimulator
        ? await this.roleSimulator.simulateVoiceDialogue({
            tenantId: user.tenantId,
            tenantName: user.tenantName,
            projectId: parsed.data.projectId,
            projectName,
            toPhone: to,
            objective: ctx.objective,
          })
        : {
            turns: [
              { role: 'assistant' as const, text: `Hola, te habla Destraba por ${projectName || 'tu obra'}.` },
              { role: 'user' as const, text: 'Recibido, reviso ahora en terreno y te confirmo. ¡Chao!' },
            ],
            summary: 'Contacto confirmó recepción y revisión en terreno.',
            endedReason: 'Despedida del contacto',
            usedLlm: false,
          };

      for (const turn of simResult.turns) {
        this.appendTranscript(ctx, turn.role, turn.text);
      }

      this.setCallMetadata(ctx, {
        summary: simResult.summary,
        endedReason: simResult.endedReason,
      });
      this.appendLog(
        ctx,
        'openai',
        'tool.end_call',
        `simulated=${simResult.usedLlm ? 'llm' : 'fallback'} turns=${simResult.turns.length} reason=${simResult.endedReason}`,
      );
      this.markStatus(ctx, 'completed');
      return ctx;
    }

    const client = this.getTwilioClient();
    const webhookUrl = `${this.publicBaseUrl}/api/v1/voice/incoming?contextId=${encodeURIComponent(contextId)}`;

    try {
      const call = await client.calls.create({
        to,
        from: this.phoneNumber,
        url: webhookUrl,
        method: 'POST',
      });

      ctx.callSid = call.sid;
      ctx.status = call.status || 'queued';
      this.appendLog(ctx, 'twilio', 'call.created', `sid=${call.sid} status=${ctx.status}`);
      return ctx;
    } catch (err) {
      this.markStatus(ctx, 'failed');
      const msg = err instanceof Error ? err.message : 'Error al iniciar llamada en Twilio';
      this.appendLog(ctx, 'twilio', 'call.error', msg);
      throw new BadRequestException(`No se pudo iniciar la llamada: ${msg}`);
    }
  }

  verifyTwilioWebhook(req: Request): boolean {
    const authToken = (process.env.TWILIO_AUTH_TOKEN || '').trim();
    if (!authToken) {
      // Only enforce signature verification when TWILIO_AUTH_TOKEN is configured
      return true;
    }
    const signature = req.headers['x-twilio-signature'];
    if (typeof signature !== 'string' || !signature) {
      return false;
    }
    const base = this.publicBaseUrl || `https://${req.headers.host || 'localhost'}`;
    const fullUrl = `${base}${req.originalUrl}`;
    const params =
      req.body && typeof req.body === 'object' ? (req.body as Record<string, string>) : {};
    return twilio.validateRequest(authToken, signature, fullUrl, params);
  }

  buildIncomingTwiml(requestHost: string | undefined, contextId?: string): string {
    const safeHost =
      requestHost && /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(requestHost.trim())
        ? requestHost.trim()
        : 'localhost:4000';
    const publicHost = this.publicBaseUrl
      ? this.publicBaseUrl.replace(/^https?:\/\//, '')
      : safeHost;

    const streamUrl = `wss://${publicHost}/api/v1/voice/media-stream`;
    const paramTag = contextId
      ? `\n      <Parameter name="contextId" value="${this.escapeXml(contextId)}" />`
      : '';

    return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <Stream url="${this.escapeXml(streamUrl)}">${paramTag}
    </Stream>
  </Connect>
</Response>`;
  }

  private escapeXml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }
}

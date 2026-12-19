import { BadRequestException, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createOpenAI } from '@ai-sdk/openai';
import { generateObject, generateText } from 'ai';
import { z } from 'zod';
import { Categories4M } from '@destraba/shared';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUserContext } from '../common/tenant-context';

const AskSchema = z.object({
  question: z.string().min(2).max(1500),
  projectId: z.string().min(1).optional(),
});

const ClassifySchema = z.object({
  text: z.string().min(2).max(2000),
});

const ClassificationOutputSchema = z.object({
  category4m: z.enum(Categories4M),
  isHseCritical: z.boolean(),
  summary: z.string(),
  suggestedAction: z.string(),
});

@Injectable()
export class AiService {
  constructor(private readonly prisma: PrismaService) {}

  private getModel() {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) {
      throw new ServiceUnavailableException(
        'Falta configurar OPENAI_API_KEY en el archivo .env para usar la conexión con OpenAI.',
      );
    }

    const baseURL = process.env.OPENAI_BASE_URL?.trim() || undefined;
    const modelName = process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini';

    const openai = createOpenAI({
      apiKey,
      ...(baseURL ? { baseURL } : {}),
    });

    return { model: openai(modelName), modelName };
  }

  getStatus() {
    const configured = Boolean(process.env.OPENAI_API_KEY?.trim());
    return {
      configured,
      provider: 'vercel-ai-sdk (@ai-sdk/openai)',
      model: process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini',
    };
  }

  async ask(ctx: AuthUserContext, input: unknown) {
    const parsed = AskSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException('Escribe una pregunta válida.');
    }

    const { model, modelName } = this.getModel();

    // Contexto estrictamente aislado al tenantId del usuario autenticado
    const isPortfolioRole =
      ctx.tenantRole === 'TENANT_ADMIN' || ctx.tenantRole === 'OPERATIONS_MANAGER';
    const allowedProjectIds = ctx.projectRoles.map((r) => r.projectId);

    const { projectId } = parsed.data;
    if (projectId && !isPortfolioRole && !allowedProjectIds.includes(projectId)) {
      throw new ForbiddenException('No tienes acceso a esta obra.');
    }
    const projectFilter = projectId ?? (isPortfolioRole ? undefined : { in: allowedProjectIds });
    const projects = await this.prisma.project.findMany({
      where: {
        tenantId: ctx.tenantId,
        id: projectFilter,
      },
      include: {
        buildings: true,
        stocks: { include: { resource: true } },
        purchaseOrders: { include: { resource: true } },
      },
    });

    if (projectId && projects.length === 0) {
      throw new BadRequestException('Obra no encontrada en tu constructora.');
    }

    const recentEvents = await this.prisma.siteEvent.findMany({
      where: { tenantId: ctx.tenantId, projectId: projectFilter },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });

    const contextSummary = {
      constructora: ctx.tenantName,
      usuario: `${ctx.fullName} (${ctx.tenantRole})`,
      obras: projects.map((p) => ({
        codigo: p.code,
        nombre: p.name,
        ubicacion: p.location,
        costoFijoDiarioClp: p.siteFixedDailyClp,
        horarioLaboral: p.workingHoursJson,
        edificios: p.buildings.map((b) => `${b.name} (${b.floors} pisos)`),
        bodegaCompartida: p.stocks.map((s) => ({
          recurso: s.resource.name,
          tipo: s.resource.resourceType,
          disponible: s.availableQty,
          unidad: s.resource.unit,
        })),
        ordenesCompra: p.purchaseOrders.map((po) => ({
          numero: po.poNumber,
          recurso: po.resource.name,
          saldoPendiente: po.remainingQty,
          despachoPedido: po.dispatchRequested,
          proveedor: po.supplierName,
        })),
      })),
      ultimosMensajesObra: recentEvents.map((e) => ({
        canal: e.channel,
        remitente: e.senderName || e.senderRef,
        texto: e.rawText,
        fecha: e.capturedAt.toISOString(),
      })),
    };

    const result = await generateText({
      model,
      system: [
        'Eres Destraba, asistente operativo para constructoras en Chile.',
        'Habla en español claro de obra en Chile, conciso y sin jerga técnica informática.',
        'Responde únicamente usando el contexto real entregado de esta constructora. Nunca inventes cifras ni menciones otras constructoras.',
        'Si falta un dato, indícalo claramente.',
      ].join(' '),
      prompt: `Contexto verificado de la constructora:\n${JSON.stringify(contextSummary, null, 2)}\n\nPregunta del usuario:\n${parsed.data.question}`,
    });

    await this.prisma.auditLog.create({
      data: {
        tenantId: ctx.tenantId,
        projectId: parsed.data.projectId,
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        action: 'AI_ASK',
        payloadJson: { model: modelName, question: parsed.data.question },
      },
    });

    return {
      answer: result.text,
      model: modelName,
      usage: result.usage,
      contextProjectCount: projects.length,
    };
  }

  async classify(ctx: AuthUserContext, input: unknown) {
    const parsed = ClassifySchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException('Envía un texto válido para clasificar.');
    }

    const { model, modelName } = this.getModel();

    const result = await generateObject({
      model,
      schema: ClassificationOutputSchema,
      system:
        'Clasifica reportes de obra en Chile bajo el estándar 4M (MANO_DE_OBRA, MATERIALES, MAQUINARIA, METODO) y detecta si hay riesgo grave de seguridad física (isHseCritical). Responde en español claro de obra.',
      prompt: `Reporte recibido en obra:\n"${parsed.data.text}"`,
    });

    await this.prisma.auditLog.create({
      data: {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        action: 'AI_CLASSIFY',
        payloadJson: { model: modelName, result: result.object },
      },
    });

    return {
      model: modelName,
      classification: result.object,
    };
  }
}

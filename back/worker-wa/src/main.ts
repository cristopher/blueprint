import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import QRCode from 'qrcode';
import { Client, LocalAuth, type Message } from 'whatsapp-web.js';
import {
  WA_QUEUES,
  WA_REDIS_KEYS,
  type WaInboundJob,
  type WaOutboundJob,
} from '@destraba/shared';

const redisConnection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: Number(process.env.REDIS_PORT || '6379'),
  maxRetriesPerRequest: null as null,
};

const redis = new Redis(redisConnection);
const inboundQueue = new Queue<WaInboundJob>(WA_QUEUES.INBOUND, {
  connection: redisConnection,
});

let isReady = false;

async function setStatus(status: string, qrDataUrl?: string | null, info?: Record<string, unknown> | null) {
  const pipe = redis.pipeline();
  pipe.set(WA_REDIS_KEYS.STATUS, status);
  pipe.set(WA_REDIS_KEYS.UPDATED_AT, new Date().toISOString());

  if (qrDataUrl === null) {
    pipe.del(WA_REDIS_KEYS.QR);
  } else if (typeof qrDataUrl === 'string') {
    pipe.set(WA_REDIS_KEYS.QR, qrDataUrl);
  }

  if (info === null) {
    pipe.del(WA_REDIS_KEYS.INFO);
  } else if (info) {
    pipe.set(WA_REDIS_KEYS.INFO, JSON.stringify(info));
  }

  await pipe.exec();
}

function normalizeWhatsAppChatId(rawPhone: string): string {
  if (rawPhone.includes('@')) return rawPhone;
  const digits = rawPhone.replace(/\D/g, '');
  return `${digits}@c.us`;
}

function cleanupStaleChromiumLocks(authDir: string, clientId: string) {
  const sessionDir = path.join(authDir, `session-${clientId}`);
  for (const lockName of ['SingletonLock', 'SingletonSocket', 'SingletonCookie']) {
    const lockPath = path.join(sessionDir, lockName);
    try {
      fs.rmSync(lockPath, { force: true });
    } catch {
      // ignore
    }
  }
}

async function bootstrap() {
  console.log('[worker-wa] Iniciando cliente de WhatsApp aislado...');
  await setStatus('STARTING', null, null);

  const clientId = process.env.WA_CLIENT_ID || 'destraba-main';
  const authPath = process.env.WA_AUTH_PATH || '/app/.wwebjs_auth';
  cleanupStaleChromiumLocks(authPath, clientId);

  const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || undefined;
  const headless = process.env.WA_HEADLESS !== 'false';

  const client = new Client({
    authStrategy: new LocalAuth({
      clientId,
      dataPath: authPath,
    }),
    puppeteer: {
      headless,
      ...(executablePath ? { executablePath } : {}),
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--no-first-run',
        '--no-zygote',
        '--disable-gpu',
      ],
    },
  });

  client.on('qr', async (qrText: string) => {
    isReady = false;
    console.log('[worker-wa] Nuevo código QR generado — disponible en la consola web para escanear.');
    const dataUrl = await QRCode.toDataURL(qrText, { width: 280, margin: 2 });
    await setStatus('QR_READY', dataUrl, null);
  });

  client.on('authenticated', async () => {
    console.log('[worker-wa] Sesión autenticada correctamente.');
    await setStatus('AUTHENTICATING', null, null);
  });

  client.on('ready', async () => {
    isReady = true;
    const info = {
      pushname: client.info?.pushname || 'Destraba',
      number: client.info?.wid?.user || '',
    };
    console.log(`[worker-wa] WhatsApp conectado como ${info.pushname} (${info.number}).`);
    await setStatus('CONNECTED', null, info);
  });

  client.on('disconnected', async (reason: string) => {
    isReady = false;
    console.warn(`[worker-wa] WhatsApp desconectado: ${reason}`);
    await setStatus('DISCONNECTED', null, { reason });
  });

  client.on('message', async (msg: Message) => {
    try {
      if (msg.fromMe || !msg.body) return;
      const chat = await msg.getChat();
      const jobPayload: WaInboundJob = {
        externalId: msg.id._serialized,
        from: msg.from,
        chatName: chat.name || msg.from,
        isGroup: chat.isGroup,
        author: msg.author || undefined,
        body: msg.body,
        timestampIso: new Date((msg.timestamp || Date.now() / 1000) * 1000).toISOString(),
      };
      await inboundQueue.add('wa-message', jobPayload, {
        jobId: msg.id._serialized,
      });
    } catch (err) {
      console.error('[worker-wa] Error reenviando mensaje entrante:', err);
    }
  });

  const outboundWorker = new Worker<WaOutboundJob>(
    WA_QUEUES.OUTBOUND,
    async (job) => {
      if (!isReady) {
        throw new Error('WhatsApp aún no está conectado. Escanea el código QR primero.');
      }
      const chatId = normalizeWhatsAppChatId(job.data.to);
      await client.sendMessage(chatId, job.data.message);
      console.log(`[worker-wa] Mensaje enviado a ${chatId} (job ${job.id})`);
    },
    { connection: redisConnection },
  );

  outboundWorker.on('failed', (job, err) => {
    console.error(`[worker-wa] Falló envío saliente (${job?.id}): ${err.message}`);
  });

  await client.initialize();

  const shutdown = async () => {
    console.log('[worker-wa] Apagando worker...');
    await outboundWorker.close();
    await inboundQueue.close();
    await client.destroy().catch(() => undefined);
    await redis.quit();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[worker-wa] Error fatal:', err);
  process.exit(1);
});

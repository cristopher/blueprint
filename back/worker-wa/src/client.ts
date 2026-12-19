import fs from 'node:fs';
import path from 'node:path';
import { Client, LocalAuth } from 'whatsapp-web.js';

export function createClient(clientId: string, authPath: string) {
  const sessionDir = path.join(authPath, `session-${clientId}`);
  for (const lock of ['SingletonLock', 'SingletonSocket', 'SingletonCookie']) {
    fs.rmSync(path.join(sessionDir, lock), { force: true });
  }

  const authStrategy = new LocalAuth({ clientId, dataPath: authPath });
  const client = new Client({
    authStrategy,
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    puppeteer: {
      headless: process.env.WA_HEADLESS !== 'false',
      handleSIGINT: false,
      handleSIGTERM: false,
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--no-first-run', '--disable-gpu'],
    },
  });

  const afterLaunch = authStrategy.afterBrowserInitialized.bind(authStrategy);
  authStrategy.afterBrowserInitialized = async () => {
    await afterLaunch();
    // wa_ul redirects returning browsers to /login/, where WAWebSocketModel
    // never initializes. Clear only that routing cookie before navigation.
    const page = client.pupPage;
    if (!page) return;
    for (const { name, domain, path } of await page.cookies('https://web.whatsapp.com/')) {
      if (name === 'wa_ul') await page.deleteCookie({ name, domain, path });
    }
  };
  return client;
}

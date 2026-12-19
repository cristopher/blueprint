import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'vite';

const output = await build({
  configFile: false,
  logLevel: 'silent',
  build: { ssr: 'src/lib/api.ts', write: false },
});
const { api, setTokens, getAccessToken, clearTokens } =
  await import('data:text/javascript,' + encodeURIComponent(output.output[0].code));

const tokens = new Map();
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: key => tokens.get(key) ?? null,
  setItem: (key, value) => tokens.set(key, value),
  removeItem: key => tokens.delete(key),
} });

test('parallel WhatsApp polls renew an expired token only once', async t => {
  setTokens('expired', 'refresh');
  let refreshes = 0;
  t.mock.method(globalThis, 'fetch', async (url, { headers }) => {
    if (url.endsWith('/auth/refresh')) {
      refreshes++;
      return Response.json({ accessToken: 'new', refreshToken: 'rotated' });
    }
    return headers.Authorization === 'Bearer new'
      ? Response.json({ ok: true }) : Response.json({}, { status: 401 });
  });
  const results = await Promise.all([api.waStatus(), api.waMessages()]);
  assert.equal(refreshes, 1);
  assert.deepEqual(results, [{ ok: true }, { ok: true }]);
});

test('an in-flight refresh cannot restore a session after logout', async t => {
  setTokens('expired', 'refresh');
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/auth/refresh')) {
      clearTokens();
      return Response.json({ accessToken: 'old', refreshToken: 'old' });
    }
    return Response.json({}, { status: 401 });
  });
  await assert.rejects(api.waStatus());
  assert.equal(getAccessToken(), null);
});

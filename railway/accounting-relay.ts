// Railway Function for the Jufel accounting sheet. It keeps no connection or order data.
const appOrigin = 'https://mamarezaghafourii-crypto.github.io';
const googleEndpoint = 'https://script.google.com/macros/s/AKfycbypmdcEXmV7-K6zcQQZ-QjeNreQdXeoDbLGVN6DIH0rhBKgdNKSeNiDIv2uKJi6Lodq/exec';
const actions = new Set(['ping', 'getPrices', 'savePrices', 'saveOrder', 'saveOrderPricing',
  'getOrders', 'saveDraftOrder', 'deleteDraftOrder']);
const maxBodyBytes = 256 * 1024;

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      'Access-Control-Allow-Origin': appOrigin,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function readBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let length = 0;
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return buffer + decoder.decode();
    length += value.byteLength;
    if (length > maxBodyBytes) {
      await reader.cancel();
      return null;
    }
    buffer += decoder.decode(value, { stream: true });
  }
}

async function forward(body: string) {
  const signal = AbortSignal.timeout(30000);
  let response = await fetch(googleEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body,
    redirect: 'manual',
    signal,
  });
  if (response.status === 302 || response.status === 303) {
    const location = new URL(response.headers.get('Location') || '', googleEndpoint);
    if (location.origin !== 'https://script.googleusercontent.com' || location.username || location.password) {
      return json({ ok: false, error: 'connect-access' });
    }
    // Apps Script publishes its response at a temporary Google URL. Only retrieve it.
    response = await fetch(location, { redirect: 'manual', signal });
  }
  if (!response.ok) return json({ ok: false, error: 'connect-http' });
  if (!response.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {
    return json({ ok: false, error: 'connect-response' });
  }
  const result = await response.json();
  if (typeof result?.ok !== 'boolean') return json({ ok: false, error: 'connect-response' });
  if (!result.ok && !['bad-token', 'order-not-final', 'unknown-action', 'bad-json', 'invalid-order', 'order-too-large'].includes(result.error)) {
    return json({ ok: false, error: 'failed' });
  }
  return json(result);
}

export default {
  async fetch(request: Request) {
    const path = new URL(request.url).pathname;
    if (path === '/health' && request.method === 'GET') return json({ ok: true });
    if (path !== '/accounting') return json({ ok: false }, 404);
    // This restricts browser callers. Google verifies the connection token on every request.
    if (request.headers.get('Origin') !== appOrigin) return json({ ok: false }, 403);
    if (request.method !== 'POST') return json({ ok: false }, 405);
    if (!/^text\/plain(?:;|$)/i.test(request.headers.get('Content-Type') || '')) return json({ ok: false }, 415);
    if (Number(request.headers.get('Content-Length')) > maxBodyBytes) return json({ ok: false }, 413);
    let body: string;
    let data;
    try {
      const raw = await readBody(request);
      if (raw === null) return json({ ok: false }, 413);
      body = raw;
      data = JSON.parse(body);
    } catch {
      return json({ ok: false, error: 'bad-json' }, 400);
    }
    if (typeof data?.token !== 'string' || !data.token || !actions.has(data.action)) {
      return json({ ok: false, error: 'invalid-request' }, 400);
    }
    if ((data.action === 'saveOrder' || data.action === 'saveOrderPricing') && data.order?.status !== 'final') {
      return json({ ok: false, error: 'order-not-final' });
    }
    if (data.action === 'saveDraftOrder' && data.order?.status !== 'draft') {
      return json({ ok: false, error: 'invalid-order' });
    }
    try {
      return await forward(body);
    } catch (error) {
      const timeout = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      return json({ ok: false, error: timeout ? 'connect-timeout' : 'connect-network' });
    }
  },
};

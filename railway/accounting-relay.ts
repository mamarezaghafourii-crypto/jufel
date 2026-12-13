// Railway Function for the Jufel accounting sheet. The sheet is the durable store.
const appOrigin = 'https://mamarezaghafourii-crypto.github.io';
const googleEndpoint = 'https://script.google.com/macros/s/AKfycbypmdcEXmV7-K6zcQQZ-QjeNreQdXeoDbLGVN6DIH0rhBKgdNKSeNiDIv2uKJi6Lodq/exec';
const actions = new Set(['ping', 'getPrices', 'savePrices', 'saveOrder', 'saveOrderPricing',
  'getOrders', 'saveDraftOrder', 'deleteDraftOrder', 'saveExpense']);
const maxBodyBytes = 256 * 1024;
const orderWrites = new Set(['saveOrder', 'saveOrderPricing', 'saveDraftOrder', 'deleteDraftOrder', 'saveExpense']);
const livePath = '/accounting/events';
const liveClientPattern = /^[a-zA-Z0-9-]{1,80}$/;
const encoder = new TextEncoder();
const subscribers = new Set<{ key: string; client: string; send: (frame: Uint8Array) => void }>();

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
      return { ok: false, error: 'connect-access' };
    }
    // Apps Script publishes its response at a temporary Google URL. Only retrieve it.
    response = await fetch(location, { redirect: 'manual', signal });
  }
  if (!response.ok) return { ok: false, error: 'connect-http' };
  if (!response.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {
    return { ok: false, error: 'connect-response' };
  }
  const result = await response.json();
  if (typeof result?.ok !== 'boolean') return { ok: false, error: 'connect-response' };
  if (!result.ok && !['bad-token', 'order-not-final', 'unknown-action', 'bad-json', 'invalid-order', 'order-too-large'].includes(result.error)) {
    return { ok: false, error: 'failed' };
  }
  return result;
}

async function subscriptionKey(token: string) {
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(token));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function eventFrame(name: string, value: unknown) {
  return encoder.encode(`event: ${name}\ndata: ${JSON.stringify(value)}\n\n`);
}

function subscribe(signal: AbortSignal, key: string, client: string) {
  let release = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(writer) {
      if (signal.aborted) { writer.close(); return; }
      const subscriber = {
        key, client,
        send(frame: Uint8Array) {
          // A slow client reconnects and reloads the sheet instead of accumulating changes.
          if (writer.desiredSize === null || writer.desiredSize <= 0) { close(); return; }
          writer.enqueue(frame);
        },
      };
      const close = () => {
        release();
        if (writer.desiredSize !== null) writer.close();
      };
      const heartbeat = setInterval(() => subscriber.send(encoder.encode(': heartbeat\n\n')), 12000);
      const lease = setTimeout(close, 4 * 60 * 1000);
      release = () => {
        clearInterval(heartbeat);
        clearTimeout(lease);
        subscribers.delete(subscriber);
        signal.removeEventListener('abort', close);
      };
      signal.addEventListener('abort', close, { once: true });
      subscribers.add(subscriber);
      subscriber.send(eventFrame('ready', {}));
    },
    cancel() { release(); },
  });
  return new Response(stream, { headers: {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Access-Control-Allow-Origin': appOrigin,
    'Cache-Control': 'no-store, no-transform',
    'X-Content-Type-Options': 'nosniff',
    'X-Accel-Buffering': 'no',
  } });
}

async function publishOrder(data: { token: string; action: string; order?: object; id?: string; updatedAt?: string; liveClient?: string }) {
  if (!subscribers.size) return;
  const key = await subscriptionKey(data.token);
  const order = data.action === 'deleteDraftOrder'
    ? { id: data.id, status: 'deleted', updatedAt: data.updatedAt } : data.order;
  const event = data.action === 'savePrices' ? eventFrame('prices', {}) : eventFrame('order', order);
  for (const subscriber of subscribers) {
    if (subscriber.key === key && subscriber.client !== data.liveClient) subscriber.send(event);
  }
}

export default {
  idleTimeout: 45,
  async fetch(request: Request) {
    const path = new URL(request.url).pathname;
    if (path === '/health' && request.method === 'GET') return json({ ok: true });
    if (path !== '/accounting' && path !== livePath) return json({ ok: false }, 404);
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
    if (typeof data?.token !== 'string' || !data.token) {
      return json({ ok: false, error: 'invalid-request' }, 400);
    }
    if (path === livePath && (typeof data.liveClient !== 'string' || !liveClientPattern.test(data.liveClient))) {
      return json({ ok: false, error: 'invalid-request' }, 400);
    }
    if (path === '/accounting' && !actions.has(data.action)) return json({ ok: false, error: 'invalid-request' }, 400);
    if ((data.action === 'saveOrder' || data.action === 'saveOrderPricing') && data.order?.status !== 'final') {
      return json({ ok: false, error: 'order-not-final' });
    }
    if (data.action === 'saveExpense' && data.order?.status !== 'expense') {
      return json({ ok: false, error: 'invalid-expense' });
    }
    if (data.action === 'saveDraftOrder' && data.order?.status !== 'draft') {
      return json({ ok: false, error: 'invalid-order' });
    }
    try {
      if (path === livePath) {
        const status = await forward(JSON.stringify({ action: 'ping', token: data.token }));
        if (!status.ok || !status.sharedOrders) return json(status, status.error === 'bad-token' ? 403 : 503);
        if (subscribers.size >= 64) return json({ ok: false, error: 'live-busy' }, 503);
        return subscribe(request.signal, await subscriptionKey(data.token), data.liveClient);
      }
      const result = await forward(body);
      if (result.ok && !result.superseded && (orderWrites.has(data.action) || data.action === 'savePrices')) {
        await publishOrder(data).catch(() => { /* Keep the confirmed accounting response if notification fails. */ });
      }
      return json(result);
    } catch (error) {
      const timeout = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      return json({ ok: false, error: timeout ? 'connect-timeout' : 'connect-network' });
    }
  },
};

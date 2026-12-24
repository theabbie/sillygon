import { handleMcp } from './mcp.js';
import { loadSculta } from 'sculta-3d/workerd';
import { modelPayload } from '../src/model-format.js';
import { compile } from '../src/model.js';
const ORIGIN = 'https://sillygon.web.app';
export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname === '/.well-known/openai-apps-challenge') {
      const headers = { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' };
      if (!['GET', 'HEAD'].includes(request.method))
        return new Response('Method not allowed', {
          status: 405,
          headers: { ...headers, Allow: 'GET, HEAD' },
        });
      return new Response(
        request.method === 'HEAD' ? null : '6QIggh5fDZTV6pB-ndO87b4krHupBtpr9p_e4e6k4Xk',
        { headers },
      );
    }
    if (['/mcp', '/mcp/'].includes(new URL(request.url).pathname)) return handleMcp(request, ctx);
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      Vary: 'Origin',
      'X-Content-Type-Options': 'nosniff',
    };
    const origin = request.headers.get('Origin');
    if (origin === ORIGIN) headers['Access-Control-Allow-Origin'] = ORIGIN;
    const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers });
    if (origin && origin !== ORIGIN) return reply({ error: 'Origin not allowed' }, 403);
    const url = new URL(request.url);
    if (request.method === 'OPTIONS' && url.pathname === '/models' && origin === ORIGIN) {
      headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
      headers['Access-Control-Allow-Headers'] = 'Content-Type';
      headers['Access-Control-Max-Age'] = '600';
      return new Response(null, { status: 204, headers });
    }
    if (request.method === 'POST' && url.pathname === '/models') {
      headers['Cache-Control'] = 'no-store';
      try {
        if (!request.headers.get('Content-Type')?.startsWith('application/json'))
          return reply({ error: 'Expected JSON' }, 415);
        const reader = request.body?.getReader();
        if (!reader) return reply({ error: 'Missing body' }, 400);
        let size = 0;
        const chunks = [];
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 64000) {
            await reader.cancel();
            return reply({ error: 'Request too large' }, 413);
          }
          chunks.push(value);
        }
        const bytes = new Uint8Array(size);
        let position = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, position);
          position += chunk.length;
        }
        let input, payload;
        try {
          input = JSON.parse(new TextDecoder().decode(bytes));
          payload = modelPayload(input);
        } catch (e) {
          return reply({ error: e.message }, 400);
        }
        if (typeof input.captcha !== 'string' || !input.captcha || input.captcha.length > 8192)
          return reply({ error: 'Complete the reCAPTCHA checkbox' }, 400);
        if (!env.RECAPTCHA_SECRET) return reply({ error: 'Publishing is not configured' }, 503);
        const verification = await fetch('https://www.google.com/recaptcha/api/siteverify', {
          method: 'POST',
          body: new URLSearchParams({ secret: env.RECAPTCHA_SECRET, response: input.captcha }),
          signal: AbortSignal.timeout(10000),
        });
        if (!verification.ok) return reply({ error: 'Verification unavailable; try again' }, 503);
        const captcha = await verification.json();
        if (!captcha.success || captcha.hostname !== 'sillygon.web.app')
          return reply({ error: 'Verification failed or expired; check the checkbox again' }, 403);
        let session;
        try {
          const engine = await loadSculta();
          session = engine.createSession();
          const result = session.eval(compile(payload), { strict: true });
          if (!result.ok) return reply({ error: result.text || 'Invalid model code' }, 422);
          const parts = Object.entries(result.parts || {}).filter(
            ([name]) => !name.startsWith('_'),
          );
          if (!parts.length || !parts.some(([, part]) => part.tris > 0))
            return reply({ error: 'Code must produce a named, nonempty model' }, 422);
        } catch (e) {
          return reply({ error: e.message || 'Model validation failed' }, 422);
        } finally {
          session?.free();
        }
        const id = crypto.randomUUID();
        const model = {
          schema_version: 1,
          id,
          ...payload,
          license: 'CC-BY-4.0',
          terms_version: '2026-12-11',
          created_at: new Date().toISOString(),
        };
        await env.MODELS.put(`published:${id}`, JSON.stringify(model));
        return reply(model, 201);
      } catch (error) {
        console.error('Publish failed', error.name);
        return reply({ error: 'Unable to publish; try again' }, 503);
      }
    }
    if (request.method !== 'GET') {
      headers.Allow = url.pathname === '/models' ? 'GET, POST, OPTIONS' : 'GET';
      return reply({ error: 'Method not allowed' }, 405);
    }
    try {
      if (url.pathname === '/health') return reply({ ok: true });
      if (url.pathname.startsWith('/models/')) {
        const id = decodeURIComponent(url.pathname.slice(8));
        if (!/^[a-z0-9-]{1,80}$/.test(id)) return reply({ error: 'Invalid model ID' }, 400);
        const model =
          (await env.MODELS.get(`published:${id}`, 'json')) ||
          (await env.MODELS.get(`model:${id}`, 'json'));
        if (!model) return reply({ error: 'Model not found' }, 404);
        headers['Cache-Control'] = 'public, max-age=60';
        return reply(model);
      }
      if (url.pathname !== '/models') return reply({ error: 'Not found' }, 404);
      const params = url.searchParams;
      for (const key of params.keys())
        if (!['q', 'tag', 'sort', 'limit', 'cursor'].includes(key))
          return reply({ error: `Unknown parameter: ${key}` }, 400);
      const q = (params.get('q') || '').trim().toLowerCase();
      const tag = params.get('tag') || '';
      const sort = params.get('sort') || 'newest';
      const limit = Number(params.get('limit') || 12);
      if (
        q.length > 200 ||
        !['newest', 'title'].includes(sort) ||
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > 48
      )
        return reply({ error: 'Invalid query, sort, or limit' }, 400);
      const catalog = await env.MODELS.get('catalog:v1', 'json');
      if (!catalog) return reply({ error: 'Catalog unavailable' }, 503);
      let listCursor;
      const published = [];
      do {
        const listing = await env.MODELS.list({
          prefix: 'published:',
          limit: 1000,
          ...(listCursor ? { cursor: listCursor } : {}),
        });
        for (let i = 0; i < listing.keys.length; i += 50) {
          const records = await Promise.all(
            listing.keys.slice(i, i + 50).map((key) => env.MODELS.get(key.name, 'json')),
          );
          published.push(...records.filter(Boolean));
        }
        listCursor = listing.list_complete ? undefined : listing.cursor;
      } while (listCursor);
      catalog.items.push(...published);
      const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(
          catalog.version +
            published
              .map((m) => m.id)
              .sort()
              .join(','),
        ),
      );
      const version = Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, '0'),
      ).join('');
      const signature = JSON.stringify([q, tag, sort, limit, version]);
      let offset = 0;
      if (params.has('cursor')) {
        try {
          const c = JSON.parse(
            decodeURIComponent(atob(params.get('cursor').replace(/-/g, '+').replace(/_/g, '/'))),
          );
          if (c.signature !== signature || !Number.isInteger(c.offset) || c.offset < 0)
            throw Error();
          offset = c.offset;
        } catch {
          return reply({ error: 'Invalid or stale cursor; restart pagination' }, 400);
        }
      }
      const tags = [...new Set(catalog.items.flatMap((m) => m.tags || []))].sort();
      let items = catalog.items.filter(
        (m) =>
          (!tag || m.tags?.includes(tag)) &&
          (!q ||
            `${m.title} ${m.description || ''} ${(m.tags || []).join(' ')}`
              .toLowerCase()
              .includes(q)),
      );
      items.sort(
        sort === 'title'
          ? (a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id)
          : (a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id),
      );
      const total = items.length;
      if (offset > total) return reply({ error: 'Cursor is outside the catalog' }, 400);
      const page = items.slice(offset, offset + limit);
      const next = offset + page.length;
      const next_cursor =
        next < total
          ? btoa(encodeURIComponent(JSON.stringify({ offset: next, signature })))
              .replace(/\+/g, '-')
              .replace(/\//g, '_')
              .replace(/=+$/, '')
          : null;
      headers['Cache-Control'] = 'public, max-age=30';
      return reply({ items: page, next_cursor, total, tags });
    } catch (error) {
      console.error(error);
      return reply({ error: 'Unable to load models' }, 500);
    }
  },
};

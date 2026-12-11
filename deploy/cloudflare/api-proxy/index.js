/* global Headers, Response, URL, console, fetch */
/**
 * Thin reverse proxy for api.fondeo.store -> the Render web service.
 *
 * It exists so the API lives on the project's own hostname without a manual
 * DNS record, and so the panel keeps calling https://api.fondeo.store/v1.
 * Point UPSTREAM elsewhere (VPS + cloudflared tunnel) and the hostname stays.
 *
 * The Render instance is on the free plan: it stops when idle and needs about
 * a minute to boot. While it boots, Render's edge answers without CORS headers,
 * which the browser reports as a network failure. Synthesising a JSON 503 that
 * carries CORS turns that into a readable "server is starting" message, and the
 * cron trigger keeps the instance awake so it rarely happens at all.
 */

const ALLOWED_ORIGINS = new Set([
  'https://fondeo.store',
  'https://www.fondeo.store',
  'http://localhost:5173',
  'http://localhost:3000',
]);

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };

/** RFC 7230 hop-by-hop headers: they describe one connection, never the message. */
const HOP_BY_HOP = ['connection', 'keep-alive', 'te', 'trailer', 'transfer-encoding', 'upgrade'];

function stripHopByHop(headers) {
  // Read Connection first: it names extra fields that are hop-by-hop too.
  const named = (headers.get('connection') || '').split(',');
  for (const name of HOP_BY_HOP) headers.delete(name);
  for (const token of named) {
    const name = token.trim().toLowerCase();
    if (name) headers.delete(name);
  }
}

function corsHeaders(request) {
  const origin = request.headers.get('origin') || '';
  if (!ALLOWED_ORIGINS.has(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-credentials': 'true',
    'access-control-expose-headers': 'X-RateLimit-Limit,X-RateLimit-Remaining,X-RateLimit-Reset,Retry-After',
    vary: 'Origin',
  };
}

function wakingUp(request) {
  return new Response(
    JSON.stringify({
      statusCode: 503,
      code: 'API_WAKING_UP',
      title: 'Le serveur Fondeo démarre',
      detail:
        'L’API était en veille et redémarre. Réessayez dans une minute — aucune action n’a été enregistrée.',
    }),
    { status: 503, headers: { ...JSON_HEADERS, ...corsHeaders(request), 'cache-control': 'no-store' } },
  );
}

export default {
  async fetch(request, env) {
    const incoming = new URL(request.url);
    const upstream = new URL(env.UPSTREAM);
    upstream.pathname = incoming.pathname;
    upstream.search = incoming.search;

    const headers = new Headers(request.headers);
    stripHopByHop(headers);
    // The body is re-streamed, so the client's length no longer describes it:
    // keeping it lets a caller declare one length and send another.
    headers.delete('content-length');
    headers.set('host', upstream.host);
    // The client's own X-Forwarded-For / X-Real-IP are dropped: forwarding them
    // would let a caller pick both its rate-limit key and the IP written to the
    // audit log. Only the edge knows the real peer, so it sets the header itself.
    headers.delete('x-forwarded-for');
    headers.delete('x-real-ip');
    const clientIp = request.headers.get('cf-connecting-ip');
    if (clientIp) headers.set('x-forwarded-for', clientIp);
    // Marks the request as having gone through this Worker: the API refuses
    // calls that reach the Render origin directly without this token.
    if (env.ORIGIN_TOKEN) headers.set('x-origin-token', env.ORIGIN_TOKEN);
    else headers.delete('x-origin-token');

    const init = { method: request.method, headers, redirect: 'manual' };
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      init.body = request.body;
    }

    if (request.method === 'OPTIONS') {
      const response = await fetch(upstream.toString(), init).catch(() => null);
      if (response) return response;
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    let response;
    try {
      response = await fetch(upstream.toString(), init);
    } catch (error) {
      // The cause stays in the Worker log: a fetch failure can name the internal
      // host, and the caller only needs to know the API is starting.
      console.warn('upstream fetch failed', error);
      return wakingUp(request);
    }

    // 502/503 come from Render's edge before the instance is ready.
    if (response.status === 502 || response.status === 503) {
      return wakingUp(request);
    }

    // fetch() already decoded the body: passing these through would make the
    // browser try to decode it a second time.
    const out = new Headers(response.headers);
    out.delete('content-encoding');
    out.delete('content-length');

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: out,
    });
  },

  // Keeps the free Render instance from stopping (it sleeps after 15 idle
  // minutes). /health is liveness only, so it does not wake the Neon database.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      fetch(env.UPSTREAM + '/health', { headers: { 'user-agent': 'fondeo-keepalive' } })
        .then((r) => r.text())
        .catch(() => {}),
    );
  },
};

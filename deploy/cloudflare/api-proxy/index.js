/**
 * Thin reverse proxy for api.fondeo.store -> the Render web service.
 *
 * It exists so the API lives on the project's own hostname without a manual
 * DNS record, and so the panel keeps calling https://api.fondeo.store/v1.
 * Point UPSTREAM elsewhere (VPS + cloudflared tunnel) and the hostname stays.
 */
export default {
  async fetch(request, env) {
    const incoming = new URL(request.url);
    const upstream = new URL(env.UPSTREAM);
    upstream.pathname = incoming.pathname;
    upstream.search = incoming.search;

    const headers = new Headers(request.headers);
    headers.set('host', upstream.host);

    const init = { method: request.method, headers, redirect: 'manual' };
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      init.body = request.body;
    }

    const response = await fetch(upstream.toString(), init);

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
};

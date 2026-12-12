// Kobo Viewer relay: a stateless, read-only Cloudflare Worker.
//
// The KoboToolbox API sends no CORS headers, so a page on another origin cannot read it.
// This Worker forwards a small allowlist of GET requests to the EU server and adds CORS
// headers for the published page and localhost. It stores nothing and logs nothing.
//
// Deploy: paste this file into a new Worker in the Cloudflare dashboard (see README).
// Optional variable ALLOWED_ORIGINS: extra origins, comma separated.

export const KOBO_ORIGIN = 'https://eu.kobotoolbox.org';

// The published page: its GitHub Pages address and its public address (served by worker/site.js).
export const DEFAULT_ORIGINS = ['https://antoniotorres-clients.github.io', 'https://antoniotorres.eu'];

// Exact read-only endpoints. Everything else on the Kobo API is refused, including
// GET endpoints that hand out edit links (data/{id}/edit/, enketo/...).
const ALLOWED_PATHS = [
  /^\/api\/v2\/assets\/$/,
  /^\/api\/v2\/assets\/[A-Za-z0-9]+\/$/,
  /^\/api\/v2\/assets\/[A-Za-z0-9]+\/data\/$/,
];

const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

export function isAllowedPath(pathname) {
  return ALLOWED_PATHS.some((re) => re.test(pathname));
}

export function isAllowedOrigin(origin, env = {}) {
  if (!origin) return false;
  if (LOCAL_ORIGIN.test(origin)) return true;
  const extra = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return DEFAULT_ORIGINS.includes(origin) || extra.includes(origin);
}

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Accept',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function reply(status, message, origin) {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  if (origin) Object.assign(headers, corsHeaders(origin));
  return new Response(JSON.stringify({ error: message }), { status, headers });
}

export async function handle(request, env = {}) {
  const origin = request.headers.get('Origin');
  const allowedOrigin = isAllowedOrigin(origin, env) ? origin : null;
  if (!allowedOrigin) return reply(403, 'Origin not allowed', null);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(allowedOrigin) });
  }
  if (request.method !== 'GET') return reply(405, 'Only GET is allowed', allowedOrigin);

  const url = new URL(request.url);
  if (!isAllowedPath(url.pathname)) return reply(404, 'Endpoint not allowed', allowedOrigin);

  const auth = request.headers.get('Authorization') || '';
  if (!/^Token [A-Za-z0-9]+$/.test(auth)) return reply(401, 'Missing or malformed token', allowedOrigin);

  let upstream;
  try {
    upstream = await fetch(KOBO_ORIGIN + url.pathname + url.search, {
      method: 'GET',
      headers: { Authorization: auth, Accept: 'application/json' },
      redirect: 'manual',
    });
  } catch {
    return reply(502, 'KoboToolbox could not be reached', allowedOrigin);
  }

  const headers = new Headers(corsHeaders(allowedOrigin));
  headers.set('Content-Type', upstream.headers.get('Content-Type') || 'application/json');
  headers.set('Cache-Control', 'no-store');
  return new Response(upstream.body, { status: upstream.status, headers });
}

export default {
  fetch: (request, env) => handle(request, env),
};

// Kobo Viewer address proxy: a stateless Cloudflare Worker on antoniotorres.eu.
//
// GitHub Pages publishes the page at antoniotorres-clients.github.io/kobo-viewer/. This Worker, on the routes
// antoniotorres.eu/kobo-viewer and antoniotorres.eu/kobo-viewer/*, fetches the same path from there and returns
// it, so the browser keeps showing antoniotorres.eu. It only serves the public files of the page: Kobo and the AI
// providers are called by the browser directly, never through here. It stores nothing and logs nothing.
//
// Deploy: paste this file into a new Worker in the Cloudflare dashboard and add the two routes (see README).

export const PAGES_ORIGIN = 'https://antoniotorres-clients.github.io';
export const BASE = '/kobo-viewer';

// Request headers passed on, so that the browser cache keeps working. Nothing else (no cookies) is sent.
const FORWARDED = ['Accept', 'If-None-Match', 'If-Modified-Since'];

// The GitHub Pages address for a path under BASE, or null for anything else.
export function upstreamUrl(requestUrl) {
  const url = new URL(requestUrl);
  const { pathname } = url;
  if (pathname !== BASE && !pathname.startsWith(BASE + '/')) return null;
  return PAGES_ORIGIN + pathname + url.search;
}

// A redirect from GitHub Pages (such as /kobo-viewer to /kobo-viewer/) must stay on the public address.
export function publicLocation(location, publicOrigin) {
  if (!location) return location;
  if (location === PAGES_ORIGIN + BASE || location.startsWith(PAGES_ORIGIN + BASE + '/')) {
    return publicOrigin + location.slice(PAGES_ORIGIN.length);
  }
  return location;
}

function reply(status, message, extra = {}) {
  return new Response(message + '\n', {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
  });
}

export async function handle(request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return reply(405, 'Only GET and HEAD', { Allow: 'GET, HEAD' });

  const target = upstreamUrl(request.url);
  if (!target) return reply(404, 'Not found');

  const headers = {};
  for (const name of FORWARDED) {
    const value = request.headers.get(name);
    if (value) headers[name] = value;
  }

  let upstream;
  try {
    upstream = await fetch(target, { method: request.method, headers, redirect: 'manual' });
  } catch {
    return reply(502, 'The page could not be reached');
  }

  const out = new Headers(upstream.headers);
  out.delete('Set-Cookie');
  const location = out.get('Location');
  if (location) out.set('Location', publicLocation(location, new URL(request.url).origin));
  return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: out });
}

export default {
  fetch: (request) => handle(request),
};

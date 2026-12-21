// Keeps the old getworkdone.space app addresses working after the domain moved to this Pages project.
// Anything this site does not have itself (a 404 here), such as /svrdownload, /textindownload, /textin/*,
// /admin/downloads, /podcastlab and the apps' /api/* calls, is passed through to the old "getworkdone" Worker.
// Only the paths listed in _routes.json (written by scripts/build.js) run this code.
const LEGACY_ORIGIN = 'https://getworkdone.cvwow.workers.dev';

// Old marketing pages that were removed on purpose: never bring them back from the old Worker.
const REMOVED = [/^\/(services|process|systems|project-gallery)(\/|$)/];

export async function onRequest(context) {
  const { request, next, env } = context;
  const url = new URL(request.url);
  const origin = env.LEGACY_ORIGIN || LEGACY_ORIGIN;
  if (REMOVED.some((re) => re.test(url.pathname))) return next();

  const hasBody = !['GET', 'HEAD'].includes(request.method);
  const body = hasBody ? await request.clone().arrayBuffer() : undefined;

  const res = await next();
  if (res.status !== 404) return res;

  const headers = new Headers(request.headers);
  headers.set('X-Forwarded-Host', url.host);
  headers.delete('host');
  const upstream = await fetch(origin + url.pathname + url.search, {
    method: request.method, headers, body, redirect: 'manual',
  });
  // If the old Worker has nothing either, show this site's own 404 page.
  if (upstream.status === 404 && request.method === 'GET' && (request.headers.get('accept') || '').includes('text/html')) return res;

  const out = new Response(upstream.body, upstream);
  // Keep redirects on this address rather than the workers.dev one.
  const loc = out.headers.get('location');
  if (loc && loc.startsWith(origin)) out.headers.set('location', loc.slice(origin.length) || '/');
  return out;
}

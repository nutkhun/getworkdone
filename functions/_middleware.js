import { useHosted, showHosted } from '../lib/cf/hosted-apps.mjs';

// Keeps the old getworkdone.space app addresses working after the domain moved to this Pages project.
// Anything this site does not have itself (a 404 here), such as /svrdownload, /textindownload, /textin/*,
// /admin/downloads, /podcastlab and the apps' /api/* calls, is passed through to the old "getworkdone" Worker.
// Only the paths listed in _routes.json (written by scripts/build.js) run this code.
const LEGACY_ORIGIN = 'https://getworkdone.cvwow.workers.dev';

// Old marketing pages that were removed on purpose: never bring them back from the old Worker.
const REMOVED = [/^\/(services|process|systems|project-gallery)(\/|$)/];

// SVR and TEXTIN: after the sign-in the download starts by itself (public/dl-now.js); their pages said to open the
// email first. The newest installers may be hosted here (lib/cf/hosted-apps.mjs).
const DOWNLOAD_PAGE = /^\/(svr|textin)download\/?$/;
const WORDS = [
  ['Your download link arrives in your Gmail', 'Downloads right after you sign in. We email you the link too'],
  ['ลิงก์ดาวน์โหลดส่งตรงเข้า Gmail ของคุณ', 'ล็อกอินแล้วโหลดได้ทันที และเราส่งลิงก์เข้า Gmail ให้ด้วย'],
  ['<span class="l-en">Open the email</span>', '<span class="l-en">It downloads right away</span>'],
  ['<span class="l-th">เปิดอีเมล</span>', '<span class="l-th">ดาวน์โหลดทันที</span>'],
];
async function downloadPage(res, app) {
  let html = await res.text();
  if (useHosted(app, html)) html = showHosted(app, html);
  for (const [was, now] of WORDS) html = html.replaceAll(was, now);
  html = html.replace('</body>', '<script src="/dl-now.js"></script></body>');
  const headers = new Headers(res.headers);
  for (const h of ['content-length', 'content-encoding', 'etag']) headers.delete(h);
  return new Response(html, { status: res.status, headers });
}

export async function onRequest(context) {
  const { request, next, env } = context;
  const url = new URL(request.url);
  const origin = env.LEGACY_ORIGIN || LEGACY_ORIGIN;
  if (REMOVED.some((re) => re.test(url.pathname))) return next();

  const hasBody = !['GET', 'HEAD'].includes(request.method);
  const body = hasBody ? await request.clone().arrayBuffer() : undefined;

  const res = await next();
  // Pages answers 404 to a GET for something it does not have, but 405 to a POST (or PUT, DELETE...).
  // Both mean this site does not own the address, so pass both through. Otherwise app sign-in calls never reach the old Worker.
  const notOurs = res.status === 404 || (hasBody && res.status === 405);
  if (!notOurs) return res;

  const headers = new Headers(request.headers);
  headers.set('X-Forwarded-Host', url.host);
  headers.delete('host');
  const upstream = await fetch(origin + url.pathname + url.search, {
    method: request.method, headers, body, redirect: 'manual',
  });
  // If the old Worker has nothing either, show this site's own 404 page.
  if (upstream.status === 404 && request.method === 'GET' && (request.headers.get('accept') || '').includes('text/html')) return res;

  const app = (url.pathname.match(DOWNLOAD_PAGE) || [])[1];
  if (app && request.method === 'GET' && upstream.status === 200 && (upstream.headers.get('content-type') || '').includes('text/html')) return downloadPage(upstream, app);

  const out = new Response(upstream.body, upstream);
  // Keep redirects on this address rather than the workers.dev one.
  const loc = out.headers.get('location');
  if (loc && loc.startsWith(origin)) out.headers.set('location', loc.slice(origin.length) || '/');
  return out;
}

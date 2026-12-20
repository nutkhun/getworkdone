// POST /api/status  { urls: ["https://promptcut.getworkdone.space/admin", ...] }
// Admin only. Checks each address from the server (browsers can't, because of CORS)
// and returns its HTTP status and response time. Only getworkdone.space addresses
// (or hosts listed in the STATUS_HOSTS variable) are checked, so this can't be used
// to probe arbitrary sites.
import { json, requireAdmin } from '../../lib/cf/shared.mjs';

const MAX_URLS = 40;
const TIMEOUT_MS = 8000;

function allowed(host, env) {
  const extra = String(env.STATUS_HOSTS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return host === 'getworkdone.space' || host.endsWith('.getworkdone.space') || extra.includes(host);
}

async function check(url) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      headers: { 'User-Agent': 'getworkdone-admin-status' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    res.body?.cancel();
    return { url, status: res.status, ms: Date.now() - t0, location: res.headers.get('Location') || undefined };
  } catch (e) {
    return { url, status: 0, ms: Date.now() - t0, error: e.name === 'TimeoutError' ? 'timed out' : 'unreachable' };
  }
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;
  const body = await request.json().catch(() => null);
  const urls = [...new Set(Array.isArray(body?.urls) ? body.urls : [])].slice(0, MAX_URLS);
  const results = await Promise.all(urls.map(async (u) => {
    let parsed;
    try { parsed = new URL(u); } catch { return { url: u, status: 0, error: 'invalid address' }; }
    if (parsed.protocol !== 'https:' || !allowed(parsed.hostname.toLowerCase(), env)) return { url: u, status: 0, error: 'not checked (outside getworkdone.space)' };
    return { ...(await check(parsed.href)), url: u };
  }));
  return json({ results, checkedAt: new Date().toISOString() });
}

// Helpers shared by the Cloudflare Pages Functions in /functions.
export const DEFAULT_REPO = 'nutkhun/getworkdone';

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
}

const verified = new Map(); // sha256(token) -> { login, until }

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Admin = anyone whose GitHub token can push to the site's repository.
export async function requireAdmin(request, env) {
  const m = (request.headers.get('Authorization') || '').match(/^Bearer\s+(\S+)$/);
  if (!m) return { error: json({ error: 'Sign in required' }, 401) };
  const key = await sha256(m[1]);
  const hit = verified.get(key);
  if (hit && hit.until > Date.now()) return { login: hit.login };
  const repo = env.GITHUB_REPO || DEFAULT_REPO;
  const res = await fetch(`https://api.github.com/repos/${repo}`, {
    headers: { Authorization: `Bearer ${m[1]}`, Accept: 'application/vnd.github+json', 'User-Agent': 'getworkdone-admin' },
  });
  if (!res.ok) return { error: json({ error: 'Your GitHub token is not valid for this site.' }, 401) };
  const data = await res.json();
  if (!data.permissions || !data.permissions.push) return { error: json({ error: 'Your GitHub account does not have write access to this site.' }, 403) };
  verified.set(key, { login: 'admin', until: Date.now() + 5 * 60e3 });
  return { login: 'admin' };
}

export function noKv(env) {
  return env.MESSAGES ? null : json({ error: 'Message storage is not set up yet: add a KV namespace binding named MESSAGES to the Cloudflare Pages project.' }, 503);
}

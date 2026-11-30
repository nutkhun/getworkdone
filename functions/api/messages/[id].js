// PATCH /api/messages/:id  { read: true|false }   DELETE /api/messages/:id   (admins only)
import { json, requireAdmin, noKv } from '../../../lib/cf/shared.mjs';

async function guard(request, env, id) {
  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;
  const missing = noKv(env);
  if (missing) return missing;
  if (!/^msg:[\w:-]+$/.test(id)) return json({ error: 'Not found' }, 404);
  return null;
}

export async function onRequestPatch({ request, env, params }) {
  const id = decodeURIComponent(params.id);
  const bad = await guard(request, env, id);
  if (bad) return bad;
  const v = await env.MESSAGES.get(id, 'json');
  if (!v) return json({ error: 'Not found' }, 404);
  const body = await request.json().catch(() => ({}));
  v.read = !!body.read;
  await env.MESSAGES.put(id, JSON.stringify(v), { metadata: { read: v.read } });
  return json({ ok: true });
}

export async function onRequestDelete({ request, env, params }) {
  const id = decodeURIComponent(params.id);
  const bad = await guard(request, env, id);
  if (bad) return bad;
  await env.MESSAGES.delete(id);
  return json({ ok: true });
}

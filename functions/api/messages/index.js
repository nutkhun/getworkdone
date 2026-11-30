// GET /api/messages: list contact-form messages (admins only).
import { json, requireAdmin, noKv } from '../../../lib/cf/shared.mjs';

export async function onRequestGet({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;
  const missing = noKv(env);
  if (missing) return missing;
  const list = await env.MESSAGES.list({ prefix: 'msg:', limit: 200 });
  const items = await Promise.all(list.keys.map(async (k) => {
    const v = await env.MESSAGES.get(k.name, 'json');
    return v && { id: k.name, ...v };
  }));
  return json(items.filter(Boolean));
}

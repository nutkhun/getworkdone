// POST /api/contact: store an enquiry from the website's contact form in KV.
import { json } from '../../lib/cf/shared.mjs';

export async function onRequestPost({ request, env }) {
  let b;
  try { b = await request.json(); } catch { return json({ error: 'Invalid request' }, 400); }
  if (b.website) return json({ ok: true }); // honeypot field: silently drop bots
  if (!env.MESSAGES) return json({ error: 'The form is not available right now. Please email us instead.' }, 503);

  const clean = (v, n) => String(v || '').trim().slice(0, n);
  const msg = { name: clean(b.name, 200), company: clean(b.company, 200), email: clean(b.email, 200), phone: clean(b.phone, 60), message: clean(b.message, 5000) };
  if (!msg.name || !msg.message || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(msg.email)) {
    return json({ error: 'Please fill in your name, a valid email and a message.' }, 400);
  }

  // At most 5 messages per hour from one IP.
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const rlKey = `rl:${ip}:${new Date().toISOString().slice(0, 13)}`;
  const count = Number(await env.MESSAGES.get(rlKey)) || 0;
  if (count >= 5) return json({ error: 'Too many messages. Please email us instead.' }, 429);
  await env.MESSAGES.put(rlKey, String(count + 1), { expirationTtl: 3600 });

  const now = Date.now();
  const id = `msg:${String(9999999999999 - now).padStart(13, '0')}:${crypto.randomUUID()}`; // newest first
  const record = { ...msg, receivedAt: new Date(now).toISOString(), read: false };
  await env.MESSAGES.put(id, JSON.stringify(record), { metadata: { read: false } });
  return json({ ok: true });
}

// Sends the "here is your download" email. Pages Functions can't send email themselves, so
// functions/api/download-auth.js calls this Worker through a service binding (MAILER).
// It has no public address. Publish it with: npx wrangler deploy -c workers/download-mail/wrangler.jsonc
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function letter({ name, app, version, files, page, help }) {
  const what = `${app}${version ? ` ${version}` : ''}`;
  const hi = name ? `Hi ${name},` : 'Hi,';
  const lines = files.map((f) => `${f.label}${f.size ? ` (${f.size})` : ''}: ${f.url}`);
  const text = [hi, '', `Here is ${what}. ลิงก์ดาวน์โหลดของคุณ:`, '', ...lines, '', ...(help ? [help, ''] : []), `Newest version, any time: ${page}`, '', 'You get this because you signed in on getworkdone.space to download it.'].join('\n');
  const font = "font-family:'Segoe UI',Helvetica,Arial,sans-serif;";
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;background:#04080e"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#04080e"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px"><tr><td bgcolor="#0b1623" style="${font}border-radius:20px;padding:30px 26px;color:#eef4fb">
<p style="margin:0 0 6px;font-size:16px">${esc(hi)}</p><h1 style="margin:0 0 6px;font-size:26px;line-height:1.3;color:#fff">Here is ${esc(what)}</h1>
<p style="margin:0 0 22px;font-size:15px;color:#9db3c9">ลิงก์ดาวน์โหลดของคุณ</p>
${files.map((f) => `<p style="margin:0 0 12px"><a href="${esc(f.url)}" style="${font}display:block;text-align:center;background:#3d9bff;color:#03101f;text-decoration:none;font-weight:700;font-size:16px;padding:14px 20px;border-radius:12px">${esc(f.label)}${f.size ? ` · ${esc(f.size)}` : ''}</a></p>`).join('')}
${help ? `<p style="margin:18px 0 0;font-size:14px;line-height:1.6;color:#9db3c9">${esc(help)}</p>` : ''}
<p style="margin:18px 0 0;font-size:14px;line-height:1.6;color:#9db3c9">Newest version, any time: <a href="${esc(page)}" style="color:#7fc0ff">${esc(page)}</a></p>
</td></tr><tr><td style="${font}padding:18px 4px;font-size:12px;line-height:1.6;color:#7d92a8">You get this because you signed in on getworkdone.space to download it.</td></tr></table></td></tr></table></body></html>`;
  return { subject: `Your ${what} download`, text, html };
}

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response('Not found', { status: 404 });
    const m = await request.json();
    try {
      await env.EMAIL.send({ from: { email: env.MAIL_FROM, name: 'getworkdone' }, to: m.to, ...letter(m) });
      return Response.json({ ok: true });
    } catch (e) {
      console.error('download mail', e.code || '', e.message);   // (never the address)
      return Response.json({ ok: false }, { status: 502 });
    }
  },
};

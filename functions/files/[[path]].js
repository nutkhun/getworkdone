// GET /files/<app>/<file>: the installers, from the R2 bucket "getworkdone-downloads" (binding DOWNLOADS).
// Supports resuming a broken download (Range).
export async function onRequestGet({ request, params, env }) {
  const key = [].concat(params.path || []).map(decodeURIComponent).join('/');
  if (!key || !env.DOWNLOADS) return new Response('Not found', { status: 404 });
  const ranged = request.headers.has('range');
  let obj;
  try {
    obj = await env.DOWNLOADS.get(key, ranged ? { range: request.headers } : undefined);
  } catch {
    return new Response('Range not satisfiable', { status: 416 });
  }
  if (!obj) return new Response('Not found', { status: 404 });
  const headers = headersFor(obj, key);
  let status = 200, length = obj.size;
  if (ranged && obj.range) {
    const r = obj.range;
    const tail = r.suffix !== undefined;   // (all three names can be there, undefined)
    const start = tail ? Math.max(0, obj.size - r.suffix) : r.offset || 0;
    length = tail ? obj.size - start : Math.min(r.length ?? obj.size - start, obj.size - start);
    if (length < obj.size) { status = 206; headers.set('Content-Range', `bytes ${start}-${start + length - 1}/${obj.size}`); }
  }
  headers.set('Content-Length', String(length));
  return new Response(obj.body, { status, headers });
}

export async function onRequestHead({ params, env }) {
  const key = [].concat(params.path || []).map(decodeURIComponent).join('/');
  const obj = key && env.DOWNLOADS ? await env.DOWNLOADS.head(key) : null;
  if (!obj) return new Response(null, { status: 404 });
  const headers = headersFor(obj, key);
  headers.set('Content-Length', String(obj.size));
  return new Response(null, { headers });
}

function headersFor(obj, key) {
  const name = key.split('/').pop().replace(/[^\w.() -]/g, '_');
  const headers = new Headers({
    'Content-Type': /\.apk$/i.test(name) ? 'application/vnd.android.package-archive' : 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${name}"`,
    'Accept-Ranges': 'bytes', ETag: obj.httpEtag, 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff',
  });
  return headers;
}

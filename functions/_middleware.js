// Passes the previous app's paths (download pages, SVR/TEXTIN admins, Podcast Lab)
// through to it; everything else is handled by this site. See lib/cf/legacy.mjs.
import { isLegacy, proxyLegacy } from '../lib/cf/legacy.mjs';

export async function onRequest(context) {
  const { pathname } = new URL(context.request.url);
  if (isLegacy(pathname)) return proxyLegacy(context.request, context.env);
  return context.next();
}

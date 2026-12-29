// Builds the whole site into dist/ for Cloudflare Pages:
//   dist/<page>/index.html   static pages rendered from data/content.json
//   dist/admin/              the admin dashboard (talks to GitHub from the browser)
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { renderPage, render404 } = require('../lib/render');
const pkg = require('../package.json');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'dist');
const cfg = { repo: pkg.gwd.repo, branch: pkg.gwd.branch, siteUrl: pkg.gwd.siteUrl.replace(/\/$/, '') };
const content = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/content.json'), 'utf8'));

fs.rmSync(OUT, { recursive: true, force: true });
const skipHidden = (src) => !path.basename(src).startsWith('.');
fs.cpSync(path.join(ROOT, 'public'), OUT, { recursive: true, filter: skipHidden });

// Browsers keep site.css / site.js for hours. A version taken from the file's content makes them
// fetch the new one together with the new page.
const stamp = (html) => html.replace(/"\/(site\.(?:css|js))"/g, (_, f) =>
  `"/${f}?v=${crypto.createHash('sha256').update(fs.readFileSync(path.join(OUT, f))).digest('hex').slice(0, 10)}"`);

// Pages
const pages = content.pages.filter((p) => p.published);
for (const page of pages) {
  fs.mkdirSync(path.join(OUT, page.slug), { recursive: true });
  fs.writeFileSync(path.join(OUT, page.slug, 'index.html'), stamp(renderPage(content, page, { path: `/${page.slug}` })));
}
fs.writeFileSync(path.join(OUT, '404.html'), stamp(render404(content)));
fs.writeFileSync(path.join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages.map((p) => `<url><loc>${cfg.siteUrl}/${p.slug}</loc></url>`).join('')}</urlset>\n`);
fs.writeFileSync(path.join(OUT, 'robots.txt'), `User-agent: *\nDisallow: /admin\nDisallow: /api\nSitemap: ${cfg.siteUrl}/sitemap.xml\n`);

// Admin
fs.cpSync(path.join(ROOT, 'admin'), path.join(OUT, 'admin'), { recursive: true, filter: skipHidden });
fs.mkdirSync(path.join(OUT, 'admin/lib'), { recursive: true });
for (const f of ['render.js', 'schemas.js']) fs.copyFileSync(path.join(ROOT, 'lib', f), path.join(OUT, 'admin/lib', f));
fs.writeFileSync(path.join(OUT, 'admin/config.js'), `window.GWD_CONFIG = ${JSON.stringify(cfg)};\n`);

// Which addresses run the Pages Functions. Besides this site's own /api/*, the old app addresses are
// listed so functions/_middleware.js can pass them through to the old getworkdone Worker.
fs.writeFileSync(path.join(OUT, '_routes.json'), JSON.stringify({
  version: 1,
  include: ['/api/*', '/files/*', '/svrdownload', '/svrdownload/*', '/textindownload', '/textindownload/*', '/textin/*', '/svr/*', '/download/*',
    '/admin/downloads', '/admin/downloads/*', '/admin/textin', '/admin/textin/*', '/podcastlab', '/podcastlab/*', '/podcast', '/podcast/*', '/podcast-icons/*'],
  exclude: ['/download/', '/download/index.html'],
}, null, 2));

// Cloudflare Pages headers
fs.writeFileSync(path.join(OUT, '_headers'), `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: SAMEORIGIN
/admin/*
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  Cache-Control: no-store
  X-Robots-Tag: noindex
/uploads/*
  Content-Security-Policy: default-src 'none'; img-src 'self'; style-src 'unsafe-inline'
  Cache-Control: public, max-age=86400
`);

console.log(`Built ${pages.length} pages + admin into dist/ (repo ${cfg.repo}, ${cfg.siteUrl})`);

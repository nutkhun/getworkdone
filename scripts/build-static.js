// Render every published page to static HTML in dist/ (for GitHub Pages).
'use strict';
const fs = require('fs');
const path = require('path');
const { renderPage, render404 } = require('../lib/render');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'dist');
const SITE_URL = (process.env.SITE_URL || 'https://getworkdone.space').replace(/\/$/, '');
const file = fs.existsSync(path.join(ROOT, 'data/content.json')) ? 'data/content.json' : 'data/seed.json';
const content = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'public'), OUT, { recursive: true, filter: (src) => !path.basename(src).startsWith('.') });

const pages = content.pages.filter((p) => p.published);
for (const page of pages) {
  const dir = path.join(OUT, page.slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), renderPage(content, page, { path: `/${page.slug}` }));
}
fs.writeFileSync(path.join(OUT, '404.html'), render404(content));
fs.writeFileSync(path.join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages.map((p) => `<url><loc>${SITE_URL}/${p.slug}</loc></url>`).join('')}</urlset>\n`);
fs.writeFileSync(path.join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml\n`);
fs.writeFileSync(path.join(OUT, 'CNAME'), `${new URL(SITE_URL).host}\n`);
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');

if (!content.settings?.contactEndpoint) console.warn('Note: settings.contactEndpoint is empty, so the contact form has no server to send to on GitHub Pages.');
console.log(`Built ${pages.length} pages from ${file} into dist/ for ${SITE_URL}`);

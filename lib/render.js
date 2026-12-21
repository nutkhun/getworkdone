// Renders the public website from content JSON. Runs in Node (build) and in the browser (admin preview).
(function (root) {
'use strict';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Only allow safe link schemes.
function href(v) {
  const s = String(v ?? '').trim();
  if (!s) return '#';
  if (/^(https?:|mailto:|tel:|\/|#)/i.test(s)) return esc(s);
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return '#';
  return esc(s);
}
const isExternal = (v) => /^https?:/i.test(String(v || ''));
const linkAttrs = (v) => `href="${href(v)}"${isExternal(v) ? ' target="_blank" rel="noopener"' : ''}`;

function paragraphs(text) {
  return String(text ?? '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
}
const cssVal = (v) => String(v ?? '').replace(/[;{}<>]/g, '');
const fontFamily = (f) => String(f || '').replace(/[^\w\s-]/g, '').trim();

function buttons(list = []) {
  if (!list.length) return '';
  return `<div class="btns">${list.filter((b) => b.label).map((b) =>
    `<a class="btn btn-${b.style === 'secondary' ? 'secondary' : 'primary'}" ${linkAttrs(b.href)}>${esc(b.label)}</a>`).join('')}</div>`;
}

function intro(d, cls = '') {
  const label = [d.number, d.eyebrow].filter(Boolean).map(esc).join('<span class="dot">·</span>');
  return `<header class="sec-head ${cls}">
    ${label ? `<div class="eyebrow">${label}</div>` : ''}
    ${d.heading ? `<h2>${esc(d.heading)}</h2>` : ''}
    ${d.body ? `<div class="lead">${paragraphs(d.body)}</div>` : ''}
  </header>`;
}

const img = (src, alt, cls = '') => (src ? `<img class="${cls}" src="${href(src)}" alt="${esc(alt)}" loading="lazy">` : '');

let ctx = { contactEndpoint: '/api/contact' };

const R = {
  hero: (d, i) => `<section class="hero${d.image ? ' has-img' : ''}">
    <div class="wrap hero-grid"><div>
      ${d.eyebrow ? `<div class="eyebrow">${esc(d.eyebrow)}</div>` : ''}
      ${i === 0 ? `<h1>${esc(d.heading)}</h1>` : `<h2 class="h1">${esc(d.heading)}</h2>`}
      ${d.body ? `<div class="lead">${paragraphs(d.body)}</div>` : ''}
      ${buttons(d.buttons)}
      ${d.tagline ? `<p class="tagline">${esc(d.tagline)}</p>` : ''}
    </div>${img(d.image, d.heading, 'hero-img')}</div></section>`,

  cards: (d) => `<section><div class="wrap">${intro(d)}
    <div class="grid cols-${Number(d.columns) || 3}">${(d.items || []).map((c, n) => {
      const inner = `${img(c.image, c.title, 'card-img')}<span class="card-n">${String(n + 1).padStart(2, '0')}</span><h3>${esc(c.title)}</h3>${paragraphs(c.body)}`;
      return c.href ? `<a class="card card-link" ${linkAttrs(c.href)}>${inner}</a>` : `<article class="card">${inner}</article>`;
    }).join('')}</div>${buttons(d.buttons)}</div></section>`,

  downloads: (d) => `<section class="dl-sec${d.heading || d.eyebrow || d.number || d.body ? '' : ' dl-tight'}"><div class="wrap">${d.heading || d.eyebrow || d.number || d.body ? intro(d) : ''}
    <div class="dl-list">${(d.items || []).filter((x) => x.name).map((x) => `<article class="dl-item">
      ${x.icon ? `<img class="dl-icon" src="${href(x.icon)}" alt="${esc(x.name)} logo" width="72" height="72" loading="lazy">` : `<span class="dl-icon dl-icon-blank" aria-hidden="true">${esc(String(x.name).slice(0, 2))}</span>`}
      <div class="dl-info">
        <h3>${esc(x.name)}${x.badge ? ` <span class="dl-badge">${esc(x.badge)}</span>` : ''}</h3>
        ${paragraphs(x.body)}
        ${(x.platforms || []).filter(Boolean).length ? `<ul class="dl-platforms">${x.platforms.filter(Boolean).map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
      </div>
      ${x.href ? `<a class="btn btn-primary dl-btn" ${linkAttrs(x.href)}>${esc(x.buttonLabel || 'Download')}</a>` : ''}
    </article>`).join('')}</div>
    ${d.note ? `<div class="dl-note">${paragraphs(d.note)}</div>` : ''}</div></section>`,

  steps: (d) => `<section><div class="wrap">${intro(d)}
    <ol class="steps">${(d.items || []).map((s, n) =>
      `<li><span class="step-n">${String(n + 1).padStart(2, '0')}</span><h3>${esc(s.title)}</h3>${paragraphs(s.body)}</li>`).join('')}</ol></div></section>`,

  tabs: (d) => `<section><div class="wrap">${intro(d)}
    <div class="tabs" data-tabs>
      <div class="tab-list" role="tablist">${(d.tabs || []).map((t, n) =>
        `<button role="tab" aria-selected="${n === 0}" data-tab="${n}">${esc(t.label)}</button>`).join('')}</div>
      ${(d.tabs || []).map((t, n) => `<div class="tab-panel" role="tabpanel" data-panel="${n}"${n ? ' hidden' : ''}>
        <div class="panel-top"><h3>${esc(t.title)}</h3>
          <div class="mini-stats">${(t.stats || []).map((s) => `<div><b>${esc(s.value)}</b><span>${esc(s.label)}</span></div>`).join('')}</div></div>
        <ol class="flow">${(t.steps || []).map((s, k) =>
          `<li data-step="${k}"><span class="flow-n">${String(k + 1).padStart(2, '0')}</span><b>${esc(s.title)}</b><p>${esc(s.body)}</p></li>`).join('')}</ol>
      </div>`).join('')}
    </div></div></section>`,

  comparison: (d) => `<section><div class="wrap">${intro(d)}
    <div class="compare">
      <div class="cmp cmp-a"><h3>${esc(d.left?.title)}</h3><p>${esc(d.left?.subtitle)}</p></div>
      <div class="cmp-vs">→</div>
      <div class="cmp cmp-b"><h3>${esc(d.right?.title)}</h3><p>${esc(d.right?.subtitle)}</p></div>
    </div>${d.closing ? `<p class="closing">${esc(d.closing)}</p>` : ''}</div></section>`,

  stats: (d) => `<section class="tight"><div class="wrap"><dl class="stats">${(d.items || []).map((s) =>
    `<div><dt>${esc(s.label)}</dt><dd>${esc(s.value)}</dd></div>`).join('')}</dl></div></section>`,

  chips: (d) => `<section class="tight"><div class="wrap">${d.heading ? `<h2 class="small-h">${esc(d.heading)}</h2>` : ''}
    <ul class="chips">${(d.items || []).map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div></section>`,

  list: (d) => `<section><div class="wrap">${intro(d)}
    <ul class="checks">${(d.items || []).map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div></section>`,

  text: (d) => `<section><div class="wrap text-block${d.image ? ' with-img' : ''}">
    <div>${intro({ eyebrow: d.eyebrow, heading: d.heading })}<div class="prose">${paragraphs(d.body)}</div></div>
    ${img(d.image, d.heading, 'text-img')}</div></section>`,

  filterGrid: (d) => {
    const cats = [...new Set((d.items || []).map((i) => i.category).filter(Boolean))];
    return `<section><div class="wrap">${d.heading ? intro({ heading: d.heading }) : ''}
      <div data-filter>
        <div class="filters">${[d.allLabel || 'All', ...cats].map((c, n) =>
          `<button data-cat="${n ? esc(c) : '*'}" aria-pressed="${n === 0}">${esc(c)}</button>`).join('')}</div>
        <div class="grid cols-3">${(d.items || []).map((c) => `<article class="card" data-item-cat="${esc(c.category)}">
          <span class="card-tag">${esc(c.category)}</span><h3>${esc(c.title)}</h3>${paragraphs(c.body)}
          ${c.href ? `<a class="more" ${linkAttrs(c.href)}>${esc(d.linkLabel || 'View details →')}</a>` : ''}</article>`).join('')}</div>
      </div></div></section>`;
  },

  gallery: (d) => `<section><div class="wrap">${d.heading ? intro({ heading: d.heading }) : ''}
    <div class="grid cols-3">${(d.items || []).map((p) => {
      const inner = `<div class="shot">${p.image ? img(p.image, p.title) : `<span>${esc(p.tag || p.title)}</span>`}</div>
        ${p.tag ? `<span class="card-tag">${esc(p.tag)}</span>` : ''}<h3>${esc(p.title)}</h3>${paragraphs(p.body)}`;
      return p.href ? `<a class="card proj card-link" ${linkAttrs(p.href)}>${inner}</a>` : `<article class="card proj">${inner}</article>`;
    }).join('')}</div></div></section>`,

  cta: (d) => `<section><div class="wrap"><div class="cta">
    <h2>${esc(d.heading)}</h2>${d.body ? paragraphs(d.body) : ''}${buttons(d.buttons)}
    ${d.note ? `<p class="note">${esc(d.note)}</p>` : ''}</div></div></section>`,

  contact: (d) => `<section class="hero"><div class="wrap contact-grid">
    <div>${d.eyebrow ? `<div class="eyebrow">${esc(d.eyebrow)}</div>` : ''}<h1>${esc(d.heading)}</h1>
      ${d.body ? `<div class="lead">${paragraphs(d.body)}</div>` : ''}
      <ul class="contact-lines">
        ${d.email ? `<li><span>Email</span><a href="mailto:${esc(d.email)}">${esc(d.email)}</a></li>` : ''}
        ${d.phone ? `<li><span>Phone</span><a href="tel:${esc(String(d.phone).replace(/[^\d+]/g, ''))}">${esc(d.phone)}</a></li>` : ''}
      </ul></div>
    ${d.formEnabled ? `<form class="form" data-contact data-endpoint="${esc(ctx.contactEndpoint)}" data-success="${esc(d.successMessage)}">
      <label>Name<input name="name" required maxlength="200" autocomplete="name"></label>
      <label>Company<input name="company" maxlength="200" autocomplete="organization"></label>
      <label>Email<input name="email" type="email" required maxlength="200" autocomplete="email"></label>
      <label>Phone<input name="phone" maxlength="60" autocomplete="tel"></label>
      <label class="full">What is slowing your team down?<textarea name="message" rows="6" required maxlength="5000"></textarea></label>
      <input name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
      <button class="btn btn-primary" type="submit">${esc(d.submitLabel || 'Send')}</button>
      <p class="form-status" role="status"></p>
    </form>` : ''}</div></section>`,

  html: (d) => `<section><div class="wrap">${d.html || ''}</div></section>`,
};

function renderSection(s, i) {
  const fn = R[s.type];
  if (!fn || s.hidden) return '';
  const id = s.id ? ` id="${esc(s.id)}"` : '';
  return fn(s.data || {}, i).replace(/^<section/, `<section${id} data-type="${esc(s.type)}"`);
}

function layout(content, page, body, { preview = false, path = '/', extraHead = '', extraBody = '' } = {}) {
  const s = content.settings || {};
  const t = s.theme || {};
  const nav = content.nav || { items: [] };
  const f = content.footer || {};
  const title = page.seoTitle || (page.slug ? `${page.title} — ${s.siteName}` : s.defaultSeoTitle || s.siteName);
  const desc = page.seoDescription || s.defaultSeoDescription || '';
  const fonts = [...new Set([fontFamily(t.fontHeading), fontFamily(t.fontBody)].filter(Boolean))];
  const fontLink = fonts.length ? `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?${fonts.map((n) => `family=${encodeURIComponent(n).replace(/%20/g, '+')}:wght@400;500;600;700`).join('&')}&display=swap">` : '';
  const isActive = (h) => (h === '/' ? path === '/' : path === h || path.startsWith(`${h}/`));

  return `<!doctype html>
<html lang="${esc(s.language || 'en')}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${extraHead}
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
${s.favicon ? `<link rel="icon" href="${href(s.favicon)}">` : ''}<link rel="apple-touch-icon" href="/apple-touch-icon.png">
${fontLink}
<link rel="stylesheet" href="/site.css">
<style>:root{
  --bg:${cssVal(t.background)};--surface:${cssVal(t.surface)};--text:${cssVal(t.text)};--muted:${cssVal(t.muted)};
  --accent:${cssVal(t.accent)};--accent-text:${cssVal(t.accentText)};--border:${cssVal(t.border)};--radius:${cssVal(t.radius)};
  --font-h:'${fontFamily(t.fontHeading)}',system-ui,sans-serif;--font-b:'${fontFamily(t.fontBody)}',system-ui,sans-serif;}
${s.customCss || ''}</style>
${preview ? '' : s.headScripts || ''}
</head>
<body>
${s.announcement?.enabled && s.announcement.text ? `<div class="announce">${s.announcement.link ? `<a ${linkAttrs(s.announcement.link)}>${esc(s.announcement.text)}</a>` : esc(s.announcement.text)}</div>` : ''}
<header class="site-head"><div class="wrap head-row">
  <a class="logo" href="/">${s.logo ? `<img src="${href(s.logo)}" alt="" width="28" height="28">` : ''}<span>${esc(s.siteName)}</span></a>
  <button class="menu-btn" aria-expanded="false" aria-controls="site-nav" aria-label="Menu"><span></span><span></span></button>
  <nav id="site-nav" class="site-nav">
    <ul>${(nav.items || []).filter((n) => !n.hidden).map((n) => `<li><a ${linkAttrs(n.href)}${isActive(n.href) ? ' aria-current="page"' : ''}>${esc(n.label)}</a></li>`).join('')}</ul>
    ${nav.cta?.label ? `<a class="btn btn-primary btn-sm" ${linkAttrs(nav.cta.href)}>${esc(nav.cta.label)}</a>` : ''}
  </nav>
</div></header>
<main>${body}</main>
<footer class="site-foot"><div class="wrap">
  <div class="foot-grid">
    <div class="foot-brand">
      <a class="logo" href="/">${s.logo ? `<img src="${href(s.logo)}" alt="" width="28" height="28">` : ''}<span>${esc(s.siteName)}</span></a>
      ${f.tagline ? `<p>${esc(f.tagline)}</p>` : ''}
      <p class="foot-contact">${[f.contactName && esc(f.contactName),
        f.phone && `<a href="tel:${esc(String(f.phone).replace(/[^\d+]/g, ''))}">${esc(f.phone)}</a>`,
        f.email && `<a href="mailto:${esc(f.email)}">${esc(f.email)}</a>`,
        f.website && esc(f.website)].filter(Boolean).join('<br>')}</p>
    </div>
    ${(f.columns || []).map((c) => `<div><h4>${esc(c.title)}</h4><ul>${(c.links || []).map((l) => `<li><a ${linkAttrs(l.href)}>${esc(l.label)}</a></li>`).join('')}</ul></div>`).join('')}
  </div>
  <div class="foot-bottom"><span>${esc(f.copyright)}</span><span>${esc(f.closing)}</span></div>
</div></footer>
<script src="/site.js" defer></script>
${extraBody}
</body></html>`;
}

function renderPage(content, page, opts = {}) {
  ctx = { contactEndpoint: content.settings?.contactEndpoint || '/api/contact' };
  const body = (page.sections || []).filter((s) => !s.hidden).map((s, i) => renderSection(s, i)).join('\n');
  return layout(content, page, body, opts);
}

function render404(content) {
  const page = { title: 'Page not found', slug: '404', seoTitle: `Page not found — ${content.settings?.siteName || ''}` };
  const body = `<section class="hero"><div class="wrap"><div class="eyebrow">404</div><h1>This page doesn't exist.</h1>
    <div class="btns"><a class="btn btn-primary" href="/">Go home</a></div></div></section>`;
  return layout(content, page, body, { path: '' });
}

const api = { renderPage, render404, esc };
if (typeof module === 'object' && module.exports) module.exports = api;
else root.GWDRender = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

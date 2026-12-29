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
    `<a class="btn btn-${b.style === 'secondary' ? 'secondary' : 'primary'}" ${linkAttrs(b.href)}>${esc(b.label)}${b.style === 'secondary' ? '' : '<span class="arr" aria-hidden="true">→</span>'}</a>`).join('')}</div>`;
}

function eyebrow(number, label) {
  if (!number && !label) return '';
  return `<div class="eyebrow">${number ? `<span class="eb-n">#${esc(String(number).replace(/^#/, ''))}</span><span class="eb-line"></span>` : ''}${label ? `<span>${esc(label)}</span>` : ''}</div>`;
}

// Heading with an optional part drawn in the brand gradient (e.g. "done.").
function headline(text, highlight) {
  const t = String(text ?? '');
  const hl = String(highlight ?? '').trim();
  const at = hl ? t.lastIndexOf(hl) : -1;
  if (at < 0) return esc(t);
  return `${esc(t.slice(0, at))}<span class="text-gradient">${esc(hl)}</span>${esc(t.slice(at + hl.length))}`;
}

// Same as headline(), split into words so they can animate one by one.
function wordline(text, highlight) {
  const t = String(text ?? '');
  const hl = String(highlight ?? '').trim();
  const at = hl ? t.lastIndexOf(hl) : -1;
  const words = (v) => v.split(/\s+/).filter(Boolean);
  let k = 0;
  const plain = (v) => words(v).map((w) => `<span class="w" style="--k:${k++}">${esc(w)}</span>`);
  const hot = words(hl);
  const out = at < 0 ? plain(t) : [...plain(t.slice(0, at)),
    ...hot.map((w, j) => `<span class="w text-gradient" style="--k:${k++};background-size:${hot.length * 100}% 100%;background-position:${hot.length > 1 ? (j / (hot.length - 1)) * 100 : 0}% 0">${esc(w)}</span>`),
    ...plain(t.slice(at + hl.length))];
  return { html: out.join(' '), n: k };
}

// Glowing aurora + grid + orbit arcs behind a hero or call-to-action band.
const FX = `<div class="fx" aria-hidden="true"><div class="fx-aurora"><i class="b1"></i><i class="b2"></i><i class="b3"></i><i class="b4"></i></div><div class="fx-grid"></div>
<svg class="fx-arcs" viewBox="0 0 1200 1200" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="fxg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a9dbff" stop-opacity=".0"/><stop offset=".5" stop-color="#3d9bff" stop-opacity=".55"/><stop offset="1" stop-color="#3a5ce6" stop-opacity=".0"/></linearGradient></defs>
<g class="spin"><circle cx="600" cy="600" r="560" fill="none" stroke="url(#fxg)" stroke-width="1.2"/><circle cx="600" cy="600" r="430" fill="none" stroke="url(#fxg)" stroke-width="1" stroke-dasharray="2 9"/><circle cx="1110" cy="372" r="4" fill="#5fb4ff"/><circle cx="190" cy="905" r="3" fill="#5fb4ff"/></g>
<g class="spin rev"><circle cx="600" cy="600" r="330" fill="none" stroke="url(#fxg)" stroke-width="1"/><circle cx="905" cy="455" r="3.5" fill="#8fd0ff"/></g></svg><div class="fx-vignette"></div></div>`;

function intro(d, cls = '', lit = false) {
  const label = eyebrow(d.number, d.eyebrow);
  const line = lit && wordline(d.heading, d.highlight);
  return `<header class="sec-head ${cls}">
    ${label}
    ${d.heading ? (line ? `<h2 class="lit" data-scrub="lit" style="--n:${line.n}">${line.html}</h2>` : `<h2>${headline(d.heading, d.highlight)}</h2>`) : ''}
    ${d.body ? `<div class="lead">${paragraphs(d.body)}</div>` : ''}
  </header>`;
}

const img = (src, alt, cls = '') => (src ? `<img class="${cls}" src="${href(src)}" alt="${esc(alt)}" loading="lazy">` : '');


const initials = (name) => {
  const words = String(name || '').split(/[\s—–-]+/).filter(Boolean);
  if (words.length > 1) return words.slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const caps = (words[0] || '').match(/[A-Z]/g) || [];
  return (caps.length > 1 ? caps.slice(0, 2).join('') : (words[0] || '').slice(0, 2)).toUpperCase();
};
const slugish = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Small drawn illustrations for the "What we do" cards.
const VISUALS = {
  frontend: () => `<svg viewBox="0 0 320 190" role="img" aria-label="Frontend screens"><defs><linearGradient id="vg1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a9dbff"/><stop offset=".5" stop-color="#3d9bff"/><stop offset="1" stop-color="#3a5ce6"/></linearGradient></defs>
    <rect x="18" y="14" width="214" height="150" rx="12" class="v-panel"/><rect x="18" y="14" width="214" height="24" rx="12" class="v-bar"/><circle cx="34" cy="26" r="3.5" class="v-dot"/><circle cx="46" cy="26" r="3.5" class="v-dot"/><circle cx="58" cy="26" r="3.5" class="v-dot"/>
    <rect x="32" y="52" width="58" height="98" rx="7" class="v-soft"/><rect x="40" y="62" width="40" height="6" rx="3" class="v-line"/><rect x="40" y="76" width="32" height="6" rx="3" class="v-line"/><rect x="40" y="90" width="36" height="6" rx="3" class="v-line"/>
    <rect x="100" y="52" width="118" height="44" rx="7" class="v-soft"/><path class="v-draw" pathLength="1" d="M110 86 L132 72 L150 80 L172 62 L206 70" fill="none" stroke="url(#vg1)" stroke-width="3" stroke-linecap="round"/>
    <rect x="100" y="104" width="56" height="46" rx="7" class="v-soft"/><rect x="162" y="104" width="56" height="46" rx="7" fill="url(#vg1)" opacity=".85"/><text x="170" y="134" class="v-num">+38%</text>
    <rect x="246" y="58" width="58" height="112" rx="12" class="v-panel"/><rect x="254" y="72" width="42" height="26" rx="6" fill="url(#vg1)" opacity=".8"/><rect x="254" y="106" width="42" height="6" rx="3" class="v-line"/><rect x="254" y="118" width="30" height="6" rx="3" class="v-line"/><rect x="254" y="146" width="42" height="12" rx="6" class="v-accent"/></svg>`,
  backend: () => `<svg viewBox="0 0 320 190" role="img" aria-label="Backend, APIs and database"><defs><linearGradient id="vg2" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3a5ce6"/><stop offset="1" stop-color="#a9dbff"/></linearGradient></defs>
    <g class="v-flow"><path d="M96 58 C140 58 140 95 184 95" class="v-wire"/><path d="M96 132 C140 132 140 95 184 95" class="v-wire"/><path d="M236 95 H262" class="v-wire"/></g>
    <rect x="24" y="36" width="72" height="44" rx="10" class="v-panel"/><text x="40" y="63" class="v-lbl">API</text>
    <rect x="24" y="110" width="72" height="44" rx="10" class="v-panel"/><text x="36" y="137" class="v-lbl">AUTH</text>
    <rect x="184" y="64" width="52" height="62" rx="10" fill="url(#vg2)" opacity=".9"/><path d="M200 86 h20 M200 96 h20 M200 106 h14" stroke="#000" stroke-width="3" stroke-linecap="round" opacity=".55"/>
    <g transform="translate(262 58)"><ellipse cx="22" cy="8" rx="22" ry="8" class="v-db"/><path d="M0 8 v58 a22 8 0 0 0 44 0 v-58" class="v-db"/><path d="M0 28 a22 8 0 0 0 44 0 M0 48 a22 8 0 0 0 44 0" class="v-dbl"/></g>
    <circle r="4" fill="#a9dbff"><animateMotion dur="2.6s" repeatCount="indefinite" path="M96 58 C140 58 140 95 184 95"/></circle><circle r="4" fill="#3d9bff"><animateMotion dur="3.1s" repeatCount="indefinite" path="M96 132 C140 132 140 95 184 95"/></circle></svg>`,
  data: () => `<svg viewBox="0 0 320 190" role="img" aria-label="Dashboards and reports"><defs><linearGradient id="vg3" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#3a5ce6"/><stop offset="1" stop-color="#a9dbff"/></linearGradient></defs>
    <rect x="18" y="14" width="284" height="162" rx="14" class="v-panel"/>
    <text x="36" y="46" class="v-num">฿2.4M</text><rect x="36" y="54" width="60" height="5" rx="2.5" class="v-line"/>
    ${[40, 62, 50, 84, 72, 104, 96].map((h, k) => `<rect class="v-grow" style="--k:${k}" x="${130 + k * 22}" y="${150 - h}" width="13" height="${h}" rx="4" fill="url(#vg3)" opacity="${0.45 + k * 0.08}"/>`).join('')}
    <circle cx="70" cy="122" r="34" fill="none" stroke="#14212e" stroke-width="10"/><circle cx="70" cy="122" r="34" fill="none" stroke="url(#vg3)" stroke-width="10" class="v-donut" stroke-dasharray="150 214" transform="rotate(-90 70 122)" stroke-linecap="round"/></svg>`,
  automation: () => `<svg viewBox="0 0 320 190" role="img" aria-label="Automated workflow"><defs><linearGradient id="vg4" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a9dbff"/><stop offset="1" stop-color="#3a5ce6"/></linearGradient></defs>
    ${[['Order', 22, 30], ['Approve', 120, 30], ['Ship', 218, 30], ['Invoice', 218, 118], ['Report', 120, 118]].map(([t, x, y], k) => `<rect x="${x}" y="${y}" width="82" height="42" rx="10" class="${k === 2 ? '' : 'v-panel'}" ${k === 2 ? 'fill="url(#vg4)"' : ''}/><text x="${x + 14}" y="${y + 26}" class="v-lbl${k === 2 ? ' dark' : ''}">${t}</text>`).join('')}
    <path d="M104 51 H120 M202 51 H218 M259 72 V118 M218 139 H202" class="v-wire"/>
    ${[[22, 30], [120, 30], [218, 30], [218, 118], [120, 118]].map(([x, y], k) => `<rect x="${x}" y="${y}" width="82" height="42" rx="10" class="v-step" style="--k:${k}"/>`).join('')}</svg>`,
};

// Ready-to-use apps: their real logos orbit the brand mark. The first half ride the inner ring.
function orbit(apps) {
  const inner = Math.min(5, Math.floor(apps.length / 2));
  const ring = (list, cls) => `<div class="orb-ring ${cls}">${list.map((a, k) => `<div class="orb-arm" style="--a:${Math.round((k / list.length) * 360)}deg"><span><img src="${href(a.logo)}" alt="" width="52" height="52"></span></div>`).join('')}</div>`;
  return `<div class="orbit" aria-hidden="true">${ring(apps.slice(0, inner), 'orb-in')}${ring(apps.slice(inner), 'orb-out')}<div class="orb-core"><img src="/logo-mark.png" alt="" width="96" height="96"></div></div>`;
}

// A drawn "app window" in each product's own colors, used when no screenshot is set.
function mock(x) {
  const kind = x.mock || 'editor';
  const bars = (n, w = 70) => Array.from({ length: n }, (_, k) => `<i style="width:${w - (k * 13) % 40}%"></i>`).join('');
  const body = {
    editor: `<div class="m-split"><div class="m-stage"><span class="m-play"></span></div><div class="m-side">${bars(4)}</div></div><div class="m-tracks">${['a', 'b', 'c'].map((r, k) => `<div class="m-track">${[18, 26, 14, 30].map((w, j) => `<b class="${(j + k) % 3 === 0 ? 'hot' : ''}" style="flex:${w}"></b>`).join('')}</div>`).join('')}</div>`,
    prompt: `<div class="m-prompt"><div class="m-quote">“${esc(x.mockText || 'Describe your idea in any language…')}”</div><div class="m-chips"><b class="hot">Video</b><b>Image</b><b>Motion</b><b>16:9</b><b>9:16</b></div><div class="m-out">${bars(3, 90)}</div></div>`,
    poster: `<div class="m-posters">${[0, 1, 2, 3, 4, 5].map((k) => `<div class="m-poster${k === 0 ? ' hot' : ''}"></div>`).join('')}</div><div class="m-cta">Generate poster</div>`,
    live: `<div class="m-live"><div class="m-score"><b>44</b><span>/100</span></div><div class="m-levels">${[0, 1, 2, 3].map((k) => `<i class="${k === 1 ? 'hot' : ''}"></i>`).join('')}</div><div class="m-rec"><span></span>LIVE PRACTICE</div></div>`,
    podcast: `<div class="m-pod">${[0, 1, 2, 3].map((k) => `<div class="m-ep"><b>EP ${String(k + 1).padStart(4, '0')}</b><i style="width:${70 - k * 9}%"></i></div>`).join('')}<div class="m-wave">${Array.from({ length: 28 }, (_, k) => `<i style="height:${20 + Math.round(Math.abs(Math.sin(k * 1.7)) * 70)}%"></i>`).join('')}</div></div>`,
    brand: `<div class="m-brand"><div class="m-swatches">${[0, 1, 2, 3, 4].map((k) => `<i class="sw${k}"></i>`).join('')}</div><div class="m-type"><b>Aa</b><span>${bars(3)}</span></div><div class="m-logo-row"><i></i><i></i><i></i></div></div>`,
  }[kind] || '';
  return `<div class="mock mock-${esc(kind)}"><div class="m-top"><span></span><span></span><span></span>${x.logo ? `<img src="${href(x.logo)}" alt="" width="16" height="16">` : ''}<em>${esc(x.name)}</em></div><div class="m-body">${body}</div></div>`;
}

let ctx = { contactEndpoint: '/api/contact' };

const R = {
  hero: (d, i) => {
    const big = d.size === 'large';
    const morph = d.motion === 'logo';
    const line = morph && wordline(d.heading, d.highlight);
    return `<section class="hero hero-fx${d.image ? ' has-img' : ''}${big ? ' hero-lg' : ''}${morph ? ' hero-morph' : ''}${d.align === 'left' ? ' hero-left' : ''}"${morph ? ' data-morph' : ''}>${morph ? '<div class="hero-pin">' : ''}${FX}${morph ? '<canvas class="morph" aria-hidden="true"></canvas>' : ''}
    <div class="wrap hero-grid"><div class="hero-copy">
      ${d.eyebrow ? `<div class="pill"><i></i>${esc(d.eyebrow)}</div>` : ''}
      ${i === 0 ? `<h1>${line ? line.html : headline(d.heading, d.highlight)}</h1>` : `<h2 class="h1">${headline(d.heading, d.highlight)}</h2>`}
      ${d.body ? `<div class="lead">${paragraphs(d.body)}</div>` : ''}
      ${buttons(d.buttons)}
      ${d.tagline ? `<p class="tagline">${esc(d.tagline)}</p>` : ''}
    </div>${img(d.image, d.heading, 'hero-img')}</div>
    ${big ? '<a class="scroll-cue" href="#next" aria-label="Scroll"><span>Scroll</span><i></i></a>' : ''}${morph ? '</div>' : ''}</section>`;
  },

  cards: (d) => `<section><div class="wrap">${intro(d)}
    <div class="grid cols-${Number(d.columns) || 3}">${(d.items || []).map((c, n) => {
      const inner = `${img(c.image, c.title, 'card-img')}<span class="card-n">#${n + 1}<i></i></span><h3>${esc(c.title)}</h3>${paragraphs(c.body)}`;
      return c.href ? `<a class="card card-link" ${linkAttrs(c.href)}>${inner}</a>` : `<article class="card">${inner}</article>`;
    }).join('')}</div>${buttons(d.buttons)}</div></section>`,

  downloads: (d) => `<section class="dl-sec${d.heading || d.eyebrow || d.number || d.body ? '' : ' dl-tight'}"><div class="wrap">${d.heading || d.eyebrow || d.number || d.body ? intro(d) : ''}
    <div class="dl-list">${(d.items || []).filter((x) => x.name).map((x) => `<article class="dl-item">
      ${x.icon ? `<img class="dl-icon" src="${href(x.icon)}" alt="${esc(x.name)} logo" width="72" height="72" loading="lazy">` : `<span class="dl-icon dl-icon-blank" aria-hidden="true">${esc(initials(x.name))}</span>`}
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

  cta: (d) => `<section class="cta-sec${d.size === 'large' ? ' cta-lg' : ''}">${FX}<div class="wrap"><div class="cta">
    ${d.size === 'large' ? `<h2 data-scrub="grow">${wordline(d.heading, d.highlight).html}</h2>` : `<h2>${headline(d.heading, d.highlight)}</h2>`}${d.body ? paragraphs(d.body) : ''}${buttons(d.buttons)}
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

  // "What we do" — big cards, each with a drawn illustration (frontend, backend, data, automation, ai, mobile).
  pillars: (d) => `<section class="pillars-sec"><div class="wrap">${intro(d, '', true)}
    <div class="pillars">${(d.items || []).map((c, n) => {
      const apps = c.visual === 'apps' ? (c.apps || []).filter((a) => a.name) : [];
      return `<article class="pillar${apps.length ? ' pillar-wide' : ''}" data-scrub="card">
      <div class="pillar-art">${apps.length ? orbit(apps.filter((a) => a.logo)) : VISUALS[c.visual] ? VISUALS[c.visual]() : VISUALS.frontend()}</div>
      <div class="pillar-body"><span class="card-n">#${n + 1}<i></i></span><h3>${esc(c.title)}</h3>${paragraphs(c.body)}
      ${(c.points || []).filter(Boolean).length ? `<ul class="ticks">${c.points.filter(Boolean).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      ${apps.length ? `<div class="svc-jump app-links">${apps.map((a) => `<a ${linkAttrs(a.href)}>${a.logo ? `<img src="${href(a.logo)}" alt="" width="22" height="22">` : ''}${esc(a.name)}</a>`).join('')}</div>` : ''}</div>
    </article>`;
    }).join('')}</div>${buttons(d.buttons)}</div></section>`,

  // Online services — one full-width band per product, drawn in that product's own colors, fonts and logo.
  services: (d) => {
    const items = (d.items || []).filter((x) => x.name);
    const jump = items.length > 1 ? `<nav class="svc-jump" aria-label="Services">${items.map((x) => `<a href="#svc-${esc(slugish(x.name))}">${x.logo ? `<img src="${href(x.logo)}" alt="" width="22" height="22">` : ''}${esc(x.name)}</a>`).join('')}</nav>` : '';
    return `<section class="svc-intro"><div class="wrap">${intro(d)}${jump}</div></section>
    ${items.map((x, n) => {
      const t = x.theme || {};
      const vars = [['--s-bg', t.background], ['--s-surface', t.surface], ['--s-text', t.text], ['--s-muted', t.muted], ['--s-accent', t.accent], ['--s-accent-text', t.accentText], ['--s-accent-2', t.accent2], ['--s-border', t.border]]
        .filter(([, v]) => v).map(([k, v]) => `${k}:${cssVal(v)}`);
      if (t.fontHeading) vars.push(`--s-font-h:'${fontFamily(t.fontHeading)}',var(--font-h)`);
      if (t.fontBody) vars.push(`--s-font-b:'${fontFamily(t.fontBody)}',var(--font-b)`);
      return `<section class="svc svc-${t.mode === 'light' ? 'light' : 'dark'}${n % 2 ? ' svc-flip' : ''}" id="svc-${esc(slugish(x.name))}" style="${vars.join(';')}">
      <div class="wrap svc-grid">
        <div class="svc-copy">
          <div class="svc-brand">${x.logo ? `<img src="${href(x.logo)}" alt="${esc(x.name)} logo" width="48" height="48" loading="lazy">` : ''}<div><b>${esc(x.name)}</b>${x.kicker ? `<span>${esc(x.kicker)}</span>` : ''}</div></div>
          <h2>${esc(x.tagline)}</h2>
          ${paragraphs(x.body)}
          ${(x.features || []).filter(Boolean).length ? `<ul class="svc-feats">${x.features.filter(Boolean).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
          ${x.url ? `<a class="svc-btn" ${linkAttrs(x.url)}>${esc(x.buttonLabel || `Open ${x.name}`)}<span aria-hidden="true">↗</span></a>` : ''}
          ${x.url ? `<p class="svc-url">${esc(String(x.url).replace(/^https?:\/\//, '').replace(/\/$/, ''))}</p>` : ''}
        </div>
        <div class="svc-visual">${x.image ? `<img class="svc-shot" src="${href(x.image)}" alt="${esc(x.name)}" loading="lazy">` : mock(x)}</div>
      </div></section>`;
    }).join('\n')}`;
  },

  // A download page for one app: sign in with Google first, then the download buttons appear.
  appDownload: (d) => {
    const files = (d.files || []).filter((f) => f.url);
    return `<section class="hero hero-fx app-dl">${FX}<div class="wrap app-dl-grid">
      <div class="app-dl-copy">
        ${d.icon ? `<img class="app-dl-icon" src="${href(d.icon)}" alt="${esc(d.name)} logo" width="96" height="96">` : `<span class="app-dl-icon dl-icon-blank" aria-hidden="true">${esc(initials(d.name))}</span>`}
        <div class="pill"><i></i>${esc([d.badge, d.version && `v${String(d.version).replace(/^v/i, '')}`, ...(d.platforms || [])].filter(Boolean).join(' · '))}</div>
        <h1>${headline(d.heading || d.name, d.highlight)}</h1>
        ${d.body ? `<div class="lead">${paragraphs(d.body)}</div>` : ''}
        ${(d.features || []).filter(Boolean).length ? `<ul class="ticks">${d.features.filter(Boolean).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      </div>
      <div class="gate" data-gate data-app="${esc(d.appId || '')}" data-client="${esc(d.googleClientId || '')}" data-ready="${files.length ? '1' : '0'}">
        <h2>${esc(d.gateTitle || 'Sign in to download')}</h2>
        <p class="gate-sub">${esc(d.gateText || 'Sign in with your Google account (Gmail) to get the download.')}</p>
        <div class="gate-step" data-step="signin"><div class="g-btn" data-gbtn></div><p class="gate-note">We use your Google name and email only to send you the link and updates about ${esc(d.name)}.</p></div>
        <div class="gate-step" data-step="files" hidden><p class="gate-hi" data-hi></p><p data-started></p><div class="gate-files" data-files></div><p class="gate-note" data-mailed hidden></p>${d.installHelp ? `<p class="gate-note">${esc(d.installHelp)}</p>` : ''}</div>
        <div class="gate-step" data-step="wait" hidden><p class="gate-hi" data-hi></p><p>${esc(d.comingSoon || 'The installer is not ready yet. We will email you the moment it is.')}</p></div>
        <p class="gate-err" data-err role="alert" hidden></p>
      </div>
    </div></section>`;
  },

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
  const pageFonts = (page.sections || []).filter((x) => !x.hidden && x.type === 'services')
    .flatMap((x) => (x.data?.items || []).flatMap((i) => [i.theme?.fontHeading, i.theme?.fontBody]));
  const fonts = [...new Set([t.fontHeading, t.fontBody, ...pageFonts].map(fontFamily).filter(Boolean))];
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
<header class="site-head"><div class="progress" aria-hidden="true"><i></i></div><div class="wrap head-row">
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
${(page.sections || []).some((x) => x.type === 'appDownload' && !x.hidden) && !preview ? '<script src="https://accounts.google.com/gsi/client" async defer></script>' : ''}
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

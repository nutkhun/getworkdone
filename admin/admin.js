/* getworkdone admin dashboard — no build step, no framework. */
(() => {
'use strict';

// ---------------------------------------------------------------- helpers
const $ = (s, el = document) => el.querySelector(s);
const clone = (o) => JSON.parse(JSON.stringify(o));
const uid = (p = 'x') => `${p}-${Math.random().toString(36).slice(2, 8)}`;
const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-');
const fmtDate = (d) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const fmtSize = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
  return el;
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api/admin${path}`, {
    method,
    headers: { 'X-Admin': '1', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) { S.content && saveLocalDraft(); location.href = '/admin/login'; throw new Error('Signed out'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || res.statusText), { status: res.status, data });
  return data;
}

function toast(msg, err = false) {
  const t = h('div', { class: `toast${err ? ' err' : ''}` }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), err ? 6000 : 2800);
}

function modal(title, body, { footer, small, onClose } = {}) {
  const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); if (onClose) onClose(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const bg = h('div', { class: 'modal-bg', onmousedown: (e) => { if (e.target === bg) close(); } },
    h('div', { class: `modal${small ? ' sm' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'modal-h' }, h('h2', {}, title), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: close }, '✕')),
      h('div', { class: 'modal-b' }, body),
      footer ? h('div', { class: 'modal-f' }, footer(close)) : null));
  document.body.append(bg);
  document.addEventListener('keydown', onKey);
  setTimeout(() => { const f = bg.querySelector('input,textarea,select'); if (f) f.focus(); }, 30);
  return close;
}

function confirmBox(title, text, okLabel = 'Delete', danger = true) {
  return new Promise((resolve) => {
    let answer = false;
    modal(title, h('p', {}, text), {
      small: true,
      onClose: () => resolve(answer),
      footer: (c) => [
        h('button', { class: 'btn', onclick: c }, 'Cancel'),
        h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, onclick: () => { answer = true; c(); } }, okLabel),
      ],
    });
  });
}

// ---------------------------------------------------------------- state
const S = { content: null, savedJson: '', schemas: {}, me: '', liveOpen: localStorage.getItem('gwd-live') === '1' };
const LOCAL_DRAFT = 'gwd-admin-draft';

function isDirty() { return S.content && JSON.stringify(S.content) !== S.savedJson; }
let liveTimer;
function dirty() {
  const d = isDirty();
  $('#saveBtn').disabled = !d;
  $('#discardBtn').hidden = !d;
  const st = $('#status');
  st.textContent = d ? '● Unpublished changes' : (S.content?.updatedAt ? `Published ${fmtDate(S.content.updatedAt)}` : '');
  st.classList.toggle('dirty', d);
  if (d) saveLocalDraft(); else localStorage.removeItem(LOCAL_DRAFT);
  clearTimeout(liveTimer);
  liveTimer = setTimeout(refreshLive, 700);
}
function saveLocalDraft() {
  try { localStorage.setItem(LOCAL_DRAFT, JSON.stringify({ base: S.content.updatedAt || '', content: S.content })); } catch { /* full */ }
}

async function publish() {
  if (!isDirty()) return;
  const btn = $('#saveBtn');
  btn.disabled = true; btn.textContent = 'Publishing…';
  try {
    const out = await api('/content', { method: 'PUT', body: { content: S.content, baseUpdatedAt: JSON.parse(S.savedJson).updatedAt || '' } });
    S.content.updatedAt = out.updatedAt;
    S.savedJson = JSON.stringify(S.content);
    toast(out.message || 'Published.');
  } catch (e) {
    if (e.status === 409) {
      const ok = await confirmBox('Someone else published first',
        'Another admin published changes after you opened the dashboard. Overwrite their version with yours? (Their version stays in History either way.)', 'Overwrite', false);
      if (ok) { S.savedJson = JSON.stringify({ ...JSON.parse(S.savedJson), updatedAt: e.data.current.updatedAt }); return await publish(); }
    } else toast(e.message, true);
  } finally {
    btn.textContent = 'Publish changes';
    dirty();
  }
}

async function discard() {
  if (!(await confirmBox('Discard changes?', 'All unpublished edits will be lost.', 'Discard'))) return;
  S.content = JSON.parse(S.savedJson);
  dirty(); route();
}

async function openPreview(slug, content = S.content) {
  const w = window.open('about:blank', '_blank');
  try {
    const { token } = await api('/preview', { method: 'POST', body: { content } });
    w.location = `/admin/preview/${token}/${slug || ''}`;
  } catch (e) { w.close(); toast(e.message, true); }
}

// ---------------------------------------------------------------- field editors
function refreshLinkList() {
  const dl = $('#page-links');
  dl.replaceChildren(...S.content.pages.map((p) => h('option', { value: `/${p.slug}` }, p.title)));
  for (const p of S.content.pages) for (const s of p.sections) if (s.id) dl.append(h('option', { value: `/${p.slug}#${s.id}` }, `${p.title} → ${s.id}`));
}

function fields(defs, obj) {
  return h('div', { class: 'fields' }, defs.map((f) => field(f, obj)));
}

function field(f, obj) {
  const id = uid('f');
  const wide = ['textarea', 'list', 'strings', 'group'].includes(f.kind) || f.wide;
  const wrap = h('div', { class: `field${wide ? ' wide' : ''}` });
  const set = (v) => { obj[f.key] = v; dirty(); };
  const val = obj[f.key];
  const label = h('label', { for: id }, f.label);

  switch (f.kind) {
    case 'textarea':
      wrap.append(label, h('textarea', { id, rows: f.rows || 3, class: f.code ? 'code' : null, spellcheck: f.code ? 'false' : null, value: val ?? '', oninput: (e) => set(e.target.value) }));
      break;
    case 'url':
      wrap.append(label, h('input', { id, value: val ?? '', list: 'page-links', placeholder: '/page, https://…, mailto:…', oninput: (e) => set(e.target.value) }));
      break;
    case 'number':
      wrap.append(label, h('input', { id, type: 'number', value: val ?? '', oninput: (e) => set(e.target.value === '' ? '' : Number(e.target.value)) }));
      break;
    case 'bool':
      wrap.append(h('div', { class: 'lbl' }, ' '), h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!val, onchange: (e) => set(e.target.checked) }), f.label));
      break;
    case 'select': {
      const sel = h('select', { id, onchange: (e) => set(typeof f.options[0] === 'number' ? Number(e.target.value) : e.target.value) },
        f.options.map((o) => h('option', { value: o }, String(o))));
      sel.value = val ?? f.options[0];
      wrap.append(label, sel);
      break;
    }
    case 'color': {
      const txt = h('input', { id, value: val ?? '', oninput: (e) => { set(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) pick.value = e.target.value; } });
      const pick = h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(val) ? val : '#000000', oninput: (e) => { txt.value = e.target.value; set(e.target.value); } });
      wrap.append(label, h('div', { class: 'color-row' }, pick, txt));
      break;
    }
    case 'image': {
      const thumb = h('img', { class: 'thumb', alt: '', src: val || null });
      const inp = h('input', { id, value: val ?? '', placeholder: 'Choose or paste an image URL', oninput: (e) => { set(e.target.value); thumb.src = e.target.value; } });
      const apply = (url) => { inp.value = url; thumb.src = url; set(url); };
      wrap.append(label, h('div', { class: 'img-row' }, thumb, inp,
        h('button', { class: 'btn sm', type: 'button', onclick: () => mediaPicker(apply) }, 'Choose…'),
        h('button', { class: 'icon-btn', type: 'button', title: 'Clear', 'aria-label': 'Clear image', onclick: () => apply('') }, '✕')));
      break;
    }
    case 'strings':
      wrap.append(h('div', { class: 'lbl' }, f.label), stringsEditor(obj, f.key));
      break;
    case 'list':
      wrap.append(h('div', { class: 'lbl' }, f.label), listEditor(obj, f));
      break;
    case 'group':
      if (!obj[f.key] || typeof obj[f.key] !== 'object') obj[f.key] = {};
      wrap.append(h('fieldset', { class: 'group' }, h('legend', {}, f.label), fields(f.fields, obj[f.key])));
      break;
    default:
      wrap.append(label, h('input', { id, value: val ?? '', placeholder: f.placeholder || null, list: f.list || null, oninput: (e) => set(e.target.value) }));
  }
  if (f.help) wrap.append(h('div', { class: 'muted small' }, f.help));
  return wrap;
}

function emptyFor(defs) {
  const o = {};
  for (const f of defs) o[f.key] = f.kind === 'list' || f.kind === 'strings' ? [] : f.kind === 'group' ? emptyFor(f.fields) : f.kind === 'bool' ? false : f.kind === 'select' ? f.options[0] : '';
  return o;
}

function moveIn(arr, i, d) { const j = i + d; if (j < 0 || j >= arr.length) return false; [arr[i], arr[j]] = [arr[j], arr[i]]; return true; }

function stringsEditor(obj, key) {
  if (!Array.isArray(obj[key])) obj[key] = [];
  const arr = obj[key];
  const box = h('div', { class: 'list' });
  const draw = (focus) => {
    box.replaceChildren(
      ...arr.map((v, i) => h('div', { class: 'str-row' },
        h('input', { value: v, 'aria-label': `Item ${i + 1}`, oninput: (e) => { arr[i] = e.target.value; dirty(); },
          onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); arr.splice(i + 1, 0, ''); dirty(); draw(i + 1); } } }),
        h('button', { class: 'icon-btn', type: 'button', title: 'Move up', disabled: i === 0, onclick: () => { moveIn(arr, i, -1); dirty(); draw(); } }, '↑'),
        h('button', { class: 'icon-btn', type: 'button', title: 'Move down', disabled: i === arr.length - 1, onclick: () => { moveIn(arr, i, 1); dirty(); draw(); } }, '↓'),
        h('button', { class: 'icon-btn danger', type: 'button', title: 'Remove', onclick: () => { arr.splice(i, 1); dirty(); draw(); } }, '✕'))),
      h('div', { class: 'add-row' }, h('button', { class: 'btn sm', type: 'button', onclick: () => { arr.push(''); dirty(); draw(arr.length - 1); } }, '+ Add')));
    if (focus != null) box.querySelectorAll('input')[focus]?.focus();
  };
  draw();
  return box;
}

function listEditor(obj, f) {
  if (!Array.isArray(obj[f.key])) obj[f.key] = [];
  const arr = obj[f.key];
  const open = new Set();
  const box = h('div', { class: 'list' });
  const title = (it, i) => (f.itemLabel && it[f.itemLabel]) || `${f.label.replace(/s$/, '')} ${i + 1}`;
  const draw = () => {
    box.replaceChildren(
      ...arr.map((it, i) => {
        const sumT = h('span', { class: 'sum-t' }, title(it, i));
        const stop = (fn) => (e) => { e.preventDefault(); e.stopPropagation(); fn(); };
        const d = h('details', { class: 'item', open: open.has(i) },
          h('summary', {}, sumT, h('span', { class: 'sum-i' }, `#${i + 1}`),
            h('button', { class: 'icon-btn', type: 'button', title: 'Move up', disabled: i === 0, onclick: stop(() => { if (moveIn(arr, i, -1)) swapOpen(i, i - 1); dirty(); draw(); }) }, '↑'),
            h('button', { class: 'icon-btn', type: 'button', title: 'Move down', disabled: i === arr.length - 1, onclick: stop(() => { if (moveIn(arr, i, 1)) swapOpen(i, i + 1); dirty(); draw(); }) }, '↓'),
            h('button', { class: 'icon-btn', type: 'button', title: 'Duplicate', onclick: stop(() => { arr.splice(i + 1, 0, clone(it)); shiftOpen(i + 1, 1); open.add(i + 1); dirty(); draw(); }) }, '⧉'),
            h('button', { class: 'icon-btn danger', type: 'button', title: 'Remove', onclick: stop(() => { arr.splice(i, 1); open.delete(i); shiftOpen(i, -1); dirty(); draw(); }) }, '✕')),
          h('div', { class: 'item-b', oninput: () => { sumT.textContent = title(it, i); } }, fields(f.fields, it)));
        d.addEventListener('toggle', () => (d.open ? open.add(i) : open.delete(i)));
        return d;
      }),
      h('div', { class: 'add-row' }, h('button', { class: 'btn sm', type: 'button', onclick: () => { arr.push(emptyFor(f.fields)); open.add(arr.length - 1); dirty(); draw(); } }, `+ Add ${f.label.replace(/s$/, '').toLowerCase()}`)));
  };
  function swapOpen(a, b) { const A = open.has(a), B = open.has(b); open.delete(a); open.delete(b); if (A) open.add(b); if (B) open.add(a); }
  function shiftOpen(from, d) { const n = [...open].map((k) => (k >= from ? k + d : k)); open.clear(); n.forEach((k) => open.add(k)); }
  draw();
  return box;
}

// ---------------------------------------------------------------- media
async function mediaPicker(onPick) {
  const grid = h('div', { class: 'media-grid' }, h('p', { class: 'muted' }, 'Loading…'));
  const close = modal('Choose an image', [uploader(() => load()), grid]);
  async function load() {
    const files = (await api('/uploads')).filter((f) => !/\.pdf$/i.test(f.name));
    grid.replaceChildren(...(files.length ? files.map((f) => h('div', { class: 'media pick', tabindex: 0, onclick: () => { onPick(f.url); close(); }, onkeydown: (e) => { if (e.key === 'Enter') { onPick(f.url); close(); } } },
      h('div', { class: 'pic' }, h('img', { src: f.url, alt: '', loading: 'lazy' })), h('div', { class: 'meta' }, h('span', {}, f.name))))
      : [h('p', { class: 'muted' }, 'No images yet — upload one above.')]));
  }
  load();
}

function uploader(onDone) {
  const input = h('input', { type: 'file', accept: 'image/*,.pdf,.ico', multiple: true, hidden: true, onchange: () => send(input.files) });
  const drop = h('div', { class: 'drop' }, 'Drag images here or ', h('button', { class: 'btn sm', type: 'button', onclick: () => input.click() }, 'Upload files'), input);
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); send(e.dataTransfer.files); });
  async function send(files) {
    for (const file of files) {
      if (file.size > 10 * 1024 * 1024) { toast(`${file.name} is larger than 10 MB`, true); continue; }
      const data = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(file); });
      try { await api('/uploads', { method: 'POST', body: { filename: file.name, data } }); toast(`Uploaded ${file.name}`); } catch (e) { toast(e.message, true); }
    }
    input.value = '';
    onDone();
  }
  return drop;
}

// ---------------------------------------------------------------- static schemas (non-section parts)
const PAGE_FIELDS = [
  { key: 'title', label: 'Page name (used in admin and browser tab)', kind: 'text' },
  { key: 'slug', label: 'Address', kind: 'slug' },
  { key: 'seoTitle', label: 'SEO title (blank = automatic)', kind: 'text' },
  { key: 'published', label: 'Published (visible on the site)', kind: 'bool' },
  { key: 'seoDescription', label: 'SEO description (shown in Google results)', kind: 'textarea', rows: 2 },
];
const NAV_ITEM = [
  { key: 'label', label: 'Label', kind: 'text' },
  { key: 'href', label: 'Link', kind: 'url' },
  { key: 'hidden', label: 'Hide from menu', kind: 'bool' },
];
const FOOTER_FIELDS = [
  { key: 'tagline', label: 'Tagline', kind: 'textarea', rows: 2 },
  { key: 'contactName', label: 'Contact name', kind: 'text' },
  { key: 'phone', label: 'Phone', kind: 'text' },
  { key: 'email', label: 'Email', kind: 'text' },
  { key: 'website', label: 'Website text', kind: 'text' },
  { key: 'columns', label: 'Link columns', kind: 'list', itemLabel: 'title', fields: [
    { key: 'title', label: 'Column title', kind: 'text' },
    { key: 'links', label: 'Links', kind: 'list', itemLabel: 'label', fields: [
      { key: 'label', label: 'Label', kind: 'text' }, { key: 'href', label: 'Link', kind: 'url' }] },
  ] },
  { key: 'copyright', label: 'Copyright line', kind: 'text' },
  { key: 'closing', label: 'Closing line', kind: 'text' },
];
const SETTINGS_TABS = {
  'Brand & SEO': [
    { key: 'siteName', label: 'Site name', kind: 'text' },
    { key: 'language', label: 'Language code (en, th…)', kind: 'text' },
    { key: 'logo', label: 'Logo', kind: 'image' },
    { key: 'favicon', label: 'Favicon (browser tab icon)', kind: 'image' },
    { key: 'defaultSeoTitle', label: 'Home page / default SEO title', kind: 'text', wide: true },
    { key: 'defaultSeoDescription', label: 'Default SEO description', kind: 'textarea', rows: 2 },
    { key: 'contactEndpoint', label: 'Contact form endpoint', kind: 'url', wide: true,
      help: 'Where the contact form sends messages. Filled in automatically when the admin runs on Render; leave blank otherwise.' },
  ],
  'Colors & fonts': [
    { key: 'theme', label: 'Theme', kind: 'group', fields: [
      { key: 'background', label: 'Page background', kind: 'color' },
      { key: 'surface', label: 'Card background', kind: 'color' },
      { key: 'text', label: 'Text', kind: 'color' },
      { key: 'muted', label: 'Secondary text', kind: 'color' },
      { key: 'accent', label: 'Accent (buttons, highlights)', kind: 'color' },
      { key: 'accentText', label: 'Text on accent', kind: 'color' },
      { key: 'border', label: 'Lines & borders', kind: 'color' },
      { key: 'radius', label: 'Corner roundness (e.g. 14px)', kind: 'text' },
      { key: 'fontHeading', label: 'Heading font (Google Fonts name)', kind: 'text', list: 'font-list' },
      { key: 'fontBody', label: 'Body font (Google Fonts name)', kind: 'text', list: 'font-list' },
    ] },
  ],
  'Announcement bar': [
    { key: 'announcement', label: 'Bar across the top of every page', kind: 'group', fields: [
      { key: 'enabled', label: 'Show the bar', kind: 'bool' },
      { key: 'text', label: 'Text', kind: 'text' },
      { key: 'link', label: 'Link (optional)', kind: 'url' },
    ] },
  ],
  'Custom code': [
    { key: 'customCss', label: 'Custom CSS (applied to every page)', kind: 'textarea', rows: 10, code: true },
    { key: 'headScripts', label: 'Extra <head> code — analytics, tracking pixels, verification tags', kind: 'textarea', rows: 8, code: true,
      help: 'Runs on the live site only (not in previews). Only paste code from sources you trust.' },
  ],
};

// ---------------------------------------------------------------- views
const view = () => $('#view');
function setCrumbs(...parts) {
  $('#crumbs').replaceChildren(...parts.flatMap((p, i) => [i ? ' / ' : '', typeof p === 'string' ? p : h('a', { href: p[1] }, p[0])]));
}
function head(title, sub, ...actions) {
  return h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, title), sub ? h('p', { class: 'muted' }, sub) : null), h('div', { class: 'top-actions' }, actions));
}
const pageUrl = (p) => `/${p.slug}`;

function vOverview() {
  setCrumbs('Overview');
  const c = S.content;
  const sections = c.pages.reduce((n, p) => n + p.sections.length, 0);
  const box = h('div', {},
    head(`Welcome back${S.me ? `, ${S.me}` : ''}`, 'Everything visitors see on the website is editable from here. Edit, preview, then click Publish changes.'),
    h('div', { class: 'cards' },
      h('div', { class: 'stat' }, h('span', { class: 'muted' }, 'Pages'), h('b', {}, c.pages.length)),
      h('div', { class: 'stat' }, h('span', { class: 'muted' }, 'Sections'), h('b', {}, sections)),
      h('div', { class: 'stat' }, h('span', { class: 'muted' }, 'Unread messages'), h('b', { id: 'ov-unread' }, '…')),
      h('div', { class: 'stat' }, h('span', { class: 'muted' }, 'Last published'), h('b', { style: 'font-size:15px;margin-top:10px' }, fmtDate(c.updatedAt)))),
    h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', {}, 'Edit a page'), h('a', { class: 'btn sm', href: '#/pages' }, 'All pages')),
      h('div', { class: 'rows' }, c.pages.map((p) => h('div', { class: 'row clickable', onclick: () => { location.hash = `#/pages/${p.id}`; } },
        h('div', { class: 'grow' }, h('div', { class: 'title' }, p.title), h('div', { class: 'sub' }, `${pageUrl(p)} · ${p.sections.length} sections`)),
        p.published ? h('span', { class: 'tag ok' }, 'Live') : h('span', { class: 'tag warn' }, 'Hidden'), h('span', { class: 'muted' }, '›'))))),
    h('div', { class: 'cards' },
      quick('Menu', 'Change navigation links and the menu button.', '#/nav'),
      quick('Footer', 'Contact details, link columns, copyright.', '#/footer'),
      quick('Brand & theme', 'Logo, colors, fonts, SEO, announcement bar.', '#/settings'),
      quick('Media', 'Upload and manage images.', '#/media')));
  api('/messages').then((m) => { const n = m.filter((x) => !x.read).length; const el = $('#ov-unread'); if (el) el.textContent = n; }).catch(() => {});
  return box;
}
const quick = (t, d, href) => h('a', { class: 'stat', href, style: 'text-decoration:none;color:inherit' }, h('b', { style: 'font-size:15px;margin:0 0 4px' }, t), h('span', { class: 'muted' }, d));

function vPages() {
  setCrumbs('Pages & sections');
  const list = h('div', { class: 'rows' });
  const draw = () => list.replaceChildren(...S.content.pages.map((p, i) => h('div', { class: 'row' },
    h('div', { class: 'grow clickable', style: 'cursor:pointer', onclick: () => { location.hash = `#/pages/${p.id}`; } },
      h('div', { class: 'title' }, p.title), h('div', { class: 'sub' }, `${pageUrl(p)} · ${p.sections.length} sections`)),
    h('label', { class: 'check small', title: 'Visible on the live site' }, h('input', { type: 'checkbox', checked: p.published, onchange: (e) => { p.published = e.target.checked; dirty(); } }), 'Live'),
    h('button', { class: 'icon-btn', title: 'Move up', disabled: i === 0, onclick: () => { moveIn(S.content.pages, i, -1); dirty(); draw(); } }, '↑'),
    h('button', { class: 'icon-btn', title: 'Move down', disabled: i === S.content.pages.length - 1, onclick: () => { moveIn(S.content.pages, i, 1); dirty(); draw(); } }, '↓'),
    h('button', { class: 'icon-btn', title: 'Preview', onclick: () => openPreview(p.slug) }, '👁'),
    h('button', { class: 'icon-btn', title: 'Duplicate', onclick: () => duplicatePage(p) }, '⧉'),
    h('button', { class: 'icon-btn danger', title: 'Delete', onclick: () => deletePage(p, draw) }, '✕'),
    h('a', { class: 'btn sm', href: `#/pages/${p.id}` }, 'Edit'))));
  draw();
  return h('div', {}, head('Pages', 'Each page is a stack of sections. Open a page to edit its text, images, buttons and layout.',
    h('button', { class: 'btn primary', onclick: newPage }, '+ New page')), h('div', { class: 'panel' }, list));
}

function uniqueSlug(base) {
  let s = base || 'page'; let n = 2;
  while (S.content.pages.some((p) => p.slug === s)) s = `${base}-${n++}`;
  return s;
}
function newPage() {
  const st = { title: '', slug: '', addToMenu: true };
  const slugIn = h('input', { placeholder: 'my-page', oninput: (e) => { st.slug = slugify(e.target.value); } });
  modal('New page', h('div', { class: 'fields' },
    h('div', { class: 'field wide' }, h('label', {}, 'Page name'), h('input', { placeholder: 'e.g. Pricing', oninput: (e) => { st.title = e.target.value; slugIn.value = st.slug = slugify(e.target.value); } })),
    h('div', { class: 'field wide' }, h('label', {}, 'Address'), h('div', { class: 'prefix' }, h('span', {}, '/'), slugIn)),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: true, onchange: (e) => { st.addToMenu = e.target.checked; } }), 'Add to the menu')), {
    small: true,
    footer: (close) => [h('button', { class: 'btn', onclick: close }, 'Cancel'), h('button', { class: 'btn primary', onclick: () => {
      if (!st.title.trim()) return toast('Give the page a name', true);
      const slug = uniqueSlug(st.slug || slugify(st.title));
      const page = { id: uid('page'), slug, title: st.title.trim(), seoTitle: '', seoDescription: '', published: true,
        sections: [{ id: 'hero', type: 'hero', hidden: false, data: { ...clone(S.schemas.hero.empty), heading: st.title.trim() } }] };
      S.content.pages.push(page);
      if (st.addToMenu) S.content.nav.items.push({ label: page.title, href: `/${slug}` });
      dirty(); close(); location.hash = `#/pages/${page.id}`;
    } }, 'Create page')],
  });
}
function duplicatePage(p) {
  const c = clone(p);
  c.id = uid('page'); c.title = `${p.title} (copy)`; c.slug = uniqueSlug(`${p.slug || 'home'}-copy`); c.published = false;
  S.content.pages.splice(S.content.pages.indexOf(p) + 1, 0, c);
  dirty(); toast('Page duplicated (hidden until you publish it)'); route();
}
async function deletePage(p, after) {
  const warn = p.slug === '' ? ' This is the home page — the site will show "not found" at / until another page uses an empty address.' : '';
  if (!(await confirmBox(`Delete "${p.title}"?`, `The page and all its sections will be removed when you publish.${warn}`))) return;
  S.content.pages.splice(S.content.pages.indexOf(p), 1);
  const linked = S.content.nav.items.filter((n) => n.href === `/${p.slug}`);
  if (linked.length && (await confirmBox('Remove menu link too?', `The menu links to /${p.slug}. Remove that link as well?`, 'Remove link', false))) {
    S.content.nav.items = S.content.nav.items.filter((n) => n.href !== `/${p.slug}`);
  }
  dirty(); after ? after() : route();
}

function sectionTitle(s) {
  const d = s.data || {};
  return d.heading || d.eyebrow || d.title || (Array.isArray(d.items) && typeof d.items[0] === 'string' ? d.items.slice(0, 3).join(', ') : '') || '(no heading)';
}

function vPage(id) {
  const p = S.content.pages.find((x) => x.id === id);
  if (!p) { location.hash = '#/pages'; return h('div'); }
  setCrumbs(['Pages', '#/pages'], p.title);
  view().classList.add('wide');
  const openSecs = new Set(JSON.parse(sessionStorage.getItem(`gwd-open-${id}`) || '[]'));
  const remember = () => sessionStorage.setItem(`gwd-open-${id}`, JSON.stringify([...openSecs]));

  const settingsPanel = h('details', { class: 'panel', open: !p.sections.length },
    h('summary', { class: 'panel-h', style: 'cursor:pointer;list-style:none' }, h('h2', {}, 'Page settings & SEO'), h('span', { class: 'muted small' }, `${pageUrl(p)} · ${p.published ? 'Live' : 'Hidden'}`)),
    h('div', { class: 'panel-b' }, h('div', { class: 'fields' }, PAGE_FIELDS.map((f) => (f.kind === 'slug' ? slugField(p) : field(f, p))))));

  const secBox = h('div', {});
  const draw = () => {
    secBox.replaceChildren(
      ...p.sections.flatMap((s, i) => [insertBtn(i), sectionCard(s, i)]).filter(Boolean),
      h('div', { style: 'display:flex;justify-content:center;margin-top:12px' }, h('button', { class: 'btn', onclick: () => addSection(p.sections.length) }, '+ Add section')));
  };
  const insertBtn = (i) => (i === 0 ? null : h('div', { class: 'insert' }, h('button', { class: 'btn sm', onclick: () => addSection(i), title: 'Insert a section here' }, '+ Insert section here')));

  function sectionCard(s, i) {
    const schema = S.schemas[s.type];
    const isOpen = openSecs.has(s.id);
    const titleEl = h('span', { class: 'sec-title' }, sectionTitle(s));
    const body = h('div', { class: 'sec-b', hidden: !isOpen, oninput: () => { titleEl.textContent = sectionTitle(s); } });
    const stop = (fn) => (e) => { e.stopPropagation(); fn(); };
    if (isOpen) fillBody();
    function fillBody() {
      if (body.childElementCount) return;
      body.append(
        schema ? fields(schema.fields, s.data || (s.data = {})) : h('p', { class: 'muted' }, `Unknown section type "${s.type}" — edit it under Advanced.`),
        h('div', { class: 'fields', style: 'margin-top:16px;padding-top:14px;border-top:1px dashed var(--border)' },
          field({ key: 'id', label: 'Anchor id (for links like /#id)', kind: 'text' }, s)));
    }
    return h('div', { class: `section-card${s.hidden ? ' is-hidden' : ''}` },
      h('div', { class: 'sec-h', onclick: () => {
        const o = body.hidden; body.hidden = !o;
        if (o) { fillBody(); openSecs.add(s.id); } else openSecs.delete(s.id);
        remember();
      } },
        h('span', { class: 'sec-type' }, schema?.label || s.type), titleEl,
        h('div', { class: 'sec-tools' },
          h('button', { class: 'icon-btn', title: s.hidden ? 'Show on site' : 'Hide from site', 'aria-label': s.hidden ? 'Show' : 'Hide', onclick: stop(() => { s.hidden = !s.hidden; dirty(); draw(); }) }, s.hidden ? '◌' : '◉'),
          h('button', { class: 'icon-btn', title: 'Move up', disabled: i === 0, onclick: stop(() => { moveIn(p.sections, i, -1); dirty(); draw(); }) }, '↑'),
          h('button', { class: 'icon-btn', title: 'Move down', disabled: i === p.sections.length - 1, onclick: stop(() => { moveIn(p.sections, i, 1); dirty(); draw(); }) }, '↓'),
          h('button', { class: 'icon-btn', title: 'Duplicate', onclick: stop(() => { const c = clone(s); c.id = uid(s.type); p.sections.splice(i + 1, 0, c); openSecs.add(c.id); dirty(); draw(); }) }, '⧉'),
          h('button', { class: 'icon-btn danger', title: 'Delete section', onclick: stop(async () => {
            if (await confirmBox('Delete section?', `"${sectionTitle(s)}" will be removed when you publish.`)) { p.sections.splice(i, 1); dirty(); draw(); }
          }) }, '✕'))),
      body);
  }

  function addSection(at) {
    const grid = h('div', { class: 'type-grid' }, Object.entries(S.schemas).map(([type, sc]) => h('button', { class: 'type-card', onclick: () => {
      const s = { id: uid(type), type, hidden: false, data: clone(sc.empty) };
      p.sections.splice(at, 0, s); openSecs.add(s.id); remember(); dirty(); close(); draw();
      setTimeout(() => secBox.querySelectorAll('.section-card')[at]?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
    } }, h('b', {}, sc.label), h('span', {}, sc.description))));
    const close = modal('Add a section', grid);
  }

  draw();
  const editor = h('div', {},
    head(p.title, null,
      h('button', { class: 'btn', onclick: () => { S.liveOpen = !S.liveOpen; localStorage.setItem('gwd-live', S.liveOpen ? '1' : '0'); route(); } }, S.liveOpen ? 'Hide live preview' : 'Show live preview'),
      h('button', { class: 'btn', onclick: () => openPreview(p.slug) }, 'Preview in new tab'),
      p.published ? h('a', { class: 'btn', href: pageUrl(p), target: '_blank', rel: 'noopener' }, 'Live page ↗') : null),
    settingsPanel, secBox);

  if (!S.liveOpen) return h('div', { class: 'split' }, editor);
  const frame = h('iframe', { title: 'Live preview', id: 'liveFrame' });
  frame.dataset.slug = p.slug;
  const pane = h('div', { class: 'live-pane' }, h('div', { class: 'bar' }, h('span', {}, 'Live preview — updates as you type'), h('span', { style: 'flex:1' }),
    h('button', { class: 'btn sm', onclick: refreshLive }, 'Refresh')), frame);
  setTimeout(refreshLive, 0);
  return h('div', { class: 'split live' }, editor, pane);
}

function slugField(p) {
  const isHome = p.slug === '';
  const inp = h('input', { value: p.slug, placeholder: isHome ? '(home page)' : 'page-address', oninput: (e) => {
    const old = p.slug; const v = e.target.value.toLowerCase().replace(/[^a-z0-9/-]/g, '');
    if (v !== e.target.value) e.target.value = v;
    p.slug = v;
    for (const n of S.content.nav.items) if (n.href === `/${old}` && old !== '') n.href = `/${v}`;
    dirty();
  } });
  return h('div', { class: 'field' }, h('label', {}, 'Address (blank = home page)'), h('div', { class: 'prefix' }, h('span', {}, '/'), inp));
}

let liveBusy = false; let livePending = false;
async function refreshLive() {
  const frame = $('#liveFrame');
  if (!frame) return;
  if (liveBusy) { livePending = true; return; }
  liveBusy = true; livePending = false;
  try {
    const { token } = await api('/preview', { method: 'POST', body: { content: S.content } });
    let y = 0;
    try { y = frame.contentWindow.scrollY; } catch { /* cross-origin */ }
    frame.onload = () => { try { frame.contentWindow.scrollTo(0, y); } catch { /* ignore */ } };
    frame.src = `/admin/preview/${token}/${frame.dataset.slug}`;
  } catch (e) { /* invalid draft (e.g. duplicate address) — keep the last preview */ } finally { liveBusy = false; if (livePending) refreshLive(); }
}

function vNav() {
  setCrumbs('Menu');
  const nav = S.content.nav;
  nav.cta = nav.cta || { label: '', href: '' };
  return h('div', {},
    head('Menu', 'The navigation bar at the top of every page.'),
    h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', {}, 'Menu links')),
      h('div', { class: 'panel-b' }, listEditor(nav, { key: 'items', label: 'Links', itemLabel: 'label', fields: NAV_ITEM }))),
    h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', {}, 'Highlighted button (right side)'), h('span', { class: 'muted small' }, 'Leave the label blank to hide it')),
      h('div', { class: 'panel-b' }, fields([{ key: 'label', label: 'Label', kind: 'text' }, { key: 'href', label: 'Link', kind: 'url' }], nav.cta))));
}

function vFooter() {
  setCrumbs('Footer');
  return h('div', {}, head('Footer', 'Shown at the bottom of every page.'),
    h('div', { class: 'panel' }, h('div', { class: 'panel-b' }, fields(FOOTER_FIELDS, S.content.footer))));
}

function vSettings(tab) {
  setCrumbs('Brand, theme & SEO');
  const names = Object.keys(SETTINGS_TABS);
  const cur = names.includes(tab) ? tab : names[0];
  return h('div', {}, head('Brand, theme & SEO', 'Site-wide settings that apply to every page.', h('button', { class: 'btn', onclick: () => openPreview('') }, 'Preview home')),
    h('div', { class: 'seg' }, names.map((n) => h('button', { class: n === cur ? 'on' : '', onclick: () => { location.hash = `#/settings/${encodeURIComponent(n)}`; } }, n))),
    h('div', { class: 'panel' }, h('div', { class: 'panel-b' }, fields(SETTINGS_TABS[cur], S.content.settings))));
}

function vMedia() {
  setCrumbs('Media');
  const grid = h('div', { class: 'media-grid' });
  async function load() {
    const files = await api('/uploads');
    grid.replaceChildren(...(files.length ? files.map((f) => h('div', { class: 'media' },
      h('a', { class: 'pic', href: f.url, target: '_blank', rel: 'noopener' }, /\.pdf$/i.test(f.name) ? h('b', {}, 'PDF') : h('img', { src: f.url, alt: '', loading: 'lazy' })),
      h('div', { class: 'meta' }, h('span', { title: f.name }, f.name), h('span', { class: 'muted', style: 'flex:none' }, fmtSize(f.size)),
        h('button', { class: 'icon-btn', title: 'Copy link', onclick: () => { navigator.clipboard.writeText(f.url); toast('Link copied'); } }, '⧉'),
        h('button', { class: 'icon-btn danger', title: 'Delete', onclick: async () => {
          const used = JSON.stringify(S.content).includes(f.url);
          if (!(await confirmBox('Delete file?', used ? 'This file is used on the site. Deleting it will leave a broken image.' : `${f.name} will be deleted permanently.`))) return;
          try { await api(`/uploads/${encodeURIComponent(f.name)}`, { method: 'DELETE' }); load(); } catch (e) { toast(e.message, true); }
        } }, '✕'))))
      : [h('div', { class: 'empty' }, 'No files yet.')]));
  }
  load();
  return h('div', {}, head('Media', 'Images and files you can use anywhere on the site. Max 10 MB each.'), uploader(load), grid);
}

async function vInbox() {
  setCrumbs('Inbox');
  const msgs = await api('/messages');
  const box = h('div', { class: 'panel' });
  const draw = () => box.replaceChildren(msgs.length ? h('div', { class: 'rows' }, msgs.map((m) => {
    const body = h('div', { hidden: true },
      h('div', { class: 'msg-body' }, m.message),
      h('div', { class: 'top-actions' },
        h('a', { class: 'btn sm primary', href: `mailto:${m.email}?subject=${encodeURIComponent('Re: your project enquiry')}` }, 'Reply by email'),
        m.phone ? h('a', { class: 'btn sm', href: `tel:${m.phone}` }, `Call ${m.phone}`) : null,
        h('button', { class: 'btn sm', onclick: async () => { m.read = !m.read; await api(`/messages/${m.id}`, { method: 'PATCH', body: { read: m.read } }); draw(); updateUnread(); } }, m.read ? 'Mark unread' : 'Mark read'),
        h('button', { class: 'btn sm danger', onclick: async () => {
          if (!(await confirmBox('Delete message?', `From ${m.name}.`))) return;
          await api(`/messages/${m.id}`, { method: 'DELETE' }); msgs.splice(msgs.indexOf(m), 1); draw(); updateUnread();
        } }, 'Delete')));
    return h('div', { class: 'row', style: 'flex-direction:column;align-items:stretch' },
      h('div', { style: 'display:flex;gap:12px;align-items:center;cursor:pointer', onclick: async () => {
        body.hidden = !body.hidden;
        if (!m.read) { m.read = true; api(`/messages/${m.id}`, { method: 'PATCH', body: { read: true } }).then(updateUnread); }
      } },
        h('div', { class: 'grow' }, h('div', { class: 'title' }, m.name, m.company ? h('span', { class: 'muted' }, ` · ${m.company}`) : null),
          h('div', { class: 'sub' }, `${m.email} — ${m.message.slice(0, 120)}`)),
        !m.read ? h('span', { class: 'tag unread' }, 'New') : null, h('span', { class: 'muted small' }, fmtDate(m.receivedAt))),
      body);
  })) : h('div', { class: 'empty' }, 'No messages yet. Enquiries from the contact form appear here.'));
  draw();
  return h('div', {}, head('Inbox', 'Messages sent through the contact form.'), box);
}

async function vHistory() {
  setCrumbs('History');
  const revs = await api('/revisions');
  return h('div', {}, head('History', S.mode === 'github' ? 'Every publish is a commit in the GitHub repo. Preview any version or roll back to it.' : 'Every publish saves the previous version (last 100 kept). Preview any version or roll back to it.'),
    h('div', { class: 'panel' }, revs.length ? h('div', { class: 'rows' }, revs.map((r) => h('div', { class: 'row' },
      h('div', { class: 'grow' }, h('div', { class: 'title' }, fmtDate(r.savedAt)), h('div', { class: 'sub' }, `${r.note || 'Version'} — by ${r.author || 'admin'}`)),
      h('button', { class: 'btn sm', onclick: async () => openPreview('', await api(`/revisions/${r.id}`)) }, 'Preview'),
      h('button', { class: 'btn sm', onclick: async () => {
        if (isDirty() && !(await confirmBox('Unpublished edits', 'Restoring discards your unpublished edits. Continue?', 'Continue', false))) return;
        if (!(await confirmBox('Restore this version?', 'The live site will go back to this version. The current version is saved in History first.', 'Restore', false))) return;
        try { await api(`/revisions/${r.id}/restore`, { method: 'POST', body: {} }); await loadContent(); toast('Version restored'); route(); } catch (e) { toast(e.message, true); }
      } }, 'Restore'))))
      : h('div', { class: 'empty' }, 'No history yet — it starts with your first publish.')));
}

async function vAccount() {
  setCrumbs('Admins & password');
  const users = await api('/users');
  const pw = { current: '', next: '' };
  const nu = { username: '', password: '' };
  const inp = (o, k, type = 'password', ph = '') => h('input', { type, placeholder: ph, autocomplete: type === 'password' ? 'new-password' : 'off', oninput: (e) => { o[k] = e.target.value; } });
  return h('div', {}, head('Admins & password', `Signed in as ${S.me}.`),
    h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', {}, 'Change your password')),
      h('div', { class: 'panel-b' }, h('div', { class: 'fields' },
        h('div', { class: 'field' }, h('label', {}, 'Current password'), inp(pw, 'current')),
        h('div', { class: 'field' }, h('label', {}, 'New password (10+ characters)'), inp(pw, 'next'))),
        h('div', { style: 'margin-top:14px' }, h('button', { class: 'btn primary', onclick: async () => {
          try { await api('/password', { method: 'POST', body: pw }); toast('Password changed'); route(); } catch (e) { toast(e.message, true); }
        } }, 'Change password')))),
    h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', {}, 'Admin accounts')),
      h('div', { class: 'rows' }, users.map((u) => h('div', { class: 'row' },
        h('div', { class: 'grow' }, h('div', { class: 'title' }, u.username, u.username === S.me ? h('span', { class: 'muted' }, ' (you)') : null), h('div', { class: 'sub' }, `Added ${fmtDate(u.createdAt)}`)),
        u.username !== S.me ? h('button', { class: 'btn sm danger', onclick: async () => {
          if (!(await confirmBox(`Remove ${u.username}?`, 'They will be signed out and can no longer access the admin.', 'Remove'))) return;
          try { await api(`/users/${encodeURIComponent(u.username)}`, { method: 'DELETE' }); route(); } catch (e) { toast(e.message, true); }
        } }, 'Remove') : null))),
      h('div', { class: 'panel-b', style: 'border-top:1px solid var(--border)' }, h('h3', { style: 'margin-bottom:10px' }, 'Add an admin'),
        h('div', { class: 'fields' },
          h('div', { class: 'field' }, h('label', {}, 'Username'), inp(nu, 'username', 'text')),
          h('div', { class: 'field' }, h('label', {}, 'Password (10+ characters)'), inp(nu, 'password'))),
        h('div', { style: 'margin-top:14px' }, h('button', { class: 'btn', onclick: async () => {
          try { await api('/users', { method: 'POST', body: nu }); toast(`Added ${nu.username}`); route(); } catch (e) { toast(e.message, true); }
        } }, 'Add admin')))));
}

function vAdvanced() {
  setCrumbs('Advanced');
  const ta = h('textarea', { class: 'code', rows: 24, spellcheck: 'false', value: JSON.stringify(S.content, null, 2) });
  const fileIn = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
    try { ta.value = JSON.stringify(JSON.parse(await fileIn.files[0].text()), null, 2); toast('File loaded — click Apply to use it'); } catch { toast('That file is not valid JSON', true); }
  } });
  return h('div', {}, head('Advanced', 'Raw access to all site content. Changes here still need Publish.'),
    h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', {}, 'Backup & restore'),
      h('div', { class: 'top-actions' },
        h('a', { class: 'btn sm', href: '/api/admin/export' }, 'Download backup (.json)'),
        h('button', { class: 'btn sm', onclick: () => fileIn.click() }, 'Load backup file…'), fileIn,
        h('button', { class: 'btn sm danger', onclick: async () => {
          if (!(await confirmBox('Reset all content?', 'Replaces everything with the original getworkdone.space content and publishes it immediately. The current version is kept in History.', 'Reset'))) return;
          await api('/reset', { method: 'POST', body: {} }); await loadContent(); toast('Content reset'); route();
        } }, 'Reset to original'))),
      h('div', { class: 'panel-b' }, ta, h('div', { style: 'margin-top:12px;display:flex;gap:8px' },
        h('button', { class: 'btn primary', onclick: () => {
          try { const c = JSON.parse(ta.value); c.updatedAt = S.content.updatedAt; S.content = c; dirty(); toast('Applied — review, then Publish changes'); } catch (e) { toast(`Invalid JSON: ${e.message}`, true); }
        } }, 'Apply JSON'),
        h('button', { class: 'btn', onclick: () => { ta.value = JSON.stringify(S.content, null, 2); } }, 'Reload from editor')))));
}

// ---------------------------------------------------------------- router
async function route() {
  const [, a = '', b = ''] = location.hash.replace(/^#/, '').split('/');
  const v = view();
  v.classList.remove('wide');
  document.querySelectorAll('.side-nav a').forEach((l) => l.classList.toggle('on', l.dataset.view === (a || 'overview')));
  $('#side').classList.remove('open');
  const map = { '': vOverview, pages: () => (b ? vPage(b) : vPages()), nav: vNav, footer: vFooter, settings: () => vSettings(decodeURIComponent(b)),
    media: vMedia, inbox: vInbox, history: vHistory, account: vAccount, advanced: vAdvanced };
  refreshLinkList();
  try {
    const el = await (map[a] || vOverview)();
    v.replaceChildren(el);
  } catch (e) { v.replaceChildren(h('div', { class: 'empty' }, `Could not load: ${e.message}`)); }
  if (location.hash !== S.lastHash) window.scrollTo(0, 0);
  S.lastHash = location.hash;
}

async function updateUnread() {
  try {
    const n = (await api('/messages')).filter((m) => !m.read).length;
    const b = $('#unread'); b.hidden = !n; b.textContent = n;
  } catch { /* ignore */ }
}

async function loadContent() {
  S.content = await api('/content');
  S.savedJson = JSON.stringify(S.content);
  dirty();
}

async function init() {
  const [me, schemas] = await Promise.all([api('/me'), api('/schemas')]);
  S.me = me.username; S.schemas = schemas; S.mode = me.mode;
  $('.side-foot a').href = me.siteUrl || '/';
  $('#me').textContent = `(${S.me})`;
  await loadContent();
  // Offer to recover edits from a closed tab / expired session.
  try {
    const d = JSON.parse(localStorage.getItem(LOCAL_DRAFT) || 'null');
    if (d && JSON.stringify(d.content) !== S.savedJson) {
      const same = (d.base || '') === (S.content.updatedAt || '');
      if (await confirmBox('Recover unpublished edits?', `You have edits from an earlier session that were never published${same ? '' : ' (the site has been published since then, so recovering will overwrite those newer changes)'}.`, 'Recover', false)) {
        d.content.updatedAt = S.content.updatedAt; S.content = d.content; dirty();
      } else localStorage.removeItem(LOCAL_DRAFT);
    }
  } catch { /* ignore */ }
  route();
  updateUnread();
}

window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', (e) => { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } });
document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); publish(); } });
$('#saveBtn').addEventListener('click', publish);
$('#discardBtn').addEventListener('click', discard);
$('#previewBtn').addEventListener('click', () => {
  const [, a, b] = location.hash.replace(/^#/, '').split('/');
  const p = a === 'pages' && b && S.content.pages.find((x) => x.id === b);
  openPreview(p ? p.slug : '');
});
$('#menuToggle').addEventListener('click', () => $('#side').classList.toggle('open'));
$('#logout').addEventListener('click', async () => {
  if (isDirty() && !(await confirmBox('Sign out?', 'You have unpublished changes. They are kept on this computer and offered back next time you sign in.', 'Sign out', false))) return;
  if (isDirty()) saveLocalDraft();
  await fetch('/api/admin/logout', { method: 'POST', headers: { 'X-Admin': '1' } });
  window.onbeforeunload = null; S.savedJson = JSON.stringify(S.content);
  location.href = '/admin/login';
});

init().catch((e) => { view().replaceChildren(h('div', { class: 'empty' }, `Failed to start: ${e.message}`)); });
})();

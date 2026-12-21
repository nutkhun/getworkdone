/* getworkdone admin dashboard.
 * Runs entirely in the browser: reads and writes the site's GitHub repository with the admin's own
 * GitHub token. "Publish" commits to a review branch and opens a pull request; merging it to main
 * makes Cloudflare Pages rebuild the live site. */
(() => {
'use strict';

const CFG = window.GWD_CONFIG;
const { SECTION_TYPES, emptyFor: schemaEmpty } = window.GWDSchemas;
const { renderPage } = window.GWDRender;
const CONTENT_PATH = 'data/content.json';
const UPLOADS = 'public/uploads';

// ---------------------------------------------------------------- helpers
const $ = (s, el = document) => el.querySelector(s);
const clone = (o) => JSON.parse(JSON.stringify(o));
const uid = (p = 'x') => `${p}-${Math.random().toString(36).slice(2, 8)}`;
const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-');
const fmtDate = (d) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const fmtSize = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const encPath = (p) => p.split('/').map(encodeURIComponent).join('/');
const b64ToText = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
function bytesToB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
  return el;
}

function toast(msg, err = false) {
  const t = h('div', { class: `toast${err ? ' err' : ''}` }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), err ? 7000 : 3200);
}

function modal(title, body, { footer, small, wide, onClose } = {}) {
  const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); if (onClose) onClose(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const bg = h('div', { class: 'modal-bg', onmousedown: (e) => { if (e.target === bg) close(); } },
    h('div', { class: `modal${small ? ' sm' : ''}${wide ? ' xl' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'modal-h' }, h('h2', {}, title), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: close }, '✕')),
      h('div', { class: 'modal-b' }, body),
      footer ? h('div', { class: 'modal-f' }, footer(close)) : null));
  document.body.append(bg);
  document.addEventListener('keydown', onKey);
  setTimeout(() => { const f = bg.querySelector('input:not([type=checkbox]),textarea,select'); if (f) f.focus(); }, 30);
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

// ---------------------------------------------------------------- GitHub API
const TOKEN_KEY = 'gwd-gh-token';
const GH = {
  token: '',
  repo: (p = '') => `/repos/${CFG.repo}${p}`,
  async req(method, path, body, { allow404 = false } = {}) {
    const res = await fetch(`https://api.github.com${path}`, {
      method,
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (allow404 && res.status === 404) return null;
    if (res.status === 401 && S.ready) { signOut('Your GitHub token expired or was revoked. Sign in again.'); throw new Error('Signed out'); }
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      let msg = d.message || res.statusText;
      if (res.status === 403 || res.status === 404) msg += ' — check that your token has Contents and Pull requests set to "Read and write" for this repository.';
      throw Object.assign(new Error(`GitHub: ${msg}`), { status: res.status });
    }
    return res.status === 204 ? null : res.json();
  },
};

// ---------------------------------------------------------------- state
const S = {
  ready: false, content: null, savedJson: '', me: null,
  work: { branch: CFG.branch, pr: null, fileSha: null }, // where edits are published
  openPRs: [],
  pending: { uploads: new Map(), deletes: new Set() },   // image changes not yet published
  liveOpen: localStorage.getItem('gwd-live') !== '0',
};
const draftKey = () => `gwd-draft:${S.work.branch}:${S.work.fileSha}`;

function isDirty() {
  return !!S.content && (JSON.stringify(S.content) !== S.savedJson || S.pending.uploads.size > 0 || S.pending.deletes.size > 0);
}

let liveTimer;
function dirty() {
  const d = isDirty();
  $('#saveBtn').disabled = !d;
  $('#discardBtn').hidden = !d;
  const st = $('#status');
  st.replaceChildren();
  if (d) st.append('● Unpublished edits');
  else if (S.work.pr) st.append('In review: ', h('a', { href: S.work.pr.html_url, target: '_blank', rel: 'noopener' }, `PR #${S.work.pr.number}`));
  else st.append('Up to date with the live site');
  st.classList.toggle('dirty', d);
  try {
    if (JSON.stringify(S.content) !== S.savedJson) localStorage.setItem(draftKey(), JSON.stringify(S.content));
    else localStorage.removeItem(draftKey());
  } catch { /* storage full or blocked */ }
  clearTimeout(liveTimer);
  liveTimer = setTimeout(refreshLive, 350);
}

// Load content from the open review PR (if any) or from main.
async function loadWorkspace() {
  const prs = await GH.req('GET', GH.repo(`/pulls?state=open&base=${encodeURIComponent(CFG.branch)}&per_page=50`));
  S.openPRs = prs.filter((p) => p.head.ref.startsWith('admin/') && p.head.repo && p.head.repo.full_name === CFG.repo)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const pr = S.openPRs[0] || null;
  const branch = pr ? pr.head.ref : CFG.branch;
  const f = await GH.req('GET', GH.repo(`/contents/${CONTENT_PATH}?ref=${encodeURIComponent(branch)}`));
  S.work = { branch, pr, fileSha: f.sha };
  S.content = JSON.parse(b64ToText(f.content));
  S.savedJson = JSON.stringify(S.content);
  S.pending = { uploads: new Map(), deletes: new Set() };
  const b = $('#prCount'); b.hidden = !S.openPRs.length; b.textContent = S.openPRs.length;
}

// ---------------------------------------------------------------- publish
async function openPublish() {
  if (!isDirty()) return;
  const st = { title: S.work.pr ? 'Update website content' : 'Update website content', mergeNow: false };
  const btnLabel = () => (st.mergeNow ? 'Publish live now' : S.work.pr ? 'Add to review' : 'Send for review');
  let go;
  const body = h('div', { class: 'publish' },
    S.work.pr
      ? h('p', {}, 'Your edits will be added to the pull request already waiting for review: ', h('a', { href: S.work.pr.html_url, target: '_blank', rel: 'noopener' }, `#${S.work.pr.number} ${S.work.pr.title}`), '.')
      : h('p', {}, 'This opens a pull request on GitHub. Cloudflare builds a preview of it, and the live site changes when the pull request is merged.'),
    h('div', { class: 'field' }, h('label', { for: 'pubTitle' }, 'What did you change?'),
      h('input', { id: 'pubTitle', value: st.title, maxlength: 120, oninput: (e) => { st.title = e.target.value; } })),
    h('label', { class: 'check', style: 'margin-top:14px' }, h('input', { type: 'checkbox', onchange: (e) => { st.mergeNow = e.target.checked; go.textContent = btnLabel(); } }),
      'Merge now — skip review and put it on the live site'),
    pendingSummary());
  const close = modal('Publish changes', body, {
    small: true,
    footer: (c) => [h('button', { class: 'btn', onclick: c }, 'Cancel'), go = h('button', { class: 'btn primary', onclick: async () => {
      go.disabled = true; go.textContent = 'Publishing…';
      try { await publish(st.title.trim() || 'Update website content', st.mergeNow); close(); } catch (e) {
        if (e.message !== 'cancelled') toast(e.message, true);
        go.disabled = false; go.textContent = btnLabel();
      }
    } }, btnLabel())],
  });
}

function pendingSummary() {
  const n = S.pending.uploads.size, d = S.pending.deletes.size;
  if (!n && !d) return null;
  return h('p', { class: 'muted small', style: 'margin-top:12px' }, [n ? `${n} new image${n > 1 ? 's' : ''}` : '', d ? `${d} image${d > 1 ? 's' : ''} deleted` : ''].filter(Boolean).join(' · '), ' will be included.');
}

async function publish(title, mergeNow) {
  const onMain = S.work.branch === CFG.branch;
  const ref = await GH.req('GET', GH.repo(`/git/ref/heads/${encPath(S.work.branch)}`), null, { allow404: true });
  if (!ref) throw new Error('The review branch no longer exists (it was merged or closed on GitHub). Click Discard, then make your edits again.');
  const headSha = ref.object.sha;
  const cur = await GH.req('GET', GH.repo(`/contents/${CONTENT_PATH}?ref=${headSha}`));
  if (cur.sha !== S.work.fileSha) {
    const ok = await confirmBox('Content changed meanwhile', 'Someone changed the site content on GitHub after you opened the editor. Publishing replaces their version with yours (theirs stays in History).', 'Publish anyway', false);
    if (!ok) throw new Error('cancelled');
  }
  const base = await GH.req('GET', GH.repo(`/git/commits/${headSha}`));
  S.content.updatedAt = new Date().toISOString();
  const tree = [];
  const blob = await GH.req('POST', GH.repo('/git/blobs'), { content: `${JSON.stringify(S.content, null, 2)}\n`, encoding: 'utf-8' });
  tree.push({ path: CONTENT_PATH, mode: '100644', type: 'blob', sha: blob.sha });
  for (const [name, up] of S.pending.uploads) {
    const b = await GH.req('POST', GH.repo('/git/blobs'), { content: up.b64, encoding: 'base64' });
    tree.push({ path: `${UPLOADS}/${name}`, mode: '100644', type: 'blob', sha: b.sha });
  }
  for (const name of S.pending.deletes) tree.push({ path: `${UPLOADS}/${name}`, mode: '100644', type: 'blob', sha: null });
  const newTree = await GH.req('POST', GH.repo('/git/trees'), { base_tree: base.tree.sha, tree });
  const commit = await GH.req('POST', GH.repo('/git/commits'), {
    message: `${title}\n\nEdited by @${S.me.login} in the admin dashboard.`, tree: newTree.sha, parents: [headSha],
  });

  let pr = S.work.pr;
  if (onMain) {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    const branch = `admin/${stamp}-${Math.random().toString(36).slice(2, 6)}`;
    await GH.req('POST', GH.repo('/git/refs'), { ref: `refs/heads/${branch}`, sha: commit.sha });
    pr = await GH.req('POST', GH.repo('/pulls'), {
      title, head: branch, base: CFG.branch,
      body: `Website changes made by @${S.me.login} in the admin dashboard.\n\nCloudflare Pages adds a preview link to this pull request. Merge it when everything looks right; the live site updates a minute later.`,
    });
  } else {
    await GH.req('PATCH', GH.repo(`/git/refs/heads/${encPath(S.work.branch)}`), { sha: commit.sha });
  }
  localStorage.removeItem(draftKey());
  if (mergeNow) {
    await mergePR(pr);
    toast('Merged — the live site updates in about a minute.');
  } else {
    toast(onMain ? `Sent for review as pull request #${pr.number}.` : `Added to pull request #${pr.number}.`);
  }
  await loadWorkspace();
  dirty(); route();
}

async function mergePR(pr) {
  try {
    await GH.req('PUT', GH.repo(`/pulls/${pr.number}/merge`), { merge_method: 'squash', commit_title: `${pr.title} (#${pr.number})` });
  } catch (e) {
    if (e.status === 405 || e.status === 409) throw new Error(`Pull request #${pr.number} can't be merged automatically (it conflicts with newer changes). Open it on GitHub to resolve, or close it.`);
    throw e;
  }
  await GH.req('DELETE', GH.repo(`/git/refs/heads/${encPath(pr.head.ref)}`)).catch(() => {});
}

async function closePR(pr) {
  await GH.req('PATCH', GH.repo(`/pulls/${pr.number}`), { state: 'closed' });
  await GH.req('DELETE', GH.repo(`/git/refs/heads/${encPath(pr.head.ref)}`)).catch(() => {});
}

async function discard() {
  if (!(await confirmBox('Discard edits?', 'All edits that have not been published will be lost.', 'Discard'))) return;
  localStorage.removeItem(draftKey());
  await loadWorkspace();
  dirty(); route();
}

// ---------------------------------------------------------------- images
// Resolve an image URL for display inside the admin (new uploads aren't on the live site yet).
function resolveImg(url) {
  const m = /^\/uploads\/([^?#]+)/.exec(url || '');
  if (!m) return url;
  const name = decodeURIComponent(m[1]);
  if (S.pending.uploads.has(name)) return S.pending.uploads.get(name).dataUrl;
  return `https://raw.githubusercontent.com/${CFG.repo}/${encodeURIComponent(S.work.branch)}/${UPLOADS}/${encodeURIComponent(name)}`;
}

const ALLOWED = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'ico', 'pdf'];
async function addUploads(files) {
  const added = [];
  for (const file of files) {
    const ext = file.name.split('.').pop().toLowerCase();
    if (!ALLOWED.includes(ext)) { toast(`${file.name}: use ${ALLOWED.join(', ')}`, true); continue; }
    if (file.size > 10 * 1024 * 1024) { toast(`${file.name} is larger than 10 MB`, true); continue; }
    const dataUrl = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(file); });
    const base = file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'file';
    const name = `${base}-${Math.random().toString(16).slice(2, 8)}.${ext}`;
    S.pending.uploads.set(name, { dataUrl, b64: dataUrl.split(',')[1], size: file.size });
    added.push(name);
  }
  if (added.length) { dirty(); toast(`${added.length} image${added.length > 1 ? 's' : ''} added — included when you publish`); }
  return added;
}

async function listMedia() {
  const items = await GH.req('GET', GH.repo(`/contents/${UPLOADS}?ref=${encodeURIComponent(S.work.branch)}`), null, { allow404: true }) || [];
  const committed = items.filter((i) => i.type === 'file' && !i.name.startsWith('.') && !S.pending.deletes.has(i.name))
    .map((i) => ({ name: i.name, url: `/uploads/${i.name}`, size: i.size, pending: false }));
  const pending = [...S.pending.uploads].map(([name, u]) => ({ name, url: `/uploads/${name}`, size: u.size, pending: true }));
  return [...pending, ...committed];
}

function uploader(onDone) {
  const input = h('input', { type: 'file', accept: 'image/*,.pdf,.ico', multiple: true, hidden: true, onchange: async () => { await addUploads(input.files); input.value = ''; onDone(); } });
  const drop = h('div', { class: 'drop' }, 'Drag images here or ', h('button', { class: 'btn sm', type: 'button', onclick: () => input.click() }, 'Choose files'), input);
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', async (e) => { e.preventDefault(); drop.classList.remove('over'); await addUploads(e.dataTransfer.files); onDone(); });
  return drop;
}

function mediaPicker(onPick) {
  const grid = h('div', { class: 'media-grid' }, h('p', { class: 'muted' }, 'Loading…'));
  const close = modal('Choose an image', [uploader(() => load()), grid]);
  async function load() {
    const files = (await listMedia()).filter((f) => !/\.pdf$/i.test(f.name));
    const pick = (f) => { onPick(f.url); close(); };
    grid.replaceChildren(...(files.length ? files.map((f) => h('div', { class: 'media pick', tabindex: 0, onclick: () => pick(f), onkeydown: (e) => { if (e.key === 'Enter') pick(f); } },
      h('div', { class: 'pic' }, h('img', { src: resolveImg(f.url), alt: '', loading: 'lazy' })),
      h('div', { class: 'meta' }, h('span', {}, f.name), f.pending ? h('span', { class: 'tag warn' }, 'new') : null)))
      : [h('p', { class: 'muted' }, 'No images yet — add one above.')]));
  }
  load().catch((e) => grid.replaceChildren(h('p', { class: 'err' }, e.message)));
}

// ---------------------------------------------------------------- preview
function previewHtml(content, slug, scrollY = 0) {
  const page = content.pages.find((p) => p.slug === slug) || content.pages[0];
  if (!page) return '<p>No pages</p>';
  const helper = `<script>(function(){
var y=${Number(scrollY) || 0};addEventListener('load',function(){scrollTo(0,y)});setTimeout(function(){scrollTo(0,y)},60);
var t;addEventListener('scroll',function(){clearTimeout(t);t=setTimeout(function(){parent.postMessage({gwd:'scroll',y:scrollY},'*')},80)});
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a');if(!a)return;e.preventDefault();
var href=a.getAttribute('href')||'';if(href.charAt(0)==='/'&&href.indexOf('//')!==0)parent.postMessage({gwd:'nav',path:href},'*');},true);
document.addEventListener('submit',function(e){e.preventDefault();},true);})();</script>`;
  let html = renderPage(content, page, { path: `/${page.slug}`, preview: true, extraHead: `<base href="${location.origin}/">`, extraBody: helper });
  html = html.replace(/(["'(])\/uploads\/([^"')\s]+)/g, (m, q, name) => q + resolveImg(`/uploads/${name}`));
  return html;
}

function slugFromPath(path) {
  const p = String(path).split(/[?#]/)[0].replace(/^\/+|\/+$/g, '');
  return p;
}

// Sandboxed iframe (scripts run, but can't reach the admin's token).
function previewFrame(getContent, initialSlug) {
  const frame = h('iframe', { title: 'Preview', sandbox: 'allow-scripts' });
  frame.dataset.slug = initialSlug;
  frame._scroll = 0;
  frame._render = () => { frame.srcdoc = previewHtml(getContent(), frame.dataset.slug, frame._scroll); };
  frame._onMsg = (e) => {
    if (e.source !== frame.contentWindow || !e.data || !e.data.gwd) return;
    if (e.data.gwd === 'scroll') frame._scroll = e.data.y;
    if (e.data.gwd === 'nav') {
      const slug = slugFromPath(e.data.path);
      if (getContent().pages.some((p) => p.slug === slug)) { frame.dataset.slug = slug; frame._scroll = 0; frame._render(); frame.dispatchEvent(new CustomEvent('navigate', { detail: slug })); }
    }
  };
  window.addEventListener('message', frame._onMsg);
  frame._render();
  return frame;
}

function openPreview(slug = '', content = S.content, title = 'Preview') {
  const sel = h('select', { onchange: () => { frame.dataset.slug = sel.value; frame._scroll = 0; frame._render(); } },
    content.pages.map((p) => h('option', { value: p.slug }, `${p.title}  (/${p.slug})`)));
  sel.value = slug;
  const frame = previewFrame(() => content, slug);
  frame.addEventListener('navigate', (e) => { sel.value = e.detail; });
  const wrap = h('div', { class: 'preview-wrap' }, frame);
  const devices = h('div', { class: 'seg', style: 'margin:0' }, [['Desktop', ''], ['Tablet', 'tablet'], ['Phone', 'phone']].map(([l, c], i) =>
    h('button', { class: i ? '' : 'on', onclick: (e) => { devices.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.target)); wrap.className = `preview-wrap ${c}`; } }, l)));
  modal(title, [h('div', { class: 'preview-bar2' }, sel, devices), wrap], { wide: true, onClose: () => window.removeEventListener('message', frame._onMsg) });
}

function refreshLive() {
  const frame = $('#liveFrame');
  if (frame) frame._render();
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
      const thumb = h('img', { class: 'thumb', alt: '', src: val ? resolveImg(val) : null });
      const inp = h('input', { id, value: val ?? '', placeholder: 'Choose or paste an image URL', oninput: (e) => { set(e.target.value); thumb.src = resolveImg(e.target.value); } });
      const apply = (url) => { inp.value = url; thumb.src = url ? resolveImg(url) : ''; set(url); };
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
  function swapOpen(a, b) { const A = open.has(a), B = open.has(b); open.delete(a); open.delete(b); if (A) open.add(b); if (B) open.add(a); }
  function shiftOpen(from, d) { const n = [...open].map((k) => (k >= from ? k + d : k)); open.clear(); n.forEach((k) => open.add(k)); }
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
      h('div', { class: 'add-row' }, h('button', { class: 'btn sm', type: 'button', onclick: () => { arr.push(schemaEmpty(f.fields)); open.add(arr.length - 1); dirty(); draw(); } }, `+ Add ${f.label.replace(/s$/, '').toLowerCase()}`)));
  };
  draw();
  return box;
}

// ---------------------------------------------------------------- non-section schemas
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
const quick = (t, d, href) => h('a', { class: 'stat', href, style: 'text-decoration:none;color:inherit' }, h('b', { style: 'font-size:15px;margin:0 0 4px' }, t), h('span', { class: 'muted' }, d));

function reviewBanner() {
  if (!S.work.pr) return null;
  const pr = S.work.pr;
  return h('div', { class: 'banner' },
    h('div', { class: 'grow' }, h('b', {}, `Changes waiting for review — pull request #${pr.number}`),
      h('div', { class: 'muted small' }, 'You are editing that version. The live site changes when it is merged.')),
    h('a', { class: 'btn sm', href: pr.html_url, target: '_blank', rel: 'noopener' }, 'Open on GitHub ↗'),
    h('a', { class: 'btn sm primary', href: '#/review' }, 'Review & merge'));
}

function vOverview() {
  setCrumbs(['Portal', '#/'], 'Website');
  const c = S.content;
  const sections = c.pages.reduce((n, p) => n + p.sections.length, 0);
  return h('div', {},
    head('getworkdone website', 'Edit anything below, preview it, then Publish. Publishing opens a pull request on GitHub; the live site changes when it is merged.'),
    reviewBanner(),
    h('div', { class: 'cards' },
      h('div', { class: 'stat' }, h('span', { class: 'muted' }, 'Pages'), h('b', {}, c.pages.length)),
      h('div', { class: 'stat' }, h('span', { class: 'muted' }, 'Sections'), h('b', {}, sections)),
      h('div', { class: 'stat' }, h('span', { class: 'muted' }, 'Waiting for review'), h('b', {}, S.openPRs.length)),
      h('div', { class: 'stat' }, h('span', { class: 'muted' }, 'Content last changed'), h('b', { style: 'font-size:15px;margin-top:10px' }, fmtDate(c.updatedAt)))),
    h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', {}, 'Edit a page'), h('a', { class: 'btn sm', href: '#/pages' }, 'All pages')),
      h('div', { class: 'rows' }, c.pages.map((p) => h('div', { class: 'row clickable', onclick: () => { location.hash = `#/pages/${encodeURIComponent(p.id)}`; } },
        h('div', { class: 'grow' }, h('div', { class: 'title' }, p.title), h('div', { class: 'sub' }, `${pageUrl(p)} · ${p.sections.length} sections`)),
        p.published ? h('span', { class: 'tag ok' }, 'Live') : h('span', { class: 'tag warn' }, 'Hidden'), h('span', { class: 'muted' }, '›'))))),
    h('div', { class: 'cards' },
      quick('Menu', 'Navigation links and the menu button.', '#/nav'),
      quick('Footer', 'Contact details, link columns, copyright.', '#/footer'),
      quick('Brand & theme', 'Logo, colors, fonts, SEO, announcement bar.', '#/settings'),
      quick('Media', 'Upload and manage images.', '#/media')));
}

function vPages() {
  setCrumbs('Pages & sections');
  const list = h('div', { class: 'rows' });
  const draw = () => list.replaceChildren(...S.content.pages.map((p, i) => h('div', { class: 'row' },
    h('div', { class: 'grow', style: 'cursor:pointer', onclick: () => { location.hash = `#/pages/${encodeURIComponent(p.id)}`; } },
      h('div', { class: 'title' }, p.title), h('div', { class: 'sub' }, `${pageUrl(p)} · ${p.sections.length} sections`)),
    h('label', { class: 'check small', title: 'Visible on the live site' }, h('input', { type: 'checkbox', checked: p.published, onchange: (e) => { p.published = e.target.checked; dirty(); } }), 'Live'),
    h('button', { class: 'icon-btn', title: 'Move up', disabled: i === 0, onclick: () => { moveIn(S.content.pages, i, -1); dirty(); draw(); } }, '↑'),
    h('button', { class: 'icon-btn', title: 'Move down', disabled: i === S.content.pages.length - 1, onclick: () => { moveIn(S.content.pages, i, 1); dirty(); draw(); } }, '↓'),
    h('button', { class: 'icon-btn', title: 'Preview', onclick: () => openPreview(p.slug) }, '👁'),
    h('button', { class: 'icon-btn', title: 'Duplicate', onclick: () => duplicatePage(p) }, '⧉'),
    h('button', { class: 'icon-btn danger', title: 'Delete', onclick: () => deletePage(p, draw) }, '✕'),
    h('a', { class: 'btn sm', href: `#/pages/${encodeURIComponent(p.id)}` }, 'Edit'))));
  draw();
  return h('div', {}, head('Pages', 'Each page is a stack of sections. Open a page to edit its text, images, buttons and layout.',
    h('button', { class: 'btn primary', onclick: newPage }, '+ New page')), reviewBanner(), h('div', { class: 'panel' }, list));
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
        sections: [{ id: 'hero', type: 'hero', hidden: false, data: { ...schemaEmpty(SECTION_TYPES.hero.fields), heading: st.title.trim() } }] };
      S.content.pages.push(page);
      if (st.addToMenu) S.content.nav.items.push({ label: page.title, href: `/${slug}` });
      dirty(); close(); location.hash = `#/pages/${encodeURIComponent(page.id)}`;
    } }, 'Create page')],
  });
}
function duplicatePage(p) {
  const c = clone(p);
  c.id = uid('page'); c.title = `${p.title} (copy)`; c.slug = uniqueSlug(`${p.slug || 'home'}-copy`); c.published = false;
  S.content.pages.splice(S.content.pages.indexOf(p) + 1, 0, c);
  dirty(); toast('Page duplicated (hidden until you tick Live)'); route();
}
async function deletePage(p, after) {
  const warn = p.slug === '' ? ' This is the home page — the site will show "not found" at / until another page has an empty address.' : '';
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

  const settingsPanel = h('details', { class: 'panel' },
    h('summary', { class: 'panel-h', style: 'cursor:pointer;list-style:none' }, h('h2', {}, 'Page settings & SEO'), h('span', { class: 'muted small' }, `${pageUrl(p)} · ${p.published ? 'Live' : 'Hidden'}`)),
    h('div', { class: 'panel-b' }, h('div', { class: 'fields' }, PAGE_FIELDS.map((f) => (f.kind === 'slug' ? slugField(p) : field(f, p))))));

  const secBox = h('div', {});
  const insertBtn = (i) => (i === 0 ? null : h('div', { class: 'insert' }, h('button', { class: 'btn sm', onclick: () => addSection(i), title: 'Insert a section here' }, '+ Insert section here')));
  const draw = () => {
    secBox.replaceChildren(
      ...p.sections.flatMap((s, i) => [insertBtn(i), sectionCard(s, i)]).filter(Boolean),
      h('div', { style: 'display:flex;justify-content:center;margin-top:12px' }, h('button', { class: 'btn', onclick: () => addSection(p.sections.length) }, '+ Add section')));
  };

  function sectionCard(s, i) {
    const schema = SECTION_TYPES[s.type];
    const isOpen = openSecs.has(s.id);
    const titleEl = h('span', { class: 'sec-title' }, sectionTitle(s));
    const body = h('div', { class: 'sec-b', hidden: !isOpen, oninput: () => { titleEl.textContent = sectionTitle(s); } });
    const stop = (fn) => (e) => { e.stopPropagation(); fn(); };
    function fillBody() {
      if (body.childElementCount) return;
      body.append(
        schema ? fields(schema.fields, s.data || (s.data = {})) : h('p', { class: 'muted' }, `Unknown section type "${s.type}" — edit it under Advanced.`),
        h('div', { class: 'fields', style: 'margin-top:16px;padding-top:14px;border-top:1px dashed var(--border)' },
          field({ key: 'id', label: 'Anchor id (for links like /#id)', kind: 'text' }, s)));
    }
    if (isOpen) fillBody();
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
    let close;
    const grid = h('div', { class: 'type-grid' }, Object.entries(SECTION_TYPES).map(([type, sc]) => h('button', { class: 'type-card', onclick: () => {
      const s = { id: uid(type), type, hidden: false, data: schemaEmpty(sc.fields) };
      p.sections.splice(at, 0, s); openSecs.add(s.id); remember(); dirty(); close(); draw();
      setTimeout(() => secBox.querySelectorAll('.section-card')[at]?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
    } }, h('b', {}, sc.label), h('span', {}, sc.description))));
    close = modal('Add a section', grid);
  }

  draw();
  const editor = h('div', {},
    head(p.title, null,
      h('button', { class: 'btn', onclick: () => { S.liveOpen = !S.liveOpen; localStorage.setItem('gwd-live', S.liveOpen ? '1' : '0'); route(); } }, S.liveOpen ? 'Hide live preview' : 'Show live preview'),
      h('button', { class: 'btn', onclick: () => openPreview(p.slug) }, 'Full preview'),
      p.published ? h('a', { class: 'btn', href: pageUrl(p), target: '_blank', rel: 'noopener' }, 'Live page ↗') : null),
    reviewBanner(), settingsPanel, secBox);

  if (!S.liveOpen) return h('div', { class: 'split' }, editor);
  const frame = previewFrame(() => S.content, p.slug);
  frame.id = 'liveFrame';
  frame.addEventListener('navigate', (e) => {
    const target = S.content.pages.find((x) => x.slug === e.detail);
    if (target && target.id !== p.id) location.hash = `#/pages/${encodeURIComponent(target.id)}`;
  });
  const pane = h('div', { class: 'live-pane' }, h('div', { class: 'bar' }, h('span', {}, 'Live preview — updates as you type'), h('span', { style: 'flex:1' }),
    h('button', { class: 'btn sm', onclick: () => openPreview(p.slug) }, 'Full screen')), frame);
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

function vNav() {
  setCrumbs('Menu');
  const nav = S.content.nav;
  nav.cta = nav.cta || { label: '', href: '' };
  return h('div', {},
    head('Menu', 'The navigation bar at the top of every page.'), reviewBanner(),
    h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', {}, 'Menu links')),
      h('div', { class: 'panel-b' }, listEditor(nav, { key: 'items', label: 'Links', itemLabel: 'label', fields: NAV_ITEM }))),
    h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', {}, 'Highlighted button (right side)'), h('span', { class: 'muted small' }, 'Leave the label blank to hide it')),
      h('div', { class: 'panel-b' }, fields([{ key: 'label', label: 'Label', kind: 'text' }, { key: 'href', label: 'Link', kind: 'url' }], nav.cta))));
}

function vFooter() {
  setCrumbs('Footer');
  return h('div', {}, head('Footer', 'Shown at the bottom of every page.'), reviewBanner(),
    h('div', { class: 'panel' }, h('div', { class: 'panel-b' }, fields(FOOTER_FIELDS, S.content.footer))));
}

function vSettings(tab) {
  setCrumbs('Brand, theme & SEO');
  const names = Object.keys(SETTINGS_TABS);
  const cur = names.includes(tab) ? tab : names[0];
  return h('div', {}, head('Brand, theme & SEO', 'Site-wide settings that apply to every page.', h('button', { class: 'btn', onclick: () => openPreview('') }, 'Preview')),
    reviewBanner(),
    h('div', { class: 'seg' }, names.map((n) => h('button', { class: n === cur ? 'on' : '', onclick: () => { location.hash = `#/settings/${encodeURIComponent(n)}`; } }, n))),
    h('div', { class: 'panel' }, h('div', { class: 'panel-b' }, fields(SETTINGS_TABS[cur], S.content.settings))));
}

function vMedia() {
  setCrumbs('Media');
  const grid = h('div', { class: 'media-grid' }, h('p', { class: 'muted' }, 'Loading…'));
  async function load() {
    const files = await listMedia();
    grid.replaceChildren(...(files.length ? files.map((f) => h('div', { class: 'media' },
      h('a', { class: 'pic', href: resolveImg(f.url), target: '_blank', rel: 'noopener' }, /\.pdf$/i.test(f.name) ? h('b', {}, 'PDF') : h('img', { src: resolveImg(f.url), alt: '', loading: 'lazy' })),
      h('div', { class: 'meta' }, h('span', { title: f.name }, f.name), f.pending ? h('span', { class: 'tag warn' }, 'new') : h('span', { class: 'muted', style: 'flex:none' }, fmtSize(f.size)),
        h('button', { class: 'icon-btn', title: 'Copy link', onclick: () => { navigator.clipboard.writeText(f.url); toast('Link copied'); } }, '⧉'),
        h('button', { class: 'icon-btn danger', title: 'Delete', onclick: async () => {
          const used = JSON.stringify(S.content).includes(f.url);
          if (!(await confirmBox('Delete image?', used ? 'This image is used on the site. Deleting it will leave a broken image.' : `${f.name} will be deleted when you publish.`))) return;
          if (f.pending) S.pending.uploads.delete(f.name); else S.pending.deletes.add(f.name);
          dirty(); load();
        } }, '✕'))))
      : [h('div', { class: 'empty' }, 'No images yet.')]));
  }
  load().catch((e) => grid.replaceChildren(h('p', { class: 'err' }, e.message)));
  return h('div', {}, head('Media', 'Images you can use anywhere on the site (max 10 MB each). New images go live with your next publish.'), reviewBanner(), uploader(load), grid);
}

async function vReview() {
  setCrumbs('Review & merge');
  await loadPRsOnly();
  const rows = S.openPRs.map((pr) => h('div', { class: 'row' },
    h('div', { class: 'grow' }, h('div', { class: 'title' }, `#${pr.number} ${pr.title}`),
      h('div', { class: 'sub' }, `Opened ${fmtDate(pr.created_at)} by @${pr.user.login} · branch ${pr.head.ref}`)),
    h('a', { class: 'btn sm', href: pr.html_url, target: '_blank', rel: 'noopener' }, 'Open on GitHub ↗'),
    h('button', { class: 'btn sm danger', onclick: async () => {
      if (!(await confirmBox(`Close #${pr.number} without merging?`, 'These changes will not go live. They stay visible on GitHub as a closed pull request.', 'Close it'))) return;
      try { await closePR(pr); toast(`Closed #${pr.number}`); await reload(); } catch (e) { toast(e.message, true); }
    } }, 'Close'),
    h('button', { class: 'btn sm primary', onclick: async () => {
      if (isDirty()) return toast('Publish or discard your current edits first.', true);
      if (!(await confirmBox(`Merge #${pr.number}?`, 'The changes go live on the website about a minute after merging.', 'Merge', false))) return;
      try { await mergePR(pr); toast('Merged — the live site updates in about a minute.'); await reload(); } catch (e) { toast(e.message, true); }
    } }, 'Merge')));
  return h('div', {},
    head('Review & merge', 'Published edits wait here as pull requests. Check the Cloudflare preview link on the pull request, then merge to go live.'),
    h('div', { class: 'panel' }, rows.length ? h('div', { class: 'rows' }, rows) : h('div', { class: 'empty' }, 'Nothing waiting for review. The live site matches the latest content.')),
    h('p', { class: 'muted small' }, 'Code changes made in other branches (for example by a developer or a Claude session) are reviewed on GitHub as usual: ',
      h('a', { href: `https://github.com/${CFG.repo}/pulls`, target: '_blank', rel: 'noopener' }, 'all pull requests ↗')));
}

async function loadPRsOnly() {
  const prs = await GH.req('GET', GH.repo(`/pulls?state=open&base=${encodeURIComponent(CFG.branch)}&per_page=50`));
  S.openPRs = prs.filter((p) => p.head.ref.startsWith('admin/') && p.head.repo && p.head.repo.full_name === CFG.repo)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const b = $('#prCount'); b.hidden = !S.openPRs.length; b.textContent = S.openPRs.length;
}

async function reload() {
  await loadWorkspace();
  dirty(); route();
}

async function inboxApi(path = '', opts = {}) {
  const res = await fetch(`/api/messages${path}`, { ...opts, headers: { Authorization: `Bearer ${GH.token}`, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) } });
  const data = await res.json().catch(() => null);
  if (!data) throw new Error('The Inbox only works on the deployed site (Cloudflare Pages).');
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

async function vInbox() {
  setCrumbs('Inbox');
  let msgs;
  try { msgs = await inboxApi(); } catch (e) {
    return h('div', {}, head('Inbox', 'Messages sent through the contact form.'), h('div', { class: 'panel' }, h('div', { class: 'empty' }, e.message)));
  }
  const box = h('div', { class: 'panel' });
  const draw = () => box.replaceChildren(msgs.length ? h('div', { class: 'rows' }, msgs.map((m) => {
    const body = h('div', { hidden: true },
      h('div', { class: 'msg-body' }, m.message),
      h('div', { class: 'top-actions' },
        h('a', { class: 'btn sm primary', href: `mailto:${m.email}?subject=${encodeURIComponent('Re: your project enquiry')}` }, 'Reply by email'),
        m.phone ? h('a', { class: 'btn sm', href: `tel:${m.phone}` }, `Call ${m.phone}`) : null,
        h('button', { class: 'btn sm', onclick: async () => { m.read = !m.read; await inboxApi(`/${encodeURIComponent(m.id)}`, { method: 'PATCH', body: JSON.stringify({ read: m.read }) }); draw(); updateUnread(msgs); } }, m.read ? 'Mark unread' : 'Mark read'),
        h('button', { class: 'btn sm danger', onclick: async () => {
          if (!(await confirmBox('Delete message?', `From ${m.name}.`))) return;
          await inboxApi(`/${encodeURIComponent(m.id)}`, { method: 'DELETE' }); msgs.splice(msgs.indexOf(m), 1); draw(); updateUnread(msgs);
        } }, 'Delete')));
    return h('div', { class: 'row', style: 'flex-direction:column;align-items:stretch' },
      h('div', { style: 'display:flex;gap:12px;align-items:center;cursor:pointer', onclick: () => {
        body.hidden = !body.hidden;
        if (!m.read) { m.read = true; inboxApi(`/${encodeURIComponent(m.id)}`, { method: 'PATCH', body: JSON.stringify({ read: true }) }).then(() => updateUnread(msgs)); draw(); }
      } },
        h('div', { class: 'grow' }, h('div', { class: 'title' }, m.name, m.company ? h('span', { class: 'muted' }, ` · ${m.company}`) : null),
          h('div', { class: 'sub' }, `${m.email} — ${m.message.slice(0, 120)}`)),
        !m.read ? h('span', { class: 'tag unread' }, 'New') : null, h('span', { class: 'muted small' }, fmtDate(m.receivedAt))),
      body);
  })) : h('div', { class: 'empty' }, 'No messages yet. Enquiries from the contact form appear here.'));
  draw();
  return h('div', {}, head('Inbox', 'Messages sent through the contact form.'), box);
}

function updateUnread(msgs) {
  const n = msgs.filter((m) => !m.read).length;
  const b = $('#unread'); b.hidden = !n; b.textContent = n;
}

async function vHistory() {
  setCrumbs('History');
  const commits = await GH.req('GET', GH.repo(`/commits?path=${encodeURIComponent(CONTENT_PATH)}&sha=${encodeURIComponent(CFG.branch)}&per_page=40`));
  const load = async (sha) => {
    const f = await GH.req('GET', GH.repo(`/contents/${CONTENT_PATH}?ref=${sha}`));
    return JSON.parse(b64ToText(f.content));
  };
  return h('div', {}, head('History', 'Every version of the live site content (from the GitHub history of main). Preview any version, or load it into the editor to put it back.'),
    h('div', { class: 'panel' }, commits.length ? h('div', { class: 'rows' }, commits.map((c, i) => h('div', { class: 'row' },
      h('div', { class: 'grow' }, h('div', { class: 'title' }, c.commit.message.split('\n')[0], i === 0 ? h('span', { class: 'tag ok', style: 'margin-left:8px' }, 'live') : null),
        h('div', { class: 'sub' }, `${fmtDate(c.commit.author.date)} · ${c.author ? `@${c.author.login}` : c.commit.author.name}`)),
      h('a', { class: 'btn sm', href: c.html_url, target: '_blank', rel: 'noopener' }, 'Changes ↗'),
      h('button', { class: 'btn sm', onclick: async () => { try { openPreview('', await load(c.sha), `Version from ${fmtDate(c.commit.author.date)}`); } catch (e) { toast(e.message, true); } } }, 'Preview'),
      i === 0 ? null : h('button', { class: 'btn sm', onclick: async () => {
        if (isDirty() && !(await confirmBox('Replace your edits?', 'Loading this version replaces your unpublished edits.', 'Load version', false))) return;
        try {
          const old = await load(c.sha);
          old.updatedAt = S.content.updatedAt; S.content = old; dirty();
          toast('Old version loaded — Publish to send it for review'); location.hash = '#/';
        } catch (e) { toast(e.message, true); }
      } }, 'Restore'))))
      : h('div', { class: 'empty' }, 'No history yet.')));
}

function vAccount() {
  setCrumbs('Admins');
  return h('div', {}, head('Admins', 'Admin access is managed on GitHub.'),
    h('div', { class: 'panel' }, h('div', { class: 'row' },
      S.me.avatar_url ? h('img', { src: S.me.avatar_url, alt: '', width: 40, height: 40, style: 'border-radius:50%' }) : null,
      h('div', { class: 'grow' }, h('div', { class: 'title' }, S.me.name || S.me.login), h('div', { class: 'sub' }, `Signed in as @${S.me.login} with a GitHub token`)),
      h('button', { class: 'btn sm', onclick: () => signOut() }, 'Sign out'))),
    h('div', { class: 'panel' }, h('div', { class: 'panel-b' },
      h('h3', { style: 'margin-bottom:8px' }, 'Who can edit the website?'),
      h('p', {}, 'Anyone with write access to the GitHub repository ', h('b', {}, CFG.repo), ' can sign in here with their own GitHub token.'),
      h('ul', {},
        h('li', {}, h('b', {}, 'Add an admin: '), 'invite them as a collaborator with Write access, then send them this page.'),
        h('li', {}, h('b', {}, 'Remove an admin: '), 'remove them as a collaborator. Their token stops working immediately.'),
        h('li', {}, h('b', {}, 'Lost device: '), 'delete the token at github.com → Settings → Developer settings → Personal access tokens.')),
      h('div', { class: 'top-actions', style: 'margin-top:12px' },
        h('a', { class: 'btn', href: `https://github.com/${CFG.repo}/settings/access`, target: '_blank', rel: 'noopener' }, 'Manage collaborators ↗'),
        h('a', { class: 'btn', href: 'https://github.com/settings/personal-access-tokens', target: '_blank', rel: 'noopener' }, 'My tokens ↗')))));
}

function vAdvanced() {
  setCrumbs('Advanced');
  const ta = h('textarea', { class: 'code', rows: 24, spellcheck: 'false', value: JSON.stringify(S.content, null, 2) });
  const fileIn = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
    try { ta.value = JSON.stringify(JSON.parse(await fileIn.files[0].text()), null, 2); toast('File loaded — click Apply to use it'); } catch { toast('That file is not valid JSON', true); }
  } });
  const download = () => {
    const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(S.content, null, 2)], { type: 'application/json' })), download: `getworkdone-content-${new Date().toISOString().slice(0, 10)}.json` });
    document.body.append(a); a.click(); a.remove();
  };
  return h('div', {}, head('Advanced', `Raw access to all site content (${CONTENT_PATH} in the repository). Changes here still need Publish.`),
    h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', {}, 'Backup & restore'),
      h('div', { class: 'top-actions' },
        h('button', { class: 'btn sm', onclick: download }, 'Download backup (.json)'),
        h('button', { class: 'btn sm', onclick: () => fileIn.click() }, 'Load backup file…'), fileIn,
        h('button', { class: 'btn sm danger', onclick: async () => {
          if (!(await confirmBox('Load the original content?', 'Replaces all content in the editor with the original getworkdone.space content. Nothing changes on the site until you publish.', 'Load original'))) return;
          try {
            const f = await GH.req('GET', GH.repo(`/contents/data/seed.json?ref=${encodeURIComponent(S.work.branch)}`));
            const c = JSON.parse(b64ToText(f.content)); c.updatedAt = S.content.updatedAt; S.content = c; dirty(); route();
          } catch (e) { toast(e.message, true); }
        } }, 'Reset to original'))),
      h('div', { class: 'panel-b' }, ta, h('div', { style: 'margin-top:12px;display:flex;gap:8px' },
        h('button', { class: 'btn primary', onclick: () => {
          try { const c = JSON.parse(ta.value); c.updatedAt = S.content.updatedAt; S.content = c; dirty(); toast('Applied — review, then Publish'); } catch (e) { toast(`Invalid JSON: ${e.message}`, true); }
        } }, 'Apply JSON'),
        h('button', { class: 'btn', onclick: () => { ta.value = JSON.stringify(S.content, null, 2); } }, 'Reload from editor')))));
}

// ---------------------------------------------------------------- service portal
// One place to reach every Getworkdone service's admin. The list lives in
// content.portal (data/content.json) and is edited and published like the rest of the site.
const PORTAL_GROUPS = ['Website', 'AI creator tools', 'Production & content', 'Desktop apps', 'Other'];
const SERVICE_FIELDS = [
  { key: 'name', label: 'Name', kind: 'text' },
  { key: 'icon', label: 'Logo (the app’s own icon)', kind: 'image', help: 'Square image works best. Leave blank to show the badge letters instead.' },
  { key: 'code', label: 'Badge letters (1–3, used when there is no logo)', kind: 'text' },
  { key: 'color', label: 'Badge color', kind: 'color' },
  { key: 'group', label: 'Group', kind: 'select', options: PORTAL_GROUPS },
  { key: 'description', label: 'What it is / what you manage there', kind: 'text', wide: true },
  { key: 'adminUrl', label: 'Admin address', kind: 'text', placeholder: 'https://….getworkdone.space/admin', help: 'Where “Open admin” goes. Leave blank if the service has no admin page yet.' },
  { key: 'appUrl', label: 'App / public address', kind: 'text', placeholder: 'https://….getworkdone.space/' },
  { key: 'embedUrl', label: 'Show inside this dashboard (optional)', kind: 'text', placeholder: 'https://…/admin?embed=1', help: 'Only works if the service allows being shown in a frame. Leave blank to always open in a new tab.' },
  { key: 'signIn', label: 'How you sign in there', kind: 'text', placeholder: 'e.g. 4-digit code, Google account' },
  { key: 'note', label: 'Note for admins', kind: 'text', wide: true },
];

const safeHref = (u) => (/^https?:\/\//i.test(u || '') || /^#\//.test(u || '') ? u : null);
const isExternal = (u) => /^https?:\/\//i.test(u || '');
const hostOf = (u) => { try { return new URL(u).host; } catch { return ''; } };
const badgeColor = (s) => (/^#[0-9a-f]{3,8}$/i.test(s.color || '') ? s.color : '#64748b');
// The service's logo if it has one, else colored letters.
function serviceBadge(s, cls = 'svc-badge') {
  const icon = s.icon && (/^\/(?!\/)/.test(s.icon) || /^https:\/\//i.test(s.icon)) ? resolveImg(s.icon) : '';
  const letters = (s.code || s.name.slice(0, 2)).slice(0, 3);
  if (!icon) return h('span', { class: cls, style: `--c:${badgeColor(s)}` }, cls === 'svc-badge' ? letters : '');
  const img = h('img', { class: `${cls} has-img`, src: icon, alt: '', loading: 'lazy', decoding: 'async' });
  img.addEventListener('error', () => img.replaceWith(h('span', { class: cls, style: `--c:${badgeColor(s)}` }, cls === 'svc-badge' ? letters : '')), { once: true });
  return img;
}
const portal = () => {
  if (!S.content.portal || typeof S.content.portal !== 'object') S.content.portal = { intro: '', services: [] };
  if (!Array.isArray(S.content.portal.services)) S.content.portal.services = [];
  return S.content.portal;
};
const services = () => portal().services.filter((s) => s && s.name);
const serviceById = (id) => services().find((s) => s.id === id);
// The address whose health we check: the admin page if it is external, else the app.
const ownHost = (u) => /(^|\.)getworkdone\.space$/i.test(hostOf(u));
const probeUrl = (s) => [s.adminUrl, s.appUrl].find((u) => isExternal(u) && ownHost(u)) || '';

S.status = new Map(); // url -> { status, ms, error }
S.statusAt = null;
let statusInflight = null;
function checkStatus(force = false) {
  if (statusInflight) return statusInflight;
  if (!force && S.statusAt && Date.now() - S.statusAt < 120e3) return Promise.resolve();
  const urls = [...new Set(services().map(probeUrl).filter(Boolean))];
  statusInflight = fetch('/api/status', { method: 'POST', headers: { Authorization: `Bearer ${GH.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ urls }) })
    .then(async (res) => {
      const data = await res.json().catch(() => null);
      if (!data) throw new Error('Status checks only work on the deployed site (Cloudflare Pages).');
      if (!res.ok) throw new Error(data.error || res.statusText);
      S.status = new Map(data.results.map((r) => [r.url, r]));
      S.statusAt = Date.now();
    })
    .finally(() => { statusInflight = null; });
  return statusInflight;
}

function statusInfo(s) {
  const u = probeUrl(s);
  if (s.adminUrl && !isExternal(s.adminUrl)) return { cls: 'ok', text: 'Built in' };
  if (!u) return null;
  const r = S.status.get(u);
  if (!r) return { cls: '', text: S.statusAt ? 'Not checked' : 'Checking…' };
  const c = r.status;
  if (c >= 200 && c < 400) return { cls: 'ok', text: c >= 300 ? 'Online · redirects' : 'Online', title: `${c} · ${r.ms} ms` };
  if (c === 401 || c === 403) return { cls: 'ok', text: 'Online · sign-in', title: `${c} · ${r.ms} ms` };
  if (c === 404) return { cls: 'warn', text: 'Page not found', title: `404 at ${u}` };
  if (c === 0) return { cls: 'bad', text: r.error === 'not checked (outside getworkdone.space)' ? 'Not checked' : 'Unreachable', title: r.error };
  return { cls: 'bad', text: `Error ${c}`, title: `${c} · ${r.ms} ms` };
}

function serviceLinks(s, { compact } = {}) {
  const admin = safeHref(s.adminUrl);
  const app = safeHref(s.appUrl);
  const out = [];
  if (admin && !isExternal(admin)) out.push(h('a', { class: 'btn sm primary', href: admin }, 'Manage'));
  else if (admin) out.push(h('a', { class: 'btn sm primary', href: admin, target: '_blank', rel: 'noopener' }, 'Open admin ↗'));
  if (safeHref(s.embedUrl)) out.push(h('a', { class: 'btn sm', href: `#/app/${encodeURIComponent(s.id)}` }, compact ? 'Here' : 'Open here'));
  if (app && app !== admin) out.push(h('a', { class: 'btn sm', href: app, target: '_blank', rel: 'noopener' }, admin ? 'App ↗' : 'Open app ↗'));
  return out;
}

function serviceTile(s) {
  const st = statusInfo(s);
  const main = safeHref(s.adminUrl) || safeHref(s.appUrl);
  return h('div', { class: 'svc', 'data-q': `${s.name} ${s.description} ${s.group} ${hostOf(s.adminUrl)} ${hostOf(s.appUrl)}`.toLowerCase() },
    h('a', { class: 'svc-main', href: main || null, target: main && isExternal(main) ? '_blank' : null, rel: main && isExternal(main) ? 'noopener' : null },
      serviceBadge(s),
      h('span', { class: 'svc-txt' },
        h('b', {}, s.name),
        h('span', { class: 'muted' }, s.description || ''),
        h('span', { class: 'svc-host' }, hostOf(s.adminUrl) || hostOf(s.appUrl) || (s.adminUrl && !isExternal(s.adminUrl) ? 'this dashboard' : '')))),
    h('div', { class: 'svc-foot' },
      st ? h('span', { class: `dot ${st.cls}`, title: st.title || null }, st.text) : null,
      s.signIn ? h('span', { class: 'muted small' }, `Sign in: ${s.signIn}`) : null,
      !s.adminUrl && probeUrl(s) ? h('span', { class: 'tag warn' }, 'No admin page yet') : null,
      s.note ? h('span', { class: 'muted small' }, s.note) : null),
    h('div', { class: 'svc-actions' }, serviceLinks(s)));
}

function vPortal() {
  setCrumbs('Portal');
  const list = services();
  const groups = [...new Set([...PORTAL_GROUPS, ...list.map((s) => s.group || 'Other')])];
  const body = h('div', {});
  const draw = () => body.replaceChildren(...groups.map((g) => {
    const items = list.filter((s) => (s.group || 'Other') === g);
    if (!items.length) return null;
    return h('section', { class: 'svc-group' }, h('h2', {}, g), h('div', { class: 'svc-grid' }, items.map(serviceTile)));
  }).filter(Boolean));
  const search = h('input', { class: 'svc-search', type: 'search', placeholder: 'Find a service…  ( / )', 'aria-label': 'Find a service',
    oninput: (e) => {
      const q = e.target.value.trim().toLowerCase();
      body.querySelectorAll('.svc').forEach((el) => { el.hidden = q && !el.dataset.q.includes(q); });
      body.querySelectorAll('.svc-group').forEach((g) => { g.hidden = ![...g.querySelectorAll('.svc')].some((el) => !el.hidden); });
    } });
  const stamp = h('span', { class: 'muted small' });
  const setStamp = (msg) => stamp.replaceChildren(msg || (S.statusAt ? `Status checked ${new Date(S.statusAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''));
  const refresh = (force) => checkStatus(force).then(() => { draw(); setStamp(); }, (e) => { S.statusAt = S.statusAt || Date.now(); draw(); setStamp(e.message); });
  draw(); setStamp();
  refresh(false);
  const unread = Number($('#unread').textContent) || 0;
  return h('div', {},
    head('Getworkdone admin', portal().intro || 'Every service in one place.',
      h('button', { class: 'btn', onclick: (e) => { e.target.disabled = true; setStamp('Checking…'); refresh(true).finally(() => { e.target.disabled = false; }); } }, '↻ Check status'),
      h('a', { class: 'btn', href: '#/portal-edit' }, 'Edit services')),
    h('div', { class: 'portal-bar' }, search, stamp,
      S.openPRs.length ? h('a', { class: 'tag warn', href: '#/review' }, `${S.openPRs.length} website change${S.openPRs.length > 1 ? 's' : ''} waiting for review`) : null,
      unread ? h('a', { class: 'tag unread', href: '#/inbox' }, `${unread} unread message${unread > 1 ? 's' : ''}`) : null),
    list.length ? body : h('div', { class: 'panel empty' }, 'No services yet. ', h('a', { href: '#/portal-edit' }, 'Add the first one')));
}

function vPortalEdit() {
  setCrumbs(['Portal', '#/'], 'Edit services');
  const p = portal();
  for (const s of p.services) if (!s.id) s.id = uid('svc');
  const editor = listEditor(p, { key: 'services', label: 'Services', itemLabel: 'name', fields: SERVICE_FIELDS });
  // Give new services an id as soon as they're added.
  editor.addEventListener('click', () => setTimeout(() => { for (const s of p.services) if (!s.id) s.id = uid('svc'); }), true);
  return h('div', {},
    head('Edit services', 'Add, remove or reorder the services on the portal. Changes go live through Publish, like any other edit.',
      h('a', { class: 'btn', href: '#/' }, '← Back to portal')),
    h('div', { class: 'panel' }, h('div', { class: 'panel-b' },
      fields([{ key: 'intro', label: 'Line under the portal title', kind: 'text', wide: true }], p),
      h('div', { class: 'lbl', style: 'margin-top:14px' }, 'Services'), editor)));
}

function vApp(id) {
  const s = serviceById(id);
  if (!s || !safeHref(s.embedUrl)) { location.hash = '#/'; return h('div', {}); }
  setCrumbs(['Portal', '#/'], s.name);
  view().classList.add('wide');
  const frame = h('iframe', { src: s.embedUrl, title: s.name, loading: 'lazy', referrerpolicy: 'strict-origin',
    style: 'display:block;width:100%;height:calc(100vh - 190px);min-height:560px;border:0;border-radius:14px;background:#fbf8f4' });
  return h('div', {},
    head(s.name, `${s.description || ''}${s.signIn ? ` · Sign in with: ${s.signIn}` : ''}. If this stays blank, the service doesn't allow being shown here — open it in a new tab.`, ...serviceLinks({ ...s, embedUrl: '' })),
    h('div', { class: 'panel', style: 'padding:0;overflow:hidden' }, frame));
}

// Sidebar list of services, kept in sync with the portal list.
function drawServiceNav() {
  const nav = $('#svcNav');
  if (!nav || !S.content) return;
  const [, a = '', b = ''] = location.hash.replace(/^#/, '').split('/');
  nav.replaceChildren(...services().filter((s) => s.id !== 'site').map((s) => {
    const embed = safeHref(s.embedUrl);
    const href = embed ? `#/app/${encodeURIComponent(s.id)}` : safeHref(s.adminUrl) || safeHref(s.appUrl);
    if (!href) return null;
    const ext = isExternal(href);
    return h('a', { href, target: ext ? '_blank' : null, rel: ext ? 'noopener' : null, class: a === 'app' && decodeURIComponent(b) === s.id ? 'on' : null },
      serviceBadge(s, 'svc-mini'), s.name, ext ? h('span', { class: 'ext' }, '↗') : null);
  }).filter(Boolean));
}

// ---------------------------------------------------------------- router
async function route() {
  const [, a = '', b = ''] = location.hash.replace(/^#/, '').split('/');
  const v = view();
  v.classList.remove('wide');
  document.querySelectorAll('.side-nav a[data-view]').forEach((l) => l.classList.toggle('on', l.dataset.view === (a || 'portal')));
  drawServiceNav();
  $('#side').classList.remove('open');
  const map = { '': vPortal, site: vOverview, 'portal-edit': vPortalEdit, app: () => vApp(decodeURIComponent(b)), promptbuild: () => vApp('promptbuild'), pages: () => (b ? vPage(decodeURIComponent(b)) : vPages()), nav: vNav, footer: vFooter, settings: () => vSettings(decodeURIComponent(b)),
    media: vMedia, review: vReview, inbox: vInbox, history: vHistory, account: vAccount, advanced: vAdvanced };
  refreshLinkList();
  try {
    v.replaceChildren(await (map[a] || vPortal)());
  } catch (e) { v.replaceChildren(h('div', { class: 'empty' }, `Could not load: ${e.message}`)); }
  if (location.hash !== S.lastHash) window.scrollTo(0, 0);
  S.lastHash = location.hash;
}

// ---------------------------------------------------------------- sign in / out
function signOut(reason) {
  sessionStorage.removeItem(TOKEN_KEY); localStorage.removeItem(TOKEN_KEY);
  GH.token = ''; S.ready = false;
  window.onbeforeunload = null;
  showSignin(reason);
}

function showSignin(reason) {
  $('#app').hidden = true;
  $('#signin').hidden = false;
  $('#err').textContent = reason || '';
}

async function signIn(token) {
  GH.token = token;
  const [me, repo] = await Promise.all([GH.req('GET', '/user'), GH.req('GET', GH.repo(''))]);
  if (!repo.permissions || !repo.permissions.push) throw new Error(`@${me.login} does not have write access to ${CFG.repo}.`);
  S.me = me;
  return me;
}

async function start() {
  $('#me').textContent = `(@${S.me.login})`;
  $('#signin').hidden = true;
  $('#app').hidden = false;
  await loadWorkspace();
  S.ready = true;
  // Offer to recover edits from a closed tab.
  try {
    const d = localStorage.getItem(draftKey());
    if (d && d !== S.savedJson) {
      if (await confirmBox('Recover unpublished edits?', 'You have edits from an earlier visit that were never published.', 'Recover', false)) S.content = JSON.parse(d);
      else localStorage.removeItem(draftKey());
    }
  } catch { /* ignore */ }
  dirty();
  route();
  inboxApi().then(updateUnread).catch(() => {});
}

function initSignin() {
  document.querySelectorAll('.repo-name').forEach((el) => { el.textContent = CFG.repo; });
  document.querySelectorAll('.repo-short').forEach((el) => { el.textContent = CFG.repo.split('/')[1]; });
  const [owner] = CFG.repo.split('/');
  const params = new URLSearchParams({ name: `${CFG.repo.split('/')[1]} admin (${new Date().toISOString().slice(0, 10)})`, description: `Edit ${CFG.siteUrl} from the admin dashboard`, target_name: owner, expires_in: '365', contents: 'write', pull_requests: 'write' });
  $('#tokenLink').href = `https://github.com/settings/personal-access-tokens/new?${params}`;
  $('#login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const token = String(fd.get('token') || '').trim();
    const btn = e.target.querySelector('button');
    $('#err').textContent = ''; btn.disabled = true; btn.textContent = 'Checking…';
    try {
      await signIn(token);
      (fd.get('remember') ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
      e.target.reset();
      await start();
    } catch (x) { GH.token = ''; $('#err').textContent = x.message; } finally { btn.disabled = false; btn.textContent = 'Sign in'; }
  });
}

window.addEventListener('hashchange', () => { if (S.ready) route(); });
window.addEventListener('beforeunload', (e) => { if (S.ready && isDirty()) { e.preventDefault(); e.returnValue = ''; } });
document.addEventListener('keydown', (e) => { if (S.ready && (e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); openPublish(); } });
document.addEventListener('keydown', (e) => {
  const t = e.target;
  if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) return;
  const box = $('.svc-search');
  if (box) { e.preventDefault(); box.focus(); }
});
$('#saveBtn').addEventListener('click', openPublish);
$('#discardBtn').addEventListener('click', discard);
$('#previewBtn').addEventListener('click', () => {
  const [, a, b] = location.hash.replace(/^#/, '').split('/');
  const p = a === 'pages' && b && S.content.pages.find((x) => x.id === decodeURIComponent(b));
  openPreview(p ? p.slug : '');
});
$('#menuToggle').addEventListener('click', () => $('#side').classList.toggle('open'));
$('#logout').addEventListener('click', async () => {
  if (isDirty() && !(await confirmBox('Sign out?', 'Your unpublished text edits are kept on this computer and offered back next time. New images that were not published will be lost.', 'Sign out', false))) return;
  signOut();
});

initSignin();
const saved = sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY);
if (saved) {
  signIn(saved).then(start).catch((e) => signOut(e.message === 'Signed out' ? '' : `Please sign in again (${e.message})`));
} else showSignin();
})();

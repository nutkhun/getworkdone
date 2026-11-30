// Minimal GitHub REST client used when STORAGE=github.
'use strict';

const API = process.env.GITHUB_API_URL || 'https://api.github.com';
const REPO = process.env.GITHUB_REPO || '';
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const TOKEN = process.env.GITHUB_TOKEN || '';

async function gh(method, path, { body, raw = false, allow404 = false } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'getworkdone-admin',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (allow404 && res.status === 404) return null;
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let msg = text;
    try { msg = JSON.parse(text).message; } catch { /* keep text */ }
    const e = new Error(`GitHub ${method} ${path.split('?')[0]} failed (${res.status}): ${msg}`);
    e.status = res.status;
    throw e;
  }
  if (raw) return Buffer.from(await res.arrayBuffer());
  return res.status === 204 ? null : res.json();
}

const enc = (p) => p.split('/').map(encodeURIComponent).join('/');
const repoPath = (p) => `/repos/${REPO}${p}`;

// Returns { sha, buf } or null when missing.
async function getFile(path, ref = BRANCH) {
  const meta = await gh('GET', repoPath(`/contents/${enc(path)}?ref=${encodeURIComponent(ref)}`), { allow404: true });
  if (!meta) return null;
  const buf = meta.content && meta.encoding === 'base64'
    ? Buffer.from(meta.content, 'base64')
    : await gh('GET', repoPath(`/contents/${enc(path)}?ref=${encodeURIComponent(ref)}`), { raw: true });
  return { sha: meta.sha, buf };
}

async function getRaw(path, ref = BRANCH) {
  return gh('GET', repoPath(`/contents/${enc(path)}?ref=${encodeURIComponent(ref)}`), { raw: true, allow404: true });
}

async function putFile(path, buf, message, sha, branch = BRANCH) {
  const out = await gh('PUT', repoPath(`/contents/${enc(path)}`), {
    body: { message, content: Buffer.from(buf).toString('base64'), branch, ...(sha ? { sha } : {}) },
  });
  return { sha: out.content.sha, commit: out.commit.sha };
}

async function deleteFile(path, sha, message, branch = BRANCH) {
  await gh('DELETE', repoPath(`/contents/${enc(path)}`), { body: { message, sha, branch } });
}

async function listDir(path, ref = BRANCH) {
  const out = await gh('GET', repoPath(`/contents/${enc(path)}?ref=${encodeURIComponent(ref)}`), { allow404: true });
  return Array.isArray(out) ? out : [];
}

async function listCommits(path, perPage = 50, ref = BRANCH) {
  return gh('GET', repoPath(`/commits?path=${encodeURIComponent(path)}&sha=${encodeURIComponent(ref)}&per_page=${perPage}`));
}

// Create an empty orphan branch if it doesn't exist yet (used for private admin data).
async function ensureBranch(branch) {
  const ref = await gh('GET', repoPath(`/git/ref/heads/${enc(branch)}`), { allow404: true });
  if (ref) return;
  const tree = await gh('POST', repoPath('/git/trees'), {
    body: { tree: [{ path: 'README.md', mode: '100644', type: 'blob', content: '# Admin data\n\nEncrypted data used by the admin dashboard (accounts, contact messages). Do not edit by hand.\n' }] },
  });
  const commit = await gh('POST', repoPath('/git/commits'), { body: { message: 'Create admin data branch', tree: tree.sha, parents: [] } });
  await gh('POST', repoPath('/git/refs'), { body: { ref: `refs/heads/${branch}`, sha: commit.sha } });
}

async function checkAccess() {
  const repo = await gh('GET', repoPath(''));
  if (!repo.permissions || !repo.permissions.push) throw new Error(`GITHUB_TOKEN cannot write to ${REPO}. Give it "Contents: Read and write" on that repository.`);
  return repo;
}

module.exports = { REPO, BRANCH, TOKEN, getFile, getRaw, putFile, deleteFile, listDir, listCommits, ensureBranch, checkAccess };

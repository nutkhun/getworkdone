# getworkdone.space

The getworkdone.space website, plus an admin dashboard where you can change all of its text,
menus, pages, images, colors and SEO without touching code.

```
 Admin dashboard (Render)  ── Publish ──▶  this GitHub repo  ── Actions ──▶  GitHub Pages
 getworkdone-admin.onrender.com/admin      data/content.json                 getworkdone.space
                                           public/uploads/
```

- **The live site** is static HTML built from `data/content.json` by `.github/workflows/pages.yml` on every push to `main`.
- **The admin dashboard** is a small Node server (`server.js`). Clicking **Publish** commits `data/content.json`, or an uploaded image, to this repo, and the site rebuilds in about a minute.
- **History** is the repo's commit history. You can preview or restore any version from the admin.
- **Admin accounts and contact-form messages** are stored encrypted (AES-256-GCM, keyed by `SESSION_SECRET`) on the `admin-data` branch. This repo is public, so they never sit there in plain text.

## One-time setup

1. **Turn on GitHub Pages.** Go to repo **Settings → Pages**, set **Source: GitHub Actions**, and set **Custom domain: `getworkdone.space`**. Then open **Actions**, select "Deploy site to GitHub Pages", and click **Run workflow** once.
2. **Create a token for the admin.** Go to https://github.com/settings/personal-access-tokens/new and create a fine-grained token. Set **Repository access** to *Only select repositories → getworkdone* and **Permissions → Contents** to *Read and write*. Copy the token.
3. **Deploy the admin to Render.** Open https://render.com/deploy?repo=https://github.com/nutkhun/getworkdone, sign in with GitHub, paste the token into `GITHUB_TOKEN`, and choose an `ADMIN_PASSWORD`. Everything else is filled in by `render.yaml`.
4. **Point the domain at GitHub Pages.** In Cloudflare DNS for getworkdone.space:
   - Delete the records that currently point to the old site.
   - Add `A @` → `185.199.108.153`, `185.199.109.153`, `185.199.110.153` and `185.199.111.153`.
   - Add `CNAME www` → `nutkhun.github.io`.
   - Set them to **DNS only** (grey cloud) until GitHub shows the HTTPS certificate as issued. After that, tick **Enforce HTTPS** in Settings → Pages.
5. Sign in at `https://<your-render-app>.onrender.com/admin` and click **Publish** once. This fills in the contact-form address so enquiries reach the admin Inbox.

Render's free plan sleeps when idle, so the first admin load or contact-form message after a quiet period takes about 30 seconds. The public site is unaffected because GitHub Pages serves it.

## What the admin can edit

| Area | What you can change |
|---|---|
| **Pages & sections** | Create, duplicate, reorder, hide or delete pages. Each page is a stack of sections (hero, cards, steps, interactive tabs, comparison, stats, tags, checklist, text, filterable grid, gallery, call to action, contact form, custom HTML). You can edit every field, with a live preview next to the editor. |
| **Menu** | Menu links (add, reorder, hide) and the highlighted button. |
| **Footer** | Tagline, contact details, link columns, copyright. |
| **Brand, theme & SEO** | Site name, logo, favicon, colors, fonts, SEO, announcement bar, custom CSS, analytics/head code. |
| **Media** | Upload images by drag and drop. |
| **Inbox** | Contact-form messages. |
| **History** | Every published version, with preview and restore. |
| **Admins** | Add or remove admins and change passwords. |

## Run locally

```bash
npm install
ADMIN_PASSWORD=some-long-password npm start      # http://localhost:3000 and /admin
```

Without `STORAGE=github`, everything is stored on local disk (`data/`, `public/uploads/`), and
you commit `data/content.json` yourself. `node scripts/build-static.js` builds the static site into `dist/`.

## Code map

- `server.js`: public pages, admin API, auth.
- `lib/render.js`: HTML for each section type. `lib/schemas.js`: the fields the admin shows for each type.
- `lib/store.js`: storage (local disk or GitHub). `lib/github.js`: GitHub API client. `lib/auth.js`: accounts and sessions.
- `admin/`: the dashboard UI (plain JS, no build step).
- `data/content.json`: the live content. `data/seed.json`: the original content, used by "Reset".

## Security notes

Passwords are hashed with scrypt. Sessions are signed HttpOnly SameSite=Strict cookies. Login is rate-limited.
Admin write requests require a CSRF header. Uploads are limited to images and PDF. The contact form has a honeypot
and a rate limit. **Keep `SESSION_SECRET` unchanged:** changing it signs everyone out and makes the encrypted accounts and messages unreadable.

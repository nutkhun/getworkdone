# getworkdone.space: website + admin dashboard

The getworkdone.space site, rendered from editable content, with a password-protected
admin dashboard at **/admin**. Admins can change the site's text, menus, pages, images,
colors and SEO without touching code.

## Run it

```bash
npm install
cp .env.example .env      # then set ADMIN_PASSWORD
npm start
```

- Website: http://localhost:3000
- Admin: http://localhost:3000/admin (sign in with `ADMIN_USER` / `ADMIN_PASSWORD`)

If `ADMIN_PASSWORD` isn't set on first start, a random password is printed to the console.
After the first start, accounts are stored in `data/auth.json`. You manage them from
**Admin → Admins & password**, and the env vars are no longer used.

## What the admin can edit

| Area | What you can change |
|---|---|
| **Pages & sections** | Create, duplicate, reorder, hide or delete pages. Each page is a stack of sections (hero, cards, steps, interactive tabs, comparison, stats, tags, checklist, text, filterable grid, gallery, call to action, contact form, custom HTML). You can add, reorder, hide or duplicate sections and edit every field. A live preview updates as you type. |
| **Menu** | Menu links (add, reorder, hide) and the highlighted button. |
| **Footer** | Tagline, contact details, link columns, copyright and closing line. |
| **Brand, theme & SEO** | Site name, logo, favicon, colors, fonts (Google Fonts), corner radius, SEO titles and descriptions, announcement bar, custom CSS, analytics/head code. |
| **Media** | Upload images by drag and drop, copy links, delete files. |
| **Inbox** | Messages from the contact form (reply, mark read, delete). |
| **History** | Every publish keeps the previous version (last 100). You can preview or restore any of them. |
| **Advanced** | Download or load a JSON backup, edit raw content, reset to the original content. |

Edits stay as a draft until you click **Publish changes** (or Ctrl/Cmd+S). Unpublished
edits are also saved in the browser, so a closed tab or an expired session doesn't lose them.

## How it works

- `server.js`: Express app with the public pages, admin API and auth.
- `lib/render.js`: server-side rendering of every section type (all text is HTML-escaped).
- `lib/schemas.js`: section types and their fields. Add a type here plus a renderer in `render.js`, and it appears in the admin automatically.
- `data/seed.json`: the original content. `data/content.json` is the live content, created from the seed on first run.
- `GET /api/content`: read-only JSON of the published content, in case another frontend wants to use it.

There is no database. Content is a single JSON file written atomically, which is plenty for a
marketing site. **Back up `data/` and `public/uploads/`**: they hold everything.

## Security

- Passwords are hashed with scrypt. Sessions are HMAC-signed, HttpOnly, SameSite=Strict cookies that last 12 hours. Changing a password signs out that account's other sessions.
- Login is rate-limited (10 failed attempts per 15 minutes per IP). Admin write requests require a custom header (CSRF protection).
- Uploads are limited to image types and PDF, 10 MB each, and are served with a CSP so an uploaded SVG can't run scripts.
- The contact form has a honeypot field and a limit of 5 messages per hour per IP.
- In production, run behind HTTPS and set `COOKIE_SECURE=1` (and `TRUST_PROXY=1` behind a reverse proxy, so rate limits see real IPs).
- "Custom HTML" sections and "head code" are meant for admins to inject code. Only give admin accounts to people you trust.

## Deploy

**Any VPS (Ubuntu + Node 18+):** `npm ci --omit=dev && npm start` under pm2 or systemd,
with Caddy or Nginx in front for HTTPS on getworkdone.space.

**Docker:**

```bash
docker build -t getworkdone .
docker run -d -p 3000:3000 -e ADMIN_PASSWORD=... -e COOKIE_SECURE=1 \
  -v gwd-data:/app/data -v gwd-uploads:/app/public/uploads getworkdone
```

**Railway / Render / Fly.io:** deploy the repo and attach a persistent volume for `data/`
and `public/uploads/`. Without a volume, edits are lost on every redeploy.

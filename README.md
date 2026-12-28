# getworkdone.space

The getworkdone.space website, plus an admin dashboard at **/admin** where you can change all of its
text, menus, pages, images, colors and SEO without touching code.

```
 GitHub repo (nutkhun/getworkdone)  ──merge to main──▶  Cloudflare Pages  ──▶  getworkdone.space
        ▲                                                  (builds dist/, runs /functions)
        │ pull request
 Admin dashboard (getworkdone.space/admin)
```

- **GitHub is the source of truth.** All content is in `data/content.json` and images are in `public/uploads/`.
- **Cloudflare Pages builds the site** on every push. `main` is the live site, and every other branch or pull request gets a preview URL.
- **The admin dashboard runs in the browser.** It signs in with the admin's own GitHub token and edits the repo directly. **Publish** commits to a review branch and opens a pull request; merge it (in the admin or on GitHub) to go live. There is also a "Merge now" option for small fixes.
- **The contact form** posts to a Cloudflare Pages Function (`functions/api/contact.js`) that stores messages in Cloudflare KV. They appear in the admin **Inbox**.

There are no servers or databases to run, and everything fits in GitHub's and Cloudflare's free plans.

## One-time Cloudflare setup

**Deploys run from GitHub Actions** (`.github/workflows/deploy.yml`). Every merge to `main` builds the site and uploads it to the Cloudflare Pages project `getworkdone`, and every pull request gets a preview address. This needs two repository secrets, set under **Settings → Secrets and variables → Actions**:
- `CLOUDFLARE_API_TOKEN`: in Cloudflare, go to **My Profile → API Tokens → Create Custom Token** and give it the permission **Account → Cloudflare Pages → Edit**.
- `CLOUDFLARE_ACCOUNT_ID`: shown on the Workers & Pages overview page.

The steps below describe the alternative: Cloudflare's own Git integration. Skip step 1 if you use the workflow; steps 2 and 3 still apply.


1. Go to **Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git**, choose **nutkhun/getworkdone**, and use these build settings:
   - Production branch: `main`
   - Build command: `npm run build`
   - Build output directory: `dist`
2. **Store contact-form messages:**
   - Go to **Workers & Pages → KV → Create namespace** and name it `getworkdone-messages`.
   - In the Pages project, go to **Settings → Bindings → Add → KV namespace**. Set the variable name to `MESSAGES` and pick that namespace. Do this for both Production and Preview.
   - Redeploy so the binding takes effect.
3. **Domain:** in the Pages project, go to **Custom domains → Set up a domain** and enter `getworkdone.space`. If the old site still holds the domain, remove it from the old project first. Cloudflare updates the DNS record for you.

   ⚠️ **Before you move the domain:** the current getworkdone.space app also serves the SVR admin (`/admin/downloads`), the TEXTIN admin (`/admin/textin`), Podcast Lab (`/podcastlab`), the SVR and TEXTIN download pages with Google sign-in (`/svrdownload`, `/textindownload`, `/download/assets/*`, `/textin/*`) and an `/api/content` endpoint. The new **Download** page links to those two download pages. Once the domain points at this project, those addresses stop working. Give the old app its own subdomain first (for example `apps.getworkdone.space`), then update those three services in **Admin → Edit services**. Check whether the SVR or TEXTIN desktop apps call getworkdone.space directly, for example for updates or downloads.

## App downloads

Signing in on an app's download page starts that device's file at once, and emails the links too (once a day per person and version).
- **Takeditor and other pages with an "App download" section:** the files are in the Cloudflare R2 bucket `getworkdone-downloads` and are served at `/files/<app>/<file>`. For a new version, upload the file under a new name (`npx wrangler r2 object put getworkdone-downloads/takeditor/<file> --file <file> --remote`; larger than 300 MB needs a multipart upload), then change the links and the version in the section.
- **SVR and TEXTIN:** their pages and files are in the old Worker; upload new versions in `/admin/downloads` and `/admin/textin`. The newest installers may be hosted here instead (`lib/cf/hosted-apps.mjs`, files in the same R2 bucket). As soon as the old admin has the same version or a newer one, that file is used again. `public/dl-now.js` starts the download there.
- The email is sent by the Worker in `workers/download-mail`, which has no public address.
- `node test/downloads-test.mjs` checks all this.

## Admin portal (all services)

`/admin/` opens on **All services**, a page with one tile for each Getworkdone service: the website, PromptCut, PromptBuild, PromptLive, PromptAds, Branditor, Podcast Lab, Content, SVR, TEXTIN, TakeEditor and Mover. Each tile shows the app's own logo; the logos are in `public/portal-icons/`, copied from each app's site or repo. Change one in **Edit services → Logo**.

- **Open admin ↗** opens that service's own admin in a new tab. Each service keeps its own sign-in, such as a 4-digit code or an owner account.
- **Open here** shows the service inside the dashboard. It only works for services that allow being shown in a frame (currently PromptBuild).
- Each tile shows whether the service is online. `functions/api/status.js` checks every address from Cloudflare when the portal opens or when you click **Check status**. Only `*.getworkdone.space` addresses are checked; add other hosts with the `STATUS_HOSTS` environment variable, as a comma-separated list.
- **Edit services** lets you add, remove, reorder or re-link services. The list is saved in `data/content.json` under `portal`, and changes go through Publish → pull request, like any other edit.

## Signing in to the admin

Admins are the people with **write access** to the GitHub repo. Each admin creates their own fine-grained token:

- Go to **github.com → Settings → Developer settings → Fine-grained tokens → Generate new token**. The sign-in page has a button that pre-fills most of this.
- **Repository access:** Only select repositories → `getworkdone`.
- **Permissions:** Contents → *Read and write*, and Pull requests → *Read and write*.

Then open `https://getworkdone.space/admin/` and paste the token. It is kept in the browser only: for the session, or on that device if "Keep me signed in" is ticked.
To add or remove admins, manage collaborators in the repo settings.

## What the admin can edit

| Area | What you can change |
|---|---|
| **Pages & sections** | Create, duplicate, reorder, hide or delete pages. Each page is a stack of sections (hero, cards, steps, interactive tabs, comparison, stats, tags, checklist, text, filterable grid, gallery, call to action, contact form, custom HTML). You can edit every field, with a live preview beside the editor. |
| **Menu / Footer** | Links, the menu button, contact details, link columns, copyright. |
| **Brand, theme & SEO** | Site name, logo, favicon, colors, fonts, SEO, announcement bar, custom CSS, analytics/head code. |
| **Media** | Drag-and-drop image uploads. They are committed together with your next Publish. |
| **Review & merge** | Pull requests opened from the admin: merge or close them. |
| **Inbox** | Contact-form messages. |
| **History** | Every version of the content on `main`, with preview and restore. A restore also goes through a pull request. |

## Editing without the admin

Everything is plain files, so you can also change the site the usual way. Edit `data/content.json` (content) or
`lib/render.js` and `public/site.css` (design) on a branch, open a pull request, check the Cloudflare preview, and merge.

## Local development

```bash
npm run dev          # builds dist/ and serves http://localhost:8788 (site + /admin)
npm run build        # just build dist/
```

The contact form and Inbox use Cloudflare Functions and KV. To run those locally too, use `npx wrangler pages dev dist`.

## Code map

- `data/content.json`: all site content. `data/seed.json`: the original content, used by "Reset to original".
- `lib/render.js`: HTML for each section type. `lib/schemas.js`: the fields the admin shows for each type. Both run in Node (the build) and in the browser (admin previews).
- `admin/`: the dashboard (plain JS, no framework or build step).
- `functions/api/`: Cloudflare Pages Functions (`contact`, `messages`, `status`). `lib/cf/shared.mjs`: their shared helpers.
- `scripts/build.js`: renders every page to `dist/` and copies the admin.

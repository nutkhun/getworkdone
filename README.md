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

   **Paths still served by the previous app:** the SVR and TEXTIN download pages with Google sign-in, the SVR and TEXTIN admins, and Podcast Lab still live in the previous getworkdone.space app, which is a separate Worker. `functions/_middleware.js` passes those paths through to that app at `LEGACY_ORIGIN` (default `https://legacy.getworkdone.space`), so they keep working at the same addresses after the domain moves. The list of paths is in `lib/cf/legacy-paths.json`, and the build writes `dist/_routes.json` so Functions run only for `/api/*` and those paths.

   Order of the move:
   1. Give the previous Worker the extra custom domain `legacy.getworkdone.space`.
   2. Check `https://getworkdone.pages.dev/svrdownload`, `/admin/downloads` and `/podcastlab`.
   3. Move `getworkdone.space` and `www.getworkdone.space` from the previous Worker to this Pages project, and add a redirect rule from www to the root domain.
   4. To roll back, put the domains back on the previous Worker.

## Admin portal (all services)

`/admin/` opens on **All services**, a page with one tile for each Getworkdone service: the website, PromptCut, PromptBuild, PromptLive, PromptAds, Branditor, Podcast Lab, Content, SVR, TEXTIN and TakeEditor. Each tile shows the app's own logo; the logos are in `public/portal-icons/`, copied from each app's site or repo. Change one in **Edit services → Logo**.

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
